-- Rollback for 20261231_sos_source_contacts.sql
-- Removes per-source companies, contacts, pit mapping, report send log, and PM email RPC.

BEGIN;

DROP FUNCTION IF EXISTS public.st_project_pm_email(TEXT);
DROP TABLE IF EXISTS public.report_email_sends;
DROP TABLE IF EXISTS public.source_company_map;
DROP TABLE IF EXISTS public.source_contacts;
DROP TABLE IF EXISTS public.source_companies;

COMMIT;

NOTIFY pgrst, 'reload schema';
