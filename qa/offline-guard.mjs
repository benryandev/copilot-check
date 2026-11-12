// Two guards for a Playwright page or context, so no browser test reaches anything it should not.
//
// offlinePage: reaches nothing outside this machine. Every WebSocket is closed and every request to a host other than
// localhost or 127.0.0.1 is aborted. For scripts that stub the worker whole.
//
// noLiveRoom: reads stay as they are, writes and the room stay out. Every WebSocket to a host other than localhost or
// 127.0.0.1 is closed (the live multiplayer room at copilot-world, and Strike's price feed with it; a script that needs
// a stream stands one in locally), and every request to such a host that is not a GET, HEAD or OPTIONS is answered here
// with an empty 204 and never sent (the race worker's funnel counts and lap posts, the competition's entries, the submit
// form, a paper copy). Answered, not aborted: an aborted request is a console error, which every smoke counts as a failure. Public GETs (boards,
// ghosts, Strike's public API) still go out, so shots stay realistic, and so does the one read sent as a POST: Hyperliquid's
// info endpoint, which Copilot Check's result states read (READ_POSTS). A room at ws://localhost:8787 (pnpm run dev:world) is
// local and passes. GUARD_LOG=1 prints each thing it closes or holds.
//
// Stubs a script routes after either guard take precedence (Playwright runs the newest route first); noLiveRoom falls
// back to routes registered before it (a context's stubs, under a page's guard). qa/guard-unit.mjs checks every script
// that launches a browser applies one of the two, or is on its allow-list.
const LOCAL = new Set(['localhost', '127.0.0.1']);
const local = (url) => LOCAL.has(new URL(url).hostname);
const READS = new Set(['GET', 'HEAD', 'OPTIONS']);
const READ_POSTS = new Set(['https://api.hyperliquid.xyz/info']); // a POST that only reads: core/http.js HL_API
const HELD = { status: 204, headers: { 'access-control-allow-origin': '*' }, body: '' };
const log = (what, url) => { if (process.env.GUARD_LOG) console.log(`  [guard] ${what} ${url}`); };

export async function offlinePage(page) {
  await page.routeWebSocket(/.*/, (ws) => ws.close());
  await page.route('**/*', (route) => {
    const { hostname } = new URL(route.request().url());
    return hostname === 'localhost' || hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
  return page;
}

export async function noLiveRoom(target) {
  await target.routeWebSocket((url) => !local(url.href), (ws) => { log('closed WebSocket', ws.url()); ws.close(); });
  await target.route('**/*', (route) => {
    const req = route.request();
    if (local(req.url()) || READS.has(req.method()) || (req.method() === 'POST' && READ_POSTS.has(req.url()))) return route.fallback();
    log(`held ${req.method()}`, req.url());
    return route.fulfill(HELD);
  });
  return target;
}
