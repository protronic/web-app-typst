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
    Foto, Foto im Vollbild, Abschlussfolie), und die Kurzhilfe erklärt sie.
    Bei den beiden Foto-Folien ist der Dateiname markiert; dort den Namen
    eines Bildes aus `bilder/` eintragen.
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
- KI-Assistent (Claude, Mistral oder lokales Modell) über das LLM-Gateway des
  Servers, abgeschaltet ohne die Einstellung `aiUrl`: siehe
  [KI-Assistent](#ki-assistent)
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
- Vorschau und Leseansicht zeigen jede Seite als eigenes Blatt mit Abstand
- Über-Dialog mit Git-Commit des Builds (`TYPST_GIT_COMMIT` beim
  Docker-Build, siehe `build-web-extensions.sh` in
  [opencloud-compose](https://github.com/protronic/opencloud-compose))

## KI-Assistent

Schreib- und Typst-Hilfe in der Seitenleiste „Assistent“ (Knopf in der
Werkzeugleiste, nur im Bearbeiten-Modus), wahlweise mit Mistral, Claude oder
einem lokalen Modell. Welche Ziele es gibt, bestimmt das LLM-Gateway des
Servers (opencloud-compose: Modul `ai/llm-gateway.yml`).

**Einschalten und abschalten.** Der Assistent ist aus, solange `apps.yaml`
kein Gateway nennt:

```yaml
typst-editor:
  config:
    aiUrl: /llm
```

Ohne `aiUrl` gibt es keinen Knopf, keine Seitenleiste und keinen Abruf; zum
Abschalten die Zeile entfernen. Der Assistent bleibt auch aus, wenn das
Gateway keine Ziele anbietet oder nicht antwortet, wenn `aiUrl` auf einen
anderen Server zeigt und für schreibgeschützte Dokumente.

**Funktionen.** Schnellaktionen für die Auswahl, sonst für den Abschnitt an
der Schreibmarke: umformulieren, kürzen, korrigieren, übersetzen; eingefügten
Inhalt aus anderen Dokumenten (Word, PDF, Markdown, LaTeX, HTML) in Typst
umwandeln; Tabelle, Formel, Gliederung oder Vorlage aus einer Beschreibung
erzeugen; Fehler
beheben (mit den Meldungen des Compilers); für Arbeitsanweisungen Stichpunkte
ausformulieren, einheitlich formulieren und einen Sicherheitshinweis
vorschlagen. Dazu ein freies Eingabefeld. Das zuletzt gewählte Ziel merkt
sich der Browser (`localStorage`).

**Dokumentart als Kontext.** In der Seitenleiste und im Prüfdialog lässt sich
die Art des Dokuments wählen: Arbeitsanweisung, Montageanleitung,
Prüfanweisung, Elektronik-Dokumentation, Bedienungsanleitung, Präsentation oder ohne
Angabe. Die Gepflogenheiten dieser Dokumentart gehen als „Kontext zur Art des
Dokuments“ mit; der Text steht im Prüfdialog und ist dort änderbar. Die Wahl
merkt sich der Browser wie das Ziel. Die Texte stehen in `DOCUMENT_CONTEXTS`
(`src/assistant.ts`).

**Dateien aus OpenCloud als Kontext.** Im Dialog „Anfrage prüfen“ öffnet
„Datei aus OpenCloud hinzufügen …“ den Dateidialog von OpenCloud (derselbe
wie hinter „Öffnen“ im Dateimenü der Editoren, `FilePickerModal`), beginnend
im Ordner des Dokuments. Die gewählte Datei geht als Kontext mit, vor allem
zum Umwandeln nach Typst; die Schnellaktionen „Datei nach Typst umwandeln …“
und „Mit Datei als Vorlage schreiben …“ beginnen gleich mit dem Dateidialog.
Textdateien (`txt`, `md`, `tex`, `html`, `csv`, `json`, `xml`, `typ` und
ähnliche, bis 1 MB) stehen im Wortlaut im Dialog und sind dort änderbar.
Word- und OpenDocument-Dateien (`docx`, `odt`, bis 8 MB) gehen mit ihrem Text
mit, ebenfalls änderbar: Überschriften werden `#`-Zeilen, Listenpunkte `-`,
Tabellenzeilen `| a | b |`; Bilder und Formatierung fallen weg. Das Auslesen
läuft im Browser ohne weitere Abhängigkeit (`src/officeText.ts`). Bilder
(`png`, `jpg`, `gif`, `webp`) und PDF (bis 8 MB) gehen als Anhang mit. Jede
Datei ist einzeln abwählbar; gelesen wird sie erst nach der Wahl im
Dateidialog, gesendet erst mit „Senden“. PDF versteht nicht jedes Ziel (der
Dialog weist bei Mistral und Lokal darauf hin, das Gateway meldet es dann als
abgelehnte Anfrage). Ältere Office-Formate (`doc`) sowie Tabellen und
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

Das Gateway reicht Bilder an Mistral und das lokale Ziel als `image_url`
weiter, PDF als `file`-Teil im Format von OpenAI. Bilder verstehen damit alle
Modelle mit Bildeingabe; ob ein Anbieter den `file`-Teil annimmt, hängt von
ihm ab. Claude bekommt beides unverändert.

**Text auslesen (Mistrals Dokumentendienst).** Listet das Gateway den Dienst
`mistral-ocr` (opencloud-compose: gesetzter `LLM_MISTRAL_API_KEY`), bekommt
jedes gewählte PDF und jedes Bild den Knopf „Text auslesen (sendet die Datei
an Mistral)“. Der Dienst liest die Datei zu Markdown mit Überschriften, Listen
und Tabellen; dieser Text steht danach änderbar im Dialog und geht statt der
Datei mit. So lässt sich ein PDF mit jedem Ziel umwandeln, auch wenn dessen
Modell keine PDF liest. Enthält die Datei Bilder, legt „Bilder nach bilder/
legen“ sie neben das Dokument (`<Dateiname>-1.jpeg` …) und trägt die Namen in
den Text ein; ein Vorschlag kann sie dann mit `image("bilder/…")` einbinden.
„Wieder als Anhang senden“ verwirft den ausgelesenen Text.

Der Aufruf nutzt Mistrals eigenes SDK (`@mistralai/mistralai`, nur die
Funktion `ocrProcess`) und Format: `POST <aiUrl>/v1/ocr`, angemeldet wie alle
Anfragen mit dem Token von OpenCloud. Er geht beim Klick hinaus, also vor
„Senden“, genau einmal und steht im Protokoll der Sitzung
(`src/documentService.ts`).

**Im Internet recherchieren (Mistrals Websuche).** Bietet der Server die
Mistral-Dienste an (opencloud-compose: Container `mistral-services` im Modul
`ai/llm-gateway.yml`, gesetzter `LLM_MISTRAL_API_KEY`), hat der Prüfdialog
beim Ziel Mistral den Schalter „Im Internet recherchieren“. Er ist aus, außer
bei der Schnellaktion „Im Internet recherchieren …“, die mit Mistral und
eingeschalteter Suche beginnt. Mit dem Schalter sucht Mistral selbst mit
Begriffen aus der Anfrage im Internet; die Seitenleiste zeigt, wonach gerade
gesucht wird, und listet unter der Antwort die Quellen als Links. Die
Systemvorgabe verlangt Belege im Vorschlag als Fußnote mit Link. Mistral
berechnet die Suchen zusätzlich.

So eine Anfrage kann das Gateway nicht übersetzen. Sie geht deshalb mit
Mistrals eigenem SDK und Format an `POST <aiUrl>/mistral/v1/conversations`
(Conversations-API mit dem Werkzeug `web_search`). Der Container
`mistral-services` lässt nur diesen Endpunkt durch, setzt Modell, Werkzeuge
und Denkstufe selbst, lässt bei Mistral nichts speichern (`store: false`) und
fügt den Schlüssel hinzu. Der Prüfdialog zeigt die Anfrage in diesem Format;
„Genau zählen“ gibt es dafür nicht. Bilder gehen als `image_url` mit, PDF als
`document_url` (`src/webSearch.ts`).

**Datenfluss.**

1. Beim Öffnen des Editors fragt er einmal `GET <aiUrl>/v1/models` nach den
   Zielen und dem Dokumentendienst und, wenn Mistral dabei ist, einmal
   `GET <aiUrl>/mistral/v1/services` nach der Websuche. Das sind die
   einzigen Abrufe ohne Klick; sie enthalten nichts aus dem Dokument.
2. Jede Aktion öffnet zuerst den Dialog „Anfrage prüfen“. Er zeigt das Ziel
   und wohin die Daten gehen (Mistral: EU, Claude: USA, Lokal: im Haus), die
   Anweisung, die Dokumentart mit ihrem Kontext und den Ausschnitt des
   Dokuments (alle änderbar; Auswahl,
   Abschnitt, ganzes Dokument oder nichts), die Meldungen des Compilers und
   die Bilder des Ausschnitts (einzeln wählbar; Bilder gehen nur angekreuzt
   mit), die im Dateidialog von OpenCloud gewählten Dateien, die feste Systemvorgabe, die Anfrage im Wortlaut, den Umfang und
   Hinweise auf mitgehende Bilder und Dateien und auf sehr große Anfragen.
   Kontaktdaten lösen keinen Hinweis aus: Der Editor ist für geschultes
   Personal und Dokumente, die zur Veröffentlichung gedacht sind.
3. Erst „Senden“ schickt die Anfrage: `POST <aiUrl>/v1/messages` im
   Messages-Format von Anthropic mit Streaming, über das offizielle SDK
   `@anthropic-ai/sdk`, an den eigenen Server. Gesendet wird genau, was der
   Dialog zeigt; das Gateway fügt keinen Text hinzu. „Abbrechen“ sendet
   nichts. „Genau zählen“ im Dialog schickt denselben Inhalt an
   `<aiUrl>/v1/messages/count_tokens`; ohne diesen Klick wird der Umfang nur
   im Browser geschätzt. Geschätzt wird nur der Text; Bilder und PDF nennt
   der Dialog mit Anzahl und Größe, weil ein Ziel sie nach Bildgröße und
   Seitenzahl zählt und nicht nach der Dateigröße.
4. Angemeldet wird mit dem Zugriffstoken von OpenCloud
   (`Authorization: Bearer …`). Der OpenCloud-Proxy prüft den Benutzer und
   setzt den Schlüssel des Gateways ein; das Gateway reicht die Anfrage an
   den Anbieter des Ziels weiter. Im Browser liegt kein API-Schlüssel.
5. Die Antwort erscheint fortlaufend. „Abbrechen“ trennt die Verbindung; das
   Gateway beendet damit auch die Anfrage beim Anbieter.
6. Ein Vorschlag für das Dokument wird im Browser probeweise kompiliert und
   als Vorher-Nachher-Ansicht gezeigt, bei Kompilierfehlern mit Warnung.
   „Übernehmen“ setzt ihn als einen Bearbeitungsschritt ein (ein
   „Rückgängig“ nimmt ihn zurück), „Bearbeiten“ ändert ihn vorher,
   „Verwerfen“ lässt das Dokument unberührt, „Nachbessern“ öffnet den
   Prüfdialog mit dem bisherigen Vorschlag und einer neuen Anweisung
   (vorbelegt mit der Compiler-Meldung). Nichts wird von selbst nachgesendet,
   auch nicht nach einem Fehler.
7. Das „Protokoll dieser Sitzung“ in der Seitenleiste führt jede gesendete
   Anfrage mit Zeit, Ziel und Wortlaut. Es liegt nur im Arbeitsspeicher des
   Browsers und endet mit dem Schließen des Editors.

Es gibt keine Übertragung im Hintergrund und keine Vervollständigung beim
Tippen. Was der Anbieter mit den Daten macht (Speicherdauer, Training),
regelt der Vertrag mit dem Anbieter, nicht der Editor.

Meldungen des Gateways: 401 Sitzung abgelaufen, 400 Anfrage abgelehnt
(unbekanntes Ziel), 429 Anfragelimit erreicht, 5xx Anbieter nicht erreichbar.
Abgeschnittene Antworten und Ablehnungen des Modells (`stop_reason`) werden
am Vorschlag gemeldet.

Der Code liegt in `src/assistant.ts` (Systemvorgabe, Aktionen, Dokumentarten,
Aufbau der Anfrage, Aufrufe), `src/AssistantPanel.vue` (Seitenleiste,
Prüfdialog), `src/officeText.ts` (Text aus Word- und OpenDocument-Dateien),
`src/documentService.ts` (Mistrals Dokumentendienst) und `src/webSearch.ts`
(Anfragen mit Mistrals Websuche).

## Entwicklung

```sh
pnpm install
pnpm build          # Produktions-Build nach dist/web
pnpm run check      # Build + Typprüfung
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

Zur Bilderleiste prüft er gegen den nachgebildeten Space: Auflisten von
`bilder/`, Vorschaubilder, Einfügen per Klick (Menü: Schritt mit Foto oder
nur das Bild), die Meldung bei gelöschten
Bildern, Einfügen aus der Zwischenablage (mit Anlegen des Ordners) und das
Ablegen eines großen Fotos mit verkleinerter Kopie.

Zu den Arbeitsanweisungen prüft er: Bausteine aus dem Einfügen-Menü (mit
Import der Vorlage und Anlegen der fehlenden Vorlage im Space), die Kurzhilfe,
„Neu aus Vorlage“ (Ordner, Dokument mit Kopf, `bilder/`), drei Schritte mit
Fotos ohne getippten Typst-Code und dass eine geänderte Akzentfarbe der Vorlage
im Dokument ankommt.

Zu den Präsentationen prüft er: „Neu aus Vorlage“ mit der Art „Präsentation“
(kein Feld für die Dokument-Nr., Vorlage im Space angelegt, Deckblatt und eine
Inhaltsfolie im Format 16:9), die Folienarten im Einfügen-Menü (je Baustein
eine Folie) und die Kurzhilfe.

Zur Oberfläche prüft er: Jeder Knopf hat ein eingebettetes Symbol und eine
Beschriftung für Screenreader und ist mit Tab erreichbar, das Baustein-Menü
schließt mit Escape, die Farben folgen den Theme-Variablen von OpenCloud
(`--oc-role-*`, hier ein dunkles Theme) und die Leiste bleibt bei 768 px
Breite bedienbar. Mit `HARNESS_SCREENSHOTS=test/harness/screenshots` legt er
Bildschirmfotos beider Modi ab.

Zum Assistenten prüft er gegen ein nachgebildetes Gateway, das der
Vite-Server unter `/llm` selbst beantwortet (`test/harness/mock-gateway.ts`,
kein echter Aufruf; `test/harness/assistant-checks.mjs`): ohne `aiUrl` kein
Knopf und kein Abruf; Ziele vom Gateway, mit Token und ohne API-Schlüssel;
nach „Abbrechen“ im Prüfdialog ist nichts gesendet; der gesendete Request
stimmt mit dem Text des Dialogs überein, auch nach dem Bearbeiten; Ablauf mit
`claude` und `mistral`; Übernehmen und vollständiges Rückgängig; Verwerfen;
Abbrechen während der Antwort (das Gateway sieht die getrennte Verbindung);
Warnung und „Nachbessern“ bei einem Vorschlag, der nicht kompiliert; die
Meldungen zu 401, 400, 429 und 503; abgeschnittene und abgelehnte Antworten;
„Fehler beheben“ mit abwählbaren Compiler-Meldungen; Bilder nur angekreuzt;
Dateien aus dem (nachgebildeten) Dateidialog von OpenCloud als Text, Bild und
PDF, abwählbar und im Request wie im Dialog gezeigt; eine Word-Datei mit ihrem
Text und die Dokumentart mit änderbarem Kontext; der Umgang mit den Dateien
(Vorgabe in der Anfrage, änderbar, nur mit Datei); ein PDF zählt nicht als
Text und löst keine Warnung zum Umfang aus; „Text auslesen“ gegen den
nachgebildeten Dokumentendienst (ein Aufruf beim Klick, im Format von Mistral
und mit Token; danach geht der Text mit statt der Datei; Bilder nach
`bilder/`; ein Scan als Bild; ohne den Dienst kein Knopf); die Websuche gegen
die nachgebildeten Mistral-Dienste (nur bei Mistral und nur eingeschaltet, die
Anfrage im Format von Mistral wie im Dialog gezeigt, Suchbegriff während der
Antwort, Quellen als Links, Abbrechen, Fehlermeldung, ohne die Dienste kein
Schalter); das Protokoll, das gemerkte
Ziel und die gemerkte Dokumentart.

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
