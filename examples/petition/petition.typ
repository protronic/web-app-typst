// Petition: Gegen den Missbrauch der Marktmacht von Apple
// Kompilieren:  typst compile petition.typ

// ── Angaben zum Ausfüllen ───────────────────────────────────────────────
#let absender-name = "[Name]"
#let absender-organisation = "[Organisation]"
#let absender-ort = "[Ort]"

// ── Gestaltung ──────────────────────────────────────────────────────────
#let akzent = rgb("#0b4f6c")
#let akzent-hell = rgb("#eef4f7")
#let grau = rgb("#5b6670")
#let linie = rgb("#c9d3da")

// Überschriften: die erste installierte Schrift der Liste wird verwendet
// (Warnungen zu nicht installierten Schriften sind harmlos).
#let sans = ("Inter", "Arial", "Liberation Sans", "DejaVu Sans")
// Fließtext: Libertinus Serif ist in Typst eingebaut.
#let serif = "Libertinus Serif"

#set document(
  title: "Petition: Gegen den Missbrauch der Marktmacht von Apple",
  author: absender-name,
)

#set page(
  paper: "a4",
  margin: (x: 2.6cm, top: 2.5cm, bottom: 2.9cm),
  footer: context {
    set text(font: sans, size: 7.5pt, fill: grau)
    set par(justify: false)
    line(length: 100%, stroke: 0.4pt + linie)
    v(-0.35em)
    grid(
      columns: (1fr, auto),
      [Petition · Offene Schnittstellen, Webstandards und faire Bedingungen],
      [Seite #counter(page).display() von #counter(page).final().first()],
    )
  },
)

#set text(font: serif, size: 11pt, lang: "de", region: "DE")
#set par(justify: true, leading: 0.72em, spacing: 1.15em)

#show heading.where(level: 1): it => block(above: 2em, below: 1.05em, sticky: true)[
  #set text(font: sans, size: 12.5pt, weight: 700, fill: akzent)
  #set par(justify: false)
  #grid(
    columns: (auto, 1fr),
    column-gutter: 0.8em,
    align: horizon,
    it.body, line(length: 100%, stroke: 0.6pt + linie),
  )
]

// Ein Punkt der Auswirkungen: Stichwort + Erläuterung
#let auswirkung(titel, body) = block(breakable: false, below: 1em, grid(
  columns: (1.1em, 1fr),
  move(dy: 0.36em, rect(width: 0.42em, height: 0.42em, fill: akzent)),
  [
    #text(font: sans, size: 9.8pt, weight: 600)[#titel]
    #v(-0.55em)
    #body
  ],
))

// Nummerierte Forderungen in einem hinterlegten Kasten
#let forderungen(..punkte) = block(
  width: 100%,
  breakable: false,
  fill: akzent-hell,
  stroke: (left: 2.5pt + akzent),
  inset: (left: 1.1em, right: 0.7em, y: 1.05em),
  {
    set par(justify: false)
    grid(
    columns: (1.7em, 1fr),
    row-gutter: 0.95em,
    ..punkte
      .pos()
      .enumerate()
      .map(((i, punkt)) => (
        text(font: sans, weight: 700, fill: akzent)[#(i + 1)],
        punkt,
      ))
      .flatten(),
    )
  },
)

#let zb = [z.#sym.space.nobreak.narrow;B.]
#let fest(body) = text(hyphenate: false, body) // Eigennamen nicht trennen

// ── Kopf ────────────────────────────────────────────────────────────────
#block(below: 2.4em)[
  #set par(justify: false, leading: 0.5em, spacing: 0pt)
  #set text(font: sans, hyphenate: false)

  #text(size: 8.5pt, weight: 700, tracking: 0.2em, fill: akzent)[PETITION]
  #v(1.5em)
  #text(size: 25pt, weight: 700)[Gegen den Missbrauch der Marktmacht von Apple]
  #v(1.9em)
  #block(width: 88%, par(leading: 0.62em, text(size: 12.5pt, fill: grau)[
    Für offene Schnittstellen, Webstandards und faire Bedingungen im Bereich
    mobiler Steuerungslösungen
  ]))
  #v(2.1em)
  #line(length: 3.2cm, stroke: 2.5pt + akzent)
]

// ── Text ────────────────────────────────────────────────────────────────
Sehr geehrte Damen und Herren,

wir fordern mit dieser Petition eine kritische Auseinandersetzung mit den
restriktiven Schnittstellen- und Plattformrichtlinien der Firma Apple Inc., die
insbesondere kleine und mittelständische Unternehmen in ihrer
Innovationsfähigkeit und Wettbewerbsfähigkeit einschränken.

Apple verhindert systematisch den direkten Datenaustausch zwischen mobilen
Endgeräten und iOS-Geräten, sofern dieser nicht über native Apps aus dem App
Store erfolgt. Funktionen wie Bluetooth Low Energy (BLE) und NFC sind für
Webanwendungen gesperrt, was gravierende Folgen hat:

= Auswirkungen auf mittelständische Produktentwicklung

#auswirkung[Webbasierte Konfiguration wird blockiert][
  Für viele Steuerungslösungen – etwa in der Gebäudeautomation, Industrie oder
  Medizintechnik – ist eine einfache Konfiguration über eine Webseite
  vorgesehen. Diese Möglichkeit wird durch Apple unterbunden, wodurch
  zahlreiche iOS-Geräte als Plattform wegfallen.
]

#auswirkung[Erzwungene App-Entwicklung][
  Unternehmen müssen kostenintensive native Apps entwickeln, obwohl eine
  einfache Weblösung technisch ausreichen würde.
]

#auswirkung[Unnötiger Aufwand und Ressourcenverschwendung][
  Die Entwicklung, Pflege und Verteilung von Apps verursacht vermeidbare Kosten
  und bindet personelle sowie technische Ressourcen.
]

#auswirkung[Hardware-Ressourcen werden verschwendet][
  Da eine einfache Webkonfiguration nicht möglich ist, müssen Geräte mit
  zusätzlichen Displays ausgestattet werden – ausschließlich zur Konfiguration.
  Diese Displays wären technisch nicht notwendig und erhöhen Materialverbrauch,
  Energiebedarf und Kosten.
]

#auswirkung[Firmware-Updates werden erschwert][
  Kleine Steuerungen ließen sich per #fest[WebSerial] über USB-C direkt aus dem
  Browser aktualisieren – ohne Treiber, Zusatzsoftware oder eigene App. Fehlt
  diese Möglichkeit, wird es für kleine und mittelständische Unternehmen
  unnötig aufwendig, Sicherheitsupdates bereitzustellen und die Anforderungen
  an die Cyber-Resilienz einzuhalten, wie sie etwa der EU Cyber Resilience Act
  vorgibt.
]

#auswirkung[Wettbewerbsverzerrung][
  Apple nutzt seine Vormachtstellung, um Entwickler:innen und Unternehmen in
  sein geschlossenes Ökosystem zu zwingen – zum Nachteil von Innovation,
  Nachhaltigkeit und Nutzerfreundlichkeit.
]

= Unsere Forderungen

#forderungen(
  [Freigabe von BLE und NFC für Webanwendungen auf allen Geräten mit
    Webbrowser und entsprechender Schnittstelle – unabhängig von Hersteller
    und Betriebssystem.],
  [Gleichbehandlung von Webtechnologien und nativen Apps, insbesondere für
    industrielle und mittelständische Anwendungen.],
  [Transparente Schnittstellenpolitik, die den freien Wettbewerb und offene
    Standards fördert.],
  [Vermeidung unnötiger technischer und materieller Hürden, die Innovation und
    Nachhaltigkeit behindern.],
  [Verbindliche Unterstützung offener Webstandards (#zb #fest[WebBluetooth],
    #fest[WebSerial], #fest[WebUSB]) auf allen Geräten mit Webbrowser und
    entsprechenden Schnittstellen.],
  [Einheitliche Nutzung von USB-C als universelle Schnittstelle für
    Konnektivität und Energieversorgung – ohne proprietäre Einschränkungen.],
  [Unterstützung von #fest[WebSerial] über USB-C für Firmware-Updates kleiner
    Steuerungen direkt aus dem Browser – damit kleine und mittelständische
    Unternehmen Sicherheitsupdates einfach bereitstellen und die Anforderungen
    an die Cyber-Resilienz einhalten können.],
)

#v(0.6em)

Apple und andere Hersteller müssen sich ihrer Verantwortung gegenüber dem Markt
und der Gesellschaft stellen. Die Einschränkung grundlegender Webtechnologien
und Schnittstellen ist innovationsfeindlich, wirtschaftlich fragwürdig und
ökologisch nicht vertretbar.

Wir bitten Sie, diese Petition zu unterstützen und sich für offene
Schnittstellen, faire Wettbewerbsbedingungen und die Stärkung mittelständischer
Technologieunternehmen einzusetzen.

// ── Unterschrift ────────────────────────────────────────────────────────
#block(breakable: false, above: 1.8em)[
  Mit freundlichen Grüßen

  #v(1.5cm)
  #line(length: 6.5cm, stroke: 0.5pt + grau)
  #v(-0.5em)
  #set par(justify: false, leading: 0.5em)
  #text(font: sans, size: 9.8pt, weight: 600)[#absender-name] \
  #text(font: sans, size: 9pt, fill: grau)[#absender-organisation, #absender-ort]
]
