import re, json, collections
raw = json.load(open('raw.json'))
SEC = {'Quality Management System':'qms','Asphalt Binder':'asphalt_binder','Emulsified Asphalt':'emulsified_asphalt','Asphalt Mixture':'asphalt_mixture',
 'Soil':'soil','Aggregate':'aggregate','Cementitious Material - Chemical Tests':'cement_chem','Cement - Physical Tests':'cement_physical',
 'Concrete':'concrete','Slag Cement':'slag_cement','Ultra-High Performance Concrete (UHPC)':'uhpc'}
SEC_LABEL = {'asphalt_binder':'Asphalt Binder','emulsified_asphalt':'Emulsified Asphalt','asphalt_mixture':'Asphalt Mixture','soil':'Soil','aggregate':'Aggregate',
 'cement_chem':'Cementitious Material - Chemical Tests','cement_physical':'Cement - Physical Tests','concrete':'Concrete','slag_cement':'Slag Cement','uhpc':'Ultra-High Performance Concrete (UHPC)'}
def hy(c): return re.sub(r'([A-Z])(\d)', r'\1-\2', c)
def iso(d): m,dd,y = d.split('/'); return f'{y}-{m}-{dd}'
entries=[]; skipped=[]
for sec, code, name, since, line in raw:
    sec = re.sub(r' \(Continued\)$','',sec); sid = SEC[sec]
    name = re.sub(r'\s+',' ',name).strip()
    note=''
    m = re.match(r'^\(([^)]*)\)\s*(.*)$', name)
    if m:
        if m.group(1).lower().startswith('loss on ignition'): name = m.group(2)
        else: note, name = m.group(1), m.group(2)
    if sid=='qms': skipped.append({'standard':code,'test_name':name,'reason':'QMS standard, not a tech-performed test method'}); continue
    body = 'ASTM' if code[0] in 'CD' else 'AASHTO'
    key = hy(code); merged=None
    disp = f'{body} {re.sub(r"([A-Z])(\d)", r"\1 \2", code)}' if body=='AASHTO' else f'ASTM {code}'
    if code=='T59': key += '#' + re.sub(r'[^A-Z]+','-',name.upper()).strip('-')
    if code=='T59-T72':
        key='T-59-T-72#SAYBOLT-FUROL'; disp='AASHTO T 72 (via T 59)'; merged='Two temperatures listed separately on the scope; one template covers both.'
    if code in ('T105','C114'):
        if name.startswith('Loss on Ignition'): key = hy(code)+'#LOI'
        else: key = hy(code)+'#XRF'; merged='Individual oxides are listed separately on the scope; one XRF template covers all of them.'
    if code=='C1856-C39': disp='ASTM C1856 (with C39)'
    if code=='C1856-C511': disp='ASTM C1856 (with C511)'
    entries.append({'section':sid,'section_label':SEC_LABEL[sid],'standard':code,'designation':disp,'body':body,'test_name':name,'note':note,
        'accredited_since':iso(since),'template_key':key,'merged_note':merged,'scope_line':line})
# T105 LOI in cement-physical duplicates chem LOI (same key) -> dedup handled via template_key
tk = collections.OrderedDict()
for e in entries: tk.setdefault(e['template_key'], []).append(e)
print(len(entries),'entries;', len(tk),'template keys; skipped',len(skipped))
print(collections.Counter(e['section'] for e in entries))
# pairs: T<->C equivalents as they appear
json.dump({'entries':entries,'skipped':skipped}, open('scope-entries.json','w'), indent=1, ensure_ascii=False)
for k,v in tk.items():
    if len(v)>1: print(k, [e['section'] for e in v])

# ---- templates (one per key) ----
def base_designation(e):
    c = e['standard']
    if c=='T59': return f"AASHTO T 59 ({e['test_name']})"
    if c=='T59-T72': return 'AASHTO T 72 (via T 59)'
    if c in ('T105','C114'):
        return f"{'AASHTO' if c[0]=='T' else 'ASTM'} {c[0]} {c[1:]} ({'Loss on ignition' if e['template_key'].endswith('LOI') else 'XRF oxides'})".replace(f"{c[0]} {c[1:]}", f"{c[0]} {c[1:]}")
    if c=='C1856-C39': return 'ASTM C1856 (with C39)'
    if c=='C1856-C511': return 'ASTM C1856 (with C511)'
    return e['designation']
tpls=[]
order=['asphalt_binder','emulsified_asphalt','asphalt_mixture','soil','aggregate','cement_chem','cement_physical','concrete','slag_cement','uhpc']
for k, es in tk.items():
    e0 = es[0]
    title = e0['test_name']
    covers=[]
    if k.endswith('#XRF'):
        covers=[x['test_name'].replace(' – X-Ray Fluorescence','') for x in es]; title='X-ray fluorescence analysis of cementitious material (oxides)'
    elif k.endswith('#LOI'): title='Loss on ignition of cementitious material (reference method)'
    elif k.endswith('#SAYBOLT-FUROL'): title='Saybolt Furol viscosity of emulsified asphalt (two test temperatures)'
    secs=[]; 
    for x in es:
        if x['section'] not in secs: secs.append(x['section'])
    secs.sort(key=order.index)
    tpls.append({'key':k,'designation':base_designation(e0),'body':e0['body'],'title':title,'section':secs[0],'sections':secs,
      'accredited_since':min(x['accredited_since'] for x in es),'scope_entries':len(es),'covers':covers,'merged_note':e0['merged_note'] if any(x['merged_note'] for x in es) else None})
meta={'source':'DelDOT AASHTO scope of accreditation, certificate generated 12/11/2026 9:01 AM ET (aashtoresource.org)','generated':'2026-12-11',
 'note':'Entries are as printed on the scope. AASHTO and ASTM equivalents are separate entries. QMS entries R18 and C1222 are skipped (not tech-performed methods). Templates: one per key; the same method listed in several sections shares one template; XRF oxides and the two Saybolt Furol temperatures are merged.',
 'section_order':order,'section_labels':SEC_LABEL}
json.dump({'meta':meta,'entries':entries,'skipped':skipped,'templates':tpls}, open('deldot-scope.json','w'), indent=1, ensure_ascii=False)
print(collections.Counter(t['section'] for t in tpls), len(tpls))
# compact JS for the app
def row(t): return {k:t[k] for k in ('key','designation','body','title','section','sections','accredited_since','covers','merged_note')}
js = ("/**\n * DelDOT AASHTO scope of accreditation (certificate generated 12/11/2026). Checklists exist only for these methods.\n"
 " * Source: docs/design/r18-checklists/deldot-scope.json (see build-scope.py). To update after AASHTO re-issues the scope,\n"
 " * replace the scope text, re-run the build, and ship the new js/r18-scope.js.\n */\n"
 "(function (root, factory) {\n  const api = factory();\n  if (typeof module === 'object' && module.exports) module.exports = api;\n  if (root) root.R18Scope = api;\n})(typeof globalThis !== 'undefined' ? globalThis : this, function () {\n  'use strict';\n"
 f"  const GENERATED = '2026-12-11';\n  const SECTIONS = {json.dumps([{'id':s,'label':SEC_LABEL[s]} for s in order], ensure_ascii=False)};\n"
 f"  const METHODS = {json.dumps([row(t) for t in tpls], ensure_ascii=False, indent=1)};\n"
 "  function byKey(key) { const k = String(key || '').trim().toUpperCase(); return METHODS.find(function (m) { return m.key === k; }) || null; }\n"
 "  return { GENERATED: GENERATED, SECTIONS: SECTIONS, METHODS: METHODS, byKey: byKey };\n});\n")
open('r18-scope.js','w').write(js)
