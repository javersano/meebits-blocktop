// Every number the simulation is tuned by. Metres, seconds, radians.
// The court lies on XZ with Y up. Team 0 attacks the +X rim, team 1 the -X rim.

export const TICK = 1 / 60;
export const G = 9.81;                 // gravity on the ball

export const HALF_L = 13, HALF_W = 7;  // court lines: 26 x 14
export const FENCE = 1.6;              // the cage stands this far outside the lines
export const BOUND_X = HALF_L + FENCE, BOUND_Z = HALF_W + FENCE;

export const RIM = { X: 11.4, H: 3.05, R: 0.23 };                   // rim centre, 1.6 m in from the baseline
export const BOARD = { X: 11.85, HALF_W: 0.9, BOTTOM: 2.85, TOP: 3.95 };
export const BALL_R = 0.12;
export const THREE_R = 6.4;

export const WIN = 21;
export const SHOT_CLOCK = 20;
export const OFF_REBOUND_CLOCK = 12;
export const SCORED_PAUSE = 1.7;       // between a basket and the inbound
export const GRACE = 1.5;              // no steals on a player who was just handed the ball

export const P = {
  R: 0.36,              // body radius
  SPEED: 4.7, TURBO: 6.4, BALL_SLOW: 0.93,
  ACCEL: 34, TURN: 13,
  G: 20,                // gravity on players: snappy, hang-time jumps
  JUMP_VY: 6.6,         // rebound and block jump: about 1.1 m
  REACH: 1.9,           // standing hand height, arm straight up: a Meebit's arms are short
  TURBO_DRAIN: 0.3, TURBO_REGEN: 0.22,
  TAP: 0.18,            // TRICK released sooner than this is a trick; held longer is turbo
};

export const SHOT = {
  JUMP: 0.08,           // feet leave the floor
  VY: 4.69,             // about 0.55 m
  PERFECT: 0.315,       // the top of the jump
  WINDOW: 0.22,         // release this far off and quality is zero
  GREEN: 0.045,         // within this of perfect is a "perfect" release
  MIN: 0.12, MAX: 0.56,
  RELEASE_H: 2.0, RELEASE_FWD: 0.25,
  BLOCK_WINDOW: 0.3,    // seconds after release in which a shot can be blocked
};
export const DUNK = { RANGE: 4.0, MIN: 0.9, HEIGHT: 1.3, HANG: 0.32, STUFF: 0.45 };   // HEIGHT lifts the hand to the rim
export const LAYUP = { RANGE: 3.2, T: 0.62, RELEASE: 0.42, CHANCE: 0.9 };
export const PASS = { SPEED: 15, RELEASE: 0.07, T: 0.2, CATCH_R: 1.6, PICK_R: 0.5, REACH_R: 1.0 };
export const STEAL = { T: 0.42, FROM: 0.07, TO: 0.22, RANGE: 1.25, BASE: 0.16 };
export const STUN = { ANKLE: 1.0, STUFFED: 0.7 };

// Tricks: 0 cross left, 1 cross right, 2 spin, 3 step-back, 4 showboat.
export const TRICK = {
  T: [0.34, 0.34, 0.42, 0.36, 0.5],
  SIDE: [-1.5, 1.5, 0, 0, 0],         // metres to the handler's right
  FWD: [0.5, 0.5, 2.3, -1.5, 0],      // metres forward
  ANKLE: [0.4, 0.4, 0.3, 0.3, 0],     // chance to break a committed defender's ankles
  COST: 0.1,                          // turbo spent
  SAFE: 0.7,                          // the ball is protected for this share of the move
  COMBO_GAP: 3,
};

export const HEAT = { FULL: 100, TIME: 12, TRICK: 2, COMBO: 1, ANKLE: 12, STEAL: 8, BLOCK: 10, DUNK: 10, POSTER: 6, OOP: 18, THREE: 8, BASKET: 4 };
