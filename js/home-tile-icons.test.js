'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { ROOT, readLabtrakHtml } = require('./test-support/labtrak-source');

const html = readLabtrakHtml();
const tiles = [...html.matchAll(/<button\b[^>]*\bid="(home-app-[^"]+)"[^>]*>([\s\S]*?)<\/button>/g)];
assert.deepStrictEqual(tiles.map(t => t[1]).sort(), [
  'arrival', 'concrete', 'contrak', 'core', 'dash', 'etickets', 'field', 'geotrak',
  'map', 'projects', 'r18', 'samples', 'scan', 'soil', 'sources'
].map(n => 'home-app-' + n).sort());

const ids = new Set();
for (const [, id, body] of tiles) {
  assert.match(body, /<svg class="home-tile-svg" viewBox="0 0 128 128"[^>]*aria-hidden="true"/, id);
  assert.match(body, /class="home-app-name"/, id);
  assert.doesNotMatch(body, /<img\b|<image\b|href=|data:image/i, id + ' uses only inline vector artwork');
  const local = new Set([...body.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  for (const x of local) {
    assert.ok(!ids.has(x), 'unique SVG id ' + x);
    ids.add(x);
  }
  for (const m of body.matchAll(/url\(#([^)]+)\)/g)) assert.ok(local.has(m[1]), id + ' resolves ' + m[1]);
  if (id === 'home-app-field') assert.ok(body.includes('hti-field-yellow'), 'Field Control shows the yellow nuclear gauge');
}

const css = fs.readFileSync(path.join(ROOT, 'css/layout-general.css'), 'utf8');
const start = css.indexOf('/* Home tile artwork and layout */');
assert.ok(start >= 0);
const art = css.slice(start);
assert.match(art, /background: var\(--lt-panel-2\) !important; background-image: none !important/);
assert.match(art, /html\[data-theme="light"\][^\n]+\.home-app/);
const base = art.match(/\.home-app-grid > \.home-app \{([\s\S]*?)\n\}/)[1];
assert.doesNotMatch(base, /(?:^|[;\s])display\s*:/, 'preserve existing tile visibility rules');
assert.match(art, /@media \(max-width: 600px\)[\s\S]*?repeat\(2,minmax\(0,1fr\)\)/);
console.log('home-tile-icons.test.js: ok');
