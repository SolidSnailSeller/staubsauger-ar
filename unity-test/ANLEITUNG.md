# Saug-AR Raumtest (Unity + ARCore) – Anleitung

Ein kleiner Technik-Test, **kein Spiel**. Er soll zeigen, ob eine echte Android-App (Unity AR Foundation + ARCore) den Raum stabiler erkennt und wiederfindet als die Web-Demo.

> ⚠️ **Ungetestet:** Das Projekt wurde ohne Unity geschrieben (in Claudes Umgebung lässt sich Unity nicht installieren). Es wurde weder kompiliert noch gebaut noch auf dem A54 ausprobiert. Beim ersten Öffnen oder Bauen können Fehler kommen. Dann bitte die rote Fehlermeldung aus der Unity-Konsole (oder den Link zum GitHub-Actions-Lauf) in den Chat schicken.

## Was die App kann

| Funktion | Wozu |
|---|---|
| Ebenen anzeigen: **grün = Boden/Tisch**, **blau = Wand** | Wie schnell und wie vollständig wird der Raum erkannt? |
| Ecken **antippen** → orange Pins mit Umriss, Fläche, Abstand | Genauigkeit mit dem Zollstock vergleichen |
| **Drift-Anker auf Marker** | Misst in cm, wie weit die App nach einem Rundgang „verrutscht“ ist |
| **Raum speichern / Raum laden** (über den ausgedruckten Marker) | Findet die App die Ecken nach einem Neustart wieder? |
| **Werte kopieren** | Alle Messwerte als Text für den Chat |

Statuszeile oben: AR-Zustand, fps, wie oft das Tracking verloren ging und wie schnell es wiederkam, Anzahl Böden/Wände, Höhe des Handys über dem Boden, Marker-Status, Drift.

## Vorbereitung

1. **Marker drucken:** `unity-test/Marker/raummarker_A4.pdf` mit **100 % / „Tatsächliche Größe“** drucken. Das Bild muss **genau 18,0 cm** breit sein (nachmessen!). Flach auf den Boden kleben, möglichst matt und gut beleuchtet. (Der alte QR-Marker der Web-Demo funktioniert hier nicht, weil ARCore-Bilderkennung strukturreiche Bilder braucht.)
2. **A54 vorbereiten (für Weg A):** Einstellungen → Telefoninfo → Softwareinformationen → 7× auf „Buildnummer“ tippen. Dann Einstellungen → Entwickleroptionen → **USB-Debugging** an.

Es gibt zwei Wege zur App. **Weg A ist der zuverlässigere**, Weg B spart die große Editor-Installation.

## Weg A: Mit Unity auf dem Windows-PC (empfohlen)

1. **Unity Hub** installieren: <https://unity.com/download>. Mit kostenlosem Unity-Konto anmelden, „Personal“-Lizenz wählen.
2. Im Hub: **Installs → Install Editor → Unity 6.3 LTS** (das Projekt ist auf `6000.3.28f1` eingestellt, eine neuere `6000.3.x` geht auch). Beim Installieren das Modul **„Android Build Support“** mit **„OpenJDK“** und **„Android SDK & NDK Tools“** anhaken. Rechne mit 10–15 GB.
3. **Projekt holen:** Auf GitHub den Branch `claude/project-thread-o5y7kf` öffnen → **Code → Download ZIP**, in einen **kurzen Pfad** entpacken, z. B. `C:\Unity\staubsauger-ar` (lange Pfade machen unter Windows Ärger).
4. Im Hub: **Projects → Add → Add project from disk** → den Ordner **`unity-test`** wählen und öffnen. Der erste Start dauert einige Minuten (Pakete werden geladen).
   - Fragt Unity nach der Editor-Version → mit der installierten 6000.3.x öffnen.
   - Fragt Unity, ob das neue Input System aktiviert und neu gestartet werden soll → **Yes**.
5. Oben im Menü: **Saug-AR → 1. Projekt für Android + ARCore einrichten**.
6. A54 per USB anschließen und auf dem Handy „USB-Debugging zulassen“ bestätigen.
7. **File → Build Profiles → Android**: falls nötig „Switch Platform“, bei **Run Device** das Galaxy A54 wählen, dann **Build and Run**. Der erste Build dauert 5–15 Minuten, danach startet die App auf dem Handy.
   - Alternative: **Saug-AR → 2. APK bauen** legt `build/SaugArRaumtest.apk` an. Die Datei aufs Handy kopieren und dort antippen (Installation aus „unbekannten Quellen“ erlauben).
8. Bei Fehlern: **Window → General → Console**, die roten Zeilen kopieren und in den Chat schicken.

## Weg B: APK aus der Cloud (GitHub Actions) – ohne Unity-Editor

Im Repo liegt ein Workflow, der die APK auf GitHub baut (kostenlos, weil das Repo öffentlich ist). **Ehrlich:** Ganz ohne Unity geht es nicht. Unity verlangt eine Lizenzdatei, und die bekommt man nur über den **Unity Hub** (klein, ~100 MB, kein Editor nötig). Dieser Weg ist ebenfalls **ungetestet**, und der erste Lauf scheitert womöglich noch – Claude kann die Logs dann lesen und nachbessern.

1. **Unity Hub** installieren und anmelden (wie Weg A, Schritt 1). Im Hub: **Settings/Preferences → Licenses → Add → Get a free personal license**.
2. Die Datei **`C:\ProgramData\Unity\Unity_lic.ulf`** mit dem Editor (Notepad) öffnen und den ganzen Inhalt kopieren. (`ProgramData` ist ein versteckter Ordner: Pfad direkt in die Explorer-Adresszeile tippen.)
3. Auf GitHub im Repo: **Settings → Secrets and variables → Actions → New repository secret**, drei Einträge:
   - `UNITY_LICENSE` = Inhalt der .ulf-Datei
   - `UNITY_EMAIL` = E-Mail des Unity-Kontos
   - `UNITY_PASSWORD` = Passwort des Unity-Kontos
   (Secrets sind verschlüsselt und für niemanden sichtbar, auch nicht in den Logs.)
4. Claude Bescheid geben – dann wird der Build angestoßen. Oder selbst: im Tab **Actions** den letzten Lauf „Unity-Raumtest APK bauen“ öffnen → **Re-run all jobs**.
5. Nach ca. 20–40 Minuten im Lauf unten bei **Artifacts** die Datei **SaugArRaumtest-APK** herunterladen (am besten direkt am Handy), entpacken, APK antippen und installieren.

Hinweis: Ist beim Unity-Konto Zwei-Faktor-Anmeldung an, kann die Cloud-Aktivierung scheitern.

## Testablauf am A54 (Vergleich mit der Web-Demo)

1. App starten, Kamera erlauben. Beim ersten Start fragt das Handy evtl. nach **„Google Play-Dienste für AR“** – installieren/aktualisieren.
2. **Ebenen:** Langsam den Boden abfilmen → grüne Flächen. Wände aus 1–2 m Abstand anschauen → blaue Flächen. (Glatte weiße Wände erkennt ARCore oft schlecht.)
3. **Genauigkeit:** Zwei Ecken antippen, mit dem Zollstock nachmessen und mit „letzter Abstand“ vergleichen.
4. **Drift:** Marker ins Bild nehmen (pinker Rahmen) → **Drift-Anker auf Marker** (türkiser Rahmen). 1–2 Minuten durch den Raum gehen, wie beim Saugen, auch mal das Handy nach unten halten. Zurück zum Marker → die Zeile „Drift“ zeigt, wie weit Anker und Marker auseinander liegen. Pins in den Ecken: Liegen sie noch richtig?
5. **Wiederfinden:** Ecken setzen, Marker im Bild → **Raum speichern**. App komplett schließen, neu starten, Marker anschauen → **Raum laden**. Liegen die Pins wieder in den Ecken?
6. **Werte kopieren** und in den Chat einfügen, dazu kurz: Wie wirkt es im Vergleich zur Web-Demo?

## Was bewusst fehlt

- Kein Spiel, keine Monster: reiner Raum-Test.
- **Kein Wiederfinden ohne Marker:** Das ginge mit ARCore **Cloud Anchors** (Google-Cloud-Projekt + API-Schlüssel nötig, Anker leben 1–365 Tage). Wäre eine mögliche zweite Stufe, wenn dieser Test überzeugt.
- Nur Android. iPhone bräuchte einen Mac bzw. Cloud-Mac und ein Apple-Entwicklerkonto.

## Technik (für später)

- Unity 6000.3.28f1 (6.3 LTS), AR Foundation 6.3.5, Google ARCore XR Plugin 6.3.5, Input System 1.19.0, Built-in Render Pipeline, IL2CPP/ARM64, min. Android 10.
- Die Szene wird komplett per Code aufgebaut (`Assets/Scripts/RaumTest.cs`), es gibt keine Prefabs.
- Marker-Bild: `Assets/Marker/raummarker.png`. Der Editor legt daraus automatisch `Assets/Resources/RaumMarkerBibliothek.asset` an (auch vor jedem Build). Beim Build bewertet ARCore das Bild; eine Warnung „Low scoring image“ in der Konsole bitte melden. Falls die Bibliothek fehlt, lädt die App das Bild ersatzweise zur Laufzeit (`Assets/Resources/raummarker.bytes`). Breite 18 cm ist fest eingestellt (`MarkerBreiteM`).
- Cloud-Build: `.github/workflows/unity-raumtest.yml` (GameCI unity-builder v4, Methode `ProjektSetup.CloudBuild`).
