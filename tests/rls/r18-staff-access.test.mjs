#!/usr/bin/env node
// Repeatable offline RLS test for the R-18 staff access fix:
// supabase/migrations/20261230_r18_staff_access.sql and the same block at the end of
// supabase/migrations/20261229_rls_lockdown.sql.
// Uses @electric-sql/pglite (installed in node_modules or /tmp/rls-pglite/node_modules).

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const MIG = path.join(ROOT, 'supabase/migrations');
const LOCKDOWN = '20261229_rls_lockdown.sql';
const FIX = '20261230_r18_staff_access.sql';
const STAFF_TABLES = ['r18_labs', 'r18_sections', 'r18_revisions', 'r18_equipment', 'r18_reports', 'r18_users', 'r18_trainings'];

async function loadPGlite() {
  const candidates = [
    path.join(ROOT, 'node_modules/@electric-sql/pglite/dist/index.js'),
    '/tmp/rls-pglite/node_modules/@electric-sql/pglite/dist/index.js',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return (await import(c)).PGlite;
  }
  try {
    return (await import('@electric-sql/pglite')).PGlite;
  } catch {
    console.error('SKIP: @electric-sql/pglite not installed (run: npm i @electric-sql/pglite in /tmp/rls-pglite)');
    process.exit(0);
  }
}

const prepSql = (sql) => sql.replace(/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+pgcrypto\s*;/gi, '-- pgcrypto stubbed');
const read = (f) => prepSql(fs.readFileSync(path.join(MIG, f), 'utf8'));

const PGlite = await loadPGlite();

let pass = 0, fail = 0;
const failures = [];
function record(label, ok, detail) {
  if (ok) pass++;
  else { fail++; failures.push(label + (detail ? ': ' + detail : '')); }
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (!ok && detail ? ' (' + detail + ')' : ''));
}

async function freshDb() {
  const db = new PGlite();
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
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE,
      raw_user_meta_data jsonb DEFAULT '{}'::jsonb, raw_app_meta_data jsonb DEFAULT '{}'::jsonb,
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
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets(id),
      name text, owner uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
      metadata jsonb DEFAULT '{}'::jsonb
    );
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT ALL ON storage.buckets, storage.objects TO authenticated, service_role;
    GRANT SELECT ON storage.buckets, storage.objects TO anon;

    -- Base R-18 tables created before migrations (as in the other RLS suites)
    CREATE TABLE IF NOT EXISTS public.r18_labs (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT, type TEXT, address JSONB, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS public.r18_users (id TEXT PRIMARY KEY, lab_id TEXT, name TEXT, role TEXT, email TEXT, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS public.r18_trainings (id TEXT PRIMARY KEY, user_id TEXT, test_method TEXT, completed_date TIMESTAMPTZ, expires_date TIMESTAMPTZ, certified_by TEXT, notes TEXT, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS public.r18_equipment (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), lab_id UUID, name TEXT);
  `);
  await db.exec(prepSql(fs.readFileSync(path.join(ROOT, 'supabase/schema.sql'), 'utf8')));
  const migs = fs.readdirSync(MIG)
    .filter(f => f.endsWith('.sql') && !f.startsWith('20261229_rls_lockdown') && f !== FIX && f !== '20261113_ccrl_assessor.sql')
    .sort();
  for (const m of migs) await db.exec(read(m));

  // R-18 workspace tables that live only in the hosted database, plus the unused app_users table.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS public.r18_sections (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), lab_id UUID, title TEXT, content TEXT);
    CREATE TABLE IF NOT EXISTS public.r18_revisions (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), lab_id UUID, note TEXT);
    CREATE TABLE IF NOT EXISTS public.r18_reports (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), lab_id UUID, title TEXT);
    GRANT ALL ON public.r18_sections, public.r18_revisions, public.r18_reports TO authenticated;
    -- The old open policies the lockdown drops (USING (true)).
    DO $$ DECLARE t text; BEGIN
      FOREACH t IN ARRAY ARRAY['r18_labs','r18_sections','r18_revisions','r18_equipment','r18_reports','r18_users','r18_trainings'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS "Allow all" ON public.%I', t);
        EXECUTE format('CREATE POLICY "Allow all" ON public.%I FOR ALL USING (true) WITH CHECK (true)', t);
      END LOOP;
    END $$;
    CREATE TABLE IF NOT EXISTS public.app_users (id TEXT PRIMARY KEY, name TEXT);
    ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
    GRANT ALL ON public.app_users TO authenticated;
  `);
  return db;
}

const U = {
  admin: '00000000-0000-0000-0000-000000000001',
  lab: '00000000-0000-0000-0000-000000000003',
  field: '00000000-0000-0000-0000-000000000004',
  field2: '00000000-0000-0000-0000-000000000014',
  core: '00000000-0000-0000-0000-000000000006',
  supplier: '00000000-0000-0000-0000-000000000007',
  pm: '00000000-0000-0000-0000-000000000009',
  ccrl: '00000000-0000-0000-0000-000000000011',
};
const LAB = '70000000-0000-0000-0000-000000000001';
const TPL = '71000000-0000-0000-0000-000000000001';

async function seed(db) {
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${U.admin}', 'admin@test.local'), ('${U.lab}', 'lab@test.local'), ('${U.field}', 'field@test.local'),
      ('${U.field2}', 'field2@test.local'), ('${U.core}', 'core@test.local'), ('${U.supplier}', 'sup@test.local'),
      ('${U.pm}', 'pm@test.local'), ('${U.ccrl}', 'ccrl@test.local');
    INSERT INTO public.st_user_profiles (auth_user_id, app_user_id, display_name, role, can_approve_reports) VALUES
      ('${U.admin}', 'u-admin', 'Admin User', 'admin', true),
      ('${U.lab}', 'u-lab', 'Lab Tech', 'lab', false),
      ('${U.field}', 'u-field', 'Field Tech', 'field', false),
      ('${U.field2}', 'u-field2', 'Other Field Tech', 'field', false),
      ('${U.core}', 'u-core', 'Core Driller', 'core', false),
      ('${U.supplier}', 'sup-plant-a', 'Supplier A', 'supplier', false),
      ('${U.pm}', 'u-pm-a', 'PM Alice', 'pm', false),
      ('${U.ccrl}', 'u-ccrl', 'CCRL Assessor', 'ccrl', false);
    INSERT INTO public.r18_labs (id, name) VALUES ('${LAB}', 'Central Lab');
    INSERT INTO public.r18_sections (lab_id, title) VALUES ('${LAB}', 'Quality Manual');
    INSERT INTO public.r18_checklist_templates (id, lab_id, method_code, designation, edition, steps, status)
      VALUES ('${TPL}', 'lab-1', 'T 89', 'AASHTO T 89', '22', '[{"n":1}]'::jsonb, 'active');
    INSERT INTO public.r18_evaluations (lab_id, r18_user_id, tech_name, tech_labtrak_user_id, method_code, template_id, template_version, template_snapshot)
      VALUES ('lab-1', 'r-field', 'Field Tech', 'u-field', 'T 89', '${TPL}', 1, '{}'::jsonb),
             ('lab-1', 'r-field2', 'Other Field Tech', 'u-field2', 'T 89', '${TPL}', 1, '{}'::jsonb);
  `);
}

async function asUser(db, uid, sql) {
  await db.exec('BEGIN;');
  try {
    await db.exec(`SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', true); SELECT set_config('request.jwt.claim.role', 'authenticated', true);`);
    return await db.query(sql);
  } finally {
    await db.exec('ROLLBACK;');
  }
}

async function canRead(db, uid, tbl) {
  try { return (await asUser(db, uid, `SELECT * FROM public.${tbl}`)).rows.length; } catch { return -1; }
}
async function canInsert(db, uid, sql) {
  try { const r = await asUser(db, uid, sql); return (r.affectedRows || 0) > 0 || r.rows.length > 0; } catch { return false; }
}
async function affected(db, uid, sql) {
  try { const r = await asUser(db, uid, sql); return r.affectedRows || 0; } catch { return -1; }
}

async function staffPolicyTables(db) {
  const r = await db.query(`SELECT tablename FROM pg_policies WHERE schemaname = 'public' AND policyname = 'r18 staff all' ORDER BY tablename`);
  return r.rows.map(x => x.tablename);
}

// Same check Aaron ran live, which returned only app_users.
async function lockedTables(db) {
  const r = await db.query(`
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
      AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname AND p.permissive = 'PERMISSIVE')
    ORDER BY 1`);
  return r.rows.map(x => x.relname);
}

// approved_sources_dupes is an archive table: 20261212_source_supply_hardening.sql revokes
// every privilege on it from anon and authenticated, so no app role can reach it and it
// deliberately has no permissive policy. It is not in the live database's check result.
// The guard ignores tables no app role (anon, authenticated) holds any privilege on.
async function lockedReachableTables(db) {
  const r = await db.query(`
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
      AND (has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
           OR has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE'))
      AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname AND p.permissive = 'PERMISSIVE')
    ORDER BY 1`);
  return r.rows.map(x => x.relname);
}

async function checkAccess(db, tag) {
  for (const [role, uid] of [['lab', U.lab], ['field', U.field]]) {
    for (const tbl of ['r18_labs', 'r18_sections']) {
      const n = await canRead(db, uid, tbl);
      record(`${tag}: ${role} can select ${tbl}`, n >= 1, 'rows=' + n);
    }
    record(`${tag}: ${role} can insert r18_labs`, await canInsert(db, uid, `INSERT INTO public.r18_labs (name) VALUES ('New Lab') RETURNING id`));
    record(`${tag}: ${role} can insert r18_sections`, await canInsert(db, uid, `INSERT INTO public.r18_sections (lab_id, title) VALUES ('${LAB}', 'New') RETURNING id`));
  }
  for (const tbl of ['r18_labs', 'r18_sections']) {
    const n = await canRead(db, U.ccrl, tbl);
    record(`${tag}: ccrl can read ${tbl}`, n >= 1, 'rows=' + n);
  }
  record(`${tag}: ccrl cannot insert r18_labs`, !(await canInsert(db, U.ccrl, `INSERT INTO public.r18_labs (name) VALUES ('ccrl') RETURNING id`)));
  record(`${tag}: ccrl cannot insert r18_sections`, !(await canInsert(db, U.ccrl, `INSERT INTO public.r18_sections (lab_id, title) VALUES ('${LAB}', 'ccrl') RETURNING id`)));
  record(`${tag}: ccrl cannot update r18_labs`, (await affected(db, U.ccrl, `UPDATE public.r18_labs SET name = 'ccrl' WHERE id = '${LAB}'`)) <= 0);
  record(`${tag}: ccrl cannot delete r18_labs`, (await affected(db, U.ccrl, `DELETE FROM public.r18_labs WHERE id = '${LAB}'`)) <= 0);

  for (const [role, uid] of [['pm', U.pm], ['supplier', U.supplier], ['core', U.core]]) {
    for (const tbl of ['r18_labs', 'r18_sections']) {
      const n = await canRead(db, uid, tbl);
      record(`${tag}: ${role} cannot read ${tbl}`, n <= 0, 'rows=' + n);
    }
    record(`${tag}: ${role} cannot insert r18_labs`, !(await canInsert(db, uid, `INSERT INTO public.r18_labs (name) VALUES ('x') RETURNING id`)));
    record(`${tag}: ${role} cannot update r18_labs`, (await affected(db, uid, `UPDATE public.r18_labs SET name = 'x' WHERE id = '${LAB}'`)) <= 0);
  }

  const own = await asUser(db, U.field, 'SELECT tech_labtrak_user_id FROM public.r18_evaluations').then(r => r.rows.map(x => x.tech_labtrak_user_id)).catch(() => null);
  record(`${tag}: field user sees only their own r18_evaluations`,
    Array.isArray(own) && own.length === 1 && own[0] === 'u-field', JSON.stringify(own));

  for (const [role, uid] of [['lab', U.lab], ['field', U.field]]) {
    record(`${tag}: non-admin ${role} cannot insert r18_checklist_templates`,
      !(await canInsert(db, uid, `INSERT INTO public.r18_checklist_templates (lab_id, method_code, designation) VALUES ('lab-1', 'T 90', 'AASHTO T 90') RETURNING id`)));
    record(`${tag}: non-admin ${role} cannot update r18_checklist_templates`,
      (await affected(db, uid, `UPDATE public.r18_checklist_templates SET title = 'x' WHERE id = '${TPL}'`)) <= 0);
    record(`${tag}: non-admin ${role} cannot delete r18_checklist_templates`,
      (await affected(db, uid, `DELETE FROM public.r18_checklist_templates WHERE id = '${TPL}'`)) <= 0);
  }
  record(`${tag}: admin can insert r18_checklist_templates`,
    await canInsert(db, U.admin, `INSERT INTO public.r18_checklist_templates (lab_id, method_code, designation) VALUES ('lab-1', 'T 90', 'AASHTO T 90') RETURNING id`));

  const pol = await staffPolicyTables(db);
  record(`${tag}: "r18 staff all" exists only on the seven R-18 workspace tables`,
    JSON.stringify(pol) === JSON.stringify([...STAFF_TABLES].sort()), JSON.stringify(pol));

  const locked = await lockedTables(db);
  const reachable = await lockedReachableTables(db);
  record(`${tag}: guard - every RLS table an app role can reach, except app_users, has a permissive policy`,
    reachable.every(t => t === 'app_users'), 'locked=' + JSON.stringify(reachable));
  record(`${tag}: guard - tables with no permissive policy are only app_users and the revoked archive approved_sources_dupes`,
    locked.every(t => t === 'app_users' || t === 'approved_sources_dupes'), 'locked=' + JSON.stringify(locked));
  record(`${tag}: app_users stays locked`, locked.includes('app_users'), 'locked=' + JSON.stringify(locked));
}

// The fix migration must sort after the lockdown.
record('20261230_r18_staff_access.sql sorts after the lockdown', FIX > LOCKDOWN);
record('run-all.sh runs this suite', fs.readFileSync(path.join(ROOT, 'tests/run-all.sh'), 'utf8').includes('tests/rls/r18-staff-access.test.mjs'));

// ── Path A: existing database. Old lockdown (without the block), then the new migration. ──
{
  const db = await freshDb();
  const lockdown = read(LOCKDOWN);
  const marker = '-- R-18 staff access.';
  record('lockdown file contains the R-18 staff block', lockdown.includes(marker));
  const oldLockdown = lockdown.slice(0, lockdown.indexOf(marker)) + 'COMMIT;\n\nNOTIFY pgrst, \'reload schema\';\n';
  await db.exec(oldLockdown);
  await seed(db);
  const before = await canRead(db, U.lab, 'r18_labs');
  record('old lockdown alone hides r18_labs from lab staff (reproduces the bug)', before <= 0, 'rows=' + before);
  const lockedBefore = await lockedTables(db);
  // CCRL read is permissive, so these tables do not show up in the no-permissive-policy check.
  record('old lockdown: the no-permissive-policy check does not list the R-18 tables (they keep CCRL read)', !STAFF_TABLES.some(t => lockedBefore.includes(t)), JSON.stringify(lockedBefore));

  await db.exec(read(FIX));
  await db.exec(read(FIX));
  await checkAccess(db, 'lockdown + fix');

  // Re-running the corrected lockdown afterwards keeps staff access.
  await db.exec(lockdown);
  await checkAccess(db, 'lockdown + fix + lockdown re-run');
  await db.close();
}

// ── Path B: fresh install. Corrected lockdown run last, no separate fix. ──
{
  const db = await freshDb();
  await db.exec(read(LOCKDOWN));
  await db.exec(read(LOCKDOWN));
  await seed(db);
  await checkAccess(db, 'fresh install (corrected lockdown)');
  await db.close();
}

// ── Path C: fix applied before the lockdown (out of order) still ends correct. ──
{
  const db = await freshDb();
  await db.exec(read(FIX));
  await db.exec(read(LOCKDOWN));
  await seed(db);
  await checkAccess(db, 'fix then lockdown');
  await db.close();
}

console.log(`\n=== R-18 STAFF ACCESS TEST RESULTS ===\nTOTAL: ${pass} passed, ${fail} failed`);
for (const f of failures) console.log('  FAIL: ' + f);
if (fail > 0) process.exit(1);
