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

// A tileable value-noise texture painted once
function noiseTexture(size = 256, cells = 12) {
  const g = [];
  for (let j = 0; j < cells; j++) { g.push([]); for (let i = 0; i < cells; i++) g[j].push(Math.random()); }
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d"), img = ctx.createImageData(size, size);
  const ease = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = (x / size) * cells, fy = (y / size) * cells;
    const i0 = Math.floor(fx), j0 = Math.floor(fy), i1 = (i0 + 1) % cells, j1 = (j0 + 1) % cells;
    const sx = ease(fx - i0), sy = ease(fy - j0);
    const v = (g[j0][i0] * (1 - sx) + g[j0][i1] * sx) * (1 - sy) + (g[j1][i0] * (1 - sx) + g[j1][i1] * sx) * sy;
    const o = (y * size + x) * 4, b = Math.round(v * 255);
    img.data[o] = img.data[o + 1] = img.data[o + 2] = b; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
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
 * The water surface. Medium and High: an unlit shader with two noise layers scrolling downstream and foam at the
 * banks, under the bloom threshold in both themes. Low: a flat tinted plane. Still under reduced motion.
 */
export function buildWater(palette, { tier = "high", reduceMotion = false } = {}) {
  const lakes = waters.filter((W) => W.kind === "lake");
  const level = lakes.length ? (x, z) => (lakeMin(lakes, x, z) < WATER_PAD ? WATER_LEVEL - UNDER_LAKE : WATER_LEVEL) : () => WATER_LEVEL;
  const covered = lakes.length ? (x, z) => lakeMin(lakes, x, z) < 0 : null;
  const { geo, lakeVerts } = sweep((W) => W.half + WATER_PAD, 2, level, lakeSurfaceMesh, covered);
  const still = new Float32Array(geo.attributes.position.count);
  still.fill(1, 0, lakeVerts); // 1 on a lake: no flow streaks on still water
  geo.setAttribute("aStill", new THREE.BufferAttribute(still, 1));
  const simple = tier === "low";
  let mat, uniforms = null;
  if (simple) {
    mat = new THREE.MeshLambertMaterial({ color: palette.water, transparent: true, opacity: 0.8, depthWrite: true, side: THREE.DoubleSide });
  } else {
    uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uFlow: { value: waters[0]?.flow ?? 0.7 }, uNoise: { value: null },
      uWater: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uFoam: { value: new THREE.Color() },
      uSky: { value: new THREE.Color() }, uGlint: { value: 0.3 }, uSunDir: { value: new THREE.Vector3(30, 55, 20).normalize() }, // the sun's offset in runner.js
    }]);
    uniforms.uNoise.value = noiseTexture();
    mat = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: true, fog: true, side: THREE.DoubleSide, // writes depth: the road through a ford is under the surface and must not paint over it
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        attribute float aStill;
        varying vec2 vUv; varying vec3 vWorld; varying float vStill;
        void main() {
          vUv = uv; vStill = aStill;
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      // Ripples from two noise layers flowing downstream; a normal from the ripples' slope gives the sky's reflection at
      // low angles (Fresnel) and small sun glints, kept under the bloom threshold. Lighter shallows by the banks, a soft
      // moving foam line at the bank and thin streaks drifting down the middle.
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        uniform float uTime, uFlow, uGlint; uniform sampler2D uNoise; uniform vec3 uWater, uDeep, uFoam, uSky, uSunDir;
        varying vec2 vUv; varying vec3 vWorld; varying float vStill;
        float rip(vec2 p) {
          float v = p.y, t = uTime * uFlow;
          float a = texture2D(uNoise, vec2(p.x * 0.6 + sin(v * 3.0) * 0.05, v * 0.35 - t * 0.09)).r;
          float b = texture2D(uNoise, vec2(p.x * 1.3 + 0.37, v * 0.7 - t * 0.05)).r;
          return mix(a, b, 0.5);
        }
        void main() {
          float v = vUv.y, t = uTime * uFlow; // v: metres / 4 along a river, / 8 on a lake
          float r = rip(vUv);
          float rx = rip(vUv + vec2(0.02, 0.0)) - r, rz = rip(vUv + vec2(0.0, 0.02)) - r;
          vec3 N = normalize(vec3(-rx * 4.0, 1.0, -rz * 4.0)), Nf = normalize(vec3(-rx * 1.2, 1.0, -rz * 1.2)); // N for glints, the calmer Nf for the sky
          vec3 V = normalize(cameraPosition - vWorld);
          float across = abs(vUv.x - 0.5); // 0 mid-channel, 0.5 at the bank
          float shallow = smoothstep(0.18, 0.46, across);
          vec3 col = mix(uDeep, uWater, r);
          col = mix(col, mix(uWater, uFoam, 0.25), shallow * 0.45);
          float fres = pow(1.0 - max(dot(Nf, V), 0.0), 5.0);
          col = mix(col, uSky, clamp(fres * 0.8, 0.0, 0.5));
          float spec = pow(max(dot(reflect(-uSunDir, N), V), 0.0), 60.0);
          col += uFoam * smoothstep(0.55, 0.9, spec) * uGlint * (1.0 - 0.85 * vStill); // a lake's UVs run round its rings, so glints there stretch into lines
          float n1 = texture2D(uNoise, vec2(vUv.x * 2.1, v * 0.9 - t * 0.14)).r;
          float edge = smoothstep(0.41, 0.49, across);
          float foam = edge * smoothstep(0.42, 0.6, n1 + 0.15 * sin(v * 6.0 - t * 1.4));
          float lakeFoam = smoothstep(0.38, 0.5, across) * smoothstep(0.5, 0.62, texture2D(uNoise, vec2(vUv.x * 0.6 + sin(v * 3.0) * 0.05, v * 0.35 - t * 0.09)).r); // the original bank foam
          foam = mix(foam, lakeFoam, vStill);
          float s = texture2D(uNoise, vec2(vUv.x * 1.4 + 0.11, v * 0.05 - t * 0.11)).r;
          float runs = smoothstep(0.5, 0.7, texture2D(uNoise, vec2(vUv.x * 0.8 + 0.53, v * 0.25 - t * 0.11)).r); // breaks a streak into short runs
          float streak = (smoothstep(0.58, 0.61, s) - smoothstep(0.64, 0.67, s)) * runs * (1.0 - shallow) * (1.0 - vStill);
          col = mix(col, uFoam, max(foam * 0.8, streak * 0.3));
          gl_FragColor = vec4(min(col, vec3(0.97)), 0.84 + 0.1 * foam);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.recolour = (p) => {
    if (simple) mat.color.set(p.water);
    else {
      uniforms.uWater.value.set(p.water); uniforms.uDeep.value.set(p.waterDeep); uniforms.uFoam.value.set(p.foam); uniforms.uSky.value.set(p.sky);
      const s = uniforms.uSky.value;
      uniforms.uGlint.value = 0.2126 * s.r + 0.7152 * s.g + 0.0722 * s.b < 0.1 ? 0.12 : 0.3; // a faint moon glint by night
    }
  };
  mesh.userData.recolour(palette);
  mesh.userData.tick = (t) => { if (uniforms && !reduceMotion) uniforms.uTime.value = t; };
  return mesh;
}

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
