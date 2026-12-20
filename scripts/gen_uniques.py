# Unique item names and bases for the importer: python3 scripts/gen_uniques.py <PathOfBuilding-PoE2>/src/Data/Uniques data/uniques.json
import json, os, re, sys
SLOT = {'amulet': 'amulet', 'belt': 'belt', 'body': 'body', 'boots': 'boots', 'gloves': 'gloves', 'helmet': 'helmet', 'ring': 'ring',
        'shield': 'offhand', 'focus': 'offhand', 'quiver': 'offhand', 'flask': 'flask', 'jewel': 'jewel'}
WEAPONS = {'axe', 'bow', 'claw', 'crossbow', 'dagger', 'flail', 'mace', 'sceptre', 'spear', 'staff', 'sword', 'talisman', 'wand', 'traptool'}
out = {}
for f in sorted(os.listdir(sys.argv[1])):
    kind = f[:-4]
    if not f.endswith('.lua') or (kind not in SLOT and kind not in WEAPONS): continue
    src = open(os.path.join(sys.argv[1], f), encoding='utf8').read()
    for block in re.findall(r'\[\[\n(.*?)\]\]', src, re.S):
        lines = [l.strip() for l in block.split('\n') if l.strip()]
        if len(lines) < 2: continue
        name, base = lines[0], lines[1]
        if base.startswith(('Variant', 'Source', 'League', 'Implicits', 'Requires')): continue
        slot = SLOT.get(kind, 'weapon')
        if 'Charm' in base: slot = 'charm'
        out.setdefault(name, [base, slot])
json.dump(out, open(sys.argv[2], 'w'), separators=(',', ':'), ensure_ascii=False, sort_keys=True)
print(len(out))
