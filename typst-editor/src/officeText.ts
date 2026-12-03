/**
 * The text of Word (.docx) and OpenDocument (.odt) files, for the assistant:
 * existing documentation that goes along with a request, mostly to be
 * converted to Typst. Both formats are ZIP archives with one XML file that
 * holds the text; it is read in the browser, without a dependency.
 */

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
    /<text:(h|p)(\s[^>]*)?>([\s\S]*?)<\/text:\1>|<text:(?:h|p)(?:\s[^>]*)?\/>|<text:list-item[\s>]|<table:table-cell[\s>]|<\/table:table-cell>|<\/table:table-row>/g;
  // The first paragraph of a list item gets the list marker.
  let listItem = false;
  for (const token of xml.matchAll(pattern)) {
    const part = token[0];
    if (part.startsWith('<text:list-item')) listItem = true;
    else if (part.startsWith('<table:table-cell')) out.openCell();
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
      else if (listItem && text.trim()) text = `- ${text.trim()}`;
      if (text.trim()) listItem = false;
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
