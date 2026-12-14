-- E-ticket upgrade: SP 763520 fields, asphalt/aggregate, packages, paper fallback.
-- Safe to rerun. Does nothing if concrete_tickets is missing (run 20261209 first).
-- Weights stored to 0.01. Missing required data is a warning, not a hard block.

DO $$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN
    RAISE NOTICE 'concrete_tickets is missing; run 20261209_concrete_tickets.sql first';
    RETURN;
  END IF;

  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS contract_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS contractor_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS job_location TEXT NOT NULL DEFAULT '';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS weighmaster_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS weighmaster_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS material_type TEXT NOT NULL DEFAULT '';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS material_kind TEXT NOT NULL DEFAULT 'concrete';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS item_no TEXT NOT NULL DEFAULT '';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS hauler_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS usdot_no TEXT NOT NULL DEFAULT '';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS legal_gvw NUMERIC(12, 2);
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS gross_wt NUMERIC(12, 2);
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS net_wt NUMERIC(12, 2);
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS tare_wt NUMERIC(12, 2);
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS daily_running_total NUMERIC(12, 2);
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS weight_unit TEXT NOT NULL DEFAULT 'ton';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS waste_qty NUMERIC(12, 2);
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS is_calibration BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS pay_items JSONB NOT NULL DEFAULT '[]'::jsonb;
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS delivered_qty NUMERIC(12, 2);
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS paper_fallback BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS paper_fallback_reason TEXT NOT NULL DEFAULT '';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS truck_marked BOOLEAN;
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS truck_no_observed TEXT NOT NULL DEFAULT '';
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS package_id UUID;
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS original_ticket_id UUID;
  ALTER TABLE public.concrete_tickets ADD COLUMN IF NOT EXISTS reissue_no INT NOT NULL DEFAULT 0;

  ALTER TABLE public.concrete_tickets DROP CONSTRAINT IF EXISTS concrete_tickets_qty_check;
  ALTER TABLE public.concrete_tickets
    ADD CONSTRAINT concrete_tickets_qty_check CHECK (quantity_cy >= 0);

  ALTER TABLE public.concrete_tickets DROP CONSTRAINT IF EXISTS concrete_tickets_kind_check;
  ALTER TABLE public.concrete_tickets
    ADD CONSTRAINT concrete_tickets_kind_check
    CHECK (material_kind IN ('concrete', 'asphalt', 'aggregate'));

  ALTER TABLE public.concrete_tickets DROP CONSTRAINT IF EXISTS concrete_tickets_weight_unit_check;
  ALTER TABLE public.concrete_tickets
    ADD CONSTRAINT concrete_tickets_weight_unit_check
    CHECK (weight_unit IN ('lb', 'ton', 'cy'));

  ALTER TABLE public.concrete_tickets DROP CONSTRAINT IF EXISTS concrete_tickets_pay_items_len;
  ALTER TABLE public.concrete_tickets
    ADD CONSTRAINT concrete_tickets_pay_items_len
    CHECK (jsonb_typeof(pay_items) = 'array' AND jsonb_array_length(pay_items) <= 3);

  CREATE INDEX IF NOT EXISTS concrete_tickets_kind_idx ON public.concrete_tickets (material_kind);
  CREATE INDEX IF NOT EXISTS concrete_tickets_package_idx ON public.concrete_tickets (package_id);
  CREATE INDEX IF NOT EXISTS concrete_tickets_original_idx ON public.concrete_tickets (original_ticket_id);
END $$;

CREATE TABLE IF NOT EXISTS public.ticket_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract TEXT NOT NULL DEFAULT '',
  package_date DATE NOT NULL,
  material_kind TEXT NOT NULL DEFAULT '',
  plant TEXT NOT NULL DEFAULT '',
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'concrete_tickets_package_fk') THEN
    ALTER TABLE public.concrete_tickets
      ADD CONSTRAINT concrete_tickets_package_fk
      FOREIGN KEY (package_id) REFERENCES public.ticket_packages(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'concrete_tickets_original_fk') THEN
    ALTER TABLE public.concrete_tickets
      ADD CONSTRAINT concrete_tickets_original_fk
      FOREIGN KEY (original_ticket_id) REFERENCES public.concrete_tickets(id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ticket_packages_contract_date_idx
  ON public.ticket_packages (contract, package_date);

ALTER TABLE public.ticket_packages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ticket_packages FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.ticket_packages TO authenticated;

DROP POLICY IF EXISTS ticket_packages_staff_select ON public.ticket_packages;
CREATE POLICY ticket_packages_staff_select ON public.ticket_packages
  FOR SELECT TO authenticated
  USING (public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));

DROP POLICY IF EXISTS ticket_packages_staff_insert ON public.ticket_packages;
CREATE POLICY ticket_packages_staff_insert ON public.ticket_packages
  FOR INSERT TO authenticated
  WITH CHECK (public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));

DROP POLICY IF EXISTS ticket_packages_staff_update ON public.ticket_packages;
CREATE POLICY ticket_packages_staff_update ON public.ticket_packages
  FOR UPDATE TO authenticated
  USING (public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete'))
  WITH CHECK (public.st_current_role() IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));

CREATE OR REPLACE FUNCTION public.ticket_round_ton(p numeric)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE WHEN p IS NULL THEN NULL ELSE ROUND(p, 2) END;
$$;

CREATE OR REPLACE FUNCTION public.ticket_apply_spec_fields(p_id uuid, p_payload jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v jsonb := COALESCE(p_payload, '{}'::jsonb);
  v_kind text;
  v_items jsonb;
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN RETURN; END IF;
  IF p_id IS NULL THEN RETURN; END IF;
  v_kind := COALESCE(NULLIF(v->>'material_kind', ''), 'concrete');
  IF v_kind NOT IN ('concrete', 'asphalt', 'aggregate') THEN v_kind := 'concrete'; END IF;
  v_items := COALESCE(v->'pay_items', '[]'::jsonb);
  IF jsonb_typeof(v_items) != 'array' THEN v_items := '[]'::jsonb; END IF;
  IF jsonb_array_length(v_items) > 3 THEN
    v_items := (SELECT jsonb_agg(x) FROM (SELECT x FROM jsonb_array_elements(v_items) WITH ORDINALITY AS t(x, n) WHERE n <= 3) s);
  END IF;

  UPDATE public.concrete_tickets SET
    contract_name = COALESCE(NULLIF(v->>'contract_name', ''), contract_name),
    contractor_name = COALESCE(NULLIF(v->>'contractor_name', ''), contractor_name),
    job_location = COALESCE(NULLIF(v->>'job_location', ''), job_location),
    weighmaster_name = COALESCE(NULLIF(v->>'weighmaster_name', ''), weighmaster_name),
    weighmaster_id = COALESCE(NULLIF(v->>'weighmaster_id', ''), weighmaster_id),
    material_type = COALESCE(NULLIF(v->>'material_type', ''), material_type),
    material_kind = v_kind,
    item_no = COALESCE(NULLIF(v->>'item_no', ''), item_no),
    hauler_name = COALESCE(NULLIF(v->>'hauler_name', ''), hauler_name),
    usdot_no = COALESCE(NULLIF(v->>'usdot_no', ''), usdot_no),
    legal_gvw = COALESCE(public.ticket_round_ton(public.ticket_json_num(v, 'legal_gvw')), legal_gvw),
    gross_wt = COALESCE(public.ticket_round_ton(public.ticket_json_num(v, 'gross_wt')), gross_wt),
    net_wt = COALESCE(public.ticket_round_ton(public.ticket_json_num(v, 'net_wt')), net_wt),
    tare_wt = COALESCE(public.ticket_round_ton(public.ticket_json_num(v, 'tare_wt')), tare_wt),
    daily_running_total = COALESCE(public.ticket_round_ton(public.ticket_json_num(v, 'daily_running_total')), daily_running_total),
    weight_unit = COALESCE(NULLIF(v->>'weight_unit', ''), CASE WHEN v_kind = 'concrete' THEN 'cy' ELSE 'ton' END),
    waste_qty = COALESCE(public.ticket_round_ton(public.ticket_json_num(v, 'waste_qty')), waste_qty),
    is_calibration = COALESCE((v->>'is_calibration')::boolean, is_calibration),
    pay_items = CASE WHEN v_items <> '[]'::jsonb THEN v_items ELSE pay_items END,
    delivered_qty = COALESCE(public.ticket_round_ton(public.ticket_json_num(v, 'delivered_qty')), delivered_qty),
    paper_fallback = COALESCE((v->>'paper_fallback')::boolean, paper_fallback),
    paper_fallback_reason = COALESCE(NULLIF(v->>'paper_fallback_reason', ''), paper_fallback_reason),
    truck_marked = COALESCE((v->>'truck_marked')::boolean, truck_marked),
    truck_no_observed = COALESCE(NULLIF(v->>'truck_no_observed', ''), truck_no_observed),
    original_ticket_id = COALESCE(NULLIF(v->>'original_ticket_id', '')::uuid, original_ticket_id)
  WHERE id = p_id;

  IF COALESCE(v->>'paper_fallback', '') IN ('true', 't') OR COALESCE(v->>'source', '') = 'field_photo' THEN
    UPDATE public.concrete_tickets SET
      paper_fallback = true,
      paper_fallback_reason = COALESCE(NULLIF(paper_fallback_reason, ''), NULLIF(v->>'paper_fallback_reason', ''), 'paper / photo fallback')
    WHERE id = p_id;
  END IF;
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
  v_kind text;
  v_missing text := '';
BEGIN
  v_kind := COALESCE(NULLIF(p_row->>'material_kind', ''), 'concrete');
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

  IF v_kind NOT IN ('concrete', 'asphalt', 'aggregate') THEN v_kind := 'concrete'; END IF;

  IF v_stage = 'issue' OR v_stage = 'receive' THEN
    IF COALESCE(p_row->>'ticket_no', '') = '' THEN v_missing := v_missing || 'Ticket Number, '; END IF;
    IF COALESCE(p_row->>'contract', '') = '' THEN v_missing := v_missing || 'Contract Number, '; END IF;
    IF COALESCE(p_row->>'contract_name', '') = '' THEN v_missing := v_missing || 'Contract Name, '; END IF;
    IF COALESCE(p_row->>'contractor_name', '') = '' THEN v_missing := v_missing || 'Contractor Name, '; END IF;
    IF COALESCE(p_row->>'supplier_name', '') = '' THEN v_missing := v_missing || 'Supplier Name, '; END IF;
    IF COALESCE(p_row->>'plant', '') = '' THEN v_missing := v_missing || 'Supplier Plant, '; END IF;
    IF COALESCE(p_row->>'job_location', p_row->>'fa_project', p_row->>'delivery_location_text', '') = '' THEN v_missing := v_missing || 'Job Number (Location), '; END IF;
    IF COALESCE(p_row->>'weighmaster_name', '') = '' THEN v_missing := v_missing || 'Weighmaster Name, '; END IF;
    IF COALESCE(p_row->>'weighmaster_id', '') = '' THEN v_missing := v_missing || 'Weighmaster ID, '; END IF;
    IF COALESCE(p_row->>'mix_design_id', p_row->>'mix_name_raw', p_row->>'mix_name', '') = '' THEN v_missing := v_missing || 'Mix Design ID, '; END IF;
    IF COALESCE(p_row->>'material_type', p_row->>'concrete_class_raw', '') = '' THEN v_missing := v_missing || 'Material Type, '; END IF;
    IF COALESCE(p_row->>'item_no', '') = '' THEN v_missing := v_missing || 'Item No., '; END IF;
    IF COALESCE(p_row->>'load_no', '') = '' THEN v_missing := v_missing || 'Load Number, '; END IF;
    IF COALESCE(p_row->>'truck_no', '') = '' THEN v_missing := v_missing || 'Identifying Vehicle Number, '; END IF;
    IF COALESCE(p_row->>'hauler_name', '') = '' THEN v_missing := v_missing || 'Hauler, '; END IF;
    IF public.ticket_json_num(p_row, 'legal_gvw') IS NULL THEN v_missing := v_missing || 'Legal Gross Vehicle Weight, '; END IF;
    IF COALESCE(p_row->>'ticket_date', p_row->>'batch_at', '') = '' THEN v_missing := v_missing || 'Loading Date, '; END IF;
    IF v_kind = 'concrete' AND public.ticket_json_num(p_row, 'quantity_cy') IS NULL THEN v_missing := v_missing || 'Quantity (cy), '; END IF;
    IF v_kind IN ('asphalt', 'aggregate') THEN
      IF public.ticket_json_num(p_row, 'gross_wt') IS NULL THEN v_missing := v_missing || 'Gross Weight, '; END IF;
      IF public.ticket_json_num(p_row, 'net_wt') IS NULL THEN v_missing := v_missing || 'Net Weight, '; END IF;
      IF public.ticket_json_num(p_row, 'tare_wt') IS NULL THEN v_missing := v_missing || 'Truck Tare Weight, '; END IF;
    END IF;
    IF public.ticket_json_num(p_row, 'daily_running_total') IS NULL THEN v_missing := v_missing || 'Daily Running Total, '; END IF;
    IF v_missing <> '' THEN
      v_missing := regexp_replace(v_missing, ', 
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
$$;, '');
      v_flags := v_flags || public.ticket_flag('MISSING_REQUIRED', 'warn', 'issue', 'Missing required data: ' || v_missing || '. The spec treats loads missing required data as rejectable.', v_missing, NULL);
    END IF;
    IF COALESCE(p_row->>'truck_no', '') = '' THEN
      v_flags := v_flags || public.ticket_flag('TRUCK_BLANK', 'warn', 'issue', 'Identifying vehicle number is blank.', NULL, NULL);
    END IF;
    IF COALESCE(p_row->>'paper_fallback', '') IN ('true', 't') OR COALESCE(p_row->>'source', '') = 'field_photo' THEN
      v_flags := v_flags || public.ticket_flag('PAPER_FALLBACK', 'warn', 'issue', 'Paper / photo fallback. A photo of a paper ticket is not an electronic ticket.', COALESCE(p_row->>'paper_fallback_reason', p_row->>'source'), NULL);
    END IF;
    IF COALESCE(p_row->>'truck_no_observed', '') <> '' AND COALESCE(p_row->>'truck_no', '') <> '' AND p_row->>'truck_no_observed' IS DISTINCT FROM p_row->>'truck_no' THEN
      v_flags := v_flags || public.ticket_flag('TRUCK_MISMATCH', 'warn', 'receive', 'Truck number on the ticket does not match what was recorded at delivery.', p_row->>'truck_no_observed', p_row->>'truck_no');
    END IF;
    IF COALESCE(p_row->>'truck_marked', '') IN ('false', 'f') THEN
      v_flags := v_flags || public.ticket_flag('TRUCK_UNMARKED', 'warn', 'receive', 'Vehicle number is not displayed on the truck.', NULL, NULL);
    END IF;
  END IF;

  IF v_kind <> 'concrete' THEN
    -- Still run unverified-source below? Unverified is inside the concrete issue block.
    -- Apply it here, then skip mix/slump/water/time.
    IF COALESCE(p_row->>'source', '') = 'field_photo' OR p_row->>'supplier_verified' = 'false' THEN
      v_flags := v_flags || public.ticket_flag('UNVERIFIED_SOURCE', 'warn', 'issue', 'This ticket was photographed in the field, not confirmed by the plant.', COALESCE(p_row->>'source', ''), NULL);
    END IF;
    IF COALESCE(p_row->>'ticket_no', '') != '' THEN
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
    RETURN v_flags;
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
  v_kind text;
  v_net numeric;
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

  v_kind := COALESCE(NULLIF(p_payload->>'material_kind', ''), 'concrete');
  IF v_kind NOT IN ('concrete', 'asphalt', 'aggregate') THEN v_kind := 'concrete'; END IF;
  v_qty := public.ticket_json_num(p_payload, 'quantity_cy');
  v_net := public.ticket_json_num(p_payload, 'net_wt');
  IF v_kind = 'concrete' THEN
    IF v_qty IS NULL OR NOT (v_qty > 0) OR v_qty > 100 THEN
      RAISE EXCEPTION 'quantity_cy must be greater than 0 and not above 100';
    END IF;
  ELSE
    IF (v_qty IS NULL OR NOT (v_qty > 0)) AND (v_net IS NULL OR NOT (v_net > 0)) THEN
      RAISE EXCEPTION 'asphalt and aggregate tickets need net weight or quantity';
    END IF;
    IF v_qty IS NULL THEN v_qty := COALESCE(v_net, 0); END IF;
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
      'contract', p_payload->>'contract',
      'contract_name', p_payload->>'contract_name',
      'contractor_name', p_payload->>'contractor_name',
      'supplier_name', p_payload->>'supplier_name',
      'job_location', p_payload->>'job_location',
      'weighmaster_name', p_payload->>'weighmaster_name',
      'weighmaster_id', p_payload->>'weighmaster_id',
      'material_type', COALESCE(p_payload->>'material_type', p_payload->>'concrete_class_raw', p_payload->>'concrete_class'),
      'material_kind', v_kind,
      'item_no', p_payload->>'item_no',
      'hauler_name', p_payload->>'hauler_name',
      'legal_gvw', public.ticket_json_num(p_payload, 'legal_gvw'),
      'gross_wt', public.ticket_json_num(p_payload, 'gross_wt'),
      'net_wt', public.ticket_json_num(p_payload, 'net_wt'),
      'tare_wt', public.ticket_json_num(p_payload, 'tare_wt'),
      'daily_running_total', public.ticket_json_num(p_payload, 'daily_running_total'),
      'load_no', public.ticket_json_num(p_payload, 'load_no'),
      'truck_no', p_payload->>'truck_no',
      'paper_fallback', p_payload->>'paper_fallback',
      'paper_fallback_reason', p_payload->>'paper_fallback_reason',
      'truck_marked', p_payload->>'truck_marked',
      'truck_no_observed', p_payload->>'truck_no_observed'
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
      PERFORM public.ticket_apply_spec_fields(v_id, p_payload);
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
      PERFORM public.ticket_apply_spec_fields(v_id, p_payload);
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
  PERFORM public.ticket_apply_spec_fields(p_ticket_id, p_fields);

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
  PERFORM public.ticket_apply_spec_fields(p_ticket_id, v_fields);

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
CREATE OR REPLACE FUNCTION public.ticket_package_create(
  p_contract text,
  p_date date,
  p_material_kind text,
  p_ticket_ids uuid[],
  p_client_op_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := public.st_current_role();
  v_uid text := public.st_app_user_id();
  v_id uuid := gen_random_uuid();
  v_kind text := COALESCE(NULLIF(p_material_kind, ''), '');
  v_taken int;
  v_count int;
  v_qty numeric := 0;
  v_waste numeric := 0;
  v_accepted numeric := 0;
  v_summary jsonb;
  r record;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin', 'section_admin', 'field', 'lab', 'concrete') THEN
    RAISE EXCEPTION 'Not allowed to build a ticket package';
  END IF;
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'Package date is required';
  END IF;
  IF p_ticket_ids IS NULL OR array_length(p_ticket_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Pick at least one ticket';
  END IF;
  SELECT count(*) INTO v_taken
  FROM public.concrete_tickets
  WHERE id = ANY (p_ticket_ids) AND package_id IS NOT NULL AND status <> 'void';
  IF v_taken > 0 THEN
    RAISE EXCEPTION 'A ticket is already in a package';
  END IF;

  FOR r IN
    SELECT * FROM public.concrete_tickets
    WHERE id = ANY (p_ticket_ids) AND status <> 'void'
  LOOP
    v_count := COALESCE(v_count, 0) + 1;
    IF v_kind = '' THEN v_kind := COALESCE(NULLIF(r.material_kind, ''), 'concrete'); END IF;
    v_qty := v_qty + COALESCE(r.net_wt, r.quantity_cy, 0);
    v_waste := v_waste + COALESCE(r.waste_qty, 0);
    v_accepted := v_accepted + COALESCE(r.accepted_qty_cy, r.delivered_qty, r.net_wt, r.quantity_cy, 0);
  END LOOP;
  IF COALESCE(v_count, 0) = 0 THEN
    RAISE EXCEPTION 'Pick at least one ticket';
  END IF;

  v_summary := jsonb_build_object(
    'ticket_count', v_count,
    'ticket_total', ROUND(v_qty, 2),
    'waste', ROUND(v_waste, 2),
    'correction', 0,
    'revised_total', ROUND(v_qty - v_waste, 2),
    'inspector_package_total', ROUND(v_accepted, 2),
    'difference', ROUND(v_qty - v_waste - v_accepted, 2)
  );

  INSERT INTO public.ticket_packages (
    id, contract, package_date, material_kind, summary, created_by, updated_by
  ) VALUES (
    v_id, COALESCE(p_contract, ''), p_date, v_kind, v_summary, v_uid, v_uid
  );

  UPDATE public.concrete_tickets SET
    package_id = v_id,
    updated_by = v_uid
  WHERE id = ANY (p_ticket_ids) AND status <> 'void' AND package_id IS NULL;

  INSERT INTO public.concrete_ticket_events (
    ticket_id, actor_id, actor_role, event_type, from_status, to_status, detail, client_op_id
  )
  SELECT t.id, v_uid, v_role, 'packaged', t.status, t.status,
         jsonb_build_object('package_id', v_id, 'summary', v_summary),
         CASE WHEN t.id = p_ticket_ids[1] THEN p_client_op_id ELSE NULL END
  FROM public.concrete_tickets t
  WHERE t.package_id = v_id;

  RETURN jsonb_build_object('id', v_id, 'summary', v_summary, 'ticket_ids', p_ticket_ids);
END;
$$;

CREATE OR REPLACE FUNCTION public.ticket_reissue(
  p_ticket_id uuid,
  p_note text,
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
  v_new uuid := gen_random_uuid();
  v_payload jsonb;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin', 'section_admin', 'field', 'lab', 'concrete', 'supplier') THEN
    RAISE EXCEPTION 'Not allowed to reissue a ticket';
  END IF;
  IF public.ticket_find_replay(p_ticket_id, p_client_op_id) THEN
    RETURN public.ticket_to_json(p_ticket_id);
  END IF;
  SELECT * INTO v_row FROM public.concrete_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ticket not found';
  END IF;
  IF v_role = 'supplier' AND v_row.owner_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Ticket not found';
  END IF;
  IF v_row.status IN ('accepted', 'rejected') AND COALESCE(btrim(p_note), '') = '' THEN
    RAISE EXCEPTION 'Accepted or rejected tickets need an engineer notice to reissue';
  END IF;

  v_payload := to_jsonb(v_row)
    || jsonb_build_object(
      'id', v_new,
      'original_ticket_id', v_row.id,
      'reissue_no', COALESCE(v_row.reissue_no, 0) + 1,
      'package_id', NULL,
      'status', 'draft',
      'qr_token', NULL
    );

  INSERT INTO public.concrete_tickets (
    id, owner_id, supplier_name, plant, ticket_no, ticket_date, batch_at,
    truck_no, driver_name, load_no, quantity_cy, job_text, delivery_location_text,
    mix_name_raw, concrete_class_raw, slump_ordered_in, revolutions,
    mix_design_id, mix_snapshot, batch_weights, water_batched_gal, water_withheld_gal,
    source, source_file_path, source_file_sha256, supplier_verified,
    status, flags, created_by, updated_by, original_ticket_id, reissue_no,
    material_kind, material_type, item_no, contract, contract_name, contractor_name,
    job_location, weighmaster_name, weighmaster_id, hauler_name, usdot_no,
    legal_gvw, gross_wt, net_wt, tare_wt, daily_running_total, weight_unit,
    waste_qty, is_calibration, pay_items
  ) VALUES (
    v_new, v_row.owner_id, v_row.supplier_name, v_row.plant,
    v_row.ticket_no || '-R' || (COALESCE(v_row.reissue_no, 0) + 1)::text,
    v_row.ticket_date, v_row.batch_at, v_row.truck_no, v_row.driver_name, v_row.load_no,
    v_row.quantity_cy, v_row.job_text, v_row.delivery_location_text,
    v_row.mix_name_raw, v_row.concrete_class_raw, v_row.slump_ordered_in, v_row.revolutions,
    v_row.mix_design_id, v_row.mix_snapshot, v_row.batch_weights, v_row.water_batched_gal, v_row.water_withheld_gal,
    v_row.source, v_row.source_file_path, v_row.source_file_sha256, v_row.supplier_verified,
    'issued', COALESCE(v_row.flags, '[]'::jsonb), v_uid, v_uid, v_row.id, COALESCE(v_row.reissue_no, 0) + 1,
    v_row.material_kind, v_row.material_type, v_row.item_no, v_row.contract, v_row.contract_name, v_row.contractor_name,
    v_row.job_location, v_row.weighmaster_name, v_row.weighmaster_id, v_row.hauler_name, v_row.usdot_no,
    v_row.legal_gvw, v_row.gross_wt, v_row.net_wt, v_row.tare_wt, v_row.daily_running_total, v_row.weight_unit,
    v_row.waste_qty, v_row.is_calibration, v_row.pay_items
  );

  INSERT INTO public.concrete_ticket_events (
    ticket_id, actor_id, actor_role, event_type, from_status, to_status, detail, client_op_id
  ) VALUES (
    v_row.id, v_uid, v_role, 'reissued', v_row.status, v_row.status,
    jsonb_build_object('new_ticket_id', v_new, 'note', p_note, 'engineer_notice', v_row.status IN ('accepted', 'rejected')),
    p_client_op_id
  );

  INSERT INTO public.concrete_ticket_events (
    ticket_id, actor_id, actor_role, event_type, from_status, to_status, detail
  ) VALUES (
    v_new, v_uid, v_role, 'issued', 'draft', 'issued',
    jsonb_build_object('original_ticket_id', v_row.id, 'note', p_note)
  );

  RETURN public.ticket_to_json(v_new);
END;
$$;

-- Recreate company-scoped supplier views with the new columns.
-- Keep internal_note, read_raw, and rules_snapshot hidden.
DO $$
DECLARE
  v_where text;
  v_company boolean;
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL OR to_regclass('public.concrete_ticket_events') IS NULL THEN RETURN; END IF;
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'concrete_tickets' AND column_name = 'company_id'
  ) INTO v_company;
  IF v_company THEN
    v_where := '(SELECT public.st_current_role()) = ''supplier'' AND company_id <> '''' AND company_id = (SELECT public.st_supplier_company_id())';
  ELSE
    v_where := 'owner_id = public.st_app_user_id() AND public.st_current_role() = ''supplier''';
  END IF;
  DROP VIEW IF EXISTS public.concrete_ticket_events_supplier;
  DROP VIEW IF EXISTS public.concrete_tickets_supplier;
  EXECUTE format($v$
    CREATE VIEW public.concrete_tickets_supplier WITH (security_invoker = false) AS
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
      created_by, updated_by, created_at, updated_at, client_created_at%s,
      contract_name, contractor_name, job_location, weighmaster_name, weighmaster_id,
      material_type, material_kind, item_no, hauler_name, usdot_no,
      legal_gvw, gross_wt, net_wt, tare_wt, daily_running_total, weight_unit,
      waste_qty, is_calibration, pay_items, delivered_qty,
      paper_fallback, paper_fallback_reason, truck_marked, truck_no_observed,
      package_id, original_ticket_id, reissue_no
    FROM public.concrete_tickets
    WHERE %s
  $v$, CASE WHEN v_company THEN ', company_id' ELSE '' END, v_where);
  EXECUTE format($v$
    CREATE VIEW public.concrete_ticket_events_supplier WITH (security_invoker = false) AS
    SELECT e.id, e.ticket_id, e.at, e.device_at, e.actor_id, e.actor_role,
           e.event_type, e.from_status, e.to_status, e.detail, e.client_op_id
    FROM public.concrete_ticket_events e
    JOIN public.concrete_tickets t ON t.id = e.ticket_id
    WHERE %s
  $v$, CASE WHEN v_company
    THEN '(SELECT public.st_current_role()) = ''supplier'' AND t.company_id <> '''' AND t.company_id = (SELECT public.st_supplier_company_id())'
    ELSE 't.owner_id = public.st_app_user_id() AND (SELECT public.st_current_role()) = ''supplier'''
  END);
  REVOKE ALL ON public.concrete_tickets_supplier FROM anon, PUBLIC;
  REVOKE ALL ON public.concrete_ticket_events_supplier FROM anon, PUBLIC;
  GRANT SELECT ON public.concrete_tickets_supplier TO authenticated;
  GRANT SELECT ON public.concrete_ticket_events_supplier TO authenticated;
END $$;

REVOKE ALL ON FUNCTION public.ticket_round_ton(numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ticket_apply_spec_fields(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ticket_package_create(text, date, text, uuid[], text) FROM anon;
REVOKE ALL ON FUNCTION public.ticket_reissue(uuid, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.ticket_package_create(text, date, text, uuid[], text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ticket_reissue(uuid, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
