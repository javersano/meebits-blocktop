// The flat layer over the court: score, clocks, meters, and the calls that shout what just happened.
import { SHOT, HEAT } from '../sim/constants.js';

const TRICKS = ['CROSSOVER', 'CROSSOVER', 'SPIN MOVE', 'STEP BACK', 'SHOWTIME'];

export function createHud(root) {
  const $ = (id) => root.querySelector(`#${id}`);
  const el = { t: [$('t0'), $('t1')], s: [$('s0'), $('s1')], h: [$('h0'), $('h1')], clock: $('clock'), clockbox: $('clockbox'), banner: $('banner'), feed: $('feed'), meter: $('meter'), needle: $('needle'), green: $('green'), turbo: $('turbo-fill'), shoot: $('l-shoot'), pass: $('l-pass') };
  el.green.style.left = `${((SHOT.PERFECT - SHOT.GREEN) / SHOT.MAX) * 100}%`;
  el.green.style.width = `${((2 * SHOT.GREEN) / SHOT.MAX) * 100}%`;
  const shown = { s: [-1, -1], clock: -1, off: null };

  function call(text, tone = '') {
    el.banner.textContent = text;
    el.banner.className = '';
    void el.banner.offsetWidth;                         // restart the animation
    el.banner.className = `go ${tone}`;
  }
  function note(text) {
    const d = document.createElement('div');
    d.textContent = text;
    el.feed.append(d);
    while (el.feed.children.length > 4) el.feed.firstChild.remove();
    setTimeout(() => d.remove(), 1500);
  }

  function update(view) {
    for (let t = 0; t < 2; t++) {
      if (shown.s[t] !== view.scores[t]) { shown.s[t] = view.scores[t]; el.s[t].textContent = view.scores[t]; }
      el.h[t].style.width = `${(view.heat[t] / HEAT.FULL) * 100}%`;
      el.t[t].classList.toggle('hot', view.heated[t] > 0);
    }
    const c = Math.max(0, Math.ceil(view.shotClock));
    if (shown.clock !== c) { shown.clock = c; el.clock.textContent = c; el.clockbox.classList.toggle('low', c <= 5); }
    const me = view.players[view.me];
    if (!me) { el.meter.classList.remove('on'); return; }
    el.turbo.style.width = `${me.turbo * 100}%`;
    const winding = me.st === 'shoot' && !me.rel;
    el.meter.classList.toggle('on', winding);
    if (winding) el.needle.style.left = `${Math.min(1, me.t / SHOT.MAX) * 100}%`;
    const off = view.poss === me.team && view.ball.st !== 'loose';
    if (off !== shown.off) { shown.off = off; el.shoot.textContent = off ? 'SHOOT' : 'JUMP'; el.pass.textContent = off ? 'PASS' : 'STEAL'; }
  }

  /** Shout about one of the sim's events. `mine`: the team the viewer plays for, or -1. */
  function event(e, view, mine) {
    const tone = (team) => (team === 0 ? 'home' : 'away'), teamOf = (id) => (id >= 0 && view.players[id] ? view.players[id].team : -1);
    switch (e.type) {
      case 'score': if (e.kind !== 'dunk') call(e.heat ? `HEAT CHECK +${e.pts}` : e.pts >= 3 ? 'FROM DEEP +3' : e.kind === 'tip' ? 'RATTLED IN +2' : `+${e.pts}`, e.heat ? 'hot' : tone(e.team)); break;
      case 'dunk': call(e.oop ? 'ALLEY-OOP!' : e.poster ? 'POSTERIZED!' : ['SLAM!', 'TOMAHAWK!', 'THROWN DOWN!', 'THREE-SIXTY!', 'OOP!'][e.v] || 'SLAM!', tone(teamOf(e.by))); break;
      case 'block': call(e.stuff ? 'STUFFED!' : 'REJECTED!', tone(teamOf(e.by))); break;
      case 'ankle': call('ANKLE BREAKER!', tone(teamOf(e.by))); break;
      case 'heat': call('HEAT CHECK', 'hot'); break;
      case 'violation': call('SHOT CLOCK', tone(1 - e.team)); break;
      case 'steal': note(e.pick ? 'PICKED OFF' : 'STRIPPED'); break;
      case 'trick': if (teamOf(e.by) === mine) note(e.combo > 1 ? `${TRICKS[e.kind]} ×${e.combo}` : TRICKS[e.kind]); break;
      case 'shot': if (e.perfect && teamOf(e.by) === mine && e.kind === 'jump') note('PERFECT RELEASE'); break;
      case 'rebound': if (teamOf(e.by) === mine) note(e.off ? 'SECOND CHANCE' : 'BOARD'); break;
      default:
    }
  }
  return { update, event, call, note };
}
