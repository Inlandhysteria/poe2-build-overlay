const assert = require('assert');
const L = require('../src/logic');
const build = require('../builds/cyclone-duelist.json');
const data = require('../data/gamedata.json');

assert.deepStrictEqual(L.parseLine('2026/12/17 20:01:02 1234 abcd [INFO Client 5678] : therealswordland (Duelist) is now level 12'),
  { type: 'level', name: 'therealswordland', cls: 'Duelist', level: 12 });
assert.strictEqual(L.parseLine('x [INFO Client 5678] : Exile (Master at Arms) is now level 70').level, 70);
assert.strictEqual(L.parseLine('x [INFO Client 5678] @From Tizio: wtb 12'), null);
assert.strictEqual(L.parseLine('x [INFO Client 5678] #Pippo: (Duelist) ho 12'), null);
assert.deepStrictEqual(L.parseLine('x [DEBUG Client 1] Generating level 15 area "G1_7" with seed 1'), { type: 'area', areaLevel: 15, areaId: 'G1_7' });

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
