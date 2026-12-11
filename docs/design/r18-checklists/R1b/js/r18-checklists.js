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
  // Every scope + in-house method has its own steps (R1b seed refresh, checked against the
  // AASHTO 46th Edition (2026) list of technical changes and current ASTM pages, 2026-12-11).
  const STARTERS = {
    'T-99': ['Prepares the sample and sets aside the oversize the chosen method removes', 'Splits the material into portions for several moisture contents', 'Mixes each portion evenly and lets moisture equalize first', 'Picks the mold that fits the method and uses the lighter rammer', 'Places the right layers and blows per layer, spread evenly over the surface', 'Removes the collar, trims level, and weighs mold and soil', 'Uses the whole specimen for moisture when the current edition allows, else a middle sample', 'Plots the curve and reads maximum dry density and optimum moisture', 'Applies the oversize correction when the method calls for it'],
    'T-180': ['Prepares the sample and sets aside the oversize the chosen method removes', 'Splits the material into portions for several moisture contents', 'Mixes each portion evenly and lets moisture equalize first', 'Picks the mold that fits the method and uses the heavier rammer', 'Places the right layers and blows per layer, spread evenly over the surface', 'Removes the collar, trims level, and weighs mold and soil', 'Uses the whole specimen for moisture when the current edition allows, else a middle sample', 'Plots the curve and reads maximum dry density and optimum moisture', 'Applies the oversize correction when the method calls for it'],
    'T-272': ['Takes a representative soil sample from the test location', 'Removes oversize on the sieve that matches the family of curves used', 'Mixes to an even moisture and keeps it from drying out', 'Compacts one point with the mold, rammer, layers and blows the curves were built with', 'Trims level, weighs mold and soil, and takes a moisture sample', 'Computes dry density and moisture for that single point', 'Plots the point on the family chart and picks the curve it falls on or nearest', 'Checks the point lies in the moisture window the method requires, else compacts another', 'Reads maximum dry density and optimum moisture from the chosen curve'],
    'T-23': ['Samples and remixes the fresh concrete before making specimens', 'Uses clean, sound molds of the right size set on a level, firm surface', 'Picks rodding or vibration based on the measured slump', 'Fills in the right number of layers and consolidates each one fully', 'Taps the mold sides to close voids left by the rod or vibrator', 'Strikes off and finishes the tops, then marks each specimen', 'Starts initial curing right away, protected, in the right temperature range', 'Keeps a curing temperature record for the initial period', 'Moves specimens gently to the lab within the allowed time'],
    'T-224': ['Confirms which sieve defines oversize for the compaction method used', 'Separates the oversize from the field or lab sample without losing fines', 'Weighs both fractions and works out the percent oversize by dry mass', 'Gets the bulk specific gravity and moisture of the oversize fraction', 'Checks the oversize percent is inside the range the method allows', 'Applies the correction to maximum dry density with the right equation', 'Applies the moisture correction or uses a combined moisture when allowed', 'Reports corrected and uncorrected values with the percentages used'],
    'T-267': ['Prepares and dries the soil, then grinds it to pass the right sieve', 'Weighs a clean, dry crucible and records its mass', 'Places a specimen of the right size in the crucible', 'Oven-dries the specimen and crucible and weighs them again', 'Ignites in the muffle furnace at the set temperature for the set time', 'Cools in a desiccator and weighs promptly to limit moisture pickup', 'Handles hot crucibles with tongs and furnace protection', 'Computes organic content from the mass lost on ignition'],
    'T-310': ['Confirms the gauge passed its daily standard count and the result is logged', 'Prepares a smooth, level site and fills small voids with fine material', 'Chooses direct transmission or backscatter as the method and lift call for', 'Drives the pin with the guide plate and seats the probe at the right depth', 'Takes readings for the set count time and turns the gauge as directed', 'Applies moisture or density offsets that apply to this material', 'Checks gauge moisture against an oven moisture when the method calls for it', 'Follows radiation safety, dosimetry and gauge security rules at all times'],
    'R-75': ['Gathers moisture-density curves for soils that look and act alike', 'Checks each curve was run with the same compaction method', 'Plots the curves together on one chart with the same scales', 'Draws the line of optimums through the peaks', 'Checks curve spacing and shape so the family is consistent', 'Removes or flags curves that do not fit the family', 'Uses the family name and terms the current edition uses', 'Documents which curves make up the family, with dates and sources'],
    'R-58': ['Air-dries or dries the sample at a low enough heat to avoid changing it', 'Breaks up lumps with a rubber-covered pestle without crushing particles', 'Separates on the sieve the next test calls for', 'Repeats grinding and sieving until the fine fraction is free of aggregations', 'Keeps every fraction so none is lost', 'Records masses of the fractions as the method directs', 'Labels and stores each portion for the next test'],
    'T-88': ['Splits to a representative portion of the right size', 'Separates the coarse and fine fractions on the right sieve', 'Soaks the fine portion with dispersing agent for the full time', 'Disperses with the stirring apparatus for the set time', 'Fills the cylinder, mixes end over end, and starts the timer', 'Takes hydrometer readings at the set times and records temperature', 'Applies composite and temperature corrections to the readings', 'Washes, dries and sieves the hydrometer material afterward', 'Checks the total of fractions against the starting mass'],
    'T-89': ['Prepares the soil from the fine fraction and mixes to an even, workable state', 'Checks and sets the cup drop height before starting', 'Spreads the pat to the right depth with no trapped air', 'Cuts the groove cleanly with the right grooving tool', 'Turns the crank at a steady rate and counts blows to the closure length', 'Takes a moisture sample from the closed part of the groove', 'Repeats at several moisture contents across the blow range', 'Plots the flow curve, or uses the one-point method when allowed'],
    'T-90': ['Uses soil from the same prepared batch as the liquid limit test', 'Takes a small mass and shapes it into an ellipsoid', 'Rolls threads on glass at an even pace to the target diameter', 'Rolls with fingers or the device the method allows', 'Recognizes the crumbling point correctly', 'Collects crumbled threads in a covered container right away', 'Repeats to get enough mass and determines moisture content', 'Computes the plasticity index from the liquid and plastic limits'],
    'T-100': ['Prepares the sample as the method directs and records its dry mass', 'Uses a pycnometer that has been calibrated and is in date', 'Mixes soil and water into a slurry and soaks as required', 'Removes entrapped air by vacuum or boiling until bubbles stop', 'Fills to the mark and brings contents to a steady temperature', 'Reads temperature and weighs flask and contents', 'Dries the solids and weighs them if the method calls for it', 'Calculates specific gravity and corrects it to the reference temperature'],
    'T-265': ['Uses a clean, dry container of known mass, with lid if needed', 'Picks a specimen size that suits the largest particle', 'Weighs the moist specimen right away to avoid moisture loss', 'Dries in a controlled oven at the set temperature', 'Dries until the mass stops changing between weighings', 'Cools with lid on or in a desiccator before weighing', 'Calculates moisture content based on dry mass'],
    'R-76': ['Chooses splitting, quartering or the miniature stockpile method for the material', 'Checks moisture state, since damp fine aggregate needs a different method', 'Mixes the sample before reducing it', 'Uses a splitter with the right chute width and feeds it evenly', 'Keeps material moving through the splitter with none spilled or lost', 'Quarters on a clean, hard surface and removes opposite quarters fully', 'Repeats until the portion is the size the test needs', 'Labels both the test portion and the reserve'],
    'T-11': ['Uses an oven, thermometer and balance meeting the rules the method now references', 'Dries the test portion to constant mass and records the dry mass', 'Covers with water and agitates hard enough to free the fines', 'Pours wash water over the nested sieves without letting coarse particles go over', 'Uses a wetting agent only when the procedure calls for it', 'Repeats washing until the wash water runs clear', 'Returns all retained material to the container', 'Dries the washed sample to constant mass and computes the percent passing'],
    'T-19': ['Picks the measure that matches the nominal maximum aggregate size', 'Calibrates the measure volume and records the factor', 'Dries the sample to the right condition and mixes it', 'Fills by rodding, jigging or shoveling as the procedure directs', 'Rods each layer evenly without hitting the bottom hard', 'Levels the surface with fingers or a straightedge as directed', 'Weighs on a balance that meets the referenced requirements', 'Calculates bulk density and voids using the specific gravity'],
    'T-27': ['Uses an oven, thermometer and balance meeting the rules the method now references', 'Reduces the sample to a proper test size', 'Dries to constant mass and records the dry mass', 'Nests the correct sieves in order of opening size', 'Avoids overloading any sieve and splits loads when needed', 'Shakes long enough, and checks sufficiency by hand sieving when required', 'Weighs each fraction and checks the total against the starting mass', 'Combines with the wash test result when both are run'],
    'T-84': ['Uses an oven, thermometer and constant-mass rules the method now references', 'Soaks or keeps the sample wet for the full soaking time', 'Dries the surface evenly with warm air while stirring', 'Uses the cone and tamper to judge the saturated surface-dry point', 'Fills the pycnometer, removes air, and brings it to temperature', 'Weighs each stage on a suitable balance', 'Dries the sample to constant mass after the test', 'Calculates specific gravities and absorption'],
    'T-85': ['Uses an oven, thermometer and constant-mass rules the method now references', 'Removes material finer than the method allows by washing', 'Soaks the sample for the full time', 'Rolls particles in a cloth to a saturated surface-dry state', 'Weighs in air at the saturated surface-dry state without delay', 'Weighs in water with the basket fully submerged and free of air', 'Dries to constant mass and weighs when cool', 'Calculates specific gravities and absorption'],
    'T-96': ['Washes, dries and weighs the starting sample', 'Picks the grading and sphere charge that match the sample', 'Checks the drum and shelf are in good condition', 'Loads sample and spheres and runs the right number of revolutions', 'Sieves on the coarse sieve to remove the worn fines', 'Washes and dries the retained material to constant mass', 'Weighs the retained material', 'Calculates percent loss'],
    'T-255': ['Takes a representative sample of the right size', 'Weighs it right away to avoid moisture loss', 'Picks the heat source: oven, hot plate, or microwave as allowed', 'Stirs during heating so particles do not overheat or fracture', 'Dries without losing material from the container', 'Dries until the mass stops changing between weighings', 'Weighs when cool enough not to harm the balance', 'Calculates total moisture content based on dry mass'],
    'T-105#XRF': ['Prepares the sample by drying, grinding, pressing or fusing as directed', 'Checks the instrument is warmed up and standardized with reference materials', 'Confirms the instrument qualification is current for each oxide', 'Runs a check standard before and after the samples', 'Runs each sample in the set order', 'Compares check results to the certified values and acts on any drift', 'Reads and records the results for each oxide', 'Follows chemical and instrument safety rules'],
    'T-105#LOI': ['Prepares the sample by drying and grinding as directed', 'Ignites a clean crucible and finds its mass', 'Weighs the specimen into the crucible on an analytical balance', 'Places the crucible in the furnace at the set temperature for the set time', 'Uses the corrected procedure for slag or slag-blended cements', 'Cools in a desiccator and weighs promptly', 'Repeats ignition until the mass stops changing when required', 'Calculates loss on ignition and checks duplicates agree'],
    'M-201': ['Reads the mixing room air and water temperatures', 'Reads mixing room relative humidity', 'Reads and records moist cabinet or moist room temperature', 'Checks moist cabinet sprays or fog keep surfaces visibly wet', 'Checks nothing drips onto stored specimens', 'Reads water storage tank temperature', 'Checks tank water is clean and saturated with lime', 'Checks the recorder against the reference thermometer', 'Writes readings on the log with the date and initials'],
    'R-71': ['Picks the sampling method that suits the cement and its container', 'Takes grab or composite samples from the right spots', 'Uses a clean, dry sampling tube or scoop', 'Takes enough mass for all the tests ordered', 'Seals the sample in a moisture-proof container right away', 'Mixes portions into one representative sample when compositing', 'Labels with source, lot, date and sampler', 'Plans testing frequency according to the practice'],
    'R-115': ['Weighs the materials and checks the water temperature', 'Uses the mixer and paddle that suit the batch, clean and dry', 'Places the dry paddle and bowl in mixing position', 'Adds water first, then cement, as the practice directs', 'Runs at slow speed for the set time, then stops to scrape', 'Adds sand over the set period for mortars', 'Changes speed and mixes for the set times', 'Scrapes the bowl and paddle as the practice directs', 'Lets the batch stand covered for the rest time when required'],
    'T-106': ['Checks molds are tight, clean and lightly oiled', 'Mixes the mortar with the mechanical mixer per the mixing practice', 'Checks flow and adjusts water when the cement type requires', 'Fills cube compartments in two layers and tamps in the set pattern', 'Strikes off with a straightedge in a sawing motion', 'Stores molds in the moist cabinet then demolds at the right age', 'Keeps cubes in lime water until test time', 'Checks cube faces are plane and wipes them surface-dry', 'Loads at the set rate on the cube faces that touched the mold', 'Reports strength and drops faulty cubes as the method directs'],
    'T-107': ['Mixes a paste of normal consistency', 'Molds bars in clean, lightly oiled molds with gauge studs set', 'Stores in the moist cabinet for the set time', 'Demolds and takes the initial length reading on the comparator', 'Places bars in the autoclave with water at the set level', 'Raises pressure at the set rate and holds for the set time', 'Cools and releases pressure as the method directs', 'Cools bars in water, surface-dries, and takes the final reading', 'Calculates autoclave expansion'],
    'T-129': ['Checks the Vicat apparatus moves freely and reads zero', 'Weighs cement and measures water', 'Mixes the paste with the mechanical mixer per the mixing practice', 'Forms the paste into a ball and tosses it between hands as directed', 'Fills the ring, trims, and smooths the top without compressing', 'Lowers the plunger and releases it at the right time', 'Reads penetration and checks it falls in the target range', 'Repeats with new paste at other water amounts until it does', 'Reports water as a percent of cement mass'],
    'T-131': ['Prepares paste at normal consistency', 'Molds the specimen in the ring and smooths the top', 'Stores in the moist cabinet between readings', 'Checks the needle is clean, straight and moves freely', 'Takes penetrations at the set intervals, away from earlier spots', 'Records penetration and elapsed time each reading', 'Interpolates initial set from the readings', 'Determines final set when the needle leaves no complete mark', 'Uses the automatic machine only if it meets the qualification'],
    'T-133': ['Checks the flask is clean, dry and identified', 'Fills the flask with the right liquid to the lower stem range', 'Immerses in the water bath and reads the first level', 'Weighs the cement for the test', 'Adds cement in small amounts without splashing or sticking', 'Rolls or swirls the flask to free entrapped air', 'Returns to the bath and reads the final level', 'Calculates density from mass and displaced volume'],
    'T-137': ['Weighs cement, standard sand and water', 'Mixes mortar with the mechanical mixer per the mixing practice', 'Checks flow on the flow table and adjusts water as directed', 'Fills the measure in layers and tamps each layer', 'Taps the sides of the measure as directed', 'Strikes off and cleans the rim', 'Weighs the filled measure', 'Calculates air content from measured and theoretical density'],
    'T-153': ['Checks the apparatus calibration with the reference cement is current', 'Checks the manometer liquid is at the right line', 'Weighs the cement to give the set bed porosity', 'Places paper discs and cement in the cell and compresses with the plunger', 'Draws air through the bed and times the manometer fall', 'Records the time and room temperature', 'Repeats with a new bed as the method directs', 'Calculates specific surface using the calibration constants', 'Uses the automatic apparatus only if it meets the qualification'],
    'T-154': ['Prepares paste at normal consistency', 'Forms pats on clean glass plates with flat tops and tapered edges', 'Stores pats in the moist cabinet between readings', 'Checks both needles are clean and the tips are square and flat', 'Applies the needle lightly in a vertical position', 'Tests at intervals until the light needle leaves no appreciable mark', 'Records initial set at that time', 'Continues with the heavy needle and records final set'],
    'C-1038': ['Prepares mortar of the set proportions with the mixing practice', 'Molds bars in clean molds with gauge studs set and tamps in layers', 'Moist-cures in molds for the set time', 'Demolds, then takes the initial length reading with the comparator', 'Checks the comparator with the reference bar before each set', 'Stores bars in lime-saturated water at the set temperature', 'Takes length readings at the set ages', 'Calculates expansion for each bar and averages them'],
    'C-1437': ['Checks the flow table drops freely and is clean and dry', 'Wipes the table top and places the mold centered', 'Fills the mold in two layers and tamps each as directed', 'Cuts the mortar off level with the top of the mold', 'Wipes the table around the mold and lifts the mold away', 'Drops the table the set number of times in the set period', 'Measures the spread diameters with calipers along the marked lines', 'Calculates flow as the increase in base diameter'],
    'R-39': ['Prepares and conditions materials before batching', 'Weighs batch materials and corrects for aggregate moisture', 'Mixes in the mixer with the set mixing, rest and remix sequence', 'Runs fresh concrete tests on the batch', 'Uses approved molds; cardboard molds are no longer allowed', 'Picks rodding or vibration based on slump and fills in layers', 'Finishes, covers and marks each specimen', 'Demolds at the right age and moves to standard curing', 'Keeps curing temperature and moisture inside the limits'],
    'R-60': ['Takes the sample from the right point in the discharge', 'Takes two or more portions at the set intervals and combines them', 'Avoids the very first and last part of the load', 'Moves the sample to the test site and remixes it', 'Keeps the sample covered, out of sun and wind', 'Starts slump, temperature and air tests within the allowed time', 'Starts molding specimens within the allowed time', 'Wet-sieves oversize aggregate when the test calls for it', 'Labels the sample with source, time and location'],
    'R-100': ['Samples and remixes the concrete before making specimens', 'Uses molds of the right size, clean, level and on firm ground', 'Picks rodding or vibration based on the measured slump', 'Fills in the right layers and consolidates each one fully', 'Taps the mold sides to close voids', 'Strikes off and finishes the top, then marks each specimen', 'Starts initial curing in the right temperature range and logs it', 'Protects specimens from damage, moisture loss and freezing', 'Moves specimens gently to the lab within the allowed time', 'Places specimens in standard curing on arrival'],
    'T-22': ['Keeps specimens moist until testing and tests at the right age', 'Measures diameters and checks length to diameter ratio', 'Checks ends for planeness and squareness, then caps or pads them', 'Cleans bearing blocks and specimen ends', 'Centers the specimen on the lower block', 'Applies load at the set rate without shock', 'Loads to failure and records maximum load', 'Notes the fracture pattern and any defects', 'Calculates strength from the measured area'],
    'T-119': ['Dampens the cone and places it on a flat, moist, non-absorbent base', 'Holds the cone firmly by standing on the foot pieces', 'Fills in three equal layers and rods each through its depth', 'Keeps concrete heaped above the rim while rodding the top layer', 'Strikes off and cleans spilled concrete from around the base', 'Lifts the cone straight up at a steady rate without twisting', 'Measures slump to the displaced center of the top surface', 'Finishes the whole test within the allowed time', 'Repeats on a new portion if the concrete shears off'],
    'T-121': ['Uses a measure of the right size with a calibrated volume', 'Weighs the empty measure', 'Picks rodding or vibration based on slump', 'Fills and consolidates in layers and taps the sides', 'Strikes off level with the plate and cleans the outside', 'Weighs the filled measure on a balance meeting the requirements', 'Calculates density', 'Calculates yield, relative yield, cement content and air content as needed'],
    'T-152': ['Calibrates the meter and checks the gauge reads zero', 'Determines the aggregate correction factor when it applies', 'Fills the bowl in layers and consolidates each one', 'Taps the bowl sides to close voids', 'Strikes off and cleans the rim before clamping the cover', 'Injects water through the petcocks until it flows clear of air', 'Pumps to the initial pressure line and opens the valve', 'Taps the gauge and reads the air content', 'Applies the aggregate correction factor and records the result'],
    'T-196': ['Fills the bowl in layers and rods each one', 'Taps the bowl sides to close voids', 'Strikes off level and cleans the flange', 'Clamps the top part and adds water with the funnel to the mark', 'Adds the right amount of alcohol to control foam', 'Inverts and rolls the meter until the reading stops changing', 'Reads the level at the bottom of the meniscus', 'Repeats rolling until two readings agree', 'Applies any correction and records air content'],
    'T-277': ['Cures specimens as specified and tests at the specified age', 'Cuts the test slice from the right part of the specimen', 'Coats the side and lets the coating cure', 'Vacuum-saturates the slice per the conditioning sequence', 'Mounts the slice in the cells and checks for leaks', 'Fills the cells with the right solutions on the right sides', 'Applies voltage and records current at the set intervals', 'Watches temperature and stops a test that overheats', 'Calculates charge passed and adjusts for diameter if needed'],
    'T-303': ['Crushes and grades the aggregate to the set grading', 'Washes and dries the graded aggregate', 'Mixes mortar with the set proportions and water', 'Molds bars with gauge studs set and tamps in layers', 'Moist-cures, then demolds and reads the zero length', 'Places bars in heated water, then takes the initial reading', 'Moves bars to the heated soak solution and keeps the temperature steady', 'Reads lengths quickly at the set ages', 'Calculates expansion and reports at the set age'],
    'T-309': ['Uses a thermometer that is inside its check date', 'Dampens the container if the test is done in one', 'Places the sensor with enough concrete cover all round', 'Presses concrete gently around the sensor to close voids', 'Leaves the sensor in until the reading settles', 'Reads within the allowed time after sampling', 'Records the temperature with time and location'],
    'T-358': ['Cures specimens as specified and tests at the specified age', 'Marks the quarter points around the top face', 'Keeps specimens saturated, surface-moist but not dripping', 'Checks the probe and meter with the check device', 'Places the probe along the axis at each marked point', 'Takes readings in the set sequence and repeats the rotation', 'Notes the curing condition, since it affects the result', 'Applies corrections and averages readings per the current edition'],
    'C-1231': ['Checks the pad hardness suits the expected strength', 'Checks pads are in good condition and within their reuse limit', 'Checks retainers are clean and free of dents', 'Checks specimen ends for planeness and squareness first', 'Places pads and retainers centered on the specimen', 'Centers the assembly on the lower block', 'Pauses loading partway to check alignment as directed', 'Uses a guard to contain fragments during failure', 'Records pad use count and any pad damage'],
    'C-1856-C-39': ['Molds cubes or cylinders in the molds this practice allows', 'Cures specimens as the practice directs before testing', 'Prepares ends by grinding, since caps are not used for this material', 'Checks ends are plane and square after grinding', 'Measures diameter and length', 'Uses a machine with capacity for very high loads, in calibration', 'Uses a fragment guard during loading', 'Loads at the set rate for this material', 'Records maximum load and fracture pattern'],
    'C-1856-C-511': ['Seals specimens right after casting to prevent moisture loss', 'Keeps them in the initial curing conditions the practice sets', 'Demolds at the right age without damage', 'Moves specimens to the moist room, cabinet, or tank as directed', 'Checks curing temperature and humidity meet the moist storage rules', 'Keeps specimens apart so all surfaces cure evenly', 'Logs curing dates, conditions and readings', 'Labels each specimen with batch and casting date'],
    'R-28': ['Prepares residue from the rolling thin-film oven test', 'Heats the residue only enough to pour and stirs it', 'Weighs residue into the pans at the set mass', 'Preheats the vessel and confirms the temperature set point', 'Loads pans in the rack and seals the vessel', 'Applies pressure and starts timing once conditions are met', 'Releases pressure slowly at the end of aging', 'Degasses the residue in the vacuum oven as directed', 'Pours aged residue into containers for further tests'],
    'R-29': ['Identifies the expected grade and the tests needed', 'Runs original binder tests: flash, viscosity, and shear rheometer', 'Ages a portion in the rolling thin-film oven', 'Runs mass change and shear rheometer on the aged residue', 'Ages residue in the pressure aging vessel', 'Runs shear rheometer and creep stiffness on that residue', 'Runs direct tension when the specification calls for it', 'Finds the high and low temperatures where limits are met', 'Assigns or verifies the grade with the specification table'],
    'T-48': ['Checks the cup is clean and dry', 'Heats the sample to pour without overheating', 'Fills the cup to the fill mark and removes bubbles', 'Sets the thermometer at the right position', 'Heats at the set rate, then slows near the expected point', 'Passes the test flame across the cup at the set intervals', 'Shields the cup from drafts during the test', 'Records the flash point and corrects for barometric pressure'],
    'T-49': ['Heats and pours the sample into the container', 'Cools and conditions in the water bath for the set time', 'Checks the needle is clean, straight and undamaged', 'Checks the load on the needle is correct', 'Brings the needle tip just to the surface', 'Releases for the set time and reads the penetration', 'Takes several readings spaced away from each other and the wall', 'Cleans the needle between readings', 'Averages readings and checks they agree'],
    'T-228': ['Calibrates the pycnometer with water at the test temperature', 'Heats the sample to pour without overheating', 'Fills the pycnometer partway and lets it cool', 'Weighs pycnometer and sample', 'Tops up with water and removes air bubbles', 'Brings to the test temperature in the water bath', 'Weighs pycnometer, sample and water', 'Calculates specific gravity and density'],
    'T-240': ['Checks the oven is level and calibrated with air flow set', 'Heats the sample to pour without overheating', 'Weighs the right amount into each bottle', 'Cools bottles before loading', 'Loads bottles in the carriage and runs for the set time', 'Keeps oven temperature inside the limits during the run', 'Weighs the mass change bottles after cooling', 'Pours and scrapes residue from the bottles into one container', 'Calculates mass change'],
    'T-313': ['Checks the bending beam rheometer with the gauge block and check beam', 'Runs the optional system confidence test when the lab uses it', 'Pours beams in clean, prepared molds', 'Trims beams and demolds without bending them', 'Conditions beams in the bath for the set time', 'Places the beam on supports and applies the seating load', 'Applies the test load and records deflection over time', 'Checks results are valid and repeats when not', 'Reports stiffness and slope at the set loading time'],
    'T-315': ['Checks rheometer temperature with a calibrated temperature detector', 'Picks the plate size and gap for the binder condition', 'Zeros the gap at the test temperature', 'Places the specimen by pouring or using a silicone mold', 'Trims the specimen flush and sets the final gap', 'Brings the specimen to temperature and holds it', 'Runs at the set strain in the linear range', 'Records complex modulus and phase angle', 'Repeats at other temperatures as the grade calls for'],
    'T-316': ['Checks the viscometer and spindle calibration', 'Heats the sample to pour without overheating', 'Weighs the right amount into the chamber', 'Inserts the spindle and lets it come to temperature', 'Picks a speed so torque stays in the valid range', 'Takes several readings at the set intervals', 'Checks readings are steady before recording', 'Reports viscosity with spindle and speed'],
    'T-350': ['Prepares the specimen from residue aged in the thin-film oven', 'Uses the rheometer plates and gap the method sets', 'Brings to the test temperature and conditions', 'Applies the creep and recovery cycles at the low stress', 'Applies the cycles at the high stress without delay', 'Calculates recovery and non-recoverable compliance', 'Handles recovery values outside the normal range as the current edition directs', 'Calculates the stress sensitivity difference'],
    'T-59#DEMULSIBILITY': ['Mixes the emulsion gently so it is uniform', 'Prepares the reagent solution at the right strength', 'Weighs the emulsion into the beaker', 'Brings emulsion and reagent to the test temperature', 'Adds the reagent over the set time while stirring', 'Pours over the sieve and washes away free emulsion', 'Dries the sieve and beaker and weighs the retained residue', 'Calculates demulsibility'],
    'T-59#DENSITY': ['Mixes the emulsion gently so it is uniform', 'Uses a calibrated weight-per-gallon cup', 'Brings the sample to the test temperature', 'Fills the cup without trapping air', 'Seats the lid and wipes off overflow', 'Weighs the filled cup', 'Calculates density'],
    'T-59#RESIDUE-BY-DISTILLATION': ['Mixes the emulsion gently so it is uniform', 'Weighs the still assembly empty', 'Weighs the sample into the still', 'Sets up the burners and condenser as directed', 'Heats at the set rate to reach the end temperature', 'Holds at the end temperature for the set time', 'Measures the oil distillate volume', 'Weighs the still with residue and calculates residue', 'Pours residue for any further testing'],
    'T-59#RESIDUE-BY-EVAPORATION': ['Mixes the emulsion gently so it is uniform', 'Weighs beakers with glass rods', 'Weighs the sample into each beaker', 'Heats in the oven for the set time', 'Stirs the residue and returns to the oven for the set time', 'Cools and weighs', 'Calculates residue and averages duplicates'],
    'T-59#SIEVE-TEST': ['Mixes the emulsion gently so it is uniform', 'Weighs the sieve and pan', 'Wets the sieve with the right wash solution', 'Pours the emulsion through the sieve', 'Washes the sieve until the wash runs clear', 'Dries the sieve and pan in the oven', 'Weighs after cooling', 'Calculates percent retained'],
    'T-59-T-72#SAYBOLT-FUROL': ['Checks the viscometer is clean, level and calibrated', 'Uses water or oil bath medium as the current edition permits', 'Brings the bath to the test temperature', 'Strains the emulsion into the tube', 'Stirs with the thermometer until the sample is at temperature', 'Places the receiving flask and removes the cork', 'Times the flow until the flask fills to the mark', 'Reports viscosity in Saybolt Furol seconds at the test temperature'],
    'R-59': ['Uses solvent recovered from a fresh extraction of the mix', 'Centrifuges to remove fine mineral matter', 'Sets up the distillation flask, condenser and gas flow', 'Heats and distills the solvent at the set rate', 'Starts the gas flow when the temperature reaches the set point', 'Holds conditions for the set time to strip remaining solvent', 'Pours the recovered binder into a container', 'Works in a fume hood with solvent safety rules'],
    'R-79': ['Checks the vacuum dryer seals, chamber and gauge work', 'Weighs the wet specimen', 'Places the specimen in the chamber as directed', 'Runs the drying cycle for the set time', 'Weighs and repeats cycles until the mass stops changing', 'Records the dry mass', 'Cleans the chamber and drains condensed water'],
    'T-30': ['Uses aggregate from extraction or ignition with all fines recovered', 'Dries and weighs the aggregate', 'Washes over the nested sieves to remove fines', 'Dries the washed aggregate to constant mass', 'Sieves on the right stack without overloading', 'Weighs each fraction', 'Checks the total against the starting mass', 'Calculates the gradation, adding the fines from extraction'],
    'T-164': ['Picks the extraction method and an approved solvent, noting the new option', 'Dries the sample and weighs it', 'Adds solvent and lets it soak', 'Runs extraction cycles until the solvent runs clear', 'Collects all fines from the filter and extract', 'Dries the aggregate to constant mass', 'Calculates binder content', 'Works in a fume hood with solvent safety rules'],
    'T-166': ['Dries the specimen to constant mass or uses a known dry mass', 'Weighs the dry specimen in air', 'Submerges in the water bath at the set temperature for the set time', 'Weighs submerged without touching the sides', 'Pats the specimen surface-dry with a damp towel', 'Weighs the saturated surface-dry mass right away', 'Checks absorption and switches method if it is too high', 'Calculates bulk specific gravity'],
    'T-209': ['Calibrates the container in water at the set temperature', 'Separates mix particles by hand without breaking aggregate', 'Cools to room temperature and weighs', 'Covers with water and applies vacuum for the set time', 'Agitates during vacuum to release air', 'Releases vacuum slowly', 'Weighs submerged or filled as the method directs', 'Runs the dry-back procedure for absorptive aggregates', 'Calculates maximum specific gravity'],
    'T-269': ['Gets bulk specific gravity of the compacted specimen', 'Gets maximum specific gravity of the loose mix', 'Uses the same mix for both values', 'Picks the bulk method that suits the mix type', 'Calculates percent air voids', 'Checks against the mix design target', 'Records both specific gravities with the result'],
    'T-308': ['Checks the ignition furnace internal balance meets the current edition', 'Uses a calibration factor for this mix and aggregate', 'Preheats the furnace to the set point', 'Weighs baskets and catch pan, then the sample', 'Burns until the mass stops changing', 'Lets baskets cool and weighs', 'Applies the calibration and temperature corrections', 'Keeps the aggregate for gradation testing', 'Handles hot baskets with protective gear'],
    'T-312': ['Checks the gyratory compactor angle, pressure and height', 'Conditions the mix short or long term as the job calls for', 'Heats molds and plates to compaction temperature', 'Weighs mix for the target height', 'Places paper discs and charges the mold in one lift', 'Compacts to the set gyrations', 'Records height through compaction', 'Extrudes and cools the specimen', 'Calculates density at the set gyration levels'],
    'D-3549': ['Cleans the specimen of loose material', 'Uses a caliper or device that reads to the right precision', 'Measures at several evenly spaced points around the edge', 'Measures cores with the right technique for irregular faces', 'Averages the readings', 'Records thickness for each specimen', 'Checks the device zero before use']
  };
  // Same procedure, different standard body (ASTM / alias designations on the scope).
  const EQUIV = {
    'C-39': 'T-22', 'C-143': 'T-119', 'C-138': 'T-121', 'C-231': 'T-152', 'C-173': 'T-196', 'C-1064': 'T-309', 'C-31': 'R-100', 'C-172': 'R-60', 'C-183': 'R-71', 'C-511': 'M-201', 'C-305': 'R-115', 'C-192': 'R-39', 'C-109': 'T-106', 'C-151': 'T-107', 'C-185': 'T-137', 'C-187': 'T-129', 'C-188': 'T-133', 'C-191': 'T-131', 'C-204': 'T-153', 'C-266': 'T-154', 'C-1202': 'T-277', 'C-1260': 'T-303', 'C-114#XRF': 'T-105#XRF', 'C-114#LOI': 'T-105#LOI'
  };
  // Current published editions from public catalogs (checked 2026-12-11). Confirmed only; a method
  // missing here is unconfirmed and its starter keeps a blank edition. Full table with sources:
  // docs/design/r18-checklists/editions.json. The lab copy of the standard still governs.
  const EDITIONS_CHECKED = '2026-12-11';
  const EDITION_HINT = 'Edition prefilled from public catalog, verify against lab copy.';
  const EDITIONS = {
    'R-28': '22 (2026)',
    'R-29': '15 (2023)',
    'T-48': '22 (2026)',
    'T-49': '26',
    'T-228': '22 (2026)',
    'T-240': '23',
    'T-313': '26',
    'T-315': '26',
    'T-316': '22 (2026)',
    'T-350': '26',
    'T-59#DEMULSIBILITY': '25',
    'T-59#DENSITY': '25',
    'T-59#RESIDUE-BY-DISTILLATION': '25',
    'T-59#RESIDUE-BY-EVAPORATION': '25',
    'T-59#SIEVE-TEST': '25',
    'T-59-T-72#SAYBOLT-FUROL': '26',
    'R-59': '24',
    'R-79': '22 (2026)',
    'T-30': '25',
    'T-164': '26',
    'T-166': '25',
    'T-209': '25',
    'T-269': '24',
    'T-308': '26',
    'T-312': '26',
    'D-3549': '18R23',
    'R-58': '22 (2026)',
    'T-88': '22 (2026)',
    'T-89': '22 (2026)',
    'T-90': '22 (2026)',
    'T-100': '25',
    'T-265': '22 (2026)',
    'R-76': '26',
    'T-11': '26',
    'T-19': '26',
    'T-27': '26',
    'T-84': '26',
    'T-85': '26',
    'T-96': '22 (2026)',
    'T-255': '25',
    'T-105#XRF': '26',
    'T-105#LOI': '26',
    'C-114#XRF': '24',
    'C-114#LOI': '24',
    'M-201': '25',
    'R-71': '26',
    'R-115': '23',
    'T-106': '26',
    'T-107': '25',
    'T-129': '25',
    'T-131': '23',
    'T-133': '22 (2026)',
    'T-137': '22 (2026)',
    'T-153': '26',
    'T-154': '23',
    'C-109': '26a',
    'C-151': '23',
    'C-183': '25e1',
    'C-185': '20',
    'C-187': '25',
    'C-188': '26',
    'C-191': '26',
    'C-204': '26',
    'C-266': '21',
    'C-305': '20',
    'C-511': '21',
    'C-1038': '24',
    'C-1437': '26',
    'R-39': '26',
    'R-60': '23',
    'R-100': '26',
    'T-22': '26',
    'T-119': '23',
    'T-121': '26',
    'T-152': '24',
    'T-196': '26',
    'T-277': '26',
    'T-303': '22 (2026)',
    'T-309': '22 (2026)',
    'T-358': '26',
    'C-31': '26b',
    'C-39': '26',
    'C-138': '24a',
    'C-143': '26b',
    'C-172': '25',
    'C-173': '26',
    'C-192': '26b',
    'C-231': '26',
    'C-1064': '23',
    'C-1202': '25',
    'C-1231': '23',
    'C-1260': '23',
    'C-1856-C-39': '24',
    'C-1856-C-511': '24',
    'T-99': '26',
    'T-180': '26',
    'T-272': '18 (2026)',
    'T-267': '22 (2026)',
    'T-310': '22 (2026)',
    'R-75': '26'
  };
  function editionFor(key) { const k = normCode(key); return Object.prototype.hasOwnProperty.call(EDITIONS, k) ? EDITIONS[k] : ''; }
  // Accepts published edition forms: 22, 2022, 26a, 25e1, 22 (2026) [reconfirmed], 18R23 [ASTM reapproved].
  const EDITION_RE = /^\d{2}(\d{2})?([a-z]|e\d)?( \(\d{4}\))?$|^\d{2}R\d{2}$/;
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
      edition: editionFor(key),
      version: 1,
      title: trim(scope && scope.title),
      steps: starterSteps(key, scope),
      intervalMonths: DEFAULT_INTERVAL_MONTHS,
      status: 'draft',
      supersedesId: null,
      notes: (scope && scope.inHouse ? 'In-house method, not on the AASHTO scope. ' : '') + 'Starter steps for this method.' +
        (editionFor(key) ? ' ' + EDITION_HINT : ' Edition unconfirmed from public catalogs; set it from your copy of the standard.') +
        ' Check the steps against your copy of the standard, then activate.'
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
    if (status === 'active' && !EDITION_RE.test(trim(tpl && tpl.edition))) {
      errs.push('Set the edition from your copy of the standard (e.g. 26 for T 99-26, or 22 (2026) when reconfirmed) before activating.');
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
    EDITIONS: EDITIONS, EDITIONS_CHECKED: EDITIONS_CHECKED, EDITION_HINT: EDITION_HINT, editionFor: editionFor, EDITION_RE: EDITION_RE,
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
