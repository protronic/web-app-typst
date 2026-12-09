// Editing together (Yjs): the bridge between the .typ file and the shared
// Y.Doc, and the CodeMirror side of it.
//
// `yjs` and `y-protocols/awareness` are provided by the host (externalModules
// of the extension SDK) and are not bundled; y-codemirror.next imports `yjs`
// the same way and so works on the host's instance.
import {EditorState, type Extension, Prec} from '@codemirror/state';
import {keymap} from '@codemirror/view';
import type {YjsAdapter, YjsStatus} from '@opencloud-eu/web-pkg';
import type {Awareness} from 'y-protocols/awareness';
import {yCollab, ySyncAnnotation, yUndoManagerKeymap} from 'y-codemirror.next';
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

export interface CollabOptions {
  /**
   * Asked for every change of the editor: while true, only what arrives from
   * the shared document is let through, so nothing of this editor reaches it.
   */
  readOnly?: () => boolean;
  /** Starts without reporting a cursor (see setSilent). */
  silent?: boolean;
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
  /**
   * Silent (reading mode, read-only file): the own cursor is not reported to
   * the others, and one reported before is withdrawn. Their cursors stay.
   */
  setSilent(silent: boolean): void;
  /**
   * Ends the binding: the own cursor is withdrawn and the undo history is
   * dropped, so nothing of this document follows the editor to the next one.
   */
  destroy(): void;
}

/**
 * The UndoManager follows only the edits of this editor (y-codemirror.next
 * registers its sync origin), so undo never takes back what others typed.
 */
export function bindCollab(ydoc: Y.Doc, awareness: Awareness | null, options: CollabOptions = {}): CollabBinding {
  const text = sourceText(ydoc);
  const undoManager = new Y.UndoManager(text);
  let silent = options.silent ?? false;
  const withdrawCursor = (): void => {
    // A destroyed awareness has no local state left and ignores this.
    if (awareness?.getLocalState()?.cursor != null) awareness.setLocalStateField('cursor', null);
  };
  // y-codemirror.next reports the cursor whenever the editor has the focus,
  // and only while there is a local state: while silent it sees none.
  const shown: Awareness | null =
    awareness &&
    new Proxy(awareness, {
      get(target, key) {
        if (key === 'getLocalState' && silent) return (): null => null;
        const value = Reflect.get(target, key, target) as unknown;
        return typeof value === 'function' ? (value.bind(target) as unknown) : value;
      },
    });
  // Remote changes carry the annotation of the sync plugin.
  const receiveOnly = EditorState.changeFilter.of(
    (tr) => !tr.docChanged || !options.readOnly?.() || tr.annotation(ySyncAnnotation) !== undefined,
  );
  if (silent) withdrawCursor();
  return {
    text,
    extension: [receiveOnly, Prec.high([keymap.of(yUndoManagerKeymap), yCollab(text, shown, {undoManager})])],
    undo: () => void undoManager.undo(),
    redo: () => void undoManager.redo(),
    isolate(edit) {
      undoManager.stopCapturing();
      edit();
      undoManager.stopCapturing();
    },
    setSilent(next) {
      silent = next;
      if (silent) withdrawCursor();
    },
    destroy() {
      silent = true;
      withdrawCursor();
      undoManager.destroy();
    },
  };
}

// --- Who is in the room, and whether the room is connected -------------------

/** A person in the room, as the Yjs server stamps it on every peer (`user`). */
export interface Collaborator {
  id: string;
  name: string;
  /** Hex colour, the same as the one of the cursor in the editor. */
  color: string;
  isSelf: boolean;
}

/** The default colour of the cursors of y-codemirror.next. */
const DEFAULT_COLOR = '#30bced';

/**
 * One entry per user (several tabs of a user count once), the own user
 * first, the others by name. Peers without a `user` (no server, or a state
 * not stamped yet) are left out.
 */
export function readCollaborators(awareness: Awareness): Collaborator[] {
  const byId = new Map<string, Collaborator>();
  for (const [clientId, state] of awareness.getStates()) {
    const user = state?.user as Partial<Collaborator> | undefined;
    if (!user || typeof user.id !== 'string' || !user.id) continue;
    const isSelf = clientId === awareness.clientID;
    const known = byId.get(user.id);
    if (known) {
      if (isSelf) known.isSelf = true;
      continue;
    }
    byId.set(user.id, {
      id: user.id,
      name: typeof user.name === 'string' ? user.name : '',
      color: typeof user.color === 'string' ? user.color : DEFAULT_COLOR,
      isSelf,
    });
  }
  return [...byId.values()].sort((a, b) =>
    a.isSelf !== b.isSelf ? (a.isSelf ? -1 : 1) : a.name.localeCompare(b.name, 'de'),
  );
}

/**
 * Reports the people in the room now and whenever they change (not on every
 * move of a cursor). Returns the function that stops it.
 */
export function watchCollaborators(awareness: Awareness, onChange: (people: Collaborator[]) => void): () => void {
  let signature: string | undefined;
  const update = (): void => {
    const people = readCollaborators(awareness);
    const next = people.map((p) => `${p.id}|${p.name}|${p.color}|${p.isSelf}`).join('\n');
    if (next === signature) return;
    signature = next;
    onChange(people);
  };
  awareness.on('change', update);
  update();
  return () => awareness.off('change', update);
}

export interface ConnectionInfo {
  state: 'connected' | 'connecting' | 'disconnected';
  label: string;
  /** The longer explanation for the tooltip. */
  hint: string;
}

/**
 * What the bar says about the connection. Nothing (null) without a session
 * and for a local one (no Yjs service configured, public link): there is
 * nobody to work with, as in the editors of OpenCloud itself.
 */
export function connectionInfo(status: YjsStatus | null): ConnectionInfo | null {
  switch (status) {
    case 'connected':
      return {
        state: 'connected',
        label: 'Verbunden',
        hint: 'Gemeinsames Bearbeiten: verbunden. Änderungen erscheinen sofort bei allen, die das Dokument geöffnet haben.',
      };
    case 'connecting':
      return {
        state: 'connecting',
        label: 'Verbindet …',
        hint: 'Gemeinsames Bearbeiten: Die Verbindung wird aufgebaut. Der Editor lässt sich schon benutzen.',
      };
    case 'disconnected':
      return {
        state: 'disconnected',
        label: 'Getrennt',
        hint:
          'Gemeinsames Bearbeiten: keine Verbindung. Der Editor arbeitet weiter und speichert wie gewohnt in OpenCloud; ' +
          'die anderen sehen die Änderungen im Moment nicht sofort.',
      };
    default:
      return null;
  }
}
