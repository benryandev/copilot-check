// The Christmas dressing (Ben, 23 Dec 2026): the big lit tree on the HQ plaza and the falling snow. When it is up, and where
// everything goes, is festive-math.js. The rest of it is an option on what was there already: snow on the woods (trees.js) and
// the Enzo cypresses (enzo-dress.js), the blimp's red livery (blimp.js), white dust off the wheels (runner.js).
// The tree is five draw calls: the body (vertex coloured), three sets of fairy lights that twinkle in turn, the star. No light
// source is added to the scene (every material would be compiled again for it): what glows is unlit colour, pushed through the
// bloom at night as the world's lamps are. The snow is one call and moves in its vertex shader, so it costs the CPU nothing.
import * as THREE from "../vendor/three.module.min.js";
import { mergeGeometries } from "../vendor/BufferGeometryUtils.js";
import { toGlow } from "./post.js";
import { markKeep } from "./freeze.js";
import { TREE, SNOW, SNOW_LIFT, treeTop, lightSpots, baubleSpots } from "./festive-math.js";

// Colours that are not the palette's: by theme [light, dark]
const FIXED = { needles: [0x2f6d3a, 0x1c4527], pot: [0xb3262e, 0x7d1c22], red: [0xd2323a, 0xa3282f], gold: [0xe9b23c, 0xb98a2c], mint: [0x26fab0, 0x1fbf88] };
const BULBS = [0xffc861, 0xff4b4b, 0x26fab0, 0x6fb7ff]; // warm white, red, Strike mint, blue
const STAR = 0xffd166;
const BULB_GLOW = 2.2; // over the world's own glow level: a bulb is a few pixels, so at that level alone it hardly blooms

/** The tree at TREE.x, TREE.z standing on `y`. userData: recolour(palette, dark, bloom), tick(t) for the twinkle, lights (count). */
export function buildFestiveTree(palette, y = 0) {
  const group = markKeep(new THREE.Group()); // its materials change colour on their own: kept out of the geometry merge
  group.name = "festive-tree";
  group.position.set(TREE.x, y, TREE.z);

  // ── The body: pot, trunk, four cones with snow on them, baubles ──
  const parts = [], add = (geo, key) => { geo.deleteAttribute("uv"); parts.push({ geo: geo.index ? geo.toNonIndexed() : geo, key }); };
  const { pot, trunk, crown, sides } = TREE;
  add(new THREE.CylinderGeometry(pot.r, pot.r * 0.8, pot.h, 10).translate(0, pot.h / 2, 0), "pot");
  add(new THREE.CylinderGeometry(pot.r * 1.08, pot.r * 1.08, 0.2, 10).translate(0, pot.h, 0), "snow");
  add(new THREE.CylinderGeometry(trunk.r * 0.8, trunk.r, trunk.h, 7).translate(0, pot.h + trunk.h / 2, 0), "wood");
  crown.forEach((c, k) => {
    const turn = k * 0.35, h = c.h * 0.62; // the snow is the cone's upper part, a little proud of it; the next cone hides its top
    add(new THREE.ConeGeometry(c.r, c.h, sides).rotateY(turn).translate(0, c.y + c.h / 2, 0), "needles");
    add(new THREE.ConeGeometry(c.r * 0.62 * 1.08, h, sides, 1, true).rotateY(turn).translate(0, c.y + c.h - h / 2 + 0.05, 0), "snow");
  });
  for (const b of baubleSpots()) add(new THREE.IcosahedronGeometry(0.19, 1).translate(b.x, b.y, b.z), ["red", "gold", "mint"][b.i % 3]);
  const keys = parts.flatMap(({ geo, key }) => Array(geo.attributes.position.count).fill(key));
  const bodyGeo = mergeGeometries(parts.map((p) => p.geo));
  bodyGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(keys.length * 3), 3));
  const body = new THREE.Mesh(bodyGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true }));
  body.castShadow = body.receiveShadow = true;
  body.name = "festive-tree-body";
  group.add(body);

  // ── The lights: three sets, each its own material, so each can dim on its own ──
  const bulbs = lightSpots(), sets = [0, 1, 2].map((s) => {
    const mine = bulbs.filter((b) => b.i % 3 === s);
    const geo = mergeGeometries(mine.map((b) => new THREE.OctahedronGeometry(0.14).translate(b.x, b.y, b.z)));
    const per = geo.attributes.position.count / mine.length;
    geo.deleteAttribute("uv"); geo.deleteAttribute("normal");
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }));
    m.name = "festive-lights";
    m.userData.colours = mine.flatMap((b) => Array(per).fill(BULBS[b.i % BULBS.length]));
    group.add(m);
    return m;
  });

  // ── The star, facing the spawn ──
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, r = TREE.star * (i % 2 ? 0.45 : 1); shape[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r); }
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: false }).translate(0, 0, -0.11), new THREE.MeshBasicMaterial());
  star.position.set(0, treeTop() + TREE.star * 0.55, 0);
  star.name = "festive-star";
  group.add(star);

  const c = new THREE.Color();
  group.userData.lights = bulbs.length;
  group.userData.recolour = (p, dark = false, bloom = false) => {
    const i = dark ? 1 : 0, col = bodyGeo.attributes.color;
    const by = { snow: new THREE.Color(p.snow).multiplyScalar(dark ? 1 : SNOW_LIFT), wood: new THREE.Color(p.wood), ...Object.fromEntries(Object.entries(FIXED).map(([k, v]) => [k, new THREE.Color(v[i])])) };
    keys.forEach((k, j) => col.setXYZ(j, by[k].r, by[k].g, by[k].b));
    col.needsUpdate = true;
    const lit = (hex) => { c.set(hex); return dark && bloom ? toGlow(c) : c; }; // through the bloom at night, plain bright colour otherwise
    for (const m of sets) {
      const a = m.geometry.attributes.color;
      m.userData.colours.forEach((hex, j) => { lit(hex); if (dark && bloom) c.multiplyScalar(BULB_GLOW); a.setXYZ(j, c.r, c.g, c.b); });
      a.needsUpdate = true;
    }
    star.material.color.copy(lit(STAR));
  };
  group.userData.tick = (t) => sets.forEach((m, s) => m.material.color.setScalar(0.72 + 0.28 * Math.sin(t * 1.7 + (s * Math.PI * 2) / 3)));
  group.userData.recolour(palette);
  return group;
}

/** Falling snow: `count` flakes in a box round the camera. Each keeps its place in the world while it is in the box (the box
 *  wraps, the flakes do not ride along), so driving through it reads as speed. userData: tick(t, cameraPosition), setScale, recolour. */
export function createSnow(count, palette) {
  const [bx, by, bz] = SNOW.box, pos = new Float32Array(count * 3), seed = new Float32Array(count * 3);
  for (let i = 0; i < count * 3; i += 3) {
    pos[i] = Math.random() * bx; pos[i + 1] = Math.random() * by; pos[i + 2] = Math.random() * bz;
    seed[i] = Math.random(); seed[i + 1] = Math.random(); seed[i + 2] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 3));
  const uniforms = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(bx, by, bz) }, uScale: { value: 480 }, uColour: { value: new THREE.Color() }, uAlpha: { value: 0.9 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `
      attribute vec3 aSeed; uniform float uTime, uScale; uniform vec3 uCam, uBox; varying float vA;
      void main() {
        vec3 p = position;
        p.y -= uTime * (1.3 + aSeed.x * 1.1);
        p.x += uTime * 0.45 + sin(uTime * 0.7 + aSeed.y * 6.283) * 0.6;
        p.z += cos(uTime * 0.6 + aSeed.z * 6.283) * 0.5;
        vec3 rel = mod(p - uCam, uBox) - uBox * 0.5;
        vec4 mv = viewMatrix * vec4(uCam + rel, 1.0);
        float d = max(0.1, -mv.z);
        gl_PointSize = clamp((0.07 + aSeed.x * 0.07) * uScale / d, 1.5, uScale * 0.022);
        gl_Position = projectionMatrix * mv;
        vA = smoothstep(1.5, 5.0, d) * (1.0 - smoothstep(0.7, 1.0, length(rel.xz) / (uBox.x * 0.5)));
      }`,
    fragmentShader: `
      uniform vec3 uColour; uniform float uAlpha; varying float vA;
      void main() {
        float a = (1.0 - smoothstep(0.25, 0.5, length(gl_PointCoord - 0.5))) * vA * uAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColour, a);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.name = "snow";
  points.frustumCulled = false;
  points.renderOrder = 3; // after the water and the dust, before the fireworks
  points.userData = {
    count,
    tick: (t, cam) => { uniforms.uTime.value = t; uniforms.uCam.value.copy(cam); },
    setScale: (h) => (uniforms.uScale.value = h * 0.6),
    recolour: (p, dark = false) => { uniforms.uColour.value.set(dark ? p.snow : 0xffffff); uniforms.uAlpha.value = dark ? 0.75 : 0.95; },
  };
  points.userData.recolour(palette);
  return points;
}
