/**
 * A request the model may research on the web for: Mistral's conversations
 * API with its built-in web search. The LLM gateway cannot translate that, so
 * such a request goes in Mistral's own format, with Mistral's SDK, to the
 * Mistral services of the server (opencloud-compose: container
 * mistral-services under `<aiUrl>/mistral`). They set the model and the tools
 * themselves, add the key and have nothing stored at Mistral.
 *
 * Like every request of the assistant it is built from what the review dialog
 * shows and goes out only with "Senden", exactly once.
 */
import {MistralCore} from '@mistralai/mistralai/core.js';
import {betaConversationsStartStream} from '@mistralai/mistralai/funcs/betaConversationsStartStream.js';
import {
  type ConversationStreamRequest,
  ConversationStreamRequest$outboundSchema,
} from '@mistralai/mistralai/models/components/conversationstreamrequest.js';
import {
  composeMessage,
  gatewayAccess,
  MAX_TOKENS,
  type RequestParts,
  type RunningRequest,
  type Source,
  SYSTEM_PROMPT,
} from './assistant';

/** The target that can research; the service is Mistral's. */
export const SEARCH_TARGET = 'mistral';

let servicesLoading: Promise<string[]> | undefined;

/**
 * The server offers web search. Asked once per opening of the editor, like
 * the list of targets, and without content of the document.
 */
export function webSearchOffered(): Promise<boolean> {
  const access = gatewayAccess();
  if (!access) return Promise.resolve(false);
  servicesLoading ??= (async () => {
    try {
      const response = await fetch(`${access.base}/mistral/v1/services`, {
        credentials: 'omit',
        headers: access.token ? {Authorization: `Bearer ${access.token}`} : {},
      });
      if (!response.ok) throw new Error(String(response.status));
      const body = (await response.json()) as {services?: unknown};
      return Array.isArray(body.services) ? body.services.filter((entry) => typeof entry === 'string') : [];
    } catch {
      // No Mistral services on this server (or not reachable): no web search.
      return [];
    }
  })();
  return servicesLoading.then((services) => services.includes('web_search'));
}

/** Forgets the answer of the server (a new configuration of the assistant). */
export function resetWebSearch(): void {
  servicesLoading = undefined;
}

/**
 * The request for Mistral's conversations API from the parts the dialog
 * shows: the same system prompt and message as for every target, images and
 * PDFs as Mistral's own chunks. The server replaces `model` by its own.
 */
export function buildSearchRequest(parts: RequestParts): ConversationStreamRequest {
  const text = composeMessage(parts);
  const attachments = [
    ...parts.images.map((image) => ({
      type: 'image_url' as const,
      imageUrl: `data:${image.mediaType};base64,${image.data}`,
    })),
    ...(parts.documents ?? []).map((document) => ({
      type: 'document_url' as const,
      documentUrl: `data:application/pdf;base64,${document.data}`,
      documentName: document.name,
    })),
  ];
  return {
    model: SEARCH_TARGET,
    instructions: SYSTEM_PROMPT,
    inputs: [{role: 'user', content: attachments.length ? [...attachments, {type: 'text' as const, text}] : text}],
    tools: [{type: 'web_search'}],
    completionArgs: {maxTokens: MAX_TOKENS},
    store: false,
  };
}

/** The body as it goes over the wire (Mistral's field names), for the review dialog and the log. */
export function searchRequestBody(request: ConversationStreamRequest): object {
  return ConversationStreamRequest$outboundSchema.parse(request) as object;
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
    const access = gatewayAccess();
    if (!access) throw new Error('Der Assistent ist nicht eingerichtet.');
    const client = new MistralCore({serverURL: `${access.base}/mistral`, apiKey: access.token ?? ''});
    const result = await betaConversationsStartStream(client, request, {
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
    // Mistral names no reason; a stream without its closing event was cut short.
    return {text, stopReason: finished ? 'end_turn' : null, sources};
  })();
  return {done, abort: () => controller.abort()};
}

/** A message for the side panel from what the SDK, the Mistral services or Mistral report. */
export function describeSearchError(err: unknown): string {
  const failure = err as {statusCode?: number; body?: unknown; name?: string; message?: string} | null;
  const status = failure?.statusCode;
  const detail = typeof failure?.body === 'string' ? failure.body.slice(0, 300) : '';
  if (status === 401) return 'Die Sitzung ist abgelaufen. Bitte die Seite neu laden und erneut anmelden.';
  if (status === 404) return 'Die Websuche ist auf diesem Server nicht eingerichtet.';
  if (status === 413) return 'Die Anfrage ist für den Server zu groß.';
  if (status === 429) return 'Das Anfragelimit ist erreicht. Bitte später noch einmal versuchen.';
  if (status !== undefined && status >= 500) {
    return `Mistral ist gerade nicht erreichbar (Status ${status}). Später noch einmal versuchen oder ohne Websuche senden.`;
  }
  if (status) return `Mistral lehnt die Anfrage ab (Status ${status})${detail ? `: ${detail}` : '.'}`;
  if (failure?.name === 'ConnectionError') return 'Der Server ist nicht erreichbar (Netzverbindung prüfen).';
  return `Die Anfrage ist fehlgeschlagen: ${failure?.message ?? String(err)}`;
}
