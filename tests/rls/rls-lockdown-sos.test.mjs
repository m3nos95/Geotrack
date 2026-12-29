#!/usr/bin/env node
// Regression test for the labtrak_shared 'sos' exposure in the first version of
// supabase/migrations/20261229_rls_lockdown.sql, and for
// supabase/migrations/20261229_rls_lockdown_sos_hotfix.sql.
// Uses @electric-sql/pglite (installed in node_modules or /tmp/rls-pglite/node_modules).

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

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
const PGlite = await loadPGlite();
const MIG = path.join(ROOT, 'supabase/migrations');
const read = (f) => prepSql(fs.readFileSync(path.join(MIG, f), 'utf8'));

// The labtrak_shared read policy exactly as the first version of the lockdown created it
// (commit 0422dcf), which Aaron ran on the live database.
const ORIGINAL_LOCKDOWN_SHARED_READ = `
  DROP POLICY IF EXISTS "labtrak_shared staff read" ON public.labtrak_shared;
  CREATE POLICY "labtrak_shared staff read" ON public.labtrak_shared
    FOR SELECT TO authenticated
    USING (
      (SELECT public.st_current_role()) IS NOT NULL
      AND (SELECT public.st_current_role()) <> 'supplier'
    );
`;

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
    CREATE TABLE IF NOT EXISTS public.r18_labs (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT, type TEXT, address JSONB, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS public.r18_users (id TEXT PRIMARY KEY, lab_id TEXT, name TEXT, role TEXT, email TEXT, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS public.r18_trainings (id TEXT PRIMARY KEY, user_id TEXT, test_method TEXT, completed_date TIMESTAMPTZ, expires_date TIMESTAMPTZ, certified_by TEXT, notes TEXT, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS public.r18_equipment (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), lab_id UUID, name TEXT);
  `);
  await db.exec(prepSql(fs.readFileSync(path.join(ROOT, 'supabase/schema.sql'), 'utf8')));
  const migs = fs.readdirSync(MIG)
    .filter(f => f.endsWith('.sql') && !f.startsWith('20261229_rls_lockdown') && f !== '20261113_ccrl_assessor.sql')
    .sort();
  for (const m of migs) await db.exec(read(m));
  return db;
}

const ROLES = ['admin', 'section_admin', 'lab', 'field', 'concrete', 'hotmix', 'precast', 'chemlab',
  'core', 'supplier', 'pm', 'ccrl', 'consultant'];
const IDS = ['sos', 'custom_teams', 'hub_restrictions', 'src_materials', 'proctors', 'curve_families',
  'map_pins', 'map_style', 'gmail', 'r18_shortcuts', 'fc_prefs', 'home_tile_order'];
const uidOf = {};

async function seed(db) {
  let i = 1;
  for (const r of ROLES) {
    const uid = '00000000-0000-0000-0000-' + String(i++).padStart(12, '0');
    uidOf[r] = uid;
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1, $2)', [uid, r + '@test.local']);
    await db.query(
      'INSERT INTO public.st_user_profiles (auth_user_id, app_user_id, display_name, role) VALUES ($1, $2, $3, $4)',
      [uid, 'u-' + r, r, r]);
  }
  for (const id of IDS) {
    await db.query("INSERT INTO public.labtrak_shared (id, payload) VALUES ($1, '{}'::jsonb) ON CONFLICT DO NOTHING", [id]);
  }
}

async function as(db, role, sql, params) {
  await db.exec('BEGIN;');
  try {
    if (role === 'anon') {
      await db.exec("SET LOCAL ROLE anon; SELECT set_config('request.jwt.claim.sub', '', true);");
    } else {
      await db.exec(`SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uidOf[role]}', true);`);
    }
    const res = await db.query(sql, params);
    return { ok: true, rows: res.rows.length };
  } catch (e) {
    return { ok: false, rows: 0, err: e.message.split('\n')[0] };
  } finally {
    await db.exec('ROLLBACK;');
  }
}

// Access fingerprint per role and id: read / update / insert-when-absent / upsert.
async function fingerprint(db) {
  const out = {};
  for (const role of [...ROLES, 'anon']) {
    out[role] = {};
    for (const id of IDS) {
      const r = await as(db, role, 'SELECT id FROM public.labtrak_shared WHERE id = $1', [id]);
      const u = await as(db, role, "UPDATE public.labtrak_shared SET payload = '{\"t\":1}'::jsonb WHERE id = $1 RETURNING id", [id]);
      const up = await as(db, role, "INSERT INTO public.labtrak_shared (id, payload) VALUES ($1, '{}'::jsonb) ON CONFLICT (id) DO UPDATE SET payload = '{}'::jsonb RETURNING id", [id]);
      await db.query('DELETE FROM public.labtrak_shared WHERE id = $1', [id]);
      const ins = await as(db, role, "INSERT INTO public.labtrak_shared (id, payload) VALUES ($1, '{}'::jsonb) RETURNING id", [id]);
      await db.query("INSERT INTO public.labtrak_shared (id, payload) VALUES ($1, '{}'::jsonb)", [id]);
      out[role][id] = { read: r.ok && r.rows === 1, update: u.ok && u.rows === 1, upsert: up.ok && up.rows === 1, insert: ins.ok && ins.rows === 1 };
    }
  }
  return out;
}

async function sharedPolicies(db) {
  // 'labtrak_shared admin delete' is ignored: schema.sql (clean-install file) creates it, and DELETE is
  // revoked from authenticated on labtrak_shared, so it never grants anything.
  const res = await db.query("SELECT policyname, permissive, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'labtrak_shared' AND policyname <> 'labtrak_shared admin delete' ORDER BY policyname");
  return res.rows;
}

const stats = {};
function record(group, label, ok, detail) {
  if (!stats[group]) stats[group] = { pass: 0, fail: 0, failures: [] };
  if (ok) stats[group].pass++;
  else { stats[group].fail++; stats[group].failures.push(label + (detail ? ': ' + detail : '')); }
}

const OFFICE = ['admin', 'section_admin', 'lab'];
const NON_SOS_READERS = [...OFFICE, 'field', 'concrete', 'hotmix', 'precast', 'chemlab', 'core', 'ccrl', 'consultant'];
const NON_SOS_WRITERS_AFTER_LOCKDOWN = [...OFFICE, 'field', 'concrete', 'hotmix', 'precast', 'chemlab'];

function checkTarget(group, fp, label) {
  for (const role of [...ROLES, 'anon']) {
    const sos = fp[role].sos;
    const wantSosRead = OFFICE.includes(role);
    record(group, label + ': ' + role + (wantSosRead ? ' can read sos' : ' cannot read sos'), sos.read === wantSosRead, JSON.stringify(sos));
    const wantSosWrite = OFFICE.includes(role);
    record(group, label + ': ' + role + (wantSosWrite ? ' can write sos' : ' cannot write sos'),
      sos.update === wantSosWrite && sos.insert === wantSosWrite && sos.upsert === wantSosWrite, JSON.stringify(sos));
    for (const id of IDS.filter(x => x !== 'sos')) {
      const cell = fp[role][id];
      const wantRead = NON_SOS_READERS.includes(role);
      const wantWrite = NON_SOS_WRITERS_AFTER_LOCKDOWN.includes(role);
      record(group, label + ': ' + role + ' ' + id + ' read=' + wantRead + ' write=' + wantWrite,
        cell.read === wantRead && cell.update === wantWrite && cell.insert === wantWrite && cell.upsert === wantWrite,
        JSON.stringify(cell));
    }
  }
}

function diffFp(a, b, { ignoreCoreWrites = false } = {}) {
  const diffs = [];
  for (const role of Object.keys(a)) {
    for (const id of Object.keys(a[role])) {
      for (const k of ['read', 'update', 'upsert', 'insert']) {
        if (ignoreCoreWrites && role === 'core' && k !== 'read') continue;
        if (a[role][id][k] !== b[role][id][k]) diffs.push(role + '/' + id + '/' + k + ': ' + a[role][id][k] + ' -> ' + b[role][id][k]);
      }
    }
  }
  return diffs;
}

// ── Database A: what Aaron ran (original lockdown), then the hotfix ─────────
const A = await freshDb();
await seed(A);
const pre = await fingerprint(A);
const prePolicies = JSON.stringify(await sharedPolicies(A));

// Sanity: pre-lockdown expectations
for (const role of ['pm', 'consultant', 'ccrl', 'core', 'field', 'concrete', 'supplier', 'anon']) {
  record('pre-lockdown', role + ' cannot read sos before lockdown', pre[role].sos.read === false);
}
for (const role of OFFICE) record('pre-lockdown', role + ' can read sos before lockdown', pre[role].sos.read === true);
for (const role of ['pm', 'supplier', 'anon']) record('pre-lockdown', role + ' cannot read fc_prefs before lockdown', pre[role].fc_prefs.read === false);
for (const role of NON_SOS_READERS) record('pre-lockdown', role + ' can read fc_prefs before lockdown', pre[role].fc_prefs.read === true);

await A.exec(read('20261229_rls_lockdown.sql'));
await A.exec(ORIGINAL_LOCKDOWN_SHARED_READ);
const exposed = await fingerprint(A);
const leaked = ['pm', 'consultant', 'ccrl', 'core', 'field', 'concrete'].filter(r => exposed[r].sos.read);
record('original-lockdown', 'original lockdown exposed sos (reproduces the regression)', leaked.length === 6, 'leaked=' + leaked.join(','));
record('original-lockdown', 'original lockdown let pm read other shared rows', exposed.pm.fc_prefs.read === true);

await A.exec(read('20261229_rls_lockdown_sos_hotfix.sql'));
const fixed = await fingerprint(A);
checkTarget('lockdown+hotfix', fixed, 'after original lockdown + hotfix');
const dHot = diffFp(pre, fixed, { ignoreCoreWrites: true });
record('lockdown+hotfix', 'reads match pre-lockdown for every role and id; writes match except core (lockdown made core read-only)', dHot.length === 0, dHot.join('; '));
const fixedPolicies = JSON.stringify(await sharedPolicies(A));
await A.exec(read('20261229_rls_lockdown_sos_hotfix.sql'));
record('lockdown+hotfix', 'hotfix is idempotent (second run changes nothing)',
  JSON.stringify(await sharedPolicies(A)) === fixedPolicies && diffFp(fixed, await fingerprint(A)).length === 0);

// Hotfix, then rollback restores pre-lockdown labtrak_shared access
await A.exec(read('20261229_rls_lockdown_rollback.sql'));
const rolledA = await fingerprint(A);
const dRollA = diffFp(pre, rolledA);
record('rollback', 'original lockdown + hotfix + rollback: labtrak_shared access matches pre-lockdown', dRollA.length === 0, dRollA.join('; '));
record('rollback', 'original lockdown + hotfix + rollback: labtrak_shared policies match pre-lockdown',
  JSON.stringify(await sharedPolicies(A)) === prePolicies, JSON.stringify(await sharedPolicies(A)));

// ── Database B: corrected lockdown on a fresh install ─────────────────────
const B = await freshDb();
await seed(B);
const preB = await fingerprint(B);
record('corrected-lockdown', 'fresh pre-lockdown state matches database A', diffFp(pre, preB).length === 0);
await B.exec(read('20261229_rls_lockdown.sql'));
const lockedB = await fingerprint(B);
const polB = JSON.stringify(await sharedPolicies(B));
await B.exec(read('20261229_rls_lockdown.sql'));
record('corrected-lockdown', 'corrected lockdown is idempotent', JSON.stringify(await sharedPolicies(B)) === polB);
checkTarget('corrected-lockdown', lockedB, 'after corrected lockdown');
record('corrected-lockdown', 'corrected lockdown gives the same labtrak_shared policies as original lockdown + hotfix', polB === fixedPolicies);
const dB = diffFp(fixed, lockedB);
record('corrected-lockdown', 'corrected lockdown access equals original lockdown + hotfix', dB.length === 0, dB.join('; '));

// Corrected lockdown followed by hotfix changes nothing
await B.exec(read('20261229_rls_lockdown_sos_hotfix.sql'));
record('corrected-lockdown', 'hotfix after corrected lockdown changes nothing',
  JSON.stringify(await sharedPolicies(B)) === polB && diffFp(lockedB, await fingerprint(B)).length === 0);

await B.exec(read('20261229_rls_lockdown_rollback.sql'));
const rolledB = await fingerprint(B);
const dRollB = diffFp(pre, rolledB);
record('rollback', 'corrected lockdown + rollback: labtrak_shared access matches pre-lockdown', dRollB.length === 0, dRollB.join('; '));
record('rollback', 'corrected lockdown + rollback: labtrak_shared policies match pre-lockdown',
  JSON.stringify(await sharedPolicies(B)) === prePolicies, JSON.stringify(await sharedPolicies(B)));

// Re-apply corrected lockdown after rollback
await B.exec(read('20261229_rls_lockdown.sql'));
record('corrected-lockdown', 're-apply after rollback restores the corrected rules', diffFp(lockedB, await fingerprint(B)).length === 0);

// ── Database C: original lockdown, then rollback directly ─────────────────
const C = await freshDb();
await seed(C);
await C.exec(read('20261229_rls_lockdown.sql'));
await C.exec(ORIGINAL_LOCKDOWN_SHARED_READ);
await C.exec(read('20261229_rls_lockdown_rollback.sql'));
const rolledC = await fingerprint(C);
const dRollC = diffFp(pre, rolledC);
record('rollback', 'original lockdown + rollback: labtrak_shared access matches pre-lockdown', dRollC.length === 0, dRollC.join('; '));

let totalPass = 0, totalFail = 0;
console.log('\n=== RLS LOCKDOWN SOS HOTFIX TEST RESULTS ===');
for (const [g, s] of Object.entries(stats)) {
  totalPass += s.pass; totalFail += s.fail;
  console.log('  ' + g.padEnd(20) + ' pass=' + s.pass + ' fail=' + s.fail);
  for (const f of s.failures) console.log('    FAIL: ' + f);
}
console.log('TOTAL: ' + totalPass + ' passed, ' + totalFail + ' failed');
if (totalFail > 0) process.exit(1);
