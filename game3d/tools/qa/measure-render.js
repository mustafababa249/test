// Draw calls, triangles and memory at the spawn point, in both orientations.
const { open, ready, wait, table, SEED } = require('./lib');


async function stableWorld(page) {
  let lastKeys = '', stable = 0;
  for (let i = 0; i < 60; i++) {
    const h = await page.evaluate(() => [...__g.tiles.keys()].sort().join(','));
    if (h === lastKeys && h) { stable++; if (stable >= 3) break; } else { stable = 0; lastKeys = h; }
    await wait(300);
  }
  await wait(900);
}

(async () => {
  const { browser, page, logs } = await open({ w: 844, h: 390 });
  const loadMs = await ready(page);
  await stableWorld(page);
  // Menu state: the world is rendered but street life has not started, so this is
  // fully deterministic and is the canonical budget number.
  const menu = await page.evaluate(() => ({
    calls: __g.renderer.info.render.calls,
    tris: __g.renderer.info.render.triangles,
    tileKeys: [...__g.tiles.keys()].sort().join(','),
  }));
  // portrait menu measurement, also without street life
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await stableWorld(page);
  const portMenu = await page.evaluate(() => ({
    calls: __g.renderer.info.render.calls,
    tris: __g.renderer.info.render.triangles,
    canvas: [__g.renderer.domElement.width, __g.renderer.domElement.height],
  }));
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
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
  console.log('render budget');
  table([
    ['seed', SEED],
    ['load to ready (ms)', loadMs],
    ['menu calls / tris', menu.calls + ' / ' + menu.tris],
    ['landscape calls / tris (street life on)', land.calls + ' / ' + land.tris],
    ['landscape canvas px', land.canvas.join(' x ')],
    ['portrait calls / tris (menu)', port.calls + ' / ' + port.tris],
    ['portrait canvas px', port.canvas.join(' x ')],
    ['tiles resident', land.tiles],
    ['geometries / textures', land.geoms + ' / ' + land.tex],
    ['console errors', logs.length],
  ]);
  console.log(JSON.stringify({ seed: SEED, loadMs, menu, land, port, logs }));
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
