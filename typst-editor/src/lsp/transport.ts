import type {Transport} from '@codemirror/lsp-client';

export type TinymistWorkerStatus = 'loading' | 'ready' | 'error';
type StatusHandler = (status: TinymistWorkerStatus, detail?: string) => void;
type MessageHandler = (message: string) => void;

type WorkerMessage = {
  type: 'message' | 'status';
  message?: string;
  status?: TinymistWorkerStatus;
  detail?: string;
};

type RpcMessage = {
  id?: number | string;
  method?: string;
};

/** Owns the module worker and adapts its JSON-RPC stream to lsp-client. */
export class TinymistTransport {
  private readonly worker: Worker;
  private readonly messageHandlers = new Set<MessageHandler>();
  private readonly statusHandlers = new Set<StatusHandler>();
  private readonly pendingRequests = new Map<number | string, string>();
  private dead = false;
  private status: TinymistWorkerStatus = 'loading';
  private statusDetail: string | undefined;
  readonly transport: Transport;

  constructor() {
    performance.mark('typst-language-server-worker-start');
    this.worker = new Worker(new URL('./tinymist.worker.ts', import.meta.url), {type: 'module'});
    this.worker.onmessage = (event: MessageEvent<WorkerMessage>) => this.receive(event.data);
    this.worker.onerror = (event) => {
      // A failed optional worker must not surface as an uncaught page error.
      event.preventDefault();
      this.fail(new Error(event.message || 'Tinymist worker failed'));
    };
    this.worker.onmessageerror = () => this.fail(new Error('Tinymist worker message could not be read'));
    this.transport = {
      send: (message) => this.send(message),
      subscribe: (handler) => this.messageHandlers.add(handler),
      unsubscribe: (handler) => this.messageHandlers.delete(handler),
    };
  }

  onStatus(handler: StatusHandler): () => void {
    this.statusHandlers.add(handler);
    handler(this.status, this.statusDetail);
    return () => this.statusHandlers.delete(handler);
  }

  dispose(): void {
    this.close(new Error('Tinymist language server stopped'), false);
    this.messageHandlers.clear();
    this.statusHandlers.clear();
  }

  private send(message: string): void {
    const rpc = JSON.parse(message) as RpcMessage;
    const isRequest = rpc.id !== undefined && rpc.method !== undefined;
    if (this.dead) {
      // lsp-client also delivers notifications through a promise chain. Dropping
      // those after an intentional stop avoids an unhandled rejection; actual
      // requests must fail so their callers do not wait for the timeout.
      if (isRequest) throw new Error('Tinymist language server is not running');
      return;
    }
    if (isRequest) this.pendingRequests.set(rpc.id!, rpc.method!);
    try {
      this.worker.postMessage({type: 'message', message});
    } catch (error) {
      if (isRequest) this.pendingRequests.delete(rpc.id!);
      this.fail(error);
      throw error;
    }
  }

  private receive(data: WorkerMessage): void {
    if (this.dead) return;
    if (data.type === 'status' && data.status) {
      if (data.status === 'error') {
        this.fail(new Error(data.detail || 'Tinymist language server failed to start'));
        return;
      }
      if (data.status === 'ready') performance.mark('typst-language-server-wasm-ready');
      this.setStatus(data.status, data.detail);
      return;
    }
    if (data.type !== 'message' || typeof data.message !== 'string') return;
    try {
      const rpc = JSON.parse(data.message) as RpcMessage;
      if (rpc.id !== undefined && rpc.method === undefined) this.pendingRequests.delete(rpc.id);
    } catch {
      // lsp-client reports malformed JSON when it receives the original string.
    }
    this.emit(data.message);
  }

  private fail(error: unknown): void {
    this.close(error, true);
  }

  private close(error: unknown, notify: boolean): void {
    if (this.dead) return;
    this.dead = true;
    this.worker.terminate();
    const detail = error instanceof Error ? error.message : String(error);
    // Reject outstanding initialize/completion/hover requests now rather than
    // leaving them pending until lsp-client's timeout.
    for (const id of this.pendingRequests.keys()) {
      this.emit(
        JSON.stringify({jsonrpc: '2.0', id, error: {code: -32603, message: detail || 'Tinymist unavailable'}}),
      );
    }
    this.pendingRequests.clear();
    if (notify) this.setStatus('error', detail);
  }

  private emit(message: string): void {
    for (const handler of [...this.messageHandlers]) handler(message);
  }

  private setStatus(status: TinymistWorkerStatus, detail?: string): void {
    this.status = status;
    this.statusDetail = detail;
    for (const handler of [...this.statusHandlers]) handler(status, detail);
  }
}
