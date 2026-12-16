#!/usr/bin/env node
// Field Loads: scan-first chrome, paper gate, office More menu.
// ETICKET_LOADS_SHOT_DIR=dir writes phone (412) screenshots.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const shotDir = process.env.ETICKET_LOADS_SHOT_DIR || '';

const MOCK = {
  supplier_profiles: [{ plant_key: 'sup_a1', company_id: 'acme', company_name: 'ACME Ready Mix' }],
  st_user_profiles: [{ app_user_id: 'sup_a1', role: 'supplier', active: true, supplier_plant_key: 'sup_a1', supplier_company_name: 'ACME Ready Mix' }],
  mix_designs: [],
  concrete_sets: [],
  concrete_tickets: [
    { id: 't-1', status: 'issued', ticket_no: '88213', truck_no: '17', contract: 'T201904', ticket_date: '2026-12-15', quantity_cy: 8, material_kind: 'concrete', supplier_name: 'ACME Ready Mix', plant: 'Dover', paper_fallback: false }
  ]
};

async function setupLoads(role, extra, M) {
  const q = (t) => { const b = {
    select() { return b; }, order() { return b; }, limit() { return b; }, gt() { return b; }, eq() { return b; }, in() { return b; }, range() { return b; },
    is() { return b; }, gte() { return b; }, neq() { return b; }, match() { return b; }, single() { return b; }, maybeSingle() { return b; },
    upsert() { return b; }, insert() { return b; }, update() { return b; }, delete() { return b; },
    then(res, rej) { return Promise.resolve({ data: (M[t] || []).slice(), error: null, count: (M[t] || []).length }).then(res, rej); } }; return b; };
  db = { from: q, rpc: () => q('rpc'), channel() { return { on() { return this; }, subscribe() { return this; } }; }, removeChannel() {},
    auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: null } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; } },
    storage: { from() { return { createSignedUrl: async () => ({ data: null }) }; } } };
  if (typeof _labtrakSourceState !== 'undefined') _labtrakSourceState = 'ok';
  currentUser = { id: role + '_1', name: role === 'admin' ? 'Admin (fake)' : 'Field Staff (fake)', role: role };
  if (typeof applyRoleUI === 'function') applyRoleUI(role);
  switchView('concrete');
  if (typeof switchConcreteTab === 'function') switchConcreteTab('loads');
  if (window.LabTrakTickets && typeof LabTrakTickets.renderLoads === 'function') {
    await LabTrakTickets.renderLoads();
  }
  document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
  document.querySelectorAll('.toast, [class*="source-banner"], [id*="SourceBanner"]').forEach(e => e.style.display = 'none');
  if (extra === 'more') {
    const more = document.getElementById('ltMoreBtn');
    if (more) more.click();
  }
  if (extra === 'paper') {
    const link = document.getElementById('ltPaperLink');
    if (link) link.click();
    await new Promise(r => setTimeout(r, 250));
    const cont = document.getElementById('ltPaperContinue');
    if (cont) cont.click();
  }
  await new Promise(r => setTimeout(r, 200));
  return true;
}

function setupCall(role, extra) {
  return '(' + setupLoads.toString() + ')(' + JSON.stringify(role) + ',' + JSON.stringify(extra) + ',' + JSON.stringify(MOCK) + ')';
}

function readState() {
  return `JSON.stringify((function(){
    const sel = document.getElementById('ltPaperReason');
    const opts = sel ? Array.from(sel.options).map(o => o.value) : [];
    const modal = document.getElementById('ltPaperModal');
    const moreMenu = document.getElementById('ltMoreMenu');
    const sub = (document.querySelector('#ltLoadsRoot .mix-phone-count') || {}).textContent || '';
    return {
      search: !!document.getElementById('ltLoadSearch'),
      scan: !!document.getElementById('ltScanBtn'),
      paperLink: !!document.getElementById('ltPaperLink'),
      photoBtn: !!document.getElementById('ltPhotoBtn'),
      more: !!document.getElementById('ltMoreBtn'),
      moreOpen: !!(moreMenu && !moreMenu.hidden),
      importBtn: !!document.getElementById('ltImportBtn'),
      packageBtn: !!document.getElementById('ltPackageBtn'),
      paperListBtn: !!document.getElementById('ltPaperListBtn'),
      missingBtn: !!document.getElementById('ltMissingBtn'),
      exportBtn: !!document.getElementById('ltExportLoadsBtn'),
      subtitle: sub,
      paperModal: !!(modal && !modal.hidden),
      reasonOptions: opts,
      enrolledNote: !!(document.getElementById('ltPaperEnrolledNote') && !document.getElementById('ltPaperEnrolledNote').hidden),
      toast: Array.from(document.querySelectorAll('.toast, [class*="toast"]')).map(e => e.textContent).join(' ')
    };
  })())`;
}

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  const shoot = async (name) => {
    if (!shotDir) return;
    const height = Number(await evaluate('Math.min(2400, Math.max(document.documentElement.scrollHeight, (document.getElementById("ltLoadsRoot")||{}).scrollHeight||0, 900))'));
    await send('Emulation.setDeviceMetricsOverride', { width: 412, height, deviceScaleFactor: 2, mobile: true });
    await new Promise(r => setTimeout(r, 200));
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.mkdirSync(shotDir, { recursive: true });
    fs.writeFileSync(path.join(shotDir, name), Buffer.from(shot.data, 'base64'));
  };

  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 900, deviceScaleFactor: 2, mobile: true });

  await evaluate(setupCall('field', ''));
  const field = JSON.parse(await evaluate(readState()));
  assert.ok(field.search, 'field keeps the search box');
  assert.ok(field.scan, 'field sees Scan ticket QR');
  assert.ok(field.paperLink, 'field sees the paper text link');
  assert.ok(!field.photoBtn, 'field does not get Photograph paper ticket');
  assert.ok(!field.more, 'field roles do not get the More menu');
  assert.ok(!field.importBtn && !field.missingBtn && !field.exportBtn, 'office tools are off the field view');
  assert.ok(/Scan the e-ticket QR/.test(field.subtitle), 'field subtitle is scan-first');
  await shoot('after-field-phone-412.png');

  await evaluate(setupCall('lab', ''));
  const lab = JSON.parse(await evaluate(readState()));
  assert.ok(!lab.more, 'lab does not get the More menu');

  await evaluate(setupCall('admin', 'more'));
  const admin = JSON.parse(await evaluate(readState()));
  assert.ok(admin.more, 'admin sees More');
  assert.ok(admin.moreOpen, 'admin More menu opens');
  assert.ok(admin.importBtn && admin.packageBtn && admin.paperListBtn && admin.missingBtn && admin.exportBtn,
    'office tools live in More');
  await shoot('after-admin-more-phone-412.png');

  await evaluate(setupCall('concrete', 'more'));
  const conc = JSON.parse(await evaluate(readState()));
  assert.ok(conc.more && conc.importBtn, 'concrete office role sees More');

  await evaluate(setupCall('section_admin', ''));
  const sa = JSON.parse(await evaluate(readState()));
  assert.ok(sa.more, 'section_admin sees More');

  await evaluate(setupCall('field', 'paper'));
  const paper = JSON.parse(await evaluate(readState()));
  assert.ok(paper.paperModal, 'paper fallback modal opens');
  assert.ok(paper.reasonOptions.indexOf('E-ticket system down') >= 0);
  assert.ok(paper.reasonOptions.indexOf('Other') >= 0);
  assert.ok(paper.reasonOptions.indexOf('Supplier not set up for e-tickets') < 0,
    'Supplier not set up is hidden for an enrolled supplier');
  assert.ok(paper.enrolledNote, 'enrolled supplier note is shown');
  assert.ok(paper.paperModal, 'paper fallback is rejected without a reason and the modal stays open');

  return 'ok';
});
if (run && run.skipped) { console.log('SKIP eticket-digital-loads-smoke (no Chrome)'); process.exit(0); }
console.log('ok   eticket-digital-loads-smoke');
