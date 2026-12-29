/* scene.js — background, assembly, code panel, letter card, timeline */
(() => {
'use strict';
const B = window.BQ;
const { W, H, clamp, lerp, smooth, easeOut, mulberry32, makeCanvas } = B;

const cv = document.getElementById('scene');
const ctx = cv.getContext('2d', { alpha: false });
const SCALE = 1.5;                       // render 720x1280 layout at 1080x1920
cv.width = 1080; cv.height = 1920;

const CFG = { name: 'مصطفى', msg: '', from: '' };
const DUR = 18.0;

const T = {
  fadeIn: [0.0, 0.45], spark: [0.7, 1.6], part: [1.0, 5.0], bqIn: [3.9, 5.4],
  cardIn: [8.2, 9.0], poem: [9.0, 12.7], closing: [12.7, 13.3], cardOut: [14.0, 14.7],
  zoom: [14.7, 16.6], code: [0.45, 17.2], fadeOut: [17.35, 18.0],
};
const PANEL = [34, 652, 686, 1072];
const CARD = [62, 132, 658, 636];
const BQW = 760, BQH = 820, BQ_SCALE = 0.73;
const BQ_LEFT = (720 - BQW * BQ_SCALE) / 2, BQ_TOP = 52;

let bgLayer = null, bokeh = [], sparks = [], glowSpr = null, roseSpr = null, greenSpr = null, bq = null;
let parts = [], codeLines = [], charTimes = null, cardLines = [], cardFont = 34;
let running = false, tNow = 0, rafId = 0, onEndCb = null, startedAt = 0;

/* ---------------- background ---------------- */
function buildBackground() {
  const c = makeCanvas(W, H), g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#4c3a50'); grd.addColorStop(0.34, '#5a4560');
  grd.addColorStop(0.62, '#453449'); grd.addColorStop(1, '#2b2030');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * 0.5, H * 0.33, 20, W * 0.5, H * 0.33, 470);
  glow.addColorStop(0, 'rgba(152,118,122,.34)');
  glow.addColorStop(0.55, 'rgba(122,90,106,.12)');
  glow.addColorStop(1, 'rgba(90,60,80,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  const vig = g.createRadialGradient(W * 0.5, H * 0.44, 180, W * 0.5, H * 0.44, 800);
  vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(18,10,22,.55)');
  g.fillStyle = vig; g.fillRect(0, 0, W, H);
  return c;
}

function sprite(r, inner, mid) {
  const S = Math.ceil(r * 2);
  const c = makeCanvas(S, S), g = c.getContext('2d');
  const grd = g.createRadialGradient(r, r, 0, r, r, r);
  grd.addColorStop(0, inner); grd.addColorStop(0.45, mid); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  return c;
}

function drawBokeh(t) {
  ctx.globalCompositeOperation = 'lighter';
  for (const d of bokeh) {
    const y = ((d.y - t * d.sp) % (H + 80) + H + 80) % (H + 80) - 40;
    const a = d.a * (0.72 + 0.28 * Math.sin(t * 0.9 + d.ph));
    ctx.globalAlpha = a;
    ctx.drawImage(glowSpr, d.x - d.r, y - d.r, d.r * 2, d.r * 2);
  }
  for (const s of sparks) {
    const a = s.a * (0.4 + 0.6 * Math.abs(Math.sin(t * s.fr * 1.7 + s.ph)));
    if (a < 0.05) continue;
    ctx.globalAlpha = a * 0.85;
    const r = s.r * 5;
    ctx.drawImage(glowSpr, s.x - r, s.y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/* ---------------- particles ---------------- */
function buildParticles() {
  const src = bq.getContext('2d').getImageData(0, 0, bq.width, bq.height).data;
  const rnd = mulberry32(5);
  const pts = [];
  const step = 7;
  for (let y = 0; y < bq.height; y += step) {
    for (let x = 0; x < bq.width; x += step) {
      const i = (y * bq.width + x) * 4;
      if (src[i + 3] > 140 && rnd() < 0.30) {
        pts.push({
          tx: (x / bq.width) * BQW * BQ_SCALE + BQ_LEFT,
          ty: (y / bq.height) * BQH * BQ_SCALE + BQ_TOP,
          c: [src[i], src[i + 1], src[i + 2]],
        });
      }
    }
  }
  const cx = W / 2, cy = 420;
  for (const p of pts) {
    const a = rnd() * Math.PI * 2, rad = 80 + rnd() * 300;
    p.sx = cx + Math.cos(a) * rad * 0.7;
    p.sy = cy + Math.sin(a) * rad + 110;
    p.sw = (rnd() - 0.5) * 2.6;
    p.delay = rnd() * 1.25;
    p.dur = 1.5 + rnd() * 1.15;
    p.size = 1.5 + rnd() * 2.3;
    p.tw = rnd() * 6.28;
    const [cr, cg, cb] = p.c;
    p.spr = (cg > cr + 12) ? greenSpr : (cr > cg + 40 ? roseSpr : glowSpr);
  }
  return pts;
}

function drawParticles(t) {
  const t0 = T.part[0], t1 = T.part[1];
  if (t < t0) return;
  ctx.globalCompositeOperation = 'lighter';
  for (const p of parts) {
    const u = clamp((t - t0 - p.delay) / p.dur, 0, 1);
    if (u <= 0) continue;
    const e = easeOut(u);
    const swirl = (1 - e) * 40 * Math.sin(u * 7 + p.tw);
    const x = lerp(p.sx, p.tx, e) + swirl;
    const y = lerp(p.sy, p.ty, e) + swirl * 0.5;
    const fade = u < 0.86 ? 1 : 1 - (u - 0.86) / 0.14;
    const a = fade * (0.26 + 0.42 * Math.abs(Math.sin(t * 3 + p.tw)));
    if (a <= 0.02) continue;
    ctx.globalAlpha = a;
    const r = p.size * 3.4;
    ctx.drawImage(p.spr || glowSpr, x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

function drawSpark(t) {
  const [a, b] = T.spark;
  if (t < a || t > b + 0.5) return;
  const u = clamp((t - a) / (b - a), 0, 1);
  const r = 6 + 26 * easeOut(u) - 10 * smooth(b, b + 0.4, t);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 1 - smooth(b - 0.15, b + 0.35, t) * 0.8;
  const rr = r * 4.4;
  ctx.drawImage(glowSpr, W / 2 - rr, 430 - rr, rr * 2, rr * 2);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/* ---------------- bouquet ---------------- */
function drawBouquet(t) {
  const a = smooth(T.bqIn[0], T.bqIn[1], t);
  if (a <= 0.002) return;
  const z = 1 + 0.14 * smooth(T.zoom[0], T.zoom[1], t) - 0.06 * smooth(16.6, 18.0, t);
  const dw = BQW * BQ_SCALE * z, dh = BQH * BQ_SCALE * z;
  const cx = W / 2, cy = BQ_TOP + (BQH * BQ_SCALE) / 2;
  ctx.globalAlpha = a;
  ctx.drawImage(bq, cx - dw / 2, cy - dh / 2, dw, dh);
  ctx.globalAlpha = 1;
}

/* ---------------- butterfly ---------------- */
let bfCache = {};
function butterflySprite(flap) {
  const k = Math.round(flap * 6) / 6;
  if (!bfCache[k]) bfCache[k] = B.drawButterfly(120, k);
  return bfCache[k];
}

function drawButterfly(t) {
  if (t < 2.3) return;
  let x, y, flap, sc;
  if (t < 6.0) {
    const u = easeOut(smooth(2.3, 6.0, t));
    x = lerp(628, 500, u) + Math.sin(t * 3.1) * 30 * (1 - u * 0.6);
    y = lerp(-50, 322, u) + Math.cos(t * 2.4) * 18 * (1 - u * 0.5);
    flap = 0.5 + 0.5 * Math.sin(t * 19);
    sc = lerp(1.15, 0.9, u);
  } else if (t < 14.2) {
    x = 500 + Math.sin(t * 1.05) * 5;
    y = 322 + Math.sin(t * 1.6) * 4;
    flap = 0.22 + 0.12 * Math.sin(t * 2.1);
    sc = 0.9;
  } else {
    const u = smooth(14.2, 17.4, t);
    x = 500 + Math.sin(t * 2.7) * 90 * u;
    y = 322 - 190 * u + Math.sin(t * 3.4) * 26 * u;
    flap = 0.5 + 0.5 * Math.sin(t * 21);
    sc = lerp(0.9, 1.05, u);
  }
  const img = butterflySprite(flap);
  const s = 120 * sc;
  ctx.globalAlpha = clamp(smooth(2.3, 2.9, t), 0, 1);
  ctx.drawImage(img, x - s / 2, y - s / 2, s, s);
  ctx.globalAlpha = 1;
}

/* ---------------- code panel ---------------- */
const COL = { kw: '#c792ea', str: '#e3a06a', num: '#f7a072', fn: '#82aaff',
  plain: '#cfc6d8', op: '#a9a1b3', ar: '#eebd84' };
const KW = /^(from|import|for|in|return|if|else|def|and|or|not|with|as|class|pass|True|False|None)$/;

function tokenize(line) {
  const out = [];
  const re = /(\s+)|("[^"]*")|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|([^\sA-Za-z0-9_"])/g;
  let m;
  while ((m = re.exec(line))) {
    const s = m[0];
    if (m[1]) { out.push([s, null]); continue; }
    if (m[2]) { out.push([s, B.HAS_AR.test(s) ? COL.ar : COL.str]); continue; }
    if (m[3]) { out.push([s, COL.num]); continue; }
    if (m[4]) { out.push([s, KW.test(s) ? COL.kw : (line[re.lastIndex] === '(' ? COL.fn : COL.plain)]); continue; }
    out.push([s, COL.op]);
  }
  return out;
}

function buildCode() {
  const nm = CFG.name || 'مصطفى';
  const frm = (CFG.from || '').trim();
  const msgLines = (CFG.msg || '').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 3);
  const L = [
    'from bouquet import Bouquet, Letter', '',
    'bouquet = Bouquet(roses=24)',
    'light = PointLight("#ffd9c2", 1.6)', '',
    'for rose in bouquet.roses:',
    '    rose.petals.fly(light, ease="soft")',
    '    rose.color = mix("#c6243a", "#ef5b64")', '',
    'bouquet.wrap(paper, ribbon="gold", bow=2)',
    'butterfly.land(bouquet.roses[7], soft=1)',
    'onDrag(x, y) => bouquet.turn(x).lean(y)', '',
    'letter.open(', '    to="' + nm + '",',
  ];
  if (frm) L.push('    from_="' + frm + '",');
  L.push('    poem=[');
  for (const s of msgLines) L.push('        "' + s.slice(0, 24) + '",');
  L.push('    ],', '    paper="ivory", ink="#3b2a2a",', ')', '',
    'share("bouquet", {"link": "private"})',
    'whisper("إلى ' + nm + '")');
  return L;
}

function buildCharTimes(lines, t0, t1) {
  const lens = lines.map(l => l.length);
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  const pause = 0.05;
  const per = ((t1 - t0) - pause * lines.length) / total;
  const times = [];
  let acc = t0;
  for (let i = 0; i < lines.length; i++) { times.push(acc); acc += lens[i] * per + pause; }
  return { times, per };
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function drawPanel(t) {
  const [x0, y0, x1, y1] = PANEL;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12;
  roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 18);
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, 'rgba(46,36,52,.97)'); g.addColorStop(1, 'rgba(33,25,38,.98)');
  ctx.fillStyle = g; ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,.09)'; ctx.lineWidth = 1.2;
  roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 18); ctx.stroke();

  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x0 + 28 + i * 21, y0 + 25, 5.4, 0, 7); ctx.fill();
  });
  ctx.font = "500 13px ui-monospace,'SF Mono',Menlo,Consolas,monospace";
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(196,180,206,.5)';
  ctx.fillText('bouquet.py', (x0 + x1) / 2, y0 + 25);
  ctx.strokeStyle = 'rgba(255,255,255,.07)';
  ctx.beginPath(); ctx.moveTo(x0, y0 + 50); ctx.lineTo(x1, y0 + 50); ctx.stroke();

  // typing state
  const lens = codeLines.map(l => l.reduce((a, tok) => a + tok[0].length, 0));
  let cur = -1, curChars = 0;
  for (let i = 0; i < lens.length; i++) {
    const rev = clamp((t - charTimes.times[i]) / charTimes.per, 0, lens[i]);
    if (rev > 0 || t >= charTimes.times[i]) { cur = i; curChars = rev; }
  }
  if (t < charTimes.times[0]) cur = -1;

  const lineH = 26, top = y0 + 68, maxLines = 13;
  const target = clamp(cur - (maxLines - 3), 0, Math.max(0, lens.length - maxLines));
  panelScroll += (target - panelScroll) * 0.18;

  ctx.font = "500 15px ui-monospace,'SF Mono',Menlo,Consolas,monospace";
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let k = 0; k < maxLines + 1; k++) {
    const i = Math.floor(panelScroll) + k;
    if (i < 0 || i >= lens.length) continue;
    const y = top + (k - (panelScroll - Math.floor(panelScroll))) * lineH;
    if (y > y1 - 10) break;
    const rev = i < cur ? lens[i] : (i === cur ? curChars : 0);
    if (rev <= 0 && i !== cur) {
      ctx.fillStyle = 'rgba(150,136,164,.30)';
      ctx.fillText(String(i + 1), x0 + 46, y);
      continue;
    }
    ctx.fillStyle = 'rgba(150,136,164,.45)';
    ctx.fillText(String(i + 1), x0 + 46, y);
    // code text
    ctx.textAlign = 'left';
    let x = x0 + 62;
    let left = rev;
    for (const [txt, col] of codeLines[i]) {
      if (left <= 0) break;
      const piece = txt.slice(0, left);
      left -= piece.length;
      if (col) { ctx.fillStyle = col; const draw = B.HAS_AR.test(piece) ? '\u200E' + piece : piece; ctx.fillText(draw, x, y); }
      x += ctx.measureText(piece).width;
    }
    if (i === cur && t < T.code[1]) {
      const blink = 0.55 + 0.45 * Math.sin(t * 6.5);
      ctx.fillStyle = `rgba(236,226,244,${blink})`;
      ctx.fillRect(x + 1, y - 9, 8, 18);
    }
    ctx.textAlign = 'right';
  }
  ctx.textAlign = 'left';
}

/* ---------------- letter card ---------------- */
let panelScroll = 0;

function buildCard() {
  const maxW = 468;
  const text = (CFG.msg || '').replace(/[ \t]+/g, ' ').trim();
  const g = makeCanvas(10, 10).getContext('2d');
  let size = 34, lines = [];
  for (; size >= 19; size--) {
    g.font = `400 ${size}px 'Noto Naskh Arabic','SF Arabic','Geeza Pro',Georgia,serif`;
    lines = wrapText(g, text, maxW);
    if (lines.length <= 7) break;
  }
  cardFont = size;
  return lines;
}

function wrapText(g, text, maxW) {
  const out = [];
  for (const para of text.split('\n')) {
    const words = para.split(' ').filter(Boolean);
    let cur = '';
    for (const w of words) {
      const test = cur ? cur + ' ' + w : w;
      if (g.measureText(test).width > maxW && cur) { out.push(cur); cur = w; }
      else cur = test;
    }
    if (cur) out.push(cur);
  }
  return out;
}

function drawCard(t) {
  const p = smooth(T.cardIn[0], T.cardIn[1], t) * (1 - smooth(T.cardOut[0], T.cardOut[1], t));
  if (p <= 0.002) return;
  const [x0, y0, x1, y1] = CARD;
  const s = 0.94 + 0.06 * easeOut(p);
  ctx.save();
  ctx.globalAlpha = p;
  ctx.translate(W / 2, (y0 + y1) / 2); ctx.scale(s, s); ctx.translate(-W / 2, -(y0 + y1) / 2);

  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 44; ctx.shadowOffsetY = 18;
  roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 26);
  ctx.fillStyle = '#fdf9f3'; ctx.fill();
  ctx.shadowColor = 'transparent';
  const paper = ctx.createLinearGradient(x0, y0, x1, y1);
  paper.addColorStop(0, 'rgba(255,255,255,.9)');
  paper.addColorStop(0.6, 'rgba(252,246,236,.35)');
  paper.addColorStop(1, 'rgba(238,228,212,.5)');
  ctx.fillStyle = paper; ctx.fill();
  ctx.strokeStyle = 'rgba(196,166,120,.35)'; ctx.lineWidth = 1.2;
  roundRect(ctx, x0 + 1, y0 + 1, x1 - x0 - 2, y1 - y0 - 2, 25); ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

  // header
  ctx.fillStyle = '#b3202f';
  ctx.font = "800 33px 'SF Arabic','Geeza Pro','Noto Kufi Arabic',Tahoma,sans-serif";
  ctx.fillText('إلى ' + (CFG.name || ''), W / 2, y0 + 74);

  // gold rule
  const ruleW = 74 * easeOut(smooth(T.cardIn[0] + 0.25, T.cardIn[1] + 0.5, t));
  if (ruleW > 1) {
    const gg = ctx.createLinearGradient(W / 2 - ruleW, 0, W / 2 + ruleW, 0);
    gg.addColorStop(0, 'rgba(216,180,90,0)');
    gg.addColorStop(0.5, 'rgba(198,158,74,.85)');
    gg.addColorStop(1, 'rgba(216,180,90,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(W / 2 - ruleW, y0 + 108, ruleW * 2, 1.6);
  }

  // poem
  const lh = cardFont * 1.72;
  const startY = y0 + 168;
  const totalH = cardLines.length * lh;
  const oy = Math.max(0, (300 - totalH) / 2);
  ctx.font = `400 ${cardFont}px 'Noto Naskh Arabic','SF Arabic','Geeza Pro',Georgia,serif`;
  ctx.fillStyle = '#3b2b2b';
  cardLines.forEach((line, i) => {
    const lt = T.poem[0] + i * 0.36;
    const a = smooth(lt, lt + 0.5, t);
    if (a <= 0.01) return;
    ctx.globalAlpha = p * a;
    ctx.fillText(line, W / 2, startY + oy + i * lh + (1 - a) * 10);
  });
  ctx.globalAlpha = p;

  // closing line
  const ca = smooth(T.closing[0], T.closing[1], t);
  if (ca > 0.01) {
    ctx.globalAlpha = p * ca;
    ctx.font = "700 21px 'SF Arabic','Geeza Pro','Noto Kufi Arabic',Tahoma,sans-serif";
    ctx.fillStyle = '#b3202f';
    ctx.fillText('والدنيا كلها تفداك', W / 2, y1 - 104);
  }
  ctx.globalAlpha = p;

  // footer
  if ((CFG.from || '').trim()) {
    ctx.font = "600 18px 'SF Arabic','Geeza Pro','Noto Kufi Arabic',Tahoma,sans-serif";
    ctx.fillStyle = '#9c8779';
    const who = CFG.from.trim();
    ctx.fillText(/^من\s/.test(who) ? who : 'من ' + who, W / 2, y1 - 52);
  }
  ctx.direction = 'ltr';
  ctx.restore();
  ctx.globalAlpha = 1;
}

/* ---------------- frame ---------------- */
function render(t) {
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(bgLayer, 0, 0, W, H);
  drawBokeh(t);
  drawSpark(t);
  if (t < T.part[1]) drawParticles(t);
  drawBouquet(t);
  drawButterfly(t);
  drawPanel(t);
  drawCard(t);

  const black = Math.max(1 - smooth(T.fadeIn[0], T.fadeIn[1], t),
                         smooth(T.fadeOut[0], T.fadeOut[1], t));
  if (black > 0.002) {
    ctx.fillStyle = `rgba(14,8,16,${black})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/* ---------------- loop ---------------- */
function loop(now) {
  if (!running) return;
  const t = (now - startedAt) / 1000;
  tNow = t;
  render(Math.min(t, DUR));
  if (t >= DUR) {
    running = false;
    if (onEndCb) { const cb = onEndCb; onEndCb = null; cb(); }
    setTimeout(() => { if (!running) render(16.9); }, 600);
    return;
  }
  rafId = requestAnimationFrame(loop);
}

function init(cfg) {
  Object.assign(CFG, cfg);
  bgLayer = buildBackground();
  const rnd = mulberry32(9);
  bokeh = [];
  for (let i = 0; i < 42; i++) {
    bokeh.push({ x: rnd() * W, y: rnd() * H, r: 9 + rnd() * 24, a: 0.05 + rnd() * 0.12,
                 sp: 3 + rnd() * 8, ph: rnd() * 6.28 });
  }
  sparks = [];
  for (let i = 0; i < 78; i++) {
    sparks.push({ x: rnd() * W, y: rnd() * H, r: 0.9 + rnd() * 1.5,
                  a: 0.3 + rnd() * 0.55, ph: rnd() * 6.28, fr: 0.7 + rnd() * 2 });
  }
  glowSpr = sprite(26, 'rgba(255,248,240,.95)', 'rgba(255,214,190,.30)');
  roseSpr = sprite(26, 'rgba(255,206,206,.95)', 'rgba(226,60,72,.34)');
  greenSpr = sprite(26, 'rgba(206,236,206,.95)', 'rgba(64,140,86,.30)');
  bq = B.buildBouquet(CFG.name || 'مصطفى');
  const dw = 1140;
  const small = makeCanvas(dw, dw * bq.height / bq.width);
  const sg = small.getContext('2d');
  sg.imageSmoothingQuality = 'high';
  sg.drawImage(bq, 0, 0, small.width, small.height);
  bq = small;
  parts = buildParticles();
  const raw = buildCode();
  codeLines = raw.map(tokenize);
  charTimes = buildCharTimes(raw, T.code[0], T.code[1]);
  cardLines = buildCard();
  panelScroll = 0;
  render(0);
}

function play(onEnd) {
  running = false;
  cancelAnimationFrame(rafId);
  onEndCb = onEnd || null;
  panelScroll = 0;
  startedAt = performance.now();
  running = true;
  rafId = requestAnimationFrame(loop);
}

function renderAt(t) { render(clamp(t, 0, DUR)); }

window.SCENE = { init, play, renderAt, CFG, T, DUR, canvas: cv, isPlaying: () => running };
})();
