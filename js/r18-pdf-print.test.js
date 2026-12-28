'use strict';
// R-18 procedure PDFs: shared table painter (stroke/header fill), DelDOT logo, dates.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ROOT, EXPECTED_APP_BUILD } = require('./test-support/labtrak-source');

const appPath = path.join(ROOT, 'js/modules/r18-app.js');
const app = fs.readFileSync(appPath, 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'labtrak-sw.js'), 'utf8');

assert.ok(/function r18PdfTable\(doc,/.test(app), 'shared r18PdfTable helper exists');
['writeCaliperPdf', 'writeSievePdf', 'writeGroovePdf', 'writeHydroPdf', 'writeGlassPdf', 'writePycPdf', 'writeUnitWtPdf', 'writeLaPdf', 'writeLaSpheresPdf', 'writeTampPdf', 'r18LsWritePdf', 'writeCustomPdf'].forEach(name => {
  const i = app.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' exists');
  const next = app.indexOf('\nfunction ', i + 10);
  const body = app.slice(i, next > i ? next : i + 8000);
  assert.ok(body.includes('r18PdfTable('), name + ' uses r18PdfTable');
  assert.ok(!/\bpaintRow\b/.test(body), name + ' has no local paintRow');
});
assert.ok(sw.includes("'psa/assets/deldot-logo.png'"), 'service worker precaches the DelDOT logo');
assert.strictEqual(EXPECTED_APP_BUILD, '2026.12.83-concrete-cleanup');

function extractFn(src, sig) {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, 'missing ' + sig);
  const b = src.indexOf('{', i);
  let depth = 0;
  for (let j = b; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') {
      depth--;
      if (depth === 0) return src.slice(i, j + 1);
    }
  }
  throw new Error('unclosed ' + sig);
}

function mockJsPDF(opts) {
  opts = opts || {};
  const landscape = opts.orientation === 'landscape';
  const pageW = landscape ? 11 : 8.5;
  const rec = {
    rects: [],
    images: [],
    pages: 1,
    texts: [],
  };
  const doc = {
    _rec: rec,
    internal: { pageSize: { getWidth: () => pageW, getHeight: () => (landscape ? 8.5 : 11) } },
    setFont() { return doc; },
    setFontSize() { return doc; },
    setTextColor() { return doc; },
    setDrawColor() { return doc; },
    setFillColor() { return doc; },
    setLineWidth() { return doc; },
    splitTextToSize(text) { return [String(text == null ? '' : text)]; },
    text(value) { rec.texts.push(Array.isArray(value) ? value.join(' ') : String(value)); return doc; },
    line() { return doc; },
    rect(x, y, w, h, style) { rec.rects.push({ x, y, w, h, style, page: rec.pages }); return doc; },
    addPage() { rec.pages += 1; return doc; },
    addImage(data, fmt, x, y, w, h) {
      rec.images.push({ data, fmt, x, y, w, h, page: rec.pages });
      return doc;
    },
    save() { return doc; },
    output() { return ''; },
  };
  return doc;
}

function loadApp(extras) {
  extras = extras || {};
  const docs = [];
  const context = {
    console,
    crypto: { randomUUID: () => '11111111-1111-4111-8111-111111111111' },
    document: { getElementById: () => null, createElement: () => ({}) },
    navigator: { userAgent: 'node' },
    fetch: extras.fetch,
    FileReader: extras.FileReader,
    Image: extras.Image,
    Blob: function Blob() {},
  };
  context.window = context;
  context.self = context;
  context.jspdf = {
    jsPDF: function (opts) {
      const doc = mockJsPDF(opts);
      docs.push(doc);
      return doc;
    },
  };
  vm.createContext(context);
  // Step 10: agency values (logo path, names) come from config/tenant.js, loaded first like the page does.
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'config/tenant.js'), 'utf8'), context);
  vm.runInContext(app, context);
  context._docs = docs;
  return context;
}

const sample = {
  date: '2026-12-15',
  nextDue: '2028-12-15',
  lastInspection: '2026-12-15',
  inspector: 'A. Tech',
  verifiedBy: 'A. Tech',
  approvedBy: '',
  approvedDate: '',
  signature: '',
  instrument: 'Mitutoyo 6in',
  serialNumber: 'CAL-100',
  previous: '2025-12-15',
  reason: 'Annual verification',
  remarks: '',
  notes: '',
  caliper: 'Mitutoyo',
  measureDiameter: '63',
  thermometer: 'T-12',
  rows: {
    zero: { g1: '0.000', m1: '0.000', pf: 'P' },
    block: { g1: '1.000', m1: '1.001', pf: 'P' },
    s75: { serial: 'S1', opening: '75.1', deviation: '0.1', pf: 'P', initials: 'AT', date: '2026-12-15' },
    h1: { stem: '168', bulb: '31', dia: '8.5', pf: 'P' },
    h2: { stem: '170', bulb: '30', dia: '8.4', pf: 'P' },
    r1: { serial: 'UW-1', tAvg: '6.2', tMax: '6.3', wAvg: '90', wMax: '91', visual: 'OK', initials: 'AT', date: '2026-12-15', number: 'P-1', empty: '120.1', filled: '170.4', t20: 'P', accept: 'P', size: '0.5', emptyGlass: '12.40', filledGlass: '43.55', tempF: '70', waterUnitWt: '62.301', factor: '0.5' },
  },
};

function laspSample() {
  const rows = {};
  for (let i = 1; i <= 12; i++) {
    rows['b' + i] = { weight: String(400 + i), pf: 'P' };
  }
  return {
    reason: '24-month verification',
    balance: 'B-12',
    previous: '2024-12-15',
    inspector: 'A. Tech',
    rows: rows,
  };
}

const customSession = {
  title: 'Custom verification',
  templateName: 'Custom',
  footer: 'Lab form',
  fields: [
    { id: 'd', type: 'date', label: 'Date' },
    { id: 'n', type: 'date', label: 'Next Due' },
    { id: 'a', type: 'text', label: 'Approved By' },
    { id: 'ad', type: 'date', label: 'Date Approved' },
    { id: 'log', type: 'table', label: 'Log', columns: [{ id: 'u', label: 'Unit' }, { id: 'r', label: 'Result' }] },
    { id: 'notes', type: 'longtext', label: 'Notes' },
  ],
  values: { d: '2026-12-15', n: '2028-12-15', a: '', ad: '', log: [{ u: '1', r: 'P' }], notes: '' },
};

function tampSample() {
  return {
    calipers: 'CAL-7',
    rowOrder: ['r1', 'r2'],
    rows: {
      r1: { serial: 'TR-01', diameter: '15.9', length: '600', initials: 'AT', pf: 'P' },
      r2: { serial: 'TR-02', diameter: '16.1', length: '601', initials: 'AT', pf: 'P' },
    },
  };
}

function writeAll(ctx) {
  ctx.r18_writeCaliperPdf(Object.assign({}, sample));
  ctx.r18_writeSievePdf(Object.assign({}, sample));
  ctx.r18_writeGroovePdf(Object.assign({}, sample));
  ctx.r18_writeHydroPdf(Object.assign({}, sample));
  ctx.r18_writeGlassPdf(Object.assign({}, sample));
  ctx.r18_writePycPdf(Object.assign({}, sample));
  ctx.r18_writeUnitWtPdf(Object.assign({}, sample));
  ctx.r18_writeLaPdf(Object.assign({}, sample, {
    calipers: 'C-1',
    tape: 'T-4',
    rows: {
      level: { measure: 'OK' },
      wall: { measure: '13.0' },
      opening: { measure: '152' },
      diameter: { measure: '711' },
      length: { measure: '508' },
      shelf: { measure: '89' },
      circ: { measure: '128' },
      revs: { measure: '155' },
    },
  }));
  ctx.r18_writeLaSpheresPdf(Object.assign({}, sample, laspSample()));
  ctx.r18_writeTampPdf(Object.assign({}, sample, tampSample()));
  ctx.r18_writeShakerPdf(Object.assign({}, sample));
  ctx.r18_writeAggShakerPdf(Object.assign({}, sample));
  ctx.r18_writeOvenPdf(Object.assign({}, sample));
  ctx.r18_writeConePdf(Object.assign({}, sample));
  ctx.r18_writeCustomPdf(customSession);
}

function assertTableRects(doc, label) {
  const rec = doc._rec;
  assert.ok(rec.rects.length > 0, label + ' drew rects');
  rec.rects.forEach((r, i) => {
    assert.ok(r.style === 'S' || r.style === 'FD', label + ' rect ' + i + ' style was ' + r.style);
  });
  assert.ok(rec.rects.some(r => r.style === 'FD'), label + ' has gray header fill');
  assert.ok(rec.rects.some(r => r.style === 'S'), label + ' has stroke-only body/note cells');
}

{
  const ctx = loadApp();
  ctx.r18PdfSetLogoCache('data:image/png;base64,AAA', { w: 0.7, h: 0.7 });
  writeAll(ctx);
  assert.strictEqual(ctx._docs.length, 15, 'fifteen PDFs');
  const names = ['caliper', 'sieve', 'groove', 'hydro', 'glass', 'pyc', 'unitwt', 'la', 'laspheres', 'tamp', 'shaker', 'agg', 'oven', 'cone', 'custom'];
  ctx._docs.forEach((doc, i) => {
    assertTableRects(doc, names[i]);
    const page1 = doc._rec.images.filter(im => im.page === 1);
    assert.strictEqual(page1.length, 1, names[i] + ' addImage once on page 1');
    assert.strictEqual(page1[0].fmt, 'PNG');
    assert.strictEqual(page1[0].x, 0.5);
    assert.strictEqual(page1[0].y, 0.35);
  });
}

{
  const ctx = loadApp();
  ctx.r18PdfResetLogoCache();
  ctx.r18PdfSetLogoCache(null);
  writeAll(ctx);
  ctx._docs.forEach((doc, i) => {
    assert.strictEqual(doc._rec.images.length, 0, 'no addImage when logo missing (' + i + ')');
    assertTableRects(doc, 'nologo-' + i);
  });
}

(async () => {
  function FileReader() {}
  FileReader.prototype.readAsDataURL = function () {
    this.result = 'data:image/png;base64,abc';
    this.onload();
  };
  const ctx = loadApp({
    fetch: async () => ({ ok: true, blob: async () => ({}) }),
    FileReader,
  });
  const url = await ctx.r18PdfLoadLogo();
  assert.strictEqual(url, 'data:image/png;base64,abc');
  ctx.r18_writeHydroPdf(Object.assign({}, sample));
  assert.strictEqual(ctx._docs[0]._rec.images.length, 1);

  const fail = loadApp({
    fetch: async () => ({ ok: false }),
    FileReader,
  });
  fail.r18PdfResetLogoCache();
  const missing = await fail.r18PdfLoadLogo();
  assert.strictEqual(missing, null);
  fail.r18_writeHydroPdf(Object.assign({}, sample));
  assert.strictEqual(fail._docs[0]._rec.images.length, 0);
  assertTableRects(fail._docs[0], 'hydro-offline');

  const hydroText = ctx._docs[0]._rec.texts.join('\n');
  assert.ok(hydroText.indexOf('12/15/2026') >= 0, 'DATE prints MM/DD/YYYY');
  assert.ok(hydroText.indexOf('12/15/2028') >= 0, 'NEXT DUE prints MM/DD/YYYY');
  assert.ok(hydroText.indexOf('2028-12-15') < 0, 'NEXT DUE is not ISO');

  const hydroFn = extractFn(app, 'function writeHydroPdf(data)');
  assert.ok(hydroFn.includes('r18PdfTable('));
  assert.ok(hydroFn.includes('R18_PDF_MIN_LOG_ROWS'));

  const unitwt = loadApp();
  unitwt.r18PdfSetLogoCache('data:image/png;base64,AAA', { w: 0.7, h: 0.7 });
  unitwt.r18_writeUnitWtPdf(Object.assign({}, sample, {
    approvedBy: '',
    approvedDate: '',
    signature: '',
    date: '2026-12-15',
    nextDue: '2027-12-15',
  }));
  const uwDoc = unitwt._docs[0];
  assertTableRects(uwDoc, 'unitwt-dedicated');
  const uwPage1 = uwDoc._rec.images.filter(im => im.page === 1);
  assert.strictEqual(uwPage1.length, 1, 'unitwt logo on page 1');
  assert.strictEqual(uwPage1[0].fmt, 'PNG');
  assert.strictEqual(uwPage1[0].x, 0.5);
  assert.strictEqual(uwPage1[0].y, 0.35);
  const uwText = uwDoc._rec.texts.join('\n');
  assert.ok(uwText.indexOf('12/15/2026') >= 0, 'unitwt DATE prints MM/DD/YYYY');
  assert.ok(uwText.indexOf('12/15/2027') >= 0, 'unitwt NEXT DUE prints MM/DD/YYYY');
  assert.ok(uwText.indexOf('2026-12-15') < 0, 'unitwt date is not ISO');
  assert.ok(uwText.indexOf('2027-12-15') < 0, 'unitwt next due is not ISO');
  ['62.336', '62.326', '62.301', '62.274', '62.261', '62.216', '62.166'].forEach(v => {
    assert.ok(uwText.indexOf(v) >= 0, 'density table includes ' + v);
  });
  ['60', '65', '70', '73.4', '75', '80', '85'].forEach(v => {
    assert.ok(uwText.indexOf(v) >= 0, 'density table includes temp ' + v);
  });
  const strokeRows = uwDoc._rec.rects.filter(r => r.style === 'S');
  assert.ok(strokeRows.length >= 8, 'unitwt pads log to at least 8 stroke rows, got ' + strokeRows.length);
  uwDoc._rec.rects.forEach((r, i) => {
    assert.ok(r.style === 'S' || r.style === 'FD', 'unitwt rect ' + i + ' style was ' + r.style);
    assert.ok(r.style !== 'F', 'unitwt rect ' + i + ' must not be fill-only');
  });

  const unitwtFn = extractFn(app, 'function writeUnitWtPdf(data)');
  assert.ok(unitwtFn.includes('r18PdfTable('));
  assert.ok(unitwtFn.includes('R18_PDF_MIN_LOG_ROWS'));
  assert.ok(unitwtFn.includes('r18PdfPadRows('));
  assert.ok(unitwtFn.includes('r18PdfResetStroke('));

  const la = loadApp();
  la.r18PdfSetLogoCache('data:image/png;base64,AAA', { w: 0.7, h: 0.7 });
  la.r18_writeLaPdf(Object.assign({}, sample, {
    approvedBy: '',
    approvedDate: '',
    signature: '',
    date: '2026-12-15',
    nextDue: '2028-12-15',
    calipers: 'C-1',
    tape: 'T-4',
    rows: {
      level: { measure: 'OK' },
      wall: { measure: '13.0' },
      opening: { measure: '152' },
      diameter: { measure: '711' },
      length: { measure: '508' },
      shelf: { measure: '89' },
      circ: { measure: '128' },
      revs: { measure: '155' },
    },
  }));
  const laDoc = la._docs[0];
  assertTableRects(laDoc, 'la-dedicated');
  const laPage1 = laDoc._rec.images.filter(im => im.page === 1);
  assert.strictEqual(laPage1.length, 1, 'la logo on page 1');
  assert.strictEqual(laPage1[0].fmt, 'PNG');
  assert.strictEqual(laPage1[0].x, 0.5);
  assert.strictEqual(laPage1[0].y, 0.35);
  const laText = laDoc._rec.texts.join('\n');
  assert.ok(laText.indexOf('12/15/2026') >= 0, 'la DATE prints MM/DD/YYYY');
  assert.ok(laText.indexOf('12/15/2028') >= 0, 'la NEXT DUE prints MM/DD/YYYY');
  assert.ok(laText.indexOf('2026-12-15') < 0, 'la date is not ISO');
  assert.ok(laText.indexOf('2028-12-15') < 0, 'la next due is not ISO');
  ['Min 12.7 mm', '152 +/- 2 mm', '711 +/- 5 mm', '508 +/- 5 mm', '89 +/- 2 mm', 'Min 127 cm', '150-165', 'Horizontal Level'].forEach(v => {
    assert.ok(laText.indexOf(v) >= 0, 'la log includes spec ' + v);
  });
  laDoc._rec.rects.forEach((r, i) => {
    assert.ok(r.style === 'S' || r.style === 'FD', 'la rect ' + i + ' style was ' + r.style);
    assert.ok(r.style !== 'F', 'la rect ' + i + ' must not be fill-only');
  });
  const laFn = extractFn(app, 'function writeLaPdf(data)');
  assert.ok(laFn.includes('r18PdfTable('));
  assert.ok(laFn.includes('r18PdfResetStroke('));

  const lasp = loadApp();
  lasp.r18PdfSetLogoCache('data:image/png;base64,AAA', { w: 0.7, h: 0.7 });
  lasp.r18_writeLaSpheresPdf(Object.assign({}, sample, laspSample(), {
    approvedBy: '',
    approvedDate: '',
    signature: '',
    date: '2026-12-15',
    nextDue: '2028-12-15',
  }));
  const laspDoc = lasp._docs[0];
  assertTableRects(laspDoc, 'laspheres-dedicated');
  const laspPage1 = laspDoc._rec.images.filter(im => im.page === 1);
  assert.strictEqual(laspPage1.length, 1, 'laspheres logo on page 1');
  assert.strictEqual(laspPage1[0].fmt, 'PNG');
  assert.strictEqual(laspPage1[0].x, 0.5);
  assert.strictEqual(laspPage1[0].y, 0.35);
  const laspText = laspDoc._rec.texts.join('\n');
  assert.ok(laspText.indexOf('12/15/2026') >= 0, 'laspheres DATE prints MM/DD/YYYY');
  assert.ok(laspText.indexOf('12/15/2028') >= 0, 'laspheres NEXT DUE prints MM/DD/YYYY');
  assert.ok(laspText.indexOf('12/15/2024') >= 0, 'laspheres PREVIOUS prints MM/DD/YYYY');
  assert.ok(laspText.indexOf('2026-12-15') < 0, 'laspheres date is not ISO');
  assert.ok(laspText.indexOf('2028-12-15') < 0, 'laspheres next due is not ISO');
  assert.ok(laspText.indexOf('2024-12-15') < 0, 'laspheres previous is not ISO');
  assert.ok(laspText.indexOf('390-445') >= 0, 'laspheres includes 390-445 g criteria');
  for (let i = 1; i <= 12; i++) {
    assert.ok(laspText.indexOf('Steel Ball ' + i) >= 0, 'laspheres log includes Steel Ball ' + i);
  }
  laspDoc._rec.rects.forEach((r, i) => {
    assert.ok(r.style === 'S' || r.style === 'FD', 'laspheres rect ' + i + ' style was ' + r.style);
    assert.ok(r.style !== 'F', 'laspheres rect ' + i + ' must not be fill-only');
  });
  const laspFn = extractFn(app, 'function writeLaSpheresPdf(data)');
  assert.ok(laspFn.includes('r18PdfTable('));
  assert.ok(laspFn.includes('r18PdfResetStroke('));

  const tamp = loadApp();
  tamp.r18PdfSetLogoCache('data:image/png;base64,AAA', { w: 0.7, h: 0.7 });
  tamp.r18_writeTampPdf(Object.assign({}, sample, tampSample(), {
    approvedBy: '',
    approvedDate: '',
    signature: '',
    date: '2026-12-15',
    nextDue: '2027-12-15',
  }));
  const tampDoc = tamp._docs[0];
  assertTableRects(tampDoc, 'tamp-dedicated');
  const tampPage1 = tampDoc._rec.images.filter(im => im.page === 1);
  assert.strictEqual(tampPage1.length, 1, 'tamp logo on page 1');
  assert.strictEqual(tampPage1[0].fmt, 'PNG');
  assert.strictEqual(tampPage1[0].x, 0.5);
  assert.strictEqual(tampPage1[0].y, 0.35);
  const tampText = tampDoc._rec.texts.join('\n');
  assert.ok(tampText.indexOf('12/15/2026') >= 0, 'tamp DATE prints MM/DD/YYYY');
  assert.ok(tampText.indexOf('12/15/2027') >= 0, 'tamp NEXT DUE prints MM/DD/YYYY');
  assert.ok(tampText.indexOf('2026-12-15') < 0, 'tamp date is not ISO');
  assert.ok(tampText.indexOf('2027-12-15') < 0, 'tamp next due is not ISO');
  ['Tamping Rod Verification Form (AASHTO T 19)', 'Annual Verification of Tamping Rods', 'Serial Number', 'Diameter, 16mm', 'Length, 600mm', 'Initials', 'Pass/Fail', 'TR-01', 'CAL-7'].forEach(v => {
    assert.ok(tampText.indexOf(v) >= 0, 'tamp prints ' + v);
  });
  const tampPlain = tamp.pdfSafe ? tampText : tampText;
  assert.ok(/16 mm (\u00b1|\+\/-) 0\.5 mm/.test(tampPlain), 'tamp prints the 16 mm diameter tolerance');
  assert.ok(/600 mm (\u00b1|\+\/-) 2 mm/.test(tampPlain), 'tamp prints the 600 mm length tolerance');
  const tampStroke = tampDoc._rec.rects.filter(r => r.style === 'S');
  assert.ok(tampStroke.length >= 8, 'tamp pads log to at least 8 stroke rows, got ' + tampStroke.length);
  tampDoc._rec.rects.forEach((r, i) => {
    assert.ok(r.style === 'S' || r.style === 'FD', 'tamp rect ' + i + ' style was ' + r.style);
    assert.ok(r.style !== 'F', 'tamp rect ' + i + ' must not be fill-only');
  });
  const tampFn = extractFn(app, 'function writeTampPdf(data)');
  assert.ok(tampFn.includes('r18PdfTable('));
  assert.ok(tampFn.includes('R18_PDF_MIN_LOG_ROWS'));
  assert.ok(tampFn.includes('r18PdfPadRows('));
  assert.ok(tampFn.includes('r18PdfResetStroke('));

  const m = {};
  vm.runInNewContext(['procedureUsesTampingRodForm', 'procedureUsesLaSpheresForm', 'procedureUsesLaForm', 'procedureUsesUnitWtForm', 'procedureUsesCaliperForm', 'tampRowStarted', 'tampFilledRows', 'tampCompleteError', 'tampResult']
    .map(name => extractFn(app, 'function ' + name + '(')).join('\n') + '\nObject.assign(m, { procedureUsesTampingRodForm, procedureUsesLaSpheresForm, procedureUsesLaForm, procedureUsesUnitWtForm, procedureUsesCaliperForm, tampCompleteError, tampResult });', { m: m });
  assert.ok(app.includes("const TAMP_FORM_ID = 'tamping_rod_verification';"), 'TAMP_FORM_ID');
  const eqOf = (name) => ({ name: name, nickname: '', modelNumber: '' });
  ['Tamping Rod', 'Tamping rod #3', 'Tamp Rod 16mm'].forEach(name => {
    assert.ok(m.procedureUsesTampingRodForm(eqOf(name), { name: 'Annual verification' }), name + ' opens the tamping rod sheet');
    assert.ok(!m.procedureUsesLaForm(eqOf(name), { name: 'Annual verification' }), name + ' does not open LA');
    assert.ok(!m.procedureUsesLaSpheresForm(eqOf(name), { name: 'Annual verification' }), name + ' does not open spheres');
    assert.ok(!m.procedureUsesUnitWtForm(eqOf(name), { name: 'Annual verification' }), name + ' does not open unit weight');
    assert.ok(!m.procedureUsesCaliperForm(eqOf(name), { name: 'Annual verification' }), name + ' does not open caliper');
  });
  ['Digital Caliper', 'LA Abrasion Machine', 'LA Abrasion Steel Spheres', 'Unit Weight Measure'].forEach(name => {
    assert.ok(!m.procedureUsesTampingRodForm(eqOf(name), { name: 'Annual verification' }), name + ' does not open the tamping rod sheet');
  });
  assert.ok(/def\.formKey === TAMP_FORM_ID\b/.test(extractFn(app, 'function isDedicatedSheetDef(')), 'tamping rod sheet is dedicated');
  const filled = { inspector: 'A', date: '2026-12-15', nextDue: '2027-12-15', rowOrder: ['r1', 'r2'], rows: { r1: { serial: 'TR-1', pf: 'P' }, r2: { serial: '', diameter: '', length: '', initials: '', pf: '' } } };
  assert.strictEqual(m.tampCompleteError(filled), '');
  assert.strictEqual(m.tampResult(filled), 'pass');
  assert.ok(m.tampCompleteError(Object.assign({}, filled, { rows: { r1: { serial: '', diameter: '16' } } })), 'filled row needs a serial');
  assert.ok(m.tampCompleteError(Object.assign({}, filled, { rows: { r1: { serial: 'TR-1', pf: '' } } })), 'filled row needs pass/fail');
  assert.ok(m.tampCompleteError(Object.assign({}, filled, { rows: { r1: {} }, rowOrder: ['r1'] })), 'needs one filled row');
  assert.ok(m.tampCompleteError(Object.assign({}, filled, { nextDue: '' })), 'needs next due');
  assert.strictEqual(m.tampResult(Object.assign({}, filled, { rows: { r1: { serial: 'TR-1', pf: 'P' }, r2: { serial: 'TR-2', pf: 'F' } } })), 'fail');


  // ---------- batch 2: mechanical shaker, oven, cone & tamper ----------
  const lsSample = {
    shaker: {
      date: '2026-12-15', nextDue: '2027-12-15', previous: '2025-12-15', inspector: 'A. Tech', approvedBy: '', approvedDate: '', signature: '',
      minutes: '12', action: 'None', calEquipment: 'Mechanical Shaker', shakerSerial: 'TS1-22600', notes: '',
      rowsOrder: ['r1', 'r2'],
      rows: { r1: { sieveSerial: 'S-12', sieveSize: '3/8 in', passing: '4.2', total: '5000' }, r2: { sieveSerial: 'S-13', sieveSize: 'No. 4', passing: '30', total: '5000' } },
    },
    agg: {
      date: '2026-12-15', nextDue: '2027-12-15', previous: '2025-12-15', inspector: 'A. Tech', approvedBy: '', approvedDate: '', signature: '',
      minutes: '10', action: 'None', calEquipment: 'Mechanical Shaker', shakerSerial: 'TS1-22600', notes: '',
      rowsOrder: ['r1', 'r2'],
      rows: { r1: { sieveSerial: 'AMRL', sieveSize: '1/2"', passing: '8.5', total: '2638.5' }, r2: { sieveSerial: 'AMRL', sieveSize: '#4', passing: '2.5', total: '603.9' } },
    },
    oven: {
      date: '2026-12-15', nextDue: '2027-12-15', lastDone: '2025-12-15', inspector: 'A. Tech', approvedBy: '', approvedDate: '', signature: '',
      thermometerNo: 'TH-4350', notes: '',
      rowsOrder: ['r1', 'r2'],
      rows: { r1: { ovenNo: '750F', reading: '110.5', setting: '110', time: '60', pf: 'P' }, r2: { ovenNo: 'OV-720F', reading: '116', setting: '110', time: '60', pf: 'F' } },
    },
    cone: {
      date: '2026-12-15', nextDue: '2028-12-15', previous: '2024-12-15', inspector: 'A. Tech', approvedBy: '', approvedDate: '', signature: '',
      reason: 'Biennial', balance: 'B942439429', caliper: '96290355', moldSerial: 'M-1', tamperSerial: 'T-1', notes: '',
      moldsOrder: ['r1'], molds: { r1: { moldNo: 'M-1', top: '40.1', base: '89.8', side: '0.9', pf: 'P' } },
      tampersOrder: ['r1'], tampers: { r1: { tamperNo: 'T-1', wt: '339.6', face: '25.0', pf: 'P' } },
    },
  };
  const lsExpect = {
    shaker: { fn: 'r18_writeShakerPdf', dates: ['12/15/2026', '12/15/2027', '12/15/2025'], iso: ['2026-12-15', '2027-12-15', '2025-12-15'],
      texts: ['Mechanical Shaker (Thoroughness) Verification Procedure', 'AASHTO T 27', 'Equipment Calibration Record', 'Cover/Serial No.', 'Sieve Size', '(B) Weight Passing Hand Shaking', '(A) Total Wt.', 'AASHTO 0.5% Max (B/A)x100', '0.08', '0.60', 'Calibration Equipment', 'Mechanical Shaker', 'Serial Number', 'TS1-22600', 'Minutes Shaken', '12 Months', 'Calibrated By', 'not more than 0.5% by weight', 'Set of 8" sieves 1 1/2" to No. 200', 'Balance, readable to 0.1 g, 20,000 g capacity'] },
    agg: { fn: 'r18_writeAggShakerPdf', dates: ['12/15/2026', '12/15/2027', '12/15/2025'], iso: ['2026-12-15', '2027-12-15', '2025-12-15'],
      texts: ['Mechanical Shaker (Thoroughness) Verification Procedure', 'AASHTO T 27', 'Equipment Calibration Record', 'Sieve Serial No.', 'Sieve Size', '(B) Weight Passing, Hand Shaking', '(A) Total Wt.', 'AASHTO 0.5% Max (B/A) 100', '0.32', '0.41', 'Calibration Equipment', 'Mechanical Shaker', 'Mechanical Shaker Serial Number', 'TS1-22600', 'Minutes Shaken', '12 Months', 'Calibrated By', 'Remove a Gilson screen from the shaker.', 'Set of Gilson screens', 'Coarse & Fine Screen Shakers', 'mechanical shakers.'] },
    oven: { fn: 'r18_writeOvenPdf', dates: ['12/15/2026', '12/15/2027', '12/15/2025'], iso: ['2026-12-15', '2027-12-15', '2025-12-15'],
      texts: ['Oven Temperature Verification Form', 'Annual Verification of Oven Temperature', 'Oven #', 'Thermometer Reading (deg C)', 'Oven Setting (deg C)', 'Test Time (min)', 'Pass/Fail', '+/-3 deg C of the specified setting', 'TH-4350', 'Use a sand bath to ensure consistent temperature measurement.'] },
    cone: { fn: 'r18_writeConePdf', dates: ['12/15/2026', '12/15/2028', '12/15/2024'], iso: ['2026-12-15', '2028-12-15', '2024-12-15'],
      texts: ['Conical Mold and Tamper Verification', 'Mold No.', 'Top 40+/-3mm', 'Base 90+/-3mm', 'Side min .8mm', 'Tamper No.', 'Wt, 340+/-15g', 'Face dia, 25+/-3mm', 'Verify every 24 months or when put into service.', 'Weigh the tamper +/- 0.1g.', 'MOLD&TAMP2.DOC', 'Verified By', 'Biennial'] },
  };
  Object.keys(lsSample).forEach(name => {
    const ctx = loadApp();
    ctx.r18PdfSetLogoCache('data:image/png;base64,AAA', { w: 0.7, h: 0.7 });
    ctx[lsExpect[name].fn](Object.assign({}, lsSample[name]));
    const doc = ctx._docs[0];
    assertTableRects(doc, name + '-dedicated');
    const page1 = doc._rec.images.filter(im => im.page === 1);
    assert.strictEqual(page1.length, 1, name + ' logo once on page 1');
    assert.strictEqual(page1[0].fmt, 'PNG');
    assert.strictEqual(page1[0].x, 0.5);
    assert.strictEqual(page1[0].y, 0.35);
    const text = doc._rec.texts.join('\n');
    lsExpect[name].dates.forEach(d => assert.ok(text.indexOf(d) >= 0, name + ' prints date ' + d));
    lsExpect[name].iso.forEach(d => assert.ok(text.indexOf(d) < 0, name + ' does not print ISO ' + d));
    lsExpect[name].texts.forEach(v => assert.ok(text.indexOf(v) >= 0, name + ' prints ' + v));
    if (name === 'agg') {
      // The aggregate (Gilson) shaker holds Gilson screens, not 8" sieves.
      ['Set of Gilson screens', 'Remove a Gilson screen from the shaker.', 'into a 8" diameter sieve'].forEach(v => assert.ok(text.indexOf(v) >= 0, 'agg shaker prints ' + v));
      assert.ok(text.indexOf('Set of 8" sieves') < 0, 'agg shaker does not list a set of 8" sieves');
      assert.ok(text.indexOf('if it is a Gilson') < 0, 'agg shaker step 2 names the Gilson screen');
    }
    if (name === 'shaker') {
      // The mechanical shaker thoroughness sheet keeps its DelDOT 8" sieve wording.
      ['Set of 8" sieves', 'Remove a screen from the shaker if it is a Gilson.'].forEach(v => assert.ok(text.indexOf(v) >= 0, 'mechanical shaker keeps ' + v));
      assert.ok(text.indexOf('Gilson screens') < 0, 'mechanical shaker sheet is not changed to Gilson screens');
    }
    const stroke = doc._rec.rects.filter(r => r.style === 'S');
    assert.ok(stroke.length >= 8, name + ' pads the log to at least 8 stroke rows, got ' + stroke.length);
    doc._rec.rects.forEach((r, i) => assert.ok(r.style === 'S' || r.style === 'FD', name + ' rect ' + i + ' style was ' + r.style));
  });
  const lsFn = extractFn(app, 'function r18LsWritePdf(cfg, data)');
  ['r18PdfBegin(', 'r18PdfTable(', 'R18_PDF_MIN_LOG_ROWS', 'r18PdfPadRows(', 'r18PdfResetStroke(', 'r18PdfSignatureBlock(', 'r18PdfDate('].forEach(v => assert.ok(lsFn.includes(v), 'r18LsWritePdf uses ' + v));
  [['writeShakerPdf', 'shk'], ['writeAggShakerPdf', 'agg'], ['writeOvenPdf', 'oven'], ['writeConePdf', 'cone']].forEach(([fn, key]) => {
    assert.ok(extractFn(app, 'function ' + fn + '(data)').includes("r18LsWritePdf(R18_LS." + key + ', data)'), fn + ' uses the shared writer');
  });
  ["const SHAKER_FORM_ID = 'mech_shaker_thoroughness';", "const AGG_SHAKER_FORM_ID = 'agg_shaker_verification';", "const OVEN_FORM_ID = 'oven_temperature_verification';", "const CONE_FORM_ID = 'cone_tamper_verification';"].forEach(v => assert.ok(app.includes(v), v));
  const shakerFn = extractFn(app, 'function procedureUsesShakerForm(');
  assert.ok(/mech\(anical\)\?\\s\*shakers\?/.test(shakerFn), 'shaker matcher is mechanical shakers');
  assert.ok(!/SHAKER_ID_RE/.test(shakerFn), 'shaker matcher does not use agg TS1 IDs');
  assert.ok(!/\\bagg/.test(shakerFn), 'shaker matcher does not key off agg');
  const aggFn = extractFn(app, 'function procedureUsesAggShakerForm(');
  assert.ok(/SHAKER_ID_RE/.test(aggFn), 'agg matcher uses the DelDOT TS1 IDs');
  assert.ok(/\\bgilson\\b/.test(aggFn), 'agg matcher keys off Gilson');
  assert.ok(/\\bagg\(regates\?\)\?\\b/.test(aggFn), 'agg matcher keys off agg/aggregate');
  assert.ok(app.includes("opensFor: 'A mechanical shaker'"), 'library card names mechanical shakers');
  assert.ok(app.includes("opensFor: 'An aggregate shaker (Gilson / coarse agg)'"), 'library card names aggregate shakers');
  assert.ok(/SHAKER_FORM_ID \|\| def\.formKey === AGG_SHAKER_FORM_ID \|\| def\.formKey === OVEN_FORM_ID \|\| def\.formKey === CONE_FORM_ID\)\);/.test(extractFn(app, 'function isDedicatedSheetDef(')), 'new sheets are dedicated');
  [['SHAKER', 'Shaker'], ['AGG_SHAKER', 'AggShaker'], ['OVEN', 'Oven'], ['CONE', 'Cone']].forEach(([id, n]) => assert.ok(app.includes('existingDef.formKey === ' + id + '_FORM_ID) return window.r18_edit' + n + 'Sheet();'), 'form builder routes to r18_edit' + n + 'Sheet'));

  // Complete checks and results.
  const chk = loadApp();
  const okShaker = chk.r18_lsCheck('shk', Object.assign({}, lsSample.shaker, { rows: { r1: lsSample.shaker.rows.r1 }, rowsOrder: ['r1'] }));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(okShaker)), { error: '', result: 'pass' });
  assert.strictEqual(chk.r18_lsCheck('shk', lsSample.shaker).result, 'fail', '0.60% > 0.5% fails');
  assert.ok(chk.r18_lsCheck('shk', Object.assign({}, lsSample.shaker, { minutes: '' })).error, 'shaker needs minutes shaken');
  assert.ok(chk.r18_lsCheck('shk', Object.assign({}, lsSample.shaker, { rows: { r1: { sieveSize: '3/8 in', passing: '4' } }, rowsOrder: ['r1'] })).error, 'shaker row needs (A)');
  assert.ok(chk.r18_lsCheck('shk', Object.assign({}, lsSample.shaker, { rows: {}, rowsOrder: [] })).error, 'shaker needs a sieve');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(chk.r18_lsCheck('agg', lsSample.agg))), { error: '', result: 'pass' });
  assert.ok(chk.r18_lsCheck('agg', Object.assign({}, lsSample.agg, { minutes: '' })).error, 'agg shaker needs minutes shaken');
  assert.ok(chk.r18_lsCheck('agg', Object.assign({}, lsSample.agg, { rows: {}, rowsOrder: [] })).error, 'agg shaker needs a sieve');
  assert.strictEqual(chk.r18_lsCheck('agg', Object.assign({}, lsSample.agg, { rows: { r1: { sieveSerial: 'AMRL', sieveSize: '1/2"', passing: '20', total: '1000' } }, rowsOrder: ['r1'] })).result, 'fail', '2.00% > 0.5% fails');
  assert.strictEqual(chk.r18_lsCheck('oven', lsSample.oven).error, '');
  assert.strictEqual(chk.r18_lsCheck('oven', lsSample.oven).result, 'fail');
  assert.ok(/3/.test(chk.r18_lsCheck('oven', Object.assign({}, lsSample.oven, { rows: { r1: { ovenNo: '750F', reading: '116', setting: '110', pf: 'P' } }, rowsOrder: ['r1'] })).error), 'oven P outside +/-3 C is refused');
  assert.ok(chk.r18_lsCheck('oven', Object.assign({}, lsSample.oven, { inspector: '' })).error, 'oven needs the inspector');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(chk.r18_lsCheck('cone', lsSample.cone))), { error: '', result: 'pass' });
  assert.ok(chk.r18_lsCheck('cone', Object.assign({}, lsSample.cone, { tampers: { r1: { tamperNo: 'T-1', wt: '300', face: '25', pf: 'P' } } })).error, 'tamper P outside 340+/-15 g is refused');
  assert.ok(chk.r18_lsCheck('cone', Object.assign({}, lsSample.cone, { molds: { r1: { moldNo: 'M-1', top: '40', base: '90', side: '0.5', pf: 'P' } } })).error, 'mold P under 0.8 mm side is refused');
  assert.strictEqual(chk.r18_lsCheck('cone', Object.assign({}, lsSample.cone, { molds: { r1: { moldNo: 'M-1', pf: 'F' } } })).result, 'fail');
  assert.ok(chk.r18_lsCheck('cone', Object.assign({}, lsSample.cone, { molds: {}, moldsOrder: [], tampers: {}, tampersOrder: [] })).error, 'cone needs a mold or tamper line');

  // Matcher isolation: the first matcher in procedureSheetKind's order decides the sheet when no form is picked.
  const kindFn = extractFn(app, 'function procedureSheetKind(');
  const order = [];
  kindFn.replace(/procedureUses(\w+)Form\(eq, proc\)/g, (m, name) => { if (order.indexOf(name) < 0) order.push(name); return m; });
  const allNames = ['Shaker', 'AggShaker', 'Oven', 'ConeTamper', 'TampingRod', 'LaSpheres', 'La', 'UnitWt', 'Pycnometer', 'Glass', 'Hydrometer', 'Grooving', 'Sieve', 'Caliper'];
  allNames.forEach(n => assert.ok(order.indexOf(n) >= 0, 'complete modal checks ' + n));
  assert.ok(order.indexOf('Shaker') < order.indexOf('AggShaker'), 'mechanical shaker is checked before the aggregate shaker sheet');
  assert.ok(order.indexOf('AggShaker') < order.indexOf('Sieve'), 'aggregate shaker is checked before the sieve sheet');
  const mm = {};
  vm.runInNewContext([extractFn(app, 'function shakerIdKey('), 'const SHAKER_ID_RE = ' + app.match(/const SHAKER_ID_RE = ([^;]+);/)[1] + ';'].concat(allNames.map(n => extractFn(app, 'function procedureUses' + n + 'Form('))).join('\n') + '\n' + allNames.map(n => 'mm.' + n + ' = procedureUses' + n + 'Form;').join('\n'), { mm: mm });
  const proc = { name: 'Annual verification' };
  const first = (eq) => { const hit = order.find(n => mm[n] && mm[n](eq, proc)); return hit || null; };
  const cases = [
    [{ name: 'Mechanical Shaker' }, 'Shaker'],
    [{ name: 'Mech Shaker' }, 'Shaker'],
    [{ name: 'Mechanical Shakers', nickname: 'Lab' }, 'Shaker'],
    [{ name: 'Gilson Mechanical Shaker' }, 'Shaker'],
    [{ name: 'Coarse Aggregate Shaker', refId: 'TS1-22600' }, 'AggShaker'],
    [{ name: 'Gilson', serialNumber: 'ts1 17745' }, 'AggShaker'],
    [{ name: 'Screen Shaker', nickname: 'TS120598' }, 'AggShaker'],
    [{ name: 'Shaker', modelNumber: 'TS1-20598' }, 'AggShaker'],
    [{ name: 'Shaker', assetId: 'TS1 - 17745' }, 'AggShaker'],
    [{ name: 'Coarse Agg Shaker' }, 'AggShaker'],
    [{ name: 'Coarse Aggregate Sieve Shaker' }, 'Sieve'],
    [{ name: 'Fine Aggregate Shaker' }, 'AggShaker'],
    [{ name: 'Fine/Coarse Shaker' }, 'AggShaker'],
    [{ name: 'Soil Shakers', modelNumber: 'Soil Shakers', refId: '25579' }, null],
    [{ name: 'Sieve Shaker' }, 'Sieve'],
    [{ name: 'Shaker', refId: 'TS1-226001' }, null],
    [{ name: 'Shaker', refId: 'TS2-22600' }, null],
    [{ name: 'Oven', modelNumber: '750F', refId: '750F' }, 'Oven'],
    [{ name: 'Drying Oven' }, 'Oven'],
    [{ name: 'Thermometer', modelNumber: 'Partial Imersion Thermometer', refId: '4350' }, null],
    [{ name: 'Oven Thermometer' }, null],
    [{ name: 'Conical Mold and Tamper' }, 'ConeTamper'],
    [{ name: 'Cone & Tamper' }, 'ConeTamper'],
    [{ name: 'SSD Cone' }, 'ConeTamper'],
    [{ name: 'Sand Cone' }, null],
    [{ name: 'Slump Cone' }, null],
    [{ name: 'Tamping Rod' }, 'TampingRod'],
    [{ name: 'LA Abrasion Machine' }, 'La'],
    [{ name: 'LA Abrasion Steel Spheres' }, 'LaSpheres'],
    [{ name: 'Unit Weight Measure' }, 'UnitWt'],
    [{ name: 'Soil Pyc', modelNumber: 'Soil Pycnometer' }, 'Pycnometer'],
    [{ name: 'Glass Plate' }, 'Glass'],
    [{ name: 'Hydrometer', modelNumber: 'Hydrometer' }, 'Hydrometer'],
    [{ name: 'Grooving Tool', modelNumber: 'LL Grooving Tool' }, 'Grooving'],
    [{ name: 'Soil Sieve Nest', modelNumber: 'Upload #1' }, 'Sieve'],
    [{ name: 'Calipers', modelNumber: 'Mit 6" Calipers' }, 'Caliper'],
  ];
  cases.forEach(([eq, want]) => assert.strictEqual(first(eq), want, JSON.stringify(eq) + ' opens ' + want));
  // Strict isolation: the new matchers fire on nothing that belongs to another sheet, and no existing matcher fires on the new sheets' equipment.
  const newNames = ['Shaker', 'AggShaker', 'Oven', 'ConeTamper'];
  cases.forEach(([eq, want]) => {
    newNames.forEach(n => { if (want !== n) assert.ok(!mm[n](eq, proc), n + ' must not match ' + JSON.stringify(eq)); });
    if (newNames.indexOf(want) >= 0) allNames.filter(n => n !== want).forEach(n => assert.ok(!mm[n](eq, proc), n + ' must not match ' + JSON.stringify(eq)));
  });

  // Agg / Gilson / coarse aggregate shakers open the aggregate sheet. Mechanical shakers keep thoroughness.
  const aggCases = [
    [{ name: 'Agg Shaker' }, { name: 'Aggregate Shaker Verification', procedureType: 'check' }, 'AggShaker'],
    [{ name: 'Agg Shaker' }, { name: 'Annual verification' }, 'AggShaker'],
    [{ name: 'Aggregate Shaker' }, { name: 'Annual verification' }, 'AggShaker'],
    [{ name: 'Agg. Shakers' }, { name: 'Annual verification' }, 'AggShaker'],
    [{ name: 'Shaker' }, { name: 'Aggregate Shaker Verification' }, 'AggShaker'],
    [{ name: 'Gilson' }, { name: 'Aggregate shaker check' }, 'AggShaker'],
    [{ name: 'Gilson', refId: 'TS1_22600' }, { name: 'Annual verification' }, 'AggShaker'],
    [{ name: 'Gilson', serialNumber: 'TS1–17745' }, { name: 'Annual verification' }, 'AggShaker'],
    [{ name: 'Gilson', refId: 'ts1/20598' }, { name: 'Annual verification' }, 'AggShaker'],
    [{ name: 'Gilson' }, { name: 'Verify TS1.22600' }, 'AggShaker'],
    [{ name: 'Coarse Aggregate Shaker', refId: 'TS1-22600' }, { name: 'Annual verification' }, 'AggShaker'],
    [{ name: 'Mechanical Shaker' }, { name: 'Annual verification' }, 'Shaker'],
    [{ name: 'Mech Shaker' }, { name: 'Thoroughness check' }, 'Shaker'],
    [{ name: 'Shaker' }, { name: 'Mechanical Shaker Verification' }, 'Shaker'],
    [{ name: 'Gilson' }, { name: 'Mechanical shaker check' }, 'Shaker'],
    [{ name: 'Fine Agg Shaker' }, { name: 'Aggregate Shaker Verification' }, 'AggShaker'],
    [{ name: 'Soil Shakers', refId: '25579' }, { name: 'Aggregate shaker check' }, null],
    [{ name: 'Agg Sieve Shaker' }, { name: 'Annual verification' }, 'Sieve'],
    [{ name: 'Shaker' }, { name: 'Annual verification' }, null],
    [{ name: 'Shaker Timer' }, { name: 'Annual verification' }, null],
    [{ name: 'Agg Balance' }, { name: 'Annual verification' }, null],
    [{ name: 'Gilson', refId: 'TS1_226001' }, { name: 'Annual verification' }, 'AggShaker'],
    [{ name: 'Oven Thermometer' }, { name: 'Annual verification' }, null],
    [{ name: 'Agg Shaker Thermometer' }, { name: 'Annual verification' }, null],
    [{ name: 'Mechanical Shaker Thermometer' }, { name: 'Annual verification' }, null],
  ];
  const firstP = (eq, pr) => order.find(n => mm[n] && mm[n](eq, pr)) || null;
  aggCases.forEach(([eq, pr, want]) => assert.strictEqual(firstP(eq, pr), want, JSON.stringify(eq) + ' / ' + JSON.stringify(pr) + ' opens ' + want));
  const idVm = {};
  vm.runInNewContext([extractFn(app, 'function shakerIdKey('), 'const SHAKER_ID_RE = ' + app.match(/const SHAKER_ID_RE = ([^;]+);/)[1] + ';', extractFn(app, 'function shakerIdFrom('), 'idVm.f = shakerIdFrom;'].join(String.fromCharCode(10)), { idVm });
  assert.strictEqual(idVm.f({ refId: 'TS1_17745' }), 'TS1-17745');
  assert.strictEqual(idVm.f({ serialNumber: 'ts1 20598' }), 'TS1-20598');
  assert.strictEqual(idVm.f({ refId: 'TS1-226001' }), '');

  console.log('r18-pdf-print: ok');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
