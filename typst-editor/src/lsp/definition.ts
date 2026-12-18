import {Prec} from '@codemirror/state';
import type {Extension} from '@codemirror/state';
import {EditorView, keymap} from '@codemirror/view';
import {LSPPlugin} from '@codemirror/lsp-client';
import {sameFileUri} from './uri';

type Position = {line: number; character: number};
type Range = {start: Position; end: Position};
type Location = {uri: string; range: Range};
type LocationLink = {targetUri: string; targetRange: Range; targetSelectionRange?: Range};

export type DefinitionTarget = {uri: string; position: Position};
export type DefinitionHandlers = {
  external: (target: DefinitionTarget) => void | Promise<void>;
  error: (error: unknown) => void;
  missing?: () => void;
};

function targetOf(response: Location | Location[] | LocationLink | LocationLink[] | null): DefinitionTarget | undefined {
  const value = Array.isArray(response) ? response[0] : response;
  if (!value) return undefined;
  if ('targetUri' in value) {
    return {uri: value.targetUri, position: (value.targetSelectionRange ?? value.targetRange).start};
  }
  return {uri: value.uri, position: value.range.start};
}

function supportsDefinition(view: EditorView): boolean {
  const plugin = LSPPlugin.get(view);
  return !!plugin && !!plugin.client.serverCapabilities?.definitionProvider;
}

/** Request and apply a definition, leaving cross-file policy to App.vue. */
export function definitionWithServer(view: EditorView, handlers: DefinitionHandlers): boolean {
  const plugin = LSPPlugin.get(view);
  if (!plugin || !plugin.client.serverCapabilities?.definitionProvider) return false;
  plugin.client.sync();
  void plugin.client
    .withMapping((mapping) =>
      plugin.client
        .request<unknown, Location | Location[] | LocationLink | LocationLink[] | null>('textDocument/definition', {
          textDocument: {uri: plugin.uri},
          position: plugin.toPosition(view.state.selection.main.head),
        })
        .then((response) => {
          const target = targetOf(response);
          if (!target) {
            handlers.missing?.();
            return;
          }
          if (!sameFileUri(target.uri, plugin.uri)) {
            void Promise.resolve(handlers.external(target)).catch(handlers.error);
            return;
          }
          const uri = plugin.uri;
          const offset = mapping.getMapping(uri)
            ? mapping.mapPosition(uri, target.position)
            : plugin.fromPosition(target.position);
          if (offset === null) return;
          view.dispatch({selection: {anchor: offset}, scrollIntoView: true, userEvent: 'select.definition'});
          view.focus();
        }, handlers.error),
    )
    .catch(handlers.error);
  return true;
}

/** F12 and Ctrl/Cmd+click, active only while the LSP compartment is present. */
export function definitionExtension(handlers: DefinitionHandlers): Extension {
  return [
    Prec.high(
      keymap.of([
        {key: 'F12', run: (view) => definitionWithServer(view, handlers), preventDefault: true},
      ]),
    ),
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        if (event.button !== 0 || (!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey) return false;
        if (!supportsDefinition(view)) return false;
        const position = view.posAtCoords({x: event.clientX, y: event.clientY});
        if (position === null) return false;
        event.preventDefault();
        view.dispatch({selection: {anchor: position}});
        definitionWithServer(view, handlers);
        return true;
      },
    }),
  ];
}
