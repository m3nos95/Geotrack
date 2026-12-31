// Fixture data for sos-chart-smoke (mock Supabase tables).
function iso(days) { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); }
const pits = [
  ['Allan Myers - Cedar Hill', null, { '209C': ['approved', -40], 'GABC': ['approved', -12], '#3': ['failed'], '#8': ['approved', -30], '#57': ['approved', 18] }],
  ['Allan Myers - Elk Mills', null, { '209C': ['approved', -50], 'GABC': ['approved', -45], '#3': ['approved', 9], '#8': ['approved', -20], '#57': ['approved', -22] }],
  ['Allan Myers - Paradise', null, { '209C': ['approved', -60], 'GABC': ['approved', 18], '#8': ['approved', -60], '#57': ['approved', -60] }],
  ['Allan Myers - Talmage', null, { '209C': ['approved', 66], 'GABC': ['approved', 25], '#3': ['failed'], '#8': ['approved', 25], '#57': ['approved', 25] }],
  ['Christiana Excavating Company', null, { 'GABC': ['approved', 50] }],
  ['Cirrillo Bros', null, { 'GABC': ['approved', 24] }],
  ['Coker Concrete', null, { 'GABC': ['approved', 70] }],
  ['Contractors Materials', 'Martin Marietta', { 'GABC': ['approved', 24], 'Crushed Concrete': ['approved', 24], 'Millings': ['approved', 24] }],
  ['Diamond Materials - Harrington', 'Allan Myers SR 14 borrow', { '209B': ['approved', 68], '#8': ['approved', 68], '#57': ['approved', 68], 'CBF': ['failed'], 'CBF Light': ['failed'] }],
  ['Diamond Materials - Tri-County', null, { 'GABC': ['approved', 66], 'Millings': ['none_on_site'] }],
  ['Diamond Materials - Wilmington', null, { 'GABC': ['approved', 19], 'Millings': ['approved', 19], '#57': ['approved', 19] }],
  ['Eastbay Aggregate', 'Machado', { '209B': ['approved', 67], '209C': ['approved', 67], '#3': ['failed'], '#8': ['approved', 67], '#57': ['approved', 67] }],
  ['Ellis Farms', 'Penn MD', { '209C': ['approved', 69], '#57': ['approved', 70] }],
  ['Georgetown Materials', null, { 'GABC': ['approved', 67] }],
  ['New Castle Pit', null, { 'GABC': ['approved', 40] }],
];
const rows = []; let n = 0;
for (const [loc, source, mats] of pits) for (const [m, [st, d]] of Object.entries(mats)) {
  n++;
  rows.push({ id: 'as-' + n, stockpile_location: loc, source, material_type: m, status: st,
    sample_date: d == null ? null : iso(d - 90), expire_date: d == null ? null : iso(d), sample_no: String(2000 + n) });
}
const companies = [
  { id: 'c-am', name: 'Allan Myers', confirmed: true, active: true },
  { id: 'c-penn', name: 'Penn MD', confirmed: true, active: true },
  { id: 'c-dm', name: 'Diamond Materials', confirmed: true, active: true },
  { id: 'c-ellis', name: 'Ellis Farms', confirmed: false, active: true },
  { id: 'c-cm', name: 'Contractors Materials', confirmed: true, active: true },
  { id: 'c-eb', name: 'Eastbay Aggregate', confirmed: true, active: true },
  { id: 'c-chr', name: 'Christiana Excavating Company', confirmed: false, active: true },
  { id: 'c-cir', name: 'Cirrillo Bros', confirmed: true, active: true },
  { id: 'c-cok', name: 'Coker Concrete', confirmed: true, active: true },
  { id: 'c-geo', name: 'Georgetown Materials', confirmed: true, active: true },
];
const maps = [
  ['allan myers - cedar hill', 'c-am'], ['allan myers - elk mills', 'c-am'], ['allan myers - paradise', 'c-am'], ['allan myers - talmage', 'c-am'],
  ['penn md', 'c-penn'],
  ['diamond materials - harrington', 'c-dm'], ['diamond materials - tri-county', 'c-dm'], ['diamond materials - wilmington', 'c-dm'],
  ['ellis farms', 'c-ellis'], ['contractors materials', 'c-cm'], ['eastbay aggregate', 'c-eb'],
  ['christiana excavating company', 'c-chr'], ['cirrillo bros', 'c-cir'], ['coker concrete', 'c-cok'], ['georgetown materials', 'c-geo'],
].map(([k, c]) => ({ stockpile_key: k, stockpile_location: k, company_id: c, confirmed: true }));
const contacts = [
  ['c-am', 'Allan Myers QC'], ['c-penn', 'Penn MD QC'], ['c-dm', 'Diamond QC'], ['c-cm', 'CM office'], ['c-eb', 'Eastbay QC'], ['c-cir', 'Cirrillo QC'], ['c-cok', 'Coker QC'],
].map(([c, name], i) => ({ id: 'ct-' + i, company_id: c, name, email: name.toLowerCase().replace(/\s+/g, '.') + '@example.com', role: 'QC', active: true }));
const PRE = `(() => {
  const T = { approved_sources: ${JSON.stringify(rows)}, source_companies: ${JSON.stringify(companies)}, source_company_map: ${JSON.stringify(maps)}, source_contacts: ${JSON.stringify(contacts)}, report_email_sends: [], labtrak_shared: [], approved_source_history: [] };
  function mkQ(tbl) { let f = []; const run = () => { let r = (T[tbl] || []).slice(); for (const [k, v] of f) r = r.filter(x => String(x[k]) === String(v)); return r; };
    const q = { select() { return q; }, eq(k, v) { f.push([k, v]); return q; }, neq() { return q; }, in() { return q; }, ilike() { return q; }, or() { return q; }, is() { return q; }, not() { return q; }, gte() { return q; }, lte() { return q; }, order() { return q; }, limit() { return q; }, range() { return q; },
      single() { return Promise.resolve({ data: run()[0] || null, error: null }); }, maybeSingle() { return Promise.resolve({ data: run()[0] || null, error: null }); },
      insert(b) { return Promise.resolve({ data: b, error: null }); }, update() { return q; }, upsert() { return Promise.resolve({ data: [], error: null }); }, delete() { return q; },
      then(res, rej) { return Promise.resolve({ data: run(), error: null }).then(res, rej); } };
    return q; }
  const install = () => { window.db = { from: mkQ, rpc: () => Promise.resolve({ data: null, error: null }), functions: { invoke: () => Promise.resolve({ data: {}, error: null }) },
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }), getUser: () => Promise.resolve({ data: { user: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) } }; };
  window.supabase = { createClient: () => window.db }; install(); document.addEventListener('DOMContentLoaded', install);
})();`;

export { PRE };
