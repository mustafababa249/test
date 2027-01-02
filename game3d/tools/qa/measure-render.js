// Draw calls, triangles and memory at the spawn point, in both orientations.
const { open, ready, wait, table, canvasOrientation, SEED } = require('./lib');


async function stableWorld(page) {
  // Drain the streaming queue: nothing in flight, and no tile added or dropped for a
  // full second. Watching for equal reads is not enough — the count can hold while the
  // set is still changing, which is what produced two possible worlds.
  let lastKeys = '', quietSince = Date.now(), lastSize = -1;
  for (let i = 0; i < 120; i++) {
    const st = await page.evaluate(() => ({
      keys: [...__g.tiles.keys()].sort().join(','),
      pending: __g.loading ? __g.loading.size : 0,
    }));
    if (st.keys !== lastKeys || st.pending !== lastSize) { lastKeys = st.keys; lastSize = st.pending; quietSince = Date.now(); }
    else if (st.pending === 0 && Date.now() - quietSince > 1000) return st.keys;
    await wait(200);
  }
  return lastKeys;
}

// First line of every run: where the player starts and how much of the city is in.
// A spawn that moves between runs invalidates every number below it.
(async () => {
  const { browser, page, logs } = await open({ w: 844, h: 390, noCache: true });
  const loadMs = await ready(page);
  // The menu is measured on a fixed settle, not on the drain: draining the streaming
  // queue while the car sits still triggers the stale-tile rebuild path and measures a
  // lighter city than the one the player sees (20/39,793 against 40/118,343).
  await new Promise((r) => setTimeout(r, 6000));
  const worldKeys = await page.evaluate(() => [...window.__g.tiles.keys()].sort().join(','));
  // Prop visibility is a distance pass that runs every 0.4 s in the frame loop; if a
  // measurement reads before it runs, the props are missing and the numbers halve.
  // Run it once, from the car's own position, before anything is read.
  await page.evaluate(() => { if (window.__g.propLod) window.__g.propLod(); });
  const spawn = await page.evaluate(() => ({
    x: Math.round(window.__g.car.pos.x), z: Math.round(window.__g.car.pos.y),
    tiles: window.__g.tiles.size, errs: (window.__g.tileErrors || []).slice(),
  }));
  console.log('SPAWN x=' + spawn.x + ' z=' + spawn.z + ' tiles=' + spawn.tiles +
    (spawn.errs.length ? ' TILE_ERRORS ' + spawn.errs.join(' | ') : ''));
  // Menu state: the world is rendered but street life has not started, so this is
  // fully deterministic and is the canonical budget number.
  const menu = await page.evaluate(() => ({
    calls: __g.renderer.info.render.calls,
    tris: __g.renderer.info.render.triangles,
    tileKeys: [...__g.tiles.keys()].sort().join(','),
  }));
  // portrait menu measurement, also without street life
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await canvasOrientation(page, false);
  await stableWorld(page);
  const portMenu = await page.evaluate(() => ({
    calls: __g.renderer.info.render.calls,
    tris: __g.renderer.info.render.triangles,
    canvas: [__g.renderer.domElement.width, __g.renderer.domElement.height],
  }));
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await canvasOrientation(page, true);
  await stableWorld(page);
  await page.evaluate(() => document.querySelector('#go').click());
  await wait(6000);                       // let the distance LOD settle
  const land = await page.evaluate(() => ({
    calls: __g.renderer.info.render.calls,
    tris: __g.renderer.info.render.triangles,
    geoms: __g.renderer.info.memory.geometries,
    tex: __g.renderer.info.memory.textures,
    tiles: __g.tiles.size,
    canvas: [__g.renderer.domElement.width, __g.renderer.domElement.height],
  }));
  const port = portMenu;
  // A different tile set is a failure, not a variance: assert the exact world.
  const EXPECTED_TILES = process.env.EXPECTED_TILES || '';
  const tileOk = !EXPECTED_TILES || worldKeys === EXPECTED_TILES;
  console.log('render budget');
  if (!tileOk) console.log('  !! TILE SET CHANGED: ' + worldKeys);
  table([
    ['seed', SEED],
    ['tile set', tileOk ? 'expected' : 'CHANGED'],
    ['load to ready (ms)', loadMs],
    ['menu calls / tris', menu.calls + ' / ' + menu.tris],
    ['landscape calls / tris (street life on, advisory: traffic moves with frame timing)', land.calls + ' / ' + land.tris],
    ['landscape canvas px', land.canvas.join(' x ')],
    ['portrait calls / tris (menu)', port.calls + ' / ' + port.tris],
    ['portrait canvas px', port.canvas.join(' x ')],
    ['tiles resident', land.tiles],
    ['geometries / textures', land.geoms + ' / ' + land.tex],
    ['console errors', logs.length],
  ]);
  // menu and portrait are the gate; land depends on how many frames elapsed, so it is
  // reported for context only and must not be compared between runs.
  console.log(JSON.stringify({ seed: SEED, loadMs, menu, land: { advisory: true, ...land }, port, logs }));
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
