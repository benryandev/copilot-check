// The 1001x boards (Ben, 4 Dec 2026; design docs/superpowers/specs/2026-12-04-degen-boards-design.md in the Strike repo):
// four screens on the Fill Yard's far rim, one per market (BTC, ETH, SOL, ADA), drawn after Strike's own Degen chart.
// Each glides through the last 30 seconds of its 1001x index price and reacts to every public 1001x trade: an open
// ripples the dot and sweeps its size in, a profitable close flashes green with the amount, a liquidation flashes red
// and says so, and a pill strip keeps the last three, worded as Strike's app words them. Nothing is invented: a quiet
// market shows its line only. The messages arrive on the Fill Yard's socket (flow.js onDegen); the pure parts are
// degen-math.js. Screens redraw every frame only when the car is near (degen-math.js redrawEvery).

import * as THREE from "../vendor/three.module.min.js";
import { groundHeight } from "./terrain.js";
import { M, box, cyl, mesh, canvasTexture, colliders, orientedBox } from "./build.js";
import { markKeep } from "./freeze.js";
import { onDegen, onYardStatus } from "./flow.js";
import { DEGEN_SYMBOLS, DEGEN_LEV_FALLBACK, COLOURS, classify, pillText, createPacer, trimTicks, sampleAt, easeRange, boardPoses, redrawEvery } from "./degen-math.js";

const API = "https://api.strikefinance.org";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const W = 8.0, H = 4.5, BOTTOM = 1.6, LEG_X = 3.4; // metres
const CANVAS = { high: [1024, 576], medium: [1024, 576], phone: [768, 432], low: [512, 288] };
const WINDOW_MS = 30_000, DELAY_MS = 300; // drawn a little behind the newest tick, so the head always has a tick to glide to
const YARD = [-40, -98];
const STATUS = { connecting: "Connecting", reconnecting: "Reconnecting", offline: "Offline" };

const boards = []; // { sym, label, ticks, range, price, pacer, playing, pills, ripples, flash, status, tex, redraw, frameMat, group, lastDraw }
const momentListeners = [];
let frame = 0;
const frustum = new THREE.Frustum(), projView = new THREE.Matrix4(), sphere = new THREE.Sphere();

/** A headline started on a board: fn(board, event, headline). The effects that leave the boards (Task 5) listen here. */
export const onMoment = (fn) => momentListeners.push(fn);
/** The frame meshes' shared material per symbol, for the ripple along the board's edge. */
export const boardFrames = () => Object.fromEntries(boards.map((b) => [b.sym, b.frameMat]));

const priceText = (p) => p.toLocaleString("en-US", { minimumFractionDigits: p >= 1000 ? 2 : p >= 10 ? 3 : p >= 1 ? 4 : 6, maximumFractionDigits: p >= 1000 ? 2 : p >= 10 ? 3 : p >= 1 ? 4 : 6 });

export function buildDegen(scene, { tierName = "high" } = {}) {
  if (boards.length) return;
  const [cw, ch] = CANVAS[tierName] ?? CANVAS.high;
  for (const pose of boardPoses()) {
    const b = { sym: pose.sym, label: `${pose.sym} ${DEGEN_LEV_FALLBACK[pose.sym]}x`, ticks: [], range: null, price: null, pacer: createPacer(), playing: null, pills: [], ripples: [], flash: null, status: "connecting", lastDraw: 0 };
    const screen = canvasTexture(cw, ch, (ctx, w, h) => draw(ctx, w, h, b, Date.now()));
    b.tex = screen.tex;
    b.redraw = () => { screen.redraw(); b.lastDraw = performance.now(); };
    const g = new THREE.Group();
    g.position.set(pose.x, groundHeight(pose.x, pose.z), pose.z);
    g.rotation.y = pose.yaw;
    g.add(cyl(0.18, BOTTOM, M.trim, -LEG_X, 0, -0.05, 10), cyl(0.18, BOTTOM, M.trim, LEG_X, 0, -0.05, 10));
    g.add(box(W + 0.5, H + 0.5, 0.36, M.build, 0, BOTTOM - 0.25, -0.12));
    b.frameMat = new THREE.MeshStandardMaterial({ color: 0x1c2026, emissive: new THREE.Color(COLOURS.line), emissiveIntensity: 0, roughness: 0.6 });
    for (const [w, h, x, y] of [[W + 0.3, 0.15, 0, BOTTOM - 0.15], [W + 0.3, 0.15, 0, BOTTOM + H], [0.15, H + 0.3, -(W / 2 + 0.075), BOTTOM - 0.15], [0.15, H + 0.3, W / 2 + 0.075, BOTTOM - 0.15]])
      g.add(markKeep(box(w, h, 0.12, b.frameMat, x, y, 0.1)));
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: screen.tex, toneMapped: false }));
    plane.position.set(0, BOTTOM + H / 2, 0.08);
    g.add(markKeep(plane));
    b.group = g;
    scene.add(g);
    colliders.push(orientedBox(pose.x, pose.z, W / 2 + 0.3, 0.4, pose.yaw));
    boards.push(b);
    b.redraw();
  }
  onDegen(take);
  onYardStatus((s) => { for (const b of boards) b.status = s; });
  backfill();
}

const bySym = (s) => boards.find((b) => b.sym === String(s).split("-")[0]);

function take(d) {
  const now = Date.now();
  if (d.e === "degenIndex") {
    const b = bySym(d.s), p = Number(d.p), t = Number(d.E);
    if (!b || !Number.isFinite(p) || !Number.isFinite(t)) return;
    b.ticks.push({ t, p });
    if (b.ticks.length > 600) b.ticks = trimTicks(b.ticks, t, WINDOW_MS + 5000);
    b.price = p;
    return;
  }
  if (d.e !== "degenActivity") return;
  const e = classify(d);
  if (!e) return;
  const b = bySym(e.sym);
  if (!b) return;
  b.pills.unshift({ text: pillText(e), kind: e.kind });
  b.pills.length = Math.min(b.pills.length, 3);
  if (e.kind === "open" || e.kind === "quiet") b.ripples.push({ t0: now, tone: e.side === "Short" ? "red" : "green" });
  b.pacer.push(e, now);
}

async function backfill() {
  try {
    const body = await fetch(`${API}/v2/degen/markets`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null));
    for (const m of body?.markets ?? []) {
      const b = bySym(m.symbol), top = Math.max(...(m.leverages ?? []).filter(Number.isFinite));
      if (b && Number.isFinite(top)) b.label = `${b.sym} ${top}x`;
    }
  } catch (err) { console.warn("[eco] 1001x markets", err.message); }
  await Promise.all(DEGEN_SYMBOLS.map(async (s) => {
    try {
      const body = await fetch(`${API}/v2/degen/index/history?symbol=${s}&seconds=40`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null));
      const pts = (body?.points ?? []).map((k) => ({ t: Number(k.E), p: Number(k.p) })).filter((k) => k.t > 0 && k.p > 0);
      const b = bySym(s);
      if (!b || !pts.length) return;
      b.ticks = [...pts, ...b.ticks].sort((x, y) => x.t - y.t);
      b.price ??= pts.at(-1).p;
    } catch (err) { console.warn("[eco] 1001x history", s, err.message); }
  }));
}

/** Every frame: start the next headline on each board, and redraw the screens as often as the distance and tier allow. */
export function degenTick(dt, { carX = 0, carZ = 0, camera = null, tierName = "high" } = {}) {
  if (!boards.length) return;
  frame++;
  const now = Date.now(), dist = Math.hypot(carX - YARD[0], carZ - YARD[1]), every = redrawEvery(tierName, dist);
  for (const b of boards) {
    const cur = b.pacer.current(now);
    if (cur && cur !== b.playing) {
      if (cur.e.kind !== "open") b.flash = { t0: now, tone: cur.h.tone };
      if (cur.e.kind === "open") b.ripples.push({ t0: now, tone: cur.h.tone });
      for (const fn of momentListeners) { try { fn(b, cur.e, cur.h); } catch (err) { console.warn("[eco] 1001x moment", err); } }
    }
    b.playing = cur;
    b.ripples = b.ripples.filter((r) => now - r.t0 < 500);
  }
  if (every === Infinity) return;
  if (camera && every > 0) { projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(projView); }
  for (const b of boards) {
    if (every > 0) {
      if (frame % every) continue;
      if (camera) { sphere.set(b.group.position.clone().setY(b.group.position.y + BOTTOM + H / 2), 5); if (!frustum.intersectsSphere(sphere)) continue; }
    } else if (performance.now() - b.lastDraw < -every * 1000) continue;
    b.range = easeRange(b.range, trimTicks(b.ticks, now - DELAY_MS, WINDOW_MS), now, every > 0 ? dt * every : 0.5);
    b.redraw();
  }
}

// ── Drawing, after Strike's Degen screen ──
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }

function draw(ctx, w, h, b, now) {
  const s = w / 1024, C = COLOURS;
  ctx.save();
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
  const x0 = 40 * s, x1 = w - 190 * s, y0 = 130 * s, y1 = h - 110 * s;
  ctx.strokeStyle = C.grid; ctx.lineWidth = 2 * s;
  for (let i = 0; i <= 4; i++) { const y = y0 + ((y1 - y0) * i) / 4; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(w - 20 * s, y); ctx.stroke(); }
  // Header: the market and its leverage in a pill, the price beside it, the stream's state in the corner when not live
  ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.font = `700 ${Math.round(40 * s)}px 'Geist', system-ui, sans-serif`;
  const lw = ctx.measureText(b.label).width + 44 * s;
  roundRect(ctx, x0, 34 * s, lw, 62 * s, 14 * s); ctx.fillStyle = "#14181d"; ctx.fill();
  ctx.fillStyle = C.text; ctx.fillText(b.label, x0 + 22 * s, 66 * s);
  if (b.price != null) { ctx.font = `600 ${Math.round(44 * s)}px 'Geist Mono', monospace`; ctx.fillStyle = C.text; ctx.fillText(priceText(b.price), x0 + lw + 26 * s, 66 * s); }
  if (b.status !== "live") { ctx.textAlign = "right"; ctx.font = `500 ${Math.round(30 * s)}px 'Geist Mono', monospace`; ctx.fillStyle = C.sub; ctx.fillText(STATUS[b.status] ?? "", w - 30 * s, 66 * s); ctx.textAlign = "left"; }
  // The line: the last 30 s, drawn DELAY_MS behind now through the ticks, a soft fill under it, the glowing head
  const tr = now - DELAY_MS, ticks = trimTicks(b.ticks, tr, WINDOW_MS).filter((k) => k.t <= tr), head = sampleAt(b.ticks, tr);
  const range = b.range ?? easeRange(null, ticks, now, 0);
  if (ticks.length && head != null) {
    const X = (t) => x1 - ((tr - t) / WINDOW_MS) * (x1 - x0), Y = (p) => y1 - ((p - range.lo) / (range.hi - range.lo || 1)) * (y1 - y0);
    const pts = [...ticks.map((k) => [X(k.t), Y(k.p)]), [x1, Y(head)]];
    const path = () => {
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 0; i < pts.length - 1; i++) { // Catmull-Rom through the points, as cubic Béziers
        const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
        ctx.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
      }
    };
    const grad = ctx.createLinearGradient(0, y0, 0, y1); grad.addColorStop(0, "rgba(78,240,176,0.20)"); grad.addColorStop(1, "rgba(78,240,176,0)");
    ctx.beginPath(); path(); ctx.lineTo(pts.at(-1)[0], y1); ctx.lineTo(pts[0][0], y1); ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
    ctx.beginPath(); path(); ctx.strokeStyle = C.line; ctx.lineWidth = 4 * s; ctx.lineJoin = "round"; ctx.stroke();
    const hx = x1, hy = Y(head);
    for (const r of b.ripples) { const a = (now - r.t0) / 500; ctx.beginPath(); ctx.arc(hx, hy, (8 + a * 46) * s, 0, Math.PI * 2); ctx.strokeStyle = r.tone === "red" ? `rgba(240,68,92,${1 - a})` : `rgba(78,240,176,${1 - a})`; ctx.lineWidth = 4 * s; ctx.stroke(); }
    const glow = ctx.createRadialGradient(hx, hy, 0, hx, hy, 22 * s); glow.addColorStop(0, "rgba(78,240,176,0.9)"); glow.addColorStop(1, "rgba(78,240,176,0)");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(hx, hy, 22 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.line; ctx.beginPath(); ctx.arc(hx, hy, 7 * s, 0, Math.PI * 2); ctx.fill();
    ctx.font = `600 ${Math.round(30 * s)}px 'Geist Mono', monospace`;
    const tw = ctx.measureText(priceText(head)).width + 24 * s;
    roundRect(ctx, w - tw - 16 * s, hy - 22 * s, tw, 44 * s, 8 * s); ctx.fillStyle = C.line; ctx.fill();
    ctx.fillStyle = C.bg; ctx.fillText(priceText(head), w - tw - 4 * s, hy + 1 * s);
  }
  // A board-wide tint on a win or a liquidation: in at 150 ms, gone by 700 ms (half as strong under reduced motion)
  if (b.flash) {
    const age = now - b.flash.t0, peak = reduceMotion ? 0.18 : 0.35;
    const a = age < 150 ? (age / 150) * peak : age < 700 ? peak * (1 - (age - 150) / 550) : 0;
    if (a > 0) { ctx.fillStyle = b.flash.tone === "red" ? `rgba(240,68,92,${a})` : `rgba(78,240,176,${a})`; ctx.fillRect(0, 0, w, h); } else b.flash = null;
  }
  // The headline: the big number and its line under it
  if (b.playing) {
    const { e, h: hl, start } = b.playing, p = Math.min(1, (now - start) / hl.ms);
    const alpha = p < 0.12 ? p / 0.12 : p > 0.7 ? Math.max(0, (1 - p) / 0.3) : 1;
    const big = Math.round(150 * s * hl.scale), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - 10 * s;
    const colour = hl.tone === "red" ? C.red : C.line;
    ctx.save(); ctx.globalAlpha = alpha; ctx.textAlign = "center";
    const slide = e.kind === "open" && !reduceMotion ? (1 - Math.min(1, p / 0.18)) ** 3 * -160 * s : 0;
    if (e.kind === "open" && !reduceMotion) { // speed streaks behind the number as it sweeps in
      ctx.strokeStyle = colour; ctx.lineWidth = 3 * s;
      for (let i = 0; i < 7; i++) { const y = cy - big * 0.4 + (i * big * 0.8) / 6, len = (120 + ((i * 53) % 90)) * s * (1 - p); ctx.globalAlpha = alpha * 0.5; ctx.beginPath(); ctx.moveTo(cx + slide - 330 * s * hl.scale - len, y); ctx.lineTo(cx + slide - 330 * s * hl.scale, y); ctx.stroke(); }
      ctx.globalAlpha = alpha;
    }
    if (e.kind === "liq" && !reduceMotion && "filter" in ctx) ctx.filter = `blur(${Math.max(0, (1 - p / 0.15) * 12 * s)}px)`;
    ctx.font = `${e.kind === "open" ? "italic " : ""}800 ${big}px 'Geist', system-ui, sans-serif`;
    ctx.fillStyle = colour; ctx.fillText(hl.big, cx + slide, cy);
    if ("filter" in ctx) ctx.filter = "none";
    ctx.font = `600 ${Math.round(44 * s)}px 'Geist', system-ui, sans-serif`;
    ctx.fillText(hl.small, cx + slide, cy + big * 0.62);
    ctx.restore();
  }
  // The pill strip: the last three trades, newest on the left
  ctx.textAlign = "left"; ctx.font = `500 ${Math.round(26 * s)}px 'Geist', system-ui, sans-serif`;
  let px = x0;
  for (const pill of b.pills) {
    const tw = ctx.measureText(pill.text).width + 36 * s;
    if (px + tw > w - 20 * s) break;
    roundRect(ctx, px, h - 84 * s, tw, 54 * s, 12 * s); ctx.fillStyle = "#14181d"; ctx.fill();
    ctx.fillStyle = pill.kind === "liq" ? C.red : pill.kind === "win" || pill.kind === "max" ? C.line : C.text;
    ctx.fillText(pill.text, px + 18 * s, h - 57 * s);
    px += tw + 14 * s;
  }
  ctx.restore();
}

/** QA (window.__eco.degen): what each board shows, and the effects' counts (Task 5 fills them). */
export function degenDebug() {
  return {
    boards: boards.map((b) => ({ sym: b.sym, label: b.label, price: b.price, status: b.status, headline: b.playing ? { big: b.playing.h.big, small: b.playing.h.small, start: b.playing.start } : null, pills: b.pills.map((p) => p.text) })),
    effects: effectCounts(),
  };
}
let effectCounts = () => ({ confetti: 0, flash: 0, ripple: 0 });
export const setEffectCounts = (fn) => { effectCounts = fn; };
