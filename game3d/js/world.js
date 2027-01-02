import * as THREE from '../vendor/three.module.js';
import { S } from './state.js?v=448c254989';
import { carBodyMat } from './vehicle.js?v=448c254989';
import { vquad, hquad, slantQuad, boxFaces, pavement, dashedCenter, roadPatches, ribbon, prism, hash2, ASPHALT, PAVED, LINED, KERB, LINE, C_DARK, C_WHITE, C_SHUT, C_STEP, C_SIGNLIP, KERB_FACE, PALETTE } from './geometry.js?v=448c254989';
import { ATLAS_NX, ATLAS_NY, ATLAS_CELLS } from './textures.js?v=448c254989';

// ---------------------------------------------------------------- world
// The city: W.tiles, props and the small builders they share. main.js binds the tile
// map and tile size once, then calls in.
// Street stalls, in world coordinates, so the night lighting can put a warm lamp on the
// one nearest the car. Keyed by tile so a rebuilt tile replaces its own entries.
export const STALLS = new Map();

const tankMat = new THREE.MeshLambertMaterial({ color: 0x35342f });
const dishMat = new THREE.MeshLambertMaterial({ color: 0xb9b4a8, side: THREE.DoubleSide });

const W = { tiles: null, TILE: 1024, buildTile: null, getJSON: null, EXIST: null, loading: null, CITY: "khartoum", scene: null, LANDMARKS: null, WIDTHS: null, LAT0: 0, LON0: 0, MX: 1, MZ: 1, CLASSES: null, SHOPS: null, AWN_DATA: null, DEFAULT_AWNING: null, DEFAULT_BAND: null, LM_CLEAR: null, acMat: null, awningMat: null, bldMat: null, poleMat: null, roadMat: null, shutterMat: null, signMat: null, waterMat: null, wireMat: null, ground: null, sun: null };
export function bindWorldState(d) {
  // getters must stay live: Object.assign would freeze today's value, and the city
  // coordinate frame and landmark list are filled in later in boot.
  for (const k of Object.keys(d)) {
    const desc = Object.getOwnPropertyDescriptor(d, k);
    if (desc && desc.get) Object.defineProperty(W, k, desc);
    else W[k] = d[k];
  }
}
const VIEW_R = 1;
const MAX_TILES = 26;
const pendingTiles = new Map();
export const tileErrors = [];
const RG = new Map();

export function registerRoads(tx, tz, data) {
  const ox = tx * W.TILE, oz = tz * W.TILE;
  for (const r of data.r) {
    const flat = r[2], pts = [];
    for (let i = 0; i < flat.length; i += 2) pts.push([ox + flat[i], oz + flat[i + 1]]);
    for (let i = 0; i + 1 < pts.length; i++) {
      const x1 = pts[i][0], z1 = pts[i][1], x2 = pts[i + 1][0], z2 = pts[i + 1][1];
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
}
export const PROP_RANGE = 380;

export function box(w, h, d, color, x, y, z, rot) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
  m.position.set(x, y, z);
  if (rot) m.rotation.z = rot;
  return m;
}

export function dropTile(key) {
  const t = W.tiles.get(key);
  if (!t) return;
  W.scene.remove(t.group);
  t.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  W.tiles.delete(key);
}

export async function loadTile(tx, tz) {
  const key = tx + '_' + tz;
  if (W.tiles.has(key) || W.loading.has(key) || pendingTiles.has(key) || !W.EXIST.has(key)) return;
  W.loading.add(key);
  try {
    const data = await W.getJSON(W.CITY === 'khartoum' ? `./data/tiles/${key}.json.gz` : `./data/${W.CITY}/tiles/${key}.json.gz`);
    if (!W.tiles.has(key)) pendingTiles.set(key, { tx, tz, data });
  } catch (e) { /* tile missing: fine */ }
  W.loading.delete(key);
  if (W.loading.size === 0) drainTiles();
}
export function drainTiles() {
  if (!pendingTiles.size) return;
  const cx = S.car.pos.x, cz = S.car.pos.y;
  const list = [...pendingTiles.entries()].map(([k, v]) => {
    const p = k.split('_').map(Number);
    return { k, v, d: Math.hypot((p[0] + 0.5) * W.TILE - cx, (p[1] + 0.5) * W.TILE - cz) };
  }).sort((a, b) => b.d - a.d);
  pendingTiles.clear();
  for (const it of list) {
    if (W.tiles.has(it.k)) continue;
    try {
      registerRoads(it.v.tx, it.v.tz, it.v.data);
      W.buildTile(it.v.tx, it.v.tz, it.v.data);
    } catch (e) {
      tileErrors.push(it.k + ': ' + e.message);
      console.error('[tile] ' + it.k + ': ' + e.message);
    }
  }
  updatePropLod(cx, cz);
}
export function updateStreaming(cx, cz) {
  const ptx = Math.floor(cx / W.TILE), ptz = Math.floor(cz / W.TILE);
  const want = new Set();
  for (let dz = -VIEW_R; dz <= VIEW_R; dz++)
    for (let dx = -VIEW_R; dx <= VIEW_R; dx++) {
      // diagonal corners sit past the fog wall (their nearest point is 1448 m away), so
      // W.loading them only costs triangles
      if (Math.abs(dx) + Math.abs(dz) > VIEW_R) continue;
      want.add((ptx + dx) + '_' + (ptz + dz));
    }
  const fx = Math.sin(S.car.heading), fz = Math.cos(S.car.heading);
  const ahead = Math.floor((cx + fx * 900) / W.TILE) + '_' + Math.floor((cz + fz * 900) / W.TILE);
  if (W.EXIST.has(ahead)) want.add(ahead);
  // farthest W.tiles first, so the tile under the car is built last and can see every
  // neighbour's roads in the shared proximity grid
  const order = [...want].map((k) => {
    const p = k.split('_').map(Number);
    return { k, p, d: Math.hypot((p[0] + 0.5) * W.TILE - cx, (p[1] + 0.5) * W.TILE - cz) };
  }).sort((a, b) => b.d - a.d);
  for (const o of order) loadTile(o.p[0], o.p[1]);
  // a tile built from far away only holds boxes; rebuild it once the car is close
  const stale = [];
  for (const [k, t] of W.tiles) {
    const d = Math.hypot((t.tx + 0.5) * W.TILE - cx, (t.tz + 0.5) * W.TILE - cz);
    if (d < 900 && Math.hypot(t.builtAt[0] - cx, t.builtAt[1] - cz) > 700) stale.push(k);
  }
  for (const k of stale) { const t = W.tiles.get(k); if (!t) continue; const a = t.tx, b2 = t.tz; dropTile(k); loadTile(a, b2); }
  if (W.tiles.size > MAX_TILES) {
    const list = [...tiles.entries()].sort((p, q) => {
      const d1 = Math.hypot(p[1].tx * W.TILE + 512 - cx, p[1].tz * W.TILE + 512 - cz);
      const d2 = Math.hypot(q[1].tx * W.TILE + 512 - cx, q[1].tz * W.TILE + 512 - cz);
      return d2 - d1;
    });
    let over = W.tiles.size - MAX_TILES;
    for (const [k] of list) { if (over <= 0) break; if (!want.has(k)) { dropTile(k); over--; } }
  }
}

export // A pavement strip drawn to the very end of a road segment runs straight across the
// carriageway of the street it meets, which is what made the road look like tan slabs
// with asphalt patches. The strip stops short of each junction instead.
function trimEnds(pts, cut) {
  if (pts.length < 2) return pts;
  const out = pts.map((q) => [q[0], q[1]]);
  for (let pass = 0; pass < 2; pass++) {
    const a = pass === 0 ? out[0] : out[out.length - 1];
    const b = pass === 0 ? out[1] : out[out.length - 2];
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    if (L < cut) { continue; }
    a[0] += dx / L * cut; a[1] += dz / L * cut;
  }
  return out;
}

export function buildTile(tx, tz, data) {
  const { CLASSES, TILE, WIDTHS, LAT0, LON0, MX, MZ, SHOPS, AWN_DATA, DEFAULT_AWNING, DEFAULT_BAND, LM_CLEAR,
          acMat, awningMat, bldMat, poleMat, roadMat, shutterMat, signMat, waterMat, wireMat, aoMat, ground, sun, tiles,
          scene, LANDMARKS } = W;
  const car = S.car;
  const g = new THREE.Group();
  const ox = tx * TILE, oz = tz * TILE;
  const aabb = [], grid = new Map(), water = [], named = [], all = [];
  const aoP = [], aoC = [], aoU = [];

  const rp = [], rc = [];
  for (const r of data.r) {
    const cls = CLASSES[r[0]] || 'other';
    const w = WIDTHS[cls] || 7;
    const flat = r[2];
    const pts = [];
    for (let i = 0; i < flat.length; i += 2) pts.push([ox + flat[i], oz + flat[i + 1]]);
    all.push({ p: pts, c: cls });
    if (PAVED.has(cls)) pavement(rp, rc, trimEnds(pts, w / 2 + 2.4), w / 2, 2.1, 0.14, KERB, KERB_FACE);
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
  const roofTanks = [], roofDishes = [];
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
    // Two rules do the work here. Nothing in Khartoum is exactly as tall as its
    // neighbour, so every height gets a jitter; and a good share of buildings are one
    // storey whatever the tags say, which is what breaks a row of equal blocks.
    h *= 0.90 + hash2(Math.round(maxx * 0.71), Math.round(minz * 0.63)) * 0.26;
    const oneF = hash2(Math.round(maxx * 1.31), Math.round(maxz * 1.73));
    if (oneF > 0.76 && !big) h = 3.7 + oneF * 0.7;
    if (h < 3.6) h = 3.6;   // a shopfront sign band tops out at 3.44 m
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
    // A straight building line is what makes a street look extruded. A third of the
    // buildings pull back from their plot line by a couple of metres.
    const setBack = hash2(Math.round(minx * 1.93), Math.round(maxz * 2.11));
    if (setBack > 0.63 && (maxx - minx) > 7 && (maxz - minz) > 7) {
      const k = 0.86 + setBack * 0.09;
      for (const q of pts) { q[0] = cx0 + (q[0] - cx0) * k; q[1] = cz0 + (q[1] - cz0) * k; }
    }
    prism(bp, bc, bu, pts, h, base, r * 6.28, isStreet);
    // Roofline: a stair box and a water tank on most roofs. A straight roof edge reads as
    // an extruded block from any camera; two lumps on top and it reads as a building.
    {
      const rr = hash2(Math.round(maxx * 1.7), Math.round(minz * 1.9));
      const inset = (k) => {
        const q = pts[k % pts.length];
        return [q[0] + (cx0 - q[0]) * 0.24, q[1] + (cz0 - q[1]) * 0.24];
      };
      if (rr > 0.34 && Math.max(maxx - minx, maxz - minz) > 6) {
        const [sx, sz] = inset(1);
        const sb = new THREE.Color(base).multiplyScalar(0.86);
        boxFaces(bp, bc, bu, sx, sz, 1.15, 0.95, h, h + 2.05, sb);
      }
      const near = Math.hypot(cx0 - car.pos.x, cz0 - car.pos.y) < 170;
      if (near && rr > 0.18 && Math.max(maxx - minx, maxz - minz) > 5) {
        const [tx2, tz2] = inset(2);
        roofTanks.push([tx2, h + 0.55, tz2]);
      }
      // satellite dish: a small tilted disc on a short mast, the thing you actually see
      // poking above a Khartoum roofline
      if (near && rr > 0.52 && Math.max(maxx - minx, maxz - minz) > 5) {
        const [dx2, dz2] = inset(3);
        roofDishes.push([dx2, h + 0.62, dz2]);
      }
    }
    for (let i = 0; i < pts.length; i++) {
      const x1 = pts[i][0], z1 = pts[i][1];
      const x2 = pts[(i + 1) % pts.length][0], z2 = pts[(i + 1) % pts.length][1];
      const ex = x2 - x1, ez = z2 - z1, EL = Math.hypot(ex, ez);
      if (EL < 3) continue;
      let nx = ez / EL, nz = -ex / EL;
      const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
      if ((mx - cx0) * nx + (mz - cz0) * nz < 0) { nx = -nx; nz = -nz; }
      // contact strip: darkest at the wall, gone 1.4 m out. Street edges only: a strip
      // round every courtyard wall doubles the triangle count for pixels nobody sees.
      if (isStreet[i]) hquad(aoP, aoC, aoU, x1, z1, x2, z2, nx, nz, 1.4, 0.035, C_WHITE, 0, 0, 1, 1);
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
  if (aoP.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(aoP, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(aoC, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(aoU, 2));
    geo.computeBoundingSphere();
    const am = new THREE.Mesh(geo, aoMat);
    am.renderOrder = 2;
    am.userData.kind = 'contact';
    g.add(am);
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
  if (roofTanks.length) {
    const tGeo = new THREE.CylinderGeometry(0.52, 0.52, 1.05, 6, 1, true);
    const tI = new THREE.InstancedMesh(tGeo, tankMat, roofTanks.length);
    const mq = new THREE.Quaternion(), me = new THREE.Euler(), mv = new THREE.Vector3(), ms = new THREE.Vector3(1, 1, 1);
    roofTanks.forEach((t, i) => {
      me.set(0, (i % 7) * 0.9, 0); mq.setFromEuler(me);
      mv.set(t[0], t[1], t[2]);
      tI.setMatrixAt(i, new THREE.Matrix4().compose(mv, mq, ms));
    });
    tI.instanceMatrix.needsUpdate = true; tI.castShadow = true; tI.receiveShadow = true;
    tI.userData.kind = 'tank';
    g.add(tI);
  }
  if (roofDishes.length) {
    const dGeo = new THREE.CylinderGeometry(0.46, 0.30, 0.10, 8, 1, true);
    const dI = new THREE.InstancedMesh(dGeo, dishMat, roofDishes.length);
    const mq = new THREE.Quaternion(), me = new THREE.Euler(), mv = new THREE.Vector3(), ms = new THREE.Vector3(1, 1, 1);
    roofDishes.forEach((d, i) => {
      me.set(-0.95, (i % 11) * 0.57, 0); mq.setFromEuler(me);
      mv.set(d[0], d[1], d[2]);
      dI.setMatrixAt(i, new THREE.Matrix4().compose(mv, mq, ms));
    });
    dI.instanceMatrix.needsUpdate = true; dI.castShadow = true;
    dI.userData.kind = 'dish';
    g.add(dI);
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
    STALLS.set(tx + '_' + tz, stallSpots.map((sp3) => [sp3[0], sp3[1]]));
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

export function inLandmarkZone(x, z) {
  for (const c of W.LM_CLEAR) {
    const dx = x - c[0], dz = z - c[1];
    if (dx * dx + dz * dz < c[2]) return true;
  }
  return false;
}

export function landmarkClearZones() {
  const out = [];
  for (const l of W.LANDMARKS) {
    if (l.cat === 'bridge' || l.cat === 'park' || l.cat === 'square' || l.cat === 'other') continue;
    const r = l.cat === 'stadium' ? 62 : (l.cat === 'tower' ? 26 : 22);
    out.push([(l.lon - W.LON0) * W.MX, -(l.lat - W.LAT0) * W.MZ, r * r]);
  }
  return out;
}

export function updatePropLod(cx, cz) {
  for (const t of W.tiles.values()) {
    if (!t.props || !t.props.length) continue;
    const tx2 = (t.tx + 0.5) * W.TILE, tz2 = (t.tz + 0.5) * W.TILE;
    const on = Math.hypot(tx2 - cx, tz2 - cz) < PROP_RANGE;
    if (on !== t.propsOn) { t.propsOn = on; for (const m of t.props) m.visible = on; }
  }
}

