// The DOM contract: every element the game wires up must exist, and a missing one
// must be named rather than throwing "null.addEventListener".
const { open, ready, wait, table } = require('./lib');

const REQUIRED = ['#c', '#speed', '#stname', '#street', '#tod', '#map', '#mm', '#wheelZone',
  '#wheel', '#pedals', '#gas', '#brake', '#hand', '#go', '#start', '#bar', '#err', '#vehRow',
  '#todRow', '#credit', '#lm', '#turn', '#turnTxt', '#turnArrow'];

(async () => {
  // 1) everything present
  const a = await open();
  await ready(a.page);
  const missing = await a.page.evaluate((list) => list.filter((s) => !document.querySelector(s)), REQUIRED);
  console.log('dom contract');
  table([['selectors checked', REQUIRED.length], ['missing', missing.length ? missing.join(', ') : 'none']]);
  await a.browser.close();

  // 2) one element removed on purpose: the game must say which one
  const b = await open();
  await b.page.setRequestInterception(true);
  b.page.on('request', async (r) => {
    if (r.url().endsWith('/') || r.url().endsWith('index.html')) {
      const resp = await fetch(r.url());
      let html = await resp.text();
      html = html.replace('id="wheelZone"', 'id="wheelZone-removed"');
      r.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
    } else r.continue();
  });
  await b.page.reload({ waitUntil: 'domcontentloaded' });
  await wait(6000);
  const st = await b.page.evaluate(() => ({
    err: document.querySelector('#err').innerText.replace(/\n+/g, ' ').trim(),
    shown: getComputedStyle(document.querySelector('#err')).display,
  }));
  console.log('missing element test');
  table([['error shown', st.shown], ['message', st.err]]);
  console.log(JSON.stringify({ missing, removedTest: st }));
  await b.browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
