(function (root) {
  'use strict';

  // ── Read-only reveal helpers (never save, approve, reject, or delete) ──
  function closeSoilOverlays() {
    ['slNewSampleOverlay', 'slSpecMgmtOverlay'].forEach(id => {
      const el = typeof document !== 'undefined' && document.getElementById(id);
      if (el) el.classList.remove('open');
    });
  }

  function openConcreteTab(tab) {
    closeSoilOverlays();
    if (typeof window.switchConcreteTab !== 'function') return;
    const supplier = window.currentUser && window.currentUser.role === 'supplier';
    if (supplier) return;
    const cur = typeof window.activeConcSubTab !== 'undefined' ? window.activeConcSubTab : '';
    // Only switch when needed: switching tabs closes any open set, break sheet, or report.
    if (cur !== tab) window.switchConcreteTab(tab, { skipHistory: true });
  }

  function openIntake() { openConcreteTab('intake'); }

  function setMaterialsOpen(open) {
    const body = document.getElementById('ci_materials_body');
    const hdr = document.getElementById('ci_materials_toggle');
    if (!body) return;
    const hidden = body.style.display === 'none' || getComputedStyle(body).display === 'none';
    if (open && hidden) {
      body.style.display = '';
      const arrow = hdr && hdr.querySelector('.toggle-arrow');
      if (arrow) arrow.textContent = '▾';
    } else if (!open && !hidden) {
      body.style.display = 'none';
      const arrow = hdr && hdr.querySelector('.toggle-arrow');
      if (arrow) arrow.textContent = '›';
    }
  }

  function revealExtras() {
    openIntake();
    setMaterialsOpen(false);
  }

  function revealMaterials() {
    openIntake();
    setMaterialsOpen(true);
  }

  function isOpen(id) {
    const el = document.getElementById(id);
    return !!(el && el.classList.contains('open'));
  }

  const CONCRETE_ROLES = ['concrete', 'admin', 'section_admin', 'superadmin'];

  const CONCRETE_FLOW = {
    id: 'concrete',
    title: 'Concrete',
    module: 'concrete',
    views: ['conchub', 'concrete'],
    roles: function (role) {
      if (!role) return true;
      return CONCRETE_ROLES.includes(role);
    },
    steps: [
      {
        id: 'conc-hub-kpis',
        view: 'conchub',
        target: ['#conchub-view .hub-kpi-row', '[data-guide="conchub-home"]'],
        title: 'Concrete Hub — Check Today\'s Breaks',
        body: 'Start on the **Concrete** hub. The four cards show **Active Sets**, **Breaks Today**, **Breaks This Week**, and **Overdue**. Clear any **Overdue** breaks first so cylinders are tested on time.',
      },
      {
        id: 'conc-hub-actions',
        view: 'conchub',
        target: ['[data-guide="conchub-actions"]', '[data-guide="new-pour"]'],
        title: 'New Pour & Weather',
        body: 'Tap **New pour** to open **Intake** and cast a new cylinder set (AASHTO T 23). Tap **Weather** to check curing conditions — temperature, humidity, wind, and the radar.',
      },
      {
        id: 'conc-hub-mixes',
        view: 'conchub',
        target: '#chub_mix_panel',
        title: 'Mix Designs Summary',
        body: 'The **Mix designs** bar shows how many designs are pending, approved, or sent back. Tap it to open **Mixes**. Only an **approved** mix should be selected on a pour.',
      },
      {
        id: 'conc-hub-breaks',
        view: 'conchub',
        target: ['#chub_breaks', '#chub_breaks'],
        title: 'Upcoming Breaks — Grouped by Set & Age',
        body: '**Upcoming Breaks** groups cylinders by set and break age, with colored badges for overdue, due today, and upcoming. Tap **Breaks** to open the full Breaks queue.',
        fallbackNote: 'When sets are waiting to break, **Upcoming Breaks** lists them grouped by set and age with colored badges.',
      },
      {
        id: 'conc-tabs',
        view: 'concrete',
        target: '[data-guide="concrete-tabs"]',
        title: 'Concrete Tabs — Intake → Mixes → Log → Breaks → Report',
        body: 'Inside Concrete the tabs run in workflow order: **Intake** (cast a set) → **Mixes** (mix designs and **Companies**) → **Log** (find sets) → **Breaks** (test cylinders) → **Report** (DMP-15 / DMF-13).',
        reveal: openIntake,
      },
      {
        id: 'conc-intake-job',
        view: 'concrete',
        target: ['[data-guide="intake-job"] .concrete-section-hdr', '[data-guide="intake-job"]'],
        title: 'Intake — Job Info',
        body: 'In **Job info**, enter **Contract No.** first — the contractor and project details fill in for you. Check **Concrete Supplier** and **Pour Location / Structure**, then select an approved design under **Mix Design / Class** (or tap **+ Or type a custom mix**).',
        reveal: openIntake,
      },
      {
        id: 'conc-intake-cast',
        view: 'concrete',
        target: ['[data-guide="intake-gps"]', '[data-guide="intake-job"]'],
        title: 'Intake — Cast Date, Ticket & GPS',
        body: 'Check **Cast Date** and **Cast Time**, and enter **Truck / Load No.**, **Ticket No.**, **Sampled By**, and **Technician No.** Tap the location button beside **GPS Coordinates** so the set shows on the project map.',
        reveal: openIntake,
      },
      {
        id: 'conc-intake-fresh',
        view: 'concrete',
        target: ['[data-guide="intake-fresh"]', '#csub-intake .concrete-section-card:nth-of-type(2)'],
        title: 'Intake — Fresh Concrete Tests',
        body: 'In **Fresh concrete**, enter **Slump (T-119)**, **Air Content (T-152)**, **Unit Weight (T-121)**, **Concrete Temperature (T-309)**, and **Ambient temp (°F)** from your field tests. Leave a test blank only if it was not run.',
        note: 'Sample the concrete per AASHTO R 60 before running the fresh tests and casting cylinders.',
        reveal: openIntake,
      },
      {
        id: 'conc-intake-cylinders',
        view: 'concrete',
        target: ['[data-guide="intake-cylinders"] .concrete-section-hdr', '[data-guide="intake-cylinders"]'],
        title: 'Intake — Cylinders (AASHTO T 23)',
        body: 'In the **Making Cylinders (T-23)** card, select the **Cylinder Diameter** (4-inch standard or 6-inch) and check **Required f\'c (psi)** from the mix design. Under **How many to break**, set the number of cylinders for each age — typically 2 at 7 days and 2 at 28 days. Use **+ Add a break age** for other ages.',
        note: 'Cast, cure, and transport the cylinders per AASHTO T 23.',
        reveal: openIntake,
      },
      {
        id: 'conc-intake-extras',
        view: 'concrete',
        target: ['[data-guide="intake-extras"]', '#ci_remarks'],
        title: 'Intake — Extras (Optional)',
        body: 'Open **Extras** only if you need it. Add **Remarks** about placement, weather, or admixtures. **DMP-15 / DMF-13 Extended Fields** and the **Handwritten sheet** start collapsed.',
        reveal: revealExtras,
      },
      {
        id: 'conc-intake-materials',
        view: 'concrete',
        target: ['#ci_materials_toggle', '#ci_materials_body'],
        title: 'Extras — DMP-15 / DMF-13 Extended Fields',
        body: 'If the DMP-15 / DMF-13 needs them, open **DMP-15 / DMF-13 Extended Fields**. Check that the cement brands and **%** (totaling 100), admixtures, **AEA**, **Water Source**, and aggregates match the approved mix design. To use a paper sheet instead, open **Handwritten sheet** and tap **Print sheet**.',
        reveal: revealMaterials,
      },
      {
        id: 'conc-intake-create',
        view: 'concrete',
        target: ['[data-guide="intake-create"]', '#ci_submit_btn'],
        title: 'Create Set & Log Cylinders',
        body: 'When the pour is entered, tap **Create set & log cylinders**. LabTrak saves the set and builds the break schedule for every cylinder.',
        note: 'Offline, this button reads **SAVE DRAFT**. The set stays under **Waiting to push** until the device reconnects.',
        reveal: revealExtras,
      },
      {
        id: 'conc-mixes',
        view: 'concrete',
        target: ['#md-status-chips', '#csub-mixes .concrete-split-list'],
        title: 'Mixes — Status Pills',
        body: 'Open **Mixes**. Use the status pills **All**, **Pending**, **Approved**, and **Sent back**, or search by supplier, product, class, or plant. Select a mix to review its materials on the right. Tap **+** to submit a new mix design.',
        reveal: () => openConcreteTab('mixes'),
      },
      {
        id: 'conc-companies',
        view: 'concrete',
        target: ['#supplierProfileDirectory .concrete-split-list', '#supplierProfileDirectory', '#csub-company .mix-phone-head'],
        title: 'Mixes — Companies',
        body: 'On **Mixes**, tap **Companies** to open the supplier plant directory. Search for a plant and select it to check its address, phone, email, primary contact, and logo. Tap **‹ Back to Mix designs** to return.',
        reveal: () => openConcreteTab('company'),
        fallbackNote: 'Tap **Companies** at the top of **Mixes** to open the supplier plant directory.',
      },
      {
        id: 'conc-log',
        view: 'concrete',
        target: ['#csub-log .concrete-split-list', '[data-guide="cylinder-log"]'],
        title: 'Log — Find a Set',
        body: 'Open **Log**. Search by set, contract, or location, or filter with **All**, **Active**, and **Complete**. Select a set to open it.',
        reveal: () => openConcreteTab('log'),
      },
      {
        id: 'conc-log-detail',
        view: 'concrete',
        target: ['#concreteSetSheet.open', '#csub-log .concrete-split-detail', '#csub-log .concrete-split-list'],
        title: 'Log — Set Detail',
        body: 'On desktop the set opens on the right. Review its pour details, fresh concrete tests, cylinders, and break results, then open its report from there.',
        reveal: () => openConcreteTab('log'),
        fallbackNote: 'Select a set in the **Cylinder log** to see its pour details, cylinders, and break results.',
      },
      {
        id: 'conc-breaks-queue',
        view: 'concrete',
        target: ['#csched-summary', '#cbreak-chips', '#csub-break .concrete-split-list'],
        title: 'Breaks — Overdue, Today & Upcoming',
        body: 'Open **Breaks**. Tap the **Overdue**, **Today**, or **Upcoming** card, or use the filter pills (**All**, **Overdue**, **Today**, **Upcoming**), to see which cylinders are due.',
        reveal: () => openConcreteTab('break'),
      },
      {
        id: 'conc-breaks-groups',
        view: 'concrete',
        target: ['#break-queue', '#csub-break .concrete-split-list'],
        title: 'Breaks — Grouped Set & Age Rows',
        body: 'The queue groups cylinders by set and break age. Select a set-and-age row to open **Record break** for that group.',
        reveal: () => openConcreteTab('break'),
      },
      {
        id: 'conc-break-record',
        view: 'concrete',
        target: function () {
          const sheet = document.getElementById('breakSheet');
          if (sheet && sheet.classList.contains('open')) return sheet.querySelector('.mix-sheet-inner') || sheet;
          const detail = document.querySelector('#csub-break .concrete-split-detail .concrete-detail-empty');
          return detail || document.getElementById('break-queue');
        },
        title: 'Record Break (AASHTO T 22)',
        body: 'In **Record break**, check the cylinder, **Break Date**, and **Actual Diameter (in)**. Enter **Load Applied (lbf)** from the testing machine and select the **Fracture Pattern (AASHTO T 22)** from the list or the picture picker. Check **Compressive Strength (psi)**, enter **Broken By (Tech)**, and tap **Record break**.',
        reveal: () => openConcreteTab('break'),
        fallbackNote: 'Select a set-and-age row in the Breaks queue to open **Record break**.',
      },
      {
        id: 'conc-break-pills',
        view: 'concrete',
        target: function () {
          const pills = document.getElementById('cb-cyl-pills');
          if (pills && pills.children.length) return pills;
          const sheet = document.getElementById('breakSheet');
          if (sheet && sheet.classList.contains('open')) return sheet.querySelector('.mix-sheet-inner') || sheet;
          return document.querySelector('#csub-break .concrete-split-detail .concrete-detail-empty') || document.getElementById('break-queue');
        },
        title: 'Next Cylinder — Switcher Pills',
        body: 'After recording a break, select the next cylinder pill at the top of **Record break**, such as **Cyl C**, and repeat until every cylinder in the group is broken.',
        reveal: () => openConcreteTab('break'),
        fallbackNote: 'With a break group open, the cylinder pills (such as **Cyl C**) at the top of **Record break** switch between cylinders.',
      },
      {
        id: 'conc-report',
        view: 'concrete',
        target: ['#csub-report .concrete-split-list', '[data-guide="concrete-report"]'],
        title: 'Report — Select a Set',
        body: 'Open **Report** and search for the set. Select it to preview the **DMP-15** and **DMF-13** reports.',
        reveal: () => openConcreteTab('report'),
      },
      {
        id: 'conc-report-approve',
        view: 'concrete',
        target: function () {
          const sheet = document.getElementById('reportSheet');
          if (sheet && sheet.classList.contains('open')) return sheet.querySelector('.report-toolbar') || sheet;
          return document.querySelector('#csub-report .concrete-split-detail .concrete-detail-empty') || document.querySelector('#csub-report .concrete-split-list');
        },
        title: 'Report — Approve & Print',
        body: 'Review the report and check its approval status. An approver taps **Approve** or **Reject** — approval releases the break results to the supplier. Tap **Print / Save PDF** to print or save the report.',
        reveal: () => openConcreteTab('report'),
        fallbackNote: 'Select a set on **Report** to preview it, approve or reject it, and tap **Print / Save PDF**.',
      },
    ],
  };

  if (root.LabTrakGuide && typeof root.LabTrakGuide.registerFlow === 'function') {
    root.LabTrakGuide.registerFlow(CONCRETE_FLOW);
  }

  function isConcreteGuidedMode() {
    return !!(root.LabTrakGuide && root.LabTrakGuide.isActive('concrete'));
  }

  function updateConcreteGuidedModeUI() {
    if (typeof document === 'undefined') return;
    const on = isConcreteGuidedMode();
    const sw = document.getElementById('concreteGuidedModeSwitch');
    if (sw) {
      sw.classList.toggle('on', on);
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
      sw.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    ['btnConcreteGuidedHub', 'btnConcreteGuidedTabs'].forEach(id => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      const label = btn.querySelector('.guide-toggle-label');
      if (label) label.textContent = on ? 'Guided Mode: ON' : 'Guided Mode';
    });
    if (typeof root.updateGuidedHelpVisibility === 'function') root.updateGuidedHelpVisibility();
  }

  function setConcreteGuidedMode(on, opts) {
    if (!root.LabTrakGuide) return;
    if (on) root.LabTrakGuide.start('concrete', opts || {});
    else if (root.LabTrakGuide.isActive('concrete')) root.LabTrakGuide.stop();
    updateConcreteGuidedModeUI();
  }

  function toggleConcreteGuidedMode() {
    if (!root.LabTrakGuide) return;
    root.LabTrakGuide.toggle('concrete');
    updateConcreteGuidedModeUI();
  }

  function concreteGuideNext() { if (root.LabTrakGuide) root.LabTrakGuide.next(); }
  function concreteGuidePrev() { if (root.LabTrakGuide) root.LabTrakGuide.prev(); }

  function concreteGuideOnViewChange() {
    updateConcreteGuidedModeUI();
    if (isConcreteGuidedMode()) root.LabTrakGuide.refresh();
  }

  // Advance only after a successful saved action (set created, break recorded) — never on tab switches.
  function concreteGuideAdvanceTo(stepId) {
    if (!isConcreteGuidedMode()) return;
    const alias = { log: 'conc-log', report: 'conc-report' };
    const resolved = alias[stepId] || stepId;
    const st = root.LabTrakGuide.getState();
    const flow = root.LabTrakGuide.getFlow('concrete');
    if (!flow) return;
    const steps = st.steps || flow.steps;
    const targetIdx = steps.findIndex(s => s.id === resolved);
    if (targetIdx > st.stepIndex) root.LabTrakGuide.goToStep(resolved);
  }

  function initConcreteGuidedMode() {
    if (root.LabTrakGuide && typeof root.LabTrakGuide.onChange === 'function') {
      root.LabTrakGuide.onChange(updateConcreteGuidedModeUI);
    }
    updateConcreteGuidedModeUI();
  }

  root.CONCRETE_GUIDED_FLOW = CONCRETE_FLOW;
  root.isConcreteGuidedMode = isConcreteGuidedMode;
  root.setConcreteGuidedMode = setConcreteGuidedMode;
  root.toggleConcreteGuidedMode = toggleConcreteGuidedMode;
  root.concreteGuideNext = concreteGuideNext;
  root.concreteGuidePrev = concreteGuidePrev;
  root.concreteGuideOnViewChange = concreteGuideOnViewChange;
  root.concreteGuideAdvanceTo = concreteGuideAdvanceTo;
  root.updateConcreteGuidedModeUI = updateConcreteGuidedModeUI;
  root.initConcreteGuidedMode = initConcreteGuidedMode;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CONCRETE_FLOW };
  }
})(typeof window !== 'undefined' ? window : globalThis);
