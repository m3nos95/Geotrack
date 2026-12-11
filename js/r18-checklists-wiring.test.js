'use strict';
// R-18 checklist UI wiring: script/css tags with ?v=APP_BUILD, hooks in js/modules/r18-app.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { ROOT, EXPECTED_APP_BUILD, readLabtrakHtml } = require('./test-support/labtrak-source');

const html2 = readLabtrakHtml();
const sw = fs.readFileSync(path.join(ROOT, 'labtrak-sw.js'), 'utf8');
assert.ok(html2.includes('<script src="js/r18-scope.js?v=' + EXPECTED_APP_BUILD + '"></script>'));
assert.ok(html2.indexOf('js/r18-scope.js') < html2.indexOf('js/r18-checklists.js'));
assert.ok(html2.includes('<script src="js/r18-checklists.js?v=' + EXPECTED_APP_BUILD + '"></script>'));
assert.ok(html2.includes('<script src="js/modules/r18-checklists-ui.js?v=' + EXPECTED_APP_BUILD + '"></script>'));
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
