-- DelDOT LabTrak — Supabase schema
-- Run this in the Supabase SQL Editor (Dashboard → SQL → New query).
-- Safe to re-run: uses IF NOT EXISTS / OR REPLACE where possible.

-- ── Extensions ───────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── Helpers ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ── E-ticket materials ─────────────────────────────────────────
-- E-tickets support only Concrete and Hot Mix. On a fresh install the ticket
-- migration supabase/migrations/20261229_eticket_mix_fixes.sql installs this.
DO $material$
DECLARE
  k record;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'concrete_tickets' AND column_name = 'material_kind'
  ) THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.ticket_reject_unsupported_material()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $fn$
BEGIN
  IF NEW.material_kind = 'aggregate' THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
    ELSIF OLD.material_kind IS DISTINCT FROM NEW.material_kind THEN
      RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
$sql$;
    EXECUTE 'REVOKE ALL ON FUNCTION public.ticket_reject_unsupported_material() FROM PUBLIC';
    FOR k IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION public.ticket_reject_unsupported_material() FROM %I', k.rolname);
    END LOOP;
    EXECUTE 'DROP TRIGGER IF EXISTS concrete_tickets_supported_material ON public.concrete_tickets';
    EXECUTE 'CREATE TRIGGER concrete_tickets_supported_material BEFORE INSERT OR UPDATE OF material_kind ON public.concrete_tickets FOR EACH ROW EXECUTE PROCEDURE public.ticket_reject_unsupported_material()';
  END IF;
END $material$;

-- ── Projects ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS projects (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract      TEXT UNIQUE,
  fa_project    TEXT,
  contractor    TEXT,
  road          TEXT,
  description   TEXT,
  material_type TEXT,
  examined_for  TEXT,
  reported_by   TEXT,
  reviewed_by   TEXT,
  qa_supervisor TEXT,
  geo_engineer  TEXT,
  status        TEXT DEFAULT 'active',
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW(),
  deleted_at    TIMESTAMPTZ DEFAULT NULL
);

-- Add columns if projects table already existed from an older schema
ALTER TABLE projects ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE projects ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_projects_contract ON projects (contract);
CREATE INDEX IF NOT EXISTS idx_projects_status   ON projects (status) WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_projects_updated_at ON projects;
CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON projects
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── Samples ────────────────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS sample_test_no_seq START 1000;

CREATE TABLE IF NOT EXISTS samples (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_no          TEXT DEFAULT 'T-' || nextval('sample_test_no_seq')::TEXT,
  contract         TEXT,
  fa_project       TEXT,
  contractor       TEXT,
  road             TEXT,
  location         TEXT,
  depth            TEXT,
  elevation        TEXT,
  source           TEXT,
  material_type    TEXT,
  gps_coordinates  TEXT,
  method_placed    TEXT,
  sample_type      TEXT,
  date_sampled     TEXT,
  sampled_by       TEXT,
  remarks          TEXT,
  status           TEXT DEFAULT 'pending',
  lab_data         JSONB,
  reported_by      TEXT,
  reviewed_by      TEXT,
  qa_supervisor    TEXT,
  ia_supervisor    TEXT,
  geo_engineer     TEXT,
  date_received    TEXT,
  date_tested      TEXT,
  date_reported    TEXT,
  conforms         TEXT DEFAULT 'yes',
  lab_remarks      TEXT,
  test_category    TEXT,
  supplied_by      TEXT,
  archived         BOOLEAN DEFAULT FALSE,
  dist_status      TEXT,
  dist_submitted_by TEXT,
  dist_approved_by  TEXT,
  dist_approved_at  TIMESTAMPTZ,
  dist_rejected_reason TEXT,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW(),
  deleted_at       TIMESTAMPTZ DEFAULT NULL
);

ALTER TABLE samples ADD COLUMN IF NOT EXISTS gps_coordinates TEXT;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS archived BOOLEAN DEFAULT FALSE;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS test_category TEXT;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS supplied_by TEXT;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS dist_status TEXT;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS dist_submitted_by TEXT;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS dist_approved_by TEXT;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS dist_approved_at TIMESTAMPTZ;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS dist_rejected_reason TEXT;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE samples ADD COLUMN IF NOT EXISTS record_kind TEXT;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS field_test_id UUID;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS nuclear_data JSONB;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS density_data JSONB;

CREATE INDEX IF NOT EXISTS idx_samples_record_kind ON samples (record_kind);
CREATE INDEX IF NOT EXISTS idx_samples_field_test  ON samples (field_test_id);

-- ── Field tests (density / nuclear — not lab queue) ─────────────
CREATE TABLE IF NOT EXISTS field_tests (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_no          TEXT,
  test_category    TEXT,
  contract         TEXT,
  fa_project       TEXT,
  contractor       TEXT,
  road             TEXT,
  location         TEXT,
  material_type    TEXT,
  sampled_by       TEXT,
  date_sampled     TEXT,
  test_date        TEXT,
  field_workflow   TEXT,
  core_no          TEXT,
  sample_id        UUID REFERENCES samples(id) ON DELETE SET NULL,
  nuclear_data     JSONB,
  density_data     JSONB,
  status           TEXT DEFAULT 'open',
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE samples DROP CONSTRAINT IF EXISTS samples_field_test_id_fkey;
ALTER TABLE samples
  ADD CONSTRAINT samples_field_test_id_fkey
  FOREIGN KEY (field_test_id) REFERENCES field_tests(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_field_tests_test_no    ON field_tests (test_no);
CREATE INDEX IF NOT EXISTS idx_field_tests_core_no    ON field_tests (core_no);
CREATE INDEX IF NOT EXISTS idx_field_tests_contract   ON field_tests (contract);
CREATE INDEX IF NOT EXISTS idx_field_tests_category   ON field_tests (test_category);
CREATE INDEX IF NOT EXISTS idx_field_tests_created_at ON field_tests (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_field_tests_sample_id  ON field_tests (sample_id);
CREATE INDEX IF NOT EXISTS idx_field_tests_status     ON field_tests (status);

DROP TRIGGER IF EXISTS trg_field_tests_updated_at ON field_tests;
CREATE TRIGGER trg_field_tests_updated_at
  BEFORE UPDATE ON field_tests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── Core drills (pavement cores — Field Control) ──────────────
CREATE TABLE IF NOT EXISTS core_drills (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_no          TEXT,
  contract         TEXT,
  road             TEXT,
  location         TEXT,
  station          TEXT,
  lane             TEXT,
  core_no          TEXT,
  gps_coordinates  TEXT,
  thickness_in     NUMERIC,
  depth_in         NUMERIC,
  layer_type       TEXT,
  remarks          TEXT,
  photo_data       JSONB,
  field_test_id    UUID REFERENCES field_tests(id) ON DELETE CASCADE,
  sampled_by       TEXT,
  date_drilled     TEXT,
  status           TEXT DEFAULT 'open',
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_core_drills_test_no       ON core_drills (test_no);
CREATE INDEX IF NOT EXISTS idx_core_drills_contract      ON core_drills (contract);
CREATE INDEX IF NOT EXISTS idx_core_drills_field_test_id ON core_drills (field_test_id);
CREATE INDEX IF NOT EXISTS idx_core_drills_date_drilled  ON core_drills (date_drilled DESC);
CREATE INDEX IF NOT EXISTS idx_core_drills_created_at    ON core_drills (created_at DESC);

DROP TRIGGER IF EXISTS trg_core_drills_updated_at ON core_drills;
CREATE TRIGGER trg_core_drills_updated_at
  BEFORE UPDATE ON core_drills
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_samples_contract   ON samples (contract);
CREATE INDEX IF NOT EXISTS idx_samples_test_no    ON samples (test_no);
CREATE INDEX IF NOT EXISTS idx_samples_status     ON samples (status);
CREATE INDEX IF NOT EXISTS idx_samples_created_at ON samples (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_samples_active     ON samples (created_at DESC)
  WHERE deleted_at IS NULL AND (archived IS NULL OR archived = FALSE);

DROP TRIGGER IF EXISTS trg_samples_updated_at ON samples;
CREATE TRIGGER trg_samples_updated_at
  BEFORE UPDATE ON samples
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── Users (PIN stored as PBKDF2 hash in pin_hash — never plaintext) ──
CREATE TABLE IF NOT EXISTS st_users (
  id                  TEXT PRIMARY KEY,
  name                TEXT NOT NULL,
  role                TEXT NOT NULL DEFAULT 'field',
  pin_hash            TEXT,
  recovery            TEXT,
  initials            TEXT,
  color               TEXT,
  can_approve_reports BOOLEAN DEFAULT FALSE,
  restricted_hubs     JSONB,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  updated_at          TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE st_users ADD COLUMN IF NOT EXISTS pin_hash TEXT;
ALTER TABLE st_users ADD COLUMN IF NOT EXISTS can_approve_reports BOOLEAN DEFAULT FALSE;
ALTER TABLE st_users ADD COLUMN IF NOT EXISTS restricted_hubs JSONB;
ALTER TABLE st_users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Migrate legacy plaintext pin column → pin_hash (one-time, if pin column exists)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'st_users' AND column_name = 'pin'
  ) THEN
    UPDATE st_users
    SET pin_hash = COALESCE(pin_hash, pin)
    WHERE pin IS NOT NULL AND pin <> '' AND (pin_hash IS NULL OR pin_hash = '');
    ALTER TABLE st_users DROP COLUMN IF EXISTS pin;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_st_users_role ON st_users (role);

-- ── Auth profile bridge (Supabase Auth → LabTrak role) ─────────
-- Dev: open policy below. Production: run 20260617_production_rls.sql
CREATE TABLE IF NOT EXISTS st_user_profiles (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id        UUID NOT NULL UNIQUE,
  app_user_id         TEXT,
  display_name        TEXT,
  role                TEXT NOT NULL DEFAULT 'field' CHECK (role IN (
    'admin', 'section_admin', 'field', 'lab', 'concrete', 'hotmix', 'precast', 'chemlab', 'supplier', 'pm', 'ccrl', 'core', 'consultant'
  )),
  can_approve_reports BOOLEAN NOT NULL DEFAULT FALSE,
  active              BOOLEAN NOT NULL DEFAULT TRUE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_st_user_profiles_auth ON st_user_profiles (auth_user_id);
CREATE INDEX IF NOT EXISTS idx_st_user_profiles_app ON st_user_profiles (app_user_id);

DROP TRIGGER IF EXISTS trg_st_user_profiles_updated_at ON st_user_profiles;
CREATE TRIGGER trg_st_user_profiles_updated_at
  BEFORE UPDATE ON st_user_profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_st_users_updated_at ON st_users;
CREATE TRIGGER trg_st_users_updated_at
  BEFORE UPDATE ON st_users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── Approved sources ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS approved_sources (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stockpile_location TEXT NOT NULL,
  material_type      TEXT,
  sample_date        TEXT,
  expire_date        TEXT,
  status             TEXT DEFAULT 'approved',
  sample_no          TEXT,
  notes              TEXT,
  updated_by         TEXT,
  created_at         TIMESTAMPTZ DEFAULT NOW(),
  updated_at         TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_approved_sources_location ON approved_sources (stockpile_location);
CREATE INDEX IF NOT EXISTS idx_approved_sources_material ON approved_sources (material_type);

DROP TRIGGER IF EXISTS trg_approved_sources_updated_at ON approved_sources;
CREATE TRIGGER trg_approved_sources_updated_at
  BEFORE UPDATE ON approved_sources
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── Calendar notes (dashboard) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS st_cal_notes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     TEXT NOT NULL,
  author_name TEXT,
  date        TEXT NOT NULL,
  text        TEXT NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_st_cal_notes_user_date ON st_cal_notes (user_id, date);

-- ── Hub notes (field / lab / concrete hubs) ──────────────────────
CREATE TABLE IF NOT EXISTS st_hub_notes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hub         TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  author_name TEXT,
  date        TEXT NOT NULL,
  text        TEXT NOT NULL,
  scope       TEXT DEFAULT 'mine',
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_st_hub_notes_hub_user ON st_hub_notes (hub, user_id, date);

-- ── Concrete sets (cloud columns match the live LabTrak project) ──
-- Pour fields are columns. Cylinders are rows in concrete_cylinders.
-- Archived flag and the last edit time travel inside materials._labtrak.
CREATE TABLE IF NOT EXISTS concrete_sets (
  id               TEXT PRIMARY KEY,
  test_no          TEXT,
  contract         TEXT,
  fa_project       TEXT,
  contractor       TEXT,
  subcontractor    TEXT,
  supplier         TEXT,
  mix_design       TEXT,
  pour_location    TEXT,
  cast_date        DATE,
  cast_time        TIME,
  date_received    DATE,
  truck_no         TEXT,
  ticket_no        TEXT,
  sampled_by       TEXT,
  tech_no          TEXT,
  section_no       TEXT,
  concrete_class   TEXT,
  county           TEXT,
  cement_sks       TEXT,
  station          TEXT,
  precast          TEXT,
  plant            TEXT,
  corr_factor      TEXT,
  gps_coordinates  TEXT,
  slump            NUMERIC,
  air              NUMERIC,
  unit_weight      NUMERIC,
  conc_temp        NUMERIC,
  amb_temp         NUMERIC,
  cyl_diam         NUMERIC,
  required_fc      NUMERIC,
  remarks          TEXT,
  materials        JSONB,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_concrete_sets_contract ON concrete_sets (contract);

CREATE TABLE IF NOT EXISTS concrete_cylinders (
  id            TEXT PRIMARY KEY,
  set_id        TEXT REFERENCES concrete_sets(id) ON DELETE CASCADE,
  break_age     INTEGER,
  due_date      DATE,
  status        TEXT,
  load_lbs      NUMERIC,
  strength_psi  NUMERIC,
  mpa           NUMERIC,
  actual_diam   NUMERIC,
  area_sqin     NUMERIC,
  fracture      TEXT,
  tech_break    TEXT,
  broken_date   DATE,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_concrete_cylinders_set ON concrete_cylinders (set_id);

-- ── BoreLog (geotech borings — syncs with docs/r18-reference/deldot-borelog.html) ──
CREATE TABLE IF NOT EXISTS borelog_projects (
  id                  TEXT PRIMARY KEY,
  labtrak_project_id  UUID REFERENCES projects(id) ON DELETE SET NULL,
  contract            TEXT,
  name                TEXT NOT NULL,
  federal_no          TEXT,
  county              TEXT,
  route               TEXT,
  structure           TEXT,
  location            TEXT,
  contractor          TEXT,
  rig                 TEXT,
  driller             TEXT,
  logged_by           TEXT,
  supervisor          TEXT,
  reviewed_by         TEXT,
  date_start          TEXT,
  date_end            TEXT,
  remarks             TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at          TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS borelog_borings (
  id           TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL REFERENCES borelog_projects(id) ON DELETE CASCADE,
  boring_no    TEXT,
  header_data  JSONB NOT NULL DEFAULT '{}',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at   TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS borelog_samples (
  id           TEXT PRIMARY KEY,
  boring_id    TEXT NOT NULL REFERENCES borelog_borings(id) ON DELETE CASCADE,
  project_id   TEXT NOT NULL REFERENCES borelog_projects(id) ON DELETE CASCADE,
  sample_no    INTEGER NOT NULL DEFAULT 0,
  lab_data     JSONB NOT NULL DEFAULT '{}',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_borelog_projects_contract ON borelog_projects (contract) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_borelog_borings_project  ON borelog_borings (project_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_borelog_samples_boring   ON borelog_samples (boring_id, sample_no) WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_borelog_projects_updated_at ON borelog_projects;
CREATE TRIGGER trg_borelog_projects_updated_at
  BEFORE UPDATE ON borelog_projects
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_borelog_borings_updated_at ON borelog_borings;
CREATE TRIGGER trg_borelog_borings_updated_at
  BEFORE UPDATE ON borelog_borings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_borelog_samples_updated_at ON borelog_samples;
CREATE TRIGGER trg_borelog_samples_updated_at
  BEFORE UPDATE ON borelog_samples
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── Audit log (sample status / approval changes) ───────────────
CREATE TABLE IF NOT EXISTS sample_history (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sample_id   UUID REFERENCES samples(id) ON DELETE SET NULL,
  test_no     TEXT,
  action      TEXT NOT NULL,
  actor_id    TEXT,
  actor_name  TEXT,
  details     JSONB,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sample_history_sample ON sample_history (sample_id, created_at DESC);

-- ── Additional core tables ────────────────────────────────────

-- Source of Supply letters saved from the SOS app. Linked to a project by contract.
CREATE TABLE IF NOT EXISTS sos_letters (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract     TEXT NOT NULL,
  title        TEXT NOT NULL DEFAULT '',
  contractor   TEXT NOT NULL DEFAULT '',
  district     TEXT NOT NULL DEFAULT '',
  contact      TEXT NOT NULL DEFAULT '',
  letter_date  DATE,
  doc_kind     TEXT NOT NULL DEFAULT '',
  revision     INTEGER,
  sources      JSONB NOT NULL DEFAULT '[]'::jsonb,
  cc           JSONB NOT NULL DEFAULT '[]'::jsonb,
  letter_text  TEXT NOT NULL DEFAULT '',
  letter_html  TEXT NOT NULL DEFAULT '',
  saved_by     TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_sos_letters_contract ON sos_letters (contract);

-- Shared office settings and the Source of Supply workspace (one row per topic).
CREATE TABLE IF NOT EXISTS labtrak_shared (
  id          TEXT PRIMARY KEY,
  payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by  TEXT NOT NULL DEFAULT ''
);

-- Consultant project assignments (read-only consultant portal).
CREATE TABLE IF NOT EXISTS consultant_projects (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consultant_user_id TEXT NOT NULL,
  project_id         UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by         TEXT NOT NULL DEFAULT '',
  UNIQUE (consultant_user_id, project_id)
);
CREATE INDEX IF NOT EXISTS idx_consultant_projects_user ON consultant_projects (consultant_user_id);
CREATE INDEX IF NOT EXISTS idx_consultant_projects_project ON consultant_projects (project_id);

-- ── Row Level Security (locked down by default) ────────────────
-- Clean installs deny anon and enforce role-scoped access via st_user_profiles.
-- Seed the first admin profile via service_role before signing in, then run
-- supabase/migrations/20261229_rls_lockdown.sql after all module migrations.
-- (Legacy open dev policies are intentionally removed; never enable USING (true) in production.)

ALTER TABLE projects            ENABLE ROW LEVEL SECURITY;
ALTER TABLE samples             ENABLE ROW LEVEL SECURITY;
ALTER TABLE st_user_profiles    ENABLE ROW LEVEL SECURITY;
ALTER TABLE st_users            ENABLE ROW LEVEL SECURITY;
ALTER TABLE approved_sources    ENABLE ROW LEVEL SECURITY;
ALTER TABLE st_cal_notes        ENABLE ROW LEVEL SECURITY;
ALTER TABLE st_hub_notes        ENABLE ROW LEVEL SECURITY;
ALTER TABLE concrete_sets       ENABLE ROW LEVEL SECURITY;
ALTER TABLE concrete_cylinders  ENABLE ROW LEVEL SECURITY;
ALTER TABLE field_tests         ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_drills         ENABLE ROW LEVEL SECURITY;
ALTER TABLE sample_history      ENABLE ROW LEVEL SECURITY;
ALTER TABLE borelog_projects    ENABLE ROW LEVEL SECURITY;
ALTER TABLE borelog_borings     ENABLE ROW LEVEL SECURITY;
ALTER TABLE borelog_samples     ENABLE ROW LEVEL SECURITY;
ALTER TABLE sos_letters         ENABLE ROW LEVEL SECURITY;
ALTER TABLE labtrak_shared      ENABLE ROW LEVEL SECURITY;
ALTER TABLE consultant_projects ENABLE ROW LEVEL SECURITY;

-- Drop any legacy open starter policies
DROP POLICY IF EXISTS "labtrak_projects_all"            ON projects;
DROP POLICY IF EXISTS "labtrak_samples_all"             ON samples;
DROP POLICY IF EXISTS "labtrak_profiles_all"            ON st_user_profiles;
DROP POLICY IF EXISTS "labtrak_st_users_all"            ON st_users;
DROP POLICY IF EXISTS "labtrak_approved_sources_all"    ON approved_sources;
DROP POLICY IF EXISTS "labtrak_st_cal_notes_all"        ON st_cal_notes;
DROP POLICY IF EXISTS "labtrak_st_hub_notes_all"        ON st_hub_notes;
DROP POLICY IF EXISTS "labtrak_concrete_sets_all"       ON concrete_sets;
DROP POLICY IF EXISTS "labtrak_concrete_cylinders_all"  ON concrete_cylinders;
DROP POLICY IF EXISTS "labtrak_field_tests_all"         ON field_tests;
DROP POLICY IF EXISTS "labtrak_core_drills_all"         ON core_drills;
DROP POLICY IF EXISTS "labtrak_sample_history_all"      ON sample_history;
DROP POLICY IF EXISTS "labtrak_borelog_projects_all"    ON borelog_projects;
DROP POLICY IF EXISTS "labtrak_borelog_borings_all"     ON borelog_borings;
DROP POLICY IF EXISTS "labtrak_borelog_samples_all"     ON borelog_samples;
DROP POLICY IF EXISTS "labtrak_sos_letters_all"         ON sos_letters;
DROP POLICY IF EXISTS "labtrak_shared_all"              ON labtrak_shared;
DROP POLICY IF EXISTS "labtrak_consultant_projects_all" ON consultant_projects;
DROP POLICY IF EXISTS "Allow all projects"              ON projects;
DROP POLICY IF EXISTS "Allow all"                       ON samples;

-- Role helpers for clean installs
CREATE OR REPLACE FUNCTION public.st_current_role()
RETURNS TEXT LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.st_user_profiles
  WHERE auth_user_id = (SELECT auth.uid()) AND active = TRUE LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.st_is_admin()
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.st_current_role() IN ('admin', 'section_admin'), FALSE)
$$;

CREATE OR REPLACE FUNCTION public.st_is_staff()
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    public.st_current_role() IN (
      'admin', 'section_admin', 'lab', 'field', 'concrete',
      'hotmix', 'precast', 'chemlab'
    ),
    FALSE
  )
$$;

REVOKE ALL ON FUNCTION public.st_current_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.st_is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.st_is_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_current_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.st_is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.st_is_staff() TO authenticated;

-- Baseline locked-down policies (expanded per portal by supabase/migrations/*.sql)
DROP POLICY IF EXISTS "profiles self read" ON st_user_profiles;
DROP POLICY IF EXISTS "profiles admin write" ON st_user_profiles;
CREATE POLICY "profiles self read" ON st_user_profiles
  FOR SELECT TO authenticated
  USING (auth_user_id = (SELECT auth.uid()) OR (SELECT public.st_is_admin()));
CREATE POLICY "profiles admin write" ON st_user_profiles
  FOR ALL TO authenticated
  USING ((SELECT public.st_is_admin())) WITH CHECK ((SELECT public.st_is_admin()));

DROP POLICY IF EXISTS "st_users authenticated read" ON st_users;
DROP POLICY IF EXISTS "st_users admin write" ON st_users;
CREATE POLICY "st_users authenticated read" ON st_users
  FOR SELECT TO authenticated
  USING ((SELECT public.st_current_role()) IS NOT NULL AND (SELECT public.st_current_role()) <> 'supplier');
CREATE POLICY "st_users admin write" ON st_users
  FOR ALL TO authenticated
  USING ((SELECT public.st_is_admin())) WITH CHECK ((SELECT public.st_is_admin()));

-- labtrak_shared: same rules as 20261229_rls_lockdown.sql.
-- 'sos' (Source of Supply workspace) is readable only by admin, section_admin, lab;
-- other rows by any signed-in role except pm and supplier.
DROP POLICY IF EXISTS "labtrak_shared staff all" ON labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared staff read" ON labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared staff write" ON labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared staff insert" ON labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared staff update" ON labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared admin delete" ON labtrak_shared;
CREATE POLICY "labtrak_shared staff read" ON labtrak_shared
  FOR SELECT TO authenticated
  USING (
    (SELECT public.st_current_role()) IS NOT NULL
    AND (SELECT public.st_current_role()) NOT IN ('pm', 'supplier')
    AND (id <> 'sos' OR (SELECT public.st_current_role()) IN ('admin', 'section_admin', 'lab'))
  );
CREATE POLICY "labtrak_shared staff insert" ON labtrak_shared
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.st_is_staff())
    AND (id <> 'sos' OR (SELECT public.st_current_role()) IN ('admin', 'section_admin', 'lab'))
  );
CREATE POLICY "labtrak_shared staff update" ON labtrak_shared
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.st_is_staff())
    AND (id <> 'sos' OR (SELECT public.st_current_role()) IN ('admin', 'section_admin', 'lab'))
  )
  WITH CHECK (
    (SELECT public.st_is_staff())
    AND (id <> 'sos' OR (SELECT public.st_current_role()) IN ('admin', 'section_admin', 'lab'))
  );
CREATE POLICY "labtrak_shared admin delete" ON labtrak_shared
  FOR DELETE TO authenticated
  USING ((SELECT public.st_is_admin()));

DROP POLICY IF EXISTS "projects staff read" ON projects;
DROP POLICY IF EXISTS "projects admin write" ON projects;
DROP POLICY IF EXISTS "projects admin insert" ON projects;
DROP POLICY IF EXISTS "projects admin update" ON projects;
DROP POLICY IF EXISTS "projects no hard delete" ON projects;
CREATE POLICY "projects staff read" ON projects
  FOR SELECT TO authenticated USING ((SELECT public.st_is_staff()));
CREATE POLICY "projects admin insert" ON projects
  FOR INSERT TO authenticated WITH CHECK ((SELECT public.st_is_admin()));
CREATE POLICY "projects admin update" ON projects
  FOR UPDATE TO authenticated USING ((SELECT public.st_is_admin())) WITH CHECK ((SELECT public.st_is_admin()));
CREATE POLICY "projects no hard delete" ON projects
  FOR DELETE TO authenticated USING (FALSE);

DROP POLICY IF EXISTS "samples staff all" ON samples;
DROP POLICY IF EXISTS "samples staff read" ON samples;
DROP POLICY IF EXISTS "samples staff insert" ON samples;
DROP POLICY IF EXISTS "samples staff update" ON samples;
DROP POLICY IF EXISTS "samples no hard delete" ON samples;
CREATE POLICY "samples staff read" ON samples
  FOR SELECT TO authenticated USING ((SELECT public.st_is_staff()));
CREATE POLICY "samples staff insert" ON samples
  FOR INSERT TO authenticated WITH CHECK ((SELECT public.st_is_staff()));
CREATE POLICY "samples staff update" ON samples
  FOR UPDATE TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));
CREATE POLICY "samples no hard delete" ON samples
  FOR DELETE TO authenticated USING (FALSE);

DROP POLICY IF EXISTS "approved_sources staff all" ON approved_sources;
CREATE POLICY "approved_sources staff all" ON approved_sources
  FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "st_cal_notes staff all" ON st_cal_notes;
CREATE POLICY "st_cal_notes staff all" ON st_cal_notes
  FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "st_hub_notes staff all" ON st_hub_notes;
CREATE POLICY "st_hub_notes staff all" ON st_hub_notes
  FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "concrete_sets staff all" ON concrete_sets;
CREATE POLICY "concrete_sets staff all" ON concrete_sets
  FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "concrete_cylinders staff all" ON concrete_cylinders;
CREATE POLICY "concrete_cylinders staff all" ON concrete_cylinders
  FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "field_tests staff all" ON field_tests;
CREATE POLICY "field_tests staff all" ON field_tests
  FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "core_drills staff all" ON core_drills;
CREATE POLICY "core_drills staff all" ON core_drills
  FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "sample_history staff all" ON sample_history;
CREATE POLICY "sample_history staff all" ON sample_history
  FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "borelog_projects staff all" ON borelog_projects;
CREATE POLICY "borelog_projects staff all" ON borelog_projects
  FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "borelog_borings staff all" ON borelog_borings;
CREATE POLICY "borelog_borings staff all" ON borelog_borings
  FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "borelog_samples staff all" ON borelog_samples;
CREATE POLICY "borelog_samples staff all" ON borelog_samples
  FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "sos_letters staff all" ON sos_letters;
CREATE POLICY "sos_letters staff all" ON sos_letters
  FOR ALL TO authenticated USING ((SELECT public.st_is_staff())) WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "consultant_projects admin all" ON consultant_projects;
CREATE POLICY "consultant_projects admin all" ON consultant_projects
  FOR ALL TO authenticated USING ((SELECT public.st_is_admin())) WITH CHECK ((SELECT public.st_is_admin()));
