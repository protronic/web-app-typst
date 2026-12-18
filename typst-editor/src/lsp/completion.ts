import {autocompletion, type CompletionSource} from '@codemirror/autocomplete';
import {LSPPlugin, serverCompletionSource, type LSPClient} from '@codemirror/lsp-client';
import type {Extension} from '@codemirror/state';

type Documentation = Parameters<LSPPlugin['docToHTML']>[0];
type DocumentationContext = Parameters<CompletionSource>[0];
type DocumentationResult = NonNullable<Awaited<ReturnType<CompletionSource>>>;
type DocumentationOption = DocumentationResult['options'][number];

function markup(value: string, kind: 'markdown' | 'plaintext' = 'markdown'): Documentation {
  return {kind, value};
}

function documentationElement(plugin: LSPPlugin, content: Documentation): HTMLElement {
  const element = document.createElement('div');
  element.className = 'cm-lsp-documentation cm-lsp-completion-documentation';
  element.innerHTML = plugin.docToHTML(content);
  return element;
}

/** Convert all LSP hover shapes to the Markdown accepted by docToHTML. */
function hoverDocumentation(value: unknown): Documentation | null {
  if (typeof value === 'string') return markup(value);
  if (Array.isArray(value)) {
    const parts = value.map((part) => {
      if (typeof part === 'string') return part;
      if (typeof part !== 'object' || part === null) return '';
      if ('language' in part && 'value' in part) {
        const code = part as {language: unknown; value: unknown};
        return `\`\`\`${String(code.language ?? '')}\n${String(code.value ?? '')}\n\`\`\``;
      }
      return 'value' in part ? String((part as {value: unknown}).value ?? '') : '';
    });
    return markup(parts.filter(Boolean).join('\n\n'));
  }
  if (typeof value !== 'object' || value === null) return null;
  if ('language' in value && 'value' in value) {
    const code = value as {language: unknown; value: unknown};
    return markup(`\`\`\`${String(code.language ?? '')}\n${String(code.value ?? '')}\n\`\`\``);
  }
  if ('value' in value) {
    const content = value as {kind?: unknown; value: unknown};
    return markup(String(content.value ?? ''), content.kind === 'plaintext' ? 'plaintext' : 'markdown');
  }
  return null;
}

function isCurrentSelection(plugin: LSPPlugin, option: DocumentationOption, element: HTMLElement): boolean {
  if (!element.isConnected || !LSPPlugin.get(plugin.view)) return false;
  const selected = plugin.view.dom.querySelector('.cm-tooltip-autocomplete li[aria-selected="true"] .cm-completionLabel');
  return selected?.textContent === (option.displayLabel ?? option.label);
}

/**
 * Tinymist 0.14 puts parameter docs in `detail` and omits function docs from
 * completion items; it also has no completionItem/resolve method. For the
 * selected item only, ask hover on a short-lived virtual copy with the
 * completion applied. The real document and its URI are never changed.
 */
async function updateSelectedDocumentation(
  client: LSPClient,
  plugin: LSPPlugin,
  context: DocumentationContext,
  result: DocumentationResult,
  option: DocumentationOption,
  serial: number,
  element: HTMLElement,
): Promise<void> {
  const source = context.state.doc.toString();
  // Do not analyze options that were only crossed during keyboard navigation.
  await new Promise<void>((resolve) => setTimeout(resolve, 120));
  if (!isCurrentSelection(plugin, option, element) || plugin.view.state.doc.toString() !== source) return;
  const label = (option.displayLabel ?? option.label).replace(/\.paren$/, '').replace(/\s+\(package\)$/, '');
  if (!label) return;
  const completed = source.slice(0, result.from) + label + source.slice(result.to);
  const offset = result.from + Math.min(1, label.length);
  const before = completed.slice(0, offset).split('\n');
  const folder = plugin.uri.slice(0, plugin.uri.lastIndexOf('/') + 1);
  const uri = `${folder}.__typst-editor-completion-${serial}.typ`;
  client.notification('textDocument/didOpen', {
    textDocument: {uri, languageId: 'typst', version: 1, text: completed},
  });
  try {
    const hover = await client.request<unknown, {contents?: unknown} | null>('textDocument/hover', {
      textDocument: {uri},
      position: {line: before.length - 1, character: before[before.length - 1].length},
    });
    if (!isCurrentSelection(plugin, option, element) || plugin.view.state.doc.toString() !== source) return;
    const content = hoverDocumentation(hover?.contents);
    // Keep the synchronous detail as a fallback and replace it only for the
    // still-visible selection. This avoids async info callbacks in CodeMirror.
    if (content) element.innerHTML = plugin.docToHTML(content);
  } catch {
    // The detail already in the element remains useful if the optional query fails.
  } finally {
    client.notification('textDocument/didClose', {textDocument: {uri}});
  }
}

function selectedDocumentation(
  client: LSPClient,
  plugin: LSPPlugin,
  context: DocumentationContext,
  result: DocumentationResult,
  option: DocumentationOption,
  serial: number,
): HTMLElement {
  const element = documentationElement(plugin, markup(option.detail ?? ''));
  // Parameter details already contain their full documentation. Only function
  // items need the additional hover query for their otherwise missing docs.
  if (option.type === 'function' || option.type === 'method') {
    void updateSelectedDocumentation(client, plugin, context, result, option, serial, element);
  }
  return element;
}

/** One LSP source, with lazy documentation and no duplicate simple source. */
export function completionExtension(client: LSPClient): Extension {
  let serial = 0;
  const source: CompletionSource = (context) => {
    const plugin = LSPPlugin.get(context.view);
    if (!plugin) return null;
    return Promise.resolve(serverCompletionSource(context)).then((result) => {
      if (!result) return result;
      return {
        ...result,
        options: result.options.map((option) => {
          if (option.info || !option.detail) return option;
          const summary = option.detail.split('\n')[0];
          return {
            ...option,
            detail: summary.length > 160 ? `${summary.slice(0, 157)}…` : summary,
            info: () => selectedDocumentation(client, plugin, context, result, option, ++serial),
          };
        }),
      };
    });
  };
  // Override only while this extension is in its Compartment. When Tinymist is
  // off/failing, App.vue removes it and basicSetup uses typst_lezer as before.
  return autocompletion({override: [source]});
}
