# Entwurf für den Katalog opencloud-eu/awesome-apps

`apps-entry.json` ist ein einzelnes Objekt im Format der Einträge in
`webApps/apps.json`, noch keine vollständige Katalogdatei. Vor dem Pull Request
bei awesome-apps müssen folgende Werte ersetzt oder von einem Menschen geprüft
werden:

- **Release-URL:** `versions[0].url` zeigt auf das noch nicht vorhandene Release
  `v1.0.0`. Das Release mit dem durch `pnpm run release:zip` erzeugten Asset
  `typst-editor-1.0.0.zip` anlegen und die URL anschließend tatsächlich abrufen.
  Das Zip enthält `typst-editor/THIRD-PARTY-LICENSES.txt`; ein Mensch muss diese
  Lizenzdatei vor dem Release auf Vollständigkeit prüfen.
- **Release-Datum:** `versions[0].releaseDate` ist absichtlich `1970-01-01` und
  durch das tatsächliche Release-Datum zu ersetzen. Das Schema verlangt das
  Format `YYYY-MM-DD` und verwirft ungültige oder fehlende Daten still. Das
  Unix-Epoch-Datum ist deshalb als eindeutiger, aber schema-gültiger Platzhalter
  gewählt; `YYYY-MM-DD` wäre dagegen kein gültiger Datumswert.
- **Bildadressen:** `coverImage.url` und alle `screenshots[].url` zeigen auf
  Dateien, die erst mit dem Katalog-Pull-Request dort vorhanden sein werden.
  Die lokalen Bilder aus `docs/awesome-apps/` wie folgt kopieren:
  - `cover.png` → `webApps/protronic/web-app-typst/cover.png`
  - `screenshots/1.png` bis `5.png` →
    `webApps/protronic/web-app-typst/screenshots/1.png` bis `5.png`

  Erzeugt werden die Bilder im Verzeichnis `typst-editor/` bei laufendem
  Harness-Server mit `node test/harness/make-store-images.mjs`. Cover und die
  ersten vier Screenshots stammen aus `examples/`; das Assistentenbild stammt
  aus dem Testdokument des Harness mit simulierter Antwort. Da dieses Repository
  nur eine App enthält, kommt gemäß
  [`webApps/README.md`](https://github.com/opencloud-eu/awesome-apps/blob/main/webApps/README.md)
  kein zusätzlicher App-Name in den Pfad. Bildformat, 3:2-Seitenverhältnis und
  Nutzungsrechte vor dem Hochladen prüfen.
- **Authors:** Name und URL `protronic` / `https://github.com/protronic` von
  einem Menschen auf gewünschte Anzeige und mögliche weitere Autoren prüfen.

## Übernahme in den Katalog

1. Das Objekt aus `apps-entry.json` als neuen Eintrag in das Array `apps` in
   `webApps/apps.json` übernehmen und die Bilder wie oben ablegen.
2. In der Root-`README.md` von awesome-apps im Abschnitt **Viewers & Editors**
   diese Zeile ergänzen (Formulierungsvorschlag):

   ```markdown
   - [Typst Editor](https://github.com/protronic/web-app-typst) - Edit Typst documents with live preview, PDF export and presentations; requires 'unsafe-eval' in OpenCloud's CSP `script-src` directive
   ```

3. Vor dem Absenden Release-URL, Datum, Bild-URLs und Authors noch einmal auf
   Platzhalter und Erreichbarkeit prüfen.

## Fachlicher Hinweis zu `requiresSetup`

`requiresSetup` ist bewusst `true`: Ein Browser-Test im Harness mit allen
Direktiven aus der [Standard-CSP von OpenCloud 9.2](https://raw.githubusercontent.com/opencloud-eu/opencloud/v9.2.0/services/proxy/pkg/config/csp.yaml)
bestätigt die Anforderung. Mit `script-src 'self' 'unsafe-inline'` und mit
zusätzlich nur `'wasm-unsafe-eval'` kompiliert das Dokument nicht; mit
`'unsafe-eval'` statt `'wasm-unsafe-eval'` erscheinen alle vier Seiten. Nötig
ist daher `'unsafe-eval'` in `script-src`; `'wasm-unsafe-eval'` allein genügt
nicht. Das Deployment in `protronic/opencloud-compose` enthält den Eintrag
bereits. Die optionalen Einstellungen `aiUrl`, `templateSpace` und `packageUrl`
sind nicht der Grund für diese Markierung.
