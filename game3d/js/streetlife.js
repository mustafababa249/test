import * as THREE from '../vendor/three.module.js';
import { partsGeo, P_BOX, P_CYL } from './geometry.js';
import { sedanParts } from './vehicleparts.js';
import { softDot } from './textures.js';

// Street life: traffic, people and dust. One InstancedMesh per kind, so the whole
// moving street costs a handful of draw calls. Installed when the player presses start.
export function installStreetlife(S) {
  const { scene, car, camera, tiles, DRIVABLE, WIDTHS } = S;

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

  return { initTraffic, initPeds, initDust, stepTraffic, stepPeds, stepDust };
}
