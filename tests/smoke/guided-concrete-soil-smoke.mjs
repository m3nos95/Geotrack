import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function rectsOverlap(a, b) {
  return !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
}

async function setVP(send, w, h, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
}

const SNAP = `(() => {
  const st = LabTrakGuide.getState();
  const card = document.getElementById('ltGuideCard');
  const spot = document.getElementById('ltGuideSpotlight');
  const root = document.getElementById('ltGuideRoot');
  const dim = document.getElementById('ltGuideDim');
  const spotActive = spot && spot.classList.contains('active');
  const rr = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  // Any visible element with a blur filter / backdrop blur anywhere on the page
  const blurred = Array.from(document.querySelectorAll('body *')).filter(el => {
    const cs = getComputedStyle(el);
    const bf = cs.backdropFilter || cs.webkitBackdropFilter || 'none';
    const f = cs.filter || 'none';
    if (!(bf.includes('blur') || /blur\\(/.test(f))) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
  }).map(el => el.id || el.className).slice(0, 5);
  return {
    flowId: st.flowId,
    stepIndex: st.stepIndex,
    stepId: st.stepId,
    fallback: st.fallback,
    badge: document.getElementById('ltGuideBadge')?.textContent || '',
    spotActive,
    cardRect: card ? rr(card) : null,
    spotRect: spotActive ? rr(spot) : null,
    blurred,
    view: typeof getActiveViewName === 'function' ? getActiveViewName() : '',
  };
})()`;

async function walkFlow(evaluate, flowId, label, expectedTotal) {
  await evaluate(`LabTrakGuide.start(${JSON.stringify(flowId)}, { restart: true })`);
  await new Promise(r => setTimeout(r, 250));
  const total = await evaluate(`LabTrakGuide.getState().stepCount`);
  assert.equal(total, expectedTotal, `${label}: expected ${expectedTotal} steps, got ${total}`);
  let highlightedCount = 0;
  let fallbackCount = 0;
  const fallbacks = [];
  const cardOnly = fallbacks;
  for (let i = 0; i < total; i++) {
    await new Promise(r => setTimeout(r, 260));
    const snap = await evaluate(SNAP);
    assert.equal(snap.flowId, flowId, `${label}: flow active`);
    assert.equal(snap.stepIndex, i, `${label}: step ${i} index mismatch (got ${snap.stepIndex}, id=${snap.stepId}) — no silent skipping`);
    assert.equal(snap.badge, `Step ${i + 1} of ${total}`, `${label}: badge mismatch on ${snap.stepId}`);
    assert.ok(snap.cardRect && snap.cardRect.width > 100 && snap.cardRect.height > 60, `${label}: card visible on ${snap.stepId}`);
    assert.equal(snap.blurred.length, 0, `${label}: blur found on ${snap.stepId}: ${snap.blurred.join(', ')}`);
    if (snap.spotActive && snap.spotRect) {
      highlightedCount++;
      assert.ok(snap.spotRect.width > 4 && snap.spotRect.height > 4, `${label}: non-empty spotlight on ${snap.stepId}`);
      assert.equal(rectsOverlap(snap.cardRect, snap.spotRect), false,
        `${label}: tooltip overlaps spotlight on ${snap.stepId}: card=${JSON.stringify(snap.cardRect)} spot=${JSON.stringify(snap.spotRect)}`);
    } else {
      fallbackCount++;
      fallbacks.push(snap.stepId);
      // Either the target is missing (text-card fallback) or it is too large for a non-overlapping spotlight (centered card).
      cardOnly.push(snap.stepId + (snap.fallback ? '' : '(large)'));
    }
    if (i < total - 1) await evaluate(`LabTrakGuide.next()`);
  }
  await evaluate(`LabTrakGuide.stop()`);
  return { total, highlightedCount, fallbackCount, fallbacks, cardOnly };
}

const res = await withLabtrakPage(ROOT, async ({ evaluate, send }) => {
  const login = (role) => evaluate(`(() => {
    document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
    window.currentUser = { username: 'smoke-${role}', name: 'Smoke', role: '${role}', email: 'smoke@deldot.gov' };
    if (typeof applyRoleUI === 'function') applyRoleUI();
    try { localStorage.removeItem('labtrak_guide_progress_v2'); } catch {}
    return true;
  })()`);
  await login('admin');
  await new Promise(r => setTimeout(r, 300));

  // Old Concrete dock is gone
  assert.equal(await evaluate(`!!document.getElementById('concreteGuideDock') || typeof CONCRETE_GUIDE_STEPS !== 'undefined'`), false, 'old Concrete dock/steps removed');

  // Command palette uses a plain dim, no blur
  const cmdBlur = await evaluate(`(() => { const o = document.getElementById('cmdOverlay'); if (!o) return 'missing'; o.classList.add('open'); const b = getComputedStyle(o).backdropFilter; o.classList.remove('open'); return b; })()`);
  assert.ok(cmdBlur === 'none' || cmdBlur === '' || cmdBlur === 'missing', 'cmdOverlay must not blur: ' + cmdBlur);

  // Settings → Help lists the new flows for admin
  const helpAdmin = await evaluate(`['concreteGuidedModeControl','labHubGuidedModeControl','soilLabGuidedModeControl','labArrivalGuidedModeControl'].map(id => { const e = document.getElementById(id); return !!e && !e.hidden; })`);
  assert.deepEqual(helpAdmin, [true, true, true, true], 'admin sees Concrete + Soil/Agg guides in Settings → Help: ' + helpAdmin);

  const out = {};
  const sizes = [[1440, 900, false, 'desktop'], [390, 844, true, 'mobile']];

  for (const [w, h, m, tag] of sizes) {
    await setVP(send, w, h, m);
    // Concrete, no data (detail panes empty → fallback allowed)
    await evaluate(`switchView('conchub'); true`);
    out[tag + '-concrete'] = await walkFlow(evaluate, 'concrete', tag + '-concrete', 22);

    // Concrete Breaks: opening the Breaks tab must not skip the Breaks queue step
    await evaluate(`LabTrakGuide.start('concrete', { restart: true, stepId: 'conc-breaks-queue' }); switchConcreteTab('log'); switchConcreteTab('break'); true`);
    await new Promise(r => setTimeout(r, 300));
    assert.equal(await evaluate(`LabTrakGuide.getState().stepId`), 'conc-breaks-queue', tag + ': switching tabs does not skip guide steps');
    await evaluate(`LabTrakGuide.stop()`);

    out[tag + '-labhub'] = await walkFlow(evaluate, 'soil-agg-hub', tag + '-labhub', 4);
    out[tag + '-arrival'] = await walkFlow(evaluate, 'lab-arrival', tag + '-arrival', 4);

    // Soil Lab with no sample open (entry cards fall back to text cards)
    await evaluate(`switchView('soillab'); true`);
    await new Promise(r => setTimeout(r, 300));
    out[tag + '-soillab-empty'] = await walkFlow(evaluate, 'soil-agg-lab', tag + '-soillab-empty', 15);

    // Soil Lab with a soil sample shown (read-only DOM preview, no DB writes)
    await evaluate(`(() => {
      switchView('soillab');
      document.getElementById('sl_empty_state').style.display = 'none';
      const c = document.getElementById('sl_lab_content'); c.style.display = 'flex'; c.style.flexDirection = 'column';
      document.getElementById('sl_soil_entry').style.display = 'block';
      document.getElementById('sl_agg_entry').style.display = 'none';
      if (typeof slSetMobileDetail === 'function') slSetMobileDetail(true);
      return true;
    })()`);
    await new Promise(r => setTimeout(r, 300));
    out[tag + '-soillab-soil'] = await walkFlow(evaluate, 'soil-agg-lab', tag + '-soillab-soil', 15);
    console.log(tag, 'soil-sample walk', JSON.stringify(out[tag + '-soillab-soil']));

    // Aggregate sample shown
    await evaluate(`(() => {
      document.getElementById('sl_soil_entry').style.display = 'none';
      document.getElementById('sl_agg_entry').style.display = 'block';
      return true;
    })()`);
    out[tag + '-soillab-agg'] = await walkFlow(evaluate, 'soil-agg-lab', tag + '-soillab-agg', 15);
    assert.ok(!out[tag + '-soillab-agg'].fallbacks.includes('sl-agg-sieves'), tag + ': aggregate sieve card highlighted');
    await evaluate(`(() => { if (typeof slSetMobileDetail === 'function') slSetMobileDetail(false); document.getElementById('sl_lab_content').style.display = 'none'; document.getElementById('sl_empty_state').style.display = ''; return true; })()`);
  }

  // Role filtering: supplier / PM do not get Concrete or Soil guides; lab gets Soil but not Specs
  await login('supplier');
  const sup = await evaluate(`['concrete','soil-agg-hub','soil-agg-lab'].map(f => LabTrakGuide.filterStepsForUser(LabTrakGuide.getFlow(f)).length)`);
  assert.deepEqual(sup, [0, 0, 0], 'supplier gets no Concrete/Soil guides: ' + sup);
  await login('lab');
  const lab = await evaluate(`(() => { updateGuidedHelpVisibility(); return { soil: LabTrakGuide.filterStepsForUser(LabTrakGuide.getFlow('soil-agg-lab')).length, conc: LabTrakGuide.filterStepsForUser(LabTrakGuide.getFlow('concrete')).length, concHidden: document.getElementById('concreteGuidedModeControl').hidden, soilHidden: document.getElementById('soilLabGuidedModeControl').hidden }; })()`);
  assert.equal(lab.soil, 14, 'lab role gets Soil Lab steps without admin-only Specs');
  assert.equal(lab.conc, 0, 'lab role does not get Concrete guide');
  assert.equal(lab.concHidden, true, 'Concrete guide hidden in Settings for lab role');
  assert.equal(lab.soilHidden, false, 'Soil guide listed in Settings for lab role');

  return { cmdBlur, out };
});

if (res.skipped) {
  console.log('SKIP guided-concrete-soil-smoke:', res.skipped);
  process.exit(0);
}
assert.equal(res.errors.length, 0, 'page errors: ' + res.errors.join('; '));
assert.equal(res.missing404.length, 0, '404s: ' + res.missing404.join('; '));
console.log('ok   tests/smoke/guided-concrete-soil-smoke.mjs', JSON.stringify(res.value));
