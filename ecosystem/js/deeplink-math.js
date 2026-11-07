// Deep links into the world (no three.js): ?stop=<key> opens the world at that pad with its sheet open, ?district=<key>
// arrives at the district's plaza, ?track=<slug> flies in over that track and lands on its grid with it active (the old
// track pages, /ecosystem/tracks/<slug>/, redirect to /?track=<slug>: tools/lib/routes.mjs), and ?start=1 alone puts the car on the RealFi
// Raceway's grid, as ?stop=raceway does. Query flags like ?arrive, ?mp and ?mix; the hash stays for #owner=. Unit tests:
// qa/deeplink-unit.mjs. Keys are validated before any lookup.

export const BAD_KEY = /[^a-z0-9-]/;

// A track's slug is its id without the version (tracks.json keys: lagoon-v2 is "lagoon", realfi-v1 "realfi")
export const trackSlug = (id) => id.replace(/-v\d+$/, "");

// What a URL asks for: a track, a stop, a district, the raceway's start line, or nothing (unknown keys are ignored so a
// stale link still gives a normal visit). `track` wins over everything (an old track page's own ?start=1 rides along on
// its redirect), then `stop` over `district`. `trackIds` are the track ids (tracks.json's keys).
export function parseDeepLink(search, stopKeys, districtKeys, trackIds = []) {
  const q = new URLSearchParams(search);
  const clean = (v) => (v && !BAD_KEY.test(v) ? v : null);
  const stop = clean(q.get("stop")), district = clean(q.get("district")), track = clean(q.get("track"));
  const id = track ? trackIds.find((t) => trackSlug(t) === track) : null;
  if (id) return { kind: "track", key: id };
  if (q.get("start") === "1") return { kind: "start", key: "start" }; // the RealFi Raceway's grid
  if (stop === "raceway" || (!stop && district === "raceway")) return { kind: "start", key: "raceway" };
  if (stop && stopKeys.includes(stop)) return { kind: "stop", key: stop };
  if (district && districtKeys.includes(district)) return { kind: "district", key: district };
  return { kind: null, key: null };
}

export const stopUrl = (origin, key) => `${origin}/?stop=${encodeURIComponent(key)}`;
