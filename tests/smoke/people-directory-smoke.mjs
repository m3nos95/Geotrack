#!/usr/bin/env node
// People directory smoke (headless Chrome, hermetic, mocked admin session + fake data):
//  1. An admin opens Settings > People and sees the directory with fake people, search + role filter work.
//  2. Tapping a person opens the profile sheet (supplier company block for suppliers).
//  3. A non-admin (and a supplier) never gets the section.
// PEOPLE_SHOT_DIR=dir writes phone (412) and desktop (1280) shots. PEOPLE_SHOT_MODE=before skips directory assertions.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const shotDir = process.env.PEOPLE_SHOT_DIR || '';
const before = process.env.PEOPLE_SHOT_MODE === 'before';

const NOW = Date.now();
const ago = d => new Date(NOW - d * 86400000).toISOString();
const PEOPLE = [
  { auth_user_id: 'f0000000-0000-0000-0000-000000000001', app_user_id: 'u_admin', display_name: 'Alex Admin (fake)', role: 'admin', active: true, can_approve_reports: true, email: 'alex.admin@example.test', recovery_email: 'alex.home@example.test', email_confirmed: true, created_at: ago(300), last_sign_in_at: ago(0) },
  { auth_user_id: 'f0000000-0000-0000-0000-000000000002', app_user_id: 'u_lab', display_name: 'Lee Lab (fake)', role: 'lab', active: true, can_approve_reports: false, email: 'lee.lab@example.test', created_at: ago(200), last_sign_in_at: ago(2) },
  { auth_user_id: 'f0000000-0000-0000-0000-000000000003', app_user_id: 'sup_demo', display_name: 'Acme Dispatch (fake)', role: 'supplier', active: true, can_approve_reports: false, email: 'dispatch@acme-fake.example.test', created_at: ago(90), last_sign_in_at: ago(9), supplier_plant_key: 'sup_demo', supplier_company_id: 'acme_demo', supplier_company_name: 'Acme Ready Mix (fake)', supplier_contact_name: 'Pia Plant', supplier_contact_email: 'plant@acme-fake.example.test', supplier_phone: '302-555-0100', supplier_address: '100 Fake Plant Rd, Nowhere, DE' },
  { auth_user_id: 'f0000000-0000-0000-0000-000000000004', app_user_id: 'u_pm', display_name: 'Pat Manager (fake)', role: 'pm', active: true, can_approve_reports: false, email: 'pat.pm@example.test', created_at: ago(60), last_sign_in_at: null, pm_project_count: 4 },
  { auth_user_id: 'f0000000-0000-0000-0000-000000000005', app_user_id: 'u_ccrl', display_name: 'Casey Assessor (fake)', role: 'ccrl', active: false, can_approve_reports: false, email: 'casey.assessor@example.test', created_at: ago(40), last_sign_in_at: ago(120), r18_title: 'Assessor', r18_section: 'Concrete' }
];

async function setupAdmin(people, role) {
  const q = (t) => { const b = {
    select() { return b; }, order() { return b; }, limit() { return b; }, gt() { return b; }, eq() { return b; }, in() { return b; }, range() { return b; },
    is() { return b; }, upsert() { return b; }, insert() { return b; }, update() { return b; }, delete() { return b; },
    then(res, rej) { return Promise.resolve({ data: [], error: null }).then(res, rej); } }; return b; };
  db = { from: q,
    rpc: async (name, args) => {
      if (name === 'st_admin_people') return { data: people, error: null };
      if (name === 'st_admin_set_recovery_email') {
        const id = args && args.p_auth_user_id;
        const email = (args && args.p_email) || '';
        const row = people.find(p => p.auth_user_id === id);
        if (row) { row.recovery_email = email; row.email_confirmed = !!email; if (email) row.email = email; }
        return { data: [{ auth_user_id: id, email: email || (row && row.email) || '', recovery_email: email || null, email_confirmed: !!email }], error: null };
      }
      return { data: [], error: null };
    },
    channel() { return { on() { return this; }, subscribe() { return this; } }; }, removeChannel() {},
    auth: {
      getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: null } }),
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
      resetPasswordForEmail: async (email) => { window._pdResetSentTo = email; return { data: {}, error: null }; }
    } };
  _stUsersCache = [{ id: 'u_admin', name: 'Alex Admin (fake)', role: 'admin', initials: 'AA', color: '#e09848' }, { id: 'u_lab', name: 'Lee Lab (fake)', role: 'lab', initials: 'LL', color: '#34d399' }, { id: 'u_pm', name: 'Pat Manager (fake)', role: 'pm', initials: 'PM', color: '#4a90e2' }];
  currentUser = { id: 'u_admin', name: 'Alex Admin (fake)', role };
  if (typeof applyRoleUI === 'function') applyRoleUI(role);
  document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
  showSetup();
  await new Promise(r => setTimeout(r, 300));
  const pdr = document.getElementById('peopleDirectoryRoot');
  if (pdr) pdr.removeAttribute('data-pd-ready');
  const pdo = document.getElementById('pdOverlay');
  if (pdo) pdo.remove();
  openSettingsGroup('people');
  if (typeof renderPeopleDirectory === 'function') await renderPeopleDirectory(true);
  await new Promise(r => setTimeout(r, 200));
  document.querySelectorAll('.toast').forEach(e => e.style.display = 'none');
  return true;
}
const call = (people, role) => '(' + setupAdmin.toString() + ')(' + JSON.stringify(people) + ',' + JSON.stringify(role) + ')';

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  const shoot = async (w, h, mobile, name) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
    await evaluate(call(PEOPLE, 'admin'));
    if (!before) {
      const s = JSON.parse(await evaluate('JSON.stringify({ rows: document.querySelectorAll("#pdList .pd-row").length, visible: !!document.getElementById("peopleDirectorySection").offsetParent, count: document.getElementById("pdCount").textContent, mail: !!document.querySelector("a.pd-mail[href^=\\"mailto:\\"]"), copies: document.querySelectorAll("[data-pd-copy]").length, minFont: Math.min(...[...document.querySelectorAll("#peopleDirectoryRoot *")].filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => parseFloat(getComputedStyle(e).fontSize))) })'));
      assert.strictEqual(s.rows, 5, 'five fake people listed at ' + w);
      assert.ok(s.visible && s.mail && s.copies >= 5, 'directory visible with mail and copy links');
      assert.ok(s.minFont >= 12, 'text is at least 12px, got ' + s.minFont);
      // search + filter
      await evaluate('(() => { const i = document.getElementById("pdSearch"); i.value = "acme"; i.dispatchEvent(new Event("input")); })()');
      assert.strictEqual(await evaluate('document.querySelectorAll("#pdList .pd-row").length'), 1, 'search narrows to the supplier');
      await evaluate('(() => { const i = document.getElementById("pdSearch"); i.value = ""; i.dispatchEvent(new Event("input")); const s = document.getElementById("pdRole"); s.value = "pm"; s.dispatchEvent(new Event("change")); })()');
      assert.strictEqual(await evaluate('document.querySelectorAll("#pdList .pd-row").length'), 1, 'role filter narrows to the PM');
      await evaluate('(() => { const s = document.getElementById("pdRole"); s.value = "all"; s.dispatchEvent(new Event("change")); })()');
      // profile sheet
      await evaluate('document.querySelector("[data-pd-open=\\"f0000000-0000-0000-0000-000000000003\\"]").click()');
      const sheet = await evaluate('document.getElementById("pdOverlay") ? document.getElementById("pdOverlay").innerText : ""');
      assert.ok(/Supplier company/i.test(sheet) && sheet.includes('Acme Ready Mix (fake)') && sheet.includes('plant@acme-fake.example.test'), 'supplier sheet shows company info');
      assert.ok(/Recovery email/i.test(sheet) && /No recovery/.test(sheet) && /Send reset link/.test(sheet), 'supplier with no recovery shows the admin setter');
      await evaluate('document.getElementById("pdOverlay").remove()');
      await evaluate('document.querySelector("[data-pd-open=\\"f0000000-0000-0000-0000-000000000002\\"]").click()');
      const labSheet = await evaluate('document.getElementById("pdOverlay") ? document.getElementById("pdOverlay").innerText : ""');
      assert.ok(/Not set/.test(labSheet) && /locked out/i.test(labSheet), 'missing recovery explains lockout');
      await evaluate('(() => { const i = document.getElementById("pdRecoveryEmail"); i.value = "lee.home@example.test"; document.querySelector("[data-pd-save-recovery]").click(); })()');
      await new Promise(r => setTimeout(r, 400));
      const saved = await evaluate('document.getElementById("pdOverlay") ? document.getElementById("pdOverlay").innerText : ""');
      assert.ok(/Recovery set/.test(saved) && saved.includes('lee.home@example.test'), 'admin save shows the recovery email');
      await evaluate('document.getElementById("pdOverlay").remove()');
      await evaluate('document.querySelector("[data-pd-open=\\"f0000000-0000-0000-0000-000000000003\\"]").click()');
      await evaluate('(() => { window._pdResetSentTo = ""; const i = document.getElementById("pdRecoveryEmail"); i.value = "aaron.recovery@example.test"; document.querySelector("[data-pd-send-reset]").click(); })()');
      await new Promise(r => setTimeout(r, 400));
      const sent = await evaluate('window._pdResetSentTo || ""');
      assert.strictEqual(sent, 'aaron.recovery@example.test', 'send reset emails typed recovery, not leftover login');
      const afterSend = await evaluate('document.getElementById("pdOverlay") ? document.getElementById("pdOverlay").innerText : ""');
      assert.ok(/aaron.recovery@example.test/.test(afterSend) && /Recovery set/.test(afterSend) && !/dispatch@acme-fake/.test(afterSend.split('Reset link')[1] || afterSend), 'toast/status names the recovery inbox');
      if (shotDir) {
        fs.mkdirSync(shotDir, { recursive: true });
        const shotSheet = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(shotDir, 'after-profile-sheet-' + (mobile ? 'phone-412' : 'desktop-1280') + '.png'), Buffer.from(shotSheet.data, 'base64'));
      }
      await evaluate('document.getElementById("pdOverlay").remove()');
    }
    if (shotDir) {
      const panelH = Number(await evaluate('(() => { const p = document.getElementById("settingsGroup-people"); const o = document.getElementById("settingsGroupOverlay"); return Math.min(3000, Math.max(' + h + ', p ? p.scrollHeight + 160 : ' + h + ')); })()'));
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: panelH, deviceScaleFactor: 1, mobile });
      await new Promise(r => setTimeout(r, 300));
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.mkdirSync(shotDir, { recursive: true });
      fs.writeFileSync(path.join(shotDir, (before ? 'before' : 'after') + '-users-' + (mobile ? 'phone-412' : 'desktop-1280') + '.png'), Buffer.from(shot.data, 'base64'));
    }
  };
  await shoot(1280, 900, false);
  await shoot(412, 900, true);
  if (!before) {
    for (const role of ['supplier', 'lab', 'section_admin']) {
      await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
      await evaluate(call(PEOPLE, role));
      const hidden = await evaluate('(() => { const s = document.getElementById("peopleDirectorySection"); return !s || getComputedStyle(s).display === "none" || !s.offsetParent; })()');
      assert.ok(hidden, role + ' must not see the people directory');
      assert.strictEqual(await evaluate('document.querySelectorAll("#pdList .pd-row").length'), 0, role + ' has no rows');
    }
    const many = [];
    for (let i = 0; i < 120; i++) {
      many.push({
        auth_user_id: 'f0000000-0000-0000-0000-' + String(i).padStart(12, '0'),
        app_user_id: 'u_' + i, display_name: 'Person ' + i + ' (fake)',
        role: i % 3 === 0 ? 'lab' : 'field', active: true,
        email: 'p' + i + '@example.test', created_at: ago(1), last_sign_in_at: ago(1)
      });
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await evaluate(call(many, 'admin'));
    await evaluate('localStorage.setItem("labtrak_setup_collapse", JSON.stringify({ supplierInviteSection:true, userMgmtSection:true, manageTeamsSection:true, teamAssignSection:true, peopleDirectorySection:true }))');
    await evaluate(call(many, 'admin'));
    const paged = JSON.parse(await evaluate('JSON.stringify({ rows: document.querySelectorAll("#pdList .pd-row").length, more: !!document.querySelector("[data-pd-more]"), page: (window.LabTrakPeopleDirectory && LabTrakPeopleDirectory.PAGE_SIZE) || 0, inviteOpen: !!(document.getElementById("supplierInviteSection") && document.getElementById("supplierInviteSection").classList.contains("is-open") && document.getElementById("supplierInviteSection").style.display !== "none"), usersOpen: !!(document.getElementById("userMgmtSection") && document.getElementById("userMgmtSection").classList.contains("is-open")), assignOpen: !!(document.getElementById("teamAssignSection") && document.getElementById("teamAssignSection").classList.contains("is-open")), umRows: document.querySelectorAll("#umUserList .um-user-row").length, assignHtml: (document.getElementById("teamAssignList") && document.getElementById("teamAssignList").innerHTML.length) || 0, ticketTpl: !!(document.getElementById("siTicketSql") && document.getElementById("siTicketSql").tagName === "TEMPLATE"), cols: (window.LabTrakPeopleDirectory && LabTrakPeopleDirectory.PEOPLE_COLS) || "" })'));
    assert.ok(paged.page >= 1 && paged.rows === paged.page, 'directory paints one page, not 120 rows');
    assert.ok(paged.more, 'Show more is offered instead of painting everyone');
    assert.ok(!paged.inviteOpen && !paged.usersOpen && !paged.assignOpen, 'leftover is-open cannot layout invite SQL or user tiles');
    assert.strictEqual(paged.umRows, 0, 'user tiles are not painted until User management is opened');
    assert.strictEqual(paged.assignHtml, 0, 'approver×tech grid is not painted until that section is opened');
    assert.ok(paged.ticketTpl && paged.cols.indexOf('logo_data') < 0, 'SQL dumps are inert; RPC columns omit logos');
    await evaluate('document.querySelector("[data-pd-more]").click()');
    const afterMore = Number(await evaluate('document.querySelectorAll("#pdList .pd-row").length'));
    assert.ok(afterMore > paged.rows && afterMore <= paged.page * 2, 'Show more adds one page');
  }
  return 'ok';
});
if (run && run.skipped) { console.log('SKIP people-directory-smoke (no Chrome)'); process.exit(0); }
console.log('ok   people-directory-smoke');
