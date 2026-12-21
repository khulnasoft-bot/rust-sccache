# RustCache / rust-sccache — Architecture Review

**Reviewed:** 2026-12-22  
**Scope:** public source visible on `main`; no runtime deployment or test execution.

## 1. What exists today

The repository is a two-part management application:

- **Web dashboard:** Next.js 16 / React 19, server-side data access, AWS SDK and Vercel OIDC integration.
- **Control plane:** one Rust 2024 workspace crate using Axum, SQLx/PostgreSQL, worker/admin bearer-token checks, per-IP rate limiting, Prometheus and OpenTelemetry.

The Rust workspace root lists only `services/control-plane`. The service starts by reading environment configuration, connecting to PostgreSQL, applying SQLx migrations, and starting the Axum server. Graceful shutdown drains the server and attempts to flush telemetry.

The existing architecture is appropriate for management-plane concerns. It is not yet a compiler-cache architecture.

## 2. Current request/data flow

```mermaid
flowchart TD
    Browser[Browser] --> Next[Next.js dashboard]
    Next -->|server-side bearer token| API[Axum control-plane API]
    API --> DB[(PostgreSQL)]
    API --> Registry[Worker registry and audit]
    Next --> OIDC[Vercel OIDC]
    OIDC --> STS[AWS STS AssumeRoleWithWebIdentity]
    STS --> Inventory[S3 / EC2 / ElastiCache inventory]
    Worker[Build worker] -->|heartbeat token| API
```

The dashboard keeps the admin bearer token server-side. Worker enrollment/rotation/revocation and audit logging are implemented. AWS inventory uses short-lived STS credentials from Vercel OIDC, but that is a dashboard-side inventory feature and not a Rust cache artifact adapter.

The API returns disconnected/null cache and memory measurements when no actual telemetry client exists. Cache flush returns `503` rather than claiming it performed an operation. This is a sound fail-closed design and should be preserved.

## 3. Critical missing architectural plane

A working compiler cache requires a data plane that is currently absent:

- **CLI/wrapper:** a Cargo-compatible `rustc` wrapper entry point.
- **Compiler adapter:** parses rustc invocation, identifies supported work, executes the compiler on cache misses, and preserves exact process behavior.
- **Fingerprinting:** builds a deterministic cache key from compiler identity, source/dependency contents, arguments, target, sysroot, and relevant environment.
- **Artifact format:** versioned manifest and object metadata, including checksums and output mapping.
- **Storage:** local disk and remote object storage with atomic writes, read/write bounds, integrity verification, and lifecycle policy.
- **Cache authorization:** project-scoped read/write identity, short-lived credentials, and safe namespace separation.
- **Real telemetry:** cache operation counters and latency measured by the data plane and surfaced to the control plane.

The API reference explicitly states that the control plane does not implement/replace the upstream sccache client/daemon protocol.

## 4. Recommended target boundaries

### Control plane (existing Rust service, evolve in place)

Owns metadata and policy, not artifact bytes:

- projects and project-to-worker assignments;
- worker enrollment, heartbeat, rotation and revocation;
- cache policy, namespace, retention and quota configuration;
- short-lived credentials or scoped transfer claims;
- audit trail;
- measured operational metrics and provider health;
- project-scoped admin operations after authorization is mature.

### Data plane (new Rust crate(s) or upstream engine integration)

Owns compile-time operations:

- `rustcache` CLI and `RUSTC_WRAPPER` protocol;
- compiler invocation parsing and safe fallback;
- compiler/source/argument fingerprinting;
- content-addressed artifact manifest and integrity checks;
- local disk L0 cache and remote S3-compatible storage;
- bounded retries/concurrency and cache failure behavior;
- cache hit/miss/store/restore metrics.

### Web dashboard (existing Next.js app, evolve in place)

Owns human workflows:

- project settings and worker lifecycle;
- cache/provider status with honest provenance and timestamps;
- measured cache performance and costs;
- audited actions;
- credential-free configuration exports.

The dashboard must not receive raw cloud credentials or long-lived worker secrets.

## 5. Data-plane request flow

```mermaid
sequenceDiagram
    participant Cargo
    participant Wrapper as RustCache wrapper
    participant Engine as Cache engine
    participant Store as S3-compatible store
    participant Rustc
    participant CP as Control plane

    Cargo->>Wrapper: rustc path + compiler arguments
    Wrapper->>Engine: classify and fingerprint invocation
    Engine->>Store: authorized lookup by project namespace + key
    alt verified cache hit
        Store-->>Engine: manifest + object(s)
        Engine->>Engine: verify digest and restore outputs
        Engine-->>Wrapper: cache hit result
    else miss or unsupported invocation
        Engine->>Rustc: execute original compiler invocation
        Rustc-->>Engine: exit code, stdout/stderr, outputs
        alt success and cacheable
            Engine->>Store: immutable artifact upload + manifest
        end
        Engine-->>Wrapper: preserve original result
    end
    Wrapper-->>Cargo: original-compatible process result
    Wrapper->>CP: asynchronous heartbeat and measured telemetry
```

**Important:** control-plane outages should not turn local compilation into a hard failure. A client may use its last valid, unexpired project configuration/credential within a tightly defined policy and fall back to direct compilation when remote cache operations fail. Never bypass tenant authorization or integrity checks to achieve a cache hit.

## 6. Storage recommendation

- **L0 — local disk:** optional high-speed cache on each build machine, with size quota and eviction.
- **L1 — optional metadata/coordination:** Redis/Valkey may be considered later for leases, short-lived metadata, or coordination. Do not assume it is the canonical store for large compiled artifacts.
- **L2 — object store:** S3-compatible storage (MinIO for local integration, AWS S3 for deployment) as the shared immutable artifact store.

Use project-specific prefixes or namespaces and avoid credentials embedded in project metadata. Keep storage lifecycle policy project-aware; do not let project deletion or cache purge accidentally affect another namespace.

## 7. Cache identity and correctness requirements

The cache key must change whenever a relevant compilation input changes. Define and test at least:

- compiler executable identity, version, host triple and relevant sysroot identity;
- normalized compiler arguments, crate name/type, output mode and target triple;
- hashes of source and dependency files discovered by the compiler/dependency-info path;
- relevant extern artifacts/static libraries;
- relevant environment variables;
- workspace/path normalization policy;
- cache protocol and artifact-format version.

Unknown inputs should produce a cache bypass, not an optimistic cache hit. Failed compiler invocations must never be cached. Artifact restoration must verify manifest and content digests before files are exposed to the build.

Rust-specific compatibility caveats are material: the upstream sccache Rust support notes describe required invocation flags, output constraints, incremental compilation behavior, proc-macro caveats and linker-driven crate types. The project should document its own tested support set rather than assuming every rustc invocation is cacheable.

## 8. Architecture decisions to record

1. **Engine strategy:** upstream sccache integration/fork vs independent implementation.
2. **v1 boundary:** Rust compilation caching only; remote compilation scheduling is explicitly out of scope.
3. **Cache identity format:** deterministic key inputs, schema version, path normalization.
4. **Artifact transfer:** scoped direct object-store transfer vs proxy; default to direct, scoped transfer.
5. **Tenant model:** project/worker relationship, read/write scopes, retention and purge semantics.
6. **Failure mode:** fail open to local compiler execution on cache service failure, except authorization/integrity policy violations.
7. **Observability:** data-plane metric source, aggregation window, freshness timestamp and null semantics.

## 9. Keep/change assessment

| Existing component | Recommendation |
|---|---|
| Axum router and service startup | Keep; refactor only when new typed domain modules are needed. |
| PostgreSQL worker/audit registry | Keep; extend with project ownership and scoped credentials. |
| Admin/worker token foundation | Keep; tighten global-token privilege semantics and add cache-specific scope. |
| In-memory IP rate limiter | Keep for single-instance/dev; move to trusted edge/shared system for multi-replica production. |
| Provider environment reporting | Keep as configuration diagnostics, but add real health probes before calling a provider connected. |
| AWS OIDC inventory in Next.js | Keep for inventory; do not treat it as the cache data path. |
| Cache placeholders and disabled flush | Keep fail-closed behavior until real implementations land; then replace with measured values and audited operations. |
| Next.js dashboard | Keep; add tests and real cache state after the data plane exists. |

## 10. Immediate recommendation

Start with the M0 milestone in `IMPLEMENTATION_PLAN.md`: record the engine strategy, fix readiness/auth semantics, clarify global-token privilege, correct S3 inventory labeling, tighten configuration schema, and harden local Compose. Then write a versioned cache protocol and project/worker tenancy model before implementing the compiler wrapper or remote storage operations.

