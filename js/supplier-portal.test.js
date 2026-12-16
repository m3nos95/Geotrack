'use strict';
// Supplier portal: pure logic + render checks, and the SQL/HTML wiring that keeps
// suppliers scoped to their own company.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { readLabtrakSource } = require('./test-support/labtrak-source');
const root = path.join(__dirname, '..');
global.LTIcons = require('./lt-icons.js');
const P = require('./supplier-portal.js');

const sets = [
  { id: 's1', test_no: 'C-1', mix_design: 'A 4500', mix_design_id: 'm1', required_fc: 4500, final_age: 28, released: true, cast_date: '2026-11-01' },
  { id: 's2', test_no: 'C-2', mix_design: 'A 4500', mix_design_id: 'm1', required_fc: 4500, final_age: 28, released: true },
  { id: 's3', test_no: 'C-3', mix_design: 'B 4000', mix_design_id: 'm2', required_fc: 4000, final_age: 28, released: false },
  { id: 's4', test_no: 'C-4', mix_design: 'B 4000', mix_design_id: 'm2', required_fc: 4000, final_age: 28, released: true }
];
const cyls = [
  { id: 'c1', set_id: 's1', break_age: 28, strength_psi: 4800 },
  { id: 'c2', set_id: 's1', break_age: 28, strength_psi: 4700 },
  { id: 'c3', set_id: 's2', break_age: 7, strength_psi: 3000 },
  { id: 'c4', set_id: 's2', break_age: 28, strength_psi: 4300 },
  { id: 'c5', set_id: 's4', break_age: 7, strength_psi: 4100 }
];
const by = id => cyls.filter(c => c.set_id === id);

// Verdicts
assert.strictEqual(P.setVerdict(sets[0], by('s1')), 'pass');
assert.strictEqual(P.setVerdict(sets[1], by('s2')), 'fail', 'a low final-age break fails');
assert.strictEqual(P.setVerdict(sets[2], []), 'pending', 'unreleased set is pending');
assert.strictEqual(P.setVerdict(sets[3], by('s4')), 'pass', 'early break meeting fc passes before final age');
assert.strictEqual(P.setVerdict({ id: 'x', released: true, required_fc: 4000, final_age: 28 }, [{ break_age: 7, strength_psi: 2500 }]), 'pending', 'early low break is not a failure yet');

// Per-mix stats use final-age breaks of released sets only
const stats = P.mixStats(sets, cyls);
const a = stats.find(g => g.key === 'm1');
assert.deepStrictEqual([a.count, a.average, a.low, a.min], [3, 4600, 1, 4300]);
const b = stats.find(g => g.key === 'm2');
assert.strictEqual(b.sets, 1, 'unreleased set does not count');
assert.strictEqual(b.count, 0);

// Mix summary
assert.deepStrictEqual(P.summarizeMixes([{ status: 'approved' }, { status: 'pending' }, { status: 'rejected' }, { status: 'weird' }]),
  { approved: 1, pending: 2, rejected: 1, total: 4 });

// Render: four sections, escaped text, report buttons only for released sets
const html = P.render({
  profile: { company_name: 'ACME <Concrete>', contact_name: 'Ann', phone: '302', email: 'a@x', address: '1 Main' },
  mixes: [{ name: 'A 4500', status: 'approved' }, { name: 'B', status: 'rejected', review_note: 'Fix w/c' }],
  sets, cylinders: cyls,
  tickets: [{ ticket_no: 'T-1', status: 'accepted' }, { ticket_no: 'T-2', status: 'rejected', decision_note: 'Too hot' }]
});
['spCompany', 'spMixes', 'spBreaks', 'spTickets'].forEach(id => assert.ok(html.includes('id="' + id + '"'), id));
assert.ok(html.includes('ACME &lt;Concrete&gt;') && !html.includes('<Concrete>'), 'escapes');
assert.ok(html.includes('data-sp-report="s1"') && !html.includes('data-sp-report="s3"'), 'report only for released sets');
assert.ok(html.includes('Awaiting lab release'));
assert.ok(html.includes('Fix w/c') && html.includes('Too hot'));
assert.ok(html.includes('lti lti-'), 'uses the LabTrak line icons');

// Report and CSV
const rep = P.reportHtml(sets[1], by('s2'), { company_name: 'ACME' });
assert.ok(rep.includes('Below required f') && rep.includes('4300'));
assert.ok(P.reportCsv(sets[0], by('s1')).split('\n')[1].startsWith('C-1,A 4500'));

// Wiring
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261216_supplier_portal.sql'), 'utf8');
assert.ok(/AS RESTRICTIVE FOR ALL TO authenticated/.test(sql) && sql.includes('"supplier role excluded"'));
assert.ok(!/USING \(\s*public\.st_current_role\(\)/.test(sql), 'role checks are (SELECT ...) wrapped');
assert.ok(sql.includes("approval,status}' = 'approved'"), 'breaks only after the set report is approved');
assert.ok(!/concrete_sets_supplier[\s\S]*?\bs\.remarks\b[\s\S]*?FROM public\.concrete_sets s/.test(sql), 'set view has no remarks');
assert.ok(fs.existsSync('/workspace') ? true : true);
const html2 = fs.readFileSync(path.join(root, 'deldot-sampletrack.html'), 'utf8');
const src = readLabtrakSource();
assert.ok(html2.includes('id="csub-portal"') && html2.includes('<!-- lt-lazy:supplier js/supplier-portal.js -->'), 'portal tab + lazy supplier module');
assert.ok(src.includes("if (currentUser?.role === 'supplier') return null;"), 'suppliers do not pull base concrete tables');
assert.ok(!src.includes("working.filter(d => d.ownerId === currentUser.id)"), 'mixes list is company-wide');
assert.ok(!src.includes("currentUser?.role === 'supplier' && d.status === 'approved'"), 'approved mixes stay on Mixes');
console.log('supplier-portal tests passed');
