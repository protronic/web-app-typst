import {createApp, defineComponent, h, ref, shallowRef} from 'vue';
import {applyAwarenessUpdate, Awareness, encodeAwarenessUpdate} from 'y-protocols/awareness';
import * as Y from 'yjs';
import type {Resource} from '@opencloud-eu/web-client';
import App from '../../src/App.vue';
import {configureAssistant} from '../../src/mistral';
import {configureLanguageServer} from '../../src/lsp';
import {ocContext} from '../../src/ocContext';
import {makeTypstAdapter, sourceText} from '../../src/yjs';

type HarnessState = {
  emitted: string[];
  saves: number;
  pdfSaves: Array<{path: string; size: number; head: number[]}>;
  wikiNav: Array<{space: string | null; to: string}>;
  reads: string[];
  lists: string[];
  uploads: Array<{path: string; size: number}>;
  foldersCreated: string[];
  moves: Array<{from: string; to: string}>;
  thumbnails: string[];
  picks: string[][];
  errors: string[];
};

declare global {
  interface Window {
    __harness: HarnessState;
    __remount: () => void;
    /** Only with ?yjs=1: the other side of the shared document. */
    __yjs?: {
      /** What the session would report to the AppWrapper (serialized document). */
      reported: () => string;
      peerText: () => string;
      /** Types as the other person; without a position at the end. */
      peerInsert: (text: string, at?: number) => void;
      /** Shows the other person with name and cursor at this position. */
      peerCursor: (name: string, color: string, at: number) => void;
      /** The session replaces the shared document while the editor stays. */
      replace: (content: string) => void;
      /** The text of the document that was shared before the last change of room. */
      previousText: () => string;
      /** Whether the own cursor was still reported in the room before. */
      previousCursor: () => boolean;
      /** What the editor itself wrote into its shared document (number of updates). */
      ownUpdates: () => number;
      /** Whether the other person sees a cursor of this editor. */
      peerSeesCursor: () => boolean;
      /** The own user, as the Yjs server stamps it on the awareness. */
      selfUser: (name: string, color: string) => void;
      /** The other person joins without a cursor, or leaves the room. */
      peerUser: (name: string, color: string) => void;
      peerLeave: () => void;
      /** The transport state the session reports (yjsStatus). */
      setStatus: (status: 'connecting' | 'connected' | 'disconnected' | 'local') => void;
      /** The connection breaks: nothing is passed on any more, the status says so. */
      disconnect: () => void;
      /** The session takes the write permission away (locked for reload). */
      setReadOnly: (readOnly: boolean) => void;
      /** Runs the adapter on a document of its own. */
      adapter: (content: string) => Record<string, unknown>;
    };
    __files: Map<string, string | ArrayBuffer>;
    __folders: Set<string>;
    __mtimes: Map<string, number>;
    __pick?: string;
    __pickSpace?: string;
    __uploadFails?: boolean;
    /** Moves of a source path that contains this text fail. */
    __moveFails?: string;
  }
}

window.__harness = {
  emitted: [],
  saves: 0,
  pdfSaves: [],
  wikiNav: [],
  reads: [],
  lists: [],
  uploads: [],
  foldersCreated: [],
  moves: [],
  thumbnails: [],
  picks: [],
  errors: [],
};

// ?aiUrl=/llm switches the assistant on, like the app option in apps.yaml;
// the Mistral services of the server are mocked by the dev server
// (mock-gateway.ts) and want the user's token. Without the parameter there is
// no assistant.
configureAssistant(new URLSearchParams(location.search).get('aiUrl') ?? undefined, () => 'harness-token');
// Like apps.yaml, Tinymist is on by default; ?lsp=0 exercises the opt-out.
configureLanguageServer(new URLSearchParams(location.search).get('lsp') !== '0');

// Mocks the other files of the space: #import/#include/#image targets are
// read through this bridge on demand.
window.__files = new Map([
  ['/kapitel.typ', '#let gruss = [Gruß aus dem Kapitel.]\n'],
  [
    '/bilder/logo.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18" fill="teal"/></svg>',
  ],
  ['/unbenutzt.typ', 'Diese Datei wird nicht verwendet.\n'],
]);
const fileBytes = (content: string | ArrayBuffer): ArrayBuffer =>
  typeof content === 'string' ? (new TextEncoder().encode(content).buffer as ArrayBuffer) : content;
ocContext.readFile = async (_space, path) => {
  window.__harness.reads.push(path);
  const content = window.__files.get(path);
  if (content === undefined) throw new Error(`404 ${path}`);
  return fileBytes(content);
};

// Mocks the folder side of the bridge for the image strip: listing, upload,
// folder creation and the preview service. A folder exists while it holds a
// file or was created; __mtimes gives files a modification time. A listing
// names the files of a folder and the folders created in it.
window.__folders = new Set();
window.__mtimes = new Map();
ocContext.listFolder = async (_space, path) => {
  window.__harness.lists.push(path);
  const inFolder = (child: string): boolean =>
    child.startsWith(`${path}/`) && !child.slice(path.length + 1).includes('/');
  const children = [...window.__files.keys()].filter(inFolder);
  const folders = [...window.__folders].filter(inFolder);
  if (!children.length && !folders.length && !window.__folders.has(path)) throw new Error(`404 ${path}`);
  return [
    ...folders.map((folder) => ({
      name: folder.slice(path.length + 1),
      path: folder,
      size: 0,
      modified: 0,
      isFolder: true,
    })),
    ...children.map((file) => ({
      name: file.slice(path.length + 1),
      path: file,
      size: fileBytes(window.__files.get(file)!).byteLength,
      modified: window.__mtimes.get(file) ?? 0,
      isFolder: false,
    })),
  ];
};
ocContext.createFolder = async (_space, path) => {
  window.__harness.foldersCreated.push(path);
  window.__folders.add(path);
};
ocContext.uploadFile = async (_space, path, content) => {
  const folder = path.replace(/\/[^/]*$/, '');
  const folderExists =
    window.__folders.has(folder) || [...window.__files.keys()].some((file) => file.startsWith(`${folder}/`));
  if (window.__uploadFails) throw new Error(`507 ${path}`);
  if (!folderExists) throw new Error(`409 ${folder}`);
  if (window.__files.has(path)) throw new Error(`412 ${path}`);
  window.__harness.uploads.push({path, size: content.byteLength});
  window.__files.set(path, content);
  window.__mtimes.set(path, Date.now());
};
// Renaming: like WebDAV MOVE without overwrite.
ocContext.moveFile = async (_space, from, to) => {
  const content = window.__files.get(from);
  if (window.__moveFails && from.includes(window.__moveFails)) throw new Error(`507 ${from}`);
  if (content === undefined) throw new Error(`404 ${from}`);
  if (window.__files.has(to)) throw new Error(`412 ${to}`);
  window.__harness.moves.push({from, to});
  window.__files.delete(from);
  window.__files.set(to, content);
  const modified = window.__mtimes.get(from);
  window.__mtimes.delete(from);
  if (modified !== undefined) window.__mtimes.set(to, modified);
};
// Like the preview service: a small rendition, never the original bytes.
ocContext.loadThumbnail = async (_space, entry) => {
  window.__harness.thumbnails.push(entry.path);
  return (
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"><rect width="32" height="24" fill="#789"/></svg>',
    )
  );
};

// Mocks OpenCloud's file dialog (assistant, "Aus OpenCloud holen …"): the
// test names the file that gets "chosen" in window.__pick; without it the
// dialog was closed. window.__pickSpace stands for a file of another space.
ocContext.pickFile = (_resource, fileTypes, onPicked) => {
  window.__harness.picks.push(fileTypes);
  const path = window.__pick;
  if (!path) return;
  const content = window.__files.get(path);
  onPicked({
    name: path.split('/').pop() ?? path,
    path,
    size: content === undefined ? 0 : fileBytes(content).byteLength,
    spaceId: window.__pickSpace,
    read: async () => {
      window.__harness.reads.push(path);
      if (content === undefined) throw new Error(`404 ${path}`);
      return fileBytes(content);
    },
  });
};

// Mocks the logged-in user: "Neu aus Vorlage" takes the author from it.
ocContext.userName = () => 'Erika Beispiel';

// Mocks the OpenCloud WebDAV bridge: the PDF export must land here.
ocContext.savePdf = async (_space, path, content) => {
  window.__harness.pdfSaves.push({
    path,
    size: content.byteLength,
    head: Array.from(new Uint8Array(content.slice(0, 5))),
  });
};

window.addEventListener('error', (event) => {
  window.__harness.errors.push(String(event.error ?? event.message));
});
window.addEventListener('unhandledrejection', (event) => {
  window.__harness.errors.push(String(event.reason));
});

const sampleTypst = `#set page(width: 10cm, height: auto, margin: 1cm)
#import "kapitel.typ": gruss

= Testdokument

#gruss

#image("bilder/logo.svg", width: 1cm)

Dies ist ein *Typst*-Beispiel mit einer Formel:

$ integral_0^1 x^2 dif x = 1/3 $

Weiter zur #link("zweite-seite.typ")[zweiten Seite] oder ins
#link("https://typst.app")[Typst-Web].
`;

const currentContent = ref<string>(sampleTypst);
const resource = ref({
  id: 'res-typ-1',
  name: 'notizen.typ',
  path: '/notizen.typ',
  size: sampleTypst.length,
  extension: 'typ',
  mimeType: 'text/plain',
} as unknown as Resource);

// Mocks the router bridge: wiki link clicks must resolve and land here. The
// mock then simulates the AppWrapper reload after navigation with the file's
// content or an empty document (the "new page" case). By default the editor
// stays and gets the resource first, the content afterwards. With
// ?wrapper=remount the mock does what OpenCloud's AppWrapper does (web-pkg
// 8.3.0): the editor goes away while the file loads (the wrapper shows its
// loading spinner) and a new one is mounted for the loaded file.
// ?readonly=1 opens the document without write permission.
const isReadOnly = ref(new URLSearchParams(location.search).get('readonly') === '1');
const remountOnNavigation = new URLSearchParams(location.search).get('wrapper') === 'remount';
ocContext.openTyp = async (space, targetResourcePath) => {
  window.__harness.wikiNav.push({
    space: (space as {id?: string})?.id ?? null,
    to: targetResourcePath,
  });
  const target = {
    ...resource.value,
    id: `res-${targetResourcePath}`,
    name: targetResourcePath.split('/').pop() ?? targetResourcePath,
    path: targetResourcePath,
  } as unknown as Resource;
  const existing = window.__files.get(targetResourcePath);
  const content =
    existing === undefined ? '' : typeof existing === 'string' ? existing : new TextDecoder().decode(existing);
  if (remountOnNavigation) {
    app.unmount();
    resource.value = target;
    currentContent.value = content;
    openRoomFor?.(content);
    window.setTimeout(() => {
      app = createApp(Host);
      app.mount('#host');
    }, 50);
    return;
  }
  resource.value = target;
  await Promise.resolve();
  // With a session the file gets a room of its own (a second pair of Y.Doc).
  if (openRoomFor) openRoomFor(content);
  else currentContent.value = content;
};

// ?yjs=1 mimics the Yjs session of the AppWrapper (web-pkg 8.3.0): the editor
// gets a hydrated Y.Doc and an Awareness. A second pair stands for another
// person in the room; updates of document and awareness are passed on in
// both directions, as the Yjs server would.
const ydoc = shallowRef<Y.Doc | null>(null);
const awareness = shallowRef<Awareness | null>(null);
const yjsStatus = ref<'connecting' | 'connected' | 'disconnected' | 'local'>('local');
// Set with ?yjs=1: opens the room of the file the wiki navigation leads to.
let openRoomFor: ((content: string) => void) | undefined;
if (new URLSearchParams(location.search).get('yjs') === '1') {
  const adapter = makeTypstAdapter();
  let peerDoc: Y.Doc;
  let peerAwareness: Awareness;
  let previousDoc: Y.Doc | undefined;
  let previousAwareness: Awareness | undefined;
  let ownUpdates = 0;
  let connected = true;
  const openRoom = (content: string): void => {
    previousDoc = ydoc.value ?? undefined;
    previousAwareness = awareness.value ?? undefined;
    ownUpdates = 0;
    const own = new Y.Doc();
    const peer = new Y.Doc();
    adapter.hydrate(own, content);
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(own));
    own.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'relay') {
        ownUpdates += 1;
        if (connected) Y.applyUpdate(peer, update, 'relay');
      }
      // The session reports the serialized document as currentContent.
      currentContent.value = adapter.serialize(own);
    });
    peer.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'relay' && connected) Y.applyUpdate(own, update, 'relay');
    });
    const ownAwareness = new Awareness(own);
    const otherAwareness = new Awareness(peer);
    const relay = (from: Awareness, to: Awareness): void => {
      from.on(
        'update',
        ({added, updated, removed}: Record<string, number[]>, origin: unknown) => {
          if (origin === 'relay' || !connected) return;
          applyAwarenessUpdate(to, encodeAwarenessUpdate(from, [...added, ...updated, ...removed]), 'relay');
        },
      );
    };
    relay(ownAwareness, otherAwareness);
    relay(otherAwareness, ownAwareness);
    peerDoc = peer;
    peerAwareness = otherAwareness;
    ydoc.value = own;
    awareness.value = ownAwareness;
  };
  openRoom(sampleTypst);
  openRoomFor = openRoom;
  window.__yjs = {
    previousText: () => (previousDoc ? sourceText(previousDoc).toString() : ''),
    previousCursor: () => previousAwareness?.getLocalState()?.cursor != null,
    ownUpdates: () => ownUpdates,
    peerSeesCursor: () => peerAwareness.getStates().get(ydoc.value!.clientID)?.cursor != null,
    selfUser: (name, color) => awareness.value!.setLocalStateField('user', {id: name, name, color}),
    // setLocalStateField does nothing once the state was removed (peerLeave).
    peerUser: (name, color) =>
      peerAwareness.setLocalState({...(peerAwareness.getLocalState() ?? {}), user: {id: name, name, color}}),
    peerLeave: () => peerAwareness.setLocalState(null),
    setStatus: (status) => (yjsStatus.value = status),
    disconnect: () => {
      connected = false;
      yjsStatus.value = 'disconnected';
    },
    setReadOnly: (readOnly) => (isReadOnly.value = readOnly),
    reported: () => (ydoc.value ? adapter.serialize(ydoc.value) : ''),
    peerText: () => sourceText(peerDoc).toString(),
    peerInsert: (text, at) => {
      const shared = sourceText(peerDoc);
      shared.insert(at ?? shared.length, text);
    },
    peerCursor: (name, color, at) => {
      const position = Y.createRelativePositionFromTypeIndex(sourceText(peerDoc), at);
      peerAwareness.setLocalStateField('user', {id: name, name, color});
      peerAwareness.setLocalStateField('cursor', {anchor: position, head: position});
    },
    replace: openRoom,
    adapter: (content) => {
      const doc = new Y.Doc();
      const before = adapter.hasContent(doc);
      adapter.hydrate(doc, content);
      const hydrated = adapter.hasContent(doc);
      // A second hydrate must not touch a document that has its content.
      adapter.hydrate(doc, 'anderer Inhalt');
      const serialized = adapter.serialize(doc);
      adapter.reset(doc);
      const afterReset = adapter.hasContent(doc);
      const emptied = adapter.serialize(doc);
      adapter.hydrate(doc, 'neu');
      return {before, hydrated, serialized, afterReset, emptied, rehydrated: adapter.serialize(doc)};
    },
  };
}

// Mimics @opencloud-eu/web-pkg AppWrapper for text files: currentContent is
// the fetched string; update:currentContent flows back; save triggers PUT.
const Host = defineComponent({
  setup() {
    const space = {id: 'space-1', name: 'Testspace'} as unknown as Parameters<
      NonNullable<typeof ocContext.savePdf>
    >[0];

    return () =>
      h(App, {
        currentContent: currentContent.value,
        isReadOnly: isReadOnly.value,
        resource: resource.value,
        space,
        ydoc: ydoc.value,
        awareness: awareness.value,
        yjsStatus: ydoc.value ? yjsStatus.value : null,
        onSave: () => {
          window.__harness.saves += 1;
        },
        'onUpdate:currentContent': (value: string) => {
          if (typeof value !== 'string') {
            window.__harness.errors.push(
              `emitted content must be a string, got ${Object.prototype.toString.call(value)}`,
            );
          }
          window.__harness.emitted.push(value);
          currentContent.value = value;
        },
      });
  },
});

let app = createApp(Host);
app.mount('#host');

// Simulates closing and re-opening the file in OpenCloud: the app is
// unmounted and a fresh instance mounts against the shared typst singleton.
window.__remount = () => {
  app.unmount();
  currentContent.value = sampleTypst;
  resource.value = {
    id: 'res-typ-1',
    name: 'notizen.typ',
    path: '/notizen.typ',
    size: sampleTypst.length,
    extension: 'typ',
    mimeType: 'text/plain',
  } as unknown as Resource;
  app = createApp(Host);
  app.mount('#host');
};
