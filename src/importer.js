// Mobalytics importer. `scrapePage` runs inside the build page (serialized with toString),
// `toBuild` turns the raw result into the overlay build format.

/* eslint-disable no-undef */
async function scrapePage() {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const txt = (el) => (el && (el.innerText || el.textContent) || '').replace(/\u00a0/g, ' ').trim();
  const lines = (el) => txt(el).split('\n').map(s => s.trim()).filter(Boolean);
  const h2s = () => Array.from(document.querySelectorAll('h2'));
  const findH2 = (re) => h2s().find(h => re.test(txt(h)));
  const log = [];

  // Section = the largest ancestor of the heading that contains no other h2.
  function sectionOf(h) {
    let el = h;
    while (el.parentElement && el.parentElement !== document.body && el.parentElement.querySelectorAll('h2').length === 1) el = el.parentElement;
    return el;
  }
  function section(re) { const h = findH2(re); return h ? sectionOf(h) : null; }
  function outermost(els) { return els.filter(e => !els.some(o => o !== e && o.contains(e))); }
  function paragraphs(sec, exclude) {
    if (!sec) return [];
    const out = [];
    for (const el of sec.querySelectorAll('p, h4, li')) {
      if (exclude && exclude.some(x => x.contains(el))) continue;
      if (el.closest('[role=tab], [role=tablist], h2')) continue;
      if (el.querySelector('p, h4, li')) continue;
      const t = txt(el);
      if (t.length < 3 || /^[▬\-–—\s]+$/.test(t)) continue;
      if (!out.includes(t)) out.push(t);
    }
    return out;
  }

  // Wait for the build page to render, scrolling to trigger lazy sections.
  for (let i = 0; i < 80 && !findH2(/^\s*skill gems\s*$/i); i++) {
    window.scrollBy(0, 800);
    await sleep(500);
  }
  if (!findH2(/^\s*skill gems\s*$/i)) throw new Error('Skill Gems section not found on the page');
  for (let y = 0; y < document.body.scrollHeight; y += 900) { window.scrollTo(0, y); await sleep(120); }
  window.scrollTo(0, 0);

  const title = txt(document.querySelector('h1')).replace(/^PoE ?2\s*/i, '');
  const classLinks = Array.from(document.querySelectorAll('a[href*="-builds"]')).map(a => (a.getAttribute('href').match(/\/poe-2\/([a-z-]+)-builds/) || [])[1]).filter(Boolean);

  const skillSec = () => section(/^\s*skill gems\s*$/i);
  const tabsIn = (sec) => Array.from(sec.querySelectorAll('[role=tab]'));
  const tabLabels = tabsIn(skillSec()).map(t => txt(t));
  log.push('tabs: ' + tabLabels.join(' | '));

  function readCards(sec) {
    const expand = Array.from(sec.querySelectorAll('button, [role=button]')).find(b => /expand skills/i.test(txt(b)));
    if (expand) expand.click();
    const isCard = (el) => {
      const l = lines(el);
      return l.length >= 2 && /^\d{1,2}$/.test(l[0]) && !/^(set|spirit|level|lv)\b/i.test(l[1]) && !/^\d+$/.test(l[1]);
    };
    let cands = outermost(Array.from(sec.querySelectorAll('[role=button], button')).filter(isCard));
    if (!cands.length) {
      // Cards that are plain elements: keep elements starting with a number that contain no card
      // with a different number (that would be the list around several cards).
      const all = Array.from(sec.querySelectorAll('div, li, a, article')).filter(isCard);
      const first = (el) => lines(el)[0];
      cands = outermost(all.filter(el => !all.some(o => o !== el && el.contains(o) && first(o) !== first(el))));
    }
    return cands.map(el => {
      const l = lines(el);
      const card = { gem: l[1], supports: [], tags: [] };
      for (const s of l.slice(2)) {
        if (/^(weapon\s*)?set\s*(\d+|i{1,3}|iv)$/i.test(s)) { const v = s.replace(/^(weapon\s*)?set\s*/i, '').toUpperCase(); card.set = /^\d+$/.test(v) ? +v : ({ I: 1, II: 2, III: 3, IV: 4 })[v]; }
        else if (/^spirit\s*\d+$/i.test(s)) card.spirit = parseInt(s.replace(/\D/g, ''), 10);
        else if (/^\+?\d+$/.test(s) || /^(level|lv\.?)\s*\d+$/i.test(s)) card.tags.push(s);
        else card.supports.push(s);
      }
      card.alts = Array.from(el.querySelectorAll('img[alt]')).map(i => i.getAttribute('alt'));
      return { el, card };
    });
  }
  const sig = () => { const s = skillSec(); return s ? readCards(s).map(c => c.card.gem + ':' + c.card.supports.join(',')).join('|') : ''; };

  const variants = [];
  // Pages without variant tabs have a single list of skills.
  const noTabs = !tabLabels.some(l => !/my character/i.test(l));
  const labels = noTabs ? ['All levels'] : tabLabels;
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i];
    if (!noTabs) {
    if (/my character/i.test(label)) continue;
    const before = sig();
    const tab = tabsIn(skillSec())[i];
    if (!tab) continue;
    tab.scrollIntoView({ block: 'center' });
    tab.click();
    // Wait for the selected variant to render and settle.
    let last = '', stable = 0;
    for (let k = 0; k < 40; k++) {
      await sleep(250);
      const s = sig();
      const selected = tabsIn(skillSec())[i];
      const isSel = selected && (selected.getAttribute('aria-selected') === 'true' || /selected|active/.test(selected.className));
      if (s && s === last) stable++; else stable = 0;
      last = s;
      if (stable >= 3 && (s !== before || i === 0 || isSel)) break;
    }
    } else {
      // Let lazy content settle.
      let last = '', stable = 0;
      for (let k = 0; k < 40 && stable < 3; k++) { await sleep(250); const s2 = sig(); if (s2 && s2 === last) stable++; else stable = 0; last = s2; }
    }
    const sec = skillSec();
    const cards = readCards(sec);
    const st = txt(sec);
    const cap = st.match(/Support Gem Capacity\s*Str\s*(\d+)\D+Dex\s*(\d+)\D+Int\s*(\d+)/i);
    const spirit = st.match(/Spirit Budget\s*(\d+)/i);
    const tablists = Array.from(sec.querySelectorAll('[role=tablist]'));
    const skillNotes = paragraphs(sec, cards.map(c => c.el).concat(tablists)).filter(t => !/support gem capacity|spirit budget|gem priority|^collapse|^expand|^show all/i.test(t));
    const varSec = section(/^\s*build variants\s*$/i);
    const varNotes = paragraphs(varSec);
    const eqSec = section(/^\s*equipment\s*$/i);
    const eqNotes = paragraphs(eqSec).filter(t => !/^set \d$|equipment priority|^expand|^jewels$/i.test(t));
    const trade = eqSec ? Array.from(eqSec.querySelectorAll('a[href*="trade2/search"]')).map(a => {
      try { const q = JSON.parse(new URL(a.href).searchParams.get('q')); return { category: q.query?.filters?.type_filters?.filters?.category?.option || null, name: q.query?.name || null, type: q.query?.type || null }; }
      catch { return null; }
    }).filter(Boolean) : [];
    // Item names shown in the equipment section (icons' alt text), to find charms and named uniques.
    const eqItems = eqSec ? [...new Set(Array.from(eqSec.querySelectorAll('img[alt]')).map(i => i.getAttribute('alt').trim()).filter(a => a && a.length < 60))] : [];
    // Weapon sets: the equipment section can have "Set 1 / Set 2 / Set 3" buttons; read the trade links of each.
    const eqSets = [];
    if (eqSec) {
      const setBtns = Array.from(eqSec.querySelectorAll('button,[role=tab],[role=button]')).filter(b => /^\s*set\s*\d\s*$/i.test(b.textContent || ''));
      for (const b of setBtns) {
        const n = +(b.textContent.match(/\d/) || [0])[0];
        try { b.click(); } catch {}
        await sleep(450);
        const tr = Array.from(eqSec.querySelectorAll('a[href*="trade2/search"]')).map(a => {
          try { const q = JSON.parse(new URL(a.href).searchParams.get('q')); return { category: q.query?.filters?.type_filters?.filters?.category?.option || null, name: q.query?.name || null, type: q.query?.type || null }; }
          catch { return null; }
        }).filter(Boolean);
        eqSets.push({ set: n, trade: tr });
      }
      if (setBtns[0]) { try { setBtns[0].click(); } catch {} await sleep(300); }
    }
    variants.push({
      label, cards: cards.map(c => c.card), eqSets,
      capacity: cap ? { str: +cap[1], dex: +cap[2], int: +cap[3] } : null,
      spirit: spirit ? +spirit[1] : null,
      skillNotes, varNotes, eqNotes, trade, eqItems,
    });
    log.push(`${label}: ${cards.length} skills`);
  }

  const howSec = section(/^\s*how it plays\s*$/i);
  const treeSec = section(/^\s*passive tree\s*$/i);
  const overview = section(/^\s*build overview\s*$/i);
  return {
    url: location.href.split(/[?#]/)[0].replace(/\/+$/, ''), title, classLinks, variants,
    howItPlays: paragraphs(howSec),
    passiveNotes: paragraphs(treeSec).filter(t => !/^(main|set \d):?$/i.test(t) && !/^\d+$/.test(t)),
    overview: paragraphs(overview),
    log,
  };
}

const TRADE_WEAPON = {
  'weapon.onesword': 'One Hand Sword', 'weapon.twosword': 'Two Hand Sword', 'weapon.oneaxe': 'One Hand Axe', 'weapon.twoaxe': 'Two Hand Axe',
  'weapon.onemace': 'One Hand Mace', 'weapon.twomace': 'Two Hand Mace', 'weapon.dagger': 'Dagger', 'weapon.claw': 'Claw', 'weapon.spear': 'Spear',
  'weapon.flail': 'Flail', 'weapon.bow': 'Bow', 'weapon.crossbow': 'Crossbow', 'weapon.wand': 'Wand', 'weapon.sceptre': 'Sceptre',
  'weapon.staff': 'Staff', 'weapon.warstaff': 'Quarterstaff', 'weapon.talisman': 'Talisman',
};

function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

// Level range from a tab label / description: "Lvl 1-23", "Level 46-65", "70+".
// Acts: "Act 1", "Act 2-3", "Acts 1 to 3", "Act I" use the act's area levels from the game data.
const ACT_ROMAN = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
function actRange(label, acts) {
  if (!acts) return null;
  const n = (x) => /^\d+$/.test(x) ? +x : ACT_ROMAN[String(x).toUpperCase()];
  const m = label.match(/\bacts?\s*(\d|i{1,3}|iv|vi?)\b(?:\s*(?:-|–|to|&|and|\+)\s*(?:act\s*)?(\d|i{1,3}|iv|vi?)\b)?/i);
  if (!m) return null;
  const a = acts[n(m[1])], b = acts[n(m[2] || m[1])];
  if (!a || !b) return null;
  return { from: a[0], to: b[1] };
}
function levelRange(label, notes, acts) {
  const act = actRange(label, acts);
  if (act) return act;
  if (/\bcampaign\b/i.test(label) && acts && !/\d/.test(label)) { const k = Object.keys(acts).map(Number); return { from: 1, to: acts[Math.max(...k)][1] }; }
  const m = label.match(/(\d{1,3})\s*[-–]\s*(\d{1,3})/);
  if (m && !/act/i.test(label)) return { from: +m[1], to: +m[2] };
  const plus = (label + ' ' + (notes || []).join(' ')).match(/(\d{2,3})\s*\+|level\s*(\d{2,3})\s*\+/i);
  if (plus) return { from: +(plus[1] || plus[2]) };
  return {};
}

// Charms of a variant: from trade links (category or base type) and item names in the equipment section.
function charmsOf(v) {
  const out = [];
  for (const t of v.trade || []) {
    if (/charm/i.test(t.category || '') || /charm$/i.test(t.type || '')) out.push(t.name ? `${t.name} (${t.type || 'Charm'})` : (t.type || 'Charm'));
  }
  for (const a of v.eqItems || []) if (/charm/i.test(a) && !out.some(o => o.includes(a))) out.push(a);
  for (const n of v.eqNotes || []) {
    const m = n.match(/([A-Z][\w']+(?: [A-Z][\w']+)*) \(([\w ]+Charm)\)/);
    const name = m && m[1].replace(/^(Use|Get|Take|Equip|Run|With|Try|Buy|Grab|Then|And|Or|A|An|The)\s+/i, '');
    if (m && !out.some(o => o.includes(name))) out.push(`${name} (${m[2]})`);
  }
  return [...new Set(out)].slice(0, 6);
}


// Unique items named by the page's trade links (a trade search by name is a unique), put on their slot.
// Weapons and off-hands found only in weapon set 2 or 3 go on "Weapon set II/III".
const CAT_SLOT = { 'armour.helmet': 'Helmet', 'armour.chest': 'Body', 'armour.gloves': 'Gloves', 'armour.boots': 'Boots', 'armour.belt': 'Belt',
  'accessory.amulet': 'Amulet', 'accessory.ring': 'Rings', 'accessory.belt': 'Belt', 'armour.shield': 'Weapon', 'armour.buckler': 'Weapon', 'armour.focus': 'Weapon', 'weapon.quiver': 'Weapon' };
function withUniques(rows, v) {
  const out = rows.map(r => ({ ...r }));
  const put = (slot, name) => {
    if (!name || /charm/i.test(slot)) return;
    let r = out.find(x => x.slot === slot);
    if (!r) { r = { slot, prio: [] }; out.push(r); }
    if (!r.unique) r.unique = name;
  };
  const sets = (v.eqSets || []).filter(x => x.trade.length);
  const inSet = (t, n) => sets.some(x => x.set === n && x.trade.some(y => y.name === t.name));
  for (const t of v.trade || []) {
    if (!t.name || !t.category || /flask|charm/.test(t.category)) continue;
    const isWeapon = /^weapon\./.test(t.category) || /shield|buckler|focus|quiver/.test(t.category);
    if (isWeapon && sets.length && !inSet(t, 1)) { const n = [2, 3].find(k => inSet(t, k)); put(n ? 'Weapon set ' + ['', 'I', 'II', 'III'][n] : 'Weapon', t.name); }
    else put(isWeapon ? 'Weapon' : (CAT_SLOT[t.category] || null), t.name);
  }
  for (const x of sets) if (x.set > 1) for (const t of x.trade) {
    const isWeapon = t.category && (/^weapon\./.test(t.category) || /shield|buckler|focus|quiver/.test(t.category));
    if (isWeapon && t.name && !inSet(t, 1)) put('Weapon set ' + ['', 'I', 'II', 'III'][x.set], t.name);
  }
  return out.filter(r => r.slot);
}

function toBuild(raw, data, L) {
  // Class / ascendancy: the build title first (site menus link to every class), then an
  // ascendancy link, then a class link.
  let cls = null, asc = null;
  const inTitle = (n) => new RegExp('\\b' + n + '\\b', 'i').test(raw.title || '');
  for (const [name, info] of Object.entries(data.classes)) for (const a of info.ascendancies) if (!asc && inTitle(a)) { asc = a; cls = name; }
  if (!cls) cls = Object.keys(data.classes).find(inTitle) || null;
  const links = raw.classLinks || [];
  for (const [name, info] of Object.entries(data.classes)) for (const a of info.ascendancies) {
    if (!asc && links.includes(slug(a)) && (!cls || cls === name)) { asc = a; cls = cls || name; }
  }
  if (!cls) cls = Object.keys(data.classes).find(n => links.includes(slug(n))) || 'Duelist';

  const ordered = raw.variants.map((v, i) => ({ v, i, r: levelRange(v.label, v.varNotes, data.acts) }));
  const rank = (x) => x.r.from != null ? x.r.from : /early/i.test(x.v.label) ? 1000 : /late/i.test(x.v.label) ? 3000 : /end ?game/i.test(x.v.label) ? 2000 : 500 + x.i;
  ordered.sort((a, b) => rank(a) - rank(b));
  const phases = [];
  const warnings = [];
  ordered.forEach((x, idx) => {
    const prev = phases[idx - 1];
    let from = x.r.from;
    if (from == null) {
      from = prev ? Math.min(99, (prev.to != null ? prev.to : prev.from) + 1) : 1;
      if (/end ?game/i.test(x.v.label) && !/early/i.test(x.v.label) && prev) from = Math.max(from, 80);
      warnings.push(`"${x.v.label}": no level range on the page, starts at ${from} (edit if needed)`);
    }
    const skills = x.v.cards.map((c, i) => {
      // A "Set II" badge read as a support (older page markup) becomes the weapon set.
      const ROM = { I: 1, II: 2, III: 3, IV: 4 };
      const setTag = (c.supports || []).find(x => /^(weapon\s*)?set\s*(\d+|i{1,3}|iv)$/i.test(x));
      const s = { gem: c.gem, supports: (c.supports || []).filter(x => x !== setTag) };
      if (setTag && !c.set) { const v = setTag.replace(/^(weapon\s*)?set\s*/i, '').toUpperCase(); c.set = /^\d+$/.test(v) ? +v : ROM[v]; }
      if (c.set) s.set = c.set;
      if (c.spirit) s.spirit = c.spirit;
      return s;
    });
    // Core skills: the first listed skill and skills with 3+ supports (spirit gems excluded).
    skills.forEach((s, i) => { if (!s.spirit && (i === 0 || s.supports.length >= 3)) s.core = true; });
    const unknown = [];
    for (const s of skills) for (const n of [s.gem, ...s.supports]) if (!L.findGem(data, n)) unknown.push(n);
    if (unknown.length) warnings.push(`${x.v.label}: unknown gems ${[...new Set(unknown)].join(', ')}`);
    phases.push({
      id: slug(x.v.label) || 'phase' + idx, label: x.v.label, from, to: x.r.to,
      capacity: x.v.capacity || undefined, spirit: x.v.spirit || undefined,
      notes: [...x.v.varNotes, ...x.v.skillNotes].slice(0, 30),
      gearNotes: x.v.eqNotes.slice(0, 40),
      gearSlots: withUniques(L.parsePriorities(x.v.eqNotes), x.v),
      charms: charmsOf(x.v),
      skills,
    });
  });
  phases.forEach((p, i) => { p.to = i + 1 < phases.length ? phases[i + 1].from - 1 : 100; });
  for (const p of phases) if (p.to < p.from) p.to = p.from;

  // Main weapon: first weapon trade link in the equipment section, else the core gem's requirement.
  let weapon = null;
  for (const v of raw.variants) for (const t of v.trade || []) if (!weapon && t.category && TRADE_WEAPON[t.category]) weapon = TRADE_WEAPON[t.category];
  if (!weapon) {
    const g = phases.length && L.findGem(data, (phases[phases.length - 1].skills[0] || {}).gem);
    const w = g && g.weapon ? g.weapon.split(',').map(s => s.trim()) : [];
    weapon = w.find(x => data.weapons[x]) || null;
  }
  // Body armour type: from the gear notes, else the class's main attributes.
  const gearText = raw.variants.map(v => v.eqNotes.join(' ')).join(' ').toLowerCase();
  const has = (re) => re.test(gearText);
  let body = null;
  if (has(/armou?r\s*(\+|and|\/)\s*(energy shield|es)\b/)) body = 'strint';
  else if (has(/armou?r\s*(\+|and|\/)\s*evasion/)) body = 'strdex';
  else if (has(/evasion\s*(\+|and|\/)\s*(energy shield|es)\b/)) body = 'dexint';
  else if (has(/\barmou?r base|armou?r pieces|body with armou?r/)) body = 'str';
  else if (has(/evasion base|evasion pieces/)) body = 'dex';
  else if (has(/energy shield base|es base/)) body = 'int';
  const bodyHint = body ? 'Taken from the guide notes: check it.' : `Estimated from the ${cls} class: check what the guide suggests.`;
  if (!body) {
    const b = data.classes[cls];
    body = ['str', 'dex', 'int'].filter(a => b[a] >= 11).join('') || 'str';
    if (!data.body[body]) body = 'str';
  }

  const guide = [];
  if (raw.howItPlays && raw.howItPlays.length) guide.push({ title: 'How it plays (from the build page)', items: raw.howItPlays.slice(0, 60) });
  const setSkills = {};
  for (const p of phases) for (const s of p.skills) if (s.set) (setSkills[s.set] = setSkills[s.set] || new Set()).add(s.gem);
  const wsItems = [
    'Skills bound to only one weapon set swap weapons instantly and automatically when you use them; skills bound to both sets use the active set.',
    'Weapon set passive points only apply while that set is active. Debuffs on enemies, charges, Rage and stances on you carry over when the weapon set changes.',
  ];
  Object.entries(setSkills).sort((a, b) => b[0] - a[0]).forEach(([n, set]) => wsItems.unshift(`Weapon set ${n}: ${[...set].join(', ')}`));
  guide.push({ title: 'Weapon sets', items: wsItems });
  if (raw.passiveNotes && raw.passiveNotes.length) guide.push({ title: 'Passive tree and ascendancy (from the build page)', items: raw.passiveNotes.slice(0, 30) });
  guide.push(...analyse(phases, data, L, weapon, raw));

  return {
    build: {
      schema: 2,
      id: slug(String(raw.url).split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop() || raw.title),
      name: raw.title || raw.url,
      source: raw.url,
      imported: new Date().toISOString().slice(0, 10),
      class: cls, ascendancy: asc, weapon, body, bodyHint,
      phases,
      gear: [],
      guide,
      links: [['Build page', raw.url]],
    },
    warnings,
  };
}

// Guide sections computed by crossing the build with the game data (no web research).
function analyse(phases, data, L, mainWeapon, raw) {
  const charmSec = phases.filter(p => (p.charms || []).length).map(p => `${p.label}: ${p.charms.join(', ')}`);
  const charmGuide = charmSec.length ? [{ title: 'Charms by phase', items: charmSec.concat(['Charms trigger by themselves when their condition is met (e.g. when you get ignited or frozen). Keep them in the belt and check the list when a phase changes.']) }] : [];
  const out = [];
  const last = phases[phases.length - 1];
  if (!last) return out;
  const weaponsOf = (g) => (g && g.weapon ? g.weapon.split(',').map(x => x.trim()) : []);
  const name = (n) => { const g = L.findGem(data, n); return g ? g.name : n; };

  // Weapons each weapon set has to hold, from the skills bound to it.
  const bySet = {};
  for (const sk of last.skills) {
    const g = L.findGem(data, sk.gem);
    const w = weaponsOf(g);
    if (!w.length || /any/i.test(w.join(' '))) continue;
    const set = sk.set || 1;
    (bySet[set] = bySet[set] || []).push({ gem: name(sk.gem), w });
  }
  const items = [];
  for (const set of Object.keys(bySet).sort()) {
    const needs = bySet[set].map(x => `${x.gem} needs ${x.w.join(' or ')}`);
    items.push(`**Weapon set ${set}**: ${needs.join('; ')}.`);
    const shared = bySet[set].reduce((acc, x) => acc.filter(w => x.w.includes(w)), bySet[set][0].w);
    if (bySet[set].length > 1 && !shared.length) items.push(`Set ${set} combines different weapon types: hold one of each (for example main hand + off hand), or move a skill to another set.`);
    if (+set > 1 && mainWeapon && !bySet[set].some(x => x.w.includes(mainWeapon))) items.push(`Set ${set} does not use your main weapon (${mainWeapon}): its weapons are there to enable the skills above, so their own damage stats matter little unless those skills deal damage with them. Their attribute requirements still count while that set is equipped.`);
  }
  if (items.length) out.push({ title: 'What each weapon set must hold (from game data)', items });

  // Spirit.
  const spiritGems = last.skills.filter(s => s.spirit);
  if (spiritGems.length) {
    const used = spiritGems.reduce((a, s) => a + s.spirit, 0);
    out.push({ title: 'Spirit (from the build page)', items: [
      `${spiritGems.map(s => `${name(s.gem)} ${s.spirit}`).join(', ')}: total **${used}**${last.spirit ? ` of a ${last.spirit} budget` : ''}.`,
      'Spirit comes from the campaign quests, sceptres, some body armours and amulets: if you are short, check those slots before dropping a buff.',
    ] });
  }

  // Attributes over time.
  const att = phases.filter(p => p.capacity).map(p => `${p.label}: Str ${p.capacity.str} · Dex ${p.capacity.dex} · Int ${p.capacity.int}`);
  if (att.length) out.push({ title: 'Support gem capacity by phase', items: att.concat(['Each coloured support uses 5 points of its attribute. When a new phase raises a number, plan attribute nodes or gear a few levels before it.']) });

  // Phase changes: which skills come and go.
  const ch = [];
  for (let i = 1; i < phases.length; i++) {
    const a = new Set(phases[i - 1].skills.map(s => name(s.gem))), b = new Set(phases[i].skills.map(s => name(s.gem)));
    const add = [...b].filter(x => !a.has(x)), rem = [...a].filter(x => !b.has(x));
    if (add.length || rem.length) ch.push(`**${phases[i].label}** (level ${phases[i].from}): ${add.length ? 'add ' + add.join(', ') : ''}${add.length && rem.length ? '; ' : ''}${rem.length ? 'drop ' + rem.join(', ') : ''}.`);
  }
  if (ch.length) out.push({ title: 'Skill changes between phases', items: ch });

  // Sources to cross-check.
  const core = last.skills.filter(s => s.core).map(s => name(s.gem)).slice(0, 4);
  const src = [`Build page: ${raw.url}`];
  for (const g of core) src.push(`${g} on poe2db: https://poe2db.tw/us/${encodeURIComponent(g.replace(/ /g, '_'))}`);
  const q = encodeURIComponent(`poe2 ${(raw.title || core[0] || '').replace(/\[[^\]]*\]/g, '')} build guide`.replace(/\s+/g, ' ').trim());
  src.push(`Video guides: https://www.youtube.com/results?search_query=${q}`);
  out.push({ title: 'Sources to cross-check', items: src });
  return out.concat(charmGuide);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { scrapePage, toBuild, levelRange, analyse, charmsOf };
else window.Importer = { scrapePage, toBuild, levelRange, analyse };
