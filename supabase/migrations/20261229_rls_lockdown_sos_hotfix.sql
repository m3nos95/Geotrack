-- Hotfix for supabase/migrations/20261229_rls_lockdown.sql.
-- Problem: the lockdown replaced the labtrak_shared read policy with one that lets every
-- signed-in role except supplier read every row, including id = 'sos' (the Source of Supply
-- shared workspace: draft letters, projects, CC contacts, signature image). It also let PMs
-- read the other shared rows, which they could not read before.
-- Fix: put back the read rule from 20261212_source_supply_hardening.sql:
--   * 'sos' row: readable only by admin, section_admin, lab
--   * every other row: readable by any signed-in role except pm and supplier
-- Insert/update/delete policies from the lockdown are left as they are.
-- Run once in the Supabase SQL Editor on a database where the lockdown has already been run.
-- Safe to re-run (idempotent). Changes policies only; no data is touched.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.labtrak_shared') IS NULL THEN
    RAISE NOTICE 'public.labtrak_shared does not exist; nothing to fix';
    RETURN;
  END IF;

  -- Remove any older broad permissive policies that could re-open reads.
  DROP POLICY IF EXISTS "labtrak_shared staff all" ON public.labtrak_shared;
  DROP POLICY IF EXISTS "labtrak_shared_all" ON public.labtrak_shared;
  DROP POLICY IF EXISTS "labtrak_shared staff write" ON public.labtrak_shared;
  DROP POLICY IF EXISTS "labtrak_shared staff read" ON public.labtrak_shared;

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

  REVOKE ALL ON TABLE public.labtrak_shared FROM anon;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
