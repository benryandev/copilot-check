// The car: arcade driving on a height field. It follows the ground, leaves it when the ground
// falls away faster than gravity (the jump), and squashes a little on landing.

import * as THREE from "../vendor/three.module.min.js";
import { M, paint, box, mesh, collidersNear } from "./build.js";
import { GLTFLoader } from "../vendor/GLTFLoader.js";
import { markLive } from "./freeze.js";
import { CAR_FILES, designLoader, parseCar } from "./car-design.js";
import { groundHeight, onDirt, onWater, onTarmac, besideTarmac, racewayWeight, jumpAt, WORLD, decks, deckAt, bankLevel } from "./terrain.js";

import { glowIntensity } from "./post.js";
import { boostFor, boostedTop } from "./boost-math.js";
import { topShare, accelShare, easeRate, blocksClimb, CLIMB_PROBE, GRAVITY, resolvePhysics, DEFAULT_PHYSICS, turnRate, steerSurface, hitSpeedShare, slideShare, grazeNudge, nextLevel } from "./car-math.js";
import { steerInput } from "./stick-math.js";

export const CAR_R = 1.6;
const MAX_R = 9, BRAKE = 34, ROLL = 5; // top speed, pull and steering come from the surface (car-math.js SURFACES)

// Car designs: every one shares the same wheel layout (size, spacing, height), so they all drive and sit alike.
// Each device picks one and keeps it, and the room passes it on to everyone else (car-design.js).
export const CAR_DESIGNS = CAR_FILES;
// Each glTF is fetched once, only when a car needs it; a failed fetch is dropped so the next car asks again
const loadDesign = designLoader((f) => new GLTFLoader().loadAsync(`/ecosystem/models/${f}`));
/** Start fetching a design now (a player was just announced), so its car is ready by the time it is drawn. */
export function preloadDesign(i) { loadDesign(i).catch(() => {}); }
// A painted copy of a design, for other players' cars
export async function designBody(i, colour) {
  const model = (await loadDesign(i)).scene.clone(true);
  model.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material?.name;
    if (name === "Accent") o.material = paint(colour);
    else if (name === "Tyre") o.material = M.tyre;
  });
  return model;
}

export function createCar(colour, design = 0) {
  const car = markLive(new THREE.Group(), true); // the car and everything inside it moves: never frozen (freeze.js)
  const tilt = new THREE.Group(); // pitch, roll and squash live here
  car.add(tilt);
  const A = paint(colour);
  const body = box(2.2, 0.8, 4, A, 0, 0.45, 0);
  const cabin = box(1.8, 0.75, 2, M.glass, 0, 1.25, 0.3);
  tilt.add(body, cabin, box(2.25, 0.12, 4.05, M.trim, 0, 1.2, 0));
  const wheels = [];
  for (const [x, z] of [[-1.15, -1.3], [1.15, -1.3], [-1.15, 1.3], [1.15, 1.3]]) {
    const hub = new THREE.Group();
    hub.position.set(x, 0.45, z);
    const w = mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.4, 18), M.tyre);
    w.rotation.z = Math.PI / 2;
    hub.add(w);
    tilt.add(hub);
    wheels.push({ hub, w, front: z < 0 });
  }
  const s = { x: 0, y: 0, z: 0, heading: 0, speed: 0, steer: 0, vy: 0, air: false, squash: 0, pitch: 0, roll: 0, airTime: 0, boost: 0, airHit: false, wall: false, level: 0 };
  const out = { group: car, tilt, body, wheels, s };
  out.colour = colour;
  out.design = parseCar(design) ?? 0; // what is really loaded (loadDesign maps junk to the original)
  out.ready = upgradeCar(out, colour, out.design);
  return out;
}

// Swap the box car for the Blender model once it loads (models/car.glb, made in Blender).
// Its "Accent" material takes the theme-aware accent; wheels keep steering and spinning.
async function upgradeCar(car, colour, design = 0) {
  let gltf;
  try {
    gltf = await loadDesign(design);
  } catch (err) {
    console.warn("[eco] car model", err);
    return;
  }
  const model = gltf.scene.clone(true);
  const wheels = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const name = o.material?.name;
    if (name === "Accent") o.material = paint(colour);
    else if (name === "Tyre") o.material = M.tyre;
    else if (name === "Tail") { // brake lights: lit by brakeLights() while the brake is on
      o.material = o.material.clone();
      o.material.emissive = new THREE.Color(TAIL);
      o.material.emissiveIntensity = 0;
      car.tail = o.material;
    }
  });
  for (const node of [...model.children]) {
    if (!node.name.startsWith("wheel_")) continue;
    // Pivot: steer the pivot about y, spin the wheel inside it about x
    const hub = new THREE.Group();
    hub.position.copy(node.position);
    node.position.set(0, 0, 0);
    hub.add(node);
    model.add(hub);
    wheels.push({ hub, w: node, front: node.name.endsWith("FL") || node.name.endsWith("FR") });
  }
  car.tilt.clear();
  car.tilt.add(model);
  car.wheels = wheels;
}

// Tail lamps on while braking (and off again), eased over a few frames; through the bloom at night they glow
const TAIL = 0xff3b30;
const BOOST_FLAME = 0xffa23a;
export function brakeLights(car, on, glow, boosting = false) {
  const m = car.tail;
  if (!m) return;
  const colour = boosting ? BOOST_FLAME : TAIL;
  if (m.emissive.getHex() !== colour) m.emissive.setHex(colour);
  const want = boosting ? (glow ? glowIntensity(m.emissive) * 1.3 : 2) : on ? (glow ? glowIntensity(m.emissive) : 1.4) : 0;
  m.emissiveIntensity += (want - m.emissiveIntensity) * 0.5;
}

// level: the level the mover is on across a bridge deck (colliders on the other one let it through); undefined meets them all
function pushOut(px, pz, r, level) {
  for (const k of collidersNear(px, pz, r, level)) {
    if (px < k.minX - r || px > k.maxX + r || pz < k.minZ - r || pz > k.maxZ + r) continue;
    // Into the box's own frame
    const dx = px - k.cx, dz = pz - k.cz;
    const lx = dx * k.c - dz * k.s, lz = dx * k.s + dz * k.c;
    const nx = Math.max(-k.hx, Math.min(lx, k.hx)), nz = Math.max(-k.hz, Math.min(lz, k.hz));
    const ex = lx - nx, ez = lz - nz, d2 = ex * ex + ez * ez;
    if (d2 >= r * r) continue;
    let ux, uz, qx, qz;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      ux = ex / d; uz = ez / d; qx = nx + ux * r; qz = nz + uz * r;
    } else if (k.hx - Math.abs(lx) < k.hz - Math.abs(lz)) {
      // Centre inside the box: out through the nearer side
      ux = Math.sign(lx) || 1; uz = 0; qx = ux * (k.hx + r); qz = lz;
    } else {
      ux = 0; uz = Math.sign(lz) || 1; qx = lx; qz = uz * (k.hz + r);
    }
    return {
      x: k.cx + qx * k.c + qz * k.s, z: k.cz - qx * k.s + qz * k.c,
      nx: ux * k.c + uz * k.s, nz: -ux * k.s + uz * k.c,
    };
  }
  return null;
}
export { pushOut };

export function keepInWorld(o, r) {
  const dx = o.x - WORLD.cx, dz = o.z - WORLD.cz;
  const d = Math.hypot(dx, dz);
  const lim = WORLD.radius - 8 - r;
  if (d > lim) {
    o.x = WORLD.cx + (dx * lim) / d;
    o.z = WORLD.cz + (dz * lim) / d;
    return true;
  }
  return false;
}

// The latch's argument (car-math.js nextLevel), filled in place each frame so the step allocates nothing
const LATCH = { level: 0, wasOn: false, on: false, y: 0, deckY: 0, air: false, fromBank: false };
// (ox, oz) is where the frame started: entering a footprint from an embankment's upper level takes the deck (bankLevel)
function latch(level, wasOn, dk, s, ox, oz) {
  LATCH.level = level; LATCH.wasOn = wasOn; LATCH.on = dk !== null; LATCH.y = s.y; LATCH.deckY = dk ? dk.deckY : 0; LATCH.air = s.air;
  LATCH.fromBank = dk !== null && !wasOn && bankLevel(ox, oz) === 1;
  return nextLevel(LATCH);
}

// Returns events for effects: { landed: impact speed } or null, and the surface the step used ("dirt" while wet).
// physics: resolved (car-math.js resolvePhysics, `resolved: true`) is used as is, the per-frame path with no allocation;
// a raw override object is resolved on the spot (allocating: the tools' path). {} is the defaults.
export function stepCar(car, keys, dt, physics = DEFAULT_PHYSICS) {
  const P = physics.resolved === true ? physics : resolvePhysics(physics);
  const s = car.s;
  // Across a bridge deck the ground has two levels (terrain.js groundHeight): s.level is the one the car is on, latched while it
  // is on the deck's footprint (a missing level is 0). With no deck in the world (the hub) the level is 0 and nothing reads it.
  const layered = decks.length !== 0;
  let level = layered ? s.level || 0 : 0; // the surface lookups read it too: at a crossing the arm under the car (terrain.js trackInfo)
  const dirt = onDirt(s.x, s.z, level), wet = !s.air && onWater(s.x, s.z); // the air over the river is not water
  // The surface: wading is dirt whatever the ground under the water; then the track's tarmac, the road, grass
  const surface = wet ? "dirt" : onTarmac(s.x, s.z, level) ? "tarmac" : dirt ? "dirt" : "grass";
  const tarmac = surface === "tarmac", pull = tarmac ? P.tarmac.pull : P.dirt.pull;
  // A jump boost (boost-math.js) raises the top speed for a moment and drives the car there; the brake or the river ends it
  if (s.boost > 0 && (keys.down || wet)) s.boost = 0;
  const boosting = s.boost > 0;
  let top = (tarmac ? P.tarmac.top : P.dirt.top) * topShare(dirt, dirt ? 1 : racewayWeight(s.x, s.z), wet); // grass is slow only at the Raceway (0.8 of dirt's top, beside tarmac too); water always (car-math.js)
  if (boosting) top = boostedTop(top, tarmac ? "tarmac" : "dirt");
  const throttle = s.air ? 0 : (keys.up ? 1 : 0) - (keys.down ? 1 : 0);
  if (boosting && !s.air && throttle > 0) s.speed = Math.min(top, s.speed + pull * 1.6 * dt); // the boost pays while you are on the throttle
  if (throttle > 0) s.speed += (s.speed < 0 ? BRAKE : pull * accelShare(wet)) * dt;
  else if (throttle < 0) s.speed -= (s.speed > 0 ? BRAKE : P.dirt.pull * 0.7) * dt;
  else if (!s.air) s.speed -= Math.sign(s.speed) * Math.min(Math.abs(s.speed), ROLL * dt);
  // Ease down when leaving the road or as a boost ends (out-pulls the throttle by 1 m/s², so it never creeps past top); water drags hard.
  // Not in the air: a flying car holds its speed (Ben, 5 Nov 2026), else a tarmac launch over dirt bled toward dirt's top mid-flight
  if (!s.air && s.speed > top) s.speed = Math.max(top, s.speed - easeRate(pull, wet) * dt);
  s.boost = Math.max(0, s.boost - dt);
  s.speed = Math.max(-MAX_R, s.speed);

  const steerIn = steerInput(keys); // the arrow keys, or a number from the touch stick (stick-math.js)
  s.steer += (steerIn - s.steer) * Math.min(1, dt * 10);
  const traction = Math.min(1, Math.abs(s.speed) / 8); // how much the wheels can turn the car: none at rest, all of it from 8 m/s
  const grip = s.air ? 0.15 : traction;
  const steerAs = steerSurface(surface, surface === "grass" && besideTarmac(s.x, s.z, level)); // grass beside tarmac steers as the tarmac
  s.heading += s.steer * turnRate(steerAs, Math.abs(s.speed), P) * grip * Math.sign(s.speed) * dt; // tarmac steers less at speed

  const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
  const nx = s.x + fx * s.speed * dt, nz = s.z + fz * s.speed * dt;

  let event = null;
  const ox = s.x, oz = s.z; // where this frame started, for a mid-air hit that has to be undone
  const step = Math.hypot(nx - s.x, nz - s.z);
  // Too steep to drive up (the back of a kicker, a gorge wall, the world's edge): stop like a wall. The ground is read
  // a fixed distance ahead (the frame's step when longer), so the rule holds at a crawl as well as at full speed.
  const dir = Math.sign(s.speed) || 1, probe = Math.max(step, step > 1e-4 ? CLIMB_PROBE : 0);
  const gProbe = groundHeight(s.x + fx * dir * probe, s.z + fz * dir * probe, level);
  if (!s.air && blocksClimb(gProbe - s.y, probe)) {
    s.speed *= -0.25;
  } else {
    s.x = nx;
    s.z = nz;
  }

  // The level the car meets colliders on (deck parapets, piers, walls by a deck): on a footprint the level it would latch here,
  // so it is the deck's from its first frame on it; off one, an embankment's upper half is level 1. With no deck, every collider.
  let wasOn = false, meets;
  if (layered) {
    wasOn = deckAt(ox, oz) !== null;
    const dk = deckAt(s.x, s.z);
    meets = dk ? latch(level, wasOn, dk, s, ox, oz) : bankLevel(s.x, s.z);
  }
  const hit = pushOut(s.x, s.z, CAR_R, meets);
  if (hit) {
    // The graze rule (car-math.js): k is how square-on the car meets the wall (0 along it, 1 head-on, either way round).
    // The first frame of contact keeps 0.8 of the speed at a graze down to 0.35 head-on; rubbing along afterwards
    // costs little unless the car is pushed square into it. A graze turns the car away from the wall a little, but only
    // as far as the car could steer itself (traction: none at rest), and never on a dt-0 placement, so a parked car against a
    // wall stays put.
    s.x = hit.x; s.z = hit.z;
    const k = Math.abs(fx * hit.nx + fz * hit.nz);
    const away = (Math.sign(s.speed) || 1) * Math.sign(hit.nx * fz - hit.nz * fx || 1) * traction; // turns the direction of travel toward the normal (the nose going forward, the tail reversing)
    if (!s.wall) {
      s.speed *= hitSpeedShare(k, P.graze); // one event, whatever the frame rate
      if (dt > 0) s.heading += grazeNudge(k, P.graze) * away;
    } else {
      s.speed *= slideShare(k, P.graze) ** (dt * 60); // per frame at 60 Hz, the rate the shares were tuned at: the same loss per second at any frame rate
      s.heading += grazeNudge(k, P.graze) * away * Math.min(1, dt * 10);
    }
  }
  s.wall = !!hit;
  if (keepInWorld(s, CAR_R)) s.speed *= 0.6;
  // Into the river at speed: a splash (the effects and the sound read it)
  const nowWet = !s.air && onWater(s.x, s.z); // flying over the channel is not in it; the landing frame sets this next time round
  if (nowWet && !s.wet && Math.abs(s.speed) > 3) event = { ...(event || {}), splash: Math.abs(s.speed) };
  s.wet = nowWet;

  if (layered) {
    // Which level the car is on now: off the footprint 0; onto it off the embankment's top the deck (in the air too), from below the ground;
    // on it the level it came on with. A car below a deck that flies up into it stops rising there (its roof under the deck).
    const dk = deckAt(s.x, s.z);
    s.level = level = latch(level, wasOn, dk, s, ox, oz);
    if (dk && level === 0 && s.air && s.y + 1.4 > dk.deckY - 0.6) s.vy = Math.min(s.vy, 0);
  }
  const g = groundHeight(s.x, s.z, level);
  if (s.air) {
    s.vy -= GRAVITY * dt;
    s.y += s.vy * dt;
    s.airTime += dt;
    const ramp = s.y <= g ? jumpAt(s.x, s.z) : null;
    if (ramp && g - s.y > 0.35) {
      // Came down into a ramp's face from the air (short of the far lip of the river jump): a hit, not a landing. Back out of
      // the face, bounce, no boost for this flight; keep falling, into whatever is below.
      s.x = ox; s.z = oz;
      s.speed *= -0.25;
      s.airHit = true;
      event = { hit: "ramp" };
    } else if (s.y <= g) {
      event = { landed: -s.vy, airTime: s.airTime };
      const b = boostFor(s.airTime, onDirt(s.x, s.z, level) && !onWater(s.x, s.z), s.airHit); // a clean jump pays on landing; not into the river
      if (b > 0) { s.boost = b; event.boost = b; }
      s.airHit = false;
      s.squash = Math.min(0.35, -s.vy * 0.03);
      s.y = g;
      s.vy = 0;
      s.air = false;
    }
  } else {
    const vyGround = dt > 0 ? (g - s.y) / dt : 0;
    // Ground drops away faster than we'd fall in one frame: take off with the speed we had going up
    if (s.y - g > GRAVITY * dt * dt * 2 && s.vy > 2) {
      s.air = true;
      s.airTime = 0;
      s.airHit = false;
      s.y += s.vy * dt;
      // The frame that carries the car past a lip can end inside onWater's edge (at 1/30 a 30 m/s car moves 1 m, more than
      // LIP_SETBACK): it is in the air, not in the water, so no splash and not wet
      if (s.wet && event?.splash) { s.wet = false; delete event.splash; if (!Object.keys(event).length) event = null; }
    } else {
      s.vy = vyGround;
      s.y = g;
    }
  }

  // Pitch and roll to the ground's slope; nose dips slowly in the air
  if (!s.air) {
    // The samples are read on the surface the car is on: off a footprint its level is 0, but on an embankment's upper half a
    // sample that falls on the footprint is the deck's (bankLevel, as the colliders read it), not the ground beneath it, which
    // stood a car leaving the deck on its tail for its first 1.6 m (Task 11b fault 5)
    const tl = layered && !deckAt(s.x, s.z) ? bankLevel(s.x, s.z) : level;
    const ahead = groundHeight(s.x + fx * 1.6, s.z + fz * 1.6, tl) - groundHeight(s.x - fx * 1.6, s.z - fz * 1.6, tl);
    const rx = -fz, rz = fx;
    const side = groundHeight(s.x + rx, s.z + rz, tl) - groundHeight(s.x - rx, s.z - rz, tl);
    s.pitch += (Math.atan2(ahead, 3.2) - s.pitch) * Math.min(1, dt * 12);
    s.roll += (Math.atan2(side, 2) - s.roll) * Math.min(1, dt * 12);
  } else {
    s.pitch += (-0.25 - s.pitch) * Math.min(1, dt * 1.5);
  }
  s.squash *= Math.exp(-dt * 9);

  car.group.position.set(s.x, s.y, s.z);
  car.group.rotation.y = s.heading;
  car.tilt.rotation.x = s.pitch;
  car.tilt.rotation.z = s.roll - s.steer * grip * 0.04;
  car.tilt.scale.set(1 + s.squash * 0.5, 1 - s.squash, 1 + s.squash * 0.3);
  car.wheels.forEach(({ hub, w, front }) => {
    if (front) hub.rotation.y = s.steer * 0.45;
    w.rotation.x -= (s.speed * dt) / 0.45;
  });
  return { event, dirt, wet: s.wet, fx, fz, boost: s.boost, surface };
}
