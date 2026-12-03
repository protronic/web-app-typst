/**
 * A request the model may research on the web for: Mistral's conversations
 * API with its built-in web search, in Mistral's own format and with Mistral's
 * SDK, through the Mistral services of the server (mistral.ts). They set the
 * model and the tools themselves and have nothing stored at Mistral.
 *
 * Like every request of the assistant it is built from what the review dialog
 * shows and goes out only with "Senden", exactly once.
 */
import {betaConversationsStartStream} from '@mistralai/mistralai/funcs/betaConversationsStartStream.js';
import {
  type ConversationStreamRequest,
  ConversationStreamRequest$outboundSchema,
} from '@mistralai/mistralai/models/components/conversationstreamrequest.js';
import {
  MAX_TOKENS,
  messageContent,
  type RequestParts,
  type RunningRequest,
  type Source,
  SYSTEM_PROMPT,
} from './assistant';
import {mistralClient, MODEL} from './mistral';

/**
 * The request for Mistral's conversations API from the parts the dialog
 * shows: the same system prompt and message as without web search.
 */
export function buildSearchRequest(parts: RequestParts): ConversationStreamRequest {
  return {
    model: MODEL,
    instructions: SYSTEM_PROMPT,
    inputs: [{role: 'user', content: messageContent(parts)}],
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
