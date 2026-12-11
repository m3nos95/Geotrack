/**
 * R-18 competency evaluation checklists: templates, marks, sign rules, due dates,
 * the printable supporting record, and the on-device draft cache.
 * Pure logic, no DOM. The UI is js/modules/r18-checklists-ui.js. Tables and the
 * locked sign/revise rules are in supabase/migrations/20261214_r18_eval_checklists.sql.
 *
 * IP rule: AASHTO standards are copyrighted. Starter steps are short reminders written
 * in our own words for observing a tech. They are NOT the standard and do not quote it.
 * Every template carries the designation + edition, and every screen and printout says
 * the current AASHTO standard governs.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.R18Checklists = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const GOVERNS_NOTE = 'This checklist is a short summary in our own words to guide observation. ' +
    'It is not the AASHTO standard. The current edition of the AASHTO standard governs; ' +
    'the evaluator should have it on hand.';
  // Methods the lab runs that are NOT on DelDOT's AASHTO scope. They are allowed only through the
  // admin-edited in-house list (table r18_inhouse_methods) and are tagged everywhere they show.
  const IN_HOUSE_LABEL = 'In-house (not on AASHTO scope)';
  const IN_HOUSE_PRINT_NOTE = 'In-house method. This method is not on DelDOT\'s AASHTO scope of accreditation, and this record does not claim accreditation.';
  const INHOUSE_DEFAULTS = [
    { key: 'T-99', designation: 'AASHTO T 99', title: 'Moisture-density relations of soil, standard rammer', section: 'soil' },
    { key: 'T-180', designation: 'AASHTO T 180', title: 'Moisture-density relations of soil, modified rammer', section: 'soil' },
    { key: 'T-272', designation: 'AASHTO T 272', title: 'One-point Proctor check against a family of curves', section: 'field' },
    { key: 'T-23', designation: 'AASHTO T 23', title: 'Making and curing concrete test specimens in the field', section: 'concrete' },
    { key: 'T-224', designation: 'AASHTO T 224', title: 'Correction for coarse particles in the soil compaction test', section: 'field' },
    { key: 'T-267', designation: 'AASHTO T 267', title: 'Organic content of soil by loss on ignition', section: 'soil' },
    { key: 'T-310', designation: 'AASHTO T 310', title: 'In-place density and moisture by nuclear methods', section: 'field' },
    { key: 'R-75', designation: 'AASHTO R 75', title: 'Developing a family of curves', section: 'field' }
  ];

  const RESULTS = [
    { id: 'pass', label: 'Pass', mark: 'P' },
    { id: 'fail', label: 'Fail', mark: 'F' },
    { id: 'na', label: 'N/A', mark: 'N/A' }
  ];
  const DEFAULT_INTERVAL_MONTHS = 24;
  const DUE_SOON_DAYS = 60;
  const MAX_STEP_CHARS = 140;
  const MAX_STEPS = 40;
  const MAX_PHOTOS = 4;
  const DRAFT_PREFIX = 'r18cl:v1:draft:';
  const TEMPLATE_CACHE_PREFIX = 'r18cl:v1:templates:';

  // Shared bookends, in our own words.
  const OPEN = [
    'Has the current edition of the method available and can say what it covers',
    'Picks equipment that suits the method and is inside its calibration / check date'
  ];
  const CLOSE = [
    'Records readings on the correct form, complete and legible',
    'Calculations, rounding, and reported values are correct',
    'Cleans up and returns equipment to service'
  ];

  // Method-specific middle steps: generic observation points, our wording, no quotes, no numbers.
  // Keys are scope template keys (js/r18-scope.js). EQUIV maps ASTM / alias keys onto the same steps.
  const STARTERS = {
    'T-23': ['Samples and mixes the fresh concrete before making specimens', 'Uses clean molds of the right size, set level', 'Fills in the right number of layers and consolidates each one the way the slump calls for', 'Strikes off and finishes the tops, and marks each specimen for identification', 'Starts initial curing right away, protected, in the right temperature range', 'Moves specimens gently and keeps them in the curing conditions until they go to the lab'],
    'T-224': ['Separates the coarse fraction on the correct sieve', 'Dries and weighs the coarse and fine fractions to get the percentages', 'Gets the moisture and bulk specific gravity of the coarse fraction', 'Applies the correction to maximum dry density and optimum moisture', 'Reports the corrected values with the uncorrected values and the percentages used'],
    'T-267': ['Prepares and dries the soil, then grinds it to pass the right sieve', 'Weighs a clean, dry crucible and records the mass', 'Dries the specimen in the crucible and weighs it again', 'Ignites in the furnace at the set temperature for the set time', 'Cools in a desiccator and weighs promptly', 'Computes the organic content from the mass lost'],
    'T-310': ['Confirms the gauge passed its daily standard count check and is logged', 'Prepares a smooth, level test site and fills gaps with fine material', 'Drives the pin and places the probe at the right depth for the lift', 'Takes readings in the correct mode and count time', 'Applies moisture or density corrections that apply', 'Follows radiation safety and gauge security rules at all times'],
    'R-75': ['Gathers Proctor curves for soils that belong to one family', 'Plots the curves together on one chart with the same scales', 'Draws the line of optimums and checks the family boundaries', 'Checks spacing and shape of the curves for consistency', 'Documents which curves make up the family and why'],
    'T-99': ['Splits the sample into portions for several moisture contents', 'Mixes each portion evenly and lets moisture equalize first', 'Picks the mold that fits the material and uses the lighter rammer', 'Uses the right layers and blows per layer, spread evenly', 'Trims level with the collar off and weighs mold and soil', 'Takes a moisture sample from the middle of each specimen', 'Plots the curve and reads maximum density and optimum moisture', 'Applies the oversize correction when the method calls for it'],
    'T-180': ['Splits the sample into portions for several moisture contents', 'Mixes each portion evenly and lets moisture equalize first', 'Picks the mold that fits the material and uses the heavier rammer', 'Uses the right layers and blows per layer, spread evenly', 'Trims level with the collar off and weighs mold and soil', 'Takes a moisture sample from the middle of each specimen', 'Plots the curve and reads maximum density and optimum moisture', 'Applies the oversize correction when the method calls for it'],
    'T-272': ['Takes a representative soil sample from the test location', 'Mixes to an even moisture and keeps it from drying out', 'Compacts one specimen with the matching mold, rammer, layers and blows', 'Trims level, weighs mold and soil, takes a middle moisture sample', 'Computes dry density and moisture for that single point', 'Plots the point on the soil family chart and picks the nearest curve', 'Reads maximum density and optimum moisture and notes how close the point sits'],
    'T-265': ['Uses a clean, dry, weighed container', 'Specimen size is right for the largest particle', 'Dries at the set temperature until mass stops changing', 'Weighs promptly after cooling, lid on if needed'],
    'T-89': ['Prepares and mixes the soil to an even, workable state', 'Checks cup drop height before starting', 'Spreads and grooves the pat cleanly with the grooving tool', 'Turns the crank at a steady rate and counts blows to closure', 'Takes moisture samples at several blow counts across the range'],
    'T-90': ['Uses soil from the same prepared batch as the liquid limit', 'Rolls threads at an even pace to the target thread size', 'Recognizes the crumbling point correctly', 'Combines crumbled threads for moisture and repeats as required'],
    'T-88': ['Splits or quarters to a representative test portion', 'Separates fines and coarse fractions as the method directs', 'Uses the correct sieve stack in order and sets up the hydrometer test correctly', 'Takes hydrometer readings at the right times and keeps the temperature in check', 'Checks total mass against the starting mass'],
    'T-100': ['Prepares the sample as the method directs and records its mass', 'Uses a flask that has been calibrated and is in date', 'Removes trapped air from the soil and water mix completely', 'Brings the flask contents to the method temperature and reads it', 'Weighs the flask and contents on a suitable balance', 'Calculates specific gravity and applies the temperature correction'],
    'R-58': ['Dries the sample without overheating it', 'Breaks up lumps without crushing particles', 'Separates the portions the method asks for with the right sieve', 'Keeps every fraction so none is lost', 'Labels and stores each portion for the next test'],
    'R-76': ['Chooses a splitter or the quartering method that suits the material', 'Mixes the sample before reducing it', 'Keeps the whole sample moving through the splitter, no spilled material', 'Repeats until the portion is the size needed', 'Labels both the test portion and the reserve'],
    'T-11': ['Dries the sample and records the starting dry mass', 'Washes over the nested sieves without losing material', 'Uses a wetting agent only if the method calls for it', 'Dries the washed sample and records the final mass'],
    'T-27': ['Reduces the sample to a proper test size', 'Uses the correct sieve stack in order', 'Avoids overloading any sieve; splits loads if needed', 'Shakes long enough and checks by hand sieving if required', 'Checks the total of fractions against the starting mass'],
    'T-19': ['Picks the measure that matches the aggregate size', 'Dries the sample and mixes it', 'Fills the measure the way the method directs (rodding or shoveling)', 'Strikes off level without pressing down on the surface', 'Weighs the measure and calculates unit weight and voids'],
    'T-84': ['Soaks the sample for the full time', 'Brings the sample to a saturated surface-dry condition and checks it', 'Fills the pycnometer or flask, removes air, and brings to temperature', 'Weighs each stage on a suitable balance', 'Dries to a constant mass and calculates specific gravity and absorption'],
    'T-85': ['Soaks the sample for the full time', 'Surface-dries the particles with a cloth, keeping them damp-free but not dry', 'Weighs in air and in water with the basket correctly submerged', 'Dries to a constant mass', 'Calculates specific gravity and absorption'],
    'T-96': ['Chooses the correct grading and charge for the sample', 'Washes, dries and weighs the starting sample', 'Loads the drum and spheres and runs the right number of revolutions', 'Sieves the sample after the run and weighs what is retained', 'Calculates percent loss'],
    'T-255': ['Takes a representative sample and weighs it right away', 'Dries on a pan or in the oven without losing material', 'Dries until the mass stops changing', 'Weighs when cool and calculates moisture content'],
    'T-119': ['Dampens the cone and base and holds the cone firmly', 'Fills in the right number of layers and rods each one', 'Strikes off and lifts the cone straight up at a steady rate', 'Measures slump promptly and to the right point'],
    'T-152': ['Calibrated meter; checks the gauge before the test', 'Fills and consolidates in layers as directed', 'Strikes off and cleans the rim before closing', 'Brings to pressure and reads at the right time', 'Applies the aggregate correction factor if one applies'],
    'T-196': ['Fills the bowl in layers and consolidates each one', 'Strikes off level and cleans the rim before closing', 'Adds the water and alcohol the method calls for without disturbing the concrete', 'Rolls and agitates until the reading settles', 'Reads the level correctly and applies any correction'],
    'T-121': ['Uses a measure of the right size with a known volume', 'Fills and consolidates in layers as directed', 'Strikes off level and cleans the outside', 'Weighs and calculates density and yield correctly'],
    'T-309': ['Uses a thermometer that is inside its check date', 'Places the sensor with enough concrete cover all round', 'Leaves it long enough for the reading to settle', 'Reads and records within the allowed time'],
    'R-100': ['Samples concrete correctly before making specimens', 'Uses molds of the right size, level and clean', 'Fills in layers with the right consolidation for the slump', 'Finishes the top and marks each specimen', 'Starts initial curing in the right temperature range', 'Protects specimens and moves them gently'],
    'T-22': ['Checks specimen ends, caps or pads, and dimensions', 'Centers the specimen in the machine', 'Loads at the set rate without shock', 'Records maximum load and fracture type', 'Calculates strength from the measured area'],
    'R-60': ['Takes the sample from the right point in the load or discharge', 'Takes more than one portion and combines them', 'Keeps the sample covered and protected from drying and contamination', 'Starts the tests within the allowed time', 'Labels the sample with source, time and location'],
    'R-71': ['Picks the sampling method that suits the cement and its container', 'Takes portions from the right spots', 'Keeps the sample dry and sealed against moisture', 'Combines and mixes portions into a representative sample', 'Labels the sample and records source and lot'],
    'M-201': ['Reads and records the temperature and humidity of the room or cabinet', 'Reads the water storage tank temperature', 'Checks the sprays or fog are working and nothing is dripping on specimens', 'Checks the water in tanks is clean and saturated as the method directs', 'Writes the readings on the log with the date and initials'],
    'R-115': ['Weighs the materials and checks the water temperature', 'Uses the mixer and paddle that suit the batch', 'Adds materials in the order the method directs', 'Runs the mixer at the right speeds for the right times', 'Scrapes the bowl and paddle as the method directs']
  };
  // Same procedure, different standard body (ASTM / alias designations on the scope).
  const EQUIV = {
    'C-39': 'T-22', 'C-143': 'T-119', 'C-138': 'T-121', 'C-231': 'T-152', 'C-173': 'T-196', 'C-1064': 'T-309', 'C-31': 'R-100',
    'C-172': 'R-60', 'C-183': 'R-71', 'C-511': 'M-201', 'C-305': 'R-115', 'C-192': 'R-39'
  };
  // Family steps for methods with no hand-written steps. Short, no numbers, our wording.
  const FAMILY = {
    asphalt_binder: ['Conditions the sample as the method directs before testing', 'Checks the bath, vessel or instrument is ready, level and in calibration', 'Keeps temperature and timing within what the method allows', 'Handles hot material and equipment safely with the right protective gear', 'Reads or records the result at the correct point in the test'],
    emulsified_asphalt: ['Mixes the sample gently so it is uniform before taking a portion', 'Prepares the apparatus, screens or solutions the method calls for', 'Keeps temperature and timing within what the method allows', 'Weighs portions on a balance that suits the quantity', 'Cleans and dries equipment between portions so results are not carried over'],
    asphalt_mixture: ['Warms or splits the sample to a workable, representative portion', 'Checks the oven, balance or apparatus is ready and in date', 'Handles hot material and equipment safely', 'Weighs, measures or counts in the order the method directs', 'Records readings and works out the result on the lab form'],
    soil: ['Prepares the sample as the method directs', 'Uses equipment that is clean, in date and suited to the sample', 'Follows the method order without skipping steps', 'Weighs on a balance that suits the quantity', 'Works out the result from the readings'],
    aggregate: ['Prepares and reduces the sample as the method directs', 'Uses equipment that is clean, in date and suited to the sample size', 'Follows the method order without skipping steps', 'Weighs on a balance that suits the quantity', 'Works out the result from the readings'],
    xrf: ['Prepares the sample the way the method directs (drying, grinding, pressing or fusing)', 'Checks the instrument is warmed up and standardized with reference materials', 'Runs the sample and a check sample in the right order', 'Reads the results for each oxide and compares the check sample to its reference', 'Follows chemical and instrument safety rules'],
    cement_chem: ['Prepares the sample the way the method directs', 'Uses balances, crucibles and furnaces that are clean and in date', 'Follows the method order and timing without skipping steps', 'Reads and records results carefully', 'Follows chemical and furnace safety rules'],
    cement_physical: ['Prepares the cement and mixing equipment as the method directs', 'Controls room, water and material temperature as the method requires', 'Mixes, molds or tests in the order the method directs', 'Measures with apparatus that is clean, in date and set up correctly', 'Reads and records results at the right time'],
    concrete_lab: ['Prepares materials and equipment as the method directs', 'Controls temperature and handling time as the method requires', 'Makes, conditions or tests the specimen in the order the method directs', 'Measures with apparatus that is clean, in date and set up correctly', 'Reads and records results at the right time'],
    concrete_fresh: ['Takes a representative portion and starts promptly', 'Uses equipment that is clean, dampened or calibrated as the method directs', 'Follows the method order and timing without skipping steps', 'Measures and reads the result correctly', 'Records the result with the time and location'],
    uhpc: ['Prepares molds, caps or equipment as the method directs', 'Handles specimens gently and keeps them in the right conditions', 'Follows the method order and loading or curing rules without skipping steps', 'Uses a machine that is in calibration and suited to this material', 'Records results and any unusual behavior']
  };
  function familyFor(method) {
    const k = String(method && method.key || '');
    if (/#XRF$/.test(k)) return 'xrf';
    const sec = method && method.section;
    if (sec === 'concrete' && /^(T-277|T-303|T-358|C-1202|C-1260|C-1231|C-192|R-39)/.test(k)) return 'concrete_lab';
    if (sec === 'concrete') return 'concrete_fresh';
    if (sec === 'slag_cement') return 'cement_physical';
    return FAMILY[sec] ? sec : 'soil';
  }
  function resolveKey(key) { const k = normCode(key); return EQUIV[k] || k; }
  function hasSpecific(key) { return Object.prototype.hasOwnProperty.call(STARTERS, resolveKey(key)); }
  // 'specific' = hand-written steps; 'family' = generic steps for the section.
  function starterKind(key) { return hasSpecific(key) ? 'specific' : 'family'; }
  function hasStarter() { return true; }
  function stepId(i) { return 's' + String(i + 1).padStart(2, '0'); }

  function starterSteps(key, method) {
    const middle = hasSpecific(key) ? STARTERS[resolveKey(key)] : FAMILY[familyFor(method || (typeof R18Scope !== 'undefined' ? R18Scope.byKey(normCode(key)) : null) || { key: key })];
    return OPEN.concat(middle, CLOSE).map(function (text, i) { return { id: stepId(i), text: text, ref: '' }; });
  }

  function str(v) { return v == null ? '' : String(v); }
  function trim(v) { return str(v).trim(); }
  function normCode(code) { return trim(code).toUpperCase().replace(/\s+/g, '-').replace(/^(AASHTO|ASTM)-/, ''); }
  // e.g. "AASHTO T 99-22"; designations with a qualifier read "AASHTO T 59 (Sieve Test), ed. 22".
  // (edition blank → "..., edition not set").
  function labelWithEdition(tpl) {
    const d = trim(tpl && tpl.designation);
    const ed = trim(tpl && tpl.edition);
    if (!ed) return d + ', edition not set';
    return /[()]/.test(d) ? d + ', ed. ' + ed : d + '-' + ed;
  }

  // `scope` is an entry from R18Scope.METHODS (the DelDOT scope of accreditation).
  // `catalogMethod` is the matching Accredited methods row, if the catalog has one.
  function starterTemplate(scope, labId, catalogMethod) {
    const key = normCode(scope && scope.key);
    return {
      labId: str(labId),
      methodId: catalogMethod && catalogMethod.id != null ? str(catalogMethod.id) : null,
      methodCode: key,
      designation: trim(scope && scope.designation),
      edition: '',
      version: 1,
      title: trim(scope && scope.title),
      steps: starterSteps(key, scope),
      intervalMonths: DEFAULT_INTERVAL_MONTHS,
      status: 'draft',
      supersedesId: null,
      notes: (scope && scope.inHouse ? 'In-house method, not on the AASHTO scope. ' : '') + (starterKind(key) === 'specific' ? 'Starter steps.' : 'Generic starter steps for this kind of test. Add steps specific to your lab.') +
        ' Check them against the current edition, set the edition, then activate.'
    };
  }

  // New edition: copy steps, version + 1, edition cleared so the admin must set it.
  function cloneTemplate(tpl, allVersions) {
    const same = (allVersions || []).filter(function (t) { return t.labId === tpl.labId && t.methodCode === tpl.methodCode; });
    const top = same.reduce(function (m, t) { return Math.max(m, Number(t.version) || 0); }, Number(tpl.version) || 1);
    return {
      labId: tpl.labId, methodId: tpl.methodId || null, methodCode: tpl.methodCode,
      designation: tpl.designation, edition: '', version: top + 1, title: tpl.title,
      steps: (tpl.steps || []).map(function (s) { return { id: s.id, text: s.text, ref: s.ref || '' }; }),
      intervalMonths: tpl.intervalMonths || DEFAULT_INTERVAL_MONTHS, status: 'draft', supersedesId: tpl.id || null,
      notes: 'Cloned from version ' + (tpl.version || 1) + (tpl.edition ? ' (' + tpl.edition + ')' : '') + '. Update steps for the new edition.'
    };
  }

  function templateErrors(tpl, forStatus) {
    const errs = [];
    const status = forStatus || (tpl && tpl.status) || 'draft';
    const steps = (tpl && tpl.steps) || [];
    if (!trim(tpl && tpl.designation)) errs.push('Designation is required, e.g. AASHTO T 99.');
    if (!steps.length) errs.push('Add at least one step.');
    if (steps.length > MAX_STEPS) errs.push('Keep it to ' + MAX_STEPS + ' steps or fewer.');
    const ids = new Set();
    steps.forEach(function (s, i) {
      const t = trim(s && s.text);
      if (!t) errs.push('Step ' + (i + 1) + ' is blank.');
      if (t.length > MAX_STEP_CHARS) errs.push('Step ' + (i + 1) + ' is too long. Write a short step in your own words, not text from the standard.');
      if (ids.has(s.id)) errs.push('Step ' + (i + 1) + ' has a duplicate id.');
      ids.add(s.id);
    });
    const months = Number(tpl && tpl.intervalMonths);
    if (!(months >= 1 && months <= 60)) errs.push('Re-evaluation interval must be 1 to 60 months.');
    if (status === 'active' && !/^\d{2}(\d{2})?$/.test(trim(tpl && tpl.edition))) {
      errs.push('Set the edition year from your copy of the standard (e.g. 22 for T 99-22) before activating.');
    }
    return errs;
  }


  // ── Sync scope into Accredited methods (admin only) ─────────────────────────
  // Pure planning: given the scope, the in-house list, the catalog and the checklist rows,
  // say what would be added and linked. Applying the plan only inserts catalog rows and
  // fills empty method_id links. It never deletes or renames a catalog row.
  const SYNC_SECTION = {
    asphalt_binder: 'hotmix', emulsified_asphalt: 'hotmix', asphalt_mixture: 'hotmix',
    soil: 'soil', aggregate: 'aggregate', cement_chem: 'chem', cement_physical: 'chem',
    slag_cement: 'chem', concrete: 'concrete', uhpc: 'concrete', field: 'field'
  };
  // Report certification blocks list catalog rows with no report keys on every report.
  // New rows get a key that no report uses, so adding the scope does not change reports.
  const SYNC_REPORT_KEY = 'r18_only';
  const IN_HOUSE_NOT_ACCREDITED = 'not accredited';

  function catalogCodeOf(key) { return normCode(key); }
  function sameCode(a, b) {
    const n = function (x) { return trim(x).toUpperCase().replace(/\s+/g, '-'); };
    return !!n(a) && n(a) === n(b);
  }
  function findCatalogRow(catalog, key) {
    const k = catalogCodeOf(key);
    return (catalog || []).find(function (m) { return m && sameCode(m.code, k); }) || null;
  }

  // opts: { labId, scope (R18Scope.METHODS), inhouse (rows), catalog (all rows incl. inactive),
  //         templates, evals, trainings, includeInhouse: [keys] }
  function planCatalogSync(opts) {
    opts = opts || {};
    const labId = str(opts.labId);
    const catalog = (opts.catalog || []).filter(function (m) { return m && str(m.labId || m.lab_id || labId) === labId; });
    let order = catalog.reduce(function (m, r) { return Math.max(m, Number(r.sortOrder != null ? r.sortOrder : r.sort_order) || 0); }, 0);
    const add = [];
    const link = {};   // key -> catalog id (existing or planned)
    const wanted = [];
    (opts.scope || []).forEach(function (m) { wanted.push({ key: m.key, designation: m.designation, title: m.title, section: m.section, inHouse: false }); });
    const ihKeys = (opts.includeInhouse || []).map(normCode);
    (opts.inhouse || []).forEach(function (r) {
      const key = normCode(r.methodCode || r.key);
      if (r.active === false || ihKeys.indexOf(key) < 0) return;
      if (wanted.some(function (w) { return w.key === key; })) return;
      const d = INHOUSE_DEFAULTS.filter(function (x) { return x.key === key; })[0];
      wanted.push({ key: key, designation: r.designation, title: r.title || '', section: (d && d.section) || 'field', inHouse: true });
    });
    const already = [];
    wanted.forEach(function (w) {
      const hit = findCatalogRow(catalog, w.key);
      if (hit) { link[w.key] = str(hit.id); already.push({ key: w.key, id: str(hit.id), active: hit.active !== false, inHouse: w.inHouse }); return; }
      order += 1;
      const id = 'meth-' + labId + '-' + w.key;
      add.push({
        id: id, labId: labId, code: w.key, designation: trim(w.designation), title: trim(w.title) + (w.inHouse ? ' (' + IN_HOUSE_LABEL + ')' : ''),
        section: SYNC_SECTION[w.section] || 'soil', reportKeys: [SYNC_REPORT_KEY], active: true, sortOrder: order,
        inHouse: w.inHouse
      });
      link[w.key] = id;
    });
    const idFor = function (code) { const k = normCode(code); return Object.prototype.hasOwnProperty.call(link, k) ? link[k] : null; };
    const tplLinks = (opts.templates || []).filter(function (t) {
      const id = idFor(t.methodCode); return id && str(t.methodId) !== id && !t.methodId;
    }).map(function (t) { return { id: t.id, methodCode: t.methodCode, methodId: idFor(t.methodCode) }; });
    const evalLinks = (opts.evals || []).filter(function (e) {
      const id = idFor(e.methodCode); return id && !e.methodId && e.status === 'draft';
    }).map(function (e) { return { id: e.id, methodCode: e.methodCode, methodId: idFor(e.methodCode) }; });
    const signedLocked = (opts.evals || []).filter(function (e) {
      const id = idFor(e.methodCode); return id && !e.methodId && e.status !== 'draft';
    }).length;
    const byEval = {};
    (opts.evals || []).forEach(function (e) { byEval[str(e.id)] = e; });
    const trainingLinks = (opts.trainings || []).filter(function (t) {
      const eid = t.evaluationId || t.evaluation_id;
      if (!eid || t.methodId || t.method_id) return false;
      const e = byEval[str(eid)];
      if (!e) return false;
      return !!idFor(e.methodCode);
    }).map(function (t) {
      const e = byEval[str(t.evaluationId || t.evaluation_id)];
      return { id: t.id, methodId: idFor(e.methodCode), methodCode: e.methodCode };
    });
    return {
      add: add, already: already, templateLinks: tplLinks, evalLinks: evalLinks, trainingLinks: trainingLinks,
      signedLocked: signedLocked,
      changes: add.length + tplLinks.length + evalLinks.length + trainingLinks.length
    };
  }

  function activeTemplateFor(templates, labId, code) {
    const c = normCode(code);
    return (templates || []).find(function (t) { return t.labId === str(labId) && t.methodCode === c && t.status === 'active'; }) || null;
  }

  function scopeApi() {
    if (typeof R18Scope !== 'undefined' && R18Scope) return R18Scope;
    try { return typeof require === 'function' ? require('./r18-scope.js') : null; } catch (e) { return null; }
  }
  function isOnScope(code) { const sc = scopeApi(); return !!(sc && sc.byKey(normCode(code))); }
  // 'scope' = on DelDOT's AASHTO scope. Anything else that has a checklist is in-house.
  function scopeKindOf(code) { return isOnScope(code) ? 'scope' : 'in_house'; }
  // Methods a checklist may exist for: the scope plus the admin's active in-house list.
  function methodAllowed(code, inhouse) {
    const c = normCode(code);
    if (isOnScope(c)) return true;
    return (inhouse || []).some(function (m) { return m.active !== false && normCode(m.methodCode || m.key) === c; });
  }
  function snapshotOf(tpl) {
    return {
      scope_kind: scopeKindOf(tpl.methodCode),
      designation: tpl.designation, edition: tpl.edition, title: tpl.title || '', version: tpl.version,
      interval_months: tpl.intervalMonths || DEFAULT_INTERVAL_MONTHS,
      steps: (tpl.steps || []).map(function (s) { return { id: s.id, text: s.text, ref: s.ref || '' }; }),
      note: GOVERNS_NOTE
    };
  }

  function todayKey(now) {
    const d = now ? new Date(now) : new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function newEvaluation(opts) {
    const tpl = opts.template;
    const person = opts.person || {};
    if (!tpl || tpl.status !== 'active') throw new Error('Pick an active checklist template.');
    const snap = snapshotOf(tpl);
    return {
      id: opts.id,
      labId: str(opts.labId || tpl.labId),
      r18UserId: str(person.id),
      techName: trim(person.name),
      techLabtrakUserId: person.labtrakUserId ? str(person.labtrakUserId) : null,
      methodId: tpl.methodId || null,
      methodCode: tpl.methodCode,
      templateId: tpl.id,
      templateVersion: tpl.version,
      templateSnapshot: snap,
      kind: opts.kind === 'training' ? 'training' : 'evaluation',
      evalDate: opts.date || todayKey(opts.now),
      location: trim(opts.location),
      evaluatorName: trim(opts.evaluatorName),
      evaluatorAppUserId: opts.evaluatorAppUserId ? str(opts.evaluatorAppUserId) : null,
      steps: snap.steps.map(function (s) { return { id: s.id, result: '', note: '' }; }),
      overall: '',
      comments: '',
      photos: [],
      evaluatorSignature: null,
      techAck: null,
      nextDue: null,
      status: 'draft',
      revision: 1,
      revisionOf: null,
      revisionReason: ''
    };
  }

  function isLocked(ev) { return !!ev && ev.status !== 'draft'; }

  function setMark(ev, id, result, note) {
    if (isLocked(ev)) throw new Error('This evaluation is signed and locked.');
    if (result !== undefined && result !== '' && !RESULTS.some(function (r) { return r.id === result; })) throw new Error('Bad mark ' + result);
    const s = (ev.steps || []).find(function (x) { return x.id === id; });
    if (!s) throw new Error('No step ' + id);
    if (result !== undefined) s.result = result;
    if (note !== undefined) s.note = str(note).slice(0, 500);
    if (ev.overall && suggestedOverall(ev) === 'fail') ev.overall = 'fail';
    return ev;
  }

  function progress(ev) {
    const steps = (ev && ev.steps) || [];
    const marked = steps.filter(function (s) { return s.result; }).length;
    return {
      total: steps.length, marked: marked,
      pass: steps.filter(function (s) { return s.result === 'pass'; }).length,
      fail: steps.filter(function (s) { return s.result === 'fail'; }).length,
      na: steps.filter(function (s) { return s.result === 'na'; }).length,
      done: steps.length > 0 && marked === steps.length
    };
  }

  function suggestedOverall(ev) {
    const p = progress(ev);
    if (p.fail) return 'fail';
    return p.done ? 'pass' : '';
  }

  // Mirrors r18_eval_sign. The server is the authority; this gives clear messages first.
  function signErrors(ev, signatureName) {
    const errs = [];
    if (!ev) return ['No evaluation.'];
    if (ev.status !== 'draft') errs.push('Already signed.');
    const p = progress(ev);
    const snapSteps = (ev.templateSnapshot && ev.templateSnapshot.steps) || [];
    if (p.total !== snapSteps.length) errs.push('Every checklist step needs a mark.');
    if (!p.done) errs.push((p.total - p.marked) + ' step(s) still need pass, fail, or N/A.');
    if (ev.overall !== 'pass' && ev.overall !== 'fail') errs.push('Pick an overall result.');
    if (p.fail && ev.overall === 'pass') errs.push('A failed step means the overall result is fail.');
    if (!trim(ev.evaluatorName)) errs.push('Evaluator name is blank.');
    if (!trim(ev.techName)) errs.push('Technician is blank.');
    if (!trim(signatureName)) errs.push('Type your name to sign.');
    (ev.steps || []).forEach(function (s, i) {
      if (s.result === 'fail' && !trim(s.note)) errs.push('Step ' + (i + 1) + ' failed: add a short note saying what was missed.');
    });
    return errs;
  }

  function addMonths(dateKey, months) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(dateKey));
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]) - 1 + Number(months || 0), d = Number(m[3]);
    const ty = y + Math.floor(mo / 12), tm = ((mo % 12) + 12) % 12;
    const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
    return ty + '-' + String(tm + 1).padStart(2, '0') + '-' + String(Math.min(d, last)).padStart(2, '0');
  }

  function nextDueFor(ev) {
    if (!ev || ev.overall !== 'pass') return null;
    if (ev.nextDue) return ev.nextDue;
    const months = Number(ev.templateSnapshot && ev.templateSnapshot.interval_months) || DEFAULT_INTERVAL_MONTHS;
    return addMonths(ev.evalDate, months);
  }

  function daysBetween(fromKey, toKey) {
    const a = Date.parse(str(fromKey).slice(0, 10) + 'T00:00:00Z');
    const b = Date.parse(str(toKey).slice(0, 10) + 'T00:00:00Z');
    if (isNaN(a) || isNaN(b)) return null;
    return Math.round((b - a) / 86400000);
  }

  // Latest signed record per person + method → current / due_soon / overdue / failed.
  function dueList(evals, today, soonDays) {
    const day = today || todayKey();
    const soon = soonDays == null ? DUE_SOON_DAYS : soonDays;
    const latest = {};
    (evals || []).forEach(function (e) {
      if (!e || e.status !== 'signed' || e.kind === 'training') return;
      const k = e.r18UserId + '|' + e.methodCode;
      const cur = latest[k];
      if (!cur || str(e.evalDate) > str(cur.evalDate) || (str(e.evalDate) === str(cur.evalDate) && (e.revision || 1) > (cur.revision || 1))) latest[k] = e;
    });
    return Object.keys(latest).map(function (k) {
      const e = latest[k];
      const due = e.overall === 'pass' ? (e.nextDue || nextDueFor(e)) : null;
      const days = due ? daysBetween(day, due) : null;
      const state = e.overall !== 'pass' ? 'failed' : days < 0 ? 'overdue' : days <= soon ? 'due_soon' : 'current';
      return { evaluation: e, r18UserId: e.r18UserId, techName: e.techName, methodCode: e.methodCode, label: labelWithEdition(e.templateSnapshot || {}), inHouse: !!(e.templateSnapshot && e.templateSnapshot.scope_kind === 'in_house'), nextDue: due, days: days, state: state };
    }).sort(function (a, b) {
      const order = { overdue: 0, failed: 1, due_soon: 2, current: 3 };
      return order[a.state] - order[b.state] || str(a.nextDue).localeCompare(str(b.nextDue)) || a.techName.localeCompare(b.techName);
    });
  }

  // Row for the existing r18_trainings table so roster, Training & Evals status and the
  // report certification block keep working unchanged.
  function trainingRowFor(ev, id) {
    const snap = ev.templateSnapshot || {};
    return {
      id: id,
      userId: ev.r18UserId,
      methodId: ev.methodId,
      testMethod: labelWithEdition(snap),
      kind: ev.kind === 'training' ? 'training' : 'evaluation',
      result: ev.kind === 'training' ? '' : ev.overall,
      completedDate: ev.evalDate ? new Date(ev.evalDate + 'T12:00:00Z').toISOString() : null,
      expiresDate: ev.nextDue ? new Date(ev.nextDue + 'T12:00:00Z').toISOString() : null,
      certifiedBy: ev.evaluatorName,
      notes: 'Checklist ' + (ev.kind === 'training' ? 'training' : 'evaluation') + ', template v' + ev.templateVersion + ', record rev ' + (ev.revision || 1) + '. Supporting record is in LabTrak.' + (snap.scope_kind === 'in_house' ? ' ' + IN_HOUSE_LABEL + '.' : ''),
      evaluationId: ev.id
    };
  }

  // ── on-device drafts (iPad / offline) ───────────────────────────────────────
  function saveDraftLocal(storage, ev, pending) {
    if (!storage || !ev || !ev.id) return false;
    try { storage.setItem(DRAFT_PREFIX + ev.id, JSON.stringify({ ev: ev, pending: pending !== false, savedAt: new Date().toISOString() })); return true; }
    catch (e) { return false; }
  }
  function loadDraftsLocal(storage) {
    const out = [];
    if (!storage) return out;
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k || k.indexOf(DRAFT_PREFIX) !== 0) continue;
      try { const v = JSON.parse(storage.getItem(k)); if (v && v.ev) out.push(v); } catch (e) {}
    }
    return out;
  }
  function dropDraftLocal(storage, id) { try { storage && storage.removeItem(DRAFT_PREFIX + id); } catch (e) {} }
  // Server copy wins once signed; a newer pending local draft wins over an older server draft.
  function mergeDrafts(serverRows, localRows) {
    const byId = {};
    (serverRows || []).forEach(function (e) { byId[e.id] = { ev: e, pending: false }; });
    (localRows || []).forEach(function (l) {
      const s = byId[l.ev.id];
      if (!s) { byId[l.ev.id] = l; return; }
      if (s.ev.status !== 'draft') return;
      if (l.pending && str(l.savedAt) > str(s.ev.updatedAt)) byId[l.ev.id] = l;
    });
    return Object.keys(byId).map(function (k) { return byId[k]; });
  }

  // ── printable supporting record (black on white) ────────────────────────────
  function esc(s) {
    return str(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function fmtDate(key) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(key));
    return m ? (Number(m[2]) + '/' + Number(m[3]) + '/' + m[1]) : '';
  }
  function fmtStamp(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  }
  function markLabel(r) { const x = RESULTS.find(function (o) { return o.id === r; }); return x ? x.label : '—'; }
  function safeImg(src) { return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(str(src)) ? src : ''; }

  function printHtml(ev, opts) {
    opts = opts || {};
    const snap = ev.templateSnapshot || {};
    const steps = snap.steps || [];
    const marks = {};
    (ev.steps || []).forEach(function (s) { marks[s.id] = s; });
    const p = progress(ev);
    const sig = ev.evaluatorSignature || {};
    const ack = ev.techAck || {};
    const statusLine = ev.status === 'signed' ? 'Signed and locked'
      : ev.status === 'superseded' ? 'Superseded by a later revision. Kept for the audit trail.'
      : 'DRAFT. Not signed. Not a valid record.';
    const rows = steps.map(function (s, i) {
      const m = marks[s.id] || {};
      return '<tr><td class="n">' + (i + 1) + '</td><td>' + esc(s.text) + (s.ref ? ' <span class="ref">(§' + esc(s.ref) + ')</span>' : '') +
        '</td><td class="m">' + esc(markLabel(m.result)) + '</td><td>' + esc(m.note) + '</td></tr>';
    }).join('');
    const sigImg = safeImg(sig.drawn);
    const ackImg = safeImg(ack.drawn);
    const photos = (ev.photos || []).map(function (ph) {
      const src = safeImg(ph && ph.src);
      return src ? '<figure><img src="' + src + '" alt=""><figcaption>' + esc(ph.caption) + '</figcaption></figure>' : '';
    }).join('');
    const audit = (opts.audit || []).map(function (a) {
      return '<tr><td>' + esc(fmtStamp(a.at)) + '</td><td>' + esc(a.action) + '</td><td>' + esc(a.actorName) + '</td></tr>';
    }).join('');
    const inHouse = snap.scope_kind === 'in_house';
    const kindLabel = ev.kind === 'training' ? 'Training record' : 'Competency evaluation record';
    return '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(kindLabel + ' ' + ev.techName + ' ' + labelWithEdition(snap)) + '</title>' +
      '<style>' + PRINT_CSS + '</style></head><body><main class="r18cl-print">' +
      '<header><div><div class="lab">' + esc(opts.labName || 'Materials Laboratory') + '</div>' +
      '<h1>' + esc(kindLabel) + '</h1><div class="sub">AASHTO R 18 technician ' + (ev.kind === 'training' ? 'training' : 'competency') + ' record</div></div>' +
      '<div class="status">' + esc(statusLine) + '</div></header>' +
      '<table class="meta"><tr><th>Technician</th><td>' + esc(ev.techName) + '</td><th>Method</th><td>' + esc(labelWithEdition(snap)) + '</td></tr>' +
      '<tr><th>Evaluator</th><td>' + esc(ev.evaluatorName) + '</td><th>Title</th><td>' + esc(snap.title) + '</td></tr>' +
      '<tr><th>Date</th><td>' + esc(fmtDate(ev.evalDate)) + '</td><th>Checklist</th><td>Template v' + esc(ev.templateVersion) + ' · record rev ' + esc(ev.revision || 1) + '</td></tr>' +
      '<tr><th>Location</th><td>' + esc(ev.location) + '</td><th>Next due</th><td>' + esc(fmtDate(ev.nextDue)) + '</td></tr></table>' +
      (inHouse ? '<p class="note inhouse-note"><b>' + esc(IN_HOUSE_LABEL) + '.</b> ' + esc(IN_HOUSE_PRINT_NOTE) + '</p>' : '') +
      (ev.revisionOf ? '<p class="rev">Correction of an earlier signed record. Reason: ' + esc(ev.revisionReason) + '</p>' : '') +
      '<p class="note">' + esc(GOVERNS_NOTE) + ' Observed by the evaluator; a written test alone is not a competency evaluation.</p>' +
      '<table class="steps"><thead><tr><th class="n">#</th><th>Step observed</th><th class="m">Result</th><th>Note</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="tally">' + p.pass + ' pass · ' + p.fail + ' fail · ' + p.na + ' N/A of ' + p.total + ' steps</p>' +
      '<table class="meta"><tr><th>Overall result</th><td class="overall">' + esc(ev.overall ? markLabel(ev.overall) : '—') + '</td></tr>' +
      '<tr><th>Comments</th><td>' + esc(ev.comments) + '</td></tr></table>' +
      (photos ? '<section class="photos">' + photos + '</section>' : '') +
      '<section class="sigs"><div class="sig"><div class="lbl">Evaluator signature</div>' +
      (sigImg ? '<img src="' + sigImg + '" alt="">' : '<div class="typed">' + esc(sig.name) + '</div>') +
      '<div class="line">' + esc(sig.name || '') + (sig.signed_at ? ' · ' + esc(fmtStamp(sig.signed_at)) : '') + '</div></div>' +
      '<div class="sig"><div class="lbl">Technician acknowledgement</div>' +
      (ackImg ? '<img src="' + ackImg + '" alt="">' : '<div class="typed">' + esc(ack.name) + '</div>') +
      '<div class="line">' + esc(ack.name || 'Not yet acknowledged') + (ack.acked_at ? ' · ' + esc(fmtStamp(ack.acked_at)) : '') +
      (ack.how ? ' · ' + (ack.how === 'own_login' ? 'own LabTrak login' : 'in person') : '') + '</div></div></section>' +
      (audit ? '<h2>Audit trail</h2><table class="audit"><tbody>' + audit + '</tbody></table>' : '') +
      '<footer>Record ' + esc(ev.id) + (ev.contentHash ? ' · SHA-256 ' + esc(ev.contentHash) : '') +
      ' · Generated by LabTrak' + (opts.build ? ' ' + esc(opts.build) : '') + '. Keep at least 5 years.</footer>' +
      '</main></body></html>';
  }

  const PRINT_CSS = [
    '@page{size:letter;margin:12mm}',
    '*{box-sizing:border-box}',
    '.inhouse-note{border:2px solid #000;padding:6px 8px}',
    'html,body{background:#fff;color:#000;margin:0;font:11pt/1.35 Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    '.r18cl-print{max-width:7.9in;margin:0 auto;padding:10px}',
    'header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px}',
    'h1{font-size:16pt;margin:2px 0}h2{font-size:12pt;margin:12px 0 4px}',
    '.lab{font-weight:700;font-size:10pt;text-transform:uppercase;letter-spacing:.04em}.sub{font-size:9.5pt}',
    '.status{border:1.5px solid #000;padding:4px 8px;font-weight:700;font-size:9.5pt;max-width:2.6in;text-align:center}',
    'table{width:100%;border-collapse:collapse;margin:6px 0}th,td{border:1px solid #000;padding:4px 6px;text-align:left;vertical-align:top}',
    '.meta th{width:16%;background:#fff;font-size:9.5pt}.steps thead th{border-bottom:2px solid #000}',
    '.n{width:28px;text-align:center}.m{width:64px;text-align:center;font-weight:700}.ref{font-size:9pt}',
    '.note{font-size:9pt;border:1px solid #000;padding:5px 7px;margin:8px 0}.rev{font-weight:700}',
    '.tally{font-size:9.5pt;margin:2px 0 6px}.overall{font-weight:700;font-size:12pt}',
    '.photos{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.photos figure{margin:0;width:31%}.photos img{width:100%;border:1px solid #000}.photos figcaption{font-size:8.5pt}',
    '.sigs{display:flex;gap:16px;margin-top:12px;page-break-inside:avoid}.sig{flex:1}.sig .lbl{font-size:9pt;font-weight:700}',
    '.sig img{height:54px;max-width:100%;display:block;filter:grayscale(1) contrast(2)}.sig .typed{height:54px;font:italic 20pt Georgia,serif;display:flex;align-items:flex-end}',
    '.sig .line{border-top:1px solid #000;font-size:9pt;padding-top:2px}',
    '.audit td{font-size:8.5pt;padding:2px 5px}',
    'footer{margin-top:10px;font-size:8pt;word-break:break-all}',
    'tr{page-break-inside:avoid}'
  ].join('');

  return {
    GOVERNS_NOTE: GOVERNS_NOTE, RESULTS: RESULTS, STARTERS: STARTERS, OPEN: OPEN, CLOSE: CLOSE,
    DEFAULT_INTERVAL_MONTHS: DEFAULT_INTERVAL_MONTHS, DUE_SOON_DAYS: DUE_SOON_DAYS, MAX_STEP_CHARS: MAX_STEP_CHARS,
    MAX_STEPS: MAX_STEPS, MAX_PHOTOS: MAX_PHOTOS, DRAFT_PREFIX: DRAFT_PREFIX, TEMPLATE_CACHE_PREFIX: TEMPLATE_CACHE_PREFIX,
    normCode: normCode, hasStarter: hasStarter, starterKind: starterKind, STARTER_EQUIV: EQUIV, FAMILY: FAMILY, starterSteps: starterSteps, starterTemplate: starterTemplate,
    cloneTemplate: cloneTemplate, templateErrors: templateErrors,
    planCatalogSync: planCatalogSync, SYNC_REPORT_KEY: SYNC_REPORT_KEY, IN_HOUSE_NOT_ACCREDITED: IN_HOUSE_NOT_ACCREDITED,
    IN_HOUSE_LABEL: IN_HOUSE_LABEL, INHOUSE_DEFAULTS: INHOUSE_DEFAULTS, isOnScope: isOnScope, scopeKindOf: scopeKindOf, methodAllowed: methodAllowed,
    activeTemplateFor: activeTemplateFor, snapshotOf: snapshotOf, labelWithEdition: labelWithEdition,
    newEvaluation: newEvaluation, isLocked: isLocked, setMark: setMark, progress: progress,
    suggestedOverall: suggestedOverall, signErrors: signErrors, addMonths: addMonths, nextDueFor: nextDueFor,
    daysBetween: daysBetween, dueList: dueList, trainingRowFor: trainingRowFor, todayKey: todayKey,
    saveDraftLocal: saveDraftLocal, loadDraftsLocal: loadDraftsLocal, dropDraftLocal: dropDraftLocal,
    mergeDrafts: mergeDrafts, printHtml: printHtml, PRINT_CSS: PRINT_CSS, esc: esc
  };
});
