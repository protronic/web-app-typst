/**
 * Mistral's document service (OCR): reads a PDF or a scan into Markdown, with
 * headings, lists and tables, and returns the images the document contains.
 * The assistant offers it as "Text auslesen" when the server offers the
 * service `ocr`, so that the text of a file goes along with a request instead
 * of the file, whatever the model can read.
 *
 * The call uses Mistral's own SDK and format and goes through the Mistral
 * services of the server (mistral.ts). It goes out only on a click, like
 * every other request of the assistant, and exactly once.
 */
import {ocrProcess} from '@mistralai/mistralai/funcs/ocrProcess.js';
import {mistralClient} from './mistral';

/** Stands for the model in the request; the server sets its own. */
const DOCUMENT_MODEL = 'mistral-ocr';

/** An image the document contains; `id` is its name in the Markdown (`![id](id)`). */
export type DocumentImage = {id: string; mediaType: string; data: string; bytes: number};
export type DocumentText = {markdown: string; pages: number; images: DocumentImage[]};

/**
 * The request to the document service; the file goes along as a data URL.
 * `includeImages`: the answer carries the images the document contains.
 */
export function documentRequest(name: string, mediaType: string, base64: string, includeImages = true): {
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
    includeImageBase64: includeImages,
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

/**
 * Reads a PDF or an image (Base64) with the document service. Where only the
 * text counts (the name suggestions for images, imageNames.ts),
 * `includeImages` is false.
 */
export async function readDocument(
  name: string,
  mediaType: string,
  base64: string,
  includeImages = true,
): Promise<DocumentText> {
  const result = await ocrProcess(mistralClient(), documentRequest(name, mediaType, base64, includeImages), {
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
