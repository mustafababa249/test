// ---------------------------------------------------------------- missions
// The exported surface for missions. Nothing is implemented yet: the stub keeps the
// shape so the HUD and the frame loop can call it, and a specialist fills it in
// without touching main.js.
//
//   state             read-only snapshot for the HUD:
//                     { active, title, progress, score, finished }
//   init(deps)        once, with what the mission system may read:
//                     { car, landmarks, streetName, onFinish }
//   start(id)         begin a mission by id; unknown ids are ignored
//   update(dt)        called every frame with the frame delta in seconds

export const state = {
  active: null,
  title: '',
  progress: 0,
  score: 0,
  finished: false,
};

let deps = null;

export function init(d) { deps = d; }

export function start(id) {}

export function update(dt) {}

// for a future HUD read; keeps deps out of the exported state
export function current() { return state; }
