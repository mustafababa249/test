// ---------------------------------------------------------------- audio
// The exported surface the game talks to. Everything behind it is a no-op until the
// audio pass lands: wiring the calls now means the audio work never touches main.js.
//
//   init()            called once, after the first user gesture (browsers need one)
//   setEngine(x)      engine load, 0..1 (throttle and speed already folded together)
//   setTyres(x)       tyre slip, 0..1
//   setWind(x)        wind and road noise, 0..1, follows speed
//   playImpact(s)     one-shot, s = strength 0..1
//
// A real implementation owns its AudioContext, nodes and buffers inside this file.

export function init() {}

export function setEngine(x) {}

export function setTyres(x) {}

export function setWind(x) {}

export function playImpact(s) {}
