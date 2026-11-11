// Strike ecosystem world: the hub. The world itself is runner.js; the hub is its entry (entries.js).
import { runWorld } from "./runner.js";
import { hubEntry, fixtureWanted, fixtureEntry } from "./entries.js";
// Dev only: ?fixture=<key> on localhost adds a test track from qa/fixtures (entries.js); anywhere else the hub as it is
const fixture = fixtureWanted(location.hostname, location.search);
runWorld(fixture ? await fixtureEntry(fixture) : hubEntry());
