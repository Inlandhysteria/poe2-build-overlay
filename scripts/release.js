// Builds the release files into dist/:
//   app-<version>.asar  code update (src, data, builds, package.json) downloaded by the overlay
//   update.json         version, sha256 and required Electron major for that asar
// With --full it also packages the whole Windows program (Electron runtime included) as a zip folder in out/.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));
const DIST = path.join(ROOT, 'dist');
const STAGE = path.join(ROOT, 'out', 'stage');

async function main() {
  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  fs.mkdirSync(DIST, { recursive: true });
  for (const f of ['boot.js', 'package.json', 'src', 'data', 'builds']) fs.cpSync(path.join(ROOT, f), path.join(STAGE, f), { recursive: true });

  const asar = require('@electron/asar');
  const name = `app-${pkg.version}.asar`;
  const asarPath = path.join(DIST, name);
  await asar.createPackage(STAGE, asarPath);
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(asarPath)).digest('hex');
  const electronMajor = String(pkg.devDependencies.electron).replace(/[^\d.]/g, '').split('.')[0];
  let notes = '';
  try { notes = fs.readFileSync(path.join(ROOT, 'RELEASE_NOTES.md'), 'utf8').trim(); } catch { /* none */ }
  fs.writeFileSync(path.join(DIST, 'update.json'), JSON.stringify({ version: pkg.version, asar: name, sha256, minElectron: electronMajor, notes }, null, 2));
  console.log(`dist/${name} ${fs.statSync(asarPath).size} bytes, sha256 ${sha256}`);

  if (process.argv.includes('--full')) {
    const electronVersion = require(path.join(ROOT, 'node_modules', 'electron', 'package.json')).version;
    const bin = path.join(ROOT, 'node_modules', '.bin', 'electron-packager');
    execFileSync(bin, [STAGE, pkg.productName, '--platform=win32', '--arch=x64', `--out=${path.join(ROOT, 'out')}`, '--overwrite', `--electron-version=${electronVersion}`], { stdio: 'inherit' });
    fs.copyFileSync(path.join(ROOT, 'README.md'), path.join(ROOT, 'out', `${pkg.productName}-win32-x64`, 'README.md'));
  }
}
main().catch(e => { console.error(e); process.exit(1); });
