// Testdokument für Schriften: „Atkinson Hyperlegible“ ist nicht im Editor
// enthalten. Er lädt die Schrift aus dem Ordner /vorlagen/schriften des
// Space, sobald ein Dokument sie verlangt.
#set page(paper: "a5", margin: 2cm)
#set text(size: 11pt, lang: "de", region: "DE")

= Schriften

Ohne Angabe gelten die Standardschriften von Typst: Libertinus Serif für
Text, DejaVu Sans Mono für `Code` und New Computer Modern Math für Formeln
wie $a^2 + b^2 = c^2$.

#text(font: "Atkinson Hyperlegible")[
  Dieser Absatz steht in Atkinson Hyperlegible, *auch fett*. Die
  Schriftdateien liegen im Space unter `/vorlagen/schriften/` und werden wie
  Bilder erst geladen, wenn ein Dokument sie braucht.
]

#text(font: "New Computer Modern")[
  Dieser Absatz steht in New Computer Modern. Die Schrift liefert der Editor
  mit, lädt sie aber ebenfalls erst bei Bedarf.
]
