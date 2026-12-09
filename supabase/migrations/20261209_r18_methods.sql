-- R-18 accredited AASHTO methods, plus training / evaluation columns.
-- Run once in the Supabase SQL editor.
-- Training and Evals and the technician certification block on reports
-- use this catalog (current / expired / missing), not a free-text notes list.
-- Safe to run again. Existing rows are kept.
-- LabTrak test assignment (soil sieve T-88, liquid limit T-89, plastic limit T-90,
-- and the rest) lives in js/r18-methods.js as LABTRAK_TESTS. No extra table.

CREATE TABLE IF NOT EXISTS public.r18_test_methods (
  id            TEXT PRIMARY KEY,
  lab_id        TEXT NOT NULL,
  code          TEXT NOT NULL,
  designation   TEXT NOT NULL,
  title         TEXT NOT NULL DEFAULT '',
  section       TEXT NOT NULL DEFAULT '',
  report_keys   JSONB NOT NULL DEFAULT '[]'::jsonb,
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS r18_test_methods_lab_code
  ON public.r18_test_methods (lab_id, code);

CREATE INDEX IF NOT EXISTS r18_test_methods_lab_idx
  ON public.r18_test_methods (lab_id) WHERE active = TRUE;

ALTER TABLE public.r18_trainings
  ADD COLUMN IF NOT EXISTS method_id TEXT;
ALTER TABLE public.r18_trainings
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'training';
ALTER TABLE public.r18_trainings
  ADD COLUMN IF NOT EXISTS result TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS r18_trainings_method_idx
  ON public.r18_trainings (method_id);
CREATE INDEX IF NOT EXISTS r18_trainings_user_method_idx
  ON public.r18_trainings (user_id, method_id);

ALTER TABLE public.r18_test_methods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "r18_test_methods authenticated read"  ON public.r18_test_methods;
DROP POLICY IF EXISTS "r18_test_methods authenticated write" ON public.r18_test_methods;

CREATE POLICY "r18_test_methods authenticated read" ON public.r18_test_methods
  FOR SELECT TO authenticated
  USING (public.st_current_role() IS NOT NULL);

CREATE POLICY "r18_test_methods authenticated write" ON public.r18_test_methods
  FOR ALL TO authenticated
  USING (public.st_current_role() IS NOT NULL)
  WITH CHECK (public.st_current_role() IS NOT NULL);

REVOKE ALL ON TABLE public.r18_test_methods FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.r18_test_methods TO authenticated;

NOTIFY pgrst, 'reload schema';
