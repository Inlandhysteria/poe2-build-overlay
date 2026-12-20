// Overlay UI.
const L = window.Logic;
let BUILD, DATA, BUILDS = [], S = { state: {}, config: {} };
let activeTab = 'gems';
let pendingImport = null;
let ITEM = null; // last item copied or pasted (parsed)
const I = window.Items;
const $ = (id) => document.getElementById(id);
// Replace an element's content only when it changed: keeps scroll position, focus and text selection.
const setHTML = (el, html) => { if (el._html !== html) { el._html = html; el.innerHTML = html; } };
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Escaped text with **bold** and clickable https links.
const rich = (t) => esc(t)
  .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
  .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g, '<a data-href="$1">$1</a>');
const link = (label, url) => `<a data-href="${esc(url)}">${esc(label)}</a>`;
const BODY_LABEL = { str: 'Armour (Str)', dex: 'Evasion (Dex)', int: 'Energy Shield (Int)', strdex: 'Armour/Evasion (Str/Dex)', strint: 'Armour/ES (Str/Int)', dexint: 'Evasion/ES (Dex/Int)', strdexint: 'Str/Dex/Int' };

function currentLevel() { return S.state.level || S.config.manualLevel || 1; }
function opts() {
  const c = S.config;
  return { maxGemLevel: c.maxGemLevel, lookahead: c.lookahead, weapon: c.weapon, body: c.body, includeUtility: c.includeUtility, weaponReduction: c.weaponReduction, bodyType: bodyType() };
}


// Body armour type: the player's choice for this build, else the build's default.
function bodyType() { const c = S.config; return (c.bodyChoice && DATA && DATA.body[c.bodyChoice]) ? c.bodyChoice : BUILD && BUILD.body; }
function bodyOptions() {
  const all = Object.keys(BODY_LABEL).filter(k => !DATA || DATA.body[k]);
  const pref = (BUILD.bodyOptions || []).filter(k => all.includes(k));
  return [...pref, ...all.filter(k => !pref.includes(k))].map(k => ({ k, label: BODY_LABEL[k] + (pref.includes(k) ? ' · suggested by the guide' : '') }));
}
function fillBodySelect(el) {
  if (!BUILD) { el.innerHTML = ''; el.dataset.html = ''; return; }
  const cur = bodyType();
  const html = bodyOptions().map(o => `<option value="${o.k}"${o.k === cur ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  if (document.activeElement !== el) el.value = cur;
}
function classLine() {
  const k = DATA.classes[BUILD.class];
  if (!k) return '';
  return `This build is a <b>${esc(BUILD.class)}${BUILD.ascendancy ? ' (' + esc(BUILD.ascendancy) + ')' : ''}</b>: a new ${esc(BUILD.class)} starts with STR ${k.str}, DEX ${k.dex}, INT ${k.int}. ` +
    `The body armour type decides which attributes your armour asks for, so pick the one you use.`;
}

function render() {
  document.body.classList.toggle('nobuild', !BUILD);
  if (!BUILD) {
    $('hdr-level').textContent = `Lv ${currentLevel()}`; $('hdr-phase').textContent = 'No build';
    renderSettings(); renderBuilds();
    return;
  }
  const c = S.config, st = S.state;
  const lvl = currentLevel();
  document.body.classList.toggle('compact', !!c.compact);
  document.body.classList.toggle('clickthrough', !!S.clickThrough);
  $('btn-compact').classList.toggle('active', !!c.compact);

  const rec = L.recommend(BUILD, DATA, lvl, c.attrs, opts());
  const phase = rec.now.phase;
  $('hdr-level').textContent = c.compact ? `Lv ${lvl}` : `${st.name ? st.name + ' · ' : ''}Lv ${lvl}${st.level ? '' : ' (manual)'}`;
  $('hdr-level').title = st.name || '';
  const nxt = L.nextPhase(BUILD, lvl);
  const soon = nxt && nxt.inLevels <= Math.max(3, c.lookahead || 0);
  $('hdr-phase').textContent = phase.label;
  $('hdr-phase').title = soon ? `Next phase: ${nxt.phase.label} at level ${nxt.phase.from}` : '';
  $('hdr-phase').classList.toggle('soon', !!soon);
  $('hdr-next').textContent = 'Next: ' + rec.pick.toUpperCase();
  $('hdr-next').className = 'chip ' + rec.pick + ($('hdr-next').classList.contains('flash') ? ' flash' : '');
  $('hdr-next').title = rec.reason;

  const zone = L.zoneCheck(st.areaLevel, st.areaId, st.level || null);
  $('zone').className = zone ? 'zone ' + zone.kind : 'hidden';
  $('zone').textContent = zone ? zone.text : '';

  const needSetup = !c.attrsConfirmed;
  $('setup').classList.toggle('hidden', !needSetup);
  $('attr-card').classList.toggle('unconfirmed', needSetup);
  for (const a of L.ATTRS) { const el = $('su-' + a); if (document.activeElement !== el && !el.dataset.touched) el.value = c.attrs[a]; }
  const askBody = !needSetup && !c.bodyChoice && c.body !== false && BUILD.body;
  $('body-ask').classList.toggle('hidden', !askBody);
  if (askBody) {
    $('body-ask-text').textContent = `Which body armour do you use? ${BUILD.bodyHint || ''} The numbers above count it.`;
    fillBodySelect($('body-ask-sel'));
  }
  if (needSetup) {
    setHTML($('su-class'), classLine());
    fillBodySelect($('su-body'));
    $('su-body-hint').textContent = BUILD.bodyHint || '';
  }

  $('next-pick').textContent = L.ATTR_LABEL[rec.pick];
  $('next-pick').className = 'pick ' + rec.pick;
  $('next-reason').textContent = rec.reason + (rec.nodesNeeded ? ` · attribute nodes you need: ${rec.nodesNeeded}` : '');
  $('th-soon').textContent = `Lv ${rec.soon.level}`;
  setHTML($('attr-table').querySelector('tbody'), rec.rows.map(r => `
    <tr>
      <td class="a ${r.attr}">${r.attr.toUpperCase()}</td>
      <td><input data-attr="${r.attr}" type="number" value="${r.have}"></td>
      <td class="${r.deficitNow ? 'bad' : 'ok'}" title="${esc(r.nowSource)}">${r.now}</td>
      <td class="${r.deficitSoon ? 'bad' : 'ok'}" title="${esc(r.soonSource)}">${r.soon}</td>
      <td><button data-add="${r.attr}" title="I allocated a +5 node">+5</button></td>
    </tr>`).join(''));

  renderGems(rec);
  renderGear(rec);
  renderGuide();
  renderNotes(phase);
  renderTable();
  renderItem(rec);
  renderSettings();
}

const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString('en-US');
function wornKeys(slot) { return slot === 'ring' ? ['ring1', 'ring2'] : slot === 'charm' ? ['charm1', 'charm2', 'charm3'] : [slot]; }
function wornItems(slot) {
  const w = S.config.worn || {};
  return wornKeys(slot).map(k => w[k] ? I.parseItem(w[k]) : null).filter(Boolean);
}

function renderItem(rec) {
  let html = '';
  if (ITEM) {
    const it = ITEM;
    const r = I.checkItem(it, { build: BUILD, phase: rec.now.phase, level: currentLevel(), named: L.namedUniques(BUILD), weapons: L.buildWeapons(BUILD, DATA), bodyTypes: [bodyType(), ...(BUILD.bodyOptions || [])], attrs: S.config.attrs, weaponReduction: S.config.weaponReduction, worn: wornItems(it.slot) });
    const V = { keep: ['ok', r.recommendedFrom ? `Keep it: the build wants it from level ${r.recommendedFrom}` : 'Keep it'], best: ['ok', 'Recommended by the build'], yes: ['ok', 'Good for the build'], ok: ['ok', 'Usable now'], meh: ['warn', 'Wearable, few stats the build wants'], no: ['bad', 'Not for you now'] }[r.verdict];
    html += `<div class="item-head"><div><b>${esc(it.name)}</b>${it.base && it.base !== it.name ? ` <span class="small">${esc(it.base)}</span>` : ''}
      <div class="small">${esc(it.itemClass)} · ${esc(it.rarity)}${it.itemLevel ? ' · item level ' + it.itemLevel : ''}${it.corrupted ? ' · corrupted' : ''}</div></div>
      <span class="verdict ${V[0]}">${V[1]}</span></div>`;
    if (r.problems.length) html += '<ul class="problems">' + r.problems.map(p => `<li class="bad">${esc(p)}</li>`).join('') + '</ul>';
    if (r.ok.length) html += `<div class="small ok">${r.ok.map(esc).join(' ')}</div>`;
    if (r.useful.length) html += '<h4>Stats the build wants</h4><ul>' + r.useful.map(u => `<li><b>${esc(u.label)}:</b> ${u.mods.map(esc).join(' · ')}</li>`).join('') + '</ul>';
    const usefulSet = new Set(r.useful.flatMap(u => u.mods));
    if (it.mods.length) html += '<h4>All modifiers</h4><ul class="mods">' + it.mods.map(m => `<li class="${usefulSet.has(m.text) ? 'useful' : ''}">${esc(m.text)}${m.kind !== 'explicit' && m.kind !== 'property' ? ` <span class="small">(${esc(m.kind)})</span>` : ''}</li>`).join('') + '</ul>';
    if (r.missing.length) html += `<div class="kv"><b>Not on this item:</b> ${r.missing.map(esc).join(', ')}</div>`;
    if (!r.useful.length && !r.missing.length && !I.UTILITY.test(it.slot)) html += '<div class="small">The build has no gear notes for this kind of item.</div>';
    if (r.diffs.length) {
      const cmp = r.compareWith;
      html += cmp && cmp.text === it.text ? '<h4>This is the item you wear in this slot</h4>' : cmp ? `<h4>Compared with what you wear: ${esc(cmp.name)}</h4>` : `<h4>Item stats</h4><div class="small">Copy the item you wear in this slot and press <b>I wear this</b> to compare.</div>`;
      html += `<table class="cmp"><thead><tr><th></th><th>This</th>${cmp ? '<th>Worn</th><th>Change</th>' : ''}</tr></thead><tbody>` + r.diffs.map(d => `<tr><td>${esc(d.label)}</td><td>${fmt(d.new)}</td>${cmp ? `<td>${fmt(d.worn)}</td><td class="${d.delta > 0 ? 'ok' : d.delta < 0 ? 'bad' : ''}">${d.delta > 0 ? '+' : ''}${fmt(d.delta)}</td>` : ''}</tr>`).join('') + '</tbody></table>';
    }
    if (it.slot !== 'other' && it.slot !== 'jewel') {
      html += '<div class="row">' + (it.slot === 'ring'
        ? '<button data-wear="ring1">I wear this (left ring)</button><button data-wear="ring2">I wear this (right ring)</button>'
        : it.slot === 'charm' ? [1, 2, 3].map(n => `<button data-wear="charm${n}">I wear this (charm ${n})</button>`).join('')
        : `<button data-wear="${it.slot}">I wear this (${esc(I.SLOT_LABEL[it.slot])})</button>`) + '<button data-clear-item="1">Clear</button></div>';
    } else html += '<div class="row"><button data-clear-item="1">Clear</button></div>';
  }
  setHTML($('item-result'), html);
  const w = S.config.worn || {};
  const keys = Object.keys(w).filter(k => w[k]);
  setHTML($('item-worn'), keys.length ? '<h4>Worn items saved for this build</h4><ul>' + keys.map(k => { const x = I.parseItem(w[k]); return `<li><b>${esc(I.SLOT_LABEL[k] || k)}:</b> ${esc(x ? x.name : '?')} <button class="link" data-show-worn="${k}">show</button> <button class="link" data-unwear="${k}">remove</button></li>`; }).join('') + '</ul>' : '');
}

function showItem(text) {
  const it = I.parseItem(text);
  if (!it) return false;
  ITEM = it;
  $('tabs').querySelector('[data-tab="item"]').click();
  render();
  return true;
}
function setWorn(key, text) {
  const worn = { ...(S.config.worn || {}) };
  if (text) worn[key] = text; else delete worn[key];
  S.config.worn = worn;
  window.overlay.setConfig({ worn });
  render();
}

function phaseBox(lvl) {
  let html = '';
  const phases = BUILD.phases, cur = L.phaseFor(BUILD, lvl), i = phases.indexOf(cur);
  const checks = S.config.phaseChecks || {};
  const mine = checks[cur.id];
  const hidden = mine === 'hidden' || !!checks[cur.id + ':hidden'];
  if (i > 0) {
    const steps = L.phaseChanges(phases[i - 1], cur);
    const done = new Set(Array.isArray(mine) ? mine : []);
    const open = steps.some(st => !done.has(st.id));
    if (steps.length && !hidden && (open || checks[cur.id + ':shown'])) {
      html += `<div class="phasebox"><b>New phase: ${esc(cur.label)}.</b> Changes from ${esc(phases[i - 1].label)}, tick them as you go:<ul class="checks">` +
        steps.map(st => `<li><label><input type="checkbox" data-pcheck="${esc(st.id)}"${done.has(st.id) ? ' checked' : ''}> <span class="${st.kind}">${esc(st.text)}</span></label></li>`).join('') +
        `</ul><button class="link" data-phide="1">Hide</button></div>`;
    } else if (steps.length) {
      html += `<div class="small"><button class="link" data-pshow="1">Show the gem changes for ${esc(cur.label)}${open ? '' : ' (all done)'}</button></div>`;
    }
  }
  const nxt = L.nextPhase(BUILD, lvl);
  if (nxt && nxt.inLevels <= Math.max(3, S.config.lookahead || 0)) {
    const steps = L.phaseChanges(cur, nxt.phase);
    html += `<div class="phasebox next"><b>In ${nxt.inLevels} level${nxt.inLevels === 1 ? '' : 's'} (Lv ${nxt.phase.from}): ${esc(nxt.phase.label)}.</b>` +
      (steps.length ? ` Get ready:<ul>${steps.map(st => `<li class="${st.kind}">${esc(st.text)}</li>`).join('')}</ul>` : ' No gem changes.') + '</div>';
  }
  return html;
}
function setPhaseCheck(id, on) {
  const cur = L.phaseFor(BUILD, currentLevel()).id;
  const checks = { ...(S.config.phaseChecks || {}) };
  if (checks[cur] === 'hidden') { checks[cur] = []; checks[cur + ':hidden'] = true; } // older format
  if (id === null) { checks[cur + ':hidden'] = true; delete checks[cur + ':shown']; }
  else if (id === 'show') { delete checks[cur + ':hidden']; checks[cur + ':shown'] = true; }
  else {
    const set = new Set(Array.isArray(checks[cur]) ? checks[cur] : []);
    if (on) set.add(id); else set.delete(id);
    checks[cur] = [...set];
  }
  S.config.phaseChecks = checks;
  window.overlay.setConfig({ phaseChecks: checks });
  render();
}

function renderGems(rec) {
  const r = rec.now;
  const reqBy = Object.fromEntries(r.gemReqs.map(g => [g.gem, g]));
  const cap = r.capacity;
  let html = phaseBox(currentLevel()) + `<div class="small">Gems at the highest level your character level allows (max ${S.config.maxGemLevel}). ` +
    `Support capacity needed: <b style="color:var(--str)">Str ${cap.str}</b> · <b style="color:var(--dex)">Dex ${cap.dex}</b> · <b style="color:var(--int)">Int ${cap.int}</b>${r.phase.spirit ? ' · Spirit ' + r.phase.spirit : ''}</div>`;
  for (const s of r.phase.skills) {
    const q = reqBy[s.gem];
    const req = q ? L.ATTRS.filter(a => q[a]).map(a => `${a.toUpperCase()} ${q[a]}`).join(' / ') : '';
    const tags = (s.core ? '<span class="tag core">MAIN</span>' : '') + (s.set ? `<span class="tag">Set ${s.set === 1 ? 'I' : s.set === 2 ? 'II' : s.set === 3 ? 'III' : s.set}</span>` : '') + (s.spirit ? `<span class="tag">Spirit ${s.spirit}</span>` : '') +
      (L.findGem(DATA, s.gem) ? '' : '<span class="tag warn">unknown gem</span>');
    html += `<div class="skill"><span class="name">${esc(s.gem)}</span>${tags}<span class="req">${q ? 'gem lv ' + q.level : ''}${req ? ' · ' + req : ''}</span><div>` +
      s.supports.map(sp => `<span class="sup ${L.gemColor(DATA, sp)}">${esc(sp)}</span>`).join('') + '</div></div>';
  }
  html += `<div class="small">Red Str, green Dex, blue Int, gold = lineage (no attribute). Each coloured support uses 5 points of its attribute.</div>`;
  setHTML($('tab-gems'), html);
}

function renderGear(rec) {
  const r = rec.now;
  const base = (b) => `${esc(b.name)} (${L.ATTRS.filter(a => b[a]).map(a => a.toUpperCase() + ' ' + b[a]).join(', ')})`;
  const chain = (list) => list.map((x, i) => `<span class="prio p${Math.min(i, 3)}">${esc(x)}</span>`).join('<span class="gt">›</span>');
  const slots = L.gearFor(BUILD, r.phase, DATA);
  let html = '';
  if (slots.length) {
    html += `<div class="small">Stat priorities by slot, most important first (${esc(r.phase.label)}). Rare items in guides are only examples: look for these stats.</div>`;
    for (const g of slots) {
      html += `<div class="gslot"><div class="gname">${esc(g.slot)}</div><div class="gbody">`;
      if (g.base) html += `<div class="small">Base: ${esc(g.base)}</div>`;
      if (g.current && g.current.length) html += `<div class="chain">${chain(g.current)}</div>`;
      if (g.main || g.off) html += `<div class="hands"><span>Main hand: <b>${esc(g.uniqueNow && /^weapon set /i.test(g.slot) ? g.uniqueNow + ' (' + (g.main || 'unique') + ')' : g.main || '-')}</b></span> <span>Off hand: <b>${esc(g.off || (g.main && /two hand/i.test(g.main) ? 'none (two-handed)' : '-'))}</b></span></div>`;
      if ((g.gems || []).length) html += `<div class="small">Used by: ${g.gems.map(x => esc(x.gem) + (x.weapon ? ' (' + esc(x.weapon) + ')' : '')).join(' · ')}</div>`;
      if (g.uniqueNow) html += `<div class="uq">Unique: ${esc(g.uniqueNow)}</div>`;
      else if (g.uniqueSoon) html += `<div class="small">From level ${g.uniqueFrom}: unique <b>${esc(g.uniqueSoon)}</b> (keep it if you find it)</div>`;
      if (g.later) html += `<div class="small">Endgame: ${g.later.map(esc).join(' › ')}</div>`;
      if (/^weapons?$/i.test(g.slot) && r.gear.weapon) html += `<div class="small">Best ${esc(BUILD.weapon)} base you can wear now: ${base(r.gear.weapon)}</div>`;
      if (/^body/i.test(g.slot) && r.gear.body) html += `<div class="small">${esc(BODY_LABEL[bodyType()] || bodyType())} (your choice in Settings): at your level ${base(r.gear.body)}</div>`;
      if (g.note) html += `<div class="small">${rich(g.note)}</div>`;
      html += '</div></div>';
    }
    if (BUILD.gearTips) html += `<div class="kv"><b>Tips:</b> ${rich(BUILD.gearTips)}</div>`;
  } else {
    if (r.gear.weapon) html += `<div class="kv"><b>Best ${esc(BUILD.weapon)} base you can wear:</b> ${base(r.gear.weapon)}</div>`;
    if (r.gear.body) html += `<div class="kv"><b>${esc(BODY_LABEL[bodyType()] || bodyType())} body armour (your choice in Settings):</b> ${base(r.gear.body)}</div>`;
    for (const [k, v] of BUILD.gear || []) html += `<div class="kv"><b>${esc(k)}:</b> ${rich(v)}</div>`;
    if ((r.phase.gearNotes || []).length) html += '<div class="small">The guide has no stat priority lists ("A > B > C") for this phase: here is its text.</div>';
  }
  if ((r.phase.charms || []).length) html += `<div class="kv"><b>Charms (${esc(r.phase.label)}):</b> ${r.phase.charms.map(esc).join(', ')}</div>`;
  const notes = r.phase.gearNotes || [];
  if (notes.length) html += `<details${slots.some(g => (g.current || []).length) ? '' : ' open'}><summary>From the build page (${esc(r.phase.label)})</summary><ul>` + notes.map(n => `<li>${rich(n)}</li>`).join('') + '</ul></details>';
  if (BUILD.vendorRegex) html += `<div class="kv"><b>Vendor search:</b> <code>${esc(BUILD.vendorRegex)}</code> <button class="copy" data-copy="${esc(BUILD.vendorRegex)}">Copy</button>
    <div class="small">Paste it in the search box at the bottom of a vendor's window (or the stash): items worth buying for this build light up.</div></div>`;
  if (!html) html = '<div class="small">No gear notes for this build.</div>';
  setHTML($('tab-gear'), html);
}

function renderGuide() {
  const sec = (x, ai) => `<h4>${esc(x.title)}${ai ? '<span class="ai-tag">AI</span>' : ''}</h4>` +
    (x.items.length ? `<ul>${x.items.map(i => `<li>${rich(i)}</li>`).join('')}</ul>` : '');
  let html = '';
  if (BUILD.aiGuide && BUILD.aiGuide.sections.length) {
    html += `<div class="small">In-depth guide written by ${esc(BUILD.aiGuide.by || 'an AI')} on ${esc(BUILD.aiGuide.date)}: check important facts in the sources.</div>`;
    html += BUILD.aiGuide.sections.map(x => sec(x, true)).join('');
  }
  html += (BUILD.guide || []).map(x => sec(x, false)).join('');
  if (BUILD.links && BUILD.links.length) html += '<h4>Links</h4><ul>' + BUILD.links.map(([l, u]) => `<li>${link(l, u)}</li>`).join('') + '</ul>';
  setHTML($('guide-content'), html || '<div class="small">No guide for this build.</div>');
  $('ai-remove').classList.toggle('hidden', !BUILD.aiGuide);
}

// Request for the user's own AI: everything the tool knows about the build, plus how to research it.
function aiPrompt() {
  const name = (n) => { const g = L.findGem(DATA, n); return g ? g.name : n; };
  const lines = [];
  lines.push(`You are an expert Path of Exile 2 player and guide writer. Write an in-depth, practical guide for the build below, for patch ${DATA.gameVersion || 'current'} of Path of Exile 2 (not Path of Exile 1).`);
  lines.push('', '# Build');
  lines.push(`Name: ${BUILD.name}`);
  if (BUILD.source) lines.push(`Build page: ${BUILD.source}`);
  lines.push(`Class: ${BUILD.class || '?'}${BUILD.ascendancy ? ' / ' + BUILD.ascendancy : ''}`);
  if (BUILD.weapon) lines.push(`Main weapon: ${BUILD.weapon}`);
  if (BUILD.body) lines.push(`Body armour type: ${BODY_LABEL[BUILD.body] || BUILD.body}`);
  for (const p of BUILD.phases) {
    lines.push('', `## Phase "${p.label}" (character level ${p.from}-${p.to})` + (p.capacity ? ` – support gem capacity Str ${p.capacity.str} / Dex ${p.capacity.dex} / Int ${p.capacity.int}` : '') + (p.spirit ? ` – spirit budget ${p.spirit}` : ''));
    for (const k of p.skills) {
      const g = L.findGem(DATA, k.gem);
      const bits = [];
      if (k.set) bits.push(`weapon set ${k.set}`);
      if (k.spirit) bits.push(`spirit ${k.spirit}`);
      if (g && g.weapon) bits.push(`requires ${g.weapon}`);
      lines.push(`- ${name(k.gem)}${bits.length ? ' [' + bits.join(', ') + ']' : ''}${k.supports.length ? ': ' + k.supports.join(', ') : ''}`);
    }
    if (p.notes && p.notes.length) lines.push('Notes from the build page: ' + p.notes.slice(0, 6).join(' / '));
  }
  const pageGuide = (BUILD.guide || []).filter(x => /build page/i.test(x.title));
  for (const x of pageGuide) lines.push('', `## ${x.title}`, ...x.items.slice(0, 25).map(i => '- ' + i));
  lines.push('', '# How to research');
  lines.push('Use web search. Read the build page first, then cross-check with: poe2db.tw (skill and support details), poe2wiki.net, the patch notes on pathofexile.com, Reddit r/PathOfExile2, and recent YouTube or Maxroll / Mobalytics guides for the same skills and ascendancy. Prefer recent sources (this patch). When sources disagree, say so and explain which is more likely right. Do not invent numbers: if you are not sure, write "(unverified)".');
  lines.push('', '# Output format (important)');
  lines.push('Reply with Markdown only, in English, using exactly these level-2 headings in this order, each followed by short bullet points ("- "):');
  lines.push('## Overview', '## Levelling route (what to do at which level)', '## Rotation and playstyle (mapping and bosses)', '## Weapon sets (what goes on each set, how swapping works, whether set II/III weapons need stats)', '## Skill and support interactions', '## Gear priorities by phase', '## Attributes, defences and resistances', '## Common mistakes', '## Sources (one URL per bullet)');
  lines.push('Keep bullets concise (one or two sentences). No introduction or closing text outside these sections.');
  return lines.join('\n');
}

// Markdown answer -> sections of bullets.
function parseAiGuide(text) {
  const sections = [];
  let cur = null;
  const isHead = (l) => l.match(/^#{1,4}\s+(.+)$/) || l.match(/^\*\*(.+?)\*\*:?$/);
  const all = String(text).replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
  const hasHeads = all.some(l => /^#{1,4}\s/.test(l));
  for (const line of all) {
    const h = isHead(line);
    if (h) { cur = { title: h[1].replace(/\*\*/g, '').replace(/\s*\([^)]*\)\s*$/, '').trim(), items: [] }; sections.push(cur); continue; }
    if (!cur) { if (hasHeads) continue; cur = { title: 'Overview', items: [] }; sections.push(cur); }
    const item = line.replace(/^([-*•]|\d+[.)])\s+/, '').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 $2');
    if (/^[-*•]|^\d+[.)]\s/.test(line) || !cur.items.length) cur.items.push(item);
    else cur.items[cur.items.length - 1] += ' ' + item;
  }
  return sections.filter(x => x.items.length || sections.length === 1);
}

// Passive tree highlights imported from Path of Building.
function treeBox(phase) {
  const t = phase.tree;
  const li = (n) => `<li${n.isNew ? ' class="new"' : ''} title="${esc((n.stats || []).join(' · '))}"><b>${esc(n.name)}</b>${n.isNew ? ' <span class="tag">NEW</span>' : ''}<div class="small">${esc((n.stats || []).join(' · '))}</div></li>`;
  const sort = (arr) => arr.slice().sort((a, b) => (b.isNew - a.isNew));
  let html = `<h4>Passive tree (from Path of Building)</h4><div class="kv">${t.points} points${t.ascendancyPoints ? ` · ascendancy ${t.ascendancyPoints}` : ''}${t.jewels ? ` · ${t.jewels} jewel socket${t.jewels === 1 ? '' : 's'}` : ''}` +
    (t.attributes ? ` · attribute nodes: <span style="color:var(--str)">STR ${t.attributes.str}</span> <span style="color:var(--dex)">DEX ${t.attributes.dex}</span> <span style="color:var(--int)">INT ${t.attributes.int}</span>` : t.attributeNodes ? ` · ${t.attributeNodes} attribute nodes` : '') + '</div>';
  const newCount = [...t.keystones, ...t.notables, ...t.ascendancy].filter(n => n.isNew).length;
  if (newCount) html += `<div class="small">NEW = taken in this phase (not in the previous tree): these are the ones to go for now.</div>`;
  if (t.keystones.length) html += '<div class="small"><b>Keystones</b></div><ul class="nodes">' + sort(t.keystones).map(li).join('') + '</ul>';
  if (t.ascendancy.length) html += '<div class="small"><b>Ascendancy</b></div><ul class="nodes">' + sort(t.ascendancy).map(li).join('') + '</ul>';
  if (t.notables.length) html += '<div class="small"><b>Notables</b></div><ul class="nodes">' + sort(t.notables).map(li).join('') + '</ul>';
  if (BUILD.source) html += `<div class="small">Full tree: ${link('open the PoB link', BUILD.source)} or open the build in Path of Building.</div>`;
  return html;
}

function sessionBox() {
  const sum = L.sessionSummary(S.state.session, Date.now());
  if (!sum || !S.state.logPath && !S.state.level) return '';
  const h = (m) => m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
  let html = `<h4>This session <button class="link" data-reset-session="1">reset</button></h4><div class="kv">Time ${h(sum.minutes)} · levels gained ${sum.gained}${sum.minutes >= 10 ? ` (${sum.perHour}/hour)` : ''} · deaths ${sum.deaths} · zones ${sum.zones}</div>`;
  if (sum.acts.length) html += '<div class="small">Time per act: ' + sum.acts.map(a => `Act ${a.act} ${h(a.minutes)}${a.current ? ' (now)' : ''}`).join(' · ') + '</div>';
  return html;
}

function renderNotes(phase) {
  let html = `<h3>${esc(phase.label)}</h3><ul>` + (phase.notes || []).map(n => `<li>${rich(n)}</li>`).join('') + '</ul>';
  if (BUILD.campaignRewards) html += '<h4>Campaign rewards</h4><ul>' + BUILD.campaignRewards.map(([k, v]) => `<li><b>${esc(k)}:</b> ${esc(v)}</li>`).join('') + '</ul>';
  html += sessionBox();
  if (phase.tree) html += treeBox(phase);
  else html += `<div class="small">Passive tree: follow it on the build page (variant ${esc(phase.label)}): ${link(BUILD.source, BUILD.source)}</div>`;
  setHTML($('tab-notes'), html);
}

function renderTable() {
  const lvl = currentLevel();
  const marks = new Set([1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100, lvl]);
  for (const p of BUILD.phases) marks.add(p.from);
  const rows = [...marks].sort((a, b) => a - b).map(l => {
    const r = L.requirementsAt(BUILD, DATA, l, opts());
    return `<tr${l === lvl ? ' style="background:rgba(217,164,65,.18)"' : ''}><td>${l}</td><td style="color:var(--str)">${r.req.str.value}</td><td style="color:var(--dex)">${r.req.dex.value}</td><td style="color:var(--int)">${r.req.int.value}</td><td class="small" style="text-align:left">${esc(r.phase.label)}</td></tr>`;
  });
  setHTML($('tab-table'), `<div class="small">Minimum attributes per level: the highest of support capacity, main gems${S.config.includeUtility ? ', utility gems' : ''}${S.config.weapon ? ', weapon' : ''}${S.config.body ? ', body armour' : ''}.</div>` +
    `<table><thead><tr><th>Lv</th><th>Str</th><th>Dex</th><th>Int</th><th>Phase</th></tr></thead><tbody>${rows.join('')}</tbody></table>`);
}

function renderSettings() {
  const c = S.config, st = S.state;
  const set = (id, v) => { const el = $(id); if (document.activeElement !== el) el.value = v == null ? '' : v; };
  set('set-log', c.logPath || st.logPath || '');
  set('set-char', c.character);
  set('set-level', currentLevel());
  set('set-maxgem', c.maxGemLevel);
  set('set-look', c.lookahead);
  set('set-wred', c.weaponReduction || 0);
  set('set-opacity', c.opacity);
  $('set-weapon').checked = !!c.weapon; $('set-body').checked = !!c.body; $('set-util').checked = !!c.includeUtility;
  $('set-itemcheck').checked = c.itemCheck !== false;
  fillBodySelect($('set-bodytype'));
  $('set-autohide').checked = !!c.hideWhenUnfocused;
  $('log-status').textContent = `Log: ${st.logStatus || '-'}${st.logPath ? ' (' + st.logPath + ')' : ''}`;
}

// ---- Builds panel ----
// Character remembered by a build (the active one uses the current settings).
function charOf(id) {
  const c = S.config || {};
  return id === c.activeBuild ? c.character : (c.profiles && c.profiles[id] && c.profiles[id].character) || '';
}
// Build sharing: a JSON file with the whole build (AI guide included).
const SHARE_FORMAT = 'poe2-build-overlay';
async function shareBuild(id) {
  const b = await window.overlay.getBuild(id);
  if (!b) return;
  const clean = { ...b }; delete clean.bundled; delete clean.file;
  const text = JSON.stringify({ format: SHARE_FORMAT, version: 1, build: clean }, null, 1);
  const name = (b.name || b.id).replace(/[^a-z0-9 _-]/gi, '').trim().replace(/\s+/g, '-').slice(0, 60) + '.poe2build.json';
  if (window.overlay.saveFile) {
    const where = await window.overlay.saveFile(name, text);
    if (!where) return;
    $('share-status').textContent = `Saved ${where}: send it to your friend.`;
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  $('share-status').textContent = 'File saved: send it to your friend.';
}
function readShared(text) {
  let x;
  try { x = JSON.parse(text); } catch { return { error: 'This is not a build file.' }; }
  const b = x && x.format === SHARE_FORMAT ? x.build : x;
  const okPhase = (p) => p && typeof p.label === 'string' && Number.isFinite(p.from) && Array.isArray(p.skills) && p.skills.every(s => s && typeof s.gem === 'string' && Array.isArray(s.supports));
  if (!b || typeof b.name !== 'string' || !Array.isArray(b.phases) || !b.phases.length || !b.phases.every(okPhase)) return { error: 'This file does not contain a valid build.' };
  return { build: b };
}
async function importShared(file) {
  const r = readShared(await file.text());
  if (r.error) { $('share-status').textContent = r.error; return; }
  const b = { ...r.build, imported: new Date().toISOString().slice(0, 10) };
  const existing = BUILDS.find(x => x.id === b.id);
  if (existing && !confirm(`You already have "${existing.name}". Replace it with the one in the file?`)) return;
  if (existing && existing.bundled) b.id = b.id + '-shared';
  await window.overlay.saveBuild(b);
  await reloadData();
  renderBuilds();
  $('share-status').textContent = `Imported "${b.name}" and made it the active build.`;
}

function renderBuilds() {
  setHTML($('build-list'), BUILDS.map(b => `
    <div class="buildrow">
      <div class="bn"><div>${esc(b.name)}</div><div class="small">${b.bundled ? 'bundled' : 'imported ' + esc(b.imported || '')} · ${link('page', b.source)}${charOf(b.id) ? ' · character: <b>' + esc(charOf(b.id)) + '</b>' : ''}</div></div>
      ${BUILD && b.id === BUILD.id ? '<span class="tag core">ACTIVE</span>' : `<button data-use="${esc(b.id)}">Use</button>`}
      <button data-share="${esc(b.id)}" title="Save a file to send to a friend">Share</button>
      ${b.bundled ? '' : `<button data-del="${esc(b.id)}" title="Delete">🗑</button>`}
    </div>`).join(''));
}
function renderPreview() {
  const box = $('imp-preview');
  if (!pendingImport) { box.innerHTML = ''; return; }
  const { build: b, warnings } = pendingImport;
  const wopts = ['', ...Object.keys(DATA.weapons)].map(w => `<option value="${esc(w)}"${w === (b.weapon || '') ? ' selected' : ''}>${esc(w || '(none)')}</option>`).join('');
  const bopts = Object.keys(DATA.body).map(t => `<option value="${t}"${t === b.body ? ' selected' : ''}>${esc(BODY_LABEL[t] || t)}</option>`).join('');
  const copts = Object.keys(DATA.classes).map(n => `<option${n === b.class ? ' selected' : ''}>${esc(n)}</option>`).join('');
  box.innerHTML = `
    <div class="card" style="margin:6px 0">
      <label>Name <input id="pv-name" type="text" value="${esc(b.name)}"></label>
      <label>Class <select id="pv-class">${copts}</select></label>
      <label>Main weapon <select id="pv-weapon">${wopts}</select></label>
      <label>Body armour type <select id="pv-body">${bopts}</select></label>
      <div class="small">Phases (edit the starting level if needed):</div>
      <table><thead><tr><th style="text-align:left">Phase</th><th>From lv</th><th>Skills</th></tr></thead><tbody>
      ${b.phases.map((p, i) => `<tr><td style="text-align:left">${esc(p.label)}</td><td><input data-from="${i}" type="number" min="1" max="100" value="${p.from}"></td><td>${p.skills.length}</td></tr>`).join('')}
      </tbody></table>
      ${warnings.length ? '<ul class="warn">' + warnings.map(w => `<li>${esc(w)}</li>`).join('') + '</ul>' : ''}
      <button id="pv-save" class="primary">Save and use this build</button>
    </div>`;
}
function readPreview() {
  const b = pendingImport.build;
  b.name = $('pv-name').value.trim() || b.name;
  b.class = $('pv-class').value; b.weapon = $('pv-weapon').value || null; b.body = $('pv-body').value;
  document.querySelectorAll('#imp-preview input[data-from]').forEach(el => { b.phases[+el.dataset.from].from = Math.max(1, Math.min(100, parseInt(el.value, 10) || 1)); });
  b.phases.sort((x, y) => x.from - y.from);
  b.phases.forEach((p, i) => { p.to = i + 1 < b.phases.length ? Math.max(p.from, b.phases[i + 1].from - 1) : 100; });
  return b;
}

async function reloadData() {
  const d = await window.overlay.getData();
  BUILD = d.build; DATA = d.gamedata; BUILDS = d.builds;
  render(); renderBuilds();
}

function setAttrs(patch) {
  S.config.attrs = { ...S.config.attrs, ...patch };
  S.config.attrsConfirmed = true;
  window.overlay.setConfig({ attrs: S.config.attrs, attrsConfirmed: true });
  render();
}

function showToast(ev) {
  const from = ev.from || ev.to - 1;
  const items = L.levelUpDiff(BUILD, DATA, from, ev.to, opts()).map(esc);
  const rec = L.recommend(BUILD, DATA, ev.to, S.config.attrs, opts());
  items.push(`If the point goes on an attribute node: <b>${L.ATTR_LABEL[rec.pick]}</b>`);
  const t = $('toast');
  t.innerHTML = `<b>Level ${ev.to}!</b><ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
  t.classList.remove('hidden', 'flash'); void t.offsetWidth; t.classList.add('flash');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => t.classList.add('hidden'), 45000);
  const chip = $('hdr-next'); chip.classList.remove('flash'); void chip.offsetWidth; chip.classList.add('flash');
}

// ---- Updates ----
let UPD = { status: 'idle' };
function renderUpdate() {
  const u = UPD, v = u.latest ? `v${esc(u.latest)}` : '';
  const err = u.error ? ` <span class="err">${esc(u.error)}</span>` : '';
  const show = ['available', 'downloading', 'ready', 'full'].includes(u.status);
  $('btn-update').classList.toggle('hidden', !show);
  $('btn-update').title = u.status === 'ready' ? 'Restart to finish the update' : `Update ${v} available`;
  let bar = '', status = '';
  if (u.status === 'available') {
    bar = `<span>Update <b>${v}</b> available.${err}</span><button data-upd="install" class="primary">Install &amp; restart</button>`;
    status = `Version ${v} is available.${err}`;
  } else if (u.status === 'downloading') {
    bar = status = `Downloading ${v}…`;
  } else if (u.status === 'ready') {
    bar = `<span>Update ${v} downloaded.</span><button data-upd="restart" class="primary">Restart now</button>`;
    status = `Update ${v} downloaded: restart to use it.`;
  } else if (u.status === 'full') {
    const why = u.failedVersion === u.latest ? `${v} did not start correctly on your PC` : `${v} needs a newer program runtime`;
    bar = status = `${why}: download the full zip from <a data-href="${esc(u.page)}">the releases page</a>.`;
  } else if (u.status === 'checking') status = 'Checking…';
  else if (u.status === 'none') status = 'You have the latest version.';
  else if (u.status === 'error') status = `Could not check for updates.${err}`;
  $('update-bar').innerHTML = bar;
  $('update-bar').classList.toggle('hidden', !bar);
  $('upd-status').innerHTML = `Installed: <b>v${esc(u.current || '?')}</b>. ${status}`;
  $('upd-install').classList.toggle('hidden', !['available', 'ready'].includes(u.status));
  $('upd-install').textContent = u.status === 'ready' ? 'Restart now' : 'Install & restart';
  $('upd-check').disabled = ['checking', 'downloading'].includes(u.status);
}
async function installUpdate() {
  if (UPD.status === 'ready') return window.overlay.restartUpdate();
  const r = await window.overlay.installUpdate();
  if (r.status === 'ready') window.overlay.restartUpdate();
}

function showPanel(id) {
  for (const p of ['settings', 'builds']) $(p).classList.toggle('hidden', p !== id || !$(p).classList.contains('hidden'));
  syncPanel();
}
function syncPanel() {
  document.body.classList.toggle('panel-open', !$('settings').classList.contains('hidden') || !$('builds').classList.contains('hidden'));
}

function bind() {
  // Links open in the browser.
  document.addEventListener('click', e => {
    const c = e.target.closest('button[data-copy]');
    if (c) { navigator.clipboard.writeText(c.dataset.copy).then(() => { c.textContent = 'Copied'; setTimeout(() => { c.textContent = 'Copy'; }, 1500); }).catch(() => {}); return; }
    const a = e.target.closest('a[data-href]');
    if (a) { e.preventDefault(); window.overlay.openExternal(a.dataset.href); }
  });
  // Click-through: keep the title bar clickable.
  $('bar').addEventListener('mouseenter', () => window.overlay.hoverBar(true));
  $('bar').addEventListener('mouseleave', () => window.overlay.hoverBar(false));

  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => {
    activeTab = b.dataset.tab;
    document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('hidden', x.id !== 'tab-' + activeTab));
  });
  $('tab-notes').addEventListener('click', e => { if (e.target.dataset.resetSession && window.overlay.resetSession) window.overlay.resetSession(); });
  setInterval(() => { if (BUILD) render(); }, 60000);
  $('tab-gems').addEventListener('change', e => { const id = e.target.dataset.pcheck; if (id) setPhaseCheck(id, e.target.checked); });
  $('tab-gems').addEventListener('click', e => { if (e.target.dataset.phide) setPhaseCheck(null); else if (e.target.dataset.pshow) setPhaseCheck('show'); });
  $('build-list').addEventListener('click', e => { const id = e.target.dataset.share; if (id) shareBuild(id); });
  $('share-import').onclick = () => $('share-file').click();
  $('share-file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importShared(f); };
  $('tab-item').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.wear && ITEM) setWorn(b.dataset.wear, ITEM.text);
    else if (b.dataset.unwear) setWorn(b.dataset.unwear, null);
    else if (b.dataset.showWorn) showItem((S.config.worn || {})[b.dataset.showWorn]);
    else if (b.dataset.clearItem) { ITEM = null; render(); }
  });
  $('item-paste').addEventListener('input', e => { if (showItem(e.target.value)) e.target.value = ''; });
  document.addEventListener('paste', e => {
    if (e.target.closest && e.target.closest('textarea, input')) return;
    const t = (e.clipboardData || window.clipboardData).getData('text');
    if (t && /^\s*Item Class:/i.test(t)) { e.preventDefault(); showItem(t); }
  });
  $('set-autohide').onchange = e => window.overlay.setConfig({ hideWhenUnfocused: e.target.checked });
  $('set-itemcheck').onchange = e => window.overlay.setConfig({ itemCheck: e.target.checked });
  $('attr-table').addEventListener('change', e => { const a = e.target.dataset.attr; if (a) setAttrs({ [a]: Math.max(0, parseInt(e.target.value, 10) || 0) }); });
  $('attr-table').addEventListener('click', e => { const a = e.target.dataset.add; if (a) setAttrs({ [a]: (S.config.attrs[a] || 0) + 5 }); });
  for (const a of L.ATTRS) $('su-' + a).oninput = e => { e.target.dataset.touched = '1'; };
  $('welcome-go').onclick = () => { if ($('builds').classList.contains('hidden')) showPanel('builds'); };
  $('su-ok').onclick = () => {
    const v = a => Math.max(0, parseInt($('su-' + a).value, 10) || 0);
    S.config.bodyChoice = $('su-body').value; window.overlay.setConfig({ bodyChoice: S.config.bodyChoice });
    setAttrs({ str: v('str'), dex: v('dex'), int: v('int') });
  };
  $('body-ask-ok').onclick = () => { if (!$('body-ask-sel').value) return; S.config.bodyChoice = $('body-ask-sel').value; window.overlay.setConfig({ bodyChoice: S.config.bodyChoice }); render(); };
  $('body-ask-sel').onchange = e => { S.config.bodyChoice = e.target.value; window.overlay.setConfig({ bodyChoice: e.target.value }); render(); };
  $('set-bodytype').onchange = e => { S.config.bodyChoice = e.target.value; window.overlay.setConfig({ bodyChoice: e.target.value }); render(); };
  $('toast').onclick = (e) => { if (!e.target.closest('a')) $('toast').classList.add('hidden'); };
  $('btn-update').onclick = () => { if (S.config.compact) window.overlay.setConfig({ compact: false }); if (UPD.status === 'available' || UPD.status === 'ready') installUpdate(); else showPanel('settings'); };
  $('update-bar').addEventListener('click', e => { if (e.target.dataset.upd) installUpdate(); });
  $('upd-check').onclick = () => window.overlay.checkUpdate();
  $('set-report').onclick = async () => {
    const text = (await window.overlay.report()) + `\nView: ${activeTab} · level ${currentLevel()} · ${navigator.userAgent}`;
    try { await navigator.clipboard.writeText(text); $('report-status').textContent = 'Details copied: paste them in your message with a short description of the problem.'; }
    catch { $('report-status').textContent = 'Could not copy.'; }
  };
  $('ai-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(aiPrompt()); $('ai-status').textContent = 'Prompt copied: paste it in your AI.'; }
    catch { $('ai-paste').value = aiPrompt(); $('ai-paste').select(); $('ai-status').textContent = 'Copy the selected text (Ctrl+C), then clear this box.'; }
  };
  $('ai-save').onclick = async () => {
    const sections = parseAiGuide($('ai-paste').value);
    if (!sections.length || sections.reduce((a, x) => a + x.items.length, 0) < 3) { $('ai-status').textContent = 'That does not look like a guide: paste the whole answer.'; return; }
    const by = 'your AI';
    const b = { ...BUILD, aiGuide: { sections, date: new Date().toISOString().slice(0, 10), by } };
    await window.overlay.saveBuild(b);
    $('ai-paste').value = ''; $('ai-status').textContent = `Saved: ${sections.length} sections.`;
    await reloadData();
  };
  $('ai-remove').onclick = async () => {
    if (!confirm('Remove the AI guide from this build?')) return;
    const b = { ...BUILD }; delete b.aiGuide;
    await window.overlay.saveBuild(b); await reloadData();
  };
  $('upd-install').onclick = () => installUpdate();
  $('btn-hide').onclick = () => window.overlay.quit();
  $('btn-min').onclick = () => window.overlay.hide();
  $('btn-click').onclick = () => window.overlay.clickThrough(!S.clickThrough);
  $('btn-compact').onclick = () => window.overlay.setConfig({ compact: !S.config.compact });
  $('btn-settings').onclick = () => { if (S.config.compact) window.overlay.setConfig({ compact: false }); showPanel('settings'); };
  $('btn-builds').onclick = () => { if (S.config.compact) window.overlay.setConfig({ compact: false }); renderBuilds(); showPanel('builds'); };
  $('set-close').onclick = () => { $('settings').classList.add('hidden'); syncPanel(); };
  $('builds-close').onclick = () => { $('builds').classList.add('hidden'); syncPanel(); };
  $('set-quit').onclick = () => window.overlay.quit();
  $('set-browse').onclick = async () => { const p = await window.overlay.browseLog(); if (p) window.overlay.setConfig({ logPath: p }); };
  $('set-log').onchange = e => window.overlay.setConfig({ logPath: e.target.value.trim() });
  $('set-char').onchange = e => window.overlay.setConfig({ character: e.target.value.trim() });
  const setLvl = v => window.overlay.setConfig({ manualLevel: Math.min(100, Math.max(1, v)) });
  $('set-level').onchange = e => setLvl(parseInt(e.target.value, 10) || 1);
  $('lvl-minus').onclick = () => setLvl(currentLevel() - 1);
  $('lvl-plus').onclick = () => setLvl(currentLevel() + 1);
  $('set-maxgem').onchange = e => window.overlay.setConfig({ maxGemLevel: Math.min(20, Math.max(1, parseInt(e.target.value, 10) || 20)) });
  $('set-look').onchange = e => window.overlay.setConfig({ lookahead: Math.min(20, Math.max(0, parseInt(e.target.value, 10) || 0)) });
  $('set-wred').onchange = e => window.overlay.setConfig({ weaponReduction: Math.min(100, Math.max(0, parseInt(e.target.value, 10) || 0)) });
  $('set-weapon').onchange = e => window.overlay.setConfig({ weapon: e.target.checked });
  $('set-body').onchange = e => window.overlay.setConfig({ body: e.target.checked });
  $('set-util').onchange = e => window.overlay.setConfig({ includeUtility: e.target.checked });
  $('set-opacity').oninput = e => window.overlay.setConfig({ opacity: parseFloat(e.target.value) });

  $('build-list').addEventListener('click', async e => {
    const use = e.target.dataset.use, del = e.target.dataset.del;
    if (use) { await window.overlay.selectBuild(use); await reloadData(); }
    if (del && confirm('Delete this imported build?')) { await window.overlay.deleteBuild(del); await reloadData(); }
  });
  $('imp-go').onclick = async () => {
    const url = $('imp-url').value.trim();
    if (!url) return;
    $('imp-go').disabled = true; pendingImport = null; renderPreview();
    $('imp-status').innerHTML = 'Importing… this can take up to a minute.';
    const r = await window.overlay.importBuild(url);
    $('imp-go').disabled = false;
    if (r.error) {
      $('imp-status').innerHTML = `<span class="err">${esc(r.error)}</span>` + (r.debugFile ? ` <a id="imp-debug">Show the diagnostic file</a> (send it to me to fix the importer).` : '');
      if (r.debugFile) $('imp-debug').onclick = () => window.overlay.showFile(r.debugFile);
      return;
    }
    pendingImport = r;
    $('imp-status').textContent = `Found ${r.build.phases.length} phases. Check the details and save.`;
    renderPreview();
  };
  $('pob-go').onclick = async () => {
    const v = $('pob-in').value.trim();
    if (!v) return;
    $('pob-go').disabled = true; pendingImport = null; renderPreview();
    $('pob-status').textContent = 'Reading the build…';
    try {
      const link = /^https?:\/\//i.test(v) ? v : null;
      let code = v;
      if (link) {
        const raw = PoB.rawUrl(link);
        if (!raw) throw new Error('Unknown link: use pobb.in, poe.ninja, pob.codes or maxroll, or paste the code.');
        code = await window.overlay.fetchPob(raw);
      }
      const xml = await PoB.decodeCode(code);
      const tree = await window.overlay.getTree();
      const r = PoB.toBuild(xml, DATA, L, { tree, link, analyse: window.Importer && window.Importer.analyse, id: (link ? link.split('/').pop() : Date.now().toString(36)).replace(/[^a-z0-9-]/gi, '').slice(0, 40) });
      pendingImport = r;
      $('pob-status').textContent = `Found ${r.build.phases.length} phase${r.build.phases.length === 1 ? '' : 's'}. Check the details below and save.`;
      renderPreview();
      $('imp-preview').scrollIntoView({ block: 'nearest' });
    } catch (e) {
      $('pob-status').innerHTML = `<span class="err">${esc(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))}</span>`;
    } finally { $('pob-go').disabled = false; }
  };
  $('imp-preview').addEventListener('click', async e => {
    if (e.target.id !== 'pv-save') return;
    const b = readPreview();
    // Same build imported again (same link): replace it instead of adding a copy, and keep the saved AI guide.
    const norm = (u) => String(u || '').split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
    const same = BUILDS.find(x => x.id === b.id) || (b.source && BUILDS.find(x => norm(x.source) === norm(b.source)));
    if (same) b.id = same.id;
    const old = same ? await window.overlay.getBuild(same.id) : null;
    if (old && old.aiGuide && !b.aiGuide) b.aiGuide = old.aiGuide;
    await window.overlay.saveBuild(b);
    pendingImport = null; renderPreview();
    $('imp-status').textContent = 'Saved. The overlay now follows this build.';
    $('imp-url').value = ''; $('pob-in').value = ''; $('pob-status').textContent = '';
    await reloadData();
  });
}

window.addEventListener('error', (e) => window.overlay.reportError && window.overlay.reportError(`${e.message} @ ${e.filename}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => window.overlay.reportError && window.overlay.reportError(String(e.reason && (e.reason.stack || e.reason))));
(async function init() {
  bind();
  window.overlay.onState(s => { S = s; render(); });
  window.overlay.onUpdate(u => { UPD = u; renderUpdate(); });
  if (window.overlay.onItem) window.overlay.onItem(t => { if (BUILD) showItem(t); });
  window.overlay.onLevelUp(ev => { if (BUILD) showToast(ev); });
  if (window.overlay.onBuildSwitched) window.overlay.onBuildSwitched(async (ev) => {
    await reloadData();
    const t = $('toast');
    t.innerHTML = `<b>${esc(ev.name)}</b> levelled up: switched to the build <b>${esc(BUILD.name)}</b>.`;
    t.classList.remove('hidden');
  });
  await reloadData();
})();
