# Automatische Tests

Saugrunden sind Aufnahmen aller Eingaben (Boden-Treffer, Düsenpunkt, Tippen, Knöpfe) mit Zeit
und einem Fingerabdruck des Ergebnisses. Abspielen jagt dieselben Eingaben durch dasselbe Spiel;
kommt derselbe Fingerabdruck heraus, verhält sich das Spiel nach einer Änderung gleich.

- Aufnehmen am Handy: Startseite, Haken „Saugrunde aufnehmen“, AR starten, saugen, „Aufnahme sichern“.
- Ansehen im Browser: Startseite, „Aufnahme abspielen …“.
- Alle Runden prüfen: `node tests/abspielen.mjs` (braucht Playwright sowie `three` und `jsqr` per npm).
- Künstliche Runden neu erzeugen: `node tests/runden-erzeugen.mjs` (nur wenn sich das Verhalten absichtlich ändert).

Echte Runden vom Handy kommen nach `tests/runden/`.
