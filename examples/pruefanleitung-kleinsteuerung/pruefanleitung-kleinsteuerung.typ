// Prüfanleitung: Stückprüfung einer Kleinsteuerung mit Prüfprotokoll
// Fotos und Bildschirmfoto liegen im Ordner bilder/ neben diesem Dokument.
#import "../vorlagen/arbeitsanweisung.typ": *

#show: anweisung.with(
  art: "Prüfanleitung",
  nummer: "PA-EL-007",
  titel: [Kleinsteuerung KS-24: Stückprüfung nach der Montage],
  untertitel: [Sichtprüfung, Versorgung, Status-LEDs, Diagnose-Seite, Ein- und Ausgänge, Analogeingang],
  version: "1.0",
  datum: "01.12.2026",
  erstellt: "[Name]",
  geprueft: "[Name]",
  freigegeben: "[Name]",
  muster: true,
)

= Prüfling

Jede Steuerung wird nach der Montage einzeln geprüft. Dieses Dokument ist
zugleich das Prüfprotokoll: Istwerte eintragen, Bewertung ankreuzen und am
Ende unterschreiben. Vorausgegangen ist die Montage nach der
#link("../montage-steuerung/montage-steuerung.typ")[Arbeitsanweisung AA-EL-012].

#ausfuellen(
  [Seriennummer], [Auftrag], [Firmware],
  [Prüfer], [Datum], [Prüfplatz],
)

= Sicherheit

#hinweis(art: "warnung", titel: [Nur mit Schutzkleinspannung prüfen])[
  Der Prüfling wird mit 24 V Gleichspannung aus einem Labornetzteil mit
  Strombegrenzung versorgt. Keine Netzspannung an den Prüfling oder den
  Prüfadapter anschließen.
]

#hinweis(art: "vorsicht", titel: [Elektrostatisch gefährdete Bauteile])[
  Am ESD-Arbeitsplatz arbeiten und ein geerdetes ESD-Armband tragen.
]

= Prüfmittel

#table(
  columns: (2.6em, 1fr, 1.3fr, 8.5em),
  align: (center, left, left, left),
  table.header([Pos.], [Prüfmittel], [Anforderung], [Prüfmittel-Nr.]),
  [1], [Labornetzteil], [0 bis 30 V, Strombegrenzung einstellbar], [],
  [2], [Multimeter], [kalibriert, Gleichspannung auf 0,01 V], [],
  [3], [Prüfadapter PA-KS24], [Schalter S1 bis S4, Lasten 24 V / 100 mA], [],
  [4], [Spannungsgeber], [0 bis 10 V, auf 0,01 V einstellbar], [],
  [5], [PC mit Browser und USB-C-Kabel], [Browser mit WebSerial], [],
)

= Prüfaufbau

#bildblock(
  image("bilder/01-pruefaufbau.jpg"),
  marken: ((19%, 34%), (50%, 30%), (69%, 16%), (67%, 58%)),
)[
  + Netzteil #marke(1) auf 24,0 V und 0,5 A Strombegrenzung einstellen, Ausgang
    noch ausgeschaltet lassen.
  + Prüfling #marke(2) auf den Prüfadapter stecken. Netzteil an X1.1 (L+) und
    X1.2 (M) anschließen.
  + Multimeter #marke(3) bereitlegen, Messbereich Gleichspannung.
  + PC #marke(4) über USB-C mit dem Prüfling verbinden.
]

= Prüfschritte

#gruppe[Sichtprüfung][
  #pruefungen(
    ([Gehäuse unbeschädigt, Typenschild lesbar], [in Ordnung]),
    ([Klemmen X1 bis X3 vollständig, alle Klemmschrauben vorhanden], [in Ordnung]),
    ([Seriennummer stimmt mit dem Auftrag überein], [stimmt überein]),
  )
]

== Versorgung und Status-LEDs

#bildblock(
  image("bilder/02-status-led.jpg"),
  marken: ((20.6%, 30%), (33.8%, 30%), (46.9%, 30%)),
  bildbreite: 40%,
)[
  Netzteil einschalten. Etwa 3 Sekunden nach dem Einschalten müssen die LEDs
  den folgenden Zustand zeigen:

  - PWR #marke(1) leuchtet grün
  - RUN #marke(2) blinkt grün, einmal je Sekunde
  - ERR #marke(3) ist aus

  Leuchtet ERR dauerhaft, die Prüfung abbrechen und das Gerät sperren.
]

#pruefungen(
  ([Stromaufnahme im Leerlauf, am Netzteil ablesen], [höchstens 60 mA]),
  ([LED PWR], [grün, dauernd]),
  ([LED RUN], [grün, blinkt 1 Hz]),
  ([LED ERR], [aus]),
)

== Diagnose-Seite

#bildblock(
  image("bilder/03-diagnose.png"),
  marken: ((30.5%, 22.5%), (92.5%, 61%)),
  bildbreite: 52%,
)[
  Im Browser die Diagnose-Seite öffnen und über USB-C verbinden.

  - Unter „Gerät“ #marke(1) Seriennummer, Firmware und Versorgung ablesen
  - „Selbsttest starten“ #marke(2) drücken und das Ergebnis abwarten
]

#pruefungen(
  ([Firmware-Version], [1.4.2 oder neuer]),
  ([Angezeigte Versorgung], [24,0 V ± 0,5 V]),
  ([Selbsttest], [„bestanden“]),
)

#gruppe[Digitale Eingänge][
  Am Prüfadapter die Schalter einzeln einschalten. Auf der Diagnose-Seite muss
  genau der geschaltete Eingang „EIN“ zeigen, und an der Steuerung leuchtet die
  zugehörige LED.

  #pruefungen(
    ([Schalter S1 ein], [nur DI1 „EIN“]),
    ([Schalter S2 ein], [nur DI2 „EIN“]),
    ([Schalter S3 ein], [nur DI3 „EIN“]),
    ([Schalter S4 ein], [nur DI4 „EIN“]),
  )
]

#gruppe[Digitale Ausgänge][
  Die Ausgänge auf der Diagnose-Seite einzeln einschalten und die Spannung an
  der Last des Prüfadapters messen.

  #pruefungen(
    ([DO1 ein, Spannung an Last 1], [mindestens 23,0 V]),
    ([DO2 ein, Spannung an Last 2], [mindestens 23,0 V]),
    ([DO3 ein, Spannung an Last 3], [mindestens 23,0 V]),
    ([DO4 ein, Spannung an Last 4], [mindestens 23,0 V]),
    ([Alle Ausgänge aus, Spannung an jeder Last], [höchstens 0,5 V]),
  )
]

#gruppe[Analogeingang][
  Den Spannungsgeber an AI1 anschließen und die Anzeige der Diagnose-Seite mit
  dem eingestellten Wert vergleichen.

  #pruefungen(
    ([Geber auf 0,00 V], [0,00 V ± 0,05 V]),
    ([Geber auf 5,00 V], [5,00 V ± 0,05 V]),
    ([Geber auf 10,00 V], [10,00 V ± 0,05 V]),
  )
]

// Bewertung und Unterschriften bleiben auf einer Seite zusammen.
#block(breakable: false, width: 100%)[
  = Ergebnis

  #grid(
    columns: (auto, auto),
    column-gutter: 2.5em,
    [#kaestchen #h(0.5em) Prüfung bestanden], [#kaestchen #h(0.5em) Prüfung nicht bestanden],
  )

  Bei „nicht bestanden“ das Gerät mit einer roten Sperrkarte kennzeichnen und
  die Nummer des fehlgeschlagenen Prüfschritts unter Bemerkungen eintragen.

  #ausfuellen(spalten: 1, [Bemerkungen], [])

  #unterschriften([Datum], [Prüfer], [Freigabe])
]
