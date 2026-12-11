#!/usr/bin/env node
// Field Control theme smoke: Field Control renders themed, key text meets WCAG AA,
// nothing outside Field Control changes, and print is black on white.
// SKIPs with exit 0 when Chrome is missing (same as labtrak-smoke).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));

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

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
  const outsideBefore = await evaluate(`(() => { const s = document.getElementById('fcThemeCss'); if (s && s.sheet) s.sheet.disabled = true;
    const pick = ['#lab-view .card', '#lab-view .lab-mode-tab', '#home-view', '#concrete-view .btn-primary', '#editOverlay .edit-panel'];
    const out = pick.map(q => { const e = document.querySelector(q); if (!e) return q + ':none'; const c = getComputedStyle(e); return q + ':' + c.backgroundColor + c.backgroundImage + c.color + c.fontFamily + c.borderRadius; });
    if (s && s.sheet) s.sheet.disabled = false; return out; })()`);
  const screen = await evaluate(`(async () => { ${CONTRAST_JS}
    document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
    switchView('fieldcontrol'); fcSetModuleMode('event');
    const view = document.getElementById('fieldcontrol-view');
    const keys = {
      activeTab: '#fcModuleModeTabs .lab-mode-tab.active', tab: '#fcModuleModeTabs .lab-mode-tab:not(.active)',
      cardTitle: '#fc_start_state .card-title', label: '#fc_start_state label', input: '#fc_s_contract',
      startTitle: '#fc_density_start .fc-start-big-title', startSub: '#fc_labonly_start .fc-start-big-sub', crumb: '.fc-head .fc-brand',
    };
    const res = {};
    for (const [k, q] of Object.entries(keys)) { const e = document.querySelector(q); res[k] = e ? Number(ratio(e).toFixed(2)) : null; }
    fcSetModuleMode('proctors'); fcProctorsTab('library');
    const np = document.querySelector('#fc_proctor_state .btn-primary'); res.primaryBtn = np ? Number(ratio(np).toFixed(2)) : null;
    const pt = document.querySelector('#fcProctorsSubTabs .lab-mode-tab.active'); res.subTab = pt ? Number(ratio(pt).toFixed(2)) : null;
    const nuc = document.getElementById('nuclearOverlay'); nuc.classList.add('open');
    const nl = nuc.querySelector('.mf label'); res.nucLabel = nl ? Number(ratio(nl).toFixed(2)) : null;
    const w = document.getElementById('nuc_W'); res.nucCalc = w ? Number(ratio(w).toFixed(2)) : null;
    const wd = document.getElementById('nuc_wd1'); res.nucEntered = wd ? Number(ratio(wd).toFixed(2)) : null;
    const nucTiny = [...nuc.querySelectorAll('[style]')].filter(e => {
      const m = (e.getAttribute('style') || '').match(/font-size:\\s*(\\d+(?:\\.\\d+)?)px/);
      return m && parseFloat(m[1]) < 12;
    }).length;
    nuc.classList.remove('open'); fcSetModuleMode('event');
    if (typeof fcShowLabonlyState === 'function') fcShowLabonlyState(true);
    const purpose = document.querySelector('#fc_labonly_purpose_row .fc-labonly-chip');
    res.purpose = purpose ? Number(ratio(purpose).toFixed(2)) : null;
    fcSetModuleMode('proctors'); fcProctorsTab('library');
    const st = document.getElementById('pr_status_lbl');
    res.status = st ? Number(ratio(st).toFixed(2)) : null;
    const cs = getComputedStyle(view);
    return { ratios: res, nucTiny, themed: view.classList.contains('fc-theme'), visible: cs.display !== 'none',
      bg: cs.backgroundColor, accent: cs.getPropertyValue('--accent2').trim(), minFont: Math.min(...[...view.querySelectorAll('label,.card-title,.lab-mode-tab,.btn')].map(e => parseFloat(getComputedStyle(e).fontSize))) };
  })()`);
  const outsideAfter = await evaluate(`(() => { const pick = ['#lab-view .card', '#lab-view .lab-mode-tab', '#home-view', '#concrete-view .btn-primary', '#editOverlay .edit-panel'];
    return pick.map(q => { const e = document.querySelector(q); if (!e) return q + ':none'; const c = getComputedStyle(e); return q + ':' + c.backgroundColor + c.backgroundImage + c.color + c.fontFamily + c.borderRadius; }); })()`);
  await send('Emulation.setEmulatedMedia', { media: 'print' });
  const print = await evaluate(`(() => { const v = document.getElementById('fieldcontrol-view'); const c = getComputedStyle(v);
    const card = getComputedStyle(v.querySelector('.card')); const n = getComputedStyle(document.getElementById('nuclearOverlay'));
    return { bg: c.backgroundColor, color: c.color, card: card.backgroundColor + '|' + card.backgroundImage, nucText: n.getPropertyValue('--text').trim() }; })()`);
  await send('Emulation.setEmulatedMedia', { media: '' });
  return { screen, print, outsideBefore, outsideAfter };
}, { settleMs: Number(process.env.SMOKE_SETTLE_MS || 4000) });

if (run.skipped) { console.log('SKIP fc-theme-smoke: ' + run.skipped); process.exit(0); }
const { screen, print, outsideBefore, outsideAfter } = run.value;
const fails = [...run.errors];
if (!screen.themed || !screen.visible) fails.push('Field Control not rendered with .fc-theme');
if (screen.bg !== 'rgb(4, 20, 40)') fails.push('Field Control background not navy: ' + screen.bg);
for (const [k, r] of Object.entries(screen.ratios)) {
  if (r == null) fails.push('missing element for contrast check: ' + k);
  else if (r < 4.5) fails.push(`contrast ${k} ${r} < 4.5 (WCAG AA)`);
}
if (screen.minFont < 12) fails.push('text under 12px in Field Control: ' + screen.minFont);
if (screen.nucTiny) fails.push('nuclear overlay inline font-size under 12px: ' + screen.nucTiny);
outsideBefore.forEach((b, i) => { if (b !== outsideAfter[i]) fails.push('theme leaked outside Field Control: ' + b.split(':')[0]); });
if (print.bg !== 'rgb(255, 255, 255)' || print.color !== 'rgb(0, 0, 0)') fails.push('print not black on white: ' + JSON.stringify(print));
if (!/rgb\(255, 255, 255\)\|none/.test(print.card)) fails.push('print card not white: ' + print.card);
console.log('fc-theme-smoke: ' + JSON.stringify(screen.ratios) + ' minFont=' + screen.minFont + ' print=' + print.bg + '/' + print.color);
if (fails.length) { console.error('FAIL fc-theme-smoke\n  ' + fails.join('\n  ')); process.exit(1); }
console.log('PASS fc-theme-smoke');
