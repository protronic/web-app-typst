/**
 * The Mistral services of the OpenCloud server (opencloud-compose: container
 * `mistral-services`, module ai/llm-gateway.yml) under `<aiUrl>/mistral`.
 * Every request of the assistant goes there, in Mistral's own format and with
 * Mistral's SDK: chat (assistant.ts), the document service (documentService.ts)
 * and conversations with web search (webSearch.ts).
 *
 * The services sit behind the OpenCloud proxy, which checks the user's access
 * token. They set the model themselves, add the key for Mistral and let
 * nothing else through: the browser never holds an API key.
 */
import {MistralCore} from '@mistralai/mistralai/core.js';

type Config = {base: string; accessToken: () => string | undefined};

let config: Config | undefined;
let servicesLoading: Promise<ServicesOffered> | undefined;

/**
 * Stands where Mistral's format wants a model and none was picked: the server
 * then takes its default. A model the server does not list gets the default
 * as well.
 */
export const MODEL = 'mistral';

/**
 * Switches the assistant on (app option `aiUrl` in apps.yaml, e.g. `/llm`).
 * The address has to be on the origin of the page, because the requests carry
 * the user's token.
 */
export function configureAssistant(url: string | undefined, accessToken?: () => string | undefined): void {
  config = undefined;
  servicesLoading = undefined;
  const trimmed = (url ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return;
  try {
    const resolved = new URL(trimmed, location.origin);
    if (resolved.origin !== location.origin) {
      console.warn('typst-editor: aiUrl liegt nicht auf diesem Server, der Assistent bleibt aus');
      return;
    }
    config = {
      base: `${resolved.href.replace(/\/+$/, '')}/mistral`,
      accessToken: accessToken ?? (() => undefined),
    };
  } catch {
    // Not a URL: no assistant.
  }
}

export function assistantConfigured(): boolean {
  return !!config;
}

/**
 * A client for one request. The token goes along as the SDK's API key
 * (`Authorization: Bearer …`); OpenCloud renews it while the editor is open,
 * so it is read for every request.
 */
export function mistralClient(): MistralCore {
  if (!config) throw new Error('Der Assistent ist nicht eingerichtet.');
  return new MistralCore({serverURL: config.base, apiKey: config.accessToken() ?? ''});
}

/**
 * A request to the Mistral services outside Mistral's SDK (an endpoint of
 * this server, not of Mistral): POST with a JSON body and the user's token.
 */
export async function postService(path: string, body: object, signal?: AbortSignal): Promise<Response> {
  if (!config) throw new Error('Der Assistent ist nicht eingerichtet.');
  const token = config.accessToken();
  return fetch(`${config.base}${path}`, {
    method: 'POST',
    credentials: 'omit',
    headers: {'Content-Type': 'application/json', ...(token ? {Authorization: `Bearer ${token}`} : {})},
    body: JSON.stringify(body),
    signal,
  });
}

export type MistralService = 'chat' | 'ocr' | 'web_search';
/** A chat model the server lets a request pick, with the reasoning effort it sets for it ("" for none). */
export type OfferedModel = {id: string; effort: string};
/** The services the server offers, and the name of its chat model (for display, may be empty). */
export type ServicesOffered = {
  services: string[];
  model: string;
  /** The models a request may pick, the default first; empty from a server without a choice. */
  models: OfferedModel[];
  /** The model that researches on the web, whatever was picked; "" from a server that does not say. */
  searchModel: string;
  /** Limit the server sets for the length of an answer, in tokens; 0 when it sets none. */
  maxTokens: number;
};

const NOTHING: ServicesOffered = {services: [], model: '', models: [], searchModel: '', maxTokens: 0};

function offeredModels(list: unknown): OfferedModel[] {
  if (!Array.isArray(list)) return [];
  const models: OfferedModel[] = [];
  for (const entry of list as Array<{id?: unknown; effort?: unknown} | null>) {
    const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
    if (id && !models.some((model) => model.id === id)) {
      models.push({id, effort: typeof entry?.effort === 'string' ? entry.effort : ''});
    }
  }
  return models;
}

async function fetchServices({base, accessToken}: Config): Promise<ServicesOffered> {
  try {
    const token = accessToken();
    const response = await fetch(`${base}/v1/services`, {
      credentials: 'omit',
      headers: token ? {Authorization: `Bearer ${token}`} : {},
    });
    if (!response.ok) return NOTHING;
    const body = (await response.json()) as {
      services?: unknown;
      model?: unknown;
      models?: unknown;
      search_model?: unknown;
      max_tokens?: unknown;
    } | null;
    return {
      services: Array.isArray(body?.services)
        ? body.services.filter((entry): entry is string => typeof entry === 'string')
        : [],
      model: typeof body?.model === 'string' ? body.model : '',
      models: offeredModels(body?.models),
      searchModel: typeof body?.search_model === 'string' ? body.search_model : '',
      maxTokens: typeof body?.max_tokens === 'number' && body.max_tokens > 0 ? body.max_tokens : 0,
    };
  } catch {
    // Not reachable, or no Mistral services at this address.
    return NOTHING;
  }
}

/**
 * Asks the server what it offers: the only request without a click, made when
 * the editor opens and without content of the document. The answer is kept
 * while the page lives. Nothing offered means no assistant: nothing
 * configured, or the server failed (then the next opening of the editor asks
 * again).
 */
export function loadServices(): Promise<ServicesOffered> {
  if (!config) return Promise.resolve(NOTHING);
  if (!servicesLoading) {
    const loading = fetchServices(config);
    servicesLoading = loading;
    void loading.then(({services}) => {
      if (!services.length && servicesLoading === loading) servicesLoading = undefined;
    });
  }
  return servicesLoading;
}

/** A skill the server delivers: instructions for a recurring task, from the repository of the server. */
export type Skill = {name: string; description: string};

/** Lower-case letters, digits and single hyphens, 64 characters at most: the names the server gives. */
const SKILL_NAME = /^(?=.{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** GET of an endpoint of this server with the user's token; an answer other than 200 throws with its status. */
async function getService(path: string): Promise<unknown> {
  if (!config) throw new Error('Der Assistent ist nicht eingerichtet.');
  const token = config.accessToken();
  const response = await fetch(`${config.base}${path}`, {
    credentials: 'omit',
    headers: token ? {Authorization: `Bearer ${token}`} : {},
  });
  if (!response.ok) throw new Error(`Status ${response.status}`);
  return response.json();
}

/**
 * The skills the server offers (service `skills`), without their texts. Only
 * asked for when the assistant opens; a failure throws.
 */
export async function loadSkills(): Promise<Skill[]> {
  const body = (await getService('/v1/skills')) as {skills?: unknown} | null;
  if (!Array.isArray(body?.skills)) throw new Error('unerwartete Antwort');
  const skills: Skill[] = [];
  for (const entry of body.skills as Array<{name?: unknown; description?: unknown} | null>) {
    const name = typeof entry?.name === 'string' ? entry.name : '';
    if (SKILL_NAME.test(name) && !skills.some((skill) => skill.name === name)) {
      skills.push({name, description: typeof entry?.description === 'string' ? entry.description : ''});
    }
  }
  return skills;
}

/** The text of one skill, asked for when it is chosen; a failure throws. */
export async function loadSkillText(name: string): Promise<string> {
  if (!SKILL_NAME.test(name)) throw new Error('ungültiger Name');
  const body = (await getService(`/v1/skills/${name}`)) as {text?: unknown} | null;
  if (typeof body?.text !== 'string') throw new Error('unerwartete Antwort');
  return body.text;
}

/**
 * What the answer to a failed request says, in Mistral's shapes of an error:
 * `{"object": "error", "message": "…", "type": "…", "code": 400}`, or the list
 * of a validation error (422) `{"detail": [{"loc": […], "msg": "…"}]}`, which
 * may also be the `message` of the first shape.
 */
function errorDetail(body: unknown): string {
  if (typeof body !== 'string') return '';
  let text = '';
  try {
    const parsed = JSON.parse(body) as {message?: unknown; detail?: unknown} | null;
    const detail = parsed?.detail ?? (parsed?.message as {detail?: unknown} | null | undefined)?.detail;
    if (typeof parsed?.message === 'string') text = parsed.message;
    else if (Array.isArray(detail)) {
      text = detail
        .map((entry: {msg?: unknown} | null) => (typeof entry?.msg === 'string' ? entry.msg : ''))
        .filter(Boolean)
        .join('; ');
    }
  } catch {
    // Not JSON: the answer of a proxy on the way.
  }
  return (text || body.trim()).slice(0, 300);
}

const WORDING: Record<MistralService, {service: string; sent: string; later: string; failed: string}> = {
  chat: {
    service: 'Der Assistent',
    sent: 'Anfrage',
    later: 'Später noch einmal versuchen.',
    failed: 'Die Anfrage ist fehlgeschlagen',
  },
  ocr: {
    service: 'Der Dokumentendienst',
    sent: 'Datei',
    later: 'Später noch einmal versuchen.',
    failed: 'Die Datei konnte nicht ausgelesen werden',
  },
  web_search: {
    service: 'Die Websuche',
    sent: 'Suchanfrage',
    later: 'Später noch einmal versuchen oder ohne Recherche senden.',
    failed: 'Die Recherche ist fehlgeschlagen',
  },
};

/** A readable message from what the SDK, the server or Mistral report for a request to `service`. */
export function describeMistralError(err: unknown, service: MistralService = 'chat'): string {
  const failure = err as {statusCode?: number; body?: unknown; name?: string; message?: string} | null;
  const wording = WORDING[service];
  const status = failure?.statusCode;
  if (status === 401) return 'Die Sitzung ist abgelaufen. Bitte die Seite neu laden und erneut anmelden.';
  if (status === 404) return `${wording.service} ist auf diesem Server nicht eingerichtet.`;
  if (status === 413) return `Die ${wording.sent} ist für den Server zu groß.`;
  if (status === 429) return 'Das Anfragelimit ist erreicht. Bitte später noch einmal versuchen.';
  if (status !== undefined && status >= 500) return `Mistral ist gerade nicht erreichbar (Status ${status}). ${wording.later}`;
  if (status) {
    const detail = errorDetail(failure?.body);
    return `Mistral lehnt die ${wording.sent} ab (Status ${status})${detail ? `: ${detail}` : '.'}`;
  }
  if (failure?.name === 'RequestAbortedError') return 'Die Anfrage wurde abgebrochen.';
  if (failure?.name === 'ConnectionError') return 'Der Server ist nicht erreichbar (Netzverbindung prüfen).';
  return `${wording.failed}: ${failure?.message ?? String(err)}`;
}
