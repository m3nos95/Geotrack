// ══════════════════════════════════════════════════════════════
// HOME HUB TILES — title-only, drag to reorder, persist per user
// ══════════════════════════════════════════════════════════════
// Tiles themselves are the drag target (no handle icon; move past the pixel threshold).
// Order is stored in localStorage. When a signed-in user id exists,
// it is also written to labtrak_shared (same pattern as fc_prefs).
// Drag hit-tests only the home grid (not the whole LabTrak page), coalesces
// pointermove onto one animation frame, and rearranges only when the hovered
// tile changes. Persist runs once on drop.

var HOME_TILE_ORDER_SHARED = 'home_tile_order';
var HOME_TILE_ORDER_BROWSER_KEY = 'labtrak_home_tile_order_browser';
var HOME_TILE_DRAG_PX = 8;
var _homeTileOrderByUser = {};
var _homeHubDragBound = false;
var _homeHubSuppressClick = false;
// Phones and touch-first devices scroll with a swipe; only desktop may rearrange tiles.
// Primary coarse pointer keeps touch-screen laptops movable with their mouse.
var HOME_TILE_LOCK_QUERY = '(pointer: coarse), (max-width: 768px)';

function homeHubTilesLocked() {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return !!window.matchMedia(HOME_TILE_LOCK_QUERY).matches;
    }
  } catch (e) {}
  return false;
}

function homeHubUserId() {
  try {
    if (typeof currentUser !== 'undefined' && currentUser && currentUser.id) return String(currentUser.id);
  } catch (e) {}
  return '';
}

function homeTileOrderKey() {
  var uid = homeHubUserId();
  return uid ? ('labtrak_home_tile_order_' + uid) : HOME_TILE_ORDER_BROWSER_KEY;
}

function normalizeHomeTileOrder(raw) {
  if (!raw) return null;
  var list = raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) list = raw.ids || raw.order;
  if (!Array.isArray(list)) return null;
  var out = [];
  var seen = {};
  list.forEach(function (id) {
    var s = String(id || '');
    if (!s || seen[s]) return;
    seen[s] = true;
    out.push(s);
  });
  return out.length ? out : null;
}

function mergeHomeTileOrder(saved, currentIds) {
  var current = Array.isArray(currentIds) ? currentIds.slice() : [];
  var have = {};
  current.forEach(function (id) { have[id] = true; });
  var used = {};
  var out = [];
  (Array.isArray(saved) ? saved : []).forEach(function (id) {
    if (have[id] && !used[id]) { out.push(id); used[id] = true; }
  });
  current.forEach(function (id) {
    if (!used[id]) out.push(id);
  });
  return out;
}

function homeHubGrid() {
  try {
    return document.querySelector('#home-view .home-app-grid');
  } catch (e) { return null; }
}

function homeHubTileIds(grid) {
  var el = grid || homeHubGrid();
  if (!el) return [];
  var kids = el.children ? Array.from(el.children) : [];
  return kids.map(function (n) { return n && n.id; }).filter(Boolean);
}

function homeHubOrderChanged(before, after) {
  if (!before || !after || before.length !== after.length) return true;
  for (var i = 0; i < before.length; i++) {
    if (before[i] !== after[i]) return true;
  }
  return false;
}

function applyHomeTileOrderTo(grid, order) {
  if (!grid) return [];
  var byId = {};
  var current = [];
  var kids = grid.children ? Array.from(grid.children) : [];
  kids.forEach(function (el) {
    if (el && el.id) { byId[el.id] = el; current.push(el.id); }
  });
  var next = mergeHomeTileOrder(order, current);
  next.forEach(function (id) {
    if (byId[id]) grid.appendChild(byId[id]);
  });
  return next;
}

function loadHomeTileOrder() {
  try {
    return normalizeHomeTileOrder(JSON.parse(localStorage.getItem(homeTileOrderKey()) || 'null'));
  } catch (e) { return null; }
}

function saveHomeTileOrder(ids) {
  var list = normalizeHomeTileOrder(ids);
  if (!list) return;
  try { localStorage.setItem(homeTileOrderKey(), JSON.stringify(list)); } catch (e) {}
  var uid = homeHubUserId();
  if (uid) {
    _homeTileOrderByUser[uid] = list;
    if (typeof sharedOfficeSave === 'function') {
      sharedOfficeSave(HOME_TILE_ORDER_SHARED, { byUser: _homeTileOrderByUser });
    }
  }
}

function restoreHomeTileOrder() {
  var grid = homeHubGrid();
  if (!grid) return;
  applyHomeTileOrderTo(grid, loadHomeTileOrder());
}

function homeHubAdoptShared(payload) {
  var uid = homeHubUserId();
  if (payload && payload.byUser && typeof payload.byUser === 'object') {
    _homeTileOrderByUser = payload.byUser;
    if (uid && payload.byUser[uid]) {
      var ids = normalizeHomeTileOrder(payload.byUser[uid]);
      if (ids) {
        try { localStorage.setItem(homeTileOrderKey(), JSON.stringify(ids)); } catch (e) {}
      }
    }
  } else if (uid) {
    try {
      var local = normalizeHomeTileOrder(JSON.parse(localStorage.getItem(homeTileOrderKey()) || 'null'));
      if (local) {
        _homeTileOrderByUser[uid] = local;
        if (typeof sharedOfficeWrite === 'function') {
          sharedOfficeWrite(HOME_TILE_ORDER_SHARED, { byUser: _homeTileOrderByUser });
        }
      }
    } catch (e) {}
  }
  restoreHomeTileOrder();
}

function homeHubMoveTile(grid, fromEl, toEl) {
  if (!grid || !fromEl || !toEl || fromEl === toEl) return false;
  if (fromEl.parentNode !== grid || toEl.parentNode !== grid) return false;
  var from = -1;
  var to = -1;
  var kids = grid.children;
  for (var i = 0; i < kids.length; i++) {
    if (kids[i] === fromEl) from = i;
    else if (kids[i] === toEl) to = i;
    if (from >= 0 && to >= 0) break;
  }
  if (from < 0 || to < 0) return false;
  if (from < to) grid.insertBefore(fromEl, toEl.nextSibling);
  else grid.insertBefore(fromEl, toEl);
  return true;
}

function homeHubTileAtPoint(grid, x, y, skipEl) {
  if (!grid) return null;
  var kids = grid.children;
  for (var i = 0; i < kids.length; i++) {
    var el = kids[i];
    if (!el || el === skipEl || el.hidden) continue;
    if (typeof el.getBoundingClientRect !== 'function') continue;
    var r = el.getBoundingClientRect();
    if (!r || !(r.width > 0) || !(r.height > 0)) continue;
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return el;
  }
  return null;
}

function homeHubDragOver(grid, dragEl, overEl, lastOverEl) {
  if (!overEl || !dragEl || overEl === dragEl) return lastOverEl || null;
  if (overEl.parentNode !== grid || overEl.hidden) return lastOverEl || null;
  if (overEl === lastOverEl) return lastOverEl;
  homeHubMoveTile(grid, dragEl, overEl);
  return overEl;
}

var _homeHubSyncDragMode = null;

function initHomeHubTiles() {
  var grid = homeHubGrid();
  if (!grid) return;
  restoreHomeTileOrder();
  if (_homeHubDragBound) {
    if (_homeHubSyncDragMode) _homeHubSyncDragMode();
    return;
  }
  _homeHubDragBound = true;

  var dragEl = null;
  var overEl = null;
  var dragging = false;
  var moved = false;
  var startX = 0;
  var startY = 0;
  var startIds = null;
  var raf = 0;
  var pendingX = 0;
  var pendingY = 0;

  function tileFromEvent(e) {
    var t = e.target && e.target.closest ? e.target.closest('#home-view .home-app') : null;
    if (!t || t.parentNode !== grid) return null;
    return t;
  }

  function clearOver() {
    if (overEl) { overEl.classList.remove('is-drag-over'); overEl = null; }
  }

  function setOver(el) {
    if (overEl === el) return;
    clearOver();
    overEl = el;
    if (overEl) overEl.classList.add('is-drag-over');
  }

  function cancelPending() {
    if (raf && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(raf); } catch (e) {}
    }
    raf = 0;
  }

  function flushDrag() {
    raf = 0;
    if (!dragEl || !dragging) return;
    if (homeHubTilesLocked()) { cancelDrag(); return; }
    var over = homeHubTileAtPoint(grid, pendingX, pendingY, dragEl);
    var next = homeHubDragOver(grid, dragEl, over, overEl);
    if (next) setOver(next);
  }

  function endDrag() {
    if (!dragEl) return;
    cancelPending();
    if (dragging) {
      dragEl.classList.remove('is-dragging');
      grid.classList.remove('is-reordering');
      var ids = homeHubTileIds(grid);
      if (homeHubOrderChanged(startIds, ids)) saveHomeTileOrder(ids);
    }
    if (moved) _homeHubSuppressClick = true;
    clearOver();
    try { if (dragEl.releasePointerCapture) dragEl.releasePointerCapture(dragEl._homePtr); } catch (e) {}
    dragEl = null;
    dragging = false;
    window._homeHubDragging = false;
    if (window._sampleLiveDeferred) {
      window._sampleLiveDeferred = false;
      if (typeof scheduleLabtrakSampleLive === 'function') scheduleLabtrakSampleLive('drag-end');
    }
    moved = false;
    startIds = null;
  }

  // Drop an unfinished drag when the screen changes to a locked size; keep the saved order.
  function cancelDrag() {
    if (!dragEl) return;
    cancelPending();
    var wasDragging = dragging;
    if (dragging && startIds) applyHomeTileOrderTo(grid, startIds);
    dragEl.classList.remove('is-dragging');
    grid.classList.remove('is-reordering');
    clearOver();
    try { if (dragEl.releasePointerCapture) dragEl.releasePointerCapture(dragEl._homePtr); } catch (e) {}
    dragEl = null;
    dragging = false;
    moved = false;
    startIds = null;
    _homeHubSuppressClick = false;
    window._homeHubDragging = false;
    if (wasDragging && window._sampleLiveDeferred) {
      window._sampleLiveDeferred = false;
      if (typeof scheduleLabtrakSampleLive === 'function') scheduleLabtrakSampleLive('drag-end');
    }
  }

  grid.addEventListener('pointerdown', function (e) {
    if (homeHubTilesLocked() || e.pointerType === 'touch') {
      if (!dragEl) _homeHubSuppressClick = false;
      else if (homeHubTilesLocked()) cancelDrag();
      return;
    }
    if (e.button != null && e.button !== 0) return;
    var tile = tileFromEvent(e);
    if (!tile) return;
    dragEl = tile;
    dragging = false;
    moved = false;
    startX = e.clientX;
    startY = e.clientY;
    startIds = null;
    dragEl._homePtr = e.pointerId;
  });

  function onPointerMove(e) {
    if (!dragEl) return;
    if (homeHubTilesLocked()) { cancelDrag(); return; }
    if (e.pointerType === 'touch') return;
    var dx = e.clientX - startX;
    var dy = e.clientY - startY;
    if (!dragging && (Math.abs(dx) > HOME_TILE_DRAG_PX || Math.abs(dy) > HOME_TILE_DRAG_PX)) {
      dragging = true;
      window._homeHubDragging = true;
      moved = true;
      _homeHubSuppressClick = true;
      startIds = homeHubTileIds(grid);
      dragEl.classList.add('is-dragging');
      grid.classList.add('is-reordering');
      try { dragEl.setPointerCapture(e.pointerId); } catch (err) {}
    }
    if (!dragging) return;
    if (e.cancelable) e.preventDefault();
    pendingX = e.clientX;
    pendingY = e.clientY;
    if (typeof requestAnimationFrame === 'function') {
      if (!raf) raf = requestAnimationFrame(flushDrag);
    } else {
      flushDrag();
    }
  }

  var moveBound = false;
  function syncDragMode() {
    var locked = homeHubTilesLocked();
    if (locked) cancelDrag();
    grid.classList.toggle('is-tile-locked', locked);
    Array.from(grid.children).forEach(function (el) {
      if (!el || !el.classList || !el.classList.contains('home-app')) return;
      if (locked) el.setAttribute('draggable', 'false');
      else el.removeAttribute('draggable');
    });
    if (locked && moveBound) {
      grid.removeEventListener('pointermove', onPointerMove);
      moveBound = false;
    } else if (!locked && !moveBound) {
      grid.addEventListener('pointermove', onPointerMove, { passive: false });
      moveBound = true;
    }
  }
  _homeHubSyncDragMode = syncDragMode;
  syncDragMode();
  try {
    if (typeof window.matchMedia === 'function') {
      var lockMq = window.matchMedia(HOME_TILE_LOCK_QUERY);
      if (lockMq.addEventListener) lockMq.addEventListener('change', syncDragMode);
      else if (lockMq.addListener) lockMq.addListener(syncDragMode);
    }
  } catch (e) {}
  window.addEventListener('resize', syncDragMode);
  window.addEventListener('orientationchange', syncDragMode);

  grid.addEventListener('pointerup', endDrag);
  grid.addEventListener('pointercancel', endDrag);

  grid.addEventListener('click', function (e) {
    if (!_homeHubSuppressClick) return;
    e.preventDefault();
    e.stopPropagation();
    _homeHubSuppressClick = false;
  }, true);

  grid.addEventListener('dragstart', function (e) {
    e.preventDefault();
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initHomeHubTiles);
  else initHomeHubTiles();
}
