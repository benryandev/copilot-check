// Car design viewer for qa/shoot-cars.mjs: ?f=car-a.glb loads one design, window.shoot(azimuth, elevation, distance) frames it.
import * as THREE from "/ecosystem/vendor/three.module.min.js";
import { GLTFLoader } from "/ecosystem/vendor/GLTFLoader.js";
const f = new URLSearchParams(location.search).get("f") || "car.glb";
const r = new THREE.WebGLRenderer({ antialias: true });
r.setSize(640, 480); r.setPixelRatio(1); document.body.appendChild(r.domElement);
r.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9aa3ad);
scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(6, 10, 4); scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(8, 48), new THREE.MeshStandardMaterial({ color: 0x55606b }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);
const cam = new THREE.PerspectiveCamera(55, 640 / 480, 0.1, 320); // the game's near/far, so depth fighting shows as it would in play
const g = await new GLTFLoader().loadAsync(`/ecosystem/models/${f}`);
g.scene.traverse((o) => { if (o.isMesh && o.material?.name === "Accent") o.material = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.5 }); });
scene.add(g.scene);
window.shoot = (az, el, d = 7.5) => {
  const a = az * Math.PI / 180, e = el * Math.PI / 180;
  cam.position.set(Math.sin(a) * Math.cos(e) * d, 0.8 + Math.sin(e) * d, Math.cos(a) * Math.cos(e) * d);
  cam.lookAt(0, 0.8, 0); r.render(scene, cam); return true;
};
window.ready = true;
