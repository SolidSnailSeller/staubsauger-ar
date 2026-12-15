import * as THREE from 'three';
import {$, REPLAY, S, hitPos, hud, msg, startBtn, statusEl} from './zustand.js';
import {camera, nozzle, renderer, reticle, scene, updateHero} from './szene.js';
import {startWalk} from './ablaufen.js';
import {scanTestCanvas, scanXRCamera} from './marker.js';
import {uiCheckIdle, updateUI} from './bedienung.js';
import {CALIB_LIFT, _cm, _cp, onHit, onNozzle, onSelect, selectAction} from './eingabe.js';
import {REC, rec, recBegin, runReplay} from './aufnahme.js';
import {mapFrame, mapHeading} from './karte.js';
// ---------- Start ----------
(async () => {
  if (!window.isSecureContext) { msg.textContent = 'Die Seite muss über https:// geöffnet werden.'; startBtn.textContent='AR nicht verfügbar'; return; }
  if (!navigator.xr) { msg.textContent = /iPhone|iPad/.test(navigator.userAgent) ? 'Auf iPhone und iPad gibt es im Browser leider kein WebXR-AR. Bitte ein Android-Handy mit Chrome nutzen.' : 'Dieser Browser kennt kein WebXR. Bitte Chrome auf einem Android-Handy nutzen.'; startBtn.textContent='AR nicht verfügbar'; return; }
  let ok = false;
  try { ok = await navigator.xr.isSessionSupported('immersive-ar'); } catch(e) {}
  if (!ok) { msg.textContent = 'AR wird hier nicht unterstützt. Ist „Google Play-Dienste für AR“ installiert?'; startBtn.textContent='AR nicht verfügbar'; return; }
  startBtn.disabled = false; startBtn.textContent = 'AR starten';
})();

startBtn.onclick = async () => {
  try {
    S.session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures:['hit-test'], optionalFeatures:['dom-overlay','camera-access'], domOverlay:{root:hud}
    });
  } catch(e) {
    msg.textContent = e.name === 'NotAllowedError' || e.name === 'SecurityError'
      ? 'AR wurde nicht erlaubt. Bitte der Seite den Kamerazugriff erlauben (Schloss-Symbol neben der Adresse → Berechtigungen) und erneut tippen.'
      : e.name === 'NotSupportedError' ? 'AR wird auf diesem Gerät nicht unterstützt. Sind „Google Play-Dienste für AR“ installiert und aktuell?'
      : 'AR konnte nicht starten: ' + e.message;
    S.session = null; return;
  }
  msg.textContent = '';
  hud.classList.add('on');
  // Chrome zeigt beim Start unten einige Sekunden eine graue Vollbild-Meldung: Knöpfe solange höher
  $('bottom').classList.add('lift'); setTimeout(() => $('bottom').classList.remove('lift'), 10000);
  renderer.xr.setSession(S.session);
  try {
    const viewer = await S.session.requestReferenceSpace('viewer');
    S.hitSource = await S.session.requestHitTestSource({space: viewer});
  } catch(e) {
    msg.textContent = 'Bodenerkennung konnte nicht starten: ' + e.message; S.session.end(); return;
  }
  S.camAccess = !!(S.session.enabledFeatures && S.session.enabledFeatures.includes('camera-access'));
  if (REC.on && !REC.events.length) recBegin();
  rec('a', S.now);
  arBegin();
  S.session.addEventListener('select', onSelect);
  S.session.addEventListener('end', () => {
    hud.classList.remove('on'); S.hitSource = null; S.session = null; S.glBinding = null; S.camFb = null;
    msg.textContent = 'AR beendet. Mit „AR starten“ geht es weiter (Raum und gesaugte Fläche bleiben bis zum Neuladen der Seite).';
    if (REC.events.length) { $('recSave').classList.remove('hide'); msg.textContent += ' Die Aufnahme läuft bis zum Neuladen weiter, „Aufnahme sichern“ speichert sie.'; }
  });
  if (!S.session.domOverlayState) statusEl.textContent += ' (Knöpfe evtl. nicht sichtbar)';
};

function arBegin(){
  if (S.phase === 'search' && !S.grid && !S.free && !S.corners.length) startWalk();   // Standard: erst die Ränder abfahren
  updateUI();
}

// Tippen auf Knöpfe soll keine Ecke setzen
hud.addEventListener('beforexrselect', e => { if (e.target.closest('button,#result')) e.preventDefault(); });

// ---------- Test ohne AR (Maus = Düse) ----------
function testBegin(){ S.testMode = true; S.floorY = 0; startWalk(); }   // wie in AR: erst Ränder abfahren (Maus), oder „Ecken antippen“ / „Ohne Raum saugen“
$('test').onclick = () => {
  if (REC.on) recBegin();
  rec('t', S.now); testBegin();
  $('intro').classList.add('hide'); hud.classList.add('on');
  camera.position.set(0, 3.2, 1.2); camera.lookAt(0, 0, -1.2);
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), v = new THREE.Vector2(), hit = new THREE.Vector3();
  addEventListener('pointermove', e => {
    v.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(v, camera);
    if (!ray.ray.intersectPlane(plane, hit)) return;
    if (S.phase === 'clean' || S.phase === 'walk') onNozzle(S.now, true, hit.x, hit.z);
    else if (S.phase === 'search' || S.phase === 'corners') onHit(S.now, true, hit.x, 0, hit.z);
  });
  renderer.domElement.addEventListener('click', () => { if (S.phase === 'search' || S.phase === 'corners') { if (S.FREE) selectAction(); else onSelect(); } });
};
// ---------- Schleife ----------
const camPos = new THREE.Vector3(), camDir = new THREE.Vector3(), up = new THREE.Vector3(), q = new THREE.Quaternion();
renderer.setAnimationLoop((t, frame) => {
  S.now = t;
  try { loopBody(t, frame); } catch(e) { console.error(e); statusEl.textContent = 'Fehler: ' + e.message; }
  renderer.render(scene, camera);
  if (S.testMode && S.phase === 'marker') try { scanTestCanvas(); } catch(e) { console.error(e); }
});
let lostSince = 0;
function checkTracking(frame){
  const pose = frame.getViewerPose(renderer.xr.getReferenceSpace());
  const lost = !pose || pose.emulatedPosition;
  if (!lost) lostSince = 0; else if (!lostSince) lostSince = S.now;
  trackLost = lost && S.now - lostSince >= 800;
  $('warn').classList.toggle('hide', !trackLost);
}
let trackLost = false;
function loopBody(t, frame){
  if (frame) checkTracking(frame);
  uiCheckIdle();
  if (frame && S.hitSource && S.phase === 'walkPreview') { reticle.visible = false; nozzle.visible = false; }
  else if (frame && S.hitSource && (S.phase === 'search' || S.phase === 'corners' || S.phase === 'clean' || S.phase === 'marker' || S.phase === 'walk')) {
    const ref = renderer.xr.getReferenceSpace();
    S.hitOk = false;
    if (S.phase !== 'clean' && !(S.phase === 'walk' && S.floorY !== null)) {
      const hits = frame.getHitTestResults(S.hitSource);
      for (const h of hits) {
        const pose = h.getPose(ref); if (!pose) continue;
        const o = pose.transform.orientation;
        q.set(o.x, o.y, o.z, o.w); up.set(0, 1, 0).applyQuaternion(q);
        if (up.y < 0.85) continue;                                   // nur waagerechte Flächen
        const p = pose.transform.position;
        if (S.floorY !== null && Math.abs(p.y - S.floorY) > 0.15) continue; // gleiche Höhe wie der Boden
        hitPos.set(p.x, S.floorY ?? p.y, p.z); S.hitOk = true; break;
      }
      onHit(t, S.hitOk, hitPos.x, hitPos.y, hitPos.z);
      if (S.phase === 'marker') scanXRCamera(frame);
    } else {
      const cam = renderer.xr.getCamera();
      cam.getWorldPosition(camPos); cam.getWorldDirection(camDir); mapHeading(camDir.x, camDir.z);
      let ok = false, x = 0, z = 0;
      const vp = S.aimMode === 'calib' && S.calib && frame.getViewerPose(renderer.xr.getReferenceSpace());
      if (vp) {
        _cp.set(S.calib.x, S.calib.y, S.calib.z).applyMatrix4(_cm.fromArray(vp.transform.matrix));
        x = _cp.x; z = _cp.z; ok = _cp.y - S.floorY < CALIB_LIFT;
      }
      else if (S.aimMode === 'below') { x = camPos.x; z = camPos.z; ok = camPos.y > S.floorY; }
      else if (camDir.y < -0.15) {
        const s = (S.floorY - camPos.y) / camDir.y;
        if (s > 0 && s < 3) { x = camPos.x + camDir.x * s; z = camPos.z + camDir.z * s; ok = true; }
      }
      onNozzle(t, ok, x, z);
    }
  } else if (!S.testMode) reticle.visible = false;
  updateHero();
  mapFrame(t, trackLost);
}

if (REPLAY) runReplay(REPLAY);
else if (new URLSearchParams(location.search).has('replay')) msg.textContent = 'Keine Aufnahme zum Abspielen gefunden.';

addEventListener('resize', () => { camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

export {arBegin, testBegin};
