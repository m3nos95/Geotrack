#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOT_DIR = process.env.SOS_A_SHOT_DIR || '';

async function snap(send, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(shot.data, 'base64'));
}

const PRE = `(() => {
  const companies = [
    { id: 'c-am', name: 'Allan Myers', name_key: 'allan myers', confirmed: true, active: true },
    { id: 'c-penn', name: 'Penn MD', name_key: 'penn md', confirmed: false, active: true },
    { id: 'c-ellis', name: 'Ellis Farms', name_key: 'ellis farms', confirmed: false, active: true },
  ];
  const contacts = [
    { id: 'ct-1', company_id: 'c-am', name: 'Allan Myers QC', email: 'qc@allanmyers.example', role: 'QC Manager', active: true },
    { id: 'ct-2', company_id: 'c-penn', name: 'Penn MD QC', email: 'qc@pennmd.example', role: 'Plant QC', active: true },
  ];
  const maps = [
    { stockpile_key: 'allan myers - cedar hill', stockpile_location: 'Allan Myers - Cedar Hill', company_id: 'c-am', confirmed: true },
    { stockpile_key: 'allan myers - elk mills', stockpile_location: 'Allan Myers - Elk Mills', company_id: 'c-am', confirmed: true },
    { stockpile_key: 'penn md', stockpile_location: 'Penn MD', company_id: 'c-penn', confirmed: false },
    { stockpile_key: 'ellis farms', stockpile_location: 'Ellis Farms', company_id: 'c-ellis', confirmed: false },
  ];
  const sends = [
    { id: 's-1', sample_id: 'samp-am', test_no: '1042', contract: 'T202601', company_id: null, company_name: null, version: 'internal', recipients_to: ['lab@agency.gov', 'les.pm@agency.gov'], recipients_cc: [], subject: 'LabTrak Report – T202601 – 1042 – CONFORMS', status: 'sent', sent_by: 'Aaron Admin', sent_at: '2026-12-30T15:10:00Z' },
    { id: 's-2', sample_id: 'samp-am', test_no: '1042', contract: 'T202601', company_id: 'c-am', company_name: 'Allan Myers', version: 'source', recipients_to: ['qc@allanmyers.example'], recipients_cc: ['lab@agency.gov'], subject: 'LabTrak Report – T202601 – 1042 – CONFORMS', status: 'sent', sent_by: 'Aaron Admin', sent_at: '2026-12-30T15:10:02Z' },
  ];
  const projects = [
    { id: 'p-1', contract: 'T202601', road: 'SR 1 Corridor', contractor: 'Allan Myers', project_manager: 'pm_les', email_distribution: 'qa@agency.gov, old-contractor@allanmyers.example' },
  ];
  const samples = [
    { id: 'samp-am', test_no: '1042', contract: 'T202601', test_category: 'aggregate', supplied_by: 'Allan Myers - Cedar Hill', material_type: 'GABC', status: 'complete', dist_status: 'approved', dist_approved_by: 'Aaron Admin', date_sampled: '2026-12-28', location: 'Stockpile A' },
    { id: 'samp-unmapped', test_no: '1043', contract: 'T202601', test_category: 'aggregate', supplied_by: 'Unknown Quarry', material_type: 'GABC', status: 'complete', dist_status: 'approved', date_sampled: '2026-12-28' },
    { id: 'samp-nocontact', test_no: '1044', contract: 'T202601', test_category: 'aggregate', supplied_by: 'Ellis Farms', material_type: 'GABC', status: 'complete', dist_status: 'approved', date_sampled: '2026-12-28' },
  ];
  const approvedSources = [
    { id: 'as-1', stockpile_location: 'Allan Myers - Cedar Hill', material_type: 'GABC', status: 'approved', sample_date: '2026-12-01', expire_date: '2027-03-01' },
    { id: 'as-2', stockpile_location: 'Penn MD', material_type: 'GABC', status: 'approved', sample_date: '2026-12-01', expire_date: '2027-03-01' },
    { id: 'as-3', stockpile_location: 'Ellis Farms', material_type: 'GABC', status: 'approved', sample_date: '2026-12-01', expire_date: '2027-03-01' },
  ];
  const T = {
    source_companies: companies,
    source_contacts: contacts,
    source_company_map: maps,
    report_email_sends: sends,
    projects,
    samples,
    approved_sources: approvedSources,
    labtrak_shared: [{ id: 'report_internal_distribution', payload: { emails: 'lab@agency.gov', ccLabOnSourceCopies: true } }],
    app_users: [{ id: 'u-1', name: 'Aaron Admin', role: 'admin', can_approve: true }],
  };
  window.__invokedEmails = [];
  function mkQ(tbl) {
    let filters = [];
    const run = () => {
      let rows = (T[tbl] || []).slice();
      for (const [k, v] of filters) rows = rows.filter(r => String(r[k]) === String(v));
      return rows;
    };
    const q = {
      select() { return q; },
      eq(k, v) { filters.push([k, v]); return q; },
      neq() { return q; }, in() { return q; }, ilike() { return q; }, or() { return q; },
      is() { return q; }, not() { return q; }, gte() { return q; }, lte() { return q; },
      order() { return q; }, limit() { return q; }, range() { return q; },
      single() { const r = run(); return Promise.resolve({ data: r[0] || null, error: null }); },
      maybeSingle() { const r = run(); return Promise.resolve({ data: r[0] || null, error: null }); },
      insert(b) { if (tbl === 'report_email_sends') sends.unshift({ id: 's-' + (sends.length + 1), sent_at: new Date().toISOString(), ...b }); return Promise.resolve({ data: b, error: null }); },
      update() { return q; }, upsert() { return Promise.resolve({ data: [], error: null }); }, delete() { return q; },
      then(res, rej) { const r = run(); return Promise.resolve({ data: r, error: null, count: r.length }).then(res, rej); },
    };
    return q;
  }
  const install = () => {
    window.db = {
      from: mkQ,
      rpc: (fn, args) => {
        if (fn === 'st_project_pm_email' && args?.p_manager === 'pm_les') {
          return Promise.resolve({ data: 'les.pm@agency.gov', error: null });
        }
        return Promise.resolve({ data: null, error: null });
      },
      functions: {
        invoke: (name, opts) => {
          window.__invokedEmails.push({ name, body: opts?.body });
          return Promise.resolve({ data: { ok: true, sent: 1 }, error: null });
        },
      },
      auth: {
        getSession: () => Promise.resolve({ data: { session: { user: { id: 'u-1', email: 'admin@agency.gov' } } }, error: null }),
        getUser: () => Promise.resolve({ data: { user: { id: 'u-1', email: 'admin@agency.gov' } }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
    };
  };
  window.supabase = { createClient: () => window.db };
  install();
  document.addEventListener('DOMContentLoaded', install);
})();`;

const res = await withLabtrakPage(ROOT, async ({ evaluate, send }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  await evaluate(`(() => {
    document.querySelectorAll('#setupOverlay,#userOverlay,#authOverlay').forEach(e => e.style.display = 'none');
    currentUser = window.currentUser = { id: 'adm-1', name: 'Aaron Admin', role: 'admin', can_approve: true };
    localStorage.setItem('sl_gmail_from', 'lab@agency.gov');
    localStorage.setItem('st_report_internal_dist', JSON.stringify({ emails: ['lab@agency.gov'], ccLabOnSourceCopies: true }));
    allProjects = [{ id: 'p-1', contract: 'T202601', road: 'SR 1 Corridor', contractor: 'Allan Myers', project_manager: 'pm_les', email_distribution: 'qa@agency.gov, old-contractor@allanmyers.example' }];
    window.generateReportPdfBase64 = async () => 'JVBERi0xLjQK';
    if (typeof applyRoleUI === 'function') applyRoleUI('admin');
    if (typeof setAppTheme === 'function') setAppTheme('dark');
    return true;
  })()`);

  // 1. Open Send Preview for Allan Myers sample
  await evaluate(`openReportSendPreview({
    id: 'samp-am', test_no: '1042', contract: 'T202601', test_category: 'aggregate',
    supplied_by: 'Allan Myers - Cedar Hill', material_type: 'GABC', status: 'complete',
    dist_status: 'approved', dist_approved_by: 'Aaron Admin', date_sampled: '2026-12-28'
  }, { mode: 'approve' })`);
  await new Promise(r => setTimeout(r, 350));

  const pvText = await evaluate(`document.getElementById('rpt-send-preview-body').innerText`);
  assert.ok(pvText.includes('lab@agency.gov'), 'preview includes global lab list');
  assert.ok(pvText.includes('les.pm@agency.gov'), 'preview includes resolved PM email');
  assert.ok(pvText.includes('qc@allanmyers.example'), 'preview includes Allan Myers contact');
  assert.ok(!pvText.includes('qc@pennmd.example'), 'preview NEVER includes Penn MD contact');
  await snap(send, 'preview-dark.png');

  await evaluate(`setAppTheme('light')`);
  await new Promise(r => setTimeout(r, 150));
  await snap(send, 'preview-light.png');
  await evaluate(`setAppTheme('dark')`);

  // 2. Cancel sends nothing
  await evaluate(`closeReportSendPreview()`);
  const afterCancel = await evaluate(`window.__invokedEmails.length`);
  assert.equal(afterCancel, 0, 'Cancel sends 0 emails');

  // 3. Reopen & Confirm sends 2 separate emails (internal + source), Allan Myers never gets Penn MD
  await evaluate(`openReportSendPreview({
    id: 'samp-am', test_no: '1042', contract: 'T202601', test_category: 'aggregate',
    supplied_by: 'Allan Myers - Cedar Hill', material_type: 'GABC', status: 'complete',
    dist_status: 'approved', date_sampled: '2026-12-28'
  }, { mode: 'approve' })`);
  await new Promise(r => setTimeout(r, 250));
  await evaluate(`confirmReportSendPreview()`);
  await new Promise(r => setTimeout(r, 350));

  const invoked = await evaluate(`window.__invokedEmails`);
  assert.equal(invoked.length, 2, 'Confirm sends 2 separate emails');
  const intCall = invoked.find(i => i.body.reportVersion === 'internal');
  const srcCall = invoked.find(i => i.body.reportVersion === 'source');
  assert.ok(intCall && srcCall, 'Both internal and source versions invoked');
  assert.ok(intCall.body.to.includes('les.pm@agency.gov'), 'Internal call includes PM');
  assert.equal(srcCall.body.to, 'qc@allanmyers.example', 'Source call goes ONLY to Allan Myers');
  assert.equal(srcCall.body.cc, 'lab@agency.gov', 'Source call CCs lab list');
  assert.ok(!srcCall.body.to.includes('pennmd'), 'Source call never includes Penn MD');

  // 4. Unmapped source flags "No source company: source not emailed"
  await evaluate(`openReportSendPreview({
    id: 'samp-unmapped', test_no: '1043', contract: 'T202601', test_category: 'aggregate',
    supplied_by: 'Unknown Quarry', material_type: 'GABC', status: 'complete'
  }, { mode: 'approve' })`);
  await new Promise(r => setTimeout(r, 250));
  const unmappedTxt = await evaluate(`document.getElementById('rpt-send-preview-body').innerText`);
  const unmappedChkDisabled = await evaluate(`document.getElementById('sc-pv-chk-source').disabled`);
  assert.ok(unmappedTxt.includes('No source company: source not emailed'), 'unmapped sample shows warning');
  assert.equal(unmappedChkDisabled, true, 'source checkbox disabled for unmapped sample');
  await evaluate(`closeReportSendPreview()`);

  // 5. Company with no contact shows "No contact" state
  await evaluate(`openReportSendPreview({
    id: 'samp-nocontact', test_no: '1044', contract: 'T202601', test_category: 'aggregate',
    supplied_by: 'Ellis Farms', material_type: 'GABC', status: 'complete'
  }, { mode: 'approve' })`);
  await new Promise(r => setTimeout(r, 250));
  const noContactTxt = await evaluate(`document.getElementById('rpt-send-preview-body').innerText`);
  assert.ok(noContactTxt.includes('No contact on file for Ellis Farms'), 'no-contact state shown');
  await evaluate(`closeReportSendPreview()`);

  // 6. Open Source Companies screen & capture dark + light screenshots
  await evaluate(`switchView('appsources')`);
  await new Promise(r => setTimeout(r, 300));
  await evaluate(`srcOpenCompaniesScreen('c-am')`);
  await new Promise(r => setTimeout(r, 350));
  const compTxt = await evaluate(`document.getElementById('src-companies-modal').innerText`);
  assert.ok(compTxt.includes('Allan Myers'), 'Companies screen shows Allan Myers');
  assert.ok(compTxt.includes('No contact'), 'Companies screen shows No contact badge');
  assert.ok(compTxt.includes('old-contractor@allanmyers.example'), 'Companies screen shows external email audit');
  await snap(send, 'companies-dark.png');

  await evaluate(`setAppTheme('light')`);
  await new Promise(r => setTimeout(r, 150));
  await snap(send, 'companies-light.png');
  await evaluate(`srcCloseCompaniesScreen()`);
  await evaluate(`setAppTheme('dark')`);

  // 7. Report Send Log panel on report-view
  await evaluate(`(() => {
    switchView('report');
    const sample = { id: 'samp-am', test_no: '1042', contract: 'T202601', test_category: 'aggregate', supplied_by: 'Allan Myers - Cedar Hill', dist_status: 'approved', dist_approved_by: 'Aaron Admin' };
    slCurrentSample = currentSample = sample;
    document.getElementById('lb44Output').innerHTML = '<div style="padding:24px;background:#fff;color:#000;max-width:800px;margin:0 auto;border-radius:8px;"><h3>Report — Test 1042 (T202601)</h3><p>Material: GABC · Source: Allan Myers - Cedar Hill · Result: CONFORMS</p></div>';
    refreshReportEmailBtn(sample);
    const wrap = document.getElementById('rpt-send-log-wrap');
    if (wrap) wrap.open = true;
  })()`);
  await new Promise(r => setTimeout(r, 350));
  const logTxt = await evaluate(`document.getElementById('rpt-send-log-wrap').innerText`);
  assert.ok(logTxt.includes('Internal (Lab + PM)') && logTxt.includes('Source · Allan Myers'), 'Report send log shows both internal and source sends');
  await snap(send, 'log-dark.png');

  await evaluate(`setAppTheme('light')`);
  await new Promise(r => setTimeout(r, 150));
  await snap(send, 'log-light.png');

  console.log('ok sos-per-source-smoke: preview, cancel, confirm, unmapped, no-contact, companies screen, and send log passed');
}, { preScript: PRE });

if (res && res.skipped) {
  console.log('SKIPPED sos-per-source-smoke:', res.skipped);
}
