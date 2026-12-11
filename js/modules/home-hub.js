// ══════════════════════════════════════════════════════════════
// HOME HUB TILES — title-only, drag to reorder, persist per user
// ══════════════════════════════════════════════════════════════
// Tiles themselves are the drag target (no handle icon; move past the pixel threshold).
// Order is stored in localStorage. When a signed-in user id exists,
// it is also written to labtrak_shared (same pattern as fc_prefs).

var HOME_TILE_ORDER_SHARED = 'home_tile_order';
var HOME_TILE_ORDER_BROWSER_KEY = 'labtrak_home_tile_order_browser';
var HOME_TILE_DRAG_PX = 8;
var _homeTileOrderByUser = {};
var _homeHubDragBound = false;
var _homeHubSuppressClick = false;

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
  var tiles = Array.from(grid.children);
  var from = tiles.indexOf(fromEl);
  var to = tiles.indexOf(toEl);
  if (from < 0 || to < 0) return false;
  if (from < to) grid.insertBefore(fromEl, toEl.nextSibling);
  else grid.insertBefore(fromEl, toEl);
  return true;
}

function initHomeHubTiles() {
  var grid = homeHubGrid();
  if (!grid) return;
  restoreHomeTileOrder();
  if (_homeHubDragBound) return;
  _homeHubDragBound = true;

  var dragEl = null;
  var overEl = null;
  var dragging = false;
  var moved = false;
  var startX = 0;
  var startY = 0;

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

  function endDrag() {
    if (!dragEl) return;
    if (dragging) {
      dragEl.classList.remove('is-dragging');
      saveHomeTileOrder(homeHubTileIds(grid));
    }
    if (moved) _homeHubSuppressClick = true;
    clearOver();
    try { if (dragEl.releasePointerCapture) dragEl.releasePointerCapture(dragEl._homePtr); } catch (e) {}
    dragEl = null;
    dragging = false;
    moved = false;
  }

  grid.addEventListener('pointerdown', function (e) {
    if (e.button != null && e.button !== 0) return;
    var tile = tileFromEvent(e);
    if (!tile) return;
    dragEl = tile;
    dragging = false;
    moved = false;
    startX = e.clientX;
    startY = e.clientY;
    dragEl._homePtr = e.pointerId;
  });

  grid.addEventListener('pointermove', function (e) {
    if (!dragEl) return;
    var dx = e.clientX - startX;
    var dy = e.clientY - startY;
    if (!dragging && (Math.abs(dx) > HOME_TILE_DRAG_PX || Math.abs(dy) > HOME_TILE_DRAG_PX)) {
      dragging = true;
      moved = true;
      _homeHubSuppressClick = true;
      dragEl.classList.add('is-dragging');
      try { dragEl.setPointerCapture(e.pointerId); } catch (err) {}
    }
    if (!dragging) return;
    if (e.cancelable) e.preventDefault();
    dragEl.style.pointerEvents = 'none';
    var hit = document.elementFromPoint(e.clientX, e.clientY);
    dragEl.style.pointerEvents = '';
    var over = hit && hit.closest ? hit.closest('#home-view .home-app') : null;
    if (over && over.parentNode === grid && over !== dragEl) {
      setOver(over);
      homeHubMoveTile(grid, dragEl, over);
    }
  }, { passive: false });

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
