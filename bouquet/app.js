/* app.js — procedural artwork for the bouquet scene (no external assets) */
(() => {
'use strict';

const W = 720, H = 1280;

/* ---------- utils ---------- */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const easeOut = x => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}
const rgbStr = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const HAS_AR = /[\u0600-\u06FF]/;

/* ---------- roses ---------- */
function petalPath(g, rIn, rOut, a0, a1, bulge, steps = 20) {
  g.beginPath();
  for (let i = 0; i <= steps; i++) {
    const u = i / steps, a = lerp(a0, a1, u);
    const r = rOut * (1 + bulge * Math.sin(Math.PI * u));
    const x = r * Math.cos(a), y = r * Math.sin(a);
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  for (let i = steps; i >= 0; i--) {
    const u = i / steps, a = lerp(a0, a1, u);
    const r = rIn * (1 + 0.12 * Math.sin(Math.PI * u));
    g.lineTo(r * Math.cos(a), r * Math.sin(a));
  }
  g.closePath();
}

function drawRose(size, seed, pal) {
  const S = Math.max(30, Math.round(size * 2.2));
  const c = makeCanvas(S, S), g = c.getContext('2d');
  const rnd = mulberry32(seed);
  const R = S * 0.47;
  const dark = pal[0], mid = pal[1], lite = pal[2];

  g.translate(S / 2, S / 2);
  g.rotate(rnd() * 6.283);
  g.scale(1, 0.94);

  const rings = [[1.00, 5, 0.54], [0.78, 5, 0.50], [0.55, 4, 0.44], [0.33, 3, 0.38]];
  rings.forEach(([f, n, rin], ri) => {
    const rOut = R * f, rIn = rOut * rin;
    const off = ri * 0.74 + rnd() * 0.4;
    for (let k = 0; k < n; k++) {
      const a0 = off + (k * 2 * Math.PI) / n;
      const a1 = a0 + (2 * Math.PI / n) * 1.03;
      const bulge = 0.09 + 0.13 * (1 - f);
      const base = mix3(dark, mid, clamp((1 - f) * 1.1 + 0.08, 0, 1));
      const shade = mix3(base, (k % 2 ? lite : dark), k % 2 ? 0.16 : 0.12);
      const am = (a0 + a1) / 2;

      // body of the petal
      g.fillStyle = rgbStr(shade);
      petalPath(g, rIn, rOut, a0, a1, bulge);
      g.fill();

      // soft inner shadow toward the heart of the flower
      const sh = g.createRadialGradient(0, 0, rIn * 0.55, 0, 0, rOut * 1.05);
      sh.addColorStop(0, 'rgba(46,0,12,.22)');
      sh.addColorStop(0.45, 'rgba(46,0,12,.06)');
      sh.addColorStop(1, 'rgba(40,0,10,0)');
      g.fillStyle = sh;
      petalPath(g, rIn, rOut, a0, a1, bulge);
      g.fill();

      // dark edge + light rim on the outer edge
      g.strokeStyle = 'rgba(44,0,10,.44)';
      g.lineWidth = Math.max(1, S * 0.011);
      petalPath(g, rIn, rOut, a0, a1, bulge);
      g.stroke();

      g.beginPath();
      for (let i = 0; i <= 20; i++) {
        const u = i / 20, a = lerp(a0, a1, u);
        const rr = rOut * (1 + bulge * Math.sin(Math.PI * u)) * 0.985;
        const x = rr * Math.cos(a), y = rr * Math.sin(a);
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.strokeStyle = rgbStr(mix3(shade, lite, 0.62), 0.78);
      g.lineWidth = Math.max(1, S * 0.008);
      g.stroke();
    }
  });

  // tight centre
  for (let i = 0; i < 5; i++) {
    const rr = R * 0.22 * (1 - i / 7), a0 = i * 1.55;
    g.fillStyle = rgbStr(mix3(dark, mid, 0.22 + i * 0.08));
    petalPath(g, rr * 0.32, rr, a0, a0 + 2.7, 0.22, 12);
    g.fill();
    g.strokeStyle = 'rgba(44,0,10,.5)'; g.lineWidth = Math.max(1, S * 0.009); g.stroke();
  }

  // gentle overall light, not a glossy sphere
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  const key = g.createLinearGradient(S * 0.15, S * 0.05, S * 0.85, S);
  key.addColorStop(0, 'rgba(255,222,214,.26)');
  key.addColorStop(0.5, 'rgba(255,255,255,0)');
  key.addColorStop(1, 'rgba(34,0,10,.20)');
  g.fillStyle = key; g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'source-over';
  return c;
}

/* ---------- leaves ---------- */
function drawLeaf(len, wid, ang) {
  const L = Math.round(len * 2), Wd = Math.round(wid * 2);
  const c = makeCanvas(L, Wd), g = c.getContext('2d');
  const cy = Wd / 2;
  g.beginPath();
  for (let i = 0; i <= 26; i++) { const u = i / 26; const x = u * L, y = cy - (Wd * 0.95) * Math.pow(Math.sin(Math.PI * u), 0.8); i ? g.lineTo(x, y) : g.moveTo(x, y); }
  for (let i = 26; i >= 0; i--) { const u = i / 26; const x = u * L, y = cy + (Wd * 0.95) * Math.pow(Math.sin(Math.PI * u), 0.8); g.lineTo(x, y); }
  g.closePath();
  const grd = g.createLinearGradient(0, 0, 0, Wd);
  grd.addColorStop(0, '#2f5f3c'); grd.addColorStop(0.5, '#43814e'); grd.addColorStop(1, '#1e3f28');
  g.fillStyle = grd; g.fill();
  g.strokeStyle = 'rgba(18,44,26,.7)'; g.lineWidth = 1.6; g.stroke();
  g.strokeStyle = 'rgba(160,204,160,.3)'; g.lineWidth = 1.3;
  g.beginPath(); g.moveTo(0, cy); g.lineTo(L, cy); g.stroke();
  const out = makeCanvas(Wd, Wd), og = out.getContext('2d');
  og.translate(Wd / 2, Wd / 2); og.rotate(ang);
  og.drawImage(c, -L / 2, -Wd / 2, L, Wd);
  return out;
}

/* ---------- butterfly ---------- */
function drawButterfly(S, flap) {
  const c = makeCanvas(S, S), g = c.getContext('2d');
  const cx = S / 2, cy = S / 2, w = S * 0.47 * (0.20 + 0.80 * flap);
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(cx + s * S * 0.02, cy - S * 0.01);
    g.bezierCurveTo(cx + s * w * 0.30, cy - S * 0.50, cx + s * w * 0.98, cy - S * 0.44, cx + s * w * 0.92, cy - S * 0.08);
    g.bezierCurveTo(cx + s * w * 0.88, cy + S * 0.10, cx + s * w * 0.42, cy + S * 0.11, cx + s * S * 0.02, cy + S * 0.03);
    g.closePath();
    const gr = g.createLinearGradient(cx, cy - S * 0.45, cx + s * w, cy + S * 0.12);
    gr.addColorStop(0, '#8dc0ff'); gr.addColorStop(0.45, '#3f74e8'); gr.addColorStop(1, '#1c3ea6');
    g.fillStyle = gr; g.fill();
    g.beginPath();
    g.moveTo(cx + s * S * 0.02, cy + S * 0.03);
    g.bezierCurveTo(cx + s * w * 0.66, cy + S * 0.02, cx + s * w * 0.66, cy + S * 0.40, cx + s * S * 0.12, cy + S * 0.34);
    g.bezierCurveTo(cx + s * S * 0.03, cy + S * 0.28, cx + s * S * 0.01, cy + S * 0.12, cx + s * S * 0.02, cy + S * 0.03);
    g.closePath();
    const gr2 = g.createLinearGradient(cx, cy, cx + s * w * 0.6, cy + S * 0.34);
    gr2.addColorStop(0, '#6a9bf4'); gr2.addColorStop(1, '#1e3f9a');
    g.fillStyle = gr2; g.fill();
    g.fillStyle = 'rgba(255,255,255,.9)';
    g.beginPath(); g.ellipse(cx + s * w * 0.55, cy - S * 0.20, S * 0.048, S * 0.058, s * 0.5, 0, 7); g.fill();
    g.beginPath(); g.ellipse(cx + s * w * 0.40, cy + S * 0.17, S * 0.03, S * 0.036, 0, 0, 7); g.fill();
  }
  g.fillStyle = '#221c30';
  g.beginPath(); g.ellipse(cx, cy + S * 0.04, S * 0.026, S * 0.18, 0, 0, 7); g.fill();
  g.beginPath(); g.ellipse(cx, cy - S * 0.14, S * 0.048, S * 0.058, 0, 0, 7); g.fill();
  for (const s of [-1, 1]) {
    g.strokeStyle = '#221c30'; g.lineWidth = Math.max(1, S * 0.013);
    g.beginPath(); g.moveTo(cx + s * S * 0.02, cy - S * 0.16);
    g.quadraticCurveTo(cx + s * S * 0.11, cy - S * 0.31, cx + s * S * 0.15, cy - S * 0.29);
    g.stroke();
  }
  return c;
}

/* ---------- teddy ---------- */
function drawBear(S) {
  const c = makeCanvas(S, S * 1.12), g = c.getContext('2d');
  const cx = S / 2, fur = '#f9f3ea', furS = '#e7dccd';
  for (const s of [-1, 1]) {
    g.fillStyle = fur; g.beginPath(); g.arc(cx + s * S * 0.27, S * 0.21, S * 0.125, 0, 7); g.fill();
    g.fillStyle = '#f0c4c0'; g.beginPath(); g.arc(cx + s * S * 0.27, S * 0.21, S * 0.065, 0, 7); g.fill();
  }
  g.fillStyle = furS; g.beginPath(); g.ellipse(cx, S * 0.94, S * 0.29, S * 0.18, 0, 0, 7); g.fill();
  g.fillStyle = fur; g.beginPath(); g.ellipse(cx, S * 0.46, S * 0.31, S * 0.29, 0, 0, 7); g.fill();
  g.beginPath(); g.ellipse(cx, S * 0.86, S * 0.25, S * 0.19, 0, 0, 7); g.fill();
  g.fillStyle = '#fdf9f4'; g.beginPath(); g.ellipse(cx, S * 0.545, S * 0.145, S * 0.11, 0, 0, 7); g.fill();
  g.fillStyle = '#6b5049'; g.beginPath(); g.ellipse(cx, S * 0.518, S * 0.052, S * 0.04, 0, 0, 7); g.fill();
  g.strokeStyle = '#6b5049'; g.lineWidth = Math.max(1, S * 0.013);
  g.beginPath(); g.moveTo(cx, S * 0.548); g.lineTo(cx, S * 0.59); g.stroke();
  g.beginPath(); g.arc(cx - S * 0.033, S * 0.59, S * 0.033, 0, Math.PI); g.stroke();
  g.beginPath(); g.arc(cx + S * 0.033, S * 0.59, S * 0.033, 0, Math.PI); g.stroke();
  for (const s of [-1, 1]) {
    g.fillStyle = '#3c2c28';
    g.beginPath(); g.ellipse(cx + s * S * 0.14, S * 0.418, S * 0.04, S * 0.048, 0, 0, 7); g.fill();
    g.fillStyle = '#fff';
    g.beginPath(); g.arc(cx + s * S * 0.14 + S * 0.012, S * 0.405, S * 0.013, 0, 7); g.fill();
  }
  g.fillStyle = '#f6efe6'; g.beginPath(); g.ellipse(cx, S * 0.87, S * 0.10, S * 0.07, 0, 0, 7); g.fill();
  return c;
}

/* ---------- bouquet ----------
   canvas 760 x 820: head 0..560, wrap 540..820 */
const BQ_W = 760, BQ_H = 820, BQ_S = 1.7;

function buildBouquet(name) {
  const c = makeCanvas(BQ_W * BQ_S, BQ_H * BQ_S), g = c.getContext('2d');
  g.scale(BQ_S, BQ_S);
  const rnd = mulberry32(11);
  const CX = 380, CY = 292;

  // ---- back paper ----
  g.beginPath();
  g.moveTo(302, 542);
  g.bezierCurveTo(214, 620, 138, 740, 112, 830);
  g.lineTo(648, 830);
  g.bezierCurveTo(622, 740, 546, 620, 458, 542);
  g.closePath();
  const bp = g.createLinearGradient(0, 540, 0, 830);
  bp.addColorStop(0, '#d2c5b0'); bp.addColorStop(0.55, '#c3b49f'); bp.addColorStop(1, '#ab9c88');
  g.fillStyle = bp; g.fill();
  g.save(); g.clip();
  for (let i = 0; i < 9; i++) {
    g.strokeStyle = i % 2 ? 'rgba(255,255,255,.18)' : 'rgba(120,102,86,.18)';
    g.lineWidth = 11; g.beginPath();
    g.moveTo(lerp(306, 454, i / 8), 546);
    g.quadraticCurveTo(lerp(228, 534, i / 8), 700, lerp(124, 636, i / 8), 840);
    g.stroke();
  }
  g.restore();

  // ---- front wrap ----
  g.beginPath();
  g.moveTo(296, 442);
  for (let i = 1; i <= 8; i++) {
    const u = i / 8;
    g.lineTo(lerp(296, 464, u), 442 + 14 * Math.sin(u * Math.PI * 1.05));
  }
  g.bezierCurveTo(494, 596, 528, 742, 540, 830);
  g.lineTo(220, 830);
  g.bezierCurveTo(232, 742, 266, 596, 296, 442);
  g.closePath();
  const fp = g.createLinearGradient(210, 545, 520, 830);
  fp.addColorStop(0, '#fcf7ec'); fp.addColorStop(0.45, '#f3ebd9'); fp.addColorStop(1, '#ded0b8');
  g.fillStyle = fp; g.fill();
  g.save(); g.clip();
  for (let i = 0; i < 10; i++) {
    const u = i / 9;
    g.strokeStyle = i % 2 ? 'rgba(206,190,164,.38)' : 'rgba(255,255,255,.5)';
    g.lineWidth = 6.5;
    g.beginPath();
    g.moveTo(lerp(300, 460, u), 452);
    g.quadraticCurveTo(lerp(252, 508, u), 660, lerp(200, 552, u), 840);
    g.stroke();
  }
  const sh2 = g.createRadialGradient(CX, 470, 16, CX, 470, 180);
  sh2.addColorStop(0, 'rgba(92,60,56,.4)'); sh2.addColorStop(1, 'rgba(92,60,56,0)');
  g.fillStyle = sh2; g.fillRect(160, 400, 460, 190);
  g.restore();

  // ---- leaves ----
  const leaves = [[-2.6, 150, 40, 212, 400], [-2.1, 164, 42, 190, 452], [-0.58, 158, 40, 552, 402],
                  [-1.02, 168, 42, 576, 452], [-1.57, 140, 36, 384, 168], [-1.98, 138, 36, 272, 262],
                  [-1.1, 138, 36, 492, 258]];
  for (const [ang, ln, wd, x, y] of leaves) {
    const lf = drawLeaf(ln, wd, ang);
    g.drawImage(lf, x - lf.width / 2, y - lf.height / 2, lf.width, lf.height);
  }

  // ---- roses ----
  const centres = [];
  const rings = [[12, 196, 142, 104], [8, 124, 90, 100], [5, 56, 40, 94]];
  for (let ri = 0; ri < rings.length; ri++) {
    const [n, rx, ry, sz] = rings[ri];
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n + ri * 0.44 + (rnd() - 0.5) * 0.16;
      centres.push([CX + rx * Math.cos(a) * (0.93 + rnd() * 0.12),
                    CY + ry * Math.sin(a) * (0.93 + rnd() * 0.12),
                    sz * (0.84 + rnd() * 0.30)]);
    }
  }
  centres.push([CX, CY, 96]);
  centres.sort((a, b) => a[1] - b[1]);

  // soft shadow under the whole head
  const sh = g.createRadialGradient(CX, CY + 40, 40, CX, CY + 40, 300);
  sh.addColorStop(0, 'rgba(52,14,26,.35)'); sh.addColorStop(1, 'rgba(52,14,26,0)');
  g.fillStyle = sh; g.beginPath(); g.ellipse(CX, CY + 30, 280, 210, 0, 0, 7); g.fill();

  const pals = [
    [[110, 16, 32], [216, 48, 62], [252, 130, 122]],
    [[124, 22, 38], [228, 60, 70], [255, 150, 138]],
    [[98, 12, 28], [200, 38, 54], [246, 116, 114]],
    [[116, 18, 34], [222, 54, 66], [254, 142, 130]],
  ];
  centres.forEach(([x, y, sz], i) => {
    g.fillStyle = 'rgba(40,8,18,.30)';
    g.beginPath(); g.ellipse(x + 4, y + 8, sz * 0.52, sz * 0.44, 0, 0, 7); g.fill();
    const r = drawRose(sz, 100 + i * 7, pals[i % 4]);
    g.drawImage(r, x - sz / 2, y - sz / 2, sz, sz);
  });

  // ---- baby's breath ----
  for (let cl = 0; cl < 15; cl++) {
    const a = (cl / 15) * Math.PI * 2 + 0.3;
    const bx = CX + 212 * Math.cos(a), by = CY + 152 * Math.sin(a);
    for (let k = 0; k < 4; k++) {
      const rr = 1.8 + rnd() * 2;
      g.fillStyle = `rgba(252,248,240,${0.5 + rnd() * 0.4})`;
      g.beginPath(); g.arc(bx + (rnd() - 0.5) * 30, by + (rnd() - 0.5) * 24, rr, 0, 7); g.fill();
    }
  }

  // ---- ribbon ----
  const gold = ['#f2dba6', '#d8b45a', '#a9813a'];
  g.beginPath(); g.moveTo(298, 430); g.quadraticCurveTo(CX, 418, 462, 430);
  g.lineTo(462, 468); g.quadraticCurveTo(CX, 480, 298, 468); g.closePath();
  const rgd = g.createLinearGradient(0, 418, 0, 482);
  rgd.addColorStop(0, gold[0]); rgd.addColorStop(0.55, gold[1]); rgd.addColorStop(1, gold[2]);
  g.fillStyle = rgd; g.fill();
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(CX, 448);
    g.bezierCurveTo(CX + s * 36, 388, CX + s * 106, 396, CX + s * 98, 444);
    g.bezierCurveTo(CX + s * 92, 478, CX + s * 32, 466, CX, 448);
    g.closePath();
    const lg = g.createLinearGradient(CX, 388, CX + s * 100, 480);
    lg.addColorStop(0, gold[0]); lg.addColorStop(1, gold[2]);
    g.fillStyle = lg; g.fill();
    g.strokeStyle = 'rgba(118,86,30,.32)'; g.lineWidth = 1.4; g.stroke();
  }
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(CX + s * 8, 462);
    g.bezierCurveTo(CX + s * 32, 516, CX + s * 20, 556, CX + s * 38, 586);
    g.lineTo(CX + s * 12, 580);
    g.bezierCurveTo(CX + s * 2, 542, CX + s * 7, 500, CX + s * 2, 466);
    g.closePath();
    g.fillStyle = s < 0 ? gold[1] : gold[2];
    g.fill();
  }
  g.fillStyle = gold[0];
  g.beginPath(); g.ellipse(CX, 450, 22, 17, 0, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,248,220,.6)';
  g.beginPath(); g.ellipse(CX - 5, 445, 9, 6, -0.4, 0, 7); g.fill();

  g.restore();

  // ---- name tag ----
  const tagW = 152, tagH = 96;
  const tag = makeCanvas(tagW * 2, tagH * 2), tg = tag.getContext('2d');
  tg.scale(2, 2);
  tg.fillStyle = '#fcf3dd'; tg.strokeStyle = '#cdaa6c'; tg.lineWidth = 1.6;
  const r = 9;
  tg.beginPath();
  tg.moveTo(r, 0); tg.arcTo(tagW, 0, tagW, tagH, r); tg.arcTo(tagW, tagH, 0, tagH, r);
  tg.arcTo(0, tagH, 0, 0, r); tg.arcTo(0, 0, tagW, 0, r); tg.closePath();
  tg.fill(); tg.stroke();
  tg.fillStyle = '#e2cba4'; tg.beginPath(); tg.arc(tagW / 2, 9, 4.5, 0, 7); tg.fill();
  tg.textAlign = 'center'; tg.textBaseline = 'middle';
  const fsz = fitFont(tg, name, 700, "'SF Arabic','Geeza Pro','Noto Kufi Arabic',Tahoma,sans-serif", tagW - 26, 21, 11);
  tg.font = `700 ${fsz}px 'SF Arabic','Geeza Pro','Noto Kufi Arabic',Tahoma,sans-serif`;
  tg.fillStyle = '#7d3f22';
  tg.fillText(name, tagW / 2, tagH / 2 + 6, tagW - 18);
  g.save();
  g.strokeStyle = 'rgba(240,226,196,.9)'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(452, 500); g.quadraticCurveTo(500, 540, 494, 580); g.stroke();
  g.translate(496, 626); g.rotate(0.14);
  g.drawImage(tag, -tagW / 2, -tagH / 2, tagW, tagH);
  g.restore();

  // ---- teddy at the base ----
  const bear = drawBear(96);
  g.drawImage(bear, 296 - 48, 690 - 52, 96, 96 * 1.12);

  return c;
}

function fitFont(g, text, weight, family, maxW, start, min) {
  let size = start;
  for (; size > min; size--) {
    g.font = `${weight} ${size}px ${family}`;
    if (g.measureText(text).width <= maxW) break;
  }
  return size;
}

window.BQ = { W, H, BQ_W, BQ_H, buildBouquet, drawRose, drawButterfly, drawBear, drawLeaf,
  makeCanvas, clamp, lerp, smooth, easeOut, mulberry32, mix3, rgbStr, HAS_AR };
})();
