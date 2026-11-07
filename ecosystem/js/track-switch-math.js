// Which track is raced: the one whose raceway the car is on, switched only between laps. Pure, tested in
// qa/track-switch-unit.mjs. `here` is racewayOf(car) (null off every raceway), `current` the active track's id, `held` a
// live race's grid (race-live.js), which nothing moves. A lap still running when the car reaches another track's raceway
// was abandoned: it is cancelled (cancel: true) and the switch comes at the next check, so no lap ever changes track.
export function activeFor({ here, current, lapRunning, held = false }) {
  if (held || here === null || here === current) return { id: current, cancel: false };
  return lapRunning ? { id: current, cancel: true } : { id: here, cancel: false };
}
