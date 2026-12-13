'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
global.LTIcons = require('./lt-icons.js');
const P = require('./people-directory.js');

const NOW = Date.parse('2026-12-13T12:00:00Z');
const people = [
  { auth_user_id: 'a1', display_name: 'Alex Admin (fake)', role: 'admin', active: true, email: 'alex.fake@example.test', recovery_email: 'alex.home@example.test', email_confirmed: true, last_sign_in_at: '2026-12-13T09:00:00Z', app_user_id: 'u1', can_approve_reports: true },
  { auth_user_id: 'a2', display_name: 'Acme <Dispatch> (fake)', role: 'supplier', active: true, email: 'dispatch.fake@example.test', last_sign_in_at: null, supplier_company_name: 'Acme Ready Mix (fake)', supplier_plant_key: 'sup_1', supplier_contact_email: 'plant.fake@example.test', supplier_phone: '302-555-0100' },
  { auth_user_id: 'a3', display_name: 'Pat Manager (fake)', role: 'pm', active: false, email: null, pm_project_count: 3 },
  { auth_user_id: 'a4', display_name: 'Casey Assessor (fake)', role: 'ccrl', active: true, email: 'casey.fake@example.test', r18_title: 'Assessor', r18_section: 'Concrete' }
];

assert.strictEqual(P.filter(people, '', 'all').length, 4);
assert.deepStrictEqual(P.filter(people, 'acme', 'all').map(p => p.auth_user_id), ['a2'], 'search matches company');
assert.deepStrictEqual(P.filter(people, 'ALEX.FAKE', 'all').map(p => p.auth_user_id), ['a1'], 'search matches email, any case');
assert.deepStrictEqual(P.filter(people, '', 'pm').map(p => p.auth_user_id), ['a3'], 'role filter');
assert.deepStrictEqual(P.filter(people, 'concrete supplier', 'all').map(p => p.auth_user_id), ['a2'], 'search matches the role label');
assert.deepStrictEqual(P.filter(people, 'alex.home', 'all').map(p => p.auth_user_id), ['a1'], 'search matches recovery email');
assert.strictEqual(P.cleanEmail('  Alex.Home@Example.TEST '), 'alex.home@example.test');
assert.strictEqual(P.cleanEmail('not-an-email'), null);
assert.strictEqual(P.cleanEmail(''), '');
assert.ok(P.hasRecovery(people[0]) && !P.hasRecovery(people[1]));
assert.deepStrictEqual(P.rolesIn(people).map(r => r.role), ['admin', 'ccrl', 'pm', 'supplier']);
assert.strictEqual(P.signIn(null, NOW), 'Never signed in');
assert.strictEqual(P.signIn('2026-12-13T09:00:00Z', NOW), 'Signed in today');
assert.strictEqual(P.signIn('2026-12-10T09:00:00Z', NOW), 'Signed in 3 days ago');
assert.ok(/^Signed in 2026-/.test(P.signIn('2026-01-01T00:00:00Z', NOW)));

const row = P.rowHtml(people[1], NOW);
assert.ok(row.includes('Acme &lt;Dispatch&gt;') && !row.includes('<Dispatch>'), 'escapes names');
assert.ok(row.includes('data-pd-copy="dispatch.fake@example.test"') && row.includes('href="mailto:dispatch.fake@example.test"'), 'email copies and mails');
assert.ok(row.includes('Concrete Supplier') && row.includes('Never signed in') && row.includes('lti lti-'));
assert.ok(P.rowHtml(people[2], NOW).includes('Inactive') && P.rowHtml(people[2], NOW).includes('No login email'));
assert.ok(P.rowHtml(people[0], NOW).includes('Recovery set'), 'row shows recovery is on file');
assert.ok(P.rowHtml(people[1], NOW).includes('No recovery'), 'row warns when recovery is missing');

const sheet = P.sheetHtml(people[1], NOW);
assert.ok(sheet.includes('Supplier company') && sheet.includes('Acme Ready Mix (fake)') && sheet.includes('plant.fake@example.test') && sheet.includes('tel:3025550100'));
assert.ok(!P.sheetHtml(people[0], NOW).includes('Supplier company'), 'supplier block only for suppliers');
assert.ok(P.sheetHtml(people[2], NOW).includes('Projects assigned'));
assert.ok(P.sheetHtml(people[3], NOW).includes('R-18 roster'));
const recSheet = P.sheetHtml(people[1], NOW);
assert.ok(recSheet.includes('Recovery email') && recSheet.includes('id="pdRecoveryEmail"') && recSheet.includes('data-pd-save-recovery="a2"') && recSheet.includes('data-pd-send-reset="a2"'), 'admin can set recovery on the profile sheet');
assert.ok(recSheet.includes('Not set. If they are locked out'), 'missing recovery explains lockout');
assert.ok(P.sheetHtml(people[0], NOW).includes('value="alex.home@example.test"') && P.sheetHtml(people[0], NOW).includes('Forgot password emails this address'));
assert.ok(!/font-size:\s*(?:[0-9]|1[01])px/.test(P.CSS) && !/font:[^;]*\b(?:[0-9]|1[01])px/.test(P.CSS), 'no text under 12px');

// Wiring
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261218_admin_recovery_email.sql'), 'utf8');
assert.ok(/IS DISTINCT FROM 'admin'/.test(sql) && /REVOKE ALL ON FUNCTION public\.st_admin_people\(\) FROM PUBLIC, anon/.test(sql) && /GRANT EXECUTE ON FUNCTION public\.st_admin_people\(\) TO authenticated/.test(sql));
assert.ok(/st_admin_set_recovery_email/.test(sql) && /st_set_my_recovery_email/.test(sql) && /ADD COLUMN IF NOT EXISTS recovery_email/.test(sql));
assert.ok(/REVOKE ALL ON FUNCTION public\.st_write_recovery_email\(uuid, text\) FROM PUBLIC, anon, authenticated/.test(sql), 'write helper is not a client API');
assert.ok(!/section_admin/.test(sql.replace(/--.*$/gm, '')), 'section_admin not allowed in code');
const html = fs.readFileSync(path.join(root, 'deldot-sampletrack.html'), 'utf8');
const pre = html.match(/<pre id="peopleDirectorySql"[^>]*>([\s\S]*?)<\/pre>/)[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
assert.strictEqual(pre.trim(), sql.trim(), 'inlined Copy SQL equals the migration');
assert.ok(html.includes('js/people-directory.js?v=') && html.includes("id=\"peopleDirectorySection\""));
assert.ok(/if \(peopleDir && isAdmin\)/.test(html) && html.includes("'peopleDirectorySection','userMgmtSection'"), 'shown for admin only, hidden first');
assert.ok(/currentUser\?\.role !== 'admin' \|\| !window\.LabTrakPeopleDirectory/.test(html), 'renderer re-checks admin');
assert.ok(/st_admin_set_recovery_email/.test(html) && /saveMyRecoveryEmail/.test(html) && /id="acctRecoveryOn"/.test(html), 'admin sheet and My account both set recovery; no second admin UI');
assert.ok(/resetPasswordForEmail/.test(html) && /data-pd-send-reset/.test(fs.readFileSync(path.join(root, 'js/people-directory.js'), 'utf8')), 'admin can send the reset after setting the email');
const sw = fs.readFileSync(path.join(root, 'labtrak-sw.js'), 'utf8');
assert.ok(sw.includes('js/people-directory.js?v='), 'cached offline');
console.log('people-directory tests passed');
