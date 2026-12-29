'use strict';
// Installable app (PWA): manifest linked + valid, icons exist at declared sizes,
// iOS home-screen tags present, service worker precaches manifest + icons.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { readLabtrakSource } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const html = readLabtrakSource();
const sw = fs.readFileSync(path.join(root, 'labtrak-sw.js'), 'utf8');

// Manifest linked from the LabTrak entry page.
const link = html.match(/<link rel="manifest" href="([^"]+)">/);
assert.ok(link, 'deldot-sampletrack.html links a web app manifest');
const manifestPath = path.join(root, link[1]);
assert.ok(fs.existsSync(manifestPath), 'manifest file exists: ' + link[1]);
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

assert.strictEqual(manifest.name, 'LabTrak');
assert.ok(manifest.short_name && manifest.short_name.length <= 12, 'short_name set');
assert.strictEqual(manifest.display, 'standalone');
assert.strictEqual(manifest.orientation, 'any');
assert.strictEqual(manifest.theme_color, '#041428');
assert.strictEqual(manifest.background_color, '#041428');

// Scope lines up with the service worker registration ({ scope: './' }).
assert.ok(/navigator\.serviceWorker\.register\('labtrak-sw\.js\?v=' \+ APP_BUILD, \{ scope: '\.\/' \}\)/.test(html),
  'service worker registers with scope ./');
assert.strictEqual(manifest.scope, './', 'manifest scope matches the service worker scope');
assert.strictEqual(manifest.start_url, './deldot-sampletrack.html', 'start_url opens the LabTrak page');

function pngSize(file) {
  const b = fs.readFileSync(file);
  assert.strictEqual(b.slice(1, 4).toString('ascii'), 'PNG', file + ' is a PNG');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

const icons = manifest.icons || [];
const has = (size, purpose) => icons.some(i => i.sizes === size && String(i.purpose || 'any').split(/\s+/).includes(purpose));
assert.ok(has('192x192', 'any'), 'manifest has a 192 any icon');
assert.ok(has('512x512', 'any'), 'manifest has a 512 any icon');
assert.ok(has('512x512', 'maskable'), 'manifest has a 512 maskable icon');
for (const icon of icons) {
  const file = path.join(root, icon.src.replace(/^\.\//, ''));
  assert.ok(fs.existsSync(file), 'icon exists: ' + icon.src);
  const [w, h] = icon.sizes.split('x').map(Number);
  const got = pngSize(file);
  assert.strictEqual(got.w, w, icon.src + ' width');
  assert.strictEqual(got.h, h, icon.src + ' height');
}

// iOS home-screen tags.
assert.ok(/<meta name="apple-mobile-web-app-capable" content="yes">/.test(html), 'apple-mobile-web-app-capable');
assert.ok(/<meta name="apple-mobile-web-app-status-bar-style" content="[^"]+">/.test(html), 'apple status bar style');
assert.ok(/<meta name="apple-mobile-web-app-title" content="LabTrak">/.test(html), 'apple-mobile-web-app-title');
const apple = html.match(/<link rel="apple-touch-icon" href="([^"]+)">/);
assert.ok(apple, 'apple-touch-icon linked');
const appleSize = pngSize(path.join(root, apple[1]));
assert.deepStrictEqual(appleSize, { w: 180, h: 180 }, 'apple-touch-icon is 180x180');
assert.ok(/<link rel="icon"/.test(html), 'favicon still present');

// viewport-fit=cover intentionally not added: existing safe-area padding would
// start applying in mobile Safari tabs and change the browser layout.
assert.ok(/<meta name="viewport" content="width=device-width, initial-scale=1\.0, maximum-scale=1\.0">/.test(html),
  'viewport meta unchanged');

// Service worker precaches the manifest and every icon.
const precache = [link[1], apple[1], ...icons.map(i => i.src.replace(/^\.\//, ''))];
for (const rel of new Set(precache)) {
  assert.ok(sw.includes("'" + rel + "'"), 'service worker precaches ' + rel);
}

// Install UI exists and stays hidden by default.
assert.ok(/id="ltInstallBanner"[^>]*hidden/.test(html), 'install banner hidden by default');
assert.ok(/id="ltInstallSetting"[^>]*hidden/.test(html), 'settings install row hidden by default');
assert.ok(/beforeinstallprompt/.test(html), 'handles beforeinstallprompt');
assert.ok(/labtrak_install_dismissed/.test(html), 'remembers dismissal');

console.log('labtrak-pwa: manifest, icons, iOS tags, precache OK');
