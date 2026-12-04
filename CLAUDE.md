# Hinweise für Claude

## Projekt
OpenCloud-Web-Extensions für [Typst](https://typst.app/docs)-Dokumente (`.typ`). Kompiliert
wird vollständig im Browser über den typst.ts-WASM-Compiler, ohne Server und ohne CDN.

- `typst-editor/`: Quelltext-Editor (CodeMirror) mit Live-Vorschau, Wiki-Lesemodus und
  PDF-Export. Fast die ganze Oberfläche steckt in `src/App.vue`; Dateizugriffe auf den
  Space in `src/projectFiles.ts`; Vorlage, neues Dokument und Bausteine für
  Arbeitsanweisungen in `src/template.ts`; Vorlagen aus einem eigenen Space
  (Einstellung `templateSpace`) in `src/templateSpace.ts`.
- `examples/`: Testdokumente; der Ordner steht für einen OpenCloud-Space. Bilder liegen
  in `bilder/` neben dem Dokument (siehe `examples/README.md`).
- Projektplan und Arbeitspakete: Issue #1 (Milestone „Typst-Editor 2.0“). Die
  Abschnitte „Rahmen“ und „Nicht im Umfang“ dort gelten für jedes Paket.

## Rahmen
- Zielplattform: OpenCloud 9.2 (Web 8.3.0, Extension-SDK 8.3.0).
- Alles wird mit der App ausgeliefert: kein Nachladen von CDNs oder fremden Servern (CSP).
  Neue Abhängigkeiten nur, wenn das Issue sie verlangt oder sie dafür nötig sind; im PR
  begründen.
- Kein WYSIWYG-Ausbau, keine eigene Typst-Plattform neben OpenCloud, keine Kommentare,
  kein Änderungsmodus, kein Versionsvergleich (macht OpenCloud).
- Code und Kommentare englisch wie der Bestand, Oberflächentexte deutsch.

## Befehle (jeweils im App-Verzeichnis, z. B. `typst-editor/`)
- Abhängigkeiten: `pnpm install` (eigenes Lockfile pro App, im CI schon installiert)
- Build und Typprüfung: `pnpm run check`
- Browser-Tests (Playwright, Chrome aus `HARNESS_CHROMIUM`, im CI gesetzt):
  ```sh
  pnpm exec vite --config vite.harness.config.ts > /tmp/vite.log 2>&1 &   # Port 5301
  node test/harness/run-harness.mjs     # Smoke-Test der Editor-Oberfläche
  node test/harness/run-examples.mjs    # alle Beispiele aus ../examples
  kill %1
  ```
- Jedes Arbeitspaket erweitert die Browser-Tests für sein Verhalten; beide Läufe müssen
  grün bleiben. Ändert sich die erwartete Seitenzahl oder Dateiliste eines Beispiels
  bewusst, die Erwartung in `test/harness/run-examples.mjs` anpassen und im PR begründen.

## Einsatz
Gebaut und ausgerollt wird in protronic/opencloud-compose (Submodul
`web-app-submodules/web-app-typst`, Skript `build-web-extensions.sh`). Änderungen, die
dort nötig sind (Build-Liste, Compose-Module, CSP, Submodul-Stand), gehören in ein Issue
dort; im PR hier aufschreiben, was dort zu tun ist.

## Arbeiten über GitHub (AI Coding Agent: Labels `ai:claude`, `ai:claude-opus`, `ai:mistral`, `ai:mistral-large` bzw. Kommentar `@…`)
- Antworte in Issues und PRs auf Deutsch.
- Ein Lauf bearbeitet genau das Issue mit dem Label, nicht den ganzen Plan aus #1.
- Größere Aufträge in unabhängige Teilaufgaben zerlegen und diese parallel an Subagenten geben
  (`worker`, und wo vorhanden `worker-fast` für einfache Teile; verschiedene Dateien pro Worker);
  kleine Aufträge direkt erledigen. `src/App.vue` darf nur ein Worker gleichzeitig ändern.
- Nicht selbst committen oder pushen: Das übernimmt der Workflow `ai-agent.yml`
  (Branch `ai/issue-…` plus Pull Request bzw. Commit auf den PR-Branch); gemergt wird
  nach Review durch einen Menschen.
- Ist eine Anforderung unklar, ändere nichts und formuliere die Rückfragen in deiner
  Zusammenfassung, statt zu raten.
- Vor der Zusammenfassung `pnpm run check` und beide Browser-Tests ausführen und das
  Ergebnis nennen. Im PR auflisten, was nach dem Deployment im Browser in OpenCloud zu
  prüfen ist.
- Keine Änderungen an `.github/`, außer das Issue verlangt es ausdrücklich.
