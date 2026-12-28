// The look (on for everyone; with ?look=0 nothing here runs and the world is drawn without it): soft contact shade where things
// meet the ground, fine detail in the grass, and the sky reflected in car paint and glass. Each has its own strength (0..1),
// set live by window.__eco.look.set({ shade, grass, shine }), so one frame can be shot with and without it.
import * as THREE from "../vendor/three.module.min.js";
import { M, colliders } from "./build.js";
import { groundHeight, waterInfo } from "./terrain.js";

export const lookWanted = (search) => new URLSearchParams(search).get("look") !== "0"; // on for everyone; ?look=0 shows the world without it

// One small tiling noise picture, made once and mip-mapped, so nothing shimmers far off and a phone pays a texture read, not
// maths: r soft blotches, g fine grain, b clouds.
const SIZE = 256;
function noiseTexture() {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const layer = (n) => {
    const g = Array.from({ length: n * n }, rand), s = (t) => t * t * (3 - 2 * t);
    return (x, y) => {
      const u = (x / SIZE) * n, v = (y / SIZE) * n, i = Math.floor(u), j = Math.floor(v), a = s(u - i), b = s(v - j);
      const at = (p, q) => g[(q % n) * n + (p % n)];
      return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    };
  };
  const r = [layer(8), layer(16), layer(32)], g = [layer(48), layer(110)], b = [layer(5), layer(11), layer(24)];
  const d = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const o = (y * SIZE + x) * 4;
    d[o] = 255 * (r[0](x, y) * 0.5 + r[1](x, y) * 0.3 + r[2](x, y) * 0.2);
    d[o + 1] = 255 * (g[0](x, y) * 0.55 + g[1](x, y) * 0.45);
    d[o + 2] = 255 * (b[0](x, y) * 0.55 + b[1](x, y) * 0.3 + b[2](x, y) * 0.15);
    d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, SIZE, SIZE);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

const SHADE = { post: [0.55, 0.5], wall: [0.62, 0.45], tree: [0.4, 2.5] }; // [darkness, reach in m] (a wall's reach grows with it)

export function createLook({ scene, car, grounds }) {
  const on = { shade: 1, grass: 1, shine: 1 };
  const u = {
    uNoise: { value: noiseTexture() }, uGrass: { value: 1 }, uShine: { value: 1 }, uShade: { value: 1 }, uShadeCol: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() }, uCloud: { value: new THREE.Color() }, uLand: { value: new THREE.Color() },
    uCloudAmt: { value: 0 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunAmt: { value: 0 }, uRim: { value: 0.4 }, uTime: { value: 0 },
  };
  let gain = 1; // no sun shadows on the phone and low tiers, so the contact shade carries a little more there

  const done = new WeakSet(); // materials already dressed (a clone starts undressed: three.js does not copy the patch)

  // ── Grass: the vertex colours keep the broad drifts; this adds what is smaller than the mesh's cells ──
  function patchGrass(m) {
    if (done.has(m)) return;
    done.add(m);
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uNoise: u.uNoise, uGrass: u.uGrass });
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vLook;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLook = (modelMatrix * vec4(transformed, 1.0)).xz;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vLook; uniform sampler2D uNoise; uniform float uGrass;")
        .replace("#include <color_fragment>", `#include <color_fragment>
          {
            float blot = texture2D(uNoise, vLook * 0.021).r, tuft = texture2D(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * vLook * 0.083).r;
            float grain = texture2D(uNoise, vLook * 0.12 + 0.31).g;
            float k = (blot - 0.5) * 0.42 + (tuft - 0.5) * 0.36 + (grain - 0.5) * 0.16;
            float dry = smoothstep(0.54, 0.68, blot) * 0.3, lush = smoothstep(0.47, 0.34, blot) * 0.4;
            vec3 g = diffuseColor.rgb * (1.0 + k);
            g = mix(g, g * vec3(1.16, 1.04, 0.78), dry);
            g = mix(g, g * vec3(0.78, 0.97, 0.86), lush);
            diffuseColor.rgb = mix(diffuseColor.rgb, g, uGrass);
          }`);
    };
    m.customProgramCacheKey = () => "look-grass";
    m.needsUpdate = true;
  }

  // ── Sky in the paint and the glass: the reflected ray's sky, as the water reads it (water.js), stronger at a glancing angle ──
  function patchShine(m, { base, edge, cloud, glint, pow = 3, over = 1, tint = 0xffffff }) {
    if (done.has(m)) return;
    done.add(m);
    const own = { uBase: { value: base }, uEdge: { value: edge }, uClouds: { value: cloud }, uGlint: { value: glint }, uPow: { value: pow }, uOver: { value: over }, uTint: { value: new THREE.Color(tint) } };
    m.onBeforeCompile = (s) => {
      for (const k of ["uNoise", "uShine", "uHorizon", "uZenith", "uCloud", "uLand", "uCloudAmt", "uSun", "uSunAmt", "uTime", "uRim"]) s.uniforms[k] = u[k];
      Object.assign(s.uniforms, own);
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
          uniform sampler2D uNoise; uniform float uShine, uCloudAmt, uSunAmt, uTime, uBase, uEdge, uClouds, uGlint, uPow, uOver;
          uniform vec3 uHorizon, uZenith, uCloud, uLand, uSun, uTint; uniform float uRim;`)
        .replace("#include <opaque_fragment>", `{
            vec3 lv = normalize(vViewPosition);
            vec3 R = inverseTransformDirection(reflect(-lv, normal), viewMatrix);
            float rim = pow(1.0 - saturate(dot(normal, lv)), uPow);
            vec3 sky = mix(uHorizon, uZenith, smoothstep(0.02, 0.75, R.y));
            float c = texture2D(uNoise, R.xz / (max(R.y, 0.0) + 0.35) * 0.16 + vec2(uTime * 0.002, 0.0)).b;
            sky = mix(sky, uCloud, smoothstep(0.5, 0.64, c) * uCloudAmt * uClouds * smoothstep(0.0, 0.2, R.y));
            sky = mix(uLand, sky, smoothstep(-0.3, 0.1, R.y));
            sky *= uTint;
            float k = min(uBase + uEdge * rim, 0.85) * uShine;
            outgoingLight = mix(outgoingLight * (1.0 - k * uOver), sky, k * uOver) + sky * k * (1.0 - uOver) * uRim;
            outgoingLight += uCloud * pow(max(dot(R, uSun), 0.0), 90.0) * uGlint * uSunAmt * uShine;
            outgoingLight = min(outgoingLight, vec3(max(1.0, max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b)))));
          }
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => "look-shine";
    m.needsUpdate = true;
  }

  // ── Contact shade: one mesh of soft dark footprints laid on the ground, one draw call ──
  const shadeMat = (strength) => new THREE.ShaderMaterial({
    uniforms: { uShade: u.uShade, uShadeCol: u.uShadeCol, uOwn: strength, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) },
    transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    vertexShader: `
      #include <common>
      #include <fog_pars_vertex>
      attribute vec2 aAt; attribute vec4 aBox; varying vec2 vAt; varying vec4 vBox;
      void main() {
        vAt = aAt; vBox = aBox;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uShade, uOwn; uniform vec3 uShadeCol; varying vec2 vAt; varying vec4 vBox;
      void main() {
        float d = length(max(abs(vAt) - vBox.xy, 0.0)) / vBox.z, k = max(1.0 - d, 0.0);
        float a = vBox.w * k * k * (1.5 - 0.5 * k) * uShade * uOwn;
        a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
        if (a < 0.004) discard;
        gl_FragColor = vec4(uShadeCol, min(a, 0.85));
        #include <colorspace_fragment>
      }`,
  });
  // A grid over a footprint `hx` by `hz` plus its reach, no cell wider than about 3 m so it follows the ground
  function lines(h, reach) {
    const inner = Math.max(1, Math.ceil((2 * h) / 3.5)), out = [], w = h + reach;
    for (let i = 0; i <= inner + 1; i++) out.push(-w + (2 * w * i) / (inner + 1));
    return out;
  }
  function footprints(list, heightAt) {
    const pos = [], at = [], bx = [], idx = [];
    for (const f of list) {
      const xs = f.round ? [-f.reach, 0, f.reach] : lines(f.hx, f.reach), zs = f.round ? xs : lines(f.hz, f.reach), start = pos.length / 3;
      for (const lz of zs) for (const lx of xs) {
        const x = f.cx + lx * f.c + lz * f.s, z = f.cz - lx * f.s + lz * f.c;
        pos.push(x, heightAt(x, z) + 0.03, z); at.push(lx, lz); bx.push(f.hx, f.hz, f.reach, f.dark);
      }
      for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
        const a = start + j * xs.length + i, b = a + 1, c = a + xs.length, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aAt", new THREE.Float32BufferAttribute(at, 2));
    g.setAttribute("aBox", new THREE.Float32BufferAttribute(bx, 4));
    g.setIndex(idx);
    return g;
  }
  // A bridge's rails stand over the water, not on the ground: nothing to shade
  const overWater = (k) => [-1, 0, 1].some((e) => { const l = e * (k.hx > k.hz ? k.hx : k.hz), long = k.hx > k.hz, w = waterInfo(k.cx + l * (long ? k.c : k.s), k.cz + l * (long ? -k.s : k.c)); return w && w.d < w.half + (Math.min(k.hx, k.hz) < 0.4 ? 7 : 1); });
  let shade = null, counts = null;
  /** Lay the footprints, once the models have landed and the colliders are final. */
  function layShade() {
    const list = [];
    for (const k of colliders) {
      if (k.level === 1 || !(k.minX <= k.maxX) || overWater(k)) continue;
      if (k.tree) { const s = k.hx / 0.3; list.push({ cx: k.cx, cz: k.cz, c: 1, s: 0, hx: 0, hz: 0, round: true, dark: SHADE.tree[0], reach: SHADE.tree[1] * s }); continue; }
      const small = Math.max(k.hx, k.hz) < 0.6, thin = Math.min(k.hx, k.hz);
      const [dark, reach] = small ? SHADE.post : SHADE.wall;
      list.push({ cx: k.cx, cz: k.cz, c: k.c, s: k.s, hx: k.hx + (small ? 0 : 0.2), hz: k.hz + (small ? 0 : 0.2), dark, reach: small ? reach : reach + Math.min(1.9, thin * 0.6) });
    }
    if (shade) { scene.remove(shade); shade.geometry.dispose(); }
    shade = new THREE.Mesh(footprints(list, (x, z) => groundHeight(x, z, 0)), shadeMat({ value: 1 }));
    shade.name = "look-shade"; shade.renderOrder = 1.5; shade.frustumCulled = false; // over the dirt, under the tarmac's lines and every label
    shade.userData.keep = true; shade.matrixAutoUpdate = false;
    scene.add(shade); apply();
    counts = { footprints: list.length, triangles: shade.geometry.index.count / 3 };
  }

  // The car's own: rides the ground under it, and thins out as the car leaves it
  const carShade = () => {
  const own = { value: 1 }, blob = new THREE.Mesh(footprints([{ cx: 0, cz: 0, c: 1, s: 0, hx: 0.85, hz: 1.55, reach: 0.95, dark: 0.78 }], () => 0), shadeMat(own));
  blob.name = "look-car-shade"; blob.renderOrder = 1.6; blob.frustumCulled = false; blob.rotation.order = "YXZ";
  blob.userData.live = "deep"; blob.userData.keep = true;
  scene.add(blob);
  return { blob, own };
  };
  const mine = carShade(), others = new Map(); // other players' cars: one each, made as they arrive, gone when they leave
  function place({ blob, own }, x, y, z, heading, pitch, roll, up, hide) {
    blob.position.set(x, y, z); blob.rotation.set(pitch, heading, roll);
    own.value = Math.max(0, 1 - up / 3.5); blob.visible = !hide && own.value > 0;
  }

  for (const g of grounds) g?.traverse?.((o) => { const m = o.material; if (m?.isMeshLambertMaterial && m.vertexColors && !m.map && !m.flatShading && !o.isInstancedMesh) patchGrass(m); });
  patchShine(M.glass, { base: 0.55, edge: 0.4, cloud: 0.7, glint: 0.4, tint: 0x9fc4e6 });
  const patchCar = (group = car.group) => group.traverse((o) => {
    const m = o.material;
    if (m?.userData?.accent) patchShine(m, { base: 0.015, edge: 0.62, cloud: 1, glint: 0.4, pow: 4, over: 0.05 });
    else if (m?.name === "Glass") patchShine(m, { base: 0.36, edge: 0.45, cloud: 1, glint: 0.7, tint: 0xd4e4f4 });
  });

  const apply = () => { if (shade) shade.visible = on.shade > 0; u.uShade.value = on.shade * gain; u.uGrass.value = on.grass; u.uShine.value = on.shine; };
  apply();
  return {
    layShade, patchCar,
    set(v) { Object.assign(on, v); apply(); return { ...on }; },
    tier(shadows) { gain = shadows ? 1 : 1.25; apply(); },
    recolour(p, dark) {
      const sky = new THREE.Color(p.sky), white = new THREE.Color(0xffffff);
      u.uShadeCol.value.set(dark ? 0x020406 : 0x10180f);
      if (dark) { u.uHorizon.value.set(0x6d8fbd); u.uZenith.value.set(0x101b2b); u.uCloud.value.set(0x8fa6c8); u.uLand.value.set(0x0a1210); }
      else { u.uHorizon.value.copy(sky).lerp(white, 0.35); u.uZenith.value.set(0x5f9fd8); u.uCloud.value.copy(white); u.uLand.value.set(0x4d5c69); }
      u.uCloudAmt.value = dark ? 0.12 : 0.85; u.uRim.value = dark ? 1 : 0.34; u.uSunAmt.value = dark ? 0.35 : 1;
      u.uSun.value.set(30, 55, 20).normalize(); // the sun stands this far off the car wherever it goes (runner.js placeCamera)
    },
    tick(t, peers = []) {
      u.uTime.value = t;
      const s = car.s, y = s.air ? groundHeight(s.x, s.z, s.level) : s.y, up = Math.max(0, s.y - y);
      place(mine, s.x, y, s.z, s.heading, s.air ? 0 : s.pitch, s.air ? 0 : s.roll, up, s.wet);
      const here = new Set();
      for (const p of peers) {
        const g = p.car?.group;
        if (!g?.parent) continue;
        here.add(g);
        if (!others.has(g)) { others.set(g, carShade()); patchCar(g); }
        const y = p.car.ground ?? g.position.y;
        place(others.get(g), g.position.x, y, g.position.z, g.rotation.y, g.rotation.x, g.rotation.z, Math.max(0, g.position.y - y), !g.visible);
      }
      for (const [g, o] of others) if (!here.has(g)) { scene.remove(o.blob); o.blob.geometry.dispose(); o.blob.material.dispose(); others.delete(g); }
    },
    stats: () => counts,
  };
}
