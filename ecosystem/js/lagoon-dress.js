// The Lagoon's lighthouse (Lagoon v3 Task 8; Ben, 17 Dec: the landmark at the summit): a white tower with a red band on a stone
// plinth outside the summit hairpin, a gallery with its rail, a glazed lantern and a red cap, its door facing the road. Laid out
// by lagoon-dress-math.js from the track's `landmark`. Three meshes, so three draw calls on every tier:
//   - lighthouse: the plinth, the tower, the band, the gallery, the rail, the cap and the door, merged into one vertex-coloured
//     mesh, flat shaded;
//   - lighthouse-lamp: the lantern's glazing, lit as the world's lamps are (dim by day; at night 1.2, or the bloom's glow level
//     with bloom on);
//   - lighthouse-beam: two pale cones back to back from the lamp, fading to nothing at BEAM.length, added to the light behind
//     them; shown at night only, turning once every BEAM.period seconds (held still under reduced motion). It turns, so it is
//     marked live and kept out of the merge (freeze.js).
// The plinth is solid (userData.boxes, as lagoon-dress-math.js landmarkBoxes, with the tower's `top` for the chase camera).
// userData.recolour(palette, dark, bloom) follows a theme change, userData.tick(t) turns the beam to the world's clock, userData.setBeam(angle) sets
// it (QA). Imports three.js, terrain.js and pure modules only, so node can build it (qa/lagoon-dress-unit.mjs).
import * as THREE from "../vendor/three.module.min.js";
import { mergeGeometries } from "../vendor/BufferGeometryUtils.js";
import { terrainHeight } from "./terrain.js";
import { landmarkSpot, landmarkBoxes, plinthSpan, beamAngle, LIGHTHOUSE as L, BEAM } from "./lagoon-dress-math.js";
import { glowIntensity } from "./post.js";
import { markKeep, markLive } from "./freeze.js";

// Colours by theme [light, dark]: the lighthouse is painted, so it keeps its colours in both, a shade darker at night
const FIXED = {
  white: [0xf6f6f2, 0xdcdcd6],
  red: [0xc8312a, 0xa52822],
  dark: [0x2b3138, 0x22272d],
  stone: [0xb9b4aa, 0x77736b],
};
const LAMP = { color: 0xfff4d6, emissive: 0xffd27a, day: 0.15, night: 1.2 };
const BEAM_COLOUR = 0xfff1c4, BEAM_OPACITY = 0.3;

/** Builds the lighthouse for `track` (one with a lighthouse `landmark`), or null for any other track. */
export function buildLagoonDress(track, palette, { reduceMotion = false } = {}) {
  const spot = landmarkSpot(track);
  if (!spot) return null;
  const group = new THREE.Group();
  group.name = "lagoon-dress";
  const { foot, top: base } = plinthSpan(spot, terrainHeight);
  const parts = [], keys = [];
  const add = (geo, key, y) => {
    geo.translate(spot.x, y, spot.z);
    geo.deleteAttribute("uv"); geo.deleteAttribute("normal");
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (let i = 0; i < g.attributes.position.count; i++) keys.push(key);
    parts.push(g);
  };
  const radiusAt = (h) => L.r0 + ((L.r1 - L.r0) * h) / L.h; // the tower tapers from r0 at its foot to r1 at the top
  const segment = (h0, h1, key) => add(new THREE.CylinderGeometry(radiusAt(h1), radiusAt(h0), h1 - h0, 16, 1), key, base + (h0 + h1) / 2);

  // The plinth, from under the lowest ground to over the highest
  add(new THREE.CylinderGeometry(L.plinthR, L.plinthR + 0.15, base - foot, 12, 1), "stone", (base + foot) / 2);
  // The tower: white, the red band, white again
  segment(0, L.band[0], "white"); segment(L.band[0], L.band[1], "red"); segment(L.band[1], L.h, "white");
  // The door, facing the road (the road lies on the far side of the track's right from the lighthouse)
  {
    const door = new THREE.BoxGeometry(0.9, 1.9, 0.3), toRoad = -spot.side;
    door.rotateY(Math.atan2(spot.rx * toRoad, spot.rz * toRoad));
    door.translate(spot.rx * toRoad * (L.r0 - 0.05), 0, spot.rz * toRoad * (L.r0 - 0.05));
    add(door, "dark", base + 0.95);
  }
  // The gallery and its rail (a ring on eight posts)
  add(new THREE.CylinderGeometry(L.galleryR, L.galleryR - 0.1, L.galleryT, 16, 1), "dark", base + L.h + L.galleryT / 2);
  const railY = base + L.h + L.galleryT;
  const ring = new THREE.TorusGeometry(L.galleryR - 0.08, 0.05, 4, 24);
  ring.rotateX(Math.PI / 2);
  add(ring, "dark", railY + L.rail);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, post = new THREE.BoxGeometry(0.07, L.rail, 0.07);
    post.translate(Math.cos(a) * (L.galleryR - 0.08), 0, Math.sin(a) * (L.galleryR - 0.08));
    add(post, "dark", railY + L.rail / 2);
  }
  // The cap over the lantern, and its vent
  const lanternY = railY, capY = lanternY + L.lanternH;
  add(new THREE.ConeGeometry(L.capR, L.capH, 16, 1), "red", capY + L.capH / 2);
  add(new THREE.SphereGeometry(L.vent, 8, 4), "dark", capY + L.capH + L.vent * 0.6);

  const geo = mergeGeometries(parts);
  geo.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
  geo.computeVertexNormals();
  const tower = markKeep(named(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, flatShading: true })), "lighthouse"));
  tower.castShadow = true; tower.receiveShadow = true;
  group.add(tower);

  // The lantern's glazing
  const lampMat = new THREE.MeshStandardMaterial({ color: LAMP.color, emissive: LAMP.emissive, emissiveIntensity: LAMP.day, roughness: 0.3 });
  const glass = new THREE.CylinderGeometry(L.lanternR, L.lanternR, L.lanternH, 12, 1);
  glass.translate(spot.x, lanternY + L.lanternH / 2, spot.z);
  const lamp = markKeep(named(new THREE.Mesh(glass, lampMat), "lighthouse-lamp"));
  group.add(lamp);

  // The beam: two cones back to back along local x from the lamp, bright at the lamp and fading to black (nothing, added) at the end
  const cones = [1, -1].map((dir) => {
    const c = new THREE.ConeGeometry(BEAM.radius, BEAM.length, 16, 1, true);
    c.rotateZ(Math.PI / 2); // its axis along x, the apex at −length/2
    c.translate(BEAM.length / 2, 0, 0); // the apex at the lamp, the open end at +length
    if (dir < 0) c.rotateY(Math.PI);
    return c;
  });
  const beamGeo = mergeGeometries(cones);
  const pos = beamGeo.attributes.position, shade = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { const k = Math.max(0, 1 - Math.abs(pos.getX(i)) / BEAM.length) ** 1.5; shade.set([k, k, k], i * 3); }
  beamGeo.setAttribute("color", new THREE.BufferAttribute(shade, 3));
  const beamMat = new THREE.MeshBasicMaterial({ color: BEAM_COLOUR, vertexColors: true, transparent: true, opacity: BEAM_OPACITY, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const beam = markKeep(markLive(named(new THREE.Mesh(beamGeo, beamMat), "lighthouse-beam")));
  beam.position.set(spot.x, lanternY + L.lanternH / 2, spot.z);
  beam.visible = false;
  group.add(beam);

  const boxes = landmarkBoxes(track);
  boxes[0].top = capY + L.capH + L.vent * 1.6; // the vent's top: the chase camera keeps out of the tower (runner.js cameraBlock)
  const setBeam = (a) => { beam.rotation.y = a; };
  group.userData = {
    boxes, plinthTop: base,
    setBeam,
    tick: (t) => { if (!reduceMotion) setBeam(beamAngle(t)); }, // t: the world's clock in seconds, as runner.js hands every animated piece
    recolour: (p, dark = false, bloom = false) => {
      const i = dark ? 1 : 0, c = new THREE.Color(), col = geo.attributes.color;
      keys.forEach((k, j) => { c.set(FIXED[k][i]); col.setXYZ(j, c.r, c.g, c.b); });
      col.needsUpdate = true;
      lampMat.emissiveIntensity = dark ? (bloom ? glowIntensity(lampMat.emissive) : LAMP.night) : LAMP.day;
      beam.visible = dark;
    },
  };
  group.userData.recolour(palette);
  return group;
}
const named = (o, name) => { o.name = name; return o; };
