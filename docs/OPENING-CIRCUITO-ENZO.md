# Opening Circuito Enzo

The ordered procedure to open `enzo-v1` (written 12 Nov 2026, final fix round; rehearsed in scratch copies of both repos, see
the end). Worker first, then the site: a site that opens first makes the board ask a worker that still answers 404
`unknown_track` ("Leaderboard offline"). Everything below is on Ben's go. Deploys and pushes are his call.

Repos: site `copilot-check` (this one), worker `copilot-watch`. Branches merged to `main` in both before step 1.

The fastest-lap competition (`enzo-2026`, worker `src/comp.js`, site `ecosystem/js/comp-math.js`) opens with the track and
has no flag of its own: the entry sheet, its buttons, the rules page and the storage wording all follow `hidden` on
`ecosystem/tracks/enzo.js` (site `tools/lib/competition-open.mjs`, `ecosystem/js/comp-math.js` `compState`), and the worker's
routes follow `CLOSED_TRACKS` (`src/comp.js` answers `404 not_found` on every `/comp/` route while `raceTrack('enzo-v1')` is null, unless the request carries the preview key or the admin header).

## Before you start

- [ ] Both `main`s carry the final fix round (site: `tools/lapsim/post-body.mjs` exists; worker: `test/floor-laps.test.js` exists).
- [ ] Merging the site's branch into `main` conflicts in one file only, `tools/lib/site-pages-state.json` (a hash of the
      world's files that both sides changed). Take either side, run `node tools/site-pages.mjs`, then
      `node tools/site-pages.mjs --check`, and commit the state file. The worker's branch merges clean.
- [ ] Run the site suite with the worker beside it (`WATCH_DIR=../copilot-watch pnpm test` once the worker's `main` carries
      `src/comp.js` and `src/path-match.js`): without them the parity tests (the entry rules, the refusal codes, the name
      length, the path comparison) skip instead of failing.
- [ ] Run the browser smokes, which `pnpm test` does not (they need a browser and the local server, `PORT=8766 node
      qa/serve.mjs`): `node qa/comp-return-smoke.mjs`, `node qa/comp-lap-note-smoke.mjs`, `node qa/shoot-comp.mjs`. They are
      the only proof in a browser of the key on the organiser's lap post, the return to the sheet the entry sheet was opened
      from, and every sheet's controls clear of its action row from 360 by 640 up (the unit suite pins those lines in the
      source, qa/comp-wiring-unit.mjs). shoot-comp ends `clean`.
- [ ] The registry copy is current: in the worker, `pnpm sync-tracks` (reads `~/Dev/copilot-check`, or `CHECK_DIR`), then
      `git diff src/tracks.json` shows nothing. enzo-v1 reads `minMs` 0.97 x the floor and the `maxSpeed` / `segMaxSpeed` in
      the site's `tools/lapsim/results/enzo.json`.
- [ ] `pnpm test` green in both (site: `WATCH_DIR` unset reads `../copilot-watch`; worker: `CHECK_DIR` unset reads
      `../copilot-check`). The worker's `test/floor-laps.test.js` must run (not skip): it proves every floor lap passes the lap check.
- [ ] Decide the wording: the room and the page say "the Circuito Enzo" (worker `src/world.js` `placeOf`, site
      `ecosystem/js/race-live-math.js` `placeName` add "the" to any name not starting with it): "started a race on the Circuito
      Enzo", "On the grid at the Circuito Enzo", "Live races run on the RealFi Raceway, The Lagoon and the Circuito Enzo".
      Leave it, or make both skip "the" for this name, before step 2.

- [ ] Run the long lap-review check in the site, about 6 minutes, and again after any change to the car's physics
      (`car.js`, `car-math.js`, `boost-math.js`, `jump-math.js`), `terrain.js` or a track's layout:
      `LAPSIM_SLOW=1 WATCH_DIR=../copilot-watch node --test qa/review-lap-unit.mjs`. 0 failures.
- [ ] Never place a ramp or jump within about 60 m before Circuito Enzo's start line without re-deriving the server's
      minimum lap (`tools/lapsim/analyse.mjs --write`, then `pnpm sync-tracks` in the worker): a boost carried over the
      line would start a lap faster than any lap the floor (`tools/lapsim/results/enzo.json` `floorMs`, `minMs` 0.97 x it)
      was derived from, and beat it.
- [x] The dates (Ben, 13 Nov 2026): the track opens on 2 December 2026 and the competition closes at 00:00 UTC on 16 December.
      The gate and the fence posters read "OPENS 2 DECEMBER" from 13 Nov (`TRACK_GATE.opens` in `ecosystem/js/content.js`).
- [x] The prize wording: Shan approved "250 from the builder, matched by Strike" on 13 Nov 2026. The first rule reads
      "The prize is 500 STRIKE, with 250 from the organiser and 250 matched by Strike." (`COMP.prize` and `COMP.prizeFrom`
      in `ecosystem/js/comp-math.js`). Strike sends its 250 to the organiser, who pays the winner 500 in one send.

- [ ] **Never deploy or restart copilot-world while a crowd is in** (`pnpm deploy:world` restarts the room). Every socket
      reconnects within a few seconds and each `hi` fans a join and a count out to everyone, about 90,000 messages at 300.
      Check `GET https://copilot-world.benryan.workers.dev/presence` first; deploy step 3 before the launch crowd arrives, and
      freeze copilot-world from the launch until the competition closes (16 Dec), fixes included, unless the room is near
      empty. (The page spreads its first reconnect over 0.5 to 3 s, which softens a restart but does not remove it.)

## 0. The competition's code, while the track is still closed (the hidden deploy)

- [ ] Deploy order: `pnpm deploy:world` (copilot-world) before or together with `pnpm run deploy` (copilot-watch; bare `pnpm deploy` is a pnpm builtin and fails), and both
      before `enzo-v1` leaves `CLOSED_TRACKS` in step 1. The board's writer runs in copilot-world (`src/boards-do.js`
      `raceAdd` calls `race.js` `addTime`, which keeps the row's `dk`, applies the name lock (`entry.lock`, `name_taken`) and
      puts the board aside at the close (`frozenKey`)). If copilot-watch ships first, the old writer stores Enzo rows without
      `dk` and the name lock is off; `main` before this branch has none of `entry.dk`, `entry.lock` or `raceFrozen`.
- [ ] The organiser's preview link: `GET https://copilot-watch.benryan.workers.dev/comp/preview-key` with the header
      `x-race-admin: <RACE_ADMIN_TOKEN>` (`src/comp.js` `previewKey`, the only route that returns it) answers
      `{ key, link }`, the link being `https://strikedrive.xyz/?track=enzo&enzo=1#key=<key>`. The page takes the key out of
      the address bar and keeps it for that tab only (`sessionStorage['eco-key']`, `race-post.js` `KEY_STORE`); it reaches
      no server in the address and goes only as the `x-race-preview` header on Enzo's own requests. A new admin token makes
      a new key, and the old link stops working.
- [ ] Before opening, clear the preview's traces:
  - Test laps off the `enzo-v1` board: `GET /race/top?track=enzo-v1` with the admin header lists `all` with ids (the admin
    header alone opens the closed track, `src/worker.js`), then for each id
    `curl -X DELETE https://copilot-watch.benryan.workers.dev/race/time -H 'x-race-admin: …' -H 'content-type: application/json' -d '{"track":"enzo-v1","id":"<id>"}'`.
  - Preview entries: `DELETE /comp/entries?comp=enzo-2026` with the admin header, repeated until it answers `done: true`
    (35 a call).
  - On the organiser's own devices (each browser used for the preview), in the console on strikedrive.xyz:
    `localStorage.removeItem('eco-race-best:enzo-v1'); localStorage.removeItem('eco-comp:enzo-2026')`. A best set in the
    preview is kept as open to the board (`race.js` `boardOpen` with the key) and would be offered as "Post my best" after
    launch. The entered flag also clears itself the next time the sheet opens, since `GET /comp/entered` then answers
    `entered: false` (`comp.js` `syncEntered`), but clearing it by hand saves one "Your entry" view of a deleted entry.

- [ ] Rollback, from the close on: never roll copilot-world back past this branch, and never run `reseed` on an older build.
      The older `reseed` deletes everything, the board put aside at the close included (`race:frozen:enzo-v1`). Rolling back
      before the close and staying back through it means no board is put aside at all.
- [ ] On the closed Enzo track the worker counts an IPv6 address by its /64 before it checks that the track is open, so posts
      from one /64 share the post budget (a sixth in ten seconds answers 429, not `unknown_track`). Expected, harmless.
- [ ] While the organiser drives Enzo through the preview link, the world room's public presence shows a player in zone
      `enzo-v1` to everyone in the room (worker `src/world.js`). Tell Shan if he tests it, so it is not a surprise.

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

- [ ] `pnpm run deploy` (copilot-watch: the board, laps, ghosts, events).
- [ ] `pnpm deploy:world` (copilot-world: live races; it also restarts the room).
- [ ] Check: `GET https://copilot-watch.benryan.workers.dev/race/top?track=enzo-v1` answers `{ track: 'enzo-v1', top: [] }`, not 404.

## 4. Site: open the track (`copilot-check`)

- [ ] `ecosystem/tracks/enzo.js`: delete the line `hidden: true,`. Nothing else in the module.
- [ ] `ecosystem/js/race-live-math.js`: `LIVE_TRACKS = Object.freeze(["realfi-v1", "lagoon-v2", "enzo-v1"])` (the page's
      mirror of `WORLD_RACE_TRACKS`; without it the Race button never shows on Enzo).
- [ ] `qa/race-live-unit.mjs` "the live race tracks are RealFi and the Lagoon…": three ids (the one test that fails, rehearsed).
- [ ] `node tools/site-pages.mjs`, after both edits above: writes `ecosystem/stops/index.html`, `ecosystem/sitemap.xml`,
      `docs/stops-review.md` and `tools/lib/site-pages-state.json` (rehearsed), and, now the competition is open, the rules
      page `ecosystem/competition/index.html`, its sitemap line, a `## Competition` line in the world's `ecosystem/llms.txt`
      and the storage wording there (`STORED_APART`, `tools/lib/comp-page.mjs`). Commit them all.
- [ ] `node tools/vercel-config.mjs`: writes the `/competition/` route into `vercel.json` (`tools/lib/routes.mjs`
      `vercelRoutes({ competition })`). Commit it; without it the rules page answers 404 on Vercel.
- [ ] `pnpm test`: 0 failures. Removing `hidden` alone, with the pages regenerated, leaves 0 failures (rehearsed); the
      `LIVE_TRACKS` change fails only the test above until it is updated.
- [ ] Remove `docs/OPENING-CIRCUITO-ENZO.md` from `.vercelignore` if this checklist may be public once the track is open
      (it is kept out of the deployed site while the track is hidden).
- [ ] Deploy the site to production (Vercel), on Ben's go.

## 5. Production checks

- [ ] The Map's Tracks tab lists three rows: RealFi Raceway, The Lagoon, Circuito Enzo, each with its board.
- [ ] `https://strikedrive.xyz/stops/` lists Circuito Enzo in its own district after the Raceway; `?track=enzo` lands on its grid.
- [ ] A lap that takes the ramp flat out (the boost carries onto the tarmac at about 36 m/s) posts and makes the board. The
      worker allows 36.3 m/s; a refusal reads "Time rejected: the lap's path didn't add up" (`bad_trace`).
- [ ] Its ghost replays on the right level over the bridge: over the deck on the over pass, under it on the under pass.
- [ ] The board by the grid shows the row; a second device sees it.
- [ ] A live race opens on Enzo from the Who's here sheet, the grid is Enzo's, and the race's laps post.
- [ ] A best set on a device before the opening is not offered for posting (it was set while the board was closed; I3). A best set
      through the preview link while the track was still hidden is not offered either (it is kept apart: `hidden` on the
      saved best, race-post.js `loadBest`).
- [ ] On a phone at 360 by 640 (or Chrome's device toolbar), the Enzo lap sheet's Post to leaderboard, the name field and Enter
      the competition can each be scrolled to and tapped.

### The competition itself, by the organiser, through the preview link before the track opens and again after

Before the opening each request carries the key: `K=$(curl -s -H "x-race-admin: $ADMIN" https://copilot-watch.benryan.workers.dev/comp/preview-key | jq -r .key)`
(the answer's `link` is `https://strikedrive.xyz/?track=enzo&enzo=1#key=<key>`). After the opening drop `enzo=1` and the key.
`W=https://copilot-watch.benryan.workers.dev`.

- [ ] Enter by address: open `https://strikedrive.xyz/?track=enzo&enzo=1&enter=1#key=$K` on the organiser's phone, fill
      every field with a real `addr1…` address, Save entry. The sheet reads "Your entry", "Entry saved." is announced, and
      it shows "This device is entered as <name>." and the address short. Reload: the same, after `GET /comp/entered`
      answers `{"entered":true,…,"lap":false}` ("No lap from this device is on the board yet.").
- [ ] Enter by `$handle` (Edit entry, the wallet field `$<a real handle>`): the confirm step shows the handle's address,
      first and last eight in bold. Check it against the handle's wallet, then Yes, save my entry. Saved as above.
- [ ] Post a lap: drive a lap of Enzo, Post to leaderboard. The sheet shows its rank; reopening the entry sheet says
      "A lap from this device is on the board."
- [ ] Read the standings: `curl -s -H "x-race-admin: $ADMIN" "$W/comp/standings?comp=enzo-2026" > standings.json`. The row
      with the organiser's name has `"eligible": true` and the entry's address, `handleNow` equal to it for a handle entry.
- [ ] Review it: `node tools/lapsim/review-lap.mjs standings.json` prints `#1 <name> <time> PASS` (or a FAIL to read) and
      a `closest:` line.
- [ ] Delete the entry: `curl -s -X DELETE -H "x-race-admin: $ADMIN" "$W/comp/entries?comp=enzo-2026"` until it answers
      `{"removed":0,"done":true}`. The organiser cannot win, so a test entry is never left in.
- [ ] Delete the lap: `curl -s -H "x-race-admin: $ADMIN" "$W/race/top?track=enzo-v1"` gives each row's `id`, then
      `curl -s -X DELETE -H "x-race-admin: $ADMIN" "$W/race/time?track=enzo-v1&id=<id>"` answers `{"ok":true,"removed":1}`.
- [ ] On that phone the entered flag clears itself after two answers of `entered: false` at least two minutes apart (open
      the sheet, wait two minutes, open it again), or clear `eco-comp:enzo-2026` in the browser's site data.

## 6. At the close (00:00 UTC 16 December 2026, 10:00 Brisbane)

- [ ] Between the close and the payout, leave the board writer on (`BOARD_WRITER = "do"` in the worker's `wrangler.toml`):
      on the KV fallback the board put aside at the close is written by whichever post races first and can be wrong. Do not
      run the board's `reseed` unless it is needed; it keeps the put-aside board (`src/boards-do.js` `reseed`, tested in
      `test/boards-do.test.js` "reseed keeps the rows frozen at the close").
- [ ] `curl -H 'x-race-admin: …' 'https://copilot-watch.benryan.workers.dev/comp/standings?comp=enzo-2026&snapshot=1' > standings.json`.
      If the answer has `truncated: true`, call again with `&from=<next>&found=<nextFound>` and keep each page. `source`
      says `frozen` (the board as the writer put it aside on the first post at or after the close) or `live` (nobody has
      posted since, so the live board without rows posted at or after the close). Before the close it answers 400 `not_closed`.
- [ ] Save the whole board too: `curl -H 'x-race-admin: …' 'https://copilot-watch.benryan.workers.dev/comp/board?comp=enzo-2026&snapshot=1' > board.json`
      (every row, the same source as the standings: `source` says `frozen` or `live`).
- [ ] `node tools/lapsim/review-lap.mjs standings.json --board board.json` (in the site), for each page if the answer was
      truncated (each page is its own file; pass the same `board.json` to each), one line per lap; every lap is compared with
      every row on the board:
  - `PASS`: nothing in the trace is beyond what the car could do there. The car could have driven it, which does not prove a person did.
  - `FAIL … needs a look`: some window of the trace is past what the car can do; the line says where and by how much. Evidence to inspect, not a verdict.
  - `under_floor`: faster than the track's floor lap. `no_splits`: the row has no splits, so the split check was skipped.
  - `fast_entry`: crosses the start line faster than a flying lap round this track carries, a run-up from elsewhere or a claimed one.
  - `wide_line`: the path runs far off the centreline at the place given.
  - `closest:` under each lap, the other lap in the file whose path is nearest: its share of samples within 0.75 m and the
    mean distance. Honest laps, even a driver chasing the ghost, measured at most 87% and a mean of 0.38 m or more.
  - `near_copy of <name> (<signal>)`: the paths match by one of three signals, named in the brackets with where the copied
    stretch runs: `share` (95% within 0.75 m both ways), `tight` (45% of the lap's samples within 0.05 m of the other) or `run`
    (a stretch of 150 m within 0.1 m). The line names the lap posted first. The worker already refuses the closer matches
    (`409 copied_path`: 95% within 0.3 m, half within 0.05 m, or 200 m within 0.1 m), so this is a copy that got just past
    it: pay neither without a look, and the earlier lap is the original.
  - Not detectable: a copy of a lap that has since left the board (its driver posted a faster one, so the original is gone).
- [ ] Pass over the organiser's and the Strike team's laps by hand (the rules say they cannot win; standings do not know who they are).
- [ ] Corrections stay open until 00:00 UTC on 17 December 2026 (10:00 Brisbane), so an entry's address can still change
      until then. After that moment read the standings again (`snapshot=1`, as above) and pay the address on the winning
      entry as it stands in that answer.
- [ ] For a handle entry, check `handleMoved` (the handle now points somewhere other than the address saved at entry) and
      `handleError` (the lookup failed) on the winning row before paying; pay the address on the entry (`entry.wallet`).

## 7. After the payout

- [ ] `DELETE /comp/entries?comp=enzo-2026` with the admin header until `done: true`; the last call also drops the board put
      aside at the close (`src/comp.js` `dropFrozen`).
- [ ] Entries expire by themselves on 31 January 2027 (`COMP.expiresAt`, the KV `expiration` on each). The board put aside at
      the close expires then only on the KV path; in the board's writer (the Durable Object) it has no expiry and goes only
      with the last `DELETE /comp/entries`. A post on Enzo after that puts a new copy aside, so run that DELETE again once
      nobody drives Enzo for the competition any more.
- [ ] After 31 January 2027, restore the world's storage wording: in `tools/lib/site-render.mjs` `renderWorldLlmsTxt`, drop
      `${competition ? ', ' + STORED_APART : ''}` (the constant is `STORED_APART` in `tools/lib/comp-page.mjs`, and the
      rules page's "What an entry keeps" says entries are deleted on that date), then `node tools/site-pages.mjs` and commit.

## Rehearsal (12 Nov 2026, scratch copies of both repos at the final fix round's heads, side by side)

- Site, `hidden` removed and `node tools/site-pages.mjs` run (it wrote the four files in step 4): `pnpm test` **0 fail**
  (the counts change with every round; only the failures matter). With `LIVE_TRACKS` as well (and the pages regenerated again: the state file hashes the
  world's scripts): 1 failure, the one listed in step 4.
- Worker, `CLOSED_TRACKS` emptied: 256 tests, 3 failures, the three listed in step 1. The registry sanity check would also have
  failed on opening day (its bound assumed an average-based maxSpeed); fixed in the fix round, so it no longer does.
- Worker, `WORLD_RACE_TRACKS` with enzo-v1 as well: 3 more, the three listed in step 2.
- Worker, `WORLD_RACE_TRACKS` with enzo-v1 but `CLOSED_TRACKS` still holding it: `src/world.js` throws at import ("world: the
  race track enzo-v1 is not open in the registry"), so the world worker would not start. Step 2 never goes before step 1.

## Dry run (12 Nov 2026, Task 9)

Both workers run locally with `wrangler dev --local` (copilot-world on :8787, copilot-watch on :8788, admin token `test`),
the track still closed, through the admin and preview headers: preview key, entries by address and by handle (the handle
service stood in locally), a lap posted, a faster lap from a second device under the same name refused `name_taken`, the
standings read and reviewed (both PASS), the entries paged and deleted until `done: true`, the test laps deleted by id. The
board went through copilot-world's writer. Not exercised: the snapshot after the close (no clock override in the worker;
covered by `test/comp-api.test.js` "snapshot=1 ranks the pre-close laps from the frozen rows" and its neighbours, and `test/boards-do.test.js`).

## The hoarding and the view key (added 12 Nov 2026)

- While the track carries `hidden: true`, a visitor it is hidden from sees a hoarding round it with a closed gate on the road
  from Token & Governance (`ecosystem/js/hoarding-math.js`, `build.js buildHoarding`, settings in `content.js TRACK_GATE`). The
  gantry, tower, arch and stand still show over it, on purpose. Its `?track=enzo` and `?district=enzo` links are a normal visit.
- `?enzo=1` on its own opens nothing off localhost. The track shows only with the organiser's key beside it
  (`/?track=enzo&enzo=1#key=<key>`). The page holds the key's SHA-256 in `track-math.js VIEW_KEY_SHA256`. If the worker's admin
  token is changed the key changes with it: fetch the new key (`GET /comp/preview-key` with the admin header), put
  `printf '<key>' | shasum -a 256` in that constant, and redeploy the site, or the preview link shows a fence.
- The hoarding and gate are switched by `TRACK_GATE.up` in `content.js`. It is `true` since 13 Nov 2026 (Ben: the fence
  shows less than an invisible line does). Set `false`, nothing is drawn but the line stays solid.
  Set it `true` and redeploy the site the day the tease starts. The key rule and the blocked links apply either way.
- To put a day on the signs, set `TRACK_GATE.opens` (for example `"1 DECEMBER"`); the gate and every poster then read
  "OPENS 1 DECEMBER".
- Opening the track (removing `hidden: true`) removes the hoarding and the gate for everyone. Nothing else to do.
- To look at it before a deploy: `PORT=8766 node qa/serve.mjs`, then `http://127.0.0.1:8766/?district=token` (not `localhost`,
  which is treated as the builder and shows the track open).
