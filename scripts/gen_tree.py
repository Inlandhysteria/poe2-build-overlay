# Passive tree nodes for the PoB import: python3 scripts/gen_tree.py <PathOfBuilding-PoE2>/src/TreeData/<ver>/tree.lua data/tree.json
# Keeps notables, keystones, jewel sockets and attribute nodes (small nodes are only counted).
import re, json, sys
src = open(sys.argv[1], encoding='utf8').read().split('\n')
start = next(i for i, l in enumerate(src) if l == '\tnodes={')
end = next(i for i in range(start + 1, len(src)) if src[i] == '\t},')
nodes = {}
cur = None
for l in src[start + 1:end]:
    m = re.match(r'^\t\t\[(\d+)\]=\{', l)
    if m:
        cur = {'id': int(m.group(1)), 'stats': []}; nodes[cur['id']] = cur; continue
    if cur is None: continue
    m = re.match(r'^\t\t\t(\w+)=(.*?),?$', l)
    if m:
        k, v = m.groups()
        if k == 'name': cur['name'] = json.loads(v)
        elif k in ('isNotable', 'isKeystone', 'isJewelSocket', 'isAttribute', 'isAscendancyStart'): cur[k] = True
        elif k == 'ascendancyName': cur['asc'] = json.loads(v)
        continue
    m = re.match(r'^\t\t\t\t\[\d+\]=(".*")', l)
    if m and cur is not None and 'statsDone' not in cur:
        cur['stats'].append(json.loads(m.group(1)))
    if l == '\t\t\t},' or l == '\t\t\t}': pass
out = {}
for i, n in nodes.items():
    t = 'k' if n.get('isKeystone') else 'n' if n.get('isNotable') else 'j' if n.get('isJewelSocket') else 'a' if n.get('isAttribute') else 's'
    if n.get('isAscendancyStart'): continue
    if not (n.get('isKeystone') or n.get('isNotable') or n.get('isJewelSocket') or n.get('isAttribute') or n.get('asc')): continue
    e = [n.get('name', ''), t]
    if t in 'kn': e.append(n['stats'][:4])
    if n.get('asc'): e += [None] * (3 - len(e)) + [n['asc']]
    out[i] = e
json.dump(out, open(sys.argv[2], 'w'), separators=(',', ':'))
from collections import Counter
print(len(out), Counter(v[1] for v in out.values()))
