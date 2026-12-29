/* ui.js — form, screens, in-browser recording, download */
(() => {
'use strict';
const S = window.SCENE;
const $ = id => document.getElementById(id);
const setup = $('setup'), stage = $('stage'), toastEl = $('toast');
let recording = false;

function toast(msg, ms = 2600) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toastEl.classList.remove('show'), ms);
}

async function loadFonts() {
  if (!document.fonts) return;
  const jobs = [
    '800 33px system-ui', '600 18px system-ui', '700 21px system-ui', '700 21px system-ui',
    '400 34px serif', '400 24px serif', '500 15px monospace',
  ];
  try { await Promise.all(jobs.map(f => document.fonts.load(f, 'إلى مصطفى abc'))); } catch (e) {}
  try { await document.fonts.ready; } catch (e) {}
}

function readForm() {
  const name = ($('name').value || '').trim() || 'مصطفى';
  const msg = ($('msg').value || '').trim() || 'كل الورد اللي في الدنيا ما يوصف مقدارك';
  const from = ($('from').value || '').trim();
  return { name, msg, from };
}

async function start(cfg, autoplay = true) {
  setup.classList.add('hidden');
  stage.classList.remove('hidden');
  await loadFonts();
  S.init(cfg);
  if (autoplay) S.play();
}

/* ---------- recording ---------- */
function pickMime() {
  if (!window.MediaRecorder) return null;
  const list = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const m of list) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) {}
  }
  return '';
}

function recordVideo() {
  return new Promise((resolve, reject) => {
    const mime = pickMime();
    if (mime === null) { reject(new Error('المتصفح ده مش بيسجل فيديو')); return; }
    const stream = S.canvas.captureStream(30);
    let rec;
    try {
      rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 7000000 } : undefined);
    } catch (e) { reject(e); return; }
    const chunks = [];
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onerror = e => reject(e.error || e);
    rec.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      const type = rec.mimeType || mime || 'video/webm';
      const blob = new Blob(chunks, { type });
      resolve({ blob, type, size: blob.size, chunks: chunks.length });
    };
    recording = true;
    rec.start(250);
    S.play(() => setTimeout(() => rec.stop(), 260));
  });
}

function saveBlob(blob, type, name) {
  const ext = /mp4/.test(type) ? 'mp4' : 'webm';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bouquet-${(name || 'bouquet').replace(/[\\/:*?"<>|]/g, '')}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return a.download;
}

/* ---------- wiring ---------- */
$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const cfg = readForm();
  try { localStorage.setItem('bq.cfg', JSON.stringify(cfg)); } catch (err) {}
  await start(cfg, true);
});

$('again').addEventListener('click', () => S.play());

$('edit').addEventListener('click', () => {
  stage.classList.add('hidden');
  setup.classList.remove('hidden');
});

$('dl').addEventListener('click', async () => {
  if (recording) return;
  const btn = $('dl');
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'بنسجّل…';
  toast('بنعيد البوكيه وبنسجّله، سيب الصفحة مفتوحة ١٨ ثانية.', 4000);
  try {
    const r = await recordVideo();
    window.__lastRecording = { size: r.size, type: r.type, chunks: r.chunks };
    window.__lastBlob = r.blob;
    if (!r.size) { toast('التسجيل طلع فاضي، جرّب تاني.'); }
    else {
      const fname = saveBlob(r.blob, r.type, S.CFG.name);
      toast('تم التنزيل: ' + fname, 4000);
    }
  } catch (err) {
    toast('مش قادر أسجّل فيديو على المتصفح ده.');
  } finally {
    recording = false;
    btn.disabled = false;
    btn.textContent = label;
  }
});

/* prefill from ?to=&msg=&from= (gallery links) */
(() => {
  const q = new URLSearchParams(location.search);
  if (q.has('to')) $('name').value = q.get('to') || '';
  if (q.has('msg')) $('msg').value = q.get('msg') || '';
  if (q.has('from')) $('from').value = q.get('from') || '';
})();

/* restore last inputs */
try {
  const saved = JSON.parse(localStorage.getItem('bq.cfg') || 'null');
  if (saved && !new URLSearchParams(location.search).has('to')) {
    $('name').value = saved.name || '';
    $('msg').value = saved.msg || '';
    $('from').value = saved.from || '';
  }
} catch (e) {}

/* still-frame mode: ?t=7&name=..&msg=..&from=.. renders one frame (for previews/tests) */
(async () => {
  const q = new URLSearchParams(location.search);
  if (q.has('t') || q.has('play')) {
    const cfg = {
      name: q.get('name') || 'مصطفى',
      msg: q.get('msg') || 'كل الورد اللي في الدنيا ما يوصف مقدارك',
      from: q.get('from') || 'من القلب',
    };
    setup.classList.add('hidden');
    stage.classList.remove('hidden');
    await loadFonts();
    S.init(cfg);
    if (q.has('t')) { S.renderAt(parseFloat(q.get('t')) || 0); }
    else { S.play(); }
  }
})();

/* test hooks */
window.__checkRecording = () => new Promise((res) => {
  const b = window.__lastBlob;
  if (!b) { res({ ok: false, why: 'no blob' }); return; }
  const v = document.createElement('video');
  v.preload = 'metadata';
  v.muted = true;
  const url = URL.createObjectURL(b);
  const done = (o) => { URL.revokeObjectURL(url); res(Object.assign({ size: b.size, type: b.type }, o)); };
  v.onloadedmetadata = () => done({ ok: true, duration: v.duration, w: v.videoWidth, h: v.videoHeight });
  v.onerror = () => done({ ok: false, why: 'decode error' });
  setTimeout(() => done({ ok: false, why: 'timeout' }), 8000);
  v.src = url;
});

window.__app = {
  start,
  record: recordVideo,
  save: saveBlob,
  scene: S,
  frameAt: t => S.renderAt(t),
  cfg: () => ({ ...S.CFG }),
};
})();
