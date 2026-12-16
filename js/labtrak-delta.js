/**
 * LabTrak delta pulls: lighter repeat reads of the big lab tables.
 *
 * The first pull of a table in a session is a normal full read. After that a refresh
 * reads only a manifest (id, updated_at) and then the full rows for ids that are new or
 * whose updated_at moved. Unchanged rows keep the copy already in memory, so a heavy
 * field (lab_data, nuclear_data, density_data, photo_data) is never replaced by a slim
 * row. Rows missing from the manifest are gone (deleted, archived, or no longer visible).
 *
 * Also holds the small decisions used by the live refresh: skip realtime/poll work in a
 * hidden tab, and when a background refresh may reuse a cached registry part.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LabtrakDelta = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const BACKGROUND_REASONS = { poll: true, realtime: true, 'realtime-concrete': true, debounce: true };

  function stampOf(v) {
    if (v == null || v === '') return '';
    const t = Date.parse(v);
    return isNaN(t) ? String(v) : String(t);
  }

  function sameStamp(a, b) {
    const sa = stampOf(a);
    return sa !== '' && sa === stampOf(b);
  }

  function toMap(rows) {
    const m = new Map();
    (rows || []).forEach(r => { if (r && r.id != null) m.set(String(r.id), r); });
    return m;
  }

  /* Ids in the manifest that are new, or whose updated_at differs from (or is missing on) the copy we hold. */
  function changedIds(prevById, manifest) {
    const prev = prevById || new Map();
    const out = [];
    (manifest || []).forEach(m => {
      if (!m || m.id == null) return;
      const p = prev.get(String(m.id));
      if (!p || !sameStamp(p.updated_at, m.updated_at)) out.push(m.id);
    });
    return out;
  }

  /* A row that does not carry a heavy key at all (slim select) keeps that key from the
     held copy, but only when both are the same version (same updated_at). A key that is
     present, even as null, is the server's answer and wins. */
  function keepHeavy(fresh, prev, heavyKeys) {
    if (!fresh || !prev || !heavyKeys || !heavyKeys.length) return fresh;
    if (!sameStamp(fresh.updated_at, prev.updated_at)) return fresh;
    let out = fresh;
    heavyKeys.forEach(k => {
      if (Object.prototype.hasOwnProperty.call(fresh, k)) return;
      if (prev[k] === undefined) return;
      if (out === fresh) out = Object.assign({}, fresh);
      out[k] = prev[k];
    });
    return out;
  }

  /* Manifest order. Fresh rows win; unchanged ids reuse the held row; a changed id whose
     full row did not come back is dropped (it was deleted or hidden in between). */
  function mergeManifest(prevById, manifest, freshById, heavyKeys) {
    const prev = prevById || new Map();
    const fresh = freshById || new Map();
    const out = [];
    (manifest || []).forEach(m => {
      if (!m || m.id == null) return;
      const id = String(m.id);
      const f = fresh.get(id);
      const p = prev.get(id);
      if (f) out.push(keepHeavy(f, p, heavyKeys));
      else if (p && sameStamp(p.updated_at, m.updated_at)) out.push(p);
    });
    return out;
  }

  /* Returns the merged rows, or null when a full read is the better call (nothing held,
     or most rows changed). fetchManifest() -> [{id, updated_at}], fetchByIds(ids) -> rows. */
  async function deltaPull(opts) {
    const o = opts || {};
    const prev = o.prevById;
    if (!prev || !prev.size) return null;
    const manifest = await o.fetchManifest();
    const need = changedIds(prev, manifest);
    if (need.length && need.length > Math.max(200, (manifest || []).length / 2)) return null;
    const chunk = o.chunk || 100;
    const fresh = new Map();
    for (let i = 0; i < need.length; i += chunk) {
      const rows = await o.fetchByIds(need.slice(i, i + chunk));
      (rows || []).forEach(r => { if (r && r.id != null) fresh.set(String(r.id), r); });
    }
    return mergeManifest(prev, manifest, fresh, o.heavyKeys || []);
  }

  function isBackgroundReason(reason) {
    return !!BACKGROUND_REASONS[reason || ''];
  }

  /* Poll and realtime work waits while the tab is hidden; the visibility handler runs one
     refresh when the tab comes back. Anything the user asked for still runs. */
  function liveRefreshAllowed(reason, hidden) {
    if (!hidden) return true;
    return !(isBackgroundReason(reason) || reason === 'wake');
  }

  /* A background refresh may reuse a registry part loaded less than maxAgeMs ago. */
  function registryCacheUsable(background, cache, now, maxAgeMs) {
    if (!background || !cache || !Array.isArray(cache.rows) || !cache.at) return false;
    return (now - cache.at) < maxAgeMs;
  }

  return {
    stampOf: stampOf,
    sameStamp: sameStamp,
    toMap: toMap,
    changedIds: changedIds,
    keepHeavy: keepHeavy,
    mergeManifest: mergeManifest,
    deltaPull: deltaPull,
    isBackgroundReason: isBackgroundReason,
    liveRefreshAllowed: liveRefreshAllowed,
    registryCacheUsable: registryCacheUsable
  };
});
