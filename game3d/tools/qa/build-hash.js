// Stamps the whole module graph, so a browser can never serve a half-old game.
//
//   node tools/qa/build-hash.js          rewrite every import and index.html
//   node tools/qa/build-hash.js --check  fail if anything is stale
//
// The hash is taken over each module's text with any ?v= query stripped, so stamping
// a file does not change the stamp. Run it as part of the deploy, never by memory.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '../..');
const JS = path.join(ROOT, 'js');
const HTML = path.join(ROOT, 'index.html');
const strip = (s) => s.replace(/\?v=[0-9a-f]*/g, '');

const files = fs.readdirSync(JS).filter((f) => f.endsWith('.js')).sort();
const src = new Map(files.map((f) => [f, fs.readFileSync(path.join(JS, f), 'utf8')]));

const h = crypto.createHash('sha1');
for (const f of files) h.update(f + '\0' + strip(src.get(f)) + '\0');
const stamp = h.digest('hex').slice(0, 10);

let changed = [];
for (const f of files) {
  const before = src.get(f);
  // './x.js' or './x.js?v=old' -> './x.js?v=stamp'; the vendor file is left alone
  // Local modules get the stamp; the vendor file does not (it never changes, and
  // stamping it made the browser download three.js twice more under different URLs).
  // Any existing stamps are collapsed to one, so running this twice is safe.
  const after = before.replace(/(['"])(\.\.?\/[^'"?]+\.js)((?:\?v=[0-9a-f]*)+)?\1/g,
    (m, q, p) => (p.includes('vendor/') ? q + p + q : q + p + '?v=' + stamp + q));
  if (after !== before) { fs.writeFileSync(path.join(JS, f), after); changed.push(f); }
}

const html = fs.readFileSync(HTML, 'utf8');
const nextHtml = html.replace(/var VER = '[^']*'/, "var VER = '" + stamp + "'");
const htmlChanged = nextHtml !== html;
if (htmlChanged) fs.writeFileSync(HTML, nextHtml);

if (process.argv.includes('--check')) {
  const stale = [...changed];
  if (htmlChanged) stale.push('index.html');
  if (stale.length) { console.error('STALE build stamp: run node tools/qa/build-hash.js — ' + stale.join(', ')); process.exit(1); }
  console.log('BUILD STAMP OK ' + stamp + ' (' + files.length + ' modules)');
  process.exit(0);
}
console.log('BUILD STAMP ' + stamp + ' (' + files.length + ' modules)' +
  (changed.length || htmlChanged ? ' stamped: ' + changed.join(', ') : ' already current'));
