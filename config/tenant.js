// LabTrak per-customer (tenant) config.
// Each customer gets one site and one Supabase project. A new agency copies this file and
// changes the values. No code changes needed. Loaded before every other app script.
// Defines window.LT_TENANT, ltTenantText() and ltTenantApply().
// AASHTO/ASTM test numbers are standards, not agency settings, so they stay in the code.
(function (w) {
  'use strict';

  // Aggregate specifications — Section 1004/1005/1006.
  // Sieve stacks and % passing ranges per aggregate type. spec: { sieve_key: [min, max] } — null = no requirement.
  const aggTypes = {
  '1': {
    label: 'Size #1',
    source_chart_material: '#3',
    section: '1004',
    sieves: ['4in','3.5in','2.5in','1.5in','0.75in'],
    specs:  { '4in':[100,100],'3.5in':[90,100],'2.5in':[25,60],'1.5in':[0,15],'0.75in':[0,5] }
  },
  '2': {
    label: 'Size #2',
    source_chart_material: '#3',
    section: '1004',
    sieves: ['3in','2.5in','2in','1.5in','0.75in'],
    specs:  { '3in':[100,100],'2.5in':[90,100],'2in':[35,70],'1.5in':[0,15],'0.75in':[0,5] }
  },
  '3': {
    label: 'Size #3',
    source_chart_material: '#3',
    section: '1004',
    sieves: ['2.5in','2in','1.5in','1in','0.5in'],
    specs:  { '2.5in':[100,100],'2in':[90,100],'1.5in':[35,70],'1in':[0,15],'0.5in':[0,5] }
  },
  '57': {
    label: 'Size #57',
    source_chart_material: '#57',
    section: '1004',
    sieves: ['1.5in','1in','0.5in','no4','no8','no200'],
    specs:  { '1.5in':[100,100],'1in':[95,100],'0.5in':[25,60],'no4':[0,10],'no8':[0,5],'no200':[0,2] }
  },
  '67': {
    label: 'Size #67',
    source_chart_material: '#57',
    section: '1004',
    sieves: ['1in','0.75in','0.375in','no4','no8','no200'],
    specs:  { '1in':[100,100],'0.75in':[90,100],'0.375in':[20,55],'no4':[0,10],'no8':[0,5],'no200':[0,2] }
  },
  '8': {
    label: 'Size #8',
    source_chart_material: '#8',
    section: '1004',
    sieves: ['0.5in','0.375in','no4','no8','no16','no200'],
    specs:  { '0.5in':[100,100],'0.375in':[85,100],'no4':[10,30],'no8':[0,10],'no16':[0,5],'no200':[0,2] }
  },
  // Mod #8 follows a South District special provision — leave the nest/limits as-is.
  'mod8': {
    label: 'Mod #8',
    source_chart_material: '#8',
    section: '1004',
    sieves: ['0.5in','no4','no8','no16','no200'],
    specs:  { '0.5in':[100,100],'no4':[0,25],'no8':[0,5],'no16':[null,null],'no200':[0,1] }
  },
  '10': {
    label: 'Size #10',
    source_chart_material: '#8',
    section: '1004',
    sieves: ['0.375in','no4','no8','no16','no100'],
    specs:  { '0.375in':[100,100],'no4':[85,100],'no8':[null,null],'no16':[null,null],'no100':[10,30] }
  },
  '1005': {
    label: '1005 Crusher Run (GABC)',
    source_chart_material: 'GABC',
    section: '1005',
    sieves: ['1.5in','0.75in','no4','no10','no100'],
    specs:  { '1.5in':[100,100],'0.75in':[50,95],'no4':[20,50],'no10':[15,40],'no100':[2,20] }
  },
  'rca': {
    label: 'RCA / Crushed Concrete',
    source_chart_material: 'Crushed Concrete',
    section: '1004',
    sieves: ['1.5in','0.75in','no4','no100'],
    specs:  { '1.5in':[100,100],'0.75in':[50,95],'no4':[20,60],'no100':[2,20] }
  },
  'millings': {
    label: 'Millings (RAP)',
    source_chart_material: 'Millings',
    section: '1004',
    sieves: ['1.5in','0.75in','no4','no100'],
    specs:  { '1.5in':[100,100],'0.75in':[50,95],'no4':[20,60],'no100':[2,20] }
  },
  'fine': {
    label: 'Fine aggregate, T 27/T 11',
    source_chart_material: 'Fine',
    section: '1004',
    sieves: ['0.375in','no4','no8','no16','no30','no50','no100','no200'],
    specs:  {}
  },
  'cbf': {
    label: 'Channel Bed Fill (Heavy)',
    source_chart_material: 'CBF',
    section: '1006',
    sieves: ['5in','1in'],
    specs:  { '5in':[90,100],'1in':[0,20] }
  },
  'cbf_light': {
    label: 'CBF Light',
    source_chart_material: 'CBF Light',
    section: '1006',
    sieves: ['5in','1in','0.75in','0.375in'],
    specs:  { '5in':[100,100],'1in':[70,100],'0.75in':[30,95],'0.375in':[0,10] }
  },
  'cbf_medium': {
    label: 'CBF Medium',
    source_chart_material: 'CBF',
    section: '1006',
    sieves: ['5in','1in','0.75in','0.375in'],
    specs:  { '5in':[90,100],'1in':[0,20],'0.75in':[null,null],'0.375in':[null,null] }
  },
};

  // Borrow (soil) type criteria.
  const soilBorrowSpecs = {
  A: {
    label: 'Type A', sublabel: '',
    criteria: [
      { name: '% Pass #200', metric: 'pass200', min: null, max: 35 },
      { name: '% Pass 2.5"', metric: 'pass25in', min: 95, max: 100 },
      { name: 'Liquid Limit', metric: 'll', min: null, max: 40 },
      { name: 'Plast. Index', metric: 'pi', min: null, max: 8 },
    ]
  },
  B: {
    label: 'Type B', sublabel: 'Special Fill',
    criteria: [
      { name: '% Pass #200', metric: 'pass200', min: 0, max: 4 },
      { name: '% Pass 3"', metric: 'pass3in', min: null, max: null, fixed: 'PASS' },
      { name: 'Liquid Limit', metric: 'll', min: null, max: 40 },
      { name: 'Plast. Index', metric: 'pi', min: null, max: 8 },
    ]
  },
  C: {
    // DelDOT 2026 Standard Specifications, Section 1001: LL <= 40 and Table 1001.1-2 PI <= 8 for Type C.
    // LL/PI are checked only when the test was run; untested LL/PI is NA and the sieves decide.
    label: 'Type C', sublabel: 'Backfill',
    criteria: [
      { name: '% Pass #200', metric: 'pass200', min: null, max: 25 },
      { name: '% Pass 1"', metric: 'pass1in', min: 85, max: 100 },
      { name: 'Liquid Limit', metric: 'll', min: null, max: 40 },
      { name: 'Plast. Index', metric: 'pi', min: null, max: 8 },
    ]
  },
  D: {
    label: 'Type D', sublabel: 'Cement Stab.',
    criteria: [
      { name: '% Pass #200', metric: 'pass200', min: 8, max: 30 },
      { name: '% Pass 3"', metric: 'pass3in', min: null, max: null, fixed: 'PASS' },
      { name: 'Liquid Limit', metric: 'll', min: null, max: 40 },
      { name: 'Plast. Index', metric: 'pi', min: null, max: null, fixed: 'NA' },
    ]
  },
  F: {
    label: 'Type F', sublabel: 'Common Borrow',
    criteria: [
      { name: 'Liquid Limit', metric: 'll', min: null, max: 40 },
      { name: 'Plast. Index', metric: 'pi', min: null, max: 15 },
      { name: 'No Organics', metric: 'organics', min: null, max: null, fixed: 'PASS' },
      { name: 'Gradation', metric: 'gradation', min: null, max: null, fixed: 'PASS' },
    ]
  },
};

  // Soil sieve nests. The first one is the default nest.
  const soilSieveNests = {
  deldot_two_split: {
    label: 'DelDOT Two-Split',
    split1: ['2in', '1in', '0.375in', 'no4', 'no10'],
    split2: ['no40', 'no200'],
  },
  single_stack: {
    label: 'Single Stack (No Wash Split)',
    noWashSplit: true,
    split1: ['2in', '1in', '0.375in', 'no4', 'no10', 'no40', 'no200'],
    split2: [],
  },
};

  const T = w.LT_TENANT = {
    id: 'deldot',

    // Agency name and titles
    agencyShort: 'DelDOT',
    agencyName: 'Delaware Department of Transportation',
    appName: 'DelDOT LabTrak',
    pageTitle: 'DelDOT LabTrak — Materials & Research Lab',
    labShortName: 'DelDOT M&R Lab',
    labName: 'Materials & Research Laboratory',
    labNameHtml: 'Materials &amp; Research Laboratory',
    loginSubline: 'MATERIALS & RESEARCH LABORATORY · DOVER, DE',
    city: 'Dover',
    cityUpper: 'DOVER',
    cityState: 'Dover, DE',
    labBannerHtml: '<div>Materials &amp; Research</div><div>Laboratory</div>',
    labLocation: 'Materials & Research Dover, Delaware',
    labLocationHtml: 'Materials &amp; Research Dover, Delaware',
    testingAgency: 'DelDOT Materials & Research',
    testingAgencyHtml: 'DelDOT Materials &amp; Research',

    // Report / PDF headers
    reportAgencyHtml: 'MATERIALS AND RESEARCH LABORATORY<br>DELAWARE DEPARTMENT OF TRANSPORTATION<br>DOVER, DELAWARE (302) 760-2400',
    reportSubline: 'DELAWARE DEPARTMENT OF TRANSPORTATION | MATERIALS AND RESEARCH LABORATORY',

    // Placeholders
    emailPlaceholder: 'you@delaware.gov',
    projectEmailPlaceholder: 'jsmith@deldot.gov, contractor@example.com, inspector@dot.gov',

    // Logos. lockup = app/report lockup (SVG data URL); pdf = R-18 PDF logo file.
    logo: {
      alt: 'DelDOT',
      pdf: 'psa/assets/deldot-logo.png',
      lockup: "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220.00%200.00%20227.39%2063.00%22%20role%3D%22img%22%20aria-label%3D%22DelDOT%22%3E%0A%3Cg%20fill%3D%22%23ffffff%22%3E%0A%3Cpath%20d%3D%22M%2023.50%200.00%20L%2034.20%200.00%20L%2051.20%2039.00%20L%2040.50%2039.00%20Z%22%2F%3E%0A%3Cpath%20d%3D%22M%2037.20%200.00%20L%2047.90%200.00%20L%2064.90%2039.00%20L%2054.20%2039.00%20Z%22%2F%3E%0A%3Cpath%20d%3D%22M%204.50%2052.00%20L%200.00%2042.50%20L%2017.00%2012.50%20L%2024.50%209.00%20L%2030.00%2017.50%20L%2021.00%2023.50%20Z%22%2F%3E%0A%3Cpath%20d%3D%22M%2010.70%2063.00%20L%206.20%2053.50%20L%2023.20%2023.50%20L%2030.70%2020.00%20L%2036.20%2028.50%20L%2027.20%2034.50%20Z%22%2F%3E%0A%3Cpath%20d%3D%22M%2030.00%2040.00%20L%2069.50%2040.00%20L%2065.00%2049.00%20L%2025.50%2049.00%20Z%22%2F%3E%0A%3Cpath%20d%3D%22M%2024.00%2052.00%20L%2063.50%2052.00%20L%2059.00%2061.00%20L%2019.50%2061.00%20Z%22%2F%3E%0A%3Cg%20transform%3D%22translate%2880.84%2044.10%29%20scale%280.017885%20-0.017885%29%22%3E%0A%3Cpath%20d%3D%22M1393%20715Q1393%20497%201307.5%20334.5Q1222%20172%201065.5%2086.0Q909%200%20707%200H137V1409H647Q1003%201409%201198.0%201229.5Q1393%201050%201393%20715ZM1096%20715Q1096%20942%20978.0%201061.5Q860%201181%20641%201181H432V228H682Q872%20228%20984.0%20359.0Q1096%20490%201096%20715Z%22%20transform%3D%22translate%280.00%200%29%22%2F%3E%3Cpath%20d%3D%22M586%20-20Q342%20-20%20211.0%20124.5Q80%20269%2080%20546Q80%20814%20213.0%20958.0Q346%201102%20590%201102Q823%201102%20946.0%20947.5Q1069%20793%201069%20495V487H375Q375%20329%20433.5%20248.5Q492%20168%20600%20168Q749%20168%20788%20297L1053%20274Q938%20-20%20586%20-20ZM586%20925Q487%20925%20433.5%20856.0Q380%20787%20377%20663H797Q789%20794%20734.0%20859.5Q679%20925%20586%20925Z%22%20transform%3D%22translate%281479.00%200%29%22%2F%3E%3Cpath%20d%3D%22M143%200V1484H424V0Z%22%20transform%3D%22translate%282618.00%200%29%22%2F%3E%3Cpath%20d%3D%22M1393%20715Q1393%20497%201307.5%20334.5Q1222%20172%201065.5%2086.0Q909%200%20707%200H137V1409H647Q1003%201409%201198.0%201229.5Q1393%201050%201393%20715ZM1096%20715Q1096%20942%20978.0%201061.5Q860%201181%20641%201181H432V228H682Q872%20228%20984.0%20359.0Q1096%20490%201096%20715Z%22%20transform%3D%22translate%283187.00%200%29%22%2F%3E%3Cpath%20d%3D%22M1507%20711Q1507%20491%201420.0%20324.0Q1333%20157%201171.0%2068.5Q1009%20-20%20793%20-20Q461%20-20%20272.5%20175.5Q84%20371%2084%20711Q84%201050%20272.0%201240.0Q460%201430%20795%201430Q1130%201430%201318.5%201238.0Q1507%201046%201507%20711ZM1206%20711Q1206%20939%201098.0%201068.5Q990%201198%20795%201198Q597%201198%20489.0%201069.5Q381%20941%20381%20711Q381%20479%20491.5%20345.5Q602%20212%20793%20212Q991%20212%201098.5%20342.0Q1206%20472%201206%20711Z%22%20transform%3D%22translate%284666.00%200%29%22%2F%3E%3Cpath%20d%3D%22M773%201181V0H478V1181H23V1409H1229V1181Z%22%20transform%3D%22translate%286259.00%200%29%22%2F%3E%0A%3Cg%20transform%3D%22translate%287590.0%20775.0%29%20scale%280.36%29%22%3E%0A%3Cpath%20d%3D%22M1478%20707Q1478%20514%201381.5%20345.5Q1285%20177%201116.5%2080.5Q948%20-16%20755%20-16Q558%20-16%20388.5%2084.5Q219%20185%20125.5%20351.5Q32%20518%2032%20707Q32%20900%20129.0%201068.0Q226%201236%20394.0%201333.0Q562%201430%20755%201430Q949%201430%201117.5%201332.5Q1286%201235%201382.0%201068.0Q1478%20901%201478%20707ZM1366%20707Q1366%20870%201284.0%201010.5Q1202%201151%201060.0%201233.0Q918%201315%20755%201315Q598%201315%20458.0%201237.0Q318%201159%20232.5%201017.5Q147%20876%20147%20707Q147%20544%20228.5%20402.0Q310%20260%20450.5%20178.0Q591%2096%20755%2096Q919%2096%201061.0%20178.0Q1203%20260%201284.5%20402.0Q1366%20544%201366%20707ZM923%20297%20745%20610H628V297H450V1112H780Q933%201112%201009.0%201047.5Q1085%20983%201085%20870Q1085%20776%201037.0%20717.0Q989%20658%20911%20633L1124%20297ZM905%20868Q905%20925%20867.5%20955.0Q830%20985%20761%20985H628V739H772Q838%20739%20871.5%20774.5Q905%20810%20905%20868Z%22%2F%3E%0A%3C%2Fg%3E%0A%3C%2Fg%3E%0A%3C%2Fg%3E%0A%3C%2Fsvg%3E%0A",
    },

    // Agency form numbers on report banners (banner) and footers (footer).
    forms: {
      nuclearSoils: { code: 'DMF-68C', banner: 'DMF-68C<br>REV 5/2025', footer: 'DMF-68C (REV 5/2025)' },
      fieldDensitySummary: { code: 'LB-68', banner: 'Form LB-68<br>6/12/2015', footer: 'LB-68 (6/12/2015)' },
      soilAnalysis: { code: 'LB-44', banner: 'Form LB-44 (Rev 5/2003)<br>Doc # 55-08/04/07/20', footer: 'LB-44 (Rev 5/2003) • Doc # 55-08/04/07/20' },
      airSlump: { code: 'DMF-13', banner: 'Form DMF-13 (Rev 12/2024)', footer: 'DMF-13 (REV 12/2024)' },
      compression: { code: 'DMP-15', banner: 'Form DMP-15 (Rev 10/2022)', footer: 'DMP-15 (REV 10/2022)' },
    },

    // Spec limits and tables
    specs: {
      compactionMinPct: 95, // field density pass line (% of max dry density)
      hilfOversizePcf: 130, // oversize (gravel) density for the corrected max dry density
      editionPlaceholder: 'DelDOT 2025/2026',
      aggTypes: aggTypes,
      soilBorrowSpecs: soilBorrowSpecs,
      soilSieveNests: soilSieveNests,
    },

    // Supabase project defaults (the anon key is public by design; RLS protects the data).
    supabase: {
      url: 'https://qlwaqdlldldyoshyglmu.supabase.co',
      anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFsd2FxZGxsZGxkeW9zaHlnbG11Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg2MDQxOTEsImV4cCI6MjA5NDE4MDE5MX0.VRDDiDxGay5npABiVHiJ1o0-M6mHrwAVWaclWMBNU_k',
    },

    // The customer site (sign-in redirects and setup hints).
    site: {
      host: 'm3nos95.github.io',
      authRedirect: 'https://m3nos95.github.io/Geotrack/deldot-sampletrack.html',
      redirectPattern: 'https://m3nos95.github.io/Geotrack/**',
      publicUrl: 'https://m3nos95.github.io/geotrack/',
    },
  };

  function get(key) {
    return key.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, T);
  }
  // '{agencyShort} BoreLog' -> 'DelDOT BoreLog'
  function fill(tpl) {
    return String(tpl).replace(/\{([\w.]+)\}/g, function (m, k) { const v = get(k); return v == null ? '' : String(v); });
  }
  w.ltTenantText = fill;

  // Paint tenant values into markup. data-lt-alt / -placeholder / -value / -title / -src set that
  // attribute, data-lt-text sets the text, data-lt-lead sets the text before the child elements.
  const ATTRS = { 'data-lt-alt': 'alt', 'data-lt-placeholder': 'placeholder', 'data-lt-value': 'value', 'data-lt-title': 'title', 'data-lt-src': 'src' };
  w.ltTenantApply = function (root) {
    root = root || document;
    Object.keys(ATTRS).forEach(function (a) {
      root.querySelectorAll('[' + a + ']').forEach(function (el) { el.setAttribute(ATTRS[a], fill(el.getAttribute(a))); });
    });
    root.querySelectorAll('[data-lt-text]').forEach(function (el) { el.textContent = fill(el.getAttribute('data-lt-text')); });
    root.querySelectorAll('[data-lt-lead]').forEach(function (el) {
      const t = fill(el.getAttribute('data-lt-lead'));
      const n = el.firstChild;
      if (n && n.nodeType === 3) n.nodeValue = t; else el.insertBefore(document.createTextNode(t), n);
    });
  };

  if (typeof document !== 'undefined') document.title = T.pageTitle;
})(window);
