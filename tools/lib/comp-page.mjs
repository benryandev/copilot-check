// The competition rules page's own lines, beyond RULES and KEPT_NOTE (ecosystem/js/comp-math.js, which the world serves). They live here
// with the generator because only tools/lib/site-render.mjs uses them. Same copy style as the sheet (no colon, semicolon or dash inside a
// sentence); `independence` is the one line that names Lorenzo. qa/comp-pages-unit.mjs checks them.
import { COMP } from '../../ecosystem/js/comp-math.js';

export const PAGE = Object.freeze({
  title: 'Circuito Enzo competition',
  description: 'The rules of the Circuito Enzo fastest-lap competition on the Strike ecosystem map, with the close, the prize and what an entry keeps.',
  lead: 'Set the fastest lap of Circuito Enzo before the competition closes.',
  independence: 'A fan-made track. Not affiliated with Strike or Lorenzo.',
  organiser: 'Organised by Ben Ryan.',
  kept: 'What an entry keeps',
  link: 'Drive Circuito Enzo and enter',
  skip: 'Skip to the rules',
  back: 'Back to the map',
  llmsName: 'Fastest-lap competition rules',
  llms: 'the rules, the close, the prize and what an entry keeps for the fastest-lap competition, with a link that opens the track.',
});

const brisbaneDate = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'long', year: 'numeric' }).format(ms);

/** The world's storage line once the competition is open: what an entry keeps and when it is deleted. */
export const STORED_APART = `apart from competition entries (a board name, an X handle and a wallet address, deleted on ${brisbaneDate(COMP.expiresAt)})`;
