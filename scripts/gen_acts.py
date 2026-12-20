"""Adds act level ranges to data/gamedata.json from repoe-fork/poe2 data/world_areas.json.
Usage: python3 scripts/gen_acts.py /path/to/repoe-fork/poe2/data/world_areas.json"""
import json, sys, collections, os
src = sys.argv[1]
d = json.load(open(src))
areas = d if isinstance(d, list) else list(d.values())
acts = collections.defaultdict(list)
for a in areas:
    i, n = a.get('id') or '', a.get('name') or ''
    if not i.startswith('G') or '[DNT' in n or 'WorldMap' in i or a.get('area_level', 0) <= 1 and a['act'] != 1:
        continue
    acts[a['act']].append(a['area_level'])
out = {str(k): [min(v), max(v)] for k, v in sorted(acts.items()) if k < 10}
p = os.path.join(os.path.dirname(__file__), '..', 'data', 'gamedata.json')
g = json.load(open(p))
g['acts'] = out
json.dump(g, open(p, 'w'), separators=(',', ':'))
print(out)
