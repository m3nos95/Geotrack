'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const glossary = require('./labtrak-glossary.js');
const sheets = require('./hand-sheet.js');
const { readLabtrakSource, readLabtrakCss } = require('./test-support/labtrak-source');
const root = path.join(__dirname, '..');
const html = readLabtrakSource();
const css = readLabtrakCss();
const page = fs.readFileSync(path.join(__dirname, 'hand-sheet-page.js'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261204_labtrak_glossary.sql'), 'utf8');

assert.strictEqual(glossary.kindForField('contract'), 'contract');
assert.strictEqual(glossary.kindForField('technician'), 'technician');
assert.strictEqual(glossary.kindForField('agg_sampled_by'), 'technician');
assert.strictEqual(glossary.kindForField({ id: 'contractor' }), 'contractor');
assert.strictEqual(glossary.kindForField({ id: 'slump' }), '');
assert.strictEqual(glossary.kindForField({ id: 'x', glossary: 'source' }), 'source');

const contracts = ['T202270302', 'T201512101', 'NCC-2024-01'];
const techs = ['John Smith', 'Maria Garcia', 'Bill Jones'];
const contractors = ['Allan Myers', 'Diamond Materials', 'York Building Products'];

const sloppyContract = glossary.matchField('T2O227O3O2', contracts);
assert.strictEqual(sloppyContract.term, 'T202270302');
assert.ok(sloppyContract.used, 'OCR O/0 contract should be used');
assert.strictEqual(sloppyContract.status, 'close');
assert.ok(sloppyContract.score >= glossary.CLOSE);

const sloppyTech = glossary.matchField('Jon Smth', techs);
assert.strictEqual(sloppyTech.term, 'John Smith');
assert.ok(sloppyTech.used);
assert.ok(sloppyTech.score >= glossary.CLOSE);

const sloppyCo = glossary.matchField('Allan Myres', contractors);
assert.strictEqual(sloppyCo.term, 'Allan Myers');
assert.ok(sloppyCo.used);

const exact = glossary.matchField('T202270302', contracts);
assert.strictEqual(exact.status, 'exact');
assert.strictEqual(exact.used, false);

const casing = glossary.matchField('allan myers', contractors);
assert.strictEqual(casing.term, 'Allan Myers');
assert.ok(casing.used);

const noMatch = glossary.matchField('zzzzzz', contracts);
assert.strictEqual(noMatch.status, 'none');
assert.strictEqual(noMatch.used, false);

const billVsJill = glossary.matchField('Bill Smith', ['Jill Smith']);
assert.notStrictEqual(billVsJill.status, 'close');
assert.strictEqual(billVsJill.used, false);

const soil = sheets.sheetById('soil');
const applied = glossary.applyToValues(sheets.fieldsOf(soil), {
  contract: 'T2O227O3O2',
  technician: 'Jon Smth',
  contractor: 'Allan Myres',
  source: 'Cedar Hilll',
  slump: '3.5',
  depth: '2.0'
}, [
  { kind: 'contract', term: 'T202270302', active: true },
  { kind: 'technician', term: 'John Smith', active: true },
  { kind: 'contractor', term: 'Allan Myers', active: true },
  { kind: 'source', term: 'Allan Myers - Cedar Hill', active: true }
]);
assert.strictEqual(applied.values.contract, 'T202270302');
assert.strictEqual(applied.values.technician, 'John Smith');
assert.strictEqual(applied.values.contractor, 'Allan Myers');
assert.ok(applied.matches.contract.used);
assert.ok(glossary.noteForMatch(applied.matches.contract).includes('T2O227O3O2'));
assert.ok(glossary.noteForMatch(applied.matches.contract).includes('T202270302'));
assert.strictEqual(applied.values.depth, '2.0');

const seeds = glossary.collectFromLabTrak({
  projects: [{ contract: 'T202270302', contractor: 'Allan Myers', fa_project: 'NH-2024-1', road: 'SR 1', deleted_at: null }],
  samples: [{ source: 'York - Principio', sampled_by: 'John Smith', material_type: 'GABC' }],
  users: [{ name: 'Maria Garcia' }],
  sources: [{ stockpile_location: 'Allan Myers - Cedar Hill', material_type: '#57' }],
  concreteSets: [{ mix_design: 'B-4500', supplier: 'Heritage Concrete', county: 'Kent' }]
});
const kinds = {};
seeds.forEach(function (row) {
  kinds[row.kind] = kinds[row.kind] || [];
  kinds[row.kind].push(row.term);
});
assert.ok(kinds.contract.indexOf('T202270302') >= 0);
assert.ok(kinds.contractor.indexOf('Allan Myers') >= 0);
assert.ok(kinds.project.indexOf('NH-2024-1') >= 0);
assert.ok(kinds.road.indexOf('SR 1') >= 0);
assert.ok(kinds.project.indexOf('SR 1') >= 0);
assert.ok(kinds.technician.indexOf('John Smith') >= 0);
assert.ok(kinds.technician.indexOf('Maria Garcia') >= 0);
assert.ok(kinds.source.indexOf('York - Principio') >= 0);
assert.ok(kinds.source.indexOf('Allan Myers - Cedar Hill') >= 0);
assert.ok(kinds.mix.indexOf('B-4500') >= 0);
assert.ok(kinds.sample_type.indexOf('Field Control') >= 0);
assert.ok(kinds.county.indexOf('Sussex') >= 0);

function termsOf(kind, collected) {
  return collected.filter(function (row) { return row.kind === kind; }).map(function (row) { return row.term; });
}
const fromSoil = glossary.collectFromLabTrak({
  projects: [],
  samples: [{
    contract: 'T201900111',
    contractor: 'Diamond Materials',
    source: 'York - Principio',
    sampled_by: 'Mills',
    reported_by: 'Lorang',
    reviewed_by: 'Wieczorek',
    test_category: 'soil',
    lab_data: { agg_type: 'GABC', section_techs: { moisture: ['Patel'] } }
  }]
});
assert.ok(termsOf('contract', fromSoil).indexOf('T201900111') >= 0);
assert.ok(termsOf('contractor', fromSoil).indexOf('Diamond Materials') >= 0);
assert.ok(termsOf('source', fromSoil).indexOf('York - Principio') >= 0);
assert.ok(termsOf('technician', fromSoil).indexOf('Mills') >= 0);
assert.ok(termsOf('technician', fromSoil).indexOf('Lorang') >= 0);
assert.ok(termsOf('technician', fromSoil).indexOf('Wieczorek') >= 0);
assert.ok(termsOf('technician', fromSoil).indexOf('Patel') >= 0);

const fromField = glossary.collectFromLabTrak({
  projects: [],
  fieldTests: [{
    contract: 'NCC-24-09',
    contractor: 'Allan Myers',
    sampled_by: 'Garcia',
    material_type: '209C',
    density_data: { tested_by: 'Jones' }
  }]
});
assert.ok(termsOf('contract', fromField).indexOf('NCC-24-09') >= 0);
assert.ok(termsOf('contractor', fromField).indexOf('Allan Myers') >= 0);
assert.ok(termsOf('technician', fromField).indexOf('Garcia') >= 0);
assert.ok(termsOf('technician', fromField).indexOf('Jones') >= 0);

const fromFieldJson = glossary.collectFromLabTrak({
  projects: [],
  fieldTests: [{
    contract: 'NCC-24-10',
    sampled_by: 'Garcia',
    density_data: { fa_project: 'NH-FA-9', contractor: 'Diamond Materials', tested_by: 'Jones', material_source: 'York - Principio' },
    nuclear_data: { fa: 'NH-FA-9', operator: 'Mills', road: 'SR 1' }
  }]
});
assert.ok(termsOf('project', fromFieldJson).indexOf('NH-FA-9') >= 0);
assert.ok(termsOf('contractor', fromFieldJson).indexOf('Diamond Materials') >= 0);
assert.ok(termsOf('source', fromFieldJson).indexOf('York - Principio') >= 0);
assert.ok(termsOf('road', fromFieldJson).indexOf('SR 1') >= 0);
assert.ok(termsOf('technician', fromFieldJson).indexOf('Mills') >= 0);

const fromConcrete = glossary.collectFromLabTrak({
  projects: [],
  concreteSets: [{
    contract: 'T202270302',
    faProject: 'NH-NCC-1',
    contractor: 'Allan Myers',
    sampledBy: 'Wieczorek',
    supplier: 'Heritage Concrete',
    mixDesign: 'B-4500',
    materials: { cement1: 'Riverside', fineAgg: 'ESSG York Sand' },
    cylinders: [{ techBreak: 'Chen' }]
  }]
});
assert.ok(termsOf('contract', fromConcrete).indexOf('T202270302') >= 0);
assert.ok(termsOf('project', fromConcrete).indexOf('NH-NCC-1') >= 0);
assert.ok(termsOf('technician', fromConcrete).indexOf('Wieczorek') >= 0);
assert.ok(termsOf('technician', fromConcrete).indexOf('Chen') >= 0);
assert.ok(termsOf('material', fromConcrete).indexOf('Riverside') >= 0);
assert.ok(termsOf('material', fromConcrete).indexOf('ESSG York Sand') >= 0);

const fromProject = glossary.collectFromProject({
  contract: 'T201709502',
  road: 'Proposed Willow Grove Road',
  contractor: 'Allan Myers',
  fa_project: 'ESTP-K029(07)',
  description: 'Willow Grove widening',
  material_type: 'GABC',
  location: 'should-not-exist-on-projects',
  project_manager: 'pm-user-id-not-a-term',
  email_distribution: 'jsmith@deldot.gov',
  reported_by: 'Wieczorek'
});
assert.ok(termsOf('contract', fromProject).indexOf('T201709502') >= 0);
assert.ok(termsOf('road', fromProject).indexOf('Proposed Willow Grove Road') >= 0);
assert.ok(termsOf('project', fromProject).indexOf('Proposed Willow Grove Road') >= 0);
assert.ok(termsOf('contractor', fromProject).indexOf('Allan Myers') >= 0);
assert.ok(termsOf('project', fromProject).indexOf('ESTP-K029(07)') >= 0);
assert.ok(termsOf('project', fromProject).indexOf('Willow Grove widening') >= 0);
assert.ok(termsOf('material', fromProject).indexOf('GABC') >= 0);
assert.ok(termsOf('location', fromProject).length === 0);
assert.ok(termsOf('technician', fromProject).indexOf('Wieczorek') >= 0);
assert.ok(termsOf('technician', fromProject).indexOf('pm-user-id-not-a-term') < 0);
assert.ok(fromProject.every(function (row) { return row.term !== 'jsmith@deldot.gov'; }));
assert.deepStrictEqual(glossary.collectFromProject({ deleted_at: '2026-12-08', contract: 'T201709502' }), []);
assert.strictEqual(glossary.CLOSE, 0.78);
assert.strictEqual(glossary.SUGGEST, 0.62);
assert.strictEqual(glossary.RECENT_BOOST, 0.12);

assert.ok(glossary.looksLikeStation("129+88 2' RCL"));
assert.ok(glossary.looksLikeStation('129+88'));
assert.ok(glossary.looksLikeStation("2' RCL"));
assert.ok(glossary.looksLikeStation('12+50.5 4 ft LT of CL'));
assert.ok(glossary.looksLikeStation('STA 10+00'));
assert.ok(glossary.looksLikeStation('RCL'));
assert.ok(!glossary.looksLikeStation('SR 1 north of Dover'));
assert.ok(!glossary.looksLikeStation('T202270302'));
assert.ok(!glossary.looksLikeStation('Allan Myers - Cedar Hill'));
assert.ok(!glossary.looksLikeStation('Proposed Willow Grove Road'));
assert.ok(!glossary.looksLikeStation('B-4500'));
assert.ok(!glossary.usableTerm("129+88 2' RCL"));
assert.strictEqual(glossary.makeRow('location', "129+88 2' RCL"), null);

const fromStations = glossary.collectFromLabTrak({
  samples: [{ location: "129+88 2' RCL", contract: 'T201900111', source: 'York - Principio' }],
  fieldTests: [{
    location: '129+88',
    contract: 'NCC-24-09',
    nuclear_data: { station: "12+50 2' LCL", road: 'SR 1' }
  }],
  cores: [{ station: "129+88 2' RCL", location: 'SR 1 north of Dover', contract: 'T201900111' }]
});
assert.ok(termsOf('location', fromStations).indexOf("129+88 2' RCL") < 0);
assert.ok(termsOf('location', fromStations).indexOf('129+88') < 0);
assert.ok(termsOf('location', fromStations).indexOf("12+50 2' LCL") < 0);
assert.ok(termsOf('location', fromStations).indexOf('SR 1 north of Dover') >= 0);
assert.ok(termsOf('road', fromStations).indexOf('SR 1') >= 0);
assert.ok(termsOf('contract', fromStations).indexOf('T201900111') >= 0);
assert.ok(termsOf('source', fromStations).indexOf('York - Principio') >= 0);

const existingStation = glossary.matchField("129+88 2' RCL", ["129+88 2' RCL", 'SR 1 north of Dover']);
assert.strictEqual(existingStation.status, 'none');
assert.strictEqual(existingStation.used, false);
assert.strictEqual(existingStation.term, "129+88 2' RCL");

const stationKept = glossary.applyToValues(sheets.fieldsOf(soil), {
  location: "129+88 2' RCL",
  contract: 'T201900111'
}, [
  { kind: 'location', term: "129+88 2' RCL", active: true },
  { kind: 'location', term: 'SR 1 north of Dover', active: true },
  { kind: 'contract', term: 'T201900111', active: true }
]);
assert.strictEqual(stationKept.values.location, "129+88 2' RCL");
assert.ok(!stationKept.matches.location);
assert.strictEqual(stationKept.values.contract, 'T201900111');

const preSql = require('fs').readFileSync(require('path').join(__dirname, '..', 'sql', 'glossary.sql'), 'utf8');
assert.ok(preSql.indexOf('CREATE TABLE IF NOT EXISTS public.labtrak_glossary') >= 0);
assert.ok(preSql.indexOf('labtrak_glossary_refresh') >= 0);
assert.strictEqual(preSql.replace(/\s+/g, ' ').trim(), sql.replace(/\s+/g, ' ').trim());

const projectSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261208_labtrak_glossary_project.sql'), 'utf8');
const preProjectSql = require('fs').readFileSync(require('path').join(__dirname, '..', 'sql', 'glossary-project.sql'), 'utf8');
assert.strictEqual(preProjectSql.replace(/\s+/g, ' ').trim(), projectSql.replace(/\s+/g, ' ').trim());
assert.ok(/labtrak_glossary_from_project/.test(projectSql));
assert.ok(/trg_labtrak_glossary_project/.test(projectSql));
assert.ok(/NEW\.contract/.test(projectSql));
assert.ok(/NEW\.road/.test(projectSql));
assert.ok(/NEW\.contractor/.test(projectSql));
assert.ok(/NEW\.fa_project/.test(projectSql));
assert.ok(!/NEW\.location/.test(projectSql));
assert.ok(!/NEW\.project_manager/.test(projectSql));
assert.ok(!/NEW\.email_distribution/.test(projectSql));
assert.ok(!/borelog_/i.test(projectSql));
assert.ok(!/field_tests/.test(projectSql));

assert.ok(/CREATE TABLE IF NOT EXISTS public\.labtrak_glossary/.test(sql));
assert.ok(/st_current_role\(\)/.test(sql));
assert.ok(/labtrak_glossary_refresh/.test(sql));
assert.ok(/FROM public\.projects/.test(sql));
assert.ok(/FROM public\.samples/.test(sql));
assert.ok(/FROM public\.approved_sources/.test(sql));
assert.ok(/FROM public\.st_users/.test(sql));
assert.ok(/FROM public\.concrete_sets/.test(sql));
assert.ok(/FROM public\.field_tests/.test(sql));
assert.ok(/FROM public\.core_drills/.test(sql));
assert.ok(/FROM public\.concrete_cylinders/.test(sql));
assert.ok(/lab_data->>'agg_type'/.test(sql));
assert.ok(/section_techs/.test(sql));
assert.ok(/labtrak_glossary_pick/.test(sql));
assert.ok(/labtrak_glossary_has_col/.test(sql));
assert.ok(/information_schema\.columns/.test(sql));
assert.ok(/density_data->>'fa_project'/.test(sql));
assert.ok(/nuclear_data->>'fa'/.test(sql));
assert.ok(/CREATE OR REPLACE FUNCTION public\.labtrak_glossary_refresh/.test(sql));
assert.ok(/ON CONFLICT \(kind, term_norm\) DO NOTHING/.test(sql));
assert.ok(/labtrak_glossary_is_station/.test(sql));
assert.ok(/Station point locations/.test(sql));
assert.ok(!/labtrak_glossary_put\('location', r\.station/.test(sql));
assert.ok(!/nuclear_data->>'station'/.test(sql));
assert.ok(!/SELECT contract, fa_project, contractor, road, location, material_type, sampled_by/.test(sql));
assert.ok(!/borelog_/i.test(sql));
assert.ok(!/geotrak_/i.test(sql));
assert.ok(!/sos_letters/.test(sql));

assert.ok(/id="glossarySqlSection"/.test(html));
assert.ok(/Copy Glossary SQL/.test(html));
assert.ok(/copyGlossarySql\(\)/.test(html));
assert.ok(/20261204_labtrak_glossary\.sql/.test(html));
assert.ok(/20261208_labtrak_glossary_project\.sql/.test(html));
assert.ok(/id="glossarySql"/.test(html));
assert.ok(/id="glossaryProjectSql"/.test(html));
assert.ok(/fetchGlossarySqlPart/.test(html));
assert.ok(/glossaryRememberProject/.test(html));
assert.ok(/await glossaryRememberProject\(data\)/.test(html));
assert.ok(/available from the jump/.test(html));
assert.ok(/id="glossaryTermList"/.test(html));
assert.ok(/id="gl_term"/.test(html));
assert.ok(/id="gl_kind"/.test(html));
assert.ok(/glossaryAddTerm\(\)/.test(html));
assert.ok(/glossaryRefreshFromLabTrak\(\)/.test(html));
assert.ok(/js\/labtrak-glossary\.js\?v=20261208d/.test(html));
assert.ok(/looksLikeStation/.test(html));
assert.ok(/Station point locations are not glossary terms/.test(html));
assert.ok(/glossaryFetchReportStores/.test(html));
assert.ok(/glossarySelectPages\('samples'/.test(html));
assert.ok(/glossarySelectPages\('field_tests'/.test(html));
assert.ok(/glossarySelectPages\('concrete_sets'/.test(html));
assert.ok(/glossaryStripMissingColumn/.test(html));
assert.ok(/saved soil, field, and concrete reports/.test(html));
assert.ok(/js\/hand-sheet-page\.js\?v=20261208c/.test(html));
assert.ok(/js\/hand-sheet\.js\?v=20261204a/.test(html));
assert.ok(/glossarySqlSection/.test(html));
assert.ok(/showGlossarySection/.test(html));
assert.ok(/id="glossaryOverlay"/.test(html));
assert.ok(/id="btnOpenGlossary"/.test(html));
assert.ok(/openGlossaryScreen\(\)/.test(html));
assert.ok(/closeGlossaryScreen\(\)/.test(html));

const setupChunk = html.split('id="setupOverlay"')[1].split('id="settingsGroupOverlay"')[0];
const glossaryChunk = html.split('id="glossaryOverlay"')[1].split('id="userOverlay"')[0];
assert.ok(/id="btnOpenGlossary"/.test(setupChunk), 'Settings has a control that opens glossary');
assert.ok(!/id="glossaryTermList"/.test(setupChunk), 'Settings must not embed the glossary list');
assert.ok(!/id="gl_term"/.test(setupChunk), 'Settings must not embed add/edit');
assert.ok(!/max-height:280px/.test(setupChunk));
assert.ok(/id="glossaryTermList"/.test(glossaryChunk), 'full list lives on the glossary screen');
assert.ok(/id="gl_term"/.test(glossaryChunk));
assert.ok(/glossaryAddTerm\(\)/.test(glossaryChunk));
assert.ok(/Copy Glossary SQL/.test(glossaryChunk));
assert.ok(!/max-height:280px/.test(glossaryChunk));
assert.ok(!/guideVoice|Speak/.test(glossaryChunk), 'Speak stays off the glossary screen');
assert.ok(/Settings does not show a Speak control/.test(html));
assert.ok(/localStorage\.setItem\(GUIDE_SPEAK_KEY, '0'\)/.test(html));
assert.ok(/body:not\(\.guide-speak-on\) \.guide-voice-fab/.test(css));
assert.ok(/@media print \{[\s\S]*#phoneTabBar[\s\S]*display:\s*none !important/.test(css));
assert.ok(/#app\.on-home #phoneTabBar/.test(css));
assert.ok(/#setupOverlay,\s*\n\s*#glossaryOverlay/.test(css) || /#glossaryOverlay/.test(css));

assert.ok(/LabTrakGlossary/.test(page));
assert.ok(/applyToValues/.test(page));
assert.ok(/scoreAgainstGlossary/.test(page));
assert.ok(/collectRecentForTech/.test(page));
assert.ok(/stripMissingColumn/.test(page));
assert.ok(/techNamesFrom/.test(page));
assert.ok(/currentUser/.test(page));
assert.ok(/hs-field-note/.test(page));
assert.ok(/data-hs-keep/.test(page));
assert.ok(/Nothing is saved until you confirm/.test(page));
assert.ok(/hsConfirmRead/.test(page));
assert.ok(!/auto-save|autosave/i.test(page));

const soilField = sheets.fieldsOf(soil).find(function (f) { return f.id === 'contract'; });
assert.strictEqual(soilField.glossary, 'contract');
assert.strictEqual(sheets.fieldsOf(soil).find(function (f) { return f.id === 'technician'; }).glossary, 'technician');
assert.ok(!sheets.fieldsOf(soil).find(function (f) { return f.id === 'depth'; }).glossary);

assert.ok(glossary.nameMatches('Mills', 'J. Mills'));
assert.ok(glossary.nameMatches('John Smith', 'Smith'));
assert.ok(!glossary.nameMatches('Mills', 'Millstone'));
assert.deepStrictEqual(glossary.techNamesFrom({ technician: 'Jon Smth' }, 'Garcia'), ['Jon Smth']);
assert.deepStrictEqual(glossary.techNamesFrom({}, 'Garcia'), ['Garcia']);
assert.deepStrictEqual(glossary.techNamesFrom({}, ''), []);

const millRecent = glossary.collectRecentForTech({
  samples: [
    { contract: 'T202270302', contractor: 'Diamond Materials', source: 'York - Principio', sampled_by: 'Mills', created_at: '2026-12-01' },
    { contract: 'T201512101', contractor: 'Diamond Materials', source: 'York - Principio', sampled_by: 'J. Mills', created_at: '2026-11-28' },
    { contract: 'T202270301', contractor: 'Allan Myers', source: 'Cedar Hill', sampled_by: 'Garcia', created_at: '2026-12-02' }
  ],
  fieldTests: [
    { contract: 'NCC-24-09', contractor: 'Allan Myers', sampled_by: 'Mills', created_at: '2026-11-20' }
  ],
  concreteSets: [
    { contract: 'T201512101', mix_design: 'B-4500', sampled_by: 'Mills', supplier: 'Heritage Concrete Co', created_at: '2026-11-18' }
  ]
}, ['Mills']);
assert.ok(termsOf('contract', millRecent).indexOf('T202270302') >= 0);
assert.ok(termsOf('contract', millRecent).indexOf('T201512101') >= 0);
assert.ok(termsOf('contract', millRecent).indexOf('NCC-24-09') >= 0);
assert.ok(termsOf('contract', millRecent).indexOf('T202270301') < 0);
assert.ok(termsOf('contractor', millRecent).indexOf('Diamond Materials') >= 0);
assert.ok(termsOf('source', millRecent).indexOf('York - Principio') >= 0);
assert.ok(termsOf('mix', millRecent).indexOf('B-4500') >= 0);

const withoutRecent = glossary.matchField('T20227030', ['T202270301', 'T202270302']);
assert.strictEqual(withoutRecent.term, 'T202270301');
const recentWins = glossary.matchField('T20227030', ['T202270301', 'T202270302'], ['T202270302']);
assert.strictEqual(recentWins.term, 'T202270302');
assert.strictEqual(recentWins.recent, true);
assert.ok(recentWins.used);
assert.ok(glossary.noteForMatch(recentWins).indexOf('recent samples') >= 0);

const heritageGlobal = glossary.matchField('Heritage Conrete', ['Heritage Concrete', 'Heritage Concrete Co']);
assert.strictEqual(heritageGlobal.term, 'Heritage Concrete');
const heritageRecent = glossary.matchField('Heritage Conrete', ['Heritage Concrete', 'Heritage Concrete Co'], ['Heritage Concrete Co']);
assert.strictEqual(heritageRecent.term, 'Heritage Concrete Co');
assert.ok(heritageRecent.recent);

const globalCloser = glossary.matchField('Diamond Materials', ['Diamond Materials', 'Allan Myers'], ['Allan Myers']);
assert.strictEqual(globalCloser.term, 'Diamond Materials');
assert.ok(!globalCloser.recent);

const recentSoil = glossary.applyToValues(sheets.fieldsOf(soil), {
  contract: 'T20227030',
  technician: 'Mills',
  contractor: 'Diamnd Matrials',
  source: 'York Principio'
}, [
  { kind: 'contract', term: 'T202270301', active: true },
  { kind: 'contract', term: 'T202270302', active: true },
  { kind: 'contractor', term: 'Allan Myers', active: true },
  { kind: 'contractor', term: 'Diamond Materials', active: true },
  { kind: 'source', term: 'Allan Myers - Cedar Hill', active: true },
  { kind: 'source', term: 'York - Principio', active: true },
  { kind: 'technician', term: 'Mills', active: true },
  { kind: 'technician', term: 'Garcia', active: true }
], {
  recentRows: millRecent
});
assert.strictEqual(recentSoil.values.contract, 'T202270302');
assert.ok(recentSoil.matches.contract.recent);
assert.strictEqual(recentSoil.values.contractor, 'Diamond Materials');
assert.ok(recentSoil.matches.contractor.recent);
assert.strictEqual(recentSoil.values.source, 'York - Principio');
assert.ok(recentSoil.matches.source.recent);
assert.ok(glossary.noteForMatch(recentSoil.matches.contract).indexOf('T20227030') >= 0);
assert.ok(glossary.noteForMatch(recentSoil.matches.contract).indexOf('recent samples') >= 0);

const emptyGlossaryStillScores = glossary.applyToValues(sheets.fieldsOf(soil), {
  contract: 'T2015121O1',
  technician: 'Mills'
}, [], { recentRows: millRecent });
assert.strictEqual(emptyGlossaryStillScores.values.contract, 'T201512101');
assert.ok(emptyGlossaryStillScores.matches.contract.recent);

assert.ok(/more likely than not/.test(page));
assert.ok(/If the handwritten read is clear, it is kept/.test(page));
assert.ok(/Recent samples do not override a clear read/.test(page));
assert.ok(/more likely than not/.test(html));
assert.ok(/A clear handwritten read is kept/.test(html));
assert.ok(/window\.glossaryStoresFromPage/.test(html));

assert.strictEqual(glossary.MAJORITY, 0.5);
assert.ok(glossary.ocrEquivalent('T2O227O3O2', 'T202270302'));
assert.ok(glossary.ocrEquivalent('T2015121O1', 'T201512101'));
assert.ok(!glossary.ocrEquivalent('T201709502', 'T201609002'));
assert.ok(glossary.isClearRead('T201709502', 'T201609002'));
assert.ok(!glossary.isClearRead('T2O227O3O2', 'T202270302'));
assert.ok(!glossary.isClearRead('T20227030', 'T202270302'));
assert.ok(glossary.isClearRead('209F', '209C'));
assert.ok(!glossary.glossaryMoreLikelyThanNot('T201709502', 'T201609002', 0.8));
assert.ok(glossary.glossaryMoreLikelyThanNot('T20227030', 'T202270302', 0.9));
assert.ok(!glossary.glossaryMoreLikelyThanNot('T20227030', 'T202270302', 0.5));

const shelineClear = glossary.matchField('T201709502', ['T201609002', 'T201709502']);
assert.strictEqual(shelineClear.term, 'T201709502');
assert.strictEqual(shelineClear.used, false);
assert.strictEqual(shelineClear.status, 'exact');

const shelineRecent = glossary.matchField('T201709502', ['T201609002'], ['T201609002']);
assert.strictEqual(shelineRecent.term, 'T201609002');
assert.strictEqual(shelineRecent.recent, true);
assert.ok(shelineRecent.score > glossary.MAJORITY);
assert.ok(shelineRecent.score + glossary.RECENT_BOOST > 0.9);
assert.notStrictEqual(shelineRecent.status, 'close');
assert.strictEqual(shelineRecent.used, false, 'recent-sample boost must not override a clear contract read');

const shelineSoil = glossary.applyToValues(sheets.fieldsOf(soil), {
  contract: 'T201709502',
  technician: 'Sheline',
  material: '209F'
}, [
  { kind: 'contract', term: 'T201609002', active: true },
  { kind: 'contract', term: 'T201709501', active: true },
  { kind: 'material', term: '209C', active: true },
  { kind: 'technician', term: 'Sheline', active: true }
], {
  recentRows: [
    { kind: 'contract', term: 'T201609002', active: true },
    { kind: 'material', term: '209C', active: true },
    { kind: 'technician', term: 'Sheline', active: true }
  ]
});
assert.strictEqual(shelineSoil.values.contract, 'T201709502');
assert.strictEqual(shelineSoil.matches.contract.used, false);
assert.ok(glossary.noteForMatch(shelineSoil.matches.contract).indexOf('used T201609002') < 0);
assert.strictEqual(shelineSoil.values.material, '209F');
assert.strictEqual(shelineSoil.matches.material.used, false);

const ocrStillFolds = glossary.matchField('T2O227O3O2', ['T202270302'], ['T201609002']);
assert.strictEqual(ocrStillFolds.term, 'T202270302');
assert.ok(ocrStillFolds.used);

console.log('labtrak-glossary tests passed');
