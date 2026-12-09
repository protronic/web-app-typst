// Editing together (Yjs): the bridge between the .typ file and the shared
// Y.Doc, and the CodeMirror side of it.
//
// `yjs` and `y-protocols/awareness` are provided by the host (externalModules
// of the extension SDK) and are not bundled; y-codemirror.next imports `yjs`
// the same way and so works on the host's instance.
import {type Extension, Prec} from '@codemirror/state';
import {keymap} from '@codemirror/view';
import type {YjsAdapter} from '@opencloud-eu/web-pkg';
import type {Awareness} from 'y-protocols/awareness';
import {yCollab, yUndoManagerKeymap} from 'y-codemirror.next';
import * as Y from 'yjs';

/** The shared type with the Typst source. */
const SOURCE_KEY = 'typst-source';
/**
 * Says that the source was filled from the file. The text alone cannot tell
 * an empty file (or one emptied by its editors) from a room nobody has
 * filled yet, and the latter is filled from the file on disk.
 */
const STATE_KEY = 'typst-state';
const HYDRATED = 'hydrated';

export function sourceText(ydoc: Y.Doc): Y.Text {
  return ydoc.getText(SOURCE_KEY);
}

/**
 * Adapter for plain text: the file is the content of one Y.Text. All four
 * functions run synchronously, as the session of the AppWrapper requires.
 */
export function makeTypstAdapter(): YjsAdapter {
  const hasContent = (ydoc: Y.Doc): boolean => ydoc.getMap(STATE_KEY).get(HYDRATED) === true;
  return {
    hydrate(ydoc, content) {
      if (hasContent(ydoc)) return;
      ydoc.transact(() => {
        const text = sourceText(ydoc);
        if (text.length) text.delete(0, text.length);
        if (content) text.insert(0, content);
        ydoc.getMap(STATE_KEY).set(HYDRATED, true);
      });
    },
    serialize: (ydoc) => sourceText(ydoc).toString(),
    hasContent,
    reset(ydoc) {
      ydoc.transact(() => {
        const text = sourceText(ydoc);
        if (text.length) text.delete(0, text.length);
        ydoc.getMap(STATE_KEY).delete(HYDRATED);
      });
    },
  };
}

export interface CollabBinding {
  /** The shared source; the editor starts with its content. */
  text: Y.Text;
  /**
   * Binds CodeMirror to the shared text, shows the cursors and selections of
   * the others with their names, and sends undo/redo of the keyboard to the
   * Yjs UndoManager, ahead of the history of CodeMirror.
   */
  extension: Extension;
  undo(): void;
  redo(): void;
  /** Runs an edit as an undo step of its own. */
  isolate(edit: () => void): void;
  destroy(): void;
}

/**
 * The UndoManager follows only the edits of this editor (y-codemirror.next
 * registers its sync origin), so undo never takes back what others typed.
 */
export function bindCollab(ydoc: Y.Doc, awareness: Awareness | null): CollabBinding {
  const text = sourceText(ydoc);
  const undoManager = new Y.UndoManager(text);
  return {
    text,
    extension: Prec.high([keymap.of(yUndoManagerKeymap), yCollab(text, awareness, {undoManager})]),
    undo: () => void undoManager.undo(),
    redo: () => void undoManager.redo(),
    isolate(edit) {
      undoManager.stopCapturing();
      edit();
      undoManager.stopCapturing();
    },
    destroy: () => undoManager.destroy(),
  };
}
