// Deterministic impact test: the same building, the same start, three speeds, fixed step.
// Pass = identical numbers on every run, and the car stops within a sane distance.
const { open, ready, wait } = require('./lib.js');

(async () => {
  const { browser, page, logs } = await open({ w: 844, h: 390, noCache: true });
  await ready(page);
  await page.evaluate(() => window.__g.freeze && window.__g.freeze());
  for (let i = 0; i < 40; i++) {
    const q = await page.evaluate(() => window.__g.loading.size);
    if (q === 0) break;
    await wait(500);
  }
  await wait(800);

  const rows = await page.evaluate(() => {
    const g = window.__g;
    // pick a building near the spawn: the first AABB in the tile under the car
    const TILE = 1024;
    const ptx = Math.floor(g.car.pos.x / TILE), ptz = Math.floor(g.car.pos.y / TILE);
    let target = null;
    for (const [k, t] of g.tiles) {
      const [tx, tz] = k.split('_').map(Number);
      if (Math.abs(tx - ptx) > 1 || Math.abs(tz - ptz) > 1) continue;
      for (let i = 0; i + 3 < t.aabb.length; i += 4) {
        const x0 = t.aabb[i], z0 = t.aabb[i + 1], x1 = t.aabb[i + 2], z1 = t.aabb[i + 3];
        const w = x1 - x0, d = z1 - z0;
        if (w < 8 || d < 8) continue;                       // a real building, not a kerb
        const cz = (z0 + z1) / 2, cx = x0;
        if (g.probe(cx - 12, cz, 1.45)) continue;           // approach must be clear
        if (g.probe(cx - 15, cz, 1.45)) continue;
        target = { x: cx, z: cz };
        break;
      }
      if (target) break;
    }
    if (!target) return [{ label: 'no target', stops: 0 }];

    const out = [];
    for (const kmh of [8, 30, 79]) {
      const speed = kmh / 3.6;
      g.car.pos.set(target.x - 12, target.z);
      g.car.heading = Math.PI / 2;          // +x: fx = sin(h) = 1, fz = cos(h) = 0
      g.car.v = speed;
      g.car.lat = 0;
      g.car.roll = 0; g.car.pitch = 0; g.car.prevV = speed;
      const startX = g.car.pos.x;
      let hitAt = -1, hitSpeed = 0;
      for (let i = 0; i < 900; i++) {
        const before = g.car.pos.x;
        g.stepFixed(1 / 60);
        if (g.car.pos.x - before < 1e-4) { hitAt = i; hitSpeed = Math.abs(g.car.v); break; }
      }
      out.push({
        label: kmh + ' km/h',
        stops: hitAt >= 0 ? 1 : 0,
        dist: +(g.car.pos.x - startX).toFixed(2),
        speedAtHit: +(hitSpeed * 3.6).toFixed(1),
        steps: hitAt,
      });
    }
    return out;
  });

  for (const r of rows) {
    if (r.stops === 0) { console.log('  ' + r.label + '  NO IMPACT'); continue; }
    console.log('  ' + r.label.padEnd(10) + ' distance ' + String(r.dist).padStart(7) + ' m   speed at hit ' + String(r.speedAtHit).padStart(5) + ' km/h   steps ' + r.steps);
  }
  // Gate: every speed must hit, within the window the car's own radius allows,
  // and a faster start must arrive faster. Any drift fails the run.
  const fails = [];
  const near = (v, lo, hi) => v >= lo && v <= hi;
  for (const r of rows) {
    if (r.stops === 0) { fails.push(r.label + ': no impact'); continue; }
    if (!near(r.dist, 10.0, 11.2)) fails.push(r.label + ': distance ' + r.dist + ' m outside 10.0-11.2');
  }
  if (rows.length === 3 && !(rows[0].speedAtHit < rows[1].speedAtHit && rows[1].speedAtHit < rows[2].speedAtHit))
    fails.push('impact speed does not rise with start speed');
  console.log(fails.length ? 'FAIL ' + fails.join(' | ') : 'PASS impact distances and speeds in range');
  console.log(JSON.stringify({ rows, fails, logs }));
  await browser.close();
})();
