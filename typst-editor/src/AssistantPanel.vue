<template>
  <aside class="ai-panel" aria-label="Assistent">
    <div class="ai-head">
      <strong>Assistent</strong>
      <button type="button" class="ai-icon" title="Assistent schließen" aria-label="Assistent schließen" @click="emit('close')">
        <ToolbarIcon name="close" />
      </button>
    </div>
    <p class="ai-muted" data-ai="place">{{ place }}</p>
    <label v-if="models && models.length > 1" class="ai-kind">
      Modell
      <select
        v-model="modelId"
        data-ai="model"
        :disabled="busy"
        title="Das Modell bei Mistral, das die Anfragen beantwortet; der Denkaufwand ist auf dem Server eingestellt"
      >
        <option v-for="entry in models" :key="entry.id" :value="entry.id">{{ modelLabel(entry) }}</option>
      </select>
    </label>
    <label v-if="skills" class="ai-kind">
      Skill
      <select
        v-model="skillName"
        data-ai="skill"
        :disabled="busy"
        title="Gibt die Anweisungen dieses Skills vom Server mit; der Text steht im Prüfdialog und ist dort änderbar"
      >
        <option value="">Ohne Skill</option>
        <option v-for="entry in skills" :key="entry.name" :value="entry.name" :title="entry.description">{{ entry.name }}</option>
      </select>
    </label>
    <p v-if="skills && pickedSkill?.description" class="ai-muted" data-ai="skill-description">{{ pickedSkill.description }}</p>
    <label v-if="!skills" class="ai-kind">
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

    <p v-if="skillsError" class="ai-notice error" data-ai="skills-error" role="status">{{ skillsError }}</p>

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
      Senden gezeigt. Ohne „Senden“ verlässt nichts den Browser{{ immediateNote }}.
    </p>

    <section v-if="run" class="ai-answer" data-ai="running" aria-label="Antwort">
      <div class="ai-row">
        <span class="ai-spinner" aria-hidden="true" />
        <strong>Antwort von Mistral läuft …</strong>
        <button type="button" class="ai-btn" data-ai="abort" @click="abortRun">Abbrechen</button>
      </div>
      <pre class="ai-stream" data-ai="stream" aria-live="polite">{{ run.text }}</pre>
    </section>

    <section v-else-if="result" class="ai-answer" data-ai="result" aria-label="Antwort">
      <p v-if="result.stopWarning" class="ai-warning" data-ai="stop-warning" role="alert">{{ result.stopWarning }}</p>
      <p v-if="result.note" class="ai-note" data-ai="note">{{ result.note }}</p>
      <div v-if="result.sources.length" class="ai-sources" data-ai="sources">
        Quellen der mitgesendeten Recherche:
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
          {{ entry.time }} · {{ entry.kind }}
          <span v-if="entry.outcome"> · {{ entry.outcome }}</span>
        </summary>
        <pre>{{ entry.text }}</pre>
      </details>
    </details>

    <div v-if="draft" class="ai-backdrop" @pointerdown.self="cancelDraft" @keydown.esc="cancelDraft">
      <form
        class="ai-dialog"
        role="dialog"
        aria-label="Anfrage prüfen"
        data-ai="review"
        @submit.prevent="send"
        @paste="pasteShot"
      >
        <h2>Anfrage prüfen</h2>
        <p class="ai-place" data-ai="review-place">{{ place }}</p>

        <label>
          Anweisung
          <textarea ref="instructionField" v-model="draft.instruction" class="ai-field" data-ai="instruction" rows="4" />
        </label>

        <label v-if="skills">
          Skill (Anweisungen vom Server, die mitgehen)
          <select :value="draft.skill" data-ai="review-skill" @change="setSkill(($event.target as HTMLSelectElement).value)">
            <option value="">Ohne Skill</option>
            <option v-for="entry in skills" :key="entry.name" :value="entry.name" :title="entry.description">{{ entry.name }}</option>
          </select>
          <span v-if="draft.skillLoading" class="ai-muted" data-ai="skill-loading">Der Text des Skills wird geladen …</span>
          <span v-else-if="draft.skillError" class="ai-warning" data-ai="skill-error" role="alert">{{ draft.skillError }}</span>
          <textarea
            v-else-if="draft.skill"
            v-model="draft.skillText"
            class="ai-field"
            data-ai="skill-text"
            aria-label="Text des Skills"
            rows="6"
          />
        </label>
        <label v-else>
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

        <fieldset v-if="draft.more.length" data-ai="more-images">
          <legend>Weitere Bilder aus bilder/</legend>
          <div class="ai-picks">
            <label v-for="image in draft.more" :key="image.path" class="ai-check ai-pick" :title="image.path">
              <input v-model="image.include" type="checkbox" :disabled="image.loading" @change="loadImage(image)" />
              <img v-if="image.preview" :src="image.preview" alt="" />
              <span v-else class="ai-pick-blank" aria-hidden="true"><ToolbarIcon name="image" /></span>
              <span>
                {{ image.name }}
                <template v-if="image.loading"> (wird gelesen …)</template>
                <template v-else-if="image.error"> ({{ image.error }})</template>
                <template v-else-if="image.loaded"> ({{ Math.round(image.loaded.bytes / 1024) }} kB)</template>
              </span>
            </label>
          </div>
          <p class="ai-muted">
            Ein angekreuztes Bild geht mit seinem Namen mit, auch wenn der Ausschnitt es nicht nennt; der Vorschlag kann
            es dann mit image("bilder/…") einbinden. Gibt es eine kleine Kopie, geht sie mit.
          </p>
        </fieldset>

        <fieldset class="ai-context" data-ai="context-sources">
          <legend>Kontext und Formatierung</legend>
          <div class="ai-tabs" role="tablist" aria-label="Art des Kontexts">
            <button
              v-if="pickFile"
              type="button"
              role="tab"
              class="ai-tab"
              data-ai="context-tab-file"
              :aria-selected="draft.contextTab === 'file'"
              @click="draft.contextTab = 'file'"
            >
              Datei<template v-if="includedFiles"> ({{ includedFiles }})</template>
            </button>
            <button
              v-if="draft.research"
              type="button"
              role="tab"
              class="ai-tab"
              data-ai="context-tab-web"
              :aria-selected="draft.contextTab === 'web'"
              @click="draft.contextTab = 'web'"
            >
              Web<template v-if="draft.research.running"> (läuft …)</template
              ><template v-else-if="draft.research.include && draft.research.text"> (Ergebnis)</template>
            </button>
            <button
              type="button"
              role="tab"
              class="ai-tab"
              data-ai="context-tab-shot"
              :aria-selected="draft.contextTab === 'shot'"
              @click="draft.contextTab = 'shot'"
            >
              Screenshot<template v-if="includedShots"> ({{ includedShots }})</template>
            </button>
            <button
              type="button"
              role="tab"
              class="ai-tab"
              data-ai="context-tab-format"
              :aria-selected="draft.contextTab === 'format'"
              @click="draft.contextTab = 'format'"
            >
              Formatierung<template v-if="draft.formatting.trim()"> (Wünsche)</template>
            </button>
          </div>
          <div
            v-if="pickFile"
            v-show="draft.contextTab === 'file'"
            class="ai-context-panel"
            data-ai="files"
            role="tabpanel"
          >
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
            <label v-if="draft.files.length && !skills" class="ai-file-mode">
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
              Text ohne Bilder und Formatierung, Bilder und PDF als Anhang. Ein PDF als Anhang liest nicht jedes Modell.
              <template v-if="documentService">
                „Text auslesen“ schickt ein PDF oder einen Scan sofort an Mistrals Dokumentendienst (EU), nicht erst mit
                „Senden“, und holt den Text mit Überschriften und Tabellen; danach geht dieser Text mit statt der Datei.
              </template>
            </p>
          </div>
          <div
            v-if="draft.research"
            v-show="draft.contextTab === 'web'"
            class="ai-context-panel"
            data-ai="research"
            role="tabpanel"
          >
            <label class="ai-research-query">
              Suchanfrage
              <textarea
                ref="researchField"
                v-model="draft.research.query"
                class="ai-field"
                data-ai="research-query"
                rows="2"
                placeholder="Wonach gesucht wird, zum Beispiel: Anzugsdrehmoment Schrauben M4 Festigkeitsklasse 8.8"
                :readonly="draft.research.running"
              />
            </label>
            <div class="ai-row">
              <button
                type="button"
                class="ai-btn"
                data-ai="research-start"
                :disabled="draft.research.running || !draft.research.query.trim()"
                @click="startResearch"
              >
                {{
                  draft.research.running
                    ? 'Recherchiert …'
                    : draft.research.text
                      ? 'Neu recherchieren'
                      : `Recherchieren (sendet die Suchanfrage an ${ownSearch ? 'die Suche des Servers' : 'Mistral'})`
                }}
              </button>
              <button v-if="draft.research.running" type="button" class="ai-btn" data-ai="research-abort" @click="abortResearch">
                Abbrechen
              </button>
              <span v-if="draft.research.running" class="ai-muted" data-ai="searching">
                Sucht im Internet<template v-if="draft.research.searches.at(-1)">: {{ draft.research.searches.at(-1) }}</template>
              </span>
            </div>
            <template v-if="draft.research.text">
              <label class="ai-check">
                <input v-model="draft.research.include" type="checkbox" data-ai="research-include" :disabled="draft.research.running" />
                <span>Ergebnis mitsenden ({{ draft.research.sources.length }} {{ draft.research.sources.length === 1 ? 'Quelle' : 'Quellen' }})</span>
              </label>
              <textarea
                v-model="draft.research.text"
                class="ai-field mono"
                data-ai="research-text"
                aria-label="Ergebnis der Recherche"
                rows="8"
                :readonly="draft.research.running"
              />
              <div
                v-if="!draft.research.running && saveImage && webImages && (researchLinks.length || draft.research.images.length)"
                class="ai-research-images"
                data-ai="research-images"
              >
                <div v-if="researchLinks.length" class="ai-row">
                  <button
                    type="button"
                    class="ai-btn"
                    data-ai="research-save-images"
                    :disabled="draft.research.savingImages"
                    title="Lädt die Bilder, die das Ergebnis nennt, über den Server, legt sie in den Ordner bilder/ neben dem Dokument und trägt ihre Namen in das Ergebnis ein"
                    @click="saveResearchImages"
                  >
                    {{
                      draft.research.savingImages
                        ? 'Lädt Bilder …'
                        : `${researchLinks.length === 1 ? 'Bild' : `${researchLinks.length} Bilder`} nach bilder/ legen`
                    }}
                  </button>
                  <span class="ai-muted">aus dem Internet: Nutzungsrechte bei der Quelle prüfen</span>
                </div>
                <ul v-if="draft.research.images.length" class="ai-image-list" data-ai="research-image-list">
                  <li v-for="image in draft.research.images" :key="image.url" :data-state="image.state">
                    <img v-if="image.preview" :src="image.preview" alt="" />
                    <span>
                      {{ image.alt || hostOf(image.url) }}:
                      <template v-if="image.state === 'loading'">wird geladen …</template>
                      <template v-else-if="image.state === 'saved'">bilder/{{ image.name }}</template>
                      <template v-else>nicht übernommen ({{ image.note }}), bleibt als Adresse im Ergebnis</template>
                    </span>
                  </li>
                </ul>
              </div>
            </template>
            <p v-if="ownSearch" class="ai-muted">
              Recherche: Suche des Servers, ohne Modell. „Recherchieren“ schickt nur die Suchanfrage sofort an die Suche
              des Servers, nicht erst mit „Senden“; der Server fragt damit Suchmaschinen im Internet. Die Treffer (Titel,
              Adresse und Ausschnitt, als Markdown) lassen sich hier bearbeiten und gehen angekreuzt mit „Senden“ an das
              gewählte Modell.
            </p>
            <p v-else class="ai-muted">
              {{ researchPlace }} „Recherchieren“ schickt nur die Suchanfrage sofort an Mistral, nicht erst mit „Senden“;
              die Suche berechnet Mistral zusätzlich. Das Ergebnis (Markdown mit Quellen) lässt sich hier bearbeiten und
              geht angekreuzt mit „Senden“ an das gewählte Modell.
            </p>
          </div>
          <div v-show="draft.contextTab === 'shot'" class="ai-context-panel" data-ai="shots" role="tabpanel">
            <div
              class="ai-drop"
              :class="{over: dropOver}"
              data-ai="shot-drop"
              tabindex="0"
              @dragover.prevent="dropOver = true"
              @dragleave="dropOver = false"
              @drop.prevent="dropShot"
            >
              Strg+V fügt ein Bild aus der Zwischenablage ein, oder ein Bild hierher ziehen.
            </div>
            <div class="ai-row">
              <button v-if="canReadClipboard" type="button" class="ai-btn" data-ai="shot-clipboard" @click="clipboardShot">
                Aus der Zwischenablage
              </button>
              <button
                v-if="canCapture"
                type="button"
                class="ai-btn"
                data-ai="shot-capture"
                title="Der Browser fragt, welcher Bildschirm, welches Fenster oder welcher Tab; aufgenommen wird ein einzelnes Bild"
                :disabled="capturing"
                @click="captureShot"
              >
                {{ capturing ? 'Nimmt auf …' : 'Bildschirm aufnehmen …' }}
              </button>
            </div>
            <div v-for="shot in draft.shots" :key="shot.number" class="ai-shot" data-ai="shot" :data-use="shot.use">
              <img :src="shot.preview" :alt="shot.name" />
              <div class="ai-shot-body">
                <label class="ai-check">
                  <input v-model="shot.include" type="checkbox" :disabled="shot.loading || !!shot.error" />
                  <span>
                    {{ shot.name }}
                    <template v-if="shot.loading"> (wird gelesen …)</template>
                    <template v-else-if="shot.error"> ({{ shot.error }})</template>
                    <template v-else-if="shot.loaded">
                      ({{ shot.width }} × {{ shot.height }} Pixel, geht mit {{ Math.max(1, Math.round(shot.loaded.bytes / 1024)) }} kB)
                    </template>
                  </span>
                </label>
                <select v-model="shot.use" data-ai="shot-use" :aria-label="`Wozu ${shot.name} dient`" :disabled="!!shot.error">
                  <option v-for="use in SCREENSHOT_USES" :key="use.id" :value="use.id">{{ use.label }}</option>
                </select>
                <div class="ai-row">
                  <button
                    v-if="saveImage && !shot.stored && !shot.error"
                    type="button"
                    class="ai-btn"
                    data-ai="shot-save"
                    title="Legt den Screenshot in voller Größe in den Ordner bilder/ neben dem Dokument, damit der Vorschlag ihn einbinden kann"
                    :disabled="shot.saving || shot.loading"
                    @click="saveShot(shot)"
                  >
                    {{ shot.saving ? 'Wird abgelegt …' : 'Nach bilder/ legen' }}
                  </button>
                  <span v-if="shot.stored" class="ai-muted" data-ai="shot-stored">liegt als bilder/{{ shot.stored }}</span>
                  <button type="button" class="ai-link" data-ai="shot-remove" @click="removeShot(shot)">Entfernen</button>
                </div>
              </div>
            </div>
            <p class="ai-muted">
              Screenshots bleiben im Browser und gehen nur angekreuzt und erst mit „Senden“ mit, verkleinert als Bild.
              „Inhalt übernehmen“: Was darauf steht, wird übernommen. „Vorbild für die Formatierung“: Das Modell baut
              Aufbau und Gestaltung nach, ohne den Text. „Nach bilder/ legen“ speichert ihn sofort im Space; dann kann der
              Vorschlag ihn einbinden.
            </p>
          </div>
          <div v-show="draft.contextTab === 'format'" class="ai-context-panel" data-ai="format" role="tabpanel">
            <div class="ai-row ai-wishes">
              <button
                v-for="wish in FORMAT_WISHES"
                :key="wish.id"
                type="button"
                class="ai-btn"
                :data-wish="wish.id"
                :aria-pressed="hasWish(wish.text)"
                @click="toggleWish(wish.text)"
              >
                {{ wish.label }}
              </button>
            </div>
            <textarea
              v-model="draft.formatting"
              class="ai-field"
              data-ai="formatting"
              aria-label="Formatierungswünsche"
              rows="3"
              placeholder="Wie das Ergebnis aussehen soll, zum Beispiel: Sicherheitshinweise als Warnkasten, Maße in einer Tabelle"
            />
            <p class="ai-muted">
              Die Wünsche gehen mit „Senden“ mit und gelten wie die Anweisung. Die Knöpfe fügen eine Zeile hinzu oder
              nehmen sie wieder heraus; der Text bleibt änderbar.
            </p>
          </div>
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
          etwa {{ estimateTokens(draftSize).toLocaleString('de-DE') }} Tokens
          {{ draftAttachments ? 'für den Text (geschätzt, ohne die Anhänge: Bilder zählt das Modell nach Größe, PDF nach Seiten)' : '(geschätzt)' }}.
          <template v-if="maxTokens">
            Der Server begrenzt die Antwort auf {{ maxTokens.toLocaleString('de-DE') }} Tokens.
          </template>
        </p>
        <ul v-if="draftHints.length" class="ai-warning" data-ai="hints">
          <li v-for="hint in draftHints" :key="hint">{{ hint }}</li>
        </ul>
        <p v-if="draft.error" class="ai-warning" data-ai="draft-error" role="alert">{{ draft.error }}</p>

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
  buildRequest,
  describeStop,
  diffLines,
  DOCUMENT_CONTEXTS,
  estimateTokens,
  extractProposal,
  FILE_MODES,
  findHints,
  FORMAT_WISHES,
  imageMediaType,
  imagesIn,
  placeInfo,
  type QuickAction,
  type RequestParts,
  requestAttachments,
  requestBody,
  requestSize,
  requestText,
  type RunningRequest,
  type Scope,
  SCOPE_LABELS,
  SCREENSHOT_USES,
  type ScreenshotUse,
  type Source,
  sectionRange,
  sendRequest,
  SYSTEM_PROMPT,
  toBase64,
} from './assistant';
import {type DocumentImage, documentRequest, readDocument} from './documentService';
import {describeMistralError, loadServices, loadSkills, loadSkillText, type OfferedModel, type Skill} from './mistral';
import {
  buildOwnSearchRequest,
  buildResearchRequest,
  describeOwnSearchError,
  OWN_SEARCH_QUERY_LIMIT,
  fetchWebImage,
  researchMarkdown,
  searchRequestBody,
  sendOwnSearch,
  sendSearchRequest,
  webImageExtension,
  webImagesIn,
} from './webSearch';
import {IMAGE_FOLDER, downscaleImage, safeFileName} from './images';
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
/** An image of bilder/ a request can take along although the excerpt does not name it. */
export type FolderImage = {
  /** File name as the image strip shows it. */
  name: string;
  /** The file that is sent, as a document names it: `bilder/foto.jpg`, or its small copy. */
  path: string;
  /** URL of a thumbnail, if there is one. */
  preview?: string;
};
/** A quick action (by its id) to start with a file that is picked already. */
export type AssistantStart = {action: string; file: PickedFile};

const props = defineProps<{
  /** Name of the model as the server reports it, for the line that says where the data goes. */
  model?: string;
  /** The models the server lets a request pick, the default first; a choice is shown for two or more. */
  models?: OfferedModel[];
  /** The model that researches on the web, whatever model is picked (the server's search model). */
  searchModel?: string;
  /** Limit the server sets for the length of an answer, in tokens; 0 or missing when it sets none. */
  maxTokens?: number;
  getContext: () => AssistantContext;
  /** Compiles the document with this source; returns the errors. */
  checkSource: (source: string) => Promise<string[]>;
  /** Replaces a part of the document as one undoable edit; false when the part has changed. */
  applyChange: (from: number, to: number, expected: string, insert: string) => boolean;
  /** Reads an image by its path as written in the document. */
  readImage?: (path: string) => Promise<ArrayBuffer>;
  /** The images of bilder/ as the image strip shows them; offered as further context. */
  folderImages?: FolderImage[];
  /** Opens OpenCloud's file dialog; `onPicked` gets the chosen file. Without it no files are offered. */
  pickFile?: (fileTypes: string[], onPicked: (file: PickedFile) => void) => void;
  /** The server offers Mistral's document service: "Text auslesen" for PDFs and scans. */
  documentService?: boolean;
  /** Stores an image in bilder/ under a free name and returns that name. */
  saveImage?: (name: string, data: ArrayBuffer) => Promise<string>;
  /** The server offers web search: the review dialog can research on the web as context. */
  webSearch?: boolean;
  /**
   * The server has a search of its own (service `search`): the research asks
   * it for hits, without a model. Without it the research goes to Mistral's
   * web search (service `web_search`, an older server).
   */
  ownSearch?: boolean;
  /** The server fetches images the research names (service `web_images`), for bilder/. */
  webImages?: boolean;
  /** Opens the review dialog for this action and file, once; answered with `started`. */
  start?: AssistantStart;
}>();

const emit = defineEmits<{(event: 'close'): void; (event: 'started'): void}>();

const KIND_SETTING = 'typst-editor.aiDocumentKind';
const SKILL_SETTING = 'typst-editor.aiSkill';
const MODEL_SETTING = 'typst-editor.aiModel';
const SCOPES: Scope[] = ['selection', 'section', 'document', 'none'];
// Long side the models work with; larger photos only cost tokens.
const IMAGE_SIDE = 1568;
const IMAGE_LIMIT = 3_500_000;
// Characters of text; bytes of a PDF or of a Word or ODF file.
const TEXT_FILE_LIMIT = 1_000_000;
const PDF_LIMIT = 8_000_000;
const OFFICE_LIMIT = 8_000_000;
const FILE_KINDS = {text: 'Text', office: 'nur der Text, ohne Bilder und Formatierung', image: 'Bild', pdf: 'PDF'};

function modelLabel(model: OfferedModel): string {
  return model.effort ? `${model.id} (Denkaufwand ${model.effort})` : model.id;
}

function rememberedModel(): string {
  try {
    return window.localStorage.getItem(MODEL_SETTING) ?? '';
  } catch {
    // Without storage the choice lasts for this session.
    return '';
  }
}

const storedModel = ref(rememberedModel());
/**
 * The picked model: the one remembered in the browser while the server still
 * lists it, else the server's default. Empty when the server offers no choice.
 */
const modelId = computed({
  get: () => {
    const models = props.models ?? [];
    return (models.find((entry) => entry.id === storedModel.value) ?? models[0])?.id ?? '';
  },
  set: (id: string) => {
    storedModel.value = id;
    try {
      window.localStorage.setItem(MODEL_SETTING, id);
    } catch {
      // See rememberedModel.
    }
  },
});
const pickedModel = computed(() => props.models?.find((entry) => entry.id === modelId.value));

/** Where the data goes; shown in the side panel and in the review dialog. */
const place = computed(() => placeInfo(pickedModel.value ? modelLabel(pickedModel.value) : (props.model ?? '')));
/** Who researches without a search of the server's own: its search model, whatever model is picked. */
const researchPlace = computed(() => `Recherche: ${placeInfo(props.searchModel ?? '')}`.replace(/([^.])$/, '$1.'));
/** The buttons of the review dialog that send at once, named in the note of the panel. */
const immediateNote = computed(() => {
  const buttons = [props.documentService ? '„Text auslesen“' : '', props.webSearch ? '„Recherchieren“' : ''].filter(Boolean);
  if (!buttons.length) return '';
  return buttons.length === 1
    ? `, außer über den Knopf ${buttons[0]} im Prüfdialog, der es ausdrücklich sagt`
    : `, außer über die Knöpfe ${buttons.join(' und ')} im Prüfdialog, die es ausdrücklich sagen`;
});

// Actions that start with a file need OpenCloud's file dialog, those that research the web search.
const actionGroups = computed(() =>
  ACTION_GROUPS.map((group) => ({
    ...group,
    actions: group.actions.filter(
      (action) => (!action.needsFile || !!props.pickFile) && (!action.search || !!props.webSearch),
    ),
  })),
);

const kindContext = (id: string): string => DOCUMENT_CONTEXTS.find((entry) => entry.id === id)?.context ?? '';

function rememberedKind(): string {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(KIND_SETTING);
  } catch {
    // Without storage the choice lasts for this session.
  }
  return DOCUMENT_CONTEXTS.some((entry) => entry.id === stored) ? stored! : '';
}

/** The kind of document whose conventions go along as context; remembered in the browser. */
const documentKind = ref(rememberedKind());

watch(documentKind, (id) => {
  try {
    window.localStorage.setItem(KIND_SETTING, id);
  } catch {
    // See rememberedKind.
  }
});

// --- Skills of the server ---------------------------------------------------------

/**
 * The skills the server delivers, asked for when the assistant opens. While
 * there are none (an older server, a failed request, an empty list) the fixed
 * texts of "Dokumentart" and "Umgang mit den Dateien" stay.
 */
const skills = ref<Skill[] | null>(null);
const skillsError = ref('');

function rememberedSkill(): string {
  try {
    return window.localStorage.getItem(SKILL_SETTING) ?? '';
  } catch {
    // Without storage the choice lasts for this session.
    return '';
  }
}

const storedSkill = ref(rememberedSkill());
/** The chosen skill: the one remembered in the browser while the server still lists it. */
const skillName = computed({
  get: () => (skills.value?.some((entry) => entry.name === storedSkill.value) ? storedSkill.value : ''),
  set: (name: string) => {
    storedSkill.value = name;
    try {
      window.localStorage.setItem(SKILL_SETTING, name);
    } catch {
      // See rememberedSkill.
    }
  },
});
const pickedSkill = computed(() => skills.value?.find((entry) => entry.name === skillName.value));

const skillTexts = new Map<string, Promise<string>>();
/** The text of a skill, asked for once; a failed request is made again with the next choice. */
function skillText(name: string): Promise<string> {
  let loading = skillTexts.get(name);
  if (!loading) {
    loading = loadSkillText(name);
    skillTexts.set(name, loading);
    loading.catch(() => skillTexts.delete(name));
  }
  return loading;
}
const skillFailure = (name: string, err: unknown): string =>
  `Der Skill „${name}“ konnte nicht geladen werden (${err instanceof Error ? err.message : String(err)}). Die Anfrage geht ohne ihn; mit einer neuen Auswahl wird er noch einmal abgerufen.`;

void loadServices()
  .then(async ({services}) => {
    if (!services.includes('skills')) return;
    const list = await loadSkills();
    if (list.length) skills.value = list;
  })
  .catch((err: unknown) => {
    skillsError.value = `Die Skills des Servers konnten nicht geladen werden (${
      err instanceof Error ? err.message : String(err)
    }). Es gelten die festen Texte für „Dokumentart“ und „Umgang mit den Dateien“.`;
  });

// The text is asked for when a skill is chosen, so the dialog has it at hand.
watch(skillName, (name) => {
  skillsError.value = '';
  if (!name) return;
  skillText(name).catch((err: unknown) => {
    if (skillName.value === name) skillsError.value = skillFailure(name, err);
  });
});

const prompt = ref('');
const notice = ref('');
const noticeIsError = ref(false);

function say(text: string, isError = false): void {
  notice.value = text;
  noticeIsError.value = isError;
}

// --- The review dialog -----------------------------------------------------------

type DraftImage = {
  path: string;
  include: boolean;
  loading: boolean;
  error: string;
  loaded?: AssistantImage;
  /** Only for an image of bilder/ the excerpt does not name: its name in the strip and a thumbnail. */
  name?: string;
  preview?: string;
};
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
/** Research on the web as context (only where the server offers it). */
type DraftResearch = {
  /** The search terms; only they go to the research. */
  query: string;
  /** The result, Markdown with sources; editable. */
  text: string;
  include: boolean;
  running: boolean;
  searches: string[];
  sources: Source[];
  /** Images of the result fetched for bilder/: what became of each. */
  images: ResearchImage[];
  savingImages: boolean;
};
type ResearchImage = {
  url: string;
  alt: string;
  state: 'loading' | 'saved' | 'failed';
  /** Name in bilder/ once saved. */
  name?: string;
  note?: string;
  /** Object URL for the thumbnail, revoked with the dialog. */
  preview?: string;
};
/** A screenshot pasted, dropped or taken in the dialog. */
type DraftShot = {
  /** Counts up within the dialog: "Screenshot 1", "Screenshot 2", ... */
  number: number;
  name: string;
  use: ScreenshotUse;
  include: boolean;
  loading: boolean;
  error: string;
  /** Object URL for the thumbnail, revoked with the dialog. */
  preview: string;
  /** The image in full size, as PNG, JPEG, GIF or WebP; for bilder/. */
  original: Blob;
  width: number;
  height: number;
  /** As it goes along (scaled down where large). */
  loaded?: AssistantImage;
  saving: boolean;
  /** Name in bilder/ once stored there. */
  stored?: string;
};
type Draft = {
  research?: DraftResearch;
  /** The tab of the context the dialog shows: a file from OpenCloud, research on the web, screenshots or formatting wishes. */
  contextTab: 'file' | 'web' | 'shot' | 'format';
  shots: DraftShot[];
  /** Formatting wishes, editable; they go along like the instruction. */
  formatting: string;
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
  /** Images of bilder/ the excerpt does not name; they go along only when ticked. */
  more: DraftImage[];
  files: DraftFile[];
  /** How the files are to be converted (FILE_MODES) and its text, editable. */
  fileMode: string;
  fileModeText: string;
  /** The skill of the server (its name, "" for none) and its text, editable; only where the server delivers skills. */
  skill: string;
  skillText: string;
  skillLoading: boolean;
  skillError: string;
  previous?: string;
  error: string;
};

const draft = ref<Draft | null>(null);
const instructionField = ref<HTMLTextAreaElement>();
const researchField = ref<HTMLTextAreaElement>();

function scopeRange(scope: Scope, source: string, selection: Range, anchor: number): Range {
  if (scope === 'document') return {from: 0, to: source.length};
  if (scope === 'section') return sectionRange(source, anchor);
  if (scope === 'selection') return selection;
  return {from: selection.to, to: selection.to};
}

/**
 * The images the dialog offers: those the excerpt names, ticked from the
 * start, and the others of bilder/, to be ticked. An image keeps its state
 * when the excerpt changes.
 */
function offerImages(current: Pick<Draft, 'images' | 'more'>, excerpt: string): void {
  if (!props.readImage) return;
  const previous = [...current.images, ...current.more];
  const kept = (path: string): DraftImage | undefined => previous.find((image) => image.path === path);
  const named = imagesIn(excerpt);
  // An image the excerpt names newly is ticked, also one that was offered among the others before.
  const images = named.map(
    (path) =>
      current.images.find((image) => image.path === path) ??
      Object.assign(kept(path) ?? {path, loading: false, error: ''}, {include: true}),
  );
  const inExcerpt = new Set(named.map((path) => path.replace(/^\.\//, '')));
  const more = (props.folderImages ?? [])
    .filter((image) => !inExcerpt.has(image.path) && !inExcerpt.has(`${IMAGE_FOLDER}/${image.name}`))
    .map((image) => {
      const entry = kept(image.path) ?? {path: image.path, include: false, loading: false, error: ''};
      return Object.assign(entry, {name: image.name, preview: image.preview});
    });
  const paths = (list: DraftImage[]): string => list.map((image) => image.path).join('\n');
  if (paths(images) !== paths(current.images)) current.images = images;
  if (paths(more) !== paths(current.more)) current.more = more;
  // Through the draft, so the dialog follows the reading.
  for (const image of current.images) void loadImage(image);
}

/**
 * Opens the review dialog for a quick action, or for the free instruction.
 * A file that is picked already joins it without the file dialog.
 */
function prepare(action?: QuickAction, picked?: PickedFile): void {
  if (busy.value) return;
  const context = props.getContext();
  const selection = {from: context.from, to: context.to};
  const hasSelection = selection.from !== selection.to;
  const kind = action?.kind ?? 'text';
  const firstError = context.diagnostics.find((entry) => entry.error && entry.offset !== undefined);
  const anchor = kind === 'fix' && !hasSelection && firstError ? firstError.offset! : selection.from;
  const scope: Scope = action?.scope ?? (hasSelection ? 'selection' : kind === 'create' ? 'none' : 'section');
  const range = scopeRange(scope, context.source, selection, anchor);
  const excerpt = context.source.slice(range.from, range.to);
  const extra = prompt.value.trim();
  draft.value = {
    research: props.webSearch
      ? {
          query: action?.search ? extra : '',
          text: '',
          include: false,
          running: false,
          searches: [],
          sources: [],
          images: [],
          savingImages: false,
        }
      : undefined,
    contextTab: action?.search && props.webSearch ? 'web' : props.pickFile ? 'file' : 'shot',
    shots: [],
    formatting: '',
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
    images: [],
    more: [],
    files: [],
    fileMode: action?.fileMode ?? '',
    fileModeText: fileModeText(action?.fileMode ?? ''),
    skill: '',
    skillText: '',
    skillLoading: false,
    skillError: '',
    error: '',
  };
  // The remembered skill; without one, the skill that stands for the file mode of the action.
  const modeSkill = FILE_MODES.find((mode) => mode.id && mode.id === action?.fileMode)?.skill;
  setSkill(skillName.value || (skills.value?.find((entry) => entry.name === modeSkill)?.name ?? ''));
  offerImages(draft.value, scope === 'none' ? '' : excerpt);
  say('');
  void nextTick(() => (action?.search && props.webSearch ? researchField : instructionField).value?.focus());
  if (picked) attachFile(picked);
  else if (action?.needsFile) addFile();
}

function setKind(id: string): void {
  const current = draft.value;
  if (!current) return;
  current.documentKind = id;
  current.context = kindContext(id);
}

/** Chooses the skill of the dialog and fetches its text. */
function setSkill(name: string): void {
  const current = draft.value;
  if (!current) return;
  current.skill = name;
  current.skillText = '';
  current.skillError = '';
  current.skillLoading = !!name;
  if (!name) return;
  const chosen = (): boolean => draft.value === current && current.skill === name;
  skillText(name)
    .then((text) => {
      if (chosen()) current.skillText = text;
    })
    .catch((err: unknown) => {
      if (chosen()) current.skillError = skillFailure(name, err);
    })
    .finally(() => {
      if (chosen()) current.skillLoading = false;
    });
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
  offerImages(current, scope === 'none' ? '' : current.excerpt);
}

async function loadImage(image: DraftImage): Promise<void> {
  if (!image.include || image.loaded || image.loading || !props.readImage) return;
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
  props.pickFile?.(CONTEXT_FILE_TYPES, attachFile);
}

/** Adds a picked file to the open review dialog and reads it. */
function attachFile(picked: PickedFile): void {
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
    if (draft.value === current) current.error = describeMistralError(err, 'ocr');
  } finally {
    file.reading = false;
  }
}

// --- Research on the web as context ----------------------------------------------------

/** The research that runs; one at a time, it belongs to the open dialog. */
let researching: {handle: RunningRequest; aborted: boolean} | undefined;

/**
 * Sends the search terms to the research (the server's own search, or on an
 * older server its search model) and takes the result, Markdown with sources,
 * into the dialog. A request of its own, made on the click and listed in the
 * log.
 */
async function startResearch(): Promise<void> {
  const current = draft.value;
  const research = current?.research;
  if (!current || !research || research.running || !research.query.trim()) return;
  const query = research.query.trim();
  const own = !!props.ownSearch;
  if (own && query.length > OWN_SEARCH_QUERY_LIMIT) {
    current.error = `Die Suchanfrage ist zu lang (${query.length} Zeichen, höchstens ${OWN_SEARCH_QUERY_LIMIT}).`;
    return;
  }
  const ownRequest = buildOwnSearchRequest(query);
  const request = buildResearchRequest(query);
  const entry = record('Recherche', own ? ownRequest : searchRequestBody(request));
  research.running = true;
  research.text = '';
  research.searches = [];
  research.sources = [];
  dropResearchImages(research);
  current.error = '';
  // The server's search runs with the terms as they are; Mistral's model names its own.
  if (own) research.searches.push(query);
  const handle = own
    ? sendOwnSearch(ownRequest)
    : sendSearchRequest(
        request,
        (text) => {
          research.text = text;
        },
        (terms) => research.searches.push(terms),
      );
  const running = {handle, aborted: false};
  researching = running;
  try {
    const answer = await handle.done;
    if (running.aborted) return;
    if (own && !answer.text) {
      entry.outcome = 'keine Treffer';
      current.error = 'Die Suche hat keine Treffer geliefert. Andere Suchbegriffe versuchen.';
      return;
    }
    if (!answer.text.trim()) throw new Error('Die Recherche hat keinen Text geliefert.');
    research.sources = answer.sources ?? [];
    research.text = researchMarkdown(answer.text, research.sources);
    research.include = true;
    entry.outcome = `${research.sources.length} ${research.sources.length === 1 ? 'Quelle' : 'Quellen'}`;
    if (answer.stopReason !== 'stop') {
      entry.outcome += ', unvollständig';
      current.error = 'Die Recherche endete vorzeitig; das Ergebnis ist unvollständig.';
    }
  } catch (err) {
    if (running.aborted) return;
    entry.outcome = 'Fehler';
    research.text = '';
    research.include = false;
    if (draft.value === current) current.error = own ? describeOwnSearchError(err) : describeMistralError(err, 'web_search');
  } finally {
    if (running.aborted) entry.outcome = 'abgebrochen';
    research.running = false;
    if (researching === running) researching = undefined;
  }
}

/** Images (web addresses) the result names and that are not in bilder/ yet. */
const researchLinks = computed(() => {
  const research = draft.value?.research;
  return research && !research.running ? webImagesIn(research.text) : [];
});

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function dropResearchImages(research: DraftResearch): void {
  for (const image of research.images) if (image.preview) URL.revokeObjectURL(image.preview);
  research.images = [];
}

/**
 * Fetches the images the result names through the server (the browser may
 * not read other sites), puts them into bilder/ and writes their names into
 * the result, like "Bilder nach bilder/ legen" for a file that was read.
 * An image that cannot be had stays as its address; the model makes a
 * placeholder of it. One request per image, on the click, listed in the log.
 */
async function saveResearchImages(): Promise<void> {
  const current = draft.value;
  const research = current?.research;
  if (!current || !research || !props.saveImage || research.running || research.savingImages) return;
  const links = webImagesIn(research.text);
  if (!links.length) return;
  research.savingImages = true;
  current.error = '';
  const stem = research.query.trim().split(/\s+/).slice(0, 4).join('-').slice(0, 40) || 'recherche';
  try {
    for (const link of links) {
      const previous = research.images.findIndex((image) => image.url === link.url);
      if (previous >= 0) research.images.splice(previous, 1);
      research.images.push({url: link.url, alt: link.alt, state: 'loading'});
      const image = research.images.at(-1)!;
      const entry = record('Bild aus dem Internet', {url: link.url});
      try {
        const fetched = await fetchWebImage(link.url);
        const index = research.images.filter((other) => other.state === 'saved').length + 1;
        image.name = await props.saveImage(safeFileName(`${stem}-${index}`, webImageExtension(fetched.mediaType)), fetched.data);
        image.preview = URL.createObjectURL(new Blob([fetched.data], {type: fetched.mediaType}));
        image.state = 'saved';
        entry.outcome = `bilder/${image.name}, ${Math.round(fetched.data.byteLength / 1024)} kB`;
        research.text = research.text.split(`](${link.url})`).join(`](bilder/${image.name})`);
      } catch (err) {
        image.state = 'failed';
        image.note = err instanceof Error ? err.message : String(err);
        entry.outcome = `Fehler: ${image.note}`;
      }
    }
  } finally {
    research.savingImages = false;
  }
}

/** Stops the research; its partial result is dropped. */
function abortResearch(): void {
  const running = researching;
  const research = draft.value?.research;
  if (!running) return;
  running.aborted = true;
  running.handle.abort();
  researching = undefined;
  if (research) {
    research.running = false;
    research.text = '';
    research.include = false;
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

// --- Screenshots and formatting wishes -------------------------------------------------

/** Formats a model reads as an image; others are converted to PNG. */
const SHOT_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const SHOT_EXTENSIONS: Record<string, string> = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp'};

const canReadClipboard = typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function';
const canCapture = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
const capturing = ref(false);
const dropOver = ref(false);

/** The screenshots that go along, for the label of the tab "Screenshot". */
const includedShots = computed(() => draft.value?.shots.filter((shot) => shot.include && !shot.error).length ?? 0);

async function toPng(bitmap: ImageBitmap): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas not available');
  context.drawImage(bitmap, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('PNG encoding failed');
  return blob;
}

/** Adds an image to the open dialog as a screenshot and shows the tab "Screenshot". */
async function addShot(blob: Blob): Promise<void> {
  const current = draft.value;
  if (!current) return;
  const number = (current.shots.at(-1)?.number ?? 0) + 1;
  current.contextTab = 'shot';
  current.shots.push({
    number,
    name: `Screenshot ${number}`,
    use: 'inhalt',
    include: true,
    loading: true,
    error: '',
    preview: URL.createObjectURL(blob),
    original: blob,
    width: 0,
    height: 0,
    saving: false,
  });
  // The reactive entry, so the loaded image shows.
  const shot = current.shots.at(-1)!;
  try {
    const bitmap = await createImageBitmap(blob);
    try {
      shot.width = bitmap.width;
      shot.height = bitmap.height;
      if (!SHOT_TYPES.includes(blob.type)) shot.original = await toPng(bitmap);
    } finally {
      bitmap.close();
    }
    const original = await shot.original.arrayBuffer();
    const small = await downscaleImage(original, IMAGE_SIDE);
    const data = small ?? original;
    if (data.byteLength > IMAGE_LIMIT) throw new Error('zu groß');
    shot.loaded = {
      name: shot.name,
      mediaType: small ? 'image/jpeg' : shot.original.type,
      data: toBase64(data),
      bytes: data.byteLength,
    };
  } catch (err) {
    shot.include = false;
    shot.error = `nicht lesbar: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    shot.loading = false;
  }
}

function imagesOf(data: DataTransfer | null): File[] {
  return [...(data?.files ?? [])].filter((file) => file.type.startsWith('image/'));
}

/**
 * Ctrl+V anywhere in the dialog: an image of the clipboard becomes a
 * screenshot. Into a text field, text that comes along (as from Word) is
 * pasted as text.
 */
function pasteShot(event: ClipboardEvent): void {
  const images = imagesOf(event.clipboardData);
  if (!images.length) return;
  const target = event.target as HTMLElement | null;
  const textField = target?.matches('textarea, input');
  if (textField && event.clipboardData?.types.includes('text/plain')) return;
  event.preventDefault();
  for (const image of images) void addShot(image);
}

function dropShot(event: DragEvent): void {
  dropOver.value = false;
  for (const image of imagesOf(event.dataTransfer)) void addShot(image);
}

async function clipboardShot(): Promise<void> {
  const current = draft.value;
  if (!current) return;
  current.error = '';
  try {
    let found = false;
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((entry) => entry.startsWith('image/'));
      if (!type) continue;
      found = true;
      await addShot(await item.getType(type));
    }
    if (!found) current.error = 'In der Zwischenablage liegt kein Bild.';
  } catch {
    current.error = 'Der Browser gibt die Zwischenablage nicht frei. Mit Strg+V im Dialog geht es auch.';
  }
}

/** Takes one picture of a screen, window or tab the user picks in the browser's dialog. */
async function captureShot(): Promise<void> {
  const current = draft.value;
  if (!current || capturing.value) return;
  current.error = '';
  capturing.value = true;
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({video: true, audio: false});
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    // The first frame may still be empty.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context || !canvas.width) throw new Error('kein Bild');
    context.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('kein Bild');
    if (draft.value === current) await addShot(blob);
  } catch (err) {
    // Cancelled in the browser's dialog: nothing to say.
    if (!(err instanceof DOMException && err.name === 'NotAllowedError') && draft.value === current) {
      current.error = `Der Bildschirm konnte nicht aufgenommen werden: ${err instanceof Error ? err.message : String(err)}`;
    }
  } finally {
    for (const track of stream?.getTracks() ?? []) track.stop();
    capturing.value = false;
  }
}

/** Stores the screenshot in full size in bilder/, so the suggestion can embed it. */
async function saveShot(shot: DraftShot): Promise<void> {
  const current = draft.value;
  if (!current || !props.saveImage || shot.saving || shot.stored) return;
  shot.saving = true;
  current.error = '';
  try {
    const extension = SHOT_EXTENSIONS[shot.original.type] ?? 'png';
    shot.stored = await props.saveImage(safeFileName(`screenshot-${shot.number}`, extension), await shot.original.arrayBuffer());
  } catch (err) {
    if (draft.value === current) {
      current.error = `Der Screenshot konnte nicht abgelegt werden: ${err instanceof Error ? err.message : String(err)}`;
    }
  } finally {
    shot.saving = false;
  }
}

function removeShot(shot: DraftShot): void {
  const current = draft.value;
  if (!current) return;
  URL.revokeObjectURL(shot.preview);
  current.shots = current.shots.filter((entry) => entry !== shot);
}

function dropShots(current: Draft): void {
  for (const shot of current.shots) URL.revokeObjectURL(shot.preview);
}

const wishLines = (text: string): string[] => text.split('\n').map((line) => line.trim());

function hasWish(text: string): boolean {
  return !!draft.value && wishLines(draft.value.formatting).includes(text);
}

/** Adds the wish as a line of its own, or takes it out again. */
function toggleWish(text: string): void {
  const current = draft.value;
  if (!current) return;
  const lines = current.formatting.split('\n').filter((line) => line.trim());
  current.formatting = (
    hasWish(text) ? lines.filter((line) => line.trim() !== text) : [...lines, text]
  ).join('\n');
}

/** What the dialog shows, as the parts of the request. */
const draftParts = computed((): RequestParts | null => {
  const current = draft.value;
  if (!current) return null;
  return {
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
    folderImages: current.more.flatMap((image) => (image.include && image.loaded ? [image.loaded] : [])),
    files: current.files
      .filter((file) => file.include && !!file.loaded && (file.kind === 'text' || file.kind === 'office' || !!file.read))
      .map((file) => ({name: file.name, text: file.text})),
    documents: sentFiles(current, 'pdf')
      .filter((file) => !file.read)
      .map((file) => file.loaded!),
    // The fixed texts only where the server delivers no skills.
    context: !skills.value && current.documentKind ? current.context : '',
    // Only with a file that goes along.
    fileMode:
      !skills.value && current.fileMode && current.files.some((file) => file.include && !!file.loaded)
        ? current.fileModeText
        : '',
    skill: skills.value && current.skill && !current.skillLoading ? {name: current.skill, text: current.skillText} : undefined,
    research: current.research?.include && !current.research.running ? current.research.text : '',
    screenshots: current.shots
      .filter((shot) => shot.include && !!shot.loaded)
      .map((shot) => ({image: shot.loaded!, use: shot.use, stored: shot.stored})),
    formatting: current.formatting,
  };
});
function sentFiles(current: Draft, ...kinds: Array<DraftFile['kind']>): DraftFile[] {
  return current.files.filter((file) => kinds.includes(file.kind) && file.include && !!file.loaded);
}
const draftRequest = computed(() =>
  draftParts.value ? buildRequest(draftParts.value, modelId.value || undefined) : null,
);
/** The request as it goes over the wire. */
const draftText = computed(() => (draftRequest.value ? requestText(requestBody(draftRequest.value)) : ''));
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
    !draft.value.skillLoading &&
    ![...draft.value.images, ...draft.value.more].some((image) => image.loading) &&
    !draft.value.files.some((file) => file.loading || file.reading) &&
    !draft.value.research?.running &&
    !draft.value.research?.savingImages &&
    !draft.value.shots.some((shot) => shot.loading || shot.saving),
);

// The images offered follow the excerpt, also after it was edited, and the folder bilder/.
watch([() => draft.value?.excerpt, () => props.folderImages], ([excerpt]) => {
  const current = draft.value;
  if (current && excerpt !== undefined) offerImages(current, current.scope === 'none' ? '' : excerpt);
});

/** The files that go along, for the label of the tab "Datei". */
const includedFiles = computed(() => draft.value?.files.filter((file) => file.include && !file.error).length ?? 0);

function cancelDraft(): void {
  abortResearch();
  if (draft.value?.research) dropResearchImages(draft.value.research);
  if (draft.value) dropShots(draft.value);
  draft.value = null;
}

// --- The log of this session --------------------------------------------------------

type LogEntry = {id: number; time: string; kind: string; text: string; outcome: string};
const log = ref<LogEntry[]>([]);

function record(kind: string, body: object): LogEntry {
  log.value.unshift({
    id: log.value.length + 1,
    time: new Date().toLocaleTimeString('de-DE'),
    kind,
    text: requestText(body),
    outcome: '',
  });
  // The reactive entry, so a later outcome shows.
  return log.value[0]!;
}

// --- Sending and the answer ------------------------------------------------------------

type Run = {text: string; handle?: RunningRequest; aborted: boolean};
type Result = {
  note: string;
  /** The sources of the research that went along. */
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
  // Read before the dialog closes: it hangs on it.
  const request = draftRequest.value;
  if (!current || !request || !canSend.value || run.value) return;
  draft.value = null;
  result.value = null;
  documentKind.value = current.documentKind;
  const entry = record('Anfrage', requestBody(request));
  const running: Run = reactive({text: '', aborted: false});
  run.value = running;
  const onText = (text: string): void => {
    running.text = text;
  };
  try {
    running.handle = sendRequest(request, onText);
    const answer = await running.handle.done;
    if (running.aborted) return;
    entry.outcome = 'beantwortet';
    const {proposal, note} = extractProposal(answer.text);
    result.value = {
      note,
      sources: current.research?.include ? current.research.sources : [],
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
    say(describeMistralError(err, 'chat'), true);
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
    instruction: current.compileErrors.length
      ? `Der Vorschlag kompiliert nicht. Behebe diese Meldungen des Typst-Compilers:\n${current.compileErrors.map((line) => `- ${line}`).join('\n')}`
      : '',
    previous: current.proposal,
    error: '',
  };
  void nextTick(() => instructionField.value?.focus());
}

// An action the editor hands over with its file ("Neu aus Vorlage"): the
// review dialog opens as after a click on the action, the file dialog stays
// closed. Nothing is sent.
watch(
  () => props.start,
  (start) => {
    if (!start) return;
    emit('started');
    const action = ACTION_GROUPS.flatMap((group) => group.actions).find((entry) => entry.id === start.action);
    if (action) prepare(action, start.file);
  },
  {immediate: true},
);

onBeforeUnmount(() => {
  if (draft.value?.research) dropResearchImages(draft.value.research);
  if (draft.value) dropShots(draft.value);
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

.ai-kind {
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

.ai-research-query {
  display: flex;
  flex: 0 0 100%;
  flex-direction: column;
  gap: 2px;
  color: var(--te-muted);
  font-size: 12px;
}

.ai-research-images {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ai-drop {
  box-sizing: border-box;
  flex: 0 0 100%;
  padding: 10px;
  border: 1px dashed var(--te-border);
  border-radius: var(--te-radius);
  color: var(--te-muted);
  text-align: center;
}
.ai-drop.over,
.ai-drop:focus {
  border-color: var(--te-accent);
  color: var(--te-text);
}
[data-ai='shots'] > .ai-row,
[data-ai='format'] > .ai-row {
  flex: 0 0 100%;
}
.ai-shot {
  display: flex;
  flex: 0 0 100%;
  gap: 8px;
  align-items: flex-start;
}
.ai-shot img {
  width: 96px;
  max-height: 72px;
  object-fit: contain;
  border: 1px solid var(--te-border);
  border-radius: 3px;
  background: var(--te-bg);
  flex: none;
}
.ai-shot-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.ai-shot-body select {
  align-self: flex-start;
}
.ai-wishes {
  flex-wrap: wrap;
  gap: 4px;
}
.ai-wishes .ai-btn[aria-pressed='true'] {
  border-color: var(--te-accent);
  font-weight: 600;
}
.ai-image-list {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 12px;
}
.ai-image-list li {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 0;
  overflow-wrap: anywhere;
}
.ai-image-list li[data-state='failed'] {
  color: var(--te-muted);
}
.ai-image-list img {
  width: 40px;
  height: 40px;
  object-fit: cover;
  border: 1px solid var(--te-border);
  border-radius: 3px;
  flex: none;
}
[data-ai='research'] > .ai-row,
[data-ai='research'] > .ai-check {
  flex: 0 0 100%;
}

.ai-tabs {
  display: flex;
  flex: 0 0 100%;
  gap: 2px;
  border-bottom: 1px solid var(--te-border);
}

.ai-tab {
  margin-bottom: -1px;
  padding: 4px 12px;
  border: 1px solid transparent;
  border-radius: var(--te-radius) var(--te-radius) 0 0;
  background: none;
  color: var(--te-muted);
  font: inherit;
  cursor: pointer;
}

.ai-tab[aria-selected='true'] {
  border-color: var(--te-border);
  border-bottom-color: var(--te-bg);
  background: var(--te-bg);
  color: var(--te-text);
  font-weight: 600;
}

.ai-context-panel {
  display: flex;
  flex: 0 0 100%;
  flex-wrap: wrap;
  gap: 4px 12px;
  min-width: 0;
}

.ai-context-panel > .ai-field,
.ai-context-panel > .ai-muted {
  flex: 0 0 100%;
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

.ai-picks {
  display: flex;
  flex: 0 0 100%;
  flex-direction: column;
  gap: 2px;
  max-height: 200px;
  overflow-y: auto;
}
.ai-pick {
  align-items: center;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.ai-pick img,
.ai-pick-blank {
  width: 40px;
  height: 40px;
  object-fit: cover;
  border: 1px solid var(--te-border);
  border-radius: 3px;
  flex: none;
}
.ai-pick-blank {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--te-muted);
}

.ai-file {
  display: flex;
  flex: 0 0 100%;
  flex-direction: column;
  gap: 2px;
}

fieldset[data-ai='diagnostics'] .ai-check,
[data-ai='files'] .ai-check,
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
[data-ai='files'] .ai-file > .ai-check {
  flex: none;
}
</style>
