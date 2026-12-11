'use strict';
// Home hub tiles: title only, icon+title centered, drag the tile itself, persist order.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {
  ROOT, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD, readLabtrakHtml, readLabtrakSource,
} = require('./test-support/labtrak-source');

const html = readLabtrakHtml();
const source = readLabtrakSource();
const hubJs = fs.readFileSync(path.join(ROOT, 'js/modules/home-hub.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'labtrak-sw.js'), 'utf8');

assert.ok(html.includes(`const APP_BUILD = '${EXPECTED_APP_BUILD}'`));
assert.ok(html.includes(`const BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`));
assert.strictEqual(EXPECTED_BORELOG_BUILD, '2026.12.09-drive');
assert.ok(!/guide-speak-on/.test(hubJs), 'home hub does not touch Speak');

const gridHtml = html.slice(html.indexOf('class="home-app-grid"'), html.indexOf('</div>', html.indexOf('id="home-app-dash"')));
assert.ok(gridHtml.includes('id="home-app-soil"'));
assert.ok(!gridHtml.includes('home-app-sub'), 'no subtitle markup on hub tiles');
assert.ok(!/Pavement cores|Samples, tests, and analysis|Field reports and inspections|Manage project data|Quarries, pits, and suppliers/.test(gridHtml),
  'subtitle copy is gone from the home grid');
assert.ok(!/drag-handle|home-app-handle|lti-grip|lti-grip-vertical|class="[^"]*handle/.test(gridHtml),
  'no handle control on hub tiles');
assert.ok(!/setTimeout\s*\(/.test(hubJs) && !/pressTimer/.test(hubJs),
  'drag starts from pointer move, not a delayed press timer');
assert.ok(hubJs.includes('pointerdown') && hubJs.includes('HOME_TILE_DRAG_PX'),
  'the tile itself is the pointer drag target');
assert.ok(!/^\s*(import|export)\s/m.test(hubJs), 'classic script');
assert.ok(html.includes('<script src="js/modules/home-hub.js?v=' + EXPECTED_APP_BUILD + '"></script>'));
assert.ok(sw.includes("'js/modules/home-hub.js?v=" + EXPECTED_APP_BUILD + "'"));

assert.ok(/#app\.on-home \.home-app \{[\s\S]*?align-items:\s*center/.test(html),
  'phone tiles center icon and title');
assert.ok(/#app\.on-home \.home-app-name \{[^}]*text-align:\s*center/.test(html),
  'phone title is centered');
assert.ok(/#app\.on-home \.home-app-copy \{[^}]*align-items:\s*center/.test(html),
  'phone copy column is centered');
assert.ok(!/#app\.on-home \.home-app-sub \{[^}]*display:\s*block/.test(html),
  'phone stylesheet does not show a subtitle');
assert.ok(/\.home-app-sub \{ display: none/.test(html), 'subtitle stays hidden if leftover');
assert.ok(!/#app\.on-home \.home-app::after \{[\s\S]*content:\s*'›'/.test(html),
  'phone chevron is gone so the title can sit in the center');
assert.ok(html.includes('grid-template-columns: repeat(4, minmax(0, 148px))'));
assert.ok(html.includes('grid-template-columns: repeat(2, minmax(0, 158px))'));
assert.ok(html.includes('grid-template-columns: repeat(6, minmax(0, 1fr))'));
assert.ok(html.includes("sharedOfficeLoad('home_tile_order')"));
assert.ok(source.includes('if (typeof restoreHomeTileOrder === \'function\') restoreHomeTileOrder();'));

function makeParent(ids) {
  const items = [];
  const parent = { children: items };
  const sync = () => { items.forEach((el, i) => { el.nextSibling = items[i + 1] || null; }); };
  parent.appendChild = function (el) {
    const i = items.indexOf(el);
    if (i >= 0) items.splice(i, 1);
    items.push(el);
    el.parentNode = parent;
    sync();
    return el;
  };
  parent.insertBefore = function (el, ref) {
    const i = items.indexOf(el);
    if (i >= 0) items.splice(i, 1);
    if (!ref) items.push(el);
    else items.splice(Math.max(0, items.indexOf(ref)), 0, el);
    el.parentNode = parent;
    sync();
    return el;
  };
  ids.forEach(id => {
    items.push({ id, className: 'home-app', parentNode: parent, nextSibling: null });
  });
  sync();
  return parent;
}

function runHub(extra) {
  const store = extra && extra.store || {};
  const sandbox = Object.assign({
    console,
    JSON,
    Array,
    String,
    Math,
    document: extra && extra.document,
    currentUser: extra && extra.currentUser,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
    },
    sharedOfficeSave: extra && extra.sharedOfficeSave,
    sharedOfficeWrite: extra && extra.sharedOfficeWrite,
  }, extra || {});
  sandbox.store = store;
  vm.createContext(sandbox);
  vm.runInContext(hubJs.replace(/\nif \(typeof document[\s\S]*$/, '\n'), sandbox);
  return sandbox;
}

function plain(v) { return JSON.parse(JSON.stringify(v)); }
const box = runHub();
assert.deepStrictEqual(
  plain(box.mergeHomeTileOrder(['b', 'a'], ['a', 'b', 'c'])),
  ['b', 'a', 'c'],
  'saved order first, new tiles appended'
);
assert.deepStrictEqual(
  plain(box.mergeHomeTileOrder(['gone', 'b'], ['a', 'b'])),
  ['b', 'a'],
  'drop ids that no longer exist'
);
assert.deepStrictEqual(
  plain(box.mergeHomeTileOrder(null, ['a', 'b'])),
  ['a', 'b'],
  'missing save keeps document order'
);

const grid = makeParent(['home-app-soil', 'home-app-concrete', 'home-app-field']);
assert.deepStrictEqual(
  plain(box.applyHomeTileOrderTo(grid, ['home-app-field', 'home-app-soil'])),
  ['home-app-field', 'home-app-soil', 'home-app-concrete']
);
assert.deepStrictEqual(grid.children.map(n => n.id), ['home-app-field', 'home-app-soil', 'home-app-concrete']);

const moved = makeParent(['a', 'b', 'c']);
assert.ok(box.homeHubMoveTile(moved, moved.children[0], moved.children[2]));
assert.deepStrictEqual(moved.children.map(n => n.id), ['b', 'c', 'a']);

const store = {};
const saved = [];
const userBox = runHub({
  currentUser: { id: 'tech-9' },
  store,
  sharedOfficeSave: (id, payload) => { saved.push({ id, payload }); },
});
userBox.saveHomeTileOrder(['home-app-field', 'home-app-soil']);
assert.ok(store['labtrak_home_tile_order_tech-9']);
assert.strictEqual(saved.length, 1);
assert.strictEqual(saved[0].id, 'home_tile_order');
assert.deepStrictEqual(plain(saved[0].payload.byUser['tech-9']), ['home-app-field', 'home-app-soil']);

const browserBox = runHub({ currentUser: null, store: {} });
browserBox.saveHomeTileOrder(['home-app-soil']);
assert.ok(browserBox.store[browserBox.HOME_TILE_ORDER_BROWSER_KEY]);
assert.ok(!Object.keys(browserBox.store).some(k => /tech|user/.test(k)), 'anon order stays on this browser');

const adoptStore = {};
const writes = [];
const adoptBox = runHub({
  currentUser: { id: 'u1' },
  store: adoptStore,
  sharedOfficeWrite: (id, payload) => writes.push({ id, payload }),
});
adoptBox.homeHubAdoptShared({ byUser: { u1: ['home-app-core', 'home-app-soil'] } });
assert.deepStrictEqual(plain(JSON.parse(adoptStore['labtrak_home_tile_order_u1'])), ['home-app-core', 'home-app-soil']);

console.log('labtrak-home-hub.test.js: ok');
