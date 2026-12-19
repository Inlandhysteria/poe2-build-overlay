// Builds the browser version into dist-web/ (static files, any static host works).
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist-web');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'data'), { recursive: true });
for (const f of ['style.css', 'logic.js', 'items.js', 'app.js', 'importer.js']) fs.copyFileSync(path.join(ROOT, 'src', f), path.join(OUT, f));
fs.copyFileSync(path.join(ROOT, 'web', 'shim.js'), path.join(OUT, 'shim.js'));
fs.copyFileSync(path.join(ROOT, 'data', 'gamedata.json'), path.join(OUT, 'data', 'gamedata.json'));
fs.cpSync(path.join(ROOT, 'builds'), path.join(OUT, 'builds'), { recursive: true });
const builds = fs.readdirSync(path.join(OUT, 'builds')).filter(f => f.endsWith('.json') && f !== 'index.json');
fs.writeFileSync(path.join(OUT, 'builds', 'index.json'), JSON.stringify(builds));
let html = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
html = html
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '<meta name="viewport" content="width=device-width, initial-scale=1">')
  .replace('<script src="logic.js"></script>', '<script src="logic.js"></script>\n<script src="importer.js"></script>\n<script src="shim.js"></script>');
fs.writeFileSync(path.join(OUT, 'index.html'), html);
fs.writeFileSync(path.join(OUT, '_headers'), "/*\n  Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'\n  X-Robots-Tag: noindex\n");
console.log('dist-web ready:', fs.readdirSync(OUT).join(', '));
