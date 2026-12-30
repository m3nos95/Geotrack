'use strict';
// Reprinting opens the same QR slip as the first print, without changing sample data.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'deldot-sampletrack.html'), 'utf8');

function chunk(start, end) {
  const a = html.indexOf(start);
  const b = html.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'missing ' + start);
  return html.slice(a, b);
}

const storage = new Map();
const elements = {};
function el(id) {
  if (!elements[id]) {
    elements[id] = {
      id, style: {}, dataset: {}, textContent: '', innerHTML: '',
      querySelector() { return this.child || null; },
      scrollIntoView() {}
    };
  }
  return elements[id];
}
const generated = [];
const previews = [];
const toasts = [];
let dbCalls = 0;
let dbResult = { data: null, error: { message: 'not found' } };

function QRCode(holder, opts) {
  generated.push(opts.text);
  const target = holder === el('qrcode-container') ? null : holder;
  const image = { tagName: 'CANVAS', toDataURL: () => 'data:image/png;base64,' + Buffer.from(opts.text).toString('base64') };
  if (target) target.child = image;
  else el('qrcode-container').child = image;
}
QRCode.CorrectLevel = { M: 1 };

const soil = { id:'soil-1', test_no:'588', test_category:'soil', contract:'C-1', material_type:'209C', location:'North', date_sampled:'2026-12-30' };
const agg = { id:'agg-1', test_no:'1304', test_category:'aggregate', contract:'C-2', material_type:'GABC', location:'Plant', date_sampled:'2026-12-30' };

const ctx = {
  console, Buffer, URL, setTimeout, clearTimeout, setInterval, clearInterval,
  QRCode,
  LT_TENANT: { labShortName:'Test Lab' },
  ROLE_DEFS: {},
  currentUser: { id:'u', role:'admin' },
  allSamples: [soil, agg],
  navigator: { onLine:true },
  db: { from() {
    dbCalls++;
    const chain = { select(){return chain;}, eq(){return chain;}, single: async () => dbResult };
    return chain;
  } },
  window: { location: { href:'https://lab.example/app.html?sample=old' } },
  localStorage: {
    getItem: k => storage.has(k) ? storage.get(k) : null,
    setItem: (k,v) => storage.set(k,String(v))
  },
  document: {
    getElementById: el,
    createElement: () => ({ child:null, querySelector(sel) { return sel === 'canvas' ? this.child : null; } }),
    querySelector(sel) {
      return sel === '#qrcode-container canvas' ? (el('qrcode-container').child || null) : null;
    }
  },
  labtrakFormatDate: v => v || '',
  samplesReadAllowed: () => !!ctx.currentUser,
  showToast: (msg,type) => toasts.push({msg,type}),
  offlineQueueGet: () => JSON.parse(storage.get('labtrak_offline_queue') || '[]'),
  labtrakOfflineApi: () => require('./labtrak-offline-samples.js'),
  _loadScript() {}
};
vm.createContext(ctx);
vm.runInContext(
  chunk('function printQRLabel(', 'function updateTestCategoryUI()') + '\n' +
  chunk('function showQR(sample)', '// NOTE: clearFieldForm()'),
  ctx
);
ctx.labtrakShowQrReprintPreview = (sample, markup) => previews.push({ id:sample.id, markup });

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log('ok   ' + name);
}

function content(markup) {
  return markup.split('<body>')[1].split('<script>')[0].replace('</body></html>','');
}

(async () => {
  await check('soil and aggregate reprints match the original slip byte for byte', async () => {
    for (const sample of [soil, agg]) {
      let original = '';
      ctx.window.open = () => ({ document: { write(s){ original=s; }, close(){} } });
      ctx.showQR(sample);
      ctx.printQRLabel();
      assert.ok(original.includes('QR Label'));
      const cardBefore = el('qrTestNo').textContent;
      assert.strictEqual(await ctx.reprintSampleQrSlip(sample.id), true);
      const last = previews[previews.length-1];
      assert.strictEqual(last.id, sample.id);
      assert.strictEqual(content(last.markup), content(original));
      assert.ok(!last.markup.includes('<script>'));
      assert.strictEqual(generated[generated.length-1], 'https://lab.example/app.html?sample=' + sample.id);
      assert.strictEqual(el('qrTestNo').textContent, cardBefore);
    }
    assert.strictEqual(dbCalls, 0);
    assert.strictEqual((html.match(/<title>QR Label<\/title>/g) || []).length, 1);
  });

  await check('offline reprint reads the device cache and queued drafts without writes', async () => {
    ctx.navigator.onLine = false;
    const cached = { ...agg, id:'cached-1', test_no:'700' };
    const draft = { ...soil, id:'draft-1', test_no:'701', _offline:true };
    storage.set('labtrak_cached_samples', JSON.stringify([cached]));
    storage.set('labtrak_offline_queue', JSON.stringify([
      { table:'samples', op:'insert', payload:draft, matchId:draft.id },
      { table:'samples', op:'update', payload:{material_type:'Updated'}, matchId:cached.id }
    ]));
    const before = JSON.stringify([...storage]);
    assert.strictEqual(await ctx.reprintSampleQrSlip('cached-1'), true);
    assert.ok(previews[previews.length-1].markup.includes('Updated'));
    assert.strictEqual(await ctx.reprintSampleQrSlip('draft-1'), true);
    assert.strictEqual(previews[previews.length-1].id, 'draft-1');
    assert.strictEqual(await ctx.reprintSampleQrSlip('missing'), false);
    assert.strictEqual(dbCalls, 0);
    assert.strictEqual(JSON.stringify([...storage]), before);
  });

  await check('online lookup reads one uncached sample and falls back only on network failure', async () => {
    ctx.navigator.onLine = true;
    dbResult = { data:{ ...soil, id:'remote-1' }, error:null };
    assert.strictEqual(await ctx.reprintSampleQrSlip('remote-1'), true);
    assert.strictEqual(ctx.allSamples.length, 2);
    dbResult = { data:null, error:{message:'Failed to fetch'} };
    assert.strictEqual(await ctx.reprintSampleQrSlip('cached-1'), true);
    dbResult = { data:null, error:{message:'permission denied'} };
    assert.strictEqual(await ctx.reprintSampleQrSlip('cached-1'), false);
  });

  await check('staff can reprint; suppliers, PMs, consultants and signed-out users cannot', async () => {
    for (const role of ['admin','section_admin','field','lab','concrete']) {
      ctx.currentUser = { role };
      assert.ok(ctx.labtrakReprintQrButton(soil).includes('Reprint QR slip'), role);
      assert.strictEqual(await ctx.reprintSampleQrSlip(soil.id), true, role);
    }
    const count = previews.length;
    for (const role of ['supplier','pm','consultant','ccrl','core',null]) {
      ctx.currentUser = role ? { role } : null;
      assert.strictEqual(ctx.labtrakReprintQrButton(soil), '', String(role));
      assert.strictEqual(ctx.labtrakReprintQrButton(soil,{menu:true}), '', String(role));
      assert.strictEqual(await ctx.reprintSampleQrSlip(soil.id), false, String(role));
    }
    assert.strictEqual(previews.length,count);
    ctx.currentUser = { role:'admin' };
  });

  await check('deleted records and density-only tests do not produce sample slips', async () => {
    ctx.allSamples.push(
      { ...soil, id:'deleted', deleted_at:'2026-12-30' },
      { ...soil, id:'density', record_kind:'density_test', status:'density' }
    );
    for (const id of ['deleted','density']) {
      const s = ctx.allSamples.find(x => x.id === id);
      assert.strictEqual(ctx.labtrakReprintQrButton(s),'');
      assert.strictEqual(await ctx.reprintSampleQrSlip(id),false);
    }
  });

  await check('reprint controls appear in Soil Lab, Field Control and All Samples', () => {
    const soilSrc = fs.readFileSync(path.join(ROOT,'js/modules/soil-lab.js'),'utf8');
    const fc = fs.readFileSync(path.join(ROOT,'js/modules/field-control.js'),'utf8');
    const samples = fs.readFileSync(path.join(ROOT,'js/modules/samples.js'),'utf8');
    const banner = chunk('<div class="sl-banner-actions">','<div class="sl-testing-by"');
    assert.ok(banner.indexOf('sl_reprint_qr_btn') > banner.indexOf('showActiveSampleHistory()'));
    assert.ok(soilSrc.includes('function slReprintQrSlip()'));
    assert.ok(fc.includes('labtrakReprintQrButton(r.qrSample)'));
    assert.ok(html.includes('id="fc_session_reprint_qr"'));
    assert.ok(html.includes('id="fc_saved_qr_card"'));
    assert.ok(html.includes('id="rpt-reprint-qr-btn"'));
    assert.ok(html.includes('id="sampleHubReprintQr"'));
    assert.ok(samples.includes('labtrakReprintQrButton(s, { menu: true })'));
  });

  await check('special characters in sample data are escaped on reprinted slips', async () => {
    ctx.allSamples.push({ ...soil, id:"x'y", contract:'<b>A&B</b>' });
    const s = ctx.allSamples[ctx.allSamples.length-1];
    const button = ctx.labtrakReprintQrButton(s);
    assert.ok(button.includes("decodeURIComponent('x%27y')"));
    assert.strictEqual(await ctx.reprintSampleQrSlip(s.id),true);
    assert.ok(previews[previews.length-1].markup.includes('&lt;b&gt;A&amp;B&lt;/b&gt;'));
  });

  console.log('qr-slip-reprint: ' + passed + ' checks passed');
})().catch(err => { console.error(err); process.exit(1); });
