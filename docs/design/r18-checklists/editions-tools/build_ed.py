import json,re
exec(open('steps.py').read())
d=json.load(open('hm46.json'))
HM='https://store.transportation.org/Common/DownloadContentFiles?id=2604'
ASTM={'C-39':('C39/C39M-26','26'),'C-109':('C109/C109M-26a','26a'),'C-151':('C151/C151M-23','23'),'C-183':('C183/C183M-25e1','25e1'),
'C-185':('C185-20','20'),'C-187':('C187-25','25'),'C-188':('C188-26','26'),'C-191':('C191-26','26'),'C-204':('C204-26','26'),'C-266':('C266-21','21'),
'C-305':('C305-20','20'),'C-511':('C511-21','21'),'C-1038':('C1038/C1038M-24','24'),'C-1437':('C1437-26','26'),'C-31':('C31/C31M-26b','26b'),
'C-138':('C138/C138M-24a','24a'),'C-143':('C143/C143M-26b','26b'),'C-172':('C172/C172M-25','25'),'C-173':('C173/C173M-26','26'),'C-192':('C192/C192M-26b','26b'),
'C-231':('C231/C231M-26','26'),'C-1064':('C1064/C1064M-23','23'),'C-1202':('C1202-25','25'),'C-1231':('C1231/C1231M-23','23'),'C-1260':('C1260-23','23'),
'C-1856':('C1856/C1856M-24','24'),'D-3549':('D3549/D3549M-18(2023)','18R23'),'C-114':('C114-24','24')}
import subprocess
scope=json.loads(subprocess.check_output(['node','-e',"const S=require('/workspace/r18-checklists/work/js/r18-scope.js');const C=require('/workspace/r18-checklists/work/js/r18-checklists.js');console.log(JSON.stringify({s:S.METHODS.map(m=>({key:m.key,designation:m.designation,body:m.body})),ih:C.INHOUSE_DEFAULTS}))"]))
rows=[]
def aashto_base(key):
    k=key.split('#')[0]
    if k=='T-59-T-72': k='T-72'
    m=re.match(r'([MRT])-(\d+)',k); return m.group(1)+' '+m.group(2)
for m in scope['s']+[dict(x,inHouse=True,body='AASHTO') for x in scope['ih']]:
    key=m['key']; r={'key':key,'designation':m['designation'],'in_house':bool(m.get('inHouse')),'checked':'2026-12-11'}
    if key.startswith('C-') or key.startswith('D-'):
        base=key.split('#')[0]
        if base.startswith('C-1856'): base='C-1856'
        pub,ed=ASTM[base]
        num=re.match(r'([CD])-(\d+)',base); 
        r.update(published='ASTM '+pub,edition=ed,status='confirmed',source_url='https://www.astm.org/Standards/%s%s.htm'%(num.group(1),num.group(2)),source='ASTM International standard page (current edition)',change_note='')
    else:
        b=aashto_base(key); t=d['toc'].get(b)
        if not t:
            note={'T 23':'Not listed in the AASHTO 46th Edition (2026) TOC; field specimens are now covered by R 100. Confirm with the lab copy.',
                  'T 224':'Not listed in the AASHTO 46th Edition (2026) TOC. Current edition could not be confirmed from a public source.'}[b]
            r.update(published='',edition='',status='unconfirmed',source_url=HM,source='AASHTO Materials Book 46th Edition (July 2026) Master TOC',change_note=note)
        else:
            pub=t['edition']; mm=re.match(r'.*-(\d+)(?: \((\d{4})\))?$',pub)
            ed=mm.group(1)+((' ('+mm.group(2)+')') if mm.group(2) else '')
            c=d['chg'].get(b); note=re.sub(r'\s+',' ',c['note']).strip() if c else ''
            if b=='T 72' and key.startswith('T-59'): pass
            r.update(published='AASHTO '+pub,edition=ed,status='confirmed',source_url=HM,source='AASHTO Materials Book 46th Edition (July 2026) Master TOC + List of Technical Changes',change_note=note)
    rows.append(r)
json.dump({'generated':'2026-12-11','note':'Edition prefilled from public catalog, verify against lab copy. Never guessed: blank = unconfirmed.','sources':{'aashto':HM,'aashto_title':'Materials Book 46th Edition (July 2026) - Master Table of Contents','astm':'https://www.astm.org/Standards/<designation>.htm'},'methods':rows},open('editions.json','w'),indent=1,ensure_ascii=False)
print(len(rows),sum(r['status']=='confirmed' for r in rows),[r['key'] for r in rows if r['status']!='confirmed'])
# check steps coverage
miss=[r['key'] for r in rows if (EQUIV.get(r['key'],r['key']) not in S)]
print('missing steps',miss)
