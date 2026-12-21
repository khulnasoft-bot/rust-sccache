# Next Engineering Task — Agent Execution Prompt

You are working in `khulnasoft-bot/rust-sccache`.

## Read first

1. `GAP_REGISTER.md`
2. `ARCHITECTURE_REVIEW.md`
3. `SECURITY_AUDIT.md`
4. `IMPLEMENTATION_PLAN.md`
5. Existing `README.md`, `API.md`, and `AGENTS.md` (if present)

The reviewed repository currently contains a Next.js dashboard and an Axum/PostgreSQL control plane. It does **not** yet contain a functioning Cargo-compatible compiler cache, rustc wrapper, cache-key engine, or artifact storage data plane. Do not misrepresent provider configuration as an operational cache.

## Task scope

Implement **Milestone M0 only** from `IMPLEMENTATION_PLAN.md` in one focused PR. The goal is to correct verified baseline issues and record the product-engine decision. Do not start building the compiler wrapper, cache storage engine, cache flush implementation, or distributed compilation system in this task.

### Required work

1. Add a concise ADR selecting one of:
   - integrate/package upstream Mozilla sccache as the compiler engine and retain RustCache as the custom control plane; or
   - implement an independent compiler-cache engine.

   Record the rationale, licensing/maintenance implications, v1 scope, and explicit non-goals. If repository context does not establish the product intent, choose the least duplicative and most maintainable path, explain the assumption, and leave the decision easy to revise.

2. Fix `/ready` authentication semantics. Add tests for:
   - no auth token configured;
   - `CONTROL_PLANE_ADMIN_TOKEN` only;
   - `RACHCE_TOKEN` only;
   - both tokens configured.

   The response must match the actual authorization contract and the deployment documentation.

3. Clarify `RACHCE_TOKEN` privilege semantics. The current code accepts it in `require_admin`, so it is also an admin credential. Either keep this as an explicitly documented super-admin credential or separate global ingress authentication from admin authorization. Prefer least privilege unless existing deployment requirements prove otherwise. Preserve constant-time secret comparisons.

4. Correct AWS S3 inventory reporting. The current request uses `MaxKeys: 1` but labels `KeyCount` as a total `objectCount`. Make the response/UI semantics accurate without adding expensive unbounded listing behavior.

5. Replace the `cache_config` secret-key blacklist as the only policy with a typed, allowlisted schema or an equally strong validation contract. Do not store raw credentials, authenticated URLs, or secret values. Preserve compatibility deliberately; document any migration or rejection behavior.

6. Harden local Docker Compose defaults:
   - bind developer-facing ports to loopback by default;
   - require or clearly scope development-only credentials;
   - pin MinIO and `mc` images to tested versions;
   - make it explicit that the file is not a production deployment.

7. Update `README.md` and `API.md` so docs describe actual behavior, token permissions, readiness, AWS inventory semantics, config schema, and local Compose limitations.

8. Add regression tests for all behavior changes. Do not weaken current Rust CI gates.

## Non-goals

- Do not rewrite existing Axum handlers or Next.js pages wholesale.
- Do not replace the PostgreSQL worker registry or audit trail.
- Do not add dummy cache metrics or report a provider as connected because an env var exists.
- Do not enable cache flush or purge before storage, project authorization, and audit semantics exist.
- Do not invent project-to-worker mappings in this milestone; record that as M1 work.
- Do not build compiler invocation parsing, cache keys, object storage, or a daemon in M0.

## Engineering requirements

- Inspect the current implementation before editing; treat the plan as a guide, not permission to duplicate code.
- Keep changes narrowly scoped, typed, documented, and backward-compatible where practical.
- Add tests that fail before the fix and pass after it.
- Do not log credentials or include them in error messages, telemetry attributes, or audit metadata.
- Preserve fail-closed behavior for privileged cache operations.
- Handle errors explicitly; avoid silent fallback that makes the UI report false success.
- Update lockfiles only when needed.
- Do not claim a test passed unless you ran it and observed its successful exit status.

## Validation

Run and report the actual result of:

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace --locked
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
```

Add focused regression/integration tests for the new behavior. If any command cannot be run in the available environment, state that plainly and provide the reason. Do not remove or relax checks to obtain a green result.

## Deliverables

- ADR documenting engine strategy and v1 boundaries.
- Focused code changes for M0.
- Regression tests.
- Updated README/API docs and `.env.example`/Compose guidance if affected.
- A short PR summary listing changed files, behavior, tests actually run, known limitations, and follow-up M1 issues.

Before finishing, compare the diff against the existing implementation and explicitly state which already-completed features were preserved rather than rewritten.
