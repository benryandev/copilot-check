// The hub with the figure 8 test track (qa/fixtures/figure8.js) placed on empty ground west of the river, centred on
// (-385, 0): a world with one bridge deck, for the overpass tasks' tests. figure8World(over) configures the terrain with it
// and returns { track, deck }, the placed track and its world deck (terrain's decks[0]); `over` overrides fields of the
// track's definition (a test's lifts, say). restoreHub() puts the hub's own config back. The config is the one the browser
// builds for ?fixture=figure8 on localhost (entries.js fixtureTerrain), so the node tests and the smokes see the same world.
import * as T from '../../ecosystem/js/terrain.js';
import { FIXTURES, fixtureTerrain } from '../../ecosystem/js/entries.js';
import fig8 from './figure8.js';

export const FIGURE8_AT = FIXTURES.figure8.at;

export async function figure8World(over = {}) {
  const cfg = fixtureTerrain({ ...fig8, ...over }, 'figure8');
  T.configureTerrain(cfg);
  const track = cfg.tracks.at(-1);
  return { track, deck: T.decks.find((d) => d.track === track.id) ?? null };
}

export function restoreHub() { T.configureTerrain(T.hubConfig()); }
