import type {IncomingMessage, ServerResponse} from 'node:http';
import type {Plugin} from 'vite';

/**
 * Stands for the LLM gateway (ai/llm-gateway.yml in opencloud-compose) on the
 * address of the harness page: `/llm/v1/models`, `/llm/v1/messages` (Messages
 * format with streaming) and `/llm/v1/messages/count_tokens`. No real model
 * is called.
 *
 * The test steers it through `/llm/__mock`: POST sets how the next requests
 * are answered, GET returns what arrived (headers, body, whether the client
 * cut the connection), DELETE resets both.
 */
type Behaviour = {
  models: string[];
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
  models: ['mistral', 'claude', 'lokal'],
  text: 'Antwort des nachgebildeten Gateways.',
  stopReason: 'end_turn',
  delay: 15,
  status: 0,
});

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
    if (req.method === 'POST' && path === '/v1/messages/count_tokens') {
      entry.completed = true;
      return json(res, 200, {input_tokens: Math.ceil(JSON.stringify(body).length / 4)});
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
        model: body.model,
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
