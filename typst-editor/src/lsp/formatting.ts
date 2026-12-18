import {getIndentUnit, indentUnit} from '@codemirror/language';
import type {ChangeSpec} from '@codemirror/state';
import type {EditorView} from '@codemirror/view';
import {LSPPlugin} from '@codemirror/lsp-client';

type Position = {line: number; character: number};
type TextEdit = {range: {start: Position; end: Position}; newText: string};

export type FormattingHandlers = {
  apply: (view: EditorView, changes: ChangeSpec[]) => void;
  error: (error: unknown) => void;
};

/**
 * Ask Tinymist for minimal document edits. Applying them is deliberately left
 * to the caller: App.vue wraps that one dispatch in its normal Yjs/undo path.
 */
export function formatWithServer(view: EditorView, handlers: FormattingHandlers): boolean {
  const plugin = LSPPlugin.get(view);
  if (!plugin || !plugin.client.serverCapabilities?.documentFormattingProvider) return false;
  plugin.client.sync();
  void plugin.client
    .withMapping((mapping) =>
      plugin.client
        .request<unknown, TextEdit[] | null>('textDocument/formatting', {
          textDocument: {uri: plugin.uri},
          options: {
            tabSize: getIndentUnit(view.state),
            insertSpaces: view.state.facet(indentUnit).indexOf('\t') < 0,
          },
        })
        .then((response) => {
          if (!response?.length) return;
          const changed = mapping.getMapping(plugin.uri);
          const changes: ChangeSpec[] = [];
          for (const edit of response) {
            let from = mapping.mapPosition(plugin.uri, edit.range.start);
            let to = mapping.mapPosition(plugin.uri, edit.range.end);
            if (from === null || to === null) return;
            // Do not apply a response if code inside any edit changed while
            // the request was running. This is the lsp-client safety rule.
            if (changed?.touchesRange(from, to)) return;
            if (changed) {
              from = changed.mapPos(from, 1);
              to = changed.mapPos(to, -1);
            }
            from = Math.max(0, Math.min(view.state.doc.length, from));
            to = Math.max(from, Math.min(view.state.doc.length, to));
            if (view.state.doc.sliceString(from, to) === edit.newText) continue;
            changes.push({from, to, insert: edit.newText});
          }
          if (changes.length) handlers.apply(view, changes);
        }, handlers.error),
    )
    .catch(handlers.error);
  return true;
}
