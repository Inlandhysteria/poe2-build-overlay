# Genera data/gamedata.json: tutte le gemme (pesi attributi, livelli), basi armi/armature, classi.
import json,re,glob,sys
g=json.load(open('/home/user/repoe-fork/poe2/data/skill_gems.json'))
bi=json.load(open('/home/user/repoe-fork/poe2/data/base_items.json'))
classes=json.load(open('/tmp/classes.json'))
lvl={}
for f in glob.glob('/home/user/pob2/src/Data/Skills/*.lua'):
    t=open(f,encoding='utf-8').read()
    for m in re.finditer(r'skills\["([^"]+)"\] = \{(.*?)\n\}', t, re.S):
        lm=re.search(r'\n\tlevels = \{(.*?)\n\t\},', m.group(2), re.S)
        if not lm: continue
        reqs={}
        for x in re.finditer(r'\[(\d+)\] = \{[^\n]*?levelRequirement = (\d+)', lm.group(1)):
            reqs[int(x.group(1))]=int(x.group(2))
        if reqs: lvl[m.group(1)]=[reqs[k] for k in sorted(reqs)][:20]
pobgems=open('/home/user/pob2/src/Data/Gems.lua',encoding='utf-8').read()
# Several entries share a name (weapon variants granted by uniques/ascendancies). Keep the base gem,
# except default attacks (Mace Strike...), whose variants together list the weapons they work with.
ents={}
for m in re.finditer(r'\t\tname = "([^"]+)",(.*?)\n\t\},',pobgems,re.S):
    ents.setdefault(m.group(1),[]).append(m.group(2))
def weapon_req(bodies):
    if any('PlayerDefault' in b for b in bodies):
        u=[]
        for b in bodies:
            w=re.search(r'weaponRequirements = "([^"]*)"',b)
            if w: u+= [x for x in w.group(1).split(', ') if x not in u]
        return ', '.join(u) or None
    w=re.search(r'weaponRequirements = "([^"]*)"',bodies[0])
    return w.group(1) if w else ('Buckler' if 'active_blocking = true' in bodies[0] else None)
wreq={n:r for n,b in ents.items() if (r:=weapon_req(b))}
gems={}
for k,v in g.items():
    b=v.get('base_item')
    if not b or b.get('release_state')!='released': continue
    n=b['display_name']
    if n in gems: continue
    w=v['requirement_weights']
    e={'t':'s' if v['gem_type']=='support' else 'a','str':w['strength'],'dex':w['dexterity'],'int':w['intelligence']}
    if v['gem_type']!='support':
        gs=(v.get('grants_skills') or [None])[0]
        if gs in lvl: e['lr']=lvl[gs]
        if n in wreq: e['weapon']=wreq[n]
    gems[n]=e
STD=[0,3,6,10,14,18,22,26,31,36,41,46,52,58,64,66,72,78,84,90]
for n,e in gems.items():
    if e['t']=='a' and e.get('lr')==STD: e['lr']='std'
def bases(cls, pred=lambda r:True):
    res={}
    for k,v in bi.items():
        if v.get('item_class')!=cls or v['release_state']!='released': continue
        nm=v['name']
        if nm.startswith(('Runeforged','Runemastered','Energy Blade')) or 'Corroded' in nm: continue
        r=v.get('requirements') or {}
        if not pred(r) or v.get('drop_level',0)<1: continue
        res[nm]=[nm,v['drop_level'],r.get('strength',0),r.get('dexterity',0),r.get('intelligence',0)]
    return sorted(res.values(), key=lambda x:x[1])
weapon_classes=['One Hand Sword','Two Hand Sword','One Hand Axe','Two Hand Axe','One Hand Mace','Two Hand Mace','Dagger','Claw','Spear','Flail','Quarterstaff','Bow','Crossbow','Wand','Sceptre','Staff','Talisman']
weapons={c:bases(c) for c in weapon_classes}
weapons={c:b for c,b in weapons.items() if b}
def armtype(r):
    k=''.join(a for a,key in (('str','strength'),('dex','dexterity'),('int','intelligence')) if r.get(key,0)>0)
    return k
body={}
for k,v in bi.items():
    if v.get('item_class')!='Body Armour' or v['release_state']!='released' or v['name'].startswith(('Runeforged','Runemastered')): continue
    r=v.get('requirements') or {}
    t=armtype(r)
    if not t: continue
    body.setdefault(t,{})[v['name']]=[v['name'],v['drop_level'],r.get('strength',0),r.get('dexterity',0),r.get('intelligence',0)]
body={t:sorted(d.values(),key=lambda x:x[1]) for t,d in body.items()}
data={'gems':gems,'stdLevelReq':STD,'weapons':weapons,'body':body,'classes':classes,
      'gameVersion':open('/home/user/repoe-fork/poe2/version.txt').read().strip()}
json.dump(data,open('/home/user/overlay/data/gamedata.json','w'),separators=(',',':'),ensure_ascii=False)
print(len(gems),'gems', list(weapons), list(body))
missing=[n for n,e in gems.items() if e['t']=='a' and 'lr' not in e]
print('active w/o levels',len(missing),missing[:10])
