-- LabTrak Disk IO fix: make row level security cheap on the big lab tables, and index the
-- columns the lighter refresh reads.
--
-- Why: LabTrak re-reads samples, field_tests, core_drills, concrete_sets and concrete_cylinders
-- on every refresh. Their policies call public.st_current_role() (SECURITY DEFINER, looks up
-- st_user_profiles) once or twice per row, so Postgres repeats that lookup for every row returned.
-- Wrapping the call as (SELECT ...) makes Postgres run it once per query instead of once per row
-- (same pattern as 20261215_borelog_rls_speed.sql).
--
-- Each expression is the current one from the latest migration that defines the policy
-- (20261211, 20261106, 20261210, 20261031, 20261107, 20260617, 20261213), with only the
-- st_current_role() calls wrapped. ALTER POLICY keeps each policy's command, roles and
-- permissive/restrictive setting as they are. The supplier read policies dropped by
-- 20261216_supplier_portal.sql are not recreated. A policy that is not there is skipped.
-- Same access rules as before. Safe to run again.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'samples' AND policyname = 'samples authenticated read') THEN
    ALTER POLICY "samples authenticated read" ON public.samples
      USING ((SELECT public.st_current_role()) IS NOT NULL AND (SELECT public.st_current_role()) NOT IN ('pm', 'supplier'));
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'samples' AND policyname = 'samples pm read') THEN
    ALTER POLICY "samples pm read" ON public.samples
      USING ((SELECT public.st_current_role()) = 'pm' AND contract IN (SELECT p.contract FROM public.projects p WHERE p.deleted_at IS NULL AND public.project_visible_to_current_pm(p.project_manager)));
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'concrete_sets' AND policyname = 'concrete_sets authenticated read') THEN
    ALTER POLICY "concrete_sets authenticated read" ON public.concrete_sets
      USING ((SELECT public.st_current_role()) IS NOT NULL AND (SELECT public.st_current_role()) <> 'supplier');
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'concrete_sets' AND policyname = 'concrete_sets concrete write') THEN
    ALTER POLICY "concrete_sets concrete write" ON public.concrete_sets
      USING ((SELECT public.st_current_role()) IN ('admin', 'section_admin', 'field', 'lab', 'concrete'))
      WITH CHECK ((SELECT public.st_current_role()) IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'concrete_cylinders' AND policyname = 'concrete_cylinders authenticated read') THEN
    ALTER POLICY "concrete_cylinders authenticated read" ON public.concrete_cylinders
      USING ((SELECT public.st_current_role()) IS NOT NULL AND (SELECT public.st_current_role()) <> 'supplier');
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'concrete_cylinders' AND policyname = 'concrete_cylinders concrete write') THEN
    ALTER POLICY "concrete_cylinders concrete write" ON public.concrete_cylinders
      USING ((SELECT public.st_current_role()) IN ('admin', 'section_admin', 'field', 'lab', 'concrete'))
      WITH CHECK ((SELECT public.st_current_role()) IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'field_tests' AND policyname = 'field_tests authenticated read') THEN
    ALTER POLICY "field_tests authenticated read" ON public.field_tests
      USING ((SELECT public.st_current_role()) IS NOT NULL);
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'field_tests' AND policyname = 'field_tests field write') THEN
    ALTER POLICY "field_tests field write" ON public.field_tests
      USING ((SELECT public.st_current_role()) IN ('admin', 'section_admin', 'field'))
      WITH CHECK ((SELECT public.st_current_role()) IN ('admin', 'section_admin', 'field'));
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'field_tests' AND policyname = 'field_tests core role') THEN
    ALTER POLICY "field_tests core role" ON public.field_tests
      USING ((SELECT public.st_current_role()) = 'core' AND field_workflow = 'core_drill')
      WITH CHECK ((SELECT public.st_current_role()) = 'core' AND field_workflow = 'core_drill');
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'field_tests' AND policyname = 'field_tests core role limit') THEN
    ALTER POLICY "field_tests core role limit" ON public.field_tests
      USING ((SELECT public.st_current_role()) IS DISTINCT FROM 'core' OR field_workflow = 'core_drill')
      WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM 'core' OR field_workflow = 'core_drill');
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'core_drills' AND policyname = 'core_drills authenticated read') THEN
    ALTER POLICY "core_drills authenticated read" ON public.core_drills
      USING ((SELECT public.st_current_role()) IS NOT NULL);
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'core_drills' AND policyname = 'core_drills core role') THEN
    ALTER POLICY "core_drills core role" ON public.core_drills
      USING ((SELECT public.st_current_role()) = 'core')
      WITH CHECK ((SELECT public.st_current_role()) = 'core');
  END IF;

END $$;

-- The lighter refresh asks for id + updated_at and then only rows that changed.
CREATE INDEX IF NOT EXISTS idx_samples_updated_at ON public.samples (updated_at);
CREATE INDEX IF NOT EXISTS idx_field_tests_updated_at ON public.field_tests (updated_at);
CREATE INDEX IF NOT EXISTS idx_core_drills_updated_at ON public.core_drills (updated_at);
CREATE INDEX IF NOT EXISTS idx_concrete_sets_updated_at ON public.concrete_sets (updated_at);
CREATE INDEX IF NOT EXISTS idx_concrete_cylinders_updated_at ON public.concrete_cylinders (updated_at);
-- Live samples paged by id (id > last ORDER BY id) with deleted rows left out.
CREATE INDEX IF NOT EXISTS idx_samples_id_live ON public.samples (id) WHERE deleted_at IS NULL;

COMMIT;

NOTIFY pgrst, 'reload schema';
