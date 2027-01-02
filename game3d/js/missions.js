// js/missions.js — the mission engine, the economy and the upgrades for دَرْب النيل.
//
// OWNERSHIP: this file only. It never touches main.js, world.js, vehicle.js, camera.js,
// hud.js, audio.js, streetlife.js or index.html. What it needs from the game arrives
// through init(deps); what it puts on screen it builds itself at runtime.
//
// WIRING (already in main.js):
//     import * as MISSIONS from './missions.js?v=<stamp>';
//     MISSIONS.init({ car, get landmarks() {...}, getStreet: () => ... });
//     ... in the frame loop:  MISSIONS.update(dt);
//
// deps must carry { car, scene, tiles, collide, vehicles } (plus landmarks and getStreet). There is
// no fallback: if the wiring is wrong init() throws with the missing keys named, so a
// broken hook stops the game instead of quietly running a mission against a stale world.
// If update(dt) ever stops arriving, the module's own rAF tick takes over after a
// second, so a mission can never freeze mid-run.
//
// SURFACE (the stub's shape, which the HUD and the frame loop call):
//   state             { active, title, progress, score, finished } — live, mutated in place
//   init(deps)        wire the game in; safe to call twice
//   start(id)         'delivery' | 'cleanrun' | 'pickups'; unknown ids are ignored
//   update(dt)        advance one frame
//   current()         snapshot for the HUD: money, timer, next marker, strikes, best...
//   missions          the same surface on one object, plus retry/abort/openSheet/effects
//
// Four jobs on the one engine: delivery (a passenger and a drop-off), clean run (five
// checkpoints, three strikes), pickups (six requests on a running clock) and مشوار
// الشايب — no clock at all, where the pressure is the old man's nerves: keep it under
// 45 km/h, do not slide him through a corner, and one knock ends the fare.
//
// The delivery passenger is a person, not a marker: a name, where they are going and
// why, a line getting in, a line getting out, and a complaint if the ride was rough.
// The tip on an early arrival is carved out of the time bonus, so the economy the user
// set is untouched.
//
// Arabic here is written the way the game is spoken: Egyptian/Sudanese, not formal.

import * as THREE from '../vendor/three.module.js';

// The vehicle specs arrive in deps (`vehicles`), handed over by main.js from the frozen
// vehicle API. Nothing here imports vehicle.js, so there is no second copy to worry
// about and no write into another module's export: this file only scales the spec
// objects it was given, and the physics step reads those same objects.

// ---------------------------------------------------------------- tuning
const LS_KEY = 'darb.missions.v1';

const ECON = { base: 150, timeBonusPerSec: 2, timeBonusCap: 100, clean: 50 };

// the fare is paid as it is earned, so a failed run keeps what it already collected
const PART = { deliveryPickup: 60, deliveryDrop: 90, cleanCheckpoint: 30, pickupEach: 25,
               shaibPickup: 75, shaibDrop: 75 };

const R = { pickup: 9, drop: 11, checkpoint: 13, collect: 10, stopKmh: 5, holdSec: 1.0, moveKmh: 3 };

const DEFS = [
  {
    id: 'delivery', type: 'delivery', title: 'توصيل', tag: 'مهمة ١',
    sub: 'الراكب مستنيك', limit: 120, minD: 900, maxD: 1400,
    unlock: () => true,
    need: '',
  },
  {
    id: 'cleanrun', type: 'cleanrun', title: 'مشوار نضيف', tag: 'مهمة ٢',
    sub: 'خمس نقط من غير خبطة', limit: 90, checkpoints: 5, strikeSec: 8, maxStrikes: 3,
    brief: 'العربية دي للعميل، سلّمها زي ما هي',
    outro: { ok: 'العميل خد عربيته وقال تمام', strikes: 'العميل شاف الخدش، ما عجبه', time: 'العميل زهج ومشي' },
    unlock: (s) => s.deliveries >= 1,
    need: 'بعد أول توصيل',
  },
  {
    id: 'pickups', type: 'pickups', title: 'لمّ الطلبات', tag: 'مهمة ٣',
    sub: 'ستة طلبات في الدايرة', limit: 110, count: 6, radius: 700, bonusSec: 5,
    brief: 'الناس مستنية طلباتها، لمّها كلها',
    outro: { ok: 'كل الطلبات وصلت، الناس شكرتك', time: 'في ناس ما لحقت طلباتها' },
    unlock: (s) => s.completed >= 2,
    need: 'بعد مهمتين',
  },
  {
    // no clock at all: the pressure is the passenger's comfort, not the time. The
    // opposite skill to the other three — slow, smooth, no crash.
    id: 'shaib', type: 'shaib', title: 'مشوار الشايب', tag: 'مهمة ٤',
    sub: 'بالراحة عليه', limit: 0, cap: 45, overGrace: 1.2, maxFear: 3,
    slideLat: 2.2, minD: 700, maxD: 1100, comfort: 100, fearCost: 20,
    unlock: (s) => s.completed >= 3,
    need: 'بعد تلات مهام',
  },
];

// The passenger is a person, not a marker: a name, where they are going and why,
// one line getting in, one line getting out, and a complaint if the ride was rough.
// Sudanese, the way the street actually talks — never formal.
const PASSENGERS = [
  { name: 'سالم', dest: 'السوق العربي', why: 'يلحق يشتري بضاعة قبل ما السوق يقفل',
    brief: 'أنا سالم، رايح السوق العربي، يلا نلحق قبل ما يقفل',
    hello: 'يلا يا زول، أنا مستعجل شديد', thanks: 'الله يخليك، وصلت بدري', rough: 'يا زول سواقتك خشنة، بطني اتقلبت' },
  { name: 'حسبو', dest: 'المستشفى التعليمي', why: 'رايح يشوف أمه',
    brief: 'أنا حسبو، رايح أشوف أمي في المستشفى',
    hello: 'دقّس على كيفك، الوكت ما بضيق', thanks: 'شكراً يا حبيب، ربنا يبارك فيك', rough: 'خبّطتنا يا زول، بالراحة' },
  { name: 'تغريد', dest: 'جامعة الخرطوم', why: 'عندها محاضرة',
    brief: 'أنا تغريد، عندي محاضرة في الجامعة',
    hello: 'لو سمحت بسرعة، المحاضرة بدت', thanks: 'تسلم، وصلت قبل الوقت', rough: 'كده ما بنوصل، بالراحة شوية' },
  { name: 'عوض', dest: 'الحاج يوسف', why: 'راجع البيت بعد الشغل',
    brief: 'أنا عوض، راجع البيت بعد الشغل، على راحتك',
    hello: 'على راحتك، أنا مش مستعجل', thanks: 'الله يديك العافية', rough: 'يا زول الطريق ده كلو خبطات' },
  { name: 'نضال', dest: 'سوق ليبيا', why: 'رايحة تشتري حاجة للبيت',
    brief: 'أنا نضال، رايحة سوق ليبيا أشتري حاجة للبيت',
    hello: 'أنا رايحة سوق ليبيا، تعرف الطريق؟', thanks: 'تسلم يا زول', rough: 'بطني وجعتني من الخبطات' },
  { name: 'مجتبى', dest: 'المطار القديم', why: 'يلحق رحلة',
    brief: 'أنا مجتبى، عندي طيارة، ما عندي وقت',
    hello: 'يا زول أسرع، الطيارة ما بتستنى', thanks: 'وصلت! الله يسترك', rough: 'كده الطيارة طارت' },
  { name: 'هالة', dest: 'شارع الجمهورية', why: 'عندها موعد',
    brief: 'أنا هالة، عندي موعد والوقت قرب',
    hello: 'يلا نمشي، عندي موعد', thanks: 'شكراً، وصلت في الوقت', rough: 'الموعد فات بسبب الخبطات' },
  { name: 'الشفيع', dest: 'الديوم الشرقية', why: 'يرجع من السوق',
    brief: 'أنا الشفيع، راجع من السوق للديوم',
    hello: 'أهلاً، أنا رايح الديوم', thanks: 'تسلم يا حبيب', rough: 'شكلنا ما بنوصل كده' },
  { name: 'عثمان', dest: 'بحري', why: 'رايح لخوه',
    brief: 'أنا عثمان، رايح بحري أشوف أخوي',
    hello: 'بحري يا زول، ولو تقدر بسرعة', thanks: 'الله يبارك فيك', rough: 'بالراحة، العربية دي بتخبّط' },
  { name: 'أميرة', dest: 'الرياض', why: 'راجعة من الشغل',
    brief: 'أنا أميرة، راجعة من الشغل، تعبت',
    hello: 'الرياض، على راحتك', thanks: 'تسلم، سواقة نضيفة', rough: 'المرة الجاية باخد حافلة' },
];

// the old man is not from the pool: he is the whole point of his mission
const SHAIB = {
  name: 'العم عبد الله', dest: 'بيت ابنه', why: 'رايح يقعد مع أولاده',
  brief: 'أنا العم عبد الله، رايح بيت ابني، بالراحة عليّ',
  hello: 'بالراحة يا ولدي، أنا كبير وما بحب السرعة',
  thanks: 'الله يبارك فيك، سواقة هادية والله',
  rough: 'نزّلني هنا، أنا خايف',
};

let lastPax = -1;
function pickPassenger() {
  let i = Math.floor(Math.random() * PASSENGERS.length);
  if (PASSENGERS.length > 1 && i === lastPax) i = (i + 1) % PASSENGERS.length;
  lastPax = i;
  return PASSENGERS[i];
}

const UPGRADES = [
  { key: 'engine', name: 'الموتور', note: 'تسريع +8% · سرعة قصوى +6%', costs: [300, 700, 1400] },
  { key: 'brakes', name: 'الفرامل', note: 'قوة الفرملة +10%', costs: [250, 600, 1200] },
  { key: 'tyres', name: 'الكاوتش', note: 'ثبات +6% · أقل زحلقة', costs: [250, 600, 1200] },
];

const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service']);

// ---------------------------------------------------------------- save file
function blankSave() {
  return {
    v: 1, money: 0, completed: 0, deliveries: 0, runs: 0, earned: 0,
    upgrades: { engine: 0, brakes: 0, tyres: 0 },
    best: {},          // id -> { t: seconds, m: money }
  };
}

let save = blankSave();

function loadSave() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return;
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return;
    save = Object.assign(blankSave(), d);
    save.upgrades = Object.assign({ engine: 0, brakes: 0, tyres: 0 }, d.upgrades || {});
    save.best = Object.assign({}, d.best || {});
    save.money = Math.max(0, Math.round(+save.money || 0));
  } catch (e) { /* private mode, quota, corrupt: keep playing with a fresh wallet */ }
}

function persist() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(save)); } catch (e) { /* nothing to do */ }
}

// ---------------------------------------------------------------- upgrades on the cars
// One shared tree across all five vehicles. The specs live in vehicle.js and are read
// every physics step, so scaling the spec object is enough — no edit to that file.
const BASE_SPEC = {};
function applyUpgrades() {
  const vehicles = M.deps && M.deps.vehicles;
  if (!vehicles) return;
  for (const k in vehicles) {
    const s = vehicles[k];
    if (!BASE_SPEC[k]) BASE_SPEC[k] = { accel: s.accel, max: s.max, brakeDecel: s.brakeDecel, latMax: s.latMax };
    const b = BASE_SPEC[k], u = save.upgrades;
    s.accel = b.accel * Math.pow(1.08, u.engine);
    s.max = b.max * Math.pow(1.06, u.engine);
    s.brakeDecel = b.brakeDecel * Math.pow(1.10, u.brakes);
    s.latMax = b.latMax * Math.pow(1.06, u.tyres);
  }
}

function effects() {
  const u = save.upgrades;
  return {
    engine: u.engine, brakes: u.brakes, tyres: u.tyres,
    accel: Math.pow(1.08, u.engine), top: Math.pow(1.06, u.engine),
    brakeForce: Math.pow(1.10, u.brakes), grip: Math.pow(1.06, u.tyres),
  };
}

// ---------------------------------------------------------------- small helpers
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return m + ':' + (s < 10 ? '0' : '') + s;
}
function fmtNum(n) {
  n = Math.round(n || 0);
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function fmtDist(m) {
  if (m >= 1000) return (m / 1000).toFixed(1) + ' كم';
  return Math.round(m) + ' م';
}
const d2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

// ---------------------------------------------------------------- road graph
// Built from the streamed tiles (the same polylines the city is drawn from), so a
// destination 900–1400 m away is 900–1400 m of real street, not a straight line
// through the block. Rebuilt only when the resident tile set changes.
const G = { key: '', x: [], z: [], adj: null, grid: null, cell: 64 };

function graphSignature(tiles) {
  let k = '';
  for (const key of tiles.keys()) k += key + '|';
  return k;
}

function buildGraph(tiles) {
  const key = graphSignature(tiles);
  if (key === G.key && G.adj) return true;

  const x = [], z = [], parent = [], cell = 4, grid = new Map();
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[b] = a; };

  function addPoint(px, pz) {
    const cx = Math.floor(px / cell), cz = Math.floor(pz / cell);
    let hit = -1;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const arr = grid.get((cx + i) + ',' + (cz + j));
        if (!arr) continue;
        for (let n = 0; n < arr.length; n++) {
          const k = arr[n], dx = x[k] - px, dz = z[k] - pz;
          if (dx * dx + dz * dz < 9) {           // within 3 m: the same junction
            if (hit < 0) hit = k; else union(hit, k);
          }
        }
      }
    }
    if (hit >= 0) return find(hit);
    const idx = x.length;
    x.push(px); z.push(pz); parent.push(idx);
    const gk = cx + ',' + cz;
    let arr = grid.get(gk);
    if (!arr) { arr = []; grid.set(gk, arr); }
    arr.push(idx);
    return idx;
  }

  const edge = new Map();   // "a_b" -> shortest length seen
  for (const t of tiles.values()) {
    if (!t || !t.all) continue;
    for (const e of t.all) {
      if (!DRIVABLE.has(e.c) || !e.p || e.p.length < 2) continue;
      let prev = -1;
      for (let i = 0; i < e.p.length; i++) {
        const idx = addPoint(e.p[i][0], e.p[i][1]);
        if (prev >= 0 && prev !== idx) {
          const len = d2(x[prev], z[prev], x[idx], z[idx]);
          const a = Math.min(prev, idx), b = Math.max(prev, idx), k = a + '_' + b;
          const had = edge.get(k);
          if (had === undefined || len < had) edge.set(k, len);
        }
        prev = idx;
      }
    }
  }

  const adj = new Array(x.length);
  for (let i = 0; i < x.length; i++) adj[i] = [];
  for (const [k, len] of edge) {
    const u = k.indexOf('_');
    const a = +k.slice(0, u), b = +k.slice(u + 1);
    adj[a].push([b, len]); adj[b].push([a, len]);
  }

  // coarse lookup grid over the nodes
  const ng = new Map();
  for (let i = 0; i < x.length; i++) {
    const gk = Math.floor(x[i] / G.cell) + ',' + Math.floor(z[i] / G.cell);
    let arr = ng.get(gk);
    if (!arr) { arr = []; ng.set(gk, arr); }
    arr.push(i);
  }

  G.key = key; G.x = x; G.z = z; G.adj = adj; G.grid = ng;
  return x.length > 0;
}

// a road node is only usable if the car can physically stand on it
function usable(i) {
  if (i < 0) return false;
  const col = M.deps && M.deps.collide;
  if (!col) return true;
  try { return !col(G.x[i], G.z[i], 1.6); } catch (e) { return true; }
}

function nearestNode(px, pz) {
  if (!G.adj || !G.x.length) return -1;
  const cx = Math.floor(px / G.cell), cz = Math.floor(pz / G.cell);
  let best = -1, bestD = Infinity;
  for (let r = 0; r <= 6; r++) {
    for (let i = -r; i <= r; i++) {
      for (let j = -r; j <= r; j++) {
        if (r > 0 && Math.abs(i) !== r && Math.abs(j) !== r) continue;
        const arr = G.grid.get((cx + i) + ',' + (cz + j));
        if (!arr) continue;
        for (const k of arr) {
          const dx = G.x[k] - px, dz = G.z[k] - pz, dd = dx * dx + dz * dz;
          if (dd < bestD) { bestD = dd; best = k; }
        }
      }
    }
    if (best >= 0 && r >= 2) break;
  }
  return best;
}

// Dijkstra out to maxDist; returns {dist, prev}
function dijkstra(from, maxDist) {
  const n = G.x.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  if (from < 0) return { dist, prev };
  // binary heap of [d, node]
  const hd = [], hn = [];
  const push = (d, v) => {
    hd.push(d); hn.push(v);
    let i = hd.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hd[p] <= hd[i]) break;
      const td = hd[p]; hd[p] = hd[i]; hd[i] = td;
      const tn = hn[p]; hn[p] = hn[i]; hn[i] = tn;
      i = p;
    }
  };
  const pop = () => {
    const top = hn[0];
    const lastD = hd.pop(), lastN = hn.pop();
    if (hd.length) {
      hd[0] = lastD; hn[0] = lastN;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < hd.length && hd[l] < hd[m]) m = l;
        if (r < hd.length && hd[r] < hd[m]) m = r;
        if (m === i) break;
        const td = hd[m]; hd[m] = hd[i]; hd[i] = td;
        const tn = hn[m]; hn[m] = hn[i]; hn[i] = tn;
        i = m;
      }
    }
    return top;
  };
  dist[from] = 0; push(0, from);
  while (hd.length) {
    const u = pop();
    if (done[u]) continue;
    done[u] = 1;
    const du = dist[u];
    if (du > maxDist) continue;
    const list = G.adj[u];
    for (let i = 0; i < list.length; i++) {
      const v = list[i][0], w = list[i][1];
      const nd = du + w;
      if (nd < dist[v] && nd <= maxDist) { dist[v] = nd; prev[v] = u; push(nd, v); }
    }
  }
  return { dist, prev };
}

// a road node between minD and maxD metres of driving from `from`
function roadTarget(from, minD, maxD) {
  if (from < 0 || !G.adj) return null;
  const { dist } = dijkstra(from, maxD + 60);
  const cands = [];
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] >= minD && dist[i] <= maxD && usable(i)) cands.push(i);
  }
  if (!cands.length) {
    // city edge: take the farthest node that still beats minD, else the farthest at all
    let far = -1, farD = -1;
    for (let i = 0; i < dist.length; i++) {
      if (isFinite(dist[i]) && dist[i] > farD && usable(i)) { farD = dist[i]; far = i; }
    }
    return far >= 0 && farD >= minD * 0.6 ? { i: far, d: farD } : null;
  }
  const i = cands[Math.floor(Math.random() * cands.length)];
  return { i, d: dist[i] };
}

// a single route with `count` points spaced along it, ending 1100–1500 m out
function roadRoute(from, count, minD, maxD) {
  if (from < 0 || !G.adj) return null;
  const far = roadTarget(from, minD || 1100, maxD || 1500);
  if (!far) return null;
  const { prev } = dijkstra(from, (maxD || 1500) + 200);
  const path = [];
  let cur = far.i;
  let guard = 0;
  while (cur >= 0 && guard++ < 5000) { path.push(cur); cur = prev[cur]; }
  path.reverse();
  if (path.length < count + 1) return null;
  const cum = [0];
  for (let i = 1; i < path.length; i++) {
    cum.push(cum[i - 1] + d2(G.x[path[i - 1]], G.z[path[i - 1]], G.x[path[i]], G.z[path[i]]));
  }
  const total = cum[cum.length - 1];
  const out = [];
  for (let k = 1; k <= count; k++) {
    const want = total * (k / count);
    let i = 0;
    while (i < cum.length - 1 && cum[i] < want) i++;
    if (!usable(path[i])) {                       // step off the building, still on the route
      let j = i;
      while (j > 0 && !usable(path[j])) j--;
      if (!usable(path[j])) { j = i; while (j < path.length - 1 && !usable(path[j])) j++; }
      if (!usable(path[j])) return null;
      i = j;
    }
    out.push({ i: path[i], d: cum[i] });
  }
  return out;
}

// points scattered inside a circle of `radius` around (px,pz), on roads, spread apart
function roadScatter(px, pz, radius, count, minGap) {
  if (!G.adj || !G.x.length) return null;
  const from = nearestNode(px, pz);
  if (from < 0) return null;
  // reachable by road, not just close on the map: a marker across a river or on a
  // disconnected stub of road is a mission the player cannot finish
  const { dist } = dijkstra(from, radius * 1.6);
  const pick = (maxR) => {
    const out = [];
    for (let i = 0; i < dist.length; i++) {
      if (isFinite(dist[i]) && dist[i] >= 90 && dist[i] <= maxR && usable(i)) out.push(i);
    }
    return out;
  };
  let cands = pick(radius);
  if (cands.length < count) cands = pick(radius * 1.5);
  if (cands.length < count) return null;
  const picked = [];
  for (let tries = 0; tries < 900 && picked.length < count; tries++) {
    const i = cands[Math.floor(Math.random() * cands.length)];
    let ok = true;
    for (const p of picked) if (d2(G.x[p], G.z[p], G.x[i], G.z[i]) < minGap) { ok = false; break; }
    if (ok) picked.push(i);
  }
  if (picked.length < count) return null;
  return picked.map((i) => ({ i, d: d2(G.x[i], G.z[i], px, pz) }));
}

function landmarkNear(px, pz) {
  const lm = M.deps && M.deps.landmarks;
  if (!lm) return '';
  let best = 1e9, name = '';
  try {
    for (const l of lm) {
      if (!l) continue;
      const x = l.x != null ? l.x : l.lon, z = l.z != null ? l.z : l.lat;
      if (x == null || z == null) continue;
      const dd = d2(x, z, px, pz);
      if (dd < best) { best = dd; name = l.name || l.n || ''; }
    }
  } catch (e) { return ''; }
  return best < 300 ? name : '';
}

function streetAt(px, pz, tiles) {
  let best = 1e9, name = '';
  for (const t of tiles.values()) {
    if (!t || !t.named) continue;
    for (const r of t.named) {
      for (let i = 0; i < r.p.length - 1; i++) {
        const ax = r.p[i][0], az = r.p[i][1], bx = r.p[i + 1][0], bz = r.p[i + 1][1];
        const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
        let tt = L ? ((px - ax) * dx + (pz - az) * dz) / L : 0;
        tt = clamp(tt, 0, 1);
        const d = Math.hypot(px - (ax + tt * dx), pz - (az + tt * dz));
        if (d < best) { best = d; name = r.n; }
      }
    }
  }
  return best < 45 ? name : '';
}

// ---------------------------------------------------------------- markers in the world
const MK = { ring: null, beam: null, max: 8, scene: null };
const _m4 = new THREE.Matrix4();
const _col = new THREE.Color();

function ensureMarkers(scene) {
  if (MK.ring || !scene) return;
  const ringGeo = new THREE.RingGeometry(6.4, 7.5, 32);
  ringGeo.rotateX(-Math.PI / 2);
  const beamGeo = new THREE.CylinderGeometry(0.34, 0.34, 12, 8, 1, true);
  beamGeo.translate(0, 6, 0);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const ring = new THREE.InstancedMesh(ringGeo, ringMat, MK.max);
  const beam = new THREE.InstancedMesh(beamGeo, beamMat, MK.max);
  for (const m of [ring, beam]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.renderOrder = 3;
    m.count = 0;
  }
  // one colour per instance
  const white = new THREE.Color(0xffffff);
  for (let i = 0; i < MK.max; i++) { ring.setColorAt(i, white); beam.setColorAt(i, white); }
  scene.add(ring); scene.add(beam);
  MK.ring = ring; MK.beam = beam; MK.scene = scene;
}

function hideMarkers() {
  if (MK.ring) { MK.ring.count = 0; MK.beam.count = 0; }
}

function syncMarkers() {
  if (!MK.ring) return;
  const live = (M.run && M.st === 'active') ? M.run.markers.filter((m) => !m.done) : [];
  const n = Math.min(live.length, MK.max);
  const t = nowMs() / 1000;
  for (let i = 0; i < n; i++) {
    const m = live[i];
    const isTarget = M.run && M.run.target === m;
    const pulse = isTarget ? 1 + Math.sin(t * 3.2) * 0.07 : 1;
    _m4.makeScale(pulse, 1, pulse);
    _m4.setPosition(m.x, 0.16, m.z);
    MK.ring.setMatrixAt(i, _m4);
    _m4.makeScale(1, isTarget ? 1 : 0.45, 1);
    _m4.setPosition(m.x, 0, m.z);
    MK.beam.setMatrixAt(i, _m4);
    _col.setHex(isTarget ? 0xf0c464 : 0x4fb3c4);
    MK.ring.setColorAt(i, _col);
    MK.beam.setColorAt(i, _col);
  }
  MK.ring.count = n;
  MK.beam.count = n;
  MK.ring.instanceMatrix.needsUpdate = true;
  MK.beam.instanceMatrix.needsUpdate = true;
  if (MK.ring.instanceColor) MK.ring.instanceColor.needsUpdate = true;
  if (MK.beam.instanceColor) MK.beam.instanceColor.needsUpdate = true;
}

// ---------------------------------------------------------------- the engine
const M = {
  st: 'idle',            // idle | active | success | failed
  run: null,
  deps: null,
  lastExternal: -1e9,
};

// the fixed surface other files may read (the stub's own shape)
export const state = { active: false, title: '', progress: 0, score: 0, finished: false };

// The four things the engine cannot run without. A missing one is a wiring bug, and it
// is named out loud rather than papered over with a guess.
const REQUIRED = ['car', 'scene', 'tiles', 'collide', 'vehicles'];

function depsReady() {
  return !!(M.deps && M.deps.car && M.deps.scene && M.deps.tiles && M.deps.collide && M.deps.vehicles);
}

export function init(deps) {
  if (!deps) return;
  const missing = REQUIRED.filter((k) => !deps[k]);
  if (missing.length) {
    throw new Error('missions.init(): missing ' + missing.join(', ') +
      ' — deps must be { car, scene, tiles, collide, vehicles } (markers, the strip and the upgrades cannot work without them)');
  }
  M.deps = M.deps ? Object.assign(M.deps, deps) : Object.assign({}, deps);
  ensureMarkers(M.deps.scene);
  buildDom();
  loadSave();
  applyUpgrades();
  buildGraph(M.deps.tiles);
  syncMenu();
}

function carPos() { return M.deps.car.pos; }
function speedKmh() { return Math.abs(M.deps.car.speedKmh || 0); }

function unlocked(def) { return !!def.unlock(save); }

function mkMarker(x, z, kind, label) {
  return { x, z, kind, label: label || '', done: false, hold: 0, name: '' };
}

function startGameIfMenuOpen() {
  const st = document.querySelector('#start');
  const go = document.querySelector('#go');
  if (st && go && st.style.display !== 'none') go.click();
}

export function start(id) {
  if (!depsReady()) {
    noStart('المهام مش متوصّلة باللعبة. قول للمهندس: init ناقصه scene أو tiles أو collide أو vehicles.');
    return { ok: false, reason: 'not-ready' };
  }
  const def = DEFS.find((d) => d.id === id);
  if (!def) return { ok: false, reason: 'unknown' };
  if (!unlocked(def)) return { ok: false, reason: 'locked', need: def.need };

  if (M.st === 'active' && M.run) quitRun();   // starting another fare abandons this one
  startGameIfMenuOpen();
  buildGraph(M.deps.tiles);

  const p = carPos();
  const from = nearestNode(p.x, p.y);
  const run0 = {
    def, type: def.type, id: def.id,
    markers: [], target: null,
    timeLeft: def.limit, timed: def.type !== 'delivery' && def.type !== 'shaib', moving: false,
    strikes: 0, earned: 0, phase: '', simT: 0, sinceStrike: 99,
    fear: 0, over: 0, slide: 0, comfort: null,
    prevV: Math.abs(M.deps.car.v || 0), finished: false, elapsed: 0,
    bonus: 0,
  };

  // ---- delivery and the old man's fare: a passenger waiting just up the road
  if (def.type === 'delivery' || def.type === 'shaib') {
    run0.pax = def.type === 'shaib' ? SHAIB : pickPassenger();
    let spot = roadTarget(from, 45, 110);
    if (spot && spot.d > 260) spot = null;      // the graph is broken here: use the road under the car
    if (!spot) {
      let near = usable(from) ? from : -1;
      if (near < 0) for (let i = 0; i < G.x.length; i++) if (usable(i)) { near = i; break; }
      if (near < 0) return { ok: false, reason: 'no-road' };   // nothing to stand on: do not fake a marker
      spot = { i: near, d: 0 };
    }
    {
      const m = mkMarker(G.x[spot.i], G.z[spot.i], 'pickup', run0.pax.name);
      run0.markers.push(m); run0.target = m;
    }
    run0.markers[0].name = streetAt(run0.markers[0].x, run0.markers[0].z, M.deps.tiles) || landmarkNear(run0.markers[0].x, run0.markers[0].z);
    run0.phase = 'pickup';
  }

  // ---- clean run: five checkpoints on one route
  if (def.type === 'cleanrun') {
    // a full-length route when the streets allow it, a shorter one when they do not:
    // a mission that refuses to start is a dead tap for the player
    const route = roadRoute(from, def.checkpoints) ||
                  roadRoute(from, def.checkpoints, 600, 950) ||
                  roadRoute(from, def.checkpoints, 260, 600);
    if (!route) { noStart('ما لقينا طريق للمهمة دي. جرّب تاني.'); return { ok: false, reason: 'no-route' }; }
    for (let i = 0; i < route.length; i++) {
      const m = mkMarker(G.x[route[i].i], G.z[route[i].i], 'checkpoint', 'نقطة ' + (i + 1));
      m.name = streetAt(m.x, m.z, M.deps.tiles);
      run0.markers.push(m);
    }
    run0.target = run0.markers[0];
    run0.phase = 'route';
  }

  // ---- pickups: six requests inside a 700 m circle
  if (def.type === 'pickups') {
    const spots = roadScatter(p.x, p.y, def.radius, def.count, 90);
    if (!spots) { noStart('ما لقينا طلبات قريبة. جرّب تاني.'); return { ok: false, reason: 'no-spots' }; }
    for (let i = 0; i < spots.length; i++) {
      const m = mkMarker(G.x[spots[i].i], G.z[spots[i].i], 'collect', 'طلب ' + (i + 1));
      m.name = streetAt(m.x, m.z, M.deps.tiles);
      run0.markers.push(m);
    }
    // nearest first, so the first tap of the run is never a cross-town trek
    run0.markers.sort((a, b) => d2(a.x, a.z, p.x, p.y) - d2(b.x, b.z, p.x, p.y));
    run0.target = run0.markers[0];
    run0.phase = 'collect';
  }

  M.run = run0;
  M.st = 'active';
  save.runs++;
  persist();
  hideCard();
  closeSheet();
  syncMarkers();
  paintStrip(true);
  // who is in the car and where they are going, before the driving starts
  const brief = run0.pax ? run0.pax.brief : def.brief;
  if (brief) flashStrip(brief, 4200, 'brief');
  return { ok: true, id: def.id };
}

function noStart(text) {
  if (!domBuilt || !D.card) return;
  D.cardBox.innerHTML =
    '<h2 class="lose">ما بدت</h2>' +
    '<div class="msWhy">' + text + '</div>' +
    '<div class="msBtns"><button id="msOk">تمام</button></div>';
  D.cardBox.querySelector('#msOk').onclick = hideCard;
  D.card.classList.add('on');
}

function retry() {
  const id = M.run ? M.run.id : null;
  hideCard();
  if (id) return start(id);
  return { ok: false };
}

// Walking away from a fare pays nothing: otherwise a player could take the pickup fee
// and start another mission without ever driving to the door. A fare that fails on its
// own (time runs out, three strikes, the old man gets out) still keeps what it earned.
function quitRun() {
  const run0 = M.run;
  if (!run0 || run0.finished) return;
  const refund = Math.round(run0.earned);
  if (refund > 0) {
    save.money = Math.max(0, save.money - refund);
    save.earned = Math.max(0, save.earned - refund);
    persist();
  }
  run0.earned = 0;
  run0.finished = true;
  M.st = 'idle';
  hideMarkers();
}

function abort() {
  if (M.st !== 'active') return;
  quitRun();
}

function finish(ok, reason) {
  const run0 = M.run;
  if (!run0 || run0.finished) return;
  run0.finished = true;
  run0.elapsed = Math.max(0, run0.simT);
  M.st = ok ? 'success' : 'failed';

  let timeBonus = 0, cleanBonus = 0;
  if (ok) {
    if (run0.type === 'shaib') {
      run0.comfort = Math.max(0, run0.def.comfort - run0.def.fearCost * run0.fear);
      timeBonus = run0.comfort;         // shown as الراحة on the card, same money
    } else {
      timeBonus = Math.min(ECON.timeBonusCap, Math.max(0, Math.round(run0.timeLeft * ECON.timeBonusPerSec)));
      cleanBonus = run0.strikes === 0 ? ECON.clean : 0;
    }
    const add = timeBonus + cleanBonus;
    run0.bonus = add;
    run0.earned += add;
    save.money += add;
    save.earned += add;
    save.completed++;
    if (run0.id === 'delivery') save.deliveries++;

    const best = save.best[run0.id];
    if (run0.type === 'shaib') {
      // no clock on this fare, so there is no time to beat — the best is the best pay
      const pay = Math.round(run0.earned);
      if (!best || pay > (best.m || 0)) { save.best[run0.id] = { m: pay }; run0.newBest = true; }
    } else if (!best || run0.elapsed < best.t) {
      save.best[run0.id] = { t: Math.round(run0.elapsed * 10) / 10, m: Math.round(run0.earned) };
      run0.newBest = true;
    }
  }
  persist();
  hideMarkers();
  showCard(ok, reason, { timeBonus, cleanBonus });
  syncMenu();
  paintStrip(true);
}

function onStrike(drop, wall) {
  const run0 = M.run;
  if (!run0) return;
  if (run0.sinceStrike < 0.7) return;      // one crash cannot bill twice
  run0.sinceStrike = 0;
  run0.strikes++;
  run0.lastHit = wall ? 'wall' : 'traffic';
  if (run0.type === 'shaib') { finish(false, 'crash'); return; }   // one knock and he gets out
  if (run0.type === 'cleanrun') {
    run0.timeLeft = Math.max(0, run0.timeLeft - run0.def.strikeSec);
    if (run0.strikes >= run0.def.maxStrikes) { finish(false, 'strikes'); return; }
  }
  // a passenger in the car reacts to what was hit: the street is full of traffic now,
  // and hitting a car is a different thing from scraping a wall
  if (run0.pax) flashStrip(run0.pax.name + ': ' + (run0.lastHit === 'wall' ? 'خبّطت في الحيطة!' : 'خبّطت العربية دي!'), 1900, 'loud');
  else flashStrip('خبطة!', 1900, 'loud');
}

// A near miss: a car passing close and closing on him while he is moving at speed.
// Deliberately generous — weaving through slow traffic must cost nothing, a real close
// call at speed costs one of his three. Thresholds approved by the director:
// above 25 km/h, a car within 2.5 m of the nose or the flank, moving toward the car,
// at most one complaint per car every 2.5 s.
const NEAR = { speedKmh: 25, gap: 2.5, cooldown: 2.5, lookahead: 30 };

function nearMiss(run0, dt) {
  const obs = M.deps && M.deps.obstacles;
  if (!obs || !obs.length) return;
  if (speedKmh() < NEAR.speedKmh) return;
  const car = M.deps.car;
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  const rx = Math.cos(car.heading), rz = -Math.sin(car.heading);
  const noseX = car.pos.x + fx * 1.8, noseZ = car.pos.y + fz * 1.8;
  if (!run0.obsPrev) { run0.obsPrev = {}; run0.obsCool = {}; }
  for (let i = 0; i < obs.length; i++) {
    const o = obs[i];
    if (!o || o.x == null || o.z == null) continue;
    const dx = o.x - car.pos.x, dz = o.z - car.pos.y;
    if (Math.hypot(dx, dz) > NEAR.lookahead) { run0.obsPrev[i] = { x: o.x, z: o.z }; continue; }
    const prev = run0.obsPrev[i];
    let closing = false;
    if (prev) {
      const ovx = (o.x - prev.x) / Math.max(dt, 1e-3), ovz = (o.z - prev.z) / Math.max(dt, 1e-3);
      closing = (ovx * -dx + ovz * -dz) / Math.max(1, Math.hypot(dx, dz)) > 1.0;   // m/s toward him
    }
    run0.obsPrev[i] = { x: o.x, z: o.z };
    if (!closing) continue;
    const r = o.r || 1.2;
    const nose = Math.hypot(o.x - noseX, o.z - noseZ) - r;
    const side = Math.abs(dx * rx + dz * rz) - r;
    const ahead = dx * fx + dz * fz;
    const close = nose < NEAR.gap || (side < NEAR.gap && ahead > -1.5 && ahead < 6);
    if (!close) continue;
    const last = run0.obsCool[i];
    if (last !== undefined && run0.simT - last < NEAR.cooldown) continue;
    run0.obsCool[i] = run0.simT;
    scared('يا زول، العربية دي كادت تخبّطنا!');
    break;
  }
}

function scared(why) {
  const run0 = M.run;
  if (!run0) return;
  run0.fear++;
  if (run0.fear >= run0.def.maxFear) { flashStrip(why, 1800, 'loud'); finish(false, 'scared'); return; }
  flashStrip(why, 1600, 'loud');
}

function tick(dt) {
  if (!depsReady()) return;
  if (!MK.ring && M.deps.scene) ensureMarkers(M.deps.scene);

  if (M.st === 'active' && M.run) {
    const run0 = M.run;
    const kmh = speedKmh();
    const v = Math.abs(M.deps.car.v || 0);

    // the clock only starts once the car actually moves
    if (!run0.moving && kmh > R.moveKmh) { run0.moving = true; }

    // the run's own clock: the same dt that drains the timer, so the two agree
    if (run0.moving) { run0.simT += dt; run0.sinceStrike += dt; }

    // a collision reads as the car losing most of its speed in a single frame. A car
    // that jumped tens of metres in one frame was moved, not driven (spawn, harness,
    // respawn): that is not a crash and must not be billed as one.
    const px = M.deps.car.pos.x, pz = M.deps.car.pos.y;
    if (run0.lastX !== undefined && Math.hypot(px - run0.lastX, pz - run0.lastZ) > 40) {
      run0.prevV = v; run0.sinceStrike = 99;
    } else if (run0.moving) {
      const drop = run0.prevV - v;
      if (drop > 1.5 && v < run0.prevV * 0.75) {
        let wall = true;
        try { wall = M.deps.collide(px, pz, 1.45); } catch (e) { wall = true; }
        onStrike(drop, wall);
      }
    }
    run0.lastX = px; run0.lastZ = pz;

    // the old man's fare: nothing to beat but his nerves
    if (run0.type === 'shaib' && run0.moving && run0.phase === 'drop' && M.st === 'active') {
      if (kmh > run0.def.cap) {
        run0.over += dt;
        if (run0.over > run0.def.overGrace) { run0.over = 0; scared('بالراحة يا ولدي، أنا خايف'); }
      } else run0.over = Math.max(0, run0.over - dt * 2);
      // the brake pedal is on/off in this game, so every stop is the same decel and a
      // "hard braking" rule would fire on every press. What actually throws a passenger
      // around is the car sliding sideways through a corner — the vehicle publishes it.
      const lat = Math.abs(M.deps.car.lat || 0);
      if (lat > run0.def.slideLat) {
        run0.slide += dt;
        if (run0.slide > 0.45) { run0.slide = 0; scared('بالراحة في المنعطف، بطني'); }
      } else run0.slide = Math.max(0, run0.slide - dt);
      nearMiss(run0, dt);
    }
    run0.prevV = v;

    if (run0.moving && run0.timed && M.st === 'active') {
      run0.timeLeft -= dt;
      if (run0.timeLeft <= 0) { run0.timeLeft = 0; finish(false, 'time'); }
    }

    if (M.st === 'active') stepMission(run0, kmh, dt);
  }

  state.active = M.st === 'active';
  state.title = M.run ? M.run.def.title : '';
  state.progress = M.run ? progressOf(M.run) : 0;
  state.score = M.run ? Math.round(M.run.earned) : 0;
  state.finished = M.st === 'success' || M.st === 'failed';

  syncMarkers();
  paintStrip(false);
}

function stepMission(run0, kmh, dt) {
  const p = carPos();

  // ---- delivery: stop inside the passenger marker, then run the drop-off
  if (run0.type === 'delivery' || run0.type === 'shaib') {
    const m = run0.target;
    if (!m) return;
    const dist = d2(p.x, p.y, m.x, m.z);
    if (run0.phase === 'pickup') {
      if (dist < R.pickup && kmh < R.stopKmh) {
        m.hold += dt;
        if (m.hold >= R.holdSec) {
          m.done = true;
          pay(run0.type === 'shaib' ? PART.shaibPickup : PART.deliveryPickup);
          const from = nearestNode(p.x, p.y);
          const spot = roadTarget(from, run0.def.minD, run0.def.maxD);
          if (!spot) { finish(false, 'no-route'); return; }   // no road to deliver to: end it, do not invent one
          const drop = mkMarker(G.x[spot.i], G.z[spot.i], 'drop', 'العنوان');
          drop.name = streetAt(drop.x, drop.z, M.deps.tiles) || landmarkNear(drop.x, drop.z);
          drop.d = spot.d;
          run0.markers.push(drop);
          run0.target = drop;
          run0.phase = 'drop';
          run0.timed = run0.type === 'delivery';   // the old man's fare is never on a clock
          run0.timeLeft = run0.def.limit;
          flashStrip(run0.pax.name + ': ' + run0.pax.hello);
        }
      } else {
        m.hold = Math.max(0, m.hold - 2 * dt);
      }
      return;
    }
    if (run0.phase === 'drop' && dist < R.drop) {
      m.done = true;
      pay(run0.type === 'shaib' ? PART.shaibDrop : PART.deliveryDrop);
      finish(true, 'delivered');
    }
    return;
  }

  // ---- clean run: pass through the five checkpoints in order
  if (run0.type === 'cleanrun') {
    const m = run0.target;
    if (!m) return;
    if (d2(p.x, p.y, m.x, m.z) < R.checkpoint) {
      m.done = true;
      pay(PART.cleanCheckpoint);
      const next = run0.markers.find((x) => !x.done);
      if (!next) { finish(true, 'route'); return; }
      run0.target = next;
      flashStrip('نقطة ' + (run0.markers.filter((x) => x.done).length) + '/' + run0.markers.length);
    }
    return;
  }

  // ---- pickups: every request adds five seconds to a clock that never stops
  if (run0.type === 'pickups') {
    for (const m of run0.markers) {
      if (m.done) continue;
      if (d2(p.x, p.y, m.x, m.z) < R.collect) {
        m.done = true;
        pay(PART.pickupEach);
        run0.timeLeft += run0.def.bonusSec;
        flashStrip('+' + run0.def.bonusSec + ' ثانية');
      }
    }
    const next = run0.markers.find((x) => !x.done);
    if (!next) { finish(true, 'collected'); return; }
    run0.target = next;
  }
}

function pay(amount) {
  if (!M.run) return;
  M.run.earned += amount;
  save.money += amount;
  save.earned += amount;
  persist();
}

// ---------------------------------------------------------------- public snapshot
export function current() {
  const run0 = M.run;
  const active = M.st === 'active' && !!run0;
  let next = null, hint = '';
  if (active && run0.target) {
    const p = carPos();
    const dx = run0.target.x - p.x, dz = run0.target.z - p.y;
    const dist = Math.hypot(dx, dz);
    const rel = Math.atan2(dx, dz) - (M.deps.car.heading || 0);
    next = {
      x: run0.target.x, z: run0.target.z, dist, label: run0.target.label,
      street: run0.target.name || '', rel: Math.atan2(Math.sin(rel), Math.cos(rel)),
      kind: run0.target.kind,
    };
    if (run0.phase === 'pickup') {
      hint = dist < 30 ? (speedKmh() < R.stopKmh ? 'قف هنا ثانية…' : 'قف جوّه الدايرة') : '';
    }
  }
  return {
    state: M.st,
    active,
    id: run0 ? run0.id : null,
    type: run0 ? run0.type : null,
    title: run0 ? run0.def.title : '',
    tag: run0 ? run0.def.tag : '',
    phase: run0 ? run0.phase : '',
    progress: run0 ? progressOf(run0) : 0,
    score: run0 ? Math.round(run0.earned) : 0,
    earned: run0 ? Math.round(run0.earned) : 0,
    finished: M.st === 'success' || M.st === 'failed',
    success: M.st === 'success',
    money: save.money,
    timeLeft: run0 ? Math.max(0, run0.timeLeft) : 0,
    timeLimit: run0 ? run0.def.limit : 0,
    timed: run0 ? run0.timed : false,
    elapsed: run0 ? (run0.finished ? run0.elapsed : run0.simT) : 0,
    strikes: run0 ? run0.strikes : 0,
    comfort: run0 && run0.type === 'shaib' ? Math.max(0, run0.def.comfort - run0.def.fearCost * run0.fear) : null,
    fear: run0 ? (run0.fear || 0) : 0,
    speedCap: run0 && run0.type === 'shaib' ? run0.def.cap : 0,
    maxStrikes: run0 && run0.def.maxStrikes ? run0.def.maxStrikes : 0,
    total: run0 ? run0.markers.length : 0,
    done: run0 ? run0.markers.filter((m) => m.done).length : 0,
    next, hint,
    best: save.best[run0 ? run0.id : ''] || null,
    unlocked: { delivery: true, cleanrun: unlocked(DEFS[1]), pickups: unlocked(DEFS[2]) },
    upgrades: save.upgrades, effects: effects(),
  };
}

function progressOf(run0) {
  if (run0.type === 'delivery' || run0.type === 'shaib') return run0.phase === 'drop' ? 0.5 : 0;
  if (!run0.markers.length) return 0;
  return run0.markers.filter((m) => m.done).length / run0.markers.length;
}

// ---------------------------------------------------------------- DOM
const D = {};
let domBuilt = false;

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

const CSS = `
#msStrip{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(20px + env(safe-area-inset-bottom));
  z-index:14;display:none;align-items:center;gap:9px;padding:7px 10px;border-radius:14px;
  background:rgba(11,26,31,.82);border:1px solid rgba(214,198,174,.24);color:#F2E9DA;
  box-shadow:0 8px 24px rgba(0,0,0,.35);max-width:calc(100vw - 20px);pointer-events:none}
#msStrip.on{display:flex}
#msStrip .msMid{min-width:118px;max-width:260px}
#msStrip .msTop{display:flex;align-items:baseline;gap:6px;font:700 13px/1.1 'Khat',system-ui,sans-serif}
#msStrip .msTop small{font:600 10px/1 inherit;opacity:.6}
#msStrip .msSub{font:400 10px/1.2 inherit;opacity:.72;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#msStrip.brief .msMid{max-width:430px}
#msStrip.brief .msSub{white-space:normal;line-height:1.4;font-size:11px;opacity:.95}
#msStrip .msBar{height:3px;border-radius:2px;background:rgba(242,233,218,.16);margin-top:5px;overflow:hidden}
#msStrip .msBar i{display:block;height:100%;width:0;background:#d6a64a;transition:width .2s}
#msStrip .msRight{text-align:center;min-width:52px}
#msStrip .msClock{font:800 17px/1 'Khat',system-ui,sans-serif;font-variant-numeric:tabular-nums;color:#f0c464}
#msStrip .msClock.low{color:#E0704E}
#msStrip .msClock.soon{color:#E8B04B}
#msStrip.urgent{border-color:rgba(224,112,78,.55);box-shadow:0 8px 24px rgba(224,112,78,.22)}
#msStrip.urgent .msClock.low{animation:msPulse .9s ease-in-out infinite}
@keyframes msPulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.12);opacity:.82}}
#msStrip .msDist{font:600 10px/1 inherit;opacity:.75;margin-top:3px}
#msStrip .msMini{pointer-events:auto;padding:7px 9px;border-radius:10px;border:1px solid rgba(214,198,174,.28);
  background:rgba(20,18,15,.6);color:#F2E9DA;font:700 11px/1 inherit}
#msStrip .msMini:active{background:rgba(214,166,74,.85);color:#221a0c}

#msCard,#msSheet{position:fixed;inset:0;z-index:24;display:none;align-items:center;justify-content:center;
  background:rgba(6,14,17,.72);padding:14px;backdrop-filter:blur(2px)}
#msCard.on,#msSheet.on{display:flex}
.msBox{width:100%;max-width:380px;border-radius:18px;background:linear-gradient(170deg,#123039,#0B1A1F);
  border:1px solid rgba(214,198,174,.22);box-shadow:0 18px 50px rgba(0,0,0,.55);padding:16px 16px 14px;
  color:#F2E9DA;font-family:'Khat',system-ui,sans-serif;max-height:calc(100vh - 24px);overflow:auto}
.msBox h2{margin:0;font-size:23px;line-height:1.15}
.msBox h2.win{color:#8FD3A6}.msBox h2.lose{color:#E0704E}
.msBox .msWhy{font-size:12px;opacity:.75;margin-top:3px}
.msBox .msBig{font:800 30px/1.1 inherit;color:#f0c464;margin:10px 0 2px;font-variant-numeric:tabular-nums}
.msBox .msBig small{font:700 13px/1 inherit;color:#D6C6AE;margin-inline-start:5px}
.msRows{display:flex;flex-direction:column;gap:6px;margin-top:11px}
.msRow{display:flex;justify-content:space-between;gap:10px;font:600 12px/1.2 inherit;
  padding:6px 9px;border-radius:9px;background:rgba(255,255,255,.045)}
.msRow span{opacity:.66;font-weight:400}
.msBtns{display:flex;gap:8px;margin-top:13px}
.msBtns button{flex:1;padding:12px 10px;border-radius:12px;border:0;font:800 15px/1 inherit;color:#0B1A1F;background:#E07A2E}
.msBtns button.ghost{background:rgba(242,233,218,.1);color:#F2E9DA;border:1px solid rgba(214,198,174,.28)}
.msBtns button:active{transform:translateY(1px)}
.msBtns button:disabled{opacity:.45}

#msMenu{display:flex;flex-direction:row;align-items:center;justify-content:center;gap:6px;
  flex-wrap:wrap;width:100%;margin-top:-6px}
.msChip{display:flex;align-items:center;gap:4px;padding:3px 8px;border-radius:8px;
  border:1px solid rgba(214,198,174,.24);background:rgba(11,26,31,.6);color:#D6C6AE;
  font:700 10.5px/1 inherit;white-space:nowrap;transition:border-color .15s,background .15s}
.msChip b{font-size:10.5px;color:#F2E9DA}
.msChip small{font:600 9px/1 inherit;opacity:.72}
.msChip.money b{font-size:11.5px;color:#f0c464;font-variant-numeric:tabular-nums}
.msChip.locked{opacity:.6}
.msChip.locked small{color:#E0A06E;opacity:.95}
.msChip.ready:hover{border-color:#2E8496}
.msChip.ready:active{border-color:#2E8496;background:rgba(23,80,94,.7)}
#msUpgBtn{padding:4px 9px;border-radius:8px;border:1px solid rgba(214,198,174,.3);
  background:rgba(11,26,31,.6);color:#F2E9DA;font:700 10.5px/1 inherit}
#msUpgBtn:active{background:rgba(214,166,74,.8);color:#221a0c}
.msUp{display:flex;flex-direction:column;gap:7px;margin-top:11px}
.msUpRow{display:flex;align-items:center;gap:9px;padding:8px 10px;border-radius:11px;
  background:rgba(255,255,255,.045);border:1px solid rgba(214,198,174,.12)}
.msUpRow .msUpName{flex:1;font:700 13px/1.2 inherit}
.msUpRow .msUpName small{display:block;font:400 10px/1.2 inherit;opacity:.65;margin-top:2px}
.msPips{display:flex;gap:3px}
.msPips i{width:8px;height:8px;border-radius:50%;background:rgba(242,233,218,.2)}
.msPips i.on{background:#d6a64a}
.msUpRow button{padding:8px 11px;border-radius:9px;border:0;background:#E07A2E;color:#0B1A1F;font:800 12px/1 inherit;min-width:74px}
.msUpRow button.off{background:rgba(242,233,218,.1);color:#C9BCA6}
.msUpRow button:disabled{opacity:.5}
#msMenu .msHead{font:800 12px/1 inherit;color:#D6C6AE;opacity:.75;letter-spacing:.3px}
@media (max-height:430px){
  #msMenu{gap:4px;margin-top:-7px}
  .msChip{font-size:10px;padding:2px 7px;gap:3px}
  .msChip b{font-size:10px}
  .msChip small{font-size:8.5px}
  .msChip.money span{display:none}
  .msChip.money b{font-size:11px}
  #msUpgBtn{padding:3px 8px;font-size:10px}
  .msBox{padding:11px 14px 10px;max-width:430px}
  .msBox h2{font-size:19px}
  .msBox .msWhy{font-size:11px;margin-top:2px}
  .msBox .msBig{font-size:22px;margin:5px 0 0}
  .msRows{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:7px}
  .msRow{font-size:11px;padding:4px 8px}
  .msBtns{margin-top:8px}
  .msBtns button{padding:10px 8px;font-size:14px}
  .msUp{margin-top:7px;gap:5px}
  .msUpRow{padding:6px 9px}
}
@media (orientation:portrait){
  #msStrip{bottom:calc(120px + env(safe-area-inset-bottom));padding:6px 8px;gap:7px}
  #msStrip .msMid{min-width:96px;max-width:150px}
  #msStrip .msClock{font-size:15px}
  #msMenu{gap:5px}
  .msChip{font-size:10.5px;padding:4px 7px}
}
`;

function buildDom() {
  if (domBuilt || typeof document === 'undefined') return;
  domBuilt = true;

  const style = document.createElement('style');
  style.id = 'msStyle';
  style.textContent = CSS;
  document.head.appendChild(style);

  // ---- in-run strip
  const strip = el('div', '');
  strip.id = 'msStrip';
  strip.innerHTML =
    '<button class="msMini" id="msBtnMissions">مهام</button>' +
    '<div class="msMid">' +
      '<div class="msTop"><span id="msTitle">—</span><small id="msTag"></small></div>' +
      '<div class="msSub" id="msSub">—</div>' +
      '<div class="msBar"><i id="msBarFill"></i></div>' +
    '</div>' +
    '<div class="msRight">' +
      '<div class="msClock" id="msClock">0:00</div>' +
      '<div class="msDist" id="msDist">—</div>' +
    '</div>';
  document.body.appendChild(strip);
  D.strip = strip;
  D.title = strip.querySelector('#msTitle');
  D.tag = strip.querySelector('#msTag');
  D.sub = strip.querySelector('#msSub');
  D.barFill = strip.querySelector('#msBarFill');
  D.clock = strip.querySelector('#msClock');
  D.dist = strip.querySelector('#msDist');
  strip.querySelector('#msBtnMissions').onclick = () => openSheet('missions');

  // ---- result card
  const card = el('div', '');
  card.id = 'msCard';
  card.innerHTML = '<div class="msBox" id="msCardBox"></div>';
  document.body.appendChild(card);
  D.card = card;
  D.cardBox = card.querySelector('#msCardBox');

  // ---- sheet (missions list / workshop), opened over the game or the menu
  const sheet = el('div', '');
  sheet.id = 'msSheet';
  sheet.innerHTML = '<div class="msBox" id="msSheetBox"></div>';
  document.body.appendChild(sheet);
  D.sheet = sheet;
  D.sheetBox = sheet.querySelector('#msSheetBox');
  sheet.onclick = (ev) => { if (ev.target === sheet) closeSheet(); };

  // ---- menu block, inserted into the existing menu column
  const wrap = document.querySelector('#start .menuWrap');
  const anchor = document.querySelector('#todRow');
  if (wrap) {
    const menu = el('div', '');
    menu.id = 'msMenu';
    menu.innerHTML =
      '<div class="msChip money"><span>قروشك</span><b id="msWallet">0</b><span>قرش</span></div>' +
      '<span id="msMenuCards" style="display:contents"></span>' +
      '<button id="msUpgBtn">طوّر</button>';
    if (anchor && anchor.parentNode === wrap) wrap.insertBefore(menu, anchor.nextSibling);
    else wrap.appendChild(menu);
    D.menu = menu;
    D.wallet = menu.querySelector('#msWallet');
    D.menuCards = menu.querySelector('#msMenuCards');
    menu.querySelector('#msUpgBtn').onclick = () => openSheet('upgrades');
    // the menu is a fixed, non-scrolling column: keep it inside a short screen
    const st = document.querySelector('#start');
    if (st) st.style.overflowY = 'auto';
  }
}

function missionCard(def) {
  const ok = unlocked(def);
  const best = save.best[def.id];
  const c = el('div', 'msChip ' + (ok ? 'ready' : 'locked'));
  c.dataset.id = def.id;
  c.title = ok
    ? (best ? def.title + ' — ' + (def.type === 'shaib' ? 'أحسن راحة ' + fmtNum(best.m) + ' قرش'
                    : 'أحسن ' + fmtTime(best.t) + ' · ' + fmtNum(best.m) + ' قرش') : def.title + ' — لسه ما جربتهاش')
    : def.title + ' — مقفولة، ' + def.need;
  c.innerHTML = '<b>' + def.title + '</b>' +
    (ok ? (best ? '<small>' + (def.type === 'shaib' ? fmtNum(best.m) : fmtTime(best.t)) + '</small>' : '')
        : '<small>' + def.need + '</small>');
  if (ok) c.onclick = () => { closeSheet(); start(def.id); };
  else c.onclick = () => openSheet('missions');
  return c;
}

function syncMenu() {
  if (!domBuilt) return;
  if (D.wallet) D.wallet.textContent = fmtNum(save.money);
  if (D.menuCards) {
    D.menuCards.textContent = '';
    for (const def of DEFS) D.menuCards.appendChild(missionCard(def));
  }
  if (D.sheet && D.sheet.classList.contains('on') && D.sheet.dataset.kind === 'missions') openSheet('missions');
}

let flashUntil = 0, flashText = '', flashBrief = false, flashLoud = false;

// The strip is written every frame, but only the fields whose value changed: a reaction
// must land in the same frame as the event, and a countdown must not cost 60 writes a
// second. There is no throttle here — the cache does that job.
const lastPaint = {};
function put(node, key, value) {
  if (!node || lastPaint[key] === value) return;
  lastPaint[key] = value;
  node.textContent = value;
}

function paintStrip(force) {
  if (!domBuilt || !D.strip) return;
  const live = !!(M.st === 'active' && M.run);
  const onNow = D.strip.classList.contains('on');
  if (live !== onNow) D.strip.classList.toggle('on', live);
  if (!live) { for (const k in lastPaint) delete lastPaint[k]; return; }
  const now = nowMs();
  const run0 = M.run;

  const sub = run0.phase === 'pickup' ? run0.def.sub
    : run0.phase === 'drop' ? (run0.type === 'shaib'
        ? run0.pax.name + ' · راحة ' + '●'.repeat(Math.max(0, run0.def.maxFear - run0.fear)) + '○'.repeat(run0.fear)
        : run0.pax ? run0.pax.name + ' · ' + run0.pax.dest
        : (run0.target && run0.target.name ? 'وصّل في ' + run0.target.name : 'وصّل الراكب'))
    : run0.type === 'cleanrun' ? ('خبطات ' + '●'.repeat(run0.strikes) + '○'.repeat(Math.max(0, run0.def.maxStrikes - run0.strikes)))
    : run0.type === 'shaib' ? ('راحة ' + '●'.repeat(Math.max(0, run0.def.maxFear - run0.fear)) + '○'.repeat(run0.fear))
    : ('لمّيت ' + run0.markers.filter((m) => m.done).length + ' من ' + run0.markers.length);

  // pressure: the clock gains a tenth under ten seconds, and the strip says so
  const clock = !run0.timed ? '—' : (run0.timeLeft < 10 ? run0.timeLeft.toFixed(1) : fmtTime(run0.timeLeft));
  const p = carPos();
  const dist = run0.target ? fmtDist(d2(p.x, p.y, run0.target.x, run0.target.z)) : '—';
  let hint = '';
  if (now < flashUntil) hint = flashText;
  else if (run0.phase === 'pickup' && run0.target && d2(p.x, p.y, run0.target.x, run0.target.z) < 30) {
    hint = speedKmh() < R.stopKmh ? 'قف ثانية…' : 'قف جوّه';
  }

  put(D.title, 'title', run0.def.title);
  put(D.tag, 'tag', run0.def.tag);
  put(D.sub, 'sub', hint || sub);
  put(D.clock, 'clock', clock);
  put(D.dist, 'dist', dist);
  const bar = (progressOf(run0) * 100).toFixed(1) + '%';
  if (lastPaint.bar !== bar) { lastPaint.bar = bar; D.barFill.style.width = bar; }

  // colour and urgency, recomputed every frame but written only when the state changes
  const tone = hint ? (now < flashUntil ? (flashBrief ? 'brief' : (flashLoud ? 'loud' : 'say')) : 'warn') : 'normal';
  if (lastPaint.tone !== tone) {
    lastPaint.tone = tone;
    D.sub.style.color = tone === 'warn' ? '#E0704E' : tone === 'brief' ? '#F2E9DA'
      : tone === 'loud' ? '#FF8A5C' : tone === 'say' ? '#f0c464' : '';
    D.sub.style.opacity = tone === 'normal' ? '' : '1';
    D.sub.style.fontWeight = tone === 'loud' ? '800' : '';
    D.sub.style.fontSize = tone === 'loud' ? '12.5px' : '';
    D.strip.classList.toggle('brief', tone === 'brief');
  }
  const urg = !run0.timed ? '' : run0.timeLeft < 10 ? 'crit' : run0.timeLeft < 30 ? 'soon' : '';
  if (lastPaint.urg !== urg) {
    lastPaint.urg = urg;
    D.clock.classList.toggle('soon', urg === 'soon');
    D.clock.classList.toggle('low', urg === 'crit');
    D.strip.classList.toggle('urgent', !!urg);
  }
}

function flashStrip(text, holdMs, kind) {
  flashText = text;
  flashBrief = kind === 'brief';
  flashLoud = kind === 'loud';
  flashUntil = nowMs() + (holdMs || 1300);
  if (domBuilt && D.sub) {
    D.sub.textContent = text;
    D.sub.style.color = flashBrief ? '#F2E9DA' : '#f0c464';
    D.sub.style.opacity = '1';
    if (D.strip) D.strip.classList.toggle('brief', flashBrief);
  }
}

const WHY = {
  scared: 'الشايب خاف ونزل',
  crash: 'خبطة واحدة وخلص المشوار',
  delivered: 'الراكب وصل بالسلامة',
  route: 'خلصت الخمس نقط',
  collected: 'لمّيت الطلبات كلها',
  time: 'الوقت خلص',
  strikes: 'تلات خبطات وخلاص',
  quit: 'سيبت المهمة',
};

function showCard(ok, reason, extra) {
  if (!domBuilt) return;
  const run0 = M.run;
  const box = D.cardBox;
  const best = save.best[run0.id];
  const newBest = run0.newBest;
  const pax = run0.pax;
  const isDelivery = run0.type === 'delivery' || run0.type === 'shaib';
  const rough = run0.strikes > 0;
  // the tip is not new money: it is carved out of the time bonus, so the economy the
  // user set (base 150 + up to 100 time + 50 clean) is exactly what it was
  const tip = ok && isDelivery ? Math.min(20, Math.max(0, extra.timeBonus)) : 0;

  const rows = [];
  const shaib = run0.type === 'shaib';
  if (!shaib) rows.push(['الوقت', fmtTime(run0.elapsed)]);
  if (ok && shaib) {
    rows.push(['الراحة', '+' + fmtNum(extra.timeBonus)]);
    rows.push(['خاف', run0.fear ? run0.fear + ' مرة' : 'ولا مرة']);
  } else if (ok) {
    if (tip > 0) {
      rows.push(['بقشيش', '+' + fmtNum(tip)]);
      rows.push(['بونص الوقت', '+' + fmtNum(extra.timeBonus - tip)]);
    } else {
      rows.push(['بونص الوقت', '+' + fmtNum(extra.timeBonus)]);
    }
    rows.push(['بونص نضيف', extra.cleanBonus ? '+' + fmtNum(extra.cleanBonus) : 'مافيش (خبطت ' + run0.strikes + ')']);
  } else {
    rows.push(['اللي خدته', fmtNum(run0.earned) + ' قرش']);
  }
  if (isDelivery && pax) rows.push(['الراكب', pax.name + ' — ' + pax.why]);
  rows.push(shaib ? ['أحسن راحة', best ? fmtNum(best.m) + ' قرش' : '—']
                  : ['أحسن وقت', best ? fmtTime(best.t) : '—']);
  rows.push(['قروشك', fmtNum(save.money) + ' قرش']);

  const outro = run0.def.outro;
  const after = outro ? (ok ? (outro.ok || '') : (outro[reason] || outro.time || '')) : '';
  const line = isDelivery && pax
    ? pax.name + ': ' + (ok && !rough ? pax.thanks : pax.rough)
    : (after || WHY[reason] || '');

  box.innerHTML =
    '<h2 class="' + (ok ? 'win' : 'lose') + '">' + (ok ? (run0.type === 'delivery' ? 'وصلت!' : 'تمام!') : 'ما كملتش') + '</h2>' +
    '<div class="msWhy">' + line + (newBest ? ' · أحسن نتيجة ليك' : '') + '</div>' +
    '<div class="msBig">' + (ok ? '+' : '') + fmtNum(run0.earned) + ' <small>قرش</small></div>' +
    '<div class="msRows">' + rows.map((r) => '<div class="msRow"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>').join('') + '</div>' +
    '<div class="msBtns">' +
      '<button id="msRetry">تاني</button>' +
      '<button class="ghost" id="msDone">خلص</button>' +
    '</div>';
  box.querySelector('#msRetry').onclick = () => { hideCard(); retry(); };
  box.querySelector('#msDone').onclick = () => { hideCard(); M.st = 'idle'; paintStrip(true); };
  D.card.classList.add('on');
  run0.newBest = false;
}

function hideCard() { if (D.card) D.card.classList.remove('on'); }

function openSheet(kind) {
  if (!domBuilt) return;
  const box = D.sheetBox;
  D.sheet.dataset.kind = kind;
  if (kind === 'missions') {
    box.innerHTML =
      '<h2>المهام</h2>' +
      '<div class="msWhy">قروشك ' + fmtNum(save.money) + ' قرش · خلصت ' + save.completed + ' مهمة</div>' +
      '<div class="msRows" id="msSheetRows"></div>' +
      '<div class="msBtns">' +
        '<button class="ghost" id="msToUp">الورشة</button>' +
        '<button class="ghost" id="msClose">قفل</button>' +
      '</div>';
    const rows = box.querySelector('#msSheetRows');
    for (const def of DEFS) {
      const ok = unlocked(def);
      const best = save.best[def.id];
      const r = el('div', 'msRow');
      r.innerHTML = '<b>' + def.title + '</b><span>' +
        (ok ? (best ? (def.type === 'shaib' ? 'أحسن راحة ' + fmtNum(best.m) + ' قرش' : 'أحسن ' + fmtTime(best.t) + ' · ' + fmtNum(best.m) + ' قرش') : 'لسه ما جربتهاش')
            : 'مقفولة — ' + def.need) + '</span>';
      if (ok) { r.style.cursor = 'pointer'; r.onclick = () => { closeSheet(); start(def.id); }; }
      rows.appendChild(r);
    }
    box.querySelector('#msClose').onclick = closeSheet;
    box.querySelector('#msToUp').onclick = () => openSheet('upgrades');
  } else {
    const u = save.upgrades;
    box.innerHTML =
      '<h2>الورشة</h2>' +
      '<div class="msWhy">التطوير واحد لكل العربيات · قروشك ' + fmtNum(save.money) + ' قرش</div>' +
      '<div class="msUp" id="msUpRows"></div>' +
      '<div class="msBtns"><button class="ghost" id="msClose2">قفل</button></div>';
    const rows = box.querySelector('#msUpRows');
    for (const line of UPGRADES) {
      const lvl = u[line.key];
      const cost = line.costs[lvl];
      const row = el('div', 'msUpRow');
      row.innerHTML =
        '<div class="msUpName">' + line.name + '<small>' + line.note + '</small></div>' +
        '<div class="msPips">' + [0, 1, 2].map((i) => '<i class="' + (i < lvl ? 'on' : '') + '"></i>').join('') + '</div>';
      const btn = el('button', '', cost == null ? 'آخر مستوى' : fmtNum(cost));
      if (cost == null) { btn.className = 'off'; btn.disabled = true; }
      else if (save.money < cost) { btn.className = 'off'; btn.disabled = true; btn.textContent = fmtNum(cost) + '؟'; }
      else {
        btn.onclick = () => {
          if (save.money < cost) return;
          save.money -= cost;
          save.upgrades[line.key] = lvl + 1;
          persist();
          applyUpgrades();
          syncMenu();
          openSheet('upgrades');
        };
      }
      row.appendChild(btn);
      rows.appendChild(row);
    }
    box.querySelector('#msClose2').onclick = closeSheet;
  }
  D.sheet.classList.add('on');
}

function closeSheet() { if (D.sheet) D.sheet.classList.remove('on'); }

// ---------------------------------------------------------------- tick driver
let lastT = nowMs();
function loop() {
  const now = nowMs();
  const dt = Math.min(0.05, Math.max(0, (now - lastT) / 1000));
  lastT = now;
  if (now - M.lastExternal > 1000) { tick(dt); }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(loop);
}

export function update(dt) {
  M.lastExternal = nowMs();
  tick(typeof dt === 'number' && dt > 0 ? Math.min(0.05, dt) : 1 / 60);
}

// ---------------------------------------------------------------- module wiring
loadSave();
applyUpgrades();

if (typeof document !== 'undefined') {
  buildDom();
  syncMenu();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(loop);
}

export const missions = {
  state, init, start, update, current,
  retry, abort, openSheet, closeSheet, effects,
  defs: DEFS, upgradeLines: UPGRADES,
  save: () => save,
  reset: () => { save = blankSave(); persist(); applyUpgrades(); syncMenu(); },
  _debug: { M, G, MK, tick },
};
export default missions;
