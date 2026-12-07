-- ConTrak + Source of Supply source of truth. Run once in the Supabase SQL editor.
-- ConTrak books/access and Source of Supply letters/workspace/projects live here.
-- This is the only copy that counts for every device and every LabTrak login.
-- Browser storage is only a cache. If this database is unreachable, ConTrak and
-- Source of Supply show an error instead of treating the device cache as the
-- working list.
-- Adds created_by / updated_by / updated_at where they were missing.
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

GRANT EXECUTE ON FUNCTION public.st_current_role() TO authenticated;

CREATE OR REPLACE FUNCTION public.st_app_user_id()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT app_user_id FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.st_profile_name()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT display_name FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.project_visible_to_current_pm(manager TEXT)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.st_current_role() = 'pm'
    AND manager IS NOT NULL
    AND btrim(manager) <> ''
    AND (
      manager = public.st_app_user_id()
      OR lower(btrim(manager)) = lower(btrim(COALESCE(public.st_profile_name(), '')))
    )
$$;

GRANT EXECUTE ON FUNCTION public.st_app_user_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.st_profile_name() TO authenticated;
GRANT EXECUTE ON FUNCTION public.project_visible_to_current_pm(TEXT) TO authenticated;

CREATE TABLE IF NOT EXISTS public.contrak_access (
  user_id TEXT PRIMARY KEY,
  contrak_role TEXT NOT NULL DEFAULT 'none',
  contrak_scope TEXT NOT NULL DEFAULT 'own',
  view_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.contrak_books (
  user_id TEXT PRIMARY KEY,
  state JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.contrak_access
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.contrak_access
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.contrak_access
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.contrak_access
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.contrak_books
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.contrak_books
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.contrak_books
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.contrak_books
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS public.sos_letters (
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
  created_by   TEXT NOT NULL DEFAULT '',
  updated_by   TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at   TIMESTAMPTZ
);

ALTER TABLE public.sos_letters
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.sos_letters
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.sos_letters
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS public.labtrak_shared (
  id          TEXT PRIMARY KEY,
  payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by  TEXT NOT NULL DEFAULT '',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by  TEXT NOT NULL DEFAULT ''
);

ALTER TABLE public.labtrak_shared
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.labtrak_shared
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.labtrak_shared
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_sos_letters_contract ON public.sos_letters (contract);
CREATE INDEX IF NOT EXISTS idx_sos_letters_created ON public.sos_letters (created_at DESC);

DO $$
BEGIN
  IF to_regprocedure('public.set_updated_at()') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_contrak_access_updated_at ON public.contrak_access';
    EXECUTE 'CREATE TRIGGER trg_contrak_access_updated_at BEFORE UPDATE ON public.contrak_access FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_contrak_books_updated_at ON public.contrak_books';
    EXECUTE 'CREATE TRIGGER trg_contrak_books_updated_at BEFORE UPDATE ON public.contrak_books FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_sos_letters_updated_at ON public.sos_letters';
    EXECUTE 'CREATE TRIGGER trg_sos_letters_updated_at BEFORE UPDATE ON public.sos_letters FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_labtrak_shared_updated_at ON public.labtrak_shared';
    EXECUTE 'CREATE TRIGGER trg_labtrak_shared_updated_at BEFORE UPDATE ON public.labtrak_shared FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
  END IF;
END $$;

ALTER TABLE public.contrak_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contrak_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sos_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.labtrak_shared ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.contrak_can_read_user(target TEXT)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
    AND (
      public.st_is_admin()
      OR (target IS NOT NULL AND target = public.st_app_user_id())
      OR EXISTS (
        SELECT 1 FROM public.contrak_access AS a
        WHERE a.user_id = public.st_app_user_id()
          AND (
            a.contrak_role = 'admin'
            OR a.contrak_scope = 'all'
            OR jsonb_exists(COALESCE(a.view_ids, '[]'::jsonb), target)
          )
      )
    )
$$;

CREATE OR REPLACE FUNCTION public.contrak_can_write_access()
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
    AND (
      public.st_is_admin()
      OR EXISTS (
        SELECT 1 FROM public.contrak_access AS a
        WHERE a.user_id = public.st_app_user_id()
          AND a.contrak_role = 'admin'
      )
    )
$$;

CREATE OR REPLACE FUNCTION public.contrak_can_write_book(target TEXT)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
    AND (
      public.st_is_admin()
      OR target = public.st_app_user_id()
      OR EXISTS (
        SELECT 1 FROM public.contrak_access AS a
        WHERE a.user_id = public.st_app_user_id()
          AND a.contrak_role = 'admin'
      )
    )
$$;

DROP POLICY IF EXISTS "contrak_access_all" ON public.contrak_access;
DROP POLICY IF EXISTS "contrak_books_all" ON public.contrak_books;
DROP POLICY IF EXISTS "contrak_access read" ON public.contrak_access;
DROP POLICY IF EXISTS "contrak_access write" ON public.contrak_access;
CREATE POLICY "contrak_access read" ON public.contrak_access
  FOR SELECT TO authenticated USING (public.contrak_can_read_user(user_id));
CREATE POLICY "contrak_access write" ON public.contrak_access
  FOR ALL TO authenticated
  USING (public.contrak_can_write_access())
  WITH CHECK (public.contrak_can_write_access());

DROP POLICY IF EXISTS "contrak_books read" ON public.contrak_books;
DROP POLICY IF EXISTS "contrak_books insert" ON public.contrak_books;
DROP POLICY IF EXISTS "contrak_books update" ON public.contrak_books;
CREATE POLICY "contrak_books read" ON public.contrak_books
  FOR SELECT TO authenticated USING (public.contrak_can_read_user(user_id));
CREATE POLICY "contrak_books insert" ON public.contrak_books
  FOR INSERT TO authenticated WITH CHECK (public.contrak_can_write_book(user_id));
CREATE POLICY "contrak_books update" ON public.contrak_books
  FOR UPDATE TO authenticated
  USING (public.contrak_can_write_book(user_id))
  WITH CHECK (public.contrak_can_write_book(user_id));

DROP POLICY IF EXISTS "sos_letters staff read" ON public.sos_letters;
DROP POLICY IF EXISTS "sos_letters staff insert" ON public.sos_letters;
DROP POLICY IF EXISTS "sos_letters staff update" ON public.sos_letters;
DROP POLICY IF EXISTS "sos_letters pm read" ON public.sos_letters;
DROP POLICY IF EXISTS "labtrak_sos_letters_all" ON public.sos_letters;
CREATE POLICY "sos_letters staff read" ON public.sos_letters
  FOR SELECT TO authenticated USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
  );
CREATE POLICY "sos_letters staff insert" ON public.sos_letters
  FOR INSERT TO authenticated WITH CHECK (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
  );
CREATE POLICY "sos_letters staff update" ON public.sos_letters
  FOR UPDATE TO authenticated
  USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
  )
  WITH CHECK (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
  );
CREATE POLICY "sos_letters pm read" ON public.sos_letters
  FOR SELECT TO authenticated USING (
    public.st_current_role() = 'pm'
    AND lower(btrim(contract)) IN (
      SELECT lower(btrim(p.contract))
      FROM public.projects p
      WHERE p.deleted_at IS NULL
        AND p.contract IS NOT NULL
        AND public.project_visible_to_current_pm(p.project_manager)
    )
  );

DROP POLICY IF EXISTS "labtrak_shared staff all" ON public.labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared_all" ON public.labtrak_shared;
CREATE POLICY "labtrak_shared staff all" ON public.labtrak_shared
  FOR ALL TO authenticated
  USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
  )
  WITH CHECK (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
  );

REVOKE ALL ON TABLE public.contrak_access FROM anon;
REVOKE ALL ON TABLE public.contrak_books FROM anon;
REVOKE ALL ON TABLE public.sos_letters FROM anon;
REVOKE ALL ON TABLE public.labtrak_shared FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.contrak_access TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.contrak_books TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.sos_letters TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.labtrak_shared TO authenticated;

NOTIFY pgrst, 'reload schema';
