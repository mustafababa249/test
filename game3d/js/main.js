import * as THREE from '../vendor/three.module.js';

const $ = (s) => document.querySelector(s);
const TILE = 1024;
const VIEW_R = 1;
const MAX_TILES = 26;
let LAT0 = 0, LON0 = 0, MX = 1, MZ = 1;
let CLASSES = [], WIDTHS = {};
const EXIST = new Set();
const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service']);
let POIS = [];
let CITY = 'khartoum';
const CITIES = {
  khartoum:   { name: 'الخرطوم', start: [15.62277, 32.52441] },
  port_sudan: { name: 'بورتسودان', start: [19.6155, 37.2165] },
  wad_madani: { name: 'ودمدني', start: [14.4000, 33.5000] },
  atbara:     { name: 'عطبرة', start: [17.7050, 34.0100] },
};
let LANDMARKS = [];

const proj = (lat, lon) => [(lon - LON0) * MX, -(lat - LAT0) * MZ];

// ---------------------------------------------------------------- renderer
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

// art-direction pack "khartoum-afternoon" v1: colours, sun angles, fog ranges are the pack's own
const PAL = { sand: 0xc9b394, ochre: 0xb0762f, whitewash: 0xede4d3, shade: 0x5f6b78, water: 0x4a6a63 };
const HORIZON = 0xcbd3d4;
function sunDirFrom(elevDeg, azDeg) {
  const e = elevDeg * Math.PI / 180, a = azDeg * Math.PI / 180;
  return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a)).normalize();
}
// key intensity is scaled by KI to fit this renderer's ACES exposure; the pack's
// fill/key ratios, colours, angles and fog ranges are kept exactly. Night is lifted
// above the pack's 0.05 (architectural) so the street stays playable on a phone.
const KI = 1.6;
const TODS = {
  day:    { name: 'نهار', h: 13.0, key: 0xfff3e2, keyI: 1.7, fill: 0xd8d4c8, ratio: 0.50, zenith: 0x3d6ea8, horizon: 0xcbd3d4, fog: 0xe3d6c0, fogNear: 250, fogFar: 1400, elev: 58, az: 235, ortho: 110, orthoY: 110, ground: 0xc9b394, lamp: false },
  sunset: { name: 'غروب', h: 17.8, key: 0xff9a3c, keyI: 1.3, fill: 0xd0a184, ratio: 1.0, zenith: 0x2f4c7a, horizon: 0xe8b98a, fog: 0xe8b98a, fogNear: 220, fogFar: 1100, elev: 24, az: 268, ortho: 160, orthoY: 80, ground: 0xc9b394, lamp: false },
  night:  { name: 'ليل', h: 20.5, key: 0x9fb4d6, keyI: 0.75, fill: 0x4a5f88, ratio: 1.3, zenith: 0x0b1220, horizon: 0x1b2637, fog: 0x1a2434, fogNear: 120, fogFar: 600, elev: 50, az: 140, ortho: 110, orthoY: 110, ground: 0x8a8070, lamp: true },
};
let tod = 'day';
// one clock (0..24 h) drives sun, sky, fog, shadows and the night lights.
// The three buttons just move the clock; nothing else sets lighting.
let todHours = 13.0;
const TOD_STOPS = [
  [0, 'night'], [5.4, 'night'], [7.2, 'day'], [16.2, 'day'],
  [18.0, 'sunset'], [19.8, 'night'], [24, 'night'],
];
const lerpN = (a, b, t) => a + (b - a) * t;
const lerpC = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);
const scene = new THREE.Scene();
scene.background = new THREE.Color(HORIZON);
scene.fog = new THREE.Fog(0xcfc3ae, 200, 1200);
const isPortrait = () => innerHeight > innerWidth;
const camera = new THREE.PerspectiveCamera(isPortrait() ? 76 : 64, innerWidth / innerHeight, 0.4, 2600);

const hemi = new THREE.HemisphereLight(0x8fa3bf, 0xc9b394, 0.62);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff6e8, 2.6);
sun.position.copy(sunDirFrom(35, 259)).multiplyScalar(260);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -70;
sun.shadow.camera.right = 70;
sun.shadow.camera.top = 70;
sun.shadow.camera.bottom = -70;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 760;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.06;
scene.add(sun);
scene.add(sun.target);
let SUN_DIR = sunDirFrom(35, 259);

// sky dome (vertex-coloured gradient)
{
  const geo = new THREE.SphereGeometry(2200, 16, 10);
  const pos = geo.attributes.position;
  const cols = [];
  const top = new THREE.Color(0x3d6ea8), bot = new THREE.Color(HORIZON);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 2200;
    const t = Math.max(0, Math.min(1, (y + 0.15) / 1.1));
    const c = bot.clone().lerp(top, Math.pow(t, 0.75));
    cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false }));
  sky.renderOrder = -10;
  scene.add(sky);
  window.__sky = sky;
  window.__skyGeo = geo;
}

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

// --- shop data: the reference pack ships shops.json / awnings.json as top-level arrays.
// Anything missing or null falls back to the built-in list, so the street always builds.
let SHOP_DATA = null;     // [{name, type, style, bg, fg, band}]
let SHOPS = [];           // what the atlas and the wall pass actually use
let AWN_DATA = null;      // [{projection_ratio, ...}] parallel to SHOP_DATA when it lines up
const DEFAULT_BAND = 0.82;
const DEFAULT_AWNING = 1.45;

function normShops(arr) {
  if (!Array.isArray(arr)) return null;
  const out = [];
  for (const s of arr) {
    if (!s || typeof s !== 'object') continue;
    const name = (typeof s.name_ar === 'string' && s.name_ar.trim()) ? s.name_ar.trim()
      : (typeof s.name === 'string' && s.name.trim() ? s.name.trim() : null);
    if (!name) continue;
    const bhRaw = (typeof s.band_height_m === 'number') ? s.band_height_m : s.band_height;
    const bh = (typeof bhRaw === 'number' && isFinite(bhRaw) && bhRaw >= 0.4 && bhRaw <= 2.0) ? bhRaw : null;
    // hand-painted and painted read the same on the wall: flat lettering, no box
    const style = (s.style === 'panel' || s.style === 'lightbox') ? s.style : 'painted';
    out.push({
      name,
      type: (typeof s.type_ar === 'string' ? s.type_ar : (typeof s.type === 'string' ? s.type : null)),
      style,
      bg: typeof s.background === 'string' ? s.background : (typeof s.bg === 'string' ? s.bg : null),
      fg: typeof s.foreground === 'string' ? s.foreground : (typeof s.fg === 'string' ? s.fg : null),
      band: bh,
    });
  }
  return out.length ? out : null;
}
function normAwnings(arr) {
  if (!Array.isArray(arr)) return null;
  const out = [];
  for (const a of arr) {
    if (!a || typeof a !== 'object') { out.push({}); continue; }
    const pr = a.projection_ratio;
    const mat = typeof a.material_ar === 'string' ? a.material_ar : '';
    // a fabric door curtain hangs flat in the opening; it is not an outward awning
    const curtain = a.style === 'fabric' && /ستارة/.test(mat);
    out.push({
      ratio: (typeof pr === 'number' && isFinite(pr) && pr >= 0) ? pr : null,   // null = unknown
      kind: typeof a.kind === 'string' ? a.kind : (typeof a.type === 'string' ? a.type : null),
      colour: typeof a.colour_hex === 'string' ? a.colour_hex : null,
      curtain,
    });
  }
  return out.length ? out : null;
}

// --- shop sign atlas: 8x8 Arabic signs, one draw call for every shop on the block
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
let signAtlas = null;
const shutterTex = makeShutterTexture();
const awningTex = makeAwningTexture();
const signMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const shutterMat = new THREE.MeshLambertMaterial({ map: shutterTex, vertexColors: true, side: THREE.DoubleSide });
const awningMat = new THREE.MeshLambertMaterial({ map: awningTex, vertexColors: true, side: THREE.DoubleSide });
const acMat = new THREE.MeshLambertMaterial({ color: 0xcfcac0 });
const carBodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const poleMat = new THREE.MeshLambertMaterial({ color: 0x6e6a62 });
const wireMat = new THREE.LineBasicMaterial({ color: 0x22201d });
const windowTex = makeWallTexture();
const asphaltTex = makeNoiseTexture('#8c8880', 0.14, 64);
const sandTex = makeNoiseTexture('#c9b394', 0.12, 128);
sandTex.repeat.set(90, 90);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000), new THREE.MeshLambertMaterial({ color: 0xc9b394, map: sandTex }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.04;
ground.receiveShadow = true;
scene.add(ground);

asphaltTex.repeat.set(0.35, 0.35);
const roadMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, map: asphaltTex });
const bldMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, map: windowTex });
const waterMat = new THREE.MeshLambertMaterial({ color: 0x4a6a63, side: THREE.DoubleSide });

const ASPHALT = {
  motorway: 0x46443f, trunk: 0x4a4843, primary: 0x4e4b46, secondary: 0x524f49,
  tertiary: 0x56524c, residential: 0x5a564f, service: 0x625d55, track: 0x94886f,
  footway: 0xaea289, pedestrian: 0x877f72, other: 0x544f48,
};
const PAVED = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service']);
const LINED = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const KERB = new THREE.Color(0xd6c7a8);
const LINE = new THREE.Color(0xe6d7a0);

// ---------------------------------------------------------------- tiles
const tiles = new Map();
const loading = new Set();
const RG = new Map();   // road sample points, shared by every tile

const C_DARK = new THREE.Color(0x2e2820);
const C_WHITE = new THREE.Color(0xffffff);
const C_SHUT = new THREE.Color(0xffffff);
const C_STEP = new THREE.Color(0xbdb3a2);
const C_SIGNLIP = new THREE.Color(0x2b2620);
const KERB_FACE = 0xa89a80;

// vertical quad from (a,y0)-(b,y0)-(b,y1)-(a,y1)
function vquad(P, C, U, ax, az, bx, bz, y0, y1, col, u0, v0, u1, v1) {
  P.push(ax, y0, az, bx, y0, bz, bx, y1, bz);
  P.push(ax, y0, az, bx, y1, bz, ax, y1, az);
  U.push(u0, v0, u1, v0, u1, v1);
  U.push(u0, v0, u1, v1, u0, v1);
  for (let k = 0; k < 6; k++) C.push(col.r, col.g, col.b);
}
function hquad(P, C, U, ax, az, bx, bz, nx, nz, depth, y, col, u0, v0, u1, v1) {
  const a2x = ax + nx * depth, a2z = az + nz * depth;
  const b2x = bx + nx * depth, b2z = bz + nz * depth;
  P.push(ax, y, az, bx, y, bz, b2x, y, b2z);
  P.push(ax, y, az, b2x, y, b2z, a2x, y, a2z);
  U.push(u0, v0, u1, v0, u1, v1);
  U.push(u0, v0, u1, v1, u0, v1);
  for (let k = 0; k < 6; k++) C.push(col.r, col.g, col.b);
}
// awning: quad from the wall at yIn sloping out to yOut at `depth` along (nx,nz)
function slantQuad(P, C, U, ax, az, bx, bz, nx, nz, yIn, yOut, depth, col, u0, v0, u1, v1) {
  const ax2 = ax + nx * depth, az2 = az + nz * depth;
  const bx2 = bx + nx * depth, bz2 = bz + nz * depth;
  P.push(ax, yIn, az, bx, yIn, bz, bx2, yOut, bz2);
  P.push(ax, yIn, az, bx2, yOut, bz2, ax2, yOut, az2);
  U.push(u0, v1, u1, v1, u1, v0);
  U.push(u0, v1, u1, v0, u0, v0);
  for (let k = 0; k < 6; k++) C.push(col.r, col.g, col.b);
}
// axis-aligned-ish box given centre, half sizes, yaw-free (for balconies)
function boxFaces(P, C, U, cx, cz, hx, hz, y0, y1, col) {
  vquad(P, C, U, cx - hx, cz - hz, cx + hx, cz - hz, y0, y1, col, 0.5, 0.1, 0.9, 0.4);
  vquad(P, C, U, cx + hx, cz - hz, cx + hx, cz + hz, y0, y1, col, 0.5, 0.1, 0.9, 0.4);
  vquad(P, C, U, cx + hx, cz + hz, cx - hx, cz + hz, y0, y1, col, 0.5, 0.1, 0.9, 0.4);
  vquad(P, C, U, cx - hx, cz + hz, cx - hx, cz - hz, y0, y1, col, 0.5, 0.1, 0.9, 0.4);
  P.push(cx - hx, y1, cz - hz, cx + hx, y1, cz - hz, cx + hx, y1, cz + hz);
  P.push(cx - hx, y1, cz - hz, cx + hx, y1, cz + hz, cx - hx, y1, cz + hz);
  for (let k = 0; k < 6; k++) C.push(col.r, col.g, col.b);
  for (let k = 0; k < 6; k++) U.push(0.5, 0.05);
}

// raised pavement with a real kerb face, both sides of the carriageway
function pavement(pos, col, pts, halfRoad, width, yTop, topColor, faceColor) {
  const top = new THREE.Color(topColor), face = new THREE.Color(faceColor);
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < pts.length - 1; i++) {
      const x1 = pts[i][0], z1 = pts[i][1], x2 = pts[i + 1][0], z2 = pts[i + 1][1];
      const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const nx = -dz / len, nz = dx / len;
      const i0 = halfRoad, i1 = halfRoad + width;
      const ax1 = x1 + nx * side * i0, az1 = z1 + nz * side * i0;
      const ax2 = x2 + nx * side * i0, az2 = z2 + nz * side * i0;
      const bx1 = x1 + nx * side * i1, bz1 = z1 + nz * side * i1;
      const bx2 = x2 + nx * side * i1, bz2 = z2 + nz * side * i1;
      pos.push(ax1, yTop, az1, bx1, yTop, bz1, bx2, yTop, bz2);
      pos.push(ax1, yTop, az1, bx2, yTop, bz2, ax2, yTop, az2);
      for (let k = 0; k < 6; k++) col.push(top.r, top.g, top.b);
      pos.push(ax1, 0, az1, ax2, 0, az2, ax2, yTop, az2);
      pos.push(ax1, 0, az1, ax2, yTop, az2, ax1, yTop, az1);
      for (let k = 0; k < 6; k++) col.push(face.r, face.g, face.b);
    }
  }
}

// faded, broken centre line: 3.2 m of paint, 5.5 m of nothing, some dashes worn away
function dashedCenter(pos, col, pts, width, color, y) {
  const hw = width / 2;
  const DASH = 3.2, GAP = 5.5;
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const x1 = pts[i][0], z1 = pts[i][1], x2 = pts[i + 1][0], z2 = pts[i + 1][1];
    const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const ux = dx / len, uz = dz / len, nx = -uz * hw, nz = ux * hw;
    for (let t = 0; t < len; t += 1.1) {
      const phase = (s + t) % (DASH + GAP);
      if (phase > DASH) continue;
      const wear = hash2(Math.round((x1 + ux * t) * 0.7), Math.round((z1 + uz * t) * 0.7));
      if (wear < 0.18) continue;
      const c = new THREE.Color(color).multiplyScalar(0.72 + wear * 0.28);
      const t2 = Math.min(t + 1.1, len);
      const ax = x1 + ux * t, az = z1 + uz * t, bx2 = x1 + ux * t2, bz2 = z1 + uz * t2;
      pos.push(ax + nx, y, az + nz, ax - nx, y, az - nz, bx2 - nx, y, bz2 - nz);
      pos.push(ax + nx, y, az + nz, bx2 - nx, y, bz2 - nz, bx2 + nx, y, bz2 + nz);
      for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
    }
    s += len;
  }
}
// asphalt repairs: darker patches and lighter scars laid on the carriageway
function roadPatches(pos, col, pts, halfW, seed) {
  for (let i = 0; i < pts.length - 1; i++) {
    const x1 = pts[i][0], z1 = pts[i][1], x2 = pts[i + 1][0], z2 = pts[i + 1][1];
    const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
    if (len < 4) continue;
    const ux = dx / len, uz = dz / len, nx = -uz, nz = ux;
    const n = Math.floor(len / 18);
    for (let j = 0; j < n; j++) {
      const h = hash2(Math.round(x1 * 0.37 + j * 91 + seed), Math.round(z1 * 0.41 + j * 57));
      if (h < 0.55) continue;
      const t = (j + 0.5) / n * len;
      const lw = 1.4 + h * 2.6, ll = 2.5 + h * 4.5;
      const off = (h - 0.75) * halfW * 1.2;
      const cxp = x1 + ux * t + nx * off, czp = z1 + uz * t + nz * off;
      const dark = h > 0.8;
      const c = new THREE.Color(dark ? 0x3c3a36 : 0x5f5a52);
      const y = 0.068;
      const a1x = cxp - ux * ll / 2 - nx * lw / 2, a1z = czp - uz * ll / 2 - nz * lw / 2;
      const b1x = cxp + ux * ll / 2 - nx * lw / 2, b1z = czp + uz * ll / 2 - nz * lw / 2;
      const b2x = cxp + ux * ll / 2 + nx * lw / 2, b2z = czp + uz * ll / 2 + nz * lw / 2;
      const a2x = cxp - ux * ll / 2 + nx * lw / 2, a2z = czp - uz * ll / 2 + nz * lw / 2;
      pos.push(a1x, y, a1z, b1x, y, b1z, b2x, y, b2z);
      pos.push(a1x, y, a1z, b2x, y, b2z, a2x, y, a2z);
      for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
    }
  }
}
function ribbon(pos, col, pts, width, color, y) {
  const hw = width / 2;
  const c = new THREE.Color(color);
  for (let i = 0; i < pts.length - 1; i++) {
    const x1 = pts[i][0], z1 = pts[i][1], x2 = pts[i + 1][0], z2 = pts[i + 1][1];
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = -dz / len * hw, nz = dx / len * hw;
    pos.push(x1 + nx, y, z1 + nz, x1 - nx, y, z1 - nz, x2 - nx, y, z2 - nz);
    pos.push(x1 + nx, y, z1 + nz, x2 - nx, y, z2 - nz, x2 + nx, y, z2 + nz);
    for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
  }
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0], z = pts[i][1];
    pos.push(x - hw, y, z - hw, x + hw, y, z - hw, x + hw, y, z + hw);
    pos.push(x - hw, y, z - hw, x + hw, y, z + hw, x - hw, y, z + hw);
    for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
  }
}

const PALETTE = [0xede4d3, 0xe8d8a8, 0xd8b3a0, 0xc9b394, 0xc08a45, 0x9fb3ae, 0x9fb0c4, 0xe4d8c2, 0xede4d3, 0xd8b3a0];

function prism(pos, col, uv, pts, h, base, seed, mask) {
  const n = pts.length;
  const roof = new THREE.Color(base).multiplyScalar(1.16);
  for (let i = 0; i < n; i++) {
    const x1 = pts[i][0], z1 = pts[i][1];
    const x2 = pts[(i + 1) % n][0], z2 = pts[(i + 1) % n][1];
    const shade = 0.78 + 0.22 * Math.abs(Math.cos(i * 1.9 + seed));
    const c = new THREE.Color(base).multiplyScalar(shade);
    const segLen = Math.hypot(x2 - x1, z2 - z1);
    const u0 = 0, u1 = Math.max(0.6, segLen / 4.2);
    const storeys = Math.max(1, Math.round(h / 3.0));
    pos.push(x1, 0, z1, x2, 0, z2, x2, h, z2);
    pos.push(x1, 0, z1, x2, h, z2, x1, h, z1);
    uv.push(u0, 0, u1, 0, u1, storeys);
    uv.push(u0, 0, u1, storeys, u0, storeys);
    for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
  }
  // parapet (سور السطح): the pack's single biggest Khartoum cue, on low buildings only
  if (h < 14) {
    const ph = 0.75;
    const pc = new THREE.Color(base).multiplyScalar(1.3);
    for (let i = 0; i < n; i++) {
      if (mask && !mask[i]) continue;
      const x1 = pts[i][0], z1 = pts[i][1];
      const x2 = pts[(i + 1) % n][0], z2 = pts[(i + 1) % n][1];
      pos.push(x1, h, z1, x2, h, z2, x2, h + ph, z2);
      pos.push(x1, h, z1, x2, h + ph, z2, x1, h + ph, z1);
      for (let k = 0; k < 6; k++) uv.push(0.5, 0.05);
      for (let k = 0; k < 6; k++) col.push(pc.r, pc.g, pc.b);
    }
  }
  const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  let faces = [];
  try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { faces = []; }
  for (const f of faces) {
    pos.push(pts[f[0]][0], h, pts[f[0]][1], pts[f[1]][0], h, pts[f[1]][1], pts[f[2]][0], h, pts[f[2]][1]);
    for (let k = 0; k < 3; k++) uv.push(0.5, 0.5);
    for (let k = 0; k < 3; k++) col.push(roof.r, roof.g, roof.b);
  }
}

function hash2(x, z) {
  let h = (x * 374761393 + z * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

let LM_CLEAR = [];
function landmarkClearZones() {
  const out = [];
  for (const l of LANDMARKS) {
    if (l.cat === 'bridge' || l.cat === 'park' || l.cat === 'square' || l.cat === 'other') continue;
    const r = l.cat === 'stadium' ? 62 : (l.cat === 'tower' ? 26 : 22);
    out.push([(l.lon - LON0) * MX, -(l.lat - LAT0) * MZ, r * r]);
  }
  LM_CLEAR = out;
}

function inLandmarkZone(x, z) {
  for (const c of LM_CLEAR) {
    const dx = x - c[0], dz = z - c[1];
    if (dx * dx + dz * dz < c[2]) return true;
  }
  return false;
}

function buildTile(tx, tz, data) {
  const g = new THREE.Group();
  const ox = tx * TILE, oz = tz * TILE;
  const aabb = [], grid = new Map(), water = [], named = [], all = [];

  const rp = [], rc = [];
  for (const r of data.r) {
    const cls = CLASSES[r[0]] || 'other';
    const w = WIDTHS[cls] || 7;
    const flat = r[2];
    const pts = [];
    for (let i = 0; i < flat.length; i += 2) pts.push([ox + flat[i], oz + flat[i + 1]]);
    all.push({ p: pts, c: cls });
    if (PAVED.has(cls)) pavement(rp, rc, pts, w / 2, 2.1, 0.14, KERB, KERB_FACE);
    ribbon(rp, rc, pts, w, ASPHALT[cls] || ASPHALT.other, 0.06);
    if (LINED.has(cls)) { dashedCenter(rp, rc, pts, 0.16, LINE, 0.075); roadPatches(rp, rc, pts, w / 2, Math.round(pts[0][0] + pts[0][1])); }
    if (r[1]) named.push({ n: r[1], p: pts });
  }
  if (rp.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const rm = new THREE.Mesh(geo, roadMat); rm.receiveShadow = true; g.add(rm);
  }

  // road proximity grid: shared by every tile (roads cross tile borders, so a
  // building's street can live in a neighbour's data)
  for (const rr of all) {
    const p = rr.p;
    for (let i = 0; i + 1 < p.length; i++) {
      const x1 = p[i][0], z1 = p[i][1], x2 = p[i + 1][0], z2 = p[i + 1][1];
      const len = Math.hypot(x2 - x1, z2 - z1);
      const steps = Math.max(1, Math.round(len / 7));
      for (let k = 0; k <= steps; k++) {
        const x = x1 + (x2 - x1) * k / steps, z = z1 + (z2 - z1) * k / steps;
        const key = Math.floor(x / 28) + ',' + Math.floor(z / 28);
        let a = RG.get(key); if (!a) { a = []; RG.set(key, a); }
        a.push(x, z);
      }
    }
  }
  function nearestRoad(x, z, maxD, win) {
    const cx = Math.floor(x / 28), cz = Math.floor(z / 28);
    const W = win || 2;
    let best = maxD * maxD, bx = 0, bz = 0, found = false;
    for (let i = -W; i <= W; i++) for (let j = -W; j <= W; j++) {
      const a = RG.get((cx + i) + ',' + (cz + j)); if (!a) continue;
      for (let k = 0; k < a.length; k += 2) {
        const dx = a[k] - x, dz = a[k + 1] - z, d = dx * dx + dz * dz;
        if (d < best) { best = d; bx = a[k]; bz = a[k + 1]; found = true; }
      }
    }
    return found ? [bx, bz, Math.sqrt(best)] : null;
  }
  // nearest road point must lie in the edge's outward direction, otherwise the edge
  // faces a courtyard or the inside of the block
  function facesRoad(x, z, nx, nz, maxD) {
    const cx = Math.floor(x / 28), cz = Math.floor(z / 28);
    let best = maxD * maxD, bx = 0, bz = 0, found = false;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = RG.get((cx + i) + ',' + (cz + j)); if (!a) continue;
      for (let k = 0; k < a.length; k += 2) {
        const dx = a[k] - x, dz = a[k + 1] - z, d = dx * dx + dz * dz;
        if (d < best) { best = d; bx = dx; bz = dz; found = true; }
      }
    }
    if (!found) return false;
    const d = Math.sqrt(best);
    if (d < 0.5) return true;
    return (bx / d) * nx + (bz / d) * nz > 0.45;
  }
  const sp = [], sc = [], su = [];      // signs
  const hp = [], hc = [], hu = [];      // shutters
  const ap = [], ac2 = [], au = [];     // awnings
  const acSpots = [], carSpots = [], poleSpots = [], skipSpots = [], stallSpots = [];
  const AWN_TINT = [0xd8cfc0, 0xc2b09a, 0xa8b6a8, 0xe0d4b8, 0xb8a898];

  const bp = [], bc = [], bu = [];
  for (const b of data.b) {
    const lv = typeof b[0] === 'number' ? b[0] : 0;
    const flat = b[1];
    const pts = [];
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (let i = 0; i < flat.length; i += 2) {
      const x = ox + flat[i], z = oz + flat[i + 1];
      pts.push([x, z]);
      if (x < minx) minx = x; if (x > maxx) maxx = x;
      if (z < minz) minz = z; if (z > maxz) maxz = z;
    }
    if (pts.length < 3) continue;
    {
      const simp = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
        const vx = c[0] - a[0], vz = c[1] - a[1], L = Math.hypot(vx, vz);
        if (L < 0.01) continue;
        const off = Math.abs((b[0] - a[0]) * vz - (b[1] - a[1]) * vx) / L;
        if (off > 0.7) simp.push(b);
      }
      if (simp.length >= 3 && simp.length < pts.length) { pts.length = 0; for (const q of simp) pts.push(q); }
    }
    if (LM_CLEAR.length && inLandmarkZone((minx + maxx) / 2, (minz + maxz) / 2)) continue;
    const r = hash2(Math.round(minx * 0.5), Math.round(minz * 0.5));
    const big = (maxx - minx) * (maxz - minz) > 450;
    let h;
    if (lv > 0) h = Math.min(lv * 3.1, 55);
    else {
      const hr = hash2(Math.round(minx * 0.31), Math.round(maxz * 0.37));
      h = hr < 0.40 ? 3.1 : (hr < 0.72 ? 6.2 : (hr < 0.92 ? 9.3 : 12.4));
      if (big) h = Math.max(h, 6.2);
    }
    const base = PALETTE[Math.floor(r * PALETTE.length) % PALETTE.length];
    const cx0 = (minx + maxx) / 2, cz0 = (minz + maxz) / 2;
    // far from the car: one box for the whole footprint, no shopfronts
    if (Math.hypot(cx0 - car.pos.x, cz0 - car.pos.y) > 620) {
      const rect = [[minx, minz], [maxx, minz], [maxx, maxz], [minx, maxz]];
      prism(bp, bc, bu, rect, h, base, r * 6.28, [false, false, false, false]);
      aabb.push(minx, minz, maxx, maxz);
      const k2 = Math.floor(minx / 96) + ',' + Math.floor(minz / 96);
      let arr2 = grid.get(k2);
      if (!arr2) { arr2 = []; grid.set(k2, arr2); }
      arr2.push(aabb.length - 4);
      continue;
    }
    // the edge closest to the road that serves this building always gets a shopfront,
    // so a building beside a street never shows a blank ground floor
    let shopEdge = -1;
    const nr = nearestRoad(cx0, cz0, 70) || nearestRoad(cx0, cz0, 230, 9);
    if (nr) {
      let bd = 1e9;
      for (let i = 0; i < pts.length; i++) {
        const x1 = pts[i][0], z1 = pts[i][1];
        const x2 = pts[(i + 1) % pts.length][0], z2 = pts[(i + 1) % pts.length][1];
        if (Math.hypot(x2 - x1, z2 - z1) < 3) continue;
        const d = Math.hypot((x1 + x2) / 2 - nr[0], (z1 + z2) / 2 - nr[1]);
        if (d < bd) { bd = d; shopEdge = i; }
      }
    }
    // per-edge street test, reused for the parapet mask (parapets only where they read)
    const isStreet = [], outward = [];
    for (let i = 0; i < pts.length; i++) {
      const x1 = pts[i][0], z1 = pts[i][1];
      const x2 = pts[(i + 1) % pts.length][0], z2 = pts[(i + 1) % pts.length][1];
      const ex2 = x2 - x1, ez2 = z2 - z1, EL2 = Math.hypot(ex2, ez2);
      let nx2 = 0, nz2 = 0, st = false;
      if (EL2 >= 0.01) {
        nx2 = ez2 / EL2; nz2 = -ex2 / EL2;
        const mx2 = (x1 + x2) / 2, mz2 = (z1 + z2) / 2;
        if ((mx2 - cx0) * nx2 + (mz2 - cz0) * nz2 < 0) { nx2 = -nx2; nz2 = -nz2; }
        st = (i === shopEdge) || facesRoad(mx2, mz2, nx2, nz2, 45);
      }
      isStreet.push(st); outward.push([nx2, nz2]);
    }
    prism(bp, bc, bu, pts, h, base, r * 6.28, isStreet);
    for (let i = 0; i < pts.length; i++) {
      const x1 = pts[i][0], z1 = pts[i][1];
      const x2 = pts[(i + 1) % pts.length][0], z2 = pts[(i + 1) % pts.length][1];
      const ex = x2 - x1, ez = z2 - z1, EL = Math.hypot(ex, ez);
      if (EL < 3) continue;
      let nx = ez / EL, nz = -ex / EL;
      const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
      if ((mx - cx0) * nx + (mz - cz0) * nz < 0) { nx = -nx; nz = -nz; }
      if (!isStreet[i]) {
        // wall side or courtyard: a metal gate in the boundary wall
        if (EL >= 5 && hash2(Math.round(mx * 1.1), Math.round(mz * 1.3)) > 0.52) {
          const gw = Math.min(2.9, EL * 0.55);
          const t0 = 0.5 - gw / (2 * EL), t1 = 0.5 + gw / (2 * EL);
          const g1x = x1 + ex * t0, g1z = z1 + ez * t0, g2x = x1 + ex * t1, g2z = z1 + ez * t1;
          vquad(hp, hc, hu, g1x + nx * 0.06, g1z + nz * 0.06, g2x + nx * 0.06, g2z + nz * 0.06, 0.02, 2.35, C_SHUT, 0, 0, Math.max(1, gw / 1.3), 1);
        }
        continue;
      }
      const nShops = Math.max(1, Math.round(EL / 5));
      for (let q = 0; q < nShops; q++) {
        const t0 = q / nShops, t1 = (q + 1) / nShops;
        const ax = x1 + ex * t0, az = z1 + ez * t0;
        const bx = x1 + ex * t1, bz = z1 + ez * t1;
        const hh = hash2(Math.round(ax * 2.1), Math.round(az * 2.3));
        if (hh < 0.22) continue;
        vquad(bp, bc, bu, ax + nx * 0.03, az + nz * 0.03, bx + nx * 0.03, bz + nz * 0.03, 0.10, 2.58, C_DARK, 0.02, 0.02, 0.9, 0.9);
        if (hh > 0.28) {
          const stop = hh > 0.64 ? 2.55 : (1.05 + hh * 1.7);
          vquad(hp, hc, hu, ax + nx * 0.06, az + nz * 0.06, bx + nx * 0.06, bz + nz * 0.06, 0.10, stop, C_SHUT, 0, 0, Math.max(1, (t1 - t0) * EL / 1.3), 1);
        }
        const nCells = SHOPS.length ? Math.min(ATLAS_CELLS, SHOPS.length) : ATLAS_CELLS;
        const si = Math.floor(hash2(Math.round(ax * 3.1), Math.round(bz * 3.3)) * nCells) % nCells;
        const shop = SHOPS.length ? SHOPS[si % SHOPS.length] : null;
        const row = si >> 2;
        const cu0 = (si % ATLAS_NX) / ATLAS_NX, cu1 = cu0 + 1 / ATLAS_NX;
        const cv0 = 1 - (row + 1) / ATLAS_NY, cv1 = 1 - row / ATLAS_NY;
        const band = (shop && shop.band) ? shop.band : DEFAULT_BAND;
        const yb = 2.62, yt = 2.62 + band;
        // sign read from the street: put the texture's left edge on the viewer's left,
        // otherwise the Arabic comes out mirrored on half the buildings
        const rightDot = (ex / EL) * nz - (ez / EL) * nx;
        const proud = (shop && shop.style && shop.style !== 'painted') ? 0.06 : 0;
        if (proud) {
          // panel / lightbox: a thin box standing off the wall, so the sun catches its lip
          const lip = C_SIGNLIP;
          const off = 0.04;
          if (rightDot > 0) {
            vquad(bp, bc, bu, ax + nx * off, az + nz * off, bx + nx * off, bz + nz * off, yt, yt + proud, lip, 0.5, 0.5, 0.6, 0.6);
            vquad(bp, bc, bu, ax + nx * off, az + nz * off, bx + nx * off, bz + nz * off, yb - proud, yb, lip, 0.5, 0.5, 0.6, 0.6);
          } else {
            vquad(bp, bc, bu, bx + nx * off, bz + nz * off, ax + nx * off, az + nz * off, yt, yt + proud, lip, 0.5, 0.5, 0.6, 0.6);
            vquad(bp, bc, bu, bx + nx * off, bz + nz * off, ax + nx * off, az + nz * off, yb - proud, yb, lip, 0.5, 0.5, 0.6, 0.6);
          }
        }
        const face = proud ? 0.04 + proud : 0.10;
        if (rightDot > 0) vquad(sp, sc, su, ax + nx * face, az + nz * face, bx + nx * face, bz + nz * face, yb, yt, C_WHITE, cu0, cv0, cu1, cv1);
        else vquad(sp, sc, su, bx + nx * face, bz + nz * face, ax + nx * face, az + nz * face, yb, yt, C_WHITE, cu0, cv0, cu1, cv1);
        if (hh > 0.72) {
          const sw = Math.min(2.0, (t1 - t0) * EL * 0.34);
          const s1x = (ax + bx) / 2 - (ex / EL) * sw, s1z = (az + bz) / 2 - (ez / EL) * sw;
          const s2x = (ax + bx) / 2 + (ex / EL) * sw, s2z = (az + bz) / 2 + (ez / EL) * sw;
          vquad(bp, bc, bu, s1x + nx * 0.03, s1z + nz * 0.03, s2x + nx * 0.03, s2z + nz * 0.03, 0.02, 0.16, C_STEP, 0.62, 0.5, 0.7, 0.56);
          hquad(bp, bc, bu, s1x + nx * 0.03, s1z + nz * 0.03, s2x + nx * 0.03, s2z + nz * 0.03, nx, nz, 0.38, 0.16, C_STEP, 0.62, 0.5, 0.7, 0.56);
        }
        const awRec = (AWN_DATA && AWN_DATA.length) ? AWN_DATA[si % AWN_DATA.length] : null;
        const openingW = (t1 - t0) * EL;
        // projection_ratio: 0 = verified flush shutter (nothing projects), null/absent =
        // unknown (keep the default awning), a number = that ratio of the opening width
        const ratio = awRec ? awRec.ratio : null;
        const projects = !(awRec && (ratio === 0 || awRec.curtain));
        if (hh > 0.5 && projects) {
          const tint = (awRec && awRec.colour)
            ? new THREE.Color(awRec.colour).offsetHSL(0, 0, (Math.floor(hh * 53) % 7 - 3) * 0.012)
            : new THREE.Color(AWN_TINT[Math.floor(hh * 97) % AWN_TINT.length]);
          const depth = (typeof ratio === 'number' && ratio > 0) ? Math.max(0.35, Math.min(2.6, ratio * openingW)) : DEFAULT_AWNING;
          slantQuad(ap, ac2, au, ax, az, bx, bz, nx, nz, 2.60, 2.62 - 0.32 - (depth - DEFAULT_AWNING) * 0.35, depth, tint, 0, 0, Math.max(1, openingW / 2.2), 1);
        }
      }
      // balcony on taller buildings
      if (h >= 8 && EL >= 4) {
        const bw = Math.min(EL * 0.5, 4.2);
        const bcx = mx + nx * 0.6, bcz = mz + nz * 0.6;
        const bcol = new THREE.Color(base).multiplyScalar(0.92);
        boxFaces(bp, bc, bu, bcx, bcz, bw / 2, 0.65, 3.55, 3.72, bcol);
        const rail = new THREE.Color(0x8d8b84);
        vquad(bp, bc, bu, bcx - nx * 0.62 - ez / EL * bw / 2, bcz - nz * 0.62 - ex / EL * bw / 2,
          bcx - nx * 0.62 + ez / EL * bw / 2, bcz - nz * 0.62 + ex / EL * bw / 2, 3.72, 4.42, rail, 0.5, 0.1, 0.5, 0.3);
      }
      // AC units and kerbside clutter
      if (acSpots.length < 60 && hash2(Math.round(mx * 1.3), Math.round(mz * 1.7)) > 0.72) {
        acSpots.push([mx + nx * 0.35, 3.9 + hash2(Math.round(mx), Math.round(mz)) * 3, mz + nz * 0.35, Math.atan2(nx, nz)]);
      }
      if (hash2(Math.round(mx * 0.9), Math.round(mz * 1.1)) > 0.80 && carSpots.length < 14) {
        carSpots.push([mx + nx * 2.9, mz + nz * 2.9, Math.atan2(ex, ez)]);
      }
      if (hash2(Math.round(mx * 0.7), Math.round(mz * 0.8)) > 0.84 && poleSpots.length < 12) {
        poleSpots.push([mx + nx * 3.3, mz + nz * 3.3]);
      }
      if (hash2(Math.round(mx * 1.9), Math.round(mz * 2.3)) > 0.86 && skipSpots.length < 2) {
        skipSpots.push([mx + nx * 3.1, mz + nz * 3.1, Math.atan2(nx, nz)]);
      }
      if (hash2(Math.round(mx * 2.7), Math.round(mz * 2.9)) > 0.88 && stallSpots.length < 2) {
        stallSpots.push([mx + nx * 3.6, mz + nz * 3.6, Math.atan2(nx, nz)]);
      }
    }
    aabb.push(minx, minz, maxx, maxz);
    const k = Math.floor(minx / 96) + ',' + Math.floor(minz / 96);
    let arr = grid.get(k);
    if (!arr) { arr = []; grid.set(k, arr); }
    arr.push(aabb.length - 4);
  }
  if (bp.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(bc, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(bu, 2));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const bm = new THREE.Mesh(geo, bldMat); bm.castShadow = true; bm.receiveShadow = true; g.add(bm);
  }
  function addSet(P, C, U, mat, shadow) {
    if (!P.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mat);
    m.userData.kind = mat === signMat ? 'sign' : (mat === shutterMat ? 'shutter' : 'awning');
    m.receiveShadow = true; m.castShadow = !!shadow; g.add(m);
  }
  addSet(sp, sc, su, signMat, false);
  addSet(hp, hc, hu, shutterMat, false);
  addSet(ap, ac2, au, awningMat, true);
  if (acSpots.length) {
    const acGeo = new THREE.BoxGeometry(0.86, 0.56, 0.48);
    const aI = new THREE.InstancedMesh(acGeo, acMat, acSpots.length);
    const mq = new THREE.Quaternion(), me = new THREE.Euler(), mv = new THREE.Vector3(), ms = new THREE.Vector3(1, 1, 1);
    acSpots.forEach((a, i) => {
      me.set(0, a[3], 0); mq.setFromEuler(me); mv.set(a[0], a[1], a[2]);
      const mm2 = new THREE.Matrix4().compose(mv, mq, ms);
      aI.setMatrixAt(i, mm2);
    });
    aI.instanceMatrix.needsUpdate = true; aI.castShadow = true;
    g.add(aI);
  }
  if (carSpots.length) {
    const bodyGeo = new THREE.BoxGeometry(1.75, 0.85, 4.1);
    const cabGeo = new THREE.BoxGeometry(1.6, 0.62, 2.1);
    const bI = new THREE.InstancedMesh(bodyGeo, carBodyMat, carSpots.length);
    const cI = new THREE.InstancedMesh(cabGeo, carBodyMat, carSpots.length);
    const CAR_COL = [0xe8e2d4, 0x9a3b32, 0x2f4c6a, 0xd8c9a0, 0x3f4a3f, 0x8c8f92, 0xb0762f];
    const mq = new THREE.Quaternion(), me = new THREE.Euler(), mv = new THREE.Vector3(), ms = new THREE.Vector3(1, 1, 1);
    carSpots.forEach((c, i) => {
      me.set(0, c[2], 0); mq.setFromEuler(me);
      mv.set(c[0], 0.62, c[1]);
      bI.setMatrixAt(i, new THREE.Matrix4().compose(mv, mq, ms));
      bI.setColorAt(i, new THREE.Color(CAR_COL[i % CAR_COL.length]));
      mv.set(c[0], 1.32, c[1] - Math.cos(c[2]) * 0.25);
      cI.setMatrixAt(i, new THREE.Matrix4().compose(mv, mq, ms));
      cI.setColorAt(i, new THREE.Color(CAR_COL[i % CAR_COL.length]).multiplyScalar(0.85));
    });
    bI.instanceMatrix.needsUpdate = true; cI.instanceMatrix.needsUpdate = true;
    if (bI.instanceColor) bI.instanceColor.needsUpdate = true;
    if (cI.instanceColor) cI.instanceColor.needsUpdate = true;
    bI.castShadow = true; cI.castShadow = true;
    g.add(bI); g.add(cI);
  }
  if (skipSpots.length) {
    const skGeo = new THREE.BoxGeometry(2.3, 1.15, 1.3);
    const skMat = new THREE.MeshLambertMaterial({ color: 0x4a5a4c });
    const sI = new THREE.InstancedMesh(skGeo, skMat, skipSpots.length);
    const lidGeo = new THREE.BoxGeometry(2.36, 0.12, 1.36);
    const lidMat = new THREE.MeshLambertMaterial({ color: 0x2f3a33 });
    const lI = new THREE.InstancedMesh(lidGeo, lidMat, skipSpots.length);
    const q = new THREE.Quaternion(), e2 = new THREE.Euler(), v2 = new THREE.Vector3(), s2 = new THREE.Vector3(1, 1, 1);
    skipSpots.forEach((sp2, i) => {
      e2.set(0, sp2[2], 0); q.setFromEuler(e2);
      v2.set(sp2[0], 0.58, sp2[1]); sI.setMatrixAt(i, new THREE.Matrix4().compose(v2, q, s2));
      v2.set(sp2[0], 1.18, sp2[1]); lI.setMatrixAt(i, new THREE.Matrix4().compose(v2, q, s2));
    });
    sI.instanceMatrix.needsUpdate = true; lI.instanceMatrix.needsUpdate = true;
    sI.castShadow = true; lI.castShadow = true;
    g.add(sI); g.add(lI);
  }
  if (stallSpots.length) {
    const bodyGeo = new THREE.BoxGeometry(2.0, 2.1, 1.7);
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x9a7b4f });
    const bI = new THREE.InstancedMesh(bodyGeo, bodyMat, stallSpots.length);
    const roofGeo = new THREE.BoxGeometry(2.5, 0.1, 2.1);
    const roofMat = new THREE.MeshLambertMaterial({ color: 0x8e5b46 });
    const rI = new THREE.InstancedMesh(roofGeo, roofMat, stallSpots.length);
    const counterGeo = new THREE.BoxGeometry(2.1, 0.08, 0.6);
    const counterMat = new THREE.MeshLambertMaterial({ color: 0xd8cfc0 });
    const cI = new THREE.InstancedMesh(counterGeo, counterMat, stallSpots.length);
    const q = new THREE.Quaternion(), e2 = new THREE.Euler(), v2 = new THREE.Vector3(), s2 = new THREE.Vector3(1, 1, 1);
    stallSpots.forEach((sp2, i) => {
      e2.set(0, sp2[2], 0); q.setFromEuler(e2);
      v2.set(sp2[0], 1.05, sp2[1]); bI.setMatrixAt(i, new THREE.Matrix4().compose(v2, q, s2));
      v2.set(sp2[0], 2.22, sp2[1]); rI.setMatrixAt(i, new THREE.Matrix4().compose(v2, q, s2));
      v2.set(sp2[0], 1.05, sp2[1]); cI.setMatrixAt(i, new THREE.Matrix4().compose(v2, q, s2));
    });
    bI.instanceMatrix.needsUpdate = true; rI.instanceMatrix.needsUpdate = true; cI.instanceMatrix.needsUpdate = true;
    bI.castShadow = true; rI.castShadow = true;
    g.add(bI); g.add(rI); g.add(cI);
  }
  if (poleSpots.length) {
    const poleGeo = new THREE.CylinderGeometry(0.1, 0.13, 7.4, 5);
    const pI = new THREE.InstancedMesh(poleGeo, poleMat, poleSpots.length);
    poleSpots.forEach((p2, i) => pI.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p2[0], 3.7, p2[1])));
    pI.instanceMatrix.needsUpdate = true; pI.castShadow = true;
    g.add(pI);
    const wp = [];
    for (let i = 0; i + 1 < poleSpots.length; i++) {
      const a2 = poleSpots[i], b2 = poleSpots[i + 1];
      const d = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]);
      if (d > 45) continue;
      for (let k = 0; k < 4; k++) {
        const t0 = k / 4, t1 = (k + 1) / 4;
        const sag = (t) => 7.1 - 0.55 * Math.sin(Math.PI * t);
        wp.push(a2[0] + (b2[0] - a2[0]) * t0, sag(t0), a2[1] + (b2[1] - a2[1]) * t0);
        wp.push(a2[0] + (b2[0] - a2[0]) * t1, sag(t1), a2[1] + (b2[1] - a2[1]) * t1);
      }
    }
    if (wp.length) {
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
      g.add(new THREE.LineSegments(wg, wireMat));
    }
  }

  // rooftop clutter: tanks and bulkheads break the cardboard skyline
  const roofSpots = [];
  for (const b of data.b) {
    const flat = b[1];
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (let i = 0; i < flat.length; i += 2) {
      const x = ox + flat[i], z = oz + flat[i + 1];
      if (x < minx) minx = x; if (x > maxx) maxx = x;
      if (z < minz) minz = z; if (z > maxz) maxz = z;
    }
    const area = (maxx - minx) * (maxz - minz);
    if (area < 90) continue;
    const lv = typeof b[0] === 'number' ? b[0] : 0;
    const h = lv > 0 ? Math.min(lv * 3.1, 55) : 3.0;
    const r = hash2(Math.round(minx * 0.7), Math.round(minz * 0.7));
    if (r < 0.45) continue;
    const n = area > 300 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const rx = minx + (0.25 + 0.5 * hash2(Math.round(minx + k * 7), Math.round(maxz))) * (maxx - minx);
      const rz = minz + (0.25 + 0.5 * hash2(Math.round(maxz + k * 11), Math.round(minz))) * (maxz - minz);
      roofSpots.push([rx, h, rz, r > 0.72 ? 1 : 0]);
    }
    if (roofSpots.length > 260) break;
  }
  const m5 = new THREE.Matrix4();
  const dishSpots = [];
  for (const s of roofSpots) {
    if (hash2(Math.round(s[0] * 3.3), Math.round(s[2] * 3.7)) > 0.42) dishSpots.push(s);
    if (dishSpots.length > 70) break;
  }
  if (dishSpots.length) {
    const dishGeo = new THREE.CylinderGeometry(0.42, 0.30, 0.10, 8, 1, false);
    const dishMat = new THREE.MeshLambertMaterial({ color: 0xdad6cd });
    const dI = new THREE.InstancedMesh(dishGeo, dishMat, dishSpots.length);
    const q = new THREE.Quaternion(), eu = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), vp = new THREE.Vector3();
    dishSpots.forEach((s, i) => {
      eu.set(-0.95, hash2(Math.round(s[0]), Math.round(s[2])) * 6.28, 0);
      q.setFromEuler(eu);
      vp.set(s[0], s[1] + 0.55, s[2]);
      m5.compose(vp, q, sc);
      dI.setMatrixAt(i, m5);
    });
    dI.instanceMatrix.needsUpdate = true;
    g.add(dI);
  }
  if (roofSpots.length) {
    const tankGeo = new THREE.CylinderGeometry(0.85, 0.85, 1.5, 7);
    const boxGeo = new THREE.BoxGeometry(2.6, 1.7, 2.4);
    const tankMat = new THREE.MeshLambertMaterial({ color: 0xd8d2c4 });
    const boxMat = new THREE.MeshLambertMaterial({ color: 0xc2ab86 });
    const tanks = roofSpots.filter((s) => s[3] === 0);
    const boxes = roofSpots.filter((s) => s[3] === 1);
    if (tanks.length) {
      const tI2 = new THREE.InstancedMesh(tankGeo, tankMat, tanks.length);
      tanks.forEach((s, i) => { m5.makeTranslation(s[0], s[1] + 0.75, s[2]); tI2.setMatrixAt(i, m5); });
      tI2.instanceMatrix.needsUpdate = true; tI2.castShadow = true;
      g.add(tI2);
    }
    if (boxes.length) {
      const bI = new THREE.InstancedMesh(boxGeo, boxMat, boxes.length);
      boxes.forEach((s, i) => { m5.makeTranslation(s[0], s[1] + 0.85, s[2]); bI.setMatrixAt(i, m5); });
      bI.instanceMatrix.needsUpdate = true; bI.castShadow = true; bI.receiveShadow = true;
      g.add(bI);
    }
  }

  // trees along the streets: two instanced meshes per tile
  const treePts = [];
  for (const r of data.r) {
    const cls = CLASSES[r[0]] || 'other';
    if (!(cls === 'primary' || cls === 'secondary' || cls === 'tertiary' || cls === 'residential')) continue;
    const flat = r[2];
    const w = WIDTHS[cls] || 7;
    let acc = 0;
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const x1 = ox + flat[i], z1 = oz + flat[i + 1];
      const x2 = ox + flat[i + 2], z2 = oz + flat[i + 3];
      const seg = Math.hypot(x2 - x1, z2 - z1);
      if (seg < 1) continue;
      acc += seg;
      if (acc < 24) continue;
      acc = 0;
      const nx = -(z2 - z1) / seg, nz = (x2 - x1) / seg;
      const side = hash2(Math.round(x1), Math.round(z1)) > 0.5 ? 1 : -1;
      const off = w / 2 + 3.4;
      treePts.push([x2 + nx * off * side, z2 + nz * off * side]);
      if (treePts.length > 170) break;
    }
    if (treePts.length > 170) break;
  }
  // keep trees off the carriageway: a kerbside tree must clear every road it sits near,
  // including the cross street at an intersection
  const trees = treePts.filter(([tx2, tz2]) => {
    for (const r of data.r) {
      const w2 = ((WIDTHS[CLASSES[r[0]] || 'other'] || 7) / 2) + 1.4;
      const flat = r[2];
      for (let i = 0; i + 3 < flat.length; i += 2) {
        const ax = ox + flat[i], az = oz + flat[i + 1], bx = ox + flat[i + 2], bz = oz + flat[i + 3];
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
        let t2 = L2 > 0 ? ((tx2 - ax) * dx + (tz2 - az) * dz) / L2 : 0;
        t2 = Math.max(0, Math.min(1, t2));
        if (Math.hypot(tx2 - (ax + dx * t2), tz2 - (az + dz * t2)) < w2) return false;
      }
    }
    return true;
  });
  if (trees.length) {
    const trunkI = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.3, 2.6, 5),
      new THREE.MeshLambertMaterial({ color: 0x6b5136 }), treePts.length);
    const crownI = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.7, 0),
      new THREE.MeshLambertMaterial({ color: 0x5c7a42 }), trees.length);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < trees.length; i++) {
      const x = trees[i][0], z = trees[i][1];
      m4.makeTranslation(x, 1.3, z);
      trunkI.setMatrixAt(i, m4);
      const s = 0.85 + hash2(Math.round(x * 3), Math.round(z * 3)) * 0.6;
      m4.makeScale(s, s, s);
      m4.setPosition(x, 2.8 + s * 0.5, z);
      crownI.setMatrixAt(i, m4);
    }
    trunkI.instanceMatrix.needsUpdate = true;
    crownI.instanceMatrix.needsUpdate = true;
    trunkI.castShadow = true;
    crownI.castShadow = true;
    trunkI.userData.foliage = true; crownI.userData.foliage = true;
    g.add(trunkI); g.add(crownI);
  }

  for (const w of data.w) {
    const pts = [];
    for (let i = 0; i < w.length; i += 2) pts.push([ox + w[i], oz + w[i + 1]]);
    if (pts.length < 3) continue;
    {
      const simp = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
        const vx = c[0] - a[0], vz = c[1] - a[1], L = Math.hypot(vx, vz);
        if (L < 0.01) continue;
        const off = Math.abs((b[0] - a[0]) * vz - (b[1] - a[1]) * vx) / L;
        if (off > 0.7) simp.push(b);
      }
      if (simp.length >= 3 && simp.length < pts.length) { pts.length = 0; for (const q of simp) pts.push(q); }
    }
    water.push(pts);
    const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
    let faces = [];
    try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { faces = []; }
    if (!faces.length) continue;
    const wp = [];
    for (const f of faces) wp.push(pts[f[0]][0], 0.03, pts[f[0]][1], pts[f[1]][0], 0.03, pts[f[1]][1], pts[f[2]][0], 0.03, pts[f[2]][1]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, waterMat));
  }

  scene.add(g);
  const props = g.children.filter((o) => o.isInstancedMesh || (o.isMesh && o.userData && o.userData.kind === 'awning'));
  tiles.set(tx + '_' + tz, { group: g, aabb, grid, water, named, all, tx, tz, props, propsOn: true, builtAt: [car.pos.x, car.pos.y] });
}

function dropTile(key) {
  const t = tiles.get(key);
  if (!t) return;
  scene.remove(t.group);
  t.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  tiles.delete(key);
}

function bootSet(p, msg) {
  if (window.__bootSet) window.__bootSet(p, msg);
  else { const b = document.querySelector('#bar i'); if (b) b.style.width = p + '%'; }
}

async function getJSON(url) {
  const name = url.split('/').pop();
  let r;
  try { r = await fetch(url, { cache: 'default' }); }
  catch (e) { throw new Error('ما وصل ملف ' + name + ' — النت قطع أو الصفحة ما ردّت'); }
  if (!r.ok) throw new Error('ملف ' + name + ' ما لقيناه (HTTP ' + r.status + ')');
  if (url.endsWith('.gz')) {
    if (typeof DecompressionStream === 'undefined')
      throw new Error('المتصفح ده ما بيفك ضغط الملفات (DecompressionStream) — حدّث المتصفح');
    if (!r.body || !r.body.pipeThrough) throw new Error('المتصفح ما بيدعم قراية الملف أثناء التنزيل');
    const stream = r.body.pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(stream).text());
  }
  return r.json();
}

async function loadTile(tx, tz) {
  const key = tx + '_' + tz;
  if (tiles.has(key) || loading.has(key) || !EXIST.has(key)) return;
  loading.add(key);
  try {
    const data = await getJSON(CITY === 'khartoum' ? `./data/tiles/${key}.json.gz` : `./data/${CITY}/tiles/${key}.json.gz`);
    if (!tiles.has(key)) { buildTile(tx, tz, data); updatePropLod(car.pos.x, car.pos.y); }
  } catch (e) { /* tile missing: fine */ }
  loading.delete(key);
}

const PROP_RANGE = 380;
function updatePropLod(cx, cz) {
  for (const t of tiles.values()) {
    if (!t.props || !t.props.length) continue;
    const tx2 = (t.tx + 0.5) * TILE, tz2 = (t.tz + 0.5) * TILE;
    const on = Math.hypot(tx2 - cx, tz2 - cz) < PROP_RANGE;
    if (on !== t.propsOn) { t.propsOn = on; for (const m of t.props) m.visible = on; }
  }
}

function updateStreaming(cx, cz) {
  const ptx = Math.floor(cx / TILE), ptz = Math.floor(cz / TILE);
  const want = new Set();
  for (let dz = -VIEW_R; dz <= VIEW_R; dz++)
    for (let dx = -VIEW_R; dx <= VIEW_R; dx++) {
      // diagonal corners sit past the fog wall (their nearest point is 1448 m away), so
      // loading them only costs triangles
      if (Math.abs(dx) + Math.abs(dz) > VIEW_R) continue;
      want.add((ptx + dx) + '_' + (ptz + dz));
    }
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  const ahead = Math.floor((cx + fx * 900) / TILE) + '_' + Math.floor((cz + fz * 900) / TILE);
  if (EXIST.has(ahead)) want.add(ahead);
  // farthest tiles first, so the tile under the car is built last and can see every
  // neighbour's roads in the shared proximity grid
  const order = [...want].map((k) => {
    const p = k.split('_').map(Number);
    return { k, p, d: Math.hypot((p[0] + 0.5) * TILE - cx, (p[1] + 0.5) * TILE - cz) };
  }).sort((a, b) => b.d - a.d);
  for (const o of order) loadTile(o.p[0], o.p[1]);
  // a tile built from far away only holds boxes; rebuild it once the car is close
  const stale = [];
  for (const [k, t] of tiles) {
    const d = Math.hypot((t.tx + 0.5) * TILE - cx, (t.tz + 0.5) * TILE - cz);
    if (d < 900 && Math.hypot(t.builtAt[0] - cx, t.builtAt[1] - cz) > 700) stale.push(k);
  }
  for (const k of stale) { const t = tiles.get(k); if (!t) continue; const a = t.tx, b2 = t.tz; dropTile(k); loadTile(a, b2); }
  if (tiles.size > MAX_TILES) {
    const list = [...tiles.entries()].sort((p, q) => {
      const d1 = Math.hypot(p[1].tx * TILE + 512 - cx, p[1].tz * TILE + 512 - cz);
      const d2 = Math.hypot(q[1].tx * TILE + 512 - cx, q[1].tz * TILE + 512 - cz);
      return d2 - d1;
    });
    let over = tiles.size - MAX_TILES;
    for (const [k] of list) { if (over <= 0) break; if (!want.has(k)) { dropTile(k); over--; } }
  }
}

// ---------------------------------------------------------------- car
const car = { pos: new THREE.Vector2(0, 0), heading: 0, v: 0, lat: 0, speedKmh: 0 };

const VEHICLES = {
  rickshaw: { name: 'ركشة', accel: 3.0, max: 20, brakeDecel: 7.4, revAccel: 1.8, revMax: 5,
              wheelbase: 1.95, maxSteer: 0.62, latMax: 6.2, drag: 0.02, roll: 0.08, color: 0xd9a52b },
  amjad:    { name: 'أمجاد', accel: 2.6, max: 24, brakeDecel: 7.2, revAccel: 1.5, revMax: 4.5,
              wheelbase: 2.6, maxSteer: 0.55, latMax: 5.6, drag: 0.02, roll: 0.09, color: 0xdcd6c6 },
  taxi:     { name: 'تاكسي', accel: 4.0, max: 31, brakeDecel: 8.8, revAccel: 2.4, revMax: 6,
              wheelbase: 2.7, maxSteer: 0.52, latMax: 7.4, drag: 0.015, roll: 0.07, color: 0xe8d24a },
  karro:    { name: 'كارو',  accel: 1.1, max: 6.5, brakeDecel: 4.0, revAccel: 0.9, revMax: 2.5,
              wheelbase: 2.2, maxSteer: 0.75, latMax: 5.0, drag: 0.03, roll: 0.25, color: 0x8a6a45 },
  private:  { name: 'عربية خاصة', accel: 5.2, max: 38, brakeDecel: 9.6, revAccel: 2.8, revMax: 7,
              wheelbase: 2.85, maxSteer: 0.5, latMax: 8.4, drag: 0.012, roll: 0.06, color: 0x2f4a63 },
};
let vehicle = 'rickshaw';
const carGroup = new THREE.Group();
let carShadowPlane = null;
scene.add(carGroup);
{
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g2 = c.getContext('2d');
  // contact shadow only: the sun casts the real one now, so this is the dark line
  // where the tyres meet the road, not a stain under the whole vehicle
  const grd = g2.createRadialGradient(32, 32, 1, 32, 32, 30);
  grd.addColorStop(0, 'rgba(28,24,18,0.17)');
  grd.addColorStop(0.42, 'rgba(28,24,18,0.10)');
  grd.addColorStop(0.72, 'rgba(28,24,18,0.035)');
  grd.addColorStop(1, 'rgba(28,24,18,0)');
  g2.fillStyle = grd; g2.fillRect(0, 0, 64, 64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.9),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false,
      blending: THREE.NormalBlending, opacity: 1 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.09;
  carShadowPlane = shadow;
  carGroup.add(shadow);
}

function box(w, h, d, color, x, y, z, rot) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
  m.position.set(x, y, z);
  if (rot) m.rotation.z = rot;
  return m;
}

// ---------------------------------------------------------------- vehicles
// Every part is baked into ONE vertex-coloured mesh, so a readable silhouette
// costs a single draw call instead of twenty.
const _vm4 = new THREE.Matrix4(), _vq = new THREE.Quaternion(), _ve = new THREE.Euler();
const _vv = new THREE.Vector3(), _vs = new THREE.Vector3(1, 1, 1), _vc = new THREE.Color();

function trapGeo(wFront, wBack, h, d) {
  const a = wFront / 2, b = wBack / 2, hy = h / 2, hz = d / 2;
  const v = [-a, -hy, hz, a, -hy, hz, a, hy, hz, -a, hy, hz,
             -b, -hy, -hz, b, -hy, -hz, b, hy, -hz, -b, hy, -hz];
  const idx = [0,1,2, 0,2,3, 5,4,7, 5,7,6, 1,5,6, 1,6,2, 4,0,3, 4,3,7, 3,2,6, 3,6,7, 4,5,1, 4,1,0];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const P_BOX = (w, h, d, c, x, y, z, rx, ry, rz) => ({ g: new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz });
const P_TRAP = (wf, wb, h, d, c, x, y, z, rx) => ({ g: trapGeo(wf, wb, h, d), c, x, y, z, rx });
const P_CYL = (r1, r2, h, seg, c, x, y, z, rx, ry, rz) => ({ g: new THREE.CylinderGeometry(r1, r2, h, seg), c, x, y, z, rx, ry, rz });

function partsGeo(parts) {
  const pos = [], nor = [], col = [];
  for (const p of parts) {
    const g = p.g.index ? p.g.toNonIndexed() : p.g;
    _ve.set(p.rx || 0, p.ry || 0, p.rz || 0);
    _vq.setFromEuler(_ve);
    _vv.set(p.x || 0, p.y || 0, p.z || 0);
    _vm4.compose(_vv, _vq, _vs);
    g.applyMatrix4(_vm4);
    const pa = g.attributes.position.array, na = g.attributes.normal.array;
    _vc.set(p.c);
    for (let i = 0; i < pa.length; i += 3) {
      pos.push(pa[i], pa[i + 1], pa[i + 2]);
      nor.push(na[i], na[i + 1], na[i + 2]);
      col.push(_vc.r, _vc.g, _vc.b);
    }
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return geo;
}

const DARKP = 0x2b2b2e, GLASS = 0x9dc0c9, CHROME = 0xb9b3a6, LAMPC = 0xffe9b0;

function wheel(r, w, c, x, z, hub) {
  const out = [P_CYL(r, r, w, 14, DARKP, x, r, z, 0, 0, Math.PI / 2),
               P_CYL(r * 0.34, r * 0.34, w + 0.04, 8, hub || CHROME, x, r, z, 0, 0, Math.PI / 2)];
  return out;
}

function rickshawParts(col) {
  return [
    P_BOX(1.24, 0.12, 2.30, DARKP, 0, 0.40, 0),                    // chassis
    P_TRAP(1.34, 1.28, 0.64, 1.55, col, 0, 0.74, -0.42),           // passenger body, tapered
    P_BOX(1.36, 0.44, 1.42, GLASS, 0, 1.18, -0.42),                // window band
    P_BOX(1.24, 0.46, 0.05, GLASS, 0, 1.20, -1.18),                // rear window
    P_BOX(1.34, 0.10, 0.08, col, 0, 0.95, -1.20),                  // rear waist rail
    P_BOX(1.34, 0.08, 1.66, col, 0, 1.46, -0.42),                  // roof
    P_BOX(0.18, 0.12, 1.66, col, -0.62, 1.41, -0.42, 0, 0, 0.55),  // roof chamfer left
    P_BOX(0.18, 0.12, 1.66, col, 0.62, 1.41, -0.42, 0, 0, -0.55),  // roof chamfer right
    P_TRAP(0.94, 1.30, 0.70, 0.82, col, 0, 0.80, 0.62),            // front cowl, narrow nose
    P_BOX(1.08, 0.62, 0.06, DARKP, 0, 1.12, 0.40, -0.24),          // windscreen frame
    P_BOX(0.98, 0.52, 0.03, GLASS, 0, 1.12, 0.45, -0.24),          // windscreen glass, raked
    P_BOX(1.14, 0.14, 0.12, CHROME, 0, 0.52, 1.02),                // front bumper
    P_CYL(0.13, 0.13, 0.10, 10, LAMPC, 0, 0.84, 1.00, Math.PI / 2),// headlamp
    P_BOX(0.10, 0.10, 0.06, 0xffcf6a, -0.42, 0.88, 0.98),          // indicator
    P_BOX(0.10, 0.10, 0.06, 0xffcf6a, 0.42, 0.88, 0.98),
    P_BOX(0.58, 0.05, 0.05, DARKP, 0, 1.04, 0.26),                 // handlebar
    P_BOX(0.20, 0.10, 0.05, 0xcc3322, -0.46, 0.90, -1.20),         // tail lamps
    P_BOX(0.20, 0.10, 0.05, 0xcc3322, 0.46, 0.90, -1.20),
    ...wheel(0.30, 0.12, col, 0, 1.00, 0xfff2c9),
    ...wheel(0.32, 0.16, col, -0.62, -0.62),
    ...wheel(0.32, 0.16, col, 0.62, -0.62),
  ];
}

function sedanParts(col, taxi) {
  const parts = [
    P_BOX(1.80, 0.54, 4.10, col, 0, 0.68, 0),                       // main body
    P_TRAP(1.74, 1.68, 0.30, 1.15, col, 0, 1.04, 1.44),             // bonnet, tapered
    P_TRAP(1.68, 1.74, 0.32, 0.95, col, 0, 1.05, -1.55),            // boot
    P_TRAP(1.56, 1.68, 0.58, 1.80, col, 0, 1.32, -0.15),            // cabin, narrower roof
    P_BOX(1.50, 0.50, 0.05, GLASS, 0, 1.30, 0.78, -0.44),           // windscreen
    P_BOX(1.44, 0.44, 0.05, GLASS, 0, 1.30, -1.08, 0.40),           // rear glass
    P_BOX(0.05, 0.40, 1.42, GLASS, -0.78, 1.30, -0.15),             // side glass
    P_BOX(0.05, 0.40, 1.42, GLASS, 0.78, 1.30, -0.15),
    P_BOX(1.82, 0.16, 0.13, CHROME, 0, 0.52, 2.06),                 // bumpers
    P_BOX(1.82, 0.16, 0.13, CHROME, 0, 0.52, -2.06),
    P_BOX(0.26, 0.12, 0.06, LAMPC, -0.62, 0.86, 2.04),              // headlamps
    P_BOX(0.26, 0.12, 0.06, LAMPC, 0.62, 0.86, 2.04),
    P_BOX(0.22, 0.10, 0.06, 0xcc3322, -0.62, 0.90, -2.04),          // tail lamps
    P_BOX(0.22, 0.10, 0.06, 0xcc3322, 0.62, 0.90, -2.04),
    ...wheel(0.34, 0.20, col, -0.84, 1.32),
    ...wheel(0.34, 0.20, col, 0.84, 1.32),
    ...wheel(0.34, 0.20, col, -0.84, -1.32),
    ...wheel(0.34, 0.20, col, 0.84, -1.32),
  ];
  if (taxi) parts.push(P_BOX(0.62, 0.22, 0.26, DARKP, 0, 1.70, -0.10));
  return parts;
}

function pickupParts(col) {
  return [
    P_BOX(1.86, 0.60, 4.00, col, 0, 0.72, -0.1),
    P_TRAP(1.78, 1.72, 0.34, 1.05, col, 0, 1.10, 1.40),
    P_TRAP(1.70, 1.66, 0.62, 1.35, col, 0, 1.36, 0.45),
    P_BOX(1.58, 0.50, 0.05, GLASS, 0, 1.34, 1.06, -0.42),
    P_BOX(0.05, 0.40, 1.10, GLASS, -0.80, 1.34, 0.42),
    P_BOX(0.05, 0.40, 1.10, GLASS, 0.80, 1.34, 0.42),
    P_BOX(1.80, 0.10, 1.90, 0x5a5a52, 0, 0.98, -1.45),              // bed floor
    P_BOX(0.10, 0.46, 1.90, col, -0.88, 1.20, -1.45),
    P_BOX(0.10, 0.46, 1.90, col, 0.88, 1.20, -1.45),
    P_BOX(1.86, 0.46, 0.10, col, 0, 1.20, -2.38),
    P_BOX(1.88, 0.16, 0.13, CHROME, 0, 0.52, 1.98),
    P_BOX(1.88, 0.16, 0.13, CHROME, 0, 0.52, -2.42),
    P_BOX(0.26, 0.12, 0.06, LAMPC, -0.64, 0.92, 1.96),
    P_BOX(0.26, 0.12, 0.06, LAMPC, 0.64, 0.92, 1.96),
    ...wheel(0.36, 0.22, col, -0.88, 1.30),
    ...wheel(0.36, 0.22, col, 0.88, 1.30),
    ...wheel(0.36, 0.22, col, -0.88, -1.30),
    ...wheel(0.36, 0.22, col, 0.88, -1.30),
  ];
}

function cartParts(col) {
  return [
    P_BOX(1.40, 0.14, 2.30, col, 0, 0.86, 0),
    P_BOX(1.40, 0.46, 0.12, col, 0, 1.16, -1.06),
    P_BOX(0.12, 0.92, 1.55, 0x6b5236, -0.54, 1.14, 1.45),
    P_BOX(0.12, 0.92, 1.55, 0x6b5236, 0.54, 1.14, 1.45),
    P_BOX(0.52, 0.76, 1.45, 0x6b4b32, 0, 1.18, 2.15),
    P_BOX(0.34, 0.34, 0.52, 0x5b3f2a, 0, 1.62, 2.86),
    P_CYL(0.62, 0.62, 0.10, 16, 0x4a3524, -0.86, 0.62, -0.10, 0, 0, Math.PI / 2),
    P_CYL(0.62, 0.62, 0.10, 16, 0x4a3524, 0.86, 0.62, -0.10, 0, 0, Math.PI / 2),
    P_CYL(0.18, 0.18, 0.12, 10, 0x8a6a45, -0.86, 0.62, -0.10, 0, 0, Math.PI / 2),
    P_CYL(0.18, 0.18, 0.12, 10, 0x8a6a45, 0.86, 0.62, -0.10, 0, 0, Math.PI / 2),
  ];
}

function shadowCar(group) {
  group.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.type !== 'PlaneGeometry') o.castShadow = true; });
}

function buildVehicle(kind) {
  while (carGroup.children.length) {
    const c = carGroup.children.pop();
    if (c === carShadowPlane) continue;
    if (c.geometry) c.geometry.dispose();
  }
  const spec = VEHICLES[kind];
  let parts;
  if (kind === 'rickshaw') parts = rickshawParts(spec.color);
  else if (kind === 'taxi') parts = sedanParts(spec.color, true);
  else if (kind === 'private') parts = sedanParts(spec.color, false);
  else if (kind === 'amjad') parts = pickupParts(spec.color);
  else parts = cartParts(spec.color);
  const mesh = new THREE.Mesh(partsGeo(parts), carBodyMat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  carGroup.add(mesh);
  if (carShadowPlane) carGroup.add(carShadowPlane);
}

const ICONS = {
  play: '<svg viewBox="0 0 24 24" width="20" height="20" role="img" aria-label="ابدأ"><path d="M7.6 5.5 17.6 12 7.6 18.5Z" fill="currentColor"/></svg>',
  day: '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.3"/><path d="M12 2.4v2.3M12 19.3v2.3M2.4 12h2.3M19.3 12h2.3M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6"/></g></svg>',
  sunset: '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2.6 15.4h18.8"/><path d="M7.4 15.4a4.6 4.6 0 0 1 9.2 0"/><path d="M12 4v2.4M5.9 7.4l1.7 1.7M18.1 7.4l-1.7 1.7"/><path d="M5.6 19.8h12.8"/></g></svg>',
  night: '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.2 14.8A8.2 8.2 0 1 1 11.2 3.6a6.4 6.4 0 0 0 9 11.2z"/><path d="M18.4 4.6v2.4M17.2 5.8h2.4"/></g></svg>',
};
const TOD_LABEL = { day: 'نهار', sunset: 'غروب', night: 'ليل' };

const VEH_SVG = {
  rickshaw: '<svg viewBox="0 0 120 44"><g fill="none" stroke="#e8d8ae" stroke-width="2.5"><circle cx="30" cy="34" r="8"/><circle cx="86" cy="34" r="8"/><path d="M18 26 L22 12 L72 12 L86 26"/><path d="M22 12 L72 12" /></g><path d="M24 26 L84 26" stroke="#d6a64a" stroke-width="3"/></svg>',
  amjad: '<svg viewBox="0 0 120 44"><path d="M14 30 L14 14 L78 14 L92 24 L100 24 L100 30 Z" fill="rgba(232,216,174,.22)" stroke="#e8d8ae" stroke-width="2.5"/><rect x="20" y="18" width="14" height="7" fill="#e8d8ae" opacity=".8"/><rect x="40" y="18" width="14" height="7" fill="#e8d8ae" opacity=".8"/><circle cx="32" cy="34" r="7" fill="none" stroke="#e8d8ae" stroke-width="2.5"/><circle cx="84" cy="34" r="7" fill="none" stroke="#e8d8ae" stroke-width="2.5"/></svg>',
  taxi: '<svg viewBox="0 0 120 44"><path d="M10 30 L12 22 L30 20 L40 12 L78 12 L88 20 L106 22 L108 30 Z" fill="rgba(232,216,174,.22)" stroke="#e8d8ae" stroke-width="2.5"/><rect x="44" y="14" width="12" height="6" fill="#e8d8ae" opacity=".8"/><rect x="60" y="14" width="12" height="6" fill="#e8d8ae" opacity=".8"/><rect x="52" y="6" width="14" height="5" fill="#d6a64a"/><circle cx="32" cy="33" r="7" fill="none" stroke="#e8d8ae" stroke-width="2.5"/><circle cx="86" cy="33" r="7" fill="none" stroke="#e8d8ae" stroke-width="2.5"/></svg>',
  karro: '<svg viewBox="0 0 120 44"><path d="M14 28 L14 18 L54 18 L54 28 Z" fill="rgba(232,216,174,.22)" stroke="#e8d8ae" stroke-width="2.5"/><path d="M54 22 L78 22" stroke="#e8d8ae" stroke-width="2"/><path d="M82 14 L96 14 L98 24 L96 32 L88 32 L86 24 L82 24 Z" fill="rgba(232,216,174,.3)" stroke="#e8d8ae" stroke-width="2"/><circle cx="30" cy="32" r="9" fill="none" stroke="#e8d8ae" stroke-width="2.5"/></svg>',
  private: '<svg viewBox="0 0 120 44"><path d="M8 30 L10 23 L28 21 L40 11 L80 11 L92 21 L110 23 L112 30 Z" fill="rgba(120,160,190,.35)" stroke="#cfe0ea" stroke-width="2.5"/><rect x="44" y="13" width="14" height="6" fill="#cfe0ea" opacity=".75"/><rect x="62" y="13" width="14" height="6" fill="#cfe0ea" opacity=".75"/><circle cx="32" cy="33" r="7" fill="none" stroke="#cfe0ea" stroke-width="2.5"/><circle cx="88" cy="33" r="7" fill="none" stroke="#cfe0ea" stroke-width="2.5"/></svg>',
};



function setVehicle(kind) {
  vehicle = kind;
  buildVehicle(kind);
  shadowCar(carGroup);
  car.v = 0; car.lat = 0;
  document.querySelectorAll('.veh').forEach((el) => el.classList.toggle('on', el.dataset.k === kind));
}
buildVehicle('rickshaw');
shadowCar(carGroup);

// ---------------------------------------------------------------- input
const input = { steer: 0, gas: false, brake: false, hand: false };
const kbd = { steer: 0, gas: false, brake: false, hand: false };
const keys = new Set();
addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
function readKeys() {
  let s = 0;
  if (keys.has('arrowleft') || keys.has('a')) s -= 1;
  if (keys.has('arrowright') || keys.has('d')) s += 1;
  kbd.steer = s;
  kbd.gas = keys.has('arrowup') || keys.has('w');
  kbd.brake = keys.has('arrowdown') || keys.has('s');
  kbd.hand = keys.has(' ');
}

// --- steering wheel: drag around the arc, springs back on release
// Every element the game wires up is looked up once and recorded if it is missing.
// A missing id is reported by name; it must never throw "null.addEventListener".
const MISSING_DOM = [];
function need(sel) {
  const el = document.querySelector(sel);
  if (!el) MISSING_DOM.push(sel);
  return el;
}
function wire(el, type, fn, opts) {
  if (el) el.addEventListener(type, fn, opts);
}
const wheelZone = need('#wheelZone'), wheelEl = need('#wheel');
const MAX_WHEEL_ANGLE = 2.0;     // radians of thumb travel that means full lock
let wheelPointer = null;
function wheelCentre() {
  if (!wheelEl) return { x: 0, y: 0 };
  const r = wheelEl.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
function setWheelVisual(s) {
  if (wheelEl) wheelEl.style.transform = `rotate(${s * 115}deg)`;
}
wire(wheelZone, 'pointerdown', (e) => {
  wheelPointer = e.pointerId;
  if (wheelEl) wheelEl.classList.add('turning');
  wheelZone.setPointerCapture(e.pointerId);
  const c = wheelCentre();
  const a = Math.atan2(e.clientX - c.x, -(e.clientY - c.y));
  input.steer = Math.max(-1, Math.min(1, a / MAX_WHEEL_ANGLE));
  setWheelVisual(input.steer);
});
wire(wheelZone, 'pointermove', (e) => {
  if (e.pointerId !== wheelPointer) return;
  const c = wheelCentre();
  const a = Math.atan2(e.clientX - c.x, -(e.clientY - c.y));
  input.steer = Math.max(-1, Math.min(1, a / MAX_WHEEL_ANGLE));
  setWheelVisual(input.steer);
});
function releaseWheel(e) {
  if (e.pointerId !== wheelPointer) return;
  wheelPointer = null;
  input.steer = 0;
  if (wheelEl) wheelEl.classList.remove('turning');
  setWheelVisual(0);
}
wire(wheelZone, 'pointerup', releaseWheel);
wire(wheelZone, 'pointercancel', releaseWheel);

for (const [id, key] of [['#gas', 'gas'], ['#brake', 'brake'], ['#hand', 'hand']]) {
  const el = need(id);
  if (!el) continue;
  const on = (e) => { e.preventDefault(); input[key] = true; el.classList.add('on'); };
  const off = (e) => { e.preventDefault(); input[key] = false; el.classList.remove('on'); };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointercancel', off);
  el.addEventListener('pointerleave', off);
}

// ---------------------------------------------------------------- time of day
const headLight = new THREE.PointLight(0xfff0c8, 0, 55, 2);
scene.add(headLight);

function setSkyColors(topHex, botHex) {
  const geo = window.__skyGeo;
  if (!geo) return;
  const pos = geo.attributes.position;
  const col = geo.attributes.color;
  const top = new THREE.Color(topHex), bot = new THREE.Color(botHex);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 2200;
    const t = Math.max(0, Math.min(1, (y + 0.15) / 1.1));
    const c = bot.clone().lerp(top, Math.pow(t, 0.75));
    col.setXYZ(i, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
}

function applyTime(h) {
  todHours = ((h % 24) + 24) % 24;
  let i = 0;
  while (i < TOD_STOPS.length - 2 && todHours > TOD_STOPS[i + 1][0]) i++;
  const [h0, k0] = TOD_STOPS[i], [h1, k1] = TOD_STOPS[i + 1];
  const t = h1 > h0 ? Math.min(1, Math.max(0, (todHours - h0) / (h1 - h0))) : 0;
  const A = TODS[k0], B = TODS[k1];
  const keyI = lerpN(A.keyI, B.keyI, t);
  const ratio = lerpN(A.ratio, B.ratio, t);
  const fogNear = lerpN(A.fogNear, B.fogNear, t), fogFar = lerpN(A.fogFar, B.fogFar, t);
  const ortho = lerpN(A.ortho, B.ortho, t), orthoY = lerpN(A.orthoY, B.orthoY, t);

  setSkyColors(lerpC(A.zenith, B.zenith, t).getHex(), lerpC(A.horizon, B.horizon, t).getHex());
  const fogC = lerpC(A.fog, B.fog, t);
  scene.background = fogC;
  scene.fog.color.copy(fogC);
  scene.fog.near = fogNear;
  scene.fog.far = fogFar;
  sun.intensity = keyI;
  sun.color.copy(lerpC(A.key, B.key, t));
  hemi.color.copy(lerpC(A.fill, B.fill, t));
  hemi.intensity = keyI * ratio;
  ground.material.color.copy(lerpC(A.ground, B.ground, t));

  // sun arc from the clock: up at 6, highest at 12.5, down at 19
  const sunUp = Math.sin(Math.PI * (todHours - 6) / 13);
  if (sunUp > 0.02) {
    SUN_DIR = sunDirFrom(62 * sunUp, 90 + 180 * Math.min(1, Math.max(0, (todHours - 6) / 13)));
  } else {
    SUN_DIR = sunDirFrom(TODS.night.elev, TODS.night.az);   // moonlight
  }
  const nightF = 1 - Math.min(1, Math.max(0, sunUp / 0.22));

  const sc2 = sun.shadow.camera;
  const oX = Math.min(ortho, 70), oY = Math.min(orthoY, 70);
  sc2.left = -oX; sc2.right = oX; sc2.top = oY; sc2.bottom = -oY;
  sc2.updateProjectionMatrix();

  roadMat.color.setScalar(1 + nightF * 0.6);
  headLight.intensity = nightF * 2.2;
  // night: shop signs light up and the windows glow, nothing else changes
  signMat.emissiveIntensity = nightF * 0.95;
  bldMat.emissiveIntensity = nightF * 0.09;
  const el = $('#tod');
  if (el) el.textContent = TOD_LABEL[k0 === k1 ? k0 : (t < 0.5 ? k0 : k1)];
}

function applyTod(name) {
  tod = name;
  applyTime(TODS[name].h);
}

// ---------------------------------------------------------------- landmarks
const lmGroup = new THREE.Group();
scene.add(lmGroup);
const matStone = new THREE.MeshLambertMaterial({ color: 0xcdb692 });
const matMosque = new THREE.MeshLambertMaterial({ color: 0xd8c7a6 });
const matDome = new THREE.MeshLambertMaterial({ color: 0x8fae9c });
const matTower = new THREE.MeshLambertMaterial({ color: 0x9fb0b8 });
const matTowerTop = new THREE.MeshLambertMaterial({ color: 0xb9c6cb });
const matRing = new THREE.MeshLambertMaterial({ color: 0xbfae8c });
const LM_H = { tower: 52, building: 22, mosque: 12, museum: 14, stadium: 12, market: 9, square: 4, park: 4, other: 9, bridge: 0 };

function buildLandmarks() {
  for (const l of LANDMARKS) {
    if (l.cat === 'bridge') continue;
    const x = (l.lon - LON0) * MX, z = -(l.lat - LAT0) * MZ;
    const h = l.height_m || LM_H[l.cat] || 9;
    let node;
    if (l.cat === 'stadium') {
      node = new THREE.Mesh(new THREE.TorusGeometry(56, 8, 5, 18), matRing);
      node.rotation.x = -Math.PI / 2;
      node.position.set(x, 7, z);
    } else if (l.cat === 'mosque') {
      node = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(20, 9, 20), matMosque);
      base.position.y = 4.5; node.add(base);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(8, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2), matDome);
      dome.position.y = 9; node.add(dome);
      const min = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.1, 26, 8), matMosque);
      min.position.set(12, 13, 0); node.add(min);
      node.position.set(x, 0, z);
    } else if (l.cat === 'tower') {
      node = new THREE.Group();
      const b = new THREE.Mesh(new THREE.BoxGeometry(20, h, 20), matTower);
      b.position.y = h / 2; node.add(b);
      const top = new THREE.Mesh(new THREE.BoxGeometry(12, h * 0.2, 12), matTowerTop);
      top.position.y = h + h * 0.1; node.add(top);
      node.position.set(x, 0, z);
    } else {
      const w = l.cat === 'building' ? 34 : 24;
      node = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), matStone);
      node.position.set(x, h / 2, z);
    }
    lmGroup.add(node);
  }
}

function nearestLandmark() {
  let best = 1e9, name = '';
  for (const l of LANDMARKS) {
    const x = (l.lon - LON0) * MX, z = -(l.lat - LAT0) * MZ;
    const d = Math.hypot(x - car.pos.x, z - car.pos.y);
    if (d < best) { best = d; name = l.name_ar || l.name_en || ''; }
  }
  return best < 170 ? name : '';
}

// ---------------------------------------------------------------- collision
function collide(nx, nz, rad) {
  const r = rad || 1.45;
  const ptx = Math.floor(nx / TILE), ptz = Math.floor(nz / TILE);
  const gx = Math.floor(nx / 96), gz = Math.floor(nz / 96);
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const t = tiles.get((ptx + dx) + '_' + (ptz + dz));
      if (!t || !t.grid.size) continue;
      for (let zz = -1; zz <= 1; zz++) {
        for (let xx = -1; xx <= 1; xx++) {
          const arr = t.grid.get((gx + xx) + ',' + (gz + zz));
          if (!arr) continue;
          for (const i of arr) {
            if (nx > t.aabb[i] - r && nx < t.aabb[i + 2] + r && nz > t.aabb[i + 1] - r && nz < t.aabb[i + 3] + r) return true;
          }
        }
      }
    }
  }
  return false;
}

function inWater(x, z) {
  const ptx = Math.floor(x / TILE), ptz = Math.floor(z / TILE);
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const t = tiles.get((ptx + dx) + '_' + (ptz + dz));
      if (!t) continue;
      for (const poly of t.water) {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
          if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
        }
        if (inside) return true;
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------- driving
function physicsStep(st, inp, spec, dt) {
  // inp: {steer, gas, brake, hand} booleans/-1..1 ; st: {v, heading, lat}
  const gas = inp.gas ? 1 : 0, brake = inp.brake ? 1 : 0, hand = !!inp.hand;
  const v = st.v;

  // longitudinal: engine builds as speed rises toward the top speed
  const engine = gas * spec.accel * Math.max(0, 1 - Math.max(0, v) / spec.max);
  let dv = engine * dt;
  dv -= spec.drag * v * dt;                       // air drag
  dv -= spec.roll * Math.sign(v) * dt;            // rolling resistance
  if (brake) {
    if (v > 0.4) dv -= spec.brakeDecel * dt;      // braking, never reverses the sign
    else if (v > -spec.revMax + 0.2) dv -= spec.revAccel * dt; // reverse from a stop
  }
  if (hand) dv -= Math.sign(v) * spec.brakeDecel * 0.55 * dt;
  st.v = v + dv;
  if (!gas && !brake && Math.abs(st.v) < 0.25) st.v = 0;
  st.v = Math.max(-spec.revMax, Math.min(spec.max, st.v));

  // steering: a short ramp into the lock (and a quicker return), and less lock at speed
  const target = Math.max(-1, Math.min(1, inp.steer || 0));
  const prevSteer = st.steer || 0;
  const rate = Math.abs(target) > Math.abs(prevSteer) ? 4.2 : 7.0;
  st.steer = prevSteer + Math.max(-rate * dt, Math.min(rate * dt, target - prevSteer));
  const sp = Math.abs(st.v);
  const spN = Math.min(1, sp / 33.3);
  // lock: 35 degrees at rest down to 8 degrees at 120 km/h, with input^1.6 for feel
  const lockFactor = 1 - 0.77 * spN;
  const sIn = Math.sign(st.steer) * Math.pow(Math.abs(st.steer), 1.6);
  const steerAngle = sIn * spec.maxSteer * lockFactor;
  let yawRate = (st.v / spec.wheelbase) * Math.tan(steerAngle);
  // graded grip ceiling: past the limit the tyre gives up gently instead of clipping
  const capBase = (hand ? 0.55 : 1) * spec.latMax / Math.max(sp, 1.5);
  const over = Math.abs(yawRate) - capBase;
  if (over > 0) {
    // at most 35% past the grip ceiling, so the car slides wide instead of railing round
    const soft = Math.min(capBase * 0.35, over * 0.15);
    yawRate = Math.sign(yawRate) * (capBase + soft);
    st.gripOver = over;
  } else st.gripOver = 0;
  st.heading += yawRate * dt;

  // lateral: grip holds the line; the handbrake lets the back slide
  if (hand) {
    st.lat += -yawRate * sp * 0.85 * dt;
    st.lat *= Math.max(0, 1 - 1.15 * dt);
  } else {
    st.lat *= Math.max(0, 1 - 11 * dt);
  }
  // keep a slide inside 25 degrees
  const latCap = Math.tan(25 * Math.PI / 180) * Math.max(2, Math.abs(st.v));
  st.lat = Math.max(-latCap, Math.min(latCap, st.lat));
  st.yawRate = yawRate;
  // slip angle: what the tyres are actually doing, published for the audio pass
  st.slipAngle = Math.abs(st.lat) / Math.max(1.5, Math.abs(st.v)) + (hand ? 0.30 : 0);
  return st;
}

function stepCar(dt) {
  readKeys();
  const inp = {
    steer: input.steer || kbd.steer,
    gas: input.gas || kbd.gas,
    brake: input.brake || kbd.brake,
    hand: input.hand || kbd.hand,
  };
  const spec = VEHICLES[vehicle];
  physicsStep(car, inp, spec, dt);

  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  const rx = Math.cos(car.heading), rz = -Math.sin(car.heading);
  let nx = car.pos.x + (fx * car.v + rx * car.lat) * dt;
  let nz = car.pos.y + (fz * car.v + rz * car.lat) * dt;

  if (collide(nx, nz)) {
    const vBefore = Math.abs(car.v);
    if (!collide(car.pos.x, nz)) { nx = car.pos.x; car.v *= 0.45; }
    else if (!collide(nx, car.pos.y)) { nz = car.pos.y; car.v *= 0.45; }
    else { nx = car.pos.x; nz = car.pos.y; car.v *= -0.12; car.lat = 0; }
    const dvHit = Math.abs(vBefore - Math.abs(car.v));
    if (dvHit > 1.5) collideReaction(dvHit, nx, nz);
  }
  if (inWater(nx, nz)) { nx = car.pos.x; nz = car.pos.y; car.v *= -0.15; car.lat = 0; }
  car.pos.set(nx, nz);
  car.speedKmh = Math.abs(car.v) * 3.6;
  carGroup.position.set(nx, 0, nz);
  carGroup.rotation.y = car.heading;
  headLight.position.set(nx + Math.sin(car.heading) * 7, 1.4, nz + Math.cos(car.heading) * 7);
  // weight transfer: lean out of the turn, nose down under braking, up under power
  const yaw = car.yawRate || 0;
  const accel = (car.v - (car.prevV || 0)) / Math.max(dt, 1e-3);
  car.prevV = car.v;
  const tRoll = Math.max(-0.10, Math.min(0.10, yaw * car.v * 0.011));
  const tPitch = Math.max(-0.055, Math.min(0.045, accel * 0.0055));
  const k = 1 - Math.exp(-9 * dt);
  car.roll = (car.roll || 0) + (tRoll - (car.roll || 0)) * k;
  car.pitch = (car.pitch || 0) + (tPitch - (car.pitch || 0)) * k;
  carGroup.rotation.z = car.roll;
  carGroup.rotation.x = -car.pitch;
}

// headless measurement of the real model, for honest numbers
function measureVehicle(kind) {
  const spec = VEHICLES[kind];
  const dt = 1 / 120;
  const out = {};
  // 0-50 km/h
  let st = { v: 0, heading: 0, lat: 0 };
  let t = 0;
  while (st.v < 13.89 && t < 60) { physicsStep(st, { steer: 0, gas: true }, spec, dt); t += dt; }
  out.zeroTo50 = +t.toFixed(2);
  out.topKmh = Math.round(st.v * 3.6);
  // braking distance from 50 km/h
  st = { v: 13.89, heading: 0, lat: 0 };
  let d = 0; t = 0;
  while (st.v > 0.3 && t < 30) { physicsStep(st, { steer: 0, gas: false, brake: true }, spec, dt); d += st.v * dt; t += dt; }
  out.brakeDist50 = +d.toFixed(1);
  out.brakeTime = +t.toFixed(2);
  // turn radius at 20 km/h and at 80 km/h (or at top speed if lower)
  const radiusAt = (speed) => {
    const s = { v: speed, heading: 0, lat: 0 };
    // let the steering ramp settle before reading the radius
    for (let i = 0; i < 180; i++) physicsStep(s, { steer: 1, gas: true }, spec, dt);
    const r = Math.abs(s.yawRate) > 1e-4 ? speed / Math.abs(s.yawRate) : 9999;
    return +r.toFixed(1);
  };
  out.radius20 = radiusAt(5.56);
  out.radius80 = radiusAt(Math.min(22.2, spec.max * 0.95));
  out.radius80speed = Math.round(Math.min(22.2, spec.max * 0.95) * 3.6);
  return out;
}



// ---------------------------------------------------------------- collision reaction
// trauma + hit stop + debris + flash + sound, all driven by one delta-v number
let hitStopUntil = 0, flashUntil = 0, debrisMesh = null, hitStops = 0, lastHitStopMs = 0, flashes = 0, sounds = 0;
const DEBRIS_N = 20;
const deb = { pos: [], vel: [], life: [], active: false, born: 0 };

function ensureDebris() {
  if (debrisMesh) return;
  const geo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  const mat = new THREE.MeshLambertMaterial({ color: 0x9a9488, transparent: true, opacity: 1 });
  debrisMesh = new THREE.InstancedMesh(geo, mat, DEBRIS_N);
  debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debrisMesh.frustumCulled = false;
  debrisMesh.visible = false;
  scene.add(debrisMesh);
  const m = new THREE.Matrix4();
  m.makeScale(0, 0, 0);
  for (let i = 0; i < DEBRIS_N; i++) {
    debrisMesh.setMatrixAt(i, m);
    deb.pos.push(new THREE.Vector3());
    deb.vel.push(new THREE.Vector3());
    deb.life.push(0);
  }
  debrisMesh.instanceMatrix.needsUpdate = true;
}

function spawnDebris(x, z, strength) {
  ensureDebris();
  const n = Math.round(12 + strength * 8);
  deb.active = true; deb.born = performance.now();
  debrisMesh.visible = true;
  debrisMesh.material.opacity = 1;
  for (let i = 0; i < DEBRIS_N; i++) {
    if (i < n) {
      deb.pos[i].set(x + (Math.random() - 0.5) * 0.8, 0.7 + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.8);
      const a = Math.random() * Math.PI * 2, sp2 = 2.2 + Math.random() * 4.5 * (0.5 + strength);
      deb.vel[i].set(Math.cos(a) * sp2, 2.2 + Math.random() * 3.4, Math.sin(a) * sp2);
      deb.life[i] = 0.4;
    } else { deb.life[i] = 0; }
  }
}

function stepDebris(dt) {
  if (!deb.active || !debrisMesh) return;
  let alive = 0;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sc = new THREE.Vector3();
  for (let i = 0; i < DEBRIS_N; i++) {
    if (deb.life[i] > 0) {
      deb.life[i] -= dt;
      deb.vel[i].y -= 14 * dt;
      deb.pos[i].addScaledVector(deb.vel[i], dt);
      if (deb.pos[i].y < 0.08) { deb.pos[i].y = 0.08; deb.vel[i].y *= -0.32; deb.vel[i].x *= 0.7; deb.vel[i].z *= 0.7; }
      alive++;
      const k = Math.max(0, deb.life[i] / 0.4);
      sc.setScalar(0.4 + 0.6 * k);
      e.set(deb.life[i] * 12, deb.life[i] * 9, 0); q.setFromEuler(e);
      m.compose(deb.pos[i], q, sc);
    } else {
      m.makeScale(0, 0, 0);
    }
    debrisMesh.setMatrixAt(i, m);
  }
  debrisMesh.instanceMatrix.needsUpdate = true;
  const age = (performance.now() - deb.born) / 400;
  debrisMesh.material.opacity = Math.max(0, 1 - age);
  if (!alive) { deb.active = false; debrisMesh.visible = false; }
}

function collideReaction(dv, x, z) {
  const strength = Math.min(1, dv / 12);
  impactSound(strength); sounds++;
  addTrauma(Math.min(0.85, strength * 1.1));
  if (dv > 8) {
    // hit stop: the simulation freezes, the camera and the audio keep running
    const ms = 60 + Math.min(30, (dv - 8) * 6);
    hitStopUntil = performance.now() + ms;
    hitStops++; lastHitStopMs = Math.round(ms);
  }
  spawnDebris(x, z, strength);
  if (dv > 3.5) { flashUntil = performance.now() + 80; flashes++; }
  if (navigator.vibrate && dv > 6) { try { navigator.vibrate(Math.round(20 + strength * 60)); } catch (e) {} }
}

function stepFlash() {
  if (!flashEl) return;
  const on = performance.now() < flashUntil;
  flashEl.style.opacity = on ? '0.12' : '0';
}
let flashEl = null;
{
  flashEl = document.createElement('div');
  flashEl.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;background:#fff;opacity:0;pointer-events:none;z-index:60';
  document.body.appendChild(flashEl);
}

// ---------------------------------------------------------------- audio
// Procedural engine, tyres and wind. No samples: two oscillators through a lowpass,
// one noise buffer reused by the rattle, the tyres and the wind.
let actx = null, audio = null, audioFails = 0;

function noiseBuffer(ctx, seconds, rate) {
  const len = Math.floor((rate || 22050) * seconds);
  const buf = ctx.createBuffer(1, len, rate || 22050);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    last = 0.82 * last + 0.18 * w;      // a little low-pass so it reads as air, not hiss
    d[i] = last * 1.7;
  }
  return buf;
}

function initAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { audioFails++; return; }
  try { actx = new AC({ latencyHint: 'interactive' }); } catch (e) { audioFails++; return; }
  const master = actx.createGain(); master.gain.value = 0.85;
  const comp = actx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 3.5;
  comp.attack.value = 0.005; comp.release.value = 0.2;
  master.connect(comp); comp.connect(actx.destination);

  const buf = noiseBuffer(actx, 2);

  // engine: sawtooth fundamental + square octave through one lowpass, plus a rattle
  const engGain = actx.createGain(); engGain.gain.value = 0.0001;
  const engFilter = actx.createBiquadFilter();
  engFilter.type = 'lowpass'; engFilter.frequency.value = 520; engFilter.Q.value = 5;
  const osc1 = actx.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.value = 30;
  const osc2 = actx.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 60;
  const g1 = actx.createGain(); g1.gain.value = 0.55;
  const g2 = actx.createGain(); g2.gain.value = 0.20;
  osc1.connect(g1); osc2.connect(g2); g1.connect(engFilter); g2.connect(engFilter);
  const rattle = actx.createBufferSource(); rattle.buffer = buf; rattle.loop = true;
  const rattleHP = actx.createBiquadFilter(); rattleHP.type = 'highpass'; rattleHP.frequency.value = 240;
  const rattleGain = actx.createGain(); rattleGain.gain.value = 0.05;
  rattle.connect(rattleHP); rattleHP.connect(rattleGain); rattleGain.connect(engFilter);
  engFilter.connect(engGain); engGain.connect(master);

  // tyres: one noise buffer through a bandpass at 1800 Hz, driven by slip angle
  const tyreSrc = actx.createBufferSource(); tyreSrc.buffer = buf; tyreSrc.loop = true;
  const tyreBP = actx.createBiquadFilter(); tyreBP.type = 'bandpass';
  tyreBP.frequency.value = 1800; tyreBP.Q.value = 1.6;
  const tyreGain = actx.createGain(); tyreGain.gain.value = 0.0001;
  tyreSrc.connect(tyreBP); tyreBP.connect(tyreGain); tyreGain.connect(master);

  // wind: same buffer through a lowpass, linear with speed and capped
  const windSrc = actx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
  const windLP = actx.createBiquadFilter(); windLP.type = 'lowpass'; windLP.frequency.value = 600;
  const windGain = actx.createGain(); windGain.gain.value = 0.0001;
  windSrc.connect(windLP); windLP.connect(windGain); windGain.connect(master);

  // impact: two short layers, metal and glass, fired per collision
  const impGain = actx.createGain(); impGain.gain.value = 0.0001; impGain.connect(master);
  const impMetal = actx.createBiquadFilter(); impMetal.type = 'bandpass';
  impMetal.frequency.value = 320; impMetal.Q.value = 0.9; impMetal.connect(impGain);
  const impGlass = actx.createBiquadFilter(); impGlass.type = 'highpass';
  impGlass.frequency.value = 3200; impGlass.connect(impGain);

  osc1.start(); osc2.start(); rattle.start(); tyreSrc.start(); windSrc.start();
  audio = { master, comp, engGain, engFilter, osc1, osc2, rattleGain, tyreSrc, tyreBP, tyreGain, windLP, windGain, impGain, impMetal, impGlass, buf };
  if (actx.state === 'suspended') actx.resume();
}

addEventListener('pointerdown', initAudio, { once: true, passive: true });
document.addEventListener('visibilitychange', () => {
  if (!actx) return;
  if (document.hidden) actx.suspend(); else actx.resume();
});

function updateAudio(dt) {
  if (!audio || !actx) return;
  const spec = VEHICLES[vehicle];
  const sp = Math.abs(car.v);
  const throttle = (input.gas || kbd.gas) ? 1 : 0;
  const braking = (input.brake || kbd.brake) ? 1 : 0;
  // rpm: idle plus a speed band, pulled up by the throttle
  const gearSpan = Math.max(0.35, 0.28 + 0.72 * (sp / Math.max(1, spec.max)));
  const rpm = 800 + (sp / Math.max(1, spec.max)) * 5200 * gearSpan + throttle * 420 + braking * 120;
  const f = 30 + (rpm / 60) * 3.2;
  const now = actx.currentTime;
  audio.osc1.frequency.setTargetAtTime(f, now, 0.05);
  audio.osc2.frequency.setTargetAtTime(f * 2.02, now, 0.05);
  audio.engFilter.frequency.setTargetAtTime(400 + throttle * 2600, now, 0.08);
  const idle = sp < 1.2 ? 0.028 : 0.05;   // a stopped car idles, it does not hum at driving level
  const engLevel = idle + throttle * 0.15 + (sp / Math.max(1, spec.max)) * 0.05;
  audio.engGain.gain.setTargetAtTime(engLevel, now, 0.1);
  audio.rattleGain.gain.setTargetAtTime(0.02 + throttle * 0.05 + (sp > 1 ? 0.02 : 0), now, 0.1);

  // slip angle from the lateral speed the physics already tracks
  const slip = Math.max(car.slipAngle || 0, Math.abs(car.lat) / Math.max(1.5, sp));
  const squeal = slip > 0.35 ? Math.min(1, (slip - 0.35) / 0.5) : 0;
  const tyreLevel = Math.min(0.16, slip * 0.22) + squeal * 0.1;
  audio.tyreGain.gain.setTargetAtTime(tyreLevel, now, 0.06);
  audio.tyreBP.frequency.setTargetAtTime(1500 + squeal * 900, now, 0.1);

  const speedRatio = Math.min(1, sp / 33);
  let windLevel = Math.min(0.09, speedRatio * 0.09);
  windLevel *= (1 - Math.min(0.45, engLevel * 2.2));   // duck the wind when the engine rises
  audio.windGain.gain.setTargetAtTime(windLevel, now, 0.12);
  audio.windLP.frequency.setTargetAtTime(420 + speedRatio * 420, now, 0.12);
}

function impactSound(strength) {
  if (!audio || !actx) return;
  const t = actx.currentTime;
  const g = audio.impGain.gain;
  g.cancelScheduledValues(t);
  g.setValueAtTime(Math.min(0.9, 0.18 + strength * 0.7), t);
  g.exponentialRampToValueAtTime(0.0001, t + 0.28);
  const m = actx.createBufferSource(); m.buffer = audio.buf;
  const mg = actx.createGain(); mg.gain.value = Math.min(0.6, 0.2 + strength * 0.5);
  const mlp = actx.createBiquadFilter(); mlp.type = 'bandpass';
  mlp.frequency.value = 240 + strength * 180; mlp.Q.value = 0.8;
  m.connect(mlp); mlp.connect(mg); mg.connect(audio.impGain);
  const gl = actx.createBufferSource(); gl.buffer = audio.buf;
  const gg = actx.createGain(); gg.gain.value = Math.min(0.35, strength * 0.3);
  const ghp = actx.createBiquadFilter(); ghp.type = 'highpass'; ghp.frequency.value = 3600;
  gl.connect(ghp); ghp.connect(gg); gg.connect(audio.impGain);
  m.start(t); m.stop(t + 0.3); gl.start(t); gl.stop(t + 0.18);
  audio.engGain.gain.setTargetAtTime(0.01, t, 0.04);
  audio.engGain.gain.setTargetAtTime(0.05, t + 0.12, 0.2);
}

// ---------------------------------------------------------------- camera
// Spring arm: critically damped position and rotation, look-ahead along the body
// direction, speed field of view, boom collision and trauma shake.
const camPos = new THREE.Vector3(0, 7, -12);
const camVel = { x: 0, y: 0, z: 0 };
const camLook = new THREE.Vector3();
const camLookVel = { x: 0, y: 0, z: 0 };
const BASE_FOV = 60, MAX_FOV = 78;
let camHeading = 0, camHeadingVel = 0, camShakeT = 0;

// Unity-style critically damped spring, per axis
function smoothDamp(cur, target, velRef, key, smoothTime, dt) {
  const omega = 2 / Math.max(0.0001, smoothTime);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (velRef[key] + omega * change) * dt;
  velRef[key] = (velRef[key] - omega * temp) * exp;
  return target + (change + temp) * exp;
}
const smoothstep = (t) => t * t * (3 - 2 * t);

function addTrauma(v) { car.trauma = Math.min(1, (car.trauma || 0) + v); }

function stepCamera(dt) {
  const spec = VEHICLES[vehicle];
  const sp = Math.abs(car.v);
  const tSpeed = Math.min(1, sp / 33.3);            // 120 km/h reference
  const p = isPortrait();

  // boom per orientation: a portrait phone has a narrow horizontal field, so the same
  // 6.5 m fills the frame with car. Portrait pulls the arm back and lifts it, which is
  // what buys the road ahead; landscape keeps the spec's 6.5 m / 2.6 m.
  let back = (p ? 9.4 : 6.5) * (1 + 0.05 * tSpeed);
  const high = (p ? 6.2 : 2.6) + 0.25 * tSpeed;
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);

  // collision: walk the boom in until the point is clear, 0.4 m margin
  const full = back;
  let clear = false;
  for (let t = 1.0; t >= 0.22; t -= 0.05) {
    const cx2 = car.pos.x - fx * back * t, cz2 = car.pos.y - fz * back * t;
    if (!collide(cx2, cz2, 0.4)) { back = back * t; clear = true; break; }
  }
  if (!clear) back = full * 0.22;

  // feed-forward the car's velocity so the spring holds a steady boom length instead of
  // trailing metres behind at speed
  const vwx = fx * car.v, vwz = fz * car.v;
  const wantX = car.pos.x - fx * back + vwx * 0.22;
  const wantZ = car.pos.y - fz * back + vwz * 0.22;
  const wantY = high;

  camPos.x = smoothDamp(camPos.x, wantX, camVel, 'x', 0.22, dt);
  camPos.z = smoothDamp(camPos.z, wantZ, camVel, 'z', 0.22, dt);
  camPos.y = smoothDamp(camPos.y, wantY, camVel, 'y', 0.16, dt);

  // look-ahead: 8 m along the body plus 0.35 s of velocity, clamped to 12 m
  const vx = fx * car.v, vz = fz * car.v;
  let ax = vx * 0.35, az = vz * 0.35;
  const al = Math.hypot(ax, az);
  if (al > 12) { ax *= 12 / al; az *= 12 / al; }
  const lookAhead = p ? 9 : 8;   // portrait aims down harder: the road matters, the sky does not
  const lookX = car.pos.x + fx * lookAhead + ax + vwx * 0.14;
  const lookZ = car.pos.y + fz * lookAhead + az + vwz * 0.14;
  camLook.x = smoothDamp(camLook.x, lookX, camLookVel, 'x', 0.14, dt);
  camLook.z = smoothDamp(camLook.z, lookZ, camLookVel, 'z', 0.14, dt);
  camLook.y = smoothDamp(camLook.y, p ? 0.15 : 1.6, camLookVel, 'y', 0.14, dt);

  camera.position.copy(camPos);
  // never let the camera sit inside geometry, even if the car somehow does
  if (collide(camera.position.x, camera.position.z, 0.4)) {
    let cx3 = car.pos.x, cz3 = car.pos.y;
    for (let t = 0.1; t <= 1.0001; t += 0.1) {
      const px2 = car.pos.x - fx * back * t, pz2 = car.pos.y - fz * back * t;
      if (collide(px2, pz2, 0.4)) break;
      cx3 = px2; cz3 = pz2;
    }
    camera.position.x = cx3; camera.position.z = cz3;
    camPos.x = cx3; camPos.z = cz3;
  }

  // trauma shake: squared, from noise, never a sine
  car.trauma = Math.max(0, (car.trauma || 0) - 1.8 * dt);
  const tr = car.trauma * car.trauma;
  if (tr > 0.0001) {
    camShakeT += dt * 24;
    const nx2 = Math.sin(camShakeT * 1.7 + 0.3) * Math.sin(camShakeT * 0.9 + 1.1);
    const ny2 = Math.sin(camShakeT * 2.3 + 2.1) * Math.sin(camShakeT * 1.1 + 0.4);
    camera.position.x += nx2 * tr * 0.5;
    camera.position.y += ny2 * tr * 0.35;
  }
  camera.lookAt(camLook);

  // field of view per orientation: a portrait phone is narrow horizontally, so it needs a
  // wider vertical field to keep the same slice of road in frame
  const baseFov = p ? 74 : BASE_FOV, maxFov = p ? 86 : MAX_FOV;
  const fovT = baseFov + (maxFov - baseFov) * smoothstep(tSpeed);
  if (Math.abs(camera.fov - fovT) > 0.05) { camera.fov = fovT; camera.updateProjectionMatrix(); }

  sun.position.set(car.pos.x + SUN_DIR.x * 220, SUN_DIR.y * 220, car.pos.y + SUN_DIR.z * 220);
  sun.target.position.set(car.pos.x, 0, car.pos.y);
  sun.target.updateMatrixWorld();
  ground.position.x = Math.round(car.pos.x / 500) * 500;
  ground.position.z = Math.round(car.pos.y / 500) * 500;
  if (window.__sky) window.__sky.position.set(camera.position.x, 0, camera.position.z);
}

// ---------------------------------------------------------------- hud
const speedEl = $('#speed b'), stName = $('#stname'), lmEl = $('#lm');
const turnEl = $('#turn'), turnTxt = $('#turnTxt'), turnArrow = $('#turnArrow');
const mm = $('#mm').getContext('2d');

function nearestRoadName() {
  let best = 1e9, name = '';
  const x = car.pos.x, z = car.pos.y;
  for (const t of tiles.values()) {
    for (const r of t.named) {
      for (let i = 0; i < r.p.length - 1; i++) {
        const ax = r.p[i][0], az = r.p[i][1], bx = r.p[i + 1][0], bz = r.p[i + 1][1];
        const dx = bx - ax, dz = bz - az;
        const L = dx * dx + dz * dz;
        let tt = L ? ((x - ax) * dx + (z - az) * dz) / L : 0;
        tt = Math.max(0, Math.min(1, tt));
        const d = Math.hypot(x - (ax + tt * dx), z - (az + tt * dz));
        if (d < best) { best = d; name = r.n; }
      }
    }
  }
  return best < 40 ? name : '';
}

function nearestPoi() {
  let best = 1e9, name = '';
  for (const p of POIS) {
    const px = (p[2] - LON0) * MX, pz = -(p[1] - LAT0) * MZ;
    const d = Math.hypot(px - car.pos.x, pz - car.pos.y);
    if (d < best) { best = d; name = p[0]; }
  }
  return best < 110 ? name : '';
}

// what the road does next, so the player reads the turn before the screen shows it
function roadAheadHint() {
  const x = car.pos.x, z = car.pos.y;
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  let best = 1e9, bestE = null, bestI = 0, bestT = 0;
  for (const t of tiles.values()) {
    for (const e of t.all) {
      if (!DRIVABLE.has(e.c)) continue;
      const p = e.p;
      for (let i = 0; i < p.length - 1; i++) {
        const ax = p[i][0], az = p[i][1], bx = p[i + 1][0], bz = p[i + 1][1];
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
        let tt = L2 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0;
        tt = Math.max(0, Math.min(1, tt));
        const d = Math.hypot(x - (ax + tt * dx), z - (az + tt * dz));
        if (d < best) { best = d; bestE = e; bestI = i; bestT = tt; }
      }
    }
  }
  if (!bestE || best > 30) return null;
  const p = bestE.p;
  let i = bestI;
  let dx = p[i + 1][0] - p[i][0], dz = p[i + 1][1] - p[i][1];
  let L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
  let s = 1;
  if (dx * fx + dz * fz < 0) { s = -1; dx = -dx; dz = -dz; }
  let dist = s > 0 ? (1 - bestT) * L : bestT * L;
  let cum = 0, ldx = dx, ldz = dz;
  for (let guard = 0; guard < 60; guard++) {
    const ni = i + s;
    if (ni < 0 || ni >= p.length - 1) break;
    let ndx = p[ni + 1][0] - p[ni][0], ndz = p[ni + 1][1] - p[ni][1];
    const nL = Math.hypot(ndx, ndz) || 1; ndx /= nL; ndz /= nL;
    if (s < 0) { ndx = -ndx; ndz = -ndz; }
    const cross = ldz * ndx - ldx * ndz;
    cum += Math.atan2(cross, ldx * ndx + ldz * ndz);
    if (Math.abs(cum) > 0.42) return { d: Math.round(dist), side: cum < 0 ? 'right' : 'left' };
    ldx = ndx; ldz = ndz; i = ni; dist += nL;
    if (dist > 170) break;
  }
  return { d: 170, side: 'straight' };
}


// ---------------------------------------------------------------- street life
// Traffic: one InstancedMesh for the whole street, so the moving cars cost one
// draw call no matter how many of them are on screen.
const TRAFFIC_N = 20;
const trafficCars = [];
let trafficMesh = null;
const _tm = new THREE.Matrix4(), _tq = new THREE.Quaternion(), _te = new THREE.Euler();
const _tp = new THREE.Vector3(), _tsc = new THREE.Vector3(1, 1, 1);

function initTraffic() {
  const geo = partsGeo(sedanParts(0xd8d2c6, false));
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const m = new THREE.InstancedMesh(geo, mat, TRAFFIC_N);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  m.castShadow = true;
  const cols = [0xe8e2d4, 0x9a3b32, 0x2f4c6a, 0xd8c9a0, 0x3f4a3f, 0x8c8f92, 0xb0762f];
  for (let i = 0; i < TRAFFIC_N; i++) {
    m.setColorAt(i, new THREE.Color(cols[i % cols.length]));
    trafficCars.push({ lane: null, s: 0, total: 0, dir: 1, speed: 7 + (i % 6), off: 2.3 + (i % 3) * 0.5 });
  }
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  trafficMesh = m;
  scene.add(m);
}

function laneTotal(p) {
  let t = 0;
  for (let i = 0; i < p.length - 1; i++) t += Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
  return t;
}

function pickLane(cx, cz) {
  // prefer the street the player is actually on: near, and pointing the same way
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  let best = null, bestScore = -1e9;
  for (const t of tiles.values()) {
    for (const e of t.all) {
      if (!DRIVABLE.has(e.c) || e.p.length < 3) continue;
      let bd = 1e9, bdx = 0, bdz = 0;
      for (let i = 0; i < e.p.length - 1; i++) {
        const ax = e.p[i][0], az = e.p[i][1], bx = e.p[i + 1][0], bz = e.p[i + 1][1];
        const d = Math.hypot((ax + bx) / 2 - cx, (az + bz) / 2 - cz);
        if (d < bd) { bd = d; const L = Math.hypot(bx - ax, bz - az) || 1; bdx = (bx - ax) / L; bdz = (bz - az) / L; }
      }
      if (bd > 150) continue;
      const score = Math.abs(bdx * fx + bdz * fz) * 2 - bd / 120;
      if (score > bestScore) { bestScore = score; best = e; }
    }
  }
  return best;
}

function lanePoint(p, s) {
  let acc = 0;
  for (let i = 0; i < p.length - 1; i++) {
    const ax = p[i][0], az = p[i][1], bx = p[i + 1][0], bz = p[i + 1][1];
    const L = Math.hypot(bx - ax, bz - az) || 1;
    if (s <= acc + L) {
      const f = (s - acc) / L;
      return { x: ax + (bx - ax) * f, z: az + (bz - az) * f, dx: (bx - ax) / L, dz: (bz - az) / L };
    }
    acc += L;
  }
  const n = p.length - 1;
  const ax = p[n - 1][0], az = p[n - 1][1], bx = p[n][0], bz = p[n][1];
  const L = Math.hypot(bx - ax, bz - az) || 1;
  return { x: bx, z: bz, dx: (bx - ax) / L, dz: (bz - az) / L };
}

function stepTraffic(dt) {
  if (!trafficMesh) return;
  const cx = car.pos.x, cz = car.pos.y;
  for (let i = 0; i < trafficCars.length; i++) {
    const tc = trafficCars[i];
    if (!tc.lane) {
      tc.lane = pickLane(cx, cz);
      if (!tc.lane) { _tm.makeScale(0, 0, 0); trafficMesh.setMatrixAt(i, _tm); continue; }
      tc.total = laneTotal(tc.lane.p);
      tc.s = Math.random() * tc.total;
      tc.dir = Math.random() < 0.5 ? 1 : -1;
    }
    tc.s += tc.speed * tc.dir * dt;
    if (tc.s > tc.total) tc.s = 0;
    else if (tc.s < 0) tc.s = tc.total;
    const pt = lanePoint(tc.lane.p, tc.s);
    const dx = pt.dx * tc.dir, dz = pt.dz * tc.dir;
    const px = pt.x - dz * tc.off, pz = pt.z + dx * tc.off;   // keep right
    if (Math.hypot(px - cx, pz - cz) < 9) { _tm.makeScale(0, 0, 0); trafficMesh.setMatrixAt(i, _tm); continue; }
    _te.set(0, Math.atan2(dx, dz), 0);
    _tq.setFromEuler(_te);
    _tp.set(px, 0, pz);
    _tm.compose(_tp, _tq, _tsc);
    trafficMesh.setMatrixAt(i, _tm);
  }
  trafficMesh.instanceMatrix.needsUpdate = true;
}


// People on the pavements: same trick as the traffic, one InstancedMesh for all of them.
const PED_N = 26;
const peds = [];
let pedMesh = null;

function pedParts() {
  const shirt = 0xffffff;
  return [
    P_BOX(0.40, 0.62, 0.24, shirt, 0, 1.16, 0),          // torso (tinted per instance)
    P_BOX(0.30, 0.46, 0.22, 0x4a5568, 0, 0.62, 0),        // lower body
    P_BOX(0.13, 0.50, 0.15, 0x3a3f47, -0.11, 0.26, 0),    // legs
    P_BOX(0.13, 0.50, 0.15, 0x3a3f47, 0.11, 0.26, 0),
    P_CYL(0.11, 0.11, 0.11, 6, 0x8a6a4e, 0, 1.56, 0),     // head
    P_BOX(0.08, 0.44, 0.10, shirt, -0.24, 1.16, 0),       // arms
    P_BOX(0.08, 0.44, 0.10, shirt, 0.24, 1.16, 0),
  ];
}

function initPeds() {
  const geo = partsGeo(pedParts());
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const m = new THREE.InstancedMesh(geo, mat, PED_N);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  const cols = [0xe6e0d4, 0x9fb6c8, 0xb5524a, 0x5f7a63, 0xd9c27a, 0x8a6fa0, 0x4a6a8a];
  for (let i = 0; i < PED_N; i++) {
    m.setColorAt(i, new THREE.Color(cols[i % cols.length]));
    peds.push({ lane: null, s: 0, total: 0, dir: 1, speed: 0.9 + (i % 4) * 0.22, off: 0, side: i % 2 ? 1 : -1, ph: i * 1.7 });
  }
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  pedMesh = m;
  scene.add(m);
}

function stepPeds(dt, tNow) {
  if (!pedMesh) return;
  const cx = car.pos.x, cz = car.pos.y;
  for (let i = 0; i < peds.length; i++) {
    const pd = peds[i];
    if (!pd.lane) {
      const lane = pickLane(cx, cz);
      if (!lane) { _tm.makeScale(0, 0, 0); pedMesh.setMatrixAt(i, _tm); continue; }
      pd.lane = lane;
      pd.total = laneTotal(lane.p);
      pd.s = Math.random() * pd.total;
      pd.dir = Math.random() < 0.5 ? 1 : -1;
      pd.off = (WIDTHS[lane.c] || 7) / 2 + 1.6;
    }
    pd.s += pd.speed * pd.dir * dt;
    if (pd.s > pd.total) pd.s = 0;
    else if (pd.s < 0) pd.s = pd.total;
    const pt = lanePoint(pd.lane.p, pd.s);
    const dx = pt.dx * pd.dir, dz = pt.dz * pd.dir;
    const px = pt.x - dz * pd.off * pd.side, pz = pt.z + dx * pd.off * pd.side;
    if (Math.hypot(px - cx, pz - cz) < 6) { _tm.makeScale(0, 0, 0); pedMesh.setMatrixAt(i, _tm); continue; }
    const bob = Math.abs(Math.sin(tNow * 3.1 + pd.ph)) * 0.06;
    _te.set(0, Math.atan2(dx, dz), 0);
    _tq.setFromEuler(_te);
    _tp.set(px, bob, pz);
    _tm.compose(_tp, _tq, _tsc);
    pedMesh.setMatrixAt(i, _tm);
  }
  pedMesh.instanceMatrix.needsUpdate = true;
}


// ---------------------------------------------------------------- dust
// Two instanced billboard pools: grit off the rear wheels, and a few motes in the
// air. Two draw calls for the whole street.
const PUFF_N = 18, MOTE_N = 22;
const puffs = [], motes = [];
let puffMesh = null, moteMesh = null, dustReady = false;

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

function initDust() {
  const tex = softDot();
  const mk = (n, opacity, colour) => {
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity, color: colour, fog: true }), n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    scene.add(m);
    return m;
  };
  puffMesh = mk(PUFF_N, 0.27, 0xd9c9ac);
  moteMesh = mk(MOTE_N, 0.13, 0xe6d6b8);
  for (let i = 0; i < PUFF_N; i++) { puffs.push({ life: 0 }); _tm.makeScale(0, 0, 0); puffMesh.setMatrixAt(i, _tm); }
  for (let i = 0; i < MOTE_N; i++) {
    motes.push({ x: 0, y: 0, z: 0, s: 0, ph: Math.random() * 6.28 });
  }
  dustReady = true;
}

function stepDust(dt, tNow) {
  if (!dustReady) return;
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  const sp = Math.abs(car.v);
  const q = camera.quaternion;
  // spawn off the rear wheels when the car is actually moving
  for (let i = 0; i < PUFF_N; i++) {
    const pf = puffs[i];
    if (pf.life <= 0) {
      if (sp > 4.5 && Math.random() < Math.min(0.5, sp / 40)) {
        const side = Math.random() < 0.5 ? -0.62 : 0.62;
        pf.x = car.pos.x - fx * 0.7 - fz * side;
        pf.z = car.pos.y - fz * 0.7 + fx * side;
        pf.y = 0.12;
        pf.vx = -fx * sp * 0.25 + (Math.random() - 0.5) * 0.6;
        pf.vz = -fz * sp * 0.25 + (Math.random() - 0.5) * 0.6;
        pf.vy = 0.35 + Math.random() * 0.4;
        pf.life = 0.9 + Math.random() * 0.5;
        pf.age = 0;
      }
    }
    if (pf.life > 0) {
      pf.age += dt; pf.life -= dt;
      pf.x += pf.vx * dt; pf.y += pf.vy * dt; pf.z += pf.vz * dt;
      const k = Math.max(0, pf.life / 1.2);
      const sc = (0.7 + pf.age * 2.4) * (0.35 + k * 0.65);
      _tp.set(pf.x, pf.y, pf.z); _tsc.set(sc, sc, sc);
      _tm.compose(_tp, q, _tsc); puffMesh.setMatrixAt(i, _tm);
    } else {
      _tm.makeScale(0, 0, 0); puffMesh.setMatrixAt(i, _tm);
    }
  }
  puffMesh.instanceMatrix.needsUpdate = true;

  // motes: slow drift, kept in a box around the car
  for (let i = 0; i < MOTE_N; i++) {
    const mo = motes[i];
    if (mo.s === 0) {
      mo.x = car.pos.x + (Math.random() - 0.5) * 70;
      mo.z = car.pos.y + (Math.random() - 0.5) * 70;
      mo.y = 0.6 + Math.random() * 3.4;
      mo.s = 0.06 + Math.random() * 0.10;
    }
    mo.y += Math.sin(tNow * 0.6 + mo.ph) * 0.05 * dt * 6;
    mo.x += 0.25 * dt; mo.z += 0.12 * dt;
    if (Math.hypot(mo.x - car.pos.x, mo.z - car.pos.y) > 45) {
      mo.x = car.pos.x + (Math.random() - 0.5) * 70;
      mo.z = car.pos.y + (Math.random() - 0.5) * 70;
      mo.y = 0.6 + Math.random() * 3.4;
    }
    _tp.set(mo.x, mo.y, mo.z); _tsc.set(mo.s, mo.s, mo.s);
    _tm.compose(_tp, q, _tsc); moteMesh.setMatrixAt(i, _tm);
  }
  moteMesh.instanceMatrix.needsUpdate = true;
}

function drawMinimap() {
  const S = 184, R = 340;
  mm.clearRect(0, 0, S, S);
  mm.fillStyle = '#171410';
  mm.beginPath(); mm.arc(S / 2, S / 2, S / 2, 0, 7); mm.fill();
  const sc = (S / 2) / R, cx = car.pos.x, cz = car.pos.y;
  mm.strokeStyle = 'rgba(228,212,176,.45)';
  mm.lineWidth = 1.3;
  mm.lineCap = 'round';
  for (const t of tiles.values()) {
    for (const entry of t.all) {
      const p = entry.p;
      mm.beginPath();
      for (let i = 0; i < p.length; i++) {
        const x = (p[i][0] - cx) * sc + S / 2, z = (p[i][1] - cz) * sc + S / 2;
        if (i === 0) mm.moveTo(x, z); else mm.lineTo(x, z);
      }
      mm.stroke();
    }
  }
  mm.fillStyle = 'rgba(224,176,79,.95)';
  for (const l of LANDMARKS) {
    const x = ((l.lon - LON0) * MX - cx) * sc + S / 2, z = (-(l.lat - LAT0) * MZ - cz) * sc + S / 2;
    if (x < 3 || z < 3 || x > S - 3 || z > S - 3) continue;
    mm.beginPath(); mm.arc(x, z, 2.6, 0, 7); mm.fill();
  }
  const hx = Math.sin(car.heading), hz = Math.cos(car.heading);
  mm.fillStyle = '#f0c464';
  mm.beginPath();
  mm.moveTo(S / 2 + hx * 12, S / 2 + hz * 12);
  mm.lineTo(S / 2 - hz * 8 - hx * 8, S / 2 + hx * 8 - hz * 8);
  mm.lineTo(S / 2 + hz * 8 - hx * 8, S / 2 - hx * 8 - hz * 8);
  mm.closePath(); mm.fill();
}

let hudT = 0, mapT = 0, lmT = 0, propT = 0;
function stepHud(dt) {
  hudT += dt; mapT += dt; lmT += dt;
  if (hudT > 0.12) {
    hudT = 0;
    speedEl.textContent = Math.round(car.speedKmh);
    stName.textContent = nearestRoadName() || 'شارع بدون اسم';
    const h = roadAheadHint();
    if (h) {
      const far = h.d >= 170;
      turnTxt.textContent = h.side === 'straight'
        ? (far ? 'على طول' : 'على طول ' + h.d + ' م')
        : (h.side === 'right' ? 'يمين ' : 'شمال ') + h.d + ' م';
      turnEl.classList.toggle('straight', h.side === 'straight');
      turnArrow.style.transform = h.side === 'right' ? 'rotate(-42deg)'
        : h.side === 'left' ? 'rotate(42deg)' : 'rotate(0deg)';
    } else { turnTxt.textContent = '—'; turnEl.classList.add('straight'); turnArrow.style.transform = 'rotate(0deg)'; }
  }
  if (mapT > 0.25) { mapT = 0; drawMinimap(); }
  if (lmT > 0.4) {
    lmT = 0;
    const n = nearestLandmark() || nearestPoi();
    if (n) { lmEl.textContent = n; lmEl.classList.add('on'); } else lmEl.classList.remove('on');
  }
}

// ---------------------------------------------------------------- boot
function showErr(msg) {
  if (window.__bootFail) { window.__bootFail(msg); return; }
  const e = $('#err'); e.style.display = 'block'; e.textContent = msg;
}

const REQUIRED_DOM = ['#c', '#speed', '#stname', '#street', '#tod', '#map', '#mm', '#wheelZone',
  '#wheel', '#pedals', '#gas', '#brake', '#hand', '#go', '#start', '#bar', '#err', '#vehRow',
  '#todRow', '#credit', '#lm', '#turn', '#turnTxt', '#turnArrow'];

async function boot() {
  const absent = REQUIRED_DOM.filter((sel) => !document.querySelector(sel));
  if (absent.length || MISSING_DOM.length) {
    const all = [...new Set([...absent, ...MISSING_DOM])];
    throw new Error('الصفحة ناقصة عناصر: ' + all.join('، '));
  }
  bootSet(66, 'بنجهّز الشوارع… 66%');
  const meta = await getJSON(CITY === 'khartoum' ? './data/index.json.gz' : `./data/${CITY}/index.json.gz`);
  LAT0 = meta.lat0; LON0 = meta.lon0; MX = meta.mx; MZ = meta.mz;
  CLASSES = meta.classes; WIDTHS = meta.widths;
  for (const t of meta.tiles) EXIST.add(t[0] + '_' + t[1]);
  bootSet(72, 'بنجهّز الشوارع… 72%');
  try { POIS = await getJSON('./data/poi.json.gz'); } catch (e) { POIS = []; }
  bootSet(76, 'بنجهّز الشوارع… 76%');
  try { LANDMARKS = CITY === 'khartoum' ? await getJSON('./data/landmarks.json.gz') : []; } catch (e) { LANDMARKS = []; }
  // reference-pack shop data: optional, never fatal
  bootSet(80, 'بنبني الدكاكين… 80%');
  try { SHOP_DATA = meta.shops ? normShops(await getJSON('./data/shops.json')) : null; } catch (e) { SHOP_DATA = null; }
  try { AWN_DATA = meta.awnings ? normAwnings(await getJSON('./data/awnings.json')) : null; } catch (e) { AWN_DATA = null; }
  SHOPS = SHOP_DATA || [];
  signAtlas = makeSignAtlas(SHOPS);
  signMat.map = signAtlas;
  signMat.emissiveMap = signAtlas;
  signMat.emissive = new THREE.Color(0xffffff);
  signMat.emissiveIntensity = 0;
  signMat.needsUpdate = true;
  bldMat.emissiveMap = bldMat.map;
  bldMat.emissive = new THREE.Color(0xffd9a0);
  bldMat.emissiveIntensity = 0;
  bldMat.needsUpdate = true;
  // the face arrives after the game is playable; when it lands, redraw the signs once
  if (document.fonts && document.fonts.load) {
    document.fonts.load('700 40px Khat').then(() => {
      if (!document.fonts.check('700 40px Khat')) return;
      signAtlas = makeSignAtlas(SHOPS);
      signMat.map = signAtlas;
      signMat.emissiveMap = signAtlas;
      signMat.needsUpdate = true;
    }).catch(() => {});
  }
  landmarkClearZones();
  buildLandmarks();

  const st0 = CITIES[CITY].start;
  const sx = (st0[1] - LON0) * MX, sz = -(st0[0] - LAT0) * MZ;
  car.pos.set(sx, sz);

  const ptx = Math.floor(sx / TILE), ptz = Math.floor(sz / TILE);
  const first = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const k = (ptx + dx) + '_' + (ptz + dz);
    if (EXIST.has(k)) first.push(loadTile(ptx + dx, ptz + dz));
  }
  bootSet(88, 'بنبني الشوارع… 88%');
  await Promise.all(first);
  bootSet(100, 'خلصنا');

  // put the rickshaw on a busy street, not in a courtyard: score every road segment
  // near the requested start by how many buildings line it, and take the busiest
  let best = -1, bx = sx, bz = sz, bh = 0;
  for (const t of tiles.values()) {
    const ab = t.aabb;
    for (const entry of t.all) {
      if (!DRIVABLE.has(entry.c)) continue;
      if ((WIDTHS[entry.c] || 7) < 11) continue;   // two cars, parking, and a camera boom
      const p = entry.p;
      for (let i = 0; i < p.length - 1; i++) {
        const ax = p[i][0], az = p[i][1], cx2 = p[i + 1][0], cz2 = p[i + 1][1];
        const len = Math.hypot(cx2 - ax, cz2 - az);
        if (len < 14) continue;
        const mx = (ax + cx2) / 2, mz = (az + cz2) / 2;
        const far = Math.hypot(mx - sx, mz - sz);
        if (far > 1600) continue;
        let n = 0;
        for (let k = 0; k + 3 < ab.length; k += 4) {
          const ccx = (ab[k] + ab[k + 2]) / 2, ccz = (ab[k + 1] + ab[k + 3]) / 2;
          if (Math.abs(ccx - mx) < 34 && Math.abs(ccz - mz) < 34) n++;
        }
        const score = n * 3 - far / 400;
        if (score > best && !collide(mx, mz)) { best = score; bx = mx; bz = mz; bh = Math.atan2(cx2 - ax, cz2 - az); }
      }
    }
  }
  if (best > -1) { car.pos.set(bx, bz); car.heading = bh; }
  camHeading = car.heading;
  camPos.set(car.pos.x - Math.sin(car.heading) * 12, 7, car.pos.y - Math.cos(car.heading) * 12);

  $('#tod').onclick = () => {
    const order = ['day', 'sunset', 'night'];
    applyTod(order[(order.indexOf(tod) + 1) % order.length]);
  };
  applyTod('day');
  const row = $('#vehRow');
  for (const [k, v] of Object.entries(VEHICLES)) {
    const el = document.createElement('div');
    el.className = 'veh' + (k === vehicle ? ' on' : '');
    el.dataset.k = k;
    el.innerHTML = VEH_SVG[k] + '<span>' + v.name + '</span>';
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-pressed', k === vehicle ? 'true' : 'false');
    el.setAttribute('aria-label', 'اختيار ' + v.name);
    el.onclick = () => {
      setVehicle(k);
      document.querySelectorAll('.veh').forEach((c) => c.setAttribute('aria-pressed', c.dataset.k === k ? 'true' : 'false'));
      if (navigator.vibrate) navigator.vibrate(12);
    };
    row.appendChild(el);
  }
  document.querySelectorAll('.todBtn').forEach((btn) => {
    btn.innerHTML = ICONS[btn.dataset.t] + '<span>' + TOD_LABEL[btn.dataset.t] + '</span>';
    btn.onclick = () => {
      applyTod(btn.dataset.t);
      document.querySelectorAll('.todBtn').forEach((b) => b.classList.toggle('on', b === btn));
    };
  });
  const go = $('#go');
  go.disabled = false;
  go.innerHTML = ICONS.play + '<span>يلا نمشي</span>';
  go.setAttribute('aria-label', 'ابدأ السواقة');
  go.onclick = () => { $('#start').style.display = 'none'; running = true; initTraffic(); initPeds(); initDust(); };

  updateStreaming(car.pos.x, car.pos.y);
  window.__g = {
    car, carGroup, tiles, input, scene, renderer, camera, THREE, META: meta, ready: true, fps: 0,
    drive: (g, b, s) => { input.gas = !!g; input.brake = !!b; input.steer = s || 0; },
    audio: () => ({
      state: actx ? actx.state : 'none',
      freq: audio ? +audio.osc1.frequency.value.toFixed(1) : 0,
      filter: audio ? Math.round(audio.engFilter.frequency.value) : 0,
      engine: audio ? +audio.engGain.gain.value.toFixed(4) : 0,
      tyre: audio ? +audio.tyreGain.gain.value.toFixed(4) : 0,
      wind: audio ? +audio.windGain.gain.value.toFixed(4) : 0,
      nodes: audio ? 1 : 0,
    }),
    initAudio: () => { initAudio(); return actx ? actx.state : 'none'; },
    collide: (x, z, r) => collide(x, z, r || 1.45),
    hitState: () => ({
      trauma: +(car.trauma || 0).toFixed(3),
      hitStopMs: Math.max(0, Math.round(hitStopUntil - performance.now())),
      frozen: performance.now() < hitStopUntil,
      hitStops, lastHitStopMs, flashes, sounds,
      debris: deb.active,
      flash: +(flashEl ? flashEl.style.opacity : 0),
      slipDeg: +(Math.atan2(Math.abs(car.lat), Math.max(1, Math.abs(car.v))) * 180 / Math.PI).toFixed(1),
    }),
    // physics-only run at a fixed step, for the driving acceptance tests
    physSim: (n, dt, inp) => {
      const st = { v: car.v, heading: car.heading, lat: car.lat, steer: car.steer || 0 };
      const spec = VEHICLES[vehicle];
      const out = { slipMaxDeg: 0, slipEndDeg: 0, yawRate: 0, v: 0, headingDeg: 0, gripOver: 0 };
      for (let i = 0; i < n; i++) {
        physicsStep(st, inp, spec, dt);
        const sd = Math.atan2(Math.abs(st.lat), Math.max(1, Math.abs(st.v))) * 180 / Math.PI;
        out.slipMaxDeg = Math.max(out.slipMaxDeg, sd);
        out.gripOver = Math.max(out.gripOver, st.gripOver || 0);
      }
      out.slipEndDeg = +(Math.atan2(Math.abs(st.lat), Math.max(1, Math.abs(st.v))) * 180 / Math.PI).toFixed(1);
      out.slipMaxDeg = +out.slipMaxDeg.toFixed(1);
      out.v = +st.v.toFixed(2);
      out.yawRate = +(st.yawRate || 0).toFixed(3);
      out.headingDeg = +(st.heading * 180 / Math.PI).toFixed(1);
      out.gripOver = +out.gripOver.toFixed(3);
      car.steer = st.steer;
      return out;
    },
    // headless camera measurement at a fixed step, so the numbers do not depend on the
    // software renderer's frame rate
    camSim: (n, dt, steer) => {
      const out = { dist: [], fov: [], inside: 0, maxStep: 0 };
      let prev = null;
      for (let i = 0; i < n; i++) {
        car.v = 33;
        car.heading += (steer || 0) * 0.9 * dt;
        car.pos.x += Math.sin(car.heading) * car.v * dt;
        car.pos.y += Math.cos(car.heading) * car.v * dt;
        stepCamera(dt);
        const d = Math.hypot(camera.position.x - car.pos.x, camera.position.z - car.pos.y);
        if (prev !== null) out.maxStep = Math.max(out.maxStep, Math.abs(d - prev));
        prev = d;
        out.dist.push(+d.toFixed(2));
        out.fov.push(+camera.fov.toFixed(1));
        if (!collide(car.pos.x, car.pos.y, 0.6) && collide(camera.position.x, camera.position.z, 0.2)) out.inside++;
      }
      const num = out.dist.slice(10);
      const mean = num.reduce((a, b) => a + b, 0) / num.length;
      const sd = Math.sqrt(num.reduce((a, b) => a + (b - mean) ** 2, 0) / num.length);
      return { n, mean: +mean.toFixed(2), sd: +sd.toFixed(3), min: Math.min(...num), max: Math.max(...num), maxStep: +out.maxStep.toFixed(3), fov: [Math.min(...out.fov), Math.max(...out.fov)], inside: out.inside };
    },
    camState: () => ({ pos: [camera.position.x, camera.position.y, camera.position.z], fov: camera.fov, trauma: car.trauma || 0 }),
    setVehicle, measure: (k) => measureVehicle(k),
    setTime: (h) => applyTime(h),
    todHours: () => todHours,
    measureAll: () => Object.fromEntries(Object.keys(VEHICLES).map((k) => [k, measureVehicle(k)])),
    jump: (lat, lon, h) => { car.pos.set((lon - LON0) * MX, -(lat - LAT0) * MZ); car.heading = h || 0; car.v = 0; },
  };
}

let running = false;
let last = performance.now();
let fpsAcc = 0, fpsN = 0;
let quality = 0, lowFpsRuns = 0;

function degradeQuality() {
  quality++;
  if (quality === 1) {
    pixelRatio = 1.0;
    renderer.setPixelRatio(pixelRatio);
  } else if (quality === 2) {
    scene.traverse((o) => { if (o.userData && o.userData.foliage) o.visible = false; });
  }
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) {
    const f = fpsN / fpsAcc;
    if (window.__g) window.__g.fps = Math.round(f);
    fpsAcc = 0; fpsN = 0;
    if (f < 28) { lowFpsRuns++; if (lowFpsRuns >= 3 && quality < 2) { degradeQuality(); lowFpsRuns = 0; } }
    else lowFpsRuns = 0;
  }
  sun.target.position.set(car.pos.x, 0, car.pos.y);
  sun.position.copy(SUN_DIR).multiplyScalar(260).add(sun.target.position);
  sun.target.updateMatrixWorld();
  const frozen = performance.now() < hitStopUntil;
  if (running && !frozen) { stepCar(dt); updateStreaming(car.pos.x, car.pos.y); }
  stepTraffic(dt);
  stepPeds(dt, now / 1000);
  stepDust(dt, now / 1000);
  propT += dt; if (propT > 0.4) { propT = 0; updatePropLod(car.pos.x, car.pos.y); }
  stepDebris(dt);
  stepFlash();
  updateAudio(dt);
  stepCamera(dt);
  stepHud(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = isPortrait() ? 76 : 64;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
});

boot().then(() => requestAnimationFrame(frame)).catch((e) => {
  showErr('خطأ في التحميل: ' + e.message);
  console.error(e);
});
