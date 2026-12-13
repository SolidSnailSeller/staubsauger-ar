import {$, CFG, S, hud, statusEl} from './zustand.js';
import {walkStatus} from './ablaufen.js';
import {markerStatus} from './marker.js';
import {syncView} from './karte.js';

const AIM_TEXT = {calib: 'Punkt: eingemessen', look: 'Punkt: Blickrichtung', below: 'Punkt: unter dem Handy'};
$('mode').onclick = () => {
  const order = S.calib ? ['calib', 'look', 'below'] : ['look', 'below'];
  S.aimMode = order[(order.indexOf(S.aimMode) + 1) % order.length];
  $('mode').textContent = AIM_TEXT[S.aimMode];
};
$('mode').textContent = AIM_TEXT[S.aimMode];

function updateUI(){
  syncView();
  const clean = S.phase === 'clean', marker = S.phase === 'marker', setup = S.phase === 'search' || S.phase === 'corners';
  const walking = S.phase === 'walk', preview = S.phase === 'walkPreview';
  for (const id of ['undo','done','walk']) $(id).classList.toggle('hide', !setup || S.FREE);
  for (const id of ['brush','clear','reset','saveRoom']) $(id).classList.toggle('hide', !clean || (S.FREE && id === 'saveRoom'));
  $('reset').textContent = S.FREE ? 'Raum festlegen' : 'Raum neu';
  $('mode').classList.toggle('hide', !clean && !walking);
  $('calib').classList.toggle('hide', (!clean && !walking) || S.testMode || S.floorY === null);
  $('calibCancel').classList.toggle('hide', !S.calibWait);
  $('bottom').classList.toggle('calib', S.calibWait);
  if (S.calibWait) { statusEl.textContent = 'Sauger halten wie beim Saugen, Bürste auf dem Boden. Dann im Bild genau auf die Mitte der Bürste tippen.'; return; }
  $('walkEnd').classList.toggle('hide', !walking);
  for (const id of ['walkOk','walkTol','walkAgain']) $(id).classList.toggle('hide', !preview);
  $('walkCancel').classList.toggle('hide', !walking && !preview);
  $('walkCancel').textContent = walking ? 'Ecken antippen' : 'Abbrechen';
  $('noRoom').classList.toggle('hide', !(walking || setup) || S.FREE);
  $('loadRoom').classList.toggle('hide', marker || preview || S.FREE);
  $('saveRoom').disabled = S.corners.length < 3;
  for (const id of ['markerCancel','markerDone']) $(id).classList.toggle('hide', !marker);
  $('cleanbox').classList.toggle('hide', !clean);
  $('done').disabled = S.corners.length < 3;
  if (marker) markerStatus();
  else if (walking) walkStatus();
  else if (preview) return;
  else if (S.phase === 'search' && S.FREE) statusEl.textContent = 'Handy schwenken, bis der Ring auf dem Boden liegt, dann tippen und lossaugen.';
  else if (S.phase === 'search') statusEl.textContent = 'Ring auf eine Raumecke am Boden setzen und tippen, oder „Wände ablaufen“.';
  else if (S.phase === 'corners') statusEl.textContent = S.corners.length + ' Ecke(n) gesetzt. Nächste Ecke antippen' + (S.corners.length >= 3 ? ' oder „Fläche fertig“.' : '.');
  else if (S.FREE) statusEl.textContent = 'Ohne Raum: einfach lossaugen. Jede Stelle zwei- bis dreimal, dann wird sie dunkelgrün.';
  else statusEl.textContent = 'Saugen: jede Stelle zwei- bis dreimal (dunkelgrün). Gelb heißt zu oft.';
}

// ---------- Bedienung automatisch ausblenden ----------
// Nach CFG.uiHide Sekunden ohne Antippen verschwinden Knöpfe und Hinweistext; der Fortschritt oben bleibt
// (beim Abstecken verschwindet die ganze Leiste oben). Antippen holt alles zurück.
// Nicht während Wand-Aufnahme, Vorschau und Marker-Suche. Warnungen und Einblendungen bleiben.
let uiLastUse = performance.now(), uiIdle = false;
function uiWake(){
  uiLastUse = performance.now();
  if (!uiIdle) return false;
  uiIdle = false; hud.classList.remove('idle'); S.uiWokeAt = uiLastUse; return true;
}
function uiCheckIdle(){
  if (S.noIdle) return;
  const may = CFG.uiHide > 0 && !S.calibWait && hud.classList.contains('on') && (S.phase === 'clean' || S.phase === 'search' || S.phase === 'corners');
  if (!may) { if (uiIdle) uiWake(); uiLastUse = performance.now(); return; }
  if (!uiIdle && performance.now() - uiLastUse > CFG.uiHide * 1000) { uiIdle = true; hud.classList.toggle('idleAll', S.phase !== 'clean'); hud.classList.add('idle'); }
}
addEventListener('pointerdown', () => uiWake(), true);

export {AIM_TEXT, updateUI, uiLastUse, uiIdle, uiWake, uiCheckIdle};
