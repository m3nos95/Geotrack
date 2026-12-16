-- Concrete e-ticketing. Safe to rerun in the SQL editor.
-- Limits live in concrete_ticket_rules (not constants). Supabase is the record.

CREATE OR REPLACE FUNCTION public.st_current_role()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT role FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.st_app_user_id()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT app_user_id FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1
$$;

GRANT EXECUTE ON FUNCTION public.st_current_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.st_app_user_id() TO authenticated;
REVOKE ALL ON FUNCTION public.st_current_role() FROM anon;
REVOKE ALL ON FUNCTION public.st_app_user_id() FROM anon;

CREATE OR REPLACE FUNCTION public.concrete_ticket_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();
  NEW.version := COALESCE(OLD.version, 1) + 1;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.concrete_ticket_events_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'concrete_ticket_events is append-only';
END;
$$;

CREATE OR REPLACE FUNCTION public.concrete_ticket_set_unlink()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.set_id IS NOT NULL AND NEW.set_id IS NULL THEN
    INSERT INTO public.concrete_ticket_events (
      ticket_id, event_type, from_status, to_status, detail
    ) VALUES (
      NEW.id, 'set_unlinked', NEW.status, NEW.status,
      jsonb_build_object('set_id', OLD.set_id)
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS public.concrete_ticket_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type TEXT NOT NULL,
  scope_key TEXT NOT NULL DEFAULT '',
  max_batch_to_discharge_min INT,
  time_basis TEXT NOT NULL DEFAULT 'discharge_end',
  max_revolutions INT,
  water_allow_mode TEXT NOT NULL DEFAULT 'ticket_withheld',
  water_allow_gal_per_cy NUMERIC,
  water_allow_gal_total NUMERIC,
  batch_weight_tol_pct NUMERIC,
  slump_min_in NUMERIC,
  slump_max_in NUMERIC,
  air_min_pct NUMERIC,
  air_max_pct NUMERIC,
  conc_temp_min_f NUMERIC,
  conc_temp_max_f NUMERIC,
  max_load_cy NUMERIC,
  unapproved_mix_action TEXT NOT NULL DEFAULT 'block',
  require_note_on_fail_flags BOOLEAN NOT NULL DEFAULT true,
  reject_reasons JSONB NOT NULL DEFAULT '["over_time","over_water","off_mix","slump","air","temperature","wrong_project","other"]'::jsonb,
  default_timezone TEXT NOT NULL DEFAULT 'America/New_York',
  created_by TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (scope_type, scope_key)
);

ALTER TABLE public.concrete_ticket_rules DROP CONSTRAINT IF EXISTS concrete_ticket_rules_scope_check;
ALTER TABLE public.concrete_ticket_rules
  ADD CONSTRAINT concrete_ticket_rules_scope_check
  CHECK (scope_type IN ('global', 'contract', 'supplier', 'mix'));

ALTER TABLE public.concrete_ticket_rules DROP CONSTRAINT IF EXISTS concrete_ticket_rules_time_basis_check;
ALTER TABLE public.concrete_ticket_rules
  ADD CONSTRAINT concrete_ticket_rules_time_basis_check
  CHECK (time_basis IN ('discharge_end', 'discharge_start'));

ALTER TABLE public.concrete_ticket_rules DROP CONSTRAINT IF EXISTS concrete_ticket_rules_water_mode_check;
ALTER TABLE public.concrete_ticket_rules
  ADD CONSTRAINT concrete_ticket_rules_water_mode_check
  CHECK (water_allow_mode IN ('ticket_withheld', 'gal_per_cy', 'gal_total'));

ALTER TABLE public.concrete_ticket_rules DROP CONSTRAINT IF EXISTS concrete_ticket_rules_unapproved_check;
ALTER TABLE public.concrete_ticket_rules
  ADD CONSTRAINT concrete_ticket_rules_unapproved_check
  CHECK (unapproved_mix_action IN ('block', 'flag'));

INSERT INTO public.concrete_ticket_rules (
  scope_type, scope_key, max_batch_to_discharge_min, time_basis,
  water_allow_mode, batch_weight_tol_pct, unapproved_mix_action,
  require_note_on_fail_flags, reject_reasons, default_timezone
) VALUES (
  'global', '', 90, 'discharge_end',
  'ticket_withheld', 2, 'block',
  true,
  '["over_time","over_water","off_mix","slump","air","temperature","wrong_project","other"]'::jsonb,
  'America/New_York'
) ON CONFLICT (scope_type, scope_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.concrete_pours (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract TEXT NOT NULL DEFAULT '',
  fa_project TEXT NOT NULL DEFAULT '',
  pour_location TEXT NOT NULL,
  structure TEXT NOT NULL DEFAULT '',
  pour_date DATE,
  pay_item_code TEXT NOT NULL DEFAULT '',
  pay_item_desc TEXT NOT NULL DEFAULT '',
  planned_qty_cy NUMERIC,
  status TEXT NOT NULL DEFAULT 'open',
  created_by TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.concrete_pours DROP CONSTRAINT IF EXISTS concrete_pours_status_check;
ALTER TABLE public.concrete_pours
  ADD CONSTRAINT concrete_pours_status_check
  CHECK (status IN ('open', 'closed'));

CREATE INDEX IF NOT EXISTS concrete_pours_contract_date_idx
  ON public.concrete_pours (contract, pour_date);

ALTER TABLE public.mix_designs ADD COLUMN IF NOT EXISTS batch_targets JSONB;

CREATE TABLE IF NOT EXISTS public.concrete_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  qr_token TEXT NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  version INT NOT NULL DEFAULT 1,
  owner_id TEXT NOT NULL DEFAULT '',
  supplier_name TEXT NOT NULL DEFAULT '',
  plant TEXT NOT NULL DEFAULT '',
  ticket_no TEXT NOT NULL,
  ticket_date DATE,
  batch_at TIMESTAMPTZ,
  truck_no TEXT NOT NULL DEFAULT '',
  driver_name TEXT NOT NULL DEFAULT '',
  load_no INT,
  quantity_cy NUMERIC(8, 2) NOT NULL,
  job_text TEXT NOT NULL DEFAULT '',
  delivery_location_text TEXT NOT NULL DEFAULT '',
  mix_name_raw TEXT NOT NULL DEFAULT '',
  concrete_class_raw TEXT NOT NULL DEFAULT '',
  slump_ordered_in NUMERIC,
  revolutions INT,
  mix_design_id TEXT,
  mix_snapshot JSONB,
  batch_weights JSONB,
  water_batched_gal NUMERIC,
  water_withheld_gal NUMERIC,
  source TEXT NOT NULL DEFAULT 'manual',
  source_file_path TEXT NOT NULL DEFAULT '',
  source_file_sha256 TEXT NOT NULL DEFAULT '',
  read_raw JSONB,
  supplier_verified BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'draft',
  flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  rules_snapshot JSONB,
  contract TEXT NOT NULL DEFAULT '',
  fa_project TEXT NOT NULL DEFAULT '',
  pour_id UUID,
  arrival_at TIMESTAMPTZ,
  discharge_start_at TIMESTAMPTZ,
  discharge_end_at TIMESTAMPTZ,
  water_added_gal NUMERIC,
  slump_in NUMERIC,
  air_pct NUMERIC,
  conc_temp_f NUMERIC,
  amb_temp_f NUMERIC,
  unit_weight_pcf NUMERIC,
  gps_coordinates TEXT NOT NULL DEFAULT '',
  received_by TEXT NOT NULL DEFAULT '',
  received_at TIMESTAMPTZ,
  decision_reason_code TEXT NOT NULL DEFAULT '',
  decision_note TEXT NOT NULL DEFAULT '',
  decided_by TEXT NOT NULL DEFAULT '',
  decided_at TIMESTAMPTZ,
  accepted_qty_cy NUMERIC,
  internal_note TEXT NOT NULL DEFAULT '',
  set_id TEXT,
  created_by TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  client_created_at TIMESTAMPTZ
);

ALTER TABLE public.concrete_tickets DROP CONSTRAINT IF EXISTS concrete_tickets_qty_check;
ALTER TABLE public.concrete_tickets
  ADD CONSTRAINT concrete_tickets_qty_check
  CHECK (quantity_cy > 0);

ALTER TABLE public.concrete_tickets DROP CONSTRAINT IF EXISTS concrete_tickets_source_check;
ALTER TABLE public.concrete_tickets
  ADD CONSTRAINT concrete_tickets_source_check
  CHECK (source IN ('ai_upload', 'csv', 'manual', 'field_photo', 'api'));

ALTER TABLE public.concrete_tickets DROP CONSTRAINT IF EXISTS concrete_tickets_status_check;
ALTER TABLE public.concrete_tickets
  ADD CONSTRAINT concrete_tickets_status_check
  CHECK (status IN ('draft', 'blocked', 'issued', 'received', 'accepted', 'rejected', 'void'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'concrete_tickets_mix_fk'
  ) THEN
    ALTER TABLE public.concrete_tickets
      ADD CONSTRAINT concrete_tickets_mix_fk
      FOREIGN KEY (mix_design_id) REFERENCES public.mix_designs(id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'concrete_tickets_pour_fk'
  ) THEN
    ALTER TABLE public.concrete_tickets
      ADD CONSTRAINT concrete_tickets_pour_fk
      FOREIGN KEY (pour_id) REFERENCES public.concrete_pours(id);
  END IF;
  IF to_regclass('public.concrete_sets') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint WHERE conname = 'concrete_tickets_set_fk'
     ) THEN
    ALTER TABLE public.concrete_tickets
      ADD CONSTRAINT concrete_tickets_set_fk
      FOREIGN KEY (set_id) REFERENCES public.concrete_sets(id)
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DROP INDEX IF EXISTS public.concrete_tickets_owner_plant_no_date_idx;
CREATE UNIQUE INDEX IF NOT EXISTS concrete_tickets_owner_plant_no_date_idx
  ON public.concrete_tickets (
    owner_id,
    (COALESCE(plant, '')),
    ticket_no,
    (COALESCE(ticket_date, DATE '1900-01-01'))
  )
  WHERE status <> 'void';

CREATE INDEX IF NOT EXISTS concrete_tickets_status_idx ON public.concrete_tickets (status);
CREATE INDEX IF NOT EXISTS concrete_tickets_contract_idx ON public.concrete_tickets (contract);
CREATE INDEX IF NOT EXISTS concrete_tickets_pour_idx ON public.concrete_tickets (pour_id);
CREATE INDEX IF NOT EXISTS concrete_tickets_set_idx ON public.concrete_tickets (set_id);
CREATE INDEX IF NOT EXISTS concrete_tickets_mix_idx ON public.concrete_tickets (mix_design_id);
CREATE INDEX IF NOT EXISTS concrete_tickets_batch_at_idx ON public.concrete_tickets (batch_at DESC);

DROP TRIGGER IF EXISTS concrete_tickets_touch ON public.concrete_tickets;
CREATE TRIGGER concrete_tickets_touch
  BEFORE UPDATE ON public.concrete_tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.concrete_ticket_touch();

DROP TRIGGER IF EXISTS concrete_tickets_set_unlink ON public.concrete_tickets;
CREATE TRIGGER concrete_tickets_set_unlink
  AFTER UPDATE OF set_id ON public.concrete_tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.concrete_ticket_set_unlink();

CREATE TABLE IF NOT EXISTS public.concrete_ticket_events (
  id BIGSERIAL PRIMARY KEY,
  ticket_id UUID NOT NULL REFERENCES public.concrete_tickets(id),
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  device_at TIMESTAMPTZ,
  actor_id TEXT,
  actor_role TEXT,
  event_type TEXT NOT NULL DEFAULT '',
  from_status TEXT,
  to_status TEXT,
  detail JSONB,
  client_op_id TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS concrete_ticket_events_ticket_op_idx
  ON public.concrete_ticket_events (ticket_id, client_op_id)
  WHERE client_op_id IS NOT NULL;

DROP TRIGGER IF EXISTS concrete_ticket_events_no_update ON public.concrete_ticket_events;
CREATE TRIGGER concrete_ticket_events_no_update
  BEFORE UPDATE OR DELETE ON public.concrete_ticket_events
  FOR EACH ROW
  EXECUTE FUNCTION public.concrete_ticket_events_immutable();

ALTER TABLE public.concrete_ticket_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.concrete_pours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.concrete_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.concrete_ticket_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.concrete_ticket_rules FROM anon;
REVOKE ALL ON public.concrete_pours FROM anon;
REVOKE ALL ON public.concrete_tickets FROM anon;
REVOKE ALL ON public.concrete_ticket_events FROM anon;
REVOKE ALL ON public.concrete_ticket_rules FROM PUBLIC;
REVOKE ALL ON public.concrete_pours FROM PUBLIC;
REVOKE ALL ON public.concrete_tickets FROM PUBLIC;
REVOKE ALL ON public.concrete_ticket_events FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE ON public.concrete_ticket_rules TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.concrete_pours TO authenticated;
GRANT SELECT ON public.concrete_tickets TO authenticated;
GRANT SELECT ON public.concrete_ticket_events TO authenticated;

DROP POLICY IF EXISTS concrete_ticket_rules_staff_select ON public.concrete_ticket_rules;
CREATE POLICY concrete_ticket_rules_staff_select ON public.concrete_ticket_rules
  FOR SELECT TO authenticated
  USING (public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));

DROP POLICY IF EXISTS concrete_ticket_rules_admin_insert ON public.concrete_ticket_rules;
CREATE POLICY concrete_ticket_rules_admin_insert ON public.concrete_ticket_rules
  FOR INSERT TO authenticated
  WITH CHECK (public.st_current_role() IN ('admin', 'section_admin'));

DROP POLICY IF EXISTS concrete_ticket_rules_admin_update ON public.concrete_ticket_rules;
CREATE POLICY concrete_ticket_rules_admin_update ON public.concrete_ticket_rules
  FOR UPDATE TO authenticated
  USING (public.st_current_role() IN ('admin', 'section_admin'))
  WITH CHECK (public.st_current_role() IN ('admin', 'section_admin'));

DROP POLICY IF EXISTS concrete_pours_staff_select ON public.concrete_pours;
CREATE POLICY concrete_pours_staff_select ON public.concrete_pours
  FOR SELECT TO authenticated
  USING (public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));

DROP POLICY IF EXISTS concrete_pours_staff_insert ON public.concrete_pours;
CREATE POLICY concrete_pours_staff_insert ON public.concrete_pours
  FOR INSERT TO authenticated
  WITH CHECK (public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));

DROP POLICY IF EXISTS concrete_pours_staff_update ON public.concrete_pours;
CREATE POLICY concrete_pours_staff_update ON public.concrete_pours
  FOR UPDATE TO authenticated
  USING (public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete'))
  WITH CHECK (public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));

DROP POLICY IF EXISTS concrete_tickets_staff_select ON public.concrete_tickets;
CREATE POLICY concrete_tickets_staff_select ON public.concrete_tickets
  FOR SELECT TO authenticated
  USING (public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));

DROP POLICY IF EXISTS concrete_ticket_events_staff_select ON public.concrete_ticket_events;
CREATE POLICY concrete_ticket_events_staff_select ON public.concrete_ticket_events
  FOR SELECT TO authenticated
  USING (public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));

DROP VIEW IF EXISTS public.concrete_tickets_supplier;
CREATE VIEW public.concrete_tickets_supplier
WITH (security_invoker = false)
AS
SELECT
  id, qr_token, version, owner_id, supplier_name, plant,
  ticket_no, ticket_date, batch_at, truck_no, driver_name, load_no,
  quantity_cy, job_text, delivery_location_text, mix_name_raw, concrete_class_raw,
  slump_ordered_in, revolutions, mix_design_id, mix_snapshot, batch_weights,
  water_batched_gal, water_withheld_gal, source, source_file_path, source_file_sha256,
  supplier_verified, status, flags, contract, fa_project, pour_id,
  arrival_at, discharge_start_at, discharge_end_at, water_added_gal,
  slump_in, air_pct, conc_temp_f, amb_temp_f, unit_weight_pcf, gps_coordinates,
  received_by, received_at, decision_reason_code, decision_note,
  decided_by, decided_at, accepted_qty_cy, set_id,
  created_by, updated_by, created_at, updated_at, client_created_at
FROM public.concrete_tickets
WHERE owner_id = public.st_app_user_id()
  AND public.st_current_role() = 'supplier';

DROP VIEW IF EXISTS public.concrete_ticket_events_supplier;
CREATE VIEW public.concrete_ticket_events_supplier
WITH (security_invoker = false)
AS
SELECT e.id, e.ticket_id, e.at, e.device_at, e.actor_id, e.actor_role,
       e.event_type, e.from_status, e.to_status, e.detail, e.client_op_id
FROM public.concrete_ticket_events e
JOIN public.concrete_tickets t ON t.id = e.ticket_id
WHERE t.owner_id = public.st_app_user_id()
  AND public.st_current_role() = 'supplier';

REVOKE ALL ON public.concrete_tickets_supplier FROM anon;
REVOKE ALL ON public.concrete_ticket_events_supplier FROM anon;
GRANT SELECT ON public.concrete_tickets_supplier TO authenticated;
GRANT SELECT ON public.concrete_ticket_events_supplier TO authenticated;

DO $$
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO storage.buckets (id, name, public)
  VALUES ('concrete-tickets', 'concrete-tickets', false)
  ON CONFLICT (id) DO NOTHING;

  EXECUTE 'DROP POLICY IF EXISTS concrete_tickets_storage_supplier_select ON storage.objects';
  EXECUTE $p$
    CREATE POLICY concrete_tickets_storage_supplier_select ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'concrete-tickets'
        AND public.st_current_role() = 'supplier'
        AND split_part(name, '/', 1) = public.st_app_user_id()
      )
  $p$;

  EXECUTE 'DROP POLICY IF EXISTS concrete_tickets_storage_supplier_insert ON storage.objects';
  EXECUTE $p$
    CREATE POLICY concrete_tickets_storage_supplier_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'concrete-tickets'
        AND public.st_current_role() = 'supplier'
        AND split_part(name, '/', 1) = public.st_app_user_id()
      )
  $p$;

  EXECUTE 'DROP POLICY IF EXISTS concrete_tickets_storage_staff_select ON storage.objects';
  EXECUTE $p$
    CREATE POLICY concrete_tickets_storage_staff_select ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'concrete-tickets'
        AND public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete')
      )
  $p$;

  EXECUTE 'DROP POLICY IF EXISTS concrete_tickets_storage_staff_insert ON storage.objects';
  EXECUTE $p$
    CREATE POLICY concrete_tickets_storage_staff_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'concrete-tickets'
        AND public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete')
        AND split_part(name, '/', 1) = 'field-photo'
      )
  $p$;
END $$;

CREATE OR REPLACE FUNCTION public.ticket_merge_rule_row(p_base jsonb, p_over jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  k text;
  v jsonb;
  skip text[] := ARRAY['id','scope_type','scope_key','created_by','updated_by','created_at','updated_at'];
BEGIN
  IF p_over IS NULL THEN
    RETURN COALESCE(p_base, '{}'::jsonb);
  END IF;
  p_base := COALESCE(p_base, '{}'::jsonb);
  FOR k, v IN SELECT key, value FROM jsonb_each(p_over)
  LOOP
    IF k = ANY (skip) THEN
      CONTINUE;
    END IF;
    IF v IS NOT NULL AND jsonb_typeof(v) != 'null' THEN
      p_base := jsonb_set(p_base, ARRAY[k], v);
    END IF;
  END LOOP;
  RETURN p_base;
END;
$$;

CREATE OR REPLACE FUNCTION public.ticket_effective_rules(
  p_mix_id TEXT,
  p_owner_id TEXT,
  p_contract TEXT
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_out jsonb := '{}'::jsonb;
  v_row jsonb;
BEGIN
  SELECT to_jsonb(t) INTO v_row FROM public.concrete_ticket_rules t
    WHERE scope_type = 'global' AND scope_key = '';
  v_out := public.ticket_merge_rule_row(v_out, v_row);

  IF COALESCE(p_contract, '') != '' THEN
    SELECT to_jsonb(t) INTO v_row FROM public.concrete_ticket_rules t
      WHERE scope_type = 'contract' AND scope_key = p_contract;
    v_out := public.ticket_merge_rule_row(v_out, v_row);
  END IF;

  IF COALESCE(p_owner_id, '') != '' THEN
    SELECT to_jsonb(t) INTO v_row FROM public.concrete_ticket_rules t
      WHERE scope_type = 'supplier' AND scope_key = p_owner_id;
    v_out := public.ticket_merge_rule_row(v_out, v_row);
  END IF;

  IF COALESCE(p_mix_id, '') != '' THEN
    SELECT to_jsonb(t) INTO v_row FROM public.concrete_ticket_rules t
      WHERE scope_type = 'mix' AND scope_key = p_mix_id;
    v_out := public.ticket_merge_rule_row(v_out, v_row);
  END IF;

  RETURN v_out;
END;
$$;

CREATE OR REPLACE FUNCTION public.ticket_flag(
  p_code text, p_severity text, p_stage text,
  p_message text, p_value text, p_limit text
) RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'code', p_code,
    'severity', p_severity,
    'stage', p_stage,
    'message', p_message,
    'value', p_value,
    'limit', p_limit
  );
$$;

CREATE OR REPLACE FUNCTION public.ticket_json_num(p jsonb, p_key text)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v text;
BEGIN
  IF p IS NULL THEN RETURN NULL; END IF;
  v := NULLIF(btrim(p->>p_key), '');
  IF v IS NULL THEN RETURN NULL; END IF;
  IF v ~ '^-?[0-9]+(\.[0-9]+)?$' THEN
    RETURN v::numeric;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.ticket_evaluate(p_row jsonb, p_stage text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_flags jsonb := '[]'::jsonb;
  v_rules jsonb;
  v_mix jsonb;
  v_mix_id text;
  v_owner text;
  v_stage text := COALESCE(NULLIF(p_stage, ''), 'issue');
  v_class_ticket text;
  v_class_mix text;
  v_fc_ticket numeric;
  v_fc_mix numeric;
  v_qty numeric;
  v_max_cy numeric;
  v_tol numeric;
  v_targets jsonb;
  v_weights jsonb;
  v_key text;
  v_t numeric;
  v_a numeric;
  v_off numeric;
  v_dup int;
  v_self uuid;
  v_date date;
  v_plant text;
  v_ticket_no text;
  v_basis text;
  v_end timestamptz;
  v_batch timestamptz;
  v_max_min numeric;
  v_mins numeric;
  v_revs int;
  v_max_revs int;
  v_added numeric;
  v_withheld numeric;
  v_per numeric;
  v_tot numeric;
  v_cap numeric;
  v_allow numeric;
  v_mode text;
  v_slump numeric;
  v_air numeric;
  v_temp numeric;
  v_lo numeric;
  v_hi numeric;
  v_device timestamptz;
  v_discharge timestamptz;
BEGIN
  v_mix_id := NULLIF(p_row->>'mix_design_id', '');
  v_owner := COALESCE(p_row->>'owner_id', '');
  v_rules := COALESCE(p_row->'rules_snapshot', public.ticket_effective_rules(v_mix_id, v_owner, p_row->>'contract'));
  v_qty := public.ticket_json_num(p_row, 'quantity_cy');
  v_self := NULLIF(p_row->>'id', '')::uuid;
  v_ticket_no := COALESCE(p_row->>'ticket_no', '');
  v_plant := COALESCE(p_row->>'plant', '');
  IF p_row ? 'ticket_date' AND NULLIF(p_row->>'ticket_date', '') IS NOT NULL THEN
    v_date := (p_row->>'ticket_date')::date;
  END IF;

  IF v_mix_id IS NOT NULL THEN
    SELECT to_jsonb(m) INTO v_mix FROM public.mix_designs m WHERE m.id = v_mix_id;
  END IF;
  IF v_mix IS NULL THEN
    v_mix := p_row->'mix_snapshot';
  END IF;

  IF v_stage = 'issue' OR v_stage = 'receive' THEN
    IF v_mix_id IS NULL AND COALESCE(p_row->>'mix_name_raw', p_row->>'mix_name', '') = '' THEN
      v_flags := v_flags || public.ticket_flag('MIX_NOT_FOUND', 'fail', 'issue', 'No mix is on this ticket.', NULL, NULL);
    ELSIF v_mix IS NULL THEN
      v_flags := v_flags || public.ticket_flag('MIX_NOT_FOUND', 'fail', 'issue', 'That mix is not on file for this plant.', COALESCE(p_row->>'mix_name_raw', p_row->>'mix_name'), NULL);
    ELSIF COALESCE(v_mix->>'status', '') != 'approved' AND v_stage = 'issue' THEN
      v_flags := v_flags || public.ticket_flag('MIX_NOT_APPROVED', 'fail', 'issue', 'This mix is not approved yet.', COALESCE(v_mix->>'status', ''), 'approved');
    ELSE
      v_class_ticket := lower(btrim(COALESCE(p_row->>'concrete_class_raw', '')));
      v_class_mix := lower(btrim(COALESCE(v_mix->>'concrete_class', v_mix->>'concreteClass', '')));
      v_fc_ticket := public.ticket_json_num(p_row, 'required_fc');
      v_fc_mix := COALESCE(public.ticket_json_num(v_mix, 'required_fc'), public.ticket_json_num(v_mix, 'requiredFc'));
      IF v_class_ticket != '' AND v_class_mix != '' AND v_class_ticket != v_class_mix THEN
        v_flags := v_flags || public.ticket_flag('MIX_MISMATCH', 'fail', 'issue', 'Class on the ticket does not match the approved design.', p_row->>'concrete_class_raw', COALESCE(v_mix->>'concrete_class', v_mix->>'concreteClass'));
      END IF;
      IF v_fc_ticket IS NOT NULL AND v_fc_mix IS NOT NULL AND v_fc_ticket != v_fc_mix THEN
        v_flags := v_flags || public.ticket_flag('MIX_MISMATCH', 'fail', 'issue', 'Required strength on the ticket does not match the approved design.', v_fc_ticket::text, v_fc_mix::text);
      END IF;
    END IF;

    v_targets := COALESCE(v_mix->'batch_targets', v_mix->'batchTargets');
    v_weights := p_row->'batch_weights';
    v_tol := public.ticket_json_num(v_rules, 'batch_weight_tol_pct');
    IF v_targets IS NULL OR jsonb_typeof(v_targets) != 'object' OR v_targets = '{}'::jsonb THEN
      v_flags := v_flags || public.ticket_flag('NO_TARGETS', 'info', 'issue', 'No batch targets on file. Weights were not checked.', NULL, NULL);
    ELSIF v_tol IS NULL THEN
      v_flags := v_flags || public.ticket_flag('NO_TARGETS', 'info', 'issue', 'No batch-weight tolerance is set. Weights were not checked.', NULL, NULL);
    ELSE
      FOREACH v_key IN ARRAY ARRAY['cement_lb','scm_lb','water_lb','fine_agg_lb','coarse_agg_lb']
      LOOP
        v_t := public.ticket_json_num(v_targets, v_key);
        v_a := public.ticket_json_num(v_weights, v_key);
        IF v_t IS NOT NULL AND v_qty IS NOT NULL THEN
          v_t := v_t * v_qty;
        END IF;
        IF v_t IS NOT NULL AND v_a IS NOT NULL AND v_t != 0 THEN
          v_off := ABS(v_a - v_t) / ABS(v_t) * 100;
          IF v_off > v_tol THEN
            v_flags := v_flags || public.ticket_flag('BATCH_WEIGHT_OFF', 'fail', 'issue', 'A batched weight is outside the allowed band.', v_key || '=' || v_a::text, v_tol::text || '%');
          END IF;
        END IF;
      END LOOP;
    END IF;

    v_max_cy := public.ticket_json_num(v_rules, 'max_load_cy');
    IF v_max_cy IS NOT NULL AND v_qty IS NOT NULL AND v_qty > v_max_cy THEN
      v_flags := v_flags || public.ticket_flag('QTY_OVER_MAX', 'warn', 'issue', 'Load quantity is above the configured maximum.', v_qty::text, v_max_cy::text);
    END IF;

    IF COALESCE(p_row->>'source', '') = 'field_photo' OR p_row->>'supplier_verified' = 'false' THEN
      v_flags := v_flags || public.ticket_flag('UNVERIFIED_SOURCE', 'warn', 'issue', 'This ticket was photographed in the field, not confirmed by the plant.', COALESCE(p_row->>'source', ''), NULL);
    END IF;

    IF v_ticket_no != '' THEN
      SELECT count(*) INTO v_dup
      FROM public.concrete_tickets t
      WHERE t.owner_id = v_owner
        AND COALESCE(t.plant, '') = v_plant
        AND t.ticket_no = v_ticket_no
        AND COALESCE(t.ticket_date, DATE '1900-01-01') = COALESCE(v_date, DATE '1900-01-01')
        AND t.status != 'void'
        AND (v_self IS NULL OR t.id != v_self);
      IF v_dup > 0 THEN
        v_flags := v_flags || public.ticket_flag('DUP_TICKET', 'fail', 'issue', 'A ticket with this number and date is already on file for this plant.', v_ticket_no, NULL);
      END IF;
    END IF;
  END IF;

  IF v_stage = 'receive' THEN
    v_basis := COALESCE(v_rules->>'time_basis', 'discharge_end');
    v_batch := NULLIF(p_row->>'batch_at', '')::timestamptz;
    IF v_basis = 'discharge_start' THEN
      v_end := NULLIF(p_row->>'discharge_start_at', '')::timestamptz;
    ELSE
      v_end := NULLIF(p_row->>'discharge_end_at', '')::timestamptz;
    END IF;
    v_max_min := public.ticket_json_num(v_rules, 'max_batch_to_discharge_min');
    IF v_batch IS NOT NULL AND v_end IS NOT NULL AND v_max_min IS NOT NULL THEN
      v_mins := EXTRACT(EPOCH FROM (v_end - v_batch)) / 60.0;
      IF v_mins > v_max_min THEN
        v_flags := v_flags || public.ticket_flag('OVER_TIME', 'fail', 'receive', 'Time from batch to discharge is over the limit.', round(v_mins)::text || ' min', v_max_min::text || ' min');
      END IF;
    END IF;

    v_revs := public.ticket_json_num(p_row, 'revolutions')::int;
    v_max_revs := public.ticket_json_num(v_rules, 'max_revolutions')::int;
    IF v_revs IS NOT NULL AND v_max_revs IS NOT NULL AND v_revs > v_max_revs THEN
      v_flags := v_flags || public.ticket_flag('OVER_REVS', 'fail', 'receive', 'Revolutions are over the configured limit.', v_revs::text, v_max_revs::text);
    END IF;

    v_added := public.ticket_json_num(p_row, 'water_added_gal');
    v_withheld := public.ticket_json_num(p_row, 'water_withheld_gal');
    v_per := public.ticket_json_num(v_rules, 'water_allow_gal_per_cy');
    v_tot := public.ticket_json_num(v_rules, 'water_allow_gal_total');
    v_mode := COALESCE(v_rules->>'water_allow_mode', 'ticket_withheld');
    v_cap := NULL;
    IF v_per IS NOT NULL AND v_qty IS NOT NULL THEN
      v_cap := v_per * v_qty;
    END IF;
    IF v_tot IS NOT NULL THEN
      IF v_cap IS NULL OR v_tot > v_cap THEN
        IF v_cap IS NULL THEN v_cap := v_tot; END IF;
      ELSE
        v_cap := v_tot;
      END IF;
    END IF;
    -- When both withheld and a gallons cap exist, the smaller wins.
    IF v_withheld IS NOT NULL AND v_cap IS NOT NULL THEN
      IF v_withheld > v_cap THEN v_allow := v_cap; ELSE v_allow := v_withheld; END IF;
    ELSIF v_mode = 'gal_per_cy' THEN
      v_allow := CASE WHEN v_per IS NOT NULL AND v_qty IS NOT NULL THEN v_per * v_qty ELSE NULL END;
    ELSIF v_mode = 'gal_total' THEN
      v_allow := v_tot;
    ELSE
      v_allow := v_withheld;
    END IF;
    IF v_added IS NOT NULL THEN
      IF v_allow IS NULL AND v_withheld IS NULL AND v_per IS NULL AND v_tot IS NULL THEN
        v_flags := v_flags || public.ticket_flag('OVER_WATER', 'warn', 'receive', 'No water allowance is on file. Added water was not cleared.', v_added::text, NULL);
      ELSIF v_allow IS NOT NULL AND v_added > v_allow THEN
        v_flags := v_flags || public.ticket_flag('OVER_WATER', 'fail', 'receive', 'Water added on site is over the allowance.', v_added::text, v_allow::text);
      END IF;
    END IF;

    v_slump := public.ticket_json_num(p_row, 'slump_in');
    v_lo := public.ticket_json_num(v_rules, 'slump_min_in');
    v_hi := public.ticket_json_num(v_rules, 'slump_max_in');
    IF v_slump IS NOT NULL AND ((v_lo IS NOT NULL AND v_lo > v_slump) OR (v_hi IS NOT NULL AND v_slump > v_hi)) THEN
      v_flags := v_flags || public.ticket_flag('SLUMP_OUT', 'fail', 'receive', 'Slump is outside the configured range.', v_slump::text, COALESCE(v_lo::text, '') || '..' || COALESCE(v_hi::text, ''));
    END IF;

    v_air := public.ticket_json_num(p_row, 'air_pct');
    v_lo := public.ticket_json_num(v_rules, 'air_min_pct');
    v_hi := public.ticket_json_num(v_rules, 'air_max_pct');
    IF v_air IS NOT NULL AND ((v_lo IS NOT NULL AND v_lo > v_air) OR (v_hi IS NOT NULL AND v_air > v_hi)) THEN
      v_flags := v_flags || public.ticket_flag('AIR_OUT', 'fail', 'receive', 'Air content is outside the configured range.', v_air::text, COALESCE(v_lo::text, '') || '..' || COALESCE(v_hi::text, ''));
    END IF;

    v_temp := public.ticket_json_num(p_row, 'conc_temp_f');
    v_lo := public.ticket_json_num(v_rules, 'conc_temp_min_f');
    v_hi := public.ticket_json_num(v_rules, 'conc_temp_max_f');
    IF v_temp IS NOT NULL AND ((v_lo IS NOT NULL AND v_lo > v_temp) OR (v_hi IS NOT NULL AND v_temp > v_hi)) THEN
      v_flags := v_flags || public.ticket_flag('TEMP_OUT', 'fail', 'receive', 'Concrete temperature is outside the configured range.', v_temp::text, COALESCE(v_lo::text, '') || '..' || COALESCE(v_hi::text, ''));
    END IF;

    v_device := NULLIF(p_row->>'device_at', '')::timestamptz;
    IF v_device IS NOT NULL AND ABS(EXTRACT(EPOCH FROM (v_device - clock_timestamp()))) > 300 THEN
      v_flags := v_flags || public.ticket_flag('CLOCK_SKEW', 'info', 'receive', 'This device clock differs from the server by more than 5 minutes.', v_device::text, NULL);
    END IF;

    v_discharge := COALESCE(NULLIF(p_row->>'discharge_end_at', '')::timestamptz, NULLIF(p_row->>'discharge_start_at', '')::timestamptz);
    IF v_discharge IS NOT NULL AND EXTRACT(EPOCH FROM (clock_timestamp() - v_discharge)) > 14400 THEN
      v_flags := v_flags || public.ticket_flag('LATE_ENTRY', 'info', 'receive', 'Field data was entered long after discharge.', NULL, NULL);
    END IF;
  END IF;

  RETURN v_flags;
END;
$$;

CREATE OR REPLACE FUNCTION public.ticket_to_json(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r jsonb;
  role text;
BEGIN
  SELECT to_jsonb(t) INTO r FROM public.concrete_tickets t WHERE t.id = p_id;
  role := public.st_current_role();
  IF role = 'supplier' AND r IS NOT NULL THEN
    r := r - 'internal_note' - 'rules_snapshot' - 'read_raw';
  END IF;
  RETURN r;
END;
$$;

CREATE OR REPLACE FUNCTION public.ticket_find_replay(p_ticket_id uuid, p_client_op_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.concrete_ticket_events e
    WHERE e.ticket_id = p_ticket_id
      AND p_client_op_id IS NOT NULL
      AND e.client_op_id = p_client_op_id
  );
$$;

CREATE OR REPLACE FUNCTION public.ticket_status_allowed(p_from text, p_to text, p_role text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
BEGIN
  IF p_from = p_to AND p_to = 'received' THEN RETURN true; END IF;
  IF p_from = 'draft' AND p_to IN ('issued', 'blocked') THEN RETURN true; END IF;
  IF p_from = 'blocked' AND p_to = 'issued' THEN RETURN true; END IF;
  IF p_from = 'blocked' AND p_to = 'blocked' THEN RETURN true; END IF;
  IF p_from = 'issued' AND p_to IN ('received', 'void', 'accepted', 'rejected') THEN RETURN true; END IF;
  IF p_from = 'received' AND p_to IN ('received', 'accepted', 'rejected', 'void') THEN RETURN true; END IF;
  IF p_from = 'accepted' AND p_to = 'void' AND p_role IN ('admin', 'section_admin') THEN RETURN true; END IF;
  IF p_from = 'rejected' AND p_to = 'accepted' AND p_role IN ('admin', 'section_admin') THEN RETURN true; END IF;
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.ticket_actor()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.st_app_user_id(), '');
$$;

CREATE OR REPLACE FUNCTION public.ticket_issue(p_payload jsonb, p_client_op_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := public.st_current_role();
  v_uid text := public.st_app_user_id();
  v_id uuid;
  v_row public.concrete_tickets%ROWTYPE;
  v_owner text;
  v_qty numeric;
  v_mix public.mix_designs%ROWTYPE;
  v_mix_id text;
  v_name text;
  v_rules jsonb;
  v_tz text;
  v_date date;
  v_time text;
  v_batch timestamptz;
  v_flags jsonb;
  v_status text;
  v_from text := 'draft';
  v_snapshot jsonb;
  v_w jsonb;
  v_key text;
  v_n numeric;
  v_recheck boolean := COALESCE((p_payload->>'recheck')::boolean, false);
  v_source text;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('supplier', 'admin', 'section_admin', 'field', 'lab', 'concrete') THEN
    RAISE EXCEPTION 'Not allowed to issue a ticket';
  END IF;
  IF p_payload IS NULL THEN
    RAISE EXCEPTION 'ticket payload is required';
  END IF;

  v_id := COALESCE(NULLIF(p_payload->>'id', '')::uuid, gen_random_uuid());
  SELECT * INTO v_row FROM public.concrete_tickets WHERE id = v_id;
  IF v_row.id IS NOT NULL THEN
    IF v_role = 'supplier' AND v_row.owner_id IS DISTINCT FROM public.st_app_user_id() THEN
      RAISE EXCEPTION 'Ticket not found';
    END IF;
  END IF;
  IF public.ticket_find_replay(v_id, p_client_op_id) THEN
    RETURN public.ticket_to_json(v_id);
  END IF;
  IF v_row.id IS NOT NULL THEN
    v_from := v_row.status;
    IF NOT v_recheck AND v_row.status IN ('issued', 'received', 'accepted', 'rejected', 'void') THEN
      RETURN public.ticket_to_json(v_id);
    END IF;
  END IF;

  v_qty := public.ticket_json_num(p_payload, 'quantity_cy');
  IF v_qty IS NULL OR NOT (v_qty > 0) OR v_qty > 100 THEN
    RAISE EXCEPTION 'quantity_cy must be greater than 0 and not above 100';
  END IF;

  v_w := COALESCE(p_payload->'batch_weights', '{}'::jsonb);
  FOREACH v_key IN ARRAY ARRAY['cement_lb','scm_lb','water_lb','fine_agg_lb','coarse_agg_lb']
  LOOP
    v_n := public.ticket_json_num(v_w, v_key);
    IF v_n IS NOT NULL AND 0 > v_n THEN
      RAISE EXCEPTION 'batch weights cannot be negative';
    END IF;
  END LOOP;
  v_n := public.ticket_json_num(p_payload, 'water_batched_gal');
  IF v_n IS NOT NULL AND 0 > v_n THEN
    RAISE EXCEPTION 'water batched cannot be negative';
  END IF;
  v_n := public.ticket_json_num(p_payload, 'water_withheld_gal');
  IF v_n IS NOT NULL AND 0 > v_n THEN
    RAISE EXCEPTION 'water withheld cannot be negative';
  END IF;

  v_source := COALESCE(NULLIF(p_payload->>'source', ''), 'manual');
  IF v_role = 'supplier' THEN
    IF v_row.id IS NOT NULL THEN
      v_owner := v_row.owner_id;
    ELSE
      v_owner := v_uid;
    END IF;
    IF NULLIF(p_payload->>'owner_id', '') IS NOT NULL AND p_payload->>'owner_id' != v_owner THEN
      RAISE EXCEPTION 'A plant can only issue its own tickets';
    END IF;
  ELSE
    v_owner := COALESCE(NULLIF(p_payload->>'owner_id', ''), '');
  END IF;

  v_mix_id := NULLIF(p_payload->>'mix_design_id', '');
  v_name := COALESCE(NULLIF(p_payload->>'mix_name_raw', ''), NULLIF(p_payload->>'mix_name', ''), '');
  IF v_mix_id IS NOT NULL THEN
    SELECT * INTO v_mix FROM public.mix_designs WHERE id = v_mix_id;
  ELSIF v_name != '' THEN
    SELECT * INTO v_mix FROM public.mix_designs
      WHERE owner_id = CASE WHEN v_owner != '' THEN v_owner ELSE owner_id END
        AND lower(name) = lower(v_name)
      ORDER BY CASE WHEN status = 'approved' THEN 0 ELSE 1 END
      LIMIT 1;
  END IF;

  IF v_role = 'supplier' AND v_mix.id IS NOT NULL AND v_mix.owner_id != v_owner THEN
    RAISE EXCEPTION 'A plant can only issue tickets against its own mix designs';
    v_mix := NULL;
  END IF;

  IF v_mix.id IS NOT NULL THEN
    v_mix_id := v_mix.id;
    IF v_owner = '' THEN v_owner := v_mix.owner_id; END IF;
  END IF;

  v_rules := public.ticket_effective_rules(v_mix_id, v_owner, p_payload->>'contract');
  v_tz := COALESCE(NULLIF(v_rules->>'default_timezone', ''), 'America/New_York');
  IF NULLIF(p_payload->>'ticket_date', '') IS NOT NULL THEN
    v_date := (p_payload->>'ticket_date')::date;
  END IF;
  v_time := NULLIF(p_payload->>'batch_time', '');
  IF NULLIF(p_payload->>'batch_at', '') IS NOT NULL THEN
    v_batch := (p_payload->>'batch_at')::timestamptz;
  ELSIF v_date IS NOT NULL AND v_time IS NOT NULL THEN
    v_batch := (v_date::text || ' ' || v_time)::timestamp AT TIME ZONE v_tz;
  END IF;

  v_snapshot := NULL;
  IF v_mix.id IS NOT NULL THEN
    v_snapshot := jsonb_build_object(
      'id', v_mix.id,
      'name', v_mix.name,
      'concrete_class', v_mix.concrete_class,
      'required_fc', v_mix.required_fc,
      'materials', v_mix.materials,
      'batch_targets', v_mix.batch_targets,
      'reviewed_at', v_mix.reviewed_at,
      'status', v_mix.status,
      'owner_id', v_mix.owner_id
    );
  END IF;

  v_flags := public.ticket_evaluate(
    jsonb_strip_nulls(jsonb_build_object(
      'id', v_id,
      'owner_id', v_owner,
      'plant', COALESCE(p_payload->>'plant', v_row.plant, ''),
      'ticket_no', COALESCE(NULLIF(p_payload->>'ticket_no', ''), v_row.ticket_no),
      'ticket_date', v_date,
      'quantity_cy', v_qty,
      'mix_design_id', v_mix_id,
      'mix_name_raw', COALESCE(NULLIF(p_payload->>'mix_name_raw', ''), v_name),
      'concrete_class_raw', COALESCE(p_payload->>'concrete_class_raw', p_payload->>'concrete_class', ''),
      'required_fc', public.ticket_json_num(p_payload, 'required_fc'),
      'batch_weights', v_w,
      'source', v_source,
      'supplier_verified', COALESCE((p_payload->>'supplier_verified')::boolean, v_source != 'field_photo'),
      'mix_snapshot', v_snapshot,
      'rules_snapshot', v_rules,
      'contract', p_payload->>'contract'
    )),
    'issue'
  );

  v_status := 'issued';
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_flags) f
    WHERE f->>'code' IN ('MIX_NOT_FOUND', 'MIX_NOT_APPROVED')
  ) AND COALESCE(v_rules->>'unapproved_mix_action', 'block') = 'block' THEN
    v_status := 'blocked';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(v_flags, '[]'::jsonb)) f
    WHERE f->>'code' = 'DUP_TICKET'
  ) THEN
    RETURN jsonb_build_object(
      'id', v_id,
      'status', 'blocked',
      'flags', v_flags,
      'ticket_no', COALESCE(NULLIF(p_payload->>'ticket_no', ''), v_row.ticket_no, ''),
      'owner_id', COALESCE(v_owner, v_row.owner_id, '')
    );
  END IF;

  BEGIN
    IF v_row.id IS NULL THEN
      INSERT INTO public.concrete_tickets (
        id, owner_id, supplier_name, plant, ticket_no, ticket_date, batch_at,
        truck_no, driver_name, load_no, quantity_cy, job_text, delivery_location_text,
        mix_name_raw, concrete_class_raw, slump_ordered_in, revolutions,
        mix_design_id, mix_snapshot, batch_weights, water_batched_gal, water_withheld_gal,
        source, source_file_path, source_file_sha256, read_raw, supplier_verified,
        status, flags, rules_snapshot, created_by, updated_by, client_created_at
      ) VALUES (
        v_id, v_owner,
        COALESCE(p_payload->>'supplier_name', ''),
        COALESCE(p_payload->>'plant', ''),
        COALESCE(NULLIF(p_payload->>'ticket_no', ''), ''),
        v_date, v_batch,
        COALESCE(p_payload->>'truck_no', ''),
        COALESCE(p_payload->>'driver_name', ''),
        public.ticket_json_num(p_payload, 'load_no')::int,
        v_qty,
        COALESCE(p_payload->>'job_text', ''),
        COALESCE(p_payload->>'delivery_location_text', ''),
        COALESCE(NULLIF(p_payload->>'mix_name_raw', ''), v_name, ''),
        COALESCE(p_payload->>'concrete_class_raw', p_payload->>'concrete_class', ''),
        public.ticket_json_num(p_payload, 'slump_ordered_in'),
        public.ticket_json_num(p_payload, 'revolutions')::int,
        v_mix_id, v_snapshot, v_w,
        public.ticket_json_num(p_payload, 'water_batched_gal'),
        public.ticket_json_num(p_payload, 'water_withheld_gal'),
        v_source,
        COALESCE(p_payload->>'source_file_path', ''),
        COALESCE(p_payload->>'source_file_sha256', ''),
        p_payload->'read_raw',
        COALESCE((p_payload->>'supplier_verified')::boolean, v_source != 'field_photo'),
        v_status, v_flags, v_rules, v_uid, v_uid,
        NULLIF(p_payload->>'client_created_at', '')::timestamptz
      );
    ELSE
      IF NOT public.ticket_status_allowed(v_from, v_status, v_role) AND NOT (v_from = 'blocked' AND v_status = 'blocked') THEN
        RAISE EXCEPTION 'Illegal status move: % to %', v_from, v_status;
      END IF;
      UPDATE public.concrete_tickets SET
        owner_id = CASE WHEN v_role = 'supplier' THEN owner_id ELSE v_owner END,
        supplier_name = COALESCE(NULLIF(p_payload->>'supplier_name', ''), supplier_name),
        plant = COALESCE(NULLIF(p_payload->>'plant', ''), plant),
        ticket_no = COALESCE(NULLIF(p_payload->>'ticket_no', ''), ticket_no),
        ticket_date = COALESCE(v_date, ticket_date),
        batch_at = COALESCE(v_batch, batch_at),
        truck_no = COALESCE(NULLIF(p_payload->>'truck_no', ''), truck_no),
        driver_name = COALESCE(NULLIF(p_payload->>'driver_name', ''), driver_name),
        load_no = COALESCE(public.ticket_json_num(p_payload, 'load_no')::int, load_no),
        quantity_cy = v_qty,
        job_text = COALESCE(NULLIF(p_payload->>'job_text', ''), job_text),
        delivery_location_text = COALESCE(NULLIF(p_payload->>'delivery_location_text', ''), delivery_location_text),
        mix_name_raw = COALESCE(NULLIF(p_payload->>'mix_name_raw', ''), mix_name_raw),
        concrete_class_raw = COALESCE(NULLIF(p_payload->>'concrete_class_raw', ''), concrete_class_raw),
        slump_ordered_in = COALESCE(public.ticket_json_num(p_payload, 'slump_ordered_in'), slump_ordered_in),
        revolutions = COALESCE(public.ticket_json_num(p_payload, 'revolutions')::int, revolutions),
        mix_design_id = v_mix_id,
        mix_snapshot = v_snapshot,
        batch_weights = COALESCE(v_w, batch_weights),
        water_batched_gal = COALESCE(public.ticket_json_num(p_payload, 'water_batched_gal'), water_batched_gal),
        water_withheld_gal = COALESCE(public.ticket_json_num(p_payload, 'water_withheld_gal'), water_withheld_gal),
        source = v_source,
        source_file_path = COALESCE(NULLIF(p_payload->>'source_file_path', ''), source_file_path),
        source_file_sha256 = COALESCE(NULLIF(p_payload->>'source_file_sha256', ''), source_file_sha256),
        read_raw = COALESCE(p_payload->'read_raw', read_raw),
        supplier_verified = COALESCE((p_payload->>'supplier_verified')::boolean, supplier_verified),
        status = v_status,
        flags = v_flags,
        rules_snapshot = v_rules,
        updated_by = v_uid
      WHERE id = v_id;
    END IF;

    INSERT INTO public.concrete_ticket_events (
      ticket_id, device_at, actor_id, actor_role, event_type, from_status, to_status, detail, client_op_id
    ) VALUES (
      v_id,
      NULLIF(p_payload->>'device_at', '')::timestamptz,
      v_uid, v_role,
      CASE WHEN v_status = 'blocked' THEN 'blocked' ELSE 'issued' END,
      v_from, v_status,
      jsonb_build_object('flags', v_flags),
      p_client_op_id
    );

    RETURN public.ticket_to_json(v_id);
  EXCEPTION WHEN unique_violation THEN
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(COALESCE(v_flags, '[]'::jsonb)) f
      WHERE f->>'code' = 'DUP_TICKET'
    ) THEN
      v_flags := COALESCE(v_flags, '[]'::jsonb) || public.ticket_flag(
        'DUP_TICKET', 'fail', 'issue',
        'A ticket with this number and date is already on file for this plant.',
        COALESCE(NULLIF(p_payload->>'ticket_no', ''), v_row.ticket_no),
        NULL
      );
    END IF;
    RETURN jsonb_build_object(
      'id', v_id,
      'status', 'blocked',
      'flags', v_flags,
      'ticket_no', COALESCE(NULLIF(p_payload->>'ticket_no', ''), v_row.ticket_no, ''),
      'owner_id', COALESCE(v_owner, v_row.owner_id, '')
    );
  END;
END;
$$;

CREATE OR REPLACE FUNCTION public.ticket_receive(
  p_ticket_id uuid,
  p_fields jsonb,
  p_expected_version int,
  p_client_op_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := public.st_current_role();
  v_uid text := public.st_app_user_id();
  v_row public.concrete_tickets%ROWTYPE;
  v_flags jsonb;
  v_merged jsonb;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin', 'section_admin', 'field', 'lab', 'concrete') THEN
    RAISE EXCEPTION 'Not allowed to receive a ticket';
  END IF;
  IF public.ticket_find_replay(p_ticket_id, p_client_op_id) THEN
    RETURN public.ticket_to_json(p_ticket_id);
  END IF;
  SELECT * INTO v_row FROM public.concrete_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket not found';
  END IF;
  IF v_row.version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT: this ticket was updated on another device. Refresh and try again.'
      USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.ticket_status_allowed(v_row.status, 'received', v_role) THEN
    RAISE EXCEPTION 'Illegal status move: % to received', v_row.status;
  END IF;

  v_merged := to_jsonb(v_row)
    || COALESCE(p_fields, '{}'::jsonb)
    || jsonb_build_object(
      'device_at', COALESCE(p_fields->>'device_at', p_fields->>'arrival_at'),
      'rules_snapshot', v_row.rules_snapshot,
      'mix_snapshot', v_row.mix_snapshot,
      'mix_design_id', v_row.mix_design_id,
      'owner_id', v_row.owner_id,
      'plant', v_row.plant,
      'ticket_no', v_row.ticket_no,
      'ticket_date', v_row.ticket_date,
      'quantity_cy', v_row.quantity_cy,
      'batch_weights', v_row.batch_weights,
      'water_withheld_gal', v_row.water_withheld_gal,
      'source', v_row.source,
      'supplier_verified', v_row.supplier_verified,
      'id', v_row.id
    );
  v_flags := public.ticket_evaluate(v_merged, 'receive');

  UPDATE public.concrete_tickets SET
    contract = COALESCE(NULLIF(p_fields->>'contract', ''), contract),
    fa_project = COALESCE(NULLIF(p_fields->>'fa_project', ''), fa_project),
    pour_id = COALESCE(NULLIF(p_fields->>'pour_id', '')::uuid, pour_id),
    arrival_at = COALESCE(NULLIF(p_fields->>'arrival_at', '')::timestamptz, arrival_at),
    discharge_start_at = COALESCE(NULLIF(p_fields->>'discharge_start_at', '')::timestamptz, discharge_start_at),
    discharge_end_at = COALESCE(NULLIF(p_fields->>'discharge_end_at', '')::timestamptz, discharge_end_at),
    water_added_gal = COALESCE(public.ticket_json_num(p_fields, 'water_added_gal'), water_added_gal),
    slump_in = COALESCE(public.ticket_json_num(p_fields, 'slump_in'), slump_in),
    air_pct = COALESCE(public.ticket_json_num(p_fields, 'air_pct'), air_pct),
    conc_temp_f = COALESCE(public.ticket_json_num(p_fields, 'conc_temp_f'), conc_temp_f),
    amb_temp_f = COALESCE(public.ticket_json_num(p_fields, 'amb_temp_f'), amb_temp_f),
    unit_weight_pcf = COALESCE(public.ticket_json_num(p_fields, 'unit_weight_pcf'), unit_weight_pcf),
    gps_coordinates = COALESCE(NULLIF(p_fields->>'gps_coordinates', ''), gps_coordinates),
    revolutions = COALESCE(public.ticket_json_num(p_fields, 'revolutions')::int, revolutions),
    received_by = v_uid,
    received_at = NOW(),
    status = 'received',
    flags = v_flags,
    updated_by = v_uid
  WHERE id = p_ticket_id;

  INSERT INTO public.concrete_ticket_events (
    ticket_id, device_at, actor_id, actor_role, event_type, from_status, to_status, detail, client_op_id
  ) VALUES (
    p_ticket_id,
    NULLIF(p_fields->>'device_at', '')::timestamptz,
    v_uid, v_role, 'received', v_row.status, 'received',
    jsonb_build_object('flags', v_flags),
    p_client_op_id
  );

  RETURN public.ticket_to_json(p_ticket_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.ticket_decide(
  p_ticket_id uuid,
  p_decision text,
  p_reason_code text,
  p_note text,
  p_pour jsonb,
  p_expected_version int,
  p_client_op_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := public.st_current_role();
  v_uid text := public.st_app_user_id();
  v_row public.concrete_tickets%ROWTYPE;
  v_to text;
  v_from text;
  v_pour_id uuid;
  v_rules jsonb;
  v_reasons jsonb;
  v_has_fail boolean;
  v_qty numeric;
  v_fields jsonb;
  v_flags jsonb;
  v_merged jsonb;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin', 'section_admin', 'field', 'lab', 'concrete') THEN
    RAISE EXCEPTION 'Not allowed to accept or reject a ticket';
  END IF;
  IF public.ticket_find_replay(p_ticket_id, p_client_op_id) THEN
    RETURN public.ticket_to_json(p_ticket_id);
  END IF;
  SELECT * INTO v_row FROM public.concrete_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket not found';
  END IF;
  IF v_row.version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT: this ticket was updated on another device. Refresh and try again.'
      USING ERRCODE = 'P0001';
  END IF;

  v_to := lower(COALESCE(p_decision, ''));
  IF v_to NOT IN ('accepted', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be accepted or rejected';
  END IF;
  IF NOT public.ticket_status_allowed(v_row.status, v_to, v_role) THEN
    RAISE EXCEPTION 'Illegal status move: % to %', v_row.status, v_to;
  END IF;

  v_from := v_row.status;
  v_fields := COALESCE(p_pour, '{}'::jsonb);
  v_rules := COALESCE(v_row.rules_snapshot, public.ticket_effective_rules(v_row.mix_design_id, v_row.owner_id, v_row.contract));
  v_reasons := COALESCE(v_rules->'reject_reasons', '[]'::jsonb);

  v_merged := to_jsonb(v_row)
    || v_fields
    || jsonb_build_object(
      'device_at', COALESCE(v_fields->>'device_at', v_fields->>'arrival_at'),
      'rules_snapshot', v_row.rules_snapshot,
      'mix_snapshot', v_row.mix_snapshot,
      'mix_design_id', v_row.mix_design_id,
      'owner_id', v_row.owner_id,
      'plant', v_row.plant,
      'ticket_no', v_row.ticket_no,
      'ticket_date', v_row.ticket_date,
      'quantity_cy', v_row.quantity_cy,
      'batch_weights', v_row.batch_weights,
      'water_withheld_gal', v_row.water_withheld_gal,
      'source', v_row.source,
      'supplier_verified', v_row.supplier_verified,
      'id', v_row.id
    );
  v_flags := public.ticket_evaluate(v_merged, 'receive');

  IF v_to = 'rejected' THEN
    IF COALESCE(p_reason_code, '') = '' OR NOT (v_reasons ? p_reason_code OR v_reasons @> to_jsonb(p_reason_code)) THEN
      RAISE EXCEPTION 'Reject requires a reason from the configured list';
    END IF;
    IF COALESCE(btrim(p_note), '') = '' THEN
      RAISE EXCEPTION 'Reject requires a note';
    END IF;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(v_flags, v_row.flags, '[]'::jsonb)) f
    WHERE f->>'severity' = 'fail'
  ) INTO v_has_fail;
  IF v_to = 'accepted' AND v_has_fail AND COALESCE((v_rules->>'require_note_on_fail_flags')::boolean, true)
     AND COALESCE(btrim(p_note), '') = '' THEN
    RAISE EXCEPTION 'Accept with a fail flag requires a note';
  END IF;

  v_pour_id := COALESCE(NULLIF(v_fields->>'id', '')::uuid, NULLIF(v_fields->>'pour_id', '')::uuid);
  IF v_pour_id IS NULL AND COALESCE(NULLIF(v_fields->>'pour_location', ''), '') != '' THEN
    INSERT INTO public.concrete_pours (
      contract, fa_project, pour_location, structure, pour_date,
      pay_item_code, pay_item_desc, planned_qty_cy, created_by, updated_by
    ) VALUES (
      COALESCE(v_fields->>'contract', v_row.contract, ''),
      COALESCE(v_fields->>'fa_project', v_row.fa_project, ''),
      v_fields->>'pour_location',
      COALESCE(v_fields->>'structure', ''),
      NULLIF(v_fields->>'pour_date', '')::date,
      COALESCE(v_fields->>'pay_item_code', ''),
      COALESCE(v_fields->>'pay_item_desc', ''),
      public.ticket_json_num(v_fields, 'planned_qty_cy'),
      v_uid, v_uid
    ) RETURNING id INTO v_pour_id;
  END IF;

  v_qty := COALESCE(public.ticket_json_num(v_fields, 'accepted_qty_cy'), v_row.accepted_qty_cy, v_row.quantity_cy);
  IF v_to = 'accepted' AND v_qty IS NOT NULL AND v_qty > v_row.quantity_cy THEN
    v_qty := v_row.quantity_cy;
  END IF;

  UPDATE public.concrete_tickets SET
    status = v_to,
    decision_reason_code = COALESCE(p_reason_code, ''),
    decision_note = COALESCE(p_note, ''),
    decided_by = v_uid,
    decided_at = NOW(),
    pour_id = COALESCE(v_pour_id, pour_id),
    contract = COALESCE(NULLIF(v_fields->>'contract', ''), contract),
    fa_project = COALESCE(NULLIF(v_fields->>'fa_project', ''), fa_project),
    arrival_at = COALESCE(NULLIF(v_fields->>'arrival_at', '')::timestamptz, arrival_at),
    discharge_start_at = COALESCE(NULLIF(v_fields->>'discharge_start_at', '')::timestamptz, discharge_start_at),
    discharge_end_at = COALESCE(NULLIF(v_fields->>'discharge_end_at', '')::timestamptz, discharge_end_at),
    water_added_gal = COALESCE(public.ticket_json_num(v_fields, 'water_added_gal'), water_added_gal),
    slump_in = COALESCE(public.ticket_json_num(v_fields, 'slump_in'), slump_in),
    air_pct = COALESCE(public.ticket_json_num(v_fields, 'air_pct'), air_pct),
    conc_temp_f = COALESCE(public.ticket_json_num(v_fields, 'conc_temp_f'), conc_temp_f),
    amb_temp_f = COALESCE(public.ticket_json_num(v_fields, 'amb_temp_f'), amb_temp_f),
    unit_weight_pcf = COALESCE(public.ticket_json_num(v_fields, 'unit_weight_pcf'), unit_weight_pcf),
    gps_coordinates = COALESCE(NULLIF(v_fields->>'gps_coordinates', ''), gps_coordinates),
    revolutions = COALESCE(public.ticket_json_num(v_fields, 'revolutions')::int, revolutions),
    received_by = CASE WHEN v_from = 'issued' THEN v_uid ELSE received_by END,
    received_at = CASE WHEN v_from = 'issued' THEN NOW() ELSE received_at END,
    flags = COALESCE(v_flags, flags),
    accepted_qty_cy = CASE WHEN v_to = 'accepted' THEN v_qty ELSE accepted_qty_cy END,
    updated_by = v_uid
  WHERE id = p_ticket_id;

  IF v_from = 'issued' THEN
    INSERT INTO public.concrete_ticket_events (
      ticket_id, device_at, actor_id, actor_role, event_type, from_status, to_status, detail, client_op_id
    ) VALUES (
      p_ticket_id,
      NULLIF(v_fields->>'device_at', '')::timestamptz,
      v_uid, v_role, 'received', v_from, 'received',
      jsonb_build_object('flags', v_flags),
      NULL
    );
  END IF;

  INSERT INTO public.concrete_ticket_events (
    ticket_id, device_at, actor_id, actor_role, event_type, from_status, to_status, detail, client_op_id
  ) VALUES (
    p_ticket_id,
    NULLIF(v_fields->>'device_at', '')::timestamptz,
    v_uid, v_role, v_to, CASE WHEN v_from = 'issued' THEN 'received' ELSE v_from END, v_to,
    jsonb_build_object('reason', p_reason_code, 'note', p_note, 'pour_id', v_pour_id, 'flags', v_flags),
    p_client_op_id
  );

  RETURN public.ticket_to_json(p_ticket_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.ticket_link_set(
  p_ticket_id uuid,
  p_set_id text,
  p_client_op_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := public.st_current_role();
  v_uid text := public.st_app_user_id();
  v_row public.concrete_tickets%ROWTYPE;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin', 'section_admin', 'field', 'lab', 'concrete') THEN
    RAISE EXCEPTION 'Not allowed to link a set';
  END IF;
  IF public.ticket_find_replay(p_ticket_id, p_client_op_id) THEN
    RETURN public.ticket_to_json(p_ticket_id);
  END IF;
  SELECT * INTO v_row FROM public.concrete_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket not found';
  END IF;
  IF v_row.set_id IS NOT NULL AND v_row.set_id = p_set_id THEN
    INSERT INTO public.concrete_ticket_events (
      ticket_id, actor_id, actor_role, event_type, from_status, to_status, detail, client_op_id
    ) VALUES (
      p_ticket_id, v_uid, v_role, 'set_linked', v_row.status, v_row.status,
      jsonb_build_object('set_id', p_set_id, 'idempotent', true),
      p_client_op_id
    );
    RETURN public.ticket_to_json(p_ticket_id);
  END IF;

  UPDATE public.concrete_tickets SET
    set_id = p_set_id,
    updated_by = v_uid
  WHERE id = p_ticket_id;

  INSERT INTO public.concrete_ticket_events (
    ticket_id, actor_id, actor_role, event_type, from_status, to_status, detail, client_op_id
  ) VALUES (
    p_ticket_id, v_uid, v_role, 'set_linked', v_row.status, v_row.status,
    jsonb_build_object('set_id', p_set_id),
    p_client_op_id
  );

  RETURN public.ticket_to_json(p_ticket_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.ticket_void(
  p_ticket_id uuid,
  p_reason text,
  p_client_op_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := public.st_current_role();
  v_uid text := public.st_app_user_id();
  v_row public.concrete_tickets%ROWTYPE;
BEGIN
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Not allowed to void a ticket';
  END IF;
  IF COALESCE(btrim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A void reason is required';
  END IF;
  IF public.ticket_find_replay(p_ticket_id, p_client_op_id) THEN
    RETURN public.ticket_to_json(p_ticket_id);
  END IF;
  SELECT * INTO v_row FROM public.concrete_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket not found';
  END IF;
  IF v_row.status = 'void' THEN
    RAISE EXCEPTION 'Illegal status move: void to void';
  END IF;
  IF v_role = 'supplier' THEN
    IF v_row.owner_id != v_uid THEN
      RAISE EXCEPTION 'A plant can only void its own tickets';
    END IF;
    IF v_row.status NOT IN ('draft', 'blocked', 'issued') THEN
      RAISE EXCEPTION 'Illegal status move: % to void', v_row.status;
    END IF;
  ELSIF v_role IN ('admin', 'section_admin') THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'Not allowed to void a ticket';
  END IF;
  IF NOT public.ticket_status_allowed(v_row.status, 'void', v_role)
     AND NOT (v_role = 'supplier' AND v_row.status IN ('draft', 'blocked', 'issued')) THEN
    RAISE EXCEPTION 'Illegal status move: % to void', v_row.status;
  END IF;

  UPDATE public.concrete_tickets SET
    status = 'void',
    decision_note = COALESCE(NULLIF(decision_note, ''), p_reason),
    updated_by = v_uid
  WHERE id = p_ticket_id;

  INSERT INTO public.concrete_ticket_events (
    ticket_id, actor_id, actor_role, event_type, from_status, to_status, detail, client_op_id
  ) VALUES (
    p_ticket_id, v_uid, v_role, 'voided', v_row.status, 'void',
    jsonb_build_object('reason', p_reason),
    p_client_op_id
  );

  RETURN public.ticket_to_json(p_ticket_id);
END;
$$;

REVOKE ALL ON FUNCTION public.concrete_ticket_touch() FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.concrete_ticket_events_immutable() FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.concrete_ticket_set_unlink() FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.ticket_merge_rule_row(jsonb, jsonb) FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.ticket_effective_rules(text, text, text) FROM anon, PUBLIC, authenticated;
REVOKE EXECUTE ON FUNCTION public.ticket_effective_rules(text, text, text) FROM authenticated;
REVOKE ALL ON FUNCTION public.ticket_flag(text, text, text, text, text, text) FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.ticket_json_num(jsonb, text) FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.ticket_evaluate(jsonb, text) FROM anon, PUBLIC, authenticated;
REVOKE EXECUTE ON FUNCTION public.ticket_evaluate(jsonb, text) FROM authenticated;
REVOKE ALL ON FUNCTION public.ticket_to_json(uuid) FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.ticket_find_replay(uuid, text) FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.ticket_status_allowed(text, text, text) FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.ticket_actor() FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.ticket_issue(jsonb, text) FROM anon;
REVOKE ALL ON FUNCTION public.ticket_receive(uuid, jsonb, int, text) FROM anon;
REVOKE ALL ON FUNCTION public.ticket_decide(uuid, text, text, text, jsonb, int, text) FROM anon;
REVOKE ALL ON FUNCTION public.ticket_link_set(uuid, text, text) FROM anon;
REVOKE ALL ON FUNCTION public.ticket_void(uuid, text, text) FROM anon;

GRANT EXECUTE ON FUNCTION public.ticket_issue(jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ticket_receive(uuid, jsonb, int, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ticket_decide(uuid, text, text, text, jsonb, int, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ticket_link_set(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ticket_void(uuid, text, text) TO authenticated;

-- Close the ticket_to_json read hole and keep helpers off authenticated.
-- Default privileges (and PUBLIC) would otherwise let any signed-in supplier
-- call SECURITY DEFINER ticket_to_json(uuid) and read another plant's ticket.
REVOKE EXECUTE ON FUNCTION public.ticket_to_json(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ticket_actor() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ticket_find_replay(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ticket_flag(text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ticket_json_num(jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ticket_merge_rule_row(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ticket_status_allowed(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.concrete_ticket_touch() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.concrete_ticket_events_immutable() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.concrete_ticket_set_unlink() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
