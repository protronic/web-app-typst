/**
 * Research on the web, through the Mistral services of the server
 * (mistral.ts), in one of two ways:
 *
 * - The search of the server itself (service `search`, `POST /v1/search`):
 *   the search terms go to the server's own search, which answers with a few
 *   hits (title, address, excerpt). No model takes part; the hits are the
 *   result. Used wherever the server offers it.
 * - Mistral's conversations API with its built-in web search (service
 *   `web_search`), in Mistral's own format and with Mistral's SDK: the
 *   fallback for an older server without `search`. It researches with a model
 *   that can search (the server's search model, whatever model is picked),
 *   sets the tools itself and has nothing stored at Mistral.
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

// --- The search of the server itself ----------------------------------------------------

/** The longest search terms the server takes, in characters. */
export const OWN_SEARCH_QUERY_LIMIT = 400;

/** The body of `POST /v1/search`: nothing but the search terms the dialog shows. */
export function buildOwnSearchRequest(query: string): {query: string} {
  return {query};
}

/** A hit of the server's search. */
type SearchHit = {title: string; url: string; snippet: string};

/** One line of Markdown text: no line breaks, no brackets that would end a link early. */
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The hits of an answer `{"results": [{title, url, snippet}]}`; what is no hit with a web address is left out. */
function searchHits(body: unknown): SearchHit[] {
  const results = (body as {results?: unknown} | null)?.results;
  if (!Array.isArray(results)) return [];
  const hits: SearchHit[] = [];
  for (const entry of results as Array<{title?: unknown; url?: unknown; snippet?: unknown} | null>) {
    const url = typeof entry?.url === 'string' ? entry.url.trim() : '';
    if (!/^https?:\/\/[^\s()]+$/i.test(url) || hits.some((hit) => hit.url === url)) continue;
    const title = typeof entry?.title === 'string' ? oneLine(entry.title).replace(/[[\]]/g, '') : '';
    hits.push({title: title || url, url, snippet: typeof entry?.snippet === 'string' ? oneLine(entry.snippet) : ''});
  }
  return hits;
}

/** The hits as the dialog shows them: a list, each hit with its title and address as the source. */
function hitsMarkdown(hits: SearchHit[]): string {
  return hits.map((hit) => `- [${hit.title}](${hit.url})${hit.snippet ? `: ${hit.snippet}` : ''}`).join('\n');
}

/** A refusal of the server's search, with what its answer says. */
class SearchFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryAfter: number,
  ) {
    super(message);
  }
}

/**
 * Sends the search terms to the server's search. The result is the list of
 * hits as Markdown, its sources the hits; `abort()` cuts the connection, and
 * the server stops the search with it.
 */
export function sendOwnSearch(request: {query: string}): RunningRequest {
  const controller = new AbortController();
  const done = (async () => {
    const response = await postService('/v1/search', request, controller.signal);
    if (!response.ok) {
      let message = '';
      try {
        message = String(((await response.json()) as {message?: unknown}).message ?? '');
      } catch {
        // Not JSON: the answer of a proxy on the way.
      }
      throw new SearchFailure(response.status, message, Number(response.headers.get('retry-after')) || 0);
    }
    const hits = searchHits(await response.json());
    return {text: hitsMarkdown(hits), stopReason: 'stop', sources: hits.map(({title, url}) => ({title, url}))};
  })();
  return {done, abort: () => controller.abort()};
}

/** A readable message from what the server's search reports. */
export function describeOwnSearchError(err: unknown): string {
  if (err instanceof SearchFailure) {
    const {status, retryAfter} = err;
    if (status === 401) return 'Die Sitzung ist abgelaufen. Bitte die Seite neu laden und erneut anmelden.';
    if (status === 404) return 'Die Websuche ist auf diesem Server nicht eingerichtet.';
    if (status === 429) {
      const wait = retryAfter > 0 ? `in ${Math.ceil(retryAfter)} Sekunden` : 'später';
      return `Das Anfragelimit ist erreicht. Bitte ${wait} noch einmal versuchen.`;
    }
    if (status === 504) return 'Die Suche des Servers hat zu lange gebraucht. Später noch einmal versuchen oder ohne Recherche senden.';
    if (status >= 500) {
      return `Die Suche des Servers ist gerade nicht erreichbar (Status ${status}). Später noch einmal versuchen oder ohne Recherche senden.`;
    }
    const detail = err.message.trim().slice(0, 300);
    return `Der Server lehnt die Suchanfrage ab (Status ${status})${detail ? `: ${detail}` : '.'}`;
  }
  if (err instanceof TypeError) return 'Der Server ist nicht erreichbar (Netzverbindung prüfen).';
  return `Die Recherche ist fehlgeschlagen: ${(err as {message?: string} | null)?.message ?? String(err)}`;
}

// --- Images the result names ------------------------------------------------------------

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
