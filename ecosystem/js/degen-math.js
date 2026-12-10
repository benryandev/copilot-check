// The 1001x boards in the Fill Yard (degen.js): the pure parts, no DOM and no three.js. Strike's 1001x mode ("Degen" in its
// app) streams every trade anonymously on its public price socket (flow.js subscribes); these turn a message into what a
// board shows, worded as Strike's own app words it, pace the headlines so a burst never strobes, keep the smoothed price
// window, place the four boards on the yard's far rim and set how often they redraw. Unit tests: qa/degen-unit.mjs.

// The four boards' markets, left to right: the most used by 24-hour volume on 10 Dec 2026, when Strike switched ADA off (Ben,
// 11 Dec). A market Strike disables, halts or drops hands its board to the first live backup (pickMarkets).
export const DEGEN_SYMBOLS = ["BTC-USD", "ETH-USD", "SOL-USD", "ZEC-USD"];
export const DEGEN_BACKUPS = ["XAU-USD", "NVDA-USD", "XAG-USD", "WTI-USD"];
export const DEGEN_LEV_FALLBACK = { BTC: 1001, ETH: 1001, SOL: 1001, ZEC: 500, XAU: 1001, NVDA: 500, XAG: 1001, WTI: 1001 }; // /v2/degen/markets leverages, 10 Dec 2026
const DEGEN_ALL = [...DEGEN_SYMBOLS, ...DEGEN_BACKUPS];

/** The boards' markets from Strike's /v2/degen/markets list: each default that is listed, enabled and not halted keeps its
 * slot; any other slot takes the first live backup not already shown. No list (a failed fetch) keeps the defaults, and a slot
 * with no live backup left keeps its own market. */
export function pickMarkets(markets, wanted = DEGEN_SYMBOLS, backups = DEGEN_BACKUPS) {
  if (!Array.isArray(markets) || !markets.length) return [...wanted];
  const live = new Set(markets.filter((m) => m && m.enabled === true && m.halted !== true).map((m) => m.symbol));
  const spare = backups.filter((s) => live.has(s) && !wanted.includes(s));
  return wanted.map((s) => (live.has(s) ? s : spare.shift() ?? s));
}
// Strike's Degen screen: a near-black ground, its mint line, a red for losses, confetti in mint, white and orange
export const COLOURS = { bg: "#0b0d10", grid: "#1c2026", line: "#4ef0b0", red: "#f0445c", text: "#e5e7eb", sub: "#9ca3af", orange: "#f59e0b", white: "#ffffff" };

const num = (v) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
const SIDES = { long: "Long", short: "Short" };

/** A degenActivity message → what it means for a board, or null when it is not one to show (an open that was never
 * filled and was refunded, a market not on the boards, anything malformed). */
export function classify(ev) {
  if (!ev || typeof ev !== "object" || ev.e !== "degenActivity" || !DEGEN_ALL.includes(ev.s)) return null; // which board shows it is degen.js's
  const side = SIDES[ev.side], margin = num(ev.margin), lev = ev.lev;
  if (!side || (ev.k !== "open" && ev.k !== "close") || typeof lev !== "number" || !Number.isFinite(lev) || !(margin > 0)) return null;
  const base = { sym: ev.s.split("-")[0], side, lev, size: margin * lev, t: Number(ev.E) || 0 };
  if (ev.k === "open") return { kind: "open", ...base, pnl: null };
  const reason = String(ev.reason ?? "");
  if (reason.startsWith("rejected_")) return null;
  const pnl = num(ev.pnl);
  if (!Number.isFinite(pnl)) return null;
  const kind = reason === "liquidation" ? "liq" : reason === "profit_cap" ? "max" : pnl > 0 ? "win" : "quiet";
  return { kind, ...base, pnl };
}

export const money = (n) => `$${Math.round(n).toLocaleString("en-US")}`;
export const signed = (n) => `${n >= 0 ? "+" : "−"}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The pill line, as Strike's app writes it under the market name. */
export function pillText(e) {
  if (e.kind === "open") return `${e.side} ${money(e.size)} · ${e.lev}x`;
  return `${e.kind === "liq" ? "Liquidated" : "Closed"} ${money(e.size)} ${e.side} · ${e.lev}x · ${signed(e.pnl)}`;
}

const MS = { open: 1200, win: 2200, max: 3200, liq: 2400 };
/** The big moment on the board for an event, or null (a losing close the trader chose is only a dot ripple). */
export function headline(e) {
  if (!e || !MS[e.kind]) return null;
  if (e.kind === "open") {
    const scale = Math.min(1.3, Math.max(0.7, 0.7 + 0.15 * Math.log10(e.size / 1000)));
    return { big: money(e.size), small: `${e.lev}x ${e.side}`, tone: e.side === "Long" ? "green" : "red", ms: MS.open, scale };
  }
  if (e.kind === "liq") return { big: signed(e.pnl), small: "Liquidated", tone: "red", ms: MS.liq, scale: 1 };
  return { big: signed(e.pnl), small: e.kind === "max" ? "Max profit" : "Closed", tone: "green", ms: MS[e.kind], scale: 1 };
}

const STALE_MS = 10_000; // a moment that waited longer than this is skipped, not replayed late
/** One headline at a time per board. Full at `cap`: the oldest open goes first, so a burst of opens never pushes out a
 * win or a liquidation. */
export function createPacer({ cap = 4 } = {}) {
  const queue = [];
  let playing = null;
  return {
    push(e, now) {
      const h = headline(e);
      if (!h) return;
      if (queue.length >= cap) {
        const i = queue.findIndex((q) => q.e.kind === "open");
        queue.splice(i >= 0 ? i : 0, 1);
      }
      queue.push({ e, h, at: now });
    },
    current(now) {
      if (playing && now < playing.start + playing.h.ms) return playing;
      playing = null;
      while (queue.length) {
        const q = queue.shift();
        if (now - q.at > STALE_MS) continue;
        playing = { e: q.e, h: q.h, start: now };
        return playing;
      }
      return null;
    },
    size: () => queue.length,
  };
}

const GAP_MS = 30_000; // a hole longer than the window (a hidden tab, a dropped socket) restarts the line rather than bridging it
/** The ticks to draw: within the window, plus the last price before it as an anchor so a quiet market holds its line
 * (Strike sent ADA's index only when it changed, up to 8.5 s apart, 4 Dec 2026), and only after the last gap longer
 * than the window. */
export function trimTicks(ticks, now, windowMs = 30_000) {
  const start = now - windowMs;
  let first = ticks.findIndex((k) => k.t >= start);
  if (first < 0) first = ticks.length;
  const anchor = first > 0 ? ticks[first - 1] : null, next = ticks[first];
  const kept = (anchor && (!next || next.t - anchor.t <= GAP_MS) ? [anchor] : []).concat(ticks.slice(first));
  for (let i = kept.length - 1; i > 0; i--) if (kept[i].t - kept[i - 1].t > GAP_MS) return kept.slice(i);
  return kept;
}

/** The line holds each price flat until just before the next one, as Strike's chart steps, rather than curving across a
 * quiet spell. */
export function withHolds(ticks, holdMs = 300) {
  const out = [];
  for (let i = 0; i < ticks.length; i++) {
    if (i > 0 && ticks[i].t - ticks[i - 1].t > holdMs * 2) out.push({ t: ticks[i].t - holdMs, p: ticks[i - 1].p });
    out.push(ticks[i]);
  }
  return out;
}

/** The price at time t, straight between the two ticks around it; the first or last price outside them; null with none. */
export function sampleAt(ticks, t) {
  if (!ticks.length) return null;
  if (t <= ticks[0].t) return ticks[0].p;
  for (let i = 1; i < ticks.length; i++) {
    const a = ticks[i - 1], b = ticks[i];
    if (t <= b.t) return b.t === a.t ? b.p : a.p + ((b.p - a.p) * (t - a.t)) / (b.t - a.t);
  }
  return ticks.at(-1).p;
}

/** The vertical range, eased toward the window's own: padded 15% each side, never narrower than 0.02% of the price, so a
 * flat minute does not magnify noise and a jump does not snap the axis. */
export function easeRange(prev, ticks, now, dt) {
  if (!ticks.length) return prev ?? { lo: 0, hi: 1 };
  let lo = Infinity, hi = -Infinity;
  for (const k of ticks) { if (k.p < lo) lo = k.p; if (k.p > hi) hi = k.p; }
  const mid = (lo + hi) / 2, minSpan = mid * 0.0002;
  if (hi - lo < minSpan) { lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
  const pad = (hi - lo) * 0.15, target = { lo: lo - pad, hi: hi + pad };
  if (!prev) return target;
  const k = 1 - Math.exp(-dt * 4);
  return { lo: prev.lo + (target.lo - prev.lo) * k, hi: prev.hi + (target.hi - prev.hi) * k };
}

// The Fill Yard (its centre and radius in content.js) and the arc on its far rim, opposite the gate: angles of atan2(dz, dx) in degrees
const YARD = [-40, -98], ARC_R = 20.5;
const ARC = [-160, -133.33, -106.67, -80]; // the four slots, left to right as seen from the gate
/** The four boards' centres and their yaw (three.js rotation.y) with local +z facing the yard's centre, one per market in slot order. */
export function boardPoses(symbols = DEGEN_SYMBOLS) {
  return ARC.map((deg, i) => {
    const sym = symbols[i].split("-")[0];
    const a = (deg * Math.PI) / 180, x = YARD[0] + ARC_R * Math.cos(a), z = YARD[1] + ARC_R * Math.sin(a);
    return { sym, x, z, yaw: Math.atan2(YARD[0] - x, YARD[1] - z) };
  });
}
// The 1001x pad's stop sits at the arc's middle, facing the centre
export const STOP_POSE = { pos: [-50.25, -115.75], face: [-40, -98] };

/** Frames between redraws by tier when the car is near (under 60 m from the yard's centre); -0.5 for every half second by
 * the clock between 60 and 160 m; Infinity (keep the last frame) beyond. */
export function redrawEvery(tierName, distance) {
  if (distance > 160) return Infinity;
  if (distance >= 60) return -0.5;
  return { high: 1, medium: 1, phone: 2, low: 4 }[tierName] ?? 2;
}

/** The 24-hour 1001x volume across the markets (degenTicker q), as data.js formats dollars; null with none. */
export function volumeText(tickers) {
  const vals = Object.values(tickers || {}).filter(Number.isFinite);
  if (!vals.length) return null;
  const n = vals.reduce((s, v) => s + v, 0);
  return n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}K` : `$${n.toFixed(0)}`;
}
