import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function rectsOverlap(a, b) {
  return !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
}

async function setVP(send, w, h, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', {
    width: w,
    height: h,
    deviceScaleFactor: mobile ? 2 : 1,
    mobile,
  });
}

async function walkFlow(evaluate, label) {
  const total = await evaluate(`LabTrakGuide.getState().stepCount`);
  assert.equal(total, 15, label + ': expected 15 steps');
  let highlightedCount = 0;
  let fallbackCount = 0;

  for (let i = 0; i < total; i++) {
    await new Promise(r => setTimeout(r, 140));
    const snap = await evaluate(`(() => {
      const st = LabTrakGuide.getState();
      const card = document.getElementById('ltGuideCard');
      const spot = document.getElementById('ltGuideSpotlight');
      const root = document.getElementById('ltGuideRoot');
      const dim = document.getElementById('ltGuideDim');
      const badge = document.getElementById('ltGuideBadge')?.textContent || '';
      const spotActive = spot && spot.classList.contains('active');
      const cardR = card ? card.getBoundingClientRect() : null;
      const spotR = spotActive ? spot.getBoundingClientRect() : null;
      const blurs = [root, dim, spot, card].map(el => el ? getComputedStyle(el).backdropFilter : 'none');
      return {
        stepIndex: st.stepIndex,
        stepId: st.stepId,
        fallback: st.fallback,
        badge,
        spotActive,
        cardRect: cardR ? { left: cardR.left, top: cardR.top, right: cardR.right, bottom: cardR.bottom, width: cardR.width, height: cardR.height } : null,
        spotRect: spotR ? { left: spotR.left, top: spotR.top, right: spotR.right, bottom: spotR.bottom, width: spotR.width, height: spotR.height } : null,
        blurs,
        vw: window.innerWidth,
        vh: window.innerHeight,
      };
    })()`);

    assert.equal(snap.stepIndex, i, `${label}: step ${i} index mismatch (got ${snap.stepIndex}, id=${snap.stepId})`);
    assert.equal(snap.badge, `Step ${i + 1} of ${total}`, `${label}: badge mismatch on ${snap.stepId}`);
    assert.ok(snap.cardRect && snap.cardRect.width > 100 && snap.cardRect.height > 60, `${label}: card visible on ${snap.stepId}`);

    for (const b of snap.blurs) {
      assert.ok(!b || b === 'none', `${label}: unexpected backdrop-filter '${b}' on ${snap.stepId}`);
    }

    if (snap.spotActive && snap.spotRect) {
      highlightedCount++;
      assert.ok(snap.spotRect.width > 4 && snap.spotRect.height > 4, `${label}: non-empty spotlight on ${snap.stepId}`);
      assert.equal(
        rectsOverlap(snap.cardRect, snap.spotRect),
        false,
        `${label}: tooltip overlaps spotlight on ${snap.stepId}: card=${JSON.stringify(snap.cardRect)} spot=${JSON.stringify(snap.spotRect)}`
      );
    } else {
      fallbackCount++;
      assert.equal(snap.fallback || !snap.spotActive, true, `${label}: clean fallback on ${snap.stepId}`);
    }

    if (i < total - 1) {
      await evaluate(`LabTrakGuide.next()`);
    }
  }
  return { total, highlightedCount, fallbackCount };
}

const res = await withLabtrakPage(ROOT, async ({ evaluate, send }) => {
  await evaluate(`(() => {
    document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
    window.currentUser = { username: 'smoke-tech', name: 'Smoke Tech', role: 'field', email: 'smoke@deldot.gov' };
    if (typeof applyRoleUI === 'function') applyRoleUI();
    switchView('fieldhub');
  })()`);
  await new Promise(r => setTimeout(r, 300));

  // 1. Verify no blur on DMF-68C & LB-68 overlays
  const overlayBlurs = await evaluate(`(() => {
    const nuc = document.getElementById('nuclearOverlay');
    const den = document.getElementById('densityOverlay');
    nuc.classList.add('open');
    den.classList.add('open');
    const out = {
      nuclear: getComputedStyle(nuc).backdropFilter,
      density: getComputedStyle(den).backdropFilter,
    };
    nuc.classList.remove('open');
    den.classList.remove('open');
    return out;
  })()`);
  assert.ok(!overlayBlurs.nuclear || overlayBlurs.nuclear === 'none', 'nuclearOverlay must not blur: ' + overlayBlurs.nuclear);
  assert.ok(!overlayBlurs.density || overlayBlurs.density === 'none', 'densityOverlay must not blur: ' + overlayBlurs.density);

  // 2. Desktop walk WITHOUT active session (verifies fallback text cards work without silent skipping)
  await setVP(send, 1440, 900, false);
  await evaluate(`setFieldGuidedMode(true, { restart: true })`);
  const dNoSession = await walkFlow(evaluate, 'desktop-no-session');
  assert.ok(dNoSession.highlightedCount >= 8, 'desktop-no-session should highlight at least 8 steps');
  assert.ok(dNoSession.fallbackCount >= 1, 'desktop-no-session should gracefully fall back on active-only steps');

  // 3. Activate a mock active density session & walk desktop (verifies active-only steps highlight cleanly)
  await evaluate(`(() => {
    setFieldGuidedMode(false);
    switchView('fieldcontrol');
    if (typeof fcActivateSession === 'function') {
      const row = { id: 'smoke-1', test_no: '26-0042', contract_no: 'T2026001', road_location: 'SR 1 NB', material_type: 'Borrow Type C', technician: 'Smoke Tech', test_date: '2026-12-29' };
      fcActivateSession({ intent: 'both', category: 'soil', primary: row, table: 'field_tests', fieldTest: row, linkedSample: row });
    }
    setFieldGuidedMode(true, { restart: true });
  })()`);
  const dActive = await walkFlow(evaluate, 'desktop-active');
  assert.ok(dActive.highlightedCount >= 11, 'desktop-active should highlight active test steps too, got ' + dActive.highlightedCount);

  // 4. Mobile walk (390x844) with active session
  await setVP(send, 390, 844, true);
  await evaluate(`setFieldGuidedMode(true, { restart: true })`);
  const mActive = await walkFlow(evaluate, 'mobile-active');
  assert.ok(mActive.highlightedCount >= 10, 'mobile-active should highlight steps without sheet overlap, got ' + mActive.highlightedCount);

  // 5. Persistence, keyboard (ArrowRight, ArrowLeft, Escape), and toggle entry points
  await evaluate(`(() => {
    setFieldGuidedMode(true, { restart: true });
    LabTrakGuide.goToIndex(3);
    setFieldGuidedMode(false);
    setFieldGuidedMode(true);
  })()`);
  const resumedIdx = await evaluate(`LabTrakGuide.getState().stepIndex`);
  assert.equal(resumedIdx, 3, 'should resume saved step index from localStorage');

  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
  assert.equal(await evaluate(`LabTrakGuide.getState().stepIndex`), 4, 'ArrowRight advances step');
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))`);
  assert.equal(await evaluate(`LabTrakGuide.getState().stepIndex`), 3, 'ArrowLeft goes back');
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  assert.equal(await evaluate(`LabTrakGuide.isActive()`), false, 'Escape exits guide');

  return { overlayBlurs, dNoSession, dActive, mActive };
});

if (res.skipped) {
  console.log('SKIP guided-fc-smoke:', res.skipped);
  process.exit(0);
}
assert.equal(res.errors.length, 0, 'page errors: ' + res.errors.join('; '));
assert.equal(res.missing404.length, 0, '404s: ' + res.missing404.join('; '));
console.log('ok   tests/smoke/guided-fc-smoke.mjs', JSON.stringify(res.value));
