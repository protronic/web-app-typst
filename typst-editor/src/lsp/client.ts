import {hoverTooltips, LSPClient, signatureHelp} from '@codemirror/lsp-client';
import {Prec, type Extension} from '@codemirror/state';
import {keymap, type EditorView} from '@codemirror/view';
import {completionExtension} from './completion';
import {definitionExtension, type DefinitionHandlers, type DefinitionTarget} from './definition';
import {LanguageServerFiles, type SharedFile, type SharedFileReader} from './files';
import {formatWithServer, type FormattingHandlers} from './formatting';
import {sanitizeDocumentationHTML} from './sanitize';
import {TinymistTransport} from './transport';

export type LanguageServerSessionOptions = {
  /** Read through the compiler's caches, never through a second file loader. */
  readFile?: SharedFileReader;
  applyFormatting?: FormattingHandlers['apply'];
  openDefinition?: (target: DefinitionTarget) => void | Promise<void>;
  notice?: (text: string) => void;
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One worker and one initialized LSPClient, shared by the current editor. */
export class LanguageServerSession {
  readonly ready: Promise<null>;
  private readonly client: LSPClient;
  private readonly transport: TinymistTransport;
  private readonly files: LanguageServerFiles;
  private readonly formattingHandlers: FormattingHandlers;
  private readonly definitionHandlers: DefinitionHandlers;
  private disposed = false;

  constructor(
    rootUri: string,
    onError: (error: unknown) => void,
    options: LanguageServerSessionOptions = {},
  ) {
    this.transport = new TinymistTransport();
    this.files = new LanguageServerFiles(this.transport, options.readFile ?? (async () => undefined));
    const notice = options.notice ?? ((): void => undefined);
    this.formattingHandlers = {
      apply: (view, changes) => options.applyFormatting?.(view, changes),
      error: (error) => notice(`Dokument formatieren fehlgeschlagen: ${errorText(error)}`),
    };
    this.definitionHandlers = {
      external: (target) => options.openDefinition?.(target),
      error: (error) => notice(`Sprung zur Definition fehlgeschlagen: ${errorText(error)}`),
      missing: () => notice('Keine Definition an dieser Stelle gefunden.'),
    };
    this.client = new LSPClient({
      rootUri,
      // Downloading and instantiating the optional WASM must not hit the 3 s
      // default meant for an already running server.
      timeout: 30000,
      sanitizeHTML: sanitizeDocumentationHTML,
      initializationOptions: {
        delegateFsRequests: true,
        formatterMode: 'typstyle',
        formatterIndentSize: 2,
        formatterPrintWidth: 120,
      },
      extensions: [
        {
          // Rename, references and the other navigation features are not part
          // of this work package. Definition and formatting stay enabled. Tinymist
          // expects capability structs here, not boolean false; no editors/keymaps
          // for the disabled features are registered below.
          clientCapabilities: {
            textDocument: {
              formatting: {},
              definition: {},
              rename: null,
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
      this.files.dispose();
      this.transport.dispose();
      throw error;
    }
    this.ready = this.client.initializing.then((): null => {
      performance.mark('typst-language-server-initialized');
      return null;
    });
  }

  /** Forward a new snapshot of the compiler-owned file caches. */
  syncFiles(files: SharedFile[]): void {
    this.files.sync(files);
  }

  /** Run the same formatting command as the Shift-Alt-F key binding. */
  format(view: EditorView): boolean {
    return formatWithServer(view, this.formattingHandlers);
  }

  /** Completion, help, definition and formatting; no diagnostics or rename. */
  extension(uri: string): Extension {
    return [
      this.client.plugin(uri, 'typst'),
      // While Tinymist is ready it is the sole completion source. This removes
      // the simple typst_lezer source instead of showing every entry twice.
      // App.vue has no separate app-specific completion source to preserve.
      completionExtension(this.client),
      hoverTooltips({hoverTime: 250}),
      signatureHelp(),
      definitionExtension(this.definitionHandlers),
      Prec.high(
        keymap.of([{key: 'Shift-Alt-f', run: (view) => this.format(view), preventDefault: true}]),
      ),
    ];
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.files.dispose();
    // Reject outstanding requests before disconnecting their receiver.
    this.transport.dispose();
    this.client.disconnect();
  }
}
