-- Concrete e-ticket RLS and function checks.
-- Run in the Supabase SQL editor after 20261209_concrete_tickets.sql.
-- Replace the two auth.uid() values with real test users, then run each block.
-- Uses: set local role authenticated; select set_config('request.jwt.claims', '{"sub":"<uuid>"}', true);

-- 0) Migration re-run is clean: paste 20261209_concrete_tickets.sql a second time. It should finish with NOTIFY.

-- 1) Seed two supplier plants and one staff user in st_user_profiles if needed.
--    supplier A: app_user_id = 'sup_aaa', role = supplier
--    supplier B: app_user_id = 'sup_bbb', role = supplier
--    inspector:  role = field

-- 2) Supplier A cannot SELECT public.concrete_tickets directly (no policy for supplier).
-- BEGIN;
--   set local role authenticated;
--   select set_config('request.jwt.claims', '{"sub":"<supplier-a-auth-uuid>"}', true);
--   select count(*) from public.concrete_tickets;  -- expect 0 / permission denied by RLS
--   select count(*) from public.concrete_tickets_supplier; -- own rows only
--   select count(*) from public.concrete_ticket_events; -- 0
--   select count(*) from public.concrete_ticket_events_supplier; -- own tickets only
--   select count(*) from public.concrete_ticket_rules; -- 0, suppliers cannot read rules
-- ROLLBACK;

-- 3) Supplier A cannot issue against supplier B's approved mix, or an unapproved mix.
-- BEGIN;
--   set local role authenticated;
--   select set_config('request.jwt.claims', '{"sub":"<supplier-a-auth-uuid>"}', true);
--   select public.ticket_issue(jsonb_build_object(
--     'ticket_no','T-B','quantity_cy',9,'mix_design_id','<b-approved-mix-id>'
--   ), 'op-cross-mix');
--   -- expect exception or blocked MIX_NOT_FOUND / not own mix
--   select public.ticket_issue(jsonb_build_object(
--     'ticket_no','T-PEND','quantity_cy',9,'mix_design_id','<a-pending-mix-id>'
--   ), 'op-pending');
--   -- expect status = blocked and MIX_NOT_APPROVED when unapproved_mix_action = block
-- ROLLBACK;

-- 4) Staff field_photo of an unapproved mix with unapproved_mix_action = flag issues with a fail flag.
--    Update the global rules row to flag, then ticket_issue as field with source field_photo.

-- 5) Illegal status moves are refused (accepted to issued).
-- BEGIN;
--   set local role authenticated;
--   select set_config('request.jwt.claims', '{"sub":"<staff-auth-uuid>"}', true);
--   -- after a ticket is accepted:
--   select public.ticket_receive('<ticket-uuid>', '{}'::jsonb, 1, 'op-recv'); -- if still issued
--   select public.ticket_issue(jsonb_build_object('id','<ticket-uuid>','quantity_cy',9,'ticket_no','T1','recheck',true), 'op-back');
--   -- expect Illegal status move
-- ROLLBACK;

-- 6) Replaying the same client_op_id is a no-op (same flags, one event row).
-- SELECT count(*) FROM public.concrete_ticket_events WHERE ticket_id = '<id>' AND client_op_id = 'op-recv';
-- -- run ticket_receive again with op-recv; count stays 1; version unchanged.

-- 7) Stale expected_version is refused with CONFLICT:
-- select public.ticket_receive('<id>', '{}'::jsonb, 0, 'op-stale');
-- -- expect errcode P0001, message starting CONFLICT:

-- 8) Events reject UPDATE and DELETE.
-- BEGIN;
--   update public.concrete_ticket_events set event_type = 'tamper' where id = 1; -- exception append-only
--   delete from public.concrete_ticket_events where id = 1; -- exception
-- ROLLBACK;

-- 9) Rules precedence: mix > supplier > contract > global.
-- Insert rows:
--   global max_batch_to_discharge_min = 90
--   contract scope_key = 'C1' max = 80
--   supplier scope_key = 'sup_aaa' max = 70
--   mix scope_key = '<mix-id>' max = 60
-- select public.ticket_effective_rules('<mix-id>','sup_aaa','C1') ->> 'max_batch_to_discharge_min'; -- 60
-- select public.ticket_effective_rules(null,'sup_aaa','C1') ->> 'max_batch_to_discharge_min'; -- 70
-- select public.ticket_effective_rules(null,null,'C1') ->> 'max_batch_to_discharge_min'; -- 80
-- select public.ticket_effective_rules(null,null,null) ->> 'max_batch_to_discharge_min'; -- 90

-- 10) Deleting a concrete set nulls tickets.set_id and logs set_unlinked
--   (ON DELETE SET NULL plus the unlink trigger).
-- update public.concrete_tickets set set_id = '<set-id>' where id = '<ticket-id>';
-- delete from public.concrete_sets where id = '<set-id>';
-- select set_id from public.concrete_tickets where id = '<ticket-id>'; -- null
-- select event_type from public.concrete_ticket_events where ticket_id = '<ticket-id>' order by id desc limit 1;
-- -- set_unlinked
