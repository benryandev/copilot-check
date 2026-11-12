// Local static server that routes like production: tools/lib/routes.mjs is the same module vercel.json is generated from,
// so the host rules, the redirects, the headers (CSP problems show up before deploy) and the 404s match Vercel. Dev only.
// PORT=8766 acts as strikedrive.xyz (the world origin the race and room accept); any other port as strike.benryan.com.au;
// SITE_HOST=<host> overrides. Redirects to either production origin stay local (8766 for the world, 8080 for Check).
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join } from 'node:path';
import { resolve, WORLD_HOST, CHECK_HOST, WORLD_ORIGIN, CHECK_ORIGIN } from '../tools/lib/routes.mjs';
import { competitionOpen } from '../tools/lib/competition-open.mjs';
const root = new URL('..', import.meta.url).pathname;
const port = Number(process.env.PORT || 8080);
const host = process.env.SITE_HOST || (port === 8766 ? WORLD_HOST : CHECK_HOST);
const local = (loc) => loc.replace(WORLD_ORIGIN, 'http://localhost:8766').replace(CHECK_ORIGIN, 'http://localhost:8080');
const devHeaders = (h) => {
  const out = { ...h };
  // Dev only: let the page reach a local copilot-world room (wrangler dev on 8787) as well as the live one
  if (out['Content-Security-Policy']) out['Content-Security-Policy'] = out['Content-Security-Policy'].replace('connect-src ', 'connect-src ws://localhost:8787 ');
  return out;
};
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png', '.glb': 'model/gltf-binary', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  // Dev only: the world's test tracks (qa/fixtures/*.js, never deployed), which ?fixture= imports on localhost (entries.js)
  if (/^\/qa\/fixtures\/[a-z0-9-]+\.js$/.test(url.pathname)) {
    try { res.writeHead(200, { 'content-type': types['.js'] }).end(await readFile(join(root, url.pathname))); } catch { res.writeHead(404).end('not found'); }
    return;
  }
  const r = resolve({ host, path: url.pathname, query: url.search }, { competition: competitionOpen() });
  if (r.location) { const { Location, ...rest } = r.headers; res.writeHead(r.status, { ...devHeaders(rest), location: local(r.location) }).end(); return; }
  if (!r.file || r.file.includes('..')) { res.writeHead(r.status === 200 ? 404 : r.status).end('not found'); return; }
  try { const body = await readFile(join(root, r.file)); res.writeHead(r.status, { 'content-type': types[extname(r.file)] || 'application/octet-stream', ...devHeaders(r.headers) }); res.end(body); }
  catch { res.writeHead(404).end('not found'); }
}).listen(port, () => console.log(`http://localhost:${port} as ${host}`));
