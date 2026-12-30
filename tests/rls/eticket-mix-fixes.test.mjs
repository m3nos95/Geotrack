#!/usr/bin/env node
// Repeatable offline PGlite test for supabase/migrations/20261229_eticket_mix_fixes.sql.
// Uses @electric-sql/pglite (installed in node_modules or /tmp/rls-pglite/node_modules).

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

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
    console.error('SKIP: @electric-sql/pglite not installed');
    process.exit(0);
  }
}

function readSql(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8')
    .replace(/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+pgcrypto\s*;/gi, '-- pgcrypto stubbed')
    .replace(/NOTIFY\s+pgrst\s*,\s*'reload schema'\s*;/gi, '-- notify stubbed');
}

const PGlite = await loadPGlite();
const db = new PGlite();

// 1. Bootstrap roles, auth schema, base tables (st_user_profiles, concrete_sets)
await db.exec(`
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
  END $$;
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN NEW.updated_at = NOW(); RETURN NEW; END $$;

  CREATE TABLE IF NOT EXISTS public.st_user_profiles (
    auth_user_id uuid PRIMARY KEY,
    app_user_id text UNIQUE NOT NULL,
    role text NOT NULL,
    active boolean NOT NULL DEFAULT true,
    full_name text DEFAULT ''
  );
  CREATE SCHEMA IF NOT EXISTS storage;
  CREATE TABLE IF NOT EXISTS storage.buckets (id text PRIMARY KEY, name text, public boolean);
  CREATE TABLE IF NOT EXISTS storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid);
  -- concrete_sets comes from supabase/schema.sql
`);

// 2. Apply prerequisite migrations
const prereqs = [
  'supabase/schema.sql',
  'supabase/migrations/20261102_mix_designs.sql',
  'supabase/migrations/20261119_supplier_profiles.sql',
  'supabase/migrations/20261209_concrete_tickets.sql',
  'supabase/migrations/20261216_supplier_portal.sql',
  'supabase/migrations/20261220_eticket_deldot.sql',
  'supabase/migrations/20261221_eticket_evaluate_fix.sql',
  'supabase/migrations/20261222_mix_company_attach.sql',
  'supabase/migrations/20261223_eticket_review_fixes.sql',
  'supabase/migrations/20261229_eticket_mix_fixes.sql',
  // Run twice to prove idempotency
  'supabase/migrations/20261229_eticket_mix_fixes.sql',
];
for (const file of prereqs) {
  await db.exec(readSql(file));
}

// 3. Seed users, mix, concrete_sets
const SUP_UID = '11111111-1111-1111-1111-111111111111';
const FIELD_UID = '22222222-2222-2222-2222-222222222222';
const ADMIN_UID = '33333333-3333-3333-3333-333333333333';

await db.exec(`
  INSERT INTO public.st_user_profiles (auth_user_id, app_user_id, role, active, full_name) VALUES
    ('${SUP_UID}', 'sup_a1', 'supplier', true, 'ACME Plant A'),
    ('${FIELD_UID}', 'field_1', 'field', true, 'Field Inspector'),
    ('${ADMIN_UID}', 'admin_1', 'admin', true, 'Lab Admin');
  INSERT INTO public.supplier_profiles (plant_key, company_id, company_name, address, phone, email, contact_name, logo_data, note) VALUES
    ('sup_a1', 'comp_acme', 'ACME Ready Mix', '100 Main St', '302-555-0100', 'a@acme.test', 'Pat', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', '');
  INSERT INTO public.mix_designs (id, name, supplier, concrete_class, required_fc, plant, status, owner_id, company_id) VALUES
    ('mix_ok', '4500 Class A', 'ACME Ready Mix', 'A', 4500, 'Dover', 'approved', 'sup_a1', 'comp_acme');
  INSERT INTO public.concrete_sets (id, test_no) VALUES ('set_1', 'S-1'), ('set_2', 'S-2');
`);

async function asUser(uid, fn) {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [uid]);
  return fn();
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log('ok  ', name);
}

// Test 1: Hot Mix tickets stay asphalt with 'ton' on receive, decide, and re-check
await test('asphalt ticket preserves material_kind and weight_unit across receive and accept', async () => {
  const issued = await asUser(SUP_UID, async () => {
    const r = await db.query(`SELECT public.ticket_issue($1::jsonb, 'op-asp-1') AS t`, [JSON.stringify({
      ticket_no: 'ASP-100', ticket_date: '2026-12-29', material_kind: 'asphalt',
      contract: 'T2026-01', contract_name: 'Route 1 Paving', contractor_name: 'PaveCo',
      supplier_name: 'ACME Asphalt', plant: 'Dover', job_location: 'MP 12',
      weighmaster_name: 'Pat', weighmaster_id: 'WM1', mix_name_raw: 'Superpave 9.5mm',
      material_type: '9.5mm HMA', item_no: '401001', load_no: 1, truck_no: 'A12',
      gross_wt: 35, tare_wt: 15, net_wt: 20, quantity_cy: 20
    })]);
    return r.rows[0].t;
  });
  assert.equal(issued.material_kind, 'asphalt');
  assert.equal(issued.weight_unit, 'ton');

  // Receive WITHOUT sending material_kind in p_fields
  const rec = await asUser(FIELD_UID, async () => {
    const r = await db.query(`SELECT public.ticket_receive($1::uuid, $2::jsonb, $3::int, 'op-asp-2') AS t`, [
      issued.id, JSON.stringify({ contract: 'T2026-01', amb_temp_f: 55 }), issued.version
    ]);
    return r.rows[0].t;
  });
  assert.equal(rec.material_kind, 'asphalt');
  assert.equal(rec.weight_unit, 'ton');

  // Accept WITHOUT sending material_kind in p_pour
  const acc = await asUser(FIELD_UID, async () => {
    const r = await db.query(`SELECT public.ticket_decide($1::uuid, 'accepted', '', 'Good load', $2::jsonb, $3::int, 'op-asp-3') AS t`, [
      rec.id, JSON.stringify({ delivered_qty: 20, waste_qty: 1.5 }), rec.version
    ]);
    return r.rows[0].t;
  });
  assert.equal(acc.material_kind, 'asphalt');
  assert.equal(acc.weight_unit, 'ton');
  // Test 6/9: accepted_qty_cy = delivered_qty - waste_qty = 18.5
  assert.equal(Number(acc.accepted_qty_cy), 18.5);
});

// Test 2: Payment packages reject unaccepted and rejected tickets, allow accepted matching contract/kind
await test('payment package only accepts accepted unpackaged tickets matching contract and material', async () => {
  const mk = async (no, status) => {
    const t = (await asUser(SUP_UID, () => db.query(`SELECT public.ticket_issue($1::jsonb, $2) AS t`, [JSON.stringify({
      ticket_no: no, ticket_date: '2026-12-29', batch_at: '2026-12-29T12:00:00Z',
      material_kind: 'concrete', contract: 'T2026-01', contract_name: 'Bridge', contractor_name: 'BuildCo',
      supplier_name: 'ACME Ready Mix', plant: 'Dover', job_location: 'Pier 1',
      weighmaster_name: 'Pat', weighmaster_id: 'WM1', mix_design_id: 'mix_ok', mix_name_raw: '4500 Class A',
      concrete_class_raw: 'A', material_type: 'Class A', item_no: '601001', load_no: 1, truck_no: '17', quantity_cy: 8
    }), 'op-' + no]))).rows[0].t;
    if (status === 'accepted') {
      return (await asUser(FIELD_UID, () => db.query(`SELECT public.ticket_decide($1::uuid, 'accepted', '', 'ok', $2::jsonb, $3::int, $4) AS t`, [
        t.id, JSON.stringify({ discharge_end_at: '2026-12-29T12:30:00Z', delivered_qty: 8, waste_qty: 0.5 }), t.version, 'op-acc-' + no
      ]))).rows[0].t;
    }
    if (status === 'rejected') {
      return (await asUser(FIELD_UID, () => db.query(`SELECT public.ticket_decide($1::uuid, 'rejected', 'slump', 'Too wet', $2::jsonb, $3::int, $4) AS t`, [
        t.id, JSON.stringify({ discharge_end_at: '2026-12-29T12:30:00Z' }), t.version, 'op-rej-' + no
      ]))).rows[0].t;
    }
    return t;
  };
  const tIssued = await mk('PKG-1', 'issued');
  const tRejected = await mk('PKG-2', 'rejected');
  const tAccepted = await mk('PKG-3', 'accepted');
  assert.equal(Number(tAccepted.accepted_qty_cy), 7.5);

  await assert.rejects(
    asUser(ADMIN_UID, () => db.query(`SELECT public.ticket_package_create('T2026-01', '2026-12-29', 'concrete', ARRAY[$1::uuid], 'pkg-op-1')`, [tIssued.id])),
    /Only accepted tickets/
  );
  await assert.rejects(
    asUser(ADMIN_UID, () => db.query(`SELECT public.ticket_package_create('T2026-01', '2026-12-29', 'concrete', ARRAY[$1::uuid], 'pkg-op-2')`, [tRejected.id])),
    /Only accepted tickets/
  );
  await assert.rejects(
    asUser(ADMIN_UID, () => db.query(`SELECT public.ticket_package_create('OTHER-CON', '2026-12-29', 'concrete', ARRAY[$1::uuid], 'pkg-op-3')`, [tAccepted.id])),
    /same contract/
  );
  const pkg = (await asUser(ADMIN_UID, () => db.query(`SELECT public.ticket_package_create('T2026-01', '2026-12-29', 'concrete', ARRAY[$1::uuid], 'pkg-op-4') AS p`, [tAccepted.id]))).rows[0].p;
  assert.equal(pkg.summary.ticket_count, 1);
  assert.equal(Number(pkg.summary.inspector_package_total), 7.5);
});

// Test 3: New pour on Save field data (ticket_receive), default pour_date, and contract mismatch check
await test('ticket_receive creates new pour with pour_date and rejects cross-contract pour', async () => {
  const t = (await asUser(SUP_UID, () => db.query(`SELECT public.ticket_issue($1::jsonb, 'op-pour-1') AS t`, [JSON.stringify({
    ticket_no: 'POUR-1', ticket_date: '2026-12-29', batch_at: '2026-12-29T13:00:00Z',
    material_kind: 'concrete', contract: 'T2026-01', contract_name: 'Bridge', contractor_name: 'BuildCo',
    supplier_name: 'ACME Ready Mix', plant: 'Dover', job_location: 'Pier 2',
    weighmaster_name: 'Pat', weighmaster_id: 'WM1', mix_design_id: 'mix_ok', mix_name_raw: '4500 Class A',
    concrete_class_raw: 'A', material_type: 'Class A', item_no: '601001', load_no: 2, truck_no: '18', quantity_cy: 9
  })]))).rows[0].t;

  const rec = (await asUser(FIELD_UID, () => db.query(`SELECT public.ticket_receive($1::uuid, $2::jsonb, $3::int, 'op-pour-2') AS t`, [
    t.id, JSON.stringify({ contract: 'T2026-01', pour_location: 'Pier 2 Cap', slump_in: 4.5, pay_items: [{ item_no: '601001', designation: 'pay', quantity: '9' }] }), t.version
  ]))).rows[0].t;
  assert.ok(rec.pour_id, 'pour_id created on receive');
  const pourRow = (await db.query(`SELECT * FROM public.concrete_pours WHERE id = $1::uuid`, [rec.pour_id])).rows[0];
  assert.equal(pourRow.pour_location, 'Pier 2 Cap');
  assert.ok(pourRow.pour_date, 'pour_date defaulted');

  // Test clearing a saved value + clearing pay_items
  const cleared = (await asUser(FIELD_UID, () => db.query(`SELECT public.ticket_receive($1::uuid, $2::jsonb, $3::int, 'op-pour-3') AS t`, [
    rec.id, JSON.stringify({ slump_in: '', pay_items: [] }), rec.version
  ]))).rows[0].t;
  assert.equal(cleared.slump_in, null);
  assert.deepEqual(cleared.pay_items, []);

  // Cross-contract pour rejected
  const otherPour = (await db.query(`INSERT INTO public.concrete_pours (contract, pour_location, pour_date, status) VALUES ('OTHER-99', 'Other Pier', '2026-12-29', 'open') RETURNING id`)).rows[0].id;
  await assert.rejects(
    asUser(FIELD_UID, () => db.query(`SELECT public.ticket_receive($1::uuid, $2::jsonb, $3::int, 'op-pour-4')`, [
      cleared.id, JSON.stringify({ pour_id: otherPour }), cleared.version
    ])),
    /different contract/
  );
});

// Test 4: Time limit checked even when discharge time is blank; withdrawn mix flagged at receive/accept
await test('blank discharge time raises OVER_TIME or TIME_UNCHECKED, and withdrawn mix raises MIX_NOT_APPROVED at receive', async () => {
  const t = (await asUser(SUP_UID, () => db.query(`SELECT public.ticket_issue($1::jsonb, 'op-time-1') AS t`, [JSON.stringify({
    ticket_no: 'TIME-1', ticket_date: '2026-12-29', batch_at: '2026-12-29T10:00:00Z',
    material_kind: 'concrete', contract: 'T2026-01', contract_name: 'Bridge', contractor_name: 'BuildCo',
    supplier_name: 'ACME Ready Mix', plant: 'Dover', job_location: 'Pier 3',
    weighmaster_name: 'Pat', weighmaster_id: 'WM1', mix_design_id: 'mix_ok', mix_name_raw: '4500 Class A',
    concrete_class_raw: 'A', material_type: 'Class A', item_no: '601001', load_no: 3, truck_no: '19', quantity_cy: 8
  })]))).rows[0].t;

  // Receive 30 min after batch with blank discharge -> TIME_UNCHECKED warn
  const rec1 = (await asUser(FIELD_UID, () => db.query(`SELECT public.ticket_receive($1::uuid, $2::jsonb, $3::int, 'op-time-2') AS t`, [
    t.id, JSON.stringify({ arrival_at: '2026-12-29T10:30:00Z', device_at: '2026-12-29T10:30:00Z' }), t.version
  ]))).rows[0].t;
  assert.ok(rec1.flags.some(f => f.code === 'TIME_UNCHECKED'), 'expected TIME_UNCHECKED flag');

  // Receive 120 min after batch with blank discharge -> OVER_TIME fail
  const rec2 = (await asUser(FIELD_UID, () => db.query(`SELECT public.ticket_receive($1::uuid, $2::jsonb, $3::int, 'op-time-3') AS t`, [
    rec1.id, JSON.stringify({ arrival_at: '2026-12-29T12:00:00Z', device_at: '2026-12-29T12:00:00Z' }), rec1.version
  ]))).rows[0].t;
  assert.ok(rec2.flags.some(f => f.code === 'OVER_TIME' && f.severity === 'fail'), 'expected OVER_TIME fail flag');

  // Withdraw mix while truck is on road -> receive flags MIX_NOT_APPROVED
  await db.query(`UPDATE public.mix_designs SET status = 'rejected' WHERE id = 'mix_ok'`);
  const rec3 = (await asUser(FIELD_UID, () => db.query(`SELECT public.ticket_receive($1::uuid, $2::jsonb, $3::int, 'op-time-4') AS t`, [
    rec2.id, JSON.stringify({ discharge_end_at: '2026-12-29T10:45:00Z' }), rec2.version
  ]))).rows[0].t;
  assert.ok(rec3.flags.some(f => f.code === 'MIX_NOT_APPROVED' && f.severity === 'fail'), 'expected MIX_NOT_APPROVED at receive');

  // Test 5: Reissue while mix is unapproved -> copy is blocked, original is voided, and second reissue gets -R2
  const r1 = (await asUser(ADMIN_UID, () => db.query(`SELECT public.ticket_reissue($1::uuid, 'reissue test', 'op-rei-1') AS t`, [rec3.id]))).rows[0].t;
  assert.equal(r1.status, 'blocked', 'reissue with unapproved mix must be blocked');
  assert.equal(r1.ticket_no, 'TIME-1-R1');
  const origAfter = (await db.query(`SELECT status FROM public.concrete_tickets WHERE id = $1::uuid`, [rec3.id])).rows[0];
  assert.equal(origAfter.status, 'void', 'original active ticket must be voided on reissue');

  // Re-approve mix, reissue the blocked copy -> gets -R2 and is issued
  await db.query(`UPDATE public.mix_designs SET status = 'approved' WHERE id = 'mix_ok'`);
  const r2 = (await asUser(ADMIN_UID, () => db.query(`SELECT public.ticket_reissue($1::uuid, 'reissue again', 'op-rei-2') AS t`, [r1.id]))).rows[0].t;
  assert.equal(r2.status, 'issued');
  assert.equal(r2.ticket_no, 'TIME-1-R2');
});

// Test 6: ticket_link_set requires received/accepted status and refuses to overwrite an existing link
await test('ticket_link_set enforces status and prevents overwriting existing set link', async () => {
  const t = (await asUser(SUP_UID, () => db.query(`SELECT public.ticket_issue($1::jsonb, 'op-lnk-1') AS t`, [JSON.stringify({
    ticket_no: 'LNK-1', ticket_date: '2026-12-29', batch_at: '2026-12-29T14:00:00Z',
    material_kind: 'concrete', contract: 'T2026-01', contract_name: 'Bridge', contractor_name: 'BuildCo',
    supplier_name: 'ACME Ready Mix', plant: 'Dover', job_location: 'Pier 4',
    weighmaster_name: 'Pat', weighmaster_id: 'WM1', mix_design_id: 'mix_ok', mix_name_raw: '4500 Class A',
    concrete_class_raw: 'A', material_type: 'Class A', item_no: '601001', load_no: 4, truck_no: '20', quantity_cy: 8
  })]))).rows[0].t;

  // Rejected tickets cannot be linked
  const tRej = (await asUser(SUP_UID, () => db.query(`SELECT public.ticket_issue($1::jsonb, 'op-lnk-rej-1') AS t`, [JSON.stringify({
    ticket_no: 'LNK-REJ', ticket_date: '2026-12-29', batch_at: '2026-12-29T14:00:00Z',
    material_kind: 'concrete', contract: 'T2026-01', contract_name: 'Bridge', contractor_name: 'BuildCo',
    supplier_name: 'ACME Ready Mix', plant: 'Dover', job_location: 'Pier 4',
    weighmaster_name: 'Pat', weighmaster_id: 'WM1', mix_design_id: 'mix_ok', mix_name_raw: '4500 Class A',
    concrete_class_raw: 'A', material_type: 'Class A', item_no: '601001', load_no: 6, truck_no: '21', quantity_cy: 8
  })]))).rows[0].t;
  await asUser(FIELD_UID, () => db.query(`SELECT public.ticket_decide($1::uuid, 'rejected', 'slump', 'Too wet', '{}'::jsonb, $2::int, 'op-lnk-rej-2')`, [tRej.id, tRej.version]));
  await assert.rejects(
    asUser(FIELD_UID, () => db.query(`SELECT public.ticket_link_set($1::uuid, 'set_1', 'op-lnk-rej-3')`, [tRej.id])),
    /cannot be linked/
  );

  // Receive then link set_1
  const rec = (await asUser(FIELD_UID, () => db.query(`SELECT public.ticket_receive($1::uuid, $2::jsonb, $3::int, 'op-lnk-3') AS t`, [
    t.id, JSON.stringify({ discharge_end_at: '2026-12-29T14:30:00Z' }), t.version
  ]))).rows[0].t;
  const linked = (await asUser(FIELD_UID, () => db.query(`SELECT public.ticket_link_set($1::uuid, 'set_1', 'op-lnk-4') AS t`, [rec.id]))).rows[0].t;
  assert.equal(linked.set_id, 'set_1');

  // Cannot overwrite with set_2
  await assert.rejects(
    asUser(FIELD_UID, () => db.query(`SELECT public.ticket_link_set($1::uuid, 'set_2', 'op-lnk-5')`, [rec.id])),
    /already linked/
  );
});

// Test 7: Supplier re-checking an asphalt ticket without sending material_kind preserves asphalt/ton
await test('supplier re-check preserves asphalt material_kind and weight_unit', async () => {
  const issued = (await asUser(SUP_UID, () => db.query(`SELECT public.ticket_issue($1::jsonb, 'op-rechk-1') AS t`, [JSON.stringify({
    ticket_no: 'ASP-RECHK', ticket_date: '2026-12-29', material_kind: 'asphalt',
    contract: 'T2026-01', contract_name: 'Route 1', contractor_name: 'PaveCo',
    supplier_name: 'ACME Asphalt', plant: 'Dover', job_location: 'MP 5',
    weighmaster_name: 'Pat', weighmaster_id: 'WM1', mix_name_raw: 'Superpave 12.5mm',
    material_type: '12.5mm HMA', item_no: '401002', load_no: 5, truck_no: 'A99',
    gross_wt: 34, tare_wt: 14, net_wt: 20, quantity_cy: 20
  })]))).rows[0].t;
  await db.query(`UPDATE public.concrete_tickets SET status = 'blocked' WHERE id = $1::uuid`, [issued.id]);
  const rechecked = (await asUser(SUP_UID, () => db.query(`SELECT public.ticket_issue($1::jsonb, 'op-rechk-2') AS t`, [JSON.stringify({
    id: issued.id, ticket_no: 'ASP-RECHK', ticket_date: '2026-12-29', quantity_cy: 20, recheck: true
  })]))).rows[0].t;
  assert.equal(rechecked.material_kind, 'asphalt');
  assert.equal(rechecked.weight_unit, 'ton');
  assert.equal(rechecked.status, 'issued');
});

// Test 8: Cannot reissue a ticket that is already in a payment package
await test('ticket_reissue refuses already-packaged ticket', async () => {
  const pkgTicket = (await db.query(`SELECT id FROM public.concrete_tickets WHERE package_id IS NOT NULL LIMIT 1`)).rows[0];
  assert.ok(pkgTicket, 'expected a packaged ticket from earlier test');
  await assert.rejects(
    asUser(ADMIN_UID, () => db.query(`SELECT public.ticket_reissue($1::uuid, 'engineer notice', 'op-rei-pkg')`, [pkgTicket.id])),
    /already in a payment package/
  );
});

// Test 9: Aggregate is rejected for new and updated tickets; legacy rows remain readable
await test('server rejects aggregate for new and updated tickets and keeps legacy rows', async () => {
  const rejected = /E-tickets support only Concrete and Hot Mix/;
  const row = async (id) => (await db.query('SELECT * FROM public.concrete_tickets WHERE id = $1::uuid', [id])).rows[0];
  const issue = (payload, op) => asUser(SUP_UID, () => db.query('SELECT public.ticket_issue($1::jsonb, $2) AS t', [JSON.stringify(payload), op]));
  const base = (no, kind) => ({
    ticket_no: no, ticket_date: '2026-12-29', batch_at: '2026-12-29T12:00:00Z',
    material_kind: kind, contract: 'T2026-01', contract_name: 'Route 1', contractor_name: 'PaveCo',
    supplier_name: 'ACME Ready Mix', plant: 'Dover', job_location: 'MP 1',
    weighmaster_name: 'Pat', weighmaster_id: 'WM1', mix_design_id: 'mix_ok', mix_name_raw: '4500 Class A',
    concrete_class_raw: 'A', material_type: 'Class A', item_no: '601001', load_no: 1, truck_no: '17',
    quantity_cy: 8, net_wt: 8
  });

  for (const kind of ['aggregate', 'Aggregate', ' AGGREGATE ', 'stone', 'unsupported']) {
    await assert.rejects(issue(base('AGG-NEW', kind), 'agg-new-' + kind), rejected);
  }
  assert.equal((await db.query("SELECT count(*)::int AS n FROM public.concrete_tickets WHERE ticket_no = 'AGG-NEW'")).rows[0].n, 0);

  const con = (await issue(base('MAT-CON', 'concrete'), 'mat-con')).rows[0].t;
  const hot = (await issue(base('MAT-HOT', 'asphalt'), 'mat-hot')).rows[0].t;
  assert.equal(con.material_kind, 'concrete');
  assert.equal(hot.material_kind, 'asphalt');

  await assert.rejects(asUser(FIELD_UID, () => db.query("SELECT public.ticket_receive($1::uuid, $2::jsonb, $3::int, 'mat-rec')", [
    con.id, JSON.stringify({ material_kind: 'aggregate' }), con.version
  ])), rejected);
  await assert.rejects(asUser(FIELD_UID, () => db.query("SELECT public.ticket_decide($1::uuid, 'accepted', '', 'ok', $2::jsonb, $3::int, 'mat-dec')", [
    hot.id, JSON.stringify({ material_kind: 'aggregate', delivered_qty: 8 }), hot.version
  ])), rejected);
  assert.equal((await row(con.id)).material_kind, 'concrete');
  assert.equal((await row(hot.id)).material_kind, 'asphalt');

  await assert.rejects(db.query("UPDATE public.concrete_tickets SET material_kind = 'aggregate' WHERE id = $1::uuid", [con.id]), rejected);

  // Simulate a row saved before this migration by temporarily removing the guard.
  const legacy = (await issue(base('MAT-LEGACY', 'asphalt'), 'mat-legacy')).rows[0].t;
  const legacyAccepted = (await issue(base('MAT-LEGACY-ACC', 'asphalt'), 'mat-legacy-acc')).rows[0].t;
  await db.exec('ALTER TABLE public.concrete_tickets DISABLE TRIGGER concrete_tickets_supported_material');
  await db.query("UPDATE public.concrete_tickets SET material_kind = 'aggregate' WHERE id = ANY($1::uuid[])", [[legacy.id, legacyAccepted.id]]);
  await db.query("UPDATE public.concrete_tickets SET status = 'accepted' WHERE id = $1::uuid", [legacyAccepted.id]);
  await db.exec('ALTER TABLE public.concrete_tickets ENABLE TRIGGER concrete_tickets_supported_material');

  // Rerunning both the migration and schema must succeed with legacy aggregate rows present.
  await db.exec(readSql('supabase/migrations/20261229_eticket_mix_fixes.sql'));
  const schema = readSql('supabase/schema.sql');
  const start = schema.indexOf('DO $material$');
  const end = schema.indexOf('END $material$;', start);
  assert.ok(start >= 0 && end > start, 'schema.sql contains the e-ticket material guard');
  const migration = readSql('supabase/migrations/20261229_eticket_mix_fixes.sql');
  const schemaBlock = schema.slice(start, end + 'END $material$;'.length);
  assert.ok(migration.includes(schemaBlock), 'schema.sql and migration use the same material guard');
  await db.exec(schemaBlock);
  const leg = await row(legacy.id);
  assert.equal(leg.material_kind, 'aggregate');
  assert.equal(leg.weight_unit, 'ton');

  await assert.rejects(asUser(FIELD_UID, () => db.query("SELECT public.ticket_receive($1::uuid, '{}'::jsonb, $2::int, 'leg-rec')", [leg.id, leg.version])), rejected);
  await assert.rejects(asUser(ADMIN_UID, () => db.query("SELECT public.ticket_reissue($1::uuid, 'notice', 'leg-rei')", [leg.id])), rejected);
  await assert.rejects(asUser(ADMIN_UID, () => db.query("SELECT public.ticket_link_set($1::uuid, 'set_1', 'leg-link')", [leg.id])), rejected);
  await assert.rejects(asUser(ADMIN_UID, () => db.query("SELECT public.ticket_package_create('T2026-01', '2026-12-29', 'aggregate', ARRAY[$1::uuid], 'leg-pkg')", [legacyAccepted.id])), rejected);
  await assert.rejects(asUser(ADMIN_UID, () => db.query("SELECT public.ticket_package_create('T2026-01', '2026-12-29', '', ARRAY[$1::uuid], 'leg-pkg2')", [legacyAccepted.id])), rejected);
  await db.query("UPDATE public.concrete_tickets SET status = 'blocked' WHERE id = $1::uuid", [leg.id]);
  await assert.rejects(issue({ ...base('MAT-LEGACY', ''), id: leg.id, recheck: true }, 'leg-recheck'), rejected);
  assert.equal((await row(leg.id)).material_kind, 'aggregate');

  // Internal helpers remain inaccessible to signed-in users.
  for (const fn of ['public.ticket_apply_spec_fields(uuid, jsonb)', 'public.ticket_evaluate(jsonb, text)']) {
    const p = (await db.query("SELECT has_function_privilege('authenticated', $1, 'EXECUTE') AS ok", [fn])).rows[0];
    assert.equal(p.ok, false, fn + ' is internal only');
  }
});

console.log(`PASS: ${passed} PGlite e-ticket/mix SQL tests passed`);
