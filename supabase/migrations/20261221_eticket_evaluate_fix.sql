-- Hotfix: replace broken ticket_evaluate from 20261220.
-- Safe to rerun. Does nothing if concrete_tickets is missing.
-- Uses tagged dollar-quoting so a trailing-comma trim cannot close the function body.

DO $$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN
    RAISE NOTICE 'concrete_tickets is missing; run 20261209 then 20261220 first';
    RETURN;
  END IF;
END $$;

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
  IF v_kind NOT IN ('concrete', 'asphalt', 'aggregate') THEN v_kind := 'concrete'; END IF;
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
      v_missing := rtrim(v_missing, ', ');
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
$fn$;
