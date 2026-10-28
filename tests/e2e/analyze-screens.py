import json,glob,collections,sys,re
import os
A=sys.argv[1] if len(sys.argv)>1 else 'audit'
R=[]
for f in glob.glob(A+'/*.json'):
    if '/dialogs_' in f: continue
    R+=json.load(open(f))['results']
print('page views:',len(R),'accounts:',sorted({r['who'] for r in R}))
by=collections.defaultdict(list)
for r in R:
    for v in r['axe']: by[(v['impact'],v['id'])].append((r,v))
order={'critical':0,'serious':1,'moderate':2,'minor':3}
for (imp,id_),lst in sorted(by.items(),key=lambda x:(order.get(x[0][0],9),-len(x[1]))):
    pages=collections.Counter((r['path'] if '/:' not in r['path'] else r['path']) for r,v in lst)
    print(f"\n[{imp}] {id_}: {sum(v['n'] for r,v in lst)} nodes on {len(lst)} page-views ({len({r['path'] for r,v in lst})} distinct paths); themes {dict(collections.Counter(r['theme'] for r,v in lst))} sizes {dict(collections.Counter(r['size'] for r,v in lst))}")
    for r,v in lst[:2]: print('   ',r['who'],r['path'],r['size'],r['theme'],'|',v['eg'][0][:230] if v['eg'] else '')
def flag(name,pred,show=lambda r:'',limit=12):
    L=[r for r in R if pred(r)]
    print(f"\n## {name}: {len(L)}")
    seen=set()
    for r in L:
        k=(r['path'],show(r))
        if k in seen: continue
        seen.add(k)
        if len(seen)>limit: break
        print('  ',r['who'],r['path'],r['size'],r['theme'],show(r))
flag('non-200 / redirected',lambda r:r['status']!=200 or r['final']!=r['path'].split('?')[0],lambda r:f"{r['status']} -> {r['final']}")
flag('no single h1',lambda r:r['h1']!=1,lambda r:f"h1={r['h1']}")
flag('heading level skips',lambda r:r['headingSkips']>0,lambda r:f"skips={r['headingSkips']}")
flag('main landmarks != 1',lambda r:r['mains']!=1,lambda r:f"mains={r['mains']}")
flag('missing lang',lambda r:not r['lang'])
flag('overflow',lambda r:r['overflow']>1,lambda r:f"+{r['overflow']}")
flag('overflow at 320px',lambda r:(r.get('overflow320') or 0)>1,lambda r:f"+{r['overflow320']}")
flag('console errors',lambda r:[e for e in r['errors'] if 'openstreetmap' not in e and 'tile' not in e.lower()],lambda r:str([e for e in r['errors'] if 'openstreetmap' not in e][:2])[:240])
flag('bad responses',lambda r:[b for b in r['badResponses'] if 'openstreetmap' not in b],lambda r:str(r['badResponses'][:3]))
flag('first Tab is not a skip link',lambda r:r['size']=='desktop' and r['theme']=='light' and 'skip' not in (r.get('firstTab') or '').lower(),lambda r:repr(r.get('firstTab')))
flag('focus without visible ring',lambda r:r.get('noFocusRing'),lambda r:str(r['noFocusRing'])[:200],20)
flag('keyboard: few distinct stops in 45 tabs (possible trap)',lambda r:r.get('tabTotal') and r['tabUnique']<4,lambda r:f"{r['tabUnique']} unique")
t=collections.defaultdict(set)
for r in R:
    if r['size']=='desktop' and r['theme']=='light': t[r['title']].add(r['path'])
print('\n## duplicate titles'); 
for k,v in t.items():
    if len(v)>3: print('  ',repr(k),len(v),sorted(v)[:4])
