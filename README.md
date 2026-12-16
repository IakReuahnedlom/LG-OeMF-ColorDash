# LG OeMF | Color Dash

Reaktionstraining für die LG Oerather Mühlenfeld e.V.: Eine Stimme ruft zufällig eine der vier Farben Rot, Gelb, Grün oder Blau. Wer trainiert, läuft zur passenden Markierung, zum Hütchen oder Pod.

Online: https://iakreuahnedlom.github.io/LG-OeMF-ColorDash/ (Groß- und Kleinschreibung beachten)

Die ganze App steckt in einer einzigen Datei, `index.html`. Sie läuft im Browser am Handy, ohne Installation und ohne Server.

## Funktionen

- Schwierigkeit: leicht alle 7 s, mittel alle 5 s, schwer alle 3 s
- Dauer: endlos, 1, 2 oder 5 Minuten
- Vorlauf von 3, 5 oder 10 Sekunden bis zur ersten Farbe
- Optional keine Farbe zweimal hintereinander und ein unregelmäßiger Takt
- Hält den Bildschirm wach, wo der Browser das erlaubt
- Bluetooth-Lautsprecher bleiben durch einen unhörbaren Halteton wach, damit kein Wort verschluckt wird
- Stopp mit langem Druck, damit kein versehentlicher Tipp die Runde beendet

## Tests

Die Tests steuern die App mit Playwright in Chromium und ersetzen Sprachausgabe und Uhr durch Attrappen.

```sh
npm install
npx playwright install chromium
npm test
```

## Veröffentlichen

Jeder Push auf `main` startet die Tests. Sind sie grün, geht `index.html` automatisch auf GitHub Pages.
