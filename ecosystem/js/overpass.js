// The bridge at a track that crosses itself (Circuito Enzo), drawn from overpass-math.js (Task 11b; Task 13 adds the sponsor's
// colour band, the night glow and the dressing here). For every deck in terrain.js `decks`:
//   - the embankments' patch: a fine grass mesh over each embankment (patchLines), at the analytic height, shaded as the ground
//     is (groundShade). The coarse ground mesh sits COARSE_SINK under the land beneath it there (terrain.js groundVertexHeight),
//     so the patch is the only thing drawn on an embankment and nothing slopes up in front of its end.
//   - the structure, one merged mesh in one plain material: each embankment's end as a vertical abutment face, from the
//     level-0 ground to the embankment's top, across the deck and its side slopes; the slab, the parapets and the piers
//     (bridgeParts, on the boxes the colliders use). The road itself is the track's own ribbon, drawn on the deck (terrain.js
//     ribbonShape), so its tarmac and edge lines run on across the bridge.
// Everything is static: the freeze pass composes it once (freeze.js). The patch is kept out of the geometry merge (markKeep)
// because a theme change repaints its vertex colours; the structure's material is its own, so it merges with nothing.
import * as THREE from "../vendor/three.module.min.js";
import { mergeGeometries } from "../vendor/BufferGeometryUtils.js";
import { decks, groundHeight, groundShade } from "./terrain.js";
import { patchLines, bridgeParts } from "./overpass-math.js";
import { markKeep } from "./freeze.js";

const FACE_FOOT = 0.25; // metres the abutment face reaches under the level-0 ground (the coarse mesh is up to COARSE_SINK under it)

// A deck's frame to the world: u along the over arm, v across it (right of travel)
const frame = (dk) => { const fx = Math.sin(dk.yaw), fz = Math.cos(dk.yaw); return (u, v) => [dk.x + fx * u - fz * v, dk.z + fz * u + fx * v]; };

/** The bridges of every deck: a group of the embankments' patch and the structure, or null with no deck. palette: runner.js PALETTE's. */
export function buildOverpass(palette) {
  if (!decks.length) return null;
  const group = new THREE.Group();
  group.name = "overpass";
  const patchGeos = [], partGeos = [];
  for (const dk of decks) {
    const W = frame(dk), { along, across } = patchLines(dk);
    for (const su of [-1, 1]) {
      patchGeos.push(patchGeometry(dk, W, su, along, across));
      partGeos.push(faceGeometry(dk, W, su, across));
    }
    for (const p of bridgeParts(dk)) partGeos.push(partGeometry(dk, W, p));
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
  group.add(patch, parts);
  const pos = patchGeo.attributes.position, shade = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) shade[i] = groundShade(pos.getX(i), pos.getZ(i));
  patchGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));
  group.userData.recolour = (p) => {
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
  if (y0 === "ground") { // the lowest of the level-0 ground at its corners, a little under it
    y0 = Infinity;
    for (const [i, j] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) { const [x, z] = W(p.u + i * p.hu, p.v + j * p.hv); y0 = Math.min(y0, groundHeight(x, z, 0)); }
    y0 -= FACE_FOOT;
  }
  const geo = new THREE.BoxGeometry(2 * p.hu, p.y1 - y0, 2 * p.hv);
  geo.deleteAttribute("uv");
  geo.rotateY(dk.yaw - Math.PI / 2);
  const [x, z] = W(p.u, p.v);
  geo.translate(x, (y0 + p.y1) / 2, z);
  return geo;
}
