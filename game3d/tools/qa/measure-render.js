// Draw calls, triangles and memory at the spawn point, in both orientations.
const { open, ready, wait, table } = require('./lib');

(async () => {
  const { browser, page, logs } = await open({ w: 844, h: 390 });
  const loadMs = await ready(page);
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
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await wait(4000);
  const port = await page.evaluate(() => ({
    calls: __g.renderer.info.render.calls,
    tris: __g.renderer.info.render.triangles,
    canvas: [__g.renderer.domElement.width, __g.renderer.domElement.height],
  }));
  console.log('render budget');
  table([
    ['load to ready (ms)', loadMs],
    ['landscape calls / tris', land.calls + ' / ' + land.tris],
    ['landscape canvas px', land.canvas.join(' x ')],
    ['portrait calls / tris', port.calls + ' / ' + port.tris],
    ['portrait canvas px', port.canvas.join(' x ')],
    ['tiles resident', land.tiles],
    ['geometries / textures', land.geoms + ' / ' + land.tex],
    ['console errors', logs.length],
  ]);
  console.log(JSON.stringify({ loadMs, land, port, logs }));
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
