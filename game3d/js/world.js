import * as THREE from '../vendor/three.module.js';
import { S } from './state.js';

// ---------------------------------------------------------------- world
// The city: W.tiles, props and the small builders they share. main.js binds the tile
// map and tile size once, then calls in.
const W = { tiles: null, TILE: 1024, buildTile: null, getJSON: null, EXIST: null, loading: null, CITY: "khartoum", scene: null };
export function bindWorldState(d) { Object.assign(W, d); }
const VIEW_R = 1;
const MAX_TILES = 26;
const pendingTiles = new Map();
export const tileErrors = [];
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

export function updatePropLod(cx, cz) {
  for (const t of W.tiles.values()) {
    if (!t.props || !t.props.length) continue;
    const tx2 = (t.tx + 0.5) * W.TILE, tz2 = (t.tz + 0.5) * W.TILE;
    const on = Math.hypot(tx2 - cx, tz2 - cz) < PROP_RANGE;
    if (on !== t.propsOn) { t.propsOn = on; for (const m of t.props) m.visible = on; }
  }
}

