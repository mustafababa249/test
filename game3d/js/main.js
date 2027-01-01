import * as THREE from '../vendor/three.module.js';

const $ = (s) => document.querySelector(s);
const TILE = 1024;
const VIEW_R = 1;
const MAX_TILES = 26;
let LAT0 = 0, LON0 = 0, MX = 1, MZ = 1;
let CLASSES = [], WIDTHS = {};
const EXIST = new Set();
let POIS = [];
let CITY = 'khartoum';
const CITIES = {
  khartoum:   { name: 'الخرطوم', start: [15.6060, 32.5295] },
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
  day:    { name: 'نهار', key: 0xfff3e2, keyI: 1.7, fill: 0xd8d4c8, ratio: 0.50, zenith: 0x3d6ea8, horizon: 0xcbd3d4, fog: 0xe3d6c0, fogNear: 250, fogFar: 1400, elev: 58, az: 235, ortho: 110, orthoY: 110, ground: 0xc9b394, lamp: false },
  sunset: { name: 'غروب', key: 0xff9a3c, keyI: 1.3, fill: 0xd0a184, ratio: 1.0, zenith: 0x2f4c7a, horizon: 0xe8b98a, fog: 0xe8b98a, fogNear: 220, fogFar: 1100, elev: 24, az: 268, ortho: 160, orthoY: 80, ground: 0xc9b394, lamp: false },
  night:  { name: 'ليل', key: 0x9fb4d6, keyI: 0.75, fill: 0x4a5f88, ratio: 1.3, zenith: 0x0b1220, horizon: 0x1b2637, fog: 0x1a2434, fogNear: 120, fogFar: 600, elev: 50, az: 140, ortho: 110, orthoY: 110, ground: 0x8a8070, lamp: true },
};
let tod = 'day';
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
sun.shadow.camera.left = -110;
sun.shadow.camera.right = 110;
sun.shadow.camera.top = 110;
sun.shadow.camera.bottom = -110;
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
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  // plaster grain
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    g.fillStyle = 'rgba(140,120,90,' + (0.03 + Math.random() * 0.05) + ')';
    g.fillRect(x, y, 2, 2);
  }
  // darker base course
  g.fillStyle = 'rgba(150,92,32,0.55)';
  g.fillRect(0, S - 14, S, 14);
  g.fillStyle = 'rgba(255,255,255,0.20)';
  g.fillRect(0, S - 13, S, 2);
  // cornice at the top
  g.fillStyle = 'rgba(255,255,255,0.45)';
  g.fillRect(0, 0, S, 7);
  g.fillStyle = 'rgba(80,64,44,0.22)';
  g.fillRect(0, 7, S, 3);
  // windows, one row: recess shadow + dark glass + lit sill
  const winY = 34, winH = 42;
  for (const wx of [16, 76]) {
    g.fillStyle = 'rgba(60,48,32,0.35)';
    g.fillRect(wx - 3, winY - 3, 40, winH + 6);
    g.fillStyle = '#4c5560';
    g.fillRect(wx, winY, 34, winH);
    g.fillStyle = 'rgba(160,185,200,0.55)';
    g.fillRect(wx, winY, 34, 9);
    g.fillStyle = 'rgba(20,20,20,0.35)';
    g.fillRect(wx + 16, winY, 2, winH);
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(wx - 4, winY + winH + 1, 42, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 2;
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
  motorway: 0x807f83, trunk: 0x838286, primary: 0x878580, secondary: 0x8b8883,
  tertiary: 0x8f8a84, residential: 0x938d85, service: 0x9a9389, track: 0xbfae8b,
  footway: 0xc6b899, pedestrian: 0xa2998c, other: 0x918a80,
};
const PAVED = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service']);
const LINED = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const KERB = new THREE.Color(0xd6c7a8);
const LINE = new THREE.Color(0xe6d7a0);

// ---------------------------------------------------------------- tiles
const tiles = new Map();
const loading = new Set();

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

const PALETTE = [0xede4d3, 0xe4d8c2, 0xc9b394, 0xede4d3, 0xc08a45, 0xe0d3bd, 0xc9b394];

function prism(pos, col, uv, pts, h, base, seed) {
  const n = pts.length;
  const roof = new THREE.Color(base).multiplyScalar(1.16);
  for (let i = 0; i < n; i++) {
    const x1 = pts[i][0], z1 = pts[i][1];
    const x2 = pts[(i + 1) % n][0], z2 = pts[(i + 1) % n][1];
    const shade = 0.78 + 0.22 * Math.abs(Math.cos(i * 1.9 + seed));
    const c = new THREE.Color(base).multiplyScalar(shade);
    const segLen = Math.hypot(x2 - x1, z2 - z1);
    const u0 = 0, u1 = Math.max(0.6, segLen / 7);
    const v1 = Math.max(0.85, h / 9.5);
    pos.push(x1, 0, z1, x2, 0, z2, x2, h, z2);
    pos.push(x1, 0, z1, x2, h, z2, x1, h, z1);
    uv.push(u0, 1, u1, 1, u1, 1 - v1);
    uv.push(u0, 1, u1, 1 - v1, u0, 1 - v1);
    for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
  }
  // parapet (سور السطح): the pack's single biggest Khartoum cue, on low buildings only
  if (h < 14) {
    const ph = 0.75;
    const pc = new THREE.Color(base).multiplyScalar(1.3);
    for (let i = 0; i < n; i++) {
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
  h = (h ^ (h >> 13)) * 1274126177 | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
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
    if (PAVED.has(cls)) ribbon(rp, rc, pts, w + 4.2, KERB, 0.035);
    ribbon(rp, rc, pts, w, ASPHALT[cls] || ASPHALT.other, 0.06);
    if (LINED.has(cls)) ribbon(rp, rc, pts, 0.4, LINE, 0.075);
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
    if (LM_CLEAR.length && inLandmarkZone((minx + maxx) / 2, (minz + maxz) / 2)) continue;
    const r = hash2(Math.round(minx * 0.5), Math.round(minz * 0.5));
    const big = (maxx - minx) * (maxz - minz) > 450;
    let h = lv > 0 ? Math.min(lv * 3.1, 55) : 3.0 + r * 3.6;
    if (big && lv === 0) h *= 1.5;
    const base = PALETTE[Math.floor(r * PALETTE.length) % PALETTE.length];
    prism(bp, bc, bu, pts, h, base, r * 6.28);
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
  if (treePts.length) {
    const trunkI = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.3, 2.6, 5),
      new THREE.MeshLambertMaterial({ color: 0x6b5136 }), treePts.length);
    const crownI = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.7, 0),
      new THREE.MeshLambertMaterial({ color: 0x5c7a42 }), treePts.length);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < treePts.length; i++) {
      const x = treePts[i][0], z = treePts[i][1];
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
  tiles.set(tx + '_' + tz, { group: g, aabb, grid, water, named, all, tx, tz });
}

function dropTile(key) {
  const t = tiles.get(key);
  if (!t) return;
  scene.remove(t.group);
  t.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  tiles.delete(key);
}

async function getJSON(url) {
  const r = await fetch(url, { cache: 'force-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
  if (url.endsWith('.gz') && typeof DecompressionStream !== 'undefined') {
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
    if (!tiles.has(key)) buildTile(tx, tz, data);
  } catch (e) { /* tile missing: fine */ }
  loading.delete(key);
}

function updateStreaming(cx, cz) {
  const ptx = Math.floor(cx / TILE), ptz = Math.floor(cz / TILE);
  const want = new Set();
  for (let dz = -VIEW_R; dz <= VIEW_R; dz++)
    for (let dx = -VIEW_R; dx <= VIEW_R; dx++) want.add((ptx + dx) + '_' + (ptz + dz));
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  const ahead = Math.floor((cx + fx * 900) / TILE) + '_' + Math.floor((cz + fz * 900) / TILE);
  if (EXIST.has(ahead)) want.add(ahead);
  for (const k of want) {
    const p = k.split('_').map(Number);
    loadTile(p[0], p[1]);
  }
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
  rickshaw: { name: 'ركشة', accel: 3.0, max: 20, brakeDecel: 6.6, revAccel: 1.8, revMax: 5,
              wheelbase: 1.95, maxSteer: 0.62, latMax: 6.2, drag: 0.02, roll: 0.08, color: 0xd9a52b },
  amjad:    { name: 'أمجاد', accel: 2.6, max: 24, brakeDecel: 6.2, revAccel: 1.5, revMax: 4.5,
              wheelbase: 2.6, maxSteer: 0.55, latMax: 5.6, drag: 0.02, roll: 0.09, color: 0xdcd6c6 },
  taxi:     { name: 'تاكسي', accel: 4.0, max: 31, brakeDecel: 8.2, revAccel: 2.4, revMax: 6,
              wheelbase: 2.7, maxSteer: 0.52, latMax: 7.4, drag: 0.015, roll: 0.07, color: 0xe8d24a },
  karro:    { name: 'كارو',  accel: 1.1, max: 6.5, brakeDecel: 3.4, revAccel: 0.9, revMax: 2.5,
              wheelbase: 2.2, maxSteer: 0.75, latMax: 5.0, drag: 0.03, roll: 0.25, color: 0x8a6a45 },
  private:  { name: 'عربية خاصة', accel: 5.2, max: 38, brakeDecel: 9.4, revAccel: 2.8, revMax: 7,
              wheelbase: 2.85, maxSteer: 0.5, latMax: 8.4, drag: 0.012, roll: 0.06, color: 0x2f4a63 },
};
let vehicle = 'rickshaw';
const carGroup = new THREE.Group();
scene.add(carGroup);
{
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g2 = c.getContext('2d');
  const grd = g2.createRadialGradient(32, 32, 4, 32, 32, 31);
  grd.addColorStop(0, 'rgba(0,0,0,0.45)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g2.fillStyle = grd; g2.fillRect(0, 0, 64, 64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 5.6),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.09;
  carGroup.add(shadow);
}

function box(w, h, d, color, x, y, z, rot) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
  m.position.set(x, y, z);
  if (rot) m.rotation.z = rot;
  return m;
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

function shadowCar(group) {
  group.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.type !== 'PlaneGeometry') o.castShadow = true; });
}

function buildVehicle(kind) {
  while (carGroup.children.length) {
    const c = carGroup.children.pop();
    if (c.geometry) c.geometry.dispose();
  }
  const spec = VEHICLES[kind];
  const dark = 0x2b2b2e, glass = 0x9dc0c9;
  if (kind === 'rickshaw') {
    carGroup.add(box(1.55, 0.7, 2.5, spec.color, 0, 0.75, 0));
    carGroup.add(box(1.5, 1.05, 1.7, dark, 0, 1.6, -0.15));
    carGroup.add(box(1.62, 0.12, 1.9, spec.color, 0, 2.16, -0.15));
    carGroup.add(box(1.4, 0.55, 0.06, glass, 0, 1.7, 0.72));
    carGroup.add(box(0.3, 0.18, 0.08, 0xffe9b0, -0.45, 0.8, 1.27));
    carGroup.add(box(0.3, 0.18, 0.08, 0xffe9b0, 0.45, 0.8, 1.27));
    for (const [x, z] of [[-0.78, 0.95], [0.78, 0.95], [-0.78, -0.95], [0.78, -0.95]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.22, 10), new THREE.MeshLambertMaterial({ color: dark }));
      w.rotation.z = Math.PI / 2; w.position.set(x, 0.36, z); carGroup.add(w);
    }
  } else if (kind === 'amjad') {
    carGroup.add(box(1.9, 1.5, 3.9, spec.color, 0, 1.05, -0.2));
    carGroup.add(box(1.86, 0.9, 1.3, dark, 0, 1.75, 1.35));
    carGroup.add(box(1.8, 0.5, 0.08, glass, 0, 1.85, 1.95));
    carGroup.add(box(1.9, 0.3, 3.9, 0x3d6b8a, 0, 0.45, -0.2));
    for (const [x, z] of [[-0.9, 1.3], [0.9, 1.3], [-0.9, -1.3], [0.9, -1.3]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.26, 10), new THREE.MeshLambertMaterial({ color: dark }));
      w.rotation.z = Math.PI / 2; w.position.set(x, 0.42, z); carGroup.add(w);
    }
  } else if (kind === 'taxi' || kind === 'private') {
    const body = kind === 'taxi' ? spec.color : spec.color;
    carGroup.add(box(1.8, 0.62, 4.2, body, 0, 0.72, 0));
    carGroup.add(box(1.66, 0.62, 2.0, body, 0, 1.3, -0.25));
    carGroup.add(box(1.5, 0.44, 0.1, glass, 0, 1.32, 0.78));
    carGroup.add(box(1.5, 0.44, 0.1, glass, 0, 1.32, -1.26));
    if (kind === 'taxi') carGroup.add(box(0.7, 0.22, 0.3, 0x2b2b2e, 0, 1.68, -0.2));
    for (const [x, z] of [[-0.86, 1.35], [0.86, 1.35], [-0.86, -1.35], [0.86, -1.35]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 10), new THREE.MeshLambertMaterial({ color: dark }));
      w.rotation.z = Math.PI / 2; w.position.set(x, 0.36, z); carGroup.add(w);
    }
  } else if (kind === 'karro') {
    carGroup.add(box(1.5, 0.16, 2.4, spec.color, 0, 0.85, 0));
    carGroup.add(box(1.5, 0.5, 0.12, spec.color, 0, 1.15, -1.1));
    carGroup.add(box(0.12, 0.9, 1.6, 0x6b5236, -0.55, 1.1, 1.5));
    carGroup.add(box(0.12, 0.9, 1.6, 0x6b5236, 0.55, 1.1, 1.5));
    carGroup.add(box(0.55, 0.75, 1.5, 0x6b4b32, 0, 1.15, 2.2));
    carGroup.add(box(0.35, 0.35, 0.55, 0x5b3f2a, 0, 1.6, 2.9));
    for (const x of [-0.85, 0.85]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.1, 14), new THREE.MeshLambertMaterial({ color: 0x4a3524 }));
      w.rotation.z = Math.PI / 2; w.position.set(x, 0.62, -0.1); carGroup.add(w);
    }
  }
}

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
const wheelZone = $('#wheelZone'), wheelEl = $('#wheel');
const MAX_WHEEL_ANGLE = 2.0;     // radians of thumb travel that means full lock
let wheelPointer = null;
function wheelCentre() {
  const r = wheelEl.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
function setWheelVisual(s) {
  wheelEl.style.transform = `rotate(${s * 115}deg)`;
}
wheelZone.addEventListener('pointerdown', (e) => {
  wheelPointer = e.pointerId;
  wheelEl.classList.add('turning');
  wheelZone.setPointerCapture(e.pointerId);
  const c = wheelCentre();
  const a = Math.atan2(e.clientX - c.x, -(e.clientY - c.y));
  input.steer = Math.max(-1, Math.min(1, a / MAX_WHEEL_ANGLE));
  setWheelVisual(input.steer);
});
wheelZone.addEventListener('pointermove', (e) => {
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
  wheelEl.classList.remove('turning');
  setWheelVisual(0);
}
wheelZone.addEventListener('pointerup', releaseWheel);
wheelZone.addEventListener('pointercancel', releaseWheel);

for (const [id, key] of [['#gas', 'gas'], ['#brake', 'brake'], ['#hand', 'hand']]) {
  const el = $(id);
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

function applyTod(name) {
  tod = name;
  const t = TODS[name];
  setSkyColors(t.zenith, t.horizon);
  scene.background = new THREE.Color(t.fog);
  scene.fog.color.set(t.fog);
  scene.fog.near = t.fogNear;
  scene.fog.far = t.fogFar;
  sun.intensity = t.keyI;
  sun.color.set(t.key);
  hemi.color.set(t.fill);
  hemi.intensity = t.keyI * t.ratio;
  SUN_DIR = sunDirFrom(t.elev, t.az);
  const sc2 = sun.shadow.camera;
  sc2.left = -t.ortho; sc2.right = t.ortho; sc2.top = t.orthoY; sc2.bottom = -t.orthoY;
  sc2.updateProjectionMatrix();
  ground.material.color.set(t.ground);
  roadMat.color.setScalar(name === 'night' ? 1.6 : 1.0);
  headLight.intensity = t.lamp ? 2.2 : 0;
  const el = $('#tod');
  if (el) el.textContent = t.name;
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
function collide(nx, nz) {
  const r = 1.45;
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

  // steering: gentler with speed, yaw capped by lateral grip
  const sp = Math.abs(st.v);
  const steerAngle = inp.steer * spec.maxSteer / (1 + sp * 0.055);
  let yawRate = (st.v / spec.wheelbase) * Math.tan(steerAngle);
  const cap = spec.latMax / Math.max(sp, 1.5);
  yawRate = Math.max(-cap, Math.min(cap, yawRate));
  if (hand) yawRate *= 1.35;
  st.heading += yawRate * dt;

  // lateral: grip holds the line; the handbrake lets the back slide
  if (hand) {
    st.lat += -yawRate * sp * 0.55 * dt;
    st.lat *= Math.max(0, 1 - 1.6 * dt);
  } else {
    st.lat *= Math.max(0, 1 - 11 * dt);
  }
  st.yawRate = yawRate;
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
    if (!collide(car.pos.x, nz)) { nx = car.pos.x; car.v *= 0.45; }
    else if (!collide(nx, car.pos.y)) { nz = car.pos.y; car.v *= 0.45; }
    else { nx = car.pos.x; nz = car.pos.y; car.v *= -0.12; car.lat = 0; }
  }
  if (inWater(nx, nz)) { nx = car.pos.x; nz = car.pos.y; car.v *= -0.15; car.lat = 0; }
  car.pos.set(nx, nz);
  car.speedKmh = Math.abs(car.v) * 3.6;
  carGroup.position.set(nx, 0, nz);
  carGroup.rotation.y = car.heading;
  headLight.position.set(nx + Math.sin(car.heading) * 7, 1.4, nz + Math.cos(car.heading) * 7);
  carGroup.rotation.z = -inp.steer * 0.03 * Math.min(1, Math.abs(car.v) / 12);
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
    physicsStep(s, { steer: 1, gas: true }, spec, dt);
    const r = Math.abs(s.yawRate) > 1e-4 ? speed / Math.abs(s.yawRate) : 9999;
    return +r.toFixed(1);
  };
  out.radius20 = radiusAt(5.56);
  out.radius80 = radiusAt(Math.min(22.2, spec.max * 0.95));
  out.radius80speed = Math.round(Math.min(22.2, spec.max * 0.95) * 3.6);
  return out;
}

// ---------------------------------------------------------------- camera
const camPos = new THREE.Vector3(0, 7, -12);
function stepCamera(dt) {
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  const p = isPortrait();
  const back = (p ? 10.0 : 11.5) + Math.min(7, Math.abs(car.v) * 0.25);
  const want = new THREE.Vector3(car.pos.x - fx * back, (p ? 7.4 : 6.4) + Math.min(1.8, Math.abs(car.v) * 0.04), car.pos.y - fz * back);
  camPos.lerp(want, 1 - Math.exp(-7 * dt));
  camera.position.copy(camPos);
  camera.lookAt(car.pos.x + fx * 10, 1.7, car.pos.y + fz * 10);
  sun.position.set(car.pos.x + SUN_DIR.x * 220, SUN_DIR.y * 220, car.pos.y + SUN_DIR.z * 220);
  sun.target.position.set(car.pos.x, 0, car.pos.y);
  sun.target.updateMatrixWorld();
  ground.position.x = Math.round(car.pos.x / 500) * 500;
  ground.position.z = Math.round(car.pos.y / 500) * 500;
  if (window.__sky) window.__sky.position.set(camera.position.x, 0, camera.position.z);
}

// ---------------------------------------------------------------- hud
const speedEl = $('#speed b'), stName = $('#stname'), lmEl = $('#lm');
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
  mm.moveTo(S / 2 + hx * 9, S / 2 + hz * 9);
  mm.lineTo(S / 2 - hz * 6 - hx * 6, S / 2 + hx * 6 - hz * 6);
  mm.lineTo(S / 2 + hz * 6 - hx * 6, S / 2 - hx * 6 - hz * 6);
  mm.closePath(); mm.fill();
}

let hudT = 0, mapT = 0, lmT = 0;
function stepHud(dt) {
  hudT += dt; mapT += dt; lmT += dt;
  if (hudT > 0.12) {
    hudT = 0;
    speedEl.textContent = Math.round(car.speedKmh);
    stName.textContent = nearestRoadName() || 'شارع بدون اسم';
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
  const e = $('#err'); e.style.display = 'block'; e.textContent = msg;
}

async function boot() {
  const meta = await getJSON(CITY === 'khartoum' ? './data/index.json.gz' : `./data/${CITY}/index.json.gz`);
  LAT0 = meta.lat0; LON0 = meta.lon0; MX = meta.mx; MZ = meta.mz;
  CLASSES = meta.classes; WIDTHS = meta.widths;
  for (const t of meta.tiles) EXIST.add(t[0] + '_' + t[1]);
  try { POIS = await getJSON('./data/poi.json.gz'); } catch (e) { POIS = []; }
  try { LANDMARKS = CITY === 'khartoum' ? await getJSON('./data/landmarks.json.gz') : []; } catch (e) { LANDMARKS = []; }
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
  $('#bar i').style.width = '40%';
  await Promise.all(first);
  $('#bar i').style.width = '100%';

  // put the rickshaw on a real street, facing along it
  let best = 1e9, bx = sx, bz = sz, bh = 0;
  const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'other']);
  for (const t of tiles.values()) {
    for (const entry of t.all) {
      if (!DRIVABLE.has(entry.c)) continue;
      const p = entry.p;
      for (let i = 0; i < p.length - 1; i++) {
        const ax = p[i][0], az = p[i][1], cx2 = p[i + 1][0], cz2 = p[i + 1][1];
        const mx = (ax + cx2) / 2, mz = (az + cz2) / 2;
        const d = Math.hypot(mx - sx, mz - sz);
        if (d < best) { best = d; bx = mx; bz = mz; bh = Math.atan2(cx2 - ax, cz2 - az); }
      }
    }
  }
  if (best < 400 && !collide(bx, bz)) { car.pos.set(bx, bz); car.heading = bh; }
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
  go.onclick = () => { $('#start').style.display = 'none'; running = true; };

  updateStreaming(car.pos.x, car.pos.y);
  window.__g = {
    car, tiles, input, scene, renderer, camera, META: meta, ready: true, fps: 0,
    drive: (g, b, s) => { input.gas = !!g; input.brake = !!b; input.steer = s || 0; },
    setVehicle, measure: (k) => measureVehicle(k),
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
  if (running) { stepCar(dt); updateStreaming(car.pos.x, car.pos.y); }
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
