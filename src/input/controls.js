// Stick and three buttons, from touch, keyboard or a gamepad, as one input frame for the sim.
// The camera looks across the court from the near sideline, so stick right is +X and stick down is +Z.

export function createControls(stage) {
  const $ = (id) => stage.querySelector(`#${id}`);
  const pad = $('pad'), stickEl = $('stick'), knob = $('knob');
  const keys = new Set(), touch = { shoot: 0, pass: 0, trick: 0 };
  const latch = { shoot: 0, pass: 0, trick: 0 };       // a press between two reads still counts once
  let rotated = false, stickId = null, ox = 0, oy = 0, sx = 0, sy = 0, wasShoot = 0, shootAt = 0;
  const R = 52;

  /** Pointer position in the stage's own coordinates, whichever way the stage is turned. */
  const at = (e) => (rotated ? { x: e.clientY, y: window.innerWidth - e.clientX } : { x: e.clientX, y: e.clientY });
  const width = () => (rotated ? window.innerHeight : window.innerWidth);

  pad.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.btn') || e.pointerType === 'mouse' || stickId !== null) return;
    const p = at(e);
    if (p.x > width() * 0.55) return;
    stickId = e.pointerId; ox = p.x; oy = p.y; sx = sy = 0;
    stickEl.style.left = `${ox}px`; stickEl.style.top = `${oy}px`; stickEl.style.bottom = 'auto';
    pad.setPointerCapture(e.pointerId);
  });
  pad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickId) return;
    const p = at(e);
    let dx = (p.x - ox) / R, dy = (p.y - oy) / R;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    sx = dx; sy = dy;
    knob.style.transform = `translate(${dx * R * 0.6}px, ${dy * R * 0.6}px)`;
  });
  const lift = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null; sx = sy = 0;
    knob.style.transform = ''; stickEl.style.left = ''; stickEl.style.top = ''; stickEl.style.bottom = '';
  };
  pad.addEventListener('pointerup', lift);
  pad.addEventListener('pointercancel', lift);
  for (const name of ['shoot', 'pass', 'trick']) {
    const b = $(`b-${name}`);
    const set = (v) => (e) => { e.preventDefault(); touch[name] = v; if (v) latch[name] = 1; b.classList.toggle('down', v === 1); if (v) b.setPointerCapture(e.pointerId); };
    b.addEventListener('pointerdown', set(1));
    b.addEventListener('pointerup', set(0));
    b.addEventListener('pointercancel', set(0));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  const KEY = { KeyJ: 'shoot', Space: 'shoot', KeyK: 'pass', KeyL: 'trick', ShiftLeft: 'trick', ShiftRight: 'trick' };
  window.addEventListener('keydown', (e) => {
    if (e.repeat || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    keys.add(e.code);
    if (KEY[e.code]) latch[KEY[e.code]] = 1;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => { keys.clear(); touch.shoot = touch.pass = touch.trick = 0; });
  const key = (...codes) => (codes.some((c) => keys.has(c)) ? 1 : 0);

  /** The frame for this tick. `hold` is how long SHOOT was down, reported once on the frame it is let go. */
  function read() {
    let mx = sx, mz = sy, shoot = touch.shoot | latch.shoot, pass = touch.pass | latch.pass, trick = touch.trick | latch.trick;
    latch.shoot = latch.pass = latch.trick = 0;
    if (stickId === null) {
      mx = key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft');
      mz = key('KeyS', 'ArrowDown') - key('KeyW', 'ArrowUp');
    }
    shoot |= key('KeyJ', 'Space'); pass |= key('KeyK'); trick |= key('KeyL', 'ShiftLeft', 'ShiftRight');
    try {
      for (const g of navigator.getGamepads ? navigator.getGamepads() : []) {
        if (!g || !g.connected) continue;
        if (Math.hypot(g.axes[0], g.axes[1]) > 0.2 && mx === 0 && mz === 0) { mx = g.axes[0]; mz = g.axes[1]; }
        const d = (i) => (g.buttons[i] && g.buttons[i].pressed ? 1 : 0);
        shoot |= d(0); pass |= d(2); trick |= d(1) | d(7) | d(5);
        break;
      }
    } catch { /* gamepads are not allowed in every frame a page can run in */ }
    const m = Math.hypot(mx, mz);
    if (m > 1) { mx /= m; mz /= m; }
    const now = performance.now();
    let hold = 0;
    if (shoot && !wasShoot) shootAt = now;
    if (!shoot && wasShoot) hold = (now - shootAt) / 1000;
    wasShoot = shoot;
    return { mx, mz, shoot, pass, trick, hold };
  }
  return { read, setRotated(v) { rotated = v; }, pressed: (code) => keys.has(code) };
}
