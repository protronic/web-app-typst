/**
 * Work instructions, test instructions and presentations from the shared
 * templates: where the templates live in the space, the source of a new
 * document, the building blocks the insert menu offers and the short help
 * for them. Besides the kinds that come with the editor a space can hold
 * templates of its own ("Musterdokumente", see MUSTER_FOLDER).
 */
// The starting version of the template; the examples compile against the
// same file.
import starterTemplate from '../../examples/vorlagen/arbeitsanweisung.typ?raw';
import presentationTemplate from '../../examples/vorlagen/praesentation.typ?raw';
import type {FolderEntry} from './ocContext';

/**
 * Fixed place of the template in every space. Logo, colours and document
 * head are adjusted there, all documents follow.
 */
export const TEMPLATE_PATH = '/vorlagen/arbeitsanweisung.typ';

/**
 * The template for presentations (slides, 16:9) next to it. It takes
 * colours, fonts and `foto()` from the template above and hands all of its
 * building blocks on, so a presentation needs both files in the space.
 */
export const PRESENTATION_PATH = '/vorlagen/praesentation.typ';

export type Template = {path: string; starter: string};

/** Every template the editor writes to the space when it is missing there. */
export const TEMPLATES: Template[] = [
  {path: TEMPLATE_PATH, starter: starterTemplate},
  {path: PRESENTATION_PATH, starter: presentationTemplate},
];

const TEMPLATE_IMPORT = `#import "${TEMPLATE_PATH}": *`;
const PRESENTATION_IMPORT = `#import "${PRESENTATION_PATH}": *`;

/** The document imports the presentation template (by any path). */
export function importsPresentation(source: string): boolean {
  return /#import\s+"[^"]*praesentation\.typ"/.test(source);
}

/**
 * The document imports the template (by any path). The presentation
 * template counts as well: it hands the building blocks on.
 */
export function importsTemplate(source: string): boolean {
  return /#import\s+"[^"]*arbeitsanweisung\.typ"/.test(source) || importsPresentation(source);
}

/** Import line to put at the start of a document that lacks it ("" otherwise). */
export function missingImport(source: string): string {
  return importsTemplate(source) ? '' : `${TEMPLATE_IMPORT}\n\n`;
}

/**
 * The templates a document with this source needs in the space. A
 * presentation needs both: its template builds on the other one.
 */
export function templatesFor(source: string): Template[] {
  return TEMPLATES.filter((template) =>
    template.path === PRESENTATION_PATH ? importsPresentation(source) : importsTemplate(source),
  );
}

/** `presentation`: slides instead of an instruction, no document number. */
export type DocumentKind = {art: string; prefix: string; steps: string; presentation?: boolean};

export const DOCUMENT_KINDS: DocumentKind[] = [
  {art: 'Arbeitsanweisung', prefix: 'AA-', steps: 'Arbeitsschritte'},
  {art: 'Prüfanleitung', prefix: 'PA-', steps: 'Prüfschritte'},
  {art: 'Präsentation', prefix: '', steps: '', presentation: true},
];

export function isPresentationKind(art: string): boolean {
  return !!DOCUMENT_KINDS.find((kind) => kind.art === art)?.presentation;
}

export type NewDocument = {
  art: string;
  nummer: string;
  titel: string;
  erstellt: string;
};

/** A value as it stands between the quotes of a Typst string. */
function typstEscape(value: string): string {
  return value.trim().replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function typstString(value: string): string {
  return `"${typstEscape(value)}"`;
}

/** `01.12.2026` */
export function germanDate(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()}`;
}

/**
 * Folder and file name of a new document: `AA-001 Gehäuse prüfen` ->
 * `aa-001-gehaeuse-pruefen`. A presentation has no number.
 */
export function folderSlug(doc: Pick<NewDocument, 'nummer' | 'titel'>): string {
  const replacements: Record<string, string> = {ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss'};
  return `${doc.nummer} ${doc.titel}`
    .toLowerCase()
    .replace(/[äöüß]/g, (char) => replacements[char]!)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
}

/** Source of a new document with the head filled in. */
export function newDocumentSource(doc: NewDocument, date: Date): string {
  const kind = DOCUMENT_KINDS.find((entry) => entry.art === doc.art) ?? DOCUMENT_KINDS[0]!;
  if (kind.presentation) {
    // Title slide (from the head) and one content slide.
    return [
      `// ${kind.art}: ${doc.titel.trim().replace(/\s+/g, ' ')}`,
      '// Die Fotos liegen im Ordner bilder/ neben diesem Dokument.',
      PRESENTATION_IMPORT,
      '',
      '#show: praesentation.with(',
      `  titel: ${typstString(doc.titel)},`,
      '  untertitel: "",',
      `  autor: ${typstString(doc.erstellt)},`,
      `  datum: "${germanDate(date)}",`,
      '  anlass: "",',
      ')',
      '',
      '#folie[Folientitel][',
      '  - Erster Punkt',
      '  - Zweiter Punkt',
      ']',
      '',
    ].join('\n');
  }
  return [
    `// ${kind.art}: ${doc.titel.trim().replace(/\s+/g, ' ')}`,
    '// Die Fotos liegen im Ordner bilder/ neben diesem Dokument.',
    TEMPLATE_IMPORT,
    '',
    '#show: anweisung.with(',
    `  art: ${typstString(kind.art)},`,
    `  nummer: ${typstString(doc.nummer)},`,
    `  titel: ${typstString(doc.titel)},`,
    '  version: "1.0",',
    `  datum: "${germanDate(date)}",`,
    `  erstellt: ${typstString(doc.erstellt)},`,
    '  geprueft: "",',
    '  freigegeben: "",',
    ')',
    '',
    '= Zweck und Geltungsbereich',
    '',
    '',
    `= ${kind.steps}`,
    '',
    '',
  ].join('\n');
}

// --- Own templates of a space ("Musterdokumente") -------------------------------

/**
 * Folder of the space's own templates. Every `.typ` file in it is a complete
 * document that "Neu aus Vorlage" offers next to the kinds above; its
 * placeholders are filled in when a document is created from it.
 */
export const MUSTER_FOLDER = '/vorlagen/muster';

/** The placeholders of a Musterdokument, written `{{titel}}`. */
export const PLACEHOLDERS = ['titel', 'nummer', 'autor', 'datum'] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

// Blanks inside the braces are allowed, and so is `{{Titel}}`.
const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;

function placeholderName(name: string): Placeholder | undefined {
  return PLACEHOLDERS.find((known) => known === name.toLowerCase());
}

/** The placeholders a Musterdokument uses: the dialog asks only for these. */
export function placeholdersIn(source: string): Set<Placeholder> {
  const found = new Set<Placeholder>();
  for (const match of source.matchAll(PLACEHOLDER)) {
    const name = placeholderName(match[1]!);
    if (name) found.add(name);
  }
  return found;
}

/**
 * The source of a Musterdokument with its placeholders filled in. A value is
 * escaped the way a Typst string needs it (`nummer: "{{nummer}}"`); a
 * placeholder without a value becomes empty, an unknown one stays as it is.
 */
export function fillPlaceholders(source: string, values: Partial<Record<Placeholder, string>>): string {
  return source.replace(PLACEHOLDER, (whole, name: string) => {
    const known = placeholderName(name);
    return known ? typstEscape(values[known] ?? '') : whole;
  });
}

export type OwnTemplate = {
  /** File name without extension, as the dialog shows it. */
  name: string;
  /** Space path of the file. */
  path: string;
};

/** The Musterdokumente among the entries of MUSTER_FOLDER, by name. */
export function ownTemplates(entries: Array<Pick<FolderEntry, 'name' | 'path' | 'isFolder'>>): OwnTemplate[] {
  return entries
    .filter((entry) => !entry.isFolder && /\.typ$/i.test(entry.name))
    .map((entry) => ({name: entry.name.replace(/\.typ$/i, ''), path: entry.path}))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Source text of a building block; `select` is the placeholder to overwrite first. */
export type Block = {
  id: string;
  label: string;
  text: string;
  select: string;
};

const SIGNALS: Array<[string, string]> = [
  ['gefahr', 'Gefahr'],
  ['warnung', 'Warnung'],
  ['vorsicht', 'Vorsicht'],
  ['hinweis', 'Hinweis'],
];

/** The step with photo has no fixed text: the editor asks for the picture first. */
export const PHOTO_STEP = 'schritt-foto';

/** The insert menu, in this order. */
export const BLOCKS: Block[] = [
  {id: 'schritt', label: 'Schritt', text: '#schritt[Titel][\n  Text\n]', select: 'Titel'},
  {id: PHOTO_STEP, label: 'Schritt mit Foto …', text: '', select: ''},
  ...SIGNALS.map(([art, label]) => ({
    id: `hinweis-${art}`,
    label: `Hinweis: ${label}`,
    text: `#hinweis(art: "${art}", titel: [Titel])[\n  Text\n]`,
    select: 'Titel',
  })),
  {
    id: 'pruefungen',
    label: 'Prüftabelle',
    text: '#pruefungen(\n  ([Prüfung], [Sollwert]),\n  ([Prüfung], [Sollwert]),\n  ([Prüfung], [Sollwert]),\n)',
    select: 'Prüfung',
  },
  {
    id: 'abhaken',
    label: 'Liste zum Abhaken',
    text: '#abhaken(\n  [Punkt],\n  [Punkt],\n  [Punkt],\n)',
    select: 'Punkt',
  },
  {
    id: 'ausfuellen',
    label: 'Felder zum Ausfüllen',
    text: '#ausfuellen([Seriennummer], [Prüfer], [Datum])',
    select: 'Seriennummer',
  },
  {
    id: 'unterschriften',
    label: 'Unterschriften',
    text: '#unterschriften([Datum], [Ausgeführt von], [Kontrolliert von])',
    select: 'Datum',
  },
];

/** The kinds of slides; the insert menu offers them in a presentation. */
export const SLIDE_BLOCKS: Block[] = [
  {id: 'folie', label: 'Folie', text: '#folie[Folientitel][\n  - Punkt\n]', select: 'Folientitel'},
  {id: 'abschnitt', label: 'Abschnittsfolie', text: '#abschnitt[Abschnitt]', select: 'Abschnitt'},
  {
    id: 'fotofolie',
    label: 'Folie: Text neben Foto',
    text: '#fotofolie(image("bilder/foto.jpg"), marken: ((50%, 50%),))[Folientitel][\n  - Punkt #marke(1)\n]',
    select: 'bilder/foto.jpg',
  },
  {
    id: 'vollbild',
    label: 'Folie: Foto im Vollbild',
    text: '#vollbild(image("bilder/foto.jpg"))[Beschriftung]',
    select: 'bilder/foto.jpg',
  },
  {
    id: 'videofolie',
    label: 'Folie: Video',
    text: '#videofolie("bilder/video.mp4")[Folientitel]',
    select: 'bilder/video.mp4',
  },
  {
    id: 'abschluss',
    label: 'Abschlussfolie',
    text: '#abschluss[Vielen Dank][\n  Name \\\n  Abteilung\n]',
    select: 'Vielen Dank',
  },
];

/** A block as insertable snippet (same shape as imageSnippet in images.ts). */
export function blockSnippet(block: Block): {text: string; selectFrom: number; selectTo: number} {
  const selectFrom = Math.max(0, block.text.indexOf(block.select));
  return {text: block.text, selectFrom, selectTo: selectFrom + block.select.length};
}

/** Short help: what each building block is for and how it looks in the source. */
export const BLOCK_HELP: Array<{name: string; purpose: string; example: string}> = [
  {
    name: 'Schritt',
    purpose: 'Nummerierter Arbeitsschritt. Die Nummer zählt von selbst weiter.',
    example: '#schritt[Titel][Text]',
  },
  {
    name: 'Schritt mit Foto',
    purpose:
      'Schritt mit Foto rechts daneben. Ein Klick auf ein Bild der Bilderleiste bietet ihn an („Als Schritt mit Foto“), daneben „Nur das Bild“. ' +
      'Marken sind Punkte auf dem Foto: x und y in Prozent, gemessen von links oben.',
    example: '#schritt(bild: image("bilder/01.jpg"), marken: ((50%, 30%),))[Titel][Text]',
  },
  {
    name: 'Marke',
    purpose: 'Verweist im Text auf die Marke mit dieser Nummer auf dem Foto.',
    example: 'Hutschiene #marke(1) sitzt fest',
  },
  {
    name: 'Hinweis',
    purpose: 'Sicherheits- oder Sachhinweis. Signalwort: gefahr, warnung, vorsicht oder hinweis.',
    example: '#hinweis(art: "warnung", titel: [Titel])[Text]',
  },
  {
    name: 'Foto mit Erläuterung',
    purpose: 'Foto links, Text rechts, ohne Schrittnummer.',
    example: '#bildblock(image("bilder/01.jpg"), marken: ((50%, 30%),))[Text]',
  },
  {
    name: 'Prüftabelle',
    purpose: 'Je Zeile eine Prüfung mit Sollwert; Istwert und Bewertung werden von Hand eingetragen.',
    example: '#pruefungen(([Versorgung messen], [24 V ± 0,5 V]),)',
  },
  {
    name: 'Prüfgruppe',
    purpose: 'Überschrift, Text und Tabelle, die beim Seitenumbruch zusammenbleiben.',
    example: '#gruppe[Titel][Inhalt]',
  },
  {
    name: 'Liste zum Abhaken',
    purpose: 'Je Punkt ein Kästchen zum Ankreuzen.',
    example: '#abhaken([Deckel aufgesetzt], [Schrauben angezogen])',
  },
  {
    name: 'Felder zum Ausfüllen',
    purpose: 'Beschriftete Linien zum Ausfüllen von Hand, drei nebeneinander.',
    example: '#ausfuellen([Seriennummer], [Prüfer], [Datum])',
  },
  {
    name: 'Unterschriften',
    purpose: 'Unterschriftenzeile am Ende des Dokuments.',
    example: '#unterschriften([Datum], [Ausgeführt von], [Kontrolliert von])',
  },
  {
    name: 'Dokumentkopf',
    purpose:
      'Steht am Anfang des Dokuments: Art, Dokument-Nr., Titel, Version, Stand und Freigabe. ' +
      'Die Werte zwischen den Anführungszeichen ändern.',
    example: '#show: anweisung.with(nummer: "AA-001", titel: "Titel", version: "1.0")',
  },
];

/** The same for the kinds of slides, shown in a presentation. */
export const SLIDE_HELP: typeof BLOCK_HELP = [
  {
    name: 'Folie',
    purpose: 'Inhaltsfolie: Titel in der Kopfzeile, darunter Aufzählung oder Text. Jeder Baustein ist eine Folie.',
    example: '#folie[Folientitel][- Punkt]',
  },
  {
    name: 'Abschnittsfolie',
    purpose: 'Kapiteltrenner mit großer Nummer, die von selbst weiterzählt.',
    example: '#abschnitt[Abschnitt]',
  },
  {
    name: 'Folie: Text neben Foto',
    purpose:
      'Text links, Foto rechts. Den Dateinamen aus dem Ordner bilder/ eintragen. ' +
      'Marken sind Punkte auf dem Foto: x und y in Prozent, gemessen von links oben.',
    example: '#fotofolie(image("bilder/01.jpg"), marken: ((50%, 30%),))[Folientitel][- Punkt #marke(1)]',
  },
  {
    name: 'Folie: Foto im Vollbild',
    purpose: 'Das Foto füllt die Folie, darunter eine kurze Beschriftung.',
    example: '#vollbild(image("bilder/01.jpg"))[Beschriftung]',
  },
  {
    name: 'Folie: Video',
    purpose:
      'Ein Video (MP4) aus bilder/, so groß wie die Folie es zulässt. Vorschau und PDF zeigen das Vorschaubild, ' +
      'beim Vorführen läuft das Video, sobald die Folie erscheint (K oder Klick hält es an). Ein Video in die ' +
      'Bilderleiste ziehen legt das Vorschaubild an und fügt die Folie ein. #video(…) setzt ein Video in eine andere Folie.',
    example: '#videofolie("bilder/ablauf.mp4", vorschau: image("bilder/ablauf-vorschau.jpg"))[Folientitel]',
  },
  {
    name: 'Hervorheben im Text',
    purpose:
      'Sparsam einsetzen: betont färbt und fettet ein Wort in der Akzentfarbe, markiert legt einen Textmarker dahinter, ' +
      'status setzt ein kleines Etikett („offen“ rot, „läuft“ orange, „erledigt“ grün, anderer Text mit farbe:).',
    example: '- #betont[Zugentlastung] prüfen #status("offen") · #markiert[noch von Hand]',
  },
  {
    name: 'Kernaussage und Kennzahlen',
    purpose:
      'In einer Folie: kernaussage setzt die Botschaft in einen Kasten mit Akzentbalken, kennzahlen zeigt große Zahlen ' +
      'mit Beschriftung nebeneinander.',
    example: '#kennzahlen(([96 %], [Ausbeute]), ([1,5 h], [Montage])) #kernaussage[Serienfreigabe im Januar]',
  },
  {
    name: 'Zahlen und Status färben',
    purpose:
      'Einmal nach dem Deckblatt: Zahlen mit Einheit (h, %, €, Tage, Wochen) erscheinen in der Akzentfarbe, ' +
      'die Wörter „offen“ rot und „erledigt“ grün, ohne weiteres Zutun.',
    example: '#show: zahlen-und-status',
  },
  {
    name: 'Abschlussfolie',
    purpose: 'Letzte Folie mit Dank und Kontakt.',
    example: '#abschluss[Vielen Dank][Name \\ Abteilung]',
  },
  {
    name: 'Deckblatt',
    purpose:
      'Steht am Anfang des Dokuments und erzeugt die erste Folie: Titel, Untertitel, Autor, Datum und Anlass. ' +
      'Die Werte zwischen den Anführungszeichen ändern; leere Angaben entfallen.',
    example: '#show: praesentation.with(titel: "Titel", autor: "Name", datum: "01.12.2026")',
  },
];
