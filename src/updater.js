// Code updates from GitHub releases. A release carries update.json + app-<version>.asar (only the
// overlay's own code and data, a few hundred KB). The Electron runtime is not updated this way: when
// a release needs a newer runtime (minElectron), the user is pointed to the full zip instead.
const { app, net } = require('electron');
const fs = require('original-fs');
const path = require('path');
const crypto = require('crypto');

const REPO = 'Inlandhysteria/poe2-build-overlay';
// OVERLAY_UPDATE_BASE is for local testing only.
const BASE = process.env.OVERLAY_UPDATE_BASE || `https://github.com/${REPO}/releases`;
const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;

function boot() {
  return global.overlayBoot || { bundledVersion: null, updatesDir: path.join(app.getPath('userData'), 'updates'), cmp: simpleCmp, failedVersion: null, running: 'bundled' };
}
function simpleCmp(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return Math.sign(d); }
  return 0;
}

function create({ version, onChange }) {
  const b = boot();
  const st = { status: 'idle', current: version, latest: null, notes: '', error: '', page: RELEASES_PAGE, failedVersion: b.failedVersion };
  const set = (patch) => { Object.assign(st, patch); onChange({ ...st }); };
  let info = null;

  async function fetchOk(url) {
    const r = await net.fetch(url, { cache: 'no-store', headers: { 'User-Agent': 'poe2-build-overlay' } });
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url.split('/').slice(-2).join('/')}`);
    return r;
  }

  // "releases/latest" is cached by GitHub's servers for several minutes after a release, so a new
  // version often showed up late. Ask the API which release is the newest (always fresh), then read
  // that release's update.json; if the API is unavailable (rate limit), fall back to the old link.
  async function fetchInfo() {
    if (!process.env.OVERLAY_UPDATE_BASE) {
      try {
        const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store', headers: { 'User-Agent': 'poe2-build-overlay', Accept: 'application/vnd.github+json' } });
        if (r.ok) {
          const tag = (await r.json()).tag_name;
          if (/^v[\d.]+$/.test(tag || '')) return await (await fetchOk(`${BASE}/download/${tag}/update.json`)).json();
        }
      } catch { /* fall back below */ }
    }
    return await (await fetchOk(`${BASE}/latest/download/update.json?t=${Date.now()}`)).json();
  }
  let lastCheck = 0;
  // Automatic checks: at most once every 10 minutes (used when the window is shown again).
  function checkSoon() { if (Date.now() - lastCheck > 10 * 60 * 1000) check(false); }

  async function check(manual) {
    lastCheck = Date.now();
    if (st.status === 'downloading' || st.status === 'ready') return st;
    set({ status: 'checking', error: '' });
    try {
      info = await fetchInfo();
      if (!info || !info.version || !info.asar || !/^[a-f0-9]{64}$/.test(info.sha256 || '')) throw new Error('bad update.json');
      if (b.cmp(info.version, version) <= 0) return set({ status: 'none', latest: info.version }), st;
      const needMajor = parseInt(info.minElectron || '0', 10);
      const haveMajor = parseInt(process.versions.electron, 10);
      if (needMajor > haveMajor || info.version === b.failedVersion) {
        return set({ status: 'full', latest: info.version, notes: info.notes || '' }), st;
      }
      set({ status: 'available', latest: info.version, notes: info.notes || '' });
    } catch (e) {
      set({ status: manual ? 'error' : 'idle', error: e.message });
    }
    return st;
  }

  async function install() {
    if (!info || st.status !== 'available') return st;
    set({ status: 'downloading', error: '' });
    try {
      const url = `${BASE}/download/v${info.version}/${encodeURIComponent(info.asar)}`;
      const buf = Buffer.from(await (await fetchOk(url)).arrayBuffer());
      const sha = crypto.createHash('sha256').update(buf).digest('hex');
      if (sha !== info.sha256) throw new Error('download corrupted (checksum mismatch)');
      const dir = b.updatesDir;
      fs.mkdirSync(dir, { recursive: true });
      const file = `app-${info.version}.asar`;
      fs.writeFileSync(path.join(dir, file + '.tmp'), buf);
      fs.renameSync(path.join(dir, file + '.tmp'), path.join(dir, file));
      fs.writeFileSync(path.join(dir, 'current.json'), JSON.stringify({ version: info.version, file, tries: 0 }));
      // Old downloads (the running one may be locked on Windows: ignore errors).
      for (const f of fs.readdirSync(dir)) if (/^app-.*\.asar(\.tmp)?$/.test(f) && f !== file) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* in use */ } }
      set({ status: 'ready' });
    } catch (e) {
      set({ status: 'available', error: 'Update failed: ' + e.message });
    }
    return st;
  }

  function restart() { app.relaunch(); app.exit(0); }

  // Called once the window has loaded: this version starts fine, reset the failure counter.
  function markGood() {
    try {
      const f = path.join(b.updatesDir, 'current.json');
      const cur = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (cur.version === version && cur.tries) fs.writeFileSync(f, JSON.stringify({ ...cur, tries: 0 }));
    } catch { /* no update installed */ }
  }

  return { checkSoon, state: () => ({ ...st }), check, install, restart, markGood };
}

module.exports = { create, RELEASES_PAGE };
