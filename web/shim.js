// Browser version: implements window.overlay (normally provided by Electron's preload) with
// localStorage, the File System Access API for Client.txt, and a bookmarklet-based importer.
(function () {
  document.body.classList.add('web');
  const CFG = 'poe2overlay.config', UB = 'poe2overlay.builds';
  const DEFAULTS = {
    logPath: '', character: '', manualLevel: null, attrs: { str: 11, dex: 11, int: 7 }, attrsConfirmed: false,
    maxGemLevel: 20, lookahead: 5, weapon: true, body: true, weaponReduction: 0, includeUtility: false,
    compact: false, activeBuild: null,
  };
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
  let config = { ...DEFAULTS, ...load(CFG, {}) };
  const others = new Set();
  const state = { level: null, name: null, cls: null, logPath: null, areaLevel: null, areaId: null, session: null, logStatus: canReadFiles() ? 'not connected: press Browse and pick Client.txt' : 'not loaded: press Browse and pick Client.txt (this browser reads it once; Chrome/Edge follow it live)' };
  const listeners = { state: [], levelup: [], switched: [] };
  const emit = (ch, p) => listeners[ch].forEach(f => f(p));
  const push = () => emit('state', { state, config, clickThrough: false });
  const save = () => localStorage.setItem(CFG, JSON.stringify(config));
  let gamedata = null, bundled = null;
  const errors = [];

  async function useBuild(id) {
    if (id === config.activeBuild) return;
    const b = (await allBuilds())[id];
    if (!b) return;
    const c = b && gamedata && gamedata.classes[b.class];
    config = window.Logic.switchProfile(config, id, c ? { str: c.str, dex: c.dex, int: c.int } : null);
    save(); push();
  }
  function canReadFiles() { return typeof window.showOpenFilePicker === 'function'; }

  async function loadBundled() {
    if (bundled) return bundled;
    const [gd, idx] = await Promise.all([fetch('data/gamedata.json').then(r => r.json()), fetch('builds/index.json').then(r => r.json())]);
    gamedata = gd;
    bundled = {};
    for (const f of idx) { const b = await fetch('builds/' + f).then(r => r.json()); bundled[b.id] = { ...b, bundled: true }; }
    return bundled;
  }
  async function allBuilds() {
    // Only the builds the user imported. Bundled files only add hand-written extras to the same page.
    const cur = Object.values(await loadBundled()).filter(b => b.curated);
    const norm = (u) => String(u || '').split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
    const CURATED = ['gearSlots', 'gearTips', 'bodyOptions', 'bodyHint', 'weaponSets'];
    const out = {};
    for (const b of Object.values(load(UB, {}))) {
      const base = cur.find(c => c.id === b.id || (b.source && norm(c.source) === norm(b.source)));
      const extra = base ? Object.fromEntries(CURATED.filter(k => base[k]).map(k => [k, base[k]])) : {};
      out[b.id] = { ...b, ...extra, bundled: false };
    }
    return out;
  }

  // ---- Client.txt through the File System Access API (Chrome/Edge) ----
  let handle = null, offset = 0, partial = '', timer = null;
  function processText(text, live) {
    const lines = (partial + text).split(/\r?\n/);
    partial = lines.pop();
    // Other players (party members' level-ups are in the log too) are never followed.
    for (const line of lines) { const e = window.Logic.parseLine(line); if (e && e.type === 'player') others.add(e.name); }
    for (const line of lines) {
      const ev = window.Logic.parseLine(line);
      if (!ev) continue;
      if (live) {
        if (!state.session) state.session = window.Logic.newSession(Date.now(), state.level);
        if (state.session.startLevel == null && state.level) state.session.startLevel = state.level;
        window.Logic.sessionUpdate(state.session, ev, config.character || state.name);
      }
      if (ev.type === 'area') { state.areaLevel = ev.areaLevel; state.areaId = ev.areaId; continue; }
      if (ev.type !== 'level' || others.has(ev.name)) continue;
      const other = live && window.Logic.buildForCharacter(config, ev.name);
      if (other) { useBuild(other).then(() => listeners.switched.forEach(f => f({ id: other, name: ev.name }))); }
      if (config.character && ev.name !== config.character && !other) continue;
      const prev = state.name === ev.name ? state.level : null;
      state.level = ev.level; state.name = ev.name; state.cls = ev.cls;
      if (live && !config.character) { config.character = ev.name; save(); }
      if (live) emit('levelup', { from: prev, to: ev.level, name: ev.name, cls: ev.cls });
    }
  }
  // The file handle is kept in IndexedDB so the next visit only needs one click to reconnect.
  const idb = (mode, fn) => new Promise((res, rej) => {
    const o = indexedDB.open('poe2overlay', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('kv');
    o.onsuccess = () => { const tx = o.result.transaction('kv', mode); const r = fn(tx.objectStore('kv')); tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); };
    o.onerror = () => rej(o.error);
  });
  const saveHandle = (h) => idb('readwrite', st => st.put(h, 'log')).catch(() => {});
  const loadHandle = () => idb('readonly', st => st.get('log')).catch(() => null);
  async function reconnect() {
    const h = await loadHandle();
    if (!h) return false;
    try { if ((await h.requestPermission({ mode: 'read' })) !== 'granted') return false; await startLog(h); return true; }
    catch { return false; }
  }
  // Browsers without the File System Access API (Firefox, Safari, phones): read the file once.
  function readOnce() {
    return new Promise((resolve) => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.txt,text/plain';
      inp.onchange = async () => {
        const f = inp.files && inp.files[0];
        if (!f) return resolve(false);
        partial = ''; state.level = null; state.name = null;
        processText(await f.slice(Math.max(0, f.size - 8 * 1024 * 1024)).text() + '\n', false);
        const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        state.logPath = f.name;
        state.logStatus = state.level ? `read once at ${t}: this browser can't follow the file, load it again after levelling (Chrome/Edge follow it live)` : 'no level-up found in this file';
        push(); resolve(!!state.level);
      };
      inp.click();
    });
  }
  async function pickLog() {
    if (!canReadFiles()) return readOnce();
    try {
      const [h] = await window.showOpenFilePicker({ id: 'poe2log', types: [{ description: 'Client.txt', accept: { 'text/plain': ['.txt'] } }] });
      await startLog(h); saveHandle(h); return true;
    } catch { return false; }
  }

  async function startLog(h) {
    clearInterval(timer);
    handle = h; partial = ''; state.level = null; state.name = null;
    const f = await h.getFile();
    const start = Math.max(0, f.size - 8 * 1024 * 1024);
    processText(await f.slice(start).text(), false);
    partial = ''; offset = f.size;
    state.logPath = f.name; state.logStatus = 'connected (keep this tab open)';
    push();
    timer = setInterval(poll, 1000);
  }
  async function poll() {
    try {
      const f = await handle.getFile();
      if (f.size < offset) offset = 0;
      if (f.size === offset) return;
      const text = await f.slice(offset).text();
      offset = f.size;
      processText(text, true);
      push();
    } catch (e) { state.logStatus = 'lost access to the file: press Browse again'; clearInterval(timer); push(); }
  }

  // ---- Import: the bookmarklet copies the scraped page as JSON, the user pastes it here ----
  async function importText(text) {
    let raw;
    try { raw = JSON.parse(text); } catch { return { error: 'Paste the text copied by the bookmarklet (not the page link). See the steps above.' }; }
    if (!raw || !raw.variants || !raw.variants.some(v => v.cards && v.cards.length)) return { error: 'No skill gems found in the pasted text.' };
    await loadBundled();
    return window.Importer.toBuild(raw, gamedata, window.Logic);
  }
  function bookmarklet() {
    const src = `(async()=>{` +
      `if(!/mobalytics\\.gg$/.test(location.hostname)||!/^\\/poe-2\\//.test(location.pathname)){alert('PoE2 overlay: open a Path of Exile 2 build on mobalytics.gg (the link must contain /poe-2/). Path of Exile 1 builds are not supported.');return;}` +
      `const scrapePage=${window.Importer.scrapePage.toString()};` +
      `const copy=async(x)=>{try{await navigator.clipboard.writeText(x);return true;}catch(e){const a=document.createElement('textarea');a.value=x;a.style.cssText='position:fixed;inset:10%;z-index:2147483647';document.body.appendChild(a);a.select();return false;}};` +
      `let t;try{const r=await scrapePage();if(!r.variants.some(v=>v.cards.length))throw new Error('no skill gems recognised on this page');t=JSON.stringify(r);}catch(e){` +
      `const h=Array.from(document.querySelectorAll('h2')).find(x=>/^\\s*skill gems\\s*$/i.test(x.innerText));let sec=h;while(sec&&sec.parentElement&&sec.parentElement!==document.body&&sec.parentElement.querySelectorAll('h2').length===1)sec=sec.parentElement;` +
      `const html=sec?sec.outerHTML.replace(/<(svg|path|script|style)[\\s\\S]*?<\\/\\1>/g,'').replace(/ (style|srcset|sizes|loading|decoding|fetchpriority)="[^"]*"/g,'').slice(0,120000):'(section not found)';` +
      `const d='Error: '+e.message+'\\nURL: '+location.href+'\\nTabs: '+document.querySelectorAll('[role=tab]').length+'\\n\\n'+Array.from(document.querySelectorAll('h1,h2,h3')).map(h=>h.tagName+': '+h.innerText.trim()).join('\\n')+'\\n\\nSKILL GEMS TEXT:\\n'+(sec?sec.innerText:'')+'\\n\\nSKILL GEMS HTML:\\n'+html;` +
      `const ok=await copy(d);alert('PoE2 overlay: '+e.message+(ok?'. Diagnostic info copied: paste it in a text file and send it to fix the importer.':'. Press Ctrl+C to copy the diagnostic info and send it to fix the importer.'));return;}` +
      `try{await navigator.clipboard.writeText(t);alert('Build copied. Go back to the overlay and paste it in Builds.');}` +
      `catch(e){const a=document.createElement('textarea');a.value=t;a.style.cssText='position:fixed;inset:10%;z-index:2147483647';document.body.appendChild(a);a.select();alert('Press Ctrl+C to copy the build, then paste it in the overlay.');}})()`;
    return 'javascript:' + encodeURIComponent(src);
  }
  function setupImportHelp() {
    const el = document.getElementById('web-import-help');
    el.innerHTML = 'One-time setup: drag this button to your bookmarks bar → <a id="bm" class="bm">PoE2 build → overlay</a><br>' +
      'Then: 1. open a Mobalytics PoE 2 build page; 2. click the bookmark and wait for "Build copied"; 3. come back here, paste in the box below and press Import.';
    document.getElementById('bm').setAttribute('href', bookmarklet());
    document.getElementById('bm').onclick = (e) => { e.preventDefault(); alert('Drag this button to the bookmarks bar, then click it on a Mobalytics build page.'); };
    document.getElementById('imp-url').placeholder = 'paste the copied build here';
  }

  window.overlay = {
    getData: async () => {
      const builds = await allBuilds();
      const active = builds[config.activeBuild] || Object.values(builds)[0] || null;
      return { build: active, gamedata, version: 'web', builds: Object.values(builds).map(b => ({ id: b.id, name: b.name, source: b.source, bundled: b.bundled, imported: b.imported })) };
    },
    setConfig: (patch) => {
      const restart = 'character' in patch;
      config = { ...config, ...patch }; save();
      if (restart && handle) startLog(handle); else push();
    },
    browseLog: async () => { await pickLog(); return null; },
    report: async () => [`PoE2 Build Overlay web, ${location.href}`, `Log: ${state.logStatus} · ${state.logPath || '-'} · level ${state.level || '-'}`,
      `Build: ${config.activeBuild} · imported ${Object.keys(load(UB, {})).length}`, 'Recent errors:', ...(errors.length ? errors : ['none'])].join('\n'),
    reportError: (m) => { errors.push(new Date().toISOString().slice(11, 19) + ' ' + String(m).slice(0, 500)); if (errors.length > 15) errors.shift(); },
    resetSession: () => { state.session = window.Logic.newSession(Date.now(), state.level); push(); },
    clickThrough: () => {}, hoverBar: () => {}, showFile: () => {}, hide: () => {}, quit: () => {},
    openExternal: (url) => { try { const u = new URL(url); if (/^https?:$/.test(u.protocol)) window.open(u.toString(), '_blank', 'noopener'); } catch { /* ignore */ } },
    getTree: () => fetch('data/tree.json').then(r => r.json()),
    fetchPob: async (url) => {
      let r;
      try { r = await fetch(url); } catch { throw new Error('The browser could not download the link: in PoB press Generate, then Copy, and paste the code instead.'); }
      if (!r.ok) throw new Error(`The site answered ${r.status}`);
      return r.text();
    },
    getBuild: async (id) => (await allBuilds())[id] || null,
    importBuild: importText,
    saveBuild: async (build) => {
      const id = String(build.id || 'build').replace(/[^a-z0-9-]/gi, '-').slice(0, 80);
      const all = load(UB, {}); const clean = { ...build, id }; delete clean.bundled;
      all[id] = clean; localStorage.setItem(UB, JSON.stringify(all));
      await useBuild(id); return id;
    },
    selectBuild: async (id) => { await useBuild(id); return true; },
    deleteBuild: async (id) => {
      const all = load(UB, {}); if (!all[id]) return false;
      delete all[id]; localStorage.setItem(UB, JSON.stringify(all));
      if (config.activeBuild === id) {
        const next = Object.keys(await allBuilds())[0];
        if (next) await useBuild(next); else { config.activeBuild = null; save(); push(); }
      }
      if (config.profiles && config.profiles[id]) { delete config.profiles[id]; save(); }
      return true;
    },
    checkUpdate: async () => ({}), installUpdate: async () => ({}), restartUpdate: () => {},
    onUpdate: () => {},
    onState: (cb) => { listeners.state.push(cb); setTimeout(push, 0); },
    onLevelUp: (cb) => listeners.levelup.push(cb),
    onBuildSwitched: (cb) => listeners.switched.push(cb),
  };
  const DESKTOP = 'https://github.com/Inlandhysteria/poe2-build-overlay/releases/latest';
  const LOG_HINT = 'Steam: <code>...\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt</code><br>Standalone: <code>C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt</code>';

  // First-visit guide. Shown again from Settings → Setup guide.
  function guide() {
    const steps = [
      () => `<h3>Welcome</h3>
        <p>This tool follows a Path of Exile 2 build level by level: gems and supports for your current phase, gear, a guide, and which attribute to take on Str/Dex/Int nodes.</p>
        <p>This is the <b>web version</b>: nothing to install, works on a second monitor or a phone. Want it on top of the game instead? Get the <a data-href="${DESKTOP}">Windows overlay</a> (free).</p>`,
      () => canReadFiles() ? `<h3>1. Your level</h3>
        <p>The page reads your level from the game's log file. Press the button and pick <b>Client.txt</b>:</p>
        <p class="small">${LOG_HINT}</p>
        <button id="ob-log" class="primary">Choose Client.txt</button>
        <p id="ob-log-st" class="small">${esc(state.logStatus)}</p>
        <p class="small">Keep this tab open while you play. Next time one click on "Reconnect" is enough.</p>` : `<h3>1. Your level</h3>
        <p>This browser can read the game's log only once at a time (Chrome and Edge follow it live). Load <b>Client.txt</b> now and again after levelling, or type your level.</p>
        <p class="small">${LOG_HINT}</p>
        <button id="ob-log" class="primary">Load Client.txt</button>
        <p id="ob-log-st" class="small">${esc(state.logStatus)}</p>
        <label>Level <input id="ob-lvl" type="number" min="1" max="100" value="${config.manualLevel || 1}"></label>`,
      () => `<h3>2. Your build</h3>
        <p>The <b>Cyclone / Charged Slash Duelist</b> build is included and already selected.</p>
        <p>To follow another <b>Path of Exile 2</b> build from Mobalytics:</p>
        <ol class="small"><li>Drag this button to your bookmarks bar: <a class="bm" href="${bookmarklet()}" onclick="return false">PoE2 build → overlay</a> (Ctrl+Shift+B shows the bar).</li>
        <li>Open the build page on mobalytics.gg and click the bookmark.</li>
        <li>Come back here: <b>Builds</b> → paste → Import → Save.</li></ol>`,
      () => `<h3>3. Your attributes</h3>
        <p>Last step: in the yellow card enter your Strength, Dexterity and Intelligence from the character sheet (<b>C</b> in game).</p>
        <p>After that, press <b>+5</b> every time you allocate an attribute node. The big word at the top tells you which one to pick next.</p>`,
    ];
    let i = 0;
    const box = document.createElement('div');
    box.id = 'onboard';
    document.body.appendChild(box);
    const show = () => {
      box.innerHTML = `<div class="ob-card">${steps[i]()}
        <div class="ob-nav"><span class="small">${i + 1} / ${steps.length}</span>
        <span><button id="ob-skip">Skip</button> ${i ? '<button id="ob-back">Back</button>' : ''} <button id="ob-next" class="ob-main">${i === steps.length - 1 ? 'Done' : 'Next'}</button></span></div></div>`;
      const q = (id) => box.querySelector('#' + id);
      const close = () => { localStorage.setItem('poe2overlay.onboarded', '1'); box.remove(); };
      q('ob-skip').onclick = close;
      if (q('ob-back')) q('ob-back').onclick = () => { i--; show(); };
      q('ob-next').onclick = () => {
        if (q('ob-lvl') && !state.level) window.overlay.setConfig({ manualLevel: Math.min(100, Math.max(1, parseInt(q('ob-lvl').value, 10) || 1)) });
        if (i === steps.length - 1) close(); else { i++; show(); }
      };
      if (q('ob-log')) q('ob-log').onclick = async () => { await pickLog(); q('ob-log-st').textContent = state.logStatus + (state.level ? ` · level ${state.level}${state.name ? ' (' + state.name + ')' : ''}` : ''); };
      box.querySelectorAll('a[data-href]').forEach(a => a.onclick = (e) => { e.preventDefault(); window.overlay.openExternal(a.dataset.href); });
    };
    show();
  }
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  async function webInit() {
    setupImportHelp();
    const set = document.getElementById('settings');
    const extra = document.createElement('div');
    extra.innerHTML = `<div class="row"><button id="web-guide">Setup guide</button><button id="web-desktop">Windows overlay</button></div>`;
    set.insertBefore(extra, set.lastElementChild);
    document.getElementById('web-guide').onclick = () => { document.getElementById('settings').classList.add('hidden'); document.body.classList.remove('panel-open'); guide(); };
    document.getElementById('web-desktop').onclick = () => window.overlay.openExternal(DESKTOP);
    // Reconnect bar for a log chosen on a previous visit.
    if (canReadFiles() && await loadHandle()) {
      const bar = document.createElement('div');
      bar.id = 'reconnect';
      bar.innerHTML = '<span>Follow your level again from Client.txt?</span><button>Reconnect</button>';
      document.getElementById('body').prepend(bar);
      bar.querySelector('button').onclick = async () => { if (await reconnect() || await pickLog()) bar.remove(); };
    }
    if (!localStorage.getItem('poe2overlay.onboarded')) guide();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', webInit); else webInit();
})();
