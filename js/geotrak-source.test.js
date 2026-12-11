'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const GeoPoints = require(path.join(root, 'geotrak/map-points.js'));
const { readLabtrakSource } = require('./test-support/labtrak-source');
const html = fs.readFileSync(path.join(root, 'geotrak/index.html'), 'utf8');
const sampletrack = readLabtrakSource();
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261207_geotrak_source.sql'), 'utf8');
const deploy = fs.readFileSync(path.join(root, '.github/workflows/deploy-pages.yml'), 'utf8');

assert.ok(html.includes('map-points.js'));
assert.ok(html.includes("GEOTRAK_BUILD = '2026.12.09-borelog-drive'"));
assert.ok(html.includes('geotrak-version" content="0.99.67"'));
assert.ok(html.includes('badge">v0.99.67'));
assert.ok(sampletrack.includes('supabase/migrations/20261207_geotrak_source.sql'));
assert.ok(sampletrack.includes('Copy GeoTrak SQL') || sampletrack.includes('COPY GEOTRAK SQL'));
assert.ok(sampletrack.includes('copyGeoTrakSql'));
assert.ok(sampletrack.includes('labtrak_sb_url'));
assert.ok(sampletrack.includes('labtrak_sb_anon_key'));
assert.ok(sql.includes('created_by'));
assert.ok(sql.includes('updated_by'));
assert.ok(sql.includes('updated_at'));
assert.ok(sql.includes('geotrak_office_grant()'));
assert.ok(sql.includes('public.geotrak_map_points'));
assert.ok(/Google Drive/i.test(sql));
assert.ok(/client_id/i.test(sql) && /folder_url/i.test(sql));
assert.ok(!sql.includes('borelog_projects'), 'do not redo BoreLog SQL');
assert.ok(!sql.includes('CREATE TABLE IF NOT EXISTS public.geotrak_office'), 'office Drive settings already exist');
assert.ok(!/refs\//.test(sql) || /Google Drive/.test(sql));
assert.ok(html.includes('GeoTrak will not use this device'));
assert.ok(html.includes('buildGeotrakWorkingDb') || html.includes('GeoPoints.buildGeotrakWorkingDb'));
assert.ok(html.includes('setGeotrakSourceUnreachable') || html.includes('UNREACHABLE'));
assert.ok(html.includes("textContent = 'UNREACHABLE'") || html.includes("textContent='UNREACHABLE'"));
assert.ok(html.includes('pushLeftoverGeotrakRows') || html.includes('leftoverRowsToUpload'));
assert.ok(html.includes('from += batch.length') || GeoPoints.fetchAllGeotrakRows.toString().includes('from += batch.length'));
assert.ok(!/const fallback = await makeQuery\(\)/.test(html));
assert.ok(!html.includes('Saved on this browser only'));
assert.strictEqual(borelog.includes('fetchAllGeotrakRows'), false, 'do not edit BoreLog');
assert.strictEqual(borelog.includes('buildGeotrakWorkingDb'), false, 'do not edit BoreLog');
assert.ok(!/cp geo-report-center\//.test(deploy), 'Pages must not overwrite geotrak/ from geo-report-center');
assert.ok(deploy.includes('_site/geotrak/index.html'));
assert.ok(fs.existsSync(path.join(root, 'geotrak/map-points.js')));
assert.ok(fs.existsSync(path.join(root, 'geotrak/borelog-drive.js')));
assert.ok(!fs.existsSync(path.join(root, 'geo-report-center/Geo_Report_Center.html')));
assert.ok(!fs.existsSync(path.join(root, 'geo-report-center/layer-checks.js')));
assert.ok(html.includes('downloadLeftoverDriveOverlay'));
assert.ok(borelog.includes('scheduleBorelogDrivePush'));
assert.ok(borelog.includes('borelog-map.json'));
assert.ok(html.includes('reference layers stay on Google Drive') || html.includes('reference set') || /refs\//.test(html));

function silentMaxRows(allRows, maxRows) {
  return function makeQuery() {
    const q = {
      order: function () { return q; },
      range: async function (from, to) {
        const want = Math.max(0, to - from + 1);
        return { data: allRows.slice(from, from + Math.min(want, maxRows)), error: null };
      }
    };
    return q;
  };
}

function rangeErrorThenPage(allRows, maxRows) {
  return function makeQuery() {
    const q = {
      order: function () { return q; },
      range: async function (from, to) {
        const want = Math.max(0, to - from + 1);
        if (want > maxRows) {
          return { data: null, error: { code: 'PGRST103', message: 'Requested range not satisfiable' } };
        }
        return { data: allRows.slice(from, from + want), error: null };
      }
    };
    return q;
  };
}

(async function run() {
  const points = Array.from({ length: 55 }, (_, i) => ({
    id: 'boring:T2022|' + String(i).padStart(3, '0'),
    kind: 'boring',
    payload: { job: 'T2022', b: 'B-' + i, lat: 38.5, lon: -75.5 }
  }));
  const gotSilent = await GeoPoints.fetchAllGeotrakRows(silentMaxRows(points, 30));
  assert.strictEqual(gotSilent.length, 55, 'silent db-max-rows=30 must still return every map point');

  const gotRange = await GeoPoints.fetchAllGeotrakRows(rangeErrorThenPage(points, 30));
  assert.strictEqual(gotRange.length, 55, 'PGRST103 must shrink and still return every map point');

  const cloud = [
    { id: 'boring:keep|B-1', kind: 'boring', updated_at: '2026-12-01T00:00:00Z', payload: { job: 'keep', b: 'B-1', name: 'Cloud point' } }
  ];
  const working = GeoPoints.buildGeotrakWorkingDb(
    cloud,
    { 'boring:keep|B-1': { id: 'boring:keep|B-1', kind: 'boring', updated_at: '2026-11-01T00:00:00Z', payload: { job: 'keep', b: 'B-1', name: 'Stale local' } } },
    new Set()
  );
  assert.strictEqual(working.borings[0].name, 'Cloud point', 'cloud is the working copy when it is newer');

  const leftoverOut = GeoPoints.buildGeotrakWorkingDb(cloud, {}, new Set());
  assert.ok(!leftoverOut.borings.some(r => r.b === 'onlyLocal' || (r.job === 'onlyLocal')), 'local-only leftovers are not the working list');

  const pendingNewer = GeoPoints.buildGeotrakWorkingDb(
    cloud,
    { 'boring:keep|B-1': { id: 'boring:keep|B-1', kind: 'boring', updated_at: '2026-12-07T12:00:00Z', payload: { job: 'keep', b: 'B-1', name: 'Just saved' } } },
    new Set()
  );
  assert.strictEqual(pendingNewer.borings[0].name, 'Just saved', 'in-flight save overlays cloud');

  const deleted = GeoPoints.buildGeotrakWorkingDb(cloud, {}, new Set(['boring:keep|B-1']));
  assert.strictEqual(deleted.borings.length, 0, 'pending deletes stay off the working list');

  const localRows = GeoPoints.rowsFromDb({
    borings: [
      { job: 'keep', b: 'B-1', name: 'Local same id' },
      { job: 'onlyLocal', b: 'B-9', name: 'Desktop only' }
    ],
    cores: [],
    jobs: {}
  }, 'aaron', '2026-12-07T00:00:00Z');
  const cloudWithDeleted = cloud.concat([
    { id: 'boring:gone|B-2', kind: 'boring', deleted_at: '2026-12-02T00:00:00Z', payload: { job: 'gone', b: 'B-2' } }
  ]);
  const localWithGone = localRows.concat([
    { id: 'boring:gone|B-2', kind: 'boring', updated_at: '2026-12-07T00:00:00Z', payload: { job: 'gone', b: 'B-2' } }
  ]);
  const upload = GeoPoints.leftoverRowsToUpload(localWithGone, cloudWithDeleted);
  assert.ok(upload.some(r => r.id === 'boring:onlyLocal|B-9'), 'leftover local id uploads once');
  assert.ok(!upload.some(r => r.id === 'boring:gone|B-2'), 'deleted cloud ids are not resurrected');
  assert.ok(!upload.some(r => r.id === 'boring:keep|B-1'), 'existing cloud ids are not duplicated');

  console.log('geotrak-source.test.js: cloud working list, leftover not shown, paging past 30-row cap');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
