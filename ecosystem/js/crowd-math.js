// CrowdTime's tank (Builders' Row): the balls' radius, colour and a small deterministic simulation. No three.js and no DOM,
// so qa/crowd-unit.mjs runs it in node; crowd.js draws it. Balls are spheres in three dimensions: they fall from the chute,
// bounce off the floor, the side walls, the back wall and an invisible front wall (the tank is open-fronted and nothing may
// roll out) and off each other, damp, and go to sleep until a new ball lands or a neighbour is taken away. A settled pile
// rests on the floor and on itself in every view. Numbers are the shop-crowdtime.glb tank in its own frame (x right, y up,
// z towards the pad).

export const TANK = { x0: -2.7, x1: 2.7, floor: 4.45, top: 8.05, z0: -2.03, z1: 0.3, chute: { x: 0.6, y: 8.05, z: -0.9 } };
// A ball's radius from the trade's dollar value: a log scale over the Fill Yard's own range ($50 to $500K, flow.js sizeOf).
export const R_MIN = 0.22, R_MAX = 0.55, USD_MIN = 50, USD_MAX = 500000;
export const radiusFor = (usd) => {
  const u = Math.log10(Math.max(USD_MIN, Number(usd) || 0) / USD_MIN) / Math.log10(USD_MAX / USD_MIN);
  return R_MIN + (R_MAX - R_MIN) * Math.min(1, Math.max(0, u));
};
/** The Fill Yard's rule: its crate is green for a buy (the taker bought), red for a sell. CrowdTime: green border for a long, red for a short. */
export const sideOf = (buy) => (buy ? "long" : "short");
export const mulberry32 = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export const DROPS_PER_S = 4; // a burst queues and drops at most this many a second
const QUEUE_MAX = 12; // and a backlog beyond this keeps only the newest
export const RIM = TANK.floor + 0.9 * (TANK.top - TANK.floor); // no settled ball rises above this: a new ball that would not fit under it takes the oldest away, one for each new ball
const FADE = 0.4; // seconds an evicted ball takes to shrink away
const G = 9.8, H = 1 / 120, MAX_STEP = 0.05;
const E_WALL = 0.25, E_BALL = 0.2, CALM_SPEED = 0.4, CALM_TIME = 0.25;
const CONTACT_DAMP = 6;
const JIT_X = 2.0, JIT_Z = 1.6; // a ball leaves the chute anywhere in this much of the mouth's width and depth, so the pile does not grow a spire under it
const ROLL = 2.0, ROLLS = 8; // m/s of the deterministic roll a perched ball is given down and away from the ball it stands on, and how many tries it gets
const SPACING = 8; // substeps between the seed's balls (a ball every 1/15 s)

/** The trades the page has (oldest first), topped up to n by repeating sizes sampled from them, deterministically: a fresh visitor sees a full tank. The real trades stay last, so they are the newest. */
export function topUp(list, n, seed = 1) {
  if (!list.length || list.length >= n) return list.slice(-n);
  const rnd = mulberry32(seed), extra = Array.from({ length: n - list.length }, () => { const t = list[Math.floor(rnd() * list.length)]; return { usd: t.usd, buy: rnd() < 0.5 ? t.buy : !t.buy }; });
  return [...extra, ...list];
}

export function createTank({ seed = 1, cap = 170 } = {}) {
  const rnd = mulberry32(seed);
  let nextId = 1;
  const tank = { balls: [], queue: [], asleep: true, cap };
  let timer = 1 / DROPS_PER_S; // the first drop is ready at once
  const alive = () => tank.balls.filter((b) => !b.dying);
  const wake = () => { tank.asleep = false; for (const b of tank.balls) b.calm = 0; };
  const rad = (b) => b.r * b.scale;
  const pileTop = () => { let m = TANK.floor; for (const b of tank.balls) if (!b.dying && Math.hypot(b.vx, b.vy, b.vz) < 0.5) m = Math.max(m, b.y + b.r); return m; };

  // The oldest ball with nothing resting on it goes (a ball under others would drop the whole column above it); if every one carries
  // another, the oldest.
  function evictOldest(instant = false) {
    const a = alive();
    if (!a.length) return false;
    const carries = (b) => a.some((o) => o !== b && o.y > b.y + 0.01 && Math.hypot(o.x - b.x, o.y - b.y, o.z - b.z) <= o.r + b.r + 0.04);
    const v = a.find((b) => !carries(b)) ?? a[0];
    if (instant) tank.balls.splice(tank.balls.indexOf(v), 1); else v.dying = 1e-6;
    wake(); // whatever rested on it falls and settles again
    return true;
  }
  function spawn(t, at = null, seeding = false) {
    while (alive().length >= tank.cap) if (!evictOldest()) break; // the count cap
    if (!seeding && alive().length && pileTop() + 1.4 * radiusFor(t.usd) > RIM) evictOldest(); // (a seed is let fall to the cap and trimmed to the rim at the end: its piles are mid-air while it runs) // it must fit under the rim: only as much of the oldest goes as it needs, one ball for each new one
    const r = radiusFor(t.usd);
    const b = {
      id: nextId++, x: TANK.chute.x + (rnd() - 0.5) * (at ? at.spread : JIT_X), y: TANK.top - r - (at ? at.dy : 0), z: TANK.chute.z + (rnd() - 0.5) * (at ? at.spread * 0.6 : JIT_Z),
      vx: (rnd() - 0.5) * 0.5, vy: -0.5, vz: (rnd() - 0.5) * 0.5,
      r, scale: 1, dying: 0, calm: 0, touch: false, rolls: 0, px: 0, py: 0, pz: 0, buy: !!t.buy, usd: Number(t.usd) || 0,
    };
    b.px = 0; b.x = Math.min(TANK.x1 - r, Math.max(TANK.x0 + r, b.x)); b.z = Math.min(TANK.z1 - r, Math.max(TANK.z0 + r, b.z)); b.y = Math.max(TANK.floor + r, b.y);
    tank.balls.push(b);
    tank.asleep = false; // the resting balls keep their calm: only what is disturbed starts again
    return b;
  }

  function substep() {
    const bs = tank.balls, n = bs.length;
    for (let i = 0; i < n; i++) {
      const b = bs[i];
      b.px = b.x; b.py = b.y; b.pz = b.z;
      b.vy -= G * H; b.x += b.vx * H; b.y += b.vy * H; b.z += b.vz * H;
      const k = 1 - (b.touch ? CONTACT_DAMP : 0.5) * H; b.vx *= k; b.vy *= k; b.vz *= k; // a ball in contact bleeds off speed faster: a tall pile does not shiver
      b.touch = false;
    }
    for (let it = 0; it < 4; it++) {
      for (let i = 0; i < n; i++) {
        const b = bs[i], r = rad(b);
        if (b.x < TANK.x0 + r) { b.x = TANK.x0 + r; if (b.vx < 0) b.vx = b.vx < -0.6 ? -b.vx * E_WALL : 0; b.vy *= 1 - 3 * H; b.vz *= 1 - 3 * H; }
        else if (b.x > TANK.x1 - r) { b.x = TANK.x1 - r; if (b.vx > 0) b.vx = b.vx > 0.6 ? -b.vx * E_WALL : 0; b.vy *= 1 - 3 * H; b.vz *= 1 - 3 * H; }
        if (b.z < TANK.z0 + r) { b.z = TANK.z0 + r; if (b.vz < 0) b.vz = b.vz < -0.6 ? -b.vz * E_WALL : 0; b.vx *= 1 - 3 * H; b.vy *= 1 - 3 * H; }
        else if (b.z > TANK.z1 - r) { b.z = TANK.z1 - r; if (b.vz > 0) b.vz = b.vz > 0.6 ? -b.vz * E_WALL : 0; b.vx *= 1 - 3 * H; b.vy *= 1 - 3 * H; }
        if (b.y < TANK.floor + r) { b.touch = true; b.y = TANK.floor + r; if (b.vy < 0) b.vy = b.vy < -0.8 ? -b.vy * E_WALL : 0; b.vx *= 1 - 5 * H; b.vz *= 1 - 5 * H; }
      }
      for (let i = 0; i < n; i++) {
        const a = bs[i], ra = rad(a);
        for (let j = i + 1; j < n; j++) {
          const c = bs[j], rc = ra + rad(c);
          let dx = a.x - c.x; if (dx > rc || dx < -rc) continue;
          let dy = a.y - c.y; if (dy > rc || dy < -rc) continue;
          let dz = a.z - c.z; if (dz > rc || dz < -rc) continue;
          let d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= rc * rc) continue;
          let d = Math.sqrt(d2);
          if (d < 1e-6) { dx = (rnd() - 0.5) * 1e-3; dy = 1e-3; dz = (rnd() - 0.5) * 1e-3; d = Math.hypot(dx, dy, dz); }
          const nx = dx / d, ny = dy / d, nz = dz / d, ma = ra ** 3, mc = rad(c) ** 3, sum = ma + mc, push = rc - d;
          a.x += nx * push * (mc / sum); a.y += ny * push * (mc / sum); a.z += nz * push * (mc / sum);
          c.x -= nx * push * (ma / sum); c.y -= ny * push * (ma / sum); c.z -= nz * push * (ma / sum);
          const rvx = a.vx - c.vx, rvy = a.vy - c.vy, rvz = a.vz - c.vz, vn = rvx * nx + rvy * ny + rvz * nz;
          a.touch = c.touch = true;
          if (vn < 0) {
            const e = vn < -0.8 ? E_BALL : 0, j2 = (-(1 + e) * vn) / (1 / ma + 1 / mc);
            a.vx += (j2 * nx) / ma; a.vy += (j2 * ny) / ma; a.vz += (j2 * nz) / ma; c.vx -= (j2 * nx) / mc; c.vy -= (j2 * ny) / mc; c.vz -= (j2 * nz) / mc;
          }
          // rolling and sliding friction in contact: the tangential part of the relative velocity bleeds off
          const tx = rvx - vn * nx, ty = rvy - vn * ny, tz = rvz - vn * nz, f = 6 * H;
          a.vx -= tx * f * (mc / sum); a.vy -= ty * f * (mc / sum); a.vz -= tz * f * (mc / sum);
          c.vx += tx * f * (ma / sum); c.vy += ty * f * (ma / sum); c.vz += tz * f * (ma / sum);
        }
      }
    }
  }

  // On going to sleep: a ball that stopped a hair above what it rests on (it slowed on its last roll) comes down to touch it
  function snapDown() {
    const bs = tank.balls.filter((b) => !b.dying).sort((a, b) => a.y - b.y);
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i]; let lo = TANK.floor + b.r;
      for (let j = 0; j < i; j++) { const o = bs[j], d2 = (b.x - o.x) ** 2 + (b.z - o.z) ** 2, m = b.r + o.r; if (d2 < m * m) lo = Math.max(lo, o.y + Math.sqrt(m * m - d2)); }
      if (b.y > lo && b.y - lo < 0.15) b.y = lo;
    }
  }
  // A ball may not come to rest standing on one other ball: it is given a small deterministic roll down and away from it, and only
  // goes to sleep once it has found a seat (the floor, a wall, or at least two balls below it). Returns whether anything was rolled.
  function unperch() {
    const bs = tank.balls.filter((b) => !b.dying); let rolled = false;
    for (const b of bs) {
      if (b.y - b.r <= TANK.floor + 0.03 || b.rolls >= ROLLS) continue;
      let low = 0, all = 0, sx = 0, sz = 0;
      for (const o of bs) { if (o === b) continue; if (Math.hypot(b.x - o.x, b.y - o.y, b.z - o.z) <= b.r + o.r + 0.04) { all++; if (o.y < b.y - 0.01) { low++; sx = b.x - o.x; sz = b.z - o.z; } } }
      all += (b.x - b.r <= TANK.x0 + 0.03) + (b.x + b.r >= TANK.x1 - 0.03) + (b.z - b.r <= TANK.z0 + 0.03) + (b.z + b.r >= TANK.z1 - 0.03);
      if (low > 1 || all >= 3) continue; // seated: two balls beneath it, or held on three sides (balls or walls)
      let l = Math.hypot(sx, sz);
      if (l < 0.02) { const a = rnd() * Math.PI * 2; sx = Math.cos(a); sz = Math.sin(a); l = 1; }
      b.vx += (sx / l) * ROLL; b.vz += (sz / l) * ROLL; b.calm = 0; b.rolls++; rolled = true;
    }
    return rolled;
  }
  function advance(dt) {
    let left = dt;
    while (left > 1e-9) {
      const h = Math.min(H, left); left -= h;
      substep();
      for (const b of tank.balls) {
        if (b.dying) { b.dying += h; b.scale = Math.max(0.02, 1 - b.dying / FADE); }
        else if (Math.hypot(b.x - b.px, b.y - b.py, b.z - b.pz) / H < CALM_SPEED) b.calm += h; else b.calm = 0; // measured motion, after the contacts have pushed back: a resting ball under gravity has speed but goes nowhere
      }
      if (tank.balls.some((b) => b.dying >= FADE)) { tank.balls = tank.balls.filter((b) => !(b.dying >= FADE)); wake(); }
    }
    if (tank.balls.every((b) => !b.dying && b.calm > CALM_TIME)) {
      if (pileTop() > RIM) { const hi = alive().reduce((m, b) => (b.y + b.r > m.y + m.r ? b : m)); hi.dying = 1e-6; wake(); return; } // settled above the rim (a big ball landed on a full pile): the ball sticking out goes, the pile settles again
      snapDown();
      if (unperch()) return; // somebody was standing on a single ball: it rolls off first
      for (const b of tank.balls) { b.vx = 0; b.vy = 0; b.vz = 0; b.rolls = 0; }
      tank.asleep = true; // frozen: nothing below runs until a ball lands or one is taken away
    }
  }

  /** One new trade, { usd, buy }: it waits its turn (four a second) and falls from the chute. */
  tank.push = (t) => {
    tank.queue.push({ usd: t.usd, buy: t.buy });
    if (tank.queue.length > QUEUE_MAX) tank.queue.splice(0, tank.queue.length - QUEUE_MAX);
  };
  /** A frame: drops what the pacing allows, steps the pile; false (and no work) when everything is asleep. A long gap counts as 50 ms. */
  tank.step = (dt) => {
    if (tank.asleep && !tank.queue.length) return false;
    dt = Math.min(Math.max(dt, 0), MAX_STEP);
    timer = Math.min(timer + dt, 1 / DROPS_PER_S + MAX_STEP);
    if (tank.queue.length && timer >= 1 / DROPS_PER_S) { spawn(tank.queue.shift()); timer = 0; }
    if (tank.asleep) return false;
    advance(dt);
    return true;
  };
  /**
   * The seed as a job in fixed units of one physics substep (1/120 s), so it can be run in slices of any size under a time budget and give the
   * same pile every time: the trades the page already has fall one after another at the chute (0.1 s apart), then the pile runs to
   * rest and is trimmed to the rim. Nothing may use the tank until the job is done (it yields after each unit).
   */
  tank.seedJob = function* (list) {
    for (const t of list.slice(-tank.cap)) { spawn(t, null, true); for (let k = 0; k < SPACING; k++) { advance(H); yield; } }
    for (let s = 0; s < 14 * 120 && !tank.asleep; s++) { advance(H); yield; }
    tank.balls = tank.balls.filter((b) => !b.dying);
    for (const b of tank.balls) b.scale = 1;
    if (!tank.asleep) { for (const b of tank.balls) { b.vx = b.vy = b.vz = 0; } snapDown(); tank.asleep = true; }
    for (let k = 0; k < tank.cap && tank.balls.length && pileTop() > RIM; k++) {
      const hi = alive().reduce((m, b) => (b.y + b.r > m.y + m.r ? b : m)); tank.balls.splice(tank.balls.indexOf(hi), 1); wake();
      for (let q = 0; q < 12 * 120 && !tank.asleep; q++) { advance(H); yield; }
    }
    tank.asleep = true;
  };
  /** Run a seed job for about `ms` milliseconds (at least one unit); true when it has finished. `now` is the clock (a test hands in its own). */
  tank.seedWork = (job, ms, now = () => performance.now()) => {
    const t0 = now();
    do { if (job.next().done) return true; } while (now() - t0 < ms);
    return false;
  };
  /** The whole seed at once (a test, or a caller that can afford it). */
  tank.seed = (list) => { for (const _ of tank.seedJob(list)); };
  /** Run to rest now (reduced motion, a seed, or a ball that arrived while the shop was far away): nothing is ever shown in mid-air. */
  tank.settle = (maxSeconds = 14) => {
    for (let s = 0; s < maxSeconds * 60 && !tank.asleep; s++) advance(1 / 60);
    tank.balls = tank.balls.filter((b) => !b.dying);
    for (const b of tank.balls) { b.scale = 1; }
    if (!tank.asleep) { for (const b of tank.balls) { b.vx = b.vy = b.vz = 0; } snapDown(); tank.asleep = true; }
    for (let k = 0; k < tank.cap && tank.balls.length && pileTop() > RIM; k++) { const hi = alive().reduce((m, b) => (b.y + b.r > m.y + m.r ? b : m)); tank.balls.splice(tank.balls.indexOf(hi), 1); wake(); for (let q = 0; q < 12 * 60 && !tank.asleep; q++) advance(1 / 60); } // never above the top
    tank.asleep = true;
  };
  tank.addSettled = (t) => { spawn(t); tank.settle(); };
  return tank;
}
