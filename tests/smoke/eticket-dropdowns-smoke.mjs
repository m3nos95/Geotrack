#!/usr/bin/env node
// Supplier Tickets: prior-ticket datalists + approved mix Design ID list.
// ETICKET_DROPDOWN_SHOT_DIR=dir writes phone (412) and desktop (1280) screenshots.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const shotDir = process.env.ETICKET_DROPDOWN_SHOT_DIR || '';

const MOCK = {
  supplier_profiles: [{ plant_key: 'sup_a1', company_id: 'acme', company_name: 'ACME Ready Mix', contact_name: 'Ann Lopez', phone: '302-555-0101', email: 'dispatch@acme.test', address: '100 Plant Rd', logo_data: '' }],
  mix_designs: [
    { id: 'm-ok', name: 'ACME 4500 Class A', status: 'approved', concrete_class: 'A', plant: 'sup_a1', owner_id: 'staff-1', supplier: 'ACME Ready Mix' },
    { id: 'm-bridge', name: 'Bridge Mix', status: 'approved', concrete_class: 'A', plant: 'sup_a1', owner_id: 'sup_a1', supplier: 'ACME Ready Mix' },
    { id: 'm-pend', name: 'Pending Mix', status: 'pending', concrete_class: 'A', plant: 'sup_a1', owner_id: 'sup_a1', supplier: 'ACME Ready Mix' },
    { id: 'm-aaron', name: "Aaron's Special Mix", status: 'approved', concrete_class: 'A', plant: 'Dover', owner_id: 'admin', supplier: 'ACME Ready Mix' }
  ],
  concrete_sets_supplier: [],
  concrete_cylinders_supplier: [],
  concrete_tickets_supplier: [
    {
      id: 't-1', status: 'issued', ticket_no: '88001', contract: 'T201904', contract_name: 'SR 1 paving',
      contractor_name: 'Allan Myers', plant: 'sup_a1', hauler_name: 'Shore Haul', truck_no: '17',
      mix_name_raw: 'Old Mix', weighmaster_name: 'Lee', weighmaster_id: 'WM-9', job_location: 'Sta 12+00',
      item_no: '602001', material_type: 'Class A', created_at: '2026-12-01T12:00:00Z'
    }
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
  if (typeof _labtrakSourceState !== 'undefined') _labtrakSourceState = 'ok';
  currentUser = { id: 'sup_a1', name: 'ACME Dover', role: 'supplier' };
  if (typeof applyRoleUI === 'function') applyRoleUI('supplier');
  switchView('concrete');
  if (typeof switchConcreteTab === 'function') switchConcreteTab('tickets');
  if (typeof loadMixDesigns === 'function') await loadMixDesigns();
  if (window.LabTrakTickets && typeof LabTrakTickets.renderSupplierTickets === 'function') {
    await LabTrakTickets.renderSupplierTickets();
  }
  document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
  document.querySelectorAll('.toast, [class*="source-banner"], [id*="SourceBanner"]').forEach(e => e.style.display = 'none');
  const set = (k, v) => { const el = document.querySelector('[data-lt-df="' + k + '"]'); if (el) el.value = v; };
  set('ticket_no', '88213');
  set('contract', 'T201904');
  set('contract_name', 'SR 1 paving');
  set('hauler_name', 'Shore Haul');
  set('truck_no', '17');
  set('quantity_cy', '10');
  set('mix_name', 'ACME 4500 Class A');
  const mix = document.querySelector('[data-lt-df="mix_name"]');
  if (mix) mix.focus();
  await new Promise(r => setTimeout(r, 400));
  return true;
}
const SETUP_CALL = '(' + setupSupplier.toString() + ')(' + JSON.stringify(MOCK) + ')';

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  const shoot = async (w, h, mobile, name) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
    await evaluate(SETUP_CALL);
    const st = JSON.parse(await evaluate(`JSON.stringify((function(){
      const mixList = document.getElementById('lt_df_list_mix_name');
      const mixOpts = mixList ? Array.from(mixList.options).map(o => o.value) : [];
      const contractList = document.getElementById('lt_df_list_contract');
      const haulerList = document.getElementById('lt_df_list_hauler_name');
      const mixInput = document.querySelector('[data-lt-df="mix_name"]');
      return {
        form: !!document.getElementById('ltDigitalForm'),
        mixList: !!mixList,
        mixOpts: mixOpts,
        mixListAttr: mixInput && mixInput.getAttribute('list'),
        mixValue: mixInput && mixInput.value,
        contract: contractList && Array.from(contractList.options).map(o => o.value),
        hauler: haulerList && Array.from(haulerList.options).map(o => o.value),
        truck: (document.getElementById('lt_df_list_truck_no') && Array.from(document.getElementById('lt_df_list_truck_no').options).map(o => o.value)) || []
      };
    })())`));
    assert.ok(st.form, 'digital form is on the Tickets tab');
    assert.ok(st.mixList, 'Mix Design ID has a datalist');
    assert.ok(st.mixListAttr === 'lt_df_list_mix_name', 'mix input is wired to the approved-mix list');
    assert.ok(st.mixOpts.indexOf('ACME 4500 Class A') >= 0, 'approved mix is in the Mix Design ID list');
    assert.ok(st.mixOpts.indexOf('Bridge Mix') >= 0, 'second approved mix is in the list');
    assert.ok(st.mixOpts.indexOf("Aaron's Special Mix") >= 0, 'staff-entered approved mix is in Mix Design ID');
    assert.ok(st.mixOpts.indexOf('Pending Mix') < 0, 'pending mix is not in the Mix Design ID list');
    assert.ok(st.mixOpts.indexOf('Old Mix') < 0, 'ticket history mix is not in the Mix Design ID list');
    assert.ok(st.contract && st.contract.indexOf('T201904') >= 0, 'prior contract is suggested');
    assert.ok(st.hauler && st.hauler.indexOf('Shore Haul') >= 0, 'prior hauler is suggested');
    assert.ok(st.truck.indexOf('17') >= 0, 'prior truck is suggested');
    if (shotDir) {
      const height = Number(await evaluate('Math.min(6000, Math.max(document.documentElement.scrollHeight, (document.getElementById("ltTicketsRoot")||{}).scrollHeight||0, (document.querySelector(".view.active")||{}).scrollHeight||0, ' + h + '))'));
      await send('Emulation.setDeviceMetricsOverride', { width: w, height, deviceScaleFactor: 1, mobile });
      await new Promise(r => setTimeout(r, 300));
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      fs.mkdirSync(shotDir, { recursive: true });
      fs.writeFileSync(path.join(shotDir, name), Buffer.from(shot.data, 'base64'));
    }
    const typed = await evaluate(`(function(){
      const mixInput = document.querySelector('[data-lt-df="mix_name"]');
      mixInput.value = 'Brand New Mix';
      mixInput.dispatchEvent(new Event('input'));
      return mixInput.value;
    })()`);
    assert.strictEqual(typed, 'Brand New Mix', 'Mix Design ID still accepts a typed value');
    await evaluate(`(function(){
      if (typeof switchConcreteTab === 'function') switchConcreteTab('mixes');
      if (typeof renderMixDesignLibrary === 'function') renderMixDesignLibrary();
    })()`);
    const mixes = JSON.parse(await evaluate(`JSON.stringify((function(){
      const list = document.getElementById('mixDesignList');
      const text = list ? list.innerText : '';
      return { text: text, empty: /No mix designs yet/.test(text) };
    })())`));
    assert.ok(!mixes.empty, 'Mixes tab is not empty for a supplier with approved mixes');
    assert.ok(mixes.text.indexOf("Aaron's Special Mix") >= 0, 'approved mix is on Mixes');
    assert.ok(mixes.text.indexOf('ACME 4500 Class A') >= 0, 'company approved mix is on Mixes');
    if (shotDir) {
      const height = Number(await evaluate('Math.min(6000, Math.max(document.documentElement.scrollHeight, (document.querySelector(".view.active")||{}).scrollHeight||0, ' + h + '))'));
      await send('Emulation.setDeviceMetricsOverride', { width: w, height, deviceScaleFactor: 1, mobile });
      await new Promise(r => setTimeout(r, 300));
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      fs.writeFileSync(path.join(shotDir, name.replace('after-', 'mixes-')), Buffer.from(shot.data, 'base64'));
    }
  };
  await shoot(1280, 900, false, 'after-desktop-1280.png');
  await shoot(412, 900, true, 'after-phone-412.png');
  return 'ok';
});
if (run && run.skipped) { console.log('SKIP eticket-dropdowns-smoke (no Chrome)'); process.exit(0); }
console.log('ok   eticket-dropdowns-smoke');
