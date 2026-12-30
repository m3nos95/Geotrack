'use strict';
// LabTrak service worker: after one online visit, reload while offline still
// opens the shell (HTML + split JS/CSS/fonts). Repo-root file so max scope is
// /Geotrack/ on Pages (a worker under js/ cannot control deldot-sampletrack.html).
var APP_BUILD = '2026.12.99-home-no-recent'; // must equal page APP_BUILD / EXPECTED_APP_BUILD
var CACHE = 'labtrak-' + APP_BUILD;

var REQUIRED_REL = [
  'deldot-sampletrack.html',
  'index.html',
  'js/lt-icons.js?v=2026.12.99-home-no-recent',
  'js/modules/proctor.js?v=2026.12.99-home-no-recent',
  'js/modules/field-control.js?v=2026.12.99-home-no-recent',
  'js/modules/home-hub.js?v=2026.12.99-home-no-recent',
  'js/modules/contrak.js?v=2026.12.99-home-no-recent',
  'js/modules/borelog-store.js?v=2026.12.99-home-no-recent',
  'js/modules/maptrak.js?v=2026.12.99-home-no-recent',
  'js/modules/concrete.js?v=2026.12.99-home-no-recent',
  'js/modules/mix-designs.js?v=2026.12.99-home-no-recent',
  'js/modules/sources.js?v=2026.12.99-home-no-recent',
  'config/tenant.js?v=2026.12.99-home-no-recent',
  'js/core/lazy.js?v=2026.12.99-home-no-recent',
  'js/core/helpers.js?v=2026.12.99-home-no-recent',
  'js/core/data.js?v=2026.12.99-home-no-recent',
  'js/core/supabase.js?v=2026.12.99-home-no-recent',
  'js/core/sync.js?v=2026.12.99-home-no-recent',
  'js/core/theme.js?v=2026.12.99-home-no-recent',
  'js/core/auth.js?v=2026.12.99-home-no-recent',
  'js/core/approvals.js?v=2026.12.99-home-no-recent',
  'js/core/guided-engine.js?v=2026.12.99-home-no-recent',
  'js/modules/guided-flows-fc.js?v=2026.12.99-home-no-recent',
  'js/modules/guided-flows-concrete.js?v=2026.12.99-home-no-recent',
  'js/modules/guided-flows-soil.js?v=2026.12.99-home-no-recent',
  'js/modules/guided-flows-etickets.js?v=2026.12.99-home-no-recent',
  'js/modules/guided-flows-portals.js?v=2026.12.99-home-no-recent',
  'js/modules/guided-flows-ops.js?v=2026.12.99-home-no-recent',
  'js/modules/guided-flows-admin.js?v=2026.12.99-home-no-recent',
  'js/core/offline.js?v=2026.12.99-home-no-recent',
  'js/modules/samples.js?v=2026.12.99-home-no-recent',
  'js/modules/soil-lab.js?v=2026.12.99-home-no-recent',
  'js/modules/admin.js?v=2026.12.99-home-no-recent',
  'sql/borelog.sql?v=2026.12.99-home-no-recent',
  'sql/concrete-tickets.sql?v=2026.12.99-home-no-recent',
  'sql/eticket-review.sql?v=2026.12.99-home-no-recent',
  'sql/eticket-upgrade.sql?v=2026.12.99-home-no-recent',
  'sql/glossary-project.sql?v=2026.12.99-home-no-recent',
  'sql/glossary.sql?v=2026.12.99-home-no-recent',
  'sql/labtrak-source.sql?v=2026.12.99-home-no-recent',
  'sql/mix-company.sql?v=2026.12.99-home-no-recent',
  'sql/mix-designs.sql?v=2026.12.99-home-no-recent',
  'sql/people-directory.sql?v=2026.12.99-home-no-recent',
  'sql/r18.sql?v=2026.12.99-home-no-recent',
  'sql/supplier-profiles.sql?v=2026.12.99-home-no-recent',
  'sql/supplier-role.sql?v=2026.12.99-home-no-recent',
  'js/r18-methods.js?v=20261209c',
  'js/r18-scope.js?v=2026.12.99-home-no-recent',
  'js/r18-checklists.js?v=2026.12.99-home-no-recent',
  'js/modules/r18-app.js?v=2026.12.99-home-no-recent',
  'js/modules/r18-checklists-ui.js?v=2026.12.99-home-no-recent',
  'js/labtrak-glossary.js?v=20261208d',
  'js/labtrak-offline-samples.js?v=20261207c',
  'js/labtrak-delta.js?v=2026.12.99-home-no-recent',
  'js/next-sample.js?v=20261207b',
  'js/hand-sheet.js?v=20261204a',
  'js/hand-sheet-page.js?v=20261208c',
  'js/concrete-ticket.js?v=2026.12.99-home-no-recent',
  'js/concrete-ticket-page.js?v=2026.12.99-home-no-recent',
  'js/supplier-portal.js?v=2026.12.99-home-no-recent',
  'js/people-directory.js?v=2026.12.99-home-no-recent',
  'css/labtrak.css?v=2026.12.99-home-no-recent',
  'css/motion.css?v=2026.12.99-home-no-recent',
  'css/lt-theme.css?v=2026.12.99-home-no-recent',
  'css/fc-theme.css?v=2026.12.99-home-no-recent',
  'css/guided-mode.css?v=2026.12.99-home-no-recent',
  'css/layout-field.css?v=2026.12.99-home-no-recent',
  'js/layout-field.js?v=2026.12.99-home-no-recent',
  'css/layout-concrete.css?v=2026.12.99-home-no-recent',
  'js/layout-concrete.js?v=2026.12.99-home-no-recent',
  'css/r18-checklists.css?v=2026.12.99-home-no-recent',
  'css/layout-general.css?v=2026.12.99-home-no-recent',
  'js/layout-general.js?v=2026.12.99-home-no-recent',
  'fonts/dm-mono-400.woff2?v=2026.12.99-home-no-recent',
  'fonts/dm-mono-500.woff2?v=2026.12.99-home-no-recent',
  'fonts/roboto-condensed-400.woff2?v=2026.12.99-home-no-recent',
  'fonts/roboto-condensed-600.woff2?v=2026.12.99-home-no-recent',
  'fonts/roboto-condensed-700.woff2?v=2026.12.99-home-no-recent',
  'fonts/inter-400.woff2?v=2026.12.99-home-no-recent',
  'fonts/inter-500.woff2?v=2026.12.99-home-no-recent',
  'fonts/inter-600.woff2?v=2026.12.99-home-no-recent',
  'fonts/inter-700.woff2?v=2026.12.99-home-no-recent',
  'psa/assets/deldot-logo.png',
  // Installable app (PWA): manifest + icons, so an installed LabTrak opens offline.
  'labtrak.webmanifest',
  'icons/labtrak-icon-192.png',
  'icons/labtrak-icon-512.png',
  'icons/labtrak-icon-maskable-512.png',
  'icons/labtrak-apple-touch-icon-180.png'
];

var OPTIONAL_CDN = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js',
  'https://cdn.tailwindcss.com',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://cdnjs.cloudflare.com/ajax/libs/proj4js/2.11.0/proj4.min.js'
];

function scopeUrl(rel) {
  return new URL(rel, self.registration.scope).href;
}

function requiredUrls() {
  return REQUIRED_REL.map(scopeUrl);
}

function assetPathSet() {
  var set = {};
  var i;
  for (i = 0; i < REQUIRED_REL.length; i++) {
    var rel = REQUIRED_REL[i];
    if (rel === 'deldot-sampletrack.html' || rel === 'index.html') continue;
    set[rel.split('?')[0]] = true;
  }
  return set;
}

var ASSET_PATHS = null;

function scopePathname() {
  return new URL(self.registration.scope).pathname;
}

function sameOrigin(url) {
  return url.origin === new URL(self.registration.scope).origin;
}

function relativePath(url) {
  if (!sameOrigin(url)) return null;
  var base = scopePathname();
  if (url.pathname.indexOf(base) === 0) return url.pathname.slice(base.length);
  if (url.pathname + '/' === base) return '';
  return null;
}

function isLabtrakHtml(url, rel) {
  if (rel === 'deldot-sampletrack.html' || rel === 'index.html') return true;
  if (rel === '') return true;
  return false;
}

function isVersionedAsset(rel) {
  if (!ASSET_PATHS) ASSET_PATHS = assetPathSet();
  return !!(rel && ASSET_PATHS[rel]);
}

function htmlFallback(request) {
  return caches.match(request).then(function (cached) {
    if (cached) return cached;
    return caches.match(scopeUrl('deldot-sampletrack.html')).then(function (page) {
      if (page) return page;
      return caches.match(scopeUrl('index.html'));
    });
  });
}

function networkFirstHtml(request) {
  return fetch(request).then(function (res) {
    if (res && res.ok) {
      var clone = res.clone();
      caches.open(CACHE).then(function (c) { c.put(request, clone); });
      return res;
    }
    return htmlFallback(request).then(function (cached) {
      return cached || res;
    });
  }).catch(function () {
    return htmlFallback(request).then(function (cached) {
      return cached || new Response('', { status: 503, statusText: 'Offline' });
    });
  });
}

function cacheFirstAsset(request) {
  return caches.match(request).then(function (cached) {
    if (cached) return cached;
    return fetch(request).then(function (res) {
      if (res && res.ok) {
        var clone = res.clone();
        caches.open(CACHE).then(function (c) { c.put(request, clone); });
      }
      return res;
    });
  });
}

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(requiredUrls()).then(function () {
        return Promise.allSettled(OPTIONAL_CDN.map(function (url) {
          return cache.add(url);
        }));
      });
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k !== CACHE;
      }).map(function (k) {
        return caches.delete(k);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  if (e.request.headers.get('Range')) return;

  var url;
  try { url = new URL(e.request.url); } catch (err) { return; }

  // Other origins (CDNs, etc.): do not intercept. Let HTTP cache behave as today.
  if (!sameOrigin(url)) return;

  var rel = relativePath(url);
  if (rel == null) return;

  // GeoTrak / ConTrak / BoreLog: do not respondWith.
  if (rel.indexOf('geotrak/') !== -1 || rel.indexOf('psa/') !== -1 || rel.indexOf('deldot-borelog') !== -1) return;

  if (isLabtrakHtml(url, rel)) {
    e.respondWith(networkFirstHtml(e.request));
    return;
  }

  if (isVersionedAsset(rel)) {
    e.respondWith(cacheFirstAsset(e.request));
    return;
  }
});
