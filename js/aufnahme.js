import * as THREE from 'three';
import {$, ACTIONS, CFG, S, hud, msg, statusEl} from './zustand.js';
import {camera, cornerGroup, drawOutline, nozzle} from './szene.js';
import {resetRoom} from './boden.js';
import {updateUI} from './bedienung.js';
import {onHit, onNozzle, qp, selectAction} from './eingabe.js';
import {arBegin, testBegin} from './main.js';
// ---------- Saugrunde aufnehmen und abspielen ----------
// Aufgezeichnet werden die Eingaben (Boden-Treffer, Düsenpunkt, Tippen, Knöpfe) mit Zeit, dazu am Ende
// ein Fingerabdruck des Ergebnisses. Beim Abspielen laufen dieselben Eingaben durch dieselben Funktionen;
// kommt derselbe Fingerabdruck heraus, verhält sich das Spiel gleich.
const REC = {on: false, events: [], started: 0};
function rec(type, t, ...a){ if (REC.on && !S.replaying) REC.events.push([type, t, ...a]); }
function recBegin(){
  REC.events = []; REC.started = Date.now();
  REC.start = {brushR: S.brushR, aimMode: S.aimMode};
  $('recDot').classList.remove('hide'); $('recHud').classList.remove('hide');
}
// Ereignisse von echten Fingertipps auf Knöpfe
hud.addEventListener('click', e => { const b = e.target.closest('button'); if (b && !['exit', 'recHud', 'pauseBtn', 'viewMap', 'mapMenu'].includes(b.id)) rec('b', S.now, b.id); }, true);
// Eine Aufnahme muss beim frischen Spiel beginnen, sonst lässt sie sich nicht abspielen:
// ist schon ein Raum oder eine Fläche da, Seite neu laden und die Aufnahme gleich einschalten.
$('recOn').onchange = e => {
  REC.on = e.target.checked;
  if (REC.on && !REC.events.length && (S.grid || S.free || S.corners.length || S.phase !== 'search')) {
    try { sessionStorage.setItem('saugArRecNext', '1'); } catch(err) {}
    location.reload();
  }
};
try { if (sessionStorage.getItem('saugArRecNext')) { sessionStorage.removeItem('saugArRecNext'); $('recOn').checked = true; REC.on = true; } } catch(e) {}

// Fingerabdruck: Phase, Ecken, Zähler und eine Prüfsumme über alle Durchgangszähler
function snapshot(){
  let h = 2166136261 >>> 0;
  const mix = v => { h = Math.imul(h ^ v, 16777619) >>> 0; };
  if (S.grid) for (let i = 0; i < S.grid.passes.length; i++) mix(S.grid.passes[i]);
  if (S.free) for (const k of [...S.free.chunks.keys()].sort()) { for (const ch of k) mix(ch.charCodeAt(0)); for (const v of S.free.chunks.get(k).passes) mix(v); }
  const st = S.grid || S.free;
  return {phase: S.phase, free: !!S.free, floorY: S.floorY, corners: S.corners.map(c => [qp(c.x), qp(c.z)]),
    total: S.grid ? S.grid.total : 0, done: st ? st.done : 0, thor: st ? st.thor : 0, even: st ? st.even : 0, over: st ? st.over : 0,
    chunks: S.free ? S.free.chunks.size : 0, hash: h.toString(16)};
}
function recording(){
  return {v: 1, app: 'saug-ar', made: new Date(REC.started).toISOString(), ua: navigator.userAgent, cfg: CFG,
    start: REC.start, events: REC.events, end: snapshot()};
}
async function recSave(){
  const data = recording(), d = new Date(REC.started), p = n => String(n).padStart(2, '0');
  const name = 'saugrunde-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
  const blob = new Blob([JSON.stringify(data)], {type: 'application/json'});
  try {
    const file = new File([blob], name, {type: 'application/json'});
    if (navigator.canShare && navigator.canShare({files: [file]})) { await navigator.share({files: [file], title: name}); return; }
  } catch(e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
$('recSave').onclick = recSave;
$('recHud').onclick = recSave;
$('recPlay').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const txt = await f.text(), r = JSON.parse(txt);
    if (!r || r.app !== 'saug-ar' || !Array.isArray(r.events)) throw new Error('keine Saugrunde');
    sessionStorage.setItem('saugArReplay', txt);
    location.href = location.pathname + '?replay';
  } catch(err) { msg.textContent = 'Aufnahme lässt sich nicht abspielen: ' + err.message; }
};

// Abspielen: alle Ereignisse der Reihe nach, ohne Kamera und ohne Warten
function replayEvent(ev){
  const [type, t] = ev; S.now = t;
  if (type === 'h') onHit(t, ev.length > 2, ev[2], ev[3], ev[4]);
  else if (type === 'n') onNozzle(t, ev.length > 2, ev[2], ev[3]);
  else if (type === 's') selectAction();
  else if (type === 'b') { const b = $(ev[2]); if (ACTIONS[ev[2]]) ACTIONS[ev[2]](); else if (b && b.onclick) b.onclick(); }
  else if (type === 'a') arBegin();
  else if (type === 't') testBegin();
  else if (type === 'm') { if (S.phase === 'marker') { S.markerMode = null; S.phase = 'clean'; updateUI(); } }
  else if (type === 'r') {
    const want = ev[2].map(([x, z]) => ({x, z}));
    if (S.phase === 'marker') {               // Raum kam über Marker (Kamerabild): Ergebnis aus der Aufnahme übernehmen
      S.markerMode = null; resetRoom(); S.floorY = ev[3]; S.corners = want;
      for (const c of S.corners) {
        const dot = new THREE.Mesh(new THREE.CircleGeometry(0.03, 20).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({color:0xff6b5a, depthTest:false}));
        dot.renderOrder = 11; dot.position.set(c.x, S.floorY + 0.002, c.z); cornerGroup.add(dot);
      }
      drawOutline(); $('done').onclick();
    } else if (want.length !== S.corners.length || want.some((c, i) => Math.abs(c.x - S.corners[i].x) > 1e-4 || Math.abs(c.z - S.corners[i].z) > 1e-4)) {
      REPLAY_DIFF.push('Raum-Ecken weichen ab bei ' + (t / 1000).toFixed(1) + ' s');
    }
  }
}
const REPLAY_DIFF = [];
function runReplay(r){
  S.replaying = true;
  $('intro').classList.add('hide'); hud.classList.add('on');
  if (r.start) { S.brushR = r.start.brushR; nozzle.scale.setScalar(S.brushR / 0.15); $('brush').textContent = 'Düse: ' + Math.round(S.brushR * 200) + ' cm'; }
  const t0 = performance.now();
  for (const ev of r.events) replayEvent(ev);
  const got = snapshot(), want = r.end, ms = Math.round(performance.now() - t0);
  const keys = ['phase', 'free', 'total', 'done', 'thor', 'even', 'over', 'chunks', 'hash'];
  for (const k of keys) if (want && String(got[k]) !== String(want[k])) REPLAY_DIFF.push(k + ': aufgenommen ' + want[k] + ', abgespielt ' + got[k]);
  if (want && JSON.stringify(got.corners) !== JSON.stringify(want.corners)) REPLAY_DIFF.push('Ecken weichen ab');
  const ok = !REPLAY_DIFF.length;
  // Draufsicht auf das Ergebnis
  const pts = S.corners.length ? S.corners : r.events.filter(e => e[0] === 'n' && e.length > 2).map(e => ({x: e[2], z: e[3]}));
  if (pts.length) {
    const xs = pts.map(p => p.x), zs = pts.map(p => p.z);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs), 1);
    const fy = S.floorY ?? 0;
    camera.position.set(cx, fy + span * 1.25 + 0.5, cz + 0.01); camera.lookAt(cx, fy, cz);
  }
  S.noIdle = true;                          // Bedienung beim Abspielen nicht ausblenden
  statusEl.textContent = (ok ? '✓ Abgespielt: Ergebnis gleich wie aufgenommen' : '✗ Abgespielt: Ergebnis weicht ab. ' + REPLAY_DIFF.join(' · '))
    + ' (' + r.events.length + ' Ereignisse, ' + ms + ' ms)';
  S.replaying = false;
  window.__replayResult = {ok, diff: REPLAY_DIFF, got, want, ms};
}
// Zugriff für automatische Tests
window.__saug = {snapshot, recording, rec: REC};
export {REC, rec, recBegin, snapshot, recording, recSave, replayEvent, REPLAY_DIFF, runReplay};
