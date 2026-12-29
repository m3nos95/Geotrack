(function (root) {
  'use strict';

  const ETK_ROLES = ['field', 'lab', 'concrete', 'admin', 'section_admin', 'superadmin'];
  const OFFICE_ROLES = ['concrete', 'admin', 'section_admin', 'superadmin'];

  function $(id) { return typeof document !== 'undefined' ? document.getElementById(id) : null; }

  function isVisible(el) {
    if (!el || typeof getComputedStyle !== 'function') return false;
    if (el.hidden) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function closeEtkPanels(keep) {
    const miss = $('ltMissingPanel');
    if (miss && keep !== 'missing') { miss.hidden = true; miss.innerHTML = ''; }
    const pkg = $('ltPackagePanel');
    if (pkg && keep !== 'package') { pkg.hidden = true; pkg.innerHTML = ''; }
    const menu = $('ltMoreMenu');
    const btn = $('ltMoreBtn');
    if (menu && keep !== 'more') {
      menu.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  }

  function ensureLoadsRendered() {
    if (typeof window.LabTrakTickets === 'object' && window.LabTrakTickets && typeof window.LabTrakTickets.renderLoads === 'function') {
      if (!$('ltScanBtn')) {
        return window.LabTrakTickets.renderLoads();
      }
    }
    return null;
  }

  function ensureFirstLoadOpen() {
    closeEtkPanels();
    const detail = $('ltLoadDetail');
    if (detail && detail.children.length > 0 && isVisible(detail)) return;
    const firstCard = document.querySelector('#ltLoadList .lt-ticket-card');
    if (firstCard) {
      const btn = firstCard.querySelector('button[data-lt-open], button') || firstCard;
      try { btn.click(); } catch {}
    }
  }

  function openMoreMenu() {
    closeEtkPanels('more');
    const menu = $('ltMoreMenu');
    const btn = $('ltMoreBtn');
    if (menu && menu.hidden) {
      menu.hidden = false;
      if (btn) btn.setAttribute('aria-expanded', 'true');
    }
  }

  function openMissingPanel() {
    closeEtkPanels('missing');
    const panel = $('ltMissingPanel');
    if (panel && !panel.hidden && $('ltMissingCard')) return;
    const btn = $('ltMissingBtn');
    if (btn) {
      try { btn.click(); } catch {}
    }
  }

  const ETICKETS_FLOW = {
    id: 'etickets',
    title: 'E-Ticketing',
    module: 'etickets',
    views: ['etickets'],
    roles: function (role) { return !role || ETK_ROLES.includes(role); },
    steps: [
      {
        id: 'etk-scan',
        view: 'etickets',
        reveal: function () { closeEtkPanels(); return ensureLoadsRendered(); },
        target: ['#ltScanBtn', '#ltLoadSearch', '#ltLoadsRoot'],
        title: 'Scan Ticket QR or Search by Ticket / Truck',
        body: 'In **E-Ticketing**, tap **Scan ticket QR** to scan the driver\'s digital ticket for concrete, asphalt, or aggregate loads (SP 763520). If the camera is unavailable, search by **Ticket no. or truck no.** above the button.',
      },
      {
        id: 'etk-paper',
        view: 'etickets',
        reveal: function () { closeEtkPanels(); },
        target: ['#ltPaperLink', '#ltLoadsRoot'],
        title: 'Paper Ticket Fallback (Exception Only)',
        body: 'Use **Can\'t scan? Use paper ticket** only when an electronic ticket is unavailable for a reason beyond the contractor\'s control. Pick the reason, check every field read from the ticket, and tap **Confirm**—the load is flagged as a paper fallback.',
      },
      {
        id: 'etk-list',
        view: 'etickets',
        reveal: function () { closeEtkPanels(); },
        target: function () {
          const card = document.querySelector('#ltLoadList .lt-ticket-card');
          if (card && isVisible(card)) return card;
          const list = $('ltLoadList');
          if (list && isVisible(list)) return list;
          return $('ltLoadSearch');
        },
        title: 'Select a Load and Verify Against the Truck',
        body: 'Open an incoming load from the list and compare the ticket against the truck: **Contract number**, **Job location**, **Truck no.**, **Material type / product**, and **Mix Design ID**.',
      },
      {
        id: 'etk-flags',
        view: 'etickets',
        reveal: ensureFirstLoadOpen,
        target: function () {
          const f = $('ltFlagPreview');
          if (f && isVisible(f)) return f;
          const d = $('ltLoadDetail');
          if (d && isVisible(d)) return d.querySelector('.mix-phone-title, h2, h3') || d;
          return null;
        },
        title: 'Review Mix & Delivery Validation Flags',
        body: 'Check every automatic flag before deciding on the load—including **unapproved mix**, batch-to-discharge time limits, added water allowance, and any missing ticket data.',
        note: 'Open any ticket from the load list to inspect its validation flags and delivery form.',
      },
      {
        id: 'etk-field-data',
        view: 'etickets',
        reveal: ensureFirstLoadOpen,
        target: function () {
          const p = $('lt_pour_location');
          if (p && isVisible(p)) return p.closest('.form-group') || p;
          const tm = $('lt_truck_marked');
          if (tm && isVisible(tm)) return tm.closest('.form-group') || tm;
          return null;
        },
        title: 'Record Pour, Discharge Times & Field Tests',
        body: 'Select the **Pour** or enter a **New pour location**, record **Discharge start** and **Discharge end**, confirm the vehicle number is displayed on the truck, and enter delivered quantity. For concrete, record **Water added (gal)**, **Slump**, air content, and **Concrete / Air temp**; for asphalt and aggregate, verify delivered weight.',
        note: 'Open a load from the list to enter pour location, discharge times, and field test measurements.',
      },
      {
        id: 'etk-gps-save',
        view: 'etickets',
        reveal: ensureFirstLoadOpen,
        target: ['#ltSaveReceipt', '#ltGpsBtn'],
        title: 'Pay Items, Capture GPS & Save Field Data',
        body: 'Add up to three **Pay items** if needed, tap **Capture GPS** to log delivery coordinates, and tap **Save field data** so your receipt measurements are recorded before you accept or reject.',
        note: 'Open a load from the list to access Pay items, Capture GPS, and Save field data.',
      },
      {
        id: 'etk-decide',
        view: 'etickets',
        reveal: ensureFirstLoadOpen,
        target: ['#ltAccept', '#ltReject', '#ltCast'],
        title: 'Accept, Reject, or Cast Cylinders',
        body: 'Tap **Accept** if the load meets project specs, or pick a **Reject reason**, add a note, and tap **Reject**. If cylinders are required from an accepted concrete load, tap **Cast cylinders from this load** to open Concrete Intake linked to this ticket.',
        note: 'Open a load from the list to Accept, Reject, Reissue, or Cast cylinders from this load.',
      },
      {
        id: 'etk-more',
        view: 'etickets',
        roles: function (role) { return !role || OFFICE_ROLES.includes(role); },
        reveal: openMoreMenu,
        target: ['#ltMoreMenu', '#ltMoreBtn'],
        title: 'Office Tools (More Menu)',
        body: 'Concrete staff and admins use **More** to **Import JSON / CSV** files, review **Paper fallbacks**, run the **Missing tickets** check, build a **Ticket package**, or **Export** ticket records.',
      },
      {
        id: 'etk-missing',
        view: 'etickets',
        roles: function (role) { return !role || OFFICE_ROLES.includes(role); },
        reveal: openMissingPanel,
        target: ['#ltMissingCard .mix-phone-title', '#ltMissFind', '#ltMissingPanel'],
        title: 'Missing Tickets Check',
        body: 'In **Missing tickets**, enter the **Contract** and **Day**, paste the expected ticket or truck numbers (one per line), and tap **Find missing**. Compare any missing numbers with plant records and scan or request unreceived tickets. The expected list is saved locally on this device.',
      },
      {
        id: 'etk-package-export',
        view: 'etickets',
        roles: function (role) { return !role || OFFICE_ROLES.includes(role); },
        reveal: openMoreMenu,
        target: ['#ltPackageBtn', '#ltExportLoadsBtn', '#ltMoreBtn'],
        title: 'Ticket Packages & CSV Export',
        body: 'Use **Ticket package** to select accepted tickets for payment and verify totals—each ticket can belong to only one package. Use **Export** to download visible ticket records as CSV.',
      },
    ],
  };

  function showMixesTab() {
    if (typeof window.switchConcreteTab === 'function') window.switchConcreteTab('mixes');
  }

  function openMixForm() {
    showMixesTab();
    const form = $('mixDesignFormCard');
    if (form && !form.classList.contains('open') && typeof window.openMixDesignForm === 'function') {
      window.openMixDesignForm();
    }
  }

  function openFirstMixDetail() {
    showMixesTab();
    if (typeof window.closeMixDesignForm === 'function') window.closeMixDesignForm();
    const sheet = $('mixDetailSheet');
    if (sheet && sheet.classList.contains('open') && isVisible(sheet)) return;
    const row = document.querySelector('#mixDesignList .mix-row, #mixDesignList button, #mixDesignList [onclick*="openMixRow"]');
    if (row) {
      try { row.click(); } catch {}
    }
  }

  function openCompaniesTab() {
    if (typeof window.switchConcreteTab === 'function') window.switchConcreteTab('company');
  }

  const MIX_DESIGNS_FLOW = {
    id: 'mix-designs',
    title: 'Mix Designs & Companies',
    module: 'concrete',
    views: ['concrete'],
    roles: function (role) { return !role || OFFICE_ROLES.includes(role); },
    steps: [
      {
        id: 'md-library',
        view: 'concrete',
        reveal: showMixesTab,
        target: ['#md-search', '#csub-mixes .mix-phone-head'],
        title: 'Mix Designs Library',
        body: 'Open **Concrete → Mixes** to manage concrete mix designs. Search by supplier, product, class, or plant to find any approved, pending, or sent-back design.',
      },
      {
        id: 'md-status-chips',
        view: 'concrete',
        reveal: showMixesTab,
        target: '#md-status-chips',
        title: 'Filter by Approval Status',
        body: 'Use the status pills (**All**, **Pending**, **Approved**, **Sent back**) to jump straight to supplier submissions waiting for lab review or approved mixes cleared for pours.',
      },
      {
        id: 'md-new-btn',
        view: 'concrete',
        reveal: showMixesTab,
        target: '#csub-mixes .mix-phone-add',
        title: 'Add a Mix Design',
        body: 'Tap **+** to enter a new concrete mix design or record a plant submission directly in LabTrak.',
      },
      {
        id: 'md-form-basics',
        view: 'concrete',
        reveal: openMixForm,
        target: function () {
          const title = $('mixDesignFormTitle');
          if (window.innerWidth <= 640 && title && isVisible(title)) return title;
          const grid = document.querySelector('#mixDesignFormCard .form-grid.three');
          return (grid && isVisible(grid)) ? grid : title;
        },
        title: 'Mix Header & Required f\'c',
        body: 'Enter **Mix name**, **Supplier**, **Class**, **Required f\'c (psi)**, **Cement (SKS/CY)**, and **Plant**. An approved design fills new pours automatically while each pour keeps its own snapshot.',
      },
      {
        id: 'md-form-materials',
        view: 'concrete',
        reveal: openMixForm,
        target: function () {
          const c1 = $('md_cement1');
          if (c1 && isVisible(c1)) return c1.closest('.form-group') || c1;
          return $('mixDesignFormTitle');
        },
        title: 'Cement Percentages & Materials',
        body: 'Enter each cement brand and percentage (verify cement percentages total **100%**), admixtures, **AEA**, **Water Source**, **Fine Agg**, **Coarse Agg**, and fibers if used.',
      },
      {
        id: 'md-form-submit',
        view: 'concrete',
        reveal: openMixForm,
        target: ['#mixDesignFormCard .btn-row', '#md_approve_now'],
        title: 'Submit for Approval or Save as Approved',
        body: 'Tap **Submit for approval** to send the mix to **Pending** for review, or use **Save as approved** when entering a verified design directly.',
      },
      {
        id: 'md-review',
        view: 'concrete',
        reveal: openFirstMixDetail,
        target: function () {
          const sheet = $('mixDetailSheet');
          if (sheet && sheet.classList.contains('open') && isVisible(sheet)) {
            const heading = sheet.querySelector('.mix-detail-title');
            if (window.innerWidth <= 640 && heading && isVisible(heading)) return heading;
            return heading || sheet;
          }
          const detail = document.querySelector('#csub-mixes .concrete-split-detail');
          return (detail && isVisible(detail)) ? detail : null;
        },
        title: 'Review: Approve, Print Approval, or Send Back',
        body: 'Open a **Pending** mix to check class, required f\'c, cement content, materials, and supplier. Tap **Approve** (then **View approval** to print the official approval sheet), or enter what must be corrected in the review note and tap **Send back**. Approved mixes are locked until sent back.',
        note: 'Select any mix in the list to inspect its details, Approve, Send back, or View approval.',
      },
      {
        id: 'md-companies',
        view: 'concrete',
        reveal: openCompaniesTab,
        target: ['#supplier-profile-search', '#btnCompanyBackToMixes', '#csub-company .mix-phone-head'],
        title: 'Companies Directory',
        body: 'Tap **Companies** from Mix designs to look up a plant\'s address, phone, email, primary contact, and logo. Plants maintain their own profiles; tap **Back to Mix designs** to return to the mix library.',
      },
    ],
  };

  [ETICKETS_FLOW, MIX_DESIGNS_FLOW].forEach(function (f) {
    if (root.LabTrakGuide && typeof root.LabTrakGuide.registerFlow === 'function') {
      root.LabTrakGuide.registerFlow(f);
    }
  });

  root.ETICKET_GUIDED_FLOWS = { ETICKETS_FLOW, MIX_DESIGNS_FLOW };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ETICKETS_FLOW, MIX_DESIGNS_FLOW };
  }
})(typeof window !== 'undefined' ? window : globalThis);
