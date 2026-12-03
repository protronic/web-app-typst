/**
 * Mistral's document service (OCR) behind the LLM gateway: reads a PDF or a
 * scan into Markdown, with headings, lists and tables, and returns the images
 * the document contains. The assistant offers it as "Text auslesen" when the
 * gateway lists it (DOCUMENT_MODEL), so that the text of a file goes along
 * with a request instead of the file, whatever the target can read.
 *
 * The call uses Mistral's own SDK and format; the gateway hands it on to
 * Mistral with the key it holds. It goes out only on a click, like every
 * other request of the assistant, and exactly once.
 */
import {MistralCore} from '@mistralai/mistralai/core.js';
import {ocrProcess} from '@mistralai/mistralai/funcs/ocrProcess.js';
import {DOCUMENT_MODEL, gatewayAccess} from './assistant';

/** An image the document contains; `id` is its name in the Markdown (`![id](id)`). */
export type DocumentImage = {id: string; mediaType: string; data: string; bytes: number};
export type DocumentText = {markdown: string; pages: number; images: DocumentImage[]};

/** The request to the document service; the file goes along as a data URL. */
export function documentRequest(name: string, mediaType: string, base64: string): {
  model: string;
  document: {type: 'document_url'; documentUrl: string; documentName: string} | {type: 'image_url'; imageUrl: string};
  includeImageBase64: boolean;
} {
  const url = `data:${mediaType};base64,${base64}`;
  return {
    model: DOCUMENT_MODEL,
    document: mediaType.startsWith('image/')
      ? {type: 'image_url', imageUrl: url}
      : {type: 'document_url', documentUrl: url, documentName: name},
    includeImageBase64: true,
  };
}

const MEDIA_TYPES: Record<string, string> = {jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp'};

/** An image of the answer: a data URL, or bare Base64 with the type in the name. */
function documentImage(id: string, value: string): DocumentImage {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(value);
  const data = match ? match[2]! : value;
  const mediaType = match ? match[1]! : (MEDIA_TYPES[id.toLowerCase().split('.').pop() ?? ''] ?? 'image/jpeg');
  return {id, mediaType, data, bytes: Math.floor((data.length * 3) / 4)};
}

/** Reads a PDF or an image (Base64) with the document service. */
export async function readDocument(name: string, mediaType: string, base64: string): Promise<DocumentText> {
  const access = gatewayAccess();
  if (!access) throw new Error('Der Assistent ist nicht eingerichtet.');
  const client = new MistralCore({serverURL: access.base, apiKey: access.token ?? ''});
  const result = await ocrProcess(client, documentRequest(name, mediaType, base64), {
    retries: {strategy: 'none'},
    timeoutMs: 300_000,
  });
  if (!result.ok) throw result.error;
  const pages = [...result.value.pages].sort((a, b) => a.index - b.index);
  return {
    markdown: pages
      .map((page) => page.markdown.trim())
      .filter(Boolean)
      .join('\n\n'),
    pages: pages.length,
    images: pages.flatMap((page) =>
      page.images.flatMap((image) => (image.imageBase64 ? [documentImage(image.id, image.imageBase64)] : [])),
    ),
  };
}

/** A message for the dialog from what the SDK or the gateway reports. */
export function describeDocumentError(err: unknown): string {
  const status = (err as {statusCode?: number} | null)?.statusCode;
  if (status === 401) return 'Die Sitzung ist abgelaufen. Bitte die Seite neu laden und erneut anmelden.';
  if (status === 413) return 'Die Datei ist für das Gateway zu groß.';
  if (status === 429) return 'Das Anfragelimit ist erreicht. Bitte später noch einmal versuchen.';
  if (status && status >= 500) return 'Der Dokumentendienst ist nicht erreichbar.';
  if (status) return `Der Dokumentendienst hat die Datei abgelehnt (${status}).`;
  return `Die Datei konnte nicht ausgelesen werden: ${err instanceof Error ? err.message : String(err)}`;
}
