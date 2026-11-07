// Local static server that sends the same headers as vercel.json (so CSP problems show up before deploy). Dev only.
// Every header rule whose source matches the path applies, later rules overriding earlier ones for the same header,
// which is how Vercel applies them (the arcade pages get a CSP that allows framing by this origin).
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, normalize } from 'node:path';
const root = new URL('..', import.meta.url).pathname;
const vercel = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));
const rules = vercel.headers.map(r => ({ re: new RegExp(`^${r.source}$`), headers: r.headers }));
// The redirects as Vercel runs them: ":name(pattern)" captures, the destination's ":name" filled in, the request's own
// query string kept (merged after the destination's), and the status code given (301 for the old track pages)
const redirects = (vercel.redirects || []).map(r => {
  const names = [];
  const re = new RegExp('^' + r.source.replace(/:([a-z]+)\(([^)]+)\)/g, (_, n, pat) => { names.push(n); return `(${pat})`; }) + '$');
  return { re, names, to: r.destination, status: r.statusCode ?? (r.permanent === false ? 307 : 308) };
});
const redirectFor = (path, search) => {
  for (const r of redirects) {
    const m = r.re.exec(path);
    if (!m) continue;
    const to = r.to.replace(/:([a-z]+)/g, (_, n) => m[r.names.indexOf(n) + 1]);
    return { to: search ? `${to}${to.includes('?') ? '&' : '?'}${search.slice(1)}` : to, status: r.status };
  }
  return null;
};
const headersFor = p => {
  const out = {};
  for (const r of rules) if (r.re.test(p)) for (const h of r.headers) out[h.key] = h.value;
  // Dev only: let the page reach a local copilot-world room (wrangler dev on 8787) as well as the live one
  if (out['Content-Security-Policy']) out['Content-Security-Policy'] = out['Content-Security-Policy'].replace('connect-src ', 'connect-src ws://localhost:8787 ');
  return out;
};
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png', '.glb': 'model/gltf-binary', '.txt': 'text/plain; charset=utf-8' };
const port = Number(process.env.PORT || 8080);
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const urlPath = normalize(decodeURIComponent(url.pathname));
  const moved = redirectFor(url.pathname, url.search);
  if (moved) { res.writeHead(moved.status, { location: moved.to }).end(); return; }
  let p = urlPath; if (p.endsWith('/')) p += 'index.html';
  if (/^\/paper\/[A-Za-z0-9_-]+$/.test(p)) p = '/paper.html';
  if (p.includes('..')) { res.writeHead(400).end(); return; }
  try { const body = await readFile(join(root, p)); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream', ...headersFor(urlPath) }); res.end(body); }
  catch { res.writeHead(404).end('not found'); }
}).listen(port, () => console.log(`http://localhost:${port}`));
