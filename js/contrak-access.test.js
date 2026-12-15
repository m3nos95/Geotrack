'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ROOT, readLabtrakSource } = require('./test-support/labtrak-source');

const src = fs.readFileSync(path.join(ROOT, 'js/modules/contrak.js'), 'utf8');
const sampletrack = readLabtrakSource();

assert.ok(sampletrack.includes('async function loadContrakAccess()'));
assert.ok(sampletrack.includes("select('user_id,contrak_role,contrak_scope,view_ids')"));
assert.ok(sampletrack.includes("from('contrak_books')"));
assert.ok(sampletrack.includes("from('contrak_access')"));
assert.ok(!/const leftover = Object\.keys\(local/.test(src), 'must not merge local-only extras up to the database');
assert.ok(src.includes("offline, showing last saved access"));

const saveStart = src.indexOf('async function saveContrakAccess');
const saveEnd = src.indexOf('async function pushContrakAccess');
assert.ok(saveStart > 0 && saveEnd > saveStart, 'saveContrakAccess not found');
const saveFn = src.slice(saveStart, saveEnd);
assert.ok(saveFn.includes('if (!pushed)'), 'failed save returns before writing the cache');
assert.ok(saveFn.indexOf('writeContrakAccessMap') > saveFn.indexOf('const pushed'), 'cache write is after the cloud save');
assert.ok(saveFn.includes("showToast('Could not save ConTrak access', 'error')"));

function makeStorage() {
  const store = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
    _store: store,
  };
}

function makeQuery(rows, fail) {
  const q = {
    select() { return q; },
    order() { return q; },
    range(from, to) {
      if (fail) return Promise.resolve({ data: null, error: { message: 'network' } });
      return Promise.resolve({ data: (rows || []).slice(from, to + 1), error: null });
    },
    delete() { return q; },
    in() { return Promise.resolve({ data: [], error: null }); },
    upsert() { return Promise.resolve({ data: [], error: fail ? { message: 'upsert failed' } : null }); },
  };
  return q;
}

function loadModule(opts) {
  const localStorage = opts.localStorage || makeStorage();
  const note = { textContent: '', hidden: false };
  const offlineNote = { id: 'contrakOfflineNote', textContent: '', hidden: true };
  const accessList = {
    _ctChecks: {},
    querySelector() { return { hidden: false, innerHTML: '', querySelectorAll() { return []; } }; },
    querySelectorAll(sel) {
      if (sel === 'select[data-ct-user]') {
        return (opts.selects || []).map(s => ({
          getAttribute(name) { return s[name] || ''; },
          value: s.value,
        }));
      }
      return [];
    },
  };
  const document = {
    querySelector() { return null; },
    getElementById(id) {
      if (id === 'contrakAccessNote') return note;
      if (id === 'contrakOfflineNote') return offlineNote;
      if (id === 'home-app-contrak') return null;
      if (id === 'contrakAccessList') return accessList;
      if (id === 'contrakAccessSection') return { style: {} };
      return null;
    },
    createElement() { return offlineNote; },
  };
  const toasts = [];
  const ctx = {
    window: {},
    localStorage,
    document,
    navigator: { onLine: opts.onLine !== false },
    db: opts.db,
    currentUser: opts.currentUser || null,
    console,
    showToast(msg, kind) { toasts.push({ msg, kind }); },
    applyRoleUI() {},
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(src + '\nthis.loadContrakAccess = loadContrakAccess;\n' +
    'this.contrakGrantFor = contrakGrantFor;\n' +
    'this.userCanOpenConTrak = userCanOpenConTrak;\n' +
    'this.contrakManagedCodes = contrakManagedCodes;\n' +
    'this.saveContrakAccess = saveContrakAccess;\n' +
    'this.readContrakAccessMap = readContrakAccessMap;\n' +
    'this.CONTRAK_ACCESS_KEY = CONTRAK_ACCESS_KEY;\n' +
    'this.CONTRAK_OFFLINE_NOTE = CONTRAK_OFFLINE_NOTE;\n', ctx);
  ctx._note = note;
  ctx._offlineNote = offlineNote;
  ctx._toasts = toasts;
  ctx._storage = localStorage;
  return ctx;
}

function makeDb({ accessRows, bookRows, failAccess, failBooks, failUpsert }) {
  return {
    from(table) {
      const fail = table === 'contrak_books' ? failBooks : (failAccess || failUpsert);
      const rows = table === 'contrak_books' ? bookRows : accessRows;
      const q = makeQuery(rows || [], !!(table === 'contrak_books' ? failBooks : failAccess));
      q.upsert = function () {
        if (failUpsert) return Promise.resolve({ data: null, error: { message: 'upsert failed' } });
        return Promise.resolve({ data: [], error: null });
      };
      return q;
    },
  };
}

(async function run() {
  const stale = {
    alice: { role: 'user', scope: 'all', viewIds: [] },
    bob: { role: 'none', scope: 'own', viewIds: [] },
  };
  const cloudAccess = [
    { user_id: 'bob', contrak_role: 'user', contrak_scope: 'own', view_ids: ['amy'] },
    { user_id: 'amy', contrak_role: 'admin', contrak_scope: 'all', view_ids: [] },
  ];
  const cloudBooks = [
    { user_id: 'amy', state: { contracts: [{ code: 'T201-CLOUD', managerId: 'bob' }] } },
  ];

  // 1. Grant lookups use the Supabase map when online (stale local cache is ignored).
  const onlineStore = makeStorage();
  onlineStore.setItem('labtrak_contrak_access', JSON.stringify(stale));
  onlineStore.setItem('contrak_books_v1', JSON.stringify({
    amy: { state: { contracts: [{ code: 'T201-LOCAL', managerId: 'bob' }] } },
  }));
  const online = loadModule({
    localStorage: onlineStore,
    db: makeDb({ accessRows: cloudAccess, bookRows: cloudBooks }),
  });
  await online.loadContrakAccess();
  const bobGrant = online.contrakGrantFor({ id: 'bob', role: 'lab' });
  assert.ok(bobGrant && bobGrant.role === 'user' && bobGrant.scope === 'own', 'online grant comes from Supabase');
  assert.deepStrictEqual(bobGrant.viewIds, ['amy']);
  assert.strictEqual(online.userCanOpenConTrak({ id: 'alice', role: 'lab' }), false, 'stale local grant is not used when online');
  assert.strictEqual(online.userCanOpenConTrak({ id: 'amy', role: 'lab' }), true);
  assert.ok(online.contrakGrantFor({ id: 'admin1', role: 'admin' }), 'admins keep their default grant');
  assert.strictEqual(online._note.textContent, '', 'no offline note when the fetch works');
  assert.deepStrictEqual(Array.from(online.contrakManagedCodes('bob')), ['T201-CLOUD'], 'managed codes come from contrak_books rows');
  assert.ok(!Array.from(online.contrakManagedCodes('bob')).includes('T201-LOCAL'));

  // 2. Cache is used only when the fetch fails.
  const failStore = makeStorage();
  failStore.setItem('labtrak_contrak_access', JSON.stringify(stale));
  failStore.setItem('contrak_books_v1', JSON.stringify({
    amy: { state: { contracts: [{ code: 'T201-LOCAL', managerId: 'bob' }] } },
  }));
  const failed = loadModule({
    localStorage: failStore,
    db: makeDb({ accessRows: cloudAccess, bookRows: cloudBooks, failAccess: true, failBooks: true }),
  });
  await failed.loadContrakAccess();
  assert.strictEqual(failed.userCanOpenConTrak({ id: 'alice', role: 'lab' }), true, 'cache grant used when fetch fails');
  assert.strictEqual(failed.userCanOpenConTrak({ id: 'bob', role: 'lab' }), false, 'cloud grant is not used when fetch fails');
  assert.ok(failed._note.textContent.includes('offline, showing last saved access'));
  assert.deepStrictEqual(Array.from(failed.contrakManagedCodes('bob')), ['T201-LOCAL'], 'books cache used when fetch fails');

  // 3. Navigator offline uses the cache without hitting a "success" cloud map.
  const offStore = makeStorage();
  offStore.setItem('labtrak_contrak_access', JSON.stringify(stale));
  const offline = loadModule({
    localStorage: offStore,
    onLine: false,
    db: makeDb({ accessRows: cloudAccess, bookRows: cloudBooks }),
  });
  await offline.loadContrakAccess();
  assert.strictEqual(offline.userCanOpenConTrak({ id: 'alice', role: 'lab' }), true);
  assert.ok(offline._note.textContent.includes('offline, showing last saved access'));

  // 4. A failed save does not update the local cache.
  const saveStore = makeStorage();
  saveStore.setItem('labtrak_contrak_access', JSON.stringify(stale));
  const saving = loadModule({
    localStorage: saveStore,
    db: makeDb({ accessRows: cloudAccess, bookRows: cloudBooks, failUpsert: true }),
    selects: [
      { 'data-ct-user': 'bob', 'data-ct-role': 'lab', value: 'all' },
    ],
  });
  await saving.saveContrakAccess();
  assert.deepStrictEqual(JSON.parse(saveStore.getItem('labtrak_contrak_access') || '{}'), stale, 'failed save leaves the cache alone');
  assert.strictEqual(saving._toasts[0] && saving._toasts[0].kind, 'error');
  assert.ok(/Could not save/.test(saving._note.textContent));

  console.log('contrak-access.test.js: supabase grants, cache-on-fail, contrak_books, failed save');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
