'use strict';
// R-18 built-in form picker: every dedicated sheet is selectable when adding
// equipment; an explicit pick wins over name matching; empty pick keeps auto-match.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ROOT, EXPECTED_APP_BUILD } = require('./test-support/labtrak-source');

const appPath = path.join(ROOT, 'js/modules/r18-app.js');
const app = fs.readFileSync(appPath, 'utf8');

assert.strictEqual(EXPECTED_APP_BUILD, '2026.12.81-qr-sticker-select');
assert.ok(app.includes("id: 'eq-form'"), 'add-equipment modal has the built-in form picker');
assert.ok(app.includes("id: 'proc-form'"), 'procedure modal has the built-in form picker');
assert.ok(app.includes('Built-in R-18 sheets'), 'picker groups built-in sheets');
assert.ok(app.includes('Match by name (default)'), 'empty pick is auto-match');
assert.ok(app.includes('syncEquipmentBuiltinForm('), 'saving equipment ties the picked form to the first procedure');
assert.ok(app.includes('const sheetKind = procedureSheetKind(eq, proc)'), 'complete modal uses the picker-aware sheet kind');
assert.ok(!/import |export /.test(app.slice(app.indexOf('const R18_BUILTIN_FORMS'), app.indexOf('function r18BuiltinFormById'))), 'catalog is classic script');

const FORM_IDS = [
  'unit_weight_calibration',
  'la_abrasion_verification',
  'la_spheres_verification',
  'mech_shaker_thoroughness',
  'agg_shaker_verification',
  'caliper_calibration',
  'sieve_inspection',
  'grooving_tool',
  'hydrometer_inspection',
  'glass_plate',
  'pycnometer_calibration',
  'tamping_rod_verification',
  'oven_temperature_verification',
  'cone_tamper_verification',
];
[
  'Unit weight measure calibration',
  'LA abrasion machine verification',
  'LA abrasion steel spheres',
  'Mechanical shaker thoroughness',
  'Aggregate shaker verification',
  'Caliper / micrometer calibration',
  'Sieve inspection',
  'Grooving tool',
  'Hydrometer inspection',
  'Glass plate inspection',
  'Pycnometer calibration',
  'Tamping rod verification',
  'Oven temperature verification',
  'Cone and tamper verification',
].forEach(label => assert.ok(app.includes("label: '" + label + "'"), 'picker lists ' + label));

function loadApp() {
  const context = {
    console,
    crypto: { randomUUID: () => '11111111-1111-4111-8111-111111111111' },
    document: { getElementById: () => null, createElement: () => ({}) },
    navigator: { userAgent: 'node' },
    fetch: undefined,
    window: null,
    self: null,
  };
  context.window = context;
  context.self = context;
  context.jspdf = { jsPDF: function () { return {}; } };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'config/tenant.js'), 'utf8'), context);
  vm.runInContext(app, context);
  return context;
}

const ctx = loadApp();
const forms = ctx.r18_builtinForms();
assert.strictEqual(forms.length, 14, 'every dedicated R-18 sheet is in the catalog');
FORM_IDS.forEach((id, i) => assert.strictEqual(String(forms[i].id), id, 'catalog id ' + id));
const html = ctx.r18_builtinFormPickerHtml('', { id: 'eq-form' });
assert.ok(html.includes('id="eq-form"'), 'picker renders eq-form');
assert.ok(html.includes('Match by name (default)'));
FORM_IDS.forEach(id => assert.ok(html.includes('value="' + id + '"'), 'option ' + id));
forms.forEach(f => assert.ok(html.includes(f.label), 'label ' + f.label));
assert.ok(!html.includes('Custom forms'), 'equipment picker does not list custom forms');
const procHtml = ctx.r18_builtinFormPickerHtml('agg_shaker_verification', { id: 'proc-form', includeCustom: true });
assert.ok(procHtml.includes('value="agg_shaker_verification" selected'), 'procedure picker can preselect agg shaker');
assert.ok(procHtml.includes('Custom forms'), 'procedure picker includes custom forms');

const agg = { name: 'Agg Shaker', nickname: '', modelNumber: '' };
const mech = { name: 'Mechanical Shaker', nickname: '', modelNumber: '' };
const unnamed = { name: 'Shaker', nickname: '', modelNumber: '' };
const annual = { name: 'Annual verification', instructions: '' };

assert.strictEqual(ctx.r18_procedureSheetKind(agg, annual), 'AggShaker', 'name match still opens agg shaker');
assert.strictEqual(ctx.r18_procedureSheetKind(mech, annual), 'Shaker', 'name match still opens mechanical shaker');
assert.strictEqual(ctx.r18_procedureSheetKind(unnamed, annual), '', 'bare Shaker does not auto-open a sheet');

const tied = ctx.r18_applyBuiltinForm({ name: 'Annual verification', instructions: 'Handle with care' }, 'agg_shaker_verification');
assert.strictEqual(ctx.r18_procedureBuiltinFormKey(tied), 'agg_shaker_verification');
assert.ok(tied.instructions.indexOf('[r18form:agg_shaker_verification]') === 0, 'explicit pick is stored on the procedure');
assert.ok(tied.instructions.indexOf('Handle with care') >= 0, 'notes stay after the marker');
assert.strictEqual(ctx.r18_stripBuiltinFormMarker(tied.instructions), 'Handle with care');
assert.strictEqual(ctx.r18_procedureSheetKind(mech, tied), 'AggShaker', 'explicit agg shaker wins over mechanical name match');
assert.strictEqual(ctx.r18_procedureSheetKind(unnamed, tied), 'AggShaker', 'explicit agg shaker opens on a generic shaker');

const mechPick = ctx.r18_applyBuiltinForm({ name: 'Annual verification', instructions: tied.instructions }, 'mech_shaker_thoroughness');
assert.strictEqual(ctx.r18_procedureSheetKind(agg, mechPick), 'Shaker', 'explicit mechanical sheet wins over agg name match');

const cleared = ctx.r18_applyBuiltinForm(Object.assign({}, mechPick), '');
assert.strictEqual(ctx.r18_procedureBuiltinFormKey(cleared), '');
assert.strictEqual(ctx.r18_stripBuiltinFormMarker(cleared.instructions), 'Handle with care');
assert.strictEqual(ctx.r18_procedureSheetKind(agg, cleared), 'AggShaker', 'clearing the pick restores name match');
assert.strictEqual(ctx.r18_procedureSheetKind(mech, cleared), 'Shaker');

const linked = {
  name: 'Annual verification',
  formTemplateId: 'tmpl-unitwt',
  instructions: '',
};
ctx.r18_state.formTemplates = [{ id: 'tmpl-unitwt', definition: { formKey: 'unit_weight_calibration' } }];
assert.strictEqual(ctx.r18_procedureBuiltinFormKey(linked), 'unit_weight_calibration', 'a dedicated template already attached still counts as an explicit pick');
assert.strictEqual(ctx.r18_procedureSheetKind({ name: 'Calipers' }, linked), 'UnitWt', 'linked dedicated template wins over caliper name');

console.log('OK r18 built-in form picker');
