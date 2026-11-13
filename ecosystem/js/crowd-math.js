// CrowdTime's tank (Builders' Row): the balls' radius, colour and a small deterministic simulation. No three.js and no DOM,
// so qa/crowd-unit.mjs runs it in node; crowd.js draws it. Balls are circles in the tank's front plane (x across, y up)
// that fall from the chute, bounce off the floor and the side walls and each other, damp, and go to sleep. Each ball also
// has a fixed depth offset z inside the tank's 2.3 m, so the pile has volume without a third axis in the physics.
// Numbers are the shop-crowdtime.glb tank in its own frame (x right, y up, z towards the pad).

export const TANK = { x0: -2.7, x1: 2.7, floor: 4.45, top: 8.05, z0: -2.03, z1: 0.3, chute: { x: 0.6, y: 8.05, z: -0.9 } };
// A ball's radius from the trade's dollar value: a log scale over the Fill Yard's own range ($50 to $500K, flow.js sizeOf).
export const R_MIN = 0.22, R_MAX = 0.8, USD_MIN = 50, USD_MAX = 500000;
export const radiusFor = (usd) => {
  const u = Math.log10(Math.max(USD_MIN, Number(usd) || 0) / USD_MIN) / Math.log10(USD_MAX / USD_MIN);
  return R_MIN + (R_MAX - R_MIN) * Math.min(1, Math.max(0, u));
};
/** The Fill Yard's rule: its crate is green for a buy (the taker bought), red for a sell. CrowdTime: green border for a long, red for a short. */
export const sideOf = (buy) => (buy ? "long" : "short");
export const mulberry32 = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export const DROPS_PER_S = 4; // a burst queues and drops at most this many a second
const QUEUE_MAX = 12; // and a backlog beyond this keeps only the newest
const FILL = 0.8; // once the settled pile reaches this share of the tank's height the oldest balls go
const FADE = 0.4; // seconds an evicted ball takes to shrink away
const G = 9.8, H = 1 / 120, MAX_STEP = 0.05;
const E_WALL = 0.3, E_BALL = 0.2, CALM_SPEED = 0.15, CALM_TIME = 0.35;

export function createTank({ seed = 1, cap = 28 } = {}) {
  const rnd = mulberry32(seed);
  let nextId = 1;
  const tank = { balls: [], queue: [], asleep: true, cap, seed: undefined, step: undefined };
  let timer = 1 / DROPS_PER_S; // the first drop is ready at once
  const alive = () => tank.balls.filter((b) => !b.dying);
  const wake = () => { tank.asleep = false; for (const b of tank.balls) b.calm = 0; };
  const rad = (b) => b.r * b.scale;
  const pileTop = () => { let m = TANK.floor; for (const b of alive()) if (Math.hypot(b.vx, b.vy) < 0.5) m = Math.max(m, b.y + b.r); return m; };
  const limit = TANK.floor + FILL * (TANK.top - TANK.floor);
  const BUDGET = 0.62 * (TANK.x1 - TANK.x0) * (limit - TANK.floor);

  function evictOldest(instant = false) {
    const a = alive();
    if (!a.length) return false;
    if (instant) tank.balls.splice(tank.balls.indexOf(a[0]), 1); else a[0].dying = 1e-6;
    return true;
  }
  function spawn(t) {
    const area = (b) => Math.PI * b.r * b.r, add = Math.PI * radiusFor(t.usd) ** 2;
    // the count cap, and the area budget: the balls together fill at most 62 percent of the pile's allowed height, so a pile never needs to climb past it
    while (alive().length >= tank.cap || (alive().length && alive().reduce((s, b) => s + area(b), add) > BUDGET)) if (!evictOldest()) break;
    if (alive().length && pileTop() > limit) evictOldest(); // the pile reached 80 percent of the height: one oldest goes per new ball, so the pile settles lower rather than emptying
    const r = radiusFor(t.usd);
    const b = {
      id: nextId++, x: TANK.chute.x + (rnd() - 0.5) * 0.3, y: TANK.top - r, vx: (rnd() - 0.5) * 0.8, vy: -0.5,
      r, scale: 1, dying: 0, calm: 0, buy: !!t.buy, usd: Number(t.usd) || 0,
      z: TANK.z0 + r + rnd() * Math.max(0, TANK.z1 - TANK.z0 - 2 * r),
    };
    tank.balls.push(b);
    wake();
    return b;
  }

  function substep() {
    for (const b of tank.balls) {
      b.vy -= G * H; b.x += b.vx * H; b.y += b.vy * H;
      const k = 1 - 0.3 * H; b.vx *= k; b.vy *= k;
    }
    for (let it = 0; it < 4; it++) {
      for (const b of tank.balls) {
        const r = rad(b);
        if (b.x < TANK.x0 + r) { b.x = TANK.x0 + r; if (b.vx < 0) b.vx = b.vx < -0.6 ? -b.vx * E_WALL : 0; }
        else if (b.x > TANK.x1 - r) { b.x = TANK.x1 - r; if (b.vx > 0) b.vx = b.vx > 0.6 ? -b.vx * E_WALL : 0; }
        if (b.y < TANK.floor + r) { b.y = TANK.floor + r; if (b.vy < 0) b.vy = b.vy < -0.8 ? -b.vy * E_WALL : 0; b.vx *= 1 - 4 * H; }
      }
      const n = tank.balls.length;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = tank.balls[i], c = tank.balls[j];
        const ra = rad(a), rc = rad(c);
        let dx = a.x - c.x, dy = a.y - c.y, d = Math.hypot(dx, dy);
        const min = ra + rc;
        if (d >= min) continue;
        if (d < 1e-6) { dx = (rnd() - 0.5) * 1e-3; dy = 1e-3; d = Math.hypot(dx, dy); }
        const nx = dx / d, ny = dy / d, ma = ra * ra, mc = rc * rc, sum = ma + mc;
        const push = min - d;
        a.x += nx * push * (mc / sum); a.y += ny * push * (mc / sum);
        c.x -= nx * push * (ma / sum); c.y -= ny * push * (ma / sum);
        const vn = (a.vx - c.vx) * nx + (a.vy - c.vy) * ny;
        if (vn < 0) {
          const e = vn < -0.8 ? E_BALL : 0, j2 = (-(1 + e) * vn) / (1 / ma + 1 / mc);
          a.vx += (j2 * nx) / ma; a.vy += (j2 * ny) / ma; c.vx -= (j2 * nx) / mc; c.vy -= (j2 * ny) / mc;
        }
      }
    }
  }

  function advance(dt) {
    let left = dt;
    while (left > 1e-9) {
      const h = Math.min(H, left); left -= h;
      substep();
      for (const b of tank.balls) {
        if (b.dying) { b.dying += h; b.scale = Math.max(0.02, 1 - b.dying / FADE); }
        else if (Math.hypot(b.vx, b.vy) < CALM_SPEED) b.calm += h; else b.calm = 0;
      }
      if (tank.balls.some((b) => b.dying >= FADE)) tank.balls = tank.balls.filter((b) => !(b.dying >= FADE));
    }
    if (tank.balls.every((b) => !b.dying && b.calm > CALM_TIME)) {
      for (const b of tank.balls) { b.vx = 0; b.vy = 0; }
      tank.asleep = true;
    }
  }

  /** One new trade, { usd, buy }: it waits its turn (four a second) and falls from the chute. */
  tank.push = (t) => {
    tank.queue.push({ usd: t.usd, buy: t.buy });
    if (tank.queue.length > QUEUE_MAX) tank.queue.splice(0, tank.queue.length - QUEUE_MAX);
    tank.asleep = false;
  };
  /** A frame: drops what the pacing allows, steps the pile; false when nothing was awake. A long gap (a hidden tab) counts as 50 ms. */
  tank.step = (dt) => {
    if (tank.asleep && !tank.queue.length) return false;
    dt = Math.min(Math.max(dt, 0), MAX_STEP);
    timer = Math.min(timer + dt, 1 / DROPS_PER_S + MAX_STEP);
    if (tank.queue.length && timer >= 1 / DROPS_PER_S) { spawn(tank.queue.shift()); timer = 0; }
    if (tank.asleep && !tank.queue.length) return false;
    advance(dt);
    return true;
  };
  /** Trades the page already has, placed settled: dropped in quick succession and run to rest at once, nothing left falling. */
  tank.seed = (list) => {
    for (const t of list.slice(-tank.cap)) { spawn(t); advance(0.22); }
    tank.settle();
  };
  /** Run to rest now (reduced motion, or a ball that arrived while the shop was far away). */
  tank.settle = (maxSeconds = 8) => {
    for (let s = 0; s < maxSeconds * 60 && !tank.asleep; s++) advance(1 / 60);
    tank.balls = tank.balls.filter((b) => !b.dying);
    for (const b of tank.balls) { b.scale = 1; }
    for (let k = 0; k < tank.cap && alive().length && pileTop() > limit; k++) {
      evictOldest(true);
      wake();
      for (let s = 0; s < 4 * 60 && !tank.asleep; s++) advance(1 / 60);
    }
    tank.asleep = true;
  };
  tank.addSettled = (t) => { spawn(t); tank.settle(); };
  return tank;
}
