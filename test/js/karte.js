// ---------- Blick-Karte (Konzept Lea Roth, UX) ----------
// Statt Kamerabild: der Raum von oben, fest stehend, gesaugte Fläche gefärbt wie am Boden, die Düse als Punkt
// mit Richtung. Oben groß Prozent und m². Der farbige Bildschirmrand meldet, was gerade los ist:
//   rot = Tracking verloren, orange = Pause oder 8 s Stillstand, gelb = seit einigen Sekunden auf 4x-Fläche, grün = läuft.
// In den ersten 10 s nach Saugbeginn bleibt der Rand neutral. Ab 95 % leuchtet er einmal golden.
// Untere Fläche: kurz tippen = Pause/Weiter, 1,5 s halten = Runde beenden. Alles andere hinter dem Menüknopf.
// Ränder abfahren und Düse einmessen bleiben im Kamerabild.
import {$, ACTIONS, CELL, S, hud} from './zustand.js';
import {nozzle, scene} from './szene.js';
import {CH, OVER} from './boden.js';
import {updateUI} from './bedienung.js';
import {rec} from './aufnahme.js';

const VIEW_KEY = 'saugArAnsicht';
const EARLY_MS = 10000, STILL_MS = 8000, STILL_M = 0.03, OVER_MS = 3000, OVER_GAP = 600, HOLD_MS = 1500, GOLD_PCT = 95;
let view = (() => { try { return localStorage.getItem(VIEW_KEY) === 'map' ? 'map' : 'cam'; } catch(e) { return 'cam'; } })();
let calibAsked = false, shown = false, menuOpen = false;
const cv = $('mapCv'), ctx = cv.getContext('2d');
const R = {start: -1, active: 0, last: -1, pausedAt: 0, anchorX: 0, anchorZ: 0, anchorT: 0, overSince: -1, overLast: -1,
  gold: false, ended: false, headX: 0, headZ: -1, prevX: null, prevZ: null, edge: ''};

function mapWanted(){ return view === 'map' && S.phase === 'clean' && !S.calibWait; }

// Wird bei jedem updateUI aufgerufen: Karte zeigen oder Kamerabild
function syncView(){
  const clean = S.phase === 'clean';
  // Karte gewünscht, aber Düse nie eingemessen: erst einmal im Kamerabild auf die Bürste tippen
  if (view === 'map' && clean && !S.calib && !S.testMode && !S.replaying && !S.calibWait && !calibAsked) { calibAsked = true; S.calibWait = true; }
  const on = mapWanted();
  if (on !== shown) {
    shown = on; menuOpen = false;
    $('map').classList.toggle('hide', !on); hud.classList.toggle('mapOn', on); hud.classList.remove('menuOpen');
    scene.visible = !on;                       // 3D-Szene nicht zeichnen, solange die Karte alles verdeckt
    if (on) resize();
  }
  $('viewMap').classList.toggle('hide', !clean);
  $('viewMap').textContent = shown ? 'Kamerabild' : 'Karte';
}
function setView(v){
  view = v; try { localStorage.setItem(VIEW_KEY, v); } catch(e) {}
  if (v === 'map' && !S.calib && !S.testMode) { calibAsked = true; S.calibWait = true; }
  updateUI();
}
$('viewMap').onclick = () => setView(shown ? 'cam' : 'map');
$('mapMenu').onclick = () => { menuOpen = !menuOpen; hud.classList.toggle('menuOpen', menuOpen); };
$('bottom').addEventListener('click', e => { if (menuOpen && e.target.closest('button')) { menuOpen = false; hud.classList.remove('menuOpen'); } });

// Pause und Ende: kurz tippen / 1,5 s halten (ohne click, damit lange Drücken nicht auch noch pausiert)
function togglePause(){
  rec('b', S.now, 'pauseBtn');
  if (R.ended) return;
  S.paused = !S.paused;
  if (navigator.vibrate) navigator.vibrate(30);   // Finger liegt auf dem Handy: kurzes Summen ist hier erlaubt
}
function endRound(){
  rec('b', S.now, 'endRound');
  R.ended = true; S.paused = true;
  if (navigator.vibrate) navigator.vibrate([40, 60, 40]);
  const st = S.free || S.grid, min = Math.floor(R.active / 60000), sec = Math.floor(R.active / 1000) % 60;
  $('mapEndTxt').innerHTML = '<b>' + $('pct').textContent + '</b><br>' + $('area').textContent
    + '<br>Saugzeit ' + min + ':' + String(sec).padStart(2, '0') + (st ? '' : '');
  $('mapEnd').classList.remove('hide');
}
ACTIONS.pauseBtn = togglePause;
ACTIONS.endRound = endRound;
$('mapGoOn').onclick = () => { R.ended = false; S.paused = false; $('mapEnd').classList.add('hide'); };
{
  const b = $('pauseBtn'); let timer = 0, fired = false;
  b.addEventListener('pointerdown', e => {
    fired = false; b.classList.add('holding');
    timer = setTimeout(() => { fired = true; timer = 0; b.classList.remove('holding'); endRound(); }, HOLD_MS);
  });
  const up = () => { b.classList.remove('holding'); if (timer) { clearTimeout(timer); timer = 0; if (!fired) togglePause(); } };
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', () => { b.classList.remove('holding'); if (timer) { clearTimeout(timer); timer = 0; } });
}

// Bei Neu saugen / Raum neu: Runde von vorn
function roundReset(){
  R.start = -1; R.active = 0; R.last = -1; R.gold = false; R.ended = false; R.overSince = -1; R.prevX = null;
  S.paused = false; $('mapEnd').classList.add('hide');
}

// Blickrichtung in der Welt (x/z), aus der Kamera; ohne Kamera (Test, Abspielen) aus der Bewegung
function setHeading(x, z){ const l = Math.hypot(x, z); if (l > 1e-3) { R.headX = x / l; R.headZ = z / l; R.camHead = true; } }

// Zellen-Durchgänge unter einem Punkt
function passesAt(x, z){
  if (S.grid) {
    const g = S.grid, c = Math.floor((x - g.minX) / CELL), r = Math.floor((z - g.minZ) / CELL);
    return r < 0 || c < 0 || r >= g.rows || c >= g.cols ? 0 : g.passes[r * g.cols + c];
  }
  if (S.free) {
    const c = Math.floor(x / CELL), r = Math.floor(z / CELL), kx = Math.floor(c / CH), kz = Math.floor(r / CH);
    const ch = S.free.chunks.get(kx + ',' + kz); return ch ? ch.passes[(r - kz * CH) * CH + (c - kx * CH)] : 0;
  }
  return 0;
}

// Jedes Bild: Rundenzeit, Randfarbe, Karte zeichnen
function mapFrame(t, lost){
  if (S.phase !== 'clean') return;
  const painted = S.grid ? S.grid.done : S.free ? S.free.done : 0;
  if (R.start < 0 && painted > 0) { R.start = t; R.last = t; R.anchorT = t; }
  if (R.start < 0) { if (shown) draw(''); return; }
  const dt = Math.max(0, Math.min(500, t - R.last)); R.last = t;
  if (!S.paused) R.active += dt;
  const x = nozzle.position.x, z = nozzle.position.z;
  if (nozzle.visible && Math.hypot(x - R.anchorX, z - R.anchorZ) > STILL_M) { R.anchorX = x; R.anchorZ = z; R.anchorT = t; }
  if (nozzle.visible && !R.camHead && R.prevX !== null) setHeadingMove(x - R.prevX, z - R.prevZ);
  if (nozzle.visible) { R.prevX = x; R.prevZ = z; }
  // gelb erst, wenn die Düse einige Sekunden (mit kurzen Lücken) auf 4x-Fläche hin und her fährt
  if (nozzle.visible && !S.paused && passesAt(x, z) >= OVER) { if (R.overSince < 0 || t - R.overLast > OVER_GAP) R.overSince = t; R.overLast = t; }
  const over = R.overSince >= 0 && t - R.overLast <= OVER_GAP && t - R.overSince >= OVER_MS;
  const still = t - R.anchorT >= STILL_MS;
  let edge = 'green';
  if (lost) edge = 'red';
  else if (S.paused || still) edge = 'orange';
  else if (over) edge = 'yellow';
  if (t - R.start < EARLY_MS && edge !== 'red' && !S.paused) edge = '';
  R.edge = edge;
  if (S.grid && !R.gold && S.grid.done / S.grid.total * 100 >= GOLD_PCT) {
    R.gold = true; const g = $('mapGold'); g.classList.remove('go'); void g.offsetWidth; g.classList.add('go');
  }
  if (shown) draw(edge);
}
function setHeadingMove(dx, dz){ const l = Math.hypot(dx, dz); if (l > 0.01) { R.headX = R.headX * 0.7 + dx / l * 0.3; R.headZ = R.headZ * 0.7 + dz / l * 0.3; } }

let W = 0, H = 0, dpr = 1;
function resize(){
  dpr = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
}
addEventListener('resize', () => { if (shown) resize(); });

// Ausschnitt: Raum-Ecken, ohne Raum die angelegten Kacheln; Maßstab fest, wächst nur mit
function bounds(){
  if (S.grid) return {x0: S.grid.minX, z0: S.grid.minZ, x1: S.grid.minX + S.grid.cols * CELL, z1: S.grid.minZ + S.grid.rows * CELL};
  let b = null;
  const add = (x, z) => { if (!b) b = {x0: x, z0: z, x1: x, z1: z}; else { b.x0 = Math.min(b.x0, x); b.z0 = Math.min(b.z0, z); b.x1 = Math.max(b.x1, x); b.z1 = Math.max(b.z1, z); } };
  if (S.free) for (const k of S.free.chunks.keys()) { const [kx, kz] = k.split(',').map(Number); add(kx * CH * CELL, kz * CH * CELL); add((kx + 1) * CH * CELL, (kz + 1) * CH * CELL); }
  if (nozzle.visible) { add(nozzle.position.x - 0.5, nozzle.position.z - 0.5); add(nozzle.position.x + 0.5, nozzle.position.z + 0.5); }
  return b || {x0: -1, z0: -1, x1: 1, z1: 1};
}

function draw(edge){
  $('map').dataset.edge = edge;
  $('mapPct').textContent = $('pct').textContent;
  $('mapArea').textContent = $('area').textContent;
  $('pauseBtn').querySelector('b').textContent = R.ended ? 'Runde beendet' : S.paused ? 'Weiter' : 'Pause';
  const top = $('mapHead').getBoundingClientRect().bottom + 12, bottom = $('pauseBtn').getBoundingClientRect().top - 12;
  const b = bounds(), m = 14, bw = Math.max(0.5, b.x1 - b.x0), bh = Math.max(0.5, b.z1 - b.z0);
  const s = Math.min((W - 2 * m) / bw, (bottom - top) / bh);
  const ox = (W - bw * s) / 2, oy = top + (bottom - top - bh * s) / 2;
  const X = x => ox + (x - b.x0) * s, Y = z => oy + (z - b.z0) * s;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0b1a22'; ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = false;
  if (S.grid) {
    const c = S.corners;
    ctx.beginPath(); c.forEach((p, i) => i ? ctx.lineTo(X(p.x), Y(p.z)) : ctx.moveTo(X(p.x), Y(p.z))); ctx.closePath();
    ctx.fillStyle = '#14292d'; ctx.fill();
    ctx.drawImage(S.grid.ctx.canvas, X(S.grid.minX), Y(S.grid.minZ), S.grid.cols * CELL * s, S.grid.rows * CELL * s);
    ctx.strokeStyle = '#cfe7e6'; ctx.lineWidth = 2; ctx.stroke();
  } else if (S.free) {
    for (const [k, ch] of S.free.chunks) { const [kx, kz] = k.split(',').map(Number);
      ctx.drawImage(ch.ctx.canvas, X(kx * CH * CELL), Y(kz * CH * CELL), CH * CELL * s, CH * CELL * s); }
  }
  if (nozzle.visible) {
    const x = X(nozzle.position.x), y = Y(nozzle.position.z), r = Math.max(8, S.brushR * s);
    ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    const hx = R.headX, hz = R.headZ, l = Math.hypot(hx, hz) || 1, ux = hx / l, uz = hz / l;
    const tip = r + 16, base = r + 2;
    ctx.fillStyle = '#ff6b4a'; ctx.beginPath();
    ctx.moveTo(x + ux * tip, y + uz * tip);
    ctx.lineTo(x + ux * base - uz * 9, y + uz * base + ux * 9);
    ctx.lineTo(x + ux * base + uz * 9, y + uz * base - ux * 9); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
  }
}

// Kamera-Richtung aus der Bildschleife (nur in AR)
function mapHeading(dx, dz){ setHeading(dx, dz); }

export {syncView, mapFrame, mapHeading, roundReset, VIEW_KEY};
