#!/usr/bin/env node
// Family of Curves chart v2: picker SVG for State #2 (#77, #45, outside, empty)
// and a Historical spine family. SKIPs with exit 0 when Chrome is missing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const shots = process.env.FOC_SHOT_DIR || '/opt/cursor/artifacts';

const INSPECT = `(() => {
  const svg = document.getElementById('fcCurveChartSvg');
  const html = svg.innerHTML;
  const texts = [...svg.querySelectorAll('text')].map(t => {
    const b = t.getBBox();
    return { role: t.getAttribute('data-role') || '', x: b.x, y: b.y, w: b.width, h: b.height, text: t.textContent };
  });
  const hits = [];
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j];
      if (a.w < 1 || b.w < 1 || a.h < 1 || b.h < 1) continue;
      const shrink = 0.6;
      const ax = a.x + shrink, ay = a.y + shrink, aw = a.w - shrink * 2, ah = a.h - shrink * 2;
      const bx = b.x + shrink, by = b.y + shrink, bw = b.w - shrink * 2, bh = b.h - shrink * 2;
      if (aw > 0 && ah > 0 && bw > 0 && bh > 0 && ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by) {
        hits.push((a.role || 'text') + ': ' + a.text + ' ~ ' + (b.role || 'text') + ': ' + b.text);
      }
    }
  }
  const scale = fcChartScale({ x0: 4, x1: 15, y0: 108, y1: 132 }, { w: 800, h: 600 }, { l: 70, r: 58, t: 16, b: 54 });
  return {
    dots: svg.querySelectorAll('[data-role="dot"]').length,
    peaks: svg.querySelectorAll('[data-role="peak"]').length,
    match: svg.querySelectorAll('[data-role="match"]').length,
    labels: svg.querySelectorAll('[data-role="curve-label"]').length,
    curves: svg.querySelectorAll('[data-role="curve"]').length,
    valid: svg.querySelectorAll('[data-role="valid"]').length,
    miss: svg.querySelectorAll('[data-role="miss"]').length,
    nan: /NaN|Infinity/.test(html),
    hits,
    info: (document.getElementById('fcCurvePointInfo') || {}).textContent || '',
    empty: (document.getElementById('fcCurveEmpty') || {}).style ? document.getElementById('fcCurveEmpty').style.display : '',
    scaleOk: Math.abs(scale.px(4) - 70) < 0.01 && Math.abs(scale.py(132) - 16) < 0.01 && Math.abs(scale.ix(70) - 4) < 0.01,
  };
})()`;

function fail(msg) { console.error('FAIL foc-chart-smoke\n  ' + msg); process.exitCode = 1; }

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
  await evaluate(`document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');`);
  const shoot = async (name) => {
    await evaluate(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(shots, { recursive: true });
    const file = path.join(shots, name);
    const buf = Buffer.from(shot.data, 'base64');
    for (let i = 0; i < 6; i++) {
      try { fs.writeFileSync(file, buf); break; }
      catch (e) {
        if (e.code !== 'EAGAIN' || i === 5) throw e;
        const end = Date.now() + 50 * (i + 1);
        while (Date.now() < end) {}
      }
    }
  };
  const show = async (expr) => {
    await evaluate(expr);
    await evaluate(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    return evaluate(INSPECT);
  };

  const fit = await show(`openFcCurvePicker('nuclear'); fcRenderCurveChart({ familyId: FC_STATE2_FAMILY_ID, point: { wet: 131.7, moist: 9.9 }, context: 'nuclear' });`);
  await shoot('foc-chart-77.png');
  const ex45 = await show(`fcRenderCurveChart({ familyId: FC_STATE2_FAMILY_ID, point: { wet: 128.4, moist: 10.3 }, context: 'nuclear' });`);
  await shoot('foc-chart-45.png');
  const outside = await show(`fcRenderCurveChart({ familyId: FC_STATE2_FAMILY_ID, point: { wet: 146.3, moist: 6 }, context: 'nuclear' });`);
  await shoot('foc-chart-outside.png');
  const empty = await show(`fcRenderCurveChart({ familyId: FC_STATE2_FAMILY_ID, point: null, svgId: 'fcCurveChartSvg', context: 'nuclear' });`);
  const hist = await show(`fcRenderCurveChart({ familyId: FC_HISTORICAL_FAMILY_ID, point: { wet: 125, moist: 10 }, svgId: 'fcCurveChartSvg', context: 'nuclear' });`);
  return { fit, ex45, outside, empty, hist };
}, { settleMs: 4000 });

if (run.skipped) { console.log('SKIP foc-chart-smoke: ' + run.skipped); process.exit(0); }
if (run.errors.length) fail(run.errors.join('\n  '));
const { fit, ex45, outside, empty, hist } = run.value;

function expect(name, row, pred) {
  const bad = pred(row);
  if (bad) fail(name + ': ' + bad + ' ' + JSON.stringify(row));
  else console.log('ok   ' + name);
}
const clean = (row) => {
  if (!row.scaleOk) return 'fcChartScale round-trip failed';
  if (row.nan) return 'NaN in SVG';
  if (row.hits.length) return 'text overlap ' + row.hits.slice(0, 4).join('; ');
  return '';
};
expect('state2 #77', fit, row => clean(row) || (row.dots !== 1 && 'dots') || (row.peaks !== 1 && 'peak') || (row.match !== 1 && 'match') || (row.labels !== 27 && 'labels ' + row.labels) || (row.curves !== 27 && 'curves') || (row.valid !== 1 && 'valid') || (row.miss !== 0 && 'miss') || (!/121\.4|11\.3|curve/.test(row.info) && 'info ' + row.info));
expect('state2 #45', ex45, row => clean(row) || (row.dots !== 1 && 'dots') || (row.labels !== 27 && 'labels ' + row.labels) || (row.match !== 1 && 'match'));
expect('outside', outside, row => clean(row) || (row.dots !== 1 && 'dots') || (row.miss !== 1 && 'miss') || (row.match !== 0 && 'match') || (row.labels !== 27 && 'labels') || (!/Outside chart/.test(row.info) && 'info ' + row.info));
expect('empty', empty, row => clean(row) || (row.dots !== 0 && 'dots') || (row.empty === 'none' && 'empty hidden') || (row.labels !== 27 && 'labels'));
expect('historical', hist, row => clean(row) || (row.valid !== 0 && 'valid polygon on spine family') || (row.dots !== 1 && 'dots') || (row.curves < 2 && 'curves') || (row.labels < 2 && 'labels') || (/Outside chart/.test(row.info) && 'chart message on spine family'));

if (!process.exitCode) console.log('PASS foc-chart-smoke');
else process.exit(process.exitCode);
