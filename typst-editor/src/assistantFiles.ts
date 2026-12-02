/**
 * Files of the OpenCloud space that go along with a request of the assistant
 * (existing documentation that is to be read or converted to Typst). Text
 * files go as text, Word and OpenDocument files as the text they contain,
 * PDFs and images as attachments. Everything is read in the browser, and only
 * for a file the user picked in the review dialog.
 */

/** How a file goes along; undefined: not supported. */
export type FileKind = 'text' | 'office' | 'pdf' | 'image';

const TEXT = /\.(?:txt|md|markdown|csv|tsv|typ|tex|bib|html?|xml|json|ya?ml|rst|adoc|log|ini)$/i;
const OFFICE = /\.(?:docx|odt)$/i;
const IMAGE = /\.(?:png|jpe?g|gif|webp)$/i;

export function fileKind(name: string): FileKind | undefined {
  if (TEXT.test(name)) return 'text';
  if (OFFICE.test(name)) return 'office';
  if (/\.pdf$/i.test(name)) return 'pdf';
  if (IMAGE.test(name)) return 'image';
  return undefined;
}

export const FILE_KIND_LABELS: Record<FileKind, string> = {
  text: 'Text',
  office: 'nur der Text, ohne Bilder und Formatierung',
  pdf: 'PDF als Anhang',
  image: 'Bild als Anhang',
};

/** Limits per file: characters of text, bytes of an attachment. */
export const FILE_TEXT_LIMIT = 300_000;
export const FILE_BINARY_LIMIT = 8_000_000;

// --- Word (.docx) and OpenDocument (.odt) ----------------------------------------
// Both are ZIP archives with one XML file that holds the text.

function entities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, name: string) => {
    const key = name.toLowerCase();
    if (key.startsWith('#x')) return String.fromCodePoint(parseInt(key.slice(2), 16));
    if (key.startsWith('#')) return String.fromCodePoint(parseInt(key.slice(1), 10));
    return {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"}[key] ?? whole;
  });
}

/** One file of a ZIP archive (stored or deflated), read through the central directory. */
async function zipEntry(archive: ArrayBuffer, wanted: string): Promise<Uint8Array | undefined> {
  const view = new DataView(archive);
  let end = archive.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('kein ZIP-Archiv');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  for (let index = 0; index < count && view.getUint32(at, true) === 0x02014b50; index++) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = decoder.decode(new Uint8Array(archive, at + 46, nameLength));
    if (name === wanted) {
      const local = view.getUint32(at + 42, true);
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = new Uint8Array(archive, start, size);
      if (method === 0) return data;
      if (method !== 8) throw new Error('unbekannte Kompression');
      const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return undefined;
}

/**
 * Collects paragraphs and table rows; `add` gets a paragraph, the tokens for
 * cells and rows arrive in document order.
 */
class Lines {
  readonly lines: string[] = [];
  private cell: string[] | null = null;
  private row: string[] = [];

  add(text: string): void {
    if (this.cell) this.cell.push(text.trim());
    else this.lines.push(text);
  }

  openCell(): void {
    this.cell = [];
  }

  closeCell(): void {
    this.row.push((this.cell ?? []).filter(Boolean).join(' / '));
    this.cell = null;
  }

  closeRow(): void {
    if (this.row.length) this.lines.push(`| ${this.row.join(' | ')} |`);
    this.row = [];
  }

  text(): string {
    return this.lines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
}

function docxText(xml: string): string {
  const out = new Lines();
  for (const token of xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>|<w:tc[\s>]|<\/w:tc>|<\/w:tr>/g)) {
    const part = token[0];
    if (part.startsWith('<w:tc')) out.openCell();
    else if (part === '</w:tc>') out.closeCell();
    else if (part === '</w:tr>') out.closeRow();
    else {
      let text = '';
      for (const run of part.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\s*\/>|<w:(?:br|cr)\b[^>]*\/>/g)) {
        text += run[1] !== undefined ? entities(run[1]) : run[0].startsWith('<w:tab') ? '\t' : '\n';
      }
      // Heading styles: "Heading1", German "berschrift1" (Überschrift), "Titel".
      const style = /<w:pStyle\s+w:val="([^"]*)"/.exec(part)?.[1] ?? '';
      const level = /(?:heading|berschrift)\s*(\d)/i.exec(style)?.[1];
      if (text.trim() && level) text = `${'#'.repeat(Number(level))} ${text.trim()}`;
      else if (text.trim() && /^(?:title|titel)$/i.test(style)) text = `# ${text.trim()}`;
      else if (text.trim() && part.includes('<w:numPr>')) text = `- ${text.trim()}`;
      out.add(text);
    }
  }
  return out.text();
}

function odtText(xml: string): string {
  const out = new Lines();
  const pattern =
    /<text:(h|p)(\s[^>]*)?>([\s\S]*?)<\/text:\1>|<text:(?:h|p)(?:\s[^>]*)?\/>|<table:table-cell[\s>]|<\/table:table-cell>|<\/table:table-row>/g;
  for (const token of xml.matchAll(pattern)) {
    const part = token[0];
    if (part.startsWith('<table:table-cell')) out.openCell();
    else if (part === '</table:table-cell>') out.closeCell();
    else if (part === '</table:table-row>') out.closeRow();
    else {
      let text = entities(
        (token[3] ?? '')
          .replace(/<text:tab\s*\/>/g, '\t')
          .replace(/<text:line-break\s*\/>/g, '\n')
          .replace(/<text:s\b[^>]*\/>/g, ' ')
          .replace(/<[^>]+>/g, ''),
      );
      const level = /text:outline-level="(\d)"/.exec(token[2] ?? '')?.[1];
      if (token[1] === 'h' && text.trim()) text = `${'#'.repeat(Number(level ?? 1))} ${text.trim()}`;
      out.add(text);
    }
  }
  return out.text();
}

/**
 * The text of a .docx or .odt file: paragraphs as lines, headings marked with
 * `#` by their level, list items with `-`, table rows as `| a | b |`. Images
 * and formatting are left out.
 */
export async function officeText(data: ArrayBuffer, name: string): Promise<string> {
  const odt = /\.odt$/i.test(name);
  const xml = await zipEntry(data, odt ? 'content.xml' : 'word/document.xml');
  if (!xml) throw new Error('kein Text gefunden');
  const text = new TextDecoder().decode(xml);
  return odt ? odtText(text) : docxText(text);
}
