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
assert.strictEqual(P.resetTargetEmail(people[1], 'lee.home@example.test'), 'lee.home@example.test', 'typed recovery wins');
assert.strictEqual(P.resetTargetEmail(people[1], '  New@Example.TEST '), 'new@example.test');
assert.strictEqual(P.resetTargetEmail(people[1], ''), '', 'no recovery and nothing typed: do not use leftover login email');
assert.strictEqual(P.resetTargetEmail(people[0], ''), 'alex.home@example.test', 'saved recovery is used when the field is empty');
assert.strictEqual(P.resetTargetEmail(people[0], 'not-an-email'), null);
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
assert.ok(P.sheetHtml(people[0], NOW).includes('value="alex.home@example.test"') && P.sheetHtml(people[0], NOW).includes('Reset emails this recovery address'));
assert.ok(!/font-size:\s*(?:[0-9]|1[01])px/.test(P.CSS) && !/font:[^;]*\b(?:[0-9]|1[01])px/.test(P.CSS), 'no text under 12px');

const dupes = [];
for (let i = 0; i < 5000; i++) {
  dupes.push({ auth_user_id: 'dup', display_name: 'Clone ' + i, role: 'lab', email: 'c' + i + '@example.test', logo_data: 'data:image/png;base64,' + 'A'.repeat(200) });
  dupes.push({ auth_user_id: 'u' + i, display_name: 'Person ' + i, role: 'field', email: 'p' + i + '@example.test' });
}
const taken = P.takePeople(dupes);
assert.ok(taken.people.length <= P.MAX_KEEP, 'keep cap');
assert.strictEqual(taken.people.filter(p => p.auth_user_id === 'dup').length, 1, 'dedupes cartesian copies');
assert.ok(taken.truncated && taken.rawCount === 10000);
assert.ok(taken.people.every(p => !p.logo_data), 'drops image payloads so Chrome does not hold them');
let selectCols = '', limitN = 0;
P.fetchPeople({
  rpc() {
    return {
      select(cols) { selectCols = cols; return this; },
      limit(n) { limitN = n; return this; }
    };
  }
});
assert.ok(selectCols.indexOf('auth_user_id') >= 0 && selectCols.indexOf('logo_data') < 0, 'RPC asks for slim columns, not logos');
assert.strictEqual(limitN, P.MAX_KEEP, 'RPC limit is applied before JSON.parse of a cartesian dump');
const rawRpc = P.fetchPeople({ rpc() { return Promise.resolve({ data: [], error: null }); } });
assert.ok(rawRpc && typeof rawRpc.then === 'function', 'promise-only rpc still works in tests');
const page = P.listHtml(taken.people, NOW, P.PAGE_SIZE, P.PAGE_SIZE);
assert.strictEqual((page.match(/class="pd-row"/g) || []).length, P.PAGE_SIZE, 'first paint is one page, not the whole list');
assert.ok(page.includes('data-pd-more'), 'Show more instead of painting everyone');
assert.ok(!P.listHtml(people, NOW, P.PAGE_SIZE).includes('data-pd-more'), 'small lists have no pager');

// Wiring
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261219_recovery_reset_target.sql'), 'utf8');
assert.ok(/st_admin_set_recovery_email/.test(sql) && /st_set_my_recovery_email/.test(sql) && /ADD COLUMN IF NOT EXISTS recovery_email/.test(sql));
assert.ok(/REVOKE ALL ON FUNCTION public\.st_write_recovery_email\(uuid, text\) FROM PUBLIC, anon, authenticated/.test(sql), 'write helper is not a client API');
assert.ok(/WHERE p\.auth_user_id = p_auth_user_id/.test(sql), 'profile UPDATE qualifies auth_user_id so RETURNS TABLE names cannot shadow it');
assert.ok(/RETURN QUERY SELECT p_auth_user_id/.test(sql), 'returns the saved recovery without assigning shadowed OUT columns');
assert.ok(/released-/.test(sql) && /invalid\.labtrak\.invalid/.test(sql), 'unused leftover invite can free the recovery inbox');
assert.ok(!/RAISE EXCEPTION 'That email already belongs to another sign-in'/.test(sql), 'save must not abort when leftover login already uses another inbox');
assert.ok(!/section_admin/.test(sql.replace(/--.*$/gm, '')), 'section_admin not allowed in code');
const pdJs = fs.readFileSync(path.join(root, 'js/people-directory.js'), 'utf8');
assert.ok(/resetTargetEmail/.test(pdJs) && /data-pd-send-reset/.test(pdJs));
assert.ok(!/recoveryOf\(p\) \|\| p\.email/.test(pdJs), 'send reset must not fall back to leftover login email');
const html = fs.readFileSync(path.join(root, 'deldot-sampletrack.html'), 'utf8');
const pre = html.match(/<template id="peopleDirectorySql"[^>]*>([\s\S]*?)<\/template>/)[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
assert.strictEqual(pre.trim(), sql.trim(), 'inlined Copy SQL equals the migration');
assert.ok(!/<pre id="peopleDirectorySql"/.test(html) && !/<pre id="siTicketSql"/.test(html), 'SQL dumps are not live <pre> nodes');
assert.ok(html.includes('js/people-directory.js?v=') && html.includes("id=\"peopleDirectorySection\""));
assert.ok(/if \(peopleDir && isAdmin\)/.test(html) && html.includes("'peopleDirectorySection','userMgmtSection'"), 'shown for admin only, hidden first');
assert.ok(/currentUser\?\.role !== 'admin' \|\| !window\.LabTrakPeopleDirectory/.test(html), 'renderer re-checks admin');
assert.ok(/id === 'people'/.test(html) && /renderPeopleDirectory\(\)/.test(html), 'directory loads when People opens, not on every Settings paint');
assert.ok(!/peopleDir && isAdmin\) \{ peopleDir.style.display = 'block'; renderPeopleDirectory/.test(html), 'opening Settings does not fetch every profile');
const openFn = html.slice(html.indexOf('function openSettingsGroup'), html.indexOf('function closeSettingsGroup'));
assert.ok(!/setSetupSectionOpen\(section, true\)/.test(openFn), 'opening People does not force invite SQL sections open');
assert.ok(/collapsePeopleHeavySections/.test(openFn) && /paintPeopleSettingsLists/.test(openFn), 'People starts with invite/users/teams closed so leftover is-open cannot layout SQL or cartesian tiles');
assert.ok(/releasePeopleSettingsDom/.test(html), 'leaving People drops directory and user-tile DOM');
assert.ok(/sqlBlobText/.test(html) && !/peopleDirectorySql[\s\S]{0,80}style\.display = 'block'/.test(html), 'copy-fail does not display:block huge SQL');
assert.ok(!/mgmt && isAdmin\) \{ mgmt.style.display = 'block'; umRenderUsers/.test(html), 'Settings paint does not innerHTML every user tile');
assert.ok(!/teamSect && isAdmin\) \{ teamSect.style.display = 'block'; renderTeamAssignments/.test(html), 'Settings paint does not build the approver×tech grid');
assert.ok(/data-pd-ready/.test(html) && /_pdBusy/.test(html), 'reuse one mount; do not stack loads');
assert.ok(/st_admin_set_recovery_email/.test(html) && /saveMyRecoveryEmail/.test(html) && /id="acctRecoveryOn"/.test(html), 'admin sheet and My account both set recovery; no second admin UI');
assert.ok(/resetPasswordForEmail/.test(html) && /labtrakAuthRedirectTo/.test(html), 'reset uses a real redirectTo so ConfirmationURL is populated');
assert.ok(/id="pdResetEmailTemplate"/.test(html) && html.includes('{{ .ConfirmationURL }}') && html.includes('{{ .TokenHash }}') && html.includes('type=recovery'), 'Copy reset email template includes ConfirmationURL and RedirectTo+TokenHash');
assert.ok(/copyResetEmailTemplate/.test(html) && /Copy reset email template/.test(html));
const sw = fs.readFileSync(path.join(root, 'labtrak-sw.js'), 'utf8');
assert.ok(sw.includes('js/people-directory.js?v='), 'cached offline');
console.log('people-directory tests passed');
