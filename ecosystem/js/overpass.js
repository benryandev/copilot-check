// The bridge at a track that crosses itself (Circuito Enzo), drawn from overpass-math.js (Task 11b; Task 13 the sponsor's
// colour band and the night glow). For every deck in terrain.js `decks`:
//   - the embankments' patch: a fine grass mesh over each embankment (patchLines), at the analytic height, shaded as the ground
//     is (groundShade). The coarse ground mesh sits COARSE_SINK under the land beneath it there (terrain.js groundVertexHeight),
//     so the patch is the only thing drawn on an embankment and nothing slopes up in front of its end.
//   - the structure, one merged mesh in one plain material: each embankment's end as a vertical abutment face, from the
//     level-0 ground to the embankment's top, across the deck and its side slopes; the slab, the parapets and the piers
//     (bridgeParts, on the boxes the colliders use). The road itself is the track's own ribbon, drawn on the deck (terrain.js
//     ribbonShape), so its tarmac runs on across the bridge; along the parapets it stops at their inner faces and the edge lines
//     stop (ribbonShape bare), since a road layer drawn inside a parapet showed through it seen side on (Task 13 fix round 1).
//   - the band (Task 13): the deck's track's sponsor's band colour (sponsor-math.js brandFor) along both faces of both parapets,
//     a thin plate on each: outside from just under the deck's top to near the parapet's cap, where the under arm reads it as it
//     comes up to the bridge; inside above the road, where a car on the deck sees it. The same colour in both themes.
//   - the glow (Task 13): strips in the sponsor's accent, lit as the world's accent strips are (build.js accent: emissive 0.3 by
//     day, 0.6 at night, the bloom's glow level with bloom on): along the top of both bands, under the slab's two long
//     edges across the span, and down the two faces of each pier that look along the under arm. At night they draw the deck's
//     edges and its piers, so the over and under reads in the dark theme.
// Everything is static: the freeze pass composes it once (freeze.js). The patch is kept out of the geometry merge (markKeep)
// because a theme change repaints its vertex colours; the structure's, the band's and the glow's materials are their own, so
// they merge with nothing. Four meshes, four draw calls, on every tier.
import * as THREE from "../vendor/three.module.min.js";
import { mergeGeometries } from "../vendor/BufferGeometryUtils.js";
import { decks, groundHeight, groundShade, tracks } from "./terrain.js";
import { patchLines, bridgeParts } from "./overpass-math.js";
import { brandFor } from "./sponsor-math.js";
import { glowIntensity } from "./post.js";
import { markKeep } from "./freeze.js";

const FACE_FOOT = 0.25; // metres the abutment face reaches under the level-0 ground (the coarse mesh is up to COARSE_SINK under it)
// The band and the glow, in metres: each plate's thickness and how far it stands off its face; the outside band from BAND.lo
// under the deck's top to BAND.hi over it, the inside band from BAND.in over it (clear of the road's ribbon, 0.14 over the
// deck) to BAND.hi; the glow strip GLOW.h tall over the outside band; under the slab a GLOW.soffit wide strip, GLOW.inset in from
// each long edge; on a pier a GLOW.pier wide strip from GLOW.foot over the ground to just under the slab
const BAND = { t: 0.03, off: 0.015, lo: 0.45, hi: 0.62, in: 0.2 };
const GLOW = { h: 0.12, t: 0.04, soffit: 0.2, inset: 0.15, drop: 0.08, pier: 0.16, foot: 0.5 };

// A deck's frame to the world: u along the over arm, v across it (right of travel)
const frame = (dk) => { const fx = Math.sin(dk.yaw), fz = Math.cos(dk.yaw); return (u, v) => [dk.x + fx * u - fz * v, dk.z + fz * u + fx * v]; };

/** The bridges of every deck: a group of the embankments' patch, the structure, the band and the glow, or null with no deck.
 * palette: runner.js PALETTE's. Its userData.recolour(palette, dark, glow) follows a theme change (glow: the bloom is on). */
export function buildOverpass(palette) {
  if (!decks.length) return null;
  const group = new THREE.Group();
  group.name = "overpass";
  const patchGeos = [], partGeos = [], bandGeos = [], glowGeos = [];
  let brand = null;
  for (const dk of decks) {
    const W = frame(dk), { along, across } = patchLines(dk), parts = bridgeParts(dk);
    brand ??= brandFor(tracks().find((t) => t.id === dk.track)?.sponsor); // one band per world: the first deck's track's sponsor
    for (const su of [-1, 1]) {
      patchGeos.push(patchGeometry(dk, W, su, along, across));
      partGeos.push(faceGeometry(dk, W, su, across));
    }
    for (const p of parts) partGeos.push(partGeometry(dk, W, p));
    for (const p of parts.filter((q) => q.kind === "parapet")) { bandGeos.push(...bandGeometry(dk, W, p)); glowGeos.push(...parapetGlow(dk, W, p)); }
    glowGeos.push(...soffitGlow(dk, W, parts.find((q) => q.kind === "slab")));
    for (const p of parts.filter((q) => q.kind === "pier")) glowGeos.push(...pierGlow(dk, W, p));
  }
  const patchGeo = mergeGeometries(patchGeos);
  patchGeo.computeVertexNormals();
  const patchMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const patch = markKeep(new THREE.Mesh(patchGeo, patchMat));
  patch.name = "embankments";
  patch.receiveShadow = true;
  const partMat = new THREE.MeshLambertMaterial();
  const parts = new THREE.Mesh(mergeGeometries(partGeos), partMat);
  parts.name = "bridge";
  parts.castShadow = parts.receiveShadow = true;
  const bandMat = new THREE.MeshStandardMaterial({ color: brand.band, roughness: 0.6 });
  const band = new THREE.Mesh(mergeGeometries(bandGeos), bandMat);
  band.name = "bridge-band";
  band.receiveShadow = true;
  const glowMat = new THREE.MeshStandardMaterial({ color: brand.accent, emissive: brand.accent, emissiveIntensity: 0.3, roughness: 0.4 });
  const glow = new THREE.Mesh(mergeGeometries(glowGeos), glowMat);
  glow.name = "bridge-glow";
  group.add(patch, parts, band, glow);
  const pos = patchGeo.attributes.position, shade = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) shade[i] = groundShade(pos.getX(i), pos.getZ(i));
  patchGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));
  group.userData.recolour = (p, dark = false, bloom = false) => {
    glowMat.emissiveIntensity = dark ? (bloom ? glowIntensity(glowMat.emissive) : 0.6) : 0.3; // as build.js recolourMaterials lights the accents
    const a = new THREE.Color(p.grassA), b = new THREE.Color(p.grassB), c = new THREE.Color(), col = patchGeo.attributes.color;
    for (let i = 0; i < pos.count; i++) { c.copy(a).lerp(b, shade[i]); col.setXYZ(i, c.r, c.g, c.b); }
    col.needsUpdate = true;
    partMat.color.set(p.cobbleA);
  };
  group.userData.recolour(palette);
  return group;
}

// One embankment's grass: rows `along` m out from the abutment at end su, lines `across`. The first row stands just off the
// footprint, so it takes the embankment's top, not the ground under the deck.
function patchGeometry(dk, W, su, along, across) {
  const n = across.length, verts = [], idx = [];
  along.forEach((a, i) => {
    const u = su * (dk.halfLen + Math.max(a, 1e-3));
    for (const v of across) { const [x, z] = W(u, v); verts.push(x, groundHeight(x, z), z); }
    if (i > 0) for (let j = 0; j < n - 1; j++) { const p = (i - 1) * n + j, q = p + n; idx.push(p, p + 1, q, p + 1, q + 1, q); }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(idx);
  return geo;
}

// The abutment face at end su: a vertical wall on the footprint's end, from FACE_FOOT under the level-0 ground in front of it
// to the patch's first row, across the deck and its side slopes (where the embankment stands above the ground)
function faceGeometry(dk, W, su, across) {
  const lines = across.filter((v) => Math.abs(v) <= dk.halfW + 5 + 1e-9), verts = [], idx = [];
  for (const v of lines) {
    const [x, z] = W(su * dk.halfLen, v), [ix, iz] = W(su * (dk.halfLen - 1e-3), v), [ox, oz] = W(su * (dk.halfLen + 1e-3), v);
    verts.push(x, groundHeight(ix, iz, 0) - FACE_FOOT, z, x, groundHeight(ox, oz), z);
  }
  // Wound to face back over the footprint (bottom, next bottom, top faces -u; the far end, +u, the other way round)
  for (let j = 0; j < lines.length - 1; j++) {
    const a = 2 * j;
    if (su > 0) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// A box of bridgeParts in the world: its local x along the over arm (rotateY by yaw - 90°, as deckBoxes' colliders turn)
function partGeometry(dk, W, p) {
  let y0 = p.y0;
  if (y0 === "ground") y0 = groundUnder(W, p) - FACE_FOOT;
  return boxAt(dk, W, p.u, p.v, p.hu, p.hv, y0, p.y1);
}
// The lowest of the level-0 ground at a part's corners
function groundUnder(W, p) {
  let y = Infinity;
  for (const [i, j] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) { const [x, z] = W(p.u + i * p.hu, p.v + j * p.hv); y = Math.min(y, groundHeight(x, z, 0)); }
  return y;
}
// A box in the deck's frame (centre u, v, half extents hu, hv) from y0 to y1, in the world
function boxAt(dk, W, u, v, hu, hv, y0, y1) {
  const geo = new THREE.BoxGeometry(2 * hu, y1 - y0, 2 * hv);
  geo.deleteAttribute("uv");
  geo.rotateY(dk.yaw - Math.PI / 2);
  const [x, z] = W(u, v);
  geo.translate(x, (y0 + y1) / 2, z);
  return geo;
}

// The band on a parapet: a plate on its outside face and one on its inside face, its whole length
function bandGeometry(dk, W, p) {
  const sv = Math.sign(p.v), outer = Math.abs(p.v) + p.hv, inner = Math.abs(p.v) - p.hv, h = BAND.t / 2;
  return [
    boxAt(dk, W, p.u, sv * (outer + BAND.off), p.hu, h, dk.deckY - BAND.lo, dk.deckY + BAND.hi),
    boxAt(dk, W, p.u, sv * (inner - BAND.off), p.hu, h, dk.deckY + BAND.in, dk.deckY + BAND.hi),
  ];
}
// The glow strips along the top of a parapet's two bands: outside for the under arm, inside for a car on the deck
function parapetGlow(dk, W, p) {
  const sv = Math.sign(p.v), outer = Math.abs(p.v) + p.hv, inner = Math.abs(p.v) - p.hv, y0 = dk.deckY + BAND.hi, y1 = y0 + GLOW.h;
  return [boxAt(dk, W, p.u, sv * (outer + BAND.off), p.hu, GLOW.t / 2, y0, y1), boxAt(dk, W, p.u, sv * (inner - BAND.off), p.hu, GLOW.t / 2, y0, y1)];
}
// Under the slab, a strip in from each long edge across the span
function soffitGlow(dk, W, slab) {
  const y = slab.y0, v = slab.hv - GLOW.inset - GLOW.soffit / 2;
  return [-1, 1].map((sv) => boxAt(dk, W, 0, sv * v, slab.hu - 0.1, GLOW.soffit / 2, y - GLOW.drop, y));
}
// Down the two faces of a pier that look along the under arm (its faces across the over arm, ±v)
function pierGlow(dk, W, p) {
  const y0 = groundUnder(W, p) + GLOW.foot, y1 = p.y1 - 0.1;
  return [-1, 1].map((sv) => boxAt(dk, W, p.u, p.v + sv * (p.hv + GLOW.t / 2), GLOW.pier / 2, GLOW.t / 2, y0, y1));
}
