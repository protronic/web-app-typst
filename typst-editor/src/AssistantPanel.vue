<template>
  <aside class="ai-panel" aria-label="Assistent">
    <div class="ai-head">
      <strong>Assistent</strong>
      <label class="ai-target">
        Ziel
        <select v-model="target" data-ai="target" :disabled="busy">
          <option v-for="id in targets" :key="id" :value="id">{{ targetInfo(id).label }}</option>
        </select>
      </label>
      <button type="button" class="ai-icon" title="Assistent schließen" aria-label="Assistent schließen" @click="emit('close')">
        <ToolbarIcon name="close" />
      </button>
    </div>
    <p class="ai-muted" data-ai="place">{{ targetInfo(target).place }}</p>
    <label class="ai-target">
      Dokumentart
      <select
        v-model="documentKind"
        data-ai="kind"
        :disabled="busy"
        title="Gibt die Gepflogenheiten dieser Dokumentart als Kontext mit"
      >
        <option v-for="entry in DOCUMENT_CONTEXTS" :key="entry.id" :value="entry.id">{{ entry.label }}</option>
      </select>
    </label>

    <textarea
      v-model="prompt"
      class="ai-field"
      data-ai="prompt"
      rows="3"
      aria-label="Anweisung oder Beschreibung"
      placeholder="Anweisung oder Beschreibung, zum Beispiel: Tabelle mit Schraube, Drehmoment und Werkzeug"
    />
    <button type="button" class="ai-btn primary" data-action="frei" :disabled="busy || !prompt.trim()" @click="prepare()">
      Anfrage prüfen …
    </button>

    <div v-for="group in actionGroups" :key="group.title" class="ai-group" role="group" :aria-label="group.title">
      <h3>{{ group.title }}</h3>
      <button
        v-for="action in group.actions"
        :key="action.id"
        type="button"
        class="ai-btn"
        :data-action="action.id"
        :title="action.instruction"
        :disabled="busy"
        @click="prepare(action)"
      >
        {{ action.label }}
      </button>
    </div>
    <p class="ai-muted">
      Die Aktionen gelten für die Auswahl, sonst für den Abschnitt an der Schreibmarke. Jede Anfrage wird vor dem
      Senden gezeigt. Ohne „Senden“ verlässt nichts den Browser, außer über die Knöpfe im Prüfdialog, die es
      ausdrücklich sagen („Genau zählen“, „Text auslesen“).
    </p>

    <section v-if="run" class="ai-answer" data-ai="running" aria-label="Antwort">
      <div class="ai-row">
        <span class="ai-spinner" aria-hidden="true" />
        <strong>Antwort von {{ targetInfo(run.target).label }} läuft …</strong>
        <button type="button" class="ai-btn" data-ai="abort" @click="abortRun">Abbrechen</button>
      </div>
      <p v-if="run.searches.length" class="ai-muted" data-ai="searching">
        Sucht im Internet<template v-if="run.searches.at(-1)">: {{ run.searches.at(-1) }}</template>
      </p>
      <pre class="ai-stream" data-ai="stream" aria-live="polite">{{ run.text }}</pre>
    </section>

    <section v-else-if="result" class="ai-answer" data-ai="result" aria-label="Antwort">
      <p v-if="result.stopWarning" class="ai-warning" data-ai="stop-warning" role="alert">{{ result.stopWarning }}</p>
      <p v-if="result.note" class="ai-note" data-ai="note">{{ result.note }}</p>
      <div v-if="result.sources.length" class="ai-sources" data-ai="sources">
        Quellen der Recherche:
        <ul>
          <li v-for="source in result.sources" :key="source.url">
            <a :href="source.url" target="_blank" rel="noopener noreferrer">{{ source.title }}</a>
          </li>
        </ul>
      </div>
      <template v-if="result.proposal !== undefined">
        <p v-if="result.checking" class="ai-muted">Der Vorschlag wird geprüft …</p>
        <div v-else-if="result.compileErrors.length" class="ai-warning" data-ai="compile-warning" role="alert">
          Mit diesem Vorschlag kompiliert das Dokument nicht:
          <ul>
            <li v-for="line in result.compileErrors" :key="line">{{ line }}</li>
          </ul>
        </div>
        <div class="ai-diff" data-ai="diff">
          <div>
            <h4>Vorher</h4>
            <pre data-ai="before"><span
              v-for="(line, index) in beforeLines"
              :key="index"
              :class="line.type"
            >{{ line.text + '\n' }}</span><span v-if="!beforeLines.length" class="ai-muted">(leer: wird an der Schreibmarke eingefügt)</span></pre>
          </div>
          <div>
            <h4>Nachher</h4>
            <textarea
              v-if="result.editing"
              v-model="result.proposal"
              class="ai-field mono"
              data-ai="proposal-edit"
              aria-label="Vorschlag bearbeiten"
              rows="10"
            />
            <pre v-else data-ai="after"><span
              v-for="(line, index) in afterLines"
              :key="index"
              :class="line.type"
            >{{ line.text + '\n' }}</span></pre>
          </div>
        </div>
        <div class="ai-row">
          <button type="button" class="ai-btn primary" data-ai="apply" :disabled="result.checking" @click="applyProposal">
            Übernehmen
          </button>
          <button type="button" class="ai-btn" data-ai="edit" @click="toggleEdit">
            {{ result.editing ? 'Fertig' : 'Bearbeiten' }}
          </button>
          <button type="button" class="ai-btn" data-ai="refine" @click="refine">Nachbessern …</button>
          <button type="button" class="ai-btn" data-ai="discard" @click="discard">Verwerfen</button>
        </div>
      </template>
      <div v-else class="ai-row">
        <button type="button" class="ai-btn" data-ai="discard" @click="discard">Schließen</button>
      </div>
    </section>

    <p v-if="notice" class="ai-notice" :class="{error: noticeIsError}" data-ai="notice" role="status">{{ notice }}</p>

    <details class="ai-log" data-ai="log">
      <summary>Protokoll dieser Sitzung ({{ log.length }})</summary>
      <p class="ai-muted">Alles, was der Assistent gesendet hat. Die Liste bleibt im Browser und endet mit dem Schließen des Editors.</p>
      <details v-for="entry in log" :key="entry.id" class="ai-log-entry" data-ai="log-entry">
        <summary>
          {{ entry.time }} · {{ targetInfo(entry.target).label }} · {{ entry.kind }}
          <span v-if="entry.outcome"> · {{ entry.outcome }}</span>
        </summary>
        <pre>{{ entry.text }}</pre>
      </details>
    </details>

    <div v-if="draft" class="ai-backdrop" @pointerdown.self="cancelDraft" @keydown.esc="cancelDraft">
      <form class="ai-dialog" role="dialog" aria-label="Anfrage prüfen" data-ai="review" @submit.prevent="send">
        <h2>Anfrage prüfen</h2>
        <label>
          Ziel
          <select v-model="draft.target" data-ai="review-target">
            <option v-for="id in targets" :key="id" :value="id">{{ targetInfo(id).label }}</option>
          </select>
        </label>
        <p class="ai-place" data-ai="review-place">{{ targetInfo(draft.target).place }}</p>
        <label v-if="searchAvailable && draft.target === SEARCH_TARGET" class="ai-check ai-search">
          <input v-model="draft.search" type="checkbox" data-ai="search" />
          <span>
            Im Internet recherchieren. Mistral sucht dann mit Begriffen aus der Anfrage im Internet und nennt seine
            Quellen; die Suche berechnet Mistral zusätzlich.
          </span>
        </label>

        <label>
          Anweisung
          <textarea ref="instructionField" v-model="draft.instruction" class="ai-field" data-ai="instruction" rows="4" />
        </label>

        <label>
          Dokumentart (Kontext, der mitgeht)
          <select :value="draft.documentKind" data-ai="review-kind" @change="setKind(($event.target as HTMLSelectElement).value)">
            <option v-for="entry in DOCUMENT_CONTEXTS" :key="entry.id" :value="entry.id">{{ entry.label }}</option>
          </select>
          <textarea
            v-if="draft.documentKind"
            v-model="draft.context"
            class="ai-field"
            data-ai="context"
            aria-label="Kontext zur Dokumentart"
            rows="4"
          />
        </label>

        <fieldset>
          <legend>Ausschnitt des Dokuments, der mitgeht</legend>
          <label v-for="scope in SCOPES" :key="scope" class="ai-check">
            <input
              type="radio"
              name="ai-scope"
              :value="scope"
              :checked="draft.scope === scope"
              :disabled="scope === 'selection' && draft.selection.from === draft.selection.to"
              @change="setScope(scope)"
            />
            {{ SCOPE_LABELS[scope] }}
          </label>
          <textarea
            v-if="draft.scope !== 'none'"
            v-model="draft.excerpt"
            class="ai-field mono"
            data-ai="excerpt"
            aria-label="Ausschnitt"
            rows="8"
          />
          <p class="ai-muted">
            {{
              draft.scope === 'none'
                ? 'Der Vorschlag wird an der Schreibmarke eingefügt.'
                : 'Der Vorschlag ersetzt diesen Teil des Dokuments. Hier Gestrichenes geht nicht mit, bleibt im Dokument aber nur erhalten, wenn es im Vorschlag wieder steht.'
            }}
          </p>
        </fieldset>

        <label v-if="draft.previous !== undefined">
          Bisheriger Vorschlag
          <textarea v-model="draft.previous" class="ai-field mono" data-ai="previous" rows="5" />
        </label>

        <fieldset v-if="draft.diagnostics.length" data-ai="diagnostics">
          <legend>Meldungen des Compilers</legend>
          <label v-for="(entry, index) in draft.diagnostics" :key="index" class="ai-check">
            <input v-model="entry.include" type="checkbox" />
            <span>{{ entry.text }}</span>
          </label>
        </fieldset>

        <fieldset v-if="draft.images.length" data-ai="images">
          <legend>Bilder des Ausschnitts</legend>
          <label v-for="image in draft.images" :key="image.path" class="ai-check">
            <input v-model="image.include" type="checkbox" :disabled="image.loading" @change="loadImage(image)" />
            <span>
              {{ image.path }}
              <template v-if="image.loading"> (wird gelesen …)</template>
              <template v-else-if="image.error"> ({{ image.error }})</template>
              <template v-else-if="image.loaded"> ({{ Math.round(image.loaded.bytes / 1024) }} kB)</template>
            </span>
          </label>
          <p class="ai-muted">Bilder gehen nur mit, wenn sie hier angekreuzt sind.</p>
        </fieldset>

        <fieldset v-if="pickFile" data-ai="files">
          <legend>Dateien aus OpenCloud als Kontext</legend>
          <div v-for="(file, index) in draft.files" :key="index" class="ai-file" data-ai="file">
            <label class="ai-check">
              <input v-model="file.include" type="checkbox" :disabled="file.loading || !!file.error" />
              <span>
                {{ file.path || file.name }}
                <template v-if="file.loading"> (wird gelesen …)</template>
                <template v-else-if="file.error"> ({{ file.error }})</template>
                <template v-else-if="file.read">
                  (Text ausgelesen, {{ file.read.pages }} {{ file.read.pages === 1 ? 'Seite' : 'Seiten' }}<template
                    v-if="file.read.images.length"
                    >, {{ file.read.images.length }} {{ file.read.images.length === 1 ? 'Bild' : 'Bilder'
                    }}{{ file.read.saved ? ' in bilder/' : '' }}</template
                  >)
                </template>
                <template v-else-if="file.loaded"> ({{ FILE_KINDS[file.kind] }}, {{ Math.max(1, Math.round(file.loaded.bytes / 1024)) }} kB)</template>
              </span>
            </label>
            <div v-if="canRead(file) || file.read" class="ai-row">
              <button
                v-if="canRead(file)"
                type="button"
                class="ai-btn"
                data-ai="read-file"
                title="Mistrals Dokumentendienst liest Text, Tabellen und Bilder aus der Datei; danach geht der Text mit statt der Datei"
                :disabled="file.reading"
                @click="readFile(file)"
              >
                {{ file.reading ? 'Wird ausgelesen …' : 'Text auslesen (sendet die Datei an Mistral)' }}
              </button>
              <button
                v-if="file.read && file.read.images.length && !file.read.saved && saveImage"
                type="button"
                class="ai-btn"
                data-ai="save-images"
                title="Legt die Bilder der Datei in den Ordner bilder/ neben dem Dokument und trägt ihre Namen in den Text ein"
                :disabled="file.reading"
                @click="saveImages(file)"
              >
                {{ file.read.images.length === 1 ? 'Bild' : `${file.read.images.length} Bilder` }} nach bilder/ legen
              </button>
              <button v-if="file.read" type="button" class="ai-link" data-ai="unread-file" @click="unreadFile(file)">
                Wieder als Anhang senden
              </button>
            </div>
            <textarea
              v-if="(file.kind === 'text' || file.kind === 'office' || file.read) && file.include && !file.loading && !file.error"
              v-model="file.text"
              class="ai-field mono"
              data-ai="file-text"
              :aria-label="`Inhalt von ${file.name}`"
              rows="6"
            />
          </div>
          <label v-if="draft.files.length" class="ai-file-mode">
            Umgang mit den Dateien
            <select
              :value="draft.fileMode"
              data-ai="file-mode"
              title="Gibt vor, wie der Inhalt der Dateien übernommen wird"
              @change="setFileMode(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="mode in FILE_MODES" :key="mode.id" :value="mode.id">{{ mode.label }}</option>
            </select>
            <textarea
              v-if="draft.fileMode"
              v-model="draft.fileModeText"
              class="ai-field"
              data-ai="file-mode-text"
              aria-label="Vorgabe für die mitgesendeten Dateien"
              rows="3"
            />
          </label>
          <button type="button" class="ai-btn" data-ai="add-file" @click="addFile">Datei aus OpenCloud hinzufügen …</button>
          <p class="ai-muted">
            Öffnet den Dateidialog von OpenCloud. Die gewählte Datei wird in den Browser gelesen und geht nur angekreuzt
            und erst mit „Senden“ mit: Text im Wortlaut (änderbar), Word- und OpenDocument-Dateien (docx, odt) mit ihrem
            Text ohne Bilder und Formatierung, Bilder und PDF als Anhang. PDF versteht nicht jedes Ziel.
            <template v-if="documentService">
              „Text auslesen“ schickt ein PDF oder einen Scan sofort an Mistrals Dokumentendienst (EU), nicht erst mit
              „Senden“, und holt den Text mit Überschriften und Tabellen; danach geht dieser Text mit, bei jedem Ziel.
            </template>
          </p>
        </fieldset>

        <details>
          <summary>Systemvorgabe (Typst-Kurzreferenz und Regeln, nicht änderbar)</summary>
          <textarea class="ai-field mono" data-ai="system" readonly rows="10" :value="SYSTEM_PROMPT" />
        </details>
        <details>
          <summary>Die Anfrage, wie sie gesendet wird</summary>
          <pre class="ai-raw" data-ai="request">{{ draftText }}</pre>
        </details>

        <p class="ai-size" data-ai="size">
          Umfang: {{ draftSize.toLocaleString('de-DE') }} Zeichen Text<template v-if="draftAttachments">
            und {{ draftAttachments }}</template>,
          <template v-if="tokenCount !== null">{{ tokenCount.toLocaleString('de-DE') }} Tokens (vom Gateway gezählt)</template>
          <template v-else>
            etwa {{ estimateTokens(draftSize).toLocaleString('de-DE') }} Tokens
            {{ draftAttachments ? 'für den Text (geschätzt, ohne die Anhänge: Bilder zählt ein Ziel nach Größe, PDF nach Seiten)' : '(geschätzt)' }}</template>.
          Die Antwort ist auf {{ MAX_TOKENS.toLocaleString('de-DE') }} Tokens begrenzt.
          <button
            v-if="!searching"
            type="button"
            class="ai-link"
            data-ai="count"
            title="Sendet den gezeigten Inhalt zum Zählen an das Gateway (steht danach im Protokoll)"
            :disabled="counting || !canSend"
            @click="count"
          >
            Genau zählen (sendet den Inhalt an das Gateway)
          </button>
        </p>
        <ul v-if="draftHints.length" class="ai-warning" data-ai="hints">
          <li v-for="hint in draftHints" :key="hint">{{ hint }}</li>
        </ul>
        <p v-if="draft.error" class="ai-warning" role="alert">{{ draft.error }}</p>

        <div class="ai-row end">
          <button type="button" class="ai-btn" data-ai="cancel" @click="cancelDraft">Abbrechen</button>
          <button type="submit" class="ai-btn primary" data-ai="send" :disabled="!canSend">Senden</button>
        </div>
      </form>
    </div>
  </aside>
</template>

<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, reactive, ref, watch} from 'vue';
import ToolbarIcon from './ToolbarIcon.vue';
import {
  ACTION_GROUPS,
  type AssistantImage,
  CONTEXT_FILE_TYPES,
  contextFileKind,
  decodeText,
  type AssistantRequest,
  buildRequest,
  DOCUMENT_MODEL,
  countTokens,
  describeError,
  describeStop,
  diffLines,
  DOCUMENT_CONTEXTS,
  estimateTokens,
  extractProposal,
  FILE_MODES,
  findHints,
  imageMediaType,
  imagesIn,
  MAX_TOKENS,
  type QuickAction,
  type RequestParts,
  requestAttachments,
  requestSize,
  requestText,
  type RunningRequest,
  type Scope,
  SCOPE_LABELS,
  type Source,
  sectionRange,
  sendRequest,
  SYSTEM_PROMPT,
  targetInfo,
  toBase64,
} from './assistant';
import {describeDocumentError, type DocumentImage, documentRequest, readDocument} from './documentService';
import {buildSearchRequest, describeSearchError, SEARCH_TARGET, searchRequestBody, sendSearchRequest} from './webSearch';
import {downscaleImage, safeFileName} from './images';
import type {PickedFile} from './ocContext';
import {officeText} from './officeText';

export type AssistantDiagnostic = {text: string; error: boolean; offset?: number};
/** The document as the assistant sees it at one moment. */
export type AssistantContext = {
  source: string;
  from: number;
  to: number;
  diagnostics: AssistantDiagnostic[];
};

const props = defineProps<{
  /** Targets of the gateway, the default first. */
  targets: string[];
  getContext: () => AssistantContext;
  /** Compiles the document with this source; returns the errors. */
  checkSource: (source: string) => Promise<string[]>;
  /** Replaces a part of the document as one undoable edit; false when the part has changed. */
  applyChange: (from: number, to: number, expected: string, insert: string) => boolean;
  /** Reads an image by its path as written in the document. */
  readImage?: (path: string) => Promise<ArrayBuffer>;
  /** Opens OpenCloud's file dialog; `onPicked` gets the chosen file. Without it no files are offered. */
  pickFile?: (fileTypes: string[], onPicked: (file: PickedFile) => void) => void;
  /** The gateway offers Mistral's document service: "Text auslesen" for PDFs and scans. */
  documentService?: boolean;
  /** Stores an image in bilder/ under a free name and returns that name. */
  saveImage?: (name: string, data: ArrayBuffer) => Promise<string>;
  /** The server offers web search for requests to Mistral. */
  webSearch?: boolean;
}>();

const emit = defineEmits<{(event: 'close'): void}>();

const TARGET_SETTING = 'typst-editor.aiTarget';
const KIND_SETTING = 'typst-editor.aiDocumentKind';
const SCOPES: Scope[] = ['selection', 'section', 'document', 'none'];
// Long side the models work with; larger photos only cost tokens.
const IMAGE_SIDE = 1568;
const IMAGE_LIMIT = 3_500_000;
// Characters of text; bytes of a PDF or of a Word or ODF file.
const TEXT_FILE_LIMIT = 1_000_000;
const PDF_LIMIT = 8_000_000;
const OFFICE_LIMIT = 8_000_000;
const FILE_KINDS = {text: 'Text', office: 'nur der Text, ohne Bilder und Formatierung', image: 'Bild', pdf: 'PDF'};

/** Web search needs the service of the server and the target that can research. */
const searchAvailable = computed(() => !!props.webSearch && props.targets.includes(SEARCH_TARGET));

// Actions that start with a file need OpenCloud's file dialog, those that research the web search.
const actionGroups = computed(() =>
  ACTION_GROUPS.map((group) => ({
    ...group,
    actions: group.actions.filter(
      (action) => (!action.needsFile || !!props.pickFile) && (!action.search || searchAvailable.value),
    ),
  })),
);

function rememberedTarget(): string {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(TARGET_SETTING);
  } catch {
    // Without storage the choice lasts for this session.
  }
  return stored && props.targets.includes(stored) ? stored : (props.targets[0] ?? '');
}

const target = ref(rememberedTarget());

function rememberTarget(id: string): void {
  target.value = id;
  try {
    window.localStorage.setItem(TARGET_SETTING, id);
  } catch {
    // See rememberedTarget.
  }
}

watch(target, rememberTarget);

const kindContext = (id: string): string => DOCUMENT_CONTEXTS.find((entry) => entry.id === id)?.context ?? '';

function rememberedKind(): string {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(KIND_SETTING);
  } catch {
    // See rememberedTarget.
  }
  return DOCUMENT_CONTEXTS.some((entry) => entry.id === stored) ? stored! : '';
}

/** The kind of document whose conventions go along as context; remembered like the target. */
const documentKind = ref(rememberedKind());

watch(documentKind, (id) => {
  try {
    window.localStorage.setItem(KIND_SETTING, id);
  } catch {
    // See rememberedTarget.
  }
});

const prompt = ref('');
const notice = ref('');
const noticeIsError = ref(false);

function say(text: string, isError = false): void {
  notice.value = text;
  noticeIsError.value = isError;
}

// --- The review dialog -----------------------------------------------------------

type DraftImage = {path: string; include: boolean; loading: boolean; error: string; loaded?: AssistantImage};
/** A file picked in OpenCloud's file dialog. */
type DraftFile = {
  name: string;
  path: string;
  kind: 'text' | 'office' | 'image' | 'pdf';
  include: boolean;
  loading: boolean;
  error: string;
  /** Content of a text file, text of a Word or ODF file or what the document service read; editable in the dialog. */
  text: string;
  /** Image or PDF as it is sent; for text only the size. */
  loaded?: AssistantImage;
  /** A PDF or image as it is in OpenCloud, for the document service (an image goes along scaled down). */
  source?: {mediaType: string; data: ArrayBuffer};
  reading?: boolean;
  /** Read by the document service: the text goes along instead of the file. */
  read?: {pages: number; images: DocumentImage[]; saved: boolean};
};
type Range = {from: number; to: number};
type Draft = {
  target: string;
  /** The model may research on the web (only with SEARCH_TARGET). */
  search: boolean;
  instruction: string;
  /** Kind of document (DOCUMENT_CONTEXTS) and its context text, editable. */
  documentKind: string;
  context: string;
  scope: Scope;
  excerpt: string;
  /** The part of the document the suggestion replaces, and its text. */
  range: Range;
  original: string;
  selection: Range;
  /** Where the section is taken from. */
  anchor: number;
  diagnostics: Array<{text: string; include: boolean}>;
  images: DraftImage[];
  files: DraftFile[];
  /** How the files are to be converted (FILE_MODES) and its text, editable. */
  fileMode: string;
  fileModeText: string;
  previous?: string;
  error: string;
};

const draft = ref<Draft | null>(null);
const instructionField = ref<HTMLTextAreaElement>();
const tokenCount = ref<number | null>(null);
const counting = ref(false);

function scopeRange(scope: Scope, source: string, selection: Range, anchor: number): Range {
  if (scope === 'document') return {from: 0, to: source.length};
  if (scope === 'section') return sectionRange(source, anchor);
  if (scope === 'selection') return selection;
  return {from: selection.to, to: selection.to};
}

function draftImages(excerpt: string, previous: DraftImage[] = []): DraftImage[] {
  if (!props.readImage) return [];
  return imagesIn(excerpt).map(
    (path) => previous.find((image) => image.path === path) ?? {path, include: false, loading: false, error: ''},
  );
}

/** Opens the review dialog for a quick action, or for the free instruction. */
function prepare(action?: QuickAction): void {
  if (busy.value) return;
  const context = props.getContext();
  const selection = {from: context.from, to: context.to};
  const hasSelection = selection.from !== selection.to;
  const kind = action?.kind ?? 'text';
  const firstError = context.diagnostics.find((entry) => entry.error && entry.offset !== undefined);
  const anchor = kind === 'fix' && !hasSelection && firstError ? firstError.offset! : selection.from;
  const scope: Scope = hasSelection ? 'selection' : kind === 'create' ? 'none' : 'section';
  const range = scopeRange(scope, context.source, selection, anchor);
  const excerpt = context.source.slice(range.from, range.to);
  const extra = prompt.value.trim();
  const search = !!action?.search && searchAvailable.value;
  draft.value = {
    // Research is Mistral's service: such an action starts with that target.
    target: search ? SEARCH_TARGET : target.value,
    search,
    instruction: [action?.instruction, extra].filter(Boolean).join(kind === 'create' ? ' ' : '\n'),
    documentKind: documentKind.value,
    context: kindContext(documentKind.value),
    scope,
    excerpt,
    range,
    original: excerpt,
    selection,
    anchor,
    diagnostics: context.diagnostics.map((entry) => ({text: entry.text, include: entry.error || kind === 'fix'})),
    images: draftImages(excerpt),
    files: [],
    fileMode: action?.fileMode ?? '',
    fileModeText: fileModeText(action?.fileMode ?? ''),
    error: '',
  };
  say('');
  void nextTick(() => instructionField.value?.focus());
  if (action?.needsFile) addFile();
}

function setKind(id: string): void {
  const current = draft.value;
  if (!current) return;
  current.documentKind = id;
  current.context = kindContext(id);
}

const fileModeText = (id: string): string => FILE_MODES.find((mode) => mode.id === id)?.text ?? '';

function setFileMode(id: string): void {
  const current = draft.value;
  if (!current) return;
  current.fileMode = id;
  current.fileModeText = fileModeText(id);
}

function setScope(scope: Scope): void {
  const current = draft.value;
  if (!current) return;
  const source = props.getContext().source;
  current.scope = scope;
  current.range = scopeRange(scope, source, current.selection, current.anchor);
  current.original = source.slice(current.range.from, current.range.to);
  current.excerpt = current.original;
  current.images = draftImages(current.excerpt, current.images);
}

async function loadImage(image: DraftImage): Promise<void> {
  if (!image.include || image.loaded || !props.readImage) return;
  image.loading = true;
  image.error = '';
  try {
    const original = await props.readImage(image.path);
    const small = await downscaleImage(original, IMAGE_SIDE);
    const data = small ?? original;
    if (data.byteLength > IMAGE_LIMIT) throw new Error('zu groß');
    image.loaded = {
      name: image.path,
      mediaType: small ? 'image/jpeg' : imageMediaType(image.path),
      data: toBase64(data),
      bytes: data.byteLength,
    };
  } catch (err) {
    image.include = false;
    image.error = `nicht lesbar: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    image.loading = false;
  }
}

/** Opens OpenCloud's file dialog; the chosen file joins the open review dialog. */
function addFile(): void {
  props.pickFile?.(CONTEXT_FILE_TYPES, (picked) => {
    const current = draft.value;
    if (!current) return;
    const kind = contextFileKind(picked.name);
    current.files.push({
      name: picked.name,
      path: picked.path,
      kind: kind ?? 'text',
      include: !!kind,
      loading: !!kind,
      error: kind ? '' : 'dieses Format kann nicht mitgesendet werden',
      text: '',
    });
    // The reactive entry, so the loaded content shows.
    if (kind) void loadFile(current.files.at(-1)!, picked);
  });
}

async function loadFile(file: DraftFile, picked: PickedFile): Promise<void> {
  try {
    const limits = {text: TEXT_FILE_LIMIT, office: OFFICE_LIMIT, pdf: PDF_LIMIT, image: Infinity};
    const limit = limits[file.kind];
    if (picked.size > limit) throw new Error('zu groß');
    const original = await picked.read();
    if (original.byteLength > limit) throw new Error('zu groß');
    if (file.kind === 'text' || file.kind === 'office') {
      const text = file.kind === 'office' ? await officeText(original, file.name) : decodeText(original);
      if (text.length > TEXT_FILE_LIMIT) throw new Error('zu groß');
      if (file.kind === 'office' && !text.trim()) throw new Error('kein Text enthalten');
      file.text = text;
      file.loaded = {name: file.name, mediaType: 'text/plain', data: '', bytes: original.byteLength};
      return;
    }
    const small = file.kind === 'image' ? await downscaleImage(original, IMAGE_SIDE) : undefined;
    const data = small ?? original;
    if (data.byteLength > IMAGE_LIMIT && file.kind === 'image') throw new Error('zu groß');
    // The document service reads small print better from the original.
    file.source = {
      mediaType: file.kind === 'pdf' ? 'application/pdf' : imageMediaType(file.name),
      data: original.byteLength <= PDF_LIMIT ? original : data,
    };
    file.loaded = {
      name: file.name,
      mediaType: file.kind === 'pdf' ? 'application/pdf' : small ? 'image/jpeg' : imageMediaType(file.name),
      data: toBase64(data),
      bytes: data.byteLength,
    };
  } catch (err) {
    file.include = false;
    file.error = `nicht lesbar: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    file.loading = false;
  }
}

// --- Mistral's document service: the text of a PDF or scan ---------------------------

function canRead(file: DraftFile): boolean {
  return !!props.documentService && (file.kind === 'pdf' || file.kind === 'image') && !!file.source && !file.read && !file.error;
}

/**
 * Sends the file to the document service and takes its text in place of the
 * file. This is a request of its own, made on the click and listed in the log.
 */
async function readFile(file: DraftFile): Promise<void> {
  const current = draft.value;
  if (!current || !file.source || file.reading) return;
  file.reading = true;
  current.error = '';
  const base64 = toBase64(file.source.data);
  // The log shows the request with the data of the file shortened, like requestText does.
  const entry = record(
    'Text auslesen',
    DOCUMENT_MODEL,
    documentRequest(file.name, file.source.mediaType, `(Dateidaten, ${base64.length} Zeichen Base64)`),
  );
  try {
    const result = await readDocument(file.name, file.source.mediaType, base64);
    if (!result.markdown.trim()) throw new Error('kein Text gefunden');
    if (result.markdown.length > TEXT_FILE_LIMIT) throw new Error('der Text ist zu lang');
    file.text = result.markdown;
    file.read = {pages: result.pages, images: result.images, saved: false};
    file.include = true;
    entry.outcome = `${result.pages} ${result.pages === 1 ? 'Seite' : 'Seiten'}`;
  } catch (err) {
    entry.outcome = 'Fehler';
    if (draft.value === current) current.error = describeDocumentError(err);
  } finally {
    file.reading = false;
  }
}

/** The file goes along as attachment again; the text that was read is dropped. */
function unreadFile(file: DraftFile): void {
  file.read = undefined;
  file.text = '';
}

function fromBase64(data: string): ArrayBuffer {
  return Uint8Array.from(atob(data), (char) => char.charCodeAt(0)).buffer;
}

/**
 * Puts the images of a file that was read into bilder/ and writes their
 * names into the text, so a suggestion can embed them.
 */
async function saveImages(file: DraftFile): Promise<void> {
  const current = draft.value;
  if (!current || !file.read || !props.saveImage || file.reading) return;
  file.reading = true;
  current.error = '';
  try {
    const stem = file.name.replace(/\.[^.]*$/, '');
    for (const [index, image] of file.read.images.entries()) {
      const extension = image.id.toLowerCase().split('.').pop() || 'jpeg';
      const stored = await props.saveImage(safeFileName(`${stem}-${index + 1}`, extension), fromBase64(image.data));
      // Markdown names an image by its id: ![img-0.jpeg](img-0.jpeg)
      file.text = file.text.split(`](${image.id})`).join(`](bilder/${stored})`);
    }
    file.read.saved = true;
  } catch (err) {
    if (draft.value === current) {
      current.error = `Die Bilder konnten nicht abgelegt werden: ${err instanceof Error ? err.message : String(err)}`;
    }
  } finally {
    file.reading = false;
  }
}

/** What the dialog shows, as the parts of the request. */
const draftParts = computed((): RequestParts | null => {
  const current = draft.value;
  if (!current) return null;
  return {
    target: current.target,
    instruction: current.instruction,
    scope: current.scope,
    excerpt: current.excerpt,
    diagnostics: current.diagnostics.filter((entry) => entry.include).map((entry) => entry.text),
    previous: current.previous,
    images: [
      ...current.images.flatMap((image) => (image.include && image.loaded ? [image.loaded] : [])),
      ...sentFiles(current, 'image')
        .filter((file) => !file.read)
        .map((file) => file.loaded!),
    ],
    files: current.files
      .filter((file) => file.include && !!file.loaded && (file.kind === 'text' || file.kind === 'office' || !!file.read))
      .map((file) => ({name: file.name, text: file.text})),
    documents: sentFiles(current, 'pdf')
      .filter((file) => !file.read)
      .map((file) => file.loaded!),
    context: current.documentKind ? current.context : '',
    // Only with a file that goes along.
    fileMode: current.fileMode && current.files.some((file) => file.include && !!file.loaded) ? current.fileModeText : '',
  };
});
function sentFiles(current: Draft, ...kinds: Array<DraftFile['kind']>): DraftFile[] {
  return current.files.filter((file) => kinds.includes(file.kind) && file.include && !!file.loaded);
}
const draftRequest = computed(() => (draftParts.value ? buildRequest(draftParts.value) : null));
/** The request goes to Mistral's conversations API with web search instead of the gateway. */
const searching = computed(
  () => !!draft.value?.search && draft.value.target === SEARCH_TARGET && searchAvailable.value,
);
const draftSearchRequest = computed(() =>
  searching.value && draftParts.value ? buildSearchRequest(draftParts.value) : null,
);
/** The body of the request to /v1/messages. */
const sentBody = (request: AssistantRequest): object => ({...request, stream: true});
const draftText = computed(() => {
  if (draftSearchRequest.value) return requestText(searchRequestBody(draftSearchRequest.value));
  return draftRequest.value ? requestText(sentBody(draftRequest.value)) : '';
});
const draftSize = computed(() => (draftRequest.value ? requestSize(draftRequest.value) : 0));
/** "1 PDF und 2 Bilder (530 kB)", or "" without attachments. */
const draftAttachments = computed(() => {
  if (!draftRequest.value) return '';
  const {images, documents, bytes} = requestAttachments(draftRequest.value);
  const parts = [
    documents ? `${documents} PDF` : '',
    images ? `${images} ${images === 1 ? 'Bild' : 'Bilder'}` : '',
  ].filter(Boolean);
  return parts.length ? `${parts.join(' und ')} (${Math.max(1, Math.round(bytes / 1024)).toLocaleString('de-DE')} kB)` : '';
});
const draftHints = computed(() =>
  draftParts.value ? findHints(draftParts.value, draftSize.value, !!props.documentService) : [],
);
const canSend = computed(
  () =>
    !!draft.value &&
    !!draft.value.instruction.trim() &&
    !!draft.value.target &&
    !draft.value.images.some((image) => image.loading) &&
    !draft.value.files.some((file) => file.loading || file.reading),
);

// The images offered are those the excerpt names, also after it was edited.
watch(
  () => draft.value?.excerpt,
  (excerpt) => {
    const current = draft.value;
    if (!current || excerpt === undefined) return;
    const images = draftImages(current.scope === 'none' ? '' : excerpt, current.images);
    if (images.map((image) => image.path).join('\n') !== current.images.map((image) => image.path).join('\n')) {
      current.images = images;
    }
  },
);

// A count belongs to the request it was made for.
watch(draftText, () => {
  tokenCount.value = null;
});

function cancelDraft(): void {
  draft.value = null;
}

// --- The log of this session --------------------------------------------------------

type LogEntry = {id: number; time: string; target: string; kind: string; text: string; outcome: string};
const log = ref<LogEntry[]>([]);

function record(kind: string, logTarget: string, body: object): LogEntry {
  log.value.unshift({
    id: log.value.length + 1,
    time: new Date().toLocaleTimeString('de-DE'),
    target: logTarget,
    kind,
    text: requestText(body),
    outcome: '',
  });
  // The reactive entry, so a later outcome shows.
  return log.value[0]!;
}

async function count(): Promise<void> {
  const request = draftRequest.value;
  const current = draft.value;
  if (!request || !current || counting.value) return;
  counting.value = true;
  current.error = '';
  const {model, system, messages} = request;
  const entry = record('Token-Zählung', current.target, {model, system, messages});
  const text = draftText.value;
  try {
    const tokens = await countTokens(request);
    entry.outcome = `${tokens} Tokens`;
    if (draftText.value === text) tokenCount.value = tokens;
  } catch (err) {
    entry.outcome = 'Fehler';
    current.error = describeError(err);
  } finally {
    counting.value = false;
  }
}

// --- Sending and the answer ------------------------------------------------------------

type Run = {target: string; text: string; handle?: RunningRequest; aborted: boolean; searches: string[]};
type Result = {
  note: string;
  /** Pages the model names for what it researched on the web. */
  sources: Source[];
  proposal?: string;
  stopWarning: string;
  editing: boolean;
  checking: boolean;
  compileErrors: string[];
  range: Range;
  before: string;
  /** The dialog the answer belongs to, for "Nachbessern". */
  draft: Draft;
};

const run = ref<Run | null>(null);
const result = ref<Result | null>(null);
const busy = computed(() => !!run.value);
let checkRun = 0;

async function send(): Promise<void> {
  const current = draft.value;
  const request = draftRequest.value;
  // Read before the dialog closes: both hang on it.
  const searchRequest = draftSearchRequest.value;
  if (!current || !request || !canSend.value || run.value) return;
  draft.value = null;
  result.value = null;
  rememberTarget(current.target);
  documentKind.value = current.documentKind;
  const entry = searchRequest
    ? record('Anfrage mit Websuche', current.target, searchRequestBody(searchRequest))
    : record('Anfrage', current.target, sentBody(request));
  const running: Run = reactive({target: current.target, text: '', aborted: false, searches: []});
  run.value = running;
  const onText = (text: string): void => {
    running.text = text;
  };
  try {
    running.handle = searchRequest
      ? sendSearchRequest(searchRequest, onText, (query) => running.searches.push(query))
      : sendRequest(request, onText);
    const answer = await running.handle.done;
    if (running.aborted) return;
    entry.outcome = 'beantwortet';
    const {proposal, note} = extractProposal(answer.text);
    result.value = {
      note,
      sources: answer.sources ?? [],
      proposal,
      stopWarning: describeStop(answer.stopReason) ?? '',
      editing: false,
      checking: false,
      compileErrors: [],
      range: current.range,
      before: current.original,
      draft: current,
    };
    if (proposal === undefined && !note) say('Die Antwort ist leer.', true);
    void checkProposal();
  } catch (err) {
    if (running.aborted) return;
    entry.outcome = 'Fehler';
    say(searchRequest ? describeSearchError(err) : describeError(err), true);
  } finally {
    if (running.aborted) entry.outcome = 'abgebrochen';
    if (run.value === running) run.value = null;
  }
}

function abortRun(): void {
  const running = run.value;
  if (!running) return;
  running.aborted = true;
  running.handle?.abort();
  run.value = null;
  say('Abgebrochen. Am Dokument wurde nichts geändert.');
}

/** Compiles the document with the suggestion in place, before it is offered for taking over. */
async function checkProposal(): Promise<void> {
  const current = result.value;
  if (!current || current.proposal === undefined) return;
  const source = props.getContext().source;
  const check = ++checkRun;
  current.compileErrors = [];
  if (source.slice(current.range.from, current.range.to) !== current.before) return;
  current.checking = true;
  try {
    const candidate = source.slice(0, current.range.from) + current.proposal + source.slice(current.range.to);
    const errors = await props.checkSource(candidate);
    if (check === checkRun) current.compileErrors = errors;
  } catch {
    // Without a check the suggestion is shown as it is.
  } finally {
    if (check === checkRun) current.checking = false;
  }
}

const diff = computed(() =>
  result.value?.proposal === undefined ? [] : diffLines(result.value.before, result.value.proposal),
);
const beforeLines = computed(() => diff.value.filter((line) => line.type !== 'added'));
const afterLines = computed(() => diff.value.filter((line) => line.type !== 'removed'));

function toggleEdit(): void {
  const current = result.value;
  if (!current) return;
  current.editing = !current.editing;
  if (!current.editing) void checkProposal();
}

function applyProposal(): void {
  const current = result.value;
  if (!current || current.proposal === undefined) return;
  if (!props.applyChange(current.range.from, current.range.to, current.before, current.proposal)) {
    say('Das Dokument hat sich an dieser Stelle geändert. Der Vorschlag wurde nicht übernommen.', true);
    return;
  }
  result.value = null;
  say('Übernommen. „Rückgängig“ nimmt die Änderung zurück.');
}

function discard(): void {
  checkRun++;
  result.value = null;
  say('');
}

/** A new instruction for the same part, with the suggestion so far; goes through the review dialog again. */
function refine(): void {
  const current = result.value;
  if (!current || current.proposal === undefined) return;
  draft.value = {
    ...current.draft,
    target: target.value,
    instruction: current.compileErrors.length
      ? `Der Vorschlag kompiliert nicht. Behebe diese Meldungen des Typst-Compilers:\n${current.compileErrors.map((line) => `- ${line}`).join('\n')}`
      : '',
    previous: current.proposal,
    error: '',
  };
  void nextTick(() => instructionField.value?.focus());
}

onBeforeUnmount(() => {
  const running = run.value;
  if (running) {
    running.aborted = true;
    running.handle?.abort();
  }
});
</script>

<style scoped>
.ai-panel {
  display: flex;
  flex: 0 0 min(380px, 42%);
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 8px 10px;
  overflow-y: auto;
  border-left: 1px solid var(--te-border);
  background: var(--te-bg);
  color: var(--te-text);
  font-size: 13px;
}

.ai-head,
.ai-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ai-row.end {
  justify-content: flex-end;
}

.ai-head strong {
  flex: 1;
  font-size: 14px;
}

.ai-target {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--te-muted);
}

.ai-panel select,
.ai-field {
  padding: 4px 6px;
  border: 1px solid var(--te-field-border);
  border-radius: var(--te-radius);
  background: var(--te-field-bg);
  color: var(--te-text);
  font: inherit;
}

.ai-field {
  display: block;
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
}

.ai-field.mono,
.ai-panel pre {
  font-family: 'DejaVu Sans Mono', ui-monospace, monospace;
  font-size: 12px;
}

.ai-panel pre {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.ai-icon {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--te-radius);
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.ai-icon:hover {
  background: var(--te-hover);
}

.ai-btn {
  padding: 4px 10px;
  border: 1px solid var(--te-field-border);
  border-radius: var(--te-radius);
  background: var(--te-field-bg);
  color: var(--te-text);
  font: inherit;
  cursor: pointer;
}

.ai-btn:hover:enabled {
  background: var(--te-hover);
}

.ai-btn.primary {
  border-color: var(--te-accent);
  background: var(--te-accent);
  color: var(--te-on-accent);
}

.ai-btn.primary:hover:enabled {
  background: color-mix(in srgb, var(--te-accent) 85%, var(--te-on-accent));
}

.ai-btn:disabled,
.ai-link:disabled {
  opacity: 0.4;
  cursor: default;
}

.ai-link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--te-accent);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}

.ai-group {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.ai-group h3 {
  flex: 0 0 100%;
  margin: 2px 0 0;
  color: var(--te-muted);
  font-size: 12px;
  font-weight: 600;
}

.ai-muted,
.ai-place,
.ai-size,
.ai-note,
.ai-notice {
  margin: 0;
}

.ai-muted {
  color: var(--te-muted);
  font-size: 12px;
}

.ai-place {
  font-weight: 600;
}

.ai-answer {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--te-border);
}

.ai-stream,
.ai-raw {
  max-height: 260px;
  padding: 6px;
  overflow: auto;
  border: 1px solid var(--te-border);
  border-radius: var(--te-radius);
  background: var(--te-field-bg);
}

.ai-note {
  white-space: pre-wrap;
}

.ai-sources {
  color: var(--te-muted);
  font-size: 12px;
}

.ai-sources ul {
  margin: 2px 0 0;
  padding-left: 18px;
}

.ai-sources a {
  color: var(--te-accent, inherit);
  overflow-wrap: anywhere;
}

.ai-dialog > label.ai-search {
  flex-direction: row;
  align-items: flex-start;
  gap: 6px;
  color: inherit;
}

.ai-warning {
  margin: 0;
  padding: 6px 8px;
  border: 1px solid var(--te-error-border);
  border-radius: var(--te-radius);
  background: var(--te-error-bg);
  color: var(--te-error-text);
}

ul.ai-warning,
.ai-warning ul {
  padding-left: 22px;
}

.ai-warning ul {
  margin: 4px 0 0;
}

.ai-notice.error {
  color: var(--te-error);
}

.ai-diff {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.ai-diff > div {
  min-width: 0;
}

.ai-diff h4 {
  margin: 0 0 2px;
  color: var(--te-muted);
  font-size: 12px;
}

.ai-diff pre {
  max-height: 320px;
  padding: 4px;
  overflow: auto;
  border: 1px solid var(--te-border);
  border-radius: var(--te-radius);
  background: var(--te-field-bg);
}

.ai-diff .removed {
  background: var(--te-error-bg);
  color: var(--te-error-text);
  text-decoration: line-through;
}

.ai-diff .added {
  background: var(--te-selection);
}

.ai-spinner {
  width: 14px;
  height: 14px;
  border: 2px solid var(--te-border);
  border-top-color: var(--te-accent);
  border-radius: 50%;
  animation: ai-spin 0.9s linear infinite;
}

@keyframes ai-spin {
  to {
    transform: rotate(360deg);
  }
}

.ai-log {
  padding-top: 8px;
  border-top: 1px solid var(--te-border);
}

.ai-log summary,
.ai-dialog summary {
  cursor: pointer;
}

.ai-log-entry {
  margin-top: 4px;
}

.ai-log-entry pre {
  max-height: 240px;
  margin-top: 2px;
  padding: 4px;
  overflow: auto;
  border: 1px solid var(--te-border);
  border-radius: var(--te-radius);
  background: var(--te-field-bg);
}

/* Covers the panes like the other dialogs of the editor (.panes is the
   positioned ancestor). */
.ai-backdrop {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  background: color-mix(in srgb, var(--oc-role-scrim, #000000) 35%, transparent);
}

.ai-dialog {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(720px, 94%);
  max-height: 92%;
  margin-top: 3vh;
  padding: 14px 16px;
  overflow-y: auto;
  box-sizing: border-box;
  border: 1px solid var(--te-border);
  border-radius: var(--te-radius-lg);
  background: var(--te-bg);
  color: var(--te-text);
  box-shadow: var(--te-shadow);
}

.ai-dialog h2 {
  margin: 0;
  font-size: 15px;
}

.ai-dialog > label {
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: var(--te-muted);
  font-size: 12px;
}

.ai-dialog > label > select {
  align-self: flex-start;
}

.ai-dialog fieldset {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  min-width: 0;
  margin: 0;
  padding: 6px 8px;
  border: 1px solid var(--te-border);
  border-radius: var(--te-radius);
}

.ai-dialog legend {
  padding: 0 4px;
  color: var(--te-muted);
  font-size: 12px;
}

.ai-dialog fieldset > .ai-field,
.ai-dialog fieldset > .ai-muted {
  flex: 0 0 100%;
}

.ai-check {
  display: flex;
  align-items: flex-start;
  gap: 4px;
}

.ai-file {
  display: flex;
  flex: 0 0 100%;
  flex-direction: column;
  gap: 2px;
}

fieldset[data-ai='diagnostics'] .ai-check,
fieldset[data-ai='files'] .ai-check,
fieldset[data-ai='images'] .ai-check {
  flex: 0 0 100%;
  font-family: 'DejaVu Sans Mono', ui-monospace, monospace;
  font-size: 12px;
}

.ai-file-mode {
  display: flex;
  flex: 0 0 100%;
  flex-direction: column;
  gap: 2px;
  color: var(--te-muted);
  font-size: 12px;
}

.ai-file-mode > select {
  align-self: flex-start;
}

/* In the column of a file the line takes its own height, not that of the column. */
fieldset[data-ai='files'] .ai-file > .ai-check {
  flex: none;
}
</style>
