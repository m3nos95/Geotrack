#!/usr/bin/env node
// E-Ticketing module: its own Home tile + rail item + etickets-view, Concrete without Loads,
// switchConcreteTab('loads') / ticket scans / ?ticket= links land on E-Ticketing, cast cylinders
// returns to Concrete Intake, suppliers keep their portal, role visibility.
// ETICKET_MODULE_SHOT_DIR=dir (or FOC_SHOT_DIR) writes desktop + phone screenshots.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const shotDir = process.env.ETICKET_MODULE_SHOT_DIR || (process.env.FOC_SHOT_DIR ? path.join(process.env.FOC_SHOT_DIR, 'eticket-module') : '');

const MOCK = {
  supplier_profiles: [{ plant_key: 'sup_a1', company_id: 'acme', company_name: 'ACME Ready Mix' }],
  st_user_profiles: [{ app_user_id: 'sup_a1', role: 'supplier', active: true, supplier_plant_key: 'sup_a1', supplier_company_name: 'ACME Ready Mix' }],
  mix_designs: [],
  concrete_sets: [],
  concrete_tickets: [
    { id: 't-1', status: 'issued', ticket_no: '88213', truck_no: '17', contract: 'T201904', ticket_date: '2026-12-15', quantity_cy: 8,
      material_kind: 'concrete', supplier_name: 'ACME Ready Mix', plant: 'Dover', paper_fallback: false, qr_token: 'tok-etk-1', mix_name_raw: '4500 Class A' }
  ]
};

function setup(user, M) {
  const q = (t) => { let one = false; const b = {
    select() { return b; }, order() { return b; }, limit() { return b; }, gt() { return b; }, eq() { return b; }, in() { return b; }, range() { return b; },
    is() { return b; }, gte() { return b; }, neq() { return b; }, match() { return b; }, single() { one = true; return b; }, maybeSingle() { one = true; return b; },
    upsert() { return b; }, insert() { return b; }, update() { return b; }, delete() { return b; },
    then(res, rej) { const rows = (M[t] || []).slice(); return Promise.resolve({ data: one ? (rows[0] || null) : rows, error: null, count: rows.length }).then(res, rej); } }; return b; };
  db = { from: q, rpc: () => q('rpc'), channel() { return { on() { return this; }, subscribe() { return this; } }; }, removeChannel() {},
    auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: null } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; } },
    storage: { from() { return { createSignedUrl: async () => ({ data: null }) }; } } };
  if (typeof _labtrakSourceState !== 'undefined') _labtrakSourceState = 'ok';
  currentUser = Object.assign({ id: user.role + '_1', name: 'Staff (fake)' }, user);
  if (typeof applyRoleUI === 'function') applyRoleUI(user.role);
  document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
  document.querySelectorAll('.toast, [class*="source-banner"], [id*="SourceBanner"]').forEach(e => e.style.display = 'none');
  return new Promise(r => setTimeout(() => r(true), 300));
}
const setupCall = (user) => '(' + setup.toString() + ')(' + JSON.stringify(user) + ',' + JSON.stringify(MOCK) + ')';
const shown = (id) => `(function(){const e=document.getElementById(${JSON.stringify(id)});if(!e)return false;return !e.hidden&&e.style.display!=='none';})()`;
const visState = `JSON.stringify({
  tile: ${shown('home-app-etickets')},
  rail: ${shown('ri-etickets')},
  view: (typeof getActiveViewName==='function'?getActiveViewName():currentView)
})`;

const failures = [];
const check = (cond, msg) => { if (!cond) failures.push(msg); };

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  const shoot = async (name, width, height, mobile) => {
    if (!shotDir) return;
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await new Promise(r => setTimeout(r, 300));
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(shotDir, { recursive: true });
    fs.writeFileSync(path.join(shotDir, name), Buffer.from(shot.data, 'base64'));
  };
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  // Role visibility: staff who could use Loads get the tile + rail; others never do.
  const roles = [
    [{ role: 'admin' }, true], [{ role: 'section_admin' }, true], [{ role: 'field' }, true], [{ role: 'lab' }, true], [{ role: 'concrete' }, true],
    [{ role: 'section_admin', restricted_hubs: ['conchub'] }, true], [{ role: 'section_admin', restricted_hubs: ['labhub', 'soillab'] }, false],
    [{ role: 'pm' }, false], [{ role: 'ccrl' }, false], [{ role: 'core' }, false], [{ role: 'supplier', supplier_plant_key: 'sup_a1' }, false]
  ];
  const seen = {};
  for (const [user, expect] of roles) {
    await evaluate(setupCall(user));
    await evaluate("switchView('home'); true");
    const st = JSON.parse(await evaluate(visState));
    const key = user.role + (user.restricted_hubs ? '[' + user.restricted_hubs.join(',') + ']' : '');
    seen[key] = st;
    // section_admin (open home) has no rail tabs of its own; the tile is what counts there.
    check(st.tile === expect, key + ': E-Ticketing home tile ' + (expect ? 'shown' : 'hidden') + ' (got ' + st.tile + ')');
    if (['admin', 'field', 'lab', 'concrete', 'pm', 'ccrl', 'core', 'supplier'].includes(user.role) && !user.restricted_hubs) {
      check(st.rail === expect, key + ': E-Ticketing rail item ' + (expect ? 'shown' : 'hidden') + ' (got ' + st.rail + ')');
    }
    // Redirect guard only exists for single-module roles (switchView); restricted section_admins
    // get the same UI-only hiding as every other module.
    if (!expect && !user.restricted_hubs) {
      await evaluate("switchView('etickets'); true");
      const after = JSON.parse(await evaluate(visState));
      check(after.view !== 'etickets', key + ': switchView(etickets) must not open E-Ticketing (got ' + after.view + ')');
    }
  }

  // Admin home with the new tile.
  await evaluate(setupCall({ role: 'admin' }));
  await evaluate("switchView('home'); true");
  await shoot('after-home-desktop.png', 1366, 900, false);

  // Concrete tab bar: Intake / Mixes / Log / Schedule / Break / Report, no Loads.
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate("switchView('concrete'); switchConcreteTab('intake'); true");
  const tabs = JSON.parse(await evaluate(`JSON.stringify(Array.from(document.querySelectorAll('#concrete-view .lab-mode-tab')).filter(b=>b.style.display!=='none').map(b=>b.textContent.trim()))`));
  check(!tabs.includes('Loads'), 'Concrete tab bar has no Loads tab: ' + tabs.join(','));
  ['Intake', 'Mixes', 'Log', 'Breaks', 'Report'].forEach(t => check(tabs.includes(t), 'Concrete keeps ' + t + ': ' + tabs.join(',')));
  check(!(await evaluate("!!document.querySelector('#concrete-view #ltLoadsRoot')")), 'loads root is no longer inside concrete-view');
  await shoot('after-concrete-desktop.png', 1366, 900, false);

  // Old entry point: switchConcreteTab('loads') lands on E-Ticketing.
  await evaluate("switchConcreteTab('loads'); true");
  await new Promise(r => setTimeout(r, 400));
  const legacy = JSON.parse(await evaluate(`JSON.stringify({ view: getActiveViewName(), scan: !!document.querySelector('#etickets-view #ltScanBtn'),
    title: (document.querySelector('#ltLoadsRoot .mix-phone-title')||{}).textContent||'', active: (document.getElementById('etickets-view')||{}).classList.contains('active'),
    rail: (document.getElementById('ri-etickets')||{}).classList.contains('active'), concTab: activeConcSubTab })`));
  check(legacy.view === 'etickets' && legacy.active, "switchConcreteTab('loads') opens etickets-view (got " + legacy.view + ')');
  check(legacy.scan, 'E-Ticketing view renders the Scan ticket QR button');
  check(legacy.title === 'E-Ticketing', 'E-Ticketing title: ' + legacy.title);
  check(legacy.rail, 'rail highlights E-Ticketing');
  check(legacy.concTab !== 'loads', 'Concrete sub-tab never becomes loads');
  await shoot('after-etickets-desktop.png', 1366, 900, false);

  // Back from E-Ticketing returns to Concrete (history kept).
  await evaluate("switchView('concrete'); true");
  const backTab = await evaluate('activeConcSubTab');
  check(backTab === 'intake', 'Concrete reopens on Intake, not loads (got ' + backTab + ')');

  // Scan / ?ticket= link (same openFromScan path as bootTicketParam) → E-Ticketing + ticket detail.
  await evaluate("switchView('home'); true");
  await evaluate("window.ltHandleScanText('https://lab.example/deldot-sampletrack.html?ticket=tok-etk-1')");
  await new Promise(r => setTimeout(r, 800));
  const scan = JSON.parse(await evaluate(`JSON.stringify({ view: getActiveViewName(), detail: (document.getElementById('ltLoadDetail')||{}).textContent||'', cast: !!document.getElementById('ltCast') })`));
  check(scan.view === 'etickets', '?ticket= scan opens E-Ticketing (got ' + scan.view + ')');
  check(/88213/.test(scan.detail), 'ticket 88213 detail is open');
  check(scan.cast, 'concrete load offers Cast cylinders');
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 900, deviceScaleFactor: 2, mobile: true });
  await evaluate("(document.getElementById('ltLoadDetail')||document.body).scrollIntoView({block:'start'}); true");
  await shoot('after-etickets-ticket-phone.png', 412, 900, true);

  // Cast cylinders from the load → Concrete Intake prefilled.
  await evaluate("document.getElementById('ltCast') && document.getElementById('ltCast').click(); true");
  await new Promise(r => setTimeout(r, 400));
  const cast = JSON.parse(await evaluate(`JSON.stringify({ view: getActiveViewName(), tab: activeConcSubTab, ticket: (document.getElementById('ci_ticket_no')||{}).value||'',
    truck: (document.getElementById('ci_truck_no')||{}).value||'', pending: !!(window.LabTrakTickets && LabTrakTickets.pendingTicketId && LabTrakTickets.pendingTicketId()) })`));
  check(cast.view === 'concrete' && cast.tab === 'intake', 'Cast cylinders opens Concrete Intake (got ' + cast.view + '/' + cast.tab + ')');
  check(cast.ticket === '88213' && cast.truck === '17', 'Intake prefilled from the load (ticket ' + cast.ticket + ', truck ' + cast.truck + ')');

  // Phone: E-Ticketing + Concrete tab bar + home.
  await evaluate("switchView('etickets'); true");
  await new Promise(r => setTimeout(r, 400));
  await shoot('after-etickets-phone.png', 412, 900, true);
  await evaluate("switchView('concrete'); switchConcreteTab('intake'); true");
  await shoot('after-concrete-phone.png', 412, 900, true);
  await evaluate("switchView('home'); true");
  await shoot('after-home-phone.png', 412, 900, true);
  const mob = JSON.parse(await evaluate(`JSON.stringify(Array.from(document.querySelectorAll('#mobileNavItems [data-view], #mobileMoreGrid button')).map(b=>b.dataset.view||b.textContent.trim()))`));
  check(mob.includes('etickets') || mob.includes('E-Tickets'), 'phone nav offers E-Tickets: ' + mob.join(','));

  // Guided Mode loads step points at E-Ticketing.
  const guide = await evaluate("JSON.stringify({ dock: !!document.getElementById('concreteGuideDock'), flow: !!(window.LabTrakGuide && LabTrakGuide.getFlow('concrete')), marker: !!document.querySelector('[data-guide=loads-scan]') })");
  const g = JSON.parse(guide);
  check(!g.dock && g.flow && g.marker, 'old Concrete dock removed, Concrete flow on shared engine, loads-scan marker kept (got ' + guide + ')');

  // Supplier: portal + Tickets tab inside Concrete, unchanged; loads/etickets redirect to the portal.
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate(setupCall({ role: 'supplier', supplier_plant_key: 'sup_a1' }));
  await evaluate("switchView('concrete'); true");
  await evaluate("switchConcreteTab('loads'); true");
  const sup = JSON.parse(await evaluate(`JSON.stringify({ view: getActiveViewName(), tab: activeConcSubTab, tickets: ${shown('ctab-tickets')}, portal: ${shown('ctab-portal')}, approved: ${shown('ctab-approved')} })`));
  check(sup.view === 'concrete' && sup.tab === 'portal', 'supplier loads request stays on the portal (got ' + sup.view + '/' + sup.tab + ')');
  check(sup.tickets && sup.portal && sup.approved, 'supplier keeps Home / Tickets / Approved tabs');
  await evaluate("switchConcreteTab('tickets'); true");
  check((await evaluate('activeConcSubTab')) === 'tickets', 'supplier Tickets tab still opens');
  return seen;
});

if (run.skipped) { console.log('SKIP eticket-module-smoke: ' + run.skipped); process.exit(0); }
const errs = (run.errors || []).filter(e => !/InjectContentScripts|Failed to load resource|net::ERR_INTERNET_DISCONNECTED|ERR_FAILED/.test(e));
errs.forEach(e => failures.push('page error: ' + e));
if (failures.length) { console.log('FAIL eticket-module-smoke'); failures.forEach(f => console.log('  ' + f)); process.exit(1); }
console.log('PASS eticket-module-smoke: roles=' + Object.keys(run.value).length + (shotDir ? ' shots=' + shotDir : ''));
