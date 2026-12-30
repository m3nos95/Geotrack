-- R-18: restore staff read/write on the R-18 workspace tables after the RLS lockdown.
-- Run once in the Supabase SQL Editor AFTER supabase/migrations/20261229_rls_lockdown.sql.
-- Fresh installs: run this after the lockdown (the lockdown file also contains this block,
-- so re-running the lockdown later keeps staff access).
-- Databases where 20261230_r18_staff_access_fix_v2.sql was already run need nothing more.
-- Safe to run again. Changes policies only; no data is changed.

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

NOTIFY pgrst, 'reload schema';
