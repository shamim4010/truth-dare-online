"use client";

/**
 * Feedback layer: synthesized sound (no audio files to ship) and haptics.
 * Every call is a safe no-op when disabled, unsupported or blocked by the browser.
 */

let ctx = null;

function audio() {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch { return null; }
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

function tone({ freq = 440, to, dur = 0.12, type = "sine", gain = 0.08, delay = 0 }) {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + delay;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

const SOUNDS = {
  tick: () => tone({ freq: 1500, to: 900, dur: 0.045, type: "square", gain: 0.025 }),
  land: () => { tone({ freq: 220, to: 110, dur: 0.25, type: "triangle", gain: 0.12 }); tone({ freq: 660, dur: 0.2, gain: 0.05, delay: 0.05 }); },
  card: () => tone({ freq: 300, to: 760, dur: 0.18, type: "triangle", gain: 0.07 }),
  accept: () => [523, 659, 784].forEach((f, i) => tone({ freq: f, dur: 0.16, gain: 0.07, delay: i * 0.08 })),
  reject: () => tone({ freq: 240, to: 130, dur: 0.28, type: "sawtooth", gain: 0.05 }),
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone({ freq: f, dur: 0.22, gain: 0.07, delay: i * 0.1 })),
  pop: () => tone({ freq: 520, to: 880, dur: 0.07, gain: 0.05 }),
  points: () => [784, 988, 1175, 1568].forEach((f, i) => tone({ freq: f, dur: 0.14, gain: 0.05, delay: i * 0.07 })),
  streak: () => [659, 880, 1318].forEach((f, i) => tone({ freq: f, dur: 0.12, type: "triangle", gain: 0.06, delay: i * 0.06 })),
  penalty: () => tone({ freq: 330, to: 200, dur: 0.22, type: "triangle", gain: 0.05 }),
};

const HAPTICS = { tick: 8, land: [30, 40, 30], card: 15, accept: [20, 30, 20], reject: 60, win: [40, 60, 40, 60, 120], pop: 6, points: [15, 25, 15], streak: [20, 20, 40], penalty: 40 };

export function playFx(name, prefs = {}) {
  if (prefs.sound !== false && SOUNDS[name]) SOUNDS[name]();
  if (prefs.haptics !== false && typeof navigator !== "undefined" && navigator.vibrate && HAPTICS[name]) {
    try { navigator.vibrate(HAPTICS[name]); } catch { /* unsupported */ }
  }
}

export function webglSupported() {
  if (typeof document === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch {
    return false;
  }
}
