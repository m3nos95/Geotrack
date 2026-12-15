-- STAGING OR LOCAL ONLY. Do not run in production.
-- Concrete e-ticket RLS and function checks.
-- Run in the Supabase SQL editor after 20261209_concrete_tickets.sql.
-- Seeds supplier A, supplier B, field, and admin users, then asserts isolation.
-- Wrapped in BEGIN … ROLLBACK so auth.users, st_user_profiles, mix_designs,
-- and ticket rows never persist. Safe to run twice.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION public.eticket_test_ensure_user(
  p_id uuid, p_email text, p_app_user_id text, p_role text, p_name text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_id) THEN
    BEGIN
      INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
        created_at, updated_at, confirmation_token, email_change,
        email_change_token_new, recovery_token
      ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        p_id, 'authenticated', 'authenticated', p_email,
        crypt('eticket-test-lock', gen_salt('bf')),
        NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
        NOW(), NOW(), '', '', '', ''
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Could not seed auth.users for %: %', p_email, SQLERRM;
    END;
  END IF;
  INSERT INTO public.st_user_profiles (auth_user_id, app_user_id, display_name, role, active)
  VALUES (p_id, p_app_user_id, p_name, p_role, true)
  ON CONFLICT (auth_user_id) DO UPDATE
    SET app_user_id = EXCLUDED.app_user_id,
        display_name = EXCLUDED.display_name,
        role = EXCLUDED.role,
        active = true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.eticket_test_ensure_user(uuid, text, text, text, text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.eticket_test_as(p_sub uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_sub::text, 'role', 'authenticated')::text, false);
  PERFORM set_config('request.jwt.claim.sub', p_sub::text, false);
END;
$$;

DO $$
DECLARE
  a_auth uuid := 'a0000000-0000-4000-8000-0000000000a1';
  b_auth uuid := 'b0000000-0000-4000-8000-0000000000b2';
  f_auth uuid := 'f0000000-0000-4000-8000-0000000000f3';
  d_auth uuid := 'd0000000-0000-4000-8000-0000000000d4';
  a_ticket uuid;
  dup_ticket uuid;
  void_ticket uuid;
  reuse_ticket uuid;
  issued_ticket uuid;
  v jsonb;
  n int;
  ev_count int;
  ev_recv int;
  ev_acc int;
  got_err text;
BEGIN
  PERFORM public.eticket_test_ensure_user(a_auth, 'eticket-a@example.test', 'eticket_test_a', 'supplier', 'Plant A');
  PERFORM public.eticket_test_ensure_user(b_auth, 'eticket-b@example.test', 'eticket_test_b', 'supplier', 'Plant B');
  PERFORM public.eticket_test_ensure_user(f_auth, 'eticket-field@example.test', 'eticket_test_field', 'field', 'Field Staff');
  PERFORM public.eticket_test_ensure_user(d_auth, 'eticket-admin@example.test', 'eticket_test_admin', 'admin', 'Lab Admin');

  DELETE FROM public.concrete_tickets WHERE owner_id IN ('eticket_test_a', 'eticket_test_b');
  DELETE FROM public.mix_designs WHERE id IN ('eticket-mix-a', 'eticket-mix-b');

  INSERT INTO public.mix_designs (id, name, supplier, concrete_class, status, owner_id)
  VALUES
    ('eticket-mix-a', 'Plant A mix', 'Plant A', 'A', 'approved', 'eticket_test_a'),
    ('eticket-mix-b', 'Plant B mix', 'Plant B', 'B', 'approved', 'eticket_test_b');

  IF has_function_privilege('authenticated', 'public.ticket_evaluate(jsonb,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE ticket_evaluate';
  END IF;
  IF has_function_privilege('authenticated', 'public.ticket_effective_rules(text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE ticket_effective_rules';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.ticket_issue(jsonb,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must EXECUTE ticket_issue';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.ticket_receive(uuid,jsonb,int,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must EXECUTE ticket_receive';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.ticket_decide(uuid,text,text,text,jsonb,int,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must EXECUTE ticket_decide';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.ticket_void(uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must EXECUTE ticket_void';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.ticket_link_set(uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must EXECUTE ticket_link_set';
  END IF;
  IF has_function_privilege('authenticated', 'public.ticket_to_json(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE ticket_to_json';
  END IF;
  IF has_function_privilege('authenticated', 'public.ticket_actor()', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE ticket_actor';
  END IF;
  IF has_function_privilege('authenticated', 'public.ticket_find_replay(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE ticket_find_replay';
  END IF;
  IF has_function_privilege('authenticated', 'public.ticket_flag(text,text,text,text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE ticket_flag';
  END IF;
  IF has_function_privilege('authenticated', 'public.ticket_json_num(jsonb,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE ticket_json_num';
  END IF;
  IF has_function_privilege('authenticated', 'public.ticket_merge_rule_row(jsonb,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE ticket_merge_rule_row';
  END IF;
  IF has_function_privilege('authenticated', 'public.ticket_status_allowed(text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE ticket_status_allowed';
  END IF;
  IF has_function_privilege('authenticated', 'public.concrete_ticket_touch()', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE concrete_ticket_touch';
  END IF;
  IF has_function_privilege('authenticated', 'public.concrete_ticket_events_immutable()', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE concrete_ticket_events_immutable';
  END IF;
  IF has_function_privilege('authenticated', 'public.concrete_ticket_set_unlink()', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not EXECUTE concrete_ticket_set_unlink';
  END IF;

  PERFORM public.eticket_test_as(a_auth);
  v := public.ticket_issue(jsonb_build_object(
    'ticket_no', 'T-A1',
    'ticket_date', '2026-12-10',
    'quantity_cy', 8,
    'plant', 'Plant A',
    'mix_design_id', 'eticket-mix-a'
  ), 'op-a-issue');
  IF COALESCE(v->>'status', '') != 'issued' THEN
    RAISE EXCEPTION 'supplier A should issue T-A1, got %', v;
  END IF;
  a_ticket := (v->>'id')::uuid;

  v := public.ticket_issue(jsonb_build_object(
    'ticket_no', 'T-DUP',
    'ticket_date', '2026-12-10',
    'quantity_cy', 7,
    'plant', 'Plant A',
    'mix_design_id', 'eticket-mix-a'
  ), 'op-a-dup-1');
  IF COALESCE(v->>'status', '') != 'issued' THEN
    RAISE EXCEPTION 'first T-DUP should issue, got %', v;
  END IF;
  dup_ticket := (v->>'id')::uuid;

  v := public.ticket_issue(jsonb_build_object(
    'ticket_no', 'T-DUP',
    'ticket_date', '2026-12-10',
    'quantity_cy', 7,
    'plant', 'Plant A',
    'mix_design_id', 'eticket-mix-a'
  ), 'op-a-dup-2');
  IF COALESCE(v->>'status', '') != 'blocked' THEN
    RAISE EXCEPTION 'duplicate T-DUP should return blocked, got %', v;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(v->'flags', '[]'::jsonb)) f
    WHERE f->>'code' = 'DUP_TICKET'
  ) THEN
    RAISE EXCEPTION 'duplicate T-DUP should return DUP_TICKET flag, got %', v;
  END IF;

  v := public.ticket_issue(jsonb_build_object(
    'ticket_no', 'T-VOID',
    'ticket_date', '2026-12-11',
    'quantity_cy', 6,
    'plant', 'Plant A',
    'mix_design_id', 'eticket-mix-a'
  ), 'op-a-void-issue');
  void_ticket := (v->>'id')::uuid;
  PERFORM public.ticket_void(void_ticket, 'test void reuse', 'op-a-void');

  v := public.ticket_issue(jsonb_build_object(
    'ticket_no', 'T-VOID',
    'ticket_date', '2026-12-11',
    'quantity_cy', 6,
    'plant', 'Plant A',
    'mix_design_id', 'eticket-mix-a'
  ), 'op-a-void-reuse');
  IF COALESCE(v->>'status', '') != 'issued' THEN
    RAISE EXCEPTION 'voided ticket number should be reusable, got %', v;
  END IF;
  reuse_ticket := (v->>'id')::uuid;

  v := public.ticket_issue(jsonb_build_object(
    'ticket_no', 'T-ACC',
    'ticket_date', '2026-12-10',
    'quantity_cy', 9,
    'plant', 'Plant A',
    'mix_design_id', 'eticket-mix-a'
  ), 'op-a-acc');
  issued_ticket := (v->>'id')::uuid;

  -- Supplier A cannot write ticket tables directly.
  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM public.eticket_test_as(a_auth);
    INSERT INTO public.concrete_tickets (ticket_no, quantity_cy, owner_id, plant)
    VALUES ('T-DIRECT', 4, 'eticket_test_a', 'Plant A');
    RAISE EXCEPTION 'supplier A direct INSERT should fail';
  EXCEPTION
    WHEN insufficient_privilege OR check_violation OR OTHERS THEN
      IF SQLERRM ILIKE '%supplier A direct INSERT should fail%' THEN RAISE; END IF;
      got_err := SQLERRM;
  END;
  EXECUTE 'RESET ROLE';
  IF got_err IS NULL THEN
    RAISE EXCEPTION 'supplier A direct INSERT was not refused';
  END IF;

  -- Supplier B cannot read, recheck, void, or probe A's tickets.
  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM public.eticket_test_as(b_auth);
    SELECT count(*) INTO n FROM public.concrete_tickets WHERE id = a_ticket;
    IF n <> 0 THEN
      RAISE EXCEPTION 'supplier B must not read A tickets from concrete_tickets';
    END IF;
    SELECT count(*) INTO n FROM public.concrete_tickets_supplier WHERE id = a_ticket;
    IF n <> 0 THEN
      RAISE EXCEPTION 'supplier B must not see A tickets on the supplier view';
    END IF;
    SELECT count(*) INTO n FROM public.concrete_ticket_events WHERE ticket_id = a_ticket;
    IF n <> 0 THEN
      RAISE EXCEPTION 'supplier B must not read A events';
    END IF;
    SELECT count(*) INTO n FROM public.concrete_ticket_events_supplier WHERE ticket_id = a_ticket;
    IF n <> 0 THEN
      RAISE EXCEPTION 'supplier B must not see A events on the supplier view';
    END IF;
    SELECT count(*) INTO n FROM public.concrete_ticket_rules;
    IF n <> 0 THEN
      RAISE EXCEPTION 'supplier B must not read ticket rules';
    END IF;
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;
  EXECUTE 'RESET ROLE';

  PERFORM public.eticket_test_as(b_auth);
  BEGIN
    PERFORM public.ticket_issue(jsonb_build_object(
      'id', a_ticket, 'quantity_cy', 8, 'ticket_no', 'T-A1', 'recheck', true
    ), 'op-b-probe');
    RAISE EXCEPTION 'supplier B ticket_issue on A id should fail';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT ILIKE '%Ticket not found%' THEN
      RAISE EXCEPTION 'supplier B probe expected Ticket not found, got %', SQLERRM;
    END IF;
  END;

  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM public.eticket_test_as(b_auth);
    PERFORM public.ticket_to_json(a_ticket);
    RAISE EXCEPTION 'supplier B ticket_to_json of A ticket should fail';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%supplier B ticket_to_json of A ticket should fail%' THEN RAISE; END IF;
    IF SQLERRM NOT ILIKE '%permission denied%' THEN
      RAISE EXCEPTION 'supplier B ticket_to_json expected permission denied, got %', SQLERRM;
    END IF;
  END;
  EXECUTE 'RESET ROLE';

  BEGIN
    PERFORM public.ticket_void(a_ticket, 'cross plant', 'op-b-void');
    RAISE EXCEPTION 'supplier B void of A ticket should fail';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%supplier B void of A ticket should fail%' THEN RAISE; END IF;
    IF SQLERRM NOT ILIKE '%own tickets%' AND SQLERRM NOT ILIKE '%Ticket not found%' AND SQLERRM NOT ILIKE '%Not allowed%' THEN
      RAISE EXCEPTION 'supplier B void expected ownership error, got %', SQLERRM;
    END IF;
  END;

  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM public.eticket_test_as(b_auth);
    PERFORM public.ticket_evaluate('{"ticket_no":"T-A1"}'::jsonb, 'issue');
    RAISE EXCEPTION 'supplier B ticket_evaluate should be revoked';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%supplier B ticket_evaluate should be revoked%' THEN RAISE; END IF;
    IF SQLERRM NOT ILIKE '%permission denied%' AND SQLERRM NOT ILIKE '%must be owner%' THEN
      RAISE EXCEPTION 'ticket_evaluate expected permission denied, got %', SQLERRM;
    END IF;
  END;
  EXECUTE 'RESET ROLE';

  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM public.eticket_test_as(b_auth);
    PERFORM public.ticket_effective_rules('eticket-mix-a', 'eticket_test_a', NULL);
    RAISE EXCEPTION 'supplier B ticket_effective_rules should be revoked';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%supplier B ticket_effective_rules should be revoked%' THEN RAISE; END IF;
    IF SQLERRM NOT ILIKE '%permission denied%' AND SQLERRM NOT ILIKE '%must be owner%' THEN
      RAISE EXCEPTION 'ticket_effective_rules expected permission denied, got %', SQLERRM;
    END IF;
  END;
  EXECUTE 'RESET ROLE';

  -- Events are append-only.
  BEGIN
    UPDATE public.concrete_ticket_events SET event_type = 'tamper' WHERE ticket_id = a_ticket;
    RAISE EXCEPTION 'event UPDATE should fail';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT ILIKE '%append-only%' THEN
      RAISE EXCEPTION 'event UPDATE expected append-only, got %', SQLERRM;
    END IF;
  END;
  BEGIN
    DELETE FROM public.concrete_ticket_events WHERE ticket_id = a_ticket;
    RAISE EXCEPTION 'event DELETE should fail';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT ILIKE '%append-only%' THEN
      RAISE EXCEPTION 'event DELETE expected append-only, got %', SQLERRM;
    END IF;
  END;

  -- Field staff: issued -> accepted in one call, with receive fields and both events.
  PERFORM public.eticket_test_as(f_auth);
  SELECT version INTO n FROM public.concrete_tickets WHERE id = issued_ticket;
  v := public.ticket_decide(
    issued_ticket,
    'accepted',
    '',
    '',
    jsonb_build_object(
      'arrival_at', NOW()::text,
      'discharge_start_at', NOW()::text,
      'discharge_end_at', NOW()::text,
      'slump_in', 3,
      'water_added_gal', 0,
      'device_at', NOW()::text
    ),
    n,
    'op-field-accept'
  );
  IF COALESCE(v->>'status', '') != 'accepted' THEN
    RAISE EXCEPTION 'field issued -> accepted should work, got %', v;
  END IF;
  IF v->>'received_by' IS NULL OR v->>'received_by' = '' THEN
    RAISE EXCEPTION 'issued -> accepted should set received_by';
  END IF;
  SELECT count(*) INTO ev_count FROM public.concrete_ticket_events WHERE ticket_id = issued_ticket;
  SELECT count(*) INTO ev_recv FROM public.concrete_ticket_events
    WHERE ticket_id = issued_ticket AND event_type = 'received';
  SELECT count(*) INTO ev_acc FROM public.concrete_ticket_events
    WHERE ticket_id = issued_ticket AND event_type = 'accepted';
  IF ev_recv < 1 OR ev_acc < 1 THEN
    RAISE EXCEPTION 'issued -> accepted should write received and accepted events (recv=%, acc=%)', ev_recv, ev_acc;
  END IF;

  -- Reissue: original stays put; copy is re-evaluated and delivery-only fields are cleared.
  UPDATE public.concrete_tickets
    SET waste_qty = 1.5,
        delivered_qty = 8,
        pay_items = '[{"item_no":"602001","designation":"pay","quantity":8}]'::jsonb,
        flags = '[{"code":"STALE","severity":"warn","message":"copied"}]'::jsonb,
        supplier_verified = true
    WHERE id = issued_ticket;
  v := public.ticket_reissue(issued_ticket, 'engineer notified (fake)', 'op-field-reissue');
  IF COALESCE(v->>'original_ticket_id', '') <> issued_ticket::text THEN
    RAISE EXCEPTION 'reissue should point at the original, got %', v;
  END IF;
  IF COALESCE(v->>'supplier_verified', '') NOT IN ('false', 'f') THEN
    RAISE EXCEPTION 'staff reissue must reset supplier_verified, got %', v->>'supplier_verified';
  END IF;
  IF COALESCE(v->'pay_items', '[]'::jsonb) <> '[]'::jsonb THEN
    RAISE EXCEPTION 'reissue must clear pay_items, got %', v->'pay_items';
  END IF;
  IF v->>'waste_qty' IS NOT NULL AND v->>'waste_qty' <> '' THEN
    RAISE EXCEPTION 'reissue must clear waste_qty, got %', v->>'waste_qty';
  END IF;
  IF v->>'delivered_qty' IS NOT NULL AND v->>'delivered_qty' <> '' THEN
    RAISE EXCEPTION 'reissue must clear delivered_qty, got %', v->>'delivered_qty';
  END IF;
  IF COALESCE((SELECT waste_qty FROM public.concrete_tickets WHERE id = issued_ticket), 0) <> 1.5 THEN
    RAISE EXCEPTION 'reissue must leave the original waste_qty unchanged';
  END IF;
  IF COALESCE((SELECT flags FROM public.concrete_tickets WHERE id = issued_ticket), '[]'::jsonb)
       <> '[{"code":"STALE","severity":"warn","message":"copied"}]'::jsonb THEN
    RAISE EXCEPTION 'reissue must leave the original flags unchanged';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(v->'flags', '[]'::jsonb)) f
    WHERE f->>'code' = 'STALE'
  ) THEN
    RAISE EXCEPTION 'reissue must not copy stale flags onto the new ticket';
  END IF;

  -- ticket_packages: staff can write; suppliers are shut out by the restrictive policy.
  PERFORM public.ticket_package_create(
    'T-FAKE', CURRENT_DATE, 'concrete', ARRAY[issued_ticket], 'op-field-pkg'
  );
  n := (SELECT count(*) FROM public.ticket_packages);
  IF n < 1 THEN
    RAISE EXCEPTION 'staff should create a ticket package, count=%', n;
  END IF;
  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM public.eticket_test_as(a_auth);
    SELECT count(*) INTO n FROM public.ticket_packages;
    IF n <> 0 THEN
      RAISE EXCEPTION 'supplier must not read ticket_packages, count=%', n;
    END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    n := 0;
  END;
  EXECUTE 'RESET ROLE';

  RAISE NOTICE 'concrete_tickets_rls checks passed';
END $$;

-- Re-running the migration index statements is a no-op.
DROP INDEX IF EXISTS public.concrete_tickets_owner_plant_no_date_idx;
CREATE UNIQUE INDEX IF NOT EXISTS concrete_tickets_owner_plant_no_date_idx
  ON public.concrete_tickets (
    owner_id,
    (COALESCE(plant, '')),
    ticket_no,
    (COALESCE(ticket_date, DATE '1900-01-01'))
  )
  WHERE status <> 'void';

DROP FUNCTION IF EXISTS public.eticket_test_ensure_user(uuid, text, text, text, text);
DROP FUNCTION IF EXISTS public.eticket_test_as(uuid);

NOTIFY pgrst, 'reload schema';

ROLLBACK;
