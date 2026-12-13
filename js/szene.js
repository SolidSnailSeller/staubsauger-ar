import * as THREE from 'three';
import {$, CFG, S} from './zustand.js';
// ---------- Szene ----------
const renderer = new THREE.WebGLRenderer({antialias:true, alpha:true});
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local');
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth/innerHeight, 0.01, 30);
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2));
const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(1, 3, 2); scene.add(sun);

function ring(r1, r2, color){
  const m = new THREE.Mesh(new THREE.RingGeometry(r1, r2, 40).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({color, transparent:true, opacity:.9, depthTest:false}));
  m.renderOrder = 10; m.visible = false; scene.add(m); return m;
}
const reticle = ring(0.07, 0.09, 0xffffff);
const nozzle = ring(0.13, 0.15, 0x3ee6a0);

const cornerGroup = new THREE.Group(); scene.add(cornerGroup);
const lineMat = new THREE.LineBasicMaterial({color:0xffffff, depthTest:false});
let outline = null;
function drawOutline(){
  if (outline) { scene.remove(outline); outline.geometry.dispose(); outline = null; }
  if (S.corners.length < 2) return;
  const pts = S.corners.map(c => new THREE.Vector3(c.x, S.floorY + 0.003, c.z));
  if (S.corners.length > 2) pts.push(pts[0].clone());
  outline = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat);
  outline.renderOrder = 9; scene.add(outline);
}

// ---------- Figuren (Grafiken aus „Pocket Dungeon Crawler“) ----------
const BASE_H = 0.01;                       // Sockelhöhe
const texLoader = new THREE.TextureLoader();
function loadTex(name){ const t = texLoader.load('assets/' + name + '.webp'); t.colorSpace = THREE.SRGBColorSpace; return t; }
const TEX = {hero: loadTex('held')};
const ASPECT = {hero: 400/377};

// Aufrechtes Bild, Fußpunkt unten in der Mitte; dreht sich später nur um die Hochachse zur Kamera
function standee(key, h, color = 0xffffff){
  const w = h * ASPECT[key];
  const geo = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
  const mat = new THREE.MeshBasicMaterial({map:TEX[key], color, transparent:true, alphaTest:0.4, side:THREE.DoubleSide});
  const mesh = new THREE.Mesh(geo, mat); mesh.userData.w = w; return mesh;
}

// Runder Sockel wie bei Tabletop-Figuren, mit farbigem Rand
function makeBase(r, rimColor){
  const g = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.06, BASE_H, 32), new THREE.MeshStandardMaterial({color:0x2b2f38, roughness:.8}));
  disc.position.y = BASE_H / 2; g.add(disc);
  const rim = new THREE.Mesh(new THREE.RingGeometry(r * 0.82, r, 32).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({color:rimColor}));
  rim.position.y = BASE_H + 0.0005; g.add(rim);
  g.userData.rim = rim; return g;
}
function buzz(ms){ /* ms: Zahl oder Muster; nur wenn in den Spielwerten eingeschaltet */ if (CFG.vibrate && navigator.vibrate) navigator.vibrate(ms); }
function floatText(txt, who){
  const d = document.createElement('div'); d.className = 'fl ' + who; d.textContent = txt;
  $('floats').appendChild(d); setTimeout(() => d.remove(), 1200);
}
function viewCam(){ return renderer.xr.isPresenting ? renderer.xr.getCamera() : camera; }

// Held-Figur steht auf Sockel in der Mitte des Düsenrings und schaut zur Kamera
const heroCam = new THREE.Vector3();
const hero = new THREE.Group(); hero.visible = false; scene.add(hero);
{ const fig = standee('hero', 0.11 * CFG.heroScale / 100); fig.position.y = BASE_H; hero.add(fig); hero.add(makeBase(0.035 * CFG.heroScale / 100, 0xffc04a)); }
function updateHero(){
  hero.visible = nozzle.visible && S.phase === 'clean';
  if (!hero.visible) return;
  hero.position.set(nozzle.position.x, S.floorY, nozzle.position.z);
  viewCam().getWorldPosition(heroCam);
  hero.lookAt(heroCam.x, hero.position.y, heroCam.z);
}

export {renderer, scene, camera, sun, ring, reticle, nozzle, cornerGroup, lineMat, outline, drawOutline, BASE_H, texLoader, loadTex, TEX, ASPECT, standee, makeBase, buzz, floatText, viewCam, heroCam, hero, updateHero};
