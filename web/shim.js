// Browser version: implements window.overlay (normally provided by Electron's preload) with
// localStorage, the File System Access API for Client.txt, and a bookmarklet-based importer.
(function () {
  document.body.classList.add('web');
  const CFG = 'poe2overlay.config', UB = 'poe2overlay.builds';
  const DEFAULTS = {
    logPath: '', character: '', manualLevel: null, attrs: { str: 11, dex: 11, int: 7 }, attrsConfirmed: false,
    maxGemLevel: 20, lookahead: 5, weapon: true, body: true, weaponReduction: 0, includeUtility: false,
    compact: false, activeBuild: 'cyclone-duelist-build-leveling-starter',
  };
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
  let config = { ...DEFAULTS, ...load(CFG, {}) };
  const state = { level: null, name: null, cls: null, logPath: null, logStatus: canReadFiles() ? 'not connected: press Browse and pick Client.txt' : 'this browser cannot read Client.txt: set the level by hand (Chrome or Edge can)' };
  const listeners = { state: [], levelup: [] };
  const emit = (ch, p) => listeners[ch].forEach(f => f(p));
  const push = () => emit('state', { state, config, clickThrough: false });
  const save = () => localStorage.setItem(CFG, JSON.stringify(config));
  let gamedata = null, bundled = null;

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
    const out = { ...(await loadBundled()) };
    for (const b of Object.values(load(UB, {}))) out[b.id] = { ...b, bundled: false };
    return out;
  }

  // ---- Client.txt through the File System Access API (Chrome/Edge) ----
  let handle = null, offset = 0, partial = '', timer = null;
  function processText(text, live) {
    const lines = (partial + text).split(/\r?\n/);
    partial = lines.pop();
    for (const line of lines) {
      const ev = window.Logic.parseLine(line);
      if (!ev || ev.type !== 'level') continue;
      if (config.character && ev.name !== config.character) continue;
      const prev = state.name === ev.name ? state.level : null;
      state.level = ev.level; state.name = ev.name; state.cls = ev.cls;
      if (live) emit('levelup', { from: prev, to: ev.level, name: ev.name, cls: ev.cls });
    }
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
      `let t;try{t=JSON.stringify(await scrapePage());}catch(e){` +
      `const d='Error: '+e.message+'\\nURL: '+location.href+'\\nTabs: '+document.querySelectorAll('[role=tab]').length+'\\n\\n'+Array.from(document.querySelectorAll('h1,h2,h3')).map(h=>h.tagName+': '+h.innerText.trim()).join('\\n')+'\\n\\n'+document.body.innerText.slice(0,60000);` +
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
      const active = builds[config.activeBuild] || Object.values(builds)[0];
      return { build: active, gamedata, version: 'web', builds: Object.values(builds).map(b => ({ id: b.id, name: b.name, source: b.source, bundled: b.bundled, imported: b.imported })) };
    },
    setConfig: (patch) => {
      const restart = 'character' in patch;
      config = { ...config, ...patch }; save();
      if (restart && handle) startLog(handle); else push();
    },
    browseLog: async () => {
      if (!canReadFiles()) { alert('This browser cannot follow Client.txt. Use Chrome or Edge, or set the level by hand.'); return null; }
      try {
        const [h] = await window.showOpenFilePicker({ types: [{ description: 'Client.txt', accept: { 'text/plain': ['.txt'] } }] });
        await startLog(h);
      } catch { /* cancelled */ }
      return null;
    },
    clickThrough: () => {}, hoverBar: () => {}, showFile: () => {}, hide: () => {}, quit: () => {},
    openExternal: (url) => { try { const u = new URL(url); if (/^https?:$/.test(u.protocol)) window.open(u.toString(), '_blank', 'noopener'); } catch { /* ignore */ } },
    importBuild: importText,
    saveBuild: async (build) => {
      const id = String(build.id || 'build').replace(/[^a-z0-9-]/gi, '-').slice(0, 80);
      const all = load(UB, {}); const clean = { ...build, id }; delete clean.bundled;
      all[id] = clean; localStorage.setItem(UB, JSON.stringify(all));
      config.activeBuild = id; save(); return id;
    },
    selectBuild: async (id) => { config.activeBuild = id; save(); return true; },
    deleteBuild: async (id) => {
      const all = load(UB, {}); if (!all[id]) return false;
      delete all[id]; localStorage.setItem(UB, JSON.stringify(all));
      if (config.activeBuild === id) { config.activeBuild = DEFAULTS.activeBuild; save(); }
      return true;
    },
    checkUpdate: async () => ({}), installUpdate: async () => ({}), restartUpdate: () => {},
    onUpdate: () => {},
    onState: (cb) => { listeners.state.push(cb); setTimeout(push, 0); },
    onLevelUp: (cb) => listeners.levelup.push(cb),
  };
  document.addEventListener('DOMContentLoaded', setupImportHelp);
  if (document.readyState !== 'loading') setupImportHelp();
})();
