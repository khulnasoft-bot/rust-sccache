CREATE TABLE IF NOT EXISTS public.control_plane_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 128),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  storage_provider text NOT NULL DEFAULT 'none' CHECK (storage_provider IN ('none', 's3', 'r2', 'gcs', 'azure_blob', 'local')),
  storage_bucket text CHECK (storage_bucket IS NULL OR length(storage_bucket) <= 128),
  storage_prefix text NOT NULL DEFAULT '' CHECK (length(storage_prefix) <= 256),
  storage_region text CHECK (storage_region IS NULL OR length(storage_region) <= 64),
  storage_endpoint text CHECK (storage_endpoint IS NULL OR length(storage_endpoint) <= 256),
  cache_key_prefix text NOT NULL DEFAULT '' CHECK (length(cache_key_prefix) <= 128),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS control_plane_projects_created_idx
  ON public.control_plane_projects (created_at DESC);
