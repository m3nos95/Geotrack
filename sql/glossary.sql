-- Shared LabTrak report glossary. Run once in the Supabase SQL editor.
-- One copy for every login: contract numbers, project names, sources,
-- contractors, technician names, and other known report terms.
-- Station point locations (129+88, 2' RCL, offset L/R of CL) are not
-- stored and are deactivated if they were already seeded.
-- Photo-to-text scores sloppy handwriting against this list on the
-- confirm-before-save review. Nothing is saved until Confirm.
-- Safe to run again. Existing rows are kept. CREATE OR REPLACE and
-- ON CONFLICT DO NOTHING make a second run after a partial failure safe.
-- Selects only columns that exist on the live tables. Live field_tests
-- has no fa_project column; F.A. project is density_data->>'fa_project'
-- and nuclear_data->>'fa' (the keys LabTrak writes on save).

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

CREATE OR REPLACE FUNCTION public.labtrak_glossary_is_station(p_term TEXT)
RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE
AS $$
  SELECT CASE
    WHEN btrim(coalesce(p_term, '')) = '' THEN FALSE
    WHEN btrim(p_term) ~ '\d+\s*\+\s*\d{2}(\.\d+)?' THEN TRUE
    WHEN btrim(p_term) ~* '\d+(\.\d+)?\s*([''′]|ft|feet|in|inch(es)?)\s*([lr]\s*c\.?\s*l\.?|[lr]cl|[lr]t\y|[lr]\y|left|right)' THEN TRUE
    WHEN btrim(p_term) ~* '\y([lr]\s*c\.?\s*l\.?|[lr]cl)\y' THEN TRUE
    WHEN btrim(p_term) ~* '\y(left|right|lt|rt|[lr])\s+(of\s+)?(c\.?\s*l\.?|center\s*line|centre\s*line)\y' THEN TRUE
    ELSE FALSE
  END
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
  IF public.labtrak_glossary_is_station(v_term) THEN
    RETURN FALSE;
  END IF;
  INSERT INTO public.labtrak_glossary (id, kind, term, term_norm, origin, updated_by)
  VALUES (p_kind || ':' || v_norm, p_kind, v_term, v_norm, coalesce(nullif(p_origin, ''), 'seeded'), coalesce(p_updated_by, ''))
  ON CONFLICT (kind, term_norm) DO NOTHING;
  RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.labtrak_glossary_norm(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.labtrak_glossary_is_station(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.labtrak_glossary_put(TEXT, TEXT, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.labtrak_glossary_has_col(p_table TEXT, p_column TEXT)
RETURNS BOOLEAN
LANGUAGE SQL STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = p_table
      AND column_name = p_column
  )
$$;

CREATE OR REPLACE FUNCTION public.labtrak_glossary_col(p_table TEXT, p_spec TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_col TEXT;
  v_type TEXT := 'text';
BEGIN
  v_col := split_part(p_spec, ':', 1);
  IF position(':' in coalesce(p_spec, '')) > 0 THEN
    v_type := lower(split_part(p_spec, ':', 2));
  END IF;
  IF v_type NOT IN ('text', 'jsonb', 'boolean', 'integer', 'timestamptz', 'date', 'time', 'numeric') THEN
    v_type := 'text';
  END IF;
  IF v_col IS NULL OR v_col !~ '^[a-z_][a-z0-9_]*$' THEN
    RETURN 'NULL::text AS _invalid';
  END IF;
  IF public.labtrak_glossary_has_col(p_table, v_col) THEN
    RETURN quote_ident(v_col);
  END IF;
  RETURN format('NULL::%s AS %I', v_type, v_col);
END;
$$;

CREATE OR REPLACE FUNCTION public.labtrak_glossary_pick(p_table TEXT, VARIADIC p_cols TEXT[])
RETURNS TEXT
LANGUAGE SQL STABLE
SET search_path = public
AS $$
  SELECT coalesce(
    string_agg(public.labtrak_glossary_col(p_table, c), ', ' ORDER BY ordinality),
    'NULL::text AS _none'
  )
  FROM unnest(p_cols) WITH ORDINALITY AS t(c, ordinality)
$$;

REVOKE ALL ON FUNCTION public.labtrak_glossary_has_col(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.labtrak_glossary_col(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.labtrak_glossary_pick(TEXT, TEXT[]) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.labtrak_glossary_refresh(p_updated_by TEXT DEFAULT '')
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n INTEGER := 0;
  r RECORD;
  t TEXT;
  v_role TEXT;
  v_sql TEXT;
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
    v_sql := format(
      'SELECT %s FROM public.projects%s',
      public.labtrak_glossary_pick(
        'projects',
        'contract', 'fa_project', 'contractor', 'road', 'description', 'material_type',
        'reported_by', 'reviewed_by', 'qa_supervisor', 'geo_engineer'
      ),
      CASE WHEN public.labtrak_glossary_has_col('projects', 'deleted_at')
        THEN ' WHERE deleted_at IS NULL' ELSE '' END
    );
    FOR r IN EXECUTE v_sql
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
    v_sql := format(
      'SELECT %s FROM public.samples%s LIMIT 8000',
      public.labtrak_glossary_pick(
        'samples',
        'contract', 'fa_project', 'contractor', 'road', 'location', 'source', 'material_type',
        'sampled_by', 'supplied_by', 'reported_by', 'reviewed_by', 'qa_supervisor',
        'ia_supervisor', 'geo_engineer', 'sample_type', 'lab_data:jsonb', 'nuclear_data:jsonb',
        'density_data:jsonb'
      ),
      CASE WHEN public.labtrak_glossary_has_col('samples', 'deleted_at')
        THEN ' WHERE deleted_at IS NULL' ELSE '' END
    );
    FOR r IN EXECUTE v_sql
    LOOP
      PERFORM public.labtrak_glossary_put('contract', r.contract, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('project', r.fa_project, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('project', r.density_data->>'fa_project', 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('project', r.nuclear_data->>'fa', 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('contractor', r.contractor, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('contractor', r.density_data->>'contractor', 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('road', r.road, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('location', r.location, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('source', r.source, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('source', r.density_data->>'material_source', 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('material', r.material_type, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.sampled_by, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.reported_by, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.reviewed_by, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.qa_supervisor, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.ia_supervisor, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.geo_engineer, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('supplier', r.supplied_by, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('sample_type', r.sample_type, 'seeded', p_updated_by);
      IF r.lab_data IS NOT NULL THEN
        PERFORM public.labtrak_glossary_put('material', r.lab_data->>'agg_type', 'seeded', p_updated_by);
        PERFORM public.labtrak_glossary_put('technician', r.lab_data->>'reported_by', 'seeded', p_updated_by);
        FOR t IN
          SELECT jsonb_array_elements_text(e.value)
          FROM jsonb_each(COALESCE(r.lab_data->'section_techs', '{}'::jsonb)) AS e
          WHERE jsonb_typeof(e.value) = 'array'
        LOOP
          PERFORM public.labtrak_glossary_put('technician', t, 'seeded', p_updated_by);
        END LOOP;
      END IF;
      IF r.nuclear_data IS NOT NULL THEN
        PERFORM public.labtrak_glossary_put('technician', r.nuclear_data->>'operator', 'seeded', p_updated_by);
      END IF;
      IF r.density_data IS NOT NULL THEN
        PERFORM public.labtrak_glossary_put('technician', r.density_data->>'tested_by', 'seeded', p_updated_by);
        PERFORM public.labtrak_glossary_put('technician', r.density_data->>'reviewed_by', 'seeded', p_updated_by);
      END IF;
    END LOOP;
  END IF;

  IF to_regclass('public.field_tests') IS NOT NULL THEN
    v_sql := format(
      'SELECT %s FROM public.field_tests LIMIT 4000',
      public.labtrak_glossary_pick(
        'field_tests',
        'contract', 'fa_project', 'contractor', 'road', 'location', 'material_type',
        'sampled_by', 'nuclear_data:jsonb', 'density_data:jsonb'
      )
    );
    FOR r IN EXECUTE v_sql
    LOOP
      PERFORM public.labtrak_glossary_put('contract', r.contract, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('contract', r.nuclear_data->>'contract', 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('project', r.fa_project, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('project', r.density_data->>'fa_project', 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('project', r.nuclear_data->>'fa', 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('contractor', r.contractor, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('contractor', r.density_data->>'contractor', 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('road', r.road, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('road', r.nuclear_data->>'road', 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('location', r.location, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('source', r.density_data->>'material_source', 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('material', r.material_type, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('material', r.density_data->>'material_type', 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('material', r.nuclear_data->>'material', 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.sampled_by, 'seeded', p_updated_by);
      IF r.nuclear_data IS NOT NULL THEN
        PERFORM public.labtrak_glossary_put('technician', r.nuclear_data->>'operator', 'seeded', p_updated_by);
      END IF;
      IF r.density_data IS NOT NULL THEN
        PERFORM public.labtrak_glossary_put('technician', r.density_data->>'tested_by', 'seeded', p_updated_by);
        PERFORM public.labtrak_glossary_put('technician', r.density_data->>'reviewed_by', 'seeded', p_updated_by);
      END IF;
    END LOOP;
  END IF;

  IF to_regclass('public.core_drills') IS NOT NULL THEN
    v_sql := format(
      'SELECT %s FROM public.core_drills LIMIT 4000',
      public.labtrak_glossary_pick(
        'core_drills',
        'contract', 'road', 'location', 'layer_type', 'sampled_by'
      )
    );
    FOR r IN EXECUTE v_sql
    LOOP
      PERFORM public.labtrak_glossary_put('contract', r.contract, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('road', r.road, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('location', r.location, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('material', r.layer_type, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('technician', r.sampled_by, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  IF to_regclass('public.approved_sources') IS NOT NULL THEN
    v_sql := format(
      'SELECT %s FROM public.approved_sources',
      public.labtrak_glossary_pick('approved_sources', 'stockpile_location', 'material_type')
    );
    FOR r IN EXECUTE v_sql LOOP
      PERFORM public.labtrak_glossary_put('source', r.stockpile_location, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('material', r.material_type, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  IF to_regclass('public.st_users') IS NOT NULL THEN
    v_sql := format(
      'SELECT %s FROM public.st_users',
      public.labtrak_glossary_pick('st_users', 'name')
    );
    FOR r IN EXECUTE v_sql LOOP
      PERFORM public.labtrak_glossary_put('technician', r.name, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  IF to_regclass('public.st_user_profiles') IS NOT NULL THEN
    v_sql := format(
      'SELECT %s FROM public.st_user_profiles%s',
      public.labtrak_glossary_pick('st_user_profiles', 'display_name'),
      CASE WHEN public.labtrak_glossary_has_col('st_user_profiles', 'active')
        THEN ' WHERE active = TRUE' ELSE '' END
    );
    FOR r IN EXECUTE v_sql LOOP
      PERFORM public.labtrak_glossary_put('technician', r.display_name, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  IF to_regclass('public.concrete_sets') IS NOT NULL THEN
    v_sql := format(
      'SELECT %s FROM public.concrete_sets LIMIT 4000',
      public.labtrak_glossary_pick(
        'concrete_sets',
        'contract', 'fa_project', 'contractor', 'subcontractor', 'supplier', 'mix_design',
        'pour_location', 'sampled_by', 'concrete_class', 'county', 'plant', 'materials:jsonb'
      )
    );
    FOR r IN EXECUTE v_sql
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
      IF r.materials IS NOT NULL THEN
        PERFORM public.labtrak_glossary_put('material', r.materials->>'cement1', 'seeded', p_updated_by);
        PERFORM public.labtrak_glossary_put('material', r.materials->>'cement2', 'seeded', p_updated_by);
        PERFORM public.labtrak_glossary_put('material', r.materials->>'cement3', 'seeded', p_updated_by);
        PERFORM public.labtrak_glossary_put('material', r.materials->>'admix1', 'seeded', p_updated_by);
        PERFORM public.labtrak_glossary_put('material', r.materials->>'aea', 'seeded', p_updated_by);
        PERFORM public.labtrak_glossary_put('material', COALESCE(r.materials->>'fineAgg', r.materials->>'fine_agg'), 'seeded', p_updated_by);
        PERFORM public.labtrak_glossary_put('material', COALESCE(r.materials->>'coarseAgg', r.materials->>'coarse_agg'), 'seeded', p_updated_by);
        PERFORM public.labtrak_glossary_put('source', r.materials->>'water', 'seeded', p_updated_by);
      END IF;
    END LOOP;
  END IF;

  IF to_regclass('public.concrete_cylinders') IS NOT NULL THEN
    v_sql := format(
      'SELECT %s FROM public.concrete_cylinders LIMIT 8000',
      public.labtrak_glossary_pick('concrete_cylinders', 'tech_break')
    );
    FOR r IN EXECUTE v_sql LOOP
      PERFORM public.labtrak_glossary_put('technician', r.tech_break, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  IF to_regclass('public.mix_designs') IS NOT NULL THEN
    v_sql := format(
      'SELECT %s FROM public.mix_designs',
      public.labtrak_glossary_pick('mix_designs', 'name', 'supplier', 'concrete_class', 'plant')
    );
    FOR r IN EXECUTE v_sql LOOP
      PERFORM public.labtrak_glossary_put('mix', r.name, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('supplier', r.supplier, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('class', r.concrete_class, 'seeded', p_updated_by);
      PERFORM public.labtrak_glossary_put('supplier', r.plant, 'seeded', p_updated_by);
    END LOOP;
  END IF;

  UPDATE public.labtrak_glossary
     SET active = FALSE,
         updated_at = NOW(),
         updated_by = coalesce(p_updated_by, updated_by)
   WHERE active = TRUE
     AND public.labtrak_glossary_is_station(term);

  SELECT count(*)::INTEGER INTO n FROM public.labtrak_glossary WHERE active = TRUE;
  RETURN n;
END;
$$;

GRANT EXECUTE ON FUNCTION public.labtrak_glossary_refresh(TEXT) TO authenticated;

SELECT public.labtrak_glossary_refresh('');

NOTIFY pgrst, 'reload schema';
