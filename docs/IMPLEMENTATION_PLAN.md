# RustCache / rust-sccache — Dependency-Aware Implementation Plan

**Repository:** `khulnasoft-bot/rust-sccache`  
**Baseline:** public `main` source reviewed 2026-12-22  
**Primary objective:** evolve the existing control-plane scaffold into a reliable Rust compiler cache without rewriting functioning dashboard, worker-registry, audit, or authentication code.

## Product decision required before data-plane implementation

There are two materially different products:

- **Control plane for an existing cache engine:** integrate or package the upstream Mozilla `sccache` engine and build RustCache-specific project management, credentials, storage policy, worker inventory, and telemetry around it.
- **Independent compiler-cache engine:** build and maintain a new Cargo-compatible wrapper, compiler argument parser, cache-key implementation, daemon, storage protocol, and supported-compiler matrix.

**Recommended default:** do not duplicate the full compiler-caching engine unless independent implementation is a core product requirement. Use upstream sccache as a reference/benchmark or integration option, and first ship a narrow, well-tested Rust-only remote-cache path. Keep remote *artifact caching* separate from distributed *remote compilation*; distributed compilation is a later product milestone.

Upstream reference: Mozilla sccache documents a compiler-wrapper model, client/server process, local and remote storage backends, multi-level caching, and Rust-specific cacheability caveats. Its Rust documentation requires careful handling of `--emit`, `--crate-name`, `--out-dir`, incremental compilation, procedural macros, and linker-driven crate types. See the references at the end of this document.

## Target v1 scope

1. Rust compiler invocations launched through Cargo's `RUSTC_WRAPPER` mechanism.
2. Local disk as an optional L0 cache and S3-compatible object storage (MinIO for local integration, S3 for production) as the initial shared cache.
3. Project-scoped cache namespaces and worker credentials.
4. A thin local client/daemon or wrapper with safe compiler fallback.
5. Control-plane configuration, worker lifecycle, audit, and real telemetry.
6. No remote compilation scheduler, arbitrary build execution, or broad multi-language support in v1.

## Target architecture

```mermaid
flowchart LR
    Cargo[Cargo build] --> Wrapper[RustCache rustc-wrapper]
    Wrapper --> Local[Local daemon / L0 disk cache]
    Local --> Key[Compiler fingerprint and cache-key engine]
    Key --> Remote[Authenticated cache client]
    Remote --> S3[(S3 / MinIO object store)]
    Wrapper -->|cache miss / unsupported| Rustc[rustc]
    Rustc -->|successful cacheable output| Remote
    Wrapper -->|worker heartbeat and metrics| CP[Axum control plane]
    Dashboard[Next.js dashboard] --> CP
    CP --> DB[(PostgreSQL metadata, projects, workers, audit)]
    CP --> Policy[Project policy and short-lived credentials]
```

**Data-plane rule:** do not route compiler artifact bytes through the dashboard or the PostgreSQL control plane. The control plane issues bounded configuration/authorization; the cache client transfers objects directly to the storage backend (for example, via tightly scoped short-lived signed requests). Keep the compile hot path independent of dashboard availability and control-plane database latency after configuration/credentials have been obtained.

## Milestones and work items

### M0 — Close verified baseline defects and define the contract

**Goal:** make current control-plane behavior internally consistent before adding cache operations.

| ID | Work item | Depends on | Acceptance criteria |
|---|---|---|---|
| M0-01 | Add a short ADR selecting upstream-engine integration vs independent engine | None | Decision, product scope, license/maintenance implications, and explicit non-goals are recorded. |
| M0-02 | Fix readiness semantics for admin-only, global-token-only, both-token, and no-token configurations | None | `/ready` status matches the actual authentication configuration and has regression tests. |
| M0-03 | Clarify `RACHCE_TOKEN` privilege semantics; separate the ingress token from admin authority if least-privilege is intended | M0-01 | Tests prove which token can call public, worker, and admin routes. Documentation matches behavior. |
| M0-04 | Correct S3 inventory object-count semantics | None | A one-object probe is never represented as a total object count; UI/API field names are accurate. |
| M0-05 | Replace arbitrary `cache_config` blacklist with typed allowlisted configuration and secret references | M0-01 | Credential-bearing URLs/values cannot be persisted through worker metadata. |
| M0-06 | Harden local Compose defaults | None | Loopback port bindings, configurable development credentials, pinned tested images, clear dev-only warning. |
| M0-07 | Add tests for all M0 changes and update API/README contracts | M0-02..M0-06 | `cargo fmt`, Clippy, Rust tests, frontend typecheck/build pass. |

**Exit gate:** all M0 acceptance criteria pass; no cache engine implementation starts until the engine decision and cache protocol boundaries are documented.

### M1 — Define the cache protocol and project/worker tenancy

**Goal:** establish stable contracts shared by wrapper, storage adapters, and control plane.

| ID | Work item | Depends on | Acceptance criteria |
|---|---|---|---|
| M1-01 | Add `docs/CACHE_PROTOCOL.md` covering lookup, miss, store, restore, integrity, versioning, and failure behavior | M0-01 | Protocol includes object key format, manifest format, compatibility/version rules, and error semantics. |
| M1-02 | Add project-to-worker association and project-scoped cache namespaces | M0-05 | Every registered worker belongs to an authorized project or a documented explicit unscoped system role. |
| M1-03 | Introduce scoped cache credentials or short-lived signed transfer claims | M1-02 | Read/write permissions are separate, project-scoped, revocable, and time-limited. |
| M1-04 | Define a typed provider/storage configuration model | M0-01 | No credentials are stored in project JSON; endpoints, regions, prefixes, and secret references are validated. |
| M1-05 | Add protocol compatibility/version fields | M1-01 | Client/server reject incompatible manifest/protocol versions predictably. |

**Exit gate:** contract tests define expected cache lookup/store behavior and project isolation before implementation diverges across components.

### M2 — Implement storage adapters and integrity guarantees

**Goal:** provide an actual object lifecycle independent of compiler integration.

| ID | Work item | Depends on | Acceptance criteria |
|---|---|---|---|
| M2-01 | Add a storage abstraction (`get`, `put-if-absent` or safe immutable `put`, `head`, `delete`/namespace purge) | M1-01, M1-04 | API has typed errors, bounded streaming, timeouts, and no provider-specific leakage. |
| M2-02 | Implement local filesystem adapter | M2-01 | Atomic temp-write/rename, size bounds, corruption detection, configurable quota/eviction. |
| M2-03 | Implement S3-compatible adapter | M2-01, M1-03 | MinIO integration tests pass; object access uses least-privilege credentials; checksum is validated on read. |
| M2-04 | Define artifact manifest and checksum verification | M1-01 | Cache entry is immutable and content digest is checked before restore. |
| M2-05 | Add timeout, retry, backoff, cancellation, and bounded concurrency policy | M2-01 | Retry only safe/idempotent operations; compile fallback is not blocked indefinitely by storage. |
| M2-06 | Add storage lifecycle/quota enforcement at project namespace level | M1-02, M2-03 | Expiration and quotas are testable; no bucket-wide policy is modified without explicit admin action. |

**Exit gate:** an integration test can store, retrieve, verify, and reject a corrupted cache object against MinIO without involving `rustc`.

### M3 — Implement the Rust compiler wrapper and cache-key engine

**Goal:** make the product usable by Cargo.

| ID | Work item | Depends on | Acceptance criteria |
|---|---|---|---|
| M3-01 | Add `rustcache` CLI and Cargo `RUSTC_WRAPPER` argument contract | M1-01 | Wrapper receives Cargo's rustc path/arguments and preserves process semantics. |
| M3-02 | Add supported-invocation parser and explicit unsupported-reason reporting | M3-01 | Unknown or unsupported invocations safely execute the original compiler. |
| M3-03 | Build deterministic compiler fingerprint | M1-01 | Fingerprint includes rustc executable/version, host/target, relevant sysroot identity, and supported toolchain inputs. |
| M3-04 | Build content-based source/dependency and argument key | M3-02, M3-03 | Changing source, flags, target, compiler, externs, or relevant environment produces a miss. |
| M3-05 | Define safe output capture/restore and compiler fallback | M2-02, M2-03, M3-04 | Successful supported compiles can be stored/restored; failed or unsupported compiles are never stored. |
| M3-06 | Handle Rust-specific caveats explicitly | M3-02 | Incremental builds, proc macros, path normalization, linker outputs, and `--emit` requirements have tested documented behavior. |
| M3-07 | Add Cargo fixture end-to-end tests | M3-05 | First build is a miss/store; unchanged second build is a hit; controlled changes invalidate correctly. |

**Exit gate:** `RUSTC_WRAPPER=rustcache cargo build` works on a fixture project and proves a repeat-build cache hit with output equivalence.

### M4 — Connect data-plane telemetry and operational views

**Goal:** replace placeholders with measured values.

| ID | Work item | Depends on | Acceptance criteria |
|---|---|---|---|
| M4-01 | Instrument lookup/hit/miss/store/error/eviction/bytes/latency in cache engine | M3-05 | Metrics emitted at operation boundaries, not inferred from environment variables. |
| M4-02 | Define worker heartbeat telemetry schema and aggregation semantics | M1-02, M4-01 | Stale/healthy state and metric timestamps are explicit; stale data is not shown as current. |
| M4-03 | Connect control plane to real provider health/telemetry | M2, M4-01 | `connected` means a successful bounded probe; unknown measurements remain null. |
| M4-04 | Implement audited project-scoped purge only after storage operations are stable | M2-06, M1-03 | Purge is scoped, authorized, rate-limited, idempotent, and audited. |
| M4-05 | Update dashboard to display real metrics and provenance | M4-01..M4-03 | UI distinguishes measured, stale, unavailable, and not-configured states. |

**Exit gate:** dashboard values reconcile with cache-engine test counters and storage operation logs.

### M5 — Production hardening, supply chain, and release readiness

**Goal:** make behavior safe across the promised platforms and production topology.

| ID | Work item | Depends on | Acceptance criteria |
|---|---|---|---|
| M5-01 | Add API/database integration tests with ephemeral Postgres | M0 | Migrations, transactions, credential lifecycle, project scope, and audit behavior are exercised. |
| M5-02 | Add frontend unit/component and end-to-end tests | M0 | Main dashboard, disconnected states, worker actions, and config export are tested. |
| M5-03 | Add cache corruption, concurrency, poisoning, and failure-injection tests | M2, M3 | Corruption is rejected; misses safely fall back; cross-project reads/writes fail. |
| M5-04 | Add macOS/Windows and x86_64/aarch64 CI where supported | M3 | Published support matrix matches automated build/test coverage. |
| M5-05 | Expand Dependabot to Cargo and pnpm; add dependency/license/security checks | M0 | Lockfile changes are checked; findings have an owner and triage path. |
| M5-06 | Pin GitHub Actions to verified commit SHAs | M0 | Workflow actions are immutable references with update automation. |
| M5-07 | Add release artifacts, checksums, provenance, SBOM, and install docs | M5-01..M5-06 | Repeatable release pipeline and verification instructions exist. |
| M5-08 | Load-test hot path and publish benchmark baseline | M3, M4 | Hit/miss latency, throughput, memory/disk behavior, and control-plane load are measured. |

**Exit gate:** release candidate passes the supported platform matrix, security checks, integration suite, and benchmark acceptance review.

## Dependency order

```mermaid
flowchart TD
    M0[M0 Baseline fixes and product decision] --> M1[M1 Cache protocol and tenancy]
    M1 --> M2[M2 Storage adapters and integrity]
    M1 --> M3[M3 Rust wrapper and key engine]
    M2 --> M3
    M2 --> M4[M4 Real telemetry and operations]
    M3 --> M4
    M4 --> M5[M5 Hardening and release]
```

M2 and M3 may proceed in parallel after M1 contracts are stable. M4 must not claim real cache metrics until the cache engine emits them.

## Suggested PR sequence

1. **PR-01 — Scope ADR + M0 correctness fixes:** readiness/auth tests, token semantics, S3 count correction, config schema, Compose safety.
2. **PR-02 — Cache protocol and versioned manifest:** documented protocol and test fixtures only; no pretend provider behavior.
3. **PR-03 — Project-scoped worker identity:** migration, API request/response, auth policy, audit and regression tests.
4. **PR-04 — Storage trait + local adapter:** immutable writes, checksums, quota and corruption tests.
5. **PR-05 — S3/MinIO adapter:** MinIO integration tests, scoped transfer auth, timeouts and retries.
6. **PR-06 — Rust wrapper MVP:** Cargo invocation parser, explicit fallback, supported invocation tests.
7. **PR-07 — Cache key and Cargo fixture:** content fingerprinting and repeat-build hit/miss test.
8. **PR-08 — Real telemetry and dashboard wiring:** no placeholder metrics presented as real.
9. **PR-09 — Security/cross-platform/release pipeline:** end-to-end hardening, scanning, build matrix, provenance.

## Guardrails against duplicated work

- Do not rewrite the existing Axum router, dashboard, worker registration, token rotation/revocation, PostgreSQL audit trail, or OTLP initialization unless a specific verified defect requires a focused change.
- Do not build a second worker registry or a second project CRUD layer.
- Do not add fake cache hit/miss values, synthetic object counts, or “connected” states based only on environment variables.
- Do not implement cache flush/purge before project scoping, authorization, object-store semantics, and audit tests exist.
- Do not put compiler artifact bytes in PostgreSQL or route artifact transfers through Next.js.
- Do not claim distributed compilation merely because cache artifacts are stored remotely.
- Do not claim support for compiler invocation modes that are not covered by fixture tests.

## Required validation commands

The existing README documents the following baseline checks:

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace --locked
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
```

Add the new test commands as the corresponding milestones land; do not weaken existing CI gates to accommodate failing code.

## Upstream technical references

- [Mozilla sccache README](https://github.com/mozilla/sccache) — wrapper/client-server model, remote backends, multi-level cache, and distributed compilation distinction.
- [Mozilla sccache Rust support notes](https://github.com/mozilla/sccache/blob/main/docs/Rust.md) — Rust invocation caveats and supported output requirements.
- [Mozilla sccache cache-key documentation](https://github.com/mozilla/sccache/blob/main/docs/Caching.md) — compiler/source inputs included in cache identity.

