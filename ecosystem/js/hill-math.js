// A track's hillside (Lagoon v3, 17 Dec 2026), free of three.js so node can test it.
// A track with a `profile` ([s, metres] knots, cosine-eased) rises along its road. The ground around it is one continuous
// slope: a grid solved as a soap film (Laplace's equation) held at the profile's height on the road and its shoulder, at
// 0 beyond the fade and over water. Two pieces of road at different heights therefore meet in one hillside, never a step
// where the nearest piece changes, and the slope between them is as gentle as the gap allows. The grid is solved coarse
// to fine (4, 2, then 1 cell) so it builds in a few milliseconds; lift() samples it bilinearly.

const ease = (a, b, f) => a + (b - a) * (1 - Math.cos(f * Math.PI)) / 2;

/** The profile's height at `s` along a lap of length `len`: cosine-eased between knots, the wrap eased from the last knot
 * round to the first. Knots are [s, h], sorted by s; a knot past the lap's end only shapes the wrap. */
export function profileAt(profile, s, len) {
  const K = profile;
  if (!K?.length) return 0;
  s = ((s % len) + len) % len;
  for (let i = 0; i < K.length - 1; i++) {
    const [sa, ha] = K[i], [sb, hb] = K[i + 1];
    if (s >= sa && s <= sb) return sb > sa ? ease(ha, hb, (s - sa) / (sb - sa)) : hb;
  }
  const [sl, hl] = K[K.length - 1], [s0, h0] = K[0], span = s0 + len - sl;
  if (span <= 0) return hl;
  const u = s < s0 ? s + len : s;
  return ease(hl, h0, Math.min(1, Math.max(0, (u - sl) / span)));
}

const SHOULDER = 1.5; // metres past the road's edge + 3 held at the profile, so a point on the road samples only held cells
const LEVELS = [[4, 300], [2, 120], [1, 80]]; // cell multiples and their relaxation sweeps, coarse to fine
const OMEGA = 1.85; // over-relaxation
const OPEN = 8; // metres: past reach, a strip narrower than twice this between two fades is not held at 0 (openCountry)
const TAU = 0.25; // metres: the held cells' soft nearest (see the second stamp)
const APART = 6; // metres: a shoulder is held only where no other piece of the road comes within keep + this (see `other`)
const PIECE = 21; // metres along the lap: samples further than this from a cell's nearest one are another piece of the road

/**
 * The hillside of a profiled track.
 * pts: the placed centreline, sampled every metre from s = 0 (world x, z); len: the lap; half: the road's half width;
 * fade: metres past the road's edge + 3 over which the hill comes down to the ground; cell: the grid's spacing;
 * water: tests (x, z) → true over water, where the lift is 0.
 * Returns lift(x, z) (0 outside the grid), the grid's bounds [x0, z0, x1, z1] and its cell count.
 */
export function buildHill({ pts, len, half, profile, fade = 22, cell = 1, water = [] }) {
  const n = pts.length, band = half + 3, keep = band + SHOULDER, reach = band + fade - SHOULDER;
  const hs = pts.map((_, i) => profileAt(profile, (i * len) / n, len));
  const wet = (x, z) => water.some((w) => w(x, z));
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  const margin = reach + OPEN + LEVELS[0][0] * cell;
  x0 -= margin; z0 -= margin; x1 += margin; z1 += margin;

  let prev = null; // the coarser level's solution, to start the next from
  for (const [mult, sweeps] of LEVELS) {
    const cs = mult * cell, nx = Math.ceil((x1 - x0) / cs) + 1, nz = Math.ceil((z1 - z0) / cs) + 1;
    const dist = new Float64Array(nx * nz).fill(Infinity), near = new Int32Array(nx * nz);
    const r = Math.ceil((reach + OPEN + cs) / cs); // far enough that a cell OPEN past reach is measured, not left at Infinity
    for (let i = 0; i < n; i++) { // stamp each sample's distance onto the cells within reach
      const [px, pz] = pts[i], ci = Math.round((px - x0) / cs), cj = Math.round((pz - z0) / cs);
      for (let a = Math.max(0, ci - r); a <= Math.min(nx - 1, ci + r); a++) for (let b = Math.max(0, cj - r); b <= Math.min(nz - 1, cj + r); b++) {
        const k = a * nz + b, dx = x0 + a * cs - px, dz = z0 + b * cs - pz, d2 = dx * dx + dz * dz;
        if (d2 < dist[k]) { dist[k] = d2; near[k] = i; }
      }
    }
    for (let k = 0; k < dist.length; k++) dist[k] = Math.sqrt(dist[k]); // stamped squared, kept as metres
    // A held cell takes a soft average of the samples nearest it (weights fall by e every TAU metres past the nearest), not
    // the single nearest: near the centre of a tight corner every sample of the arc is about as near, and the nearest one
    // jumps from one end of the arc to the other. Along a straight the average spans about 2 m, so it is the profile.
    const sumW = new Float64Array(nx * nz), sumH = new Float64Array(nx * nz), rk = Math.ceil((keep + cs) / cs);
    for (let i = 0; i < n; i++) {
      const [px, pz] = pts[i], ci = Math.round((px - x0) / cs), cj = Math.round((pz - z0) / cs);
      for (let a = Math.max(0, ci - rk); a <= Math.min(nx - 1, ci + rk); a++) for (let b = Math.max(0, cj - rk); b <= Math.min(nz - 1, cj + rk); b++) {
        const k = a * nz + b;
        if (dist[k] > keep) continue;
        const dx = x0 + a * cs - px, dz = z0 + b * cs - pz, e = Math.sqrt(dx * dx + dz * dz) - dist[k];
        if (e > 8 * TAU) continue;
        const w = Math.exp(-e / TAU);
        sumW[k] += w; sumH[k] += w * hs[i];
      }
    }
    // The distance from each shoulder cell (past the road and a metre) to another piece of the road: a sample more than PIECE m
    // along the lap from the cell's nearest one. Where it is under keep + APART the shoulder is left free, not held: two
    // pieces of road close together at different heights (the Lagoon v3's T8 legs, 21 m apart at 3.5 and 1 m) then meet in one
    // slope between their verges, where held shoulders met in a step (17 Dec: 0.85 m in 0.5 m).
    const verge = half + 1, other = new Float64Array(nx * nz).fill(Infinity), ro = Math.ceil((keep + APART + cs) / cs);
    for (let i = 0; i < n; i++) {
      const [px, pz] = pts[i], ci = Math.round((px - x0) / cs), cj = Math.round((pz - z0) / cs);
      for (let a = Math.max(0, ci - ro); a <= Math.min(nx - 1, ci + ro); a++) for (let b = Math.max(0, cj - ro); b <= Math.min(nz - 1, cj + ro); b++) {
        const k = a * nz + b;
        if (dist[k] <= verge || dist[k] > keep) continue;
        const g = Math.abs(i - near[k]);
        if (Math.min(g, n - g) * (len / n) <= PIECE) continue;
        const dx = x0 + a * cs - px, dz = z0 + b * cs - pz, d2 = dx * dx + dz * dz;
        if (d2 < other[k]) other[k] = d2;
      }
    }
    const lone = (keep + APART) ** 2;
    // Past reach the ground is held at 0 only in open country: within OPEN of a cell at least OPEN past reach (a
    // morphological opening of the past-reach cells). A strip narrower than 2 × OPEN between two hills' fades stays free,
    // so the two slopes join over it; held at 0 it would be a thin line the soap film bunches against, a ditch with a steep
    // wall (17 Dec: 91% between the summit and the Climb).
    const open = openCountry(dist, nx, nz, cs, reach);
    // water probed once per cell, and only within reach of the road (a cell past reach is 0 anyway)
    let wetC = null;
    if (water.length) {
      wetC = new Uint8Array(nx * nz);
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) { const k = a * nz + b; if (dist[k] < reach + cs && wet(x0 + a * cs, z0 + b * cs)) wetC[k] = 1; }
    }
    const val = new Float64Array(nx * nz), free = new Uint8Array(nx * nz);
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
      const k = a * nz + b, x = x0 + a * cs, z = z0 + b * cs, d = dist[k];
      // a cell touching water (it or any of its eight neighbours wet) is held at 0, so the shore's slope ends at the water
      let w = false;
      if (wetC) for (let p = -1; p <= 1 && !w; p++) for (let q = -1; q <= 1 && !w; q++) { const a2 = a + p, b2 = b + q; w = a2 >= 0 && b2 >= 0 && a2 < nx && b2 < nz && wetC[a2 * nz + b2] === 1; }
      if (w || (d >= reach && open[k])) val[k] = 0;
      else if (d <= verge || (d <= keep && other[k] >= lone)) val[k] = sumH[k] / sumW[k];
      else {
        free[k] = 1;
        val[k] = prev ? prev(x, z) : hs[near[k]] * Math.min(1, Math.max(0, 1 - (d - keep) / (reach - keep)));
      }
    }
    for (let it = 0; it < sweeps; it++) {
      let moved = 0;
      for (let a = 1; a < nx - 1; a++) for (let b = 1; b < nz - 1; b++) {
        const k = a * nz + b;
        if (!free[k]) continue;
        const dv = OMEGA * ((val[k - nz] + val[k + nz] + val[k - 1] + val[k + 1]) / 4 - val[k]);
        val[k] += dv; moved = Math.max(moved, Math.abs(dv));
      }
      if (moved < 1e-5) break;
    }
    prev = sampler(val, nx, nz, x0, z0, cs);
    if (mult === 1) {
      const sample = prev;
      const lift = (x, z) => (x <= x0 || z <= z0 || x >= x1 || z >= z1 || (water.length && wet(x, z)) ? 0 : sample(x, z));
      return { lift, bounds: [x0, z0, x1, z1], cells: nx * nz };
    }
  }
}

/** Cells held at 0 as open country: within OPEN m (+ 2 cells) of a cell at least OPEN m past reach (two chamfer passes). */
function openCountry(dist, nx, nz, cs, reach) {
  const far = new Float64Array(nx * nz), D = cs, Q = cs * Math.SQRT2;
  for (let k = 0; k < far.length; k++) far[k] = dist[k] >= reach + OPEN ? 0 : Infinity;
  for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) { // forward pass
    const k = a * nz + b;
    if (a > 0) { far[k] = Math.min(far[k], far[k - nz] + D); if (b > 0) far[k] = Math.min(far[k], far[k - nz - 1] + Q); if (b < nz - 1) far[k] = Math.min(far[k], far[k - nz + 1] + Q); }
    if (b > 0) far[k] = Math.min(far[k], far[k - 1] + D);
  }
  for (let a = nx - 1; a >= 0; a--) for (let b = nz - 1; b >= 0; b--) { // backward pass
    const k = a * nz + b;
    if (a < nx - 1) { far[k] = Math.min(far[k], far[k + nz] + D); if (b < nz - 1) far[k] = Math.min(far[k], far[k + nz + 1] + Q); if (b > 0) far[k] = Math.min(far[k], far[k + nz - 1] + Q); }
    if (b < nz - 1) far[k] = Math.min(far[k], far[k + 1] + D);
  }
  const open = new Uint8Array(nx * nz);
  for (let k = 0; k < far.length; k++) open[k] = far[k] <= OPEN + 2 * cs ? 1 : 0; // + 2 cells: the chamfer's octagon overestimates diagonals
  return open;
}

/** Bilinear sampling of a solved grid; 0 outside it. */
function sampler(val, nx, nz, x0, z0, cs) {
  return (x, z) => {
    const u = (x - x0) / cs, v = (z - z0) / cs, a = Math.floor(u), b = Math.floor(v);
    if (a < 0 || b < 0 || a >= nx - 1 || b >= nz - 1) return 0;
    const fu = u - a, fv = v - b, k = a * nz + b;
    return (val[k] * (1 - fu) + val[k + nz] * fu) * (1 - fv) + (val[k + 1] * (1 - fu) + val[k + nz + 1] * fu) * fv;
  };
}
