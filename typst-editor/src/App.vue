<template>
  <div class="typst-editor">
    <header class="toolbar">
      <span class="app-label">Typst</span>
      <span class="separator" aria-hidden="true" />
      <template v-if="!isReadOnly && !viewMode">
        <div class="toolbar-group" aria-label="Verlauf">
          <button type="button" class="tb-btn" title="Rückgängig" @click="runUndo">↶</button>
          <button type="button" class="tb-btn" title="Wiederholen" @click="runRedo">↷</button>
        </div>
        <span class="separator" aria-hidden="true" />
        <div class="toolbar-group" aria-label="Formatierung">
          <button
            type="button"
            class="tb-btn"
            title="Überschrift"
            @click="insertLinePrefix('= ')"
          >
            H
          </button>
          <button type="button" class="tb-btn bold" title="Fett" @click="wrapSelection('*')">
            B
          </button>
          <button
            type="button"
            class="tb-btn italic"
            title="Kursiv"
            @click="wrapSelection('_')"
          >
            I
          </button>
          <button type="button" class="tb-btn mono" title="Code" @click="wrapSelection('`')">
            &lt;&gt;
          </button>
          <button type="button" class="tb-btn" title="Liste" @click="insertLinePrefix('- ')">
            ≔
          </button>
          <button
            type="button"
            class="tb-btn"
            title="Nummerierte Liste"
            @click="insertLinePrefix('+ ')"
          >
            ⒈
          </button>
          <button
            type="button"
            class="tb-btn"
            title="Link"
            @click="insertSnippet('#link(&quot;https://&quot;)[', ']')"
          >
            🔗
          </button>
          <button type="button" class="tb-btn" title="Formel" @click="wrapSelection('$ ', ' $')">
            Σ
          </button>
          <button
            type="button"
            class="tb-btn mono"
            title="Wiki-Link zu einer .typ-Datei"
            @click="insertSnippet('#link(&quot;seite.typ&quot;)[', ']')"
          >
            [[]]
          </button>
        </div>
        <span class="separator" aria-hidden="true" />
        <div class="toolbar-group insert-group" aria-label="Bausteine">
          <button
            type="button"
            class="tb-btn-text insert-toggle"
            title="Baustein der Vorlage für Arbeitsanweisungen einfügen"
            aria-haspopup="menu"
            :aria-expanded="insertMenuOpen"
            @click="insertMenuOpen = !insertMenuOpen"
          >
            Einfügen ▾
          </button>
          <button
            type="button"
            class="tb-btn help-toggle"
            title="Kurzhilfe zu den Bausteinen"
            @click="helpOpen = true"
          >
            ?
          </button>
          <template v-if="insertMenuOpen">
            <div class="menu-backdrop" @pointerdown="insertMenuOpen = false" />
            <div class="insert-menu" role="menu">
              <button
                v-for="block in BLOCKS"
                :key="block.id"
                type="button"
                role="menuitem"
                :data-block="block.id"
                :disabled="block.id === PHOTO_STEP && !canUploadImages"
                @click="onInsertBlock(block)"
              >
                {{ block.label }}
              </button>
            </div>
          </template>
          <input
            ref="photoInput"
            type="file"
            accept="image/*"
            class="photo-input"
            hidden
            @change="onPhotoPicked"
          />
        </div>
        <span class="separator" aria-hidden="true" />
      </template>
      <span v-if="statusText" class="status-hint" :class="{error: compileFailed}">
        {{ statusText }}
      </span>
      <span v-else-if="missingFonts.length" class="status-hint font-warning" :title="fontWarningTitle">
        Schrift fehlt: {{ missingFonts.join(', ') }}
      </span>
      <span class="spacer" />
      <button
        v-if="canCreateDocument"
        type="button"
        class="tb-btn-text"
        title="Neue Arbeitsanweisung oder Prüfanleitung aus der Vorlage anlegen"
        @click="openNewDocument"
      >
        Neu aus Vorlage
      </button>
      <button
        v-if="!isReadOnly"
        type="button"
        class="tb-btn-text"
        :title="viewMode ? 'Zum Bearbeiten wechseln' : 'Zum Lesemodus wechseln'"
        @click="toggleViewMode"
      >
        {{ viewMode ? 'Bearbeiten' : 'Lesemodus' }}
      </button>
      <button
        type="button"
        class="tb-btn-text"
        title="Als PDF nach OpenCloud exportieren"
        :disabled="!ready || exporting"
        @click="exportPdf"
      >
        PDF
      </button>
      <template v-if="!isReadOnly">
        <button
          type="button"
          class="tb-btn-text"
          title="In OpenCloud speichern"
          :disabled="!ready || saving"
          @click="saveToOpenCloud"
        >
          Speichern
        </button>
      </template>
      <template v-else>
        <span class="status-hint">Schreibgeschützt</span>
      </template>
      <button
        type="button"
        class="tb-btn-text"
        title="Über Typst Editor"
        aria-label="Über Typst Editor"
        @click="aboutOpen = true"
      >
        ⓘ
      </button>
    </header>

    <main ref="panesElement" class="panes">
      <div v-show="!viewMode" class="editor-pane" :style="{flexBasis: `${editorPct}%`}">
        <div ref="editorElement" class="editor-host" />
        <section v-if="imageStripAvailable" class="image-strip" aria-label="Bilder">
          <div class="image-strip-head">
            <button
              type="button"
              class="tb-btn image-strip-toggle"
              :title="stripCollapsed ? 'Bilderleiste ausklappen' : 'Bilderleiste einklappen'"
              :aria-expanded="!stripCollapsed"
              @click="stripCollapsed = !stripCollapsed"
            >
              {{ stripCollapsed ? '▸' : '▾' }}
            </button>
            <strong>Bilder</strong>
            <span class="image-strip-folder">{{ IMAGE_FOLDER }}/</span>
            <span v-if="stripCollapsed && images.length" class="image-strip-count">
              ({{ images.length }})
            </span>
            <button
              v-if="!stripCollapsed"
              type="button"
              class="tb-btn"
              title="Bilderliste neu laden"
              @click="refreshImages()"
            >
              ⟳
            </button>
            <label
              v-if="!stripCollapsed"
              class="image-strip-option"
              :title="`Fotos über ${SMALL_COPY_SIDE} Pixel werden als verkleinerte Kopie (…-klein.jpg) eingefügt; das Original bleibt unverändert`"
            >
              <input v-model="shrinkPhotos" type="checkbox" />
              Große Fotos verkleinert einfügen
            </label>
            <span v-if="imageBusy" class="status-hint">{{ imageBusy }}</span>
          </div>
          <div v-if="stripCollapsed" hidden />
          <div v-else-if="images.length" class="image-strip-list">
            <button
              v-for="image in images"
              :key="image.path"
              type="button"
              class="image-tile"
              :class="{used: image.used, unsupported: !image.supported}"
              :title="imageTitle(image)"
              :data-name="image.name"
              @click="insertImage(image)"
            >
              <img
                v-if="thumbnails[thumbnailKey(image)]"
                :src="thumbnails[thumbnailKey(image)]"
                alt=""
                draggable="false"
              />
              <span v-else class="image-tile-blank" aria-hidden="true">🖼</span>
              <span v-if="image.used" class="image-tile-badge" aria-label="im Dokument verwendet">
                ✓
              </span>
              <span v-else-if="!image.supported" class="image-tile-badge warn" aria-hidden="true">
                !
              </span>
              <span class="image-tile-name">{{ image.name }}</span>
            </button>
          </div>
          <p v-else class="image-strip-empty">
            Noch keine Bilder im Ordner „{{ IMAGE_FOLDER }}“ neben dem Dokument. Fotos über die
            OpenCloud-App dorthin laden, ein Bildschirmfoto mit Strg+V einfügen oder eine Bilddatei
            in den Editor ziehen.
          </p>
        </section>
      </div>
      <div
        v-show="!viewMode"
        class="pane-divider"
        title="Teilung anpassen"
        @pointerdown="onDividerDown"
        @pointermove="onDividerMove"
        @pointerup="onDividerUp"
        @pointercancel="onDividerUp"
      />
      <div class="preview-pane" :class="{reading: viewMode}">
        <div v-if="compileError" class="error-banner">{{ compileError }}</div>
        <div v-if="!ready" class="boot-hint">
          <span class="boot-spinner" aria-hidden="true" />
          <strong>Typst wird vorbereitet …</strong>
          <span>
            Der Typst-Compiler (~28&nbsp;MB) wird beim ersten Öffnen heruntergeladen und danach
            aus dem Browser-Cache geladen.
          </span>
        </div>
        <div class="preview-zoom" role="group" aria-label="Vorschau-Zoom">
          <button type="button" title="Verkleinern" @click="zoomPreview(-1)">−</button>
          <span>{{ Math.round(previewZoom * 100) }}%</span>
          <button type="button" title="Vergrößern" @click="zoomPreview(1)">+</button>
        </div>
        <div ref="previewElement" class="typst-preview" :style="previewStyle" />
      </div>
      <div v-if="aboutOpen" class="about-backdrop" @pointerdown.self="aboutOpen = false">
        <div class="about-dialog" role="dialog" aria-label="Über Typst Editor">
          <h2>Typst Editor</h2>
          <dl>
            <dt>Version</dt>
            <dd>{{ aboutInfo.version }}</dd>
            <dt>Git-Commit</dt>
            <dd class="mono">{{ aboutInfo.commit }}</dd>
            <dt>Build</dt>
            <dd>{{ aboutInfo.buildTime }}</dd>
          </dl>
          <div class="about-actions">
            <button type="button" @click="aboutOpen = false">Schließen</button>
          </div>
        </div>
      </div>
      <div v-if="helpOpen" class="about-backdrop" @pointerdown.self="helpOpen = false">
        <div class="about-dialog help-dialog" role="dialog" aria-label="Kurzhilfe zu den Bausteinen">
          <h2>Bausteine für Arbeitsanweisungen</h2>
          <p>
            Über „Einfügen“ kommt ein Baustein unter den Absatz, in dem die Schreibmarke steht. Der
            markierte Platzhalter wird direkt überschrieben; Text steht immer zwischen eckigen
            Klammern.
          </p>
          <dl class="help-list">
            <template v-for="entry in BLOCK_HELP" :key="entry.name">
              <dt>{{ entry.name }}</dt>
              <dd>
                {{ entry.purpose }}
                <code>{{ entry.example }}</code>
              </dd>
            </template>
          </dl>
          <p>
            Logo, Farben und Kopf aller Dokumente legt die Vorlage im Space fest:
            <code>{{ TEMPLATE_PATH }}</code>
          </p>
          <div class="about-actions">
            <button type="button" @click="helpOpen = false">Schließen</button>
          </div>
        </div>
      </div>
      <div v-if="newDoc.open" class="about-backdrop" @pointerdown.self="newDoc.open = false">
        <form
          class="about-dialog new-dialog"
          role="dialog"
          aria-label="Neu aus Vorlage"
          @submit.prevent="createFromTemplate"
        >
          <h2>Neu aus Vorlage</h2>
          <label>
            Art
            <select v-model="newDoc.art" name="art">
              <option v-for="kind in DOCUMENT_KINDS" :key="kind.art">{{ kind.art }}</option>
            </select>
          </label>
          <label>
            Dokument-Nr.
            <input v-model="newDoc.nummer" name="nummer" type="text" />
          </label>
          <label>
            Titel
            <input v-model="newDoc.titel" name="titel" type="text" required />
          </label>
          <label>
            Erstellt von
            <input v-model="newDoc.erstellt" name="erstellt" type="text" />
          </label>
          <label>
            Ablage (Ordner im Space)
            <input v-model="newDoc.ordner" name="ordner" type="text" placeholder="/" />
          </label>
          <p v-if="newDocPath" class="new-dialog-path">
            Wird angelegt: <code>{{ newDocPath }}</code> mit dem Ordner <code>{{ IMAGE_FOLDER }}/</code>
            daneben.
          </p>
          <p v-if="newDoc.error" class="new-dialog-error">{{ newDoc.error }}</p>
          <div class="about-actions">
            <button type="button" @click="newDoc.open = false">Abbrechen</button>
            <button type="submit" :disabled="!newDocPath || newDoc.busy">Anlegen</button>
          </div>
        </form>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import {$typst, TypstSnippet} from '@myriaddreamin/typst.ts/contrib/snippet';
import {loadFonts} from '@myriaddreamin/typst.ts';
import {createTypstFontBuilder} from '@myriaddreamin/typst.ts/compiler';
import compilerWasmUrl from '@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?url';
import rendererWasmUrl from '@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm?url';
import {basicSetup} from 'codemirror';
import {EditorView, keymap} from '@codemirror/view';
import {EditorState, StateEffect, StateField, type Text} from '@codemirror/state';
import {indentWithTab, redo, undo} from '@codemirror/commands';
import {ensureSyntaxTree, LanguageSupport} from '@codemirror/language';
import {type Diagnostic, linter, lintGutter} from '@codemirror/lint';
import {typst_lezer, typstLezerLinter} from 'codemirror-lang-typst/lezer';
import type {Resource, SpaceResource} from '@opencloud-eu/web-client';
import {FontLibrary, SPACE_FONT_FOLDER, STARTUP_FONTS, unknownFontFamilies} from './fonts';
import {type FolderEntry, ocContext} from './ocContext';
import {
  downscaleImage,
  IMAGE_FOLDER,
  imageExtension,
  imageFolderPath,
  imageSnippet,
  isUnsupportedImage,
  needsSmallCopy,
  safeFileName,
  screenshotName,
  SMALL_COPY_SIDE,
  smallCopyName,
  type StripImage,
  stripImages,
  uniqueName,
  usesStepTemplate,
} from './images';
import {
  type CompilerDiagnostic,
  diagnosticPath,
  documentPath,
  parseRange,
  ProjectFiles,
  relativeTo,
  RequestRecorder,
  WRAPPER_PATH,
  wrapperSource,
} from './projectFiles';
import {
  type Block,
  BLOCK_HELP,
  BLOCKS,
  blockSnippet,
  DOCUMENT_KINDS,
  folderSlug,
  missingImport,
  newDocumentSource,
  PHOTO_STEP,
  TEMPLATE_PATH,
  TEMPLATE_STARTER,
} from './template';
import {computed, onBeforeUnmount, onMounted, reactive, ref, watch} from 'vue';

type ContentValue = string | ArrayBuffer | Uint8Array;

const props = withDefaults(
  defineProps<{
    currentContent: ContentValue;
    isReadOnly?: boolean;
    resource: Resource;
    space?: SpaceResource;
  }>(),
  {isReadOnly: false},
);

const emit = defineEmits<{
  (event: 'update:currentContent', value: string): void;
  (event: 'save'): void;
}>();

const aboutInfo = {
  version: __APP_VERSION__,
  commit: __APP_COMMIT__,
  buildTime: new Date(__APP_BUILD_TIME__).toLocaleString('de-DE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }),
};

const panesElement = ref<HTMLElement>();
const editorElement = ref<HTMLDivElement>();
const previewElement = ref<HTMLDivElement>();
const ready = ref(false);
const compiling = ref(false);
const compileFailed = ref(false);
const compileError = ref('');
// Font families the document asks for that are neither bundled nor in the space.
const missingFonts = ref<string[]>([]);
const saving = ref(false);
const exporting = ref(false);
const dirty = ref(false);
const aboutOpen = ref(false);
const previewZoom = ref(1);
const pdfNotice = ref('');
const editorPct = ref(50);
// Wiki reading mode: existing documents open as rendered page, empty (new)
// documents jump straight into the editor. Read-only always stays in view.
const viewMode = ref(
  props.isReadOnly || contentToString(props.currentContent).trim().length > 0,
);

let editorView: EditorView | undefined;
let previewContainer: HTMLDivElement | undefined;
let emitTimer = 0;
let compileTimer = 0;
let compileQueued = false;
let compileRunning = false;
let lastEmitted: string | undefined;
let destroyed = false;
let dividerPointer: number | null = null;
let projectFiles: ProjectFiles | undefined;
let filesDocPath = '';
let lastFocusRefresh = 0;
let templateTried = false;
// Loading a referenced file can reveal further references (an included
// chapter with its own images), and the compiler stops at the first file it
// cannot read: a document with 20 new photos needs 20 rounds. Every round
// loads at least one new file, the bound only guards against runaways.
const MAX_LOAD_ROUNDS = 100;

const statusText = computed(() => {
  if (!ready.value) return 'Typst wird geladen …';
  if (compiling.value) return 'Kompiliere …';
  if (compileFailed.value) return 'Kompilierfehler';
  if (exporting.value) return 'PDF wird erstellt …';
  if (pdfNotice.value) return pdfNotice.value;
  if (saving.value) return 'Speichern …';
  if (dirty.value) return 'Änderungen ausstehend';
  return '';
});

const fontWarningTitle =
  'Diese Schriften sind weder mitgeliefert noch im Space. Typst nimmt die nächste Schrift ' +
  `der Liste oder eine Ersatzschrift. Eigene Schriften (TTF, OTF) gehören nach ${SPACE_FONT_FOLDER}; ` +
  'der Dateiname beginnt mit dem Namen der Schrift, zum Beispiel FiraSans-Bold.ttf für „Fira Sans“.';

// In reading mode the page gets a fixed, centered column instead of filling
// the pane; the zoom control scales that column width.
const previewStyle = computed(() =>
  viewMode.value
    ? {width: `${Math.round(previewZoom.value * 850)}px`}
    : {width: `${previewZoom.value * 100}%`},
);

function toggleViewMode(): void {
  if (props.isReadOnly) return;
  viewMode.value = !viewMode.value;
}

watch(viewMode, (isViewing) => {
  if (isViewing) return;
  void refreshImages();
  // CodeMirror was mounted inside a v-show-hidden pane and needs a
  // re-measure once the pane becomes visible.
  window.requestAnimationFrame(() => {
    editorView?.requestMeasure();
    editorView?.focus();
  });
});

function contentToString(value: ContentValue | undefined): string {
  if (typeof value === 'string') return value;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  if (value instanceof ArrayBuffer) return new TextDecoder().decode(new Uint8Array(value));
  return '';
}

/**
 * The typst.ts pipeline is a shared singleton that survives component
 * remounts and even re-evaluations of this module (Module Federation can
 * load a fresh copy of the app chunk while the singleton lives on). The
 * configured marker therefore sits on the instance itself, and the calls
 * are guarded: use() throws "already prepare uses for instances" when a
 * previous copy already configured it.
 */
function configureTypst(): RequestRecorder {
  const instance = $typst as unknown as Record<string, unknown>;
  if (!instance.__typstEditorConfigured) {
    instance.__typstEditorConfigured = true;
    const recorder = new RequestRecorder();
    try {
      configureTypstOnce(recorder);
      instance.__typstEditorRecorder = recorder;
    } catch (configError) {
      console.warn('typst-editor: Typst-Singleton war bereits konfiguriert', configError);
    }
  }
  // Without a recorder (singleton configured by an older build in this page)
  // referenced files are simply not loaded.
  return (instance.__typstEditorRecorder as RequestRecorder | undefined) ?? new RequestRecorder();
}

// Gap between two pages of the preview, in document units (pt).
const PAGE_GAP = 14;

/**
 * typst.ts renders all pages into one SVG, directly below each other on a
 * single white sheet. Gives every page its own sheet and a gap in between,
 * so page breaks are visible in the preview and in reading mode.
 */
function separatePages(container: HTMLElement): void {
  const svg = container.querySelector('svg');
  const pages = [...(svg?.querySelectorAll<SVGGElement>(':scope > g.typst-page') ?? [])];
  if (!svg || !pages.length) return;
  let width = 0;
  let top = 0;
  for (const page of pages) {
    const pageWidth = Number(page.getAttribute('data-page-width'));
    const pageHeight = Number(page.getAttribute('data-page-height'));
    if (!(pageWidth > 0) || !(pageHeight > 0)) return;
    const left = Number(/translate\(\s*(-?[\d.]+)/.exec(page.getAttribute('transform') ?? '')?.[1] ?? 0);
    if (top > 0) top += PAGE_GAP;
    page.setAttribute('transform', `translate(${left}, ${top})`);
    const sheet = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    sheet.setAttribute('class', 'page-sheet');
    sheet.setAttribute('x', String(left));
    sheet.setAttribute('y', String(top));
    sheet.setAttribute('width', String(pageWidth));
    sheet.setAttribute('height', String(pageHeight));
    svg.insertBefore(sheet, page);
    width = Math.max(width, left + pageWidth);
    top += pageHeight;
  }
  svg.setAttribute('viewBox', `0 0 ${width} ${top}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(top));
}

function configureTypstOnce(recorder: RequestRecorder): void {
  // All assets are bundled and served same-origin: the instance CSP has no
  // CDN hosts in connect-src, so default remote font assets must stay off.
  $typst.use(TypstSnippet.disableDefaultFontAssets(), {
    key: 'access-model',
    forRoles: ['compiler'],
    // assets: false keeps loadFonts from appending the remote default font
    // assets (CDN), which the instance CSP would block anyway.
    provides: [
      loadFonts(
        STARTUP_FONTS,
        {assets: false},
      ),
    ],
  });
  // Records which files the compiler asks for (see projectFiles.ts).
  $typst.use(
    TypstSnippet.withAccessModel(
      recorder as unknown as Parameters<typeof TypstSnippet.withAccessModel>[0],
    ),
  );
  $typst.setCompilerInitOptions({getModule: () => compilerWasmUrl});
  $typst.setRendererInitOptions({getModule: () => rendererWasmUrl});
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__typst = $typst;
}

async function compileNow(): Promise<void> {
  if (destroyed || !editorView) return;
  if (compileRunning) {
    compileQueued = true;
    return;
  }
  compileRunning = true;
  compiling.value = true;
  try {
    const vector = await compileDocument();
    if (vector && !destroyed && previewContainer) {
      const svg = await $typst.svg({vectorData: vector});
      if (!destroyed && previewContainer) {
        previewContainer.innerHTML = svg ?? '';
        separatePages(previewContainer);
      }
    }
    ready.value = true;
  } catch (err) {
    compileFailed.value = true;
    compileError.value = formatCompileError(err);
    ready.value = true;
  } finally {
    compileRunning = false;
    compiling.value = false;
    if (compileQueued) {
      compileQueued = false;
      void compileNow();
    }
  }
}

/**
 * Compiles the open document with diagnostics. Files the compiler asks for
 * are loaded from OpenCloud and the compile repeats until nothing new
 * arrives. Returns the vector artifact for the preview (undefined on errors).
 */
async function compileDocument(): Promise<Uint8Array | undefined> {
  const source = editorView!.state.doc.toString();
  const docPath = documentPath(props.resource?.path);
  if (docPath !== filesDocPath) await resetProjectFiles(docPath);
  await $typst.addSource(WRAPPER_PATH, wrapperSource(docPath));
  await $typst.addSource(docPath, source);
  const compiler = await $typst.getCompiler();
  const readFile =
    ocContext.readFile && props.space
      ? (path: string) => ocContext.readFile!(props.space!, path)
      : undefined;
  let outcome: {result?: Uint8Array; diagnostics?: CompilerDiagnostic[]} = {};
  for (let round = 0; round < MAX_LOAD_ROUNDS; round++) {
    try {
      // world.compile also reports the warnings of a successful compile
      // (compiler.compile drops them); missing fonts are warnings.
      outcome = await compiler.runWithWorld({mainFilePath: WRAPPER_PATH}, async (world) => {
        const compiled = (await world.compile({diagnostics: 'full'})) as typeof outcome;
        if (compiled.diagnostics?.some(isError)) return compiled;
        const artifact = (await world.vector({diagnostics: 'full'})) as typeof outcome;
        return {result: artifact.result, diagnostics: artifact.diagnostics ?? compiled.diagnostics};
      });
    } catch (err) {
      outcome = {diagnostics: Array.isArray(err) ? (err as CompilerDiagnostic[]) : [{message: formatCompileError(err)}]};
    }
    const more = await projectFiles!.loadRequested(readFile, new Set([docPath, WRAPPER_PATH]));
    const fonts = await fontLibrary().provide(unknownFontFamilies(outcome.diagnostics ?? []), spaceFonts());
    if (destroyed) break;
    if (!more && !fonts && !(await restoreTemplate())) break;
  }
  missingFonts.value = unknownFontFamilies(outcome.diagnostics ?? []);
  showDiagnostics(outcome.diagnostics ?? [], docPath, source);
  return outcome.diagnostics?.some(isError) ? undefined : outcome.result;
}

/**
 * The font additions of the shared compiler (see fonts.ts); kept next to the
 * typst.ts singleton because it has to know what that compiler holds.
 */
function fontLibrary(): FontLibrary {
  const instance = $typst as unknown as Record<string, unknown>;
  instance.__typstEditorFonts ??= new FontLibrary(async (fonts) => {
    const builder = createTypstFontBuilder();
    await builder.init({getModule: () => compilerWasmUrl});
    for (const font of fonts) await builder.addFontData(font);
    const compiler = await $typst.getCompiler();
    await builder.build(async (resolver) => compiler.setFonts(resolver));
  });
  return instance.__typstEditorFonts as FontLibrary;
}

/** Access to the font folder of the open space. */
function spaceFonts(): Parameters<FontLibrary['provide']>[1] {
  const space = props.space;
  if (!space || !ocContext.listFolder || !ocContext.readFile) return undefined;
  return {
    key: String(space.id),
    listFolder: (path) => ocContext.listFolder!(space, path),
    readFile: (path) => ocContext.readFile!(space, path),
  };
}

async function resetProjectFiles(docPath: string): Promise<void> {
  projectFiles ??= new ProjectFiles(
    configureTypst(),
    (path, content) => $typst.mapShadow(path, content),
    (path) => $typst.unmapShadow(path),
  );
  await projectFiles.clear();
  fontLibrary().retry();
  templateTried = false;
  if (filesDocPath) {
    // Wiki navigation: drop the previous document of this instance.
    await $typst.unmapShadow(filesDocPath).catch((): void => undefined);
  } else {
    // The shared singleton outlives editor instances: files loaded for an
    // earlier document (maybe of another space) must not leak into this one.
    await $typst.resetShadow();
  }
  filesDocPath = docPath;
}

function isError(diagnostic: CompilerDiagnostic): boolean {
  return (diagnostic.severity ?? 'error').toLowerCase() === 'error';
}

function describeDiagnostic(diagnostic: CompilerDiagnostic, docPath: string): string {
  const path = diagnosticPath(diagnostic);
  const position = parseRange(diagnostic.range);
  const file = path ? relativeTo(docPath, path) : (diagnostic.package ?? '');
  const where = position ? `${file}:${position.startLine + 1}:${position.startColumn + 1}` : file;
  return where ? `${where}: ${diagnostic.message ?? ''}` : (diagnostic.message ?? '');
}

/**
 * Without a file system typst reports a missing file as "access denied" with
 * hints about --root. For the open document the referenced path is the
 * string at the diagnostic's range.
 */
function clarifyMissingFiles(
  diagnostics: CompilerDiagnostic[],
  docPath: string,
  source: string,
): CompilerDiagnostic[] {
  const lines = source.split('\n');
  return diagnostics.map((diagnostic) => {
    if (!/failed to load file \(access denied\)/.test(diagnostic.message ?? '')) return diagnostic;
    const position = parseRange(diagnostic.range);
    const literal =
      diagnosticPath(diagnostic) === docPath && position && position.startLine === position.endLine
        ? (lines[position.startLine] ?? '').slice(position.startColumn, position.endColumn)
        : '';
    const target = /^"(.*)"$/.exec(literal)?.[1];
    return {
      ...diagnostic,
      message: target
        ? `Datei nicht gefunden: ${target}`
        : 'Datei nicht gefunden oder nicht lesbar',
    };
  });
}

/** Error banner (all files) and inline markers (the open document). */
function showDiagnostics(rawDiagnostics: CompilerDiagnostic[], docPath: string, source: string): void {
  const diagnostics = clarifyMissingFiles(rawDiagnostics, docPath, source);
  const errors = diagnostics.filter(isError);
  compileFailed.value = errors.length > 0;
  compileError.value = errors
    .slice(0, 5)
    .map((diagnostic) => describeDiagnostic(diagnostic, docPath))
    .join('\n');
  if (!editorView || destroyed) return;
  // Positions refer to the compiled text; a newer edit compiles again anyway.
  if (editorView.state.doc.toString() !== source) return;
  const doc = editorView.state.doc;
  const markers = diagnostics.flatMap((diagnostic): Diagnostic[] => {
    if (diagnosticPath(diagnostic) !== docPath) return [];
    const position = parseRange(diagnostic.range);
    if (!position) return [];
    const from = offsetAt(doc, position.startLine, position.startColumn);
    const to = Math.max(from, offsetAt(doc, position.endLine, position.endColumn));
    return [
      {
        from,
        to,
        severity: isError(diagnostic) ? 'error' : 'warning',
        source: 'Typst',
        message: diagnostic.message ?? '',
      },
    ];
  });
  editorView.dispatch({effects: setCompilerMarkers.of(markers)});
}

function offsetAt(doc: Text, line: number, column: number): number {
  if (line >= doc.lines) return doc.length;
  const docLine = doc.line(line + 1);
  return Math.min(docLine.to, docLine.from + column);
}

// Compiler diagnostics of the open document, mapped through later edits and
// handed to CodeMirror's lint display.
const setCompilerMarkers = StateEffect.define<Diagnostic[]>();
const compilerMarkers = StateField.define<Diagnostic[]>({
  create: () => [],
  update(markers, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setCompilerMarkers)) return effect.value;
    }
    if (!transaction.docChanged || !markers.length) return markers;
    return markers.map((marker) => ({
      ...marker,
      from: transaction.changes.mapPos(marker.from),
      to: transaction.changes.mapPos(marker.to, 1),
    }));
  },
});

// Typst language support (highlighting, completion, folding, list keys)
// without the package's experimental syntax linter: the compiler reports
// syntax errors authoritatively.
function typstLanguage(): LanguageSupport {
  const support = typst_lezer();
  const extensions = (support.support as unknown[]).filter((ext) => ext !== typstLezerLinter);
  return new LanguageSupport(support.language, extensions as never);
}

/** Files changed elsewhere in OpenCloud while the user was away. */
async function onWindowFocus(): Promise<void> {
  if (destroyed || !projectFiles || !ocContext.readFile || !props.space) return;
  const now = Date.now();
  if (now - lastFocusRefresh < 3000) return;
  lastFocusRefresh = now;
  void refreshImages();
  const space = props.space;
  // A font put into the space meanwhile: look again on the next compile.
  if (missingFonts.value.length) {
    fontLibrary().retry();
    scheduleCompile();
  }
  if (await projectFiles.refresh((path) => ocContext.readFile!(space, path))) scheduleCompile();
}

function formatCompileError(err: unknown): string {
  if (Array.isArray(err)) {
    // typst.ts rejects with a diagnostics array.
    const lines = err
      .map((diag) => {
        const entry = diag as {message?: string; range?: string; severity?: string};
        const range = entry.range ? ` (${entry.range})` : '';
        return entry.message ? `${entry.message}${range}` : '';
      })
      .filter(Boolean);
    if (lines.length) return lines.slice(0, 5).join('\n');
  }
  if (err instanceof Error) return err.message;
  return String(err);
}

function scheduleCompile(): void {
  window.clearTimeout(compileTimer);
  compileTimer = window.setTimeout(() => {
    void compileNow();
  }, 500);
}

function scheduleEmit(): void {
  if (props.isReadOnly) return;
  dirty.value = true;
  window.clearTimeout(emitTimer);
  emitTimer = window.setTimeout(() => {
    emitContent();
  }, 800);
}

function emitContent(): void {
  if (!editorView || props.isReadOnly) return;
  const source = editorView.state.doc.toString();
  if (source === lastEmitted) {
    dirty.value = false;
    return;
  }
  lastEmitted = source;
  dirty.value = false;
  emit('update:currentContent', source);
}

function saveToOpenCloud(): void {
  if (props.isReadOnly) return;
  window.clearTimeout(emitTimer);
  emitContent();
  saving.value = true;
  emit('save');
  window.setTimeout(() => {
    saving.value = false;
  }, 800);
}

async function exportPdf(): Promise<void> {
  if (!editorView || exporting.value) return;
  exporting.value = true;
  try {
    await $typst.addSource(documentPath(props.resource?.path), editorView.state.doc.toString());
    const bytes = await $typst.pdf({mainFilePath: WRAPPER_PATH});
    if (!bytes) throw new Error('leere PDF-Ausgabe');
    // Exact-size ArrayBuffer: the WebDAV transport sends `view.buffer`.
    const content =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? (bytes.buffer as ArrayBuffer)
        : (bytes.slice().buffer as ArrayBuffer);
    const pdfName = (props.resource?.name ?? 'dokument.typ').replace(/\.typ$/i, '') + '.pdf';
    if (ocContext.savePdf && props.space) {
      // Write the PDF next to the .typ file in OpenCloud.
      const pdfPath = (props.resource?.path ?? `/${pdfName}`).replace(/\.typ$/i, '.pdf');
      await ocContext.savePdf(props.space, pdfPath, content);
      pdfNotice.value = `PDF gespeichert: ${pdfName}`;
    } else {
      // Outside the OpenCloud runtime: hand the PDF to the browser.
      const url = URL.createObjectURL(new Blob([content], {type: 'application/pdf'}));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = pdfName;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      pdfNotice.value = `PDF heruntergeladen: ${pdfName}`;
    }
    window.setTimeout(() => {
      pdfNotice.value = '';
    }, 4000);
  } catch (err) {
    compileFailed.value = true;
    compileError.value = `PDF-Export fehlgeschlagen: ${formatCompileError(err)}`;
  } finally {
    exporting.value = false;
  }
}

// --- Wiki navigation ---------------------------------------------------------

/**
 * Resolves a wiki link target from the rendered document against the
 * directory of the currently open .typ file. Accepts `seite`, `seite.typ`,
 * `./unter/seite.typ`, `../andere.typ` and space-absolute `/wiki/seite.typ`;
 * a missing .typ extension is appended. Returns null when the target
 * escapes the space root.
 */
function resolveWikiPath(currentPath: string, target: string): string | null {
  let path = (target.split('#')[0] ?? '').split('?')[0]?.trim() ?? '';
  if (!path) return null;
  if (!/\.typ$/i.test(path)) path += '.typ';
  const baseDir = currentPath.replace(/[^/]*$/, '');
  const combined = path.startsWith('/') ? path : baseDir + path;
  const parts: string[] = [];
  for (const segment of combined.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (!parts.length) return null;
      parts.pop();
      continue;
    }
    parts.push(segment);
  }
  return parts.length ? `/${parts.join('/')}` : null;
}

/** Flushes pending edits before another document replaces this one. */
function saveBeforeLeaving(): void {
  if (props.isReadOnly || !dirty.value) return;
  window.clearTimeout(emitTimer);
  emitContent();
  emit('save');
}

async function openWikiTarget(target: string): Promise<void> {
  const currentPath = props.resource?.path ?? '/';
  const resolved = resolveWikiPath(currentPath, target);
  if (!resolved || resolved === currentPath) return;
  if (!ocContext.openTyp || !props.space) {
    pdfNotice.value = 'Wiki-Navigation außerhalb von OpenCloud nicht verfügbar';
    window.setTimeout(() => (pdfNotice.value = ''), 4000);
    return;
  }
  saveBeforeLeaving();
  pdfNotice.value = `Öffne ${resolved.split('/').pop()} …`;
  try {
    await ocContext.openTyp(props.space, resolved);
    pdfNotice.value = '';
  } catch (err) {
    pdfNotice.value = `Navigation fehlgeschlagen: ${formatCompileError(err)}`;
    window.setTimeout(() => (pdfNotice.value = ''), 6000);
  }
}

function onPreviewClick(event: MouseEvent): void {
  const anchor = (event.target as Element | null)?.closest?.('a');
  if (!anchor) return;
  const href = anchor.getAttribute('href') ?? anchor.getAttribute('xlink:href') ?? '';
  // Absolute URLs (https:, mailto:, …) keep the typst default: new tab.
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return;
  event.preventDefault();
  event.stopPropagation();
  // In-document anchors (#label) have no wiki target.
  if (!href || href.startsWith('#')) return;
  void openWikiTarget(href);
}

// --- Image strip: photos and screenshots of the folder bilder/ ---------------

const SHRINK_SETTING = 'typst-editor.shrinkPhotos';
const COLLAPSED_SETTING = 'typst-editor.imageStripCollapsed';
// Fallback for changes the event stream does not report (or without one).
const IMAGE_POLL_MS = 30_000;

const imageEntries = ref<FolderEntry[]>([]);
// Bumped on every edit: the "used" marks follow the source.
const sourceRevision = ref(0);
const imageBusy = ref('');
const shrinkPhotos = ref(readShrinkSetting());
// Thumbnail URLs by path and file version.
const thumbnails = reactive<Record<string, string>>({});
const thumbnailsRequested = new Set<string>();
let imageFolderExists = false;
let imageListRun = 0;
let imagePollTimer = 0;
let imageEventTimer = 0;
let unsubscribeFileEvents: (() => void) | undefined;

const imageStripAvailable = computed(
  () => !props.isReadOnly && !!props.space && !!ocContext.listFolder,
);

const images = computed(() => {
  void sourceRevision.value;
  return stripImages(imageEntries.value, editorView?.state.doc.toString() ?? '');
});

function readShrinkSetting(): boolean {
  try {
    return window.localStorage.getItem(SHRINK_SETTING) !== '0';
  } catch {
    return true;
  }
}

watch(shrinkPhotos, (enabled) => {
  try {
    window.localStorage.setItem(SHRINK_SETTING, enabled ? '1' : '0');
  } catch {
    // Without storage the choice lasts for this session.
  }
});

// Collapsed, the strip keeps only its head line; paste and drop still work.
const stripCollapsed = ref(readCollapsedSetting());

function readCollapsedSetting(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSED_SETTING) === '1';
  } catch {
    return false;
  }
}

watch(stripCollapsed, (collapsed) => {
  try {
    window.localStorage.setItem(COLLAPSED_SETTING, collapsed ? '1' : '0');
  } catch {
    // Without storage the choice lasts for this session.
  }
});

function thumbnailKey(image: StripImage): string {
  return `${image.path}|${image.modified}|${image.size}`;
}

function imageTitle(image: StripImage): string {
  if (!image.supported) {
    return `${image.name}: Dieses Format (HEIC) liest Typst nicht. Bitte als JPEG speichern.`;
  }
  return `${image.name} einfügen${image.used ? ' (schon im Dokument verwendet)' : ''}`;
}

function showNotice(text: string, duration = 5000): void {
  pdfNotice.value = text;
  window.setTimeout(() => {
    if (pdfNotice.value === text) pdfNotice.value = '';
  }, duration);
}

/** Lists the image folder; a missing folder is an empty strip. */
async function refreshImages(): Promise<void> {
  const space = props.space;
  if (destroyed || !imageStripAvailable.value || !space || viewMode.value) return;
  const run = ++imageListRun;
  const folder = imageFolderPath(documentPath(props.resource?.path));
  let entries: FolderEntry[] = [];
  let exists = true;
  try {
    entries = await ocContext.listFolder!(space, folder);
  } catch {
    exists = false;
  }
  if (destroyed || run !== imageListRun) return;
  imageFolderExists = exists;
  imageEntries.value = entries;
  for (const image of stripImages(entries, '')) void loadThumbnail(image);
}

async function loadThumbnail(image: StripImage): Promise<void> {
  const key = thumbnailKey(image);
  if (!ocContext.loadThumbnail || !props.space || thumbnailsRequested.has(key)) return;
  thumbnailsRequested.add(key);
  try {
    const url = await ocContext.loadThumbnail(props.space, image.entry);
    if (url) thumbnails[key] = url;
  } catch {
    // The tile keeps its placeholder.
  }
}

function onFilesChanged(): void {
  window.clearTimeout(imageEventTimer);
  imageEventTimer = window.setTimeout(() => {
    void refreshImages();
  }, 1000);
}

type Snippet = {text: string; selectFrom: number; selectTo: number};

/**
 * Inserts a snippet on its own line and selects its placeholder. A building
 * block of the template goes below the top-level element the cursor is in
 * (a step never lands inside another step) and brings the template import
 * along when the document lacks it; a plain image stays at the cursor line.
 */
function insertOnOwnLine(snippet: Snippet, isBlock: boolean, at?: number): void {
  if (!editorView) return;
  const {state} = editorView;
  let line = state.doc.lineAt(at ?? state.selection.main.head);
  if (isBlock && line.text.trim()) {
    const tree = ensureSyntaxTree(state, state.doc.length, 500);
    let node = tree?.resolveInner(line.to, -1);
    while (node?.parent?.parent) node = node.parent;
    if (node?.parent && node.to > line.to) line = state.doc.lineAt(node.to);
  }
  const head = isBlock ? missingImport(state.doc.toString()) : '';
  const lead = line.text.trim() ? '\n\n' : '';
  const from = line.text.trim() ? line.to : line.from;
  const to = line.to;
  const start = head.length + from + lead.length;
  editorView.dispatch({
    changes: [
      {from: 0, insert: head},
      {from, to, insert: lead + snippet.text},
    ],
    selection: {anchor: start + snippet.selectFrom, head: start + snippet.selectTo},
    scrollIntoView: true,
  });
  editorView.focus();
}

function insertImageBlock(name: string, at?: number, forceStep = false): void {
  if (!editorView) return;
  const asStep = forceStep || usesStepTemplate(editorView.state.doc.toString());
  insertOnOwnLine(imageSnippet(name, asStep), asStep, at);
}

/**
 * Inserts an image of the strip. A large photo goes in as scaled-down copy
 * (`foto-klein.jpg` next to the untouched original), created on first use.
 * `data` saves the download when the original was just uploaded from here;
 * `forceStep` inserts a step even when the document has none yet.
 */
async function insertImage(
  image: StripImage,
  at?: number,
  data?: ArrayBuffer,
  forceStep = false,
): Promise<void> {
  const space = props.space;
  if (!editorView || props.isReadOnly || !space || imageBusy.value) return;
  if (!image.supported) {
    showNotice('HEIC-Fotos liest Typst nicht. Bitte als JPEG speichern.', 8000);
    return;
  }
  let name = image.name;
  if (shrinkPhotos.value && needsSmallCopy(image.name, image.size)) {
    const smallName = smallCopyName(image.name);
    if (imageEntries.value.some((entry) => entry.name === smallName)) {
      name = smallName;
    } else if (ocContext.readFile && ocContext.uploadFile) {
      imageBusy.value = 'Foto wird verkleinert …';
      try {
        const original = data ?? (await ocContext.readFile(space, image.path));
        const small = await downscaleImage(original, SMALL_COPY_SIDE);
        if (small) {
          const folder = imageFolderPath(documentPath(props.resource?.path));
          await ocContext.uploadFile(space, `${folder}/${smallName}`, small);
          name = smallName;
          void refreshImages();
        }
      } catch (err) {
        showNotice(`Verkleinern fehlgeschlagen, Original eingefügt: ${formatCompileError(err)}`, 8000);
      } finally {
        imageBusy.value = '';
      }
    }
  }
  if (destroyed) return;
  insertImageBlock(name, at, forceStep);
}

/** Stores a pasted or dropped image in bilder/ and inserts it. */
async function addImageFile(
  file: File,
  pasted: boolean,
  at?: number,
  forceStep = false,
): Promise<void> {
  const space = props.space;
  if (!space || !ocContext.uploadFile || imageBusy.value) return;
  const extension = imageExtension(file);
  if (!extension) {
    showNotice(
      isUnsupportedImage(file.name)
        ? 'HEIC-Fotos liest Typst nicht. Bitte als JPEG speichern.'
        : `Dieses Bildformat liest Typst nicht: ${file.name}`,
      8000,
    );
    return;
  }
  imageBusy.value = 'Bild wird hochgeladen …';
  let stored: StripImage | undefined;
  let data: ArrayBuffer | undefined;
  try {
    data = await file.arrayBuffer();
    const folder = imageFolderPath(documentPath(props.resource?.path));
    await refreshImages();
    if (!imageFolderExists) {
      // Fails when the folder appeared meanwhile; the upload decides.
      await ocContext.createFolder?.(space, folder).catch((): void => undefined);
    }
    // Clipboard images arrive as "image.png": give them a telling name.
    const wanted = pasted ? screenshotName(new Date(), extension) : safeFileName(file.name, extension);
    const name = uniqueName(wanted, new Set(imageEntries.value.map((entry) => entry.name)));
    const path = `${folder}/${name}`;
    await ocContext.uploadFile(space, path, data);
    const entry = {name, path, size: data.byteLength, modified: Date.now(), isFolder: false};
    stored = {...entry, used: false, supported: true, entry};
    void refreshImages();
  } catch (err) {
    showNotice(`Bild konnte nicht hochgeladen werden: ${formatCompileError(err)}`, 8000);
  } finally {
    imageBusy.value = '';
  }
  if (stored) await insertImage(stored, at, data, forceStep);
}

function imageFilesOf(transfer: DataTransfer | null): File[] {
  return [...(transfer?.files ?? [])].filter(
    (file) => file.type.startsWith('image/') || isUnsupportedImage(file.name),
  );
}

/** Ctrl+V with an image in the clipboard, or image files dropped on the source. */
function onEditorImages(event: ClipboardEvent | DragEvent, view: EditorView): boolean {
  if (props.isReadOnly || !props.space || !ocContext.uploadFile) return false;
  const isDrop = 'dataTransfer' in event;
  const files = imageFilesOf(isDrop ? event.dataTransfer : event.clipboardData);
  if (!files.length) return false;
  event.preventDefault();
  const at = isDrop
    ? (view.posAtCoords({x: event.clientX, y: event.clientY}) ?? undefined)
    : undefined;
  void (async () => {
    for (const file of files) await addImageFile(file, !isDrop, at);
  })();
  return true;
}

// --- Work instructions: template in the space, building blocks, new document --

const insertMenuOpen = ref(false);
const helpOpen = ref(false);
const photoInput = ref<HTMLInputElement>();

const canUploadImages = computed(() => !props.isReadOnly && !!props.space && !!ocContext.uploadFile);

/**
 * Writes the starting version of the template to its fixed place in the
 * space. An existing template is never overwritten (the upload fails then).
 */
async function ensureTemplate(): Promise<boolean> {
  const space = props.space;
  if (props.isReadOnly || !space || !ocContext.uploadFile) return false;
  const data = new TextEncoder().encode(TEMPLATE_STARTER);
  try {
    const folder = TEMPLATE_PATH.replace(/\/[^/]*$/, '');
    await ocContext.createFolder?.(space, folder).catch((): void => undefined);
    await ocContext.uploadFile(space, TEMPLATE_PATH, data.buffer as ArrayBuffer);
  } catch {
    return false;
  }
  await projectFiles?.provide(TEMPLATE_PATH, data);
  showNotice(`Vorlage angelegt: ${TEMPLATE_PATH}`);
  return true;
}

/** The open document needs the template and the space has none: create it, once per document. */
async function restoreTemplate(): Promise<boolean> {
  if (templateTried || !projectFiles?.isMissing(TEMPLATE_PATH)) return false;
  templateTried = true;
  return ensureTemplate();
}

function onInsertBlock(block: Block): void {
  insertMenuOpen.value = false;
  if (!editorView || props.isReadOnly) return;
  if (block.id === PHOTO_STEP) {
    // The picture is chosen (or taken with the camera) first, stored in
    // bilder/ and handed to the step as content.
    photoInput.value?.click();
    return;
  }
  insertOnOwnLine(blockSnippet(block), true);
}

function onPhotoPicked(): void {
  const input = photoInput.value;
  const file = input?.files?.[0];
  if (input) input.value = '';
  if (file) void addImageFile(file, false, undefined, true);
}

const newDoc = reactive({
  open: false,
  busy: false,
  error: '',
  art: DOCUMENT_KINDS[0]!.art,
  nummer: DOCUMENT_KINDS[0]!.prefix,
  titel: '',
  erstellt: '',
  ordner: '/',
});
// A document created from the template opens ready for writing.
let openForEditing = false;

const canCreateDocument = computed(
  () =>
    !props.isReadOnly &&
    !!props.space &&
    !!ocContext.uploadFile &&
    !!ocContext.createFolder &&
    !!ocContext.openTyp,
);

/** Space path of the document the dialog would create ("" while incomplete). */
const newDocPath = computed(() => {
  const slug = newDoc.titel.trim() ? folderSlug(newDoc) : '';
  const parts = newDoc.ordner.split('/').filter((part) => part.trim());
  if (!slug || parts.some((part) => part === '..' || part === '.')) return '';
  return `/${[...parts, slug, `${slug}.typ`].join('/')}`;
});

// The number starts with the prefix of the kind until the user wrote more.
watch(
  () => newDoc.art,
  (art) => {
    const prefixes = DOCUMENT_KINDS.map((kind) => kind.prefix);
    if (!newDoc.nummer.trim() || prefixes.includes(newDoc.nummer.trim())) {
      newDoc.nummer = DOCUMENT_KINDS.find((kind) => kind.art === art)?.prefix ?? '';
    }
  },
);

function openNewDocument(): void {
  // Instructions lie side by side: next to the folder of the open one,
  // otherwise next to the open document.
  const parts = documentPath(props.resource?.path).split('/').filter(Boolean);
  const stem = (parts.pop() ?? '').replace(/\.typ$/i, '');
  if (parts.at(-1) === stem) parts.pop();
  newDoc.ordner = `/${parts.join('/')}`;
  // The author is the logged-in user until something else was entered.
  if (!newDoc.erstellt.trim()) newDoc.erstellt = ocContext.userName?.() ?? '';
  newDoc.error = '';
  newDoc.open = true;
}

/** Creates the folder of the instruction with the document and `bilder/`, then opens it. */
async function createFromTemplate(): Promise<void> {
  const space = props.space;
  const path = newDocPath.value;
  if (!space || !path || newDoc.busy || !canCreateDocument.value) return;
  const folder = path.replace(/\/[^/]*$/, '');
  newDoc.busy = true;
  newDoc.error = '';
  try {
    try {
      await ocContext.readFile!(space, TEMPLATE_PATH);
    } catch {
      await ensureTemplate();
    }
    // Fails when the folder exists already; the upload decides.
    await ocContext.createFolder!(space, folder).catch((): void => undefined);
    const source = new TextEncoder().encode(newDocumentSource(newDoc, new Date()));
    try {
      await ocContext.uploadFile!(space, path, source.buffer as ArrayBuffer);
    } catch {
      newDoc.error = `${path} ließ sich nicht anlegen. Gibt es das Dokument schon, oder fehlt der Ordner der Ablage?`;
      return;
    }
    await ocContext.createFolder!(space, `${folder}/${IMAGE_FOLDER}`).catch((): void => undefined);
    saveBeforeLeaving();
    openForEditing = true;
    await ocContext.openTyp!(space, path);
    newDoc.open = false;
    newDoc.titel = '';
  } catch (err) {
    openForEditing = false;
    newDoc.error = `Anlegen fehlgeschlagen: ${formatCompileError(err)}`;
  } finally {
    newDoc.busy = false;
  }
}

// --- Editor helpers (typst.app-style formatting toolbar) --------------------

function wrapSelection(prefix: string, suffix = prefix): void {
  if (!editorView || props.isReadOnly) return;
  const {from, to} = editorView.state.selection.main;
  const selected = editorView.state.sliceDoc(from, to);
  editorView.dispatch({
    changes: {from, to, insert: `${prefix}${selected}${suffix}`},
    selection: {anchor: from + prefix.length, head: from + prefix.length + selected.length},
  });
  editorView.focus();
}

function insertSnippet(prefix: string, suffix: string): void {
  wrapSelection(prefix, suffix);
}

function insertLinePrefix(prefix: string): void {
  if (!editorView || props.isReadOnly) return;
  const {state} = editorView;
  const range = state.selection.main;
  const fromLine = state.doc.lineAt(range.from);
  const toLine = state.doc.lineAt(range.to);
  const changes = [];
  for (let lineNo = fromLine.number; lineNo <= toLine.number; lineNo++) {
    changes.push({from: state.doc.line(lineNo).from, insert: prefix});
  }
  editorView.dispatch({changes});
  editorView.focus();
}

function runUndo(): void {
  if (editorView) undo(editorView);
  editorView?.focus();
}

function runRedo(): void {
  if (editorView) redo(editorView);
  editorView?.focus();
}

// --- Preview zoom and pane divider ------------------------------------------

function zoomPreview(direction: number): void {
  const next = previewZoom.value * (direction > 0 ? 1.2 : 1 / 1.2);
  previewZoom.value = Math.min(3, Math.max(0.4, Math.round(next * 100) / 100));
}

function onDividerDown(event: PointerEvent): void {
  dividerPointer = event.pointerId;
  (event.target as HTMLElement).setPointerCapture(event.pointerId);
  event.preventDefault();
}

function onDividerMove(event: PointerEvent): void {
  if (dividerPointer !== event.pointerId || !panesElement.value) return;
  const rect = panesElement.value.getBoundingClientRect();
  const pct = ((event.clientX - rect.left) / rect.width) * 100;
  editorPct.value = Math.min(80, Math.max(20, pct));
}

function onDividerUp(event: PointerEvent): void {
  if (dividerPointer === event.pointerId) dividerPointer = null;
}

function setEditorContent(text: string): void {
  if (!editorView) return;
  const current = editorView.state.doc.toString();
  if (current === text) return;
  editorView.dispatch({
    changes: {from: 0, to: current.length, insert: text},
  });
}

// The wrapped component is reused when the wiki navigation swaps the route
// to another .typ file: the wrapper first updates the resource, then loads
// and passes the new content. The flag defers the mode reset to the moment
// the new content actually arrives.
let pendingDocSwitch = false;

watch(
  () => props.resource?.id ?? props.resource?.path,
  (id, previous) => {
    if (id !== previous) pendingDocSwitch = true;
  },
);

watch(
  () => props.currentContent,
  (value) => {
    if (value === undefined || value === null) return;
    const text = contentToString(value);
    if (pendingDocSwitch) {
      pendingDocSwitch = false;
      lastEmitted = text;
      dirty.value = false;
      setEditorContent(text);
      imageEntries.value = [];
      void refreshImages();
      // Wiki flow: existing pages open for reading, new (empty) pages for
      // writing - as does a document just created from the template, with
      // the cursor below its last heading.
      viewMode.value = props.isReadOnly || (text.trim().length > 0 && !openForEditing);
      if (openForEditing) editorView?.dispatch({selection: {anchor: text.length}});
      openForEditing = false;
      scheduleCompile();
      return;
    }
    // Ignore the echo of our own update:currentContent emissions.
    if (text === lastEmitted) return;
    lastEmitted = text;
    setEditorContent(text);
    scheduleCompile();
  },
);

onMounted(() => {
  configureTypst();
  window.addEventListener('focus', onWindowFocus);

  // The typst SVG output embeds global style rules (e.g. `svg { fill:
  // none; }`) that would apply to the whole OpenCloud document as inline
  // SVG - hiding every host icon, including the app's close button. A
  // shadow root keeps those styles contained.
  const host = previewElement.value!;
  const shadow = host.shadowRoot ?? host.attachShadow({mode: 'open'});
  shadow.innerHTML =
    '<style>' +
    ':host { display: block; }' +
    '.typst-doc-host svg { display: block; width: 100%; height: auto; }' +
    // One sheet per page (see separatePages).
    '.typst-doc-host .page-sheet { fill: #ffffff;' +
    ' filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.3)); }' +
    '</style>' +
    '<div class="typst-doc-host"></div>';
  previewContainer = shadow.querySelector('.typst-doc-host') as HTMLDivElement;
  // Wiki links: clicks on relative .typ targets navigate inside OpenCloud
  // instead of opening a new tab.
  previewContainer.addEventListener('click', onPreviewClick);

  const initial = contentToString(props.currentContent);
  lastEmitted = initial;
  editorView = new EditorView({
    parent: editorElement.value!,
    state: EditorState.create({
      doc: initial,
      extensions: [
        basicSetup,
        keymap.of([indentWithTab]),
        typstLanguage(),
        compilerMarkers,
        linter((view) => view.state.field(compilerMarkers), {
          delay: 0,
          needsRefresh: (update) =>
            update.transactions.some((tr) => tr.effects.some((e) => e.is(setCompilerMarkers))),
        }),
        lintGutter(),
        EditorState.readOnly.of(props.isReadOnly),
        EditorView.domEventHandlers({paste: onEditorImages, drop: onEditorImages}),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            sourceRevision.value++;
            scheduleCompile();
            scheduleEmit();
          }
        }),
        EditorView.theme({
          '&': {height: '100%', fontSize: '13px'},
          '.cm-scroller': {overflow: 'auto', fontFamily: "'DejaVu Sans Mono', monospace"},
        }),
      ],
    }),
  });

  sourceRevision.value++;
  void refreshImages();
  imagePollTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void refreshImages();
  }, IMAGE_POLL_MS);
  try {
    unsubscribeFileEvents = ocContext.onFilesChanged?.(onFilesChanged);
  } catch {
    // Without the event stream the poll and the window focus remain.
  }

  void compileNow();
});

onBeforeUnmount(() => {
  destroyed = true;
  window.removeEventListener('focus', onWindowFocus);
  previewContainer?.removeEventListener('click', onPreviewClick);
  previewContainer = undefined;
  window.clearTimeout(emitTimer);
  window.clearTimeout(compileTimer);
  window.clearTimeout(imageEventTimer);
  window.clearInterval(imagePollTimer);
  unsubscribeFileEvents?.();
  editorView?.destroy();
  editorView = undefined;
});
</script>

<style scoped>
.typst-editor {
  --toolbar-bg: #f9f9fa;
  --toolbar-border: #b6b6b8;
  --toolbar-text: #2a2a2e;
  --toolbar-muted: #6f6f77;
  --button-hover: #dddedf;
  --field-bg: #ffffff;
  --field-border: #8f8f9d;
  --accent: #239dad;
  --body-bg: #d4d4d7;
  --error-bg: #fdecea;
  --error-border: #f2b8b5;
  --error-text: #8c1d18;

  color-scheme: light;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--body-bg);
  font-family: system-ui, sans-serif;
}

@media (prefers-color-scheme: dark) {
  .typst-editor {
    --toolbar-bg: #38383d;
    --toolbar-border: #0c0c0d;
    --toolbar-text: #f9f9fa;
    --toolbar-muted: #b1b1b9;
    --button-hover: #4a4a4f;
    --field-bg: #2a2a2e;
    --field-border: #8f8f9d;
    --body-bg: #2a2a2e;
    color-scheme: dark;
  }
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  min-height: 40px;
  padding: 4px 10px;
  background: var(--toolbar-bg);
  border-bottom: 1px solid var(--toolbar-border);
  color: var(--toolbar-text);
  font-size: 13px;
}

.app-label {
  font-weight: 600;
  color: var(--accent);
}

.toolbar-group {
  display: flex;
  align-items: center;
  gap: 2px;
}

.tb-btn {
  display: grid;
  place-items: center;
  min-width: 28px;
  height: 28px;
  padding: 0 4px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--toolbar-text);
  font-size: 14px;
  cursor: pointer;
}

.tb-btn:hover:enabled {
  background: var(--button-hover);
}

.tb-btn.bold {
  font-weight: 700;
}

.tb-btn.italic {
  font-style: italic;
}

.tb-btn.mono {
  font-family: ui-monospace, monospace;
  font-size: 12px;
}

.insert-group {
  position: relative;
}

.menu-backdrop {
  position: fixed;
  inset: 0;
  z-index: 39;
}

.insert-menu {
  position: absolute;
  top: 100%;
  left: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  min-width: 200px;
  margin-top: 4px;
  padding: 4px;
  border: 1px solid var(--toolbar-border);
  border-radius: 6px;
  background: var(--toolbar-bg);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
}

.insert-menu button {
  padding: 5px 10px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--toolbar-text);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.insert-menu button:hover:enabled {
  background: var(--button-hover);
}

.insert-menu button:disabled {
  opacity: 0.4;
  cursor: default;
}

.separator {
  width: 1px;
  height: 20px;
  background: var(--toolbar-border);
}

.spacer {
  flex: 1;
}

.status-hint {
  color: var(--toolbar-muted);
  font-size: 12px;
  white-space: nowrap;
}

.status-hint.error {
  color: #c50042;
}

.tb-btn-text {
  padding: 4px 12px;
  border: 1px solid var(--field-border);
  border-radius: 4px;
  background: var(--field-bg);
  color: var(--toolbar-text);
  font-size: 13px;
  cursor: pointer;
}

.tb-btn-text:hover:enabled {
  background: var(--button-hover);
}

.tb-btn-text:disabled {
  opacity: 0.4;
  cursor: default;
}

.panes {
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
}

.editor-pane {
  display: flex;
  flex-direction: column;
  flex: 0 0 50%;
  min-width: 0;
  overflow: hidden;
  background: var(--field-bg);
}

.editor-host {
  flex: 1 1 auto;
  min-height: 0;
}

.image-strip {
  flex: 0 0 auto;
  border-top: 1px solid var(--toolbar-border);
  background: var(--toolbar-bg);
  color: var(--toolbar-text);
  font-size: 12px;
}

.image-strip-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
}

.image-strip-folder {
  color: var(--toolbar-muted);
  font-family: ui-monospace, monospace;
}

.image-strip-count {
  color: var(--toolbar-muted);
}

.image-strip-option {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  white-space: nowrap;
}

.image-strip-list {
  display: flex;
  gap: 6px;
  padding: 2px 8px 6px;
  overflow-x: auto;
}

.image-strip-empty {
  margin: 0;
  padding: 2px 8px 8px;
  color: var(--toolbar-muted);
}

.image-tile {
  position: relative;
  display: flex;
  flex: 0 0 96px;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  width: 96px;
  padding: 3px;
  border: 1px solid var(--toolbar-border);
  border-radius: 4px;
  background: var(--field-bg);
  color: inherit;
  font-size: 11px;
  cursor: pointer;
}

.image-tile:hover {
  border-color: var(--accent);
}

.image-tile.used {
  border-color: var(--accent);
}

.image-tile.unsupported {
  opacity: 0.55;
}

.image-tile img,
.image-tile-blank {
  display: grid;
  place-items: center;
  width: 88px;
  height: 60px;
  object-fit: contain;
  font-size: 22px;
}

.image-tile-name {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.image-tile-badge {
  position: absolute;
  top: 2px;
  right: 2px;
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--accent);
  color: #ffffff;
  font-size: 11px;
}

.image-tile-badge.warn {
  background: #c50042;
}

.editor-host :deep(.cm-editor) {
  height: 100%;
}

.pane-divider {
  flex: 0 0 5px;
  cursor: col-resize;
  background: var(--toolbar-border);
  touch-action: none;
}

.pane-divider:hover {
  background: var(--accent);
}

.preview-pane {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  overflow: auto;
  background: var(--body-bg);
}

.boot-hint {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  max-width: 340px;
  margin: 15vh auto 0;
  padding: 16px;
  border: 1px solid var(--toolbar-border);
  border-radius: 8px;
  background: var(--toolbar-bg);
  color: var(--toolbar-muted);
  font-size: 13px;
  text-align: center;
}

.boot-hint strong {
  color: var(--toolbar-text);
}

.boot-spinner {
  width: 22px;
  height: 22px;
  border: 3px solid var(--toolbar-border);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: typst-spin 0.9s linear infinite;
}

@keyframes typst-spin {
  to {
    transform: rotate(360deg);
  }
}

.preview-zoom {
  position: sticky;
  top: 8px;
  z-index: 6;
  display: flex;
  align-items: center;
  gap: 4px;
  width: fit-content;
  margin-left: auto;
  margin-right: 12px;
  padding: 2px 6px;
  border: 1px solid var(--toolbar-border);
  border-radius: 6px;
  background: var(--toolbar-bg);
  color: var(--toolbar-text);
  font-size: 12px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15);
}

.preview-zoom button {
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font-size: 14px;
  cursor: pointer;
}

.preview-zoom button:hover {
  background: var(--button-hover);
}

.typst-preview {
  min-width: 100%;
  padding: 0 16px 16px;
  box-sizing: border-box;
}

.preview-pane.reading .typst-preview {
  min-width: 0;
  max-width: 100%;
  margin: 0 auto;
  padding-top: 16px;
}

.error-banner {
  position: sticky;
  top: 8px;
  z-index: 5;
  margin: 8px 16px 0;
  padding: 8px 12px;
  border: 1px solid var(--error-border);
  border-radius: 6px;
  background: var(--error-bg);
  color: var(--error-text);
  font-family: 'DejaVu Sans Mono', monospace;
  font-size: 12px;
  white-space: pre-wrap;
}

.about-backdrop {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  background: rgba(0, 0, 0, 0.25);
}

.about-dialog {
  margin-top: 12vh;
  width: min(360px, 90%);
  padding: 14px 16px;
  border: 1px solid var(--toolbar-border);
  border-radius: 8px;
  background: var(--toolbar-bg);
  color: var(--toolbar-text);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
  font-size: 13px;
}

.about-dialog h2 {
  margin: 0 0 10px;
  font-size: 15px;
}

.about-dialog dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 5px 16px;
  margin: 0;
}

.about-dialog dt {
  color: var(--toolbar-muted);
}

.about-dialog dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.about-dialog .mono {
  font-family: ui-monospace, monospace;
  user-select: all;
}

.about-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}

.about-actions button:disabled {
  opacity: 0.4;
  cursor: default;
}

.about-dialog code {
  font-family: ui-monospace, monospace;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.help-dialog {
  width: min(640px, 92%);
  max-height: 76vh;
  margin-top: 6vh;
  overflow-y: auto;
}

.help-dialog p {
  margin: 0 0 10px;
}

.help-dialog .help-list {
  margin-bottom: 10px;
}

.help-dialog .help-list dt {
  color: var(--toolbar-text);
  font-weight: 600;
}

.help-dialog .help-list code {
  display: block;
  margin-top: 2px;
  color: var(--toolbar-muted);
}

.new-dialog {
  width: min(420px, 92%);
}

.new-dialog label {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 8px;
  color: var(--toolbar-muted);
  font-size: 12px;
}

.new-dialog input,
.new-dialog select {
  padding: 4px 6px;
  border: 1px solid var(--field-border);
  border-radius: 4px;
  background: var(--field-bg);
  color: var(--toolbar-text);
  font-size: 13px;
}

.new-dialog p {
  margin: 0 0 8px;
  font-size: 12px;
}

.new-dialog-error {
  color: #c50042;
}

.about-actions button {
  padding: 4px 12px;
  border: 1px solid var(--field-border);
  border-radius: 4px;
  background: var(--field-bg);
  color: var(--toolbar-text);
  font-size: 13px;
  cursor: pointer;
}

.about-actions button:hover {
  background: var(--button-hover);
}
</style>
