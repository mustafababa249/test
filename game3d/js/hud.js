// HUD and minimap. Installed at the end of boot, once the world and the DOM are ready.
export function installHud(S) {
  const { car, tiles, DRIVABLE, mm, nearestLandmark, nearestPoi, landmarks, project } = S;
  const speedEl = document.querySelector('#speed b'), stName = document.querySelector('#stname'), lmEl = document.querySelector('#lm');
  const turnEl = document.querySelector('#turn'), turnTxt = document.querySelector('#turnTxt'), turnArrow = document.querySelector('#turnArrow');
  let hudT = 0, mapT = 0, lmT = 0;

function nearestRoadName() {
  let best = 1e9, name = '';
  const x = car.pos.x, z = car.pos.y;
  for (const t of tiles.values()) {
    for (const r of t.named) {
      for (let i = 0; i < r.p.length - 1; i++) {
        const ax = r.p[i][0], az = r.p[i][1], bx = r.p[i + 1][0], bz = r.p[i + 1][1];
        const dx = bx - ax, dz = bz - az;
        const L = dx * dx + dz * dz;
        let tt = L ? ((x - ax) * dx + (z - az) * dz) / L : 0;
        tt = Math.max(0, Math.min(1, tt));
        const d = Math.hypot(x - (ax + tt * dx), z - (az + tt * dz));
        if (d < best) { best = d; name = r.n; }
      }
    }
  }
  return best < 40 ? name : '';
}

function roadAheadHint() {
  const x = car.pos.x, z = car.pos.y;
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  let best = 1e9, bestE = null, bestI = 0, bestT = 0;
  for (const t of tiles.values()) {
    for (const e of t.all) {
      if (!DRIVABLE.has(e.c)) continue;
      const p = e.p;
      for (let i = 0; i < p.length - 1; i++) {
        const ax = p[i][0], az = p[i][1], bx = p[i + 1][0], bz = p[i + 1][1];
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
        let tt = L2 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0;
        tt = Math.max(0, Math.min(1, tt));
        const d = Math.hypot(x - (ax + tt * dx), z - (az + tt * dz));
        if (d < best) { best = d; bestE = e; bestI = i; bestT = tt; }
      }
    }
  }
  if (!bestE || best > 30) return null;
  const p = bestE.p;
  let i = bestI;
  let dx = p[i + 1][0] - p[i][0], dz = p[i + 1][1] - p[i][1];
  let L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
  let s = 1;
  if (dx * fx + dz * fz < 0) { s = -1; dx = -dx; dz = -dz; }
  let dist = s > 0 ? (1 - bestT) * L : bestT * L;
  let cum = 0, ldx = dx, ldz = dz;
  for (let guard = 0; guard < 60; guard++) {
    const ni = i + s;
    if (ni < 0 || ni >= p.length - 1) break;
    let ndx = p[ni + 1][0] - p[ni][0], ndz = p[ni + 1][1] - p[ni][1];
    const nL = Math.hypot(ndx, ndz) || 1; ndx /= nL; ndz /= nL;
    if (s < 0) { ndx = -ndx; ndz = -ndz; }
    const cross = ldz * ndx - ldx * ndz;
    cum += Math.atan2(cross, ldx * ndx + ldz * ndz);
    if (Math.abs(cum) > 0.42) return { d: Math.round(dist), side: cum < 0 ? 'right' : 'left' };
    ldx = ndx; ldz = ndz; i = ni; dist += nL;
    if (dist > 170) break;
  }
  return { d: 170, side: 'straight' };
}

function drawMinimap() {
  // The canvas is 156x156 in index.html; drawing a 184-wide disc into it pushed the
  // circle off-centre and left part of the compass showing the 3D scene through it.
  const S = (mm.canvas && mm.canvas.width) || 156, R = 340;
  mm.clearRect(0, 0, S, S);
  mm.fillStyle = '#171410';
  mm.beginPath(); mm.arc(S / 2, S / 2, S / 2, 0, 7); mm.fill();
  const sc = (S / 2) / R, cx = car.pos.x, cz = car.pos.y;
  mm.strokeStyle = 'rgba(228,212,176,.45)';
  mm.lineWidth = 1.3;
  mm.lineCap = 'round';
  for (const t of tiles.values()) {
    for (const entry of t.all) {
      const p = entry.p;
      mm.beginPath();
      for (let i = 0; i < p.length; i++) {
        const x = (p[i][0] - cx) * sc + S / 2, z = (p[i][1] - cz) * sc + S / 2;
        if (i === 0) mm.moveTo(x, z); else mm.lineTo(x, z);
      }
      mm.stroke();
    }
  }
  mm.fillStyle = 'rgba(224,176,79,.95)';
  for (const l of landmarks()) {
    const q = project(l.lat, l.lon);
    const x = (q[0] - cx) * sc + S / 2, z = (q[1] - cz) * sc + S / 2;
    if (x < 3 || z < 3 || x > S - 3 || z > S - 3) continue;
    mm.beginPath(); mm.arc(x, z, 2.6, 0, 7); mm.fill();
  }
  const hx = Math.sin(car.heading), hz = Math.cos(car.heading);
  mm.fillStyle = '#f0c464';
  mm.beginPath();
  mm.moveTo(S / 2 + hx * 12, S / 2 + hz * 12);
  mm.lineTo(S / 2 - hz * 8 - hx * 8, S / 2 + hx * 8 - hz * 8);
  mm.lineTo(S / 2 + hz * 8 - hx * 8, S / 2 - hx * 8 - hz * 8);
  mm.closePath(); mm.fill();
}

// ---- frame-time readout. Off by default, because a number on screen is not part of
// the game. Turn it on with ?fps=1 in the address, or by tapping the speed number five
// times in a row. It measures real frame intervals, not the clamped step the physics uses.
const perfEl = document.querySelector('#perf');
let perfOn = /[?&]fps=1/.test(location.search);
let perfFrames = [], perfLast = 0, perfShow = 0;
if (perfEl) {
  perfEl.style.display = perfOn ? 'block' : 'none';
  let taps = 0, tapT = 0;
  const spd = document.querySelector('#speed');
  if (spd) spd.addEventListener('pointerdown', () => {
    const now = performance.now();
    taps = (now - tapT < 900) ? taps + 1 : 1; tapT = now;
    if (taps >= 5) {
      taps = 0; perfOn = !perfOn; perfEl.style.display = perfOn ? 'block' : 'none';
      if (!perfOn) { perfFrames = []; perfLast = 0; }
    }
  });
  const tick = (t) => {
    if (perfOn) {
      if (perfLast) { perfFrames.push(t - perfLast); if (perfFrames.length > 90) perfFrames.shift(); }
      perfLast = t;
      if (perfFrames.length > 8 && t - perfShow > 350) {
        perfShow = t;
        const s = perfFrames.slice().sort((a, b) => a - b);
        const ms = s[Math.floor(s.length / 2)];
        perfEl.textContent = Math.round(1000 / ms) + ' fps · ' + ms.toFixed(1) + ' ms';
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function stepHud(dt) {
  hudT += dt; mapT += dt; lmT += dt;
  if (hudT > 0.12) {
    hudT = 0;
    speedEl.textContent = Math.round(car.speedKmh);
    stName.textContent = nearestRoadName() || 'شارع بدون اسم';
    const h = roadAheadHint();
    if (h) {
      const far = h.d >= 170;
      turnTxt.textContent = h.side === 'straight'
        ? (far ? 'على طول' : 'على طول ' + h.d + ' م')
        : (h.side === 'right' ? 'يمين ' : 'شمال ') + h.d + ' م';
      turnEl.classList.toggle('straight', h.side === 'straight');
      turnArrow.style.transform = h.side === 'right' ? 'rotate(-42deg)'
        : h.side === 'left' ? 'rotate(42deg)' : 'rotate(0deg)';
    } else { turnTxt.textContent = '—'; turnEl.classList.add('straight'); turnArrow.style.transform = 'rotate(0deg)'; }
  }
  if (mapT > 0.25) { mapT = 0; drawMinimap(); }
  if (lmT > 0.4) {
    lmT = 0;
    const n = nearestLandmark() || nearestPoi();
    if (n) { lmEl.textContent = n; lmEl.classList.add('on'); } else lmEl.classList.remove('on');
  }
}

  return { drawMinimap, stepHud, nearestRoadName, roadAheadHint };
}
