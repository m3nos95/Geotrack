/*
 * GeoTrak map points — Supabase is the only copy.
 *
 * Browser storage is a cache. Leftover local / Drive db.json rows upload by
 * existing ids (no duplicates). Deleted cloud ids are not resurrected.
 * ~4GB reference layers stay on Google Drive and are never stored here.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.GeoPoints = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var GEOTRAK_PAGE = 1000;
  var GEOTRAK_PAGE_MIN = 20;
  var GEOTRAK_UPSERT_CHUNK = 80;

  function geotrakRangeNotAllowed(err) {
    var msg = String((err && (err.message || err.details || err.code || err)) || '');
    return /PGRST103|416|not satisfiable|max.rows|requested range|range header/i.test(msg);
  }

  function geotrakTableMissing(err) {
    var msg = String((err && (err.message || err.details || err.code || err)) || '');
    return /geotrak_map_points|42P01|does not exist|schema cache/i.test(msg);
  }

  function geotrakActorColumnMissing(err) {
    var msg = String((err && (err.message || err.details || err.code || err)) || '');
    return /created_by|updated_by/i.test(msg) && /42703|PGRST204|schema cache|column/i.test(msg);
  }

  function geotrakUnreachableMessage(err) {
    var msg = String((err && (err.message || err.details || err)) || err || '').trim();
    if (/failed to fetch|network|offline|load failed|timeout|ERR_INTERNET|Failed to fetch/i.test(msg)) {
      return 'The lab database is unreachable. GeoTrak will not use this device\'s saved list. Check the network, then sign in again.';
    }
    if (msg) return 'The lab database could not be read: ' + msg + ' GeoTrak will not use this device\'s saved list.';
    return 'The lab database is unreachable. GeoTrak will not use this device\'s saved list. Check the network, then sign in again.';
  }

  function geotrakSqlNeededMessage() {
    return 'GeoTrak map-point tables are missing. In LabTrak Settings, choose Copy GeoTrak SQL and run it once.';
  }

  /* Page until a request comes back empty. A short page is not the last page:
     PostgREST silently truncates to db-max-rows (often 30). Asking for 1000 and
     getting 30 used to stop the loop, so a phone would miss map points. */
  async function fetchAllGeotrakRows(makeQuery, pageSize, orderCol) {
    var size = pageSize || GEOTRAK_PAGE;
    var col = orderCol || 'id';
    var rows = [];
    var seen = {};
    var from = 0;
    while (from < 500000) {
      var res;
      try {
        res = await makeQuery().order(col, { ascending: true }).range(from, from + size - 1);
      } catch (err) {
        if (geotrakRangeNotAllowed(err) && size > GEOTRAK_PAGE_MIN) {
          size = Math.max(GEOTRAK_PAGE_MIN, Math.floor(size / 2));
          continue;
        }
        throw err;
      }
      if (res.error) {
        if (geotrakRangeNotAllowed(res.error) && size > GEOTRAK_PAGE_MIN) {
          size = Math.max(GEOTRAK_PAGE_MIN, Math.floor(size / 2));
          continue;
        }
        throw res.error;
      }
      var batch = res.data || [];
      if (!batch.length) break;
      var key = (batch[0] && batch[0].id != null) ? 'id' : col;
      if (batch[0] && batch[0][key] != null) {
        var added = 0;
        batch.forEach(function (row) {
          if (!row || row[key] == null || seen[row[key]]) return;
          seen[row[key]] = true;
          rows.push(row);
          added++;
        });
        if (!added) break;
      } else {
        rows.push.apply(rows, batch);
      }
      from += batch.length;
    }
    return rows;
  }

  function ts(v) {
    if (!v) return 0;
    var n = new Date(v).getTime();
    return Number.isFinite(n) ? n : 0;
  }

  function pointId(kind, rec) {
    rec = rec || {};
    if (kind === 'job') {
      return 'job:' + String(rec.job || rec.name || rec.id || '');
    }
    if (kind === 'core') {
      var name = String(rec.name || rec.id || '');
      var lat = rec.lat == null ? '' : rec.lat;
      var lon = rec.lon == null ? '' : rec.lon;
      return 'core:' + name + '|' + lat + '|' + lon;
    }
    return 'boring:' + String(rec.job || '') + '|' + String(rec.b == null ? '' : rec.b);
  }

  function clonePayload(rec) {
    if (!rec || typeof rec !== 'object') return {};
    try { return JSON.parse(JSON.stringify(rec)); }
    catch (e) { return Object.assign({}, rec); }
  }

  function rowsFromDb(db, actor, nowIso) {
    var rows = [];
    var who = String(actor || '');
    var when = nowIso || '';
    db = db || {};
    (db.borings || []).forEach(function (r) {
      if (!r) return;
      var payload = clonePayload(r);
      rows.push({
        id: pointId('boring', r),
        kind: 'boring',
        job: String(r.job || ''),
        boring_no: String(r.b == null ? '' : r.b),
        lat: r.lat == null ? null : r.lat,
        lon: r.lon == null ? null : r.lon,
        payload: payload,
        created_by: String(payload.created_by || who),
        updated_by: who,
        updated_at: payload.updated_at || when,
        deleted_at: null
      });
    });
    (db.cores || []).forEach(function (r) {
      if (!r) return;
      var payload = clonePayload(r);
      rows.push({
        id: pointId('core', r),
        kind: 'core',
        job: String(r.job || r.name || ''),
        boring_no: String(r.name || r.id || ''),
        lat: r.lat == null ? null : r.lat,
        lon: r.lon == null ? null : r.lon,
        payload: payload,
        created_by: String(payload.created_by || who),
        updated_by: who,
        updated_at: payload.updated_at || when,
        deleted_at: null
      });
    });
    var jobs = db.jobs && typeof db.jobs === 'object' ? db.jobs : {};
    Object.keys(jobs).forEach(function (name) {
      if (!name) return;
      var rec = jobs[name] && typeof jobs[name] === 'object' ? jobs[name] : {};
      var payload = clonePayload(rec);
      payload.job = payload.job || name;
      payload.name = payload.name || name;
      rows.push({
        id: pointId('job', { job: name }),
        kind: 'job',
        job: name,
        boring_no: '',
        lat: null,
        lon: null,
        payload: payload,
        created_by: String(payload.created_by || who),
        updated_by: who,
        updated_at: payload.updated_at || when,
        deleted_at: null
      });
    });
    return rows;
  }

  function rowPayload(row) {
    if (!row) return {};
    var payload = row.payload;
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload); } catch (e) { payload = {}; }
    }
    if (!payload || typeof payload !== 'object') payload = {};
    return payload;
  }

  function dbFromRows(rows) {
    var db = { borings: [], cores: [], jobs: {} };
    (rows || []).forEach(function (r) {
      if (!r || r.deleted_at) return;
      var payload = rowPayload(r);
      if (r.kind === 'core') {
        db.cores.push(payload);
        return;
      }
      if (r.kind === 'job') {
        var name = r.job || payload.job || payload.name;
        if (name) db.jobs[name] = payload;
        return;
      }
      if (!payload.job && r.job) payload.job = r.job;
      if (payload.b == null && r.boring_no) payload.b = r.boring_no;
      db.borings.push(payload);
    });
    return db;
  }

  function emptyDb() {
    return { borings: [], cores: [], jobs: {} };
  }

  function isDeleteSet(pendingDeletes, id) {
    if (!pendingDeletes) return false;
    if (typeof pendingDeletes.has === 'function') return pendingDeletes.has(id);
    return !!pendingDeletes[id];
  }

  /* Cloud rows are the working copy. Local-only leftovers are not shown;
     they upload first by existing id. In-flight pending upserts overlay cloud
     when they are newer. Pending deletes stay off the list. */
  function buildGeotrakWorkingDb(cloudRows, pendingById, pendingDeletes) {
    pendingById = pendingById || {};
    var byId = {};
    (cloudRows || []).forEach(function (r) {
      if (!r || !r.id || r.deleted_at) return;
      byId[r.id] = r;
    });
    Object.keys(pendingById).forEach(function (id) {
      var p = pendingById[id];
      if (!p) return;
      if (p.deleted_at) {
        delete byId[id];
        return;
      }
      var cloud = byId[id];
      if (!cloud || ts(p.updated_at) >= ts(cloud.updated_at)) byId[id] = p;
    });
    Object.keys(byId).forEach(function (id) {
      if (isDeleteSet(pendingDeletes, id)) delete byId[id];
    });
    return dbFromRows(Object.keys(byId).map(function (k) { return byId[k]; }));
  }

  function leftoverRowsToUpload(localRows, cloudRows) {
    var cloudById = {};
    (cloudRows || []).forEach(function (r) {
      if (r && r.id) cloudById[r.id] = r;
    });
    var out = [];
    (localRows || []).forEach(function (local) {
      if (!local || !local.id) return;
      if (cloudById[local.id]) return;
      out.push(local);
    });
    return out;
  }

  function mergeRowLists(lists) {
    var byId = {};
    (lists || []).forEach(function (rows) {
      (rows || []).forEach(function (r) {
        if (!r || !r.id) return;
        var cur = byId[r.id];
        if (!cur || ts(r.updated_at) >= ts(cur.updated_at)) byId[r.id] = r;
      });
    });
    return Object.keys(byId).map(function (k) { return byId[k]; });
  }

  function stripActorFields(rows) {
    return (rows || []).map(function (row) {
      var copy = Object.assign({}, row);
      delete copy.created_by;
      delete copy.updated_by;
      return copy;
    });
  }

  function cloudIdSet(rows) {
    var ids = {};
    (rows || []).forEach(function (r) {
      if (r && r.id) ids[r.id] = true;
    });
    return ids;
  }

  function idsToSoftDelete(cloudIds, currentRows) {
    var keep = {};
    (currentRows || []).forEach(function (r) {
      if (r && r.id) keep[r.id] = true;
    });
    var out = [];
    Object.keys(cloudIds || {}).forEach(function (id) {
      if (!keep[id]) out.push(id);
    });
    return out;
  }

  return {
    GEOTRAK_PAGE: GEOTRAK_PAGE,
    GEOTRAK_PAGE_MIN: GEOTRAK_PAGE_MIN,
    GEOTRAK_UPSERT_CHUNK: GEOTRAK_UPSERT_CHUNK,
    geotrakRangeNotAllowed: geotrakRangeNotAllowed,
    geotrakTableMissing: geotrakTableMissing,
    geotrakActorColumnMissing: geotrakActorColumnMissing,
    geotrakUnreachableMessage: geotrakUnreachableMessage,
    geotrakSqlNeededMessage: geotrakSqlNeededMessage,
    fetchAllGeotrakRows: fetchAllGeotrakRows,
    pointId: pointId,
    rowsFromDb: rowsFromDb,
    dbFromRows: dbFromRows,
    emptyDb: emptyDb,
    buildGeotrakWorkingDb: buildGeotrakWorkingDb,
    leftoverRowsToUpload: leftoverRowsToUpload,
    mergeRowLists: mergeRowLists,
    stripActorFields: stripActorFields,
    cloudIdSet: cloudIdSet,
    idsToSoftDelete: idsToSoftDelete,
    ts: ts
  };
});
