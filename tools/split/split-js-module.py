#!/usr/bin/env python3
"""Cut the leading banner range of an already-split classic script into a new file,
byte for byte, and load it from a <script src> tag placed immediately BEFORE the
source file's tag (so execution order is unchanged). Bumps APP_BUILD, every split
?v= tag and EXPECTED_APP_BUILD, like move-range.py.

  python3 tools/split/split-js-module.py \
    --from js/modules/field-control.js \
    --until '// FIELD CONTROL MODULE' \
    --out js/modules/proctor.js --build 2026.12.17-proctor1

The moved range is line 1 up to (not including) the ═ line above --until.
Only a prefix is allowed: moving a middle range would change execution order.
"""
import argparse, os, re, sys
ap = argparse.ArgumentParser()
ap.add_argument('--from', dest='src', required=True); ap.add_argument('--until', required=True)
ap.add_argument('--out', required=True); ap.add_argument('--build', required=True)
ap.add_argument('--root', default=os.path.join(os.path.dirname(__file__), '..', '..'))
a = ap.parse_args(); root = os.path.abspath(a.root)
srcp = os.path.join(root, a.src); outp = os.path.join(root, a.out)
if os.path.exists(outp): sys.exit(f'{a.out} already exists')
L = open(srcp, encoding='utf-8').read().split('\n')
hits = [i for i, l in enumerate(L) if l.startswith(a.until)]
if len(hits) != 1: sys.exit(f'banner {a.until!r} found {len(hits)} times')
e = hits[0] - 1
if not re.match(r'\s*//\s*[═=]{6,}', L[e]): sys.exit('no ═ line above --until')
body = '\n'.join(L[:e]).rstrip('\n') + '\n'
rest = '\n'.join(L[e:])
if '</script' in body.lower(): sys.exit('range contains </script>')
open(outp, 'w', encoding='utf-8').write(body)
open(srcp, 'w', encoding='utf-8').write(rest)
page = os.path.join(root, 'deldot-sampletrack.html')
html = open(page, encoding='utf-8').read()
tag = re.compile(r'<script src="' + re.escape(a.src) + r'\?v=[^"]*"></script>')
if len(tag.findall(html)) != 1: sys.exit(f'tag for {a.src} not found exactly once')
html = tag.sub(lambda m: f'<script src="{a.out}?v=x"></script>\n' + m.group(0), html, 1)
old = re.search(r"const APP_BUILD = '([^']+)';", html).group(1)
if old == a.build: sys.exit('build must change')
html = html.replace(f"const APP_BUILD = '{old}';", f"const APP_BUILD = '{a.build}';", 1)
html = re.sub(r'(<script src="(?:js/core|js/modules|config)/[^"?]+\.js)\?v=[^"]*(">)', lambda m: f'{m.group(1)}?v={a.build}{m.group(2)}', html)
open(page, 'w', encoding='utf-8').write(html)
ts = os.path.join(root, 'js', 'test-support', 'labtrak-source.js')
t = open(ts, encoding='utf-8').read()
open(ts, 'w', encoding='utf-8').write(re.sub(r"EXPECTED_APP_BUILD = '[^']+'", f"EXPECTED_APP_BUILD = '{a.build}'", t))
print(f'moved {a.src} lines 1-{e} ({e} lines) -> {a.out}; APP_BUILD {old} -> {a.build}')
