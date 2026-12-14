-- STAGING OR LOCAL ONLY. Do not run in production.
-- Admin people directory checks. Run after 20261219_recovery_reset_target.sql.
-- Everything is inside BEGIN ... ROLLBACK, so nothing persists.
BEGIN;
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
CREATE OR REPLACE FUNCTION pg_temp.denied(p_sub uuid) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.as_user(p_sub);
  PERFORM * FROM public.st_admin_people();
  RETURN false;
EXCEPTION WHEN insufficient_privilege THEN RETURN true;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.denied_set(p_sub uuid, p_target uuid, p_email text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.as_user(p_sub);
  PERFORM * FROM public.st_admin_set_recovery_email(p_target, p_email);
  RETURN false;
EXCEPTION WHEN insufficient_privilege THEN RETURN true;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.auth_email(p_id uuid) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path = auth, public AS $$
  SELECT email FROM auth.users WHERE id = p_id
$$;
CREATE OR REPLACE FUNCTION pg_temp.auth_email_confirmed(p_id uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = auth, public AS $$
  SELECT email_confirmed_at IS NOT NULL FROM auth.users WHERE id = p_id
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

-- Optional R-18 roster stub so the CCRL join is exercised on any database.
CREATE TABLE IF NOT EXISTS public.r18_users (id text PRIMARY KEY, title text, section text, labtrak_user_id text);
ALTER TABLE public.r18_users ADD COLUMN IF NOT EXISTS title text, ADD COLUMN IF NOT EXISTS section text, ADD COLUMN IF NOT EXISTS labtrak_user_id text;
INSERT INTO public.r18_users (id, title, section, labtrak_user_id) VALUES ('r1', 'Assessor (fake)', 'Concrete', 'ccrl_x');

INSERT INTO auth.users (id, aud, role, email, created_at, last_sign_in_at) VALUES
  ('d1000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'admin.fake@example.test', now() - interval '30 days', now() - interval '1 hour'),
  ('d2000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'sect.fake@example.test', now(), NULL),
  ('d3000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'dispatch.fake@example.test', now(), NULL),
  ('d4000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'pm.fake@example.test', now(), NULL),
  ('d5000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 'ccrl.fake@example.test', now(), NULL),
  ('d6000000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 'lab.fake@example.test', now(), NULL)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.st_user_profiles (auth_user_id, app_user_id, display_name, role, active) VALUES
  ('d1000000-0000-0000-0000-000000000001', 'adm_1', 'Alex Admin (fake)', 'admin', true),
  ('d2000000-0000-0000-0000-000000000002', 'sec_1', 'Sam Section (fake)', 'section_admin', true),
  ('d3000000-0000-0000-0000-000000000003', 'sup_t1', 'Acme Dispatch (fake)', 'supplier', true),
  ('d4000000-0000-0000-0000-000000000004', 'pm_1', 'Pat Manager (fake)', 'pm', true),
  ('d5000000-0000-0000-0000-000000000005', 'ccrl_x', 'Casey Assessor (fake)', 'ccrl', true),
  ('d6000000-0000-0000-0000-000000000006', 'lab_1', 'Lee Lab (fake)', 'lab', false)
ON CONFLICT (auth_user_id) DO UPDATE SET app_user_id = EXCLUDED.app_user_id, display_name = EXCLUDED.display_name, role = EXCLUDED.role, active = EXCLUDED.active;
INSERT INTO public.supplier_profiles (plant_key, company_name, address, phone, email, contact_name, logo_data, company_id) VALUES
  ('sup_t1', 'Acme Ready Mix (fake)', '1 Fake Rd', '302-555-0100', 'plant.fake@example.test', 'Pia Plant', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAE=', 'acme_t');
INSERT INTO public.projects (project_manager) VALUES ('pm_1'), ('Pat Manager (fake)'), ('someone else');

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
SET LOCAL ROLE authenticated;

-- Admin
SELECT pg_temp.as_user('d1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) FROM public.st_admin_people() WHERE auth_user_id::text LIKE 'd_000000-%') = 6, 'admin sees every profile');
SELECT pg_temp.check((SELECT email FROM public.st_admin_people() WHERE app_user_id = 'adm_1') = 'admin.fake@example.test', 'login email comes from auth.users');
SELECT pg_temp.check((SELECT last_sign_in_at IS NOT NULL FROM public.st_admin_people() WHERE app_user_id = 'adm_1'), 'last sign-in is returned');
SELECT pg_temp.check((SELECT supplier_company_name || '|' || supplier_contact_email || '|' || supplier_company_id FROM public.st_admin_people() WHERE app_user_id = 'sup_t1') = 'Acme Ready Mix (fake)|plant.fake@example.test|acme_t', 'supplier company info is included');
SELECT pg_temp.check((SELECT supplier_company_name IS NULL FROM public.st_admin_people() WHERE app_user_id = 'lab_1'), 'non-suppliers have no supplier info');
SELECT pg_temp.check((SELECT pm_project_count FROM public.st_admin_people() WHERE app_user_id = 'pm_1') = 2, 'PM project count matches by id or name');
SELECT pg_temp.check((SELECT r18_title FROM public.st_admin_people() WHERE app_user_id = 'ccrl_x') = 'Assessor (fake)', 'R-18 roster title is joined for CCRL');
SELECT pg_temp.check((SELECT active FROM public.st_admin_people() WHERE app_user_id = 'lab_1') = false, 'inactive people are listed');
SELECT pg_temp.check((SELECT recovery_email FROM public.st_admin_people() WHERE app_user_id = 'lab_1') IS NULL, 'recovery starts empty');
SELECT pg_temp.check((SELECT recovery_email FROM public.st_admin_set_recovery_email('d6000000-0000-0000-0000-000000000006', 'lee.recovery@example.test')) = 'lee.recovery@example.test', 'admin can set recovery');
SELECT pg_temp.check(pg_temp.auth_email('d6000000-0000-0000-0000-000000000006') = 'lee.recovery@example.test', 'login email becomes recovery');
SELECT pg_temp.check(pg_temp.auth_email_confirmed('d6000000-0000-0000-0000-000000000006'), 'recovery email is confirmed so a reset can arrive');
SELECT pg_temp.check((SELECT recovery_email FROM public.st_admin_people() WHERE app_user_id = 'lab_1') = 'lee.recovery@example.test', 'directory shows recovery');
SELECT pg_temp.check((SELECT recovery_email FROM public.st_user_profiles WHERE app_user_id = 'lab_1') = 'lee.recovery@example.test', 'profile stores recovery');

-- Unused leftover invite at the recovery inbox: free it so this person receives the reset there.
RESET ROLE;
INSERT INTO auth.users (id, aud, role, email, created_at, last_sign_in_at) VALUES
  ('d7000000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', 'unused.invite@example.test', now(), NULL)
ON CONFLICT (id) DO NOTHING;
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('d1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT recovery_email FROM public.st_admin_set_recovery_email('d6000000-0000-0000-0000-000000000006', 'unused.invite@example.test')) = 'unused.invite@example.test', 'admin can set recovery to an unused leftover invite inbox');
SELECT pg_temp.check(pg_temp.auth_email('d6000000-0000-0000-0000-000000000006') = 'unused.invite@example.test', 'unused leftover invite is released so GoTrue emails this person');
SELECT pg_temp.check(pg_temp.auth_email('d7000000-0000-0000-0000-000000000007') LIKE 'released-%@invalid.labtrak.invalid', 'leftover invite no longer holds the inbox');
SELECT pg_temp.check((SELECT recovery_email FROM public.st_user_profiles WHERE app_user_id = 'lab_1') = 'unused.invite@example.test', 'profile stores recovery even when the inbox had to be freed');

-- A signed-in account already using that inbox: still save recovery, do not steal login.
SELECT pg_temp.check((SELECT recovery_email FROM public.st_admin_set_recovery_email('d6000000-0000-0000-0000-000000000006', 'admin.fake@example.test')) = 'admin.fake@example.test', 'save recovery even if another signed-in user owns that inbox');
SELECT pg_temp.check(pg_temp.auth_email('d1000000-0000-0000-0000-000000000001') = 'admin.fake@example.test', 'do not steal a signed-in login');
SELECT pg_temp.check(pg_temp.auth_email('d6000000-0000-0000-0000-000000000006') = 'unused.invite@example.test', 'this person keeps their own login when recovery is someone else signed-in');
SELECT pg_temp.check((SELECT recovery_email FROM public.st_user_profiles WHERE app_user_id = 'lab_1') = 'admin.fake@example.test', 'profile still stores the recovery inbox');

-- Everyone else is refused
SELECT pg_temp.check(pg_temp.denied('d2000000-0000-0000-0000-000000000002'), 'section_admin is refused');
SELECT pg_temp.check(pg_temp.denied('d3000000-0000-0000-0000-000000000003'), 'supplier is refused');
SELECT pg_temp.check(pg_temp.denied('d4000000-0000-0000-0000-000000000004'), 'pm is refused');
SELECT pg_temp.check(pg_temp.denied('d5000000-0000-0000-0000-000000000005'), 'ccrl is refused');
SELECT pg_temp.check(pg_temp.denied('d6000000-0000-0000-0000-000000000006'), 'inactive user is refused');
SELECT pg_temp.check(pg_temp.denied('99999999-0000-0000-0000-000000000009'), 'unknown signed-in user is refused');
SELECT pg_temp.check(pg_temp.denied_set('d2000000-0000-0000-0000-000000000002', 'd6000000-0000-0000-0000-000000000006', 'nope@example.test'), 'section_admin cannot set recovery');
SELECT pg_temp.check(pg_temp.denied_set('d3000000-0000-0000-0000-000000000003', 'd6000000-0000-0000-0000-000000000006', 'nope@example.test'), 'supplier cannot set someone else');

-- A signed-in person can set their own
SELECT pg_temp.as_user('d3000000-0000-0000-0000-000000000003');
SELECT pg_temp.check((SELECT recovery_email FROM public.st_set_my_recovery_email('dispatch.home@example.test')) = 'dispatch.home@example.test', 'user can set own recovery');
SELECT pg_temp.as_user('d1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT recovery_email FROM public.st_admin_people() WHERE app_user_id = 'sup_t1') = 'dispatch.home@example.test', 'admin sees the user-set recovery');

-- anon cannot even execute it
RESET ROLE;
SELECT pg_temp.check(NOT has_function_privilege('anon', 'public.st_admin_people()', 'EXECUTE'), 'anon has no EXECUTE');
SELECT pg_temp.check(NOT has_function_privilege('public', 'public.st_admin_people()', 'EXECUTE'), 'PUBLIC has no EXECUTE');
SELECT pg_temp.check(has_function_privilege('authenticated', 'public.st_admin_people()', 'EXECUTE'), 'authenticated has EXECUTE (role check guards it)');
SELECT pg_temp.check((SELECT prosecdef FROM pg_proc WHERE proname = 'st_admin_people'), 'function is SECURITY DEFINER');
SELECT pg_temp.check(NOT has_function_privilege('authenticated', 'public.st_write_recovery_email(uuid, text)', 'EXECUTE'), 'write helper is not granted to clients');
SELECT pg_temp.check(has_function_privilege('authenticated', 'public.st_admin_set_recovery_email(uuid, text)', 'EXECUTE'), 'admin setter is granted');
SELECT pg_temp.check(has_function_privilege('authenticated', 'public.st_set_my_recovery_email(text)', 'EXECUTE'), 'self setter is granted');

ROLLBACK;
