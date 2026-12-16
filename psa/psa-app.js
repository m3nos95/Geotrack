/* ConTrak UI — DelDOT IDIQ tracker (Agreement → Task → QP) */
(function () {
  "use strict";
  var E = window.PsaEngine;
  var T = window.ConTrakTemplates;
  var A = window.PsaAnalyzer;
  var M = window.ConTrakManager;
  var STORE = "psatrak_v1";

  var ui = {
    contractId: "",
    taskId: null,
    qpId: null,
    view: "pick",
    qpTab: "info",
    invoiceId: null,
    filter: "",
    modal: null,
    editTemplateId: null,
    taskCloseout: false,
    selectedQpIds: [],
    bulkCloseout: false,
    bulkCloseoutId: null,
    bulkDate: "",
    bulkNotes: "",
    bulkCc: null,
    azRequestName: "",
    azRequestText: "",
    azScope: null,
    azResult: null,
    azContractorId: "",
    azPendingProposal: null,
    azNeedThrough: "",
    azNeedResult: null,
    closeoutReturnLeftover: true,
    bulkReturnLeftover: true,
  };

  var state = null;
  var who = {
    me: null,
    grant: null,
    viewId: null,
    foreign: false,
    locked: false,
    signedOut: true,
    cloudNote: "",
    client: undefined,
  };
  var BOOKS_KEY = "contrak_books_v1";
  var ACCESS_KEY = "labtrak_contrak_access";
  var OWNER_KEY = "contrak_local_owner";
  var SB_URL = "https://qlwaqdlldldyoshyglmu.supabase.co";
  var SB_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFsd2FxZGxsZGxkeW9zaHlnbG11Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg2MDQxOTEsImV4cCI6MjA5NDE4MDE5MX0.VRDDiDxGay5npABiVHiJ1o0-M6mHrwAVWaclWMBNU_k";
  var READ_ACTS = {
    "switch-contract": 1,
    "switch-task": 1,
    view: 1,
    "open-qp": 1,
    "qp-tab": 1,
    "back-ledger": 1,
    "open-inv": 1,
    "print-closeout": 1,
    "print-ntp": 1,
    "print-task-closeout": 1,
    "print-bulk-closeout": 1,
    "az-print": 1,
    "view-bulk-closeout": 1,
    "contrak-access": 1,
    "save-contrak-access": 1,
    "pick-home": 1,
    "pick-agreement": 1,
  };

  var sessionPicked = false;
  var cloudLabUsers = [];

  var BACKUP_FILE = "contrak-backup.json";
  var FS_DB = "contrak_fs_v1";
  var FS_STORE = "handles";
  var FS_KEY = "backupDir";
  var backupDirHandle = null;
  var backupDirName = "";
  var backupNeedsClick = false;
  var backupLastOk = 0;
  var backupLastErr = "";
  var backupTimer = 0;
  var backupSupported = typeof window.showDirectoryPicker === "function" && window.isSecureContext;

  function toast(msg) {
    var el = document.getElementById("toast");
    el.textContent = msg;
    el.style.display = "block";
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      el.style.display = "none";
    }, 2600);
  }

  function persistUi() {
    if (!state) return;
    state.ui = {
      contractId: ui.contractId,
      taskId: ui.taskId,
      qpId: ui.qpId,
      qpTab: ui.qpTab,
      invoiceId: ui.invoiceId,
      view: ui.view === "pick" ? "ledger" : ui.view,
    };
  }

  function restoreUi() {
    var s = state && state.ui;
    if (!s) return;
    if (s.contractId) ui.contractId = s.contractId;
    if (s.taskId) ui.taskId = s.taskId;
    if (s.qpId) ui.qpId = s.qpId;
    if (s.qpTab) ui.qpTab = s.qpTab;
    if (s.invoiceId) ui.invoiceId = s.invoiceId;
    if (sessionPicked && s.view && s.view !== "pick") ui.view = s.view;
  }

  function save(opts) {
    if (who.signedOut || who.foreign || who.locked) return;
    persistUi();
    var owner = "";
    try {
      owner = localStorage.getItem(OWNER_KEY) || "";
    } catch (e) {}
    try {
      if (!who.me || !owner || owner === who.me.id) {
        localStorage.setItem(STORE, JSON.stringify(state));
        if (who.me && !owner) localStorage.setItem(OWNER_KEY, who.me.id);
      }
    } catch (err) {
      toast("Could not save locally: " + err.message);
    }
    if (who.me) {
      E.noteSyncSeen(state);
      writeBookLocal(who.me.id, state, { dirty: true });
      sessionDirty[who.me.id] = readBooks()[who.me.id];
      schedulePush();
    }
    if (!(opts && opts.skipFolder)) scheduleBackupWrite();
  }

  function fsDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error("No IndexedDB"));
        return;
      }
      var req = indexedDB.open(FS_DB, 1);
      req.onupgradeneeded = function () {
        req.result.createObjectStore(FS_STORE);
      };
      req.onsuccess = function () {
        resolve(req.result);
      };
      req.onerror = function () {
        reject(req.error);
      };
    });
  }

  function fsGetHandle() {
    return fsDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = db.transaction(FS_STORE, "readonly").objectStore(FS_STORE).get(FS_KEY);
        req.onsuccess = function () {
          resolve(req.result || null);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function fsSetHandle(handle) {
    return fsDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = db.transaction(FS_STORE, "readwrite").objectStore(FS_STORE).put(handle, FS_KEY);
        req.onsuccess = function () {
          resolve();
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function fsClearHandle() {
    return fsDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = db.transaction(FS_STORE, "readwrite").objectStore(FS_STORE).delete(FS_KEY);
        req.onsuccess = function () {
          resolve();
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function folderBackupJson() {
    persistUi();
    return JSON.stringify(E.backupSnapshot(state, { kind: "folder" }), null, 2);
  }

  function backupPerm(handle, gesture) {
    if (!handle || typeof handle.queryPermission !== "function") {
      return Promise.resolve("denied");
    }
    return Promise.resolve(handle.queryPermission({ mode: "readwrite" })).then(function (perm) {
      if (perm === "granted" || perm === "denied" || !gesture) return perm;
      if (typeof handle.requestPermission !== "function") return perm;
      return handle.requestPermission({ mode: "readwrite" });
    });
  }

  function writeBackupFile(gesture) {
    if (!backupDirHandle) return Promise.resolve(false);
    return backupPerm(backupDirHandle, gesture)
      .then(function (perm) {
        if (perm !== "granted") {
          backupNeedsClick = perm !== "denied";
          backupLastErr = perm === "denied" ? "Folder permission denied" : "Needs a click to resume";
          return false;
        }
        backupNeedsClick = false;
        return backupDirHandle.getFileHandle(BACKUP_FILE, { create: true }).then(function (fileHandle) {
          return fileHandle.createWritable().then(function (writable) {
            return writable.write(folderBackupJson()).then(function () {
              return writable.close();
            });
          });
        }).then(function () {
          backupLastOk = Date.now();
          backupLastErr = "";
          return true;
        });
      })
      .catch(function (err) {
        backupLastErr = (err && err.message) || String(err);
        return false;
      });
  }

  function scheduleBackupWrite() {
    if (!backupDirHandle) return;
    clearTimeout(backupTimer);
    backupTimer = setTimeout(function () {
      writeBackupFile(false);
    }, 400);
  }

  function rememberHandle(handle) {
    backupDirHandle = handle || null;
    backupDirName = (handle && handle.name) || "";
    backupNeedsClick = false;
    backupLastErr = "";
  }

  function pickBackupFolder() {
    if (!backupSupported) {
      toast("Use Chrome or Edge on this computer to save to a folder");
      return Promise.resolve(false);
    }
    return window
      .showDirectoryPicker({ id: "contrak-backup", mode: "readwrite", startIn: "documents" })
      .then(function (handle) {
        rememberHandle(handle);
        return fsSetHandle(handle)
          .catch(function () {})
          .then(function () {
            return writeBackupFile(true);
          })
          .then(function (ok) {
            if (ok) toast("Saving " + BACKUP_FILE + " to " + backupDirName);
            else toast(backupLastErr || "Could not write to that folder");
            render();
            return ok;
          });
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") return false;
        toast("Folder pick failed: " + ((err && err.message) || err));
        return false;
      });
  }

  function stopBackupFolder() {
    rememberHandle(null);
    backupLastOk = 0;
    return fsClearHandle()
      .catch(function () {})
      .then(function () {
        toast("Stopped folder auto-save");
        render();
      });
  }

  function resumeBackupFolder() {
    if (!backupDirHandle) return pickBackupFolder();
    return writeBackupFile(true).then(function (ok) {
      if (ok) toast("Saved " + BACKUP_FILE + " to " + backupDirName);
      else toast(backupLastErr || "Could not write to that folder");
      render();
      return ok;
    });
  }

  function restoreBackupFolder() {
    if (!backupSupported) return Promise.resolve();
    return fsGetHandle()
      .then(function (handle) {
        if (!handle) return false;
        rememberHandle(handle);
        render();
        return true;
      })
      .catch(function () {});
  }

  function fmtBackupWhen() {
    if (!backupLastOk) return "";
    try {
      return new Date(backupLastOk).toLocaleString();
    } catch (e) {
      return "";
    }
  }

  function renderBackupBanner() {
    if (!backupDirHandle || !backupNeedsClick) return "";
    return (
      '<div class="backup-banner no-print">Folder backup needs a click this session. ' +
      '<button class="btn small" data-act="backup-resume">Save JSON to ' +
      esc(backupDirName || "your folder") +
      "</button></div>"
    );
  }

  function topChrome(c) {
    return renderHeader(c) + renderBackupBanner();
  }

  function deleteAgreement(id) {
    if (!isFinance()) {
      toast("Finance deletes IDIQ agreements");
      return;
    }
    var list = state.contracts || [];
    if (list.length < 2) {
      toast("Keep at least one agreement");
      return;
    }
    var target = null;
    list.forEach(function (x) {
      if (x.id === id) target = x;
    });
    if (!target) return;
    if (
      !confirm(
        "Delete agreement " +
          target.code +
          " and all of its tasks, QPs, NTPs, and invoices? This removes them on every signed-in device. This cannot be undone."
      )
    ) {
      return;
    }
    E.noteSyncRemoved(state, "contract", id);
    (target.tasks || []).forEach(function (taskRow) {
      E.noteSyncRemoved(state, "task", taskRow.id);
      (taskRow.qps || []).forEach(function (qpRow) {
        E.noteSyncRemoved(state, "qp", qpRow.id);
      });
    });
    state.contracts = list.filter(function (x) {
      return x.id !== id;
    });
    if (ui.contractId === id) {
      var next = state.contracts[0];
      ui.contractId = next.id;
      ui.taskId = next.tasks && next.tasks[0] && next.tasks[0].id;
      ui.qpId = null;
      ui.invoiceId = null;
      ui.view = "ledger";
      clearBulkUi();
    }
    save();
    toast("Deleted " + target.code);
    render();
  }

  function isFinance() {
    return state && state.role === "finance";
  }

  function tpl(c) {
    c = c || contract();
    var id = (c && c.templateId) || T.UNIT_PRICE_ID;
    var list = (state && state.templates) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return T.ensureShape(list[i]);
    }
    return T.ensureShape(T.byId(id));
  }

  function noun(c) {
    return tpl(c).assignmentNoun || "QP";
  }
  function nouns(c) {
    return tpl(c).assignmentNounPlural || "QPs";
  }
  function taskNoun(c) {
    return tpl(c).taskNoun || "Task";
  }
  function taskNouns(c) {
    return tpl(c).taskNounPlural || "Tasks";
  }
  function wf(c) {
    return tpl(c).workflow || {
      proposal: true,
      ntp: true,
      payItems: true,
      invoices: true,
      pspNtpGate: true,
    };
  }

  function optionList(values, selected) {
    return (values || [])
      .map(function (v) {
        return (
          '<option value="' +
          esc(v) +
          '"' +
          (v === selected ? " selected" : "") +
          ">" +
          esc(v) +
          "</option>"
        );
      })
      .join("");
  }

  function selectField(id, values, selected, dis) {
    var opts = (values || []).slice();
    if (selected && opts.indexOf(selected) < 0) opts.unshift(selected);
    return (
      '<select id="' +
      id +
      '"' +
      (dis || "") +
      ">" +
      optionList(opts, selected) +
      "</select>"
    );
  }

  function readPspmFromForm(q) {
    if (!q) return;
    E.ensurePspm(q);
    function chk(id) {
      var el = document.getElementById(id);
      return el ? !!el.checked : null;
    }
    var v;
    v = chk("pspWorkPlan");
    if (v != null) q.pspm.workPlan = v;
    v = chk("pspSchedule");
    if (v != null) q.pspm.schedule = v;
    v = chk("pspAudit");
    if (v != null) q.pspm.auditReview = v;
    v = chk("pspDbe");
    if (v != null) q.pspm.dbeGoal = v;
    v = chk("pspDbeNa");
    if (v != null) q.pspm.dbeNa = v;
    v = chk("pspFunding");
    if (v != null) q.pspm.fundingAuthorized = v;
    var est = document.getElementById("indepEst");
    if (est) q.independentEstimate = E.money(est.value);
  }

  function renderNtpGate(c, q) {
    if (wf(c).pspNtpGate === false) return "";
    E.ensurePspm(q);
    var gate = E.ntpGate(c, q);
    var steps = gate.steps
      .map(function (s) {
        return (
          '<div class="check"><div class="s ' +
          esc(s.status) +
          '">' +
          esc(s.status) +
          "</div><div><b>" +
          esc(s.label) +
          "</b><div class=\"muted\">" +
          esc(s.detail) +
          "</div></div></div>"
        );
      })
      .join("");
    var ready = gate.ready
      ? '<div class="banner info">PSPM §14 gate is complete. Issue the NTP. The NTP date is the earliest date work may begin.</div>'
      : '<div class="banner">PSPM §14 is not complete (' +
        gate.requiredFailCount +
        " item" +
        (gate.requiredFailCount === 1 ? "" : "s") +
        " remaining). You can still issue the letter; missing steps stay on the record.</div>";
    return (
      '<div class="card no-print"><h3>PSPM §14 — Notice to Proceed process</h3>' +
      "<p class=\"muted\">PM prepares the independent estimate, the consultant submits work plan / cost / schedule, CCC sends the proposal to Audit (and DBE if federal), then funding is authorized. CCC issues NTP and copies the PM. This desk prints the same Secretary letter you already mail.</p>" +
      ready +
      '<div class="checks">' +
      steps +
      "</div></div>"
    );
  }

  function makeAgreement(opts) {
    opts = opts || {};
    var templateId = opts.templateId || T.UNIT_PRICE_ID;
    var template = null;
    var list = (state && state.templates) || T.defaults();
    list.forEach(function (x) {
      if (x.id === templateId) template = x;
    });
    if (!template) template = T.byId(templateId);
    template = T.ensureShape(template);
    var payItems = [];
    if (template.workflow.payItems) {
      if (template.seedCatalog === "subsurface" && window.PsaCatalog) {
        payItems = window.PsaCatalog.cloneCatalog();
      }
    }
    var code = String(opts.code || "").trim();
    return {
      id: code || E.uid("agr"),
      code: code || "NEW",
      title: opts.title || "",
      rfp: opts.rfp || "",
      contractor: opts.contractor || "",
      pm: opts.pm || "",
      managerId: opts.managerId || "",
      cap: E.money(opts.cap || 0),
      agreementType: "IDIQ",
      term: opts.term || "Three-year term with two possible one-year extensions",
      paymentMethod:
        opts.paymentMethod ||
        E.paymentMethodFromPayItems(template.workflow.payItems),
      funding: opts.funding || (template.workflow.payItems ? "Federal; CFDA 20.205" : ""),
      historical: !!opts.historical,
      templateId: template.id,
      letterhead: E.ensureLetterhead({
        contractor: opts.contractor || "",
        letterhead: opts.letterhead || {},
      }),
      payItems: payItems,
      tasks: [E.emptyTask("1", 0)],
    };
  }

  function makeIdiq(code, contractor) {
    return makeAgreement({
      code: code,
      contractor: contractor,
      title: "Subsurface Investigation Services",
      rfp: "2216-2217F",
      cap: 3000000,
      agreementType: "IDIQ",
      term: "Three-year term with two possible one-year extensions",
      paymentMethod: "Cost per unit of work",
      funding: "Federal; CFDA 20.205",
      templateId: T.UNIT_PRICE_ID,
    });
  }

  function hydrateHistorical(raw) {
    var c = JSON.parse(JSON.stringify(raw));
    c.payItems = window.PsaCatalog.cloneCatalog();
    var prices = window.PsaSeed && window.PsaSeed.pricesFor(c.code);
    if (prices) c.payItems = window.PsaCatalog.applyPrices(c.payItems, prices);
    if (c.code === "2018F") {
      c.payItems.forEach(function (it) {
        if (it.code === "GPS") {
          it.unit = "LS";
          it.unitMeasure = "LS";
        }
      });
    }
    c.rfp = c.code;
    c.agreementType = "IDIQ";
    c.paymentMethod = c.paymentMethod || "Cost per unit of work";
    c.funding = c.funding || "Federal; CFDA 20.205";
    c.term = c.term || "Three-year term with two possible one-year extensions";
    if (!c.templateId) c.templateId = T.UNIT_PRICE_ID;
    var poSum = (c.tasks || []).reduce(function (s, t) {
      return s + Number(t.poAmount || 0);
    }, 0);
    if (poSum > Number(c.cap || 0)) c.cap = poSum;
    (c.tasks || []).forEach(function (t) {
      (t.qps || []).forEach(function (q) {
        if (!q.proposal) q.proposal = { status: "draft", lines: [], reviewNotes: "" };
        if (!q.ntpLines) q.ntpLines = [];
      });
    });
    if (window.PsaSeed && window.PsaSeed.applyPackets) window.PsaSeed.applyPackets(c);
    c.letterhead = E.ensureLetterhead(c);
    return c;
  }

  function defaultState() {
    var hist = window.PSA_SEED_HISTORICAL;
    return T.migrateState({
      version: 2,
      role: "pm",
      orgName: "DelDOT Materials & Research",
      pm: "",
      templates: T.defaults(),
      contracts: [
        makeIdiq("2216F", "Contractor 2216F (pending award)"),
        makeIdiq("2217F", "Contractor 2217F (pending award)"),
        hydrateHistorical(hist.cgc2019),
        hydrateHistorical(hist.hcea2018),
      ],
    });
  }

  function readActor() {
    try {
      var raw = sessionStorage.getItem("st_current_user");
      if (!raw) return null;
      var u = JSON.parse(raw);
      if (!u || !u.id) return null;
      return { id: String(u.id), name: u.name || "User", labRole: u.role || "" };
    } catch (e) {
      return null;
    }
  }
  function readAccess() {
    try {
      return JSON.parse(localStorage.getItem(ACCESS_KEY) || "{}");
    } catch (e) {
      return {};
    }
  }
  function writeAccess(map) {
    localStorage.setItem(ACCESS_KEY, JSON.stringify(map || {}));
  }
  function grantFor(actor, map) {
    if (!actor) return null;
    var row = map[actor.id];
    if (row && row.role === "none") return null;
    if (row && (row.role === "admin" || row.role === "user")) return row;
    if (actor.labRole === "admin") return { role: "admin", scope: "all", viewIds: [] };
    return null;
  }
  function labUsers() {
    var local = [];
    try {
      local = JSON.parse(localStorage.getItem("st_users") || "[]");
    } catch (e) {
      local = [];
    }
    if (!Array.isArray(local)) local = [];
    var byId = {};
    local.concat(cloudLabUsers).forEach(function (u) {
      if (u && u.id) byId[String(u.id)] = u;
    });
    if (who.me && who.me.id && !byId[String(who.me.id)]) {
      byId[String(who.me.id)] = { id: who.me.id, name: who.me.name, role: who.me.labRole || "" };
    }
    return Object.keys(byId).map(function (id) {
      return byId[id];
    });
  }
  function labUserById(id) {
    return M.findLabUser(labUsers(), id);
  }
  function personName(id) {
    var u = labUserById(id);
    if (u) return u.name || id;
    if (who.me && who.me.id === id) return who.me.name;
    return id;
  }
  function managerSelectHtml(id, contract, dis) {
    var selectedId = contract && contract.managerId ? String(contract.managerId) : String(contract || "");
    if (contract && typeof contract === "object") selectedId = String(contract.managerId || "");
    else selectedId = String(contract || "");
    var savedName = contract && typeof contract === "object" ? String(contract.pm || "").trim() : "";
    var users = M.labUserOptions(labUsers());
    var known = users.some(function (u) {
      return String(u.id) === selectedId;
    });
    var opts =
      '<option value="">Select a LabTrak person</option>' +
      users
        .map(function (u) {
          return (
            '<option value="' +
            esc(u.id) +
            '"' +
            (String(u.id) === selectedId ? " selected" : "") +
            ">" +
            esc(u.name || u.id) +
            "</option>"
          );
        })
        .join("");
    if (savedName && selectedId && !known) {
      opts +=
        '<option value="' +
        esc(selectedId) +
        '" selected>' +
        esc(savedName) +
        " (LabTrak id " +
        esc(selectedId) +
        ")</option>";
    } else if (savedName && !selectedId) {
      opts +=
        '<option value="" disabled selected>' +
        esc(savedName) +
        " (not linked in LabTrak)</option>";
    }
    return (
      '<label class="f">Contract manager<select id="' +
      esc(id) +
      '"' +
      (dis || "") +
      ">" +
      opts +
      "</select></label>"
    );
  }
  function applyManagerToContract(agr, userId) {
    var user = labUserById(userId);
    if (!user && userId && who.me && String(who.me.id) === String(userId)) {
      user = { id: who.me.id, name: who.me.name, role: who.me.labRole || "" };
    }
    return M.attachManager(agr, user);
  }
  function linkManagerInLabTrak(userId) {
    var map = M.ensureManagerGrant(readAccess(), userId);
    writeAccess(map);
    who.grant = grantFor(who.me, map);
    var row = map[userId];
    if (!row) return Promise.resolve(false);
    var client = contrakClient();
    if (!client) return Promise.resolve(false);
    var now = new Date().toISOString();
    var actor = (who.me && who.me.id) || "";
    var payload = {
      user_id: userId,
      contrak_role: row.role,
      contrak_scope: row.scope || "own",
      view_ids: row.viewIds || [],
      updated_at: now,
      updated_by: actor,
      created_by: actor,
    };
    return Promise.resolve(client.from("contrak_access").upsert(payload, { onConflict: "user_id" }))
      .then(function (res) {
        if (res && res.error && contrakActorColumnMissing(res.error)) {
          return client.from("contrak_access").upsert(
            {
              user_id: payload.user_id,
              contrak_role: payload.contrak_role,
              contrak_scope: payload.contrak_scope,
              view_ids: payload.view_ids,
              updated_at: payload.updated_at,
            },
            { onConflict: "user_id" }
          );
        }
        return res;
      })
      .then(function (res) {
        return !(res && res.error);
      })
      .catch(function () {
        return false;
      });
  }
  function openAgreement(id) {
    var list = (state && state.contracts) || [];
    var found = null;
    list.forEach(function (x) {
      if (String(x.id) === String(id)) found = x;
    });
    if (!found) {
      toast("That professional services agreement is not in this book");
      return;
    }
    sessionPicked = true;
    ui.contractId = found.id;
    ui.taskId = found.tasks && found.tasks[0] && found.tasks[0].id;
    ui.qpId = null;
    ui.invoiceId = null;
    ui.view = "ledger";
    clearBulkUi();
    render();
  }
  function showPicker() {
    sessionPicked = false;
    ui.view = "pick";
    ui.qpId = null;
    ui.invoiceId = null;
    clearBulkUi();
    render();
  }
  function canAssign() {
    if (!who.me) return false;
    if (who.me.labRole === "admin") return true;
    return !!(who.grant && who.grant.role === "admin");
  }
  function visibleIds() {
    if (!who.me || !who.grant) return [];
    var map = readAccess();
    var ids = who.grant.role === "admin" || who.grant.scope === "all"
      ? Object.keys(map).filter(function (id) {
          var row = map[id];
          return row && (row.role === "user" || row.role === "admin");
        })
      : [who.me.id].concat(who.grant.viewIds || []);
    if (ids.indexOf(who.me.id) < 0) ids.unshift(who.me.id);
    var seen = {};
    return ids.filter(function (id) {
      if (!id || seen[id]) return false;
      seen[id] = true;
      if (id === who.me.id) return true;
      var row = map[id];
      return !!(row && (row.role === "user" || row.role === "admin"));
    });
  }
  function readBooks() {
    try {
      return JSON.parse(localStorage.getItem(BOOKS_KEY) || "{}");
    } catch (e) {
      return {};
    }
  }
  function writeBookLocal(id, st, opts) {
    opts = opts || {};
    var books = readBooks();
    var prev = books[id] || {};
    books[id] = {
      state: JSON.parse(JSON.stringify(st)),
      updatedAt: opts.updatedAt || new Date().toISOString(),
      dirty: opts.dirty != null ? !!opts.dirty : true,
      pushedAt: opts.pushedAt != null ? opts.pushedAt : prev.pushedAt || "",
    };
    localStorage.setItem(BOOKS_KEY, JSON.stringify(books));
  }
  function cloudCopy(st) {
    var copy = JSON.parse(JSON.stringify(st || {}));
    delete copy.ui;
    return copy;
  }
  function mixHash(h, text) {
    text = String(text);
    var a = h[0];
    var b = h[1];
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      a = (Math.imul(a, 33) ^ c) >>> 0;
      b = (Math.imul(b, 31) ^ c) >>> 0;
    }
    h[0] = a;
    h[1] = b;
  }
  function hashAny(value, h, skipUi) {
    if (Array.isArray(value)) {
      mixHash(h, "[");
      for (var i = 0; i < value.length; i++) hashAny(value[i], h, false);
      mixHash(h, "]");
      return;
    }
    if (value && typeof value === "object") {
      var keys = Object.keys(value);
      if (skipUi) {
        keys = keys.filter(function (key) {
          return key !== "ui";
        });
      }
      keys.sort();
      mixHash(h, "{");
      for (var k = 0; k < keys.length; k++) {
        mixHash(h, keys[k]);
        hashAny(value[keys[k]], h, false);
      }
      mixHash(h, "}");
      return;
    }
    mixHash(h, value === undefined ? "u" : JSON.stringify(value));
  }
  function ledgerSig(st) {
    try {
      var h = [2166136261, 5381];
      hashAny(st || {}, h, true);
      return h[0].toString(16) + ":" + h[1].toString(16);
    } catch (e) {
      return "";
    }
  }
  var CONTRAK_PAGE = 1000;
  var CONTRAK_PAGE_MIN = 20;
  var CONTRAK_BUILD = "2026.12.09-open";
  var sessionDirty = {};
  var sourceHadCloud = false;
  function contrakRangeNotAllowed(err) {
    var msg = String((err && (err.message || err.details || err.code || err)) || "");
    return /PGRST103|416|not satisfiable|max.rows|requested range|range header/i.test(msg);
  }
  function contrakActorColumnMissing(err) {
    var msg = String((err && (err.message || err.details || err.code || err)) || "");
    return /created_by|updated_by|schema cache|PGRST204/i.test(msg);
  }
  /* Page until a request comes back empty. A short page is not "the last page":
     PostgREST silently truncates to db-max-rows (often 30). Asking for 1000 and
     getting 30 used to stop the loop, so a phone showed ~30 ConTrak books. */
  async function fetchAllContrakRows(makeQuery, pageSize, orderCol) {
    var size = pageSize || CONTRAK_PAGE;
    var col = orderCol || "user_id";
    var rows = [];
    var seen = {};
    var from = 0;
    while (from < 500000) {
      var res;
      try {
        res = await makeQuery().order(col, { ascending: true }).range(from, from + size - 1);
      } catch (err) {
        if (contrakRangeNotAllowed(err) && size > CONTRAK_PAGE_MIN) {
          size = Math.max(CONTRAK_PAGE_MIN, Math.floor(size / 2));
          continue;
        }
        throw err;
      }
      if (res.error) {
        if (contrakRangeNotAllowed(res.error) && size > CONTRAK_PAGE_MIN) {
          size = Math.max(CONTRAK_PAGE_MIN, Math.floor(size / 2));
          continue;
        }
        throw res.error;
      }
      var batch = res.data || [];
      if (!batch.length) break;
      var key = (batch[0] && batch[0].user_id != null) ? "user_id" : col;
      if (batch[0] && batch[0][key] != null) {
        var added = 0;
        batch.forEach(function (row) {
          if (!row || row[key] == null || seen[row[key]]) return;
          seen[row[key]] = true;
          rows.push(row);
          added++;
        });
        if (!added) break;
      } else {
        rows.push.apply(rows, batch);
      }
      from += batch.length;
    }
    return rows;
  }
  /* Cloud rows are the working books. Pending upserts are in-flight saves only.
     Local-only leftovers are not kept here — they upload first, then appear from cloud. */
  function buildContrakWorkingBooks(cloudRows, pendingById) {
    var byId = {};
    (cloudRows || []).forEach(function (row) {
      if (!row || !row.user_id || !row.state) return;
      byId[row.user_id] = {
        state: row.state,
        updatedAt: row.updated_at || "",
        dirty: false,
        pushedAt: row.updated_at || "",
        created_by: row.created_by || "",
        updated_by: row.updated_by || "",
      };
    });
    Object.keys(pendingById || {}).forEach(function (id) {
      var row = pendingById[id];
      if (!row || !row.state) return;
      var cur = byId[id];
      var rowTs = Date.parse(row.updatedAt || row.updated_at || "") || 0;
      var curTs = cur ? (Date.parse(cur.updatedAt || cur.updated_at || "") || 0) : 0;
      if (!cur || rowTs >= curTs) byId[id] = row;
    });
    return byId;
  }
  function leftoverLocalBooks() {
    var books = readBooks();
    if (who.me && !books[who.me.id]) {
      try {
        var raw = localStorage.getItem(STORE);
        if (raw) {
          var parsed = E.parseBackup(raw);
          var st = T.migrateState(parsed && parsed.state ? parsed.state : parsed);
          if (st) {
            books[who.me.id] = {
              state: st,
              updatedAt: new Date().toISOString(),
              dirty: true,
            };
          }
        }
      } catch (e) {}
    }
    return books;
  }
  function leftoverLocalAccess() {
    return readAccess();
  }
  function contrakUnreachableMessage(err) {
    var msg = String((err && (err.message || err.details || err.hint || err.code || err)) || "");
    if (/jwt|not authenticated|sign in|401/i.test(msg)) {
      return "Sign in to LabTrak again. ConTrak will not use this device's saved books.";
    }
    if (/contrak_books|contrak_access|schema cache|does not exist|PGRST205/i.test(msg)) {
      return "ConTrak tables are missing. In LabTrak Settings, choose Copy ConTrak SQL and run it once. ConTrak will not use this device's saved books.";
    }
    if (msg && msg !== "offline") return "The lab database is unreachable. ConTrak will not use this device's saved books. " + msg;
    return "The lab database is unreachable. ConTrak will not use this device's saved books.";
  }
  function setContrakSourceUnreachable(err) {
    who.sourceState = "error";
    who.cloudNote = contrakUnreachableMessage(err);
    paintCloudNote();
  }
  function typingInApp() {
    var active = document.activeElement;
    return !!(active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));
  }
  function sbUrl() {
    try {
      return localStorage.getItem("labtrak_sb_url") || SB_URL;
    } catch (e) {
      return SB_URL;
    }
  }
  function sbKey() {
    try {
      return localStorage.getItem("labtrak_sb_anon_key") || SB_KEY;
    } catch (e) {
      return SB_KEY;
    }
  }
  var liveToken = "";
  function rememberToken() {
    var client = contrakClient();
    if (!client || !client.auth || typeof client.auth.getSession !== "function") return Promise.resolve("");
    return client.auth.getSession().then(function (res) {
      var token = res && res.data && res.data.session && res.data.session.access_token;
      if (token) liveToken = token;
      return token || "";
    }).catch(function () {
      return liveToken;
    });
  }
  function paintCloudNote() {
    var el = document.getElementById("contrak-cloud-note");
    if (!who.cloudNote) {
      if (el && el.parentNode) el.parentNode.removeChild(el);
      return;
    }
    if (el) {
      el.textContent = who.cloudNote;
      return;
    }
    if (!typingInApp()) render();
  }
  function cloudFail(err) {
    setContrakSourceUnreachable(err);
  }
  function ownState() {
    if (who.me && !who.foreign && who.viewId === who.me.id) return state;
    var book = who.me && readBooks()[who.me.id];
    return book && book.state ? book.state : null;
  }
  function storeOwnBook(next, at, dirty) {
    var onOwnScreen = who.me && !who.foreign && (who.viewId || who.me.id) === who.me.id;
    if (onOwnScreen) {
      var before = ledgerSig(state);
      var uiKeep = state && state.ui;
      state = T.migrateState(next);
      if (uiKeep) state.ui = uiKeep;
      applyRestoredState();
      writeBookLocal(who.me.id, state, {
        updatedAt: at,
        dirty: !!dirty,
        pushedAt: dirty ? undefined : at,
      });
      if (ledgerSig(state) !== before && !typingInApp()) render();
      return;
    }
    writeBookLocal(who.me.id, next, {
      updatedAt: at,
      dirty: !!dirty,
      pushedAt: dirty ? undefined : at,
    });
  }
  function contrakClient() {
    if (who.client) return who.client;
    try {
      if (!window.supabase || !window.supabase.createClient) {
        return null;
      }
      var url = localStorage.getItem("labtrak_sb_url") || SB_URL;
      var key = localStorage.getItem("labtrak_sb_anon_key") || SB_KEY;
      who.client = window.supabase.createClient(url, key, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      });
    } catch (e) {
      return null;
    }
    return who.client;
  }
  function waitForSupabase() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve(true);
    return new Promise(function (resolve) {
      var settled = false;
      function done(ok) {
        if (settled) return;
        settled = true;
        resolve(!!ok);
      }
      function ready() {
        return !!(window.supabase && window.supabase.createClient);
      }
      var el = document.getElementById("contrak-supabase");
      if (el) {
        el.addEventListener("load", function () {
          if (ready()) done(true);
        });
        el.addEventListener("error", function () {
          done(false);
        });
      }
      var n = 0;
      var t = setInterval(function () {
        n += 1;
        if (ready()) {
          clearInterval(t);
          done(true);
        } else if (n > 800) {
          clearInterval(t);
          done(false);
        }
      }, 25);
    });
  }
  var bookPushTimer = null;
  var cloudChain = Promise.resolve();
  function enqueueCloud(work) {
    cloudChain = cloudChain.then(work, work);
    return cloudChain;
  }
  function schedulePush() {
    if (who.signedOut || who.foreign || who.locked || !who.me) return;
    clearTimeout(bookPushTimer);
    bookPushTimer = setTimeout(function () {
      enqueueCloud(function () {
        return pushBookNow();
      });
    }, 200);
  }
  function pushBook() {
    schedulePush();
  }
  function stampContrakBook(id, stateCopy, at) {
    var actor = (who.me && who.me.id) || "";
    return {
      user_id: id,
      state: stateCopy,
      updated_at: at,
      updated_by: actor,
      created_by: actor,
    };
  }
  function upsertContrakBook(client, row) {
    return Promise.resolve(client.from("contrak_books").upsert(row, { onConflict: "user_id" })).then(function (up) {
      if (up && up.error && contrakActorColumnMissing(up.error)) {
        var stripped = { user_id: row.user_id, state: row.state, updated_at: row.updated_at };
        return client.from("contrak_books").upsert(stripped, { onConflict: "user_id" });
      }
      return up;
    });
  }
  function pushBookNow() {
    var client = contrakClient();
    var id = who.me && who.me.id;
    var local = ownState();
    if (!client || !id || !local || who.signedOut || who.locked) return Promise.resolve();
    var sentAt = new Date().toISOString();
    return rememberToken().then(function (token) {
      if (!token) {
        cloudFail({ message: "Sign in to LabTrak again." });
        return null;
      }
      var payload = cloudCopy(ownState() || local);
      E.noteSyncSeen(payload);
      return upsertContrakBook(client, stampContrakBook(id, payload, sentAt)).then(function (up) {
        if (up && up.error) throw up.error;
        storeOwnBook(payload, sentAt, false);
        delete sessionDirty[id];
        who.sourceState = "ok";
        who.cloudNote = "";
        paintCloudNote();
      });
    }).catch(function (err) {
      cloudFail(err);
    });
  }
  function flushBookOnLeave() {
    var id = who.me && who.me.id;
    var book = id && readBooks()[id];
    if (!id || !liveToken || !book || !book.dirty) return;
    var payload = stampContrakBook(id, cloudCopy(ownState() || book.state), new Date().toISOString());
    try {
      fetch(sbUrl() + "/rest/v1/contrak_books?on_conflict=user_id", {
        method: "POST",
        keepalive: true,
        headers: {
          apikey: sbKey(),
          Authorization: "Bearer " + liveToken,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates",
        },
        body: JSON.stringify(payload),
      });
    } catch (e) {}
  }
  function emptyPickerState() {
    var st = defaultState();
    st.contracts = [];
    return st;
  }
  function bootWho() {
    who.me = readActor();
    who.locked = false;
    who.foreign = false;
    who.sourceState = who.sourceState || "loading";
    sessionPicked = false;
    ui.view = "pick";
    if (!who.me) return;
    who.viewId = who.me.id;
    who.grant = grantFor(who.me, readAccess());
    state = emptyPickerState();
    applyRestoredState();
  }
  function switchWho(id) {
    if (visibleIds().indexOf(id) < 0) return;
    if (!who.foreign && who.viewId === who.me.id) save({ skipFolder: true });
    who.viewId = id;
    who.foreign = id !== who.me.id;
    var book = readBooks()[id];
    state = book && book.state ? T.migrateState(book.state) : defaultState();
    sessionPicked = false;
    ui.view = "pick";
    applyRestoredState();
    render();
  }
  function pullCloud() {
    return enqueueCloud(function () {
      return pullCloudNow();
    });
  }
  function pullLabUsersNow(client) {
    if (!client) return Promise.resolve(labUsers());
    return fetchAllContrakRows(function () {
      return client.from("st_users").select("id,name,role");
    }, null, "id").then(function (rows) {
      cloudLabUsers = (rows || []).filter(function (u) {
        return u && u.id;
      });
      return cloudLabUsers;
    }).catch(function () {
      return labUsers();
    });
  }
  function applyAccessRows(rows) {
    var map = {};
    (rows || []).forEach(function (row) {
      if (!row || !row.user_id) return;
      map[row.user_id] = {
        role: row.contrak_role || "none",
        scope: row.contrak_scope || "own",
        viewIds: Array.isArray(row.view_ids) ? row.view_ids : [],
      };
    });
    writeAccess(map);
    who.grant = grantFor(who.me, map);
    if (!who.grant) {
      who.locked = true;
    } else {
      who.locked = false;
    }
    return map;
  }
  function applyWorkingBooks(books) {
    try {
      localStorage.setItem(BOOKS_KEY, JSON.stringify(books || {}));
    } catch (e) {}
    if (who.locked || !who.me) return;
    var viewing = who.viewId || who.me.id;
    var shown = books[viewing];
    var next = shown && shown.state ? T.migrateState(shown.state) : defaultState();
    var keepUi = state && state.ui;
    if (keepUi) next.ui = keepUi;
    if (ledgerSig(next) !== ledgerSig(state)) {
      state = next;
      applyRestoredState();
      if (!typingInApp()) render();
    }
  }
  function pushLeftoverContrakAccess(client, cloudIds) {
    var local = leftoverLocalAccess();
    var actor = (who.me && who.me.id) || "";
    var now = new Date().toISOString();
    var rows = Object.keys(local || {}).filter(function (id) {
      return id && !cloudIds[id] && local[id] && local[id].role && local[id].role !== "none";
    }).map(function (id) {
      return {
        user_id: id,
        contrak_role: local[id].role,
        contrak_scope: local[id].scope || "own",
        view_ids: local[id].viewIds || [],
        updated_at: now,
        updated_by: actor,
        created_by: actor,
      };
    });
    if (!rows.length) return Promise.resolve(false);
    return Promise.resolve(client.from("contrak_access").upsert(rows, { onConflict: "user_id" })).then(function (up) {
      if (up && up.error && contrakActorColumnMissing(up.error)) {
        var stripped = rows.map(function (row) {
          return {
            user_id: row.user_id,
            contrak_role: row.contrak_role,
            contrak_scope: row.contrak_scope,
            view_ids: row.view_ids,
            updated_at: row.updated_at,
          };
        });
        return client.from("contrak_access").upsert(stripped, { onConflict: "user_id" });
      }
      return up;
    }).then(function (up) {
      if (up && up.error) throw up.error;
      return true;
    }).catch(function () {
      return true;
    });
  }
  function pushLeftoverContrakBooks(client, cloudIds) {
    var local = leftoverLocalBooks();
    var uploads = Object.keys(local || {}).filter(function (id) {
      return id && !cloudIds[id] && local[id] && local[id].state;
    });
    if (!uploads.length) return Promise.resolve(false);
    var chain = Promise.resolve();
    uploads.forEach(function (id) {
      chain = chain.then(function () {
        var sentAt = local[id].updatedAt || new Date().toISOString();
        return upsertContrakBook(client, stampContrakBook(id, cloudCopy(local[id].state), sentAt));
      });
    });
    return chain.then(function () {
      return true;
    }).catch(function () {
      return true;
    });
  }
  function fetchContrakAccessRows(client) {
    return fetchAllContrakRows(function () {
      return client.from("contrak_access").select("user_id,contrak_role,contrak_scope,view_ids");
    }, null, "user_id");
  }
  function fetchContrakBookRows(client, onlyUserId) {
    function query(cols) {
      if (onlyUserId) {
        return Promise.resolve(client.from("contrak_books").select(cols).eq("user_id", onlyUserId)).then(function (res) {
          if (res.error) throw res.error;
          return res.data || [];
        });
      }
      return fetchAllContrakRows(function () {
        return client.from("contrak_books").select(cols);
      }, null, "user_id");
    }
    return query("user_id,state,updated_at,created_by,updated_by").catch(function (err) {
      if (contrakActorColumnMissing(err)) {
        return query("user_id,state,updated_at");
      }
      throw err;
    });
  }
  function cloudIdSet(rows, key) {
    var ids = {};
    (rows || []).forEach(function (row) {
      if (row && row[key]) ids[row[key]] = true;
    });
    return ids;
  }
  function markContrakCloudOk() {
    sourceHadCloud = true;
    who.sourceState = "ok";
    who.cloudNote = "";
    paintCloudNote();
  }
  function applyViewingCloudBooks(bookRows) {
    var viewing = who.viewId || (who.me && who.me.id);
    var working = buildContrakWorkingBooks(bookRows, sessionDirty);
    var shown = viewing && working[viewing];
    var next = shown && shown.state ? T.migrateState(shown.state) : emptyPickerState();
    var keepUi = state && state.ui;
    if (keepUi) next.ui = keepUi;
    state = next;
    applyRestoredState();
  }
  function finishContrakCloudSync(client, accessRows) {
    return pushLeftoverContrakAccess(client, cloudIdSet(accessRows, "user_id")).then(function (uploadedAccess) {
      var accessP = uploadedAccess ? fetchContrakAccessRows(client) : Promise.resolve(accessRows);
      return accessP.then(function (rows) {
        applyAccessRows(rows);
        if (who.locked) {
          markContrakCloudOk();
          if (!typingInApp()) render();
          return null;
        }
        return fetchContrakBookRows(client, null).then(function (bookRows) {
          return pushLeftoverContrakBooks(client, cloudIdSet(bookRows, "user_id")).then(function (uploadedBooks) {
            var booksP = uploadedBooks ? fetchContrakBookRows(client, null) : Promise.resolve(bookRows);
            return booksP.then(function (finalRows) {
              var working = buildContrakWorkingBooks(finalRows, sessionDirty);
              applyWorkingBooks(working);
              markContrakCloudOk();
              if (!typingInApp()) render();
              var mine = who.me && who.me.id;
              if (mine && (!working[mine] || !working[mine].state) && !who.locked) {
                if (!state || !(state.contracts && state.contracts.length)) {
                  state = defaultState();
                  applyRestoredState();
                }
                return pushBookNow();
              }
            });
          });
        });
      });
    });
  }
  function paintContrakPickerFromCloud(client) {
    var accessP = fetchContrakAccessRows(client);
    // The quick own-book read paints the first load fast. Once the cloud has answered,
    // the all-books read in finishContrakCloudSync already carries this user's book, so a
    // repeat poll does not read it twice.
    var myBookP = (sourceHadCloud && !who.locked)
      ? Promise.resolve([])
      : fetchContrakBookRows(client, who.me && who.me.id);
    pullLabUsersNow(client).then(function () {
      if (!who.signedOut && !who.locked && !typingInApp()) render();
    }).catch(function () {});
    return Promise.all([accessP, myBookP]).then(function (pair) {
      var accessRows = pair[0] || [];
      var myBookRows = pair[1] || [];
      applyAccessRows(accessRows);
      if (!who.locked && myBookRows.length) {
        applyViewingCloudBooks(myBookRows);
        markContrakCloudOk();
      } else if (who.locked) {
        markContrakCloudOk();
      }
      if (!typingInApp()) render();
      return finishContrakCloudSync(client, accessRows);
    });
  }
  function pullCloudNow() {
    var client = contrakClient();
    if (!who.me || who.signedOut) return Promise.resolve();
    if (!client) {
      cloudFail({ message: "The lab database is not configured." });
      if (!typingInApp()) render();
      return Promise.resolve();
    }
    return rememberToken().then(function (token) {
      if (!token) {
        who.signedOut = true;
        if (!typingInApp()) render();
        return null;
      }
      return paintContrakPickerFromCloud(client);
    }).catch(function (err) {
      cloudFail(err);
      if (!sourceHadCloud && !typingInApp()) render();
    });
  }
  function whoBar() {
    if (!who.me || who.locked) return "";
    var ids = visibleIds();
    var opts = ids
      .map(function (id) {
        var label = personName(id);
        if (id === who.me.id) label += " (you)";
        return (
          '<option value="' +
          esc(id) +
          '"' +
          (id === who.viewId ? " selected" : "") +
          ">" +
          esc(label) +
          "</option>"
        );
      })
      .join("");
    var accessBtn = canAssign()
      ? '<button type="button" class="btn small" data-act="contrak-access"' +
        (ui.view === "access" ? ' style="border-color:var(--accent2)"' : "") +
        ">Access</button>"
      : "";
    return (
      '<label class="who-switch" id="contrak-who">Viewing <select data-act="switch-who">' +
      opts +
      "</select></label>" +
      accessBtn
    );
  }
  function whoBanner() {
    if (who.foreign) {
      return (
        '<div class="backup-banner" id="contrak-readonly">Read only. This is ' +
        esc(personName(who.viewId)) +
        "'s ConTrak.</div>"
      );
    }
    if (who.sourceState === "error" || who.cloudNote) {
      return (
        '<div class="backup-banner" id="contrak-cloud-note">' +
        esc(who.cloudNote || contrakUnreachableMessage("offline")) +
        "</div>"
      );
    }
    if (who.sourceState === "loading") {
      return '<div class="backup-banner" id="contrak-cloud-note">Loading ConTrak from LabTrak…</div>';
    }
    return "";
  }
  function renderAccess() {
    var users = labUsers().filter(function (u) {
      return u && u.role !== "supplier";
    });
    var map = readAccess();
    if (!users.length) {
      return '<p class="muted">Sign in from LabTrak first so this list has people.</p>';
    }
    function shown(u) {
      if (map[u.id]) return map[u.id];
      if (u.role === "admin") return { role: "admin", scope: "all", viewIds: [] };
      return { role: "none", scope: "own", viewIds: [] };
    }
    function val(row) {
      if (!row || row.role === "none") return "none";
      if (row.role === "admin") return "admin";
      if (row.scope === "all") return "all";
      return "own";
    }
    return (
      '<h2>ConTrak access</h2>' +
      '<p class="muted">ConTrak admin sees every assigned book and sets this list. All M/R contracts opens every assigned book. Their contracts is that person\'s book, plus anyone checked under Can open. A contract manager on an IDIQ is a LabTrak person — assigning them here or on the agreement links that grant. Field control stays on No ConTrak.</p>' +
      users
        .map(function (u) {
          var row = shown(u);
          var v = val(row);
          var opts = [
            ["none", "No ConTrak"],
            ["own", "Their contracts"],
            ["all", "All M/R contracts"],
            ["admin", "ConTrak admin"],
          ]
            .map(function (pair) {
              return (
                '<option value="' +
                pair[0] +
                '"' +
                (pair[0] === v ? " selected" : "") +
                ">" +
                pair[1] +
                "</option>"
              );
            })
            .join("");
          var views = "";
          if (v === "own") {
            var targets = users.filter(function (o) {
              return o.id !== u.id && val(shown(o)) !== "none";
            });
            var have = row.viewIds || [];
            views =
              '<div style="margin-top:8px;font-size:12px;color:var(--muted)">Can open</div>' +
              (targets.length
                ? targets
                    .map(function (o) {
                      return (
                        '<label class="chk"><input type="checkbox" data-ct-view="' +
                        esc(u.id) +
                        '" data-ct-target="' +
                        esc(o.id) +
                        '"' +
                        (have.indexOf(o.id) >= 0 ? " checked" : "") +
                        "> " +
                        esc(o.name || o.id) +
                        "</label>"
                      );
                    })
                    .join("")
                : '<div class="muted">Nobody else has ConTrak yet.</div>');
          }
          return (
            '<div class="panel" style="padding:12px;margin:0 0 10px">' +
            "<b>" +
            esc(u.name || u.id) +
            "</b>" +
            '<div class="muted" style="margin-bottom:6px">' +
            esc(u.role || "") +
            "</div>" +
            '<select data-ct-user="' +
            esc(u.id) +
            '" data-ct-role="' +
            esc(u.role || "") +
            '">' +
            opts +
            "</select>" +
            views +
            "</div>"
          );
        })
        .join("") +
      '<button class="btn primary" data-act="save-contrak-access">Save ConTrak access</button>'
    );
  }
  function saveAccessFromForm() {
    if (!canAssign()) return;
    var root = document.getElementById("app");
    var map = {};
    root.querySelectorAll("select[data-ct-user]").forEach(function (sel) {
      var id = sel.getAttribute("data-ct-user");
      var v = sel.value;
      if (v === "none") {
        if (sel.getAttribute("data-ct-role") === "admin") map[id] = { role: "none", scope: "own", viewIds: [] };
        return;
      }
      if (v === "admin") map[id] = { role: "admin", scope: "all", viewIds: [] };
      else if (v === "all") map[id] = { role: "user", scope: "all", viewIds: [] };
      else {
        var viewIds = [];
        root.querySelectorAll('input[data-ct-view="' + id + '"]:checked').forEach(function (cb) {
          var tid = cb.getAttribute("data-ct-target");
          if (tid) viewIds.push(tid);
        });
        map[id] = { role: "user", scope: "own", viewIds: viewIds };
      }
    });
    writeAccess(map);
    who.grant = grantFor(who.me, map);
    var client = contrakClient();
    var done = function (ok, err) {
      if (ok) toast("ConTrak access saved");
      else {
        setContrakSourceUnreachable(err || { message: "Could not save ConTrak access." });
        toast(who.cloudNote);
      }
      render();
    };
    if (!client) {
      done(false, { message: "The lab database is not configured." });
      return;
    }
    var now = new Date().toISOString();
    var actor = (who.me && who.me.id) || "";
    var rows = Object.keys(map).map(function (id) {
      return {
        user_id: id,
        contrak_role: map[id].role,
        contrak_scope: map[id].scope || "own",
        view_ids: map[id].viewIds || [],
        updated_at: now,
        updated_by: actor,
        created_by: actor,
      };
    });
    Promise.resolve(client.from("contrak_access").upsert(rows, { onConflict: "user_id" }))
      .then(function (res) {
        if (res && res.error && contrakActorColumnMissing(res.error)) {
          var stripped = rows.map(function (row) {
            return {
              user_id: row.user_id,
              contrak_role: row.contrak_role,
              contrak_scope: row.contrak_scope,
              view_ids: row.view_ids,
              updated_at: row.updated_at,
            };
          });
          return client.from("contrak_access").upsert(stripped, { onConflict: "user_id" });
        }
        return res;
      })
      .then(function (res) {
        if (res && res.error) done(false, res.error);
        else done(true);
      })
      .catch(function (err) {
        done(false, err);
      });
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORE);
      if (raw) {
        state = T.migrateState(E.parseBackup(raw).state);
      } else {
        state = defaultState();
        save({ skipFolder: true });
      }
    } catch (e) {
      state = defaultState();
    }
    applyRestoredState();
  }

  function applyRestoredState() {
    restoreUi();
    ui.modal = null;
    ui.taskCloseout = false;
    ui.bulkCloseout = false;
    ui.selectedQpIds = [];
    ui.closeoutReturnLeftover = true;
    ui.bulkReturnLeftover = true;
    if (!sessionPicked) ui.view = "pick";
    if (!state.analyzer || !Array.isArray(state.analyzer.examples)) {
      state.analyzer = { examples: (state.analyzer && state.analyzer.examples) || [] };
    }
    var contracts = state.contracts || [];
    var hasContract = contracts.some(function (c) {
      return c.id === ui.contractId;
    });
    if (!ui.contractId || !hasContract) ui.contractId = (contracts[0] && contracts[0].id) || "";
    var c = contract();
    var tasks = (c && c.tasks) || [];
    var hasTask = tasks.some(function (t) {
      return t.id === ui.taskId;
    });
    if (!ui.taskId || !hasTask) ui.taskId = (tasks[0] && tasks[0].id) || null;
    if (ui.qpId && !qp()) ui.qpId = null;
    if (!ui.editTemplateId && c) ui.editTemplateId = tpl(c).id;
    migrateLocalContracts();
  }

  function migrateLocalContracts() {
    (state.contracts || []).forEach(function (agr) {
      if (agr.payItems && window.PsaCatalog && window.PsaCatalog.mergeCatalog) {
        agr.payItems = window.PsaCatalog.mergeCatalog(agr.payItems);
        var prices = window.PsaSeed && window.PsaSeed.pricesFor(agr.code);
        if (prices && agr.historical) {
          agr.payItems.forEach(function (it) {
            if (!Number(it.unitPrice) && prices[it.code] != null) it.unitPrice = prices[it.code];
          });
        }
      }
      if (window.PsaSeed && window.PsaSeed.applyPackets) window.PsaSeed.applyPackets(agr);
      agr.letterhead = E.ensureLetterhead(agr);
    });
  }

  function contract() {
    var list = (state && state.contracts) || [];
    return list.find(function (c) {
      return c.id === ui.contractId;
    }) || list[0] || null;
  }
  function task() {
    var c = contract();
    if (!c) return null;
    return (c.tasks || []).find(function (t) {
      return t.id === ui.taskId;
    }) || (c.tasks || [])[0] || null;
  }
  function qp() {
    var t = task();
    if (!t) return null;
    return (t.qps || []).find(function (q) {
      return q.id === ui.qpId;
    }) || null;
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function officialLetterheadHtml(c, dateLong) {
    var lh = E.ensureLetterhead(c);
    return (
      '<div class="letter-letterhead">' +
      '<img src="assets/letterhead-header.jpg" alt="State of Delaware Department of Transportation">' +
      '<div class="letter-head-row"><div class="letter-secretary">' +
      esc(lh.secretaryName) +
      "<br>" +
      esc(lh.secretaryTitle) +
      "</div>" +
      (dateLong ? '<div class="letter-date">' + esc(dateLong) + "</div>" : "") +
      "</div></div>"
    );
  }

  function officialLetterFooterHtml() {
    return (
      '<div class="letter-official-footer"><img src="assets/letterhead-footer.png" alt="DelDOT"></div>'
    );
  }

  function letterAddrHtml(lh) {
    var addr = String((lh && lh.contractorAddress) || "").split("\n");
    var contactLine = [lh.contractorContact, lh.contractorCredentials]
      .filter(Boolean)
      .join(", ");
    return (
      '<div class="letter-addr">' +
      (contactLine ? "<div>" + esc(contactLine) + "</div>" : "") +
      (lh.contractorName ? "<div>" + esc(lh.contractorName) + "</div>" : "") +
      addr
        .map(function (line) {
          return line ? "<div>" + esc(line) + "</div>" : "";
        })
        .join("") +
      "</div>"
    );
  }

  function letterSignHtml(lh) {
    return (
      '<p class="letter-sign">Sincerely,</p>' +
      '<p class="letter-sign-file">“Signature on File”</p>' +
      "<p><b>" +
      esc(lh.signerName) +
      "</b><br>" +
      esc(lh.signerTitle) +
      "</p>"
    );
  }

  function letterCcBlockHtml(cc) {
    return (
      '<div class="letter-cc"><span>cc:</span><div>' +
      (cc || [])
        .map(function (x) {
          return "<div>" + esc(x) + "</div>";
        })
        .join("") +
      "</div></div>"
    );
  }

  function renderCcEditor(list, scope) {
    var rows = (list || [])
      .map(function (name, i) {
        return (
          '<div class="cc-chip"><span>' +
          esc(name) +
          '</span><button type="button" class="btn small" data-act="cc-del" data-scope="' +
          esc(scope) +
          '" data-i="' +
          i +
          '">Remove</button></div>'
        );
      })
      .join("");
    return (
      '<div class="cc-editor no-print"><div class="cc-label">cc on this letter</div>' +
      (rows || '<div class="muted">No cc. Add a name below.</div>') +
      '<div class="cc-add"><input id="ccAdd-' +
      esc(scope) +
      '" placeholder="Name, office"><button type="button" class="btn small" data-act="cc-add" data-scope="' +
      esc(scope) +
      '">Add cc</button></div></div>'
    );
  }

  function workingCc(scope, c, t, q) {
    var lh = E.ensureLetterhead(c);
    if (scope === "ntp") return E.resolveLetterCc(q && q.cc, lh, q && q.ccExtra);
    if (scope === "closeout") return E.resolveLetterCc(q && q.closeoutCc, lh);
    if (scope === "bulk") {
      if (ui.bulkCloseoutId) {
        var b = E.findBulkCloseout(t, ui.bulkCloseoutId);
        return E.resolveLetterCc(b && b.cc, lh);
      }
      if (Array.isArray(ui.bulkCc)) return ui.bulkCc.slice();
      return E.resolveLetterCc(null, lh);
    }
    return E.resolveLetterCc(null, lh);
  }

  function setWorkingCc(scope, list, t, q) {
    list = list || [];
    if (scope === "ntp" && q) q.cc = list;
    if (scope === "closeout" && q) q.closeoutCc = list;
    if (scope === "bulk") {
      ui.bulkCc = list;
      if (ui.bulkCloseoutId && t) {
        var b = E.findBulkCloseout(t, ui.bulkCloseoutId);
        if (b) b.cc = list;
      }
    }
  }

  function statusPill(st) {
    return '<span class="pill st-' + esc(st) + '">' + esc(st) + "</span>";
  }

  function pct(part, whole) {
    if (!whole) return 0;
    return Math.max(0, Math.min(100, Math.round((part / whole) * 100)));
  }

  function signedOutHtml() {
    return (
      '<div class="setup-wrap">' +
      labtrakHomeLink() +
      '<h2 style="margin-top:14px">Sign in to LabTrak to open ConTrak</h2>' +
      '<p class="muted">ConTrak opens from the LabTrak home screen after you sign in. ' +
      "This address does not show the contract books on its own.</p>" +
      '<p style="margin-top:16px"><a class="btn primary" href="../deldot-sampletrack.html">LabTrak sign-in</a></p>' +
      "</div>"
    );
  }

  function confirmedLabTrakUser() {
    var client = contrakClient();
    if (!client || !client.auth || typeof client.auth.getUser !== "function") return Promise.resolve(null);
    return client.auth.getUser().then(function (res) {
      if (!res || res.error || !res.data || !res.data.user) return null;
      return res.data.user;
    }).catch(function () {
      return null;
    });
  }

  function render() {
    var app = document.getElementById("app");
    if (who.signedOut) {
      app.innerHTML = signedOutHtml();
      return;
    }
    if (who.sourceState === "error" && !sourceHadCloud) {
      app.innerHTML =
        '<div class="setup-wrap">' +
        labtrakHomeLink() +
        whoBanner() +
        '<h2 style="margin-top:14px">UNREACHABLE</h2>' +
        '<p class="muted">' +
        esc(who.cloudNote || contrakUnreachableMessage("offline")) +
        "</p></div>";
      return;
    }
    if (who.locked) {
      app.innerHTML =
        '<div class="setup-wrap">' +
        labtrakHomeLink() +
        '<h2 style="margin-top:14px">ConTrak is not assigned to you</h2>' +
        '<p class="muted">A ConTrak admin turns it on under LabTrak settings, ConTrak access. ' +
        "Field control does not get ConTrak unless someone assigns it.</p></div>";
      return;
    }
    if (ui.view === "access" && canAssign()) {
      app.innerHTML = topChrome(contract()) + '<div class="setup-wrap">' + renderAccess() + "</div>";
      bind();
      return;
    }
    if (ui.view === "pick") {
      app.innerHTML = topChrome(contract()) + renderPicker();
      bind();
      return;
    }
    var c = contract();
    if (!c) {
      ui.view = "pick";
      sessionPicked = false;
      app.innerHTML = topChrome(null) + renderPicker();
      bind();
      return;
    }
    var t = task();
    var r = E.contractRollup(c);
    if (ui.view === "finance") {
      app.innerHTML = topChrome(c) + '<div class="setup-wrap">' + renderFinance(c) + "</div>";
      bind();
      afterRender();
      return;
    }
    if (ui.view === "analyzer") {
      app.innerHTML = topChrome(c) + '<div class="setup-wrap">' + renderAnalyzer() + "</div>";
      bind();
      afterRender();
      return;
    }
    if (ui.view === "settings") {
      app.innerHTML =
        topChrome(c) +
        '<div class="setup-wrap"><main class="stage" style="padding:16px 0">' +
        renderSettings(c) +
        "</main></div>";
      bind();
      afterRender();
      return;
    }
    var body;
    if (ui.view === "payitems") body = renderPayItems(c);
    else if (ui.qpId && qp()) body = renderQpDetail(c, t, qp());
    else body = renderLedger(c, t);
    app.innerHTML =
      topChrome(c) +
      renderKpis(c, r) +
      '<div class="workspace">' +
      renderTasks(c, t) +
      '<main class="stage">' +
      body +
      "</main></div>";
    bind();
    afterRender();
  }

  function labtrakHomeLink() {
    return '<a class="labtrak-back" href="../deldot-sampletrack.html">← LabTrak</a>';
  }

  function renderPicker() {
    var users = labUsers();
    var rows = M.pickerRows((state && state.contracts) || [], users, who.me && who.me.id);
    var cards = rows
      .map(function (row) {
        var agr = null;
        ((state && state.contracts) || []).forEach(function (x) {
          if (x.id === row.id) agr = x;
        });
        var managerSet = isFinance() && !who.foreign
          ? '<div class="psa-pick-mgr">' +
            managerSelectHtml("mgr-" + row.id, agr, "") +
            '<button type="button" class="btn small" data-act="set-card-manager" data-id="' +
            esc(row.id) +
            '">Set manager</button></div>'
          : "";
        return (
          '<div class="psa-pick-card' +
          (row.mine ? " mine" : "") +
          (row.historical ? " hist" : "") +
          '">' +
          '<button type="button" class="psa-pick-open" data-act="pick-agreement" data-id="' +
          esc(row.id) +
          '">' +
          '<div class="psa-pick-code">' +
          esc(row.code) +
          "</div>" +
          '<div class="psa-pick-title">' +
          esc(row.title || "Professional services agreement") +
          "</div>" +
          '<div class="muted">' +
          esc(row.contractor || "No contractor yet") +
          "</div>" +
          '<div class="psa-pick-who">Contract manager · ' +
          esc(row.managerName) +
          (row.linked ? "" : " (not linked in LabTrak)") +
          "</div></button>" +
          managerSet +
          "</div>"
        );
      })
      .join("");
    return (
      '<div class="setup-wrap psa-pick">' +
      '<h2>Professional services agreements</h2>' +
      '<p class="muted">Pick which agreement to look at. The contract manager is a LabTrak person. Creating an IDIQ requires one, and ConTrak turns on Their contracts for that person if they had none.</p>' +
      (who.sourceState === "loading" && !sourceHadCloud
        ? '<div class="card"><p class="muted">Reading agreements from LabTrak…</p></div>'
        : rows.length
        ? '<div class="psa-pick-grid">' + cards + "</div>"
        : '<div class="card"><p class="muted">No professional services agreements in this book yet.</p></div>') +
      (isFinance() && !who.foreign
        ? '<p style="margin-top:16px"><button class="btn primary" data-act="view" data-view="finance">+ New IDIQ</button></p>'
        : "") +
      "</div>"
    );
  }

  function renderHeader(c) {
    var picking = ui.view === "pick";
    var managerBit = c
      ? " · Contract manager " + M.managerLabel(c, labUsers())
      : "";
    var currentChip = !picking && c
      ? '<button class="cbtn on' +
        (c.historical ? " hist" : "") +
        '" type="button" title="' +
        esc((c.title || "") + managerBit) +
        '">' +
        esc(c.code) +
        "</button>"
      : "";
    var org = (state && state.orgName) || "DelDOT Materials & Research";
    var payBtn =
      !picking && c && wf(c).payItems
        ? '<button class="btn' +
          (ui.view === "payitems" ? " on" : "") +
          '" data-act="view" data-view="payitems">Pay items</button>'
        : "";
    return (
      '<header class="top no-print">' +
      '<div class="topbar-logo" title="Delaware Department of Transportation"><img src="assets/deldot-logo.png" alt="DelDOT"></div>' +
      labtrakHomeLink() +
      '<div class="brand"><span class="brand-title"><b>DelDOT</b> ConTrak</span><small>' +
      esc(org) +
      (picking ? " · pick an agreement" : managerBit) +
      "</small></div>" +
      whoBar() +
      '<div class="contract-switch">' +
      '<button class="cbtn' +
      (picking ? " on" : "") +
      '" data-act="pick-home">Agreements</button>' +
      currentChip +
      (isFinance()
        ? '<button class="cbtn add" data-act="view" data-view="finance">+ IDIQ</button>'
        : "") +
      '</div><div class="spacer"></div>' +
      '<div class="role-switch" title="Until DelDOT SSO is wired, switch desks here. Finance configures the standard; PMs work inside it.">' +
      '<button class="rbtn' +
      (state.role !== "finance" ? " on" : "") +
      '" data-act="set-role" data-role="pm">PM</button>' +
      '<button class="rbtn' +
      (state.role === "finance" ? " on" : "") +
      '" data-act="set-role" data-role="finance">Finance</button>' +
      "</div>" +
      '<div class="top-actions">' +
      '<button class="btn' +
      (ui.view === "ledger" ? " on" : "") +
      '" data-act="view" data-view="ledger">Ledger</button>' +
      '<button class="btn' +
      (ui.view === "analyzer" ? " on" : "") +
      '" data-act="view" data-view="analyzer">Analyzer</button>' +
      payBtn +
      '<button class="btn' +
      (ui.view === "finance" ? " on" : "") +
      '" data-act="view" data-view="finance">Setup</button>' +
      '<button class="btn' +
      (ui.view === "settings" ? " on" : "") +
      '" data-act="view" data-view="settings">Backup</button>' +
      "</div></header>" +
      whoBanner()
    );
  }

  function azOpt(cur, value, label) {
    return (
      '<option value="' +
      esc(value) +
      '"' +
      (String(cur || "") === String(value) ? " selected" : "") +
      ">" +
      esc(label) +
      "</option>"
    );
  }

  function readAnalyzerScope() {
    var s = (A && A.emptyScope()) || {};
    s.projectName = val("azProject");
    s.contractNo = val("azContractNo");
    s.county = val("azCounty");
    s.access = val("azAccess");
    s.boringCount = Number(val("azBorings") || 0);
    s.soilLf = Number(val("azSoilLf") || 0);
    s.rockLf = Number(val("azRockLf") || 0);
    s.extraSpt = val("azSpt") === "" ? null : Number(val("azSpt") || 0);
    s.shelby = Number(val("azShelby") || 0);
    s.infilCount = Number(val("azInfil") || 0);
    s.pavementLf = Number(val("azPave") || 0);
    s.mot = val("azMot");
    s.motCount = val("azMotCount") === "" ? null : Number(val("azMotCount") || 0);
    s.dnrec = !!(document.getElementById("azDnrec") && document.getElementById("azDnrec").checked);
    s.gps = !(document.getElementById("azGps") && !document.getElementById("azGps").checked);
    if (s.access === "atv") s.atvLf = s.soilLf;
    else s.landLf = s.soilLf;
    s.warnings = (ui.azScope && ui.azScope.warnings) || [];
    s.borings = (ui.azScope && ui.azScope.borings) || [];
    return s;
  }

  function runAnalyzer(scope) {
    if (!A) {
      toast("Analyzer did not load — refresh");
      return;
    }
    ui.azScope = scope;
    ui.azResult = A.analyze(scope, state.contracts, (state.analyzer && state.analyzer.examples) || []);
    render();
  }

  function runNeedThrough() {
    var raw = val("azNeedThrough") || ui.azNeedThrough;
    ui.azNeedThrough = raw;
    ui.azNeedResult = E.forecastNeed(state.contracts || [], raw, { from: E.todayISO() });
    render();
  }

  function renderNeedThrough() {
    var n = ui.azNeedResult;
    var warn = ((n && n.warnings) || [])
      .map(function (w) {
        return '<div class="banner">' + esc(w) + "</div>";
      })
      .join("");
    var rows = ((n && n.contractors) || [])
      .map(function (c) {
        return (
          "<tr><td>" +
          esc(c.contractorName) +
          "</td><td>" +
          esc(c.agreementCode) +
          '</td><td class="num">' +
          c.invoiceCount +
          '</td><td class="num">' +
          (c.perDay > 0 ? E.fmtMoney(c.perMonth) + "/mo" : "—") +
          '</td><td class="num">' +
          E.fmtMoney(c.remainingNtp) +
          '</td><td class="num">' +
          (c.perDay > 0 ? E.fmtMoney(c.paceNeed) : "—") +
          '</td><td class="num">' +
          E.fmtMoney(c.need) +
          "</td></tr>"
        );
      })
      .join("");
    var headline = "";
    if (n && n.enough) {
      headline =
        '<div class="banner info az-headline"><b>About ' +
        E.fmtMoney(n.need) +
        " from " +
        E.fmtDate(n.from) +
        " through " +
        E.fmtDate(n.through) +
        "</b><div>Issued NTP not yet billed: " +
        E.fmtMoney(n.remainingNtp) +
        ". Additional invoicing at the posted-invoice pace: " +
        E.fmtMoney(n.paceNeed) +
        " (" +
        n.days +
        " days at " +
        E.fmtMoney(n.perMonth) +
        " / month). Need is those two added together.</div></div>";
    }
    return (
      '<div class="card"><h2>Need through a date</h2>' +
      "<p>Need through a date is issued NTP that has not been billed yet, plus additional invoicing at the posted-invoice pace from today through the date you pick (historical agreements included).</p>" +
      warn +
      '<div class="fields"><label class="f">Through date<input id="azNeedThrough" value="' +
      esc(ui.azNeedThrough || "") +
      '" placeholder="6/1/27 or 2027-06-01"></label></div>' +
      '<div class="row-between" style="margin-top:12px"><div>' +
      '<button class="btn primary" data-act="az-need">Estimate need</button></div></div>' +
      headline +
      (rows
        ? '<table class="grid" style="margin-top:12px"><thead><tr><th>Contractor</th><th>Agreement</th><th class="num">Invoices</th><th class="num">Pace</th><th class="num">Unbilled NTP</th><th class="num">Additional</th><th class="num">Need</th></tr></thead><tbody>' +
          rows +
          "</tbody>" +
          (n && n.enough
            ? "<tfoot><tr><th colspan=\"4\">Program total</th><td class=\"num\">" +
              E.fmtMoney(n.remainingNtp) +
              '</td><td class="num">' +
              E.fmtMoney(n.paceNeed) +
              '</td><td class="num">' +
              E.fmtMoney(n.need) +
              "</td></tr></tfoot>"
            : "") +
          "</table>"
        : "") +
      "</div>"
    );
  }

  function renderAnalyzer() {
    var s = ui.azScope || (A && A.emptyScope()) || {};
    var res = ui.azResult;
    var examples = (state.analyzer && state.analyzer.examples) || [];
    var warn = ((s.warnings || []).concat((res && res.warnings) || []))
      .filter(Boolean)
      .map(function (w) {
        return '<div class="banner">' + esc(w) + "</div>";
      })
      .join("");
    var pick = res && res.cheapest;
    var runner = res && res.estimates && res.estimates[1];
    var headline = "";
    if (pick) {
      headline =
        '<div class="banner info az-headline"><b>Likely cheapest: ' +
        esc(pick.contractorName) +
        " · " +
        E.fmtMoney(pick.total) +
        "</b>";
      if (runner && runner.total > pick.total) {
        var gap = E.money(runner.total - pick.total);
        headline +=
          "<div>Next is " +
          esc(runner.contractorName) +
          " at " +
          E.fmtMoney(runner.total) +
          " (" +
          E.fmtMoney(gap) +
          " more)";
        if ((runner.notes || [])[0]) headline += " — " + esc(runner.notes[0]);
        headline += "</div>";
      }
      headline += "<div>Learned from past request/proposal packets on the ledger" +
        (examples.length ? " plus " + examples.length + " job" + (examples.length === 1 ? "" : "s") + " you taught" : "") +
        ". Edit the program if the parse missed something, then Estimate again.</div></div>";
    }
    var cards = ((res && res.estimates) || [])
      .map(function (est) {
        var lines = (est.lines || [])
          .map(function (l) {
            return (
              "<tr class='" +
              (l.skipped ? "az-skip" : "") +
              "'><td>" +
              esc(l.itemNo || l.itemCode) +
              "</td><td>" +
              esc(l.description) +
              (l.note ? '<div class="muted">' + esc(l.note) + "</div>" : "") +
              '</td><td class="num">' +
              esc(l.qty) +
              " " +
              esc(l.unit || "") +
              '</td><td class="num">' +
              (l.skipped ? "—" : E.fmtMoney(l.unitPrice)) +
              '</td><td class="num">' +
              (l.skipped ? "—" : E.fmtMoney(l.amount)) +
              "</td></tr>"
            );
          })
          .join("");
        var habits = (est.habits || [])
          .map(function (h) {
            return "<li>" + esc(h) + "</li>";
          })
          .join("");
        var similar = (est.similar || [])
          .map(function (j) {
            return (
              "<li>" +
              esc(j.project || ("QP " + j.qpNumber)) +
              (j.qpNumber ? " · QP " + esc(j.qpNumber) : "") +
              " · " +
              E.fmtMoney(j.total) +
              (j.miscHours ? " · " + j.miscHours + " misc hr" : "") +
              "</li>"
            );
          })
          .join("");
        return (
          '<div class="card az-card' +
          (est.cheapest ? " win" : "") +
          '"><div class="az-card-top"><div><h3>' +
          (est.cheapest ? "Cheapest · " : "") +
          esc(est.contractorName) +
          "</h3><div class='muted'>" +
          esc(est.agreementCode) +
          " · " +
          est.jobCount +
          " learned job" +
          (est.jobCount === 1 ? "" : "s") +
          "</div></div><div class='az-total'>" +
          E.fmtMoney(est.total) +
          "</div></div>" +
          (habits ? "<ul class='az-habits'>" + habits + "</ul>" : "") +
          (similar ? "<div class='muted'>Closest past jobs</div><ul class='az-habits'>" + similar + "</ul>" : "") +
          '<table class="grid az-lines"><thead><tr><th>Item</th><th>Description</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Amount</th></tr></thead><tbody>' +
          (lines || "<tr><td colspan='5' class='muted'>No priced lines — this contractor has no unit prices yet.</td></tr>") +
          "</tbody></table></div>"
        );
      })
      .join("");
    var exList = examples
      .map(function (ex) {
        return (
          '<div class="admin-row" style="align-items:center"><div style="flex:1">' +
          esc(ex.contractorName || ex.agreementCode) +
          " · " +
          esc(ex.project || "untitled") +
          " · " +
          E.fmtMoney(ex.total) +
          ' <span class="muted">taught</span></div><button class="btn small danger" data-act="az-del-ex" data-id="' +
          esc(ex.id) +
          '">Remove</button></div>'
        );
      })
      .join("");
    var ledgerJobs = A ? A.collectJobs(state.contracts, []) : [];
    var ledgerList = ledgerJobs
      .map(function (j) {
        return (
          '<div class="admin-row" style="align-items:center"><div style="flex:1">' +
          esc(j.contractorName || j.agreementCode) +
          " · QP " +
          esc(j.qpNumber || "") +
          " · " +
          esc(j.project || "") +
          " · " +
          E.fmtMoney(j.total) +
          ' <span class="muted">ledger</span></div></div>'
        );
      })
      .join("");
    var contractorOpts =
      azOpt(ui.azContractorId, "", "Use AGR on the proposal") +
      (state.contracts || [])
        .map(function (c) {
          return azOpt(ui.azContractorId, c.id, (c.code || "") + " · " + (c.contractor || ""));
        })
        .join("");
    var fileBit = ui.azRequestName
      ? '<div class="banner info">Reading <b>' + esc(ui.azRequestName) + "</b></div>"
      : "";
    return (
      '<div class="az-desk no-print">' +
      renderNeedThrough() +
      '<div class="card"><h2>Project analyzer</h2>' +
      "<p>Drop a soil boring request to estimate who is likely cheapest. To teach a past job, drop that request <b>and</b> the contractor’s proposal together — two files at once — or drop them one after the other on the packet box below.</p>" +
      '<div class="pdf-drop no-print" id="azDrop">' +
      '<label class="pdf-drop-zone" id="azDropZone">Drop a request, or a request + proposal together' +
      "<small>PDF, GeoTrak sheet, or text. Two files at once records how that firm billed this program.</small>" +
      '<input type="file" id="azFile" accept=".pdf,.txt,.html,text/plain,application/pdf" multiple hidden></label></div>' +
      fileBit +
      '<label class="f">Or paste the request<textarea id="azPaste" placeholder="Soil boring request — 7 ATV borings at 10 ft, Kent County, shoulder MOT, infiltration at each hole">' +
      esc(ui.azRequestText || "") +
      "</textarea></label>" +
      '<div class="row-between" style="margin-top:10px"><div>' +
      '<button class="btn primary" data-act="az-paste">Read pasted request</button> ' +
      '<button class="btn" data-act="az-clear">Clear</button></div></div></div>' +
      '<div class="card"><h3>Program</h3>' +
      warn +
      '<div class="fields">' +
      '<label class="f">Project<input id="azProject" value="' +
      esc(s.projectName || "") +
      '"></label>' +
      '<label class="f">Contract / T#<input id="azContractNo" value="' +
      esc(s.contractNo || "") +
      '"></label>' +
      '<label class="f">County<select id="azCounty">' +
      azOpt(s.county, "", "—") +
      azOpt(s.county, "N", "New Castle") +
      azOpt(s.county, "K", "Kent") +
      azOpt(s.county, "S", "Sussex") +
      "</select></label>" +
      '<label class="f">Access<select id="azAccess">' +
      azOpt(s.access, "", "—") +
      azOpt(s.access, "truck", "Truck / land") +
      azOpt(s.access, "atv", "ATV / off-road") +
      azOpt(s.access, "barge", "Barge") +
      "</select></label>" +
      '<label class="f">Borings<input id="azBorings" type="number" min="0" value="' +
      esc(s.boringCount || "") +
      '"></label>' +
      '<label class="f">Soil footage (LF)<input id="azSoilLf" type="number" min="0" step="0.1" value="' +
      esc(s.soilLf || "") +
      '"></label>' +
      '<label class="f">Rock core (LF)<input id="azRockLf" type="number" min="0" step="0.1" value="' +
      esc(s.rockLf || "") +
      '"></label>' +
      '<label class="f">Additional SPT<input id="azSpt" type="number" min="0" value="' +
      esc(s.extraSpt == null ? "" : s.extraSpt) +
      '" placeholder="auto ~ LF/5"></label>' +
      '<label class="f">Shelby / undisturbed<input id="azShelby" type="number" min="0" value="' +
      esc(s.shelby || "") +
      '"></label>' +
      '<label class="f">Infiltration tests<input id="azInfil" type="number" min="0" value="' +
      esc(s.infilCount || "") +
      '"></label>' +
      '<label class="f">Pavement coring (LF)<input id="azPave" type="number" min="0" value="' +
      esc(s.pavementLf || "") +
      '"></label>' +
      '<label class="f">MOT<select id="azMot">' +
      azOpt(s.mot, "", "—") +
      azOpt(s.mot, "shoulder", "Shoulder (TA-3)") +
      azOpt(s.mot, "lane", "Lane closure (TA-10)") +
      azOpt(s.mot, "none", "None") +
      "</select></label>" +
      '<label class="f">MOT quantity<input id="azMotCount" type="number" min="0" value="' +
      esc(s.motCount == null ? "" : s.motCount) +
      '"></label></div>' +
      '<div class="chk-grid" style="margin-top:10px">' +
      '<label class="chk"><input type="checkbox" id="azDnrec"' +
      (s.dnrec ? " checked" : "") +
      "> DNREC permit likely</label>" +
      '<label class="chk"><input type="checkbox" id="azGps"' +
      (s.gps !== false ? " checked" : "") +
      "> GPS locate</label></div>" +
      '<div class="row-between" style="margin-top:12px"><div>' +
      '<button class="btn primary" data-act="az-run">Estimate contractors</button>' +
      (pick
        ? ' <button class="btn" data-act="az-print">Print / Save PDF</button>'
        : "") +
      "</div></div></div>" +
      headline +
      (cards ? '<div class="az-rank">' + cards + "</div>" : "") +
      '<div class="card"><h3>Add a past request / proposal packet</h3>' +
      "<p>For each old job: drop the boring request and that contractor’s proposal <b>together</b> (two PDFs). Repeat for the next job. If the proposal has no AGR line, pick the contractor first.</p>" +
      '<div class="fields" style="margin-bottom:10px"><label class="f">Contractor for this packet<select id="azContractor">' +
      contractorOpts +
      "</select></label></div>" +
      (ui.azPendingProposal
        ? '<div class="banner">Have <b>' +
          esc(ui.azPendingProposal.fileName) +
          "</b> — pick the contractor above to save it.</div>"
        : "") +
      '<div class="pdf-drop no-print" id="azTeach">' +
      '<label class="pdf-drop-zone" id="azTeachZone">Drop the request + proposal here' +
      "<small>Two files = one packet. Proposal-only still works if the request is already on the desk, or ConTrak will learn the billed quantities from the proposal lines.</small>" +
      '<input type="file" id="azTeachFile" accept=".pdf,.txt,application/pdf" multiple hidden></label></div>' +
      "<h3>Packets on the ledger</h3>" +
      (ledgerList
        ? '<div class="admin-list">' + ledgerList + "</div>"
        : "<p class='muted'>No proposal lines on the ledger yet. Dropping a proposal onto a QP also trains the analyzer.</p>") +
      "<h3 style=\"margin-top:14px\">Packets you taught</h3>" +
      (exList ? '<div class="admin-list">' + exList + "</div>" : "<p class='muted'>None yet — drop a request and proposal together above. They are saved with this ConTrak book.</p>") +
      "</div></div>" +
      renderAnalyzerReport(contract(), res)
    );
  }

  function renderAnalyzerReport(c, result) {
    if (!A || !result || !(result.estimates || []).length) return "";
    var report = A.buildReport(result, {
      date: E.todayISO(),
      taughtCount: ((state.analyzer && state.analyzer.examples) || []).length,
    });
    var dateLong = E.fmtDateLong(report.dateISO);
    var programRows = (report.program || [])
      .map(function (row) {
        return (
          "<tr><th>" +
          esc(row.label) +
          "</th><td>" +
          esc(row.value) +
          "</td></tr>"
        );
      })
      .join("");
    var rankRows = (report.ranking || [])
      .map(function (row) {
        return (
          "<tr>" +
          '<td class="num">' +
          row.rank +
          "</td><td>" +
          esc(row.contractorName) +
          (row.cheapest ? " · likely cheapest" : "") +
          "</td><td>" +
          esc(row.agreementCode) +
          '</td><td class="num">' +
          row.jobCount +
          '</td><td class="num">' +
          E.fmtMoney(row.total) +
          '</td><td class="num">' +
          (row.moreThanCheapest ? "+" + E.fmtMoney(row.moreThanCheapest) : "—") +
          "</td></tr>"
        );
      })
      .join("");
    var cover =
      '<article class="letter-page az-report">' +
      officialLetterheadHtml(c, dateLong) +
      '<p class="az-report-kicker">Delaware Department of Transportation · Materials &amp; Research</p>' +
      '<h1 class="az-report-title">' +
      esc(report.title) +
      "</h1>" +
      '<p class="az-report-sub">' +
      esc(report.subtitle) +
      "</p>" +
      '<table class="prop-meta">' +
      programRows +
      "</table>" +
      '<div class="az-report-rec"><b>Recommendation. </b>' +
      esc(report.recommendation) +
      " " +
      esc(report.learned) +
      "</div>" +
      "<h2>Ranking</h2>" +
      '<table class="prop-items"><thead><tr><th>#</th><th>Contractor</th><th>Agreement</th><th class="num">Jobs</th><th class="num">Estimate</th><th class="num">Vs cheapest</th></tr></thead><tbody>' +
      (rankRows || "<tr><td colspan='6'>No estimates.</td></tr>") +
      "</tbody></table>" +
      (report.warnings.length
        ? "<p>" +
          report.warnings
            .map(function (w) {
              return esc(w);
            })
            .join(" ") +
          "</p>"
        : "") +
      "<p>" +
      esc(report.method) +
      "</p>" +
      officialLetterFooterHtml() +
      "</article>";
    var pages = (report.contractors || [])
      .map(function (est) {
        var lineRows = (est.lines || [])
          .map(function (l) {
            return (
              "<tr" +
              (l.skipped ? ' class="az-skip"' : "") +
              "><td>" +
              esc(l.itemNo || l.itemCode) +
              "</td><td>" +
              esc(l.description) +
              (l.note ? "<div>" + esc(l.note) + "</div>" : "") +
              '</td><td class="num">' +
              esc(l.qty) +
              " " +
              esc(l.unit || "") +
              '</td><td class="num">' +
              (l.skipped ? "—" : E.fmtMoney(l.unitPrice)) +
              '</td><td class="num">' +
              (l.skipped ? "—" : E.fmtMoney(l.amount)) +
              "</td></tr>"
            );
          })
          .join("");
        var habits = (est.habits || [])
          .map(function (h) {
            return "<li>" + esc(h) + "</li>";
          })
          .join("");
        var similar = (est.similar || [])
          .map(function (j) {
            return (
              "<li>" +
              esc(j.project || ("QP " + j.qpNumber)) +
              (j.qpNumber ? " · QP " + esc(j.qpNumber) : "") +
              " · " +
              E.fmtMoney(j.total) +
              (j.miscHours ? " · " + j.miscHours + " misc hr" : "") +
              (j.source === "trained" ? " · taught" : "") +
              "</li>"
            );
          })
          .join("");
        var notes = (est.notes || [])
          .map(function (n) {
            return "<li>" + esc(n) + "</li>";
          })
          .join("");
        return (
          '<article class="letter-page az-report">' +
          officialLetterheadHtml(c, dateLong) +
          '<h1 class="az-report-title">' +
          esc(est.contractorName) +
          (est.cheapest ? " · likely cheapest" : "") +
          "</h1>" +
          '<p class="az-report-sub">Agreement ' +
          esc(est.agreementCode) +
          " · " +
          est.jobCount +
          " learned job" +
          (est.jobCount === 1 ? "" : "s") +
          " · estimated total " +
          E.fmtMoney(est.total) +
          "</p>" +
          (habits ? "<h2>Billing habits</h2><ul class='az-report-list'>" + habits + "</ul>" : "") +
          (similar ? "<h2>Closest past jobs</h2><ul class='az-report-list'>" + similar + "</ul>" : "") +
          "<h2>Estimated pay items</h2>" +
          '<table class="prop-items"><thead><tr><th>Item</th><th>Description</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Amount</th></tr></thead><tbody>' +
          (lineRows || "<tr><td colspan='5'>No priced lines.</td></tr>") +
          '</tbody><tfoot><tr><th colspan="4">Estimated total</th><td class="num">' +
          E.fmtMoney(est.total) +
          "</td></tr></tfoot></table>" +
          (notes ? "<h2>Notes</h2><ul class='az-report-list'>" + notes + "</ul>" : "") +
          officialLetterFooterHtml() +
          "</article>"
        );
      })
      .join("");
    return (
      '<div class="card no-print az-report-bar"><div class="row-between"><div><h3 style="margin:0">Contractor analysis report</h3>' +
      "<p style='margin:6px 0 0'>Print opens the browser dialog — choose <b>Save as PDF</b> for a file you can email or file with the request.</p></div>" +
      '<button class="btn primary" data-act="az-print">Print / Save PDF</button></div></div>' +
      '<div class="paper-stack" id="azReport">' +
      cover +
      pages +
      "</div>"
    );
  }

  function renderKpis(c, r) {
    var t = task();
    var capLabel = c.historical ? "Agreement / PO" : "IDIQ maximum $";
    var taskAvail = t ? E.taskUnallocated(t) : r.unallocated;
    var taskLabel = t
      ? "Available on " + taskNoun(c) + " " + t.number
      : "Available on " + taskNouns(c).toLowerCase();
    return (
      '<section class="kpis no-print">' +
      kpi(capLabel, E.fmtMoney(r.cap), c.contractor || "") +
      kpi("Funded to " + taskNouns(c).toLowerCase(), E.fmtMoney(r.funded), pct(r.funded, r.cap) + "% of cap", r.funded > r.cap ? "bad" : "") +
      kpi("Available on agreement", E.fmtMoney(r.availableOnAgreement), "cap minus open task POs", r.availableOnAgreement < 0 ? "bad" : "ok") +
      kpi("Spent", E.fmtMoney(r.spent), pct(r.spent, r.allocated || r.cap) + "% of NTP") +
      kpi(taskLabel, E.fmtMoney(taskAvail), "for more " + nouns(c), taskAvail < 0 ? "bad" : "") +
      kpi("Open " + nouns(c), String(r.openQps), r.closedQps + " closed · " + r.pendingProposals + " to review", r.pendingProposals ? "warn" : "") +
      "</section>"
    );
  }

  function kpi(lbl, val, sub, cls) {
    return (
      '<div class="kpi ' +
      (cls || "") +
      '"><div class="lbl">' +
      esc(lbl) +
      '</div><div class="val">' +
      val +
      '</div><div class="sub">' +
      esc(sub || "") +
      "</div></div>"
    );
  }

  function renderTasks(c, t) {
    var cards = (c.tasks || [])
      .map(function (x) {
        var alloc = E.taskAllocated(x);
        var spent = E.taskSpent(x);
        var avail = E.taskUnallocated(x);
        var counts = E.qpCounts(x);
        var p = pct(alloc, x.poAmount || 1);
        return (
          '<div class="task-card' +
          (t && x.id === t.id ? " on" : "") +
          (x.closed ? " closed" : "") +
          '" data-act="switch-task" data-id="' +
          esc(x.id) +
          '"><div class="n">' +
          esc(taskNoun(c)) +
          " " +
          esc(x.number) +
          (x.closed ? ' <span class="pill st-closed">closed</span>' : "") +
          ' <button type="button" class="btn small ghost" data-act="delete-task" data-id="' +
          esc(x.id) +
          '">Delete</button></div><div class="m">PO ' +
          E.fmtMoney(x.poAmount) +
          "<br>" +
          counts.total +
          " " +
          (counts.total === 1 ? noun(c) : nouns(c)) +
          " · NTP " +
          E.fmtMoney(alloc) +
          "<br>spent " +
          E.fmtMoney(spent) +
          " · free " +
          E.fmtMoney(avail) +
          (x.closed
            ? "<br>returned " + E.fmtMoney(E.taskReturnedToContract(x)) + " to agreement"
            : "") +
          '</div><div class="bar"><i style="width:' +
          p +
          '%"></i></div></div>'
        );
      })
      .join("");
    return (
      '<aside class="tasks no-print"><h3>' +
      esc(taskNouns(c)) +
      " under " +
      esc(c.code) +
      "</h3>" +
      cards +
      '<button class="btn small" data-act="add-task">+ New ' +
      esc(taskNoun(c).toLowerCase()) +
      "</button></aside>"
    );
  }

  function renderLedger(c, t) {
    if (!t) {
      return (
        '<div class="banner">Create a ' +
        esc(taskNoun(c).toLowerCase()) +
        " to start tracking " +
        esc(nouns(c)) +
        ".</div>"
      );
    }
    var qps = E.sortQpsByNumber(
      (t.qps || []).filter(function (q) {
        if (!ui.filter) return true;
        var f = ui.filter.toLowerCase();
        return (
          String(q.qpNumber).toLowerCase().indexOf(f) >= 0 ||
          String(q.project).toLowerCase().indexOf(f) >= 0 ||
          String(q.contractNo).toLowerCase().indexOf(f) >= 0 ||
          String(q.notes).toLowerCase().indexOf(f) >= 0
        );
      })
    );
    var closeableOnTask = E.closeableQps(t);
    var selectedOpen = selectedCloseableQps(t);
    var visibleCloseable = qps.filter(E.isQpCloseable);
    var allVisibleOn =
      visibleCloseable.length > 0 &&
      visibleCloseable.every(function (q) {
        return qpIsSelected(q.id);
      });
    var rows = qps
      .map(function (q) {
        var st = E.deriveQpStatus(q);
        var invs = (q.invoices || [])
          .filter(function (i) {
            return i.status !== "void";
          })
          .map(function (i) {
            return E.fmtDate(i.date) + " " + E.fmtMoney(i.amount);
          })
          .join("<br>");
        var on = qpIsSelected(q.id);
        var canClose = E.isQpCloseable(q);
        return (
          "<tr data-act=\"open-qp\" data-id=\"" +
          esc(q.id) +
          '"' +
          (on ? ' class="sel"' : "") +
          '><td class="check no-print">' +
          (canClose
            ? '<input type="checkbox" data-act="toggle-bulk-qp" data-id="' +
              esc(q.id) +
              '"' +
              (on ? " checked" : "") +
              ">"
            : "") +
          "</td><td>" +
          esc(q.qpNumber) +
          "</td><td>" +
          esc(q.contractNo) +
          "</td><td>" +
          esc(q.project) +
          "</td><td class=\"muted\">" +
          esc(q.notes) +
          "</td><td>" +
          statusPill(st) +
          '</td><td class="num">' +
          E.fmtDate(q.ntpDate) +
          '</td><td class="num">' +
          E.fmtMoney(q.ntpAmount) +
          '</td><td class="num">' +
          E.fmtMoney(E.qpSpent(q)) +
          '</td><td class="num">' +
          (st === "closed" || st === "canceled"
            ? E.qpKeptAllocated(q)
              ? E.fmtMoney(E.qpKeptAllocated(q)) + '<div class="muted">unspent</div>'
              : E.fmtMoney(E.qpReturned(q)) + '<div class="muted">returned</div>'
            : E.fmtMoney(E.qpRemaining(q))) +
          '</td><td class="muted">' +
          (invs || "—") +
          '</td><td class="del no-print">' +
          (t.closed
            ? ""
            : '<button type="button" class="btn small ghost ledger-del" data-act="delete-qp" data-id="' +
              esc(q.id) +
              '" title="Delete from ledger">Delete</button>') +
          "</td></tr>"
        );
      })
      .join("");
    var banner = "";
    var customBanner = tpl(c).ledgerBanner;
    if (customBanner) {
      banner = '<div class="banner">' + esc(customBanner) + "</div>";
    } else if (!c.historical) {
      var priced = (c.payItems || []).filter(function (p) {
        return Number(p.unitPrice) > 0;
      }).length;
      var bits = [];
      if (c.rfp) bits.push("RFP <b>" + esc(c.rfp) + "</b>");
      if (c.agreementType) bits.push(esc(c.agreementType));
      if (c.paymentMethod) bits.push(esc(c.paymentMethod));
      if (c.cap) bits.push(E.fmtMoney(c.cap) + " cap");
      bits.push("template <b>" + esc(tpl(c).name) + "</b>");
      if (wf(c).payItems) {
        bits.push(priced + " of " + (c.payItems || []).length + " pay items priced");
      }
      banner +=
        '<div class="banner info">Agreement <b>' +
        esc(c.code) +
        "</b> funds " +
        esc(taskNouns(c).toLowerCase()) +
        ". This " +
        esc(taskNoun(c).toLowerCase()) +
        " is the funded PO bucket. " +
        esc(nouns(c)) +
        " are the NTP’d assignments under it (PSPM IDIQ task orders). Close a " +
        esc(noun(c)) +
        " when the work is performed to issue a close-out letter and return unspent NTP to this " +
        esc(taskNoun(c).toLowerCase()) +
        " for the next " +
        esc(noun(c)) +
        ". Close the " +
        esc(taskNoun(c).toLowerCase()) +
        " when that funding is finished to return leftover PO to the agreement.</div>";
    } else {
      banner =
        '<div class="banner info">Imported ledger (' +
        esc(c.code) +
        " · " +
        esc(c.contractor) +
        "). Dollar totals match the source spreadsheet. Open a " +
        esc(noun(c)) +
        " to continue the workflow Finance set on this template.</div>";
    }
    var counts = E.qpCounts(t);
    var agrAvail = E.contractAvailable(c, t.id);
    var taskLetter = t.closed ? renderTaskCloseoutLetter(c, t) : "";
    var bulk = previewBulkBatch(t);
    var bulkLetter =
      ui.bulkCloseout && bulk.rows && bulk.rows.length
        ? renderBulkCloseoutLetter(c, t, bulk)
        : "";
    var bulkBtn =
      !t.closed && closeableOnTask.length
        ? '<button class="btn good" data-act="goto-bulk-closeout">' +
          (selectedOpen.length
            ? "Bulk close-out · " +
              selectedOpen.length +
              " " +
              (selectedOpen.length === 1 ? noun(c) : nouns(c)) +
              " · return " +
              E.fmtMoney(E.sumCloseoutRows(selectedOpen.map(E.closeoutSnapshot)).returned)
            : "Bulk close-out") +
          "</button>"
        : "";
    return (
      '<div class="no-print">' +
      banner +
      '<div class="row-between"><div><b>' +
      esc(taskNoun(c)) +
      "</b> " +
      '<input id="taskNumber" aria-label="' +
      esc(taskNoun(c)) +
      ' number" value="' +
      esc(t.number) +
      '" style="width:56px;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:4px 6px"> · PO ' +
      '<input id="poAmount" value="' +
      esc(t.poAmount || 0) +
      '"' +
      (t.closed ? " disabled" : "") +
      ' style="width:120px;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:4px 6px">' +
      " · " +
      counts.total +
      " " +
      (counts.total === 1 ? noun(c) : nouns(c)) +
      " · NTP " +
      E.fmtMoney(E.taskAllocated(t)) +
      " · spent " +
      E.fmtMoney(E.taskSpent(t)) +
      " · free for next " +
      esc(noun(c)) +
      " " +
      E.fmtMoney(E.taskUnallocated(t)) +
      '<div class="muted" style="margin-top:4px">Agreement still has ' +
      E.fmtMoney(E.contractAvailable(c)) +
      " unfunded (this " +
      esc(taskNoun(c).toLowerCase()) +
      " can be funded up to " +
      E.fmtMoney(E.money(agrAvail + Number(t.poAmount || 0))) +
      "). Check " +
      esc(nouns(c)) +
      " to close several old jobs on one letter.</div></div><div>" +
      '<input id="filter" placeholder="Filter ' +
      esc(noun(c)) +
      ' / project / T#" value="' +
      esc(ui.filter) +
      '" style="background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:6px 8px;margin-right:8px">' +
      (t.closed
        ? '<button class="btn" data-act="print-task-closeout">Print task close-out</button>' +
          '<button class="btn" data-act="reopen-task">Reopen ' +
          esc(taskNoun(c).toLowerCase()) +
          "</button>" +
          '<button class="btn" data-act="delete-task" data-id="' +
          esc(t.id) +
          '">Delete ' +
          esc(taskNoun(c).toLowerCase()) +
          "</button>"
        : '<button class="btn primary" data-act="add-qp">+ ' +
          esc(noun(c)) +
          "</button>" +
          (!c.historical && !(t.qps || []).length && wf(c).payItems
            ? '<button class="btn" data-act="demo-qp">Insert example ' +
              esc(noun(c)) +
              "</button>"
            : "") +
          bulkBtn +
          '<button class="btn" data-act="goto-task-closeout">Close out ' +
          esc(taskNoun(c).toLowerCase()) +
          "</button>" +
          '<button class="btn" data-act="delete-task" data-id="' +
          esc(t.id) +
          '">Delete ' +
          esc(taskNoun(c).toLowerCase()) +
          "</button>") +
      "</div></div>" +
      (ui.taskCloseout && !t.closed ? renderTaskCloseoutForm(c, t) : "") +
      (ui.bulkCloseout && !t.closed ? renderBulkCloseoutForm(c, t, bulk) : "") +
      renderPastBulkCloseouts(c, t) +
      renderPdfDrop(null) +
      '<div class="card" style="padding:0;overflow:auto"><table class="grid"><thead><tr>' +
      '<th class="check"><input type="checkbox" data-act="toggle-bulk-all"' +
      (allVisibleOn ? " checked" : "") +
      (t.closed || !visibleCloseable.length ? " disabled" : "") +
      "></th>" +
      "<th>" +
      esc(noun(c)) +
      " #</th><th>Contract</th><th>Project</th><th>Notes</th><th>Status</th><th>NTP date</th><th>NTP amount</th><th>Spent</th><th>Balance</th><th>Invoices</th>" +
      '<th class="del no-print"></th>' +
      "</tr></thead><tbody>" +
      (rows ||
        '<tr><td colspan="12" class="muted">No ' +
          esc(nouns(c)) +
          " yet. Add a " +
          esc(noun(c)) +
          " to start.</td></tr>") +
      "</tbody></table></div></div>" +
      bulkLetter +
      taskLetter
    );
  }

  function renderQpDetail(c, t, q) {
    var st = E.deriveQpStatus(q);
    var w = wf(c);
    var tabNames = ["info"];
    if (w.proposal) tabNames.push("proposal");
    if (w.ntp) tabNames.push("ntp");
    if (w.invoices) tabNames.push("invoice");
    tabNames.push("closeout");
    if (tabNames.indexOf(ui.qpTab) < 0) ui.qpTab = "info";
    var tabs = tabNames
      .map(function (name) {
        return (
          '<button class="tab' +
          (ui.qpTab === name ? " on" : "") +
          '" data-act="qp-tab" data-tab="' +
          name +
          '">' +
          (name === "closeout" ? "CLOSE-OUT" : name.toUpperCase()) +
          "</button>"
        );
      })
      .join("");
    var body =
      ui.qpTab === "proposal"
        ? renderProposal(c, t, q)
        : ui.qpTab === "ntp"
        ? renderNtp(c, t, q)
        :       ui.qpTab === "invoice"
        ? renderInvoice(c, t, q)
        : ui.qpTab === "closeout"
        ? renderCloseout(c, t, q)
        : renderQpInfo(c, t, q);
    return (
      '<div class="row-between no-print"><div><button class="btn" data-act="back-ledger">← Ledger</button> &nbsp; <b>' +
      esc(noun(c)) +
      " " +
      esc(q.qpNumber) +
      "</b> · " +
      esc(q.project || "Untitled") +
      " · " +
      statusPill(st) +
      '</div><div class="tabs">' +
      tabs +
      "</div></div>" +
      body
    );
  }

  function renderQpInfo(c, t, q) {
    var n = noun(c);
    return (
      '<div class="card"><h2>' +
      esc(n) +
      " information</h2><div class=\"fields\">" +
      field("qpNumber", n + " #", q.qpNumber) +
      field("contractNo", "Contract / T#", q.contractNo) +
      field("project", "Project", q.project) +
      field("billingNo", "Project billing number", q.billingNo || "") +
      field("notes", "Notes", q.notes, "textarea") +
      field("ccExtra", "Extra cc on letters (one per line, or use Add/Remove on the NTP and Close-out tabs)", (q.ccExtra || []).join("\n"), "textarea") +
      '</div><div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn primary" data-act="save-qp-info">Save</button>' +
      '<button class="btn" data-act="add-supplement">Add supplement (e.g. ' +
      esc(q.qpNumber) +
      "A)</button>" +
      (q.qpClosed
        ? '<button class="btn" data-act="qp-tab" data-tab="closeout">View close-out</button>' +
          '<button class="btn" data-act="reopen-qp">Undo close-out</button>'
        : '<button class="btn good" data-act="qp-tab" data-tab="closeout">Close out · return ' +
          E.fmtMoney(Math.max(E.qpNtp(q) - E.qpSpent(q), 0)) +
          " to " +
          esc(taskNoun(c).toLowerCase()) +
          "</button>") +
      '<button class="btn danger" data-act="cancel-qp">Mark canceled</button>' +
      (t.closed
        ? ""
        : '<button class="btn ghost" data-act="delete-qp" data-id="' +
          esc(q.id) +
          '">Delete from ledger</button>') +
      "</div>" +
      '<p class="muted" style="margin:10px 0 0">Canceled ' +
      esc(nouns(c)) +
      " stay on the ledger. Delete removes the row if this " +
      esc(n) +
      " should not have been entered.</p>" +
      "</div>" +
      '<div class="card"><h3>Money</h3><p>NTP ' +
      E.fmtMoney(q.ntpAmount) +
      " · spent " +
      E.fmtMoney(E.qpSpent(q)) +
      " · balance " +
      E.fmtMoney(E.qpRemaining(q)) +
      (q.qpClosed ? " · returned " + E.fmtMoney(E.qpReturned(q)) : "") +
      "</p></div>"
    );
  }

  function leftoverToTask(q) {
    return E.qpLeftover(q);
  }

  function willReturnLeftover(q) {
    if (q && q.qpClosed) return E.qpReturned(q) > 0.009 || E.qpLeftover(q) < 0.009;
    return ui.closeoutReturnLeftover !== false;
  }

  function confirmDeleteQp(c, t, q) {
    var n = noun(c);
    var tn = taskNoun(c);
    var label = n + " " + (q.qpNumber || "");
    var lines = ["Delete " + label + " from the ledger? This cannot be undone."];
    var ntp = E.qpNtp(q);
    var spent = E.qpSpent(q);
    if (ntp && !q.qpClosed && q.status !== "canceled") {
      lines.push(E.fmtMoney(ntp) + " NTP will no longer count against " + tn + " " + t.number + ".");
    }
    if (spent) {
      lines.push(E.fmtMoney(spent) + " in posted invoices will be deleted with it.");
    }
    if (q.qpClosed && ntp) {
      lines.push("Leftover NTP is already back on the " + tn.toLowerCase() + ".");
    }
    lines.push("Any saved proposal PDF will be removed.");
    return confirm(lines.join("\n\n"));
  }

  function finishDeleteQp(c, t, q) {
    var id = q.id;
    var num = q.qpNumber;
    E.noteSyncRemoved(state, "qp", id);
    var removed = E.deleteQp(t, id);
    if (!removed) {
      toast(
        t && t.closed
          ? "Reopen the " + taskNoun(c).toLowerCase() + " first"
          : "Could not delete that " + noun(c)
      );
      return;
    }
    ui.selectedQpIds = selectedQpIds().filter(function (x) {
      return x !== id;
    });
    if (ui.qpId === id) {
      ui.qpId = null;
      ui.qpTab = "info";
    }
    ui.invoiceId = null;
    var pdfLib = window.ConTrakPdf;
    var done = pdfLib ? pdfLib.removePdf(id) : Promise.resolve();
    Promise.resolve(done)
      .catch(function () {})
      .then(function () {
        save();
        toast(noun(c) + " " + num + " removed from the ledger");
        render();
      });
  }

  function selectedQpIds() {
    return ui.selectedQpIds || [];
  }

  function qpIsSelected(id) {
    return selectedQpIds().indexOf(id) >= 0;
  }

  function selectedCloseableQps(t) {
    return E.qpsByIds(t, selectedQpIds()).filter(E.isQpCloseable);
  }

  function previewBulkBatch(t) {
    var stored = ui.bulkCloseoutId ? E.findBulkCloseout(t, ui.bulkCloseoutId) : null;
    if (stored) return stored;
    var rows = selectedCloseableQps(t).map(function (q) {
      return E.closeoutSnapshot(q, { returnLeftover: ui.bulkReturnLeftover !== false });
    });
    return {
      date: ui.bulkDate || E.todayISO(),
      notes: ui.bulkNotes || "",
      rows: rows,
      totals: E.sumCloseoutRows(rows),
      preview: true,
    };
  }

  function clearBulkUi() {
    ui.selectedQpIds = [];
    ui.bulkCloseout = false;
    ui.bulkCloseoutId = null;
    ui.bulkDate = "";
    ui.bulkNotes = "";
    ui.bulkCc = null;
    ui.taskCloseout = false;
  }

  function renderCloseout(c, t, q) {
    var leftover = leftoverToTask(q);
    var returning = willReturnLeftover(q);
    var extra = !q.qpClosed && returning ? leftover : 0;
    var afterTask = E.money(E.taskUnallocated(t) + extra);
    var n = noun(c);
    var tn = taskNoun(c);
    var letter = renderQpCloseoutLetter(c, t, q, leftover);
    var closedKept = q.qpClosed && E.qpKeptAllocated(q) > 0.009;
    var banner;
    if (q.qpClosed) {
      banner = closedKept
        ? '<div class="banner info">Closed ' +
          E.fmtDate(q.closeoutDate) +
          ". Unspent " +
          E.fmtMoney(E.qpKeptAllocated(q)) +
          " stays on this " +
          esc(n) +
          ". Available on " +
          esc(tn) +
          " " +
          esc(t.number) +
          " does not go up.</div>"
        : '<div class="banner info">Closed ' +
          E.fmtDate(q.closeoutDate) +
          ". Unspent " +
          E.fmtMoney(E.qpReturned(q)) +
          " returned to " +
          esc(tn) +
          " " +
          esc(t.number) +
          " and is available for the next " +
          esc(n) +
          ".</div>";
    } else {
      banner =
        "<p>After the work is performed, issue a close-out letter. Leave <b>Return unspent NTP</b> checked if leftover should be available for another " +
        esc(n) +
        " on this " +
        esc(tn).toLowerCase() +
        ". Uncheck it if leftover stays charged to this " +
        esc(n) +
        " (Available on the " +
        esc(tn).toLowerCase() +
        " does not change). Leftover does not leave agreement " +
        esc(c.code) +
        " until you close the " +
        esc(tn).toLowerCase() +
        " itself.</p>";
    }
    var returnBox = q.qpClosed
      ? ""
      : '<label class="chk" style="margin:10px 0 4px"><input type="checkbox" id="returnLeftover" data-act="toggle-return-leftover"' +
        (returning ? " checked" : "") +
        "> Return unspent NTP to " +
        esc(tn) +
        " " +
        esc(t.number) +
        " (available for another " +
        esc(n) +
        ")</label>";
    var unspentLabel = returning
      ? "Unspent returning to " + tn + " " + t.number
      : "Unspent staying on this " + n;
    var issueLabel = returning
      ? "Issue close-out · return " + E.fmtMoney(leftover)
      : "Issue close-out · keep " + E.fmtMoney(leftover) + " allocated";
    return (
      letter +
      '<div class="card no-print"><h2>Close-out letter</h2>' +
      banner +
      returnBox +
      '<div class="fields">' +
      '<label class="f">Close-out date<input id="closeoutDate" type="date" value="' +
      esc(q.closeoutDate || E.todayISO()) +
      '"' +
      (q.qpClosed ? " disabled" : "") +
      "></label>" +
      '<label class="f">NTP amount<input value="' +
      esc(E.fmtMoney(E.qpNtp(q))) +
      '" disabled></label>' +
      '<label class="f">Invoiced / spent<input value="' +
      esc(E.fmtMoney(E.qpSpent(q))) +
      '" disabled></label>' +
      '<label class="f">' +
      esc(unspentLabel) +
      '<input value="' +
      esc(E.fmtMoney(leftover)) +
      '" disabled></label>' +
      '<label class="f">' +
      esc(tn) +
      " free after this close-out<input value=\"" +
      esc(E.fmtMoney(afterTask)) +
      '" disabled></label>' +
      '<label class="f">Close-out notes<textarea id="closeoutNotes"' +
      (q.qpClosed ? " disabled" : "") +
      ">" +
      esc(q.closeoutNotes || "") +
      "</textarea></label></div>" +
      renderCcEditor(workingCc("closeout", c, t, q), "closeout") +
      '<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">' +
      (q.qpClosed
        ? '<button class="btn primary" data-act="print-closeout">Print close-out letter</button>' +
          '<button class="btn" data-act="reopen-qp">Undo close-out</button>'
        : '<button class="btn good" data-act="issue-closeout">' +
          issueLabel +
          "</button>" +
          '<button class="btn" data-act="print-closeout">Preview / print letter</button>') +
      "</div></div>"
    );
  }

  function renderQpCloseoutLetter(c, t, q, leftover) {
    leftover = leftover != null ? leftover : leftoverToTask(q);
    var returned = q.qpClosed ? E.qpReturned(q) : willReturnLeftover(q) ? leftover : 0;
    var kept = leftoverToTask(q);
    var keepOnQp = (q.qpClosed ? E.qpKeptAllocated(q) > 0.009 : !willReturnLeftover(q)) && kept > 0.009;
    var lh = E.ensureLetterhead(c);
    var cc = workingCc("closeout", c, t, q);
    var dateLong = E.fmtDateLong(q.closeoutDate || E.todayISO());
    var lead = lh.billingLeadIn == null ? "billing " : String(lh.billingLeadIn);
    var assignment =
      "Agreement #" +
      (c.code || "") +
      ", Task " +
      t.number +
      ", Quick Proposal " +
      q.qpNumber;
    var refBits = [q.contractNo, q.project].filter(Boolean);
    if (refBits.length) assignment += " (" + refBits.join(", ") + ")";
    var notes = String(q.closeoutNotes || "").trim();
    return (
      '<div class="paper-stack" id="closeoutLetter">' +
      '<article class="letter-page ntp-letter">' +
      officialLetterheadHtml(c, dateLong) +
      letterAddrHtml(lh) +
      '<p class="letter-salute">' +
      esc(lh.contractorSalutation || "Dear Sir or Madam:") +
      "</p>" +
      "<p>This letter is in reference to " +
      esc(lead) +
      "Contract No. " +
      esc(lh.billingContractNo || "") +
      " " +
      esc(lh.billingContractTitle || "") +
      ".</p>" +
      "<p>Please consider this letter as official notice that work under " +
      esc(assignment) +
      " is complete. The NTP amount was " +
      esc(E.fmtMoneyLetter(E.qpNtp(q))) +
      ". Invoiced / spent is " +
      esc(E.fmtMoneyLetter(E.qpSpent(q))) +
      (keepOnQp
        ? ". Unspent funds of " +
          esc(E.fmtMoneyLetter(kept)) +
          " remain allocated to this Quick Proposal on Task " +
          esc(t.number) +
          " and are not available for additional Quick Proposals.</p>"
        : ". Unspent funds of " +
          esc(E.fmtMoneyLetter(returned)) +
          " are returned to Task " +
          esc(t.number) +
          " for additional Quick Proposals.</p>") +
      (notes ? "<p>" + nl(notes) + "</p>" : "") +
      "<p>Should you have any questions, please contact me at " +
      esc(lh.signerPhone || "") +
      ".</p>" +
      letterSignHtml(lh) +
      letterCcBlockHtml(cc) +
      officialLetterFooterHtml() +
      "</article></div>"
    );
  }

  function renderBulkCloseoutForm(c, t, batch) {
    batch = batch || previewBulkBatch(t);
    var n = noun(c);
    var ns = nouns(c);
    var tn = taskNoun(c);
    var totals = batch.totals || E.sumCloseoutRows(batch.rows || []);
    var extra = batch.preview ? totals.returned : 0;
    var afterTask = E.money(E.taskUnallocated(t) + extra);
    var issued = !batch.preview && ui.bulkCloseoutId;
    var rowHtml = (batch.rows || [])
      .map(function (r) {
        return (
          "<tr><td>" +
          esc(r.qpNumber) +
          "</td><td>" +
          esc(r.project) +
          "</td><td>" +
          esc(r.contractNo) +
          '</td><td class="num">' +
          E.fmtMoney(r.ntpAmount) +
          '</td><td class="num">' +
          E.fmtMoney(r.spent) +
          '</td><td class="num">' +
          E.fmtMoney(r.returned) +
          "</td></tr>"
        );
      })
      .join("");
    return (
      '<div class="card no-print"><h2>Bulk close-out · ' +
      esc(tn) +
      " " +
      esc(t.number) +
      "</h2>" +
      (issued
        ? '<div class="banner info">Closed ' +
          totals.count +
          " " +
          (totals.count === 1 ? n : ns) +
          " on " +
          E.fmtDate(batch.date) +
          ". Unspent " +
          E.fmtMoney(totals.returned) +
          (batch.returnLeftover === false
            ? " stays allocated on those " +
              esc(ns) +
              " — Available on " +
              esc(tn) +
              " " +
              esc(t.number) +
              " does not go up."
            : " returned to " +
              esc(tn) +
              " " +
              esc(t.number) +
              " for the next " +
              esc(n) +
              ".") +
          "</div>"
        : "<p>Select open " +
          esc(ns) +
          " on this " +
          esc(tn).toLowerCase() +
          ". One letter lists every closed assignment. Leave <b>Return unspent NTP</b> checked to free leftover for another " +
          esc(n) +
          ". Uncheck it if leftover stays charged to those " +
          esc(ns) +
          ". Leftover does not leave agreement " +
          esc(c.code) +
          " until you close the " +
          esc(tn).toLowerCase() +
          " itself.</p>") +
      (totals.count
        ? '<table class="grid"><thead><tr><th>' +
          esc(n) +
          " #</th><th>Project</th><th>Contract</th><th>NTP</th><th>Spent</th><th>Returned to " +
          esc(tn) +
          "</th></tr></thead><tbody>" +
          rowHtml +
          "</tbody><tfoot><tr><td colspan=\"3\"><b>" +
          totals.count +
          " " +
          (totals.count === 1 ? n : ns) +
          '</b></td><td class="num"><b>' +
          E.fmtMoney(totals.ntpAmount) +
          '</b></td><td class="num"><b>' +
          E.fmtMoney(totals.spent) +
          '</b></td><td class="num"><b>' +
          E.fmtMoney(totals.returned) +
          "</b></td></tr></tfoot></table>"
        : '<div class="banner">Check two or more ' +
          esc(ns) +
          " in the ledger, then issue the close-out.</div>") +
      (issued
        ? ""
        : '<label class="chk" style="margin:10px 0 4px"><input type="checkbox" id="bulkReturnLeftover" data-act="toggle-bulk-return-leftover"' +
          (ui.bulkReturnLeftover !== false ? " checked" : "") +
          "> Return unspent NTP to " +
          esc(tn) +
          " " +
          esc(t.number) +
          " (available for another " +
          esc(n) +
          ")</label>") +
      '<div class="fields" style="margin-top:12px">' +
      '<label class="f">Close-out date<input id="bulkCloseoutDate" data-act="bulk-date" type="date" value="' +
      esc(batch.date || E.todayISO()) +
      '"' +
      (issued ? " disabled" : "") +
      "></label>" +
      '<label class="f">' +
      (ui.bulkReturnLeftover !== false ? "Unspent returning to " + tn + " " + t.number : "Unspent staying on these " + ns) +
      '<input value="' +
      esc(E.fmtMoney(totals.returned)) +
      '" disabled></label>' +
      '<label class="f">' +
      esc(tn) +
      " free after this close-out<input value=\"" +
      esc(E.fmtMoney(afterTask)) +
      '" disabled></label>' +
      '<label class="f">Close-out notes<textarea id="bulkCloseoutNotes"' +
      (issued ? " disabled" : "") +
      ">" +
      esc(batch.notes || "") +
      "</textarea></label></div>" +
      renderCcEditor(workingCc("bulk", c, t, null), "bulk") +
      '<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">' +
      (issued
        ? '<button class="btn primary" data-act="print-bulk-closeout">Print close-out letter</button>' +
          '<button class="btn" data-act="undo-bulk-closeout">Undo this close-out · reopen these ' +
          esc(ns) +
          "</button>"
        : '<button class="btn good" data-act="issue-bulk-closeout"' +
          (totals.count ? "" : " disabled") +
          ">" +
          (ui.bulkReturnLeftover !== false
            ? "Issue close-out · return " + E.fmtMoney(totals.returned) + " to " + tn + " " + t.number
            : "Issue close-out · keep leftover allocated") +
          "</button>" +
          '<button class="btn" data-act="print-bulk-closeout"' +
          (totals.count ? "" : " disabled") +
          ">Preview / print letter</button>") +
      '<button class="btn" data-act="cancel-bulk-closeout">Done</button></div></div>'
    );
  }

  function renderBulkCloseoutLetter(c, t, batch) {
    batch = batch || previewBulkBatch(t);
    var totals = batch.totals || E.sumCloseoutRows(batch.rows || []);
    var n = noun(c);
    var ns = nouns(c);
    var lh = E.ensureLetterhead(c);
    var cc = workingCc("bulk", c, t, null);
    var lead = lh.billingLeadIn == null ? "billing " : String(lh.billingLeadIn);
    var notes = String(batch.notes || "").trim();
    var rows = (batch.rows || [])
      .map(function (r) {
        return (
          '<tr><td style="text-align:center">' +
          esc(r.qpNumber) +
          '</td><td style="text-align:center">' +
          esc(r.project) +
          '</td><td style="text-align:center">' +
          esc(r.contractNo) +
          '</td><td style="text-align:center">' +
          E.fmtMoney(r.ntpAmount) +
          '</td><td style="text-align:center">' +
          E.fmtMoney(r.spent) +
          '</td><td style="text-align:center">' +
          E.fmtMoney(r.returned) +
          "</td></tr>"
        );
      })
      .join("");
    return (
      '<div class="paper-stack" id="bulkCloseoutLetter">' +
      '<article class="letter-page ntp-letter">' +
      officialLetterheadHtml(c, E.fmtDateLong(batch.date || E.todayISO())) +
      letterAddrHtml(lh) +
      '<p class="letter-salute">' +
      esc(lh.contractorSalutation || "Dear Sir or Madam:") +
      "</p>" +
      "<p>This letter is in reference to " +
      esc(lead) +
      "Contract No. " +
      esc(lh.billingContractNo || "") +
      " " +
      esc(lh.billingContractTitle || "") +
      ".</p>" +
      "<p>Please consider this letter as official notice that work under the following Quick Proposals on Task " +
      esc(t.number) +
      " is complete. " +
      (batch.returnLeftover === false || (batch.preview && ui.bulkReturnLeftover === false)
        ? "Unspent NTP remains allocated to those Quick Proposals and is not available for additional Quick Proposals on Task " +
          esc(t.number) +
          "."
        : "Unspent funds of " +
          esc(E.fmtMoneyLetter(totals.returned)) +
          " are returned to Task " +
          esc(t.number) +
          " for additional Quick Proposals.") +
      "</p>" +
      '<div class="closeout-chart-wrap"><table class="prop-items closeout-chart" style="text-align:center"><thead><tr>' +
      '<th style="text-align:center">' +
      esc(n) +
      ' #</th><th style="text-align:center">Project</th>' +
      '<th style="text-align:center">Design contract / T#</th>' +
      '<th style="text-align:center">NTP amount</th>' +
      '<th style="text-align:center">Invoiced / spent</th>' +
      '<th style="text-align:center">Returned to Task ' +
      esc(t.number) +
      "</th></tr></thead><tbody>" +
      rows +
      '</tbody><tfoot><tr><th colspan="3" style="text-align:center">Total · ' +
      totals.count +
      " " +
      (totals.count === 1 ? n : ns) +
      '</th><th style="text-align:center">' +
      E.fmtMoney(totals.ntpAmount) +
      '</th><th style="text-align:center">' +
      E.fmtMoney(totals.spent) +
      '</th><th style="text-align:center">' +
      E.fmtMoney(totals.returned) +
      "</th></tr></tfoot></table></div>" +
      (notes ? "<p>" + nl(notes) + "</p>" : "") +
      "<p>Should you have any questions, please contact me at " +
      esc(lh.signerPhone || "") +
      ".</p>" +
      letterSignHtml(lh) +
      letterCcBlockHtml(cc) +
      officialLetterFooterHtml() +
      "</article></div>"
    );
  }

  function renderPastBulkCloseouts(c, t) {
    var list = ((t && t.bulkCloseouts) || []).slice().reverse();
    if (!list.length) return "";
    var n = noun(c);
    var ns = nouns(c);
    var items = list
      .map(function (b) {
        var tot = b.totals || E.sumCloseoutRows(b.rows || []);
        return (
          "<tr><td>" +
          E.fmtDate(b.date) +
          "</td><td>" +
          tot.count +
          " " +
          (tot.count === 1 ? n : ns) +
          "</td><td>" +
          esc(
            (b.rows || [])
              .map(function (r) {
                return r.qpNumber;
              })
              .join(", ")
          ) +
          '</td><td class="num">' +
          E.fmtMoney(tot.returned) +
          '</td><td><button class="btn small" data-act="view-bulk-closeout" data-id="' +
          esc(b.id) +
          '">View / print</button> ' +
          '<button class="btn small" data-act="undo-bulk-closeout" data-id="' +
          esc(b.id) +
          '">Undo</button></td></tr>'
        );
      })
      .join("");
    return (
      '<div class="card no-print"><h3>Previous bulk close-outs</h3>' +
      '<table class="grid"><thead><tr><th>Date</th><th>Closed</th><th>' +
      esc(n) +
      " #</th><th>Returned to " +
      esc(taskNoun(c)) +
      '</th><th></th></tr></thead><tbody>' +
      items +
      "</tbody></table></div>"
    );
  }

  function renderTaskCloseoutForm(c, t) {
    var leftover = E.money(Math.max(Number(t.poAmount || 0) - E.taskSpent(t), 0));
    var open = E.qpCounts(t).open;
    return (
      '<div class="card no-print"><h2>Close out ' +
      esc(taskNoun(c)) +
      " " +
      esc(t.number) +
      "</h2>" +
      "<p>Use this when the funded " +
      esc(taskNoun(c).toLowerCase()) +
      " is finished. Open " +
      esc(nouns(c)) +
      " will be closed first (their unspent NTP returns here), then leftover PO of <b>" +
      E.fmtMoney(leftover) +
      "</b> returns to agreement <b>" +
      esc(c.code) +
      "</b> and can fund another " +
      esc(taskNoun(c).toLowerCase()) +
      ".</p>" +
      (open
        ? '<div class="banner">' +
          open +
          " open " +
          (open === 1 ? noun(c) : nouns(c)) +
          " will be closed with this " +
          esc(taskNoun(c).toLowerCase()) +
          ".</div>"
        : "") +
      '<div class="fields"><label class="f">Close-out date<input id="taskCloseoutDate" type="date" value="' +
      esc(E.todayISO()) +
      '"></label>' +
      '<label class="f">Notes<textarea id="taskCloseoutNotes"></textarea></label></div>' +
      '<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn good" data-act="issue-task-closeout">Issue task close-out · return ' +
      E.fmtMoney(leftover) +
      " to " +
      esc(c.code) +
      "</button>" +
      '<button class="btn" data-act="cancel-task-closeout">Cancel</button></div></div>'
    );
  }

  function renderTaskCloseoutLetter(c, t) {
    return (
      '<div class="paper-stack" id="taskCloseoutLetter">' +
      '<article class="letter-page ntp-letter">' +
      officialLetterheadHtml(c, E.fmtDateLong(t.closeoutDate || E.todayISO())) +
      "<p>Agreement <b>" +
      esc(c.code) +
      "</b> · " +
      esc(c.title || "") +
      "<br>Contractor: " +
      esc(c.contractor) +
      "<br>" +
      esc(taskNoun(c)) +
      " " +
      esc(t.number) +
      "</p>" +
      "<p>This funded " +
      esc(taskNoun(c).toLowerCase()) +
      " is complete. Unspent purchase-order funds are returned to the agreement and may be used to fund another " +
      esc(taskNoun(c).toLowerCase()) +
      ".</p>" +
      "<p>Task PO: <b>" +
      E.fmtMoney(t.poAmount) +
      "</b><br>Spent: <b>" +
      E.fmtMoney(E.taskSpent(t)) +
      "</b><br>Unspent funds returned to agreement " +
      esc(c.code) +
      ": <b>" +
      E.fmtMoney(E.taskReturnedToContract(t)) +
      "</b></p>" +
      "<p>Close-out date: " +
      E.fmtDate(t.closeoutDate || E.todayISO()) +
      "<br>Notes: " +
      esc(t.closeoutNotes || "") +
      "</p>" +
      "<p>cc: DOT Finance; DOT Audit Management. Leftover PO returns to the agreement. Closing the consultant agreement itself remains a Finance and Audit action (2 CFR 200.343).</p>" +
      officialLetterFooterHtml() +
      "</article></div>"
    );
  }

  function field(id, label, val, type) {
    if (type === "textarea") {
      return (
        '<label class="f">' +
        esc(label) +
        '<textarea id="' +
        id +
        '">' +
        esc(val || "") +
        "</textarea></label>"
      );
    }
    return (
      '<label class="f">' +
      esc(label) +
      '<input id="' +
      id +
      '" value="' +
      esc(val || "") +
      '"></label>'
    );
  }

  function itemOptions(c, selected) {
    return (
      '<option value="">— pay item —</option>' +
      (c.payItems || [])
        .map(function (it) {
          return (
            '<option value="' +
            esc(it.code) +
            '"' +
            (it.code === selected ? " selected" : "") +
            ">" +
            esc(it.itemNo || it.code) +
            " · " +
            esc(it.description) +
            (it.unitPrice ? " · " + E.fmtMoney(it.unitPrice) : "") +
            "</option>"
          );
        })
        .join("")
    );
  }

  function renderPdfDrop(q) {
    var has = q && q.proposalPdf;
    if (has) {
      return (
        '<div class="pdf-drop no-print" id="pdfDrop">' +
        '<div class="banner info">Original consultant proposal: <b>' +
        esc(q.proposalPdf.name) +
        "</b>" +
        (q.proposalPdf.pageCount
          ? " · " +
            q.proposalPdf.pageCount +
            " page" +
            (q.proposalPdf.pageCount === 1 ? "" : "s")
          : "") +
        ". The NTP packet prints the Secretary letter plus this PDF — not a rebuilt table. " +
        '<label class="btn small">Replace<input type="file" id="propPdf" accept="application/pdf" hidden></label> ' +
        '<button class="btn small danger" data-act="remove-pdf">Remove</button></div></div>'
      );
    }
    return (
      '<div class="pdf-drop no-print" id="pdfDrop">' +
      '<label class="pdf-drop-zone" id="pdfDropZone">Drop the consultant proposal or invoice PDF here' +
      "<small>Proposals fill the NTP. Invoices find the QP on the ledger, check the NTP, and build the review form.</small>" +
      '<input type="file" id="propPdf" accept="application/pdf" hidden></label></div>'
    );
  }

  function renderProposal(c, t, q) {
    if (!q.proposal) q.proposal = { status: "draft", lines: [], reviewNotes: "" };
    var review = E.reviewProposal(c, q.proposal);
    var unalloc = E.taskUnallocated(t) + (q.ntpAmount ? 0 : 0);
    /* If this QP already has an NTP, remaining for a revised proposal is unallocated + current NTP */
    var room = E.money(E.taskUnallocated(t) + E.qpNtp(q));
    var over = review.total > room + 0.009 && room >= 0;
    var lines = (q.proposal.lines || [])
      .map(function (l, i) {
        return (
          "<tr>" +
          '<td><select data-act="prop-item" data-i="' +
          i +
          '">' +
          itemOptions(c, l.itemCode) +
          "</select></td>" +
          '<td class="muted">' +
          esc(l.unit || "") +
          "</td>" +
          '<td class="num">' +
          E.fmtMoney(l.unitPrice || 0) +
          "</td>" +
          '<td><input data-act="prop-qty" data-i="' +
          i +
          '" value="' +
          esc(l.proposedQty || "") +
          '" style="width:80px;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:4px"></td>' +
          '<td><input data-act="prop-revqty" data-i="' +
          i +
          '" value="' +
          esc(l.reviewedQty != null ? l.reviewedQty : "") +
          '" placeholder="same" style="width:80px;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:4px"></td>' +
          '<td class="num">' +
          E.fmtMoney(
            (l.reviewedQty != null && l.reviewedQty !== "" ? Number(l.reviewedQty) : Number(l.proposedQty || 0)) *
              Number(l.unitPrice || 0)
          ) +
          "</td>" +
          '<td><button class="btn small danger" data-act="prop-del" data-i="' +
          i +
          '">×</button></td></tr>'
        );
      })
      .join("");
    var flags = review.flags
      .map(function (f) {
        return (
          '<div class="check"><div class="s ' +
          (f.severity === "fail" ? "fail" : f.severity === "warn" ? "warn" : "pass") +
          '">' +
          esc(f.severity) +
          "</div><div>" +
          esc(f.message) +
          "</div></div>"
        );
      })
      .join("");
    var estVar = E.estimateVariance(q.independentEstimate, review.total);
    var estBanner =
      estVar.status === "ok"
        ? '<div class="banner info">' + esc(estVar.message) + "</div>"
        : '<div class="banner">' + esc(estVar.message) + "</div>";
    E.ensurePspm(q);
    return (
      renderPdfDrop(q) +
      '<div class="card"><h2>Consultant proposal review</h2>' +
      "<p class=\"muted\">PSPM §14: the PM prepares a scope of work and independent estimate <b>before</b> reviewing the consultant’s cost proposal. The proposal must include a work plan, cost, and schedule. Engineer qty overrides the proposal when you issue the NTP. Unit prices come from this agreement’s catalog.</p>" +
      estBanner +
      '<div class="fields" style="margin-bottom:10px">' +
      '<label class="f">Independent estimate (PM)<input id="indepEst" value="' +
      esc(q.independentEstimate || "") +
      '" placeholder="0"></label>' +
      '<label class="f">Proposal date<input id="propDate" type="date" value="' +
      esc((q.proposal && q.proposal.submittedDate) || "") +
      '"></label>' +
      '<label class="f">Project name on proposal<input id="propProject" value="' +
      esc((q.proposal && q.proposal.projectName) || q.project || "") +
      '"></label></div>' +
      '<div class="chk-grid" style="margin-bottom:10px">' +
      '<label class="chk"><input type="checkbox" id="pspWorkPlan"' +
      (q.pspm.workPlan ? " checked" : "") +
      "> Work plan included</label>" +
      '<label class="chk"><input type="checkbox" id="pspSchedule"' +
      (q.pspm.schedule ? " checked" : "") +
      "> Schedule included</label></div>" +
      '<div class="row-between"><div>Proposed / reviewed total: <b>' +
      E.fmtMoney(review.total) +
      "</b> · task room " +
      E.fmtMoney(room) +
      (over ? ' <span class="fail">exceeds unallocated task funds</span>' : "") +
      '</div><button class="btn" data-act="prop-add">+ Line</button></div>' +
      '<div style="overflow:auto"><table class="grid"><thead><tr><th>Item</th><th>Unit</th><th>Unit price</th><th>Proposed qty</th><th>Engineer qty</th><th>Amount</th><th></th></tr></thead><tbody>' +
      (lines || '<tr><td colspan="7" class="muted">No lines yet.</td></tr>') +
      "</tbody></table></div>" +
      '<label class="f" style="margin-top:10px">Review notes<textarea id="reviewNotes">' +
      esc(q.proposal.reviewNotes || "") +
      "</textarea></label>" +
      '<div style="margin-top:10px;display:flex;gap:8px">' +
      '<button class="btn" data-act="prop-save">Save draft</button>' +
      '<button class="btn primary" data-act="prop-approve">Approve proposal</button>' +
      '<button class="btn" data-act="prop-revision">Request revision</button>' +
      "</div></div>" +
      (flags ? '<div class="card"><h3>Review flags</h3><div class="checks">' + flags + "</div></div>" : "")
    );
  }

  function renderNtp(c, t, q) {
    var pkt = E.buildNtpPacket(c, t, q);
    var lineRows = pkt.proposalRows
      .map(function (l) {
        return (
          "<tr><td>" +
          esc(l.itemNo) +
          "</td><td>" +
          esc(l.description) +
          "</td><td>" +
          esc(l.unit) +
          '</td><td class="num">' +
          esc(l.qty) +
          '</td><td class="num">' +
          E.fmtMoney(l.unitPrice) +
          '</td><td class="num">' +
          E.fmtMoney(l.amount) +
          "</td></tr>"
        );
      })
      .join("");
    E.ensurePspm(q);
    var nextAmt = pkt.amount || E.money(q.ntpAmount || 0);
    var scope = q.ntpDate ? E.ntpScopeChange(q.ntpAmount, nextAmt) : { kind: "initial", message: "" };
    var scopeBanner = scope.message
      ? '<div class="banner">' + esc(scope.message) + "</div>"
      : "";
    var gateChecks =
      wf(c).pspNtpGate === false
        ? ""
        : '<div class="chk-grid" style="margin:10px 0">' +
          '<label class="chk"><input type="checkbox" id="pspWorkPlan"' +
          (q.pspm.workPlan ? " checked" : "") +
          "> Work plan in the proposal</label>" +
          '<label class="chk"><input type="checkbox" id="pspSchedule"' +
          (q.pspm.schedule ? " checked" : "") +
          "> Schedule in the proposal</label>" +
          '<label class="chk"><input type="checkbox" id="pspAudit"' +
          (q.pspm.auditReview ? " checked" : "") +
          "> Audit pre-award review / risk assessment</label>" +
          '<label class="chk"><input type="checkbox" id="pspDbe"' +
          (q.pspm.dbeGoal ? " checked" : "") +
          "> DBE goal set (federal)</label>" +
          '<label class="chk"><input type="checkbox" id="pspDbeNa"' +
          (q.pspm.dbeNa ? " checked" : "") +
          "> DBE N/A (state-only)</label>" +
          '<label class="chk"><input type="checkbox" id="pspFunding"' +
          (q.pspm.fundingAuthorized ? " checked" : "") +
          "> Funding authorized for this task</label></div>" +
          '<label class="f">Independent estimate (PM)<input id="indepEst" value="' +
          esc(q.independentEstimate || "") +
          '"></label>';
    return (
      renderPdfDrop(q) +
      '<div class="card no-print"><h2>Issue NTP</h2>' +
      (q.ntpDate
        ? '<div class="banner info">NTP issued ' +
          E.fmtDate(q.ntpDate) +
          " for " +
          E.fmtMoney(q.ntpAmount) +
          ". Issuing again records a revised NTP. Print sends the DelDOT letter plus the consultant’s original proposal PDF.</div>"
        : "<p>PSPM §14: the NTP date is the earliest date work may begin. Print sends the Secretary letter plus the consultant’s original proposal PDF (drop it above if it is not attached yet).</p>") +
      scopeBanner +
      '<div class="fields">' +
      '<label class="f">NTP / ledger date<input id="ntpDate" type="date" value="' +
      esc(q.ntpDate || E.todayISO()) +
      '"></label>' +
      '<label class="f">Letter date<input id="ntpLetterDate" type="date" value="' +
      esc(q.ntpLetterDate || q.ntpDate || E.todayISO()) +
      '"></label>' +
      '<label class="f">Proposal date<input id="propDate" type="date" value="' +
      esc((q.proposal && q.proposal.submittedDate) || q.ntpDate || "") +
      '"></label>' +
      '<label class="f">Lump-sum amount (if no line items)<input id="ntpLump" value="' +
      esc(q.ntpAmount || "") +
      '"></label>' +
      '<label class="f">NTP notes<textarea id="ntpNotes">' +
      esc(q.ntpNotes || "") +
      "</textarea></label></div>" +
      gateChecks +
      renderCcEditor(workingCc("ntp", c, t, q), "ntp") +
      "<p>From proposal lines: <b>" +
      E.fmtMoney(pkt.amount) +
      "</b></p>" +
      (lineRows
        ? '<table class="grid"><thead><tr><th>Item No.</th><th>Description</th><th>Unit</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>' +
          lineRows +
          "</tbody></table>"
        : "") +
      '<div style="margin-top:12px;display:flex;gap:8px">' +
      '<button class="btn primary" data-act="issue-ntp">Issue / revise NTP</button>' +
      '<button class="btn" data-act="print-ntp">Print NTP packet</button>' +
      "</div></div>" +
      renderNtpGate(c, q) +
      renderNtpPacket(c, t, q, pkt)
    );
  }

  function nl(text) {
    return esc(text || "").replace(/\n/g, "<br>");
  }

  function renderNtpPacket(c, t, q, pkt) {
    pkt = pkt || E.buildNtpPacket(c, t, q);
    var lh = pkt.letterhead;
    var addr = String(lh.contractorAddress || "").split("\n");
    var cc = workingCc("ntp", c, t, q);
    var propRows = pkt.proposalRows
      .map(function (l) {
        return (
          "<tr><td>" +
          esc(l.itemNo) +
          "</td><td>" +
          esc(l.description) +
          '</td><td class="num">' +
          esc(l.qty) +
          "</td><td>" +
          esc(l.unitMeasure) +
          '</td><td class="num">' +
          E.fmtMoney(l.unitPrice) +
          '</td><td class="num">' +
          E.fmtMoney(l.amount) +
          "</td></tr>"
        );
      })
      .join("");
    var bodyParts = pkt.body.split("\n\n");
    var letterBody = bodyParts
      .map(function (p) {
        return "<p>" + nl(p) + "</p>";
      })
      .join("");
    return (
      '<div class="paper-stack" id="ntpLetter">' +
      '<article class="letter-page ntp-letter">' +
      officialLetterheadHtml(c, pkt.letterDateLong) +
      letterAddrHtml(lh) +
      '<p class="letter-salute">' +
      esc(pkt.salutation) +
      "</p>" +
      letterBody +
      letterSignHtml(lh) +
      letterCcBlockHtml(cc) +
      officialLetterFooterHtml() +
      "</article>" +
      (q.proposalPdf
        ? '<div id="ntpProposalScan"></div>'
        : renderGeneratedProposalPage(c, pkt, propRows, addr)) +
      "</div>"
    );
  }

  function renderGeneratedProposalPage(c, pkt, propRows, addr) {
    var lh = pkt.letterhead;
    return (
      '<article class="letter-page ntp-proposal">' +
      '<div class="prop-head"><div class="prop-from"><b>' +
      esc(lh.contractorName || c.contractor || "") +
      "</b>" +
      addr
        .map(function (line) {
          return line ? "<div>" + esc(line) + "</div>" : "";
        })
        .join("") +
      (lh.contractorPhone ? "<div>Phone: " + esc(lh.contractorPhone) + "</div>" : "") +
      '</div><div class="prop-to"><b>' +
      esc(lh.deldotMailName) +
      "</b><div>" +
      esc(lh.deldotStreet) +
      "</div><div>" +
      esc(lh.deldotPoBox) +
      "</div><div>" +
      esc(lh.deldotCity) +
      "</div><div>Attn: " +
      esc(lh.attention) +
      "</div></div></div>" +
      '<table class="prop-meta"><tbody>' +
      "<tr><th>Date:</th><td>" +
      esc(pkt.proposalDateLong) +
      "</td></tr>" +
      "<tr><th>Project Name:</th><td>" +
      esc(pkt.projectName) +
      "</td></tr>" +
      "<tr><th>Project Design Number:</th><td>" +
      esc(pkt.designNo) +
      "</td></tr>" +
      "<tr><th>AGR:</th><td>" +
      esc(pkt.agrLine) +
      "</td></tr>" +
      "<tr><th>Task:</th><td>" +
      esc(pkt.taskLine) +
      "</td></tr>" +
      "<tr><th>Project Billing Number:</th><td>" +
      esc(pkt.billingNo) +
      "</td></tr>" +
      "</tbody></table>" +
      '<table class="prop-items"><thead><tr><th>Item No.</th><th>Description</th><th>Units</th><th>Unit Measure</th><th>Price</th><th>Total</th></tr></thead><tbody>' +
      (propRows || '<tr><td colspan="6">No pay-item lines — lump-sum NTP ' + esc(pkt.amountLetter) + ".</td></tr>") +
      "</tbody></table>" +
      '<div class="prop-foot"><div><b>PROPOSAL</b><div>' +
      esc(pkt.proposalDateLong) +
      "</div></div><div class=\"prop-total\">Total Amount Due: <b>" +
      esc(pkt.amountLetter) +
      "</b></div></div></article>"
    );
  }

  function renderInvoice(c, t, q) {
    var inv =
      (q.invoices || []).find(function (i) {
        return i.id === ui.invoiceId;
      }) || null;
    var list = (q.invoices || [])
      .map(function (i) {
        return (
          '<tr data-act="open-inv" data-id="' +
          esc(i.id) +
          '"><td>' +
          esc(i.number) +
          "</td><td>" +
          E.fmtDate(i.date) +
          '</td><td class="num">' +
          E.fmtMoney(i.amount) +
          "</td><td>" +
          statusPill(i.status || "posted") +
          "</td></tr>"
        );
      })
      .join("");
    var body = inv ? renderInvoiceEditor(c, t, q, inv) : '<div class="muted">Select an invoice or drop a CGC invoice PDF. ConTrak finds this QP from AGR / Task / QP on the sheet.</div>';
    return (
      renderInvoiceDrop(inv) +
      '<div class="card no-print"><div class="row-between"><h2 style="margin:0">Invoices</h2>' +
      '<button class="btn primary" data-act="add-inv">+ Invoice</button></div>' +
      '<table class="grid"><thead><tr><th>#</th><th>Date</th><th>Amount</th><th>Status</th></tr></thead><tbody>' +
      (list || '<tr><td colspan="4" class="muted">No invoices.</td></tr>') +
      "</tbody></table></div>" +
      body +
      (inv ? renderInvoiceReview(c, t, q, inv) : "")
    );
  }

  function renderInvoiceDrop(inv) {
    var has = inv && inv.pdf;
    if (has) {
      return (
        '<div class="pdf-drop no-print" id="invDrop">' +
        '<div class="banner info">Consultant invoice: <b>' +
        esc(inv.pdf.name) +
        "</b>. Print checklist fills the payment-approval form and attaches this source sheet. " +
        '<label class="btn small">Replace<input type="file" id="invPdf" accept="application/pdf" hidden></label></div></div>'
      );
    }
    return (
      '<div class="pdf-drop no-print" id="invDrop">' +
      '<label class="pdf-drop-zone" id="invDropZone">Drop the consultant invoice PDF here' +
      "<small>Reads Invoice #, Task, QP, T#, and pay items from the CGC checklist invoice.</small>" +
      '<input type="file" id="invPdf" accept="application/pdf" hidden></label></div>'
    );
  }

  function renderInvoiceEditor(c, t, q, inv) {
    if (!inv.lines) inv.lines = [];
    if (!inv.adminChecks) inv.adminChecks = {};
    var ck = E.buildInvoiceChecklist(c, t, q, inv, tpl(c));
    var lineRows = inv.lines
      .map(function (l, i) {
        return (
          "<tr>" +
          '<td><select data-act="inv-item" data-i="' +
          i +
          '">' +
          itemOptions(c, l.itemCode) +
          "</select></td>" +
          '<td><input data-act="inv-qty" data-i="' +
          i +
          '" value="' +
          esc(l.qty || "") +
          '" style="width:80px;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:4px"></td>' +
          '<td class="num">' +
          E.fmtMoney(l.unitPrice || 0) +
          '</td><td class="num">' +
          E.fmtMoney(E.lineExt(l)) +
          "</td>" +
          '<td><button class="btn small danger" data-act="inv-del" data-i="' +
          i +
          '">×</button></td></tr>'
        );
      })
      .join("");
    var checks = ck.checks
      .map(function (x) {
        var admin = E.ADMIN_CHECKS.some(function (a) {
          return a.id === x.id;
        });
        return (
          '<div class="check"><div class="s ' +
          x.status +
          '">' +
          esc(x.status) +
          "</div><div><b>" +
          esc(x.label) +
          "</b><div class=\"muted\">" +
          esc(x.detail) +
          "</div>" +
          (admin
            ? '<label><input type="checkbox" data-act="admin-check" data-id="' +
              x.id +
              '"' +
              (inv.adminChecks[x.id] ? " checked" : "") +
              "> Confirmed</label>"
            : "") +
          (x.id === "quantities" && x.overridable
            ? '<label class="btn primary" style="display:inline-flex;align-items:center;gap:8px;margin-top:8px;cursor:pointer"><input type="checkbox" data-act="qty-override"' +
              (inv.qtyOverride ? " checked" : "") +
              "> Override — billed qty may exceed NTP qty because the invoice total is within the NTP amount</label>"
            : "") +
          (x.id === "no_unknown_items" && x.overridable
            ? '<label class="btn primary" style="display:inline-flex;align-items:center;gap:8px;margin-top:8px;cursor:pointer"><input type="checkbox" data-act="items-override"' +
              (inv.itemsOverride ? " checked" : "") +
              "> Override — billed items not on the NTP are allowed because the invoice total is within the NTP amount</label>"
            : "") +
          "</div></div>"
        );
      })
      .join("");
    var overall =
      ck.overall === "pass" ? "pass" : ck.overall === "fail" ? "fail" : "warn";
    return (
      '<div class="card no-print"><h2>Invoice ' +
      esc(inv.number || "") +
      ' · checklist <span class="' +
      overall +
      '">' +
      esc(ck.overall) +
      "</span></h2>" +
      '<div class="fields">' +
      '<label class="f">Invoice #<input id="invNumber" value="' +
      esc(inv.number || "") +
      '"></label>' +
      '<label class="f">Date<input id="invDate" type="date" value="' +
      esc(inv.date || "") +
      '"></label>' +
      '<label class="f">Amount<input id="invAmount" value="' +
      esc(inv.amount || 0) +
      '"></label></div>' +
      '<div class="row-between" style="margin-top:10px"><div class="muted">' +
      (wf(c).payItems
        ? "Line items vs NTP remaining quantities. Qty over NTP, or billed items that were not on the NTP, do not block posting if the invoice total is within NTP dollars — check Override on that row. Leave blank for a lump-sum check (dollar cap only)."
        : "Dollar check against NTP and the task PO. Finance turned unit prices off on this template.") +
      "</div>" +
      (wf(c).payItems
        ? '<button class="btn" data-act="inv-add-line">+ Pay item</button>'
        : "") +
      "</div>" +
      '<table class="grid"><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Extension</th><th></th></tr></thead><tbody>' +
      (lineRows || '<tr><td colspan="5" class="muted">No lines — lump-sum invoice.</td></tr>') +
      "</tbody></table>" +
      '<p>Line sum ' +
      E.fmtMoney(ck.lineSum) +
      " · remaining NTP before this invoice " +
      E.fmtMoney(ck.remainingBefore) +
      "</p>" +
      '<div class="checks">' +
      checks +
      "</div>" +
      '<div style="display:flex;align-items:center;gap:18px;flex-wrap:wrap;margin-top:12px">' +
      '<label style="display:inline-flex;align-items:center;gap:8px">' +
      '<input type="checkbox" data-act="inv-final"' +
      (inv.finalInvoice ? " checked" : "") +
      "> <b>Final invoice</b> for this " +
      esc(noun(c)) +
      "</label>" +
      '<label style="display:inline-flex;align-items:center;gap:8px">' +
      '<input type="checkbox" data-act="pay-check-all"' +
      (formChecksOf(inv).every(Boolean) ? " checked" : "") +
      "> <b>Check all</b> verification lines" +
      "</label>" +
      "</div>" +
      '<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn" data-act="save-inv">Save invoice</button>' +
      '<button class="btn good" data-act="post-inv">Post to ' +
      esc(noun(c)) +
      "</button>" +
      '<button class="btn primary" data-act="print-invoice-review">Print checklist</button>' +
      '<label class="btn">Import signature<input type="file" id="pmSign" accept="image/*" hidden></label>' +
      (E.ensureLetterhead(c).signatureDataUrl
        ? '<button class="btn" data-act="clear-sign">Remove signature</button>'
        : "") +
      "</div></div>"
    );
  }

  function formChecksOf(inv) {
    var marks = inv && Array.isArray(inv.formChecks) ? inv.formChecks.slice() : [];
    while (marks.length < 5) marks.push(false);
    return marks.slice(0, 5);
  }

  var PAY_CHECK_ITEMS = [
    "Verified that all work performed by the consultant on this payment is within allowable timeframes/dates as set forth in the signed agreement under which this work was performed.",
    "Verified that the scope of work performed by consultant is within the scope as set forth in the signed agreement under which this work was performed.",
    "Verified that the amount of this payment is within the upset limit as set forth in the signed agreement under which this work was performed",
    "Verified that all amounts being billed by the consultant are within other established limits including profit, overhead, travel, and other incidental costs.",
    "Communicated with fiscal staff or preparer of payment request as to how the invoice is to be funded (ie Federal/State/J etc) especially if different from how the project or activity (phase) was initially set up. For example – Must notify preparer if certain payments are ineligible for federal funds (Non-participating) even though project was set up as federally participating.",
  ];

  function checklistOf(inv, c) {
    var d = (inv && inv.checklist) || {};
    var agr = c.agreementNo || c.code || "";
    return {
      agreementNo: d.agreementNo != null ? d.agreementNo : agr,
      consultantName: d.consultantName != null ? d.consultantName : (c.contractor || ""),
      projectNo: d.projectNo != null ? d.projectNo : "",
      amount: d.amount != null ? d.amount : E.fmtMoney((inv && inv.amount) || 0),
      invoiceNo: d.invoiceNo != null ? d.invoiceNo : ((inv && inv.number) || ""),
      date: d.date != null ? d.date : E.fmtDate(E.todayISO()),
      certAgreement: d.certAgreement != null ? d.certAgreement : agr,
      items: Array.isArray(d.items) ? d.items.slice() : [],
    };
  }

  function payCheckField(label, field, value) {
    return (
      '<div class="pay-check-field"><span class="pay-check-lbl">' +
      esc(label) +
      '</span><input class="pay-check-uline" data-act="pay-check-field" data-field="' +
      esc(field) +
      '" value="' +
      esc(value || "") +
      '"></div>'
    );
  }

  function payCheckItem(i, text, on) {
    return (
      '<p class="pay-check-item"><span class="pay-check-init' +
      (on ? " on" : "") +
      '" data-act="pay-check" data-i="' +
      i +
      '" title="Mark this item">' +
      (on ? "X" : "") +
      '</span><span class="pay-check-edit" contenteditable="true" data-act="pay-check-item-text" data-i="' +
      i +
      '">' +
      esc(text) +
      "</span></p>"
    );
  }

  function renderInvoiceReview(c, t, q, inv) {
    var form = checklistOf(inv, c);
    var marks = formChecksOf(inv);
    var lh = E.ensureLetterhead(c);
    var items = PAY_CHECK_ITEMS.map(function (text, i) {
      var custom = form.items[i];
      return payCheckItem(i, custom != null && custom !== "" ? custom : text, !!marks[i]);
    }).join("");
    return (
      '<div class="paper-stack" id="invoiceReview">' +
      '<p class="muted no-print">Click any line on the form to edit it, then Print checklist.</p>' +
      '<article class="letter-page pay-checklist">' +
      '<h1 class="pay-check-title">Department of Transportation Consultant Agreement Payment Approval</h1>' +
      '<h2 class="pay-check-sub">Check List Form</h2>' +
      '<div class="pay-check-top">' +
      '<div class="pay-check-final">' +
      "<div>FINAL INVOICE</div>" +
      '<div class="pay-check-yn"><span class="pay-check-box" data-act="inv-final-yes">' +
      (inv.finalInvoice ? "X" : "") +
      "</span> YES &nbsp;&nbsp;<span class=\"pay-check-box\" data-act=\"inv-final-no\">" +
      (inv.finalInvoice ? "" : "X") +
      "</span> NO</div>" +
      "</div>" +
      '<div class="pay-check-fields">' +
      payCheckField("Agreement No:", "agreementNo", form.agreementNo) +
      payCheckField("Consultant Name:", "consultantName", form.consultantName) +
      payCheckField("Project No:", "projectNo", form.projectNo) +
      payCheckField("Invoice dollar amount", "amount", form.amount) +
      payCheckField("Invoice No:", "invoiceNo", form.invoiceNo) +
      "</div></div>" +
      items +
      '<p class="pay-check-cert">I certify that I have read and understand the terms and conditions set forth in agreement number <input class="pay-check-agr" data-act="pay-check-field" data-field="certAgreement" value="' +
      esc(form.certAgreement) +
      '">, and that all work itemized in the attached billing from the consultant is in conformance with said terms and conditions of the signed agreement, DelDOT policies/procedures, and established funding authorization dates and limits.</p>' +
      '<div class="pay-check-sign">' +
      '<div class="pay-check-sign-row"><span>Signed</span><span class="pay-check-sig">' +
      (lh.signatureDataUrl
        ? '<img class="pay-check-sig-img" alt="Project Manager signature" src="' +
          String(lh.signatureDataUrl).replace(/"/g, "") +
          '">'
        : "") +
      '</span><span>Date</span><input class="pay-check-date" data-act="pay-check-field" data-field="date" value="' +
      esc(form.date) +
      '"></div>' +
      '<div class="pay-check-pm">Project Manager</div>' +
      "</div>" +
      "</article>" +
      (inv.pdf ? '<div id="invoiceScan"></div>' : "") +
      "</div>"
    );
  }

  function flushChecklistEdits(q) {
    var inv = findInv(q);
    if (!inv) return;
    if (!inv.checklist) inv.checklist = {};
    Array.prototype.forEach.call(document.querySelectorAll("[data-act='pay-check-field']"), function (el) {
      inv.checklist[el.getAttribute("data-field")] = el.value;
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-act='pay-check-item-text']"), function (el) {
      if (!inv.checklist.items) inv.checklist.items = [];
      inv.checklist.items[Number(el.getAttribute("data-i"))] = el.innerText;
    });
    save();
  }

  function renderPayItems(c) {
    var canEditItems = isFinance();
    var lh = E.ensureLetterhead(c);
    var rows = (c.payItems || [])
      .map(function (it, i) {
        if (canEditItems) {
          return (
            "<tr><td><input data-act=\"item-field\" data-field=\"itemNo\" data-i=\"" +
            i +
            '" value="' +
            esc(it.itemNo || "") +
            '" style="width:70px;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:4px"></td><td><input data-act="item-field" data-field="code" data-i="' +
            i +
            '" value="' +
            esc(it.code) +
            '" style="width:90px;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:4px"></td><td><input data-act="item-field" data-field="category" data-i="' +
            i +
            '" value="' +
            esc(it.category || "") +
            '" style="width:110px;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:4px"></td><td><input data-act="item-field" data-field="description" data-i="' +
            i +
            '" value="' +
            esc(it.description || "") +
            '" style="width:100%;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:4px"></td><td><input data-act="item-field" data-field="unit" data-i="' +
            i +
            '" value="' +
            esc(it.unit || "") +
            '" style="width:70px;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:4px"></td><td><input data-act="price" data-i="' +
            i +
            '" value="' +
            (it.unitPrice || "") +
            '" style="width:110px;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:4px;font-family:var(--mono)"></td><td><button class="btn small danger" data-act="del-payitem" data-i="' +
            i +
            '">×</button></td></tr>'
          );
        }
        return (
          "<tr><td>" +
          esc(it.itemNo || it.code) +
          "</td><td>" +
          esc(it.category) +
          "</td><td>" +
          esc(it.description) +
          "</td><td>" +
          esc(it.unit) +
          '</td><td><input data-act="price" data-i="' +
          i +
          '" value="' +
          (it.unitPrice || "") +
          '" style="width:110px;background:var(--panel);border:1px solid var(--border);border-radius:6px;padding:4px;font-family:var(--mono)"></td></tr>'
        );
      })
      .join("");
    return (
      '<div class="card"><h2>Pay items · ' +
      esc(c.code) +
      "</h2>" +
      "<p class=\"muted\">Each agreement has its own catalog. Item No. is the Appendix number that prints on the contractor proposal (2, 5, 7…). PMs enter awarded unit prices. Finance can add or remove items.</p>" +
      '<div class="fields">' +
      field("contractor", "Contractor", c.contractor) +
      managerSelectHtml("metaManager", c, "") +
      field("cap", "Agreement cap", c.cap) +
      "</div>" +
      '<h3 style="margin-top:16px">NTP letterhead</h3>' +
      "<p class=\"muted\">Copied from the Secretary letters you mail. Finance fills the contractor block once per agreement; extra cc on a QP is set on that QP.</p>" +
      '<div class="fields">' +
      field("lhContact", "Contractor contact", lh.contractorContact) +
      field("lhCreds", "Credentials", lh.contractorCredentials) +
      field("lhSalute", "Salutation", lh.contractorSalutation) +
      field("lhPhone", "Contractor phone", lh.contractorPhone) +
      field("lhAddress", "Contractor address", lh.contractorAddress, "textarea") +
      field("lhBillingNo", "Billing contract no.", lh.billingContractNo) +
      field("lhBillingTitle", "Billing contract title", lh.billingContractTitle) +
      field("lhSigner", "Signer", lh.signerName) +
      field("lhSignerTitle", "Signer title", lh.signerTitle) +
      field("lhSignerPhone", "Signer phone", lh.signerPhone) +
      field("lhCc", "Default cc (one per line)", (lh.cc || []).join("\n"), "textarea") +
      "</div>" +
      '<div style="margin:10px 0;display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" data-act="save-contract-meta">Save agreement header</button>' +
      (canEditItems ? '<button class="btn" data-act="add-payitem">+ Pay item</button>' : "") +
      (isFinance() && (state.contracts || []).length > 1
        ? '<button class="btn danger" data-act="delete-contract" data-id="' +
          esc(c.id) +
          '">Delete this IDIQ</button>'
        : "") +
      "</div>" +
      '<table class="grid"><thead><tr><th>Item No.</th>' +
      (canEditItems ? "<th>Code</th>" : "") +
      "<th>Category</th><th>Description</th><th>Unit</th><th>Unit price</th>" +
      (canEditItems ? "<th></th>" : "") +
      "</tr></thead><tbody>" +
      (rows || '<tr><td colspan="7" class="muted">No pay items on this template. Finance can add them, or switch the agreement to a unit-price template.</td></tr>') +
      "</tbody></table></div>"
    );
  }

  function findTemplate(id) {
    var list = state.templates || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function renderFinance(c) {
    var locked = !isFinance();
    var editId = ui.editTemplateId || tpl(c).id;
    var editing = findTemplate(editId) || tpl(c);
    editing = T.ensureShape(editing);
    var templateOptions = (state.templates || [])
      .map(function (x) {
        return (
          '<option value="' +
          esc(x.id) +
          '"' +
          (x.id === editId ? " selected" : "") +
          ">" +
          esc(x.name) +
          (x.builtin ? " · IDIQ starter" : "") +
          "</option>"
        );
      })
      .join("");
    var bindOptions = (state.templates || [])
      .map(function (x) {
        return (
          '<option value="' +
          esc(x.id) +
          '"' +
          (x.id === c.templateId ? " selected" : "") +
          ">" +
          esc(x.name) +
          "</option>"
        );
      })
      .join("");
    var autoRows = T.AUTO_CHECK_META.map(function (m) {
      var on = editing.autoChecks[m.id] !== false;
      return (
        '<label class="chk"><input type="checkbox" data-act="tpl-auto" data-id="' +
        esc(m.id) +
        '"' +
        (on ? " checked" : "") +
        (locked ? " disabled" : "") +
        "> " +
        esc(m.label) +
        "</label>"
      );
    }).join("");
    var adminRows = (editing.adminChecks || [])
      .map(function (a, i) {
        return (
          '<div class="admin-row"><input data-act="tpl-admin-label" data-i="' +
          i +
          '" value="' +
          esc(a.label) +
          '"' +
          (locked ? " disabled" : "") +
          '><button class="btn small danger" data-act="tpl-admin-del" data-i="' +
          i +
          '"' +
          (locked ? " disabled" : "") +
          ">×</button></div>"
        );
      })
      .join("");
    var agreementRows = state.contracts
      .map(function (x) {
        var tt = tpl(x);
        return (
          "<tr><td><b>" +
          esc(x.code) +
          "</b></td><td>" +
          esc(x.contractor || "—") +
          "</td><td>" +
          esc(M.managerLabel(x, labUsers())) +
          "</td><td>" +
          E.fmtMoney(x.cap) +
          "</td><td>" +
          esc(tt.name) +
          "</td><td>" +
          (x.historical ? "imported" : "live") +
          "</td></tr>"
        );
      })
      .join("");
    var dis = locked ? " disabled" : "";
    return (
      '<main class="stage setup-stage">' +
      (locked
        ? '<div class="banner">You are in <b>PM</b> desk. Switch to <b>Finance</b> to add an IDIQ, pick unit price or lump sum, and set the checklist PMs must pass.</div>'
        : '<div class="banner info">IDIQ desk. Add an IDIQ (maximum $, term up to 5 years including extensions). Bind unit price or lump sum. PMs run Tasks and QPs inside those rules.</div>') +
      '<div class="card"><h2>IDIQ</h2>' +
      "<p class=\"muted\">PSPM IDIQ: one agreement, a pre-set maximum dollar amount, a term of at most five years including extensions, and work issued as needed under NTPs. This office funds that as Agreement → Task (PO) → QP (the NTP’d assignment; PSPM calls those task orders).</p>" +
      "<p class=\"muted\">Payment is cost per unit of work or lump sum — the template picks which. Close a QP to return leftover NTP to the Task. Close the Task to return leftover PO to the agreement. RFQ, RFP, and non-IDIQ contracts stay with Contract Administration.</p></div>" +
      '<div class="card"><h2>Office</h2><div class="fields">' +
      '<label class="f">Office name<input id="orgName" value="' +
      esc(state.orgName || "") +
      '"' +
      dis +
      "></label></div>" +
      '<div style="margin-top:10px"><button class="btn primary" data-act="save-org"' +
      dis +
      ">Save office name</button></div></div>" +
      '<div class="card"><h2>IDIQs in this office</h2>' +
      '<table class="grid"><thead><tr><th>Code</th><th>Contractor</th><th>Contract manager</th><th>Cap</th><th>Template</th><th></th></tr></thead><tbody>' +
      agreementRows +
      "</tbody></table></div>" +
      '<div class="card"><h2>New IDIQ</h2>' +
      "<p class=\"muted\">Maximum $ is the agreement cap. Term including extensions shall not exceed 5 years. The template sets unit price (pay items) or lump sum. Contract manager is required and must be a LabTrak person — ConTrak links Their contracts for that person. The PM then runs " +
      esc(nouns(c)) +
      " against it.</p>" +
      '<div class="fields">' +
      '<label class="f">Agreement code<input id="newCode" placeholder="2220F"' +
      dis +
      "></label>" +
      '<label class="f">Title<input id="newTitle" placeholder="Subsurface Investigation Services"' +
      dis +
      "></label>" +
      '<label class="f">Contractor<input id="newContractor"' +
      dis +
      "></label>" +
      managerSelectHtml("newManager", "", dis) +
      '<label class="f">IDIQ maximum $<input id="newCap" placeholder="3000000"' +
      dis +
      "></label>" +
      '<label class="f">RFP / solicitation<input id="newRfp"' +
      dis +
      "></label>" +
      '<label class="f">Term<input id="newTerm" placeholder="Three-year term with two 1-year extensions"' +
      dis +
      "></label>" +
      '<label class="f">Funding' +
      selectField(
        "newFunding",
        ["Federal; CFDA 20.205", "State", "Federal and State"],
        "Federal; CFDA 20.205",
        dis
      ) +
      "</label>" +
      '<label class="f">Template<select id="newTemplate"' +
      dis +
      ">" +
      bindOptions +
      "</select></label></div>" +
      '<div style="margin-top:12px"><button class="btn primary" data-act="create-agreement"' +
      dis +
      ">Create IDIQ</button></div></div>" +
      '<div class="card"><h2>This IDIQ · ' +
      esc(c.code) +
      "</h2>" +
      "<p class=\"muted\">Unit-price IDIQ uses the pay-item catalog. Lump-sum IDIQ invoices against the NTP amount only.</p>" +
      '<div class="fields"><label class="f">Bound template<select id="bindTemplate"' +
      dis +
      ">" +
      bindOptions +
      "</select></label></div>" +
      '<div style="margin-top:10px"><button class="btn primary" data-act="bind-template"' +
      dis +
      ">Apply template to " +
      esc(c.code) +
      "</button></div></div>" +
      '<div class="card"><h2>Template editor</h2>' +
      "<p class=\"muted\">Starters are unit-price IDIQ and lump-sum IDIQ. Duplicate one if this agreement needs different checklist items. Reset puts the original starter back.</p>" +
      '<div class="row-between"><label class="f" style="flex:1">Editing<select id="pickTemplate" data-act="pick-template">' +
      templateOptions +
      "</select></label><div style=\"display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end\">" +
      '<button class="btn" data-act="dup-template"' +
      dis +
      ">Duplicate</button>" +
      '<button class="btn" data-act="new-template"' +
      dis +
      ">New blank</button>" +
      (editing.builtin
        ? '<button class="btn" data-act="reset-template"' + dis + ">Reset to IDIQ starter</button>"
        : '<button class="btn danger" data-act="del-template"' + dis + ">Delete template</button>") +
      "</div></div>" +
      '<div class="fields" style="margin-top:12px">' +
      '<label class="f">Name<input id="tplName" value="' +
      esc(editing.name) +
      '"' +
      dis +
      "></label>" +
      '<label class="f">Assignment noun<input id="tplNoun" value="' +
      esc(editing.assignmentNoun) +
      '" placeholder="QP / Task Order / Work Order"' +
      dis +
      "></label>" +
      '<label class="f">Plural<input id="tplNouns" value="' +
      esc(editing.assignmentNounPlural) +
      '"' +
      dis +
      "></label>" +
      '<label class="f">Task noun<input id="tplTask" value="' +
      esc(editing.taskNoun) +
      '"' +
      dis +
      "></label>" +
      '<label class="f">Task plural<input id="tplTasks" value="' +
      esc(editing.taskNounPlural) +
      '"' +
      dis +
      "></label>" +
      '<label class="f">Seed pay-item catalog<select id="tplSeed"' +
      dis +
      ">" +
      '<option value="subsurface"' +
      (editing.seedCatalog === "subsurface" ? " selected" : "") +
      ">Subsurface IDIQ (M&amp;R)</option>" +
      '<option value="none"' +
      (editing.seedCatalog === "none" ? " selected" : "") +
      ">None — Finance adds items</option></select></label></div>" +
      '<label class="f" style="margin-top:10px">What this template is for<textarea id="tplDesc"' +
      dis +
      ">" +
      esc(editing.description || "") +
      "</textarea></label>" +
      '<label class="f" style="margin-top:10px">Ledger banner (optional)<input id="tplBanner" value="' +
      esc(editing.ledgerBanner || "") +
      '" placeholder="Shown at the top of the ledger"' +
      dis +
      "></label>" +
      "<h3 style=\"margin-top:16px\">Workflow the PM sees</h3>" +
      '<div class="chk-grid">' +
      '<label class="chk"><input type="checkbox" data-act="tpl-wf" data-id="proposal"' +
      (editing.workflow.proposal ? " checked" : "") +
      dis +
      "> Budget proposal review</label>" +
      '<label class="chk"><input type="checkbox" data-act="tpl-wf" data-id="ntp"' +
      (editing.workflow.ntp ? " checked" : "") +
      dis +
      "> Notice to proceed</label>" +
      '<label class="chk"><input type="checkbox" data-act="tpl-wf" data-id="payItems"' +
      (editing.workflow.payItems ? " checked" : "") +
      dis +
      "> Unit-price pay items</label>" +
      '<label class="chk"><input type="checkbox" data-act="tpl-wf" data-id="invoices"' +
      (editing.workflow.invoices ? " checked" : "") +
      dis +
      "> Invoice checklist</label>" +
      '<label class="chk"><input type="checkbox" data-act="tpl-wf" data-id="pspNtpGate"' +
      (editing.workflow.pspNtpGate !== false ? " checked" : "") +
      dis +
      "> PSPM §14 NTP process gate</label></div>" +
      "<h3 style=\"margin-top:16px\">Money checks (automatic)</h3>" +
      "<p class=\"muted\">Turn off a check if this office does not use it. Required fails still block posting.</p>" +
      '<div class="chk-grid">' +
      autoRows +
      "</div>" +
      "<h3 style=\"margin-top:16px\">Admin checklist (PM confirms)</h3>" +
      "<p class=\"muted\">These are the boxes Finance wants ticked before an invoice posts — logs received, MOT, backup, whatever this agreement needs.</p>" +
      '<div class="admin-list">' +
      (adminRows || '<div class="muted">No admin items.</div>') +
      "</div>" +
      '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn" data-act="tpl-admin-add"' +
      dis +
      ">+ Checklist item</button>" +
      '<button class="btn primary" data-act="save-template"' +
      dis +
      ">Save template</button></div></div>" +
      "</main>"
    );
  }

  function renderSettings(c) {
    var folderCard;
    if (!backupSupported) {
      folderCard =
        '<div class="card"><h2>Auto-save JSON to a folder</h2>' +
        "<p>Automatic folder save needs Chrome or Edge on this computer (the live GitHub Pages site). This browser cannot write to a folder — use Export JSON instead.</p></div>";
    } else {
      var status;
      if (backupDirHandle) {
        status =
          "<p>Writing <b>" +
          esc(BACKUP_FILE) +
          "</b> to folder <b>" +
          esc(backupDirName || "selected folder") +
          "</b> after you change the ledger. Opening ConTrak does not overwrite that file.</p>" +
          (backupLastOk
            ? '<p class="muted">Last wrote ' + esc(fmtBackupWhen()) + ".</p>"
            : "") +
          (backupLastErr && backupNeedsClick
            ? '<p class="muted">Chrome may ask once per session — click Write now, then choose Allow.</p>'
            : "") +
          (backupLastErr && !backupNeedsClick
            ? "<p>" + esc(backupLastErr) + "</p>"
            : "") +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0">' +
          '<button class="btn primary" data-act="backup-choose">Change folder…</button>' +
          '<button class="btn" data-act="backup-resume">Write now</button>' +
          '<button class="btn danger" data-act="backup-stop">Stop auto-save</button>' +
          "</div>";
      } else {
        status =
          "<p>Pick a folder once (OneDrive, a shared drive, a USB stick, a project folder). ConTrak overwrites <b>" +
          esc(BACKUP_FILE) +
          "</b> there after you change the ledger — not when you open the app. Use <b>Export JSON</b> / <b>Import JSON</b> to move a copy by hand. When Chrome asks, choose <b>Allow on every visit</b> so edits can write.</p>" +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0">' +
          '<button class="btn primary" data-act="backup-choose">Choose folder…</button>' +
          "</div>";
      }
      folderCard = '<div class="card"><h2>Auto-save JSON to a folder</h2>' + status + "</div>";
    }
    return (
      folderCard +
      '<div class="card"><h2>Backup / import</h2>' +
      "<p>This book is saved to LabTrak for the person signed in. Open ConTrak on another signed-in phone or computer and the same tasks load there. Export JSON is a backup copy. You can also import a task sheet in the same layout as <b>NEW CGC 2024.xlsx</b> / <b>HCEA Task 3.xlsx</b> (assignment #, Contract, Project, NTP Amount, invoice date/amount columns).</p>" +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0">' +
      '<button class="btn primary" data-act="export-json">Export JSON</button>' +
      '<label class="btn">Import JSON<input type="file" id="importJson" accept="application/json" hidden></label>' +
      '<label class="btn">Import Excel task sheet<input type="file" id="importXlsx" accept=".xlsx,.xls" hidden></label>' +
      '<button class="btn danger" data-act="reset">Reset to starter data</button>' +
      "</div>" +
      "<p class=\"muted\">Reset restores empty 2216F / 2217F plus the imported 2019F CGC and 2018F HCEA ledgers, and the DelDOT starter templates.</p></div>"
    );
  }

  function saveTaskNumber() {
    var input = document.getElementById("taskNumber");
    var t = task();
    var c = contract();
    if (!input || !t || !c) return;
    var next = String(input.value || "").trim();
    if (!next) {
      input.value = t.number;
      toast("Enter a " + taskNoun(c).toLowerCase() + " number");
      return;
    }
    if (next === String(t.number)) return;
    var clash = (c.tasks || []).some(function (x) {
      return x.id !== t.id && String(x.number) === next;
    });
    if (clash) {
      input.value = t.number;
      toast(taskNoun(c) + " " + next + " is already on " + c.code);
      return;
    }
    t.number = next;
    save();
    toast(taskNoun(c) + " number is now " + next);
    render();
  }

  function saveTemplateFields() {
    var et = findTemplate(ui.editTemplateId);
    if (!et) return;
    var name = val("tplName");
    if (name) et.name = name;
    if (document.getElementById("tplNoun")) et.assignmentNoun = val("tplNoun") || et.assignmentNoun;
    if (document.getElementById("tplNouns")) et.assignmentNounPlural = val("tplNouns") || et.assignmentNounPlural;
    if (document.getElementById("tplTask")) et.taskNoun = val("tplTask") || et.taskNoun;
    if (document.getElementById("tplTasks")) et.taskNounPlural = val("tplTasks") || et.taskNounPlural;
    if (document.getElementById("tplDesc")) et.description = val("tplDesc");
    if (document.getElementById("tplBanner")) et.ledgerBanner = val("tplBanner");
    if (document.getElementById("tplSeed")) et.seedCatalog = val("tplSeed") || et.seedCatalog;
    T.ensureShape(et);
    save();
  }

  function bind() {
    document.getElementById("app").onclick = onClick;
    document.getElementById("app").onchange = onChange;
    document.getElementById("app").onkeydown = onKey;
    var taskNo = document.getElementById("taskNumber");
    if (taskNo) {
      taskNo.onchange = function () {
        saveTaskNumber();
      };
    }
    var po = document.getElementById("poAmount");
    if (po) {
      po.onchange = function () {
        var t = task();
        var c = contract();
        t.poAmount = E.money(po.value);
        var room = E.contractAvailable(c, t.id);
        if (t.poAmount - room > 0.009) {
          toast(
            "This " +
              taskNoun(c).toLowerCase() +
              " PO is " +
              E.fmtMoney(t.poAmount - room) +
              " over remaining agreement funds"
          );
        }
        save();
        render();
      };
    }
    var f = document.getElementById("filter");
    if (f) {
      f.oninput = function () {
        ui.filter = f.value;
      };
      f.onchange = function () {
        ui.filter = f.value;
        render();
      };
    }
    var bn = document.getElementById("bulkCloseoutNotes");
    if (bn && !bn.disabled) {
      bn.oninput = function () {
        ui.bulkNotes = bn.value;
      };
    }
    ["ntp", "closeout", "bulk"].forEach(function (scope) {
      var inp = document.getElementById("ccAdd-" + scope);
      if (!inp) return;
      inp.onkeydown = function (ev) {
        if (ev.key === "Enter") {
          ev.preventDefault();
          var btn = document.querySelector('[data-act="cc-add"][data-scope="' + scope + '"]');
          if (btn) btn.click();
        }
      };
    });
    var signIn = document.getElementById("pmSign");
    if (signIn) {
      signIn.onchange = function () {
        if (signIn.files && signIn.files[0]) ingestSignatureFile(signIn.files[0]);
      };
    }
    var ij = document.getElementById("importJson");
    if (ij) ij.onchange = importJsonFile;
    var ix = document.getElementById("importXlsx");
    if (ix) ix.onchange = importXlsxFile;
  }

  function afterRender() {
    wirePdfDrop();
    wireAnalyzerDrop();
    var host = document.getElementById("ntpProposalScan");
    var q = qp();
    if (host && q && window.ConTrakPdf) {
      window.ConTrakPdf.paintQp(q.id, host).catch(function (err) {
        toast("Could not show the proposal PDF: " + err.message);
      });
    }
    var invHost = document.getElementById("invoiceScan");
    var inv =
      q &&
      (q.invoices || []).find(function (i) {
        return i.id === ui.invoiceId;
      });
    if (invHost && inv && window.ConTrakPdf) {
      window.ConTrakPdf.paintQp("inv-" + inv.id, invHost).catch(function (err) {
        toast("Could not show the invoice PDF: " + err.message);
      });
    }
    var review = document.getElementById("invoiceReview");
    if (review) {
      review.oninput = function (ev) {
        var el = ev.target.closest("[data-act='pay-check-field'], [data-act='pay-check-item-text']");
        if (!el) return;
        flushChecklistEdits(qp());
      };
    }
  }

  function wirePdfDrop() {
    var input = document.getElementById("propPdf") || document.getElementById("invPdf");
    if (input) {
      input.onchange = function () {
        if (input.files && input.files[0]) ingestPdfFile(input.files[0]);
      };
    }
    var invInput = document.getElementById("invPdf");
    if (invInput && invInput !== input) {
      invInput.onchange = function () {
        if (invInput.files && invInput.files[0]) ingestPdfFile(invInput.files[0]);
      };
    }
    var zone =
      document.getElementById("invDropZone") ||
      document.getElementById("pdfDropZone") ||
      document.getElementById("invDrop") ||
      document.getElementById("pdfDrop");
    if (!zone) return;
    zone.ondragover = function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      zone.classList.add("drag");
    };
    zone.ondragleave = function () {
      zone.classList.remove("drag");
    };
    zone.ondrop = function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      zone.classList.remove("drag");
      var f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (f) ingestPdfFile(f);
    };
  }

  function ingestSignatureFile(file) {
    if (!file) return;
    if (!/^image\//i.test(file.type || "") && !/\.(png|jpe?g|gif|webp)$/i.test(file.name || "")) {
      toast("Use a PNG or JPG of the signature");
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var c = contract();
      var lh = E.ensureLetterhead(c);
      lh.signatureDataUrl = reader.result;
      lh.signatureName = file.name || "signature";
      c.letterhead = lh;
      save();
      toast("Signature on the Project Manager line");
      render();
    };
    reader.readAsDataURL(file);
  }

  function ingestPdfFile(file) {
    if (!file) return;
    if (!/pdf/i.test(file.type || "") && !/\.pdf$/i.test(file.name || "")) {
      toast("Drop a PDF proposal");
      return;
    }
    if (!window.ConTrakPdf || !window.pdfjsLib) {
      toast("PDF library did not load — check your network and refresh");
      return;
    }
    toast("Reading " + file.name + "…");
    file
      .arrayBuffer()
      .then(function (buf) {
        return window.ConTrakPdf.extractText(buf.slice(0)).then(function (extracted) {
          return { buf: buf, extracted: extracted };
        });
      })
      .then(function (pack) {
        if (!pack.buf || !pack.buf.byteLength) {
          throw new Error("PDF data was empty after reading");
        }
        var parsed = E.parseConsultantProposal(pack.extracted.text);
        if (!parsed.invoiceNumber && /invoice/i.test(file.name || "")) {
          var named = file.name.match(/(\d{3,})/);
          if (named) {
            parsed.invoiceNumber = named[1];
            parsed.kind = "invoice";
          }
        }
        var c = contract();
        var agrMismatch =
          parsed.agreementCode &&
          String(parsed.agreementCode).toLowerCase() !== String(c.code).toLowerCase()
            ? "PDF says " + parsed.agreementCode + " — saved on " + c.code
            : "";
        if (E.isConsultantInvoice(parsed)) {
          var found = E.findQpForAssignment(c, parsed);
          if (!found && ui.qpId && qp() && !parsed.qpNumber) {
            found = { task: task(), qp: qp() };
          }
          if (!found) {
            toast(
              "No " +
                noun(c) +
                " " +
                (parsed.qpNumber || "") +
                " on " +
                c.code +
                (parsed.taskNumber ? " Task " + parsed.taskNumber : "") +
                " — add it on the ledger first"
            );
            return;
          }
          var inv = E.applyConsultantInvoice(c, found.qp, parsed);
          var rec = E.reconcileInvoiceToNtp(found.qp, inv);
          ui.contractId = c.id;
          ui.taskId = found.task.id;
          ui.qpId = found.qp.id;
          ui.invoiceId = inv.id;
          ui.qpTab = "invoice";
          ui.view = "ledger";
          save();
          render();
          var blobInv = new Blob([pack.buf], { type: "application/pdf" });
          if (!blobInv.size) throw new Error("Could not keep the original invoice PDF");
          return window.ConTrakPdf.savePdf("inv-" + inv.id, blobInv, { name: file.name }).then(function () {
            inv.pdf = {
              name: file.name,
              size: file.size,
              pageCount: pack.extracted.pageCount,
            };
            save();
            var msg =
              "Invoice " +
              (inv.number || "") +
              " on " +
              noun(c) +
              " " +
              found.qp.qpNumber +
              " · " +
              E.fmtMoney(inv.amount);
            if (rec.overDollars) msg += " — OVER NTP";
            else if (rec.hasBlocker) msg += " — line items do not match the NTP";
            else msg += " · remaining " + E.fmtMoney(rec.remainingAfter);
            if (agrMismatch) msg += " · " + agrMismatch;
            toast(msg);
            render();
          });
        }
        var target;
        if (ui.qpId && qp() && !parsed.qpNumber) {
          E.applyConsultantProposal(c, qp(), parsed);
          target = { task: task(), qp: qp(), created: false };
        } else {
          target = E.findOrCreateQpForProposal(c, parsed);
        }
        ui.contractId = c.id;
        ui.taskId = target.task.id;
        ui.qpId = target.qp.id;
        ui.qpTab = "ntp";
        ui.view = "ledger";
        save();
        render();
        var blob = new Blob([pack.buf], { type: "application/pdf" });
        if (!blob.size) throw new Error("Could not keep the original PDF");
        return window.ConTrakPdf.savePdf(target.qp.id, blob, { name: file.name }).then(function () {
          target.qp.proposalPdf = {
            name: file.name,
            size: file.size,
            pageCount: pack.extracted.pageCount,
          };
          save();
          var amt = parsed.total || E.proposalTotal(target.qp.proposal);
          var msg =
            "Saved " +
            noun(c) +
            " " +
            target.qp.qpNumber +
            " on " +
            c.code +
            (amt ? " · " + E.fmtMoney(amt) : "") +
            (parsed.lines.length
              ? " · " + parsed.lines.length + " pay items"
              : " · pay items not read; PDF still attaches to the NTP");
          if (agrMismatch) msg += " · " + agrMismatch;
          toast(msg);
          render();
        });
      })
      .catch(function (err) {
        toast("Could not read PDF: " + (err && err.message ? err.message : err));
      });
  }

  function wireAnalyzerDrop() {
    function bindZone(zoneId, inputId, teach) {
      var input = document.getElementById(inputId);
      if (input) {
        input.onchange = function () {
          if (input.files && input.files.length) ingestAnalyzerFiles(input.files, teach);
          input.value = "";
        };
      }
      var zone = document.getElementById(zoneId);
      if (!zone) return;
      zone.ondragover = function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        zone.classList.add("drag");
      };
      zone.ondragleave = function () {
        zone.classList.remove("drag");
      };
      zone.ondrop = function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        zone.classList.remove("drag");
        var files = ev.dataTransfer && ev.dataTransfer.files;
        if (files && files.length) ingestAnalyzerFiles(files, teach);
      };
    }
    bindZone("azDropZone", "azFile", false);
    bindZone("azTeachZone", "azTeachFile", true);
    var sel = document.getElementById("azContractor");
    if (sel) {
      sel.onchange = function () {
        ui.azContractorId = sel.value;
        if (ui.azPendingProposal && sel.value) {
          applyAnalyzerProposal(ui.azPendingProposal.text, ui.azPendingProposal.fileName);
        }
      };
    }
  }

  function readDroppedText(file) {
    if (/pdf/i.test(file.type || "") || /\.pdf$/i.test(file.name || "")) {
      if (!window.ConTrakPdf || !window.pdfjsLib) {
        return Promise.reject(new Error("PDF library did not load — check your network and refresh"));
      }
      return file.arrayBuffer().then(function (buf) {
        return window.ConTrakPdf.extractText(buf).then(function (extracted) {
          return extracted && extracted.text ? extracted.text : "";
        });
      });
    }
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () {
        resolve(String(r.result || ""));
      };
      r.onerror = function () {
        reject(r.error || new Error("Could not read file"));
      };
      r.readAsText(file);
    });
  }

  function classifyAnalyzerText(text) {
    var asProp = A.looksLikeProposal(text);
    var asReq = A.looksLikeRequest(text);
    if (asProp && !asReq) return "proposal";
    if (asReq && !asProp) return "request";
    if (asProp) return "proposal";
    return "request";
  }

  function findAnalyzerContract(parsed) {
    var picked = ui.azContractorId || "";
    var agrCode = String((parsed && parsed.agreementCode) || "").toUpperCase();
    var list = state.contracts || [];
    var agr = null;
    if (picked) {
      agr = list.find(function (c) {
        return c.id === picked || String(c.code).toUpperCase() === String(picked).toUpperCase();
      });
    }
    if (!agr && agrCode) {
      agr = list.find(function (c) {
        return String(c.code).toUpperCase() === agrCode || String(c.id).toUpperCase() === agrCode;
      });
    }
    return agr || null;
  }

  function saveTaughtPacket(scope, parsed, agr) {
    var ex = A.exampleFromPair(scope, parsed, agr);
    state.analyzer = state.analyzer || { examples: [] };
    state.analyzer.examples = state.analyzer.examples || [];
    state.analyzer.examples.push(ex);
    save();
    return ex;
  }

  function applyAnalyzerProposal(text, fileName) {
    var parsed = E.parseConsultantProposal(text);
    if (!(parsed.lines || []).length) {
      toast("No proposal item lines in " + (fileName || "that file"));
      return null;
    }
    var agr = findAnalyzerContract(parsed);
    if (!agr) {
      ui.azPendingProposal = { text: text, fileName: fileName || "proposal" };
      toast("Pick the contractor for " + (fileName || "this proposal") + ", then it will save");
      render();
      return null;
    }
    var scope = ui.azScope;
    if (!scope || !(scope.boringCount || scope.soilLf)) {
      scope = A.scopeFromProposal(parsed.lines);
      if (parsed.projectName) scope.projectName = parsed.projectName;
    }
    var ex = saveTaughtPacket(scope, parsed, agr);
    ui.azPendingProposal = null;
    runAnalyzer(scope);
    toast("Saved packet · " + (ex.contractorName || agr.code) + " · " + E.fmtMoney(ex.total));
    return ex;
  }

  function applyAnalyzerRequest(text, fileName) {
    ui.azRequestName = fileName || "request";
    ui.azRequestText = text;
    var parsedReq = A.parseBoringRequest(text);
    runAnalyzer(parsedReq);
    var n = parsedReq.boringCount;
    toast(
      "Read " +
        (fileName || "request") +
        (n ? " · " + n + " boring" + (n === 1 ? "" : "s") : "") +
        (parsedReq.soilLf ? " · " + parsedReq.soilLf + " LF" : "")
    );
    return parsedReq;
  }

  function ingestAnalyzerFiles(fileList, forceTeach) {
    var files = [].slice.call(fileList || []).filter(Boolean);
    if (!files.length) return;
    toast("Reading " + files.length + " file" + (files.length === 1 ? "" : "s") + "…");
    Promise.all(
      files.map(function (file) {
        return readDroppedText(file).then(function (text) {
          if (!String(text || "").trim()) throw new Error(file.name + " had no text");
          return { file: file, text: text, kind: classifyAnalyzerText(text) };
        });
      })
    )
      .then(function (rows) {
        var reqs = [];
        var props = [];
        rows.forEach(function (row) {
          if (forceTeach && row.kind !== "request") props.push(row);
          else if (row.kind === "proposal") props.push(row);
          else reqs.push(row);
        });
        if (forceTeach && !props.length && reqs.length && rows.length === 1 && rows[0].kind === "request") {
          reqs = rows;
        }
        var scope = null;
        if (reqs.length) {
          scope = applyAnalyzerRequest(reqs[0].text, reqs[0].file.name);
        }
        var saved = [];
        props.forEach(function (row) {
          var parsed = E.parseConsultantProposal(row.text);
          if (!(parsed.lines || []).length) return;
          var agr = findAnalyzerContract(parsed);
          if (!agr) {
            ui.azPendingProposal = { text: row.text, fileName: row.file.name };
            return;
          }
          var used = scope || ui.azScope;
          if (!used || !(used.boringCount || used.soilLf)) {
            used = A.scopeFromProposal(parsed.lines);
            if (parsed.projectName) used.projectName = parsed.projectName;
          }
          saved.push(saveTaughtPacket(used, parsed, agr));
        });
        if (saved.length) {
          ui.azPendingProposal = null;
          runAnalyzer(scope || ui.azScope || saved[0].scope);
          toast(
            "Saved " +
              saved.length +
              " packet" +
              (saved.length === 1 ? "" : "s") +
              " · " +
              saved
                .map(function (ex) {
                  return (ex.contractorName || ex.agreementCode) + " " + E.fmtMoney(ex.total);
                })
                .join(" · ")
          );
        } else if (ui.azPendingProposal) {
          render();
          toast("Pick the contractor for " + ui.azPendingProposal.fileName + ", then it will save");
        } else if (!reqs.length) {
          toast("Could not tell a request from a proposal in those files");
        }
      })
      .catch(function (err) {
        toast("Could not read packet: " + (err && err.message ? err.message : err));
      });
  }

  function ingestAnalyzerFile(file, teach) {
    if (!file) return;
    ingestAnalyzerFiles([file], teach);
  }

  function onKey(ev) {
    if (ev.key === "Enter" && ev.target && ev.target.id === "filter") {
      ev.preventDefault();
      render();
    }
    if (ev.key === "Enter" && ev.target && ev.target.id === "azNeedThrough") {
      ev.preventDefault();
      runNeedThrough();
    }
  }

  function onClick(ev) {
    var el = ev.target.closest("[data-act]");
    if (!el) return;
    var act = el.getAttribute("data-act");
    if (act === "contrak-access") {
      if (!canAssign()) return;
      ui.view = "access";
      render();
      return;
    }
    if (act === "save-contrak-access") {
      saveAccessFromForm();
      return;
    }
    if (act === "pick-home") {
      showPicker();
      return;
    }
    if (act === "pick-agreement") {
      openAgreement(el.getAttribute("data-id"));
      return;
    }
    if (who.foreign && !READ_ACTS[act]) {
      toast("Read only. This is " + personName(who.viewId) + "'s ConTrak.");
      return;
    }
    var c = contract();
    var t = task();
    var q = qp();

    if (act === "set-card-manager") {
      if (!isFinance()) return;
      var mgrAgrId = el.getAttribute("data-id");
      var mgrAgr = ((state && state.contracts) || []).filter(function (x) {
        return String(x.id) === String(mgrAgrId);
      })[0];
      if (!mgrAgr) return;
      var attachedCard = applyManagerToContract(mgrAgr, val("mgr-" + mgrAgrId));
      if (!attachedCard.ok) {
        toast(attachedCard.error);
        return;
      }
      save();
      linkManagerInLabTrak(mgrAgr.managerId).then(function (ok) {
        toast(
          ok
            ? "Linked " + mgrAgr.pm + " in LabTrak as contract manager"
            : "Saved " + mgrAgr.pm + " on this agreement. Run ConTrak SQL if LabTrak access did not update."
        );
        render();
      });
      return;
    }
    if (act === "switch-contract") {
      openAgreement(el.getAttribute("data-id"));
      return;
    }
    if (act === "delete-contract") {
      ev.stopPropagation();
      deleteAgreement(el.getAttribute("data-id"));
      return;
    }
    if (act === "delete-task") {
      ev.stopPropagation();
      var delTaskId = el.getAttribute("data-id") || (t && t.id);
      var delTask = (c.tasks || []).find(function (x) {
        return String(x.id) === String(delTaskId);
      });
      if (!delTask) return;
      var qpCount = (delTask.qps || []).length;
      var msg =
        "Delete " +
        taskNoun(c) +
        " " +
        delTask.number +
        " from " +
        c.code +
        "?";
      if (qpCount) {
        msg +=
          " This removes " +
          qpCount +
          " " +
          (qpCount === 1 ? noun(c) : nouns(c)) +
          " and their invoices.";
      }
      msg += " This removes it on every signed-in device and cannot be undone.";
      if (!confirm(msg)) return;
      E.noteSyncRemoved(state, "task", delTask.id);
      (delTask.qps || []).forEach(function (qpRow) {
        E.noteSyncRemoved(state, "qp", qpRow.id);
      });
      c.tasks = (c.tasks || []).filter(function (x) {
        return x.id !== delTask.id;
      });
      if (String(ui.taskId) === String(delTask.id)) {
        ui.taskId = (c.tasks[0] && c.tasks[0].id) || null;
        ui.qpId = null;
        clearBulkUi();
      }
      save();
      toast("Deleted " + taskNoun(c) + " " + delTask.number);
      render();
      return;
    }
    if (act === "switch-task") {
      ui.taskId = el.getAttribute("data-id");
      ui.qpId = null;
      ui.view = "ledger";
      clearBulkUi();
      render();
      return;
    }
    if (act === "view") {
      var nextView = el.getAttribute("data-view");
      if (nextView === "pick") {
        showPicker();
        return;
      }
      if (!sessionPicked && (nextView === "ledger" || nextView === "payitems")) {
        showPicker();
        toast("Pick a professional services agreement first");
        return;
      }
      sessionPicked = true;
      ui.view = nextView;
      ui.qpId = null;
      if (ui.view === "finance" && c) ui.editTemplateId = tpl(c).id;
      render();
      return;
    }
    if (act === "az-run") {
      runAnalyzer(readAnalyzerScope());
      toast("Estimate updated from the program fields");
      return;
    }
    if (act === "az-need") {
      runNeedThrough();
      if (ui.azNeedResult && ui.azNeedResult.enough) {
        toast("Need through " + E.fmtDate(ui.azNeedResult.through) + ": " + E.fmtMoney(ui.azNeedResult.need));
      } else {
        toast((ui.azNeedResult && ui.azNeedResult.warnings && ui.azNeedResult.warnings[0]) || "Could not estimate need");
      }
      return;
    }
    if (act === "az-print") {
      if (!ui.azResult || !(ui.azResult.estimates || []).length) {
        toast("Estimate contractors first");
        return;
      }
      var prevTitle = document.title;
      var proj = (ui.azScope && ui.azScope.projectName) || "";
      document.title = "Contractor Analysis" + (proj ? " — " + proj : "");
      window.print();
      document.title = prevTitle;
      return;
    }
    if (act === "az-paste") {
      var pasted = val("azPaste");
      ui.azRequestText = pasted;
      ui.azRequestName = ui.azRequestName || "pasted request";
      var parsedReq = A.parseBoringRequest(pasted);
      runAnalyzer(parsedReq);
      toast(parsedReq.boringCount ? "Read " + parsedReq.boringCount + " boring" + (parsedReq.boringCount === 1 ? "" : "s") : "Could not find a boring count — fill the program");
      return;
    }
    if (act === "az-clear") {
      ui.azRequestName = "";
      ui.azRequestText = "";
      ui.azScope = null;
      ui.azResult = null;
      ui.azPendingProposal = null;
      render();
      return;
    }
    if (act === "az-del-ex") {
      var xid = el.getAttribute("data-id");
      E.noteSyncRemoved(state, "example", xid);
      state.analyzer.examples = (state.analyzer.examples || []).filter(function (ex) {
        return ex.id !== xid;
      });
      save();
      if (ui.azScope) runAnalyzer(ui.azScope);
      else render();
      toast("Removed taught packet");
      return;
    }
    if (act === "set-role") {
      state.role = el.getAttribute("data-role") === "finance" ? "finance" : "pm";
      save();
      toast(state.role === "finance" ? "Finance desk — set up the IDIQ" : "PM desk — work inside the IDIQ");
      render();
      return;
    }
    if (act === "save-org") {
      if (!isFinance()) return;
      state.orgName = val("orgName");
      save();
      toast("Office name saved");
      render();
      return;
    }
    if (act === "create-agreement") {
      if (!isFinance()) return;
      var code = String(val("newCode") || "").trim();
      if (!code) {
        toast("Agreement code is required");
        return;
      }
      if (
        state.contracts.some(function (x) {
          return String(x.code).toLowerCase() === code.toLowerCase() || x.id === code;
        })
      ) {
        toast("An agreement with that code already exists");
        return;
      }
      var agr = makeAgreement({
        code: code,
        title: val("newTitle"),
        contractor: val("newContractor"),
        cap: val("newCap"),
        rfp: val("newRfp"),
        agreementType: "IDIQ",
        term: val("newTerm"),
        funding: val("newFunding"),
        templateId: val("newTemplate") || T.UNIT_PRICE_ID,
      });
      var attachedNew = applyManagerToContract(agr, val("newManager"));
      if (!attachedNew.ok) {
        toast(attachedNew.error);
        return;
      }
      state.contracts.push(agr);
      sessionPicked = true;
      ui.contractId = agr.id;
      ui.taskId = agr.tasks[0].id;
      ui.qpId = null;
      ui.view = "ledger";
      save();
      linkManagerInLabTrak(agr.managerId).then(function (ok) {
        toast(
          ok
            ? "Created " + agr.code + " · " + agr.pm + " linked in LabTrak"
            : "Created " + agr.code + ". Run ConTrak SQL if LabTrak access did not update."
        );
        render();
      });
      return;
    }
    if (act === "bind-template") {
      if (!isFinance()) return;
      c.templateId = val("bindTemplate") || T.UNIT_PRICE_ID;
      var bound = tpl(c);
      if (bound.workflow.payItems && !(c.payItems && c.payItems.length) && bound.seedCatalog === "subsurface") {
        c.payItems = window.PsaCatalog.cloneCatalog();
      }
      c.agreementType = "IDIQ";
      c.paymentMethod = E.paymentMethodFromPayItems(bound.workflow.payItems);
      save();
      toast(c.code + " now uses " + bound.name);
      render();
      return;
    }
    if (act === "dup-template") {
      if (!isFinance()) return;
      saveTemplateFields();
      var src = findTemplate(ui.editTemplateId) || tpl(c);
      var copy = T.duplicate(src);
      state.templates.push(copy);
      ui.editTemplateId = copy.id;
      save();
      toast("Duplicated template — rename it if this IDIQ needs different checks");
      render();
      return;
    }
    if (act === "new-template") {
      if (!isFinance()) return;
      var blank = T.emptyCustom("Custom IDIQ template");
      state.templates.push(blank);
      ui.editTemplateId = blank.id;
      save();
      render();
      return;
    }
    if (act === "reset-template") {
      if (!isFinance()) return;
      var cur = findTemplate(ui.editTemplateId);
      if (!cur || !cur.builtin) return;
      var fresh = T.byId(cur.id);
      var idx = state.templates.indexOf(cur);
      state.templates[idx] = fresh;
      save();
      toast("Reset to DelDOT starter");
      render();
      return;
    }
    if (act === "del-template") {
      if (!isFinance()) return;
      var doomed = findTemplate(ui.editTemplateId);
      if (!doomed || doomed.builtin) return;
      var used = state.contracts.filter(function (x) {
        return x.templateId === doomed.id;
      });
      if (used.length) {
        toast("Unbind this template from " + used.map(function (x) { return x.code; }).join(", ") + " first");
        return;
      }
      E.noteSyncRemoved(state, "template", doomed.id);
      state.templates = state.templates.filter(function (x) {
        return x.id !== doomed.id;
      });
      ui.editTemplateId = T.UNIT_PRICE_ID;
      save();
      toast("Template deleted");
      render();
      return;
    }
    if (act === "save-template") {
      if (!isFinance()) return;
      saveTemplateFields();
      toast("Template saved — PMs see this on the next ledger refresh");
      render();
      return;
    }
    if (act === "tpl-admin-add") {
      if (!isFinance()) return;
      saveTemplateFields();
      var et = findTemplate(ui.editTemplateId);
      if (!et) return;
      et.adminChecks = et.adminChecks || [];
      et.adminChecks.push({
        id: "admin_" + Date.now().toString(36),
        label: "New checklist item",
      });
      save();
      render();
      return;
    }
    if (act === "tpl-admin-del") {
      if (!isFinance()) return;
      var etd = findTemplate(ui.editTemplateId);
      if (!etd) return;
      etd.adminChecks.splice(Number(el.getAttribute("data-i")), 1);
      save();
      render();
      return;
    }
    if (act === "add-payitem") {
      if (!isFinance()) return;
      c.payItems = c.payItems || [];
      c.payItems.push({
        code: "",
        itemNo: "",
        description: "",
        unit: "EA",
        unitMeasure: "Each",
        category: "Custom",
        unitPrice: 0,
      });
      save();
      render();
      return;
    }
    if (act === "del-payitem") {
      if (!isFinance()) return;
      c.payItems.splice(Number(el.getAttribute("data-i")), 1);
      save();
      render();
      return;
    }
    if (act === "add-task") {
      var nt = E.emptyTask(E.nextTaskNumber(c.tasks), 0);
      c.tasks.push(nt);
      ui.taskId = nt.id;
      save();
      render();
      return;
    }
    if (act === "add-qp") {
      if (t.closed) {
        toast(taskNoun(c) + " is closed — reopen it to add a " + noun(c));
        return;
      }
      var nq = E.emptyQp(t);
      t.qps.push(nq);
      ui.qpId = nq.id;
      ui.qpTab = "info";
      save();
      render();
      return;
    }
    if (act === "demo-qp") {
      insertDemoQp(c, t);
      save();
      render();
      return;
    }
    if (act === "open-qp") {
      ui.qpId = el.getAttribute("data-id");
      ui.qpTab = "info";
      ui.invoiceId = null;
      render();
      return;
    }
    if (act === "back-ledger") {
      ui.qpId = null;
      render();
      return;
    }
    if (act === "qp-tab") {
      ui.qpTab = el.getAttribute("data-tab");
      render();
      return;
    }
    if (act === "save-qp-info") {
      q.qpNumber = val("qpNumber");
      q.contractNo = val("contractNo");
      q.project = val("project");
      q.notes = val("notes");
      q.billingNo = val("billingNo");
      q.ccExtra = String(val("ccExtra") || "")
        .split("\n")
        .map(function (s) {
          return s.trim();
        })
        .filter(Boolean);
      save();
      toast(noun(c) + " saved");
      render();
      return;
    }
    if (act === "add-supplement") {
      var base = String(q.qpNumber).replace(/[A-Za-z]+$/, "");
      var letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
      var next = base + "A";
      for (var i = 0; i < letters.length; i++) {
        var cand = base + letters[i];
        if (
          !t.qps.some(function (x) {
            return String(x.qpNumber) === cand;
          })
        ) {
          next = cand;
          break;
        }
      }
      var sq = E.emptyQp(t, next);
      sq.contractNo = q.contractNo;
      sq.project = q.project;
      sq.notes = "Supplement to " + noun(c) + " " + q.qpNumber;
      t.qps.push(sq);
      ui.qpId = sq.id;
      save();
      render();
      return;
    }
    if (act === "close-qp" || act === "issue-closeout") {
      q.closeoutCc = workingCc("closeout", c, t, q);
      var returnEl = document.getElementById("returnLeftover");
      var returnLeftover = returnEl ? !!returnEl.checked : ui.closeoutReturnLeftover !== false;
      E.closeQp(q, {
        date: val("closeoutDate") || E.todayISO(),
        notes: val("closeoutNotes"),
        returnLeftover: returnLeftover,
      });
      save();
      toast(
        returnLeftover
          ? noun(c) +
              " closed · " +
              E.fmtMoney(E.qpReturned(q)) +
              " returned to " +
              taskNoun(c) +
              " " +
              t.number
          : noun(c) +
              " closed · " +
              E.fmtMoney(E.qpKeptAllocated(q)) +
              " stays allocated (task available unchanged)"
      );
      ui.qpTab = "closeout";
      render();
      return;
    }
    if (act === "print-closeout" || act === "print-task-closeout" || act === "print-bulk-closeout") {
      window.print();
      return;
    }
    if (act === "goto-task-closeout") {
      ui.taskCloseout = true;
      ui.bulkCloseout = false;
      render();
      return;
    }
    if (act === "cancel-task-closeout") {
      ui.taskCloseout = false;
      render();
      return;
    }
    if (act === "goto-bulk-closeout") {
      var pick = selectedCloseableQps(t);
      if (!pick.length) {
        toast("Check the " + nouns(c) + " on this " + taskNoun(c).toLowerCase() + " to close together");
        return;
      }
      ui.bulkCloseout = true;
      ui.bulkCloseoutId = null;
      ui.taskCloseout = false;
      ui.bulkDate = ui.bulkDate || E.todayISO();
      render();
      return;
    }
    if (act === "cancel-bulk-closeout") {
      ui.bulkCloseout = false;
      ui.bulkCloseoutId = null;
      render();
      return;
    }
    if (act === "view-bulk-closeout") {
      ui.bulkCloseout = true;
      ui.bulkCloseoutId = el.getAttribute("data-id");
      ui.taskCloseout = false;
      render();
      return;
    }
    if (act === "issue-bulk-closeout") {
      var ids = selectedQpIds();
      if (!selectedCloseableQps(t).length) {
        toast("Check open " + nouns(c) + " on this " + taskNoun(c).toLowerCase());
        return;
      }
      var bulkReturnEl = document.getElementById("bulkReturnLeftover");
      var bulkReturn = bulkReturnEl ? !!bulkReturnEl.checked : ui.bulkReturnLeftover !== false;
      var batch = E.bulkCloseQps(t, ids, {
        date: val("bulkCloseoutDate") || ui.bulkDate || E.todayISO(),
        notes: val("bulkCloseoutNotes") || ui.bulkNotes || "",
        cc: workingCc("bulk", c, t, null),
        returnLeftover: bulkReturn,
      });
      if (!batch) {
        toast("Nothing to close");
        return;
      }
      ui.bulkCloseout = true;
      ui.bulkCloseoutId = batch.id;
      ui.selectedQpIds = [];
      save();
      toast(
        "Closed " +
          batch.totals.count +
          " " +
          (batch.totals.count === 1 ? noun(c) : nouns(c)) +
          (batch.returnLeftover === false
            ? " · leftover stays allocated (task available unchanged)"
            : " · " +
              E.fmtMoney(batch.totals.returned) +
              " returned to " +
              taskNoun(c) +
              " " +
              t.number)
      );
      render();
      return;
    }
    if (act === "toggle-bulk-qp" || act === "toggle-bulk-all" || act === "bulk-date") {
      return;
    }
    if (act === "issue-task-closeout") {
      E.closeTask(t, {
        date: val("taskCloseoutDate") || E.todayISO(),
        notes: val("taskCloseoutNotes"),
      });
      ui.taskCloseout = false;
      ui.qpId = null;
      save();
      toast(
        taskNoun(c) +
          " " +
          t.number +
          " closed · " +
          E.fmtMoney(E.taskReturnedToContract(t)) +
          " returned to " +
          c.code
      );
      render();
      return;
    }
    if (act === "reopen-task") {
      E.reopenTask(t);
      save();
      toast(taskNoun(c) + " " + t.number + " reopened");
      render();
      return;
    }
    if (act === "reopen-qp") {
      if (t && t.closed) {
        toast("Reopen the " + taskNoun(c).toLowerCase() + " first");
        return;
      }
      E.reopenQp(q, t);
      save();
      toast(noun(c) + " " + q.qpNumber + " reopened · leftover is back on this " + noun(c));
      render();
      return;
    }
    if (act === "undo-bulk-closeout") {
      if (t && t.closed) {
        toast("Reopen the " + taskNoun(c).toLowerCase() + " first");
        return;
      }
      var undoId = el.getAttribute("data-id") || ui.bulkCloseoutId;
      E.noteSyncRemoved(state, "bulk", undoId);
      var undone = E.undoBulkCloseout(t, undoId);
      if (!undone) {
        toast("Could not undo that close-out");
        return;
      }
      ui.bulkCloseoutId = null;
      ui.bulkCc = null;
      save();
      toast(
        "Undid close-out of " +
          (undone.totals && undone.totals.count ? undone.totals.count : (undone.qpIds || []).length) +
          " " +
          nouns(c) +
          " · leftover is back on those " +
          nouns(c)
      );
      render();
      return;
    }
    if (act === "cc-del") {
      var scopeDel = el.getAttribute("data-scope");
      var nextDel = E.removeLetterCc(workingCc(scopeDel, c, t, q), el.getAttribute("data-i"));
      setWorkingCc(scopeDel, nextDel, t, q);
      save();
      render();
      return;
    }
    if (act === "cc-add") {
      var scopeAdd = el.getAttribute("data-scope");
      var name = val("ccAdd-" + scopeAdd);
      var nextAdd = E.addLetterCc(workingCc(scopeAdd, c, t, q), name);
      if (nextAdd.length === workingCc(scopeAdd, c, t, q).length && String(name || "").trim()) {
        toast("That cc is already on the letter");
        return;
      }
      if (!String(name || "").trim()) {
        toast("Type a name to add");
        return;
      }
      setWorkingCc(scopeAdd, nextAdd, t, q);
      save();
      render();
      return;
    }
    if (act === "cancel-qp") {
      q.status = "canceled";
      q.canceled = true;
      save();
      render();
      return;
    }
    if (act === "delete-qp") {
      var delId = el.getAttribute("data-id") || ui.qpId;
      var delQp = (t.qps || []).find(function (x) {
        return String(x.id) === String(delId);
      });
      if (!delQp) {
        toast("Could not find that " + noun(c));
        return;
      }
      if (t.closed) {
        toast("Reopen the " + taskNoun(c).toLowerCase() + " first");
        return;
      }
      if (!confirmDeleteQp(c, t, delQp)) return;
      finishDeleteQp(c, t, delQp);
      return;
    }
    if (act === "prop-add") {
      q.proposal = q.proposal || { status: "draft", lines: [] };
      q.proposal.lines.push({
        itemCode: "",
        description: "",
        unit: "",
        proposedQty: 0,
        unitPrice: 0,
      });
      save();
      render();
      return;
    }
    if (act === "prop-del") {
      q.proposal.lines.splice(Number(el.getAttribute("data-i")), 1);
      save();
      render();
      return;
    }
    if (act === "prop-save") {
      q.proposal.reviewNotes = val("reviewNotes");
      q.proposal.submittedDate = val("propDate") || q.proposal.submittedDate;
      q.proposal.projectName = val("propProject") || q.proposal.projectName;
      q.proposal.status = "draft";
      readPspmFromForm(q);
      save();
      toast("Proposal draft saved");
      render();
      return;
    }
    if (act === "prop-approve") {
      q.proposal.reviewNotes = val("reviewNotes");
      q.proposal.submittedDate = val("propDate") || q.proposal.submittedDate || E.todayISO();
      q.proposal.projectName = val("propProject") || q.proposal.projectName;
      q.proposal.status = "approved";
      readPspmFromForm(q);
      save();
      toast("Proposal approved — issue NTP next");
      ui.qpTab = "ntp";
      render();
      return;
    }
    if (act === "prop-revision") {
      q.proposal.reviewNotes = val("reviewNotes");
      q.proposal.submittedDate = val("propDate") || q.proposal.submittedDate;
      q.proposal.projectName = val("propProject") || q.proposal.projectName;
      q.proposal.status = "revision";
      readPspmFromForm(q);
      save();
      toast("Marked for revision");
      render();
      return;
    }
    if (act === "issue-ntp") {
      var prevNtp = q.ntpAmount;
      var date = val("ntpDate") || E.todayISO();
      q.ntpNotes = val("ntpNotes");
      q.ntpLetterDate = val("ntpLetterDate") || date;
      if (val("propDate") && q.proposal) q.proposal.submittedDate = val("propDate");
      readPspmFromForm(q);
      if (!(q.proposal && q.proposal.lines && q.proposal.lines.length)) {
        q.ntpAmount = E.money(val("ntpLump"));
        q.ntpDate = date;
        q.status = "ntp";
      } else {
        E.issueNtp(q, date, q.ntpNotes);
      }
      var gate = E.ntpGate(c, q);
      var scope = E.ntpScopeChange(prevNtp, q.ntpAmount);
      var msg = "NTP issued for " + E.fmtMoney(q.ntpAmount);
      if (scope.message) msg += ". " + scope.message;
      else if (!gate.ready) {
        msg +=
          ". PSPM §14 still open: " +
          gate.missingLabels.slice(0, 3).join("; ") +
          ".";
      }
      save();
      toast(msg);
      render();
      return;
    }
    if (act === "remove-pdf") {
      if (!q) return;
      var pdfLib = window.ConTrakPdf;
      var done = pdfLib ? pdfLib.removePdf(q.id) : Promise.resolve();
      done.then(function () {
        q.proposalPdf = null;
        save();
        toast("Removed consultant PDF");
        render();
      });
      return;
    }
    if (act === "print-ntp") {
      var host = document.getElementById("ntpProposalScan");
      if (host && q && q.proposalPdf && window.ConTrakPdf) {
        window.ConTrakPdf.paintQp(q.id, host)
          .then(function () {
            window.print();
          })
          .catch(function () {
            window.print();
          });
      } else {
        window.print();
      }
      return;
    }
    if (act === "add-inv") {
      var inv = E.emptyInvoice("INV-" + ((q.invoices || []).length + 1));
      q.invoices = q.invoices || [];
      q.invoices.push(inv);
      ui.invoiceId = inv.id;
      save();
      render();
      return;
    }
    if (act === "open-inv") {
      ui.invoiceId = el.getAttribute("data-id");
      render();
      return;
    }
    if (act === "inv-add-line") {
      var cur = findInv(q);
      cur.lines.push({ itemCode: "", qty: 0, unitPrice: 0, unit: "", description: "" });
      save();
      render();
      return;
    }
    if (act === "inv-del") {
      findInv(q).lines.splice(Number(el.getAttribute("data-i")), 1);
      save();
      render();
      return;
    }
    if (act === "save-inv" || act === "post-inv") {
      var cur = findInv(q);
      cur.number = val("invNumber");
      cur.date = val("invDate");
      cur.amount = E.money(val("invAmount"));
      var finalEl = document.querySelector('[data-act="inv-final"]');
      if (finalEl) cur.finalInvoice = !!finalEl.checked;
      if (cur.lines && cur.lines.length && !Number(val("invAmount"))) {
        cur.amount = E.sumLines(cur.lines);
      }
      if (act === "post-inv") {
        var ck = E.buildInvoiceChecklist(c, t, q, cur, tpl(c));
        if (ck.requiredFailCount) {
          var qtyBlock = ck.checks.filter(function (x) {
            return x.id === "quantities" && x.status === "fail" && x.overridable;
          })[0];
          var itemsBlock = ck.checks.filter(function (x) {
            return x.id === "no_unknown_items" && x.status === "fail" && x.overridable;
          })[0];
          var onlyOverridable =
            ck.requiredFailCount === (qtyBlock ? 1 : 0) + (itemsBlock ? 1 : 0);
          var toastMsg = "Checklist failed — not posted";
          if (onlyOverridable && qtyBlock && itemsBlock) {
            toastMsg =
              "Qty and items are off the NTP — check both overrides to post. Invoice total is still within NTP dollars.";
          } else if (onlyOverridable && qtyBlock) {
            toastMsg =
              "Billed qty is over NTP — check the override to post. Invoice total is still within NTP dollars.";
          } else if (onlyOverridable && itemsBlock) {
            toastMsg =
              "Some billed items are not on the NTP — check the override to post. Invoice total is still within NTP dollars.";
          }
          toast(toastMsg);
          save();
          render();
          return;
        }
        cur.status = "posted";
        toast("Invoice posted to " + noun(c));
      } else {
        toast("Invoice saved");
      }
      save();
      render();
      return;
    }
    if (act === "print-checklist") {
      window.print();
      return;
    }
    if (act === "print-invoice-review") {
      flushChecklistEdits(q);
      var invPrint = findInv(q);
      var invHost = document.getElementById("invoiceScan");
      if (invHost && invPrint && invPrint.pdf && window.ConTrakPdf) {
        window.ConTrakPdf.paintQp("inv-" + invPrint.id, invHost)
          .then(function () {
            window.print();
          })
          .catch(function () {
            window.print();
          });
      } else {
        window.print();
      }
      return;
    }
    if (act === "save-contract-meta") {
      c.contractor = val("contractor");
      var attachedMeta = applyManagerToContract(c, val("metaManager"));
      if (!attachedMeta.ok) {
        toast(attachedMeta.error);
        return;
      }
      c.cap = E.money(val("cap"));
      var lh = E.ensureLetterhead(c);
      lh.contractorContact = val("lhContact");
      lh.contractorCredentials = val("lhCreds");
      lh.contractorSalutation = val("lhSalute");
      lh.contractorPhone = val("lhPhone");
      lh.contractorAddress = val("lhAddress");
      lh.contractorName = c.contractor;
      lh.billingContractNo = val("lhBillingNo");
      lh.billingContractTitle = val("lhBillingTitle");
      lh.signerName = val("lhSigner");
      lh.signerTitle = val("lhSignerTitle");
      lh.signerPhone = val("lhSignerPhone");
      lh.cc = String(val("lhCc") || "")
        .split("\n")
        .map(function (s) {
          return s.trim();
        })
        .filter(Boolean);
      c.letterhead = lh;
      save();
      linkManagerInLabTrak(c.managerId).then(function (ok) {
        toast(
          ok
            ? "Agreement header saved · " + c.pm + " linked in LabTrak"
            : "Agreement header saved. Run ConTrak SQL if LabTrak access did not update."
        );
        render();
      });
      return;
    }
    if (act === "backup-choose") {
      pickBackupFolder();
      return;
    }
    if (act === "backup-resume") {
      resumeBackupFolder();
      return;
    }
    if (act === "backup-stop") {
      stopBackupFolder();
      return;
    }
    if (act === "export-json") {
      persistUi();
      var finish = function (pdfs) {
        var payload = E.backupSnapshot(state, { kind: "download", pdfs: pdfs || {} });
        var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "contrak-backup.json";
        a.click();
      };
      if (window.ConTrakPdf) {
        window.ConTrakPdf.collectPdfs(state).then(finish).catch(function () {
          finish({});
        });
      } else {
        finish({});
      }
      return;
    }
    if (act === "reset") {
      if (!confirm("Reset this ConTrak book? Other signed-in devices will get the starter book too.")) return;
      var epoch = (Number(state && state.syncEpoch) || 0) + 1;
      localStorage.removeItem(STORE);
      state = defaultState();
      state.syncEpoch = epoch;
      ui.contractId = "";
      ui.taskId = null;
      ui.qpId = null;
      sessionPicked = false;
      ui.view = "pick";
      applyRestoredState();
      save();
      toast("Reset to starter data");
      render();
      return;
    }
    if (act === "pay-check") {
      var invMark = findInv(q);
      if (!invMark) return;
      var mi = Number(el.getAttribute("data-i"));
      if (mi < 0 || mi > 4 || !isFinite(mi)) return;
      invMark.formChecks = formChecksOf(invMark);
      invMark.formChecks[mi] = !invMark.formChecks[mi];
      save();
      render();
      return;
    }
    if (act === "inv-final-yes") {
      var invYes = findInv(q);
      if (!invYes) return;
      invYes.finalInvoice = true;
      save();
      render();
      return;
    }
    if (act === "inv-final-no") {
      var invNo = findInv(q);
      if (!invNo) return;
      invNo.finalInvoice = false;
      save();
      render();
      return;
    }
    if (act === "clear-sign") {
      var lhClear = E.ensureLetterhead(c);
      lhClear.signatureDataUrl = "";
      lhClear.signatureName = "";
      c.letterhead = lhClear;
      save();
      toast("Signature removed");
      render();
      return;
    }
  }

  function insertDemoQp(c, t) {
    var prices = {
      "763589N": 1850,
      "605545": 48.5,
      "605541": 95,
      "763606": 1250,
      "LAB-INDEX": 85,
    };
    (c.payItems || []).forEach(function (it) {
      if (prices[it.code] && !Number(it.unitPrice)) it.unitPrice = prices[it.code];
    });
    if (!Number(t.poAmount)) t.poAmount = 500000;
    var q = E.emptyQp(t, "1");
    q.contractNo = "T202604703";
    q.project = "DE 42 @ SR 1 (example)";
    q.notes = "Example " + noun(c) + " — delete after you start real work.";
    q.proposal = {
      status: "draft",
      submittedDate: E.todayISO(),
      reviewNotes: "",
      lines: [
        { itemCode: "763589N", description: "Mobilization of truck-mounted boring rig — New Castle", unit: "EA", proposedQty: 1, unitPrice: prices["763589N"] },
        { itemCode: "605545", description: "Soil borings, land — incl. permit if needed", unit: "LF", proposedQty: 72, unitPrice: prices["605545"] },
        { itemCode: "605541", description: "Undisturbed sampling (Shelby tube)", unit: "EA", proposedQty: 3, unitPrice: prices["605541"] },
        { itemCode: "763606", description: "TTC — two-lane two-way with lane closure", unit: "EA", proposedQty: 2, unitPrice: prices["763606"] },
        { itemCode: "LAB-INDEX", description: "Soil index tests", unit: "EA", proposedQty: 6, unitPrice: prices["LAB-INDEX"] },
      ],
    };
    t.qps.push(q);
    ui.qpId = q.id;
    ui.qpTab = "proposal";
    toast("Example " + noun(c) + " loaded — review quantities, then issue NTP");
  }

  function findInv(q) {
    return (q.invoices || []).find(function (i) {
      return i.id === ui.invoiceId;
    });
  }

  function val(id) {
    var el = document.getElementById(id);
    return el ? el.value : "";
  }

  function onChange(ev) {
    var el = ev.target.closest("[data-act]");
    if (!el) return;
    var act = el.getAttribute("data-act");
    if (act === "switch-who") {
      switchWho(el.value);
      return;
    }
    if (who.foreign) {
      toast("Read only. This is " + personName(who.viewId) + "'s ConTrak.");
      render();
      return;
    }
    var c = contract();
    var t = task();
    var q = qp();
    if (act === "toggle-bulk-qp") {
      var id = el.getAttribute("data-id");
      var cur = selectedQpIds().slice();
      var at = cur.indexOf(id);
      if (el.checked) {
        if (at < 0) cur.push(id);
      } else if (at >= 0) {
        cur.splice(at, 1);
      }
      ui.selectedQpIds = cur;
      if (ui.bulkCloseoutId) ui.bulkCloseoutId = null;
      render();
      return;
    }
    if (act === "toggle-bulk-all") {
      var visible = (t.qps || []).filter(function (item) {
        if (!E.isQpCloseable(item)) return false;
        if (!ui.filter) return true;
        var f = ui.filter.toLowerCase();
        return (
          String(item.qpNumber).toLowerCase().indexOf(f) >= 0 ||
          String(item.project).toLowerCase().indexOf(f) >= 0 ||
          String(item.contractNo).toLowerCase().indexOf(f) >= 0 ||
          String(item.notes).toLowerCase().indexOf(f) >= 0
        );
      });
      var ids = selectedQpIds().slice();
      if (el.checked) {
        visible.forEach(function (item) {
          if (ids.indexOf(item.id) < 0) ids.push(item.id);
        });
      } else {
        var drop = {};
        visible.forEach(function (item) {
          drop[item.id] = true;
        });
        ids = ids.filter(function (id) {
          return !drop[id];
        });
      }
      ui.selectedQpIds = ids;
      if (ui.bulkCloseoutId) ui.bulkCloseoutId = null;
      render();
      return;
    }
    if (act === "bulk-date") {
      ui.bulkDate = el.value;
      render();
      return;
    }
    if (act === "toggle-return-leftover") {
      ui.closeoutReturnLeftover = !!el.checked;
      render();
      return;
    }
    if (act === "toggle-bulk-return-leftover") {
      ui.bulkReturnLeftover = !!el.checked;
      render();
      return;
    }
    if (act === "prop-item") {
      var i = Number(el.getAttribute("data-i"));
      var item = E.catalogItem(c, el.value);
      var line = q.proposal.lines[i];
      line.itemCode = el.value;
      if (item) {
        line.description = item.description;
        line.unit = item.unit;
        line.unitMeasure = item.unitMeasure || "";
        line.itemNo = item.itemNo || item.code;
        line.unitPrice = Number(item.unitPrice || 0);
      }
      save();
      render();
      return;
    }
    if (act === "prop-qty") {
      q.proposal.lines[Number(el.getAttribute("data-i"))].proposedQty = Number(el.value || 0);
      save();
      render();
      return;
    }
    if (act === "prop-revqty") {
      var v = el.value;
      q.proposal.lines[Number(el.getAttribute("data-i"))].reviewedQty = v === "" ? "" : Number(v);
      save();
      render();
      return;
    }
    if (act === "inv-item") {
      var inv = findInv(q);
      var item = E.catalogItem(c, el.value);
      var line = inv.lines[Number(el.getAttribute("data-i"))];
      line.itemCode = el.value;
      if (item) {
        line.description = item.description;
        line.unit = item.unit;
        line.unitMeasure = item.unitMeasure || "";
        line.itemNo = item.itemNo || item.code;
        line.unitPrice = Number(item.unitPrice || 0);
      }
      if (inv.lines.length) inv.amount = E.sumLines(inv.lines);
      save();
      render();
      return;
    }
    if (act === "inv-qty") {
      var invq = findInv(q);
      invq.lines[Number(el.getAttribute("data-i"))].qty = Number(el.value || 0);
      if (invq.lines.length) invq.amount = E.sumLines(invq.lines);
      save();
      render();
      return;
    }
    if (act === "inv-final") {
      findInv(q).finalInvoice = !!el.checked;
      save();
      render();
      return;
    }
    if (act === "pay-check-field") {
      flushChecklistEdits(q);
      return;
    }
    if (act === "pay-check-all") {
      var invAll = findInv(q);
      if (!invAll) return;
      var on = !!el.checked;
      invAll.formChecks = [on, on, on, on, on];
      save();
      render();
      return;
    }
    if (act === "admin-check") {
      findInv(q).adminChecks[el.getAttribute("data-id")] = el.checked;
      save();
      render();
      return;
    }
    if (act === "qty-override") {
      findInv(q).qtyOverride = !!el.checked;
      save();
      render();
      return;
    }
    if (act === "items-override") {
      findInv(q).itemsOverride = !!el.checked;
      save();
      render();
      return;
    }
    if (act === "price") {
      c.payItems[Number(el.getAttribute("data-i"))].unitPrice = E.money(el.value || 0);
      save();
      return;
    }
    if (act === "item-field") {
      if (!isFinance()) return;
      var it = c.payItems[Number(el.getAttribute("data-i"))];
      if (!it) return;
      it[el.getAttribute("data-field")] = el.value;
      save();
      return;
    }
    if (act === "pick-template") {
      if (isFinance()) saveTemplateFields();
      ui.editTemplateId = el.value;
      render();
      return;
    }
    if (act === "tpl-auto") {
      if (!isFinance()) return;
      var eta = findTemplate(ui.editTemplateId);
      if (!eta) return;
      eta.autoChecks = eta.autoChecks || {};
      eta.autoChecks[el.getAttribute("data-id")] = !!el.checked;
      save();
      return;
    }
    if (act === "tpl-wf") {
      if (!isFinance()) return;
      var etw = findTemplate(ui.editTemplateId);
      if (!etw) return;
      etw.workflow = etw.workflow || {};
      etw.workflow[el.getAttribute("data-id")] = !!el.checked;
      save();
      return;
    }
    if (act === "tpl-admin-label") {
      if (!isFinance()) return;
      var etl = findTemplate(ui.editTemplateId);
      if (!etl || !etl.adminChecks) return;
      var row = etl.adminChecks[Number(el.getAttribute("data-i"))];
      if (row) row.label = el.value;
      save();
      return;
    }
  }

  function applyImportedBackup(raw) {
    var parsed = E.parseBackup(raw);
    var epoch = (Number(state && state.syncEpoch) || 0) + 1;
    state = T.migrateState(parsed.state);
    state.syncEpoch = Math.max(epoch, (Number(parsed.state && parsed.state.syncEpoch) || 0) + 1);
    applyRestoredState();
    save();
    return parsed;
  }

  function importJsonFile(ev) {
    var file = ev.target.files[0];
    if (!file) return;
    var input = ev.target;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = applyImportedBackup(reader.result);
        var pdfs = parsed.pdfs || {};
        var go = function () {
          toast("Imported backup");
          render();
        };
        if (window.ConTrakPdf && Object.keys(pdfs).length) {
          window.ConTrakPdf.restorePdfs(pdfs).then(go).catch(go);
        } else {
          go();
        }
      } catch (err) {
        toast("Import failed: " + err.message);
      }
      input.value = "";
    };
    reader.readAsText(file);
  }

  function importXlsxFile(ev) {
    var file = ev.target.files[0];
    if (!file) return;
    if (!window.XLSX) {
      toast("Excel library did not load");
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var wb = window.XLSX.read(reader.result, { type: "array", cellDates: true });
        var sheetName = wb.SheetNames.find(function (n) {
          return /task/i.test(n);
        }) || wb.SheetNames[0];
        var rows = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: true });
        var parsed = E.parseTrackerSheet(rows);
        if (parsed.error) {
          toast(parsed.error);
          return;
        }
        var t = task();
        parsed.qps.forEach(function (q) {
          t.qps.push(q);
        });
        save();
        toast("Imported " + parsed.qps.length + " " + nouns(contract()) + " from " + sheetName);
        ui.view = "ledger";
        render();
      } catch (err) {
        toast("Excel import failed: " + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
  }

  window.ConTrakBackup = {
    chooseFolder: pickBackupFolder,
    stop: stopBackupFolder,
    resume: resumeBackupFolder,
    writeNow: function () {
      return writeBackupFile(true);
    },
    restore: restoreBackupFolder,
    snapshot: function (kind) {
      persistUi();
      return E.backupSnapshot(state, { kind: kind || "download" });
    },
    apply: function (raw) {
      var parsed = applyImportedBackup(raw);
      render();
      return parsed;
    },
    fileName: BACKUP_FILE,
    _setHandle: function (handle) {
      rememberHandle(handle);
    },
    status: function () {
      return {
        supported: backupSupported,
        folderName: backupDirName,
        needsClick: backupNeedsClick,
        lastOk: backupLastOk,
        lastErr: backupLastErr,
      };
    },
  };

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") pullCloud();
  });
  window.addEventListener("pagehide", flushBookOnLeave);
  setInterval(function () {
    if (document.visibilityState !== "visible") return;
    pullCloud();
  }, 60000);

  who.signedOut = true;
  if (!readActor()) {
    render();
  } else {
    who.signedOut = false;
    who.sourceState = "loading";
    bootWho();
    render();
    waitForSupabase().then(function () {
      pullCloud();
      restoreBackupFolder();
    });
  }
})();
