import {hoverTooltips, LSPClient, signatureHelp} from '@codemirror/lsp-client';
import type {Extension} from '@codemirror/state';
import {completionExtension} from './completion';
import {sanitizeDocumentationHTML} from './sanitize';
import {TinymistTransport} from './transport';

/** One worker and one initialized LSPClient, shared by the current editor. */
export class LanguageServerSession {
  readonly ready: Promise<null>;
  private readonly client: LSPClient;
  private readonly transport: TinymistTransport;
  private disposed = false;

  constructor(rootUri: string, onError: (error: unknown) => void) {
    this.transport = new TinymistTransport();
    this.client = new LSPClient({
      rootUri,
      // Downloading and instantiating the optional WASM must not hit the 3 s
      // default meant for an already running server.
      timeout: 30000,
      sanitizeHTML: sanitizeDocumentationHTML,
      extensions: [
        {
          // The default capabilities mention features whose editors/keymaps are
          // intentionally not part of this work package.
          clientCapabilities: {
            textDocument: {
              formatting: null,
              rename: null,
              definition: null,
              declaration: null,
              implementation: null,
              typeDefinition: null,
              references: null,
            },
          },
        },
      ],
      notificationHandlers: {
        // Defense in depth; the worker already drops this notification.
        'textDocument/publishDiagnostics': (): boolean => true,
      },
    });
    this.transport.onStatus((status, detail) => {
      if (status === 'error') onError(new Error(detail || 'Tinymist language server unavailable'));
    });
    try {
      this.client.connect(this.transport.transport);
    } catch (error) {
      this.transport.dispose();
      throw error;
    }
    this.ready = this.client.initializing.then((): null => {
      performance.mark('typst-language-server-initialized');
      return null;
    });
  }

  /** Only completion, hover and signature help; no diagnostics or navigation. */
  extension(uri: string): Extension {
    return [
      this.client.plugin(uri, 'typst'),
      // While Tinymist is ready it is the sole completion source. This removes
      // the simple typst_lezer source instead of showing every entry twice.
      // App.vue has no separate app-specific completion source to preserve.
      completionExtension(this.client),
      hoverTooltips({hoverTime: 250}),
      signatureHelp(),
    ];
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // Reject outstanding requests before disconnecting their receiver.
    this.transport.dispose();
    this.client.disconnect();
  }
}
