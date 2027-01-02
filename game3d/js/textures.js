import * as THREE from '../vendor/three.module.js?v=66d72f1416';

// Procedural textures and the shop-sign atlas. Everything here is drawn on a 2D canvas
// at boot; nothing is downloaded.

function makeWallTexture() {
  // one texture tile = one storey (3.0 m) x ~4.2 m of wall: floor slab line, plaster,
  // a real window with reveal, frame, sill and grille. UVs repeat per storey in prism().
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  // plaster grain and damp stains
  for (let i = 0; i < 1100; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    g.fillStyle = 'rgba(150,128,96,' + (0.03 + Math.random() * 0.06) + ')';
    g.fillRect(x, y, 2, 2);
  }
  for (let i = 0; i < 5; i++) {
    const x = Math.random() * S, w = 8 + Math.random() * 22, h = 20 + Math.random() * 60;
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, 'rgba(120,100,70,0.14)');
    grd.addColorStop(1, 'rgba(120,100,70,0)');
    g.fillStyle = grd; g.fillRect(x, S - h, w, h);
  }
  // floor slab line at the top of the storey
  g.fillStyle = 'rgba(255,255,255,0.42)'; g.fillRect(0, 0, S, 5);
  g.fillStyle = 'rgba(80,64,44,0.28)'; g.fillRect(0, 5, S, 3);
  // window: recess shadow, frame, glass, mullion, grille, sill
  const wx = 20, winY = 32, ww = 52, wh = 54;
  g.fillStyle = 'rgba(40,32,22,0.45)'; g.fillRect(wx - 5, winY - 5, ww + 10, wh + 10);
  g.fillStyle = '#b9b2a2'; g.fillRect(wx - 3, winY - 3, ww + 6, wh + 6);
  g.fillStyle = '#2e3438'; g.fillRect(wx, winY, ww, wh);
  g.fillStyle = 'rgba(150,180,200,0.35)'; g.fillRect(wx + 3, winY + 3, ww - 6, 14);
  g.fillStyle = 'rgba(185,178,162,0.95)';
  g.fillRect(wx + ww / 2 - 1, winY, 2, wh);
  g.fillRect(wx, winY + wh / 2 - 1, ww, 2);
  // grille bars on some windows
  if (Math.random() > 0.45) {
    g.fillStyle = 'rgba(30,30,30,0.55)';
    for (let i = 4; i < ww; i += 9) g.fillRect(wx + i, winY, 1, wh);
  }
  g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(wx - 6, winY + wh + 3, ww + 12, 3);
  g.fillStyle = 'rgba(50,40,28,0.30)'; g.fillRect(wx - 6, winY + wh + 6, ww + 12, 4);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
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
