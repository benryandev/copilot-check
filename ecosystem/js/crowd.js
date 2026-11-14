// CrowdTime's tank (Builders' Row): red and green balls that fall into the shop's glass tank as new trades are placed on Strike.
// The shop's glb (shop-crowdtime.glb) has the frame, chute and shopfront; the balls are code. One InstancedMesh with a
// shared sphere and a colour per ball; the simulation is crowd-math.js. The feed is the Fill Yard's own trade stream
// (flow.js onTrade, one socket for the whole world): a trade is a ball, green for a buy (the taker bought, the yard's own
// rule), red for a sell. The tank is seeded from the trades the yard backfilled at load, already settled. The mesh is the only
// thing here that moves; it is kept out of the merge (markKeep) and its matrix is composed every frame it is awake.

import * as THREE from "../vendor/three.module.min.js";
import { modelHooks } from "./build.js";
import { markKeep } from "./freeze.js";
import { onTrade, onBackfill } from "./flow.js";
import { createTank, TANK, sideOf, topUp } from "./crowd-math.js";

// The glb's own Long and Short materials (baseColorFactor, linear): [0.1, 0.72, 0.3] and [0.88, 0.2, 0.18]
const COLOUR = { long: new THREE.Color().setRGB(0.1, 0.72, 0.3), short: new THREE.Color().setRGB(0.88, 0.2, 0.18) };
const NEAR = 110; // metres: beyond this and asleep, a new trade is placed settled instead of dropped (nobody sees it fall)
const STOP = "project-crowdtime";

let crowd = null; // { tank, mesh, group, opts }
let opts = { coarse: false, reduceMotion: false };
let pending = []; // trades that arrived before the model did

const geometryFor = (coarse) => new THREE.SphereGeometry(1, coarse ? 14 : 24, coarse ? 10 : 16);

function attach(g) {
  if (crowd) return;
  const cap = opts.coarse ? 100 : 170;
  const tank = createTank({ seed: 20261114, cap });
  const mesh = new THREE.InstancedMesh(geometryFor(opts.coarse), new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0, emissive: 0x1a1a1a }), cap + 8);
  mesh.name = "crowd_balls";
  mesh.frustumCulled = false; // the unit sphere's bounds are not the pile's
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.count = 0;
  markKeep(mesh);
  g.add(mesh);
  crowd = { tank, mesh, group: g, dirty: true, job: null };
  if (pending.length) { startSeed(topUp(pending, cap)); pending = []; }
  write();
}

// The seed settles in slices of about 3 ms a frame (crowd-math.js seedJob): the same pile as all at once, nothing drawn until it is done
const SEED_MS = 3;
function startSeed(list) { crowd.job = crowd.tank.seedJob(list); crowd.mesh.count = 0; }

const tmp = new THREE.Object3D();
function write() {
  const { tank, mesh } = crowd;
  const n = Math.min(tank.balls.length, mesh.instanceMatrix.count);
  mesh.count = n;
  for (let i = 0; i < n; i++) {
    const b = tank.balls[i], s = b.r * b.scale;
    tmp.position.set(b.x, b.y, b.z); tmp.scale.setScalar(s); tmp.updateMatrix();
    mesh.setMatrixAt(i, tmp.matrix);
    mesh.setColorAt(i, COLOUR[sideOf(b.buy)]);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  crowd.dirty = false;
}

function take(t) {
  if (!(t.usd > 0)) return;
  if (!crowd) { pending.push(t); pending = pending.slice(-80); return; }
  if (crowd.job) { crowd.tank.queue.push(t); crowd.tank.queue.splice(0, Math.max(0, crowd.tank.queue.length - 12)); return; } // the tank is still being filled: it waits its turn
  if (opts.reduceMotion) { crowd.tank.addSettled(t); crowd.dirty = true; return; }
  crowd.tank.push(t);
}

/** Register the shop's hook and the feed. Once, after buildStops (the hook runs when the glb replaces the blockout). */
export function initCrowd({ coarse = false, reduceMotion = false } = {}) {
  opts = { coarse, reduceMotion };
  modelHooks.set(STOP, attach);
  const fromEvent = (ev) => ({ usd: Number(ev.p) * Number(ev.q), buy: !ev.m });
  onTrade((ev) => { if (!ev.backfill) take(fromEvent(ev)); });
  onBackfill((fills) => {
    const list = fills.map((f) => ({ usd: f.usd, buy: f.buy }));
    if (!crowd) { pending = list.slice(-80); return; }
    if (!crowd.tank.balls.length && !crowd.job) startSeed(topUp(list, crowd.tank.cap));
  });
}

/** Every frame, from the runner's loop: step the pile while it is awake or the shop is near, and rewrite the instances only when something moved. */
export function crowdTick(dt, camera) {
  if (!crowd) return;
  const { tank, group } = crowd;
  if (crowd.job) { // filling: a few milliseconds a frame, and the balls appear when it is finished
    if (!tank.seedWork(crowd.job, SEED_MS)) return;
    crowd.job = null; crowd.dirty = true;
    if (opts.reduceMotion) for (const t of tank.queue.splice(0)) tank.addSettled(t);
    write();
    return;
  }
  if (tank.asleep && !tank.queue.length && !crowd.dirty) return;
  const p = group.position;
  const near = Math.hypot(camera.position.x - p.x, camera.position.z - p.z) < NEAR;
  if (!near) { // nobody is watching: whatever waits is placed settled, whatever is falling comes to rest
    for (const t of tank.queue.splice(0)) tank.addSettled(t);
    if (!tank.asleep) tank.settle();
    crowd.dirty = true;
  } else if (tank.step(dt)) crowd.dirty = true;
  if (crowd.dirty) write();
}

/** Test hook: where the balls are, in the shop's frame. */
export const crowdState = () => (crowd ? { balls: crowd.tank.balls.map((b) => ({ x: b.x, y: b.y, z: b.z, r: b.r, buy: b.buy, dying: b.dying })), asleep: crowd.tank.asleep, queue: crowd.tank.queue.length, tank: TANK } : null);
