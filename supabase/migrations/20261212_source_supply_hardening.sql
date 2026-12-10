-- Source supply hardening (Approved Sources chart + Source of Supply letters).
-- Re-runnable. Run once in the Supabase SQL editor; running it again changes nothing.
-- 1. Adds the columns the app already sends but no migration ever created.
-- 2. Keeps one chart row per source + material, and archives (never silently drops) duplicates.
-- 3. Writes every chart change to approved_source_history (who, when, old/new status + dates).
-- 4. Keeps SOS letter revisions (sos_letter_versions) instead of overwriting them.
-- 5. Tightens who can read/write the chart and the SOS letters/workspace.
-- 6. Lets a PM see a letter even when the contract is typed T-201109502 vs T201109502.

-- ── 1. Columns the app already uses ─────────────────────────────────────
ALTER TABLE public.approved_sources ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE public.approved_sources ADD COLUMN IF NOT EXISTS sample_id UUID;
ALTER TABLE public.samples  ADD COLUMN IF NOT EXISTS push_to_sources BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.samples  ADD COLUMN IF NOT EXISTS sync_to_chart   BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS track_sources   BOOLEAN NOT NULL DEFAULT FALSE;

-- Same name typed two ways ("Allan Myers - Elk Mills" / "allan myers  - elk mills ") is one source.
ALTER TABLE public.approved_sources ADD COLUMN IF NOT EXISTS stockpile_key TEXT
  GENERATED ALWAYS AS (lower(regexp_replace(btrim(stockpile_location), '\s+', ' ', 'g'))) STORED;

-- ── 2. One row per source + material; keep what we remove ───────────────
CREATE TABLE IF NOT EXISTS public.approved_sources_dupes (
  LIKE public.approved_sources INCLUDING DEFAULTS,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
REVOKE ALL ON public.approved_sources_dupes FROM anon, authenticated;
ALTER TABLE public.approved_sources_dupes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uq_approved_sources_key_material') THEN
    WITH ranked AS (
      SELECT id,
             row_number() OVER (
               PARTITION BY stockpile_key, material_type
               ORDER BY (COALESCE(status, '') <> 'untested') DESC,
                        updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id
             ) AS rn
      FROM public.approved_sources
      WHERE material_type IS NOT NULL
    ), moved AS (
      INSERT INTO public.approved_sources_dupes (id, stockpile_location, material_type, sample_date, expire_date,
        status, sample_no, notes, updated_by, created_at, updated_at, source, sample_id, stockpile_key)
      SELECT a.id, a.stockpile_location, a.material_type, a.sample_date, a.expire_date,
             a.status, a.sample_no, a.notes, a.updated_by, a.created_at, a.updated_at, a.source, a.sample_id, a.stockpile_key
      FROM public.approved_sources a JOIN ranked r ON r.id = a.id
      WHERE r.rn > 1
      RETURNING id
    )
    DELETE FROM public.approved_sources WHERE id IN (SELECT id FROM moved);
    CREATE UNIQUE INDEX uq_approved_sources_key_material
      ON public.approved_sources (stockpile_key, material_type);
  END IF;
END $$;

-- Dates stay TEXT (the app and the Excel import both write ISO dates). Guard new writes only.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'approved_sources_dates_iso') THEN
    ALTER TABLE public.approved_sources ADD CONSTRAINT approved_sources_dates_iso CHECK (
      (sample_date IS NULL OR sample_date ~ '^\d{4}-\d{2}-\d{2}$')
      AND (expire_date IS NULL OR expire_date ~ '^\d{4}-\d{2}-\d{2}$')
    ) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'approved_sources_status_known') THEN
    ALTER TABLE public.approved_sources ADD CONSTRAINT approved_sources_status_known CHECK (
      status IS NULL OR status IN ('approved', 'failed', 'none_on_site', 'untested', 'pending')
    ) NOT VALID;
  END IF;
END $$;

-- ── 3. Chart history ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.approved_source_history (
  id                 BIGSERIAL PRIMARY KEY,
  source_id          UUID,
  action             TEXT NOT NULL,
  stockpile_location TEXT,
  material_type      TEXT,
  status             TEXT,
  sample_date        TEXT,
  expire_date        TEXT,
  sample_no          TEXT,
  sample_id          UUID,
  notes              TEXT,
  changed_by         TEXT NOT NULL DEFAULT '',
  changed_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_approved_source_history_lookup
  ON public.approved_source_history (stockpile_location, material_type, changed_at DESC);

CREATE OR REPLACE FUNCTION public.approved_sources_log_change()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE r public.approved_sources;
DECLARE who TEXT := COALESCE(NULLIF(public.st_profile_name(), ''), NULLIF(public.st_app_user_id(), ''), current_user);
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  INSERT INTO public.approved_source_history (source_id, action, stockpile_location, material_type, status,
    sample_date, expire_date, sample_no, sample_id, notes, changed_by)
  VALUES (r.id, lower(TG_OP), r.stockpile_location, r.material_type, r.status,
    r.sample_date, r.expire_date, r.sample_no, r.sample_id, r.notes, who);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_approved_sources_history ON public.approved_sources;
CREATE TRIGGER trg_approved_sources_history
  AFTER INSERT OR UPDATE OR DELETE ON public.approved_sources
  FOR EACH ROW EXECUTE FUNCTION public.approved_sources_log_change();

-- Baseline: one starting row per existing chart cell, so history is never empty.
INSERT INTO public.approved_source_history (source_id, action, stockpile_location, material_type, status,
  sample_date, expire_date, sample_no, sample_id, notes, changed_by, changed_at)
SELECT a.id, 'baseline', a.stockpile_location, a.material_type, a.status, a.sample_date, a.expire_date,
       a.sample_no, a.sample_id, a.notes, COALESCE(a.updated_by, ''), COALESCE(a.updated_at, NOW())
FROM public.approved_sources a
WHERE NOT EXISTS (SELECT 1 FROM public.approved_source_history h WHERE h.source_id = a.id);

ALTER TABLE public.approved_source_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.approved_source_history FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.approved_source_history FROM authenticated;
GRANT SELECT ON public.approved_source_history TO authenticated;
DROP POLICY IF EXISTS "approved_source_history staff read" ON public.approved_source_history;
CREATE POLICY "approved_source_history staff read" ON public.approved_source_history
  FOR SELECT TO authenticated USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier', 'ccrl')
  );

-- ── 4. SOS letter versions ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.sos_letter_versions (
  id          BIGSERIAL PRIMARY KEY,
  letter_id   UUID NOT NULL,
  contract    TEXT NOT NULL DEFAULT '',
  revision    INTEGER,
  letter_date DATE,
  letter_text TEXT NOT NULL DEFAULT '',
  letter_html TEXT NOT NULL DEFAULT '',
  saved_by    TEXT NOT NULL DEFAULT '',
  saved_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sos_letter_versions_letter ON public.sos_letter_versions (letter_id, saved_at DESC);

-- Keeps the text that was about to be replaced. The SOS page saves often, so only keep a version
-- when the revision number changed, or the previous text is at least 15 minutes old.
CREATE OR REPLACE FUNCTION public.sos_letters_keep_version()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF (OLD.letter_text IS DISTINCT FROM NEW.letter_text OR OLD.letter_html IS DISTINCT FROM NEW.letter_html)
     AND (OLD.revision IS DISTINCT FROM NEW.revision
          OR NOT EXISTS (SELECT 1 FROM public.sos_letter_versions v
                         WHERE v.letter_id = OLD.id AND v.saved_at > NOW() - INTERVAL '15 minutes'))
     AND (btrim(OLD.letter_text) <> '' OR btrim(OLD.letter_html) <> '') THEN
    INSERT INTO public.sos_letter_versions (letter_id, contract, revision, letter_date, letter_text, letter_html, saved_by, saved_at)
    VALUES (OLD.id, OLD.contract, OLD.revision, OLD.letter_date, OLD.letter_text, OLD.letter_html,
            COALESCE(NULLIF(OLD.updated_by, ''), OLD.saved_by, ''), COALESCE(OLD.updated_at, NOW()));
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_sos_letters_keep_version ON public.sos_letters;
CREATE TRIGGER trg_sos_letters_keep_version
  BEFORE UPDATE ON public.sos_letters
  FOR EACH ROW EXECUTE FUNCTION public.sos_letters_keep_version();

ALTER TABLE public.sos_letter_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sos_letter_versions FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.sos_letter_versions FROM authenticated;
GRANT SELECT ON public.sos_letter_versions TO authenticated;
DROP POLICY IF EXISTS "sos_letter_versions office read" ON public.sos_letter_versions;
CREATE POLICY "sos_letter_versions office read" ON public.sos_letter_versions
  FOR SELECT TO authenticated USING (public.st_current_role() IN ('admin', 'section_admin', 'lab'));

-- ── 5. Who may read and write ───────────────────────────────────────────
-- Approved Sources chart: staff only. A supplier or PM login must not see other plants' results or lab notes.
DROP POLICY IF EXISTS "approved_sources authenticated read" ON public.approved_sources;
DROP POLICY IF EXISTS "approved_sources staff read" ON public.approved_sources;
CREATE POLICY "approved_sources staff read" ON public.approved_sources
  FOR SELECT TO authenticated USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier', 'ccrl')
  );

-- SOS letters: staff read; only the office roles that run Source of Supply may write.
DROP POLICY IF EXISTS "sos_letters staff read" ON public.sos_letters;
DROP POLICY IF EXISTS "sos_letters staff insert" ON public.sos_letters;
DROP POLICY IF EXISTS "sos_letters staff update" ON public.sos_letters;
CREATE POLICY "sos_letters staff read" ON public.sos_letters
  FOR SELECT TO authenticated USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier', 'ccrl')
  );
DROP POLICY IF EXISTS "sos_letters office insert" ON public.sos_letters;
DROP POLICY IF EXISTS "sos_letters office update" ON public.sos_letters;
CREATE POLICY "sos_letters office insert" ON public.sos_letters
  FOR INSERT TO authenticated WITH CHECK (public.st_current_role() IN ('admin', 'section_admin', 'lab'));
CREATE POLICY "sos_letters office update" ON public.sos_letters
  FOR UPDATE TO authenticated
  USING (public.st_current_role() IN ('admin', 'section_admin', 'lab'))
  WITH CHECK (public.st_current_role() IN ('admin', 'section_admin', 'lab'));

-- Shared workspace table: the 'sos' row holds the draft letter, CC names and the signature image.
-- Office roles only. Every other key keeps its current staff access, except an assessor (ccrl) can no longer write.
DROP POLICY IF EXISTS "labtrak_shared staff all" ON public.labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared staff read" ON public.labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared staff insert" ON public.labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared staff update" ON public.labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared staff delete" ON public.labtrak_shared;
CREATE POLICY "labtrak_shared staff read" ON public.labtrak_shared
  FOR SELECT TO authenticated USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
    AND (id <> 'sos' OR public.st_current_role() IN ('admin', 'section_admin', 'lab'))
  );
CREATE POLICY "labtrak_shared staff insert" ON public.labtrak_shared
  FOR INSERT TO authenticated WITH CHECK (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier', 'ccrl')
    AND (id <> 'sos' OR public.st_current_role() IN ('admin', 'section_admin', 'lab'))
  );
CREATE POLICY "labtrak_shared staff update" ON public.labtrak_shared
  FOR UPDATE TO authenticated
  USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier', 'ccrl')
    AND (id <> 'sos' OR public.st_current_role() IN ('admin', 'section_admin', 'lab'))
  )
  WITH CHECK (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier', 'ccrl')
    AND (id <> 'sos' OR public.st_current_role() IN ('admin', 'section_admin', 'lab'))
  );
GRANT SELECT, INSERT, UPDATE ON public.labtrak_shared TO authenticated;
REVOKE DELETE ON public.labtrak_shared FROM authenticated;

-- ── 6. PM letter visibility: same contract key the SOS page uses ─────────
CREATE OR REPLACE FUNCTION public.contract_key(c TEXT)
RETURNS TEXT LANGUAGE SQL IMMUTABLE
AS $$ SELECT lower(regexp_replace(COALESCE(c, ''), '[\s\-]', '', 'g')) $$;
GRANT EXECUTE ON FUNCTION public.contract_key(TEXT) TO authenticated;

DROP POLICY IF EXISTS "sos_letters pm read" ON public.sos_letters;
CREATE POLICY "sos_letters pm read" ON public.sos_letters
  FOR SELECT TO authenticated USING (
    public.st_current_role() = 'pm'
    AND deleted_at IS NULL
    AND public.contract_key(contract) <> ''
    AND public.contract_key(contract) IN (
      SELECT public.contract_key(p.contract)
      FROM public.projects p
      WHERE p.deleted_at IS NULL
        AND p.contract IS NOT NULL
        AND public.project_visible_to_current_pm(p.project_manager)
    )
  );

NOTIFY pgrst, 'reload schema';
