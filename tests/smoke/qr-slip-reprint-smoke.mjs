// Browser regression: reprint QR slips on desktop and phone, online and offline, in the installed app.
import assert from 'assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const preScript = 
"Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true});";

async function run() {
  const checks = [];
  const soil = { id:'11111111-1111-4111-8111-111111111111', test_no:'588', date_sampled:'2026-12-30', test_category:'soil', contract:'C-1', material_type:'209C', location:'North', sampled_by:'Aaron', sample_type:'Field Control', record_kind:'lab_sample', status:'pending', lab_data:{} };
  const agg = { id:'22222222-2222-4222-8222-222222222222', test_no:'1304', date_sampled:'2026-12-30', test_category:'aggregate', contract:'C-2', material_type:'GABC', location:'Plant', sampled_by:'Aaron', sample_type:'Field Control', record_kind:'linked', field_test_id:'ft1', status:'pending', lab_data:{} };
  const draft = { ...soil, id:'33333333-3333-4333-8333-333333333333', test_no:'900', _offline:true };

  const result = await withLabtrakPage(root, async ({evaluate,send,errors}) => {
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    const setup = function(soil,agg,draft) {
      window.QRCode = function(holder,opts) {
        const c=document.createElement('canvas'); c.width=20;c.height=20;
        holder.title=opts.text; holder.appendChild(c);
      };
      window.QRCode.CorrectLevel={M:1};
      currentUser={id:'u',name:'Aaron',role:'lab'};
      _supabaseAuthSession={user:{id:'u'}};
      document.querySelectorAll('#setupOverlay,#userOverlay,#pinOverlay,.pin-overlay').forEach(e=>e.style.setProperty('display','none','important'));
      allSamples=[soil,agg];
      window.__popups=0;
      window.open=function(){window.__popups++;return null;};
      window.__prints=[];
      window.__read=async function(trigger,expected) {
        if(typeof labtrakCloseQrReprintPreview==='function') labtrakCloseQrReprintPreview();
        if(!trigger) throw new Error('Missing trigger for '+expected);
        trigger.click();
        for(let i=0;i<50;i++) {
          const d=document.getElementById('labtrak-qr-reprint-dialog');
          if(d) {
            const f=d.querySelector('iframe');
            const text=f.contentDocument.body.innerText;
            const img=f.contentDocument.querySelector('img.qr');
            let printed=false;
            f.contentWindow.print=()=>{printed=true;};
            d.querySelector('.lt-qr-print').click();
            const rect=d.querySelector('.lt-qr-dialog').getBoundingClientRect();
            const out={text,qr:!!img,printed,fits:rect.left>=0 && rect.right<=innerWidth+1};
            labtrakCloseQrReprintPreview();
            return out;
          }
          await new Promise(r=>setTimeout(r,20));
        }
        throw new Error('No preview for '+expected);
      };
    };
    await evaluate('('+setup.toString()+')('+JSON.stringify(soil)+','+JSON.stringify(agg)+','+JSON.stringify(draft)+')');

    const out=await evaluate('('+async function(soil,agg,draft) {
      const res=[];
      const ok=(cond,msg)=>{if(!cond)throw new Error(msg);};
      const verify=(r,no)=>{ok(r && r.text.includes(no),'wrong slip for '+no+': '+JSON.stringify(r));ok(r.qr,'missing QR');ok(r.printed,'print not called');ok(r.fits,'preview does not fit phone');};
      const snapshot=JSON.stringify(allSamples);
      db=null;
      switchView('soillab');
      for(const s of [soil,agg]) {
        await slLoadSample(s.id,{skipHistory:true});
        const b=document.getElementById('sl_reprint_qr_btn');
        ok(b && getComputedStyle(b).display!=='none','soil header button hidden');
        ok(b.previousElementSibling.textContent.includes('HISTORY'),'button not beside History');
        verify(await __read(b,s.test_no),s.test_no);
      }
      res.push('soil lab soil and aggregate');

      currentUser={id:'u',name:'Aaron',role:'field'};
      Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});
      const ft={id:'ft1',test_no:'1304',contract:'C-2',location:'Plant',sampled_by:'Aaron',field_workflow:'linked',sample_id:agg.id,status:'open'};
      const density={id:'ft2',test_no:'1400',contract:'C-3',sampled_by:'Aaron',field_workflow:'density',status:'open'};
      window.allFieldTests=[ft,density];
      await loadOpenFieldSessions();
      _fcOpenTestsFilter='all';
      fcRenderOpenTests();
      const list=document.getElementById('fc_open_sessions_list');
      ok(list.querySelectorAll('[data-qr-reprint]').length===2,'offline field list buttons: '+list.innerText);
      ok(!list.querySelector('[data-qr-reprint="ft2"]'),'density-only test got a slip');
      const fieldRows=[...list.querySelectorAll('[data-qr-reprint]')];
      verify(await __read(fieldRows.find(b=>b.dataset.qrReprint===soil.id),soil.test_no),soil.test_no);
      fcActivateSession({intent:'both',category:'aggregate',primary:ft,table:'field_tests',linkedSample:agg,fieldTest:ft});
      verify(await __read(document.querySelector('#fc_session_reprint_qr button'),agg.test_no),agg.test_no);
      res.push('field control offline list and session');

      fcLabonlyShowSaved(soil,{contract:'C-1'},false);
      ok(document.querySelector('#fc_labonly_reprint_qr button'),'lab-only confirmation button');

      const completed={...agg,id:'44444444-4444-4444-8444-444444444444',test_no:'777',status:'complete',field_test_id:null};
      localStorage.setItem('labtrak_cached_samples',JSON.stringify([completed]));
      verify(await __read((()=>{const h=document.createElement('div');h.innerHTML=labtrakReprintQrButton(completed);document.body.appendChild(h);return h.firstElementChild;})(),'777'),'777');

      const saved=document.getElementById('fc_saved_qr_card');
      saved.open=true;
      document.getElementById('fc_saved_qr_search').value='777';
      fcRenderSavedQrSamples();
      verify(await __read(saved.querySelector('[data-qr-reprint]'),'777'),'777');
      res.push('saved completed sample');

      localStorage.setItem(OFFLINE_QUEUE_KEY,JSON.stringify([{table:'samples',op:'insert',payload:draft,matchId:draft.id,tempId:draft.id}]));
      renderLabtrakOfflineDrafts();
      verify(await __read(document.querySelector('#fc_offline_drafts_list [data-qr-reprint]'),'900'),'900');
      ok(document.querySelector('#sl_offline_drafts_list [data-qr-reprint]'),'soil offline draft button');
      res.push('offline drafts');

      renderFieldHub();
      ok(document.querySelector('#fhub_samples [data-qr-reprint]'),'field hub button');

      currentUser={id:'u',name:'Aaron',role:'admin'};
      const holder=document.createElement('table');
      holder.innerHTML='<tbody>'+_sampleRowHtml(soil)+'</tbody>';
      document.body.appendChild(holder);
      const menu=[...holder.querySelectorAll('.action-menu-item')].find(e=>e.textContent.includes('Reprint QR slip'));
      verify(await __read(menu,'588'),'588');
      holder.remove();

      openSampleHub(agg.id);
      verify(await __read(document.getElementById('sampleHubReprintQr'),'1304'),'1304');
      res.push('all samples and phone sample menu');

      currentSample={...agg,status:'complete',lab_data:{sieve_data:{}}};
      slCurrentSample=currentSample;
      _approvalTarget=null;
      syncReportChrome();
      verify(await __read(document.getElementById('rpt-reprint-qr-btn'),'1304'),'1304');
      res.push('completed report');

      for(const role of ['supplier','pm','consultant']) {
        currentUser={id:'x',name:'X',role};
        syncReportChrome();
        ok(document.getElementById('rpt-reprint-qr-btn').style.display==='none',role+' sees report button');
        ok(!_sampleRowHtml(soil).includes('Reprint QR slip'),role+' sees menu item');
        ok(await reprintSampleQrSlip(soil.id)===false,role+' printed');
        openSampleHub(soil.id);
        ok(document.getElementById('sampleHubReprintQr').style.display==='none',role+' sees phone action');
        closeSampleHub();
      }
      res.push('restricted roles');
      ok(window.__popups===0,'reprint opened a popup');
      ok(JSON.stringify(allSamples.map(s=>[s.id,s.test_no,s.material_type]))===JSON.stringify(JSON.parse(snapshot).map(s=>[s.id,s.test_no,s.material_type])),'samples changed');
      localStorage.removeItem(OFFLINE_QUEUE_KEY);
      return res;
    }.toString()+')('+JSON.stringify(soil)+','+JSON.stringify(agg)+','+JSON.stringify(draft)+')');
    checks.push(...out);
    assert.deepStrictEqual(errors,[]);
    return out;
  },{settleMs:2500,preScript});
  if(result.skipped){console.log('qr-slip-reprint smoke skipped: '+result.skipped);return;}
  console.log('qr-slip-reprint smoke: '+checks.length+' groups passed ('+checks.join(', ')+')');
}
run().catch(e=>{console.error(e);process.exit(1);});
