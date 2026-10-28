"""Lists the pages whose look differs from what almost every other page does. usage: python3 conform-report.py <dir>"""
import json, glob, sys, collections, re
d = sys.argv[1]
R = []
for f in glob.glob(f'{d}/conform_*.json'): R += json.load(open(f))
print('pages', len(R))
def norm(p): return re.sub(r'/[0-9a-f]{8}-[0-9a-f-]{27}', '/:id', re.sub(r'/[A-Za-z0-9_-]{20,}', '/:tok', p.split('?')[0]))
for group, sel in (('app screens', lambda r: r['shell']), ('screens without the app frame', lambda r: not r['shell'])):
    G = [r for r in R if sel(r)]
    print(f'\n=== {group}: {len(G)} ===')
    for key in ['h1Size', 'h1Weight', 'h1Stretch', 'h1Color', 'h1Left', 'h1Top', 'mainLeft', 'mainPadL', 'mainPadT', 'mainMax', 'bodyBg', 'bodyFont', 'bodyColor', 'radii', 'fonts', 'h2Sizes', 'h2Weights', 'primaryBtnBg', 'primaryBtnRadius']:
        c = collections.Counter(json.dumps(r[key]) for r in G)
        if len(c) <= 1: print(f'{key}: all the same {list(c)[0] if c else ""}'); continue
        top, n = c.most_common(1)[0]
        odd = [r for r in G if json.dumps(r[key]) != top]
        print(f'{key}: {n}/{len(G)} use {top}; {len(odd)} differ')
        seen = set()
        for r in odd:
            k = (norm(r['path']), json.dumps(r[key]))
            if k in seen: continue
            seen.add(k)
            if len(seen) <= 8: print('    ', r['who'], norm(r['path']), '->', json.dumps(r[key]))
