// A track definition resolved into its centreline, arc-length lookups, gates and frame.
// Pure maths: no scene objects, no DOM.

import * as THREE from "../vendor/three.module.min.js";
import { trackSlug } from "./deeplink-math.js";

// Local (x along the straight, y outward) to world [x, z], for a frame { origin: [ox, oz], angle }
export function frameToWorld(frame) {
  const [ox, oz] = frame.origin, s = Math.sin(frame.angle), c = Math.cos(frame.angle);
  const rOut = [s, -c], rAlong = [c, s];
  return (x, y) => [ox + rOut[0] * y + rAlong[0] * x, oz + rOut[1] * y + rAlong[1] * x];
}

const wrap = (v, m) => ((v % m) + m) % m;

// Is `s` (wrapped to a lap of `len`) inside [from, to]? Inclusive at both ends; from > to means the range crosses the line.
export const inStretch = (s, from, to, len) => {
  const w = wrap(s, len);
  return from <= to ? w >= from && w <= to : w >= from || w <= to;
};
// "tarmac" inside any tarmac stretch of the track's surface list, "dirt" everywhere else (and with no list)
export function surfaceAt(track, s) {
  const list = track.surface;
  if (list) for (let i = 0; i < list.length; i++) { const r = list[i]; if (r.kind === "tarmac" && inStretch(s, r.from, r.to, track.len)) return "tarmac"; } // a plain loop: the step calls this every frame, so no closure
  return "dirt";
}

// A track that ships hidden (`hidden: true`, Circuito Enzo until it opens) is in the world (its ground, road, walls and its
// ?track= link) but left out of the Map's Tracks tab, the site's listings and the count of tracks shown to visitors, except
// on localhost (`local`) or with ?<slug>=1 in the URL (?enzo=1). Callers pass local: location.hostname === "localhost".
export function isHidden(track, { local = false, search = "" } = {}) {
  if (!track?.hidden || local) return false;
  return new URLSearchParams(search).get(trackSlug(track.id)) !== "1";
}

/** The flags isHidden takes, for the visitor reading `loc` (the page's location; none outside a browser): localhost is "local". */
export function visitorFlags(loc = globalThis.location, stored = storedKey()) {
  const local = !!loc && loc.hostname === "localhost";
  // ?<slug>=1 opens a hidden track's view only with the organiser's key beside it (Ben, 12 Nov 2026: a hoarding stands round the
  // track before it opens, and a guessed parameter must not take it down). Off localhost, a search with no valid key counts as none.
  return { local, search: loc && (local || keyHeld(loc.hash, stored)) ? loc.search : "" };
}
// The organiser's key is 16 hex in the address fragment (#key=) or the tab's storage (race-post.js KEY_STORE). The page holds
// only the SHA-256 of the one that works, so reading this file gives nobody the key. It changes when the worker's admin token
// does (the worker derives the key from it): put the new key's hash here (docs/OPENING-CIRCUITO-ENZO.md).
export const VIEW_KEY_SHA256 = "715980becbbabc38984fe3ce2e12ab38bb19f8ab99dc5271505e26f9724949c9";
let keySeen = false; // once a page has shown a valid key it keeps it, whatever becomes of the fragment or a blocked storage
function storedKey() { try { return globalThis.sessionStorage?.getItem("eco-key") ?? null; } catch { return null; } }
const keyHeld = (hash, stored) => keySeen || (keySeen = keyFits(hash, stored));
/** Whether the fragment `hash` or the `stored` value carries a 16 hex key whose SHA-256 is `want`. */
export function keyFits(hash, stored, want = VIEW_KEY_SHA256) {
  const m = /(?:^#|&)key=([0-9a-f]{16})(?:&|$)/.exec(String(hash ?? ""));
  return [m?.[1], stored].some((k) => typeof k === "string" && /^[0-9a-f]{16}$/.test(k) && sha256Hex(k) === want);
}
/** SHA-256 of an ASCII string, as hex. Synchronous (crypto.subtle is not), because the world is laid out as its modules load. */
export function sha256Hex(text) {
  const K = sha256Hex.K ??= (() => {
    const k = [], frac = (x) => ((x - Math.floor(x)) * 4294967296) | 0;
    for (let n = 2; k.length < 64; n++) { let prime = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; } if (prime) k.push(frac(Math.cbrt(n))); }
    return k;
  })();
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const bytes = [...text].map((c) => c.charCodeAt(0) & 255), bits = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i > 3 ? 0 : (bits >>> (i * 8)) & 255);
  const rot = (x, n) => (x >>> n) | (x << (32 - n)), w = new Int32Array(64);
  for (let o = 0; o < bytes.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = (bytes[o + i * 4] << 24) | (bytes[o + i * 4 + 1] << 16) | (bytes[o + i * 4 + 2] << 8) | bytes[o + i * 4 + 3];
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      w[i] = (w[i - 16] + (rot(a, 7) ^ rot(a, 18) ^ (a >>> 3)) + w[i - 7] + (rot(b, 17) ^ rot(b, 19) ^ (b >>> 10))) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, hh].forEach((v, i) => { h[i] = (h[i] + v) | 0; });
  }
  return h.map((v) => (v >>> 0).toString(16).padStart(8, "0")).join("");
}

/** The name the HUD's "where" line may give to the end of a road: the district's name, or for a track's road the track's, or null
 * when the visitor is not shown that track (the line then reads "On the road"). `world` is { districts, roads, tracks }; `trackId`
 * is the road's track (a road of kind "track" or "track-road"), if any. */
export function roadEndName(endKey, trackId, world, flags) {
  if (endKey != null && world.districts[endKey]) return hiddenDistrict(endKey, world, flags) ? null : world.districts[endKey].name;
  return trackId == null ? null : shownTrackName(trackId, world.tracks, flags);
}

/** The stops a visitor may see: every stop, less those tied to a track (`stop.track` is a TRACKS key) that isHidden for `flags`
 * ({ local, search }, as isHidden takes them). A stop naming a track the list does not hold is left out. The world's stop list
 * (terrain.js) and the static pages (tools/site-pages.mjs) both read stops through this, so Circuito Enzo's stop appears exactly
 * where the track is shown. `tracks` is content.js TRACKS: [{ key, track }]. */
export function shownStops(stops, tracks, flags) {
  return stops.filter((s) => {
    if (!s.track) return true;
    const t = tracks.find((x) => x.key === s.track)?.track;
    return !!t && !isHidden(t, flags);
  });
}

/** Whether the leaderboard has a board for `track`. A track still flagged `hidden: true` is closed on the worker (it answers 404
 * unknown_track), so race.js makes no board, ghost, event or lap request for it, whoever may see it; removing the flag opens it.
 * `keyOn` true opens it before then. A track this world does not hold (null) keeps the old behaviour. */
export const boardOpen = (track, keyOn = false) => !track?.hidden || keyOn === true;
/** Whether this visitor's page may load the code for what a track's sheet offers beyond its board: the track is shown to them
 * (isHidden `flags`) and either its `hidden` flag is off or the page holds a key (race-post.js heldKey). A visitor the track is
 * hidden from never passes. */
export const gateOpen = (track, flags, held) => !!track && !isHidden(track, flags) && (!track.hidden || !!held);
/** What a closed board says in place of its times (the sign, the Map card, the board list). */
export const BOARD_CLOSED_NOTE = "This board opens with the track";

/** Whether district `key` is a track's (no plaza) whose name a sign must not show: its track is hidden, or not in this world
 * (the ?fixture= world stands in for Circuito Enzo on its site). `world` is { districts, roads, tracks } as terrain.js has them. */
export function hiddenDistrict(key, { districts, roads, tracks }, flags) {
  const d = districts[key];
  if (!d || d.plaza !== false) return false;
  const t = tracks.find((x) => roads.some((r) => r.kind === "track" && r.track === x.id && r.from === key));
  return !t || isHidden(t, flags);
}

/** The name to show for track `id` in another driver's row: null when the track is unknown or hidden from this visitor, so
 * the list never names a track the Map does not (`flags` is { local, search }, as isHidden takes them). */
export function shownTrackName(id, tracks, flags) {
  const t = tracks.find((x) => x.id === id);
  return !t || isHidden(t, flags) ? null : t.name;
}

/** The label the race HUD, the lap sheet and the board prompt wear for track `id`: its name where it is shown to this visitor,
 * a plain "Racetrack" where it is hidden from them (shownTrackName), so standing on a hidden track's grid names nothing. */
export const trackLabel = (id, tracks, flags) => shownTrackName(id, tracks, flags) ?? "Racetrack";

export function resolveTrack(def) {
  const half = def.half ?? 6;
  const toWorld = def.frame ? frameToWorld(def.frame) : (x, y) => [x, y];
  const worldPoints = def.points.map(([x, y]) => toWorld(x, y));

  // Sampling as terrain.js sampled(): closed centripetal Catmull-Rom, about 2 m apart
  const curve = new THREE.CatmullRomCurve3(worldPoints.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, "centripetal");
  const n = Math.max(160, Math.ceil(curve.getLength() / 2));
  let pts = curve.getSpacedPoints(n).map((p) => [p.x, p.z]);
  let len = 0;
  let cum = [0];
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cum.push(len);
  }

  // Nearest of the n distinct samples (the last one repeats the first)
  const nearest = (list, [x, z]) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < list.length - 1; i++) {
      const d = (list[i][0] - x) ** 2 + (list[i][1] - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };

  // Re-root s so the sample nearest `start` is s = 0
  let t0 = 0;
  if (def.start) {
    const k = nearest(pts, toWorld(def.start[0], def.start[1]));
    t0 = cum[k] / len;
    const distinct = pts.slice(0, -1);
    pts = [...distinct.slice(k), ...distinct.slice(0, k)];
    pts.push(pts[0]);
    cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    len = cum[cum.length - 1];
  }

  const at = (s) => {
    const u = wrap(s / len + t0, 1);
    const p = curve.getPointAt(u), f = curve.getTangentAt(u);
    return { x: p.x, z: p.z, fx: f.x, fz: f.z, rx: -f.z, rz: f.x };
  };
  const sOf = (p) => cum[nearest(pts, p)];

  // The start line goes in first, so the stable sort keeps it ahead of any gate that also sits at s = 0
  const gateDefs = [{ s: 0, w: half + 1.5 }, ...(def.gates ?? []).map((g) => {
    const s = g.s !== undefined ? wrap(g.s, len) : wrap(sOf(toWorld(g.at[0], g.at[1])) + (g.shift || 0), len);
    return { s, w: g.half ?? half + 1.5 };
  })].sort((a, b) => a.s - b.s);
  const gates = gateDefs.map((g, i) => ({ i, s: g.s, ...at(g.s), w: g.w }));
  const checkpoints = gates.slice(1).map((g) => Math.round(g.s));

  return { ...def, half, toWorld, worldPoints, curve, pts, cum, len, at, sOf, gates, checkpoints };
}

// Rot(t)(x, z) = (x cos t - z sin t, x sin t + z cos t)
const rotate = (t, x, z) => { const c = Math.cos(t), s = Math.sin(t); return [x * c - z * s, x * s + z * c]; };

// The venue frame shared by venueEntry and placeTrack: defAt(frame) builds the track definition for a frame, and c is the
// centroid of its points (so a track resolved at origin -c, angle 0 sits centred on the origin). `mod` is a venue track
// (plain data) or a function of a frame.
export function venueFrame(mod) {
  const defAt = (frame) => (typeof mod === "function" ? mod(frame) : { ...mod, frame });
  const zero = frameToWorld({ origin: [0, 0], angle: 0 });
  const w = defAt({ origin: [0, 0], angle: 0 }).points.map(([x, y]) => zero(x, y));
  const c = [w.reduce((a, p) => a + p[0], 0) / w.length, w.reduce((a, p) => a + p[1], 0) / w.length];
  return { defAt, c };
}

// A venue track moved into the main world: world = at + Rot(turn) * venue, the venue frame being venueEntry's
// (centroid at the origin, angle 0). In frameToWorld's terms that is angle = turn, origin = at - Rot(turn) * centroid.
// Headings change by -turn (the car faces (-sin h, -cos h)).
export function placeTrack(mod, place) {
  const { defAt, c } = venueFrame(mod);
  const [rx, rz] = rotate(place.turn, c[0], c[1]);
  const track = resolveTrack(defAt({ origin: [place.at[0] - rx, place.at[1] - rz], angle: place.turn }));
  track.place = place;
  return track;
}

// Lap-trace samples are [t ms, x, z, heading]. A track with no place (RealFi) is already in world coordinates.
export function traceToWorld(track, [t, x, z, h]) {
  const pl = track.place;
  if (!pl) return [t, x, z, h];
  const [rx, rz] = rotate(pl.turn, x, z);
  return [t, pl.at[0] + rx, pl.at[1] + rz, h - pl.turn];
}
export function worldToTrace(track, [t, x, z, h]) {
  const pl = track.place;
  if (!pl) return [t, x, z, h];
  const [vx, vz] = rotate(-pl.turn, x - pl.at[0], z - pl.at[1]);
  return [t, vx, vz, h + pl.turn];
}

// Lap traces are kept, saved and posted in each track's own frame, so a placed track's laps match the ones its venue page
// posted, and RealFi's are world samples as before. A sample from the car, rounded to 0.1 m and 0.01 rad after the move.
const round1 = (v) => Math.round(v * 10) / 10, round2 = (v) => Math.round(v * 100) / 100;
export function traceSample(track, t, x, z, h) {
  const [, tx, tz, th] = track ? worldToTrace(track, [t, x, z, h]) : [t, x, z, h];
  return [t, round1(tx), round1(tz), round2(th)];
}
// A trace from the board or the device, in world coordinates for the ghost to drive
export const ghostTrace = (track, trace) => (track?.place ? trace.map((s) => traceToWorld(track, s)) : trace);
