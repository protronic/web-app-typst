// Besprechungsprotokoll, angelegt aus dem Musterdokument
// /vorlagen/muster/Besprechungsprotokoll.typ. Dort stehen Platzhalter in
// doppelten geschweiften Klammern (titel, nummer, autor, datum); „Neu aus
// Vorlage“ im Typst-Editor ersetzt sie beim Anlegen.
//
// Die Vorlage ist mit ihrem Pfad im Space eingebunden (führender
// Schrägstrich): Das neue Dokument liegt in einem anderen Ordner als das
// Musterdokument.
#import "/vorlagen/arbeitsanweisung.typ": *

#show: anweisung.with(
  art: "Besprechungsprotokoll",
  nummer: "{{nummer}}",
  titel: "{{titel}}",
  datum: "{{datum}}",
  erstellt: "{{autor}}",
)

= Teilnehmer

- Name, Abteilung
- Name, Abteilung

= Themen

+ Thema
+ Thema

= Beschlüsse

#table(
  columns: (2.6em, 1fr, 10em, 6.5em),
  table.header([Nr.], [Beschluss], [Verantwortlich], [Termin]),
  [1], [Beschluss], [Name], [TT.MM.JJJJ],
  [2], [Beschluss], [Name], [TT.MM.JJJJ],
)

= Offene Punkte

#abhaken(
  [Offener Punkt (Verantwortlich, Termin)],
  [Offener Punkt (Verantwortlich, Termin)],
)
