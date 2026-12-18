# Typst-Sprachserver (Tinymist): Herkunft des WASM-Builds

Ergebnis der Klärung aus Issue #40 (erster Schritt von #8), Stand 9. Dezember 2026.
Am 18. Dezember 2026 wurde der Empfehlung aus #41 gefolgt. Seit #42 ist der
Sprachserver eingebunden (`typst-editor/src/lsp/`, Beschreibung in
`typst-editor/README.md`).

## Empfehlung

**Den offiziellen Web-Build aus dem GitHub-Release von Tinymist nehmen, Version
v0.14.20, Datei `tinymist-web.tar.gz`.** Nicht selbst bauen, nicht `shiki-tinymist`.

- Tinymist veröffentlicht zu jedem Release seit mindestens v0.13.24 einen Web-Build als
  eigene Datei: `tinymist-web.tar.gz` (ein mit `npm pack` erzeugtes Paket `tinymist-web`
  mit `pkg/tinymist.js` und `pkg/tinymist_bg.wasm`) und `tinymist-web.vsix` (dieselbe
  WASM-Datei in der VS-Code-Erweiterung für das Web). Der Recherchestand im Issue hatte
  die Datei übersehen.
- v0.14.20 ist das letzte Release, das gegen Typst 0.14.2 gebaut ist, also gegen dieselbe
  Typst-Version wie unser typst.ts 0.7.0. Das aktuelle v0.15.14 gehört zu Typst 0.15.1.
- Der Build läuft im Versuch (siehe unten): `initialize`, Vervollständigung, Hover und
  Diagnosen kommen im Web Worker an.
- Die Datei kommt als gewöhnliche pnpm-Abhängigkeit mit Prüfsumme im Lockfile in den
  Build; in opencloud-compose ändert sich am Bauen nichts.

## Passt die Typst-Version?

| Baustein | Version | Typst | Quelle |
|---|---|---|---|
| typst.ts (unser Compiler) | 0.7.0 (npm `latest`) | 0.14.2 | `Cargo.toml` bei Tag `v0.7.0` in Myriad-Dreamin/typst.ts |
| typst.ts Vorabversion | 0.8.0-rc4 (npm `rc`) | nicht geprüft; Tinymist 0.15.14 nutzt `reflexo-typst` 0.8.0-rc3 mit Typst 0.15.1 | npm, `Cargo.toml` von Tinymist |
| Tinymist v0.14.0 bis v0.14.4 | | 0.14.0 | `Cargo.toml` je Tag |
| Tinymist v0.14.6 bis v0.14.20 | | **0.14.2** | `Cargo.toml` je Tag |
| Tinymist v0.14.25 (Vorabversion), v0.15.0 | | 0.15.0 | `Cargo.toml` je Tag |
| Tinymist v0.15.14 (neuestes Release, 4.12.2026) | | 0.15.1 | `Cargo.toml` bei Tag |

Passend sind also v0.14.6 bis v0.14.20; empfohlen ist das neueste davon, v0.14.20 vom
15.6.2026 (Commit `1ecbb26`). Tinymist baut gegen einen eigenen Typst-Fork
(`Myriad-Dreamin/typst`, Tag `tinymist/v0.14.6-rc2`), der zusätzliche Funktionen für die
Analyse exportiert; die Sprache und die Standardbibliothek sind die von Typst 0.14.2.

Auch v0.15.14 läuft im Versuch. Der Sprachserver kompiliert unabhängig vom Compiler der
Vorschau; eine neuere Version würde aber Funktionen vorschlagen und Fehler melden, die
zur Vorschau und zum PDF nicht passen. Deshalb gilt: Tinymist wird zusammen mit typst.ts
angehoben. Sobald typst.ts 0.8.0 (Typst 0.15) als `latest` erscheint, beide gemeinsam
aktualisieren.

## Verglichene Möglichkeiten

| | Offizieller Web-Build (empfohlen) | `shiki-tinymist@0.1.0` (Weg des Vorbilds) | npm `tinymist-web` | Selbst bauen |
|---|---|---|---|---|
| Herkunft | GitHub-Release von Myriad-Dreamin/tinymist, gebaut im CI des Projekts (`build-vscode-others.yml`, wasm-pack 0.13.1) | npm-Paket eines Dritten (hongjr03/shiki-tinymist) für Syntaxhervorhebung, mit eigenem wasm-pack-Build im Ordner `dist/tinymist/` | npm | Quelltext bei einem Tag |
| Version | v0.14.20 (jedes Release verfügbar) | Tinymist 0.14.18, eine einzige Paketversion vom 10.6.2026 | 0.12.18 vom 9.1.2025, einzige Version, veraltet | frei wählbar |
| Typst | 0.14.2 | 0.14.2 | zu alt | frei |
| Lizenz | Apache-2.0 | Paket MIT, enthaltenes Tinymist Apache-2.0 | Apache-2.0 | Apache-2.0 |
| WASM roh / gzip | 30,9 MB / 11,9 MB | 36,0 MB / 12,8 MB | – | 37,8 MB vor wasm-bindgen und wasm-opt |
| Pflege | folgt jedem Tinymist-Release | ungewiss, Nebenprodukt eines anderen Pakets | eingeschlafen | bei uns |
| Aufwand im Build | `pnpm install` | `pnpm install`, zieht `@shikijs/core` mit | – | Rust 1.91, Ziel `wasm32-unknown-unknown`, wasm-pack |

Zum Vergleich: v0.15.14 hat 32,5 MB roh und 12,4 MB gzip.

Das Vorbild Gakusyun/typst-online-editor (Commit `b8a7f3f`, `src/lib/lsp/tinymist.ts`)
lädt `tinymist.js` und `tinymist_bg.wasm` zur Laufzeit von einem CDN aus
`shiki-tinymist@0.1.0`. Das scheidet für uns schon wegen der CSP aus; die Brücke im
Worker (`tinymist.worker.ts`) bleibt als Vorlage brauchbar, weil der offizielle Build
dieselbe Schnittstelle hat (`TinymistLanguageServer` mit `on_request`,
`on_notification`, `on_response`, `on_event`).

### Selbst bauen: gemessen

Probeweise hier im CI-Runner gebaut (4 Kerne, 16 GB, Rust 1.91.1, Tag `v0.14.20`):

```sh
rustup target add wasm32-unknown-unknown
cargo build --release --target wasm32-unknown-unknown -p tinymist --lib \
  --no-default-features --features web,no-content-hint
```

- Bauzeit 6 min 57 s ohne Cache (nebenher liefen zeitweise die Browser-Tests), bis
  2,8 GB Arbeitsspeicher, 1,2 GB im Ordner `target/`, 1,3 GB heruntergeladene Crates.
- Dazu kämen wasm-bindgen und wasm-opt (zusammen `wasm-pack build --target web`, so baut
  es das Projekt selbst); nicht gemessen, vermutlich wenige Minuten.
- Gebaut würde entweder hier (eigener Workflow, Ergebnis als Release-Datei) oder im
  Skript `build-web-extensions.sh` in opencloud-compose; dort bräuchte der Build-Container
  dann eine Rust-Toolchain und bei jedem Lauf ohne Cache rund zehn Minuten mehr.

Der Eigenbau lohnt sich erst, wenn wir am Build etwas ändern müssen, etwa eine
mathematische Schrift einbetten (siehe Einschränkungen). Das Ergebnis wäre sonst dasselbe
wie die offizielle Datei.

## Kleinstversuch

Dateien unter `typst-editor/test/harness/`, nicht Teil der App und nicht Teil der
regulären Browser-Tests:

- `run-sprachserver.mjs`: lädt `tinymist-web.tar.gz` von v0.14.20 ins Temp-Verzeichnis
  (nie in den Checkout), prüft die SHA-256-Summe
  (`354a5f7f…238323`), startet Chrome über Playwright und liefert Seite, Worker und Build
  selbst aus; ein Dev-Server ist nicht nötig.
- `sprachserver.html`: Seite mit einem kleinen JSON-RPC-Client.
- `sprachserver.worker.js`: Modul-Worker, der die WASM-Datei lädt und die Nachrichten
  zwischen Seite und `TinymistLanguageServer` vermittelt.

Nachstellen (im Verzeichnis `typst-editor/`, braucht beim ersten Lauf Zugriff auf
github.com):

```sh
node test/harness/run-sprachserver.mjs
# anderen Build prüfen, z. B. ein entpacktes tinymist-web.tar.gz von v0.15.14:
node test/harness/run-sprachserver.mjs --pkg /pfad/zu/package/pkg
```

Das Testdokument hat eine eigene Funktion `schritt`, ein Foto, eine unbekannte Variable,
eine Formel und ein angefangenes `#sch`.

Ergebnis mit v0.14.20 (Chrome im CI-Runner, mehrere Läufe; die langsameren liefen neben dem Probe-Build):

| Schritt | Ergebnis | Zeit |
|---|---|---|
| WASM-Datei holen (lokal ausgeliefert, ohne Netz) | 30,9 MB | 0,8 bis 1,9 s |
| WASM instanziieren | | 0,07 bis 0,19 s |
| Server anlegen | Version `0.14.20` | unter 10 ms |
| `initialize` | 24 Fähigkeiten, darunter Vervollständigung und Hover | 20 bis 70 ms |
| `textDocument/completion` bei `#sch` | Vorschlag `schritt` | 0,15 bis 0,4 s (erste Anfrage, enthält die erste Analyse) |
| `textDocument/hover` auf `schritt` | Signatur `let schritt(nr: int, body: content …)` mit Parametern | 8 bis 15 ms |
| Diagnosen, ganzes Dokument | `failed to load file` am `#image(…)` | |
| Diagnosen ohne das Foto | `unknown variable: unbekannt` (richtig) | |
| Diagnosen ohne Foto und ohne Fehler | `no font could be found` an der Formel (falsch) | |

Die Ladezeit im Betrieb bestimmt die Übertragung: 11,9 MB mit gzip, 30,9 MB ohne. Die
Zeit über das Netz ist hier nicht gemessen. Mit v0.15.14 und mit dem Build aus
`shiki-tinymist` verläuft der Versuch gleich, einschließlich beider falscher Meldungen.

## Wie kommt die Datei in die Auslieferung?

Vorschlag für 4.5:

1. In `typst-editor/package.json` als Abhängigkeit mit fester Adresse:
   `"tinymist-web": "https://github.com/Myriad-Dreamin/tinymist/releases/download/v0.14.20/tinymist-web.tar.gz"`.
   Außerhalb des Checkouts ausprobiert: pnpm 10 installiert das Archiv als Paket
   `tinymist-web@0.14.20` und schreibt die Prüfsumme (`integrity: sha512-…`) ins Lockfile.
   Eine ausgetauschte Datei fiele damit beim Installieren auf.
2. Der Worker importiert `tinymist-web/pkg/tinymist.js` und übergibt die Adresse von
   `tinymist_bg.wasm` (`?url`); Vite legt die Datei wie heute
   `typst_ts_web_compiler_bg-….wasm` (28,3 MB) mit Hash im Namen nach `dist/web/assets/`.
   Nichts wird zur Laufzeit von fremden Servern geladen.
3. Der Worker wird erst gestartet, wenn ein Dokument geöffnet ist, und die WASM-Datei
   erst dann geladen. Vorschau und Export hängen nicht davon ab.
4. Dazu kommt `@codemirror/lsp-client` 6.3.1 (MIT) als Client im Editor
   (eingebunden in #42: 6.3.2).
5. Apache-2.0 verlangt, den Lizenztext mitzugeben; ein Hinweis auf Tinymist und die
   Lizenz gehört in die README der App.

Folgen:

- **Größe:** `dist/` wächst von 41 MB auf rund 72 MB. Wer den Editor öffnet, lädt einmalig
  zusätzlich 11,9 MB (gzip); danach liegt die Datei wegen des Hashs im Namen im Cache des
  Browsers.
- **Bauzeit:** praktisch unverändert; `pnpm install` lädt einmal 12 MB mehr.
- **opencloud-compose:** kein neues Werkzeug im Build, keine Änderung an der CSP (Worker
  und WASM kommen von der Adresse der App wie der Compiler). Der Build braucht Zugriff auf
  `github.com` für das Archiv, zusätzlich zur npm-Registry. Zu prüfen ist dort, ob `.wasm`
  komprimiert ausgeliefert wird. Das Skript `build-web-extensions.sh` konnte ich in diesem
  Lauf nicht einsehen (kein Lesezugriff auf das Repository); die Aussagen dazu sind
  Annahmen aus `CLAUDE.md`.

## Bekannte Einschränkungen

- **Falsche Meldung zu Formeln:** Die Analyse im Browser hat keine mathematische Schrift;
  jedes Dokument mit einer Formel bekommt den Fehler `no font could be found`. Das Vorbild
  filtert genau diese Meldung aus den Diagnosen heraus. Ob sich dem Server Schriften
  mitgeben lassen, ist offen: der Web-Einstieg (`crates/tinymist/src/web.rs`) nimmt keine
  Schriftdaten entgegen. Ein Eigenbau mit eingebetteter Schrift wäre der andere Weg.
- **Falsche Meldung zu Bildern:** Der Server sieht nur, was ihm der Client gibt. Für
  `#image("bilder/…")` meldet er `failed to load file`, und weil Typst beim ersten Fehler
  abbricht, verdeckt das alle weiteren Diagnosen. Für Arbeitsanweisungen mit Fotos ist das
  der wichtigste Punkt für 4.5. Das Vorbild gibt Textdateien als geöffnete Dokumente mit
  und unterdrückt die Meldung für vorhandene Binärdateien. Der Server kennt außerdem die
  Anfrage `tinymist/fsChange`, mit der ein Client Dateiinhalte liefert; ob darüber Bilder
  ankommen, ist nicht ausprobiert.
- **Vorlagen und Pakete:** Importierte Dateien aus dem Space (`vorlagen/…`) und Pakete aus
  Typst Universe muss der Client ebenfalls liefern (`resolveFn` für Pakete; bei uns über
  den Paket-Spiegel `packageUrl`, nicht über `packages.typst.org`).
- **Aufrufe aus den eigenen Rückrufen:** Der Server darf nicht aus `sendRequest` oder
  `sendEvent` heraus wieder aufgerufen werden (Absturz im WASM). Antworten und Ereignisse
  werden im Versuch wie im Vorbild verzögert verarbeitet.
- **Speicher:** Ein zweites großes WASM-Modul neben dem Compiler, je geöffnetem Editor.
  Der Verbrauch im Browser ist nicht gemessen.
- **Prüfsummen:** Die Datei `sha256.sum` des Releases führt die Web-Dateien nicht auf; die
  Prüfsumme im Versuch und später im Lockfile stammt aus unserem eigenen Download (sie
  stimmt mit dem von GitHub angezeigten Digest der Datei überein).
- **Meldungen auf Englisch:** Diagnosen und Hover-Texte kommen englisch vom Server.

## Offene Fragen

1. Einverstanden mit dem offiziellen Build v0.14.20 als pnpm-Abhängigkeit über die
   Release-Adresse? Die Alternative wäre, das Archiv in ein eigenes Release oder eine
   eigene Registry zu spiegeln, damit der Build nicht von github.com abhängt.
2. Sind rund 31 MB mehr in der Auslieferung und 12 MB mehr beim ersten Öffnen vertretbar,
   auch für Handys? Soll der Sprachserver abschaltbar sein (Einstellung in `apps.yaml`)?
3. Formeln: Reicht es für den Anfang, die falsche Schriftmeldung auszufiltern, oder soll
   4.5 gleich klären, wie die Analyse eine mathematische Schrift bekommt?
4. Umfang von 4.5: nur Diagnosen, Vervollständigung und Hover, oder auch Springen zur
   Definition, Umbenennen und Formatieren über den Server?
5. Liefert der Server in opencloud-compose `.wasm` komprimiert aus?

## Messwerte vor und nach #8

Gemessen am **18.12.2026** auf dem CI-Runner (Linux, Node 22.24.0, pnpm 10.33.3,
Chrome **159.0.8154.58** über `HARNESS_CHROMIUM`). „Vor #8“ ist Commit `cb7b262`,
„nach #8“ der Stand 4.6 mit Commit `c2364b3`. Beide Stände wurden in getrennten
Kopien mit `pnpm install --frozen-lockfile` und `pnpm run check` gebaut und
typgeprüft.

### Auslieferungsgröße

Grundlage ist `dist/web` nach dem Build. MiB bedeutet 1024² Bytes. JavaScript
umfasst hier `.js` und `.mjs`, weil der Build die Hauptdateien als `.mjs` ablegt.
gzip ist die Summe der einzeln mit `node:zlib` in der Standardstufe komprimierten
Dateien, nicht die Kompression eines zusammengesetzten Stroms.

| Stand | dist gesamt | Dateien | JavaScript roh / gzip (MiB) | WASM roh / gzip (MiB) | Tinymist (`tinymist*`) roh / gzip (MiB) |
|---|---:|---:|---:|---:|---:|
| vor #8 (`cb7b262`) | 40,69 MiB (42.662.083 B) | 59 | 1,07 / 0,33 | 27,94 / 10,70 | entfällt |
| nach #8, Stand 4.6 (`c2364b3`) | 70,24 MiB (73.652.610 B) | 61 | 1,15 / 0,35 | 57,41 / 22,11 | 29,49 / 11,42 |
| **nach 4.7** | 70,25 MiB (73.663.769 B) | 61 | 1,16 / 0,36 | 57,41 / 22,11 | 29,49 / 11,42 |

Tinymist besteht im Stand nach #8 aus der Worker-JavaScript-Datei und
`tinymist_bg-….wasm`. Die JavaScript- und WASM-Spalten enthalten Tinymist bereits;
die eigene Tinymist-Spalte weist es zusätzlich gesondert aus.

### Ladezeit im Harness

Pro Stand gab es einen ungezählten Warm-up-Lauf (Vite und Browserprozess) und fünf
gemessene Läufe. Jeder Lauf benutzt einen frischen Browser-Kontext mit
deaktiviertem Cache. Alle Zeitzellen zeigen den **Median in ms (Spanne von Minimum
bis Maximum)**. Editor und Sprachserver werden ab dem Klick auf „Bearbeiten“
gemessen; `ready` kommt aus `data-language-server` an `.typst-editor`. Die
Byte-Werte sind Response-Nutzdaten (`Content-Length`, sonst Body) ohne HTTP-Header,
einschließlich Worker-Anfragen; summiert wird nach 500 ms Netzwerkruhe. Der
Tinymist-Anteil wird über die URL bestimmt.

| Stand | erste Vorschau (`.typst-preview svg`) | Editor (`.cm-content`) | Sprachserver `ready` | Nutzdaten gesamt | davon Tinymist |
|---|---:|---:|---:|---:|---:|
| vor #8 (`cb7b262`) | 1027,7 (916,0–1074,5) | 52,6 (42,3–57,7) | entfällt (Attribut fehlt) | 42,89 MiB | 0 MiB (0 %) |
| nach #8, Stand 4.6 (`c2364b3`) | 960,5 (911,5–1031,2) | 64,6 (55,4–72,6) | 267,6 (224,8–282,0) | 72,97 MiB | 29,59 MiB (40,5 %) |
| **nach 4.7** | 928,0 (901,0–969,3) | 66,1 (64,8–76,6) | 227,7 (224,7–284,7) | 73,06 MiB | 29,60 MiB (40,5 %) |

**Einordnung:** Der Harness-Dev-Server liefert lokal ohne Netzstrecke und ohne
gzip. Die Zeiten messen deshalb nicht die Übertragung über das echte Netz; die
Byte-Werte sind unkomprimierte Nutzdaten des Dev-Servers und wegen dessen einzeln
ausgelieferter Module nicht mit `dist/web` gleichzusetzen. Für die Auslieferung ist
zusätzlich die gzip-Spalte oben maßgeblich. Die Messungen für die beiden
Vergleichskopien liefen neben der parallelen Arbeit an 4.7, daher sind besonders
deren Zeit-Spannen nur als Größenordnung zu lesen. Der Stand **nach 4.7** wurde am
**18.12.2026** im Checkout mit dem fertigen Stand 4.7 in derselben Umgebung und
mit demselben Befehl gemessen (ein Warm-up, fünf Läufe). 4.7 ändert Größe und
Ladezeit praktisch nicht (rund 11 kB mehr in `dist/`); die Unterschiede der Zeiten
liegen innerhalb der Streuung. Für die erste Vorschau wird Tinymist nicht geladen; der
Sprachserver startet erst beim Bearbeiten. Mit `--lsp-off` setzt das Skript
`?lsp=0`; vor #8 bleibt die Sprachserver-Zeit `entfällt`.

Nachstellen im Verzeichnis `typst-editor/` (für den fertigen 4.7-Stand auf Port
5301; der Server bleibt im ersten Terminal laufen):

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm exec vite --config vite.harness.config.ts --port 5301 --strictPort
```

Im zweiten Terminal, ebenfalls in `typst-editor/`:

```sh
node test/harness/measure-load.mjs --dist dist/web --url http://localhost:5301 --runs 5 --warmup 1
```

Für die beiden Vergleichskopien wurden stattdessen die Ports 5311 (vor #8) und
5312 (nach #8) mit entsprechend angepasstem `--url` verwendet.

## Nachgeschlagen

- Myriad-Dreamin/tinymist: Release-Liste und Dateien (GitHub-API), Tag `v0.15.14`
  (`6675f02`) und Tag `v0.14.20` (`1ecbb26`): `Cargo.toml`, `crates/tinymist/src/web.rs`,
  `crates/tinymist/package.json`, `.github/workflows/build-vscode-others.yml`;
  `Cargo.toml` der Tags v0.14.0 bis v0.15.0.
- Myriad-Dreamin/typst.ts: `Cargo.toml` bei Tag `v0.7.0`; npm-Tags von
  `@myriaddreamin/typst.ts`.
- Gakusyun/typst-online-editor, Commit `b8a7f3f`: `src/lib/lsp/`, `AGENTS.md`, `README.md`.
- npm: `tinymist-web`, `shiki-tinymist@0.1.0` (Archiv entpackt), `@codemirror/lsp-client`.

## Stand 4.7

**Dateien und Pakete.** Die Brücke in `src/lsp/files.ts` und
`tinymist.worker.ts` verwendet `delegateFsRequests: true`. Der Server schickt
`tinymist/fs/watch`; die Hauptseite beantwortet die Anfragen aus den bereits
vorhandenen Caches und der Worker reicht die Bytes als base64-codierte
`tinymist/fsChange`-Inserts weiter (`removes` und `isSync` einschließlich).
`ProjectFiles.read` dedupliziert gleichzeitige Lesezugriffe und legt dieselben
Shadow-Dateien wie der Compiler an. `RequestRecorder.packageFile` und
`packageSnapshot` lesen die entpackten Paketdateien, ohne einen weiteren
Compiler-Request auszulösen. Fehlt ein Paket noch, wartet die Brücke auf einen
normalen Compiler-Lauf; es gibt keinen zweiten Download. `resolveFn` liefert für
`@preview` den typst.ts-Pfad `/@memory/fetch/packages/...`. Space-Dateien,
Bilder, `/vorlagen` (auch über `routeTemplateSpace`), Provide/Forget/Refresh/
Clear und Dokumentwechsel werden so weitergereicht. Ein Browser-Versuch mit einem
SVG wurde erfolgreich kompiliert; die frühere Bildanalyse-Meldung `failed to
load file` entfällt damit.

**URI-Abbildung.** `file:///` ist bei Tinymist ein Sentinel für ein unbenanntes
Dokument, und die WASM-Funktion `url_to_file_path` dekodiert Prozentzeichen nicht.
Space-Dateien verwenden deshalb ein festes virtuelles Wurzelpräfix im
`untitled:`-Schema; dieses Schema dekodiert die Segmente dagegen. Die Brücke
bildet es auf die echten Space-Pfade ab und antwortet auf rohe Watch-URIs mit
kanonisch prozentkodierten URIs. Dadurch funktionieren auch Leerzeichen und `#`
in Dateinamen. Paketdateien bleiben bei den `file:`-Pfaden von typst.ts. Bei
Definitionszielen in anderen Space-Dateien wird die vorhandene Wiki-Navigation
verwendet; ohne Router oder bei `#`/`?` im echten Dateinamen steht ein deutscher
Hinweis mit Datei und Zeile. Paket- und Standardbibliotheksziele werden nur
gemeldet.

**Definition und Formatierung.** Aktiviert sind zusätzlich `definition` und
`formatting`; Rename, References und Diagnosen bleiben wie in 4.6 unverwendet.
F12 und Strg/Cmd+Klick nutzen `textDocument/definition`. „Dokument formatieren“
ist über Shift+Alt+F und einen Toolbar-Knopf erreichbar. `formatterMode` steht
explizit auf `typstyle` (in v0.14.20 ist das auch der Default, nicht `disable`).
Die Minimal-Edits werden in einer normalen `view.dispatch`-Transaktion mit
`isolateHistory` beziehungsweise Yjs-Isolierung angewendet; ein Undo genügt.
Ohne bereiten Server ist der Knopf deaktiviert beziehungsweise im Lesemodus
nicht vorhanden.

**Offen: Schriften.** Der offizielle Web-Build hat keinen Font-Callback in
`TinymistLanguageServer` (`crates/tinymist/src/web.rs:35-58`; die vier
JS-Callbacks stehen in `crates/sync-lsp/src/server.rs:291-303`). Der
`BrowserFontSearcher.resolve_opts` verarbeitet nur `with_embedded_fonts` und
ignoriert `font_paths` (`crates/tinymist-world/src/font/web/mod.rs:408-419`).
Ein Browser-Versuch mit `fontPaths` und NewCMMath per `fsChange` lieferte
weiterhin `no font could be found`. Eigene/mathematische Schriften können daher
nicht sauber an die Analyse übergeben werden; Compiler, Vorschau und PDF sind
unberührt und Server-Diagnosen bleiben verworfen. Keine Umbauten oder eigenen
WASM-Builds dafür in 4.7.

**Nachgeschlagen für 4.7** (Tinymist-Commit
`1ecbb264e517594dcf66b5e1d6cd77310f9c2656`, Tag v0.14.20):
- `crates/tinymist/src/input.rs:128-161,344-389` (`fsChange`),
  `crates/tinymist/src/input/watch.rs:112-134` (`fs/watch`),
  `crates/tinymist/src/config.rs:380-389,981-992` (Optionen/Formatter),
  `crates/tinymist-package/src/registry/browser.rs:90-117` und
  `crates/tinymist-project/src/lsp.rs:323-333` (`resolveFn`/`JsRegistry`).
- `crates/tinymist-query/src/lsp_typst_boundary.rs:50-108` (URI-Konvertierung),
  `crates/tinymist/src/web.rs` und die oben genannten Font-Quellen.
  URLs: <https://github.com/Myriad-Dreamin/tinymist/tree/1ecbb264e517594dcf66b5e1d6cd77310f9c2656>.
- `@codemirror/lsp-client` 6.3.2, lokale Quellen `src/definition.ts`,
  `src/formatting.ts`, `src/client.ts` und `src/workspace.ts`; Paket:
  <https://www.npmjs.com/package/@codemirror/lsp-client/v/6.3.2>.

Die Browser-Tests in `test/harness/lsp-checks.mjs` decken Importnamen, lokale
und dateiübergreifende Definitionen, Vorlage/Paket, Formatieren mit einem Undo
(auch Yjs), deaktivierten Server und die Lesezählung ab. `pnpm run check`,
`run-harness.mjs` und `run-examples.mjs` waren nach diesem Stand grün. Die
Messwerte stehen ausschließlich im oben stehenden Abschnitt „Messwerte vor und
nach #8“.
