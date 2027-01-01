// Cold load: requests, time to playable, console errors. Cache disabled.
const { open, ready, wait, table } = require('./lib');

(async () => {
  const { browser, page, logs, reqs } = await open({ noCache: true });
  const ms = await ready(page);
  const st = await page.evaluate(() => ({
    btn: document.querySelector('#go').textContent.trim(),
    disabled: document.querySelector('#go').disabled,
    err: getComputedStyle(document.querySelector('#err')).display,
    vehCards: document.querySelectorAll('.veh').length,
  }));
  console.log('cold load');
  table([
    ['time to playable (ms)', ms],
    ['requests', reqs.length],
    ['start button', st.btn + (st.disabled ? ' (disabled)' : '')],
    ['error box', st.err],
    ['vehicle cards', st.vehCards],
    ['console errors', logs.length],
  ]);
  console.log(JSON.stringify({ ms, requests: reqs.map((u) => u.replace(/^https?:\/\/[^/]+/, '')), st, logs }));
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
