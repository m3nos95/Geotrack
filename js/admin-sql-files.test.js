'use strict';
// Step 7 commit 2: SQL behind the Settings copy buttons lives in sql/*.sql,
// is fetched at click time with the build ?v=, and is precached for offline use.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { ROOT, EXPECTED_APP_BUILD, readLabtrakHtml } = require('./test-support/labtrak-source');

const html = readLabtrakHtml();
const admin = fs.readFileSync(path.join(ROOT, 'js/modules/admin.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'labtrak-sw.js'), 'utf8');
const mig = (f) => fs.readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8');

const map = {
  siRoleSql: 'supplier-role.sql', siMixSql: 'mix-designs.sql', siMixCompanySql: 'mix-company.sql',
  siTicketSql: 'concrete-tickets.sql', siEticketUpgradeSql: 'eticket-upgrade.sql',
  siEticketReviewSql: 'eticket-review.sql', siProfileSql: 'supplier-profiles.sql',
  peopleDirectorySql: 'people-directory.sql', borelogSql: 'borelog.sql', r18Sql: 'r18.sql',
  labtrakSourceSql: 'labtrak-source.sql', glossarySql: 'glossary.sql', glossaryProjectSql: 'glossary-project.sql',
};
for (const [id, file] of Object.entries(map)) {
  const abs = path.join(ROOT, 'sql', file);
  assert.ok(fs.existsSync(abs), file + ' exists');
  const text = fs.readFileSync(abs, 'utf8');
  assert.ok(text.trim().length > 100, file + ' has SQL');
  assert.ok(!/&(lt|gt|amp);/.test(text), file + ' is plain SQL, not HTML-escaped');
  assert.ok(sw.includes("'sql/" + file + '?v=' + EXPECTED_APP_BUILD + "'"), file + ' is precached with the build');
  assert.ok(admin.includes("fillSqlBlob('" + id + "', '" + file + "')"), id + ' is filled from ' + file + ' on click');
  const m = html.match(new RegExp('<(template|pre) id="' + id + '"[^>]*>([\\s\\S]*?)</(template|pre)>'));
  assert.ok(m, id + ' element stays in the page');
  assert.strictEqual(m[2], '', id + ' no longer inlines SQL');
}
assert.ok(admin.includes("fetch('sql/' + name + '?v=' + APP_BUILD)"), 'relative path with the build');
assert.ok(fs.readFileSync(path.join(ROOT, 'sql/people-directory.sql'), 'utf8').trim() === mig('20261219_recovery_reset_target.sql').trim(),
  'people directory SQL equals its migration');

// Copy LabTrak SQL matches the current migrations.
const lt = fs.readFileSync(path.join(ROOT, 'sql/labtrak-source.sql'), 'utf8');
assert.ok(lt.includes(mig('20261207_labtrak_source.sql').trim()), 'includes 20261207_labtrak_source.sql verbatim');
assert.ok(lt.includes(mig('20261215_labtrak_rls_speed.sql').trim()), 'includes 20261215_labtrak_rls_speed.sql verbatim');
const portal = mig('20261216_supplier_portal.sql');
assert.ok(lt.indexOf('company_id = (SELECT public.st_supplier_company_id())') > lt.indexOf('supabase/migrations/20261216_supplier_portal.sql'),
  'current supplier_profiles read policy comes after the 20261207 one');
assert.ok(portal.includes('DROP POLICY IF EXISTS "concrete_sets supplier read" ON public.concrete_sets;') &&
  lt.lastIndexOf('DROP POLICY IF EXISTS "concrete_sets supplier read"') > lt.lastIndexOf('CREATE POLICY "concrete_sets supplier read"'),
  'old concrete supplier read policies end up dropped, as in 20261216');
assert.ok(lt.includes('CREATE TABLE IF NOT EXISTS public.supplier_profiles') && lt.includes('ENABLE ROW LEVEL SECURITY') &&
  lt.includes('ADD COLUMN IF NOT EXISTS created_by'), 'still passes the copy button check');
console.log('admin-sql-files tests passed');
