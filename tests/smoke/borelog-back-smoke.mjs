#!/usr/bin/env node
// BoreLog returns to LabTrak from standalone, installed-app, and embedded views after saving edits.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function mockSupabase() {
  const N_PROJECTS = 1, N_BORINGS = 1, N_SAMPLES = 3, MAX_ROWS = 1000, LATENCY = 15;
  const pad = (n, w) => String(n).padStart(w, '0');
  const projects = [], borings = [], samples = [];
  for (let i = 0; i < N_PROJECTS; i++) {
    projects.push({ id: 'p' + pad(i, 4), name: 'Project ' + i, contract: 'T2022' + pad(i, 5), federal_no: '', county: 'Kent', route: 'DE ' + i,
      structure: '', location: 'Dover', contractor: '', rig: '', driller: '', logged_by: '', supervisor: '', reviewed_by: '', date_start: '', date_end: '',
      remarks: '', archived_at: i % 60 === 7 ? '2026-11-01T00:00:00Z' : null, created_by: '', updated_by: '', created_at: '2026-10-01T00:00:00Z',
      updated_at: '2026-10-02T00:00:00Z', deleted_at: i === 400 ? '2026-12-01T00:00:00Z' : null, labtrak_project_id: null });
  }
  for (let i = 0; i < N_BORINGS; i++) {
    borings.push({ id: 'b' + pad(i, 5), project_id: 'p' + pad(i % N_PROJECTS, 4), boring_no: 'B-' + (Math.floor(i / N_PROJECTS) + 1),
      header_data: { state_contract: 'T2022' + pad(i % N_PROJECTS, 5), location: 'Station ' + i, date_started: '2026-10-01', date_completed: '2026-10-02', northing: String(400000 + i), easting: String(600000 + i),
        hammer_wt: '140', hammer_fall: '30', contractor: 'Drill Co', driller: 'A. Driller', remarks: 'x'.repeat(200) },
      created_by: '', updated_by: '', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-02T00:00:00Z', deleted_at: i % 500 === 3 ? '2026-12-01T00:00:00Z' : null });
  }
  for (let i = 0; i < N_SAMPLES; i++) {
    const b = borings[i % N_BORINGS];
    samples.push({ id: 's' + pad(i, 6), boring_id: b.id, project_id: b.project_id, sample_no: Math.floor(i / N_BORINGS) + 1,
      lab_data: { sample_type: 'D', depth_from: Math.floor(i / N_BORINGS) * 2, depth_to: Math.floor(i / N_BORINGS) * 2 + 1.5, blows: ['3', '4', '5', ''],
        n_value_override: '', soft_drive: '', recovery_in: 18, water_level: false, color_code: 'brown', aashto: 'A-4', aashto_override: 'A-4',
        description_override: 'LAZYMARK brown sandy SILT, moist ' + i, remarks: '',
        nm_inputs: { tare: '', wet: '', dry: '' }, ll_inputs: { bottle: '', tare: '', wet: '', dry: '', blows: '', nv: false },
        pl_inputs: { bottle: '', tare: '', wet: '', dry: '', np: false }, sieve_inputs: { total_wt: '', wash_wt: '', sieves: {} } },
      created_by: '', updated_by: '', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-02T00:00:00Z', deleted_at: null });
  }
  const tables = { borelog_projects: projects, borelog_borings: borings, borelog_samples: samples };
  window.__REQ = []; window.__UPSERTS = []; window.__MOCK = { N_PROJECTS, N_BORINGS, N_SAMPLES };
  function builder(table) {
    const st = { cols: '*', filters: [], desc: [], lim: null, after: null, op: 'select', single: false };
    const q = {
      select(c) { st.cols = c || '*'; return q; },
      is(c, v) { st.desc.push('is:' + c); st.filters.push(r => v === null ? r[c] == null : r[c] === v); return q; },
      not(c, op, v) { st.desc.push('not:' + c); st.filters.push(r => !(r[c] == null)); return q; },
      eq(c, v) { st.desc.push('eq:' + c); st.filters.push(r => r[c] === v); return q; },
      in(c, arr) { st.desc.push('in:' + c + '(' + arr.length + ')'); const set = new Set(arr); st.filters.push(r => set.has(r[c])); return q; },
      order() { return q; }, limit(n) { st.lim = n; return q; }, gt(c, v) { st.after = v; return q; },
      update(p) { st.op = 'update'; st.patch = p; return q; },
      upsert(rows) { st.op = 'upsert'; st.rows = rows; return q; },
      maybeSingle() { st.single = true; return q; }, single() { st.single = true; return q; },
      then(res, rej) {
        return new Promise(r => setTimeout(r, LATENCY)).then(() => {
          if (st.op === 'upsert') { window.__UPSERTS.push({ table, rows: st.rows }); return { data: null, error: null }; }
          if (st.op === 'update') { window.__UPSERTS.push({ table, update: st.patch, where: st.desc.join(',') }); return { data: [], error: null }; }
          const src = tables[table];
          if (!src) return { data: st.single ? null : [], error: null };
          let rows = src.filter(r => st.filters.every(f => f(r)));
          rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
          if (st.after != null) rows = rows.filter(r => r.id > st.after);
          rows = rows.slice(0, Math.min(st.lim == null ? MAX_ROWS : st.lim, MAX_ROWS));
          if (st.cols !== '*') { const cols = st.cols.split(','); rows = rows.map(r => { const o = {}; cols.forEach(c => { if (c in r) o[c] = r[c]; }); return o; }); }
          window.__REQ.push({ table, n: rows.length, cols: st.cols, q: st.desc.join(',') });
          return { data: st.single ? (rows[0] || null) : rows, error: null };
        }).then(res, rej);
      }
    };
    return q;
  }
  const user = { id: 'u1', email: 'aaron@example.com', user_metadata: { name: 'Aaron' } };
  const client = {
    auth: {
      getUser: async () => ({ data: { user }, error: null }),
      getSession: async () => ({ data: { session: { user, access_token: 't' } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
    },
    from: builder,
    rpc: async () => ({ data: null, error: null })
  };
  window.supabase = { createClient: () => client };
}


const preScript = '(' + mockSupabase.toString() + ')();' +
  "Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true});";
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function until(evaluate, expr, ms = 15000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < ms) {
    try { if (await evaluate(expr)) return; } catch (e) { last = e; }
    await sleep(100);
  }
  throw new Error('Timed out waiting for ' + expr + (last ? ': ' + last.message : ''));
}

function helper() {
  window.__sleep = ms => new Promise(r => setTimeout(r, ms));
  window.__wait = async (fn, label) => {
    for (let i = 0; i < 150; i++) {
      if (fn()) return;
      await window.__sleep(100);
    }
    throw new Error('Timed out: ' + label);
  };
  window.__edit = async w => {
    await window.__wait(() => {
      try { return w.document.getElementById('app').style.display !== 'none' &&
        w.document.getElementById('blSyncChip').textContent === 'CLOUD'; }
      catch (e) { return false; }
    }, 'BoreLog ready');
    w.eval("currentProjectId=Object.keys(store.getProjects()).find(id=>store.getProject(id).name==='Project 0'); openProject(currentProjectId); 1");
    await window.__wait(() => w.eval("Object.keys(store._all().samples||{}).length>0"), 'samples');
    return w.eval("(function(){ const b=store.getBorings(currentProjectId).find(b=>store.getSamples(b.id).length>=2); currentBoringId=b.id; showView('boring-edit'); return {boring:b.id,samples:store.getSamples(b.id).map(s=>s.id)}; })()");
  };
}
const install = '(' + helper.toString() + ')();1';
const checks = [];

async function runIn(evaluate, fn, arg) {
  return evaluate('(' + fn.toString() + ')(' + JSON.stringify(arg === undefined ? null : arg) + ')');
}

const run = await withLabtrakPage(root, async ({ evaluate, send, origin }) => {
  await evaluate(install);
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const ids = await evaluate('__edit(window)');

  const desktop = await runIn(evaluate, () => {
    const n=document.querySelector('#app > nav'), b=n.firstElementChild;
    const r=b.getBoundingClientRect(), logo=n.querySelector('.nav-logo').getBoundingClientRect();
    return {id:b.id,text:b.textContent.trim(),left:r.left,right:r.right,logo:logo.left,height:r.height};
  });
  assert.strictEqual(desktop.id, 'blBackToLabtrak');
  assert.strictEqual(desktop.text, '← LabTrak');
  assert.ok(desktop.right <= desktop.logo && desktop.height > 0, 'back button is left of the BoreLog logo');

  if (process.env.BORELOG_BACK_SHOT) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(process.env.BORELOG_BACK_SHOT, Buffer.from(shot.data, 'base64'));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const phone = await runIn(evaluate, () => {
    const b=document.getElementById('blBackToLabtrak'), r=b.getBoundingClientRect();
    const sync=document.getElementById('blSyncWrap').getBoundingClientRect(); return {left:r.left,right:r.right,height:r.height,hit:document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===b,syncLeft:sync.left,syncRight:sync.right};
  });
  assert.ok(phone.left >= 0 && phone.right <= 390 && phone.height >= 32 && phone.hit, 'phone button visible: ' + JSON.stringify(phone));
  assert.ok(phone.syncLeft >= 0 && phone.syncRight <= 390, 'phone sync controls visible: ' + JSON.stringify(phone));
  if (process.env.BORELOG_BACK_PHONE_SHOT) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(process.env.BORELOG_BACK_PHONE_SHOT, Buffer.from(shot.data, 'base64'));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  checks.push('desktop and phone top bar');

  assert.strictEqual(await evaluate('blBackDirty(blBackHeaderFields()).length + blBackDirty(blBackFields($("sampleList"))).length'), 0, 'fresh editor is clean');
  const clean = await runIn(evaluate, () => {
    const before=JSON.stringify(store._all());
    saveBorelogPendingEdits();
    return before===JSON.stringify(store._all());
  });
  assert.ok(clean, 'no extra save when nothing changed');
  checks.push('unchanged editor is not rewritten');

  const failed = await runIn(evaluate, async (ids) => {
    window.__ids=ids;
    $('bh_remarks').value='Header edit retained';
    $('s_rem_'+ids.samples[0]).value='First sample edit';
    $('s_rem_'+ids.samples[1]).value='Second sample edit';
    $('s_hyd_bLa_'+ids.samples[0]).value='16.5';
    const original=_idbPut;
    _idbPut=async()=>{throw new Error('Test storage failure');};
    let result;
    try { result=await returnFromBorelogToLabtrak(); }
    finally { _idbPut=original; }
    return {result,path:location.pathname,disabled:$('blBackToLabtrak').disabled};
  }, ids);
  assert.deepStrictEqual(failed, { result:false, path:'/deldot-borelog-v6-uscs.html', disabled:false });
  checks.push('storage failure keeps BoreLog open');

  const saved = await runIn(evaluate, () => ({
    header:store.getBoring(__ids.boring).remarks,
    first:store.getSample(__ids.samples[0]).remarks,
    second:store.getSample(__ids.samples[1]).remarks,
    hyd:String(store.getBoring(__ids.boring).hyd_L_a)
  }));
  assert.deepStrictEqual(saved,{header:'Header edit retained',first:'First sample edit',second:'Second sample edit',hyd:'16.5'});
  checks.push('header and multiple sample edits saved');

  await runIn(evaluate, () => {
    $('bh_remarks').value='Hidden editor edit';
    openProjectModal(currentProjectId);
    $('pm_remarks').value='Project edit';
    showView('projects');
    document.getElementById('blBackToLabtrak').click();
    return 1;
  });
  await until(evaluate, "location.pathname === '/deldot-sampletrack.html' && document.readyState !== 'loading'");
  assert.strictEqual(await evaluate('location.search + location.hash'), '');
  checks.push('standalone installed app navigates to LabTrak home');

  await evaluate('location.href=' + JSON.stringify(origin + '/deldot-borelog-v6-uscs.html') + ';1');
  await until(evaluate, "location.pathname === '/deldot-borelog-v6-uscs.html' && typeof store !== 'undefined' && document.readyState==='complete'");
  await evaluate(install);
  const persisted = await runIn(evaluate, async (ids) => {
    await __wait(()=>typeof _memStore!=='undefined' && !!_memStore,'local store');
    const db=await _idbGet(STORE_KEY);
    const b=db.borings[ids.boring];
    return {header:b&&b.remarks,s1:db.samples[ids.samples[0]].remarks,
      s2:db.samples[ids.samples[1]].remarks,project:db.projects[b.project_id].remarks};
  }, ids);
  assert.deepStrictEqual(persisted, {header:'Hidden editor edit',s1:'First sample edit',s2:'Second sample edit',project:'Project edit'});
  checks.push('edits persist in IndexedDB');
  return checks;
}, { page:'deldot-borelog-v6-uscs.html', settleMs:1200, preScript });

if (run.skipped) { console.log('SKIP borelog-back-smoke: ' + run.skipped); process.exit(0); }

const embedded = await withLabtrakPage(root, async ({ evaluate }) => {
  await evaluate(install);
  const generic = await runIn(evaluate, async () => {
    window.__parentMarker=42;
    const f=document.createElement('iframe');
    f.id='boretest';
    f.src='deldot-borelog-v6-uscs.html';
    document.body.appendChild(f);
    await __sleep(200);
    await __edit(f.contentWindow);
    const w=f.contentWindow;
    w.document.getElementById('bh_remarks').value='Embedded edit';
    w.document.getElementById('blBackToLabtrak').click();
    await __wait(()=>!document.getElementById('boretest'),'close embedded frame');
    return {path:location.pathname,marker:window.__parentMarker};
  });
  assert.deepStrictEqual(generic,{path:'/deldot-sampletrack.html',marker:42});

  const guided = await runIn(evaluate, async () => {
    const flow=window.OPS_GUIDED_FLOWS && window.OPS_GUIDED_FLOWS.BORELOG_FLOW;
    if(!flow) throw new Error('BoreLog guide missing');
    await LabTrakGuide.start(flow.id);
    currentUser={id:'u1',name:'Aaron',role:'admin'};
    const step=flow.steps.find(s=>s.id==='bl-project');
    await step.reveal();
    const frame=[...document.querySelectorAll('iframe')].find(f=>(f.src||'').includes('deldot-borelog-v6-uscs.html') && f.style.visibility==='visible');
    if(!frame || !document.getElementById('ltGuideEmbed')) throw new Error('Guide preview missing');
    await __edit(frame.contentWindow);
    frame.contentDocument.getElementById('blBackToLabtrak').click();
    await __wait(()=>!frame.isConnected && !document.getElementById('ltGuideEmbed'),'close guide preview');
    return {path:location.pathname,marker:window.__parentMarker,active:LabTrakGuide.isActive()};
  });
  assert.deepStrictEqual(guided,{path:'/deldot-sampletrack.html',marker:42,active:false});
  return true;
}, { page:'deldot-sampletrack.html', settleMs:1500, preScript });

assert.ok(embedded.value);
checks.push('embedded frame and Guided Mode preview close');
const real=[...run.errors,...embedded.errors].filter(e=>!/Failed to load resource|InjectContentScripts|favicon/i.test(e));
assert.deepStrictEqual(real,[], 'no page errors');
console.log('PASS borelog-back-smoke: ' + checks.join('; '));
