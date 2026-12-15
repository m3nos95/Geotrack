'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const next = require('./next-sample.js');
const sheets = require('./hand-sheet.js');
const { readLabtrakSource, readLabtrakCss } = require('./test-support/labtrak-source');
const root = path.join(__dirname, '..');
const html = readLabtrakSource();
const css = readLabtrakCss();
const page = fs.readFileSync(path.join(__dirname, 'hand-sheet-page.js'), 'utf8');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/labtrak-ai/index.ts'), 'utf8');

const soil = sheets.sheetById('soil');
const aggregate = sheets.sheetById('aggregate');
const concrete = sheets.sheetById('concrete');
const soilIds = sheets.fieldsOf(soil).map(function (field) { return field.id; });
const aggregateIds = sheets.fieldsOf(aggregate).map(function (field) { return field.id; });
const concreteIds = sheets.fieldsOf(concrete).map(function (field) { return field.id; });

assert.strictEqual(sheets.sheetById('field'), null);
assert.strictEqual(soil.section, 'field');
assert.strictEqual(aggregate.section, 'field');
assert.strictEqual(soil.sampleKind, 'soil');
assert.strictEqual(aggregate.sampleKind, 'aggregate');
assert.deepStrictEqual(soilIds.filter(function (id) { return aggregateIds.indexOf(id) >= 0; }).sort(), ['contract', 'sample_number']);
assert.ok(soilIds.includes('depth') && soilIds.includes('fa_project') && soilIds.includes('material'));
assert.ok(!soilIds.includes('agg_material') && !soilIds.includes('category') && !soilIds.includes('sampled_at'));
assert.ok(aggregateIds.includes('agg_material') && aggregateIds.includes('sampled_at') && aggregateIds.includes('size_no'));
assert.ok(!aggregateIds.includes('depth') && !aggregateIds.includes('fa_project') && !aggregateIds.includes('agg_contract') && !aggregateIds.includes('category'));
assert.ok(concreteIds.includes('sample_number') && concreteIds.includes('contract'));
assert.ok(concreteIds.includes('cast_date') && concreteIds.includes('required_fc') && concreteIds.includes('age_28'));
assert.ok(!concreteIds.includes('depth') && !concreteIds.includes('agg_material'));

const printed = sheets.printDocument(soil, { qrDataUrl: 'data:image/png;base64,abc' });
const printedAgg = sheets.printDocument(aggregate, { qrDataUrl: 'data:image/png;base64,abc' });
assert.ok(printed.includes('data-field="sample_number"'));
assert.ok(printed.includes('data-field="contract"'));
assert.ok(!printed.includes('data-field="agg_material"'));
assert.ok(printedAgg.includes('data-field="contract"') && printedAgg.includes('data-field="agg_material"'));
assert.ok(!printedAgg.includes('data-field="depth"'));
assert.strictEqual((printed.match(/data-field="/g) || []).length, soilIds.length);
assert.strictEqual((printedAgg.match(/data-field="/g) || []).length, aggregateIds.length);
assert.ok(printed.includes('class="qr"') && printedAgg.includes('class="qr"'));
assert.ok(printed.includes('Scan to open the next sample') && printedAgg.includes('Scan to open the next sample'));
assert.ok(printed.includes('#002349') && printedAgg.includes('#002349'));
assert.ok(printed.includes('#f68304') && printedAgg.includes('#f68304'));
assert.ok(printed.includes('DelDOT') && printed.includes('Materials &amp; Research'));
assert.ok(printed.includes('size:letter') && printed.includes('width:1.5in;height:1.5in'));
assert.ok(printed.includes('height:1.86in') && printedAgg.includes('height:1.86in'));
assert.ok(printed.includes('min-height:57px') && printed.includes('min-height:61px'));
assert.ok(printed.includes('one value per box'));
const printedConcrete = sheets.printDocument(concrete, { qrDataUrl: 'data:image/png;base64,abc' });
assert.strictEqual((printedConcrete.match(/data-field="/g) || []).length, concreteIds.length);
const concretePrintedIds = [];
printedConcrete.replace(/data-field="([^"]+)"/g, function (_, id) { concretePrintedIds.push(id); return _; });
assert.deepStrictEqual(concretePrintedIds, concreteIds);
assert.ok(printedConcrete.includes('#002349') && printedConcrete.includes('#f68304'));
assert.ok(printedConcrete.includes('DelDOT') && printedConcrete.includes('Materials &amp; Research'));
assert.ok(printedConcrete.includes('size:letter') && printedConcrete.includes('width:1.5in;height:1.5in'));
assert.ok(printedConcrete.includes('height:1.86in'));
assert.ok(printedConcrete.includes('min-height:72px') && printedConcrete.includes('min-height:84px'));
assert.ok(printedConcrete.includes('one value per box'));
assert.strictEqual((printedConcrete.match(/class="qr"/g) || []).length, 1);
assert.ok((printedConcrete.match(/class="banner"/g) || []).length > 1);
assert.ok(!printedConcrete.includes('width:92px'));
assert.ok(!/bridge|silhouette/i.test(printed + printedAgg + printedConcrete));
assert.ok(!sheets.printDocument(soil, {}).includes('class="qr"'));

const read = sheets.normalizeRead(soil, {
  sample_number: ' 1143 ',
  contract: 'n/a',
  date: '3/4/2026',
  extra: 'ignore'
});
assert.strictEqual(read.sample_number, '1143');
assert.strictEqual(read.contract, '');
assert.strictEqual(read.date, '2026-03-04');
assert.strictEqual(read.extra, undefined);
assert.ok(sheets.buildPrompt(concrete).includes('sample_number'));
assert.ok(sheets.buildPrompt(concrete).includes('Do not guess'));

const url = next.payloadUrl('https://lab.example/deldot-sampletrack.html?sample=old', 'field', 'abc');
const parsed = next.parseScan(url);
assert.strictEqual(parsed.type, 'next');
assert.strictEqual(parsed.section, 'field');
assert.strictEqual(parsed.report, 'abc');
assert.strictEqual(next.parseScan('LTNEXT|concrete|set-9').section, 'concrete');
assert.strictEqual(next.parseScan('https://lab.example/?sample=bag-1').type, 'sample');
assert.strictEqual(next.parseScan('https://lab.example/?sample=bag-1').id, 'bag-1');

const ordered = next.sortFieldSamples([
  { id: 'b', test_no: '20', created_at: '2026-02-01', test_category: 'soil' },
  { id: 'a', test_no: '3', created_at: '2026-03-01', test_category: 'aggregate' },
  { id: 'c', test_no: '3', created_at: '2026-01-01', test_category: 'soil' },
  { id: 'gone', test_no: '1', deleted_at: '2026-01-01' },
  { id: 'mix', test_no: '9', test_category: 'concrete' },
  { id: 'set', cylinders: [{}], pourLocation: 'deck' }
]);
assert.deepStrictEqual(ordered.map(function (row) { return row.id; }), ['c', 'a', 'b']);
assert.strictEqual(next.nextAfter(ordered, '').status, 'none');
assert.strictEqual(next.nextAfter(ordered, 'missing').status, 'missing');
assert.strictEqual(next.nextAfter(ordered, 'b').status, 'none');
assert.strictEqual(next.nextAfter(ordered, 'c').item.id, 'a');
assert.ok(next.noneMessage('field').includes('Field Control'));
assert.ok(next.noneMessage('concrete').includes('Concrete'));
assert.ok(next.missingMessage('concrete').includes('Concrete'));

const sets = next.sortConcreteSets([
  { id: 'later', castDate: '2026-05-02' },
  { id: 'first', cast_date: '2026-05-01' },
  { id: '' }
]);
assert.deepStrictEqual(sets.map(function (set) { return set.id; }), ['first', 'later']);
assert.strictEqual(next.nextAfter(sets, 'first').item.id, 'later');
assert.ok(next.payloadUrl('https://lab.example/app.html', 'concrete', 'first', 'concrete').includes('section=concrete'));
assert.ok(next.payloadUrl('https://lab.example/app.html', 'concrete', 'first', 'concrete').includes('ltnext=1'));
assert.ok(next.payloadUrl('https://lab.example/app.html', 'field', 'abc', 'soil').includes('kind=soil'));
assert.ok(next.payloadUrl('https://lab.example/app.html', 'field', 'abc', 'aggregate').includes('kind=aggregate'));
assert.ok(!next.payloadUrl('https://lab.example/app.html', 'field', 'abc').includes('ltreport'));
assert.strictEqual(next.parseScan('https://lab.example/app.html?ltnext=1&section=field&kind=aggregate&report=abc').kind, 'aggregate');
assert.strictEqual(next.nextConsecutive(['12', '45', 'nope', '3']), 46);
assert.strictEqual(next.nextConsecutive([]), 1);
assert.strictEqual(next.nextConsecutive([{ id: 'CON-26-045' }, { id: 'CON-26-009' }]), 46);
assert.strictEqual(next.formatConcreteNumber([{ id: 'CON-26-045' }, { id: 'CON-26-9' }], 46), 'CON-26-046');
assert.strictEqual(next.nextConsecutive([{ id: 'uuid-here', setNo: 'CON-26-045' }]), 46);
assert.strictEqual(next.formatConcreteNumber([{ id: 'uuid-here', setNo: 'CON-26-045' }], 46), 'CON-26-046');
assert.strictEqual(next.formatConcreteNumber([{ id: '45' }], 46), '46');

const fieldReport = next.payloadThisUrl('https://lab.example/deldot-sampletrack.html?ltnext=1', 'field', 'sample-a');
const labReport = next.payloadThisUrl('https://lab.example/app.html', 'lab', 'lab-9');
const concreteReport = next.payloadThisUrl('https://lab.example/app.html', 'concrete', 'set-2');
assert.strictEqual(next.parseScan(fieldReport).type, 'this');
assert.strictEqual(next.parseScan(fieldReport).section, 'field');
assert.strictEqual(next.parseScan(fieldReport).report, 'sample-a');
assert.ok(!fieldReport.includes('ltnext'));
assert.strictEqual(next.parseScan(labReport).section, 'lab');
assert.strictEqual(next.parseScan(concreteReport).section, 'concrete');
assert.strictEqual(next.parseScan('LTREPORT|lab|lab-9').type, 'this');
assert.strictEqual(next.parseScan('LTREPORT|lab|lab-9').report, 'lab-9');
assert.strictEqual(next.parseScan('https://lab.example/?ltreport=1&section=nope&report=x').section, '');

assert.ok(/id="aiKey"/.test(html));
assert.ok(/onclick="saveAiKey\(\)"/.test(html));
assert.ok(/ANTHROPIC_API_KEY/.test(html));
assert.strictEqual((html.match(/hsPrintSheet\('soil'\)/g) || []).length, 2);
assert.strictEqual((html.match(/hsPrintSheet\('aggregate'\)/g) || []).length, 2);
assert.strictEqual((html.match(/hsPhotograph\('soil'\)/g) || []).length, 2);
assert.strictEqual((html.match(/hsPhotograph\('aggregate'\)/g) || []).length, 2);
assert.ok(!/hsPrintSheet\('field'\)/.test(html));
assert.strictEqual((html.match(/hsPrintSheet\('concrete'\)/g) || []).length, 2);
assert.ok(/hsPhotograph\('concrete'\)/.test(html));
assert.ok(/id="hsReview"/.test(html));
assert.ok(/hsConfirmRead\(\)/.test(html));
assert.ok(/js\/next-sample\.js\?v=20261207b/.test(html));
assert.ok(/js\/labtrak-glossary\.js\?v=20261208d/.test(html));
assert.ok(/js\/hand-sheet\.js\?v=20261204a/.test(html));
assert.ok(/js\/hand-sheet-page\.js\?v=20261208c/.test(html));
assert.ok(/claude-sonnet-5-5/.test(page));
assert.ok(!/claude-sonnet-4-20250514/.test(page + edge));
assert.ok(/sheetReaderError/.test(page));
assert.ok(/context\.json/.test(page));
assert.ok(/scoreAgainstGlossary/.test(page));
assert.ok(/collectRecentForTech/.test(page));
assert.ok(/qrImage\(Next\.payloadUrl\(pageUrl\(\), section, reportId, kind\), 456\)/.test(page));
assert.ok(/qrImage\(Next\.payloadThisUrl\(pageUrl\(\), section, reportId\)\)/.test(page));
assert.ok(/logoSrc: logo/.test(page));
assert.ok(/\.lt-next-qr \{ width: 68px; height: 68px;/.test(css));
assert.ok(/id="hsCamera"/.test(html));
assert.ok(/hsTakeSheetPhoto\(\)/.test(html));
assert.ok(/does not scan the next-sample code/.test(html));
assert.ok(/Photograph sheet reads a filled sheet/.test(html));
assert.ok(/id="hsSoilQrChoice"/.test(html));
assert.ok(/hsSoilQrEnterInfo\(\)/.test(html));
assert.ok(/hsSoilQrPhotograph\(\)/.test(html));
assert.ok(/Enter sample info/.test(html));
assert.ok(/Photograph the soil sheet/.test(html));
assert.ok(/id="hsPhotoChoice"/.test(html));
assert.ok(/hsChoosePhoto\('camera'\)/.test(html));
assert.ok(/hsChoosePhoto\('file'\)/.test(html));
assert.ok(/Open camera/.test(html));
assert.ok(/Browse a file/.test(html));
assert.ok(/asks whether to enter sample info or photograph the sheet/.test(html));
assert.ok(!/a handwritten sheet/.test(html));
const thisQr = page.slice(page.indexOf('window.ltThisQrHtml'), page.indexOf('function setStatus'));
assert.ok(/Internal use only/.test(thisQr));
assert.ok(/lt-next-qr-internal/.test(css));
assert.ok(!/Internal use only/.test(fs.readFileSync(path.join(__dirname, 'hand-sheet.js'), 'utf8')));
assert.ok(!/ltNextQrHtml\(/.test(html));
assert.strictEqual((html.match(/ltThisQrHtml\('field', sample\.id\)/g) || []).length, 2);
assert.strictEqual((html.match(/ltThisQrHtml\('lab', sample\.id\)/g) || []).length, 2);
assert.strictEqual((html.match(/ltThisQrHtml\('concrete', set\.id\)/g) || []).length, 2);
assert.ok(/params\.get\('ltreport'\)/.test(html));
assert.ok(/params\.get\('ltnext'\)/.test(html));
assert.ok(/ltOpenThisSample/.test(html));
assert.ok(/ltHandleScanText/.test(html));
assert.ok(/A report QR opens that same sample/.test(html));
assert.ok(/payloadThisUrl/.test(page));
assert.ok(/section === 'lab'/.test(page));
assert.ok(/switchView\('soillab'\)/.test(page));
assert.ok(/fcResumeSessionById\(id\)/.test(page));
assert.ok(/openConcreteSet\(id\)/.test(page));
assert.ok(/if \(!Next \|\| !String\(reportId \|\| ''\)\.trim\(\)\) return '';/.test(page));
assert.ok(!/vision\.googleapis|documentTextDetection|TEXT_DETECTION/.test(html + page + edge));

const sheetButtons = html.split('hs-sheet-card').slice(1).map(function (chunk) { return chunk.slice(0, 700); }).join('\n');
assert.ok(!/startFC_Session|submitConcreteIntake|submitFieldSample/.test(sheetButtons));
assert.ok(/kind === 'aggregate' \? 'aggregate' : 'soil'/.test(page));
assert.ok(/confirmField\(values, pending\.kind\)/.test(page));
assert.ok(!/values\.category/.test(page));
assert.ok(/startFC_Session\(/.test(page));
assert.ok(/submitConcreteIntake\(/.test(page));
const photoPicker = page.slice(page.indexOf('function fileInput'), page.indexOf('function compressImage'));
assert.ok(/getUserMedia/.test(photoPicker));
assert.ok(/readPhoto\(kind,/.test(photoPicker));
assert.ok(/hsTakeSheetPhoto/.test(photoPicker));
assert.ok(/hsChoosePhoto/.test(photoPicker));
assert.ok(/showPhotoChoice/.test(photoPicker));
assert.ok(/openSheetCamera/.test(photoPicker));
assert.ok(!/setAttribute\('capture'/.test(page));
assert.ok(!/ltHandleScanText|ltOpenNextSample|BarcodeDetector|Html5Qrcode/.test(photoPicker));
assert.ok(/Nothing is saved/.test(page));
const nextOpen = page.slice(page.indexOf('async function fieldNextNumber'), page.indexOf('window.ltOpenThisSample'));
assert.ok(/fieldNextNumber/.test(nextOpen));
assert.ok(/nextConsecutive/.test(nextOpen));
assert.ok(/formatConcreteNumber/.test(nextOpen));
assert.ok(!/fcResumeSessionById|openConcreteSet|nextAfter/.test(nextOpen));
assert.ok(!/startFC_Session|submitConcreteIntake|submitFieldSample/.test(nextOpen));
assert.ok(/showSoilQrChoice/.test(nextOpen));
assert.ok(/resolved === 'soil'/.test(nextOpen));
assert.ok(/hsPhotograph\(kind\)/.test(nextOpen));
const soilPhotoPath = page.slice(page.indexOf('window.hsSoilQrPhotograph'), page.indexOf('window.ltOpenNextSample'));
assert.ok(!/openNewFieldSample/.test(soilPhotoPath));
assert.ok(!/switchView\('fieldcontrol'\)/.test(soilPhotoPath));
const soilEnterPath = page.slice(page.indexOf('window.hsSoilQrEnterInfo'), page.indexOf('window.hsSoilQrPhotograph'));
assert.ok(/openNewFieldSample/.test(soilEnterPath));
assert.ok(/Nothing is saved until you confirm/.test(page));
assert.ok(/Type the Set ID\. Nothing is saved until you confirm/.test(page));
assert.ok(/Type the sample number\. Nothing is saved until you confirm/.test(page));
assert.ok(/labtrakSampleCreateIsOffline/.test(nextOpen));
assert.ok(/params\.get\('kind'\)/.test(html));

const qrFromUrl = html.slice(html.indexOf('function waitForLabtrakBoot'), html.indexOf('LOADING SKELETONS'));
assert.ok(/handleLabtrakQrFromUrl/.test(qrFromUrl));
assert.ok(/DOMContentLoaded/.test(qrFromUrl));
assert.ok(/if \(isThis\) await waitForLabtrakBoot\(\)/.test(qrFromUrl));
assert.ok(!/if \(isThis \|\| isNext\) \{[\s\S]{0,80}for \(let i = 0; i < 200/.test(qrFromUrl));
assert.ok(/200 × 200ms = 40s/.test(html) || /200 × 200ms = 40s/.test(qrFromUrl) || /40s after the code had already been scanned/.test(html));

const scanFn = html.slice(html.indexOf('function labtrakQrScanConfig'), html.indexOf('async function loadByTestNo'));
assert.ok(/disableFlip: true/.test(scanFn));
assert.ok(/useBarCodeDetectorIfSupported: true/.test(scanFn));
assert.ok(/width: \{ ideal: 640 \}/.test(scanFn));
assert.ok(/height: \{ ideal: 480 \}/.test(scanFn));
assert.ok(/window\._qrScanHandled/.test(scanFn));
assert.ok(!/Stop the probe stream/.test(scanFn));
assert.ok(/Do not open a probe getUserMedia stream/.test(scanFn));
assert.ok(scanFn.indexOf('function initScanner') < scanFn.indexOf('getUserMedia') || !/getUserMedia\(\{ video: \{ facingMode: 'environment' \} \}\)/.test(scanFn));
assert.ok(!/getUserMedia\(\{ video: \{ facingMode: 'environment' \} \}\)/.test(scanFn));

assert.ok(/ANTHROPIC_API_KEY/.test(edge));
assert.ok(/4096/.test(edge));
assert.ok(/x-labtrak-ai-key/.test(edge));
assert.ok(/claude-sonnet-5-5/.test(edge));
assert.ok(!/openai|googleapis/.test(edge));

console.log('hand-sheet tests passed');
