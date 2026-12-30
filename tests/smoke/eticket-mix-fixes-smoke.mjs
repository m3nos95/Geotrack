#!/usr/bin/env node
// Regression smoke tests for E-Ticketing & Mix Designs bug fixes (build 2026.12.95-dedupe-autofill).
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));

const MOCK = {
  supplier_profiles: [
    { plant_key: 'sup_a1', company_id: 'acme', company_name: 'ACME Ready Mix', plant_name: 'Dover Plant' }
  ],
  st_user_profiles: [
    { app_user_id: 'sup_a1', role: 'supplier', active: true, supplier_plant_key: 'sup_a1', supplier_company_name: 'ACME Ready Mix' }
  ],
  mix_designs: [
    { id: 'm1', name: '4500 Class A', supplier: 'ACME Ready Mix', concrete_class: 'A', required_fc: 4500, plant: 'Dover', status: 'approved', owner_id: 'sup_a1', materials: {}, batch_targets: { cement_lb: 600 }, updated_at: '2026-12-20T12:00:00Z' },
    { id: 'm2', name: '3000 Class B', supplier: 'ACME Ready Mix', concrete_class: 'B', required_fc: 3000, plant: 'Dover', status: 'pending', owner_id: 'sup_a1', materials: {}, batch_targets: { cement_lb: 517 }, updated_at: '2026-12-21T12:00:00Z' },
    { id: 'm_sister', name: 'Sister Plant Mix', supplier: 'ACME Ready Mix', concrete_class: 'A', required_fc: 4500, plant: 'Lewes', status: 'approved', owner_id: 'sup_a2', materials: {}, updated_at: '2026-12-21T12:00:00Z' }
  ],
  concrete_pours: [
    { id: 'p1', contract: 'T2026-01', pour_location: 'Pier 2 Footing', pour_date: '2026-12-29', status: 'open' },
    { id: 'p2', contract: 'T2026-99', pour_location: 'Other Contract Bridge', pour_date: '2026-12-29', status: 'open' }
  ],
  concrete_tickets: [
    { id: 't_asp', status: 'issued', ticket_no: 'ASP-1', truck_no: 'A12', contract: 'T2026-01', ticket_date: '2026-12-29', quantity_cy: 20, net_wt: 20, material_kind: 'asphalt', weight_unit: 'ton', supplier_name: 'ACME Asphalt', plant: 'Dover', version: 1, flags: [] },
    { id: 't_acc', status: 'accepted', ticket_no: 'CON-2', truck_no: '22', contract: 'T2026-01', ticket_date: '2026-12-29', quantity_cy: 9, accepted_qty_cy: 8.5, material_kind: 'concrete', weight_unit: 'cy', supplier_name: 'ACME Ready Mix', plant: 'Dover', mix_name_raw: '4500 Class A', version: 2, flags: [] },
    { id: 't_rej', status: 'rejected', ticket_no: 'CON-3', truck_no: '31', contract: 'T2026-01', ticket_date: '2026-12-29', quantity_cy: 7, material_kind: 'concrete', weight_unit: 'cy', supplier_name: 'ACME Ready Mix', plant: 'Dover', mix_name_raw: '4500 Class A', version: 2, flags: [] }
  ],
  concrete_tickets_supplier: [],
  concrete_ticket_rules: [
    { id: 'r1', max_batch_to_discharge_min: 90, reject_reasons: ['over_time', 'over_water', 'off_mix', 'slump', 'air', 'temperature', 'wrong_project', 'other'] }
  ],
  concrete_sets: []
};

function setup(user, M, opts) {
  window._rpcCalls = [];
  window._upsertCalls = [];
  const failMixUpsert = !!(opts && opts.failMixUpsert);
  const q = (t) => {
    let one = false;
    const eqs = [];
    const ins = [];
    const isNulls = [];
    let upsertRows = null;
    const b = {
      select() { return b; }, order() { return b; }, limit() { return b; }, gt() { return b; }, range() { return b; },
      eq(k, v) { eqs.push([k, v]); return b; },
      in(k, arr) { ins.push([k, arr]); return b; },
      is(k, v) { isNulls.push([k, v]); return b; },
      gte() { return b; }, neq() { return b; }, match() { return b; },
      single() { one = true; return b; }, maybeSingle() { one = true; return b; },
      upsert(rows) { upsertRows = rows; window._upsertCalls.push({ table: t, rows }); return b; },
      insert() { return b; }, update() { return b; }, delete() { return b; },
      then(res, rej) {
        if (upsertRows && t === 'mix_designs' && failMixUpsert) {
          return Promise.resolve({ data: null, error: { message: 'RLS denied' } }).then(res, rej);
        }
        let rows = (M[t] || []).slice();
        for (const [k, v] of eqs) rows = rows.filter(r => r[k] === v);
        for (const [k, arr] of ins) rows = rows.filter(r => arr.includes(r[k]));
        for (const [k, v] of isNulls) rows = rows.filter(r => v === null ? (r[k] == null) : (r[k] === v));
        return Promise.resolve({ data: one ? (rows[0] || null) : rows, error: null, count: rows.length }).then(res, rej);
      }
    };
    return b;
  };
  db = {
    from: q,
    rpc(name, args) {
      window._rpcCalls.push({ name, args });
      return Promise.resolve({ data: Object.assign({ id: args && args.p_ticket_id || 't_new', status: 'received', version: 2 }, args && args.p_fields || {}), error: null });
    },
    channel() { return { on() { return this; }, subscribe() { return this; } }; },
    removeChannel() {},
    auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: null } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; } },
    storage: { from() { return { createSignedUrl: async () => ({ data: null }) }; } }
  };
  if (typeof _labtrakSourceState !== 'undefined') _labtrakSourceState = 'ok';
  if (typeof writeMixDesignDoc === 'function') {
    writeMixDesignDoc(M.mix_designs.map(r => typeof mixDesignFromRow === 'function' ? mixDesignFromRow(r) : r));
  }
  if (typeof writeSupplierProfileMap === 'function') {
    writeSupplierProfileMap({ sup_a1: { plantKey: 'sup_a1', companyName: 'ACME Ready Mix', plantName: 'Dover Plant' } });
  }
  currentUser = Object.assign({ id: user.id || (user.role + '_1'), name: user.name || 'Staff (fake)' }, user);
  if (typeof applyRoleUI === 'function') applyRoleUI(user.role);
  document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
  return new Promise(r => setTimeout(() => r(true), 200));
}

await withLabtrakPage(root, async ({ evaluate, send }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 840, deviceScaleFactor: 1, mobile: false });

  // 1. Field user: open asphalt ticket -> check no duplicate Pour label, contract-filtered pours, human reject reasons, checkbox unchecked by default, save sends material_kind='asphalt' & pour_location
  await evaluate('(' + setup.toString() + ')(' + JSON.stringify({ role: 'field' }) + ',' + JSON.stringify(MOCK) + ')');
  await evaluate("switchView('etickets'); true");
  await new Promise(r => setTimeout(r, 300));
  await evaluate('document.querySelector(\'[data-lt-open="t_asp"]\').click(); true');
  await new Promise(r => setTimeout(r, 300));

  const fieldCheck = JSON.parse(await evaluate(`JSON.stringify({
    pourLabels: Array.from(document.querySelectorAll('#ltLoadDetail label')).filter(l => l.textContent.trim() === 'Pour').length,
    pourOptions: Array.from(document.querySelectorAll('#lt_pour_pick option')).map(o => o.textContent),
    rejectOptions: Array.from(document.querySelectorAll('#lt_reason option')).map(o => o.textContent),
    truckMarkedChecked: document.getElementById('lt_truck_marked')?.checked,
    truckObsValue: document.getElementById('lt_truck_obs')?.value
  })`));
  assert.equal(fieldCheck.pourLabels, 1, 'exactly one Pour label');
  assert.ok(fieldCheck.pourOptions.some(t => t.includes('Pier 2 Footing')), 'matching contract pour shown');
  assert.ok(!fieldCheck.pourOptions.some(t => t.includes('Other Contract Bridge')), 'other contract pour hidden');
  assert.ok(fieldCheck.rejectOptions.includes('Over time limit'), 'human-readable reject reason');
  assert.equal(fieldCheck.truckMarkedChecked, false, 'truck_marked starts unchecked on unreceived ticket');
  assert.equal(fieldCheck.truckObsValue, '', 'truck_no_observed not prefilled');

  // Fill a new pour location and click Save field data -> RPC receives material_kind='asphalt' and pour_location
  await evaluate("document.getElementById('lt_pour_location').value = 'New Pier 5'; document.getElementById('ltSaveReceipt').click(); true");
  await new Promise(r => setTimeout(r, 200));
  const saveCall = JSON.parse(await evaluate("JSON.stringify(window._rpcCalls.find(c => c.name === 'ticket_receive') || null)"));
  assert.ok(saveCall, 'ticket_receive called');
  assert.equal(saveCall.args.p_fields.material_kind, 'asphalt');
  assert.equal(saveCall.args.p_fields.pour_location, 'New Pier 5');

  // 2. Field user on Mixes tab sees approved mixes (Bug 19)
  await evaluate("switchView('concrete'); switchConcreteTab('mixes'); true");
  await new Promise(r => setTimeout(r, 250));
  const fieldMixCount = await evaluate("document.querySelectorAll('#mixDesignList .mix-row').length");
  assert.ok(fieldMixCount >= 1, 'field user sees approved mixes');

  // 3. Admin: Package panel only lists accepted unpackaged tickets (Bug 2); accepted ticket detail locks inputs & hides Accept/Reject/Save (Bug 17)
  await evaluate('(' + setup.toString() + ')(' + JSON.stringify({ role: 'admin' }) + ',' + JSON.stringify(MOCK) + ')');
  await evaluate("switchView('etickets'); true");
  await new Promise(r => setTimeout(r, 300));
  await evaluate("document.getElementById('ltPackageBtn').click(); true");
  await new Promise(r => setTimeout(r, 300));
  const pkgIds = JSON.parse(await evaluate("JSON.stringify(Array.from(document.querySelectorAll('[data-pkg-id]')).map(el => el.getAttribute('data-pkg-id')))"));
  assert.deepEqual(pkgIds, ['t_acc'], 'package panel only includes accepted unpackaged ticket');

  // Open accepted ticket -> finalized lock
  await evaluate("window.LabTrakTickets.openTicket(" + JSON.stringify(MOCK.concrete_tickets[1]) + "); true");
  await new Promise(r => setTimeout(r, 250));
  const finCheck = JSON.parse(await evaluate(`JSON.stringify({
    saveBtn: !!document.getElementById('ltSaveReceipt'),
    accBtn: !!document.getElementById('ltAccept'),
    rejBtn: !!document.getElementById('ltReject'),
    contractDisabled: !!document.getElementById('lt_contract')?.disabled
  })`));
  assert.equal(finCheck.saveBtn, false, 'Save hidden on accepted ticket');
  assert.equal(finCheck.accBtn, false, 'Accept hidden on accepted ticket');
  assert.equal(finCheck.rejBtn, false, 'Reject hidden on accepted ticket');
  assert.equal(finCheck.contractDisabled, true, 'Inputs disabled on accepted ticket');

  // 4. Mix edit: saves ONLY the edited mix, preserves batch_targets (Bugs 3 & 4), and keeps form open on DB failure (Bug 12)
  await evaluate("switchView('concrete'); switchConcreteTab('mixes'); editMixDesign('m2'); true");
  await new Promise(r => setTimeout(r, 200));
  await evaluate("document.getElementById('md_name').value = '3000 Class B Edited'; saveMixDesign(false); true");
  await new Promise(r => setTimeout(r, 250));
  const upsert = JSON.parse(await evaluate("JSON.stringify(window._upsertCalls.find(c => c.table === 'mix_designs') || null)"));
  assert.ok(upsert, 'mix_designs upsert called');
  assert.equal(upsert.rows.length, 1, 'only 1 mix upserted (not all mixes)');
  assert.equal(upsert.rows[0].id, 'm2');
  assert.deepEqual(upsert.rows[0].batch_targets, { cement_lb: 517 }, 'batch_targets preserved on edit');

  // Failed mix save keeps form open (Bug 12)
  await evaluate('(' + setup.toString() + ')(' + JSON.stringify({ role: 'admin' }) + ',' + JSON.stringify(MOCK) + ',' + JSON.stringify({ failMixUpsert: true }) + ')');
  await evaluate("switchView('concrete'); switchConcreteTab('mixes'); editMixDesign('m2'); true");
  await new Promise(r => setTimeout(r, 200));
  await evaluate("document.getElementById('md_name').value = 'Unsaved Edit'; saveMixDesign(false); true");
  await new Promise(r => setTimeout(r, 250));
  const failForm = JSON.parse(await evaluate(`JSON.stringify({
    open: document.getElementById('mixDesignFormCard')?.classList.contains('open'),
    nameVal: document.getElementById('md_name')?.value
  })`));
  assert.equal(failForm.open, true, 'form stays open after failed DB save');
  assert.equal(failForm.nameVal, 'Unsaved Edit', 'form input preserved after failed DB save');

  // 5. Bug 5: pushLeftoverMixDesigns does NOT re-upload mixes not in unsynced set
  await evaluate("localStorage.removeItem('labtrak_unsynced_mix_ids'); window._upsertCalls = []; pushLeftoverMixDesigns(); true");
  await new Promise(r => setTimeout(r, 200));
  const leftoverCount = await evaluate("window._upsertCalls.filter(c => c.table === 'mix_designs').length");
  assert.equal(leftoverCount, 0, 'pushLeftoverMixDesigns does not resurrect deleted mixes');

  // 6. Bug 8: previewFlags flags TIME_UNCHECKED / OVER_TIME when discharge time is blank
  const timeFlags = JSON.parse(await evaluate(`JSON.stringify({
    warn: window.LabTrakConcreteTicket.previewFlags(
      { material_kind: 'concrete', batch_at: '2026-12-29T10:00:00Z', quantity_cy: 8, mix_design_id: 'm1' },
      { arrival_at: '2026-12-29T10:30:00Z' },
      { max_batch_to_discharge_min: 90 },
      { id: 'm1', status: 'approved' }
    ).map(f => f.code),
    over: window.LabTrakConcreteTicket.previewFlags(
      { material_kind: 'concrete', batch_at: '2026-12-29T10:00:00Z', quantity_cy: 8, mix_design_id: 'm1' },
      { arrival_at: '2026-12-29T12:00:00Z' },
      { max_batch_to_discharge_min: 90 },
      { id: 'm1', status: 'approved' }
    ).map(f => f.code)
  })`));
  assert.ok(timeFlags.warn.includes('TIME_UNCHECKED'), 'previewFlags warns TIME_UNCHECKED');
  assert.ok(timeFlags.over.includes('OVER_TIME'), 'previewFlags fails OVER_TIME');

  // 7. Bug 15: Supplier suggestions exclude sister plant's mix
  await evaluate('(' + setup.toString() + ')(' + JSON.stringify({ role: 'supplier', id: 'sup_a1', name: 'Jane Doe' }) + ',' + JSON.stringify(MOCK) + ')');
  await evaluate("switchView('etickets'); window.LabTrakTickets.renderSupplierTickets(); true");
  await new Promise(r => setTimeout(r, 350));
  const supCheck = JSON.parse(await evaluate(`JSON.stringify({
    supplierVal: document.getElementById('lt_df_supplier_name')?.value || '',
    plantVal: document.getElementById('lt_df_plant')?.value || '',
    mixOpts: Array.from(document.querySelectorAll('#lt_df_mix_name_list option, #lt_df_mix_name option')).map(o => o.value || o.textContent)
  })`));
  assert.equal(supCheck.supplierVal, 'ACME Ready Mix', 'supplier_name defaults to company name');
  assert.equal(supCheck.plantVal, 'Dover Plant', 'plant defaults to plant name');
  assert.ok(!supCheck.mixOpts.includes('Sister Plant Mix'), 'sister plant mix excluded from suggestions');
  // 8. Only Concrete and Hot Mix are offered or accepted
  await evaluate('(' + setup.toString() + ')(' + JSON.stringify({ role: 'admin' }) + ',' + JSON.stringify(MOCK) + ')');
  await evaluate("switchView('etickets'); true");
  await new Promise(r => setTimeout(r, 300));
  const hotDetail = await evaluate("(async () => { await window.LabTrakTickets.openTicket(" + JSON.stringify(MOCK.concrete_tickets[0]) + "); return document.getElementById('ltLoadDetail').textContent; })()");
  assert.ok(hotDetail.includes('Hot Mix'), 'asphalt ticket detail is labelled Hot Mix');
  assert.ok(!/Asphalt/.test(hotDetail.replace(/ACME Asphalt/g, '')), 'detail does not label the material Asphalt');

  await evaluate("document.getElementById('ltPackageBtn').click(); true");
  await new Promise(r => setTimeout(r, 300));
  const filterOpts = JSON.parse(await evaluate("JSON.stringify(Array.from(document.querySelectorAll('#lt_pkg_kind option')).map(o => [o.value, o.textContent]))"));
  assert.deepEqual(filterOpts, [['', 'All'], ['concrete', 'Concrete'], ['asphalt', 'Hot Mix']], 'package filter offers only Concrete and Hot Mix');

  await evaluate('(' + setup.toString() + ')(' + JSON.stringify({ role: 'supplier', id: 'sup_a1', name: 'Jane Doe' }) + ',' + JSON.stringify(MOCK) + ')');
  await evaluate("window.LabTrakTickets.clearLocal(); switchView('etickets'); window.LabTrakTickets.renderSupplierTickets(); true");
  await new Promise(r => setTimeout(r, 350));
  const materialCheck = JSON.parse(await evaluate('(' + `async () => {
    const opts = sel => Array.from(document.querySelectorAll(sel + ' option')).map(o => [o.value, o.textContent]);
    const digital = opts('#lt_df_material_kind');
    const supplierText = document.getElementById('ltTicketsRoot')?.textContent || '';
    const sel = document.getElementById('lt_df_material_kind');
    sel.value = 'asphalt';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const hotKind = window.LabTrakTickets.readDigitalForm().material_kind;

    // A tampered client selection must not send an aggregate ticket to the server.
    const aggOpt = document.createElement('option');
    aggOpt.value = 'aggregate';
    const current = document.getElementById('lt_df_material_kind');
    current.appendChild(aggOpt);
    current.value = 'aggregate';
    document.getElementById('lt_df_ticket_no').value = 'AGG-FORM';
    const net = document.getElementById('lt_df_net_wt');
    if (net) net.value = '20';
    window._rpcCalls.length = 0;
    await window.LabTrakTickets.issueFromDigitalForm();
    const rejectedCalls = window._rpcCalls.filter(c => c.name === 'ticket_issue').length;

    window._mockRead = { ticket_no: 'UP-1', ticket_date: '2026-12-29', material_kind: 'asphalt', net_wt: 20 };
    db.functions = { invoke: async () => ({ data: { text: JSON.stringify(window._mockRead) }, error: null }) };
    const upload = async (file) => {
      const original = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () {
        if (this.type === 'file') {
          Object.defineProperty(this, 'files', { value: [file] });
          this.onchange({ target: this });
          return;
        }
        return original.call(this);
      };
      try { await window.LabTrakTickets.openUpload(); }
      finally { HTMLInputElement.prototype.click = original; }
    };
    await upload(new File(['%PDF-1.4'], 'ticket.pdf', { type: 'application/pdf' }));
    const review = opts('#ltReviewFields [data-lt-field="material_kind"]');
    const reviewValue = document.querySelector('#ltReviewFields [data-lt-field="material_kind"]')?.value;

    window._mockRead = { ticket_no: 'UP-2', ticket_date: '2026-12-29', material_kind: 'aggregate', net_wt: 20 };
    await upload(new File(['%PDF-1.4'], 'old.pdf', { type: 'application/pdf' }));
    const oldSelect = document.querySelector('#ltReviewFields [data-lt-field="material_kind"]');
    const oldValue = oldSelect?.value;
    const oldChoices = oldSelect ? Array.from(oldSelect.options).filter(o => !o.disabled).map(o => o.value) : [];
    window._rpcCalls.length = 0;
    await window.LabTrakTickets.confirmRead();
    const reviewRejected = window._rpcCalls.filter(c => c.name === 'ticket_issue').length;
    document.getElementById('ltReview').hidden = true;

    const importedFile = new File([JSON.stringify([
      { ticket_no: 'IMP-1', material_kind: 'aggregate', net_wt: 20 },
      { ticket_no: 'IMP-2', material_kind: 'Hot Mix', net_wt: 18 }
    ])], 'tickets.json', { type: 'application/json' });
    await upload(importedFile);
    window._rpcCalls.length = 0;
    document.getElementById('ltCsvConfirm').click();
    await new Promise(r => setTimeout(r, 300));
    const imported = window._rpcCalls.filter(c => c.name === 'ticket_issue').map(c => [c.args.p_payload.ticket_no, c.args.p_payload.material_kind]);
    return JSON.stringify({ digital, supplierText, hotKind, rejectedCalls, review, reviewValue, oldValue, oldChoices, reviewRejected, imported });
}` + ')()'));

  const onlyTwo = [['concrete', 'Concrete'], ['asphalt', 'Hot Mix']];
  assert.deepEqual(materialCheck.digital, onlyTwo, 'supplier digital form offers only Concrete and Hot Mix');
  assert.deepEqual(materialCheck.review, onlyTwo, 'uploaded ticket review offers only Concrete and Hot Mix');
  assert.equal(materialCheck.reviewValue, 'asphalt');
  assert.equal(materialCheck.hotKind, 'asphalt', 'Hot Mix is still stored as asphalt');
  assert.ok(/hot mix/i.test(materialCheck.supplierText), 'supplier help refers to Hot Mix');
  assert.ok(!/\baggregate\b/i.test(materialCheck.supplierText.replace(/(fine|coarse) aggregate/ig, '')), 'supplier page does not mention aggregate tickets');
  assert.equal(materialCheck.rejectedCalls, 0, 'digital form does not submit aggregate');
  assert.equal(materialCheck.oldValue, 'unsupported', 'unsupported upload does not silently become concrete');
  assert.deepEqual(materialCheck.oldChoices, ['concrete', 'asphalt']);
  assert.equal(materialCheck.reviewRejected, 0, 'unsupported upload cannot be issued');
  assert.deepEqual(materialCheck.imported, [['IMP-2', 'asphalt']], 'bulk import skips unsupported material and issues Hot Mix');

  for (const file of ['js/modules/guided-flows-etickets.js', 'js/modules/guided-flows-portals.js']) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.ok(!/asphalt, or aggregate|asphalt and aggregate|\*\*Aggregate\*\*|\*\*Asphalt\*\*/i.test(text), file + ' has no old ticket material wording');
    assert.ok(/Hot Mix/.test(text), file + ' uses Hot Mix');
  }
});

console.log('PASS: eticket-mix-fixes-smoke');
