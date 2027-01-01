// Hit stop: duration, and proof the simulation freezes while audio and shake keep running.
const { open, ready, wait, table } = require('./lib');

(async () => {
  const { browser, page, logs } = await open({ w: 844, h: 390 });
  await ready(page);
  await page.evaluate(() => document.querySelector('#go').click());
  await wait(2000);
  const rows = await page.evaluate(async () => {
    __g.initAudio();
    const out = [];
    const hit = async (v, label) => {
      let box = null;
      for (const t of __g.tiles.values()) { if (t.aabb && t.aabb.length >= 4) { box = t.aabb.slice(0, 4); break; } }
      const cz = (box[1] + box[3]) / 2;
      __g.car.pos.set(box[0] - 1.7, cz);
      __g.car.heading = Math.PI / 2; __g.car.v = v; __g.car.lat = 0;
      const s0 = __g.hitState();
      const samples = [];
      const t0 = performance.now();
      while (performance.now() - t0 < 900) {
        const h = __g.hitState(), c = __g.camState(), a = __g.audio();
        samples.push({ frozen: h.frozen, x: __g.car.pos.x, trauma: c.trauma || 0, eng: a.engine || 0 });
        await new Promise((r) => setTimeout(r, 16));
      }
      const s1 = __g.hitState();
      const fr = samples.filter((s) => s.frozen);
      out.push({
        label, stops: s1.hitStops - s0.hitStops, ms: s1.lastHitStopMs,
        frozenFrames: fr.length,
        carDelta: fr.length > 1 ? +Math.abs(fr[fr.length - 1].x - fr[0].x).toFixed(4) : 0,
        engineGain: fr.length ? +Math.max(...fr.map((s) => s.eng)).toFixed(4) : 0,
        traumaIn: fr.length ? +fr[0].trauma.toFixed(2) : 0,
      });
      await new Promise((r) => setTimeout(r, 600));
    };
    await hit(22, '79 km/h'); await hit(8.33, '30 km/h'); await hit(2.2, '8 km/h');
    return out;
  });
  console.log('collision');
  for (const r of rows) {
    table([
      [r.label + ': hit stops', r.stops],
      [r.label + ': freeze (ms)', r.ms],
      [r.label + ': car moved in freeze (m)', r.carDelta],
      [r.label + ': audio gain in freeze', r.engineGain],
      [r.label + ': trauma at freeze', r.traumaIn],
    ]);
  }
  console.log(JSON.stringify({ rows, logs }));
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
