// A raceway, the build: start/finish gantry, checkpoint flags (seen, not solid), tyre walls on the outside of the tight
// corners, the top 10 board, and a sponsor's crates, cones and bales to knock about. The hub builds one per track, each into
// its own group (buildRaceway(parent, track, gates)); every piece is placed from the track it is given, never the one active
// for racing. The timing lives in race.js; the track itself is a road in content.js.

import * as THREE from "../vendor/three.module.min.js";
import { trackDef, terrainHeight, districts, decalOffset } from "./terrain.js";
import { boardHeader, brandFor } from "./sponsor-math.js";
import { wallSpots, trackBoxes } from "./walls-math.js";
import { checkpointFlags, FLAG_W, FLAG_H, FLAG_BASE } from "./flags-math.js";
import { MARKER, markerPos, drapedRing, drapedDisc } from "./focus-math.js";
import { yawOf, propSpots, boardSpot, BOARD_LIFT, GANTRY_TOP } from "./raceway-math.js";
import { BOARD_CLOSED_NOTE } from "./track-math.js";
import { markKeep } from "./freeze.js";
import {
  M, accent, box, cyl, mesh, canvasTexture, colliders, redraws, addCollider, addProp, orientedBox, tintedBasic, makeLabel,
  drawLogo, realfiLogo,
} from "./build.js";

export { boardHeader } from "./sponsor-math.js";

// Lorenzo's mark (img/lorenzo-logo.svg, white, from its brand kit) for Circuito Enzo's banner and board, loaded like RealFi's;
// a failed load leaves the track's name in its place
// Fetched only once a track that wears it is built (a world without one never asks for the file), and each track's banner and
// board redraw on their own logo's promise, so the Raceway's never wait on Lorenzo's
const lorenzoImg = new Image();
let lorenzoLogo = null;
function lorenzoReady() {
  if (!lorenzoLogo) {
    lorenzoLogo = new Promise((res) => {
      lorenzoImg.onload = () => res(lorenzoImg);
      lorenzoImg.onerror = () => { console.warn("[eco] Lorenzo logo didn't load"); res(null); };
    });
    lorenzoImg.src = "/ecosystem/img/lorenzo-logo.svg";
  }
  return lorenzoLogo;
}
/** The promise a track's banner and board redraw on: its own sponsor's logo. */
const logoReady = (track) => (track?.sponsor?.logo === "lorenzo" ? lorenzoReady() : realfiLogo);
function drawLorenzo(ctx, x, y, w, h) {
  if (!lorenzoImg.complete || !lorenzoImg.naturalWidth) return false;
  const k = Math.min(w / 194, h / 52); // the lockup keeps its own proportions, centred in the box
  ctx.drawImage(lorenzoImg, x, y + (h - 52 * k) / 2, 194 * k, 52 * k);
  return true;
}

// A track's look: its district's colour on the hub (the group's key: "raceway" for RealFi, "lagoon"), else its sponsor's;
// RealFi's band, accent and logo only when the sponsor is RealFi (sponsor-math.js), plain colours and the track's name otherwise
function lookOf(parent, track) {
  const colour = (track.sponsor?.logo === "lorenzo" ? track.sponsor.colour : districts()[parent.userData.key]?.colour) ?? track.sponsor?.colour ?? 0x9aa4ad;
  return { track, colour, brand: brandFor(track.sponsor, colour), gates: 0, beam: null };
}
// The logo in the box (x, y, w, h), or the track's name where there is none, left-aligned and at most textW wide
function mark(L, ctx, x, y, w, h, px, textW = w) {
  if (L.brand.logo === true && drawLogo(ctx, "#ffffff", x, y, w, h)) return true;
  if (L.brand.logo === "lorenzo" && drawLorenzo(ctx, x, y, w, h)) return true;
  if (L.brand.logo) return false; // the mark has not loaded yet: the redraw after it does the drawing
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.font = `600 ${px}px 'Geist', system-ui, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(L.track.name ?? "", x, y + h / 2, textW);
  ctx.restore();
}

// A banner on both faces of a beam, drawn once (it reads the same in both themes)
function banner(track, w, h, cw, draw, z0 = 0.02) {
  const { tex, redraw } = canvasTexture(cw, Math.round((cw * h) / w), draw);
  redraw();
  logoReady(track).then(() => redraw());
  const g = new THREE.Group();
  const face = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }); // one material for both faces (merge.js)
  for (const [z, ry] of [[z0, 0], [-z0, Math.PI]]) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), face);
    plane.position.z = z;
    plane.rotation.y = ry;
    g.add(plane);
  }
  return g;
}

// A stripe across the track at a gate: the chequered start line, or a thin line in the raceway colour
function lineAcross(L, parent, gate, depth, material) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(L.track.half * 2 + 0.6, depth), material);
  m.rotation.set(-Math.PI / 2, 0, yawOf(gate), "YXZ");
  m.position.set(gate.x, terrainHeight(gate.x, gate.z) + 0.17, gate.z);
  m.renderOrder = 2;
  parent.add(m);
}

function buildGantry(L, parent, gate) {
  const g = new THREE.Group();
  g.position.set(gate.x, terrainHeight(gate.x, gate.z), gate.z);
  g.rotation.y = yawOf(gate);
  const A = accent(L.colour);
  const half = L.track.half + 2.2;
  const posts = [box(1.2, 7.4, 1.2, M.build, -half, 0, 0), box(1.2, 7.4, 1.2, M.build, half, 0, 0)];
  g.add(...posts);
  for (const x of [-half, half]) g.add(box(1.28, 0.3, 1.28, A, x, 1.2, 0), box(1.28, 0.3, 1.28, A, x, 5.4, 0));
  g.add(box(half * 2 + 1.6, 2, 1.2, L.beam, 0, GANTRY_TOP - 2, 0));
  const b = banner(L.track, half * 2 + 1.2, 1.7, 2048, (ctx, w, h) => {
    ctx.fillStyle = L.brand.band;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = L.brand.accent;
    ctx.fillRect(0, h - 12, w, 12);
    mark(L, ctx, 70, 22, 520, h - 50, 64);
    ctx.fillStyle = "#ffffff";
    ctx.font = "500 72px 'Geist Mono', monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText("START / FINISH", w - 80, h / 2);
  }, 0.62); // just proud of the beam's faces
  b.position.set(0, 6.6, 0);
  g.add(b);
  parent.add(g);
  posts.forEach((p) => addCollider(p, 0));
  // Chequered line on the ground
  const { tex, redraw } = canvasTexture(512, 64, (ctx, w, h) => {
    const n = 32, sq = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) {
      ctx.fillStyle = (i + j) % 2 ? "#111111" : "#f5f5f5";
      ctx.fillRect(i * sq, (j * h) / 4, sq, h / 4);
    }
  });
  redraw();
  lineAcross(L, parent, gate, 1.6, new THREE.MeshBasicMaterial({ map: tex, ...decalOffset("gate") }));
}

// Checkpoint gates: a flag at each edge of the road and a thin line across it, nothing overhead (flags-math.js), so the
// road ahead stays in view; nothing solid
function buildGate(L, parent, gate, lineMat) {
  const g = new THREE.Group();
  g.position.set(gate.x, terrainHeight(gate.x, gate.z), gate.z);
  g.rotation.y = yawOf(gate);
  const n = L.gates - 1;
  for (const f of checkpointFlags(gate.w ?? L.track.half + 1.5)) { // the default gate half-width (terrain.js) for a gate with no `half` of its own
    const flag = new THREE.Group();
    flag.position.set(f.x, 0, 0);
    flag.rotation.y = f.yaw;
    const pole = cyl(0.08, FLAG_BASE + FLAG_H + 0.15, M.trim, -f.side * (FLAG_W / 2 + 0.06), 0, 0, 8); // on the flag's road-side edge
    pole.castShadow = false;
    const b = banner(L.track, FLAG_W, FLAG_H, 320, (ctx, w, h) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0); // drawn more than once (the logo's load redraws every banner)
      ctx.fillStyle = L.brand.band;
      ctx.fillRect(0, 0, w, h);
      // A chequered column down the flag's road-side edge on the face a driver sees coming in, so the pair frames the road
      const sq = w * 0.16, out = f.side > 0, cx = out ? w - 2 * sq : 0;
      for (let j = 0; j * sq < h; j++) for (let i = 0; i < 2; i++) {
        ctx.fillStyle = (i + j) % 2 ? "#111111" : "#f5f5f5";
        ctx.fillRect(cx + i * sq, j * sq, sq, sq);
      }
      ctx.fillStyle = L.brand.accent;
      ctx.fillRect(out ? cx - 10 : 2 * sq, 0, 10, h);
      const tw = w - 2 * sq - 10, tx = out ? 0 : 2 * sq + 10; // the text column
      ctx.translate(tx, 0);
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "700 92px 'Geist Mono', monospace";
      ctx.fillText(`${gate.i}/${n}`, tw / 2, 80, tw - 24);
      ctx.save();
      ctx.translate(tw / 2, (h + 150) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.font = "700 112px 'Geist Mono', monospace";
      ctx.fillText("CHECKPOINT", 0, 4, h - 210);
      ctx.restore();
    });
    b.position.y = f.y;
    flag.add(pole, b);
    g.add(flag);
  }
  parent.add(g);
  lineAcross(L, parent, gate, 0.6, lineMat);
}

// Tyre walls round the outside of the tight corners: stacks of three tyres, solid in 4 m pieces
function buildTyreWalls(L, parent) {
  const spots = wallSpots(L.track);
  const geo = new THREE.CylinderGeometry(0.45, 0.45, 0.36, 14);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const tyres = new THREE.InstancedMesh(geo, mat, spots.length * 3);
  tyres.castShadow = tyres.receiveShadow = true;
  const m = new THREE.Matrix4(), c1 = new THREE.Color(0x1b1b1b), c2 = new THREE.Color(L.colour);
  spots.forEach((p, i) => {
    const y = terrainHeight(p.x, p.z);
    for (let k = 0; k < 3; k++) {
      m.makeTranslation(p.x, y + 0.18 + k * 0.36, p.z);
      tyres.setMatrixAt(i * 3 + k, m);
      tyres.setColorAt(i * 3 + k, k === 1 && i % 2 ? c2 : c1);
    }
  });
  parent.add(tyres);
  // Solid in pieces of four tyres, each turned along the track; with them a bridged track's deck parapets and piers, each box
  // on the level it blocks (walls-math.js trackBoxes, as the lap simulator builds them)
  for (const w of trackBoxes(L.track, spots)) colliders.push(orientedBox(w.cx, w.cz, w.hx, w.hz, w.yaw, w.level));
  return spots.length;
}

// ── Things to knock about ──────────────────────────────────────────────
// The track's crates, cones and bales (raceway-math.js propSpots): none on a track with no sponsor
function buildProps(L, parent) {
  for (const q of propSpots(L.track)) addProp(parent, q.kind, q.x, q.z, q.yaw, q.lift);
}

/** Builds `track`'s raceway into `parent` (its district's group on the hub, culled with it): `gates` is that track's gate
 * list (terrain.js gatesOf), gate 0 the start line. Its board and marker are kept by the track's id (boardPose and the rest
 * below). Returns { id, tyres }. */
export function buildRaceway(parent, track, gates) {
  const L = lookOf(parent, track);
  L.gates = gates.length;
  L.beam = new THREE.MeshStandardMaterial({ color: L.brand.band, roughness: 0.6 }); // the gantry's beam, under its banner
  const lineMat = new THREE.MeshBasicMaterial({ color: L.colour, transparent: true, opacity: 0.85, ...decalOffset("gate") });
  gates.forEach((gate) => (gate.i === 0 ? buildGantry(L, parent, gate) : buildGate(L, parent, gate, lineMat)));
  const tyres = buildTyreWalls(L, parent);
  const sign = buildBoard(L, parent);
  buildMarker(L, parent, sign);
  buildProps(L, parent);
  return { id: track.id, tyres };
}

// ── The top 10 board ───────────────────────────────────────────────────
// Thousandths by default (the clock places a crossing within the frame, so they are real);
// the running HUD clock asks for hundredths so its last digit doesn't blur.
const fmt = (ms, digits = 3) => {
  const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000;
  return `${m}:${s.toFixed(digits).padStart(digits + 3, "0")}`;
};
export const formatTime = fmt;
// One sign per track, by id: its board's state, its redraw, the palette it was last drawn in, its pose, canvas and marker
const signs = new Map();
const activeId = () => trackDef()?.id ?? null;
/** Shows `state` ({ status, top }) on track `id`'s board (the active track's by default); nothing for a track not built. */
export function setBoard(state, id = activeId()) {
  const sign = signs.get(id);
  if (!sign) return;
  sign.state = state;
  if (sign.pal) sign.redraw(sign.pal);
}
function buildBoard(L, parent) {
  const W = 1400, H = 1000;
  const sign = { id: L.track.id, state: { status: "loading", top: [] }, pal: null, redraw: null, pose: null, tex: null, marker: null };
  signs.set(sign.id, sign);
  ids.push(sign.id);
  const board = canvasTexture(W, H, (ctx, w, h, p) => {
    sign.pal = p;
    ctx.fillStyle = p.panel;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = L.brand.band;
    ctx.fillRect(0, 0, w, 170);
    ctx.fillStyle = L.brand.accent;
    ctx.fillRect(0, 170, w, 12);
    mark(L, ctx, 60, 40, 300, 96, 56, 640);
    ctx.fillStyle = "#ffffff";
    ctx.font = "500 50px 'Geist Mono', monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(boardHeader(L.track), w - 60, 88);
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const { status, top } = sign.state;
    if (status !== "ok" || !top.length) {
      ctx.fillStyle = p.sub;
      ctx.font = "500 56px 'Geist Mono', monospace";
      const msg = status === "closed" ? BOARD_CLOSED_NOTE : status === "offline" ? "Leaderboard offline" : status === "loading" ? "Loading…" : "No times yet. Set the first.";
      ctx.fillText(msg, 70, 260);
      return;
    }
    top.slice(0, 10).forEach((r, i) => {
      const y = 222 + i * 76;
      ctx.fillStyle = p.sub;
      ctx.font = "500 52px 'Geist Mono', monospace";
      ctx.fillText(String(i + 1).padStart(2, " "), 70, y);
      ctx.fillStyle = p.text;
      ctx.font = "600 54px 'Atkinson Hyperlegible Next', Arial, sans-serif";
      ctx.fillText(r.name, 190, y, 820); // fillText draws text, never markup
      ctx.font = "500 52px 'Geist Mono', monospace";
      ctx.textAlign = "right";
      ctx.fillText(fmt(r.ms), w - 70, y);
      ctx.textAlign = "left";
    });
  });
  redraws.push(board.redraw);
  sign.redraw = board.redraw;
  sign.tex = board.tex;
  logoReady(L.track).then(() => sign.pal && board.redraw(sign.pal));
  const at = boardSpot(L.track), lift = BOARD_LIFT; // where the track's data puts it, facing the grid
  const g = new THREE.Group();
  g.position.set(at.x, terrainHeight(at.x, at.z), at.z);
  g.rotation.y = at.yaw;
  const pw = W / 100, ph = H / 100;
  const legs = [cyl(0.35, BOARD_LIFT, M.trim, -pw / 2 + 1.5, 0, 0, 8), cyl(0.35, BOARD_LIFT, M.trim, pw / 2 - 1.5, 0, 0, 8)];
  const back = box(pw + 0.4, ph + 0.4, 0.5, M.build, 0, lift - 0.2, 0);
  const panel = markKeep(mesh(new THREE.PlaneGeometry(pw, ph), new THREE.MeshBasicMaterial({ map: board.tex, toneMapped: false }), 0, lift + ph / 2, 0.3)); // repainted with every reply (merge.js)
  panel.castShadow = false;
  g.add(...legs, back, panel);
  parent.add(g);
  legs.forEach((l) => addCollider(l, 0));
  // The pose, once: the board never moves, and its group may be emptied by the merge (merge.js)
  g.updateWorldMatrix(true, false);
  const c = g.localToWorld(new THREE.Vector3(0, lift + ph / 2, 0.3));
  sign.pose = { x: c.x, y: c.y, z: c.z, fx: Math.sin(at.yaw), fz: Math.cos(at.yaw), w: pw, h: ph };
  return sign;
}
// The marker (Ben, 4 Nov 2026): a pad-style ring and a label ten metres in front of the board, in the track's colour, so the
// zoom is found by driving into it; runner.js shows the card the moment the car is on it and pulses the ring like a pad
function buildMarker(L, parent, sign) {
  const b = sign.pose, m = markerPos(b);
  // The infield is not level, so the ring and the disc are draped over the terrain point by point (focus-math.js)
  const geo = ({ positions, indices }) => { const gm = new THREE.BufferGeometry(); gm.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3)); gm.setIndex(indices); gm.computeVertexNormals(); return gm; };
  const ring = new THREE.Mesh(geo(drapedRing(m.x, m.z, 2.3, MARKER.r, 48, terrainHeight, 0.18)), tintedBasic(L.colour, { transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
  const disc = new THREE.Mesh(geo(drapedDisc(m.x, m.z, 2.3, 48, terrainHeight, 0.16)), tintedBasic(L.colour, { transparent: true, opacity: 0.14, side: THREE.DoubleSide }));
  // The label floats between the ring and the board at six tenths of a pad label's size: a full one at the ring sat over the car
  const lx = m.x + b.fx * 2.5, lz = m.z + b.fz * 2.5;
  const g = new THREE.Group();
  g.position.set(lx, terrainHeight(lx, lz), lz);
  g.scale.setScalar(0.6);
  makeLabel("Top 10 board", L.colour, 3.2 / 0.6, g);
  parent.add(ring, disc, g);
  sign.marker = { x: m.x, z: m.z, r: MARKER.r, ring };
}
/** Track `id`'s marker (the active track's by default): its world position, radius and ring mesh; null for a track not built. */
export const boardMarker = (id = activeId()) => signs.get(id)?.marker ?? null;
/** Track `id`'s board pose for the zoom camera (focus-math.js): its centre, the unit facing of its printed side in xz, its size in m. */
export const boardPose = (id = activeId()) => signs.get(id)?.pose ?? null;
/** The canvas track `id`'s board is drawn on, for the Save the board image (board-share.js). */
export const boardCanvas = (id = activeId()) => signs.get(id)?.tex.image ?? null;
/** The ids of the tracks with a board, in build order (one list, read every frame: not to be changed by the caller). */
const ids = [];
export const boardIds = () => ids;
/** The id of the board nearest (x, z), or null with none built. */
export function nearestBoard(x, z) {
  let best = null, bd = Infinity;
  for (const s of signs.values()) { const d = (s.pose.x - x) ** 2 + (s.pose.z - z) ** 2; if (d < bd) { bd = d; best = s.id; } }
  return best;
}
