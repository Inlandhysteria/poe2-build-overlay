// Path of Building (PoE 2) import: code or link -> overlay build.
// A PoB code is the build's XML, deflated and base64url encoded. Shared by desktop and web.
(function (root) {
  // Links of the sites PoB itself can import from, and where their raw code lives.
  const SITES = [
    { re: /^https?:\/\/pobb\.in\/(?:pob\/)?([\w-]+)/i, raw: (id) => `https://pobb.in/pob/${id}` },
    { re: /^https?:\/\/poe2?\.ninja\/(?:poe2\/)?pob\/(?:raw\/)?([\w-]+)/i, raw: (id) => `https://poe.ninja/poe2/pob/raw/${id}` },
    { re: /^https?:\/\/pob\.codes\/b\/([\w-]+)/i, raw: (id) => `https://api.pob.codes/${id}/raw` },
    { re: /^https?:\/\/maxroll\.gg\/poe2\/pob\/([\w-]+)/i, raw: (id) => `https://maxroll.gg/poe2/api/pob/${id}` },
  ];
  function rawUrl(link) {
    const s = String(link || '').trim();
    for (const site of SITES) { const m = site.re.exec(s); if (m) return site.raw(m[1]); }
    return null;
  }

  async function decodeCode(code) {
    const clean = String(code || '').trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/=]{20,}$/.test(clean)) throw new Error('This is not a Path of Building code.');
    const bin = atob(clean + '==='.slice((clean.length + 3) % 4));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    const xml = await new Response(stream).text();
    if (!/<PathOfBuilding2?\b/.test(xml)) throw new Error('This code is not a Path of Building build.');
    if (!/<PathOfBuilding2\b/.test(xml)) throw new Error('This is a Path of Exile 1 build: use Path of Building for PoE 2.');
    return xml;
  }

  // ---- Small XML reader: enough for PoB's flat, well-formed files ----
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const unent = (s) => String(s).replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e] || m));
  function attrs(s) { const o = {}; for (const m of String(s).matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) o[m[1]] = unent(m[2]); return o; }
  function tags(xml, name) {
    const out = [];
    const re = new RegExp(`<${name}\\b([^>]*?)(\\/>|>([\\s\\S]*?)<\\/${name}>)`, 'g');
    for (const m of xml.matchAll(re)) out.push({ a: attrs(m[1]), body: m[3] || '' });
    return out;
  }
  const one = (xml, name) => tags(xml, name)[0] || null;

  const stripColors = (s) => String(s).replace(/\^x[0-9a-f]{6}|\^\d/gi, '');

  function readXml(xml) {
    const build = one(xml, 'Build') || { a: {}, body: '' };
    const stats = {};
    for (const t of tags(build.body, 'PlayerStat')) stats[t.a.stat] = parseFloat(t.a.value);
    const skillsXml = (one(xml, 'Skills') || { body: '' }).body;
    let skillSets = tags(skillsXml, 'SkillSet').map(s => ({ title: s.a.title || '', groups: tags(s.body, 'Skill') }));
    if (!skillSets.length) skillSets = [{ title: '', groups: tags(skillsXml, 'Skill') }];
    skillSets = skillSets.map(s => ({ title: s.title, groups: s.groups.map(g => ({ a: g.a, gems: tags(g.body, 'Gem').map(x => x.a) })) }));
    const treeXml = (one(xml, 'Tree') || { body: '', a: {} });
    const specs = tags(treeXml.body, 'Spec').map(s => {
      const ov = one(s.body, 'AttributeOverride');
      const ws = {};
      for (const n of [1, 2]) { const w = one(s.body, 'WeaponSet' + n); if (w) ws[n] = (w.a.nodes || '').split(',').filter(Boolean).map(Number); }
      return { title: s.a.title || '', nodes: (s.a.nodes || '').split(',').filter(Boolean).map(Number), ascend: s.a.ascendClassId, weaponSets: ws,
        attr: ov ? { str: (ov.a.strNodes || '').split(',').filter(Boolean).length, dex: (ov.a.dexNodes || '').split(',').filter(Boolean).length, int: (ov.a.intNodes || '').split(',').filter(Boolean).length } : null };
    });
    const itemsXml = (one(xml, 'Items') || { body: '', a: {} });
    const items = {};
    for (const t of tags(itemsXml.body, 'Item')) items[t.a.id] = unent(t.body.replace(/<ModRange[^>]*\/>/g, '')).trim();
    const itemSets = tags(itemsXml.body, 'ItemSet').map(s => ({ title: s.a.title || '', slots: tags(s.body, 'Slot').map(x => x.a).filter(x => x.itemId && x.itemId !== '0') }));
    if (!itemSets.length) itemSets.push({ title: '', slots: tags(itemsXml.body, 'Slot').map(x => x.a).filter(x => x.itemId && x.itemId !== '0') });
    const notes = stripColors(unent((one(xml, 'Notes') || { body: '' }).body)).trim();
    return { build: build.a, stats, skillSets, specs, activeSpec: +(treeXml.a.activeSpec || 1), items, itemSets, activeItemSet: itemsXml.a.activeItemSet, notes };
  }

  // PoB item text -> one line for the Gear tab.
  const META = /^(Rarity|Unique ID|Item Level|LevelReq|Implicits|Quality|Sockets|Rune|Corrupted|Selected Variant|Variant|League|Radius|Limited to|Has Alt Variant|Catalyst|Armour|Evasion|Energy Shield|Ward|Spirit|Prefix|Suffix|Crafted|Requires|Item Class)\b/i;
  function itemSummary(text) {
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let i = 0;
    const rarity = (/^Rarity:\s*(\w+)/i.exec(lines[0] || '') || [])[1] || '';
    if (rarity) i = 1;
    const name = lines[i] || '';
    const base = /rare|unique/i.test(rarity) ? (lines[i + 1] || '') : name;
    const mods = lines.slice(/rare|unique/i.test(rarity) ? i + 2 : i + 1)
      .filter(l => !META.test(l) && !/^[A-Za-z ]+:\s/.test(l))
      .map(l => l.replace(/\{[^}]*\}/g, '').trim()).filter(Boolean);
    return { rarity, name, base, mods };
  }

  const SLOT_ORDER = ['Weapon 1', 'Weapon 2', 'Weapon 1 Swap', 'Weapon 2 Swap', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Ring 1', 'Ring 2', 'Belt'];

  function levelFromTitle(t) {
    const s = String(t || '');
    let m = /(\d{1,3})\s*[-–]\s*(\d{1,3})/.exec(s);
    if (m && !/act/i.test(s)) return { from: +m[1], to: +m[2] };
    m = /(?:lv|lvl|level)\.?\s*(\d{1,3})/i.exec(s) || /^(\d{1,3})\b/.exec(s.trim());
    if (m) return { from: +m[1] };
    m = /act\s*(\d)/i.exec(s);
    if (m) return { from: [1, 1, 15, 30, 45, 55, 60][+m[1]] || null, act: +m[1] };
    if (/end ?game|maps?|t\d+/i.test(s)) return { from: 65 };
    return {};
  }

  function toBuild(xml, data, L, opts) {
    opts = opts || {};
    const r = readXml(xml);
    const tree = opts.tree || {};
    const warnings = [];
    const gemType = (n) => { const g = L.findGem(data, n); return g ? g.t : null; };
    const groupSkills = (set) => {
      const out = [];
      set.groups.forEach((g, gi) => {
        if (g.a.enabled === 'false') return;
        const gems = g.gems.filter(x => x.enabled !== 'false').map(x => x.nameSpec || x.skillId || '').filter(Boolean);
        if (!gems.length) return;
        const active = gems.filter(n => gemType(n) !== 's');
        const supports = gems.filter(n => gemType(n) === 's');
        if (!active.length) return; // supports for an item-granted skill: shown with the skill if any
        const s = { gem: active[0], supports };
        if (g.a.set1 === 'true' && g.a.set2 === 'false') s.set = 1;
        else if (g.a.set2 === 'true' && g.a.set1 === 'false') s.set = 2;
        if (+r.build.mainSocketGroup === gi + 1 || supports.length >= 3) s.core = true;
        out.push(s);
        for (const extra of active.slice(1)) out.push({ gem: extra, supports: [] });
      });
      if (out.length && !out.some(s => s.core)) out[0].core = true;
      return out;
    };
    const specs = r.specs.length ? r.specs : [{ title: '', nodes: [] }];
    const sets = r.skillSets;
    // Phases: one per passive tree (PoB "tree specs"), paired with the skill set of the same position or name.
    let phases = specs.map((sp, i) => {
      const set = sets.find(s => s.title && s.title === sp.title) || (sets.length === specs.length ? sets[i] : sets[Math.min(i, sets.length - 1)]);
      const lv = levelFromTitle(sp.title);
      return { sp, set, from: lv.from, to: lv.to, label: sp.title || (specs.length === 1 ? 'All levels' : `Tree ${i + 1}`) };
    });
    if (phases.length > 1 && phases.every(p => p.from == null)) {
      warnings.push('The PoB trees have no levels in their names: phases are spread over levels 1-100 (edit if needed).');
      phases.forEach((p, i) => { p.from = Math.round(1 + i * 99 / phases.length); });
    }
    phases.forEach((p, i) => { if (p.from == null) p.from = i ? phases[i - 1].from + 1 : 1; });
    phases.sort((a, b) => a.from - b.from);
    phases[0].from = 1;
    const out = phases.map((p, i) => {
      const nodes = p.sp.nodes || [];
      const prev = i ? new Set(phases[i - 1].sp.nodes || []) : new Set();
      const known = nodes.map(id => [id, tree[id]]).filter(x => x[1]);
      const pick = (t, asc) => known.filter(([, n]) => n[1] === t && (asc ? n[3] : !n[3]));
      const fmt = ([id, n]) => ({ name: n[0], stats: n[2] || [], isNew: i > 0 && !prev.has(id) });
      const asc = known.filter(([, n]) => n[3] && n[1] === 'n');
      const ascAll = known.filter(([, n]) => n[3]).length;
      return {
        id: (p.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'phase') + '-' + i,
        label: p.label, from: p.from, to: p.to,
        notes: [], gearNotes: [],
        skills: groupSkills(p.set || { groups: [] }),
        tree: {
          points: nodes.length - ascAll, ascendancyPoints: ascAll,
          keystones: pick('k').map(fmt), notables: pick('n').map(fmt), ascendancy: asc.map(fmt),
          jewels: pick('j').length, attributes: p.sp.attr || null, attributeNodes: pick('a').length,
        },
      };
    });
    out.forEach((p, i) => { p.to = i + 1 < out.length ? Math.max(p.from, out[i + 1].from - 1) : 100; });
    for (const p of out) {
      const unknown = [];
      for (const s of p.skills) for (const n of [s.gem, ...s.supports]) if (!L.findGem(data, n)) unknown.push(n);
      if (unknown.length) warnings.push(`${p.label}: unknown gems ${[...new Set(unknown)].join(', ')}`);
      if (!p.skills.length) warnings.push(`${p.label}: no skill gems`);
    }

    // Gear from the active item set.
    const set = r.itemSets.find(s => s === r.itemSets[(+r.activeItemSet || 1) - 1]) || r.itemSets[0] || { slots: [] };
    const gear = [];
    const charms = [];
    const uniques = [];
    let weapon = null, body = null;
    const slots = set.slots.slice().sort((a, b) => (SLOT_ORDER.indexOf(a.name) + 99) % 99 - (SLOT_ORDER.indexOf(b.name) + 99) % 99);
    for (const sl of slots) {
      const text = r.items[sl.itemId];
      if (!text || /Abyssal|Jewel/i.test(sl.name)) continue;
      const it = itemSummary(text);
      if (/^Charm/i.test(sl.name)) { charms.push(it.base && it.base !== it.name ? `${it.name} (${it.base})` : it.name); continue; }
      if (/^Flask/i.test(sl.name)) continue;
      if (/unique/i.test(it.rarity) && data.uniques && data.uniques[it.name]) uniques.push({ name: it.name, base: data.uniques[it.name][0], slot: data.uniques[it.name][1], from: 'pob' });
      gear.push([sl.name, `${it.name}${it.base && it.base !== it.name ? ' (' + it.base + ')' : ''}${it.mods.length ? ': ' + it.mods.slice(0, 8).join('; ') : ''}`]);
      if (sl.name === 'Weapon 1') for (const [type, bases] of Object.entries(data.weapons)) if (bases.some(b => b[0] === it.base)) weapon = type;
      if (sl.name === 'Body Armour') for (const [type, bases] of Object.entries(data.body)) if (bases.some(b => b[0] === it.base)) body = type;
    }
    if (charms.length) for (const p of out) p.charms = charms.slice();
    if (uniques.length) out[out.length - 1].uniques = uniques;
    const cls = Object.keys(data.classes).find(c => c === r.build.className) || null;
    const asc = r.build.ascendClassName && r.build.ascendClassName !== 'None' ? r.build.ascendClassName : null;
    if (!cls) warnings.push(`Class "${r.build.className || '?'}" not recognised: using Duelist attributes.`);
    if (!weapon) {
      const g = out.length && L.findGem(data, ((out[out.length - 1].skills.find(s => s.core) || {}).gem));
      const w = g && g.weapon ? g.weapon.split(',').map(s => s.trim()) : [];
      weapon = w.find(x => data.weapons[x]) || null;
    }
    if (!body) { const b = data.classes[cls || 'Duelist']; body = ['str', 'dex', 'int'].filter(a => b[a] >= 11).join('') || 'str'; if (!data.body[body]) body = 'str'; }

    const guide = [];
    if (r.notes) guide.push({ title: 'Notes from the Path of Building author', items: r.notes.split(/\r?\n+/).map(l => l.trim()).filter(Boolean).slice(0, 60) });
    const st = r.stats;
    const statLine = [['Life', 'Life'], ['EnergyShield', 'Energy shield'], ['Mana', 'Mana'], ['Spirit', 'Spirit'], ['Str', 'STR'], ['Dex', 'DEX'], ['Int', 'INT'], ['TotalDPS', 'DPS (PoB)'], ['FireResist', 'Fire res'], ['ColdResist', 'Cold res'], ['LightningResist', 'Lightning res'], ['ChaosResist', 'Chaos res']]
      .filter(([k]) => Number.isFinite(st[k])).map(([k, l]) => `${l} ${Math.round(st[k]).toLocaleString('en-US')}`);
    if (statLine.length) guide.push({ title: `Path of Building numbers (level ${r.build.level || '?'})`, items: [statLine.join(' · '), 'These come from the last tree and gear in the PoB file.'] });
    if (opts.analyse) guide.push(...opts.analyse(out, data, L, weapon, { variants: [] }));

    const name = opts.name || `${asc || cls || 'PoB'} build (Path of Building)`;
    const id = 'pob-' + (opts.id || Date.now().toString(36));
    return {
      build: { schema: 2, id, name, source: opts.link || '', imported: new Date().toISOString().slice(0, 10), from: 'pob', class: cls || 'Duelist', ascendancy: asc, weapon, body, phases: out, gear, guide, links: opts.link ? [['Path of Building link', opts.link]] : [] },
      warnings,
    };
  }

  const api = { rawUrl, decodeCode, readXml, toBuild, itemSummary, levelFromTitle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PoB = api;
})(typeof window !== 'undefined' ? window : globalThis);
