#!/usr/bin/env node
// LabTrak smoke test: page loads with external network blocked, no uncaught errors,
// no unexpected console.error, no local 404s, key functions/globals exist.
// Fail if the service worker does not register. After ready, reload with origin
// fetches failed and assert APP_BUILD is still defined (offline shell).
// Run: node tests/smoke/labtrak-smoke.mjs   (SKIPs with exit 0 when Chrome is missing)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const cfg = JSON.parse(fs.readFileSync(path.join(here, 'labtrak-smoke.config.json'), 'utf8'));

const run = await withLabtrakPage(root, async ({ evaluate, goOffline, reload }) => {
  const out = await evaluate(`(async () => {
    const has = n => { try { return typeof (0, eval)(n) === 'function'; } catch (e) { return false; } };
    const def = n => { try { (0, eval)(n); return true; } catch (e) { return false; } };
    let serviceWorkers = navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : -1;
    if (navigator.serviceWorker) {
      try {
        const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('sw ready timeout')), 15000));
        await Promise.race([navigator.serviceWorker.ready, timeout]);
        if (!navigator.serviceWorker.controller) {
          await Promise.race([
            new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })),
            new Promise(r => setTimeout(r, 5000)),
          ]);
        }
        serviceWorkers = (await navigator.serviceWorker.getRegistrations()).length;
      } catch (e) {}
    }
    return {
      missing: ${JSON.stringify(cfg.functions)}.filter(n => !has(n)),
      // Lazy modules (js/core/lazy.js): load them all, then their functions must be real (not stubs).
      lazyMissing: await (async () => {
        if (typeof ltLoadModule !== 'function') return ['ltLoadModule'];
        try { await Promise.all(Object.keys(LT_LAZY_MODULES).map(ltLoadModule)); } catch (e) { return ['load: ' + e.message]; }
        const real = n => { try { const f = (0, eval)(n); return typeof f === 'function' && !f.__ltLazyStub; } catch (e) { return false; } };
        return ${JSON.stringify(cfg.lazyFunctions || [])}.filter(n => !real(n));
      })(),
      globals: ${JSON.stringify(cfg.globals)}.filter(n => !def(n)),
      build: typeof APP_BUILD === 'string' ? APP_BUILD : null,
      borelog: typeof BORELOG_BUILD === 'string' ? BORELOG_BUILD : null,
      views: document.querySelectorAll('[id$="-view"]').length,
      serviceWorkers,
    };
  })()`);
  let offlineBuild = null;
  if (out.serviceWorkers >= 1) {
    goOffline();
    await reload();
    offlineBuild = await evaluate(`typeof APP_BUILD === 'string' ? APP_BUILD : null`);
  }
  return Object.assign(out, { offlineBuild });
}, { settleMs: Number(process.env.SMOKE_SETTLE_MS || 4000) });

if (run.skipped) { console.log('SKIP labtrak-smoke: ' + run.skipped); process.exit(0); }
const out = run.value;
const allow = (cfg.allowConsoleErrors || []).map(s => new RegExp(s));
const failures = run.errors.filter(e => !allow.some(r => r.test(e)));
if (out.missing.length) failures.push('missing functions: ' + out.missing.join(', '));
if (out.lazyMissing.length) failures.push('missing lazy functions: ' + out.lazyMissing.join(', '));
if (out.globals.length) failures.push('missing globals: ' + out.globals.join(', '));
if (run.missing404.length) failures.push('local 4xx: ' + run.missing404.join(', '));
if (!out.build) failures.push('APP_BUILD not defined');
if (out.views < cfg.minViews) failures.push(`only ${out.views} views (expected >= ${cfg.minViews})`);
if (out.serviceWorkers < 1) failures.push('service worker did not register (sw=' + out.serviceWorkers + ')');
if (out.serviceWorkers >= 1 && !out.offlineBuild) failures.push('offline reload did not define APP_BUILD');
console.log(`labtrak-smoke: build=${out.build} borelog=${out.borelog} views=${out.views} sw=${out.serviceWorkers} ` +
  `offlineBuild=${out.offlineBuild} functions=${cfg.functions.length} consoleErrors=${run.errors.length} blocked=${run.blocked.join(',') || 'none'}`);
if (failures.length) { console.error('FAIL labtrak-smoke\n  ' + failures.join('\n  ')); process.exit(1); }
console.log('PASS labtrak-smoke');
