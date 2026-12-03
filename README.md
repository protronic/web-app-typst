# Typst für OpenCloud

OpenCloud-Web-Extension für [Typst](https://typst.app/docs)-Dokumente
(`.typ`). Kompiliert wird vollständig im Browser über den
[typst.ts](https://github.com/Myriad-Dreamin/typst.ts)-WASM-Compiler, ohne
Server und ohne CDN.

| Verzeichnis | App | Inhalt |
|---|---|---|
| [`typst-editor/`](typst-editor/README.md) | `typst-editor` | Quelltext-Editor (CodeMirror) mit Live-Vorschau, Wiki-Lesemodus und PDF-Export; Standard-App für `.typ` |

Die App ist ein eigenes pnpm-Paket mit eigenem Lockfile und baut nach
`dist/web`.

Der frühere WYSIWYG-Editor (`typst-wysiwyg/`, eingebettete Kopie von
[ortic/typst-wysiwyg](https://github.com/ortic/typst-wysiwyg)) wurde entfernt;
er steht weiter in der git-Historie.

## Entwicklung

```sh
cd typst-editor
pnpm install
pnpm build               # Produktions-Build nach dist/web
pnpm run check           # Build + Typprüfung
```

Smoke-Tests im Browser (Playwright), im App-Verzeichnis:

```sh
pnpm exec vite --config vite.harness.config.ts   # Port 5301
node test/harness/run-harness.mjs
```

## Beispiele

[`examples/`](examples/README.md) enthält Dokumente, gegen die der Typst-Editor
getestet wird: zwei Arbeitsanweisungen mit Fotos im Ordner `bilder/` (Montage
einer Steuerung mit Klemmarbeiten, Prüfanleitung mit Prüfprotokoll), die
gemeinsame Vorlage dazu, eine Präsentation aus der Folienvorlage und eine Petition als Fließtext-Dokument. Der Test
dazu läuft im `typst-editor`:

```sh
node test/harness/run-examples.mjs
```

## Einsatz

Gebaut und ausgerollt wird die App im Repository
[protronic/opencloud-compose](https://github.com/protronic/opencloud-compose),
das dieses Repository als Submodul `web-app-submodules/web-app-typst` einbindet
(`build-web-extensions.sh typst-editor`). Dort legt die
Variable `OC_WEB_APPS` fest, welche Apps ein Server bekommt.

Die Historie bis November 2026 stammt aus opencloud-compose, wo die Apps
zuvor direkt lagen.

## Lizenz

MIT, siehe [LICENSE](LICENSE).
