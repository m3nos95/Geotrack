-- Consultant portal role: read-only access to source letters and completed lab reports
-- for projects explicitly assigned to each consultant by an administrator.
-- Run once in the Supabase SQL editor, after the earlier migrations. Safe to run again.
--
-- What it does
--   1. Adds the 'consultant' role to st_user_profiles.
--   2. Creates public.consultant_projects to link consultant users (by app_user_id) to projects.
--      Only admins/section_admins can insert/update/delete assignments; a consultant can only
--      read their own assignment rows.
--   3. Restricts public.projects, public.sos_letters, and public.samples so a consultant sees
--      ONLY their assigned projects, source letters on those contracts, and completed/approved
--      lab reports on those contracts. Consultants can never write to any table and can never
--      see another consultant's projects, letters, or reports.
--   4. Adds a RESTRICTIVE policy to every other RLS-enabled table in public (field_tests,
--      concrete_sets, concrete_cylinders, core_drills, mix_designs, concrete_tickets, r18_*,
--      borelog_*, geotrak_*, contrak_*, supplier_profiles, etc.) so a consultant gets zero
--      rows and cannot write anywhere else.

BEGIN;

-- 1. Role list ---------------------------------------------------------------------------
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
    'hotmix', 'precast', 'chemlab', 'supplier', 'pm', 'ccrl', 'core', 'consultant'
  ));

-- 2. Consultant-to-project assignments ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.consultant_projects (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consultant_user_id TEXT NOT NULL,
  project_id         UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by         TEXT NOT NULL DEFAULT '',
  UNIQUE (consultant_user_id, project_id)
);

CREATE INDEX IF NOT EXISTS idx_consultant_projects_user
  ON public.consultant_projects (consultant_user_id);
CREATE INDEX IF NOT EXISTS idx_consultant_projects_project
  ON public.consultant_projects (project_id);

ALTER TABLE public.consultant_projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "consultant_projects admin all" ON public.consultant_projects;
DROP POLICY IF EXISTS "consultant_projects self read" ON public.consultant_projects;
DROP POLICY IF EXISTS "labtrak_consultant_projects_all" ON public.consultant_projects;

CREATE POLICY "consultant_projects admin all" ON public.consultant_projects
  FOR ALL TO authenticated
  USING ((SELECT public.st_is_admin()))
  WITH CHECK ((SELECT public.st_is_admin()));

CREATE POLICY "consultant_projects self read" ON public.consultant_projects
  FOR SELECT TO authenticated
  USING (
    (SELECT public.st_current_role()) = 'consultant'
    AND consultant_user_id = (SELECT public.st_app_user_id())
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.consultant_projects TO authenticated;

-- 3. Helper functions --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.project_visible_to_current_consultant(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT (SELECT public.st_current_role()) = 'consultant'
    AND p_project_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.consultant_projects cp
      WHERE cp.project_id = p_project_id
        AND cp.consultant_user_id = (SELECT public.st_app_user_id())
    )
$$;

CREATE OR REPLACE FUNCTION public.contract_visible_to_current_consultant(p_contract TEXT)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT (SELECT public.st_current_role()) = 'consultant'
    AND p_contract IS NOT NULL
    AND btrim(p_contract) <> ''
    AND EXISTS (
      SELECT 1
      FROM public.consultant_projects cp
      JOIN public.projects p ON p.id = cp.project_id
      WHERE cp.consultant_user_id = (SELECT public.st_app_user_id())
        AND p.deleted_at IS NULL
        AND p.contract IS NOT NULL
        AND lower(btrim(p.contract)) = lower(btrim(p_contract))
    )
$$;

REVOKE ALL ON FUNCTION public.project_visible_to_current_consultant(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.contract_visible_to_current_consultant(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_visible_to_current_consultant(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.contract_visible_to_current_consultant(TEXT) TO authenticated;

-- 4. Scoped read-only policies on projects, sos_letters, and samples ---------------------
DROP POLICY IF EXISTS "projects consultant limit" ON public.projects;
CREATE POLICY "projects consultant limit" ON public.projects
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (
    (SELECT public.st_current_role()) IS DISTINCT FROM 'consultant'
    OR (deleted_at IS NULL AND public.project_visible_to_current_consultant(id))
  )
  WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM 'consultant');

DO $$
BEGIN
  IF to_regclass('public.sos_letters') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sos_letters' AND policyname = 'sos_letters staff read') THEN
      ALTER POLICY "sos_letters staff read" ON public.sos_letters
        USING ((SELECT public.st_current_role()) IS NOT NULL AND (SELECT public.st_current_role()) NOT IN ('pm', 'supplier', 'consultant'));
    END IF;
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sos_letters' AND policyname = 'sos_letters staff insert') THEN
      ALTER POLICY "sos_letters staff insert" ON public.sos_letters
        WITH CHECK ((SELECT public.st_current_role()) IS NOT NULL AND (SELECT public.st_current_role()) NOT IN ('pm', 'supplier', 'consultant'));
    END IF;
  END IF;
END $$;

DROP POLICY IF EXISTS "sos_letters consultant read" ON public.sos_letters;
CREATE POLICY "sos_letters consultant read" ON public.sos_letters
  FOR SELECT TO authenticated
  USING (
    (SELECT public.st_current_role()) = 'consultant'
    AND deleted_at IS NULL
    AND public.contract_visible_to_current_consultant(contract)
  );

DROP POLICY IF EXISTS "sos_letters consultant limit" ON public.sos_letters;
CREATE POLICY "sos_letters consultant limit" ON public.sos_letters
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (
    (SELECT public.st_current_role()) IS DISTINCT FROM 'consultant'
    OR (deleted_at IS NULL AND public.contract_visible_to_current_consultant(contract))
  )
  WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM 'consultant');

DO $$
BEGIN
  IF to_regclass('public.samples') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'samples' AND policyname = 'samples authenticated read') THEN
      ALTER POLICY "samples authenticated read" ON public.samples
        USING ((SELECT public.st_current_role()) IS NOT NULL AND (SELECT public.st_current_role()) NOT IN ('pm', 'supplier', 'consultant'));
    END IF;
  END IF;
END $$;

DROP POLICY IF EXISTS "samples consultant read" ON public.samples;
CREATE POLICY "samples consultant read" ON public.samples
  FOR SELECT TO authenticated
  USING (
    (SELECT public.st_current_role()) = 'consultant'
    AND deleted_at IS NULL
    AND COALESCE(archived, FALSE) = FALSE
    AND status IN ('complete', 'approved')
    AND public.contract_visible_to_current_consultant(contract)
  );

DROP POLICY IF EXISTS "samples consultant limit" ON public.samples;
CREATE POLICY "samples consultant limit" ON public.samples
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (
    (SELECT public.st_current_role()) IS DISTINCT FROM 'consultant'
    OR (
      deleted_at IS NULL
      AND COALESCE(archived, FALSE) = FALSE
      AND status IN ('complete', 'approved')
      AND public.contract_visible_to_current_consultant(contract)
    )
  )
  WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM 'consultant');

-- 5. Keep sign-in/config tables read-only for consultants --------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['st_users', 'labtrak_shared'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "consultant no write" ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY "consultant no write" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (TRUE) WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''consultant'')',
        t
      );
    END IF;
  END LOOP;
END $$;

-- 6. Deny every other RLS-enabled table in public ----------------------------------------
DO $$
DECLARE
  t record;
  allowed text[] := ARRAY[
    'projects', 'consultant_projects', 'sos_letters', 'samples',
    'st_user_profiles', 'st_users', 'labtrak_shared'
  ];
BEGIN
  FOR t IN
    SELECT c.relname, c.relrowsecurity
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY c.relname
  LOOP
    IF t.relname = ANY (allowed) THEN CONTINUE; END IF;
    IF NOT t.relrowsecurity THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS "consultant role excluded" ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY "consultant role excluded" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.st_current_role()) IS DISTINCT FROM ''consultant'') WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''consultant'')',
      t.relname
    );
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
