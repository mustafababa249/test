import { P_BOX, P_TRAP, P_CYL } from './geometry.js?v=47de43b4bc';

// Vehicle silhouettes as primitive lists. Each list is baked into one vertex-coloured
// mesh by partsGeo(), so a detailed vehicle still costs a single draw call.

const DARKP = 0x2b2b2e, GLASS = 0x9dc0c9, CHROME = 0xb9b3a6, LAMPC = 0xffe9b0;

function wheel(r, w, c, x, z, hub) {
  const out = [P_CYL(r, r, w, 14, DARKP, x, r, z, 0, 0, Math.PI / 2),
               P_CYL(r * 0.34, r * 0.34, w + 0.04, 8, hub || CHROME, x, r, z, 0, 0, Math.PI / 2)];
  return out;
}

function rickshawParts(col) {
  return [
    P_BOX(1.24, 0.12, 2.30, DARKP, 0, 0.40, 0),                    // chassis
    P_TRAP(1.34, 1.28, 0.64, 1.55, col, 0, 0.74, -0.42),           // passenger body, tapered
    P_BOX(1.36, 0.44, 1.42, GLASS, 0, 1.18, -0.42),                // window band
    P_BOX(1.24, 0.46, 0.05, GLASS, 0, 1.20, -1.18),                // rear window
    P_BOX(1.34, 0.10, 0.08, col, 0, 0.95, -1.20),                  // rear waist rail
    P_BOX(1.34, 0.08, 1.66, col, 0, 1.46, -0.42),                  // roof
    P_BOX(0.18, 0.12, 1.66, col, -0.62, 1.41, -0.42, 0, 0, 0.55),  // roof chamfer left
    P_BOX(0.18, 0.12, 1.66, col, 0.62, 1.41, -0.42, 0, 0, -0.55),  // roof chamfer right
    P_TRAP(0.94, 1.30, 0.70, 0.82, col, 0, 0.80, 0.62),            // front cowl, narrow nose
    P_BOX(1.08, 0.62, 0.06, DARKP, 0, 1.12, 0.40, -0.24),          // windscreen frame
    P_BOX(0.98, 0.52, 0.03, GLASS, 0, 1.12, 0.45, -0.24),          // windscreen glass, raked
    P_BOX(1.14, 0.14, 0.12, CHROME, 0, 0.52, 1.02),                // front bumper
    P_CYL(0.13, 0.13, 0.10, 10, LAMPC, 0, 0.84, 1.00, Math.PI / 2),// headlamp
    P_BOX(0.10, 0.10, 0.06, 0xffcf6a, -0.42, 0.88, 0.98),          // indicator
    P_BOX(0.10, 0.10, 0.06, 0xffcf6a, 0.42, 0.88, 0.98),
    P_BOX(0.58, 0.05, 0.05, DARKP, 0, 1.04, 0.26),                 // handlebar
    P_BOX(0.20, 0.10, 0.05, 0xcc3322, -0.46, 0.90, -1.20),         // tail lamps
    P_BOX(0.20, 0.10, 0.05, 0xcc3322, 0.46, 0.90, -1.20),
    // Panel lines. Thin dark strips stand in for the seams and the waist crease: at four
    // metres they read as a pressed panel, and they cost twelve triangles each.
    P_BOX(1.36, 0.03, 0.02, 0x8a6520, 0, 1.02, 0.22),               // door seam, front
    P_BOX(1.36, 0.03, 0.02, 0x8a6520, 0, 1.02, -1.02),              // door seam, rear
    P_BOX(0.02, 0.26, 1.55, 0x8a6520, -0.675, 0.72, -0.42),         // waist crease, left
    P_BOX(0.02, 0.26, 1.55, 0x8a6520, 0.675, 0.72, -0.42),          // waist crease, right
    // The driver: head and shoulders above the cowl, so the rickshaw is not empty. Seen
    // from the chase camera it is the one part of the car that moves with the road.
    P_BOX(0.46, 0.30, 0.26, 0x2f3b4a, 0, 1.16, 0.52),               // shoulders
    P_BOX(0.22, 0.22, 0.22, 0x6b4a34, 0, 1.42, 0.52),               // head
    P_BOX(0.24, 0.06, 0.24, 0xe8e2d4, 0, 1.54, 0.52),               // cap
    ...wheel(0.30, 0.12, col, 0, 1.00, 0xfff2c9),
    ...wheel(0.32, 0.16, col, -0.70, -0.62),
    ...wheel(0.32, 0.16, col, 0.70, -0.62),
    // Rear fenders over the outboard wheels: an arch that catches the light, which is
    // what makes a wheel read at this distance rather than a dark disc.
    P_BOX(0.16, 0.07, 0.78, col, -0.74, 0.60, -0.62, 0, 0, 0.22),
    P_BOX(0.16, 0.07, 0.78, col, 0.74, 0.60, -0.62, 0, 0, -0.22),
    P_BOX(0.14, 0.34, 0.10, col, -0.74, 0.46, -0.96),               // fender stay, rear
    P_BOX(0.14, 0.34, 0.10, col, 0.74, 0.46, -0.96),
    P_BOX(0.14, 0.30, 0.10, col, -0.74, 0.48, -0.28),               // fender stay, front
    P_BOX(0.14, 0.30, 0.10, col, 0.74, 0.48, -0.28),
  ];
}

function sedanParts(col, taxi) {
  const parts = [
    P_BOX(1.80, 0.54, 4.10, col, 0, 0.68, 0),                       // main body
    P_TRAP(1.74, 1.68, 0.30, 1.15, col, 0, 1.04, 1.44),             // bonnet, tapered
    P_TRAP(1.68, 1.74, 0.32, 0.95, col, 0, 1.05, -1.55),            // boot
    P_TRAP(1.56, 1.68, 0.58, 1.80, col, 0, 1.32, -0.15),            // cabin, narrower roof
    P_BOX(1.50, 0.50, 0.05, GLASS, 0, 1.30, 0.78, -0.44),           // windscreen
    P_BOX(1.44, 0.44, 0.05, GLASS, 0, 1.30, -1.08, 0.40),           // rear glass
    P_BOX(0.05, 0.40, 1.42, GLASS, -0.78, 1.30, -0.15),             // side glass
    P_BOX(0.05, 0.40, 1.42, GLASS, 0.78, 1.30, -0.15),
    P_BOX(1.82, 0.16, 0.13, CHROME, 0, 0.52, 2.06),                 // bumpers
    P_BOX(1.82, 0.16, 0.13, CHROME, 0, 0.52, -2.06),
    P_BOX(0.26, 0.12, 0.06, LAMPC, -0.62, 0.86, 2.04),              // headlamps
    P_BOX(0.26, 0.12, 0.06, LAMPC, 0.62, 0.86, 2.04),
    P_BOX(0.22, 0.10, 0.06, 0xcc3322, -0.62, 0.90, -2.04),          // tail lamps
    P_BOX(0.22, 0.10, 0.06, 0xcc3322, 0.62, 0.90, -2.04),
    ...wheel(0.34, 0.20, col, -0.84, 1.32),
    ...wheel(0.34, 0.20, col, 0.84, 1.32),
    ...wheel(0.34, 0.20, col, -0.84, -1.32),
    ...wheel(0.34, 0.20, col, 0.84, -1.32),
  ];
  if (taxi) parts.push(P_BOX(0.62, 0.22, 0.26, DARKP, 0, 1.70, -0.10));
  return parts;
}

function pickupParts(col) {
  return [
    P_BOX(1.86, 0.60, 4.00, col, 0, 0.72, -0.1),
    P_TRAP(1.78, 1.72, 0.34, 1.05, col, 0, 1.10, 1.40),
    P_TRAP(1.70, 1.66, 0.62, 1.35, col, 0, 1.36, 0.45),
    P_BOX(1.58, 0.50, 0.05, GLASS, 0, 1.34, 1.06, -0.42),
    P_BOX(0.05, 0.40, 1.10, GLASS, -0.80, 1.34, 0.42),
    P_BOX(0.05, 0.40, 1.10, GLASS, 0.80, 1.34, 0.42),
    P_BOX(1.80, 0.10, 1.90, 0x5a5a52, 0, 0.98, -1.45),              // bed floor
    P_BOX(0.10, 0.46, 1.90, col, -0.88, 1.20, -1.45),
    P_BOX(0.10, 0.46, 1.90, col, 0.88, 1.20, -1.45),
    P_BOX(1.86, 0.46, 0.10, col, 0, 1.20, -2.38),
    P_BOX(1.88, 0.16, 0.13, CHROME, 0, 0.52, 1.98),
    P_BOX(1.88, 0.16, 0.13, CHROME, 0, 0.52, -2.42),
    P_BOX(0.26, 0.12, 0.06, LAMPC, -0.64, 0.92, 1.96),
    P_BOX(0.26, 0.12, 0.06, LAMPC, 0.64, 0.92, 1.96),
    ...wheel(0.36, 0.22, col, -0.88, 1.30),
    ...wheel(0.36, 0.22, col, 0.88, 1.30),
    ...wheel(0.36, 0.22, col, -0.88, -1.30),
    ...wheel(0.36, 0.22, col, 0.88, -1.30),
  ];
}

function cartParts(col) {
  return [
    P_BOX(1.40, 0.14, 2.30, col, 0, 0.86, 0),
    P_BOX(1.40, 0.46, 0.12, col, 0, 1.16, -1.06),
    P_BOX(0.12, 0.92, 1.55, 0x6b5236, -0.54, 1.14, 1.45),
    P_BOX(0.12, 0.92, 1.55, 0x6b5236, 0.54, 1.14, 1.45),
    P_BOX(0.52, 0.76, 1.45, 0x6b4b32, 0, 1.18, 2.15),
    P_BOX(0.34, 0.34, 0.52, 0x5b3f2a, 0, 1.62, 2.86),
    P_CYL(0.62, 0.62, 0.10, 16, 0x4a3524, -0.86, 0.62, -0.10, 0, 0, Math.PI / 2),
    P_CYL(0.62, 0.62, 0.10, 16, 0x4a3524, 0.86, 0.62, -0.10, 0, 0, Math.PI / 2),
    P_CYL(0.18, 0.18, 0.12, 10, 0x8a6a45, -0.86, 0.62, -0.10, 0, 0, Math.PI / 2),
    P_CYL(0.18, 0.18, 0.12, 10, 0x8a6a45, 0.86, 0.62, -0.10, 0, 0, Math.PI / 2),
  ];
}

export { wheel, rickshawParts, sedanParts, pickupParts, cartParts, DARKP, GLASS, CHROME, LAMPC };
