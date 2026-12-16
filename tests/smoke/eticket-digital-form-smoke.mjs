#!/usr/bin/env node
// Supplier Tickets tab: digital form is primary; upload is fallback.
// ETICKET_FORM_SHOT_DIR=dir writes phone (412) and desktop (1280) screenshots.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const shotDir = process.env.ETICKET_FORM_SHOT_DIR || '';

const MOCK = {
  supplier_profiles: [{ plant_key: 'sup_a1', company_id: 'acme', company_name: 'ACME Ready Mix', contact_name: 'Ann Lopez', phone: '302-555-0101', email: 'dispatch@acme.test', address: '100 Plant Rd', logo_data: '' }],
  mix_designs: [],
  concrete_sets_supplier: [],
  concrete_cylinders_supplier: [],
  concrete_tickets_supplier: []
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
  switchView('concrete');
  if (typeof switchConcreteTab === 'function') switchConcreteTab('tickets');
  if (window.LabTrakTickets && typeof LabTrakTickets.renderSupplierTickets === 'function') {
    await LabTrakTickets.renderSupplierTickets();
  }
  document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
  document.querySelectorAll('.toast, [class*="source-banner"], [id*="SourceBanner"]').forEach(e => e.style.display = 'none');
  const set = (k, v) => { const el = document.querySelector('[data-lt-df="' + k + '"]'); if (el) el.value = v; };
  set('ticket_no', '88213');
  set('contract', 'T201904');
  set('contract_name', 'SR 1 paving');
  set('contractor_name', 'Allan Myers');
  set('job_location', 'Sta 12+00');
  set('weighmaster_name', 'Lee');
  set('weighmaster_id', 'WM-9');
  set('mix_name', 'ACME 4500 Class A');
  set('material_type', 'Class A');
  set('item_no', '602001');
  set('load_no', '4');
  set('truck_no', '17');
  set('hauler_name', 'Shore Haul');
  set('legal_gvw', '80000');
  set('batch_time', '07:15');
  set('quantity_cy', '10');
  set('daily_running_total', '40');
  set('slump_ordered_in', '4');
  set('air_pct', '6.5');
  set('revolutions', '70');
  set('water_batched_gal', '28');
  if (typeof LabTrakTickets !== 'undefined' && LabTrakTickets.readDigitalForm) {
    const ev = new Event('input');
    document.querySelectorAll('[data-lt-df]').forEach(el => el.dispatchEvent(ev));
  }
  await new Promise(r => setTimeout(r, 400));
  return true;
}
const SETUP_CALL = '(' + setupSupplier.toString() + ')(' + JSON.stringify(MOCK) + ')';

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  const shoot = async (w, h, mobile, name) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
    await evaluate(SETUP_CALL);
    const st = JSON.parse(await evaluate('JSON.stringify({ form: !!document.getElementById("ltDigitalForm"), issue: !!document.getElementById("ltIssueDigitalBtn"), upload: !!document.getElementById("ltUploadBtn"), slump: !!document.querySelector("[data-lt-df=slump_ordered_in]"), air: !!document.querySelector("[data-lt-df=air_pct]"), ticket: !!document.querySelector("[data-lt-df=ticket_no]"), plant: (document.querySelector("[data-lt-df=plant]")||{}).value||"", fallback: !!document.querySelector(".lt-fallback"), staffLoads: (function(){ var b=document.getElementById("ctab-loads"); return !!(b && b.offsetParent); })() })'));
    assert.ok(st.form, 'digital form is on the Tickets tab');
    assert.ok(st.issue, 'Issue e-ticket is on the Tickets tab');
    assert.ok(st.upload, 'upload fallback is present');
    assert.ok(st.ticket, 'ticket number field is present');
    assert.ok(st.slump, 'concrete slump is on the form');
    assert.ok(st.air, 'air is on the concrete form');
    assert.ok(st.fallback, 'fallback section is present');
    assert.ok(st.plant !== 'sup_a1', 'plant field is not the plant key');
    assert.ok(st.plant === 'ACME Dover', 'plant field shows the plant name');
    assert.ok(!st.staffLoads, 'Loads tab stays hidden for supplier');
    if (shotDir) {
      const height = Number(await evaluate('Math.min(6000, Math.max(document.documentElement.scrollHeight, (document.getElementById("ltTicketsRoot")||{}).scrollHeight||0, (document.querySelector(".view.active")||{}).scrollHeight||0, ' + h + '))'));
      await send('Emulation.setDeviceMetricsOverride', { width: w, height, deviceScaleFactor: 1, mobile });
      await new Promise(r => setTimeout(r, 300));
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      fs.mkdirSync(shotDir, { recursive: true });
      fs.writeFileSync(path.join(shotDir, name), Buffer.from(shot.data, 'base64'));
    }
  };
  await shoot(1280, 900, false, 'after-desktop-1280.png');
  await shoot(412, 900, true, 'after-phone-412.png');
  return 'ok';
});
if (run && run.skipped) { console.log('SKIP eticket-digital-form-smoke (no Chrome)'); process.exit(0); }
console.log('ok   eticket-digital-form-smoke');
