import * as THREE from 'three';
import {$, S, hitPos, statusEl} from './zustand.js';
import {buzz, camera, cornerGroup, drawOutline, floatText, nozzle, renderer, scene, texLoader} from './szene.js';
import {resetRoom, updatePct} from './boden.js';
import {startWalk} from './ablaufen.js';
import {updateUI} from './bedienung.js';
import {rec} from './aufnahme.js';
// ---------- Marker: Raum speichern und wieder laden ----------
// Bis zu 3 ausgedruckte QR-Marker (marker.html, ?nr=2, ?nr=3) liegen fest auf dem Boden.
// Gespeichert werden die Ecken und alle gesehenen Marker in einem gemeinsamen Raum-Koordinatensystem.
// Laden: 1 Marker -> Lage aus seiner Mitte und Pfeilrichtung; 2–3 Marker -> Drehung und Lage
// per Ausgleichsrechnung aus den Marker-Mitten (viel genauer, weil weit auseinander).
const MARKER_TEXTS = ['SAUG-AR-MARKER-1', 'SAUG-AR-MARKER-2', 'SAUG-AR-MARKER-3'];
const ROOM_KEY = 'saugArRaum2';
const HITS_NEEDED = 3;                      // so oft muss ein Marker erkannt werden (wird gemittelt)
let manualPts = [], scanN = 0;
let seen = {};                              // id -> {n, cx, cz, fx, fz} aufsummiert
function savedRoom(){
  try {
    const r = JSON.parse(localStorage.getItem(ROOM_KEY));
    const num = v => typeof v === 'number' && isFinite(v);
    const ok = r && Array.isArray(r.corners) && r.corners.length >= 3 && r.corners.every(c => num(c.u) && num(c.v))
      && Array.isArray(r.markers) && r.markers.length && r.markers.every(m => [0, 1, 2].includes(m.id) && num(m.u) && num(m.v) && num(m.du) && num(m.dv));
    return ok ? r : null;                    // kaputter oder alter Stand wird ignoriert
  } catch(e) { return null; }
}
const rot = (th, u, v) => [Math.cos(th) * u - Math.sin(th) * v, Math.sin(th) * u + Math.cos(th) * v];

function startMarker(mode){
  if (mode === 'load' && !savedRoom() && !S.replaying) { floatText('Noch kein Raum gespeichert', 'hero'); statusEl.textContent = 'Noch kein Raum gespeichert. Erst abstecken, dann „Raum speichern“.'; return; }
  if (mode === 'save' && S.corners.length < 3) return;
  S.markerMode = mode; manualPts = []; scanN = 0; seen = {}; S.markerStart = S.now; autoFailed = false; scanBusy = false;
  S.phase = 'marker'; nozzle.visible = false; updateUI(); markerStatus();
  if (S.testMode) testMarkerView(true);
}
$('saveRoom').onclick = () => startMarker('save');
$('loadRoom').onclick = () => startMarker('load');
$('markerCancel').onclick = () => { S.markerMode = null; if (S.testMode) testMarkerView(false); if (S.grid || S.free) { S.phase = 'clean'; updateUI(); } else if (S.corners.length) { S.phase = 'corners'; updateUI(); } else startWalk(); };
$('markerDone').onclick = () => finishMarkers();

function found(){ return Object.keys(seen).filter(id => seen[id].n >= HITS_NEEDED).map(Number); }
function avg(id){ const s = seen[id]; const l = Math.hypot(s.fx, s.fz) || 1; return {cx: s.cx / s.n, cz: s.cz / s.n, fx: s.fx / l, fz: s.fz / l}; }

// Eine Erkennung von Marker id (0..2): Mitte und Vorwärtsrichtung auf dem Boden
function markerSeen(id, cx, cz, fx, fz, weight = 1){
  if (!S.markerMode) return;
  const l = Math.hypot(fx, fz); if (l < 1e-6) return;
  const s = seen[id] || (seen[id] = {n: 0, cx: 0, cz: 0, fx: 0, fz: 0});
  s.n += weight; s.cx += cx * weight; s.cz += cz * weight; s.fx += fx / l * weight; s.fz += fz / l * weight;
  if (s.n >= HITS_NEEDED && s.n - weight < HITS_NEEDED) { floatText('Marker ' + (id + 1) + ' erkannt', 'up'); buzz(50); }
  markerStatus();
  const f = found();
  if (S.markerMode === 'save' && f.length === 3) finishMarkers();
  if (S.markerMode === 'load') { const want = savedRoom().markers.map(m => m.id); if (want.every(i => f.includes(i))) finishMarkers(); }
}
function markerStatus(){
  if (S.phase !== 'marker') return;
  const f = found();
  const list = [0, 1, 2].map(i => 'M' + (i + 1) + (f.includes(i) ? ' ✓' : seen[i] ? ' …' : ' –')).join('  ');
  $('markerDone').disabled = !f.length;
  if (manualPts.length) return;
  const goal = S.markerMode === 'save' ? 'Alle ausgelegten Marker nacheinander anschauen, dann „Fertig“.' : 'Gespeicherte Marker nacheinander anschauen (mehr = genauer), dann „Fertig“.';
  statusEl.textContent = list + ' · ' + goal + (S.floorY === null ? ' (Erst Boden suchen: Handy schwenken.)' : '')
    + (autoFailed || !window.jsQR || !(S.camAccess || S.testMode) ? ' Von Hand: Mitte von Marker 1 antippen, dann den Punkt über dem Pfeil.' : '');
}

function finishMarkers(){
  if (S.replaying) return;                     // beim Abspielen kommt das Ergebnis aus der Aufnahme
  const f = found(); if (!f.length || !S.markerMode) return;
  const mode = S.markerMode; S.markerMode = null;
  if (S.testMode) testMarkerView(false);
  const M = {}; for (const id of f) M[id] = avg(id);
  if (mode === 'save') {
    const a = M[f[0]], th = Math.atan2(a.fz, a.fx);   // Raumsystem = erster Marker
    const toRoom = (x, z) => rot(-th, x - a.cx, z - a.cz);
    const room = {
      corners: S.corners.map(c => { const [u, v] = toRoom(c.x, c.z); return {u, v}; }),
      markers: f.map(id => { const [u, v] = toRoom(M[id].cx, M[id].cz), [du, dv] = rot(-th, M[id].fx, M[id].fz); return {id, u, v, du, dv}; }),
      saved: Date.now()
    };
    try { localStorage.setItem(ROOM_KEY, JSON.stringify(room)); }
    catch(e) { S.phase = 'clean'; updateUI(); statusEl.textContent = 'Speichern nicht möglich (privater Modus oder Speicher voll).'; return; }
    S.phase = 'clean'; updateUI(); rec('m', S.now);
    floatText('Raum gespeichert', 'up'); buzz(80);
    statusEl.textContent = 'Raum mit ' + f.length + ' Marker' + (f.length > 1 ? 'n' : '') + ' gespeichert. Später: „Raum laden“.';
    return;
  }
  const room = savedRoom();
  const pairs = room.markers.filter(m => M[m.id]).map(m => ({p: m, q: M[m.id]}));
  if (!pairs.length) { statusEl.textContent = 'Keiner der gespeicherten Marker erkannt.'; S.markerMode = mode; return; }
  let th, tx, tz;
  if (pairs.length === 1) {                 // ein Marker: Drehung aus seiner Pfeilrichtung
    const {p, q} = pairs[0];
    th = Math.atan2(q.fz, q.fx) - Math.atan2(p.dv, p.du);
  } else {                                  // mehrere: Drehung aus den Mitten (Ausgleichsrechnung)
    const n = pairs.length;
    const pu = pairs.reduce((s, e) => s + e.p.u, 0) / n, pv = pairs.reduce((s, e) => s + e.p.v, 0) / n;
    const qx = pairs.reduce((s, e) => s + e.q.cx, 0) / n, qz = pairs.reduce((s, e) => s + e.q.cz, 0) / n;
    let sc = 0, sd = 0;
    for (const {p, q} of pairs) { const a = p.u - pu, b = p.v - pv, c = q.cx - qx, d = q.cz - qz; sd += a * c + b * d; sc += a * d - b * c; }
    th = Math.atan2(sc, sd);
  }
  { let sx = 0, sz = 0;                     // Verschiebung so, dass die Marker-Mitten im Mittel passen
    for (const {p, q} of pairs) { const [x, z] = rot(th, p.u, p.v); sx += q.cx - x; sz += q.cz - z; }
    tx = sx / pairs.length; tz = sz / pairs.length; }
  const err = pairs.reduce((s, {p, q}) => { const [x, z] = rot(th, p.u, p.v); return s + Math.hypot(tx + x - q.cx, tz + z - q.cz); }, 0) / pairs.length;
  const fy = S.floorY;
  resetRoom();
  S.floorY = fy;
  S.corners = room.corners.map(c => { const [x, z] = rot(th, c.u, c.v); return {x: tx + x, z: tz + z}; });
  for (const c of S.corners) {
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.03, 20).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({color:0xff6b5a, depthTest:false}));
    dot.renderOrder = 11; dot.position.set(c.x, S.floorY + 0.002, c.z); cornerGroup.add(dot);
  }
  drawOutline(); $('done').onclick(); updatePct();
  floatText('Raum geladen', 'up'); buzz(80);
  statusEl.textContent = 'Raum geladen mit ' + pairs.length + ' Marker' + (pairs.length > 1 ? 'n, Abweichung ca. ' + Math.round(err * 100) + ' cm.' : '. Mit 2–3 Markern wird es genauer.');
}

// Ersatz ohne Erkennung: Mitte von Marker 1 antippen, dann den Punkt über dem Pfeil
function markerTap(){
  if (!S.hitOk) return;
  if (S.floorY === null) S.floorY = hitPos.y;
  manualPts.push({x: hitPos.x, z: hitPos.z});
  if (manualPts.length === 1) { statusEl.textContent = 'Mitte gemerkt. Jetzt auf den schwarzen Punkt über dem Pfeil tippen.'; return; }
  const [a, b] = manualPts; manualPts = [];
  markerSeen(0, a.x, a.z, b.x - a.x, b.z - a.z, HITS_NEEDED);
}

// QR im Bild suchen. rgba: Bildzeilen von unten nach oben (wie readPixels), Größe w×h.
// proj/world: Projektions- und Weltmatrix der Kamera, die das Bild aufgenommen hat.
const _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
let flipBuf = null;
function scanImage(rgba, w, h, proj, world){
  if (!window.jsQR || S.floorY === null || S.markerMode === null) return;
  if (!flipBuf || flipBuf.length !== rgba.length) flipBuf = new Uint8ClampedArray(rgba.length);
  const row = w * 4;
  for (let y = 0; y < h; y++) flipBuf.set(rgba.subarray((h - 1 - y) * row, (h - y) * row), y * row);
  const code = jsQR(flipBuf, w, h, {inversionAttempts: 'dontInvert'});
  const id = code ? MARKER_TEXTS.indexOf(code.data) : -1;
  if (id < 0) return;
  _m.copy(proj).invert(); _w.copy(world);
  const floorPt = p => {                     // Bildpunkt -> Strahl -> Schnitt mit dem Boden
    const nx = (p.x + .5) / w * 2 - 1, ny = 1 - (p.y + .5) / h * 2;
    _a.set(nx, ny, -1).applyMatrix4(_m).applyMatrix4(_w);
    _b.set(nx, ny, 1).applyMatrix4(_m).applyMatrix4(_w);
    const d = _b.sub(_a); if (Math.abs(d.y) < 1e-6) return null;
    const s = (S.floorY - _a.y) / d.y; if (s <= 0) return null;
    return {x: _a.x + d.x * s, z: _a.z + d.z * s};
  };
  const L = code.location;
  const tl = floorPt(L.topLeftCorner), tr = floorPt(L.topRightCorner), bl = floorPt(L.bottomLeftCorner), br = floorPt(L.bottomRightCorner);
  if (!tl || !tr || !bl || !br) return;
  const cx = (tl.x + tr.x + bl.x + br.x) / 4, cz = (tl.z + tr.z + bl.z + br.z) / 4;
  const size = (Math.hypot(tr.x - tl.x, tr.z - tl.z) + Math.hypot(br.x - bl.x, br.z - bl.z)) / 2;
  if (size < 0.08 || size > 0.3) return;     // ausgedruckt ca. 15 cm, sonst Fehlerkennung
  markerSeen(id, cx, cz, (tl.x + tr.x - bl.x - br.x) / 2, (tl.z + tr.z - bl.z - br.z) / 2);
}

// Kamerabild aus WebXR („camera-access“) lesen, etwa alle 15 Bilder. Die QR-Suche läuft danach
// außerhalb des AR-Bildes auf einem verkleinerten Bild, damit die Darstellung nicht hängt.
let scanBusy = false, autoFailed = false, camInfo = '';
function scanXRCamera(frame){
  if (!S.camAccess || autoFailed || scanBusy || ++scanN % 15) return;
  const gl = renderer.getContext();
  const prevFb = gl.getParameter(gl.FRAMEBUFFER_BINDING);
  try {
    const pose = frame.getViewerPose(renderer.xr.getReferenceSpace());
    const view = pose && pose.views[0];
    if (!view || !view.camera) { if (S.now - S.markerStart > 3000) autoGiveUp('Kamerabild nicht verfügbar.'); return; }
    if (!S.glBinding) S.glBinding = new XRWebGLBinding(S.session, gl);
    const tex = S.glBinding.getCameraImage(view.camera); if (!tex) return;
    const W = view.camera.width, H = view.camera.height;
    if (!S.camFb) S.camFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.camFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Kamerabild nicht lesbar');
    const full = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, full);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    const proj = new THREE.Matrix4().fromArray(view.projectionMatrix), world = new THREE.Matrix4().fromArray(view.transform.matrix);
    camInfo = W + '×' + H; scanBusy = true;
    setTimeout(() => {                       // ganzes Bild, aber verkleinert (max. 960 Pixel)
      try { const k = Math.max(1, Math.ceil(Math.max(W, H) / 960)); const sm = shrink(full, W, H, k);
            scanImage(sm.px, sm.w, sm.h, proj, world); } catch(e) { console.error(e); }
      scanBusy = false;
    }, 0);
  } catch(e) {
    console.error(e); autoGiveUp('Automatische Erkennung geht hier nicht.');
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb);
  }
}
function shrink(px, W, H, k){
  if (k === 1) return {px, w: W, h: H};
  const w = Math.floor(W / k), h = Math.floor(H / k), out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) { const src = y * k * W, dst = y * w;
    for (let x = 0; x < w; x++) { const i = (src + x * k) * 4, o = (dst + x) * 4;
      out[o] = px[i]; out[o+1] = px[i+1]; out[o+2] = px[i+2]; out[o+3] = 255; } }
  return {px: out, w, h};
}
function autoGiveUp(why){
  autoFailed = true; if (camInfo) console.log('Kamerabild', camInfo);
  floatText(why, 'hero'); markerStatus();
}

// Test ohne AR: 3 Marker in fester Anordnung, die bei jedem Seitenaufruf als Ganzes zufällig
// verschoben und gedreht wird (wie ein neuer AR-Start). Die Kamera schaut der Reihe nach drauf.
const TEST_LAYOUT = [[0, -1.0, 0.3], [1.1, -2.2, 2.0], [-1.2, -2.0, 4.0]];  // x, z, Drehung
let testMarkers = null, testView = -1;
const savedCam = {p: new THREE.Vector3(), q: new THREE.Quaternion()};
function testMarkerView(on){
  if (!testMarkers) {
    const phi = (Math.random() - .5) * 1.2, ox = (Math.random() - .5) * 0.6, oz = (Math.random() - .5) * 0.6;
    const s = 0.15 * 37 / 29;               // 15 cm Muster + weißer Rand
    testMarkers = TEST_LAYOUT.map(([x, z, r], i) => {
      const t = texLoader.load('assets/marker' + (i ? i + 1 : '') + '.png'); t.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({map:t}));
      const c = Math.cos(phi), sn = Math.sin(phi);   // Drehung um (0, -1.2), wie three.js rotation.y
      const dx = x, dz = z + 1.2;
      m.position.set(ox + c * dx + sn * dz, 0.006, oz - 1.2 - sn * dx + c * dz);
      m.rotation.y = r + phi; scene.add(m); return m;
    });
  }
  if (on) { savedCam.p.copy(camera.position); savedCam.q.copy(camera.quaternion); testView = -1; nextTestView(); }
  else { camera.position.copy(savedCam.p); camera.quaternion.copy(savedCam.q); testView = -1; }
}
function nextTestView(){
  testView = (testView + 1) % testMarkers.length;
  const p = testMarkers[testView].position;
  camera.position.set(p.x + 0.05, 0.6, p.z + 0.25); camera.lookAt(p);
}
function scanTestCanvas(){
  if (++scanN % 20) return;
  if (scanN % 60 === 0) nextTestView();    // alle 60 Bilder zum nächsten Marker schauen
  const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  scanImage(px, w, h, camera.projectionMatrix, camera.matrixWorld);
}

export {MARKER_TEXTS, ROOM_KEY, HITS_NEEDED, manualPts, scanN, seen, savedRoom, rot, startMarker, found, avg, markerSeen, markerStatus, finishMarkers, markerTap, _m, _w, _a, _b, flipBuf, scanImage, scanBusy, autoFailed, camInfo, scanXRCamera, shrink, autoGiveUp, TEST_LAYOUT, testMarkers, testView, savedCam, testMarkerView, nextTestView, scanTestCanvas};
