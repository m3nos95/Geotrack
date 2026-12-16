'use strict';
// R-18 checklist UI wiring: script/css tags with ?v=APP_BUILD, hooks in js/modules/r18-app.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { ROOT, EXPECTED_APP_BUILD, readLabtrakHtml } = require('./test-support/labtrak-source');

const html2 = readLabtrakHtml();
const sw = fs.readFileSync(path.join(ROOT, 'labtrak-sw.js'), 'utf8');
// R-18 is a lazy module (js/core/lazy.js): its files load in registry order the first time R-18 opens.
const lazyJs = fs.readFileSync(path.join(ROOT, 'js/core/lazy.js'), 'utf8');
const r18Files = (lazyJs.match(/\br18: \[([^\]]*)\]/) || [])[1] || '';
assert.ok(r18Files.indexOf("'js/r18-scope.js'") >= 0 && r18Files.indexOf("'js/r18-scope.js'") < r18Files.indexOf("'js/r18-checklists.js'"));
assert.ok(r18Files.indexOf("'js/r18-checklists.js'") < r18Files.indexOf("'js/modules/r18-checklists-ui.js'"));
for (const f of ['js/r18-scope.js', 'js/r18-checklists.js', 'js/modules/r18-checklists-ui.js']) {
  assert.ok(html2.includes('<!-- lt-lazy:r18 ' + f + ' -->'), f + ' is a lazy r18 file');
  assert.ok(sw.includes("'" + f + '?v=' + EXPECTED_APP_BUILD + "'"), f + ' is precached');
}
assert.ok(html2.includes('<link rel="stylesheet" id="r18clCss" href="css/r18-checklists.css?v=' + EXPECTED_APP_BUILD + '">'));
assert.ok(sw.includes('css/r18-checklists.css?v=' + EXPECTED_APP_BUILD), 'service worker list has the checklist CSS');
assert.ok(html2.indexOf('js/r18-checklists.js') < html2.indexOf('js/modules/r18-checklists-ui.js'));
const app = fs.readFileSync(path.join(ROOT, 'js/modules/r18-app.js'), 'utf8');
assert.ok(/r18_setTrainingSubTab\('checklists'\)/.test(app));
assert.ok(/R18ChecklistUI\.renderTab/.test(app));
assert.ok(/R18ChecklistUI\.trainingsBlock\(userId\)/.test(app));
assert.ok(/t\.evaluationId[\s\S]{0,80}r18cl_openEval/.test(app), 'checklist-backed training rows open the record instead of Del');
const css = fs.readFileSync(path.join(ROOT, 'css/r18-checklists.css'), 'utf8');
assert.ok(/var\(--lt-bg, #041428\)/.test(css), 'uses LabTrak theme tokens');
console.log('r18-checklists-wiring: ok');
