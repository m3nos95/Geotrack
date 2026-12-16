'use strict';
// Lazy LabTrak modules (js/core/lazy.js): the registry, the precache, the stub list and the loader.
// The stub list in lazy.js is generated with an acorn parser; this test re-derives it with regexes
// so it fails when a lazy module gains a global that eager code uses but has no stub.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const { ROOT, EXPECTED_APP_BUILD, readLabtrakHtml, lazyMarkers } = require('./test-support/labtrak-source');

const html = readLabtrakHtml();
const lazySrc = fs.readFileSync(path.join(ROOT, 'js/core/lazy.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'labtrak-sw.js'), 'utf8');
const literal = (name) => {
  const m = lazySrc.match(new RegExp('const ' + name + ' = (\\{[\\s\\S]*?\\n\\});'));
  assert.ok(m, name + ' is declared in js/core/lazy.js');
  return Function('return ' + m[1])();
};
const MODULES = literal('LT_LAZY_MODULES');
const VIEWS = literal('LT_LAZY_VIEWS');
const STUBS = literal('LT_LAZY_STUBS');

// Lazy-module globals that eager code reads as values (not calls). Each needs a reason why it is
// never read before its module loads.
const VALUE_READS = {
  __r18Compliance: 'filled by r18_prepareCompliance(); every report renderer awaits that stub first',
  LabTrakPeopleDirectory: 'renderPeopleDirectory awaits ltLoadModule(\'people\') before its guard',
  LabTrakSupplierPortal: 'renderSupplierPortal awaits ltLoadModule(\'supplier\') before its guard',
};

// 1. Registry: every file exists, parses, has its page marker, is not script-tagged, is precached.
const markers = lazyMarkers(html);
const lazyFiles = new Set();
for (const [mod, files] of Object.entries(MODULES)) {
  assert.ok(Array.isArray(STUBS[mod]), mod + ' has a stub list (may be empty)');
  for (const f of files) {
    lazyFiles.add(f);
    assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' exists');
    execFileSync(process.execPath, ['--check', path.join(ROOT, f)]);
    assert.ok(markers.some(m => m.file === f && m.module === mod), f + ' has <!-- lt-lazy:' + mod + ' ' + f + ' -->');
    assert.ok(!new RegExp('<script[^>]+src="' + f.replace(/[.]/g, '\\.') + '[?"]').test(html), f + ' is not script-tagged');
    assert.ok(sw.includes("'" + f + '?v=' + EXPECTED_APP_BUILD + "'"), f + ' is precached with the build (offline first open)');
  }
}
for (const m of markers) assert.ok((MODULES[m.module] || []).includes(m.file), m.file + ' marker is in LT_LAZY_MODULES.' + m.module);
for (const mod of Object.keys(VIEWS)) assert.ok(MODULES[mod], 'LT_LAZY_VIEWS.' + mod + ' is a module');
assert.ok(MODULES.r18.indexOf('js/r18-checklists.js') < MODULES.r18.indexOf('js/modules/r18-checklists-ui.js'),
  'r18-checklists-ui needs window.R18Checklists at load');
assert.ok(sw.includes("'js/core/lazy.js?v=" + EXPECTED_APP_BUILD + "'"), 'lazy.js is precached');

// 2. lazy.js loads before every other app script, so stubs exist before any handler or boot code.
const tags = [...html.matchAll(/<script src="([^"?]+)(?:\?v=([^"]*))?"/g)].map(m => ({ file: m[1], v: m[2], at: m.index }));
const lazyTag = tags.find(t => t.file === 'js/core/lazy.js');
assert.ok(lazyTag && lazyTag.v === EXPECTED_APP_BUILD, 'js/core/lazy.js is script-tagged with the build');
for (const t of tags) {
  if (t === lazyTag || /^https?:/.test(t.file) || t.file === 'config/tenant.js' || t.file === 'js/lt-icons.js') continue;
  assert.ok(t.at > lazyTag.at, t.file + ' loads after js/core/lazy.js');
}
assert.ok(lazyTag.at < html.indexOf('<script>', html.indexOf('config/tenant.js')), 'lazy.js loads before the app inline scripts');

// 3. Stub coverage. Globals a lazy module defines = its window./root. assignments (all six files are
//    IIFEs, so nothing else leaks). Eager text = the page (markup + inline scripts) + every eager
//    local script file.
const eagerFiles = tags.map(t => t.file).filter(f => !/^https?:/.test(f) && f !== 'js/core/lazy.js' && fs.existsSync(path.join(ROOT, f)));
// CSS attribute selectors such as [onclick*="r18_x"] are not references.
const htmlNoCss = html.replace(/<style[\s\S]*?<\/style>/g, '');
const eagerText = [htmlNoCss, ...eagerFiles.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8'))].join('\n');
const fileText = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const esc = (n) => n.replace(/\$/g, '\\$');
const allStubs = new Set();
const missing = [];
for (const [mod, files] of Object.entries(MODULES)) {
  const src = files.map(fileText).join('\n');
  const otherLazy = Object.entries(MODULES).filter(([m]) => m !== mod).flatMap(([, fs2]) => fs2).map(fileText).join('\n');
  // root.X is the global only in the UMD files whose IIFE parameter is root; elsewhere root is a DOM node.
  const globals = new Set(files.flatMap(f => {
    const t = fileText(f);
    const re = /^\s*(?:'use strict';\s*)?\(function \(root\b/m.test(t) ? /\b(?:window|root)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g : /\bwindow\.([A-Za-z_$][\w$]*)\s*=(?!=)/g;
    return [...t.matchAll(re)].map(m => m[1]);
  }));
  for (const n of globals) {
    const re = new RegExp('(^|[^\\w$.])' + esc(n) + '(?![\\w$])|\\bwindow\\.' + esc(n) + '(?![\\w$])', 'm');
    if (!re.test(eagerText) && !re.test(otherLazy)) continue;
    const isFn = new RegExp('\\b(?:window|root)\\.' + esc(n) + '\\s*=\\s*(?:async\\s+)?(?:function\\b|\\([^)]*\\)\\s*=>|[A-Za-z_$][\\w$]*\\s*=>)').test(src);
    if (isFn && !STUBS[mod].includes(n)) missing.push(n + ' (' + mod + ') is used outside its lazy module but has no stub in LT_LAZY_STUBS');
    if (!isFn && !VALUE_READS[n]) missing.push(n + ' (' + mod + ') is read outside its lazy module; it needs a stub or a VALUE_READS reason');
  }
  for (const n of STUBS[mod]) {
    allStubs.add(n);
    assert.ok(new RegExp('\\b(?:window|root)\\.' + esc(n) + '\\s*=').test(src), n + ' stub: ' + mod + ' defines window.' + n + ' (the real one replaces the stub)');
  }
}
assert.deepStrictEqual(missing, [], 'every lazy global used elsewhere has a stub');
// No eager script calls a stub at its top level (column 0), and lazy names are never read at top level.
for (const f of eagerFiles) {
  const src = fileText(f);
  for (const n of [...allStubs, ...Object.keys(VALUE_READS)]) {
    assert.ok(!new RegExp('^(?:window\\.)?' + esc(n) + '\\b', 'm').test(src), f + ' uses lazy ' + n + ' at top level');
  }
}

// 4. Hooks: switchView waits for the screen's module; the two object consumers await their module.
assert.ok(/if \(name === 'labmap'\) name = 'maptrak';\n\s*\/\/[^\n]*\n\s*if \(typeof ltViewGate === 'function' && ltViewGate\(name, \(\) => switchView\(name, opts\)\)\) return;/.test(html),
  'switchView defers lazy screens after role redirects and aliases');
const admin = fileText('js/modules/admin.js');
const concrete = fileText('js/modules/concrete.js');
assert.ok(admin.indexOf("await ltLoadModule('people')") > 0 && admin.indexOf("await ltLoadModule('people')") < admin.indexOf('!window.LabTrakPeopleDirectory) return;'), 'renderPeopleDirectory loads people first');
assert.ok(concrete.indexOf("await ltLoadModule('supplier')") > 0 && concrete.indexOf("await ltLoadModule('supplier')") < concrete.indexOf('!window.LabTrakSupplierPortal) return;'), 'renderSupplierPortal loads supplier first');

// 5. Loader behavior in a sandbox: cached promise, ordered injection with ?v=, stubs forward
//    args/this and get replaced, failure drops the cache, toasts, and a retry skips loaded files.
(async () => {
  const injected = [];
  const toasts = [];
  let failOnce = null;
  const head = {
    appendChild(s) {
      injected.push(s.src);
      setTimeout(() => {
        const file = s.src.split('?')[0];
        if (failOnce === file) { failOnce = null; s.onerror(); return; }
        if (file === 'js/modules/r18-app.js') {
          ctx.window.r18_toggleNotes = function (a, b) { return ['real', this && this.tag, a, b]; };
          ctx.window.r18Init = async function () { return 'init'; };
        }
        if (file === 'js/people-directory.js') ctx.window.LabTrakPeopleDirectory = {};
        s.onload();
      }, 1);
    },
  };
  const ctx = {
    document: {
      currentScript: { src: 'https://x.test/js/core/lazy.js?v=' + EXPECTED_APP_BUILD },
      createElement: () => ({ remove() {} }),
      head,
      documentElement: { classList: { add() {}, remove() {} } },
    },
    showToast: (m, k) => toasts.push([m, k]),
    console: { warn() {} },
    setTimeout, clearTimeout, URL, Promise,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(lazySrc + '\n;this.__api = { ltLoadModule, ltViewGate, ltModuleLoaded };', ctx);
  const api = ctx.__api;
  for (const [mod, names] of Object.entries(STUBS)) for (const n of names) {
    assert.strictEqual(typeof ctx.window[n], 'function', n + ' stub installed');
    assert.strictEqual(ctx.window[n].__ltLazyStub, mod, n + ' is marked as a stub');
  }
  // failure on the third r18 file, then retry
  failOnce = 'js/modules/r18-app.js';
  await assert.rejects(api.ltLoadModule('r18'));
  assert.strictEqual(toasts.length, 1, 'failed load shows a toast');
  assert.ok(!api.ltModuleLoaded('r18'));
  injected.length = 0;
  const self = { tag: 'me' };
  const out = await ctx.window.r18_toggleNotes.call(self, 1, 2);
  assert.deepStrictEqual(out, ['real', 'me', 1, 2], 'stub forwards this + args to the real function');
  assert.deepStrictEqual(injected, ['js/modules/r18-app.js', 'js/modules/r18-checklists-ui.js'].map(f => f + '?v=' + EXPECTED_APP_BUILD),
    'retry only loads the files that did not load, in order, with the build ?v=');
  assert.ok(!ctx.window.r18_toggleNotes.__ltLazyStub, 'real function replaced the stub');
  assert.strictEqual(api.ltLoadModule('r18'), api.ltLoadModule('r18'), 'cached promise');
  // view gate: only the latest request resumes
  let resumed = [];
  assert.strictEqual(api.ltViewGate('r18', () => resumed.push('r18')), false, 'loaded module does not defer');
  assert.strictEqual(api.ltViewGate('home', () => resumed.push('home')), false, 'eager views never defer');
  await api.ltLoadModule('people');
  assert.strictEqual(typeof ctx.window.LabTrakPeopleDirectory, 'object');
  console.log('labtrak-lazy-modules: ' + Object.keys(MODULES).length + ' lazy module(s), ' + allStubs.size + ' stub(s) OK');
})().catch(e => { console.error(e); process.exit(1); });
