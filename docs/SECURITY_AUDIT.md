# RustCache / rust-sccache — Focused Security Review

**Reviewed:** 2026-12-22  
**Scope:** source-level review of public `main`; not a penetration test, runtime configuration audit, or live GitHub-alert review.

## Executive summary

The existing control plane demonstrates several good security practices: server-side handling of the admin token in the Next.js layer, worker-token digest storage, one-time worker token responses, constant-time admin digest comparison, request-body limits, bounded pagination, hostname/architecture validation, secret-like key filtering, per-IP request limiting, same-origin dashboard action checks documented in the README, and fail-closed cache flush behavior.

The highest-priority future security work is around the data plane that does not yet exist: tenant isolation, scoped artifact access, artifact integrity, cache poisoning resistance, and safe compiler fallback. Before that, fix the smaller verified readiness/configuration issues below.

## Findings

### SEC-001 — Readiness ignores the configured global request token

**Severity:** P2 correctness / deployment reliability  
**Evidence:** `services/control-plane/src/api.rs` readiness handler checks only `admin_token_hash`; request middleware accepts `RACHCE_TOKEN`. `services/control-plane/src/auth.rs` also accepts the global token in `require_admin`.

**Impact:** a deployment using `RACHCE_TOKEN` without `CONTROL_PLANE_ADMIN_TOKEN` can pass the request middleware but still fail `/ready` with authentication-not-configured. Orchestrators may keep a functional process out of service.

**Fix:** either readiness should accept any valid authentication mode that authorizes the control-plane routes, or configuration validation should require the admin token whenever readiness requires it. Add a four-case test matrix: no token, admin only, global only, both.

### SEC-002 — Global request token also grants administrator privileges

**Severity:** P1 if operators expect an ingress-only credential; otherwise an intentional high-privilege design that needs explicit documentation  
**Evidence:** `require_admin` accepts the digest of either `CONTROL_PLANE_ADMIN_TOKEN` or `RACHCE_TOKEN`. The request middleware additionally requires the global token on every route when configured.

**Impact:** anyone holding the global token can perform admin operations such as worker registration, token rotation/revocation, project mutation, and any future cache purge route. The name/documentation “global request authentication” may be interpreted as a gate distinct from admin authorization.

**Fix:** preferred least-privilege model is two stages: global ingress authentication (if required) plus route-level admin/worker authorization using distinct credentials. If the global token is intentionally a break-glass super-admin credential, label it accordingly, audit its use, rotate it, and restrict its distribution.

### SEC-003 — Arbitrary worker `cache_config` uses key-name denylisting

**Severity:** P1 before multi-tenant cache configuration is introduced  
**Evidence:** `contains_secret_key` rejects object keys containing `secret`, `token`, `password`, `credential`, or `private_key`; `validate_cache_config` otherwise accepts arbitrary JSON objects within size bounds.

**Impact:** credentials may still be embedded in values under innocuous keys, for example an authenticated URL in a generic `endpoint` or `url` field. A key blacklist is not a reliable secret-removal boundary.

**Fix:** replace the free-form JSON contract with typed, allowlisted fields. Accept secret-manager references only; never persist credential-bearing URLs or raw tokens in worker metadata. Validate both schema and values.

### SEC-004 — No project-scoped cache authorization contract exists yet

**Severity:** P0 blocker before cache artifact APIs are exposed  
**Evidence:** project CRUD exists, but worker request/record types do not include a project identifier; the API documentation says worker credentials are for heartbeats. No cache GET/PUT authorization route or scoped object-transfer contract is documented.

**Impact:** a shared cache without project-bound read/write authorization risks cross-project artifact disclosure and cache poisoning. A cache key prefix alone is not an authorization boundary.

**Fix:** bind each worker identity to a project and explicit read/write scopes. Enforce authorization at the object-transfer boundary, use short-lived scoped tokens or signed transfer claims, and test cross-project denial.

### SEC-005 — Artifact integrity and cache poisoning defenses are not implemented

**Severity:** P0 blocker before cache restores are enabled  
**Evidence:** no cache artifact store/restore implementation or manifest validation was found in the reviewed Rust workspace.

**Impact:** unverified or cross-tenant cache objects could be restored into build outputs. A corrupted or malicious object can undermine build integrity.

**Fix:** versioned immutable manifests, content checksums, object-size limits, authenticated writes, tenant namespace checks, verification before restore, and concurrency tests. Do not cache failed builds.

### SEC-006 — S3 `objectCount` is not a total object count

**Severity:** P2 correctness  
**Evidence:** `lib/aws-provider.ts` sends `ListObjectsV2` with `MaxKeys: 1`, then returns `KeyCount` as `objectCount` and displays it as “objects in bucket”.

**Impact:** a non-empty bucket is likely reported as one object even when it contains more; operational reporting is misleading.

**Fix:** rename to a one-object existence/sample indicator, or implement a deliberately bounded paginated count and label its semantics/cost accurately.

### SEC-007 — Local Compose credentials and published ports are unsafe as production defaults

**Severity:** P2 if Compose is strictly local development; higher if copied into shared environments  
**Evidence:** `deployments/docker/docker-compose.yml` uses fixed Postgres and MinIO development passwords and publishes database/object-store ports without loopback host binding.

**Impact:** copying the compose file into a LAN/shared environment can expose data services using known credentials.

**Fix:** mark the stack development-only, bind host ports to `127.0.0.1`, use required environment-provided credentials (with explicit local-only defaults only when unavoidable), and pin service images to tested versions. Provide a separate production deployment template.

### SEC-008 — Multi-replica rate limiting is not shared

**Severity:** P2 production-readiness  
**Evidence:** `services/control-plane/src/rate_limit.rs` stores client buckets in an in-process `HashMap` guarded by a Tokio mutex.

**Impact:** each replica has independent counters; scaling out multiplies the effective per-IP limit. Behind a proxy, all clients may also share the same socket peer address unless trusted proxy identity is configured.

**Fix:** either enforce the limit at a trusted gateway or introduce a shared limiter. Never blindly trust arbitrary `X-Forwarded-For`; define trusted proxy CIDRs and test spoofing behavior.

### SEC-009 — Dependency automation does not cover Rust or pnpm packages

**Severity:** P2 maintenance / supply-chain hygiene  
**Evidence:** `.github/dependabot.yml` contains a GitHub Actions ecosystem entry only. The CI workflow runs format, Clippy, Rust tests, TypeScript typecheck, and Next.js build; the reviewed workflow does not run dependency audit or frontend tests.

**Impact:** Rust and npm dependency update automation and vulnerability checks are not established by the inspected configuration.

**Fix:** add Cargo and pnpm Dependabot entries, Cargo advisory/license policy, lockfile review, and a dependency-review/security workflow. Pin workflow actions to verified commit SHAs.

### SEC-010 — Security status is not proven by this source review

**Severity:** Informational  
**Evidence:** source inspection is not access to private GitHub Security alerts, Dependabot alerts, secret-scanning results, CodeQL result history, branch protection, or deployed IAM policies.

**Impact:** no claim can be made that the repository has zero vulnerabilities or that production cloud permissions are safe.

**Fix:** inspect repository Security tabs and workflow run history in an authorized GitHub session; review IAM trust conditions and least-privilege policies separately.

## Existing positive controls to preserve

- Worker credentials are returned once and stored as SHA-256 digests rather than plaintext.
- Admin-token hashes use constant-time comparison.
- Request bodies are capped at 64 KiB.
- Pagination values are bounded.
- Worker host metadata is validated, and secret-like field names in cache config are rejected.
- Rate limiting uses the socket peer IP instead of trusting arbitrary forwarded headers.
- Cache flush fails closed when no real flush client exists.
- README/API documentation states that unavailable metrics remain null rather than fabricated.
- The dashboard's privileged token is documented as server-only; worker action handlers are documented to require same-origin validation.

## Security acceptance checklist for the data plane

- [ ] Project identity is part of every cache authorization decision, not only the cache key.
- [ ] Worker credentials have explicit read/write scopes, expiry, revocation, and rotation.
- [ ] Cache artifacts are immutable or conditionally written; manifest and payload checksums are validated before restore.
- [ ] Cache object sizes, manifest sizes, concurrency, and request times are bounded.
- [ ] Failed/unsupported compiler invocations are not stored.
- [ ] Cache misses and storage outages fall back safely to local rustc execution.
- [ ] Cross-project cache read/write/flush attempts are denied and tested.
- [ ] Secret values never enter worker metadata, dashboard output, logs, or audit metadata.
- [ ] Purge/flush actions are project-scoped, privileged, rate-limited, idempotent, and audited.
- [ ] Production object-store and database roles follow least privilege; OIDC trust conditions restrict repository/project/environment subjects.
- [ ] CI runs dependency, static-analysis, secret, and integration checks on pull requests.

