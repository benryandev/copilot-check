// A game controller (Xbox, PlayStation or any pad in the browser's standard layout), read once a frame. The maths is in
// gamepad-math.js; this file only finds the pad and turns A into a one-shot press. Browsers show a pad to the page only
// after one of its buttons is pressed, so a plugged-in pad wakes on its first press.
import { readPad, applyPad } from "./gamepad-math.js";

/** Returns `poll(blocked)` to call at the top of each frame, and `reset()` for when the page lets go of every input.
 *  `blocked`: a sheet is open, so the pad lets go of the car as the keyboard does. `onA` runs once per press of A. */
export function initGamepad(keys, { onA, onDrive } = {}) {
  const supported = typeof navigator !== "undefined" && typeof navigator.getGamepads === "function";
  let prev = null, aWas = false;
  const first = () => {
    if (!supported) return null;
    for (const gp of navigator.getGamepads()) if (gp && gp.connected && gp.mapping === "standard") return gp;
    return null;
  };
  function poll(blocked = false) {
    if (!supported) return;
    const cur = readPad(blocked ? null : first());
    prev = applyPad(keys, cur, prev);
    if (cur.a && !aWas) onA?.();
    aWas = cur.a;
    if (cur.up || cur.down || cur.left || cur.right || cur.steer !== null) onDrive?.();
  }
  return { poll, reset: () => { prev = null; aWas = false; } };
}
