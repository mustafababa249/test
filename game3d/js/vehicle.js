import * as THREE from '../vendor/three.module.js';
import { S } from './state.js?v=b904e21195';
import { partsGeo } from './geometry.js?v=b904e21195';
import { rickshawParts, sedanParts, pickupParts, cartParts } from './vehicleparts.js?v=b904e21195';

const car = S.car;   // owned by js/state.js

// The world the vehicle reads: tile map and tile size, bound once from main.js.
const W = { tiles: null, TILE: 1024 };
export function bindWorld(d) { if (d.tiles) W.tiles = d.tiles; if (d.TILE) W.TILE = d.TILE; }

// What the vehicle step needs from main.js: the input state, the car's light, and
// the impact reaction that lives with the debris it spawns.
const E = { input: null, kbd: null, readKeys: null, headLight: null, collideReaction: null };
export function bindStep(d) { Object.assign(E, d); }

// ---------------------------------------------------------------- vehicles
// Every part is baked into ONE vertex-coloured mesh, so a readable silhouette
// costs a single draw call instead of twenty.

export const VEHICLES = {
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

export const carBodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
export const carGroup = new THREE.Group();
let carShadowPlane = null;


export function initCarShadow() {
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

export function shadowCar(group) {
  group.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.type !== 'PlaneGeometry') o.castShadow = true; });
}

// Tail lamps: one quad pair, one draw call, unlit so they read at night. The body is a
// single baked mesh with no per-part emissive, so the lights have to be their own mesh.
let lampMat = null;
export function setLampGlow(braking, night) {
  if (!lampMat) return;
  lampMat.color.setHex(braking ? 0xff3a24 : (night > 0.3 ? 0x9e1c12 : 0x4c110b));
}
function lampMesh() {
  if (!lampMat) lampMat = new THREE.MeshBasicMaterial({ color: 0x4c110b, side: THREE.DoubleSide });
  const v = [];
  for (const sx of [-0.46, 0.46]) {
    const x0 = sx - 0.10, x1 = sx + 0.10, y0 = 0.85, y1 = 0.95, z = -1.253;
    v.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, lampMat);
  m.userData.kind = 'lamp';
  return m;
}

export function buildVehicle(kind) {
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
  carGroup.add(lampMesh());
  if (carShadowPlane) carGroup.add(carShadowPlane);
}

export function setVehicle(kind) {
  S.clock.vehicle = kind;
  buildVehicle(kind);
  shadowCar(carGroup);
  car.v = 0; car.lat = 0;
  document.querySelectorAll('.veh').forEach((el) => el.classList.toggle('on', el.dataset.k === kind));
}

export function physicsStep(st, inp, spec, dt) {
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

export function collide(nx, nz, rad) {
  const tiles = W.tiles, TILE = W.TILE;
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

export function inWater(x, z) {
  const tiles = W.tiles, TILE = W.TILE;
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

// ---------------------------------------------------------------- dynamic obstacles
// Street life owns the traffic cars; the player has to be able to hit them. Each frame
// street life replaces this list with the cars it wants solid, as {x, z, r}.
// Only the player's own movement tests it: the camera keeps using the static collide,
// so a passing car never pushes the camera.
export const obstacles = [];

export function collideDynamic(nx, nz, rad) {
  const r = rad || 1.45;
  if (collide(nx, nz, r)) return true;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    const dx = nx - o.x, dz = nz - o.z, rr = r + (o.r || 1.2);
    if (dx * dx + dz * dz < rr * rr) return true;
  }
  return false;
}

// ---------------------------------------------------------------- frozen surface
// Everything another module may use. These are reads: they never change the car.
// The car itself is S.car; read it through here so the physics stays free to change
// what it stores without breaking street life or the HUD.
export function carState() { return S.car; }
export function pose() { return { x: S.car.pos.x, z: S.car.pos.y, heading: S.car.heading }; }
export function speed() {
  return {
    v: S.car.v,                                  // m/s, signed: negative is reverse
    kmh: Math.abs(S.car.v) * 3.6,
    lateral: S.car.lat,                          // m/s sideways
    slip: S.car.slipAngle || 0,                  // radians-ish, 0 = gripping
    yawRate: S.car.yawRate || 0,
  };
}
export function isBlocked(x, z, r) { return collide(x, z, r || 1.45); }

export function stepCar(dt) {
  const { input, kbd, readKeys, headLight, collideReaction } = E;
  readKeys();
  const inp = {
    steer: input.steer || kbd.steer,
    gas: input.gas || kbd.gas,
    brake: input.brake || kbd.brake,
    hand: input.hand || kbd.hand,
  };
  const spec = VEHICLES[S.clock.vehicle];
  physicsStep(car, inp, spec, dt);

  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  const rx = Math.cos(car.heading), rz = -Math.sin(car.heading);
  let nx = car.pos.x + (fx * car.v + rx * car.lat) * dt;
  let nz = car.pos.y + (fz * car.v + rz * car.lat) * dt;

  if (collideDynamic(nx, nz)) {
    const vBefore = Math.abs(car.v);
    if (!collideDynamic(car.pos.x, nz)) { nx = car.pos.x; car.v *= 0.45; }
    else if (!collideDynamic(nx, car.pos.y)) { nz = car.pos.y; car.v *= 0.45; }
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
  // Heavier transfer: a rickshaw leans a long way before it lets go, and the squat under
  // braking is most of what the eye reads as weight.
  const tRoll = Math.max(-0.15, Math.min(0.15, yaw * car.v * 0.021));
  const tPitch = Math.max(-0.075, Math.min(0.06, accel * 0.0075));
  const k = 1 - Math.exp(-9 * dt);
  car.roll = (car.roll || 0) + (tRoll - (car.roll || 0)) * k;
  car.pitch = (car.pitch || 0) + (tPitch - (car.pitch || 0)) * k;
  carGroup.rotation.z = car.roll;
  carGroup.rotation.x = -car.pitch;
  // squat: the body sits down on its springs under load, and comes back up off the power
  car.squat = (car.squat || 0) + (Math.max(-0.07, Math.min(0.05, -accel * 0.004)) - (car.squat || 0)) * k;
  carGroup.position.y = car.squat;
}
