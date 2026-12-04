// Sound, all synthesised in Web Audio (no files): the engine and the ground under the wheels follow the car; one-shot
// cues for hits, landings, pads, the race and a new #1; background music (music.js, the sprint sketch) whose layers follow
// the car's speed and which slows and darkens at night. Nothing exists until unlock() runs from
// a click (the browser's autoplay rule), and nothing here throws if the page has no AudioContext.
import { engineParams, surfaceGain, idleGain } from "./sound-math.js";
import { createPlayer } from "./music.js";
import { eventsFor, barsOf } from "./music-math.js";

const SOUND_KEY = "eco-sound", MUSIC_KEY = "eco-music", MIX_KEY = "eco-mix-2"; // key bumped when the defaults took Ben's first mix
const MASTER = 0.85; // Ben's mix
const read = (k, dflt) => { try { const v = localStorage.getItem(k); return v == null ? dflt : v === "on"; } catch { return dflt; } };
const write = (k, v) => { try { localStorage.setItem(k, v ? "on" : "off"); } catch {} };

/** `context`: a factory for the AudioContext (an OfflineAudioContext when a clip is being scored offline, in which case
 *  `offline` is set and the engine runs whenever it is ticked, with no resume calls and no page visibility handling). */
export function createSound({ enabled = true, context = null, offline = false } = {}) {
  let ctx = null, master = null, out = null, unlocked = false;
  // Per-layer trims (1 = as designed), for tuning by ear with the ?mix=1 panel; kept in localStorage under eco-mix
  const TRIM_KEYS = ["block", "exhaust", "chug", "whine", "wind", "road", "pops", "cues", "bed", "master"];
  const trim = Object.fromEntries(TRIM_KEYS.map((k) => [k, 1]));
  try { Object.assign(trim, Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(MIX_KEY) || "{}")).filter(([k, v]) => TRIM_KEYS.includes(k) && Number.isFinite(v)))); } catch {}
  let on = read(SOUND_KEY, true), music = read(MUSIC_KEY, true), night = false;
  let engine = null, roll = null, noiseBuf = null;
  const MUSIC_TRACK = "sprint", MUSIC_LEVEL = 0.5; // the music under the engine; its trim keeps the old key "bed" for the mix panel
  const listeners = new Set();
  const emit = () => listeners.forEach((f) => f(state()));
  const state = () => ({ on, music, ready: !!ctx });

  function noise() {
    if (noiseBuf) return noiseBuf;
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }
  const osc = (type, freq, dest) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; if (dest) o.connect(dest); o.start(); return o; };
  const gainNode = (v, dest) => { const g = ctx.createGain(); g.gain.value = v; if (dest) g.connect(dest); return g; };
  const filter = (type, freq, dest, q = 1) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; f.connect(dest); return f; };

  /** Create (or resume) the context. Call from a user gesture. */
  function unlock() {
    if (!enabled || (!context && typeof AudioContext === "undefined")) return;
    if (!ctx) {
      ctx = context ? context() : new AudioContext();
      out = ctx.createDynamicsCompressor();
      out.threshold.value = -18; out.knee.value = 12; out.ratio.value = 6; out.attack.value = 0.003; out.release.value = 0.12;
      out.connect(ctx.destination);
      master = gainNode(on ? MASTER * trim.master : 0, out);
      buildEngine();
      buildRoll();
      if (music) buildMusic();
      if (!offline) document.addEventListener("visibilitychange", () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else if (on) ctx.resume(); });
    }
    if (!offline && ctx.state === "suspended" && on) ctx.resume();
    if (!unlocked) { unlocked = true; emit(); } // once: later unlocks (every click and key) change nothing listeners care about
  }

  // ── The engine, in layers so it does not drone: the block (detuned saws and a sub through a soft clip and a
  // low-pass that opens with the throttle), an on-throttle exhaust pulse, combustion noise chopped at the firing
  // rate (lumpy at idle, smooth when revving), a gear whine and wind with speed, pitch wobble and drift, and
  // overrun pops when the throttle lifts at speed. Four virtual gears live in sound-math.
  function shaper() {
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(2.2 * x) / Math.tanh(2.2); }
    const w = ctx.createWaveShaper(); w.curve = curve; w.oversample = "2x"; return w;
  }
  function buildEngine() {
    const g = gainNode(0, master), f = filter("lowpass", 400, g, 0.9), clip = shaper(); clip.connect(f);
    const a = osc("sawtooth", 60, clip), b = osc("sawtooth", 60, clip), sub = osc("sine", 30, f);
    b.detune.value = 5;
    // Wobble (5.5 Hz, wide at idle, nearly gone at high revs) and a slow drift, both in cents on the saws
    const wob = osc("sine", 5.5, null), wobG = gainNode(12, null); wob.connect(wobG); wobG.connect(a.detune); wobG.connect(b.detune);
    const drift = osc("sine", 0.31, null), driftG = gainNode(7, null); drift.connect(driftG); driftG.connect(a.detune); driftG.connect(b.detune);
    // Exhaust pulse: a square at half the block frequency through a band-pass, heard with the throttle
    const exG = gainNode(0, master), exF = filter("bandpass", 600, exG, 1.2), ex = osc("square", 30, exF);
    // Combustion noise, amplitude-chopped at the firing rate
    const cmG = gainNode(0, master), cmF = filter("bandpass", 1400, cmG, 0.8);
    const cmSrc = ctx.createBufferSource(); cmSrc.buffer = noise(); cmSrc.loop = true; cmSrc.connect(cmF); cmSrc.start();
    const am = osc("square", 12, null), amG = gainNode(0, null); am.connect(amG); amG.connect(cmG.gain);
    // Gear whine and wind, both with road speed
    const whG = gainNode(0, master), wh = osc("sine", 500, whG);
    const wiG = gainNode(0, master), wiF = filter("bandpass", 420, wiG, 0.5);
    const wiSrc = ctx.createBufferSource(); wiSrc.buffer = noise(); wiSrc.loop = true; wiSrc.connect(wiF); wiSrc.start();
    engine = { g, f, a, b, sub, ex, exF, exG, cmG, cmF, am, amG, wh, whG, wiG, wobG, popAt: 0 };
  }
  function engineTick(now, dt, speed, throttle, boost = false) {
    const e = engineParams(speed, throttle), v = Math.min(1, Math.abs(speed) / 24), load = Math.max(0, throttle);
    if (boost) { e.exhaust = Math.max(e.exhaust, 0.07) * 1.5; e.filter += 700; }
    const k = 0.09;
    engine.a.frequency.setTargetAtTime(e.freq, now, k);
    engine.b.frequency.setTargetAtTime(e.freq, now, k);
    engine.wobG.gain.setTargetAtTime(2 + 10 * (1 - e.rpm), now, 0.2);
    engine.sub.frequency.setTargetAtTime(e.freq / 2, now, k);
    engine.f.frequency.setTargetAtTime(e.filter, now, 0.1);
    engine.g.gain.setTargetAtTime(e.gain * trim.block, now, 0.08);
    engine.ex.frequency.setTargetAtTime(e.freq / 2, now, k);
    engine.exF.frequency.setTargetAtTime(480 + e.rpm * 800, now, 0.1);
    engine.exG.gain.setTargetAtTime(e.exhaust * trim.exhaust, now, 0.08);
    // Chug: deep and slow at idle, shallow and fast when revving
    const fire = 7 + e.rpm * 38, depth = 0.85 - e.rpm * 0.72, base = 0.004 + e.rpm * 0.004 + load * 0.005; // chug 0.25
    engine.am.frequency.setTargetAtTime(fire, now, 0.1);
    engine.cmG.gain.setTargetAtTime(base * (1 - depth) * trim.chug, now, 0.08);
    engine.amG.gain.setTargetAtTime(base * depth * trim.chug, now, 0.08);
    engine.cmF.frequency.setTargetAtTime(1100 + load * 900, now, 0.1);
    engine.wh.frequency.setTargetAtTime(420 + v * 1500, now, 0.1);
    engine.whG.gain.setTargetAtTime(0.001 * v * v * trim.whine, now, 0.1); // whine 0.25
    engine.wiG.gain.setTargetAtTime(0.015 * v * v * trim.wind, now, 0.15); // wind 0.6
    // Overrun: lifting off at speed pops and crackles, a few a second, fading as the car slows
    if (throttle <= 0 && Math.abs(speed) > 7 && ctx.currentTime - engine.popAt > 0.12 && Math.random() < dt * (3 + v * 6)) {
      engine.popAt = ctx.currentTime;
      thump({ from: 70, to: 38, dur: 0.07, gain: (0.12 + v * 0.1) * trim.pops });
      burst({ dur: 0.03, freq: 1500 + Math.random() * 1500, q: 1.5, gain: 0.06 * trim.pops });
    }
  }
  // ── The ground: band-passed noise whose level follows speed and surface, with a cobble tremolo ──
  function buildRoll() {
    const g = gainNode(0, master), f = filter("bandpass", 700, g, 0.7);
    const src = ctx.createBufferSource(); src.buffer = noise(); src.loop = true; src.connect(f); src.start();
    const trem = gainNode(1, g); // unused path kept simple: tremolo is applied to g.gain in tick
    roll = { g, f, src, trem, phase: 0 };
  }
  // ── The music: the sprint sketch (music-math.js) played live by music.js, scheduled a third of a second ahead on a
  // timer so it carries on while a sheet is open. Its layers follow the car's speed (tick); at night it is rebuilt
  // slower and darker. Not in offline renders: a clip scores its own music.
  let musicNode = null; // { player, g, events, loopBeats, cursor, nextT, level, timer }
  let idleFor = 0; // seconds the car has sat still (the music eases to half after 3 s; Ben, 2 Nov)
  function buildMusic() {
    if (!ctx || offline || musicNode) return;
    const g = gainNode(0, master);
    const player = createPlayer(ctx, g, MUSIC_TRACK, { night });
    const events = eventsFor(MUSIC_TRACK, 1), loopBeats = barsOf(MUSIC_TRACK) * 4;
    const m = { player, g, events, loopBeats, cursor: 0, nextT: ctx.currentTime + 0.1, level: 0.15, timer: 0 };
    player.setIntensity(0.15, ctx.currentTime, 0.001);
    const pump = () => {
      if (musicNode !== m) return;
      if (m.nextT < ctx.currentTime - 0.1) m.nextT = ctx.currentTime + 0.05; // the tab was asleep: carry on from here, no catch-up burst
      const horizon = ctx.currentTime + 0.35;
      while (m.nextT < horizon) { const beat = m.cursor % loopBeats; player.schedule(events, m.nextT - beat * player.spb, beat, beat + 1); m.cursor++; m.nextT += player.spb; }
    };
    pump();
    m.timer = setInterval(pump, 80);
    g.gain.setTargetAtTime(musicLevel(), ctx.currentTime, 1.0);
    musicNode = m;
  }
  function dropMusic(fade = 0.8) {
    const m = musicNode;
    if (!m) return;
    musicNode = null;
    clearInterval(m.timer);
    m.g.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
    setTimeout(() => { try { m.g.disconnect(); } catch {} }, fade * 1000 + 600);
  }

  /** Every frame: the car's speed (m/s), throttle (-1..1), and the surface under it ('dirt' | 'grass' | 'cobble' | 'air'). */
  function tick(dt, { speed = 0, throttle = 0, surface = "dirt", boost = false } = {}) {
    if (!live()) return;
    const now = ctx.currentTime;
    engineOff = false;
    engineTick(now, dt, speed, throttle, boost);
    roll.phase += dt * (surface === "cobble" ? 22 : surface === "water" ? 6 : 0);
    const trem = surface === "cobble" ? 0.6 + 0.4 * Math.max(0, Math.sin(roll.phase)) : surface === "water" ? 0.75 + 0.25 * Math.sin(roll.phase) : 1; // cobbles rattle, water sloshes
    roll.g.gain.setTargetAtTime(surfaceGain(surface, speed) * trem * trim.road, now, 0.05);
    roll.f.frequency.setTargetAtTime(surface === "grass" ? 520 : surface === "cobble" ? 1100 : surface === "water" ? 420 : surface === "tarmac" ? 300 : 760, now, 0.1);
    idleFor = Math.abs(speed) > 0.3 || throttle > 0 ? 0 : idleFor + dt;
    if (musicNode) {
      const want = Math.max(0.15, Math.min(1, Math.abs(speed) / 22));
      musicNode.level += (want - musicNode.level) * 0.06;
      musicNode.player.setIntensity(musicNode.level, now, 0.4);
      musicNode.g.gain.setTargetAtTime(musicLevel() * idleGain(idleFor), now, 0.3); // sits at half after 3 s still; back up over about a second when moving
    }
  }

  /** A sheet is open and the game is paused: switch the engine and the road off and let the music settle (it plays on). tick() brings
   * them back when the game resumes. */
  let engineOff = false;
  function pauseEngine() {
    if (!ctx || !engine || engineOff) return;
    engineOff = true;
    const now = ctx.currentTime;
    for (const g of [engine.g, engine.exG, engine.cmG, engine.amG, engine.whG, engine.wiG, roll.g]) g.gain.setTargetAtTime(0, now, 0.12);
    engine.a.frequency.setTargetAtTime(48, now, 0.25); // the revs die away
    engine.b.frequency.setTargetAtTime(48, now, 0.25);
    if (musicNode) { musicNode.level = 0.15; musicNode.player.setIntensity(0.15, now, 1.5); }
  }

  // ── One-shots ──
  function burst({ at = 0, dur = 0.12, freq = 1200, q = 0.8, gain = 0.3 } = {}) {
    const t = ctx.currentTime + at;
    const g = gainNode(0, master), f = filter("bandpass", freq, g, q);
    const src = ctx.createBufferSource(); src.buffer = noise(); src.connect(f);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.start(t); src.stop(t + dur + 0.02);
  }
  function thump({ at = 0, from = 90, to = 40, dur = 0.16, gain = 0.5, type = "sine" } = {}) {
    const t = ctx.currentTime + at;
    const g = gainNode(0, master), o = osc(type, from, g);
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.stop(t + dur + 0.02);
  }
  function note(freq, { at = 0, dur = 0.25, gain = 0.12, type = "sine" } = {}) {
    const t = ctx.currentTime + at;
    const g = gainNode(0, master), o = osc(type, freq, g);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.stop(t + dur + 0.02);
  }
  const live = () => !!ctx && on && (offline || ctx.state === "running");
  // One-shots called from the cues below are trimmed by `cues`; the overrun pops carry their own trim
  const CUES = 0.5; // Ben's mix: cues at half the first cut
  const cueBurst = (o) => burst({ ...o, gain: (o.gain ?? 0.3) * CUES * trim.cues });
  const cueThump = (o) => thump({ ...o, gain: (o.gain ?? 0.5) * CUES * trim.cues });
  const cueNote = (f, o = {}) => note(f, { ...o, gain: (o.gain ?? 0.12) * CUES * trim.cues });
  const cues = {
    /** kind 'crate' | 'bale' | 'cone', strength 0..1 (closing speed over the top speed) */
    hit(kind, strength = 0.5) {
      if (!live()) return;
      const s = Math.min(1, Math.max(0.15, strength));
      if (kind === "crate") { cueBurst({ dur: 0.14, freq: 900, q: 0.6, gain: 0.35 * s }); cueThump({ from: 110, to: 45, dur: 0.18, gain: 0.5 * s }); }
      else if (kind === "bale") { cueBurst({ dur: 0.2, freq: 380, q: 0.5, gain: 0.3 * s }); cueThump({ from: 70, to: 35, dur: 0.22, gain: 0.35 * s }); }
      else { cueBurst({ dur: 0.06, freq: 2400, q: 1.2, gain: 0.25 * s }); cueThump({ from: 420, to: 180, dur: 0.05, gain: 0.12 * s, type: "square" }); }
    },
    /** Into the river: a wet slap, a hiss of spray and a low thump; strength 0..1 from the entry speed */
    splash(strength = 0.5) {
      if (!live()) return;
      const s = Math.min(1, Math.max(0.2, strength));
      cueBurst({ dur: 0.3, freq: 650, q: 0.5, gain: 0.4 * s });
      cueBurst({ at: 0.06, dur: 0.12, freq: 1400, q: 0.8, gain: 0.15 * s });
      cueThump({ from: 90, to: 50, dur: 0.15, gain: 0.2 * s });
    },
    land(strength = 0.5) { if (!live()) return; const s = Math.min(1, strength); cueThump({ from: 80, to: 32, dur: 0.2, gain: 0.45 * s }); cueBurst({ dur: 0.1, freq: 500, q: 0.5, gain: 0.15 * s }); },
    chime() { if (!live()) return; cueNote(659.25, { dur: 0.3, gain: 0.1 }); cueNote(987.77, { at: 0.12, dur: 0.4, gain: 0.08 }); },
    blip() { if (!live()) return; cueNote(880, { dur: 0.09, gain: 0.1, type: "triangle" }); },
    lapStart() { if (!live()) return; cueNote(660, { dur: 0.1, gain: 0.1, type: "triangle" }); cueNote(880, { at: 0.11, dur: 0.16, gain: 0.1, type: "triangle" }); },
    lapFinish() { if (!live()) return; [660, 880, 1320].forEach((f, i) => cueNote(f, { at: i * 0.1, dur: 0.18, gain: 0.1, type: "triangle" })); },
    /** n: 3, 2, 1 beep the same; 0 is Go */
    countdown(n) { if (!live()) return; n > 0 ? cueNote(660, { dur: 0.12, gain: 0.14, type: "square" }) : cueNote(990, { dur: 0.45, gain: 0.14, type: "square" }); },
    /** A clean jump landed: a rising whoosh and a swell */
    boost() {
      if (!live()) return;
      const t = ctx.currentTime, g = gainNode(0, master), f = filter("bandpass", 260, g, 0.9);
      const src = ctx.createBufferSource(); src.buffer = noise(); src.connect(f);
      f.frequency.setValueAtTime(260, t); f.frequency.exponentialRampToValueAtTime(2600, t + 0.45);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.28 * CUES * trim.cues, t + 0.08); g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      src.start(t); src.stop(t + 0.65);
      const o = osc("sine", 170, null), og = gainNode(0, master); o.connect(og);
      o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(360, t + 0.4);
      og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.1 * CUES * trim.cues, t + 0.1); og.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      o.stop(t + 0.55);
    },
    /** A 1001x win on a board in the Fill Yard: two bright notes; strength 0..1 */
    degenWin(strength = 1) { if (!live()) return; const s = Math.min(1, Math.max(0, strength)); cueNote(1046.5, { dur: 0.22, gain: 0.09 * s, type: "triangle" }); cueNote(1568, { at: 0.1, dur: 0.3, gain: 0.09 * s, type: "triangle" }); },
    /** A 1001x liquidation: a low thud with a dull knock */
    degenLiq(strength = 1) { if (!live()) return; const s = Math.min(1, Math.max(0, strength)); cueThump({ from: 70, to: 30, dur: 0.35, gain: 0.5 * s }); cueBurst({ dur: 0.12, freq: 220, q: 0.6, gain: 0.15 * s }); },
    clunk() { if (!live()) return; cueThump({ from: 140, to: 70, dur: 0.09, gain: 0.22, type: "square" }); cueBurst({ dur: 0.05, freq: 1800, q: 1, gain: 0.08 }); },
    /** A new #1: a short fanfare, then pops and crackle as the rockets go up and burst */
    fanfare() {
      if (!live()) return;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => cueNote(f, { at: i * 0.11, dur: 0.5, gain: 0.11, type: "triangle" }));
      cueNote(1046.5, { at: 0.6, dur: 1.1, gain: 0.08, type: "triangle" }); cueNote(1318.5, { at: 0.6, dur: 1.1, gain: 0.06, type: "triangle" });
      const delays = [1.4, 1.95, 2.35, 2.9, 3.35, 4.0];
      for (const d of delays) {
        cueBurst({ at: d, dur: 0.25, freq: 300, q: 0.4, gain: 0.35 }); cueThump({ at: d, from: 120, to: 40, dur: 0.3, gain: 0.3 });
        for (let k = 0; k < 7; k++) cueBurst({ at: d + 0.1 + Math.random() * 0.9, dur: 0.03, freq: 2500 + Math.random() * 2500, q: 2, gain: 0.08 });
      }
    },
  };

  function setOn(v) {
    on = !!v; write(SOUND_KEY, on);
    if (ctx) { if (on && !offline && ctx.state === "suspended") ctx.resume(); master.gain.setTargetAtTime(on ? MASTER * trim.master : 0, ctx.currentTime, 0.05); }
    emit();
  }
  /** The master eases to `share` of its level (0 silent, 1 as set) on a straight ramp over `seconds`, from wherever it is now:
   * out over the portal's flight, so the page change never tears the context down mid-waveform, and back in over the landing
   * (plan 5 amendment 4). Returns the seconds it scheduled: 0, a no-op, with no context yet or with sound off. The Sound
   * preference is never written. */
  function fade(share, seconds) {
    if (!ctx || !on) return 0;
    const t = ctx.currentTime, g = master.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(MASTER * trim.master * share, t + seconds);
    return seconds;
  }
  function setMusic(v) {
    music = !!v; write(MUSIC_KEY, music);
    if (ctx) { if (music) buildMusic(); else dropMusic(); if (musicNode) musicNode.g.gain.setTargetAtTime(musicLevel(), ctx.currentTime, 0.8); }
    emit();
  }
  /** The music steps aside (an arcade game has its own) without changing the saved Music preference. */
  let ducked = false;
  const musicLevel = () => (music && !ducked ? MUSIC_LEVEL * trim.bed : 0);
  function duck(v) {
    ducked = !!v;
    if (musicNode) musicNode.g.gain.setTargetAtTime(musicLevel(), ctx.currentTime, 0.8);
  }
  const setTrim = (k, v) => { if (!(k in trim)) return; trim[k] = Math.max(0, Math.min(3, Number(v) || 0)); try { localStorage.setItem(MIX_KEY, JSON.stringify(trim)); } catch {} if (k === "master" && ctx && on) master.gain.setTargetAtTime(MASTER * trim.master, ctx.currentTime, 0.05); if (k === "bed" && musicNode) musicNode.g.gain.setTargetAtTime(musicLevel(), ctx.currentTime, 0.3); };
  return { unlock, tick, pauseEngine, state, setOn, setMusic, fade, duck, trims: () => ({ ...trim }), setTrim, TRIM_KEYS, setNight: (v) => { if (night === !!v) return; night = !!v; if (musicNode) { dropMusic(); buildMusic(); } } /* night: a different tempo and tone, so rebuilt with a short crossfade */, onChange: (f) => listeners.add(f), ...cues };
}
