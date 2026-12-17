# Rust control-plane API

The Axum service is independently deployable from the Next.js dashboard and does not implement or replace the upstream sccache client/daemon protocol. It listens on `CONTROL_PLANE_BIND` (default `0.0.0.0:8080`) and connects to Neon PostgreSQL using `DATABASE_URL`.

## Configuration

- `DATABASE_URL` — Neon PostgreSQL connection string. Required; the service runs its checked-in SQLx migrations on startup.
- `CONTROL_PLANE_ADMIN_TOKEN` — administrative bearer credential, at least 32 bytes. Privileged routes fail closed when it is absent or too short. Store it in the runtime secret manager; never place it in browser code or source control.
- `CONTROL_PLANE_BIND` — bind address, default `0.0.0.0:8080`.
- `CONTROL_PLANE_RATE_LIMIT_PER_MINUTE` — per-client-IP request ceiling, default `300`, range `1..=10000`.
- `RUST_LOG` — structured tracing filter, default `info`.

Admin endpoints require `Authorization: Bearer <CONTROL_PLANE_ADMIN_TOKEN>`. Worker credentials are generated when an admin registers a worker, returned once, and stored in PostgreSQL only as a SHA-256 digest. Workers use their token only for heartbeats. Rotate a worker token before reconfiguring that worker; the previous token stops authenticating immediately.

## Routes

| Method | Path | Access | Behavior |
|---|---|---|---|
| `GET` | `/health` | Public | Process liveness. |
| `GET` | `/ready` | Public | Readiness; checks PostgreSQL and administrative auth configuration. |
| `GET` | `/api/v1/metrics` | Admin | Prometheus text metrics. |
| `GET` | `/api/v1/dashboard` | Admin | Real worker counts and explicit disconnected cache/provider values. |
| `GET` | `/api/v1/cache/stats` | Admin | Cache status and nullable counters; no fabricated telemetry. |
| `GET` | `/api/v1/cache/health` | Admin | Cache connection state. |
| `POST` | `/api/v1/cache/flush` | Admin | Fails closed. Returns `503 cache_provider_not_configured` when no backend is configured, or `503 cache_telemetry_unavailable` when configured without a flush client. No data is flushed in either case. |
| `GET` | `/api/v1/memory/stats` | Admin | Memory-provider state; unavailable measurements are `null`. |
| `GET` | `/api/v1/workers?limit=50&offset=0` | Admin | Paginated, non-revoked worker inventory. Limit `1..=100`; offset at most `1000000`. |
| `POST` | `/api/v1/workers/register` | Admin | Registers a worker and returns its one-time worker token. |
| `POST` | `/api/v1/workers/heartbeat` | Worker | Updates heartbeat and optional compiler/runtime telemetry. |
| `POST` | `/api/v1/workers/{worker_id}/rotate-token` | Admin | Rotates a worker token and returns the replacement once. |
| `DELETE` | `/api/v1/workers/{worker_id}` | Admin | Revokes a worker token and records an audit event. |
| `GET` | `/api/v1/storage` | Admin | L0/L1/L2 provider connection state; no cache storage APIs are claimed as connected. |
| `GET` | `/api/v1/aws/instances` | Admin | AWS inventory state; returns disconnected until a real AWS provider is configured. |
| `GET` | `/api/v1/integrations` | Admin | Neon state and explicit AWS provider connection status. |
| `GET` | `/api/v1/events?limit=50&offset=0` | Admin | Paginated control-plane audit events. |

### Register a worker

```json
{
  "hostname": "builder-01.internal",
  "operating_system": "linux",
  "architecture": "x86_64",
  "rust_version": "1.82.0",
  "cargo_version": "1.82.0",
  "compiler_version": "clang 18.1.8",
  "cache_version": "0.8.2",
  "cpu_count": 8,
  "memory_bytes": 17179869184,
  "cache_config": { "chain": ["disk", "redis", "s3"] }
}
```

`operating_system` accepts `linux`, `darwin`, or `windows`; `architecture` accepts `x86_64` or `aarch64`. Credential-like keys (`secret`, `token`, `password`, `credential`, `private_key`) are rejected in `cache_config`. Do not send cloud credentials or secret cache URLs in worker metadata.

A heartbeat accepts the same version and host-resource telemetry fields as optional updates. Its `Authorization` header must use the worker token, not the admin token. Tokens are transmitted only over TLS in deployed environments.

## Errors and limits

Errors use `{ "error": { "code": "...", "message": "..." } }`. Common codes include `unauthorized`, `authentication_not_configured`, `invalid_json`, `invalid_input`, `not_found`, `rate_limited`, `cache_provider_not_configured`, and `internal_error`. Request bodies are capped at 64 KiB. The built-in limiter uses the accepted socket peer IP and does not trust arbitrary forwarded-IP headers.

## Current provider boundary

The Neon connection and worker/audit tables are real. AWS EC2, ElastiCache/Valkey, S3, and the upstream cache daemon are not connected by this API increment. Their endpoints return `not_configured`/`null` state, and destructive cache operations are disabled until a real provider implementation and authorization path are added. No AWS resources are created by the service.

## Dashboard wiring

The Next.js dashboard reads the control plane **on the server**, so the administrative token is never sent to a browser. Configure the dashboard runtime with:

- `CONTROL_PLANE_URL` — base URL of this service, default `http://127.0.0.1:8080`.
- `CONTROL_PLANE_ADMIN_TOKEN` — the same value as the control plane's admin token. Without it the dashboard renders explicit disconnected/unavailable states and no sample telemetry.

The dashboard fetches the read-only endpoints (`/health`, `/ready`, `/api/v1/dashboard`, `/api/v1/workers`, `/api/v1/events`, cache, memory, storage, AWS, and integrations views) with `cache: "no-store"` on every page request. The Refresh button re-runs the server render. Unauthorized, unreachable, or partially available views are reported in the UI; provider metrics that the control plane does not measure are shown as `—` rather than estimated.

Worker registration, token rotation, and revocation go through same-origin, JSON-only Next.js route handlers under `/api/control-plane/workers`. These handlers validate input, require a matching `Origin` header, forward the admin token from server environment, and return upstream status codes (including the one-time worker token). The browser never receives the administrative credential.

The Configurations panel uses same-origin `GET /api/control-plane/config?kind=state|env|ci` to generate credential-free preview/download artifacts from the live snapshot. The route accepts a matching `Origin` or `Sec-Fetch-Site: same-origin` and never returns environment secrets.

### Rust provider configuration

The control plane reads `RUSTCACHE_CACHE_PROVIDER`, `RUSTCACHE_MEMORY_SERVER`, `S3_BUCKET_NAME`, `AWS_REGION`, and `AWS_ROLE_ARN` to report which backends are configured. Endpoints never fabricate counters: when a backend is configured but the Rust process has no telemetry client, the status is `configured_no_telemetry` and all metrics remain `null`. `cache/flush` fails closed with `cache_telemetry_unavailable` in that case, and with `cache_provider_not_configured` when no backend is set. Real AWS inventory is read server-side by the dashboard using Vercel OIDC federation.

### AWS inventory via Vercel OIDC

When `AWS_ROLE_ARN` and a Vercel OIDC token are available, the dashboard server exchanges the token with AWS STS `AssumeRoleWithWebIdentity` and caches the short-lived credentials until just before expiry. On Vercel, `@vercel/oidc` reads the platform-issued token automatically; locally, `VERCEL_OIDC_TOKEN` can supply a short-lived token. The role's trust policy must allow the Vercel OIDC issuer and subject.

Inventory is scoped to what the role can actually read: `HeadBucket`/`ListObjectsV2` on `S3_BUCKET_NAME` (or the bucket in `AWS_RESOURCE_ARN`), plus best-effort `DescribeInstances` and `DescribeCacheClusters`. Each service reports its own state (`connected` or the denial reason) so a role without EC2/ElastiCache permissions never appears fully connected. No AWS credentials are ever sent to the browser.
