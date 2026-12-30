(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.LabTrakGuide = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const PROGRESS_KEY = 'labtrak_guide_progress_v2';
  const MARGIN = 10;
  const GAP = 12;
  const MOBILE_BP = 640;

  const _flows = new Map();
  let _state = {
    active: false,
    flowId: null,
    stepIndex: 0,
    steps: [],
    minimized: false,
    fallback: false,
    resumed: false,
    lastTargetRect: null,
  };
  let _els = null;
  let _listenersBound = false;
  let _rafId = 0;
  let _mutObs = null;
  let _onChangeListeners = [];

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatInline(text) {
    return escapeHtml(text).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }

  function rectsIntersect(a, b, pad) {
    const p = pad || 0;
    return !(
      a.right + p <= b.left ||
      a.left - p >= b.right ||
      a.bottom + p <= b.top ||
      a.top - p >= b.bottom
    );
  }

  function fitsViewport(r, vp, margin) {
    const m = margin != null ? margin : MARGIN;
    return r.left >= m && r.top >= m && r.right <= vp.width - m && r.bottom <= vp.height - m;
  }

  /**
   * Pure placement calculator so both browser runtime and Node unit tests can verify
   * zero overlap between tooltip card and target rect on desktop and mobile.
   */
  function computePlacement(targetRect, cardSize, vp) {
    const cw = Math.min(cardSize.width || 380, Math.max(220, vp.width - MARGIN * 2));
    const ch = Math.min(cardSize.height || 190, Math.max(120, vp.height - MARGIN * 2));

    if (!targetRect || targetRect.width <= 0 || targetRect.height <= 0) {
      return { mode: 'centered', spotlightRect: null, cardRect: null };
    }

    // Clamp spotlight rect to visible viewport band
    const pad = 4;
    const sLeft = Math.max(2, targetRect.left - pad);
    const sTop = Math.max(2, targetRect.top - pad);
    const sRight = Math.min(vp.width - 2, targetRect.right + pad);
    const sBottom = Math.min(vp.height - 2, targetRect.bottom + pad);
    const spot = {
      left: sLeft,
      top: sTop,
      right: sRight,
      bottom: sBottom,
      width: Math.max(0, sRight - sLeft),
      height: Math.max(0, sBottom - sTop),
    };
    if (spot.width < 4 || spot.height < 4) {
      return { mode: 'centered', spotlightRect: null, cardRect: null };
    }

    // Mobile: compact bottom sheet (or top sheet if target sits in the bottom zone)
    if (vp.width <= MOBILE_BP) {
      const sheetH = Math.min(ch, Math.round(vp.height * 0.34), 260);
      const bottomRect = {
        left: 8,
        right: vp.width - 8,
        top: vp.height - sheetH - 8,
        bottom: vp.height - 8,
        width: vp.width - 16,
        height: sheetH,
      };
      if (!rectsIntersect(bottomRect, spot, 2)) {
        return { mode: 'sheet-bottom', spotlightRect: spot, cardRect: bottomRect };
      }
      const topRect = {
        left: 8,
        right: vp.width - 8,
        top: 8,
        bottom: 8 + sheetH,
        width: vp.width - 16,
        height: sheetH,
      };
      if (!rectsIntersect(topRect, spot, 2)) {
        return { mode: 'sheet-top', spotlightRect: spot, cardRect: topRect };
      }
      // Target fills almost the whole mobile screen: use bottom sheet in card-only mode so it never covers a spotlight
      return { mode: 'sheet-bottom-only', spotlightRect: null, cardRect: bottomRect };
    }

    // Desktop: try bottom, top, right, left with 12px gap; never overlap targetRect
    const clampX = (x) => Math.max(MARGIN, Math.min(x, vp.width - cw - MARGIN));
    const clampY = (y) => Math.max(MARGIN, Math.min(y, vp.height - ch - MARGIN));
    const centerX = clampX(spot.left + (spot.width - cw) / 2);
    const centerY = clampY(spot.top + (spot.height - ch) / 2);

    const candidates = [
      { side: 'bottom', left: centerX, top: spot.bottom + GAP },
      { side: 'top', left: centerX, top: spot.top - ch - GAP },
      { side: 'right', left: spot.right + GAP, top: centerY },
      { side: 'left', left: spot.left - cw - GAP, top: centerY },
    ];

    for (const c of candidates) {
      const r = { left: c.left, top: c.top, right: c.left + cw, bottom: c.top + ch, width: cw, height: ch };
      if (fitsViewport(r, vp, MARGIN) && !rectsIntersect(r, spot, 2)) {
        return { mode: 'floating', side: c.side, spotlightRect: spot, cardRect: r };
      }
    }

    // Secondary pass: try corners of free bands around large targets
    const bands = [
      { side: 'bottom', left: MARGIN, top: vp.height - ch - MARGIN },
      { side: 'top', left: MARGIN, top: MARGIN },
      { side: 'right', left: vp.width - cw - MARGIN, top: MARGIN },
      { side: 'left', left: MARGIN, top: MARGIN },
    ];
    for (const b of bands) {
      const r = { left: b.left, top: b.top, right: b.left + cw, bottom: b.top + ch, width: cw, height: ch };
      if (fitsViewport(r, vp, MARGIN) && !rectsIntersect(r, spot, 2)) {
        return { mode: 'floating', side: b.side, spotlightRect: spot, cardRect: r };
      }
    }

    // If the target fills the viewport so no non-overlapping spot exists, fall back to centered card without spotlight
    return { mode: 'centered', spotlightRect: null, cardRect: null };
  }

  function getCurrentUser() {
    try {
      if (typeof currentUser !== 'undefined' && currentUser && typeof currentUser === 'object') return currentUser;
    } catch {}
    if (typeof window !== 'undefined' && window.currentUser && typeof window.currentUser === 'object') {
      return window.currentUser;
    }
    return null;
  }

  function getCurrentRole(userOverride) {
    const u = userOverride || getCurrentUser();
    return (u && u.role) ? String(u.role).toLowerCase() : '';
  }

  function matchesRole(rule, userOverride) {
    if (!rule) return true;
    const u = userOverride || getCurrentUser();
    const role = getCurrentRole(u);
    if (typeof rule === 'function') {
      try { return !!rule(role, u); } catch { return true; }
    }
    if (Array.isArray(rule)) {
      if (!role) return true; // allow anonymous/pre-auth smoke harness unless explicitly excluded
      return rule.map(r => String(r).toLowerCase()).includes(role);
    }
    return true;
  }

  function filterStepsForUser(flow, userOverride) {
    if (!flow || !Array.isArray(flow.steps)) return [];
    if (!matchesRole(flow.roles, userOverride)) return [];
    return flow.steps.filter(s => matchesRole(s.roles, userOverride));
  }

  function readAllProgress() {
    try {
      const raw = localStorage.getItem(PROGRESS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  }

  function writeAllProgress(map) {
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(map)); } catch {}
  }

  function progressKeyFor(flowId) {
    const u = getCurrentUser();
    const who = (u && (u.username || u.email || u.id)) ? String(u.username || u.email || u.id) : 'default';
    return who + '::' + flowId;
  }

  function saveProgress(flowId, stepId, active) {
    const map = readAllProgress();
    map[progressKeyFor(flowId)] = { stepId: stepId || null, active: !!active, updatedAt: Date.now() };
    writeAllProgress(map);
  }

  function loadProgress(flowId) {
    const map = readAllProgress();
    return map[progressKeyFor(flowId)] || null;
  }

  function registerFlow(flow) {
    if (!flow || !flow.id || !Array.isArray(flow.steps)) {
      throw new Error('LabTrakGuide.registerFlow requires { id, steps[] }');
    }
    _flows.set(flow.id, flow);
    return flow;
  }

  function getFlow(id) {
    return _flows.get(id) || null;
  }

  function listFlows(opts) {
    const user = opts && opts.user;
    const out = [];
    for (const f of _flows.values()) {
      if (matchesRole(f.roles, user)) out.push(f);
    }
    return out;
  }

  function isElementVisible(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false;
    if (typeof document !== 'undefined' && !document.contains(el)) return false;
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0)) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }

  function resolveTarget(step) {
    if (!step || !step.target || typeof document === 'undefined') return null;
    if (typeof step.target === 'function') {
      try {
        const el = step.target();
        return isElementVisible(el) ? el : null;
      } catch { return null; }
    }
    const selectors = Array.isArray(step.target) ? step.target : [step.target];
    for (const sel of selectors) {
      if (!sel) continue;
      try {
        const el = document.querySelector(sel);
        if (isElementVisible(el)) return el;
      } catch {}
    }
    return null;
  }

  function ensureDom() {
    if (typeof document === 'undefined') return null;
    if (_els && document.body.contains(_els.root)) return _els;
    const existing = document.getElementById('ltGuideRoot');
    if (existing) existing.remove();

    const root = document.createElement('div');
    root.id = 'ltGuideRoot';
    root.setAttribute('aria-live', 'polite');

    const dim = document.createElement('div');
    dim.id = 'ltGuideDim';
    dim.setAttribute('aria-hidden', 'true');

    const spotlight = document.createElement('div');
    spotlight.id = 'ltGuideSpotlight';
    spotlight.setAttribute('aria-hidden', 'true');

    const card = document.createElement('div');
    card.id = 'ltGuideCard';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'false');
    card.setAttribute('aria-label', 'LabTrak Guided Mode');
    card.innerHTML =
      '<div class="lt-guide-head">' +
        '<div class="lt-guide-meta">' +
          '<span class="lt-guide-badge" id="ltGuideBadge">Step 1 of 1</span>' +
          '<span class="lt-guide-flow-name" id="ltGuideFlowName"></span>' +
        '</div>' +
        '<div class="lt-guide-head-btns">' +
          '<button type="button" class="lt-guide-icon-btn" id="ltGuideMinBtn" title="Minimize guide">_</button>' +
          '<button type="button" class="lt-guide-icon-btn" id="ltGuideExitBtn" title="Exit guide (Esc)">Exit</button>' +
        '</div>' +
      '</div>' +
      '<div class="lt-guide-progress-track"><div class="lt-guide-progress-bar" id="ltGuideProgressBar" style="width:0%"></div></div>' +
      '<div class="lt-guide-body-wrap">' +
        '<div class="lt-guide-fallback-tag" id="ltGuideFallbackTag" style="display:none;">Text preview — open this section to highlight</div>' +
        '<h3 class="lt-guide-title" id="ltGuideTitle"></h3>' +
        '<p class="lt-guide-body" id="ltGuideBody"></p>' +
        '<div class="lt-guide-note" id="ltGuideNote" style="display:none;"></div>' +
      '</div>' +
      '<div class="lt-guide-actions">' +
        '<button type="button" class="lt-guide-btn lt-guide-btn-ghost" id="ltGuideRestartBtn" style="display:none;">Restart</button>' +
        '<div class="lt-guide-nav">' +
          '<button type="button" class="lt-guide-btn lt-guide-btn-ghost" id="ltGuideBackBtn">Back</button>' +
          '<button type="button" class="lt-guide-btn lt-guide-btn-primary" id="ltGuideNextBtn">Next</button>' +
        '</div>' +
      '</div>';

    root.appendChild(dim);
    root.appendChild(spotlight);
    root.appendChild(card);
    document.body.appendChild(root);

    _els = {
      root,
      dim,
      spotlight,
      card,
      badge: card.querySelector('#ltGuideBadge'),
      flowName: card.querySelector('#ltGuideFlowName'),
      minBtn: card.querySelector('#ltGuideMinBtn'),
      exitBtn: card.querySelector('#ltGuideExitBtn'),
      progressBar: card.querySelector('#ltGuideProgressBar'),
      fallbackTag: card.querySelector('#ltGuideFallbackTag'),
      title: card.querySelector('#ltGuideTitle'),
      body: card.querySelector('#ltGuideBody'),
      note: card.querySelector('#ltGuideNote'),
      restartBtn: card.querySelector('#ltGuideRestartBtn'),
      backBtn: card.querySelector('#ltGuideBackBtn'),
      nextBtn: card.querySelector('#ltGuideNextBtn'),
    };

    _els.backBtn.addEventListener('click', prev);
    _els.nextBtn.addEventListener('click', next);
    _els.exitBtn.addEventListener('click', () => stop());
    _els.minBtn.addEventListener('click', toggleMinimize);
    _els.restartBtn.addEventListener('click', () => goToIndex(0));

    bindGlobalListeners();
    return _els;
  }

  function isEditableTarget(el) {
    if (!el) return false;
    const tag = (el.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || !!el.isContentEditable;
  }

  function scheduleReposition() {
    if (!_state.active || typeof requestAnimationFrame === 'undefined') return;
    if (_rafId) return;
    _rafId = requestAnimationFrame(() => {
      _rafId = 0;
      if (_state.active) positionCurrentStep(false);
    });
  }

  function bindGlobalListeners() {
    if (_listenersBound || typeof window === 'undefined') return;
    _listenersBound = true;
    window.addEventListener('resize', scheduleReposition, { passive: true });
    window.addEventListener('orientationchange', scheduleReposition, { passive: true });
    window.addEventListener('scroll', scheduleReposition, { passive: true, capture: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', scheduleReposition, { passive: true });
    }
    window.addEventListener('keydown', (e) => {
      if (!_state.active) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        stop();
        return;
      }
      if (isEditableTarget(e.target)) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prev();
      }
    });
  }

  function notifyChange() {
    for (const fn of _onChangeListeners) {
      try { fn(getState()); } catch {}
    }
  }

  function onChange(fn) {
    if (typeof fn === 'function') _onChangeListeners.push(fn);
  }

  function getViewport() {
    const vv = typeof window !== 'undefined' && window.visualViewport;
    return {
      width: vv ? Math.round(vv.width) : (typeof window !== 'undefined' ? window.innerWidth : 1440),
      height: vv ? Math.round(vv.height) : (typeof window !== 'undefined' ? window.innerHeight : 900),
    };
  }

  function positionCurrentStep(allowScroll) {
    const els = ensureDom();
    if (!els || !_state.active) return;
    const step = _state.steps[_state.stepIndex];
    if (!step) return;

    if (_state.minimized) {
      els.spotlight.classList.remove('active');
      els.dim.classList.remove('active');
      els.card.className = 'lt-guide-minimized';
      els.card.style.left = '';
      els.card.style.top = '';
      return;
    }

    const vp = getViewport();
    // On phones, open the Concrete / E-Ticketing list drawer when a guide points inside it.
    if (allowScroll && typeof window !== 'undefined' && typeof window.labtrakConcreteLayoutReveal === 'function' &&
        step.target && typeof step.target !== 'function') {
      try {
        const first = Array.isArray(step.target) ? step.target[0] : step.target;
        const el = first ? document.querySelector(first) : null;
        if (el && el.closest('.lc-view')) window.labtrakConcreteLayoutReveal(el);
      } catch {}
    }
    const targetEl = resolveTarget(step);

    if (targetEl && allowScroll) {
      try {
        targetEl.scrollIntoView({ behavior: 'auto', block: vp.width <= MOBILE_BP ? 'start' : 'center', inline: 'nearest' });
        if (vp.width <= MOBILE_BP) {
          // Leave breathing room above bottom sheet
          window.scrollBy(0, -16);
        }
      } catch {}
    }

    const rect = targetEl ? targetEl.getBoundingClientRect() : null;
    _state.fallback = !rect;
    _state.lastTargetRect = rect;
    els.fallbackTag.style.display = _state.fallback ? 'inline-block' : 'none';

    // Update note with fallbackNote if target couldn't be highlighted
    const noteText = _state.fallback && step.fallbackNote
      ? step.fallbackNote
      : (step.note || '');
    if (noteText) {
      els.note.innerHTML = formatInline(noteText);
      els.note.style.display = 'block';
    } else {
      els.note.style.display = 'none';
    }

    // Measure card natural dimensions cleanly
    els.card.className = vp.width <= MOBILE_BP ? 'lt-guide-sheet-bottom' : '';
    els.card.style.left = '0px';
    els.card.style.top = '0px';
    const cardRectMeasured = els.card.getBoundingClientRect();
    const cardSize = {
      width: Math.max(260, Math.round(cardRectMeasured.width || 380)),
      height: Math.max(120, Math.round(cardRectMeasured.height || 185)),
    };

    const placement = computePlacement(rect, cardSize, vp);

    if (placement.spotlightRect) {
      const s = placement.spotlightRect;
      els.spotlight.style.left = Math.round(s.left) + 'px';
      els.spotlight.style.top = Math.round(s.top) + 'px';
      els.spotlight.style.width = Math.round(s.width) + 'px';
      els.spotlight.style.height = Math.round(s.height) + 'px';
      els.spotlight.classList.add('active');
      els.dim.classList.remove('active');
    } else {
      els.spotlight.classList.remove('active');
      els.dim.classList.add('active');
    }

    if (placement.mode === 'sheet-bottom' || placement.mode === 'sheet-bottom-only') {
      els.card.className = 'lt-guide-sheet-bottom';
      els.card.style.left = '';
      els.card.style.top = '';
      document.documentElement.style.scrollPaddingBottom = Math.min(280, cardSize.height + 24) + 'px';
    } else if (placement.mode === 'sheet-top') {
      els.card.className = 'lt-guide-sheet-top';
      els.card.style.left = '';
      els.card.style.top = '';
      document.documentElement.style.scrollPaddingTop = Math.min(280, cardSize.height + 24) + 'px';
    } else if (placement.mode === 'floating' && placement.cardRect) {
      els.card.className = '';
      els.card.style.left = Math.round(placement.cardRect.left) + 'px';
      els.card.style.top = Math.round(placement.cardRect.top) + 'px';
    } else {
      els.card.className = 'lt-guide-centered';
      els.card.style.left = '';
      els.card.style.top = '';
    }
  }

  function renderStep(allowReveal) {
    const els = ensureDom();
    if (!els || !_state.active) return;
    const flow = getFlow(_state.flowId);
    const step = _state.steps[_state.stepIndex];
    if (!flow || !step) return;

    const total = _state.steps.length;
    const num = _state.stepIndex + 1;
    els.badge.textContent = 'Step ' + num + ' of ' + total;
    els.flowName.textContent = flow.title || '';
    els.progressBar.style.width = Math.round((num / total) * 100) + '%';
    els.title.textContent = step.title || '';
    els.body.innerHTML = formatInline(step.body || '');
    els.backBtn.disabled = _state.stepIndex <= 0;
    els.nextBtn.textContent = num >= total ? 'Done' : 'Next';
    els.restartBtn.style.display = _state.stepIndex > 0 ? 'inline-flex' : 'none';
    els.minBtn.textContent = _state.minimized ? 'Expand' : '_';
    els.minBtn.title = _state.minimized ? 'Expand guide' : 'Minimize guide';

    saveProgress(_state.flowId, step.id, true);

    const runRevealAndPosition = () => {
      if (allowReveal) {
        try {
          if (step.view && typeof window.switchView === 'function') {
            const cur = typeof window.getActiveViewName === 'function' ? window.getActiveViewName() : '';
            if (cur !== step.view) window.switchView(step.view);
          }
        } catch {}
        if (typeof step.reveal === 'function') {
          try {
            const maybe = step.reveal();
            if (maybe && typeof maybe.then === 'function') {
              maybe.then(() => setTimeout(() => positionCurrentStep(true), 60)).catch(() => positionCurrentStep(true));
              return;
            }
          } catch {}
        }
      }
      setTimeout(() => { positionCurrentStep(true); requestAnimationFrame(() => positionCurrentStep(false)); }, allowReveal ? 80 : 0);
    };

    runRevealAndPosition();
    notifyChange();
  }

  function start(flowId, opts) {
    const flow = getFlow(flowId);
    if (!flow) return false;
    const steps = filterStepsForUser(flow, opts && opts.user);
    if (!steps.length) return false;

    // Ensure only one guide runs at a time (turn off legacy Concrete guide if open)
    if (typeof window !== 'undefined' && typeof window.isConcreteGuidedMode === 'function' && window.isConcreteGuidedMode()) {
      try { if (typeof window.setConcreteGuidedMode === 'function') window.setConcreteGuidedMode(false); } catch {}
    }

    let startIdx = 0;
    let resumed = false;
    if (opts && opts.stepId) {
      const idx = steps.findIndex(s => s.id === opts.stepId);
      if (idx >= 0) startIdx = idx;
    } else if (!(opts && opts.restart)) {
      const saved = loadProgress(flowId);
      if (saved && saved.stepId) {
        const idx = steps.findIndex(s => s.id === saved.stepId);
        if (idx >= 0 && idx < steps.length - 1) {
          startIdx = idx;
          resumed = idx > 0;
        }
      }
    }

    _state = {
      active: true,
      flowId,
      stepIndex: startIdx,
      steps,
      minimized: false,
      fallback: false,
      resumed,
      lastTargetRect: null,
    };

    const els = ensureDom();
    if (els) {
      els.root.classList.add('active');
      document.body.classList.add('lt-guide-active');
      if (typeof MutationObserver !== 'undefined' && !_mutObs) {
        _mutObs = new MutationObserver(scheduleReposition);
        _mutObs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'open', 'hidden'] });
      }
    }
    renderStep(true);
    return true;
  }

  function stop(opts) {
    const prevFlow = _state.flowId;
    const prevStep = _state.steps[_state.stepIndex];
    if (prevFlow) {
      saveProgress(prevFlow, (opts && opts.completed) ? null : (prevStep ? prevStep.id : null), false);
    }
    _state.active = false;
    _state.minimized = false;
    if (_els) {
      _els.root.classList.remove('active');
      _els.spotlight.classList.remove('active');
      _els.dim.classList.remove('active');
    }
    if (typeof document !== 'undefined') {
      document.body.classList.remove('lt-guide-active');
      document.documentElement.style.scrollPaddingBottom = '';
      document.documentElement.style.scrollPaddingTop = '';
    }
    if (_mutObs) {
      try { _mutObs.disconnect(); } catch {}
      _mutObs = null;
    }
    notifyChange();
  }

  function toggle(flowId, opts) {
    if (_state.active && _state.flowId === flowId) {
      stop();
      return false;
    }
    return start(flowId, opts);
  }

  function goToIndex(idx) {
    if (!_state.active || !_state.steps.length) return;
    if (idx >= _state.steps.length) {
      stop({ completed: true });
      return;
    }
    _state.stepIndex = Math.max(0, Math.min(idx, _state.steps.length - 1));
    _state.minimized = false;
    renderStep(true);
  }

  function goToStep(stepId) {
    if (!_state.active) return false;
    const idx = _state.steps.findIndex(s => s.id === stepId);
    if (idx < 0) return false;
    goToIndex(idx);
    return true;
  }

  function next() {
    if (!_state.active) return;
    goToIndex(_state.stepIndex + 1);
  }

  function prev() {
    if (!_state.active) return;
    if (_state.stepIndex > 0) goToIndex(_state.stepIndex - 1);
  }

  function toggleMinimize() {
    if (!_state.active) return;
    _state.minimized = !_state.minimized;
    if (_els) {
      _els.minBtn.textContent = _state.minimized ? 'Expand' : '_';
      _els.minBtn.title = _state.minimized ? 'Expand guide' : 'Minimize guide';
    }
    positionCurrentStep(false);
  }

  function isActive(flowId) {
    if (!_state.active) return false;
    return flowId ? _state.flowId === flowId : true;
  }

  function getState() {
    const step = _state.steps[_state.stepIndex] || null;
    return {
      active: _state.active,
      flowId: _state.flowId,
      stepIndex: _state.stepIndex,
      stepCount: _state.steps.length,
      stepId: step ? step.id : null,
      step,
      minimized: _state.minimized,
      fallback: _state.fallback,
    };
  }

  function refresh() {
    if (_state.active) positionCurrentStep(false);
  }

  return {
    registerFlow,
    getFlow,
    listFlows,
    filterStepsForUser,
    matchesRole,
    computePlacement,
    rectsIntersect,
    start,
    stop,
    toggle,
    next,
    prev,
    goToIndex,
    goToStep,
    toggleMinimize,
    isActive,
    getState,
    refresh,
    onChange,
  };
});
