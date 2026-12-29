(function (root) {
  'use strict';

  function $(id) { return typeof document !== 'undefined' ? document.getElementById(id) : null; }

  function isVisible(el) {
    if (!el || typeof getComputedStyle !== 'function') return false;
    if (el.hidden) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  // ── SUPPLIER PORTAL FLOW ────────────────────────────────────────
  function spTab(tab) {
    if (typeof window.switchConcreteTab === 'function') window.switchConcreteTab(tab);
  }

  function spOpenMixForm() {
    spTab('mixes');
    const form = $('mixDesignFormCard');
    if (form && !form.classList.contains('open') && typeof window.openMixDesignForm === 'function') {
      window.openMixDesignForm();
    }
  }

  const SUPPLIER_PORTAL_FLOW = {
    id: 'supplier-portal',
    title: 'Supplier Portal',
    module: 'supplier',
    views: ['concrete'],
    roles: function (role) { return role === 'supplier'; },
    steps: [
      {
        id: 'sp-home',
        view: 'concrete',
        reveal: function () { spTab('portal'); },
        target: ['#csub-portal .sp-hello', '#supplierPortalRoot'],
        title: 'Supplier Portal Home',
        body: 'Welcome to the **Supplier portal**. Your Home screen brings together your **Company profile**, **Mixes**, released **Break results and reports**, and **E-tickets** in one place.',
      },
      {
        id: 'sp-company-card',
        view: 'concrete',
        reveal: function () { spTab('portal'); },
        target: function () {
          const card = $('spCompany');
          if (!card || !isVisible(card)) return null;
          if (window.innerWidth <= 640) return card.querySelector('.sp-sec-head, h2, h3') || card;
          return card;
        },
        title: 'Company Profile Card',
        body: 'Review the plant contact details the lab uses on your mixes and approval sheets. Tap **Edit** on this card whenever your contact info or plant logo changes.',
      },
      {
        id: 'sp-company-form',
        view: 'concrete',
        reveal: function () { spTab('company'); },
        target: ['#csub-company .mix-phone-head', '#sp_company', '#supplierProfileForm'],
        title: 'Edit Company Profile & Plant Logo',
        body: 'Enter **Company name**, **Address**, **Phone**, **Best email**, and **Primary contact**. Upload your plant logo so it prints on official approved mix sheets, then tap **Save company profile**.',
      },
      {
        id: 'sp-mixes-card',
        view: 'concrete',
        reveal: function () { spTab('portal'); },
        target: function () {
          const card = $('spMixes');
          if (!card || !isVisible(card)) return null;
          if (window.innerWidth <= 640) return card.querySelector('.sp-sec-head, h2, h3') || card;
          return card;
        },
        title: 'Mixes Status & Submit Mix',
        body: 'Check how many mixes are **Approved**, **Pending**, or **Sent back**. Tap **Submit mix** here—or open the **Mixes** tab—to submit a new mix design for lab review.',
      },
      {
        id: 'sp-submit-mix',
        view: 'concrete',
        reveal: spOpenMixForm,
        target: function () {
          const title = $('mixDesignFormTitle');
          if (window.innerWidth <= 640 && title && isVisible(title)) return title;
          const grid = document.querySelector('#mixDesignFormCard .form-grid.three');
          return (grid && isVisible(grid)) ? grid : title;
        },
        title: 'Submit or Correct a Mix Design',
        body: 'Enter **Mix name**, **Class**, **Required f\'c (psi)**, **Cement (SKS/CY)**, **Plant**, cement percentages (totaling **100%**), admixtures, **AEA**, water, and aggregates, then tap **Submit for approval**. If a mix is **Sent back**, read the review note, tap **Edit**, make the fix, and resubmit.',
      },
      {
        id: 'sp-approved',
        view: 'concrete',
        reveal: function () { spTab('approved'); },
        target: ['#csub-approved .mix-phone-head', '#approved-mix-search', '#csub-approved'],
        title: 'Approved Mixes & Approval Sheets',
        body: 'Open **Approved** to see mixes cleared for use on e-tickets. Select any approved mix and tap **View approval** to print or save the official approval sheet.',
      },
      {
        id: 'sp-tickets-form',
        view: 'concrete',
        reveal: function () { spTab('tickets'); },
        target: ['#ltIssueDigitalBtn', '#ltDigitalForm', '#csub-tickets'],
        title: 'Issue an E-Ticket & Driver QR',
        body: 'Open **Tickets**, pick **Concrete**, **Asphalt**, or **Aggregate**, enter the ticket, contract, plant, load/truck, and approved **Mix Design ID** (or tons), then tap **Issue e-ticket**. Use **QR / print** for the driver.',
      },
      {
        id: 'sp-tickets-tools',
        view: 'concrete',
        reveal: function () { spTab('tickets'); },
        target: ['#ltUploadBtn', '#ltExportBtn', '#ltTicketList'],
        title: 'Import, Export, Re-Check & Void',
        body: 'Use **Upload photo / PDF / CSV / JSON** to import tickets (review the preview and tap **Confirm good rows**), or **Export JSON / CSV** to download records. On a **Blocked** ticket, tap **Re-check mix** after the lab approves the mix; to cancel an unreceived ticket, tap **Void** and enter the reason.',
      },
      {
        id: 'sp-breaks',
        view: 'concrete',
        reveal: function () { spTab('portal'); },
        target: function () {
          const card = $('spBreaks');
          if (!card || !isVisible(card)) return null;
          if (window.innerWidth <= 640) return card.querySelector('.sp-sec-head, h2, h3') || card;
          return card;
        },
        title: 'Break Results & Reports',
        body: 'Cylinder break results appear here automatically after the lab approves and releases the lab report. Tap **Report** on any released set to **Print / Save PDF** or **Download CSV**.',
      },
    ],
  };

  // ── PM PORTAL FLOW (read-only) ──────────────────────────────────
  function pmOpenFirstProject() {
    const box = $('pmProjectDetail');
    if (box && isVisible(box) && box.innerHTML.trim()) return;
    try {
      const list = (typeof allProjects !== 'undefined' && Array.isArray(allProjects) && allProjects.length)
        ? allProjects
        : (Array.isArray(window.allProjects) ? window.allProjects : []);
      if (typeof openPmProject === 'function' && list.length > 0) {
        return openPmProject(list[0].id);
      }
    } catch {}
    const card = document.querySelector('#projectsGrid [onclick*="openPmProject"], #projectsGrid .project-card, #projectsGrid .proj-card');
    if (card) {
      try { card.click(); } catch {}
    }
    return null;
  }

  function pmSectionHeading(label) {
    const box = $('pmProjectDetail');
    if (!box || !isVisible(box)) return null;
    const divs = box.querySelectorAll('div');
    const want = String(label || '').toLowerCase();
    for (let i = 0; i < divs.length; i++) {
      const txt = (divs[i].textContent || '').trim().toLowerCase();
      if (txt === want && divs[i].children.length === 0 && isVisible(divs[i])) {
        return divs[i];
      }
    }
    return box.querySelector('.card-title') || box;
  }

  const PM_PORTAL_FLOW = {
    id: 'pm-portal',
    title: 'PM Portal',
    module: 'projects',
    views: ['projects', 'report'],
    roles: function (role) { return role === 'pm'; },
    steps: [
      {
        id: 'pm-header',
        view: 'projects',
        target: ['#projects-view [data-tour="projects-header"]', '#projViewTitle'],
        title: 'Your Projects (Read-Only Portal)',
        body: '**Your projects** lists every contract where you are named **Project Manager**. This portal is read-only—if a contract is missing, contact Materials & Research to link it to your LabTrak ID.',
      },
      {
        id: 'pm-cards',
        view: 'projects',
        target: function () {
          const card = document.querySelector('#projectsGrid .project-card');
          if (card && isVisible(card)) return card;
          return $('projectsGrid');
        },
        title: 'Project Cards & Sample Counts',
        body: 'Check the total, pending, and complete sample counts on each project card. Tap any project card to open its full contract packet below.',
      },
      {
        id: 'pm-packet',
        view: 'projects',
        reveal: pmOpenFirstProject,
        target: function () {
          const box = $('pmProjectDetail');
          if (!box || !isVisible(box)) return null;
          return box.querySelector('.card-title') || box;
        },
        title: 'Contract Packet Overview',
        body: 'Opening a project displays four sections for that contract: **Source letters**, **Samples**, **Field tests**, and **Concrete** cylinder sets.',
        note: 'Tap any project card above to open its Source letters, Samples, Field tests, and Concrete sets.',
      },
      {
        id: 'pm-letters-samples',
        view: 'projects',
        reveal: pmOpenFirstProject,
        target: function () {
          return pmSectionHeading('Source letters') || pmSectionHeading('Samples');
        },
        title: 'Source Letters & Completed Lab Reports',
        body: 'Under **Source letters**, tap **View letter** to read the filed letter. Under **Samples**, tap **View report** to open a completed lab report—samples still in testing show their current status.',
        note: 'Open a project card to view its filed Source letters and completed Sample lab reports.',
      },
      {
        id: 'pm-field-concrete',
        view: 'projects',
        reveal: pmOpenFirstProject,
        target: function () {
          return pmSectionHeading('Field tests') || pmSectionHeading('Concrete');
        },
        title: 'Field Tests, Concrete Sets & Returning',
        body: 'Review **Field tests** and **Concrete** sets recorded on this contract. Whenever you open a report, use **Back** at the top of the report to return to **Your projects**.',
        note: 'Open a project card to inspect its Field tests and Concrete sets.',
      },
    ],
  };

  // ── CONSULTANT PORTAL FLOW (read-only) ──────────────────────────
  const CONSULTANT_PORTAL_FLOW = {
    id: 'consultant-portal',
    title: 'Consultant Portal',
    module: 'projects',
    views: ['projects', 'report'],
    roles: function (role) { return role === 'consultant'; },
    steps: [
      {
        id: 'consultant-header',
        view: 'projects',
        target: ['#projects-view [data-tour="projects-header"]', '#projViewTitle'],
        title: 'Your Assigned Projects (Read-Only Portal)',
        body: '**Your projects** lists only the contracts an administrator has assigned to you. This portal is read-only—you cannot edit records or see projects assigned to other consultants.',
      },
      {
        id: 'consultant-cards',
        view: 'projects',
        target: function () {
          const card = document.querySelector('#projectsGrid .project-card');
          if (card && isVisible(card)) return card;
          return $('projectsGrid');
        },
        title: 'Assigned Project Cards',
        body: 'Each card shows a contract assigned to you and the count of completed reports on file. Tap any project card to open its packet below.',
      },
      {
        id: 'consultant-packet',
        view: 'projects',
        reveal: pmOpenFirstProject,
        target: function () {
          const box = $('pmProjectDetail');
          if (!box || !isVisible(box)) return null;
          return box.querySelector('.card-title') || box;
        },
        title: 'Project Packet Overview',
        body: 'Opening a project displays two read-only sections for that contract: **Source letters** and **Completed reports**.',
        note: 'Tap any assigned project card above to open its Source letters and Completed reports.',
      },
      {
        id: 'consultant-letters-reports',
        view: 'projects',
        reveal: pmOpenFirstProject,
        target: function () {
          return pmSectionHeading('Source letters') || pmSectionHeading('Completed reports');
        },
        title: 'Source Letters & Completed Reports',
        body: 'Under **Source letters**, tap **View letter** to read the filed letter. Under **Completed reports**, tap **View report** to open and print or save a PDF of any completed lab report, then use **Back** to return to **Your projects**.',
        note: 'Open a project card to view its filed Source letters and Completed lab reports.',
      },
    ],
  };

  // ── CCRL ASSESSOR FLOW (read-only R-18) ─────────────────────────
  function ccrlOpenTab(tabId) {
    if (typeof window.r18_toggleMenu === 'function') window.r18_toggleMenu(false);
    const btn = document.querySelector('#r18-tab-bar button[data-tab="' + tabId + '"]');
    if (btn) { try { btn.click(); } catch {} }
  }

  function ccrlSectionTarget(tabId) {
    const title = document.querySelector('#r18-view-root .r18-page-title, #r18-view-root h1, #r18-view-root .r18-subtabs');
    if (title && isVisible(title)) return title;
    const btn = document.querySelector('#r18-tab-bar button[data-tab="' + tabId + '"]');
    if (btn && isVisible(btn)) return btn;
    const rootEl = $('r18-view-root');
    return (rootEl && isVisible(rootEl)) ? rootEl : null;
  }

  const CCRL_ASSESSOR_FLOW = {
    id: 'ccrl-assessor',
    title: 'CCRL Assessor (R-18)',
    module: 'r18',
    views: ['r18'],
    roles: function (role) { return role === 'ccrl'; },
    steps: [
      {
        id: 'ccrl-menu',
        view: 'r18',
        reveal: function () {
          if (typeof window.r18_toggleMenu === 'function') window.r18_toggleMenu(false);
        },
        target: function () {
          const menuBtn = document.querySelector('#r18-header .r18-menu-btn');
          if (window.innerWidth <= 900 && menuBtn && isVisible(menuBtn)) return menuBtn;
          const nav = $('r18-nav');
          if (nav && isVisible(nav)) return nav;
          return $('r18-header');
        },
        title: 'Read-Only R-18 Access & Navigation',
        body: 'You have **read-only** assessor access to **R-18 Management**. Use the navigation menu to move between accreditation sections and the lab switcher at the bottom of the menu to inspect each lab.',
      },
      {
        id: 'ccrl-dashboard',
        view: 'r18',
        reveal: function () { ccrlOpenTab('dashboard'); },
        target: function () { return ccrlSectionTarget('dashboard'); },
        title: 'R-18 Dashboard',
        body: 'Review the **Dashboard** for past-due and approaching calibration or verification procedures and overall lab readiness.',
      },
      {
        id: 'ccrl-inventory',
        view: 'r18',
        reveal: function () { ccrlOpenTab('inventory'); },
        target: function () { return ccrlSectionTarget('inventory'); },
        title: 'Lab Equipment & Inventory',
        body: 'Open **Inventory** to inspect laboratory equipment, serial numbers, verification intervals, and current status.',
      },
      {
        id: 'ccrl-procedures',
        view: 'r18',
        reveal: function () { ccrlOpenTab('procedure-history'); },
        target: function () { return ccrlSectionTarget('procedure-history'); },
        title: 'Equipment Procedure History',
        body: 'Open **Procedure History** to audit completed calibration, standardization, and verification records for each piece of equipment.',
      },
      {
        id: 'ccrl-training',
        view: 'r18',
        reveal: function () { ccrlOpenTab('training-evals'); },
        target: function () { return ccrlSectionTarget('training-evals'); },
        title: 'Training, Checklists & Evaluations',
        body: 'Open **Training & Evals** to review technician qualifications, competency checklists, and signed evaluation records.',
      },
      {
        id: 'ccrl-qm-org',
        view: 'r18',
        reveal: function () { ccrlOpenTab('quality-manual'); },
        target: function () { return ccrlSectionTarget('quality-manual'); },
        title: 'Quality Manual, Roster & Org Chart',
        body: 'Open **Quality Manual** to inspect quality system sections and audit documentation, and use **Roster** and **Org Chart** in the menu to verify personnel and reporting lines.',
      },
      {
        id: 'ccrl-reports',
        view: 'r18',
        reveal: function () { ccrlOpenTab('reports'); },
        target: function () { return ccrlSectionTarget('reports'); },
        title: 'Assessment Reports & Print',
        body: 'Open **Reports** to print or save R-18 summaries and documentation for your CCRL assessment.',
      },
    ],
  };

  [SUPPLIER_PORTAL_FLOW, PM_PORTAL_FLOW, CONSULTANT_PORTAL_FLOW, CCRL_ASSESSOR_FLOW].forEach(function (f) {
    if (root.LabTrakGuide && typeof root.LabTrakGuide.registerFlow === 'function') {
      root.LabTrakGuide.registerFlow(f);
    }
  });

  // ── UNIFIED PR 3 UI SYNC (buttons + Settings -> Help switches) ──
  const PR3_BUTTONS = {
    etickets: ['btnEticketsGuided'],
    'mix-designs': ['btnMixDesignsGuided'],
    'supplier-portal': ['btnSupplierGuided'],
    'pm-portal': ['btnPmGuided'],
    'consultant-portal': ['btnConsultantGuided'],
    'ccrl-assessor': ['btnCcrlGuided'],
  };
  const PR3_SWITCHES = {
    etickets: 'eticketsGuidedModeSwitch',
    'mix-designs': 'mixDesignsGuidedModeSwitch',
    'supplier-portal': 'supplierGuidedModeSwitch',
    'pm-portal': 'pmGuidedModeSwitch',
    'consultant-portal': 'consultantGuidedModeSwitch',
    'ccrl-assessor': 'ccrlGuidedModeSwitch',
  };
  const PR3_CONTROLS = {
    etickets: 'eticketsGuidedModeControl',
    'mix-designs': 'mixDesignsGuidedModeControl',
    'supplier-portal': 'supplierGuidedModeControl',
    'pm-portal': 'pmGuidedModeControl',
    'consultant-portal': 'consultantGuidedModeControl',
    'ccrl-assessor': 'ccrlGuidedModeControl',
  };

  function flowAllowed(flowId) {
    if (!root.LabTrakGuide) return false;
    const flow = root.LabTrakGuide.getFlow(flowId);
    if (!flow) return false;
    return root.LabTrakGuide.filterStepsForUser(flow).length > 0;
  }

  function updatePr3HelpVisibility() {
    if (typeof document === 'undefined' || !root.LabTrakGuide) return;
    Object.keys(PR3_CONTROLS).forEach(function (flowId) {
      const el = document.getElementById(PR3_CONTROLS[flowId]);
      if (el) el.hidden = !flowAllowed(flowId);
    });
    Object.keys(PR3_BUTTONS).forEach(function (flowId) {
      PR3_BUTTONS[flowId].forEach(function (id) {
        const btn = document.getElementById(id);
        if (btn) btn.hidden = !flowAllowed(flowId);
      });
    });
  }

  // Wrap existing updateGuidedHelpVisibility so auth.js updates PR 1, PR 2, and PR 3 together.
  const prevUpdateVis = typeof root.updateGuidedHelpVisibility === 'function' ? root.updateGuidedHelpVisibility : null;
  function updateAllGuidedHelpVisibility() {
    if (prevUpdateVis) prevUpdateVis();
    updatePr3HelpVisibility();
  }
  root.updateGuidedHelpVisibility = updateAllGuidedHelpVisibility;

  function updatePr3GuidedModeUI() {
    if (typeof document === 'undefined' || !root.LabTrakGuide) return;
    Object.keys(PR3_BUTTONS).forEach(function (flowId) {
      const on = root.LabTrakGuide.isActive(flowId);
      PR3_BUTTONS[flowId].forEach(function (id) {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        const label = btn.querySelector('.guide-toggle-label');
        if (label) label.textContent = on ? 'Guided Mode: ON' : 'Guided Mode';
      });
      const sw = document.getElementById(PR3_SWITCHES[flowId]);
      if (sw) {
        sw.classList.toggle('on', on);
        sw.setAttribute('aria-checked', on ? 'true' : 'false');
      }
    });
    updatePr3HelpVisibility();
  }

  function togglePr3GuidedFlow(flowId) {
    if (!root.LabTrakGuide) return;
    if (!root.LabTrakGuide.isActive(flowId) && !flowAllowed(flowId)) return;
    root.LabTrakGuide.toggle(flowId);
    updatePr3GuidedModeUI();
  }

  function initPr3GuidedMode() {
    if (root.LabTrakGuide && typeof root.LabTrakGuide.onChange === 'function') {
      root.LabTrakGuide.onChange(updatePr3GuidedModeUI);
    }
    updatePr3GuidedModeUI();
  }

  root.PORTAL_GUIDED_FLOWS = { SUPPLIER_PORTAL_FLOW, PM_PORTAL_FLOW, CONSULTANT_PORTAL_FLOW, CCRL_ASSESSOR_FLOW };
  root.togglePr3GuidedFlow = togglePr3GuidedFlow;
  root.updatePr3GuidedModeUI = updatePr3GuidedModeUI;
  root.initPr3GuidedMode = initPr3GuidedMode;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SUPPLIER_PORTAL_FLOW, PM_PORTAL_FLOW, CONSULTANT_PORTAL_FLOW, CCRL_ASSESSOR_FLOW };
  }
})(typeof window !== 'undefined' ? window : globalThis);
