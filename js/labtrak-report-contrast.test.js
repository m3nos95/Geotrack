'use strict';
// LabTrak report logo + contrast (build 2026.12.81-qr-sticker-select).
// 1. Report banners get the tenant DelDOT lockup from getLogoSrc(), not the nav <img> that is
//    only painted later.
// 2. The Borrow Count Report banner carries the DelDOT logo like every other report.
// 3. Report sheets inside #concrete-view.lt-theme (Concrete DMF-13 / DMP-15 and Mix Design
//    Approval) reset table td/th to black ink on paper, while pass/fail colours stay.
// 4. LB-44 sieve labels (.s-lbl) on report paper are dark ink, not the muted app grey.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { ROOT, readLabtrakSource } = require('./test-support/labtrak-source');

const src = readLabtrakSource();
const css = fs.readFileSync(path.join(ROOT, 'css', 'labtrak.css'), 'utf8');

// 1
const logoFn = src.slice(src.indexOf('function getLogoSrc()'), src.indexOf('function getLogoSrc()') + 900);
assert.ok(logoFn.includes('LT_TENANT.logo.lockup'), 'getLogoSrc returns the tenant lockup');
assert.ok(logoFn.indexOf('LT_TENANT.logo.lockup') < logoFn.indexOf('.nav-logo img'), 'tenant lockup is preferred over the nav logo img');
assert.ok(/function ddRptBanner[\s\S]{0,200}getLogoSrc\(\)/.test(src), 'ddRptBanner uses getLogoSrc');

// 2
const bi = src.indexOf('<div class="big">BORROW COUNT REPORT'); const borrow = src.slice(bi - 600, bi);
assert.ok(borrow.includes('getLogoSrc()'), 'Borrow Count Report banner includes the DelDOT logo');

// 3
const fix = css.slice(css.indexOf('Report sheets keep black ink'));
assert.ok(fix.length > 100, 'report contrast fix block present in css/labtrak.css');
assert.ok(/#concrete-view \.dd-rpt table td:not\(\[style\*="color"\]\)[\s\S]{0,200}color: #111 !important;/.test(fix), 'concrete report td text is black ink');
assert.ok(/#mixApprovalSheet \.dd-rpt table td:not\(\[style\*="color"\]\)/.test(fix), 'mix approval td text is black ink');
assert.ok(/#concrete-view \.dd-rpt table th[\s\S]{0,300}background: #d0d8e4 !important;/.test(fix), 'concrete report th back to paper header');
assert.ok(/td\.td-pass[\s\S]{0,80}#166534 !important/.test(fix) && /td\.td-fail[\s\S]{0,80}#991b1b !important/.test(fix), 'pass/fail colours kept');

// 4
assert.ok(/\.dd-rpt \.sieve-row \.s-lbl[\s\S]{0,200}color: #111;/.test(css), 'LB-44 sieve labels are dark ink');

console.log('ok labtrak-report-contrast');
