// Which track is raced: the one whose raceway the car is on, switched only between laps. Pure, tested in
// qa/track-switch-unit.mjs. `here` is racewayOf(car) (null off every raceway), `current` the active track's id.
export function activeFor({ here, current, lapRunning }) {
  return here !== null && here !== current && !lapRunning ? here : current;
}
