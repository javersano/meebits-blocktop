// Every sound is made on the spot with WebAudio: no files to load. Nothing plays until the first touch.
export function createAudio() {
  let ctx = null, master = null, noise = null, on = true;
  function unlock() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = on ? 0.5 : 0;
    const squash = ctx.createDynamicsCompressor();
    master.connect(squash); squash.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  function tone(type, f0, f1, dur, vol, at = 0) {
    if (!ctx) return;
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function hiss(kind, f0, f1, dur, vol, at = 0, q = 1) {
    if (!ctx) return;
    const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; f.type = kind; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur + 0.02);
  }
  const SOUNDS = {
    select() { tone('triangle', 660, 880, 0.07, 0.18); },
    step() { hiss('lowpass', 500, 200, 0.07, 0.25); tone('sine', 120, 80, 0.06, 0.25); },
    thud() { tone('sine', 150, 55, 0.14, 0.6); hiss('lowpass', 700, 150, 0.09, 0.4); },
    hit() { hiss('bandpass', 1800, 500, 0.09, 0.7, 0, 0.8); tone('square', 220, 90, 0.08, 0.3); },
    slam() { tone('sine', 110, 38, 0.3, 0.9); hiss('lowpass', 1200, 120, 0.22, 0.7); },
    burst() { for (let i = 0; i < 6; i++) tone('square', 900 + i * 170, 300 + i * 60, 0.05, 0.1, i * 0.028); hiss('highpass', 3000, 6000, 0.18, 0.18); },
    zap() { tone('sawtooth', 180, 1400, 1.1, 0.16); tone('sine', 1400, 2200, 1.1, 0.1, 0.05); },
    promote() { [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.22, 0.24, i * 0.09)); },
    check() { tone('square', 740, 740, 0.09, 0.2); tone('square', 988, 988, 0.14, 0.2, 0.11); },
    win() { [392, 523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.3, 0.26, i * 0.12)); },
    lose() { [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, f * 0.97, 0.34, 0.24, i * 0.16)); },
    draw() { tone('triangle', 440, 440, 0.25, 0.2); tone('triangle', 440, 440, 0.3, 0.2, 0.3); },
    no() { tone('square', 160, 120, 0.1, 0.16); },
  };
  return {
    unlock,
    play(name) { if (on && ctx && SOUNDS[name]) SOUNDS[name](); },
    setOn(v) { on = v; if (master) master.gain.value = v ? 0.5 : 0; },
  };
}
