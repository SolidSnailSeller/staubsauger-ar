// Gemeinsame Spielwerte für index.html und einstellungen.html (im Handy gespeichert)
export const KEY = 'saugArEinstellungen';
export const DEFAULTS = {
  monScale: 100,      // Monstergröße in %
  heroScale: 100,     // Heldengröße in %
  labelScale: 100,    // Größe der Level-Schilder in %
  xpFirst: 70,        // Anteil der Erfahrung fürs erste Saugen in % (Rest: zweites Drüberfahren)
  levelsPerRoom: 12,  // so viele Level bringt ein komplett und gründlich gesaugter Raum
  monCount: 4,        // Anzahl Monster (das letzte ist der Boss)
  bossLevel: 14,      // Level des Bosses
  killBonus: 1,       // Level-Bonus pro besiegtem Monster
  passGap: 700,       // ms: so lange weg, dann zählt erneutes Drüberfahren als 2. Durchgang
  cellCm: 1,          // Rastergröße des Bodens in cm (kleiner = feiner, braucht mehr Leistung)
  uiHide: 6,          // s ohne Bedienung, dann blenden Anzeige und Knöpfe aus (0 = nie)
  walkTol: 5,         // cm: so stark wird die Spur beim Wände-Ablaufen zu geraden Wänden vereinfacht
  sinkS: 5,           // s: so lange liegt ein besiegtes Monster, dann versinkt es im Boden
  nextS: 3,           // s: Wartezeit nach einem Sieg, bis das nächste Monster erscheint
  freeM2: 1,          // Freies Spiel: so viele m² (gewichtet nach xpFirst) bringen ein Level
};
// Erlaubte Bereiche (auch für die Regler auf der Einstellungsseite)
export const RANGES = {
  monScale: [30, 300], heroScale: [30, 300], labelScale: [50, 300], xpFirst: [0, 100], levelsPerRoom: [3, 40],
  monCount: [1, 10], bossLevel: [2, 40], killBonus: [0, 5], passGap: [300, 3000], cellCm: [1, 5],
  uiHide: [0, 30], walkTol: [2, 15], sinkS: [1, 60], nextS: [1, 30], freeM2: [0.2, 5],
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
// Monsterlevel: normale Monster von 2 bis etwa halbes Bosslevel verteilt, zuletzt der Boss
export function monsterLevels(s){
  const n = Math.max(1, Math.round(s.monCount)), boss = Math.max(1, Math.round(s.bossLevel));
  const lv = [];
  const top = Math.max(2, Math.round(boss / 2));
  for (let i = 0; i < n - 1; i++) lv.push(n === 2 ? 2 : Math.round(2 + (top - 2) * i / (n - 2)));
  lv.push(boss);
  return lv;
}
// Höhe in Metern je Monster (vor Skalierung): normale 7–10 cm, Boss 17 cm
export function monsterHeights(s){
  const n = Math.max(1, Math.round(s.monCount)), f = s.monScale / 100, h = [];
  for (let i = 0; i < n - 1; i++) h.push((0.07 + (n > 2 ? 0.028 * i / (n - 2) : 0)) * f);
  h.push(0.168 * f);
  return h;
}
