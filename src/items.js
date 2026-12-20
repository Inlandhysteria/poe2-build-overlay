// Item check: parses the text PoE 2 copies with Ctrl+C, compares it with the build's
// gear priorities and with the item worn in the same slot. Shared by desktop and web.
(function (root) {
  const SEP = /^-{4,}$/;
  const SLOTS = {
    helmets: 'helmet', 'body armours': 'body', gloves: 'gloves', boots: 'boots', belts: 'belt', amulets: 'amulet', rings: 'ring',
    shields: 'offhand', bucklers: 'offhand', foci: 'offhand', quivers: 'offhand',
    flasks: 'lifeflask', 'life flasks': 'lifeflask', 'mana flasks': 'manaflask', charms: 'charm', jewels: 'jewel',
  };
  const SLOT_LABEL = { weapon: 'Weapon', offhand: 'Off hand', helmet: 'Helmet', body: 'Body armour', gloves: 'Gloves', boots: 'Boots', belt: 'Belt', amulet: 'Amulet', ring: 'Ring', ring1: 'Ring (left)', ring2: 'Ring (right)', flask: 'Flask', lifeflask: 'Life flask', manaflask: 'Mana flask', charm: 'Charm', charm1: 'Charm 1', charm2: 'Charm 2', charm3: 'Charm 3', jewel: 'Jewel' };
  const UTILITY = /^(lifeflask|manaflask|charm)$/;
  const CASTER = /wands|staves|sceptres|foci/;
  const WEAPON = /swords|axes|maces|daggers|claws|spears|flails|bows|crossbows|quarterstaves|staves|wands|sceptres|talismans|traps/;

  function slotOf(itemClass) {
    const c = String(itemClass || '').toLowerCase();
    if (SLOTS[c]) return SLOTS[c];
    if (WEAPON.test(c)) return 'weapon';
    return 'other';
  }

  const num = (s) => parseFloat(String(s).replace(/[^0-9.\-]/g, '')) || 0;
  // Ctrl+Alt+C (advanced copy) adds the roll range after each number: "+4(3-5)%". Keep the value only.
  const clean = (s) => s.replace(/(\d+(?:\.\d+)?)\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, '$1').replace(/\s*\((augmented|unmet|implicit|rune|enchant|crafted|fractured|desecrated|corrupted)\)\s*/gi, ' ').trim();

  function parseItem(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n').map(l => l.trim());
    if (!/^Item Class:/i.test(lines[0] || '')) return null;
    const sections = [[]];
    for (const l of lines) { if (SEP.test(l)) sections.push([]); else if (l) sections[sections.length - 1].push(l); }
    const head = sections[0];
    const item = {
      itemClass: head[0].replace(/^Item Class:\s*/i, ''), rarity: '', name: '', base: '',
      props: {}, req: { level: 0, str: 0, dex: 0, int: 0 }, itemLevel: 0, mods: [], corrupted: false, text: lines.join('\n'),
    };
    const rest = head.slice(1).filter(l => { const m = l.match(/^Rarity:\s*(.+)/i); if (m) { item.rarity = m[1]; return false; } return true; });
    item.name = rest[0] || '';
    item.base = rest[1] || rest[0] || '';
    item.slot = slotOf(item.itemClass);
    for (let si = 1; si < sections.length; si++) {
      const sec = sections[si];
      let kind = null;
      for (let i = 0; i < sec.length; i++) {
        const l = sec[i];
        let m;
        if ((m = l.match(/^Requires:?\s*(.*)$/i)) && (m[1] || '').length) {
          for (const part of m[1].split(',')) {
            const p = part.replace(/\(unmet\)/i, '').trim();
            let q;
            if ((q = p.match(/^Level\s+(\d+)/i))) item.req.level = +q[1];
            else if ((q = p.match(/^(\d+)\s+(Str|Dex|Int)/i))) item.req[q[2].toLowerCase()] = +q[1];
            else if ((q = p.match(/^(Str|Dex|Int)\w*\s+(\d+)/i))) item.req[q[1].toLowerCase()] = +q[2];
          }
          kind = 'meta'; continue;
        }
        if (/^Requirements:$/i.test(l)) { kind = 'req'; continue; }
        if (kind === 'req' && (m = l.match(/^(Level|Str|Dex|Int)\w*:\s*(\d+)/i))) { const k = m[1].toLowerCase(); item.req[k === 'level' ? 'level' : k] = +m[2]; continue; }
        if ((m = l.match(/^Item Level:\s*(\d+)/i))) { item.itemLevel = +m[1]; kind = 'meta'; continue; }
        if (/^Corrupted$/i.test(l)) { item.corrupted = true; continue; }
        if ((m = l.match(/^([A-Za-z][A-Za-z ]+):\s*(.+)$/)) && !/^Grants Skill/i.test(l) && !/^\+?\d/.test(l) && kind !== 'mods') {
          item.props[m[1].trim()] = m[2].trim();
          continue;
        }
        if (/^(Sockets|Stack Size|Note|Place into|Right click|Can be|Can only hold|Used automatically|Unidentified)/i.test(l) || /^".*"$/.test(l)) continue;
        if (/^\{.*\}$/.test(l) || /^\(.*\)$/.test(l)) continue; // advanced copy: modifier headers and reminder text
        const tag = (l.match(/\((implicit|rune|enchant|crafted|fractured|desecrated)\)/i) || [])[1];
        item.mods.push({ text: clean(l), kind: tag ? tag.toLowerCase() : 'explicit', sec: si });
        kind = 'mods';
      }
    }
    // Flavour text of uniques: a section of plain sentences (no numbers, each ending with a full stop).
    const flavour = new Set();
    sections.forEach((sec, i) => { if (i > 1 && /unique/i.test(item.rarity) && sec.length && sec.every(l => !/\d/.test(l) && /[.!?"…]$/.test(l))) flavour.add(i); });
    const last = sections.length - 1;
    if (/unique/i.test(item.rarity) && last > 1 && !sections[last].some(l => /\d/.test(l))) flavour.add(last);
    item.mods = item.mods.filter(m => !flavour.has(m.sec));
    // Flasks and charms: the first section ("Recovers 120 Life over 3 Seconds", "Lasts 3 Seconds", charges) are properties.
    if (UTILITY.test(item.slot)) for (const m of item.mods) if (m.sec === 1) m.kind = 'property';
    item.mods = item.mods.filter(m => !/^Currently has \d+ Charges$/i.test(m.text));
    return item;
  }

  // Numbers that can be compared between two items of the same slot.
  const STATS = [
    ['life', 'Life'], ['mana', 'Mana'], ['es', 'Energy Shield'], ['armour', 'Armour'], ['evasion', 'Evasion'],
    ['fire', 'Fire res %'], ['cold', 'Cold res %'], ['lightning', 'Lightning res %'], ['chaos', 'Chaos res %'],
    ['str', 'Strength'], ['dex', 'Dexterity'], ['int', 'Intelligence'], ['spirit', 'Spirit'],
    ['move', 'Movement speed %'], ['skills', '+ skill levels'],
    ['pdps', 'Physical DPS'], ['edps', 'Elemental DPS'], ['dps', 'Total DPS'], ['aps', 'Attacks per second'], ['crit', 'Crit chance %'],
  ];

  function avgRanges(s) {
    let t = 0;
    for (const m of String(s).matchAll(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g)) t += (parseFloat(m[1]) + parseFloat(m[2])) / 2;
    return t;
  }

  function itemStats(item) {
    const s = {};
    const add = (k, v) => { s[k] = (s[k] || 0) + v; };
    const p = item.props;
    if (p['Armour']) add('armour', num(p['Armour']));
    if (p['Evasion Rating']) add('evasion', num(p['Evasion Rating']));
    if (p['Energy Shield']) add('es', num(p['Energy Shield']));
    if (p['Spirit']) add('spirit', num(p['Spirit']));
    const aps = p['Attacks per Second'] ? num(p['Attacks per Second']) : 0;
    if (aps) {
      const phys = avgRanges(p['Physical Damage'] || '');
      const ele = avgRanges(p['Elemental Damage'] || '') + avgRanges(p['Fire Damage'] || '') + avgRanges(p['Cold Damage'] || '') + avgRanges(p['Lightning Damage'] || '');
      s.aps = aps; s.pdps = Math.round(phys * aps * 10) / 10; s.edps = Math.round(ele * aps * 10) / 10; s.dps = Math.round((s.pdps + s.edps) * 10) / 10;
    }
    if (p['Critical Hit Chance']) s.crit = num(p['Critical Hit Chance']);
    for (const { text } of item.mods) {
      let m;
      const n = ((text.match(/[+-]?\d+(?:\.\d+)?/) || [])[0]);
      const v = n ? parseFloat(n) : 0;
      if (/to maximum Life$/i.test(text)) add('life', v);
      else if (/to maximum Mana$/i.test(text)) add('mana', v);
      else if (/to maximum Energy Shield$/i.test(text) && !aps && !p['Energy Shield']) add('es', v);
      else if (/to Armour$/i.test(text) && !p['Armour']) add('armour', v);
      else if (/to Evasion Rating$/i.test(text) && !p['Evasion Rating']) add('evasion', v);
      else if (/to Spirit$/i.test(text) && !p['Spirit']) add('spirit', v);
      else if (/to all Elemental Resistances/i.test(text)) { add('fire', v); add('cold', v); add('lightning', v); }
      else if ((m = text.match(/to (Fire|Cold|Lightning|Chaos)(?: and (Fire|Cold|Lightning|Chaos))? Resistances?$/i))) { add(m[1].toLowerCase(), v); if (m[2]) add(m[2].toLowerCase(), v); }
      else if (/to all Attributes/i.test(text)) { add('str', v); add('dex', v); add('int', v); }
      else if ((m = text.match(/to (Strength|Dexterity|Intelligence)(?: and (Strength|Dexterity|Intelligence))?$/i))) { add(m[1].slice(0, 3).toLowerCase(), v); if (m[2]) add(m[2].slice(0, 3).toLowerCase(), v); }
      else if (/increased Movement Speed/i.test(text)) add('move', v);
      else if (/to Level of all .*Skills?$/i.test(text)) add('skills', v);
      else if (n) {
        // Every other modifier: compared line by line with the same modifier on the worn item.
        const nums = (text.match(/\d+(?:\.\d+)?/g) || []).map(Number);
        const t = text.replace(/[+-]?\d+(?:\.\d+)?/g, '#');
        const val = /# to #/.test(t) && nums.length >= 2 ? (nums[0] + nums[1]) / 2 : v;
        s.other = s.other || {};
        s.other[t] = (s.other[t] || 0) + val;
      }
    }
    return s;
  }

  // What the build asks for, as keyword groups found in its gear notes.
  const WANTS = [
    { key: 'life', label: 'Life', note: /\blife\b(?! (leech|recovery|flask|regen))/i, mod: /to maximum Life$/i },
    { key: 'res', label: 'Resistances', note: /resist/i, mod: /Resistances?$/i },
    { key: 'move', label: 'Movement speed', note: /movement speed|\bmove ?speed/i, mod: /Movement Speed/i },
    { key: 'phys', label: 'Physical damage', note: /\bphys/i, mod: /Physical Damage/i },
    { key: 'aspd', label: 'Attack speed', note: /attack speed/i, mod: /Attack Speed/i },
    { key: 'cspd', label: 'Cast speed', note: /cast speed/i, mod: /Cast Speed/i },
    { key: 'melee', label: '+ Melee skill levels', note: /melee (skill|level)/i, mod: /Level of all Melee Skills/i },
    { key: 'spell', label: '+ Spell skill levels', note: /\+?\s*spell (skill|level)|level of all spell/i, mod: /Level of all Spell Skills/i },
    { key: 'proj', label: '+ Projectile skill levels', note: /projectile (skill|level)/i, mod: /Level of all Projectile Skills/i },
    { key: 'minion', label: '+ Minion skill levels', note: /minion (skill|level)/i, mod: /Level of all Minion Skills/i },
    { key: 'crit', label: 'Critical hits', note: /\bcrit/i, mod: /Critical/i },
    { key: 'light', label: 'Lightning damage', note: /lightning damage|lightning\/|\/lightning/i, mod: /Lightning Damage/i },
    { key: 'cold', label: 'Cold damage', note: /cold damage|cold\/|\/cold/i, mod: /Cold Damage/i },
    { key: 'fire', label: 'Fire damage', note: /fire damage|fire\/|\/fire/i, mod: /Fire Damage/i },
    { key: 'attr', label: 'Attributes', note: /attribute|\bstr\b|\bdex\b|\bint\b|strength|dexterity|intelligence/i, mod: /to (all Attributes|Strength|Dexterity|Intelligence)/i },
    { key: 'spirit', label: 'Spirit', note: /\bspirit\b/i, mod: /to Spirit$/i, prop: 'Spirit' },
    { key: 'leech', label: 'Life leech', note: /leech/i, mod: /Leech/i },
    { key: 'armour', label: 'Armour', note: /\barmour\b(?! or)/i, mod: /Armour/i, prop: 'Armour' },
    { key: 'evasion', label: 'Evasion', note: /evasion/i, mod: /Evasion/i, prop: 'Evasion Rating' },
    { key: 'es', label: 'Energy shield', note: /energy shield|\bES\b/, mod: /Energy Shield/i, prop: 'Energy Shield' },
    { key: 'mana', label: 'Mana', note: /\bmana\b/i, mod: /to maximum Mana$/i },
  ];
  const NOTE_SLOT = { weapon: /weapon|sword|axe|mace|spear|bow|staff|wand|sceptre|dagger|claw|flail/i, offhand: /shield|buckler|focus|quiver|off.?hand/i, helmet: /helm/i, body: /body|chest/i, gloves: /glove/i, boots: /boot/i, belt: /belt/i, amulet: /amulet|neck/i, ring: /ring/i };

  function gearNotesFor(build, phase, slot) {
    const rows = (build.gear || []).filter(([k]) => NOTE_SLOT[slot] && NOTE_SLOT[slot].test(k));
    const phaseNotes = (phase && phase.gearNotes || []).filter(n => NOTE_SLOT[slot] && NOTE_SLOT[slot].test(n));
    const own = rows.map(r => r[1]).concat(phaseNotes);
    if (own.length) return { text: own.join(' '), specific: true };
    const all = (build.gear || []).filter(([k]) => !/tip/i.test(k)).map(r => r[1]).concat(phase && phase.gearNotes || []);
    return { text: all.join(' '), specific: false };
  }

  function wantsFor(build, phase, slot) {
    const notes = gearNotesFor(build, phase, slot);
    // Weapon damage types only matter on weapons, gloves, rings, amulets and quivers.
    const dmgSlot = /weapon|gloves|ring|amulet|offhand/.test(slot);
    return { notes, wants: WANTS.filter(w => w.note.test(notes.text) && (dmgSlot || !/phys|light|cold|fire|aspd|cspd|crit/.test(w.key) || slot === 'other')) };
  }

  function checkItem(item, ctx) {
    // ctx: { build, phase, level, attrs, weaponReduction, worn: [item,...] }
    const out = { item, slot: item.slot, problems: [], ok: [], useful: [], missing: [], diffs: [] };
    const worn = (ctx.worn || []).filter(Boolean);
    const lvl = ctx.level || 1;
    if (item.req.level > lvl) out.problems.push(`Needs level ${item.req.level} (you are ${lvl}).`);
    else if (item.req.level) out.ok.push(`Level ${item.req.level}: ok.`);
    // Attributes you would have after taking off the item worn in that slot (the first one, for rings the weaker one is chosen below).
    const red = item.slot === 'weapon' && !CASTER.test(item.itemClass.toLowerCase()) ? (ctx.weaponReduction || 0) : 0;
    const wornForReq = worn[0] ? itemStats(worn[0]) : {};
    for (const a of ['str', 'dex', 'int']) {
      const need = Math.ceil((item.req[a] || 0) * (1 - red / 100));
      if (!need) continue;
      const have = (ctx.attrs && ctx.attrs[a] || 0) - (wornForReq[a] || 0);
      if (need > have) out.problems.push(`Needs ${need} ${a.toUpperCase()}${red ? ` (after −${red}%)` : ''}: you would have ${have}${wornForReq[a] ? ` without the worn item's +${wornForReq[a]}` : ''}, ${need - have} short.`);
      else out.ok.push(`${a.toUpperCase()} ${need}: ok (${have}).`);
    }
    if (ctx.build && item.slot === 'weapon' && ctx.build.weapon) {
      const want = String(ctx.build.weapon).toLowerCase().replace(/two hand(ed)? /, '').replace(/one hand(ed)? /, '').replace(/s$/, '');
      const types = (ctx.weapons && ctx.weapons.length ? ctx.weapons : [ctx.build.weapon]).map(w => String(w).toLowerCase().replace(/^dual /, '').replace(/two hand(ed)? /, '').replace(/one hand(ed)? /, '').replace(/s$/, ''));
      const cls = item.itemClass.toLowerCase();
      if (want && !types.some(t => t && cls.includes(t.split(' ').pop()))) out.problems.push(`The build uses ${(ctx.weapons && ctx.weapons.length ? ctx.weapons : [ctx.build.weapon]).join(', ')}; this is ${item.itemClass}.`);
    }
    if (ctx.build && item.slot === 'body' && ctx.build.body) {
      const has = { str: !!item.props['Armour'], dex: !!item.props['Evasion Rating'], int: !!item.props['Energy Shield'] };
      const choices = (ctx.bodyTypes && ctx.bodyTypes.filter(Boolean).length ? ctx.bodyTypes.filter(Boolean) : [ctx.build.body]).map(String);
      const want = choices[0];
      const match = choices.some(w => ['str', 'dex', 'int'].every(a => w.includes(a) === has[a]));
      const label = ['str', 'dex', 'int'].filter(a => want.includes(a)).map(a => ({ str: 'Armour', dex: 'Evasion', int: 'Energy Shield' })[a]).join('/');
      if (!match) out.problems.push(`The build prefers ${label} body armour.`);
    }
    const { wants, notes } = UTILITY.test(item.slot) ? { wants: [], notes: { specific: false } } : wantsFor(ctx.build || {}, ctx.phase, item.slot);
    // An item the build names (a unique in its gear notes) is flagged as recommended.
    const gearText = [...((ctx.build || {}).gear || []).map(r => r.join(' ')), ...((ctx.phase || {}).gearNotes || []), ...((ctx.phase || {}).charms || [])].join(' ').toLowerCase();
    const isUnique = item.name && /unique/i.test(item.rarity);
    const named = isUnique ? (ctx.named || []).find(n => n.name.toLowerCase() === item.name.toLowerCase()) : null;
    out.recommended = !!(isUnique && (named || gearText.includes(item.name.toLowerCase())));
    if (named && named.from > (ctx.level || 1)) out.recommendedFrom = named.from;
    out.notesSpecific = notes.specific;
    for (const w of wants) {
      const hits = item.mods.filter(m => w.mod.test(m.text)).map(m => m.text);
      if (w.prop && item.props[w.prop]) hits.unshift(`${w.prop}: ${item.props[w.prop]}`);
      if (hits.length) out.useful.push({ label: w.label, mods: hits });
      else out.missing.push(w.label);
    }
    const mine = itemStats(item);
    const sameBase = item.slot === 'charm' ? worn.find(w => w.base === item.base) : null;
    const pick = sameBase || (worn.length > 1
      ? worn.map(w => ({ w, score: score(itemStats(w)) })).sort((x, y) => x.score - y.score)[0].w
      : worn[0]);
    out.compareWith = pick || null;
    if (pick) {
      const theirs = itemStats(pick);
      for (const [k, label] of STATS) {
        const a = mine[k] || 0, b = theirs[k] || 0;
        if (a || b) out.diffs.push({ key: k, label, new: a, worn: b, delta: Math.round((a - b) * 100) / 100 });
      }
      const mo = mine.other || {}, to = theirs.other || {};
      for (const t of [...new Set([...Object.keys(mo), ...Object.keys(to)])]) {
        const a = mo[t] || 0, b = to[t] || 0;
        out.diffs.push({ key: 'mod:' + t, label: otherLabel(t), new: a, worn: b, delta: Math.round((a - b) * 100) / 100 });
      }
    } else {
      for (const [k, label] of STATS) if (mine[k]) out.diffs.push({ key: k, label, new: mine[k], worn: null, delta: null });
      for (const [t, v] of Object.entries(mine.other || {})) out.diffs.push({ key: 'mod:' + t, label: otherLabel(t), new: v, worn: null, delta: null });
    }
    out.verdict = out.recommendedFrom ? 'keep' : out.problems.length ? 'no' : out.recommended ? 'best' : UTILITY.test(item.slot) ? 'ok' : (out.missing.length > out.useful.length ? 'meh' : 'yes');
    return out;
  }

  const otherLabel = (t) => /# to #/.test(t) ? t.replace('# to #', '#') + ' (average)' : t;

  // Rough value used only to pick the weaker of two worn rings.
  function score(s) {
    return (s.life || 0) + (s.es || 0) / 2 + ((s.fire || 0) + (s.cold || 0) + (s.lightning || 0)) + (s.chaos || 0) * 1.5 + ((s.str || 0) + (s.dex || 0) + (s.int || 0)) / 2 + (s.dps || 0) / 2;
  }

  const api = { UTILITY, parseItem, itemStats, checkItem, slotOf, wantsFor, SLOT_LABEL, STATS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Items = api;
})(typeof window !== 'undefined' ? window : this);
