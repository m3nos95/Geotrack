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
['writeCaliperPdf', 'writeSievePdf', 'writeGroovePdf', 'writeHydroPdf', 'writeGlassPdf', 'writePycPdf', 'writeUnitWtPdf', 'writeLaPdf', 'writeLaSpheresPdf', 'writeTampPdf', 'writeCustomPdf'].forEach(name => {
  const i = app.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' exists');
  const next = app.indexOf('\nfunction ', i + 10);
  const body = app.slice(i, next > i ? next : i + 8000);
  assert.ok(body.includes('r18PdfTable('), name + ' uses r18PdfTable');
  assert.ok(!/\bpaintRow\b/.test(body), name + ' has no local paintRow');
});
assert.ok(sw.includes("'psa/assets/deldot-logo.png'"), 'service worker precaches the DelDOT logo');
assert.strictEqual(EXPECTED_APP_BUILD, '2026.12.63-r18-tamp');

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
  assert.strictEqual(ctx._docs.length, 11, 'eleven PDFs');
  const names = ['caliper', 'sieve', 'groove', 'hydro', 'glass', 'pyc', 'unitwt', 'la', 'laspheres', 'tamp', 'custom'];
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
  assert.ok(/def\.formKey === TAMP_FORM_ID\)\);/.test(extractFn(app, 'function isDedicatedSheetDef(')), 'tamping rod sheet is dedicated');
  const filled = { inspector: 'A', date: '2026-12-15', nextDue: '2027-12-15', rowOrder: ['r1', 'r2'], rows: { r1: { serial: 'TR-1', pf: 'P' }, r2: { serial: '', diameter: '', length: '', initials: '', pf: '' } } };
  assert.strictEqual(m.tampCompleteError(filled), '');
  assert.strictEqual(m.tampResult(filled), 'pass');
  assert.ok(m.tampCompleteError(Object.assign({}, filled, { rows: { r1: { serial: '', diameter: '16' } } })), 'filled row needs a serial');
  assert.ok(m.tampCompleteError(Object.assign({}, filled, { rows: { r1: { serial: 'TR-1', pf: '' } } })), 'filled row needs pass/fail');
  assert.ok(m.tampCompleteError(Object.assign({}, filled, { rows: { r1: {} }, rowOrder: ['r1'] })), 'needs one filled row');
  assert.ok(m.tampCompleteError(Object.assign({}, filled, { nextDue: '' })), 'needs next due');
  assert.strictEqual(m.tampResult(Object.assign({}, filled, { rows: { r1: { serial: 'TR-1', pf: 'P' }, r2: { serial: 'TR-2', pf: 'F' } } })), 'fail');

  console.log('r18-pdf-print: ok');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
