// Turns one player's simulation state into a pose, every frame.
// This first version is locomotion only: Bailey's idle, walk and runs, picked by speed.
import { newPose, copyPose, blendPose } from './skeleton.js';
import { sampleClip, clipInfo } from './motions.js';

const GAITS = ['walk4', 'run3', 'run2', 'run1'];

export class Animator {
  /** rig: from makeRig or bindRig. lib: loadMotions(). scale: world metres per model metre. */
  constructor(rig, lib, scale = 1) {
    this.rig = rig; this.lib = lib; this.scale = scale;
    this.pose = newPose(); this.from = newPose(); this.tmp = newPose();
    this.clip = 'idle3'; this.time = Math.random() * 2; this.fade = 1;
    this.ball = null;
  }

  /** Pick the gait whose natural speed is nearest, and play it at the rate that matches the feet to the ground. */
  locomotion(speed, dt) {
    const type = this.rig.bodyType;
    let clip = 'idle3', rate = 1;
    if (speed > 0.35) {
      let best = Infinity;
      for (const g of GAITS) {
        const s = clipInfo(this.lib, g, type).speed, e = Math.abs(Math.log(speed / s));
        if (e < best) { best = e; clip = g; rate = Math.min(1.9, Math.max(0.55, speed / s)); }
      }
    }
    if (clip !== this.clip) { copyPose(this.from, this.pose); this.fade = 0; this.clip = clip; }
    this.time += dt * rate;
    sampleClip(this.lib, clip, type, this.time, this.tmp);
    if (this.fade < 1) { this.fade = Math.min(1, this.fade + dt / 0.16); blendPose(this.pose, this.from, this.tmp, this.fade); } else copyPose(this.pose, this.tmp);
  }

  /** view: a player from the game state. Returns { pose, ball } with ball null unless he holds it. */
  update(view, dt) {
    this.locomotion(Math.hypot(view.vx, view.vz) / this.scale, dt);
    return this;
  }
}
