# Jan-Kanal

Eigener Podcast-Feed für Jans Kompakt. Holt mehrere Podcasts, filtert Trailer und Werbefolgen heraus
und gibt die Serien in Hörreihenfolge frei: jeden Tag ab 4 Uhr (Berlin) die nächsten 2 Folgen.
Neue Casefile-Folgen kommen sofort dazu.

Feed-Link: `https://charmeundmelone-lab.github.io/jan-kanal/feed.xml`

## So funktioniert es

- `config.json`: Quellen, Reihenfolge (`playlist`), Folgen pro Tag (`perDay`), Live-Quellen (`live`).
  Filter sind reguläre Ausdrücke auf den Folgentitel (`include`, `exclude`, `strip`).
- `build.mjs`: holt die Feeds, gibt frei, schreibt `docs/feed.xml`. Der Stand steht in `state.json`.
- `.github/workflows/build.yml`: läuft alle 3 Stunden bei GitHub, speichert `state.json`
  und veröffentlicht `docs/` über GitHub Pages.
- `make-cover.mjs`: hat `docs/cover.png` erzeugt (nur einmal nötig).

## Serie ergänzen

Quelle unter `sources` eintragen, Block in `playlist` an die gewünschte Stelle setzen, pushen.
Schon freigegebene Folgen bleiben, wie sie sind. Neue Blöcke werden der Reihe nach abgearbeitet.
ARD-Serien gehen über `https://audiothek.ce9e.org/urn:ard:show:{id}.rss` (ID steht in der ardsounds.de-Adresse).

Lokal testen: `node build.mjs` (mit `JK_NOW=2026-12-05T06:00:00Z` lässt sich ein anderer Tag simulieren;
danach `state.json` zurücksetzen).
