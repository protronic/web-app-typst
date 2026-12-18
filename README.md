# Typst Editor für OpenCloud

[Typst](https://typst.app/docs)-Dokumente (`.typ`) direkt in OpenCloud bearbeiten:
Quelltext und Live-Vorschau nebeneinander, dazu Wiki-Lesemodus, PDF-Export und
Präsentationen. Der typst.ts-WASM-Compiler läuft im Browser; zum Kompilieren
sind kein Dokumentenserver und kein CDN nötig.

![Typst Editor mit Quelltext und Live-Vorschau einer Prüfanleitung](docs/awesome-apps/cover.png)

Die Bilder stammen aus den Beispieldokumenten in [`examples/`](examples/README.md);
das Bild des KI-Assistenten stammt aus dem Testdokument des Harness mit simulierter Antwort.

## Was die App kann

- **Editor mit Live-Vorschau:** CodeMirror mit Typst-Syntaxhervorhebung und
  Vervollständigung; der Compiler zeigt Fehler mit Datei, Zeile und Spalte und
  markiert sie im geöffneten Quelltext.
- **Dateien aus dem Space:** Der Editor berücksichtigt `#import`/`#include`
  sowie Bilder und Daten wie CSV, JSON oder YAML mit relativen Pfaden oder
  absoluten Pfaden im Space und lädt die benötigten Dateien nach.
- **Bilderleiste:** Bilder aus `bilder/` neben dem Dokument einsehen, hochladen,
  umbenennen und per Klick als Bild oder Arbeitsschritt mit Foto einfügen.
- **Wiki-Lesemodus:** Vorhandene Dokumente öffnen sich zunächst als gerenderte
  Seiten. Links zwischen `.typ`-Dateien desselben Space navigieren im Lesemodus.
- **PDF-Export:** Das kompilierte Dokument wird als PDF neben der `.typ`-Datei
  in OpenCloud gespeichert.

| Editor mit Live-Vorschau | Wiki-Lesemodus |
| --- | --- |
| ![Quelltext und Live-Vorschau einer Arbeitsanweisung](docs/awesome-apps/screenshots/1.png) | ![Gerenderte Prüfanleitung im Wiki-Lesemodus](docs/awesome-apps/screenshots/2.png) |

### Präsentationen

- Folien im Format 16:9 mit Bausteinen für Deckblatt, Inhalts-, Abschnitts-,
  Foto-, Video- und Abschlussfolien. Die Vorlage stellt Hervorhebungen durch
  Akzentfarbe, Textmarker, Status-Etiketten, Kernaussagen und Kennzahlen bereit.
- **Vorführen** zeigt die kompilierten Folien eine pro Bildschirm, auch aus dem
  Lesemodus und bei schreibgeschützten Dateien. Geblättert wird mit Tastatur,
  Klick oder Wischen; dazu gibt es direkte Folienauswahl und Schwarzschaltung.
- Videos aus `bilder/` laufen in der Vorführung, sofern der Browser ihr Format
  abspielt. Für abspielbare Videos erzeugt die Bilderleiste beim Einfügen ein
  Vorschaubild, das Vorschau und PDF statt des Videos zeigen. Start und Pause
  sind per Klick auf das Video, `K` oder Steuerleiste möglich.

| Präsentation im Editor | Präsentation im Vorführmodus |
| --- | --- |
| ![Quelltext und Folienvorschau einer Präsentation](docs/awesome-apps/screenshots/3.png) | ![Einzelne Folie im Vorführmodus](docs/awesome-apps/screenshots/4.png) |

### KI-Assistent

Der optionale Assistent hilft beim Umformulieren, Kürzen, Korrigieren,
Übersetzen, Erzeugen von Typst-Elementen und Beheben von Compilerfehlern.
Dateien, Bilder und Screenshots können als Kontext mitgehen; Web-Recherche und
Texterkennung hängen von weiteren Diensten des Servers ab.

Jede Anfrage in der Seitenleiste „Assistent“ erscheint zuerst im Dialog
„Anfrage prüfen“; erst „Senden“ schickt sie ab. Die gesondert beschrifteten Aktionen „Text auslesen“ und
„Recherchieren“ senden Datei beziehungsweise Suchanfrage bereits beim Klick.
Vorschläge werden probehalber kompiliert und als Vorher-Nachher-Ansicht
gezeigt; das Übernehmen ist ein eigener Rückgängig-Schritt.

![KI-Assistent mit Vorher-Nachher-Vorschlag für einen kürzeren, eindeutigen Text](docs/awesome-apps/screenshots/5.png)

Voraussetzung sind `aiUrl` und der Dienst `chat` auf demselben OpenCloud-Server.
Die Anfragen gehen an `<aiUrl>/mistral`; der Dienst leitet sie an Mistral
weiter. Ohne `aiUrl` bleibt der Assistent abgeschaltet.

## Vorlagen

- **„Neu aus Vorlage“** legt Arbeitsanweisungen, Prüfanleitungen und
  Präsentationen mit ausgefülltem Dokumentkopf, eigenem Ordner und `bilder/`
  an. Eine Präsentation beginnt mit Deckblatt und einer Inhaltsfolie.
- Die gemeinsamen Vorlagen liegen im Space unter
  `/vorlagen/arbeitsanweisung.typ` und `/vorlagen/praesentation.typ`. Fehlt
  eine benötigte Vorlage, legt der Editor ihre Startfassung aus
  `examples/vorlagen/` im Space an (mit Schreibrecht); vorhandene Dateien
  überschreibt er nicht. Die Präsentationsvorlage baut auf der
  Arbeitsanweisungsvorlage auf, beide werden daher benötigt.
- **Bausteine** fügt Schritte mit Fotos, Hinweise, Prüftabellen, Listen zum
  Abhaken, Felder und Unterschriften ein. In Präsentationen stehen zusätzlich
  die Folienarten zur Auswahl; eine Kurzhilfe erklärt alle Bausteine.
- **Eigene Musterdokumente:** Jede `.typ`-Datei unter `/vorlagen/muster/` wird
  in „Neu aus Vorlage“ angeboten. Der Editor ersetzt `{{titel}}`,
  `{{nummer}}`, `{{autor}}` und `{{datum}}`, fragt nach dem Titel und sonst nur
  nach den verwendeten weiteren Angaben. Ein Beispiel liegt unter
  [`examples/vorlagen/muster/Besprechungsprotokoll.typ`](examples/vorlagen/muster/Besprechungsprotokoll.typ).
- **Gemeinsamer Vorlagen-Space:** Mit der Einstellung `templateSpace` (Name
  oder ID eines Projekt-Space) liest der Editor `/vorlagen/` einschließlich
  Vorlagen, Musterdokumenten, Logo und Schriften zuerst dort – unabhängig vom
  Space des Dokuments. Was dort fehlt, kommt weiterhin aus dem Dokument-Space;
  die Pfade in den Dokumenten bleiben gleich. Siehe [Konfiguration](#konfiguration).

## Skills

Skills sind Anweisungen für wiederkehrende Aufgaben. Bietet der unter `aiUrl`
konfigurierte Server den Dienst `skills` an, lädt der Assistent beim Öffnen
deren Liste über `GET <aiUrl>/mistral/v1/skills` und bei der Auswahl den Text
über `GET <aiUrl>/mistral/v1/skills/<name>`. Name und Beschreibung erscheinen
in der Auswahl; der Text steht änderbar im Prüfdialog und geht als eigener
Absatz in die Anfrage. Die Auswahl in der Seitenleiste merkt sich der Browser;
eine abweichende Auswahl im Prüfdialog gilt nur für diese Anfrage. „Ohne
Skill“ ist jederzeit möglich.

Mit Skills ersetzen sie die festen Texte für „Dokumentart“ und „Umgang mit den
Dateien“. Bietet der Server keine Skills, ist die Liste leer oder schlägt ihr
Abruf fehl, bleiben diese festen Texte erhalten. Lässt sich nur der Text eines
ausgewählten Skills nicht laden, weist der Dialog darauf hin und die Anfrage
geht ohne ihn. Der Editor führt keine Skill-Werkzeuge aus, sondern übergibt den
Text als Anweisung an das Modell.

**Herkunft:** In diesem Repository liegen der Client dafür, die festen
Ersatztexte in `typst-editor/src/assistant.ts` und Beispiel-Skills für Tests in
`typst-editor/test/harness/mock-gateway.ts`. Produktive Skill-Dateien und ihre
Bereitstellung sind nicht enthalten; Liste und Texte kommen vom konfigurierten
Server beziehungsweise Dienst außerhalb dieses Repositories.

## Installation

### Aus dem Release-Zip

1. Auf der [Release-Seite](https://github.com/protronic/web-app-typst/releases)
   das Zip `typst-editor-<version>.zip` herunterladen und entpacken.
2. Den App-Ordner in das Web-App-Verzeichnis von OpenCloud kopieren. Die
   [Installationsanleitung](https://docs.opencloud.eu/docs/admin/configuration/web-interface/web-applications)
   nennt als Standard `$OC_DATA_DIR/web/assets/apps`. Die
   [Service-Referenz](https://docs.opencloud.eu/services/web/environment-variables)
   führt `WEB_ASSET_APPS_PATH` zum Überschreiben des Pfads und
   `/var/lib/opencloud/web/assets/apps` als Standardwert. Maßgeblich ist die
   Konfiguration der eigenen Instanz.
3. Die Struktur muss anschließend so aussehen (`<apps>` ist das konfigurierte
   Web-App-Verzeichnis):

   ```text
   <apps>/
   └── typst-editor/
       ├── manifest.json
       ├── THIRD-PARTY-LICENSES.txt
       └── … weitere Build-Dateien
   ```

   Die Lizenzdatei gehört zur App und muss mitkopiert werden.

4. OpenCloud neu starten, bei Docker Compose beispielsweise mit
   `docker compose restart`. Danach registriert sich die App für `.typ`-Dateien.

### Konfiguration

Optionale Einstellungen stehen in `$OC_CONFIG_DIR/apps.yaml`; der Schlüssel
entspricht dem App-Ordner:

```yaml
typst-editor:
  config:
    templateSpace: Vorlagen          # Name oder ID eines Projekt-Space
    aiUrl: /llm                      # Mistral-Dienste auf demselben Server
    packageUrl: /typst-packages      # Paketspiegel auf demselben Server
```

- `templateSpace` aktiviert den gemeinsamen Vorlagen-Space wie oben beschrieben.
- `aiUrl` ist die Basisadresse `<aiUrl>/mistral` und muss auf demselben Origin
  wie OpenCloud liegen. Der Server muss die jeweils genutzten Dienste
  bereitstellen; ohne `aiUrl` gibt es keinen Assistenten.
- `packageUrl` setzt einen Spiegel für Pakete aus Typst Universe. Ohne diese
  Einstellung lädt der Editor die Archive direkt von `packages.typst.org`.

**CSP:** Für den Compiler (typst.ts 0.7.0) muss `script-src` zusätzlich
`'unsafe-eval'` erlauben; `'wasm-unsafe-eval'` allein genügt nicht. Die
[Service-Referenz des Proxy](https://docs.opencloud.eu/docs/dev/server/services/proxy/environment-variables)
führt mit `PROXY_CSP_CONFIG_FILE_LOCATION` und
`PROXY_CSP_CONFIG_FILE_OVERRIDE_LOCATION` die CSP-Konfigurationsdateien. Für den
direkten Paketabruf muss die Instanz `https://packages.typst.org/` in
`connect-src` erlauben. Ein Paketspiegel auf demselben Origin über `packageUrl`
benötigt diesen zusätzlichen Eintrag nicht.

### Release von Hand

1. Die Version in `typst-editor/package.json` setzen.
2. Im Verzeichnis `typst-editor/` bauen und prüfen:

   ```sh
   pnpm install
   pnpm run check
   pnpm run release:zip
   ```

   `pnpm run release:zip` benötigt nur Node, nicht das Systemprogramm `zip`, und
   erzeugt aus `dist/web` die Datei `typst-editor/dist/typst-editor-<version>.zip`.
   Das Zip hat genau einen obersten Ordner, `typst-editor/`; er enthält
   `manifest.json`, `THIRD-PARTY-LICENSES.txt` und die übrigen Build-Dateien.
   Vor dem Veröffentlichen prüft ein Mensch die Lizenzdatei auf Vollständigkeit.
3. Auf der Release-Seite ein GitHub-Release mit Tag `v<version>` anlegen und
   das Zip anhängen.
4. Release-Adresse und Datum im Entwurf des Katalogeintrags
   [`docs/awesome-apps/apps-entry.json`](docs/awesome-apps/apps-entry.json)
   eintragen; Hinweise stehen in
   [`docs/awesome-apps/README.md`](docs/awesome-apps/README.md).

## Entwicklung

Die App ist ein eigenes pnpm-Paket. Im Verzeichnis `typst-editor/`:

```sh
pnpm install
pnpm build               # Produktions-Build nach dist/web
pnpm run check           # Build + Typprüfung + Prüfung der Build-Dateien
```

Browser-Tests mit Playwright; Chrome wird über `HARNESS_CHROMIUM` ausgewählt
(im CI gesetzt):

```sh
pnpm exec vite --config vite.harness.config.ts > /tmp/vite.log 2>&1 &
node test/harness/run-harness.mjs     # Smoke-Test der Editor-Oberfläche
node test/harness/run-examples.mjs    # alle Beispiele aus ../examples
kill %1                               # Harness-Server, Port 5301
```

Die Bilder in `docs/awesome-apps/` lassen sich bei laufendem Harness-Server mit
`node test/harness/make-store-images.mjs` neu erzeugen.

Ausführliche Dokumentation steht in [`typst-editor/README.md`](typst-editor/README.md),
die Testdokumente und ihre Vorlagen sind in [`examples/README.md`](examples/README.md)
beschrieben.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Name, Version, Quelle und Lizenztexte der
mitgelieferten Fremdbestandteile stehen in `THIRD-PARTY-LICENSES.txt` im Build und
im Release-Zip; Details zur Erstellung stehen in
[`typst-editor/README.md`](typst-editor/README.md#lizenzen-der-mitgelieferten-bestandteile).

<sub>Die App wird bei protronic entwickelt.</sub>
