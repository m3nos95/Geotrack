-- LabTrak full Row Level Security (RLS) lockdown.
-- Run once in the Supabase SQL Editor after earlier migrations (including 20261224_consultant_portal.sql).
-- Safe to re-run (idempotent). Rollback: supabase/migrations/20261229_rls_lockdown_rollback.sql.
-- If an earlier copy of this file was already run, also run 20261229_rls_lockdown_sos_hotfix.sql
-- (re-running this corrected file does the same thing).

BEGIN;

-- 1. Core SECURITY DEFINER helpers (wrapped auth.uid(), locked search_path) ----------------

CREATE OR REPLACE FUNCTION public.st_current_role()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT role FROM public.st_user_profiles
  WHERE auth_user_id = (SELECT auth.uid()) AND active = TRUE
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.st_is_admin()
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(public.st_current_role() IN ('admin', 'section_admin'), FALSE)
$$;

CREATE OR REPLACE FUNCTION public.st_is_staff()
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(
    public.st_current_role() IN (
      'admin', 'section_admin', 'lab', 'field', 'concrete',
      'hotmix', 'precast', 'chemlab'
    ),
    FALSE
  )
$$;

CREATE OR REPLACE FUNCTION public.st_can_approve_reports()
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(
    public.st_is_admin()
    OR EXISTS (
      SELECT 1 FROM public.st_user_profiles
      WHERE auth_user_id = (SELECT auth.uid())
        AND active = TRUE
        AND can_approve_reports = TRUE
    ),
    FALSE
  )
$$;

CREATE OR REPLACE FUNCTION public.st_app_user_id()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT app_user_id FROM public.st_user_profiles
  WHERE auth_user_id = (SELECT auth.uid()) AND active = TRUE
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.st_profile_name()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT display_name FROM public.st_user_profiles
  WHERE auth_user_id = (SELECT auth.uid()) AND active = TRUE
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.project_visible_to_current_pm(manager TEXT)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.st_current_role() = 'pm'
    AND manager IS NOT NULL
    AND btrim(manager) <> ''
    AND (
      manager = public.st_app_user_id()
      OR lower(btrim(manager)) = lower(btrim(COALESCE(public.st_profile_name(), '')))
    )
$$;

CREATE OR REPLACE FUNCTION public.contract_visible_to_current_pm(p_contract TEXT)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.st_current_role() = 'pm'
    AND p_contract IS NOT NULL
    AND btrim(p_contract) <> ''
    AND EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.deleted_at IS NULL
        AND p.contract IS NOT NULL
        AND lower(btrim(p.contract)) = lower(btrim(p_contract))
        AND public.project_visible_to_current_pm(p.project_manager)
    )
$$;

CREATE OR REPLACE FUNCTION public.concrete_set_visible_to_current_pm(p_set_id TEXT)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.st_current_role() = 'pm'
    AND p_set_id IS NOT NULL
    AND btrim(p_set_id) <> ''
    AND EXISTS (
      SELECT 1
      FROM public.concrete_sets s
      WHERE s.id = p_set_id
        AND public.contract_visible_to_current_pm(s.contract)
    )
$$;

REVOKE ALL ON FUNCTION public.st_current_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.st_is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.st_is_staff() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.st_can_approve_reports() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.st_app_user_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.st_profile_name() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.project_visible_to_current_pm(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.contract_visible_to_current_pm(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.concrete_set_visible_to_current_pm(TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.st_current_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.st_is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.st_is_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.st_can_approve_reports() TO authenticated;
GRANT EXECUTE ON FUNCTION public.st_app_user_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.st_profile_name() TO authenticated;
GRANT EXECUTE ON FUNCTION public.project_visible_to_current_pm(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.contract_visible_to_current_pm(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.concrete_set_visible_to_current_pm(TEXT) TO authenticated;

-- 2. Enable RLS on every public table, drop starter USING (true) policies, revoke anon ----

DO $$
DECLARE
  t record;
  pol record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY c.relname
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
  END LOOP;

  -- Drop any leftover starter / dev open policies or policies granted to anon/public
  FOR pol IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND permissive = 'PERMISSIVE'
      AND (
        policyname LIKE 'labtrak_%_all'
        OR policyname LIKE 'Allow all%'
        OR policyname LIKE '%anon legacy%'
        OR roles::text[] && ARRAY['anon', 'public']::text[]
        OR (COALESCE(qual, '') = 'true' AND COALESCE(with_check, '') = 'true')
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon;

-- 3. Tighten core and module policies with explicit role checks ---------------------------

-- st_user_profiles: self-read or admin; admin write only
DO $$
BEGIN
  IF to_regclass('public.st_user_profiles') IS NOT NULL THEN
    DROP POLICY IF EXISTS "profiles self read" ON public.st_user_profiles;
    DROP POLICY IF EXISTS "profiles admin write" ON public.st_user_profiles;
    CREATE POLICY "profiles self read" ON public.st_user_profiles
      FOR SELECT TO authenticated
      USING (auth_user_id = (SELECT auth.uid()) OR (SELECT public.st_is_admin()));
    CREATE POLICY "profiles admin write" ON public.st_user_profiles
      FOR ALL TO authenticated
      USING ((SELECT public.st_is_admin()))
      WITH CHECK ((SELECT public.st_is_admin()));
  END IF;
END $$;

-- st_users: read-only for signed-in non-supplier roles; admin write only
DO $$
BEGIN
  IF to_regclass('public.st_users') IS NOT NULL THEN
    DROP POLICY IF EXISTS "st_users authenticated read" ON public.st_users;
    DROP POLICY IF EXISTS "st_users admin write" ON public.st_users;
    CREATE POLICY "st_users authenticated read" ON public.st_users
      FOR SELECT TO authenticated
      USING (
        (SELECT public.st_current_role()) IS NOT NULL
        AND (SELECT public.st_current_role()) <> 'supplier'
      );
    CREATE POLICY "st_users admin write" ON public.st_users
      FOR ALL TO authenticated
      USING ((SELECT public.st_is_admin()))
      WITH CHECK ((SELECT public.st_is_admin()));
  END IF;
END $$;

-- labtrak_shared: read as before the lockdown (20261212_source_supply_hardening.sql):
--   'sos' row (Source of Supply workspace) only for admin, section_admin, lab;
--   other rows for any signed-in role except pm and supplier.
-- staff insert/update; admin delete
DO $$
BEGIN
  IF to_regclass('public.labtrak_shared') IS NOT NULL THEN
    DROP POLICY IF EXISTS "labtrak_shared staff write" ON public.labtrak_shared;
    DROP POLICY IF EXISTS "labtrak_shared staff read" ON public.labtrak_shared;
    DROP POLICY IF EXISTS "labtrak_shared staff insert" ON public.labtrak_shared;
    DROP POLICY IF EXISTS "labtrak_shared staff update" ON public.labtrak_shared;
    DROP POLICY IF EXISTS "labtrak_shared admin delete" ON public.labtrak_shared;

    DROP POLICY IF EXISTS "labtrak_shared staff all" ON public.labtrak_shared;
    DROP POLICY IF EXISTS "labtrak_shared_all" ON public.labtrak_shared;

    CREATE POLICY "labtrak_shared staff read" ON public.labtrak_shared
      FOR SELECT TO authenticated
      USING (
        (SELECT public.st_current_role()) IS NOT NULL
        AND (SELECT public.st_current_role()) NOT IN ('pm', 'supplier')
        AND (
          id <> 'sos'
          OR (SELECT public.st_current_role()) IN ('admin', 'section_admin', 'lab')
        )
      );
    CREATE POLICY "labtrak_shared staff insert" ON public.labtrak_shared
      FOR INSERT TO authenticated
      WITH CHECK (
        (SELECT public.st_is_staff())
        AND (id <> 'sos' OR (SELECT public.st_current_role()) IN ('admin', 'section_admin', 'lab'))
      );
    CREATE POLICY "labtrak_shared staff update" ON public.labtrak_shared
      FOR UPDATE TO authenticated
      USING (
        (SELECT public.st_is_staff())
        AND (id <> 'sos' OR (SELECT public.st_current_role()) IN ('admin', 'section_admin', 'lab'))
      )
      WITH CHECK (
        (SELECT public.st_is_staff())
        AND (id <> 'sos' OR (SELECT public.st_current_role()) IN ('admin', 'section_admin', 'lab'))
      );
    CREATE POLICY "labtrak_shared admin delete" ON public.labtrak_shared
      FOR DELETE TO authenticated
      USING ((SELECT public.st_is_admin()));
  END IF;
END $$;

-- projects: staff read all; PM read own non-deleted; consultant read via 20261224 policy; admin write
DO $$
BEGIN
  IF to_regclass('public.projects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "projects staff read" ON public.projects;
    DROP POLICY IF EXISTS "projects authenticated read" ON public.projects;
    DROP POLICY IF EXISTS "projects admin insert" ON public.projects;
    DROP POLICY IF EXISTS "projects admin update" ON public.projects;
    DROP POLICY IF EXISTS "projects no hard delete" ON public.projects;

    CREATE POLICY "projects authenticated read" ON public.projects
      FOR SELECT TO authenticated
      USING (
        (SELECT public.st_is_staff())
        OR (
          (SELECT public.st_current_role()) = 'pm'
          AND deleted_at IS NULL
          AND public.project_visible_to_current_pm(project_manager)
        )
      );

    DROP POLICY IF EXISTS "projects consultant select" ON public.projects;
    IF to_regprocedure('public.project_visible_to_current_consultant(uuid)') IS NOT NULL THEN
      CREATE POLICY "projects consultant select" ON public.projects
        FOR SELECT TO authenticated
        USING (
          (SELECT public.st_current_role()) = 'consultant'
          AND deleted_at IS NULL
          AND public.project_visible_to_current_consultant(id)
        );
    END IF;
    CREATE POLICY "projects admin insert" ON public.projects
      FOR INSERT TO authenticated
      WITH CHECK ((SELECT public.st_is_admin()));
    CREATE POLICY "projects admin update" ON public.projects
      FOR UPDATE TO authenticated
      USING ((SELECT public.st_is_admin()))
      WITH CHECK ((SELECT public.st_is_admin()));
    CREATE POLICY "projects no hard delete" ON public.projects
      FOR DELETE TO authenticated
      USING (FALSE);
  END IF;
END $$;

-- samples: staff read/write; PM read own non-deleted contracts; consultant read via 20261224 policy
DO $$
BEGIN
  IF to_regclass('public.samples') IS NOT NULL THEN
    DROP POLICY IF EXISTS "samples staff all" ON public.samples;
    DROP POLICY IF EXISTS "samples pm read" ON public.samples;
    CREATE POLICY "samples pm read" ON public.samples
      FOR SELECT TO authenticated
      USING (
        (SELECT public.st_current_role()) = 'pm'
        AND deleted_at IS NULL
        AND public.contract_visible_to_current_pm(contract)
      );
  END IF;
END $$;

-- sos_letters: PM read own non-deleted contracts
DO $$
BEGIN
  IF to_regclass('public.sos_letters') IS NOT NULL THEN
    DROP POLICY IF EXISTS "sos_letters pm read" ON public.sos_letters;
    CREATE POLICY "sos_letters pm read" ON public.sos_letters
      FOR SELECT TO authenticated
      USING (
        (SELECT public.st_current_role()) = 'pm'
        AND deleted_at IS NULL
        AND public.contract_visible_to_current_pm(contract)
      );
  END IF;
END $$;

-- field_tests: staff read all; PM read own contracts; core read/write core_drill only
DO $$
BEGIN
  IF to_regclass('public.field_tests') IS NOT NULL THEN
    DROP POLICY IF EXISTS "field_tests authenticated read" ON public.field_tests;
    CREATE POLICY "field_tests authenticated read" ON public.field_tests
      FOR SELECT TO authenticated
      USING (
        (SELECT public.st_is_staff())
        OR ((SELECT public.st_current_role()) = 'core' AND field_workflow = 'core_drill')
        OR (
          (SELECT public.st_current_role()) = 'pm'
          AND public.contract_visible_to_current_pm(contract)
        )
      );
  END IF;
END $$;

-- core_drills: staff + core only
DO $$
BEGIN
  IF to_regclass('public.core_drills') IS NOT NULL THEN
    DROP POLICY IF EXISTS "core_drills authenticated read" ON public.core_drills;
    CREATE POLICY "core_drills authenticated read" ON public.core_drills
      FOR SELECT TO authenticated
      USING (
        (SELECT public.st_is_staff())
        OR (SELECT public.st_current_role()) = 'core'
      );
  END IF;
END $$;

-- concrete_sets: staff read all; PM read own contracts (suppliers use concrete_sets_supplier view)
DO $$
BEGIN
  IF to_regclass('public.concrete_sets') IS NOT NULL THEN
    DROP POLICY IF EXISTS "concrete_sets authenticated read" ON public.concrete_sets;
    CREATE POLICY "concrete_sets authenticated read" ON public.concrete_sets
      FOR SELECT TO authenticated
      USING (
        (SELECT public.st_is_staff())
        OR (
          (SELECT public.st_current_role()) = 'pm'
          AND public.contract_visible_to_current_pm(contract)
        )
      );
  END IF;
END $$;

-- concrete_cylinders: staff read all; PM read own sets (suppliers use concrete_cylinders_supplier view)
DO $$
BEGIN
  IF to_regclass('public.concrete_cylinders') IS NOT NULL THEN
    DROP POLICY IF EXISTS "concrete_cylinders authenticated read" ON public.concrete_cylinders;
    CREATE POLICY "concrete_cylinders authenticated read" ON public.concrete_cylinders
      FOR SELECT TO authenticated
      USING (
        (SELECT public.st_is_staff())
        OR (
          (SELECT public.st_current_role()) = 'pm'
          AND public.concrete_set_visible_to_current_pm(set_id)
        )
      );
  END IF;
END $$;

-- st_cal_notes & st_hub_notes: staff only
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['st_cal_notes', 'st_hub_notes'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "%s authenticated read" ON public.%I', t, t);
      EXECUTE format('DROP POLICY IF EXISTS "%s authenticated write" ON public.%I', t, t);
      EXECUTE format('DROP POLICY IF EXISTS "%s staff all" ON public.%I', t, t);
      EXECUTE format(
        'CREATE POLICY "%s staff all" ON public.%I FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()))',
        t, t
      );
    END IF;
  END LOOP;
END $$;

-- st_audit_log: staff read & insert only; no update/delete
DO $$
BEGIN
  IF to_regclass('public.st_audit_log') IS NOT NULL THEN
    DROP POLICY IF EXISTS "audit authenticated read" ON public.st_audit_log;
    DROP POLICY IF EXISTS "audit authenticated insert" ON public.st_audit_log;
    DROP POLICY IF EXISTS "audit no update" ON public.st_audit_log;
    DROP POLICY IF EXISTS "audit no delete" ON public.st_audit_log;

    CREATE POLICY "audit authenticated read" ON public.st_audit_log
      FOR SELECT TO authenticated
      USING ((SELECT public.st_is_staff()));
    CREATE POLICY "audit authenticated insert" ON public.st_audit_log
      FOR INSERT TO authenticated
      WITH CHECK ((SELECT public.st_is_staff()));
    CREATE POLICY "audit no update" ON public.st_audit_log
      FOR UPDATE TO authenticated
      USING (FALSE) WITH CHECK (FALSE);
    CREATE POLICY "audit no delete" ON public.st_audit_log
      FOR DELETE TO authenticated
      USING (FALSE);
  END IF;
END $$;

-- st_report_versions: staff read; lab/admin insert; approver update; no delete
DO $$
BEGIN
  IF to_regclass('public.st_report_versions') IS NOT NULL THEN
    DROP POLICY IF EXISTS "report_versions authenticated read" ON public.st_report_versions;
    CREATE POLICY "report_versions authenticated read" ON public.st_report_versions
      FOR SELECT TO authenticated
      USING ((SELECT public.st_is_staff()));
  END IF;
END $$;

-- sample_history: staff read/insert only
DO $$
BEGIN
  IF to_regclass('public.sample_history') IS NOT NULL THEN
    DROP POLICY IF EXISTS "sample_history staff all" ON public.sample_history;
    DROP POLICY IF EXISTS "sample_history staff read" ON public.sample_history;
    DROP POLICY IF EXISTS "sample_history authenticated read" ON public.sample_history;
    CREATE POLICY "sample_history staff read" ON public.sample_history
      FOR SELECT TO authenticated
      USING ((SELECT public.st_is_staff()));
  END IF;
END $$;

-- labtrak_glossary: staff only
DO $$
BEGIN
  IF to_regclass('public.labtrak_glossary') IS NOT NULL THEN
    DROP POLICY IF EXISTS "labtrak_glossary staff all" ON public.labtrak_glossary;
    CREATE POLICY "labtrak_glossary staff all" ON public.labtrak_glossary
      FOR ALL TO authenticated
      USING ((SELECT public.st_is_staff()))
      WITH CHECK ((SELECT public.st_is_staff()));
  END IF;
END $$;

-- lab_spec_config: staff read, admin write
DO $$
BEGIN
  IF to_regclass('public.lab_spec_config') IS NOT NULL THEN
    DROP POLICY IF EXISTS "lab_spec_config staff read" ON public.lab_spec_config;
    CREATE POLICY "lab_spec_config staff read" ON public.lab_spec_config
      FOR SELECT TO authenticated
      USING ((SELECT public.st_is_staff()));
  END IF;
END $$;

-- All r18_* tables: CCRL read-only, staff access preserved
DO $$
DECLARE
  tbl text;
BEGIN
  FOR tbl IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relname LIKE 'r18_%' ESCAPE ''
    ORDER BY c.relname
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "r18 ccrl read" ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY "r18 ccrl read" ON public.%I FOR SELECT TO authenticated USING ((SELECT public.st_current_role()) = ''ccrl'')',
      tbl
    );
    EXECUTE format('DROP POLICY IF EXISTS "ccrl no write" ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY "ccrl no write" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (TRUE) WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''ccrl'')',
      tbl
    );
  END LOOP;
END $$;

-- 4. Defense-in-depth RESTRICTIVE policies for every restricted role ----------------------

-- 4a. PM: read-only on assigned projects + related packets, read-only on sign-in/config, excluded from all else
DO $$
DECLARE
  t record;
  tname text;
  pm_allowed text[] := ARRAY[
    'projects', 'sos_letters', 'samples', 'field_tests',
    'concrete_sets', 'concrete_cylinders',
    'st_user_profiles', 'st_users', 'labtrak_shared'
  ];
BEGIN
  IF to_regclass('public.projects') IS NOT NULL THEN
    DROP POLICY IF EXISTS "pm projects scope" ON public.projects;
    CREATE POLICY "pm projects scope" ON public.projects
      AS RESTRICTIVE FOR ALL TO authenticated
      USING (
        (SELECT public.st_current_role()) IS DISTINCT FROM 'pm'
        OR (deleted_at IS NULL AND public.project_visible_to_current_pm(project_manager))
      )
      WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM 'pm');
  END IF;

  IF to_regclass('public.sos_letters') IS NOT NULL THEN
    DROP POLICY IF EXISTS "pm sos_letters scope" ON public.sos_letters;
    CREATE POLICY "pm sos_letters scope" ON public.sos_letters
      AS RESTRICTIVE FOR ALL TO authenticated
      USING (
        (SELECT public.st_current_role()) IS DISTINCT FROM 'pm'
        OR (deleted_at IS NULL AND public.contract_visible_to_current_pm(contract))
      )
      WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM 'pm');
  END IF;

  IF to_regclass('public.samples') IS NOT NULL THEN
    DROP POLICY IF EXISTS "pm samples scope" ON public.samples;
    CREATE POLICY "pm samples scope" ON public.samples
      AS RESTRICTIVE FOR ALL TO authenticated
      USING (
        (SELECT public.st_current_role()) IS DISTINCT FROM 'pm'
        OR (deleted_at IS NULL AND public.contract_visible_to_current_pm(contract))
      )
      WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM 'pm');
  END IF;

  IF to_regclass('public.field_tests') IS NOT NULL THEN
    DROP POLICY IF EXISTS "pm field_tests scope" ON public.field_tests;
    CREATE POLICY "pm field_tests scope" ON public.field_tests
      AS RESTRICTIVE FOR ALL TO authenticated
      USING (
        (SELECT public.st_current_role()) IS DISTINCT FROM 'pm'
        OR public.contract_visible_to_current_pm(contract)
      )
      WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM 'pm');
  END IF;

  IF to_regclass('public.concrete_sets') IS NOT NULL THEN
    DROP POLICY IF EXISTS "pm concrete_sets scope" ON public.concrete_sets;
    CREATE POLICY "pm concrete_sets scope" ON public.concrete_sets
      AS RESTRICTIVE FOR ALL TO authenticated
      USING (
        (SELECT public.st_current_role()) IS DISTINCT FROM 'pm'
        OR public.contract_visible_to_current_pm(contract)
      )
      WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM 'pm');
  END IF;

  IF to_regclass('public.concrete_cylinders') IS NOT NULL THEN
    DROP POLICY IF EXISTS "pm concrete_cylinders scope" ON public.concrete_cylinders;
    CREATE POLICY "pm concrete_cylinders scope" ON public.concrete_cylinders
      AS RESTRICTIVE FOR ALL TO authenticated
      USING (
        (SELECT public.st_current_role()) IS DISTINCT FROM 'pm'
        OR public.concrete_set_visible_to_current_pm(set_id)
      )
      WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM 'pm');
  END IF;

  FOREACH tname IN ARRAY ARRAY['st_users', 'labtrak_shared'] LOOP
    IF to_regclass('public.' || tname) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "pm no write" ON public.%I', tname);
      EXECUTE format(
        'CREATE POLICY "pm no write" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (TRUE) WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''pm'')',
        tname
      );
    END IF;
  END LOOP;

  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
    ORDER BY c.relname
  LOOP
    IF t.relname = ANY (pm_allowed) THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS "pm role excluded" ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY "pm role excluded" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.st_current_role()) IS DISTINCT FROM ''pm'') WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''pm'')',
      t.relname
    );
  END LOOP;
END $$;

-- 4b. CCRL: read-only on r18_* + sign-in/config, excluded from all non-R-18 tables
DO $$
DECLARE
  t record;
  tname text;
  ccrl_config text[] := ARRAY['st_user_profiles', 'st_users', 'labtrak_shared'];
BEGIN
  FOREACH tname IN ARRAY ARRAY['st_users', 'labtrak_shared'] LOOP
    IF to_regclass('public.' || tname) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "ccrl no write" ON public.%I', tname);
      EXECUTE format(
        'CREATE POLICY "ccrl no write" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (TRUE) WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''ccrl'')',
        tname
      );
    END IF;
  END LOOP;

  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
    ORDER BY c.relname
  LOOP
    IF t.relname LIKE 'r18_%' ESCAPE '' OR t.relname = ANY (ccrl_config) THEN
      CONTINUE;
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS "ccrl role excluded" ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY "ccrl role excluded" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.st_current_role()) IS DISTINCT FROM ''ccrl'') WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''ccrl'')',
      t.relname
    );
  END LOOP;
END $$;

-- 4c. Supplier: excluded from every table except supplier_profiles, mix_designs, st_user_profiles
DO $$
DECLARE
  t record;
  supplier_allowed text[] := ARRAY['supplier_profiles', 'mix_designs', 'st_user_profiles'];
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
    ORDER BY c.relname
  LOOP
    IF t.relname = ANY (supplier_allowed) THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS "supplier role excluded" ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY "supplier role excluded" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.st_current_role()) IS DISTINCT FROM ''supplier'') WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''supplier'')',
      t.relname
    );
  END LOOP;
END $$;

-- 4d. Core: read-only on sign-in/config, excluded from all except core_drills & core field_tests
DO $$
DECLARE
  t record;
  tname text;
  core_allowed text[] := ARRAY['core_drills', 'field_tests', 'st_user_profiles', 'st_users', 'labtrak_shared'];
BEGIN
  FOREACH tname IN ARRAY ARRAY['st_users', 'labtrak_shared'] LOOP
    IF to_regclass('public.' || tname) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS "core no write" ON public.%I', tname);
      EXECUTE format(
        'CREATE POLICY "core no write" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (TRUE) WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''core'')',
        tname
      );
    END IF;
  END LOOP;

  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
    ORDER BY c.relname
  LOOP
    IF t.relname = ANY (core_allowed) THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS "core role excluded" ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY "core role excluded" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.st_current_role()) IS DISTINCT FROM ''core'') WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''core'')',
      t.relname
    );
  END LOOP;
END $$;

-- 4e. Consultant: ensure exclusion covers every table outside 20261224_consultant_portal.sql allow-list
DO $$
DECLARE
  t record;
  consultant_allowed text[] := ARRAY[
    'projects', 'consultant_projects', 'sos_letters', 'samples',
    'st_user_profiles', 'st_users', 'labtrak_shared'
  ];
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
    ORDER BY c.relname
  LOOP
    IF t.relname = ANY (consultant_allowed) THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS "consultant role excluded" ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY "consultant role excluded" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.st_current_role()) IS DISTINCT FROM ''consultant'') WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''consultant'')',
      t.relname
    );
  END LOOP;
END $$;

-- 5. Storage bucket policies (concrete-tickets) -------------------------------------------

DO $$
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN RETURN; END IF;
  BEGIN
    DROP POLICY IF EXISTS concrete_tickets_storage_staff_select ON storage.objects;
    DROP POLICY IF EXISTS concrete_tickets_storage_staff_insert ON storage.objects;
    DROP POLICY IF EXISTS concrete_tickets_storage_supplier_select ON storage.objects;
    DROP POLICY IF EXISTS concrete_tickets_storage_supplier_insert ON storage.objects;

    CREATE POLICY concrete_tickets_storage_staff_select ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'concrete-tickets'
        AND (SELECT public.st_is_staff())
      );

    CREATE POLICY concrete_tickets_storage_staff_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'concrete-tickets'
        AND (SELECT public.st_is_staff())
        AND split_part(name, '/', 1) = 'field-photo'
      );

    CREATE POLICY concrete_tickets_storage_supplier_select ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'concrete-tickets'
        AND (SELECT public.st_current_role()) = 'supplier'
        AND split_part(name, '/', 1) IN (SELECT unnest(public.st_supplier_plant_keys()))
      );

    CREATE POLICY concrete_tickets_storage_supplier_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'concrete-tickets'
        AND (SELECT public.st_current_role()) = 'supplier'
        AND split_part(name, '/', 1) = (SELECT public.st_app_user_id())
      );
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipped storage.objects policy update (insufficient_privilege — manage via Storage dashboard if needed)';
  END;
END $$;

-- 6. Indexes supporting RLS filter predicates ---------------------------------------------

DO $$
BEGIN
  IF to_regclass('public.st_user_profiles') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_st_user_profiles_auth_active
      ON public.st_user_profiles (auth_user_id) WHERE active = TRUE;
  END IF;
  IF to_regclass('public.projects') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_projects_pm_active
      ON public.projects (project_manager) WHERE deleted_at IS NULL;
  END IF;
  IF to_regclass('public.samples') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_samples_contract_active
      ON public.samples (contract) WHERE deleted_at IS NULL;
  END IF;
  IF to_regclass('public.field_tests') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_field_tests_contract
      ON public.field_tests (contract);
  END IF;
  IF to_regclass('public.concrete_sets') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_concrete_sets_contract
      ON public.concrete_sets (contract);
  END IF;
  IF to_regclass('public.concrete_cylinders') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_concrete_cylinders_set_id
      ON public.concrete_cylinders (set_id);
  END IF;
  IF to_regclass('public.sos_letters') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_sos_letters_contract_active
      ON public.sos_letters (contract) WHERE deleted_at IS NULL;
  END IF;
END $$;

-- R-18 staff access. The lockdown drops the old open policies on the r18_* tables
-- and only adds CCRL read, so staff lost R-18. Give staff back read/write on the
-- R-18 workspace tables only. The evaluation, checklist and method tables
-- (r18_evaluations, r18_evaluation_audit, r18_checklist_templates,
-- r18_inhouse_methods, r18_catalog_sync_log, r18_test_methods, r18_procedures,
-- r18_procedure_records, r18_form_templates) keep their own scoped policies.
-- Same block as supabase/migrations/20261230_r18_staff_access.sql and the live
-- hotfix 20261230_r18_staff_access_fix_v2.sql. Safe to run again. No data changes.
DO $$
DECLARE tbl text;
BEGIN
  FOR tbl IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'r18\_%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "r18 staff all" ON public.%I', tbl);
    IF tbl = ANY (ARRAY[
      'r18_labs', 'r18_sections', 'r18_revisions', 'r18_equipment',
      'r18_reports', 'r18_users', 'r18_trainings'
    ]) THEN
      EXECUTE format('CREATE POLICY "r18 staff all" ON public.%I FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()))', tbl);
    END IF;
  END LOOP;
END $$;


COMMIT;

NOTIFY pgrst, 'reload schema';
