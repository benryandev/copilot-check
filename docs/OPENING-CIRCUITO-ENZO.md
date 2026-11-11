# Opening Circuito Enzo

The ordered procedure to open `enzo-v1` (written 12 Nov 2026, final fix round; rehearsed in scratch copies of both repos, see
the end). Worker first, then the site: a site that opens first makes the board ask a worker that still answers 404
`unknown_track` ("Leaderboard offline"). Everything below is on Ben's go. Deploys and pushes are his call.

Repos: site `copilot-check` (this one), worker `copilot-watch`. Branches merged to `main` in both before step 1.

## Before you start

- [ ] Both `main`s carry the final fix round (site: `tools/lapsim/post-body.mjs` exists; worker: `test/floor-laps.test.js` exists).
- [ ] The registry copy is current: in the worker, `pnpm sync-tracks` (reads `~/Dev/copilot-check`, or `CHECK_DIR`), then
      `git diff src/tracks.json` shows nothing. enzo-v1 reads `minMs` 0.97 x the floor and the `maxSpeed` / `segMaxSpeed` in
      the site's `tools/lapsim/results/enzo.json`.
- [ ] `pnpm test` green in both (site: `WATCH_DIR` unset reads `../copilot-watch`; worker: `CHECK_DIR` unset reads
      `../copilot-check`). The worker's `test/floor-laps.test.js` must run (not skip): it proves every floor lap passes the lap check.
- [ ] Decide the wording: the room and the page say "the Circuito Enzo" (worker `src/world.js` `placeOf`, site
      `ecosystem/js/race-live-math.js` `placeName` add "the" to any name not starting with it): "started a race on the Circuito
      Enzo", "On the grid at the Circuito Enzo", "Live races run on the RealFi Raceway, The Lagoon and the Circuito Enzo".
      Leave it, or make both skip "the" for this name, before step 2.

## 1. Worker: open the board (`copilot-watch`)

- [ ] `src/race-tracks.js`: `CLOSED_TRACKS = Object.freeze([])` (remove `'enzo-v1'`).
- [ ] Update the tests that pin the closed state (the only ones that fail, rehearsed):
  - `test/race.test.js` "enzo-v1 while closed: a valid-looking lap is refused unknown_track…": rewrite as open (the same lap
    posts 200 and makes a row; `/race/top` and `/race/ghost` answer for enzo-v1).
  - `test/tracks.test.js` "enzo-v1 is in the registry … and closed on purpose": `CLOSED_TRACKS` is `[]`, `raceTrack('enzo-v1')`
    is the entry.
  - `test/tracks.test.js` "the two open tracks' registry entries are byte-identical to before Enzo": keep the byte checks on
    realfi-v1 and lagoon-v2; the open set is now `['enzo-v1', 'lagoon-v2', 'realfi-v1']`.
- [ ] `pnpm test`: 0 failures.

## 2. Worker: live races there (`copilot-watch`, same change or right after 1)

- [ ] `src/world.js`: `WORLD_RACE_TRACKS = Object.freeze(['realfi-v1', 'lagoon-v2', 'enzo-v1'])`. Never before step 1: the
      module throws at load when a race track is not open in the registry (`world.js` line after `WORLD_RACE_TRACKS`).
- [ ] Update the tests that pin two race tracks (rehearsed):
  - `test/world-race-tracks.test.js` "the hub race tracks are RealFi and the Lagoon…": three ids.
  - `test/world-race-tracks.test.js` "race.open with a junk, unknown…": `TRACK_ERR.why` names three tracks (see the wording
    decision above).
  - `test/world.test.js` "enzo-v1 is a known zone while closed…": drop the "no live races there" assertion (it races now).
- [ ] `pnpm test`: 0 failures.

## 3. Worker: deploy both

- [ ] `pnpm deploy` (copilot-watch: the board, laps, ghosts, events).
- [ ] `pnpm deploy:world` (copilot-world: live races; it also restarts the room).
- [ ] Check: `GET https://copilot-watch.benryan.workers.dev/race/top?track=enzo-v1` answers `{ track: 'enzo-v1', top: [] }`, not 404.

## 4. Site: open the track (`copilot-check`)

- [ ] `ecosystem/tracks/enzo.js`: delete the line `hidden: true,`. Nothing else in the module.
- [ ] `ecosystem/js/race-live-math.js`: `LIVE_TRACKS = Object.freeze(["realfi-v1", "lagoon-v2", "enzo-v1"])` (the page's
      mirror of `WORLD_RACE_TRACKS`; without it the Race button never shows on Enzo).
- [ ] `qa/race-live-unit.mjs` "the live race tracks are RealFi and the Lagoon…": three ids (the one test that fails, rehearsed).
- [ ] `node tools/site-pages.mjs`, after both edits above: writes `ecosystem/stops/index.html`, `ecosystem/sitemap.xml`,
      `docs/stops-review.md` and `tools/lib/site-pages-state.json` (rehearsed). Commit all four.
- [ ] `pnpm test`: 0 failures. Removing `hidden` alone, with the pages regenerated, leaves 0 failures (rehearsed); the
      `LIVE_TRACKS` change fails only the test above until it is updated.
- [ ] Remove `docs/OPENING-CIRCUITO-ENZO.md` from `.vercelignore` if this checklist may be public once the track is open
      (it is kept out of the deployed site while the track is hidden).
- [ ] Deploy the site to production (Vercel), on Ben's go.

## 5. Production checks

- [ ] The Map's Tracks tab lists three rows: RealFi Raceway, The Lagoon, Circuito Enzo, each with its board.
- [ ] `https://strikedrive.xyz/stops/` lists Circuito Enzo in its own district after the Raceway; `?track=enzo` lands on its grid.
- [ ] A lap that takes the ramp flat out (the boost carries onto the tarmac at about 36 m/s) posts and makes the board. The
      worker allows 36.4 m/s; a refusal reads "Time rejected: the lap's path didn't add up" (`bad_trace`).
- [ ] Its ghost replays on the right level over the bridge: over the deck on the over pass, under it on the under pass.
- [ ] The board by the grid shows the row; a second device sees it.
- [ ] A live race opens on Enzo from the Who's here sheet, the grid is Enzo's, and the race's laps post.
- [ ] A best set on a device before the opening is not offered for posting (it was set while the board was closed; I3).

## Rehearsal (12 Nov 2026, scratch copies of both repos at the final fix round's heads, side by side)

- Site, `hidden` removed and `node tools/site-pages.mjs` run (it wrote the four files in step 4): `pnpm test` 845 tests,
  841 pass, **0 fail**, 4 skipped. With `LIVE_TRACKS` as well (and the pages regenerated again: the state file hashes the
  world's scripts): 1 failure, the one listed in step 4.
- Worker, `CLOSED_TRACKS` emptied: 256 tests, 3 failures, the three listed in step 1. The registry sanity check would also have
  failed on opening day (its bound assumed an average-based maxSpeed); fixed in the fix round, so it no longer does.
- Worker, `WORLD_RACE_TRACKS` with enzo-v1 as well: 3 more, the three listed in step 2.
- Worker, `WORLD_RACE_TRACKS` with enzo-v1 but `CLOSED_TRACKS` still holding it: `src/world.js` throws at import ("world: the
  race track enzo-v1 is not open in the registry"), so the world worker would not start. Step 2 never goes before step 1.
