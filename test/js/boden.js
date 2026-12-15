import * as THREE from 'three';
import {$, CELL, CFG, PASS_GAP, S, statusEl} from './zustand.js';
import {cornerGroup, drawOutline, nozzle, reticle, scene} from './szene.js';
import {m2} from './geometrie.js';
import {startWalk, walkHide} from './ablaufen.js';
import {updateUI} from './bedienung.js';
import {rec} from './aufnahme.js';
import {roundReset} from './karte.js';
$('undo').onclick = () => {
  if (!S.corners.length) return;
  S.corners.pop(); cornerGroup.remove(cornerGroup.children.at(-1));
  if (!S.corners.length) { S.floorY = null; S.phase = 'search'; }
  drawOutline(); updateUI();
};

function inPoly(x, z){
  let inside = false;
  for (let i = 0, j = S.corners.length - 1; i < S.corners.length; j = i++) {
    const a = S.corners[i], b = S.corners[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

$('done').onclick = () => {
  if (S.corners.length < 3) return;
  const xs = S.corners.map(c => c.x), zs = S.corners.map(c => c.z);
  const minX = Math.min(...xs), minZ = Math.min(...zs);
  const cols = Math.max(1, Math.ceil((Math.max(...xs) - minX) / CELL));
  const rows = Math.max(1, Math.ceil((Math.max(...zs) - minZ) / CELL));
  const inside = new Uint8Array(cols * rows), painted = new Uint8Array(cols * rows);
  const passes = new Uint8Array(cols * rows), seen = new Float64Array(cols * rows).fill(-1e9);
  let total = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++)
    if (inPoly(minX + (c + .5) * CELL, minZ + (r + .5) * CELL)) { inside[r*cols+c] = 1; total++; }
  if (!total) { statusEl.textContent = 'Fläche zu klein. Bitte Ecken neu setzen.'; return; }
  if (cols * rows > 1.5e6) { statusEl.textContent = 'Fläche zu groß für das ' + CFG.cellCm + '-cm-Raster. In den Spielwerten ein gröberes Raster wählen oder kleiner abstecken.'; return; }
  const cv = document.createElement('canvas'); cv.width = cols; cv.height = rows;
  const ctx = cv.getContext('2d'); const img = ctx.createImageData(cols, rows);
  const map = mapLayer(cols, rows);               // eigenes Bild für die Blick-Karte (andere Farben)
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
  const geo = new THREE.PlaneGeometry(cols * CELL, rows * CELL).rotateX(-Math.PI/2);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({map:tex, transparent:true, depthWrite:false}));
  mesh.position.set(minX + cols*CELL/2, S.floorY + 0.001, minZ + rows*CELL/2);
  scene.add(mesh);
  S.grid = {minX, minZ, cols, rows, inside, painted, passes, seen, total, done:0, thor:0, even:0, over:0, tex, ctx, img, mesh, map};
  for (let i = 0; i < inside.length; i++) setPixel(i);
  ctx.putImageData(img, 0, 0); tex.needsUpdate = true; map.ctx.putImageData(map.img, 0, 0);
  S.phase = 'clean'; reticle.visible = false; updateUI(); updatePct();
  rec('r', S.now, S.corners.map(c => [c.x, c.z]), S.floorY);
};

// Bildzeile 0 = kleinste z (Plane nach rotateX(-90°) + flipY der Textur)
function setPixel(i){
  const c = i % S.grid.cols, r = (i / S.grid.cols) | 0;
  const p = (r * S.grid.cols + c) * 4, d = S.grid.img.data;
  if (!S.grid.inside[i]) { d[p+3] = 0; return; }
  passColor(d, p, S.grid.passes[i]);
  mapColor(S.grid.map.img.data, p, S.grid.passes[i], true);
}
// Farbe nach Anzahl Durchgänge: 0 rot (offen), 1 hellgrün, 2–3 dunkelgrün, ab OVER gelb (zu oft)
const OVER = 4, PASS_MAX = 250;
// Farben der Blick-Karte (Stilblatt Ben, Grafik, Variante C): deckend, offen = dunkles Petrol
function mapColor(d, p, n, room){
  const c = n >= OVER ? [255, 210, 74] : n >= 2 ? [62, 230, 160] : n === 1 ? [42, 143, 108] : room ? [22, 54, 59] : null;
  if (!c) { d[p+3] = 0; return; }
  d[p] = c[0]; d[p+1] = c[1]; d[p+2] = c[2]; d[p+3] = 255;
}
function mapLayer(w, h){ const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const ctx = cv.getContext('2d'); return {cv, ctx, img: ctx.createImageData(w, h)}; }
function passColor(d, p, n){
  if (n >= OVER) { d[p]=255; d[p+1]=192; d[p+2]=74; d[p+3]=200; }
  else if (n >= 2) { d[p]=20; d[p+1]=170; d[p+2]=95; d[p+3]=210; }
  else if (n === 1) { d[p]=62; d[p+1]=230; d[p+2]=160; d[p+3]=150; }
  else { d[p]=255; d[p+1]=107; d[p+2]=90; d[p+3]=70; }
}
// Ein neuer Durchgang über eine Zelle: Zähler für Fläche, gründlich (≥2), gleichmäßig (2–3) und zu oft (≥OVER)
function countPass(st, n){
  if (n === 1) st.done++;
  else if (n === 2) { st.thor++; st.even++; }
  else if (n === OVER) { st.even--; st.over++; }
}

function paint(x, z, t){
  if (S.free) { freePaint(x, z, t); return; }
  const g = S.grid, rc = Math.ceil(S.brushR / CELL);
  const cc = Math.floor((x - g.minX) / CELL), cr = Math.floor((z - g.minZ) / CELL);
  let changed = false;
  for (let r = cr - rc; r <= cr + rc; r++) for (let c = cc - rc; c <= cc + rc; c++) {
    if (r < 0 || c < 0 || r >= g.rows || c >= g.cols) continue;
    const i = r * g.cols + c;
    if (!g.inside[i]) continue;
    const dx = g.minX + (c + .5) * CELL - x, dz = g.minZ + (r + .5) * CELL - z;
    if (dx*dx + dz*dz > S.brushR*S.brushR) continue;
    const fresh = t - g.seen[i] > PASS_GAP; g.seen[i] = t;
    if (!fresh || g.passes[i] >= PASS_MAX) continue;
    const n = ++g.passes[i];
    if (n === 1) g.painted[i] = 1;
    countPass(g, n);
    if (n <= 2 || n === OVER) { setPixel(i); changed = true; }
  }
  if (changed) { const c0 = Math.max(0, cc - rc), r0 = Math.max(0, cr - rc);   // nur den veränderten Ausschnitt neu zeichnen
    const w = Math.min(g.cols, cc + rc + 1) - c0, h = Math.min(g.rows, cr + rc + 1) - r0;
    g.ctx.putImageData(g.img, 0, 0, c0, r0, w, h); g.tex.needsUpdate = true; g.map.ctx.putImageData(g.map.img, 0, 0, c0, r0, w, h); updatePct(); }
}

// Gleichmäßig = Anteil 2–3x gesaugt, zu oft = ab OVER; mit Raum bezogen auf den Raum, ohne Raum auf die gesaugte Fläche
function updatePct(){
  const st = S.free || S.grid, base = st ? (S.free ? Math.max(1, S.free.done) : S.grid.total) : 1;
  const extra = !st ? '' : ' · gleichmäßig ' + Math.floor(st.even / base * 100) + ' %' + (st.over / base >= 0.005 ? ' · zu oft ' + Math.round(st.over / base * 100) + ' %' : '');
  $('bar').classList.toggle('hide', S.FREE);
  if (S.FREE) {
    $('pct').textContent = S.free ? m2(S.free.done * CELL * CELL) + ' m²' : '–';
    $('area').textContent = S.free ? 'gesaugt' + extra : '';
  } else {
    const p = S.grid ? S.grid.done / S.grid.total * 100 : 0;
    $('pct').textContent = S.grid ? Math.floor(p) + ' %' : '–';
    $('barfill').style.width = p + '%';
    $('area').textContent = !S.grid ? '' : (S.grid.done*CELL*CELL).toFixed(1) + ' von ' + (S.grid.total*CELL*CELL).toFixed(1) + ' m²' + extra;
  }
}
const sizes = [0.20, 0.30, 0.40];
$('brush').onclick = () => {
  const w = sizes[(sizes.indexOf(Math.round(S.brushR*200)/100) + 1) % sizes.length];
  S.brushR = w / 2; $('brush').textContent = 'Düse: ' + Math.round(w*100) + ' cm';
  nozzle.scale.setScalar(S.brushR / 0.15);
};
$('clear').onclick = () => {
  roundReset();
  if (S.free) { freeClear(); updatePct(); return; }
  if (!S.grid) return;
  S.grid.painted.fill(0); S.grid.passes.fill(0); S.grid.seen.fill(-1e9); S.grid.done = 0; S.grid.thor = 0; S.grid.even = 0; S.grid.over = 0;
  for (let i = 0; i < S.grid.inside.length; i++) setPixel(i);
  S.grid.ctx.putImageData(S.grid.img, 0, 0); S.grid.tex.needsUpdate = true; S.grid.map.ctx.putImageData(S.grid.map.img, 0, 0); updatePct();
};
function resetRoom(){
  roundReset();
  if (S.grid) { scene.remove(S.grid.mesh); S.grid.mesh.geometry.dispose(); S.grid.tex.dispose(); S.grid = null; }
  if (S.free) { freeClear(); S.free = null; }
  S.corners = []; cornerGroup.clear(); S.floorY = S.testMode ? 0 : null; drawOutline(); walkHide();
  S.phase = 'search'; nozzle.visible = false; S.FREE = false; updateUI(); updatePct();
}
$('reset').onclick = () => { resetRoom(); startWalk(); };
$('exit').onclick = () => S.testMode ? location.reload() : S.session && S.session.end();

function nozzleAt(x, z, t){ paint(x, z, t); }

// ---------- Ohne Raum saugen: die Fläche entsteht beim Saugen ----------
// Kein Raum, kein Gesamt-Nenner. Der Boden ist in Kacheln zu 1 m × 1 m aufgeteilt, die erst beim
// ersten Saugen darin angelegt werden (je eigenes Raster-Bild). Fortschritt in m².
const CH = Math.max(10, Math.round(1 / CELL));   // Zellen je Kachelkante
function startFree(){
  S.free = {chunks: new Map(), done: 0, thor: 0, even: 0, over: 0};
  S.phase = 'clean'; reticle.visible = false;
  updateUI(); updatePct();
}
function freeClear(){
  for (const ch of S.free.chunks.values()) { scene.remove(ch.mesh); ch.mesh.geometry.dispose(); ch.tex.dispose(); ch.mesh.material.dispose(); }
  S.free.chunks.clear(); S.free.done = 0; S.free.thor = 0; S.free.even = 0; S.free.over = 0;
}
function freeChunk(kx, kz, make){
  const key = kx + ',' + kz;
  let ch = S.free.chunks.get(key);
  if (ch || !make) return ch;
  const n = CH * CH, cv = document.createElement('canvas'); cv.width = CH; cv.height = CH;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(CH, CH);
  const tex = new THREE.CanvasTexture(cv); tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(CH * CELL, CH * CELL).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({map: tex, transparent: true, depthWrite: false}));
  mesh.position.set((kx + .5) * CH * CELL, S.floorY + 0.001, (kz + .5) * CH * CELL); scene.add(mesh);
  ch = {passes: new Uint8Array(n), seen: new Float64Array(n).fill(-1e9), ctx, img, tex, mesh, dirty: false, map: mapLayer(CH, CH)};
  S.free.chunks.set(key, ch); return ch;
}
function freePaint(x, z, t){
  const rc = Math.ceil(S.brushR / CELL), cc = Math.floor(x / CELL), cr = Math.floor(z / CELL);
  const touched = new Set(); let changed = false;
  for (let r = cr - rc; r <= cr + rc; r++) for (let c = cc - rc; c <= cc + rc; c++) {
    const dx = (c + .5) * CELL - x, dz = (r + .5) * CELL - z;
    if (dx*dx + dz*dz > S.brushR*S.brushR) continue;
    const kx = Math.floor(c / CH), kz = Math.floor(r / CH), ch = freeChunk(kx, kz, true);
    const i = (r - kz * CH) * CH + (c - kx * CH);
    const fresh = t - ch.seen[i] > PASS_GAP; ch.seen[i] = t;
    if (!fresh || ch.passes[i] >= PASS_MAX) continue;
    const n = ++ch.passes[i];
    countPass(S.free, n);
    if (n > 2 && n !== OVER) continue;
    passColor(ch.img.data, i * 4, n);           // Bildzeile 0 = kleinste z, wie beim Raum-Raster
    mapColor(ch.map.img.data, i * 4, n, false);
    touched.add(ch); changed = true;
  }
  for (const ch of touched) { ch.ctx.putImageData(ch.img, 0, 0); ch.tex.needsUpdate = true; ch.map.ctx.putImageData(ch.map.img, 0, 0); }
  if (changed) updatePct();
}
export {inPoly, setPixel, OVER, PASS_MAX, passColor, countPass, paint, updatePct, sizes, resetRoom, nozzleAt, CH, startFree, freeClear, freeChunk, freePaint};
