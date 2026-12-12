'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261215_borelog_rls_speed.sql'), 'utf8');
const live = sql.replace(/^--.*$/gm, '');
// No policy may call st_current_role() bare: it must be wrapped as (SELECT ...) so it runs once per query.
const bare = live.match(/(?<!SELECT )public\.st_current_role\(\)/g) || [];
assert.strictEqual(bare.length, 0, 'bare st_current_role() runs per row');
['borelog_projects', 'borelog_borings', 'borelog_samples'].forEach(t => assert.ok(sql.includes("'" + t + "'"), t + ' covered'));
assert.ok(/core role excluded/.test(sql) && /AS RESTRICTIVE/.test(sql), 'core fence kept');
assert.ok(sql.includes("NOT IN (''pm'', ''supplier'')"), 'pm/supplier stay out of BoreLog');
assert.ok(/NOTIFY pgrst/.test(sql));
console.log('borelog-rls-speed.test.js ok');
