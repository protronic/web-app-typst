// Opens one document of ../../../examples the way OpenCloud would: the
// examples folder is the space, the document is chosen with ?doc=/path.typ and
// every file it references is read on demand through the mocked bridge.
import {createApp, defineComponent, h, ref} from 'vue';
import type {Resource} from '@opencloud-eu/web-client';
import App from '../../src/App.vue';
import {ocContext} from '../../src/ocContext';
import {configurePackageSource} from '../../src/packages';
import {findTemplateSpace, isTemplatePath, routeTemplateSpace} from '../../src/templateSpace';

type ExamplesState = {
  doc: string;
  /** Space paths; a file of the template space as `Vorlagen:/path`. */
  reads: string[];
  missing: string[];
  errors: string[];
  pdfBase64: string;
  /** Puts a copy of an example file at another space path ("photo taken"). */
  addFile: (path: string, copyOf: string) => void;
};

declare global {
  interface Window {
    __examples: ExamplesState;
  }
}

// Space path -> dev server URL of every example file.
const urls = import.meta.glob('../../../examples/**/*', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const files = new Map<string, string>();
for (const [key, url] of Object.entries(urls)) {
  files.set(key.replace(/^.*\/examples\//, '/'), url);
}

const params = new URLSearchParams(location.search);
const doc = params.get('doc') ?? '';
// ?packageUrl=/typst-packages: packages come from a mirror on this origin,
// like the app option in apps.yaml; the mirror wants the user's token.
configurePackageSource(params.get('packageUrl') ?? undefined, () => 'harness-token');
const added = new Map<string, number>();
// ?present=1: opened with "Präsentation vorführen" (the second route of the
// app); ?readonly=1: without write permission.
if (params.get('present') === '1') ocContext.presentRequested = () => true;
const isReadOnly = params.get('readonly') === '1';

// ?templateSpace=Vorlagen: the app option of that name. The user then sees a
// second space "Vorlagen" that holds /vorlagen; the space of the document has
// none of it, except the paths listed in ?own=/vorlagen/a.typ,/vorlagen/b.typ.
type Space = Parameters<NonNullable<typeof ocContext.readFile>>[0];
const docSpace = {id: 'space-examples', name: 'Beispiele', driveType: 'project'} as unknown as Space;
const sharedSpace = {id: 'space-vorlagen', name: 'Vorlagen', driveType: 'project'} as unknown as Space;
const templateSpace = params.get('templateSpace') ?? '';
const ownTemplates = new Set((params.get('own') ?? '').split(',').filter(Boolean));

function inSpace(space: Space, path: string): boolean {
  const shared = !!templateSpace && isTemplatePath(path) && !ownTemplates.has(path);
  return space.id === (shared ? sharedSpace.id : docSpace.id);
}
const labelled = (space: Space, path: string): string =>
  space.id === sharedSpace.id ? `${sharedSpace.name}:${path}` : path;
window.__examples = {
  doc,
  reads: [],
  missing: [],
  errors: [],
  pdfBase64: '',
  addFile(path, copyOf) {
    files.set(path, files.get(copyOf)!);
    added.set(path, Date.now());
  },
};

async function fetchFile(path: string, space: Space = docSpace): Promise<ArrayBuffer> {
  const url = inSpace(space, path) ? files.get(path) : undefined;
  if (!url) {
    window.__examples.missing.push(labelled(space, path));
    throw new Error(`404 ${path}`);
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${path}`);
  return response.arrayBuffer();
}

ocContext.readFile = async (space, path) => {
  const content = await fetchFile(path, space);
  window.__examples.reads.push(labelled(space, path));
  return content;
};

// Image strip: the folder listing comes from the same file map, thumbnails
// stand in for the preview service.
ocContext.listFolder = async (space, path) => {
  const children = [...files.keys()].filter(
    (file) => file.startsWith(`${path}/`) && !file.slice(path.length + 1).includes('/') && inSpace(space, file),
  );
  if (!children.length) throw new Error(`404 ${path}`);
  return children.map((file) => ({
    name: file.slice(path.length + 1),
    path: file,
    size: 0,
    modified: added.get(file) ?? 0,
    isFolder: false,
  }));
};
ocContext.loadThumbnail = async (_space, entry) => files.get(entry.path);

if (templateSpace) {
  routeTemplateSpace(ocContext, () => findTemplateSpace([docSpace, sharedSpace], templateSpace));
}

ocContext.savePdf = async (_space, _path, content) => {
  const bytes = new Uint8Array(content);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  window.__examples.pdfBase64 = btoa(binary);
};

window.addEventListener('error', (event) => {
  window.__examples.errors.push(String(event.error ?? event.message));
});
window.addEventListener('unhandledrejection', (event) => {
  window.__examples.errors.push(String(event.reason));
});

const source = new TextDecoder().decode(await fetchFile(doc));
const currentContent = ref(source);
const resource = ref({
  id: `res-${doc}`,
  name: doc.split('/').pop() ?? doc,
  path: doc,
  size: source.length,
  extension: 'typ',
  mimeType: 'text/plain',
} as unknown as Resource);

const Host = defineComponent({
  setup() {
    const space = docSpace;
    return () =>
      h(App, {
        currentContent: currentContent.value,
        isReadOnly,
        resource: resource.value,
        space,
        'onUpdate:currentContent': (value: string) => {
          currentContent.value = value;
        },
      });
  },
});

createApp(Host).mount('#host');
