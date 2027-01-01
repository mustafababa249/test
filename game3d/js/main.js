import * as THREE from '../vendor/three.module.js';

const $ = (s) => document.querySelector(s);
const TILE = 1024;
const VIEW_R = 1;
const MAX_TILES = 26;
let LAT0 = 0, LON0 = 0, MX = 1, MZ = 1;
let CLASSES = [], WIDTHS = {};
const EXIST = new Set();
let POIS = [];
let LANDMARKS = [];

const proj = (lat, lon) => [(lon - LON0) * MX, -(lat - LAT0) * MZ];

// ---------------------------------------------------------------- renderer
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight, false);

const HORIZON = 0xe9d6ae;
const TODS = {
  day:    { name: 'نهار',  top: 0x6ea6cc, bot: 0xe9d6ae, fog: 0xe9d6ae, sun: 1.25, sunCol: 0xffeecb, hemi: 1.0, ground: 0xc3ad8b, lamp: false },
  sunset: { name: 'غروب',  top: 0x4a3f66, bot: 0xe8a15e, fog: 0xdda077, sun: 0.8,  sunCol: 0xffb173, hemi: 0.62, ground: 0xb08f6d, lamp: true },
  night:  { name: 'ليل',   top: 0x080d18, bot: 0x1d2a3d, fog: 0x17202e, sun: 0.16, sunCol: 0x8fa6c9, hemi: 0.3,  ground: 0x5f5749, lamp: true },
};
let tod = 'day';
const scene = new THREE.Scene();
scene.background = new THREE.Color(HORIZON);
scene.fog = new THREE.Fog(HORIZON, 340, 1000);
const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.4, 2600);

const hemi = new THREE.HemisphereLight(0xfff4dc, 0x7a6a4d, 1.0);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffeecb, 1.25);
sun.position.set(-0.5, 1, 0.45).normalize();
scene.add(sun);

// sky dome (vertex-coloured gradient)
{
  const geo = new THREE.SphereGeometry(2200, 16, 10);
  const pos = geo.attributes.position;
  const cols = [];
  const top = new THREE.Color(0x6ea6cc), bot = new THREE.Color(HORIZON);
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

const ground = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000), new THREE.MeshLambertMaterial({ color: 0xc3ad8b }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.04;
scene.add(ground);

const roadMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const bldMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const waterMat = new THREE.MeshLambertMaterial({ color: 0x2d6f88, side: THREE.DoubleSide });

const ASPHALT = {
  motorway: 0x6a6a6e, trunk: 0x6c6c6f, primary: 0x727270, secondary: 0x767570,
  tertiary: 0x7b7871, residential: 0x807a6d, service: 0x8a8375, track: 0xa2916f,
  footway: 0xb3a488, pedestrian: 0x8d8574, other: 0x7d786c,
};
const PAVED = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const LINED = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const KERB = new THREE.Color(0xc2b294);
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

const PALETTE = [0xd2b189, 0xdcc9a4, 0xc09a70, 0xd9c8a6, 0xbb9068, 0xc9b391];

function prism(pos, col, pts, h, base, seed) {
  const n = pts.length;
  const roof = new THREE.Color(base).multiplyScalar(1.18);
  for (let i = 0; i < n; i++) {
    const x1 = pts[i][0], z1 = pts[i][1];
    const x2 = pts[(i + 1) % n][0], z2 = pts[(i + 1) % n][1];
    const shade = 0.74 + 0.26 * Math.abs(Math.cos(i * 1.9 + seed));
    const c = new THREE.Color(base).multiplyScalar(shade);
    pos.push(x1, 0, z1, x2, 0, z2, x2, h, z2);
    pos.push(x1, 0, z1, x2, h, z2, x1, h, z1);
    for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
  }
  const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  let faces = [];
  try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { faces = []; }
  for (const f of faces) {
    pos.push(pts[f[0]][0], h, pts[f[0]][1], pts[f[1]][0], h, pts[f[1]][1], pts[f[2]][0], h, pts[f[2]][1]);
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
    all.push(pts);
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
    g.add(new THREE.Mesh(geo, roadMat));
  }

  const bp = [], bc = [];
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
    prism(bp, bc, pts, h, base, r * 6.28);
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
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    g.add(new THREE.Mesh(geo, bldMat));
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
    const data = await getJSON(`./data/tiles/${key}.json.gz`);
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
  rickshaw: { name: 'ركشة', accel: 7.6, brake: 13.5, max: 22, grip: 4.2, drag: 0.55, turn: 1.65, color: 0xd9a52b },
  amjad:    { name: 'أمجاد', accel: 6.4, brake: 12.0, max: 25, grip: 3.6, drag: 0.5,  turn: 1.3,  color: 0xdcd6c6 },
  taxi:     { name: 'تاكسي', accel: 9.0, brake: 15.0, max: 31, grip: 3.9, drag: 0.55, turn: 1.45, color: 0xe8d24a },
  karro:    { name: 'كارو',  accel: 2.6, brake: 7.0,  max: 7,  grip: 6.0, drag: 0.9,  turn: 1.9,  color: 0x8a6a45 },
  private:  { name: 'عربية خاصة', accel: 11.0, brake: 16.0, max: 38, grip: 3.4, drag: 0.5, turn: 1.35, color: 0x2f4a63 },
};
let vehicle = 'rickshaw';
const carGroup = new THREE.Group();
scene.add(carGroup);

function box(w, h, d, color, x, y, z, rot) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
  m.position.set(x, y, z);
  if (rot) m.rotation.z = rot;
  return m;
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
  car.v = 0; car.lat = 0;
  document.querySelectorAll('.veh').forEach((el) => el.classList.toggle('on', el.dataset.k === kind));
}
buildVehicle('rickshaw');

// ---------------------------------------------------------------- input
const input = { steer: 0, gas: false, brake: false };
const kbd = { steer: 0, gas: false, brake: false };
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
  kbd.brake = keys.has('arrowdown') || keys.has('s') || keys.has(' ');
}

const steerZone = $('#steerZone'), wheelEl = $('#wheel');
let steerPointer = null, steerStart = 0;
steerZone.addEventListener('pointerdown', (e) => { steerPointer = e.pointerId; steerStart = e.clientX; steerZone.setPointerCapture(e.pointerId); });
steerZone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== steerPointer) return;
  input.steer = Math.max(-1, Math.min(1, (e.clientX - steerStart) / 62));
  wheelEl.style.transform = `rotate(${input.steer * 40}deg)`;
});
const endSteer = (e) => {
  if (e.pointerId !== steerPointer) return;
  steerPointer = null; input.steer = 0; wheelEl.style.transform = 'rotate(0deg)';
};
steerZone.addEventListener('pointerup', endSteer);
steerZone.addEventListener('pointercancel', endSteer);

for (const [id, key] of [['#gas', 'gas'], ['#brake', 'brake']]) {
  const el = $(id);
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
  setSkyColors(t.top, t.bot);
  scene.background = new THREE.Color(t.fog);
  scene.fog.color.set(t.fog);
  sun.intensity = t.sun;
  sun.color.set(t.sunCol);
  hemi.intensity = t.hemi;
  ground.material.color.set(t.ground);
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
// heights are estimates: OSM has no height for these, so scale from the category
const LM_H = { tower: 52, building: 22, mosque: 12, museum: 14, stadium: 12, market: 9, square: 4, park: 4, other: 9, bridge: 0 };

function buildLandmarks() {
  for (const l of LANDMARKS) {
    if (l.cat === 'bridge') continue; // the road network already carries the bridge deck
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
function stepCar(dt) {
  readKeys();
  const gas = (input.gas || kbd.gas) ? 1 : 0;
  const brake = (input.brake || kbd.brake) ? 1 : 0;
  const steerCmd = input.steer || kbd.steer;
  const spec = VEHICLES[vehicle];
  car.v += (gas * spec.accel - brake * spec.brake) * dt;
  car.v -= car.v * spec.drag * dt;
  if (!gas && !brake) car.v *= Math.max(0, 1 - 1.1 * dt);
  car.v = Math.max(-spec.max * 0.25, Math.min(spec.max, car.v));

  const sp = Math.abs(car.v);
  const yaw = steerCmd * (spec.turn / (1 + sp * 0.055)) * Math.min(1, sp / 2.2) * Math.sign(car.v || 1);
  car.heading += yaw * dt;
  car.lat += -yaw * sp * 0.42 * dt;
  car.lat *= Math.max(0, 1 - spec.grip * dt);

  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  const rx = Math.cos(car.heading), rz = -Math.sin(car.heading);
  let nx = car.pos.x + (fx * car.v + rx * car.lat) * dt;
  let nz = car.pos.y + (fz * car.v + rz * car.lat) * dt;

  if (collide(nx, nz)) {
    if (!collide(car.pos.x, nz)) { nx = car.pos.x; car.v *= 0.55; }
    else if (!collide(nx, car.pos.y)) { nz = car.pos.y; car.v *= 0.55; }
    else { nx = car.pos.x; nz = car.pos.y; car.v *= -0.15; car.lat = 0; }
  }
  if (inWater(nx, nz)) { nx = car.pos.x; nz = car.pos.y; car.v *= -0.2; car.lat = 0; }
  car.pos.set(nx, nz);
  car.speedKmh = Math.abs(car.v) * 3.6;
  carGroup.position.set(nx, 0, nz);
  carGroup.rotation.y = car.heading;
  headLight.position.set(nx + Math.sin(car.heading) * 7, 1.4, nz + Math.cos(car.heading) * 7);
  carGroup.rotation.z = -steerCmd * 0.045 * Math.min(1, sp / 12);
}

// ---------------------------------------------------------------- camera
const camPos = new THREE.Vector3(0, 7, -12);
function stepCamera(dt) {
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  const back = 11.5 + Math.min(7, Math.abs(car.v) * 0.25);
  const want = new THREE.Vector3(car.pos.x - fx * back, 6.4 + Math.min(1.8, Math.abs(car.v) * 0.04), car.pos.y - fz * back);
  camPos.lerp(want, 1 - Math.exp(-7 * dt));
  camera.position.copy(camPos);
  camera.lookAt(car.pos.x + fx * 10, 1.7, car.pos.y + fz * 10);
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
    for (const p of t.all) {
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
  const meta = await getJSON('./data/index.json.gz');
  LAT0 = meta.lat0; LON0 = meta.lon0; MX = meta.mx; MZ = meta.mz;
  CLASSES = meta.classes; WIDTHS = meta.widths;
  for (const t of meta.tiles) EXIST.add(t[0] + '_' + t[1]);
  try { POIS = await getJSON('./data/poi.json.gz'); } catch (e) { POIS = []; }
  try { LANDMARKS = await getJSON('./data/landmarks.json.gz'); } catch (e) { LANDMARKS = []; }
  landmarkClearZones();
  buildLandmarks();

  const sx = (32.5295 - LON0) * MX, sz = -(15.6060 - LAT0) * MZ;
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
  for (const t of tiles.values()) {
    for (const p of t.all) {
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
    el.textContent = v.name;
    el.onclick = () => setVehicle(k);
    row.appendChild(el);
  }
  const go = $('#go');
  go.disabled = false; go.textContent = 'يلا نمشي';
  go.onclick = () => { $('#start').style.display = 'none'; running = true; };

  updateStreaming(car.pos.x, car.pos.y);
  window.__g = {
    car, tiles, input, scene, renderer, camera, META: meta, ready: true, fps: 0,
    drive: (g, b, s) => { input.gas = !!g; input.brake = !!b; input.steer = s || 0; },
    jump: (lat, lon, h) => { car.pos.set((lon - LON0) * MX, -(lat - LAT0) * MZ); car.heading = h || 0; car.v = 0; },
  };
}

let running = false;
let last = performance.now();
let fpsAcc = 0, fpsN = 0;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) {
    const f = fpsN / fpsAcc;
    if (window.__g) window.__g.fps = Math.round(f);
    fpsAcc = 0; fpsN = 0;
    if (f < 30 && pixelRatio > 1.0) { pixelRatio = 1.0; renderer.setPixelRatio(pixelRatio); }
  }
  if (running) { stepCar(dt); updateStreaming(car.pos.x, car.pos.y); }
  stepCamera(dt);
  stepHud(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
});

boot().then(() => requestAnimationFrame(frame)).catch((e) => {
  showErr('خطأ في التحميل: ' + e.message);
  console.error(e);
});
