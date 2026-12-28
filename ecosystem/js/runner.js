// The world's runner: scene assembly, input, camera, sheets and the frame loop. main.js runs it with the hub's entry
// (entries.js); every track is in this one world (tracks-in-world), so there is no other page.

import * as THREE from "../vendor/three.module.min.js";
import { parseDeepLink, stopUrl } from "./deeplink-math.js";
import { guidesForStop } from "./guides.js";
import { mountGuide, closeGuide, onPopState, rewriteLinks, guideLinkText } from "./guide-sheet.js";
import { fetchLive, fetchKlines, fetchFunding, labelFor } from "./data.js";
import { normaliseFunding, pollDue } from "./windsock-math.js";
import { chaseFrame, behindLine, underDeckCamera, UNDER_DECK, followCamera } from "./camera-math.js";
import { shownTrackName, roadEndName, visitorFlags, trackLabel, gateOpen, isHidden, hiddenDistrict } from "./track-math.js";
import { buildGround, buildRoads, buildJumps, buildPlazas, groundHeight, roadInfo, roads, jumps, WORLD, inRaceway, trackDistance, raceGates, WATER_LEVEL, jumpAt, riverInfo, setRidgeSeries, onRidge, ridgeSeries, districts, stops, trackDef, configureTerrain, racewayOf, setActiveTrack, tracks, gatesOf, racewayName, shownRacewayName, trackName, decks, deckAt, placeLevel, bankLevel } from "./terrain.js";
import { deckBoxes } from "./overpass-math.js";
import { activeFor } from "./track-switch-math.js";
import { buildWater, buildRiverBed, buildBridges, waterRing } from "./water.js";
import { buildOverpass } from "./overpass.js";
import { stuntPose, stuntLook, stuntStep, stuntTakeoff, stuntEase } from "./stunt-math.js";
import { initStick } from "./stick.js";
import { initGamepad } from "./gamepad.js";
import { FOCUS, focusPose, focusBlend, nearBoard, atMarker } from "./focus-math.js";
import { boardImage, shareBoard, shareCaption } from "./board-share.js";
import { brandFor } from "./sponsor-math.js"; // the saved image's band in the track sponsor's colours, as the board's header
import { footStep } from "./hud-math.js";
import { buildBlimp } from "./blimp.js";
import { buildRidge } from "./ridge.js";
import { buildWindsocks } from "./windsocks.js";
import { buildKerbs, buildLamps, buildBollards } from "./furniture.js";
import { createGrass, createDust, createFireworks } from "./effects.js";
import { createSky } from "./sky.js";
import { createLook, lookWanted } from "./look.js";
import {
  M, animated, pads, crates, boards, colliders, collidersNear, collidersChanged, districtGroups,
  buildStops, buildBoard, buildRoadSigns, addCrates, addProps, recolourMaterials, setTicker, modelsReady, groupFor, orientedBox,
} from "./build.js";
import { buildStands } from "./stands.js";
import { buildEnzoDress } from "./enzo-dress.js";
import { buildLagoonDress } from "./lagoon-dress.js";
import { buildWorldTrees, treeDensity } from "./trees.js";
import { createCar, stepCar, pushOut, keepInWorld, CAR_R, brakeLights } from "./car.js";
import { myCarDesign } from "./car-design.js";
import { tint } from "./colours.js";
import { buildRaceway, formatTime, boardPose, boardCanvas, boardMarker, boardIds, nearestBoard } from "./raceway.js";
import { celebrationNote, raceTrackHere, placeName } from "./race-live-math.js";
import { celebrateOnce, takeKey, heldKey, KEY_STORE } from "./race-post.js";
import { setBoardKey, pageStage } from "./race.js";
import { createSound } from "./sound.js";
import { initRaceLive, raceEvent, raceLiveTick, onLap, raceLocked, raceOnGrid, raceLiveState, redrawRaceButtons, injectRaceLive, raceReset, raceError } from "./race-live.js";
import { initRace, raceTick, raceHud, raceCancel, raceRefresh, fetchTop, raceBoard, onBoard, toStart, lapRunning, ghostPreview, refreshGhost, deviceBest, ghostShown, setGhostPref, openBest, onTrackChange } from "./race.js";
import { trackMapGroup, trackCountLine, placeCount, nextTab, mapTracks } from "./map-math.js";
import { initCrowd, crowdTick, crowdState } from "./crowd.js";
import { buildYard, flowTick, yardValues, onYardStats, injectFills, injectDegen } from "./flow.js";
import { buildDegen, degenTick, degenDebug } from "./degen.js";
import { initMonuments, applyMonuments, monumentsTick, monumentValues, onMonumentStats, injectSlpFills, monumentsState } from "./monuments.js";
import { initPeers, sendPose, peersTick, peersState, onPeers, setPeerName, injectPeers, movePeer, sendEmote, peerGroup, peerCars, closePeers, peersConnects, setOthersPref, othersChoiceNow } from "./peers.js";
import { initEmotes, openEmotes, closeEmotes, toggleEmotes, emoteKeydown, showBubble, emoteTick, activeEmotes } from "./emote.js";
import { loader, paint, wantsArrival, startArrival } from "./arrive.js";
import { trackFlight } from "./entries.js";
import { createPost, toGlow } from "./post.js";
import { initArcade, openArcade, arcadeOpen, injectArcadeBoard } from "./arcade.js";
import { createFps } from "./fps.js";
import { TIERS, startTier, nextTier, SLOW_MS, WINDOW } from "./quality-math.js";
import { isFestive, snowCount, TREE, treeTop } from "./festive-math.js";
import { buildFestiveTree, createSnow } from "./festive.js";
import { markLive, freezeStatic } from "./freeze.js";
import { mergeStatic, collapseStatic, disposeOrphans, pruneEmpty } from "./merge.js";

// The body below is the hub's world as it was in main.js, wrapped: `entry` (entries.js) says which world it builds, where
// the car starts, how the visitor arrives and which of the hub's builders run. Once per page.
export async function runWorld(entry) {
  // A hidden track (track-math.js isHidden: Circuito Enzo until it opens) is in the world but not on the Map or in its count,
  // except on localhost or with ?enzo=1 and the organiser's key
  const SHOWN = visitorFlags(); // with the organiser's key beside ?enzo=1 (track-math.js visitorFlags)
  const shownTracks = () => mapTracks(tracks(), SHOWN);
  if (entry.terrain) configureTerrain(entry.terrain); // an entry with a world of its own; the hub's configures itself at load (terrain.js)

  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = matchMedia("(pointer: coarse)").matches;

  // The Christmas dressing (festive-math.js): the hub's, between its dates; ?xmas=1 shows it on any date and ?xmas=0 leaves it off. Looks only
  const festive = entry.kind === "hub" && isFestive(Date.now(), new URLSearchParams(location.search).get("xmas"));

  // ── Palettes ──────────────────────────────────────────────────────────
  const PALETTE = {
    light: {
      sky: 0xcfe0ec, grassA: 0x93bb6c, grassB: 0x75a056, grassBase: 0x4f7d3b, grassTip: 0xaed383,
      dirt: 0xf6ead6, dirtTop: 0xc9a97e, dirtSide: 0xa9896a, dust: 0xd9c5a3, plaza: 0xeef1f4, cobbleA: 0xded6c8, cobbleB: 0xcbc1b0, mortar: 0xb3a894,
      build: 0xf5f6f8, trim: 0x0d0d0d, wood: 0x8a6a48,
      water: 0x4fa3c7, waterDeep: 0x2b6f93, foam: 0xeaf6fb, spray: 0xdff1f8, mud: 0x8a7a5c, tarmac: 0x4a4e55, tarmacLine: 0xf4f4f2, blimp: "#d6dbe1",
      panel: "#ffffff", text: "#0d0d0d", sub: "#4b5563", signBoard: "#f3e9d8", signInk: "#2b2118", snow: 0xf4f8fc,
    },
    dark: {
      sky: 0x0b1016, grassA: 0x2d4b2a, grassB: 0x223a20, grassBase: 0x182a16, grassTip: 0x406c37,
      dirt: 0x9b8770, dirtTop: 0x6e5a43, dirtSide: 0x56462f, dust: 0x7a6a56, plaza: 0x181c21, cobbleA: 0x2b3139, cobbleB: 0x222730, mortar: 0x15181d,
      build: 0x252a31, trim: 0xf9fafb, wood: 0x5e4631,
      water: 0x1b3a52, waterDeep: 0x0f2435, foam: 0x7f9fb4, spray: 0x9fb8c8, mud: 0x3f3a2c, tarmac: 0x24272c, tarmacLine: 0xd9d9d4, blimp: "#8d949c",
      panel: "#15191e", text: "#f9fafb", sub: "#9ca3af", signBoard: "#2a241c", signInk: "#f3e9d8", snow: 0xb4c5da,
    },
  };
  let dark = root.classList.contains("dark");
  const pal = () => (dark ? PALETTE.dark : PALETTE.light);

  // ── Quality tiers (quality-math.js) ───────────────────────────────────
  // The saved choice from the Graphics setting, else a touch screen starts on phone and anything else on high; the auto
  // rule below only ever steps down from there
  let qualityPref = (() => { try { return localStorage.getItem("eco-quality") || "auto"; } catch { return "auto"; } })();
  let tierName = startTier(qualityPref, coarse);
  const tier = () => TIERS[tierName];

  // ── Renderer, scene, camera, lights ───────────────────────────────────
  const canvas = $("world");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 320);
  const post = createPost(renderer, scene, camera);
  const fps = createFps({ renderer, tier: () => tierName }); // ?fps=1: the frame-time readout (fps.js), nothing otherwise
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8892a0, 1.1);
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 160 });
  sun.shadow.bias = -0.0005;
  scene.add(hemi, sun, sun.target);
  markLive(sun); markLive(sun.target); // the sun follows the car (placeCamera); the matrix freeze (freeze.js) leaves live objects alone

  // ── World ─────────────────────────────────────────────────────────────
  // Built in steps with a painted frame between them, so the loader reports real progress
  const load = loader(5);
  // The loader's first three steps say what this world builds
  const STEPS = ["Laying the roads", "Raising the districts", "Marking out the raceway"];
  await load.step(STEPS[0]);
  // Ground segments grow with the world (it reached past Partners for the raceway), same density where anything is built;
  // buildGround spaces its lines wider in the plain band past the roads and tracks
  let ground = buildGround(Math.round((tier().ground * WORLD.radius) / 280), pal());
  const roadMesh = buildRoads(pal());
  const jumpMesh = buildJumps(pal());
  const plazaMesh = entry.builders.districts ? buildPlazas(pal()) : null;
  const kerbMesh = entry.builders.furniture ? buildKerbs(scene, pal()) : null; // plaza furniture: the stone kerb ring at every rim (furniture.js); adds itself to the scene
  const ridgeMesh = entry.builders.ridge ? buildRidge(scene, pal()) : null; // Chart Ridge: flat until the first candles land (ridge.js); adds itself to the scene
  const windsocks = entry.builders.windsocks ? buildWindsocks(scene, pal(), { reduceMotion }) : null; // funding windsocks on the Perps spoke: grey and limp until the first comparison lands (windsocks.js)
  const bedMesh = buildRiverBed(pal()); // the river channel at a fine spacing; the water itself is built per tier below
  const overpassMesh = buildOverpass(pal()); // a bridge deck's embankments, abutments, slab, parapets and piers (overpass.js); null with no deck
  let waterMesh = null;
  scene.add(...[ground, roadMesh, jumpMesh, plazaMesh, bedMesh, overpassMesh].filter(Boolean));
  const sky = createSky({ reduceMotion });
  scene.add(sky);
  await load.step(STEPS[1]);
  if (entry.builders.stops) { initCrowd({ coarse, reduceMotion }); buildStops(scene); } // initCrowd first: the shop's hook is read when its glb lands
  if (entry.builders.furniture) buildLamps(scene); // plaza furniture: a lamp beside every pad (needs the pads and the buildings' colliders)
  if (entry.builders.monuments) initMonuments({ coarse, reduceMotion }); // the live centrepieces (monuments.js): attach to the pads' groups, poll the SLP fills
  if (entry.builders.furniture) buildBollards(scene); // and bollards either side of every road mouth
  if (entry.builders.signs) buildRoadSigns(scene);
  const treeBelts = []; // the hub scatters its trees after the boards
  if (entry.builders.props) addProps(scene, { planters: tier().planters }); // includes the plaza benches and planters (furniture-math.js)
  await load.step(STEPS[2]);
  // Every track's raceway (raceway.js), each in its own group: the district its road leaves from ("raceway" for RealFi,
  // "lagoon"). cullDistricts measures each group to its own track (userData.track).
  // A track hidden from this visitor stands behind a hoarding (build.js buildHoarding) with its gantry, tower, arch and stand
  // built all the same: what shows over the fence is left to be wondered at (Ben, 12 Nov 2026: "could create some speculation").
  const racewayGroups = entry.builders.raceway ? tracks().map((t) => {
    const g = groupFor(scene, roads.find((r) => r.kind === "track" && r.track === t.id)?.from ?? "raceway");
    g.userData.track = t.id;
    buildRaceway(g, t, gatesOf(t.id));
    return g;
  }) : [];
  // The grandstands (stands.js): each track's own list, in its raceway's group (none at RealFi); one collider box each, the
  // crowd's sway a uniform a frame
  const stands = entry.builders.stands ? racewayGroups.map((g) => { const t = tracks().find((x) => x.id === g.userData.track); return buildStands(g, t, pal(), { reduceMotion }); }).filter(Boolean) : [];
  for (const st of stands) { colliders.push(...st.userData.boxes.map((b) => orientedBox(b.cx, b.cz, b.hx, b.hz, b.yaw))); if (st.userData.tick) animated.push(st.userData.tick); }
  // A track's trackside models (enzo-dress.js: Circuito Enzo's kerbs, timing tower, banner arch and cypresses, for a track with a
  // `dress` field; lagoon-dress.js: the Lagoon's lighthouse, for a lighthouse `landmark`), in its raceway's group; each solid
  // piece a collider, built before the trees so they keep clear of it; the lighthouse's beam turns each frame
  const dressings = entry.builders.raceway ? racewayGroups.flatMap((g) => {
    const t = tracks().find((x) => x.id === g.userData.track);
    const ds = [t?.dress ? buildEnzoDress(t, brandFor(t.sponsor), pal(), { snow: festive }) : null, t ? buildLagoonDress(t, pal(), { reduceMotion }) : null].filter(Boolean);
    for (const d of ds) {
      g.add(d);
      colliders.push(...d.userData.boxes.map((b) => Object.assign(orientedBox(b.cx, b.cz, b.hx, b.hz, b.yaw), b.top === undefined ? {} : { top: b.top })));
      if (d.userData.tick) animated.push(d.userData.tick);
    }
    return ds;
  }) : [];
  if (trackDef()) document.querySelectorAll("[data-track-name]").forEach((el) => { el.textContent = trackLabel(trackDef().id, tracks(), visitorFlags()); }); // the race sheets' and prompts' eyebrows
  if (entry.builders.yard) buildYard();
  if (entry.builders.bridges) buildBridges(scene, pal());

  let live = null;
  const getLive = () => live;
  if (entry.builders.boards) Object.keys(districts()).forEach((k) => buildBoard(scene, k, getLive));
  const blimp = entry.builders.blimp ? buildBlimp(scene, pal(), { reduceMotion, livery: festive ? "christmas" : "night" }) : null; // the Strike blimp: brand only, no figures (Ben, 2 Nov)
  // The hub's trees (trees.js, tracks-in-world Task 7): over the open ground, thicker round the Lagoon, every drawn trunk solid.
  // Built after everything else solid, so they keep clear of every collider already placed (signposts, boards, stands).
  if (entry.kind === "hub") {
    const woods = buildWorldTrees(scene, pal(), { density: treeDensity(tierName), near: collidersNear, snow: festive });
    treeBelts.push(woods);
    colliders.push(...woods.userData.boxes);
    collidersChanged();
  }
  // The Christmas tree on the HQ plaza, after everything that keeps clear of colliders, so nothing else moves for it
  const festiveTree = festive ? buildFestiveTree(pal(), groundHeight(TREE.x, TREE.z)) : null;
  if (festiveTree) {
    groupFor(scene, "hub").add(festiveTree);
    colliders.push(Object.assign(orientedBox(TREE.x, TREE.z, TREE.solid, TREE.solid, 0), { top: treeTop() }));
    collidersChanged();
    if (!reduceMotion) animated.push(festiveTree.userData.tick);
  }

  let grass = null, dust = null, spray = null, snow = null; // spray: the river's white dust; snow: falling, under the Christmas dressing
  let sprayCount = 0; // QA counter
  const fireworks = reduceMotion ? null : createFireworks(); // a new #1 on the Raceway
  // Sound: synthesised, on after the first click, mute chip in the HUD. Silent under automation unless ?sound=1 asks.
  const soundParam = new URLSearchParams(location.search).get("sound");
  const sound = createSound({ enabled: soundParam === "1" || (soundParam !== "0" && !navigator.webdriver) });
  if (entry.builders.yard) buildDegen(scene, { tierName, sound }); // the 1001x boards on the Fill Yard's far rim (degen.js)
  const onCobbles = (x, z) => Object.values(districts()).some((d) => d.plaza !== false && d.centre && Math.hypot(x - d.centre[0], z - d.centre[1]) < d.radius);
  if (fireworks) scene.add(fireworks);
  function applyTier() {
    const t = tier();
    renderer.setPixelRatio(Math.min(devicePixelRatio, t.ratio));
    sky.userData.setScale(Math.min(devicePixelRatio, t.ratio));
    renderer.shadowMap.enabled = t.shadow > 0;
    sun.castShadow = t.shadow > 0;
    if (t.shadow) {
      sun.shadow.mapSize.set(t.shadow, t.shadow);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    if (grass) { scene.remove(grass); grass.geometry.dispose(); grass.material.dispose(); }
    grass = createGrass(t.grass, pal(), !reduceMotion);
    scene.add(grass);
    freezeStatic(grass); // the tier's new pieces sit at the origin for good, like everything frozen below
    if (dust) { scene.remove(dust); dust.geometry.dispose(); dust.material.dispose(); }
    dust = createDust(t.dust, pal(), festive ? "snow" : "dust");
    scene.add(dust);
    freezeStatic(dust);
    if (spray) { scene.remove(spray); spray.geometry.dispose(); spray.material.dispose(); }
    spray = createDust(Math.round(t.dust / 2), pal(), "spray");
    scene.add(spray);
    freezeStatic(spray);
    if (snow) { scene.remove(snow); snow.geometry.dispose(); snow.material.dispose(); snow = null; }
    if (festive && snowCount(tierName, reduceMotion)) {
      snow = createSnow(snowCount(tierName), pal());
      snow.userData.recolour(pal(), dark);
      scene.add(snow);
      freezeStatic(snow);
    }
    if (waterMesh) { scene.remove(waterMesh); waterMesh.geometry.dispose(); waterMesh.material.dispose(); }
    waterMesh = buildWater(pal(), { tier: tierName, reduceMotion });
    scene.add(waterMesh);
    freezeStatic(waterMesh);
    treeBelts.forEach((b) => b.userData.setDensity(treeDensity(tierName))); // half the trees on the phone and low tiers
    collidersChanged(); // setDensity rewrote the trunk boxes' bounds in place
    post.enable(t.bloom);
    look?.tier(t.shadow > 0);
    resize();
    document.querySelectorAll("[data-quality]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.quality === qualityPref)));
  }

  // ── Car ───────────────────────────────────────────────────────────────
  // Our design: picked once per device and saved (eco-car); ?car=0..3 pins one for testing without touching the saved pick,
  // and saves it when the owner link (#owner=) is opened with it. Read here, before initPeers stores the token and clears the hash.
  const myCar = myCarDesign({ getStore: () => localStorage, pinned: new URLSearchParams(location.search).get("car"),
    save: new URLSearchParams(location.hash.slice(1)).has("owner") });
  const car = createCar(entry.carColour, myCar); // the hub green (entries.js)
  scene.add(car.group);
  { const { x, z } = entry.spawn, level = placeLevel(x, z); Object.assign(car.s, { x, z, heading: entry.spawn.heading, level, y: groundHeight(x, z, level) }); } // on level 0 under any deck

  // Ground shade, grass grain, and sky in paint and glass (look.js); ?look=0 turns it off
  const look = lookWanted(location.search) ? createLook({ scene, car, grounds: [ground, bedMesh, overpassMesh, ridgeMesh] }) : null;
  if (look) { car.ready.then(look.patchCar); modelsReady().then(look.layShade); }

  // ── Theme ─────────────────────────────────────────────────────────────
  function applyTheme() {
    const p = pal();
    sound.setNight(dark);
    root.classList.toggle("dark", dark);
    root.classList.toggle("light", !dark);
    // The sun turns into a moon (the toggle from the Check page): the rays fade in CSS, the disc's path swaps here
    const themeLabel = `Switch to ${dark ? "light" : "dark"} theme`;
    $("theme").setAttribute("aria-label", themeLabel);
    $("theme").title = themeLabel;
    $("theme").querySelector(".theme-toggle-path").setAttribute("d", dark ? "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" : "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z");
    document.querySelectorAll("[data-dark]").forEach((b) => b.setAttribute("aria-checked", String(dark)));
    scene.background = new THREE.Color(p.sky);
    scene.fog = new THREE.Fog(p.sky, 90, 240);
    hemi.intensity = dark ? 0.55 : 1.1;
    sun.intensity = dark ? 0.9 : 1.6;
    // Warm sunlight against a cool sky's fill by day, so the shaded sides read blue-grey, not grey; cool moonlight by night
    sun.color.set(dark ? 0xc9d8ff : 0xfff0d2);
    hemi.color.set(dark ? 0xa9bbdc : 0xdfeaff);
    hemi.groundColor.set(dark ? 0x6f7a8c : 0x97a08c);
    recolourMaterials(p, dark, post.on);
    look?.recolour(p, dark);
    sky.userData.setNight(dark);
    sky.userData.setHorizon(p.sky);
    // With bloom on, every pad ring is pushed to the same glow luminance whatever its district colour; without it they stay as tinted
    if (post.on) pads.forEach((pd) => toGlow(pd.ring.material.color));
    // (dark and the bloom's state for what glows at night: the bridge's strips and the Enzo dressing's, as recolourMaterials lights the accents)
    [ground, roadMesh, jumpMesh, plazaMesh, kerbMesh, bedMesh, overpassMesh, waterMesh, grass, dust, spray, snow, festiveTree, ridgeMesh, windsocks, ...stands, ...treeBelts, ...dressings].forEach((o) => o?.userData.recolour?.(p, dark, post.on));
  }
  // The top bar's toggle and the Dark theme switch in Map view's Settings are one control
  [$("theme"), ...document.querySelectorAll("[data-dark]")].forEach((b) => b.addEventListener("click", () => {
    dark = !dark;
    try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch {}
    applyTheme();
  }));

  // ── Input ─────────────────────────────────────────────────────────────
  const keys = { up: false, down: false, left: false, right: false };
  const NO_KEYS = { up: false, down: false, left: false, right: false }; // what the car sees while locked on a race grid
  const KEYMAP = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
  let paused = true;
  addEventListener("keydown", (e) => {
    // M toggles Map view (asked for on the forum); not while typing, and not over another sheet
    if (e.code === "KeyM" && !e.metaKey && !e.ctrlKey && !e.altKey && !["INPUT", "TEXTAREA", "SELECT"].includes(e.target?.tagName)) {
      const map = $("map");
      if (map.open) { e.preventDefault(); map.close(); return; }
      if (!anyOpen() || $("intro").open) { e.preventDefault(); openMap(); return; }
    }
    if (anyOpen()) return;
    // Emotes: E opens the row; while it is open the digits, arrows, Enter and Escape are its
    if (emoteKeydown(e)) { e.preventDefault(); return; }
    if (e.code === "KeyE" && !e.metaKey && !e.ctrlKey && !e.altKey && !["INPUT", "TEXTAREA", "SELECT"].includes(e.target?.tagName)) { e.preventDefault(); toggleEmotes(); return; }
    if (focus.on && (e.code === "Escape" || KEYMAP[e.code])) { e.preventDefault(); focusEnd(); return; } // zoomed on the board: Escape or a driving key brings the camera back
    const k = KEYMAP[e.code];
    if (k) { keys[k] = true; e.preventDefault(); }
    if ((e.code === "Enter" || e.code === "Space") && activePad) { e.preventDefault(); openStop(activePad.stop); }
  });
  addEventListener("keyup", (e) => { const k = KEYMAP[e.code]; if (k) keys[k] = false; });
  addEventListener("blur", releaseKeys);

  if (coarse || "ontouchstart" in window) $("touch").hidden = false;
  // iOS: a second tap within 300 ms anywhere is a double-tap zoom, and there is no gesture back from it. The CSS hint
  // (touch-action) should stop it; this is the belt to those braces. Only the second tap is swallowed, so single taps,
  // clicks and links still work. Pinch is refused too.
  let lastTap = 0;
  document.addEventListener("touchend", (e) => {
    const now = performance.now();
    if (now - lastTap < 300 && e.touches.length === 0) e.preventDefault();
    lastTap = now;
  }, { passive: false, capture: true });
  for (const ev of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  document.querySelectorAll(".pad-btn").forEach((btn) => {
    const k = btn.dataset.key;
    const on = (e) => { e.preventDefault(); btn.setPointerCapture?.(e.pointerId); keys[k] = true; btn.classList.add("is-down"); };
    const off = () => { keys[k] = false; btn.classList.remove("is-down"); };
    btn.addEventListener("pointerdown", on);
    btn.addEventListener("pointerup", off);
    btn.addEventListener("pointercancel", off);
    btn.addEventListener("lostpointercapture", off);
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
  });
  const stick = initStick($("stick"), keys); // the steering stick on the left of the touch bar (stick.js)
  // A game controller (gamepad.js): the left stick steers in proportion like the touch stick, triggers drive, A opens a pad
  const pad = initGamepad(keys, {
    onA: () => { if (!anyOpen() && activePad) openStop(activePad.stop); },
    onDrive: () => { if (focus.on && !anyOpen()) focusEnd(); }, // zoomed on the board: driving brings the camera back, as a key does
  });
  function releaseKeys() {
    Object.keys(keys).forEach((k) => (keys[k] = false));
    stick.release();
    pad.reset();
    document.querySelectorAll(".pad-btn").forEach((b) => b.classList.remove("is-down"));
  }

  // ── Crates ────────────────────────────────────────────────────────────
  // Crates: a 2D slide for the knock-about, plus real falling. A crate's floor is the ground or the top of whatever
  // it overlaps enough, so they land on each other; knock the one underneath away and the rest drop; land on an edge
  // and it slides off, which is what makes a heap rather than a tower. In the air it tumbles; at rest it settles onto
  // a face. A crate still for a moment goes to sleep: it skips its physics until the car hits it, another crate pushes
  // it or the one it sits on moves. Nearly every crate (the plaza benches and planters, the Perps crates, the yard's heap)
  // is asleep nearly all the time, and the step was a third of the frame's script on a phone (4 Nov 2026).
  const CRATE_G = 22, CRATE_BOUNCE = 0.28, QUARTER = Math.PI / 2, SLEEP_AFTER = 0.6;
  const faceSnap = (a, dt) => { const t = Math.round(a / QUARTER) * QUARTER; return t + (a - t) * Math.exp(-dt * 10); };
  const wake = (c) => { c.asleep = false; c.still = 0; };
  function crateFloor(c) {
    const p = c.m.position;
    let floor = groundHeight(p.x, p.z), on = null, off = 0;
    const bottom = p.y - c.h;
    for (const o of crates) {
      if (o === c || o.dying != null) continue;
      const q = o.m.position, top = q.y + o.h;
      if (top > bottom + 0.3) continue; // beside us, not under us
      const span = (c.r + o.r) * 0.62; // the square-ish footprints overlap
      const dx = Math.abs(p.x - q.x), dz = Math.abs(p.z - q.z);
      if (dx > span || dz > span) continue;
      if (top > floor) { floor = top; on = o; off = Math.max(dx, dz) / span; }
    }
    return { floor, on, off };
  }
  function stepCrates(dt) {
    const s = car.s;
    const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
    for (const c of crates) {
      const p = c.m.position;
      if (c.vy === undefined) { c.vy = 0; c.air = false; c.ang = new THREE.Vector3(); }
      const dx = p.x - s.x, dz = p.z - s.z;
      const d = Math.hypot(dx, dz);
      const minD = CAR_R + c.r;
      if (d < minD && d > 0 && s.y < p.y + c.h + 1.2 && p.y - c.h < s.y + 1.4) {
        c.hit = true;
        wake(c);
        const nx = dx / d, nz = dz / d;
        p.x = s.x + nx * minD;
        p.z = s.z + nz * minD;
        const along = Math.max(0, (fx * nx + fz * nz) * s.speed);
        if (along > 2 && performance.now() - (c.hitAt || 0) > 250) { c.hitAt = performance.now(); sound.hit(c.sound || c.kind || "crate", along / 24); }
        if (s.air) s.airHit = true; // a clipped crate or bale spoils the jump's boost
        c.v.x += nx * (along * 1.3 + 1);
        c.v.y += nz * (along * 1.3 + 1);
        c.spin += (Math.random() - 0.5) * along * 1.2;
        if (along > 5) { // a proper hit tosses it
          c.vy = Math.max(c.vy, 1.5 + along * 0.18);
          c.air = true;
          c.ang.set((Math.random() - 0.5) * along * 0.6, 0, (Math.random() - 0.5) * along * 0.6);
        }
        s.speed *= 0.92;
      }
      if (c.asleep) continue; // at rest: only the car, a push or a moving floor (below) bring it back
      const wasX = p.x, wasY = p.y, wasZ = p.z;
      for (const o of crates) {
        if (o === c || Math.abs(p.y - o.m.position.y) >= c.h + o.h - 0.08) continue; // one on top of the other: not a sideways touch
        const ox = p.x - o.m.position.x, oz = p.z - o.m.position.z;
        const od = Math.hypot(ox, oz), md = c.r + o.r;
        if (od < md && od > 0) {
          const push = (md - od) / 2, nx = ox / od, nz = oz / od;
          if (o.asleep && push > 0.005) wake(o); // a real push wakes a sleeper; two wedged crates pushing each other apart each frame are let settle
          p.x += nx * push; p.z += nz * push;
          o.m.position.x -= nx * push; o.m.position.z -= nz * push;
          const rel = (c.v.x - o.v.x) * nx + (c.v.y - o.v.y) * nz;
          if (rel < 0) {
            c.v.x -= rel * nx * 0.5; c.v.y -= rel * nz * 0.5;
            o.v.x += rel * nx * 0.5; o.v.y += rel * nz * 0.5;
          }
        }
      }
      p.x += c.v.x * dt;
      p.z += c.v.y * dt;
      const hit = pushOut(p.x, p.z, c.r);
      if (hit) {
        p.x = hit.x; p.z = hit.z;
        const vn = c.v.x * hit.nx + c.v.y * hit.nz;
        if (vn < 0) { c.v.x -= 1.6 * vn * hit.nx; c.v.y -= 1.6 * vn * hit.nz; }
      }
      const o = { x: p.x, z: p.z };
      if (keepInWorld(o, c.r)) { p.x = o.x; p.z = o.z; c.v.multiplyScalar(-0.4); }
      const damp = Math.exp(-dt * (c.air ? 0.4 : 2.2));
      c.v.multiplyScalar(damp);
      c.spin *= damp;
      c.m.rotation.y += c.spin * dt;
      // Up and down
      const { floor, on, off } = crateFloor(c);
      if (c.air || p.y - c.h > floor + 0.02) {
        c.air = true;
        c.vy -= CRATE_G * dt;
        p.y += c.vy * dt;
        c.m.rotation.x += c.ang.x * dt;
        c.m.rotation.z += c.ang.z * dt;
        if (p.y - c.h <= floor) {
          p.y = floor + c.h;
          if (c.vy < -3) { c.vy = -c.vy * CRATE_BOUNCE; c.ang.multiplyScalar(0.5); } // silent: Ben (2 Nov) likes the hit sound when driving through crates, not the clunk of them landing off the belt
          else {
            c.vy = 0; c.air = false; c.ang.set(0, 0, 0);
            if (on && off > 0.55) { // caught the edge of the one below: slide off it
              const ex = p.x - on.m.position.x, ez = p.z - on.m.position.z, ed = Math.hypot(ex, ez) || 1;
              c.v.x += (ex / ed) * 1.8; c.v.y += (ez / ed) * 1.8;
            }
          }
        }
      } else {
        p.y = floor + c.h;
        c.m.rotation.x = faceSnap(c.m.rotation.x, dt);
        c.m.rotation.z = faceSnap(c.m.rotation.z, dt);
      }
      // Moved this frame: whatever was resting on it has lost its floor, so it wakes and falls or slides as before
      if (Math.abs(p.x - wasX) + Math.abs(p.y - wasY) + Math.abs(p.z - wasZ) > 1e-4) {
        for (const o of crates) {
          if (o === c || !o.asleep) continue;
          const span = (c.r + o.r) * 0.62, q = o.m.position;
          if (Math.abs(q.x - p.x) < span && Math.abs(q.z - p.z) < span && Math.abs(q.y - o.h - (wasY + c.h)) < 0.3) wake(o);
        }
      }
      // Still for a moment on the ground: sleep, squared up on its face. Position is what counts, so a crate wedged between
      // the shed and a neighbour, pushed one way and back each frame, goes quiet rather than looping for ever
      if (c.air || Math.abs(c.spin) > 0.02 || Math.abs(p.x - wasX) + Math.abs(p.y - wasY) + Math.abs(p.z - wasZ) > 1e-3) c.still = 0;
      else if ((c.still = (c.still || 0) + dt) > SLEEP_AFTER) {
        c.asleep = true;
        c.v.set(0, 0); c.spin = 0;
        c.m.rotation.x = Math.round(c.m.rotation.x / QUARTER) * QUARTER;
        c.m.rotation.z = Math.round(c.m.rotation.z / QUARTER) * QUARTER;
      }
    }
  }

  // ── Dust ──────────────────────────────────────────────────────────────
  let dustCarry = 0, baseFov = 55;
  function emitDust(dt, info) {
    if (reduceMotion || !dust || info.wet || info.surface === "tarmac") return; // in the river the spray takes over; tarmac throws up no dust
    const s = car.s;
    const { fx, fz } = info;
    const rx = -fz, rz = fx;
    if (info.event?.landed > 4) {
      const n = Math.min(40, Math.round(info.event.landed * 3.5));
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 4;
        dust.userData.emit(s.x, s.y + 0.3, s.z, Math.cos(a) * sp, 0.6 + Math.random(), Math.sin(a) * sp, 1.6 + Math.random(), 1 + Math.random() * 0.6);
      }
    }
    if (s.air || !(info.dirt || (festive && !onCobbles(s.x, s.z)))) return; // dust off dirt only; under the Christmas dressing the wheels throw snow off the grass too
    const v = Math.abs(s.speed);
    if (v < 3) return;
    dustCarry += dt * (v * 2 + Math.abs(s.steer) * v * 2.2) * (s.boost > 0 ? 2.5 : 1); // a boost throws up more
    while (dustCarry >= 1) {
      dustCarry -= 1;
      for (const side of [-1, 1]) {
        const wx = s.x - fx * 1.5 + rx * 1.1 * side, wz = s.z - fz * 1.5 + rz * 1.1 * side;
        dust.userData.emit(
          wx, s.y + 0.25, wz,
          -fx * v * 0.12 + (Math.random() - 0.5) * 1.5 + rx * side * 0.6,
          0.5 + Math.random() * 0.8,
          -fz * v * 0.12 + (Math.random() - 0.5) * 1.5 + rz * side * 0.6,
          1.2 + Math.random() * 0.9,
          0.9 + Math.random() * 0.8,
        );
      }
    }
  }

  // ── Spray ─────────────────────────────────────────────────────────────
  // White spray off the wheels while wading, a ring of it on entry; also used for other visitors' cars (peers.js)
  let sprayCarry = 0;
  function sprayPuff(x, y, z, vx, vy, vz, size, life) { if (reduceMotion || !spray) return; spray.userData.emit(x, y, z, vx, vy, vz, size, life); sprayCount++; } // the one gate for every spray path, the QA hook included
  function sprayBurst(x, y, z, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 3.5;
      sprayPuff(x, y + 0.2, z, Math.cos(a) * sp, 1.5 + Math.random() * 2, Math.sin(a) * sp, 1.6 + Math.random() * 1.2, 0.5 + Math.random() * 0.5);
    }
  }
  // Spray from a car's rear wheels: position, heading, speed share 0..1
  function sprayWheels(x, y, z, heading, k) {
    const fx = -Math.sin(heading), fz = -Math.cos(heading), rx = -fz, rz = fx;
    for (const side of [-1, 1]) {
      const wx = x - fx * 1.3 + rx * 1.1 * side, wz = z - fz * 1.3 + rz * 1.1 * side;
      sprayPuff(wx, y + 0.1, wz, -fx * k * 3 + (Math.random() - 0.5) + rx * side * (0.8 + Math.random()), 1.5 + Math.random() * 1.5 * k, -fz * k * 3 + (Math.random() - 0.5) + rz * side * (0.8 + Math.random()), 1.4 + Math.random() * 1.2, 0.5 + Math.random() * 0.4);
    }
  }
  const RING_GAP = 0.2;
  let ringCarry = 0;
  function emitSpray(dt, info) {
    const s = car.s;
    if (info.event?.splash) { sprayBurst(s.x, Math.max(s.y, WATER_LEVEL), s.z, Math.min(50, Math.round(info.event.splash * 4))); waterRing(s.x, s.z, 1); }
    if (!info.wet || s.air) return;
    const v = Math.abs(s.speed);
    // The wake: a ring on the water every RING_GAP seconds while the car moves through it (water.js spreads and fades them)
    ringCarry += dt;
    if (v > 0.6 && ringCarry >= RING_GAP) { ringCarry = 0; waterRing(s.x - Math.sin(s.heading) * 0.9, s.z - Math.cos(s.heading) * 0.9, 0.35 + v / 12); }
    if (v < 2) return;
    sprayCarry += dt * v * 3;
    while (sprayCarry >= 1) { sprayCarry -= 1; sprayWheels(s.x, Math.max(s.y, WATER_LEVEL), s.z, s.heading, Math.min(1, v / 12)); } // from the surface, not the bed
  }
  // Another visitor's car in the river (peers.js decides when)
  function sprayAt(x, z, heading, k) { sprayWheels(x, WATER_LEVEL, z, heading, k); waterRing(x, z, k); }

  // ── Camera ────────────────────────────────────────────────────────────
  // How far along the sightline from (x, y, z) to `to` (0–1) the first building taller than the line
  // starts. Only colliders with a height count: signposts and tyre walls sit below the camera.
  // A bridge deck's parapets and piers are colliders with no height (walls-math.js trackBoxes), so the deck never counts; under
  // a deck the caller passes that deck's piers (`piers`, with the deck's top as theirs), so the camera stops short of one.
  function cameraBlock(x, y, z, to, piers = null) {
    let best = 1;
    const minX = Math.min(x, to.x), maxX = Math.max(x, to.x), minZ = Math.min(z, to.z), maxZ = Math.max(z, to.z);
    for (const k of collidersNear((minX + maxX) / 2, (minZ + maxZ) / 2, Math.max(maxX - minX, maxZ - minZ) / 2)) {
      if (k.top === undefined || k.maxX < minX || k.minX > maxX || k.maxZ < minZ || k.minZ > maxZ) continue;
      best = blockAlong(k, x, y, z, to, best);
    }
    if (piers) for (const k of piers) if (!(k.maxX < minX || k.minX > maxX || k.maxZ < minZ || k.minZ > maxZ)) best = blockAlong(k, x, y, z, to, best);
    return best;
  }
  // Where along the sightline (0–1) box k starts, when that is before `best` and the line passes under its top there; else best
  function blockAlong(k, x, y, z, to, best) {
    // Into the box's own frame, then a slab test on the segment
    const ax = x - k.cx, az = z - k.cz, bx = to.x - k.cx, bz = to.z - k.cz;
    const p = [ax * k.c - az * k.s, ax * k.s + az * k.c], q = [bx * k.c - bz * k.s, bx * k.s + bz * k.c];
    const h = [k.hx + 0.5, k.hz + 0.5];
    if (Math.abs(p[0]) <= h[0] && Math.abs(p[1]) <= h[1]) return best; // parked against it: not in the way
    let t0 = 0, t1 = 1;
    for (let i = 0; i < 2 && t0 <= t1; i++) {
      const d = q[i] - p[i];
      if (Math.abs(d) < 1e-9) { if (Math.abs(p[i]) > h[i]) t0 = 2; continue; }
      let ta = (-h[i] - p[i]) / d, tb = (h[i] - p[i]) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    }
    if (t0 > t1 || t0 >= best) return best;
    return y + (to.y - y) * t0 < k.top ? t0 : best; // the line passes under the roof there
  }
  // Each deck's four piers as camera blockers (cameraBlock), as tall as the deck's top; none in a world with no deck
  const deckPiers = new Map(decks.map((d) => [d, deckBoxes(d).filter((b) => b.level === 0).map((b) => ({ ...orientedBox(b.cx, b.cz, b.hx, b.hz, b.yaw), top: d.deckY }))]));
  // The deck the chase camera keeps under (camera-math.js underDeckCamera): the nearest whose centre is within halfW + reach of
  // the car or of the camera's spot (so it stays low until it is out from under too), when the car is not on it: its level on a
  // footprint, off one the upper half of an embankment counts as the deck's (terrain.js bankLevel). Else null.
  const UNDER = { deck: null, dist: 0, level: 0 };
  function deckOver(s, want) {
    let best = null, bd = Infinity;
    for (let i = 0; i < decks.length; i++) {
      const d = decks[i], dist = Math.min(Math.hypot(s.x - d.x, s.z - d.z), Math.hypot(want.x - d.x, want.z - d.z));
      if (dist <= d.halfW + UNDER_DECK.reach && dist < bd) { best = d; bd = dist; }
    }
    if (!best) return null;
    const level = deckAt(s.x, s.z) ? s.level : bankLevel(s.x, s.z);
    if (level === 1) return null;
    UNDER.deck = best; UNDER.dist = bd; UNDER.level = level || 0;
    return UNDER;
  }
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  let foot = { driving: false, t: 0 }; // the footer's driving state (hud-math.js)
  // The epic jump's camera state lives up here because a snap (teleport, grid, placeCar) ends it; see stuntTick below
  const stunt = { k: 0, on: false, jump: null, cam: new THREE.Vector3(), look: new THREE.Vector3() };
  function placeCamera(dt, snap = false) {
    if (snap) { stunt.k = 0; stunt.on = false; }
    if (snap && focus.on) { focusEnd(); focus.k = 0; } // a teleport (Map view, a guide, a race grid) ends the zoom at once // a teleport mid-flight must not leave the camera easing back from the river
    const s = car.s;
    const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
    // On the grid (stopped behind the start line, no lap running) the portrait camera pulls back to take the gantry in
    const grid = !lapRunning() && Math.abs(s.speed) < 0.5 && !!raceGates[0] && behindLine(s, raceGates[0]);
    const { back, ahead, lift: baseLift } = chaseFrame({ aspect: camera.aspect, speed: s.speed, grid });
    const want = new THREE.Vector3(s.x - fx * back, s.y + 6.5, s.z - fz * back);
    // Under a bridge deck (or about to be, or just out) the camera comes down below it; with no deck, one length check
    const under = decks.length ? deckOver(s, want) : null;
    if (under) want.y = underDeckCamera({ wantY: want.y, carY: s.y, level: under.level, deck: under.deck, dist: under.dist, portrait: camera.aspect < 1 });
    // Never dip under a hill behind the car (under a deck: the ground beneath it, not the deck)
    want.y = Math.max(want.y, groundHeight(want.x, want.z, under ? 0 : undefined) + 2);
    // Reversing up to a building (or a deck's pier): pull in to this side of it rather than sit inside it
    const t = cameraBlock(s.x, s.y + 2.2, s.z, want, under ? deckPiers.get(under.deck) : null);
    if (t < 1) {
      // With the car's back to the wall there's no room behind: rise over the car instead (under a deck, no higher than it lets)
      const keep = Math.max(t - 0.8 / back, 0.05);
      want.x = s.x + (want.x - s.x) * keep;
      want.z = s.z + (want.z - s.z) * keep;
      want.y += (1 - keep) * 6;
      if (under) want.y = underDeckCamera({ wantY: want.y, carY: s.y, level: under.level, deck: under.deck, dist: under.dist, portrait: camera.aspect < 1 });
    }
    // Portrait: aim nearer and lower so the car sits above the driving buttons, not under them
    // While fireworks are up the camera looks up a little to take them in (the look target eases, so it tilts gently)
    const lift = baseLift + (fireworks?.userData.active() ? 2 : 0);
    const look = new THREE.Vector3(s.x + fx * ahead, s.y + lift, s.z + fz * ahead);
    // eased toward the aim, and the eased spot kept 1 m clear of the ground under it (a hillside, camera-math.js followCamera)
    followCamera(camPos, want, snap ? 1 : 1 - Math.exp(-dt * (t < 1 ? 20 : 5)), (x, z) => groundHeight(x, z, under ? 0 : undefined));
    camLook.lerp(look, snap ? 1 : 1 - Math.exp(-dt * 8));
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    sun.position.set(s.x + 30, s.y + 55, s.z + 20);
    sun.target.position.set(s.x, s.y, s.z);
  }

  // ── The epic jump's camera ────────────────────────────────────────────
  // Off a stunt ramp the camera eases to a point down the river at bank height and watches the flight side-on; a venue's lone
  // water jump is watched from low on the grandstand's side instead (stunt-math.js stuntPose). After the landing (on the bank,
  // in the water or into a ramp's face) the chase camera eases back. Never under reduced motion.
  function stuntStart(j) {
    if (reduceMotion) return;
    const c = stuntPose(j, jumps, riverInfo, WATER_LEVEL);
    stunt.cam.set(c.x, c.y, c.z);
    stunt.jump = j;
    stunt.on = true;
  }
  function stuntTick(dt) {
    if (!stunt.on && stunt.k <= 0) return;
    stuntStep(stunt, dt, car.s.air);
    if (stunt.k <= 0) return;
    const s = car.s, k = stuntEase(stunt.k);
    camera.position.lerpVectors(camPos, stunt.cam, k);
    const l = stuntLook(s, stunt.jump, camera.aspect);
    stunt.look.set(l.x, l.y, l.z).lerp(camLook, 1 - k);
    camera.lookAt(stunt.look);
  }

  // ── The board zoom (Ben, 3 Nov 2026) ─────────────────────────────────
  // The camera eases to a spot in front of the Raceway's top 10 board that fits all of it (focus-math.js), looking at its
  // centre, while the car stops where it is; the HUD and the driving controls hide, a bar with Save and Back stays. Back,
  // Escape or a driving key on a keyboard brings the chase camera back. Reduced motion snaps instead of easing.
  const focus = { k: 0, on: false, cam: new THREE.Vector3(), look: new THREE.Vector3() };
  function focusAim() {
    const bar = $("focus-bar");
    bar.hidden = false; // shown first, so the band above it can be measured: the board is framed above the bar, not under it
    const inset = Math.max(0, innerHeight - bar.getBoundingClientRect().top);
    const p = focusPose(boardPose(boardId), baseFov, camera.aspect, { inset, viewH: innerHeight }); // baseFov, not camera.fov, which widens during a boost
    focus.cam.set(p.cam.x, p.cam.y, p.cam.z);
    focus.look.set(p.look.x, p.look.y, p.look.z);
  }
  function focusBoard() {
    if (focus.on) return;
    focusAim();
    car.s.speed = 0; releaseKeys(); closeEmotes();
    focus.on = true;
    if (reduceMotion) focus.k = 1;
    document.body.classList.add("is-focus");
    $("focus-bar").hidden = false;
    $("board-prompt")?.setAttribute("hidden", "");
  }
  function focusEnd() {
    if (!focus.on) return;
    focus.on = false;
    if (nearBoard(car.s, boardPose(boardId))) boardNo = true; // Back by the board: the card waits until the car leaves and comes back, as Not now does
    if (reduceMotion) focus.k = 0;
    document.body.classList.remove("is-focus");
    $("focus-bar").hidden = true;
  }
  function focusTick(dt) {
    if (!focus.on && focus.k <= 0) return;
    focus.k = focusBlend(focus.k, dt, focus.on);
    if (focus.k <= 0) return;
    const k = stuntEase(focus.k);
    camera.position.lerpVectors(camPos, focus.cam, k);
    camera.lookAt(camLook.clone().lerp(focus.look, k));
  }
  $("focus-back").addEventListener("click", focusEnd);
  $("focus-save").addEventListener("click", () => { // the board in view, saved: the share sheet on a touch screen, a download elsewhere (board-share.js)
    const t = tracks().find((x) => x.id === boardId), brand = brandFor(t.sponsor);
    shareBoard(boardImage(boardCanvas(boardId), shareCaption(t.name), { band: brand.band, ink: brand.paper }), { share: coarse, title: `${t.name} top 10` });
  });

  // ── Skip drawing districts out of sight (beyond the fog) ──────────────
  // A track's sign shows its own board: asked when the track is in view and its board has not loaded (at the first cull too,
  // so a page that opens on a track's grid gets it), not for every track at load. A failed ask is tried again a minute
  // later while it stays in view; the race sheets refresh a loaded board after that.
  function cullDistricts() {
    for (const [key, g] of Object.entries(districtGroups)) {
      const d = districts()[key], id = g.userData.track;
      // A track's raceway is long and thin: measure to the track itself
      g.visible = id
        ? trackDistance(camera.position.x, camera.position.z, id) < 250
        : Math.hypot(camera.position.x - d.centre[0], camera.position.z - d.centre[1]) < 250 + d.radius;
      if (g.visible && id) { const b = raceBoard(id); if (b.status !== "ok" && Date.now() - b.at > 60_000) fetchTop(id); } // fetchTop ignores a track already being asked
    }
  }

  // ── Where am I ────────────────────────────────────────────────────────
  let whereText = "";
  function updateWhere() {
    const s = car.s;
    let text = null;
    const ds = districts(); // the configured world's (a venue has none)
    for (const d of Object.values(ds)) {
      if (d.plaza === false) continue;
      if (Math.hypot(s.x - d.centre[0], s.z - d.centre[1]) < d.radius + 3) text = d.name;
    }
    // A track hidden from this visitor (track-math.js isHidden: Circuito Enzo until it opens) is never named, on its raceway or on the
    // road to it: the line reads "On the road" there, as peers.js districtAt does for someone else's row
    const flags = visitorFlags();
    if (!text) text = shownRacewayName(s.x, s.z, flags); // the track whose raceway it is, raced or not
    if (!text) {
      const info = roadInfo(s.x, s.z);
      if (info.d < 12) {
        const r = roads[info.road];
        const ahead = Math.cos(s.heading) * -info.tz + Math.sin(s.heading) * -info.tx > 0;
        const key = ahead ? r.to : r.from; // a road with no named end (a venue's) keeps the active track's name; a hidden district's end stays unsaid
        const end = r.kind === "venue" ? r.venue.name : roadEndName(key, r.track, { districts: ds, roads, tracks: tracks() }, flags) ?? (ds[key] || r.track != null ? null : trackDef().name);
        text = end ? `Road to ${end}` : "On the road";
      } else text = "Off the road";
    }
    if (text !== whereText) { whereText = text; $("where").textContent = text; }
  }

  // ── Pads and sheets ───────────────────────────────────────────────────
  let activePad = null;
  function checkPads() {
    let found = null;
    for (const p of pads) if (Math.hypot(car.s.x - p.pos.x, car.s.z - p.pos.z) < 3) found = p;
    if (found !== activePad) {
      activePad = found;
      $("prompt").hidden = !found;
      if (found) {
        sound.chime();
        const d = districts()[found.stop.district];
        $("prompt-label").textContent = `Open ${found.stop.name}`;
        $("prompt-district").textContent = d.name;
        $("prompt-btn").style.setProperty("--prompt-colour", "#" + new THREE.Color(tint(d.colour)).getHexString());
        $("prompt-hint").textContent = coarse ? "Tap" : "Enter"; // on a touch screen the card itself is the button; without a cue it read as a label
      }
    }
  }
  $("prompt-btn").addEventListener("click", () => activePad && openStop(activePad.stop));

  // The board prompt (Ben, 3 Nov 2026): parked in front of the top 10 board, a card offers the zoom. Not now holds it until the
  // car leaves the board and comes back; it never shows over a pad prompt, a race invite, a sheet or the zoom itself.
  // With a board at every track, the prompt and the zoom are for the board nearest the car (boardId); held while zoomed in
  let boardStill = 0, boardNo = false, boardAt = false, boardId = trackDef()?.id ?? null;
  function boardPromptTick(dt) {
    if (!focus.on) boardId = nearestBoard(car.s.x, car.s.z) ?? boardId;
    const near = nearBoard(car.s, boardPose(boardId));
    if (!near) boardNo = false;
    boardStill = Math.abs(car.s.speed) < FOCUS.still ? boardStill + dt : 0;
    boardAt = atMarker(car.s, boardMarker(boardId)); // on the marker the card shows at once; elsewhere in front, after a second still
    const show = (boardAt || (near && boardStill >= 1)) && near && !boardNo && !focus.on && !activePad && $("race-invite").hidden;
    if ($("board-prompt").hidden === show) $("board-prompt").hidden = !show;
  }
  $("board-zoom").addEventListener("click", focusBoard);
  $("board-no").addEventListener("click", () => { boardNo = true; $("board-prompt").hidden = true; });

  const dialogs = ["intro", "stop", "map", "race", "peers", "arcade", "guide"].map($);
  const anyOpen = () => dialogs.some((d) => d.open);
  // A sheet made later in JavaScript (comp.js) joins the list the same way: registerSheet
  const wireSheet = (d) => {
    d.addEventListener("close", () => {
      paused = anyOpen();
      if (!paused) setWorldLabels(true);
      if (celebrationPending && !paused) { const c = celebrationPending; celebrationPending = null; showCelebration(c); }
    });
    d.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => d.close()));
    // A click on the backdrop closes the sheet. The dialog is also the target for clicks on its own padding (and the gaps
    // between its children), which on the arcade sheet sit right next to the game: only a click outside its box counts.
    d.addEventListener("click", (e) => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
    });
  };
  dialogs.forEach(wireSheet);
  const registerSheet = (d) => { dialogs.push(d); wireSheet(d); };
  // A track's extra sheet (comp.js): its code loads only when this visitor passes the gate (track-math.js gateOpen: the track is
  // shown to them, and its hidden flag is off or the page holds a key).
  // Until it has loaded (and for everyone else) `comp` is null and no button for it is drawn.
  const EXTRA_TRACK = "enzo-v1";
  let comp = null;
  // The fragment's key, else the tab's (race-post.js heldKey); one in the fragment is kept for the tab and taken out of the address bar
  const held = (() => {
    let stored = null;
    try { stored = sessionStorage.getItem(KEY_STORE); } catch {}
    const key = heldKey(location.hash, stored);
    const taken = takeKey(location.hash);
    if (taken) {
      try { sessionStorage.setItem(KEY_STORE, taken.key); } catch { /* storage blocked: this page load only */ }
      try { history.replaceState(history.state, "", location.pathname + location.search + taken.hash); } catch {}
    }
    return key;
  })();
  const extraTrack = () => tracks().find((t) => t.id === EXTRA_TRACK) ?? null;
  const compReady = (gateOpen(extraTrack(), visitorFlags(), held) ? import("./comp.js") : Promise.resolve(null)).then((m) => {
    if (!m) return null;
    comp = m.initComp({
      show: (d) => show(d), register: registerSheet, track: extraTrack, key: held, setBoardKey,
      busy: () => anyOpen() || lapRunning(), // the nudge waits for the screen to be free (comp.js)
      getName: () => { try { return JSON.parse(localStorage.getItem("eco-race-name")) || ""; } catch { return ""; } },
      setName: (name) => { try { localStorage.setItem("eco-race-name", JSON.stringify(name)); } catch {} $("race-name").value = name; }, // the entry's name is the one its laps post under (race.js NAME_KEY)
    });
    return comp;
  }).catch((err) => { console.warn("[eco] extra sheet", err); return null; });

  // The stop labels floating over the world (build.js makeLabel) hide while a sheet is open: a large one at the sheet's
  // top edge read as the sheet's own heading. Visibility only, so nothing frozen moves.
  function setWorldLabels(visible) {
    scene.traverse((o) => { if (o.isSprite && o.userData.isLabel) o.visible = visible; });
  }
  function show(d) {
    dialogs.forEach((o) => o !== d && o.open && o.close());
    releaseKeys();
    closeEmotes();
    $("board-prompt").hidden = true;
    paused = true;
    setWorldLabels(false);
    d.showModal();
    // The browser's default focus goes to the first control, which on a tall sheet sits past the fold (the sheet opened
    // scrolled past its title) and on the name forms raises a phone's keyboard: focus the heading instead, unless the
    // sheet names its own autofocus (the intro's Start driving, the arcade's frame).
    if (!d.querySelector("[autofocus]")) {
      const h = d.querySelector("h1, h2");
      if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
    }
    d.scrollTop = 0;
  }

  function fillStats(dl, ks) {
    dl.replaceChildren(
      ...ks.map((k) => {
        const div = document.createElement("div");
        div.append(
          Object.assign(document.createElement("dt"), { textContent: labelFor(k) }),
          Object.assign(document.createElement("dd"), { textContent: monumentValues()[k] ?? yardValues()[k] ?? (live ? live.values[k] ?? "Not available" : "Loading") }),
        );
        return div;
      }),
    );
  }

  let openKey = null;
  function openStop(stop) {
    openKey = stop.key;
    if (stop.arcade) { openArcade(stop); return; } // a cabinet: the game in its own sheet
    $("stop").querySelector("[data-close] .br-button-label").textContent = "Keep driving";
    $("stop-eyebrow").textContent = districts()[stop.district].name;
    $("stop-title").textContent = stop.name;
    $("stop-summary").textContent = stop.summary;
    $("stop-points").replaceChildren(...stop.points.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
    $("stop-live").hidden = !stop.live;
    if (stop.live) fillStats($("stop-live"), stop.live);
    $("stop-docs").href = stop.docs;
    // Strike's own docs read "Docs: …"; a third-party page just names itself
    const own = stop.docs.startsWith("https://docs.strikefinance.org");
    $("stop-docs").querySelector(".br-button-label").textContent = own ? `Docs: ${stop.docsLabel}` : stop.docsLabel;
    const site = stop.site && stop.site !== stop.docs ? stop.site : null;
    $("stop-site").hidden = !site;
    if (site) {
      $("stop-site").href = site;
      $("stop-site").querySelector(".br-button-label").textContent = stop.siteLabel || `Visit ${stop.name}`;
    }
    resetLinkChip(stopUrl(location.origin, stop.key));
    const guides = guidesForStop(stop.key);
    $("stop-guides").hidden = !guides.length;
    // One guide reads "Read the guide" (the sheet is already about it; the full title rides on the link's aria-label and
    // is written out on the stops page); a stop with several carries each guide's short title, so the pills stay one line.
    $("stop-guides").replaceChildren(...guides.map((g) => {
      const a = Object.assign(document.createElement("a"), { className: "br-button br-button--secondary", href: g.path, textContent: guideLinkText(guides, g) });
      a.setAttribute("aria-label", `Read the guide: ${g.title}`);
      a.setAttribute("data-guide-link", "");
      return a;
    }));
    // A track's stop: its extra sheet's button after the stop's primary, when there is one (comp.button: null otherwise)
    $("stop").querySelector(".entry-open")?.remove();
    const enter = stop.track ? comp?.button(trackAtDistrict(stop.district)?.id) ?? null : null; // a track's stop sits in its district
    if (enter) { enter.classList.add("entry-open"); $("stop-docs").after(enter); } // next to the stop's own primary (Drive), ahead of Copy link
    show($("stop"));
  }

  // Guides inside the world: any link marked data-guide-link (a stop sheet's "Read the guide", the intro's read line,
  // links inside a mounted guide) opens the page in the #guide sheet with the URL updated; see guide-sheet.js.
  // The guide and stops stylesheets load on demand (link elements from this origin, so the CSP is untouched).
  let savedTitle = null;
  const cssReady = {};
  const ensureCss = (href) => (cssReady[href] ||= new Promise((resolve) => {
    const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href });
    link.onload = link.onerror = () => resolve();
    document.head.append(link);
  }));
  async function openGuide(url, { pushHistory = true } = {}) {
    const isStops = url.startsWith("/stops/");
    await Promise.all([ensureCss("/ecosystem/guides/guides.css"), isStops ? ensureCss("/ecosystem/stops/stops.css") : null]);
    const r = await mountGuide(url, {
      fetch: (u, o) => fetch(u, o), parse: (h) => new DOMParser().parseFromString(h, "text/html"), history, worldUrl: location.href, pushHistory,
      mount: (title, main) => {
        const node = document.importNode(main, true);
        rewriteLinks(node, new URL(url, location.origin).href);
        const h1 = node.querySelector("h1") || node.prepend(Object.assign(document.createElement("h1"), { textContent: title })) || node.querySelector("h1"); // the stops page keeps its h1 in its header
        h1.id = "guide-title";
        $("guide-eyebrow").textContent = isStops ? "Every stop as text" : url === "/guides/" ? "Strike guides" : "Strike guide";
        $("guide-main").replaceChildren(node);
        savedTitle ??= document.title;
        document.title = `${title} · Strike ecosystem`;
        show($("guide"));
        $("guide").scrollTop = 0;
      },
    });
    if (r.navigate) location.href = r.navigate;
  }
  document.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    const anchor = e.target.closest("a[data-guide-anchor]");
    if (anchor) { // a fragment inside the mounted page: scroll within the sheet, never a navigation
      e.preventDefault();
      const id = anchor.getAttribute("data-guide-anchor");
      const target = id && $("guide-main").querySelector(`#${CSS.escape(id)}`);
      if (target) target.scrollIntoView({ block: "start" });
      return;
    }
    const drive = e.target.closest("a[data-guide-drive]");
    if (drive) { // "Drive there" inside the in-world stops sheet: close the sheet and move the car, no reload
      e.preventDefault();
      const link = parseDeepLink(drive.getAttribute("data-guide-drive"), stops().map((s) => s.key), Object.keys(districts()));
      $("guide").close();
      if (link.kind === "start") { raceStart(); paused = false; }
      else if (link.kind === "district") { if (link.key === "hub") placeCar(entry.spawn.x, entry.spawn.z, entry.spawn.heading); else teleportDistrict(link.key); paused = false; }
      else if (link.kind === "stop") { const st = stops().find((x) => x.key === link.key); teleport(st); openStop(st); }
      return;
    }
    const a = e.target.closest("a[data-guide-link]");
    if (!a) return;
    e.preventDefault();
    openGuide(new URL(a.href).pathname);
  });
  $("guide").addEventListener("close", () => {
    closeGuide({ history });
    if (savedTitle) { document.title = savedTitle; savedTitle = null; }
  });
  window.addEventListener("popstate", (e) => onPopState(e.state, { isOpen: () => $("guide").open, close: () => $("guide").close(), restoreTitle: () => {}, open: (u) => openGuide(u, { pushHistory: false }) }));

  // "Copy link" on the stop sheet: the clipboard when the browser allows it, otherwise a read-only field holding the
  // URL, selected, so the visitor can copy it by hand (text inside a button is not selectable everywhere). Never throws.
  let linkChipTimer = 0;
  function resetLinkChip(url) {
    const b = $("stop-link"), f = $("stop-link-url");
    b.dataset.url = url;
    b.hidden = false;
    b.querySelector(".br-button-label").textContent = "Copy link";
    f.value = url;
    f.hidden = true;
    clearTimeout(linkChipTimer);
  }
  $("stop-link").addEventListener("click", async () => {
    const b = $("stop-link"), label = b.querySelector(".br-button-label"), url = b.dataset.url;
    try {
      if (!navigator.clipboard) throw new Error("no clipboard");
      await navigator.clipboard.writeText(url);
      label.textContent = "Link copied";
      clearTimeout(linkChipTimer);
      linkChipTimer = setTimeout(() => { label.textContent = "Copy link"; }, 2000);
    } catch {
      const f = $("stop-link-url");
      b.hidden = true;
      f.hidden = false;
      f.focus();
      f.select();
    }
  });

  let jumped = false; // the car was put down somewhere else this frame: tell the room so others see a snap, not a slide
  let raceNoteTimer = 0;
  function raceNote(text, ms = 2000) {
    const el = $("race-note");
    el.textContent = text; el.hidden = false;
    clearTimeout(raceNoteTimer);
    raceNoteTimer = setTimeout(() => { el.hidden = true; }, ms);
  }
  const onGridNote = () => raceNote("You're on the grid: the race is about to start", 2500);
  function teleport(stop) {
    if (raceOnGrid()) return onGridNote();
    raceCancel("Lap cancelled: you jumped elsewhere");
    jumped = true;
    const pad = pads.find((p) => p.stop === stop);
    const dx = stop.pos[0] - pad.pos.x, dz = stop.pos[1] - pad.pos.z;
    const level = placeLevel(pad.pos.x, pad.pos.z); // 0: no level from wherever the car was survives the jump
    Object.assign(car.s, { x: pad.pos.x, z: pad.pos.z, level, y: groundHeight(pad.pos.x, pad.pos.z, level), heading: Math.atan2(-dx, -dz), speed: 0, steer: 0, vy: 0, air: false });
    dialogs.forEach((d) => d.open && d.close());
    stepCar(car, keys, 0);
    placeCamera(0, true);
    checkPads();
    updateWhere();
  }

  // Drop the car on the road just outside a district's arch, facing in
  function teleportDistrict(key) {
    if (raceOnGrid()) return onGridNote();
    const tr = trackAtDistrict(key);
    if (tr) return goToTrackStart(tr.id); // a track's district (the Raceway, the Lagoon): its own grid, whatever track is active
    raceCancel("Lap cancelled: you jumped elsewhere");
    jumped = true;
    const r = roads.find((x) => (x.kind === "spoke" || x.kind === "drive") && x.to === key);
    if (!r) return placeCar(entry.spawn.x, entry.spawn.z, entry.spawn.heading); // no arch road to land on: HQ, never a throw
    const t = Math.max(0, 1 - 16 / r.len);
    const p = r.curve.getPointAt(t), tan = r.curve.getTangentAt(t);
    const level = placeLevel(p.x, p.z);
    Object.assign(car.s, { x: p.x, z: p.z, level, y: groundHeight(p.x, p.z, level), heading: Math.atan2(-tan.x, -tan.z), speed: 0, steer: 0, vy: 0, air: false });
    dialogs.forEach((d) => d.open && d.close());
    stepCar(car, keys, 0);
    placeCamera(0, true);
    checkPads();
    updateWhere();
  }

  // Put the car down somewhere, stopped (the raceway's start). `s`, the lap distance of a grid or start-line placement, picks
  // the arm on a bridge deck's footprint (terrain.js placeLevel: the deck on its over pass); with none the car is on level 0
  function placeCar(x, z, heading, s) {
    jumped = true;
    const level = placeLevel(x, z, s);
    Object.assign(car.s, { x, z, level, y: groundHeight(x, z, level), heading, speed: 0, steer: 0, vy: 0, air: false });
    dialogs.forEach((d) => d.open && d.close());
    stepCar(car, keys, 0);
    placeCamera(0, true);
    checkPads();
    updateWhere();
  }
  initRace({ show, compButton: (id) => comp?.button(id) ?? null, place: placeCar, car, scene, record: (rec) => celebrate(rec, { self: true }), sound: (cue) => sound[cue]?.(), live: onLap, focus: () => { boardId = trackDef()?.id ?? boardId; focusBoard(); } }); // "See it on the board": the raced track's
  initArcade({ show, sound, isDark: () => dark });
  initEmotes({ send: sendEmote, myGroup: car.group, groupFor: peerGroup });
  let raceHere = null; // the race track under the car, or null (race-live-math.js raceTrackHere), set in the 16-frame block
  initRaceLive({ place: placeCar, note: raceNote, cancelLap: () => raceCancel("Lap cancelled: on the grid"), closeSheets: () => dialogs.forEach((d) => d.open && d.close()), sound, raceTrack: () => raceHere });

  // ── A new #1 on the Raceway: fireworks for everyone here, a note, the board and ghost refreshed ──
  // The setter hears it from their own post (while the finish sheet is up, so it waits for the sheet to close); everyone
  // else hears it from the room. celebrateOnce keeps the two from doubling up.
  let celebrated = null, celebrationPending = null;
  function launchFireworks() {
    if (!fireworks) return;
    // Each rocket asks for the car's position and heading when it leaves the ground, so they stay ahead of you as you drive
    fireworks.userData.launch(() => { const s = car.s; return { x: s.x, y: s.y, z: s.z, fx: -Math.sin(s.heading), fz: -Math.cos(s.heading), v: s.speed }; }, { ahead: 50 });
  }
  function showCelebration({ rec, self }) {
    peersNote(celebrationNote(rec, self, formatTime(rec.ms), trackName(rec.track || trackDef()?.id)), 6000); // the record's own track by name (the active one when it names none)
    launchFireworks();
    sound.fanfare();
  }
  function celebrate(rec, { self = false } = {}) {
    if (!rec || !Number.isFinite(rec.ms)) return;
    const r = celebrateOnce(celebrated, rec, Date.now());
    celebrated = r.seen;
    if (!r.fire) return;
    if (!self) { fetchTop(rec.track || undefined); refreshGhost(rec.track || undefined); } // the record's own track (the active one when the room says none)
    if (anyOpen()) celebrationPending = { rec, self };
    else showCelebration({ rec, self });
  }

  // ── Other visitors ────────────────────────────────────────────────────
  initPeers({ scene, car, renderer, camera, zone: entry.zone, tierName: () => tierName, enabled: entry.multiplayer && new URLSearchParams(location.search).get("mp") !== "0", spray: sprayAt });
  const peerItem = (p) => {
    const li = document.createElement("li");
    li.className = "peers-item";
    const dot = document.createElement("i");
    dot.className = "peers-dot";
    dot.style.setProperty("--c", p.colour);
    const where = p.zone == null || p.zone === peersState().zone ? p.district : `on ${zoneName(p.zone)}`; // the label tells venues apart: only someone elsewhere gets one (my own row has no zone)
    li.append(dot, Object.assign(document.createElement("strong"), { textContent: p.name }), Object.assign(document.createElement("span"), { textContent: where }));
    return li;
  };
  // Zone names for the sheet: the hub, or a track's name from the registry (read once, when the sheet first opens)
  let trackNames = null;
  // (a track hidden from this visitor is "another track": its registry name and its id both stay unsaid)
  const zoneName = (z) => (z === "hub" ? "the hub" : shownTrackName(z, tracks(), visitorFlags()) === null && tracks().some((t) => t.id === z) ? "another track" : trackNames?.[z] || z);
  function loadTrackNames() {
    if (trackNames) return;
    trackNames = {};
    fetch("/ecosystem/tracks/tracks.json").then((r) => (r.ok ? r.json() : {})).then((reg) => {
      for (const [id, t] of Object.entries(reg || {})) if (typeof t?.name === "string") trackNames[id] = t.name;
      if ($("peers").open) fillPeersSheet(peersState());
    }).catch(() => {});
  }
  let noteTimer = null;
  function peersNote(text, ms = 2200) {
    if (anyOpen()) return;
    const el = $("peers-note");
    el.textContent = text;
    el.hidden = false;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { el.hidden = true; }, ms);
  }
  function drawPeers(state) {
    const chip = $("peers-chip"), n = Math.max(0, (state.online ?? state.peers.length + 1) - 1); // everyone, in any zone
    chip.dataset.status = state.status;
    const label = (long, short) => { chip.querySelector(".chip-long").textContent = long; chip.querySelector(".chip-short").textContent = short; };
    if (state.status === "on") { chip.hidden = false; label(n ? `${n + 1} driving` : "Just you", String(n + 1)); }
    else if (state.status === "offline") { chip.hidden = false; label("Offline", "Off"); }
    else if (state.status === "dup") { chip.hidden = false; label("In another tab", "Tab"); }
    else chip.hidden = true;
    chip.setAttribute("aria-label", state.status === "on" ? `${n + 1} driving now, open the list` : state.status === "dup" ? "This device is driving in another tab" : "Who's driving now");
    if ($("peers").open) fillPeersSheet(state);
    if ($("map").open) fillMapPeers(state);
  }
  function fillPeersSheet(state) {
    const list = $("peers-list"), st = $("peers-status");
    list.replaceChildren(...[...(state.me ? [{ ...state.me, district: ownDistrict(state.me) }] : []), ...state.peers].map(peerItem));
    st.textContent = state.status === "on" ? (state.peers.length ? "" : "Nobody else right now. Send a friend the link.") : state.status === "offline" ? "The room is away. Reconnecting." : state.status === "dup" ? "This device is driving in another tab. Reload here to drive in this one." : "Multiplayer is off for this session.";
    if (document.activeElement !== $("peers-name")) $("peers-name").value = state.me?.name || "";
  }
  // Your own row: the "you" tag only once a name is chosen (the default name is "You", so the row read "You you")
  const ownDistrict = (me) => (me.name === "You" ? whereText : `you · ${whereText}`);
  function fillMapPeers(state) {
    const old = $("map-peers");
    if (old) old.remove();
    if (!state.peers.length) return;
    const wrap = document.createElement("div");
    wrap.id = "map-peers";
    const ul = document.createElement("ul");
    ul.className = "peers-list";
    ul.append(...[...(state.me ? [{ ...state.me, district: ownDistrict(state.me) }] : []), ...state.peers].map(peerItem)); // the count above includes you, so the list does too
    wrap.append(Object.assign(document.createElement("p"), { className: "map-group", textContent: `Driving now: ${state.peers.length + 1}` }), ul);
    $("map-live").after(wrap);
  }
  onPeers((state, event) => {
    drawPeers(state);
    if (event?.type === "join" && event.name) peersNote(`${event.name} just arrived`);
    if (event?.type === "record") celebrate(event);
    if (event?.type === "emote") showBubble(event.id, event.e);
    if (event?.type === "race") raceEvent(event.m);
    if (event?.type === "offline" || event?.type === "on" || event?.type === "dup") raceReset(); // a new socket is a new identity: any race is over for us
    if (event?.type === "dup") peersNote("This device is driving in another tab", 6000); // final: peers.js does not reconnect
    if (event?.type === "err") {
      raceError(event);
      const why = { race_full: "The grid is full (8). You can watch.", race_running: "A race is already on. Wait for it to finish.", race_none: "That race is over." }[event.error];
      if (why) raceNote(why, 3000);
    }
    redrawRaceButtons();
    if (event?.type === "named") {
      const why = { reserved: `"${event.asked}" is reserved here, so you're ${event.name}.`, rude: `That name won't do here, so you're ${event.name}.`,
        bad: `That name won't work (1 to 20 ordinary characters), so you're ${event.name}.`, taken: `Someone here is already ${event.asked}, so you're ${event.name}.` };
      $("peers-status").textContent = why[event.reason] || `You're ${event.name} on the road.`;
    }
    if (event?.type === "err" && event.error === "rate") $("peers-status").textContent = "One name change every 10 seconds.";
  });
  $("peers-chip").addEventListener("click", () => { loadTrackNames(); fillPeersSheet(peersState()); show($("peers")); });
  $("peers-form").addEventListener("submit", (e) => {
    e.preventDefault();
    setPeerName($("peers-name").value);
    $("peers-status").textContent = "Saving…";
  });

  // A track's Go to start: it becomes the active track (a lap running on another is cancelled first), then the car goes to its grid
  function goToTrackStart(id) {
    if (raceOnGrid()) return onGridNote();
    raceCancel("Lap cancelled: you jumped elsewhere");
    if (trackDef()?.id !== id && setActiveTrack(id)) onTrackChange(id);
    toStart();
  }
  const trackAtDistrict = (key) => tracks().find((t) => (roads.find((r) => r.kind === "track" && r.track === t.id)?.from ?? "raceway") === key);
  // The RealFi Raceway's start (Race control, ?start=1, the intro's Race, a guide's Drive there), whatever track is active
  const raceStart = () => goToTrackStart((trackAtDistrict("raceway") ?? tracks()[0]).id);
  // One track's Map group (map-math.js trackMapGroup): its name with Go to start, its top 3, and Post my best when this device
  // has a best that never made the board (6 Nov 2026: a refused lap could only be posted from a finish card)
  function trackGroup(t) {
    const g = Object.assign(document.createElement("div"), { className: "map-track" });
    g.dataset.track = t.id;
    const h = Object.assign(document.createElement("div"), { className: "map-group-row" });
    h.append(Object.assign(document.createElement("p"), { className: "map-group", textContent: t.name }));
    const start = Object.assign(document.createElement("button"), { type: "button", className: "map-read", textContent: "Go to start" });
    start.setAttribute("aria-label", `Go to ${placeName(t.name)} start line`);
    start.addEventListener("click", () => goToTrackStart(t.id));
    h.append(start);
    g.append(h);
    fillTrackGroup(g, t);
    return g;
  }
  // The top 3 and the offer, redrawn when the track's board changes (the header stays)
  function fillTrackGroup(g, t) {
    const m = trackMapGroup({ name: t.name, board: raceBoard(t.id), best: deviceBest(t.id), fmt: formatTime });
    g.querySelector(".map-top, .map-top-note")?.remove();
    g.querySelector(".map-best")?.remove();
    const top = m.rows.length ? Object.assign(document.createElement("ol"), { className: "race-top map-top" }) : Object.assign(document.createElement("p"), { className: "muted race-top-empty map-top-note", textContent: m.note });
    for (const r of m.rows) {
      const li = document.createElement("li");
      li.append(Object.assign(document.createElement("span"), { textContent: r.name }), Object.assign(document.createElement("span"), { className: "race-top-ms", textContent: r.time }));
      top.append(li);
    }
    g.append(top);
    if (!m.offer) return fillTrackExtra(g, t);
    const row = Object.assign(document.createElement("div"), { className: "map-group-row map-best" });
    const post = Object.assign(document.createElement("button"), { type: "button", className: "map-read", textContent: "Post my best" });
    post.setAttribute("aria-label", `Post your best ${t.name} lap, ${formatTime(deviceBest(t.id).ms)}, to the leaderboard`);
    post.addEventListener("click", () => { $("map").close(); openBest(t.id); });
    row.append(Object.assign(document.createElement("p"), { className: "muted", textContent: m.offer.text }), post);
    g.append(row);
    fillTrackExtra(g, t);
  }
  // A track's extra sheet on its card: a chip like the card's others, after the best row (comp.button: null for most tracks)
  function fillTrackExtra(g, t) {
    g.querySelector(".map-entry")?.remove();
    const enter = comp?.button(t.id) ?? null;
    if (!enter) return;
    enter.className = "map-read entry-open";
    const row = Object.assign(document.createElement("div"), { className: "map-group-row map-entry" });
    row.append(enter);
    g.append(row);
  }
  // Map view's three tabs (Places, Tracks, Settings): one panel shown, arrow keys move between tabs (map-math.js nextTab)
  const mapTabs = [...document.querySelectorAll("#map-tabs .tab")];
  function showMapTab(key, focus = false) {
    for (const t of mapTabs) {
      const on = t.dataset.tab === key;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute("aria-controls")).hidden = !on;
      if (on && focus) t.focus();
    }
    $("map-title").textContent = { places: "Where to?", tracks: "Pick a track", settings: "Settings" }[key];
    $("map").scrollTop = 0;
  }
  mapTabs.forEach((t) => {
    t.addEventListener("click", () => showMapTab(t.dataset.tab));
    t.addEventListener("keydown", (e) => {
      const to = nextTab(mapTabs.map((x) => x.dataset.tab), t.dataset.tab, e.key);
      if (to) { e.preventDefault(); e.stopPropagation(); showMapTab(to, true); }
    });
  });
  const stopCard = (s) => {
    const li = document.createElement("li");
    li.className = "map-item";
    const go = document.createElement("button");
    go.type = "button";
    go.className = "map-go";
    go.setAttribute("aria-label", `Go to ${s.name}`);
    go.append(Object.assign(document.createElement("strong"), { textContent: s.name }), Object.assign(document.createElement("span"), { textContent: s.summary }));
    // The raceway's card goes to the start line, as "Go to start" and "Race again" do; Read still opens its sheet
    go.addEventListener("click", () => (s.key === "raceway" ? raceStart() : teleport(s)));
    const read = document.createElement("button");
    read.type = "button";
    read.className = "map-read";
    read.textContent = "Read";
    read.setAttribute("aria-label", `Read about ${s.name}`);
    read.addEventListener("click", () => openStop(s));
    li.append(go, read);
    return li;
  };
  const districtStops = (key) => {
    const ul = Object.assign(document.createElement("ul"), { className: "map-list" });
    ul.append(...stops().filter((s) => s.district === key).map(stopCard));
    return ul;
  };
  function openMap(tab = "places") {
    raceCancel("Lap cancelled: Map view");
    hideTracksTip();
    for (const t of shownTracks()) if (Date.now() - raceBoard(t.id).at > 60_000) fetchTop(t.id); // every listed track's board, not only the active one's
    fillStats($("map-live"), ["volume24h", "openInterest", "markets", "maxLeverage"]);
    // Places: one row per district (its colour, its name, how many stops), opened to show its stops. Every row starts
    // closed, so the whole world fits on one screen (the flat list ran to 22 on a phone); the car's district says "You are here"
    const places = Object.entries(districts()).filter(([key]) => !trackAtDistrict(key) && stops().some((s) => s.district === key)).map(([key, d]) => {
      const det = Object.assign(document.createElement("details"), { className: "map-district" });
      det.style.setProperty("--district", `#${d.colour.toString(16).padStart(6, "0")}`);
      const n = stops().filter((s) => s.district === key).length;
      const sum = document.createElement("summary");
      sum.append(Object.assign(document.createElement("span"), { className: "map-district-dot" }), Object.assign(document.createElement("span"), { className: "map-district-name", textContent: d.name }));
      if (d.name === whereText) sum.append(Object.assign(document.createElement("span"), { className: "map-district-here", textContent: "You are here" }));
      sum.append(Object.assign(document.createElement("span"), { className: "map-district-count", textContent: placeCount(n) }));
      const body = Object.assign(document.createElement("div"), { className: "map-district-body" });
      if (key !== "hub") {
        const go = Object.assign(document.createElement("button"), { type: "button", className: "map-read map-drive-in", textContent: "Drive in" });
        go.setAttribute("aria-label", `Go to ${placeName(d.name)} entrance`);
        go.addEventListener("click", () => teleportDistrict(key));
        body.append(go);
      }
      body.append(districtStops(key));
      det.append(sum, body);
      return det;
    });
    $("map-groups").replaceChildren(...places);
    // Tracks: each track's name with Go to start, its top 3 and Post my best, then its district's own cards (race control)
    const listed = shownTracks();
    $("map-tracks").replaceChildren(...Object.keys(districts()).flatMap((key) => {
      const t = trackAtDistrict(key);
      if (!t || !listed.includes(t)) return [];
      const ul = districtStops(key);
      return ul.children.length ? [trackGroup(t), ul] : [trackGroup(t)];
    }));
    $("map-tab-tracks").hidden = !listed.length;
    showMapTab(tab === "tracks" && !listed.length ? "places" : tab);
    show($("map"));
    fillMapPeers(peersState());
  }
  // The racetrack card: once per browser, a few seconds after Start driving, for a visitor still at HQ who has not been told
  // a track exists (10 Nov 2026: most opens never reached one). Show me opens Map view on Tracks; either button, or 20 s, ends it for good.
  let tracksTipTimer = 0, tracksTipWatch = 0;
  function hideTracksTip() {
    clearTimeout(tracksTipTimer);
    clearInterval(tracksTipWatch);
    $("tracks-tip").hidden = true;
  }
  function offerTracksTip() {
    const line = trackCountLine(shownTracks().length);
    let seen = true;
    try { seen = localStorage.getItem("eco-tracks-tip") === "1"; } catch {}
    if (seen || !line) return;
    tracksTipTimer = setTimeout(() => {
      const busy = () => anyOpen() || !$("race-hud").hidden || !$("prompt").hidden || !$("race-invite").hidden || !$("board-prompt").hidden;
      if (busy()) return; // they are already somewhere: no card, and it may show on a later visit
      try { localStorage.setItem("eco-tracks-tip", "1"); } catch {}
      $("tracks-tip-text").textContent = line;
      $("tracks-tip").hidden = false;
      const until = Date.now() + 20_000;
      tracksTipWatch = setInterval(() => { if (busy() || Date.now() > until) hideTracksTip(); }, 400); // a pad's card, a sheet or a lap takes its place
    }, 6000);
  }
  $("tracks-tip-no").addEventListener("click", hideTracksTip);
  $("tracks-tip-go").addEventListener("click", () => openMap("tracks"));
  $("open-map").addEventListener("click", () => openMap());
  // The Fill Yard's figures tick every second while its sheet is open
  onYardStats(() => { if ($("stop").open && (openKey === "fillyard" || openKey === "monument-developers")) fillStats($("stop-live"), stops().find((x) => x.key === openKey).live); });
  onMonumentStats(() => { const ks = $("stop").open && openKey?.startsWith("monument-") ? stops().find((x) => x.key === openKey)?.live : null; if (ks) fillStats($("stop-live"), ks); }); // the Orrery has no live keys: nothing to refresh
  onBoard(() => { // a board reply (or a posted best) redraws that track's group while the Map is open
    for (const g of document.querySelectorAll("#map-tracks .map-track")) fillTrackGroup(g, tracks().find((t) => t.id === g.dataset.track));
  });
  $("intro-map").addEventListener("click", () => openMap());
  $("start").addEventListener("click", () => { $("intro").close(); offerTracksTip(); });
  $("intro-race").addEventListener("click", () => { $("intro").close(); raceStart(); });
  // Browsers allow sound only after a gesture: the first click or key on the page starts the context
  for (const id of ["start", "intro-race", "intro-map", "sound-chip"]) $(id).addEventListener("click", () => sound.unlock());
  addEventListener("keydown", () => sound.unlock(), { once: false });
  addEventListener("pointerdown", () => sound.unlock());
  // The mute chip (HUD) and the Sound / Music switches (Map view) all show one state
  const soundChip = $("sound-chip");
  soundChip.hidden = typeof AudioContext === "undefined";
  // Writes only what changed: rewriting the label's text node under a pressed pointer can swallow the click
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const setAttr = (el, name, value) => { if (el.getAttribute(name) !== value) el.setAttribute(name, value); };
  function drawSound() {
    const st = sound.state();
    setAttr(soundChip, "aria-pressed", String(st.on));
    setAttr(soundChip, "aria-label", st.on ? "Mute sound" : "Unmute sound");
    setAttr(soundChip, "title", st.on ? "Mute sound" : "Unmute sound");
    document.querySelectorAll("[data-sound]").forEach((b) => setAttr(b, "aria-checked", String(st.on)));
    document.querySelectorAll("[data-music]").forEach((b) => setAttr(b, "aria-checked", String(st.music)));
  }
  sound.onChange(drawSound);
  drawSound();
  if (new URLSearchParams(location.search).get("mix") === "1") import("./mix.js").then((m) => m.mountMixer(sound)); // tuning panel, by request only
  soundChip.addEventListener("click", () => sound.setOn(!sound.state().on));
  document.querySelectorAll("[data-sound]").forEach((b) => b.addEventListener("click", () => { sound.unlock(); sound.setOn(!sound.state().on); }));
  document.querySelectorAll("[data-music]").forEach((b) => b.addEventListener("click", () => { sound.unlock(); sound.setMusic(!sound.state().music); }));
  // The Ghost row: shows or hides the #1 lap's ghost car, saved in this browser
  const drawGhostPref = () => document.querySelectorAll("[data-ghost]").forEach((b) => setAttr(b, "aria-checked", String(ghostShown())));
  document.querySelectorAll("[data-ghost]").forEach((b) => b.addEventListener("click", () => { setGhostPref(!ghostShown()); drawGhostPref(); }));
  drawGhostPref();
  // The Other drivers row: Show or Hide the other cars, kept in this browser (peers.js)
  const drawOthers = () => document.querySelectorAll("[data-others]").forEach((b) => setAttr(b, "aria-pressed", String(b.dataset.others === othersChoiceNow())));
  document.querySelectorAll("[data-others]").forEach((b) => b.addEventListener("click", () => { setOthersPref(b.dataset.others); drawOthers(); }));
  drawOthers();
  document.querySelectorAll("[data-quality]").forEach((b) =>
    b.addEventListener("click", () => {
      qualityPref = b.dataset.quality;
      try { localStorage.setItem("eco-quality", qualityPref); } catch {}
      tierName = qualityPref === "auto" ? tierName : qualityPref;
      applyTier();
      applyTheme();
    }),
  );

  // ── Live data ─────────────────────────────────────────────────────────
  let cratesAdded = false;
  // Chart Ridge: hourly closes, fetched at most every five minutes, applied when the hour turns (or at first) and only
  // while the local car is clear of the ridge, so the ground never moves under anyone (remote cars read the same
  // height function on their own screens)
  let ridgePending = null, ridgeHour = -1, ridgeFetchedAt = 0;
  const hourNow = () => Math.floor(Date.now() / 3.6e6);
  async function pollRidge() {
    if (Date.now() - ridgeFetchedAt < 5 * 60_000) return;
    ridgeFetchedAt = Date.now();
    const closes = await fetchKlines();
    if (closes.length >= 2 && (hourNow() !== ridgeHour || !ridgeSeries().profile)) ridgePending = closes;
  }
  function applyRidge(closes) {
    setRidgeSeries(closes);
    ridgeMesh?.userData.refresh();
    grass?.userData.reseat?.(); // tufts in the corridor follow the ground
    ridgeHour = hourNow();
    ridgePending = null;
  }
  setInterval(() => { if (ridgePending && !onRidge(car.s.x, car.s.z)) applyRidge(ridgePending); }, 1000);
  // Funding windsocks: Strike's comparison, fetched at most every five minutes and applied at once (nothing on the road
  // or under a car moves; the socks ease to the new rates)
  let fundingFetchedAt = 0, fundingOk = false;
  async function pollFunding() {
    if (!pollDue(Date.now(), fundingFetchedAt, fundingOk)) return; // five minutes after a good fetch, thirty seconds after a failed one
    fundingFetchedAt = Date.now();
    const map = normaliseFunding(await fetchFunding());
    fundingOk = !!map;
    if (map) windsocks?.userData.apply(map);
  }

  async function refresh() {
    if (entry.builders.ridge) pollRidge(); // a venue has no ridge or windsocks to feed
    if (entry.builders.windsocks) pollFunding();
    try {
      live = await fetchLive();
      if (!cratesAdded && entry.builders.districts) {
        cratesAdded = true;
        const c = districts().perps.centre;
        addCrates(scene, live.tickers, c[0], c[1], districts().perps.colour);
        crates.forEach((cr) => cr.redraw(pal()));
      }
      boards.forEach((b) => b(pal()));
      setTicker(live.quotes, live.values);
      applyMonuments(live.monuments);
      if ($("stop").open && openKey) {
        const s = stops().find((x) => x.key === openKey);
        if (s.live) fillStats($("stop-live"), s.live);
      }
      if ($("map").open) fillStats($("map-live"), ["volume24h", "openInterest", "markets", "maxLeverage"]);
    } catch (err) {
      console.warn("[eco] live data", err);
    }
  }

  // ── Auto quality: drop a tier when frames run slow while driving (the rule is in quality-math.js) ──
  let slowN = 0, frameN = 0, lastDrop = 0, warmed = false;
  function watchFrames(dt, t) {
    if (qualityPref !== "auto" || paused) return;
    frameN++;
    if (dt * 1000 > SLOW_MS) slowN++;
    if (frameN < WINDOW) return;
    const share = slowN / frameN;
    slowN = 0; frameN = 0;
    if (!warmed) { warmed = true; return; } // the first window after the sheet closes is shaders compiling and models landing
    const next = nextTier(share, tierName, t, lastDrop);
    if (!next) return;
    tierName = next;
    lastDrop = t;
    applyTier();
    applyTheme();
    console.info(`[eco] quality → ${tierName} (${Math.round(share * 100)}% of frames over ${SLOW_MS} ms)`);
  }

  // ── Loop ──────────────────────────────────────────────────────────────
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    post.setSize(w, h, renderer.getPixelRatio());
    camera.aspect = w / h;
    baseFov = w < h ? 68 : 55;
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
    if (focus.on) focusAim(); // the board zoom's pose depends on the aspect
    dust?.userData.setScale(h * renderer.getPixelRatio());
    spray?.userData.setScale(h * renderer.getPixelRatio());
    fireworks?.userData.setScale(h * renderer.getPixelRatio());
    snow?.userData.setScale(h * renderer.getPixelRatio());
    if (arcadeOpen()) post.render(); // the loop isn't drawing behind the arcade sheet; setSize cleared the canvas, so draw once
  }
  addEventListener("resize", resize);

  const clock = new THREE.Clock();
  let frameNo = 0;
  let debugCam = false; // test hook: hold the camera still for overview shots
  let cineCam = null; // test hook (clips): called after the chase camera each frame to place the camera itself
  let arrival = null; // the opening flight owns the camera until it lands
  let drove = false; // the first throttle press sends the "drive" funnel stage (race.js pageStage), once per page load
  function frame() {
    fps?.begin();
    const raw = clock.getDelta();
    const dt = Math.min(raw, 1 / 30);
    const t = clock.elapsedTime;
    pad.poll(anyOpen()); // a game controller, if one is connected; with a sheet open it lets go of the car as the keyboard does
    if (!paused) {
      const px = car.s.x, pz = car.s.z, wasAir = car.s.air;
      const info = stepCar(car, raceLocked() || focus.on ? NO_KEYS : keys, dt);
      if (keys.up && !drove) { drove = true; pageStage("drive"); }
      if (info.event) car.lastEvent = info.event; // QA scripts read it
      { const j = jumpAt(px, pz) || jumpAt(px - info.fx, pz - info.fz); if (stuntTakeoff(wasAir, car.s.air, j, info.fx, info.fz)) stuntStart(j); } // off a stunt ramp, heading up it: the side-on camera
      brakeLights(car, keys.down && car.s.speed > 0.3 && !car.s.air, post.on, info.boost > 0);
      fps?.mark("car"); // the ?fps=1 readout's sections: the car's step
      sound.tick(dt, { speed: car.s.speed, throttle: (keys.up ? 1 : 0) - (keys.down ? 1 : 0), surface: car.s.air ? "air" : info.wet ? "water" : info.surface === "tarmac" ? "tarmac" : info.dirt ? "dirt" : onCobbles(car.s.x, car.s.z) ? "cobble" : "grass", boost: info.boost > 0 });
      fps?.mark("sound"); // the engine and road sounds following the car
      if (info.event?.landed > 4) sound.land(Math.min(1, info.event.landed / 14));
      if (info.event?.splash) sound.splash(Math.min(1, info.event.splash / 16));
      if (info.event?.boost) { sound.boost(); if (inRaceway(car.s.x, car.s.z)) raceNote("Boost!", 900); }
      // The chase camera widens a little while boosting, and comes back
      const wantFov = baseFov + (info.boost > 0 ? 7 : 0);
      if (Math.abs(camera.fov - wantFov) > 0.05) { camera.fov += (wantFov - camera.fov) * (1 - Math.exp(-dt * 6)); camera.updateProjectionMatrix(); }
      raceTick(px, pz, car.s.x, car.s.z, car.s.heading, dt);
      raceLiveTick();
      sendPose(car.s, jumped, performance.now());
      jumped = false;
      emitDust(dt, info);
      emitSpray(dt, info);
      checkPads();
      boardPromptTick(dt);
      updateWhere();
    }
    foot = footStep(foot, paused ? 0 : car.s.speed, dt); // the footer fades while driving and comes back after a moment still
    if (foot.driving !== document.body.classList.contains("is-driving")) document.body.classList.toggle("is-driving", foot.driving);
    if (paused) sound.pauseEngine(); // a sheet is open: engine off, not idling behind the text
    fps?.mark("chores"); // the race, the pose sent to the room, dust and spray emitted, pads and the place name
    stepCrates(dt);
    fps?.mark("crates");
    flowTick(dt);
    crowdTick(dt, camera);
    degenTick(dt, { carX: car.s.x, carZ: car.s.z, camera, tierName });
    monumentsTick(dt);
    peersTick(dt, camera.position);
    emoteTick();
    fps?.mark("world"); // the Fill Yard, the monuments, other visitors, emotes
    dust?.userData.step(dt);
    spray?.userData.step(dt);
    fireworks?.userData.step(dt);
    snow?.userData.tick(t, camera.position);
    grass?.userData.tick(t);
    waterMesh?.userData.tick(t);
    blimp?.userData.tick(t);
    sky.userData.tick(t, dt, camera.position);
    look?.tick(t, peerCars());
    fps?.mark("fx"); // dust, spray, fireworks, grass, water, the blimp, the sky
    if (arrival?.active) arrival.tick(dt);
    else if (!debugCam) { placeCamera(dt); stuntTick(dt); focusTick(dt); cineCam?.(dt); }
    if ((frameNo++ & 15) === 0) {
      if (!debugCam) cullDistricts();
      // The track raced follows the car: entering another track's raceway between laps makes it the active one (a lap left
      // running there is cancelled first). Every 16 frames is soon enough: the raceway reaches 30 m past the road, about
      // 1.25 s at the car's 24 m/s top speed, and 16 frames is 0.27 s at 60 fps (1.07 s even at 15 fps).
      const at = racewayOf(car.s.x, car.s.z), here = at !== null, cur = trackDef()?.id ?? null;
      if (cur !== null) {
        const sw = activeFor({ here: at, current: cur, lapRunning: lapRunning(), held: raceOnGrid() });
        if (sw.cancel) raceCancel("Lap cancelled: another track");
        else if (sw.id !== cur && setActiveTrack(sw.id)) onTrackChange(sw.id);
      }
      raceHud(here);
      raceRefresh(here);
      raceHere = raceTrackHere({ here: at, active: trackDef()?.id ?? null }); // the Race button's track (race-live.js), after any switch
      redrawRaceButtons();
    }
    animated.forEach((f) => f(t));
    if (!reduceMotion) {
      const pulse = 0.65 + Math.sin(t * 3) * 0.2;
      pads.forEach((p) => (p.ring.material.opacity = p === activePad ? 1 : pulse));
      for (const id of boardIds()) boardMarker(id).ring.material.opacity = boardAt && id === boardId ? 1 : pulse; // each board's marker pulses like a pad
    }
    fps?.draw();
    if (!arcadeOpen()) post.render(); // the game in the arcade sheet gets the GPU; the world holds its last frame behind it
    watchFrames(raw, t);
    fps?.end();
    requestAnimationFrame(frame);
  }

  await document.fonts.ready;
  await load.step("Painting the grass");
  applyTier();
  applyTheme();
  stepCar(car, keys, 0);
  placeCamera(0, true);
  updateWhere();
  refresh();
  setInterval(refresh, 30_000);
  // Nearly nothing above moves once built: freeze its matrices (freeze.js), now and again once the Blender models have replaced
  // their blockouts (the models' static nodes are frozen then; the live ones were marked when their motion was attached)
  freezeStatic(scene);
  // Then each district's static geometry becomes one mesh per material (merge.js), so does what stands outside the districts, and
  // the pieces inside each thing that moves become one mesh
  function mergeWorld() {
    const districts = new Set(Object.values(districtGroups));
    const removed = Object.values(districtGroups).flatMap((g) => mergeStatic(g));
    removed.push(...mergeStatic(scene, (o) => districts.has(o)));
    const movers = []; // the live groups (a prop, a stack of coins, the blimp): their static pieces become one mesh each
    scene.traverse((o) => { if (o.userData.live === true && o.children.length) movers.push(o); });
    for (const o of movers) removed.push(...collapseStatic(o));
    disposeOrphans(scene, removed);
    pruneEmpty(scene, (o) => districts.has(o));
  }
  modelsReady().then(() => { freezeStatic(scene); mergeWorld(); });
  requestAnimationFrame(frame);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await load.step("Fetching the car and live figures");
  await Promise.all([
    sleep(700), // long enough to read as a moment, not a flicker
    Promise.race([Promise.allSettled([modelsReady(), car.ready]), sleep(8000)]),
  ]);
  load.done();
  await paint();
  await paint(); // a drawn frame behind it
  // A deep link (?stop=, ?district=, ?start=1) lands straight on the place with no flight and no intro; wantsArrival() is
  // not consulted, so its once-per-tab flag stays unset and a later plain visit still gets the arrival.
  // The world starts paused and only a closing sheet unpauses it, so the links that open no sheet unpause here.
  // Strike HQ has no spoke road of its own (teleportDistrict needs one), so its link lands at the spawn by the hub.
  // A track link (?track=<slug>, where the old track pages redirect: vercel.json) makes that track the active one and puts
  // the car on its grid, then the opening flight comes in over that track (entries.js trackFlight) instead of HQ, and the
  // car can drive when it lands (no intro: the visitor came to race). Reduced motion or a second visit in the tab: no flight.
  // The track ids are tracks.json's keys (qa/deeplink-unit.mjs checks the two lists match).
  // A track hidden from this visitor is no destination: its ?track= and ?district= links are a normal visit (it is behind a hoarding)
  const world = { districts: districts(), roads, tracks: tracks() };
  const deepLink = parseDeepLink(location.search, stops().map((s) => s.key), Object.keys(districts()).filter((k) => !hiddenDistrict(k, world, SHOWN)), tracks().filter((t) => !isHidden(t, SHOWN)).map((t) => t.id));
  // The opening flight from `over` ({ hq, start, fog } for startArrival) down to the chase pose behind the car where it is now
  const fly = (over, onDone) => {
    const fx = -Math.sin(car.s.heading), fz = -Math.cos(car.s.heading);
    arrival = startArrival({
      camera, scene, sky, car, ...over, stepCar,
      chase: { pos: camera.position.clone(), look: camLook.clone() },
      settle: () => { placeCamera(0, true); checkPads(); updateWhere(); },
      landed: () => { car.s.squash = 0.32; emitDust(0, { event: { landed: 10 }, fx, fz, dirt: false }); },
      onDone,
    });
  };
  // ?enter=1 opens the track's extra sheet once the visitor has landed (comp.open asks its state: nothing while it is hidden,
  // and no sheet at all for a visitor whose page never loaded it)
  const wantsEnter = new URLSearchParams(location.search).get("enter") === "1";
  let entered = false;
  const openEnter = () => { if (wantsEnter && !entered) { entered = true; compReady.then((c) => c?.open()); } };
  if (deepLink.kind === "track") {
    if (deepLink.key !== trackDef()?.id && setActiveTrack(deepLink.key)) onTrackChange(deepLink.key); // its board and ghost fetched
    toStart(); // the active track's grid, the chase camera behind it
    const drive = () => { paused = false; openEnter(); };
    if (wantsArrival()) { const f = trackFlight(trackDef()); fly({ hq: f.look, start: f, fog: f.fog }, drive); } else drive();
  }
  else if (deepLink.kind === "start") { raceStart(); paused = false; }
  else if (deepLink.kind === "district") { if (deepLink.key === "hub") placeCar(entry.spawn.x, entry.spawn.z, entry.spawn.heading); else teleportDistrict(deepLink.key); paused = false; }
  else if (deepLink.kind === "stop") { const s = stops().find((x) => x.key === deepLink.key); teleport(s); openStop(s); $("stop").querySelector("[data-close] .br-button-label").textContent = "Start driving"; } // nobody has driven yet; openStop puts "Keep driving" back next time
  // The flight starts under the loader, so the first frame anyone sees is already moving
  else if (entry.arrival === "flight" && wantsArrival()) fly({ hq: districts().hub.centre }, () => { show($("intro")); openEnter(); });
  else show($("intro"));
  if (!arrival) openEnter(); // no flight: at once (a flight opens it as it lands)
  $("loader").classList.add("is-done");
  pageStage("loaded"); // the funnel: the page got past its loader
  setTimeout(() => $("loader").remove(), 450);

  // Test hook for automated checks (no effect on play)
  window.__eco = { look, monuments: { state: monumentsState, injectSlpFills }, car, teleport: (key) => teleport(stops().find((s) => s.key === key)), keys, stick, focusBoard, focusEnd, focus, boardPose, boardMarker, camera, project: (x, y, z) => { const v = new THREE.Vector3(x, y, z).project(camera); return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight }; }, jumps, groundHeight, placeCamera, placeCar, decks, colliders, pads, deepLink, paused: () => paused,
    blimp: { setAngle: (deg) => blimp?.userData.setAngle(deg == null ? null : (deg * Math.PI) / 180), pose: () => blimp?.userData.pose(), setLivery: (n) => blimp?.userData.setLivery(n), liveries: () => blimp?.userData.liveries }, // no blimp on a venue
    stunt: () => { const j = jumps.find((o) => o.stunt && o.fx < 0) || jumps.find((o) => o.stunt); /* the hub's east ramp, or a venue's lone one */ const lip = { x: j.ox + j.fx * j.length, z: j.oz + j.fz * j.length }; Object.assign(car.s, { x: lip.x + j.fx * 6, z: lip.z, level: placeLevel(lip.x + j.fx * 6, lip.z), heading: Math.atan2(-j.fx, -j.fz), speed: 24, air: true, vy: 2, airTime: 0.3 }); car.s.y = groundHeight(lip.x, lip.z) + j.height + 1.2; placeCamera(0, true); stuntStart(j); stunt.k = 1; stuntTick(0); } /* the snap first: it resets the stunt */, stuntState: () => ({ k: stunt.k, on: stunt.on }), // QA: mid-flight over the river with the side-on camera up
    splash: (age = 0.35) => { sprayBurst(car.s.x, Math.max(car.s.y, WATER_LEVEL), car.s.z, 40); spray?.userData.step(age); } /* pre-aged, so a still catches the burst spread rather than under the car */, sprayCount: () => sprayCount, // river QA: an entry burst on demand, and how many puffs have flown
    overview: (x, y, z, lx = 0, lz = 0) => { debugCam = true; camera.far = 2000; camera.updateProjectionMatrix(); scene.fog = null; camera.position.set(x, y, z); camera.lookAt(lx, 0, lz); Object.values(districtGroups).forEach((g) => (g.visible = true)); },
    info: () => renderer.info.render, arrival: () => arrival, post, raceGates, toStart, inRaceway, activeTrack: () => trackDef()?.id ?? null, renderer, scene, camera, yardInject: injectFills, ghostPreview, peersInject: injectPeers, peersMove: movePeer, peersState, peersClose: closePeers, peersConnects,
    ridge: { set: (closes) => applyRidge(closes), series: () => ridgeSeries() }, // Chart Ridge: QA and clips set a series by hand
    crowd: crowdState, // CrowdTime's tank: where the balls are (QA)
    degen: degenDebug, degenInject: injectDegen, // the 1001x boards: what each shows, and scripted messages (qa/degen-smoke.mjs)
    windsocks: { set: (raw) => windsocks?.userData.apply(normaliseFunding(raw)), state: () => windsocks?.userData.state() }, // funding windsocks: QA sets a comparison by hand
    cine: (fn) => { cineCam = fn; }, celebrate: (rec = { name: 'Aveli', ms: 24650 }, skip = 0) => { celebrate(rec); fireworks?.userData.skip(skip); }, fireworks, sound,
    festive: () => ({ on: festive, flakes: snow?.userData.count ?? 0, lights: festiveTree?.userData.lights ?? 0 }), // the Christmas dressing: what is up (QA)
    raceLive: raceLiveState, raceLap: onLap, raceLiveInject: injectRaceLive, boost: (secs = 1.4) => { car.s.boost = secs; },
    arcade: (key = "arcade-flappy-coin") => { const s = stops().find((x) => x.key === key); if (s) openStop(s); }, arcadeBoard: injectArcadeBoard,
    emote: { open: openEmotes, close: closeEmotes, show: showBubble, send: (e) => { showBubble("me", e); sendEmote(e); }, active: activeEmotes }, peerGroup,
    fps, tiers: TIERS, quality: (name) => { tierName = name; applyTier(); applyTheme(); } }; // QA: the ?fps=1 figures; a tier applied by name as the Graphics setting applies it, nothing saved
}
