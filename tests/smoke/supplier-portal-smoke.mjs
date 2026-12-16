#!/usr/bin/env node
// Supplier portal smoke (headless Chrome, hermetic, mocked supplier session + mock db):
//  1. A supplier login lands on the portal home with the four sections.
//  2. Only the lab-released set shows break values and a report button.
//  3. Staff tabs (intake, log, break, report) stay hidden for the supplier.
// SUPPLIER_SHOT_DIR=dir writes phone (412) and desktop (1280) screenshots.
// SUPPLIER_SHOT_MODE=before skips the portal assertions (for shots of older builds).
// SKIPs with exit 0 when Chrome is missing.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const shotDir = process.env.SUPPLIER_SHOT_DIR || '';
const before = process.env.SUPPLIER_SHOT_MODE === 'before';

const MOCK = {
  supplier_profiles: [{ plant_key: 'sup_a1', company_id: 'acme', company_name: 'ACME Ready Mix', contact_name: 'Ann Lopez', phone: '302-555-0101', email: 'dispatch@acme.test', address: '100 Plant Rd, Dover, DE 19901', logo_data: '' }],
  mix_designs: [
    { id: 'm1', name: 'ACME 4500 Class A', status: 'approved', concrete_class: 'A', required_fc: 4500, plant: 'Dover', owner_id: 'sup_a1', review_note: '', materials: {}, updated_at: '2026-12-01T10:00:00Z', created_at: '2026-11-01T10:00:00Z' },
    { id: 'm2', name: 'ACME 4000 Class B', status: 'pending', concrete_class: 'B', required_fc: 4000, plant: 'Milford', owner_id: 'sup_a2', review_note: '', materials: {}, updated_at: '2026-12-05T10:00:00Z', created_at: '2026-12-05T10:00:00Z' },
    { id: 'm3', name: 'ACME 5000 HES', status: 'rejected', concrete_class: 'HES', required_fc: 5000, plant: 'Dover', owner_id: 'sup_a1', review_note: 'Air content range missing.', materials: {}, updated_at: '2026-12-03T10:00:00Z', created_at: '2026-12-02T10:00:00Z' }
  ],
  concrete_sets_supplier: [
    { id: 's1', test_no: 'CON-26-114', mix_design: 'ACME 4500 Class A', mix_design_id: 'm1', required_fc: 4500, final_age: 28, released: true, released_at: '2026-12-08T15:00:00Z', cast_date: '2026-11-08', contract: 'T201904', plant: 'Dover', ticket_no: '88213' },
    { id: 's2', test_no: 'CON-26-121', mix_design: 'ACME 4500 Class A', mix_design_id: 'm1', required_fc: 4500, final_age: 28, released: true, released_at: '2026-12-10T15:00:00Z', cast_date: '2026-11-12', contract: 'T201904', plant: 'Dover' },
    { id: 's3', test_no: 'CON-26-130', mix_design: 'ACME 4000 Class B', mix_design_id: 'm2', required_fc: 4000, final_age: 28, released: false, cast_date: '2026-12-01', contract: 'T202011', plant: 'Milford' }
  ],
  concrete_cylinders_supplier: [
    { id: 's1-1', set_id: 's1', break_age: 7, strength_psi: 3550, broken_date: '2026-11-15', fracture: 'Type 2' },
    { id: 's1-3', set_id: 's1', break_age: 28, strength_psi: 4920, broken_date: '2026-12-06', fracture: 'Type 1' },
    { id: 's1-4', set_id: 's1', break_age: 28, strength_psi: 5010, broken_date: '2026-12-06', fracture: 'Type 1' },
    { id: 's2-3', set_id: 's2', break_age: 28, strength_psi: 4380, broken_date: '2026-12-10', fracture: 'Type 3' },
    { id: 's2-4', set_id: 's2', break_age: 28, strength_psi: 4610, broken_date: '2026-12-10', fracture: 'Type 1' }
  ],
  concrete_tickets_supplier: [
    { id: 't1', ticket_no: '88213', ticket_date: '2026-11-08', status: 'accepted', plant: 'Dover', quantity_cy: 10, mix_name_raw: '4500 A' },
    { id: 't2', ticket_no: '88240', ticket_date: '2026-12-01', status: 'received', plant: 'Milford', quantity_cy: 9.5, mix_name_raw: '4000 B' },
    { id: 't3', ticket_no: '88251', ticket_date: '2026-12-11', status: 'rejected', plant: 'Dover', quantity_cy: 8, mix_name_raw: '4500 A', decision_note: 'Concrete temperature over the limit at discharge.' }
  ]
};

async function setupSupplier(M) {
  const q = (t) => { const b = {
    select() { return b; }, order() { return b; }, limit() { return b; }, gt() { return b; }, eq() { return b; }, in() { return b; }, range() { return b; },
    is() { return b; }, gte() { return b; }, neq() { return b; }, match() { return b; }, single() { return b; }, maybeSingle() { return b; },
    upsert() { return b; }, insert() { return b; }, update() { return b; }, delete() { return b; },
    then(res, rej) { return Promise.resolve({ data: (M[t] || []).slice(), error: null, count: (M[t] || []).length }).then(res, rej); } }; return b; };
  db = { from: q, rpc: () => q('rpc'), channel() { return { on() { return this; }, subscribe() { return this; } }; }, removeChannel() {},
    auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: null } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; } },
    storage: { from() { return { createSignedUrl: async () => ({ data: null }) }; } } };
  currentUser = { id: 'sup_a1', name: 'ACME Dover', role: 'supplier' };
  if (typeof applyRoleUI === 'function') applyRoleUI('supplier');
  if (typeof loadMixDesigns === 'function') { try { await loadMixDesigns(); } catch (e) {} }
  switchView('concrete');
  document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
  document.querySelectorAll('.toast, [class*="source-banner"], [id*="SourceBanner"]').forEach(e => e.style.display = 'none');
  await new Promise(r => setTimeout(r, 700));
  return true;
}
const SETUP_CALL = '(' + setupSupplier.toString() + ')(' + JSON.stringify(MOCK) + ')';

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  const shoot = async (w, h, mobile, name) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
    await evaluate(SETUP_CALL);
    if (!before) {
      const st = await evaluate('JSON.stringify({ sections: ["spCompany","spMixes","spBreaks","spTickets"].filter(id => document.getElementById(id) && document.getElementById(id).offsetParent), reports: [...document.querySelectorAll("[data-sp-report]")].map(b => b.dataset.spReport), pending: document.body.innerText.includes("Awaiting lab release"), staffTabs: ["intake","log","break","report"].filter(t => { const b = document.getElementById("ctab-" + t); return b && b.offsetParent; }), lowCell: !!document.querySelector(".sp-low"), dbg: currentView + "|" + activeConcSubTab + "|" + document.getElementById("csub-portal").style.display + "|" + (document.getElementById("supplierPortalRoot").innerHTML || "").slice(0, 200) })');
      const s = JSON.parse(st);
      assert.deepStrictEqual(s.sections, ['spCompany', 'spMixes', 'spBreaks', 'spTickets'], 'four sections visible at ' + w + ' ' + s.dbg);
      assert.deepStrictEqual(s.reports, ['s1', 's2'], 'report buttons only for released sets');
      assert.ok(s.pending, 'unreleased set says awaiting release');
      assert.deepStrictEqual(s.staffTabs, [], 'staff tabs hidden');
    }
    if (shotDir) {
      const height = Number(await evaluate('Math.min(4000, Math.max(document.documentElement.scrollHeight, ' + h + '))'));
      await send('Emulation.setDeviceMetricsOverride', { width: w, height, deviceScaleFactor: 1, mobile });
      await new Promise(r => setTimeout(r, 300));
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.mkdirSync(shotDir, { recursive: true });
      fs.writeFileSync(path.join(shotDir, name), Buffer.from(shot.data, 'base64'));
    }
  };
  await shoot(1280, 900, false, (before ? 'before' : 'after') + '-desktop-1280.png');
  await shoot(412, 900, true, (before ? 'before' : 'after') + '-phone-412.png');
  return 'ok';
});
if (run && run.skipped) { console.log('SKIP supplier-portal-smoke (no Chrome)'); process.exit(0); }
console.log('ok   supplier-portal-smoke');
