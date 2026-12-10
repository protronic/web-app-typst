// Experiment for docs/sprachserver.md, not part of the app: hosts the Tinymist
// language server (wasm-pack build `tinymist-web`) in a module worker and
// bridges JSON-RPC messages to the page. run-sprachserver.mjs serves this file
// and the build under /tinymist/.
//
// The server must not be re-entered from its own callbacks (wasm borrow
// panic): answers to its requests and the event pump are deferred.
const t0 = performance.now();
const events = [];
let server;

function post(message) {
  self.postMessage({type: 'message', message});
}

function drainEvents() {
  while (events.length > 0) server.on_event(events.shift());
}

async function handle(msg) {
  if (msg.method !== undefined && msg.id !== undefined) {
    try {
      const result = await Promise.resolve(server.on_request(msg.method, msg.params));
      post({jsonrpc: '2.0', id: msg.id, result: result ?? null});
    } catch (error) {
      post({jsonrpc: '2.0', id: msg.id, error: {code: -32603, message: String(error)}});
    }
  } else if (msg.method !== undefined) {
    server.on_notification(msg.method, msg.params);
  } else if (msg.id !== undefined) {
    server.on_response({id: Number(msg.id), result: msg.result ?? null});
  }
  drainEvents();
}

async function main() {
  const mod = await import('/tinymist/tinymist.js');
  const response = await fetch('/tinymist/tinymist_bg.wasm');
  const bytes = await response.arrayBuffer();
  const fetched = performance.now();
  await mod.default({module_or_path: bytes});
  const instantiated = performance.now();
  server = new mod.TinymistLanguageServer({
    sendEvent: (eventId) => events.push(eventId),
    sendRequest: (request) =>
      queueMicrotask(() => {
        // Nothing to watch and no configuration in this experiment.
        server.on_response({id: request.id, result: null});
        drainEvents();
      }),
    sendNotification: (notification) => {
      if (notification.method !== 'tmLog') post({jsonrpc: '2.0', ...notification});
    },
    // Typst Universe packages are not part of the experiment.
    resolveFn: () => undefined,
  });
  self.onmessage = (e) => void handle(e.data);
  self.postMessage({
    type: 'ready',
    version: mod.TinymistLanguageServer.version(),
    wasmBytes: bytes.byteLength,
    fetchMs: fetched - t0,
    instantiateMs: instantiated - fetched,
    serverMs: performance.now() - instantiated,
  });
}

main().catch((error) => self.postMessage({type: 'error', detail: String(error?.stack ?? error)}));
