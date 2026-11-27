// The game controller's maths, kept free of the DOM so it can be tested in node (qa/gamepad-unit.mjs).
// A pad in the browser's "standard" layout (an Xbox or PlayStation controller, USB or Bluetooth) drives the same inputs
// as the keyboard and the touch stick: the left stick steers with its true analogue value through `keys.steer`, exactly
// as the touch stick does (stick-math.js steerInput), so the car's physics and the lap check see nothing new. The
// throttle stays on or off: the right trigger or D-pad up accelerates, the left trigger or D-pad down brakes, past half
// way. D-pad left and right steer like the arrow keys. A opens a pad's sheet, like Enter.
export const PAD = { dead: 0.12, trigger: 0.5 };
const B = { a: 0, lt: 6, rt: 7, up: 12, down: 13, left: 14, right: 15 }; // the standard mapping's button indices
const NONE = Object.freeze({ up: false, down: false, left: false, right: false, steer: null, a: false });

/** Steer value for the left stick's x axis (-1 is full left): left positive like the touch stick, null in the dead zone. */
export function axisSteer(x, { dead } = PAD) {
  const a = Math.abs(x);
  if (!(a > dead)) return null;
  return -Math.sign(x) * Math.min(1, (a - dead) / (1 - dead));
}

/** What one pad is asking for this frame, or NONE when there is no usable pad. */
export function readPad(gp, { trigger } = PAD) {
  if (!gp || !gp.connected || !gp.buttons?.length) return { ...NONE };
  const on = (i) => { const b = gp.buttons[i]; return !!b && (b.pressed || b.value > trigger); };
  return {
    up: on(B.rt) || on(B.up),
    down: on(B.lt) || on(B.down),
    left: on(B.left),
    right: on(B.right),
    steer: axisSteer(gp.axes?.[0] ?? 0),
    a: on(B.a),
  };
}

/** Writes into `keys` only what changed since `prev` (the last reading, or null), so the keyboard and the touch stick
 *  keep working beside a pad. Returns the reading to pass as `prev` next frame. */
export function applyPad(keys, cur, prev) {
  const p = prev || NONE;
  for (const k of ["up", "down", "left", "right"]) if (cur[k] !== p[k]) keys[k] = cur[k];
  if (cur.steer !== null) keys.steer = cur.steer;
  else if (p.steer !== null) keys.steer = null; // the stick came back to the middle: hand steering back
  return cur;
}
