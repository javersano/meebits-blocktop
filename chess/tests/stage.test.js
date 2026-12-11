import test from 'node:test';
import assert from 'node:assert/strict';
import { fitDistance, orbit } from '../src/stage/camera.js';
import { Timeline } from '../src/stage/fight.js';
import { squareAt, squareXZ, S } from '../src/stage/board.js';

const corners = [[5, 0, 5], [-5, 0, 5], [5, 0, -5], [-5, 0, -5], [4, 2.5, -4], [-4, 2.5, -4]];
const inside = (dist, { az, el, fov, aspect, pad = 0 }) => {
  // project every corner by hand and report the largest |x|, |y| on the window (1 = its edge)
  const p = orbit(az, el, dist, [0, 0, 0]), ce = Math.cos(el), se = Math.sin(el), sa = Math.sin(az), ca = Math.cos(az), th = Math.tan(fov / 2);
  const f = [-sa * ce, -se, -ca * ce], r = [ca, 0, -sa], u = [-sa * se, ce, -ca * se];
  let mx = 0, my = 0;
  for (const [x, y, z] of corners) {
    const d = [x - p[0], y - p[1], z - p[2]], depth = d[0] * f[0] + d[1] * f[1] + d[2] * f[2];
    mx = Math.max(mx, Math.abs((d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / (depth * th * aspect)));
    my = Math.max(my, Math.abs((d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / (depth * th)));
  }
  return [mx, my, 1 - 2 * pad];
};
test('the camera backs off just far enough for the whole board, whatever the window\'s shape', () => {
  for (const aspect of [0.46, 1, 1.78, 2.4]) for (const az of [0, 1, Math.PI]) {
    const view = { az, el: 0.9, fov: 0.52, aspect, points: corners };
    const dist = fitDistance(view), [mx, my] = inside(dist, view), [nx, ny] = inside(dist * 0.97, view);
    assert.ok(mx <= 0.9401 && my <= 0.9401, `aspect ${aspect}: fits (${mx.toFixed(3)}, ${my.toFixed(3)})`);
    assert.ok(nx > 0.94 || ny > 0.94, `aspect ${aspect}: any nearer and it would not`);
  }
});
test('a tall window needs the camera further back than a wide one', () => {
  const view = { az: 0, el: 0.9, fov: 0.52, points: corners };
  assert.ok(fitDistance({ ...view, aspect: 0.46 }) > fitDistance({ ...view, aspect: 1.78 }) * 1.5);
});
test('padding for the controls pushes the camera back', () => {
  const view = { az: 0, el: 0.9, fov: 0.52, aspect: 1.78, points: corners };
  assert.ok(fitDistance({ ...view, pad: { l: 0, r: 0, t: 0.1, b: 0.15 } }) > fitDistance({ ...view, pad: { l: 0, r: 0, t: 0, b: 0 } }));
});

test('a timeline starts, runs and ends each thing once, in order of time', () => {
  const tl = new Timeline(), log = [];
  tl.add(0.5, 1, (u) => log.push(`b${u.toFixed(1)}`), { start: () => log.push('b+'), end: () => log.push('b-') });
  tl.call(0.2, () => log.push('a'));
  assert.equal(tl.update(0.1), false); assert.deepEqual(log, []);
  tl.update(0.2); assert.deepEqual(log, ['a']);
  tl.update(0.7);                                           // t = 1.0
  assert.deepEqual(log, ['a', 'b+', 'b0.5']);
  assert.equal(tl.update(5), true);
  assert.deepEqual(log, ['a', 'b+', 'b0.5', 'b1.0', 'b-']);
  assert.equal(tl.update(1), true); assert.equal(log.length, 5, 'nothing runs twice');
});
test('one big step still runs everything, earliest first', () => {
  const tl = new Timeline(), log = [];
  tl.call(2, () => log.push('late')); tl.call(1, () => log.push('early'));
  assert.equal(tl.update(10), true);
  assert.deepEqual(log, ['early', 'late']);
});

test('every square is where its name says, White at the near side', () => {
  for (const f of 'abcdefgh') for (let r = 1; r <= 8; r++) { const [x, z] = squareXZ(f + r); assert.equal(squareAt(x, z), f + r); assert.equal(squareAt(x + S * 0.49, z - S * 0.49), f + r); }
  assert.ok(squareXZ('a1')[0] < 0 && squareXZ('a1')[1] > 0, 'a1 is near and to the left');
  assert.equal(squareAt(5 * S, 0), null); assert.equal(squareAt(0, -4.01 * S), null);
});
