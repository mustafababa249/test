'use strict';
/* ركشة الخرطوم — لعبة سواقة عربية في شوارع الخرطوم.
   كل شيء مرسوم بالكود: لا صور ولا مكتبات خارجية. */
(function () {

  /* ====================== هندسة المدينة ====================== */
  const P = 560, RW = 150, COLS = 4, ROWS = 4;      // شبكة الأحياء وعرض الشارع
  const CITY_W = COLS * P + RW;                      // 2390
  const WATER_W = 520;
  const EAST_X0 = CITY_W + WATER_W;                  // 2910 (أم درمان)
  const EAST_COLS = 2;
  const WORLD_W = EAST_X0 + EAST_COLS * P + RW;      // 4180
  const WORLD_H = ROWS * P + RW;                     // 2390
  const BR_Y0 = 2 * P, BR_Y1 = BR_Y0 + RW;           // الكوبري

  const roadX = [], roadY = [];
  for (let i = 0; i <= COLS; i++) roadX.push(i * P + RW / 2);
  for (let i = 0; i <= EAST_COLS; i++) roadX.push(EAST_X0 + i * P + RW / 2);
  for (let j = 0; j <= ROWS; j++) roadY.push(j * P + RW / 2);

  function rnd(seed) { let s = (seed * 2654435761 + 12345) >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  /* الأحياء */
  const blocks = [];
  for (let i = 0; i < COLS; i++) for (let j = 0; j < ROWS; j++)
    blocks.push({ x: i * P + RW, y: j * P + RW, w: P - RW, h: P - RW, kind: (i === 1 && j === 1) ? 'souq' : 'city' });
  for (let i = 0; i < EAST_COLS; i++) for (let j = 0; j < ROWS; j++)
    blocks.push({ x: EAST_X0 + i * P + RW, y: j * P + RW, w: P - RW, h: P - RW, kind: 'east' });

  /* المباني، النخل، دكاكين السوق */
  const buildings = [], palms = [], stalls = [];
  const CITY_COLS = ['#c9a06a', '#b98d5f', '#d8b686', '#a87f57', '#cbb08a', '#b59a7a'];
  const EAST_COLS_C = ['#c08a5c', '#b07a4e', '#cda57a', '#a9714a'];

  blocks.forEach(function (b, bi) {
    const R = rnd(bi + 1);
    const m = 30, gap = 22;
    const inner = { x: b.x + m, y: b.y + m, w: b.w - 2 * m, h: b.h - 2 * m };
    if (b.kind === 'souq') {
      // سوق العربي: دكاكين صغيرة ملوّنة بدل العمارات
      for (let a = 0; a < 5; a++) for (let c = 0; c < 5; c++) {
        if (R() < 0.18) continue;
        const w = 56 + R() * 14, h = 52 + R() * 14;
        const x = inner.x + c * (inner.w / 5) + R() * 8;
        const y = inner.y + a * (inner.h / 5) + R() * 8;
        stalls.push({ x: x, y: y, w: w, h: h, c: ['#d9534f', '#e8a33d', '#4e9a6b', '#3f7fb5', '#a86bb0', '#e0d05a'][(R() * 6) | 0], a: R() * 6 });
      }
    } else {
      const cw = (inner.w - gap) / 2, ch = (inner.h - gap) / 2;
      for (let a = 0; a < 2; a++) for (let c = 0; c < 2; c++) {
        if (R() < 0.12) continue;
        const pad = 3 + R() * 9;
        const x = inner.x + c * (cw + gap) + pad, y = inner.y + a * (ch + gap) + pad;
        const w = cw - pad * 2 - R() * 10, h = ch - pad * 2 - R() * 10;
        const pal = b.kind === 'east' ? EAST_COLS_C : CITY_COLS;
        buildings.push({ x: x, y: y, w: w, h: h, c: pal[(R() * pal.length) | 0], roof: R(), tall: b.kind === 'city' });
      }
    }
    // نخل على الأركان
    const corners = [[b.x + 16, b.y + 16], [b.x + b.w - 16, b.y + 16], [b.x + 16, b.y + b.h - 16], [b.x + b.w - 16, b.y + b.h - 16]];
    corners.forEach(function (p) { if (R() < 0.72) palms.push({ x: p[0], y: p[1], r: 13 + R() * 5 }); });
  });

  /* الأسفلت */
  const roadRects = [];
  roadY.forEach(function (y) {
    roadRects.push({ x: 0, y: y - RW / 2, w: CITY_W, h: RW });
    roadRects.push({ x: EAST_X0, y: y - RW / 2, w: WORLD_W - EAST_X0, h: RW });
  });
  roadX.forEach(function (x) { roadRects.push({ x: x - RW / 2, y: 0, w: RW, h: WORLD_H }); });
  roadRects.push({ x: CITY_W - 4, y: BR_Y0, w: WATER_W + 8, h: RW });   // الكوبري

  /* خطوط منتصف الشارع */
  const dashes = [];
  roadY.forEach(function (y) {
    for (let k = 0; k < roadX.length - 1; k++) {
      const a = roadX[k] + RW / 2 + 10, b = roadX[k + 1] - RW / 2 - 10;
      if (b > a) dashes.push({ x1: a, y1: y, x2: b, y2: y });
    }
  });
  roadX.forEach(function (x) {
    for (let k = 0; k < roadY.length - 1; k++) {
      const a = roadY[k] + RW / 2 + 10, b = roadY[k + 1] - RW / 2 - 10;
      if (b > a) dashes.push({ x1: x, y1: a, x2: x, y2: b });
    }
  });

  /* المسارات اللي بلف حولها السيارات */
  const loops = blocks.map(function (b) {
    const o = 36;
    return [{ x: b.x - o, y: b.y - o }, { x: b.x + b.w + o, y: b.y - o },
            { x: b.x + b.w + o, y: b.y + b.h + o }, { x: b.x - o, y: b.y + b.h + o }];
  });

  /* العوائق الصلبة: المباني + النيل (غير الكوبري) */
  /* العوائق: حدود الأحياء (الرصيف) + النيل. كده العربية عمرها ما تدخل جوّه حوش وتتزنق */
  const solids = blocks.map(function (b) { return { x: b.x, y: b.y, w: b.w, h: b.h }; });
  solids.push({ x: CITY_W, y: 0, w: WATER_W, h: BR_Y0 });
  solids.push({ x: CITY_W, y: BR_Y1, w: WATER_W, h: WORLD_H - BR_Y1 });

  /* المعالم: وجهات الركاب */
  const LM = [
    { name: 'سوق العربي', x: roadX[1], y: roadY[1] },
    { name: 'شارع النيل', x: roadX[4], y: roadY[3] },
    { name: 'كوبري النيل', x: (CITY_W + EAST_X0) / 2, y: roadY[2] },
    { name: 'أم درمان', x: roadX[6], y: roadY[1] },
    { name: 'سوق أم درمان', x: roadX[7], y: roadY[3] },
    { name: 'جامعة الخرطوم', x: roadX[0], y: roadY[3] },
    { name: 'المقرن', x: roadX[4], y: roadY[0] },
    { name: 'بري المحطة', x: roadX[2], y: roadY[0] },
    { name: 'شارع الجمهورية', x: roadX[2], y: roadY[4] },
    { name: 'الحلة الجديدة', x: roadX[5], y: roadY[3] },
    { name: 'المستشفى العسكري', x: roadX[3], y: roadY[2] },
    { name: 'سوق ليبيا', x: roadX[5], y: roadY[0] }
  ];

  /* ====================== حالة اللعبة ====================== */
  const S = {
    mode: 'menu',        // menu | drive | paused | workshop
    day: 1,
    timeLeft: 200,
    cash: 0,
    dayCash: 0,
    damage: 0,
    rides: 0,
    best: 0,
    bestDay: 1,
    dayStartCash: 0,
    msg: '',
    over: false
  };
  try {
    S.best = +(localStorage.getItem('rickshaw.best') || 0) || 0;
    S.bestDay = +(localStorage.getItem('rickshaw.bestDay') || 1) || 1;
  } catch (e) {}

  const car = { x: roadX[2], y: roadY[2], a: 0, v: 0, steer: 0, skid: 0, hit: 0, wallCd: 0 };
  const cam = { x: car.x, y: car.y, zoom: 0.7, shake: 0 };

  const job = { state: 'none', pick: null, dest: null, timer: 0, rideT: 0, fare: 0, name: '', waiting: 0 };
  let traffic = [], peds = [], toasts = [], dust = [], marks = [];

  const input = { left: false, right: false, gas: false, brake: false, hand: false };

  /* ====================== الصوت ====================== */
  let actx = null, muted = false;
  function audio() {
    if (muted) return null;
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; } }
    if (actx && actx.state === 'suspended') actx.resume().catch(function () {});
    return actx;
  }
  function beep(freq, dur, type, vol) {
    const ac = audio(); if (!ac) return;
    try {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'square'; o.frequency.value = freq;
      g.gain.value = 0.0001;
      o.connect(g); g.connect(ac.destination);
      const t = ac.currentTime;
      g.gain.exponentialRampToValueAtTime(vol || 0.06, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  }
  const sfx = {
    pick: function () { beep(520, 0.09, 'triangle', 0.07); setTimeout(function () { beep(700, 0.12, 'triangle', 0.07); }, 90); },
    drop: function () { beep(680, 0.1, 'sine', 0.08); setTimeout(function () { beep(880, 0.16, 'sine', 0.08); }, 100); },
    crash: function () { beep(120, 0.18, 'sawtooth', 0.09); },
    bump: function () { beep(90, 0.1, 'square', 0.05); }
  };

  /* ====================== أدوات ====================== */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function dist(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }
  function hitRect(x, y, r, rect) {
    const nx = clamp(x, rect.x, rect.x + rect.w), ny = clamp(y, rect.y, rect.y + rect.h);
    const dx = x - nx, dy = y - ny;
    return dx * dx + dy * dy < r * r;
  }
  function solidAt(x, y, r) {
    if (x < 8 || y < 8 || x > WORLD_W - 8 || y > WORLD_H - 8) return true;
    for (let i = 0; i < solids.length; i++) if (hitRect(x, y, r, solids[i])) return true;
    return false;
  }
  function onSidewalk(x, y) {
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (x > b.x - 6 && x < b.x + b.w + 6 && y > b.y - 6 && y < b.y + b.h + 6) return true;
    }
    return false;
  }
  function toast(text, color) { toasts.push({ text: text, c: color || '#fff', t: 0, life: 2.4 }); }
  function puff(x, y, n, col) {
    for (let i = 0; i < n; i++) dust.push({ x: x, y: y, vx: (Math.random() - 0.5) * 90, vy: (Math.random() - 0.5) * 90, r: 2 + Math.random() * 4, t: 0, life: 0.6 + Math.random() * 0.5, c: col || '#d8c8a4' });
  }

  /* ====================== حركة المرور ====================== */
  function spawnTraffic(n) {
    traffic = [];
    const colors = ['#c8453c', '#3b6ea5', '#e0e0e0', '#2f2f38', '#d8a63a', '#4b8b6a', '#8e6bb0'];
    for (let i = 0; i < n; i++) {
      const li = (Math.random() * loops.length) | 0;
      const loop = loops[li];
      const start = loop[(Math.random() * 4) | 0];
      traffic.push({
        loop: loop, idx: (loop.indexOf(start) + 1) % 4, x: start.x, y: start.y,
        spd: 95 + Math.random() * 70 + S.day * 6, c: colors[(Math.random() * colors.length) | 0], a: 0
      });
    }
  }
  function spawnPeds(n) {
    peds = [];
    for (let i = 0; i < n; i++) {
      const b = blocks[(Math.random() * blocks.length) | 0];
      const side = (Math.random() * 4) | 0, off = 22;
      let x0, y0, x1, y1;
      if (side === 0) { x0 = b.x + 50; y0 = b.y - off; x1 = b.x + b.w - 50; y1 = b.y - off; }
      else if (side === 1) { x0 = b.x + b.w + off; y0 = b.y + 50; x1 = b.x + b.w + off; y1 = b.y + b.h - 50; }
      else if (side === 2) { x0 = b.x + 50; y0 = b.y + b.h + off; x1 = b.x + b.w - 50; y1 = b.y + b.h + off; }
      else { x0 = b.x - off; y0 = b.y + 50; x1 = b.x - off; y1 = b.y + b.h - 50; }
      peds.push({
        x: x0, y: y0, x0: x0, y0: y0, x1: x1, y1: y1, t: Math.random(), dir: Math.random() < 0.5 ? 1 : -1,
        spd: 26 + Math.random() * 26, c: ['#2f4a6b', '#7b3b3b', '#3f6b4a', '#6b5a2f', '#4a3f6b'][(Math.random() * 5) | 0],
        cd: 0, flee: 0, fx: 0, fy: 0
      });
    }
  }

  /* ====================== الركاب ====================== */
  /* مكان على حافة الشارع، بعيد عن العربية، وبرّه النيل */
  function roadSpot() {
    for (let tries = 0; tries < 120; tries++) {
      const vert = Math.random() < 0.5;
      const rx = roadX[(Math.random() * roadX.length) | 0];
      const ry = roadY[(Math.random() * roadY.length) | 0];
      const along = 70 + Math.random() * (P - 140);
      const side = Math.random() < 0.5 ? -1 : 1;
      const off = side * (RW / 2 - 14);
      const x = vert ? rx + off : rx + along;
      const y = vert ? ry + along : ry + off;
      if (x < 40 || x > WORLD_W - 40 || y < 40 || y > WORLD_H - 40) continue;
      if (x > CITY_W - 30 && x < EAST_X0 + 30 && !(y > BR_Y0 && y < BR_Y1)) continue;
      if (dist(x, y, car.x, car.y) < 430) continue;
      return { x: x, y: y };
    }
    return { x: roadX[1], y: roadY[1] };
  }
  function newPassenger() {
    const spot = roadSpot();
    let best = LM[0], bd = 1e9;
    for (let i = 0; i < LM.length; i++) {
      const d = dist(LM[i].x, LM[i].y, spot.x, spot.y);
      if (d < bd) { bd = d; best = LM[i]; }
    }
    job.state = 'waiting';
    job.pick = { x: spot.x, y: spot.y, name: best.name };
    job.dest = null; job.timer = 0; job.waiting = 0;
    toast('زول بيشاور لك في ' + best.name, '#ffe08a');
  }
  function setDestination() {
    const from = job.pick;
    const far = LM.filter(function (l) { return dist(l.x, l.y, from.x, from.y) > 900; });
    const pool = far.length ? far : LM;
    const d = pool[(Math.random() * pool.length) | 0];
    job.dest = { x: d.x, y: d.y, name: d.name };
    job.state = 'riding';
    job.rideT = 0;
    job.fare = 0;
    toast('يلا: ' + d.name, '#9fe0b0');
  }
  function deliver() {
    const d = dist(job.pick.x, job.pick.y, job.dest.x, job.dest.y);
    const base = 15 + Math.round(d / 70) * 5;
    const bonus = Math.max(0, Math.round(30 - job.rideT * 1.1));
    const fare = base + bonus;
    S.cash += fare; S.dayCash += fare; S.rides++;
    job.state = 'none'; job.timer = 0;
    toast('وصلت! الأجرة ' + fare + ' جنيه', '#ffe08a');
    sfx.drop();
    puff(car.x, car.y, 8, '#ffe08a');
    setTimeout(function () { if (S.mode === 'drive' && job.state === 'none') newPassenger(); }, 1200);
  }

  /* ====================== التصادمات ====================== */
  function crash(power, kind) {
    const dmg = kind === 'ped' ? 14 : Math.min(16, Math.max(3, power));
    S.damage = Math.min(100, S.damage + dmg);
    car.hit = 0.35; cam.shake = kind === 'ped' ? 10 : 7;
    sfx.crash();
    if (kind === 'ped') { toast('خبطة زول! خفّف السرعة', '#ff9c8a'); S.timeLeft = Math.max(0, S.timeLeft - 4); }
    else toast('خبطة! الركشة اتأذت', '#ff9c8a');
    puff(car.x, car.y, 10, '#c9b48f');
    if (S.damage >= 100 && !S.over) breakdown();
  }
  function breakdown() {
    S.over = true;
    S.cash = Math.max(0, S.cash - 20);
    S.damage = 100;
    toast('الركشة عطلت! سحبوها للورشة', '#ff9c8a');
    setTimeout(function () { if (S.mode === 'drive') openWorkshop(true); }, 900);
  }

  /* ====================== التحديث ====================== */
  const MAXV = 305, ACC = 250, BRK = 430, REV = 105, TURN = 2.55;

  function update(dt) {
    if (S.mode !== 'drive') return;

    S.timeLeft -= dt;
    if (S.timeLeft <= 0) { S.timeLeft = 0; openWorkshop(false); return; }

    /* steering */
    const want = (input.left ? -1 : 0) + (input.right ? 1 : 0);
    car.steer += (want - car.steer) * Math.min(1, dt * 11);

    /* gas / brake */
    if (input.gas) car.v += ACC * dt;
    if (input.brake) {
      if (car.v > 4) car.v -= BRK * dt;
      else car.v = Math.max(-REV, car.v - ACC * 0.55 * dt);
    }
    if (!input.gas && !input.brake) car.v -= car.v * 1.15 * dt;
    if (input.hand) car.v -= car.v * 3.4 * dt;
    if (onSidewalk(car.x, car.y)) car.v -= car.v * 1.8 * dt;
    car.v = clamp(car.v, -REV, MAXV);

    /* turning */
    const grip = input.hand ? 0.55 : 1;
    const sp = Math.abs(car.v);
    const dirSign = car.v < -5 ? -1 : 1;   /* عند الوقوف: اللف دايماً زي ما بتمشي لقدّام */
    /* كل ما السرعة زادت، اللف بيبقى أهدى عشان السواقة تبقى مريحة بالإيد */
    const turnRate = TURN * (0.5 + 0.5 * (1 - Math.min(1, sp / MAXV)));
    car.a += car.steer * turnRate * grip * dt * Math.max(0.3, Math.min(1, sp / 95)) * dirSign;

    /* movement + collision */
    const r = 15;
    const nx = car.x + Math.cos(car.a) * car.v * dt;
    const ny = car.y + Math.sin(car.a) * car.v * dt;
    const before = Math.abs(car.v);
    car.wallCd = Math.max(0, car.wallCd - dt);
    const wallHit = function () {
      if (before > 95 && car.wallCd <= 0) { car.wallCd = 0.8; crash(clamp((before - 95) / 30, 1, 9), 'wall'); }
      else if (before > 40) sfx.bump();
      car.v = before > 40 ? car.v * -0.18 : 0;
    };
    if (!solidAt(nx, car.y, r)) car.x = nx; else wallHit();
    if (!solidAt(car.x, ny, r)) car.y = ny; else wallHit();
    /* لو العربية اتزنقت جوّه عائق، زحّها لبرّه */
    if (solidAt(car.x, car.y, r)) {
      for (let i = 0; i < 16 && solidAt(car.x, car.y, r); i++) {
        const ang = i * Math.PI / 8;
        for (let step = 5; step <= 40; step += 5) {
          const px = car.x + Math.cos(ang) * step, py = car.y + Math.sin(ang) * step;
          if (!solidAt(px, py, r)) { car.x = px; car.y = py; car.v = 0; break; }
        }
      }
    }

    /* skid marks */
    if (input.hand && sp > 90) {
      marks.push({ x: car.x, y: car.y, a: car.a, t: 0 });
      if (marks.length > 90) marks.shift();
    }
    if (sp > 200 && Math.random() < 0.25) puff(car.x - Math.cos(car.a) * 18, car.y - Math.sin(car.a) * 18, 1, '#cdbb95');

    /* traffic */
    for (let i = 0; i < traffic.length; i++) {
      const t = traffic[i];
      const wp = t.loop[t.idx];
      const dx = wp.x - t.x, dy = wp.y - t.y, dd = Math.hypot(dx, dy);
      if (dd < 10) { t.idx = (t.idx + 1) % 4; }
      else {
        t.x += dx / dd * t.spd * dt; t.y += dy / dd * t.spd * dt;
        t.a = Math.atan2(dy, dx);
      }
      const d2 = dist(t.x, t.y, car.x, car.y);
      if (d2 < 36) {
        const push = 36 - d2;
        const ang = Math.atan2(car.y - t.y, car.x - t.x);
        car.x += Math.cos(ang) * push; car.y += Math.sin(ang) * push;
        if (car.hit <= 0) { crash(4 + sp / 30, 'car'); car.v *= -0.3; }
      }
    }

    /* pedestrians */
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      p.cd = Math.max(0, p.cd - dt);
      if (p.flee > 0) {
        p.flee -= dt; p.x += p.fx * dt; p.y += p.fy * dt;
      } else {
        p.t += p.dir * p.spd * dt / Math.max(40, dist(p.x0, p.y0, p.x1, p.y1));
        if (p.t > 1) { p.t = 1; p.dir = -1; } else if (p.t < 0) { p.t = 0; p.dir = 1; }
        p.x = p.x0 + (p.x1 - p.x0) * p.t;
        p.y = p.y0 + (p.y1 - p.y0) * p.t;
      }
      if (p.cd <= 0 && dist(p.x, p.y, car.x, car.y) < 24 && Math.abs(car.v) > 25) {
        p.cd = 3; p.flee = 1.1;
        const ang = Math.atan2(p.y - car.y, p.x - car.x);
        p.fx = Math.cos(ang) * 70; p.fy = Math.sin(ang) * 70;
        crash(0, 'ped');
      }
    }

    /* job */
    if (job.state === 'waiting') {
      job.waiting += dt;
      const d = dist(car.x, car.y, job.pick.x, job.pick.y);
      if (d < 88 && Math.abs(car.v) < 28) {
        job.timer += dt;
        if (job.timer > 0.45) { sfx.pick(); setDestination(); }
      } else job.timer = 0;
    } else if (job.state === 'riding') {
      job.rideT += dt;
      const d = dist(car.x, car.y, job.dest.x, job.dest.y);
      if (d < 92 && Math.abs(car.v) < 28) {
        job.timer += dt;
        if (job.timer > 0.45) deliver();
      } else job.timer = 0;
    } else if (job.state === 'none') {
      job.timer += dt;
      if (job.timer > 1.6) newPassenger();
    }

    /* effects */
    car.hit = Math.max(0, car.hit - dt);
    cam.shake = Math.max(0, cam.shake - dt * 26);
    for (let i = toasts.length - 1; i >= 0; i--) { toasts[i].t += dt; if (toasts[i].t > toasts[i].life) toasts.splice(i, 1); }
    for (let i = dust.length - 1; i >= 0; i--) {
      const d = dust[i]; d.t += dt; d.x += d.vx * dt; d.y += d.vy * dt; d.vx *= 0.96; d.vy *= 0.96;
      if (d.t > d.life) dust.splice(i, 1);
    }
    for (let i = marks.length - 1; i >= 0; i--) { marks[i].t += dt; if (marks[i].t > 8) marks.splice(i, 1); }

    /* camera */
    cam.x += (car.x - cam.x) * Math.min(1, dt * 5.5);
    cam.y += (car.y - cam.y) * Math.min(1, dt * 5.5);

    updateHud();
  }

  /* ====================== الرسم ====================== */
  const cv = document.getElementById('game');
  const ctx = cv.getContext('2d');
  let VW = 390, VH = 844, DPR = 1;

  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    const r = cv.getBoundingClientRect();
    VW = Math.round(r.width) || window.innerWidth;
    VH = Math.round(r.height) || window.innerHeight;
    cv.width = Math.round(VW * DPR); cv.height = Math.round(VH * DPR);
    cam.zoom = clamp(Math.max(VW / 560, VH / 1020), 0.55, 1.15);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('load', resize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });

  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  function drawGround(c, t) {
    const z = cam.zoom;
    const hw = VW / 2 / z, hh = VH / 2 / z;
    const x0 = cam.x - hw - 220, x1 = cam.x + hw + 220, y0 = cam.y - hh - 220, y1 = cam.y + hh + 220;

    /* رمل */
    c.fillStyle = '#d9c8a4';
    c.fillRect(x0, y0, x1 - x0, y1 - y0);

    /* النيل */
    const wx0 = Math.max(CITY_W, x0), wx1 = Math.min(EAST_X0, x1);
    if (wx1 > wx0) {
      const g = c.createLinearGradient(wx0, 0, wx1, 0);
      g.addColorStop(0, '#2b6d8a'); g.addColorStop(0.5, '#2f7f9e'); g.addColorStop(1, '#2b6d8a');
      c.fillStyle = g;
      c.fillRect(wx0, y0, wx1 - wx0, y1 - y0);
      c.strokeStyle = 'rgba(255,255,255,.16)'; c.lineWidth = 2;
      for (let y = Math.floor(y0 / 46) * 46; y < y1; y += 46) {
        c.beginPath();
        for (let x = wx0; x < wx1; x += 26) {
          const yy = y + Math.sin((x + t * 24) / 42) * 4;
          if (x === wx0) c.moveTo(x, yy); else c.lineTo(x, yy);
        }
        c.stroke();
      }
    }

    /* الأسفلت */
    c.fillStyle = '#3c3c42';
    for (let i = 0; i < roadRects.length; i++) {
      const r = roadRects[i];
      if (r.x > x1 || r.x + r.w < x0 || r.y > y1 || r.y + r.h < y0) continue;
      c.fillRect(r.x, r.y, r.w, r.h);
    }

    /* أرصفة */
    c.fillStyle = '#bfae8d';
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.x > x1 || b.x + b.w < x0 || b.y > y1 || b.y + b.h < y0) continue;
      c.fillRect(b.x - 10, b.y - 10, b.w + 20, b.h + 20);
    }

    /* خطوط الشارع */
    c.strokeStyle = 'rgba(240,232,200,.55)';
    c.lineWidth = 3; c.setLineDash([26, 26]);
    for (let i = 0; i < dashes.length; i++) {
      const d = dashes[i];
      if (Math.max(d.x1, d.x2) < x0 || Math.min(d.x1, d.x2) > x1 || Math.max(d.y1, d.y2) < y0 || Math.min(d.y1, d.y2) > y1) continue;
      c.beginPath(); c.moveTo(d.x1, d.y1); c.lineTo(d.x2, d.y2); c.stroke();
    }
    c.setLineDash([]);

    /* كوبري */
    if (BR_Y1 > y0 && BR_Y0 < y1) {
      c.fillStyle = '#8a8378';
      c.fillRect(CITY_W - 6, BR_Y0, WATER_W + 12, RW);
      c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(CITY_W, BR_Y0 + 10); c.lineTo(EAST_X0, BR_Y0 + 10);
      c.moveTo(CITY_W, BR_Y1 - 10); c.lineTo(EAST_X0, BR_Y1 - 10); c.stroke();
      c.strokeStyle = 'rgba(240,232,200,.5)'; c.lineWidth = 3; c.setLineDash([26, 26]);
      c.beginPath(); c.moveTo(CITY_W, (BR_Y0 + BR_Y1) / 2); c.lineTo(EAST_X0, (BR_Y0 + BR_Y1) / 2); c.stroke();
      c.setLineDash([]);
    }

    /* عمارات */
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.x > x1 || b.x + b.w < x0 || b.y > y1 || b.y + b.h < y0) continue;
      c.fillStyle = 'rgba(60,45,30,.22)';
      c.fillRect(b.x + 5, b.y + 6, b.w, b.h);
      c.fillStyle = b.c;
      c.fillRect(b.x, b.y, b.w, b.h);
      c.fillStyle = 'rgba(255,255,255,.13)';
      c.fillRect(b.x + 5, b.y + 5, b.w - 10, 7);
      c.fillStyle = 'rgba(0,0,0,.13)';
      c.fillRect(b.x + b.w - 16, b.y + 12, 9, b.h - 24);
      c.fillStyle = 'rgba(40,30,20,.55)';
      for (let k = 0; k < 3; k++) c.fillRect(b.x + 10 + k * 18, b.y + b.h - 16, 8, 8);
    }

    /* دكاكين السوق */
    for (let i = 0; i < stalls.length; i++) {
      const s = stalls[i];
      if (s.x > x1 || s.x + s.w < x0 || s.y > y1 || s.y + s.h < y0) continue;
      c.fillStyle = 'rgba(60,45,30,.25)';
      c.fillRect(s.x + 3, s.y + 4, s.w, s.h);
      c.fillStyle = '#efe6d2'; c.fillRect(s.x, s.y, s.w, s.h);
      c.fillStyle = s.c; c.fillRect(s.x + 3, s.y + 3, s.w - 6, s.h * 0.55);
      c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(s.x + 6, s.y + s.h * 0.62, s.w - 12, 6);
    }

    /* نخل */
    for (let i = 0; i < palms.length; i++) {
      const p = palms[i];
      if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
      c.fillStyle = 'rgba(50,40,25,.2)';
      c.beginPath(); c.arc(p.x + 3, p.y + 4, p.r, 0, 6.284); c.fill();
      c.fillStyle = '#3f7a45';
      c.beginPath(); c.arc(p.x, p.y, p.r, 0, 6.284); c.fill();
      c.fillStyle = '#4f9455';
      c.beginPath(); c.arc(p.x - 2, p.y - 2, p.r * 0.55, 0, 6.284); c.fill();
    }
  }

  function drawTrafficCar(c, t) {
    c.save(); c.translate(t.x, t.y); c.rotate(t.a);
    c.fillStyle = 'rgba(0,0,0,.25)'; rr(c, -18, -8, 40, 20, 6); c.fill();
    c.fillStyle = t.c; rr(c, -20, -10, 40, 20, 6); c.fill();
    c.fillStyle = 'rgba(255,255,255,.35)'; rr(c, -6, -7, 14, 14, 4); c.fill();
    c.fillStyle = 'rgba(20,20,25,.8)'; rr(c, 10, -6, 8, 12, 3); c.fill();
    c.fillStyle = '#ffe9a8'; c.fillRect(19, -8, 3, 4); c.fillRect(19, 4, 3, 4);
    c.restore();
  }
  function drawPed(c, p) {
    c.fillStyle = 'rgba(40,30,20,.25)';
    c.beginPath(); c.ellipse(p.x + 2, p.y + 6, 7, 4, 0, 0, 6.284); c.fill();
    c.fillStyle = p.c;
    c.beginPath(); c.arc(p.x, p.y, 7, 0, 6.284); c.fill();
    c.fillStyle = '#e8c9a0';
    c.beginPath(); c.arc(p.x, p.y, 3.6, 0, 6.284); c.fill();
  }
  function drawPassenger(c, p, t) {
    const bob = Math.sin(t * 6) * 2;
    c.fillStyle = 'rgba(40,30,20,.28)';
    c.beginPath(); c.ellipse(p.x + 2, p.y + 7, 8, 4, 0, 0, 6.284); c.fill();
    c.fillStyle = '#f2c14e';
    c.beginPath(); c.arc(p.x, p.y + bob, 8.5, 0, 6.284); c.fill();
    c.fillStyle = '#e8c9a0';
    c.beginPath(); c.arc(p.x, p.y + bob, 4.4, 0, 6.284); c.fill();
    /* إيد بيشاور */
    c.strokeStyle = '#f2c14e'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(p.x + 5, p.y + bob); c.lineTo(p.x + 13, p.y + bob - 6 + Math.sin(t * 9) * 2); c.stroke();
    /* فقاعة */
    const yy = p.y - 26 + Math.sin(t * 4) * 2;
    c.fillStyle = 'rgba(255,255,255,.94)';
    rr(c, p.x - 22, yy - 13, 44, 22, 8); c.fill();
    c.fillStyle = '#1d2730';
    c.font = 'bold 13px system-ui,Tahoma,sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.direction = 'rtl';
    c.fillText('ركشة!', p.x, yy - 2);
  }
  function drawDest(c, t) {
    const d = job.dest;
    const pulse = 0.6 + Math.sin(t * 3.4) * 0.35;
    c.save();
    c.strokeStyle = 'rgba(255,196,64,' + (0.35 + pulse * 0.4) + ')';
    c.lineWidth = 5;
    c.beginPath(); c.arc(d.x, d.y, 40 + pulse * 14, 0, 6.284); c.stroke();
    c.fillStyle = 'rgba(255,196,64,.22)';
    c.beginPath(); c.arc(d.x, d.y, 40, 0, 6.284); c.fill();
    c.strokeStyle = '#ffe9a8'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(d.x, d.y); c.lineTo(d.x, d.y - 34); c.stroke();
    c.fillStyle = '#e5533d';
    c.beginPath(); c.moveTo(d.x, d.y - 34); c.lineTo(d.x + 22, d.y - 28); c.lineTo(d.x, d.y - 22); c.closePath(); c.fill();
    c.fillStyle = 'rgba(12,18,24,.8)';
    c.font = 'bold 15px system-ui,Tahoma,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl';
    const w = c.measureText(d.name).width + 20;
    rr(c, d.x - w / 2, d.y - 66, w, 24, 8); c.fill();
    c.fillStyle = '#ffe9a8'; c.fillText(d.name, d.x, d.y - 54);
    c.restore();
  }
  function drawRickshaw(c) {
    c.save(); c.translate(car.x, car.y); c.rotate(car.a);
    c.fillStyle = 'rgba(0,0,0,.28)';
    rr(c, -26, -11, 58, 30, 10); c.fill();
    c.fillStyle = '#15151a';
    c.fillRect(-21, -20, 18, 9); c.fillRect(-21, 11, 18, 9); c.fillRect(15, -6, 11, 12);
    c.fillStyle = car.hit > 0 ? '#ff9a86' : '#f0b429';
    rr(c, -27, -15, 54, 30, 9); c.fill();
    c.fillStyle = '#2f6f4f';
    rr(c, -20, -12, 31, 24, 7); c.fill();
    c.fillStyle = 'rgba(255,255,255,.18)';
    rr(c, -16, -9, 23, 7, 4); c.fill();
    c.fillStyle = '#e9dfc8';
    c.beginPath(); c.arc(18, 0, 5, 0, 6.284); c.fill();
    c.fillStyle = '#fff0be';
    c.fillRect(25, -12, 4, 5); c.fillRect(25, 7, 4, 5);
    c.fillStyle = 'rgba(20,20,25,.22)';
    c.fillRect(-26, 12, 50, 3);
    c.restore();
  }

  function drawToasts() {
    const c = ctx;
    c.save();
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl';
    for (let i = 0; i < toasts.length; i++) {
      const t = toasts[i];
      const k = t.t < 0.2 ? t.t / 0.2 : (t.t > t.life - 0.5 ? (t.life - t.t) / 0.5 : 1);
      c.globalAlpha = Math.max(0, Math.min(1, k));
      c.font = 'bold 15px system-ui,Tahoma,sans-serif';
      const w = c.measureText(t.text).width + 28;
      const y = VH * 0.30 - i * 40;
      c.fillStyle = 'rgba(10,16,22,.82)';
      rr(c, VW / 2 - w / 2, y - 17, w, 34, 12); c.fill();
      c.fillStyle = t.c;
      c.fillText(t.text, VW / 2, y);
    }
    c.globalAlpha = 1;
    c.restore();
  }

  const mini = document.getElementById('mini');
  const mctx = mini.getContext('2d');
  function drawMini() {
    const W = mini.width, H = mini.height;
    mctx.clearRect(0, 0, W, H);
    const sx = W / WORLD_W, sy = H / WORLD_H;
    mctx.fillStyle = 'rgba(20,28,36,.55)';
    mctx.fillRect(0, 0, W, H);
    mctx.fillStyle = 'rgba(47,127,158,.85)';
    mctx.fillRect(CITY_W * sx, 0, WATER_W * sx, H);
    mctx.strokeStyle = 'rgba(220,225,230,.45)';
    mctx.lineWidth = 2;
    roadX.forEach(function (x) { mctx.beginPath(); mctx.moveTo(x * sx, 0); mctx.lineTo(x * sx, H); mctx.stroke(); });
    roadY.forEach(function (y) { mctx.beginPath(); mctx.moveTo(0, y * sy); mctx.lineTo(W, y * sy); mctx.stroke(); });
    if (job.dest) {
      mctx.fillStyle = '#ff5f45';
      mctx.beginPath(); mctx.arc(job.dest.x * sx, job.dest.y * sy, 5, 0, 6.284); mctx.fill();
    }
    if (job.state === 'waiting' && job.pick) {
      mctx.fillStyle = '#7be08c';
      mctx.beginPath(); mctx.arc(job.pick.x * sx, job.pick.y * sy, 4.5, 0, 6.284); mctx.fill();
    }
    mctx.fillStyle = '#ffd34d';
    mctx.beginPath(); mctx.arc(car.x * sx, car.y * sy, 5.5, 0, 6.284); mctx.fill();
    mctx.strokeStyle = '#1a1a1a'; mctx.lineWidth = 1.5; mctx.stroke();
  }

  function draw(t) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#0f1519'; ctx.fillRect(0, 0, VW, VH);
    const z = cam.zoom;
    const sh = cam.shake;
    ctx.save();
    ctx.translate(VW / 2 + (sh ? (Math.random() - 0.5) * sh : 0), VH / 2 + (sh ? (Math.random() - 0.5) * sh : 0));
    ctx.scale(z, z);
    ctx.translate(-cam.x, -cam.y);

    drawGround(ctx, t);

    /* آثار الكفرات */
    ctx.strokeStyle = 'rgba(25,25,28,.35)'; ctx.lineWidth = 4;
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      ctx.globalAlpha = Math.max(0, 1 - m.t / 8);
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x - Math.cos(m.a) * 8, m.y - Math.sin(m.a) * 8); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      if (Math.abs(p.x - cam.x) > VW / z || Math.abs(p.y - cam.y) > VH / z) continue;
      drawPed(ctx, p);
    }
    for (let i = 0; i < traffic.length; i++) {
      const tc = traffic[i];
      if (Math.abs(tc.x - cam.x) > VW / z || Math.abs(tc.y - cam.y) > VH / z) continue;
      drawTrafficCar(ctx, tc);
    }
    if (job.state === 'waiting' && job.pick) drawPassenger(ctx, job.pick, t);
    if (job.state === 'riding' && job.dest) drawDest(ctx, t);

    for (let i = 0; i < dust.length; i++) {
      const d = dust[i];
      ctx.globalAlpha = Math.max(0, 1 - d.t / d.life) * 0.6;
      ctx.fillStyle = d.c;
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.284); ctx.fill();
    }
    ctx.globalAlpha = 1;

    drawRickshaw(ctx);
    ctx.restore();

    drawToasts();
    drawMini();
  }

  /* ====================== الواجهة ====================== */
  const el = {
    hud: document.getElementById('hud'), screen: document.getElementById('screen'),
    day: document.getElementById('hDay'), time: document.getElementById('hTime'),
    cash: document.getElementById('hCash'), dmg: document.getElementById('dmgFill'),
    job: document.getElementById('jobline'), compass: document.getElementById('compass'),
    arrow: document.getElementById('arrowWrap'), dist: document.getElementById('dist'),
    controls: document.getElementById('controls')
  };

  function fmtTime(s) {
    s = Math.max(0, Math.ceil(s));
    const m = Math.floor(s / 60), ss = s % 60;
    return m + ':' + (ss < 10 ? '0' : '') + ss;
  }
  function updateHud() {
    el.day.textContent = S.day;
    el.time.textContent = fmtTime(S.timeLeft);
    el.cash.textContent = S.cash;
    el.dmg.style.transform = 'scaleX(' + (S.damage / 100).toFixed(3) + ')';
    let target = null, line = 'دور على زول يشاور لك';
    if (job.state === 'waiting' && job.pick) { target = job.pick; line = 'الزول في ' + job.pick.name + ' — وقّف جنبه'; }
    else if (job.state === 'riding' && job.dest) { target = job.dest; line = 'رايح ' + job.dest.name; }
    el.job.textContent = line;
    if (target) {
      const dx = target.x - car.x, dy = target.y - car.y;
      const ang = Math.atan2(dy, dx) * 180 / Math.PI + 90;
      el.compass.classList.remove('hide');
      el.arrow.style.transform = 'rotate(' + ang.toFixed(0) + 'deg)';
      el.dist.textContent = Math.round(dist(car.x, car.y, target.x, target.y) / 10) + ' م';
    } else el.compass.classList.add('hide');
  }

  function show(html) { el.screen.innerHTML = html; el.screen.classList.remove('hide'); }
  function hideScreen() { el.screen.classList.add('hide'); el.screen.innerHTML = ''; }

  function dayTime(d) { return Math.max(100, 200 - (d - 1) * 10); }
  function spawnAll() {
    spawnTraffic(Math.min(28, 5 + Math.round(S.day * 1.8)));
    spawnPeds(Math.min(34, 8 + Math.round(S.day * 2.2)));
  }
  function resetCar() {
    car.x = roadX[2]; car.y = roadY[2]; car.a = 0; car.v = 0; car.steer = 0;
    cam.x = car.x; cam.y = car.y;
    marks = []; dust = []; toasts = [];
  }

  function startGame() {
    S.day = 1; S.cash = 0; S.dayCash = 0; S.damage = 0; S.rides = 0; S.over = false;
    S.timeLeft = dayTime(1);
    resetCar(); spawnAll();
    job.state = 'none'; job.pick = null; job.dest = null; job.timer = 0;
    S.mode = 'drive';
    hideScreen();
    el.hud.classList.remove('hide'); el.controls.classList.remove('hide');
    mini.classList.remove('hide');
    newPassenger();
    updateHud();
  }

  function openWorkshop(towed) {
    S.mode = 'workshop';
    el.controls.classList.add('hide');
    const cost = Math.round(S.damage * 1.6);
    const canRepair = S.damage > 0 && S.cash >= cost;
    let html = '<div class="card">';
    html += '<h2>الورشة</h2>';
    html += '<p class="sub">' + (towed ? 'الركشة عطلت وسحبوها للورشة (غرامة سحب 20 جنيه).' : 'خلص وقت اليوم. الركشة محتاجة شغل.') + '</p>';
    html += '<div class="rows">';
    html += '<div>أجرة اليوم<b>' + S.dayCash + ' جنيه</b></div>';
    html += '<div>مشاوير اليوم<b>' + S.rides + '</b></div>';
    html += '<div>الأضرار<b class="' + (S.damage > 60 ? 'bad' : 'good') + '">' + Math.round(S.damage) + '%</b></div>';
    html += '<div>معاك<b>' + S.cash + ' جنيه</b></div>';
    html += '</div>';
    if (S.damage > 0) {
      if (canRepair) html += '<button class="btn-big" id="repairBtn">صلّح الركشة (' + cost + ' جنيه) وابدأ اليوم ' + (S.day + 1) + '</button>';
      else html += '<p class="sub bad">إصلاح الركشة بيكلّف ' + cost + ' جنيه، ومعاك ' + S.cash + ' بس.</p>';
      html += '<button class="btn-ghost" id="skipBtn">كمّل بالركشة زي ما هي وابدأ اليوم ' + (S.day + 1) + '</button>';
    } else {
      html += '<button class="btn-big" id="repairBtn">ابدأ اليوم ' + (S.day + 1) + '</button>';
    }
    html += '<div class="hint">كل يوم بيزيد الزحمة والزول، والوقت بيقصر.</div></div>';
    show(html);

    const rb = document.getElementById('repairBtn');
    if (rb) rb.addEventListener('click', function () {
      if (S.damage > 0) S.cash = Math.max(0, S.cash - cost);
      S.damage = 0;
      nextDay();
    });
    const sb = document.getElementById('skipBtn');
    if (sb) sb.addEventListener('click', function () { nextDay(); });
  }

  function nextDay() {
    S.day++;
    S.timeLeft = dayTime(S.day);
    S.dayCash = 0; S.rides = 0; S.over = false;
    resetCar(); spawnAll();
    job.state = 'none'; job.pick = null; job.dest = null; job.timer = 0;
    S.mode = 'drive';
    hideScreen();
    el.controls.classList.remove('hide');
    newPassenger();
    updateHud();
  }

  function showMenu() {
    S.mode = 'menu';
    el.hud.classList.add('hide'); el.controls.classList.add('hide'); mini.classList.add('hide');
    let html = '<div class="card">';
    html += '<h1>ركشة الخرطوم</h1>';
    html += '<p class="sub">وصّل الزول... وربّح قروشك.<br>لف بالركشة في شوارع الخرطوم: شارع النيل، سوق العربي، والكوبري لأم درمان.</p>';
    html += '<div class="rows"><div>أفضل قروش<b>' + S.best + ' جنيه</b></div><div>أطول يوم<b>' + S.bestDay + '</b></div></div>';
    html += '<button class="btn-big" id="startBtn">ابدأ المشوار</button>';
    html += '<div class="hint">يسار: يمين وشمال · يمين: بنزين وفرامل · فرامل اليد للتزحلق<br>وعلى الكيبورد: الأسهم + مسافة</div></div>';
    show(html);
    document.getElementById('startBtn').addEventListener('click', function () { audio(); startGame(); });
  }

  function showPause() {
    if (S.mode !== 'drive') return;
    S.mode = 'paused';
    el.controls.classList.add('hide');
    let html = '<div class="card"><h2>وقفة</h2>';
    html += '<div class="rows"><div>اليوم<b>' + S.day + '</b></div><div>القروش<b>' + S.cash + ' جنيه</b></div>';
    html += '<div>الوقت الباقي<b>' + fmtTime(S.timeLeft) + '</b></div><div>الأضرار<b>' + Math.round(S.damage) + '%</b></div></div>';
    html += '<button class="btn-big" id="resumeBtn">كمّل المشوار</button>';
    html += '<button class="btn-ghost" id="restartBtn">ابدأ من جديد</button></div>';
    show(html);
    document.getElementById('resumeBtn').addEventListener('click', function () {
      S.mode = 'drive'; hideScreen(); el.controls.classList.remove('hide');
    });
    document.getElementById('restartBtn').addEventListener('click', function () { hideScreen(); startGame(); });
  }

  /* ====================== الإدخال ====================== */
  function bindHold(id, key) {
    const b = document.getElementById(id);
    if (!b) return;
    const on = function (e) {
      e.preventDefault();
      input[key] = true; b.classList.add('on');
      if (e.pointerId != null && b.setPointerCapture) { try { b.setPointerCapture(e.pointerId); } catch (err) {} }
    };
    const off = function () { input[key] = false; b.classList.remove('on'); };
    b.addEventListener('pointerdown', on);
    b.addEventListener('pointerup', off);
    b.addEventListener('pointercancel', off);
    b.addEventListener('lostpointercapture', off);
    b.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  bindHold('bLeft', 'left'); bindHold('bRight', 'right');
  bindHold('bGas', 'gas'); bindHold('bBrake', 'brake'); bindHold('bHand', 'hand');

  const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'gas', ArrowDown: 'brake', a: 'left', d: 'right', w: 'gas', s: 'brake', ' ': 'hand' };
  window.addEventListener('keydown', function (e) {
    const k = KEYS[e.key] || KEYS[e.key.toLowerCase()];
    if (k) { input[k] = true; e.preventDefault(); }
  });
  window.addEventListener('keyup', function (e) {
    const k = KEYS[e.key] || KEYS[e.key.toLowerCase()];
    if (k) { input[k] = false; e.preventDefault(); }
  });
  function clearInput() { input.left = input.right = input.gas = input.brake = input.hand = false; }
  window.addEventListener('blur', clearInput);
  document.addEventListener('visibilitychange', function () { if (document.hidden) { clearInput(); if (S.mode === 'drive') showPause(); } });
  document.getElementById('pauseBtn').addEventListener('click', showPause);
  el.screen.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* ====================== الحلقة ====================== */
  let last = 0, tacc = 0, TICK = 0;
  function frame(ts) {
    if (!last) last = ts;
    let dt = (ts - last) / 1000; last = ts;
    if (dt > 0.05) dt = 0.05;
    tacc += dt; TICK++;
    update(dt);
    draw(tacc);
    if (S.cash > S.best) { S.best = S.cash; try { localStorage.setItem('rickshaw.best', S.best); } catch (e) {} }
    if (S.day > S.bestDay) { S.bestDay = S.day; try { localStorage.setItem('rickshaw.bestDay', S.day); } catch (e) {} }
    requestAnimationFrame(frame);
  }

  resize();
  showMenu();
  requestAnimationFrame(frame);

  /* خطاف للتجربة الآلية فقط */
  window.__game = {
    state: function () {
      return { mode: S.mode, day: S.day, time: S.timeLeft, cash: S.cash, damage: S.damage, rides: S.rides,
        v: car.v, x: car.x, y: car.y, a: car.a, job: job.state, pick: job.pick, dest: job.dest,
        fare: job.fare, traffic: traffic.length, peds: peds.length,
        steer: car.steer, tick: TICK, stuck: solidAt(car.x, car.y, 15), hand: input.hand,
        input: { left: input.left, right: input.right, gas: input.gas, brake: input.brake, hand: input.hand } };
    },
    world: { W: WORLD_W, H: WORLD_H, roadX: roadX, roadY: roadY, LM: LM, cityW: CITY_W, eastX: EAST_X0, bridge: [BR_Y0, BR_Y1] },
    teleport: function (x, y, a) { car.x = x; car.y = y; if (a != null) car.a = a; car.v = 0; cam.x = x; cam.y = y; },
    setTime: function (t) { S.timeLeft = t; }
  };
})();
