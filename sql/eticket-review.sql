-- E-ticket review fixes. Safe to rerun.
-- Live 20261220 / 20261222 do not need to be re-run.
--   * Restrictive supplier-excluded and core-excluded policies on ticket_packages
--   * Recreate ticket_packages staff policies with (SELECT st_current_role())
--   * Tighten mix_designs_supplier_read: name match only when company_id is empty
--     and the owner is not a supplier plant
--   * Reissue clears delivery-only fields, resets supplier_verified unless a
--     supplier issued the copy, and re-evaluates the new ticket
-- Does nothing on a bare database that is missing the ticket tables or helpers.

DO $$
BEGIN
  IF to_regclass('public.ticket_packages') IS NULL THEN RETURN; END IF;
  IF to_regprocedure('public.st_current_role()') IS NULL THEN RETURN; END IF;

  DROP POLICY IF EXISTS ticket_packages_staff_select ON public.ticket_packages;
  CREATE POLICY ticket_packages_staff_select ON public.ticket_packages
    FOR SELECT TO authenticated
    USING ((SELECT public.st_current_role()) IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));

  DROP POLICY IF EXISTS ticket_packages_staff_insert ON public.ticket_packages;
  CREATE POLICY ticket_packages_staff_insert ON public.ticket_packages
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT public.st_current_role()) IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));

  DROP POLICY IF EXISTS ticket_packages_staff_update ON public.ticket_packages;
  CREATE POLICY ticket_packages_staff_update ON public.ticket_packages
    FOR UPDATE TO authenticated
    USING ((SELECT public.st_current_role()) IN ('admin', 'section_admin', 'field', 'lab', 'concrete'))
    WITH CHECK ((SELECT public.st_current_role()) IN ('admin', 'section_admin', 'field', 'lab', 'concrete'));

  DROP POLICY IF EXISTS "supplier role excluded" ON public.ticket_packages;
  CREATE POLICY "supplier role excluded" ON public.ticket_packages
    AS RESTRICTIVE FOR ALL TO authenticated
    USING ((SELECT public.st_current_role()) IS DISTINCT FROM 'supplier')
    WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM 'supplier');

  DROP POLICY IF EXISTS "core role excluded" ON public.ticket_packages;
  CREATE POLICY "core role excluded" ON public.ticket_packages
    AS RESTRICTIVE FOR ALL TO authenticated
    USING ((SELECT public.st_current_role()) IS DISTINCT FROM 'core')
    WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM 'core');
END $$;

-- Name match must not leak a mix that already belongs to another company.
DO $$
BEGIN
  IF to_regclass('public.mix_designs') IS NULL THEN RETURN; END IF;
  IF to_regclass('public.supplier_profiles') IS NULL THEN RETURN; END IF;
  IF to_regprocedure('public.st_current_role()') IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'mix_designs' AND column_name = 'company_id'
  ) THEN RETURN; END IF;

  DROP POLICY IF EXISTS "mix_designs_supplier_read" ON public.mix_designs;
  CREATE POLICY "mix_designs_supplier_read" ON public.mix_designs
    FOR SELECT TO authenticated
    USING (
      (SELECT public.st_current_role()) = 'supplier'
      AND (
        (company_id <> '' AND company_id = (SELECT public.st_supplier_company_id()))
        OR owner_id = (SELECT public.st_app_user_id())
        OR (
          COALESCE(btrim(company_id), '') = ''
          AND NOT EXISTS (
            SELECT 1 FROM public.supplier_profiles AS p
            WHERE p.plant_key = mix_designs.owner_id
          )
          AND supplier <> ''
          AND lower(btrim(supplier)) IN (
            SELECT lower(btrim(sp.company_name))
            FROM public.supplier_profiles AS sp
            WHERE sp.company_id = (SELECT public.st_supplier_company_id())
               OR sp.plant_key = (SELECT public.st_app_user_id())
          )
        )
      )
    );
END $$;

DO $$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL THEN RETURN; END IF;
  EXECUTE $reissue$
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
  v_payload jsonb;
  v_flags jsonb;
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
  IF v_row.status IN ('accepted', 'rejected') AND COALESCE(btrim(p_note), '') = '' THEN
    RAISE EXCEPTION 'Accepted or rejected tickets need an engineer notice to reissue';
  END IF;

  v_verified := (v_role = 'supplier');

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
    waste_qty, is_calibration, pay_items, delivered_qty,
    arrival_at, discharge_start_at, discharge_end_at
  ) VALUES (
    v_new, v_row.owner_id, v_row.supplier_name, v_row.plant,
    v_row.ticket_no || '-R' || (COALESCE(v_row.reissue_no, 0) + 1)::text,
    v_row.ticket_date, v_row.batch_at, v_row.truck_no, v_row.driver_name, v_row.load_no,
    v_row.quantity_cy, v_row.job_text, v_row.delivery_location_text,
    v_row.mix_name_raw, v_row.concrete_class_raw, v_row.slump_ordered_in, v_row.revolutions,
    v_row.mix_design_id, v_row.mix_snapshot, v_row.batch_weights, v_row.water_batched_gal, v_row.water_withheld_gal,
    v_row.source, v_row.source_file_path, v_row.source_file_sha256, v_verified,
    'issued', '[]'::jsonb, v_uid, v_uid, v_row.id, COALESCE(v_row.reissue_no, 0) + 1,
    v_row.material_kind, v_row.material_type, v_row.item_no, v_row.contract, v_row.contract_name, v_row.contractor_name,
    v_row.job_location, v_row.weighmaster_name, v_row.weighmaster_id, v_row.hauler_name, v_row.usdot_no,
    v_row.legal_gvw, v_row.gross_wt, v_row.net_wt, v_row.tare_wt, v_row.daily_running_total, v_row.weight_unit,
    NULL, v_row.is_calibration, '[]'::jsonb, NULL,
    NULL, NULL, NULL
  );

  SELECT to_jsonb(t.*) INTO v_payload FROM public.concrete_tickets t WHERE t.id = v_new;
  v_flags := public.ticket_evaluate(COALESCE(v_payload, '{}'::jsonb), 'issue');
  UPDATE public.concrete_tickets SET flags = COALESCE(v_flags, '[]'::jsonb) WHERE id = v_new;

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
$fn$;
  $reissue$;
END $$;

DO $$
BEGIN
  IF to_regprocedure('public.ticket_reissue(uuid, text, text)') IS NULL THEN RETURN; END IF;
  EXECUTE 'REVOKE ALL ON FUNCTION public.ticket_reissue(uuid, text, text) FROM anon';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.ticket_reissue(uuid, text, text) TO authenticated';
END $$;

NOTIFY pgrst, 'reload schema';
