/*
 * Remember which GeoTrak reference layers are checked in this browser.
 *
 * The saved set is layer keys (file base names). A missing value means the
 * user has not chosen yet. An empty list means they turned every layer off.
 * Drive reload loads only the saved keys. Layers left off are not downloaded.
 *
 * Statewide refs stay on Google Drive. Auto-restore only pulls files small
 * enough for a browser map (wells, bridges, lookups). Multi-hundred-MB
 * GeoJSON is not downloaded on open and is not drawn if someone turns it on.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.GeoLayers = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var STORAGE_KEY = 'geotrak_checked_layers';
  var AUTO_LOAD_MAX_BYTES = 12 * 1024 * 1024;
  var BROWSER_DRAW_MAX_BYTES = 48 * 1024 * 1024;
  var DOWNLOAD_CONCURRENCY = 3;

  function layerKey(name) {
    return String(name || '')
      .replace(/[_-]?\d+\.(geo)?json$/i, '')
      .replace(/\.(geo)?json$/i, '')
      .trim();
  }

  function fileBytes(file) {
    var n = file && file.size;
    n = Number(n);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function catalogEntry(file) {
    return { id: file.id, name: file.name, size: file.size };
  }

  function sortBySize(files) {
    return (files || []).slice().sort(function (a, b) {
      return fileBytes(a) - fileBytes(b);
    });
  }

  function parseStored(raw) {
    if (raw == null || raw === '') return null;
    var arr;
    try { arr = JSON.parse(raw); } catch (e) { return null; }
    if (!Array.isArray(arr)) return null;
    var seen = {};
    var out = [];
    arr.forEach(function (item) {
      var key = layerKey(item);
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(key);
    });
    out.sort();
    return out;
  }

  function serialize(keys) {
    return JSON.stringify(parseStored(JSON.stringify(keys || [])) || []);
  }

  function read(storage) {
    try { return parseStored(storage.getItem(STORAGE_KEY)); }
    catch (e) { return null; }
  }

  function write(storage, keys) {
    storage.setItem(STORAGE_KEY, serialize(keys));
  }

  function hasKey(stored, name) {
    if (!stored) return false;
    var key = layerKey(name);
    return stored.indexOf(key) !== -1 || stored.indexOf(String(name || '')) !== -1;
  }

  function filesToLoad(catalog, stored, opts) {
    if (!stored || !stored.length) return [];
    opts = opts || {};
    var max = opts.maxBytes;
    var requireSize = !!opts.requireSize;
    var out = [];
    (catalog || []).forEach(function (file) {
      if (!file || !file.id || !file.name) return;
      if (!hasKey(stored, file.name)) return;
      var n = fileBytes(file);
      if (max != null && n > max) return;
      if (requireSize && !n) return;
      out.push(catalogEntry(file));
    });
    if (opts.sort) return sortBySize(out);
    return out;
  }

  function shouldAutoLoad(file) {
    var n = fileBytes(file);
    return n > 0 && n <= AUTO_LOAD_MAX_BYTES;
  }

  function canDrawInBrowser(file) {
    var n = fileBytes(file);
    if (!n) return true;
    return n <= BROWSER_DRAW_MAX_BYTES;
  }

  function restorePlan(catalog, stored) {
    if (!stored || !stored.length) {
      return { now: [], later: [], tooLarge: [] };
    }
    var now = [];
    var later = [];
    var tooLarge = [];
    (catalog || []).forEach(function (file) {
      if (!file || !file.id || !file.name) return;
      if (!hasKey(stored, file.name)) return;
      var n = fileBytes(file);
      var row = catalogEntry(file);
      if (n > 0 && n <= AUTO_LOAD_MAX_BYTES) now.push(row);
      else if (n > BROWSER_DRAW_MAX_BYTES) tooLarge.push(row);
      else later.push(row);
    });
    return {
      now: sortBySize(now),
      later: sortBySize(later),
      tooLarge: sortBySize(tooLarge)
    };
  }

  function runPool(items, limit, worker) {
    var list = items || [];
    var n = Math.max(1, Number(limit) || 1);
    if (!list.length) return Promise.resolve([]);
    var i = 0;
    var active = 0;
    var results = new Array(list.length);
    return new Promise(function (resolve, reject) {
      function next() {
        if (i >= list.length && active === 0) {
          resolve(results);
          return;
        }
        while (active < n && i < list.length) {
          (function (idx) {
            active += 1;
            Promise.resolve(worker(list[idx], idx)).then(function (value) {
              results[idx] = value;
              active -= 1;
              next();
            }, reject);
          }(i++));
        }
      }
      next();
    });
  }

  function applyToLayers(layers, stored) {
    if (stored == null) return { applied: false };
    (layers || []).forEach(function (layer) {
      if (!layer) return;
      layer.on = hasKey(stored, layer.base || layer.name);
    });
    return { applied: true };
  }

  function keysForOnLayers(layers, extraNames) {
    var seen = {};
    var out = [];
    function add(name) {
      var key = layerKey(name);
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(key);
    }
    (layers || []).forEach(function (layer) {
      if (!layer || layer.on === false) return;
      add(layer.base || layer.name);
    });
    (extraNames || []).forEach(add);
    out.sort();
    return out;
  }

  function nextSet(stored, layersOn, toggledName, on) {
    var seen = {};
    var base = stored == null ? (layersOn || []) : stored;
    base.forEach(function (name) {
      var key = layerKey(name);
      if (key) seen[key] = true;
    });
    var key = layerKey(toggledName);
    if (key) {
      if (on) seen[key] = true;
      else delete seen[key];
    }
    return Object.keys(seen).sort();
  }

  function catalogChecked(stored, name, loaded) {
    if (stored) return hasKey(stored, name);
    return !!loaded;
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    AUTO_LOAD_MAX_BYTES: AUTO_LOAD_MAX_BYTES,
    BROWSER_DRAW_MAX_BYTES: BROWSER_DRAW_MAX_BYTES,
    DOWNLOAD_CONCURRENCY: DOWNLOAD_CONCURRENCY,
    layerKey: layerKey,
    fileBytes: fileBytes,
    parseStored: parseStored,
    serialize: serialize,
    read: read,
    write: write,
    hasKey: hasKey,
    filesToLoad: filesToLoad,
    shouldAutoLoad: shouldAutoLoad,
    canDrawInBrowser: canDrawInBrowser,
    restorePlan: restorePlan,
    runPool: runPool,
    applyToLayers: applyToLayers,
    keysForOnLayers: keysForOnLayers,
    nextSet: nextSet,
    catalogChecked: catalogChecked
  };
});
