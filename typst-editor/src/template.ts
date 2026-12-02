/**
 * Work instructions, test instructions and presentations from the shared
 * templates: where the templates live in the space, the source of a new
 * document, the building blocks the insert menu offers and the short help
 * for them.
 */
// The starting versions of the templates; the examples compile against the
// same files.
import starterWorkInstruction from '../../examples/vorlagen/arbeitsanweisung.typ?raw';
import starterPresentation from '../../examples/vorlagen/praesentation.typ?raw';

/** A template the editor writes to the space when it is missing. */
export type Template = {path: string; starter: string};

/**
 * Fixed places of the templates in every space. Logo, colours and document
 * head are adjusted there, all documents follow.
 */
export const TEMPLATES: Template[] = [
  {path: '/vorlagen/arbeitsanweisung.typ', starter: starterWorkInstruction},
  {path: '/vorlagen/praesentation.typ', starter: starterPresentation},
];

/** Template of work instructions and test instructions. */
export const TEMPLATE_PATH = TEMPLATES[0]!.path;

/** Written to TEMPLATE_PATH when the space has no template yet. */
export const TEMPLATE_STARTER: string = TEMPLATES[0]!.starter;

/** Template of presentations; it imports the work instruction template. */
export const PRESENTATION_PATH = TEMPLATES[1]!.path;

const TEMPLATE_IMPORT = `#import "${TEMPLATE_PATH}": *`;

/** The document imports the work instruction template (by any path). */
export function importsTemplate(source: string): boolean {
  return /#import\s+"[^"]*arbeitsanweisung\.typ"/.test(source);
}

/** The document imports the presentation template (by any path). */
export function importsPresentation(source: string): boolean {
  return /#import\s+"[^"]*praesentation\.typ"/.test(source);
}

/** Import line to put at the start of a document that lacks a template import ("" otherwise). */
export function missingImport(source: string): string {
  return importsTemplate(source) || importsPresentation(source) ? '' : `${TEMPLATE_IMPORT}\n\n`;
}

/** Template files a document needs in the space, judged by its imports. */
export function templatesFor(source: string): string[] {
  if (importsPresentation(source)) return [PRESENTATION_PATH, TEMPLATE_PATH];
  return importsTemplate(source) ? [TEMPLATE_PATH] : [];
}

export type DocumentKind = {
  art: string;
  /** Prefix of the document number; "" for kinds without one. */
  prefix: string;
  steps: string;
  /** Template the new document imports. */
  template: string;
  /** A presentation has no document number and starts with a title slide. */
  presentation?: boolean;
};

export const DOCUMENT_KINDS: DocumentKind[] = [
  {art: 'Arbeitsanweisung', prefix: 'AA-', steps: 'Arbeitsschritte', template: TEMPLATE_PATH},
  {art: 'Prüfanleitung', prefix: 'PA-', steps: 'Prüfschritte', template: TEMPLATE_PATH},
  {art: 'Präsentation', prefix: '', steps: '', template: PRESENTATION_PATH, presentation: true},
];

/** Template files a new document of this kind needs in the space. */
export function templatesForKind(kind: DocumentKind): string[] {
  return kind.presentation ? [kind.template, TEMPLATE_PATH] : [kind.template];
}

export type NewDocument = {
  art: string;
  nummer: string;
  titel: string;
  erstellt: string;
};

function typstString(value: string): string {
  return `"${value.trim().replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** `01.12.2026` */
export function germanDate(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()}`;
}

/**
 * Folder and file name of a new document: `AA-001 Gehäuse prüfen` ->
 * `aa-001-gehaeuse-pruefen`; a presentation without a number uses the title
 * alone.
 */
export function folderSlug(doc: Pick<NewDocument, 'nummer' | 'titel'>): string {
  const replacements: Record<string, string> = {ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss'};
  return [doc.nummer, doc.titel]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ')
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
  const heading = `// ${kind.art}: ${doc.titel.trim().replace(/\s+/g, ' ')}`;
  if (kind.presentation) {
    // The title slide comes from the show rule; the document starts with one
    // content slide.
    return [
      heading,
      '// Die Fotos liegen im Ordner bilder/ neben diesem Dokument.',
      `#import "${kind.template}": *`,
      '',
      '#show: praesentation.with(',
      `  titel: ${typstString(doc.titel)},`,
      '  untertitel: none,',
      `  autor: ${typstString(doc.erstellt)},`,
      `  datum: "${germanDate(date)}",`,
      '  anlass: none,',
      '  kurztitel: none,',
      ')',
      '',
      '#folie[Titel der Folie][',
      '  - Erster Punkt',
      ']',
      '',
    ].join('\n');
  }
  return [
    heading,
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

/** The insert menu of a presentation, in this order. */
export const SLIDE_BLOCKS: Block[] = [
  {
    id: 'folie',
    label: 'Folie',
    text: '#folie[Titel der Folie][\n  - Erster Punkt\n]',
    select: 'Titel der Folie',
  },
  {id: 'abschnitt', label: 'Abschnittsfolie', text: '#abschnitt[Titel]', select: 'Titel'},
  {
    id: 'foto-folie',
    label: 'Folie mit Foto …',
    text: '#foto-folie(bild: image("bilder/foto.jpg"))[Titel][Text]',
    select: 'bilder/foto.jpg',
  },
  {
    id: 'vollbild',
    label: 'Vollbild-Foto …',
    text: '#vollbild(image("bilder/foto.jpg"))[Kurze Beschriftung]',
    select: 'bilder/foto.jpg',
  },
  {
    id: 'abschluss',
    label: 'Abschlussfolie',
    text: '#abschluss[Vielen Dank][\n  Kontaktzeilen\n]',
    select: 'Vielen Dank',
  },
];

/** A block as insertable snippet (same shape as imageSnippet in images.ts). */
export function blockSnippet(block: Block): {text: string; selectFrom: number; selectTo: number} {
  const selectFrom = Math.max(0, block.text.indexOf(block.select));
  return {text: block.text, selectFrom, selectTo: selectFrom + block.select.length};
}

export type HelpEntry = {name: string; purpose: string; example: string};

/** Short help: what each building block is for and how it looks in the source. */
export const BLOCK_HELP: HelpEntry[] = [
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

/** Short help for the presentation: what each slide is for and how it looks in the source. */
export const SLIDE_HELP: HelpEntry[] = [
  {
    name: 'Folie',
    purpose:
      'Inhaltsfolie mit Titel. Aufzählungen mit „-“, Absätze durch eine Leerzeile; was nicht mehr auf die Folie passt, kommt auf die nächste.',
    example: '#folie[Titel][\n  - Erster Punkt\n]',
  },
  {
    name: 'Abschnittsfolie',
    purpose: 'Kapiteltrenner zwischen zwei Themen. Die Nummer zählt von selbst weiter.',
    example: '#abschnitt[Titel]',
  },
  {
    name: 'Folie mit Foto',
    purpose:
      'Text links, Foto rechts. Ein Klick auf ein Bild der Bilderleiste bietet sie an („Als Folie mit Foto“), daneben „Nur das Bild“. ' +
      'Marken sind Punkte auf dem Foto: x und y in Prozent, gemessen von links oben.',
    example: '#foto-folie(bild: image("bilder/01.jpg"), marken: ((50%, 30%),))[Titel][Text]',
  },
  {
    name: 'Vollbild-Foto',
    purpose: 'Das Foto füllt die Folie; darunter steht eine kurze Beschriftung.',
    example: '#vollbild(image("bilder/01.jpg"))[Kurze Beschriftung]',
  },
  {
    name: 'Abschlussfolie',
    purpose: 'Letzte Folie mit Dank und Kontaktzeilen.',
    example: '#abschluss[Vielen Dank][Kontakt]',
  },
  {
    name: 'Marke',
    purpose: 'Verweist im Text auf die Marke mit dieser Nummer auf dem Foto.',
    example: 'Hutschiene #marke(1) sitzt fest',
  },
  {
    name: 'Deckblatt',
    purpose:
      'Steht am Anfang des Dokuments: Titel, Untertitel, Autor, Datum und Anlass. ' +
      'Die Werte zwischen den Anführungszeichen ändern; `none` lässt einen optionalen Wert weg.',
    example: '#show: praesentation.with(titel: "Titel", autor: "Name", datum: "02.12.2026")',
  },
];
