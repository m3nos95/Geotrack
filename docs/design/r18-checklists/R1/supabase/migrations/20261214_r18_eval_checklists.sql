-- R-18 competency evaluation checklists. Run once in the Supabase SQL editor,
-- after 20261209_r18_methods.sql and 20261211_soil_aggregate_rls_hardening.sql.
-- Safe to run again. Existing rows are kept. Nothing existing is changed except one
-- new nullable column on r18_trainings (evaluation_id).
--
-- r18_checklist_templates  one row per method + version. Steps are short, in our own
--                          words; the AASHTO standard itself governs. A new edition is a
--                          cloned row with version + 1. Active/retired rows are frozen.
-- r18_evaluations          one checklist evaluation of one tech on one method. Holds a
--                          snapshot of the template it was done on. Signed = locked.
--                          A correction is a new revision row (revision_of), never an edit.
-- r18_evaluation_audit     written by trigger only. Who did what, when.
-- r18_inhouse_methods      small admin-edited list of methods the lab runs but is not accredited
--                          for (T 99, T 180, T 272). Always tagged in-house on screen and print.
--
-- Who can do what
--   read templates          any LabTrak staff role that can open R-18 (not core/supplier/pm)
--   write templates         admin, section_admin (same for the in-house method list)
--   create / fill / sign    evaluators: admin, section_admin, or a profile with
--                           can_approve_reports = true
--   read evaluations        evaluators and CCRL assessors: all. A tech: only their own
--                           (r18_users.labtrak_user_id = their LabTrak user id)
--   acknowledge             the tech, in their own login (or in person on the evaluator's
--                           iPad before signing)
-- Undo: see the ROLLBACK block at the bottom.

CREATE OR REPLACE FUNCTION public.r18cl_is_staff()
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(public.st_current_role() IN
    ('admin', 'section_admin', 'field', 'lab', 'concrete', 'hotmix', 'precast', 'chemlab', 'ccrl'), FALSE)
$$;

CREATE OR REPLACE FUNCTION public.r18cl_can_evaluate()
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(public.st_is_admin(), FALSE) OR EXISTS (
    SELECT 1 FROM public.st_user_profiles p
     WHERE p.auth_user_id = auth.uid() AND p.active = TRUE
       AND p.can_approve_reports = TRUE
       AND p.role NOT IN ('ccrl', 'supplier', 'pm', 'core'))
$$;

GRANT EXECUTE ON FUNCTION public.r18cl_is_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.r18cl_can_evaluate() TO authenticated;

-- ── templates ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.r18_checklist_templates (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id          TEXT NOT NULL,
  method_id       TEXT,
  method_code     TEXT NOT NULL,
  designation     TEXT NOT NULL,
  edition         TEXT NOT NULL DEFAULT '',
  version         INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  title           TEXT NOT NULL DEFAULT '',
  steps           JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(steps) = 'array'),
  interval_months INTEGER NOT NULL DEFAULT 24 CHECK (interval_months BETWEEN 1 AND 60),
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'retired')),
  supersedes_id   UUID REFERENCES public.r18_checklist_templates(id) ON DELETE SET NULL,
  notes           TEXT NOT NULL DEFAULT '',
  created_by      TEXT DEFAULT public.st_profile_name(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT r18_checklist_templates_active_needs_edition
    CHECK (status = 'draft' OR (btrim(edition) <> '' AND jsonb_array_length(steps) > 0))
);

CREATE UNIQUE INDEX IF NOT EXISTS r18_checklist_templates_version_uq
  ON public.r18_checklist_templates (lab_id, method_code, version);
CREATE UNIQUE INDEX IF NOT EXISTS r18_checklist_templates_one_active
  ON public.r18_checklist_templates (lab_id, method_code) WHERE status = 'active';

CREATE OR REPLACE FUNCTION public.r18cl_template_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' OR EXISTS (SELECT 1 FROM public.r18_evaluations e WHERE e.template_id = OLD.id) THEN
      RAISE EXCEPTION 'r18cl: only an unused draft template can be deleted. Retire it instead.';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'draft' THEN
    IF NEW.steps IS DISTINCT FROM OLD.steps OR NEW.edition IS DISTINCT FROM OLD.edition
       OR NEW.designation IS DISTINCT FROM OLD.designation OR NEW.method_code IS DISTINCT FROM OLD.method_code
       OR NEW.version IS DISTINCT FROM OLD.version OR NEW.lab_id IS DISTINCT FROM OLD.lab_id THEN
      RAISE EXCEPTION 'r18cl: this template is in use. Clone it to a new version to change it.';
    END IF;
    IF OLD.status = 'retired' AND NEW.status = 'draft' THEN
      RAISE EXCEPTION 'r18cl: a retired template cannot go back to draft.';
    END IF;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END $$;

-- ── in-house methods ──────────────────────────────────────────────────────────
-- Checklists exist for methods on DelDOT's AASHTO scope of accreditation (a constant in the app,
-- js/r18-scope.js) plus this small admin-edited list of in-house methods the lab runs but is NOT
-- accredited for (for example T 99, T 180, T 272). They are always tagged as in-house.
CREATE TABLE IF NOT EXISTS public.r18_inhouse_methods (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id      TEXT NOT NULL,
  method_code TEXT NOT NULL CHECK (btrim(method_code) <> ''),
  designation TEXT NOT NULL CHECK (btrim(designation) <> ''),
  title       TEXT NOT NULL DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_by  TEXT DEFAULT public.st_profile_name(),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS r18_inhouse_methods_uq ON public.r18_inhouse_methods (lab_id, method_code);

-- ── catalog sync log ─────────────────────────────────────────────────────────
-- "Sync scope into Accredited methods" (admin only) writes one row per run. It only
-- inserts; nothing here is edited or deleted by the app.
CREATE TABLE IF NOT EXISTS public.r18_catalog_sync_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id      TEXT NOT NULL,
  actor_name  TEXT DEFAULT public.st_profile_name(),
  actor_auth_id UUID DEFAULT auth.uid(),
  at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  detail      JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS r18_catalog_sync_log_lab_idx ON public.r18_catalog_sync_log (lab_id, at DESC);

-- ── evaluations ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.r18_evaluations (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id                TEXT NOT NULL,
  r18_user_id           TEXT NOT NULL,
  tech_name             TEXT NOT NULL,
  tech_labtrak_user_id  TEXT,
  method_id             TEXT,
  method_code           TEXT NOT NULL,
  template_id           UUID NOT NULL REFERENCES public.r18_checklist_templates(id) ON DELETE RESTRICT,
  template_version      INTEGER NOT NULL,
  template_snapshot     JSONB NOT NULL,
  kind                  TEXT NOT NULL DEFAULT 'evaluation' CHECK (kind IN ('evaluation', 'training')),
  eval_date             DATE NOT NULL DEFAULT CURRENT_DATE,
  location              TEXT NOT NULL DEFAULT '',
  evaluator_name        TEXT NOT NULL DEFAULT '',
  evaluator_app_user_id TEXT,
  steps                 JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(steps) = 'array'),
  overall               TEXT NOT NULL DEFAULT '' CHECK (overall IN ('', 'pass', 'fail')),
  comments              TEXT NOT NULL DEFAULT '',
  photos                JSONB NOT NULL DEFAULT '[]'::jsonb,
  evaluator_signature   JSONB,
  tech_ack              JSONB,
  next_due              DATE,
  status                TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'signed', 'superseded')),
  revision              INTEGER NOT NULL DEFAULT 1,
  revision_of           UUID REFERENCES public.r18_evaluations(id) ON DELETE RESTRICT,
  revision_reason       TEXT NOT NULL DEFAULT '',
  superseded_by         UUID,
  training_id           TEXT,
  content_hash          TEXT,
  signed_at             TIMESTAMPTZ,
  created_by            TEXT DEFAULT public.st_profile_name(),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS r18_evaluations_user_idx ON public.r18_evaluations (r18_user_id, method_code);
CREATE INDEX IF NOT EXISTS r18_evaluations_lab_idx ON public.r18_evaluations (lab_id, eval_date DESC);
CREATE INDEX IF NOT EXISTS r18_evaluations_tech_login_idx ON public.r18_evaluations (tech_labtrak_user_id);
CREATE INDEX IF NOT EXISTS r18_evaluations_due_idx ON public.r18_evaluations (next_due) WHERE status = 'signed';
CREATE UNIQUE INDEX IF NOT EXISTS r18_evaluations_one_open_revision
  ON public.r18_evaluations (revision_of) WHERE status = 'draft' AND revision_of IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.r18_evaluation_audit (
  id             BIGSERIAL PRIMARY KEY,
  evaluation_id  UUID NOT NULL,
  action         TEXT NOT NULL,
  actor_name     TEXT,
  actor_auth_id  UUID,
  at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  detail         JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS r18_evaluation_audit_eval_idx ON public.r18_evaluation_audit (evaluation_id, at);

-- Link from the existing training/evaluation row (status matrix, roster, report certs).
ALTER TABLE IF EXISTS public.r18_trainings ADD COLUMN IF NOT EXISTS evaluation_id TEXT;

-- Content that a signature covers. Same input → same hash; printed on the record.
CREATE OR REPLACE FUNCTION public.r18cl_content_hash(e public.r18_evaluations)
RETURNS TEXT LANGUAGE SQL IMMUTABLE
AS $$
  SELECT encode(sha256(convert_to(jsonb_build_object(
    'id', e.id, 'tech', e.tech_name, 'r18_user_id', e.r18_user_id, 'method', e.method_code,
    'template', e.template_snapshot, 'version', e.template_version, 'kind', e.kind,
    'date', e.eval_date, 'location', e.location, 'evaluator', e.evaluator_name,
    'steps', e.steps, 'overall', e.overall, 'comments', e.comments, 'next_due', e.next_due,
    'photos', jsonb_array_length(e.photos), 'revision', e.revision, 'revision_of', e.revision_of,
    'signature', e.evaluator_signature->>'name')::text, 'UTF8')), 'hex')
$$;

CREATE OR REPLACE FUNCTION public.r18cl_eval_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public
AS $$
DECLARE
  via_rpc BOOLEAN := COALESCE(current_setting('r18cl.rpc', TRUE), '') = 'on';
  frozen  TEXT[] := ARRAY['tech_ack', 'status', 'superseded_by', 'training_id', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'r18cl: a signed evaluation cannot be deleted. Start a revision instead.';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT via_rpc AND (NEW.status <> 'draft' OR NEW.signed_at IS NOT NULL OR NEW.content_hash IS NOT NULL
        OR NEW.revision <> 1 OR NEW.revision_of IS NOT NULL OR NEW.superseded_by IS NOT NULL) THEN
      RAISE EXCEPTION 'r18cl: new evaluations start as a draft. Sign and revise go through r18_eval_sign / r18_eval_revise.';
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE
  IF OLD.status = 'draft' THEN
    IF NOT via_rpc AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.signed_at IS DISTINCT FROM OLD.signed_at
        OR NEW.content_hash IS DISTINCT FROM OLD.content_hash OR NEW.revision IS DISTINCT FROM OLD.revision
        OR NEW.revision_of IS DISTINCT FROM OLD.revision_of OR NEW.superseded_by IS DISTINCT FROM OLD.superseded_by
        OR NEW.template_snapshot IS DISTINCT FROM OLD.template_snapshot OR NEW.template_id IS DISTINCT FROM OLD.template_id
        OR NEW.template_version IS DISTINCT FROM OLD.template_version) THEN
      RAISE EXCEPTION 'r18cl: sign with r18_eval_sign. Template and revision fields are fixed on a draft.';
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
  END IF;
  -- signed or superseded: locked
  IF NOT via_rpc THEN
    RAISE EXCEPTION 'r18cl: this evaluation is signed and locked. Start a revision to correct it.';
  END IF;
  IF (to_jsonb(NEW) - frozen) IS DISTINCT FROM (to_jsonb(OLD) - frozen) THEN
    RAISE EXCEPTION 'r18cl: a signed evaluation only takes the tech acknowledgement, the training link, or supersede.';
  END IF;
  IF OLD.tech_ack IS NOT NULL AND NEW.tech_ack IS DISTINCT FROM OLD.tech_ack THEN
    RAISE EXCEPTION 'r18cl: already acknowledged.';
  END IF;
  IF OLD.training_id IS NOT NULL AND NEW.training_id IS DISTINCT FROM OLD.training_id THEN
    RAISE EXCEPTION 'r18cl: training link already set.';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status = 'signed' AND NEW.status = 'superseded') THEN
    RAISE EXCEPTION 'r18cl: a signed evaluation can only become superseded.';
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.r18cl_eval_audit()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  act TEXT;
  rid UUID := COALESCE(NEW.id, OLD.id);
  det JSONB := '{}'::jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    act := CASE WHEN NEW.revision_of IS NOT NULL THEN 'revise' ELSE 'create' END;
    det := jsonb_build_object('revision', NEW.revision, 'revision_of', NEW.revision_of, 'reason', NEW.revision_reason);
  ELSIF TG_OP = 'DELETE' THEN
    act := 'delete_draft';
  ELSIF OLD.status = 'draft' AND NEW.status = 'signed' THEN
    act := 'sign'; det := jsonb_build_object('overall', NEW.overall, 'hash', NEW.content_hash);
  ELSIF OLD.status = 'signed' AND NEW.status = 'superseded' THEN
    act := 'supersede'; det := jsonb_build_object('superseded_by', NEW.superseded_by);
  ELSIF OLD.tech_ack IS NULL AND NEW.tech_ack IS NOT NULL THEN
    act := 'acknowledge'; det := jsonb_build_object('how', NEW.tech_ack->>'how');
  ELSIF OLD.training_id IS NULL AND NEW.training_id IS NOT NULL THEN
    act := 'link_training'; det := jsonb_build_object('training_id', NEW.training_id);
  ELSE
    act := 'edit_draft';
    det := jsonb_build_object('steps_marked', (SELECT count(*) FROM jsonb_array_elements(NEW.steps) s WHERE COALESCE(s->>'result', '') <> ''));
  END IF;
  INSERT INTO public.r18_evaluation_audit (evaluation_id, action, actor_name, actor_auth_id, detail)
  VALUES (rid, act, public.st_profile_name(), auth.uid(), det);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_r18cl_template_guard ON public.r18_checklist_templates;
CREATE TRIGGER trg_r18cl_template_guard BEFORE UPDATE OR DELETE ON public.r18_checklist_templates
  FOR EACH ROW EXECUTE FUNCTION public.r18cl_template_guard();
DROP TRIGGER IF EXISTS trg_r18cl_eval_guard ON public.r18_evaluations;
CREATE TRIGGER trg_r18cl_eval_guard BEFORE INSERT OR UPDATE OR DELETE ON public.r18_evaluations
  FOR EACH ROW EXECUTE FUNCTION public.r18cl_eval_guard();
DROP TRIGGER IF EXISTS trg_r18cl_eval_audit ON public.r18_evaluations;
CREATE TRIGGER trg_r18cl_eval_audit AFTER INSERT OR UPDATE OR DELETE ON public.r18_evaluations
  FOR EACH ROW EXECUTE FUNCTION public.r18cl_eval_audit();

-- ── RPCs: the only way to sign, acknowledge, revise, or link ──────────────────
CREATE OR REPLACE FUNCTION public.r18_eval_sign(p_id UUID, p_signature JSONB)
RETURNS public.r18_evaluations LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  e public.r18_evaluations;
  bad INTEGER;
  fails INTEGER;
  months INTEGER;
BEGIN
  IF NOT public.r18cl_can_evaluate() THEN RAISE EXCEPTION 'r18cl: only an evaluator can sign.'; END IF;
  SELECT * INTO e FROM public.r18_evaluations WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'r18cl: evaluation not found.'; END IF;
  IF e.status <> 'draft' THEN RAISE EXCEPTION 'r18cl: already signed.'; END IF;
  IF btrim(COALESCE(p_signature->>'name', '')) = '' THEN RAISE EXCEPTION 'r18cl: type your name to sign.'; END IF;
  IF btrim(e.evaluator_name) = '' THEN RAISE EXCEPTION 'r18cl: evaluator name is blank.'; END IF;
  IF jsonb_array_length(e.steps) <> jsonb_array_length(COALESCE(e.template_snapshot->'steps', '[]'::jsonb)) THEN
    RAISE EXCEPTION 'r18cl: every checklist step needs a mark.';
  END IF;
  SELECT count(*) FILTER (WHERE COALESCE(s->>'result', '') NOT IN ('pass', 'fail', 'na')),
         count(*) FILTER (WHERE s->>'result' = 'fail')
    INTO bad, fails FROM jsonb_array_elements(e.steps) s;
  IF bad > 0 THEN RAISE EXCEPTION 'r18cl: % step(s) still need pass, fail, or N/A.', bad; END IF;
  IF e.overall NOT IN ('pass', 'fail') THEN RAISE EXCEPTION 'r18cl: pick an overall result.'; END IF;
  IF fails > 0 AND e.overall = 'pass' THEN RAISE EXCEPTION 'r18cl: a failed step means the overall result is fail.'; END IF;
  months := COALESCE(NULLIF(e.template_snapshot->>'interval_months', '')::INTEGER, 24);
  e.status := 'signed';
  e.signed_at := NOW();
  e.next_due := CASE WHEN e.overall = 'pass'
    THEN COALESCE(e.next_due, (e.eval_date + make_interval(months => months))::date) ELSE NULL END;
  e.evaluator_signature := p_signature || jsonb_build_object('signed_at', NOW(), 'auth_id', auth.uid());
  e.content_hash := public.r18cl_content_hash(e);
  PERFORM set_config('r18cl.rpc', 'on', TRUE);
  UPDATE public.r18_evaluations SET status = e.status, signed_at = e.signed_at, next_due = e.next_due,
    evaluator_signature = e.evaluator_signature, content_hash = e.content_hash
  WHERE id = p_id RETURNING * INTO e;
  IF e.revision_of IS NOT NULL THEN
    UPDATE public.r18_evaluations SET status = 'superseded', superseded_by = e.id
     WHERE id = e.revision_of AND status = 'signed';
  END IF;
  PERFORM set_config('r18cl.rpc', '', TRUE);
  RETURN e;
END $$;

CREATE OR REPLACE FUNCTION public.r18_eval_acknowledge(p_id UUID, p_ack JSONB)
RETURNS public.r18_evaluations LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE e public.r18_evaluations;
BEGIN
  SELECT * INTO e FROM public.r18_evaluations WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'r18cl: evaluation not found.'; END IF;
  IF e.tech_labtrak_user_id IS NULL OR e.tech_labtrak_user_id IS DISTINCT FROM public.st_app_user_id() THEN
    RAISE EXCEPTION 'r18cl: only the evaluated tech can acknowledge in their own login.';
  END IF;
  IF e.status <> 'signed' THEN RAISE EXCEPTION 'r18cl: acknowledge after the evaluator signs.'; END IF;
  IF e.tech_ack IS NOT NULL THEN RAISE EXCEPTION 'r18cl: already acknowledged.'; END IF;
  IF btrim(COALESCE(p_ack->>'name', '')) = '' THEN RAISE EXCEPTION 'r18cl: type your name to acknowledge.'; END IF;
  PERFORM set_config('r18cl.rpc', 'on', TRUE);
  UPDATE public.r18_evaluations
     SET tech_ack = p_ack || jsonb_build_object('how', 'own_login', 'acked_at', NOW(), 'auth_id', auth.uid())
   WHERE id = p_id RETURNING * INTO e;
  PERFORM set_config('r18cl.rpc', '', TRUE);
  RETURN e;
END $$;

CREATE OR REPLACE FUNCTION public.r18_eval_revise(p_id UUID, p_reason TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  e public.r18_evaluations;
  new_id UUID := gen_random_uuid();
BEGIN
  IF NOT public.r18cl_can_evaluate() THEN RAISE EXCEPTION 'r18cl: only an evaluator can start a revision.'; END IF;
  IF btrim(COALESCE(p_reason, '')) = '' THEN RAISE EXCEPTION 'r18cl: say why this record is being corrected.'; END IF;
  SELECT * INTO e FROM public.r18_evaluations WHERE id = p_id;
  IF NOT FOUND OR e.status <> 'signed' THEN RAISE EXCEPTION 'r18cl: only the current signed record can be revised.'; END IF;
  PERFORM set_config('r18cl.rpc', 'on', TRUE);
  INSERT INTO public.r18_evaluations (id, lab_id, r18_user_id, tech_name, tech_labtrak_user_id, method_id, method_code,
    template_id, template_version, template_snapshot, kind, eval_date, location, evaluator_name, evaluator_app_user_id,
    steps, overall, comments, photos, next_due, status, revision, revision_of, revision_reason)
  VALUES (new_id, e.lab_id, e.r18_user_id, e.tech_name, e.tech_labtrak_user_id, e.method_id, e.method_code,
    e.template_id, e.template_version, e.template_snapshot, e.kind, e.eval_date, e.location, e.evaluator_name, e.evaluator_app_user_id,
    e.steps, e.overall, e.comments, e.photos, e.next_due, 'draft', e.revision + 1, e.id, btrim(p_reason));
  PERFORM set_config('r18cl.rpc', '', TRUE);
  RETURN new_id;
END $$;

CREATE OR REPLACE FUNCTION public.r18_eval_link_training(p_id UUID, p_training_id TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.r18cl_can_evaluate() THEN RAISE EXCEPTION 'r18cl: only an evaluator can link the training row.'; END IF;
  PERFORM set_config('r18cl.rpc', 'on', TRUE);
  UPDATE public.r18_evaluations SET training_id = p_training_id
   WHERE id = p_id AND status IN ('signed', 'superseded') AND training_id IS NULL;
  PERFORM set_config('r18cl.rpc', '', TRUE);
END $$;

REVOKE ALL ON FUNCTION public.r18_eval_sign(UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.r18_eval_acknowledge(UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.r18_eval_revise(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.r18_eval_link_training(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.r18_eval_sign(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.r18_eval_acknowledge(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.r18_eval_revise(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.r18_eval_link_training(UUID, TEXT) TO authenticated;

-- ── row level security ───────────────────────────────────────────────────────
ALTER TABLE public.r18_checklist_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.r18_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.r18_evaluation_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.r18_inhouse_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.r18_catalog_sync_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "r18cl templates read" ON public.r18_checklist_templates;
DROP POLICY IF EXISTS "r18cl templates admin write" ON public.r18_checklist_templates;
CREATE POLICY "r18cl templates read" ON public.r18_checklist_templates
  FOR SELECT TO authenticated USING (public.r18cl_is_staff());
CREATE POLICY "r18cl templates admin write" ON public.r18_checklist_templates
  FOR ALL TO authenticated USING (public.st_is_admin()) WITH CHECK (public.st_is_admin());

DROP POLICY IF EXISTS "r18cl inhouse read" ON public.r18_inhouse_methods;
DROP POLICY IF EXISTS "r18cl inhouse admin write" ON public.r18_inhouse_methods;
CREATE POLICY "r18cl inhouse read" ON public.r18_inhouse_methods
  FOR SELECT TO authenticated USING (public.r18cl_is_staff());
CREATE POLICY "r18cl inhouse admin write" ON public.r18_inhouse_methods
  FOR ALL TO authenticated USING (public.st_is_admin()) WITH CHECK (public.st_is_admin());

DROP POLICY IF EXISTS "r18cl sync log read" ON public.r18_catalog_sync_log;
DROP POLICY IF EXISTS "r18cl sync log admin insert" ON public.r18_catalog_sync_log;
CREATE POLICY "r18cl sync log read" ON public.r18_catalog_sync_log
  FOR SELECT TO authenticated USING (public.st_is_admin());
CREATE POLICY "r18cl sync log admin insert" ON public.r18_catalog_sync_log
  FOR INSERT TO authenticated WITH CHECK (public.st_is_admin());

DROP POLICY IF EXISTS "r18cl evaluations read" ON public.r18_evaluations;
DROP POLICY IF EXISTS "r18cl evaluations insert" ON public.r18_evaluations;
DROP POLICY IF EXISTS "r18cl evaluations update" ON public.r18_evaluations;
DROP POLICY IF EXISTS "r18cl evaluations delete" ON public.r18_evaluations;
CREATE POLICY "r18cl evaluations read" ON public.r18_evaluations
  FOR SELECT TO authenticated USING (
    public.r18cl_can_evaluate()
    OR public.st_current_role() = 'ccrl'
    OR (public.r18cl_is_staff() AND tech_labtrak_user_id IS NOT NULL AND tech_labtrak_user_id = public.st_app_user_id()));
CREATE POLICY "r18cl evaluations insert" ON public.r18_evaluations
  FOR INSERT TO authenticated WITH CHECK (public.r18cl_can_evaluate());
CREATE POLICY "r18cl evaluations update" ON public.r18_evaluations
  FOR UPDATE TO authenticated USING (public.r18cl_can_evaluate()) WITH CHECK (public.r18cl_can_evaluate());
CREATE POLICY "r18cl evaluations delete" ON public.r18_evaluations
  FOR DELETE TO authenticated USING (public.r18cl_can_evaluate());

DROP POLICY IF EXISTS "r18cl audit read" ON public.r18_evaluation_audit;
CREATE POLICY "r18cl audit read" ON public.r18_evaluation_audit
  FOR SELECT TO authenticated USING (public.r18cl_can_evaluate() OR public.st_current_role() = 'ccrl');

REVOKE ALL ON TABLE public.r18_checklist_templates, public.r18_evaluations, public.r18_evaluation_audit FROM anon;
REVOKE ALL ON TABLE public.r18_inhouse_methods FROM anon;
REVOKE ALL ON TABLE public.r18_catalog_sync_log FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE ON public.r18_catalog_sync_log FROM authenticated;
GRANT SELECT, INSERT ON public.r18_catalog_sync_log TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.r18_checklist_templates, public.r18_evaluations, public.r18_inhouse_methods TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.r18_evaluation_audit FROM authenticated;
GRANT SELECT ON public.r18_evaluation_audit TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ROLLBACK (only if nothing has been signed yet; signed records are audit evidence):
-- DROP TABLE public.r18_catalog_sync_log; DROP TABLE public.r18_inhouse_methods; DROP TABLE public.r18_evaluation_audit; DROP TABLE public.r18_evaluations; DROP TABLE public.r18_checklist_templates;
-- DROP FUNCTION public.r18_eval_sign(UUID, JSONB), public.r18_eval_acknowledge(UUID, JSONB),
--   public.r18_eval_revise(UUID, TEXT), public.r18_eval_link_training(UUID, TEXT), public.r18cl_content_hash(public.r18_evaluations),
--   public.r18cl_eval_guard(), public.r18cl_eval_audit(), public.r18cl_template_guard(), public.r18cl_can_evaluate(), public.r18cl_is_staff();
-- ALTER TABLE public.r18_trainings DROP COLUMN evaluation_id;
