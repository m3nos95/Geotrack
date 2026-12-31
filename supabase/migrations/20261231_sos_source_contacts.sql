-- Source of Supply: per-source companies, contacts, pit mapping, and report send log.
-- Safe to run more than once (idempotent). Does not modify existing approved_sources rows.
-- Rollback: supabase/migrations/20261231_sos_source_contacts_rollback.sql

BEGIN;

-- 1. Source companies (one row per material supplier / producer company)
CREATE TABLE IF NOT EXISTS public.source_companies (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  name_key    TEXT GENERATED ALWAYS AS (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) STORED,
  confirmed   BOOLEAN NOT NULL DEFAULT FALSE,
  notes       TEXT,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT source_companies_name_nonempty CHECK (length(btrim(name)) BETWEEN 1 AND 160)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_source_companies_name_key
  ON public.source_companies (name_key);

-- 2. Source contacts (emails on the company, reused across every project and pit)
CREATE TABLE IF NOT EXISTS public.source_contacts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  UUID NOT NULL REFERENCES public.source_companies(id) ON DELETE CASCADE,
  name        TEXT NOT NULL DEFAULT '',
  email       TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT source_contacts_email_check CHECK (
    email = btrim(email)
    AND length(email) <= 200
    AND email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_source_contacts_company_email
  ON public.source_contacts (company_id, lower(btrim(email)));

CREATE INDEX IF NOT EXISTS idx_source_contacts_company_active
  ON public.source_contacts (company_id)
  WHERE active = TRUE;

-- 3. Map each approved_sources pit/stockpile_key to a source company
CREATE TABLE IF NOT EXISTS public.source_company_map (
  stockpile_key       TEXT PRIMARY KEY,
  stockpile_location  TEXT NOT NULL DEFAULT '',
  company_id          UUID NOT NULL REFERENCES public.source_companies(id) ON DELETE CASCADE,
  confirmed           BOOLEAN NOT NULL DEFAULT FALSE,
  mapped_by           TEXT,
  mapped_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT source_company_map_key_nonempty CHECK (length(btrim(stockpile_key)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_source_company_map_company
  ON public.source_company_map (company_id);

-- 4. Report email send log (append-only audit trail for internal and source copies)
CREATE TABLE IF NOT EXISTS public.report_email_sends (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sample_id      UUID,
  test_no        TEXT,
  contract       TEXT,
  company_id     UUID REFERENCES public.source_companies(id) ON DELETE SET NULL,
  company_name   TEXT,
  version        TEXT NOT NULL CHECK (version IN ('internal', 'source')),
  recipients_to  TEXT[] NOT NULL DEFAULT '{}',
  recipients_cc  TEXT[] NOT NULL DEFAULT '{}',
  subject        TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped_no_company', 'skipped_no_contact')),
  error          TEXT,
  resend_of      UUID REFERENCES public.report_email_sends(id) ON DELETE SET NULL,
  sent_by        TEXT,
  sent_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_report_email_sends_sample
  ON public.report_email_sends (sample_id, sent_at DESC);

CREATE INDEX IF NOT EXISTS idx_report_email_sends_company
  ON public.report_email_sends (company_id, sent_at DESC);

CREATE INDEX IF NOT EXISTS idx_report_email_sends_sent_at
  ON public.report_email_sends (sent_at DESC);

-- 5. Helper RPC: resolve a project's project_manager value to the active PM login email (staff only)
CREATE OR REPLACE FUNCTION public.st_project_pm_email(p_manager TEXT)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth
AS $$
DECLARE
  v_mgr   TEXT := btrim(COALESCE(p_manager, ''));
  v_email TEXT;
BEGIN
  IF NOT (SELECT public.st_is_staff()) THEN
    RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501';
  END IF;
  IF v_mgr = '' THEN
    RETURN NULL;
  END IF;
  SELECT u.email::text INTO v_email
  FROM public.st_user_profiles p
  JOIN auth.users u ON u.id = p.auth_user_id
  WHERE p.role = 'pm'
    AND p.active = TRUE
    AND (
      p.app_user_id = v_mgr
      OR lower(btrim(COALESCE(p.display_name, ''))) = lower(v_mgr)
    )
  ORDER BY p.updated_at DESC NULLS LAST
  LIMIT 1;
  RETURN v_email;
END;
$$;

REVOKE ALL ON FUNCTION public.st_project_pm_email(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_project_pm_email(TEXT) TO authenticated;

-- 6. Row-Level Security: staff only. pm, supplier, consultant, ccrl, core, and anon get no access.
ALTER TABLE public.source_companies   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_contacts    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_company_map ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_email_sends ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.source_companies   FROM anon;
REVOKE ALL ON public.source_contacts    FROM anon;
REVOKE ALL ON public.source_company_map FROM anon;
REVOKE ALL ON public.report_email_sends FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.source_companies   TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.source_contacts    TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.source_company_map TO authenticated;

-- Append-only send log for authenticated staff (service_role also writes from edge function)
REVOKE ALL ON public.report_email_sends FROM authenticated;
GRANT SELECT, INSERT ON public.report_email_sends TO authenticated;

DROP POLICY IF EXISTS "source_companies staff all" ON public.source_companies;
CREATE POLICY "source_companies staff all" ON public.source_companies
  FOR ALL TO authenticated
  USING ((SELECT public.st_is_staff()))
  WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "source_contacts staff all" ON public.source_contacts;
CREATE POLICY "source_contacts staff all" ON public.source_contacts
  FOR ALL TO authenticated
  USING ((SELECT public.st_is_staff()))
  WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "source_company_map staff all" ON public.source_company_map;
CREATE POLICY "source_company_map staff all" ON public.source_company_map
  FOR ALL TO authenticated
  USING ((SELECT public.st_is_staff()))
  WITH CHECK ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "report_email_sends staff read" ON public.report_email_sends;
CREATE POLICY "report_email_sends staff read" ON public.report_email_sends
  FOR SELECT TO authenticated
  USING ((SELECT public.st_is_staff()));

DROP POLICY IF EXISTS "report_email_sends staff insert" ON public.report_email_sends;
CREATE POLICY "report_email_sends staff insert" ON public.report_email_sends
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.st_is_staff()));

-- 7. Seed source_companies and source_company_map from approved_sources (grouping on text before " - ")
DO $$
BEGIN
  IF to_regclass('public.approved_sources') IS NOT NULL THEN
    INSERT INTO public.source_companies (name, confirmed, created_by)
    SELECT DISTINCT
      btrim(split_part(a.stockpile_location, ' - ', 1)) AS company_name,
      FALSE,
      'seed'
    FROM public.approved_sources a
    WHERE a.stockpile_location IS NOT NULL
      AND length(btrim(split_part(a.stockpile_location, ' - ', 1))) > 0
    ON CONFLICT (name_key) DO NOTHING;

    INSERT INTO public.source_company_map (stockpile_key, stockpile_location, company_id, confirmed, mapped_by)
    SELECT DISTINCT ON (s.skey)
      s.skey,
      s.loc,
      c.id,
      FALSE,
      'seed'
    FROM (
      SELECT
        lower(regexp_replace(btrim(a.stockpile_location), '\s+', ' ', 'g')) AS skey,
        btrim(a.stockpile_location) AS loc,
        lower(regexp_replace(btrim(split_part(a.stockpile_location, ' - ', 1)), '\s+', ' ', 'g')) AS ckey
      FROM public.approved_sources a
      WHERE a.stockpile_location IS NOT NULL
        AND length(btrim(a.stockpile_location)) > 0
    ) s
    JOIN public.source_companies c ON c.name_key = s.ckey
    ORDER BY s.skey, s.loc
    ON CONFLICT (stockpile_key) DO NOTHING;
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
