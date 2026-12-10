#!/usr/bin/env node
// LabTrak smoke test: page loads with external network blocked, no uncaught errors,
// no unexpected console.error, no local 404s, key functions/globals exist.
// Run: node tests/smoke/labtrak-smoke.mjs   (SKIPs with exit 0 when Chrome is missing)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const cfg = JSON.parse(fs.readFileSync(path.join(here, 'labtrak-smoke.config.json'), 'utf8'));

const run = await withLabtrakPage(root, ({ evaluate }) => evaluate(`(async () => {
  const has = n => { try { return typeof (0, eval)(n) === 'function'; } catch (e) { return false; } };
  const def = n => { try { (0, eval)(n); return true; } catch (e) { return false; } };
  return {
    missing: ${JSON.stringify(cfg.functions)}.filter(n => !has(n)),
    globals: ${JSON.stringify(cfg.globals)}.filter(n => !def(n)),
    build: typeof APP_BUILD === 'string' ? APP_BUILD : null,
    borelog: typeof BORELOG_BUILD === 'string' ? BORELOG_BUILD : null,
    views: document.querySelectorAll('[id$="-view"]').length,
    serviceWorkers: navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : -1,
  };
})()`), { settleMs: Number(process.env.SMOKE_SETTLE_MS || 4000) });

if (run.skipped) { console.log('SKIP labtrak-smoke: ' + run.skipped); process.exit(0); }
const out = run.value;
const allow = (cfg.allowConsoleErrors || []).map(s => new RegExp(s));
const failures = run.errors.filter(e => !allow.some(r => r.test(e)));
if (out.missing.length) failures.push('missing functions: ' + out.missing.join(', '));
if (out.globals.length) failures.push('missing globals: ' + out.globals.join(', '));
if (run.missing404.length) failures.push('local 4xx: ' + run.missing404.join(', '));
if (!out.build) failures.push('APP_BUILD not defined');
if (out.views < cfg.minViews) failures.push(`only ${out.views} views (expected >= ${cfg.minViews})`);
console.log(`labtrak-smoke: build=${out.build} borelog=${out.borelog} views=${out.views} sw=${out.serviceWorkers} ` +
  `functions=${cfg.functions.length} consoleErrors=${run.errors.length} blocked=${run.blocked.join(',') || 'none'}`);
if (failures.length) { console.error('FAIL labtrak-smoke\n  ' + failures.join('\n  ')); process.exit(1); }
console.log('PASS labtrak-smoke');
