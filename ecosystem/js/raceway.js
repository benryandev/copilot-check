// RealFi Raceway, the build: start/finish gantry, checkpoint flags (seen, not solid), tyre walls
// on the outside of the tight corners, the top 10 board, and RealFi crates, cones and bales to
// knock about. The timing lives in race.js; the track itself is a road in content.js.

import * as THREE from "../vendor/three.module.min.js";
import { raceGates, trackAt, trackDef, terrainHeight, TRACK_HALF, GATE_HALF, districts } from "./terrain.js";
import { boardHeader, brandFor, racewayProps } from "./sponsor-math.js";
import { wallSpots, wallBoxes } from "./walls-math.js";
import { checkpointFlags, FLAG_W, FLAG_H, FLAG_BASE } from "./flags-math.js";
import { MARKER, markerPos, drapedRing, drapedDisc } from "./focus-math.js";
import {
  M, accent, box, cyl, mesh, canvasTexture, colliders, redraws, groupFor, addCollider, addProp, orientedBox, tintedBasic, makeLabel,
  drawLogo, realfiLogo,
} from "./build.js";

export { boardHeader } from "./sponsor-math.js";

// The configured track's look: the raceway district's colour on the hub, else the sponsor's; RealFi's band, accent and
// logo only when trackDef().sponsor is RealFi (sponsor-math.js), plain colours and the track's name otherwise
const D = () => ({ colour: districts().raceway?.colour ?? trackDef().sponsor?.colour ?? 0x9aa4ad });
const B = () => brandFor(trackDef().sponsor, D().colour);
const brand = new THREE.MeshStandardMaterial({ color: "#032327", roughness: 0.6 }); // recoloured to B().band in buildRaceway
// The logo in the box (x, y, w, h), or the track's name where there is none, left-aligned and at most textW wide
function mark(ctx, x, y, w, h, px, textW = w) {
  if (B().logo) return drawLogo(ctx, "#ffffff", x, y, w, h);
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.font = `600 ${px}px 'Geist', system-ui, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(trackDef().name ?? "", x, y + h / 2, textW);
  ctx.restore();
}
const yawOf = (g) => Math.atan2(g.fx, g.fz); // a group turned so its local +z runs along the track

// A banner on both faces of a beam, drawn once (it reads the same in both themes)
function banner(w, h, cw, draw, z0 = 0.02) {
  const { tex, redraw } = canvasTexture(cw, Math.round((cw * h) / w), draw);
  redraw();
  realfiLogo.then(() => redraw());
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
function lineAcross(parent, gate, depth, material) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(TRACK_HALF * 2 + 0.6, depth), material);
  m.rotation.set(-Math.PI / 2, 0, yawOf(gate), "YXZ");
  m.position.set(gate.x, terrainHeight(gate.x, gate.z) + 0.17, gate.z);
  m.renderOrder = 2;
  parent.add(m);
}

function buildGantry(parent, gate) {
  const g = new THREE.Group();
  g.position.set(gate.x, terrainHeight(gate.x, gate.z), gate.z);
  g.rotation.y = yawOf(gate);
  const A = accent(D().colour);
  const half = TRACK_HALF + 2.2;
  const posts = [box(1.2, 7.4, 1.2, M.build, -half, 0, 0), box(1.2, 7.4, 1.2, M.build, half, 0, 0)];
  g.add(...posts);
  for (const x of [-half, half]) g.add(box(1.28, 0.3, 1.28, A, x, 1.2, 0), box(1.28, 0.3, 1.28, A, x, 5.4, 0));
  g.add(box(half * 2 + 1.6, 2, 1.2, brand, 0, 5.6, 0));
  const b = banner(half * 2 + 1.2, 1.7, 2048, (ctx, w, h) => {
    ctx.fillStyle = B().band;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = B().accent;
    ctx.fillRect(0, h - 12, w, 12);
    mark(ctx, 70, 22, 520, h - 50, 64);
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
  lineAcross(parent, gate, 1.6, new THREE.MeshBasicMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -4 }));
}

// Checkpoint gates: a flag at each edge of the road and a thin line across it, nothing overhead (flags-math.js), so the
// road ahead stays in view; nothing solid
function buildGate(parent, gate, lineMat) {
  const g = new THREE.Group();
  g.position.set(gate.x, terrainHeight(gate.x, gate.z), gate.z);
  g.rotation.y = yawOf(gate);
  const n = raceGates.length - 1;
  for (const f of checkpointFlags(gate.w ?? GATE_HALF)) {
    const flag = new THREE.Group();
    flag.position.set(f.x, 0, 0);
    flag.rotation.y = f.yaw;
    const pole = cyl(0.08, FLAG_BASE + FLAG_H + 0.15, M.trim, -f.side * (FLAG_W / 2 + 0.06), 0, 0, 8); // on the flag's road-side edge
    pole.castShadow = false;
    const b = banner(FLAG_W, FLAG_H, 320, (ctx, w, h) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0); // drawn more than once (the logo's load redraws every banner)
      ctx.fillStyle = B().band;
      ctx.fillRect(0, 0, w, h);
      // A chequered column down the flag's road-side edge on the face a driver sees coming in, so the pair frames the road
      const sq = w * 0.16, out = f.side > 0, cx = out ? w - 2 * sq : 0;
      for (let j = 0; j * sq < h; j++) for (let i = 0; i < 2; i++) {
        ctx.fillStyle = (i + j) % 2 ? "#111111" : "#f5f5f5";
        ctx.fillRect(cx + i * sq, j * sq, sq, sq);
      }
      ctx.fillStyle = B().accent;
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
  lineAcross(parent, gate, 0.6, lineMat);
}

// Tyre walls round the outside of the tight corners: stacks of three tyres, solid in 4 m pieces
function buildTyreWalls(parent) {
  const spots = wallSpots(trackDef()); // the configured track, not the hub's
  const geo = new THREE.CylinderGeometry(0.45, 0.45, 0.36, 14);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const tyres = new THREE.InstancedMesh(geo, mat, spots.length * 3);
  tyres.castShadow = tyres.receiveShadow = true;
  const m = new THREE.Matrix4(), c1 = new THREE.Color(0x1b1b1b), c2 = new THREE.Color(D().colour);
  spots.forEach((p, i) => {
    const y = terrainHeight(p.x, p.z);
    for (let k = 0; k < 3; k++) {
      m.makeTranslation(p.x, y + 0.18 + k * 0.36, p.z);
      tyres.setMatrixAt(i * 3 + k, m);
      tyres.setColorAt(i * 3 + k, k === 1 && i % 2 ? c2 : c1);
    }
  });
  parent.add(tyres);
  // Solid in pieces of four tyres, each turned along the track
  for (const w of wallBoxes(spots, trackDef().place?.turn)) colliders.push(orientedBox(w.cx, w.cz, w.hx, w.hz, w.yaw));
  return spots.length;
}

// ── The top 10 board ───────────────────────────────────────────────────
// Thousandths by default (the clock places a crossing within the frame, so they are real);
// the running HUD clock asks for hundredths so its last digit doesn't blur.
const fmt = (ms, digits = 3) => {
  const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000;
  return `${m}:${s.toFixed(digits).padStart(digits + 3, "0")}`;
};
export const formatTime = fmt;
let boardState = { status: "loading", top: [] };
let boardRedraw = null, lastPal = null;
export function setBoard(state) {
  boardState = state;
  if (boardRedraw && lastPal) boardRedraw(lastPal);
}
let boardGroup = null, boardSize = null, boardTex = null; // kept for boardPose() and boardCanvas()
function buildBoard(parent) {
  const W = 1400, H = 1000;
  const board = canvasTexture(W, H, (ctx, w, h, p) => {
    lastPal = p;
    ctx.fillStyle = p.panel;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = B().band;
    ctx.fillRect(0, 0, w, 170);
    ctx.fillStyle = B().accent;
    ctx.fillRect(0, 170, w, 12);
    mark(ctx, 60, 40, 300, 96, 56, 640);
    ctx.fillStyle = "#ffffff";
    ctx.font = "500 50px 'Geist Mono', monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(boardHeader(trackDef().sponsor), w - 60, 88);
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const { status, top } = boardState;
    if (status !== "ok" || !top.length) {
      ctx.fillStyle = p.sub;
      ctx.font = "500 56px 'Geist Mono', monospace";
      const msg = status === "offline" ? "Leaderboard offline" : status === "loading" ? "Loading…" : "No times yet. Set the first.";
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
  boardRedraw = board.redraw;
  realfiLogo.then(() => lastPal && board.redraw(lastPal));
  const [x, z] = trackDef().toWorld(-36, -15);
  const [tx, tz] = trackDef().toWorld(-78, -40);
  const g = new THREE.Group();
  g.position.set(x, terrainHeight(x, z), z);
  g.rotation.y = Math.atan2(tx - x, tz - z);
  const pw = W / 100, ph = H / 100;
  boardGroup = g; boardSize = { w: pw, h: ph }; boardTex = board.tex;
  const legs = [cyl(0.35, 5, M.trim, -pw / 2 + 1.5, 0, 0, 8), cyl(0.35, 5, M.trim, pw / 2 - 1.5, 0, 0, 8)];
  const back = box(pw + 0.4, ph + 0.4, 0.5, M.build, 0, 5 - 0.2, 0);
  const panel = mesh(new THREE.PlaneGeometry(pw, ph), new THREE.MeshBasicMaterial({ map: board.tex, toneMapped: false }), 0, 5 + ph / 2, 0.3);
  panel.castShadow = false;
  g.add(...legs, back, panel);
  parent.add(g);
  legs.forEach((l) => addCollider(l, 0));
  return g;
}
// The marker (Ben, 4 Nov 2026): a pad-style ring and a label ten metres in front of the board, in the Raceway's colour, so the
// zoom is found by driving into it; main.js shows the card the moment the car is on it and pulses the ring like a pad
let marker = null;
function buildMarker(parent) {
  const b = boardPose(), m = markerPos(b);
  // The infield is not level, so the ring and the disc are draped over the terrain point by point (focus-math.js)
  const geo = ({ positions, indices }) => { const gm = new THREE.BufferGeometry(); gm.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3)); gm.setIndex(indices); gm.computeVertexNormals(); return gm; };
  const ring = new THREE.Mesh(geo(drapedRing(m.x, m.z, 2.3, MARKER.r, 48, terrainHeight, 0.18)), tintedBasic(D().colour, { transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
  const disc = new THREE.Mesh(geo(drapedDisc(m.x, m.z, 2.3, 48, terrainHeight, 0.16)), tintedBasic(D().colour, { transparent: true, opacity: 0.14, side: THREE.DoubleSide }));
  // The label floats between the ring and the board at six tenths of a pad label's size: a full one at the ring sat over the car
  const lx = m.x + b.fx * 2.5, lz = m.z + b.fz * 2.5;
  const g = new THREE.Group();
  g.position.set(lx, terrainHeight(lx, lz), lz);
  g.scale.setScalar(0.6);
  makeLabel("Top 10 board", D().colour, 3.2 / 0.6, g);
  parent.add(ring, disc, g);
  marker = { x: m.x, z: m.z, r: MARKER.r, ring };
}
/** The marker's world position, radius and ring mesh. */
export const boardMarker = () => marker;

/** The board's world pose for the zoom camera (focus-math.js): its centre, the unit facing of its printed side in xz, its size in m. */
export function boardPose() {
  boardGroup.updateWorldMatrix(true, false);
  const c = boardGroup.localToWorld(new THREE.Vector3(0, 5 + boardSize.h / 2, 0.3));
  return { x: c.x, y: c.y, z: c.z, fx: Math.sin(boardGroup.rotation.y), fz: Math.cos(boardGroup.rotation.y), w: boardSize.w, h: boardSize.h };
}
/** The canvas the board is drawn on, for the Save the board image (board-share.js). */
export const boardCanvas = () => boardTex.image;

// ── Things to knock about ──────────────────────────────────────────────
// The Raceway's crates, cones and bales (sponsor-math.js racewayProps): none on a track with no sponsor
function buildProps(parent) {
  for (const q of racewayProps(trackDef())) {
    const p = trackAt(q.s);
    addProp(parent, q.kind, p.x + p.rx * q.v, p.z + p.rz * q.v, yawOf(p) + q.yaw, q.lift);
  }
}

export function buildRaceway(scene) {
  const parent = groupFor(scene, "raceway");
  brand.color.set(B().band);
  const lineMat = new THREE.MeshBasicMaterial({ color: D().colour, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -4 });
  raceGates.forEach((gate) => (gate.i === 0 ? buildGantry(parent, gate) : buildGate(parent, gate, lineMat)));
  const tyres = buildTyreWalls(parent);
  buildBoard(parent);
  buildMarker(parent);
  buildProps(parent);
  return { tyres };
}
