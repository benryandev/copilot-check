// The 1001x boards (Ben, 4 Dec 2026; design docs/superpowers/specs/2026-12-04-degen-boards-design.md in the Strike repo):
// four screens on the Fill Yard's far rim, one per market (BTC, ETH, SOL, ZEC, or a live backup for one Strike switches off;
// degen-math.js pickMarkets), drawn after Strike's own Degen chart.
// Each glides through the last 30 seconds of its 1001x index price and reacts to every public 1001x trade: an open
// ripples the dot and sweeps its size in, a profitable close flashes green with the amount, a liquidation flashes red
// and says so, and a pill strip keeps the last three, worded as Strike's app words them. Nothing is invented: a quiet
// market shows its line only. The messages arrive on the Fill Yard's socket (flow.js onDegen); the pure parts are
// degen-math.js. Screens redraw every frame only when the car is near (degen-math.js redrawEvery).

import * as THREE from "../vendor/three.module.min.js";
import { groundHeight } from "./terrain.js";
import { M, box, cyl, mesh, canvasTexture, colliders, orientedBox } from "./build.js";
import { markKeep, markLive } from "./freeze.js";
import { onDegen, onYardStatus, setDegenSymbols } from "./flow.js";
import { DEGEN_LEV_FALLBACK, pickMarkets, COLOURS, classify, pillText, createPacer, trimTicks, withHolds, sampleAt, easeRange, boardPoses, redrawEvery } from "./degen-math.js";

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

export function buildDegen(scene, { tierName = "high", sound = null } = {}) {
  if (boards.length) return;
  fx.sound = sound; fx.tier = tierName;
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
  buildEffects(scene);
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
  if (e.kind === "open") b.frameRipple = { t0: now, colour: e.side === "Short" ? COLOURS.red : COLOURS.line }; // along the board's edge, as the trade lands
  b.pacer.push(e, now);
}

async function backfill() {
  try {
    const body = await fetch(`${API}/v2/degen/markets`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null));
    const markets = body?.markets ?? [];
    // A market Strike has switched off hands its board to a live backup: the board starts afresh under the new name
    pickMarkets(markets).forEach((s, i) => {
      const b = boards[i], sym = s.split("-")[0];
      if (!b || b.sym === sym) return;
      Object.assign(b, { sym, label: `${sym} ${DEGEN_LEV_FALLBACK[sym] ?? 1001}x`, ticks: [], range: null, price: null, pacer: createPacer(), playing: null, pills: [], ripples: [], flash: null });
      b.redraw();
    });
    setDegenSymbols(boards.map((b) => `${b.sym}-USD`));
    for (const m of markets) {
      const b = bySym(m.symbol), top = Math.max(...(m.leverages ?? []).filter(Number.isFinite));
      if (b && Number.isFinite(top)) b.label = `${b.sym} ${top}x`;
    }
  } catch (err) { console.warn("[eco] 1001x markets", err.message); }
  // The chart's first 40 seconds, as Strike's app fills its own, from the price service under /price (Shan, 11 Dec 2026; the
  // bare /v2 path answers 404). A failure skips quietly and the line builds from the live ticks.
  await Promise.all(boards.map((b) => `${b.sym}-USD`).map(async (s) => {
    try {
      const body = await fetch(`${API}/price/v2/degen/index/history?symbol=${s}&seconds=40`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null));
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
  fx.carX = carX; fx.carZ = carZ;
  stepEffects(dt, Date.now());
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
    const pts = [...withHolds(ticks).map((k) => [X(Math.max(k.t, tr - WINDOW_MS)), Y(k.p)]), [x1, Y(head)]]; // the anchor from before the window starts at its left edge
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

// ── The effects that leave the boards (approach C): confetti into the yard on a win, a red flash across the cobbles on a
// liquidation, a ripple along the frame on an open, and a chime or a thud while the car is in the yard ──
const fx = { sound: null, tier: "high", carX: 0, carZ: 0, lastCue: 0, confetti: null, n: 0 };
const POOL = { high: 300, medium: 220, phone: 120, low: 0 };
const BURST = { win: { high: 50, medium: 40, phone: 24, low: 0 }, max: { high: 140, medium: 100, phone: 60, low: 0 } };
const CONFETTI_LIFE = 2.6, CUE_GAP_MS = 600, HEAR_M = 26;
const dummy = new THREE.Object3D();

function buildEffects(scene) {
  const n = reduceMotion ? 0 : POOL[fx.tier] ?? POOL.high;
  if (n) {
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.24, 0.13), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), n);
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const palette = [COLOURS.line, COLOURS.white, COLOURS.orange].map((c) => new THREE.Color(c));
    for (let i = 0; i < n; i++) { m.setColorAt(i, palette[i % 3]); dummy.scale.setScalar(0); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); }
    scene.add(markLive(m));
    fx.confetti = { mesh: m, n, next: 0, p: new Float32Array(n * 3), v: new Float32Array(n * 3), spin: new Float32Array(n * 3), life: new Float32Array(n), ground: new Float32Array(n) };
  }
  const glow = canvasTexture(128, 64, (ctx, w, h) => { // soft-edged, so the flash reads as light on the cobbles, not a painted box
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.55, "rgba(255,255,255,0.6)"); g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.clearRect(0, 0, w, h); ctx.save(); ctx.scale(1, h / w); ctx.translate(0, (w - h) / 2); ctx.fillStyle = g; ctx.fillRect(0, 0, w, w); ctx.restore();
  });
  glow.redraw();
  for (const b of boards) { // the cobble flash: flat on the ground in front of the board, toward the yard's middle
    const fwdX = Math.sin(b.group.rotation.y), fwdZ = Math.cos(b.group.rotation.y);
    const x = b.group.position.x + fwdX * 3.5, z = b.group.position.z + fwdZ * 3.5;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(9, 5), new THREE.MeshBasicMaterial({ color: COLOURS.red, map: glow.tex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    plane.rotation.set(-Math.PI / 2, 0, b.group.rotation.y, "YXZ");
    plane.position.set(x, groundHeight(x, z) + 0.14, z); // over the cobbles (cobbles.js lays them a little proud of the ground)
    plane.visible = false;
    scene.add(markKeep(plane));
    b.cobble = { plane, t0: -Infinity };
  }
  onMoment(moment);
}

function moment(b, e) {
  const now = Date.now();
  if (e.kind === "win" || e.kind === "max") burst(b, BURST[e.kind][fx.tier] ?? 0);
  if (e.kind === "liq") b.cobble.t0 = now;
  if (!fx.sound || now - fx.lastCue < CUE_GAP_MS || Math.hypot(fx.carX - YARD[0], fx.carZ - YARD[1]) > HEAR_M) return;
  if (e.kind === "win") { fx.sound.degenWin?.(1); fx.lastCue = now; }
  else if (e.kind === "max") { fx.sound.degenWin?.(1); setTimeout(() => fx.sound.degenWin?.(1), 150); fx.lastCue = now; }
  else if (e.kind === "liq") { fx.sound.degenLiq?.(1); fx.lastCue = now; }
}

function burst(b, count) {
  const c = fx.confetti;
  if (!c || !count) return;
  const yaw = b.group.rotation.y, fx_ = Math.sin(yaw), fz = Math.cos(yaw), sx = Math.cos(yaw), sz = -Math.sin(yaw); // forward, and along the screen
  for (let k = 0; k < count; k++) {
    const i = c.next; c.next = (c.next + 1) % c.n;
    const along = (Math.random() - 0.5) * W, up = BOTTOM + Math.random() * H;
    c.p[i * 3] = b.group.position.x + sx * along + fx_ * 0.3; c.p[i * 3 + 1] = b.group.position.y + up; c.p[i * 3 + 2] = b.group.position.z + sz * along + fz * 0.3;
    const out = 4 + Math.random() * 3, side = (Math.random() - 0.5) * 4;
    c.v[i * 3] = fx_ * out + sx * side; c.v[i * 3 + 1] = 3 + Math.random() * 3; c.v[i * 3 + 2] = fz * out + sz * side;
    for (let a = 0; a < 3; a++) c.spin[i * 3 + a] = (Math.random() - 0.5) * 14;
    c.life[i] = CONFETTI_LIFE;
    c.ground[i] = groundHeight(b.group.position.x + fx_ * 5, b.group.position.z + fz * 5) + 0.17; // once, at launch: the yard is flat where it lands (over the cobbles, as the flash)
  }
}

function stepEffects(dt, now) {
  const c = fx.confetti;
  fx.n = 0;
  if (c) {
    let changed = false;
    for (let i = 0; i < c.n; i++) {
      if (c.life[i] <= 0) continue;
      c.life[i] -= dt;
      const j = i * 3;
      if (c.life[i] <= 0) { dummy.scale.setScalar(0); dummy.position.set(0, -100, 0); dummy.updateMatrix(); c.mesh.setMatrixAt(i, dummy.matrix); changed = true; continue; }
      fx.n++;
      const ground = c.ground[i];
      if (c.p[j + 1] > ground) {
        c.v[j + 1] -= 9.8 * dt;
        c.v[j] *= 1 - 0.6 * dt; c.v[j + 2] *= 1 - 0.6 * dt; // a little air drag, so it flutters rather than flies
        c.p[j] += c.v[j] * dt; c.p[j + 1] = Math.max(ground, c.p[j + 1] + c.v[j + 1] * dt); c.p[j + 2] += c.v[j + 2] * dt;
      }
      const resting = c.p[j + 1] <= ground, age = CONFETTI_LIFE - c.life[i];
      dummy.position.set(c.p[j], c.p[j + 1], c.p[j + 2]);
      if (resting) dummy.rotation.set(-Math.PI / 2, 0, c.spin[j] * 0.1); else dummy.rotation.set(c.spin[j] * age, c.spin[j + 1] * age, c.spin[j + 2] * age);
      dummy.scale.setScalar(Math.min(1, c.life[i] / 0.6));
      dummy.updateMatrix();
      c.mesh.setMatrixAt(i, dummy.matrix);
      changed = true;
    }
    if (changed) c.mesh.instanceMatrix.needsUpdate = true;
  }
  for (const b of boards) {
    const age = now - b.cobble.t0, peak = reduceMotion ? 0.4 : 0.8; // the glow texture fades to its edges, so the peak is set higher than a flat fill would need
    const a = age < 0 ? 0 : age < 120 ? (age / 120) * peak : age < 900 ? peak * (1 - (age - 120) / 780) : 0;
    b.cobble.plane.material.opacity = a;
    b.cobble.plane.visible = a > 0;
    const r = b.frameRipple, ra = r ? now - r.t0 : Infinity;
    if (r && ra < 400) { b.frameMat.emissive.set(r.colour); b.frameMat.emissiveIntensity = ra < 100 ? ra / 100 : 1 - (ra - 100) / 300; }
    else if (r) { b.frameMat.emissiveIntensity = 0; b.frameRipple = null; }
  }
}

const effectCounts = () => ({
  confetti: fx.n,
  flash: Math.max(0, ...boards.map((b) => (b.cobble?.plane.visible ? b.cobble.plane.material.opacity : 0))),
  ripple: boards.filter((b) => b.frameRipple && Date.now() - b.frameRipple.t0 < 400).length,
});
