-- STAGING OR LOCAL ONLY. Do not run in production.
-- Supplier portal isolation checks. Run after 20261216_supplier_portal.sql.
-- Company ACME has plants sup_a1 and sup_a2; company BETA has plant sup_b1.
-- Everything is inside BEGIN ... ROLLBACK, so nothing persists.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION pg_temp.as_user(p_sub uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_sub::text, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_sub::text, true);
END $$;

CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT COALESCE(ok, false) THEN RAISE EXCEPTION 'FAIL: %', label; END IF;
  RAISE NOTICE 'ok   %', label;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('a1000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'a1@test'),
  ('a2000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'a2@test'),
  ('b1000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'b1@test'),
  ('c0000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'staff@test')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.st_user_profiles (auth_user_id, app_user_id, display_name, role, active) VALUES
  ('a1000000-0000-0000-0000-000000000001', 'sup_a1', 'ACME Dover', 'supplier', true),
  ('a2000000-0000-0000-0000-000000000002', 'sup_a2', 'ACME Milford', 'supplier', true),
  ('b1000000-0000-0000-0000-000000000003', 'sup_b1', 'BETA Seaford', 'supplier', true),
  ('c0000000-0000-0000-0000-000000000004', 'staff_c', 'Concrete Tech', 'concrete', true)
ON CONFLICT (auth_user_id) DO UPDATE SET app_user_id = EXCLUDED.app_user_id, role = EXCLUDED.role, active = true;

INSERT INTO public.supplier_profiles (plant_key, company_name, address, phone, email, contact_name, logo_data, company_id) VALUES
  ('sup_a1', 'ACME Concrete', '1 Main St', '302-555-0101', 'a1@acme.test', 'Ann', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAE=', 'acme'),
  ('sup_a2', 'ACME Concrete', '2 Main St', '302-555-0102', 'a2@acme.test', 'Al', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAE=', 'acme'),
  ('sup_b1', 'BETA Ready Mix', '3 Side St', '302-555-0201', 'b@beta.test', 'Bo', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAE=', '');

INSERT INTO public.mix_designs (id, name, supplier, owner_id, status, submitted_by) VALUES
  ('mix_a1', 'A1 4500', 'ACME Concrete', 'sup_a1', 'approved', 'sup_a1'),
  ('mix_a2', 'A2 4000', 'ACME Concrete', 'sup_a2', 'pending', 'sup_a2'),
  ('mix_b1', 'B1 4500', 'BETA Ready Mix', 'sup_b1', 'approved', 'sup_b1'),
  ('mix_staff', 'Staff entered', 'Unknown', '', 'approved', 'staff_c'),
  ('mix_b_named_acme', 'B named ACME', 'ACME Concrete', 'sup_b1', 'approved', 'sup_b1');

INSERT INTO public.concrete_sets (id, test_no, required_fc, remarks, sampled_by, owner_id, materials) VALUES
  ('set_a_rel', 'C-1', 4500, 'internal remark', 'Tech One', '', '{"_labtrak":{"mixDesignId":"mix_a1","approval":{"status":"approved","approved_at":"2026-12-01T10:00:00Z"}}}'),
  ('set_a_pend', 'C-2', 4500, '', '', 'sup_a2', '{"_labtrak":{"approval":{"status":"pending_review"}}}'),
  ('set_b_rel', 'C-3', 4500, '', '', 'sup_b1', '{"_labtrak":{"approval":{"status":"approved"}}}'),
  ('set_orphan', 'C-4', 4500, '', '', '', '{}');
INSERT INTO public.concrete_cylinders (id, set_id, break_age, status, strength_psi, tech_break) VALUES
  ('cyl_a1', 'set_a_rel', 28, 'broken', 4800, 'TO'),
  ('cyl_a2', 'set_a_rel', 28, 'pending', NULL, ''),
  ('cyl_a3', 'set_a_pend', 7, 'broken', 3100, 'TO'),
  ('cyl_b1', 'set_b_rel', 28, 'broken', 4300, 'TO');

INSERT INTO public.concrete_tickets (owner_id, ticket_no, quantity_cy, status, internal_note) VALUES
  ('sup_a1', 'T-A1', 10, 'issued', 'secret'),
  ('sup_a2', 'T-A2', 9, 'accepted', ''),
  ('sup_b1', 'T-B1', 8, 'issued', '');

-- Stamping
SELECT pg_temp.check((SELECT owner_id FROM public.concrete_sets WHERE id = 'set_a_rel') = 'sup_a1', 'set without owner takes its mix design plant');
SELECT pg_temp.check((SELECT company_id FROM public.concrete_sets WHERE id = 'set_a_rel') = 'acme', 'set company resolves from plant profile');
SELECT pg_temp.check((SELECT company_id FROM public.mix_designs WHERE id = 'mix_b1') = 'sup_b1', 'plant with no grouping is its own company');
SELECT pg_temp.check((SELECT company_id FROM public.concrete_tickets WHERE ticket_no = 'T-A2') = 'acme', 'ticket company resolves');

-- Supabase grants table access to authenticated by default; RLS does the filtering.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
SET LOCAL ROLE authenticated;

-- Supplier A1 (company ACME)
SELECT pg_temp.as_user('a1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) FROM public.mix_designs) = 2, 'A sees both ACME plant mixes');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM public.mix_designs WHERE id IN ('mix_b1', 'mix_staff', 'mix_b_named_acme')), 'A cannot see BETA, unowned, or B mixes that only match on supplier name');
SELECT pg_temp.check((SELECT count(*) FROM public.supplier_profiles) = 2, 'A sees only ACME plant profiles');
SELECT pg_temp.check((SELECT count(*) FROM public.concrete_sets_supplier) = 2, 'A sees ACME sets only');
SELECT pg_temp.check((SELECT bool_and(company_id = 'acme') FROM public.concrete_sets_supplier), 'every set row is ACME');
SELECT pg_temp.check((SELECT count(*) FROM public.concrete_cylinders_supplier) = 1, 'A sees only released, broken cylinders');
SELECT pg_temp.check((SELECT id FROM public.concrete_cylinders_supplier) = 'cyl_a1', 'pending-review set breaks stay hidden');
SELECT pg_temp.check((SELECT count(*) FROM public.concrete_sets) = 0, 'A has no direct concrete_sets access');
SELECT pg_temp.check((SELECT count(*) FROM public.concrete_cylinders) = 0, 'A has no direct concrete_cylinders access');
SELECT pg_temp.check((SELECT count(*) FROM public.concrete_tickets_supplier) = 2, 'A sees both ACME plant tickets');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM public.concrete_tickets_supplier WHERE ticket_no = 'T-B1'), 'A cannot see BETA tickets');
SELECT pg_temp.check((SELECT count(*) FROM public.concrete_tickets) = 0, 'A has no direct ticket table access');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'concrete_sets_supplier' AND column_name IN ('remarks', 'sampled_by', 'tech_no', 'created_by', 'materials')), 'set view hides staff columns');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'concrete_cylinders_supplier' AND column_name = 'tech_break'), 'cylinder view hides tech initials');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'concrete_tickets_supplier' AND column_name = 'internal_note'), 'ticket view hides internal note');
SELECT pg_temp.check((SELECT count(*) FROM public.st_users) = 0, 'A cannot read the staff roster');
SELECT pg_temp.check((SELECT count(*) FROM public.projects) = 0, 'A cannot read projects');
SELECT pg_temp.check((SELECT count(*) FROM public.supplier_link_review) = 0, 'A cannot read the backfill review list');

-- Writes stay at plant level
UPDATE public.mix_designs SET name = 'hijack' WHERE id = 'mix_a2';
SELECT pg_temp.check((SELECT count(*) FROM public.mix_designs WHERE name = 'hijack') = 0, 'A cannot edit the sister plant mix');
UPDATE public.supplier_profiles SET phone = '302-555-0999', company_id = 'beta' WHERE plant_key = 'sup_a1';
SELECT pg_temp.check((SELECT phone || '|' || company_id FROM public.supplier_profiles WHERE plant_key = 'sup_a1') = '302-555-0999|acme', 'A edits contact fields but cannot change company');
UPDATE public.supplier_profiles SET phone = '302-555-0000' WHERE plant_key = 'sup_a2';
SELECT pg_temp.check((SELECT phone FROM public.supplier_profiles WHERE plant_key = 'sup_a2') = '302-555-0102', 'A cannot edit the sister plant profile');

-- Supplier B1 (company BETA)
SELECT pg_temp.as_user('b1000000-0000-0000-0000-000000000003');
SELECT pg_temp.check((SELECT count(*) FROM public.mix_designs) = 2, 'B sees only its own mixes');
SELECT pg_temp.check((SELECT count(*) FROM public.supplier_profiles) = 1, 'B sees only its own profile');
SELECT pg_temp.check((SELECT string_agg(id, ',') FROM public.concrete_sets_supplier) = 'set_b_rel', 'B sees only its set');
SELECT pg_temp.check((SELECT string_agg(id, ',') FROM public.concrete_cylinders_supplier) = 'cyl_b1', 'B sees only its cylinder');
SELECT pg_temp.check((SELECT string_agg(ticket_no, ',') FROM public.concrete_tickets_supplier) = 'T-B1', 'B sees only its ticket');

-- Staff
SELECT pg_temp.as_user('c0000000-0000-0000-0000-000000000004');
SELECT pg_temp.check((SELECT count(*) FROM public.concrete_sets) = 4, 'staff still read every set');
SELECT pg_temp.check((SELECT count(*) FROM public.concrete_sets_supplier) = 0, 'supplier views return nothing to staff');
SELECT pg_temp.check((SELECT count(*) FROM public.supplier_link_review WHERE row_id IN ('set_orphan', 'mix_staff')) = 2, 'unlinked rows are listed for review');

RESET ROLE;
-- Admin groups BETA into ACME -> rows restamp
UPDATE public.supplier_profiles SET company_id = 'acme' WHERE plant_key = 'sup_b1';
SELECT pg_temp.check((SELECT company_id FROM public.concrete_tickets WHERE ticket_no = 'T-B1') = 'acme', 'moving a plant into a company restamps its rows');

ROLLBACK;
