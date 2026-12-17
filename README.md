# RustCache control plane

A Next.js dashboard connected to an Axum/Postgres control plane for build-worker registration and cache observability. The browser never receives the administrative token; all privileged API calls are made server-side.

## Layout

| Path | Purpose |
|---|---|
| `app/` | Next.js pages and same-origin API route handlers |
| `components/` | Dashboard UI (live snapshot driven) |
| `lib/control-plane.ts` | Typed, server-only control-plane client |
| `lib/aws-provider.ts` | Vercel OIDC → AWS STS federation and inventory |
| `services/control-plane/` | Rust Axum API |
| `deployments/` | Deployment manifests |
| `API.md` | Endpoint and dashboard wiring reference |

## Quick start

1. Copy `.env.example` to `.env.local` and fill in the control-plane URL and admin token. Leave `CONTROL_PLANE_ADMIN_TOKEN` empty to keep the dashboard in its explicit disconnected state — no sample data is rendered.
2. Start Postgres and apply the schema in `services/control-plane/migrations/`.
3. Start the API: `cargo run -p rustcache-control-plane`.
4. Start the dashboard: `pnpm install && pnpm dev`.
5. Open `http://localhost:3000`.

Useful scripts: `pnpm typecheck`, `pnpm build`, `pnpm start`.

## Dashboard ↔ control plane

The page is `force-dynamic`; every request fetches all read-only views with `cache: "no-store"`. The Refresh button calls `router.refresh()`. Connection failures are classified as `not_configured`, `unauthorized`, `unreachable`, or `partial`; metrics the API does not measure render as `—`.

Worker actions (register, rotate token, revoke) go through `/api/control-plane/workers*`. These handlers:

- require a matching `Origin` header and JSON content type,
- validate hostname, OS, architecture, versions, numeric ranges, and `cache_config`,
- forward `CONTROL_PLANE_ADMIN_TOKEN` from server environment,
- preserve upstream status codes (201 register, 200 rotate, 204 revoke).

## Operational panels

- **Configurations** generates credential-free exports from the live snapshot (`GET /api/control-plane/config?kind=state|env|ci`) with preview and download buttons.
- **Alerts** are derived from real connection, worker, cache, memory, and AWS states; the Re-evaluate button refreshes the snapshot.
- **Settings** exposes only connection/endpoint availability — never credentials or server environment values.

## AWS inventory with Vercel OIDC

`lib/aws-provider.ts` exchanges a Vercel OIDC token for short-lived AWS credentials via `AssumeRoleWithWebIdentity` and caches them until just before expiry.

- **On Vercel:** leave `VERCEL_OIDC_TOKEN` unset; `@vercel/oidc` reads the platform token.
- **Locally:** set `VERCEL_OIDC_TOKEN` to a short-lived token.
- **IAM:** `AWS_ROLE_ARN` must trust the Vercel OIDC issuer and the expected subject.

The provider reads `HeadBucket` + `ListObjectsV2` for `S3_BUCKET_NAME` (or the bucket from `AWS_RESOURCE_ARN`) and best-effort EC2/ElastiCache inventories. Each service reports its own state and denial reason, so an under-privileged role never appears fully connected. No AWS credentials reach the browser.

## Data services / integrations

The control plane reports configuration (never fake telemetry) for:

- Amazon Aurora DSQL (`AURORA_DSQL_ENDPOINT`)
- Amazon Aurora PostgreSQL (`AURORA_POSTGRES_URL`)
- Amazon DynamoDB (`DYNAMODB_TABLE`)
- Amazon OpenSearch Serverless (`OPENSEARCH_SERVERLESS_ENDPOINT`)
- Amazon S3 Tables (`S3_TABLES_BUCKET`)
- Amazon S3 Vectors (`S3_VECTORS_BUCKET`)

Vercel CLI (project must be linked first): `pnpm dlx vercel@latest link` then add env vars with `pnpm dlx vercel@latest env add <NAME> production` (repeat for preview/development as needed). Do not commit secrets.

## Rust provider configuration

`RUSTCACHE_CACHE_PROVIDER`, `RUSTCACHE_MEMORY_SERVER`, `S3_BUCKET_NAME`, `AWS_REGION`, and `AWS_ROLE_ARN` control which providers the Rust API reports as configured. Configured backends without a telemetry client are reported as `configured_no_telemetry` with `null` metrics — no values are invented. AWS inventory itself is read by the dashboard via OIDC.

## Managing cache storage lifecycle rules

S3-compatible storage can expire old cache objects automatically. This controls storage growth and cost.

- **Docker/MinIO:** `deployments/docker/docker-compose.yml` runs `mc ilm rule add --expire-days ${CACHE_LIFECYCLE_DAYS:-30}` during bucket initialization. Set `CACHE_LIFECYCLE_DAYS` before `docker compose up`.
- **AWS S3:** apply a bucket lifecycle rule (example):

```json
{
  "Rules": [
    {
      "ID": "rustcache-expire",
      "Status": "Enabled",
      "Filter": { "Prefix": "rustcache/" },
      "Expiration": { "Days": 30 }
    }
  ]
}
```

```sh
aws s3api put-bucket-lifecycle-configuration \
  --bucket "$S3_BUCKET_NAME" \
  --lifecycle-configuration file://lifecycle.json
```

- **Per-project config:** each project stores optional `lifecycle_days` in the control plane (UI: Projects page). Use it as the source of truth when applying bucket/prefix lifecycle rules for that project.

## Docker (S3-compatible)

`deployments/docker/docker-compose.yml` starts Postgres + MinIO (S3-compatible) + the control plane:

```sh
docker compose -f deployments/docker/docker-compose.yml up --build
```

Set `CONTROL_PLANE_ADMIN_TOKEN` and/or `RACHCE_TOKEN` in your shell before starting. When `RACHCE_TOKEN` is set, **every** incoming request must include `Authorization: Bearer <RACHCE_TOKEN>` or it is rejected with `401 Unauthorized`.

## OpenTelemetry

The control plane supports OTLP traces and metrics when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.

- **Traces:** distributed request spans (Axum/tracing).
- **Metrics:** `rustcache.cache.hits`, `rustcache.cache.misses`, `rustcache.cache.stores`, `rustcache.cache.errors`, plus process CPU/memory gauges.
- **Protocols:** `OTEL_EXPORTER_OTLP_PROTOCOL=grpc|http/protobuf|http/json` (http/https endpoints supported by OTLP exporter config).
- **Shutdown:** on SIGTERM/SIGINT the server drains in-flight requests (up to 30s), then flushes telemetry (up to 5s).

## Control plane API

See `API.md` for endpoints, auth, pagination, and error envelopes. Public endpoints: `GET /health`, `GET /ready`. All `/api/v1/*` routes require `Authorization: Bearer <CONTROL_PLANE_ADMIN_TOKEN>`.

## Testing

- TypeScript: `pnpm typecheck && pnpm build`
- Rust: `cargo fmt --all -- --check && cargo clippy --all-targets -- -D warnings && cargo test`

Rust integration tests cover auth rejection before database access, rate limiting, hostname/cache-config validation, pagination bounds, token entropy, and fail-closed provider behavior without requiring a live Postgres instance.
