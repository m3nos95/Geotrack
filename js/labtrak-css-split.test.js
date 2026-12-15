'use strict';
// Step 1 CSS split: the page links css/labtrak.css and css/motion.css with APP_BUILD,
// and no leftover inline <style> block in the page is larger than 200 lines.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { ROOT, EXPECTED_APP_BUILD, readLabtrakHtml } = require('./test-support/labtrak-source');

const html = readLabtrakHtml();
const sw = fs.readFileSync(path.join(ROOT, 'labtrak-sw.js'), 'utf8');

const labtrakLink = '<link rel="stylesheet" href="css/labtrak.css?v=' + EXPECTED_APP_BUILD + '">';
const motionLink = '<link id="motion-system" rel="stylesheet" href="css/motion.css?v=' + EXPECTED_APP_BUILD + '">';
assert.strictEqual(html.split(labtrakLink).length - 1, 1, 'css/labtrak.css linked once with ?v=APP_BUILD');
assert.strictEqual(html.split(motionLink).length - 1, 1, 'css/motion.css linked once with id=motion-system and ?v=APP_BUILD');
assert.ok(fs.existsSync(path.join(ROOT, 'css/labtrak.css')), 'css/labtrak.css exists');
assert.ok(fs.existsSync(path.join(ROOT, 'css/motion.css')), 'css/motion.css exists');
assert.ok(sw.includes('css/labtrak.css?v=' + EXPECTED_APP_BUILD), 'precache includes labtrak.css');
assert.ok(sw.includes('css/motion.css?v=' + EXPECTED_APP_BUILD), 'precache includes motion.css');

assert.ok(html.includes('<style id="ccrl-assessor-lock">'), 'ccrl-assessor-lock stays inline');
assert.ok(!/<style(?![^>]*id="ccrl-assessor-lock")[^>]*>/.test(html.replace(/<script\b[\s\S]*?<\/script>/gi, '')),
  'no other inline <style> elements in the page outside scripts');

const pageHtml = html.replace(/<script\b[\s\S]*?<\/script>/gi, '');
const blocks = [];
const re = /<style\b([^>]*)>([\s\S]*?)<\/style>/gi;
let m;
while ((m = re.exec(pageHtml))) {
  blocks.push({
    attrs: m[1].trim(),
    lines: m[2].split('\n').length,
  });
}
assert.ok(blocks.length >= 1, 'at least the ccrl lock style remains');
blocks.forEach(b => {
  assert.ok(b.lines <= 200, 'inline <style> ' + (b.attrs || '(no attrs)') + ' is ' + b.lines + ' lines');
});

console.log('labtrak-css-split: links ok, inline style blocks=' + blocks.length +
  ' maxLines=' + Math.max(...blocks.map(b => b.lines)));
