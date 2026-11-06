// The ghost's label and the Ghost setting in Map view. Pure: race.js and runner.js use it, qa/ghost-flags-unit.mjs tests it.

export const GHOST_KEY = "eco-ghost"; // "off" hides the ghost; anything else (or nothing saved) shows it

/** The tag above the ghost: the driver's name only (the time is on the board, and a long label hid the road). */
export const ghostLabel = (g) => g?.name ?? "";

/** The saved setting read as on or off. */
export const ghostOn = (stored) => stored !== "off";

/** Whether the ghost is drawn: the setting on, no live race hiding it, and the lap clock inside its time plus two seconds. */
export const ghostVisible = ({ pref, liveHidden, elapsed, ms }) => pref && !liveHidden && elapsed != null && elapsed <= ms + 2000;
