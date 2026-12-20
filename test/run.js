const assert = require('assert');
const L = require('../src/logic');
const build = require('../builds/cyclone-duelist.json');
const data = require('../data/gamedata.json');

const noTime = (r) => { if (r) delete r.time; return r; };
assert.deepStrictEqual(noTime(L.parseLine('2026/12/17 20:01:02 1234 abcd [INFO Client 5678] : therealswordland (Duelist) is now level 12')),
  { type: 'level', name: 'therealswordland', cls: 'Duelist', level: 12 });
assert.strictEqual(L.parseLine('2026/12/17 20:01:02 1234 abcd [INFO Client 5678] : therealswordland (Duelist) is now level 12').time, new Date(2026, 11, 17, 20, 1, 2).getTime());
assert.strictEqual(L.parseLine('x [INFO Client 5678] : Exile (Master at Arms) is now level 70').level, 70);
assert.strictEqual(L.parseLine('x [INFO Client 5678] @From Tizio: wtb 12'), null);
assert.strictEqual(L.parseLine('x [INFO Client 5678] #Pippo: (Duelist) ho 12'), null);
assert.deepStrictEqual(noTime(L.parseLine('x [DEBUG Client 1] Generating level 15 area "G1_7" with seed 1')), { type: 'area', areaLevel: 15, areaId: 'G1_7' });

assert.strictEqual(L.gemStatRequirement(90, 50), 86);
assert.strictEqual(L.findGem(data, 'Living Lightning').name, 'Living Lightning I');
assert.strictEqual(L.gemColor(data, "Medved's Felling"), 'none');

for (const p of build.phases) {
  const c = L.supportCapacity(data, p);
  assert.deepStrictEqual(c, p.capacity, p.id);
  for (const s of p.skills) {
    assert.ok(L.findGem(data, s.gem), 'missing gem ' + s.gem);
    for (const sp of s.supports) assert.ok(L.findGem(data, sp), 'missing support ' + sp);
  }
}
const r1 = L.requirementsAt(build, data, 60, { weaponReduction: 50 });
const r0 = L.requirementsAt(build, data, 60, {});
assert.ok(r1.gear.weapon.str < r0.gear.weapon.str);
for (const lv of [1, 23, 46, 70, 90]) {
  const r = L.recommend(build, data, lv, { str: 11, dex: 11, int: 7 });
  console.log(lv, r.pick, '|', r.rows.map(x => `${x.attr}:${x.now}/${x.soon}`).join(' '), '|', r.reason);
}
console.log(L.levelUpDiff(build, data, 45, 46));
module.exports = { build, data };
if (require.main === module) { require('./importer.test.js'); console.log('OK'); }

// Per-build profiles.
{
  let c = { activeBuild: 'a', character: 'Bob', attrs: { str: 60, dex: 40, int: 9 }, attrsConfirmed: true, manualLevel: null, weaponReduction: 20 };
  c = L.switchProfile(c, 'b', { str: 7, dex: 15, int: 7 });
  assert.strictEqual(c.character, ''); assert.strictEqual(c.attrs.dex, 15); assert.strictEqual(c.attrsConfirmed, false);
  c.character = 'Alice';
  assert.strictEqual(L.buildForCharacter(c, 'Bob'), 'a');
  assert.strictEqual(L.buildForCharacter(c, 'Alice'), null);
  c = L.switchProfile(c, 'a');
  assert.strictEqual(c.character, 'Bob'); assert.strictEqual(c.attrs.str, 60); assert.strictEqual(c.weaponReduction, 20);
  assert.strictEqual(c.profiles.b.character, 'Alice');
  assert.strictEqual(L.switchProfile(c, 'a'), c);
}
console.log('profiles OK');

// Item check
{
  const I = require('../src/items.js');
  const build = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'builds', 'cyclone-duelist.json'), 'utf8'));
  const sword = 'Item Class: Two Hand Swords\nRarity: Rare\nDoom Edge\nCorroded Blade\n--------\nPhysical Damage: 40-75 (augmented)\nCritical Hit Chance: 5.00%\nAttacks per Second: 1.25\n--------\nRequires: Level 33, 52 (unmet) Str, 52 Dex\n--------\nItem Level: 40\n--------\nAdds 10 to 20 Physical Damage\n+1 to Level of all Melee Skills\n+12 to Strength';
  const it = I.parseItem(sword);
  assert.deepStrictEqual(it.req, { level: 33, str: 52, dex: 52, int: 0 });
  assert.strictEqual(it.slot, 'weapon'); assert.strictEqual(it.mods.length, 3);
  const st = I.itemStats(it); assert.strictEqual(st.pdps, 71.9); assert.strictEqual(st.str, 12);
  const r = I.checkItem(it, { build, phase: build.phases[1], level: 30, attrs: { str: 45, dex: 30, int: 20 }, weaponReduction: 20, worn: [] });
  assert.strictEqual(r.verdict, 'no'); assert.ok(r.problems.some(p => /level 33/.test(p))); assert.ok(r.problems.some(p => /42 DEX/.test(p)));
  assert.ok(r.useful.some(u => u.label === 'Physical damage'));
  const ring = (life) => `Item Class: Rings\nRarity: Rare\nX\nIron Ring\n--------\nRequires: Level 20\n--------\nItem Level: 30\n--------\n+${life} to maximum Life\n+20% to Fire and Cold Resistances`;
  const rr = I.checkItem(I.parseItem(ring(40)), { build, phase: build.phases[1], level: 30, attrs: { str: 45, dex: 30, int: 20 }, worn: [I.parseItem(ring(70)), I.parseItem(ring(30))] });
  assert.strictEqual(rr.diffs.find(d => d.key === 'life').delta, 10);
  assert.strictEqual(rr.diffs.find(d => d.key === 'cold').new, 20);
  assert.strictEqual(I.parseItem('hello'), null);
}
console.log('items OK');

// Phase changes
{
  const L2 = require('../src/logic.js');
  const a = { skills: [{ gem: 'A', supports: ['Rage I', 'X'] }, { gem: 'B', supports: [] }] };
  const b = { skills: [{ gem: 'A', supports: ['Rage II', 'Y'] }, { gem: 'C', supports: ['Z'] }], spirit: 30 };
  const t = L2.phaseChanges(a, b).map(s => s.text);
  assert.deepStrictEqual(t, ['Add C with Z', 'Remove B', 'A: upgrade Rage I to Rage II', 'A: remove X', 'A: add Y', 'Spirit needed: 30 (was 0)']);
  const build = { phases: [{ id: 'p1', from: 1 }, { id: 'p2', from: 23 }] };
  assert.strictEqual(L2.nextPhase(build, 20).inLevels, 3); assert.strictEqual(L2.nextPhase(build, 30), null);
}
console.log('phases OK');

// Zone warnings and session stats
{
  assert.strictEqual(L.zoneCheck(20, 'G2_1', 12).kind, 'high');
  assert.strictEqual(L.zoneCheck(14, 'G2_1', 12), null);
  assert.strictEqual(L.zoneCheck(1, 'G1_town', 30), null);
  assert.deepStrictEqual(noTime(L.parseLine('2026/12/17 20:01:02 1 a [INFO Client 1] : Bob has been slain.')), { type: 'death', name: 'Bob' });
  assert.strictEqual(L.parseLine('x [INFO Client 1] @From Tizio: Bob has been slain.'), null);
  const t0 = 1e12, sess = L.newSession(t0, 10);
  L.sessionUpdate(sess, { type: 'area', areaId: 'G1_1', time: t0 }, 'Bob');
  L.sessionUpdate(sess, { type: 'level', name: 'Bob', level: 11, time: t0 + 1 }, 'Bob');
  L.sessionUpdate(sess, { type: 'death', name: 'Al', time: t0 + 2 }, 'Bob');
  L.sessionUpdate(sess, { type: 'death', name: 'Bob', time: t0 + 3 }, 'Bob');
  L.sessionUpdate(sess, { type: 'area', areaId: 'G2_1', time: t0 + 30 * 60000 }, 'Bob');
  const sum = L.sessionSummary(sess, t0 + 60 * 60000);
  assert.strictEqual(sum.gained, 1); assert.strictEqual(sum.perHour, 1); assert.strictEqual(sum.deaths, 1);
  assert.deepStrictEqual(sum.acts, [{ act: 1, minutes: 30, current: false }, { act: 2, minutes: 30, current: true }]);
}
console.log('session OK');

// Path of Building import
(async () => {
  const P = require('../src/pob.js');
  const fs = require('fs'), zlib = require('zlib'), path = require('path');
  const xml = fs.readFileSync(path.join(__dirname, 'fixtures', 'pob-sample.xml'), 'utf8');
  const code = zlib.deflateSync(Buffer.from(xml)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  assert.strictEqual(await P.decodeCode(code), xml);
  await assert.rejects(P.decodeCode('hello'));
  const tree = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'tree.json'), 'utf8'));
  const { build: b, warnings } = P.toBuild(xml, data, L, { tree });
  assert.strictEqual(b.class, 'Duelist'); assert.strictEqual(b.ascendancy, 'Master at Arms');
  assert.deepStrictEqual(b.phases.map(p => [p.label, p.from, p.to]), [['Level 1-30', 1, 29], ['Level 30+', 30, 100]]);
  assert.deepStrictEqual(b.phases[0].skills[0], { gem: 'Charged Slash', supports: ['Rage I', 'Rapid Attacks I'], core: true });
  assert.strictEqual(b.phases[0].skills[1].set, 2);
  assert.strictEqual(b.phases[1].skills.length, 1); // disabled group skipped
  const t = b.phases[1].tree;
  assert.strictEqual(t.keystones[0].name, "Zealot's Oath"); assert.ok(t.keystones[0].isNew);
  assert.strictEqual(t.ascendancyPoints, 3); assert.deepStrictEqual(t.attributes, { str: 2, dex: 0, int: 0 });
  assert.ok(b.gear[0][1].startsWith('Doom Edge (Corroded Blade): Adds 10 to 20 Physical Damage'));
  assert.deepStrictEqual(b.guide[0].items, ['Use & abuse Parry.', 'Cap resistances first.']);
  assert.strictEqual(P.rawUrl('https://pobb.in/AbC-12'), 'https://pobb.in/pob/AbC-12');
  assert.strictEqual(P.rawUrl('https://example.com/x'), null);
  assert.ok(Array.isArray(warnings));
  console.log('pob OK');
})().catch(e => { console.error(e); process.exit(1); });

// Advanced copy and full comparison
{
  const I = require('../src/items.js');
  const a = I.parseItem('Item Class: Rings\nRarity: Rare\nX\nPearl Ring\n--------\nItem Level: 38\n--------\n{ Suffix Modifier "of Zeal" (Tier: 2) }\n8(7-10)% increased Cast Speed\n+4(3-5)% to all Elemental Resistances');
  assert.deepStrictEqual(a.mods.map(m => m.text), ['8% increased Cast Speed', '+4% to all Elemental Resistances']);
  const b = I.parseItem('Item Class: Rings\nRarity: Magic\nY Ring\n--------\nItem Level: 20\n--------\nAdds 3 to 6 Fire Damage to Attacks');
  const r = I.checkItem(a, { level: 40, attrs: {}, worn: [b] });
  assert.strictEqual(r.diffs.find(d => /Cast Speed/.test(d.label)).delta, 8);
  assert.strictEqual(r.diffs.find(d => /Fire Damage/.test(d.label)).worn, 4.5);
}
console.log('items2 OK');

// Flasks and charms
{
  const I = require('../src/items.js');
  const c = I.parseItem("Item Class: Charms\nRarity: Unique\nBeira's Anguish\nDousing Charm\n--------\nLasts 3 Seconds\nCurrently has 40 Charges\n--------\nRequires: Level 32\n--------\nItem Level: 80\n--------\n22% Chance to gain a charge when you kill an enemy\n--------\nThey found a crying child tied to a frozen pyre.\nShe was clad in ice, but the village was ash.\n--------\nUsed automatically when condition is met. Can only hold charges while in belt.");
  assert.strictEqual(c.slot, 'charm');
  assert.deepStrictEqual(c.mods.map(m => m.text), ['Lasts 3 Seconds', '22% Chance to gain a charge when you kill an enemy']);
  assert.strictEqual(I.checkItem(c, { build, phase: build.phases[1], level: 40, attrs: {}, worn: [] }).verdict, 'best');
  assert.strictEqual(I.parseItem('Item Class: Mana Flasks\nRarity: Normal\nSmall Mana Flask\n--------\nRecovers 50 Mana over 2 Seconds').slot, 'manaflask');
}
console.log('flasks OK');

// Charms from Mobalytics
{
  const Imp = require('../src/importer.js');
  assert.deepStrictEqual(Imp.charmsOf({ trade: [{ category: 'flask.charm', name: "Beira's Anguish", type: 'Dousing Charm' }], eqItems: ['Thawing Charm'], eqNotes: ['Use Nascent Hope (Golden Charm) early'] }),
    ["Beira's Anguish (Dousing Charm)", 'Thawing Charm', 'Nascent Hope (Golden Charm)']);
  assert.deepStrictEqual(L.phaseChanges({ skills: [], charms: ['A'] }, { skills: [], charms: ['A', 'B'] }).map(s => s.text), ['Charm: equip B']);
}
console.log('charms OK');

// Gear priorities by slot
{
  const L2 = require('../src/logic.js');
  const pr = L2.parsePriorities(['Weapon: Phys damage > +Melee skills > Attack speed', 'Gloves', 'Attack speed > Life > Resistances', 'Use an increased Armour and Energy Shield ring.', 'Boots - Movement speed > Life', 'Phys > Crit']);
  assert.deepStrictEqual(pr.map(x => x.slot), ['Weapon', 'Gloves', 'Boots']);
  assert.deepStrictEqual(pr[1].prio, ['Attack speed', 'Life', 'Resistances']);
  const b = build;
  const early = L2.gearFor(b, b.phases[0]), late = L2.gearFor(b, b.phases[b.phases.length - 1]);
  const belt = (l) => l.find(x => x.slot === 'Belt');
  assert.strictEqual(belt(early).uniqueNow, null); assert.strictEqual(belt(late).uniqueNow, "Ryslatha's Coil");
  assert.strictEqual(early.find(x => x.slot === 'Boots').uniqueNow, null);
  assert.strictEqual(early.find(x => x.slot === 'Boots').uniqueSoon, 'Wake of Destruction');
  const p2 = L2.gearFor(b, b.phases[1], data), p3 = L2.gearFor(b, b.phases[2], data);
  const s2 = p2.find(x => x.slot === 'Weapon set II');
  assert.ok(s2 && s2.gems.some(g => g.gem === 'Parry' && g.weapon === 'Buckler'), 'set II in 23-46');
  assert.strictEqual(s2.main, 'Dagger'); assert.strictEqual(s2.off, 'Buckler');
  assert.ok(!p2.find(x => x.slot === 'Weapon set III'), 'set III not before its phase');
  const s3 = p3.find(x => x.slot === 'Weapon set III');
  assert.strictEqual(s3.main, 'One Hand Sword'); assert.strictEqual(s3.off, 'One Hand Sword');
  // Derived hands without curated data
  const nb = { ...b, weaponSets: undefined, gearSlots: undefined };
  const d3 = L2.gearFor(nb, b.phases[2], data).find(x => x.slot === 'Weapon set III');
  assert.strictEqual(d3.main, 'One Hand Sword'); assert.strictEqual(d3.off, 'One Hand Sword');
  const d2 = L2.gearFor(nb, b.phases[1], data).find(x => x.slot === 'Weapon set II');
  assert.strictEqual(d2.main, 'Dagger'); assert.strictEqual(d2.off, 'Buckler');
  assert.strictEqual(p3.find(x => x.slot === 'Weapon set III').uniqueNow, 'Greentusk');
  assert.strictEqual(p3.find(x => x.slot === 'Boots').uniqueNow, 'Wake of Destruction');
  const I2 = require('../src/items.js');
  const wake = I2.parseItem(['Item Class: Boots', 'Rarity: Unique', 'Wake of Destruction', 'Secured Leggings', '--------', 'Requirements:', 'Level: 16', 'Str: 14', 'Int: 14', '--------', 'Item Level: 60', '--------', '10% increased Movement Speed', 'Drop Shocked Ground while moving, lasting 8 seconds'].join('\n'));
  const rw = I2.checkItem(wake, { build: b, phase: b.phases[1], level: 30, attrs: { str: 100, dex: 46, int: 17 }, named: L2.namedUniques(b), weapons: L2.buildWeapons(b, data), worn: null });
  assert.strictEqual(rw.verdict, 'keep'); assert.strictEqual(rw.recommendedFrom, 46);
  const rw2 = I2.checkItem(wake, { build: b, phase: b.phases[2], level: 50, attrs: { str: 100, dex: 46, int: 17 }, named: L2.namedUniques(b), worn: null });
  assert.strictEqual(rw2.verdict, 'best');
  assert.ok(late.find(x => x.slot === 'Gloves').current[0] === '+Melee skills');
  const lb = L2.requirementsAt(b, data, 60, { bodyType: 'strint' });
  assert.ok(lb.gear.body && lb.gear.body.int > 0, 'body choice used');
  console.log('gear OK');
}

// Acts as phases, other players in the log
{
  const Imp = require('../src/importer.js');
  const acts = data.acts;
  assert.deepStrictEqual(Imp.levelRange('Act 1', [], acts), { from: 1, to: acts['1'][1] });
  assert.deepStrictEqual(Imp.levelRange('Act 2-3', [], acts), { from: acts['2'][0], to: acts['3'][1] });
  assert.deepStrictEqual(Imp.levelRange('Acts 1 to 3', [], acts), { from: 1, to: acts['3'][1] });
  assert.deepStrictEqual(Imp.levelRange('Lvl 23-46', [], acts), { from: 23, to: 46 });
  const raw = { url: 'https://mobalytics.gg/poe-2/builds/x', title: 'Chaos Dot Lich', classLinks: [], variants: ['Endgame', 'Act 3', 'Act 1', 'Act 2'].map(label => ({ label, cards: [{ gem: 'Essence Drain', supports: [] }], skillNotes: [], varNotes: [], eqNotes: [], trade: [], eqItems: [] })) };
  const b = Imp.toBuild(raw, data, L).build;
  assert.deepStrictEqual(b.phases.map(p => p.label), ['Act 1', 'Act 2', 'Act 3', 'Endgame']);
  assert.strictEqual(b.phases[1].from, acts['2'][0]);
  assert.strictEqual(b.class, 'Witch');
  assert.deepStrictEqual(noTime(L.parseLine('2026/12/20 20:01:02 1 a [INFO Client 5] : FriendChar has joined the area.')), { type: 'player', name: 'FriendChar' });
  console.log('acts OK');
}
