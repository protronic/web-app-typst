// Vorlage für Arbeitsanweisungen und Prüfanleitungen mit Fotos
//
//   #import "../vorlagen/arbeitsanweisung.typ": *
//   #show: anweisung.with(art: "Arbeitsanweisung", nummer: "AA-001", titel: [Titel])
//
// Fotos und Bildschirmfotos liegen im Ordner `bilder/` neben dem Dokument.
// Sie werden im Dokument selbst geladen und als Inhalt übergeben:
//
//   #schritt(bild: image("bilder/01.jpg"), marken: ((50%, 30%),))[Titel][Text]
//
// Ein Dateiname als Text würde relativ zu dieser Vorlage gesucht, nicht relativ
// zum Dokument.

// ── Gestaltung ──────────────────────────────────────────────────────────
#let akzent = rgb("#0b4f6c")
#let akzent-hell = rgb("#eef4f7")
#let grau = rgb("#5b6670")
#let linie = rgb("#c9d3da")

// Die erste installierte Schrift der Liste wird verwendet.
#let sans = ("Inter", "Arial", "Liberation Sans", "DejaVu Sans")

// Signalwörter und Farben in Anlehnung an ISO 3864
#let signale = (
  gefahr: (farbe: rgb("#c62828"), wort: "GEFAHR"),
  warnung: (farbe: rgb("#d9620a"), wort: "WARNUNG"),
  vorsicht: (farbe: rgb("#a57c00"), wort: "VORSICHT"),
  hinweis: (farbe: rgb("#1565c0"), wort: "HINWEIS"),
)

// ── Bausteine ───────────────────────────────────────────────────────────

// Sicherheits- oder Sachhinweis mit Signalwort
#let hinweis(art: "hinweis", titel: none, body) = {
  let signal = signale.at(art)
  block(
    width: 100%,
    breakable: false,
    below: 1.2em,
    fill: signal.farbe.lighten(91%),
    stroke: (left: 3pt + signal.farbe),
    inset: (left: 1em, right: 0.8em, y: 0.8em),
    {
      set par(spacing: 0.6em)
      text(weight: 700, fill: signal.farbe, signal.wort)
      if titel != none {
        h(0.7em)
        text(weight: 600, titel)
      }
      parbreak()
      body
    },
  )
}

// Runde Nummer, wie sie als Marke auf einem Foto sitzt
#let kreis(n, groesse: 1.5em) = box(
  width: groesse,
  height: groesse,
  radius: 50%,
  fill: akzent,
  stroke: 1pt + white,
  align(center + horizon, text(font: sans, size: 0.62 * groesse, weight: 700, fill: white, str(n))),
)

// Dieselbe Nummer als Verweis im Text. Sie belegt nur die Höhe einer
// Textzeile, damit Zeilen mit Marke nicht weiter auseinanderrücken.
#let marke(n) = box(width: 1.45em, height: 0.72em, place(center + horizon, kreis(n, groesse: 1.3em)))

// Foto mit nummerierten Marken. Jede Marke ist ein Paar (x, y) in Prozent
// der Bildbreite und Bildhöhe, gemessen von links oben.
#let foto(bild, marken: (), beschriftung: none) = {
  let inhalt = {
    set image(width: 100%)
    bild
  }
  layout(size => {
    let breite = size.width
    let hoehe = measure(width: breite, inhalt).height
    block(width: breite, height: hoehe, clip: true, radius: 3pt, stroke: 0.5pt + linie, {
      inhalt
      for (i, position) in marken.enumerate() {
        place(
          top + left,
          dx: position.at(0) * breite - 0.75em,
          dy: position.at(1) * hoehe - 0.75em,
          kreis(i + 1),
        )
      }
    })
  })
  if beschriftung != none {
    v(-0.5em)
    text(size: 8pt, fill: grau, beschriftung)
  }
}

// Nummerierter Arbeitsschritt, auf Wunsch mit Foto rechts daneben
#let schritt-nummer = counter("anweisung-schritt")
#let schritt(titel, body, bild: none, marken: (), bildbreite: 44%) = {
  schritt-nummer.step()
  let nummer = box(
    width: 1.7em,
    height: 1.7em,
    radius: 3pt,
    fill: akzent,
    align(center + horizon, text(weight: 700, fill: white, context schritt-nummer.display())),
  )
  let beschreibung = {
    text(size: 10.5pt, weight: 700, titel)
    parbreak()
    body
  }
  block(
    width: 100%,
    breakable: false,
    below: 1.6em,
    if bild == none {
      grid(columns: (2.4em, 1fr), nummer, beschreibung)
    } else {
      grid(
        columns: (2.4em, 1fr, bildbreite),
        column-gutter: (0pt, 1.2em),
        nummer, beschreibung, foto(bild, marken: marken),
      )
    },
  )
}

// Foto links, Erläuterung rechts (ohne Schrittnummer)
#let bildblock(bild, body, marken: (), bildbreite: 46%) = block(
  width: 100%,
  breakable: false,
  below: 1.4em,
  grid(
    columns: (bildbreite, 1fr),
    column-gutter: 1.2em,
    foto(bild, marken: marken), body,
  ),
)

// Kästchen zum Ankreuzen
#let kaestchen = box(width: 0.95em, height: 0.95em, baseline: 12%, radius: 1.5pt, stroke: 0.7pt + grau)

// Liste zum Abhaken
#let abhaken(..punkte) = block(below: 1.4em, grid(
  columns: (1.7em, 1fr),
  row-gutter: 0.75em,
  ..punkte.pos().map(punkt => (kaestchen, punkt)).flatten(),
))

// Prüfschritte mit Sollwert, freiem Feld für den Istwert und Bewertung.
// Jede Zeile ist ein Paar (Prüfung, Sollwert); die Nummern laufen über alle
// Tabellen des Dokuments weiter.
#let pruef-nummer = counter("anweisung-pruefschritt")
#let pruefungen(..zeilen) = table(
  columns: (2.6em, 1fr, 12em, 5.5em, 6.2em),
  align: (center, left, left, left, center),
  table.header([Nr.], [Prüfung], [Sollwert], [Istwert], [i.O. #h(0.5em) n.i.O.]),
  ..zeilen
    .pos()
    .map(zeile => (
      {
        pruef-nummer.step()
        context pruef-nummer.display()
      },
      zeile.at(0),
      zeile.at(1),
      [],
      [#kaestchen #h(1.3em) #kaestchen],
    ))
    .flatten(),
)

// Abschnitt, der beim Seitenumbruch zusammenbleibt: Überschrift, Text,
// Foto und Tabelle einer Prüfgruppe
#let gruppe(titel, body) = block(width: 100%, breakable: false, below: 1.5em, {
  heading(level: 2, titel)
  body
})

// Beschriftete Felder zum Ausfüllen von Hand
#let ausfuellen(spalten: 3, ..namen) = block(above: 1.3em, below: 1.4em, grid(
  columns: (1fr,) * spalten,
  column-gutter: 1.4em,
  row-gutter: 1.1em,
  ..namen
    .pos()
    .map(name => stack(
      spacing: 1.7em,
      text(size: 7.5pt, fill: grau, name),
      line(length: 100%, stroke: 0.5pt + grau),
    )),
))

// Unterschriftenzeile
#let unterschriften(..felder) = block(breakable: false, above: 2.2em, grid(
  columns: (1fr,) * felder.pos().len(),
  column-gutter: 1.6em,
  ..felder
    .pos()
    .map(feld => stack(
      spacing: 0.5em,
      v(1.2cm),
      line(length: 100%, stroke: 0.5pt + grau),
      text(size: 8pt, fill: grau, feld),
    )),
))

// ── Dokumentrahmen ──────────────────────────────────────────────────────
#let anweisung(
  art: "Arbeitsanweisung",
  nummer: "",
  titel: [],
  untertitel: none,
  version: "1.0",
  datum: "",
  erstellt: "",
  geprueft: "",
  freigegeben: "",
  muster: false,
  body,
) = {
  set document(title: titel)

  set page(
    paper: "a4",
    margin: (x: 2cm, top: 2.5cm, bottom: 2.4cm),
    header: {
      set text(font: sans, size: 8pt, fill: grau)
      grid(
        columns: (1fr, auto),
        [#upper(art) #sym.dot.c #nummer], [Version #version],
      )
      v(-0.55em)
      line(length: 100%, stroke: 0.4pt + linie)
    },
    footer: context {
      set text(font: sans, size: 7.5pt, fill: grau)
      line(length: 100%, stroke: 0.4pt + linie)
      v(-0.35em)
      grid(
        columns: (1fr, auto),
        [Ausdrucke unterliegen nicht dem Änderungsdienst.],
        [Seite #counter(page).display() von #counter(page).final().first()],
      )
    },
  )

  set text(font: sans, size: 10pt, lang: "de", region: "DE")
  set par(justify: false, leading: 0.68em, spacing: 1em)
  set list(marker: text(fill: akzent, sym.square.filled.tiny), indent: 0.2em)
  set enum(indent: 0.2em)

  show heading.where(level: 1): it => block(above: 1.9em, below: 1em, sticky: true)[
    #set text(size: 12pt, weight: 700, fill: akzent)
    #grid(
      columns: (auto, 1fr),
      column-gutter: 0.8em,
      align: horizon,
      it.body, line(length: 100%, stroke: 0.6pt + linie),
    )
  ]
  show heading.where(level: 2): it => block(above: 1.5em, below: 0.8em, sticky: true, text(
    size: 10.5pt,
    weight: 700,
    it.body,
  ))

  set table(
    inset: (x: 0.6em, y: 0.55em),
    stroke: (x, y) => (
      top: if y == 0 { 0.9pt + akzent } else { 0.5pt + linie },
      bottom: 0.5pt + linie,
    ),
    fill: (x, y) => if y == 0 { akzent-hell },
  )
  show table.cell.where(y: 0): set text(size: 8.5pt, weight: 700, fill: akzent)
  // Tabellen werden nicht über einen Seitenumbruch geteilt.
  show table: set block(breakable: false)

  // Kopf
  let feld(name, wert) = stack(
    spacing: 0.55em,
    text(size: 7.5pt, fill: grau, name),
    text(weight: 600, wert),
  )
  block(below: 1.6em, {
    set par(leading: 0.5em, spacing: 0pt)
    text(size: 8.5pt, weight: 700, tracking: 0.2em, fill: akzent, upper(art))
    v(1.1em)
    text(size: 19pt, weight: 700, titel)
    if untertitel != none {
      v(1.1em)
      text(size: 11pt, fill: grau, untertitel)
    }
    v(1.5em)
    block(
      width: 100%,
      stroke: (top: 0.6pt + linie, bottom: 0.6pt + linie),
      inset: (y: 0.9em),
      grid(
        columns: (1fr, 1fr, 1fr),
        column-gutter: 1em,
        row-gutter: 1em,
        feld("Dokument-Nr.", nummer), feld("Version", version), feld("Stand", datum),
        feld("Erstellt", erstellt), feld("Geprüft", geprueft), feld("Freigegeben", freigegeben),
      ),
    )
  })

  if muster {
    hinweis(titel: [Musterdokument])[
      Gerät, Werte und Abläufe sind frei erfunden und dienen als Beispiel für
      Aufbau und Gestaltung. Für echte Arbeiten gelten die Unterlagen des
      Herstellers und die Vorgaben des Betriebs.
    ]
  }

  body
}
