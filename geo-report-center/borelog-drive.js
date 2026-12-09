/*
 * BoreLog → GeoTrak map overlay.
 *
 * New BoreLog borings are written to a small borelog-map.json in the office
 * Google Drive folder. GeoTrak treats that file like leftover db.json: it
 * uploads the points into the lab database. ~4GB refs/ stay on Drive and
 * are never written here. The working GeoTrak map is still Supabase.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BorelogDrive = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var OVERLAY_NAME = 'borelog-map.json';

  function isOverlayName(name) {
    return /^borelog-map\.json$/i.test(String(name || ''));
  }

  function numOrNull(v) {
    if (v == null || v === '') return null;
    var n = Number(String(v).replace(/,/g, ''));
    return isFinite(n) ? n : null;
  }

  function overlayKey(row) {
    row = row || {};
    return String(row.job || '') + '|' + String(row.b == null ? '' : row.b);
  }

  function emptyDb() {
    return { borings: [], cores: [], jobs: {} };
  }

  function jobName(project, boring) {
    var contract = String((boring && boring.state_contract) || (project && (project.contract_no || project.contract)) || '').trim();
    var name = String((project && project.name) || '').trim();
    return contract || name || 'BoreLog';
  }

  function sampleRow(s) {
    if (!s) return null;
    var from = numOrNull(s.depth_from);
    var to = numOrNull(s.depth_to);
    var d = [];
    if (from != null) d.push(from);
    if (to != null) d.push(to);
    return {
      num: s.sample_no || s.num || null,
      kind: s.sample_type || s.kind || '',
      d: d,
      desc: s.description_override || s.desc || '',
      aashto: s.aashto || s.aashto_override || '',
      blows: s.blows || null,
      n: s.n_value_override || s.n || null
    };
  }

  function boringToMapRow(boring, project, samples) {
    if (!boring) return null;
    var lat = numOrNull(boring.map_lat != null ? boring.map_lat : boring.lat);
    var lon = numOrNull(boring.map_lng != null ? boring.map_lng : (boring.map_lon != null ? boring.map_lon : boring.lon));
    if (lat == null || lon == null) return null;
    var list = samples || [];
    var eob = numOrNull(boring.hole_depth || boring.eob);
    if (eob == null) {
      list.forEach(function (s) {
        var to = numOrNull(s && s.depth_to);
        var from = numOrNull(s && s.depth_from);
        var deep = to != null && from != null ? Math.max(to, from) : (to != null ? to : from);
        if (deep != null && (eob == null || deep > eob)) eob = deep;
      });
    }
    var job = jobName(project, boring);
    return {
      job: job,
      b: String(boring.boring_no != null ? boring.boring_no : (boring.b != null ? boring.b : '')),
      lat: lat,
      lon: lon,
      e: numOrNull(boring.easting != null ? boring.easting : boring.e),
      n: numOrNull(boring.northing != null ? boring.northing : boring.n),
      eob: eob,
      source: 'borelog',
      boring_id: boring.id || '',
      updated_at: boring.updated_at || '',
      s: list.map(sampleRow).filter(Boolean)
    };
  }

  function parseOverlay(text) {
    if (!text) return emptyDb();
    try {
      var raw = typeof text === 'string' ? JSON.parse(text) : text;
      if (!raw || typeof raw !== 'object') return emptyDb();
      return {
        borings: Array.isArray(raw.borings) ? raw.borings : [],
        cores: Array.isArray(raw.cores) ? raw.cores : [],
        jobs: raw.jobs && typeof raw.jobs === 'object' ? raw.jobs : {}
      };
    } catch (e) {
      return emptyDb();
    }
  }

  function mergeOverlayDb(base, overlay) {
    var left = parseOverlay(base);
    var right = parseOverlay(overlay);
    var byKey = {};
    left.borings.forEach(function (r) {
      if (r) byKey[overlayKey(r)] = r;
    });
    right.borings.forEach(function (r) {
      if (r) byKey[overlayKey(r)] = r;
    });
    var jobs = {};
    Object.keys(left.jobs || {}).forEach(function (k) { jobs[k] = left.jobs[k]; });
    Object.keys(right.jobs || {}).forEach(function (k) { jobs[k] = right.jobs[k]; });
    return {
      borings: Object.keys(byKey).map(function (k) { return byKey[k]; }),
      cores: (left.cores || []).concat(right.cores || []),
      jobs: jobs
    };
  }

  function upsertBoring(overlay, row, project) {
    var db = parseOverlay(overlay);
    if (!row) return db;
    var key = overlayKey(row);
    var found = false;
    db.borings = db.borings.map(function (r) {
      if (overlayKey(r) === key) { found = true; return row; }
      return r;
    });
    if (!found) db.borings.push(row);
    if (row.job) {
      db.jobs[row.job] = Object.assign({}, db.jobs[row.job] || {}, {
        contract: (project && (project.contract_no || project.contract)) || (db.jobs[row.job] && db.jobs[row.job].contract) || '',
        source: 'borelog',
        updated: new Date().toISOString().slice(0, 10)
      });
    }
    return db;
  }

  function removeBoring(overlay, job, boringNo) {
    var db = parseOverlay(overlay);
    var key = overlayKey({ job: job, b: boringNo });
    db.borings = db.borings.filter(function (r) { return overlayKey(r) !== key; });
    return db;
  }

  return {
    OVERLAY_NAME: OVERLAY_NAME,
    isOverlayName: isOverlayName,
    overlayKey: overlayKey,
    emptyDb: emptyDb,
    jobName: jobName,
    boringToMapRow: boringToMapRow,
    parseOverlay: parseOverlay,
    mergeOverlayDb: mergeOverlayDb,
    upsertBoring: upsertBoring,
    removeBoring: removeBoring
  };
});
