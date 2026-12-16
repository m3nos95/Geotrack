-- Copy LabTrak SQL: LabTrak source-of-truth setup, matching the current migrations.
-- Built from supabase/migrations (current migrations are the source of truth):
--   1. 20261207_labtrak_source.sql, verbatim: tables, audit columns, triggers,
--      LabTrak policies.
--   2. 20261215_labtrak_rls_speed.sql, verbatim: (SELECT st_current_role()) in
--      the samples / concrete / field test / core read and write policies, plus
--      the updated_at indexes.
--   3. Excerpts of 20261216_supplier_portal.sql, verbatim: the current
--      supplier_profiles policies (company-wide read; they need company_id and
--      st_supplier_company_id(), included here) and the drop of the old
--      concrete_sets / concrete_cylinders supplier read policies.
-- Later migrations do not change anything else this script touches.
-- Safe to run more than once. Paste it into the Supabase SQL editor and click Run.

-- ════ supabase/migrations/20261207_labtrak_source.sql ════
-- LabTrak source of truth. Run once in the Supabase SQL editor.
-- Soil, aggregate, field tests, cores, concrete, projects, mix designs, and
-- supplier company profiles live here. This is the only copy that counts for
-- every device and every LabTrak login. Browser storage is only a cache.
-- If this database is unreachable, LabTrak shows an error instead of treating
-- the device cache as the working list.
-- Creates public.supplier_profiles if it is missing (the company-profile
-- columns LabTrak already uses), ENABLE ROW LEVEL SECURITY and the same
-- authenticated / st_current_role() policies as mix designs, then adds
-- created_by / updated_by / updated_at where they were missing.
-- Concrete sets get owner_id (the same plant key as mix_designs.owner_id).
-- A supplier login can read only that plant's sets and cylinders. Staff keep
-- full read. Suppliers still cannot write sets or cylinders.
-- Auth and RLS stay LabTrak: labtrak_sb_url / labtrak_sb_anon_key, st_current_role().
-- BoreLog tables are not changed here. GeoTrak ~4GB reference layers stay on Google Drive.
-- Safe to run again. Existing rows are kept.

CREATE OR REPLACE FUNCTION public.st_current_role()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT role FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.st_app_user_id()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT app_user_id FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1
$$;

GRANT EXECUTE ON FUNCTION public.st_current_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.st_app_user_id() TO authenticated;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.samples
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.samples
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.samples
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.field_tests
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.field_tests
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.field_tests
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.core_drills
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.core_drills
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.core_drills
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.concrete_sets
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.concrete_sets
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.concrete_sets
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.concrete_cylinders
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.concrete_cylinders
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.concrete_cylinders
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.mix_designs
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.mix_designs
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.mix_designs
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS public.supplier_profiles (
  plant_key        TEXT PRIMARY KEY,
  company_name     TEXT NOT NULL,
  address          TEXT NOT NULL,
  phone            TEXT NOT NULL,
  email            TEXT NOT NULL,
  contact_name     TEXT NOT NULL,
  logo_data        TEXT NOT NULL,
  years_in_service INTEGER,
  note             TEXT NOT NULL DEFAULT '',
  updated_by       TEXT NOT NULL DEFAULT '',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT supplier_profiles_plant_key_check CHECK (
    plant_key = btrim(plant_key)
    AND length(plant_key) BETWEEN 1 AND 80
  ),
  CONSTRAINT supplier_profiles_company_check CHECK (
    length(btrim(company_name)) BETWEEN 1 AND 120
  ),
  CONSTRAINT supplier_profiles_address_check CHECK (
    length(btrim(address)) BETWEEN 1 AND 300
  ),
  CONSTRAINT supplier_profiles_phone_check CHECK (
    length(regexp_replace(phone, '[^0-9]', '', 'g')) BETWEEN 7 AND 20
    AND length(phone) <= 40
  ),
  CONSTRAINT supplier_profiles_email_check CHECK (
    email = btrim(email)
    AND length(email) <= 200
    AND email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  CONSTRAINT supplier_profiles_contact_check CHECK (
    length(btrim(contact_name)) BETWEEN 1 AND 80
  ),
  CONSTRAINT supplier_profiles_logo_check CHECK (
    logo_data ~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+$'
    AND length(logo_data) BETWEEN 32 AND 700000
  ),
  CONSTRAINT supplier_profiles_years_check CHECK (
    years_in_service IS NULL
    OR (years_in_service >= 0 AND years_in_service <= 200)
  ),
  CONSTRAINT supplier_profiles_note_check CHECK (length(note) <= 500)
);

ALTER TABLE public.supplier_profiles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.supplier_profiles FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.supplier_profiles TO authenticated;

DROP POLICY IF EXISTS "supplier_profiles_supplier_read" ON public.supplier_profiles;
CREATE POLICY "supplier_profiles_supplier_read" ON public.supplier_profiles
  FOR SELECT TO authenticated
  USING (
    public.st_current_role() = 'supplier'
    AND plant_key = public.st_app_user_id()
  );

DROP POLICY IF EXISTS "supplier_profiles_supplier_insert" ON public.supplier_profiles;
CREATE POLICY "supplier_profiles_supplier_insert" ON public.supplier_profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    public.st_current_role() = 'supplier'
    AND plant_key = public.st_app_user_id()
  );

DROP POLICY IF EXISTS "supplier_profiles_supplier_update" ON public.supplier_profiles;
CREATE POLICY "supplier_profiles_supplier_update" ON public.supplier_profiles
  FOR UPDATE TO authenticated
  USING (
    public.st_current_role() = 'supplier'
    AND plant_key = public.st_app_user_id()
  )
  WITH CHECK (
    public.st_current_role() = 'supplier'
    AND plant_key = public.st_app_user_id()
  );

DROP POLICY IF EXISTS "supplier_profiles_mix_reader" ON public.supplier_profiles;
CREATE POLICY "supplier_profiles_mix_reader" ON public.supplier_profiles
  FOR SELECT TO authenticated
  USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() != 'supplier'
  );

ALTER TABLE public.supplier_profiles
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.supplier_profiles
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.supplier_profiles
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
  IF to_regprocedure('public.set_updated_at()') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_projects_updated_at ON public.projects';
    EXECUTE 'CREATE TRIGGER trg_projects_updated_at BEFORE UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_samples_updated_at ON public.samples';
    EXECUTE 'CREATE TRIGGER trg_samples_updated_at BEFORE UPDATE ON public.samples FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_field_tests_updated_at ON public.field_tests';
    EXECUTE 'CREATE TRIGGER trg_field_tests_updated_at BEFORE UPDATE ON public.field_tests FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_core_drills_updated_at ON public.core_drills';
    EXECUTE 'CREATE TRIGGER trg_core_drills_updated_at BEFORE UPDATE ON public.core_drills FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_concrete_sets_updated_at ON public.concrete_sets';
    EXECUTE 'CREATE TRIGGER trg_concrete_sets_updated_at BEFORE UPDATE ON public.concrete_sets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_concrete_cylinders_updated_at ON public.concrete_cylinders';
    EXECUTE 'CREATE TRIGGER trg_concrete_cylinders_updated_at BEFORE UPDATE ON public.concrete_cylinders FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_mix_designs_updated_at ON public.mix_designs';
    EXECUTE 'CREATE TRIGGER trg_mix_designs_updated_at BEFORE UPDATE ON public.mix_designs FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_supplier_profiles_updated_at ON public.supplier_profiles';
    EXECUTE 'CREATE TRIGGER trg_supplier_profiles_updated_at BEFORE UPDATE ON public.supplier_profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
  END IF;
END $$;

-- A supplier login may read only its plant's concrete sets (owner_id =
-- mix_designs.owner_id = supplierPlantKey / st_app_user_id()). Staff keep
-- full read. Suppliers still cannot write sets or cylinders.

ALTER TABLE public.concrete_sets
  ADD COLUMN IF NOT EXISTS owner_id TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_concrete_sets_owner ON public.concrete_sets (owner_id);

DO $$
BEGIN
  IF to_regclass('public.mix_designs') IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.concrete_sets AS s
  SET owner_id = md.owner_id
  FROM public.mix_designs AS md
  WHERE COALESCE(btrim(s.owner_id), '') = ''
    AND COALESCE(btrim(md.owner_id), '') != ''
    AND md.id = NULLIF(s.materials #>> '{_labtrak,mixDesignId}', '');
END $$;

ALTER TABLE public.concrete_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.concrete_cylinders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "labtrak_concrete_sets_all" ON public.concrete_sets;
DROP POLICY IF EXISTS "labtrak_concrete_cylinders_all" ON public.concrete_cylinders;
DROP POLICY IF EXISTS "concrete_sets authenticated read" ON public.concrete_sets;
CREATE POLICY "concrete_sets authenticated read" ON public.concrete_sets
  FOR SELECT TO authenticated
  USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() != 'supplier'
  );

DROP POLICY IF EXISTS "concrete_sets supplier read" ON public.concrete_sets;
CREATE POLICY "concrete_sets supplier read" ON public.concrete_sets
  FOR SELECT TO authenticated
  USING (
    public.st_current_role() = 'supplier'
    AND owner_id != ''
    AND owner_id = public.st_app_user_id()
  );

DROP POLICY IF EXISTS "concrete_cylinders authenticated read" ON public.concrete_cylinders;
CREATE POLICY "concrete_cylinders authenticated read" ON public.concrete_cylinders
  FOR SELECT TO authenticated
  USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() != 'supplier'
  );

DROP POLICY IF EXISTS "concrete_cylinders supplier read" ON public.concrete_cylinders;
CREATE POLICY "concrete_cylinders supplier read" ON public.concrete_cylinders
  FOR SELECT TO authenticated
  USING (
    public.st_current_role() = 'supplier'
    AND EXISTS (
      SELECT 1
      FROM public.concrete_sets AS s
      WHERE s.id = concrete_cylinders.set_id
        AND s.owner_id != ''
        AND s.owner_id = public.st_app_user_id()
    )
  );

-- Soil/aggregate RLS hardening. Idempotent. Re-runnable.
-- samples: staff roles (not pm, not supplier) read all. pm keeps the existing
-- "samples pm read" project-scoped policy. public.samples has no owner_id /
-- plant key like concrete_sets.owner_id, so suppliers are excluded from
-- samples read entirely. They still read their own concrete sets via
-- 20261210_concrete_sets_supplier_read.sql.
-- lab_spec_config: staff read; INSERT/UPDATE/DELETE only admin + section_admin.
-- r18_test_methods, r18_procedures, r18_procedure_records, r18_form_templates:
-- staff read; write for admin, section_admin, lab. pm and supplier: no access.
-- sample_history INSERT: actor_id = caller (st_app_user_id()) or actor_name =
-- st_profile_name(), or the caller is admin/section_admin. Offline queue
-- inserts still work when the queued actor is the signed-in user.
-- labtrak_shared is unchanged.
-- Copy LabTrak SQL (20261207_labtrak_source.sql and the inlined Settings
-- <pre id="labtrakSourceSql">) includes the same policies.

CREATE OR REPLACE FUNCTION public.st_profile_name()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT display_name FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1
$$;

GRANT EXECUTE ON FUNCTION public.st_profile_name() TO authenticated;

CREATE OR REPLACE FUNCTION public.st_is_admin()
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(public.st_current_role() IN ('admin', 'section_admin'), FALSE)
$$;

GRANT EXECUTE ON FUNCTION public.st_is_admin() TO authenticated;

-- ── samples authenticated read: staff only (pm uses "samples pm read") ──
ALTER TABLE public.samples ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "samples authenticated read" ON public.samples;
CREATE POLICY "samples authenticated read" ON public.samples
  FOR SELECT TO authenticated
  USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
  );

-- ── lab_spec_config ────────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.lab_spec_config') IS NULL THEN
    RETURN;
  END IF;
  EXECUTE 'ALTER TABLE public.lab_spec_config ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS "lab_spec_config staff" ON public.lab_spec_config';
  EXECUTE 'DROP POLICY IF EXISTS "lab_spec_config_read" ON public.lab_spec_config';
  EXECUTE 'DROP POLICY IF EXISTS "lab_spec_config_write" ON public.lab_spec_config';
  EXECUTE 'DROP POLICY IF EXISTS "lab_spec_config staff read" ON public.lab_spec_config';
  EXECUTE 'DROP POLICY IF EXISTS "lab_spec_config admin insert" ON public.lab_spec_config';
  EXECUTE 'DROP POLICY IF EXISTS "lab_spec_config admin update" ON public.lab_spec_config';
  EXECUTE 'DROP POLICY IF EXISTS "lab_spec_config admin delete" ON public.lab_spec_config';
  EXECUTE $p$
    CREATE POLICY "lab_spec_config staff read" ON public.lab_spec_config
      FOR SELECT TO authenticated
      USING (
        public.st_current_role() IS NOT NULL
        AND public.st_current_role() NOT IN ('pm', 'supplier')
      )
  $p$;
  EXECUTE $p$
    CREATE POLICY "lab_spec_config admin insert" ON public.lab_spec_config
      FOR INSERT TO authenticated
      WITH CHECK (public.st_is_admin())
  $p$;
  EXECUTE $p$
    CREATE POLICY "lab_spec_config admin update" ON public.lab_spec_config
      FOR UPDATE TO authenticated
      USING (public.st_is_admin())
      WITH CHECK (public.st_is_admin())
  $p$;
  EXECUTE $p$
    CREATE POLICY "lab_spec_config admin delete" ON public.lab_spec_config
      FOR DELETE TO authenticated
      USING (public.st_is_admin())
  $p$;
END $$;

-- ── R-18 tables: staff read; admin/section_admin/lab write ─────
-- Policy names are literal so Copy LabTrak SQL / tests can grep them.
DO $$
BEGIN
  IF to_regclass('public.r18_test_methods') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.r18_test_methods ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "r18_test_methods authenticated read" ON public.r18_test_methods';
    EXECUTE 'DROP POLICY IF EXISTS "r18_test_methods authenticated write" ON public.r18_test_methods';
    EXECUTE $p$
      CREATE POLICY "r18_test_methods authenticated read" ON public.r18_test_methods
        FOR SELECT TO authenticated
        USING (public.st_current_role() IS NOT NULL AND public.st_current_role() NOT IN ('pm', 'supplier'))
    $p$;
    EXECUTE $p$
      CREATE POLICY "r18_test_methods authenticated write" ON public.r18_test_methods
        FOR ALL TO authenticated
        USING (public.st_current_role() IN ('admin', 'section_admin', 'lab'))
        WITH CHECK (public.st_current_role() IN ('admin', 'section_admin', 'lab'))
    $p$;
  END IF;
  IF to_regclass('public.r18_procedures') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.r18_procedures ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "r18_procedures authenticated read" ON public.r18_procedures';
    EXECUTE 'DROP POLICY IF EXISTS "r18_procedures authenticated write" ON public.r18_procedures';
    EXECUTE $p$
      CREATE POLICY "r18_procedures authenticated read" ON public.r18_procedures
        FOR SELECT TO authenticated
        USING (public.st_current_role() IS NOT NULL AND public.st_current_role() NOT IN ('pm', 'supplier'))
    $p$;
    EXECUTE $p$
      CREATE POLICY "r18_procedures authenticated write" ON public.r18_procedures
        FOR ALL TO authenticated
        USING (public.st_current_role() IN ('admin', 'section_admin', 'lab'))
        WITH CHECK (public.st_current_role() IN ('admin', 'section_admin', 'lab'))
    $p$;
  END IF;
  IF to_regclass('public.r18_procedure_records') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.r18_procedure_records ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "r18_procedure_records authenticated read" ON public.r18_procedure_records';
    EXECUTE 'DROP POLICY IF EXISTS "r18_procedure_records authenticated write" ON public.r18_procedure_records';
    EXECUTE $p$
      CREATE POLICY "r18_procedure_records authenticated read" ON public.r18_procedure_records
        FOR SELECT TO authenticated
        USING (public.st_current_role() IS NOT NULL AND public.st_current_role() NOT IN ('pm', 'supplier'))
    $p$;
    EXECUTE $p$
      CREATE POLICY "r18_procedure_records authenticated write" ON public.r18_procedure_records
        FOR ALL TO authenticated
        USING (public.st_current_role() IN ('admin', 'section_admin', 'lab'))
        WITH CHECK (public.st_current_role() IN ('admin', 'section_admin', 'lab'))
    $p$;
  END IF;
  IF to_regclass('public.r18_form_templates') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.r18_form_templates ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "r18_form_templates authenticated read" ON public.r18_form_templates';
    EXECUTE 'DROP POLICY IF EXISTS "r18_form_templates authenticated write" ON public.r18_form_templates';
    EXECUTE $p$
      CREATE POLICY "r18_form_templates authenticated read" ON public.r18_form_templates
        FOR SELECT TO authenticated
        USING (public.st_current_role() IS NOT NULL AND public.st_current_role() NOT IN ('pm', 'supplier'))
    $p$;
    EXECUTE $p$
      CREATE POLICY "r18_form_templates authenticated write" ON public.r18_form_templates
        FOR ALL TO authenticated
        USING (public.st_current_role() IN ('admin', 'section_admin', 'lab'))
        WITH CHECK (public.st_current_role() IN ('admin', 'section_admin', 'lab'))
    $p$;
  END IF;
END $$;

-- ── sample_history INSERT: actor must be the caller (or admin) ─
ALTER TABLE public.sample_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sample_history authenticated insert" ON public.sample_history;
CREATE POLICY "sample_history authenticated insert" ON public.sample_history
  FOR INSERT TO authenticated
  WITH CHECK (
    public.st_current_role() IS NOT NULL
    AND (
      public.st_is_admin()
      OR (actor_id IS NOT NULL AND actor_id != '' AND actor_id = public.st_app_user_id())
      OR (
        actor_name IS NOT NULL AND btrim(actor_name) != ''
        AND public.st_profile_name() IS NOT NULL
        AND btrim(actor_name) = btrim(public.st_profile_name())
      )
    )
  );

NOTIFY pgrst, 'reload schema';

-- ════ supabase/migrations/20261215_labtrak_rls_speed.sql ════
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

-- ════ supabase/migrations/20261216_supplier_portal.sql (excerpts) ════
CREATE OR REPLACE FUNCTION public.st_supplier_company_id()
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_role text;
  v_uid text;
  v_company text;
BEGIN
  IF to_regclass('public.st_user_profiles') IS NULL THEN RETURN NULL; END IF;
  SELECT role, app_user_id INTO v_role, v_uid
  FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1;
  IF v_role IS DISTINCT FROM 'supplier' OR COALESCE(btrim(v_uid), '') = '' THEN
    RETURN NULL;
  END IF;
  IF to_regclass('public.supplier_profiles') IS NOT NULL THEN
    EXECUTE 'SELECT NULLIF(btrim(company_id), '''') FROM public.supplier_profiles WHERE plant_key = $1'
      INTO v_company USING v_uid;
  END IF;
  RETURN COALESCE(v_company, v_uid);
END;
$$;

REVOKE ALL ON FUNCTION public.st_supplier_company_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_supplier_company_id() TO authenticated;

-- ── supplier_profiles.company_id ──────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.supplier_profiles') IS NULL THEN RETURN; END IF;
  ALTER TABLE public.supplier_profiles ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT '';
  UPDATE public.supplier_profiles SET company_id = plant_key WHERE COALESCE(btrim(company_id), '') = '';
  CREATE INDEX IF NOT EXISTS idx_supplier_profiles_company ON public.supplier_profiles (company_id);
END $$;

DROP POLICY IF EXISTS "supplier_profiles_supplier_read" ON public.supplier_profiles;
CREATE POLICY "supplier_profiles_supplier_read" ON public.supplier_profiles
  FOR SELECT TO authenticated
  USING ((SELECT public.st_current_role()) = 'supplier'
    AND company_id = (SELECT public.st_supplier_company_id()));
DROP POLICY IF EXISTS "supplier_profiles_supplier_insert" ON public.supplier_profiles;
CREATE POLICY "supplier_profiles_supplier_insert" ON public.supplier_profiles
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.st_current_role()) = 'supplier'
    AND plant_key = (SELECT public.st_app_user_id()));
DROP POLICY IF EXISTS "supplier_profiles_supplier_update" ON public.supplier_profiles;
CREATE POLICY "supplier_profiles_supplier_update" ON public.supplier_profiles
  FOR UPDATE TO authenticated
  USING ((SELECT public.st_current_role()) = 'supplier'
    AND plant_key = (SELECT public.st_app_user_id()))
  WITH CHECK ((SELECT public.st_current_role()) = 'supplier'
    AND plant_key = (SELECT public.st_app_user_id()));
DROP POLICY IF EXISTS "supplier_profiles_mix_reader" ON public.supplier_profiles;
CREATE POLICY "supplier_profiles_mix_reader" ON public.supplier_profiles
  FOR SELECT TO authenticated
  USING ((SELECT public.st_current_role()) IS NOT NULL
    AND (SELECT public.st_current_role()) <> 'supplier');
-- Admins set company_id to group plants.
DROP POLICY IF EXISTS "supplier_profiles_admin_update" ON public.supplier_profiles;
CREATE POLICY "supplier_profiles_admin_update" ON public.supplier_profiles
  FOR UPDATE TO authenticated
  USING ((SELECT public.st_current_role()) IN ('admin', 'section_admin'))
  WITH CHECK ((SELECT public.st_current_role()) IN ('admin', 'section_admin'));

DO $$
BEGIN
  IF to_regclass('public.concrete_sets') IS NOT NULL THEN
    DROP POLICY IF EXISTS "concrete_sets supplier read" ON public.concrete_sets;
  END IF;
  IF to_regclass('public.concrete_cylinders') IS NOT NULL THEN
    DROP POLICY IF EXISTS "concrete_cylinders supplier read" ON public.concrete_cylinders;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
