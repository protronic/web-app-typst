# Beispiele

Dokumente, gegen die der Typst-Editor getestet wird. Der Ordner `examples/`
steht dabei für einen OpenCloud-Space: Jedes Beispiel liegt in einem eigenen
Ordner, Fotos und Bildschirmfotos im Unterordner `bilder/` daneben.

| Ordner | Dokument | Was es abdeckt |
|---|---|---|
| `montage-steuerung/` | Arbeitsanweisung: Kleinsteuerung in ein Wandgehäuse montieren, Klemmarbeiten | Schritte mit Foto und nummerierten Marken, Sicherheitshinweise, Werkzeug- und Materialliste, Klemmenplan, Abschlusskontrolle zum Abhaken |
| `pruefanleitung-kleinsteuerung/` | Prüfanleitung mit Prüfprotokoll für eine Kleinsteuerung | Prüftabellen mit Sollwert, Istwert und Bewertung, Fotos, ein Bildschirmfoto (PNG), Felder zum Ausfüllen, Unterschriften |
| `petition/` | Petition, zwei Seiten Fließtext | Ein Dokument, das außerhalb des Editors mit der Typst-Kommandozeile entstanden ist: eigene Funktionen, Kopf- und Fußzeile, Schriften, die der Editor nicht mitbringt |
| `hausschrift/` | Eine Seite mit vier Schriften | Eine Schrift aus dem Space (`vorlagen/schriften/`), eine mitgelieferte Schrift, die erst bei Bedarf lädt, und die Standardschriften für Text, Code und Formeln |
| `paket/` | Eine Seite mit einem Rahmen aus dem Paket `showybox` | Ein Paket aus Typst Universe (`#import "@preview/showybox:2.0.4"`). Im Test kommt das Archiv aus `typst-editor/test/harness/packages/` statt von `packages.typst.org` |
| `praesentation/` | Präsentation mit neun Folien (16:9) | Die Folienarten der Vorlage `vorlagen/praesentation.typ`: Deckblatt, Inhaltsfolie, Abschnittsfolie, Text neben Foto mit Marken, Foto im Vollbild, Video, eine Folie mit den Hervorhebungen (Kennzahlen, Status, Kernaussage), Abschlussfolie. Die Fotos in `bilder/` sind Kopien aus `montage-steuerung/bilder/`. Das Video `06-nahaufnahme.mp4` ist eine Fahrt in `05-fertig.jpg` hinein (5 s, VP9 in MP4), `06-nahaufnahme-vorschau.jpg` sein Bild nach einer Sekunde |
| `vorlagen/` | `praesentation.typ` | Vorlage für Präsentationen. Sie bindet `arbeitsanweisung.typ` ein und übernimmt daraus Farben, Schrift, `foto()` und `marke()`. Auch diese Datei liefert der Editor als Startfassung mit |
| `vorlagen/` | `arbeitsanweisung.typ` | Gemeinsame Vorlage der beiden Anweisungen; sie wird über einen Pfad außerhalb des Dokumentordners eingebunden. Der Editor liefert diese Datei als Startfassung mit und legt sie im Space unter `/vorlagen/arbeitsanweisung.typ` an, wenn dort keine liegt |
| `vorlagen/muster/` | `Besprechungsprotokoll.typ` | Musterdokument (eigene Vorlage) mit den Platzhaltern `{{titel}}`, `{{nummer}}`, `{{autor}}` und `{{datum}}`: Kopf aus `arbeitsanweisung.typ`, Teilnehmer, Themen, Beschlüsse als Tabelle, offene Punkte zum Abhaken. Der Smoke-Test des Editors (`run-harness.mjs`) legt daraus ein Dokument an |

Die Arbeitsanweisung und die Prüfanleitung sind Muster: Gerät, Werte und
Abläufe sind frei erfunden.

Eigene Vorlagen: Jede `.typ`-Datei im Ordner `/vorlagen/muster/` des Space ist
ein vollständiges Dokument, das „Neu aus Vorlage“ im Editor neben den
mitgelieferten Arten anbietet; beim Anlegen ersetzt der Editor die Platzhalter
und fragt nur nach den Angaben, die das Musterdokument verwendet. Ein
Musterdokument bindet Vorlagen mit ihrem Pfad im Space ein
(`#import "/vorlagen/arbeitsanweisung.typ": *`), und Platzhalter stehen am
besten zwischen Anführungszeichen (`titel: "{{titel}}"`), weil der Editor die
Werte für eine Typst-Zeichenkette maskiert.

## Fotos im Ordner `bilder/`

Der Hauptzweck des Editors ist die Dokumentation von Arbeitsanweisungen mit
Fotos und Bildschirmfotos. Die Beispiele legen dafür fest:

- Jede Anweisung hat einen eigenen Ordner; ihre Bilder liegen in `bilder/`.
- Das Dokument lädt ein Bild selbst und gibt es an die Vorlage weiter:
  `#schritt(bild: image("bilder/01-gehaeuse.jpg"), marken: ((50%, 34%),))[Titel][Text]`.
- Eine Marke ist ein Paar aus x und y in Prozent der Bildbreite und Bildhöhe.
  `#marke(1)` verweist im Text auf die Marke.

Die Bilder hier sind gezeichnete Platzhalter (1600 × 1200 Pixel, JPEG; das
Bildschirmfoto als PNG). `typst-editor/test/harness/make-example-images.mjs`
erzeugt sie neu. Echte Fotos ersetzen sie unter demselben Dateinamen.

## Bausteine der Vorlage

`vorlagen/arbeitsanweisung.typ` stellt bereit:

| Baustein | Zweck |
|---|---|
| `anweisung` | Dokumentrahmen: Kopf mit Dokument-Nr., Version und Freigabe, Kopf- und Fußzeile |
| `hinweis` | Sicherheits- oder Sachhinweis mit Signalwort (`gefahr`, `warnung`, `vorsicht`, `hinweis`) |
| `schritt` | Nummerierter Arbeitsschritt, auf Wunsch mit Foto und Marken |
| `foto`, `bildblock` | Foto mit Marken, allein oder mit Erläuterung daneben |
| `marke` | Runde Nummer im Text |
| `pruefungen` | Prüftabelle mit Sollwert, Istwert und Bewertung; die Nummern laufen durch das ganze Dokument |
| `gruppe` | Überschrift, Text und Tabelle, die beim Seitenumbruch zusammenbleiben |
| `abhaken`, `ausfuellen`, `unterschriften` | Liste zum Abhaken, Felder zum Ausfüllen, Unterschriftenzeile |

`vorlagen/praesentation.typ` stellt für Folien bereit (eine Seite ist eine
Folie, 25,4 cm × 14,29 cm):

| Baustein | Zweck |
|---|---|
| `praesentation` | Dokumentrahmen und Deckblatt: Titel, Untertitel, Autor, Datum, Anlass |
| `folie` | Inhaltsfolie mit schmaler Kopfzeile (Titel, Logo) und dünner Fußzeile (Kurztitel, Autor, Fortschrittsbalken und Nummer) |
| `abschnitt` | Abschnittsfolie mit Nummer, die von selbst weiterzählt |
| `fotofolie` | Text links, Foto mit Marken rechts |
| `vollbild` | Foto über die ganze Folie mit kurzer Beschriftung |
| `videofolie` | Video aus `bilder/` unter dem Folientitel; Vorschau und PDF zeigen das Vorschaubild, die Vorführung im Editor spielt das Video ab |
| `video` | Ein Video in einer anderen Folie, mit `breite` und `hoehe` |
| `betont`, `markiert`, `status` | Hervorhebungen im Text: Akzentfarbe, Textmarker, Etikett „offen“/„läuft“/„erledigt“ |
| `kernaussage`, `kennzahlen` | Botschaft der Folie im Kasten, große Zahlen mit Beschriftung |
| `zahlen-und-status` | Show-Regel: Zahlen mit Einheit und die Wörter „offen“/„erledigt“ färben sich von selbst |
| `abschluss` | Abschlussfolie mit Kontakt |

Kopfzeile höchstens 10 %, Fußzeile höchstens 5 % der Folienhöhe; Fließtext
18 pt, Folientitel 24 pt. Das Logo ist ein Platzhalter: Die Datei nach
`/vorlagen/` legen und in der Vorlage `#let logo-bild = image("logo.svg")`
eintragen (`logo-deckblatt` für eine helle Fassung auf dem Deckblatt). Farben
und Schrift kommen aus `arbeitsanweisung.typ`.

## Test

Der Test öffnet jedes Beispiel im echten Editor, so wie OpenCloud es täte, und
prüft: kein Kompilierfehler, die erwartete Seitenzahl, genau die erwarteten
Dateien aus dem Space gelesen, PDF-Export funktioniert. Beim Paket-Beispiel
zusätzlich: Das Paket wird beim zweiten Öffnen nicht erneut geladen, und ohne
Netz oder bei unbekannter Version erscheint eine verständliche Meldung.

```sh
cd typst-editor
pnpm exec vite --config vite.harness.config.ts    # Port 5301
node test/harness/run-examples.mjs                # alle Beispiele
node test/harness/run-examples.mjs --out /tmp/pdf # PDFs des Editors zum Ansehen
node test/harness/run-examples.mjs --update       # Referenz-PDFs neu schreiben
```

Neben jeder Quelle liegt ein PDF als Referenz:

- `montage-steuerung.pdf`, `pruefanleitung-kleinsteuerung.pdf`, `praesentation.pdf` und `hausschrift.pdf` sind der
  Export des Editors (`--update` schreibt sie neu).
- `petition.pdf` stammt aus der Typst-Kommandozeile (Typst 0.15, Schriften
  Inter und Libertinus Serif) und bleibt unverändert.

## Vorlagen-Space

Mit der Einstellung `templateSpace` (siehe `typst-editor/README.md`) liegt
der Ordner `vorlagen/` in einem eigenen Space und gilt für alle Spaces. Der
Test stellt das nach: Mit `examples.html?templateSpace=Vorlagen` hat der
Space des Dokuments keinen Ordner `vorlagen/`, er liegt in einem zweiten
Space „Vorlagen“. Geprüft wird an drei Beispielen, dass Vorlage und
Schriften von dort kommen, die Fotos aus dem Space des Dokuments, und dass
eine Vorlage, die nur der Space des Dokuments hat (`&own=/vorlagen/…`),
dort gefunden wird.

## Schriften

Der Editor liefert die Schriften der Typst-Kommandozeile mit (Libertinus
Serif, New Computer Modern mit Mathematik, DejaVu Sans Mono) und dazu DejaVu
Sans, DejaVu Serif und DejaVu Math TeX Gyre. Damit hat die Petition im Editor
wie in der Referenz zwei Seiten. Inter fehlt weiterhin: Überschriften und
Fußzeile der Petition und der beiden Anweisungen erscheinen in DejaVu Sans,
dem letzten Eintrag ihrer Schriftliste, und der Editor meldet „Schrift fehlt:
inter, arial, liberation sans“.

Eigene Schriften liegen im Space unter `vorlagen/schriften/` (TTF, OTF). Der
Dateiname beginnt mit dem Namen der Schrift: `AtkinsonHyperlegible-Bold.ttf`
gehört zu `font: "Atkinson Hyperlegible"`. Das Beispiel `hausschrift/` nutzt
die beiden Dateien dort (Atkinson Hyperlegible, SIL Open Font License,
`OFL.txt`).
