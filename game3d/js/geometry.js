import * as THREE from '../vendor/three.module.js?v=a82ad9135e';

// Geometry and primitive helpers: builders that fill position/colour/uv arrays or
// return a BufferGeometry. No scene, no game state.

const ASPHALT = {
  motorway: 0x46443f, trunk: 0x4a4843, primary: 0x4e4b46, secondary: 0x524f49,
  tertiary: 0x56524c, residential: 0x5a564f, service: 0x625d55, track: 0x94886f,
  footway: 0xaea289, pedestrian: 0x877f72, other: 0x544f48,
};

const PAVED = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service']);

const LINED = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);

const KERB = new THREE.Color(0xd6c7a8);

const LINE = new THREE.Color(0xe6d7a0);

const C_DARK = new THREE.Color(0x2e2820);

const C_WHITE = new THREE.Color(0xffffff);

const C_SHUT = new THREE.Color(0xffffff);

const C_STEP = new THREE.Color(0xbdb3a2);

const C_SIGNLIP = new THREE.Color(0x2b2620);

const KERB_FACE = 0xa89a80;

function vquad(P, C, U, ax, az, bx, bz, y0, y1, col, u0, v0, u1, v1) {
  P.push(ax, y0, az, bx, y0, bz, bx, y1, bz);
  P.push(ax, y0, az, bx, y1, bz, ax, y1, az);
  U.push(u0, v0, u1, v0, u1, v1);
  U.push(u0, v0, u1, v1, u0, v1);
  for (let k = 0; k < 6; k++) C.push(col.r, col.g, col.b);
}

function hquad(P, C, U, ax, az, bx, bz, nx, nz, depth, y, col, u0, v0, u1, v1) {
  const a2x = ax + nx * depth, a2z = az + nz * depth;
  const b2x = bx + nx * depth, b2z = bz + nz * depth;
  P.push(ax, y, az, bx, y, bz, b2x, y, b2z);
  P.push(ax, y, az, b2x, y, b2z, a2x, y, a2z);
  U.push(u0, v0, u1, v0, u1, v1);
  U.push(u0, v0, u1, v1, u0, v1);
  for (let k = 0; k < 6; k++) C.push(col.r, col.g, col.b);
}

function slantQuad(P, C, U, ax, az, bx, bz, nx, nz, yIn, yOut, depth, col, u0, v0, u1, v1) {
  const ax2 = ax + nx * depth, az2 = az + nz * depth;
  const bx2 = bx + nx * depth, bz2 = bz + nz * depth;
  P.push(ax, yIn, az, bx, yIn, bz, bx2, yOut, bz2);
  P.push(ax, yIn, az, bx2, yOut, bz2, ax2, yOut, az2);
  U.push(u0, v1, u1, v1, u1, v0);
  U.push(u0, v1, u1, v0, u0, v0);
  for (let k = 0; k < 6; k++) C.push(col.r, col.g, col.b);
}

function boxFaces(P, C, U, cx, cz, hx, hz, y0, y1, col) {
  vquad(P, C, U, cx - hx, cz - hz, cx + hx, cz - hz, y0, y1, col, 0.5, 0.1, 0.9, 0.4);
  vquad(P, C, U, cx + hx, cz - hz, cx + hx, cz + hz, y0, y1, col, 0.5, 0.1, 0.9, 0.4);
  vquad(P, C, U, cx + hx, cz + hz, cx - hx, cz + hz, y0, y1, col, 0.5, 0.1, 0.9, 0.4);
  vquad(P, C, U, cx - hx, cz + hz, cx - hx, cz - hz, y0, y1, col, 0.5, 0.1, 0.9, 0.4);
  P.push(cx - hx, y1, cz - hz, cx + hx, y1, cz - hz, cx + hx, y1, cz + hz);
  P.push(cx - hx, y1, cz - hz, cx + hx, y1, cz + hz, cx - hx, y1, cz + hz);
  for (let k = 0; k < 6; k++) C.push(col.r, col.g, col.b);
  for (let k = 0; k < 6; k++) U.push(0.5, 0.05);
}

function pavement(pos, col, pts, halfRoad, width, yTop, topColor, faceColor) {
  const top = new THREE.Color(topColor), face = new THREE.Color(faceColor);
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < pts.length - 1; i++) {
      const x1 = pts[i][0], z1 = pts[i][1], x2 = pts[i + 1][0], z2 = pts[i + 1][1];
      const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const nx = -dz / len, nz = dx / len;
      const i0 = halfRoad, i1 = halfRoad + width;
      const ax1 = x1 + nx * side * i0, az1 = z1 + nz * side * i0;
      const ax2 = x2 + nx * side * i0, az2 = z2 + nz * side * i0;
      const bx1 = x1 + nx * side * i1, bz1 = z1 + nz * side * i1;
      const bx2 = x2 + nx * side * i1, bz2 = z2 + nz * side * i1;
      pos.push(ax1, yTop, az1, bx1, yTop, bz1, bx2, yTop, bz2);
      pos.push(ax1, yTop, az1, bx2, yTop, bz2, ax2, yTop, az2);
      for (let k = 0; k < 6; k++) col.push(top.r, top.g, top.b);
      pos.push(ax1, 0, az1, ax2, 0, az2, ax2, yTop, az2);
      pos.push(ax1, 0, az1, ax2, yTop, az2, ax1, yTop, az1);
      for (let k = 0; k < 6; k++) col.push(face.r, face.g, face.b);
    }
  }
}

function dashedCenter(pos, col, pts, width, color, y) {
  const hw = width / 2;
  const DASH = 3.2, GAP = 5.5;
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const x1 = pts[i][0], z1 = pts[i][1], x2 = pts[i + 1][0], z2 = pts[i + 1][1];
    const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const ux = dx / len, uz = dz / len, nx = -uz * hw, nz = ux * hw;
    for (let t = 0; t < len; t += 1.1) {
      const phase = (s + t) % (DASH + GAP);
      if (phase > DASH) continue;
      const wear = hash2(Math.round((x1 + ux * t) * 0.7), Math.round((z1 + uz * t) * 0.7));
      if (wear < 0.18) continue;
      const c = new THREE.Color(color).multiplyScalar(0.72 + wear * 0.28);
      const t2 = Math.min(t + 1.1, len);
      const ax = x1 + ux * t, az = z1 + uz * t, bx2 = x1 + ux * t2, bz2 = z1 + uz * t2;
      pos.push(ax + nx, y, az + nz, ax - nx, y, az - nz, bx2 - nx, y, bz2 - nz);
      pos.push(ax + nx, y, az + nz, bx2 - nx, y, bz2 - nz, bx2 + nx, y, bz2 + nz);
      for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
    }
    s += len;
  }
}

function roadPatches(pos, col, pts, halfW, seed) {
  for (let i = 0; i < pts.length - 1; i++) {
    const x1 = pts[i][0], z1 = pts[i][1], x2 = pts[i + 1][0], z2 = pts[i + 1][1];
    const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
    if (len < 4) continue;
    const ux = dx / len, uz = dz / len, nx = -uz, nz = ux;
    const n = Math.floor(len / 18);
    for (let j = 0; j < n; j++) {
      const h = hash2(Math.round(x1 * 0.37 + j * 91 + seed), Math.round(z1 * 0.41 + j * 57));
      if (h < 0.55) continue;
      const t = (j + 0.5) / n * len;
      const lw = 1.4 + h * 2.6, ll = 2.5 + h * 4.5;
      const off = (h - 0.75) * halfW * 1.2;
      const cxp = x1 + ux * t + nx * off, czp = z1 + uz * t + nz * off;
      const dark = h > 0.8;
      const c = new THREE.Color(dark ? 0x3c3a36 : 0x5f5a52);
      const y = 0.068;
      const a1x = cxp - ux * ll / 2 - nx * lw / 2, a1z = czp - uz * ll / 2 - nz * lw / 2;
      const b1x = cxp + ux * ll / 2 - nx * lw / 2, b1z = czp + uz * ll / 2 - nz * lw / 2;
      const b2x = cxp + ux * ll / 2 + nx * lw / 2, b2z = czp + uz * ll / 2 + nz * lw / 2;
      const a2x = cxp - ux * ll / 2 + nx * lw / 2, a2z = czp - uz * ll / 2 + nz * lw / 2;
      pos.push(a1x, y, a1z, b1x, y, b1z, b2x, y, b2z);
      pos.push(a1x, y, a1z, b2x, y, b2z, a2x, y, a2z);
      for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
    }
  }
}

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

const PALETTE = [0xede4d3, 0xe8d8a8, 0xd8b3a0, 0xc9b394, 0xc08a45, 0x9fb3ae, 0x9fb0c4, 0xe4d8c2, 0xede4d3, 0xd8b3a0];

function prism(pos, col, uv, pts, h, base, seed, mask) {
  const n = pts.length;
  const roof = new THREE.Color(base).multiplyScalar(1.16);
  for (let i = 0; i < n; i++) {
    const x1 = pts[i][0], z1 = pts[i][1];
    const x2 = pts[(i + 1) % n][0], z2 = pts[(i + 1) % n][1];
    const shade = 0.78 + 0.22 * Math.abs(Math.cos(i * 1.9 + seed));
    const c = new THREE.Color(base).multiplyScalar(shade);
    const segLen = Math.hypot(x2 - x1, z2 - z1);
    const u0 = 0, u1 = Math.max(0.6, segLen / 4.2);
    const storeys = Math.max(1, Math.round(h / 3.0));
    pos.push(x1, 0, z1, x2, 0, z2, x2, h, z2);
    pos.push(x1, 0, z1, x2, h, z2, x1, h, z1);
    uv.push(u0, 0, u1, 0, u1, storeys);
    uv.push(u0, 0, u1, storeys, u0, storeys);
    for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
  }
  // parapet (سور السطح): the pack's single biggest Khartoum cue, on low buildings only
  if (h < 14) {
    const ph = 0.75;
    const pc = new THREE.Color(base).multiplyScalar(1.3);
    for (let i = 0; i < n; i++) {
      if (mask && !mask[i]) continue;
      const x1 = pts[i][0], z1 = pts[i][1];
      const x2 = pts[(i + 1) % n][0], z2 = pts[(i + 1) % n][1];
      pos.push(x1, h, z1, x2, h, z2, x2, h + ph, z2);
      pos.push(x1, h, z1, x2, h + ph, z2, x1, h + ph, z1);
      for (let k = 0; k < 6; k++) uv.push(0.5, 0.05);
      for (let k = 0; k < 6; k++) col.push(pc.r, pc.g, pc.b);
    }
  }
  const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  let faces = [];
  try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { faces = []; }
  for (const f of faces) {
    pos.push(pts[f[0]][0], h, pts[f[0]][1], pts[f[1]][0], h, pts[f[1]][1], pts[f[2]][0], h, pts[f[2]][1]);
    for (let k = 0; k < 3; k++) uv.push(0.5, 0.5);
    for (let k = 0; k < 3; k++) col.push(roof.r, roof.g, roof.b);
  }
}

function hash2(x, z) {
  let h = (x * 374761393 + z * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

const _vv = new THREE.Vector3(), _vs = new THREE.Vector3(1, 1, 1), _vc = new THREE.Color();
const _vm4 = new THREE.Matrix4(), _vq = new THREE.Quaternion(), _ve = new THREE.Euler();

function trapGeo(wFront, wBack, h, d) {
  const a = wFront / 2, b = wBack / 2, hy = h / 2, hz = d / 2;
  const v = [-a, -hy, hz, a, -hy, hz, a, hy, hz, -a, hy, hz,
             -b, -hy, -hz, b, -hy, -hz, b, hy, -hz, -b, hy, -hz];
  const idx = [0,1,2, 0,2,3, 5,4,7, 5,7,6, 1,5,6, 1,6,2, 4,0,3, 4,3,7, 3,2,6, 3,6,7, 4,5,1, 4,1,0];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const P_BOX = (w, h, d, c, x, y, z, rx, ry, rz) => ({ g: new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz });

const P_TRAP = (wf, wb, h, d, c, x, y, z, rx) => ({ g: trapGeo(wf, wb, h, d), c, x, y, z, rx });

const P_CYL = (r1, r2, h, seg, c, x, y, z, rx, ry, rz) => ({ g: new THREE.CylinderGeometry(r1, r2, h, seg), c, x, y, z, rx, ry, rz });

function partsGeo(parts) {
  const pos = [], nor = [], col = [];
  for (const p of parts) {
    const g = p.g.index ? p.g.toNonIndexed() : p.g;
    _ve.set(p.rx || 0, p.ry || 0, p.rz || 0);
    _vq.setFromEuler(_ve);
    _vv.set(p.x || 0, p.y || 0, p.z || 0);
    _vm4.compose(_vv, _vq, _vs);
    g.applyMatrix4(_vm4);
    const pa = g.attributes.position.array, na = g.attributes.normal.array;
    _vc.set(p.c);
    for (let i = 0; i < pa.length; i += 3) {
      pos.push(pa[i], pa[i + 1], pa[i + 2]);
      nor.push(na[i], na[i + 1], na[i + 2]);
      col.push(_vc.r, _vc.g, _vc.b);
    }
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return geo;
}

export { vquad, hquad, slantQuad, boxFaces, pavement, dashedCenter, roadPatches, ribbon, prism, hash2, trapGeo, partsGeo, ASPHALT, PAVED, LINED, KERB, LINE, C_DARK, C_WHITE, C_SHUT, C_STEP, C_SIGNLIP, KERB_FACE, PALETTE, P_BOX, P_TRAP, P_CYL, _vm4, _vq, _ve, _vv, _vs, _vc };
