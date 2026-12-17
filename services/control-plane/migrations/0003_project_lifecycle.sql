ALTER TABLE public.control_plane_projects
  ADD COLUMN IF NOT EXISTS lifecycle_days integer CHECK (lifecycle_days IS NULL OR lifecycle_days BETWEEN 1 AND 3650);
