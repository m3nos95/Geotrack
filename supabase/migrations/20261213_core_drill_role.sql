-- Core Drill role: a login that can log pavement cores and see nothing else.
-- Run once in the Supabase SQL editor, after the earlier migrations. Safe to run again.
--
-- What it does
--   1. Adds the 'core' role to st_user_profiles.
--   2. Lets a core user read and write core_drills, and field_tests rows where
--      field_workflow = 'core_drill' (the core session header). Nothing else.
--   3. Adds one RESTRICTIVE policy to every other table that has row level security, so a core
--      user gets no rows and cannot write, even if a permissive policy elsewhere says
--      "any signed-in role". Other roles are not affected by it.
--   4. Adds st_last_test_no(), so a core session can take the next shared test number
--      (the FY/CY sequence shared with density and lab tests) without reading samples.
--
-- Not changed: every other role's access, any table or column, any existing row.
-- Undo: see the ROLLBACK block at the bottom.

-- 1. role list ---------------------------------------------------------------------------
DO $$
DECLARE
  cname text;
BEGIN
  FOR cname IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'st_user_profiles'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.st_user_profiles DROP CONSTRAINT %I', cname);
  END LOOP;
END $$;

ALTER TABLE public.st_user_profiles
  ADD CONSTRAINT st_user_profiles_role_check
  CHECK (role IN (
    'admin', 'section_admin', 'field', 'lab', 'concrete',
    'hotmix', 'precast', 'chemlab', 'supplier', 'pm', 'ccrl', 'core'
  ));

-- 2. what a core user may touch -----------------------------------------------------------
DROP POLICY IF EXISTS "core_drills core role" ON public.core_drills;
CREATE POLICY "core_drills core role" ON public.core_drills
  FOR ALL TO authenticated
  USING (public.st_current_role() = 'core')
  WITH CHECK (public.st_current_role() = 'core');

DROP POLICY IF EXISTS "field_tests core role" ON public.field_tests;
CREATE POLICY "field_tests core role" ON public.field_tests
  FOR ALL TO authenticated
  USING (public.st_current_role() = 'core' AND field_workflow = 'core_drill')
  WITH CHECK (public.st_current_role() = 'core' AND field_workflow = 'core_drill');

-- 3. nothing else ---------------------------------------------------------------------------
-- field_tests: a core user only ever sees core-workflow rows, even where an existing policy
-- says "any signed-in role may read".
DROP POLICY IF EXISTS "field_tests core role limit" ON public.field_tests;
CREATE POLICY "field_tests core role limit" ON public.field_tests
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.st_current_role() IS DISTINCT FROM 'core' OR field_workflow = 'core_drill')
  WITH CHECK (public.st_current_role() IS DISTINCT FROM 'core' OR field_workflow = 'core_drill');

-- Every other table with row level security: no rows, no writes for a core user.
-- Allowed for a core user: core_drills and field_tests (above), plus the tables the sign-in
-- screen needs (own profile, user list, shared settings).
DO $$
DECLARE
  t record;
  allowed text[] := ARRAY['core_drills', 'field_tests', 'st_user_profiles', 'st_users', 'labtrak_shared'];
  no_rls text[] := ARRAY[]::text[];
BEGIN
  FOR t IN
    SELECT c.relname, c.relrowsecurity
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY c.relname
  LOOP
    IF t.relname = ANY (allowed) THEN CONTINUE; END IF;
    IF NOT t.relrowsecurity THEN
      no_rls := no_rls || t.relname::text;
      CONTINUE;
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS "core role excluded" ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY "core role excluded" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
      'USING (public.st_current_role() IS DISTINCT FROM ''core'') '
      'WITH CHECK (public.st_current_role() IS DISTINCT FROM ''core'')',
      t.relname
    );
  END LOOP;
  IF array_length(no_rls, 1) IS NOT NULL THEN
    RAISE NOTICE 'Tables WITHOUT row level security (a core user is not excluded from these): %', array_to_string(no_rls, ', ');
  END IF;
END $$;

-- 4. shared test number ---------------------------------------------------------------------
-- Highest numeric test_no in samples + field_tests for the current FY/CY period. Returns one
-- number, no rows, so a core-only login can start a session without reading samples.
CREATE OR REPLACE FUNCTION public.st_last_test_no(p_category text, p_since timestamptz)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'core')
    THEN (
      SELECT MAX(n) FROM (
        SELECT NULLIF(regexp_replace(s.test_no, '\D', '', 'g'), '')::bigint AS n
          FROM public.samples s
         WHERE s.test_category = p_category AND s.created_at >= p_since AND s.deleted_at IS NULL
        UNION ALL
        SELECT NULLIF(regexp_replace(f.test_no, '\D', '', 'g'), '')::bigint
          FROM public.field_tests f
         WHERE f.test_category = p_category AND f.created_at >= p_since
      ) x WHERE n < 1000000000
    )::integer
    ELSE NULL END
$$;
REVOKE ALL ON FUNCTION public.st_last_test_no(text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_last_test_no(text, timestamptz) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ================================================================================================
-- CHECK (run after the migration; read-only)
--   Tables with row level security that do NOT carry the core exclusion (expect only the five allowed):
--   SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
--      AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname IN ('core role excluded', 'field_tests core role limit'))
--    ORDER BY 1;
--   Tables with NO row level security at all (a core user can read these; expect none you care about):
--   SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity ORDER BY 1;
--
-- ROLLBACK (only if you must undo; leaves any existing core logins unable to sign in):
--   DROP POLICY IF EXISTS "core_drills core role" ON public.core_drills;
--   DROP POLICY IF EXISTS "field_tests core role" ON public.field_tests;
--   DROP POLICY IF EXISTS "field_tests core role limit" ON public.field_tests;
--   DO $$ DECLARE t record; BEGIN FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--     WHERE n.nspname = 'public' AND c.relkind = 'r' LOOP
--       EXECUTE format('DROP POLICY IF EXISTS "core role excluded" ON public.%I', t.relname); END LOOP; END $$;
--   DROP FUNCTION IF EXISTS public.st_last_test_no(text, timestamptz);
--   (the role CHECK may keep 'core'; it is harmless)
