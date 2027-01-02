// ---------------------------------------------------------------- audio
// Procedural engine, tyres and wind. No samples: two oscillators through a lowpass,
// one noise buffer reused by the rattle, the tyres and the wind.
//
//   init()                 once, after the first user gesture
//   update(dt, d)          every fixed step, d = { speed, maxSpeed, throttle,
//                          braking, lateral, slipAngle } (metres/second, 0/1, m/s)
//   playImpact(strength)   one-shot, strength 0..1
//   stats()                { engine } for the QA harness
//   state()                the AudioContext state, or 'none'
//
// Everything the sound needs is inside this file: nodes, buffers, modulation.
let actx = null, audio = null, audioFails = 0;

export function stats() {
  if (!audio) return { freq: 0, filter: 0, engine: 0, tyre: 0, wind: 0, fails: audioFails };
  return {
    freq: +audio.osc1.frequency.value.toFixed(1),
    filter: Math.round(audio.engFilter.frequency.value),
    engine: +audio.engGain.gain.value.toFixed(4),
    tyre: +audio.tyreGain.gain.value.toFixed(4),
    wind: +audio.windGain.gain.value.toFixed(4),
    fails: audioFails,
  };
}
export function state() { return actx ? actx.state : 'none'; }


function noiseBuffer(ctx, seconds, rate) {
  const len = Math.floor((rate || 22050) * seconds);
  const buf = ctx.createBuffer(1, len, rate || 22050);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    last = 0.82 * last + 0.18 * w;      // a little low-pass so it reads as air, not hiss
    d[i] = last * 1.7;
  }
  return buf;
}

export function init() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { audioFails++; return; }
  try { actx = new AC({ latencyHint: 'interactive' }); } catch (e) { audioFails++; return; }
  const master = actx.createGain(); master.gain.value = 0.85;
  const comp = actx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 3.5;
  comp.attack.value = 0.005; comp.release.value = 0.2;
  master.connect(comp); comp.connect(actx.destination);

  const buf = noiseBuffer(actx, 2);

  // engine: sawtooth fundamental + square octave through one lowpass, plus a rattle
  const engGain = actx.createGain(); engGain.gain.value = 0.0001;
  const engFilter = actx.createBiquadFilter();
  engFilter.type = 'lowpass'; engFilter.frequency.value = 520; engFilter.Q.value = 5;
  const osc1 = actx.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.value = 30;
  const osc2 = actx.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 60;
  const g1 = actx.createGain(); g1.gain.value = 0.55;
  const g2 = actx.createGain(); g2.gain.value = 0.20;
  osc1.connect(g1); osc2.connect(g2); g1.connect(engFilter); g2.connect(engFilter);
  const rattle = actx.createBufferSource(); rattle.buffer = buf; rattle.loop = true;
  const rattleHP = actx.createBiquadFilter(); rattleHP.type = 'highpass'; rattleHP.frequency.value = 240;
  const rattleGain = actx.createGain(); rattleGain.gain.value = 0.05;
  rattle.connect(rattleHP); rattleHP.connect(rattleGain); rattleGain.connect(engFilter);
  engFilter.connect(engGain); engGain.connect(master);

  // tyres: one noise buffer through a bandpass at 1800 Hz, driven by slip angle
  const tyreSrc = actx.createBufferSource(); tyreSrc.buffer = buf; tyreSrc.loop = true;
  const tyreBP = actx.createBiquadFilter(); tyreBP.type = 'bandpass';
  tyreBP.frequency.value = 1800; tyreBP.Q.value = 1.6;
  const tyreGain = actx.createGain(); tyreGain.gain.value = 0.0001;
  tyreSrc.connect(tyreBP); tyreBP.connect(tyreGain); tyreGain.connect(master);

  // wind: same buffer through a lowpass, linear with speed and capped
  const windSrc = actx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
  const windLP = actx.createBiquadFilter(); windLP.type = 'lowpass'; windLP.frequency.value = 600;
  const windGain = actx.createGain(); windGain.gain.value = 0.0001;
  windSrc.connect(windLP); windLP.connect(windGain); windGain.connect(master);

  // impact: two short layers, metal and glass, fired per collision
  const impGain = actx.createGain(); impGain.gain.value = 0.0001; impGain.connect(master);
  const impMetal = actx.createBiquadFilter(); impMetal.type = 'bandpass';
  impMetal.frequency.value = 320; impMetal.Q.value = 0.9; impMetal.connect(impGain);
  const impGlass = actx.createBiquadFilter(); impGlass.type = 'highpass';
  impGlass.frequency.value = 3200; impGlass.connect(impGain);

  // body: the low half of the note, the part you feel rather than hear
  const osc3 = actx.createOscillator(); osc3.type = 'sine'; osc3.frequency.value = 26;
  const g3 = actx.createGain(); g3.gain.value = 0.42;
  const bodyLP = actx.createBiquadFilter(); bodyLP.type = 'lowpass'; bodyLP.frequency.value = 180;
  osc3.connect(g3); g3.connect(bodyLP); bodyLP.connect(engGain);

  osc1.start(); osc2.start(); osc3.start(); rattle.start(); tyreSrc.start(); windSrc.start();
  audio = { master, comp, engGain, engFilter, osc1, osc2, osc3, rattleGain, tyreSrc, tyreBP, tyreGain, windLP, windGain, impGain, impMetal, impGlass, buf };
  if (actx.state === 'suspended') actx.resume();
}


export function update(dt, d) {
  if (!audio || !actx) return;
  const sp = d.speed, maxSpeed = Math.max(1, d.maxSpeed);
  const throttle = d.throttle, braking = d.braking;
  // Gears, not one long ramp. Four ratios with a rev range each: the note climbs inside a
  // gear and drops when it shifts, which is the difference between an engine and a hum.
  const ratio = sp / maxSpeed;
  const SHIFT = [0, 0.26, 0.50, 0.76, 1.02];
  let gear = 0;
  while (gear < SHIFT.length - 2 && ratio > SHIFT[gear + 1]) gear++;
  const inGear = Math.max(0, Math.min(1, (ratio - SHIFT[gear]) / Math.max(0.02, SHIFT[gear + 1] - SHIFT[gear])));
  const rpm = 900 + inGear * 4300 + throttle * 380 + braking * 90;
  const f = 26 + (rpm / 60) * 3.0;
  const now = actx.currentTime;
  audio.osc1.frequency.setTargetAtTime(f, now, 0.05);
  audio.osc2.frequency.setTargetAtTime(f * 2.02, now, 0.05);
  audio.osc3.frequency.setTargetAtTime(f * 0.5, now, 0.06);
  audio.engFilter.frequency.setTargetAtTime(400 + throttle * 2600, now, 0.08);
  const idle = sp < 1.2 ? 0.028 : 0.05;   // a stopped car idles, it does not hum at driving level
  // The firing pulse of a single cylinder: the amplitude beats at the firing rate, which
  // is what the ear reads as an engine under load rather than a tone generator.
  const fire = 1 + 0.16 * Math.sin(now * (rpm / 60) * 3.1);
  const engLevel = (idle + throttle * 0.16 + ratio * 0.06) * fire;
  audio.engGain.gain.setTargetAtTime(engLevel, now, 0.1);
  audio.rattleGain.gain.setTargetAtTime(0.02 + throttle * 0.05 + (sp > 1 ? 0.02 : 0), now, 0.1);

  // slip angle from the lateral speed the physics already tracks
  const slip = Math.max(d.slipAngle || 0, Math.abs(d.lateral) / Math.max(1.5, sp));
  const squeal = slip > 0.35 ? Math.min(1, (slip - 0.35) / 0.5) : 0;
  const tyreLevel = Math.min(0.16, slip * 0.22) + squeal * 0.1;
  audio.tyreGain.gain.setTargetAtTime(tyreLevel, now, 0.06);
  audio.tyreBP.frequency.setTargetAtTime(1500 + squeal * 900, now, 0.1);

  const speedRatio = Math.min(1, sp / 33);
  let windLevel = Math.min(0.09, speedRatio * 0.09);
  windLevel *= (1 - Math.min(0.45, engLevel * 2.2));   // duck the wind when the engine rises
  audio.windGain.gain.setTargetAtTime(windLevel, now, 0.12);
  audio.windLP.frequency.setTargetAtTime(420 + speedRatio * 420, now, 0.12);
}

export function playImpact(strength) {
  if (!audio || !actx) return;
  const t = actx.currentTime;
  const g = audio.impGain.gain;
  g.cancelScheduledValues(t);
  g.setValueAtTime(Math.min(0.9, 0.18 + strength * 0.7), t);
  g.exponentialRampToValueAtTime(0.0001, t + 0.28);
  const m = actx.createBufferSource(); m.buffer = audio.buf;
  const mg = actx.createGain(); mg.gain.value = Math.min(0.6, 0.2 + strength * 0.5);
  const mlp = actx.createBiquadFilter(); mlp.type = 'bandpass';
  mlp.frequency.value = 240 + strength * 180; mlp.Q.value = 0.8;
  m.connect(mlp); mlp.connect(mg); mg.connect(audio.impGain);
  const gl = actx.createBufferSource(); gl.buffer = audio.buf;
  const gg = actx.createGain(); gg.gain.value = Math.min(0.35, strength * 0.3);
  const ghp = actx.createBiquadFilter(); ghp.type = 'highpass'; ghp.frequency.value = 3600;
  gl.connect(ghp); ghp.connect(gg); gg.connect(audio.impGain);
  m.start(t); m.stop(t + 0.3); gl.start(t); gl.stop(t + 0.18);
  audio.engGain.gain.setTargetAtTime(0.01, t, 0.04);
  audio.engGain.gain.setTargetAtTime(0.05, t + 0.12, 0.2);
}

