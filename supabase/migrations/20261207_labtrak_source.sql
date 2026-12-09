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

NOTIFY pgrst, 'reload schema';
