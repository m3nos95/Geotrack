#!/usr/bin/env node
// LabTrak theme smoke: every LabTrak screen renders themed, key text meets WCAG AA,
// Source (#appsources-view + src-* modals) is identical with css/lt-theme.css on and off,
// ConTrak / GeoTrak / Source of Supply pages never load the sheet, report sheets are
// untouched, and print is black on white. SKIPs with exit 0 when Chrome is missing.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const settleMs = Number(process.env.SMOKE_SETTLE_MS || 4000);

const CONTRAST_JS = `
  const parse = c => { const m = (c || '').match(/rgba?\\(([^)]+)\\)/); if (!m) return null;
    const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); })
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const blend = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const bgOf = el => { const layers = [];
    for (let n = el; n; n = n.parentElement) { const cs = getComputedStyle(n);
      let c = parse(cs.backgroundColor);
      if ((!c || c.a === 0) && /gradient/.test(cs.backgroundImage)) c = parse(cs.backgroundImage.replace(/^[^(]*\\(/, '').replace(/^[^,]*deg,\\s*/, ''));
      if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } }
    return layers.reverse().reduce((acc, c) => blend(c, acc), { r: 4, g: 20, b: 40, a: 1 }); };
  const ratio = el => { const fg = parse(getComputedStyle(el).color); const bg = bgOf(el);
    const a = lum(blend(fg, bg)) + 0.05, b = lum(bg) + 0.05; return Math.max(a, b) / Math.min(a, b); };
`;

// view name for switchView -> container id; each gets contrast checks on its key elements
const VIEWS = [
  ['home', 'home-view'], ['dashboard', 'dashboard-view'], ['lab', 'lab-view'], ['soillab', 'soillab-view'],
  ['concrete', 'concrete-view'], ['r18', 'r18-view'], ['labarrival', 'labarrival-view'], ['projects', 'projects-view'],
  ['calendar', 'calendar-view'], ['fieldhub', 'fieldhub-view'], ['labhub', 'labhub-view'], ['conchub', 'conchub-view'],
  ['hotmix', 'hotmix-view'], ['scan', 'scan-view'], ['maptrak', 'maptrak-view'],
];
const KEYS = ['.btn-primary', '.btn-ghost', '.btn', '.card-title', 'label', 'input[type="text"]', 'select', '.lab-mode-tab.active', '.lab-mode-tab:not(.active)',
  '.home-app-name', '.home-app-sub', 'table th', 'h1, h2, h3', 'p', '.text-xs, .text-sm', '.hub-empty, .mix-empty',
  '.lt-title', '.lt-kicker', '.hub-action-btn', '.hub-greet', '.concrete-guide-toggle', '.sl-queue-title', '.sl-filter-btn.active', '.stat-card .s-lbl', '.setup-collapse-title'];
const SOURCE = ['#appsources-view', '#appsources-view .btn-primary', '#appsources-view .btn', '#appsources-view input', '#appsources-view select',
  '#appsources-view .card', '#appsources-view div', '#src-cell-modal', '#src-add-stockpile-modal', '#src-mat-modal'];
const STYLE_OF = `const sig = q => { const e = document.querySelector(q); if (!e) return q + ':none'; const c = getComputedStyle(e);
  return q + ':' + [c.backgroundColor, c.backgroundImage, c.color, c.fontFamily, c.fontSize, c.borderRadius, c.borderTopColor, c.getPropertyValue('--accent2'), c.getPropertyValue('--panel')].join('|'); };`;

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
  // signed-out page: hide the sign-in overlay and show the app shell so layout-dependent checks run
  await evaluate(`document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none'); document.getElementById('app').style.display = ''; if (getComputedStyle(document.getElementById('app')).display === 'none') document.getElementById('app').style.display = 'block'`);
  // 1. Source stays exactly as it was (sheet off vs on), while the Source view is active
  // (switchView('appsources') needs the database, so the view is made active directly)
  const source = await evaluate(`(() => { ${STYLE_OF} document.querySelectorAll('#view-container > .view').forEach(v => v.classList.toggle('active', v.id === 'appsources-view'));
    const s = document.getElementById('ltThemeCss').sheet;
    s.disabled = true; const shellOff = ['#topbar', '#navRail', '#mobileNav'].map(sig); const off = ${JSON.stringify(SOURCE)}.map(sig);
    s.disabled = false; const shellOn = ['#topbar', '#navRail', '#mobileNav'].map(sig); const on = ${JSON.stringify(SOURCE)}.map(sig);
    document.getElementById('appsources-view').classList.remove('active'); switchView('home');
    return { off, on, shellOff, shellOn }; })()`);
  // 2. every LabTrak view: themed, AA contrast, no tiny type
  const views = await evaluate(`(() => { ${CONTRAST_JS} const out = {};
    for (const [name, id] of ${JSON.stringify(VIEWS)}) { try { switchView(name); } catch (e) {}
      const v = document.getElementById(id); const r = { themed: v.classList.contains('lt-theme'), bg: getComputedStyle(v).backgroundColor, ratios: {}, minFont: 99 };
      for (const q of ${JSON.stringify(KEYS)}) { const e = [...v.querySelectorAll(q)].find(x => x.offsetParent !== null && (x.textContent || x.value || x.placeholder || '').trim());
        if (e) r.ratios[q] = Number(ratio(e).toFixed(2)); }
      [...v.querySelectorAll('label,.card-title,.lab-mode-tab,.btn,.home-app-sub')].filter(e => e.offsetParent !== null && e.textContent.trim())
        .forEach(e => { const f = parseFloat(getComputedStyle(e).fontSize); if (f < r.minFont) { r.minFont = f; r.minEl = e.tagName + '.' + e.className + ' ' + e.textContent.trim().slice(0, 24); } });
      const tb = document.querySelector('#topbar'); r.topbarBg = getComputedStyle(tb).backgroundColor;
      out[name] = r; }
    return out; })()`);
  // 3. modals / overlays
  const modals = await evaluate(`(() => { ${CONTRAST_JS} switchView('dashboard'); const out = {};
    const ed = document.getElementById('editOverlay'); ed.classList.add('open');
    const t = [...ed.querySelectorAll('label, .btn-primary, input')].find(e => e.offsetParent !== null); out.editOverlay = t ? Number(ratio(t).toFixed(2)) : null;
    ed.classList.remove('open');
    const so = document.getElementById('setupOverlay'); so.style.display = 'flex';
    const st = [...so.querySelectorAll('.setup-sub, button, .settings-group-list *')].find(e => e.offsetParent !== null && e.textContent.trim()); out.settings = st ? Number(ratio(st).toFixed(2)) : null;
    so.style.display = 'none';
    switchView('report'); [...document.querySelectorAll('#rpt-toolbar > button')].filter(b => b.offsetParent !== null)
      .forEach((b, i) => { out['reportToolbar' + i] = Number(ratio(b).toFixed(2)); });
    showToast('Saved', 'success'); const toast = document.getElementById('toast'); out.toast = Number(ratio(toast).toFixed(2));
    return out; })()`);
  // 4. report sheet untouched by the LabTrak sheet
  const report = await evaluate(`(async () => {
    const pick = () => { const el = document.querySelector('#lb44Output .dd-rpt') || document.getElementById('report-view');
      const cell = el.querySelector('td, th') || el; const c = getComputedStyle(el), cc = getComputedStyle(cell);
      return [c.backgroundColor, c.color, cc.backgroundColor, cc.color, cc.borderTopColor, cc.fontFamily].join('|'); };
    try { await renderLB68({ id: 't', test_no: 'T-1', contract: 'C' }, { rows: [{ location: '1+00', density_no: '1', dry_density: '100', pct_comp: '90', comp_req: '95' }], agency: 'DelDOT' }); }
    catch (e) { return { error: String(e && e.message || e) }; }
    const s = document.getElementById('ltThemeCss').sheet; s.disabled = true; const off = pick(); s.disabled = false; const on = pick();
    return { on, off, same: on === off, hasSheet: !!document.querySelector('#lb44Output .dd-rpt') }; })()`);
  // 5. print: black on white
  await evaluate(`switchView('home')`);
  await send('Emulation.setEmulatedMedia', { media: 'print' });
  const print = await evaluate(`(() => { const v = document.getElementById('home-view'); const c = getComputedStyle(v);
    const card = v.querySelector('.home-app, .card'); const cc = card ? getComputedStyle(card) : null;
    return { bg: c.backgroundColor, color: c.color, card: cc ? cc.backgroundColor + '|' + cc.backgroundImage : 'none' }; })()`);
  await send('Emulation.setEmulatedMedia', { media: '' });
  return { source, views, modals, report, print };
}, { settleMs });

if (run.skipped) { console.log('SKIP lt-theme-smoke: ' + run.skipped); process.exit(0); }
const fails = [...run.errors];
const { source, views, modals, report, print } = run.value;
source.off.forEach((o, i) => { if (o !== source.on[i]) fails.push('theme leaked into Source: ' + o.split(':')[0]); });
source.shellOff.forEach((o, i) => { if (o !== source.shellOn[i]) fails.push('shell themed while Source is open: ' + o.split(':')[0]); });
for (const [name, r] of Object.entries(views)) {
  if (!r.themed) fails.push(name + ': no .lt-theme');
  if (r.bg !== 'rgb(4, 20, 40)') fails.push(name + ': background not navy ' + r.bg);
  if (r.topbarBg !== 'rgb(4, 20, 40)') fails.push(name + ': top bar not themed ' + r.topbarBg);
  if (r.minFont < 12) fails.push(name + ': text under 12px (' + r.minFont + ') ' + r.minEl);
  for (const [k, v] of Object.entries(r.ratios)) if (v < 4.5) fails.push(`${name}: contrast ${k} ${v} < 4.5`);
}
const checked = Object.values(views).reduce((n, r) => n + Object.keys(r.ratios).length, 0);
if (checked < 40) fails.push('too few contrast checks ran: ' + checked);
for (const [k, v] of Object.entries(modals)) { if (v == null) fails.push('missing modal element: ' + k); else if (v < 4.5) fails.push(`contrast ${k} ${v} < 4.5`); }
if (!report || report.error) fails.push('renderLB68 failed: ' + (report && report.error));
else if (!report.hasSheet) fails.push('renderLB68 did not write .dd-rpt');
else if (!report.same) fails.push('report sheet changed with the LabTrak theme: ' + report.on + ' vs ' + report.off);
if (print.bg !== 'rgb(255, 255, 255)' || print.color !== 'rgb(0, 0, 0)') fails.push('print not black on white: ' + JSON.stringify(print));
if (!/^rgb\(255, 255, 255\)\|none$/.test(print.card)) fails.push('print card not white: ' + print.card);

// 6. ConTrak, GeoTrak and Source of Supply never load the LabTrak sheet
for (const page of ['psa/index.html', 'geotrak/index.html', 'deldot-sos.html']) {
  const r = await withLabtrakPage(root, async ({ evaluate }) => evaluate(`[...document.styleSheets].map(s => s.href || '').filter(h => /lt-theme|fc-theme/.test(h)).length
    + document.querySelectorAll('.lt-theme').length`), { page, settleMs: 1500 });
  if (!r.skipped && r.value !== 0) fails.push(page + ' loads the LabTrak theme');
}
console.log('lt-theme-smoke: views=' + Object.keys(views).length + ' contrastChecks=' + checked + ' min=' +
  Math.min(...Object.values(views).flatMap(r => Object.values(r.ratios)), ...Object.values(modals)).toFixed(2) + ' print=' + print.bg + '/' + print.color);
if (fails.length) { console.error('FAIL lt-theme-smoke\n  ' + fails.join('\n  ')); process.exit(1); }
console.log('PASS lt-theme-smoke');
