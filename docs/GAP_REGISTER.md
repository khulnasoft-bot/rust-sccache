# RustCache / rust-sccache — Gap Register

**Repository:** `khulnasoft-bot/rust-sccache`  
**Reviewed:** 2026-12-22  
**Branch reviewed:** `main` (public GitHub source)  
**Review mode:** read-only source review. Runtime services, secrets, production AWS permissions, branch protection, and live GitHub security alerts were not independently inspected. No test commands were executed.

## Executive finding

The repository currently implements a **RustCache control plane and management dashboard**, not a Rust compiler cache. The Next.js application, Axum API, PostgreSQL-backed worker/audit records, authentication, rate limiting, provider configuration reporting, and observability scaffolding are present. The API documentation explicitly says that it does not implement or replace the upstream sccache client/daemon protocol.

The most important product gap is therefore not another dashboard panel. It is the missing compiler-cache data plane: a Cargo-compatible compiler wrapper, deterministic cache-key construction, cache artifact storage/retrieval, cache-operation authorization, and real telemetry.

## Status legend

- **Implemented:** visible source provides the described behavior.
- **Partial:** some supporting code exists, but the complete capability is absent.
- **Missing:** no implementation was found in the reviewed workspace/source paths.
- **Defect:** implemented behavior appears inconsistent or incorrect.
- **Needs runtime verification:** source inspection cannot prove the deployed behavior.

## Existing capability inventory

| Area | Status | Evidence / boundary |
|---|---|---|
| Rust workspace and Axum service | Implemented | Workspace contains `services/control-plane`; binary loads config, connects PostgreSQL, runs SQLx migrations, starts Axum. |
| Next.js dashboard | Implemented | App/components plus server-side control-plane client. |
| PostgreSQL metadata | Implemented | Worker, project, and audit API paths; SQLx migrations are run at startup. |
| Worker enrollment | Implemented | Admin registers worker; token returned once; SHA-256 digest persisted. |
| Worker token rotation/revocation | Implemented | Admin routes and audit-event writes exist. |
| Worker heartbeat | Implemented | Worker token authorizes heartbeat and optional host/compiler metadata updates. |
| Admin authentication | Implemented | Bearer token digest comparison; worker token lookup uses stored digest. |
| Global request token | Implemented, semantics need clarity | `RACHCE_TOKEN` is checked in request middleware; it is also accepted by the admin authorization helper. |
| Per-IP rate limiting | Implemented, single-process | In-memory map keyed by socket peer IP; not shared between service replicas. |
| Prometheus / OTLP plumbing | Partial | Control-plane request/worker metrics and OTLP exporter exist; cache counters are not connected to a cache engine. |
| AWS inventory | Partial | Dashboard obtains Vercel OIDC credentials and performs S3/EC2/ElastiCache inventory calls. This is not a Rust cache-storage adapter. |
| S3 / Redis / memory provider configuration | Partial | Environment variables produce configured/unconfigured status; no cache artifact read/write client is present in the Rust crate. |
| Cache stats / memory stats | Placeholder by design | Return disconnected status and null measurements; no real cache data plane is observed. |
| Cache flush | Deliberately disabled | Fails closed when the provider is unconfigured or no flush client exists. |
| Rust compiler wrapper / daemon | Missing | No `RUSTC_WRAPPER` CLI, rustc invocation parser, compiler execution path, or cache daemon was found in the workspace. |
| Cache-key engine | Missing | No Rust compiler fingerprinting, source dependency hashing, artifact keying, or result manifest implementation was found. |
| Cache object storage | Missing | No Rust object-store / S3 / Redis cache operation implementation is present in the listed control-plane dependencies or reviewed providers module. |
| Cache artifact authorization | Missing | Worker credentials are documented for heartbeats; no cache GET/PUT credential or signed object transfer contract exists. |
| Project-to-worker binding | Missing at API contract level | Project CRUD exists, but worker registration/record fields do not include a `project_id`; no project-scoped worker authorization path is visible. |

## Prioritized gaps

| ID | Priority | Status | Gap | Required outcome |
|---|---|---|---|---|
| GAP-001 | **P0** | Missing | No Cargo-compatible `rustc` wrapper or cache daemon | A real `RUSTC_WRAPPER` entry point that can safely identify supported compiler invocations, look up a cache result, execute rustc on miss, and restore/store artifacts. |
| GAP-002 | **P0** | Missing | No cache key / artifact manifest engine | Deterministic, versioned keys that include compiler identity, arguments, target, environment inputs, source/dependency content, and relevant sysroot information. |
| GAP-003 | **P0** | Missing | No actual cache storage data path | At least local disk plus one remote object-store backend (MinIO/S3) with atomic writes, checksums, corruption handling, and bounded reads/writes. |
| GAP-004 | **P0** | Missing | No cache-operation identity/authorization contract | Project-scoped cache read/write permissions, worker identity, credential rotation/revocation, namespace isolation, and secure object transfer. |
| GAP-005 | **P1** | Partial | Project and worker records are not linked | Add project ownership/association and enforce the same scope in worker management, cache-key namespaces, and storage paths. |
| GAP-006 | **P1** | Partial | Cache/memory telemetry is disconnected | Emit measured hit/miss/store/error/bytes/latency/eviction values from the data plane; keep unknown values `null`. |
| GAP-007 | **P1** | Defect | `/ready` checks only `admin_token_hash` | Readiness should accept the authentication configuration supported by the request middleware, or the token semantics should be changed consistently. Add tests for admin-only, global-token-only, both, and neither. |
| GAP-008 | **P1** | Partial / security | `cache_config` is arbitrary JSON with key-name denylisting | Replace or constrain it with a typed allowlist schema. A key-name blacklist cannot reliably prevent credentials embedded in values such as authenticated URLs. Store secret references, not secret values. |
| GAP-009 | **P1** | Partial | `RACHCE_TOKEN` also grants admin authorization | Explicitly decide whether it is a global super-admin credential or only an ingress gate. Prefer separate middleware-gate and admin credentials if least privilege is intended. |
| GAP-010 | **P1** | Partial | Destructive cache operations are unavailable | Implement only after a real provider/client exists; scope flush by project/prefix, require confirmation/authorization, audit it, and test that one tenant cannot flush another tenant's cache. |
| GAP-011 | **P1** | Partial | Provider status is based on configuration rather than live cache connectivity | Add provider health probes with bounded timeouts and explicit `configured`, `connected`, `degraded`, and `unavailable` states. Never equate environment-variable presence with connectivity. |
| GAP-012 | **P2** | Defect | S3 inventory reports a misleading object count | `ListObjectsV2` uses `MaxKeys: 1`, then stores `KeyCount` as `objectCount`. Rename this to a presence/sample signal or implement a deliberate count strategy with cost/scale limits. |
| GAP-013 | **P2** | Partial | Local Compose has fixed development credentials and host-published service ports | Make development-only status explicit, bind ports to loopback by default, use environment-provided credentials, and pin MinIO / `mc` images to tested versions. |
| GAP-014 | **P2** | Partial | CI validates builds but has limited test/security coverage | Add frontend unit/component tests, API/database integration tests, cache end-to-end tests, dependency/security checks, and a deliberate platform matrix. |
| GAP-015 | **P2** | Partial | Dependabot only configures GitHub Actions updates | Add Cargo and pnpm ecosystems with sensible grouping/cooldown policy; review lockfile updates through CI. |
| GAP-016 | **P2** | Partial | Rate limiting is in-process | For multi-replica production deployments, move enforcement to a trusted edge or shared limiter; retain socket-peer identity unless trusted proxy configuration is explicitly implemented. |
| GAP-017 | **P2** | Hygiene | Frontend package name is `my-project` | Rename to the actual product/package name and update package metadata consistently. |
| GAP-018 | **P2** | Missing / unverified | Cross-platform behavior is not exercised by the reviewed CI workflow | Add macOS/Windows and x86_64/aarch64 compile/test coverage for the compiler wrapper before claiming platform support. |

## Security and correctness observations

1. **Readiness/auth mismatch:** the request middleware supports `RACHCE_TOKEN`, while `/ready` rejects startup as authentication-not-configured whenever the admin token is absent. This can make a deployment configured with only the global token fail readiness despite middleware accepting that token.
2. **Privilege semantics:** `require_admin` accepts either the admin token hash or the global `RACHCE_TOKEN` hash. The global token therefore grants admin access, not merely generic request admission. Document this clearly or split the credentials.
3. **Cache configuration filtering:** `contains_secret_key` rejects keys containing words such as `secret`, `token`, or `password`, but arbitrary string values can still embed credentials. A typed schema/secret-reference model is safer.
4. **S3 object count:** the inventory request is limited to one key, so `KeyCount` is not the total bucket object count.
5. **Compose hardening:** local Compose uses static Postgres and MinIO credentials and publishes service ports. It should be clearly development-only and safe by default.
6. **Scope isolation:** project records and worker records are not connected by the reviewed API request/record types. This blocks credible per-project authorization and cache namespace isolation.
7. **No cache engine yet:** this is the largest security boundary still to design. Cache reads/writes must be authenticated, tenant-scoped, integrity-checked, and protected against cross-project cache poisoning.

## Evidence map

- Repository README: `README.md` — product description, layout, local setup, stated telemetry boundaries, test commands.
- API contract: `API.md` — explicitly states that the Rust service does not implement/replace the upstream sccache client/daemon protocol; identifies which providers are not connected.
- Rust workspace: `Cargo.toml`, `services/control-plane/Cargo.toml`.
- Service startup: `services/control-plane/src/main.rs`.
- API routes, readiness, cache placeholders, worker/project request types and tests: `services/control-plane/src/api.rs`.
- Admin/worker auth: `services/control-plane/src/auth.rs`.
- Environment parsing: `services/control-plane/src/config.rs`.
- Provider configuration: `services/control-plane/src/providers.rs`.
- Rate limiter: `services/control-plane/src/rate_limit.rs`.
- Telemetry: `services/control-plane/src/telemetry.rs`.
- AWS inventory: `lib/aws-provider.ts`.
- CI: `.github/workflows/ci.yml`.
- Dependency updates: `.github/dependabot.yml`.
- Local Compose: `deployments/docker/docker-compose.yml`.
- Frontend package metadata: `package.json`.

## Definition of a credible v1

The project should not call itself a functioning compiler cache until all of the following are true:

- `RUSTC_WRAPPER=rustcache` works with a real Cargo fixture project.
- A first build compiles and stores cacheable artifacts; a second unchanged build produces verified cache hits.
- A source, compiler, flag, target, sysroot, or relevant environment change causes a miss.
- Cache writes are atomic and content integrity is checked on restore.
- Unsupported or failed compiler invocations safely fall back to the original compiler and are not cached.
- A worker can read/write only its authorized project namespace.
- Cache hit/miss/store/error/latency/byte metrics originate from real operations.
- Integration tests exercise the real MinIO/S3 adapter and PostgreSQL metadata path.
- The documented support matrix matches automated CI coverage.

