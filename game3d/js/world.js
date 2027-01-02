import * as THREE from '../vendor/three.module.js';

// ---------------------------------------------------------------- world
// The city: tiles, props and the small builders they share. main.js binds the tile
// map and tile size once, then calls in.
const W = { tiles: null, TILE: 1024 };
export function bindWorldState(d) { if (d.tiles) W.tiles = d.tiles; if (d.TILE) W.TILE = d.TILE; }
export const PROP_RANGE = 380;

export function box(w, h, d, color, x, y, z, rot) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
  m.position.set(x, y, z);
  if (rot) m.rotation.z = rot;
  return m;
}

export function updatePropLod(cx, cz) {
  for (const t of W.tiles.values()) {
    if (!t.props || !t.props.length) continue;
    const tx2 = (t.tx + 0.5) * W.TILE, tz2 = (t.tz + 0.5) * W.TILE;
    const on = Math.hypot(tx2 - cx, tz2 - cz) < PROP_RANGE;
    if (on !== t.propsOn) { t.propsOn = on; for (const m of t.props) m.visible = on; }
  }
}

