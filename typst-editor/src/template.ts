/**
 * Work instructions and test instructions from the shared template: where the
 * template lives in the space, the source of a new document, the building
 * blocks the insert menu offers and the short help for them.
 */
// The starting version of the template; the examples compile against the
// same file.
import starterTemplate from '../../examples/vorlagen/arbeitsanweisung.typ?raw';

/**
 * Fixed place of the template in every space. Logo, colours and document
 * head are adjusted there, all documents follow.
 */
export const TEMPLATE_PATH = '/vorlagen/arbeitsanweisung.typ';

/** Written to TEMPLATE_PATH when the space has no template yet. */
export const TEMPLATE_STARTER: string = starterTemplate;

const TEMPLATE_IMPORT = `#import "${TEMPLATE_PATH}": *`;

/** The document imports the template (by any path). */
export function importsTemplate(source: string): boolean {
  return /#import\s+"[^"]*arbeitsanweisung\.typ"/.test(source);
}

/** Import line to put at the start of a document that lacks it ("" otherwise). */
export function missingImport(source: string): string {
  return importsTemplate(source) ? '' : `${TEMPLATE_IMPORT}\n\n`;
}

export type DocumentKind = {art: string; prefix: string; steps: string};

export const DOCUMENT_KINDS: DocumentKind[] = [
  {art: 'Arbeitsanweisung', prefix: 'AA-', steps: 'Arbeitsschritte'},
  {art: 'Prüfanleitung', prefix: 'PA-', steps: 'Prüfschritte'},
];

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

/** Folder and file name of a new instruction: `AA-001 Gehäuse prüfen` -> `aa-001-gehaeuse-pruefen`. */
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
