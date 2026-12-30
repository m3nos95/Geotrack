(function (root) {
  'use strict';

  function hasActiveFieldSession() {
    const active = typeof document !== 'undefined' && document.getElementById('fc_active_state');
    return !!(active && getComputedStyle(active).display !== 'none');
  }

  function openFieldEvent() {
    if (typeof window.fcSetModuleMode === 'function') window.fcSetModuleMode('event');
  }

  let _inReveal = false;
  function openFieldTab(tab) {
    _inReveal = true;
    try {
      openFieldEvent();
      if (hasActiveFieldSession() && typeof window.switchFCTab === 'function') {
        window.switchFCTab(tab);
      }
    } finally {
      _inReveal = false;
    }
  }

  function openProctorsSubTab(sub) {
    if (typeof window.fcSetModuleMode === 'function') window.fcSetModuleMode('proctors');
    if (typeof window.fcProctorsTab === 'function') window.fcProctorsTab(sub);
  }

  function revealBagForm() {
    // Read-only reveal: switch to 3 Lab bag without creating a DB record
    openFieldTab('sample');
  }

  const FIELD_CONTROL_FLOW = {
    id: 'field-control',
    title: 'Field Control',
    module: 'fieldcontrol',
    views: ['fieldhub', 'fieldcontrol'],
    roles: function (role) {
      if (!role) return true;
      return ['field', 'admin', 'section_admin', 'lab', 'superadmin'].includes(role);
    },
    steps: [
      {
        id: 'fc-hub',
        module: 'fieldcontrol',
        view: 'fieldhub',
        target: '[data-guide="fieldhub-actions"]',
        title: 'Field Control Hub',
        body: 'Start on the **Field Control** hub. Check **Weather** if needed, then tap **New test** to open the start screen.',
      },
      {
        id: 'fc-hub-links',
        module: 'fieldcontrol',
        view: 'fieldhub',
        target: '.fieldhub-quick-links',
        title: 'Hub Quick Links & My Recent Samples',
        body: 'Use **Lab arrival**, **Proctor**, and **Family of curves** below the main buttons to jump straight to those screens. Scroll to **My Recent Samples** to check test status (tap **View all** for older records).',
      },
      {
        id: 'fc-start-category',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: '[data-guide="fc-header"]',
        title: 'Start a Test — Steps 1 & 2: Category & Test No.',
        body: 'Under **Step 2 — Category & test no.**, choose **Soil / Geotechnical** or **Coarse Aggregate**. Keep the suggested **Test No.** unless you need a different number (type it manually when offline).',
        reveal: openFieldEvent,
        fallbackNote: 'A test is currently open. Tap **END TEST** on the active-test banner when you want to return to the start form.',
      },
      {
        id: 'fc-start-header',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: '[data-guide="fc-header-fields"]',
        title: 'Start a Test — Step 3: Test Header',
        body: 'Under **Step 3 — Test header**, enter **Contract No.**, **Road / Location**, **Material Type**, **Technician**, and **Date**. Check any job details carried forward from earlier today.',
        reveal: openFieldEvent,
        fallbackNote: 'Header fields appear on the start screen before a density test is opened.',
      },
      {
        id: 'fc-start-density',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: '[data-guide="fc-start"]',
        title: 'Start Density Test (or Lab Sample Only)',
        body: 'Tap **Density test** to open an active test on **1 Nuclear shot** (or tap **Lab sample** if you are only pulling a bag).',
        note: 'The active-test next-step bar always runs in order: **gauge counts → LB-68 → lab bag**.',
        reveal: openFieldEvent,
        fallbackNote: 'You already have an active test open — follow the active-test tabs in order: **1 Nuclear shot → 2 LB-68 summary → 3 Lab bag**.',
      },
      {
        id: 'fc-nuclear-std',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: ['[data-guide="fc-nuclear"] .btn-primary', '[data-guide="fc-nuclear"]'],
        title: 'Nuclear Tab — Standard Count (DMF-68C)',
        body: 'On **1 Nuclear shot**, tap **OPEN DMF-68C FORM**. Take today\'s standard count on the nuclear gauge and enter it in **Standard C/M**. Confirm **Serial No. Gauge** and **Operator(s)**.',
        reveal: () => openFieldTab('dmf68c'),
        fallbackNote: 'Start or resume a density test to open **1 Nuclear shot** and the **DMF-68C** form.',
      },
      {
        id: 'fc-nuclear-shot',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: '[data-guide="fc-nuclear"]',
        title: 'Nuclear Tab — Take the Shot at the Spot',
        body: 'Seat the gauge at the test spot and take the shot. Record **Station**, **Offset**, and **Elevation**, enter **DENSITY COUNT** and moisture readings, then tap **SAVE & GENERATE WORKSHEET**.',
        note: '**Max dry density lives on the LB-68, not on the Nuclear tab.** Alternative workflow: if you run the one-point first, you can key the max density into the gauge for a live % compaction reading.',
        reveal: () => openFieldTab('dmf68c'),
        fallbackNote: 'Once a density test is active, **1 Nuclear shot** holds the DMF-68C counts. Max dry density is entered later on the **LB-68**.',
      },
      {
        id: 'fc-dig-footprint',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: '[data-guide="fc-tabs"]',
        title: 'Dig at the Gauge Footprint',
        body: 'After taking the nuclear shot, **dig directly at the gauge footprint** and collect material from immediately beneath the gauge. Keep this material separate from other lifts so your one-point and lab bag match the exact spot tested.',
        reveal: () => openFieldTab('dmf68c'),
        fallbackNote: 'Always dig the one-point and lab-bag material from directly beneath the nuclear gauge footprint.',
      },
      {
        id: 'fc-onepoint-t272',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: '#fcptab-onepoint',
        title: 'One-Point per AASHTO T 272',
        body: 'Run a one-point per **AASHTO T 272** on the material from the gauge footprint. Open **Proctors → One-point** and enter the specimen weights and moisture.',
        reveal: () => openProctorsSubTab('onepoint'),
      },
      {
        id: 'fc-foc',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: '#fcptab-foc',
        title: 'Family of Curves — Max Density & Optimum Moisture',
        body: 'Open **Proctors → Family of curves** to match your T 272 one-point to a curve family and read **maximum dry density (pcf)** and **optimum moisture (%)**. If the point does not fit a curve, run a full Proctor.',
        note: 'Alternative: run the one-point and Family of Curves first, then key the max into the gauge if you want a live % during the shot.',
        reveal: () => openProctorsSubTab('foc'),
      },
      {
        id: 'fc-lb68',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: ['[data-guide="fc-lb68"] .btn-primary', '[data-guide="fc-lb68"]'],
        title: 'LB-68 — Enter Max & Check % Compaction',
        body: 'Return to **FIELD TEST → 2 LB-68 summary** and tap **OPEN LB-68 FORM**. Review the moisture and dry density carried over from DMF-68C, select the **Curve family** and **Curve** (or enter max dry density), and check **% Comp.** against **% Comp. Req\'d** for **PASS / FAIL**. Tap **SAVE & GENERATE LB-68**.',
        note: 'If the result is **FAIL**, notify the contractor that the lift must be reworked and retested.',
        reveal: () => openFieldTab('lb68'),
        fallbackNote: 'Start or resume a density test to open **2 LB-68 summary**. Max dry density is entered on the LB-68, which calculates % compaction and PASS / FAIL.',
      },
      {
        id: 'fc-bag-pull',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: '#fc_pulled_bag_sample',
        title: 'Bag a Sample from the Same Material',
        body: 'Bag a representative sample from the **same material** you tested. On **3 Lab bag**, tap **+ Pulled a bag?** to open the grouped Lab bag cards (**Sample type**, **Project & contract**, **Material**, **Location & GPS**, and **Sampling**). Enter **Type & Use of Material** as written on the LB-68 and capture GPS.',
        reveal: () => openFieldTab('sample'),
        fallbackNote: 'Inside an active density test, tap **+ Pulled a bag?** on **3 Lab bag** (or on the Nuclear / LB-68 cards) to open the grouped Lab bag form.',
      },
      {
        id: 'fc-bag-submit',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: ['[data-guide="fc-lab-submit"]', '[data-guide="fc-lab-form"]'],
        title: 'Submit Lab Bag & Print QR Label',
        body: 'Tap **SUBMIT LAB SAMPLE & GET QR CODE**, then tap **PRINT QR LABEL** and attach the label to the bag. When bags reach the lab, log them in with **Lab arrival** from the hub. If you need another label later, tap **Reprint QR slip** in Field Control.',
        reveal: revealBagForm,
        fallbackNote: 'After tapping **+ Pulled a bag?** on an active test, complete the grouped Lab bag cards and tap **SUBMIT LAB SAMPLE & GET QR CODE**.',
      },
      {
        id: 'fc-end-test',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: ['#fc_session_banner button[onclick*="clearFC_Session"]', '#fc_session_banner', '[data-guide="fc-sessions"]'],
        title: 'End the Test (or Resume Later)',
        body: 'Confirm that the nuclear shot, LB-68, and lab bag are saved, then tap **END TEST** on the active-test banner. To resume an unfinished test later, find it under **Open tests** on the start screen.',
        note: 'Need **Core Drill**? Always tap **END TEST** first — Core Drill has its own guide and cannot start while a Field Control density test is open.',
        reveal: openFieldEvent,
      },
      {
        id: 'fc-proctor-lib',
        module: 'fieldcontrol',
        view: 'fieldcontrol',
        target: '#fc_proctor_state .fc-lib-toolbar',
        title: 'Proctor Library (T-99 / T-180)',
        body: 'When a material needs a full moisture–density curve, open **Proctors → Library** and tap **+ NEW PROCTOR**. Enter **T-99** or **T-180** specifics, mold weights, and moisture cans. Use **SAVE DRAFT** while working and **MARK COMPLETE** when finished to add the curve to a Family of Curves.',
        reveal: () => openProctorsSubTab('library'),
      },
    ],
  };

  if (root.LabTrakGuide && typeof root.LabTrakGuide.registerFlow === 'function') {
    root.LabTrakGuide.registerFlow(FIELD_CONTROL_FLOW);
  }

  // Sync entry-point toggle buttons & Settings -> Help switch with engine state
  function updateFieldGuidedModeUI() {
    const on = isFieldGuidedMode();
    if (typeof document === 'undefined') return;
    const sw = document.getElementById('fieldGuidedModeSwitch');
    if (sw) sw.setAttribute('aria-checked', on ? 'true' : 'false');
    const btn = document.getElementById('btnFieldGuidedModule');
    if (btn) {
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      const label = btn.querySelector('.guide-toggle-label');
      if (label) label.textContent = on ? 'Guided Mode: ON' : 'Guided Mode';
    }
  }

  function isFieldGuidedMode() {
    return !!(root.LabTrakGuide && root.LabTrakGuide.isActive('field-control'));
  }

  function setFieldGuidedMode(on, opts) {
    if (!root.LabTrakGuide) return;
    if (on) root.LabTrakGuide.start('field-control', opts || {});
    else if (root.LabTrakGuide.isActive('field-control')) root.LabTrakGuide.stop();
    updateFieldGuidedModeUI();
  }

  function toggleFieldGuidedMode() {
    if (!root.LabTrakGuide) return;
    root.LabTrakGuide.toggle('field-control');
    updateFieldGuidedModeUI();
  }

  function fieldGuideNext() {
    if (root.LabTrakGuide) root.LabTrakGuide.next();
  }

  function fieldGuidePrev() {
    if (root.LabTrakGuide) root.LabTrakGuide.prev();
  }

  function fieldGuideOnViewChange() {
    updateFieldGuidedModeUI();
    if (root.LabTrakGuide && root.LabTrakGuide.isActive('field-control')) {
      root.LabTrakGuide.refresh();
    }
  }

  function fieldGuideAdvanceTo(stepId) {
    if (_inReveal || !isFieldGuidedMode()) return;
    const aliasMap = {
      nuclear: 'fc-nuclear-std',
      lb68: 'fc-lb68',
      'lab-form': 'fc-bag-pull',
      'lab-submit': 'fc-bag-submit',
      proctor: 'fc-proctor-lib',
      foc: 'fc-foc',
    };
    const resolved = aliasMap[stepId] || stepId;
    const st = root.LabTrakGuide.getState();
    const flow = root.LabTrakGuide.getFlow('field-control');
    if (!flow) return;
    const targetIdx = flow.steps.findIndex(s => s.id === resolved);
    if (targetIdx > st.stepIndex) {
      root.LabTrakGuide.goToStep(resolved);
    }
  }

  function initFieldGuidedMode() {
    if (root.LabTrakGuide && typeof root.LabTrakGuide.onChange === 'function') {
      root.LabTrakGuide.onChange(updateFieldGuidedModeUI);
    }
    updateFieldGuidedModeUI();
  }

  // Expose flow & compatibility globals
  root.FIELD_CONTROL_GUIDED_FLOW = FIELD_CONTROL_FLOW;
  root.isFieldGuidedMode = isFieldGuidedMode;
  root.setFieldGuidedMode = setFieldGuidedMode;
  root.toggleFieldGuidedMode = toggleFieldGuidedMode;
  root.fieldGuideNext = fieldGuideNext;
  root.fieldGuidePrev = fieldGuidePrev;
  root.fieldGuideOnViewChange = fieldGuideOnViewChange;
  root.fieldGuideAdvanceTo = fieldGuideAdvanceTo;
  root.updateFieldGuidedModeUI = updateFieldGuidedModeUI;
  root.initFieldGuidedMode = initFieldGuidedMode;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FIELD_CONTROL_FLOW };
  }
})(typeof window !== 'undefined' ? window : globalThis);
