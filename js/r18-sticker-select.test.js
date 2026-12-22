'use strict';
// R-18 equipment QR stickers: Print QR Stickers opens a multi-select list;
// only checked equipment print. Sticker layout stays 1.5in.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ROOT, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD, readLabtrakCss } = require('./test-support/labtrak-source');

const appPath = path.join(ROOT, 'js/modules/r18-app.js');
const app = fs.readFileSync(appPath, 'utf8');
const htmlPage = fs.readFileSync(path.join(ROOT, 'deldot-sampletrack.html'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'labtrak-sw.js'), 'utf8');
const css = readLabtrakCss();
const psa = fs.readFileSync(path.join(ROOT, 'psa/psa-app.js'), 'utf8');
const bore = fs.readFileSync(path.join(ROOT, 'js/modules/borelog-store.js'), 'utf8');

assert.strictEqual(EXPECTED_APP_BUILD, '2026.12.81-qr-sticker-select');
assert.ok(htmlPage.includes("APP_BUILD = '" + EXPECTED_APP_BUILD + "'"));
assert.ok(sw.includes("APP_BUILD = '" + EXPECTED_APP_BUILD + "'"));
assert.strictEqual(EXPECTED_BORELOG_BUILD, '2026.12.09-drive');
assert.ok(bore.includes("BORELOG_BUILD = '2026.12.09-drive'"));
assert.ok(psa.includes('CONTRAK_BUILD = "2026.12.09-open"'));
assert.ok(app.includes('id="r18-sticker-pick"'), 'print flow has a sticker picker');
assert.ok(app.includes('Choose which equipment to print'));
assert.ok(app.includes('r18_stickerPrintSelectAll(this.checked)'), 'select all');
assert.ok(app.includes('r18_stickerPrintSelectAll(false)'), 'select none');
assert.ok(app.includes('title="Choose which equipment stickers to print"'));
assert.ok(!/import |export /.test(app.slice(app.indexOf('function stickerPrintDefaultSelected'), app.indexOf('window.r18_printVisibleStickers'))), 'picker is classic script');

const printFnStart = app.indexOf('window.r18_printVisibleStickers = ');
assert.ok(printFnStart >= 0);
const printFn = app.slice(printFnStart, app.indexOf('function rememberEquipmentRows', printFnStart));
assert.ok(printFn.includes('r18_openStickerPrintPicker'));
assert.ok(!printFn.includes('stickerSheetHtml'), 'Print QR Stickers opens the picker instead of printing every row');
assert.ok(app.includes("openStickerWindow(await stickerSheetHtml([eq]))"), 'single-equipment print is unchanged');

const stickerCss = app.slice(app.indexOf('function stickerDocument'), app.indexOf('function stickerLabel'));
assert.ok(stickerCss.includes('@page{size:1.5in 1.5in;margin:0}'));
assert.ok(stickerCss.includes('.r18-sticker{width:1.5in;height:1.5in;box-sizing:border-box;padding:0.06in 0.05in 0.04in;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;overflow:hidden;page-break-after:always;break-after:page}'));
assert.ok(stickerCss.includes('.r18-sticker img{display:block;width:0.95in;height:0.95in;margin:0 auto}'));
assert.ok(css.includes('.r18-app .r18-sticker-preview { width: 1.5in; height: 1.5in;'));
assert.ok(css.includes('.r18-app .r18-sticker-preview img, .r18-app .r18-sticker-preview canvas, .r18-app .r18-sticker-preview table { width: 0.95in !important; height: 0.95in !important;'));

function loadApp() {
  const context = {
    console,
    crypto: { randomUUID: () => '11111111-1111-4111-8111-111111111111' },
    document: { getElementById: () => null, createElement: () => ({}) },
    navigator: { userAgent: 'node' },
    location: { href: 'https://example.test/labtrak.html' },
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
const list = [
  { id: 'eq-oven', name: 'Drying Oven', refId: 'OV-1' },
  { id: 'eq-shaker', name: 'Mechanical Shaker', refId: 'TS1-22600' },
  { id: 'eq-cal', name: 'Calipers', refId: 'CAL-100' },
];

function plain(v) { return JSON.parse(JSON.stringify(v)); }
assert.deepStrictEqual(plain(ctx.r18_stickerPrintDefaultSelected(list, {})), {
  'eq-oven': true, 'eq-shaker': true, 'eq-cal': true,
}, 'default is select-all when nothing is checked');
assert.deepStrictEqual(plain(ctx.r18_stickerPrintDefaultSelected(list, { 'eq-shaker': true })), {
  'eq-shaker': true,
}, 'inventory checkboxes seed the picker when any are checked');
assert.deepStrictEqual(ctx.r18_stickerPrintChosen(list, { 'eq-oven': true, 'eq-cal': true }).map(e => e.id), ['eq-oven', 'eq-cal']);
assert.deepStrictEqual(ctx.r18_stickerPrintChosen(list, {}).map(e => e.id), []);
assert.deepStrictEqual(ctx.r18_stickerPrintChosen(list, { 'eq-missing': true }).map(e => e.id), []);

const allHtml = ctx.r18_stickerPrintPickerHtml(list, ctx.r18_stickerPrintDefaultSelected(list, {}));
assert.ok(allHtml.includes('id="r18-sticker-pick"'));
assert.ok(allHtml.includes('Print QR stickers'));
assert.ok(allHtml.includes('3 of 3 selected'));
assert.ok(allHtml.includes('Print 3 stickers'));
assert.ok(allHtml.includes('Select all'));
assert.ok(allHtml.includes('Select none'));
list.forEach(e => {
  assert.ok(allHtml.includes('data-eq-id="' + e.id + '"'), 'checkbox for ' + e.id);
  assert.ok(allHtml.includes(e.name), 'lists ' + e.name);
  assert.ok(allHtml.includes(e.refId), 'lists ' + e.refId);
});
assert.strictEqual((allHtml.match(/checked/g) || []).length >= 4, true, 'select-all default checks every row plus the header');

const some = ctx.r18_stickerPrintPickerHtml(list, { 'eq-oven': true, 'eq-cal': true });
assert.ok(some.includes('2 of 3 selected'));
assert.ok(some.includes('Print 2 stickers'));
assert.ok(!some.includes(' disabled'), 'print is enabled when any are checked');
assert.ok(some.includes('data-eq-id="eq-shaker"'));
assert.ok(some.includes('Mechanical Shaker'));
function inputFor(html, id) {
  const i = html.indexOf('data-eq-id="' + id + '"');
  assert.ok(i >= 0, 'missing checkbox ' + id);
  const start = html.lastIndexOf('<input', i);
  const end = html.indexOf('>', i);
  return html.slice(start, end + 1);
}
assert.ok(!/ checked/.test(inputFor(some, 'eq-shaker')), 'unchecked shaker is not checked');
assert.ok(/ checked/.test(inputFor(some, 'eq-oven')), 'oven stays checked');
assert.ok(/ checked/.test(inputFor(some, 'eq-cal')), 'calipers stay checked');

const none = ctx.r18_stickerPrintPickerHtml(list, {});
assert.ok(none.includes('0 of 3 selected'));
assert.ok(none.includes('Print 0 stickers'));
assert.ok(none.includes(' disabled'), 'print is disabled when none are checked');

const one = ctx.r18_stickerPrintPickerHtml(list, { 'eq-cal': true });
assert.ok(one.includes('Print 1 sticker'));
assert.ok(!one.includes('Print 1 stickers'));

const escaped = ctx.r18_stickerPrintPickerHtml([{ id: 'eq-x', name: 'Oven <1>', refId: 'A&B' }], { 'eq-x': true });
assert.ok(escaped.includes('Oven &lt;1&gt;'));
assert.ok(escaped.includes('A&amp;B'));
assert.ok(!escaped.includes('Oven <1>'));

const label = ctx.r18_stickerLabel({ id: 'eq-oven', name: 'Drying Oven', refId: 'OV-1' }, 'data:image/png;base64,xx');
assert.ok(label.includes('class="r18-sticker"'));
assert.ok(label.includes('class="r18-sticker-name">Drying Oven<'));
assert.ok(label.includes('class="r18-sticker-ref">OV-1<'));
assert.ok(label.includes('<img alt="" src="data:image/png;base64,xx">'));
const sheet = ctx.r18_stickerDocument(label + ctx.r18_stickerLabel({ id: 'eq-cal', name: 'Calipers', refId: 'CAL-100' }, ''));
assert.ok(sheet.includes('@page{size:1.5in 1.5in;margin:0}'));
assert.ok(sheet.includes('class="r18-sticker"'));
assert.strictEqual((sheet.match(/class="r18-sticker"/g) || []).length, 2, 'print sheet has one sticker per chosen item');
assert.ok(sheet.includes('Drying Oven'));
assert.ok(sheet.includes('Calipers'));
assert.ok(!sheet.includes('Mechanical Shaker'), 'unchosen equipment is not in the print sheet');

console.log('r18-sticker-select: ok');
