CREATE TABLE IF NOT EXISTS public.control_plane_workers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hostname text NOT NULL CHECK (length(hostname) BETWEEN 1 AND 253),
  operating_system text NOT NULL CHECK (length(operating_system) BETWEEN 1 AND 64),
  architecture text NOT NULL CHECK (length(architecture) BETWEEN 1 AND 32),
  rust_version text CHECK (rust_version IS NULL OR length(rust_version) <= 64),
  cargo_version text CHECK (cargo_version IS NULL OR length(cargo_version) <= 64),
  compiler_version text CHECK (compiler_version IS NULL OR length(compiler_version) <= 128),
  cache_version text CHECK (cache_version IS NULL OR length(cache_version) <= 64),
  cpu_count integer CHECK (cpu_count IS NULL OR cpu_count BETWEEN 1 AND 4096),
  memory_bytes bigint CHECK (memory_bytes IS NULL OR memory_bytes >= 0),
  cache_config jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(cache_config) = 'object'),
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_heartbeat_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS control_plane_workers_heartbeat_idx
  ON public.control_plane_workers (last_heartbeat_at DESC)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.control_plane_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_type text NOT NULL CHECK (actor_type IN ('admin', 'worker')),
  actor_id text NOT NULL CHECK (length(actor_id) BETWEEN 1 AND 128),
  action text NOT NULL CHECK (length(action) BETWEEN 1 AND 128),
  target_id text CHECK (target_id IS NULL OR length(target_id) <= 128),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS control_plane_audit_created_idx
  ON public.control_plane_audit_events (created_at DESC);
