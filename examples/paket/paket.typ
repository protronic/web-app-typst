// Beispiel für ein Paket aus Typst Universe: Der Editor lädt es beim ersten
// Kompilieren von packages.typst.org und hält es danach im Browser vor.
#import "@preview/showybox:2.0.4": showybox

#set page(paper: "a5", margin: 1.5cm)
#set text(lang: "de")

= Pakete aus Typst Universe

Dieses Dokument bindet das Paket `showybox` ein. Der Rahmen unten stammt aus
dem Paket, nicht aus dem Editor.

#showybox(
  title: "Hinweis aus dem Paket",
  frame: (border-color: blue.darken(40%), title-color: blue.darken(40%), body-color: blue.lighten(90%)),
)[
  Pakete werden mit Namen und Version eingebunden, zum Beispiel
  `#import "@preview/showybox:2.0.4": showybox`.
]
