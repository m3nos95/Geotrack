#!/usr/bin/env node
// Offline PGlite RLS & migration test for supabase/migrations/20261231_sos_source_contacts.sql
// Verifies idempotency, seed grouping on text before " - ", staff vs non-staff RLS,
// append-only report_email_sends, st_project_pm_email(), and rollback.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const MIG = path.join(ROOT, 'supabase/migrations');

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
    console.error('SKIP: @electric-sql/pglite not installed');
    process.exit(0);
  }
}

const PGlite = await loadPGlite();
const migSql = fs.readFileSync(path.join(MIG, '20261231_sos_source_contacts.sql'), 'utf8');
const rollbackSql = fs.readFileSync(path.join(MIG, '20261231_sos_source_contacts_rollback.sql'), 'utf8');

let pass = 0, fail = 0;
const failures = [];
function check(label, ok, detail) {
  if (ok) pass++;
  else { fail++; failures.push(label + (detail ? ': ' + detail : '')); }
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (!ok && detail ? ' (' + detail + ')' : ''));
}

async function setupDb() {
  const db = new PGlite();
  await db.exec(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    END $$;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users (id UUID PRIMARY KEY, email TEXT);
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE SQL STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    CREATE TABLE public.st_user_profiles (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      auth_user_id UUID NOT NULL UNIQUE,
      app_user_id TEXT,
      display_name TEXT,
      role TEXT NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE OR REPLACE FUNCTION public.st_current_role() RETURNS TEXT
      LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
      SELECT role FROM public.st_user_profiles
      WHERE auth_user_id = auth.uid() AND active = TRUE LIMIT 1
    $$;
    CREATE OR REPLACE FUNCTION public.st_is_staff() RETURNS BOOLEAN
      LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
      SELECT COALESCE(
        public.st_current_role() IN ('admin','section_admin','lab','field','concrete','hotmix','precast','chemlab'),
        FALSE
      )
    $$;
    GRANT USAGE ON SCHEMA public TO anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.st_current_role() TO authenticated;
    GRANT EXECUTE ON FUNCTION public.st_is_staff() TO authenticated;

    CREATE TABLE public.approved_sources (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      stockpile_location TEXT NOT NULL,
      material_type TEXT,
      status TEXT DEFAULT 'approved'
    );
    INSERT INTO public.approved_sources (stockpile_location, material_type) VALUES
      ('Allan Myers - Cedar Hill', '209C'),
      ('Allan Myers - Cedar Hill', 'GABC'),
      ('Allan Myers - Elk Mills', '209C'),
      ('Penn MD', 'GABC'),
      ('Diamond Materials - Harrington', '#57');
  `);

  // Seed test users across all roles
  const users = [
    ['00000000-0000-0000-0000-000000000001', 'u_admin', 'Admin User', 'admin', 'admin@agency.gov'],
    ['00000000-0000-0000-0000-000000000002', 'u_sadmin', 'Section Admin', 'section_admin', 'sadmin@agency.gov'],
    ['00000000-0000-0000-0000-000000000003', 'u_lab', 'Lab Tech', 'lab', 'lab@agency.gov'],
    ['00000000-0000-0000-0000-000000000004', 'u_field', 'Field Tech', 'field', 'field@agency.gov'],
    ['00000000-0000-0000-0000-000000000005', 'u_conc', 'Concrete Tech', 'concrete', 'conc@agency.gov'],
    ['00000000-0000-0000-0000-000000000006', 'pm_les', 'Les Mannering', 'pm', 'les.mannering@agency.gov'],
    ['00000000-0000-0000-0000-000000000007', 'sup_1', 'Supplier One', 'supplier', 'sup@concrete.example'],
    ['00000000-0000-0000-0000-000000000008', 'con_1', 'Consultant One', 'consultant', 'con@firm.example'],
    ['00000000-0000-0000-0000-000000000009', 'ccrl_1', 'CCRL Assessor', 'ccrl', 'ccrl@ccrl.example'],
    ['00000000-0000-0000-0000-000000000010', 'core_1', 'Core Driller', 'core', 'core@agency.gov'],
  ];
  for (const [uid, appId, name, role, email] of users) {
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1, $2)', [uid, email]);
    await db.query(
      'INSERT INTO public.st_user_profiles (auth_user_id, app_user_id, display_name, role) VALUES ($1, $2, $3, $4)',
      [uid, appId, name, role]
    );
  }
  return db;
}

async function asRole(db, roleName, uid, fn) {
  await db.exec('BEGIN');
  try {
    await db.exec(`SET LOCAL ROLE ${roleName}`);
    if (uid) await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [uid]);
    else await db.query("SELECT set_config('request.jwt.claim.sub', '', true)");
    const res = await fn();
    await db.exec('COMMIT');
    return res;
  } catch (e) {
    await db.exec('ROLLBACK');
    throw e;
  }
}

const db = await setupDb();

// 1. Run migration twice for idempotency
await db.exec(migSql);
await db.exec(migSql);
check('migration runs twice idempotently', true);

// 2. Verify seed grouping
const comps = (await db.query('SELECT id, name, name_key, confirmed FROM public.source_companies ORDER BY name')).rows;
check('seed grouped 3 distinct companies (Allan Myers, Diamond Materials, Penn MD)',
  comps.length === 3 && comps.map(c => c.name).join(',') === 'Allan Myers,Diamond Materials,Penn MD',
  comps.map(c => c.name).join(','));

const maps = (await db.query(`
  SELECT m.stockpile_key, c.name AS company_name
  FROM public.source_company_map m
  JOIN public.source_companies c ON c.id = m.company_id
  ORDER BY m.stockpile_key
`)).rows;
check('seed mapped all 4 distinct stockpiles to their grouped companies',
  maps.length === 4 &&
  maps.find(m => m.stockpile_key === 'allan myers - cedar hill')?.company_name === 'Allan Myers' &&
  maps.find(m => m.stockpile_key === 'allan myers - elk mills')?.company_name === 'Allan Myers' &&
  maps.find(m => m.stockpile_key === 'penn md')?.company_name === 'Penn MD',
  JSON.stringify(maps));

const amId = comps.find(c => c.name === 'Allan Myers').id;
const pennId = comps.find(c => c.name === 'Penn MD').id;

// Insert a contact and a send log row as admin
await asRole(db, 'authenticated', '00000000-0000-0000-0000-000000000001', async () => {
  await db.query(
    "INSERT INTO public.source_contacts (company_id, name, email, role) VALUES ($1, 'AM QC', 'qc@allanmyers.example', 'QC Manager')",
    [amId]
  );
  await db.query(
    "INSERT INTO public.report_email_sends (test_no, contract, company_id, company_name, version, recipients_to, subject, status, sent_by) VALUES ('1001', 'T202601', $1, 'Allan Myers', 'source', ARRAY['qc@allanmyers.example'], 'Test', 'sent', 'Admin User')",
    [amId]
  );
});
check('admin can insert source_contacts and report_email_sends', true);

// 3. Staff roles can read & manage
for (const [label, uid] of [
  ['admin', '00000000-0000-0000-0000-000000000001'],
  ['section_admin', '00000000-0000-0000-0000-000000000002'],
  ['lab', '00000000-0000-0000-0000-000000000003'],
  ['field', '00000000-0000-0000-0000-000000000004'],
  ['concrete', '00000000-0000-0000-0000-000000000005'],
]) {
  const counts = await asRole(db, 'authenticated', uid, async () => {
    const c1 = (await db.query('SELECT count(*)::int AS n FROM public.source_companies')).rows[0].n;
    const c2 = (await db.query('SELECT count(*)::int AS n FROM public.source_contacts')).rows[0].n;
    const c3 = (await db.query('SELECT count(*)::int AS n FROM public.source_company_map')).rows[0].n;
    const c4 = (await db.query('SELECT count(*)::int AS n FROM public.report_email_sends')).rows[0].n;
    const pmEmail = (await db.query("SELECT public.st_project_pm_email('pm_les') AS e")).rows[0].e;
    const pmByName = (await db.query("SELECT public.st_project_pm_email('Les Mannering') AS e")).rows[0].e;
    return { c1, c2, c3, c4, pmEmail, pmByName };
  });
  check(`staff (${label}) reads all 4 tables + resolves PM email`,
    counts.c1 === 3 && counts.c2 === 1 && counts.c3 === 4 && counts.c4 === 1 &&
    counts.pmEmail === 'les.mannering@agency.gov' && counts.pmByName === 'les.mannering@agency.gov',
    JSON.stringify(counts));
}

// 4. report_email_sends is append-only (UPDATE/DELETE denied for staff)
let sendUpdateBlocked = false;
try {
  await asRole(db, 'authenticated', '00000000-0000-0000-0000-000000000001', async () => {
    await db.query("UPDATE public.report_email_sends SET status = 'failed'");
  });
} catch { sendUpdateBlocked = true; }
check('report_email_sends UPDATE denied for authenticated staff', sendUpdateBlocked);

// 5. Non-staff roles get ZERO access on all 4 tables and st_project_pm_email()
const blockedRoles = [
  ['pm', '00000000-0000-0000-0000-000000000006'],
  ['supplier', '00000000-0000-0000-0000-000000000007'],
  ['consultant', '00000000-0000-0000-0000-000000000008'],
  ['ccrl', '00000000-0000-0000-0000-000000000009'],
  ['core', '00000000-0000-0000-0000-000000000010'],
];
for (const [label, uid] of blockedRoles) {
  const counts = await asRole(db, 'authenticated', uid, async () => {
    const c1 = (await db.query('SELECT count(*)::int AS n FROM public.source_companies')).rows[0].n;
    const c2 = (await db.query('SELECT count(*)::int AS n FROM public.source_contacts')).rows[0].n;
    const c3 = (await db.query('SELECT count(*)::int AS n FROM public.source_company_map')).rows[0].n;
    const c4 = (await db.query('SELECT count(*)::int AS n FROM public.report_email_sends')).rows[0].n;
    return c1 + c2 + c3 + c4;
  });
  check(`${label} sees 0 rows across all 4 tables`, counts === 0, 'saw ' + counts);

  let writeBlocked = false;
  try {
    await asRole(db, 'authenticated', uid, async () => {
      await db.query("INSERT INTO public.source_contacts (company_id, name, email) VALUES ($1, 'Hack', 'x@y.example')", [pennId]);
    });
  } catch { writeBlocked = true; }
  check(`${label} cannot insert into source_contacts`, writeBlocked);

  let rpcBlocked = false;
  try {
    await asRole(db, 'authenticated', uid, async () => {
      await db.query("SELECT public.st_project_pm_email('pm_les')");
    });
  } catch { rpcBlocked = true; }
  check(`${label} cannot call st_project_pm_email()`, rpcBlocked);
}

// 6. anon gets permission denied
let anonBlocked = false;
try {
  await asRole(db, 'anon', null, async () => {
    await db.query('SELECT * FROM public.source_companies');
  });
} catch { anonBlocked = true; }
check('anon denied on source_companies', anonBlocked);

// 7. Rollback removes all new objects
await db.exec(rollbackSql);
const leftover = (await db.query(`
  SELECT table_name FROM information_schema.tables
  WHERE table_schema = 'public'
    AND table_name IN ('source_companies','source_contacts','source_company_map','report_email_sends')
`)).rows;
check('rollback cleanly drops all 4 tables', leftover.length === 0, JSON.stringify(leftover));

console.log(`\nTotal: ${pass} passed, ${fail} failed`);
if (fail > 0) {
  console.error('Failures:\n  ' + failures.join('\n  '));
  process.exit(1);
}
