import initialize, {TinymistLanguageServer} from 'tinymist-web/pkg/tinymist.js';
import wasmUrl from 'tinymist-web/pkg/tinymist_bg.wasm?url';
import type {TinymistFileUpdate} from './transport';
import {packagePath, spacePathFromUri, spacePathToUri} from './uri';

// Tinymist must not be re-entered from its own sendRequest/sendEvent callbacks:
// doing so causes a wasm borrow panic. Responses, file answers and the event
// pump therefore run in microtasks, as in the small prototype in test/harness.
type RpcMessage = {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: {code: number; message: string};
};

type FileMessage = {type: 'files'; files: TinymistFileUpdate[]; removes?: string[]; clear?: boolean};
type FileResponse = {type: 'fileResponse'; id: number; files: TinymistFileUpdate[]};
type IncomingMessage = {type: 'message'; message: string} | FileMessage | FileResponse;
type WatchRequest = {id: number; inserts: string[]; removes: string[]};
type OutgoingMessage =
  | {type: 'message'; message: string}
  | {type: 'status'; status: 'loading' | 'ready' | 'error'; detail?: string}
  | {type: 'fileRequest'; request: WatchRequest};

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
const pendingFiles: Array<FileMessage | FileResponse> = [];
const knownFiles = new Map<string, Uint8Array>();
const watches = new Map<number, WatchRequest>();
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
      // Responses must never re-enter from a server callback.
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
  if (message.id !== undefined && message.method === undefined) {
    // A response can be needed by the request currently awaiting it; do not
    // put it behind that request in the ordinary RPC queue.
    queueMicrotask(() => void processMessage(message));
    return;
  }
  chain = chain.then(() => processMessage(message));
}

function bytesOf(data: Uint8Array): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

function base64(data: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < data.length; i += 0x8000) {
    binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}

type FsInsert = {uri: string; content: {type: 'ok'; content: string} | {type: 'err'; error: string}};

function canonicalUri(uri: string): string {
  const path = spacePathFromUri(uri);
  return path ? spacePathToUri(path) : uri;
}

/** Collect file bytes and update the worker's small change-detection cache. */
function collectFiles(files: TinymistFileUpdate[], initialRemoves: string[] = []): {inserts: FsInsert[]; removes: string[]} {
  const inserts: FsInsert[] = [];
  const removes = initialRemoves.map(canonicalUri);
  for (const uri of removes) knownFiles.delete(uri);
  for (const file of files) {
    const uri = canonicalUri(file.uri);
    if (file.data) {
      const data = bytesOf(file.data);
      const previous = knownFiles.get(uri);
      if (previous && sameBytes(previous, data)) continue;
      knownFiles.set(uri, data);
      inserts.push({uri, content: {type: 'ok', content: base64(data)}});
    } else {
      knownFiles.delete(uri);
      inserts.push({uri, content: {type: 'err', error: file.error || 'File is unavailable'}});
    }
  }
  return {inserts, removes};
}

async function processFsChange(inserts: FsInsert[], removes: string[], isSync: boolean): Promise<void> {
  if (!server || failed || (!inserts.length && !removes.length)) return;
  try {
    const result = await Promise.resolve(server.on_request('tinymist/fsChange', {inserts, removes, isSync}));
    if (isLspError(result)) console.warn('typst-editor: file change rejected', result.message);
    scheduleDrain();
  } catch (error) {
    // File forwarding is optional. In particular, never let it reject a
    // compiler operation on the main thread.
    console.warn('typst-editor: file change failed', error);
  }
}

function enqueueFsChange(inserts: FsInsert[], removes: string[], isSync: boolean): void {
  if (!inserts.length && !removes.length) return;
  chain = chain.then(() => processFsChange(inserts, removes, isSync));
}

function receiveFiles(message: FileMessage): void {
  if (message.clear) {
    const removes = [...knownFiles.keys()];
    knownFiles.clear();
    enqueueFsChange([], removes, true);
    return;
  }
  const {inserts, removes} = collectFiles(message.files, message.removes);
  enqueueFsChange(inserts, removes, true);
}

function receiveFileResponse(message: FileResponse): void {
  const watched = watches.get(message.id);
  if (!watched) return;
  watches.delete(message.id);
  queueMicrotask(() => {
    if (!server || failed) return;
    try {
      // Answer the watch first. The following fsChange is queued behind the
      // request that caused the watch, but the response itself is not.
      server.on_response({id: message.id, result: null});
      const {inserts, removes} = collectFiles(message.files, watched.removes);
      enqueueFsChange(inserts, removes, true);
      scheduleDrain();
    } catch (error) {
      fail(error);
    }
  });
}

function receiveFileMessage(message: FileMessage | FileResponse): void {
  if (!ready) {
    if (!failed) pendingFiles.push(message);
    return;
  }
  if (message.type === 'files') receiveFiles(message);
  else receiveFileResponse(message);
}

scope.onmessage = (event) => {
  const data = event.data;
  if (data?.type === 'files' || data?.type === 'fileResponse') {
    receiveFileMessage(data);
    return;
  }
  if (data?.type !== 'message' || typeof data.message !== 'string') return;
  let message: RpcMessage;
  try {
    message = JSON.parse(data.message) as RpcMessage;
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
  pendingFiles.length = 0;
  watches.clear();
  knownFiles.clear();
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
      if (request.method === 'tinymist/fs/watch') {
        const params = (request.params ?? {}) as {inserts?: string[]; removes?: string[]};
        const watched = {id: Number(request.id), inserts: params.inserts ?? [], removes: params.removes ?? []};
        watches.set(watched.id, watched);
        queueMicrotask(() => scope.postMessage({type: 'fileRequest', request: watched}));
        return;
      }
      queueMicrotask(() => {
        if (!server || failed) return;
        try {
          // No workspace configuration, file watches or other client services
          // are needed. Null is the response used by the working prototype.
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
    // The registry callback is synchronous. The main-thread bridge answers the
    // resulting watch requests from the unpacked RequestRecorder cache.
    resolveFn: (spec: {namespace: string; name: string; version: string}): string | undefined =>
      spec.namespace === 'preview' ? packagePath(spec.namespace, spec.name, spec.version) : undefined,
  });
  ready = true;
  for (const message of pending.splice(0)) enqueue(message);
  for (const message of pendingFiles.splice(0)) receiveFileMessage(message);
  status('ready');
}

void main().catch(fail);
