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
