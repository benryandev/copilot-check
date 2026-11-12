// Writes vercel.json from tools/lib/routes.mjs (the one routing module; qa/serve.mjs runs the same routes locally).
// Run after any change to routes.mjs: node tools/vercel-config.mjs. qa/routes-unit.mjs fails while the two differ.
import { writeFileSync } from 'node:fs';
import { vercelRoutes } from './lib/routes.mjs';
import { competitionOpen } from './lib/competition-open.mjs';

const out = new URL('../vercel.json', import.meta.url);
writeFileSync(out, `${JSON.stringify({ routes: vercelRoutes({ competition: competitionOpen() }) }, null, 2)}\n`);
console.log(`wrote ${out.pathname}`);
