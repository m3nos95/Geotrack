'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Drive = require('../geotrak/drive-folder.js');
const Overlay = require('./borelog-drive.js');
const root = path.join(__dirname, '..');
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');
const geotrak = fs.readFileSync(path.join(root, 'geotrak/index.html'), 'utf8');
const deploy = fs.readFileSync(path.join(root, '.github/workflows/deploy-pages.yml'), 'utf8');

const tests = [];
function check(name, fn) { tests.push({ name, fn }); }

check('a BoreLog boring with GPS becomes a GeoTrak map row', () => {
  const row = Overlay.boringToMapRow(
    {
      id: 'b1',
      boring_no: 'B-12',
      map_lat: 39.1581,
      map_lng: -75.5241,
      easting: 625703.7,
      northing: 421790,
      state_contract: 'T2022',
      updated_at: '2026-12-09T12:00:00Z'
    },
    { name: 'Dover Bypass', contract_no: 'T2022' },
    [{ sample_no: 1, depth_from: 0, depth_to: 6, description_override: 'FILL', aashto: 'A-4' }]
  );
  assert.strictEqual(row.job, 'T2022');
  assert.strictEqual(row.b, 'B-12');
  assert.strictEqual(row.lat, 39.1581);
  assert.strictEqual(row.lon, -75.5241);
  assert.strictEqual(row.e, 625703.7);
  assert.strictEqual(row.n, 421790);
  assert.strictEqual(row.eob, 6);
  assert.strictEqual(row.source, 'borelog');
  assert.strictEqual(row.s.length, 1);
  assert.strictEqual(row.s[0].desc, 'FILL');
});

check('a boring without map coordinates is not written', () => {
  assert.strictEqual(Overlay.boringToMapRow({ boring_no: 'B-1', northing: '', easting: '' }, { name: 'Job' }, []), null);
});

check('the overlay merges by job and boring number, and does not carry refs', () => {
  const first = Overlay.upsertBoring(Overlay.emptyDb(), Overlay.boringToMapRow({
    boring_no: 'B-1', map_lat: 39.1, map_lng: -75.5, state_contract: 'T1'
  }, { contract_no: 'T1' }, []), { contract_no: 'T1' });
  const next = Overlay.upsertBoring(first, Overlay.boringToMapRow({
    boring_no: 'B-1', map_lat: 39.2, map_lng: -75.6, state_contract: 'T1'
  }, { contract_no: 'T1' }, []), { contract_no: 'T1' });
  const added = Overlay.upsertBoring(next, Overlay.boringToMapRow({
    boring_no: 'B-2', map_lat: 39.3, map_lng: -75.7, state_contract: 'T1'
  }, { contract_no: 'T1' }, []), { contract_no: 'T1' });
  assert.strictEqual(added.borings.length, 2);
  const b1 = added.borings.find(r => r.b === 'B-1');
  assert.strictEqual(b1.lat, 39.2);
  assert.ok(!JSON.stringify(added).includes('refs/'));
  const leftover = Overlay.mergeOverlayDb(
    { borings: [{ job: 'old', b: 'SB-01', lat: 38, lon: -75 }], cores: [], jobs: {} },
    added
  );
  assert.ok(leftover.borings.some(r => r.b === 'SB-01'));
  assert.ok(leftover.borings.some(r => r.b === 'B-2'));
});

check('opening a Drive folder still does not download the ref pack, and does pick up the BoreLog overlay', () => {
  const root = [
    { id: 'db1', name: 'db.json', mimeType: 'application/json', size: '1200' },
    { id: 'ov', name: 'borelog-map.json', mimeType: 'application/json', size: '80' },
    { id: 'refs', name: 'refs', mimeType: Drive.FOLDER_MIME },
    { id: 'zip', name: 'GEO.zip', mimeType: 'application/zip', size: String(4 * 1024 * 1024 * 1024) }
  ];
  const refs = [
    { id: 'soils', name: 'soils.geojson', mimeType: 'application/geo+json', size: String(2 * 1024 * 1024 * 1024) }
  ];
  const plan = Drive.catalogFor(root, refs);
  assert.deepStrictEqual(plan.downloadIds, ['db1', 'ov']);
  assert.strictEqual(plan.overlayFile.id, 'ov');
  assert.ok(!plan.refFiles.some(f => f.name === 'borelog-map.json'));
  assert.ok(!plan.refFiles.some(f => f.name === 'GEO.zip'));
  assert.ok(plan.refFiles.some(f => f.id === 'soils'));
});

check('GeoTrak still uses Drive read-only; BoreLog uses a write scope for the overlay only', () => {
  assert.strictEqual(Drive.DRIVE_SCOPE, 'https://www.googleapis.com/auth/drive.readonly');
  assert.ok(Drive.DRIVE_WRITE_SCOPE.split(/\s+/).includes('https://www.googleapis.com/auth/drive'));
  assert.strictEqual(Drive.OVERLAY_NAME, 'borelog-map.json');
});

check('BoreLog schedules a Drive overlay write and does not pull GeoTrak paging helpers', () => {
  assert.ok(borelog.includes('scheduleBorelogDrivePush'));
  assert.ok(borelog.includes('connectBorelogDrive'));
  assert.ok(borelog.includes('geo-report-center/borelog-drive.js'));
  assert.ok(borelog.includes('blDriveChip'));
  assert.ok(borelog.includes('Does not import Drive files into this list'));
  assert.ok(borelog.includes('warmBorelogDrive'));
  assert.strictEqual(borelog.includes('fetchAllGeotrakRows'), false);
  assert.strictEqual(borelog.includes('buildGeotrakWorkingDb'), false);
  assert.strictEqual(borelog.includes('restoreCheckedDriveLayers'), false);
});

check('DRIVE tap is not an async click handler and does not await office or GIS first', () => {
  const start = borelog.indexOf('function connectBorelogDrive()');
  const end = borelog.indexOf('async function pushBorelogRowsToGeotrakCloud');
  assert.ok(start > 0 && end > start);
  const fn = borelog.slice(start, end);
  assert.ok(!fn.includes('async function connectBorelogDrive'), 'await before GIS popup spends the click');
  assert.ok(fn.includes('requestBorelogDriveToken('));
  assert.ok(!/await loadBorelogDriveOffice/.test(fn));
  assert.ok(!/await loadBorelogGis/.test(fn));
  assert.ok(!/await borelogDriveGetToken/.test(fn));
  assert.ok(fn.includes('borelogDriveReadyForPopup'));
});

check('background Drive writes never open a Google popup, and Drive errors do not mark the lab UNREACHABLE', () => {
  const start = borelog.indexOf('/* ---------- GEOTRAK DRIVE OVERLAY ----------');
  const end = borelog.indexOf('/* ---------- SUPABASE SYNC ---------- */');
  const fn = borelog.slice(start, end);
  assert.ok(fn.includes('Tap DRIVE to sign in with Google'));
  assert.ok(!fn.includes('borelogDriveGetToken'));
  assert.ok(!fn.includes('setBorelogSourceState'));
  assert.ok(!/lab database is unreachable/i.test(fn));
  assert.ok(!fn.includes("updateBlDriveChip('err', 'UNREACHABLE'"));
  assert.ok(!fn.includes("updateBlSyncChip('err', 'UNREACHABLE'"));
  assert.ok(fn.includes('borelogDriveErrorText'));
});

check('popup-blocked and office fetch failures are not a false Drive UNREACHABLE', () => {
  const start = borelog.indexOf('function borelogDriveErrorText(err)');
  const end = borelog.indexOf('function clearBorelogDriveToken()');
  assert.ok(start > 0 && end > start);
  const ctx = { String };
  vm.createContext(ctx);
  vm.runInContext(borelog.slice(start, end) + '\nthis.borelogDriveErrorText = borelogDriveErrorText;', ctx);
  const popup = ctx.borelogDriveErrorText({ error: 'popup_failed_to_open', error_description: 'The popup has been blocked' });
  assert.ok(/tap DRIVE again/i.test(popup));
  assert.ok(!/unreachable/i.test(popup));
  const officeNet = ctx.borelogDriveErrorText(new Error('Failed to fetch'));
  assert.ok(/office Drive settings/i.test(officeNet));
  assert.ok(!/unreachable/i.test(officeNet));
  const driveNet = ctx.borelogDriveErrorText(new Error('Google Drive HTTP Failed to fetch'));
  assert.ok(/could not be reached/i.test(driveNet));
  assert.ok(!/UNREACHABLE/.test(driveNet));
});

check('a warmed DRIVE tap opens GIS on the click without fetching office settings first', async () => {
  const calls = [];
  let officeFetches = 0;
  const tokenClient = {
    _clientId: '',
    requestAccessToken(opts) {
      calls.push({ prompt: opts && opts.prompt });
      this.callback({ access_token: 'tok', expires_in: 3600 });
    }
  };
  const ctx = {
    window: {},
    google: { accounts: { oauth2: {
      initTokenClient(opts) {
        tokenClient._clientId = opts.client_id;
        return tokenClient;
      }
    } } },
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    GeoDrive: Drive,
    BorelogDrive: Overlay,
    console,
    Date, Number, String, Math, JSON, Promise, setTimeout, clearTimeout, Error,
    toast() {},
    store: { getProject() { return null; }, getSamples() { return []; }, getBoring() { return null; } },
    getBorelogSupabaseClient() {
      officeFetches += 1;
      return {
        from() {
          return {
            select() { return this; },
            eq() { return this; },
            maybeSingle: async () => ({
              data: {
                client_id: 'cid.apps.googleusercontent.com',
                folder_url: 'https://drive.google.com/drive/folders/ABCDEFGHIJ0123456789'
              },
              error: null
            })
          };
        }
      };
    },
    $: function (id) {
      if (!ctx._els[id]) ctx._els[id] = { className: '', textContent: '', title: '' };
      return ctx._els[id];
    },
    _els: {}
  };
  ctx.window = ctx;
  ctx.window.google = ctx.google;
  ctx.window.fetch = async function () {
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: 'ABCDEFGHIJ0123456789', name: 'office', mimeType: Drive.FOLDER_MIME }),
      text: async () => '{}'
    };
  };
  ctx.document = { createElement() { return {}; }, head: { appendChild() {} } };
  const start = borelog.indexOf('const BORELOG_DRIVE_TOKEN_KEY');
  const end = borelog.indexOf('/* ---------- SUPABASE SYNC ---------- */');
  vm.createContext(ctx);
  vm.runInContext(borelog.slice(start, end), ctx);
  await ctx.warmBorelogDrive();
  const fetchesAfterWarm = officeFetches;
  assert.ok(fetchesAfterWarm > 0, 'warm-up reads office settings before the tap');
  ctx.connectBorelogDrive();
  assert.strictEqual(calls.length, 1, 'GIS requestAccessToken must run on the click');
  assert.strictEqual(officeFetches, fetchesAfterWarm, 'ready click must not await geotrak_office');
});

check('GeoTrak reads the BoreLog overlay in the leftover background path', () => {
  assert.ok(geotrak.includes('borelog-drive.js'));
  assert.ok(geotrak.includes('downloadLeftoverDriveOverlay'));
  assert.ok(geotrak.includes('mergeLeftoverDriveDbs'));
  const start = geotrak.indexOf('async function loadDriveProject');
  const end = geotrak.indexOf('async function tryAutoOpenDrive');
  const fn = geotrak.slice(start, end);
  assert.ok(fn.includes('plan.overlayFile?downloadLeftoverDriveOverlay'));
  assert.ok(fn.includes('leftoverPromise.then'));
  assert.ok(fn.indexOf('await pointsPromise') < fn.indexOf('leftoverPromise.then'));
  assert.ok(!/cp geo-report-center\//.test(deploy), 'Pages must not overwrite geotrak/ from geo-report-center');
  assert.ok(geotrak.includes("GEOTRAK_BUILD = '2026.12.09-borelog-drive'"));
});

check('upsertTextFile creates then patches the overlay and never uploads refs', async () => {
  const calls = [];
  const client = Drive.createClient({
    fetch: async (url, init) => {
      calls.push({ url: url, method: (init && init.method) || 'GET', body: init && init.body });
      if (url.indexOf('/upload/drive/v3/files') !== -1 && (!init || init.method === 'POST')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 'ov1', name: 'borelog-map.json', mimeType: 'application/json', size: '12' }),
          text: async () => '{}'
        };
      }
      if (url.indexOf('/upload/drive/v3/files/ov1') !== -1) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 'ov1', name: 'borelog-map.json', mimeType: 'application/json', size: '20' }),
          text: async () => '{}'
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ files: [] }),
        text: async () => ''
      };
    },
    getToken: async () => 'token-1'
  });
  const created = await client.upsertTextFile('folder', Overlay.OVERLAY_NAME, '{"borings":[]}', null);
  assert.strictEqual(created.id, 'ov1');
  const patched = await client.upsertTextFile('folder', Overlay.OVERLAY_NAME, '{"borings":[{"b":"B-1"}]}', 'ov1');
  assert.strictEqual(patched.id, 'ov1');
  assert.ok(calls.some(c => c.method === 'POST' && c.url.indexOf('/upload/drive/v3/files?') !== -1));
  assert.ok(calls.some(c => c.method === 'PATCH' && c.url.indexOf('/files/ov1') !== -1));
  assert.ok(calls.every(c => String(c.body || '').indexOf('soils.geojson') === -1));
  assert.ok(calls.every(c => String(c.url || '').indexOf('refs') === -1 || c.method === 'GET'));
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log('ok  ' + t.name);
    } catch (e) {
      failed += 1;
      console.error('FAIL ' + t.name);
      console.error(e);
    }
  }
  if (failed) {
    console.error(failed + ' failed');
    process.exit(1);
  }
  console.log(tests.length + ' passed');
})();
