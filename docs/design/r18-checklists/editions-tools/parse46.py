import re,json
L=open('hm46.txt').read().split('\n')
pat=re.compile(r'^\s*((?:[MRT]P?) \d+M?(?:/[MRT]P? \d+)?-\d+)(\s+\(\d{4}\))?\s{2,}(.*)$')
def parse(a,b):
    out={}
    for i in range(a,b):
        m=pat.match(L[i])
        if not m: continue
        des=m.group(1); rec=m.group(2)
        title=m.group(3).strip()
        if not rec:
            nx=L[i+1] if i+1<len(L) else ''
            m2=re.match(r'^\s*(\(\d{4}\))',nx)
            if m2: rec=m2.group(1)
        ed=des+((' '+rec.strip()) if rec else '')
        base=re.sub(r'-\d+$','',des.split('/')[-1]).replace('M','') if '/' in des else re.sub(r'M?-\d+$','',des)
        out[base]={'edition':ed,'title':title}
    return out
toc=parse(0,616); toc.update(parse(1543,1909))
# technical changes
chg={}
def pchg(a,b):
    cur=None
    for i in range(a,b):
        s=L[i]
        m=pat.match(s)
        if m:
            des=m.group(1)
            base=re.sub(r'-\d+$','',des.split('/')[-1]) if '/' in des else re.sub(r'M?-\d+$','',des)
            cur=base; 
            parts=re.split(r'\s{2,}',s.strip())
            chg[cur]={'line':s.strip(),'ts':'','note':''}
            # find TS + note
            mm=re.search(r'\s(\d[a-f])\s{2,}(.*)$',s)
            if mm: chg[cur]['ts']=mm.group(1); chg[cur]['note']=mm.group(2).strip()
        elif cur and s.strip() and not re.search(r'Number\s+Title|LIST OF|^\s*\d+\s*$|Materials Book|©',s):
            mm=re.search(r'\s{3,}(\d[a-f])\s{2,}(.*)$',s)
            if mm: chg[cur]['ts']=mm.group(1); chg[cur]['note']+=' '+mm.group(2).strip()
            else:
                seg=s[85:].strip() if len(s)>85 else ''
                if seg: chg[cur]['note']+=' '+seg
pchg(1271,1543); pchg(2285,2625)
json.dump({'toc':toc,'chg':chg},open('hm46.json','w'),indent=1)
print(len(toc),len(chg))
