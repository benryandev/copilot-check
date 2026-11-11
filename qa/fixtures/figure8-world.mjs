// The hub with the figure 8 test track (qa/fixtures/figure8.js) placed on empty ground west of the river, centred on
// (-385, 0): a world with one bridge deck, for the overpass tasks' tests. figure8World(over) configures the terrain with it
// and returns { track, deck }, the placed track and its world deck (terrain's decks[0]); `over` overrides fields of the
// track's definition (a test's lifts, say). restoreHub() puts the hub's own config back.
import * as T from '../../ecosystem/js/terrain.js';
import { placeTrack } from '../../ecosystem/js/track-math.js';
import fig8 from './figure8.js';

export const FIGURE8_AT = [-385, 0];

export async function figure8World(over = {}) {
  const hub = T.hubConfig();
  const track = placeTrack({ ...fig8, ...over }, { at: FIGURE8_AT, turn: 0 });
  const road = { kind: 'track', track: track.id, from: 'figure8', to: 'figure8', closed: true, half: track.half, points: track.worldPoints };
  T.configureTerrain({ ...hub, roads: [...hub.roads, road], tracks: [...hub.tracks, track] });
  return { track, deck: T.decks.find((d) => d.track === track.id) ?? null };
}

export function restoreHub() { T.configureTerrain(T.hubConfig()); }
