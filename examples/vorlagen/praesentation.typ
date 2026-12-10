// Vorlage für Präsentationen (Folien 16:9)
//
//   #import "/vorlagen/praesentation.typ": *
//   #show: praesentation.with(titel: "Titel", autor: "Name", datum: "02.12.2026")
//
//   #folie[Folientitel][
//     - Erster Punkt
//   ]
//
// Eine Seite ist eine Folie; jeder Baustein unten erzeugt genau eine Folie.
// Die Vorlage bindet `arbeitsanweisung.typ` aus demselben Ordner ein und
// übernimmt daraus Farben, Schrift, `foto()` und `marke()`. Alle Bausteine
// der Arbeitsanweisung stehen im Dokument ebenfalls zur Verfügung.
//
// Fotos liegen im Ordner `bilder/` neben dem Dokument und werden im Dokument
// selbst geladen: `#fotofolie(image("bilder/01.jpg"))[Titel][Text]`.

#import "arbeitsanweisung.typ": *

// ── Gestaltung ──────────────────────────────────────────────────────────

// Format: 25,4 cm × 14,29 cm (16:9). Kopf höchstens 10 % der Höhe, Fuß
// höchstens 5 %; der Rest gehört dem Inhalt.
#let folie-breite = 25.4cm
#let folie-hoehe = 14.29cm
#let rand-x = 1.4cm
#let kopf-hoehe = 1.43cm
#let fuss-hoehe = 0.71cm

// Logo: Datei nach /vorlagen/ legen und hier eintragen, etwa
//   #let logo-bild = image("logo.svg")
// `logo-deckblatt` steht auf der Farbfläche des Deckblatts (helle Fassung).
// Solange nichts eingetragen ist, steht ein Platzhalter da.
#let logo-bild = none
#let logo-deckblatt = none

#let logo(hoehe, farbe: akzent) = {
  let bild = if farbe == white and logo-deckblatt != none { logo-deckblatt } else { logo-bild }
  if bild != none {
    box(height: hoehe, {
      set image(height: hoehe)
      bild
    })
  } else {
    box(
      height: hoehe,
      inset: (x: 0.35em),
      radius: 2pt,
      stroke: (paint: farbe, thickness: 0.8pt, dash: "dashed"),
      align(horizon, text(font: sans, size: hoehe * 0.55, weight: 700, tracking: 0.06em, fill: farbe, "LOGO")),
    )
  }
}

// Leere Angaben ("", none, []) entfallen.
#let _leer(wert) = wert == none or wert == "" or wert == []

// Titel, Kurztitel und Autor für die Fußzeile, gesetzt von `praesentation`.
#let _angaben = state("praesentation-angaben", (kurztitel: [], autor: []))

// Schmale Kopfzeile: Folientitel links, kleines Logo rechts, darunter eine
// dünne Linie in der Akzentfarbe über die ganze Breite (nicht auf Abschnitts-
// und Abschlussfolien).
#let _kopf(titel, linie: true) = {
  set text(font: sans)
  block(width: 100%, height: kopf-hoehe, {
    place(left + horizon, dy: 0.05cm, text(size: 24pt, weight: 700, fill: black.lighten(15%), titel))
    place(right + horizon, dy: 0.05cm, logo(0.55cm))
    if linie { place(bottom + left, dx: -rand-x, line(length: folie-breite, stroke: 1.2pt + akzent)) }
  })
}

// Foliennummer mit kleinem Fortschrittsbalken davor: wie weit der Vortrag ist.
#let _seitenangabe = context {
  let n = counter(page).get().first()
  let gesamt = calc.max(counter(page).final().first(), 1)
  let breite = 2.2cm
  let dicke = 2.4pt
  grid(
    columns: (breite, auto),
    column-gutter: 0.3cm,
    align: (left + horizon, right + horizon),
    box(width: breite, height: dicke, radius: dicke / 2, fill: linie, clip: true,
      box(width: breite * calc.min(n / gesamt, 1), height: dicke, radius: dicke / 2, fill: akzent)),
    counter(page).display(),
  )
}

// Dünne Fußzeile: Kurztitel und Autor links, Fortschritt und Foliennummer rechts.
#let _fuss = context {
  set text(font: sans, size: 8pt, fill: grau)
  let angaben = _angaben.get()
  let links = (angaben.kurztitel, angaben.autor).filter(wert => not _leer(wert))
  block(width: 100%, height: fuss-hoehe, {
    place(top + left, dx: -rand-x, line(length: folie-breite, stroke: 0.5pt + linie))
    place(left + horizon, links.join[ #sym.dot.c ])
    place(right + horizon, _seitenangabe)
  })
}

// Inhalt einer Folie: große Schrift für den Beamer, Aufzählung in der
// Akzentfarbe.
#let _inhalt(body) = {
  set text(size: 18pt)
  set par(leading: 0.55em, spacing: 0.9em)
  set list(marker: text(fill: akzent, sym.bullet), indent: 0.1em, body-indent: 0.5em, spacing: 0.75em)
  set enum(indent: 0.1em, body-indent: 0.5em, spacing: 0.75em)
  body
}

// ── Hervorhebungen ──────────────────────────────────────────────────────
// Für einzelne Wörter, Zahlen und Botschaften im Folientext, sparsam:
//
//   #betont[Text]          fett in der Akzentfarbe: das Wichtigste im Satz
//   #markiert[Text]        Textmarker hinter dem Text
//   #status("offen")       kleines Etikett: "offen", "läuft", "erledigt";
//                          anderer Text mit eigener Farbe: #status("geplant", farbe: grau)
//   #kernaussage[Text]     Kasten mit Akzentbalken: die Botschaft der Folie
//   #kennzahlen(([98 %], [Ausbeute]), ([12 h], [Aufwand je Gerät]))
//                          große Zahlen mit Beschriftung nebeneinander
//   #show: zahlen-und-status
//                          (einmal nach dem Deckblatt) färbt Zahlen mit Einheit
//                          (12 h, 80 %, 450 €, 3 Tage) in der Akzentfarbe, die
//                          Wörter „offen“ rot und „erledigt“ grün.
// Farben der Hervorhebungen: Textmarker und Linie über den Kennzahlen.
#let markerfarbe = akzent.lighten(80%)
#let schmuckfarbe = akzent

#let farbe-offen = rgb("#c0392b")
#let farbe-laeuft = rgb("#c77c02")
#let farbe-erledigt = rgb("#2e7d32")
#let _status-farben = (
  "offen": farbe-offen,
  "läuft": farbe-laeuft,
  "in arbeit": farbe-laeuft,
  "erledigt": farbe-erledigt,
  "fertig": farbe-erledigt,
)

#let betont(body) = text(fill: akzent, weight: 700, body)

#let markiert(body) = highlight(
  fill: markerfarbe,
  top-edge: "ascender",
  bottom-edge: "descender",
  extent: 0.1em,
  radius: 2pt,
  body,
)

#let status(wert, farbe: auto) = {
  let schluessel = if type(wert) == str { lower(wert) } else { none }
  let f = if farbe != auto { farbe } else { _status-farben.at(schluessel, default: grau) }
  // outset statt inset in der Höhe: das Etikett macht die Zeile nicht höher.
  box(
    inset: (x: 0.5em),
    outset: (y: 0.25em),
    radius: 0.7em,
    fill: f.lighten(88%),
    stroke: 0.6pt + f.lighten(35%),
    text(font: sans, size: 0.7em, weight: 700, tracking: 0.04em, fill: f, upper(wert)),
  )
}

#let kernaussage(body) = block(
  width: 100%,
  inset: (left: 0.6cm, right: 0.5cm, y: 0.4cm),
  fill: akzent-hell,
  stroke: (left: 4pt + akzent),
  radius: (right: 4pt),
  text(font: sans, size: 21pt, weight: 700, fill: akzent.darken(10%), body),
)

#let kennzahlen(..paare) = {
  let werte = paare.pos()
  grid(
    columns: (1fr,) * werte.len(),
    column-gutter: 0.8cm,
    ..werte.map(((zahl, beschriftung)) => block(
      width: 100%,
      inset: (top: 0.3cm),
      stroke: (top: 2.5pt + schmuckfarbe),
      stack(
        spacing: 0.3cm,
        text(font: sans, size: 34pt, weight: 700, fill: akzent, top-edge: "cap-height", bottom-edge: "baseline", zahl),
        text(font: sans, size: 13pt, fill: grau, beschriftung),
      ),
    )),
  )
}

#let zahlen-und-status(body) = {
  show regex("\\d[\\d.,]*\\s?(h\\b|%|€|Std\\.|Tage?\\b|Wochen?\\b)"): set text(fill: akzent, weight: 700)
  show regex("\\b[Oo]ffen\\b"): set text(fill: farbe-offen, weight: 700)
  show regex("\\b[Ee]rledigt\\b"): set text(fill: farbe-erledigt, weight: 700)
  body
}

// ── Folienarten ─────────────────────────────────────────────────────────

// Inhaltsfolie: Titel in der Kopfzeile, darunter Aufzählung oder Text.
#let folie(titel, body) = page(header: _kopf(titel))[
  #v(0.45cm)
  #_inhalt(body)
]

// Abschnittsfolie: große Nummer, die von selbst weiterzählt, und Titel.
#let abschnitt-nummer = counter("praesentation-abschnitt")
#let abschnitt(titel) = page(header: _kopf([], linie: false))[
  #abschnitt-nummer.step()
  #set text(font: sans)
  #align(horizon, pad(left: 1.4cm, stack(
    text(
      size: 80pt,
      weight: 400,
      fill: akzent-hell,
      stroke: 1.4pt + akzent,
      top-edge: "cap-height",
      bottom-edge: "baseline",
      context {
        let n = abschnitt-nummer.get().first()
        if n < 10 { "0" + str(n) } else { str(n) }
      },
    ),
    v(0.35cm),
    box(width: 2.4cm, height: 0.12cm, fill: akzent),
    v(0.6cm),
    text(size: 34pt, weight: 700, fill: black.lighten(15%), titel),
  )))
]

// Text links, Foto mit nummerierten Marken rechts. Ein hohes Foto wird so
// weit verkleinert, dass es auf die Folie passt.
#let fotofolie(bild, titel, body, marken: (), bildbreite: 52%) = page(header: _kopf(titel))[
  #v(0.45cm)
  #grid(
    columns: (1fr, bildbreite),
    column-gutter: 1cm,
    _inhalt(body),
    layout(platz => {
      let probe = {
        set image(width: platz.width)
        bild
      }
      let hoehe = measure(probe).height
      let frei = folie-hoehe - kopf-hoehe - fuss-hoehe - 0.9cm
      let breite = if hoehe > frei { platz.width * (frei / hoehe) } else { platz.width }
      align(right, box(width: breite, foto(bild, marken: marken)))
    }),
  )
]

// Foto über die ganze Folie, darunter eine kurze Beschriftung.
#let vollbild(bild, beschriftung) = page(margin: 0pt, header: none, footer: none)[
  #let leiste = 1.25cm
  #stack(
    block(width: 100%, height: folie-hoehe - leiste, clip: true, {
      set image(width: 100%, height: 100%, fit: "cover")
      bild
    }),
    block(width: 100%, height: leiste, inset: (x: rand-x), {
      set text(font: sans)
      place(left + horizon, text(size: 18pt, beschriftung))
      place(right + horizon, text(size: 8pt, fill: grau, _seitenangabe))
    }),
  )
]

// ── Videos ──────────────────────────────────────────────────────────────
// Ein Video (MP4) aus `bilder/`, der Pfad zählt vom Dokument aus:
//
//   #videofolie("bilder/ablauf.mp4", vorschau: image("bilder/ablauf-vorschau.jpg"))[Titel]
//   #video("bilder/ablauf.mp4", vorschau: image("bilder/ablauf-vorschau.jpg"), breite: 60%)
//
// Typst spielt keine Videos ab: Vorschau und PDF zeigen das Vorschaubild mit
// einem Abspielzeichen, ohne Vorschaubild eine dunkle Fläche im Format
// `format`. Beim Vorführen im Typst-Editor läuft an dieser Stelle das Video.
// Die Bilderleiste legt das Vorschaubild beim Hochladen selbst an.
//   autostart: läuft los, sobald die Folie erscheint (sonst Klick oder K)
//   schleife:  beginnt am Ende von vorn
//   stumm:     ohne Ton
#let video(
  datei,
  vorschau: none,
  breite: 100%,
  hoehe: none,
  format: 16 / 9,
  autostart: true,
  schleife: false,
  stumm: false,
) = box(width: breite, layout(platz => {
  let verhaeltnis = if vorschau == none { format } else {
    let probe = measure({
      set image(width: 100pt, height: auto)
      vorschau
    })
    probe.width / probe.height
  }
  let w = platz.width
  let h = w / verhaeltnis
  if hoehe != none and h > hoehe {
    h = hoehe
    w = h * verhaeltnis
  }
  let zeichen = calc.min(w, h) * 0.12
  let flaeche = block(width: w, height: h, clip: true, {
    // Für den Editor: Datei, Lage auf der Seite und Größe in pt.
    context {
      let ort = here().position()
      [#metadata((
        datei: datei,
        seite: ort.page,
        x: ort.x / 1pt,
        y: ort.y / 1pt,
        breite: w / 1pt,
        hoehe: h / 1pt,
        autostart: autostart,
        schleife: schleife,
        stumm: stumm,
      ))<praesentation-video>]
    }
    if vorschau == none {
      place(top + left, rect(width: w, height: h, fill: luma(35)))
      place(bottom + left, dx: 0.3cm, dy: -0.25cm, text(font: sans, size: 9pt, fill: luma(200), datei))
    } else {
      place(top + left, {
        set image(width: w, height: h, fit: "cover")
        vorschau
      })
    }
    place(center + horizon, circle(
      radius: zeichen,
      fill: black.transparentize(45%),
      stroke: 1.5pt + white,
      align(center + horizon, pad(left: zeichen * 0.18, polygon(
        fill: white,
        (0pt, 0pt),
        (0pt, zeichen * 0.9),
        (zeichen * 0.78, zeichen * 0.45),
      ))),
    ))
  })
  align(center, flaeche)
}))

// Folie mit einem Video, so groß wie der Platz unter dem Titel es zulässt.
#let videofolie(datei, titel, vorschau: none, format: 16 / 9, autostart: true, schleife: false, stumm: false) = page(header: _kopf(titel))[
  #v(0.45cm)
  #video(
    datei,
    vorschau: vorschau,
    format: format,
    hoehe: folie-hoehe - kopf-hoehe - fuss-hoehe - 0.9cm,
    autostart: autostart,
    schleife: schleife,
    stumm: stumm,
  )
]

// Abschlussfolie mit Dank und Kontakt.
#let abschluss(titel, body) = page(header: _kopf([], linie: false))[
  #set text(font: sans)
  #align(horizon, pad(left: 1.4cm, stack(
    text(size: 34pt, weight: 700, fill: akzent, top-edge: "cap-height", bottom-edge: "baseline", titel),
    v(0.45cm),
    box(width: 2.4cm, height: 0.12cm, fill: akzent),
    v(0.7cm),
    _inhalt(body),
  )))
]

// ── Dokumentrahmen und Deckblatt ────────────────────────────────────────
#let praesentation(
  titel: [],
  untertitel: "",
  autor: "",
  datum: "",
  anlass: "",
  // Kurzer Titel für die Fußzeile; ohne Angabe der Titel.
  kurztitel: none,
  body,
) = {
  set document(title: titel)
  set page(
    width: folie-breite,
    height: folie-hoehe,
    margin: (x: rand-x, top: kopf-hoehe, bottom: fuss-hoehe),
    header-ascent: 0pt,
    footer-descent: 0pt,
    footer: _fuss,
  )
  set text(font: sans, size: 18pt, lang: "de", region: "DE")
  _angaben.update((kurztitel: if _leer(kurztitel) { titel } else { kurztitel }, autor: autor))

  // Deckblatt: die einzige Folie mit Farbfläche.
  page(margin: 0pt, header: none, footer: none, fill: akzent, {
    set text(fill: white)
    grid(
      columns: (35%, 1fr),
      rows: 100%,
      block(
        width: 100%,
        height: 100%,
        inset: 1.1cm,
        fill: gradient.linear(akzent.lighten(12%), akzent.darken(35%), angle: 90deg),
        logo(1cm, farbe: white),
      ),
      block(width: 100%, height: 100%, inset: (left: 1.4cm, right: 1.2cm, y: 1.6cm), align(horizon, {
        set par(leading: 0.35em, spacing: 0pt)
        text(size: 11pt, tracking: 0.25em, fill: white.darken(15%), "PRÄSENTATION")
        v(0.5cm)
        text(size: 36pt, weight: 700, titel)
        if not _leer(untertitel) {
          v(0.7cm)
          text(size: 18pt, fill: white.darken(8%), untertitel)
        }
        let angaben = (("Autor", autor), ("Datum", datum), ("Anlass", anlass)).filter(paar => not _leer(paar.at(1)))
        if angaben.len() > 0 {
          v(1.2cm)
          grid(
            columns: (2.6cm, 1fr),
            row-gutter: 0.35cm,
            ..angaben.map(paar => (text(size: 13pt, fill: white.darken(20%), paar.at(0)), text(size: 13pt, paar.at(1)))).flatten(),
          )
        }
      })),
    )
  })

  body
}
