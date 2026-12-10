// Präsentation: Kleinsteuerung KS-24 in der Fertigung
// Fotos und das Video liegen im Ordner bilder/ neben diesem Dokument.
#import "../vorlagen/praesentation.typ": *

#show: praesentation.with(
  titel: "Kleinsteuerung KS-24 in der Fertigung",
  untertitel: "Montage, Stückprüfung und Erfahrungen aus der Nullserie",
  autor: "[Name], Entwicklung",
  datum: "02.12.2026",
  anlass: "Abteilungsrunde Fertigung",
  kurztitel: "Kleinsteuerung KS-24",
)

#folie[Ablauf der Stückprüfung][
  - Sichtprüfung von Gehäuse, Klemmen und Typenschild
  - Versorgung mit 24 V und Strombegrenzung, Status-LEDs prüfen
  - Diagnose-Seite über USB-C: Firmware, Selbsttest
  - Ein- und Ausgänge über den Prüfadapter
  - Analogeingang bei 0, 5 und 10 V
]

#abschnitt[Montage im Wandgehäuse]

#fotofolie(
  image("bilder/04-klemmen.jpg"),
  marken: ((12.5%, 23%), (41%, 23%), (73%, 23%)),
)[Anschluss der Leitungen][
  - X1 #marke(1) Versorgung und Schutzleiter
  - X2 #marke(2) digitale Eingänge
  - X3 #marke(3) digitale Ausgänge
  - Je Klemme eine Ader, 0,5 Nm
]

#vollbild(image("bilder/05-fertig.jpg"))[Fertig montiert: Zugentlastung, Beschriftung, Schutzleiter]

#videofolie(
  "bilder/06-nahaufnahme.mp4",
  vorschau: image("bilder/06-nahaufnahme-vorschau.jpg"),
)[Zugentlastung im Detail]

#abschnitt[Erfahrungen aus der Nullserie]

#abschluss[Vielen Dank][
  [Name], Entwicklung \
  Fragen und Hinweise zur KS-24 gern an die Entwicklung
]
