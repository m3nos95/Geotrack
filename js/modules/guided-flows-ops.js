/* LabTrak Guided Mode — PR 4 Operations & Field/Lab Module Flows
 * Core Drill, R-18 (Staff & Evaluators), MapTrak & GeoTrak, ConTrak,
 * BoreLog, Approved Sources & SOS, and Handwritten Sheets.
 * Depends on window.LabTrakGuide (js/core/guided-engine.js).
 */
(function (root) {
  'use strict';

  function $(id) {
    return typeof document !== 'undefined' ? document.getElementById(id) : null;
  }

  function isVisible(el) {
    if (!el || typeof window === 'undefined') return false;
    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }

  function isMobile() {
    return typeof window !== 'undefined' && window.innerWidth <= 640;
  }

  function closeSettingsIfOpen() {
    if (typeof window.closeSettingsGroup === 'function') {
      try { window.closeSettingsGroup(); } catch {}
    }
    const setup = $('setupOverlay');
    if (setup && setup.style.display !== 'none') setup.style.display = 'none';
  }

  function r18ClickTab(tabId) {
    const backdrop = $('r18-backdrop');
    if (backdrop && isVisible(backdrop)) {
      try { backdrop.click(); } catch {}
    }
    const btn = document.querySelector('#r18-tab-bar button[data-tab="' + tabId + '"]');
    if (btn) {
      try { btn.click(); } catch {}
    }
  }

  function r18SectionTarget(tabId) {
    const title = document.querySelector('#r18-view-root .r18-page-title, #r18-view-root h1, #r18-view-root .r18-subtabs');
    if (title && isVisible(title)) return title;
    const btn = document.querySelector('#r18-tab-bar button[data-tab="' + tabId + '"]');
    if (btn && isVisible(btn)) return btn;
    const rootEl = $('r18-view-root');
    return (rootEl && isVisible(rootEl)) ? rootEl : null;
  }

  function openFieldHubHandwritten() {
    closeSettingsIfOpen();
    const details = document.querySelector('#fieldhub-view details.hs-sheet-card');
    if (details) details.open = true;
  }

  // ── 1. CORE DRILL ────────────────────────────────────────────────
  const CORE_DRILL_FLOW = {
    id: 'core-drill',
    title: 'Core Drill Guide',
    module: 'coredrill',
    roles: ['core', 'field', 'admin', 'section_admin'],
    steps: [
      {
        id: 'cd-welcome',
        view: 'coredrill',
        reveal: closeSettingsIfOpen,
        target: function () {
          const bar = document.querySelector('#fc_core_state .fc-lib-toolbar');
          if (bar && isVisible(bar)) return bar;
          const line = $('cd_status_line');
          return (line && isVisible(line)) ? line : null;
        },
        title: 'Core Drill Workspace & Status',
        body: 'Core Drill is its own module for pavement core logging—separate from density and lab field events. Check the status bar to confirm whether you are **Online** or logging offline.',
      },
      {
        id: 'cd-header',
        view: 'coredrill',
        target: function () {
          if (isMobile()) {
            const inp = $('fc_cd_coreno');
            if (inp && isVisible(inp)) return inp;
          }
          const grid = document.querySelector('#fc_core_start_card .form-grid');
          if (grid && isVisible(grid)) return grid;
          const card = $('fc_core_start_card');
          return (card && isVisible(card)) ? card : null;
        },
        title: 'Core # & Session Header',
        body: 'Select **Test Category**, confirm the suggested **Core #**, and enter **Contract**, **Technician**, **Road / Route**, and **Date** before opening a session.',
        note: 'End the active core session or scroll up to set a new Core # and session header.',
      },
      {
        id: 'cd-start',
        view: 'coredrill',
        target: function () {
          const btn = document.querySelector('#fc_core_start_card .btn-core-start');
          if (btn && isVisible(btn)) return btn;
          const openCard = $('fc_core_open_card');
          return (openCard && isVisible(openCard)) ? openCard : null;
        },
        title: 'Start or Resume a Core Session',
        body: 'Tap **START CORE DRILL SESSION** to begin logging pavement cores. If you already have an unfinished session, resume it from **Open core sessions**.',
        note: 'A core session is already active; tap End session in the toolbar when you are ready to start a new one.',
      },
      {
        id: 'cd-track',
        view: 'coredrill',
        target: function () {
          const filter = $('fc_core_filter_contract');
          if (filter && isVisible(filter)) return filter;
          const list = $('fc_core_track_list');
          return (list && isVisible(list)) ? list : null;
        },
        title: 'Core Track History & Filters',
        body: 'Under **CORE TRACK**, filter logged core sessions by **Contract** or **Date**, or tap refresh to pull recent sessions from the lab database.',
        note: 'End or scroll past the active session to browse Core Track history by contract or date.',
      },
      {
        id: 'cd-log-form',
        view: 'coredrill',
        target: function () {
          const sub = $('fcsub-core');
          if (!sub || !isVisible(sub)) return null;
          if (isMobile()) {
            const no = $('fc_core_no');
            if (no && isVisible(no)) return no;
          }
          const grid = sub.querySelector('.form-grid');
          return (grid && isVisible(grid)) ? grid : sub;
        },
        title: 'Log Core Thickness, Layer, GPS & Photo',
        body: 'Inside an active session, enter **Core #**, **Contract No.**, **Station**, **Offset / Lane**, **Layer**, **Thickness (in)**, and optional **Hole Depth**. Capture **GPS Coordinates** and tap **TAKE PHOTO** for a compressed core thumbnail.',
        note: 'Start or resume a Core Drill session to open the Core Drill Log form for thickness, layer, GPS, and photo.',
      },
      {
        id: 'cd-save-end',
        view: 'coredrill',
        target: function () {
          const sub = $('fcsub-core');
          if (sub && isVisible(sub)) {
            const saveBtn = sub.querySelector('button[onclick*="fcSaveCore"]');
            if (saveBtn && isVisible(saveBtn)) return saveBtn;
          }
          const endBtn = $('fc_core_end_btn');
          return (endBtn && isVisible(endBtn)) ? endBtn : null;
        },
        title: 'Save Core, Session Map & End Session',
        body: 'Tap **SAVE CORE** to record each pavement core into **CORES THIS SESSION**, use **MAP** to verify the session pins, and tap **End session** in the toolbar when the run is complete.',
        note: 'Once a session is active, tap SAVE CORE for each core, check MAP for pins, and tap End session when finished.',
      },
    ],
  };

  // ── 2. R-18 FOR STAFF & EVALUATORS (EDITABLE SIDE) ──────────────
  const R18_STAFF_FLOW = {
    id: 'r18-staff',
    title: 'R-18 Quality System Guide',
    module: 'r18',
    roles: ['admin', 'section_admin', 'lab', 'field', 'concrete'],
    steps: [
      {
        id: 'r18s-dashboard',
        view: 'r18',
        reveal: function () {
          closeSettingsIfOpen();
          r18ClickTab('dashboard');
        },
        target: function () { return r18SectionTarget('dashboard'); },
        title: 'R-18 Dashboard & Due Items',
        body: 'Start on the **Dashboard** to review past-due and upcoming equipment calibrations, checks, and technician evaluations across your lab.',
      },
      {
        id: 'r18s-inventory',
        view: 'r18',
        reveal: function () { r18ClickTab('inventory'); },
        target: function () { return r18SectionTarget('inventory'); },
        title: 'Lab Equipment / Inventory',
        body: 'Open **Lab Equipment / Inventory** to inspect serial numbers, calibration intervals, and active status, or add and update equipment records.',
      },
      {
        id: 'r18s-procedures',
        view: 'r18',
        reveal: function () { r18ClickTab('procedures'); },
        target: function () { return r18SectionTarget('procedures'); },
        title: 'Equipment Procedures & Calibration',
        body: 'Open **Equipment Procedures** to complete a calibration, standardization, check, or maintenance form and save the record directly to the equipment history.',
      },
      {
        id: 'r18s-history',
        view: 'r18',
        reveal: function () { r18ClickTab('procedure-history'); },
        target: function () { return r18SectionTarget('procedure-history'); },
        title: 'Procedure History',
        body: 'Open **Procedure History** to audit previous calibration, verification, and maintenance entries for any piece of lab equipment.',
      },
      {
        id: 'r18s-training',
        view: 'r18',
        reveal: function () { r18ClickTab('training-evals'); },
        target: function () { return r18SectionTarget('training-evals'); },
        title: 'Training & Method Qualifications',
        body: 'Open **Training & Evals** to check which test methods each technician is currently qualified to perform and spot expiring qualifications early.',
      },
      {
        id: 'r18s-checklists',
        view: 'r18',
        reveal: function () { r18ClickTab('checklists'); },
        target: function () { return r18SectionTarget('checklists'); },
        title: 'Competency Checklists & Sign-Off',
        body: 'In **Checklists**, select the **Technician** and **Method**, then tap **Begin checklist**. Mark each step **Pass**, **Fail** (describe what was missed), or **N/A**, set the **Overall result**, use **Save draft** if unfinished, or **Sign & lock** online so the technician can sign **I have reviewed this evaluation**.',
      },
      {
        id: 'r18s-quality',
        view: 'r18',
        reveal: function () { r18ClickTab('corrective-actions'); },
        target: function () { return r18SectionTarget('corrective-actions'); },
        title: 'Corrective Actions, Complaints & Audits',
        body: 'Log nonconformances under **Corrective Actions** and feedback under **Customer Complaints**. Use the R-18 menu for internal audits, management reviews, external assessments, and PSP reports.',
      },
      {
        id: 'r18s-reports-manage',
        view: 'r18',
        reveal: function () { r18ClickTab('reports'); },
        target: function () { return r18SectionTarget('reports'); },
        title: 'Reports & Manage Lab',
        body: 'Open **Reports** to print or save R-18 summaries. Administrators and section admins use **Manage Lab** (and **+ New Lab** in the sidebar) to maintain labs, checklist templates, and accredited methods.',
      },
    ],
  };

  // ── 3. MAPTRAK & GEOTRAK ─────────────────────────────────────────
  const MAPTRAK_GEOTRAK_FLOW = {
    id: 'maptrak-geotrak',
    title: 'MapTrak & GeoTrak Guide',
    module: 'maptrak',
    roles: ['admin', 'section_admin', 'lab', 'field', 'concrete'],
    steps: [
      {
        id: 'mt-overview',
        view: 'maptrak',
        reveal: closeSettingsIfOpen,
        target: function () {
          const tb = document.querySelector('#maptrakChrome .map-toolbar h3') || document.querySelector('#maptrakChrome .map-toolbar');
          return (tb && isVisible(tb)) ? tb : null;
        },
        title: 'MapTrak Pin Map',
        body: 'MapTrak plots stored field locations, samples, and borings on one map, automatically converting State Plane coordinates to WGS84.',
      },
      {
        id: 'mt-contract-filter',
        view: 'maptrak',
        target: function () {
          const sel = $('maptrakContractFilter');
          return (sel && isVisible(sel)) ? sel : null;
        },
        title: 'Filter Pins by Contract',
        body: 'Choose a contract in the **CONTRACT** dropdown to isolate pins for a single project instead of scanning the entire state.',
      },
      {
        id: 'mt-layers',
        view: 'maptrak',
        target: function () {
          const panel = $('maptrakLayersPanel');
          if (!panel || !isVisible(panel)) return null;
          if (isMobile()) {
            const title = panel.querySelector('.labmap-layers-title');
            if (title && isVisible(title)) return title;
          }
          return panel;
        },
        title: 'Toggle Map Layers',
        body: 'Use **LAYERS** to turn pin types on or off so you can focus on borings, density tests, concrete pours, or core sessions.',
      },
      {
        id: 'mt-export-kml',
        view: 'maptrak',
        target: function () {
          const btn = document.querySelector('#maptrakChrome button[onclick*="maptrakExportKML"]');
          return (btn && isVisible(btn)) ? btn : null;
        },
        title: 'Export KML',
        body: 'Tap **Export KML** to download the currently filtered pins for Google Earth or GIS review.',
      },
      {
        id: 'mt-geotrak-launch',
        view: 'home',
        target: function () {
          const btn = $('home-app-geotrak');
          return (btn && isVisible(btn)) ? btn : null;
        },
        title: 'Open GeoTrak from Home',
        body: 'Open **GeoTrak** from the Home launcher for geotechnical site screening. The tile appears only after an administrator grants access under **Settings → Access**.',
        note: 'GeoTrak appears on Home once an administrator grants you GeoTrak access in Settings → Access.',
      },
      {
        id: 'mt-geotrak-workflow',
        view: 'home',
        target: function () { return null; },
        title: 'GeoTrak Layers, Site Intel & Boring Requests',
        body: 'Inside GeoTrak, accept the disclaimer, tap **Open project folder** for local reference data, toggle **Layers** (borings, wells, hydrography), click the map for **Site Intel**, use **Measure** or draw project limits, and use **Request borings** to prepare a soil boring request sheet. GeoTrak is a screening tool and does not replace field testing.',
      },
    ],
  };

  // ── 4. CONTRAK ───────────────────────────────────────────────────
  const CONTRAK_FLOW = {
    id: 'contrak',
    title: 'ConTrak Guide',
    module: 'home',
    roles: ['admin', 'section_admin'],
    steps: [
      {
        id: 'ct-launch',
        view: 'home',
        reveal: closeSettingsIfOpen,
        target: function () {
          const btn = $('home-app-contrak');
          return (btn && isVisible(btn)) ? btn : null;
        },
        title: 'Open ConTrak from Home',
        body: 'Tap **ConTrak** on Home after signing in to LabTrak. ConTrak saves books and permissions directly to Supabase (**contrak_books** and **contrak_access**) and only opens for users granted access under **Settings → Access**.',
        note: 'The ConTrak tile appears on Home once an administrator grants you access under Settings → Access.',
      },
      {
        id: 'ct-agreements',
        view: 'home',
        target: function () { return null; },
        title: 'Agreements & Available Balance',
        body: 'Select an agreement to review its maximum cap and available balance. Finance users can create a new agreement with its cap, term, and template.',
      },
      {
        id: 'ct-tasks-qp',
        view: 'home',
        target: function () { return null; },
        title: 'Tasks & Quick Proposals (QP)',
        body: 'Open or add a **Task** under the agreement, then add the consultant proposal as a **QP** (Quick Proposal) and confirm the task has enough remaining funds.',
      },
      {
        id: 'ct-ntp-invoices',
        view: 'home',
        target: function () { return null; },
        title: 'NTP Checks & Invoices',
        body: 'Complete all required checks before issuing the **NTP**. As billing arrives, record invoices against the QP and monitor the remaining balance.',
      },
      {
        id: 'ct-close-backup',
        view: 'home',
        target: function () { return null; },
        title: 'Close Out & Export Backup',
        body: 'Close the **QP** when work wraps up to return unspent funds to the task, then close the **Task**. Use **Backup** anytime to export a local copy of your Supabase-backed books.',
      },
    ],
  };

  // ── 5. BORELOG (launched from main app without altering BORELOG_BUILD) ──
  const BORELOG_FLOW = {
    id: 'borelog',
    title: 'BoreLog Guide',
    module: 'labhub',
    roles: ['lab', 'admin', 'section_admin'],
    steps: [
      {
        id: 'bl-launch',
        view: 'labhub',
        reveal: closeSettingsIfOpen,
        target: function () {
          const card = $('tour-borelog-card');
          return (card && isVisible(card)) ? card : null;
        },
        title: 'Open BoreLog from Soil & Agg',
        body: 'On the **Soil & Agg** hub, tap the **BoreLog** launch card to open the boring log and .GEO import workspace in its own tab.',
      },
      {
        id: 'bl-project',
        view: 'labhub',
        target: function () { return null; },
        title: 'Create a Project or Import .GEO',
        body: 'Inside BoreLog, tap **+ New project** or open an existing project. To bring in existing GeoSystem data, tap **Import .GEO**.',
      },
      {
        id: 'bl-boring-samples',
        view: 'labhub',
        target: function () { return null; },
        title: 'Add Borings & Depth Intervals',
        body: 'Tap **+ New boring** and enter the boring number, location, and surface elevation. Then tap **+ Add sample** for each depth interval with sample type and soil description.',
      },
      {
        id: 'bl-classify',
        view: 'labhub',
        target: function () { return null; },
        title: 'Grain Size, Atterberg & Classifications',
        body: 'Enter grain size and Atterberg limits for each tested sample, then verify the calculated **AASHTO M 145** and **USCS** classifications.',
      },
      {
        id: 'bl-print-archive',
        view: 'labhub',
        target: function () { return null; },
        title: 'Plan/Profile, Print & Archive',
        body: 'Review the **Plan** and **Profile** views, print the boring log or **Pole Base Report**, and archive finished projects (**View archive** restores them). Remember that deleting a boring also deletes its samples.',
      },
    ],
  };

  // ── 6. APPROVED SOURCES & SOURCE OF SUPPLY (SOS) ────────────────
  const SOURCES_SOS_FLOW = {
    id: 'sources-sos',
    title: 'Approved Sources & SOS Guide',
    module: 'appsources',
    roles: ['admin', 'section_admin', 'lab', 'field', 'concrete'],
    steps: [
      {
        id: 'src-search',
        view: 'appsources',
        reveal: closeSettingsIfOpen,
        target: function () {
          const inp = $('src-search');
          return (inp && isVisible(inp)) ? inp : null;
        },
        title: 'Search Approved Sources',
        body: 'Use the search box in **Approved Sources** to find a stockpile, quarry, or borrow source by name.',
      },
      {
        id: 'src-filters',
        view: 'appsources',
        target: function () {
          const st = $('src-filter-status');
          if (st && isVisible(st)) return st;
          const mat = $('src-filter-mat');
          return (mat && isVisible(mat)) ? mat : null;
        },
        title: 'Filter by Material & Approval Status',
        body: 'Filter by **Material** or **Status** (**Approved**, **Expiring Soon**, **Expired**, **Failed**) to spot sources that need fresh sampling before they lapse.',
      },
      {
        id: 'src-chart-edit',
        view: 'appsources',
        target: function () {
          const addBtn = document.querySelector('#appsources-view button[onclick*="srcOpenAddStockpile"]');
          if (addBtn && isVisible(addBtn)) return addBtn;
          const matBtn = document.querySelector('#appsources-view button[onclick*="srcManageMaterials"]');
          return (matBtn && isVisible(matBtn)) ? matBtn : null;
        },
        title: 'Update Chart Cells, Sources & Materials',
        body: 'Tap any cell in the approval chart to enter sample date, sample number, approval status, and notes. Use **+ Add Source** or **Materials** to add a missing stockpile or material column.',
      },
      {
        id: 'src-sos-open',
        view: 'appsources',
        target: function () {
          const btn = document.querySelector('#appsources-view button[onclick*="openSourceOfSupply"]');
          return (btn && isVisible(btn)) ? btn : null;
        },
        title: 'Open Source of Supply (SOS)',
        body: 'Tap **OPEN SOURCE OF SUPPLY APP** to launch the separate Source of Supply letter tool for contract material approvals.',
      },
      {
        id: 'src-sos-letter',
        view: 'appsources',
        target: function () { return null; },
        title: 'Create or Revise an SOS Letter',
        body: 'In Source of Supply, tap **New letter** (or open a saved letter and tap **+ New Revision**), pick the contract and contractor details, and add each item, source, and spec—or load items from parsed intake.',
      },
      {
        id: 'src-sos-file',
        view: 'appsources',
        target: function () { return null; },
        title: 'Print, Export & File on Project',
        body: 'Check the letter text and signature, use **Print / PDF** or **Export .doc**, and tap **File on project** so the Project Manager can read the filed letter directly in their contract packet.',
      },
    ],
  };

  // ── 7. HANDWRITTEN SHEETS ────────────────────────────────────────
  const HANDWRITTEN_SHEETS_FLOW = {
    id: 'handwritten-sheets',
    title: 'Handwritten Sheets Guide',
    module: 'fieldhub',
    roles: ['field', 'concrete', 'lab', 'admin', 'section_admin'],
    steps: [
      {
        id: 'hw-where',
        view: 'fieldhub',
        reveal: openFieldHubHandwritten,
        target: function () {
          const title = document.querySelector('#fieldhub-view details.hs-sheet-card .hub-panel-title');
          if (title && isVisible(title)) return title;
          const sum = document.querySelector('#fieldhub-view details.hs-sheet-card summary');
          return (sum && isVisible(sum)) ? sum : null;
        },
        title: 'Open Handwritten Sheets',
        body: 'Expand **Handwritten sheets** on the Field Control hub for soil and aggregate forms, or open **Extras → Handwritten sheet** inside Concrete Intake for pour sheets.',
      },
      {
        id: 'hw-print',
        view: 'fieldhub',
        reveal: openFieldHubHandwritten,
        target: function () {
          const btn = document.querySelector('#fieldhub-view details.hs-sheet-card button[onclick*="hsPrintSheet"]');
          return (btn && isVisible(btn)) ? btn : null;
        },
        title: 'Print the Matching Sheet',
        body: 'Print the soil or aggregate sheet—each sheet includes contract and sample number boxes plus only the fields that type uses. Write **one value clearly in each box**.',
      },
      {
        id: 'hw-photo',
        view: 'fieldhub',
        reveal: openFieldHubHandwritten,
        target: function () {
          const btn = document.querySelector('#fieldhub-view details.hs-sheet-card button[onclick*="hsPhotograph"]');
          return (btn && isVisible(btn)) ? btn : null;
        },
        title: 'Photograph the Completed Sheet',
        body: 'Tap **Photograph** on the matching sheet row and capture a flat, well-lit photo so LabTrak can run photo-to-text extraction.',
      },
      {
        id: 'hw-review',
        view: 'fieldhub',
        target: function () { return null; },
        title: 'Check Every Extracted Value',
        body: 'Review every field LabTrak read on the confirmation screen against your paper sheet. Known contracts, sources, and technicians are scored against the Report Glossary—fix any misread boxes right away.',
      },
      {
        id: 'hw-confirm',
        view: 'fieldhub',
        target: function () { return null; },
        title: 'Confirm Before Saving',
        body: 'Tap **Confirm** to save the record into LabTrak. Nothing becomes a saved sample or pour until you explicitly confirm the read.',
      },
    ],
  };

  const OPS_FLOWS = [
    CORE_DRILL_FLOW,
    R18_STAFF_FLOW,
    MAPTRAK_GEOTRAK_FLOW,
    CONTRAK_FLOW,
    BORELOG_FLOW,
    SOURCES_SOS_FLOW,
    HANDWRITTEN_SHEETS_FLOW,
  ];

  OPS_FLOWS.forEach(function (f) {
    if (root.LabTrakGuide && typeof root.LabTrakGuide.registerFlow === 'function') {
      root.LabTrakGuide.registerFlow(f);
    }
  });

  root.OPS_GUIDED_FLOWS = {
    CORE_DRILL_FLOW,
    R18_STAFF_FLOW,
    MAPTRAK_GEOTRAK_FLOW,
    CONTRAK_FLOW,
    BORELOG_FLOW,
    SOURCES_SOS_FLOW,
    HANDWRITTEN_SHEETS_FLOW,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.OPS_GUIDED_FLOWS;
  }
})(typeof window !== 'undefined' ? window : globalThis);
