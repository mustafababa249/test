import * as THREE from '../vendor/three.module.js';
import { S } from './state.js';
import { partsGeo } from './geometry.js';
import { rickshawParts, sedanParts, pickupParts, cartParts } from './vehicleparts.js';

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
  if (carShadowPlane) carGroup.add(carShadowPlane);
}

export function setVehicle(kind) {
  S.clock.vehicle = kind;
  buildVehicle(kind);
  shadowCar(carGroup);
  car.v = 0; car.lat = 0;
  document.querySelectorAll('.veh').forEach((el) => el.classList.toggle('on', el.dataset.k === kind));
}
