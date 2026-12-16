# ISS über Dornbirn

Eine statische Webseite für GitHub Pages: Sie zeigt live, wo die Internationale Raumstation gerade ist,
und wann sie über Dornbirn fliegt, mit Himmelsrichtung, Höhe, Dauer und geschätzter Helligkeit.
Der Stil ist der des ISS-Tracker-Widgets: ein großer Globus mit HUD-Anzeigen darüber.

- **Globus:** die ISS in der Mitte, ihre Bahn (50 min zurück, 60 min voraus), die Nachtseite mit Dämmerung
  und der Kreis, aus dem die ISS über dem Horizont steht. Ziehen dreht den Globus; „ISS“ und „Dornbirn“ zentrieren ihn wieder.
- **Live-Werte:** Region unter der ISS (Land oder Meer), Höhe, Tempo, Abstand zu Dornbirn, Stand über dem Horizont,
  die laufende Erdumrundung.
- **Nächster sichtbarer Überflug:** Countdown, Beginn, höchster Punkt und Ende mit Richtung und Höhe,
  Helligkeit, ein Himmelsradar mit der Bahn. Während des Überflugs: „Schau nach Südwesten, 23° hoch“, die ISS live auf dem Radar.
- **Alle Überflüge der nächsten 10 Tage**, wahlweise nur die sichtbaren oder alle (mit Grund, warum einer nicht sichtbar ist:
  Tageslicht oder Erdschatten). Jeder Überflug lässt sich als Kalendereintrag (.ics, mit Erinnerung 10 min vorher) speichern.

**Sichtbar** heißt: die ISS steht mindestens 10° über dem Horizont, wird von der Sonne beleuchtet,
und der Himmel ist dunkel (Sonne mindestens 6° unter dem Horizont).

## Wie es rechnet

Alles läuft im Browser, ohne Server. Die Seite lädt die aktuellen Bahnelemente der ISS (TLE, NORAD 25544)
und berechnet Position und Überflüge daraus mit dem SGP4-Modell ([satellite.js](https://github.com/shashwatak/satellite-js)).
Die TLE kommt aus drei Quellen, die neueste gewinnt:

1. `api.wheretheiss.at` (live)
2. `celestrak.org` (live)
3. `data/iss-tle.json`: holt der GitHub-Workflow alle 6 Stunden beim Deploy, liegt auf derselben Domain wie die Seite
   und funktioniert deshalb auch, wenn die Live-Quellen im Browser nicht erreichbar sind.

Die Helligkeit ist ein Schätzwert (Standardhelligkeit −1,3 mag bei 1000 km, Phasengesetz einer diffusen Kugel).

## Auf GitHub Pages veröffentlichen

1. Im Repository unter **Settings → Pages → Build and deployment → Source** „**GitHub Actions**“ wählen.
2. Auf `main` pushen (oder den Workflow „GitHub Pages“ unter **Actions** von Hand starten).
   Der Workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml) testet die Bahnberechnung,
   holt die aktuelle TLE und veröffentlicht den Ordner `site/`.

Der Workflow läuft zusätzlich alle 6 Stunden, damit `data/iss-tle.json` frisch bleibt.
GitHub schaltet geplante Workflows ab, wenn ein öffentliches Repository 60 Tage lang keine Aktivität hat;
dann rechnet die Seite trotzdem mit den Live-Quellen weiter, und ein Klick auf „Enable workflow“ unter **Actions** schaltet ihn wieder ein.

## Anderer Ort

Standard ist Dornbirn (47,4125° N, 9,7417° O, 437 m). Ein anderer Ort geht per URL:

```
…/?lat=48.2082&lon=16.3738&name=Wien&h=190
```

## Lokal ansehen und testen

```bash
python3 -m http.server -d site 8000
```

```bash
node --test
```

Die Tests prüfen die SGP4-Rechnung gegen ein unabhängiges, einfacheres Bahnmodell (Kepler mit J2-Störung, aus dem Widget):
Position, Auf- und Untergang und Kulmination jedes Überflugs über Dornbirn müssen übereinstimmen,
und jeder als sichtbar gemeldete Abschnitt muss im Dunkeln, im Sonnenlicht und über 10° liegen.

## Aufbau

| Datei | Inhalt |
|---|---|
| `site/index.html`, `site/styles.css` | Seite und Stil |
| `site/app.js` | Globus, HUD, Radar, Überflugliste, Kalender-Export |
| `site/orbit.js` | Bahn, Sichtbarkeit, Überflüge (läuft auch in Node, für die Tests) |
| `site/vendor/` | satellite.js 5.0.0 (MIT), d3-geo 3.1.2, d3-array 3.2.5, topojson-client 3.1.0 (ISC) |
| `site/data/world.json` | Natural Earth 1:110m (über world-atlas, gemeinfrei) mit deutschen Ländernamen, erzeugt mit `tools/build-world.mjs` |

Keine externen Schriften, kein Tracking, keine Cookies; nur die TLE wird im `localStorage` zwischengespeichert.
