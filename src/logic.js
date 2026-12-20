// Shared logic (overlay + tests): phases, gem levels, attribute requirements, log parsing.
(function (root) {
  const ATTRS = ['str', 'dex', 'int'];
  const ATTR_LABEL = { str: 'Strength', dex: 'Dexterity', int: 'Intelligence' };
  const CAPACITY_PER_SUPPORT = 5;

  // In-game formula (as used by Path of Building PoE2) for gem attribute requirements.
  function gemStatRequirement(levelRequirement, weight) {
    if (!weight) return 0;
    const req = Math.round((5 + (levelRequirement - 3) * 1.7) * Math.pow(weight / 100, 0.9)) + 4;
    return req < 8 ? 0 : req;
  }

  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const indexCache = new WeakMap();
  // Finds a gem by name, tolerating small differences ("Living Lightning" -> "Living Lightning I").
  function findGem(data, name) {
    if (!name) return null;
    if (data.gems[name]) return { name, ...data.gems[name] };
    let idx = indexCache.get(data);
    if (!idx) {
      idx = {};
      for (const n of Object.keys(data.gems)) idx[norm(n)] = n;
      indexCache.set(data, idx);
    }
    const k = norm(name);
    const hit = idx[k] || idx[k + 'i'] || idx[k.replace(/i+$/, '')];
    return hit ? { name: hit, ...data.gems[hit] } : null;
  }
  function levelReqOf(data, gem) {
    if (!gem || gem.t === 's') return null;
    return (gem.lr && gem.lr !== 'std') ? gem.lr : data.stdLevelReq;
  }
  function gemColor(data, name) {
    const g = findGem(data, name);
    if (!g) return 'none';
    return g.str ? 'str' : g.dex ? 'dex' : g.int ? 'int' : 'none';
  }

  // Highest gem level usable at the given character level.
  function gemLevelFor(levelReq, charLevel, maxGemLevel) {
    let lvl = 1;
    for (let i = 0; i < levelReq.length && i < maxGemLevel; i++) if (levelReq[i] <= charLevel) lvl = i + 1;
    return lvl;
  }

  function phaseFor(build, level) {
    let found = build.phases[0];
    for (const p of build.phases) if (level >= p.from) found = p;
    return found;
  }

  function bestBase(bases, level) {
    let best = null;
    for (const [name, drop, str, dex, int] of bases || []) {
      if (drop <= level && (!best || drop >= best.drop)) best = { name, drop, str, dex, int };
    }
    return best;
  }

  function supportCapacity(data, phase) {
    const cap = { str: 0, dex: 0, int: 0 };
    for (const s of phase.skills) for (const sup of s.supports) {
      const c = gemColor(data, sup);
      if (c !== 'none') cap[c] += CAPACITY_PER_SUPPORT; // lineage supports have no colour
    }
    return cap;
  }

  // Required value of each attribute at a level, and what drives it.
  function requirementsAt(build, data, level, opts) {
    opts = opts || {};
    const maxGemLevel = opts.maxGemLevel || 20;
    const phase = phaseFor(build, level);
    const res = {};
    for (const a of ATTRS) res[a] = { value: 0, source: '-' };
    const push = (a, value, source) => { if (value > res[a].value) { res[a].value = value; res[a].source = source; } };

    // 1) Support gem capacity: 5 points per support of that colour, summed over all skills.
    const cap = supportCapacity(data, phase);
    for (const a of ATTRS) push(a, cap[a], `support capacity (${cap[a] / CAPACITY_PER_SUPPORT} gems)`);

    // 2) Skill gems at the highest usable level. Core skills always count, utility only if asked.
    const gemLevels = {}, gemReqs = [];
    for (const s of phase.skills) {
      const g = findGem(data, s.gem);
      const lr = levelReqOf(data, g);
      if (!lr) continue;
      const gl = gemLevelFor(lr, level, maxGemLevel);
      gemLevels[s.gem] = gl;
      const r = { gem: s.gem, level: gl, core: !!s.core };
      for (const a of ATTRS) r[a] = gemStatRequirement(lr[gl - 1], g[a]);
      gemReqs.push(r);
      if (s.core || opts.includeUtility) for (const a of ATTRS) push(a, r[a], `${s.gem} lv ${gl}`);
    }

    // 3) Gear: best base you can wear at this level.
    const gear = {};
    const red = Math.max(0, Math.min(100, opts.weaponReduction || 0)) / 100;
    if (opts.weapon !== false && build.weapon && data.weapons[build.weapon]) {
      const b = bestBase(data.weapons[build.weapon], level);
      if (b) {
        for (const a of ATTRS) b[a] = Math.round(b[a] * (1 - red));
        gear.weapon = b;
        for (const a of ATTRS) push(a, b[a], `weapon: ${b.name}`);
      }
    }
    const bodyType = opts.bodyType && data.body[opts.bodyType] ? opts.bodyType : build.body;
    if (opts.body !== false && bodyType && data.body[bodyType]) {
      const b = bestBase(data.body[bodyType], level);
      if (b) { gear.body = b; for (const a of ATTRS) push(a, b[a], `body armour: ${b.name}`); }
    }
    return { level, phase, req: res, capacity: cap, gemLevels, gemReqs, gear };
  }


  // Gear by slot: stat priorities ("A > B > C") and named uniques. A phase can carry its own
  // list (imports); curated builds have build.gearSlots with an optional "late" list for endgame.
  const SLOT_RE = /^(weapons?|main[- ]hand|off[- ]hand|two[- ]hand(?:ed)?(?: weapon)?|helmet|helm|body(?: armou?r)?|chest|gloves|boots|belt|amulet|rings?|quiver|shield|focus|jewels?|flasks?|charms?)\b/i;
  function parsePriorities(lines) {
    const out = [];
    let pending = null;
    for (const raw of lines || []) {
      const line = String(raw).trim();
      if (!line) continue;
      const m = SLOT_RE.exec(line);
      const rest = m ? line.slice(m[0].length).replace(/^\s*[:\-–—]\s*/, '') : line;
      if (m && !rest) { pending = m[0]; continue; }           // a heading such as "Gloves"
      const slot = m && /^[:\-–—\s]/.test(line.slice(m[0].length)) ? m[0] : pending;
      pending = null;
      if (!slot || !/>/.test(rest)) continue;                  // only clear priority lists
      const prio = rest.split(/\s*>\s*/).map(x => x.replace(/[.;]+$/, '').trim()).filter(Boolean);
      if (prio.length < 2 || prio.some(x => x.length > 60)) continue;
      const name = slot[0].toUpperCase() + slot.slice(1).toLowerCase();
      if (!out.some(x => x.slot === name)) out.push({ slot: name, prio });
    }
    return out;
  }
  function isLatePhase(phase) { return !!phase && /end ?game|maps?|late/i.test(phase.label || ''); }
  const ROMAN = ['', 'I', 'II', 'III', 'IV'];
  // Weapon sets 2+ used by the phase's skills, with the weapon each gem needs (from the game data),
  // plus the build's own description of each set (main hand / off hand, unique, from which level).
  const OFFHAND = /buckler|shield|focus|quiver/i;
  function handsOf(gems) {
    // Weapon types every gem of the set accepts; pick the first type shared by all, else the first listed.
    const lists = gems.map(g => (g.weapon || '').split(',').map(x => x.trim()).filter(Boolean)).filter(l => l.length);
    const main = new Set(), off = new Set();
    for (const l of lists) {
      const offs = l.filter(x => OFFHAND.test(x)), mains = l.filter(x => !OFFHAND.test(x));
      if (offs.length && !mains.length) offs.forEach(x => off.add(x));
      else if (mains.length) {
        const shared = mains.find(x => lists.every(o => o.includes(x) || o.every(y => OFFHAND.test(y)))) || mains[0];
        main.add(shared);
      }
    }
    let m = [...main][0] || null, o = [...off][0] || null;
    if (m && /^dual /i.test(m)) { const one = m.replace(/^dual /i, 'One Hand ').replace(/s$/, ''); m = one; o = o || one; }
    if (m && /^two hand/i.test(m)) o = o || null;
    return { main: m, off: o };
  }
  function weaponSetsOf(phase, data, build) {
    const sets = {};
    for (const s of (phase && phase.skills) || []) {
      if (!s.set || s.set < 2) continue;
      const g = data ? findGem(data, s.gem) : null;
      (sets[s.set] = sets[s.set] || []).push({ gem: s.gem, weapon: g && g.weapon ? g.weapon : null });
    }
    const from = phase ? phase.from || 1 : 1, to = phase ? phase.to || 100 : 100;
    for (const w of (build && build.weaponSets) || []) if ((w.from || 1) <= to && !sets[w.set]) sets[w.set] = [];
    return Object.keys(sets).map(Number).sort().map(n => {
      const cur = ((build && build.weaponSets) || []).find(w => w.set === n && (w.from || 1) <= to && (!w.to || w.to >= from));
      const auto = handsOf(sets[n]);
      return { set: n, slot: 'Weapon set ' + ROMAN[n], gems: sets[n], main: cur && cur.main || auto.main, off: cur && cur.off !== undefined ? cur.off : auto.off,
        unique: cur && cur.unique || null, uniqueFrom: cur && cur.unique ? cur.from || null : null, note: cur && cur.note || null };
    });
  }
  function gearFor(build, phase, data) {
    const late = isLatePhase(phase);
    const from = phase ? phase.from || 1 : 1;
    let rows;
    if (phase && Array.isArray(phase.gearSlots) && phase.gearSlots.length) rows = phase.gearSlots.map(g => ({ ...g, current: g.prio }));
    else rows = (build.gearSlots || []).map(g => ({ ...g, current: late && g.late ? g.late : g.prio, later: !late && g.late ? g.late : null }));
    for (const r of rows) {
      const ready = r.unique && (!r.uniqueFrom || from >= r.uniqueFrom - 1);
      r.uniqueNow = ready ? r.unique : null;
      r.uniqueSoon = r.unique && !ready ? r.unique : null;
    }
    // Weapon sets II / III: from the phase's skills, the build's weapon set notes and set uniques.
    const sets = weaponSetsOf(phase, data, build);
    const curated = rows.filter(x => /^weapon set /i.test(x.slot));
    const names = [...new Set([...sets.map(x => x.slot), ...curated.filter(x => x.uniqueNow || x.uniqueSoon).map(x => x.slot)])].sort();
    const setRows = names.map(name => {
      const c = curated.find(x => x.slot === name) || {}, w = sets.find(x => x.slot === name) || {};
      const r = { slot: name, main: w.main || null, off: w.off || null, gems: w.gems || [], current: c.prio || [],
        unique: c.unique || w.unique || null, uniqueFrom: c.uniqueFrom || w.uniqueFrom || null, note: c.note || w.note || null };
      const ready = r.unique && (!r.uniqueFrom || from >= r.uniqueFrom - 1);
      r.uniqueNow = ready ? r.unique : null; r.uniqueSoon = r.unique && !ready ? r.unique : null;
      return r;
    });
    const out = [];
    for (const r of rows) {
      if (/^weapon set /i.test(r.slot)) continue;
      out.push(r);
      if (/^weapons?$/i.test(r.slot)) out.push(...setRows);
    }
    if (!out.some(r => /^weapons?$/i.test(r.slot))) out.unshift(...setRows);
    return out;
  }
  // Unique items the build names, with the level from which they are wanted.
  function namedUniques(build) {
    const out = [];
    for (const g of build.gearSlots || []) if (g.unique) out.push({ name: g.unique, slot: g.slot, from: g.uniqueFrom || 1 });
    for (const w of build.weaponSets || []) if (w.unique) out.push({ name: w.unique, slot: 'Weapon set ' + ROMAN[w.set], from: w.from || 1 });
    for (const p of build.phases || []) for (const g of p.gearSlots || []) if (g.unique && !out.some(x => x.name === g.unique)) out.push({ name: g.unique, slot: g.slot, from: p.from || 1 });
    return out;
  }
  // Every weapon type the build's skills use, in any weapon set.
  function buildWeapons(build, data) {
    const out = new Set(build.weapon ? [build.weapon] : []);
    for (const p of build.phases || []) for (const s of p.skills || []) {
      const g = findGem(data, s.gem);
      if (g && g.weapon) for (const w of g.weapon.split(',')) out.add(w.trim());
    }
    return [...out];
  }

  // Which attribute to take on the next attribute node.
  function recommend(build, data, level, have, opts) {
    opts = opts || {};
    const look = opts.lookahead == null ? 5 : opts.lookahead;
    const now = requirementsAt(build, data, level, opts);
    const soon = requirementsAt(build, data, Math.min(100, level + look), opts);
    const base = (data.classes[build.class] || {});
    const pref = opts.preference || ATTRS.slice().sort((x, y) => (base[y] || 0) - (base[x] || 0));
    const rows = ATTRS.map(a => ({
      attr: a, have: have[a] || 0,
      now: now.req[a].value, nowSource: now.req[a].source,
      soon: soon.req[a].value, soonSource: soon.req[a].source,
      deficitNow: Math.max(0, now.req[a].value - (have[a] || 0)),
      deficitSoon: Math.max(0, soon.req[a].value - (have[a] || 0)),
    }));
    const by = (key) => rows.slice().sort((x, y) => (y[key] - x[key]) || (pref.indexOf(x.attr) - pref.indexOf(y.attr)))[0];
    let pick, reason;
    const n = by('deficitNow');
    if (n.deficitNow > 0) {
      pick = n.attr; reason = `you are ${n.deficitNow} ${n.attr.toUpperCase()} short now (${n.nowSource})`;
    } else {
      const s = by('deficitSoon');
      if (s.deficitSoon > 0) { pick = s.attr; reason = `by level ${soon.level} you need ${s.soon} ${s.attr.toUpperCase()} (${s.soonSource})`; }
      else {
        // Everything covered within the look-ahead: look further (up to 20 levels) for the first need.
        let far = null;
        for (let l = Math.min(100, level + look + 1); l <= Math.min(100, level + 20) && !far; l++) {
          const r = requirementsAt(build, data, l, opts);
          const short = ATTRS.map(a => ({ a, d: r.req[a].value - (have[a] || 0), src: r.req[a].source, v: r.req[a].value })).filter(x => x.d > 0)
            .sort((x, y) => (y.d - x.d) || (pref.indexOf(x.a) - pref.indexOf(y.a)))[0];
          if (short) far = { ...short, level: l };
        }
        if (far) { pick = far.a; reason = `covered for now; at level ${far.level} you will need ${far.v} ${far.a.toUpperCase()} (${far.src})`; }
        else {
          // Nothing needed for 20 levels: the attribute with the least margin over the look-ahead need.
          const tight = rows.slice().sort((x, y) => ((x.have - x.soon) - (y.have - y.soon)) || (pref.indexOf(x.attr) - pref.indexOf(y.attr)))[0];
          pick = tight.attr; reason = `requirements covered; ${tight.attr.toUpperCase()} has the least margin (${tight.have - tight.soon})`;
        }
      }
    }
    const nodesNeeded = rows.reduce((t, r) => t + Math.ceil(r.deficitSoon / 5), 0);
    return { pick, reason, rows, now, soon, nodesNeeded };
  }

  // Client.txt parsing. Matches "] : Name (Class) is now level 12" and localized variants ending in the level.
  const LEVEL_RE = /\] : ([^\s()]+) \(([^)]+)\) [^\d]*?(\d{1,3})\s*\.?\s*$/;
  const AREA_RE = /Generating level (\d+) area "([^"]+)"/;
  const TIME_RE = /^(\d{4})\/(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d)/;
  const DEATH_RE = /\] : (\S+) has been slain\.?\s*$/;
  const PLAYER_RE = /\] : (\S+) has (?:joined|left) the area\.?\s*$/;
  function lineTime(line) {
    const t = TIME_RE.exec(line);
    return t ? new Date(+t[1], +t[2] - 1, +t[3], +t[4], +t[5], +t[6]).getTime() : null;
  }
  function parseLine(line) {
    let m = LEVEL_RE.exec(line);
    if (m) {
      const level = parseInt(m[3], 10);
      if (level >= 1 && level <= 100) return { type: 'level', name: m[1], cls: m[2], level, time: lineTime(line) };
    }
    m = AREA_RE.exec(line);
    if (m) return { type: 'area', areaLevel: parseInt(m[1], 10), areaId: m[2], time: lineTime(line) };
    m = DEATH_RE.exec(line);
    if (m) return { type: 'death', name: m[1], time: lineTime(line) };
    m = PLAYER_RE.exec(line);
    if (m) return { type: 'player', name: m[1], time: lineTime(line) };
    return null;
  }

  // Zone level compared with yours. Outside the safe range the game gives less experience.
  function zoneCheck(areaLevel, areaId, level) {
    if (!areaLevel || !level || /town|hideout/i.test(areaId || '')) return null;
    const safe = 3 + Math.floor(level / 16);
    const diff = areaLevel - level;
    if (diff > safe) return { kind: 'high', diff, text: `Zone level ${areaLevel}: ${diff} above you. Monsters hit harder and you get less experience.` };
    if (-diff > safe) return { kind: 'low', diff, text: `Zone level ${areaLevel}: ${-diff} below you. You get less experience: move on.` };
    return null;
  }

  // Session stats from live log events (since the overlay started or the last reset).
  function newSession(now, level) { return { start: now, startLevel: level || null, level: level || null, deaths: 0, acts: {}, zones: 0 }; }
  function sessionUpdate(sess, ev, name) {
    if (!sess) return sess;
    const t = ev.time || Date.now();
    if (ev.type === 'level' && (!name || ev.name === name)) { if (sess.startLevel == null) sess.startLevel = ev.level - 1; sess.level = ev.level; }
    else if (ev.type === 'death' && (!name || ev.name === name)) sess.deaths++;
    else if (ev.type === 'area') {
      sess.zones++;
      const a = /^G(\d+)_/i.exec(ev.areaId || '');
      if (a && !sess.acts[a[1]]) sess.acts[a[1]] = t;
    }
    sess.last = t;
    return sess;
  }
  function sessionSummary(sess, now) {
    if (!sess) return null;
    const hours = Math.max((now - sess.start) / 3600000, 1 / 60);
    const gained = sess.level != null && sess.startLevel != null ? sess.level - sess.startLevel : 0;
    const acts = Object.keys(sess.acts).map(Number).sort((a, b) => a - b).map((a, i, arr) => {
      const end = arr[i + 1] != null ? sess.acts[arr[i + 1]] : null;
      return { act: a, minutes: Math.round(((end || now) - sess.acts[a]) / 60000), current: end == null };
    });
    return { minutes: Math.round((now - sess.start) / 60000), gained, perHour: Math.round(gained / hours * 10) / 10, deaths: sess.deaths, zones: sess.zones, acts };
  }

  // What changes between two levels (level-up notification).
  function levelUpDiff(build, data, from, to, opts) {
    opts = opts || {};
    const items = [];
    const pts = to - from;
    if (pts > 0) items.push(`+${pts} passive point${pts === 1 ? '' : 's'}`);
    const pf = phaseFor(build, from), pt = phaseFor(build, to);
    if (pf.id !== pt.id) items.push(`New build phase: ${pt.label}. The gem changes to make are in the Gems tab.`);
    const a = requirementsAt(build, data, from, opts), b = requirementsAt(build, data, to, opts);
    const ups = Object.keys(b.gemLevels).filter(g => a.gemLevels[g] && b.gemLevels[g] > a.gemLevels[g]);
    if (ups.length) items.push(`Gems can go to level ${b.gemLevels[ups[0]]}: ${ups.join(', ')}`);
    for (const k of ['weapon', 'body']) {
      if (b.gear[k] && (!a.gear[k] || a.gear[k].name !== b.gear[k].name)) {
        const g = b.gear[k];
        items.push(`New ${k === 'weapon' ? 'weapon' : 'body armour'} base available: ${g.name} (${ATTRS.filter(x => g[x]).map(x => x.toUpperCase() + ' ' + g[x]).join(', ') || 'no requirements'})`);
      }
    }
    return items;
  }

  // Next phase: the first phase that starts after the current level.
  function nextPhase(build, level) {
    const cur = phaseFor(build, level);
    const i = build.phases.indexOf(cur);
    const nxt = build.phases[i + 1];
    return nxt ? { phase: nxt, inLevels: nxt.from - level } : null;
  }

  // Gem changes from one phase to the next, as a list of steps to tick off.
  function phaseChanges(from, to) {
    const key = (s) => norm(s.gem);
    const before = new Map((from.skills || []).map(s => [key(s), s]));
    const after = new Map((to.skills || []).map(s => [key(s), s]));
    const steps = [];
    for (const [k, s] of after) if (!before.has(k)) steps.push({ id: 'add:' + k, kind: 'add', text: `Add ${s.gem}` + (s.supports.length ? ` with ${s.supports.join(', ')}` : '') });
    for (const [k, s] of before) if (!after.has(k)) steps.push({ id: 'remove:' + k, kind: 'remove', text: `Remove ${s.gem}` });
    for (const [k, s] of after) {
      const b = before.get(k);
      if (!b) continue;
      const had = new Set(b.supports.map(norm)), has = new Set(s.supports.map(norm));
      let add = s.supports.filter(x => !had.has(norm(x))), rem = b.supports.filter(x => !has.has(norm(x)));
      // Same support, higher tier (Rage I -> Rage II): one "upgrade" step.
      const stem = (x) => norm(x.replace(/\s+[IVX]+$/, ''));
      for (const r of rem.slice()) {
        const up = add.find(a => stem(a) === stem(r));
        if (!up) continue;
        steps.push({ id: 'up:' + k + ':' + norm(up), kind: 'add', text: `${s.gem}: upgrade ${r} to ${up}` });
        add = add.filter(a => a !== up); rem = rem.filter(x => x !== r);
      }
      if (rem.length) steps.push({ id: 'sup-:' + k + ':' + rem.map(norm).join(','), kind: 'remove', text: `${s.gem}: remove ${rem.join(', ')}` });
      if (add.length) steps.push({ id: 'sup+:' + k + ':' + add.map(norm).join(','), kind: 'add', text: `${s.gem}: add ${add.join(', ')}` });
    }
    const ch = (p) => (p.charms || []);
    for (const c of ch(to)) if (!ch(from).includes(c)) steps.push({ id: 'charm+:' + norm(c), kind: 'add', text: `Charm: equip ${c}` });
    for (const c of ch(from)) if (!ch(to).includes(c)) steps.push({ id: 'charm-:' + norm(c), kind: 'remove', text: `Charm: ${c} no longer listed` });
    if ((to.spirit || 0) !== (from.spirit || 0) && to.spirit) steps.push({ id: 'spirit:' + to.spirit, kind: 'info', text: `Spirit needed: ${to.spirit} (was ${from.spirit || 0})` });
    return steps;
  }

  // Per-build profile: each build remembers its own character, attributes and manual settings.
  const PROFILE_KEYS = ['character', 'attrs', 'attrsConfirmed', 'manualLevel', 'weaponReduction', 'worn', 'phaseChecks', 'bodyChoice'];
  function switchProfile(config, toId, baseAttrs) {
    if (!toId || toId === config.activeBuild) return config;
    const profiles = { ...(config.profiles || {}) };
    if (config.activeBuild) profiles[config.activeBuild] = Object.fromEntries(PROFILE_KEYS.map(k => [k, config[k]]));
    const p = profiles[toId] || { character: '', attrs: { ...(baseAttrs || { str: 11, dex: 11, int: 7 }) }, attrsConfirmed: false, manualLevel: null, weaponReduction: 0, worn: {}, phaseChecks: {}, bodyChoice: null };
    return { ...config, ...p, profiles, activeBuild: toId };
  }
  // Build whose profile follows this character (other than the active one), if any.
  function buildForCharacter(config, name) {
    if (!name || config.character === name) return null;
    const hit = Object.entries(config.profiles || {}).find(([id, p]) => id !== config.activeBuild && p.character === name);
    return hit ? hit[0] : null;
  }

  const api = { switchProfile, buildForCharacter, ATTRS, ATTR_LABEL, gemStatRequirement, findGem, gemColor, levelReqOf, gemLevelFor, phaseFor, supportCapacity, requirementsAt, recommend, parseLine, levelUpDiff, bestBase, nextPhase, phaseChanges, zoneCheck, newSession, sessionUpdate, sessionSummary, parsePriorities, gearFor, isLatePhase, weaponSetsOf, namedUniques, buildWeapons };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Logic = api;
})(typeof window !== 'undefined' ? window : globalThis);
