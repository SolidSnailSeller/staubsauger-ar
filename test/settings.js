// Gemeinsame Spielwerte für index.html und einstellungen.html (im Handy gespeichert)
export const KEY = 'saugArEinstellungen';
export const DEFAULTS = {
  heroScale: 100,     // Heldengröße in %
  passGap: 700,       // ms: so lange weg, dann zählt erneutes Drüberfahren als 2. Durchgang
  cellCm: 1,          // Rastergröße des Bodens in cm (kleiner = feiner, braucht mehr Leistung)
  uiHide: 6,          // s ohne Bedienung, dann blenden Anzeige und Knöpfe aus (0 = nie)
  walkTol: 5,         // cm: so stark wird die Spur beim Wände-Ablaufen zu geraden Wänden vereinfacht
  vibrate: 0,         // 1 = Vibration bei Ereignissen (Standard aus: am Sauger spürt man sie nicht)
};
// Erlaubte Bereiche (auch für die Regler auf der Einstellungsseite)
export const RANGES = {
  heroScale: [30, 300], passGap: [300, 3000], cellCm: [1, 5], uiHide: [0, 30], walkTol: [2, 15], vibrate: [0, 1],
};
export function loadSettings(){
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch(e) {}
  const out = {...DEFAULTS};
  for (const k in DEFAULTS) if (typeof s[k] === 'number' && isFinite(s[k]))   // kaputte oder alte Werte ignorieren
    out[k] = Math.min(RANGES[k][1], Math.max(RANGES[k][0], s[k]));
  return out;
}
export function saveSettings(s){
  try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch(e) { return false; }   // z. B. privater Modus
}
