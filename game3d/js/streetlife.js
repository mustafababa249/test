import * as THREE from '../vendor/three.module.js';
import { partsGeo, P_BOX, P_CYL, P_TRAP } from './geometry.js?v=47de43b4bc';
import { sedanParts, pickupParts, wheel, DARKP, GLASS, CHROME, LAMPC } from './vehicleparts.js?v=47de43b4bc';
import { softDot } from './textures.js?v=47de43b4bc';
import { obstacles } from './vehicle.js?v=47de43b4bc';
import * as MISSIONS from './missions.js?v=47de43b4bc';

// Street life: traffic, people and dust.
//
// Every moving thing is one InstancedMesh per kind, so the whole street is a handful
// of draw calls no matter how many bodies are on it. Instances are packed to the front
// of each buffer every frame and the mesh count is set to the packed length, so a car
// beyond the visible ring costs nothing at all — not a draw call, not a triangle.
//
// Traffic drives a road network built from the same OSM polylines the tiles draw:
// edges, continuations through junctions, and a yield rule per junction. Cars keep a
// lane, follow the car in front, brake for the player, and pick a route at the end of
// every edge instead of teleporting back to the start of it.
//
// Sourced detail for the minibus (see the street-life notes, Jan 2027): the route
// colour is a sticker on the front and rear glass — blue for Bahri, green for Omdurman,
// yellow for Khartoum — and the body colour is not documented, so the bodies stay white
// or silver and the colour lives on the glass.

export function installStreetlife(S) {
  const { scene, car, camera, tiles, DRIVABLE, WIDTHS } = S;

  const rand = (a, b) => a + Math.random() * (b - a);

  // The street at night is not the street with a blue filter on it. The clock lives in
  // js/main.js, which owns time of day; this reads it and never writes it.
  // The clock is a dep: S.todHours() is a live getter in js/main.js, listed in
  // TECHNICAL_AUDIT.md under the street-life interface. Nothing here reaches for a global.
  let todWarned = false;
  function nightFactor() {
    const h = typeof S.todHours === 'function' ? S.todHours() : NaN;
    if (!Number.isFinite(h)) {
      if (!todWarned) {
        todWarned = true;
        console.warn('[streetlife] S.todHours() is missing from the street deps: the street stays in daylight');
      }
      return 0;
    }
    if (h >= 19.6) return clamp((h - 19.6) / 0.9, 0, 1);
    if (h <= 6.4) return clamp((6.4 - h) / 0.9, 0, 1);
    return 0;
  }
  // cars that stay home at night; the same test decides drawing and collision, so a
  // hidden car is never an invisible wall
  function carHome(c) {
    return nightFactor() > 0.5 && (c.idx % 5) < 2;
  }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ================================================================ road network
  // Edges are the tile polylines. A continuation is "where can a car that reaches this
  // end of this edge keep driving", found by proximity plus heading, so a way that OSM
  // never joined to its neighbour still connects on the ground.
  const NET = { key: '', edges: [], juncs: [], segGrid: new Map(), jGrid: new Map(), buildMs: 0 };
  const CELL = 48, JCELL = 96;

  function segProj(ax, az, bx, bz, x, z) {
    const dx = bx - ax, dz = bz - az;
    const L2 = dx * dx + dz * dz;
    let t = L2 > 1e-9 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + dx * t, pz = az + dz * t;
    return { d: Math.hypot(px - x, pz - z), t, px, pz };
  }

  function gridQuery(map, x, z, cell, rad) {
    const out = [];
    const i0 = Math.floor((x - rad) / cell), i1 = Math.floor((x + rad) / cell);
    const j0 = Math.floor((z - rad) / cell), j1 = Math.floor((z + rad) / cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = map.get(i + ',' + j);
      if (a) for (let k = 0; k < a.length; k++) out.push(a[k]);
    }
    return out;
  }

  // A point near the player has to come from a *segment* near the player. Picking a
  // random edge and a random distance along it lands 200 m away on any of the 4 km
  // ways in this data, which is what kept every car re-seating every frame.
  function segsNear(x, z, rad) {
    const seen = new Set(), out = [];
    const items = gridQuery(NET.segGrid, x, z, CELL, rad);
    for (let i = 0; i < items.length; i++) {
      const k = items[i].e + ':' + items[i].i;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(items[i]);
    }
    return out;
  }

  // Sample *near the player* on a segment: take the point of the segment closest to him
  // and wander up to `rad` metres either way. A uniform sample along a 1 km segment
  // almost never lands in the ring, which is what the fallback was hiding.
  function spotOn(seg, px, pz, rad) {
    const E = NET.edges[seg.e];
    const a = E.p[seg.i], b = E.p[seg.i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const L2 = dx * dx + dz * dz;
    const segLen = Math.sqrt(L2) || 1;
    let t = L2 > 1e-9 ? ((px - a[0]) * dx + (pz - a[1]) * dz) / L2 : 0;
    const tRad = Math.min(0.5, rad / segLen);
    t = clamp(t + (Math.random() * 2 - 1) * tRad, 0, 1);
    const s = E.cum[seg.i] + t * (E.cum[seg.i + 1] - E.cum[seg.i]);
    return { E, idx: seg.e, s, q: edgePoint(E, s) };
  }

  function edgePoint(E, s) {
    const p = E.p, cum = E.cum;
    const n = p.length - 1;
    if (s <= 0) s = 0; else if (s >= E.len) s = E.len;
    let lo = 0, hi = n;
    while (lo + 1 < hi) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const L = (cum[lo + 1] - cum[lo]) || 1;
    const f = clamp((s - cum[lo]) / L, 0, 1);
    const ax = p[lo][0], az = p[lo][1], bx = p[lo + 1][0], bz = p[lo + 1][1];
    return { x: ax + (bx - ax) * f, z: az + (bz - az) * f, dx: (bx - ax) / L, dz: (bz - az) / L };
  }

  function buildNetwork() {
    const key = [...tiles.keys()].sort().join(',');
    if (key === NET.key) return false;
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    NET.key = key;
    const edges = [];
    for (const t of tiles.values()) {
      if (!t.all) continue;
      for (const e of t.all) {
        if (!DRIVABLE.has(e.c) || !e.p || e.p.length < 2) continue;
        const p = e.p, cum = [0];
        let len = 0;
        for (let i = 0; i < p.length - 1; i++) {
          len += Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
          cum.push(len);
        }
        if (len < 14) continue;
        edges.push({ p, cum, len, c: e.c, w: WIDTHS[e.c] || 7, cont: [[], []], endJ: [null, null], midJ: [] });
      }
    }
    NET.edges = edges;

    // segment index, so a continuation search only looks at the road next door
    const segGrid = new Map();
    for (let ei = 0; ei < edges.length; ei++) {
      const p = edges[ei].p;
      for (let i = 0; i < p.length - 1; i++) {
        const it = { e: ei, i };
        const x0 = Math.min(p[i][0], p[i + 1][0]), x1 = Math.max(p[i][0], p[i + 1][0]);
        const z0 = Math.min(p[i][1], p[i + 1][1]), z1 = Math.max(p[i][1], p[i + 1][1]);
        for (let gx = Math.floor((x0 - 8) / CELL); gx <= Math.floor((x1 + 8) / CELL); gx++)
          for (let gz = Math.floor((z0 - 8) / CELL); gz <= Math.floor((z1 + 8) / CELL); gz++) {
            const k = gx + ',' + gz;
            let a = segGrid.get(k);
            if (!a) segGrid.set(k, a = []);
            a.push(it);
          }
      }
    }
    NET.segGrid = segGrid;

    // continuations at both ends of every edge
    const JOIN = 5.0;
    for (let ei = 0; ei < edges.length; ei++) {
      const E = edges[ei], p = E.p, n = p.length - 1;
      for (let end = 0; end < 2; end++) {
        const ax = end ? p[n][0] : p[0][0], az = end ? p[n][1] : p[0][1];
        let fx, fz;
        if (end) { fx = p[n][0] - p[n - 1][0]; fz = p[n][1] - p[n - 1][1]; }
        else { fx = p[0][0] - p[1][0]; fz = p[0][1] - p[1][1]; }
        const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
        const seen = new Set(), cands = [];
        for (const it of gridQuery(segGrid, ax, az, CELL, JOIN + 2)) {
          if (it.e === ei) continue;
          const T = edges[it.e];
          const q = segProj(T.p[it.i][0], T.p[it.i][1], T.p[it.i + 1][0], T.p[it.i + 1][1], ax, az);
          if (q.d > JOIN) continue;
          let tx = T.p[it.i + 1][0] - T.p[it.i][0], tz = T.p[it.i + 1][1] - T.p[it.i][1];
          const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
          const dir = (tx * fx + tz * fz) >= 0 ? 1 : -1;
          const straight = (tx * dir) * fx + (tz * dir) * fz;
          if (straight < -0.25) continue;                    // no U-turn into oncoming
          const s = T.cum[it.i] + q.t * (T.cum[it.i + 1] - T.cum[it.i]);
          const sig = it.e + ':' + dir;
          if (seen.has(sig)) continue;
          seen.add(sig);
          cands.push({ e: it.e, s, dir, straight, d: q.d });
        }
        cands.sort((a, b) => (b.straight - b.d * 0.08) - (a.straight - a.d * 0.08));
        E.cont[end] = cands.slice(0, 3);
      }
    }

    // junctions: edge ends that meet, plus places where two edges cross mid-way
    const ends = [];
    for (let ei = 0; ei < edges.length; ei++) {
      const E = edges[ei], p = E.p, n = p.length - 1;
      ends.push({ e: ei, end: 0, x: p[0][0], z: p[0][1], w: E.w });
      ends.push({ e: ei, end: 1, x: p[n][0], z: p[n][1], w: E.w });
    }
    const parent = ends.map((_, i) => i);
    const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[b] = a; };
    const eg = new Map();
    for (let i = 0; i < ends.length; i++) {
      const k = Math.floor(ends[i].x / 9) + ',' + Math.floor(ends[i].z / 9);
      let a = eg.get(k); if (!a) eg.set(k, a = []); a.push(i);
    }
    for (const a of eg.values()) {
      for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
        const p = ends[a[i]], q = ends[a[j]];
        if (Math.hypot(p.x - q.x, p.z - q.z) <= 7.5) union(a[i], a[j]);
      }
    }
    const clusters = new Map();
    for (let i = 0; i < ends.length; i++) {
      const r = find(i);
      let c = clusters.get(r);
      if (!c) clusters.set(r, c = { x: 0, z: 0, n: 0, w: 0, ends: [] });
      c.x += ends[i].x; c.z += ends[i].z; c.n++; c.w = Math.max(c.w, ends[i].w);
      c.ends.push(ends[i]);
    }
    const juncs = [];
    let splitOnly = 0;
    for (const c of clusters.values()) {
      if (c.n < 2) continue;
      // distinct approaches: how many directions traffic can arrive from at this cluster
      const dirs = [];
      for (const e of c.ends) {
        const E = edges[e.e], p = E.p, n = p.length - 1;
        let fx, fz;
        if (e.end) { fx = p[n][0] - p[n - 1][0]; fz = p[n][1] - p[n - 1][1]; }
        else { fx = p[0][0] - p[1][0]; fz = p[0][1] - p[1][1]; }
        const L = Math.hypot(fx, fz) || 1;
        dirs.push(Math.atan2(fx / L, fz / L));
      }
      dirs.sort((a, b) => a - b);
      let groups = 0;
      for (let i = 0; i < dirs.length; i++) {
        if (i === 0) { groups++; continue; }
        let d = Math.abs(dirs[i] - dirs[i - 1]);
        if (d > Math.PI) d = Math.PI * 2 - d;
        if (d > 0.44) groups++;
      }
      if (groups <= 2) { splitOnly++; continue; }        // two halves of one road, not a junction
      const J = { id: juncs.length, x: c.x / c.n, z: c.z / c.n, r: c.w / 2 + 3.2, occ: -1, occT: 0, claim: -1, claimT: 0, mid: false };
      juncs.push(J);
      for (const e of c.ends) edges[e.e].endJ[e.end] = J;
    }
    NET.splitOnly = splitOnly;

    // mid-edge crossings: two edges that cross without sharing a node
    for (let ei = 0; ei < edges.length; ei++) {
      const A = edges[ei];
      for (let i = 0; i < A.p.length - 1; i++) {
        const ax = A.p[i][0], az = A.p[i][1], bx = A.p[i + 1][0], bz = A.p[i + 1][1];
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        for (const it of gridQuery(segGrid, mx, mz, CELL, CELL)) {
          if (it.e <= ei) continue;
          const B = edges[it.e];
          const cx = B.p[it.i][0], cz = B.p[it.i][1], dx = B.p[it.i + 1][0], dz = B.p[it.i + 1][1];
          const r1x = bx - ax, r1z = bz - az, r2x = dx - cx, r2z = dz - cz;
          const den = r1x * r2z - r1z * r2x;
          if (Math.abs(den) < 1e-6) continue;
          const t = ((cx - ax) * r2z - (cz - az) * r2x) / den;
          const u = ((cx - ax) * r1z - (cz - az) * r1x) / den;
          if (t < 0.02 || t > 0.98 || u < 0.02 || u > 0.98) continue;
          const jx = ax + r1x * t, jz = az + r1z * t;
          let dup = null;
          for (const J of juncs) if (Math.hypot(J.x - jx, J.z - jz) < 9) { dup = J; break; }
          const J = dup || { id: juncs.length, x: jx, z: jz, r: Math.max(A.w, B.w) / 2 + 3.0, occ: -1, occT: 0, claim: -1, claimT: 0, q: [], mid: true };
          if (!dup) juncs.push(J);
          const sa = A.cum[i] + t * (A.cum[i + 1] - A.cum[i]);
          const sb = B.cum[it.i] + u * (B.cum[it.i + 1] - B.cum[it.i]);
          if (!A.midJ.some((m) => m.J === J)) A.midJ.push({ s: sa, J });
          if (!B.midJ.some((m) => m.J === J)) B.midJ.push({ s: sb, J });
        }
      }
    }
    for (const E of edges) E.midJ.sort((a, b) => a.s - b.s);

    const jGrid = new Map();
    for (const J of juncs) {
      const k = Math.floor(J.x / JCELL) + ',' + Math.floor(J.z / JCELL);
      let a = jGrid.get(k); if (!a) jGrid.set(k, a = []); a.push(J);
    }
    NET.juncs = juncs;
    NET.jGrid = jGrid;
    buildProps();
    NET.buildMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    return true;
  }

  // ================================================================ street furniture
  // The things that say which city this is: a tea stall with its charcoal stove and its
  // two buckets, a donkey cart of water, a kiosk, a plastic chair with someone in it, a
  // pot of foul on a table. From the street-life notes: charcoal and separate water for
  // washing, three short chairs and a tray of small glasses, drums welded into one barrel.
  //
  // They stand on the pavement, never on the carriageway: offset w/2 + 0.45 to w/2 + 1.75
  // from the centreline, so the road is untouched by construction and gapAt still proves it.
  const PROP_Y = 0.14;            // pavement top, from world.js: pavement(..., 0.14, ...)
  const PROP_IN = 0.80, PROP_OUT = 1.75;
  const PROP_FAR = 150;
  const PROP_LOD_M = 45;          // past this a prop is drawn as its silhouette only

  function teaStallParts() {
    return [
      P_BOX(1.00, 0.06, 0.55, 0x8a6a45, 0, 0.72, 0),          // table top
      P_BOX(0.06, 0.70, 0.06, 0x6b5236, -0.44, 0.36, -0.22),
      P_BOX(0.06, 0.70, 0.06, 0x6b5236, 0.44, 0.36, -0.22),
      P_BOX(0.06, 0.70, 0.06, 0x6b5236, -0.44, 0.36, 0.22),
      P_BOX(0.06, 0.70, 0.06, 0x6b5236, 0.44, 0.36, 0.22),
      P_CYL(0.035, 0.035, 0.10, 6, 0xd9d2c0, -0.24, 0.80, 0),  // glasses on a tray
      P_CYL(0.035, 0.035, 0.10, 6, 0xd9d2c0, -0.10, 0.80, 0.05),
      P_CYL(0.035, 0.035, 0.10, 6, 0xd9d2c0, 0.04, 0.80, -0.04),
      P_CYL(0.22, 0.22, 0.34, 10, 0x2e2a26, 0.62, 0.17, 0.10), // charcoal stove
      P_CYL(0.14, 0.14, 0.16, 10, 0x6e6a60, 0.56, 0.42, 0.02), // pot
      P_CYL(0.13, 0.13, 0.15, 10, 0x6e6a60, 0.70, 0.42, 0.18),
      P_CYL(0.14, 0.14, 0.30, 10, 0x3f6e8a, -0.68, 0.15, 0.24),// clean water bucket
      P_CYL(0.14, 0.14, 0.30, 10, 0x5a6a52, -0.68, 0.15, -0.10),// washing bucket
      P_BOX(0.36, 0.40, 0.36, 0x9a5a3a, -0.30, 0.20, 0.72),    // short chair
      P_BOX(0.36, 0.40, 0.36, 0x9a5a3a, 0.26, 0.20, 0.72),
      // the awning: a stall is found from the far end of the street by its shade, not by
      // its table. Thin poles and a cloth roof keep the footprint on the pavement.
      P_CYL(0.035, 0.035, 2.30, 6, 0x6b5236, -0.62, 1.15, 0.62),
      P_CYL(0.035, 0.035, 2.30, 6, 0x6b5236, 0.62, 1.15, 0.62),
      P_BOX(1.55, 0.05, 1.45, 0x4a6b52, 0, 2.28, 0.28, 0, 0, -0.05),
    ];
  }

  function waterCartParts() {
    return [
      P_BOX(1.30, 0.10, 2.10, 0x6b5236, 0, 0.55, 0),           // bed
      P_CYL(0.30, 0.30, 1.05, 12, 0x8a8378, -0.30, 0.86, 0, 0, 0, Math.PI / 2),
      P_CYL(0.30, 0.30, 1.05, 12, 0x8a8378, 0.34, 0.86, 0, 0, 0, Math.PI / 2),
      P_CYL(0.34, 0.34, 0.08, 12, 0x4a3524, -0.68, 0.34, -0.30, 0, 0, Math.PI / 2),
      P_CYL(0.34, 0.34, 0.08, 12, 0x4a3524, 0.68, 0.34, -0.30, 0, 0, Math.PI / 2),
      P_BOX(0.08, 0.08, 1.30, 0x6b5236, -0.52, 0.62, 1.10),    // shafts
      P_BOX(0.08, 0.08, 1.30, 0x6b5236, 0.52, 0.62, 1.10),
    ];
  }

  function kioskParts() {
    return [
      P_BOX(1.70, 2.10, 1.10, 0x7a5f3f, 0, 1.05, 0),
      P_BOX(1.20, 0.80, 0.06, 0x2a2a2e, 0, 1.45, 0.56),        // window
      P_BOX(1.86, 0.10, 1.26, 0x4a3a28, 0, 2.14, 0),           // roof lip
      P_BOX(1.20, 0.10, 0.30, 0x8a6a45, 0, 1.00, 0.66),        // counter shelf
    ];
  }

  function chairPersonParts() {
    return [
      P_BOX(0.44, 0.05, 0.44, 0xd8d2c6, 0, 0.44, 0),
      P_BOX(0.44, 0.46, 0.05, 0xd8d2c6, 0, 0.68, -0.20),
      P_BOX(0.05, 0.44, 0.05, 0x9a9488, -0.18, 0.22, -0.18),
      P_BOX(0.05, 0.44, 0.05, 0x9a9488, 0.18, 0.22, -0.18),
      P_BOX(0.05, 0.44, 0.05, 0x9a9488, -0.18, 0.22, 0.18),
      P_BOX(0.05, 0.44, 0.05, 0x9a9488, 0.18, 0.22, 0.18),
      P_BOX(0.38, 0.56, 0.24, 0xe6e0d4, 0, 0.74, 0),           // someone sitting
      P_BOX(0.10, 0.42, 0.10, 0x4a5568, -0.24, 0.70, 0.10),
      P_BOX(0.10, 0.42, 0.10, 0x4a5568, 0.24, 0.70, 0.10),
      P_CYL(0.11, 0.11, 0.11, 6, 0x8a6a4e, 0, 1.10, 0),
    ];
  }

  function foodStandParts() {
    return [
      P_BOX(0.90, 0.06, 0.60, 0x9a8a6a, 0, 0.70, 0),
      P_BOX(0.06, 0.68, 0.06, 0x6b5236, -0.40, 0.35, -0.24),
      P_BOX(0.06, 0.68, 0.06, 0x6b5236, 0.40, 0.35, -0.24),
      P_BOX(0.06, 0.68, 0.06, 0x6b5236, -0.40, 0.35, 0.24),
      P_BOX(0.06, 0.68, 0.06, 0x6b5236, 0.40, 0.35, 0.24),
      P_CYL(0.24, 0.24, 0.30, 12, 0x4a4a44, 0, 0.88, 0),       // the pot
      P_CYL(0.26, 0.26, 0.04, 12, 0x6a6a62, 0, 1.05, 0),       // lid
      P_BOX(0.40, 0.06, 0.28, 0xd8d2c6, 0.55, 0.74, 0),        // tray of bread
    ];
  }

  // What is left of a prop at 45 m: the awning and the mass under it. The tea stall is
  // 18 parts and the chair is 11; neither of those reads at that distance, but the
  // silhouette does, and the silhouette is two boxes.
  function teaFarParts() {
    return [
      P_BOX(1.00, 0.75, 0.90, 0x8a6a45, 0, 0.38, 0),
      P_BOX(1.55, 0.05, 1.45, 0x4a6b52, 0, 2.28, 0.28),
    ];
  }
  function waterFarParts() { return [P_BOX(1.30, 1.00, 2.10, 0x8a8378, 0, 0.60, 0)]; }
  function kioskFarParts() { return [P_BOX(1.70, 2.10, 1.10, 0x7a5f3f, 0, 1.05, 0)]; }
  function chairFarParts() { return [P_BOX(0.44, 1.10, 0.44, 0xd8d2c6, 0, 0.55, 0)]; }
  function foodFarParts() { return [P_BOX(0.90, 0.95, 0.60, 0x9a8a6a, 0, 0.48, 0)]; }

  const PROPS = [
    { id: 'tea', cap: 150, scale: 1.15, parts: teaStallParts, far: teaFarParts, cols: [0x9a5a3a, 0x8a6a45, 0xa8683f] },
    { id: 'water', cap: 50, scale: 1.10, parts: waterCartParts, far: waterFarParts, cols: [0x8a8378, 0x7a746a] },
    { id: 'kiosk', cap: 70, scale: 1.05, parts: kioskParts, far: kioskFarParts, cols: [0x7a5f3f, 0x6a5334, 0x8a6a45] },
    { id: 'chair', cap: 130, scale: 1.10, parts: chairPersonParts, far: chairFarParts, cols: [0xd8d2c6, 0xc9b394, 0xe6e0d4] },
    { id: 'food', cap: 80, scale: 1.15, parts: foodStandParts, far: foodFarParts, cols: [0x9a8a6a, 0x8a7a5a] },
  ];
  const propMesh = {}, propMeshFar = {}, propSpots = [];
  let propReady = false;

  function hashAt(a, b) {
    let h = (a * 73856093) ^ (b * 19349663);
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // where the street furniture goes: along the pavements of the resident tiles, spaced
  // out, deterministic from the tile and the edge so it does not move between visits
  // how wide a kind really is, from its own geometry: a prop is placed by its inner edge,
  // not by its centre, so nothing can hang over the carriageway
  const propHalf = {};
  function measureProps() {
    for (const k of PROPS) {
      const g = partsGeo(k.parts());
      g.computeBoundingBox();
      const bb = g.boundingBox;
      const hx = Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x)) * k.scale;
      const hz = Math.max(Math.abs(bb.min.z), Math.abs(bb.max.z)) * k.scale;
      // a cart is 2.3 m long and the pavement is 2.1 m deep, so the long axis has to run
      // along the street; the short one is what has to fit between kerb and facade
      propHalf[k.id] = { long: hx >= hz ? 'x' : 'z', across: Math.min(hx, hz), along: Math.max(hx, hz) };
      if (g.dispose) g.dispose();
    }
  }

  function buildProps() {
    measureProps();
    propSpots.length = 0;
    const used = { tea: 0, water: 0, kiosk: 0, chair: 0, food: 0 };
    for (let ei = 0; ei < NET.edges.length; ei++) {
      const E = NET.edges[ei];
      if (E.w < 6) continue;
      // both pavements, or the street reads as one wall of life and one bare kerb
      for (let d = 8; d < E.len; d += 20) {
        const pt = edgePoint(E, d);
        let nearJ = false;
        for (const J of gridQuery(NET.jGrid, pt.x, pt.z, JCELL, 40)) {
          if (Math.hypot(pt.x - J.x, pt.z - J.z) < J.r + 2.5) { nearJ = true; break; }
        }
        if (nearJ) continue;
        // two pavements only where there is room for both: on a 7 m street the props
        // themselves start eating the carriageway
        const sides = E.w >= 8.5 ? [1, -1] : [hashAt(ei + 3, (d / 20) | 0) < 0.5 ? 1 : -1];
        for (const side of sides) {
          const salt = side > 0 ? 0 : 5;
          if (hashAt(ei + 21 + salt, (d / 20) | 0) > 0.86) continue;   // a few gaps, not a queue
          const r = hashAt(ei + 7 + salt, (d / 20) | 0);
          const kind = r < 0.34 ? 'tea' : r < 0.5 ? 'chair' : r < 0.68 ? 'food' : r < 0.86 ? 'kiosk' : 'water';
          const meas = propHalf[kind] || { long: 'z', across: 0.6, along: 0.6 };
          const half = meas.across;
          // keep the far edge on the pavement too: 2.1 m of walk from kerb to facade
          const gapKerb = Math.max(0.12, Math.min(0.45, 1.92 - 2 * half));
          const off = E.w / 2 + gapKerb + half;
          const x = pt.x - pt.dz * off * side;
          const z = pt.z + pt.dx * off * side;
          const yaw = meas.long === 'z'
            ? Math.atan2(pt.dx, pt.dz) + (side > 0 ? 0 : Math.PI)
            : Math.atan2(-pt.dz, pt.dx) + (side > 0 ? 0 : Math.PI);
          propSpots.push({ kind, x, z, yaw, side, w: E.w, off, half, gapKerb });
          used[kind]++;
        }
      }
    }
    propReady = true;
  }

  function initProps() {
    buildProps();
    for (const k of PROPS) {
      const geo = partsGeo(k.parts());
      const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), k.cap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = true;
      m.count = 0;
      m.name = 'props-' + k.id;
      scene.add(m);
      propMesh[k.id] = m;
      const fm = new THREE.InstancedMesh(partsGeo(k.far()), new THREE.MeshLambertMaterial({ vertexColors: true }), k.cap);
      fm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      fm.frustumCulled = false;
      fm.castShadow = true;
      fm.count = 0;
      fm.name = 'props-far-' + k.id;
      scene.add(fm);
      propMeshFar[k.id] = fm;
    }
    drawProps(true);
  }

  function drawProps(force) {
    if (!propReady) return;
    const px = car.pos.x, pz = car.pos.y;
    const n = { tea: 0, water: 0, kiosk: 0, chair: 0, food: 0 };
    const nf = { tea: 0, water: 0, kiosk: 0, chair: 0, food: 0 };
    const night = nightFactor();
    for (const sp of propSpots) {
      const d = Math.hypot(sp.x - px, sp.z - pz);
      if (d > PROP_FAR) continue;
      if (night > 0.5 && sp.kind === 'water') continue;      // the cart is home for the night
      const far = d > PROP_LOD_M;
      const m = far ? propMeshFar[sp.kind] : propMesh[sp.kind];
      if (!m) continue;
      const i = far ? nf[sp.kind]++ : n[sp.kind]++;
      if (i >= m.instanceMatrix.count) continue;
      _te.set(0, sp.yaw, 0);
      _tq.setFromEuler(_te);
      _tp.set(sp.x, PROP_Y, sp.z);
      const k2 = (PROPS.find((k) => k.id === sp.kind) || {}).scale || 1;
      _tsc.set(k2, k2, k2);
      _tm.compose(_tp, _tq, _tsc);
      m.setMatrixAt(i, _tm);
      if (force) m.setColorAt(i, _col.set(PROPS.find((k) => k.id === sp.kind).cols[i % 3]));
    }
    // evening: the stools around the tea come out and the stall gets busy
    if (night > 0.5) {
      const cm = propMesh.chair, cfar = propMeshFar.chair;
      for (const sp of propSpots) {
        if (sp.kind !== 'tea') continue;
        const d = Math.hypot(sp.x - px, sp.z - pz);
        if (d > 60) continue;
        const far = d > PROP_LOD_M;
        const m = far ? cfar : cm;
        if (!m) continue;
        const key = far ? nf : n;
        for (const [ox, oz] of [[0.55, -0.62], [-0.5, 0.68]]) {
          if (key.chair >= m.instanceMatrix.count) break;
          _te.set(0, sp.yaw + Math.PI, 0);
          _tq.setFromEuler(_te);
          _tp.set(sp.x + ox, PROP_Y, sp.z + oz);
          _tsc.set(1.1, 1.1, 1.1);
          _tm.compose(_tp, _tq, _tsc);
          m.setMatrixAt(key.chair, _tm);
          if (force) m.setColorAt(key.chair, _col.set(0xd8d2c6));
          key.chair++;
        }
      }
    }
    for (const k of PROPS) {
      for (const [m, c] of [[propMesh[k.id], n[k.id]], [propMeshFar[k.id], nf[k.id]]]) {
        if (!m) continue;
        m.count = c;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
  }

  // ================================================================ traffic pool
  const cars = [];
  const KINDS = [
    { id: 'sedan', n: 18, half: 2.05, accel: 2.6, brake: 7.0, vmax: 1.0 },
    { id: 'minibus', n: 8, half: 3.20, accel: 1.9, brake: 6.0, vmax: 0.92 },
    { id: 'pickup', n: 8, half: 2.20, accel: 2.4, brake: 6.8, vmax: 1.02 },
  ];
  const KIND_BY_ID = {};
  for (const k of KINDS) KIND_BY_ID[k.id] = k;
  const TRAFFIC_N = KINDS.reduce((a, k) => a + k.n, 0);

  const VISIBLE_M = 165;      // beyond this a car is not drawn at all
  const RESEAT_M = 200;       // beyond this it is put back into the street around the player

  const _tm = new THREE.Matrix4(), _tq = new THREE.Quaternion(), _te = new THREE.Euler();
  const _tp = new THREE.Vector3(), _tsc = new THREE.Vector3(1, 1, 1);
  const _col = new THREE.Color();

  const CLASS_V = {
    motorway: 16, trunk: 15, primary: 13.5, secondary: 11.5, tertiary: 10,
    residential: 8.2, service: 5.4, other: 7,
  };

  // minibus: 15-25 riders, so a 6.4 m box on a light chassis. Body white or silver;
  // the route colour is on the glass, never on the paint.
  function minibusParts(body) {
    return [
      P_BOX(2.00, 0.95, 6.40, body, 0, 0.66, 0),
      P_BOX(2.04, 0.90, 6.10, body, 0, 1.58, -0.10),
      P_BOX(1.99, 0.56, 5.70, GLASS, 0, 1.62, -0.10),
      P_BOX(1.86, 0.72, 0.06, GLASS, 0, 1.60, 3.03),
      P_BOX(1.90, 0.60, 0.06, GLASS, 0, 1.62, -3.20),
      P_BOX(2.02, 0.10, 6.20, body, 0, 2.14, -0.10),
      P_BOX(1.90, 0.14, 6.00, 0xd9d5cc, 0, 2.24, -0.10),
      P_BOX(2.06, 0.12, 6.30, CHROME, 0, 1.02, 0),
      P_BOX(2.02, 0.16, 0.14, CHROME, 0, 0.44, 3.14),
      P_BOX(2.02, 0.16, 0.14, CHROME, 0, 0.44, -3.22),
      P_BOX(0.24, 0.14, 0.06, LAMPC, -0.70, 0.78, 3.16),
      P_BOX(0.24, 0.14, 0.06, LAMPC, 0.70, 0.78, 3.16),
      P_BOX(0.20, 0.12, 0.06, 0xcc3322, -0.70, 0.84, -3.24),
      P_BOX(0.20, 0.12, 0.06, 0xcc3322, 0.70, 0.84, -3.24),
      P_BOX(0.05, 1.34, 0.92, DARKP, 1.02, 1.08, 0.62),
      ...wheel(0.40, 0.24, body, -0.90, 2.10),
      ...wheel(0.40, 0.24, body, 0.90, 2.10),
      ...wheel(0.40, 0.24, body, -0.90, -2.10),
      ...wheel(0.40, 0.24, body, 0.90, -2.10),
    ];
  }
  // the route sticker: front and rear glass, white so the instance colour is the colour
  function stickerParts() {
    return [
      P_BOX(0.92, 0.30, 0.02, 0xffffff, 0, 1.62, -3.235),
      P_BOX(0.92, 0.30, 0.02, 0xffffff, 0, 1.60, 3.075),
    ];
  }

  const meshes = { sedan: null, minibus: null, pickup: null };
  let stickerMesh = null;
  const kindCars = { sedan: [], minibus: [], pickup: [] };

  const SEDAN_COLS = [0xe8e2d4, 0x9a3b32, 0x2f4c6a, 0xd8c9a0, 0x3f4a3f, 0x8c8f92, 0xb0762f, 0x6a4a3a];
  const BUS_COLS = [0xf2efe6, 0xe6e3da, 0xdcd9d0];          // white / silver, colour is on the glass
  const PICK_COLS = [0xdedad0, 0x8a6a45, 0x3a4a5a, 0xa8a49a];
  // route colours per locality, documented: blue Bahri, green Omdurman, yellow Khartoum
  const ROUTE_COLS = [0x2f6fd0, 0x2f8a4a, 0xe0b420];

  function initTraffic() {
    buildNetwork();
    for (const k of KINDS) {
      let geo;
      if (k.id === 'sedan') geo = partsGeo(sedanParts(0xffffff, false));
      else if (k.id === 'minibus') geo = partsGeo(minibusParts(0xffffff));
      else geo = partsGeo(pickupParts(0xffffff));
      const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), k.n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = true;
      m.count = 0;
      m.name = 'traffic-' + k.id;
      scene.add(m);
      meshes[k.id] = m;
    }
    const sg = new THREE.InstancedMesh(partsGeo(stickerParts()), new THREE.MeshLambertMaterial({ vertexColors: true }), KIND_BY_ID.minibus.n);
    sg.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    sg.frustumCulled = false;
    sg.count = 0;
    sg.name = 'traffic-sticker';
    scene.add(sg);
    stickerMesh = sg;

    let idx = 0;
    for (const k of KINDS) {
      for (let i = 0; i < k.n; i++) {
        let color;
        if (k.id === 'sedan') color = new THREE.Color(SEDAN_COLS[idx % SEDAN_COLS.length]);
        else if (k.id === 'minibus') color = new THREE.Color(BUS_COLS[i % BUS_COLS.length]);
        else color = new THREE.Color(PICK_COLS[i % PICK_COLS.length]);
        const c = {
          idx, kind: k.id, K: k, color,
          route: k.id === 'minibus' ? new THREE.Color(ROUTE_COLS[i % ROUTE_COLS.length]) : null,
          e: -1, s: 0, dir: 1, v: 0, vT: 0, base: 8, lane: 2.4, sw: 0, swT: 0, yaw: 0,
          px: 0, pz: 0, fx: 0, fz: 1, rx: -1, rz: 0, vis: false,
          hornT: -99, yieldT: 0, uturnT: 0, stuckT: 0, half: k.half, pinned: false, dbl: 0,
        };
        cars.push(c);
        kindCars[k.id].push(c);
        idx++;
      }
    }
    seatAll(true);
    for (const k of KINDS) {
      const arr = kindCars[k.id];
      for (let i = 0; i < arr.length; i++) {
        meshes[k.id].setColorAt(i, arr[i].color);
      }
      if (meshes[k.id].instanceColor) meshes[k.id].instanceColor.needsUpdate = true;
    }
    for (let i = 0; i < kindCars.minibus.length; i++) {
      stickerMesh.setColorAt(i, kindCars.minibus[i].route);
    }
    if (stickerMesh.instanceColor) stickerMesh.instanceColor.needsUpdate = true;
    initProps();          // main.js only calls initTraffic/initPeds/initDust, so the street
                          // furniture is built here rather than needing a fourth call
  }

  // Put a car somewhere on the network around the player. `aheadOnly` prefers road in
  // front of the player, so traffic arrives rather than only being overtaken.
  function seat(c, aheadOnly) {
    const E = NET.edges;
    if (!E.length) { c.e = -1; return; }
    const px = car.pos.x, pz = car.pos.y;
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const segs = segsNear(px, pz, 170);
    if (!segs.length) { c.e = -1; return; }
    // Score a fixed number of candidate spots around the player and take the best. A
    // ring plus a rejection loop failed here: the samples cluster on the roads the
    // player is already on, the ring never satisfied its clearance, and every car fell
    // through to a far random spot and was re-seated again the next frame.
    let best = null, bestS = 0, bestE = -1, bestScore = -1e9, bestD = 0;
    const want = aheadOnly ? 2.2 : 0.6;
    for (let k = 0; k < 60; k++) {
      const { E: cand, idx: ci, s: cs, q } = spotOn(segs[(Math.random() * segs.length) | 0], px, pz, 150);
      const dd = Math.hypot(q.x - px, q.z - pz);
      if (dd > 158 || dd < 18) continue;
      const ahead = ((q.x - px) * fx + (q.z - pz) * fz) / (dd || 1);
      const clear = clearance(q.x, q.z, 40);            // distance to the nearest other car
      if (clear < 6) continue;                          // never on top of traffic
      const score = ahead * want - Math.abs(dd - 95) / 90 + Math.min(clear, 30) / 18;
      if (score > bestScore) { bestScore = score; best = cand; bestS = cs; bestE = ci; bestD = dd; }
    }
    if (!best) {
      // the street around the player is full: take the clearest spot there is
      seatFallbacks++;
      for (let k = 0; k < 40; k++) {
        const { E: cand, idx: ci, s: cs, q } = spotOn(segs[(Math.random() * segs.length) | 0], px, pz, 150);
        const dd = Math.hypot(q.x - px, q.z - pz);
        if (dd > 165) continue;
        const clear = clearance(q.x, q.z, 40);
        if (clear < 4) continue;
        best = cand; bestS = cs; bestE = ci; bestD = dd;
        if (clear > 10) break;
      }
    }
    if (!best) { c.e = -1; return; }
    if (bestE < 0 || E[bestE] !== best) indexMiss++;
    c.e = bestE >= 0 ? bestE : E.indexOf(best);
    c.s = bestS;
    c.dir = Math.random() < 0.5 ? 1 : -1;
    c.v = (CLASS_V[best.c] || 7) * rand(0.5, 0.9);
    c.vT = c.v;
    c.base = (CLASS_V[best.c] || 7) * rand(0.86, 1.14);
    const w = best.w;
    c.lane = clamp(w * 0.29, 1.9, 3.2);
    c.laneT = c.lane;
    c.sw = 0; c.swT = 0;
    c.uturnT = 0; c.stuckT = 0; c.waitJoin = 0;
    updateCarPos(c);
    c.yaw = Math.atan2(c.fx, c.fz);
    seats++;
    if (Math.hypot(c.px - px, c.pz - pz) > 200) farSeats++;
  }

  function clearance(x, z, rad) {
    let best = rad;
    for (const o of cars) {
      if (o.e < 0) continue;
      const d = Math.hypot(o.px - x, o.pz - z);
      if (d < best) best = d;
    }
    return best;
  }

  function crowded(x, z, rad) {
    for (const o of cars) {
      if (o.e < 0) continue;
      if (Math.hypot(o.px - x, o.pz - z) < rad) return true;
    }
    return false;
  }

  function seatAll(initial) {
    for (const c of cars) seat(c, !initial);
  }

  function updateCarPos(c) {
    const E = NET.edges[c.e];
    if (!E) { c.px = 1e9; c.pz = 1e9; return; }
    c.lane += (c.laneT - c.lane) * 0.25;
    const pt = edgePoint(E, c.s);
    const dx = pt.dx * c.dir, dz = pt.dz * c.dir;
    const off = c.lane + c.sw;
    c.px = pt.x - dz * off;
    c.pz = pt.z + dx * off;
    c.fx = dx; c.fz = dz;
    c.rx = -dz; c.rz = dx;
    const want = Math.atan2(dx, dz);
    if (c.yaw === 0 && c.v === 0) c.yaw = want;
    let d = want - c.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    c.yaw += d * 0.35;
  }

  // where the road ahead bends: sample the edge, then the chosen continuation
  function curveSpeed(c, look) {
    const E = NET.edges[c.e];
    if (!E) return 99;
    const a = edgePoint(E, c.s);
    const s2 = c.s + c.dir * look;
    let b;
    if (s2 < 0 || s2 > E.len) {
      const list = E.cont[c.dir > 0 ? 1 : 0];
      const k = list[0];
      if (k) {
        const T = NET.edges[k.e];
        const over = Math.abs(s2) - E.len;
        b = edgePoint(T, k.s + (k.dir > 0 ? over : -over));
        const dot = (a.dx * c.dir) * (b.dx * k.dir) + (a.dz * c.dir) * (b.dz * k.dir);
        if (dot < 0.75) return 5.5;
        return 99;
      }
      return 8;
    }
    b = edgePoint(E, s2);
    const dot = (a.dx * b.dx + a.dz * b.dz);
    if (dot < 0.6) return 5.0;
    if (dot < 0.85) return 7.5;
    return 99;
  }

  function junctionAhead(c) {
    const E = NET.edges[c.e];
    if (!E) return null;
    let best = null, bestD = 1e9;
    for (const J of gridQuery(NET.jGrid, c.px, c.pz, JCELL, 60)) {
      const dx = J.x - c.px, dz = J.z - c.pz;
      const dist = Math.hypot(dx, dz);
      if (dist > 34 + J.r) continue;
      if (dx * c.fx + dz * c.fz < -2) continue;          // behind me
      const d = dist - J.r;
      if (d < bestD) { bestD = d; best = J; }
    }
    return best ? { J: best, d: bestD } : null;
  }

  let clock = 0;

  function stepTraffic(dt) {
    if (!cars.length) return;
    if (buildNetwork()) {
      // the tile set changed under the cars: put every one of them back on the map
      for (const c of cars) if (!NET.edges[c.e]) seat(c, false);
    }
    clock += dt;
    const px = car.pos.x, pz = car.pos.y;

    // the player's own motion, so a car can tell "in front of me" from "cutting me off"
    const pvx = (px - playerPrev.x) / Math.max(dt, 1e-3);
    const pvz = (pz - playerPrev.z) / Math.max(dt, 1e-3);
    playerPrev.x = px; playerPrev.z = pz;
    const playerSpeed = Math.hypot(pvx, pvz);

    // Junction work is done for every junction that has a car near it, not just the ones
    // near the player: a car 200 m away still has to be let through its own junction.
    const near = [], seenJ = new Set();
    for (const c of cars) {
      if (c.e < 0) continue;
      for (const J of gridQuery(NET.jGrid, c.px, c.pz, JCELL, 60)) {
        if (seenJ.has(J.id)) continue;
        seenJ.add(J.id);
        near.push(J);
      }
    }
    for (const J of near) {
      J.occ = -1;
      if (J.claim >= 0 && clock - J.claimT > 6) J.claim = -1;      // stale claim
    }
    for (const J of NET.juncs) {
      if (J.occ >= 0 && clock - J.occT > 2) J.occ = -1;            // nobody has been in it for 2 s
    }

    for (const c of cars) {
      for (const J of near) {
        if (J.occ < 0 && Math.hypot(c.px - J.x, c.pz - J.z) < J.r) { J.occ = c.idx; J.occT = clock; }
        if (J.claim === c.idx && Math.hypot(c.px - J.x, c.pz - J.z) > J.r + 9) J.claim = -1;
      }
    }
    // Exactly one car is let into each junction per frame, decided here, before any of
    // them moves. Deciding it per car in the movement loop let two cars take the same box
    // in the same frame, which is what the conflicts were.
    for (const J of near) {
      J.go = -1;
      if (J.occ >= 0) continue;
      if (clock - (J.entryT || -99) < 1.6) continue;
      let bestD = 1e9, bestI = -1, bestMoving = 1e9, movingI = -1;
      for (const o of cars) {
        if (o.e < 0) continue;
        const d = Math.hypot(o.px - J.x, o.pz - J.z);
        if (d < J.r || d > J.r + 10) continue;
        if ((J.x - o.px) * o.fx + (J.z - o.pz) * o.fz < -2) continue;   // it is leaving
        if (d < bestD) { bestD = d; bestI = o.idx; }
        if (o.v > 0.5 && d < bestMoving) { bestMoving = d; movingI = o.idx; }
      }
      J.go = movingI >= 0 ? movingI : bestI;    // a car that is actually moving first
    }

    const JOB = readJob();
    if (JOB && JOB.active) {
      // Up to two cars stop near the drop-off and pull in against the kerb. A 7 m street
      // leaves 4.4 m past one of them and the player needs 2.9 m, so there is a way round;
      // narrower than 7 m and it is not parked at all.
      let parked = 0;
      for (const o of cars) if (o.dbl > clock) parked++;
      if (parked < 2) {
        for (const o of cars) {
          if (o.e < 0 || o.dbl > clock || o.v < 0.5) continue;
          if (Math.hypot(o.px - JOB.x, o.pz - JOB.z) > 30) continue;
          const Eo = NET.edges[o.e];
          if (!Eo || Eo.w < 7) continue;
          o.dbl = clock + 5 + Math.random() * 3;
          if (++parked >= 2) break;
        }
      }
    }
    for (const c of cars) {
      if (c.e < 0) { seat(c, false); continue; }
      if (c.pinned) { c.v = 0; c.vT = 0; continue; }
      if (c.dbl > 0) {
        if (clock > c.dbl || Math.hypot(c.px - px, c.pz - pz) > 110) { c.dbl = 0; c.v = 0.4; c.swT = 0; }
        else {
          c.v = 0; c.vT = 0;
          const lim = (NET.edges[c.e] ? NET.edges[c.e].w / 2 : 4) - 1.15;
          c.swT = clamp(lim - c.lane, 0, 1.1);
          c.sw += (c.swT - c.sw) * Math.min(1, 0.12);
          updateCarPos(c);
          c.vis = Math.hypot(c.px - px, c.pz - pz) < VISIBLE_M;
          continue;
        }
      }
      const K = c.K;
      let vT = c.base;

      const cs = curveSpeed(c, 16);
      if (cs < vT) vT = cs;

      // ---- the car in front, in my own lane
      let gap = 1e9, leadV = 0;
      for (const o of cars) {
        if (o === c || o.e < 0) continue;
        const dx = o.px - c.px, dz = o.pz - c.pz;
        const f = dx * c.fx + dz * c.fz;
        if (f <= 0 || f > 46) continue;
        const l = dx * c.rx + dz * c.rz;
        if (Math.abs(l) > 2.2) continue;
        const g = f - (c.half + o.half);
        if (g < gap) { gap = g; leadV = o.v; }
      }

      // ---- the player: brake for him, horn at him, swerve round him
      const pdx = px - c.px, pdz = pz - c.pz;
      const pf = pdx * c.fx + pdz * c.fz;
      const pl = pdx * c.rx + pdz * c.rz;
      let playerGap = 1e9;
      if (pf > -3 && pf < 34 && Math.abs(pl) < 3.1) {
        playerGap = pf - (c.half + 2.2);
        const along = pvx * c.fx + pvz * c.fz;
        if (playerGap < gap) { gap = playerGap; leadV = Math.max(0, along); }
        const closing = c.v - along;
        if (playerGap < 15 && closing > 1.0 && c.v > 0.8) {
          if (clock - c.hornT > 4.5 && hornBudget()) { c.hornT = clock; hornSound(clamp(1 - Math.hypot(pdx, pdz) / 40, 0.15, 1)); horns++; }
        }
        if (playerGap < 10 && closing > 2.2 && c.v > 2.2) {
          // step aside: away from the side the player is on, if the carriageway allows
          const want = pl >= 0 ? -1.75 : 1.75;
          const lim = (NET.edges[c.e].w / 2) - 1.15;
          const tgt = clamp(c.lane + want, -lim, lim) - c.lane;
          if (Math.abs(tgt) > 0.15) { c.swT = tgt; swerves++; }
        }
      }
      if (Math.abs(pf) > 18 || Math.abs(pl) > 6) c.swT = 0;
      c.sw += (c.swT - c.sw) * Math.min(1, dt * 2.2);

      if (gap < 1e8) {
        const want = 5.5 + c.v * 0.42;
        const free = gap - want;
        let t1 = leadV + clamp(free * 0.85, -7, 3.5);
        if (t1 < 0) t1 = 0;
        const brakeCap = Math.sqrt(Math.max(0, 2 * 5.5 * Math.max(0, gap - 1.1)));
        vT = Math.min(vT, t1, brakeCap);
      }

      // ---- junction: the car nearest the box goes, everyone else waits for it
      const ja = junctionAhead(c);
      if (ja) {
        const J = ja.J;
        if (J.go === c.idx && J.occ < 0) {
          vT = Math.min(vT, Math.max(5.0, c.base * 0.9));           // keep the box moving
          if (ja.d < 1.5) J.entryT = clock;
        } else {
          c.yieldT += dt;
          const stopLine = J.r + 1.8;
          if (ja.d > stopLine) vT = Math.min(vT, Math.sqrt(Math.max(0, 2 * 4.2 * (ja.d - stopLine))));
          else vT = Math.min(vT, 1.0);
          if (c.yieldT > 6) vT = Math.min(vT, 3.2);                 // a 6 s wait is a jam, creep
        }
      } else c.yieldT = 0;

      if (c.uturnT > 0) { c.uturnT -= dt; vT = Math.min(vT, 2.2); }

      // ---- integrate
      const brake = K.brake * 1.25;
      if (vT < c.v) c.v = Math.max(vT, c.v - brake * dt);
      else c.v = Math.min(vT, c.v + K.accel * dt);
      if (c.v < 0.02) c.v = 0;
      const ds = c.v * dt;
      c.s += ds * c.dir;

      // ---- end of the edge: continue, or turn round at a dead end
      const E = NET.edges[c.e];
      if (c.dir > 0 && c.s >= E.len) {
        const over = c.s - E.len;
        const k = pickCont(c, E, 1);
        if (k && (joinClear(c, k) || c.waitJoin > 2.5)) { c.e = k.e; c.s = k.s + (k.dir > 0 ? over : -over); c.dir = k.dir; c.waitJoin = 0; c.laneT = clamp(NET.edges[k.e].w * 0.29, 1.9, 3.2); }
        else if (k) { c.s = E.len; c.v = 0; c.waitJoin += dt; }
        else { c.dir = -1; c.s = E.len; c.v = Math.min(c.v, 2.0); c.uturnT = 1.1; }
      } else if (c.dir < 0 && c.s <= 0) {
        const over = -c.s;
        const k = pickCont(c, E, 0);
        if (k && (joinClear(c, k) || c.waitJoin > 2.5)) { c.e = k.e; c.s = k.s + (k.dir > 0 ? over : -over); c.dir = k.dir; c.waitJoin = 0; c.laneT = clamp(NET.edges[k.e].w * 0.29, 1.9, 3.2); }
        else if (k) { c.s = 0; c.v = 0; c.waitJoin += dt; }
        else { c.dir = 1; c.s = 0; c.v = Math.min(c.v, 2.0); c.uturnT = 1.1; }
      }

      updateCarPos(c);
      const d2 = Math.hypot(c.px - px, c.pz - pz);
      c.vis = d2 < VISIBLE_M;
      if (d2 > RESEAT_M && !noReseat) { seat(c, true); reseats++; }
    }
    fillObstacles(px, pz);
    drawTraffic();
    drawProps(false);
  }

  // is the spot I would land on clear of the traffic already there?
  function joinClear(c, k) {
    const T = NET.edges[k.e];
    if (!T) return false;
    const q = edgePoint(T, k.s);
    for (const o of cars) {
      if (o === c || o.e < 0) continue;
      const dx = o.px - q.x, dz = o.pz - q.z;
      const d = Math.hypot(dx, dz);
      if (d > 9) continue;
      if ((dx * q.dx + dz * q.dz) * k.dir > -3.0) return false;   // someone is at the join point
    }
    return true;
  }

  function pickCont(c, E, end) {
    const list = E.cont[end];
    if (!list.length) return null;
    if (list.length === 1) return list[0];
    const r = Math.random();
    if (r < 0.62) return list[0];
    if (r < 0.88) return list[1];
    return list[2] || list[0];
  }

  const playerPrev = { x: car.pos.x, z: car.pos.y };

  // ---- drawing: pack the visible cars to the front of each buffer
  function drawTraffic() {
    for (const k of KINDS) {
      const m = meshes[k.id];
      if (!m) continue;
      const arr = kindCars[k.id];
      let n = 0;
      for (let i = 0; i < arr.length; i++) {
        const c = arr[i];
        if (!c.vis || carHome(c)) continue;
        _te.set(0, c.yaw, 0);
        _tq.setFromEuler(_te);
        _tp.set(c.px, 0, c.pz);
        _tsc.set(1, 1, 1);
        _tm.compose(_tp, _tq, _tsc);
        m.setMatrixAt(n, _tm);
        m.setColorAt(n, c.color);
        n++;
      }
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    if (stickerMesh) {
      let n = 0;
      for (const c of kindCars.minibus) {
        if (!c.vis) continue;
        _te.set(0, c.yaw, 0);
        _tq.setFromEuler(_te);
        _tp.set(c.px, 0, c.pz);
        _tsc.set(1, 1, 1);
        _tm.compose(_tp, _tq, _tsc);
        stickerMesh.setMatrixAt(n, _tm);
        stickerMesh.setColorAt(n, c.route);
        n++;
      }
      stickerMesh.count = n;
      stickerMesh.instanceMatrix.needsUpdate = true;
      if (stickerMesh.instanceColor) stickerMesh.instanceColor.needsUpdate = true;
    }
  }

  // ================================================================ solid for the player
  // js/vehicle.js keeps one array of {x, z, r} circles that stepCar tests against. Street
  // life clears and refills it every frame, as its owner asked: no reference is kept
  // between frames, so a reallocated list is never a stale one. Each car becomes a line
  // of circles down its own length — one circle per car would let the player drive
  // through the middle of a 6.4 m minibus.
  // What a running job asks of the street. Read through missions.current(), the published
  // surface, four times a second: it is a snapshot, not a live object. A harness override
  // lets a test drive the same code path without a mission.
  let job = null, jobAt = -99, jobOverride = null;
  function readJob() {
    if (jobOverride) { job = jobOverride; return job; }
    if (clock - jobAt < 0.25) return job;
    jobAt = clock;
    try {
      const c = MISSIONS.current ? MISSIONS.current() : null;
      job = c && c.active && c.next
        ? { active: true, x: c.next.x, z: c.next.z, timed: !!c.timed, timeLeft: c.timeLeft || 0, timeLimit: c.timeLimit || 0 }
        : null;
    } catch (e) { job = null; }
    return job;
  }

  const OBST_R = 1.1, OBST_RANGE = 70;
  function fillObstacles(px, pz) {
    obstacles.length = 0;
    for (const c of cars) {
      if (c.e < 0 || carHome(c)) continue;
      const dx = c.px - px, dz = c.pz - pz;
      if (dx > OBST_RANGE || dx < -OBST_RANGE || dz > OBST_RANGE || dz < -OBST_RANGE) continue;
      const span = Math.max(0, c.half - OBST_R);
      const n = Math.max(1, Math.ceil(span / (OBST_R * 0.9)));
      for (let i = 0; i <= n; i++) {
        const o = n === 0 ? 0 : -span + (2 * span * i) / n;
        obstacles.push({ x: c.px + c.fx * o, z: c.pz + c.fz * o, r: OBST_R });
      }
    }
  }

  // ================================================================ horn
  // A two-tone horn, made here because the engine/tyre audio belongs to js/audio.js.
  // One context, created on the first horn after the player pressed start.
  let actx = null, lastHorn = -99;
  function hornBudget() {
    if (clock - lastHorn < 0.9) return false;
    lastHorn = clock;
    return true;
  }
  function hornSound(vol) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!actx) actx = new AC();
      if (actx.state === 'suspended') actx.resume();
      const t = actx.currentTime;
      const g = actx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.075 * vol, t + 0.02);
      g.gain.setValueAtTime(0.075 * vol, t + 0.22);
      g.gain.linearRampToValueAtTime(0, t + 0.34);
      g.connect(actx.destination);
      for (const f of [415, 523]) {
        const o = actx.createOscillator();
        o.type = 'square';
        o.frequency.setValueAtTime(f, t);
        o.connect(g);
        o.start(t);
        o.stop(t + 0.36);
      }
    } catch (e) { /* audio is a bonus, never a failure */ }
  }

  // ================================================================ pedestrians
  const PED_N = 40;
  const peds = [];
  let pedMesh = null, trayMesh = null;

  function pedParts() {
    const shirt = 0xffffff;
    return [
      P_BOX(0.40, 0.62, 0.24, shirt, 0, 1.16, 0),
      P_BOX(0.30, 0.46, 0.22, 0x4a5568, 0, 0.62, 0),
      P_BOX(0.13, 0.50, 0.15, 0x3a3f47, -0.11, 0.26, 0),
      P_BOX(0.13, 0.50, 0.15, 0x3a3f47, 0.11, 0.26, 0),
      P_CYL(0.11, 0.11, 0.11, 6, 0x8a6a4e, 0, 1.56, 0),
      P_BOX(0.08, 0.44, 0.10, shirt, -0.24, 1.16, 0),
      P_BOX(0.08, 0.44, 0.10, shirt, 0.24, 1.16, 0),
    ];
  }

  // the tray of tea someone is carrying through the street: one small mesh, drawn only
  // for the carriers, so the whole street stays one extra draw call
  function trayParts() {
    return [
      P_BOX(0.34, 0.03, 0.26, 0x9a8a6a, 0, 0, 0),
      P_BOX(0.10, 0.10, 0.10, 0xd9d2c0, -0.09, 0.06, 0),
      P_BOX(0.10, 0.10, 0.10, 0xd9d2c0, 0.09, 0.06, 0),
    ];
  }

  function initPeds() {
    const geo = partsGeo(pedParts());
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const m = new THREE.InstancedMesh(geo, mat, PED_N);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    m.name = 'street-peds';
    const cols = [0xe6e0d4, 0x9fb6c8, 0xb5524a, 0x5f7a63, 0xd9c27a, 0x8a6fa0, 0x4a6a8a];
    for (let i = 0; i < PED_N; i++) {
      m.setColorAt(i, new THREE.Color(cols[i % cols.length]));
      // every twelfth person: six walking, two carrying, one crossing where there is no
      // crossing, one kid running, and a pair standing and talking
      const slot = i % 12;
      const role = slot < 6 ? 'walk' : slot < 8 ? 'carry' : slot === 8 ? 'cross' : slot === 9 ? 'kid' : 'group';
      peds.push({
        lane: -1, s: 0, total: 0, dir: 1,
        speed: (role === 'kid' ? 1.9 : role === 'cross' ? 1.15 : 0.9) + (i % 4) * 0.18,
        off0: 0, off: 0, fear: 0, side: i % 2 ? 1 : -1, ph: i * 1.7, vis: false, px: 0, pz: 0,
        role, scale: role === 'kid' ? 0.62 : role === 'group' ? 0.98 : 1,
        tray: role === 'carry', gx: 0, gz: 0, gyaw: 0, crossPh: i * 0.9,
      });
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    pedMesh = m;
    scene.add(m);
    const tm2 = new THREE.InstancedMesh(partsGeo(trayParts()), mat, PED_N);
    tm2.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    tm2.frustumCulled = false;
    tm2.count = 0;
    tm2.name = 'street-trays';
    scene.add(tm2);
    trayMesh = tm2;
    seatPeds(true);
  }

  function seatPeds(initial) {
    const E = NET.edges;
    if (!E.length) return;
    const px = car.pos.x, pz = car.pos.y;
    const segs = segsNear(px, pz, 150);
    let si = -1;
    for (const pd of peds) {
      si++;
      let best = null, bestS = 0, bd = 1e9;
      for (let t = 0; t < 40 && segs.length; t++) {
        const { E: cand, s: cs, q } = spotOn(segs[(Math.random() * segs.length) | 0], px, pz, 140);
        const d = Math.hypot(q.x - px, q.z - pz);
        if (d < 25 || d > 140) continue;
        if (d < bd) { bd = d; best = cand; bestS = cs; }
      }
      if (!best) continue;
      pd.lane = NET.edges.indexOf(best);
      pd.total = best.len;
      pd.s = bestS;
      pd.dir = Math.random() < 0.5 ? 1 : -1;
      pd.off0 = (best.w / 2) + rand(0.85, 1.25);
      pd.off = pd.off0;
      pd.fear = 0;
      if (pd.role === 'group') {
        // the second of the pair stands with the first, facing it, and neither moves
        const mate = peds[si - 1];
        if (mate && mate.role === 'group' && mate.lane >= 0) {
          const Ep = NET.edges[mate.lane];
          const pt = edgePoint(Ep, mate.s);
          pd.lane = mate.lane;
          pd.s = mate.s + 0.85 * mate.dir;
          pd.off0 = mate.off0;
          pd.off = mate.off0;
          pd.speed = 0;
          pd.gx = pt.x - pt.dz * mate.off0 * mate.side + pt.dx * 0.85 * mate.dir;
          pd.gz = pt.z + pt.dx * mate.off0 * mate.side + pt.dz * 0.85 * mate.dir;
          pd.gyaw = Math.atan2(-pt.dx * mate.dir, -pt.dz * mate.dir);
        } else {
          pd.speed = 0;
          const pt = edgePoint(best, pd.s);
          pd.gx = pt.x - pt.dz * pd.off0 * pd.side;
          pd.gz = pt.z + pt.dx * pd.off0 * pd.side;
          pd.gyaw = Math.atan2(-pt.dx, -pt.dz) + rand(-0.4, 0.4);
        }
      }
      if (initial) pd.vis = true;
    }
  }

  function stepPeds(dt, tNow) {
    if (!pedMesh) return;
    const px = car.pos.x, pz = car.pos.y;
    const pfx = Math.sin(car.heading), pfz = Math.cos(car.heading);
    const pSpeed = Math.abs(car.v);
    const night = nightFactor();
    let pi = -1;
    for (const pd of peds) {
      pi++;
      if (pd.lane < 0) { pd.vis = false; continue; }
      const E = NET.edges[pd.lane];
      if (!E) { pd.lane = -1; continue; }
      // after dark the side streets empty: nobody sits out on a 7 m lane
      if (night > 0.5 && (E.w < 9 || pi % 3 === 0)) { pd.vis = false; continue; }
      if (pd.role === 'group') {
        // standing and talking: no movement, and the pair faces each other
        pd.px = pd.gx; pd.pz = pd.gz;
        const dg = Math.hypot(pd.gx - px, pd.gz - pz);
        pd.vis = dg < VISIBLE_M;
        if (dg > RESEAT_M) pd.lane = -1;
        continue;
      }
      pd.s += pd.speed * pd.dir * dt;
      if (pd.s > E.len) pd.s = 0;
      else if (pd.s < 0) pd.s = E.len;
      const pt = edgePoint(E, pd.s);
      const dx = pt.dx * pd.dir, dz = pt.dz * pd.dir;
      let px2 = pt.x - dz * pd.off * pd.side;
      let pz2 = pt.z + dx * pd.off * pd.side;

      // a vehicle coming at the pavement: step back from the kerb, do not stand there
      let scared = 0;
      const vdx = px2 - px, vdz = pz2 - pz;
      const vd = Math.hypot(vdx, vdz);
      if (vd < 7.5 && pSpeed > 1.2 && (vdx * pfx + vdz * pfz) > 0) {
        scared = clamp((7.5 - vd) / 6.5, 0, 1) * clamp(pSpeed / 6, 0.25, 1);
      }
      for (const c of cars) {
        if (!c.vis) continue;
        const cdx = px2 - c.px, cdz = pz2 - c.pz;
        const cd = Math.hypot(cdx, cdz);
        if (cd < 6.5 && c.v > 1.5 && (cdx * c.fx + cdz * c.fz) > 0) {
          scared = Math.max(scared, clamp((6.5 - cd) / 5.5, 0, 1) * 0.8);
        }
      }
      if (scared > pd.fear) pd.fear += Math.min(0.25, scared - pd.fear + 0.05);
      pd.fear = Math.max(0, pd.fear - dt * 0.45);
      const back = pd.fear * 0.9;
      if (pd.role === 'cross') {
        // crossing where there is no crossing: from one kerb to the other and back
        const amp = E.w / 2 + 1.0;
        pd.off = amp * Math.cos(tNow * 0.22 + pd.crossPh);
        pd.side = 1;
        // a car coming: they break for the kerb they are nearest, they do not keep
        // strolling across in front of it
        if (pd.fear > 0.3) pd.off += (pd.off >= 0 ? 1 : -1) * pd.fear * 0.9;
      } else {
        pd.off = Math.min(pd.off0 + back, (E.w / 2) + 2.05);
      }
      const slow = 1 - pd.fear * 0.85;
      pd.s -= pd.speed * pd.dir * dt * (1 - slow);      // the step back is a pause

      const pt2 = edgePoint(E, pd.s);
      const ddx = pt2.dx * pd.dir, ddz = pt2.dz * pd.dir;
      px2 = pt2.x - ddz * pd.off * pd.side;
      pz2 = pt2.z + ddx * pd.off * pd.side;
      pd.px = px2; pd.pz = pz2;
      const d2 = Math.hypot(px2 - px, pz2 - pz);
      pd.vis = d2 < VISIBLE_M;
      if (d2 > RESEAT_M) { pd.lane = -1; }
    }
    // any walker that drifted out of the ring is put back on a pavement near the player
    let need = 0;
    for (const pd of peds) if (pd.lane < 0) need++;
    if (need) {
      const E = NET.edges;
      if (E.length) {
        const segs2 = segsNear(px, pz, 140);
        for (const pd of peds) {
          if (pd.lane >= 0) continue;
          let best = null, bestS = 0, bd = 1e9;
          for (let t = 0; t < 40 && segs2.length; t++) {
            const { E: cand, s: cs, q } = spotOn(segs2[(Math.random() * segs2.length) | 0], px, pz, 130);
            const d = Math.hypot(q.x - px, q.z - pz);
            if (d < 30 || d > 130) continue;
            if (d < bd) { bd = d; best = cand; bestS = cs; }
          }
          if (!best) break;
          pd.lane = E.indexOf(best);
          pd.total = best.len;
          pd.s = bestS;
          pd.dir = Math.random() < 0.5 ? 1 : -1;
          pd.off0 = (best.w / 2) + rand(0.85, 1.25);
          pd.off = pd.off0;
          pd.fear = 0;
          if (pd.role === 'group') {
            // a group reseated here still has to stand somewhere: without this it would
            // keep its old anchor at the origin and never be drawn again
            const pt = edgePoint(best, pd.s);
            pd.speed = 0;
            pd.gx = pt.x - pt.dz * pd.off0 * pd.side;
            pd.gz = pt.z + pt.dx * pd.off0 * pd.side;
            pd.gyaw = Math.atan2(-pt.dx, -pt.dz) + rand(-0.4, 0.4);
          }
        }
      }
    }
    // draw
    let n = 0, nt = 0;
    for (const pd of peds) {
      if (!pd.vis) continue;
      const bob = Math.abs(Math.sin(tNow * 3.1 + pd.ph)) * (pd.role === 'kid' ? 0.10 : 0.06);
      const E = NET.edges[pd.lane];
      const pt = E ? edgePoint(E, pd.s) : { dx: 0, dz: 1 };
      const dx = pt.dx * pd.dir, dz = pt.dz * pd.dir;
      const yaw = pd.role === 'group' ? pd.gyaw
        : Math.atan2(dx, dz) + (pd.fear > 0.3 ? 0.35 * pd.side : 0);
      _te.set(0, yaw, 0);
      _tq.setFromEuler(_te);
      _tp.set(pd.px, bob, pd.pz);
      const sc = pd.scale || 1;
      _tsc.set(sc, sc, sc);
      _tm.compose(_tp, _tq, _tsc);
      pedMesh.setMatrixAt(n, _tm);
      if (pd.tray && trayMesh && nt < trayMesh.instanceMatrix.count) {
        // carried in front at chest height, in the same frame as the body
        _tp.set(pd.px + Math.sin(yaw) * 0.22, 1.02 * sc + bob, pd.pz + Math.cos(yaw) * 0.22);
        _tm.compose(_tp, _tq, _tsc);
        trayMesh.setMatrixAt(nt++, _tm);
      }
      n++;
    }
    pedMesh.count = n;
    pedMesh.instanceMatrix.needsUpdate = true;
    if (trayMesh) {
      trayMesh.count = nt;
      trayMesh.instanceMatrix.needsUpdate = true;
    }
  }

  // ================================================================ dust
  const PUFF_N = 18, MOTE_N = 22;
  const puffs = [], motes = [];
  let puffMesh = null, moteMesh = null, dustReady = false;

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

  // ================================================================ harness
  // Read-only-ish hooks for tools/qa: step the street by hand at a fixed dt, read what
  // every car and walker is doing, and count the failures that matter (bodies passing
  // through each other, junction conflicts, horns).
  let horns = 0, swerves = 0, noReseat = false, seatFallbacks = 0, reseats = 0, seats = 0, farSeats = 0, indexMiss = 0;
  window.__street = {
    info: () => ({
      cars: cars.length, peds: peds.length, edges: NET.edges.length, junctions: NET.juncs.length,
      buildMs: NET.buildMs, kinds: KINDS.map((k) => ({ id: k.id, n: k.n })),
      visible: cars.filter((c) => c.vis).length, horns, swerves, seatFallbacks,
    }),
    cars: () => cars.map((c) => ({
      i: c.idx, kind: c.kind, x: +c.px.toFixed(2), z: +c.pz.toFixed(2),
      v: +c.v.toFixed(2), vT: +c.vT.toFixed(2), lane: +c.lane.toFixed(2), sw: +c.sw.toFixed(2),
      fx: +c.fx.toFixed(3), fz: +c.fz.toFixed(3), rx: +c.rx.toFixed(3), rz: +c.rz.toFixed(3),
      vis: c.vis, e: c.e, s: +c.s.toFixed(1), w: NET.edges[c.e] ? NET.edges[c.e].w : 0,
      dir: c.dir, half: c.half, yieldT: +c.yieldT.toFixed(2),
    })),
    peds: () => peds.map((p, i) => ({
      i, x: +p.px.toFixed(2), z: +p.pz.toFixed(2), off: +p.off.toFixed(2), off0: +p.off0.toFixed(2),
      fear: +p.fear.toFixed(2), vis: p.vis, side: p.side, dir: p.dir,
    })),
    junctions: () => NET.juncs.map((J) => ({ id: J.id, x: +J.x.toFixed(1), z: +J.z.toFixed(1), r: +J.r.toFixed(1), occ: J.occ })),
    edges: () => NET.edges.length,
    propList: () => propSpots.map((s2) => ({ kind: s2.kind, x: s2.x, z: s2.z, w: s2.w })),
    props: () => {
      const out = { spots: propSpots.length, drawn: {}, onPavement: 0, onRoad: 0,
        minKerb: 99, minFacade: 99, widest: 0 };
      out.far = {};
      for (const k of PROPS) {
        out.drawn[k.id] = propMesh[k.id] ? propMesh[k.id].count : 0;
        out.far[k.id] = propMeshFar[k.id] ? propMeshFar[k.id].count : 0;
      }
      for (const sp of propSpots) {
        const kerb = sp.w / 2;
        const inner = sp.off - sp.half, outer = sp.off + sp.half;
        if (inner >= kerb) out.onPavement++; else out.onRoad++;
        out.minKerb = Math.min(out.minKerb, inner - kerb);
        out.minFacade = Math.min(out.minFacade, kerb + 2.1 - outer);
        out.widest = Math.max(out.widest, 2 * sp.half);
      }
      return out;
    },
    // how many real approaches each junction has: a way split into two segments produces a
    // junction with two opposite headings, which is not an intersection at all
    junctionCensus: () => {
      // A junction's real approach count is the number of distinct directions traffic can
      // arrive from: an edge that ends here gives one, an edge that passes through gives
      // two. A way split into two halves gives a junction with two approaches and no
      // intersection at all.
      const byApproaches = {}, byEdges = {};
      let fake = 0, real = 0;
      for (const J of NET.juncs) {
        const ends = new Set(), through = new Set();
        for (let ei = 0; ei < NET.edges.length; ei++) {
          const E = NET.edges[ei];
          if (E.endJ[0] === J || E.endJ[1] === J) ends.add(ei);
          for (const m of E.midJ) if (m.J === J) through.add(ei);
        }
        let n = 0;
        for (const ei of ends) if (!through.has(ei)) n += 1;
        n += through.size * 2;
        const edges = ends.size + through.size;
        byApproaches[n] = (byApproaches[n] || 0) + 1;
        byEdges[edges] = (byEdges[edges] || 0) + 1;
        if (n <= 2) fake++; else real++;
      }
      return { total: NET.juncs.length, byApproaches, byEdges, twoOrFewer: fake, threeOrMore: real,
               midEdge: NET.juncs.filter((j) => j.mid).length };
    },
    junctions: () => NET.juncs.map((J) => ({ id: J.id, x: +J.x.toFixed(1), z: +J.z.toFixed(1), r: +J.r.toFixed(1), occ: J.occ })),
    edges: () => NET.edges.length,
    // how many real approaches each junction has: a way split into two segments produces a
    // junction with two opposite headings, which is not an intersection at all
    junctionCensus: () => {
      const out = {};
      const detail = [];
      for (const J of NET.juncs) {
        const dirs = [];
        for (let ei = 0; ei < NET.edges.length; ei++) {
          const E = NET.edges[ei];
          for (let end = 0; end < 2; end++) {
            if (E.endJ[end] !== J) continue;
            const p = E.p, n = p.length - 1;
            let fx, fz;
            if (end) { fx = p[n][0] - p[n - 1][0]; fz = p[n][1] - p[n - 1][1]; }
            else { fx = p[0][0] - p[1][0]; fz = p[0][1] - p[1][1]; }
            const L = Math.hypot(fx, fz) || 1;
            dirs.push(Math.atan2(fx / L, fz / L));
          }
        }
        for (const m of J.mid ? [] : []) dirs.push(m);
        if (J.mid) {
          for (const E of NET.edges) {
            for (const m of E.midJ) {
              if (m.J !== J) continue;
              const i = E.midJ.indexOf(m);
              dirs.push(Math.atan2(E.p[0][0] - E.p[1][0], E.p[0][1] - E.p[1][1]));
              dirs.push(Math.atan2(E.p[1][0] - E.p[0][0], E.p[1][1] - E.p[0][1]));
            }
          }
        }
        // distinct headings: merge anything within 25 degrees
        const sorted = dirs.slice().sort((a, b) => a - b);
        let groups = 0;
        for (let i = 0; i < sorted.length; i++) {
          if (i === 0) { groups++; continue; }
          let d = Math.abs(sorted[i] - sorted[i - 1]);
          if (d > Math.PI) d = Math.PI * 2 - d;
          if (d > 0.44) groups++;
        }
        out[groups] = (out[groups] || 0) + 1;
        detail.push({ id: J.id, r: +J.r.toFixed(1), mid: !!J.mid, ends: dirs.length, groups });
      }
      return { total: NET.juncs.length, byApproaches: out, midEdge: detail.filter((d) => d.mid).length };
    },
    step: (dt, n) => { for (let i = 0; i < (n || 1); i++) { stepTraffic(dt); stepPeds(dt, clock); drawTraffic(); } },
    draw: () => drawTraffic(),
    reseat: () => { seatAll(false); },
    // harness: where the road under the player goes. The test moves the car, not this
    // module — nothing here writes into S.car.
    roadAt: (x, z) => {
      const segs = segsNear(x, z, 60);
      if (!segs.length) return null;
      let bd = 1e9, bp = null;
      for (const sg of segs) {
        const E = NET.edges[sg.e];
        const q = segProj(E.p[sg.i][0], E.p[sg.i][1], E.p[sg.i + 1][0], E.p[sg.i + 1][1], x, z);
        if (q.d < bd) { bd = q.d; bp = { E, sg, q }; }
      }
      if (!bp) return null;
      const a = bp.E.p[bp.sg.i], b = bp.E.p[bp.sg.i + 1];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return { x: bp.q.px, z: bp.q.pz, dx: (b[0] - a[0]) / L, dz: (b[1] - a[1]) / L };
    },
    edges: () => NET.edges.length,
    // how many real approaches each junction has: a way split into two segments produces a
    // junction with two opposite headings, which is not an intersection at all
    junctionCensus: () => {
      const out = {};
      const detail = [];
      for (const J of NET.juncs) {
        const dirs = [];
        for (let ei = 0; ei < NET.edges.length; ei++) {
          const E = NET.edges[ei];
          for (let end = 0; end < 2; end++) {
            if (E.endJ[end] !== J) continue;
            const p = E.p, n = p.length - 1;
            let fx, fz;
            if (end) { fx = p[n][0] - p[n - 1][0]; fz = p[n][1] - p[n - 1][1]; }
            else { fx = p[0][0] - p[1][0]; fz = p[0][1] - p[1][1]; }
            const L = Math.hypot(fx, fz) || 1;
            dirs.push(Math.atan2(fx / L, fz / L));
          }
        }
        for (const m of J.mid ? [] : []) dirs.push(m);
        if (J.mid) {
          for (const E of NET.edges) {
            for (const m of E.midJ) {
              if (m.J !== J) continue;
              const i = E.midJ.indexOf(m);
              dirs.push(Math.atan2(E.p[0][0] - E.p[1][0], E.p[0][1] - E.p[1][1]));
              dirs.push(Math.atan2(E.p[1][0] - E.p[0][0], E.p[1][1] - E.p[0][1]));
            }
          }
        }
        // distinct headings: merge anything within 25 degrees
        const sorted = dirs.slice().sort((a, b) => a - b);
        let groups = 0;
        for (let i = 0; i < sorted.length; i++) {
          if (i === 0) { groups++; continue; }
          let d = Math.abs(sorted[i] - sorted[i - 1]);
          if (d > Math.PI) d = Math.PI * 2 - d;
          if (d > 0.44) groups++;
        }
        out[groups] = (out[groups] || 0) + 1;
        detail.push({ id: J.id, r: +J.r.toFixed(1), mid: !!J.mid, ends: dirs.length, groups });
      }
      return { total: NET.juncs.length, byApproaches: out, midEdge: detail.filter((d) => d.mid).length };
    },
    step: (dt, n) => { for (let i = 0; i < (n || 1); i++) { stepTraffic(dt); stepPeds(dt, clock); drawTraffic(); } },
    draw: () => drawTraffic(),
    reseat: () => { seatAll(false); },
    // harness: where the road under the player goes. The test moves the car, not this
    // module — nothing here writes into S.car.
    roadAt: (x, z) => {
      const segs = segsNear(x, z, 60);
      if (!segs.length) return null;
      let bd = 1e9, bp = null;
      for (const sg of segs) {
        const E = NET.edges[sg.e];
        const q = segProj(E.p[sg.i][0], E.p[sg.i][1], E.p[sg.i + 1][0], E.p[sg.i + 1][1], x, z);
        if (q.d < bd) { bd = q.d; bp = { E, sg, q }; }
      }
      if (!bp) return null;
      const a = bp.E.p[bp.sg.i], b = bp.E.p[bp.sg.i + 1];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return { x: bp.q.px, z: bp.q.pz, dx: (b[0] - a[0]) / L, dz: (b[1] - a[1]) / L };
    },
    debugSeat: () => {
      const px = car.pos.x, pz = car.pos.y;
      const segs = segsNear(px, pz, 170);
      const ds = [], crowd = [];
      for (let i = 0; i < 25 && segs.length; i++) {
        const { q } = spotOn(segs[(Math.random() * segs.length) | 0], px, pz, 150);
        ds.push(Math.round(Math.hypot(q.x - px, q.z - pz)));
        crowd.push(crowded(q.x, q.z, 20));
      }
      return { segs: segs.length, edges: NET.edges.length, sampleDist: ds, crowdedAt20: crowd.filter(Boolean).length, cars: cars.length };
    },
    // put one car of a kind at a fixed spot in front of the player and draw it, for a
    // screenshot: the sim is frozen while this runs, so nothing moves it afterwards
    park: (kind, dist, lateral) => {
      const c = kindCars[kind] && kindCars[kind][0];
      if (!c) return null;
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
      c.px = car.pos.x + fx * dist - fz * (lateral || 0);
      c.pz = car.pos.y + fz * dist + fx * (lateral || 0);
      c.fx = fx; c.fz = fz; c.rx = -fz; c.rz = fx;
      c.yaw = car.heading; c.vis = true; c.v = 0;
      for (const o of cars) if (o !== c) o.vis = false;
      drawTraffic();
      return { x: c.px, z: c.pz };
    },
    noReseat: (v) => { noReseat = !!v; },
    setJob: (j) => { jobOverride = j ? { active: true, x: j.x, z: j.z, timed: !!j.timed, timeLeft: j.timeLeft || 0, timeLimit: j.timeLimit || 0 } : null; },
    job: () => (job ? { active: job.active, x: Math.round(job.x), z: Math.round(job.z), timed: job.timed } : null),
    parked: () => cars.filter((c) => c.dbl > clock).length,
    // who is out there and what they are doing: walkers, carriers, crossers, kids, groups
    people: () => {
      const out = { total: 0, vis: 0, walk: 0, carry: 0, cross: 0, kid: 0, group: 0, trays: 0, onRoad: 0 };
      for (const pd of peds) {
        out.total++;
        if (!pd.vis) continue;
        out.vis++;
        out[pd.role] = (out[pd.role] || 0) + 1;
        if (pd.tray) out.trays++;
        const E = NET.edges[pd.lane];
        if (E && Math.abs(pd.off) < E.w / 2) out.onRoad++;
      }
      // the nearest few, so a test can stand next to one instead of hunting the frame
      out.near = peds.filter((pd) => pd.vis)
        .map((pd) => ({ role: pd.role, x: +pd.px.toFixed(2), z: +pd.pz.toFixed(2),
          d: +Math.hypot(pd.px - car.pos.x, pd.pz - car.pos.y).toFixed(1) }))
        .sort((a, b) => a.d - b.d).slice(0, 5);
      return out;
    },
    // where the tea stalls are, so a light can be put on one without matching colours:
    // x, z of the stall centre, the height of the awning top, and the footprint radius
    stalls: () => {
      const k = PROPS.find((p) => p.id === 'tea');
      const meas = propHalf.tea || { across: 0.89 };
      return propSpots.filter((s) => s.kind === 'tea').map((s) => ({
        x: +s.x.toFixed(2), z: +s.z.toFixed(2), yaw: +s.yaw.toFixed(3),
        top: +(PROP_Y + 2.65 * (k.scale || 1)).toFixed(2), r: +(meas.across * (k.scale || 1)).toFixed(2),
      }));
    },
    // the widest free lateral gap across the road at a point, and where it is: "is this
    // passable" as a number. The player needs 2.9 m.
    gapAt: (x, z) => {
      const rd = window.__street.roadAt(x, z);
      if (!rd) return null;
      let w = 7;
      for (const sg of segsNear(x, z, 30)) {
        const E = NET.edges[sg.e];
        const q = segProj(E.p[sg.i][0], E.p[sg.i][1], E.p[sg.i + 1][0], E.p[sg.i + 1][1], x, z);
        if (q.d < 6) w = Math.max(w, E.w);
      }
      const rx = -rd.dz, rz = rd.dx, blocked = [];
      for (const c of cars) {
        if (c.e < 0) continue;
        const dx = c.px - x, dz = c.pz - z;
        if (Math.abs(dx * rd.dx + dz * rd.dz) > 12) continue;
        const lat = dx * rx + dz * rz;
        blocked.push([lat - 1.15, lat + 1.15]);
      }
      blocked.sort((a, b) => a[0] - b[0]);
      let free = 0, at = -w / 2, bestLat = 0;
      for (const b of blocked) {
        if (b[0] > at) { const g2 = Math.min(b[0], w / 2) - at; if (g2 > free) { free = g2; bestLat = at + g2 / 2; } }
        at = Math.max(at, b[1]);
      }
      if (w / 2 - at > free) { free = w / 2 - at; bestLat = at + (w / 2 - at) / 2; }
      return { road: +w.toFixed(1), widestGap: +free.toFixed(2), bestLat: +bestLat.toFixed(2) };
    },
    pin: (kind, dist) => {
      const c = kindCars[kind] && kindCars[kind][0];
      if (!c) return null;
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
      c.px = car.pos.x + fx * dist; c.pz = car.pos.y + fz * dist;
      c.fx = fx; c.fz = fz; c.rx = -fz; c.rz = fx;
      c.yaw = car.heading; c.vis = true; c.v = 0; c.vT = 0; c.base = 0; c.pinned = true;
      for (const o of cars) if (o !== c) o.vis = false;
      fillObstacles(car.pos.x, car.pos.y);
      drawTraffic();
      return { i: c.idx, x: c.px, z: c.pz, half: c.half };
    },
    obstacles: () => obstacles.map((o) => ({ x: +o.x.toFixed(2), z: +o.z.toFixed(2), r: o.r })),
    free: () => { for (const c of cars) c.pinned = false; },
    counters: () => ({ horns, swerves, reseats, seats, farSeats, indexMiss }),
    yieldWait: () => cars.map((c) => +c.yieldT.toFixed(1)),
    resetCounters: () => { horns = 0; swerves = 0; reseats = 0; seats = 0; farSeats = 0; },
  };

  return { initTraffic, initPeds, initDust, initProps, stepTraffic, stepPeds, stepDust };
}
