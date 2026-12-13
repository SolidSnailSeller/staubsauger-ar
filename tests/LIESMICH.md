# Automatische Tests

Saugrunden sind Aufnahmen aller Eingaben (Boden-Treffer, Düsenpunkt, Tippen, Knöpfe) mit Zeit
und einem Fingerabdruck des Ergebnisses. Abspielen jagt dieselben Eingaben durch dasselbe Spiel;
kommt derselbe Fingerabdruck heraus, verhält sich das Spiel nach einer Änderung gleich.

- Aufnehmen am Handy: Startseite, Haken „Saugrunde aufnehmen“, AR starten, saugen, „Aufnahme sichern“.
- Ansehen im Browser: Startseite, „Aufnahme abspielen …“.
- Alle Runden prüfen: `node tests/abspielen.mjs` (braucht Playwright sowie `three` und `jsqr` per npm).
- Künstliche Runden neu erzeugen: `node tests/runden-erzeugen.mjs` (nur wenn sich das Verhalten absichtlich ändert).

Echte Runden vom Handy kommen nach `tests/runden/`.

## Aufbau des Spiels (js/)

- `zustand.js` Spielwerte, gemeinsamer Zustand `S`, Seitenelemente
- `szene.js` three.js-Szene, Ringe, Held, Einblendungen
- `geometrie.js` reine Rechnungen (Fläche, Spur vereinfachen)
- `boden.js` Raum-Raster, Färbung, Zählen, ohne Raum saugen
- `ablaufen.js` Ränder abfahren
- `marker.js` Raum speichern/laden mit Markern
- `bedienung.js` Knöpfe ein/aus, automatisches Ausblenden
- `eingabe.js` Tippen, Boden-Treffer, Düsenpunkt, Düse einmessen
- `aufnahme.js` Saugrunde aufnehmen und abspielen
- `karte.js` Blick-Karte (Raum von oben, Randfarben, Pause/Ende)
- `main.js` AR-Start, Testmodus, Bildschleife
