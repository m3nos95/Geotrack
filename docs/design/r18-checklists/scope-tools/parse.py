# Regenerates the scope data. Run from this folder: python3 parse.py && python3 build.py
# Then copy deldot-scope.json to docs/design/r18-checklists/ and r18-scope.js to js/.
import re, json
lines = open('deldot-aashto-scope.txt', encoding='utf-8').read().split('\n')
skip = re.compile(r'generated on|aashtoresource|Scope of AASHTO|Delaware Department|in Dover|Page \d+ of|^\s*Standard:|Accredited Since')
entry = re.compile(r'^\s*([A-Z]{1,2}\d+(?:-[A-Z]?\d+)?)\s+(.+?)\s{2,}(\d{2}/\d{2}/\d{4})\s*$')
sec = None; out = []; raw_sections = []
for i, l in enumerate(lines):
    if not l.strip() or skip.search(l): continue
    m = entry.match(l)
    if m:
        out.append((sec, m.group(1), m.group(2).strip(), m.group(3), i+1)); continue
    t = l.strip()
    if re.match(r'^[A-Z][A-Za-z ()&\-–/]+$', t) and len(l) - len(l.lstrip()) > 20:
        sec = t; raw_sections.append((i+1, t))
    elif t and not t.startswith(('and has','AASHTO','The scope','Jim','This cert')) :
        print('UNPARSED', i+1, repr(t[:100]))
print(raw_sections)
import collections
print(collections.Counter(o[0] for o in out), len(out))
json.dump(out, open('raw.json','w'))
