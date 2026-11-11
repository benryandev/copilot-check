// Circuito Enzo's trackside models (Task 13; design 7.5): red and white kerbs on the tarmac corners, a timing tower by the
// line, a banner arch across the start straight reading the track's name, and a row of cypresses along the straight's
// infield side. Laid out by enzo-dress-math.js from the track's own data; the stand is stands.js's, the bridge overpass.js's.
// Five meshes, so five draw calls on every tier, each with its own material (nothing here merges with anything else):
//   - kerbs: one flat strip mesh, a decal on the road's edge (decalOffset "gate", as a gate's line), vertex coloured red and
//     white. Never solid and never a surface: the car feels the road under it, so no lap time moves;
//   - enzo-models: the tower's body and cap, the arch's tube, feet, hangers and banner board, the cypresses' trunks and
//     foliage, merged into one vertex-coloured mesh, flat shaded;
//   - arch-banner and tower-face: the two canvases (unlit, as the gantry's banner and the board are), the same in both themes;
//   - enzo-glow: strips in the sponsor's accent on the tower's cap and face, the arch's feet and the banner's foot, lit as the
//     world's accent strips are (emissive 0.3 by day, 0.6 at night, the bloom's glow level with bloom on).
// The solid pieces come back as collider boxes (userData.boxes: { kind, cx, cz, hx, hz, yaw, top? }, local x along
// (cos yaw, -sin yaw) as build.js orientedBox) for the runner to make solid. userData.recolour(palette, dark, bloom) follows a
// theme change. Imports three.js, terrain.js and pure modules only, so node can build it (qa/enzo-dress-build-unit.mjs).
import * as THREE from "../vendor/three.module.min.js";
import { mergeGeometries } from "../vendor/BufferGeometryUtils.js";
import { terrainHeight, decalOffset } from "./terrain.js";
import { kerbRuns, dressSpots, KERB } from "./enzo-dress-math.js";
import { glowIntensity } from "./post.js";
import { markKeep } from "./freeze.js";

const ARCH_TEXT = "CIRCUITO ENZO";
// Colours that are not the palette's: by theme [light, dark]
const FIXED = {
  kerbRed: [0xd23b32, 0x9c2c27],
  frame: [0x3a4048, 0x2b3138],
  foliage: [0x3d6a31, 0x1f381c],
};
// The tower (m): body width, depth and height, its plinth, its cap; the face's size and its foot
const TOWER = { w: 2.4, d: 1.6, h: 12, plinth: 0.6, cap: 1, faceW: 2, faceH: 10, faceY: 1.3 };
// The arch (m): its apex over the ground, the tube's radius, the feet; the banner board and its canvas, over the road, high
// enough that the chase camera (6.5 m over the car) passes under it
const ARCH = { apex: 11, tube: 0.4, foot: 1.6, footH: 0.9, boardW: 8.8, boardH: 1.6, boardY: 7.6, boardD: 0.16 };
// A cypress (m): trunk radius and height, the foliage's profile (radius at height, from its foot), its foot over the ground
const CYPRESS = { trunk: 0.18, trunkH: 1, foot: 0.6, profile: [[0, 0], [0.7, 1.1], [0.95, 3], [0.8, 5], [0.45, 6.6], [0, 7.8]], sides: 7 };

/** Builds the dressing for `track` (one with a `dress` field) in its sponsor's `brand` (sponsor-math.js brandFor). */
export function buildEnzoDress(track, brand, palette) {
  const spots = dressSpots(track);
  const group = new THREE.Group();
  group.name = "enzo-dress";
  const boxes = [], parts = []; // parts: { geo, key } for the vertex-coloured mesh
  const glows = [];
  const add = (geo, key) => { geo.deleteAttribute("uv"); geo.deleteAttribute("normal"); parts.push({ geo, key }); return geo; };

  // ── The timing tower ──
  {
    const t = spots.tower, y = terrainHeight(t.x, t.z);
    // It faces the cars coming onto the straight and turns a little towards the road
    const toRoad = -t.side, lx = -t.fx + t.rx * toRoad * 0.6, lz = -t.fz + t.rz * toRoad * 0.6, l = Math.hypot(lx, lz);
    const nx = lx / l, nz = lz / l, yaw = Math.atan2(nx, nz); // the face's normal (local +z)
    const at = (geo, lxo, ly, lzo) => geo.rotateY(yaw).translate(t.x + nx * lzo + nz * lxo, y + ly, t.z + nz * lzo - nx * lxo);
    add(at(new THREE.BoxGeometry(TOWER.w + 0.8, TOWER.plinth + 0.3, TOWER.d + 0.8), 0, TOWER.plinth / 2 - 0.15, 0), "build");
    add(at(new THREE.BoxGeometry(TOWER.w, TOWER.h, TOWER.d), 0, TOWER.plinth + TOWER.h / 2, 0), "frame");
    add(at(new THREE.BoxGeometry(TOWER.w + 0.4, TOWER.cap, TOWER.d + 0.4), 0, TOWER.plinth + TOWER.h + TOWER.cap / 2, 0), "band");
    glows.push(at(new THREE.BoxGeometry(TOWER.w + 0.44, 0.14, TOWER.d + 0.44), 0, TOWER.plinth + TOWER.h, 0));
    glows.push(at(new THREE.BoxGeometry(TOWER.faceW, 0.12, 0.06), 0, TOWER.plinth + TOWER.faceY - 0.12, TOWER.d / 2 + 0.03));
    const face = new THREE.PlaneGeometry(TOWER.faceW, TOWER.faceH);
    at(face, 0, TOWER.plinth + TOWER.faceY + TOWER.faceH / 2, TOWER.d / 2 + 0.02);
    const tex = canvasFace(256, 1280, (ctx, w, h) => drawTowerFace(ctx, w, h, brand));
    group.add(named(new THREE.Mesh(face, faceMaterial(tex, brand)), "tower-face"));
    // Solid as its plinth (local x along its width, as orientedBox turns); tall, so the chase camera keeps out of it (runner.js
    // cameraBlock reads `top`)
    boxes.push({ kind: "tower", cx: t.x, cz: t.z, hx: (TOWER.w + 0.8) / 2, hz: (TOWER.d + 0.8) / 2, yaw, top: y + TOWER.plinth + TOWER.h + TOWER.cap });
  }

  // ── The banner arch ──
  {
    const a = spots.arch, y = terrainHeight(a.x, a.z), R = a.span, k = ARCH.apex / R;
    const across = Math.atan2(-a.rz, a.rx); // turned so the arch's local x runs along the track's right (rotateY: x to (cos, -sin))
    const place = (geo, u, ly) => geo.translate(u, ly, 0).rotateY(across).translate(a.x, y, a.z);
    const tube = new THREE.TorusGeometry(R, ARCH.tube, 6, 28, Math.PI);
    tube.scale(1, k, 1);
    add(place(tube, 0, 0), "band");
    for (const su of [-1, 1]) {
      const fy = Math.min(terrainHeight(a.x + a.rx * su * R, a.z + a.rz * su * R), y) - 0.3; // down into the lower ground
      add(place(new THREE.BoxGeometry(ARCH.foot, y + ARCH.footH - fy, ARCH.foot), su * R, (ARCH.footH + fy - y) / 2), "frame");
      glows.push(place(new THREE.BoxGeometry(ARCH.foot + 0.06, 0.14, ARCH.foot + 0.06), su * R, ARCH.footH - 0.25));
      boxes.push({ kind: "arch", cx: a.x + a.rx * su * R, cz: a.z + a.rz * su * R, hx: ARCH.foot / 2, hz: ARCH.foot / 2, yaw: across });
      // A hanger from the board's top to the tube
      const hu = su * (ARCH.boardW / 2 - 0.5), top = archUnder(R, k, hu);
      add(place(new THREE.BoxGeometry(0.1, top - (ARCH.boardY + ARCH.boardH), 0.1), hu, (top + ARCH.boardY + ARCH.boardH) / 2), "frame");
    }
    add(place(new THREE.BoxGeometry(ARCH.boardW, ARCH.boardH, ARCH.boardD), 0, ARCH.boardY + ARCH.boardH / 2), "band");
    glows.push(place(new THREE.BoxGeometry(ARCH.boardW + 0.04, 0.1, ARCH.boardD + 0.04), 0, ARCH.boardY + 0.05));
    // The banner on both faces of the board, one geometry (the back plane turned round so it reads the right way from behind)
    const W = ARCH.boardW - 0.2, H = ARCH.boardH - 0.3, faces = [];
    for (const [z, ry] of [[ARCH.boardD / 2 + 0.01, 0], [-(ARCH.boardD / 2 + 0.01), Math.PI]]) {
      const g = new THREE.PlaneGeometry(W, H);
      g.rotateY(ry).translate(0, 0, z);
      faces.push(place(g, 0, ARCH.boardY + 0.05 + ARCH.boardH / 2));
    }
    const tex = canvasFace(2048, Math.round((2048 * H) / W), (ctx, w, h) => drawBanner(ctx, w, h, brand));
    group.add(named(new THREE.Mesh(mergeGeometries(faces), faceMaterial(tex, brand)), "arch-banner"));
  }

  // ── The cypresses ──
  const rand = seeded(0x0e520);
  const profile = CYPRESS.profile.map(([r, h]) => new THREE.Vector2(r, h));
  for (const c of spots.cypress) {
    const y = terrainHeight(c.x, c.z), s = 0.85 + rand() * 0.3, turn = rand() * Math.PI;
    add(new THREE.CylinderGeometry(CYPRESS.trunk, CYPRESS.trunk * 1.2, CYPRESS.trunkH + 0.3, 6).translate(c.x, y + (CYPRESS.trunkH - 0.3) / 2, c.z), "trunk");
    add(new THREE.LatheGeometry(profile, CYPRESS.sides).scale(s, s, s).rotateY(turn).translate(c.x, y + CYPRESS.foot, c.z), "foliage");
    boxes.push({ kind: "cypress", cx: c.x, cz: c.z, hx: 0.6, hz: 0.6, yaw: 0 }); // the foliage's foot, not just the trunk
  }

  // ── The models: one mesh, a colour per vertex by its part's key ──
  const geos = parts.map(({ geo }) => (geo.index ? geo.toNonIndexed() : geo));
  const keys = parts.flatMap(({ key }, i) => Array(geos[i].attributes.position.count).fill(key));
  const modelsGeo = mergeGeometries(geos);
  modelsGeo.computeVertexNormals(); // flat: every triangle has its own vertices
  modelsGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(keys.length * 3), 3));
  const models = markKeep(named(new THREE.Mesh(modelsGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, flatShading: true })), "enzo-models"));
  models.castShadow = models.receiveShadow = true;

  // ── The kerbs ──
  const kerb = kerbGeometry(track);
  const kerbs = markKeep(named(new THREE.Mesh(kerb.geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...decalOffset("gate") })), "kerbs"));
  kerbs.receiveShadow = true;
  kerbs.renderOrder = 3; // over the tarmac and its edge lines (terrain.js buildRoads: 2 and 3, drawn first)

  // ── The glow ──
  const glowMat = new THREE.MeshStandardMaterial({ color: brand.accent, emissive: brand.accent, emissiveIntensity: 0.3, roughness: 0.4 });
  const glow = named(new THREE.Mesh(mergeGeometries(glows.map((g) => { g.deleteAttribute("uv"); return g; })), glowMat), "enzo-glow");

  group.add(kerbs, models, glow);
  // the glow's thin strips cast no shadow (as bridge-glow): a shadow-pass draw for nothing
  const band = new THREE.Color(brand.band);
  group.userData = {
    boxes, archText: ARCH_TEXT,
    recolour: (p, dark = false, bloom = false) => {
      const i = dark ? 1 : 0, c = new THREE.Color();
      const colours = { build: new THREE.Color(p.build), frame: new THREE.Color(FIXED.frame[i]), band, trunk: new THREE.Color(p.wood), foliage: new THREE.Color(FIXED.foliage[i]) };
      const col = modelsGeo.attributes.color;
      keys.forEach((k, j) => { c.copy(colours[k]); col.setXYZ(j, c.r, c.g, c.b); });
      col.needsUpdate = true;
      const red = new THREE.Color(FIXED.kerbRed[i]), white = new THREE.Color(p.tarmacLine), kc = kerb.geo.attributes.color;
      kerb.tone.forEach((t, j) => { c.copy(t ? white : red); kc.setXYZ(j, c.r, c.g, c.b); });
      kc.needsUpdate = true;
      glowMat.emissiveIntensity = dark ? (bloom ? glowIntensity(glowMat.emissive) : 0.6) : 0.3;
    },
  };
  group.userData.recolour(palette);
  return group;
}

const named = (o, name) => { o.name = name; return o; };
const seeded = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// The underside of the arch's tube over local x = u: an ellipse of half width R and height k R, less the tube
const archUnder = (R, k, u) => k * Math.sqrt(Math.max(0, R * R - u * u)) - ARCH.tube * k;

// The kerb strips: each stripe KERB.stripe m long in two rows, red and white in turn, across from the edge's inside to past it.
// tone: 0 red, 1 white, per vertex (the recolour paints them)
function kerbGeometry(track) {
  const verts = [], idx = [], tone = [];
  const v0 = track.half - KERB.inner, v1 = track.half + KERB.outer;
  for (const r of kerbRuns(track)) {
    const n = Math.max(1, Math.round((r.to - r.from) / KERB.stripe));
    for (let i = 0; i < n; i++) {
      const base = verts.length / 3, t = i % 2;
      for (let j = 0; j <= 2; j++) {
        const s = r.from + ((i + j / 2) * (r.to - r.from)) / n, p = track.at(s);
        for (const v of [v0, v1]) {
          const x = p.x + p.rx * v * r.side, z = p.z + p.rz * v * r.side;
          verts.push(x, terrainHeight(x, z) + KERB.lift, z); tone.push(t);
        }
      }
      for (let j = 0; j < 2; j++) { const a = base + j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(verts.length), 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, tone };
}

// A canvas texture drawn once (and again once the fonts are in), or null where there is no document (node builds it in tests)
function canvasFace(w, h, draw) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const redraw = () => { draw(c.getContext("2d"), w, h); tex.needsUpdate = true; };
  redraw();
  document.fonts?.ready.then(redraw);
  return tex;
}
const faceMaterial = (tex, brand) => (tex ? new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }) : new THREE.MeshBasicMaterial({ color: brand.band }));

// The arch's banner: the track's name in white on the sponsor's band, an accent rule above and below
function drawBanner(ctx, w, h, brand) {
  ctx.fillStyle = brand.band;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = brand.accent;
  ctx.fillRect(0, 0, w, 10);
  ctx.fillRect(0, h - 16, w, 16);
  ctx.fillStyle = "#ffffff";
  ctx.font = `600 ${Math.round(h * 0.52)}px 'Geist', system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${Math.round(h * 0.06)}px`;
  ctx.fillText(ARCH_TEXT, w / 2, h / 2 + 2, w - 120);
}
// The tower's face: an idle timing pylon, a header block in the band and eight numbered rows, unlit cells and an accent tick
function drawTowerFace(ctx, w, h, brand) {
  ctx.fillStyle = "#0d1114";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = brand.band;
  ctx.fillRect(0, 0, w, 150);
  ctx.fillStyle = brand.accent;
  ctx.fillRect(0, 150, w, 10);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 92px 'Geist Mono', monospace";
  ctx.fillText("P", w / 2, 78);
  const top = 190, row = (h - top - 20) / 8;
  for (let i = 0; i < 8; i++) {
    const y = top + i * row;
    ctx.fillStyle = "#1c2329";
    ctx.fillRect(18, y + 8, w - 36, row - 16);
    ctx.fillStyle = i === 0 ? brand.accent : "#3b4650";
    ctx.fillRect(18, y + 8, 12, row - 16);
    ctx.fillStyle = "#f2f4f5";
    ctx.font = "600 84px 'Geist Mono', monospace";
    ctx.fillText(String(i + 1), w / 2 + 6, y + row / 2 + 2);
  }
}
