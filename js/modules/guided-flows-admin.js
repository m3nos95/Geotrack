/* LabTrak Guided Mode — PR 4 Section Admin, Admin/Settings & Getting Started Tour
 * Also coordinates PR 4 view-header Guided Mode buttons and Settings -> Help switches.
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

  function openSettingsRoot() {
    if (typeof window.closeSettingsGroup === 'function') {
      try { window.closeSettingsGroup(); } catch {}
    }
    if (typeof window.showSetup === 'function') {
      try { window.showSetup(); } catch {}
    } else {
      const setup = $('setupOverlay');
      if (setup) setup.style.display = 'flex';
    }
  }

  function openSettingsPanel(groupKey, expandId) {
    openSettingsRoot();
    if (typeof window.openSettingsGroup === 'function') {
      try { window.openSettingsGroup(groupKey); } catch {}
    }
    if (expandId) {
      const sec = $(expandId);
      if (sec) {
        if (sec.style.display === 'none') sec.style.display = '';
        sec.classList.add('is-open');
        sec.setAttribute('data-setup-open', 'true');
        const hdr = sec.querySelector('.setup-collapse-hdr');
        if (hdr) hdr.setAttribute('aria-expanded', 'true');
      }
    }
  }

  function sectionTarget(id) {
    const sec = $(id);
    if (!sec || !isVisible(sec)) return null;
    if (isMobile()) {
      const hdr = sec.querySelector('.setup-collapse-hdr, .mix-phone-title');
      if (hdr && isVisible(hdr)) return hdr;
    }
    const hdr = sec.querySelector('.setup-collapse-hdr, .mix-phone-title');
    return (hdr && isVisible(hdr)) ? hdr : sec;
  }

  // ── 8. SECTION ADMIN ─────────────────────────────────────────────
  const SECTION_ADMIN_FLOW = {
    id: 'section-admin',
    title: 'Section Admin Guide',
    module: 'home',
    roles: ['section_admin', 'admin'],
    steps: [
      {
        id: 'sa-home',
        view: 'home',
        reveal: closeSettingsIfOpen,
        target: function () {
          const first = document.querySelector('#home-view .home-app:not([hidden])');
          if (first && isVisible(first)) return first;
          const search = $('homeSearch');
          return (search && isVisible(search)) ? search : null;
        },
        title: 'Your Assigned Section Hubs',
        body: 'Your Home launcher shows the hubs assigned to your section. If a hub you need is missing, ask an Administrator to adjust your **Hub access restrictions** under **Settings → Access**.',
      },
      {
        id: 'sa-approvals',
        view: 'soillab',
        reveal: function () {
          closeSettingsIfOpen();
          const btn = $('sl-filter-approval');
          if (btn && !btn.classList.contains('active')) { try { btn.click(); } catch {} }
        },
        target: function () {
          const appr = $('sl-filter-approval');
          if (appr && isVisible(appr)) return appr;
          const banner = $('approvalAlertBanner');
          if (banner && isVisible(banner)) return banner;
          const kpi = $('dkpi-pending');
          if (kpi && isVisible(kpi)) return kpi;
          const samples = $('home-app-samples');
          if (samples && isVisible(samples)) return samples;
          const search = $('homeSearch');
          return (search && isVisible(search)) ? search : null;
        },
        title: 'Reports Waiting for Approval',
        body: 'Watch pending counts and **Reports waiting for approval** on Home. Open each report, compare results against specifications, and tap **Approve**—or **Reject** with a clear reason so the technician knows what to fix.',
      },
      {
        id: 'sa-mixes',
        view: 'home',
        target: function () {
          const tile = $('home-app-concrete');
          return (tile && isVisible(tile)) ? tile : null;
        },
        title: 'Mix Design Review',
        body: 'If Concrete is assigned to your section, open **Concrete → Mixes** to review submitted mix designs, **Approve** compliant mixes, print approval sheets, or **Send back** with a correction note.',
        note: 'When Concrete is assigned to your section, open Concrete → Mixes to approve or send back mix designs.',
      },
      {
        id: 'sa-etickets',
        view: 'home',
        target: function () {
          const tile = $('home-app-etickets');
          return (tile && isVisible(tile)) ? tile : null;
        },
        title: 'E-Ticketing Oversight & Corrections',
        body: 'Open **E-Ticketing** to monitor received loads and **Missing Tickets**. Only void or correct a decided ticket when the record truly needs correction, and always enter the reason.',
        note: 'When E-Ticketing is assigned, void or correct a decided ticket only when needed and record the reason.',
      },
      {
        id: 'sa-r18',
        view: 'home',
        target: function () {
          const tile = $('home-app-r18');
          if (tile && isVisible(tile)) return tile;
          // R-18 tile hidden for this section: point at the Home launcher instead.
          const search = $('homeSearch');
          if (search && isVisible(search)) return search;
          const first = document.querySelector('#home-view .home-app:not([hidden])');
          return (first && isVisible(first)) ? first : null;
        },
        title: 'R-18 Checklists & Evaluations',
        body: 'Open **R-18** to maintain competency checklist templates, track method qualifications, and sign off technician evaluations for your section.',
        note: 'Open R-18 when assigned to maintain checklist templates and run competency evaluations.',
      },
      {
        id: 'sa-help',
        view: 'home',
        target: function () {
          const btn = $('btnAppSettings');
          return (btn && isVisible(btn)) ? btn : null;
        },
        title: 'Settings & Role-Filtered Guides',
        body: 'Tap the **Settings** gear anytime and open **Help** to see every guided walkthrough available for your role.',
      },
    ],
  };

  // ── 9. ADMIN & SETTINGS ──────────────────────────────────────────
  const ADMIN_SETTINGS_FLOW = {
    id: 'admin-settings',
    title: 'Admin & Settings Guide',
    module: 'home',
    roles: ['admin'],
    steps: [
      {
        id: 'adm-settings-hub',
        view: 'home',
        reveal: openSettingsRoot,
        target: function () {
          const btn = $('btnOpenSettings_people');
          if (btn && isVisible(btn)) return btn;
          const list = $('settingsGroupList');
          return (list && isVisible(list)) ? list : null;
        },
        title: 'Settings Hub',
        body: 'Administration controls live under **Settings**: **People** (directory, roles, invites, ticket rules), **Access** (ConTrak, GeoTrak, hub limits), **Lab** (approval paths, email, data maintenance), **Report glossary**, and **Programs**.',
      },
      {
        id: 'adm-people-dir',
        view: 'home',
        reveal: function () { openSettingsPanel('people', 'peopleDirectorySection'); },
        target: function () { return sectionTarget('peopleDirectorySection'); },
        title: 'People Directory & Password Resets',
        body: 'In **Settings → People**, open **People directory** to search by name or filter by role. Inspect login, recovery email, last sign-in, assigned projects, and approval permission, or tap **Send reset link** if someone cannot sign in.',
      },
      {
        id: 'adm-users-roles',
        view: 'home',
        reveal: function () { openSettingsPanel('people', 'userMgmtSection'); },
        target: function () { return sectionTarget('userMgmtSection'); },
        title: 'Create Users, Roles & Custom Teams',
        body: 'Add staff with a role and temporary password (have them change it under **My account**), toggle **Can approve reports**, create custom hubs in **Manage teams**, and invite Suppliers, Project Managers, or CCRL Assessors from their invite panels.',
      },
      {
        id: 'adm-ticket-rules',
        view: 'home',
        reveal: function () {
          openSettingsPanel('people', 'supplierInviteSection');
          const sec = $('supplierInviteSection');
          if (sec) {
            // Ticket rules sits inside the supplier invite panel, which stays hidden until the lab database connects.
            if (sec.style.display === 'none') sec.style.display = 'block';
            sec.classList.add('is-open');
            sec.setAttribute('data-setup-open', 'true');
          }
          const tr = $('ticketRulesSection');
          if (tr) tr.style.display = '';
        },
        target: function () { return sectionTarget('ticketRulesSection'); },
        title: 'Ticket Rules (E-Ticketing)',
        body: 'Under **Settings → People**, **Ticket rules** sets the automatic mix-check and tolerance flags evaluated when field or concrete staff receive e-tickets.',
        note: 'Scroll inside Settings → People to configure E-Ticketing Ticket rules.',
      },
      {
        id: 'adm-access',
        view: 'home',
        reveal: function () { openSettingsPanel('access', 'contrakAccessSection'); },
        target: function () {
          const panel = $('settingsGroup-access');
          if (panel && isVisible(panel)) {
            const hdr = panel.querySelector('.setup-collapse-hdr');
            return (hdr && isVisible(hdr)) ? hdr : panel;
          }
          return null;
        },
        title: 'Access & Section Hub Limits',
        body: 'Open **Settings → Access** to grant **ConTrak** or **GeoTrak** access and set **Hub access restrictions** for Section Admins (leave all unchecked for full access).',
      },
      {
        id: 'adm-lab',
        view: 'home',
        reveal: function () { openSettingsPanel('lab', 'dataMaintenanceSection'); },
        target: function () {
          const panel = $('settingsGroup-lab');
          if (panel && isVisible(panel)) {
            const hdr = panel.querySelector('.setup-collapse-hdr');
            return (hdr && isVisible(hdr)) ? hdr : panel;
          }
          return null;
        },
        title: 'Lab Settings & Data Maintenance',
        body: 'Open **Settings → Lab** to configure approval paths and report email, and use **Data maintenance** to check record counts or scan incomplete records. Read every confirmation carefully before changing or deleting data.',
      },
      {
        id: 'adm-glossary-programs',
        view: 'home',
        reveal: openSettingsRoot,
        target: function () {
          const gl = $('btnOpenGlossary');
          if (gl && isVisible(gl)) return gl;
          const pr = $('btnOpenSettings_programs');
          return (pr && isVisible(pr)) ? pr : null;
        },
        title: 'Report Glossary & Programs',
        body: 'Use **Report glossary** to maintain shared contracts, sources, contractors, and technicians across every login (and improve Handwritten sheet accuracy). Open **Programs** only when a release requires a database update.',
      },
    ],
  };

  // ── 10. GETTING STARTED / APP TOUR (ROLE-AWARE) ──────────────────
  const GETTING_STARTED_FLOW = {
    id: 'getting-started',
    title: 'Getting Started Tour',
    module: 'home',
    roles: null, // All roles — individual steps filter by role
    steps: [
      {
        id: 'gs-welcome',
        reveal: closeSettingsIfOpen,
        target: function () { return null; },
        title: 'Welcome to LabTrak',
        body: 'This quick tour shows how to get around LabTrak for your role—navigation, search, screen help, step-by-step guides, and installing the app. Use **Next**, **Back**, **Minimize**, or **Esc** anytime.',
      },
      {
        id: 'gs-nav',
        view: 'home',
        roles: ['admin', 'section_admin', 'field', 'lab', 'concrete'],
        target: function () {
          const launcher = document.querySelector('#home-view .home-launcher');
          if (launcher && isVisible(launcher) && !isMobile()) {
            const first = document.querySelector('#home-view .home-app:not([hidden])');
            if (first && isVisible(first)) return first;
          }
          const first = document.querySelector('#home-view .home-app:not([hidden])');
          if (first && isVisible(first)) return first;
          const search = $('homeSearch');
          if (search && isVisible(search)) return search;
          const homeItem = $('ri-home');
          if (homeItem && isVisible(homeItem)) return homeItem;
          const back = $('btnNavBack');
          return (back && isVisible(back)) ? back : null;
        },
        title: 'Getting Around',
        body: '**Home** launches every module assigned to your role. Open a tile to go in, and use **Back** in the top bar to return to Home. Only modules for your role appear here.',
      },
      {
        id: 'gs-home',
        view: 'home',
        roles: ['admin', 'section_admin', 'field', 'lab', 'concrete'],
        target: function () {
          const tile = document.querySelector('#home-view .home-app:not([hidden])');
          if (tile && isVisible(tile)) return tile;
          const search = $('homeSearch');
          return (search && isVisible(search)) ? search : null;
        },
        title: 'Home Launcher',
        body: 'Your **Home** screen groups all of your hubs and quick KPIs in one place. Tap any module tile to jump straight in.',
      },
      {
        id: 'gs-search',
        view: 'home',
        roles: ['admin', 'section_admin', 'field', 'lab', 'concrete'],
        target: function () {
          const btn = document.querySelector('button[data-tour="search"]');
          if (btn && isVisible(btn)) return btn;
          const inp = $('homeSearch');
          return (inp && isVisible(inp)) ? inp : null;
        },
        title: 'Universal Search',
        body: 'Tap **Search** (or press **Ctrl+K**) to jump straight to any contract, sample, e-ticket, concrete set, or screen from anywhere in the app.',
      },
      {
        id: 'gs-screen-help',
        reveal: function () {
          closeSettingsIfOpen();
          // The Help button is hidden on Home; open a module screen so it shows.
          const help = $('btnTourHelp');
          if ((!help || !isVisible(help)) && typeof window.switchView === 'function') {
            try { window.switchView('projects'); } catch {}
          }
        },
        target: function () {
          const btn = $('btnTourHelp');
          if (btn && isVisible(btn)) return btn;
          const r18Help = document.querySelector('#r18-header .r18-banner-help');
          return (r18Help && isVisible(r18Help)) ? r18Help : null;
        },
        title: 'Screen Help (?)',
        body: 'Tap **?** (or **Help**) on any screen for field-by-field descriptions of the buttons and inputs currently on that page.',
      },
      {
        id: 'gs-settings-help',
        roles: ['admin', 'section_admin', 'field', 'lab', 'concrete', 'supplier', 'pm', 'consultant'],
        target: function () {
          const btn = $('btnAppSettings');
          return (btn && isVisible(btn)) ? btn : null;
        },
        title: 'Where to Find Every Guide',
        body: 'Open **Settings → Help** to see every step-by-step **Guided Mode** available for your role, or tap the **Guided Mode** button right inside a module header.',
      },
      {
        id: 'gs-portal-guide',
        roles: ['ccrl', 'core'],
        target: function () {
          const ccrlBtn = $('btnCcrlGuided');
          if (ccrlBtn && isVisible(ccrlBtn)) return ccrlBtn;
          const cdBtn = $('btnCoreDrillGuided');
          return (cdBtn && isVisible(cdBtn)) ? cdBtn : null;
        },
        title: 'Module Guided Mode Button',
        body: 'Tap **Guided Mode** in your module header anytime for a step-by-step walkthrough tailored to your role.',
      },
      {
        id: 'gs-install-pwa',
        reveal: function () {
          closeSettingsIfOpen();
          const banner = $('ltInstallBanner');
          if (banner) banner.hidden = false;
          const cur = typeof window.getActiveViewName === 'function' ? window.getActiveViewName() : '';
          if (cur !== 'home' && typeof window.switchView === 'function') {
            try { window.switchView('home'); } catch {}
          }
        },
        target: function () {
          const banner = $('ltInstallBanner');
          if (banner && isVisible(banner)) return banner;
          const setting = $('ltInstallSetting');
          return (setting && isVisible(setting)) ? setting : null;
        },
        title: 'Install LabTrak on Your Device',
        body: 'Install LabTrak from the **Install LabTrak** banner on Home (or **Settings → Appearance**) so it opens full screen like a native app and keeps working offline.',
        note: 'When your browser supports app installation and LabTrak is not yet installed, use the Install LabTrak banner on Home or Settings → Appearance.',
      },
    ],
  };

  const ADMIN_FLOWS = [
    SECTION_ADMIN_FLOW,
    ADMIN_SETTINGS_FLOW,
    GETTING_STARTED_FLOW,
  ];

  ADMIN_FLOWS.forEach(function (f) {
    if (root.LabTrakGuide && typeof root.LabTrakGuide.registerFlow === 'function') {
      root.LabTrakGuide.registerFlow(f);
    }
  });

  // ── UNIFIED PR 4 UI SYNC (buttons + Settings -> Help switches) ──
  const PR4_BUTTONS = {
    'core-drill': ['btnCoreDrillGuided'],
    'r18-staff': ['btnR18StaffGuided'],
    'maptrak-geotrak': ['btnMaptrakGuided'],
    'sources-sos': ['btnSourcesGuided'],
    contrak: [],
    borelog: [],
    'handwritten-sheets': [],
    'section-admin': [],
    'admin-settings': [],
    'getting-started': [],
  };

  const PR4_SWITCHES = {
    'core-drill': 'coreDrillGuidedModeSwitch',
    'r18-staff': 'r18StaffGuidedModeSwitch',
    'maptrak-geotrak': 'maptrakGuidedModeSwitch',
    contrak: 'contrakGuidedModeSwitch',
    borelog: 'borelogGuidedModeSwitch',
    'sources-sos': 'sourcesGuidedModeSwitch',
    'handwritten-sheets': 'handwrittenGuidedModeSwitch',
    'section-admin': 'sectionAdminGuidedModeSwitch',
    'admin-settings': 'adminSettingsGuidedModeSwitch',
  };

  const PR4_CONTROLS = {
    'core-drill': 'coreDrillGuidedModeControl',
    'r18-staff': 'r18StaffGuidedModeControl',
    'maptrak-geotrak': 'maptrakGuidedModeControl',
    contrak: 'contrakGuidedModeControl',
    borelog: 'borelogGuidedModeControl',
    'sources-sos': 'sourcesGuidedModeControl',
    'handwritten-sheets': 'handwrittenGuidedModeControl',
    'section-admin': 'sectionAdminGuidedModeControl',
    'admin-settings': 'adminSettingsGuidedModeControl',
  };

  function flowAllowed(flowId) {
    if (!root.LabTrakGuide) return false;
    const flow = root.LabTrakGuide.getFlow(flowId);
    if (!flow) return false;
    return root.LabTrakGuide.filterStepsForUser(flow).length > 0;
  }

  function updatePr4HelpVisibility() {
    if (typeof document === 'undefined' || !root.LabTrakGuide) return;
    Object.keys(PR4_CONTROLS).forEach(function (flowId) {
      const el = $(PR4_CONTROLS[flowId]);
      if (el) el.hidden = !flowAllowed(flowId);
    });
    Object.keys(PR4_BUTTONS).forEach(function (flowId) {
      PR4_BUTTONS[flowId].forEach(function (id) {
        const btn = $(id);
        if (btn) btn.hidden = !flowAllowed(flowId);
      });
    });
  }

  // Wrap existing updateGuidedHelpVisibility so auth.js updates PR 1, PR 2, PR 3, and PR 4 together.
  const prevUpdateVis = typeof root.updateGuidedHelpVisibility === 'function' ? root.updateGuidedHelpVisibility : null;
  function updateAllGuidedHelpVisibility() {
    if (prevUpdateVis) prevUpdateVis();
    updatePr4HelpVisibility();
  }
  root.updateGuidedHelpVisibility = updateAllGuidedHelpVisibility;

  function updatePr4GuidedModeUI() {
    if (typeof document === 'undefined' || !root.LabTrakGuide) return;
    Object.keys(PR4_BUTTONS).forEach(function (flowId) {
      const on = root.LabTrakGuide.isActive(flowId);
      PR4_BUTTONS[flowId].forEach(function (id) {
        const btn = $(id);
        if (!btn) return;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        const label = btn.querySelector('.guide-toggle-label');
        if (label) label.textContent = on ? 'Guided Mode: ON' : 'Guided Mode';
      });
      const swId = PR4_SWITCHES[flowId];
      if (swId) {
        const sw = $(swId);
        if (sw) {
          sw.classList.toggle('on', on);
          sw.setAttribute('aria-checked', on ? 'true' : 'false');
        }
      }
    });
    updatePr4HelpVisibility();
  }

  function togglePr4GuidedFlow(flowId) {
    if (!root.LabTrakGuide) return;
    if (!root.LabTrakGuide.isActive(flowId) && !flowAllowed(flowId)) return;
    root.LabTrakGuide.toggle(flowId);
    updatePr4GuidedModeUI();
  }

  function startGettingStartedTour() {
    closeSettingsIfOpen();
    if (!root.LabTrakGuide) return false;
    const ok = root.LabTrakGuide.start('getting-started', { restart: true });
    updatePr4GuidedModeUI();
    return ok;
  }

  function initPr4GuidedMode() {
    if (root.LabTrakGuide && typeof root.LabTrakGuide.onChange === 'function') {
      root.LabTrakGuide.onChange(updatePr4GuidedModeUI);
    }
    updatePr4GuidedModeUI();
  }

  root.ADMIN_GUIDED_FLOWS = {
    SECTION_ADMIN_FLOW,
    ADMIN_SETTINGS_FLOW,
    GETTING_STARTED_FLOW,
  };
  root.togglePr4GuidedFlow = togglePr4GuidedFlow;
  root.startGettingStartedTour = startGettingStartedTour;
  root.updatePr4GuidedModeUI = updatePr4GuidedModeUI;
  root.initPr4GuidedMode = initPr4GuidedMode;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.ADMIN_GUIDED_FLOWS;
  }
})(typeof window !== 'undefined' ? window : globalThis);
