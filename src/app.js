// Overlay UI.
const L = window.Logic;
let BUILD, DATA, BUILDS = [], S = { state: {}, config: {} };
let activeTab = 'gems';
let pendingImport = null;
const $ = (id) => document.getElementById(id);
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
  return { maxGemLevel: c.maxGemLevel, lookahead: c.lookahead, weapon: c.weapon, body: c.body, includeUtility: c.includeUtility, weaponReduction: c.weaponReduction };
}

function render() {
  if (!BUILD) return;
  const c = S.config, st = S.state;
  const lvl = currentLevel();
  document.body.classList.toggle('compact', !!c.compact);
  document.body.classList.toggle('clickthrough', !!S.clickThrough);
  $('btn-compact').classList.toggle('active', !!c.compact);

  const rec = L.recommend(BUILD, DATA, lvl, c.attrs, opts());
  const phase = rec.now.phase;
  $('hdr-level').textContent = c.compact ? `Lv ${lvl}` : `${st.name ? st.name + ' · ' : ''}Lv ${lvl}${st.level ? '' : ' (manual)'}`;
  $('hdr-level').title = st.name || '';
  $('hdr-phase').textContent = phase.label;
  $('hdr-next').textContent = 'Next: ' + rec.pick.toUpperCase();
  $('hdr-next').className = 'chip ' + rec.pick + ($('hdr-next').classList.contains('flash') ? ' flash' : '');
  $('hdr-next').title = rec.reason;

  const needSetup = !c.attrsConfirmed;
  $('setup').classList.toggle('hidden', !needSetup);
  $('attr-card').classList.toggle('unconfirmed', needSetup);
  for (const a of L.ATTRS) { const el = $('su-' + a); if (document.activeElement !== el && !el.dataset.touched) el.value = c.attrs[a]; }

  $('next-pick').textContent = L.ATTR_LABEL[rec.pick];
  $('next-pick').className = 'pick ' + rec.pick;
  $('next-reason').textContent = rec.reason + (rec.nodesNeeded ? ` · attribute nodes you need: ${rec.nodesNeeded}` : '');
  $('th-soon').textContent = `Lv ${rec.soon.level}`;
  $('attr-table').querySelector('tbody').innerHTML = rec.rows.map(r => `
    <tr>
      <td class="a ${r.attr}">${r.attr.toUpperCase()}</td>
      <td><input data-attr="${r.attr}" type="number" value="${r.have}"></td>
      <td class="${r.deficitNow ? 'bad' : 'ok'}" title="${esc(r.nowSource)}">${r.now}</td>
      <td class="${r.deficitSoon ? 'bad' : 'ok'}" title="${esc(r.soonSource)}">${r.soon}</td>
      <td><button data-add="${r.attr}" title="I allocated a +5 node">+5</button></td>
    </tr>`).join('');

  renderGems(rec);
  renderGear(rec);
  renderGuide();
  renderNotes(phase);
  renderTable();
  renderSettings();
}

function renderGems(rec) {
  const r = rec.now;
  const reqBy = Object.fromEntries(r.gemReqs.map(g => [g.gem, g]));
  const cap = r.capacity;
  let html = `<div class="small">Gems at the highest level your character level allows (max ${S.config.maxGemLevel}). ` +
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
  $('tab-gems').innerHTML = html;
}

function renderGear(rec) {
  const r = rec.now;
  let html = '';
  if (r.gear.weapon) html += `<div class="kv"><b>Best ${esc(BUILD.weapon)} base you can wear:</b> ${esc(r.gear.weapon.name)} (${L.ATTRS.filter(a => r.gear.weapon[a]).map(a => a.toUpperCase() + ' ' + r.gear.weapon[a]).join(', ')})</div>`;
  if (r.gear.body) html += `<div class="kv"><b>Best ${esc(BODY_LABEL[BUILD.body] || BUILD.body)} body armour:</b> ${esc(r.gear.body.name)} (${L.ATTRS.filter(a => r.gear.body[a]).map(a => a.toUpperCase() + ' ' + r.gear.body[a]).join(', ')})</div>`;
  for (const [k, v] of BUILD.gear || []) html += `<div class="kv"><b>${esc(k)}:</b> ${rich(v)}</div>`;
  const notes = r.phase.gearNotes || [];
  if (notes.length) html += `<h4>From the build page (${esc(r.phase.label)})</h4><ul>` + notes.map(n => `<li>${rich(n)}</li>`).join('') + '</ul>';
  if (BUILD.vendorRegex) html += `<div class="kv"><b>Vendor search:</b> <code>${esc(BUILD.vendorRegex)}</code> <button class="copy" data-copy="${esc(BUILD.vendorRegex)}">Copy</button>
    <div class="small">Paste it in the search box at the bottom of a vendor's window (or the stash): items worth buying for this build light up.</div></div>`;
  if (!html) html = '<div class="small">No gear notes for this build.</div>';
  $('tab-gear').innerHTML = html;
}

function renderGuide() {
  const g = BUILD.guide || [];
  let html = g.map(sec => `<h4>${esc(sec.title)}</h4><ul>${sec.items.map(i => `<li>${rich(i)}</li>`).join('')}</ul>`).join('');
  if (BUILD.links && BUILD.links.length) html += '<h4>Links</h4><ul>' + BUILD.links.map(([l, u]) => `<li>${link(l, u)}</li>`).join('') + '</ul>';
  $('tab-guide').innerHTML = html || '<div class="small">No guide for this build.</div>';
}

function renderNotes(phase) {
  let html = `<h3>${esc(phase.label)}</h3><ul>` + (phase.notes || []).map(n => `<li>${rich(n)}</li>`).join('') + '</ul>';
  if (BUILD.campaignRewards) html += '<h4>Campaign rewards</h4><ul>' + BUILD.campaignRewards.map(([k, v]) => `<li><b>${esc(k)}:</b> ${esc(v)}</li>`).join('') + '</ul>';
  html += `<div class="small">Passive tree: follow it on the build page (variant ${esc(phase.label)}): ${link(BUILD.source, BUILD.source)}</div>`;
  $('tab-notes').innerHTML = html;
}

function renderTable() {
  const lvl = currentLevel();
  const marks = new Set([1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100, lvl]);
  for (const p of BUILD.phases) marks.add(p.from);
  const rows = [...marks].sort((a, b) => a - b).map(l => {
    const r = L.requirementsAt(BUILD, DATA, l, opts());
    return `<tr${l === lvl ? ' style="background:rgba(217,164,65,.18)"' : ''}><td>${l}</td><td style="color:var(--str)">${r.req.str.value}</td><td style="color:var(--dex)">${r.req.dex.value}</td><td style="color:var(--int)">${r.req.int.value}</td><td class="small" style="text-align:left">${esc(r.phase.label)}</td></tr>`;
  });
  $('tab-table').innerHTML = `<div class="small">Minimum attributes per level: the highest of support capacity, main gems${S.config.includeUtility ? ', utility gems' : ''}${S.config.weapon ? ', weapon' : ''}${S.config.body ? ', body armour' : ''}.</div>` +
    `<table><thead><tr><th>Lv</th><th>Str</th><th>Dex</th><th>Int</th><th>Phase</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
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
  $('log-status').textContent = `Log: ${st.logStatus || '-'}${st.logPath ? ' (' + st.logPath + ')' : ''}`;
}

// ---- Builds panel ----
function renderBuilds() {
  $('build-list').innerHTML = BUILDS.map(b => `
    <div class="buildrow">
      <div class="bn"><div>${esc(b.name)}</div><div class="small">${b.bundled ? 'bundled' : 'imported ' + esc(b.imported || '')} · ${link('page', b.source)}</div></div>
      ${b.id === BUILD.id ? '<span class="tag core">ACTIVE</span>' : `<button data-use="${esc(b.id)}">Use</button>`}
      ${b.bundled ? '' : `<button data-del="${esc(b.id)}" title="Delete">🗑</button>`}
    </div>`).join('');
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
      <div><b>${esc(b.name)}</b></div>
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
  $('attr-table').addEventListener('change', e => { const a = e.target.dataset.attr; if (a) setAttrs({ [a]: Math.max(0, parseInt(e.target.value, 10) || 0) }); });
  $('attr-table').addEventListener('click', e => { const a = e.target.dataset.add; if (a) setAttrs({ [a]: (S.config.attrs[a] || 0) + 5 }); });
  for (const a of L.ATTRS) $('su-' + a).oninput = e => { e.target.dataset.touched = '1'; };
  $('su-ok').onclick = () => { const v = a => Math.max(0, parseInt($('su-' + a).value, 10) || 0); setAttrs({ str: v('str'), dex: v('dex'), int: v('int') }); };
  $('toast').onclick = (e) => { if (!e.target.closest('a')) $('toast').classList.add('hidden'); };
  $('btn-update').onclick = () => { if (S.config.compact) window.overlay.setConfig({ compact: false }); if (UPD.status === 'available' || UPD.status === 'ready') installUpdate(); else showPanel('settings'); };
  $('update-bar').addEventListener('click', e => { if (e.target.dataset.upd) installUpdate(); });
  $('upd-check').onclick = () => window.overlay.checkUpdate();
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
  $('imp-preview').addEventListener('click', async e => {
    if (e.target.id !== 'pv-save') return;
    const b = readPreview();
    await window.overlay.saveBuild(b);
    pendingImport = null; renderPreview();
    $('imp-status').textContent = 'Saved. The overlay now follows this build.';
    $('imp-url').value = '';
    await reloadData();
  });
}

(async function init() {
  bind();
  window.overlay.onState(s => { S = s; render(); });
  window.overlay.onUpdate(u => { UPD = u; renderUpdate(); });
  window.overlay.onLevelUp(ev => { if (BUILD) showToast(ev); });
  await reloadData();
})();
