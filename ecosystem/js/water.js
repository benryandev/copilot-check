// The river's looks: a fine riverbed patch (the ground mesh is too coarse to show a 7 m channel), the water
// surface with flowing ripples and bank foam, and the wooden bridges. Where the water is and how deep lives in
// terrain.js; this file only draws it.

import * as THREE from "../vendor/three.module.min.js";
import { waters, waterInfo, lakeDistance, terrainHeight, groundShade, WATER_LEVEL, crossings, roads, DECK_Y, DECK_RAMP } from "./terrain.js";
import { M, box, cyl, canvasTexture, redraws, colliders, orientedBox } from "./build.js";

const BED_PAD = 14; // the bed patch reaches this far past a body's half-width: wide enough to cover the ground mesh's pushed-down band and the triangles beside it
const BED_ACROSS = 15; // samples across the patch
const WATER_PAD = 0.8; // the surface tucks under the banks
// A lake (terrain.js, kind "lake") is drawn by its own meshes inside the same two geometries: its bed as a grid LAKE_CELL m
// fine out to LAKE_BED_PAD m past the shore (where the ground mesh is pushed down, and the triangles beside it), its
// surface as rings, finer toward the shore. Where a channel runs into it, the channel's bed is left to the lake's grid and
// its surface sinks UNDER_LAKE m under the lake's (drawn first), so the two never blend over each other.
const LAKE_CELL = 1.25, LAKE_BED_PAD = 8, UNDER_LAKE = 0.03, LAKE_SEGMENTS = 128;
const LAKE_RINGS = [1, 0.985, 0.97, 0.95, 0.92, 0.88, 0.8, 0.65, 0.45, 0.2, 0];
const lakePoint = (L, lx, ly) => [L.cx + L.ax * lx - L.az * ly, L.cz + L.az * lx + L.ax * ly]; // lake-local (along rx, along ry) to world
const lakeMin = (lakes, x, z) => lakes.reduce((m, L) => Math.min(m, lakeDistance(L, x, z)), Infinity);

// Sweep a strip of `across` samples along every river-shaped body of water, merged into one geometry; `at(x, z, u)` gives
// the height, u is -1..1 across, and `halfW(body)` the strip's half-width. `lake(L, verts, uvs, idx)` adds each lake's own
// mesh first, and `covered(x, z)` (lakes only) drops a strip's quad when all four corners are under a lake's. No bodies,
// an empty geometry.
function sweep(halfW, across, at, lake = null, covered = null) {
  const verts = [], uvs = [], idx = [];
  if (lake) for (const W of waters) if (W.kind === "lake") lake(W, verts, uvs, idx);
  const lakeVerts = verts.length / 3; // lakes come first
  for (const W of waters) {
    if (W.kind === "lake") continue;
    const n = W.pts.length, base = verts.length / 3, hw = halfW(W), under = [];
    for (let i = 0; i < n; i++) {
      const [x, z] = W.pts[i];
      const [ax, az] = W.pts[Math.max(0, i - 1)], [bx, bz] = W.pts[Math.min(n - 1, i + 1)];
      const tx = bx - ax, tz = bz - az, l = Math.hypot(tx, tz);
      const nx = -tz / l, nz = tx / l;
      for (let k = 0; k < across; k++) {
        const u = (k / (across - 1)) * 2 - 1;
        const px = x + nx * hw * u, pz = z + nz * hw * u;
        verts.push(px, at(px, pz, u), pz);
        uvs.push(k / (across - 1), W.cum[i] / 4);
        if (covered) under.push(covered(px, pz));
      }
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < across - 1; k++) {
      const a = i * across + k, b = a + 1, c = a + across, d = c + 1;
      if (covered && under[a] && under[b] && under[c] && under[d]) continue;
      idx.push(base + a, base + c, base + b, base + b, base + c, base + d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(verts), 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, lakeVerts };
}

// A lake's bed: a grid over its box, the quads within LAKE_BED_PAD m of the shore
function lakeBedMesh(L, verts, uvs, idx) {
  const ex = L.rx + LAKE_BED_PAD, ey = L.ry + LAKE_BED_PAD, nx = Math.ceil((2 * ex) / LAKE_CELL), ny = Math.ceil((2 * ey) / LAKE_CELL);
  const base = verts.length / 3, near = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const [x, z] = lakePoint(L, -ex + (2 * ex * i) / nx, -ey + (2 * ey * j) / ny);
    verts.push(x, terrainHeight(x, z), z);
    uvs.push(i / nx, j / ny);
    near.push(lakeDistance(L, x, z) <= LAKE_BED_PAD);
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    if (near[a] || near[b] || near[c] || near[d]) idx.push(base + a, base + c, base + b, base + b, base + c, base + d);
  }
}

/** The riverbed: analytic heights at a fine spacing, mud in the channel, the ground's own grass colour outside it. */
export function buildRiverBed(palette) {
  const lakes = waters.filter((W) => W.kind === "lake");
  const covered = lakes.length ? (x, z) => lakeMin(lakes, x, z) < LAKE_BED_PAD - 0.5 : null;
  const { geo } = sweep((W) => W.half + BED_PAD, BED_ACROSS, (x, z) => terrainHeight(x, z), lakeBedMesh, covered);
  const pos = geo.attributes.position;
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.userData.recolour = (p) => {
    const a = new THREE.Color(p.grassA), b = new THREE.Color(p.grassB), mud = new THREE.Color(p.mud), c = new THREE.Color();
    const col = geo.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      c.copy(a).lerp(b, groundShade(x, z));
      const w = waterInfo(x, z, waterReachFor(4)), d = w.d;
      const wet = 1 - THREE.MathUtils.smoothstep(d, w.half - 0.4, w.half + 1.2);
      c.lerp(mud, wet);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  };
  mesh.userData.recolour(palette);
  return mesh;
}

const waterReachFor = (pad) => waters.reduce((m, w) => Math.max(m, w.half + pad), 0);

// The ripple texture, painted once: three octaves of tileable value noise as a height field. R and G hold its slope
// along x and y (0.5 is flat), B the height, so one fetch gives a ripple's normal and its crest.
function rippleTexture(size = 256) {
  const ease = (t) => t * t * (3 - 2 * t), h = new Float32Array(size * size);
  for (const [cells, amp] of [[8, 0.55], [16, 0.3], [32, 0.15]]) {
    const g = Array.from({ length: cells * cells }, () => Math.random());
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, fy = (y / size) * cells, i0 = Math.floor(fx), j0 = Math.floor(fy), i1 = (i0 + 1) % cells, j1 = (j0 + 1) % cells;
      const sx = ease(fx - i0), sy = ease(fy - j0);
      h[y * size + x] += amp * ((g[j0 * cells + i0] * (1 - sx) + g[j0 * cells + i1] * sx) * (1 - sy) + (g[j1 * cells + i0] * (1 - sx) + g[j1 * cells + i1] * sx) * sy);
    }
  }
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d"), img = ctx.createImageData(size, size), at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = (y * size + x) * 4;
    img.data[o] = byte(0.5 + (at(x + 1, y) - at(x - 1, y)) * RIPPLE_SLOPE);
    img.data[o + 1] = byte(0.5 + (at(x, y + 1) - at(x, y - 1)) * RIPPLE_SLOPE);
    img.data[o + 2] = byte(at(x, y));
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
const RIPPLE_SLOPE = 6; // the slope's gain into the texture's 0..1

// Wake rings: a car in the water drops one every so often (runner.js); each spreads and fades in the shader. One list for
// every water mesh the tiers build, so a rebuild keeps the rings already out. (x, z, born at, strength)
const RINGS = 16, RING_LIFE = 2.4;
const rings = Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, -1e4, 0));
let ringNext = 0, waterTime = 0;
/** Drop a wake ring on the water at (x, z); k 0..1 is how hard the car is pushing through. */
export function waterRing(x, z, k = 1) {
  rings[ringNext].set(x, z, waterTime, Math.max(0.2, Math.min(1, k)));
  ringNext = (ringNext + 1) % RINGS;
}

// A lake's surface: rings from its shore (padded under the bank) to its centre. u runs from 1 at the rim to 0.5 10 m in, so
// the shader's bank foam sits along the shore as it does along a channel's banks, plus a slow wander inside (never past
// the foam's 0.38) so the ripples vary across the lake and not only along it; v is metres / 8 along the long axis (a
// channel's is / 4: a lake's ripples are broader and slower).
function lakeSurfaceMesh(L, verts, uvs, idx) {
  const base = verts.length / 3, ring = LAKE_SEGMENTS + 1;
  for (const k of LAKE_RINGS) for (let j = 0; j <= LAKE_SEGMENTS; j++) {
    const t = (j / LAKE_SEGMENTS) * Math.PI * 2, lx = (L.rx + WATER_PAD) * Math.cos(t) * k, ly = (L.ry + WATER_PAD) * Math.sin(t) * k;
    const [x, z] = lakePoint(L, lx, ly), w = waterInfo(x, z, 20);
    // How far in from dry land: from the lake's rim, or where a channel runs in, from the channel's own bank (no foam
    // across its mouth)
    const inward = Math.max(WATER_PAD - lakeDistance(L, x, z), w.kind === "lake" ? -Infinity : w.half - w.d);
    const wander = 0.3 * Math.sin(lx * 0.031 + ly * 0.13) * Math.cos(lx * 0.019 - ly * 0.05) * THREE.MathUtils.smoothstep(inward, 4, 12);
    verts.push(x, WATER_LEVEL, z);
    uvs.push(0.5 + 0.5 * Math.max(0, 1 - inward / 10) + wander, lx / 8);
  }
  for (let r = 0; r < LAKE_RINGS.length - 1; r++) for (let j = 0; j < LAKE_SEGMENTS; j++) {
    const a = base + r * ring + j, b = a + 1, c = a + ring, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
}

/**
 * The water surface. Every tier but Low: an unlit shader in world space. Two ripple layers ride the body's own flow (a
 * channel's tangent; none on a lake, where they drift on the wind), and their normal gives the sky's reflection (horizon to
 * zenith, with clouds by day) by Fresnel and a glitter of sun or moon. The colour and the clearness come from the real
 * depth at each vertex: clear shallows over the bed and a ford's road, a deep tone mid-channel, foam where the water
 * meets the bank, and light netting the shallows by day. A car in the water leaves spreading rings (waterRing). Nothing
 * goes over the bloom threshold. Low: a flat tinted plane. Still under reduced motion.
 */
export function buildWater(palette, { tier = "high", reduceMotion = false } = {}) {
  const lakes = waters.filter((W) => W.kind === "lake");
  const level = lakes.length ? (x, z) => (lakeMin(lakes, x, z) < WATER_PAD ? WATER_LEVEL - UNDER_LAKE : WATER_LEVEL) : () => WATER_LEVEL;
  const covered = lakes.length ? (x, z) => lakeMin(lakes, x, z) < 0 : null;
  const simple = tier === "low";
  const { geo, lakeVerts } = sweep((W) => W.half + WATER_PAD, simple ? 2 : SURFACE_ACROSS, level, lakeSurfaceMesh, covered);
  let mat, uniforms = null;
  if (simple) {
    mat = new THREE.MeshLambertMaterial({ color: palette.water, transparent: true, opacity: 0.8, depthWrite: true, side: THREE.DoubleSide });
  } else {
    // Per vertex: the water's depth over the bed, and the flow there (the channel's tangent at its speed; none on a lake)
    const pos = geo.attributes.position, depth = new Float32Array(pos.count), flow = new Float32Array(pos.count * 2), reach = waterReachFor(WATER_PAD + 2);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      depth[i] = Math.max(0, pos.getY(i) - terrainHeight(x, z));
      if (i < lakeVerts) continue;
      const w = waterInfo(x, z, reach);
      if (w.body < 0 || w.kind === "lake") continue;
      const f = waters[w.body].flow ?? 0.7;
      flow[i * 2] = w.tx * f; flow[i * 2 + 1] = w.tz * f;
    }
    geo.setAttribute("aDepth", new THREE.BufferAttribute(depth, 1));
    geo.setAttribute("aFlow", new THREE.BufferAttribute(flow, 2));
    uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uNoise: { value: null }, uRings: { value: null },
      uShallow: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uFoam: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() }, uCloud: { value: new THREE.Color() },
      uCloudAmt: { value: 0 }, uCaustic: { value: 0 }, uGlint: { value: 0 }, uGlintDir: { value: GLINT_DIR },
    }]);
    uniforms.uNoise.value = rippleTexture();
    uniforms.uRings.value = rings; // the shared list, by reference
    mat = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: true, fog: true, side: THREE.DoubleSide, // writes depth: the road through a ford is under the surface and must not paint over it
      defines: { RINGS, RING_LIFE: RING_LIFE.toFixed(1), CYCLE: "3.0" },
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        attribute float aDepth; attribute vec2 aFlow;
        varying vec3 vWorld; varying float vDepth; varying vec2 vFlow;
        void main() {
          vDepth = aDepth; vFlow = aFlow;
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          vec4 mvPosition = viewMatrix * vec4(vWorld, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        uniform float uTime, uCloudAmt, uCaustic, uGlint; uniform sampler2D uNoise;
        uniform vec3 uShallow, uDeep, uFoam, uHorizon, uZenith, uCloud, uGlintDir; uniform vec4 uRings[RINGS];
        varying vec3 vWorld; varying float vDepth; varying vec2 vFlow;
        // One ripple layer in world space, drifting on the wind and carried by the flow. The flow's offset restarts every
        // CYCLE seconds in two halves that cross-fade, so the pattern never smears where the flow turns.
        vec3 ripples(vec2 p, float scale, vec2 wind, float phase) {
          vec2 base = p * scale + wind * uTime, carry = vFlow * scale * CYCLE;
          float a = fract(phase), b = fract(phase + 0.5);
          return mix(texture2D(uNoise, base - carry * a).rgb, texture2D(uNoise, base + 0.37 - carry * b).rgb, abs(1.0 - 2.0 * a));
        }
        void main() {
          vec2 p = vWorld.xz;
          float d = max(vDepth, 0.0);
          vec3 A = ripples(p, 0.13, vec2(0.013, 0.007), uTime / CYCLE);
          vec3 B = ripples(p, 0.31, vec2(-0.017, 0.012), uTime / CYCLE + 0.25);
          vec2 slope = (A.rg - 0.5) + (B.rg - 0.5) * 0.6;
          float h = A.b * 0.6 + B.b * 0.4;
          float ring = 0.0;
          for (int i = 0; i < RINGS; i++) {
            vec4 r = uRings[i];
            float age = uTime - r.z;
            if (age > 0.0 && age < RING_LIFE) {
              vec2 dl = p - r.xy;
              float dist = length(dl), k = 1.0 - age / RING_LIFE, wide = 0.1 + age * 0.12;
              float band = exp(-pow((dist - 0.5 - age * 1.7) / wide, 2.0)) * k * k * r.w;
              ring += band;
              slope += dl / max(dist, 0.01) * band * 0.6;
            }
          }
          vec3 N = normalize(vec3(-slope.x * 0.4, 1.0, -slope.y * 0.4));
          vec3 V = normalize(cameraPosition - vWorld);
          float fres = min(0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0), 0.58);
          // The water itself: clear and pale over a shallow bed, the deep tone by about 0.4 m, light netting the shallows
          float deep = 1.0 - exp(-d * 5.5);
          vec3 col = mix(uShallow, uDeep, deep);
          col += uFoam * smoothstep(0.05, 0.0, abs(A.b - B.b)) * (1.0 - deep) * (1.0 - deep) * uCaustic;
          // The sky in it: horizon to zenith along the reflected ray, and by day the clouds that ray would meet
          vec3 R = reflect(-V, N);
          R.y = abs(R.y) + 0.02;
          vec3 sky = mix(uHorizon, uZenith, smoothstep(0.0, 0.7, R.y));
          float cloud = texture2D(uNoise, (p + R.xz / max(R.y, 0.12) * 14.0) * 0.006 + vec2(uTime * 0.004, 0.0)).b;
          sky = mix(sky, uCloud, smoothstep(0.42, 0.78, cloud) * uCloudAmt);
          col = mix(col, sky, fres);
          // Glitter: the low sun (or the moon) off the ripples' faces
          vec3 G = normalize(vec3(-slope.x * 3.0, 1.0, -slope.y * 3.0));
          col += uFoam * pow(max(dot(G, normalize(uGlintDir + V)), 0.0), 220.0) * uGlint;
          // Foam where the water meets the bank, a thin line lapping in behind it, and a wake's rings
          float edge = (1.0 - smoothstep(0.02, 0.13, d + (h - 0.5) * 0.1)) * smoothstep(0.3, 0.55, h + 0.15);
          float lap = smoothstep(0.34, 0.16, d) * smoothstep(0.84, 0.97, sin(d * 26.0 - uTime * 1.4 + h * 6.0)) * 0.32;
          float foam = clamp(max(edge, lap) + ring * 0.7, 0.0, 1.0);
          col = mix(col, uFoam, foam * 0.85);
          float alpha = max(mix(0.5 + 0.42 * deep, 1.0, fres), foam * 0.9) * smoothstep(0.0, 0.035, d); // fades out at the waterline: no hard edge on the bank
          gl_FragColor = vec4(min(col, vec3(1.0)), alpha);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.recolour = (p) => {
    if (simple) { mat.color.set(p.water); return; }
    const u = uniforms, sky = new THREE.Color(p.sky), night = 0.2126 * sky.r + 0.7152 * sky.g + 0.0722 * sky.b < 0.1;
    u.uDeep.value.set(p.waterDeep); u.uFoam.value.set(p.foam);
    u.uShallow.value.set(p.water).lerp(u.uFoam.value, night ? 0.08 : 0.22);
    // By day the reflection runs from the pale horizon to a bluer zenith; by night the sky is near black, so the water
    // keeps its own tone toward the horizon and only darkens overhead
    if (night) { u.uHorizon.value.set(p.water).lerp(u.uFoam.value, 0.18); u.uZenith.value.copy(sky).lerp(u.uDeep.value, 0.5); }
    else { u.uHorizon.value.copy(sky).lerp(WHITE, 0.3); u.uZenith.value.set(DAY_ZENITH); }
    u.uCloud.value.copy(WHITE);
    u.uCloudAmt.value = night ? 0 : 0.55; u.uCaustic.value = night ? 0.04 : 0.14; u.uGlint.value = night ? 0.35 : 0.9;
  };
  mesh.userData.recolour(palette);
  mesh.userData.tick = (t) => { if (uniforms && !reduceMotion) uniforms.uTime.value = waterTime = t; };
  return mesh;
}
const SURFACE_ACROSS = 9; // samples across a channel's surface: enough for the bed's parabola to read as depth
const WHITE = new THREE.Color(0xffffff), DAY_ZENITH = 0x6ea6da;
const GLINT_DIR = new THREE.Vector3(30, 20, 20).normalize(); // the sun's bearing (runner.js: 30, 55, 20) brought low, where the driving camera catches its glitter

// ── Bridges ────────────────────────────────────────────────────────────
// A plank deck over each bridged crossing, rails you cannot drive through, piles into the water and a short ramp at
// each end. Cosmetic only: the height the car rides is terrain.js bridgeHeight, which these match.
const WOOD_W = 256, WOOD_H = 256;
function planks(ctx, w, h, pal) {
  const base = new THREE.Color(pal.wood), dark = base.clone().multiplyScalar(0.72), light = base.clone().multiplyScalar(1.12);
  ctx.fillStyle = "#" + base.getHexString();
  ctx.fillRect(0, 0, w, h);
  const n = 12, ph = h / n; // planks run across the deck; the texture repeats along it
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = "#" + (i % 3 === 1 ? light : i % 3 === 2 ? dark : base).clone().offsetHSL(0, 0, ((i * 7) % 5) * 0.012 - 0.024).getHexString();
    ctx.fillRect(0, i * ph + 2, w, ph - 4);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(0, i * ph, w, 2);
    // a nail at each end
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.fillRect(10, i * ph + ph / 2 - 2, 4, 4); ctx.fillRect(w - 14, i * ph + ph / 2 - 2, 4, 4);
  }
}
export function buildBridges(scene, palette) {
  const group = new THREE.Group();
  const { tex, redraw } = canvasTexture(WOOD_W, WOOD_H, planks);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  redraws.push(redraw);
  redraw(palette);
  const deckMat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
  const built = [];
  for (const c of crossings) {
    if (!c.bridge) continue;
    const r = roads[c.road];
    const at = (s) => { const t = Math.max(0, Math.min(1, s / r.len)), p = r.curve.getPointAt(t), tan = r.curve.getTangentAt(t); return { x: p.x, z: p.z, tx: tan.x, tz: tan.z, nx: -tan.z, nz: tan.x }; };
    const profile = (u) => (u <= c.halfLen ? DECK_Y : DECK_Y * (1 - (u - c.halfLen) / DECK_RAMP)); // same as terrain.js bridgeHeight
    const g = new THREE.Group();
    // The deck: a ribbon swept along the road from ramp to ramp, with skirts down both sides
    const s1 = c.s0 - c.halfLen - DECK_RAMP, s2 = c.s0 + c.halfLen + DECK_RAMP, n = Math.ceil((s2 - s1) / 0.5) + 1;
    const top = new Float32Array(n * 2 * 3), uv = new Float32Array(n * 2 * 2), idx = [];
    const skirt = [new Float32Array(n * 2 * 3), new Float32Array(n * 2 * 3)];
    for (let i = 0; i < n; i++) {
      const s = s1 + ((s2 - s1) * i) / (n - 1), p = at(s), y = profile(Math.abs(s - c.s0));
      for (const [k, side] of [[0, -1], [1, 1]]) {
        const x = p.x + p.nx * c.halfW * side, z = p.z + p.nz * c.halfW * side;
        top.set([x, y, z], (i * 2 + k) * 3);
        uv.set([k, (s - s1) / 4], (i * 2 + k) * 2);
        skirt[k].set([x, y, z, x, y - DECK_Y - 0.05, z], i * 6);
      }
      if (i < n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const mk = (verts, uvs) => { const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(verts, 3)); if (uvs) geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2)); geo.setIndex(idx); geo.computeVertexNormals(); return geo; };
    const deck = new THREE.Mesh(mk(top, uv), deckMat);
    deck.castShadow = deck.receiveShadow = true;
    g.add(deck, new THREE.Mesh(mk(skirt[0]), M.wood), new THREE.Mesh(mk(skirt[1]), M.wood));
    // Rails along both edges between the open 0.6 m at each end: posts every 1.5 m, two rails between them, a
    // collider per rail segment so the rail turns with the road
    const r1 = c.s0 - c.halfLen + 0.6, r2 = c.s0 + c.halfLen - 0.6, posts = Math.max(2, Math.round((r2 - r1) / 1.5) + 1);
    for (const side of [-1, 1]) {
      const ox = (c.halfW - 0.1) * side;
      let prev = null;
      for (let k = 0; k < posts; k++) {
        const s = r1 + ((r2 - r1) * k) / (posts - 1), p = at(s), x = p.x + p.nx * ox, z = p.z + p.nz * ox;
        g.add(box(0.12, 0.95, 0.12, M.wood, x, DECK_Y, z));
        if (prev) {
          const dx = x - prev.x, dz = z - prev.z, len = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz), mx = (x + prev.x) / 2, mz = (z + prev.z) / 2;
          for (const [h, ry] of [[0.1, DECK_Y + 0.85], [0.06, DECK_Y + 0.45]]) { const rail = box(0.1, h, len, M.wood, mx, ry, mz); rail.rotation.y = yaw; g.add(rail); }
          colliders.push(orientedBox(mx, mz, 0.12, len / 2, yaw));
        }
        prev = { x, z };
      }
    }
    // Piles at the corners, down into the water
    for (const s of [c.s0 - c.halfLen + 1.2, c.s0 + c.halfLen - 1.2]) { const p = at(s); for (const side of [-1, 1]) g.add(cyl(0.14, 0.6 + DECK_Y - 0.04, M.wood, p.x + p.nx * (c.halfW - 0.35) * side, -0.6, p.z + p.nz * (c.halfW - 0.35) * side, 8)); } // from under the bed to just under the deck, never through it
    group.add(g);
    built.push(g);
  }
  scene.add(group);
  return built;
}
