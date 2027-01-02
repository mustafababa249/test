import * as THREE from '../vendor/three.module.js?v=0a56d50350';

// The one owner of state that more than one area writes.
// Modules import S and read/write through it; main.js keeps local aliases so existing
// code keeps working unchanged. Objects here are never replaced, only mutated, so an
// alias taken once stays valid.
export const S = {
  car: { pos: new THREE.Vector2(0, 0), heading: 0, v: 0, lat: 0, speedKmh: 0, trauma: 0 },
  cam: {
    pos: new THREE.Vector3(0, 7, -12),
    vel: { x: 0, y: 0, z: 0 },
    look: new THREE.Vector3(),
    lookVel: { x: 0, y: 0, z: 0 },
  },
  clock: { todHours: 13, dt: 0, running: false, vehicle: 'rickshaw' },
};
