// Sound, all synthesized in WebAudio: no audio files. The context starts on the first tap or key,
// as browsers require.

export function createAudio() {
  let ctx = null, master = null, on = true, beat = 0, step = 0, nextAt = 0, noiseBuf = null;

  function unlock() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
      const squash = ctx.createDynamicsCompressor();
      master = ctx.createGain(); master.gain.value = on ? 0.55 : 0;
      master.connect(squash); squash.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      nextAt = ctx.currentTime + 0.1;
      beat = setInterval(groove, 90);
    } catch { ctx = null; }
  }

  /** A pitched blip: wave, from f0 gliding to f1 over `dur`, at volume `vol`, starting `at` seconds from now. */
  function tone(type, f0, f1, dur, vol, at = 0) {
    if (!ctx) return;
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  /** A burst of filtered noise: filter kind, sweeping f0 to f1. */
  function hiss(kind, f0, f1, dur, vol, at = 0, q = 1) {
    if (!ctx) return;
    const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = kind; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.03, dur / 4)); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  const crowd = (vol, dur = 1.3) => { hiss('bandpass', 700, 1500, dur, vol, 0, 0.6); hiss('bandpass', 2200, 1200, dur * 0.8, vol * 0.5, 0.05, 0.8); };
  const thump = (vol = 0.5) => { tone('sine', 170, 70, 0.09, vol); hiss('lowpass', 900, 200, 0.05, vol * 0.4); };
  const clank = (vol = 0.25) => { tone('square', 523, 500, 0.22, vol * 0.5); tone('sine', 790, 770, 0.3, vol); tone('sine', 1180, 1150, 0.18, vol * 0.5); };

  // a boom-bap loop: kick, snare, hats and a bass line in A minor, 16 steps at 92 bpm
  const KICK = [1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0], SNARE = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1];
  const BASS = [55, 0, 0, 55, 0, 0, 65.4, 0, 49, 0, 0, 49, 0, 0, 73.4, 0];
  function groove() {
    if (!ctx || !on || ctx.state !== 'running') { if (ctx) nextAt = ctx.currentTime + 0.1; return; }
    while (nextAt < ctx.currentTime + 0.2) {
      const at = nextAt - ctx.currentTime, i = step % 16;
      if (KICK[i]) tone('sine', 120, 42, 0.16, 0.5, at);
      if (SNARE[i]) { hiss('bandpass', 1900, 1500, 0.11, 0.2, at, 0.7); tone('triangle', 210, 160, 0.07, 0.12, at); }
      hiss('highpass', 7000, 7000, i % 2 ? 0.03 : 0.05, i % 4 === 2 ? 0.07 : 0.04, at);
      if (BASS[i]) tone('sawtooth', BASS[i], BASS[i], 0.2, 0.11, at);
      nextAt += 60 / 92 / 4 * (i % 2 ? 0.92 : 1.08);   // a little swing
      step++;
    }
  }

  /** Play what the sim says happened. `mine`: the listener's team, or -1. */
  function event(e, mine) {
    if (!ctx || !on) return;
    switch (e.type) {
      case 'bounce': thump(Math.min(0.5, 0.12 + e.v * 0.05)); break;
      case 'dribble': thump(0.28); break;
      case 'rim': case 'miss': clank(); break;
      case 'board': tone('square', 140, 110, 0.08, 0.2); break;
      case 'fence': hiss('bandpass', 3200, 1800, 0.25, 0.15, 0, 4); break;
      case 'shot': hiss('highpass', 2500, 4000, 0.08, 0.05); break;
      case 'pass': hiss('bandpass', 900, 1700, 0.09, 0.09); break;
      case 'score': if (e.kind !== 'dunk') hiss('bandpass', 5200, 1400, 0.32, 0.3, 0, 1.2); crowd(e.pts >= 3 ? 0.3 : 0.2); break;
      case 'dunk': thump(0.8); clank(0.4); hiss('lowpass', 500, 90, 0.35, 0.5); crowd(0.38, 1.8); break;
      case 'block': hiss('highpass', 1500, 600, 0.09, 0.5); crowd(0.2, 0.9); break;
      case 'steal': tone('triangle', 520, 880, 0.08, 0.2); break;
      case 'ankle': tone('sawtooth', 700, 150, 0.35, 0.12); crowd(0.3, 1.5); break;
      case 'trick': tone('triangle', 330 + 60 * Math.min(e.combo, 6), 440 + 60 * Math.min(e.combo, 6), 0.06, 0.1); break;
      case 'heat': [0, 1, 2, 3].forEach((k) => tone('square', 440 * 2 ** (k / 3), 440 * 2 ** (k / 3), 0.12, 0.13, k * 0.07)); crowd(0.3, 1.6); break;
      case 'violation': tone('square', 196, 196, 0.5, 0.18); break;
      case 'win': [0, 4, 7, 12].forEach((k, i) => tone('square', 330 * 2 ** (k / 12), 330 * 2 ** (k / 12), 0.25, e.team === mine ? 0.16 : 0.07, i * 0.13)); crowd(0.4, 2.6); break;
      default:
    }
  }

  return {
    unlock, event,
    setOn(v) { on = v; if (master) master.gain.value = v ? 0.55 : 0; },
    get on() { return on; },
    close() { clearInterval(beat); },
  };
}
