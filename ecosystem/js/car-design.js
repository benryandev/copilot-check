// Which car design each player drives (no three.js): one picked per device and saved, sent to the room in the hi,
// and read back from the room for everyone else. A peer from an old page sends none: its design comes from its id.

export const CAR_COUNT = 5; // CAR_FILES below
export const CAR_KEY = "eco-car";
/** A design index is an integer 0..CAR_COUNT-1; anything else is none (null). */
export const parseCar = (c) => (Number.isInteger(c) && c >= 0 && c < CAR_COUNT ? c : null);
const fromText = (v) => (typeof v === "string" && /^[0-9]$/.test(v) ? parseCar(Number(v)) : null);

/** The room id's design: what an old page (no car in its hi) is drawn with, the same for everyone. */
export function designFor(id) {
  let h = 2166136261;
  for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) % CAR_COUNT;
}

/** Our design: ?car=N pins it (testing, never saved, unless `save`: the owner link opened with ?car=N keeps it);
 * else the saved pick; else a new random pick, saved. Blocked or failing storage never throws: the pick holds for this visit. */
export function myCarDesign({ getStore, pinned = null, save = false, random = Math.random } = {}) {
  const pin = fromText(pinned);
  if (pin !== null) {
    if (save) try { getStore().setItem(CAR_KEY, String(pin)); } catch {}
    return pin;
  }
  let store = null;
  try { store = getStore(); const saved = fromText(store.getItem(CAR_KEY)); if (saved !== null) return saved; } catch {}
  const pick = Math.min(CAR_COUNT - 1, Math.floor(random() * CAR_COUNT));
  try { store?.setItem(CAR_KEY, String(pick)); } catch {}
  return pick;
}

/** The design to draw a peer with: the one it sent, else its id's. */
export const peerDesign = (p) => parseCar(p?.car) ?? designFor(p?.id);

// The model files, by design index (all share one wheel layout, so they drive and sit alike)
export const CAR_FILES = ["car.glb", "car-a.glb", "car-b.glb", "car-c.glb", "car-d.glb"]; // car-d: the trophy truck, built as code (9 Nov 2026)
/** A cache of design loads: each file is fetched once and shared by every caller, but a failed fetch (a patchy phone
 * connection) is dropped, so the next car that needs it fetches again instead of failing for the rest of the visit. */
export function designLoader(fetchFile) {
  const designs = new Map(); // file → the loading model
  return (i) => {
    const f = CAR_FILES[i] ?? CAR_FILES[0];
    if (!designs.has(f)) {
      const p = fetchFile(f);
      designs.set(f, p);
      p.catch(() => { if (designs.get(f) === p) designs.delete(f); });
    }
    return designs.get(f);
  };
}
/** A body of design `i`, or of the original car when that one fails to load; rejects only when the original fails too. */
export async function bodyWithFallback(build, i) {
  try { return await build(i); } catch (err) { if (i === 0) throw err; return build(0); }
}
