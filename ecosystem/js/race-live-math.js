// Pure parts of live racing (unit-tested): the grid, the HUD position line, the countdown text, the server clock.

/** Grid slot k (1-based): two staggered columns 3 m apart, from 14 m behind the start line; odd slots on the left. */
export const gridSlot = (k) => ({ back: 14 + Math.floor((k - 1) / 2) * 3, v: k % 2 ? -1.6 : 1.6 });

/** The HUD line for `me` from the server's order (`[{id, cp, at, fin, pos}]`), or null if not racing. The gap is
 * shown only against a car at the same mark (both finished, or both at the same checkpoint), where it is honest. */
export function positionLine(order, me) {
  const i = order.findIndex((o) => o.id === me);
  if (i < 0) return null;
  const o = order[i], n = order.length;
  if (order.some((q, j) => j !== i && q.pos === o.pos)) return `Dead heat · P${o.pos} of ${n}`;
  const ahead = i > 0 ? order[i - 1] : null;
  const comparable = ahead && ahead.fin === o.fin && ahead.cp === o.cp && ahead.at != null && o.at != null && o.at >= ahead.at;
  return comparable ? `P${o.pos} of ${n} · +${(Math.round((o.at - ahead.at) / 100) / 10).toFixed(1)} s` : `P${o.pos} of ${n}`;
}

/** What the countdown shows at server time `now` for a race starting at `startsAt`. */
export function countdownText(startsAt, now) {
  const d = startsAt - now;
  if (d > 3000) return null;
  if (d > 2000) return '3';
  if (d > 1000) return '2';
  if (d > 0) return '1';
  return d > -1000 ? 'Go' : null;
}

/** Server-minus-local clock offset from ping samples, the median of (serverNow - (sentAt + rtt/2)). */
export function clockOffset(samples) {
  if (!samples.length) return 0;
  const est = samples.map((s) => s.serverNow - (s.sentAt + (s.receivedAt - s.sentAt) / 2)).sort((a, b) => a - b);
  return est[Math.floor(est.length / 2)];
}

/** The note for a room error that belongs to live racing, or null: a race asked for away from the Raceway shows the
 *  room's own words (capped), with the same words when an older room sends none. */
export function raceErrNote(m) {
  if (!m || (m.error !== "race_zone" && m.error !== "race_track")) return null;
  const fallback = m.error === "race_track" ? "Drive onto a race track to start a race" : "Live races run at the Raceway for now";
  const why = typeof m.why === "string" && m.why.trim() ? m.why.trim().slice(0, 120) : fallback;
  return { text: why, ms: 4000 };
}

// ── Live races on any track (7 Nov 2026) ──
/** The tracks the room races on (copilot-watch src/world.js WORLD_RACE_TRACKS): a race opens on the host's active track. */
export const LIVE_TRACKS = Object.freeze(["realfi-v1", "lagoon-v2", "enzo-v1"]);
/** The track of a race.open or ok.race: its own, or RealFi from a room that sends none (a room from before tracks). */
export const liveTrackOf = (m) => (typeof m?.track === "string" && m.track ? m.track : "realfi-v1");
/** The race track the car is on for the Race button: `here` (racewayOf the car) when it is also the active track and the room
 *  races on it, else null. Between tracks (the road, a district) or onto another track before the switch: null, so it hides. */
export const raceTrackHere = ({ here, active }) => (here !== null && here === active && LIVE_TRACKS.includes(here) ? here : null);
/** "The Lagoon" as it is, "RealFi Raceway" as "the RealFi Raceway", nothing as "the Raceway". */
export const placeName = (name) => (!name ? "the Raceway" : /^the /i.test(name) ? name : `the ${name}`);
/** The invite another player sees: the host and the race's track (a no-break space keeps "20 s" together). */
export const inviteText = (host, trackName) => `${host} started a race on ${placeName(trackName)}. 20 s to the grid.`;
/** The hint beside the Who's here sheet's Race button: the track a race started now would run on, if any. The button's own
 *  label stays "Start a race", which fits the sheet at 360. */
export const startHint = (name) => `${name ? `On ${placeName(name)}. ` : ""}20\u00a0s to the grid, up to 8\u00a0cars, lap times still count for the leaderboard.`;
/** The track the Who's here sheet's hint names: an open or running race's own (pressing the button joins it there), else
 *  `open`, the track a new race would start on. */
export const hintTrack = (race, open) => (race && race.state !== "done" ? race.track : open);
/** The note when the car lands on the grid. */
export const gridNote = (slot, goIn, trackName) => `On the grid at ${placeName(trackName)}, slot ${slot}. Go in ${goIn} s`;
/** Where grid slot `k` of `track` is: makes `track` the active one first (switched says whether it changed, so the caller runs
 *  onTrackChange), then `k`'s spot behind its line, facing up the track, and its lap distance `s` (the level the car is set
 *  down on at a bridge deck). `t` is the terrain: { activeId(), setActive(id), at(s), len() }. Null, with nothing changed, for
 *  a track this world does not have. */
export function gridPlacement(track, k, t) {
  let switched = false;
  if (t.activeId() !== track) { if (!t.setActive(track)) return null; switched = true; }
  const g = gridSlot(k), s = t.len() - g.back, p = t.at(s);
  return { switched, x: p.x + p.rx * g.v, z: p.z + p.rz * g.v, heading: Math.atan2(-p.fx, -p.fz), s };
}

/** The note when a new #1 lands. `time` is the record already formatted. `venueName` is the name of the track the record
 *  is on (runner.js passes it for every track in the world: RealFi Raceway, The Lagoon), or null for one it does not know,
 *  which reads "the Raceway". A record that names its track (trackName) keeps that name. No colons, semicolons or dashes. */
export function celebrationNote(rec, self, time, venueName = null) {
  const place = venueName ?? "the Raceway";
  if (self) return `You're #1 on ${place} with ${time}`;
  if (rec.trackName) return `${rec.name} set a new record on ${rec.trackName} with ${time}`;
  return `${rec.name} just took #1 on ${place} with ${time}`;
}

/** The message for a lap event in a live race: "cp" with the gate index, "fin" with the lap ms (for the card). Each carries `el`,
 * the ms since this page released the car at Go, on its own clock (performance.now), so the room can rank by it rather than by
 * when the message reached it (13 Nov 2026). Without a release (`releasedAt` null) there is no `el` and the room times it. */
export function raceLapMessage(kind, v, releasedAt, now) {
  const el = Number.isFinite(releasedAt) ? { el: Math.round(now - releasedAt) } : {};
  if (kind === "cp") return { t: "race.cp", i: v, ...el };
  if (kind === "fin") return { t: "race.fin", ms: v, ...el };
  return null;
}
