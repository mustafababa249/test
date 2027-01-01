// Boom distance stability over ten seconds, camera-in-geometry sampling, and how much
// of the frame the vehicle takes in each orientation.
const { open, ready, wait, table } = require('./lib');

const probe = () => {
  const cg = __g.carGroup, cam = __g.camera, W = innerWidth, H = innerHeight;
  let minY = 1e9, maxY = -1e9, minX = 1e9, maxX = -1e9;
  const v = new __g.THREE.Vector3();
  cg.updateWorldMatrix(true, true);
  cg.traverse((o) => {
    if (!o.isMesh || !o.geometry || o.geometry.type === 'PlaneGeometry') return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 2) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).project(cam);
      const sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
      if (sy < minY) minY = sy; if (sy > maxY) maxY = sy;
      if (sx < minX) minX = sx; if (sx > maxX) maxX = sx;
    }
  });
  return { hFrac: +((maxY - minY) / H).toFixed(3), centerFrac: +(((minY + maxY) / 2) / H).toFixed(3) };
};

(async () => {
  const { browser, page, logs } = await open({ w: 844, h: 390 });
  await ready(page);
  await page.evaluate(() => document.querySelector('#go').click());
  await wait(2500);
  const land = await page.evaluate(probe);
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await wait(3500);
  const port = await page.evaluate(probe);

  // ten seconds at speed: how much does the boom distance wander?
  const dists = [];
  await page.evaluate(() => { __g.car.v = 16; __g.drive(1, 0, 0); });
  for (let i = 0; i < 20; i++) {
    await wait(500);
    dists.push(await page.evaluate(() => {
      const c = __g.camera.position, p = __g.car.pos;
      return Math.hypot(c.x - p.x, c.z - p.y);
    }));
  }
  const mean = dists.reduce((a, b) => a + b, 0) / dists.length;
  const sd = Math.sqrt(dists.reduce((a, b) => a + (b - mean) ** 2, 0) / dists.length);

  // is the camera ever inside geometry while driving?
  const inside = await page.evaluate(() => {
    let bad = 0;
    for (let i = 0; i < 200; i++) if (__g.collide(__g.camera.position.x, __g.camera.position.z, 0.4)) bad++;
    return bad;
  });

  console.log('camera');
  table([
    ['vehicle height, landscape', (land.hFrac * 100).toFixed(1) + '%'],
    ['vehicle centre, landscape', (land.centerFrac * 100).toFixed(1) + '%'],
    ['vehicle height, portrait', (port.hFrac * 100).toFixed(1) + '%'],
    ['vehicle centre, portrait', (port.centerFrac * 100).toFixed(1) + '%'],
    ['boom mean over 10 s (m)', mean.toFixed(3)],
    ['boom std dev (mm)', (sd * 1000).toFixed(1)],
    ['camera inside geometry', inside + ' of 200'],
    ['console errors', logs.length],
  ]);
  console.log(JSON.stringify({ land, port, mean, sd, inside, logs }));
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
