#set page(width: 25.4cm, height: 14.29cm, margin: (x: 1.4cm, top: 1.43cm, bottom: 0.715cm))
#let akzent = rgb("#0b4f6c")
#page(fill: akzent, margin: (x: 0cm, top: 0cm, bottom: 0cm))[
  #set text(fill: white, font: "DejaVu Sans")
  #v(2cm)
  #h(2cm)
  Titel
]
#page(
  header: [#set text(size: 24pt, weight: 700, fill: akzent)[Folientitel] #h(1fr) #box(stroke: 1pt + akzent, inset: 4pt)[LOGO]],
  footer: [#set text(size: 8pt, fill: gray)[Kurztitel · Autor] #h(1fr) #counter(page).display()],
)[
  #set text(font: "DejaVu Sans")
  Inhalt oben
  #v(10cm)
  Inhalt unten
]
