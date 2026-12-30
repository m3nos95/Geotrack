-- E-Ticketing and Mix Designs bug fixes (2026-12-29).
-- Safe to rerun (idempotent). Does not modify RLS policies or labtrak_shared.
-- Run after 20261209_concrete_tickets.sql, 20261220_eticket_deldot.sql,
-- 20261221_eticket_evaluate_fix.sql, and 20261223_eticket_review_fixes.sql.
-- Fixes:
--   1. Preserve material_kind and weight_unit on save, accept, reject, and re-check.
--   2. Restrict payment packages to accepted, unpackaged tickets matching contract and material kind.
--   3. Void active originals on reissue, block reissues when mix is unapproved, copy rules/pour, and assign unique -R numbers.
--   4. Flag mixes withdrawn after issue at receive/accept stage.
--   5. Check elapsed time even when discharge time is blank (OVER_TIME if past limit, TIME_UNCHECKED warning otherwise).
--   6. Compute accepted_qty_cy from delivered_qty minus waste_qty (clamped to ticket qty).
--   7. Support creating a new pour on Save field data (ticket_receive) and default pour_date.
--   8. Support clearing saved ticket values and pay_items when keys are explicitly sent blank/empty.
--   9. Validate pour contract matches ticket contract on receive and decide.
--  10. Require received/accepted status and prevent overwriting an existing link in ticket_link_set.

--  11. Accept only Concrete and Hot Mix ('asphalt') for new or updated e-tickets.
--      The existing CHECK constraint is unchanged so previously stored rows remain readable.

DO $guard$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN
    RAISE NOTICE 'concrete_tickets is missing; skipping 20261229_eticket_mix_fixes';
    RETURN;
  END IF;
END $guard$;

DO $wrap$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN RETURN; END IF;
  EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.ticket_apply_spec_fields(p_id uuid, p_payload jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v jsonb := COALESCE(p_payload, '{}'::jsonb);
  v_existing_kind text;
  v_existing_unit text;
  v_req_kind text;
  v_kind text;
  v_unit text;
  v_items jsonb;
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN RETURN; END IF;
  IF p_id IS NULL THEN RETURN; END IF;

  SELECT material_kind, weight_unit
    INTO v_existing_kind, v_existing_unit
    FROM public.concrete_tickets
    WHERE id = p_id;
  IF NOT FOUND THEN RETURN; END IF;

  v_req_kind := NULLIF(btrim(COALESCE(v->>'material_kind', '')), '');
  IF lower(btrim(COALESCE(v_req_kind, ''))) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported')
     OR lower(btrim(COALESCE(v_existing_kind, ''))) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported') THEN
    RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
  END IF;
  IF v_req_kind IN ('concrete', 'asphalt') THEN
    v_kind := v_req_kind;
  ELSE
    v_kind := COALESCE(NULLIF(btrim(COALESCE(v_existing_kind, '')), ''), 'concrete');
    IF v_kind NOT IN ('concrete', 'asphalt') THEN v_kind := 'concrete'; END IF;
  END IF;

  IF NULLIF(btrim(COALESCE(v->>'weight_unit', '')), '') IS NOT NULL THEN
    v_unit := btrim(v->>'weight_unit');
  ELSIF v_req_kind IS NOT NULL AND v_kind IS DISTINCT FROM v_existing_kind THEN
    v_unit := CASE WHEN v_kind = 'concrete' THEN 'cy' ELSE 'ton' END;
  ELSE
    v_unit := COALESCE(NULLIF(btrim(COALESCE(v_existing_unit, '')), ''), CASE WHEN v_kind = 'concrete' THEN 'cy' ELSE 'ton' END);
  END IF;

  v_items := COALESCE(v->'pay_items', '[]'::jsonb);
  IF jsonb_typeof(v_items) != 'array' THEN v_items := '[]'::jsonb; END IF;
  IF jsonb_array_length(v_items) > 3 THEN
    v_items := (SELECT jsonb_agg(x) FROM (SELECT x FROM jsonb_array_elements(v_items) WITH ORDINALITY AS t(x, n) WHERE n <= 3) s);
  END IF;

  UPDATE public.concrete_tickets SET
    contract_name = CASE WHEN v ? 'contract_name' THEN COALESCE(v->>'contract_name', '') ELSE contract_name END,
    contractor_name = COALESCE(NULLIF(v->>'contractor_name', ''), contractor_name),
    job_location = CASE WHEN v ? 'job_location' THEN COALESCE(v->>'job_location', '') ELSE job_location END,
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
    weight_unit = v_unit,
    waste_qty = CASE WHEN v ? 'waste_qty' THEN public.ticket_round_ton(public.ticket_json_num(v, 'waste_qty')) ELSE waste_qty END,
    is_calibration = COALESCE((v->>'is_calibration')::boolean, is_calibration),
    pay_items = CASE WHEN v ? 'pay_items' THEN v_items ELSE pay_items END,
    delivered_qty = CASE WHEN v ? 'delivered_qty' THEN public.ticket_round_ton(public.ticket_json_num(v, 'delivered_qty')) ELSE delivered_qty END,
    paper_fallback = COALESCE((v->>'paper_fallback')::boolean, paper_fallback),
    paper_fallback_reason = COALESCE(NULLIF(v->>'paper_fallback_reason', ''), paper_fallback_reason),
    truck_marked = CASE WHEN v ? 'truck_marked' AND NULLIF(v->>'truck_marked', '') IS NOT NULL THEN (v->>'truck_marked')::boolean ELSE truck_marked END,
    truck_no_observed = CASE WHEN v ? 'truck_no_observed' THEN COALESCE(v->>'truck_no_observed', '') ELSE truck_no_observed END,
    original_ticket_id = COALESCE(NULLIF(v->>'original_ticket_id', '')::uuid, original_ticket_id)
  WHERE id = p_id;

  IF COALESCE(v->>'paper_fallback', '') IN ('true', 't') OR COALESCE(v->>'source', '') = 'field_photo' THEN
    UPDATE public.concrete_tickets SET
      paper_fallback = true,
      paper_fallback_reason = COALESCE(NULLIF(paper_fallback_reason, ''), NULLIF(v->>'paper_fallback_reason', ''), 'paper / photo fallback')
    WHERE id = p_id;
  END IF;
END;
$fn$;
  $sql$;
END $wrap$;

DO $wrap$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN RETURN; END IF;
  EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.ticket_evaluate(p_row jsonb, p_stage text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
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
  v_ref_at timestamptz;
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
  IF lower(btrim(COALESCE(v_kind, ''))) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported') THEN
    RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
  END IF;
  IF v_kind NOT IN ('concrete', 'asphalt') THEN v_kind := 'concrete'; END IF;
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
    IF v_kind = 'concrete' THEN
      IF v_qty IS NULL THEN v_missing := v_missing || 'Quantity (cy), '; END IF;
    ELSE
      IF public.ticket_json_num(p_row, 'gross_wt') IS NULL THEN v_missing := v_missing || 'Gross Weight (tons), '; END IF;
      IF public.ticket_json_num(p_row, 'tare_wt') IS NULL THEN v_missing := v_missing || 'Tare Weight (tons), '; END IF;
      IF public.ticket_json_num(p_row, 'net_wt') IS NULL THEN v_missing := v_missing || 'Net Weight (tons), '; END IF;
    END IF;
    IF v_missing <> '' THEN
      v_flags := v_flags || public.ticket_flag(
        'MISSING_REQUIRED', 'warn', 'issue',
        'Missing required ticket fields: ' || rtrim(v_missing, ', '),
        rtrim(v_missing, ', '), NULL
      );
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
    IF v_stage = 'issue' OR v_stage = 'receive' THEN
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
  END IF;

  IF v_mix_id IS NOT NULL THEN
    SELECT to_jsonb(m) INTO v_mix FROM public.mix_designs m WHERE m.id = v_mix_id;
  END IF;
  IF v_mix IS NULL THEN
    v_mix := p_row->'mix_snapshot';
  END IF;

  IF v_stage = 'issue' OR v_stage = 'receive' THEN
    IF v_mix_id IS NULL AND COALESCE(p_row->>'mix_name_raw', p_row->>'mix_name', '') = '' THEN
      v_flags := v_flags || public.ticket_flag('MIX_NOT_FOUND', 'fail', v_stage, 'No mix is on this ticket.', NULL, NULL);
    ELSIF v_mix IS NULL THEN
      v_flags := v_flags || public.ticket_flag('MIX_NOT_FOUND', 'fail', v_stage, 'That mix is not on file for this plant.', COALESCE(p_row->>'mix_name_raw', p_row->>'mix_name'), NULL);
    ELSIF COALESCE(v_mix->>'status', '') != 'approved' THEN
      v_flags := v_flags || public.ticket_flag('MIX_NOT_APPROVED', 'fail', v_stage, 'This mix is not approved.', COALESCE(v_mix->>'status', ''), 'approved');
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
    IF v_batch IS NOT NULL AND v_max_min IS NOT NULL THEN
      IF v_end IS NOT NULL THEN
        v_mins := EXTRACT(EPOCH FROM (v_end - v_batch)) / 60.0;
        IF v_mins > v_max_min THEN
          v_flags := v_flags || public.ticket_flag('OVER_TIME', 'fail', 'receive', 'Time from batch to discharge is over the limit.', round(v_mins)::text || ' min', v_max_min::text || ' min');
        END IF;
      ELSE
        v_ref_at := COALESCE(
          NULLIF(p_row->>'arrival_at', '')::timestamptz,
          NULLIF(p_row->>'device_at', '')::timestamptz,
          clock_timestamp()
        );
        v_mins := EXTRACT(EPOCH FROM (v_ref_at - v_batch)) / 60.0;
        IF v_mins > v_max_min THEN
          v_flags := v_flags || public.ticket_flag('OVER_TIME', 'fail', 'receive', 'Elapsed time since batching is over the limit (discharge time blank).', round(v_mins)::text || ' min', v_max_min::text || ' min');
        ELSE
          v_flags := v_flags || public.ticket_flag('TIME_UNCHECKED', 'warn', 'receive', 'Discharge time is blank — time limit has not been verified.', NULL, v_max_min::text || ' min');
        END IF;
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
$fn$;
  $sql$;
END $wrap$;

DO $wrap$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN RETURN; END IF;
  IF to_regprocedure('public.st_current_role()') IS NULL THEN RETURN; END IF;
  EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.ticket_issue(p_payload jsonb, p_client_op_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_role text := public.st_current_role();
  v_uid text := public.st_app_user_id();
  v_id uuid;
  v_row public.concrete_tickets%ROWTYPE;
  v_owner text;
  v_mix public.mix_designs%ROWTYPE;
  v_mix_id text;
  v_name text;
  v_rules jsonb;
  v_snapshot jsonb;
  v_flags jsonb;
  v_status text;
  v_from text := 'draft';
  v_tz text;
  v_date date;
  v_time text;
  v_batch timestamptz;
  v_qty numeric;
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
  IF lower(btrim(COALESCE(p_payload->>'material_kind', ''))) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported') THEN
    RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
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

  IF lower(btrim(COALESCE(v_row.material_kind, ''))) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported') THEN
    RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
  END IF;
  v_kind := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'material_kind', '')), ''), NULLIF(btrim(COALESCE(v_row.material_kind, '')), ''), 'concrete');
  IF v_kind NOT IN ('concrete', 'asphalt') THEN v_kind := 'concrete'; END IF;
  v_qty := COALESCE(public.ticket_json_num(p_payload, 'quantity_cy'), v_row.quantity_cy);
  v_net := COALESCE(public.ticket_json_num(p_payload, 'net_wt'), v_row.net_wt);
  IF v_kind = 'concrete' THEN
    IF v_qty IS NULL OR NOT (v_qty > 0) OR v_qty > 100 THEN
      RAISE EXCEPTION 'quantity_cy must be greater than 0 and not above 100';
    END IF;
  ELSE
    IF (v_qty IS NULL OR NOT (v_qty > 0)) AND (v_net IS NULL OR NOT (v_net > 0)) THEN
      RAISE EXCEPTION 'Hot Mix tickets need net weight or quantity';
    END IF;
    IF v_qty IS NULL THEN v_qty := COALESCE(v_net, 0); END IF;
  END IF;

  v_w := COALESCE(p_payload->'batch_weights', v_row.batch_weights, '{}'::jsonb);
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

  v_source := COALESCE(NULLIF(p_payload->>'source', ''), NULLIF(v_row.source, ''), 'manual');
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
    v_owner := COALESCE(NULLIF(p_payload->>'owner_id', ''), v_row.owner_id, '');
  END IF;

  v_mix_id := COALESCE(NULLIF(p_payload->>'mix_design_id', ''), v_row.mix_design_id);
  v_name := COALESCE(NULLIF(p_payload->>'mix_name_raw', ''), NULLIF(p_payload->>'mix_name', ''), v_row.mix_name_raw, '');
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
  END IF;

  IF v_mix.id IS NOT NULL THEN
    v_mix_id := v_mix.id;
    IF v_owner = '' THEN v_owner := v_mix.owner_id; END IF;
  END IF;

  v_rules := public.ticket_effective_rules(v_mix_id, v_owner, COALESCE(NULLIF(p_payload->>'contract', ''), v_row.contract));
  v_tz := COALESCE(NULLIF(v_rules->>'default_timezone', ''), 'America/New_York');
  IF NULLIF(p_payload->>'ticket_date', '') IS NOT NULL THEN
    v_date := (p_payload->>'ticket_date')::date;
  ELSE
    v_date := v_row.ticket_date;
  END IF;
  v_time := NULLIF(p_payload->>'batch_time', '');
  IF NULLIF(p_payload->>'batch_at', '') IS NOT NULL THEN
    v_batch := (p_payload->>'batch_at')::timestamptz;
  ELSIF v_date IS NOT NULL AND v_time IS NOT NULL THEN
    v_batch := (v_date::text || ' ' || v_time)::timestamp AT TIME ZONE v_tz;
  ELSE
    v_batch := v_row.batch_at;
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
      'plant', COALESCE(NULLIF(p_payload->>'plant', ''), v_row.plant, ''),
      'ticket_no', COALESCE(NULLIF(p_payload->>'ticket_no', ''), v_row.ticket_no),
      'ticket_date', v_date,
      'quantity_cy', v_qty,
      'mix_design_id', v_mix_id,
      'mix_name_raw', COALESCE(NULLIF(p_payload->>'mix_name_raw', ''), v_name),
      'concrete_class_raw', COALESCE(NULLIF(p_payload->>'concrete_class_raw', ''), NULLIF(p_payload->>'concrete_class', ''), v_row.concrete_class_raw, ''),
      'required_fc', public.ticket_json_num(p_payload, 'required_fc'),
      'batch_weights', v_w,
      'source', v_source,
      'supplier_verified', COALESCE((p_payload->>'supplier_verified')::boolean, v_row.supplier_verified, v_source != 'field_photo'),
      'mix_snapshot', v_snapshot,
      'rules_snapshot', v_rules,
      'contract', COALESCE(NULLIF(p_payload->>'contract', ''), v_row.contract),
      'contract_name', COALESCE(NULLIF(p_payload->>'contract_name', ''), v_row.contract_name),
      'contractor_name', COALESCE(NULLIF(p_payload->>'contractor_name', ''), v_row.contractor_name),
      'supplier_name', COALESCE(NULLIF(p_payload->>'supplier_name', ''), v_row.supplier_name),
      'job_location', COALESCE(NULLIF(p_payload->>'job_location', ''), v_row.job_location),
      'weighmaster_name', COALESCE(NULLIF(p_payload->>'weighmaster_name', ''), v_row.weighmaster_name),
      'weighmaster_id', COALESCE(NULLIF(p_payload->>'weighmaster_id', ''), v_row.weighmaster_id),
      'material_type', COALESCE(NULLIF(p_payload->>'material_type', ''), NULLIF(p_payload->>'concrete_class_raw', ''), NULLIF(p_payload->>'concrete_class', ''), v_row.material_type),
      'material_kind', v_kind,
      'item_no', COALESCE(NULLIF(p_payload->>'item_no', ''), v_row.item_no),
      'hauler_name', COALESCE(NULLIF(p_payload->>'hauler_name', ''), v_row.hauler_name),
      'legal_gvw', COALESCE(public.ticket_json_num(p_payload, 'legal_gvw'), v_row.legal_gvw),
      'gross_wt', COALESCE(public.ticket_json_num(p_payload, 'gross_wt'), v_row.gross_wt),
      'net_wt', v_net,
      'tare_wt', COALESCE(public.ticket_json_num(p_payload, 'tare_wt'), v_row.tare_wt),
      'daily_running_total', COALESCE(public.ticket_json_num(p_payload, 'daily_running_total'), v_row.daily_running_total),
      'load_no', COALESCE(public.ticket_json_num(p_payload, 'load_no'), v_row.load_no),
      'truck_no', COALESCE(NULLIF(p_payload->>'truck_no', ''), v_row.truck_no),
      'paper_fallback', COALESCE(p_payload->>'paper_fallback', v_row.paper_fallback::text),
      'paper_fallback_reason', COALESCE(NULLIF(p_payload->>'paper_fallback_reason', ''), v_row.paper_fallback_reason),
      'truck_marked', COALESCE(p_payload->>'truck_marked', v_row.truck_marked::text),
      'truck_no_observed', COALESCE(NULLIF(p_payload->>'truck_no_observed', ''), v_row.truck_no_observed)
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
        id, owner_id, contract, supplier_name, plant, ticket_no, ticket_date, batch_at,
        truck_no, driver_name, load_no, quantity_cy, job_text, delivery_location_text,
        mix_name_raw, concrete_class_raw, slump_ordered_in, revolutions,
        mix_design_id, mix_snapshot, batch_weights, water_batched_gal, water_withheld_gal,
        source, source_file_path, source_file_sha256, read_raw, supplier_verified,
        status, flags, rules_snapshot, created_by, updated_by, client_created_at
      ) VALUES (
        v_id, v_owner,
        COALESCE(p_payload->>'contract', ''),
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
      PERFORM public.ticket_apply_spec_fields(v_id, p_payload || jsonb_build_object('material_kind', v_kind));
    ELSE
      IF NOT public.ticket_status_allowed(v_from, v_status, v_role) AND NOT (v_from = 'blocked' AND v_status = 'blocked') THEN
        RAISE EXCEPTION 'Illegal status move: % to %', v_from, v_status;
      END IF;
      UPDATE public.concrete_tickets SET
        owner_id = CASE WHEN v_role = 'supplier' THEN owner_id ELSE v_owner END,
        contract = COALESCE(NULLIF(p_payload->>'contract', ''), contract),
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
      PERFORM public.ticket_apply_spec_fields(v_id, p_payload || jsonb_build_object('material_kind', v_kind));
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
$fn$;
  $sql$;
END $wrap$;

DO $wrap$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN RETURN; END IF;
  IF to_regprocedure('public.st_current_role()') IS NULL THEN RETURN; END IF;
  EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.ticket_receive(
  p_ticket_id uuid,
  p_fields jsonb,
  p_expected_version int,
  p_client_op_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_role text := public.st_current_role();
  v_uid text := public.st_app_user_id();
  v_row public.concrete_tickets%ROWTYPE;
  v_fields jsonb := COALESCE(p_fields, '{}'::jsonb);
  v_flags jsonb;
  v_merged jsonb;
  v_pour_id uuid;
  v_pour_contract text;
  v_eff_contract text;
  v_eff_kind text;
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

  IF lower(btrim(COALESCE(v_fields->>'material_kind', ''))) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported')
     OR lower(btrim(COALESCE(v_row.material_kind, ''))) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported') THEN
    RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
  END IF;
  v_eff_kind := COALESCE(NULLIF(btrim(COALESCE(v_fields->>'material_kind', '')), ''), NULLIF(btrim(COALESCE(v_row.material_kind, '')), ''), 'concrete');
  IF v_eff_kind NOT IN ('concrete', 'asphalt') THEN v_eff_kind := 'concrete'; END IF;
  v_eff_contract := CASE WHEN v_fields ? 'contract' THEN COALESCE(btrim(v_fields->>'contract'), '') ELSE COALESCE(btrim(v_row.contract), '') END;

  IF v_fields ? 'pour_id' THEN
    v_pour_id := NULLIF(btrim(COALESCE(v_fields->>'pour_id', '')), '')::uuid;
  ELSE
    v_pour_id := v_row.pour_id;
  END IF;

  IF v_pour_id IS NOT NULL THEN
    SELECT contract INTO v_pour_contract FROM public.concrete_pours WHERE id = v_pour_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected pour not found';
    END IF;
    IF COALESCE(btrim(v_pour_contract), '') <> '' AND v_eff_contract <> ''
       AND lower(btrim(v_pour_contract)) <> lower(v_eff_contract) THEN
      RAISE EXCEPTION 'Selected pour belongs to a different contract';
    END IF;
  ELSIF COALESCE(NULLIF(btrim(COALESCE(v_fields->>'pour_location', '')), ''), '') <> '' THEN
    INSERT INTO public.concrete_pours (
      contract, fa_project, pour_location, structure, pour_date,
      pay_item_code, pay_item_desc, planned_qty_cy, created_by, updated_by
    ) VALUES (
      v_eff_contract,
      CASE WHEN v_fields ? 'fa_project' THEN COALESCE(v_fields->>'fa_project', '') ELSE COALESCE(v_row.fa_project, '') END,
      btrim(v_fields->>'pour_location'),
      COALESCE(v_fields->>'structure', ''),
      COALESCE(NULLIF(v_fields->>'pour_date', '')::date, v_row.ticket_date, CURRENT_DATE),
      COALESCE(v_fields->>'pay_item_code', ''),
      COALESCE(v_fields->>'pay_item_desc', ''),
      public.ticket_json_num(v_fields, 'planned_qty_cy'),
      v_uid, v_uid
    ) RETURNING id INTO v_pour_id;
  END IF;

  v_merged := to_jsonb(v_row)
    || v_fields
    || jsonb_build_object(
      'material_kind', v_eff_kind,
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

  UPDATE public.concrete_tickets SET
    contract = CASE WHEN v_fields ? 'contract' THEN COALESCE(v_fields->>'contract', '') ELSE contract END,
    fa_project = CASE WHEN v_fields ? 'fa_project' THEN COALESCE(v_fields->>'fa_project', '') ELSE fa_project END,
    pour_id = v_pour_id,
    arrival_at = CASE WHEN v_fields ? 'arrival_at' THEN NULLIF(v_fields->>'arrival_at', '')::timestamptz ELSE arrival_at END,
    discharge_start_at = CASE WHEN v_fields ? 'discharge_start_at' THEN NULLIF(v_fields->>'discharge_start_at', '')::timestamptz ELSE discharge_start_at END,
    discharge_end_at = CASE WHEN v_fields ? 'discharge_end_at' THEN NULLIF(v_fields->>'discharge_end_at', '')::timestamptz ELSE discharge_end_at END,
    water_added_gal = CASE WHEN v_fields ? 'water_added_gal' THEN public.ticket_json_num(v_fields, 'water_added_gal') ELSE water_added_gal END,
    slump_in = CASE WHEN v_fields ? 'slump_in' THEN public.ticket_json_num(v_fields, 'slump_in') ELSE slump_in END,
    air_pct = CASE WHEN v_fields ? 'air_pct' THEN public.ticket_json_num(v_fields, 'air_pct') ELSE air_pct END,
    conc_temp_f = CASE WHEN v_fields ? 'conc_temp_f' THEN public.ticket_json_num(v_fields, 'conc_temp_f') ELSE conc_temp_f END,
    amb_temp_f = CASE WHEN v_fields ? 'amb_temp_f' THEN public.ticket_json_num(v_fields, 'amb_temp_f') ELSE amb_temp_f END,
    unit_weight_pcf = CASE WHEN v_fields ? 'unit_weight_pcf' THEN public.ticket_json_num(v_fields, 'unit_weight_pcf') ELSE unit_weight_pcf END,
    gps_coordinates = CASE WHEN v_fields ? 'gps_coordinates' THEN COALESCE(v_fields->>'gps_coordinates', '') ELSE gps_coordinates END,
    revolutions = CASE WHEN v_fields ? 'revolutions' THEN public.ticket_json_num(v_fields, 'revolutions')::int ELSE revolutions END,
    received_by = v_uid,
    received_at = NOW(),
    status = 'received',
    flags = v_flags,
    updated_by = v_uid
  WHERE id = p_ticket_id;
  PERFORM public.ticket_apply_spec_fields(p_ticket_id, v_fields);

  INSERT INTO public.concrete_ticket_events (
    ticket_id, device_at, actor_id, actor_role, event_type, from_status, to_status, detail, client_op_id
  ) VALUES (
    p_ticket_id,
    NULLIF(v_fields->>'device_at', '')::timestamptz,
    v_uid, v_role, 'received', v_row.status, 'received',
    jsonb_build_object('flags', v_flags, 'pour_id', v_pour_id),
    p_client_op_id
  );

  RETURN public.ticket_to_json(p_ticket_id);
END;
$fn$;
  $sql$;
END $wrap$;

DO $wrap$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN RETURN; END IF;
  IF to_regprocedure('public.st_current_role()') IS NULL THEN RETURN; END IF;
  EXECUTE $sql$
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
AS $fn$
DECLARE
  v_role text := public.st_current_role();
  v_uid text := public.st_app_user_id();
  v_row public.concrete_tickets%ROWTYPE;
  v_to text;
  v_from text;
  v_pour_id uuid;
  v_pour_contract text;
  v_eff_contract text;
  v_eff_kind text;
  v_rules jsonb;
  v_reasons jsonb;
  v_has_fail boolean;
  v_base_qty numeric;
  v_waste numeric;
  v_cap_qty numeric;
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

  IF lower(btrim(COALESCE(v_fields->>'material_kind', ''))) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported')
     OR lower(btrim(COALESCE(v_row.material_kind, ''))) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported') THEN
    RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
  END IF;
  v_eff_kind := COALESCE(NULLIF(btrim(COALESCE(v_fields->>'material_kind', '')), ''), NULLIF(btrim(COALESCE(v_row.material_kind, '')), ''), 'concrete');
  IF v_eff_kind NOT IN ('concrete', 'asphalt') THEN v_eff_kind := 'concrete'; END IF;
  v_eff_contract := CASE WHEN v_fields ? 'contract' THEN COALESCE(btrim(v_fields->>'contract'), '') ELSE COALESCE(btrim(v_row.contract), '') END;

  v_merged := to_jsonb(v_row)
    || v_fields
    || jsonb_build_object(
      'material_kind', v_eff_kind,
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

  IF v_fields ? 'id' OR v_fields ? 'pour_id' THEN
    v_pour_id := COALESCE(NULLIF(btrim(COALESCE(v_fields->>'id', '')), '')::uuid, NULLIF(btrim(COALESCE(v_fields->>'pour_id', '')), '')::uuid);
  ELSE
    v_pour_id := v_row.pour_id;
  END IF;

  IF v_pour_id IS NOT NULL THEN
    SELECT contract INTO v_pour_contract FROM public.concrete_pours WHERE id = v_pour_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected pour not found';
    END IF;
    IF COALESCE(btrim(v_pour_contract), '') <> '' AND v_eff_contract <> ''
       AND lower(btrim(v_pour_contract)) <> lower(v_eff_contract) THEN
      RAISE EXCEPTION 'Selected pour belongs to a different contract';
    END IF;
  ELSIF COALESCE(NULLIF(btrim(COALESCE(v_fields->>'pour_location', '')), ''), '') <> '' THEN
    INSERT INTO public.concrete_pours (
      contract, fa_project, pour_location, structure, pour_date,
      pay_item_code, pay_item_desc, planned_qty_cy, created_by, updated_by
    ) VALUES (
      v_eff_contract,
      CASE WHEN v_fields ? 'fa_project' THEN COALESCE(v_fields->>'fa_project', '') ELSE COALESCE(v_row.fa_project, '') END,
      btrim(v_fields->>'pour_location'),
      COALESCE(v_fields->>'structure', ''),
      COALESCE(NULLIF(v_fields->>'pour_date', '')::date, v_row.ticket_date, CURRENT_DATE),
      COALESCE(v_fields->>'pay_item_code', ''),
      COALESCE(v_fields->>'pay_item_desc', ''),
      public.ticket_json_num(v_fields, 'planned_qty_cy'),
      v_uid, v_uid
    ) RETURNING id INTO v_pour_id;
  END IF;

  v_base_qty := COALESCE(
    CASE WHEN v_fields ? 'delivered_qty' THEN public.ticket_json_num(v_fields, 'delivered_qty') ELSE v_row.delivered_qty END,
    v_row.net_wt,
    v_row.quantity_cy
  );
  v_waste := GREATEST(COALESCE(
    CASE WHEN v_fields ? 'waste_qty' THEN public.ticket_json_num(v_fields, 'waste_qty') ELSE v_row.waste_qty END,
    0
  ), 0);
  v_qty := COALESCE(
    public.ticket_json_num(v_fields, 'accepted_qty_cy'),
    CASE WHEN v_base_qty IS NOT NULL THEN GREATEST(ROUND(v_base_qty - v_waste, 2), 0) ELSE NULL END
  );
  v_cap_qty := COALESCE(v_row.net_wt, v_row.quantity_cy);
  IF v_to = 'accepted' AND v_qty IS NOT NULL AND v_cap_qty IS NOT NULL AND v_qty > v_cap_qty THEN
    v_qty := v_cap_qty;
  END IF;

  UPDATE public.concrete_tickets SET
    status = v_to,
    decision_reason_code = COALESCE(p_reason_code, ''),
    decision_note = COALESCE(p_note, ''),
    decided_by = v_uid,
    decided_at = NOW(),
    pour_id = v_pour_id,
    contract = CASE WHEN v_fields ? 'contract' THEN COALESCE(v_fields->>'contract', '') ELSE contract END,
    fa_project = CASE WHEN v_fields ? 'fa_project' THEN COALESCE(v_fields->>'fa_project', '') ELSE fa_project END,
    arrival_at = CASE WHEN v_fields ? 'arrival_at' THEN NULLIF(v_fields->>'arrival_at', '')::timestamptz ELSE arrival_at END,
    discharge_start_at = CASE WHEN v_fields ? 'discharge_start_at' THEN NULLIF(v_fields->>'discharge_start_at', '')::timestamptz ELSE discharge_start_at END,
    discharge_end_at = CASE WHEN v_fields ? 'discharge_end_at' THEN NULLIF(v_fields->>'discharge_end_at', '')::timestamptz ELSE discharge_end_at END,
    water_added_gal = CASE WHEN v_fields ? 'water_added_gal' THEN public.ticket_json_num(v_fields, 'water_added_gal') ELSE water_added_gal END,
    slump_in = CASE WHEN v_fields ? 'slump_in' THEN public.ticket_json_num(v_fields, 'slump_in') ELSE slump_in END,
    air_pct = CASE WHEN v_fields ? 'air_pct' THEN public.ticket_json_num(v_fields, 'air_pct') ELSE air_pct END,
    conc_temp_f = CASE WHEN v_fields ? 'conc_temp_f' THEN public.ticket_json_num(v_fields, 'conc_temp_f') ELSE conc_temp_f END,
    amb_temp_f = CASE WHEN v_fields ? 'amb_temp_f' THEN public.ticket_json_num(v_fields, 'amb_temp_f') ELSE amb_temp_f END,
    unit_weight_pcf = CASE WHEN v_fields ? 'unit_weight_pcf' THEN public.ticket_json_num(v_fields, 'unit_weight_pcf') ELSE unit_weight_pcf END,
    gps_coordinates = CASE WHEN v_fields ? 'gps_coordinates' THEN COALESCE(v_fields->>'gps_coordinates', '') ELSE gps_coordinates END,
    revolutions = CASE WHEN v_fields ? 'revolutions' THEN public.ticket_json_num(v_fields, 'revolutions')::int ELSE revolutions END,
    received_by = CASE WHEN v_from = 'issued' THEN v_uid ELSE received_by END,
    received_at = CASE WHEN v_from = 'issued' THEN NOW() ELSE received_at END,
    flags = COALESCE(v_flags, flags),
    accepted_qty_cy = CASE WHEN v_to = 'accepted' THEN v_qty ELSE NULL END,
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
$fn$;
  $sql$;
END $wrap$;

DO $wrap$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN RETURN; END IF;
  IF to_regprocedure('public.st_current_role()') IS NULL THEN RETURN; END IF;
  EXECUTE $sql$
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
AS $fn$
DECLARE
  v_role text := public.st_current_role();
  v_uid text := public.st_app_user_id();
  v_id uuid := gen_random_uuid();
  v_kind text := COALESCE(NULLIF(btrim(COALESCE(p_material_kind, '')), ''), '');
  v_contract text := COALESCE(btrim(COALESCE(p_contract, '')), '');
  v_taken int;
  v_bad_status int;
  v_found int;
  v_bad_contract int;
  v_bad_kind int;
  v_count int := 0;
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

  SELECT count(*) INTO v_found
  FROM public.concrete_tickets
  WHERE id = ANY (p_ticket_ids);
  IF v_found = 0 THEN
    RAISE EXCEPTION 'Pick at least one ticket';
  END IF;
  IF lower(v_kind) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported') OR EXISTS (
    SELECT 1 FROM public.concrete_tickets
    WHERE id = ANY (p_ticket_ids) AND lower(btrim(COALESCE(material_kind, ''))) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported')
  ) THEN
    RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
  END IF;

  SELECT count(*) INTO v_taken
  FROM public.concrete_tickets
  WHERE id = ANY (p_ticket_ids) AND package_id IS NOT NULL;
  IF v_taken > 0 THEN
    RAISE EXCEPTION 'A ticket is already in a package';
  END IF;

  SELECT count(*) INTO v_bad_status
  FROM public.concrete_tickets
  WHERE id = ANY (p_ticket_ids) AND status IS DISTINCT FROM 'accepted';
  IF v_bad_status > 0 THEN
    RAISE EXCEPTION 'Only accepted tickets can be added to a payment package';
  END IF;

  IF v_contract <> '' THEN
    SELECT count(*) INTO v_bad_contract
    FROM public.concrete_tickets
    WHERE id = ANY (p_ticket_ids)
      AND COALESCE(btrim(contract), '') <> ''
      AND lower(btrim(contract)) <> lower(v_contract);
    IF v_bad_contract > 0 THEN
      RAISE EXCEPTION 'All tickets in a payment package must belong to the same contract';
    END IF;
  END IF;

  IF v_kind <> '' THEN
    SELECT count(*) INTO v_bad_kind
    FROM public.concrete_tickets
    WHERE id = ANY (p_ticket_ids)
      AND COALESCE(NULLIF(btrim(material_kind), ''), 'concrete') <> v_kind;
    IF v_bad_kind > 0 THEN
      RAISE EXCEPTION 'All tickets in a payment package must have the same material type';
    END IF;
  END IF;

  FOR r IN
    SELECT * FROM public.concrete_tickets
    WHERE id = ANY (p_ticket_ids) AND status = 'accepted' AND package_id IS NULL
    FOR UPDATE
  LOOP
    v_count := v_count + 1;
    IF v_kind = '' THEN v_kind := COALESCE(NULLIF(btrim(r.material_kind), ''), 'concrete'); END IF;
    v_qty := v_qty + COALESCE(r.net_wt, r.quantity_cy, 0);
    v_waste := v_waste + COALESCE(r.waste_qty, 0);
    v_accepted := v_accepted + COALESCE(r.accepted_qty_cy, r.delivered_qty, r.net_wt, r.quantity_cy, 0);
  END LOOP;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'Pick at least one accepted ticket';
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
    v_id, v_contract, p_date, v_kind, v_summary, v_uid, v_uid
  );

  UPDATE public.concrete_tickets SET
    package_id = v_id,
    updated_by = v_uid
  WHERE id = ANY (p_ticket_ids) AND status = 'accepted' AND package_id IS NULL;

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
$fn$;
  $sql$;
END $wrap$;

DO $wrap$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN RETURN; END IF;
  IF to_regprocedure('public.st_current_role()') IS NULL THEN RETURN; END IF;
  EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.ticket_reissue(
  p_ticket_id uuid,
  p_note text,
  p_client_op_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_role text := public.st_current_role();
  v_uid text := public.st_app_user_id();
  v_row public.concrete_tickets%ROWTYPE;
  v_new uuid := gen_random_uuid();
  v_root_id uuid;
  v_base_no text;
  v_next_reissue int;
  v_payload jsonb;
  v_flags jsonb;
  v_rules jsonb;
  v_new_status text := 'issued';
  v_orig_next_status text;
  v_verified boolean;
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
  IF lower(btrim(COALESCE(v_row.material_kind, ''))) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported') THEN
    RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
  END IF;
  IF v_row.status = 'void' THEN
    RAISE EXCEPTION 'Cannot reissue a void ticket';
  END IF;
  IF v_row.package_id IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot reissue a ticket that is already in a payment package';
  END IF;
  IF v_row.status IN ('accepted', 'rejected') AND COALESCE(btrim(p_note), '') = '' THEN
    RAISE EXCEPTION 'Accepted or rejected tickets need an engineer notice to reissue';
  END IF;

  v_root_id := COALESCE(v_row.original_ticket_id, v_row.id);
  v_base_no := regexp_replace(COALESCE(v_row.ticket_no, ''), '-R[0-9]+$', '');
  SELECT COALESCE(MAX(reissue_no), COALESCE(v_row.reissue_no, 0)) + 1
    INTO v_next_reissue
    FROM public.concrete_tickets
    WHERE id = v_root_id OR original_ticket_id = v_root_id;

  v_verified := (v_role = 'supplier');
  v_rules := COALESCE(v_row.rules_snapshot, public.ticket_effective_rules(v_row.mix_design_id, v_row.owner_id, v_row.contract));

  INSERT INTO public.concrete_tickets (
    id, owner_id, supplier_name, plant, ticket_no, ticket_date, batch_at,
    truck_no, driver_name, load_no, quantity_cy, job_text, delivery_location_text,
    mix_name_raw, concrete_class_raw, slump_ordered_in, revolutions,
    mix_design_id, mix_snapshot, batch_weights, water_batched_gal, water_withheld_gal,
    source, source_file_path, source_file_sha256, supplier_verified,
    status, flags, rules_snapshot, pour_id, created_by, updated_by, original_ticket_id, reissue_no,
    material_kind, material_type, item_no, contract, contract_name, contractor_name,
    job_location, weighmaster_name, weighmaster_id, hauler_name, usdot_no,
    legal_gvw, gross_wt, net_wt, tare_wt, daily_running_total, weight_unit,
    waste_qty, is_calibration, pay_items, delivered_qty,
    arrival_at, discharge_start_at, discharge_end_at
  ) VALUES (
    v_new, v_row.owner_id, v_row.supplier_name, v_row.plant,
    v_base_no || '-R' || v_next_reissue::text,
    v_row.ticket_date, v_row.batch_at, v_row.truck_no, v_row.driver_name, v_row.load_no,
    v_row.quantity_cy, v_row.job_text, v_row.delivery_location_text,
    v_row.mix_name_raw, v_row.concrete_class_raw, v_row.slump_ordered_in, v_row.revolutions,
    v_row.mix_design_id, v_row.mix_snapshot, v_row.batch_weights, v_row.water_batched_gal, v_row.water_withheld_gal,
    v_row.source, v_row.source_file_path, v_row.source_file_sha256, v_verified,
    'issued', '[]'::jsonb, v_rules, v_row.pour_id, v_uid, v_uid, v_root_id, v_next_reissue,
    v_row.material_kind, v_row.material_type, v_row.item_no, v_row.contract, v_row.contract_name, v_row.contractor_name,
    v_row.job_location, v_row.weighmaster_name, v_row.weighmaster_id, v_row.hauler_name, v_row.usdot_no,
    v_row.legal_gvw, v_row.gross_wt, v_row.net_wt, v_row.tare_wt, v_row.daily_running_total, v_row.weight_unit,
    NULL, v_row.is_calibration, '[]'::jsonb, NULL,
    NULL, NULL, NULL
  );

  SELECT to_jsonb(t.*) INTO v_payload FROM public.concrete_tickets t WHERE t.id = v_new;
  v_flags := public.ticket_evaluate(COALESCE(v_payload, '{}'::jsonb), 'issue');
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(v_flags, '[]'::jsonb)) f
    WHERE f->>'code' IN ('MIX_NOT_FOUND', 'MIX_NOT_APPROVED')
  ) AND COALESCE(v_rules->>'unapproved_mix_action', 'block') = 'block' THEN
    v_new_status := 'blocked';
  END IF;

  UPDATE public.concrete_tickets SET
    status = v_new_status,
    flags = COALESCE(v_flags, '[]'::jsonb)
  WHERE id = v_new;

  v_orig_next_status := CASE WHEN v_row.status = 'rejected' THEN 'rejected' ELSE 'void' END;
  IF v_orig_next_status = 'void' THEN
    UPDATE public.concrete_tickets SET
      status = 'void',
      updated_by = v_uid
    WHERE id = v_row.id;
  END IF;

  INSERT INTO public.concrete_ticket_events (
    ticket_id, actor_id, actor_role, event_type, from_status, to_status, detail, client_op_id
  ) VALUES (
    v_row.id, v_uid, v_role, 'reissued', v_row.status, v_orig_next_status,
    jsonb_build_object('new_ticket_id', v_new, 'note', p_note, 'engineer_notice', v_row.status IN ('accepted', 'rejected')),
    p_client_op_id
  );

  INSERT INTO public.concrete_ticket_events (
    ticket_id, actor_id, actor_role, event_type, from_status, to_status, detail
  ) VALUES (
    v_new, v_uid, v_role,
    CASE WHEN v_new_status = 'blocked' THEN 'blocked' ELSE 'issued' END,
    'draft', v_new_status,
    jsonb_build_object('original_ticket_id', v_root_id, 'note', p_note, 'flags', v_flags)
  );

  RETURN public.ticket_to_json(v_new);
END;
$fn$;
  $sql$;
END $wrap$;

DO $wrap$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN RETURN; END IF;
  IF to_regprocedure('public.st_current_role()') IS NULL THEN RETURN; END IF;
  EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.ticket_link_set(
  p_ticket_id uuid,
  p_set_id text,
  p_client_op_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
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
  IF lower(btrim(COALESCE(v_row.material_kind, ''))) IN ('aggregate', 'aggregates', 'agg', 'stone', 'gravel', 'sand', 'unsupported') THEN
    RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
  END IF;
  IF v_row.status NOT IN ('issued', 'received', 'accepted') THEN
    RAISE EXCEPTION 'Rejected, void, or blocked tickets cannot be linked to a cylinder set';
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
  IF v_row.set_id IS NOT NULL AND v_row.set_id <> p_set_id THEN
    RAISE EXCEPTION 'Ticket is already linked to cylinder set %', v_row.set_id;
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
$fn$;
  $sql$;
END $wrap$;

-- Keep old stored rows readable; only reject new aggregate rows or changes into aggregate.
DO $material$
DECLARE
  k record;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'concrete_tickets' AND column_name = 'material_kind'
  ) THEN
    EXECUTE $sql$
CREATE OR REPLACE FUNCTION public.ticket_reject_unsupported_material()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $fn$
BEGIN
  IF NEW.material_kind = 'aggregate' THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
    ELSIF OLD.material_kind IS DISTINCT FROM NEW.material_kind THEN
      RAISE EXCEPTION 'E-tickets support only Concrete and Hot Mix' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
$sql$;
    EXECUTE 'REVOKE ALL ON FUNCTION public.ticket_reject_unsupported_material() FROM PUBLIC';
    FOR k IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION public.ticket_reject_unsupported_material() FROM %I', k.rolname);
    END LOOP;
    EXECUTE 'DROP TRIGGER IF EXISTS concrete_tickets_supported_material ON public.concrete_tickets';
    EXECUTE 'CREATE TRIGGER concrete_tickets_supported_material BEFORE INSERT OR UPDATE OF material_kind ON public.concrete_tickets FOR EACH ROW EXECUTE PROCEDURE public.ticket_reject_unsupported_material()';
  END IF;
END $material$;

DO $grants$
BEGIN
  IF to_regprocedure('public.ticket_apply_spec_fields(uuid, jsonb)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.ticket_apply_spec_fields(uuid, jsonb) FROM PUBLIC, anon, authenticated';
  END IF;
  IF to_regprocedure('public.ticket_evaluate(jsonb, text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.ticket_evaluate(jsonb, text) FROM PUBLIC, anon, authenticated';
  END IF;
  IF to_regprocedure('public.ticket_issue(jsonb, text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.ticket_issue(jsonb, text) FROM anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.ticket_issue(jsonb, text) TO authenticated';
  END IF;
  IF to_regprocedure('public.ticket_receive(uuid, jsonb, int, text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.ticket_receive(uuid, jsonb, int, text) FROM anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.ticket_receive(uuid, jsonb, int, text) TO authenticated';
  END IF;
  IF to_regprocedure('public.ticket_decide(uuid, text, text, text, jsonb, int, text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.ticket_decide(uuid, text, text, text, jsonb, int, text) FROM anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.ticket_decide(uuid, text, text, text, jsonb, int, text) TO authenticated';
  END IF;
  IF to_regprocedure('public.ticket_package_create(text, date, text, uuid[], text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.ticket_package_create(text, date, text, uuid[], text) FROM anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.ticket_package_create(text, date, text, uuid[], text) TO authenticated';
  END IF;
  IF to_regprocedure('public.ticket_reissue(uuid, text, text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.ticket_reissue(uuid, text, text) FROM anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.ticket_reissue(uuid, text, text) TO authenticated';
  END IF;
  IF to_regprocedure('public.ticket_link_set(uuid, text, text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.ticket_link_set(uuid, text, text) FROM anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.ticket_link_set(uuid, text, text) TO authenticated';
  END IF;
END $grants$;

NOTIFY pgrst, 'reload schema';
