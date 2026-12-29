#!/usr/bin/env node
// Repeatable offline RLS isolation test for supabase/migrations/20261229_rls_lockdown.sql.
// Uses @electric-sql/pglite (installed in node_modules or /tmp/rls-pglite/node_modules).

import fs from 'fs';
import path from 'path';
import assert from 'assert';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

async function loadPGlite() {
  const candidates = [
    path.join(ROOT, 'node_modules/@electric-sql/pglite/dist/index.js'),
    '/tmp/rls-pglite/node_modules/@electric-sql/pglite/dist/index.js',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      const mod = await import(c);
      return mod.PGlite;
    }
  }
  try {
    const mod = await import('@electric-sql/pglite');
    return mod.PGlite;
  } catch {
    console.error('SKIP: @electric-sql/pglite not installed (run: npm i @electric-sql/pglite in /tmp/rls-pglite)');
    process.exit(0);
  }
}

function prepSql(sql) {
  return sql.replace(/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+pgcrypto\s*;/gi, '-- pgcrypto stubbed');
}

const PGlite = await loadPGlite();
const db = new PGlite();

// 1. Bootstrap simulated Supabase roles, auth schema, storage schema, and base R-18 tables
await db.exec(`
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
  END $$;

  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated, service_role;

  CREATE OR REPLACE FUNCTION public.digest(data text, type text) RETURNS bytea LANGUAGE sql IMMUTABLE AS $$
    SELECT decode(md5(data) || md5(data), 'hex');
  $$;
  CREATE OR REPLACE FUNCTION public.digest(data bytea, type text) RETURNS bytea LANGUAGE sql IMMUTABLE AS $$
    SELECT decode(md5(data) || md5(data), 'hex');
  $$;
  CREATE OR REPLACE FUNCTION public.gen_random_bytes(count int) RETURNS bytea LANGUAGE sql VOLATILE AS $$
    SELECT decode(substr(md5(random()::text || clock_timestamp()::text) || md5(random()::text), 1, count * 2), 'hex');
  $$;

  CREATE SCHEMA IF NOT EXISTS auth;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  CREATE TABLE IF NOT EXISTS auth.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text UNIQUE,
    raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
    raw_app_meta_data jsonb DEFAULT '{}'::jsonb,
    created_at timestamptz DEFAULT now()
  );
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $$;
  CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
    SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), current_user::text);
  $$;
  CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  $$;

  CREATE SCHEMA IF NOT EXISTS storage;
  GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
  CREATE TABLE IF NOT EXISTS storage.buckets (
    id text PRIMARY KEY, name text NOT NULL, public boolean DEFAULT false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  CREATE TABLE IF NOT EXISTS storage.objects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket_id text REFERENCES storage.buckets(id),
    name text, owner uuid,
    created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
    metadata jsonb DEFAULT '{}'::jsonb
  );
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  GRANT ALL ON storage.buckets, storage.objects TO authenticated, service_role;
  GRANT SELECT ON storage.buckets, storage.objects TO anon;

  -- Base R-18 tables created before migrations
  CREATE TABLE IF NOT EXISTS public.r18_labs (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT, type TEXT, address JSONB, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
  CREATE TABLE IF NOT EXISTS public.r18_users (id TEXT PRIMARY KEY, lab_id TEXT, name TEXT, role TEXT, email TEXT, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
  CREATE TABLE IF NOT EXISTS public.r18_trainings (id TEXT PRIMARY KEY, user_id TEXT, test_method TEXT, completed_date TIMESTAMPTZ, expires_date TIMESTAMPTZ, certified_by TEXT, notes TEXT, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
  CREATE TABLE IF NOT EXISTS public.r18_equipment (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), lab_id UUID, name TEXT);
`);

// 2. Apply schema.sql + all migrations (skipping rollback & the buggy legacy 20261113_ccrl_assessor.sql which 20261229 supersedes)
await db.exec(prepSql(fs.readFileSync(path.join(ROOT, 'supabase/schema.sql'), 'utf8')));

const migDir = path.join(ROOT, 'supabase/migrations');
const migs = fs.readdirSync(migDir)
  .filter(f => f.endsWith('.sql') && !f.includes('rollback') && f !== '20261229_rls_lockdown.sql' && f !== '20261113_ccrl_assessor.sql')
  .sort();

for (const m of migs) {
  const sql = prepSql(fs.readFileSync(path.join(migDir, m), 'utf8'));
  await db.exec(sql);
}

// Apply 20261229_rls_lockdown.sql TWICE to verify idempotency
const lockdownSql = prepSql(fs.readFileSync(path.join(migDir, '20261229_rls_lockdown.sql'), 'utf8'));
await db.exec(lockdownSql);
await db.exec(lockdownSql);
console.log('OK: schema + ' + migs.length + ' migrations + 20261229_rls_lockdown.sql (applied twice, idempotent)');

// 3. Seed users for every role
const U = {
  admin:        '00000000-0000-0000-0000-000000000001',
  section_admin:'00000000-0000-0000-0000-000000000002',
  lab:          '00000000-0000-0000-0000-000000000003',
  field:        '00000000-0000-0000-0000-000000000004',
  concrete:     '00000000-0000-0000-0000-000000000005',
  core:         '00000000-0000-0000-0000-000000000006',
  supplier_a:   '00000000-0000-0000-0000-000000000007',
  supplier_b:   '00000000-0000-0000-0000-000000000008',
  pm_a:         '00000000-0000-0000-0000-000000000009',
  pm_b:         '00000000-0000-0000-0000-000000000010',
  ccrl:         '00000000-0000-0000-0000-000000000011',
  consultant_a: '00000000-0000-0000-0000-000000000012',
  consultant_b: '00000000-0000-0000-0000-000000000013',
};

const P = {
  projA: '10000000-0000-0000-0000-000000000001',
  projB: '10000000-0000-0000-0000-000000000002',
  sampA_done: '20000000-0000-0000-0000-000000000001',
  sampA_pend: '20000000-0000-0000-0000-000000000002',
  sampB_done: '20000000-0000-0000-0000-000000000003',
  sosA: '30000000-0000-0000-0000-000000000001',
  sosB: '30000000-0000-0000-0000-000000000002',
  ftA_dens: '40000000-0000-0000-0000-000000000001',
  ftA_core: '40000000-0000-0000-0000-000000000002',
  ftB_dens: '40000000-0000-0000-0000-000000000003',
  cdA: '50000000-0000-0000-0000-000000000001',
  ticketA: '60000000-0000-0000-0000-000000000001',
  ticketB: '60000000-0000-0000-0000-000000000002',
  r18Lab: '70000000-0000-0000-0000-000000000001',
  r18Equip: '70000000-0000-0000-0000-000000000003',
  r18Proc: '70000000-0000-0000-0000-000000000002',
};

await db.exec(`
  INSERT INTO auth.users (id, email) VALUES
    ('${U.admin}', 'admin@test.local'),
    ('${U.section_admin}', 'secadmin@test.local'),
    ('${U.lab}', 'lab@test.local'),
    ('${U.field}', 'field@test.local'),
    ('${U.concrete}', 'conc@test.local'),
    ('${U.core}', 'core@test.local'),
    ('${U.supplier_a}', 'supa@test.local'),
    ('${U.supplier_b}', 'supb@test.local'),
    ('${U.pm_a}', 'pma@test.local'),
    ('${U.pm_b}', 'pmb@test.local'),
    ('${U.ccrl}', 'ccrl@test.local'),
    ('${U.consultant_a}', 'consa@test.local'),
    ('${U.consultant_b}', 'consb@test.local');

  INSERT INTO public.st_user_profiles (auth_user_id, app_user_id, display_name, role, can_approve_reports) VALUES
    ('${U.admin}', 'u-admin', 'Admin User', 'admin', true),
    ('${U.section_admin}', 'u-secadmin', 'Section Admin', 'section_admin', true),
    ('${U.lab}', 'u-lab', 'Lab Tech', 'lab', false),
    ('${U.field}', 'u-field', 'Field Tech', 'field', false),
    ('${U.concrete}', 'u-conc', 'Concrete Tech', 'concrete', false),
    ('${U.core}', 'u-core', 'Core Driller', 'core', false),
    ('${U.supplier_a}', 'sup-plant-a', 'Supplier A', 'supplier', false),
    ('${U.supplier_b}', 'sup-plant-b', 'Supplier B', 'supplier', false),
    ('${U.pm_a}', 'u-pm-a', 'PM Alice', 'pm', false),
    ('${U.pm_b}', 'u-pm-b', 'PM Bob', 'pm', false),
    ('${U.ccrl}', 'u-ccrl', 'CCRL Assessor', 'ccrl', false),
    ('${U.consultant_a}', 'u-cons-a', 'Consultant A', 'consultant', false),
    ('${U.consultant_b}', 'u-cons-b', 'Consultant B', 'consultant', false);

  INSERT INTO public.st_users (id, name, role) VALUES
    ('u-admin', 'Admin User', 'admin'),
    ('u-pm-a', 'PM Alice', 'pm'),
    ('u-pm-b', 'PM Bob', 'pm'),
    ('u-cons-a', 'Consultant A', 'consultant'),
    ('u-cons-b', 'Consultant B', 'consultant');

  INSERT INTO public.labtrak_shared (id, payload) VALUES
    ('config', '{"theme":"default"}'::jsonb),
    ('sos', '{"sources":[]}'::jsonb);

  INSERT INTO public.projects (id, contract, road, project_manager) VALUES
    ('${P.projA}', 'T2026-001', 'Route 1 North', 'u-pm-a'),
    ('${P.projB}', 'T2026-002', 'Route 13 South', 'u-pm-b');

  INSERT INTO public.consultant_projects (consultant_user_id, project_id) VALUES
    ('u-cons-a', '${P.projA}'),
    ('u-cons-b', '${P.projB}');

  INSERT INTO public.samples (id, test_no, contract, status, archived) VALUES
    ('${P.sampA_done}', 'T-1001', 'T2026-001', 'approved', false),
    ('${P.sampA_pend}', 'T-1002', 'T2026-001', 'pending', false),
    ('${P.sampB_done}', 'T-1003', 'T2026-002', 'complete', false);

  INSERT INTO public.sos_letters (id, contract, title) VALUES
    ('${P.sosA}', 'T2026-001', 'Letter A'),
    ('${P.sosB}', 'T2026-002', 'Letter B');

  INSERT INTO public.field_tests (id, test_no, contract, field_workflow) VALUES
    ('${P.ftA_dens}', 'FT-1', 'T2026-001', 'density'),
    ('${P.ftA_core}', 'FT-2', 'T2026-001', 'core_drill'),
    ('${P.ftB_dens}', 'FT-3', 'T2026-002', 'density');

  INSERT INTO public.core_drills (id, field_test_id, contract, core_no) VALUES
    ('${P.cdA}', '${P.ftA_core}', 'T2026-001', 'C-1');

  INSERT INTO public.supplier_profiles (plant_key, company_id, company_name, address, contact_name, phone, email, logo_data) VALUES
    ('sup-plant-a', 'comp-a', 'Alpha Concrete', '100 Main St', 'Alice', '302-555-0101', 'a@alpha.test', 'data:image/png;base64,iVBORw0KGgo='),
    ('sup-plant-b', 'comp-b', 'Beta Concrete',  '200 Oak Ave', 'Bob',   '302-555-0102', 'b@beta.test', 'data:image/png;base64,iVBORw0KGgo=');

  INSERT INTO public.mix_designs (id, owner_id, company_id, name, supplier, plant, status) VALUES
    ('mix-a', 'sup-plant-a', 'comp-a', 'Mix A-4000', 'Alpha Concrete', 'Plant A', 'pending'),
    ('mix-b', 'sup-plant-b', 'comp-b', 'Mix B-4000', 'Beta Concrete', 'Plant B', 'pending');

  INSERT INTO public.concrete_sets (id, test_no, contract, supplier, owner_id, company_id, materials) VALUES
    ('set-a', 'CS-1', 'T2026-001', 'Alpha Concrete', 'sup-plant-a', 'comp-a', '{"_labtrak":{"approval":{"status":"approved"}}}'::jsonb),
    ('set-b', 'CS-2', 'T2026-002', 'Beta Concrete',  'sup-plant-b', 'comp-b', '{"_labtrak":{"approval":{"status":"approved"}}}'::jsonb);

  INSERT INTO public.concrete_cylinders (id, set_id, break_age, status, strength_psi) VALUES
    ('cyl-a', 'set-a', 28, 'broken', 4500),
    ('cyl-b', 'set-b', 28, 'broken', 4800);

  INSERT INTO public.concrete_tickets (id, owner_id, company_id, supplier_name, plant, ticket_no, ticket_date, quantity_cy, status, qr_token) VALUES
    ('${P.ticketA}', 'sup-plant-a', 'comp-a', 'Alpha Concrete', 'Plant A', 'TK-A1', '2026-12-29', 10.0, 'issued', 'qr-token-a1'),
    ('${P.ticketB}', 'sup-plant-b', 'comp-b', 'Beta Concrete',  'Plant B', 'TK-B1', '2026-12-29', 10.0, 'issued', 'qr-token-b1');

  INSERT INTO public.st_cal_notes (user_id, date, text) VALUES ('u-admin', '2026-12-29', 'Staff calendar note');
  INSERT INTO public.st_hub_notes (hub, user_id, date, text) VALUES ('lab', 'u-admin', '2026-12-29', 'Staff hub note');
  INSERT INTO public.st_audit_log (action, entity_type) VALUES ('seed', 'system');
  INSERT INTO public.borelog_projects (id, name) VALUES ('bl-1', 'Boring Project 1');
  INSERT INTO public.r18_labs (id, name) VALUES ('${P.r18Lab}', 'Central Lab');
  INSERT INTO public.r18_equipment (id, lab_id, name) VALUES ('${P.r18Equip}', '${P.r18Lab}', 'Oven 1');
  INSERT INTO public.r18_procedures (id, lab_id, equipment_id, procedure_type, name) VALUES ('${P.r18Proc}', '${P.r18Lab}', '${P.r18Equip}', 'calibration', 'T-89 Procedure');
  INSERT INTO storage.objects (bucket_id, name) VALUES
    ('concrete-tickets', 'sup-plant-a/tk1.pdf'),
    ('concrete-tickets', 'sup-plant-b/tk2.pdf'),
    ('concrete-tickets', 'field-photo/fp1.jpg');
`);

// Helper to run queries as a specific authenticated user or anon
async function asRole(roleName, uid, fn) {
  await db.exec('BEGIN;');
  try {
    if (roleName === 'anon') {
      await db.exec("SET LOCAL ROLE anon; SELECT set_config('request.jwt.claim.sub', '', true); SELECT set_config('request.jwt.claim.role', 'anon', true);");
    } else {
      await db.exec(`SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', true); SELECT set_config('request.jwt.claim.role', 'authenticated', true);`);
    }
    return await fn();
  } finally {
    await db.exec('ROLLBACK;');
  }
}

const stats = {};
function record(role, label, ok, detail) {
  if (!stats[role]) stats[role] = { pass: 0, fail: 0, failures: [] };
  if (ok) stats[role].pass++;
  else {
    stats[role].fail++;
    stats[role].failures.push(label + (detail ? ': ' + detail : ''));
  }
}

async function expectOk(role, uid, label, sql, checkFn) {
  try {
    const res = await asRole(role, uid, () => db.query(sql));
    const ok = checkFn ? checkFn(res) : true;
    record(role, label, ok, ok ? '' : 'unexpected result: ' + JSON.stringify(res.rows));
  } catch (e) {
    record(role, label, false, e.message.split('\n')[0]);
  }
}

async function expectDeniedOrEmpty(role, uid, label, sql, mode = 'error') {
  try {
    const res = await asRole(role, uid, () => db.query(sql));
    if (mode === 'empty') {
      record(role, label, res.rows.length === 0, 'expected 0 rows, got ' + res.rows.length);
    } else if (mode === 'zero_affected') {
      record(role, label, (res.affectedRows || 0) === 0 && res.rows.length === 0, 'expected 0 affected rows');
    } else {
      record(role, label, false, 'expected error, succeeded with ' + res.rows.length + ' rows');
    }
  } catch (e) {
    record(role, label, true);
  }
}

// ── ANON ──────────────────────────────────────────────────────────
for (const tbl of ['projects', 'samples', 'st_users', 'st_user_profiles', 'field_tests', 'concrete_sets', 'mix_designs', 'supplier_profiles', 'sos_letters', 'r18_procedures', 'concrete_sets_supplier', 'concrete_tickets_supplier']) {
  await expectDeniedOrEmpty('anon', null, 'anon denied SELECT ' + tbl, `SELECT * FROM public.${tbl}`, 'error');
}
await expectDeniedOrEmpty('anon', null, 'anon denied storage concrete-tickets', `SELECT * FROM storage.objects WHERE bucket_id = 'concrete-tickets'`, 'empty');

// ── ADMIN & SECTION_ADMIN ─────────────────────────────────────────
for (const [r, uid] of [['admin', U.admin], ['section_admin', U.section_admin]]) {
  await expectOk(r, uid, 'reads all projects', 'SELECT id FROM public.projects', res => res.rows.length === 2);
  await expectOk(r, uid, 'inserts project', "INSERT INTO public.projects (contract, road) VALUES ('T2026-999', 'Test Rd') RETURNING id", res => res.rows.length === 1);
  await expectDeniedOrEmpty(r, uid, 'cannot hard-delete project', `DELETE FROM public.projects WHERE id = '${P.projA}'`, 'zero_affected');
  await expectOk(r, uid, 'reads & writes st_cal_notes', "INSERT INTO public.st_cal_notes (user_id, date, text) VALUES ('u-admin', '2026-12-30', 'ok') RETURNING id", res => res.rows.length === 1);
  await expectOk(r, uid, 'reads all profiles', 'SELECT id FROM public.st_user_profiles', res => res.rows.length >= 13);
  await expectOk(r, uid, 'reads r18_procedures', 'SELECT id FROM public.r18_procedures', res => res.rows.length === 1);
}

// ── LAB / FIELD / CONCRETE (STAFF) ────────────────────────────────
await expectOk('lab', U.lab, 'reads all projects', 'SELECT id FROM public.projects', res => res.rows.length === 2);
await expectOk('lab', U.lab, 'inserts sample', "INSERT INTO public.samples (contract, status) VALUES ('T2026-001', 'pending') RETURNING id", res => res.rows.length === 1);
await expectDeniedOrEmpty('lab', U.lab, 'cannot hard-delete sample', `DELETE FROM public.samples WHERE id = '${P.sampA_done}'`, 'zero_affected');
await expectOk('lab', U.lab, 'writes st_hub_notes', "INSERT INTO public.st_hub_notes (hub, user_id, date, text) VALUES ('lab', 'u-lab', '2026-12-30', 'hi') RETURNING id", res => res.rows.length === 1);
await expectOk('lab', U.lab, 'reads only self profile', 'SELECT auth_user_id FROM public.st_user_profiles', res => res.rows.length === 1 && res.rows[0].auth_user_id === U.lab);
await expectDeniedOrEmpty('lab', U.lab, 'cannot insert project', "INSERT INTO public.projects (contract) VALUES ('T-NO')", 'error');

await expectOk('field', U.field, 'reads & writes field_tests', "INSERT INTO public.field_tests (contract, field_workflow) VALUES ('T2026-001', 'density') RETURNING id", res => res.rows.length === 1);
await expectOk('field', U.field, 'reads & writes core_drills', `INSERT INTO public.core_drills (field_test_id, contract, core_no) VALUES ('${P.ftA_core}', 'T2026-001', 'C-2') RETURNING id`, res => res.rows.length === 1);
await expectOk('field', U.field, 'uploads field-photo storage', "INSERT INTO storage.objects (bucket_id, name) VALUES ('concrete-tickets', 'field-photo/new.jpg') RETURNING id", res => res.rows.length === 1);

await expectOk('concrete', U.concrete, 'reads & writes concrete_sets', "INSERT INTO public.concrete_sets (id, test_no, contract) VALUES ('set-new', 'CS-9', 'T2026-001') RETURNING id", res => res.rows.length === 1);
await expectOk('concrete', U.concrete, 'reads mix_designs', 'SELECT id FROM public.mix_designs', res => res.rows.length === 2);
await expectOk('concrete', U.concrete, 'reads concrete_tickets', 'SELECT id FROM public.concrete_tickets', res => res.rows.length === 2);

// ── CORE ──────────────────────────────────────────────────────────
await expectOk('core', U.core, 'reads core_drills', 'SELECT id FROM public.core_drills', res => res.rows.length === 1);
await expectOk('core', U.core, 'reads ONLY core_drill field_tests', 'SELECT id, field_workflow FROM public.field_tests', res => res.rows.length === 1 && res.rows[0].field_workflow === 'core_drill');
await expectDeniedOrEmpty('core', U.core, 'cannot insert density field_test', "INSERT INTO public.field_tests (contract, field_workflow) VALUES ('T2026-001', 'density')", 'error');
await expectDeniedOrEmpty('core', U.core, 'excluded from samples', 'SELECT id FROM public.samples', 'empty');
await expectDeniedOrEmpty('core', U.core, 'excluded from projects', 'SELECT id FROM public.projects', 'empty');
await expectDeniedOrEmpty('core', U.core, 'cannot write labtrak_shared', "UPDATE public.labtrak_shared SET payload = '{}'::jsonb WHERE id = 'config'", 'zero_affected');

// ── SUPPLIER A vs SUPPLIER B ──────────────────────────────────────
for (const [r, uid, ownComp, ownPlant, otherPlant, ownMix, otherMix] of [
  ['supplier_a', U.supplier_a, 'comp-a', 'sup-plant-a', 'sup-plant-b', 'mix-a', 'mix-b'],
  ['supplier_b', U.supplier_b, 'comp-b', 'sup-plant-b', 'sup-plant-a', 'mix-b', 'mix-a'],
]) {
  await expectOk(r, uid, 'reads ONLY own supplier_profile', 'SELECT company_id FROM public.supplier_profiles', res => res.rows.length === 1 && res.rows[0].company_id === ownComp);
  await expectOk(r, uid, 'reads ONLY own mix_designs', 'SELECT id FROM public.mix_designs', res => res.rows.length === 1 && res.rows[0].id === ownMix);
  await expectOk(r, uid, 'reads ONLY own concrete_sets_supplier view', 'SELECT company_id FROM public.concrete_sets_supplier', res => res.rows.length === 1 && res.rows[0].company_id === ownComp);
  await expectOk(r, uid, 'reads ONLY own concrete_cylinders_supplier view', 'SELECT id FROM public.concrete_cylinders_supplier', res => res.rows.length === 1);
  await expectOk(r, uid, 'reads ONLY own concrete_tickets_supplier view', 'SELECT company_id FROM public.concrete_tickets_supplier', res => res.rows.length === 1 && res.rows[0].company_id === ownComp);
  await expectDeniedOrEmpty(r, uid, 'excluded from base concrete_sets', 'SELECT id FROM public.concrete_sets', 'empty');
  await expectDeniedOrEmpty(r, uid, 'excluded from base concrete_tickets', 'SELECT id FROM public.concrete_tickets', 'empty');
  await expectDeniedOrEmpty(r, uid, 'excluded from samples', 'SELECT id FROM public.samples', 'empty');
  await expectDeniedOrEmpty(r, uid, 'excluded from projects', 'SELECT id FROM public.projects', 'empty');
  await expectDeniedOrEmpty(r, uid, 'excluded from st_users', 'SELECT id FROM public.st_users', 'empty');
  await expectDeniedOrEmpty(r, uid, 'cannot update other supplier mix', `UPDATE public.mix_designs SET name = 'hacked' WHERE id = '${otherMix}'`, 'zero_affected');
  await expectOk(r, uid, 'reads ONLY own storage folder', "SELECT name FROM storage.objects WHERE bucket_id = 'concrete-tickets'", res => res.rows.length === 1 && res.rows[0].name.startsWith(ownPlant + '/'));
  await expectDeniedOrEmpty(r, uid, 'cannot upload to other plant storage folder', `INSERT INTO storage.objects (bucket_id, name) VALUES ('concrete-tickets', '${otherPlant}/bad.pdf')`, 'error');
}

// ── PM A vs PM B ──────────────────────────────────────────────────
for (const [r, uid, ownContract, ownProj] of [
  ['pm_a', U.pm_a, 'T2026-001', P.projA],
  ['pm_b', U.pm_b, 'T2026-002', P.projB],
]) {
  await expectOk(r, uid, 'reads ONLY own project', 'SELECT id, contract FROM public.projects', res => res.rows.length === 1 && res.rows[0].id === ownProj);
  await expectOk(r, uid, 'reads ONLY own sos_letters', 'SELECT contract FROM public.sos_letters', res => res.rows.length === 1 && res.rows[0].contract === ownContract);
  await expectOk(r, uid, 'reads ONLY own samples', 'SELECT contract FROM public.samples', res => res.rows.length >= 1 && res.rows.every(x => x.contract === ownContract));
  await expectOk(r, uid, 'reads ONLY own field_tests', 'SELECT contract FROM public.field_tests', res => res.rows.length >= 1 && res.rows.every(x => x.contract === ownContract));
  await expectOk(r, uid, 'reads ONLY own concrete_sets', 'SELECT contract FROM public.concrete_sets', res => res.rows.length === 1 && res.rows[0].contract === ownContract);
  await expectOk(r, uid, 'reads ONLY own concrete_cylinders', 'SELECT set_id FROM public.concrete_cylinders', res => res.rows.length === 1);
  await expectDeniedOrEmpty(r, uid, 'excluded from core_drills', 'SELECT id FROM public.core_drills', 'empty');
  await expectDeniedOrEmpty(r, uid, 'excluded from mix_designs', 'SELECT id FROM public.mix_designs', 'empty');
  await expectDeniedOrEmpty(r, uid, 'excluded from r18_procedures', 'SELECT id FROM public.r18_procedures', 'empty');
  await expectDeniedOrEmpty(r, uid, 'excluded from st_cal_notes', 'SELECT id FROM public.st_cal_notes', 'empty');
  await expectDeniedOrEmpty(r, uid, 'excluded from borelog_projects', 'SELECT id FROM public.borelog_projects', 'empty');
  await expectDeniedOrEmpty(r, uid, 'cannot write st_cal_notes', "INSERT INTO public.st_cal_notes (user_id, date, text) VALUES ('u-pm-a', '2026-12-29', 'no')", 'error');
  await expectDeniedOrEmpty(r, uid, 'cannot write st_hub_notes', "INSERT INTO public.st_hub_notes (hub, user_id, date, text) VALUES ('lab', 'u-pm-a', '2026-12-29', 'no')", 'error');
  await expectDeniedOrEmpty(r, uid, 'cannot write st_audit_log', "INSERT INTO public.st_audit_log (entity_type, action) VALUES ('sample', 'pm-bad')", 'error');
  await expectDeniedOrEmpty(r, uid, 'cannot write samples', "INSERT INTO public.samples (contract) VALUES ('T2026-001')", 'error');
  await expectDeniedOrEmpty(r, uid, 'cannot write labtrak_shared', "UPDATE public.labtrak_shared SET payload = '{}'::jsonb WHERE id = 'config'", 'zero_affected');
}

// ── CCRL ──────────────────────────────────────────────────────────
await expectOk('ccrl', U.ccrl, 'reads r18_procedures', 'SELECT id FROM public.r18_procedures', res => res.rows.length === 1);
await expectOk('ccrl', U.ccrl, 'reads r18_labs', 'SELECT id FROM public.r18_labs', res => res.rows.length === 1);
await expectDeniedOrEmpty('ccrl', U.ccrl, 'cannot insert r18_procedures', `INSERT INTO public.r18_procedures (lab_id, equipment_id, procedure_type, name) VALUES ('${P.r18Lab}', '${P.r18Equip}', 'calibration', 'no')`, 'error');
await expectDeniedOrEmpty('ccrl', U.ccrl, 'cannot update r18_procedures', `UPDATE public.r18_procedures SET name = 'no' WHERE id = '${P.r18Proc}'`, 'zero_affected');
await expectDeniedOrEmpty('ccrl', U.ccrl, 'excluded from projects', 'SELECT id FROM public.projects', 'empty');
await expectDeniedOrEmpty('ccrl', U.ccrl, 'excluded from samples', 'SELECT id FROM public.samples', 'empty');
await expectDeniedOrEmpty('ccrl', U.ccrl, 'excluded from field_tests', 'SELECT id FROM public.field_tests', 'empty');
await expectDeniedOrEmpty('ccrl', U.ccrl, 'excluded from concrete_sets', 'SELECT id FROM public.concrete_sets', 'empty');
await expectDeniedOrEmpty('ccrl', U.ccrl, 'excluded from borelog_projects', 'SELECT id FROM public.borelog_projects', 'empty');
await expectDeniedOrEmpty('ccrl', U.ccrl, 'excluded from st_cal_notes', 'SELECT id FROM public.st_cal_notes', 'empty');
await expectDeniedOrEmpty('ccrl', U.ccrl, 'cannot write st_cal_notes', "INSERT INTO public.st_cal_notes (user_id, date, text) VALUES ('u-ccrl', '2026-12-29', 'no')", 'error');
await expectDeniedOrEmpty('ccrl', U.ccrl, 'cannot write labtrak_glossary', "INSERT INTO public.labtrak_glossary (section, kind, value) VALUES ('soil', 'road', 'no')", 'error');

// ── CONSULTANT A vs CONSULTANT B (preserved from 20261224) ────────
for (const [r, uid, ownContract, ownProj] of [
  ['consultant_a', U.consultant_a, 'T2026-001', P.projA],
  ['consultant_b', U.consultant_b, 'T2026-002', P.projB],
]) {
  await expectOk(r, uid, 'reads ONLY assigned project', 'SELECT id FROM public.projects', res => res.rows.length === 1 && res.rows[0].id === ownProj);
  await expectOk(r, uid, 'reads ONLY assigned sos_letters', 'SELECT contract FROM public.sos_letters', res => res.rows.length === 1 && res.rows[0].contract === ownContract);
  await expectOk(r, uid, 'reads ONLY complete/approved assigned samples', 'SELECT contract, status FROM public.samples', res => res.rows.length === 1 && res.rows[0].contract === ownContract && (res.rows[0].status === 'complete' || res.rows[0].status === 'approved'));
  await expectDeniedOrEmpty(r, uid, 'excluded from field_tests', 'SELECT id FROM public.field_tests', 'empty');
  await expectDeniedOrEmpty(r, uid, 'excluded from concrete_sets', 'SELECT id FROM public.concrete_sets', 'empty');
  await expectDeniedOrEmpty(r, uid, 'excluded from r18_procedures', 'SELECT id FROM public.r18_procedures', 'empty');
  await expectDeniedOrEmpty(r, uid, 'cannot write samples', "INSERT INTO public.samples (contract) VALUES ('T2026-001')", 'error');
}

// ── ROLLBACK & RE-APPLY TEST ──────────────────────────────────────
const rollbackSql = prepSql(fs.readFileSync(path.join(migDir, '20261229_rls_lockdown_rollback.sql'), 'utf8'));
await db.exec(rollbackSql);
// After rollback, pm_a should be able to read field_tests again (proving rollback took effect)
const afterRollback = await asRole('pm_a', U.pm_a, () => db.query('SELECT id FROM public.field_tests'));
record('rollback', 'rollback applies cleanly and restores prior read policies', afterRollback.rows.length === 3, 'rows=' + afterRollback.rows.length);

// Re-apply lockdown after rollback and confirm isolation is back
await db.exec(lockdownSql);
const afterReapply = await asRole('pm_a', U.pm_a, () => db.query('SELECT contract FROM public.field_tests'));
record('rollback', 're-apply after rollback restores PM isolation', afterReapply.rows.length === 2 && afterReapply.rows.every(x => x.contract === 'T2026-001'), 'rows=' + JSON.stringify(afterReapply.rows));

// Print summary
let totalPass = 0, totalFail = 0;
console.log('\n=== RLS LOCKDOWN TEST RESULTS ===');
for (const [role, s] of Object.entries(stats)) {
  totalPass += s.pass;
  totalFail += s.fail;
  console.log('  ' + role.padEnd(15) + ' pass=' + s.pass + ' fail=' + s.fail);
  for (const f of s.failures) console.log('    FAIL: ' + f);
}
console.log('TOTAL: ' + totalPass + ' passed, ' + totalFail + ' failed');
if (totalFail > 0) process.exit(1);
