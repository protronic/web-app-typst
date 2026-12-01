# Typst für OpenCloud

Zwei OpenCloud-Web-Extensions für [Typst](https://typst.app/docs)-Dokumente
(`.typ`). Beide kompilieren vollständig im Browser über den
[typst.ts](https://github.com/Myriad-Dreamin/typst.ts)-WASM-Compiler, ohne
Server und ohne CDN.

| Verzeichnis | App | Inhalt |
|---|---|---|
| [`typst-editor/`](typst-editor/README.md) | `typst-editor` | Quelltext-Editor (CodeMirror) mit Live-Vorschau, Wiki-Lesemodus und PDF-Export; Standard-App für `.typ` |
| [`typst-wysiwyg/`](typst-wysiwyg/app/UPSTREAM.md) | `typst-wysiwyg` | Block-basierter WYSIWYG-Editor, eingebettete Kopie von [ortic/typst-wysiwyg](https://github.com/ortic/typst-wysiwyg) |

Die beiden Apps verweisen aufeinander: Der Typst-Editor öffnet ein Dokument
per Knopf im WYSIWYG-Editor und umgekehrt („Quelltext“).

Jede App ist ein eigenes pnpm-Paket mit eigenem Lockfile und baut nach
`dist/web`.

## Entwicklung

```sh
cd typst-editor          # bzw. typst-wysiwyg
pnpm install
pnpm build               # Produktions-Build nach dist/web
pnpm run check           # Build + Typprüfung
```

Smoke-Tests im Browser (Playwright), jeweils im App-Verzeichnis:

```sh
pnpm exec vite --config vite.harness.config.ts   # typst-editor: Port 5301, typst-wysiwyg: Port 5302
node test/harness/run-harness.mjs
```

## Beispiele

[`examples/`](examples/README.md) enthält Dokumente, gegen die der Typst-Editor
getestet wird: zwei Arbeitsanweisungen mit Fotos im Ordner `bilder/` (Montage
einer Steuerung mit Klemmarbeiten, Prüfanleitung mit Prüfprotokoll), die
gemeinsame Vorlage dazu und eine Petition als Fließtext-Dokument. Der Test
dazu läuft im `typst-editor`:

```sh
node test/harness/run-examples.mjs
```

## Einsatz

Gebaut und ausgerollt werden die Apps im Repository
[protronic/opencloud-compose](https://github.com/protronic/opencloud-compose),
das dieses Repository als Submodul `web-app-submodules/web-app-typst` einbindet
(`build-web-extensions.sh typst-editor typst-wysiwyg`). Dort legt die
Variable `OC_WEB_APPS` fest, welche Apps ein Server bekommt.

Die Historie bis November 2026 stammt aus opencloud-compose, wo beide Apps
zuvor direkt lagen.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Für die eingebettete Kopie von
ortic/typst-wysiwyg gilt deren Lizenz in `typst-wysiwyg/app/LICENSE`.
