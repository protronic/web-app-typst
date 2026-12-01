// Arbeitsanweisung: Kleinsteuerung in ein Wandgehäuse montieren, Klemmarbeiten
// Die Fotos liegen im Ordner bilder/ neben diesem Dokument.
#import "../vorlagen/arbeitsanweisung.typ": *

#show: anweisung.with(
  art: "Arbeitsanweisung",
  nummer: "AA-EL-012",
  titel: [Kleinsteuerung KS-24 in das Wandgehäuse montieren und anschließen],
  untertitel: [Montage auf der Hutschiene, Klemmarbeiten an X1 bis X3, Abschlusskontrolle],
  version: "1.2",
  datum: "01.12.2026",
  erstellt: "[Name]",
  geprueft: "[Name]",
  freigegeben: "[Name]",
  muster: true,
)

= Zweck und Geltungsbereich

Diese Anweisung beschreibt, wie die Kleinsteuerung KS-24 in das Wandgehäuse
eingebaut und verdrahtet wird. Sie gilt für die Fertigung des Steuerkastens
SK-1 und für den Austausch der Steuerung im Service.

#table(
  columns: (1fr, 1fr, 1fr, 1fr),
  table.header([Dauer], [Personal], [Qualifikation], [Arbeitsplatz]),
  [ca. 30 Minuten], [1 Person], [Elektrofachkraft], [ESD-Arbeitsplatz],
)

= Sicherheit

#hinweis(art: "gefahr", titel: [Elektrische Spannung])[
  Arbeiten nur im spannungsfreien Zustand. Vor Beginn die fünf
  Sicherheitsregeln anwenden:

  + Freischalten
  + Gegen Wiedereinschalten sichern
  + Spannungsfreiheit feststellen
  + Erden und kurzschließen
  + Benachbarte, unter Spannung stehende Teile abdecken oder abschranken
]

#hinweis(art: "vorsicht", titel: [Elektrostatisch gefährdete Bauteile])[
  Die Steuerung nur am Gehäuse anfassen und ein geerdetes ESD-Armband tragen.
  Klemmen und Steckverbinder nicht mit den Fingern berühren.
]

= Werkzeug und Material

#table(
  columns: (2.6em, 1fr, 1fr),
  align: (center, left, left),
  table.header([Pos.], [Werkzeug], [Hinweis]),
  [1], [Schlitzschraubendreher 0,4 × 2,5 mm], [für die Klemmen X1 bis X3],
  [2], [Drehmomentschraubendreher], [eingestellt auf 0,5 Nm],
  [3], [Abisolierzange und Kabelmesser], [],
  [4], [Crimpzange für Aderendhülsen], [0,25 bis 2,5 mm²],
  [5], [Maulschlüssel SW 24], [für die Kabelverschraubungen M20],
)

#table(
  columns: (2.6em, 1fr, 5em),
  align: (center, left, center),
  table.header([Pos.], [Material], [Menge]),
  [1], [Kleinsteuerung KS-24], [1],
  [2], [Wandgehäuse 200 × 150 × 80 mm mit Hutschiene TS 35], [1],
  [3], [Endhalter für Hutschiene TS 35], [2],
  [4], [Kabelverschraubung M20 mit Gegenmutter], [3],
  [5], [Aderendhülsen 1,5 mm² (Versorgung)], [3],
  [6], [Aderendhülsen 0,75 mm² (Signale)], [8],
  [7], [Beschriftungsschild „–A1“], [1],
)

= Arbeitsschritte

#schritt(
  bild: image("bilder/01-gehaeuse.jpg"),
  marken: ((50%, 34%), (50%, 57%), (56%, 82.5%), (31%, 73%)),
)[Gehäuse vorbereiten][
  Deckel abnehmen und zusammen mit den Schrauben ablegen. Das Gehäuse prüfen:

  - Hutschiene #marke(1) sitzt fest
  - Verdrahtungskanal #marke(2) ist eingesetzt
  - Kabelverschraubungen #marke(3) sind montiert
  - Erdungsbolzen #marke(4) ist vorhanden und blank
]

#schritt(
  bild: image("bilder/02-hutschiene.jpg"),
  marken: ((54%, 14%), (54%, 86%), (24%, 36%)),
)[Steuerung aufrasten][
  Die Steuerung oben in die Hutschiene einhängen #marke(1) und unten
  andrücken, bis sie hörbar einrastet #marke(2).

  Links und rechts je einen Endhalter #marke(3) ansetzen und festziehen. Die
  Steuerung darf sich danach nicht mehr verschieben lassen.
]

#schritt(
  bild: image("bilder/03-leitungen.jpg"),
  marken: ((43%, 38%), (94%, 26%), (80%, 47%)),
)[Leitungen vorbereiten][
  - Mantel auf 60 mm entfernen #marke(1), die Adern dabei nicht einschneiden
  - Adern 8 mm abisolieren #marke(2)
  - Aderendhülsen aufstecken und crimpen #marke(3)

  Jede Crimpung mit einer Zugprobe von Hand prüfen. Lose oder schief sitzende
  Hülsen abschneiden und neu setzen.
]

#schritt(
  bild: image("bilder/04-klemmen.jpg"),
  marken: ((12.5%, 23%), (41%, 23%), (73%, 23%)),
)[Leitungen anklemmen][
  Die Leitungen durch die Verschraubungen einführen und im Verdrahtungskanal
  bis zur Steuerung führen. Nach dem Klemmenplan anschließen:

  - X1 #marke(1): Versorgung und Schutzleiter
  - X2 #marke(2): digitale Eingänge
  - X3 #marke(3): digitale Ausgänge

  Je Klemme nur eine Ader. Klemmschrauben mit 0,5 Nm anziehen.
]

#schritt(
  bild: image("bilder/05-fertig.jpg"),
  marken: ((56%, 82.5%), (79.5%, 27.5%), (31%, 73%)),
)[Zugentlastung, Beschriftung und Schutzleiter][
  - Verschraubungen festziehen #marke(1), bis sich die Leitungen nicht mehr
    herausziehen lassen
  - Beschriftungsschild „–A1“ aufkleben #marke(2)
  - Schutzleiter am Erdungsbolzen anschließen #marke(3) und den Durchgang
    zwischen Bolzen und Klemme X1.3 messen

  #hinweis(art: "warnung")[
    Ohne angeschlossenen Schutzleiter darf der Steuerkasten nicht in Betrieb
    gehen.
  ]
]

= Klemmenplan

#table(
  columns: (5em, 4.5em, 1fr, 7em, 1fr),
  table.header([Klemme], [Signal], [Aderfarbe], [Querschnitt], [Ziel]),
  [X1.1], [L+], [rot], [1,5 mm²], [Netzteil +24 V],
  [X1.2], [M], [blau], [1,5 mm²], [Netzteil 0 V],
  [X1.3], [PE], [grün-gelb], [1,5 mm²], [Erdungsbolzen],
  [X2.1], [DI1], [weiß], [0,75 mm²], [Taster S1],
  [X2.2], [DI2], [braun], [0,75 mm²], [Taster S2],
  [X2.3], [DI3], [grau], [0,75 mm²], [Sensor B1],
  [X2.4], [DI4], [schwarz], [0,75 mm²], [Sensor B2],
  [X3.1], [DO1], [weiß], [0,75 mm²], [Relais K1],
  [X3.2], [DO2], [braun], [0,75 mm²], [Relais K2],
  [X3.3], [DO3], [grau], [0,75 mm²], [Meldeleuchte P1],
  [X3.4], [DO4], [schwarz], [0,75 mm²], [Meldeleuchte P2],
)

= Abschlusskontrolle

#abhaken(
  [Steuerung sitzt fest, beide Endhalter sind angezogen],
  [Alle Adern sind nach Klemmenplan angeschlossen, Zugprobe bestanden],
  [Klemmschrauben sind mit 0,5 Nm angezogen],
  [Schutzleiter ist angeschlossen, Durchgang gemessen],
  [Verschraubungen sind fest, die Zugentlastung wirkt],
  [Keine Aderreste oder Fremdkörper im Gehäuse],
  [Deckel aufgesetzt, Dichtung sauber, Deckelschrauben angezogen],
)

Danach folgt die Stückprüfung nach der
#link("../pruefanleitung-kleinsteuerung/pruefanleitung-kleinsteuerung.typ")[Prüfanleitung PA-EL-007].

#unterschriften([Datum], [Ausgeführt von], [Kontrolliert von])

= Änderungsverzeichnis

#table(
  columns: (5em, 7em, 1fr, 7em),
  table.header([Version], [Datum], [Änderung], [Name]),
  [1.0], [14.09.2026], [Erstausgabe], [[Name]],
  [1.1], [02.11.2026], [Fotos zu Schritt 3 und 4 erneuert], [[Name]],
  [1.2], [01.12.2026], [Drehmoment der Klemmschrauben ergänzt], [[Name]],
)
