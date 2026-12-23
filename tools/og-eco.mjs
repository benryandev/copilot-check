// Render tools/og-eco.html to ecosystem/img/og.png (1200x630 share image). Its background, og-eco-world.png, comes
// from `node tools/clip-eco.mjs --still`. `node tools/og-eco.mjs enzo` renders tools/og-enzo.html to ecosystem/img/og-enzo.png
// (the Circuito Enzo competition's card, background og-enzo-world.png); `node tools/og-eco.mjs lagoon` renders tools/og-lagoon.html
// to ecosystem/img/og-lagoon.png (the Lagoon v3 launch card, background og-lagoon-world.png from tools/lagoon-shots.mjs);
// `node tools/og-eco.mjs xmas` renders tools/og-xmas.html to ecosystem/img/og-xmas.png (the Christmas card, background
// og-xmas-world.png from tools/xmas-still.mjs).
// Uses Playwright, local or global as qa/shoot.mjs does.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  const g = execSync('npm root -g').toString().trim();
  ({ chromium } = createRequire(`${g}/`)('playwright'));
}
const CARD = ['enzo', 'lagoon', 'xmas'].includes(process.argv[2]) ? process.argv[2] : null;
const SRC = CARD ? `./og-${CARD}.html` : './og-eco.html', OUT = CARD ? `../ecosystem/img/og-${CARD}.png` : '../ecosystem/img/og.png';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(new URL(SRC, import.meta.url).href);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: new URL(OUT, import.meta.url).pathname });
await browser.close();
console.log(`${OUT.slice(3)} written`);
