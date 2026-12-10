#!/usr/bin/env python3
"""Move a banner-delimited range of an inline <script> in deldot-sampletrack.html into a
classic script file, byte for byte, and bump APP_BUILD (HTML + js/test-support).

  python3 tools/split/move-range.py \
    --start '// FAMILY OF CURVES — Field Control' \
    --end   '// UNIFIED SAMPLE NAVIGATION' \
    --out   js/modules/field-control.js \
    --build 2026.12.15-split1

--start / --end are the text lines of `// ═══` banners. The range starts at the start
banner's top ═ line and stops just before the end banner's top ═ line. Both must sit in
the same inline <script>. Re-runnable on a feature branch (see the plan's rebase recipe).
"""
import argparse, os, re, sys

ap = argparse.ArgumentParser()
ap.add_argument('--start', required=True); ap.add_argument('--end', required=True)
ap.add_argument('--out', required=True); ap.add_argument('--build', required=True)
ap.add_argument('--root', default=os.path.join(os.path.dirname(__file__), '..', '..'))
a = ap.parse_args()
root = os.path.abspath(a.root)
page = os.path.join(root, 'deldot-sampletrack.html')
src = open(page, encoding='utf-8').read()
L = src.split('\n')
bar = lambda l: re.match(r'\s*//\s*[═=]{6,}', l)

def banner(text):
    hits = [i for i, l in enumerate(L) if l.startswith(text)]
    if len(hits) != 1: sys.exit(f'banner {text!r} found {len(hits)} times')
    i = hits[0] - 1
    if not bar(L[i]): sys.exit(f'no ═ line above {text!r}')
    return i

s, e = banner(a.start), banner(a.end)
if not s < e: sys.exit('start must come before end')
opens = [i for i in range(s) if L[i].strip() == '<script>']
closes = [i for i in range(s, len(L)) if L[i].strip() == '</script>']
if not opens or not closes or not (opens[-1] < s < e < closes[0]):
    sys.exit('range is not inside one inline <script> block')
body = '\n'.join(L[s:e]).rstrip('\n') + '\n'
if '</script' in body.lower(): sys.exit('range contains </script>')
out = os.path.join(root, a.out)
if os.path.exists(out): sys.exit(f'{a.out} already exists')
os.makedirs(os.path.dirname(out), exist_ok=True)
open(out, 'w', encoding='utf-8').write(body)

L[s:e] = ['</script>', f'<script src="{a.out}?v={a.build}"></script>', '<script>']
html = '\n'.join(L)
m = re.search(r"const APP_BUILD = '([^']+)';", html)
old = m.group(1)
html = html.replace(f"const APP_BUILD = '{old}';", f"const APP_BUILD = '{a.build}';", 1)
# every split-out tag carries the new build
html = re.sub(r'(<script src="(?:js/core|js/modules|config)/[^"?]+\.js)\?v=[^"]*(">)', lambda mm: f'{mm.group(1)}?v={a.build}{mm.group(2)}', html)
open(page, 'w', encoding='utf-8').write(html)

ts_path = os.path.join(root, 'js', 'test-support', 'labtrak-source.js')
ts = open(ts_path, encoding='utf-8').read()
ts2 = re.sub(r"EXPECTED_APP_BUILD = '[^']+'", f"EXPECTED_APP_BUILD = '{a.build}'", ts)
open(ts_path, 'w', encoding='utf-8').write(ts2)
print(f'moved lines {s + 1}-{e} ({e - s} lines) -> {a.out}; APP_BUILD {old} -> {a.build}')
