// Shared helpers for the QA scripts. Requires puppeteer-core and a Chrome binary.
//   npm i puppeteer-core        (once, anywhere on the machine)
//   CHROME=/usr/bin/google-chrome URL=http://127.0.0.1:8811/ node qa/<script>.js
const puppeteer = require('puppeteer-core');

const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const URL = process.env.URL || 'http://127.0.0.1:8811/';
const W = +(process.env.W || 844), H = +(process.env.H || 390);
const SEED = +(process.env.SEED || 12345);
const DPR = +(process.env.DPR || 2);

async function open(opts = {}) {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
           '--disable-dev-shm-usage', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage();
  // Deterministic world: every Math.random() call in the game comes from this sequence,
  // so two runs with the same SEED place traffic, people and debris identically.
  await page.evaluateOnNewDocument((seed) => {
    let s = seed >>> 0;
    Math.random = function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }, SEED);
  await page.setViewport({ width: opts.w || W, height: opts.h || H, deviceScaleFactor: DPR, isMobile: true, hasTouch: true });
  if (opts.noCache) {
    const cdp = await page.target().createCDPSession();
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  }
  const logs = [], reqs = [];
  page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text()); });
  page.on('request', (r) => reqs.push(r.url()));
  await page.goto(opts.url || URL, { waitUntil: 'domcontentloaded', timeout: 90000 });
  return { browser, page, logs, reqs };
}

async function ready(page, ms = 90000) {
  const t0 = Date.now();
  await page.waitForFunction('window.__g && window.__g.ready', { timeout: ms });
  return Date.now() - t0;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The canvas only follows the viewport once the game's resize handler runs, and it
// scales by its own pixel ratio (1.5), so compare orientation, not pixels. A measurement
// taken before the resize lands reads the previous orientation's frustum: that is how the
// menu gate moved between 40 and 20 calls with the same tiles.
async function canvasOrientation(page, landscape, tries = 100) {
  for (let i = 0; i < tries; i++) {
    const c = await page.evaluate(() => [__g.renderer.domElement.width, __g.renderer.domElement.height]);
    if ((c[0] > c[1]) === landscape && c[0] > 1) return c;
    await wait(100);
  }
  return await page.evaluate(() => [__g.renderer.domElement.width, __g.renderer.domElement.height]);
}

function table(rows) {
  const pad = (s, n) => String(s).padEnd(n);
  for (const [k, v] of rows) console.log('  ' + pad(k, 34) + v);
}

module.exports = { open, ready, wait, table, canvasOrientation, URL, CHROME, SEED };
