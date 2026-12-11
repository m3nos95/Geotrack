#!/usr/bin/env python3
"""Move one whole inline <script> block of deldot-sampletrack.html into a classic script
file, byte for byte, and bump APP_BUILD (HTML + js/test-support). The block's own
<script> / </script> lines become one <script src="...?v=BUILD"></script> line; every
other split-out tag is bumped to the same build.

  python3 tools/split/move-whole-block.py \
    --marker     'R-18 AASHTO COMPLIANCE MODULE — Supabase-backed' \
    --end-marker 'end R18 IIFE' \
    --out        js/modules/r18-app.js \
    --build      2026.12.16-split2

--marker is text on a line inside the block (must be unique). --end-marker is text on a
line inside the same block, as a safety check. Companion to move-range.py, which moves a
banner-delimited range from the MIDDLE of an inline block.
"""
import argparse, os, re, sys

ap = argparse.ArgumentParser()
ap.add_argument('--marker', required=True)
ap.add_argument('--end-marker', required=True)
ap.add_argument('--out', required=True)
ap.add_argument('--build', required=True)
ap.add_argument('--root', default=os.path.join(os.path.dirname(__file__), '..', '..'))
a = ap.parse_args()
root = os.path.abspath(a.root)
page = os.path.join(root, 'deldot-sampletrack.html')
src = open(page, encoding='utf-8').read()
L = src.split('\n')

hits = [i for i, l in enumerate(L) if a.marker in l]
if len(hits) != 1: sys.exit(f'marker {a.marker!r} found {len(hits)} times')
opens = [i for i in range(hits[0]) if L[i].strip().startswith('<script')]
if not opens or L[opens[-1]].strip() != '<script>':
    sys.exit('marker is not inside a plain inline <script> block')
open_ = opens[-1]
close = next((i for i in range(open_ + 1, len(L)) if L[i].strip() == '</script>'), None)
if close is None: sys.exit('no </script> after marker')
if not any(a.end_marker in L[j] for j in range(open_ + 1, close)):
    sys.exit(f'end marker {a.end_marker!r} not inside the block')

body = '\n'.join(L[open_ + 1:close]) + '\n'
if '</script' in body.lower(): sys.exit('block contains </script>')
out = os.path.join(root, a.out)
if os.path.exists(out): sys.exit(f'{a.out} already exists')
os.makedirs(os.path.dirname(out), exist_ok=True)
open(out, 'w', encoding='utf-8').write(body)

L[open_:close + 1] = [f'<script src="{a.out}?v={a.build}"></script>']
html = '\n'.join(L)
old = re.search(r"const APP_BUILD = '([^']+)';", html).group(1)
html = html.replace(f"const APP_BUILD = '{old}';", f"const APP_BUILD = '{a.build}';", 1)
html = re.sub(r'(<script src="(?:js/core|js/modules|config)/[^"?]+\.js)\?v=[^"]*(">)',
              lambda mm: f'{mm.group(1)}?v={a.build}{mm.group(2)}', html)
open(page, 'w', encoding='utf-8').write(html)

ts_path = os.path.join(root, 'js', 'test-support', 'labtrak-source.js')
ts = open(ts_path, encoding='utf-8').read()
ts2 = re.sub(r"EXPECTED_APP_BUILD = '[^']+'", f"EXPECTED_APP_BUILD = '{a.build}'", ts)
if ts2 == ts: sys.exit('EXPECTED_APP_BUILD not found in js/test-support/labtrak-source.js')
open(ts_path, 'w', encoding='utf-8').write(ts2)
print(f'moved whole block, lines {open_ + 2}-{close} ({close - open_ - 1} lines) -> {a.out}; APP_BUILD {old} -> {a.build}')
