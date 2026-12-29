-- Emergency rollback for supabase/migrations/20261229_rls_lockdown.sql.
-- Run ONLY if staff or a portal is unexpectedly blocked after applying the lockdown.
-- Removes the restrictive lockdown policies and restores permissive authenticated access
-- without deleting any data or altering st_user_profiles.

BEGIN;

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY c.relname
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "pm role excluded" ON public.%I', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS "pm no write" ON public.%I', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS "ccrl role excluded" ON public.%I', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS "ccrl no write" ON public.%I', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS "core no write" ON public.%I', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS "r18 ccrl read" ON public.%I', t.relname);
  END LOOP;
END $$;

DO $$
BEGIN
  IF to_regclass('public.projects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "pm projects scope" ON public.projects;
    DROP POLICY IF EXISTS "projects authenticated read" ON public.projects;
    CREATE POLICY "projects authenticated read" ON public.projects
      FOR SELECT TO authenticated
      USING (
        (SELECT public.st_current_role()) IS NOT NULL
        AND (
          (SELECT public.st_current_role()) <> 'pm'
          OR public.project_visible_to_current_pm(project_manager)
        )
      );
  END IF;

  IF to_regclass('public.sos_letters') IS NOT NULL THEN
    DROP POLICY IF EXISTS "pm sos_letters scope" ON public.sos_letters;
    DROP POLICY IF EXISTS "sos_letters pm read" ON public.sos_letters;
  END IF;

  IF to_regclass('public.samples') IS NOT NULL THEN
    DROP POLICY IF EXISTS "pm samples scope" ON public.samples;
  END IF;

  IF to_regclass('public.field_tests') IS NOT NULL THEN
    DROP POLICY IF EXISTS "pm field_tests scope" ON public.field_tests;
    DROP POLICY IF EXISTS "field_tests authenticated read" ON public.field_tests;
    CREATE POLICY "field_tests authenticated read" ON public.field_tests
      FOR SELECT TO authenticated
      USING ((SELECT public.st_current_role()) IS NOT NULL);
  END IF;

  IF to_regclass('public.core_drills') IS NOT NULL THEN
    DROP POLICY IF EXISTS "core_drills authenticated read" ON public.core_drills;
    CREATE POLICY "core_drills authenticated read" ON public.core_drills
      FOR SELECT TO authenticated
      USING ((SELECT public.st_current_role()) IS NOT NULL);
  END IF;

  IF to_regclass('public.concrete_sets') IS NOT NULL THEN
    DROP POLICY IF EXISTS "pm concrete_sets scope" ON public.concrete_sets;
    DROP POLICY IF EXISTS "concrete_sets authenticated read" ON public.concrete_sets;
    CREATE POLICY "concrete_sets authenticated read" ON public.concrete_sets
      FOR SELECT TO authenticated
      USING (
        (SELECT public.st_current_role()) IS NOT NULL
        AND (SELECT public.st_current_role()) <> 'supplier'
      );
  END IF;

  IF to_regclass('public.concrete_cylinders') IS NOT NULL THEN
    DROP POLICY IF EXISTS "pm concrete_cylinders scope" ON public.concrete_cylinders;
    DROP POLICY IF EXISTS "concrete_cylinders authenticated read" ON public.concrete_cylinders;
    CREATE POLICY "concrete_cylinders authenticated read" ON public.concrete_cylinders
      FOR SELECT TO authenticated
      USING (
        (SELECT public.st_current_role()) IS NOT NULL
        AND (SELECT public.st_current_role()) <> 'supplier'
      );
  END IF;

  IF to_regclass('public.st_cal_notes') IS NOT NULL THEN
    DROP POLICY IF EXISTS "st_cal_notes staff all" ON public.st_cal_notes;
    CREATE POLICY "st_cal_notes authenticated read" ON public.st_cal_notes
      FOR SELECT TO authenticated USING ((SELECT public.st_current_role()) IS NOT NULL);
    CREATE POLICY "st_cal_notes authenticated write" ON public.st_cal_notes
      FOR ALL TO authenticated
      USING ((SELECT public.st_current_role()) IS NOT NULL)
      WITH CHECK ((SELECT public.st_current_role()) IS NOT NULL);
  END IF;

  IF to_regclass('public.st_hub_notes') IS NOT NULL THEN
    DROP POLICY IF EXISTS "st_hub_notes staff all" ON public.st_hub_notes;
    CREATE POLICY "st_hub_notes authenticated read" ON public.st_hub_notes
      FOR SELECT TO authenticated USING ((SELECT public.st_current_role()) IS NOT NULL);
    CREATE POLICY "st_hub_notes authenticated write" ON public.st_hub_notes
      FOR ALL TO authenticated
      USING ((SELECT public.st_current_role()) IS NOT NULL)
      WITH CHECK ((SELECT public.st_current_role()) IS NOT NULL);
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
