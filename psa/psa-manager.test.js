/* Node tests for ConTrak PSA picker + LabTrak contract manager. Run: node psa/psa-manager.test.js */
var fs = require("fs");
var path = require("path");
var vm = require("vm");
var assert = require("assert");

function load(file) {
  var code = fs.readFileSync(path.join(__dirname, file), "utf8");
  vm.runInThisContext(code, { filename: file });
}

load("psa-manager.js");
var M = global.ConTrakManager;

var users = [
  { id: "aaron", name: "Aaron Wieczorek", role: "admin" },
  { id: "les", name: "Les Mannering", role: "pm" },
  { id: "field1", name: "Ray Glanden", role: "field" },
  { id: "vendor", name: "ACME", role: "supplier" },
  { id: "ccrl1", name: "Assessor", role: "ccrl" },
];

var opts = M.labUserOptions(users);
assert.strictEqual(opts.length, 3);
assert.ok(opts.some(function (u) { return u.id === "les"; }), "LabTrak project managers are contract-manager candidates");
assert.ok(!opts.some(function (u) { return u.role === "supplier"; }));

var agr = { id: "2019F", code: "2019F", title: "Subsurface Investigation Services", pm: "" };
assert.strictEqual(M.managerLabel(agr, users), "No contract manager");
assert.strictEqual(M.managerIsLinked(agr), false);

var missing = M.attachManager(agr, null);
assert.strictEqual(missing.ok, false);
assert.ok(/LabTrak/.test(missing.error));

var linked = M.attachManager(agr, users[1]);
assert.strictEqual(linked.ok, true);
assert.strictEqual(agr.managerId, "les");
assert.strictEqual(agr.pm, "Les Mannering");
assert.strictEqual(M.managerLabel(agr, users), "Les Mannering");
assert.ok(M.managerIsLinked(agr));

var map = { aaron: { role: "admin", scope: "all", viewIds: [] } };
M.ensureManagerGrant(map, "les");
assert.deepStrictEqual(map.les, { role: "user", scope: "own", viewIds: [] });
M.ensureManagerGrant(map, "aaron");
assert.strictEqual(map.aaron.role, "admin", "do not demote an existing ConTrak admin");

var rows = M.pickerRows(
  [
    { id: "2216F", code: "2216F", title: "Subsurface Investigation Services", contractor: "pending", managerId: "" },
    { id: "2019F", code: "2019F", title: "Subsurface Investigation Services", contractor: "CGC Geoservices", managerId: "les", pm: "Les Mannering" },
    { id: "2018F", code: "2018F", title: "Subsurface Investigation Services", contractor: "HCEA", managerId: "aaron", pm: "Aaron Wieczorek" },
  ],
  users,
  "les"
);
assert.strictEqual(rows[0].code, "2019F", "agreements you manage sort first");
assert.strictEqual(rows[0].mine, true);
assert.strictEqual(rows[0].linked, true);
assert.ok(rows.some(function (r) { return r.code === "2216F" && r.managerName === "No contract manager"; }));

var books = {
  owner1: { state: { contracts: [agr, { id: "2216F", code: "2216F", managerId: "les" }] } },
};
assert.deepStrictEqual(M.managedAgreementCodes(books, "les"), ["2019F", "2216F"]);

var app = fs.readFileSync(path.join(__dirname, "psa-app.js"), "utf8");
var html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
var { readLabtrakSource } = require("../js/test-support/labtrak-source");
var lab = readLabtrakSource();

assert.ok(html.includes("psa-manager.js"));
assert.ok(app.includes('ui.view = "pick"') || app.includes("view === \"pick\""));
assert.ok(app.includes("pick-agreement"));
assert.ok(!/psa-pick-mgr" onclick/.test(app), "Set manager must reach the app click handler");
assert.ok(app.includes("Professional services agreement"));
assert.ok(app.includes("Contract manager"));
assert.ok(app.includes("linkManagerInLabTrak") || app.includes("ensureManagerGrant"));
assert.ok(/st_users/.test(app), "ConTrak reads LabTrak people from Supabase");
assert.ok(!/home-app-contrak/.test(app), "ConTrak stays a granted app, not LabTrak home");
assert.ok(lab.includes("contrakManagedCodes"));
assert.ok(lab.includes("A contract manager on an IDIQ is a LabTrak person"));
assert.ok(!/filter\(u => u && u.role !== 'supplier' && u.role !== 'pm'\)/.test(
  lab.slice(lab.indexOf("async function renderContrakAccess"), lab.indexOf("async function renderContrakAccess") + 800)
), "LabTrak ConTrak access must list project managers so they can be linked");

console.log("ok   psa-manager " + 12 + " checks");
