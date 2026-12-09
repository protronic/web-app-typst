import type {IncomingMessage, ServerResponse} from 'node:http';
import type {Plugin} from 'vite';

/**
 * Stands for the Mistral services of the server (container `mistral-services`
 * of ai/llm-gateway.yml in opencloud-compose) on the address of the harness
 * page. Everything is below `/llm/mistral`, in Mistral's own format:
 * `GET /v1/services` (what is offered and the name of the chat model),
 * `POST /v1/chat/completions` (streamed as server-sent events),
 * `POST /v1/ocr` (the document service; `ocrTexts` sets what it reads in images),
 * `GET /v1/skills` and `GET /v1/skills/<name>` (skills, when `services` has
 * `skills`), `POST /v1/search` (the search of the server itself, when
 * `services` has `search`: hits as JSON, no model), `POST /v1/conversations`
 * (the conversations API with web search, as server-sent events) and
 * `POST /v1/web_image` (an image the research names: a PNG for every
 * address on example.org but …/fehlt…, which the "site" answers with 404).
 * No real model is called and nothing is fetched from the web.
 *
 * The test steers it through `/llm/__mock`: POST sets how the next requests
 * are answered, GET returns what arrived (headers, body, whether the client
 * cut the connection), DELETE resets both.
 */
type Behaviour = {
  /**
   * What the server offers: `chat`, `ocr`, `web_search`, `web_images`,
   * `skills`, `search`. The default is an older server, without `search`.
   */
  services: string[];
  /** The chat model the server uses, whatever a request names. */
  model: string;
  /** The models a request may pick (`models` of the services answer); empty: no choice. */
  models: Array<{id: string; effort: string}>;
  /** A fixed model for web search (`search_model`); empty: none. */
  searchModel: string;
  /** The hits `POST /v1/search` answers with. */
  searchResults: Array<{title: string; url: string; snippet: string}>;
  /** Milliseconds the search takes. */
  searchDelay: number;
  /** Answer the search with this error status instead (429 with `Retry-After: 30`). */
  searchStatus: number;
  /** Limit the server reports for the length of an answer (`max_tokens`); 0: none. */
  maxTokens: number;
  /** Answer text, streamed in pieces. */
  text: string;
  /** `finish_reason` of a chat completion. */
  finishReason: string;
  /** Milliseconds between two pieces. */
  delay: number;
  /** Answer chat completions and conversations with this error status instead. */
  status: number;
  /**
   * The texts the document service reads in the next images (`image_url`),
   * one per request, "" for an image without text. Used up, or for a PDF: the
   * document of two pages below.
   */
  ocrTexts: string[];
  /** Answer the document service with this error status instead. */
  ocrStatus: number;
  /** The skills the server delivers when `services` has `skills`. */
  skills: Array<{name: string; description: string; text: string}>;
  /** Answer the list of skills with this error status instead. */
  skillsStatus: number;
  /** Answer the text of a skill with this error status instead. */
  skillStatus: number;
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
  services: ['chat', 'ocr', 'web_search', 'web_images'],
  model: 'mistral-large-latest',
  models: [],
  searchModel: '',
  searchResults: [
    {title: 'Drehmomente für Schrauben', url: 'https://example.org/drehmoment', snippet: 'M4, Festigkeitsklasse 8.8: 2,5 Nm.'},
    {title: 'Schrauben [Tabelle]', url: 'https://example.com/tabelle?m=4', snippet: 'Anzugsmomente\nnach Norm.'},
  ],
  searchDelay: 40,
  searchStatus: 0,
  maxTokens: 0,
  text: 'Antwort der nachgebildeten Mistral-Dienste.',
  finishReason: 'stop',
  delay: 15,
  status: 0,
  ocrTexts: [],
  ocrStatus: 0,
  skills: [
    {
      name: 'pruefanweisung',
      description: 'Gepflogenheiten einer Prüfanweisung mit Protokoll. Passt, wenn ein Prüfablauf beschrieben wird.',
      text: '# Prüfanweisung\n\nJeder Prüfschritt nennt Prüfmerkmal, Sollwert mit Toleranz und Einheit.',
    },
    {
      name: 'dateien-formatierung-erhalten',
      description: 'Dateien mit Aufbau und Formatierung übernehmen.',
      text: 'Erhalte Aufbau und Formatierung der Datei so genau, wie Typst es zulässt.',
    },
    {
      name: 'dateien-nur-text',
      description: 'Aus Dateien nur den Text übernehmen.',
      text: 'Übernimm nur den Text der Datei.',
    },
  ],
  skillsStatus: 0,
  skillStatus: 0,
});

// What Mistral's OCR answers for a document of two pages with one image
// (8 x 6 pixels, JPEG): Markdown per page, images named by their id.
const OCR_IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAGAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDlqKKK7zyj/9k=';
// The image every address of the research gets (12 x 8 pixels, PNG).
const WEB_IMAGE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAAFUlEQVR4nGM8YaPBQAgwEVQx7BUBAGOfATxGHHCNAAAAAElFTkSuQmCC', 'base64');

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

/** An error in the shape of Mistral's API; a validation error (422) lists what is wrong. */
function fail(res: ServerResponse, status: number, message: string): void {
  if (status === 422) return json(res, status, {detail: [{loc: ['body'], msg: message, type: 'value_error'}]});
  json(res, status, {object: 'error', message, type: 'mistral_services_error', code: status});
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
    /** An answer in one piece. */
    const answer = (status: number, body: unknown): void => {
      entry.completed = true;
      json(res, status, body);
    };
    const refuse = (status: number, message: string): void => {
      entry.completed = true;
      fail(res, status, message);
    };
    // Like the OpenCloud proxy: only a logged-in user gets through.
    if (entry.authorization !== `Bearer ${TOKEN}`) return refuse(401, 'unauthorized');

    const route = `${req.method} ${path}`;
    if (route === 'GET /mistral/v1/services') {
      return answer(200, {
        services: behaviour.services,
        model: behaviour.model,
        ...(behaviour.models.length ? {models: behaviour.models} : {}),
        ...(behaviour.searchModel ? {search_model: behaviour.searchModel} : {}),
        ...(behaviour.maxTokens ? {max_tokens: behaviour.maxTokens} : {}),
      });
    }
    const offered = (service: string): boolean => behaviour.services.includes(service);
    // Skills as mistral-services delivers them: the list without texts, one skill with its text.
    if (route === 'GET /mistral/v1/skills') {
      if (!offered('skills')) return refuse(404, 'skills are not offered');
      if (behaviour.skillsStatus) return refuse(behaviour.skillsStatus, `mock status ${behaviour.skillsStatus}`);
      return answer(200, {skills: behaviour.skills.map(({name, description}) => ({name, description}))});
    }
    if (req.method === 'GET' && path.startsWith('/mistral/v1/skills/')) {
      if (!offered('skills')) return refuse(404, 'skills are not offered');
      if (behaviour.skillStatus) return refuse(behaviour.skillStatus, `mock status ${behaviour.skillStatus}`);
      const skill = behaviour.skills.find(({name}) => name === path.slice('/mistral/v1/skills/'.length));
      return skill ? answer(200, skill) : refuse(404, 'unknown skill');
    }
    if (route === 'POST /mistral/v1/ocr') {
      if (!offered('ocr')) return refuse(404, 'ocr is not offered');
      if (behaviour.ocrStatus) return refuse(behaviour.ocrStatus, `mock status ${behaviour.ocrStatus}`);
      const document = (entry.body as {document?: {type?: unknown}} | null)?.document;
      if (document?.type === 'image_url' && behaviour.ocrTexts.length) {
        const markdown = behaviour.ocrTexts.shift()!;
        return answer(200, {
          pages: [{index: 0, markdown, images: [], dimensions: {dpi: 200, height: 600, width: 800}}],
          model: 'mistral-ocr-latest',
          document_annotation: null,
          usage_info: {pages_processed: 1, doc_size_bytes: 1},
        });
      }
      return answer(200, {
        pages: OCR_PAGES,
        model: 'mistral-ocr-latest',
        document_annotation: null,
        usage_info: {pages_processed: OCR_PAGES.length, doc_size_bytes: 1},
      });
    }
    if (route === 'POST /mistral/v1/chat/completions') {
      if (!offered('chat')) return refuse(404, 'chat is not offered');
      if (behaviour.status) return refuse(behaviour.status, `mock status ${behaviour.status}`);
      if (!Array.isArray((entry.body as {messages?: unknown} | null)?.messages)) return refuse(400, 'messages must be a list');
      return complete(res, entry);
    }
    // The search of the server itself: the hits in one piece, no model, no stream.
    if (route === 'POST /mistral/v1/search') {
      if (!offered('search')) return refuse(404, 'search is not offered');
      if (behaviour.searchStatus) {
        if (behaviour.searchStatus === 429) res.setHeader('Retry-After', '30');
        return refuse(behaviour.searchStatus, `mock status ${behaviour.searchStatus}`);
      }
      const query = (entry.body as {query?: unknown} | null)?.query;
      if (typeof query !== 'string' || !query.trim()) return refuse(400, 'query is missing');
      if (query.trim().length > 400) return refuse(400, 'query must be at most 400 characters');
      let closed = false;
      res.on('close', () => {
        closed = true;
        if (!entry.completed) entry.aborted = true;
      });
      await new Promise((resolve) => setTimeout(resolve, behaviour.searchDelay));
      if (closed) return;
      return answer(200, {results: behaviour.searchResults});
    }
    if (route === 'POST /mistral/v1/conversations') {
      if (!offered('web_search')) return refuse(404, 'web_search is not offered');
      if (behaviour.status) return refuse(behaviour.status, `mock status ${behaviour.status}`);
      return converse(res, entry);
    }
    if (route === 'POST /mistral/v1/web_image') {
      if (!offered('web_images')) return refuse(404, 'web_images is not offered');
      const url = String((entry.body as {url?: unknown} | null)?.url ?? '');
      if (!/^https:\/\/example\.org\//.test(url)) return refuse(403, `${url} is not a public address`);
      if (url.includes('fehlt')) return refuse(502, 'example.org answers with status 404');
      entry.completed = true;
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/png');
      res.end(WEB_IMAGE);
      return;
    }
    return refuse(404, 'not found');
  }

  /** Starts a stream of server-sent events; `closed()` tells whether the client cut the connection. */
  function stream(res: ServerResponse, entry: Entry): () => boolean {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    let closed = false;
    res.on('close', () => {
      closed = true;
      if (!entry.completed) entry.aborted = true;
    });
    return () => closed;
  }

  const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, behaviour.delay));
  const pieces = (): string[] => behaviour.text.match(/[\s\S]{1,12}/g) ?? [];

  /**
   * Mistral's chat completions as a stream: data-only events with one chunk
   * each, the last one with the reason and the usage, then `data: [DONE]`.
   */
  async function complete(res: ServerResponse, entry: Entry): Promise<void> {
    const {finishReason, model} = behaviour;
    const closed = stream(res, entry);
    const chunk = (delta: object, finish: string | null = null, usage?: object): void => {
      const data = {
        id: `cmpl_mock_${log.length}`,
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [{index: 0, delta, finish_reason: finish}],
        ...(usage ? {usage} : {}),
      };
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };
    chunk({role: 'assistant', content: ''});
    for (const piece of pieces()) {
      await pause();
      if (closed()) return;
      chunk({content: piece});
    }
    chunk({content: ''}, finishReason, {prompt_tokens: 100, completion_tokens: 20, total_tokens: 120});
    res.write('data: [DONE]\n\n');
    entry.completed = true;
    res.end();
  }

  /** Mistral's conversations API: one web search, the answer in pieces, one source, the usage. */
  async function converse(res: ServerResponse, entry: Entry): Promise<void> {
    const closed = stream(res, entry);
    const event = (type: string, data: object): void => {
      res.write(`event: ${type}\ndata: ${JSON.stringify({type, created_at: new Date().toISOString(), ...data})}\n\n`);
    };
    const message = {output_index: 1, id: 'msg_mock', role: 'assistant', model: behaviour.model};
    event('conversation.response.started', {conversation_id: `conv_mock_${log.length}`});
    event('tool.execution.started', {output_index: 0, id: 'tool_mock', name: 'web_search', arguments: '{"query":"Anzugsdrehmoment M4"}'});
    await pause();
    event('tool.execution.done', {output_index: 0, id: 'tool_mock', name: 'web_search'});
    for (const piece of pieces()) {
      await pause();
      if (closed()) return;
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

  return {
    name: 'harness-mock-mistral-services',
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
