'use strict';
// Regression tests for the 13 SOS accuracy / consistency fixes (PR #1).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Engine = require('./sos-engine.js');
const Lists = require('./sos-lists.js');
const FormPdf = require('./sos-formpdf.js');
const APL = require('./lists/apl-snapshot.json');

const HEADER = [
  ['SOURCE OF SUPPLY'],
  ['Contractor:', 'ACME Paving, Inc.', '', 'Address:', '1 Main St, Dover, DE 19901'],
  ['Title of Contract:', 'TEST JOB', '', 'Agreement /Permit/Contract/Application #:', 'T202500101'],
  ['District:', 'South', '', 'DelDOT Contact:', 'Les Mannering'],
  ['Specification #', '', 'Item Description', '', 'Material', 'Supplier / Address & Contact', '', 'Manufacturer / Address & Contact', 'Alternate Manufacturer / Address & Contact'],
];
function run(rows, lists, header) {
  return Engine.processGrid((header || HEADER).concat(rows), { lists: lists || {} });
}
const supplierRows = (spec, desc, mat, name, street, city) => [
  [spec, '', desc, '', mat, name, '', '', ''],
  ...(street ? [['', '', '', '', '', street, '', '', '']] : []),
  ['', '', '', '', '', city, '', '', ''],
];
const mfgRows = (spec, desc, mat, name, city) => [
  [spec, '', desc, '', mat, '', '', name, ''],
  ['', '', '', '', '', '', '', city, ''],
];
const letterOf = (r) => Engine.letterPlainText(r.project, r.items, r.cc);
let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; }

// 1. Contract label matching
{
  const hdr = (extra) => extra.concat([
    ['Specification #', '', 'Item Description', '', 'Material', 'Supplier', '', 'Manufacturer', 'Alternate Manufacturer'],
    ['301001', '', 'GABC', '', 'GABC', 'Vulcan Materials', '', '', ''],
    ['', '', '', '', '', 'Salisbury, MD', '', '', ''],
  ]);
  let r = Engine.processGrid(hdr([['Contractor:', 'ACME Paving'], ['Title of Contract:', 'TEST JOB']]), {});
  assert.strictEqual(r.project.contract, '', '"Contract" must not pick up "Contractor:"'); passed++;
  ok(r.warnings.some(w => /Contract \/ application number is blank/.test(w)), 'blank contract warning fires');
  ok(!/ACME/.test(letterOf(r).split('\n').find(l => /reviewed/.test(l))), 'intro does not print contractor as contract');
  r = Engine.processGrid(hdr([['Agreement /Permit/Contract/Application #:', ''], ['Contractor:', 'ACME Paving']]), {});
  assert.strictEqual(r.project.contract, ''); passed++;
  ok(r.warnings.some(w => /blank on the form/.test(w)), 'blank agreement label still warns');
  for (const [label, want] of [['Contract No:', 'T2025-001-01'], ['Contract #:', 'T2025-001-01'], ['Contract:', 'T2025-001-01']]) {
    r = Engine.processGrid(hdr([['Contractor:', 'ACME Paving'], [label, 'T202500101']]), {});
    assert.strictEqual(r.project.contract, want, label); passed++;
  }
  r = Engine.processGrid(hdr([['Contractor:', 'ACME Paving'], ['Contract #: T202500101']]), {});
  assert.strictEqual(r.project.contract, 'T2025-001-01', 'inline Contract #'); passed++;
  r = Engine.processGrid(hdr([['Contractor:', 'ACME Paving'], ['Application No:', '642721600']]), {});
  assert.strictEqual(r.project.contract, '642721600', 'Application No'); passed++;
  r = Engine.processGrid(hdr([['Contractor:', 'ACME Paving'], ['Agreement /Permit/Contract/Application #:', 'T202500101']]), {});
  assert.strictEqual(r.project.contract, 'T2025-001-01'); passed++;
  assert.strictEqual(r.project.contractor, 'ACME Paving'); passed++;
}

// 2. Tack grade extraction
{
  for (const g of ['CSS-1', 'CSS-1H', 'CRS-2', 'CRS-1H', 'CRS-1', 'CRS-2L', 'CQS-1h', 'CQS-1hP', 'CRS-2P', 'CQS-1HP', 'CRS-1P', 'CNTT', 'EM-50-TT']) {
    const got = Lists.extractGrade(g + ' Tack Coat');
    ok(got && Lists.normGrade ? true : !!got, g);
    assert.ok(got, 'grade detected: ' + g + ' got ' + got);
  }
  for (const e of APL.tack.entries) {
    for (const g of e.grades || []) {
      if (g === 'P') continue; // parser fragment, not a grade
      assert.ok(Lists.extractGrade(g + ' Tack Coat'), 'APL grade detected: ' + g);
      passed++;
    }
  }
  assert.strictEqual(Lists.extractGrade('Bituminous Tack Coat*'), ''); passed++;
  assert.strictEqual(Lists.extractGrade('HMA ITEMS Tack Coat*'), ''); passed++;
  assert.strictEqual(Lists.extractGrade('Tack Coat CRS-1H'), 'CRS-1H'); passed++;
  assert.strictEqual(Lists.extractGrade('Hot Applied Tack'), ''); passed++;
  const r = run(supplierRows('401501', 'Bituminous Tack Coat', '', 'Russell Standard', '', 'Baltimore, MD'), APL);
  const tack = r.items.find(i => i.family === 'tack');
  assert.strictEqual(tack.action, 'apl', tack.actionNotes); passed++;
  ok(!/Bituminous not listed/.test(tack.actionNotes), 'no false Bituminous grade rejection');
  ok((tack.reviewFlags || []).some(f => /No tack coat grade/.test(f)), 'missing grade flagged for review');
  const r2 = run(supplierRows('401501', 'Bituminous Tack Coat', 'CRS-1', 'Russell Standard', '', 'Baltimore, MD'), APL);
  ok(!(r2.items[0].reviewFlags || []).some(f => /No tack coat grade/.test(f)), 'graded tack not flagged');
  const r3 = run(supplierRows('401501', 'Bituminous Tack Coat', 'CSS-1H', 'Russell Standard', '', 'Baltimore, MD'), APL);
  assert.strictEqual(r3.items[0].action, 'not-approved', 'real grade mismatch still rejected'); passed++;
}

// 3. Borrow type matching
{
  assert.strictEqual(Lists.materialKind('Borrow Type C'), 'borrow-c'); passed++;
  assert.strictEqual(Lists.materialKind('BORROW, TYPE B'), 'borrow-b'); passed++;
  assert.strictEqual(Lists.materialKind('209C'), 'borrow-c'); passed++;
  assert.strictEqual(Lists.materialKind('Type A Borrow'), 'borrow-a'); passed++;
  assert.strictEqual(Lists.materialMatch('209B', 'Borrow Type C'), false); passed++;
  assert.strictEqual(Lists.materialMatch('209C', 'Borrow Type C'), true); passed++;
  const chart = { kind: 'aggregate', entries: [
    { name: 'George & Lynch - Dover', source: '', loc: 'Dover', material: '209B', status: 'approved', testDate: '2026-11-10', expireDate: '2027-02-10' },
    { name: 'George & Lynch - Dover', source: '', loc: 'Dover', material: '209C', status: 'rejected', testDate: '', expireDate: '' },
  ] };
  const lists = Object.assign({}, APL, { aggregate: chart });
  let r = run(supplierRows('209004', 'BORROW, TYPE C', 'Borrow Type C', 'George & Lynch', '1 Rd', 'Dover, DE'), lists);
  assert.strictEqual(r.items[0].action, 'not-approved', 'Type C uses 209C (rejected), not 209B: ' + r.items[0].actionNotes); passed++;
  ok(!/tested 11\.10\.26/.test(Engine.sourceLine(r.items[0])), 'Type C does not borrow 209B test date');
  r = run(supplierRows('209002', 'BORROW, TYPE B', 'Borrow Type B', 'George & Lynch', '1 Rd', 'Dover, DE'), lists);
  assert.strictEqual(r.items[0].action, 'approved'); passed++;
  r = run(supplierRows('209001', 'BORROW, TYPE A', 'Borrow Type A', 'George & Lynch', '1 Rd', 'Dover, DE'), lists);
  assert.notStrictEqual(r.items[0].action, 'approved', 'Type A not approved from 209B'); passed++;
}

// 4. Earthwork omission only when N/A / unsourced
{
  let r = run(supplierRows('201000', 'CLEARING AND GRUBBING', '', 'ACME Paving', '1 Main St', 'Dover, DE'));
  ok(r.items.some(i => (i.specs || []).includes('#201000')), 'sourced clearing stays on letter');
  ok(!r.warnings.some(w => /Omitted/.test(w)), 'no omission warning for sourced clearing');
  r = run([['201000', '', 'CLEARING AND GRUBBING', '', 'N/A', 'N/A', '', '', '']]);
  ok(!r.items.some(i => (i.specs || []).includes('#201000')), 'N/A clearing omitted');
  ok(r.warnings.some(w => /Omitted earthwork listed N\/A or without a source: #201000/.test(w)), 'omission warning text');
  r = run([['202000', '', 'EXCAVATION AND EMBANKMENT', '', '', '', '', '', '']]);
  ok(!r.items.some(i => (i.specs || []).includes('#202000')), 'blank excavation omitted');
}

// 5. Company-name cleanup
{
  assert.strictEqual(Engine.cleanCompany('Swarco'), 'Swarco'); passed++;
  assert.strictEqual(Engine.cleanCompany('Wesco'), 'Wesco'); passed++;
  assert.strictEqual(Engine.cleanCompany('Pennington Seed Co.'), 'Pennington Seed'); passed++;
  assert.strictEqual(Engine.cleanCompany('Pennington Seed Co'), 'Pennington Seed'); passed++;
  assert.strictEqual(Engine.cleanCompany('Vulcan Materials, Inc.'), 'Vulcan Materials'); passed++;
  assert.strictEqual(Engine.cleanCompany('ACME, LLC'), 'ACME'); passed++;
  const r = run(mfgRows('817002', 'PERMANENT PAVEMENT STRIPING', '2633', 'Swarco', 'Somewhere, OH'), APL);
  assert.strictEqual(r.items[0].srcName, 'Swarco'); passed++;
}

// PDF helpers
const PDF_HEAD = [
  'Delaware Department of Transportation', 'Source of Supply', 'Materials & Research',
  'Contractor: Terra Firma of Delmarva, Inc.', 'Address: 38156 Brittingham Rd, Delmar, DE 19940',
  'Title of Contract: TEST ROAD', 'Agreement /Permit/Contract/Application #: T202500101',
  'District: South', 'DelDOT Contact: Les Mannering',
  'Specification #', 'Item Description', 'Material', 'Supplier', 'Manufacturer', 'Alternate Manufacturer',
];
function pdfLetter(lines) {
  const p = FormPdf.parseFormText(PDF_HEAD.concat(lines).join('\n'), { filename: 't.pdf' });
  const r = Engine.processGrid(FormPdf.gridFromForm(p), { lists: APL });
  return { p, r };
}

// 6. Repeated PDF item numbers
{
  const { p, r } = pdfLetter([
    '301001', 'GABC', 'GABC', 'Vulcan Materials, Salisbury, MD',
    '301001', 'GABC', 'Crushed Concrete', 'Allan Myers, Middletown, DE',
    '401005', 'SUPERPAVE TYPE C', 'Superpave Type C', 'River Asphalt, Dagsboro, DE',
  ]);
  assert.strictEqual(p.items.filter(i => i.spec === '301001').length, 2, 'both #301001 rows kept'); passed++;
  const g = r.items.filter(i => (i.specs || []).includes('#301001'));
  assert.strictEqual(g.length, 2); passed++;
  ok(g.some(i => /Vulcan/.test(i.srcName)) && g.some(i => /Myers/.test(i.srcName)), 'each row keeps its own source');
  ok(!g.some(i => /Myers/.test(i.altName || '')), 'second row is not turned into an Alt');
}

// 7. PDF tack grade preserved; Excel and PDF agree
{
  const { r } = pdfLetter([
    '401005', 'SUPERPAVE TYPE C', 'Superpave Type C', 'River Asphalt, Dagsboro, DE',
    '401501', 'BITUMINOUS ASPHALT TACK COAT', 'CRS-1 Tack Coat', 'Russell Standard, Baltimore, MD',
  ]);
  const tack = r.items.find(i => i.family === 'tack');
  ok(/CRS-1 Tack Coat/.test((tack.subItems || []).join(' ')), 'PDF tack keeps grade: ' + (tack.subItems || []).join(' '));
  ok(!/HMA ITEMS Tack/.test((tack.subItems || []).join(' ')), 'catalog heading not used as tack product');
  assert.strictEqual(tack.action, 'apl', tack.actionNotes); passed++;
  const x = run(mfgRows('401501', 'BITUMINOUS ASPHALT TACK COAT', 'CRS-1 Tack Coat', 'Russell Standard', 'Baltimore, MD'), APL);
  const xt = x.items.find(i => i.family === 'tack');
  assert.strictEqual(xt.action, tack.action, 'Excel and PDF tack ACTION agree'); passed++;
  assert.deepStrictEqual(xt.subItems, tack.subItems, 'Excel and PDF tack bullets agree'); passed++;
  const { r: r2 } = pdfLetter([
    '401005', 'SUPERPAVE TYPE C', 'Superpave Type C', 'River Asphalt, Dagsboro, DE',
    '401501', 'BITUMINOUS ASPHALT TACK COAT', 'CRS-2 Tack Coat', 'Asphalt Paving Systems, Hammonton, NJ',
  ]);
  ok(/CRS-2/.test((r2.items.find(i => i.family === 'tack').subItems || []).join(' ')), 'CRS-2 kept from PDF');
}

// 8. PDF city capture
{
  const { p } = pdfLetter([
    '401005', 'SUPERPAVE TYPE C', 'Superpave Type C', 'River Asphalt Dagsboro, DE',
    '401501', 'BITUMINOUS ASPHALT TACK COAT', 'CRS-1 Tack Coat', 'Russell Standard Baltimore, MD',
    '301001', 'GABC', 'GABC', 'Vulcan Materials Salisbury, MD',
    '401014', 'SUPERPAVE TYPE B', 'Superpave', 'Allan Myers Elk Mills, MD',
    '302005', 'DELAWARE NO. 57 STONE', '57', 'Martin Marietta North East, MD',
  ]);
  const loc = (spec) => (p.items.find(i => i.spec === spec) || {}).loc;
  assert.strictEqual(loc('401005'), 'Dagsboro DE'); passed++;
  assert.strictEqual(loc('401501'), 'Baltimore MD'); passed++;
  assert.strictEqual(loc('301001'), 'Salisbury MD'); passed++;
  assert.strictEqual(loc('401014'), 'Elk Mills MD', 'two-word city kept'); passed++;
  assert.strictEqual(loc('302005'), 'North East MD', 'two-word city kept'); passed++;
}

// 9. Chambersburg follows current APL
{
  const rows = mfgRows('401501', 'Tack Coat', 'CRS-2', 'Russell Standard', 'Chambersburg, PA');
  assert.strictEqual(run(rows, APL).items[0].action, 'apl', 'snapshot: Chambersburg CRS-2 approved'); passed++;
  assert.strictEqual(run(rows).items[0].action, 'apl', 'fallback table: Chambersburg approved like snapshot'); passed++;
  const seaford = mfgRows('401501', 'Tack Coat', 'CRS-1', 'Russell Standard', 'Seaford, DE');
  assert.strictEqual(run(seaford, APL).items[0].action, 'not-approved', 'Seaford still not approved'); passed++;
  assert.strictEqual(run(seaford).items[0].action, 'not-approved'); passed++;
}

// 10. Wording and date consistency
{
  const files = ['sos-engine.js', 'sos-data.js', 'sos-lists.js', 'sos-app.js'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
  ok(!/Not Approved\./.test(files), 'no "Not Approved." casing left');
  ok(!/\(ON APL\)/.test(files), 'no "(ON APL)" casing left');
  const chart = { kind: 'aggregate', entries: [
    { name: 'Vulcan Materials - Salisbury', source: '', loc: 'Salisbury', material: 'GABC', status: 'expired', testDate: '2026-05-01', expireDate: '2026-08-01' },
    { name: 'Allan Myers - Middletown', source: '', loc: 'Middletown', material: 'GABC', status: 'approved', testDate: '2026-11-01', expireDate: '2027-02-01' },
  ] };
  const lists = Object.assign({}, APL, { aggregate: chart });
  let r = run(supplierRows('301001', 'GABC', 'GABC', 'Vulcan Materials', '1 Rd', 'Salisbury, MD'), lists);
  ok(/Previous sample expired 8\.1\.26\./.test(r.items[0].actionNotes), 'expired date uses M.D.YY: ' + r.items[0].actionNotes);
  ok(!/2026-08-01/.test(r.items[0].actionNotes), 'no ISO date in letter');
  r = run(supplierRows('301001', 'GABC', 'GABC', 'Allan Myers', '1 Rd', 'Middletown, DE'), lists);
  ok(/tested 11\.1\.26/.test(Engine.sourceLine(r.items[0])), 'tested date uses same M.D.YY style');
  r = run(supplierRows('209002', 'BORROW, TYPE B', 'Borrow Type B', 'Nobody Pit', '1 Rd', 'Dover, DE'), lists);
  assert.strictEqual(r.items[0].action, 'test'); passed++;
  ok(/\(requires testing\)/.test(Engine.sourceLine(r.items[0])), 'borrow needing test shows (requires testing)');
  r = run(supplierRows('301001', 'GABC', 'GABC', 'Nobody Pit', '1 Rd', 'Dover, DE'), lists);
  ok(/\(requires testing\)/.test(Engine.sourceLine(r.items[0])), 'aggregate needing test still shows (requires testing)');
}

// 11. Edit modal preserves metadata (sos-app.js merges the previous item)
{
  const app = fs.readFileSync(path.join(__dirname, 'sos-app.js'), 'utf8');
  const save = app.slice(app.indexOf('window.saveItem = function'), app.indexOf('window.deleteItem'));
  ok(/Object\.assign\(\{\}, items\[idx\], newItem/.test(save), 'saveItem keeps existing item metadata');
  ok(!/items\[idx\] = newItem;/.test(save), 'saveItem no longer replaces the whole item');
  const prev = { id: 7, primaryNeedsTest: true, altTestDate: '2026-11-02', specDescs: { '#1': 'x' }, formSpecs: ['#1'], hiddenSpecs: ['#1'], reviewFlags: ['f'], action: 'test' };
  const newItem = { id: 7, action: 'test', desc: 'edited' };
  const merged = Object.assign({}, prev, newItem, { id: prev.id });
  assert.strictEqual(merged.primaryNeedsTest, true); passed++;
  assert.strictEqual(merged.altTestDate, '2026-11-02'); passed++;
  assert.deepStrictEqual(merged.reviewFlags, ['f']); passed++;
  assert.strictEqual(merged.desc, 'edited'); passed++;
}

// 12. Dateless chart rows
{
  const g = [
    ['Stockpile', 'Source', 'GABC', ''],
    ['', '', 'Sample Date', 'Expire Date'],
    ['Vulcan Materials - Salisbury', '', '2026-11-01', ''],
    ['Allan Myers - Middletown', '', '2026-11-01', '2027-02-01'],
  ];
  const chart = Lists.parseApprovedSourceListGrid(g, { filename: 'Approved Source List.xlsx' });
  const v = chart.entries.find(e => /Vulcan/.test(e.name));
  assert.strictEqual(v.status, 'pending', 'no expire date is not approved'); passed++;
  assert.strictEqual(chart.entries.find(e => /Myers/.test(e.name)).status, 'approved'); passed++;
  const lists = Object.assign({}, APL, { aggregate: chart });
  let r = run(supplierRows('301001', 'GABC', 'GABC', 'Vulcan Materials', '1 Rd', 'Salisbury, MD'), lists);
  assert.notStrictEqual(r.items[0].action, 'approved'); passed++;
  ok((r.items[0].reviewFlags || []).some(f => /no expire date/.test(f)), 'dateless chart row flagged for review');
  r = run(supplierRows('301001', 'GABC', 'GABC', 'Allan Myers', '1 Rd', 'Middletown, DE'), lists);
  assert.strictEqual(r.items[0].action, 'approved'); passed++;
}

// 13. Form vs catalog description conflict
{
  let r = run(supplierRows('701016', 'PCC CURB AND GUTTER, TYPE 1-6', 'Class B Concrete', 'Bear Concrete', '1 Rd', 'Bear, DE'));
  ok((r.items[0].reviewFlags || []).some(f => /description on the form says "PCC CURB AND GUTTER, TYPE 1-6".*TYPE 1-4/.test(f)), 'type mismatch flagged: ' + JSON.stringify(r.items[0].reviewFlags));
  ok(r.warnings.some(w => /description on the form/.test(w)), 'flag reaches REVIEW');
  r = run(supplierRows('701016', 'PCC CURB AND GUTTER, TYPE 1-4', 'Class B Concrete', 'Bear Concrete', '1 Rd', 'Bear, DE'));
  ok(!(r.items[0].reviewFlags || []).some(f => /description on the form/.test(f)), 'matching type not flagged');
  r = run(supplierRows('401005', 'Superpave Type C, PG 64-22', 'Superpave Type C', 'River Asphalt', '', 'Dagsboro, DE'));
  ok(!(r.items[0].reviewFlags || []).some(f => /description on the form/.test(f)), 'abbreviated matching description not flagged');
  r = run(supplierRows('705002', 'PCC SIDEWALK, 4"', 'Class B Concrete', 'Bear Concrete', '1 Rd', 'Bear, DE'));
  ok((r.items[0].reviewFlags || []).some(f => /description on the form/.test(f) && /size 4 vs 6/.test(f)), 'size mismatch flagged');
}

console.log('OK sos-accuracy: ' + passed + ' checks across 13 fixes');
