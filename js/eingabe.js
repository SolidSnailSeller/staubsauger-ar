import * as THREE from 'three';
import {$, CALIB_KEY, S, hitPos, statusEl} from './zustand.js';
import {buzz, cornerGroup, drawOutline, floatText, nozzle, renderer, reticle} from './szene.js';
import {nozzleAt, startFree} from './boden.js';
import {walkAdd} from './ablaufen.js';
import {markerTap} from './marker.js';
import {AIM_TEXT, uiWake, updateUI} from './bedienung.js';
import {rec} from './aufnahme.js';
// ---------- Ecken setzen ----------
function onSelect(e){
  if (S.calibWait && e && e.frame) { uiWake(); calibTap(e); return; }
  if (uiWake() || performance.now() - S.uiWokeAt < 350) return;   // Tippen holt nur die Bedienung zurück
  selectAction();
}
function selectAction(){
  rec('s', S.now);
  if (S.phase === 'walk' || S.phase === 'walkPreview') return;
  if (S.phase === 'marker') { markerTap(); return; }
  if (S.phase === 'clean' || !S.hitOk) return;
  if (S.FREE) { S.floorY = hitPos.y; startFree(); return; }
  if (S.floorY === null) S.floorY = hitPos.y;
  S.corners.push({x:hitPos.x, z:hitPos.z});
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.03, 20).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({color:0xff6b5a, depthTest:false}));
  dot.renderOrder = 11; dot.position.set(hitPos.x, S.floorY + 0.002, hitPos.z); cornerGroup.add(dot);
  S.phase = 'corners';
  drawOutline(); updateUI();
}

// ---------- Düse einmessen ----------
// Das Handy sitzt fest am Sauger. Einmal auf die Mitte der Bürste im Kamerabild tippen: der Punkt auf dem Boden
// wird in Handy-Koordinaten gespeichert. Danach liegt die Düse immer an dieser Stelle relativ zum Handy,
// egal wie der Stiel geneigt ist. Liegt der Punkt deutlich über dem Boden (Sauger angehoben), wird nicht gemalt.
const CALIB_LIFT = 0.08;                    // m über dem Boden: dann gilt die Düse als angehoben
$('calib').onclick = () => { S.calibWait = true; uiWake(); updateUI(); };
$('calibCancel').onclick = () => { S.calibWait = false; updateUI(); };
function calibTap(e){
  if (S.floorY === null) { statusEl.textContent = 'Erst den Boden finden: Handy langsam schwenken, dann nochmal tippen.'; return; }
  const ref = renderer.xr.getReferenceSpace(), frame = e.frame;
  const ray = frame.getPose(e.inputSource.targetRaySpace, ref), view = frame.getViewerPose(ref);
  if (!ray || !view) { statusEl.textContent = 'Handy-Lage gerade unbekannt. Kurz ruhig halten und nochmal tippen.'; return; }
  const o = ray.transform.position, r = ray.transform.orientation;
  const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w));
  if (dir.y > -0.05) { statusEl.textContent = 'Das zeigt nicht auf den Boden. Bitte genau auf die Bürste tippen.'; return; }
  const s = (S.floorY - o.y) / dir.y;
  if (s <= 0 || s > 3) { statusEl.textContent = 'Zu weit weg. Bitte genau auf die Bürste tippen.'; return; }
  const P = new THREE.Vector3(o.x + dir.x * s, S.floorY, o.z + dir.z * s);
  P.applyMatrix4(new THREE.Matrix4().fromArray(view.transform.matrix).invert());
  S.calib = {x: P.x, y: P.y, z: P.z, at: Date.now()};
  try { localStorage.setItem(CALIB_KEY, JSON.stringify(S.calib)); } catch(err) {}
  S.calibWait = false; S.aimMode = 'calib'; $('mode').textContent = AIM_TEXT.calib;
  updateUI(); buzz(80);
  floatText('Düse eingemessen', 'up');
  statusEl.textContent = 'Düse eingemessen (' + Math.round(Math.hypot(P.x, P.y, P.z) * 100) + ' cm vom Handy). Der Ring sollte jetzt auf der Bürste sitzen.';
}
const _cm = new THREE.Matrix4(), _cp = new THREE.Vector3();
// Eingaben eines Bildes. Werte auf 0,01 mm und 0,1 ms gerundet, damit eine Aufnahme exakt gleich abläuft.
const qp = v => Math.round(v * 1e5) / 1e5, qt = v => Math.round(v * 10) / 10;
// Bodenerkennung (Abstecken, Boden suchen, Marker)
function onHit(t, ok, x, y, z){
  t = qt(t);
  if (ok) { x = qp(x); y = qp(y); z = qp(z); rec('h', t, x, y, z); } else rec('h', t);
  S.hitOk = ok; if (ok) hitPos.set(x, y, z);
  reticle.visible = S.hitOk;
  if (S.hitOk) reticle.position.copy(hitPos);
  if (S.phase === 'marker' && S.hitOk && S.floorY === null) { S.floorY = hitPos.y; S.markerStart = S.now; updateUI(); }
  if (S.phase === 'search' && S.hitOk && S.FREE) statusEl.textContent = 'Boden erkannt. Tippen, und los geht es.';
  else if (S.phase === 'search' && S.hitOk) statusEl.textContent = 'Boden erkannt. Ring auf eine Raumecke setzen und tippen, oder „Wände ablaufen“.';
  if (S.phase === 'walk' && S.hitOk && S.floorY === null) { S.floorY = hitPos.y; reticle.visible = false; updateUI(); }
}
// Düsenring (Ablaufen und Saugen)
function onNozzle(t, ok, x, z){
  t = qt(t);
  if (ok) { x = qp(x); z = qp(z); rec('n', t, x, z); } else rec('n', t);
  nozzle.visible = ok;
  if (ok) { nozzle.position.set(x, S.floorY + 0.004, z); if (S.phase === 'walk') walkAdd(x, z); else if (!S.paused) nozzleAt(x, z, t); }
}

export {onSelect, selectAction, CALIB_LIFT, calibTap, _cm, _cp, qp, qt, onHit, onNozzle};
