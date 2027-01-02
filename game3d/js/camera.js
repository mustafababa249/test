import * as THREE from '../vendor/three.module.js';
import { S } from './state.js?v=b904e21195';
import { collide, VEHICLES } from './vehicle.js?v=b904e21195';

// ---------------------------------------------------------------- camera
// The chase camera: boom length per orientation, a spring that holds it, look-ahead,
// collision walk-in, trauma shake and the per-orientation field of view.
const car = S.car;
const camPos = S.cam.pos, camVel = S.cam.vel, camLook = S.cam.look, camLookVel = S.cam.lookVel;
const C = { camera: null, sun: null, sunDir: null, ground: null, baseFov: 60, maxFov: 78 };
export function bindCamera(d) { Object.assign(C, d); }
const isPortrait = () => innerHeight > innerWidth;
// A/B hook for the chase distance. ?cam=close brings the camera in and down a moderate
// amount; everything else about the spring, the look-ahead and the shake stays identical,
// so the only difference between the two frames is where the camera sits.
const CLOSE_CAM = /[?&]cam=close/.test(location.search);
const BOOM = CLOSE_CAM ? { back: 5.2, high: 2.15, pBack: 7.4, pHigh: 4.6 } : { back: 6.5, high: 2.6, pBack: 9.4, pHigh: 6.2 };
const smoothstep = (t) => t * t * (3 - 2 * t);
let camShakeT = 0;

export { camPos };

export function smoothDamp(cur, target, velRef, key, smoothTime, dt) {
  const omega = 2 / Math.max(0.0001, smoothTime);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (velRef[key] + omega * change) * dt;
  velRef[key] = (velRef[key] - omega * temp) * exp;
  return target + (change + temp) * exp;
}

export function addTrauma(v) { S.car.trauma = Math.min(1, (S.car.trauma || 0) + v); }


// ---------------------------------------------------------------- hud

function nearestPoi() {
  let best = 1e9, name = '';
  for (const p of POIS) {
    const px = (p[2] - LON0) * MX, pz = -(p[1] - LAT0) * MZ;
    const d = Math.hypot(px - car.pos.x, pz - car.pos.y);
    if (d < best) { best = d; name = p[0]; }
  }
  return best < 110 ? name : '';
}

export function stepCamera(dt) {
  const spec = VEHICLES[S.clock.vehicle];
  const sp = Math.abs(car.v);
  const tSpeed = Math.min(1, sp / 33.3);            // 120 km/h reference
  const p = isPortrait();

  // boom per orientation: a portrait phone has a narrow horizontal field, so the same
  // 6.5 m fills the frame with car. Portrait pulls the arm back and lifts it, which is
  // what buys the road ahead; landscape keeps the spec's 6.5 m / 2.6 m.
  let back = (p ? BOOM.pBack : BOOM.back) * (1 + 0.05 * tSpeed);
  const high = (p ? BOOM.pHigh : BOOM.high) + 0.25 * tSpeed;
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

  C.camera.position.copy(camPos);
  // never let the camera sit inside geometry, even if the car somehow does
  if (collide(C.camera.position.x, C.camera.position.z, 0.4)) {
    let cx3 = car.pos.x, cz3 = car.pos.y;
    for (let t = 0.1; t <= 1.0001; t += 0.1) {
      const px2 = car.pos.x - fx * back * t, pz2 = car.pos.y - fz * back * t;
      if (collide(px2, pz2, 0.4)) break;
      cx3 = px2; cz3 = pz2;
    }
    C.camera.position.x = cx3; C.camera.position.z = cz3;
    camPos.x = cx3; camPos.z = cz3;
  }

  // trauma shake: squared, from noise, never a sine
  car.trauma = Math.max(0, (car.trauma || 0) - 1.8 * dt);
  const tr = car.trauma * car.trauma;
  if (tr > 0.0001) {
    camShakeT += dt * 24;
    const nx2 = Math.sin(camShakeT * 1.7 + 0.3) * Math.sin(camShakeT * 0.9 + 1.1);
    const ny2 = Math.sin(camShakeT * 2.3 + 2.1) * Math.sin(camShakeT * 1.1 + 0.4);
    C.camera.position.x += nx2 * tr * 0.5;
    C.camera.position.y += ny2 * tr * 0.35;
  }
  C.camera.lookAt(camLook);

  // field of view per orientation: a portrait phone is narrow horizontally, so it needs a
  // wider vertical field to keep the same slice of road in frame
  const baseFov = p ? 74 : C.baseFov, maxFov = p ? 86 : C.maxFov;
  const fovT = baseFov + (maxFov - baseFov) * smoothstep(tSpeed);
  if (Math.abs(C.camera.fov - fovT) > 0.05) { C.camera.fov = fovT; C.camera.updateProjectionMatrix(); }

  C.sun.position.set(car.pos.x + C.sunDir.x * 220, C.sunDir.y * 220, car.pos.y + C.sunDir.z * 220);
  C.sun.target.position.set(car.pos.x, 0, car.pos.y);
  C.sun.target.updateMatrixWorld();
  C.ground.position.x = Math.round(car.pos.x / 500) * 500;
  C.ground.position.z = Math.round(car.pos.y / 500) * 500;
  if (window.__sky) window.__sky.position.set(C.camera.position.x, 0, C.camera.position.z);
}
