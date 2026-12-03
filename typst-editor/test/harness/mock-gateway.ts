import type {IncomingMessage, ServerResponse} from 'node:http';
import type {Plugin} from 'vite';

/**
 * Stands for the LLM gateway (ai/llm-gateway.yml in opencloud-compose) on the
 * address of the harness page: `/llm/v1/models`, `/llm/v1/messages` (Messages
 * format with streaming), `/llm/v1/messages/count_tokens` and `/llm/v1/ocr`
 * (Mistral's document service, in Mistral's format). Below `/llm/mistral` it
 * stands for the Mistral services of that module: `/v1/services` and
 * `/v1/conversations` (Mistral's conversations API with web search, as
 * server-sent events). No real model is called.
 *
 * The test steers it through `/llm/__mock`: POST sets how the next requests
 * are answered, GET returns what arrived (headers, body, whether the client
 * cut the connection), DELETE resets both.
 */
type Behaviour = {
  models: string[];
  /** What the Mistral services offer (`web_search`). */
  services: string[];
  /** Answer text, streamed in pieces. */
  text: string;
  stopReason: string;
  /** Milliseconds between two pieces. */
  delay: number;
  /** Answer /v1/messages with this error status instead. */
  status: number;
};

type Entry = {
  method: string;
  path: string;
  authorization: string | null;
  apiKey: string | null;
  body: unknown;
  /** The client closed the connection before the answer was complete. */
  aborted: boolean;
  completed: boolean;
};

const TOKEN = 'harness-token';
const defaults = (): Behaviour => ({
  // Three targets and Mistral's document service, as ai/llm-gateway.yml lists them.
  models: ['mistral', 'claude', 'lokal', 'mistral-ocr'],
  services: ['web_search'],
  text: 'Antwort des nachgebildeten Gateways.',
  stopReason: 'end_turn',
  delay: 15,
  status: 0,
});

// What Mistral's OCR answers for a document of two pages with one image
// (8 x 6 pixels, JPEG): Markdown per page, images named by their id.
const OCR_IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAGAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDlqKKK7zyj/9k=';
const OCR_PAGES = [
  {
    index: 0,
    markdown: '# Kurzanleitung\n\n| Pin | Signal |\n| --- | --- |\n| 1 | GND |\n\n![img-0.jpeg](img-0.jpeg)',
    images: [{id: 'img-0.jpeg', top_left_x: 10, top_left_y: 20, bottom_right_x: 110, bottom_right_y: 90, image_base64: OCR_IMAGE}],
    dimensions: {dpi: 200, height: 2200, width: 1700},
  },
  {
    index: 1,
    markdown: '## Anschluss\n\nText der zweiten Seite.',
    images: [],
    dimensions: {dpi: 200, height: 2200, width: 1700},
  },
];

const ERROR_TYPES: Record<number, string> = {
  400: 'invalid_request_error',
  401: 'authentication_error',
  429: 'rate_limit_error',
};

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : null);
      } catch {
        resolve(data);
      }
    });
  });
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function fail(res: ServerResponse, status: number, message: string): void {
  json(res, status, {type: 'error', error: {type: ERROR_TYPES[status] ?? 'api_error', message}});
}

export function mockGateway(base = '/llm'): Plugin {
  let behaviour = defaults();
  let log: Entry[] = [];

  async function handle(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    if (path === '/__mock') {
      if (req.method === 'POST') behaviour = {...behaviour, ...((await readBody(req)) as Partial<Behaviour>)};
      if (req.method === 'DELETE') {
        behaviour = defaults();
        log = [];
      }
      return json(res, 200, {behaviour, log});
    }

    const header = (name: string): string | null => {
      const value = req.headers[name];
      return typeof value === 'string' ? value : null;
    };
    const entry: Entry = {
      method: req.method ?? '',
      path,
      authorization: header('authorization'),
      apiKey: header('x-api-key'),
      body: req.method === 'POST' ? await readBody(req) : null,
      aborted: false,
      completed: false,
    };
    log.push(entry);
    // Like the OpenCloud proxy: only a logged-in user gets through.
    if (entry.authorization !== `Bearer ${TOKEN}`) return fail(res, 401, 'unauthorized');

    if (req.method === 'GET' && path === '/v1/models') {
      entry.completed = true;
      return json(res, 200, {data: behaviour.models.map((id) => ({id}))});
    }
    const body = (entry.body ?? {}) as {model?: string; stream?: boolean};
    if (req.method === 'GET' && path === '/mistral/v1/services') {
      entry.completed = true;
      return json(res, 200, {services: behaviour.services, model: 'mistral-large-latest'});
    }
    if (req.method === 'POST' && path === '/mistral/v1/conversations') {
      if (!behaviour.services.includes('web_search')) {
        entry.completed = true;
        return json(res, 404, {object: 'error', message: 'web_search is not offered', type: 'mistral_services_error', code: 404});
      }
      if (behaviour.status) {
        entry.completed = true;
        return json(res, behaviour.status, {detail: [{loc: ['body'], msg: `mock status ${behaviour.status}`, type: 'value_error'}]});
      }
      return converse(res, entry);
    }
    if (req.method === 'POST' && path === '/v1/messages/count_tokens') {
      entry.completed = true;
      return json(res, 200, {input_tokens: Math.ceil(JSON.stringify(body).length / 4)});
    }
    if (req.method === 'POST' && path === '/v1/ocr') {
      entry.completed = true;
      if (!behaviour.models.includes(body.model ?? '')) return fail(res, 400, `unknown model: ${body.model}`);
      return json(res, 200, {
        pages: OCR_PAGES,
        model: 'mistral-ocr-latest',
        document_annotation: null,
        usage_info: {pages_processed: OCR_PAGES.length, doc_size_bytes: 1},
      });
    }
    if (req.method !== 'POST' || path !== '/v1/messages') return fail(res, 404, 'not found');
    if (behaviour.status) {
      entry.completed = true;
      return fail(res, behaviour.status, `mock status ${behaviour.status}`);
    }
    if (!behaviour.models.includes(body.model ?? '')) {
      entry.completed = true;
      return fail(res, 400, `unknown model: ${body.model}`);
    }

    return messages(res, entry, body.model);
  }

  /** Mistral's conversations API: one web search, the answer in pieces, one source, the usage. */
  async function converse(res: ServerResponse, entry: Entry): Promise<void> {
    const {text, delay} = behaviour;
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    const event = (type: string, data: object): void => {
      res.write(`event: ${type}\ndata: ${JSON.stringify({type, created_at: new Date().toISOString(), ...data})}\n\n`);
    };
    let closed = false;
    res.on('close', () => {
      closed = true;
      if (!entry.completed) entry.aborted = true;
    });
    const message = {output_index: 1, id: 'msg_mock', role: 'assistant', model: 'mistral-large-latest'};
    event('conversation.response.started', {conversation_id: `conv_mock_${log.length}`});
    event('tool.execution.started', {output_index: 0, id: 'tool_mock', name: 'web_search', arguments: '{"query":"Anzugsdrehmoment M4"}'});
    await new Promise((resolve) => setTimeout(resolve, delay));
    event('tool.execution.done', {output_index: 0, id: 'tool_mock', name: 'web_search'});
    for (const piece of text.match(/[\s\S]{1,12}/g) ?? []) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (closed) return;
      event('message.output.delta', {...message, content_index: 0, content: piece});
    }
    event('message.output.delta', {
      ...message,
      content_index: 1,
      content: {type: 'tool_reference', tool: 'web_search', title: 'Drehmomente für Schrauben', url: 'https://example.org/drehmoment'},
    });
    event('conversation.response.done', {
      usage: {prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, connector_tokens: 500, connectors: {web_search: 1}},
    });
    entry.completed = true;
    res.end();
  }

  async function messages(res: ServerResponse, entry: Entry, model: string | undefined): Promise<void> {
    const {text, stopReason, delay} = behaviour;
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    const event = (type: string, data: object): void => {
      res.write(`event: ${type}\ndata: ${JSON.stringify({type, ...data})}\n\n`);
    };
    let closed = false;
    res.on('close', () => {
      closed = true;
      if (!entry.completed) entry.aborted = true;
    });
    event('message_start', {
      message: {
        id: `msg_mock_${log.length}`,
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: {input_tokens: 1, output_tokens: 0},
      },
    });
    event('content_block_start', {index: 0, content_block: {type: 'text', text: ''}});
    for (const piece of text.match(/[\s\S]{1,12}/g) ?? []) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (closed) return;
      event('content_block_delta', {index: 0, delta: {type: 'text_delta', text: piece}});
    }
    event('content_block_stop', {index: 0});
    event('message_delta', {delta: {stop_reason: stopReason, stop_sequence: null}, usage: {output_tokens: 1}});
    event('message_stop', {});
    entry.completed = true;
    res.end();
  }

  return {
    name: 'harness-mock-llm-gateway',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0]!;
        if (!path.startsWith(`${base}/`)) return next();
        handle(req, res, path.slice(base.length)).catch((err) => {
          if (!res.headersSent) fail(res, 500, String(err));
          else res.end();
        });
      });
    },
  };
}
