/**
 * Research on the web: Mistral's conversations API with its built-in web
 * search, in Mistral's own format and with Mistral's SDK, through the Mistral
 * services of the server (mistral.ts). They research with a model that can
 * search (their search model, whatever model is picked), set the tools
 * themselves and have nothing stored at Mistral.
 *
 * Research is a step of the review dialog, like "Text auslesen": only the
 * search terms the dialog shows go out, on the click. The result comes back
 * as Markdown with its sources, can be edited in the dialog and goes as
 * context (`<recherche>`) to the picked model with "Senden".
 *
 * Images the result names (`![…](https://…)`) the server fetches on a click
 * of its own (service `web_images`), so the dialog can put them into bilder/
 * like the images of a file that was read.
 */
import {betaConversationsStartStream} from '@mistralai/mistralai/funcs/betaConversationsStartStream.js';
import {
  type ConversationStreamRequest,
  ConversationStreamRequest$outboundSchema,
} from '@mistralai/mistralai/models/components/conversationstreamrequest.js';
import type {RunningRequest, Source} from './assistant';
import {mistralClient, MODEL, postService} from './mistral';

/** What the research model is asked to do with the search terms. */
export const RESEARCH_PROMPT = `Du recherchierst im Internet für einen Schreib-Assistenten, der deutschsprachige technische Dokumente verfasst. Suche zu der Anfrage und fasse zusammen, was du findest:

- auf Deutsch, als Markdown, sachlich und knapp: Stichpunkte oder kurze Absätze, Werte gern als Tabelle;
- Zahlen mit Einheit und Bedingungen so, wie die Quelle sie nennt;
- hinter jeder Angabe ihre Quelle als Markdown-Link [Titel](https://…);
- zeigt eine Quelle ein passendes Bild (Foto, Zeichnung, Diagramm, Maßbild), höchstens drei davon als Markdown-Bild ![kurze Beschreibung](https://…) mit der Adresse der Bilddatei oder, wenn du die nicht kennst, der Seite mit dem Bild, dahinter die Quelle; keine Logos und Symbole, keine erfundenen Adressen;
- keine Einleitung, keine Empfehlungen, kein Typst.

Erfinde nichts. Widersprechen sich Quellen, nenne beide. Findest du nichts Belastbares, schreibe das.`;

/** The research request for the search terms the dialog shows; the server sets the model. */
export function buildResearchRequest(query: string): ConversationStreamRequest {
  return {
    model: MODEL,
    instructions: RESEARCH_PROMPT,
    inputs: [{role: 'user', content: query}],
    tools: [{type: 'web_search'}],
    store: false,
  };
}

/** The body as it goes over the wire (Mistral's field names), for the log. */
export function searchRequestBody(request: ConversationStreamRequest): object {
  return ConversationStreamRequest$outboundSchema.parse(request) as object;
}

/**
 * The result as the dialog shows it: the answer, followed by the sources
 * Mistral names that the answer does not link already.
 */
export function researchMarkdown(text: string, sources: Source[]): string {
  const body = text.trim();
  const missing = sources.filter((source) => !body.includes(source.url));
  if (!missing.length) return body;
  const list = missing.map((source) => `- [${source.title.replace(/[[\]]/g, '')}](${source.url})`).join('\n');
  return `${body}\n\nQuellen:\n${list}`;
}

/** The search terms of a web search the model started, when they can be read. */
function searchQuery(toolArguments: string): string {
  try {
    const parsed = JSON.parse(toolArguments) as {query?: unknown};
    return typeof parsed.query === 'string' ? parsed.query : '';
  } catch {
    return '';
  }
}

/**
 * Sends the request; `onText` gets the answer as it grows, `onSearch` the
 * terms of every search the model runs. The answer names its sources.
 */
export function sendSearchRequest(
  request: ConversationStreamRequest,
  onText: (text: string) => void,
  onSearch: (query: string) => void,
): RunningRequest {
  const controller = new AbortController();
  const done = (async () => {
    const result = await betaConversationsStartStream(mistralClient(), request, {
      retries: {strategy: 'none'},
      fetchOptions: {signal: controller.signal},
    });
    if (!result.ok) throw result.error;
    let text = '';
    let finished = false;
    const sources: Source[] = [];
    for await (const {data} of result.value) {
      if (data.type === 'message.output.delta') {
        const content = data.content;
        if (typeof content === 'string') text += content;
        else if (content.type === 'text') text += content.text;
        else if (content.type === 'tool_reference' && content.url && !sources.some((source) => source.url === content.url)) {
          sources.push({title: content.title || content.url, url: content.url});
        }
        if (typeof content === 'string' || content.type === 'text') onText(text);
      } else if (data.type === 'tool.execution.started') {
        if (data.name === 'web_search' || data.name === 'web_search_premium') onSearch(searchQuery(data.arguments));
      } else if (data.type === 'conversation.response.done') {
        finished = true;
      } else if (data.type === 'conversation.response.error') {
        throw new Error(data.message);
      }
    }
    // This API names no reason; a stream without its closing event was cut short.
    return {text, stopReason: finished ? 'stop' : null, sources};
  })();
  return {done, abort: () => controller.abort()};
}

export type WebImageLink = {alt: string; url: string};

/** Images on the web the result names, `![alt](https://…)`, each address once. */
export function webImagesIn(markdown: string): WebImageLink[] {
  const found: WebImageLink[] = [];
  for (const match of markdown.matchAll(/!\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)/g)) {
    const url = match[2]!;
    if (!found.some((link) => link.url === url)) found.push({alt: match[1]!.trim(), url});
  }
  return found;
}

const IMAGE_EXTENSIONS: Record<string, string> = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp'};

export function webImageExtension(mediaType: string): string {
  return IMAGE_EXTENSIONS[mediaType] ?? 'jpg';
}

/** Why the server could not fetch an image, short, for the list in the dialog. */
function imageFailure(status: number, message: string): string {
  if (status === 401) return 'Sitzung abgelaufen, Seite neu laden';
  if (status === 404 && !/answers with status/.test(message)) return 'auf diesem Server nicht eingerichtet';
  if (status === 403) return 'keine öffentliche Adresse';
  if (status === 413) return 'zu groß';
  if (status === 415) return 'kein Bild (PNG, JPEG, GIF oder WebP)';
  if (status === 504) return 'Zeitüberschreitung';
  const answered = /answers with status (\d+)/.exec(message);
  if (answered) return `die Seite antwortet mit Status ${answered[1]}`;
  if (status === 502) return 'Seite nicht erreichbar';
  if (status === 400) return 'keine gültige Adresse';
  return `Status ${status}`;
}

/** Fetches an image the result names through the server: its bytes and type. */
export async function fetchWebImage(url: string, signal?: AbortSignal): Promise<{data: ArrayBuffer; mediaType: string}> {
  let response: Response;
  try {
    response = await postService('/v1/web_image', {url}, signal);
  } catch {
    throw new Error('Server nicht erreichbar');
  }
  if (!response.ok) {
    let message = '';
    try {
      message = String(((await response.json()) as {message?: unknown}).message ?? '');
    } catch {
      // Not JSON: the answer of a proxy on the way.
    }
    throw new Error(imageFailure(response.status, message));
  }
  const mediaType = (response.headers.get('content-type') ?? '').split(';')[0]!.trim();
  if (!IMAGE_EXTENSIONS[mediaType]) throw new Error('kein Bild (PNG, JPEG, GIF oder WebP)');
  return {data: await response.arrayBuffer(), mediaType};
}
