// Dump triangle counts per named mesh/group in a stable order, so two runs can be diffed.
const fs = require('fs');
const { open, ready, wait } = require('./lib.js');
const OUT = process.env.OUT || '/tmp/mesh-dump.txt';

function tris(g) {
  if (!g) return 0;
  if (g.index) return g.index.count / 3;
  const p = g.attributes && g.attributes.position;
  return p ? p.count / 3 : 0;
}

(async () => {
  const { browser, page } = await open({ w: 844, h: 390, noCache: true });
  await ready(page);
  // freeze the simulation, then wait for the streaming queue to drain
  await page.evaluate(() => window.__g.freeze && window.__g.freeze());
  for (let i = 0; i < 40; i++) {
    const q = await page.evaluate(() => window.__g.loading.size);
    if (q === 0) break;
    await wait(500);
  }
  await wait(2000);
  const rows = await page.evaluate(() => {
    const out = [];
    const g = window.__g;
    const root = g.scene;
    const walk = (o, path) => {
      const kids = o.children || [];
      for (let i = 0; i < kids.length; i++) {
        const c = kids[i];
        const key = path + '/' + (c.name || c.type) + '[' + i + ']';
        let n = 0;
        if (c.isMesh && c.geometry) {
          const gg = c.geometry;
          n = gg.index ? gg.index.count / 3 : (gg.attributes && gg.attributes.position ? gg.attributes.position.count / 3 : 0);
          if (c.isInstancedMesh) n = n * c.count;
        }
        out.push(key + ' ' + n);
        walk(c, key);
      }
    };
    walk(root, '');
    return out;
  });
  fs.writeFileSync(OUT, rows.join('\n') + '\n');
  console.log('rows ' + rows.length + ' -> ' + OUT);
  await browser.close();
})();
