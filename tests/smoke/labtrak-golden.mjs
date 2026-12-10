#!/usr/bin/env node
// LabTrak calc golden test. Loads the real page in headless Chrome, runs golden/calc-cases.js
// in the page, and compares against golden/calc-golden.json. Characterization test: it pins
// today's numbers so refactors (file splits, tenant config) cannot change a result.
//   node tests/smoke/labtrak-golden.mjs            # compare
//   UPDATE_GOLDEN=1 node tests/smoke/labtrak-golden.mjs   # rewrite (only in a PR that MEANS to change a calc)
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const cases = fs.readFileSync(path.join(here, 'golden', 'calc-cases.js'), 'utf8');
const goldenFile = path.join(here, 'golden', 'calc-golden.json');

const run = await withLabtrakPage(root, ({ evaluate }) => evaluate(cases));
if (run.skipped) { console.log('SKIP labtrak-golden: ' + run.skipped); process.exit(0); }
const actual = run.value;
if (process.env.UPDATE_GOLDEN || !fs.existsSync(goldenFile)) {
  fs.writeFileSync(goldenFile, JSON.stringify(actual, null, 2) + '\n');
  console.log('labtrak-golden: wrote ' + path.relative(root, goldenFile));
  process.exit(0);
}
const expected = JSON.parse(fs.readFileSync(goldenFile, 'utf8'));
try {
  assert.deepStrictEqual(actual, expected);
} catch (e) {
  console.error('FAIL labtrak-golden: calc output changed\n' + String(e.message).slice(0, 4000));
  process.exit(1);
}
const count = (o) => Object.keys(o || {}).length;
console.log(`PASS labtrak-golden: aggTypes=${count(actual.aggregate)} nests=${count(actual.soil)} borrow=${count(actual.borrow)} lb68Rows=${actual.dom.lb68Rows.length} break=${actual.dom.breakStrength ? 'yes' : 'no'} nuclear=${count(actual.dom.nuclear)}`);
