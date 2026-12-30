const DE_STATE_PLANE = '+proj=lcc +lat_1=38.43333333333334 +lat_2=39.83333333333333 +lat_0=38 +lon_0=-75.41666666666666 +x_0=200000.99998984026 +y_0=0 +ellps=GRS80 +units=us-ft +no_defs';

// ══════════════════════════════════════════════
// LEAFLET MAP — same raster setup as GeoTrak.
// Markers sit in the map pane, so they stay on the coordinate while zooming.
// ══════════════════════════════════════════════
const LABTRAK_GEOCODE_TOKEN = 'pk.eyJ1IjoibTNub3M5NSIsImEiOiJjbXBjb2hoc3kwMm8xMnFvbWpnanhzc3JkIn0.UQZqzs_NjcAN43HFGUMSvQ';
let projectMap = null;
let mapMarkers = [];
const LABTRAK_MAP_STYLES = {
  streets:   { label: 'Streets' },
  satellite: { label: 'Satellite' },
};
let labTrakMapStyle = localStorage.getItem('labtrak_map_style') || 'streets';

function getLabTrakMapStyleKey() {
  if (labTrakMapStyle !== 'satellite') {
    if (labTrakMapStyle !== 'streets') {
      labTrakMapStyle = 'streets';
      try { localStorage.setItem('labtrak_map_style', 'streets'); } catch (e) {}
    }
    return 'streets';
  }
  return 'satellite';
}

function syncMapStyleButtons() {
  const active = getLabTrakMapStyleKey();
  document.querySelectorAll('.map-style-btn[data-map-style]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mapStyle === active);
  });
}

function LabTrakLngLatBounds() {
  this._pairs = [];
}
LabTrakLngLatBounds.prototype.extend = function(ll) {
  if (Array.isArray(ll) && ll.length >= 2) this._pairs.push(ll);
  else if (ll && ll.lng != null && ll.lat != null) this._pairs.push([ll.lng, ll.lat]);
  return this;
};
LabTrakLngLatBounds.prototype.isEmpty = function() {
  return this._pairs.length === 0;
};

function labTrakPinIcon(el, width, height, anchor) {
  const Icon = L.DivIcon.extend({
    options: {
      className: 'labtrak-pin-icon',
      iconSize: [width, height],
      iconAnchor: anchor,
      pinEl: el,
    },
    createIcon() {
      const node = this.options.pinEl;
      this._setIconStyles(node, 'icon');
      return node;
    },
    createShadow() { return null; },
  });
  return new Icon();
}

// Pairs are [lng, lat]. The winner is the real test closest to the rest,
// so the map lands on a pin instead of the empty middle of the area.
function mapMostCentralLngLat(pairs) {
  if (!pairs || !pairs.length) return null;
  if (pairs.length === 1) return pairs[0];
  let best = pairs[0];
  let bestScore = Infinity;
  for (let i = 0; i < pairs.length; i++) {
    const lng = Number(pairs[i][0]);
    const lat = Number(pairs[i][1]);
    if (!isFinite(lng) || !isFinite(lat)) continue;
    let score = 0;
    for (let j = 0; j < pairs.length; j++) {
      if (i === j) continue;
      const dLat = lat - Number(pairs[j][1]);
      const midLat = (lat + Number(pairs[j][1])) / 2;
      const dLng = (lng - Number(pairs[j][0])) * Math.cos(midLat * Math.PI / 180);
      score += Math.sqrt(dLat * dLat + dLng * dLng);
    }
    if (score < bestScore) {
      bestScore = score;
      best = pairs[i];
    }
  }
  return best;
}

function mapFocusSampleBounds(map, bounds, opts) {
  if (!map || !bounds || bounds.isEmpty() || !bounds._pairs || !bounds._pairs.length) return;
  opts = opts || {};
  const pair = mapMostCentralLngLat(bounds._pairs);
  if (!pair) return;
  if (typeof map.invalidateSize === 'function') map.invalidateSize(false);
  const duration = opts.duration != null ? opts.duration : 800;
  const zoom = opts.zoom != null ? opts.zoom : Math.max(MAP_PIN_MIN_ZOOM, 17);
  const center = L.latLng(Number(pair[1]), Number(pair[0]));
  const size = typeof map.getSize === 'function' ? map.getSize() : null;
  if (!size || size.x < 20 || size.y < 20) {
    map.setView(center, zoom);
    return;
  }
  map.flyTo(center, zoom, { duration: duration / 1000 });
}

function adaptLeafletMap(map) {
  const rawFly = L.Map.prototype.flyTo;
  const rawFit = L.Map.prototype.fitBounds;
  map.flyTo = function(dest, zoom, options) {
    if (dest && typeof dest === 'object' && dest.center) {
      const dur = dest.duration != null ? dest.duration / 1000 : 0.9;
      return rawFly.call(map, [dest.center[1], dest.center[0]], dest.zoom, { duration: dur });
    }
    return rawFly.call(map, dest, zoom, options);
  };
  map.fitBounds = function(bounds, opts) {
    opts = opts || {};
    let leafletBounds = bounds;
    if (bounds && bounds._pairs) {
      if (!bounds._pairs.length) return map;
      leafletBounds = L.latLngBounds(bounds._pairs.map(p => [p[1], p[0]]));
    } else if (Array.isArray(bounds)) {
      leafletBounds = L.latLngBounds(bounds.map(p => [p[1], p[0]]));
    }
    const pad = opts.padding != null ? opts.padding : 40;
    const fitOpts = { padding: [pad, pad], maxZoom: opts.maxZoom };
    if (opts.duration != null) {
      fitOpts.duration = opts.duration / 1000;
      fitOpts.animate = opts.duration > 0;
    }
    return rawFit.call(map, leafletBounds, fitOpts);
  };
  map.resize = function() { this.invalidateSize(false); };
  return map;
}

function labTrakTileLayers() {
  return {
    streets: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap',
    }),
    satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 20,
      maxNativeZoom: 19,
      attribution: 'Esri',
    }),
  };
}

function addLabTrakFullscreenControl(map) {
  const Fullscreen = L.Control.extend({
    options: { position: 'bottomleft' },
    onAdd() {
      const btn = L.DomUtil.create('button', 'labtrak-map-fullscreen');
      btn.type = 'button';
      btn.title = 'Full screen';
      btn.setAttribute('aria-label', 'Full screen');
      btn.textContent = '⛶';
      L.DomEvent.disableClickPropagation(btn);
      L.DomEvent.on(btn, 'click', (e) => {
        L.DomEvent.stop(e);
        const el = map.getContainer();
        if (!document.fullscreenElement) el.requestFullscreen?.();
        else document.exitFullscreen?.();
      });
      return btn;
    },
  });
  map.addControl(new Fullscreen());
}

function createLabTrakMap(containerId) {
  const key = getLabTrakMapStyleKey();
  const map = L.map(containerId, {
    zoomControl: true,
    attributionControl: true,
    closePopupOnClick: false,
  }).setView([39.15, -75.5], 10);
  map.zoomControl.setPosition('bottomleft');
  const tiles = labTrakTileLayers();
  tiles[key].addTo(map);
  map._labtrakTiles = tiles;
  map._labtrakTileKey = key;
  addLabTrakFullscreenControl(map);
  if (containerId === 'mapContainer') mountProjectMapKey(map);
  return adaptLeafletMap(map);
}

function mountProjectMapKey(map) {
  if (!map || map._labtrakKeyMounted) return;
  map._labtrakKeyMounted = true;
  const KeyControl = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const el = L.DomUtil.create('div', 'labtrak-map-key');
      el.id = 'projectMapLegend';
      el.setAttribute('aria-label', 'Map marker key');
      L.DomEvent.disableClickPropagation(el);
      L.DomEvent.disableScrollPropagation(el);
      L.DomEvent.on(el, 'mousedown touchstart pointerdown wheel', L.DomEvent.stopPropagation);
      return el;
    },
  });
  map.addControl(new KeyControl());
}

function setLabTrakMapStyle(map, styleKey) {
  if (!map || !map._labtrakTiles || !map._labtrakTiles[styleKey]) return;
  if (map._labtrakTileKey === styleKey) return;
  const prev = map._labtrakTiles[map._labtrakTileKey];
  if (prev && map.hasLayer(prev)) map.removeLayer(prev);
  map._labtrakTiles[styleKey].addTo(map);
  map._labtrakTileKey = styleKey;
}

function labMapSetStyle(styleKey) {
  if (!LABTRAK_MAP_STYLES[styleKey]) return;
  if (getLabTrakMapStyleKey() === styleKey) return;
  labTrakMapStyle = styleKey;
  localStorage.setItem('labtrak_map_style', styleKey);
  sharedOfficeSave('map_style', { style: styleKey });
  syncMapStyleButtons();
  if (labMap) setLabTrakMapStyle(labMap, styleKey);
  if (projectMap) setLabTrakMapStyle(projectMap, styleKey);
}

const DE_GEO_BBOX = '-75.95,38.25,-74.55,39.95';
const DE_GEO_PROXIMITY = '-75.5277,39.1582';
const mapRoadSearchMarker = { lab: null, project: null };

function mapRoadEscape(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function getMapForRoadSearch(which) {
  return which === 'lab' ? labMap : projectMap;
}

function mapRoadSearchEls(which) {
  const prefix = which === 'lab' ? 'labMap' : 'projectMap';
  return {
    input: document.getElementById(prefix + 'RoadSearch'),
    results: document.getElementById(prefix + 'RoadSearchResults'),
  };
}

function mapPinSearchEls(which) {
  const prefix = which === 'lab' ? 'labMap' : 'projectMap';
  return {
    input: document.getElementById(prefix + 'PinSearch'),
    results: document.getElementById(prefix + 'PinSearchResults'),
  };
}

function hideMapRoadSearchResults(which) {
  const { results } = mapRoadSearchEls(which);
  if (!results) return;
  results.style.display = 'none';
  results.innerHTML = '';
  delete results._items;
}

function hideMapPinSearchResults(which) {
  const { results } = mapPinSearchEls(which);
  if (!results) return;
  results.style.display = 'none';
  results.innerHTML = '';
  delete results._items;
}

function clearMapRoadSearchMarker(which) {
  if (mapRoadSearchMarker[which]) {
    mapRoadSearchMarker[which].remove();
    mapRoadSearchMarker[which] = null;
  }
}

function getLocalRoadSuggestions(q) {
  const needle = q.trim().toLowerCase();
  if (!needle || needle.length < 2) return [];
  const seen = new Set();
  const out = [];
  for (const p of (allProjects || [])) {
    const road = (p.road || '').trim();
    const desc = (p.description || '').trim();
    const label = road || desc;
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    const hay = [label, p.contract, p.contractor, desc].filter(Boolean).join(' ').toLowerCase();
    if (hay.includes(needle)) {
      seen.add(key);
      out.push({
        kind: 'project',
        label,
        sub: [p.contract, p.contractor].filter(Boolean).join(' · '),
        query: (road || desc) + ', Delaware',
      });
    }
  }
  return out.slice(0, 5);
}

async function geocodeRoadQuery(query) {
  const q = query.trim();
  if (!q) return [];

  const searchQ = /\bdelaware\b|\bde\b/i.test(q) ? q : (q + ', Delaware');

  async function fetchFeatures(text, types) {
    const params = new URLSearchParams({
      access_token: LABTRAK_GEOCODE_TOKEN,
      country: 'US',
      bbox: DE_GEO_BBOX,
      proximity: DE_GEO_PROXIMITY,
      limit: '6',
      autocomplete: 'false',
    });
    if (types) params.set('types', types);
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(text)}.json?${params}`;
    const res = await fetch(url);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Geocoding request failed');
    return data.features || [];
  }

  let features = [];
  try {
    features = await fetchFeatures(searchQ, 'address,place,locality,neighborhood');
    if (!features.length) features = await fetchFeatures(searchQ, null);
    if (!features.length && searchQ !== q) features = await fetchFeatures(q, null);
  } catch (e) {
    console.warn('Geocode error', e);
    throw e;
  }

  return features.map(f => ({
    kind: 'geocode',
    label: f.text || f.place_name,
    sub: f.place_name,
    feature: f,
    tag: 'geocode',
    tagLabel: 'ADDRESS',
  }));
}

function flyMapToGeocode(map, feature, which) {
  if (!map || !feature) return;
  if (mapRoadSearchMarker[which]) {
    mapRoadSearchMarker[which].remove();
    mapRoadSearchMarker[which] = null;
  }
  const pin = document.createElement('div');
  pin.className = 'map-road-search-pin';
  pin.innerHTML = '<i class="lti lti-map-pin" aria-hidden="true"></i>';
  const bbox = feature.bbox;
  const center = feature.center;
  if (bbox && bbox.length === 4) {
    map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 60, maxZoom: 16, duration: 1200 });
    const lng = (bbox[0] + bbox[2]) / 2;
    const lat = (bbox[1] + bbox[3]) / 2;
    mapRoadSearchMarker[which] = L.marker([lat, lng], {
      icon: labTrakPinIcon(pin, 28, 28, [14, 28]),
      interactive: false,
      keyboard: false,
    }).addTo(map);
  } else if (center && center.length === 2) {
    map.flyTo({ center, zoom: 15, duration: 1200 });
    mapRoadSearchMarker[which] = L.marker([center[1], center[0]], {
      icon: labTrakPinIcon(pin, 28, 28, [14, 28]),
      interactive: false,
      keyboard: false,
    }).addTo(map);
  }
}

function renderMapRoadSearchResults(which, items) {
  const { results } = mapRoadSearchEls(which);
  if (!results || !items.length) return;
  results.innerHTML = items.map((item, i) => {
    const tag = item.kind === 'geocode' ? 'ADDRESS' : (item.kind === 'project' ? 'PROJECT ROAD' : '');
    const tagCls = item.kind === 'geocode' ? ' geocode' : (item.kind === 'project' ? ' contract' : '');
    return `<button type="button" class="map-road-search-item" data-idx="${i}">
      <span class="map-road-search-item-label">${mapRoadEscape(item.label)}</span>
      ${item.sub ? `<span class="map-road-search-item-sub">${mapRoadEscape(item.sub)}</span>` : ''}
      ${tag ? `<span class="map-road-search-item-tag${tagCls}">${mapRoadEscape(tag)}</span>` : ''}
    </button>`;
  }).join('');
  results._items = items;
  results.style.display = 'block';
  results.querySelectorAll('.map-road-search-item').forEach(btn => {
    btn.addEventListener('click', () => selectMapRoadResult(which, items[parseInt(btn.dataset.idx, 10)]));
  });
}

function renderMapPinSearchResults(which, items) {
  const { results } = mapPinSearchEls(which);
  if (!results || !items.length) return;
  results.innerHTML = items.map((item, i) => renderMapSearchResultItem(item, i)).join('');
  results._items = items;
  results.style.display = 'block';
  results.querySelectorAll('.map-road-search-item').forEach(btn => {
    btn.addEventListener('click', () => selectMapPinResult(which, items[parseInt(btn.dataset.idx, 10)]));
  });
}

async function selectMapRoadResult(which, item) {
  const map = getMapForRoadSearch(which);
  if (!map) {
    showToast('Map is still loading…', 'error');
    return;
  }
  hideMapRoadSearchResults(which);
  mapSearchClear(which);
  const { input } = mapRoadSearchEls(which);
  if (input && item.label) input.value = item.label;

  if (item.feature) {
    flyMapToGeocode(map, item.feature, which);
    return;
  }

  try {
    const results = await geocodeRoadQuery(item.query || item.label);
    if (results.length && results[0].feature) {
      flyMapToGeocode(map, results[0].feature, which);
    } else {
      showToast('Could not locate "' + item.label + '"', 'error');
    }
  } catch (e) {
    showToast('Could not locate road', 'error');
  }
}

async function selectMapPinResult(which, item) {
  const map = getMapForRoadSearch(which);
  if (!map) {
    showToast('Map is still loading…', 'error');
    return;
  }
  hideMapPinSearchResults(which);
  clearMapRoadSearchMarker(which);
  const { input } = mapPinSearchEls(which);
  if (input && item.label) input.value = item.label;

  if (item.coords && (item.kind === 'pin' || item.kind === 'borelog' || item.kind === 'coords' || item.key)) {
    applyMapSearch(which, input?.value || item.label, [item]);
    return;
  }

  if (item.linkedKeys?.length) {
    const catalog = mapSearchCatalogFor(which);
    const linked = catalog.filter(c => item.linkedKeys.includes(c.key));
    if (linked.length) {
      applyMapSearch(which, input?.value || item.label, linked);
      return;
    }
  }

  showToast('No map pins match "' + (item.label || '') + '"', 'error');
}

async function searchMapRoads(which, query) {
  const { input } = mapRoadSearchEls(which);
  const q = (query != null ? query : input?.value || '').trim();
  if (!q) return;

  const map = getMapForRoadSearch(which);
  if (!map) {
    showToast('Map is still loading…', 'error');
    return;
  }

  mapSearchClear(which);
  const local = getLocalRoadSuggestions(q).map(item => ({ ...item, kind: 'project' }));
  let geocoded = [];
  try {
    geocoded = await geocodeRoadQuery(q);
  } catch (e) {
    console.warn('Geocode error', e);
  }

  const combined = [...local, ...geocoded];
  if (!combined.length) {
    showToast('No matches found for "' + q + '"', 'error');
    hideMapRoadSearchResults(which);
    return;
  }
  if (combined.length === 1) {
    await selectMapRoadResult(which, combined[0]);
    return;
  }
  renderMapRoadSearchResults(which, combined);
}

async function searchMapPins(which, query) {
  const { input } = mapPinSearchEls(which);
  const q = (query != null ? query : input?.value || '').trim();
  if (!q) {
    mapSearchClear(which);
    return;
  }

  const map = getMapForRoadSearch(which);
  if (!map) {
    showToast('Map is still loading…', 'error');
    return;
  }

  clearMapRoadSearchMarker(which);
  const catalogHits = searchMapCatalog(which, q);
  const pinHits = catalogHits.filter(h => h.kind === 'pin' || h.kind === 'borelog' || (h.key && h.key !== '__coord__'));
  const projectHits = catalogHits.filter(h => h.kind === 'project');
  const coordOnly = catalogHits.filter(h => h.flyOnly);

  if (pinHits.length === 1 && !projectHits.length) {
    applyMapSearch(which, q, pinHits);
    if (input) input.value = pinHits[0].label;
    return;
  }
  if (projectHits.length === 1 && pinHits.length === 0) {
    const p = projectHits[0];
    const linked = mapSearchCatalogFor(which).filter(c => (p.linkedKeys || []).includes(c.key));
    if (linked.length) {
      applyMapSearch(which, q, linked);
      if (input) input.value = p.label;
      return;
    }
  }
  if (coordOnly.length && pinHits.length === 0) {
    mapSearchClear(which);
    const c = coordOnly[0].coords;
    map.flyTo({ center: [c.lng, c.lat], zoom: Math.max(MAP_PIN_MIN_ZOOM + 1, 15), duration: 900 });
    showToast('Jumped to coordinates', 'info');
    return;
  }
  if (pinHits.length > 1) {
    applyMapSearch(which, q, pinHits);
    return;
  }

  const combined = catalogHits.slice(0, 10);
  if (!combined.length) {
    showToast('No pins match "' + q + '"', 'error');
    hideMapPinSearchResults(which);
    mapSearchClear(which);
    return;
  }
  if (combined.length === 1) {
    await selectMapPinResult(which, combined[0]);
    return;
  }
  renderMapPinSearchResults(which, combined);
}

function runMapRoadSearch(which) {
  searchMapRoads(which);
}

function runMapPinSearch(which) {
  searchMapPins(which);
}

function initMapRoadSearch() {
  ['lab', 'project'].forEach(which => {
    const { input } = mapRoadSearchEls(which);
    if (!input || input._mapSearchBound) return;
    input._mapSearchBound = true;
    let debounce = null;
    input.addEventListener('input', () => {
      clearTimeout(debounce);
      const val = input.value.trim();
      if (val.length < 2) {
        hideMapRoadSearchResults(which);
        return;
      }
      debounce = setTimeout(() => {
        const local = getLocalRoadSuggestions(val);
        if (local.length) renderMapRoadSearchResults(which, local);
        else hideMapRoadSearchResults(which);
      }, 200);
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); runMapRoadSearch(which); }
      if (e.key === 'Escape') hideMapRoadSearchResults(which);
    });
  });
}

function initMapPinSearch() {
  ['lab', 'project'].forEach(which => {
    const { input } = mapPinSearchEls(which);
    if (!input || input._mapPinSearchBound) return;
    input._mapPinSearchBound = true;
    let debounce = null;
    input.addEventListener('input', () => {
      clearTimeout(debounce);
      const val = input.value.trim();
      if (val.length < 2) {
        hideMapPinSearchResults(which);
        return;
      }
      debounce = setTimeout(() => {
        const val = input.value.trim();
        if (val.length < 2) {
          hideMapPinSearchResults(which);
          if (!val) mapSearchClear(which);
          return;
        }
        const suggestions = getMapPinSearchSuggestions(which, val);
        if (suggestions.length) renderMapPinSearchResults(which, suggestions);
        else hideMapPinSearchResults(which);
      }, 200);
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); runMapPinSearch(which); }
      if (e.key === 'Escape') { hideMapPinSearchResults(which); mapSearchClear(which); }
    });
  });
  if (initMapPinSearch._docBound) return;
  initMapPinSearch._docBound = true;
  document.addEventListener('click', e => {
    if (!e.target.closest('.map-road-search') && !e.target.closest('.map-pin-search')) {
      hideMapRoadSearchResults('lab');
      hideMapRoadSearchResults('project');
      hideMapPinSearchResults('lab');
      hideMapPinSearchResults('project');
    }
  });
}

const MAP_PIN_MIN_ZOOM = 16;
const mapSearchState = { lab: null, project: null };
let projectMapMarkerByKey = {};
let projectMapSearchCatalog = [];

function mapSearchClear(which) {
  mapSearchState[which] = null;
  syncMapPinVisibility(which);
}

function bindMapPinZoomVisibility(map, which) {
  if (!map || map._pinZoomBound) return;
  map._pinZoomBound = true;
  const sync = () => {
    syncMapPinVisibility(which);
    refreshMapPinZoomHint(which);
  };
  map.on('zoomend', sync);
  sync();
}

function getMapMarkersForWhich(which) {
  return which === 'lab' ? labMapMarkers : mapMarkers;
}

function syncMapPinVisibility(which) {
  const map = getMapForRoadSearch(which);
  if (!map) return;
  const markers = getMapMarkersForWhich(which);
  const zoom = map.getZoom();
  const search = mapSearchState[which];
  const searchActive = !!(search?.keys?.size);
  const zoomOk = zoom >= MAP_PIN_MIN_ZOOM;

  markers.forEach(marker => {
    const el = marker.getElement();
    if (!el) return;
    const dimmed = el.dataset.dimmed === '1';
    let show = false;
    if (searchActive) {
      show = zoomOk && marker._pinKey && search.keys.has(marker._pinKey);
    } else if (!dimmed && zoomOk) {
      show = true;
    }
    el.style.display = show ? '' : 'none';
    el.style.pointerEvents = show ? '' : 'none';
  });
  refreshMapPinZoomHint(which);
}

function refreshMapPinZoomHint(which) {
  const map = getMapForRoadSearch(which);
  const el = document.getElementById(which === 'lab' ? 'labMapSubtitle' : 'mapOverlaySubtitle');
  if (!map || !el) return;
  const hint = ' · zoom in closer to see test locations';
  const older = ' · zoom in to see pins';
  let base = el.textContent || '';
  if (base.endsWith(hint)) base = base.slice(0, -hint.length);
  if (base.endsWith(older)) base = base.slice(0, -older.length);
  const hidden = map.getZoom() < MAP_PIN_MIN_ZOOM && getMapMarkersForWhich(which).length > 0;
  el.textContent = base + (hidden ? hint : '');
}

function mapSearchBuildHay(layer, record) {
  const parts = [];
  if (layer === 'borelog') {
    parts.push(record.boring_no, record.contract, record.projectName, record.location,
      record.station_offset, record.station, record.offset, record.northing, record.easting,
      record.gps_coordinates, record.reference, record.contractor);
  } else if (layer === 'core_drill') {
    parts.push(record.core_no, record.test_no, record.contract, record.station, record.layer_type, record.gps_coordinates);
  } else if (layer === 'concrete') {
    const set = record._set || record;
    parts.push(set.id, set.contract, set.pourLocation, set.mixDesign, set.gps_coordinates);
  } else {
    parts.push(record.test_no, record.contract, record.location, record.material_type,
      record.fa_project, record.road, record.gps_coordinates);
  }
  return parts.filter(Boolean).join(' ').toLowerCase();
}

function collectLabMapSearchCatalog() {
  const out = [];
  labMapEnumerateItems().forEach(({ layer, record, coords }) => {
    if (!coords) return;
    const key = labMapItemKey(layer, record);
    out.push({
      kind: 'pin',
      key,
      layer,
      label: labMapAreaRecordLabel(layer, record),
      sub: labMapAreaRecordSub(layer, record),
      coords,
      hay: mapSearchBuildHay(layer, record),
      tag: layer === 'borelog' ? 'boring' : layer,
      tagLabel: layer === 'borelog' ? 'BORING' : (LAB_MAP_LAYER_DEFS[layer]?.label || layer).toUpperCase(),
    });
  });
  const pinsByContract = {};
  out.forEach(item => {
    const c = mapContractNorm(item.sub?.split('·')[0]?.trim() || item.record?.contract);
    if (!c) return;
    (pinsByContract[c] = pinsByContract[c] || []).push(item.key);
  });
  (allProjects || []).forEach(p => {
    const hay = [p.contract, p.road, p.description, p.contractor, p.fa_project].filter(Boolean).join(' ').toLowerCase();
    if (!hay) return;
    const cNorm = mapContractNorm(p.contract);
    out.push({
      kind: 'project',
      key: 'project:' + (p.id || p.contract),
      label: p.road || p.description || p.contract || 'Project',
      sub: [p.contract, p.contractor].filter(Boolean).join(' · '),
      hay,
      tag: 'contract',
      tagLabel: 'PROJECT',
      linkedKeys: pinsByContract[cNorm] || [],
    });
  });
  return out;
}

function buildProjectMapSearchCatalog(samples, cores, conc, borings) {
  const out = [];
  const add = (layer, record, coords, label, sub) => {
    if (!coords) return;
    const key = labMapItemKey(layer, record);
    out.push({
      kind: 'pin', key, layer, label, sub, coords,
      hay: mapSearchBuildHay(layer, record),
      tag: layer === 'borelog' ? 'boring' : layer,
      tagLabel: layer === 'borelog' ? 'BORING' : (LAB_MAP_LAYER_DEFS[layer]?.label || layer).toUpperCase(),
      record,
    });
  };
  (samples || []).forEach(s => {
    const coords = parseGPS(s.gps_coordinates, true);
    add('field_sample', s, coords, s.test_no || 'Sample', [s.contract, s.location].filter(Boolean).join(' · '));
  });
  (cores || []).forEach(c => {
    const coords = parseGPS(c.gps_coordinates, true);
    add('core_drill', c, coords, 'Core ' + (c.core_no || c.test_no || '—'), [c.contract, c.station].filter(Boolean).join(' · '));
  });
  (conc || []).forEach(cs => {
    const set = typeof concreteRowToSet === 'function' ? concreteRowToSet(cs) : cs;
    const coords = set?.gps_coordinates ? parseGPS(set.gps_coordinates, true) : null;
    add('concrete', { ...cs, _set: set }, coords, set?.id || 'Concrete', [set?.contract, set?.pourLocation].filter(Boolean).join(' · '));
  });
  (borings || []).forEach(b => {
    if (!b?.coords) return;
    add('borelog', b, b.coords, 'Boring ' + (b.boring_no || '—'),
      [b.contract, b.projectName, b.location].filter(Boolean).join(' · '));
  });
  return out;
}

function parseMapSearchCoords(q) {
  const raw = (q || '').trim();
  if (!raw) return null;
  const gps = parseGPS(raw, true);
  if (gps) return { ...gps, kind: 'gps' };
  const ne = extractBorelogStatePlaneValues({ northing: raw, easting: '', gps_coordinates: raw });
  if (isFinite(ne.northing) && isFinite(ne.easting) && ne.northing > 50000 && ne.easting > 50000) {
    const pt = delawareNEToLatLng(ne.northing, ne.easting) || delawareNEToLatLng(ne.easting, ne.northing);
    if (pt) return { ...pt, kind: 'ne' };
  }
  const nums = raw.split(/[,;\s]+/).map(parseCoordNumber).filter(n => isFinite(n));
  if (nums.length >= 2 && nums[0] > 50000 && nums[1] > 50000) {
    const pt = delawareNEToLatLng(nums[0], nums[1]) || delawareNEToLatLng(nums[1], nums[0]);
    if (pt) return { ...pt, kind: 'ne' };
  }
  return null;
}

function mapSearchCatalogFor(which) {
  return which === 'lab' ? collectLabMapSearchCatalog() : (projectMapSearchCatalog || []);
}

function searchMapCatalog(which, q) {
  const needle = q.trim().toLowerCase();
  if (!needle || needle.length < 1) return [];
  const catalog = mapSearchCatalogFor(which);
  const hits = catalog.filter(item => item.hay && item.hay.includes(needle));
  const coord = parseMapSearchCoords(q);
  if (coord) {
    const near = catalog.filter(item => {
      if (!item.coords) return false;
      return coordsDistanceMeters(item.coords, coord) <= 400;
    });
    near.forEach(item => {
      if (!hits.some(h => h.key === item.key)) hits.unshift(item);
    });
    if (!hits.length) {
      hits.push({
        kind: 'coords',
        key: '__coord__',
        label: coord.kind === 'ne' ? 'State plane coordinates' : 'Coordinates',
        sub: coord.lat.toFixed(5) + ', ' + coord.lng.toFixed(5),
        coords: coord,
        hay: needle,
        tag: 'coords',
        tagLabel: 'COORDS',
        flyOnly: true,
      });
    }
  }
  return hits;
}

function applyMapSearch(which, query, hits) {
  const map = getMapForRoadSearch(which);
  if (!map) return;
  clearMapRoadSearchMarker(which);
  const keys = new Set();
  const withCoords = [];
  (hits || []).forEach(h => {
    if (h.flyOnly && h.coords) {
      withCoords.push(h);
      return;
    }
    if (h.key && h.key !== '__coord__') keys.add(h.key);
    (h.linkedKeys || []).forEach(k => keys.add(k));
    if (h.coords) withCoords.push(h);
  });
  if (keys.size) {
    mapSearchState[which] = { query, keys, hits };
  } else if (withCoords.length) {
    mapSearchState[which] = null;
  } else {
    mapSearchClear(which);
    showToast('No map pins match "' + query + '"', 'error');
    return;
  }
  if (withCoords.length) {
    const bounds = new LabTrakLngLatBounds();
    withCoords.forEach(h => bounds.extend([h.coords.lng, h.coords.lat]));
    if (withCoords.length === 1) {
      map.flyTo({ center: [withCoords[0].coords.lng, withCoords[0].coords.lat], zoom: Math.max(MAP_PIN_MIN_ZOOM + 1, 15), duration: 900 });
    } else if (!bounds.isEmpty()) {
      map.fitBounds(bounds, { padding: 80, maxZoom: 17, duration: 900 });
    }
  }
  syncMapPinVisibility(which);
  const n = keys.size;
  if (n) showToast(n + ' pin' + (n === 1 ? '' : 's') + ' matched — zoom in to see pins', 'success');
}

function getMapPinSearchSuggestions(which, q) {
  const needle = q.trim().toLowerCase();
  if (!needle || needle.length < 2) return [];
  return searchMapCatalog(which, q).slice(0, 10);
}

function renderMapSearchResultItem(item, i) {
  const tag = item.tagLabel || (item.kind === 'project' ? 'PROJECT' : '');
  const tagCls = item.tag ? ' ' + item.tag : '';
  return `<button type="button" class="map-road-search-item" data-idx="${i}">
    <span class="map-road-search-item-label">${mapRoadEscape(item.label)}</span>
    ${item.sub ? `<span class="map-road-search-item-sub">${mapRoadEscape(item.sub)}</span>` : ''}
    ${tag ? `<span class="map-road-search-item-tag${tagCls}">${mapRoadEscape(tag)}</span>` : ''}
  </button>`;
}

const MAP_CORE_DRILL_SELECT = 'id,test_no,contract,core_no,gps_coordinates,layer_type,thickness_in,station,lane,photo_data,date_drilled,field_test_id';

function mapContractNorm(c) {
  return (c || '').trim().toLowerCase();
}

function mapCoreMatchesFilter(core, contract, fieldTestId) {
  if (fieldTestId && core.field_test_id === fieldTestId) return true;
  if (!contract) return !fieldTestId;
  return mapContractNorm(core.contract) === mapContractNorm(contract);
}

function mapCoreDedupeKey(core) {
  return core.id || [core.field_test_id, core.core_no, core.gps_coordinates].join('|');
}

function mapCollectCoreDrills(contract, fieldTestId) {
  const seen = new Set();
  const at = new Map();
  const cores = [];
  const add = (core) => {
    if (!core?.gps_coordinates) return;
    if (!mapCoreMatchesFilter(core, contract, fieldTestId)) return;
    const key = mapCoreDedupeKey(core);
    if (seen.has(key)) {
      // The in-memory core list has no photo; take it from the map's own read.
      const i = at.get(key);
      if (i != null && core.photo_data && !cores[i].photo_data) cores[i] = Object.assign({}, cores[i], { photo_data: core.photo_data });
      return;
    }
    seen.add(key);
    at.set(key, cores.length);
    cores.push(core);
  };
  (window.allCoreDrills || []).forEach(add);
  (activeFC_sessionCores || []).forEach(add);
  return { cores, add, seen };
}

function plotCoreDrillMarker(core, bounds) {
  const coords = parseGPS(core.gps_coordinates, true);
  if (!coords || !projectMap) return false;

  const thumb = core.photo_data?.thumb || core.photo_data?.dataUrl || '';
  const thumbHtml = thumb
    ? `<img src="${thumb}" style="width:100%;max-height:80px;object-fit:cover;border-radius:4px;margin-top:6px;" alt="core photo">`
    : '';

  const pin = mapPinStyle('core_drill');
  const marker = addLabTrakMapMarker(projectMap, {
    coords,
    color: pin.color,
    shape: pin.shape,
    isActive: false,
    pinKey: labMapItemKey('core_drill', core),
    popupHtml: `
    <div class="map-popup-title">Core ${core.core_no || '—'}</div>
    <div class="map-popup-row"><span class="map-popup-label">Test:</span><span class="map-popup-val">${core.test_no||'—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Layer:</span><span class="map-popup-val">${core.layer_type||'—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Thickness:</span><span class="map-popup-val">${core.thickness_in != null ? core.thickness_in + ' in' : '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Station:</span><span class="map-popup-val">${core.station||'—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Lane:</span><span class="map-popup-val">${core.lane||'—'}</span></div>
    ${thumbHtml}
  `,
    getSiblings: () => mapMarkers,
    popupLayer: document.getElementById('projectMapPopupLayer'),
  });
  mapMarkers.push(marker);
  bounds.extend([coords.lng, coords.lat]);
  return true;
}

async function mapLoadCoreDrills(contract, fieldTestId) {
  const bucket = mapCollectCoreDrills(contract, fieldTestId);
  if (!db) return bucket.cores;

  const mergeRows = (rows) => (rows || []).forEach(bucket.add);

  try {
    const data = await fetchAllLabtrakRows(() => {
      let query = db.from('core_drills').select(MAP_CORE_DRILL_SELECT);
      if (fieldTestId) query = query.eq('field_test_id', fieldTestId);
      else if (contract) query = query.ilike('contract', contract.trim());
      return query;
    });
    mergeRows(data);
  } catch (e) {
    try {
      const data = await fetchAllLabtrakRows(() => {
        let query = db.from('core_drills').select('id,test_no,contract,core_no,gps_coordinates,layer_type,thickness_in,station,lane,field_test_id');
        if (fieldTestId) query = query.eq('field_test_id', fieldTestId);
        else if (contract) query = query.ilike('contract', contract.trim());
        return query;
      });
      mergeRows(data);
    } catch (e2) { console.warn('mapLoadCoreDrills:', e2); }
  }

  if (contract && fieldTestId) {
    try {
      const data = await fetchAllLabtrakRows(() => db.from('core_drills')
        .select(MAP_CORE_DRILL_SELECT)
        .ilike('contract', contract.trim()));
      mergeRows(data);
    } catch (e3) { /* optional second pass */ }
  }

  return bucket.cores;
}

async function openProjectMap(contract, projectName, opts) {
  const mapOpts = opts || {};
  const fieldTestId = mapOpts.fieldTestId || null;
  window._projectMapCtx = { contract, projectName, fieldTestId };
  window._borelogMapById = {};
  document.getElementById('mapOverlay').classList.add('open');
  if (!projectMap) {
    projectMap = createLabTrakMap('mapContainer');
    syncMapStyleButtons();
    setupMapPopupDismiss(projectMap, () => mapMarkers);
    bindMapPinZoomVisibility(projectMap, 'project');
  }
  renderProjectMapLegend();
  navUpdateBackButton();
  document.getElementById('mapOverlayTitle').textContent = (contract || 'Core drill') + ' — ' + (projectName || 'Map');
  document.getElementById('mapOverlaySubtitle').textContent = 'Loading locations...';

  // Clear existing markers
  mapMarkers.forEach(m => m.remove());
  mapMarkers = [];

  const bounds = new LabTrakLngLatBounds();
  let pinCount = 0;

  // Load samples / concrete when we have a contract
  let mapSamples = [];
  let allConc = [];
  if (db && contract) {
    try {
      mapSamples = await fetchAllLabtrakRows(() => db.from('samples')
        .select('*')
        .eq('contract', contract)
        .or('archived.is.null,archived.eq.false'));
    } catch (e) { mapSamples = []; }

    try {
      allConc = await fetchAllLabtrakRows(() => db.from('concrete_sets')
        .select('*')
        .eq('contract', contract));
    } catch (e) { allConc = []; }
  }

  // ── Soil / Aggregate samples
  mapSamples.forEach(s => {
    if (!s.gps_coordinates) return;
    const coords = parseGPS(s.gps_coordinates);
    if (!coords) return;

    // Determine color and status
    let color = '#fbbf24'; // pending
    let statusLabel = 'Pending';
    if (s.status === 'complete') {
      const verdict = sampleReportConforms(s);
      if (verdict === false) {
        color = '#f87171'; statusLabel = 'Rejected';
      } else if (verdict === true) {
        color = '#34d399'; statusLabel = 'Approved';
      } else {
        color = '#34d399'; statusLabel = 'Complete';
      }
    }

    // Borrow types popup section
    let borrowHtml = '';
    if ((s.test_category || 'soil') === 'soil' && s.material_type) {
      const lab = s.lab_data;
      if (lab) {
        const calc = calculateSieve(lab, s.soil_sieve_nest || lab.soil_sieve_nest);
        const llv = lab.liquid_limit ? (parseFloat(lab.liquid_limit.wt_wet_soil_bottle)||0) > 0 ? 
          ((parseFloat(lab.liquid_limit.wt_wet_soil_bottle)-parseFloat(lab.liquid_limit.wt_dry_bottle))/(parseFloat(lab.liquid_limit.wt_dry_bottle)-parseFloat(lab.liquid_limit.wt_bottle))*100) : null : null;
        const plv = lab.plastic_limit ? (parseFloat(lab.plastic_limit.wt_wet_soil_bottle)||0) > 0 ?
          ((parseFloat(lab.plastic_limit.wt_wet_soil_bottle)-parseFloat(lab.plastic_limit.wt_dry_bottle))/(parseFloat(lab.plastic_limit.wt_dry_bottle)-parseFloat(lab.plastic_limit.wt_bottle))*100) : null : null;
        const atMap = atterbergCalc(lab);
        const plTrialsSaved = lab.plastic_limit && Array.isArray(lab.plastic_limit.trials) && lab.plastic_limit.trials.length > 1;
        if (atMap.llMethod === 'A') llv = atMap.llValid ? atMap.ll : null;
        if (plTrialsSaved) plv = atMap.pl;
        const borrowTypes = scoreBorrow(calc, llv, plv, null, atMap);
        const required = parseBorrowTypes(s.material_type);
        if (required.length > 0) {
          const tags = ['A','B','C','D','F'].map(t => {
            const tested = borrowTypes[t];
            if (tested === undefined) return '';
            const isReq = required.includes(t);
            const cls = tested ? 'borrow-pass' : 'borrow-fail';
            return `<span class="borrow-tag ${cls}">${t}${isReq?'*':''}</span>`;
          }).join('');
          borrowHtml = `<div class="map-popup-borrow"><div class="map-popup-label">Borrow Types (* required):</div><div class="map-popup-borrow-tags">${tags}</div></div>`;
        }
      }
    }

    // Nuke density compaction
    let nucHtml = '';
    if (s.nuclear_data) {
      const nuc = typeof s.nuclear_data === 'string' ? JSON.parse(s.nuclear_data) : s.nuclear_data;
      const fn = k => parseFloat(nuc[k])||0;
      const py1=fn('pmy1'),py2=fn('pmy2'),py3=fn('pmy3');
      const ddArr = [fn('dd1'),fn('dd2'),fn('dd3')].filter(v=>v>0);
      const C = ddArr.length ? ddArr.reduce((a,b)=>a+b,0)/ddArr.length : 0;
      const U = fn('U');
      const V = C>0&&U>0 ? (C/U*100).toFixed(1) : null;
      if (V) {
        const cls = parseFloat(V)>=95 ? 'map-popup-pass' : 'map-popup-fail';
        nucHtml = `<div class="map-popup-row"><span class="map-popup-label">% Compaction:</span><span class="${cls}">${V}%</span></div>`;
      }
    }

    const layer = labMapClassifySample(s) || 'field_sample';
    const pin = mapPinStyle(layer);
    const marker = addLabTrakMapMarker(projectMap, {
      coords,
      color: mapPinColorForResult(layer, mapSamplePinVerdict(s, layer)),
      shape: pin.shape,
      isActive: statusLabel === 'Pending',
      pinKey: labMapItemKey(layer, s),
      popupHtml: `
      <div class="map-popup-title">${s.test_no}</div>
      <div class="map-popup-row"><span class="map-popup-label">Type:</span><span class="map-popup-val">${(s.test_category||'soil').toUpperCase()}</span></div>
      <div class="map-popup-row"><span class="map-popup-label">Material:</span><span class="map-popup-val">${s.material_type||'—'}</span></div>
      <div class="map-popup-row"><span class="map-popup-label">Location:</span><span class="map-popup-val">${s.location||'—'}</span></div>
      <div class="map-popup-row"><span class="map-popup-label">Date:</span><span class="map-popup-val">${s.date_sampled ? mapEscHtml(labtrakFormatDate(s.date_sampled)) : '—'}</span></div>
      <div class="map-popup-row"><span class="map-popup-label">Status:</span><span class="${color==='#34d399'?'map-popup-pass':color==='#f87171'?'map-popup-fail':'map-popup-pend'}">${statusLabel}</span></div>
      ${nucHtml}${borrowHtml}
      ${mapSampleOpenButton(s)}
    `,
      getSiblings: () => mapMarkers,
      popupLayer: document.getElementById('projectMapPopupLayer'),
    });
    mapMarkers.push(marker);
    bounds.extend([coords.lng, coords.lat]);
    pinCount++;
  });

  // ── Concrete sets
  allConc.forEach(cs => {
    const set = typeof concreteRowToSet === 'function' ? concreteRowToSet(cs) : cs;
    if (!set) return;
    if (!set.gps_coordinates && !set.station) return;
    // Try GPS first, fall back to stored coords
    const coords = set.gps_coordinates ? parseGPS(set.gps_coordinates) : null;
    if (!coords) return;

    const pin = mapPinStyle('concrete');
    const concreteResult = mapConcreteResultLabel(set);
    const marker = addLabTrakMapMarker(projectMap, {
      coords,
      color: mapPinColorForResult('concrete', mapConcreteBreakResult(set).verdict),
      shape: pin.shape,
      isActive: false,
      pinKey: labMapItemKey('concrete', { ...cs, _set: set }),
      popupHtml: `
      <div class="map-popup-title">${set.id}</div>
      <div class="map-popup-row"><span class="map-popup-label">Mix Design:</span><span class="map-popup-val">${set.mixDesign||'—'}</span></div>
      <div class="map-popup-row"><span class="map-popup-label">Location:</span><span class="map-popup-val">${set.pourLocation||'—'}</span></div>
      <div class="map-popup-row"><span class="map-popup-label">Cast:</span><span class="map-popup-val">${set.castDate ? mapEscHtml(labtrakFormatDate(set.castDate)) : '—'}</span></div>
      <div class="map-popup-row"><span class="map-popup-label">Req. f'c:</span><span class="map-popup-val">${set.requiredFc||'—'} PSI</span></div>
      ${concreteResult ? `<div class="map-popup-row"><span class="map-popup-label">Result:</span><span class="map-popup-val">${mapEscHtml(concreteResult)}</span></div>` : ''}
    `,
      getSiblings: () => mapMarkers,
      popupLayer: document.getElementById('projectMapPopupLayer'),
    });
    mapMarkers.push(marker);
    bounds.extend([coords.lng, coords.lat]);
    pinCount++;
  });

  // ── Core drills (pavement cores)
  const allCores = await mapLoadCoreDrills(contract, fieldTestId);
  allCores.forEach(c => {
    if (plotCoreDrillMarker(c, bounds)) pinCount++;
  });

  const corePinCount = allCores.filter(c => parseGPS(c.gps_coordinates, true)).length;
  let subtitle = pinCount + ' location' + (pinCount !== 1 ? 's' : '') + ' plotted';
  if (corePinCount) subtitle += ' · ' + corePinCount + ' core' + (corePinCount !== 1 ? 's' : '');
  const samplePinCount = pinCount - corePinCount - allConc.filter(cs => {
    const set = typeof concreteRowToSet === 'function' ? concreteRowToSet(cs) : cs;
    return set?.gps_coordinates && parseGPS(set.gps_coordinates);
  }).length;
  if (samplePinCount > 0) subtitle += ' · ' + samplePinCount + ' field sample' + (samplePinCount !== 1 ? 's' : '');
  subtitle += ' · zoom in to see pins';
  document.getElementById('mapOverlaySubtitle').textContent = subtitle;

  projectMapSearchCatalog = buildProjectMapSearchCatalog(mapSamples, allCores, allConc, []);

  // Jump to the middle of this project's samples and zoom in until pins show.
  if (pinCount > 0 && !bounds.isEmpty()) {
    setTimeout(() => mapFocusSampleBounds(projectMap, bounds, { padding: 80, duration: 900 }), 80);
  } else {
    document.getElementById('mapOverlaySubtitle').textContent = 'No GPS coordinates found for this project';
  }

  syncMapPinVisibility('project');

  // Resize map after overlay opens
  setTimeout(() => projectMap.resize(), 100);
}

function closeProjectMap() {
  mapSearchClear('project');
  clearMapRoadSearchMarker('project');
  document.getElementById('mapOverlay').classList.remove('open');
}

function parseGPS(str, relaxBounds) {
  if (!str) return null;
  const cleaned = String(str).replace(/\(.*?\)/g, '').trim();
  const m = cleaned.match(/(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  let a = parseFloat(m[1]);
  let b = parseFloat(m[2]);
  if (isNaN(a) || isNaN(b)) return null;

  let lat = a;
  let lng = b;
  if (a > 0 && b < 0) {
    lat = a;
    lng = b;
  } else if (a < 0 && b > 0) {
    lng = a;
    lat = b;
  } else if (Math.abs(a) > 90 && Math.abs(b) <= 90) {
    lng = a;
    lat = b;
  } else if (Math.abs(b) > 90 && Math.abs(a) <= 90) {
    lat = a;
    lng = b;
  }

  // Delaware coords are often entered without the minus on longitude (e.g. "39.15, 75.52")
  if (lat >= 36 && lat <= 42 && lng > 70 && lng <= 80) lng = -lng;

  if (!relaxBounds) {
    if (lat < 38 || lat > 40 || lng < -76 || lng > -74) return null;
  } else if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  return { lat, lng };
}

function looksLikeGpsString(str) {
  if (!str) return false;
  const s = String(str).trim();
  if (/^-?\d+(?:\.\d+)?\s*[, ]\s*-?\d+(?:\.\d+)?/.test(s)) return true;
  const parts = s.split(/[,;\s]+/).map(p => p.trim()).filter(Boolean);
  if (parts.length < 2) return false;
  const a = parseFloat(parts[0]);
  const b = parseFloat(parts[1]);
  if (!isFinite(a) || !isFinite(b)) return false;
  if (Math.abs(a) <= 90 && Math.abs(b) <= 180) return true;
  if (a > 50000 && b > 50000) return true;
  return false;
}

function parseGpsOrStatePlane(raw) {
  if (!raw) return null;
  const parsed = parseGPS(raw, true);
  if (parsed) return parsed;
  const s = String(raw).replace(/\(.*?\)/g, '').trim();
  const parts = s.split(/[,;\s]+/).map(p => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const a = parseFloat(parts[0]);
  const b = parseFloat(parts[1]);
  if (!isFinite(a) || !isFinite(b)) return null;
  if (a > 50000 && b > 50000) return delawareNEToLatLng(a, b);
  return null;
}

function delawareBoundsOk(lat, lng) {
  return lat >= 38.4 && lat <= 39.95 && lng >= -76.05 && lng <= -74.4;
}

function parseCoordNumber(raw) {
  if (raw == null || raw === '') return NaN;
  const m = String(raw).replace(/,/g, '').trim().match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
}

function splitCombinedNE(text) {
  if (!text) return [NaN, NaN];
  const parts = String(text).trim().split(/\s*[\/,;]\s*/)
    .map(parseCoordNumber)
    .filter(n => isFinite(n));
  if (parts.length >= 2) return [parts[0], parts[1]];
  return [parseCoordNumber(text), NaN];
}

function extractBorelogStatePlaneValues(b) {
  if (!b) return { northing: NaN, easting: NaN };
  let n = parseCoordNumber(b.northing);
  let e = parseCoordNumber(b.easting);

  if (!(isFinite(e) && e > 50000) && b.northing) {
    const [sn, se] = splitCombinedNE(b.northing);
    if (isFinite(sn) && isFinite(se) && sn > 50000 && se > 50000) { n = sn; e = se; }
  }
  if (!(isFinite(n) && n > 50000) && b.easting) {
    const [sn, se] = splitCombinedNE(b.easting);
    if (isFinite(sn) && isFinite(se) && sn > 50000 && se > 50000) { n = sn; e = se; }
  }

  const gpsCandidates = [b.gps_coordinates, b.gps];
  if (looksLikeGpsString(b.location)) gpsCandidates.push(b.location);
  for (const gps of gpsCandidates.filter(Boolean)) {
    if (isFinite(n) && isFinite(e) && n > 50000 && e > 50000) break;
    const cleaned = String(gps).replace(/\(.*?\)/g, '').trim();
    const [gn, ge] = splitCombinedNE(cleaned);
    if (isFinite(gn) && isFinite(ge) && gn > 50000 && ge > 50000) { n = gn; e = ge; }
  }

  return { northing: n, easting: e };
}

function parseStatePlaneNE(northing, easting) {
  const n0 = parseCoordNumber(northing);
  const e0 = parseCoordNumber(easting);
  if (!isFinite(n0) || !isFinite(e0) || n0 < 50000 || e0 < 50000) return null;
  return delawareNEToLatLng(n0, e0) || delawareNEToLatLng(e0, n0);
}

function extractBorelogStatePlaneCoords(b) {
  const { northing, easting } = extractBorelogStatePlaneValues(b);
  return parseStatePlaneNE(northing, easting);
}

function coordsDistanceMeters(a, b) {
  if (!a || !b) return Infinity;
  const dlat = (a.lat - b.lat) * 111320;
  const dlng = (a.lng - b.lng) * 111320 * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
  return Math.sqrt(dlat * dlat + dlng * dlng);
}

function median(nums) {
  const arr = nums.filter(n => isFinite(n)).sort((a, b) => a - b);
  if (!arr.length) return NaN;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

function delawareNEToLatLng(northing, easting) {
  const n0 = parseFloat(String(northing).replace(/,/g, ''));
  const e0 = parseFloat(String(easting).replace(/,/g, ''));
  if (!isFinite(n0) || !isFinite(e0)) return null;

  const MFT = 3.280839895;
  const eastCandidates = new Set([e0]);
  if (e0 > 1500000) eastCandidates.add(e0 - 1800000);
  if (e0 > 0 && e0 < 100000) eastCandidates.add(e0 + 200000);

  const attempts = [];
  for (const e of eastCandidates) {
    attempts.push([e, n0]);
    attempts.push([e / MFT, n0 / MFT]);
  }

  if (typeof proj4 !== 'undefined') {
    for (const [x, y] of attempts) {
      try {
        const [lng, lat] = proj4(DE_STATE_PLANE, 'WGS84', [x, y]);
        if (isFinite(lat) && isFinite(lng) && delawareBoundsOk(lat, lng)) return { lat, lng };
      } catch (err) { /* try next */ }
    }
  }

  for (const e of eastCandidates) {
    const lat = 39.0 + (n0 - 200000) / 364000;
    const lng = -75.75 + (e - 500000) / 288000;
    if (delawareBoundsOk(lat, lng)) return { lat, lng };
  }
  return null;
}

function mapEscHtml(s) {
  if (s == null || s === '') return '';
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function mapSampleOpenButton(sample) {
  if (!sample?.id) return '';
  const complete = sample.status === 'complete';
  const label = complete ? 'View report' : 'Open test';
  return `<div class="map-popup-action"><button type="button" onclick="event.preventDefault(); event.stopPropagation(); openMapSample('${mapEscHtml(sample.id)}')">${label}</button></div>`;
}

async function openMapSample(id) {
  if (document.getElementById('mapOverlay')?.classList.contains('open')) closeProjectMap();
  await openSample(id);
}

function mapPopupRow(label, val) {
  const display = val == null || val === '' ? '—' : String(val);
  return `<div class="map-popup-row"><span class="map-popup-label">${mapEscHtml(label)}:</span><span class="map-popup-val">${mapEscHtml(display)}</span></div>`;
}

function parseBorelogHeaderData(row) {
  let header = row?.header_data;
  if (typeof header === 'string') {
    try { header = JSON.parse(header); } catch { header = {}; }
  }
  if (!header || typeof header !== 'object') header = {};
  const flat = row && row !== header ? row : {};
  const pick = (key, ...alts) => {
    for (const k of [key, ...alts]) {
      const v = header[k] ?? flat[k];
      if (v != null && v !== '') return v;
    }
    return '';
  };
  const station = pick('station', 'STATION', 'STA');
  const offset = pick('offset', 'OFFSET', 'OFF');
  const stationOffset = pick('station_offset') || [station, offset].filter(Boolean).join(' / ');
  return {
    boring_no: pick('boring_no'),
    location: pick('location'),
    station_offset: stationOffset,
    station,
    offset,
    northing: pick('northing', 'NORTH', 'NORTHING', 'north'),
    easting: pick('easting', 'EAST', 'EASTING', 'east'),
    gps_coordinates: pick('gps_coordinates', 'gps', 'GPS'),
    map_lat: header.map_lat ?? header.latitude ?? header.LAT ?? header.lat ?? flat.map_lat ?? '',
    map_lng: header.map_lng ?? header.longitude ?? header.LON ?? header.lng ?? header.long ?? flat.map_lng ?? '',
    surface_elev: pick('surface_elev', 'elevation', 'elev'),
    reference: pick('reference'),
    contractor: pick('contractor'),
    rig: pick('rig'),
    driller: pick('driller'),
    logged_by: pick('logged_by'),
    supervisor: pick('supervisor'),
    remarks: pick('remarks'),
    date_started: pick('date_started'),
    date_completed: pick('date_completed'),
  };
}

function isDelawareStatePlaneNE(n, e) {
  return isFinite(n) && isFinite(e) && n >= 200000 && e >= 200000;
}

function isProfileGridNE(n, e) {
  return isFinite(n) && isFinite(e) && e >= 50 && e < 200000 && Math.abs(n) <= 20000;
}

const WEST_DOVER_REF_N = 415747;
const WEST_DOVER_REF_E = 621271;
// West Dover Connector approximate centerline (WGS84)
const CONNECTOR_POLYLINE = [
  { lat: 39.151, lng: -75.567 },
  { lat: 39.149, lng: -75.554 },
  { lat: 39.147, lng: -75.541 },
  { lat: 39.145, lng: -75.528 },
  { lat: 39.143, lng: -75.516 },
  { lat: 39.141, lng: -75.505 },
  { lat: 39.139, lng: -75.498 },
];

function parseBoringSortKey(b) {
  const raw = String(b?.boring_no || b?.boringNo || '').trim();
  const m = raw.match(/(\d+(?:\.\d+)?)/);
  if (m) return parseFloat(m[1]);
  const { northing } = parseStationOffsetFields(b);
  return isFinite(northing) ? northing : NaN;
}

function interpolatePolyline(waypoints, t) {
  if (!waypoints?.length) return null;
  if (waypoints.length === 1) return { lat: waypoints[0].lat, lng: waypoints[0].lng };
  const clamped = Math.max(0, Math.min(1, t));
  const segLens = [];
  let total = 0;
  for (let i = 1; i < waypoints.length; i++) {
    const d = coordsDistanceMeters(waypoints[i - 1], waypoints[i]);
    segLens.push(d);
    total += d;
  }
  if (!total) return { lat: waypoints[0].lat, lng: waypoints[0].lng };
  let target = clamped * total;
  for (let i = 0; i < segLens.length; i++) {
    if (target <= segLens[i] || i === segLens.length - 1) {
      const local = segLens[i] ? target / segLens[i] : 0;
      const a = waypoints[i];
      const b = waypoints[i + 1];
      return { lat: a.lat + local * (b.lat - a.lat), lng: a.lng + local * (b.lng - a.lng) };
    }
    target -= segLens[i];
  }
  const last = waypoints[waypoints.length - 1];
  return { lat: last.lat, lng: last.lng };
}

function isPolylineCandidateNE(n, e) {
  return isDelawareStatePlaneNE(n, e) && e >= 570000 && e <= 600000;
}

function isRejectedCorridorNE(n, e) {
  return isDelawareStatePlaneNE(n, e) && e >= 635000 && e <= 655000;
}

function isGoodDoverNE(n, e) {
  return isDelawareStatePlaneNE(n, e)
    && n >= 390000 && n <= 430000
    && e >= 605000 && e <= 630000;
}

function isSuspectVerticalNE(n, e) {
  return isPolylineCandidateNE(n, e) || isRejectedCorridorNE(n, e);
}

function parseStationFeet(raw) {
  if (raw == null || raw === '') return NaN;
  const s = String(raw).trim().toUpperCase().replace(/,/g, '');
  const plus = s.match(/(\d+)\s*\+\s*(\d+(?:\.\d+)?)/);
  if (plus) return parseFloat(plus[1]) * 100 + parseFloat(plus[2]);
  const n = parseCoordNumber(s);
  if (isFinite(n) && n > 0 && n < 500000) return n;
  return NaN;
}

function parseOffsetFeet(raw) {
  if (raw == null || raw === '') return NaN;
  const s = String(raw).trim().toUpperCase();
  let sign = 1;
  if (/\b(LT|LFT|LEFT)\b/.test(s)) sign = -1;
  const n = parseCoordNumber(s);
  return isFinite(n) ? sign * Math.abs(n) : NaN;
}

function parseStationOffsetFields(b) {
  const so = String(b?.station_offset || '').trim();
  const parts = so.split(/\s*\/\s*/);
  let station = b?.station ? parseStationFeet(b.station) : NaN;
  let offset = b?.offset ? parseOffsetFeet(b.offset) : NaN;
  if (!isFinite(station) && parts[0]) station = parseStationFeet(parts[0]);
  if (!isFinite(offset) && parts[1]) offset = parseOffsetFeet(parts[1]);
  const n = parseCoordNumber(b?.northing);
  const e = parseCoordNumber(b?.easting);

  // GeoSystem profile grid: East = station along alignment, North = perpendicular offset
  if (!isFinite(station) && isProfileGridNE(n, e)) station = e;
  if (!isFinite(offset) && isProfileGridNE(n, e)) offset = n;
  if (!isFinite(station) && isDelawareStatePlaneNE(n, e)) station = n;
  if (!isFinite(offset)) offset = 0;

  return { station, offset, northing: n, easting: e };
}

function parseDirectMapLatLng(b) {
  const lat = parseCoordNumber(b?.map_lat ?? b?.latitude ?? b?.LAT);
  const lng = parseCoordNumber(b?.map_lng ?? b?.longitude ?? b?.LON ?? b?.lng ?? b?.long);
  if (!isFinite(lat) || !isFinite(lng)) return null;
  if (lat > 50000 || Math.abs(lng) > 50000) return null;
  if (lat < 36 || lat > 42 || lng < -77 || lng > -73) return null;
  return { lat, lng };
}

function resolveExplicitBorelogGps(b) {
  const fromMap = parseDirectMapLatLng(b);
  if (fromMap) return fromMap;
  if (hasTrustedBorelogGps(b)) return parseStoredGpsLatLng(b);
  return parseStoredGpsLatLng(b);
}

function hasTrustedBorelogGps(b) {
  const raw = String(b?.gps_coordinates || b?.gps || '').trim();
  if (!raw || /\(state\s*plane\)/i.test(raw)) return false;
  return !!parseStoredGpsLatLng(b);
}

function getPolylineT(frame, b) {
  if (!frame?.tById || !b) return null;
  if (b.id && frame.tById.has(b.id)) return frame.tById.get(b.id);
  const bno = String(b.boring_no || '').trim();
  if (bno && frame.tById.has(bno)) return frame.tById.get(bno);
  return null;
}

function parseStoredGpsLatLng(b) {
  const raw = b?.gps_coordinates || b?.gps || '';
  if (!raw) return null;
  const cleaned = String(raw).replace(/\(.*?\)/g, '').trim();
  const parts = cleaned.split(/[,;\s]+/).map(parseCoordNumber).filter(n => isFinite(n));
  // Legacy mislabeled cache: decimal degrees stored with '(state plane)' suffix
  if (/\(state\s*plane\)/i.test(raw) && parts.length >= 2
      && parts[0] < 50000 && Math.abs(parts[1]) < 50000) {
    return null;
  }
  const parsed = parseGPS(cleaned, true);
  if (!parsed) return null;
  if (parsed.lat > 50000 || parsed.lng > 50000) return null;
  if (parsed.lat < 36 || parsed.lat > 42 || parsed.lng < -77 || parsed.lng > -73) return null;
  return parsed;
}

function borelogProjectContextText(group, projectMeta) {
  const sample = group?.[0] || {};
  const parts = [
    projectMeta?.name,
    projectMeta?.location,
    projectMeta?.county,
    projectMeta?.route,
    projectMeta?.structure,
    projectMeta?.contract,
    sample.projectName,
    sample.projectLocation,
    sample.projectCounty,
    sample.projectRoute,
    sample.projectStructure,
    sample.location,
    sample.contract,
  ];
  const ltId = projectMeta?.labtrak_project_id || sample.labtrakProjectId;
  if (ltId && Array.isArray(allProjects)) {
    const lp = allProjects.find(p => p.id === ltId);
    if (lp) parts.push(lp.description, lp.road, lp.contract, lp.fa_project, lp.name);
  }
  return parts.filter(Boolean).join(' ').toLowerCase();
}

function buildBorelogAlignmentFrame(borings, opts) {
  const goodOnly = opts?.goodOnly;
  const anchors = (borings || []).map(b => {
    const { station, offset, northing, easting } = parseStationOffsetFields(b);
    if (!isDelawareStatePlaneNE(northing, easting)) return null;
    if (goodOnly && !isGoodDoverNE(northing, easting)) return null;
    return { station, offset, northing, easting };
  }).filter(Boolean);

  if (anchors.length < 2) return null;
  anchors.sort((a, b) => a.station - b.station || a.northing - b.northing);
  const a0 = anchors[0];
  const a1 = anchors[anchors.length - 1];
  const dStation = a1.station - a0.station;
  if (!isFinite(dStation) || Math.abs(dStation) < 1) return null;

  const dN = a1.northing - a0.northing;
  const dE = a1.easting - a0.easting;
  const len = Math.hypot(dN, dE) || 1;

  const eastRange = Math.max(...anchors.map(a => a.easting)) - Math.min(...anchors.map(a => a.easting));

  return {
    originN: a0.northing,
    originE: a0.easting,
    originStation: a0.station,
    maxStation: a1.station,
    alongN: dN / dStation,
    alongE: dE / dStation,
    perpN: -dE / len,
    perpE: dN / len,
    constantE: eastRange < 50,
    fromGoodAnchors: !!goodOnly,
  };
}

function buildConnectorPolylineFrame(borings) {
  const candidates = (borings || []).filter(b => {
    const { northing, easting } = parseStationOffsetFields(b);
    return isPolylineCandidateNE(northing, easting);
  });
  if (candidates.length < 2) return null;

  const sorted = [...candidates].sort((a, b) => parseBoringSortKey(a) - parseBoringSortKey(b));
  const tById = new Map();
  sorted.forEach((b, i) => {
    const t = sorted.length > 1 ? i / (sorted.length - 1) : 0.5;
    if (b.id) tById.set(b.id, t);
    const bno = String(b.boring_no || '').trim();
    if (bno) tById.set(bno, t);
  });

  return {
    polyline: true,
    waypoints: CONNECTOR_POLYLINE,
    tById,
    synthetic: true,
  };
}

function pickBorelogAlignmentFrame(group) {
  const polylineFrame = buildConnectorPolylineFrame(group);
  if (polylineFrame) return polylineFrame;
  const goodFrame = buildBorelogAlignmentFrame(group, { goodOnly: true });
  if (goodFrame) return goodFrame;
  const allFrame = buildBorelogAlignmentFrame(group);
  if (allFrame && !allFrame.constantE) return allFrame;
  return allFrame;
}

function statePlaneFromProfile(station, offset, frame) {
  if (!frame || !isFinite(station)) return null;
  const ds = station - frame.originStation;
  const off = isFinite(offset) ? offset : 0;
  const n = frame.originN + ds * frame.alongN + off * frame.perpN;
  const e = frame.originE + ds * frame.alongE + off * frame.perpE;
  return delawareNEToLatLng(n, e) || delawareNEToLatLng(e, n);
}

function borelogDirectNEToMap(northing, easting, b) {
  const n = parseCoordNumber(northing);
  const e = parseCoordNumber(easting);
  if (isDelawareStatePlaneNE(n, e)) {
    const fromNE = delawareNEToLatLng(n, e) || delawareNEToLatLng(e, n);
    if (fromNE) return fromNE;
  }
  if (b) {
    const fromExtract = extractBorelogStatePlaneCoords(b);
    if (fromExtract) return fromExtract;
  }
  return null;
}

function resolveBorelogBoringCoords(b, frame, anchor) {
  if (!b) return null;

  const explicitGps = resolveExplicitBorelogGps(b);
  if (explicitGps) return { ...explicitGps, _src: 'gps' };

  const { station, offset, northing, easting } = parseStationOffsetFields(b);
  const isProfile = isProfileGridNE(northing, easting);
  const polylineCandidate = isPolylineCandidateNE(northing, easting);
  const goodNE = isGoodDoverNE(northing, easting);
  const hasExplicitStation = /\d+\s*\+/.test(String(b.station_offset || ''))
    || String(b.station_offset || '').includes('/');

  const directNE = borelogDirectNEToMap(northing, easting, b);
  if (directNE) return { ...directNE, _src: 'ne' };

  if (polylineCandidate) {
    const t = getPolylineT(frame, b);
    if (frame?.polyline && t != null) {
      const pt = interpolatePolyline(frame.waypoints, t);
      if (pt) return { ...pt, _src: 'polyline' };
    }
  }

  if (frame && isFinite(station) && (frame.synthetic || (frame.fromGoodAnchors && !goodNE))) {
    const fromProfile = statePlaneFromProfile(station, offset, frame);
    if (fromProfile) return { ...fromProfile, _src: frame.synthetic ? 'synthetic' : 'station' };
  }

  if (frame && isFinite(station)) {
    const fromProfile = statePlaneFromProfile(station, offset, frame);
    if (fromProfile && (frame.constantE || hasExplicitStation || isProfile)) {
      return { ...fromProfile, _src: 'station' };
    }
  }
  if (frame && isFinite(station)) {
    const fromProfile = statePlaneFromProfile(station, offset, frame);
    if (fromProfile) return { ...fromProfile, _src: 'station' };
  }
  if (isProfile && frame) {
    const inRange = station >= frame.originStation - 500
      && station <= (frame.maxStation || frame.originStation) + 500;
    if (inRange) {
      const fromGrid = statePlaneFromProfile(easting, northing, frame);
      if (fromGrid) return { ...fromGrid, _src: 'profile' };
    }
  }

  return null;
}

function getBorelogProjectAnchor(group, projectMeta) {
  if (!group?.length) return null;
  const text = borelogProjectContextText(group, projectMeta);

  const anchors = [
    { test: /dover|west\s*dover|kent\s*county|west\s*dover\s*connector|connector/, lat: 39.158, lng: -75.524, radiusM: 12000, minN: 390000, maxN: 430000, minE: 605000, maxE: 630000, minLat: 39.08, maxLat: 39.20, minLng: -75.58, maxLng: -75.48 },
    { test: /wilmington|new\s*castle/, lat: 39.745, lng: -75.547, radiusM: 40000, minN: 420000, maxN: 460000, minE: 600000, maxE: 650000 },
    { test: /georgetown|sussex/, lat: 38.690, lng: -75.386, radiusM: 45000, minN: 360000, maxN: 400000, minE: 620000, maxE: 680000 },
  ];
  for (const a of anchors) {
    if (a.test.test(text)) return a;
  }

  // Fall back to densest cluster of northern Delaware state-plane borings
  const northern = group.map(b => {
    const { northing, easting } = parseStationOffsetFields(b);
    if (!isDelawareStatePlaneNE(northing, easting)) return null;
    const pt = delawareNEToLatLng(northing, easting);
    return pt && northing >= 360000 ? pt : null;
  }).filter(Boolean);
  if (northern.length >= 3) {
    return {
      lat: median(northern.map(c => c.lat)),
      lng: median(northern.map(c => c.lng)),
      radiusM: 40000,
      minN: 360000,
      minLat: 38.9,
    };
  }

  // Even one boring with Dover-range N/E (e.g. S-23) anchors the whole project
  const doverLike = group.map(b => {
    const { northing, easting } = parseStationOffsetFields(b);
    if (!isDelawareStatePlaneNE(northing, easting)) return null;
    if (northing >= 390000 && northing <= 430000 && easting >= 605000 && easting <= 630000) {
      const pt = delawareNEToLatLng(northing, easting);
      return pt ? { pt, northing, easting } : null;
    }
    if (hasTrustedBorelogGps(b)) {
      const gps = parseDirectMapLatLng(b) || parseStoredGpsLatLng(b);
      if (gps && gps.lat >= 38.95 && gps.lat <= 39.35 && gps.lng >= -75.65 && gps.lng <= -75.35) {
        return { pt: gps, northing, easting };
      }
    }
    return null;
  }).filter(Boolean);
  if (doverLike.length >= 1) {
    return {
      lat: median(doverLike.map(c => c.pt.lat)),
      lng: median(doverLike.map(c => c.pt.lng)),
      radiusM: 35000,
      minN: 390000,
      maxN: 430000,
      minE: 605000,
      maxE: 630000,
      minLat: 38.95,
    };
  }

  // Constant wrong easting (~580k) that plots as a vertical line near Dover
  const suspectPts = group.map(b => parseStationOffsetFields(b))
    .filter(p => isSuspectVerticalNE(p.northing, p.easting));
  if (suspectPts.length >= 5) {
    const eastings = suspectPts.map(p => p.easting);
    if (Math.max(...eastings) - Math.min(...eastings) < 100) {
      return {
        lat: 39.144,
        lng: -75.530,
        radiusM: 12000,
        minN: 0,
        maxN: 9999999,
        minE: 605000,
        maxE: 630000,
        minLat: 39.08,
        maxLat: 39.20,
        minLng: -75.58,
        maxLng: -75.48,
      };
    }
  }

  return null;
}

function isPlausibleBorelogCoord(b, coords, anchor) {
  if (!coords) return false;
  if (b?._coordSrc === 'ne' && delawareBoundsOk(coords.lat, coords.lng)) return true;
  if (!anchor) return true;
  if (b?._coordSrc === 'gps') {
    return coords.lat >= 38.4 && coords.lat <= 39.95
      && coords.lng >= -76.05 && coords.lng <= -74.4;
  }
  const { northing, easting } = parseStationOffsetFields(b);
  const aligned = b._coordSrc === 'synthetic' || b._coordSrc === 'station' || b._coordSrc === 'profile' || b._coordSrc === 'polyline';
  if (!aligned) {
    if (isFinite(anchor.minN) && isFinite(northing) && northing < anchor.minN) return false;
    if (isFinite(anchor.maxN) && isFinite(northing) && northing > anchor.maxN) return false;
    if (isFinite(anchor.minE) && isFinite(easting) && easting < anchor.minE) return false;
    if (isFinite(anchor.maxE) && isFinite(easting) && easting > anchor.maxE) return false;
  }
  if (isFinite(anchor.minLat) && coords.lat < anchor.minLat) return false;
  if (isFinite(anchor.maxLat) && coords.lat > anchor.maxLat) return false;
  if (isFinite(anchor.minLng) && coords.lng < anchor.minLng) return false;
  if (isFinite(anchor.maxLng) && coords.lng > anchor.maxLng) return false;
  return coordsDistanceMeters(coords, anchor) <= (anchor.radiusM || 40000);
}

function stripCoordMeta(coords) {
  if (!coords) return null;
  return { lat: coords.lat, lng: coords.lng };
}

function applyBorelogProjectCoords(items) {
  const byProject = {};
  (items || []).forEach(item => {
    if (!item?.project_id) return;
    (byProject[item.project_id] = byProject[item.project_id] || []).push(item);
  });
  Object.values(byProject).forEach(group => {
    const projectMeta = group[0]?._projectMeta || null;
    const anchor = getBorelogProjectAnchor(group, projectMeta);
    const frame = pickBorelogAlignmentFrame(group);
    group.forEach(item => {
      const coords = resolveBorelogBoringCoords(item, frame, anchor);
      item.coords = stripCoordMeta(coords);
      item._coordSrc = coords?._src || '';
    });

    group.forEach(item => {
      if (!item.coords) return;
      if (!isPlausibleBorelogCoord(item, item.coords, anchor)) {
        item.coords = null;
        item._coordSrc = '';
      }
    });

    const spCoords = group.filter(g => g.coords && (g._coordSrc === 'ne' || g._coordSrc === 'station' || g._coordSrc === 'profile' || g._coordSrc === 'synthetic' || g._coordSrc === 'polyline'))
      .map(g => g.coords);
    if (spCoords.length >= 3 && anchor) {
      const med = { lat: median(spCoords.map(c => c.lat)), lng: median(spCoords.map(c => c.lng)) };
      group.forEach(item => {
        if (!item.coords || item._coordSrc === 'gps') return;
        if (item._coordSrc === 'ne' || item._coordSrc === 'station' || item._coordSrc === 'profile' || item._coordSrc === 'synthetic' || item._coordSrc === 'polyline') return;
        if (coordsDistanceMeters(item.coords, med) > 25000) {
          item.coords = null;
        }
      });
    }
  });

  (items || []).forEach(item => {
    if (item?.project_id) return;
    const anchor = getBorelogProjectAnchor([item], item._projectMeta);
    const frame = pickBorelogAlignmentFrame([item]);
    const coords = resolveBorelogBoringCoords(item, frame, anchor);
    item.coords = stripCoordMeta(coords);
    item._coordSrc = coords?._src || '';
    if (item.coords && anchor && !isPlausibleBorelogCoord(item, item.coords, anchor)) {
      item.coords = null;
      item._coordSrc = '';
    }
  });
  return items;
}

function migrateBorelogLocalStorageCoords() {
  return _readBorelogStoreFromIdb().then(async (idb) => {
    if (idb == null) return 0;
    try {
      const raw = idb;
      const borings = raw.borings || {};
    const all = Object.values(borings).filter(b => b?.id);
    if (!all.length) return 0;

    const byProject = {};
    all.forEach(b => { (byProject[b.project_id] = byProject[b.project_id] || []).push(b); });

    let changed = 0;
    const projects = raw.projects || {};
    Object.values(byProject).forEach(group => {
      const proj = projects[group[0]?.project_id] || {};
      const anchor = getBorelogProjectAnchor(group.map(b => ({
        ...b,
        projectName: proj.name || '',
        projectLocation: proj.location || '',
        projectCounty: proj.county || '',
        projectRoute: proj.route || '',
        projectStructure: proj.structure || '',
        labtrakProjectId: proj.labtrak_project_id || '',
      })), {
        name: proj.name || '',
        location: proj.location || '',
        county: proj.county || '',
        route: proj.route || '',
        structure: proj.structure || '',
        contract: proj.contract_no || proj.contract || '',
        labtrak_project_id: proj.labtrak_project_id || '',
      });
      const frame = pickBorelogAlignmentFrame(group);
      group.forEach(b => {
        const resolved = resolveBorelogBoringCoords(b, frame, anchor);
        const coords = stripCoordMeta(resolved);
        if (!coords || !isPlausibleBorelogCoord(b, coords, anchor)) return;
        const gps = `${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)} (state plane)`;
        const before = JSON.stringify([b.map_lat, b.map_lng, b.gps_coordinates]);
        b.map_lat = coords.lat;
        b.map_lng = coords.lng;
        b.gps_coordinates = gps;
        if (before !== JSON.stringify([b.map_lat, b.map_lng, b.gps_coordinates])) changed++;
      });
    });

    if (changed) {
      raw.borings = borings;
      await _writeBorelogKvToIdb(BORELOG_STORE_KEY, raw);
      invalidateBorelogStoreCache();
    }
    return changed;
  } catch (e) {
    console.warn('migrateBorelogLocalStorageCoords:', e);
    return 0;
  }
  }).catch(() => 0);
}

function sanitizeBorelogContract(raw) {
  if (!raw) return '';
  return String(raw).split('$')[0].trim();
}

function normalizeBorelogMapBoring(row, projectMeta) {
  const fields = parseBorelogHeaderData(row);
  const meta = projectMeta || {};
  const boring = {
    id: row.id,
    project_id: row.project_id || '',
    boring_no: row.boring_no || fields.boring_no || '',
    location: fields.location || '',
    station_offset: fields.station_offset || '',
    station: fields.station || '',
    offset: fields.offset || '',
    northing: fields.northing || '',
    easting: fields.easting || '',
    gps_coordinates: fields.gps_coordinates || '',
    map_lat: fields.map_lat || '',
    map_lng: fields.map_lng || '',
    surface_elev: fields.surface_elev || '',
    reference: fields.reference || '',
    contractor: fields.contractor || '',
    rig: fields.rig || '',
    driller: fields.driller || '',
    logged_by: fields.logged_by || '',
    supervisor: fields.supervisor || '',
    remarks: fields.remarks || '',
    date_started: fields.date_started || '',
    date_completed: fields.date_completed || '',
    contract: sanitizeBorelogContract(meta.contract || meta.contract_no || row.contract || ''),
    projectName: meta.name || row.projectName || '',
    projectLocation: meta.location || row.projectLocation || '',
    projectCounty: meta.county || '',
    projectRoute: meta.route || '',
    projectStructure: meta.structure || '',
    labtrakProjectId: meta.labtrak_project_id || '',
  };
  const ne = extractBorelogStatePlaneValues(boring);
  if (isFinite(ne.northing) && ne.northing > 50000) boring.northing = String(ne.northing);
  if (isFinite(ne.easting) && ne.easting > 50000) boring.easting = String(ne.easting);
  return {
    ...boring,
    coords: null,
    _sourceRow: row,
    _projectMeta: {
      name: meta.name || '',
      location: meta.location || '',
      county: meta.county || '',
      route: meta.route || '',
      structure: meta.structure || '',
      contract: meta.contract || meta.contract_no || '',
      labtrak_project_id: meta.labtrak_project_id || '',
    },
  };
}

function finalizeBorelogMapBorings(items) {
  return applyBorelogProjectCoords(items).filter(item => !!item.coords);
}

async function collectBorelogBoringsFromLocal(contract) {
  const out = [];
  const pendingDel = await getBorelogDeletedSets();
  try {
    const raw = await getAuthoritativeBorelogStore();
    await pruneBorelogStoreOrphans(raw);
    const projects = raw.projects || {};
    const borings = raw.borings || {};
    const contractLower = (contract || '').trim().toLowerCase();
    Object.values(borings).forEach(b => {
      if (!b?.id || isBorelogMapBoringDeleted(b.id, pendingDel)) return;
      if (!b.project_id || !projects[b.project_id]) return;
      if (pendingDel.borelog_projects.has(b.project_id)) return;
      const p = projects[b.project_id] || {};
      const pContract = (p.contract_no || p.contract || '').trim().toLowerCase();
      if (contractLower && pContract && pContract !== contractLower) return;
      const item = normalizeBorelogMapBoring(
        { id: b.id, project_id: b.project_id, boring_no: b.boring_no, header_data: b },
        {
          contract: sanitizeBorelogContract(p.contract_no || p.contract || ''),
          contract_no: p.contract_no || p.contract || '',
          name: p.name || '',
          location: p.location || '',
          county: p.county || '',
          route: p.route || '',
          structure: p.structure || '',
          labtrak_project_id: p.labtrak_project_id || '',
        }
      );
      if (item) out.push(item);
    });
  } catch (e) { console.warn('borelog local cache:', e); }
  return out;
}

async function fetchBorelogBoringsForContract(contract) {
  await purgeStaleBorelogMapGhosts();
  await migrateBorelogLocalStorageCoords();
  const raw = await getAuthoritativeBorelogStore();
  if (!Object.keys(raw.borings || {}).length) return [];
  const items = await collectBorelogBoringsFromLocal(contract);
  return finalizeBorelogMapBorings(items);
}

async function fetchAllBorelogMapBorings() {
  return fetchBorelogBoringsForContract(null);
}

function getBorelogMapSampleSummary(boringId) {
  if (!boringId) return null;
  try {
    const raw = readBorelogStoreSync();
    const samples = Object.values(raw.samples || {}).filter(s => s.boring_id === boringId);
    if (!samples.length) return { count: 0, depthRange: '', maxDepth: null };
    const depthsFrom = samples.map(s => parseFloat(s.depth_from)).filter(n => isFinite(n));
    const depthsTo = samples.map(s => parseFloat(s.depth_to)).filter(n => isFinite(n));
    const minD = depthsFrom.length ? Math.min(...depthsFrom) : null;
    const maxD = depthsTo.length ? Math.max(...depthsTo) : (depthsFrom.length ? Math.max(...depthsFrom) : null);
    const depthRange = minD != null && maxD != null ? `${minD}–${maxD} ft` : '';
    return { count: samples.length, depthRange, maxDepth: maxD };
  } catch (e) {
    return null;
  }
}

function buildBorelogMapPopup(b) {
  if (b?.id) {
    window._borelogMapById = window._borelogMapById || {};
    window._borelogMapById[b.id] = b;
  }
  const gps = b.coords
    ? `${b.coords.lat.toFixed(6)}, ${b.coords.lng.toFixed(6)}${/\(state\s*plane\)/i.test(b.gps_coordinates || '') ? ' (state plane)' : ''}`
    : (b.gps_coordinates || '');
  const ne = (b.northing || b.easting)
    ? [b.northing, b.easting].filter(Boolean).join(' / ')
    : '';
  const sampleInfo = getBorelogMapSampleSummary(b.id);
  const sampleLine = sampleInfo
    ? (sampleInfo.count
      ? `${sampleInfo.count} sample${sampleInfo.count === 1 ? '' : 's'}${sampleInfo.depthRange ? ' · ' + sampleInfo.depthRange : ''}`
      : 'No samples in local BoreLog cache')
    : '';
  const openBtn = b.id
    ? `<div class="map-popup-action"><button type="button" onclick="openBoreLogFromMapId('${mapEscHtml(b.id)}')">Open in BoreLog →</button></div>`
    : '';
  return `
    <div class="map-popup-title">Boring ${mapEscHtml(b.boring_no || '—')}</div>
    ${mapPopupRow('Layer', 'BoreLog')}
    ${mapPopupRow('Contract', b.contract)}
    ${mapPopupRow('Project', b.projectName)}
    <div class="map-popup-section">
      <div class="map-popup-section-title">Location</div>
      ${mapPopupRow('Location', b.location)}
      ${mapPopupRow('Station / Offset', b.station_offset)}
      ${mapPopupRow('GPS', gps)}
      ${ne ? mapPopupRow('N / E', ne) : ''}
      ${mapPopupRow('Surface Elev.', b.surface_elev)}
      ${mapPopupRow('Reference', b.reference)}
    </div>
    <div class="map-popup-section">
      <div class="map-popup-section-title">Field crew</div>
      ${mapPopupRow('Contractor', b.contractor)}
      ${mapPopupRow('Rig', b.rig)}
      ${mapPopupRow('Driller', b.driller)}
      ${mapPopupRow('Logged by', b.logged_by)}
      ${mapPopupRow('Supervisor', b.supervisor)}
    </div>
    <div class="map-popup-section">
      <div class="map-popup-section-title">Schedule</div>
      ${mapPopupRow('Started', b.date_started)}
      ${mapPopupRow('Completed', b.date_completed)}
      ${sampleLine ? mapPopupRow('Samples', sampleLine) : ''}
      ${b.remarks ? mapPopupRow('Remarks', b.remarks) : ''}
    </div>
    ${openBtn}
  `;
}

function formatCoreGPS(lat, lng, accuracyM) {
  const base = lat.toFixed(6) + ', ' + lng.toFixed(6);
  return accuracyM != null && !isNaN(accuracyM)
    ? base + ' (±' + Math.round(accuracyM) + 'm)'
    : base;
}

function createMapPopup(html, opts) {
  const extra = opts || {};
  const popup = L.popup({
    className: 'labtrak-map-popup',
    maxWidth: 320,
    minWidth: 280,
    closeButton: extra.closeButton !== false,
    autoPan: true,
    autoClose: false,
    closeOnClick: false,
    offset: L.point(0, -18),
  });
  popup.setContent(html);
  return popup;
}

function closeAllMapPopups(markers, exceptMarker) {
  (markers || []).forEach(m => {
    if (!m || m === exceptMarker) return;
    const popup = m.getPopup();
    if (popup && popup.isOpen()) m.togglePopup();
  });
}

function mountMapPopupInLayer(popup, layerEl) {
  if (!popup || !layerEl) return;
  if (typeof L !== 'undefined' && popup instanceof L.Popup) return;
  const move = () => {
    const el = popup.getElement();
    if (el && el.parentNode !== layerEl) layerEl.appendChild(el);
  };
  if (!popup._labtrakLayerMounted) {
    popup._labtrakLayerMounted = true;
    popup.on('open', move);
  }
  if (popup.isOpen()) move();
}

function wireMapMarkerPopup(marker, options) {
  const el = marker.getElement();
  if (!el || el._labtrakPopupWired) return;
  el._labtrakPopupWired = true;
  const popup = marker.getPopup();
  if (!popup) return;
  const getSiblings = options?.getSiblings;
  const popupLayer = options?.popupLayer;

  mountMapPopupInLayer(popup, popupLayer);

  const openPopup = (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const siblings = typeof getSiblings === 'function' ? getSiblings() : [];
    closeAllMapPopups(siblings, marker);
    marker.togglePopup();
    if (popup.isOpen()) mountMapPopupInLayer(popup, popupLayer);
  };

  el.addEventListener('click', openPopup, true);
  el.addEventListener('touchend', (e) => {
    e.preventDefault();
    openPopup(e);
  }, { passive: false, capture: true });
}

const MAP_PIN_STYLE_KEY = 'labtrak_map_pin_styles';
const MAP_PIN_SHAPES = [
  { id: 'circle', label: 'Circle' },
  { id: 'ring', label: 'Ring' },
  { id: 'target', label: 'Target' },
  { id: 'bullseye', label: 'Bullseye' },
  { id: 'cross', label: 'Cross' },
  { id: 'square', label: 'Square' },
  { id: 'square-ring', label: 'Square ring' },
  { id: 'diamond', label: 'Diamond' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'hex', label: 'Hexagon' },
  { id: 'star', label: 'Star' },
  { id: 'pin', label: 'Pin' },
];

function mapPinSafeColor(color) {
  return /^#[0-9a-fA-F]{6}$/.test(color || '') ? color : '#94a3b8';
}

function mapSymbolToShape(symbol) {
  if (symbol === '■') return 'square';
  if (symbol === '◇' || symbol === '◆') return 'diamond';
  if (symbol === '▲' || symbol === '△') return 'triangle';
  if (symbol === '⊕' || symbol === '◎') return 'ring';
  return 'circle';
}

function mapPinShapeMarkup(shape, color, px) {
  const size = px || 22;
  const c = mapPinSafeColor(color);
  const stroke = 'rgba(8,12,20,0.45)';
  let body = '';
  if (shape === 'square') {
    body = `<rect x="5.5" y="5.5" width="13" height="13" rx="1.6" fill="${c}" stroke="${stroke}" stroke-width="1"/>`;
  } else if (shape === 'square-ring') {
    body = `<rect x="5" y="5" width="14" height="14" rx="1.4" fill="none" stroke="${c}" stroke-width="2.1"/>`;
  } else if (shape === 'diamond') {
    body = `<polygon points="12,3.5 20.5,12 12,20.5 3.5,12" fill="${c}" stroke="${stroke}" stroke-width="1"/>`;
  } else if (shape === 'triangle') {
    body = `<polygon points="12,3.5 21,20 3,20" fill="${c}" stroke="${stroke}" stroke-width="1" stroke-linejoin="round"/>`;
  } else if (shape === 'hex') {
    body = `<polygon points="12,3 19.6,7.4 19.6,16.6 12,21 4.4,16.6 4.4,7.4" fill="${c}" stroke="${stroke}" stroke-width="1"/>`;
  } else if (shape === 'star') {
    body = `<polygon points="12,2.4 14.7,8.8 21.6,9.2 16.3,13.6 18.2,20.4 12,16.6 5.8,20.4 7.7,13.6 2.4,9.2 9.3,8.8" fill="${c}" stroke="${stroke}" stroke-width="0.6"/>`;
  } else if (shape === 'pin') {
    body = `<path d="M12 2.2c-3.4 0-6 2.7-6 6.1 0 4.4 6 11.5 6 11.5s6-7.1 6-11.5c0-3.4-2.6-6.1-6-6.1z" fill="${c}" stroke="${stroke}" stroke-width="1"/><circle cx="12" cy="8.2" r="2.1" fill="rgba(255,255,255,0.9)"/>`;
  } else if (shape === 'ring') {
    body = `<circle cx="12" cy="12" r="6.2" fill="none" stroke="${c}" stroke-width="2.4"/><circle cx="12" cy="12" r="2" fill="${c}"/>`;
  } else if (shape === 'target') {
    body = `<circle cx="12" cy="12" r="6.6" fill="none" stroke="${c}" stroke-width="1.35"/>` +
      `<line x1="12" y1="1.6" x2="12" y2="6.4" stroke="${c}" stroke-width="1.45" stroke-linecap="square"/>` +
      `<line x1="12" y1="17.6" x2="12" y2="22.4" stroke="${c}" stroke-width="1.45" stroke-linecap="square"/>` +
      `<line x1="1.6" y1="12" x2="6.4" y2="12" stroke="${c}" stroke-width="1.45" stroke-linecap="square"/>` +
      `<line x1="17.6" y1="12" x2="22.4" y2="12" stroke="${c}" stroke-width="1.45" stroke-linecap="square"/>` +
      `<circle cx="12" cy="12" r="1.7" fill="${c}"/>`;
  } else if (shape === 'bullseye') {
    body = `<circle cx="12" cy="12" r="8" fill="none" stroke="${c}" stroke-width="1.35"/>` +
      `<circle cx="12" cy="12" r="4.7" fill="none" stroke="${c}" stroke-width="1.35"/>` +
      `<circle cx="12" cy="12" r="1.6" fill="${c}"/>`;
  } else if (shape === 'cross') {
    body = `<line x1="12" y1="3" x2="12" y2="21" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/>` +
      `<line x1="3" y1="12" x2="21" y2="12" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/>`;
  } else {
    body = `<circle cx="12" cy="12" r="6.4" fill="${c}" stroke="${stroke}" stroke-width="1"/>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}

function mapPinStylesLoad() {
  try {
    const raw = JSON.parse(localStorage.getItem(MAP_PIN_STYLE_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch (e) { return {}; }
}

const MAP_PIN_RESULT_LAYERS = { field_sample: true, other_field: true, aggregate: true, density: true, concrete: true };

function mapPinLayerDef(layer) {
  if (typeof LAB_MAP_LAYER_DEFS !== 'undefined' && LAB_MAP_LAYER_DEFS[layer]) return LAB_MAP_LAYER_DEFS[layer];
  if (typeof MAPTRAK_LAYER_DEFS !== 'undefined' && MAPTRAK_LAYER_DEFS[layer]) return MAPTRAK_LAYER_DEFS[layer];
  return { label: layer, color: '#94a3b8', shape: 'circle', symbol: '●' };
}

function mapPinLayerKnown(layer) {
  return !!((typeof LAB_MAP_LAYER_DEFS !== 'undefined' && LAB_MAP_LAYER_DEFS[layer]) ||
    (typeof MAPTRAK_LAYER_DEFS !== 'undefined' && MAPTRAK_LAYER_DEFS[layer]));
}
const MAP_PIN_PASS_COLOR = '#34d399';
const MAP_PIN_FAIL_COLOR = '#f87171';

function mapPinStyle(layer) {
  const def = mapPinLayerDef(layer);
  const saved = mapPinStylesLoad()[layer] || {};
  const shape = MAP_PIN_SHAPES.some(s => s.id === saved.shape) ? saved.shape : (def.shape || mapSymbolToShape(def.symbol));
  const style = { label: def.label, symbol: def.symbol, shape, color: mapPinSafeColor(saved.color || def.color) };
  if (MAP_PIN_RESULT_LAYERS[layer]) {
    style.passColor = mapPinSafeColor(saved.passColor || MAP_PIN_PASS_COLOR);
    style.failColor = mapPinSafeColor(saved.failColor || MAP_PIN_FAIL_COLOR);
  }
  return style;
}

function mapPinColorForResult(layer, verdict) {
  const style = mapPinStyle(layer);
  if (verdict === 'pass' && style.passColor) return style.passColor;
  if (verdict === 'fail' && style.failColor) return style.failColor;
  return style.color;
}

function mapDensityCompactionPct(sample) {
  if (!sample?.nuclear_data) return null;
  try {
    const nuc = typeof sample.nuclear_data === 'string' ? JSON.parse(sample.nuclear_data) : sample.nuclear_data;
    const fn = k => parseFloat(nuc[k]) || 0;
    const ddArr = [fn('dd1'), fn('dd2'), fn('dd3')].filter(v => v > 0);
    const C = ddArr.length ? ddArr.reduce((a, b) => a + b, 0) / ddArr.length : 0;
    const U = fn('U');
    if (!(C > 0 && U > 0)) return null;
    return (C / U) * 100;
  } catch (e) { return null; }
}

function mapSamplePinVerdict(sample, layer) {
  if (!sample) return null;
  if (layer === 'density') {
    const pct = mapDensityCompactionPct(sample);
    if (pct != null) return pct >= 95 ? 'pass' : 'fail';
  }
  if (typeof sampleReportConforms !== 'function') return null;
  const judged = sampleReportConforms(sample);
  if (judged === true) return 'pass';
  if (judged === false) return 'fail';
  return null;
}

// Concrete acceptance is the oldest break on the set (usually 28-day).
// A low 7-day break does not color the pin. A low result at the final age does.
function mapConcreteBreakResult(set) {
  const required = Number(set && set.requiredFc);
  const cylinders = Array.isArray(set && set.cylinders) ? set.cylinders : [];
  const ages = cylinders.map(c => Number(c.breakAge)).filter(n => n > 0);
  if (!(required > 0) || !ages.length) return { verdict: null, finalAge: null };
  const finalAge = Math.max.apply(null, ages);
  const finals = cylinders.filter(c => Number(c.breakAge) === finalAge);
  const broken = finals.filter(c => c && c.status === 'broken' && Number(c.strength) > 0);
  if (broken.some(c => Number(c.strength) < required)) return { verdict: 'fail', finalAge };
  if (broken.length > 0 && broken.length === finals.length) return { verdict: 'pass', finalAge };
  return { verdict: null, finalAge };
}

function mapConcreteResultLabel(set) {
  const result = mapConcreteBreakResult(set);
  if (!result.finalAge) return '';
  if (result.verdict === 'pass') return result.finalAge + '-day passed';
  if (result.verdict === 'fail') return result.finalAge + '-day failed';
  return 'Waiting on ' + result.finalAge + '-day break';
}

function mapRecordPinVerdict(layer, record) {
  if (layer === 'concrete') return mapConcreteBreakResult(record && (record._set || record)).verdict;
  if (layer === 'field_sample' || layer === 'density') return mapSamplePinVerdict(record, layer);
  return null;
}

function renderProjectMapLegend() {
  const el = document.getElementById('projectMapLegend');
  if (!el || typeof LAB_MAP_LAYER_DEFS === 'undefined') return;
  const rows = Object.keys(LAB_MAP_LAYER_DEFS).map(key => {
    const style = mapPinStyle(key);
    const results = style.passColor
      ? `<div class="map-legend-results"><span>${mapPinShapeMarkup(style.shape, style.passColor, 12)} Pass</span><span>${mapPinShapeMarkup(style.shape, style.failColor, 12)} Fail</span></div>`
      : '';
    return `<div class="map-legend-item">${mapPinShapeMarkup(style.shape, style.color, 16)}<span>${mapRoadEscape(style.label)}</span></div>${results}`;
  }).join('');
  el.innerHTML = `<div class="labtrak-map-key-title">Key</div>${rows}`;
}

function addLabTrakMapMarker(map, options) {
  const {
    coords, color, symbol, shape, isActive, dimmed, popupHtml, popupOpts,
    getSiblings, popupLayer, pinKey,
  } = options;
  const pinShape = MAP_PIN_SHAPES.some(s => s.id === shape) ? shape : mapSymbolToShape(symbol);
  const el = createMarkerEl(color, pinShape, !!isActive, !!dimmed);
  const isDropPin = pinShape === 'pin';
  const width = isDropPin ? 24 : 28;
  const height = isDropPin ? 30 : 28;
  const marker = L.marker([coords.lat, coords.lng], {
    icon: labTrakPinIcon(el, width, height, isDropPin ? [width / 2, height] : [width / 2, height / 2]),
    keyboard: false,
    riseOnHover: true,
  });
  marker.bindPopup(createMapPopup(popupHtml, popupOpts));
  marker.addTo(map);
  marker._pinKey = pinKey || '';
  wireMapMarkerPopup(marker, { getSiblings, popupLayer });
  return marker;
}

function setupMapPopupDismiss(map, getMarkers) {
  if (!map || map._labtrakPopupDismiss) return;
  map._labtrakPopupDismiss = true;
  map.on('click', (e) => {
    const t = e.originalEvent?.target;
    if (t?.closest?.('.labtrak-pin') || t?.closest?.('.leaflet-marker-icon') || t?.closest?.('.leaflet-popup') || t?.closest?.('.mapboxgl-marker') || t?.closest?.('.mapboxgl-popup')) return;
    closeAllMapPopups(typeof getMarkers === 'function' ? getMarkers() : []);
  });
}

function createMarkerEl(color, shape, isActive, dimmed) {
  const pinShape = MAP_PIN_SHAPES.some(s => s.id === shape) ? shape : mapSymbolToShape(shape);
  const safe = mapPinSafeColor(color);
  const wrap = document.createElement('div');
  wrap.className = 'labtrak-pin';
  wrap.style.cssText = `
    width: ${pinShape === 'pin' ? 24 : 28}px;
    height: ${pinShape === 'pin' ? 30 : 28}px;
    display: flex; align-items: center; justify-content: center;
    cursor: pointer;
    ${dimmed ? 'opacity:0.28;' : ''}
  `;
  if (pinShape === 'pin') wrap.dataset.anchor = 'bottom';
  if (dimmed) wrap.dataset.dimmed = '1';
  const glyph = document.createElement('div');
  glyph.className = 'labtrak-pin-glyph';
  if (isActive && !dimmed) {
    const ring = document.createElement('div');
    ring.className = 'labtrak-pin-ring';
    ring.style.color = safe;
    ring.style.borderColor = safe;
    glyph.appendChild(ring);
  }
  const holder = document.createElement('div');
  holder.innerHTML = mapPinShapeMarkup(pinShape, safe, pinShape === 'pin' ? 24 : 22);
  const svg = holder.firstElementChild;
  svg.style.cssText = 'position:relative;z-index:2;display:block;filter:drop-shadow(0 1px 1px rgba(0,0,0,0.35));transition:transform 0.15s;';
  glyph.appendChild(svg);
  wrap.appendChild(glyph);
  wrap.addEventListener('mouseenter', () => { svg.style.transform = 'scale(1.12)'; });
  wrap.addEventListener('mouseleave', () => { svg.style.transform = 'scale(1)'; });
  return wrap;
}

// ══════════════════════════════════════════════
// LABTRAK ADMIN MAP — all program coordinates
// ══════════════════════════════════════════════
let labMap = null;
let labMapMarkers = [];
let labMapLayers = { field_sample: true, density: true, core_drill: true, concrete: true };
let labMapStore = { field_sample: [], density: [], core_drill: [], concrete: [] };
let labMapContractFilter = '';
let labMapDraw = null;
let labMapAreaRing = null;
let labMapAreaMatchKeys = null;
let labMapAreaMatches = [];

const LAB_MAP_LAYER_DEFS = {
  field_sample: { label: 'Field Sample', color: '#fbbf24', symbol: '●', shape: 'circle' },
  density:      { label: 'Density',      color: '#fbbf24', symbol: '⊕', shape: 'ring' },
  core_drill:   { label: 'Core Drill',   color: '#a855f7', symbol: '◇', shape: 'diamond' },
  concrete:     { label: 'Concrete',     color: '#60a5fa', symbol: '■', shape: 'square' },
};
const MAPTRAK_LAYER_DEFS = {
  aggregate:  { label: 'Aggregate',    color: '#f97316', symbol: '⬡', shape: 'hex' },
  borelog:    { label: 'Soil Boring',  color: '#14b8a6', symbol: '▲', shape: 'pin' },
  other_field:{ label: 'Field Sample', color: '#94a3b8', symbol: '◎', shape: 'target' },
};
const MAPTRAK_LAYER_ROWS = [
  { key: 'field_sample', label: 'Soil' },
  { key: 'aggregate', label: 'Aggregate' },
  { key: 'concrete', label: 'Concrete' },
  { key: 'borelog', label: 'Soil Boring' },
  { key: 'other_field', label: 'Field Sample' },
  { key: 'density', label: 'Density' },
  { key: 'core_drill', label: 'Core Drill' },
];
let labMapPinEditorLayer = '';

function isLabMapAdmin() {
  return currentUser?.role === 'admin';
}

function labMapClassifySample(s) {
  if (!s?.gps_coordinates || s.deleted_at) return null;
  if (s.record_kind === 'density_test' || s.sample_type === 'density_test' ||
      s.sample_type === 'nuclear_placeholder' || s.sample_type === 'aggregate_placeholder' ||
      s.nuclear_data || s.density_data) return 'density';
  if (typeof isSoilLabSample === 'function' && isSoilLabSample(s)) return 'field_sample';
  if (s.sample_type === 'Field Control' || s.record_kind === 'lab_sample' || s.record_kind === 'linked') return 'field_sample';
  return null;
}

function labMapSampleStatus(s) {
  let color = '#fbbf24';
  let statusLabel = 'Pending';
  let isActive = true;
  if (s.status === 'complete') {
    isActive = false;
    const verdict = sampleReportConforms(s);
    if (verdict === false) {
      color = '#f87171'; statusLabel = 'Rejected';
    } else if (verdict === true) {
      color = '#34d399'; statusLabel = 'Approved';
    } else {
      color = '#34d399'; statusLabel = 'Complete';
    }
  }
  return { color, statusLabel, isActive };
}

function labMapBuildSamplePopup(s, layer) {
  const { color, statusLabel } = labMapSampleStatus(s);
  let nucHtml = '';
  if (layer === 'density' && s.nuclear_data) {
    try {
      const nuc = typeof s.nuclear_data === 'string' ? JSON.parse(s.nuclear_data) : s.nuclear_data;
      const fn = k => parseFloat(nuc[k]) || 0;
      const ddArr = [fn('dd1'), fn('dd2'), fn('dd3')].filter(v => v > 0);
      const C = ddArr.length ? ddArr.reduce((a, b) => a + b, 0) / ddArr.length : 0;
      const U = fn('U');
      const V = C > 0 && U > 0 ? (C / U * 100).toFixed(1) : null;
      if (V) {
        const cls = parseFloat(V) >= 95 ? 'map-popup-pass' : 'map-popup-fail';
        nucHtml = `<div class="map-popup-row"><span class="map-popup-label">% Compaction:</span><span class="${cls}">${V}%</span></div>`;
      }
    } catch (e) { /* skip */ }
  }
  const layerLabel = LAB_MAP_LAYER_DEFS[layer]?.label || layer;
  return `
    <div class="map-popup-title">${s.test_no || '—'}</div>
    <div class="map-popup-row"><span class="map-popup-label">Layer:</span><span class="map-popup-val">${layerLabel}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Type:</span><span class="map-popup-val">${(s.test_category || 'soil').toUpperCase()}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Contract:</span><span class="map-popup-val">${s.contract || '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Material:</span><span class="map-popup-val">${s.material_type || '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Location:</span><span class="map-popup-val">${s.location || '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Date:</span><span class="map-popup-val">${s.date_sampled ? mapEscHtml(labtrakFormatDate(s.date_sampled)) : '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Status:</span><span class="${color === '#34d399' ? 'map-popup-pass' : color === '#f87171' ? 'map-popup-fail' : 'map-popup-pend'}">${statusLabel}</span></div>
    ${nucHtml}
    ${mapSampleOpenButton(s)}
  `;
}

function labMapBuildCorePopup(c) {
  const thumb = c.photo_data?.thumb || c.photo_data?.dataUrl || '';
  const thumbHtml = thumb
    ? `<img src="${thumb}" style="width:100%;max-height:80px;object-fit:cover;border-radius:4px;margin-top:6px;" alt="core photo">`
    : '';
  return `
    <div class="map-popup-title">Core ${c.core_no || '—'}</div>
    <div class="map-popup-row"><span class="map-popup-label">Layer:</span><span class="map-popup-val">Core Drill</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Test:</span><span class="map-popup-val">${c.test_no || '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Contract:</span><span class="map-popup-val">${c.contract || '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Pavement:</span><span class="map-popup-val">${c.layer_type || '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Thickness:</span><span class="map-popup-val">${c.thickness_in != null ? c.thickness_in + ' in' : '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Station:</span><span class="map-popup-val">${c.station || '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Lane:</span><span class="map-popup-val">${c.lane || '—'}</span></div>
    ${thumbHtml}
  `;
}

function labMapBuildConcretePopup(set) {
  const result = mapConcreteResultLabel(set);
  const verdict = mapConcreteBreakResult(set).verdict;
  const resultCls = verdict === 'pass' ? 'map-popup-pass' : verdict === 'fail' ? 'map-popup-fail' : 'map-popup-pend';
  return `
    <div class="map-popup-title">${set.id || '—'}</div>
    <div class="map-popup-row"><span class="map-popup-label">Layer:</span><span class="map-popup-val">Concrete</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Contract:</span><span class="map-popup-val">${set.contract || '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Mix Design:</span><span class="map-popup-val">${set.mixDesign || '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Location:</span><span class="map-popup-val">${set.pourLocation || '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Cast:</span><span class="map-popup-val">${set.castDate ? mapEscHtml(labtrakFormatDate(set.castDate)) : '—'}</span></div>
    <div class="map-popup-row"><span class="map-popup-label">Req. f'c:</span><span class="map-popup-val">${set.requiredFc || '—'} PSI</span></div>
    ${result ? `<div class="map-popup-row"><span class="map-popup-label">Result:</span><span class="${resultCls}">${mapEscHtml(result)}</span></div>` : ''}
  `;
}

function labMapClearMarkers() {
  labMapMarkers.forEach(m => m.remove());
  labMapMarkers = [];
}

function labMapRecordContract(layer, record) {
  if (!record) return '';
  if (layer === 'concrete') {
    const set = record._set || record;
    return String(set.contract || record.contract || '').trim();
  }
  return String(record.contract || record._set?.contract || '').trim();
}

function labMapContractMatch(layer, record) {
  if (!labMapContractFilter) return true;
  return mapContractNorm(labMapRecordContract(layer, record)) === mapContractNorm(labMapContractFilter);
}

function labMapCompareContracts(a, b) {
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

function labMapFillContractFilter() {
  const sel = document.getElementById('labMapContractFilter');
  if (!sel) return;
  const seen = new Set();
  const contracts = [];
  const add = (raw) => {
    const label = String(raw || '').trim();
    const key = mapContractNorm(label);
    if (!key || seen.has(key)) return;
    seen.add(key);
    contracts.push(label);
  };
  labMapEnumerateItems({ ignoreContract: true }).forEach(item => add(labMapRecordContract(item.layer, item.record)));
  contracts.sort(labMapCompareContracts);
  if (labMapContractFilter && !contracts.some(c => mapContractNorm(c) === mapContractNorm(labMapContractFilter))) {
    labMapContractFilter = '';
  }
  const selected = contracts.find(c => mapContractNorm(c) === mapContractNorm(labMapContractFilter)) || '';
  labMapContractFilter = selected;
  sel.innerHTML = '<option value="">All contracts</option>' +
    contracts.map(c => '<option value="' + mapRoadEscape(c) + '">' + mapRoadEscape(c) + '</option>').join('');
  sel.value = selected;
}

function labMapSetContractFilter(value) {
  labMapContractFilter = String(value || '').trim();
  mapSearchClear('lab');
  const pinSearch = document.getElementById('labMapPinSearch');
  if (pinSearch) pinSearch.value = '';
  hideMapPinSearchResults('lab');
  labMapRenderLayerPanel();
  labMapPlotMarkers(false);
}

function labMapRenderLayerPanel() {
  const list = document.getElementById('labMapLayerList');
  if (!list) return;
  const counts = {};
  labMapEnumerateItems().forEach(item => { counts[item.layer] = (counts[item.layer] || 0) + 1; });
  list.innerHTML = Object.entries(LAB_MAP_LAYER_DEFS).map(([key, def]) => {
    const on = labMapLayers[key] !== false;
    const count = counts[key] || 0;
    const style = mapPinStyle(key);
    const editing = labMapPinEditorLayer === key;
    const shapes = MAP_PIN_SHAPES.map(s => {
      return `<button type="button" class="labmap-pin-shape ${style.shape === s.id ? 'on' : ''}" title="${s.label}" aria-label="${s.label}" onclick="labMapSetPinStyle('${key}', { shape: '${s.id}' })">${mapPinShapeMarkup(s.id, style.color, 18)}</button>`;
    }).join('');
    const results = style.passColor
      ? `<div class="labmap-layer-results"><span>${mapPinShapeMarkup(style.shape, style.passColor, 12)} Pass</span><span>${mapPinShapeMarkup(style.shape, style.failColor, 12)} Fail</span></div>`
      : '';
    const resultPickers = style.passColor ? `
        <div class="labmap-pin-editor-row">
          <label for="labMapPinPass-${key}">Pass</label>
          <input id="labMapPinPass-${key}" type="color" value="${style.passColor}" onchange="labMapSetPinStyle('${key}', { passColor: this.value })">
        </div>
        <div class="labmap-pin-editor-row">
          <label for="labMapPinFail-${key}">Fail</label>
          <input id="labMapPinFail-${key}" type="color" value="${style.failColor}" onchange="labMapSetPinStyle('${key}', { failColor: this.value })">
        </div>` : '';
    return `<div class="labmap-layer-row">
      <div class="labmap-layer-main">
        <button type="button" class="labmap-layer-btn ${on ? 'active' : 'off'}" onclick="labMapToggleLayer('${key}')">
          <span class="labmap-layer-swatch">${mapPinShapeMarkup(style.shape, style.color, 18)}</span>
          <span class="labmap-layer-meta">
            <div class="labmap-layer-name">${def.label}</div>
            <div class="labmap-layer-count">${count} pin${count === 1 ? '' : 's'}</div>
            ${results}
          </span>
        </button>
        <button type="button" class="labmap-layer-edit ${editing ? 'open' : ''}" aria-expanded="${editing ? 'true' : 'false'}" onclick="labMapTogglePinEditor('${key}')">Style</button>
      </div>
      <div class="labmap-pin-editor" ${editing ? '' : 'hidden'}>
        <div class="labmap-pin-editor-row">
          <label for="labMapPinColor-${key}">${style.passColor ? 'Pending' : 'Color'}</label>
          <input id="labMapPinColor-${key}" type="color" value="${style.color}" onchange="labMapSetPinStyle('${key}', { color: this.value })">
        </div>
        ${resultPickers}
        <div class="labmap-pin-shapes">${shapes}</div>
        <button type="button" class="labmap-pin-reset" onclick="labMapResetPinStyle('${key}')">Reset</button>
      </div>
    </div>`;
  }).join('');
}

function labMapTogglePinEditor(layer) {
  labMapPinEditorLayer = labMapPinEditorLayer === layer ? '' : layer;
  labMapRenderLayerPanel();
}

function labMapSetPinStyle(layer, patch) {
  if (!mapPinLayerKnown(layer)) return;
  const cur = mapPinStyle(layer);
  const next = {
    color: mapPinSafeColor(patch.color != null ? patch.color : cur.color),
    shape: MAP_PIN_SHAPES.some(s => s.id === patch.shape) ? patch.shape : cur.shape,
  };
  if (cur.passColor) {
    next.passColor = mapPinSafeColor(patch.passColor != null ? patch.passColor : cur.passColor);
    next.failColor = mapPinSafeColor(patch.failColor != null ? patch.failColor : cur.failColor);
  }
  const all = mapPinStylesLoad();
  const def = mapPinLayerDef(layer);
  const colorDefault = next.color.toLowerCase() === def.color.toLowerCase();
  const shapeDefault = next.shape === (def.shape || mapSymbolToShape(def.symbol));
  const passDefault = !next.passColor || next.passColor.toLowerCase() === MAP_PIN_PASS_COLOR.toLowerCase();
  const failDefault = !next.failColor || next.failColor.toLowerCase() === MAP_PIN_FAIL_COLOR.toLowerCase();
  if (colorDefault && shapeDefault && passDefault && failDefault) delete all[layer];
  else {
    const stored = { color: next.color, shape: next.shape };
    if (next.passColor && !passDefault) stored.passColor = next.passColor;
    if (next.failColor && !failDefault) stored.failColor = next.failColor;
    if (!colorDefault || !shapeDefault || stored.passColor || stored.failColor) all[layer] = stored;
    else delete all[layer];
  }
  try { localStorage.setItem(MAP_PIN_STYLE_KEY, JSON.stringify(all)); } catch (e) {}
  sharedOfficeSave('map_pins', { styles: all });
  labMapRenderLayerPanel();
  labMapPlotMarkers(true);
  renderProjectMapLegend();
  if (typeof maptrakOnPinStyleChange === 'function') maptrakOnPinStyleChange();
}

function labMapResetPinStyle(layer) {
  if (!mapPinLayerKnown(layer)) return;
  const all = mapPinStylesLoad();
  delete all[layer];
  try { localStorage.setItem(MAP_PIN_STYLE_KEY, JSON.stringify(all)); } catch (e) {}
  sharedOfficeSave('map_pins', { styles: all });
  labMapRenderLayerPanel();
  labMapPlotMarkers(true);
  renderProjectMapLegend();
  if (typeof maptrakOnPinStyleChange === 'function') maptrakOnPinStyleChange();
}

function labMapItemKey(layer, record) {
  const id = record?.id || record?.test_no || record?.boring_no || record?.core_no || record?.set_id;
  return layer + ':' + (id || JSON.stringify(record).slice(0, 40));
}

function labMapPointInRing(lng, lat, ring) {
  if (!ring || ring.length < 4) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

function labMapEnumerateItems(opts) {
  const ignoreContract = !!(opts && opts.ignoreContract);
  const items = [];
  const push = (item) => {
    if (!ignoreContract && !labMapContractMatch(item.layer, item.record)) return;
    items.push(item);
  };
  const addSample = (s, layer) => {
    const coords = parseGPS(s.gps_coordinates, true);
    if (!coords) return;
    push({ layer, record: s, coords });
  };
  (labMapStore.field_sample || []).forEach(s => addSample(s, 'field_sample'));
  (labMapStore.density || []).forEach(s => addSample(s, 'density'));
  (labMapStore.core_drill || []).forEach(c => {
    const coords = parseGPS(c.gps_coordinates, true);
    if (!coords) return;
    push({ layer: 'core_drill', record: c, coords });
  });
  (labMapStore.concrete || []).forEach(row => {
    const set = typeof concreteRowToSet === 'function' ? concreteRowToSet(row) : row;
    if (!set?.gps_coordinates) return;
    const coords = parseGPS(set.gps_coordinates, true);
    if (!coords) return;
    push({ layer: 'concrete', record: { ...row, _set: set }, coords });
  });
  return items;
}

function labMapAreaRecordLabel(layer, record) {
  if (layer === 'borelog') return 'Boring ' + (record.boring_no || record.id || '—');
  if (layer === 'core_drill') return 'Core ' + (record.core_no || record.test_no || '—');
  if (layer === 'concrete') {
    const set = record._set || record;
    return set.id || set.pourLocation || 'Concrete set';
  }
  return record.test_no || record.id || '—';
}

function labMapAreaRecordSub(layer, record) {
  const parts = [];
  const contract = record.contract || record._set?.contract;
  if (contract) parts.push(contract);
  if (layer === 'borelog') {
    if (record.location) parts.push(record.location);
    if (record.station_offset) parts.push(record.station_offset);
  } else if (layer === 'core_drill') {
    if (record.layer_type) parts.push(record.layer_type);
    if (record.station) parts.push(record.station);
  } else if (layer === 'concrete') {
    const set = record._set || record;
    if (set.pourLocation) parts.push(set.pourLocation);
    if (set.mixDesign) parts.push(set.mixDesign);
  } else {
    if (record.material_type) parts.push(record.material_type);
    if (record.location) parts.push(record.location);
    if (record.status) parts.push(record.status);
  }
  return parts.join(' · ') || LAB_MAP_LAYER_DEFS[layer]?.label || layer;
}

function labMapAreaExportPayload(record, layer) {
  if (layer === 'borelog') {
    const src = record._sourceRow || record;
    return {
      layer: 'borelog',
      boring_no: record.boring_no,
      contract: record.contract,
      project_name: record.projectName,
      location: record.location,
      station_offset: record.station_offset,
      northing: record.northing,
      easting: record.easting,
      gps_coordinates: record.gps_coordinates,
      date_started: record.date_started,
      date_completed: record.date_completed,
      header_data: src.header_data || record.header_data || null,
      strata_data: src.strata_data || record.strata_data || null,
      lab_data: src.lab_data || record.lab_data || null,
      full_record: src,
    };
  }
  if (layer === 'concrete') {
    const row = record;
    const set = record._set || (typeof concreteRowToSet === 'function' ? concreteRowToSet(row) : row);
    return { layer: 'concrete', full_record: row, parsed_set: set };
  }
  return { layer, full_record: record };
}

function labMapRunAreaFilter() {
  if (!isLabMapAdmin()) return;
  if (!labMapAreaRing || labMapAreaRing.length < 4) return;
  const matches = [];
  const keys = new Set();
  labMapEnumerateItems().forEach(item => {
    if (labMapPointInRing(item.coords.lng, item.coords.lat, labMapAreaRing)) {
      matches.push(item);
      keys.add(labMapItemKey(item.layer, item.record));
    }
  });
  labMapAreaMatchKeys = keys;
  labMapAreaMatches = matches;
  labMapRenderAreaPanel();
  labMapPlotMarkers(true);
}

function labMapRenderAreaPanel() {
  const panel = document.getElementById('labMapAreaPanel');
  const summary = document.getElementById('labMapAreaSummary');
  const list = document.getElementById('labMapAreaList');
  const clearBtn = document.getElementById('labMapClearAreaBtn');
  const drawBtn = document.getElementById('labMapDrawBtn');
  if (!panel || !summary || !list) return;

  const active = !!labMapAreaRing;
  panel.style.display = active ? 'flex' : 'none';
  if (clearBtn) clearBtn.style.display = labMapAreaRing ? 'inline-block' : 'none';
  if (drawBtn) drawBtn.classList.toggle('active', !!labMapAreaRing);

  if (!labMapAreaMatchKeys || !labMapAreaMatchKeys.size) {
    summary.textContent = labMapAreaRing ? 'No tests with GPS inside this boundary.' : 'Draw a boundary to list tests inside.';
    list.innerHTML = '';
    return;
  }

  const byLayer = {};
  labMapAreaMatches.forEach(m => {
    byLayer[m.layer] = (byLayer[m.layer] || 0) + 1;
  });
  const parts = Object.keys(LAB_MAP_LAYER_DEFS).map(k => {
    const n = byLayer[k] || 0;
    return n ? `${LAB_MAP_LAYER_DEFS[k].label}: ${n}` : '';
  }).filter(Boolean);
  summary.textContent = `${labMapAreaMatches.length} record${labMapAreaMatches.length === 1 ? '' : 's'} inside area` +
    (parts.length ? ' · ' + parts.join(' · ') : '');

  list.innerHTML = labMapAreaMatches.map((m, idx) => {
    const title = labMapAreaRecordLabel(m.layer, m.record);
    const sub = labMapAreaRecordSub(m.layer, m.record);
    const swatch = LAB_MAP_LAYER_DEFS[m.layer]?.color || '#fff';
    return `<button type="button" class="labmap-area-row" onclick="labMapFlyToAreaMatch(${idx})">
      <div class="labmap-area-row-title"><span style="color:${swatch};margin-right:4px;">●</span>${title}</div>
      <div class="labmap-area-row-sub">${sub}</div>
    </button>`;
  }).join('');
}

function labMapFlyToAreaMatch(index) {
  const m = labMapAreaMatches[index];
  if (!m || !labMap) return;
  labMap.flyTo({ center: [m.coords.lng, m.coords.lat], zoom: Math.max(MAP_PIN_MIN_ZOOM + 1, 15), duration: 700 });
  const key = labMapItemKey(m.layer, m.record);
  const marker = labMapMarkerByKey[key];
  if (!marker) return;
  closeAllMapPopups(labMapMarkers, marker);
  if (!marker.getPopup()?.isOpen()) marker.togglePopup();
  mountMapPopupInLayer(marker.getPopup(), document.getElementById('labMapPopupLayer'));
}

function labMapClearArea(opts) {
  if (!isLabMapAdmin()) return;
  labMapAreaRing = null;
  labMapAreaMatchKeys = null;
  labMapAreaMatches = [];
  if (labMapDraw && !opts?.keepDrawMode) {
    try { labMapDraw.deleteAll(); } catch (e) { /* ignore */ }
    labMapDraw.changeMode('simple_select');
  }
  const drawBtn = document.getElementById('labMapDrawBtn');
  if (drawBtn) drawBtn.classList.remove('active');
  const clearBtn = document.getElementById('labMapClearAreaBtn');
  if (clearBtn) clearBtn.style.display = 'none';
  labMapRenderAreaPanel();
  labMapPlotMarkers(true);
}

function labMapOnAreaDrawChange() {
  if (!isLabMapAdmin() || !labMapDraw) return;
  const data = labMapDraw.getAll();
  const poly = (data.features || []).find(f => f.geometry && f.geometry.type === 'Polygon');
  if (!poly) {
    labMapClearArea({ keepDrawMode: true });
    return;
  }
  labMapAreaRing = poly.geometry.coordinates[0];
  const clearBtn = document.getElementById('labMapClearAreaBtn');
  if (clearBtn) clearBtn.style.display = 'inline-block';
  labMapRunAreaFilter();
}

function labMapStartAreaDraw() {
  if (!isLabMapAdmin()) {
    showToast('Area selection is for administrators only', 'error');
    return;
  }
  if (!labMap || !labMapDraw) {
    showToast('Map is still loading — try again in a moment', 'error');
    return;
  }
  labMapAreaRing = null;
  labMapAreaMatchKeys = null;
  labMapAreaMatches = [];
  try { labMapDraw.deleteAll(); } catch (e) { /* ignore */ }
  labMapDraw.changeMode('draw_polygon');
  labMapRenderAreaPanel();
  labMapPlotMarkers(true);
  showToast('Click corners on the map — double-click to close the boundary', 'success');
}

function createLabTrakAreaDraw(map) {
  const style = { color: '#f0c14a', weight: 2, fillColor: '#f0c14a', fillOpacity: 0.16, interactive: false };
  const draw = {
    _mode: 'simple_select',
    _latlngs: [],
    _line: null,
    _poly: null,
    changeMode(mode) {
      this._mode = mode;
      if (mode === 'draw_polygon') {
        map.doubleClickZoom.disable();
        map.getContainer().style.cursor = 'crosshair';
      } else {
        map.doubleClickZoom.enable();
        map.getContainer().style.cursor = '';
      }
    },
    deleteAll() {
      this._latlngs = [];
      this._clearGraphics();
    },
    getAll() {
      if (this._latlngs.length < 3) return { features: [] };
      const ring = this._latlngs.map(ll => [ll.lng, ll.lat]);
      ring.push(ring[0].slice());
      return { features: [{ geometry: { type: 'Polygon', coordinates: [ring] } }] };
    },
    _clearGraphics() {
      if (this._line) { map.removeLayer(this._line); this._line = null; }
      if (this._poly) { map.removeLayer(this._poly); this._poly = null; }
    },
    _redraw(closed) {
      this._clearGraphics();
      if (!this._latlngs.length) return;
      if (closed && this._latlngs.length >= 3) {
        this._poly = L.polygon(this._latlngs, style).addTo(map);
      } else {
        this._line = L.polyline(this._latlngs, style).addTo(map);
      }
    },
  };
  const ignoreTarget = (e) => {
    const t = e.originalEvent?.target;
    return !!(t?.closest?.('.labtrak-pin') || t?.closest?.('.leaflet-marker-icon') || t?.closest?.('.leaflet-popup') || t?.closest?.('.leaflet-control'));
  };
  map.on('click', (e) => {
    if (draw._mode !== 'draw_polygon' || ignoreTarget(e)) return;
    draw._latlngs.push(e.latlng);
    draw._redraw(false);
  });
  map.on('dblclick', (e) => {
    if (draw._mode !== 'draw_polygon' || ignoreTarget(e)) return;
    if (draw._latlngs.length) draw._latlngs.pop();
    if (draw._latlngs.length < 3) return;
    draw._redraw(true);
    draw.changeMode('simple_select');
    labMapOnAreaDrawChange();
  });
  return draw;
}

function labMapInitDraw() {
  if (!labMap || labMapDraw || !isLabMapAdmin()) return;
  labMapDraw = createLabTrakAreaDraw(labMap);
}

function labMapCsvEscape(val) {
  const s = val == null ? '' : String(val);
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function labMapBuildAreaExportRows() {
  if (!labMapAreaMatches.length) return [];
  return labMapAreaMatches.map(m => {
    const payload = labMapAreaExportPayload(m.record, m.layer);
    const flat = {
      layer: LAB_MAP_LAYER_DEFS[m.layer]?.label || m.layer,
      record_type: m.layer,
      record_id: m.record.id || m.record.test_no || m.record.boring_no || m.record.core_no || '',
      latitude: m.coords.lat,
      longitude: m.coords.lng,
      label: labMapAreaRecordLabel(m.layer, m.record),
      summary: labMapAreaRecordSub(m.layer, m.record),
      full_data_json: JSON.stringify(payload),
    };
    if (m.layer === 'field_sample' || m.layer === 'density') {
      flat.test_no = m.record.test_no || '';
      flat.contract = m.record.contract || '';
      flat.location = m.record.location || '';
      flat.material_type = m.record.material_type || '';
      flat.date_sampled = m.record.date_sampled || '';
      flat.status = m.record.status || '';
      flat.conforms = m.record.conforms || '';
      flat.test_category = m.record.test_category || '';
      flat.sample_type = m.record.sample_type || '';
      flat.record_kind = m.record.record_kind || '';
      flat.gps_coordinates = m.record.gps_coordinates || '';
    } else if (m.layer === 'core_drill') {
      flat.core_no = m.record.core_no || '';
      flat.test_no = m.record.test_no || '';
      flat.contract = m.record.contract || '';
      flat.layer_type = m.record.layer_type || '';
      flat.station = m.record.station || '';
      flat.lane = m.record.lane || '';
      flat.thickness_in = m.record.thickness_in != null ? m.record.thickness_in : '';
      flat.gps_coordinates = m.record.gps_coordinates || '';
    } else if (m.layer === 'concrete') {
      const set = m.record._set || m.record;
      flat.set_id = set.id || '';
      flat.contract = set.contract || '';
      flat.pour_location = set.pourLocation || '';
      flat.mix_design = set.mixDesign || '';
      flat.cast_date = set.castDate || '';
      flat.gps_coordinates = set.gps_coordinates || '';
    } else if (m.layer === 'borelog') {
      flat.boring_no = m.record.boring_no || '';
      flat.contract = m.record.contract || '';
      flat.project_name = m.record.projectName || '';
      flat.location = m.record.location || '';
      flat.station_offset = m.record.station_offset || '';
      flat.northing = m.record.northing || '';
      flat.easting = m.record.easting || '';
      flat.gps_coordinates = m.record.gps_coordinates || '';
      flat.date_started = m.record.date_started || '';
      flat.date_completed = m.record.date_completed || '';
    }
    return flat;
  });
}

function labMapExportAreaCSV() {
  if (!isLabMapAdmin()) return;
  const rows = labMapBuildAreaExportRows();
  if (!rows.length) {
    showToast('Draw an area with tests inside first', 'error');
    return;
  }
  const headers = [];
  rows.forEach(r => Object.keys(r).forEach(k => { if (!headers.includes(k)) headers.push(k); }));
  const preferred = ['layer', 'record_type', 'record_id', 'label', 'test_no', 'boring_no', 'core_no', 'set_id',
    'contract', 'location', 'material_type', 'date_sampled', 'status', 'latitude', 'longitude', 'full_data_json'];
  const ordered = preferred.filter(h => headers.includes(h)).concat(headers.filter(h => !preferred.includes(h)));
  const lines = [ordered.join(',')];
  rows.forEach(r => {
    lines.push(ordered.map(h => labMapCsvEscape(r[h])).join(','));
  });
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'labtrak-map-area-' + labtrakTodayISO() + '.csv';
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('Exported ' + rows.length + ' records to CSV', 'success');
}

function labMapExportAreaJSON() {
  if (!isLabMapAdmin()) return;
  if (!labMapAreaMatches.length) {
    showToast('Draw an area with tests inside first', 'error');
    return;
  }
  const payload = {
    exported_at: new Date().toISOString(),
    boundary: labMapAreaRing ? { type: 'Polygon', coordinates: [labMapAreaRing] } : null,
    count: labMapAreaMatches.length,
    records: labMapAreaMatches.map(m => ({
      layer: m.layer,
      latitude: m.coords.lat,
      longitude: m.coords.lng,
      label: labMapAreaRecordLabel(m.layer, m.record),
      data: labMapAreaExportPayload(m.record, m.layer),
    })),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'labtrak-map-area-' + labtrakTodayISO() + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('Exported ' + labMapAreaMatches.length + ' records to JSON', 'success');
}

function labMapToggleLayer(key) {
  labMapLayers[key] = !labMapLayers[key];
  labMapRenderLayerPanel();
  labMapPlotMarkers(true);
}

let labMapMarkerByKey = {};

function labMapPlotMarkers(preserveView) {
  if (!labMap) return;
  labMapClearMarkers();
  labMapMarkerByKey = {};
  const bounds = new LabTrakLngLatBounds();
  let pinCount = 0;
  const areaActive = labMapAreaMatchKeys !== null;
  const popupLayer = document.getElementById('labMapPopupLayer');

  const plotItem = (coords, layer, popupHtml, isActive, record) => {
    const def = LAB_MAP_LAYER_DEFS[layer];
    if (!def) return;
    const key = labMapItemKey(layer, record);
    const inArea = areaActive && labMapAreaMatchKeys.has(key);
    const layerOn = labMapLayers[layer] !== false;
    if (!labMapContractMatch(layer, record)) return;
    if (!inArea && !layerOn) return;
    const dimmed = areaActive && !inArea;
    const style = mapPinStyle(layer);
    const marker = addLabTrakMapMarker(labMap, {
      coords,
      color: mapPinColorForResult(layer, mapRecordPinVerdict(layer, record)),
      shape: style.shape,
      isActive: !!isActive && !dimmed,
      dimmed,
      popupHtml,
      pinKey: key,
      getSiblings: () => labMapMarkers,
      popupLayer,
    });
    labMapMarkers.push(marker);
    labMapMarkerByKey[key] = marker;
    if (!dimmed) {
      bounds.extend([coords.lng, coords.lat]);
      pinCount++;
    }
  };

  (labMapStore.field_sample || []).forEach(s => {
    const coords = parseGPS(s.gps_coordinates, true);
    if (!coords) return;
    const st = labMapSampleStatus(s);
    plotItem(coords, 'field_sample', labMapBuildSamplePopup(s, 'field_sample'), st.isActive, s);
  });
  (labMapStore.density || []).forEach(s => {
    const coords = parseGPS(s.gps_coordinates, true);
    if (!coords) return;
    plotItem(coords, 'density', labMapBuildSamplePopup(s, 'density'), false, s);
  });
  (labMapStore.core_drill || []).forEach(c => {
    const coords = parseGPS(c.gps_coordinates, true);
    if (!coords) return;
    plotItem(coords, 'core_drill', labMapBuildCorePopup(c), false, c);
  });
  (labMapStore.concrete || []).forEach(cs => {
    const set = typeof concreteRowToSet === 'function' ? concreteRowToSet(cs) : cs;
    if (!set?.gps_coordinates) return;
    const coords = parseGPS(set.gps_coordinates, true);
    if (!coords) return;
    plotItem(coords, 'concrete', labMapBuildConcretePopup(set), false, { ...cs, _set: set });
  });

  const subtitle = document.getElementById('labMapSubtitle');
  if (subtitle) {
    const parts = Object.keys(LAB_MAP_LAYER_DEFS).map(k => {
      const n = (labMapStore[k] || []).length;
      return n ? `${LAB_MAP_LAYER_DEFS[k].label}: ${n}` : '';
    }).filter(Boolean);
    let text = pinCount
      ? `${pinCount} pin${pinCount === 1 ? '' : 's'} loaded`
      : 'No GPS coordinates found in the program';
    if (labMapContractFilter) text += ' · ' + labMapContractFilter;
    if (!mapSearchState.lab?.keys?.size && labMap && labMap.getZoom() < MAP_PIN_MIN_ZOOM) {
      text += ' · zoom in to see pins';
    }
    if (mapSearchState.lab?.keys?.size) {
      text += ' · search: ' + mapSearchState.lab.keys.size + ' shown';
    }
    if (areaActive && labMapAreaMatchKeys.size) {
      text += ` · ${labMapAreaMatchKeys.size} in selected area`;
    }
    subtitle.textContent = text;
  }

  if (!preserveView && pinCount > 0 && !bounds.isEmpty() && !mapSearchState.lab?.keys?.size) {
    if (labMapContractFilter) {
      mapFocusSampleBounds(labMap, bounds, { padding: 70, duration: 800 });
    } else {
      labMap.fitBounds(bounds, { padding: 70, maxZoom: MAP_PIN_MIN_ZOOM - 1, duration: 800 });
    }
  }
  syncMapPinVisibility('lab');
}

async function labMapFetchData() {
  const store = { field_sample: [], density: [], core_drill: [], concrete: [] };
  const sampleSeen = new Set();
  const coreSeen = new Set();
  const concSeen = new Set();

  const addSample = (s) => {
    if (!s?.id || sampleSeen.has(s.id)) return;
    const layer = labMapClassifySample(s);
    if (!layer) return;
    sampleSeen.add(s.id);
    store[layer].push(s);
  };
  const coreAt = new Map();
  const addCore = (c) => {
    if (!c?.gps_coordinates) return;
    const key = c.id || mapCoreDedupeKey(c);
    if (coreSeen.has(key)) {
      // The in-memory core list has no photo; take it from the map's own read.
      const i = coreAt.get(key);
      if (i != null && c.photo_data && !store.core_drill[i].photo_data) store.core_drill[i] = Object.assign({}, store.core_drill[i], { photo_data: c.photo_data });
      return;
    }
    coreSeen.add(key);
    coreAt.set(key, store.core_drill.length);
    store.core_drill.push(c);
  };
  const addConcrete = (row) => {
    if (!row?.id || concSeen.has(row.id)) return;
    if (!row.gps_coordinates) return;
    concSeen.add(row.id);
    store.concrete.push(row);
  };

  (allSamples || []).forEach(addSample);
  (window.allCoreDrills || []).forEach(addCore);
  (activeFC_sessionCores || []).forEach(addCore);

  if (!db) return store;

  try {
    const samples = await fetchAllLabtrakRows(() => db.from('samples')
      .select('*')
      .is('deleted_at', null)
      .or('archived.is.null,archived.eq.false')
      .not('gps_coordinates', 'is', null));
    (samples || []).forEach(addSample);
  } catch (e) { console.warn('labMapFetchData samples:', e); }

  try {
    const cores = await fetchAllLabtrakRows(() => db.from('core_drills')
      .select('*')
      .not('gps_coordinates', 'is', null));
    (cores || []).forEach(addCore);
  } catch (e) {
    try {
      const cores = await fetchAllLabtrakRows(() => db.from('core_drills')
        .select(MAP_CORE_DRILL_SELECT)
        .not('gps_coordinates', 'is', null));
      (cores || []).forEach(addCore);
    } catch (e2) { console.warn('labMapFetchData cores:', e2); }
  }

  try {
    const conc = await fetchAllLabtrakRows(() => db.from('concrete_sets')
      .select('*')
      .not('gps_coordinates', 'is', null));
    (conc || []).forEach(addConcrete);
  } catch (e) { console.warn('labMapFetchData concrete:', e); }

  return store;
}

async function labMapReload() {
  if (!isLabMapAdmin()) {
    showToast('LabTrak Map is for administrators only', 'error');
    return;
  }
  mapSearchClear('lab');
  const empty = document.getElementById('labMapEmpty');
  const subtitle = document.getElementById('labMapSubtitle');
  if (!db) {
    labMapStore = await labMapFetchData();
    labMapFillContractFilter();
    const pinTotal = labMapEnumerateItems().length;
    if (empty) empty.style.display = pinTotal ? 'none' : 'flex';
    if (subtitle) {
      subtitle.textContent = pinTotal
        ? 'Loaded from local cache — connect Supabase for full program data'
        : 'Connect to Supabase to load map data.';
    }
    labMapRenderLayerPanel();
    labMapPlotMarkers(false);
    return;
  }
  if (empty) empty.style.display = 'none';
  if (subtitle) subtitle.textContent = 'Loading coordinates…';
  labMapStore = await labMapFetchData();
  labMapFillContractFilter();
  labMapRenderLayerPanel();
  labMapPlotMarkers(false);
  if (subtitle && typeof APP_BUILD !== 'undefined' && APP_BUILD) {
    subtitle.textContent += ' · build ' + APP_BUILD;
  }
}

function labMapResizeSoon() {
  if (!labMap) return;
  requestAnimationFrame(() => {
    labMap.resize();
    requestAnimationFrame(() => labMap.resize());
  });
}

function initLabMapView() {
  if (!isLabMapAdmin()) {
    showToast('LabTrak Map is for administrators only', 'error');
    switchView('home');
    return;
  }
  if (!labMap) {
    labMap = createLabTrakMap('labMapContainer');
    syncMapStyleButtons();
    setupMapPopupDismiss(labMap, () => labMapMarkers);
    bindMapPinZoomVisibility(labMap, 'lab');
    labMap.whenReady(() => {
      labMapInitDraw();
      labMapResizeSoon();
      labMapReload();
    });
  } else {
    labMapResizeSoon();
    labMapReload();
  }
}

window.addEventListener('resize', () => {
  if (currentView === 'labmap') labMapResizeSoon();
});

window.addEventListener('storage', (e) => {
  if (e.key !== BORELOG_STORE_KEY && e.key !== BORELOG_STORE_TS_KEY
      && e.key !== BORELOG_SYNC_QUEUE_KEY && e.key !== BORELOG_TOMBSTONES_KEY) return;
  invalidateBorelogStoreCache();
  const ctx = window._projectMapCtx;
  if (document.getElementById('mapOverlay')?.classList.contains('open') && ctx) {
    openProjectMap(ctx.contract, ctx.projectName, { fieldTestId: ctx.fieldTestId });
  }
  if (!labMap || currentView !== 'labmap') return;
  labMapReload();
});

// ── MapTrak: BoreLog map for every LabTrak field location and boring ──
let _maptrakMap = null;
let _maptrakMarkers = [];
let _maptrakPoints = [];
let _maptrakReturn = false;
let _maptrakLoadToken = 0;
let maptrakContractFilter = '';
let maptrakPinEditorLayer = '';
const maptrakLayers = {
  field_sample: true, aggregate: true, concrete: true, borelog: true,
  other_field: true, density: true, core_drill: true
};

let _maptrakRenderedAt = 0;
function initMapTrakView() {
  const fresh = _maptrakRenderedAt && (Date.now() - _maptrakRenderedAt < 15000);
  if (fresh && _maptrakMap && _maptrakPoints && _maptrakPoints.length) {
    try { if (_maptrakMap.invalidateSize) _maptrakMap.invalidateSize(); } catch (e) {}
    return;
  }
  maptrakRender();
}

function maptrakClearMarkers() {
  _maptrakMarkers.forEach(m => { try { m.remove(); } catch (e) {} });
  _maptrakMarkers = [];
}

function maptrakClearMap() {
  maptrakClearMarkers();
  if (_maptrakMap) {
    try { _maptrakMap.remove(); } catch (e) {}
    _maptrakMap = null;
  }
  const host = document.getElementById('maptrakMap');
  if (host) host.innerHTML = '';
}

async function maptrakFetchPaged(table, columns) {
  if (typeof db === 'undefined' || !db) return null;
  return fetchAllLabtrakRows(() => db.from(table).select(columns));
}

function maptrakCoords(raw) {
  if (raw == null || String(raw).trim() === '') return null;
  const pt = typeof parseGpsOrStatePlane === 'function' ? parseGpsOrStatePlane(raw) : null;
  if (!pt || !isFinite(pt.lat) || !isFinite(pt.lng)) return null;
  return { lat: pt.lat, lng: pt.lng };
}

async function maptrakCollectField() {
  const points = [];
  let missing = 0;
  let samples = null;
  let cores = null;
  try {
    samples = await maptrakFetchPaged('samples', 'id,test_no,contract,location,road,material_type,gps_coordinates,date_sampled,status,record_kind,sample_type,test_category,nuclear_data,deleted_at,archived');
  } catch (e) {
    console.warn('maptrak samples', e);
  }
  if (!samples && Array.isArray(allSamples)) samples = allSamples;
  (samples || []).forEach(s => {
    if (!s || s.deleted_at || s.archived === true) return;
    const coords = maptrakCoords(s.gps_coordinates);
    if (!coords) {
      if (String(s.gps_coordinates || '').trim()) missing++;
      return;
    }
    points.push({ kind: 'sample', lat: coords.lat, lng: coords.lng, record: s });
  });
  try {
    cores = await maptrakFetchPaged('core_drills', 'id,test_no,contract,core_no,gps_coordinates,location,road,station,lane,layer_type,field_test_id');
  } catch (e) {
    console.warn('maptrak cores', e);
  }
  if (!cores && Array.isArray(window.allCoreDrills)) cores = window.allCoreDrills;
  (cores || []).forEach(c => {
    if (!c) return;
    const coords = maptrakCoords(c.gps_coordinates);
    if (!coords) {
      if (String(c.gps_coordinates || '').trim()) missing++;
      return;
    }
    points.push({ kind: 'core', lat: coords.lat, lng: coords.lng, record: c });
  });
  let concrete = null;
  try {
    concrete = await maptrakFetchPaged('concrete_sets', 'id,test_no,contract,pour_location,mix_design,gps_coordinates,station,materials');
  } catch (e) {
    console.warn('maptrak concrete', e);
  }
  if (!concrete && typeof loadConcreteSets === 'function') {
    concrete = loadConcreteSets();
  }
  (concrete || []).forEach(row => {
    const set = maptrakConcreteRecord(row);
    if (!set || set.archived) return;
    const coords = maptrakCoords(set.gps_coordinates);
    if (!coords) {
      if (String(set.gps_coordinates || '').trim()) missing++;
      return;
    }
    points.push({ kind: 'concrete', lat: coords.lat, lng: coords.lng, record: set });
  });
  return { points, missing };
}

function maptrakConcreteRecord(row) {
  if (!row) return null;
  let materials = row.materials;
  if (typeof materials === 'string') {
    try { materials = JSON.parse(materials); } catch (e) { materials = null; }
  }
  const meta = materials && materials._labtrak;
  return {
    id: row.id,
    test_no: row.test_no || row.testNo || '',
    contract: row.contract || '',
    pour_location: row.pour_location || row.pourLocation || '',
    mix_design: row.mix_design || row.mixDesign || '',
    gps_coordinates: row.gps_coordinates || '',
    station: row.station || '',
    archived: !!(row.archived || (meta && meta.archived))
  };
}

function maptrakBoringDepth(b) {
  const header = b && b._sourceRow && b._sourceRow.header_data;
  const raw = (b && b.total_depth) || (header && typeof header === 'object' ? header.total_depth : '') || '';
  return raw ? String(raw) + ' ft' : '—';
}

async function maptrakCollectBorings() {
  let items = [];
  try {
    items = await collectBorelogBoringsFromLocal(null);
  } catch (e) {
    console.warn('maptrak borings', e);
    return { points: [], missing: 0 };
  }
  const groups = {};
  (items || []).forEach(b => {
    const key = (b && b.project_id) || '_none';
    (groups[key] = groups[key] || []).push(b);
  });
  const points = [];
  let missing = 0;
  Object.keys(groups).forEach(key => {
    const group = groups[key];
    const frame = pickBorelogAlignmentFrame(group);
    group.forEach(b => {
      const pt = resolveBorelogBoringCoords(b, frame, null);
      if (!pt || !isFinite(pt.lat) || !isFinite(pt.lng)) {
        missing++;
        return;
      }
      points.push({ kind: 'boring', lat: pt.lat, lng: pt.lng, record: b, depth: maptrakBoringDepth(b) });
    });
  });
  return { points, missing };
}

function maptrakHasDensity(s) {
  if (!s) return false;
  if (s.record_kind === 'density_test' || s.sample_type === 'density_test' || s.sample_type === 'nuclear_placeholder' || s.status === 'density') return true;
  const nuc = s.nuclear_data;
  if (nuc == null || nuc === '') return false;
  if (typeof nuc === 'object') return Object.keys(nuc).length > 0;
  const text = String(nuc).trim();
  return text !== '' && text !== '{}' && text !== 'null';
}

function maptrakLayerForPoint(pt) {
  if (!pt) return 'other_field';
  if (pt.kind === 'boring') return 'borelog';
  if (pt.kind === 'core') return 'core_drill';
  if (pt.kind === 'concrete') return 'concrete';
  const s = pt.record || {};
  const cat = String(s.test_category || '').trim().toLowerCase();
  if (cat === 'aggregate' || s.sample_type === 'aggregate_placeholder') return 'aggregate';
  if (maptrakHasDensity(s)) return 'density';
  if (cat === 'soil' || cat === '') return 'field_sample';
  return 'other_field';
}

function maptrakPointContract(pt) {
  const rec = (pt && pt.record) || {};
  return String(rec.contract || '').trim();
}

function maptrakContractMatch(pt) {
  if (!maptrakContractFilter) return true;
  return mapContractNorm(maptrakPointContract(pt)) === mapContractNorm(maptrakContractFilter);
}

function maptrakPointVisible(pt) {
  if (!pt || !pt.layer) return false;
  if (maptrakLayers[pt.layer] === false) return false;
  return maptrakContractMatch(pt);
}

function maptrakFillContractFilter() {
  const sel = document.getElementById('maptrakContractFilter');
  if (!sel) return;
  const seen = new Set();
  const contracts = [];
  (_maptrakPoints || []).forEach(pt => {
    const label = maptrakPointContract(pt);
    const key = mapContractNorm(label);
    if (!key || seen.has(key)) return;
    seen.add(key);
    contracts.push(label);
  });
  contracts.sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' }));
  if (maptrakContractFilter && !contracts.some(c => mapContractNorm(c) === mapContractNorm(maptrakContractFilter))) {
    maptrakContractFilter = '';
  }
  const selected = contracts.find(c => mapContractNorm(c) === mapContractNorm(maptrakContractFilter)) || '';
  maptrakContractFilter = selected;
  sel.innerHTML = '<option value="">All contracts</option>' +
    contracts.map(c => '<option value="' + mapRoadEscape(c) + '">' + mapRoadEscape(c) + '</option>').join('');
  sel.value = selected;
}

function maptrakSetContractFilter(value) {
  maptrakContractFilter = String(value || '').trim();
  maptrakRenderLayerPanel();
  maptrakPlot(false);
}

function maptrakToggleLayer(key) {
  if (!Object.prototype.hasOwnProperty.call(maptrakLayers, key)) return;
  maptrakLayers[key] = maptrakLayers[key] === false;
  maptrakRenderLayerPanel();
  maptrakPlot(true);
}

function maptrakTogglePinEditor(layer) {
  maptrakPinEditorLayer = maptrakPinEditorLayer === layer ? '' : layer;
  maptrakRenderLayerPanel();
}

function maptrakRenderLayerPanel() {
  const list = document.getElementById('maptrakLayerList');
  if (!list || typeof MAPTRAK_LAYER_ROWS === 'undefined') return;
  const counts = {};
  (_maptrakPoints || []).forEach(pt => {
    if (!maptrakContractMatch(pt)) return;
    counts[pt.layer] = (counts[pt.layer] || 0) + 1;
  });
  list.innerHTML = MAPTRAK_LAYER_ROWS.map(row => {
    const key = row.key;
    const on = maptrakLayers[key] !== false;
    const count = counts[key] || 0;
    const style = mapPinStyle(key);
    const editing = maptrakPinEditorLayer === key;
    const shapes = MAP_PIN_SHAPES.map(s => {
      return '<button type="button" class="labmap-pin-shape ' + (style.shape === s.id ? 'on' : '') + '" title="' + s.label + '" aria-label="' + s.label + '" onclick="labMapSetPinStyle(\'' + key + '\', { shape: \'' + s.id + '\' })">' + mapPinShapeMarkup(s.id, style.color, 18) + '</button>';
    }).join('');
    const results = style.passColor
      ? '<div class="labmap-layer-results"><span>' + mapPinShapeMarkup(style.shape, style.passColor, 12) + ' Pass</span><span>' + mapPinShapeMarkup(style.shape, style.failColor, 12) + ' Fail</span></div>'
      : '';
    const resultPickers = style.passColor
      ? '<div class="labmap-pin-editor-row"><label for="maptrakPinPass-' + key + '">Pass</label><input id="maptrakPinPass-' + key + '" type="color" value="' + style.passColor + '" onchange="labMapSetPinStyle(\'' + key + '\', { passColor: this.value })"></div>' +
        '<div class="labmap-pin-editor-row"><label for="maptrakPinFail-' + key + '">Fail</label><input id="maptrakPinFail-' + key + '" type="color" value="' + style.failColor + '" onchange="labMapSetPinStyle(\'' + key + '\', { failColor: this.value })"></div>'
      : '';
    const colorLabel = style.passColor ? 'Pending' : 'Color';
    return '<div class="labmap-layer-row">' +
      '<div class="labmap-layer-main">' +
        '<button type="button" class="labmap-layer-btn ' + (on ? 'active' : 'off') + '" onclick="maptrakToggleLayer(\'' + key + '\')">' +
          '<span class="labmap-layer-swatch">' + mapPinShapeMarkup(style.shape, style.color, 18) + '</span>' +
          '<span class="labmap-layer-meta">' +
            '<div class="labmap-layer-name">' + row.label + '</div>' +
            '<div class="labmap-layer-count">' + count + ' pin' + (count === 1 ? '' : 's') + '</div>' +
            results +
          '</span>' +
        '</button>' +
        '<button type="button" class="labmap-layer-edit ' + (editing ? 'open' : '') + '" aria-expanded="' + (editing ? 'true' : 'false') + '" onclick="maptrakTogglePinEditor(\'' + key + '\')">Style</button>' +
      '</div>' +
      '<div class="labmap-pin-editor" ' + (editing ? '' : 'hidden') + '>' +
        '<div class="labmap-pin-editor-row">' +
          '<label for="maptrakPinColor-' + key + '">' + colorLabel + '</label>' +
          '<input id="maptrakPinColor-' + key + '" type="color" value="' + style.color + '" onchange="labMapSetPinStyle(\'' + key + '\', { color: this.value })">' +
        '</div>' +
        resultPickers +
        '<div class="labmap-pin-shapes">' + shapes + '</div>' +
        '<button type="button" class="labmap-pin-reset" onclick="labMapResetPinStyle(\'' + key + '\')">Reset</button>' +
      '</div>' +
    '</div>';
  }).join('');
}

function maptrakOnPinStyleChange() {
  if (typeof getActiveViewName === 'function' && getActiveViewName() !== 'maptrak') return;
  maptrakRenderLayerPanel();
  if (_maptrakMap) maptrakPlot(true);
}

function maptrakEnsureMap() {
  const host = document.getElementById('maptrakMap');
  if (!host || typeof L === 'undefined') return null;
  if (_maptrakMap) return _maptrakMap;
  host.innerHTML = '';
  const map = L.map('maptrakMap');
  _maptrakMap = map;
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 20
  }).addTo(map);
  return map;
}

function maptrakPlot(preserveView) {
  const map = _maptrakMap;
  if (!map || typeof L === 'undefined') return;
  maptrakClearMarkers();
  const bounds = [];
  (_maptrakPoints || []).forEach((pt, index) => {
    if (!maptrakPointVisible(pt)) return;
    bounds.push([pt.lat, pt.lng]);
    const style = mapPinStyle(pt.layer);
    const verdict = typeof mapRecordPinVerdict === 'function' ? mapRecordPinVerdict(pt.layer, pt.record) : null;
    const color = mapPinColorForResult(pt.layer, verdict);
    const el = createMarkerEl(color, style.shape, false, false);
    const drop = style.shape === 'pin';
    const width = drop ? 24 : 28;
    const height = drop ? 30 : 28;
    const marker = L.marker([pt.lat, pt.lng], {
      icon: labTrakPinIcon(el, width, height, drop ? [width / 2, height] : [width / 2, height / 2]),
      keyboard: false,
      riseOnHover: true
    });
    marker.bindPopup(maptrakPopupHtml(pt, index));
    marker.addTo(map);
    _maptrakMarkers.push(marker);
  });
  const pad = maptrakBoundsPadding();
  if (!preserveView && bounds.length) map.fitBounds(bounds, pad);
  setTimeout(function () {
    if (_maptrakMap !== map) return;
    map.invalidateSize();
    if (!preserveView && bounds.length) map.fitBounds(bounds, pad);
  }, 80);
}

function maptrakBoundsPadding() {
  const phone = window.matchMedia && window.matchMedia('(max-width: 820px)').matches;
  if (phone) return { paddingTopLeft: [16, 96], paddingBottomRight: [16, 200] };
  return { paddingTopLeft: [16, 64], paddingBottomRight: [280, 36] };
}

function maptrakPopupHtml(pt, index) {
  const openLabel = pt.kind === 'boring' ? 'Open bore log' : 'Open field report';
  const open = '<br><a href="#" onclick="maptrakOpenPoint(' + index + ');return false;">' + openLabel + '</a>';
  if (pt.kind === 'boring') {
    const b = pt.record || {};
    return '<b><a href="#" onclick="maptrakOpenPoint(' + index + ');return false;">' + mapEscHtml(b.boring_no || '(no #)') + '</a></b><br>'
      + mapEscHtml(b.location || '') + '<br>'
      + 'N: ' + mapEscHtml(b.northing || '') + ' &nbsp; E: ' + mapEscHtml(b.easting || '') + '<br>'
      + 'Depth: ' + mapEscHtml(pt.depth || '—') + open;
  }
  const s = pt.record || {};
  const title = pt.kind === 'core'
    ? ('Core ' + (s.core_no || s.test_no || '(no #)'))
    : pt.kind === 'concrete'
      ? (s.test_no || s.id || 'Concrete')
      : (s.test_no || '(no #)');
  const place = pt.kind === 'concrete' ? (s.pour_location || '') : (s.location || s.road || '');
  const third = pt.kind === 'core'
    ? [s.station, s.layer_type].filter(Boolean).join(' · ')
    : (s.contract || '');
  return '<b><a href="#" onclick="maptrakOpenPoint(' + index + ');return false;">' + mapEscHtml(title) + '</a></b><br>'
    + mapEscHtml(place) + '<br>'
    + mapEscHtml(third) + open;
}

async function maptrakRender() {
  const token = ++_maptrakLoadToken;
  const warn = document.getElementById('maptrakNoCoordsWarn');
  const host = document.getElementById('maptrakMap');
  if (!host) return;
  maptrakClearMap();
  host.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--muted);font-size:13px;">Loading locations…</div>';
  const field = await maptrakCollectField();
  const borings = await maptrakCollectBorings();
  if (token !== _maptrakLoadToken || getActiveViewName() !== 'maptrak') return;
  const points = field.points.concat(borings.points);
  points.forEach(pt => { pt.layer = maptrakLayerForPoint(pt); });
  _maptrakPoints = points;
  _maptrakRenderedAt = Date.now();
  const missing = (field.missing || 0) + (borings.missing || 0);
  if (warn) warn.style.display = missing > 0 ? '' : 'none';
  maptrakFillContractFilter();
  maptrakRenderLayerPanel();
  maptrakClearMap();
  if (typeof L === 'undefined') {
    host.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--muted);font-size:13px;">Map library did not load.</div>';
    return;
  }
  if (!points.length) {
    host.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--muted);font-size:13px;">No field locations or borings have coordinates.</div>';
    return;
  }
  maptrakEnsureMap();
  maptrakPlot(false);
}

function maptrakEnterReport(sample) {
  const editBtn = document.getElementById('rpt-soillab-edit-btn');
  if (editBtn) editBtn.style.display = 'none';
  switchView('report');
  if (typeof syncReportChrome === 'function') syncReportChrome();
  if (sample && typeof refreshReportEmailBtn === 'function') refreshReportEmailBtn(sample);
}

async function maptrakPresentFieldReport(sample) {
  const densityRec = typeof fcResolveDensityRecordFromSample === 'function'
    ? await fcResolveDensityRecordFromSample(sample)
    : null;
  const record = densityRec || sample;
  try {
    if (record && typeof fcHasDensityData === 'function' && fcHasDensityData(record)) {
      const data = parseDensityData(record.density_data);
      if (Array.isArray(data.rows)) {
        _maptrakReturn = true;
        await renderLB68(record, data);
        const shaped = compactionApprovalSample({ ...record, density_data: record.density_data, _fc_table: record._fc_table || 'samples' });
        _approvalTarget = shaped;
        slCurrentSample = shaped;
        currentSample = shaped;
        maptrakEnterReport(shaped);
        return;
      }
    }
    if (record && typeof fcHasNuclearData === 'function' && fcHasNuclearData(record)) {
      const nuclear = typeof record.nuclear_data === 'string' ? JSON.parse(record.nuclear_data) : record.nuclear_data;
      _maptrakReturn = true;
      await renderNuclearReport(record, nuclear);
      currentSample = record;
      slCurrentSample = record;
      maptrakEnterReport(record);
      return;
    }
  } catch (e) {
    console.warn('maptrak field report', e);
    _maptrakReturn = false;
  }
  if (sample && sample.status === 'complete' && typeof sampleHasLabData === 'function' && sampleHasLabData(sample)) {
    _maptrakReturn = true;
    await viewReport(sample.id);
    if (typeof getActiveViewName === 'function' && getActiveViewName() !== 'report') _maptrakReturn = false;
    return;
  }
  _maptrakReturn = false;
  if (typeof fcResumeSessionById === 'function') return fcResumeSessionById(sample.id);
  showToast('Field report not found', 'error');
}

async function maptrakOpenSample(summary) {
  let sample = summary;
  if (summary && summary.id && typeof fetchSample === 'function') {
    try {
      const full = await fetchSample(summary.id, { quiet: true });
      if (full) sample = full;
    } catch (e) {
      console.warn('maptrak sample', e);
    }
  }
  if (!sample || !sample.id) {
    showToast('Field report not found', 'error');
    return;
  }
  await maptrakPresentFieldReport(sample);
}

async function maptrakOpenConcrete(row) {
  if (!row || !row.id) return;
  try {
    const pull = typeof refreshConcreteSetsIfConnected === 'function' ? refreshConcreteSetsIfConnected() : null;
    if (pull && typeof pull.then === 'function') await pull;
  } catch (e) {}
  switchView('concrete');
  if (typeof openConcreteReport === 'function') openConcreteReport(row.id);
}

async function maptrakOpenCore(core) {
  if (!core) return;
  if (core.field_test_id && typeof fcResumeSessionById === 'function') {
    await fcResumeSessionById(core.field_test_id);
    if (typeof fcLoadSessionCores === 'function') await fcLoadSessionCores(core.field_test_id);
    if (typeof maptrakEditLoadedCore === 'function') maptrakEditLoadedCore(core.id);
    return;
  }
  switchView('coredrill');
  showToast('Opened core ' + (core.core_no || core.test_no || ''), 'info');
}

function maptrakOpenBoring(b) {
  if (!b || !b.id) return;
  window._borelogMapById = window._borelogMapById || {};
  window._borelogMapById[b.id] = b;
  openBoreLog({
    fromMapTrak: true,
    boringId: b.id,
    borelogProjectId: b.project_id || '',
    contract: b.contract || '',
    projectName: b.projectName || '',
  });
}

function maptrakOpenPoint(index) {
  const pt = _maptrakPoints[index];
  if (!pt) return;
  if (pt.kind === 'boring') return maptrakOpenBoring(pt.record);
  if (pt.kind === 'core') return maptrakOpenCore(pt.record);
  if (pt.kind === 'concrete') return maptrakOpenConcrete(pt.record);
  return maptrakOpenSample(pt.record);
}

function maptrakExportKML() {
  const placemarks = (_maptrakPoints || []).map(pt => {
    if (!maptrakPointVisible(pt)) return '';
    const rec = pt.record || {};
    const name = pt.kind === 'boring'
      ? (rec.boring_no || '(no #)')
      : pt.kind === 'core'
        ? ('Core ' + (rec.core_no || rec.test_no || ''))
        : pt.kind === 'concrete'
          ? (rec.test_no || rec.id || 'Concrete')
          : (rec.test_no || '(no #)');
    const desc = pt.kind === 'boring'
      ? ((rec.location || '') + (pt.depth ? ' · ' + pt.depth : ''))
      : ((rec.pour_location || rec.location || rec.road || '') + (rec.contract ? ' · ' + rec.contract : ''));
    return '  <Placemark>\n    <name>' + mapEscHtml(name) + '</name>\n    <description>' + mapEscHtml(desc) + '</description>\n    <Point><coordinates>' + pt.lng + ',' + pt.lat + ',0</coordinates></Point>\n  </Placemark>';
  }).filter(Boolean).join('\n');
  if (!placemarks) {
    showToast('No coordinates to export', 'info');
    return;
  }
  const kml = '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n  <name>MapTrak</name>\n' + placemarks + '\n</Document>\n</kml>';
  const a = document.createElement('a');
  a.href = 'data:application/vnd.google-earth.kml+xml,' + encodeURIComponent(kml);
  a.download = 'maptrak.kml';
  a.click();
}

const GEOTRAK_ACCESS_KEY = 'labtrak_geotrak_access';
const GEOTRAK_SQL = `-- GeoTrak map points source of truth. Run once in the Supabase SQL editor.
-- Map points (borings, pavement cores, and job metadata) live here. This is
-- the only copy that counts for every device and every LabTrak login.
-- Browser storage is only a cache. If this database is unreachable, GeoTrak
-- shows an error instead of treating the device cache as the working list.
-- Adds created_by / updated_by / updated_at.
-- Auth stays LabTrak: labtrak_sb_url / labtrak_sb_anon_key.
-- RLS uses geotrak_office_grant() so only a GeoTrak login can read or write.
-- geotrak_office already holds the office Drive client_id and folder_url.
-- ~4GB reference layers are not stored here. They stay on Google Drive.
-- Safe to run again. Existing rows are kept.

CREATE TABLE IF NOT EXISTS public.geotrak_map_points (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL DEFAULT 'boring',
  job         TEXT NOT NULL DEFAULT '',
  boring_no   TEXT NOT NULL DEFAULT '',
  lat         DOUBLE PRECISION,
  lon         DOUBLE PRECISION,
  payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by  TEXT NOT NULL DEFAULT '',
  updated_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at  TIMESTAMPTZ
);

ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'boring';
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS job TEXT NOT NULL DEFAULT '';
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS boring_no TEXT NOT NULL DEFAULT '';
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS lon DOUBLE PRECISION;
ALTER TABLE public.geotrak_map_points
  ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_geotrak_map_points_kind
  ON public.geotrak_map_points (kind) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_geotrak_map_points_job
  ON public.geotrak_map_points (job) WHERE deleted_at IS NULL;

DO $$
BEGIN
  IF to_regprocedure('public.set_updated_at()') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_geotrak_map_points_updated_at ON public.geotrak_map_points';
    EXECUTE 'CREATE TRIGGER trg_geotrak_map_points_updated_at BEFORE UPDATE ON public.geotrak_map_points FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
  END IF;
END $$;

ALTER TABLE public.geotrak_map_points ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "geotrak_map_points read" ON public.geotrak_map_points;
DROP POLICY IF EXISTS "geotrak_map_points write" ON public.geotrak_map_points;
DROP POLICY IF EXISTS "geotrak_map_points update" ON public.geotrak_map_points;
DROP POLICY IF EXISTS "geotrak_map_points no hard delete" ON public.geotrak_map_points;
CREATE POLICY "geotrak_map_points read" ON public.geotrak_map_points
  FOR SELECT TO authenticated
  USING (public.geotrak_office_grant() IN ('user', 'admin'));
CREATE POLICY "geotrak_map_points write" ON public.geotrak_map_points
  FOR INSERT TO authenticated
  WITH CHECK (public.geotrak_office_grant() IN ('user', 'admin'));
CREATE POLICY "geotrak_map_points update" ON public.geotrak_map_points
  FOR UPDATE TO authenticated
  USING (public.geotrak_office_grant() IN ('user', 'admin'))
  WITH CHECK (public.geotrak_office_grant() IN ('user', 'admin'));
CREATE POLICY "geotrak_map_points no hard delete" ON public.geotrak_map_points
  FOR DELETE TO authenticated USING (FALSE);

REVOKE ALL ON TABLE public.geotrak_map_points FROM anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.geotrak_map_points TO authenticated;

NOTIFY pgrst, 'reload schema';
`;

function readGeoTrakAccessMap() {
  try { return JSON.parse(localStorage.getItem(GEOTRAK_ACCESS_KEY) || '{}'); }
  catch (e) { return {}; }
}
function writeGeoTrakAccessMap(map) {
  localStorage.setItem(GEOTRAK_ACCESS_KEY, JSON.stringify(map || {}));
}
function clearGeoTrakOfficeCache() {
  ['geotrak_drive_client_id', 'geotrak_drive_folder_id', 'geotrak_drive_folder_name'].forEach(function (key) {
    try { localStorage.removeItem(key); } catch (e) {}
  });
}
clearGeoTrakOfficeCache();
function geotrakGrantFor(user) {
  if (!user || !user.id) return null;
  const row = readGeoTrakAccessMap()[user.id];
  if (row && row.role === 'none') return null;
  if (row && (row.role === 'admin' || row.role === 'user')) return row;
  if (user.role === 'admin') return { role: 'admin' };
  return null;
}
function userCanOpenGeoTrak(user) {
  return !!geotrakGrantFor(user || (typeof currentUser === 'object' ? currentUser : null));
}
function userCanAssignGeoTrak(user) {
  const u = user || currentUser;
  if (!u) return false;
  if (u.role === 'admin') return true;
  const g = geotrakGrantFor(u);
  return !!(g && g.role === 'admin');
}
function refreshGeoTrakTile() {
  const tile = document.getElementById('home-app-geotrak');
  if (tile) tile.hidden = !userCanOpenGeoTrak(currentUser);
}
function openGeoTrak() {
  if (currentUser?.role === 'ccrl') return;
  if (!userCanOpenGeoTrak(currentUser)) return;
  window.location.href = 'geotrak/';
}
function geotrakSelectValue(row) {
  if (!row || !row.role || row.role === 'none') return 'none';
  if (row.role === 'admin') return 'admin';
  return 'user';
}
function displayedGeoTrakGrant(user, map) {
  if (map && map[user.id]) return map[user.id];
  if (user.role === 'admin') return { role: 'admin' };
  return { role: 'none' };
}

async function renderGeoTrakAccess() {
  const el = document.getElementById('geotrakAccessList');
  if (!el) return;
  const users = (await getUsers()).filter(u => u && u.role !== 'supplier' && u.role !== 'pm' && u.role !== 'consultant');
  const map = readGeoTrakAccessMap();
  if (!users.length) {
    el.innerHTML = '<div style="font-family:var(--mono);font-size:10px;color:var(--muted);">No people yet.</div>';
    return;
  }
  el.innerHTML = users.map(u => {
    const grant = displayedGeoTrakGrant(u, map);
    const value = geotrakSelectValue(grant);
    const opts = [
      ['none', 'No GeoTrak'],
      ['user', 'GeoTrak'],
      ['admin', 'GeoTrak admin']
    ].map(([v, label]) => '<option value="' + v + '"' + (v === value ? ' selected' : '') + '>' + label + '</option>').join('');
    return '<div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:12px;margin-bottom:10px;">' +
      '<div style="font-family:var(--mono);font-size:12px;font-weight:700;color:var(--accent2);">' + ctEsc(u.name || u.id) + '</div>' +
      '<div style="font-family:var(--mono);font-size:9px;color:var(--muted);margin-bottom:8px;">' + ctEsc((ROLE_DEFS[u.role] || {}).label || u.role || '') + '</div>' +
      '<select data-gt-user="' + ctEsc(u.id) + '" data-gt-role="' + ctEsc(u.role || '') + '" ' +
      'style="width:100%;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:6px;padding:8px;font-family:var(--mono);font-size:11px;">' +
      opts + '</select></div>';
  }).join('');
  const note = document.getElementById('geotrakAccessNote');
  if (note) {
    note.textContent = window.__geotrakSqlNeeded
      ? 'Saved on this browser. Copy the GeoTrak SQL and run it once so a person on another computer can open GeoTrak after they sign in to LabTrak.'
      : 'Copy the GeoTrak SQL and run it once in Supabase so GeoTrak stays closed until someone signs in to LabTrak. Save still copies this list to the server.';
  }
}

async function saveGeoTrakAccess() {
  const root = document.getElementById('geotrakAccessList');
  if (!root) return;
  const map = {};
  root.querySelectorAll('select[data-gt-user]').forEach(sel => {
    const id = sel.getAttribute('data-gt-user');
    const v = sel.value;
    if (v === 'none') {
      if (sel.getAttribute('data-gt-role') === 'admin') map[id] = { role: 'none' };
      return;
    }
    map[id] = { role: v === 'admin' ? 'admin' : 'user' };
  });
  writeGeoTrakAccessMap(map);
  const pushed = await pushGeoTrakAccess(map);
  refreshGeoTrakTile();
  if (typeof applyRoleUI === 'function' && currentUser) applyRoleUI(currentUser.role);
  const note = document.getElementById('geotrakAccessNote');
  if (note) {
    note.textContent = pushed
      ? 'Saved. Assigned people see GeoTrak on the home screen.'
      : 'Saved on this browser. Copy the GeoTrak SQL and run it once so a person on another computer can open GeoTrak after they sign in to LabTrak.';
  }
  if (typeof showToast === 'function') showToast(pushed ? 'GeoTrak access saved' : 'GeoTrak access saved on this browser', 'success');
}

async function pushGeoTrakAccess(map) {
  if (typeof db === 'undefined' || !db) return false;
  try {
    const now = new Date().toISOString();
    const rows = Object.keys(map).map(id => ({
      user_id: id,
      geotrak_role: map[id].role,
      updated_at: now
    }));
    const existing = await db.from('geotrak_access').select('user_id');
    if (existing.error) {
      window.__geotrakSqlNeeded = true;
      return false;
    }
    const keep = new Set(Object.keys(map));
    const drop = (existing.data || []).map(r => r.user_id).filter(id => !keep.has(id));
    if (drop.length) await db.from('geotrak_access').delete().in('user_id', drop);
    if (rows.length) {
      const up = await db.from('geotrak_access').upsert(rows, { onConflict: 'user_id' });
      if (up.error) { window.__geotrakSqlNeeded = true; return false; }
    }
    window.__geotrakSqlNeeded = false;
    return true;
  } catch (e) {
    window.__geotrakSqlNeeded = true;
    return false;
  }
}

async function pullGeoTrakAccess() {
  if (typeof db === 'undefined' || !db) return;
  try {
    const res = await db.from('geotrak_access').select('user_id,geotrak_role');
    if (res.error) { window.__geotrakSqlNeeded = true; return; }
    window.__geotrakSqlNeeded = false;
    if (!res.data || !res.data.length) return;
    const map = {};
    res.data.forEach(row => {
      map[row.user_id] = { role: row.geotrak_role || 'none' };
    });
    writeGeoTrakAccessMap(map);
    refreshGeoTrakTile();
  } catch (e) {
    window.__geotrakSqlNeeded = true;
  }
}

function showGeoTrakAccessSection() {
  const sect = document.getElementById('geotrakAccessSection');
  if (!sect) return;
  const show = userCanAssignGeoTrak(currentUser);
  sect.style.display = show ? 'block' : 'none';
  if (show) {
    renderGeoTrakAccess();
    pullGeoTrakAccess().then(() => { if (userCanAssignGeoTrak(currentUser)) renderGeoTrakAccess(); });
  }
}
