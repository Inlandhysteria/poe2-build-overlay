// Main process: always-on-top overlay window, Client.txt reader, build library and Mobalytics importer.
const { app, BrowserWindow, globalShortcut, ipcMain, dialog, screen, shell, Tray, Menu, nativeImage, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const Logic = require('./logic');
const Importer = require('./importer');
const Updater = require('./updater');

const ROOT = path.join(__dirname, '..');
const USER = () => app.getPath('userData');
const CONFIG_PATH = () => path.join(USER(), 'config.json');
const USER_BUILDS = () => path.join(USER(), 'builds');
const BAR_HEIGHT = 34;
const DEFAULTS = {
  logPath: '',
  character: '',
  manualLevel: null,
  attrs: { str: 11, dex: 11, int: 7 },
  attrsConfirmed: false,
  maxGemLevel: 20,
  lookahead: 5,
  weapon: true,
  body: true,
  weaponReduction: 0,
  includeUtility: false,
  opacity: 0.92,
  bounds: null,
  normalHeight: 640,
  compact: false,
  activeBuild: null,
};

// Only one copy at a time: starting it again shows the running one.
const firstInstance = app.requestSingleInstanceLock();
if (!firstInstance) app.quit();
app.on('second-instance', () => { if (win) { win.showInactive(); win.setAlwaysOnTop(true, 'screen-saver'); } });

const recentErrors = [];
function noteError(where, e) {
  recentErrors.push(`${new Date().toISOString().slice(11, 19)} ${where}: ${(e && (e.stack || e.message)) || e}`.slice(0, 600));
  if (recentErrors.length > 15) recentErrors.shift();
}
process.on('uncaughtException', (e) => { noteError('main', e); console.error(e); });

let config = loadConfig();
let win = null;
let clickThrough = false;
const state = { others: new Set(), level: null, name: null, cls: null, areaLevel: null, areaId: null, logPath: null, logStatus: 'not found', session: null };
state.session = Logic.newSession(Date.now(), null);
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const updater = Updater.create({ version: VERSION, onChange: (u) => send('update', u) });
const gamedata = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'gamedata.json'), 'utf8'));

function loadConfig() {
  try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(CONFIG_PATH(), 'utf8')) }; }
  catch { return { ...DEFAULTS }; }
}
function saveConfig() {
  try { fs.mkdirSync(USER(), { recursive: true }); fs.writeFileSync(CONFIG_PATH(), JSON.stringify(config, null, 2)); }
  catch (e) { console.error('config', e); }
}

// ---- Build library: only the builds the user imported. The files in builds/ are not builds to use:
// they hold hand-written extras (gear priorities, weapon sets, body options) that are added to an
// imported build with the same page link.
let buildsCache = null, curatedCache = null;
const CURATED_KEYS = ['gearSlots', 'gearTips', 'bodyOptions', 'bodyHint', 'weaponSets'];
const normUrl = (u) => String(u || '').split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
function readDir(dir) {
  const out = {};
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.json')); } catch { return out; }
  for (const f of files) {
    try { const b = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (b && b.id && b.phases) out[b.id] = { ...b, file: path.join(dir, f) }; }
    catch (e) { console.error('build', f, e.message); }
  }
  return out;
}
function curatedFor(b) {
  if (!curatedCache) curatedCache = Object.values(readDir(path.join(ROOT, 'builds'))).filter(x => x.curated);
  return curatedCache.find(c => c.id === b.id || (b.source && normUrl(c.source) === normUrl(b.source))) || null;
}
function readBuilds() {
  if (buildsCache) return buildsCache;
  const out = readDir(USER_BUILDS());
  for (const b of Object.values(out)) {
    b.bundled = false;
    const c = curatedFor(b);
    if (c) for (const k of CURATED_KEYS) if (c[k]) b[k] = c[k];
  }
  buildsCache = out;
  return out;
}
function activeBuild(builds) {
  return builds[config.activeBuild] || Object.values(builds)[0] || null;
}

// ---- Finding Client.txt (Steam, extra Steam libraries, standalone client) ----
// ---- Finding Client.txt by itself ----
// Looks in: the folder of the running game, Steam libraries (Steam path from the registry too),
// standalone installs on every drive. The path found is saved, so the next start is instant.
const { execFile } = require('child_process');
const run = (cmd, args) => new Promise((res) => execFile(cmd, args, { windowsHide: true, timeout: 5000 }, (err, out) => res(err ? '' : String(out))));
async function steamRoots() {
  const roots = new Set(['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam']);
  const reg = await run('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath']);
  const m = /SteamPath\s+REG_SZ\s+(.+)/i.exec(reg);
  if (m) roots.add(path.normalize(m[1].trim()));
  return [...roots];
}
async function runningGameDirs() {
  // Path of the running game's .exe (process list only, the game itself is never touched).
  const out = await run('powershell', ['-NoProfile', '-Command', "Get-Process | Where-Object { $_.ProcessName -like 'PathOfExile*' } | ForEach-Object { $_.Path }"]);
  return out.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(p => path.dirname(p));
}
async function candidateLogPaths() {
  if (process.platform !== 'win32') return [];
  const out = [];
  for (const dir of await runningGameDirs()) out.push(path.join(dir, 'logs', 'Client.txt'));
  const libs = new Set(await steamRoots());
  for (const root of [...libs]) {
    try {
      const vdf = fs.readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libs.add(m[1].replace(/\\\\/g, '\\'));
    } catch { /* no library file */ }
  }
  for (const lib of libs) out.push(path.join(lib, 'steamapps', 'common', 'Path of Exile 2', 'logs', 'Client.txt'));
  for (const d of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    if (!fs.existsSync(d + ':\\')) continue;
    for (const rel of ['SteamLibrary\\steamapps\\common\\Path of Exile 2', 'Steam\\steamapps\\common\\Path of Exile 2', 'Program Files (x86)\\Steam\\steamapps\\common\\Path of Exile 2',
      'Program Files (x86)\\Grinding Gear Games\\Path of Exile 2', 'Program Files\\Grinding Gear Games\\Path of Exile 2', 'Grinding Gear Games\\Path of Exile 2',
      'Games\\Path of Exile 2', 'Epic Games\\PathOfExile2', 'Program Files\\Epic Games\\PathOfExile2', 'Path of Exile 2']) out.push(`${d}:\\${rel}\\logs\\Client.txt`);
  }
  return out;
}
async function findLogPath() {
  if (config.logPath && fs.existsSync(config.logPath)) return config.logPath;
  const found = (await candidateLogPaths()).find(p => { try { return fs.existsSync(p); } catch { return false; } }) || null;
  if (found && found !== config.logPath) { config.logPath = found; saveConfig(); }
  return found;
}

// ---- Incremental log reading ----
let watcher = { path: null, offset: 0, timer: null, partial: '' };
function baseAttrsOf(id) {
  const b = readBuilds()[id];
  const c = b && gamedata.classes[b.class];
  return c ? { str: c.str, dex: c.dex, int: c.int } : null;
}
function useBuild(id) {
  if (id === config.activeBuild || !readBuilds()[id]) return;
  config = Logic.switchProfile(config, id, baseAttrsOf(id));
  saveConfig();
}
function handleEvent(ev, live) {
  if (live) {
    if (state.session.startLevel == null && state.level) state.session.startLevel = state.level;
    Logic.sessionUpdate(state.session, ev, config.character || state.name);
  }
  if (ev.type === 'player') { state.others.add(ev.name); return; }
  if (ev.type === 'level') {
    // Party members' level-ups are in the log too: a name seen joining or leaving the area is
    // another player and is never followed.
    if (state.others.has(ev.name)) return;
    // A character linked to another build levelled up: switch to that build.
    const other = live && Logic.buildForCharacter(config, ev.name);
    if (other && readBuilds()[other]) { useBuild(other); send('build-switched', { id: other, name: ev.name }); }
    if (config.character && ev.name !== config.character) return;
    // The first character seen live is yours: remember it, so another player is never picked up later.
    if (live && !config.character) { config.character = ev.name; saveConfig(); }
    const prev = state.name === ev.name ? state.level : null;
    state.level = ev.level; state.name = ev.name; state.cls = ev.cls;
    if (live) send('levelup', { from: prev, to: ev.level, name: ev.name, cls: ev.cls });
  } else if (ev.type === 'area') {
    state.areaLevel = ev.areaLevel; state.areaId = ev.areaId;
  }
}
function processText(text, live) {
  const lines = (watcher.partial + text).split(/\r?\n/);
  watcher.partial = lines.pop();
  for (const line of lines) { const ev = Logic.parseLine(line); if (ev) handleEvent(ev, live); }
}
let watchToken = 0;
async function startWatcher() {
  stopWatcher();
  const token = ++watchToken;
  const p = await findLogPath();
  if (token !== watchToken) return;
  state.logPath = p;
  if (!p) {
    state.logStatus = 'Client.txt not found yet: start the game and it is found by itself, or set it in Settings';
    pushState();
    // Try again: once the game runs, its folder is found from the process list.
    setTimeout(() => { if (token === watchToken && !state.logPath) startWatcher(); }, 20000);
    return;
  }
  state.logStatus = 'reading…'; pushState();
  try {
    // Only the tail (the log can be several GB), read without blocking the window.
    const size = (await fs.promises.stat(p)).size;
    const start = Math.max(0, size - 8 * 1024 * 1024);
    const fh = await fs.promises.open(p, 'r');
    const buf = Buffer.alloc(size - start);
    try { await fh.read(buf, 0, buf.length, start); } finally { await fh.close(); }
    if (token !== watchToken) return; // restarted meanwhile
    watcher.path = p;
    const text = buf.toString('utf8');
    // Other players first (their join/leave lines can come after their level-ups), then the history.
    for (const line of text.split(/\r?\n/)) { const ev = Logic.parseLine(line); if (ev && ev.type === 'player') state.others.add(ev.name); }
    processText(text, false);
    if (!config.character && state.name) { config.character = state.name; saveConfig(); }
    watcher.partial = '';
    watcher.offset = size;
    state.logStatus = 'connected';
  } catch (e) { if (token !== watchToken) return; state.logStatus = 'log read error: ' + e.message; noteError('log', e); }
  watcher.path = p;
  watcher.timer = setInterval(pollLog, 750);
  pushState();
}
function pollLog() {
  try {
    const size = fs.statSync(watcher.path).size;
    if (size < watcher.offset) watcher.offset = 0;
    if (size === watcher.offset) return;
    const fd = fs.openSync(watcher.path, 'r');
    const buf = Buffer.alloc(size - watcher.offset);
    fs.readSync(fd, buf, 0, buf.length, watcher.offset);
    fs.closeSync(fd);
    watcher.offset = size;
    processText(buf.toString('utf8'), true);
    pushState();
  } catch (e) { state.logStatus = 'log read error: ' + e.message; pushState(); }
}
function stopWatcher() { if (watcher.timer) clearInterval(watcher.timer); watcher = { path: null, offset: 0, timer: null, partial: '' }; }

// ---- Window ----
function send(ch, payload) { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); }
function pushState() { send('state', { state, config, clickThrough }); }

function applyCompact() {
  if (!win) return;
  const b = win.getBounds();
  if (config.compact) {
    if (b.height > BAR_HEIGHT + 20) config.normalHeight = b.height;
    win.setMinimumSize(240, BAR_HEIGHT);
    win.setBounds({ ...b, height: BAR_HEIGHT });
  } else {
    win.setMinimumSize(300, 160);
    win.setBounds({ ...b, height: Math.max(300, config.normalHeight || 640) });
  }
  saveConfig();
}

function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  const b = config.bounds || { width: 400, height: 640, x: wa.x + wa.width - 420, y: wa.y + 80 };
  win = new BrowserWindow({
    ...b,
    minWidth: 240, minHeight: BAR_HEIGHT,
    frame: false, transparent: true, resizable: true,
    alwaysOnTop: true, fullscreenable: false, hasShadow: false,
    title: 'PoE2 Build Overlay',
    icon: path.join(__dirname, 'icon-256.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver'); // stays above the game in borderless windowed mode
  win.setVisibleOnAllWorkspaces(true);
  win.setOpacity(config.opacity);
  win.loadFile(path.join(__dirname, 'index.html'));
  const saveBounds = () => {
    const nb = win.getBounds();
    config.bounds = nb;
    if (!config.compact && nb.height > BAR_HEIGHT + 20) config.normalHeight = nb.height;
    saveConfig();
  };
  win.on('moved', saveBounds); win.on('resized', saveBounds);
  win.webContents.on('did-finish-load', () => { applyCompact(); pushState(); updater.markGood(); send('update', updater.state()); });
  // Links open in the normal browser, never inside the overlay.
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); openExternal(url); } });
}

function openExternal(url) {
  try { const u = new URL(url); if (u.protocol === 'https:' || u.protocol === 'http:') shell.openExternal(u.toString()); } catch { /* ignore */ }
}

// Click-through: clicks pass to the game, except over the title bar (the renderer reports hover).
function setClickThrough(on) {
  clickThrough = on;
  win.setIgnoreMouseEvents(on, { forward: true });
  pushState();
}

app.whenReady().then(() => {
  if (!firstInstance) return;
  createWindow();
  startWatcher();
  globalShortcut.register('CommandOrControl+Shift+O', toggleVisible);
  createTray();
  globalShortcut.register('CommandOrControl+Shift+L', () => setClickThrough(!clickThrough));
  // Look for updates shortly after start, then every 6 hours.
  setTimeout(() => updater.check(false), 8000);
  setInterval(() => updater.check(false), 30 * 60 * 1000);
  globalShortcut.register('CommandOrControl+Shift+K', () => { config.compact = !config.compact; applyCompact(); pushState(); });
  startClipboardWatch();
  startForegroundWatch();
});

// Item check: when the game copies an item (Ctrl+C over it), the text lands in the clipboard.
// The overlay only reads it; it never presses keys for you.
let lastClip = '';
// Electron 45: clipboard.readText() returns a Promise.
const readClip = async () => { try { return String((await clipboard.readText()) || ''); } catch { return null; } };
async function startClipboardWatch() {
  lastClip = (await readClip()) || '';
  let busy = false;
  setInterval(async () => {
    if (busy || config.itemCheck === false || !win) return;
    busy = true;
    try {
      const t = await readClip();
      if (t === null || t === lastClip) return;
      lastClip = t;
      if (!/^Item Class:/i.test(t.trimStart())) return;
      if (config.compact) { config.compact = false; applyCompact(); }
      if (!win.isVisible()) win.showInactive();
      send('item', t);
      pushState();
    } finally { busy = false; }
  }, 400);
}
app.on('will-quit', () => { globalShortcut.unregisterAll(); stopForegroundWatch(); });


function toggleVisible() {
  if (!win) return;
  if (win.isVisible()) { userHidden = true; win.hide(); } else { userHidden = false; manualShowUntil = Date.now() + 5000; win.showInactive(); win.setAlwaysOnTop(true, 'screen-saver'); updater.checkSoon(); }
}

// ---- Hide when the game is not in front (Windows) ----
// A small PowerShell loop prints the process that owns the foreground window when it changes.
// It only asks Windows which window is in front; the game is never touched.
let userHidden = false, manualShowUntil = 0, fgProc = null, fgHideTimer = null, fgState = 'off';
const FG_SCRIPT = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public class FG { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); }
"@
$last = ''
while ($true) {
  $p = 0; [void][FG]::GetWindowThreadProcessId([FG]::GetForegroundWindow(), [ref]$p)
  $n = ''; try { $n = (Get-Process -Id $p -ErrorAction Stop).ProcessName } catch {}
  $s = "$p $n"
  if ($s -ne $last) { [Console]::Out.WriteLine($s); [Console]::Out.Flush(); $last = $s }
  Start-Sleep -Milliseconds 400
}`;
function onForeground(pid, name) {
  if (!win || !config.hideWhenUnfocused) return;
  const isGame = /^PathOfExile/i.test(name);
  const isUs = pid === process.pid || /^PoE2 Build Overlay$|^electron$/i.test(name);
  clearTimeout(fgHideTimer);
  if (isGame) { if (!userHidden && !win.isVisible()) { win.showInactive(); win.setAlwaysOnTop(true, 'screen-saver'); } }
  else if (!isUs && pid) fgHideTimer = setTimeout(() => { if (win && win.isVisible() && Date.now() > manualShowUntil) win.hide(); }, 700);
}
function startForegroundWatch() {
  stopForegroundWatch();
  if (process.platform !== 'win32' || !config.hideWhenUnfocused) { fgState = 'off'; return; }
  const { spawn } = require('child_process');
  const enc = Buffer.from(FG_SCRIPT, 'utf16le').toString('base64');
  try {
    fgProc = spawn('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) { noteError('foreground', e); fgState = 'failed'; return; }
  fgState = 'on';
  let buf = '';
  fgProc.stdout.on('data', (d) => {
    buf += d.toString();
    const lines = buf.split(/\r?\n/); buf = lines.pop();
    for (const l of lines) { const m = /^(\d+)\s*(.*)$/.exec(l.trim()); if (m) onForeground(+m[1], m[2]); }
  });
  fgProc.on('error', (e) => { noteError('foreground', e); fgState = 'failed'; });
  fgProc.on('exit', () => { fgProc = null; if (fgState === 'on') fgState = 'stopped'; });
}
function stopForegroundWatch() {
  clearTimeout(fgHideTimer);
  if (fgProc) { const p = fgProc; fgProc = null; fgState = 'off'; try { p.kill(); } catch { /* gone */ } }
}

// Tray icon: the overlay is always reachable (and closable) even while hidden.
let tray = null;
function createTray() {
  // PNG: Windows can't draw SVG tray icons (it showed an empty square).
  let img = nativeImage.createFromPath(path.join(__dirname, 'icon.png'));
  if (img.isEmpty()) img = nativeImage.createFromPath(process.execPath);
  try {
    tray = new Tray(img);
  } catch (e) { console.error('tray', e.message); return; }
  tray.setToolTip('PoE2 Build Overlay');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show / hide (Ctrl+Shift+O)', click: toggleVisible },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
  tray.on('click', toggleVisible);
}
app.on('window-all-closed', () => app.quit());

ipcMain.handle('get-data', () => {
  const builds = readBuilds();
  const active = activeBuild(builds);
  return {
    build: active, gamedata, version: VERSION,
    builds: Object.values(builds).map(b => ({ id: b.id, name: b.name, source: b.source, bundled: b.bundled, imported: b.imported })),
  };
});
ipcMain.on('set-config', (_e, patch) => {
  const restart = 'logPath' in patch || 'character' in patch;
  const compactChanged = 'compact' in patch && patch.compact !== config.compact;
  config = { ...config, ...patch };
  if ('opacity' in patch && win) win.setOpacity(config.opacity);
  saveConfig();
  if (compactChanged) applyCompact();
  if ('hideWhenUnfocused' in patch) { startForegroundWatch(); if (!config.hideWhenUnfocused && win && !userHidden) win.showInactive(); }
  if (restart) { state.level = null; state.name = null; startWatcher(); } else pushState();
});
ipcMain.on('hover-bar', (_e, over) => { if (clickThrough && win) win.setIgnoreMouseEvents(!over, { forward: true }); });
ipcMain.handle('browse-log', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Select Path of Exile 2 Client.txt', filters: [{ name: 'Client.txt', extensions: ['txt'] }], properties: ['openFile'] });
  return r.canceled ? null : r.filePaths[0] || null;
});
ipcMain.on('click-through', (_e, on) => setClickThrough(on));
ipcMain.on('open-external', (_e, url) => openExternal(url));
ipcMain.on('hide', () => { userHidden = true; if (win) win.hide(); });
ipcMain.on('quit', () => app.quit());

// ---- Builds ----
ipcMain.handle('save-file', async (_e, name, text) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), String(name).replace(/[\\/:*?"<>|]/g, '')), filters: [{ name: 'Build file', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return null;
  await fs.promises.writeFile(r.filePath, String(text));
  return r.filePath;
});
let treeCache = null;
ipcMain.handle('get-tree', () => treeCache || (treeCache = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'tree.json'), 'utf8'))));
// PoB links: download the raw code from the sites PoB itself supports (no other host).
ipcMain.handle('fetch-pob', async (_e, url) => {
  const u = new URL(String(url));
  if (u.protocol !== 'https:' || !['pobb.in', 'poe.ninja', 'api.pob.codes', 'maxroll.gg'].includes(u.hostname)) throw new Error('Unsupported site');
  const { net } = require('electron');
  const r = await net.fetch(u.toString(), { headers: { 'User-Agent': 'PoE2-Build-Overlay' } });
  if (!r.ok) throw new Error(`The site answered ${r.status}`);
  return (await r.text()).slice(0, 2_000_000);
});
ipcMain.handle('get-build', (_e, id) => readBuilds()[id] || null);
ipcMain.handle('select-build', (_e, id) => { useBuild(id); pushState(); return true; });
ipcMain.handle('save-build', (_e, build) => {
  fs.mkdirSync(USER_BUILDS(), { recursive: true });
  const id = String(build.id || 'build').replace(/[^a-z0-9-]/gi, '-').slice(0, 80);
  const clean = { ...build, id };
  delete clean.bundled; delete clean.file;
  fs.writeFileSync(path.join(USER_BUILDS(), id + '.json'), JSON.stringify(clean, null, 1));
  buildsCache = null;
  useBuild(id); pushState();
  return id;
});
ipcMain.handle('delete-build', (_e, id) => {
  const b = readBuilds()[id];
  if (!b || b.bundled) return false;
  fs.unlinkSync(b.file);
  buildsCache = null;
  if (config.activeBuild === id) {
    const next = Object.keys(readBuilds())[0];
    if (next) useBuild(next); else { config.activeBuild = null; saveConfig(); }
  }
  if (config.profiles && config.profiles[id]) { delete config.profiles[id]; saveConfig(); }
  pushState();
  return true;
});

let importing = null;
ipcMain.handle('import-build', async (_e, url) => {
  let u;
  try { u = new URL(String(url).trim()); } catch { return { error: 'That is not a valid link.' }; }
  if (!/(^|\.)mobalytics\.gg$/.test(u.hostname) || !/^\/poe-2\/.*builds?\//.test(u.pathname)) {
    return { error: 'Paste a Mobalytics PoE 2 build link (https://mobalytics.gg/poe-2/builds/... or a profile build).' };
  }
  if (importing) return { error: 'An import is already running.' };
  // The page is shown while importing: you can accept a cookie banner if one appears.
  importing = new BrowserWindow({
    width: 1200, height: 900, title: 'Importing build… (closes by itself)', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const w = importing;
  try {
    await w.loadURL(u.origin + u.pathname);
    const raw = await Promise.race([
      w.webContents.executeJavaScript(`(${Importer.scrapePage.toString()})()`, true),
      new Promise((_r, rej) => setTimeout(() => rej(new Error('Timed out after 120 seconds')), 120000)),
    ]);
    if (!raw.variants || !raw.variants.length || !raw.variants.some(v => v.cards.length)) throw new Error('No skill gems found on the page');
    const res = Importer.toBuild(raw, gamedata, Logic);
    return { ...res, log: raw.log };
  } catch (e) {
    let dump = '';
    try {
      dump = await w.webContents.executeJavaScript(`(() => {
        const h = Array.from(document.querySelectorAll('h1,h2')).map(x => x.tagName + ': ' + x.innerText.trim()).join('\\n');
        return 'URL: ' + location.href + '\\nTabs: ' + document.querySelectorAll('[role=tab]').length +
          '\\nButtons: ' + document.querySelectorAll('[role=button],button').length + '\\n\\n' + h + '\\n\\n' + document.body.innerText.slice(0, 150000);
      })()`, true);
    } catch { /* page gone */ }
    const file = path.join(USER(), 'import-debug.txt');
    try { fs.writeFileSync(file, `Error: ${e.message}\n\n${dump}`); } catch { /* ignore */ }
    return { error: `Import failed: ${e.message}`, debugFile: file };
  } finally {
    importing = null;
    if (!w.isDestroyed()) w.close();
  }
});
ipcMain.handle('update-check', () => updater.check(true));
ipcMain.handle('update-install', () => updater.install());
ipcMain.on('update-restart', () => updater.restart());
ipcMain.on('renderer-error', (_e, msg) => noteError('window', msg));
ipcMain.handle('report', () => {
  const b = activeBuild(readBuilds()) || {};
  const redact = (x) => String(x || '').replace(/(Users[\\/])[^\\/]+/gi, '$1<user>');
  return [
    `PoE2 Build Overlay ${VERSION} (bundled ${(global.overlayBoot || {}).bundledVersion || '?'}), Electron ${process.versions.electron}, ${process.platform} ${require('os').release()}`,
    `Log: ${state.logStatus} · ${redact(state.logPath)} · level ${state.level || '-'} · area ${state.areaLevel || '-'}`,
    `Build: ${b.name || '-'} (${b.id || '-'}, ${b.bundled ? 'bundled' : 'imported'}) · ${Object.keys(readBuilds()).length} builds`,
    `Settings: maxGem ${config.maxGemLevel}, look-ahead ${config.lookahead}, weapon ${config.weapon}, body ${config.body}, utility ${config.includeUtility}, reduction ${config.weaponReduction}%, compact ${config.compact}, item check ${config.itemCheck !== false}, hide when unfocused ${!!config.hideWhenUnfocused} (${fgState})`,
    `Update: ${JSON.stringify(updater.state())}`,
    'Recent errors:', ...(recentErrors.length ? recentErrors : ['none']),
  ].join('\n');
});
ipcMain.on('reset-session', () => { state.session = Logic.newSession(Date.now(), state.level); pushState(); });
ipcMain.on('show-file', (_e, p) => { if (p) shell.showItemInFolder(p); });

// Development only: OVERLAY_SNAPSHOT=<dir> saves screenshots of the window, then quits.
if (process.env.OVERLAY_SNAPSHOT) {
  app.whenReady().then(() => {
    const dir = process.env.OVERLAY_SNAPSHOT;
    const shot = async (name) => { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(dir, name), img.toPNG()); };
    const steps = JSON.parse(process.env.OVERLAY_STEPS || '[]');
    let t = 2500;
    for (const s of steps) {
      setTimeout(async () => {
        if (s.js) await win.webContents.executeJavaScript(s.js, true).catch(e => console.error('step', e.message));
        if (s.log) fs.appendFileSync(watcher.path, s.log + '\n');
        if (s.shot) await shot(s.shot);
      }, t);
      t += s.wait || 1200;
    }
    setTimeout(() => app.quit(), t + 500);
  });
}
