// Entry point. Starts the newest code: either the code bundled with the program, or a code update
// downloaded into %APPDATA%/PoE2 Build Overlay/updates (see src/updater.js).
// If a downloaded version fails to start 3 times in a row, it falls back to the bundled code.
const { app } = require('electron');
const fs = require('original-fs'); // plain fs: never treat .asar files as folders here
const path = require('path');

const bundledVersion = require('./package.json').version;
const dir = path.join(app.getPath('userData'), 'updates');
const curFile = path.join(dir, 'current.json');
const MAX_TRIES = 3;

function cmp(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return Math.sign(d); }
  return 0;
}
function readCur() { try { return JSON.parse(fs.readFileSync(curFile, 'utf8')); } catch { return null; } }
function writeCur(c) { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(curFile, JSON.stringify(c)); } catch { /* ignore */ } }

global.overlayBoot = { bundledVersion, updatesDir: dir, cmp, failedVersion: null, running: 'bundled' };
const cur = readCur();
let started = false;
if (cur && cur.file && !cur.failed && cmp(cur.version, bundledVersion) > 0) {
  const asar = path.join(dir, path.basename(cur.file));
  if ((cur.tries || 0) >= MAX_TRIES) {
    writeCur({ ...cur, failed: true });
    global.overlayBoot.failedVersion = cur.version;
  } else if (fs.existsSync(asar)) {
    writeCur({ ...cur, tries: (cur.tries || 0) + 1 });
    try {
      global.overlayBoot.running = cur.version;
      require(path.join(asar, 'src', 'main.js'));
      started = true;
    } catch (e) {
      console.error('update failed to load', e);
      writeCur({ ...cur, failed: true });
      global.overlayBoot.failedVersion = cur.version;
      global.overlayBoot.running = 'bundled';
    }
  }
} else if (cur && cur.failed) {
  global.overlayBoot.failedVersion = cur.version;
}
if (!started) require('./src/main.js');
