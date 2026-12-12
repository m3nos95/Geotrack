-- BoreLog "Lab database timed out" fix: make row level security cheap on the BoreLog tables.
--
-- Why: every BoreLog sync reads every project, boring and sample. The read policies called
-- public.st_current_role() up to twice per row, and the "core role excluded" policy (added by
-- 20261213_core_drill_role.sql) calls it once more per row. st_current_role() is SECURITY DEFINER
-- and looks up st_user_profiles, so Postgres runs that lookup for every row it returns. On a big
-- borelog_samples table that blows through the API statement timeout.
-- Wrapping the call as (SELECT ...) makes Postgres run it once per query instead of once per row.
-- Same access rules as before. Safe to run again.

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['borelog_projects', 'borelog_borings', 'borelog_samples'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || ' authenticated read', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated '
      'USING ((SELECT public.st_current_role()) IS NOT NULL AND (SELECT public.st_current_role()) NOT IN (''pm'', ''supplier''))',
      t || ' authenticated read', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || ' field lab write', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated '
      'WITH CHECK ((SELECT public.st_current_role()) IN (''admin'', ''section_admin'', ''field'', ''lab''))',
      t || ' field lab write', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || ' field lab update', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated '
      'USING ((SELECT public.st_current_role()) IN (''admin'', ''section_admin'', ''field'', ''lab'')) '
      'WITH CHECK ((SELECT public.st_current_role()) IN (''admin'', ''section_admin'', ''field'', ''lab''))',
      t || ' field lab update', t);
  END LOOP;
END $$;

-- The core-role fence on every other table: same rule as 20261213, evaluated once per query.
DO $$
DECLARE
  t record;
  allowed text[] := ARRAY['core_drills', 'field_tests', 'st_user_profiles', 'st_users', 'labtrak_shared'];
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
    ORDER BY c.relname
  LOOP
    IF t.relname = ANY (allowed) THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS "core role excluded" ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY "core role excluded" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
      'USING ((SELECT public.st_current_role()) IS DISTINCT FROM ''core'') '
      'WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''core'')',
      t.relname
    );
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
