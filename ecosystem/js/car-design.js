// Which car design each player drives (no three.js): one picked per device and saved, sent to the room in the hi,
// and read back from the room for everyone else. A peer from an old page sends none: its design comes from its id.

export const CAR_COUNT = 4; // car.js CAR_DESIGNS
export const CAR_KEY = "eco-car";
/** A design index is an integer 0..3; anything else is none (null). */
export const parseCar = (c) => (Number.isInteger(c) && c >= 0 && c < CAR_COUNT ? c : null);
const fromText = (v) => (typeof v === "string" && /^[0-9]$/.test(v) ? parseCar(Number(v)) : null);

/** The room id's design: what an old page (no car in its hi) is drawn with, the same for everyone. */
export function designFor(id) {
  let h = 2166136261;
  for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) % CAR_COUNT;
}

/** Our design: ?car=N pins it (testing, never saved); else the saved pick; else a new random pick, saved.
 * Blocked or failing storage never throws: the pick holds for this visit. */
export function myCarDesign({ getStore, pinned = null, random = Math.random } = {}) {
  const pin = fromText(pinned);
  if (pin !== null) return pin;
  let store = null;
  try { store = getStore(); const saved = fromText(store.getItem(CAR_KEY)); if (saved !== null) return saved; } catch {}
  const pick = Math.min(CAR_COUNT - 1, Math.floor(random() * CAR_COUNT));
  try { store?.setItem(CAR_KEY, String(pick)); } catch {}
  return pick;
}

/** The design to draw a peer with: the one it sent, else its id's. */
export const peerDesign = (p) => parseCar(p?.car) ?? designFor(p?.id);
