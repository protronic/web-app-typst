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
      <select v-model="documentKind" data-ai="kind" :disabled="busy" title="Gibt die Gepflogenheiten dieser Dokumentart als Kontext mit">
        <option v-for="entry in DOCUMENT_KINDS" :key="entry.id" :value="entry.id">{{ entry.label }}</option>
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

    <div v-for="group in ACTION_GROUPS" :key="group.title" class="ai-group" role="group" :aria-label="group.title">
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
      Die Aktionen gelten für die Auswahl, sonst für den Abschnitt an der Schreibmarke. Dateien aus OpenCloud lassen
      sich im Prüfdialog jeder Anfrage mitgeben. Jede Anfrage wird vor dem Senden gezeigt; ohne „Senden“ verlässt
      nichts den Browser.
    </p>

    <section v-if="run" class="ai-answer" data-ai="running" aria-label="Antwort">
      <div class="ai-row">
        <span class="ai-spinner" aria-hidden="true" />
        <strong>Antwort von {{ targetInfo(run.target).label }} läuft …</strong>
        <button type="button" class="ai-btn" data-ai="abort" @click="abortRun">Abbrechen</button>
      </div>
      <pre class="ai-stream" data-ai="stream" aria-live="polite">{{ run.text }}</pre>
    </section>

    <section v-else-if="result" class="ai-answer" data-ai="result" aria-label="Antwort">
      <p v-if="result.stopWarning" class="ai-warning" data-ai="stop-warning" role="alert">{{ result.stopWarning }}</p>
      <p v-if="result.note" class="ai-note" data-ai="note">{{ result.note }}</p>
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

        <label>
          Anweisung
          <textarea ref="instructionField" v-model="draft.instruction" class="ai-field" data-ai="instruction" rows="4" />
        </label>

        <label>
          Dokumentart (Kontext, der mitgeht)
          <select :value="draft.kind" data-ai="review-kind" @change="setKind(($event.target as HTMLSelectElement).value)">
            <option v-for="entry in DOCUMENT_KINDS" :key="entry.id" :value="entry.id">{{ entry.label }}</option>
          </select>
          <textarea
            v-if="draft.kind"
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

        <fieldset v-if="listFolder && readFile" data-ai="files">
          <legend>Dateien aus OpenCloud</legend>
          <div v-for="file in draft.files" :key="file.path" class="ai-file">
            <label class="ai-check">
              <input v-model="file.include" type="checkbox" :disabled="file.loading || !file.loaded" />
              <span>
                {{ file.path }}
                <template v-if="file.loading"> (wird gelesen …)</template>
                <template v-else-if="file.error"> ({{ file.error }})</template>
                <template v-else-if="file.loaded">
                  ({{ FILE_KIND_LABELS[file.kind] }}, {{ fileSize(file.loaded) }})
                </template>
              </span>
            </label>
            <details v-if="file.loaded && file.loaded.text !== undefined && file.include">
              <summary>Text der Datei, wie er mitgeht (änderbar)</summary>
              <textarea
                v-model="file.loaded.text"
                class="ai-field mono"
                data-ai="file-text"
                :aria-label="`Text von ${file.path}`"
                rows="8"
              />
            </details>
          </div>
          <button type="button" class="ai-btn" data-ai="add-file" @click="togglePicker">
            {{ picker ? 'Dateiliste schließen' : 'Datei hinzufügen …' }}
          </button>
          <div v-if="picker" class="ai-picker" data-ai="picker">
            <strong data-ai="picker-path">{{ picker.path || '/' }}</strong>
            <span v-if="picker.loading" class="ai-muted">wird gelesen …</span>
            <span v-if="picker.error" class="ai-muted">{{ picker.error }}</span>
            <ul>
              <li v-if="picker.path">
                <button type="button" class="ai-link" data-ai="picker-up" @click="openPicker(parentFolder(picker.path))">
                  .. (eine Ebene höher)
                </button>
              </li>
              <li v-for="entry in picker.entries" :key="entry.path">
                <button
                  v-if="entry.isFolder"
                  type="button"
                  class="ai-link"
                  :data-folder="entry.path"
                  @click="openPicker(entry.path)"
                >
                  {{ entry.name }}/
                </button>
                <button
                  v-else
                  type="button"
                  class="ai-link"
                  :data-file="entry.path"
                  :disabled="!fileKind(entry.name) || draft.files.some((file) => file.path === entry.path)"
                  :title="fileKind(entry.name) ? '' : 'Dieser Dateityp kann nicht mitgegeben werden'"
                  @click="addFile(entry)"
                >
                  {{ entry.name }}
                </button>
                <span v-if="!entry.isFolder" class="ai-muted"> {{ Math.max(1, Math.round(entry.size / 1024)) }} kB</span>
              </li>
            </ul>
          </div>
          <p class="ai-muted">
            Mitgeben lassen sich Textdateien (txt, md, csv, typ, tex, html …), Word- und OpenDocument-Dateien (docx,
            odt: nur der Text), PDF und Bilder. Eine Datei wird erst gelesen, wenn sie hier gewählt ist, und geht nur
            angekreuzt mit.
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
          Umfang: {{ draftSize.toLocaleString('de-DE') }} Zeichen,
          <template v-if="tokenCount !== null">{{ tokenCount.toLocaleString('de-DE') }} Tokens (vom Gateway gezählt)</template>
          <template v-else>etwa {{ estimateTokens(draftSize).toLocaleString('de-DE') }} Tokens (geschätzt)</template>.
          Die Antwort ist auf {{ MAX_TOKENS.toLocaleString('de-DE') }} Tokens begrenzt.
          <button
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
  type AssistantFile,
  type AssistantImage,
  type AssistantRequest,
  buildRequest,
  countTokens,
  describeError,
  describeStop,
  diffLines,
  DOCUMENT_KINDS,
  estimateTokens,
  extractProposal,
  findHints,
  imageMediaType,
  imagesIn,
  MAX_TOKENS,
  type QuickAction,
  type RequestParts,
  requestSize,
  requestText,
  type RunningRequest,
  type Scope,
  SCOPE_LABELS,
  sectionRange,
  sendRequest,
  SYSTEM_PROMPT,
  targetInfo,
  toBase64,
} from './assistant';
import {FILE_BINARY_LIMIT, FILE_KIND_LABELS, FILE_TEXT_LIMIT, type FileKind, fileKind, officeText} from './assistantFiles';
import {downscaleImage} from './images';
import type {FolderEntry} from './ocContext';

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
  /** Reads a file of the space by its path as written in the document (relative to it, or from the root). */
  readFile?: (path: string) => Promise<ArrayBuffer>;
  /** Lists a folder of the space, for the files that can go along. */
  listFolder?: (path: string) => Promise<FolderEntry[]>;
  /** The folder of the document; the file list starts there. */
  folder?: string;
}>();

const emit = defineEmits<{(event: 'close'): void}>();

const TARGET_SETTING = 'typst-editor.aiTarget';
const KIND_SETTING = 'typst-editor.aiDocumentKind';
const SCOPES: Scope[] = ['selection', 'section', 'document', 'none'];
// Long side the models work with; larger photos only cost tokens.
const IMAGE_SIDE = 1568;
const IMAGE_LIMIT = 3_500_000;

function remembered(setting: string): string | null {
  try {
    return window.localStorage.getItem(setting);
  } catch {
    // Without storage the choice lasts for this session.
    return null;
  }
}

function remember(setting: string, value: string): void {
  try {
    window.localStorage.setItem(setting, value);
  } catch {
    // See remembered.
  }
}

function rememberedTarget(): string {
  const stored = remembered(TARGET_SETTING);
  return stored && props.targets.includes(stored) ? stored : (props.targets[0] ?? '');
}

const target = ref(rememberedTarget());

function rememberTarget(id: string): void {
  target.value = id;
  remember(TARGET_SETTING, id);
}

watch(target, rememberTarget);

const kindContext = (id: string): string => DOCUMENT_KINDS.find((entry) => entry.id === id)?.context ?? '';
const storedKind = remembered(KIND_SETTING) ?? '';
/** The kind of document whose conventions go along as context; remembered like the target. */
const documentKind = ref(DOCUMENT_KINDS.some((entry) => entry.id === storedKind) ? storedKind : '');

watch(documentKind, (id) => remember(KIND_SETTING, id));

const prompt = ref('');
const notice = ref('');
const noticeIsError = ref(false);

function say(text: string, isError = false): void {
  notice.value = text;
  noticeIsError.value = isError;
}

// --- The review dialog -----------------------------------------------------------

type DraftImage = {path: string; include: boolean; loading: boolean; error: string; loaded?: AssistantImage};
type DraftFile = {
  path: string;
  kind: FileKind;
  include: boolean;
  loading: boolean;
  error: string;
  loaded?: AssistantFile;
};
type Range = {from: number; to: number};
type Draft = {
  target: string;
  instruction: string;
  /** Kind of document and its context text (editable). */
  kind: string;
  context: string;
  files: DraftFile[];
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
  if (!props.readFile) return [];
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
  draft.value = {
    target: target.value,
    instruction: [action?.instruction, extra].filter(Boolean).join(kind === 'create' ? ' ' : '\n'),
    kind: documentKind.value,
    context: kindContext(documentKind.value),
    files: [],
    scope,
    excerpt,
    range,
    original: excerpt,
    selection,
    anchor,
    diagnostics: context.diagnostics.map((entry) => ({text: entry.text, include: entry.error || kind === 'fix'})),
    images: draftImages(excerpt),
    error: '',
  };
  say('');
  picker.value = null;
  if (action?.pickFile && props.listFolder && props.readFile) void openPicker();
  void nextTick(() => instructionField.value?.focus());
}

function setKind(id: string): void {
  const current = draft.value;
  if (!current) return;
  current.kind = id;
  current.context = kindContext(id);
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

/** An image as it goes along: scaled down to the side the models work with. */
async function readImage(path: string): Promise<AssistantImage> {
  const original = await props.readFile!(path);
  const small = await downscaleImage(original, IMAGE_SIDE);
  const data = small ?? original;
  if (data.byteLength > IMAGE_LIMIT) throw new Error('zu groß');
  return {
    name: path,
    mediaType: small ? 'image/jpeg' : imageMediaType(path),
    data: toBase64(data),
    bytes: data.byteLength,
  };
}

async function loadImage(image: DraftImage): Promise<void> {
  if (!image.include || image.loaded || !props.readFile) return;
  image.loading = true;
  image.error = '';
  try {
    image.loaded = await readImage(image.path);
  } catch (err) {
    image.include = false;
    image.error = `nicht lesbar: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    image.loading = false;
  }
}

// --- Files of the space that go along ---------------------------------------------

type Picker = {path: string; entries: FolderEntry[]; loading: boolean; error: string};
const picker = ref<Picker | null>(null);
let pickerRun = 0;

const parentFolder = (path: string): string => path.replace(/\/[^/]*$/, '');

/** Lists a folder of the space ("" is the root); starts in the folder of the document. */
async function openPicker(path = (props.folder ?? '').replace(/\/+$/, '')): Promise<void> {
  if (!props.listFolder) return;
  const run = ++pickerRun;
  const state: Picker = reactive({path, entries: picker.value?.entries ?? [], loading: true, error: ''});
  picker.value = state;
  try {
    const entries = await props.listFolder(path || '/');
    if (run !== pickerRun) return;
    state.entries = entries
      .filter((entry) => !entry.name.startsWith('.'))
      .sort((a, b) => Number(b.isFolder) - Number(a.isFolder) || a.name.localeCompare(b.name, 'de'));
  } catch {
    if (run !== pickerRun) return;
    state.entries = [];
    state.error = 'Der Ordner ist nicht lesbar.';
  } finally {
    state.loading = false;
  }
}

function togglePicker(): void {
  if (picker.value) picker.value = null;
  else void openPicker();
}

/** Reads a picked file and adds it, ticked, to the files of the request. */
async function addFile(entry: FolderEntry): Promise<void> {
  const current = draft.value;
  const fileType = fileKind(entry.name);
  if (!current || !fileType || !props.readFile || current.files.some((file) => file.path === entry.path)) return;
  current.files.push({path: entry.path, kind: fileType, include: false, loading: true, error: ''});
  // The reactive entry, so the progress shows.
  const file = current.files.at(-1)!;
  try {
    if (fileType === 'image') {
      file.loaded = await readImage(entry.path);
    } else {
      const data = await props.readFile(entry.path);
      if (fileType === 'pdf') {
        if (data.byteLength > FILE_BINARY_LIMIT) throw new Error('zu groß');
        file.loaded = {name: entry.path, bytes: data.byteLength, mediaType: 'application/pdf', data: toBase64(data)};
      } else {
        const text = fileType === 'office' ? await officeText(data, entry.name) : new TextDecoder().decode(data);
        if (text.length > FILE_TEXT_LIMIT) throw new Error('zu groß');
        if (!text.trim()) throw new Error('kein Text enthalten');
        file.loaded = {name: entry.path, bytes: data.byteLength, text};
      }
    }
    file.include = true;
  } catch (err) {
    file.error = `nicht lesbar: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    file.loading = false;
  }
}

function fileSize(file: AssistantFile): string {
  return file.text !== undefined
    ? `${file.text.length.toLocaleString('de-DE')} Zeichen`
    : `${Math.max(1, Math.round(file.bytes / 1024)).toLocaleString('de-DE')} kB`;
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
    images: current.images.flatMap((image) => (image.include && image.loaded ? [image.loaded] : [])),
    context: current.kind ? current.context : '',
    files: current.files.flatMap((file) => (file.include && file.loaded ? [file.loaded] : [])),
  };
});
const draftRequest = computed(() => (draftParts.value ? buildRequest(draftParts.value) : null));
/** The body of the request to /v1/messages. */
const sentBody = (request: AssistantRequest): object => ({...request, stream: true});
const draftText = computed(() => (draftRequest.value ? requestText(sentBody(draftRequest.value)) : ''));
const draftSize = computed(() => (draftRequest.value ? requestSize(draftRequest.value) : 0));
const draftHints = computed(() => (draftParts.value ? findHints(draftParts.value, draftSize.value) : []));
const canSend = computed(
  () =>
    !!draft.value &&
    !!draft.value.instruction.trim() &&
    !!draft.value.target &&
    !draft.value.images.some((image) => image.loading) &&
    !draft.value.files.some((file) => file.loading),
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
  picker.value = null;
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

type Run = {target: string; text: string; handle?: RunningRequest; aborted: boolean};
type Result = {
  note: string;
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
  if (!current || !request || !canSend.value || run.value) return;
  draft.value = null;
  picker.value = null;
  result.value = null;
  rememberTarget(current.target);
  documentKind.value = current.kind;
  const entry = record('Anfrage', current.target, sentBody(request));
  const running: Run = reactive({target: current.target, text: '', aborted: false});
  run.value = running;
  try {
    running.handle = sendRequest(request, (text) => {
      running.text = text;
    });
    const answer = await running.handle.done;
    if (running.aborted) return;
    entry.outcome = 'beantwortet';
    const {proposal, note} = extractProposal(answer.text);
    result.value = {
      note,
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
    say(describeError(err), true);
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
    // Attachments do not go along a second time unasked; texts stay, they are part of the task.
    files: current.draft.files.map((file) => ({...file, include: file.include && file.loaded?.text !== undefined})),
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

.ai-file,
.ai-picker {
  flex: 0 0 100%;
  min-width: 0;
}

.ai-picker {
  padding: 4px 6px;
  border: 1px solid var(--te-border);
  border-radius: var(--te-radius);
  background: var(--te-field-bg);
}

.ai-picker ul {
  max-height: 180px;
  margin: 4px 0 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.ai-dialog > label > .ai-field {
  margin-top: 4px;
}

fieldset[data-ai='diagnostics'] .ai-check,
fieldset[data-ai='files'] .ai-check,
fieldset[data-ai='images'] .ai-check {
  flex: 0 0 100%;
  font-family: 'DejaVu Sans Mono', ui-monospace, monospace;
  font-size: 12px;
}
</style>
