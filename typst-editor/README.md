# Typst Editor für OpenCloud

Eine OpenCloud-Web-Extension, die [Typst](https://typst.app/docs)-Dokumente
(`.typ`) direkt im Browser bearbeitet: CodeMirror-Editor links, live
kompilierte Vorschau rechts. Die Kompilierung läuft vollständig im Browser
über den [typst.ts](https://github.com/Myriad-Dreamin/typst.ts)-WASM-Compiler
— es wird kein Server und kein CDN benötigt.

- Registriert sich für `.typ`-Dateien (Standard-App, inkl. „Neu"-Menü)
- Live-Vorschau mit Fehleranzeige: Datei, Zeile und Spalte; Fehler im offenen
  Dokument werden direkt im Quelltext markiert (Diagnosen des Typst-Compilers)
- Typst-Syntaxhervorhebung, Vervollständigung für Typst-Funktionen und
  -Symbole, Einklappen von Abschnitten, Listen werden mit Enter fortgesetzt
  ([codemirror-lang-typst](https://github.com/kxxt/codemirror-lang-typst),
  reiner Lezer-Parser ohne WASM)
- Sprachserver Tinymist für Vervollständigung mit Dokumentation (auch aus
  importierten Space-Dateien und Paketen), Hilfe beim Überfahren mit der Maus,
  Parameterhilfe, Sprung zur Definition und „Dokument formatieren“: siehe
  [Sprachserver](#sprachserver)
- Weitere Dateien aus OpenCloud: `#import`/`#include`, Bilder und Daten
  (`csv`, `json`, `yaml`, …) relativ zum Dokument (`kapitel.typ`,
  `../Vorlagen/kopf.typ`) oder absolut im Space (`/Vorlagen/kopf.typ`).
  Geladen werden nur Dateien, die das Dokument tatsächlich verwendet – der
  Compiler meldet jeden benötigten Pfad (`src/projectFiles.ts`), der Editor
  holt ihn per WebDAV und kompiliert erneut. Beim Zurückwechseln ins Fenster
  werden geänderte und neu angelegte Dateien übernommen.
- Bilderleiste unter dem Quelltext: zeigt die Bilder des Ordners `bilder/`
  neben dem Dokument (neueste zuerst, verwendete markiert), mit Vorschaubildern
  aus dem Vorschau-Dienst von OpenCloud. Ein Klick öffnet ein kleines Menü: „Als
  Schritt mit Foto“ fügt `#schritt(bild: image("bilder/<datei>"))[Titel][Text]`
  ein, „Nur das Bild“ `#image("bilder/<datei>")` an der Schreibmarke. Ein
  eingefügtes oder abgelegtes Bild kommt als Schritt, wenn das Dokument die
  Vorlage `arbeitsanweisung.typ` nutzt, sonst als `#image(…)`. Ein Bildschirmfoto
  aus der Zwischenablage (Strg+V) oder eine in den Quelltext gezogene Bilddatei
  wird nach `bilder/` hochgeladen (der Ordner wird bei Bedarf angelegt) und
  eingefügt; Bilder aus der Zwischenablage heißen
  `bildschirmfoto-JJJJ-MM-TT-HHMM.png`. Neue Dateien erscheinen ohne Neuladen
  (Änderungsmeldungen von OpenCloud, Wechsel ins Fenster, sonst alle 30 s).
- „Aus OpenCloud holen …“ im Kopf der Bilderleiste öffnet den Dateidialog von
  OpenCloud und kopiert das gewählte Bild (PNG, JPEG, GIF, WebP) nach `bilder/`;
  das Original bleibt, wo es ist. Der Name wird wie beim Hochladen bereinigt
  (Leerzeichen und Sonderzeichen werden zu `-`, Umlaute bleiben) und bei Bedarf
  nummeriert (`foto-2.jpg`), ein großes Foto bekommt gleich seine verkleinerte
  Kopie. Das Bild erscheint in der Leiste und wird nicht von selbst eingefügt.
  Liegt die Datei schon in diesem `bilder/`, wird nichts kopiert; das und Fehler
  beim Lesen oder Hochladen meldet ein Hinweis in der Leiste. Den Knopf gibt es
  nur mit Schreibrecht und innerhalb von OpenCloud.
- „Umbenennen …“ im Menü eines Bildes der Leiste gibt der Datei einen neuen
  Namen. Der Dialog nimmt den Namen ohne Endung; die Endung bleibt, der Name
  wird wie beim Hochladen bereinigt, ein in `bilder/` schon vergebener Name wird
  abgelehnt. Die verkleinerte Kopie `<name>-klein.jpg` wird mit verschoben
  (WebDAV `MOVE` ohne Überschreiben); scheitert das, bekommt das Bild seinen
  alten Namen zurück und das Dokument bleibt unverändert. Danach werden alle
  Verweise `"bilder/<alt>"` im geöffneten Dokument in einem Schritt ersetzt, den
  Strg+Z zurücknimmt (die Datei behält dabei den neuen Namen). Andere
  `.typ`-Dateien im selben Ordner bleiben unverändert; der Dialog weist darauf
  hin. Ohne Schreibrecht gibt es die Aktion nicht. HEIC-Fotos lassen sich hier
  nicht umbenennen.
- „Namen vorschlagen …“ im Kopf der Bilderleiste ersetzt kryptische Bildnamen
  wie `IMG_20261201_0941.jpg` durch sprechende wie `klemmleiste-x1.jpg`
  (`src/imageNames.ts`). Den Knopf gibt es nur, wenn der Server die Dienste
  `ocr` und `chat` meldet und Schreibrecht besteht. Der Dialog listet die
  Bilder der Leiste (PNG, JPEG, GIF, WebP); vorgewählt sind Namen von Kameras,
  Messengern und Bildschirmfoto-Werkzeugen sowie reine Ziffern. Erst
  „Vorschlagen“ sendet etwas: Je gewähltem Bild liest der Dokumentendienst den
  Text (`POST <aiUrl>/mistral/v1/ocr`, bei großen Fotos die verkleinerte Kopie),
  danach macht eine einzige Chat-Anfrage aus altem Namen, gelesenem Text und
  dem Titel des Schritts (ersatzweise der Überschrift), in dem das Bild steht,
  kurze Namen in Kleinbuchstaben mit Bindestrichen. Die Bilder selbst gehen
  nicht an das Chat-Modell. Ein Bild ohne lesbaren Text, das im Dokument nicht
  verwendet wird, bekommt keinen Vorschlag; ein schon vergebener Name bekommt
  eine Nummer. Der Dialog zeigt alt und neu nebeneinander, jeder Vorschlag ist
  änderbar und abwählbar; „Übernehmen“ benennt über „Umbenennen“ um (Datei,
  verkleinerte Kopie, Verweise; je Bild ein Schritt für Strg+Z). Ein Fehler
  eines Dienstes zeigt einen Hinweis im Dialog und ändert nichts.
- Große Fotos (JPEG über 1 MB, lange Seite über 2000 Pixel) werden als
  verkleinerte Kopie `<name>-klein.jpg` eingefügt, die beim ersten Einfügen in
  `bilder/` entsteht; das Original bleibt unverändert, die Leiste zeigt nur das
  Original. Abschaltbar über das Häkchen in der Leiste. HEIC-Fotos liest Typst
  nicht: Die Leiste zeigt sie mit Hinweis, eingefügt werden sie nicht.
- Arbeitsanweisungen und Prüfanleitungen ohne Typst-Kenntnisse
  (`src/template.ts`):
  - Die Vorlage liegt im Space fest unter `/vorlagen/arbeitsanweisung.typ`;
    Logo, Farben und Kopf werden dort angepasst, alle Dokumente folgen beim
    nächsten Öffnen. Fehlt sie, legt der Editor die Startfassung aus
    `../examples/vorlagen/` dort an (beim Anlegen einer Anweisung und sobald
    ein Dokument sie einbindet). Eine vorhandene Vorlage wird nie
    überschrieben.
  - „Neu aus Vorlage“ fragt Art, Dokument-Nr., Titel und Ersteller ab (der
    Ersteller ist mit dem Namen aus der OpenCloud-Anmeldung vorbelegt) und legt
    einen Ordner für die Anweisung an, darin das Dokument mit ausgefülltem
    Kopf und den Ordner `bilder/`. Das neue Dokument öffnet sich zum Schreiben.
  - Eigene Vorlagen: Jede `.typ`-Datei im Ordner `/vorlagen/muster/` des Space
    ist ein Musterdokument, ein vollständiges Typst-Dokument. „Neu aus
    Vorlage“ bietet sie als „Eigene Vorlagen aus dem Space“ neben den
    mitgelieferten Arten an und ersetzt beim Anlegen die Platzhalter
    `{{titel}}`, `{{nummer}}`, `{{autor}}` und `{{datum}}` (Leerzeichen in den
    Klammern sind erlaubt, unbekannte Platzhalter bleiben stehen). Gefragt
    wird nach dem Titel und sonst nur nach dem, wofür das Musterdokument einen
    Platzhalter hat. Die Werte sind für eine Typst-Zeichenkette maskiert;
    Platzhalter stehen deshalb am besten zwischen Anführungszeichen
    (`titel: "{{titel}}"`). Bindet das Musterdokument `arbeitsanweisung.typ`
    oder `praesentation.typ` ein (mit dem Pfad im Space, `/vorlagen/…`), legt
    der Editor fehlende Vorlagen wie sonst an. Mit einem Vorlagen-Space kommen
    die Musterdokumente zuerst von dort. Beispiel:
    `../examples/vorlagen/muster/Besprechungsprotokoll.typ`.
  - Mit dem KI-Assistenten nimmt „Neu aus Vorlage“ über „Datei wählen …“ eine
    vorhandene Datei aus OpenCloud entgegen (Text, Word, PDF, Bild). Nach dem
    Anlegen öffnet sich der Assistent mit dem Dialog „Anfrage prüfen“ für die
    Schnellaktion „Datei in dieses Dokument übertragen …“: das ganze neue
    Dokument als Ausschnitt, die Datei als Kontext. Gesendet wird erst mit
    „Senden“. Was das neue Dokument mitbekommt, steht in `src/handover.ts`:
    OpenCloud hängt den Editor für das nächste Dokument neu ein.
  - „Baustein“ (Gruppe „Einfügen“ der Leiste) setzt Bausteine unter das Element, in dem die Schreibmarke
    steht: Schritt, Schritt mit Foto (Bild wählen oder aufnehmen, es wird nach
    `bilder/` geladen), Hinweis mit Signalwort, Prüftabelle, Liste zum
    Abhaken, Felder, Unterschriften. Der Platzhalter ist markiert und wird
    überschrieben. Fehlt dem Dokument der Import der Vorlage, kommt er mit.
  - „?“ öffnet die Kurzhilfe zu den Bausteinen.
- Präsentationen (Folien 16:9) aus der Vorlage `/vorlagen/praesentation.typ`:
  - „Neu aus Vorlage“ mit der Art „Präsentation“ fragt Titel und Autor ab
    (keine Dokument-Nr.) und legt ein Dokument mit Deckblatt und einer
    Inhaltsfolie an.
  - Die Vorlage übernimmt Farben, Schrift und `foto()` aus
    `arbeitsanweisung.typ`; der Editor legt beide Dateien im Space an, wenn
    sie fehlen. Eine Präsentation braucht beide.
  - Bindet das Dokument die Präsentationsvorlage ein, stehen im Menü
    „Baustein“ zuerst die Folienarten (Folie, Abschnittsfolie, Text neben
    Foto, Foto im Vollbild, Video, Abschlussfolie), und die Kurzhilfe
    erklärt sie. Bei den Foto- und Video-Folien ist der Dateiname markiert;
    dort den Namen einer Datei aus `bilder/` eintragen.
  - Videos (MP4, auch M4V und WebM) gehören wie Fotos nach `bilder/`:
    - In die Bilderleiste oder den Quelltext ziehen oder über „Aus OpenCloud
      holen …“ kopieren. Der Editor legt dabei ein Vorschaubild
      `<name>-vorschau.jpg` an (das Bild nach einer Sekunde) und fügt
      `#videofolie("bilder/x.mp4", vorschau: image("bilder/x-vorschau.jpg"))[Folientitel]`
      ein. Ein Klick auf ein Video der Leiste bietet „Als Videofolie“ und
      „Nur das Video“ (`#video(…)`, z. B. in einer anderen Folie) an.
    - In der Leiste trägt das Video das Vorschaubild mit Abspielzeichen;
      das Vorschaubild selbst steht nicht extra da und wird beim Umbenennen
      mit umbenannt.
    - Typst spielt keine Videos ab: Vorschau und PDF zeigen das Vorschaubild
      mit Abspielzeichen. Beim Vorführen liegt das Video genau darüber und
      läuft los, sobald die Folie erscheint.
    - Ein Video gibt es nur in Präsentationen; in anderen Dokumenten nimmt
      der Editor keines an. Die Datei lädt beim Start der Vorführung ganz in
      den Browser; große Videos brauchen dafür einen Moment.
    - Das Format muss der Browser abspielen können. H.264 in MP4 spielt
      jeder Browser ab; ein Video, das er nicht lesen kann (etwa H.265),
      bekommt kein Vorschaubild.
    - Einstellungen je Video: `autostart: false` (erst auf Klick oder K),
      `schleife: true`, `stumm: true`, `format: 4 / 3` (ohne Vorschaubild).
      `#video` nimmt dazu `breite` und `hoehe`.
  - Hervorhebungen im Design der Vorlage (die Kurzhilfe zeigt sie):
    `#betont[…]` (Akzentfarbe, fett), `#markiert[…]` (Textmarker),
    `#status("offen")` (Etikett: offen rot, läuft orange, erledigt grün),
    `#kernaussage[…]` (Kasten mit Akzentbalken), `#kennzahlen(([96 %],
    [Ausbeute]), …)` (große Zahlen) und `#show: zahlen-und-status` (färbt
    Zahlen mit Einheit und die Wörter „offen“ und „erledigt“ von selbst).
    Die Fußzeile trägt neben der Foliennummer einen kleinen
    Fortschrittsbalken.
  - „Vorführen“ in der Werkzeugleiste (nur bei Dokumenten mit der
    Präsentationsvorlage, auch im Lesemodus und bei schreibgeschützten
    Dateien) zeigt die Folien im Vollbild, eine Folie pro Bildschirm auf
    schwarzem Grund, im Seitenverhältnis der Folie. Gezeigt wird das schon
    kompilierte Dokument der Vorschau, beginnend mit der Folie, die dort
    gerade zu sehen ist. Verweigert der Browser das Vollbild, liegt die
    Vorführung über dem ganzen Fenster.
    - Weiter: Pfeil rechts, Pfeil runter, Leertaste, Bild runter, Klick oder
      Wischen nach links. Zurück: Pfeil links, Pfeil hoch, Bild hoch oder
      Wischen nach rechts. Pos1 und Ende springen zur ersten und letzten
      Folie, Zahl + Enter zur Folie mit dieser Nummer.
    - `B` oder `.` schaltet den Bildschirm schwarz; dieselbe Taste oder eine
      Taste zum Blättern holt die Folie zurück (ohne weiterzublättern).
    - Videos: `K`, ein Klick auf das Video oder der Videoknopf der
      Steuerleiste hält es an und lässt es weiterlaufen. Beim Verlassen der
      Folie und bei schwarzem Bildschirm hält es an; wer zur Folie
      zurückkehrt, sieht es wieder von vorn.
      Escape beendet. Die üblichen Presenter-Fernbedienungen senden genau
      diese Tasten.
    - Folienzähler („3 / 7“) und Steuerleiste (zurück, weiter, Video,
      schwarz, beenden) erscheinen nur, solange sich der Zeiger bewegt.
    - „Öffnen mit“ → „Präsentation vorführen“ in OpenCloud öffnet das Dokument
      im Lesemodus mit dem Knopf „Vorführung starten“ (Vollbild verlangt einen
      Klick). Ein Dokument ohne die Präsentationsvorlage bekommt einen Hinweis
      und die normale Leseansicht.
    - Nicht enthalten: Referentenansicht mit Notizen und schrittweises
      Aufdecken.
- Typst-Pakete aus [Typst Universe](https://typst.app/universe)
  (`#import "@preview/cetz:0.3.4"`): Der Editor sucht vor dem Kompilieren die
  Paket-Importe im Dokument, in den eingebundenen Dateien und in den Paketen
  selbst, lädt die Archive von `https://packages.typst.org` und hält sie im
  Browser vor (Cache Storage); ein Paket wird je Browser nur einmal geladen.
  Der Paketserver erfährt dabei Paketname, Version und IP-Adresse, keine
  Dokumentinhalte. Die Instanz muss `https://packages.typst.org/` in der CSP
  unter `connect-src` erlauben – oder einen Paket-Spiegel auf dem eigenen
  Server bereitstellen (opencloud-compose: Modul `typst/typst-packages.yml`).
  Dann lädt der Editor die Pakete von dort, mit dem Token des angemeldeten
  Benutzers, und braucht keinen CSP-Eintrag. Eingestellt wird der Spiegel in
  `apps.yaml`:

  ```yaml
  typst-editor:
    config:
      packageUrl: /typst-packages
  ```

  Kann ein Paket nicht geladen werden (kein Netz, CSP, Spiegel nicht
  erreichbar, Name oder Version unbekannt), steht das als Meldung am Import.
  Andere Namensräume als `@preview` und Importe mit berechnetem Paketnamen
  werden nicht unterstützt
- KI-Assistent mit Mistral über die Mistral-Dienste des Servers, abgeschaltet
  ohne die Einstellung `aiUrl`: siehe [KI-Assistent](#ki-assistent)
- Autosave über den OpenCloud `AppWrapper` (debounced) plus expliziter
  Speichern-Button
- Schriften wie in der Typst-Kommandozeile: Libertinus Serif (Text), DejaVu
  Sans Mono (Code) und New Computer Modern Math (Formeln) sind die
  Standardschriften und laden mit dem Compiler. New Computer Modern, DejaVu
  Sans, DejaVu Serif und DejaVu Math TeX Gyre liefert die App ebenfalls mit,
  lädt sie aber erst, wenn ein Dokument sie verlangt
- Eigene Schriften (TTF, OTF) liegen im Space unter `/vorlagen/schriften/`.
  Der Dateiname beginnt mit dem Namen der Schrift, Leerzeichen und
  Groß-/Kleinschreibung zählen nicht: `FiraSans-Bold.ttf` für
  `font: "Fira Sans"`. Geladen werden nur die Dateien der verlangten Schrift
- Fehlt eine verlangte Schrift, steht „Schrift fehlt: …“ in der Werkzeugleiste
  und die Stelle ist im Quelltext markiert
- Gemeinsame Vorlagen aus einem eigenen Space (`src/templateSpace.ts`): Ohne
  Einstellung hat jeder Space seinen Ordner `/vorlagen/`. Mit einem
  Vorlagen-Space liest der Editor alles unter `/vorlagen/` (Vorlagen, Logo,
  Schriften) zuerst von dort, in welchem Space das Dokument auch liegt. Die
  Pfade bleiben gleich: `/vorlagen/arbeitsanweisung.typ` im Dokument ist
  `/vorlagen/arbeitsanweisung.typ` im Vorlagen-Space. Eingestellt wird er
  beim Start in `apps.yaml`, mit dem Namen oder der ID des Space:

  ```yaml
  typst-editor:
    config:
      templateSpace: Vorlagen
  ```

  oder beim Bau über die Umgebungsvariable `TYPST_TEMPLATE_SPACE` (in
  opencloud-compose in `.env`); `apps.yaml` hat Vorrang. Was im
  Vorlagen-Space fehlt, kommt aus dem Space des Dokuments. Dasselbe gilt für
  alles, wenn der Benutzer den Vorlagen-Space nicht sieht (kein Mitglied,
  öffentlicher Link). Namen von Spaces sind nicht eindeutig: Bei mehreren
  gleichen Namens gewinnt der erste, die ID ist eindeutig. Der Über-Dialog
  nennt den Vorlagen-Space, wenn er gefunden wurde
- Vorschau und Leseansicht zeigen jede Seite als eigenes Blatt mit Abstand
- Über-Dialog mit Git-Commit des Builds (`TYPST_GIT_COMMIT` beim
  Docker-Build, siehe `build-web-extensions.sh` in
  [opencloud-compose](https://github.com/protronic/opencloud-compose))

## Sprachserver

Der optionale [Tinymist](https://github.com/Myriad-Dreamin/tinymist)-Sprachserver
vervollständigt Funktionen, Parameter und Namen aus importierten Dateien mit
Dokumentation. Dazu kommen Hilfe beim Überfahren mit der Maus, Parameterhilfe,
Sprung zur Definition und „Dokument formatieren“. Die Texte kommen englisch vom
Server. Eingebunden ist Tinymist v0.14.20 (Typst 0.14.2, passend zu typst.ts
0.7.0) über `@codemirror/lsp-client` (`src/lsp/`). Er läuft als WebAssembly in
einem Web Worker.

Der offizielle Web-Build `tinymist-web.tar.gz` aus dem
[GitHub-Release v0.14.20](https://github.com/Myriad-Dreamin/tinymist/releases/tag/v0.14.20)
ist als pnpm-Abhängigkeit über die Release-Adresse eingebunden, mit Prüfsumme im
Lockfile. Worker und WASM-Datei werden mit der App ausgeliefert
(`dist/web/assets/tinymist.worker-….js`, `tinymist_bg-….wasm`). Zur Laufzeit
kommt nichts von fremden Servern.

Gestartet wird der Sprachserver erst, wenn ein Dokument zum Bearbeiten geöffnet
ist, nicht im Lesemodus und nicht bei schreibgeschützten Dateien. Vorschau,
PDF-Export und Fehlermeldungen hängen nicht von ihm ab. Fehlermeldungen kommen
weiter vom Compiler, Diagnosen des Sprachservers werden nicht angezeigt.

**Dateien und Navigation.** Der Server bekommt dieselben Bytes wie der Compiler:
Space-Importe, Bilder und Daten aus `ProjectFiles.loaded`, die gemeinsame
Vorlage unter `/vorlagen` (auch aus dem eingestellten Vorlagen-Space) und die
bereits entpackten Paketdateien aus dem `RequestRecorder`. Die Brücke lädt nichts
noch einmal aus OpenCloud oder vom Paket-Spiegel; auch gleichzeitige Leser
teilen sich einen Lesezugriff. Änderungen, das Vergessen von Dateien, Refresh,
Clear und Dokumentwechsel werden weitergereicht. Binärdateien werden über
`tinymist/fsChange` übertragen, delegierte `tinymist/fs/watch`-Anfragen über
dieselben Caches beantwortet.

- **F12** oder **Strg/Cmd+Klick** springt zur Definition. Innerhalb des Dokuments
  werden Cursor und sichtbarer Ausschnitt gesetzt. Bei einer anderen `.typ`-Datei
  des Space nutzt der Editor die vorhandene Wiki-Navigation. Ohne Navigationsmöglichkeit
  steht ein deutscher Hinweis mit Datei und Zeile in der Statuszeile; für Pakete
  und die Standardbibliothek gibt es ebenfalls nur einen Hinweis. Enthält ein
  echter Dateiname `#` oder `?` (in Wiki-Links Anker beziehungsweise Query), wird
  ebenfalls der Hinweis statt einer falschen Navigation verwendet.
- **Shift+Alt+F** oder der Knopf **„Dokument formatieren (Shift+Alt+F)“** in der
  Gruppe „Formatierung“ formatiert mit Typstyle. Der Knopf ist nur im Bearbeiten
  und bei bereitem Sprachserver aktiviert. Die Server-Edits werden als eine
  normale CodeMirror-/Yjs-Transaktion angewendet; **einmal Strg+Z** nimmt die
  gesamte Formatierung zurück. Ohne Sprachserver ist der Knopf deaktiviert oder
  nicht vorhanden und das Kürzel verändert nichts.

Solange Tinymist bereit ist, ersetzt seine Vervollständigung die einfache von
`codemirror-lang-typst`, ohne doppelte Einträge. Sonst bleibt die einfache
erhalten. Bei einem Fehlschlag arbeitet der Editor weiter und zeigt den Hinweis
„Sprachserver nicht verfügbar: Vervollständigung und Hilfe sind eingeschränkt.“

Abgeschaltet wird er in `apps.yaml` (Vorgabe: an):

```yaml
typst-editor:
  config:
    languageServer: false
```

Die Auslieferung wächst von 42,7 MB auf 73,7 MB. Die WASM-Datei ist 30,9 MB roh
und 11,9 MB mit gzip groß. Der einmalige Abruf erfolgt beim ersten Bearbeiten,
danach kommen die Dateien wegen des Hashs im Namen aus dem Browser-Cache.

**Einschränkung bei Schriften.** Der offizielle Web-Build nimmt keine Schriftdateien
entgegen: `TinymistLanguageServer` hat keinen Font-Callback, und sein
`BrowserFontSearcher` lädt nur die eingebetteten Schriften; `fontPaths` und per
`fsChange` gelieferte Font-Bytes ändern daran nichts (im Browser mit NewCMMath
nachgestellt). Eigene und mathematische Schriften stehen daher nicht der Analyse
zur Verfügung. Das betrifft nicht Compiler, Vorschau oder PDF; deren Schriften
laden unverändert über `fonts.ts`. Da Server-Diagnosen verworfen werden, erscheint
die dadurch mögliche falsche Schriftmeldung nicht in der Oberfläche. Tinymist wird
nur zusammen mit typst.ts angehoben.

Für den Build in opencloud-compose braucht `pnpm install` Zugriff auf
`github.com`, um das Archiv zu laden. Die CSP muss Worker und WASM von der
eigenen Adresse erlauben, wie für den Compiler: `worker-src 'self'` und
`script-src 'self' 'wasm-unsafe-eval'`. `.wasm`-Dateien sollten möglichst
komprimiert ausgeliefert werden.

Tinymist von Myriad-Dreamin steht unter Apache-2.0, `@codemirror/lsp-client`
unter MIT.

## Lizenzen der mitgelieferten Bestandteile

Der Editor selbst steht unter MIT. Der Build legt
`dist/web/THIRD-PARTY-LICENSES.txt` neben `manifest.json` an; `pnpm run release:zip`
nimmt dieselbe Datei in das Release-Zip auf. Sie verzeichnet für die mitgelieferten
Fremdbestandteile Name, Version, Lizenz und Quelle sowie die Lizenztexte. Der Dialog
„Über Typst Editor“ verlinkt sie unter „Lizenzen der mitgelieferten Bestandteile“
und öffnet sie in einem neuen Tab.

`third-party-licenses.ts` ermittelt die npm-Pakete im Bundle beim Build automatisch.
Fehlende Texte liegen mit Quelle und Version in `licenses/`, derzeit für Tinymist,
die typst.ts-WASM-Pakete und New Computer Modern. Das Paket `tinymist-web` enthält
keine LICENSE-Datei; sein Text aus dem
[Tinymist-Repository bei v0.14.20](https://github.com/Myriad-Dreamin/tinymist/blob/v0.14.20/LICENSE)
liegt daher zusätzlich in `licenses/` und wird mitgeliefert. Vom Host bereitgestellte
Pakete (zum Beispiel `vue` und `yjs`) sind nicht im Bundle und stehen deshalb nicht in der
Datei. Für die in den WASM-Dateien enthaltenen Rust-Bestandteile sind Typst und
typst-assets mit Lizenz und NOTICE aufgeführt; eine vollständige Liste aller Rust-Crates
erzeugt der Build nicht (Hinweis am Anfang der Datei). Quellen der handgepflegten Texte
stehen in `licenses/SOURCES.txt`.

`pnpm run check` prüft nach dem Build, dass die Datei vorhanden ist und die
erforderlichen Bestandteile enthält. Vor einer Veröffentlichung prüft ein Mensch sie
auf Vollständigkeit. Bringt eine neue Abhängigkeit keinen Lizenztext mit, wird
dieser mit Quelle und Version nach `licenses/` gelegt und die erzeugte Datei
anschließend kontrolliert.

## KI-Assistent

Schreib- und Typst-Hilfe in der Seitenleiste „Assistent“ (Knopf in der
Werkzeugleiste, nur im Bearbeiten-Modus) mit einem Modell von Mistral
(Anbieter in der EU). Alle Anfragen gehen an einen Dienst des eigenen Servers,
`mistral-services` (opencloud-compose: Modul `ai/llm-gateway.yml`), im Format
von Mistral und mit Mistrals SDK (`@mistralai/mistralai`). Der Dienst bestimmt,
welche Modelle es gibt und mit welchem Denkaufwand sie arbeiten, und fügt den
Schlüssel für Mistral hinzu.

**Modellauswahl.** Nennt der Server mehrere Modelle (opencloud-compose:
`LLM_MISTRAL_MODELS` in `.env`, z. B. `zai-glm-5-4:max,mistral-large-latest:high`),
zeigt die Seitenleiste ein Feld „Modell“ mit dem Denkaufwand jedes Modells. Das
erste Modell des Servers ist vorgewählt, die Wahl merkt sich der Browser. Ein
gemerktes Modell, das der Server nicht mehr anbietet, weicht seinem ersten.
Die Anfrage nennt das gewählte Modell (`model`); der Server nimmt es nur aus
seiner Liste und setzt den Denkaufwand selbst. Mit nur einem Modell gibt es
kein Feld. Die Recherche im Internet hängt nicht am gewählten Modell: Sie nutzt
die eigene Suche des Servers, ohne Modell, und auf einem älteren Server dessen
Suchmodell (siehe unten), denn nicht jedes Modell kann suchen (GLM-5.4 nicht).

**Einschalten und abschalten.** Der Assistent ist aus, solange `apps.yaml`
die Adresse des Dienstes nicht nennt:

```yaml
typst-editor:
  config:
    aiUrl: /llm
```

Der Editor erreicht den Dienst unter `<aiUrl>/mistral`. Ohne `aiUrl` gibt es
keinen Knopf, keine Seitenleiste und keinen Abruf; zum Abschalten die Zeile
entfernen. Der Assistent bleibt auch aus, wenn der Dienst `chat` nicht
anbietet oder nicht antwortet, wenn `aiUrl` auf einen anderen Server zeigt und
für schreibgeschützte Dokumente.

**Funktionen.** Schnellaktionen für die Auswahl, sonst für den Abschnitt an
der Schreibmarke: umformulieren, kürzen, korrigieren, übersetzen; eingefügten
Inhalt aus anderen Dokumenten (Word, PDF, Markdown, LaTeX, HTML) in Typst
umwandeln; Tabelle, Formel, Gliederung oder Vorlage aus einer Beschreibung
erzeugen; Fehler
beheben (mit den Meldungen des Compilers); für Arbeitsanweisungen Stichpunkte
ausformulieren, einheitlich formulieren und einen Sicherheitshinweis
vorschlagen. Dazu ein freies Eingabefeld. „Datei in dieses Dokument
übertragen …“ gilt immer für das ganze Dokument: Der Kopf mit Import und
`#show`-Regel bleibt, der Beispielinhalt darunter wird durch den Inhalt einer
Datei aus OpenCloud ersetzt, mit den Bausteinen der Vorlage. „Neu aus
Vorlage“ beginnt mit dieser Aktion, wenn dort eine Datei gewählt wurde.

**Dokumentart als Kontext.** In der Seitenleiste und im Prüfdialog lässt sich
die Art des Dokuments wählen: Arbeitsanweisung, Montageanleitung,
Prüfanweisung, Elektronik-Dokumentation, Bedienungsanleitung, Präsentation oder ohne
Angabe. Die Gepflogenheiten dieser Dokumentart gehen als „Kontext zur Art des
Dokuments“ mit; der Text steht im Prüfdialog und ist dort änderbar. Die Wahl
merkt sich der Browser (`localStorage`). Die Texte stehen in
`DOCUMENT_CONTEXTS` (`src/assistant.ts`).

**Skills vom Server.** Bietet der Server Skills an (Dienst `skills` in
`GET <aiUrl>/mistral/v1/services`; in opencloud-compose die Dateien
`config/skills/<name>/SKILL.md`), steht in der Seitenleiste und im Prüfdialog
statt „Dokumentart“ die Auswahl „Skill“: Anweisungen für wiederkehrende
Aufgaben, mit Name und Beschreibung vom Server, oder „Ohne Skill“. Die Liste
(`GET …/v1/skills`, ohne Texte) holt der Editor beim Öffnen des Assistenten,
den Text eines Skills (`GET …/v1/skills/<name>`) erst bei dessen Auswahl,
beides mit dem Token von OpenCloud. Der Text steht im Prüfdialog, ist dort
änderbar und geht als eigener Absatz „Skill „…“ (Anweisungen für diese
Aufgabe)“ mit; der Server selbst setzt nichts in die Anfrage. Die Wahl merkt
sich der Browser (`localStorage`); die Auswahl im Prüfdialog gilt nur für
diese Anfrage. Mit Skills entfallen die festen Texte für „Dokumentart“ und
„Umgang mit den Dateien“: Es geht genau ein Skill mit, eine Dokumentart oder
ein Umgang mit Dateien. „Datei nach Typst umwandeln …“ beginnt ohne gewählten
Skill mit `dateien-formatierung-erhalten`, wenn der Server ihn anbietet.
Bietet der Server keine Skills an (ältere Server) oder ist die Liste leer,
bleibt alles bei den festen Texten. Schlägt der Abruf der Liste fehl, sagt
die Seitenleiste das, und es gelten ebenfalls die festen Texte; lässt sich
der Text eines Skills nicht laden, sagt der Prüfdialog das, und die Anfrage
geht ohne ihn.

**Dateien aus OpenCloud als Kontext.** Im Dialog „Anfrage prüfen“ öffnet
„Datei aus OpenCloud hinzufügen …“ den Dateidialog von OpenCloud (derselbe
wie hinter „Öffnen“ im Dateimenü der Editoren, `FilePickerModal`), beginnend
im Ordner des Dokuments. Die gewählte Datei geht als Kontext mit, vor allem
zum Umwandeln nach Typst; die Schnellaktionen „Datei nach Typst umwandeln …“,
„Datei in dieses Dokument übertragen …“ und „Mit Datei als Vorlage
schreiben …“ beginnen gleich mit dem Dateidialog.
Textdateien (`txt`, `md`, `tex`, `html`, `csv`, `json`, `xml`, `typ` und
ähnliche, bis 1 MB) stehen im Wortlaut im Dialog und sind dort änderbar.
Word- und OpenDocument-Dateien (`docx`, `odt`, bis 8 MB) gehen mit ihrem Text
mit, ebenfalls änderbar: Überschriften werden `#`-Zeilen, Listenpunkte `-`,
Tabellenzeilen `| a | b |`; Bilder und Formatierung fallen weg. Das Auslesen
läuft im Browser ohne weitere Abhängigkeit (`src/officeText.ts`). Bilder
(`png`, `jpg`, `gif`, `webp`) und PDF (bis 8 MB) gehen als Anhang mit. Jede
Datei ist einzeln abwählbar; gelesen wird sie erst nach der Wahl im
Dateidialog, gesendet erst mit „Senden“. Ob ein PDF als Anhang gelesen wird,
hängt vom Modell ab; der Dialog weist darauf hin und nennt „Text auslesen“
als sicheren Weg. Ältere Office-Formate (`doc`) sowie Tabellen und
Präsentationen (`xlsx`, `pptx`, `ods`, `odp`) kann der Editor nicht lesen:
vorher als PDF speichern.

Sobald eine Datei gewählt ist, bietet der Dialog „Umgang mit den Dateien“ an:
„Formatierung erhalten“ (Aufbau, Tabellen und Hervorhebungen so genau wie
möglich, Wortlaut unverändert), „Verbessern“ (Inhalt vollständig, Form und
Sprache überarbeitet, nach den Gepflogenheiten der Dokumentart), „Nur Text“
(Überschriften und Absätze ohne Tabellen, Hervorhebungen und Bilder) oder
„Ohne Vorgabe“. Die Vorgabe geht als eigener Absatz der Anfrage mit, ihr Text
ist im Dialog änderbar (`FILE_MODES` in `src/assistant.ts`). „Datei nach Typst
umwandeln …“ beginnt mit „Formatierung erhalten“.

Bilder gehen als `image_url` mit, PDF als `document_url`, beide als Data-URL
in der Nachricht.

**Text auslesen (Mistrals Dokumentendienst).** Bietet der Server den Dienst
`ocr` an, bekommt jedes gewählte PDF und jedes Bild den Knopf „Text auslesen
(sendet die Datei an Mistral)“. Der Dienst liest die Datei zu Markdown mit
Überschriften, Listen und Tabellen; dieser Text steht danach änderbar im
Dialog und geht statt der Datei mit. So lässt sich ein PDF umwandeln, auch
wenn das Modell keine PDF liest. Enthält die Datei Bilder, legt „Bilder nach
bilder/ legen“ sie neben das Dokument (`<Dateiname>-1.jpeg` …) und trägt die
Namen in den Text ein; ein Vorschlag kann sie dann mit `image("bilder/…")`
einbinden. „Wieder als Anhang senden“ verwirft den ausgelesenen Text.

Der Aufruf (`POST <aiUrl>/mistral/v1/ocr`, Funktion `ocrProcess` des SDK) geht
beim Klick hinaus, also vor „Senden“, genau einmal und steht im Protokoll der
Sitzung (`src/documentService.ts`).

**Im Internet recherchieren (Recherche als Kontext).** Bietet der Server den
Dienst `search` (seine eigene Suche) oder `web_search` (Mistrals Websuche) an,
hat der Abschnitt „Kontext und Formatierung“ des
Prüfdialogs neben „Datei“ (Dateien aus OpenCloud, wie oben), „Screenshot“
und „Formatierung“ (siehe unten) den Tab „Web“, ähnlich wie „Text auslesen“ bei Dateien: ein Feld für die
Suchanfrage und den Knopf „Recherchieren“. Der Dialog beginnt bei „Datei“,
die Schnellaktion „Im Internet recherchieren …“ bei „Web“; die Tabs nennen,
was mitgeht („Datei (2)“, „Web (Ergebnis)“), und beides kann zusammen
mitgehen. Der Knopf schickt nur die
Suchanfrage sofort los, nicht erst mit „Senden“; Ausschnitt, Dateien
und Anweisung gehen nicht zur Recherche. Wohin, richtet sich nach dem Server
(`GET <aiUrl>/mistral/v1/services`):

- Mit `search` geht die Suchanfrage (höchstens 400 Zeichen) an die eigene
  Suche des Servers (SearXNG, opencloud-compose: `ai/websearch.yml`). Kein
  Modell ist beteiligt: Der Dienst liefert höchstens fünf Treffer, und der
  Editor setzt sie als Liste in den Dialog, je Treffer Titel und Adresse als
  Link und dahinter der Ausschnitt. Das gilt auch, wenn der Server daneben
  `web_search` anbietet.
- Ohne `search`, aber mit `web_search` (älterer Server) recherchiert wie
  bisher das Suchmodell des Servers über Mistrals Conversations-API
  (`LLM_MISTRAL_SEARCH_MODEL`, Vorgabe `mistral-large-latest`), gleich welches
  Modell gewählt ist; der Abschnitt nennt es, und Mistral berechnet die Suchen
  zusätzlich. Das Ergebnis ist hier eine Zusammenfassung des Suchmodells.

Der Abschnitt sagt, wohin die Suchanfrage geht. Während der Recherche
zeigt der Dialog, wonach gesucht wird; „Abbrechen“ neben dem Knopf und das
Schließen des Dialogs beenden die laufende Suche und verwerfen ihr Ergebnis.
Das Ergebnis kommt als Markdown mit den Quellen als Links in den Dialog
(Quellen, die der Text nicht verlinkt, als Liste darunter), ist änderbar und
geht angekreuzt mit „Senden“ als Block `<recherche>` an das gewählte Modell,
z. B. GLM-5.4. Die Systemvorgabe verlangt für Angaben daraus Belege im
Vorschlag als Fußnote mit dem Link aus der Recherche; unter der Antwort stehen
die Quellen der mitgesendeten Recherche. Die Schnellaktion „Im Internet
recherchieren …“ öffnet den Dialog mit dem Text des Eingabefelds als
Suchanfrage. Lehnt die eigene Suche ab oder ist sie nicht erreichbar (Grenze
erreicht, Status 429 mit Wartezeit; Status 502 oder 504), steht das im Dialog;
ohne Treffer ebenso.

**Bilder aus der Recherche.** Nur auf dem alten Weg über Mistrals Websuche:
Die Treffer der eigenen Suche nennen keine Bilder, der Knopf erscheint dort
nur, wenn jemand selbst ein `![…](https://…)` in das Ergebnis schreibt. Ob die
Vorschaubilder der Treffer dazukommen sollen, ist offen (Issue #48). Wie „Bilder nach bilder/ legen“ bei einer
ausgelesenen Datei: Die Vorgabe der Recherche bittet um höchstens drei
passende Bilder aus den Quellen als `![Beschreibung](https://…)`. Nennt das
Ergebnis solche Bilder und bietet der Server den Dienst `web_images` an, legt
der Knopf „2 Bilder nach bilder/ legen“ sie neben das Dokument
(`<Suchanfrage>-1.png` …) und schreibt ihre Namen in das Ergebnis, so dass
ein Vorschlag sie mit `image("bilder/…")` einbinden kann. Mistrals Websuche
liefert selbst keine Bilder, nur Links: Die Adressen schreibt das Modell, und
nicht jede führt zu einem Bild. Der Browser darf fremde Seiten nicht lesen;
deshalb holt `mistral-services` jedes Bild einzeln beim Klick
(`POST <aiUrl>/mistral/v1/web_image` mit `{"url": …}`): nur öffentliche
Adressen auf Port 80/443, nur PNG, JPEG, GIF und WebP, höchstens 15 MB, und
eine Seite statt eines Bildes liefert ihr Vorschaubild (`og:image`). Der
Dialog zeigt jedes geholte Bild klein und nennt den Grund, wenn eines nicht
übernommen wurde; es bleibt dann als Adresse im Ergebnis, und das Modell
setzt dafür einen Platzhalter. Jeder Abruf steht im Protokoll. Die
Nutzungsrechte eines Bildes aus dem Internet sind bei der Quelle zu prüfen.

**Weitere Bilder aus `bilder/`.** Der Prüfdialog bietet neben den Bildern, die
der Ausschnitt nennt (vorgewählt), die übrigen Rasterbilder der Bilderleiste
an (PNG, JPEG, GIF, WebP), mit Vorschaubild und Namen und zunächst nicht
angekreuzt; ohne solche Bilder fehlt die Auswahl. Ein angekreuztes Bild wird
erst dann gelesen, verkleinert wie die anderen und geht hinter seinem Namen
(`bilder/foto.jpg:`) als `image_url` mit. Gibt es zu einem Foto die kleine
Kopie (`foto-klein.jpg`), geht sie mit, unter ihrem Namen. Die Nachricht nennt
die Namen und sagt dem Modell, dass die Bilder im Space liegen und mit
`image("bilder/…")` eingebunden werden können. Anzahl und Größe stehen wie
bei allen Anhängen beim Umfang. Mistral nimmt höchstens 8 Bilder je Anfrage
an („The maximum number images per request via API is 8“,
<https://docs.mistral.ai/capabilities/vision/>, `MAX_IMAGES` in
`src/assistant.ts`); gehen mehr mit (Screenshots mitgezählt), erscheint ein
Hinweis. Gesendet wird trotzdem genau, was der Dialog zeigt.

**Screenshots als Kontext.** Der Tab „Screenshot“ nimmt Bilder auf, die nicht
in OpenCloud liegen: Strg+V irgendwo im Prüfdialog fügt ein Bild aus der
Zwischenablage ein (in ein Textfeld eingefügt bleibt Text mit Bild, etwa aus
Word, Text), ein Bild lässt sich auf das Feld ziehen, „Aus der Zwischenablage“
liest sie auf Knopfdruck, und „Bildschirm aufnehmen …“ nimmt über den Dialog
des Browsers ein einzelnes Bild eines Bildschirms, Fensters oder Tabs auf und
beendet die Aufnahme sofort. Jeder Screenshot bleibt im Browser, wird wie ein
Bild aus OpenCloud verkleinert und geht nur angekreuzt und erst mit „Senden“
mit, im Request direkt nach seinem Namen („Screenshot 1:“). Zu jedem wählt der
Dialog, wozu er dient: „Inhalt übernehmen“ (was darauf steht, wird übernommen)
oder „Vorbild für die Formatierung“ (Aufbau und Gestaltung werden mit Typst
und den Bausteinen der Vorlage nachgebildet, sein Text nicht). „Nach bilder/
legen“ speichert ihn in voller Größe sofort als `bilder/screenshot-1.png`
neben dem Dokument; der Request nennt den Namen, und der Vorschlag kann ihn mit
`image()` einbinden. Ein Hinweis erinnert daran, dass ein Screenshot
mitgeht.

**Formatierungswünsche.** Der Tab „Formatierung“ hat ein Textfeld für Wünsche
an das Aussehen des Ergebnisses und Knöpfe für häufige Wünsche
(„Stichpunkte“, „Nummerierte Schritte“, „Tabelle“, „Kurz und knapp“,
„Begriffe fett“, „Wie im Screenshot“), die eine Zeile hinzufügen oder wieder
herausnehmen. Die Wünsche gehen als Block „Formatierungswünsche“ mit und
gelten laut Systemvorgabe wie die Anweisung; jeder neue Dialog beginnt ohne
sie, „Nachbessern“ behält sie.

Die Recherche geht an `POST <aiUrl>/mistral/v1/search` mit
`{"query": "…"}` und dem Token von OpenCloud; die Antwort ist
`{"results": [{"title", "url", "snippet"}]}`. Auf einem Server ohne `search`
geht sie an `POST <aiUrl>/mistral/v1/conversations`
(Conversations-API mit dem Werkzeug `web_search`, Funktion
`betaConversationsStartStream` des SDK) mit einer eigenen Vorgabe
(`RESEARCH_PROMPT`: Deutsch, Markdown, jede Angabe mit Quelle);
`mistral-services` setzt dort Modell, Werkzeuge und Denkstufe selbst und lässt
bei Mistral nichts speichern (`store: false`). Beides steht wie
„Text auslesen“ im Protokoll der Sitzung (`src/webSearch.ts`). Der Rückfall
hält den Code des SDK für die Conversations-API im Bundle; er kann entfallen,
sobald kein Server ohne `search` mehr läuft.

**Datenfluss.**

1. Beim Öffnen des Editors fragt er einmal `GET <aiUrl>/mistral/v1/services`,
   welche Dienste der Server anbietet (`chat`, `ocr`, `search`, `web_search`,
   `web_images`, `skills`) und
   welche Modelle (`model`, `models`, `search_model`). Das ist der einzige
   Abruf ohne Klick; er enthält nichts
   aus dem Dokument. Bietet der Server Skills an, holt das Öffnen des
   Assistenten ihre Liste und die Auswahl eines Skills dessen Text; auch
   diese Abrufe enthalten nichts aus dem Dokument.
2. Jede Aktion öffnet zuerst den Dialog „Anfrage prüfen“. Er zeigt, wohin die
   Daten gehen (Mistral, EU, mit dem Namen des Modells), die Anweisung, die
   Dokumentart mit ihrem Kontext und den Ausschnitt des Dokuments (alle
   änderbar; Auswahl, Abschnitt, ganzes Dokument oder nichts), die Meldungen
   des Compilers, die Bilder des Ausschnitts (vorgewählt, einzeln abwählbar)
   und unter „Weitere Bilder aus bilder/“ die übrigen Bilder des Ordners
   (siehe unten; Bilder gehen nur angekreuzt mit), die im Dateidialog von OpenCloud gewählten
   Dateien, die feste Systemvorgabe, die Anfrage im Wortlaut, den Umfang und
   Hinweise auf mitgehende Bilder und Dateien und auf sehr große Anfragen.
   Kontaktdaten lösen keinen Hinweis aus: Der Editor ist für geschultes
   Personal und Dokumente, die zur Veröffentlichung gedacht sind.
3. Erst „Senden“ schickt die Anfrage:
   `POST <aiUrl>/mistral/v1/chat/completions` im Format von Mistral mit
   Streaming (Funktion `chatStream` des SDK), an den eigenen Server. Gesendet
   wird genau, was der Dialog zeigt; der Server prüft das Modell gegen seine
   Liste, setzt den Denkaufwand und fügt keinen Text hinzu. „Abbrechen“ sendet nichts. Der Umfang wird im Browser
   geschätzt, eine Zählung auf dem Server gibt es nicht. Geschätzt wird nur
   der Text; Bilder und PDF nennt der Dialog mit Anzahl und Größe, weil ein
   Modell sie nach Bildgröße und Seitenzahl zählt und nicht nach der
   Dateigröße.
4. Angemeldet wird mit dem Zugriffstoken von OpenCloud
   (`Authorization: Bearer …`). Der OpenCloud-Proxy prüft den Benutzer und
   ersetzt das Token durch den Schlüssel des Dienstes; `mistral-services`
   fügt den Schlüssel für Mistral hinzu und reicht die Anfrage weiter. Im
   Browser liegt kein API-Schlüssel.
5. Die Antwort erscheint fortlaufend. „Abbrechen“ trennt die Verbindung;
   `mistral-services` beendet damit auch die Anfrage bei Mistral.
6. Ein Vorschlag für das Dokument wird im Browser probeweise kompiliert und
   als Vorher-Nachher-Ansicht gezeigt, bei Kompilierfehlern mit Warnung.
   „Übernehmen“ setzt ihn als einen Bearbeitungsschritt ein (ein
   „Rückgängig“ nimmt ihn zurück), „Bearbeiten“ ändert ihn vorher,
   „Verwerfen“ lässt das Dokument unberührt, „Nachbessern“ öffnet den
   Prüfdialog mit dem bisherigen Vorschlag und einer neuen Anweisung
   (vorbelegt mit der Compiler-Meldung). Nichts wird von selbst nachgesendet,
   auch nicht nach einem Fehler.
7. Das „Protokoll dieser Sitzung“ in der Seitenleiste führt jede gesendete
   Anfrage mit Zeit, Art und Wortlaut. Es liegt nur im Arbeitsspeicher des
   Browsers und endet mit dem Schließen des Editors.

Es gibt keine Übertragung im Hintergrund und keine Vervollständigung beim
Tippen. Was Mistral mit den Daten macht (Speicherdauer, Training), regelt der
Vertrag mit Mistral, nicht der Editor.

Fehlermeldungen: 401 Sitzung abgelaufen, 404 Dienst auf diesem Server nicht
eingerichtet, 413 Anfrage oder Datei zu groß, 429 Anfragelimit erreicht, 5xx
Mistral nicht erreichbar, jeder andere Status „Mistral lehnt die Anfrage ab“
mit dem Wortlaut der Antwort. Abgeschnittene Antworten (`finish_reason`
`length` oder `model_length`) und jedes andere unerwartete Ende werden am
Vorschlag gemeldet. Der Editor setzt selbst keine Grenze für die Länge der
Antwort: Eine feste Grenze schnitt lange Umwandlungen ab, zumal das
Nachdenken des Modells mitzählt. Setzt der Server eine (`LLM_MISTRAL_MAX_TOKENS`
in opencloud-compose), nennt der Prüfdialog sie.

Der Code liegt in `src/mistral.ts` (Adresse und Token, Client des SDK, Abruf
der Dienste und der Skills, Fehlermeldungen), `src/assistant.ts` (Systemvorgabe, Aktionen,
Dokumentarten, Aufbau der Anfrage, Senden), `src/AssistantPanel.vue`
(Seitenleiste, Prüfdialog), `src/officeText.ts` (Text aus Word- und
OpenDocument-Dateien), `src/documentService.ts` (Mistrals Dokumentendienst)
und `src/webSearch.ts` (Recherche mit der Suche des Servers oder Mistrals Websuche).

## Gemeinsames Bearbeiten (Yjs)

Die Route meldet den Editor beim AppWrapper für Yjs an
(`AppWrapperRoute(App, {yjs: {makeAdapter}})`, `src/index.ts`). Der AppWrapper
führt je Datei eine Yjs-Sitzung und reicht `ydoc`, `awareness` und `yjsStatus`
an den Editor.

- `src/yjs.ts`: Der Adapter legt den Typst-Quelltext in ein einziges `Y.Text`
  (`typst-source`); ein Merker (`typst-state`) hält fest, dass der Text aus der
  Datei gefüllt wurde, damit eine leere Datei nicht als ungefüllter Raum gilt.
  CodeMirror ist über `y-codemirror.next` an Text und `awareness` gebunden:
  Cursor und Auswahl der anderen erscheinen mit Namen. Rückgängig und
  Wiederholen (Knöpfe, Tastatur) laufen über den Yjs-UndoManager und nehmen
  nur die eigenen Eingaben zurück; ein übernommener Vorschlag des Assistenten
  ist ein eigener Schritt.
- Mit Sitzung meldet die Sitzung Inhalt und Dirty-Zustand an den AppWrapper;
  der Editor sendet dann kein `update:currentContent`. Ohne `ydoc` (null)
  arbeitet er wie bisher über `currentContent` und `update:currentContent`.
- Ohne `yjsServerUrl` in der Konfiguration von OpenCloud Web (kein Yjs-Dienst)
  läuft die Sitzung lokal (`useYjsSession`, web-pkg 8.3.0): Der AppWrapper
  legt trotzdem ein `Y.Doc` und eine `Awareness` an und füllt das Dokument
  sofort aus der Datei, es verbindet sich nur niemand. Dasselbe gilt für
  öffentliche Links und Dateien im Tresor. Der Editor läuft in OpenCloud also
  immer über das `Y.Doc`.
- `yjs` und `y-protocols/awareness` stellt der Host bereit (`externalModules`
  des Extension-SDK); sie werden nicht mitgebündelt, `y-codemirror.next`
  benutzt dieselbe Instanz. Im Repository stehen sie nur als
  Entwicklungsabhängigkeiten (Typen, Test-Harness).
- Der Harness (`?yjs=1`, `test/harness/yjs-checks.mjs`) stellt die Sitzung
  mit zwei verbundenen `Y.Doc` nach.

### Voraussetzung auf dem Server

Gemeinsam bearbeitet wird nur, wenn der Yjs-Dienst von OpenCloud läuft: In
opencloud-compose muss `yjs/yjs.yml` in `COMPOSE_FILE` stehen (das setzt auch
`yjsServerUrl` in der Konfiguration von OpenCloud Web). Im Editor ist nichts
einzustellen. Ohne den Dienst arbeitet jeder für sich wie bisher.

### Anzeige in der Leiste

- Verbindung aus `yjsStatus`: „Verbunden“, „Verbindet …“ oder „Getrennt“, mit
  Erklärung im Tooltip. Bei einer lokalen Sitzung (`local`: kein Yjs-Dienst,
  öffentlicher Link, Tresor) und ohne Sitzung erscheint nichts, wie in den
  Editoren von OpenCloud selbst.
- Anwesende aus `awareness` (Feld `user`, das der Yjs-Dienst jedem Teilnehmer
  aufprägt): ein Kreis je Person in ihrer Farbe (dieselbe wie ihr Cursor) mit
  den Initialen, der Name im Tooltip, die eigene Person zuerst. Mehrere Fenster
  derselben Person zählen einmal.
- Verbindungsabbruch oder nicht erreichbarer Dienst: Die Anzeige steht auf
  „Getrennt“, der Editor bleibt benutzbar und speichert wie gewohnt über den
  AppWrapper; die anderen sehen die Änderungen dann nicht sofort.

### Lesemodus und schreibgeschützte Dateien

- Im Lesemodus und bei schreibgeschützten Dateien wird kein eigener Cursor
  gemeldet, ein vorher gemeldeter wird zurückgezogen; Änderungen und Cursor der
  anderen kommen weiter an (`setSilent` in `src/yjs.ts`).
- Eine schreibgeschützte Instanz liest nur mit: CodeMirror ist schreibgeschützt,
  und ein Filter lässt nur Änderungen durch, die aus dem gemeinsamen Dokument
  kommen. Das gilt auch, wenn die Sitzung das Schreibrecht nachträglich nimmt
  (der AppWrapper sperrt den Editor, bis neu geladen wird).
- Nachgeladene Dateien des Projekts (`#import`, Bilder, Daten, Schriften)
  laufen nicht über Yjs: Sie werden wie bisher aus dem Space gelesen
  (`src/projectFiles.ts`).

### Wiki-Navigation

Der AppWrapper von OpenCloud (web-pkg 8.3.0) zeigt beim Wechsel der Route
seinen Ladebildschirm, baut die Sitzung für die neue Datei neu auf (neues
`Y.Doc`, neue `Awareness`; die alten werden zerstört) und hängt danach einen
neuen Editor ein. Der Editor verträgt außerdem den Wechsel bei laufender
Instanz: Die alte Bindung endet (Cursor zurückgezogen, Undo-Verlauf verworfen),
CodeMirror bekommt einen neuen Zustand aus dem neuen `Y.Doc`, und die Liste der
Anwesenden folgt der neuen `Awareness`. Der Harness prüft beide Wege.

### Öffentliche Links

Für Besucher eines öffentlichen Links läuft die Sitzung immer lokal
(`useYjsSession`: Der Yjs-Dienst prüft Benutzer-Tokens und kennt keine
Link-Tokens). Sie sehen den Stand der Datei beim Öffnen, keine Live-Änderungen
und keine Anwesenden; mit Schreibrecht speichern sie wie ohne Yjs-Dienst.
Was sie speichern, erreicht eine laufende Sitzung der angemeldeten Benutzer als
Änderung von außen, die der AppWrapper behandelt (übernehmen oder Konflikt
melden).

## Entwicklung

```sh
pnpm install
pnpm build          # Produktions-Build nach dist/web
pnpm run check      # Build + Typprüfung + Prüfung der Build-Dateien
```

## Smoke-Test

```sh
pnpm exec vite --config vite.harness.config.ts   # Port 5301
node test/harness/run-harness.mjs
```

Der Harness rendert das Beispieldokument, prüft die kompilierte Vorschau
(inkl. Mathematik, importierter Datei und Bild aus dem nachgebildeten Space –
und dass nur diese Dateien gelesen werden), die Syntaxhervorhebung, editiert
den Quelltext, verifiziert den AppWrapper-Kontrakt (`update:currentContent` +
`save`) und testet, dass Kompilierfehler und fehlende Dateien angezeigt,
im Quelltext markiert und wieder aufgeräumt werden.

`run-harness.mjs` prüft den Sprachserver außerdem über
`test/harness/lsp-checks.mjs`: Vervollständigung mit Dokumentation (auch aus
Space-Vorlagen und Paketen), Hover und Parameterhilfe, Definition im Dokument,
über Wiki-Navigation und mit Datei-Zeile-Hinweis, Formatieren mit genau einem
Undo (auch mit Yjs), die Startbedingungen, den Fallback bei Fehlern, die
Synchronisation mit Dokumentwechseln und dass Dateien und Paketarchive nicht
doppelt geladen werden.

Zur Bilderleiste prüft er gegen den nachgebildeten Space: Auflisten von
`bilder/`, Vorschaubilder, Einfügen per Klick (Menü: Schritt mit Foto oder
nur das Bild), die Meldung bei gelöschten
Bildern, Einfügen aus der Zwischenablage (mit Anlegen des Ordners), das
Ablegen eines großen Fotos mit verkleinerter Kopie und „Aus OpenCloud holen …“
mit nachgebildetem Dateidialog (bereinigter Name, Nummer bei gleichem Namen,
kleine Kopie, keine Kopie aus dem eigenen `bilder/`, Hinweise bei Fehlern, kein
Knopf ohne Schreibrecht).

Zu den Arbeitsanweisungen prüft er: Bausteine aus dem Einfügen-Menü (mit
Import der Vorlage und Anlegen der fehlenden Vorlage im Space), die Kurzhilfe,
„Neu aus Vorlage“ (Ordner, Dokument mit Kopf, `bilder/`), drei Schritte mit
Fotos ohne getippten Typst-Code und dass eine geänderte Akzentfarbe der Vorlage
im Dokument ankommt.

Zu den Präsentationen prüft er: „Neu aus Vorlage“ mit der Art „Präsentation“
(kein Feld für die Dokument-Nr., Vorlage im Space angelegt, Deckblatt und eine
Inhaltsfolie im Format 16:9), die Folienarten im Einfügen-Menü (je Baustein
eine Folie) und die Kurzhilfe. Dazu ein Video, das auf den Quelltext gezogen
wird: Datei unverändert und Vorschaubild in `bilder/`, eingefügte Videofolie
ohne Fehler, Kachel mit Abspielzeichen ohne eigene Kachel für das
Vorschaubild, „Nur das Video“.

Die Vorführung prüft `run-examples.mjs` mit `examples/praesentation/`: Start
bei der sichtbaren Folie, alle Tasten (auch Pos1, Ende, Zahl + Enter), Klick,
Wischen, Zähler, Schwarzschaltung, Steuerleiste nur bei Mausbewegung, die
Folie füllt Fenster in 16:10 und 4:3 im eigenen Seitenverhältnis, Escape
beendet; dazu die Überlagerung ohne Vollbild bei einer schreibgeschützten
Datei, der Einstieg „Präsentation vorführen“ und dass es den Knopf bei den
anderen Beispielen nicht gibt. Folie 6 des Beispiels hat ein Video
(`bilder/06-nahaufnahme.mp4`, VP9, weil Chromium in Playwright kein H.264
abspielt): Es liegt genau über dem Vorschaubild, läuft beim Erscheinen der
Folie, `K`, Klick und der Knopf der Steuerleiste halten es an und lassen es
weiterlaufen, Schwarzschaltung und Folienwechsel halten es an, zurück auf der
Folie läuft es von vorn.

Zu den eigenen Vorlagen prüft er: Ohne `/vorlagen/muster/` bietet der Dialog
genau die drei mitgelieferten Arten ohne Gruppen an; mit Musterdokumenten
(darunter das Beispiel aus `../examples`) listet er sie, fragt nur nach den
Angaben ihrer Platzhalter, legt das Dokument mit ersetzten und maskierten
Platzhaltern an, das Dokument kompiliert, eine eingebundene Vorlage, die im
Space fehlt, wird angelegt, und ein nicht lesbares Musterdokument wird
gemeldet.

Zur Oberfläche prüft er: Jeder Knopf hat ein eingebettetes Symbol und eine
Beschriftung für Screenreader und ist mit Tab erreichbar, das Baustein-Menü
schließt mit Escape, die Farben folgen den Theme-Variablen von OpenCloud
(`--oc-role-*`, hier ein dunkles Theme) und die Leiste bleibt bei 768 px
Breite bedienbar. Mit `HARNESS_SCREENSHOTS=test/harness/screenshots` legt er
Bildschirmfotos beider Modi ab.

Zum Assistenten prüft er gegen nachgebildete Mistral-Dienste, die der
Vite-Server unter `/llm/mistral` selbst beantwortet
(`test/harness/mock-gateway.ts`, kein echter Aufruf;
`test/harness/assistant-checks.mjs`): ohne `aiUrl` kein Knopf und kein Abruf;
beim Öffnen genau ein Abruf der Dienste, mit Token und ohne Inhalt; die Zeile
zum Ort der Daten mit dem Namen des Modells; nach „Abbrechen“ im Prüfdialog
ist nichts gesendet; der gesendete Request stimmt mit dem Text des Dialogs
überein, auch nach dem Bearbeiten; Übernehmen und vollständiges Rückgängig;
Verwerfen; Abbrechen während der Antwort (der Server sieht die getrennte
Verbindung); Warnung und „Nachbessern“ bei einem Vorschlag, der nicht
kompiliert; die Meldungen zu 401, 422, 400, 429 und 503; abgeschnittene und
unerwartet beendete Antworten; „Fehler beheben“ mit abwählbaren
Compiler-Meldungen; Bilder nur angekreuzt (die des Ausschnitts vorgewählt
und abwählbar, weitere aus `bilder/` wählbar und mit Namen im Request, die
kleine Kopie statt des Fotos, Hinweis ab neun Bildern, ohne Bilder in
`bilder/` keine Auswahl); Dateien aus dem (nachgebildeten)
Dateidialog von OpenCloud als Text, Bild und PDF, abwählbar und im Request
wie im Dialog gezeigt; eine Word-Datei mit ihrem Text und die Dokumentart mit
änderbarem Kontext; der Umgang mit den Dateien (Vorgabe in der Anfrage,
änderbar, nur mit Datei); ein PDF zählt nicht als Text und löst keine Warnung
zum Umfang aus; „Text auslesen“ (ein Aufruf beim Klick, im Format von Mistral
und mit Token; danach geht der Text mit statt der Datei; Bilder nach
`bilder/`; ein Scan als Bild; ohne den Dienst `ocr` kein Knopf); die
Recherche (Tabs „Datei“ und „Web“, nichts vor dem Klick, nur die Suchanfrage geht hin, Suchbegriff
während der Recherche, Ergebnis als Markdown mit Quellen, bearbeitet und
angekreuzt als `<recherche>` im Chat, abgewählt nicht, Abbrechen, Fehlermeldung
im Dialog, Quellen unter der Antwort, ohne die Dienste `search` und `web_search` kein
Abschnitt und keine Schnellaktion; gegen einen Server mit `search` die eigene
Suche: nur `{"query"}` an `/v1/search`, kein Aufruf der Conversations-API,
Treffer als Markdown und als `<recherche>` im Chat, Quellen als Links unter
der Antwort, Abbrechen neben dem Knopf und über den Dialog, Meldungen bei
429, 502 und 504, zu lange Suchanfrage, keine Treffer, Server nur mit
`search`; gegen den älteren Server der Rückfall auf `web_search`; Bilder des Ergebnisses erst beim Klick über
den Server geholt, nach `bilder/` gelegt und im Ergebnis umbenannt, ein
fehlendes mit Grund und als Adresse belassen); Screenshots (Strg+V im Dialog,
Text mit Bild in einem Textfeld bleibt Text, Ziehen, Aufnahme des Bildschirms
mit beendeter Aufnahme, Name vor dem Bild im Request, „Inhalt“ oder „Vorbild
für die Formatierung“, nach `bilder/` gelegt und im Request genannt, abgewählt
nicht, Entfernen) und Formatierungswünsche (Knöpfe fügen Zeilen hinzu und
nehmen sie heraus, eigener Text bleibt, Block im Request, „Senden“ schickt
genau das Gezeigte, ein neuer Dialog beginnt leer); das
Protokoll, die gemerkte Dokumentart und kein Assistent ohne den Dienst
`chat`; die Modellauswahl (kein Feld ohne Liste, das erste Modell vorgewählt,
das gewählte im Chat, die Recherche ohne Modellwahl, gemerkt, Rückfall bei
einem nicht mehr angebotenen Modell, das Suchmodell im Abschnitt der
Recherche); die Skills (Liste erst beim Öffnen des Assistenten und mit Token,
Text erst bei der Auswahl und nur einmal, Skill statt Dokumentart und Umgang
mit den Dateien, Text im Dialog und als Absatz der Anfrage, geändert gesendet,
gemerkt, „Ohne Skill“, Vorgabe bei „Datei nach Typst umwandeln …“, Hinweis
ohne Blockade bei einem Fehler des Texts und der Liste, ohne den Dienst
`skills` kein Abruf und die festen Texte wie bisher). Zu „Namen vorschlagen …“ (`checkImageNames`) prüft er: keine Aktion
ohne `ocr`, ohne `chat` und ohne Schreibrecht; Vorauswahl der kryptischen
Namen; nichts gesendet vor dem Klick; ein Aufruf des Dokumentendienstes je Bild
und eine Chat-Anfrage ohne Bilddaten; kein Vorschlag für ein Bild ohne Text;
ein geänderter Vorschlag wird übernommen, Datei und Verweis heißen neu, ein
abgewählter bleibt; Fehler von Dokumentendienst und Chat und eine Antwort ohne
Namensliste zeigen einen Hinweis und ändern nichts; Schließen trennt die
laufende Anfrage. Zu „Neu aus Vorlage“ mit einer Datei prüft er: Die Zeile gibt es nur
mit Assistent, die Datei lässt sich wählen und entfernen, und nach dem Anlegen
steht der Prüfdialog mit der Aktion „Datei in dieses Dokument übertragen“, dem
ganzen neuen Dokument und der Datei, ohne zweiten Dateidialog und ohne
Anfrage vor „Senden“; „Übernehmen“ ersetzt das ganze Dokument. Das läuft
einmal mit beibehaltenem Editor und einmal mit `?wrapper=remount`, bei dem
der Harness den Editor wie der `AppWrapper` von OpenCloud neu einhängt.

Die Beispiele aus `../examples` (Arbeitsanweisungen mit Fotos, Petition) prüft
ein zweiter Lauf gegen denselben Server: kein Kompilierfehler, erwartete
Seitenzahl, genau die erwarteten Dateien gelesen, PDF-Export.

```sh
node test/harness/run-examples.mjs
```

Für `montage-steuerung` legt der Lauf zusätzlich ein neues Foto nach `bilder/`
und prüft, dass es in der Bilderleiste erscheint und ein Klick mit der Wahl
„Als Schritt mit Foto“ einen Schritt mit dem Foto einfügt.

`node test/harness/measure-photos.mjs` misst Kompilierzeit und PDF-Größe mit
20 Fotos zu je 12 Megapixeln, als Originale und als verkleinerte Kopien, und
prüft die EXIF-Drehung (kein Teil der Testläufe).
