/* ConTrak professional services agreement + LabTrak contract manager */
(function (global) {
  "use strict";

  function labUserOptions(users) {
    return (users || []).filter(function (u) {
      return u && u.id && u.role !== "supplier" && u.role !== "ccrl";
    });
  }

  function findLabUser(users, id) {
    if (id == null || id === "") return null;
    var list = users || [];
    var want = String(id);
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].id) === want) return list[i];
    }
    return null;
  }

  function managerLabel(contract, users) {
    if (!contract) return "No contract manager";
    var linked = findLabUser(users, contract.managerId);
    if (linked) return linked.name || String(contract.managerId);
    var named = String(contract.pm || "").trim();
    if (named) return named;
    return "No contract manager";
  }

  function managerIsLinked(contract) {
    return !!(contract && String(contract.managerId || "").trim());
  }

  function attachManager(contract, user) {
    if (!contract) return { ok: false, error: "Agreement is missing" };
    if (!user || !user.id) {
      return { ok: false, error: "Contract manager is required. Pick a LabTrak person." };
    }
    contract.managerId = String(user.id);
    contract.pm = user.name || String(user.id);
    return { ok: true, contract: contract };
  }

  function ensureManagerGrant(accessMap, userId) {
    var map = accessMap || {};
    var id = String(userId || "").trim();
    if (!id) return map;
    var row = map[id];
    if (!row || row.role === "none") {
      map[id] = { role: "user", scope: "own", viewIds: [] };
    }
    return map;
  }

  function pickerRows(contracts, users, meId) {
    var mine = String(meId || "");
    return (contracts || [])
      .map(function (c) {
        return {
          id: c.id,
          code: c.code,
          title: c.title || "",
          contractor: c.contractor || "",
          historical: !!c.historical,
          managerId: c.managerId || "",
          managerName: managerLabel(c, users),
          linked: managerIsLinked(c),
          mine: !!(mine && String(c.managerId || "") === mine),
        };
      })
      .sort(function (a, b) {
        if (a.mine !== b.mine) return a.mine ? -1 : 1;
        return String(a.code || "").localeCompare(String(b.code || ""));
      });
  }

  function managedAgreementCodes(books, userId) {
    var want = String(userId || "");
    var seen = {};
    var codes = [];
    if (!want || !books) return codes;
    Object.keys(books).forEach(function (uid) {
      var contracts = books[uid] && books[uid].state && books[uid].state.contracts;
      (contracts || []).forEach(function (c) {
        if (!c || String(c.managerId || "") !== want) return;
        var code = c.code || c.id;
        if (!code || seen[code]) return;
        seen[code] = true;
        codes.push(code);
      });
    });
    return codes;
  }

  global.ConTrakManager = {
    labUserOptions: labUserOptions,
    findLabUser: findLabUser,
    managerLabel: managerLabel,
    managerIsLinked: managerIsLinked,
    attachManager: attachManager,
    ensureManagerGrant: ensureManagerGrant,
    pickerRows: pickerRows,
    managedAgreementCodes: managedAgreementCodes,
  };
})(typeof window !== "undefined" ? window : global);
