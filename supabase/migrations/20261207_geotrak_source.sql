-- GeoTrak map points source of truth. Run once in the Supabase SQL editor.
-- Map points (borings, pavement cores, and job metadata) live here. This is
-- the only copy that counts for every device and every LabTrak login.
-- Browser storage is only a cache. If this database is unreachable, GeoTrak
-- shows an error instead of treating the device cache as the working list.
-- Adds created_by / updated_by / updated_at.
-- Auth stays LabTrak: labtrak_sb_url / labtrak_sb_anon_key.
-- RLS uses geotrak_office_grant() so only a GeoTrak login can read or write.
-- geotrak_office already holds the office Drive client_id and folder_url.
-- ~4GB reference layers are not stored here. They stay on Google Drive.
-- Safe to run again. Existing rows are kept.

CREATE TABLE IF NOT EXISTS public.geotrak_map_points (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL DEFAULT 'boring',
  job         TEXT NOT NULL DEFAULT '',
  boring_no   TEXT NOT NULL DEFAULT '',
  lat         DOUBLE PRECISION,
  lon         DOUBLE PRECISION,
  payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by  TEXT NOT NULL DEFAULT '',
  updated_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at  TIMESTAMPTZ
);

ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'boring';
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS job TEXT NOT NULL DEFAULT '';
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS boring_no TEXT NOT NULL DEFAULT '';
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS lon DOUBLE PRECISION;
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_geotrak_map_points_kind
  ON public.geotrak_map_points (kind) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_geotrak_map_points_job
  ON public.geotrak_map_points (job) WHERE deleted_at IS NULL;

DO $$
BEGIN
  IF to_regprocedure('public.set_updated_at()') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_geotrak_map_points_updated_at ON public.geotrak_map_points';
    EXECUTE 'CREATE TRIGGER trg_geotrak_map_points_updated_at BEFORE UPDATE ON public.geotrak_map_points FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
  END IF;
END $$;

ALTER TABLE public.geotrak_map_points ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "geotrak_map_points read" ON public.geotrak_map_points;
DROP POLICY IF EXISTS "geotrak_map_points write" ON public.geotrak_map_points;
DROP POLICY IF EXISTS "geotrak_map_points update" ON public.geotrak_map_points;
DROP POLICY IF EXISTS "geotrak_map_points no hard delete" ON public.geotrak_map_points;
CREATE POLICY "geotrak_map_points read" ON public.geotrak_map_points
  FOR SELECT TO authenticated
  USING (public.geotrak_office_grant() IN ('user', 'admin'));
CREATE POLICY "geotrak_map_points write" ON public.geotrak_map_points
  FOR INSERT TO authenticated
  WITH CHECK (public.geotrak_office_grant() IN ('user', 'admin'));
CREATE POLICY "geotrak_map_points update" ON public.geotrak_map_points
  FOR UPDATE TO authenticated
  USING (public.geotrak_office_grant() IN ('user', 'admin'))
  WITH CHECK (public.geotrak_office_grant() IN ('user', 'admin'));
CREATE POLICY "geotrak_map_points no hard delete" ON public.geotrak_map_points
  FOR DELETE TO authenticated USING (FALSE);

REVOKE ALL ON TABLE public.geotrak_map_points FROM anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.geotrak_map_points TO authenticated;

NOTIFY pgrst, 'reload schema';
