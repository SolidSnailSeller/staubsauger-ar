import * as THREE from 'three';
import {$, CFG, S, statusEl} from './zustand.js';
import {buzz, cornerGroup, drawOutline, floatText, nozzle, reticle, ring, scene} from './szene.js';
import {m2, polyArea, simplifyClosed} from './geometrie.js';
import {startFree} from './boden.js';
import {updateUI} from './bedienung.js';
// ---------- Raum durch Ablaufen der Wände aufnehmen ----------
// Der Düsenring fährt einmal an allen Wänden entlang. Die Spur wird aufgezeichnet. Zurück am
// gelben Startkreis (oder mit „Ablaufen fertig“) wird sie zu einem Vieleck mit geraden Wänden
// vereinfacht (Douglas-Peucker). Abgerundete Ecken, wo die Düse nicht hinkommt, werden zur
// spitzen Ecke verlängert. Danach Vorschau: übernehmen, Glättung ändern oder nochmal.
const WALK_MAX = 20000, WALK_STEP = 0.02, WALK_CLOSE = 0.25, WALK_TOLS = [0.03, 0.05, 0.08, 0.12];
let walkPts = [], walkLen = 0, walkAway = false, walkPoly = [], walkTol = CFG.walkTol / 100;
// Spur als flaches Band auf dem Boden (WebGL-Linien sind immer nur 1 Pixel dünn)
const WALK_W = 0.025;                         // Bandbreite in m
const walkBuf = new Float32Array(WALK_MAX * 6);   // je Punkt ein linker und ein rechter Randpunkt
const walkIdx = new Uint32Array((WALK_MAX - 1) * 6);
for (let i = 0; i < WALK_MAX - 1; i++) { const a = i * 2; walkIdx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6); }
const walkGeo = new THREE.BufferGeometry(); walkGeo.setAttribute('position', new THREE.BufferAttribute(walkBuf, 3));
walkGeo.setIndex(new THREE.BufferAttribute(walkIdx, 1)); walkGeo.setDrawRange(0, 0);
const walkLine = new THREE.Mesh(walkGeo, new THREE.MeshBasicMaterial({color:0xffc04a, depthTest:false, transparent:true, side:THREE.DoubleSide}));
walkLine.renderOrder = 9; walkLine.frustumCulled = false; walkLine.visible = false; scene.add(walkLine);
const walkStart = ring(WALK_CLOSE - 0.015, WALK_CLOSE, 0xffc04a);
const walkGroup = new THREE.Group(); scene.add(walkGroup);

function walkHide(){ walkLine.visible = false; walkStart.visible = false; walkGroup.clear(); walkPts = []; walkPoly = []; }
function startWalk(){
  S.corners = []; cornerGroup.clear(); drawOutline(); walkHide();
  walkLen = 0; walkAway = false; walkGeo.setDrawRange(0, 0);
  walkLine.visible = true; walkLine.material.opacity = 1;
  S.phase = 'walk'; reticle.visible = false; updateUI();
}
function walkAdd(x, z){
  const last = walkPts.at(-1);
  if (last) { const d = Math.hypot(x - last.x, z - last.z); if (d < WALK_STEP) return; walkLen += d; }
  if (walkPts.length >= WALK_MAX) return;
  walkPts.push({x, z});
  const i = walkPts.length - 1;
  if (i > 0) {
    const p = walkPts[i - 1], L = Math.hypot(x - p.x, z - p.z) || 1;
    const ox = -(z - p.z) / L * WALK_W / 2, oz = (x - p.x) / L * WALK_W / 2, y = S.floorY + 0.004;
    const setPair = (k, px, pz) => walkBuf.set([px + ox, y, pz + oz, px - ox, y, pz - oz], k * 6);
    if (i === 1) setPair(0, p.x, p.z);
    setPair(i, x, z);
  }
  walkGeo.setDrawRange(0, Math.max(0, walkPts.length - 1) * 6); walkGeo.attributes.position.needsUpdate = true;
  if (i === 0) { walkStart.position.set(x, S.floorY + 0.003, z); walkStart.visible = true; }
  const s = walkPts[0], ds = Math.hypot(x - s.x, z - s.z);
  if (ds > WALK_CLOSE * 2.4) walkAway = true;
  if (walkAway && walkLen > 1.5 && ds < WALK_CLOSE) { buzz([60, 40, 60]); finishWalk(true); return; }
  walkStatus(ds);
}
function walkStatus(ds){
  $('walkEnd').disabled = walkPts.length < 10;
  if (S.floorY === null) { statusEl.textContent = 'Erst Boden suchen: Handy langsam schwenken.'; return; }
  const goal = 'geht das Saugen los';
  statusEl.textContent = !walkPts.length ? 'Ränder abfahren: Düsenring an eine Wand setzen und langsam an allen Wänden entlangfahren. Zurück am Start ' + goal + '.'
    : 'Aufgenommen: ' + m2(walkLen) + ' m. Weiter an der Wand entlang. Zurück im gelben Kreis ' + goal + (walkAway && ds !== undefined ? ' (noch ' + m2(ds) + ' m).' : '.');
}
// auto = zurück im Startkreis: Ecken gleich übernehmen (wenn sie passen), sonst Vorschau
function finishWalk(auto){
  if (walkPts.length < 10 || walkLen < 1) { floatText('Spur zu kurz', 'hero'); return; }
  S.phase = 'walkPreview'; walkStart.visible = false; nozzle.visible = false; walkLine.material.opacity = 0.45;
  updateUI(); computeWalkPoly();
  if (auto === true && walkPoly.length >= 3 && polyArea(walkPoly) >= 0.3) $('walkOk').onclick();
}
function computeWalkPoly(){
  walkPoly = simplifyClosed(walkPts, walkTol);
  walkGroup.clear();
  const ok = walkPoly.length >= 3;
  if (ok) {
    const pts = walkPoly.map(c => new THREE.Vector3(c.x, S.floorY + 0.005, c.z)); pts.push(pts[0].clone());
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({color:0x3ee6a0, depthTest:false}));
    l.renderOrder = 10; walkGroup.add(l);
    for (const c of walkPoly) {
      const d = new THREE.Mesh(new THREE.CircleGeometry(0.03, 20).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({color:0x3ee6a0, depthTest:false}));
      d.renderOrder = 11; d.position.set(c.x, S.floorY + 0.006, c.z); walkGroup.add(d);
    }
  }
  $('walkTol').textContent = 'Glättung: ' + Math.round(walkTol * 100) + ' cm';
  $('walkOk').disabled = !ok;
  statusEl.textContent = ok ? walkPoly.length + ' Ecken, ' + m2(polyArea(walkPoly)) + ' m². Passt die grüne Linie zu den Wänden? Dann „Ecken übernehmen“. Zu viele Ecken: Glättung höher.'
    : 'Aus der Spur ließ sich keine Fläche machen. Bitte „Nochmal“.';
}
$('walk').onclick = startWalk;
$('walkEnd').onclick = () => finishWalk(false);
$('walkAgain').onclick = startWalk;
$('walkTol').onclick = () => { walkTol = WALK_TOLS.find(v => v > walkTol + 1e-6) ?? WALK_TOLS[0]; computeWalkPoly(); };
$('walkCancel').onclick = () => { walkHide(); S.phase = 'search'; updateUI(); };
$('walkOk').onclick = () => {
  if (walkPoly.length < 3) return;
  S.corners = walkPoly.map(c => ({x: c.x, z: c.z})); walkHide();
  for (const c of S.corners) {
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.03, 20).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({color:0xff6b5a, depthTest:false}));
    dot.renderOrder = 11; dot.position.set(c.x, S.floorY + 0.002, c.z); cornerGroup.add(dot);
  }
  drawOutline(); $('done').onclick();
  floatText('Raum aufgenommen', 'up');
};
// Ohne Raum saugen: Fläche entsteht beim Saugen (früher „Freies Spiel“)
$('noRoom').onclick = () => {
  walkHide(); S.corners = []; cornerGroup.clear(); drawOutline(); S.FREE = true;
  if (S.floorY !== null) startFree(); else { S.phase = 'search'; updateUI(); }
};

export {WALK_MAX, WALK_STEP, WALK_CLOSE, WALK_TOLS, walkPts, walkLen, walkAway, walkPoly, walkTol, WALK_W, walkBuf, walkIdx, walkGeo, walkLine, walkStart, walkGroup, walkHide, startWalk, walkAdd, walkStatus, finishWalk, computeWalkPoly};
