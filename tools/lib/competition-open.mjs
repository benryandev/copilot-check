// Whether the Circuito Enzo competition's public pages exist: the track is shown to a plain visitor (not localhost, no ?enzo=1).
// The one place that decides it, for tools/site-pages.mjs (the page, its sitemap line, the storage wording) and tools/vercel-config.mjs
// (the /competition/ route). Nothing here switches by time: after COMP.expiresAt the line to restore is on the opening checklist.
import { TRACKS } from '../../ecosystem/js/content.js';
import { isHidden } from '../../ecosystem/js/track-math.js';

export const competitionOpen = (trackList = TRACKS) => {
  const enzo = trackList.find((t) => t.key === 'enzo');
  return !!enzo && !isHidden(enzo.track, { local: false, search: '' });
};
