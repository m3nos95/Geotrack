'use strict';
// Consultant portal role: role def, nav clamp, read-only guards, People directory UI,
// Guided Mode flow, and SQL RLS migration verified from source text.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { ROOT, readLabtrakSource } = require('./test-support/labtrak-source');

const src = readLabtrakSource();
const html = fs.readFileSync(path.join(ROOT, 'deldot-sampletrack.html'), 'utf8');
const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261224_consultant_portal.sql'), 'utf8');
const supRoleSql = fs.readFileSync(path.join(ROOT, 'sql/supplier-role.sql'), 'utf8');
const schemaSql = fs.readFileSync(path.join(ROOT, 'supabase/schema.sql'), 'utf8');

// 1. Role table & home landing
const defs = new Function(src.match(/const ROLE_DEFS = \{[\s\S]*?\n\};/)[0] + '; return ROLE_DEFS;')();
const home = new Function(src.match(/const ROLE_HOME = \{[^}]*\};/)[0] + '; return ROLE_HOME;')();
assert.deepStrictEqual(defs.consultant.tabs, ['projects'], 'consultant role sees only projects');
assert.strictEqual(home.consultant, 'projects', 'consultant role lands on projects');
assert.strictEqual(defs.consultant.label, 'Consultant');

// 2. Navigation clamp, sign-in picker, and user forms
assert.ok(/if \(currentUser\?\.role === 'consultant' && name !== 'projects' && name !== 'report'\) name = 'projects';/.test(src), 'switchView clamps consultant to projects/report');
assert.strictEqual((html.match(/<option value="consultant">Consultant<\/option>/g) || []).length, 2, 'consultant option in both user forms');
assert.ok(/role: 'consultant', label: 'Consultant'/.test(src) && /role:'consultant', label:'Consultant'/.test(src), 'login picker tile for consultant');
assert.ok(/else if \(role === 'consultant'\) effectiveTabs = \['projects'\];/.test(src), 'applyRoleUI clamps effectiveTabs for consultant');
assert.ok(/role === 'ccrl' \|\| role === 'core' \|\| role === 'consultant'/.test(src), 'global search hidden for consultant');

// 3. Read-only guards
assert.ok(/fieldReader = currentUser\?\.role === 'field' \|\| currentUser\?\.role === 'pm' \|\| currentUser\?\.role === 'consultant'/.test(src), 'report resend hidden for consultant');
assert.ok(/lockApprover = u\.role === 'admin' \|\| u\.role === 'ccrl' \|\| u\.role === 'consultant'/.test(src), 'approver checkbox locked off for consultant');
assert.ok(/if \(currentUser\?\.role === 'consultant'\) return Promise\.resolve\(\);/.test(src), 'background sync skipped for consultant');
assert.ok(/u\.role !== 'supplier' && u\.role !== 'pm' && u\.role !== 'consultant'/.test(src), 'GeoTrak access list excludes consultant');
assert.ok(/currentUser\?\.role === 'ccrl' \|\| currentUser\?\.role === 'consultant'/.test(src), 'ConTrak blocked for consultant');

// 4. Portal packet omits field tests & concrete sets for consultants
assert.ok(/Completed reports/.test(src), 'consultant packet labels completed reports');
assert.ok(/id="consultantInviteSection"/.test(html) && /onclick="inviteConsultant\(\)"/.test(html), 'Settings -> People has Invite a consultant');
assert.ok(/id="btnConsultantGuided"/.test(html) && /id="consultantGuidedModeSwitch"/.test(html), 'Consultant Guided Mode header button and Settings switch exist');
assert.ok(/id="proj_has_consultant"/.test(html) && /Consultant on this project/.test(html) && /id="projConsultantPickerWrap"/.test(html), 'Edit Project modal has Consultant on this project checkbox and picker');
assert.ok(/function fillProjectConsultantPicker/.test(src) && /function syncProjectConsultants/.test(src), 'Edit Project syncs consultant_projects');

// 5. People directory module
global.LTIcons = require('./lt-icons.js');
const P = require('./people-directory.js');
assert.strictEqual(P.ROLES.consultant, 'Consultant');
const NOW = Date.parse('2026-12-29T12:00:00Z');
const conSheet = P.sheetHtml({ auth_user_id: 'c1', app_user_id: 'con_1', display_name: 'Sam Consultant', role: 'consultant', active: true, email: 'sam@example.test' }, NOW);
assert.ok(conSheet.includes('Consultant projects') && conSheet.includes('id="pdConsultantProjects"'), 'consultant profile sheet renders project assignment block');
assert.ok(!P.sheetHtml({ auth_user_id: 'a1', app_user_id: 'u1', display_name: 'Alex Admin', role: 'admin', active: true }, NOW).includes('Consultant projects'), 'non-consultant sheet omits consultant projects');
assert.ok(!/font-size:\s*(?:[0-9]|1[01])px/.test(P.CSS) && !/font:[^;]*\b(?:[0-9]|1[01])px/.test(P.CSS), 'people directory CSS keeps all text >= 12px');

// 6. SQL migration & clean-install schema
assert.ok(/CHECK \(role IN \([\s\S]*'core', 'consultant'\s*\)\)/.test(sql), 'migration role CHECK includes consultant');
assert.ok(/CREATE TABLE IF NOT EXISTS public\.consultant_projects/.test(sql), 'migration creates consultant_projects');
assert.ok(/UNIQUE \(consultant_user_id, project_id\)/.test(sql), 'consultant_projects has unique constraint');
assert.ok(/CREATE POLICY "consultant_projects self read"/.test(sql) && /consultant_user_id = \(SELECT public\.st_app_user_id\(\)\)/.test(sql), 'consultant can only read own assignments');
assert.ok(/CREATE POLICY "projects consultant limit" ON public\.projects[\s\S]*AS RESTRICTIVE/.test(sql), 'projects has restrictive consultant limit');
assert.ok(/CREATE POLICY "sos_letters consultant read" ON public\.sos_letters/.test(sql) && /CREATE POLICY "sos_letters consultant limit" ON public\.sos_letters[\s\S]*AS RESTRICTIVE/.test(sql), 'sos_letters scoped to assigned projects');
assert.ok(/CREATE POLICY "samples consultant read" ON public\.samples[\s\S]*status IN \('complete', 'approved'\)/.test(sql), 'samples scoped to completed/approved reports only');
assert.ok(/CREATE POLICY "samples consultant limit" ON public\.samples[\s\S]*AS RESTRICTIVE/.test(sql), 'samples has restrictive consultant limit');
assert.ok(/consultant role excluded/.test(sql) && /AS RESTRICTIVE FOR ALL TO authenticated/.test(sql), 'restrictive deny on every other RLS table');
assert.ok(!/DROP TABLE|DELETE FROM|TRUNCATE/i.test(sql.replace(/--.*$/gm, '')), 'migration is purely additive');
assert.ok(/'core', 'consultant'/.test(supRoleSql), 'in-app role SQL includes consultant');
assert.ok(schemaSql.includes('consultant_projects') && /'core', 'consultant'/.test(schemaSql), 'schema.sql includes consultant role and consultant_projects');

console.log('consultant-portal.test.js passed');
