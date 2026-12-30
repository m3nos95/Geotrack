(function (root) {
  'use strict';

  const LAB_ROLES = ['lab', 'admin', 'section_admin', 'superadmin'];
  const ARRIVAL_ROLES = ['lab', 'field', 'admin', 'section_admin', 'superadmin'];
  const SPEC_ROLES = ['admin', 'section_admin', 'superadmin'];

  function $(id) { return typeof document !== 'undefined' ? document.getElementById(id) : null; }

  function closeOverlay(id) {
    const el = $(id);
    if (el) el.classList.remove('open');
  }

  function isOverlayOpen(id) {
    const el = $(id);
    return !!(el && el.classList.contains('open'));
  }

  function closeLabOverlays(except) {
    ['slNewSampleOverlay', 'slSpecMgmtOverlay'].forEach(id => { if (id !== except) closeOverlay(id); });
  }

  // On phones the lab shows either the queue or the open sample. Reveal only switches panes; it never saves.
  function mobilePane(detail) {
    if (typeof window.slSetMobileDetail === 'function' && typeof window.slIsMobileLayout === 'function' && window.slIsMobileLayout()) {
      window.slSetMobileDetail(!!detail);
    }
  }

  function showSoilLab() {
    closeLabOverlays();
    mobilePane(false);
  }

  function showSoilEntry() {
    closeLabOverlays();
    if (sampleOpen()) mobilePane(true);
  }

  // Open the New sample dialog without wiping anything the user already typed.
  function openNewSample(cat) {
    closeLabOverlays('slNewSampleOverlay');
    if (!isOverlayOpen('slNewSampleOverlay') && typeof window.slOpenNewSample === 'function') {
      window.slOpenNewSample();
    }
    if (typeof window.slNsSwitchCat === 'function') window.slNsSwitchCat(cat || 'soil');
  }

  function openSpecs() {
    closeLabOverlays('slSpecMgmtOverlay');
    if (!isOverlayOpen('slSpecMgmtOverlay') && typeof window.openSlSpecMgmt === 'function') {
      window.openSlSpecMgmt();
    }
  }

  function sampleOpen() {
    const c = $('sl_lab_content');
    return !!(c && getComputedStyle(c).display !== 'none');
  }

  function panelShown(id) {
    const el = $(id);
    return !!(el && getComputedStyle(el).display !== 'none');
  }

  function soilCard(section, nth) {
    closeLabOverlays();
    if (!sampleOpen() || !panelShown('sl_soil_entry')) return null;
    const cards = document.querySelectorAll('#sl_soil_entry .card[data-lab-section="' + section + '"]');
    const card = cards[nth || 0] || null;
    if (!card) return null;
    // On phones a whole test card can be taller than the free area; spotlight the card title instead.
    if (window.innerWidth <= 640) return card.querySelector('.card-title') || card;
    return card;
  }

  const LAB_HUB_FLOW = {
    id: 'soil-agg-hub',
    title: 'Soil & Agg Hub',
    module: 'soillab',
    views: ['labhub'],
    roles: function (role) { return !role || LAB_ROLES.includes(role); },
    steps: [
      {
        id: 'labhub-actions',
        view: 'labhub',
        target: '#labhub-view .hub-actions',
        title: 'Soil & Agg Hub — Open the Lab or Scan Arrival',
        body: 'Start on the **Soil & Agg** hub. Tap **Open lab module** to work the sample queue and enter lab results, or tap **Scan arrival** to log bags as they are delivered to the lab.',
      },
      {
        id: 'labhub-queue',
        view: 'labhub',
        target: ['[data-tour="labhub-queue"]', '#lhub_queue'],
        title: 'Pending Queue',
        body: '**Pending queue** lists the samples waiting for lab testing, oldest first, with the date received. Select a sample to open it in the lab, or tap **Open in Lab** to see the full queue.',
      },
      {
        id: 'labhub-calendar',
        view: 'labhub',
        target: ['#hcal-grid-lab', '#labhub-view .hub-panel:has(#hcal-grid-lab)'],
        title: 'Lab Calendar',
        body: 'The calendar marks **Pending Test** days and notes. Tap a day to see what is due, and use the day\'s note control to leave a note for the lab team.',
      },
      {
        id: 'labhub-arrival',
        view: 'labhub',
        target: '#labhub-view .hub-actions .hub-action-btn:not(.primary)',
        title: 'Scan Arrival',
        body: 'When bags arrive, tap **Scan arrival** and scan each bag\'s QR label. LabTrak records the arrival time, **Date Received**, and who received it.',
      },
    ],
  };

  const SOIL_LAB_FLOW = {
    id: 'soil-agg-lab',
    title: 'Soil & Aggregate Lab',
    module: 'soillab',
    views: ['soillab'],
    roles: function (role) { return !role || LAB_ROLES.includes(role); },
    steps: [
      {
        id: 'sl-queue-header',
        view: 'soillab',
        target: ['#soillab-view .sl-queue-actions', '#soillab-view .sl-queue-panel'],
        title: 'Sample Queue — New Sample, Specs & Sieves, Scan QR',
        body: 'In the **Sample Queue**, tap **+ New sample** to create a lab sample, **Specs & Sieves** to review specification limits and sieve nests, or **Scan QR code** to open a sample from its bag label. Search by test no., contract, or location.',
        reveal: showSoilLab,
      },
      {
        id: 'sl-queue-filters',
        view: 'soillab',
        target: '#soillab-view .sl-filters',
        title: 'Queue Filters — Status, Type & Scope',
        body: 'Under **Status**, choose **Queue** for samples waiting for testing, **Approval** for reports waiting for review, or **Archive** for finished samples. Under **Type**, choose **All**, **Soil**, or **Agg**. Under **Scope**, choose **All** or **Mine**.',
        reveal: showSoilLab,
      },
      {
        id: 'sl-new-soil',
        view: 'soillab',
        target: ['#sl_ns_soil_fields .sl-ns-card', '#sl_ns_soil_fields', '#slNewSampleOverlay .edit-panel'],
        title: 'New Sample — Soil / Geotechnical',
        body: 'Tap **+ New sample** and select **SOIL / GEOTECHNICAL**. Keep the suggested **Test No.** (type it yourself when offline). Complete **Project & contract**, starting with **Contract No.**, then **Material & location**, including **Type & Use of Material**, and **Sampling**. Tap **CREATE SAMPLE**.',
        note: 'Offline, the create button reads **SAVE DRAFT**.',
        reveal: () => openNewSample('soil'),
      },
      {
        id: 'sl-new-agg',
        view: 'soillab',
        target: ['#sl_ns_agg_type_row', '#sl_ns_agg_fields .sl-ns-card', '#slNewSampleOverlay .edit-panel'],
        title: 'New Sample — Coarse Aggregate',
        body: 'For aggregate, select **COARSE AGGREGATE** and choose the **Aggregate Size / Type**. Complete **Material**, including **Size No.** and **Material**, then **Sampling** and **Project & supply**. Tap **CREATE SAMPLE**.',
        reveal: () => openNewSample('aggregate'),
      },
      {
        id: 'sl-open-sample',
        view: 'soillab',
        target: function () {
          closeLabOverlays();
          if (sampleOpen()) return document.querySelector('#sl_lab_content .sl-sample-banner');
          return $('sl_queue_list');
        },
        title: 'Open a Sample',
        body: 'Select the oldest pending sample in the queue, or tap **Scan QR code**. Check the sample banner for the **Test No.**, **Contract**, **Location**, **Material**, and **Date Sampled** before entering results. To print another bag label, tap **Reprint QR slip** beside **HISTORY**.',
        reveal: showSoilEntry,
      },
      {
        id: 'sl-moisture',
        view: 'soillab',
        target: function () { return soilCard('moisture') || $('sl_queue_list'); },
        title: 'Soil — Moisture Content (AASHTO T 265)',
        body: 'Under **Moisture Content (T-265)**, enter **Tin No.**, **Wt. Wet Soil & Tin**, **Wt. Dry Soil & Tin**, and **Wt. Tin (Tare)**. Check the calculated **Moisture**, then tap **Save moisture**.',
        reveal: showSoilEntry,
        fallbackNote: 'Open a soil sample from the queue to enter **Moisture Content (T-265)**.',
      },
      {
        id: 'sl-liquid-limit',
        view: 'soillab',
        target: function () { return soilCard('limits', 0) || $('sl_queue_list'); },
        title: 'Soil — Liquid Limit (AASHTO T 89)',
        body: 'Under **Atterberg Limits — Liquid Limit (T-89)**, pick the method. **Multipoint (Method A)** starts with three trials: for each, enter **Blows for Closure**, **Bottle No.**, and the wet, dry, and tare weights, and use **+ Add trial** for more. LabTrak plots the flow curve and reads the liquid limit at 25 blows. **One-point (Method B)** keeps the single trial with its blow count.',
        reveal: showSoilEntry,
        fallbackNote: 'Open a soil sample from the queue to enter the **Liquid Limit (T-89)**.',
      },
      {
        id: 'sl-plastic-limit',
        view: 'soillab',
        target: function () { return soilCard('limits', 1) || $('sl_queue_list'); },
        title: 'Soil — Plastic Limit (AASHTO T 90)',
        body: 'Under **Atterberg Limits — Plastic Limit (T-90)**, enter the bottle weights for each trial. Use **+ Add trial** to add more trials; the plastic limit is the average of the trials. If the soil cannot be rolled to a 3 mm thread, check **Non-plastic (NP)**. Tap **Save limits**. LabTrak calculates the Plasticity Index.',
        reveal: showSoilEntry,
        fallbackNote: 'Open a soil sample from the queue to enter the **Plastic Limit (T-90)**.',
      },
      {
        id: 'sl-organic',
        view: 'soillab',
        target: function () { return soilCard('organic') || $('sl_queue_list'); },
        title: 'Soil — Organic Content (AASHTO T 267)',
        body: 'If organic content was run, enter **Dish No.**, **Pre-Ignition (Dish+Dry)**, **Post-Ignition (Dish+Ignited)**, and **Dish Tare** under **Organic Content (T-267)**, then save that section.',
        reveal: showSoilEntry,
        fallbackNote: 'Open a soil sample from the queue to enter **Organic Content (T-267)** when it was run.',
      },
      {
        id: 'sl-grain-size',
        view: 'soillab',
        target: function () { return soilCard('grain_size') || $('sl_queue_list'); },
        title: 'Soil — Grain Size, Sieve Analysis (AASHTO T 88)',
        body: 'Under **Grain Size — Sieve Analysis (T-88)**, enter **Wt. of Total Sample (g)** and **Wt. of Wash Sample (g)**, choose the sieve nest, and enter the cumulative weight retained on each sieve. Tap **Save grain size**.',
        reveal: showSoilEntry,
        fallbackNote: 'Open a soil sample from the queue to enter **Grain Size — Sieve Analysis (T-88)**.',
      },
      {
        id: 'sl-agg-sieves',
        view: 'soillab',
        target: function () {
          closeLabOverlays();
          if (sampleOpen() && panelShown('sl_agg_entry')) { const c = document.querySelector('#sl_agg_entry .card'); if (window.innerWidth <= 640 && c) return c.querySelector('.card-title') || c; return c || $('sl_agg_entry'); }
          return $('sl_queue_list');
        },
        title: 'Aggregate — Sieve Weights (AASHTO T 11 & T 27)',
        body: 'For an aggregate sample, filter the queue by **Agg** and open it. Check its **Size No.** and material. Under **Grain Size — Sieve Weights (T-11, T-27)**, enter the weight retained on each sieve and the pan, then tap **Save grain size**. Review the percent passing and the pass or fail result for each sieve.',
        reveal: showSoilEntry,
        fallbackNote: 'Open an aggregate sample (filter the queue by **Agg**) to enter **Grain Size — Sieve Weights (T-11, T-27)**.',
      },
      {
        id: 'sl-report-fields',
        view: 'soillab',
        target: function () {
          closeLabOverlays();
          if (sampleOpen()) { const c = $('sl_entry_chrome'); if (window.innerWidth <= 640 && c) return c.querySelector('.card-title') || c; return c; }
          return $('sl_queue_list');
        },
        title: 'Report Fields',
        body: 'Complete **Report Fields**: **Reported By**, **Reviewed By**, supervisors, **Date Received**, **Date Tested**, **Date Reported**, and **Remarks**.',
        reveal: showSoilEntry,
        fallbackNote: 'Open a sample from the queue to complete **Report Fields**.',
      },
      {
        id: 'sl-generate-report',
        view: 'soillab',
        target: function () {
          closeLabOverlays();
          if (sampleOpen()) return $('sl_analyze_btn') || $('sl_entry_chrome');
          return $('sl_queue_list');
        },
        title: 'Generate Report',
        body: 'Tap **GENERATE REPORT** and review the report (the **LB-44** for soil). For borrow, check the result for the borrow type that was tested. The report then goes to **Approval**.',
        reveal: showSoilEntry,
        fallbackNote: 'Open a sample, complete its test cards and **Report Fields**, then tap **GENERATE REPORT**.',
      },
      {
        id: 'sl-approval',
        view: 'soillab',
        target: ['#sl-filter-approval', '#soillab-view .sl-filters'],
        title: 'Approval — Review, Approve or Reject',
        body: 'Under **Status**, tap **Approval** to see reports waiting for review. Open a report and compare the results with the specification. An approver taps **Approve**, or rejects it with a reason so the technician knows what to correct. Use **History** to see who generated, reviewed, and approved the report.',
        reveal: showSoilLab,
      },
      {
        id: 'sl-specs',
        view: 'soillab',
        target: ['#slSpecMgmtOverlay .edit-panel', '#slSpecMgmtBody'],
        title: 'Specs & Sieves',
        body: 'Tap **Specs & Sieves** above the queue. Choose **Aggregate specs**, **Soil borrow (1001)**, or **Soil sieve nests**, and enter the limits from the current agency specifications. **Save to database** shares the changes; **Save on device** saves them only on this device.',
        roles: SPEC_ROLES,
        reveal: openSpecs,
      },
    ],
  };

  const LAB_ARRIVAL_FLOW = {
    id: 'lab-arrival',
    title: 'Lab Arrival & Scan',
    module: 'labarrival',
    views: ['labarrival', 'scan'],
    roles: function (role) { return !role || ARRIVAL_ROLES.includes(role); },
    steps: [
      {
        id: 'la-scan',
        view: 'labarrival',
        target: ['#la-scanner-box', '#labarrival-view .card'],
        title: 'Lab Arrival — Scan Each Bag',
        body: 'Open **Lab Arrival** and check **Receiving as** and the date. Allow camera access and scan the QR label on each bag. Each scan logs the arrival time and sets **Date Received** on the sample.',
      },
      {
        id: 'la-manual',
        view: 'labarrival',
        target: ['#la_manual_testno', '#labarrival-view .card'],
        title: 'Lab Arrival — Enter a Test No. Manually',
        body: 'If a label will not scan, type the number under **Or enter Test No. manually** and tap **LOG ARRIVAL**.',
      },
      {
        id: 'la-session',
        view: 'labarrival',
        target: '#la_session_log',
        title: 'Lab Arrival — This Session',
        body: 'Review **Recent Arrivals — This Session**, and check **THIS SESSION** and **TODAY (ALL USERS)** counts. **CLEAR LIST** clears only the list on your screen.',
      },
      {
        id: 'la-qr-scan',
        view: 'scan',
        target: ['#scanner-box', '#scan-view .card'],
        title: 'Scan — Open a Record from Its QR Code',
        body: 'Open **Scan**, or **Scan QR code** in the Soil & Agg queue. Point the camera at the QR code on the bag, field card, concrete report, or ticket. LabTrak opens the matching record.',
      },
    ],
  };

  [LAB_HUB_FLOW, SOIL_LAB_FLOW, LAB_ARRIVAL_FLOW].forEach(f => {
    if (root.LabTrakGuide && typeof root.LabTrakGuide.registerFlow === 'function') root.LabTrakGuide.registerFlow(f);
  });

  const FLOW_BUTTONS = {
    'soil-agg-hub': ['btnLabHubGuided'],
    'soil-agg-lab': ['btnSoilLabGuided'],
    'lab-arrival': ['btnLabArrivalGuided'],
  };
  const FLOW_SWITCHES = {
    'soil-agg-hub': 'labHubGuidedModeSwitch',
    'soil-agg-lab': 'soilLabGuidedModeSwitch',
    'lab-arrival': 'labArrivalGuidedModeSwitch',
  };
  const FLOW_CONTROLS = {
    concrete: 'concreteGuidedModeControl',
    'field-control': 'fieldGuidedModeControl',
    'soil-agg-hub': 'labHubGuidedModeControl',
    'soil-agg-lab': 'soilLabGuidedModeControl',
    'lab-arrival': 'labArrivalGuidedModeControl',
  };

  function flowAllowed(flowId) {
    if (!root.LabTrakGuide) return false;
    const flow = root.LabTrakGuide.getFlow(flowId);
    if (!flow) return false;
    return root.LabTrakGuide.filterStepsForUser(flow).length > 0;
  }

  function updateGuidedHelpVisibility() {
    if (typeof document === 'undefined' || !root.LabTrakGuide) return;
    Object.keys(FLOW_CONTROLS).forEach(flowId => {
      const el = document.getElementById(FLOW_CONTROLS[flowId]);
      if (el) el.hidden = !flowAllowed(flowId);
    });
    Object.keys(FLOW_BUTTONS).forEach(flowId => {
      FLOW_BUTTONS[flowId].forEach(id => {
        const btn = document.getElementById(id);
        if (btn) btn.hidden = !flowAllowed(flowId);
      });
    });
    const concBtn = document.getElementById('btnConcreteGuidedTabs');
    if (concBtn) concBtn.hidden = !flowAllowed('concrete');
  }

  function updateSoilGuidedModeUI() {
    if (typeof document === 'undefined' || !root.LabTrakGuide) return;
    Object.keys(FLOW_BUTTONS).forEach(flowId => {
      const on = root.LabTrakGuide.isActive(flowId);
      FLOW_BUTTONS[flowId].forEach(id => {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        const label = btn.querySelector('.guide-toggle-label');
        if (label) label.textContent = on ? 'Guided Mode: ON' : 'Guided Mode';
      });
      const sw = document.getElementById(FLOW_SWITCHES[flowId]);
      if (sw) {
        sw.classList.toggle('on', on);
        sw.setAttribute('aria-checked', on ? 'true' : 'false');
      }
    });
    updateGuidedHelpVisibility();
  }

  function toggleSoilGuidedFlow(flowId) {
    if (!root.LabTrakGuide) return;
    if (!root.LabTrakGuide.isActive(flowId) && !flowAllowed(flowId)) return;
    root.LabTrakGuide.toggle(flowId);
    updateSoilGuidedModeUI();
  }

  function initSoilGuidedMode() {
    if (root.LabTrakGuide && typeof root.LabTrakGuide.onChange === 'function') {
      root.LabTrakGuide.onChange(updateSoilGuidedModeUI);
    }
    updateSoilGuidedModeUI();
  }

  root.SOIL_GUIDED_FLOWS = { LAB_HUB_FLOW, SOIL_LAB_FLOW, LAB_ARRIVAL_FLOW };
  root.toggleSoilGuidedFlow = toggleSoilGuidedFlow;
  root.updateSoilGuidedModeUI = updateSoilGuidedModeUI;
  root.updateGuidedHelpVisibility = updateGuidedHelpVisibility;
  root.initSoilGuidedMode = initSoilGuidedMode;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LAB_HUB_FLOW, SOIL_LAB_FLOW, LAB_ARRIVAL_FLOW };
  }
})(typeof window !== 'undefined' ? window : globalThis);
