// Strike ecosystem world: the hub. The world itself is runner.js; the hub is its entry (entries.js).
import { runWorld } from "./runner.js";
import { hubEntry, fixtureWanted, fixtureEntry } from "./entries.js";
// Dev only: ?fixture=<key> on localhost adds a test track from qa/fixtures (entries.js); anywhere else the hub as it is
const fixture = fixtureWanted(location.hostname, location.search);
// No top-level await: production's entry parses as it always has
if (fixture) fixtureEntry(fixture).then(runWorld);
else runWorld(hubEntry());
