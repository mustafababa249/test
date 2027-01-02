import * as THREE from '../vendor/three.module.js';

// Procedural textures and the shop-sign atlas. Everything here is drawn on a 2D canvas
// at boot; nothing is downloaded.

function makeWallTexture() {
  // One tile = one storey (3.0 m) x ~4.2 m of wall. Drawn in code: no download, and the
  // contrast is pushed hard because at 30-60 m a phone screen washes a subtle texture
  // out into a flat box. Deep window recess, light frame, sill, slab shadow, grille.
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  // plaster grain
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    g.fillStyle = 'rgba(140,118,86,' + (0.02 + Math.random() * 0.07) + ')';
    g.fillRect(x, y, 2, 2);
  }
  // damp stains running down from the slab line
  for (let i = 0; i < 6; i++) {
    const x = Math.random() * S, w = 14 + Math.random() * 34, h = 40 + Math.random() * 110;
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, 'rgba(110,90,62,0.20)');
    grd.addColorStop(1, 'rgba(110,90,62,0)');
    g.fillStyle = grd; g.fillRect(x, 0, w, h);
  }
  // floor slab: a dark shadow line under the slab, a lit edge on top of it
  g.fillStyle = 'rgba(58,46,32,0.55)'; g.fillRect(0, 0, S, 10);
  g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(0, 10, S, 4);
  g.fillStyle = 'rgba(90,72,50,0.18)'; g.fillRect(0, 14, S, 10);
  // window: deep reveal, frame, glass, mullion, grille, sill with its own shadow
  const wx = 40, winY = 64, ww = 104, wh = 108;
  g.fillStyle = 'rgba(28,22,14,0.72)'; g.fillRect(wx - 10, winY - 10, ww + 20, wh + 20);
  g.fillStyle = '#cfc7b4'; g.fillRect(wx - 6, winY - 6, ww + 12, wh + 12);
  const glass = g.createLinearGradient(0, winY, 0, winY + wh);
  glass.addColorStop(0, '#1b2429');
  glass.addColorStop(0.55, '#2b3a42');
  glass.addColorStop(1, '#151d21');
  g.fillStyle = glass; g.fillRect(wx, winY, ww, wh);
  g.fillStyle = 'rgba(168,205,228,0.42)'; g.fillRect(wx + 4, winY + 4, ww - 8, 26);
  g.fillStyle = 'rgba(232,226,210,0.95)';
  g.fillRect(wx + ww / 2 - 2, winY, 4, wh);
  g.fillRect(wx, winY + wh / 2 - 2, ww, 4);
  if (Math.random() > 0.4) {
    g.fillStyle = 'rgba(22,22,22,0.62)';
    for (let i = 6; i < ww; i += 11) g.fillRect(wx + i, winY, 2, wh);
  }
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(wx - 12, winY + wh + 8, ww + 24, 6);
  g.fillStyle = 'rgba(42,32,20,0.45)'; g.fillRect(wx - 12, winY + wh + 14, ww + 24, 9);
  // an AC unit under some windows: the small thing that makes a wall look lived in
  if (Math.random() > 0.55) {
    const ax = wx + ww - 26, ay = winY + wh + 26;
    g.fillStyle = 'rgba(30,26,20,0.35)'; g.fillRect(ax + 3, ay + 3, 42, 26);
    g.fillStyle = '#c9c6bc'; g.fillRect(ax, ay, 42, 26);
    g.fillStyle = 'rgba(90,90,86,0.75)'; g.fillRect(ax + 3, ay + 4, 36, 3);
    g.fillStyle = 'rgba(70,70,66,0.55)';
    for (let i = 6; i < 38; i += 5) g.fillRect(ax + i, ay + 9, 2, 13);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeNoiseTexture(base, amp, size) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < size * size * 0.6; i++) {
    const v = Math.random();
    g.fillStyle = 'rgba(' + (v > 0.5 ? '255,255,255,' : '0,0,0,') + (Math.random() * amp) + ')';
    g.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const SHOP_NAMES = ['بقالة الأمين','صيدلية النيل','مخبز الخرطوم','حلاق السلام','ورشة النور','كافتيريا الوادي','قطع غيار','موبايلات','عصائر طبيعية','ملابس جاهزة','مطعم الشرق','مكتبة الجامعة','كهرباء ومنزل','سباكة عامة','أفران الخرطوم','تمر وقهوة','عطارة','كوشة','فول وطعمية','شاي وقهوة','تصليح دراجات','أحذية','حلويات','بقالة','مخبز','صيدلية','ورشة','مطعم'];

const SIGN_COLORS = [['#1f6f78','#f2e9da'],['#8c2f2f','#f7f1e6'],['#2f4c7a','#f7f1e6'],['#b0762f','#17140f'],['#f2e9da','#17140f'],['#2d6a4f','#f7f1e6'],['#5b3a6e','#f7f1e6'],['#c9b394','#17140f']];

const ATLAS_NX = 4, ATLAS_NY = 14, ATLAS_CELLS = ATLAS_NX * ATLAS_NY;

function makeSignAtlas(shops) {
  // cells are wide, not square: a shopfront sign is roughly 5 m by 0.85 m, so square
  // cells would smear the letters sideways when they land on the wall
  const CW = 512, CH = 128, NX = ATLAS_NX, NY = ATLAS_NY;
  const c = document.createElement('canvas'); c.width = CW * NX; c.height = CH * NY;
  const g = c.getContext('2d');
  g.fillStyle = '#e9e2d4'; g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < NX * NY; i++) {
    const col = i % NX, row = (i / NX) | 0;
    const x = col * CW, y = row * CH;
    const pal = SIGN_COLORS[i % SIGN_COLORS.length];
    const src = shops && shops.length ? shops[i % shops.length] : null;
    const name = src ? src.name : SHOP_NAMES[i % SHOP_NAMES.length];
    g.fillStyle = (src && src.bg) || pal[0]; g.fillRect(x + 2, y + 2, CW - 4, CH - 4);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3; g.strokeRect(x + 5, y + 5, CW - 10, CH - 10);
    g.fillStyle = (src && src.fg) || pal[1];
    let fs = 74;
    g.font = 'bold ' + fs + 'px Khat,"Noto Kufi Arabic","Noto Sans Arabic",sans-serif';
    while (g.measureText(name).width > CW - 34 && fs > 22) { fs -= 2; g.font = 'bold ' + fs + 'px Khat,"Noto Kufi Arabic","Noto Sans Arabic",sans-serif'; }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(name, x + CW / 2, y + CH / 2 + 2);
    g.fillStyle = 'rgba(255,255,255,0.10)';
    g.fillRect(x + 8, y + 8, CW - 16, 5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

function makeShutterTexture() {
  const W = 64, H = 64;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#9aa0a2'; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 4) {
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, y, W, 2);
    g.fillStyle = 'rgba(255,255,255,0.20)'; g.fillRect(0, y + 2, W, 1);
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = 'rgba(90,60,30,' + (0.05 + Math.random() * 0.12) + ')';
    g.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 6, 2 + Math.random() * 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function makeAwningTexture() {
  const W = 64, H = 32;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#e8e2d4' : '#c8b8a0';
    g.fillRect(i * (W / 8), 0, W / 8, H);
  }
  for (let i = 0; i < 60; i++) {
    g.fillStyle = 'rgba(120,90,50,' + (0.06 + Math.random() * 0.10) + ')';
    g.fillRect(Math.random() * W, Math.random() * H, 3, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function softDot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 1, 32, 32, 31);
  grd.addColorStop(0, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export { makeWallTexture, makeNoiseTexture, makeShutterTexture, makeAwningTexture, softDot, makeSignAtlas, SHOP_NAMES, SIGN_COLORS, ATLAS_NX, ATLAS_NY, ATLAS_CELLS };
