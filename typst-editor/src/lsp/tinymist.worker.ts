import initialize, {TinymistLanguageServer} from 'tinymist-web/pkg/tinymist.js';
import wasmUrl from 'tinymist-web/pkg/tinymist_bg.wasm?url';

// Tinymist must not be re-entered from its own sendRequest/sendEvent callbacks:
// doing so causes a wasm borrow panic. Responses and the event pump therefore
// run in microtasks, as in the small prototype in test/harness.
type RpcMessage = {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: {code: number; message: string};
};

type IncomingMessage = {type: 'message'; message: string};
type OutgoingMessage =
  | {type: 'message'; message: string}
  | {type: 'status'; status: 'loading' | 'ready' | 'error'; detail?: string};

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<IncomingMessage>) => void) | null;
  postMessage(message: OutgoingMessage): void;
};

let server: TinymistLanguageServer | undefined;
let ready = false;
let failed = false;
let drainScheduled = false;
const events: number[] = [];
const pending: RpcMessage[] = [];
let chain: Promise<void> = Promise.resolve();

function post(message: RpcMessage): void {
  scope.postMessage({type: 'message', message: JSON.stringify(message)});
}

function status(value: 'loading' | 'ready' | 'error', detail?: string): void {
  scope.postMessage({type: 'status', status: value, detail});
}

function scheduleDrain(): void {
  if (drainScheduled) return;
  drainScheduled = true;
  queueMicrotask(() => {
    drainScheduled = false;
    if (!server || failed) return;
    try {
      while (events.length) server.on_event(events.shift()!);
    } catch (error) {
      fail(error);
    }
  });
}

function answerUnavailable(message: RpcMessage): void {
  if (message.id === undefined || message.method === undefined) return;
  post({
    jsonrpc: '2.0',
    id: message.id,
    error: {code: -32603, message: 'Tinymist language server is unavailable'},
  });
}

function isLspError(value: unknown): value is {code: number; message: string} {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as {code?: unknown; message?: unknown};
  return typeof candidate.code === 'number' && typeof candidate.message === 'string';
}

async function processMessage(message: RpcMessage): Promise<void> {
  if (!server || failed) {
    answerUnavailable(message);
    return;
  }
  try {
    if (message.method !== undefined && message.id !== undefined) {
      const result = await Promise.resolve(server.on_request(message.method, message.params));
      if (isLspError(result)) {
        post({jsonrpc: '2.0', id: message.id, error: {code: result.code, message: result.message}});
      } else {
        post({jsonrpc: '2.0', id: message.id, result: result ?? null});
      }
    } else if (message.method !== undefined) {
      server.on_notification(message.method, message.params);
    } else if (message.id !== undefined) {
      // This branch is only for a server request forwarded by a future feature.
      // Yield once: responses must never re-enter from a server callback.
      await Promise.resolve();
      if (message.error) {
        server.on_response({id: Number(message.id), error: message.error});
      } else {
        server.on_response({id: Number(message.id), result: message.result ?? null});
      }
    }
    scheduleDrain();
  } catch (error) {
    if (message.method !== undefined && message.id !== undefined) {
      post({
        jsonrpc: '2.0',
        id: message.id,
        error: {code: -32603, message: error instanceof Error ? error.message : String(error)},
      });
      scheduleDrain();
    } else {
      fail(error);
    }
  }
}

function enqueue(message: RpcMessage): void {
  chain = chain.then(() => processMessage(message));
}

scope.onmessage = (event) => {
  if (event.data?.type !== 'message' || typeof event.data.message !== 'string') return;
  let message: RpcMessage;
  try {
    message = JSON.parse(event.data.message) as RpcMessage;
  } catch {
    return;
  }
  if (!ready) {
    if (failed) answerUnavailable(message);
    else pending.push(message);
    return;
  }
  enqueue(message);
};

function fail(error: unknown): void {
  if (failed) return;
  failed = true;
  ready = false;
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  status('error', detail);
  for (const message of pending.splice(0)) answerUnavailable(message);
}

async function main(): Promise<void> {
  status('loading');
  await initialize({module_or_path: wasmUrl});
  server = new TinymistLanguageServer({
    sendEvent(eventId: number) {
      events.push(eventId);
      scheduleDrain();
    },
    sendRequest(request: {id: number; method: string; params: unknown}) {
      queueMicrotask(() => {
        if (!server || failed) return;
        try {
          // No workspace configuration, file watches or packages are in this
          // work package. Null is the response used by the working prototype.
          server.on_response({id: request.id, result: null});
          scheduleDrain();
        } catch (error) {
          fail(error);
        }
      });
    },
    sendNotification(notification: {method: string; params: unknown}) {
      // Compiler diagnostics remain authoritative in App.vue. Dropping these
      // here also keeps the diagnostics extension out of the client entirely.
      if (notification.method === 'textDocument/publishDiagnostics' || notification.method === 'tmLog') return;
      post({jsonrpc: '2.0', method: notification.method, params: notification.params});
    },
    // Space files, templates and Typst Universe packages follow in work package 4.7.
    resolveFn: (): undefined => undefined,
  });
  ready = true;
  for (const message of pending.splice(0)) enqueue(message);
  status('ready');
}

void main().catch(fail);
