-- Shared LabTrak report glossary. Run once in the Supabase SQL editor.
-- One copy for every login: contract numbers, project names, sources,
-- contractors, technician names, and other known report terms.
-- Photo-to-text scores sloppy handwriting against this list on the
-- confirm-before-save review. Nothing is saved until Confirm.
-- Safe to run again. Existing rows are kept.

CREATE OR REPLACE FUNCTION public.st_current_role()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT role FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1
$$;

GRANT EXECUTE ON FUNCTION public.st_current_role() TO authenticated;

CREATE TABLE IF NOT EXISTS public.labtrak_glossary (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  term        TEXT NOT NULL,
  term_norm   TEXT NOT NULL,
  origin      TEXT NOT NULL DEFAULT 'seeded',
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by  TEXT NOT NULL DEFAULT '',
  CONSTRAINT labtrak_glossary_kind_check
    CHECK (kind IN (
      'contract', 'project', 'contractor', 'technician', 'source',
      'material', 'supplier', 'mix', 'road', 'location', 'county',
      'sample_type', 'class'
    )),
  CONSTRAINT labtrak_glossary_origin_check
    CHECK (origin IN ('seeded', 'manual', 'report')),
  CONSTRAINT labtrak_glossary_term_len
    CHECK (char_length(btrim(term)) BETWEEN 2 AND 160)
);

ALTER TABLE public.labtrak_glossary
  ADD COLUMN IF NOT EXISTS term_norm TEXT;
ALTER TABLE public.labtrak_glossary
  ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'seeded';
ALTER TABLE public.labtrak_glossary
  ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.labtrak_glossary
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS labtrak_glossary_kind_term_norm
  ON public.labtrak_glossary (kind, term_norm);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'labtrak_glossary_kind_term_norm_key'
  ) THEN
    ALTER TABLE public.labtrak_glossary
      ADD CONSTRAINT labtrak_glossary_kind_term_norm_key UNIQUE USING INDEX labtrak_glossary_kind_term_norm;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS labtrak_glossary_kind_active
  ON public.labtrak_glossary (kind) WHERE active = TRUE;

ALTER TABLE public.labtrak_glossary ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "labtrak_glossary staff read" ON public.labtrak_glossary;
DROP POLICY IF EXISTS "labtrak_glossary staff write" ON public.labtrak_glossary;
DROP POLICY IF EXISTS "labtrak_glossary staff all" ON public.labtrak_glossary;

CREATE POLICY "labtrak_glossary staff all" ON public.labtrak_glossary
  FOR ALL TO authenticated
  USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
  )
  WITH CHECK (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
  );

REVOKE ALL ON TABLE public.labtrak_glossary FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.labtrak_glossary TO authenticated;

CREATE OR REPLACE FUNCTION public.labtrak_glossary_norm(p_term TEXT)
RETURNS TEXT
LANGUAGE SQL IMMUTABLE
AS $$
  SELECT lower(btrim(regexp_replace(coalesce(p_term, ''), '\s+', ' ', 'g')))
$$;

CREATE OR REPLACE FUNCTION public.labtrak_glossary_put(
  p_kind TEXT,
  p_term TEXT,
  p_origin TEXT DEFAULT 'seeded',
  p_updated_by TEXT DEFAULT ''
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_term TEXT := btrim(coalesce(p_term, ''));
  v_norm TEXT;
  v_role TEXT;
  v_skip TEXT[] := ARRAY['n/a', 'na', 'none', 'tbd', '-', '—', '--', '.'];
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_role := public.st_current_role();
    IF v_role IS NULL OR v_role IN ('pm', 'supplier') THEN
      RAISE EXCEPTION 'not allowed';
    END IF;
  END IF;
  IF p_kind IS NULL OR v_term = '' OR char_length(v_term) < 2 OR char_length(v_term) > 160 THEN
    RETURN FALSE;
  END IF;
  v_norm := public.labtrak_glossary_norm(v_term);
  IF v_norm = '' OR v_norm = ANY (v_skip) THEN
    RETURN FALSE;
  END IF;
  INSERT INTO public.labtrak_glossary (id, kind, term, term_norm, origin, updated_by)
  VALUES (p_kind || ':' || v_norm, p_kind, v_term, v_norm, coalesce(nullif(p_origin, ''), 'seeded'), coalesce(p_updated_by, ''))
  ON CONFLICT (kind, term_norm) DO NOTHING;
  RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.labtrak_glossary_norm(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.labtrak_glossary_put(TEXT, TEXT, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.labtrak_glossary_refresh(p_updated_by TEXT DEFAULT '')
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n INTEGER := 0;
  r RECORD;
  v_role TEXT;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_role := public.st_current_role();
    IF v_role IS NULL OR v_role IN ('pm', 'supplier') THEN
      RAISE EXCEPTION 'not allowed';
    END IF;
  END IF;
  PERFORM public.labtrak_glossary_put('sample_type', 'Field Control', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('sample_type', 'Acceptance', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('sample_type', 'Verification', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('sample_type', 'Informational', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('county', 'New Castle', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('county', 'Kent', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('county', 'Sussex', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('material', '209B', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('material', '209C', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('material', 'GABC', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('material', 'Crushed Concrete', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('material', 'Millings', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('material', '#3', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('material', '#8', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('material', '#57', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('material', 'CBF', 'seeded', p_updated_by);
  PERFORM public.labtrak_glossary_put('material', 'CBF Light', 'seeded', p_updated_by);

  IF to_regclass('public.projects') IS NOT NULL THEN
    FOR r IN
      SELECT contract, fa_project, contractor, road, description, material_type,
             reported_by, reviewed_by, qa_supervisor, geo_engineer
      FROM public.projects
      WHERE deleted_at IS NULL
    LOOP
      PERFORM public.labtrak_glossary_put('contract', r.contract, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('project', r.fa_project, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('project', r.description, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('contractor', r.contractor, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('road', r.road, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('material', r.material_type, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.reported_by, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.reviewed_by, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.qa_supervisor, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.geo_engineer, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  IF to_regclass('public.samples') IS NOT NULL THEN
    FOR r IN
      SELECT contract, fa_project, contractor, road, location, source, material_type,
             sampled_by, supplied_by, reported_by, sample_type
      FROM public.samples
      WHERE deleted_at IS NULL
      LIMIT 8000
    LOOP
      PERFORM public.labtrak_glossary_put('contract', r.contract, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('project', r.fa_project, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('contractor', r.contractor, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('road', r.road, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('location', r.location, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('source', r.source, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('material', r.material_type, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.sampled_by, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.reported_by, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('supplier', r.supplied_by, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('sample_type', r.sample_type, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  IF to_regclass('public.field_tests') IS NOT NULL THEN
    FOR r IN
      SELECT contract, fa_project, contractor, road, location, material_type, sampled_by
      FROM public.field_tests
      LIMIT 4000
    LOOP
      PERFORM public.labtrak_glossary_put('contract', r.contract, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('project', r.fa_project, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('contractor', r.contractor, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('road', r.road, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('location', r.location, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('material', r.material_type, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.sampled_by, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  IF to_regclass('public.approved_sources') IS NOT NULL THEN
    FOR r IN SELECT stockpile_location, material_type FROM public.approved_sources LOOP
      PERFORM public.labtrak_glossary_put('source', r.stockpile_location, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('material', r.material_type, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  IF to_regclass('public.st_users') IS NOT NULL THEN
    FOR r IN SELECT name FROM public.st_users LOOP
      PERFORM public.labtrak_glossary_put('technician', r.name, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  IF to_regclass('public.st_user_profiles') IS NOT NULL THEN
    FOR r IN SELECT display_name FROM public.st_user_profiles WHERE active = TRUE LOOP
      PERFORM public.labtrak_glossary_put('technician', r.display_name, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  IF to_regclass('public.concrete_sets') IS NOT NULL THEN
    FOR r IN
      SELECT contract, fa_project, contractor, subcontractor, supplier, mix_design,
             pour_location, sampled_by, concrete_class, county, plant
      FROM public.concrete_sets
      LIMIT 4000
    LOOP
      PERFORM public.labtrak_glossary_put('contract', r.contract, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('project', r.fa_project, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('contractor', r.contractor, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('contractor', r.subcontractor, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('supplier', r.supplier, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('mix', r.mix_design, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('location', r.pour_location, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.sampled_by, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('class', r.concrete_class, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('county', r.county, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('supplier', r.plant, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  IF to_regclass('public.mix_designs') IS NOT NULL THEN
    FOR r IN SELECT name, supplier, concrete_class, plant FROM public.mix_designs LOOP
      PERFORM public.labtrak_glossary_put('mix', r.name, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('supplier', r.supplier, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('class', r.concrete_class, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('supplier', r.plant, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  SELECT count(*)::INTEGER INTO n FROM public.labtrak_glossary WHERE active = TRUE;
  RETURN n;
END;
$$;

GRANT EXECUTE ON FUNCTION public.labtrak_glossary_refresh(TEXT) TO authenticated;

SELECT public.labtrak_glossary_refresh('');

NOTIFY pgrst, 'reload schema';
