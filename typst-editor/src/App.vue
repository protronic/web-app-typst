<template>
  <div class="typst-editor" :data-language-server="languageServerStatus">
    <!-- Groups from left to right: Verlauf, Formatierung, Einfügen, then the
         status, then Ansicht, Dokument/Export and Info. The bar wraps; in a
         narrow container the labelled buttons shrink to their icon. -->
    <header class="toolbar">
      <span class="app-label">Typst</span>
      <template v-if="!isReadOnly && !viewMode">
        <div class="toolbar-group" role="group" aria-label="Verlauf">
          <button
            type="button"
            class="tb-btn"
            title="Rückgängig"
            aria-label="Rückgängig"
            @click="runUndo"
          >
            <ToolbarIcon name="undo" />
          </button>
          <button
            type="button"
            class="tb-btn"
            title="Wiederholen"
            aria-label="Wiederholen"
            @click="runRedo"
          >
            <ToolbarIcon name="redo" />
          </button>
        </div>
        <div class="toolbar-group" role="group" aria-label="Formatierung">
          <button
            type="button"
            class="tb-btn"
            title="Überschrift"
            aria-label="Überschrift"
            @click="insertLinePrefix('= ')"
          >
            <ToolbarIcon name="heading" />
          </button>
          <button
            type="button"
            class="tb-btn"
            title="Fett"
            aria-label="Fett"
            @click="wrapSelection('*')"
          >
            <ToolbarIcon name="bold" />
          </button>
          <button
            type="button"
            class="tb-btn"
            title="Kursiv"
            aria-label="Kursiv"
            @click="wrapSelection('_')"
          >
            <ToolbarIcon name="italic" />
          </button>
          <button
            type="button"
            class="tb-btn"
            title="Code"
            aria-label="Code"
            @click="wrapSelection('`')"
          >
            <ToolbarIcon name="code" />
          </button>
          <button
            type="button"
            class="tb-btn"
            title="Liste"
            aria-label="Liste"
            @click="insertLinePrefix('- ')"
          >
            <ToolbarIcon name="list" />
          </button>
          <button
            type="button"
            class="tb-btn"
            title="Nummerierte Liste"
            aria-label="Nummerierte Liste"
            @click="insertLinePrefix('+ ')"
          >
            <ToolbarIcon name="listOrdered" />
          </button>
          <button
            type="button"
            class="tb-btn format-document"
            title="Dokument formatieren (Shift+Alt+F)"
            aria-label="Dokument formatieren (Shift+Alt+F)"
            :disabled="languageServerStatus !== 'ready'"
            @click="formatCurrentDocument"
          >
            <ToolbarIcon name="format" />
          </button>
        </div>
        <div
          class="toolbar-group insert-group"
          role="group"
          aria-label="Einfügen"
          @keydown.esc="closeInsertMenu"
        >
          <button
            type="button"
            class="tb-btn"
            title="Link"
            aria-label="Link"
            @click="insertSnippet('#link(&quot;https://&quot;)[', ']')"
          >
            <ToolbarIcon name="link" />
          </button>
          <button
            type="button"
            class="tb-btn"
            title="Wiki-Link zu einer .typ-Datei"
            aria-label="Wiki-Link zu einer .typ-Datei"
            @click="insertSnippet('#link(&quot;seite.typ&quot;)[', ']')"
          >
            <ToolbarIcon name="wikiLink" />
          </button>
          <button
            type="button"
            class="tb-btn"
            title="Formel"
            aria-label="Formel"
            @click="wrapSelection('$ ', ' $')"
          >
            <ToolbarIcon name="formula" />
          </button>
          <button
            ref="insertToggle"
            type="button"
            class="tb-btn-text insert-toggle"
            title="Baustein der Vorlage für Arbeitsanweisungen einfügen"
            aria-label="Baustein einfügen"
            aria-haspopup="menu"
            :aria-expanded="insertMenuOpen"
            @click="insertMenuOpen = !insertMenuOpen"
          >
            <ToolbarIcon name="block" />
            <span class="tb-label">Baustein</span>
            <ToolbarIcon name="caretDown" class="tb-caret" />
          </button>
          <button
            type="button"
            class="tb-btn help-toggle"
            title="Kurzhilfe zu den Bausteinen"
            aria-label="Kurzhilfe zu den Bausteinen"
            @click="helpOpen = true"
          >
            <ToolbarIcon name="help" />
          </button>
          <template v-if="insertMenuOpen">
            <div class="menu-backdrop" @pointerdown="insertMenuOpen = false" />
            <div class="insert-menu" role="menu" aria-label="Bausteine">
              <button
                v-for="block in insertBlocks"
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
      </template>
      <span v-if="statusText" class="status-hint" :class="{error: compileFailed}" role="status">
        {{ statusText }}
      </span>
      <span v-else-if="missingFonts.length" class="status-hint font-warning" :title="fontWarningTitle">
        Schrift fehlt: {{ missingFonts.join(', ') }}
      </span>
      <span v-if="languageServerStatus === 'error'" class="status-hint language-server-warning" role="status">
        {{ LANGUAGE_SERVER_ERROR_MESSAGE }}
      </span>
      <span class="spacer" />
      <!-- Reserved: the people present (#3) go here, as their own
           .toolbar-group before the assistant. -->
      <div
        v-if="assistantOffered && !isReadOnly && !viewMode"
        class="toolbar-group"
        role="group"
        aria-label="Assistent"
      >
        <button
          type="button"
          class="tb-btn-text"
          title="KI-Assistent: Schreib- und Typst-Hilfe"
          aria-label="Assistent"
          :aria-pressed="assistantOpen"
          @click="assistantOpen = !assistantOpen"
        >
          <ToolbarIcon name="assistant" />
          <span class="tb-label">Assistent</span>
        </button>
      </div>
      <!-- Editing together: only with a session that has a connection to
           report or people in the room. -->
      <div
        v-if="connection || collaborators.length"
        class="toolbar-group collab-status"
        role="group"
        aria-label="Zusammenarbeit"
      >
        <span
          v-if="connection"
          class="collab-connection"
          :class="connection.state"
          :data-collab-status="connection.state"
          :title="connection.hint"
          role="status"
        >
          <span class="collab-dot" aria-hidden="true"></span>
          <span class="tb-label">{{ connection.label }}</span>
        </span>
        <ul v-if="collaborators.length" class="collab-people" aria-label="Anwesende">
          <li
            v-for="person in collaborators"
            :key="person.id"
            class="collab-person"
            :style="{backgroundColor: person.color}"
            :title="person.isSelf ? `${person.name} (Sie)` : person.name"
            :aria-label="person.isSelf ? `${person.name} (Sie)` : person.name"
          >
            {{ collaboratorInitials(person.name) }}
          </li>
        </ul>
      </div>
      <!-- Presentations only; also for reading and for read-only files. -->
      <div v-if="presentationActive" class="toolbar-group" role="group" aria-label="Vorführen">
        <button
          type="button"
          class="tb-btn-text present-button"
          title="Präsentation im Vollbild vorführen, eine Folie pro Bildschirm"
          aria-label="Vorführen"
          :disabled="!previewPages"
          @click="startPresentation"
        >
          <ToolbarIcon name="present" />
          <span class="tb-label">Vorführen</span>
        </button>
      </div>
      <!-- A toggle for the image strip (#9) belongs into this group. -->
      <div v-if="!isReadOnly" class="toolbar-group" role="group" aria-label="Ansicht">
        <button
          type="button"
          class="tb-btn-text"
          :title="viewMode ? 'Zum Bearbeiten wechseln' : 'Zum Lesemodus wechseln'"
          :aria-label="viewMode ? 'Bearbeiten' : 'Lesemodus'"
          @click="toggleViewMode"
        >
          <ToolbarIcon :name="viewMode ? 'edit' : 'read'" />
          <span class="tb-label">{{ viewMode ? 'Bearbeiten' : 'Lesemodus' }}</span>
        </button>
      </div>
      <div class="toolbar-group" role="group" aria-label="Dokument und Export">
        <button
          v-if="canCreateDocument"
          type="button"
          class="tb-btn-text"
          title="Neue Arbeitsanweisung, Prüfanleitung oder Präsentation aus der Vorlage anlegen"
          aria-label="Neu aus Vorlage"
          @click="openNewDocument"
        >
          <ToolbarIcon name="newDocument" />
          <span class="tb-label">Neu aus Vorlage</span>
        </button>
        <button
          type="button"
          class="tb-btn-text"
          title="Als PDF nach OpenCloud exportieren"
          aria-label="Als PDF nach OpenCloud exportieren"
          :disabled="!ready || exporting"
          @click="exportPdf"
        >
          <ToolbarIcon name="pdf" />
          <span class="tb-label">PDF</span>
        </button>
        <button
          v-if="!isReadOnly"
          type="button"
          class="tb-btn-text primary"
          title="In OpenCloud speichern"
          aria-label="In OpenCloud speichern"
          :disabled="!ready || saving"
          @click="saveToOpenCloud"
        >
          <ToolbarIcon name="save" />
          <span class="tb-label">Speichern</span>
        </button>
        <span v-else class="status-hint">Schreibgeschützt</span>
      </div>
      <button
        type="button"
        class="tb-btn"
        title="Über Typst Editor"
        aria-label="Über Typst Editor"
        @click="aboutOpen = true"
      >
        <ToolbarIcon name="info" />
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
              :aria-label="stripCollapsed ? 'Bilderleiste ausklappen' : 'Bilderleiste einklappen'"
              :aria-expanded="!stripCollapsed"
              @click="stripCollapsed = !stripCollapsed"
            >
              <ToolbarIcon :name="stripCollapsed ? 'caretRight' : 'caretDown'" />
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
              aria-label="Bilderliste neu laden"
              @click="refreshImages()"
            >
              <ToolbarIcon name="refresh" />
            </button>
            <button
              v-if="!stripCollapsed && canFetchImage"
              type="button"
              class="tb-btn image-strip-fetch"
              :title="`Ein Bild, das schon in OpenCloud liegt, nach ${IMAGE_FOLDER}/ kopieren; das Original bleibt, wo es ist`"
              :disabled="!!imageBusy"
              @click="fetchImage"
            >
              Aus OpenCloud holen …
            </button>
            <button
              v-if="!stripCollapsed && canSuggestNames && nameableImages.length"
              type="button"
              class="tb-btn image-strip-fetch image-strip-names"
              title="Sprechende Namen für Bilder mit Kamera- oder Bildschirmfoto-Namen, aus dem Text im Bild (Dokumentendienst)"
              :disabled="!!imageBusy"
              @click="openNameDialog"
            >
              Namen vorschlagen …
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
            <span v-else-if="stripNotice" class="status-hint image-strip-notice" role="status">
              {{ stripNotice }}
            </span>
          </div>
          <div v-if="stripCollapsed" hidden />
          <div v-else-if="images.length" class="image-strip-list">
            <button
              v-for="image in images"
              :key="image.path"
              type="button"
              class="image-tile"
              :class="{used: image.used, unsupported: !image.supported, video: image.video}"
              :title="imageTitle(image)"
              :data-name="image.name"
              aria-haspopup="menu"
              @click="openImageMenu(image, $event)"
            >
              <img
                v-if="thumbnails[thumbnailKey(image)]"
                :src="thumbnails[thumbnailKey(image)]"
                alt=""
                draggable="false"
              />
              <span v-else class="image-tile-blank" aria-hidden="true">
                <ToolbarIcon :name="image.video ? 'video' : 'image'" />
              </span>
              <span
                v-if="image.video && thumbnails[thumbnailKey(image)]"
                class="image-tile-play"
                role="img"
                aria-label="Video"
              >
                <ToolbarIcon name="video" />
              </span>
              <span
                v-if="image.used"
                class="image-tile-badge"
                role="img"
                aria-label="im Dokument verwendet"
              >
                <ToolbarIcon name="check" />
              </span>
              <span v-else-if="!image.supported" class="image-tile-badge warn" aria-hidden="true">
                <ToolbarIcon name="warning" />
              </span>
              <span class="image-tile-name">{{ image.name }}</span>
            </button>
          </div>
          <p v-else class="image-strip-empty">
            Noch keine Bilder im Ordner „{{ IMAGE_FOLDER }}“ neben dem Dokument. Fotos über die
            OpenCloud-App dorthin laden, ein Bildschirmfoto mit Strg+V einfügen oder eine Bilddatei
            in den Editor ziehen. In Präsentationen gehen auch Videos (MP4).
          </p>
          <template v-if="imageMenu">
            <div class="menu-backdrop" @pointerdown="imageMenu = null" />
            <div
              ref="imageMenuElement"
              class="insert-menu image-menu"
              role="menu"
              :aria-label="imageMenu.image.name"
              :style="{left: `${imageMenu.left}px`, bottom: `${imageMenu.bottom}px`}"
              @keydown.esc.stop="closeImageMenu(true)"
            >
              <template v-if="imageMenu.image.video">
                <button type="button" role="menuitem" data-as="videofolie" @click="onImageChoice(true)">
                  Als Videofolie
                </button>
                <button type="button" role="menuitem" data-as="video" @click="onImageChoice(false)">
                  Nur das Video
                </button>
              </template>
              <template v-else>
                <button type="button" role="menuitem" data-as="schritt" @click="onImageChoice(true)">
                  Als Schritt mit Foto
                </button>
                <button type="button" role="menuitem" data-as="bild" @click="onImageChoice(false)">
                  Nur das Bild
                </button>
              </template>
              <button
                v-if="canRenameImages"
                type="button"
                role="menuitem"
                data-as="umbenennen"
                @click="openRenameDialog"
              >
                Umbenennen …
              </button>
            </div>
          </template>
        </section>
      </div>
      <div
        v-show="!viewMode"
        class="pane-divider"
        role="separator"
        aria-orientation="vertical"
        aria-label="Teilung anpassen"
        :aria-valuenow="Math.round(editorPct)"
        tabindex="0"
        title="Teilung anpassen (Pfeiltasten links/rechts)"
        @keydown.left.prevent="nudgeDivider(-2)"
        @keydown.right.prevent="nudgeDivider(2)"
        @pointerdown="onDividerDown"
        @pointermove="onDividerMove"
        @pointerup="onDividerUp"
        @pointercancel="onDividerUp"
      />
      <div class="preview-pane" :class="{reading: viewMode}">
        <div v-if="compileError" class="error-banner">{{ compileError }}</div>
        <!-- Opened with "Präsentation vorführen": fullscreen needs a click. -->
        <div v-if="presentOffer && ready" class="present-offer" role="status">
          <template v-if="presentationActive">
            <button
              type="button"
              class="tb-btn-text primary present-start"
              :disabled="!previewPages"
              @click="startPresentation"
            >
              <ToolbarIcon name="present" />
              Vorführung starten
            </button>
            <span>
              Vollbild, eine Folie pro Bildschirm. Weiter mit Pfeiltasten, Leertaste oder Klick,
              Ende mit Esc.
            </span>
          </template>
          <template v-else>
            <span>
              Dieses Dokument verwendet die Präsentationsvorlage ({{ PRESENTATION_PATH }}) nicht
              und lässt sich nicht vorführen. Es wird in der Leseansicht gezeigt.
            </span>
            <button type="button" class="tb-btn-text" @click="presentOffer = false">Schließen</button>
          </template>
        </div>
        <div v-if="!ready" class="boot-hint">
          <span class="boot-spinner" aria-hidden="true" />
          <strong>Typst wird vorbereitet …</strong>
          <span>
            Der Typst-Compiler (~28&nbsp;MB) wird beim ersten Öffnen heruntergeladen und danach
            aus dem Browser-Cache geladen.
          </span>
        </div>
        <div class="preview-zoom" role="group" aria-label="Vorschau-Zoom">
          <button
            type="button"
            title="Verkleinern"
            aria-label="Vorschau verkleinern"
            @click="zoomPreview(-1)"
          >
            <ToolbarIcon name="zoomOut" />
          </button>
          <span>{{ Math.round(previewZoom * 100) }}%</span>
          <button
            type="button"
            title="Vergrößern"
            aria-label="Vorschau vergrößern"
            @click="zoomPreview(1)"
          >
            <ToolbarIcon name="zoomIn" />
          </button>
        </div>
        <div ref="previewElement" class="typst-preview" :style="previewStyle" />
      </div>
      <!-- One panel per document: draft and suggestion refer to its text. -->
      <AssistantPanel
        v-if="assistantOpen && assistantOffered && !isReadOnly && !viewMode"
        :key="resource?.id ?? resource?.path"
        :model="assistantModel"
        :models="assistantModels"
        :search-model="assistantSearchModel"
        :max-tokens="assistantMaxTokens"
        :get-context="assistantContext"
        :check-source="checkSource"
        :apply-change="applyAssistantChange"
        :read-image="readAssistantImage"
        :folder-images="assistantImages"
        :pick-file="pickAssistantFile"
        :document-service="assistantServices.includes('ocr')"
        :save-image="canUploadImages ? storeAssistantImage : undefined"
        :web-search="assistantServices.includes('search') || assistantServices.includes('web_search')"
        :own-search="assistantServices.includes('search')"
        :web-images="assistantServices.includes('web_images')"
        :start="assistantStart"
        @started="assistantStart = undefined"
        @close="assistantOpen = false"
      />
      <PresentMode
        v-if="presentation"
        :svg="presentation.svg"
        :start="presentation.start"
        :videos="presentation.videos"
        :load-video="loadPresentationVideo"
        @close="presentation = null"
      />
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
            <dt>Lizenzen</dt>
            <dd>
              Typst Editor: MIT<br />
              <a :href="thirdPartyLicensesUrl" target="_blank" rel="noopener">
                Lizenzen der mitgelieferten Bestandteile
              </a>
            </dd>
            <template v-if="sharedTemplates()">
              <dt>Vorlagen</dt>
              <dd>Space „{{ sharedTemplates() }}“</dd>
            </template>
          </dl>
          <div class="about-actions">
            <button type="button" @click="aboutOpen = false">Schließen</button>
          </div>
        </div>
      </div>
      <div v-if="helpOpen" class="about-backdrop" @pointerdown.self="helpOpen = false">
        <div class="about-dialog help-dialog" role="dialog" aria-label="Kurzhilfe zu den Bausteinen">
          <h2>{{ helpTitle }}</h2>
          <p>
            Über „Baustein“ kommt ein Baustein unter den Absatz, in dem die Schreibmarke steht. Der
            markierte Platzhalter wird direkt überschrieben; Text steht immer zwischen eckigen
            Klammern.
          </p>
          <dl class="help-list">
            <template v-for="entry in helpEntries" :key="entry.name">
              <dt>{{ entry.name }}</dt>
              <dd>
                {{ entry.purpose }}
                <code>{{ entry.example }}</code>
              </dd>
            </template>
          </dl>
          <p>
            Logo, Farben und Kopf aller Dokumente legt die Vorlage im Space
            <template v-if="sharedTemplates()">„{{ sharedTemplates() }}“</template>
            fest:
            <code>{{ TEMPLATE_PATH }}</code>
            <template v-if="presentationActive">
              , Deckblatt und Folien der Präsentationen:
              <code>{{ PRESENTATION_PATH }}</code>
            </template>
          </p>
          <div class="about-actions">
            <button type="button" @click="helpOpen = false">Schließen</button>
          </div>
        </div>
      </div>
      <div v-if="newDoc.open" class="about-backdrop" @pointerdown.self="closeNewDocument">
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
              <template v-if="newDocTemplates.length">
                <optgroup label="Mitgeliefert">
                  <option v-for="kind in DOCUMENT_KINDS" :key="kind.art">{{ kind.art }}</option>
                </optgroup>
                <optgroup label="Eigene Vorlagen aus dem Space">
                  <option v-for="entry in newDocTemplates" :key="entry.path" :value="entry.path">{{ entry.name }}</option>
                </optgroup>
              </template>
              <template v-else>
                <option v-for="kind in DOCUMENT_KINDS" :key="kind.art">{{ kind.art }}</option>
              </template>
            </select>
          </label>
          <!-- v-pre: the braces of the placeholders are shown as they are. -->
          <p v-pre class="new-dialog-hint">
            Eigene Vorlagen: Musterdokumente im Space unter /vorlagen/muster/ erscheinen hier.
            Platzhalter: {{titel}}, {{nummer}}, {{autor}}, {{datum}}.
          </p>
          <label v-if="newDocFields.nummer">
            Dokument-Nr.
            <input v-model="newDoc.nummer" name="nummer" type="text" />
          </label>
          <label>
            Titel
            <input v-model="newDoc.titel" name="titel" type="text" required />
          </label>
          <label v-if="newDocFields.autor">
            {{ newDocIsPresentation ? 'Autor' : 'Erstellt von' }}
            <input v-model="newDoc.erstellt" name="erstellt" type="text" />
          </label>
          <label>
            Ablage (Ordner im Space)
            <input v-model="newDoc.ordner" name="ordner" type="text" placeholder="/" />
          </label>
          <div
            v-if="canTransferFile"
            class="new-dialog-file"
            role="group"
            aria-label="Inhalt aus vorhandener Datei übernehmen (KI)"
          >
            <span>Inhalt aus vorhandener Datei übernehmen (KI)</span>
            <span v-if="newDocFile" class="new-dialog-file-row">
              <span class="new-dialog-file-name" :title="newDocFile.path">{{ newDocFile.name }}</span>
              <button type="button" @click="newDocFile = undefined">Entfernen</button>
            </span>
            <span v-else class="new-dialog-file-row">
              <button type="button" @click="pickNewDocFile">Datei wählen …</button>
            </span>
            <p class="new-dialog-hint">
              Nach dem Anlegen öffnet sich der Assistent mit der Anfrage zum Prüfen. Gesendet wird erst mit
              „Senden“.
            </p>
          </div>
          <p v-if="newDocPath" class="new-dialog-path">
            Wird angelegt: <code>{{ newDocPath }}</code> mit dem Ordner <code>{{ IMAGE_FOLDER }}/</code>
            daneben.
          </p>
          <p v-if="newDocError" class="new-dialog-error">{{ newDocError }}</p>
          <div class="about-actions">
            <button type="button" @click="closeNewDocument">Abbrechen</button>
            <button type="submit" :disabled="!newDocPath || !newDocReady || newDoc.busy">Anlegen</button>
          </div>
        </form>
      </div>
      <div v-if="renameDialog" class="about-backdrop" @pointerdown.self="closeRenameDialog">
        <form
          class="about-dialog new-dialog rename-dialog"
          role="dialog"
          aria-label="Bild umbenennen"
          @submit.prevent="submitRename"
          @keydown.esc.stop="closeRenameDialog"
        >
          <h2>Bild umbenennen</h2>
          <p>
            <code>{{ IMAGE_FOLDER }}/{{ renameDialog.image.name }}</code>
          </p>
          <label>
            Neuer Name (ohne Endung)
            <span class="rename-dialog-row">
              <input
                ref="renameInput"
                v-model="renameDialog.name"
                name="name"
                type="text"
                required
                :disabled="renameDialog.busy"
              />
              <span>{{ renameExtension }}</span>
            </span>
          </label>
          <p v-if="renameTarget && renameTarget !== renameDialog.image.name" class="new-dialog-path">
            Heißt danach: <code>{{ IMAGE_FOLDER }}/{{ renameTarget }}</code>
          </p>
          <p class="new-dialog-hint">
            {{ renameDialog.references === 1 ? '1 Verweis' : `${renameDialog.references} Verweise` }}
            in diesem Dokument {{ renameDialog.references === 1 ? 'wird' : 'werden' }} angepasst (mit Strg+Z
            zurückzunehmen; die Datei behält dann den neuen Namen). Andere .typ-Dateien im selben Ordner
            bleiben unverändert: Verweise dort bitte von Hand anpassen.
          </p>
          <p v-if="renameProblem || renameDialog.error" class="new-dialog-error" role="alert">
            {{ renameProblem || renameDialog.error }}
          </p>
          <div class="about-actions">
            <button type="button" @click="closeRenameDialog">Abbrechen</button>
            <button
              type="submit"
              :disabled="
                !renameTarget || renameTarget === renameDialog.image.name || !!renameProblem || renameDialog.busy
              "
            >
              Umbenennen
            </button>
          </div>
        </form>
      </div>
      <div v-if="nameDialog" class="about-backdrop" @pointerdown.self="closeNameDialog">
        <form
          class="about-dialog new-dialog names-dialog"
          role="dialog"
          aria-label="Namen vorschlagen"
          :data-phase="nameDialog.phase"
          @submit.prevent="nameDialog.phase === 'result' ? applyNames() : suggestNames()"
          @keydown.esc.stop="closeNameDialog"
        >
          <h2>Namen vorschlagen</h2>
          <template v-if="nameDialog.phase !== 'result'">
            <p class="new-dialog-hint">
              Der Dokumentendienst (Mistral, EU) liest den Text in den gewählten Bildern. An das Chat-Modell
              gehen danach nur die alten Namen, der gelesene Text und die Titel der Schritte, nicht die
              Bilder. Vorgewählt sind Bilder mit Kamera- oder Bildschirmfoto-Namen.
            </p>
            <ul class="names-list">
              <li v-for="row in nameDialog.rows" :key="row.image.name" class="names-row" :data-name="row.image.name">
                <input
                  v-model="row.chosen"
                  type="checkbox"
                  :aria-label="`Namen vorschlagen für ${row.image.name}`"
                  :disabled="nameDialog.phase === 'busy'"
                />
                <code>{{ row.image.name }}</code>
              </li>
            </ul>
            <p v-if="nameDialog.phase === 'busy'" class="new-dialog-hint names-progress" role="status">
              {{ nameDialog.progress }}
            </p>
          </template>
          <template v-else>
            <p class="new-dialog-hint">
              Jeder Vorschlag lässt sich ändern oder abwählen. „Übernehmen“ benennt die Dateien um und passt
              die Verweise in diesem Dokument an (je Bild ein Schritt für Strg+Z; die Dateien behalten den
              neuen Namen). Andere .typ-Dateien im selben Ordner bleiben unverändert.
            </p>
            <ul class="names-list">
              <li
                v-for="(row, index) in nameDialog.rows"
                :key="row.image.name"
                class="names-row"
                :data-name="row.image.name"
              >
                <input v-model="row.chosen" type="checkbox" :aria-label="`${row.image.name} umbenennen`" />
                <code class="names-old">{{ row.image.name }}</code>
                <span aria-hidden="true">→</span>
                <input
                  v-model="row.name"
                  type="text"
                  autocomplete="off"
                  spellcheck="false"
                  :aria-label="`Neuer Name für ${row.image.name}`"
                  :placeholder="row.note"
                  :disabled="nameDialog.busy"
                  @input="row.chosen = !!row.name.trim()"
                />
                <span>{{ fileExtension(row.image.name) }}</span>
                <span
                  v-if="row.error || nameProblems[index] || (row.note && !row.name)"
                  class="names-note"
                  :class="{'new-dialog-error': !!(row.error || nameProblems[index])}"
                >
                  {{ row.error || nameProblems[index] || row.note }}
                </span>
              </li>
            </ul>
          </template>
          <p v-if="nameDialog.error" class="new-dialog-error" role="alert">{{ nameDialog.error }}</p>
          <div class="about-actions">
            <button type="button" :disabled="nameDialog.busy" @click="closeNameDialog">
              {{ nameDialog.phase === 'busy' ? 'Abbrechen' : 'Schließen' }}
            </button>
            <button
              v-if="nameDialog.phase !== 'result'"
              type="submit"
              :disabled="nameDialog.phase === 'busy' || !nameDialog.rows.some((row) => row.chosen)"
            >
              Vorschlagen
            </button>
            <button
              v-else
              type="submit"
              :disabled="
                nameDialog.busy || !nameDialog.rows.some((row) => row.chosen) || nameProblems.some(Boolean)
              "
            >
              Übernehmen
            </button>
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
import {Compartment, EditorState, StateEffect, StateField, type ChangeSpec, type Text, Transaction} from '@codemirror/state';
import {indentWithTab, isolateHistory, redo, undo} from '@codemirror/commands';
import {
  defaultHighlightStyle,
  ensureSyntaxTree,
  type HighlightStyle,
  LanguageSupport,
} from '@codemirror/language';
import {type Diagnostic, linter, lintGutter} from '@codemirror/lint';
import {typst_lezer, typstLezerLinter, TypstHighlightSytle} from 'codemirror-lang-typst/lezer';
import type {Resource, SpaceResource} from '@opencloud-eu/web-client';
import type {YjsStatus} from '@opencloud-eu/web-pkg';
import type {Awareness} from 'y-protocols/awareness';
import type * as Y from 'yjs';
import AssistantPanel, {
  type AssistantContext,
  type AssistantDiagnostic,
  type AssistantStart,
  type FolderImage,
} from './AssistantPanel.vue';
import ToolbarIcon from './ToolbarIcon.vue';
import {bindCollab, type CollabBinding, type Collaborator, connectionInfo, watchCollaborators} from './yjs';
import {CONTEXT_FILE_TYPES, IMAGE_FILE_TYPES, imageMediaType, toBase64, TRANSFER_ACTION} from './assistant';
import {readDocument} from './documentService';
import {type Handover, handOver, takeHandover, withdrawHandover} from './handover';
import {
  LANGUAGE_SERVER_ERROR_MESSAGE,
  LanguageServerSession,
  type DefinitionTarget,
  documentUri,
  isPackagePath,
  languageServerEnabled,
  spacePathFromUri,
  spaceRootUri,
} from './lsp';
import {assistantConfigured, describeMistralError, loadServices, type OfferedModel} from './mistral';
import {imagePlace, isCrypticImageName, type NameItem, readableText, requestNames} from './imageNames';
import {FontLibrary, SPACE_FONT_FOLDER, STARTUP_FONTS, unknownFontFamilies} from './fonts';
import {type FolderEntry, ocContext, type PickedFile} from './ocContext';
import {
  downscaleImage,
  IMAGE_FOLDER,
  imageExtension,
  imageFolderPath,
  imageRenameMoves,
  imageSnippet,
  isUnsupportedImage,
  needsSmallCopy,
  posterName,
  renamedImageName,
  renameImageReferences,
  safeFileName,
  screenshotName,
  SMALL_COPY_SIDE,
  smallCopyName,
  type StripImage,
  stripImages,
  uniqueName,
  usesStepTemplate,
  videoExtension,
  videoMediaType,
  videoPoster,
  videoSnippet,
} from './images';
import {
  type CompilerDiagnostic,
  diagnosticPath,
  documentPath,
  isSpacePath,
  parseRange,
  ProjectFiles,
  relativeTo,
  RequestRecorder,
  WRAPPER_PATH,
  wrapperSource,
} from './projectFiles';
import {PackageStore} from './packages';
import PresentMode, {type PresentVideo} from './PresentMode.vue';
import {
  type Block,
  BLOCK_HELP,
  BLOCKS,
  blockSnippet,
  DOCUMENT_KINDS,
  fillPlaceholders,
  folderSlug,
  germanDate,
  importsPresentation,
  isPresentationKind,
  missingImport,
  MUSTER_FOLDER,
  newDocumentSource,
  type OwnTemplate,
  ownTemplates,
  PHOTO_STEP,
  placeholdersIn,
  PRESENTATION_PATH,
  SLIDE_BLOCKS,
  SLIDE_HELP,
  type Template,
  TEMPLATE_PATH,
  TEMPLATES,
  templatesFor,
} from './template';
import {computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch} from 'vue';

type ContentValue = string | ArrayBuffer | Uint8Array;

const props = withDefaults(
  defineProps<{
    currentContent: ContentValue;
    isReadOnly?: boolean;
    resource: Resource;
    space?: SpaceResource;
    // Editing together: the AppWrapper hands over the shared document once
    // its Yjs session is ready. Without them (null) the editor works on
    // currentContent alone.
    ydoc?: Y.Doc | null;
    awareness?: Awareness | null;
    // Whether the session is connected to the others, shown in the bar.
    yjsStatus?: YjsStatus | null;
  }>(),
  {isReadOnly: false, ydoc: null, awareness: null, yjsStatus: null},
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
// A variable keeps Vite from bundling this generated file as a source asset.
// Built chunks live in js/ and ?url assets in assets/; ../ from the chunk
// reaches the app root regardless of where OpenCloud mounts the app.
const thirdPartyLicensesPath = '../THIRD-PARTY-LICENSES.txt';
const thirdPartyLicensesUrl = new URL(thirdPartyLicensesPath, import.meta.url).href;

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
// What "Neu aus Vorlage" handed to the document this editor starts with:
// OpenCloud mounts a new editor for the document it navigates to (handover.ts).
const arrival = takeHandover(documentPath(props.resource?.path));
// With a Yjs session the source lives in the shared document: CodeMirror is
// bound to it, and the AppWrapper reads content and dirty state from there.
// A read-only file only follows: nothing of this editor goes into the shared
// document, and no cursor of its own is reported (neither in the reading mode).
function bindShared(): CollabBinding | undefined {
  if (!props.ydoc) return undefined;
  return bindCollab(props.ydoc, props.awareness, {
    readOnly: () => props.isReadOnly,
    // Before the first run viewMode does not exist yet; it is set right below.
    silent: props.isReadOnly,
  });
}
let collab: CollabBinding | undefined = bindShared();
const initialSource = (): string => (collab ? collab.text.toString() : contentToString(props.currentContent));
// Wiki reading mode: existing documents open as rendered page, empty (new)
// documents jump straight into the editor, and so does a document just
// created from a template. Read-only always stays in view.
// Opened with "Präsentation vorführen": always for reading, with the offer
// to start (or the hint that the document is no presentation).
const presentOffer = ref(!!ocContext.presentRequested?.());
const viewMode = ref(
  props.isReadOnly ||
    presentOffer.value ||
    (!arrival && initialSource().trim().length > 0),
);
collab?.setSilent(viewMode.value);
// The bar: whether the session is connected, and who else is in the room.
// Without a session, and with a local one, there is nothing to show.
const connection = computed(() => connectionInfo(props.yjsStatus));
const collaborators = shallowRef<Collaborator[]>([]);
let stopCollaborators: (() => void) | undefined;
function followCollaborators(): void {
  stopCollaborators?.();
  stopCollaborators = undefined;
  collaborators.value = [];
  const awareness = props.awareness;
  if (awareness) stopCollaborators = watchCollaborators(awareness, (people) => (collaborators.value = people));
}
followCollaborators();
const collaboratorInitials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('') || '?';
// Pages of the preview; the presentation shows them one per screen.
const previewPages = ref(0);
const presentation = shallowRef<{svg: SVGSVGElement; start: number; videos: PresentVideo[]} | null>(null);
// Videos of the preview (#video of the presentation template): where they lie
// on their slide, as the last compile reported them.
let previewVideos: PresentVideo[] = [];

let editorView: EditorView | undefined;
type LanguageServerStatus = 'off' | 'starting' | 'ready' | 'error';
const languageServerStatus = ref<LanguageServerStatus>('off');
const languageServerState = new Compartment();
let languageServerSession: LanguageServerSession | undefined;
let languageServerRun = 0;
let activeLanguageServerUri: string | undefined;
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
const templatesTried = new Set<string>();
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

function languageServerWanted(): boolean {
  return languageServerEnabled() && !destroyed && !!editorView && !props.isReadOnly && !viewMode.value;
}

function deactivateLanguageServer(): void {
  activeLanguageServerUri = undefined;
  editorView?.dispatch({effects: languageServerState.reconfigure([])});
}

function stopLanguageServer(): void {
  languageServerRun++;
  const session = languageServerSession;
  languageServerSession = undefined;
  deactivateLanguageServer();
  session?.dispose();
  languageServerStatus.value = 'off';
}

function failLanguageServer(run: number, error: unknown): void {
  if (run !== languageServerRun) return;
  languageServerRun++;
  const session = languageServerSession;
  languageServerSession = undefined;
  languageServerStatus.value = 'error';
  deactivateLanguageServer();
  session?.dispose();
  console.warn('typst-editor: language server unavailable', error);
}

function activateLanguageServer(): void {
  const session = languageServerSession;
  if (!session || languageServerStatus.value !== 'ready' || !languageServerWanted()) {
    if (activeLanguageServerUri) deactivateLanguageServer();
    return;
  }
  const uri = documentUri(documentPath(props.resource?.path));
  if (activeLanguageServerUri === uri) return;
  editorView!.dispatch({effects: languageServerState.reconfigure(session.extension(uri))});
  activeLanguageServerUri = uri;
}

async function startLanguageServer(): Promise<void> {
  if (!languageServerWanted() || languageServerSession || languageServerStatus.value === 'error') return;
  const run = ++languageServerRun;
  languageServerStatus.value = 'starting';
  let session: LanguageServerSession | undefined;
  try {
    session = new LanguageServerSession(spaceRootUri(), (error) => failLanguageServer(run, error), {
      readFile: readLanguageServerFile,
      applyFormatting: applyLanguageServerFormatting,
      openDefinition: openLanguageServerDefinition,
      notice: showNotice,
    });
    languageServerSession = session;
    await session.ready;
  } catch (error) {
    if (run === languageServerRun) failLanguageServer(run, error);
    else session?.dispose();
    return;
  }
  if (run !== languageServerRun || !languageServerWanted() || languageServerSession !== session) {
    session.dispose();
    if (languageServerSession === session) languageServerSession = undefined;
    return;
  }
  syncLanguageServerFiles();
  languageServerStatus.value = 'ready';
  activateLanguageServer();
}

function syncLanguageServer(): void {
  if (!languageServerWanted()) {
    if (languageServerSession || languageServerStatus.value !== 'off') stopLanguageServer();
    return;
  }
  if (languageServerStatus.value === 'ready') {
    activateLanguageServer();
    return;
  }
  if (!languageServerSession && languageServerStatus.value !== 'error') void startLanguageServer();
}

/** Publish only bytes already present in the compiler's two file caches. */
function syncLanguageServerFiles(): void {
  const session = languageServerSession;
  if (!session || destroyed) return;
  session.syncFiles([...(projectFiles?.snapshot ?? []), ...configureTypst().packageSnapshot]);
}

/** Toolbar counterpart of the Shift-Alt-F binding in the LSP compartment. */
function formatCurrentDocument(): void {
  const view = editorView;
  if (!view || languageServerStatus.value !== 'ready' || props.isReadOnly || viewMode.value) return;
  if (languageServerSession?.format(view)) view.focus();
}

/** Apply the server's minimal edits as one ordinary editor/Yjs transaction. */
function applyLanguageServerFormatting(view: EditorView, changes: ChangeSpec[]): void {
  if (
    destroyed ||
    view !== editorView ||
    props.isReadOnly ||
    viewMode.value ||
    languageServerStatus.value !== 'ready'
  ) {
    return;
  }
  asOneUndoStep(() =>
    view.dispatch({
      changes,
      annotations: [Transaction.userEvent.of('format'), isolateHistory.of('full')],
      scrollIntoView: true,
    }),
  );
  view.focus();
}

/** Open a space target through the existing wiki flow, or explain its location. */
async function openLanguageServerDefinition(target: DefinitionTarget): Promise<void> {
  const path = spacePathFromUri(target.uri);
  const location = `${path ?? target.uri}:${target.position.line + 1}`;
  if (path && !isPackagePath(path)) {
    // Wiki links reserve # and ? for anchors and queries. A real filename with
    // those characters gets a precise hint instead of a wrong navigation.
    if (/\.typ$/i.test(path) && !/[#?]/.test(path)) {
      const opened = await openWikiTarget(path, `Definition: ${location}`);
      if (!opened) showNotice(`Definition in ${location}`, 8000);
    } else {
      showNotice(`Definition in ${location}`, 8000);
    }
    return;
  }
  const kind = path && isPackagePath(path) ? 'Definition im Paket' : 'Definition in Standardbibliothek oder außerhalb des Space';
  showNotice(`${kind}: ${location}`, 8000);
}

/** Wait for the normal compiler to unpack a package into RequestRecorder. */
async function ensureLanguageServerPackage(path: string, docPath: string): Promise<void> {
  for (let attempt = 0; attempt < 2 && !destroyed && docPath === documentPath(props.resource?.path); attempt++) {
    if (configureTypst().packageFile(path)) return;
    await compileNow();
    const started = Date.now();
    while ((compileRunning || compileQueued) && !destroyed && Date.now() - started < 15000) {
      await new Promise((resolve) => window.setTimeout(resolve, 25));
    }
  }
}

/**
 * Shared read side of the file bridge. Space reads go through ProjectFiles;
 * package reads use the unpacked recorder and, if necessary, a normal compile.
 */
async function readLanguageServerFile(path: string): Promise<Uint8Array | undefined> {
  const docPath = documentPath(props.resource?.path);
  if (path === docPath && editorView) return new TextEncoder().encode(editorView.state.doc.toString());
  if (path === WRAPPER_PATH) return new TextEncoder().encode(wrapperSource(docPath));
  if (!isSpacePath(path)) {
    const recorder = configureTypst();
    const cached = recorder.packageFile(path);
    if (cached) return cached;
    if (path.startsWith('/@memory/fetch/packages/')) {
      await ensureLanguageServerPackage(path, docPath);
      return recorder.packageFile(path);
    }
    return undefined;
  }
  const space = props.space;
  if (!projectFiles || !space || !ocContext.readFile) return undefined;
  const data = await projectFiles.read(path, (requested) => ocContext.readFile!(space, requested));
  if (docPath !== documentPath(props.resource?.path)) return undefined;
  if (data) syncLanguageServerFiles();
  return data;
}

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
  syncLanguageServer();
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

/** Packages of the shared compiler (see packages.ts); set by configureTypst. */
function packageStore(): PackageStore | undefined {
  return ($typst as unknown as Record<string, unknown>).__typstEditorPackages as PackageStore | undefined;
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

/** The page of the preview that shows most in the pane (0 when none does). */
function visiblePage(): number {
  const pane = previewElement.value?.parentElement?.getBoundingClientRect();
  if (!pane || !previewContainer) return 0;
  let best = 0;
  let bestShare = 0;
  previewContainer.querySelectorAll('.page-sheet').forEach((sheet, i) => {
    const box = sheet.getBoundingClientRect();
    const shown = Math.min(box.bottom, pane.bottom) - Math.max(box.top, pane.top);
    const share = box.height > 0 ? shown / box.height : 0;
    // Of several pages equally in view the first one wins.
    if (share > bestShare + 0.01) {
      best = i;
      bestShare = share;
    }
  });
  return best;
}

/** Presents the compiled document as it stands in the preview (PresentMode.vue). */
function startPresentation(): void {
  const svg = previewContainer?.querySelector('svg');
  if (!svg || !previewPages.value) return;
  presentation.value = {svg, start: visiblePage(), videos: previewVideos};
}

/**
 * A video of the presentation as Blob; the path is written relative to the
 * document (like image()), or absolute in the space.
 */
async function loadPresentationVideo(file: string): Promise<Blob> {
  const space = props.space;
  if (!ocContext.readFile || !space) throw new Error('kein Zugriff auf den Space');
  const base = documentPath(props.resource?.path).replace(/[^/]*$/, '');
  const parts: string[] = [];
  for (const part of (file.startsWith('/') ? file : base + file).split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  const data = await ocContext.readFile(space, `/${parts.join('/')}`);
  return new Blob([data], {type: videoMediaType(file)});
}

function configureTypstOnce(recorder: RequestRecorder): void {
  const instance = $typst as unknown as Record<string, unknown>;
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
  // Packages from Typst Universe, downloaded before the compile that needs
  // them (packages.ts); the unpacked files live in the recorder.
  const packages = new PackageStore();
  $typst.use(
    TypstSnippet.fetchPackageBy(
      recorder as unknown as Parameters<typeof TypstSnippet.fetchPackageBy>[0],
      packages.pull,
    ),
  );
  (instance.__typstEditorPackages as unknown) = packages;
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
        previewVideos = lastVideos;
        previewContainer.innerHTML = svg ?? '';
        separatePages(previewContainer);
        previewPages.value = previewContainer.querySelectorAll('svg > g.typst-page').length;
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
  const outcome = await compileSource(source, docPath, true);
  lastVideos = outcome.videos ?? [];
  missingFonts.value = unknownFontFamilies(outcome.diagnostics ?? []);
  showDiagnostics(outcome.diagnostics ?? [], docPath, source);
  return outcome.diagnostics?.some(isError) ? undefined : outcome.result;
}

type CompileOutcome = {result?: Uint8Array; diagnostics?: CompilerDiagnostic[]; videos?: PresentVideo[]};

// The videos the last compile for the preview found (see compileSource).
let lastVideos: PresentVideo[] = [];

const VIDEO_LABEL = '<praesentation-video>';

/** The values of the video marks as the template writes them; anything malformed is left out. */
function presentVideos(values: unknown): PresentVideo[] {
  if (!Array.isArray(values)) return [];
  return values.flatMap((value): PresentVideo[] => {
    const v = value as Record<string, unknown>;
    const numbers = [v.seite, v.x, v.y, v.breite, v.hoehe];
    if (typeof v.datei !== 'string' || !numbers.every((n) => typeof n === 'number' && Number.isFinite(n))) return [];
    return [
      {
        file: v.datei,
        page: (v.seite as number) - 1,
        x: v.x as number,
        y: v.y as number,
        width: v.breite as number,
        height: v.hoehe as number,
        autoplay: v.autostart !== false,
        loop: v.schleife === true,
        muted: v.stumm === true,
      },
    ];
  });
}

/**
 * Compiles `source` as the open document, loading what it references. With
 * `forPreview` the vector artifact is built and a missing template is put
 * into the space; without, the compile only checks (see checkSource).
 */
async function compileSource(source: string, docPath: string, forPreview: boolean): Promise<CompileOutcome> {
  if (docPath !== filesDocPath) await resetProjectFiles(docPath);
  await $typst.addSource(WRAPPER_PATH, wrapperSource(docPath));
  await $typst.addSource(docPath, source);
  const compiler = await $typst.getCompiler();
  const readFile =
    ocContext.readFile && props.space
      ? (path: string) => ocContext.readFile!(props.space!, path)
      : undefined;
  let outcome: CompileOutcome = {};
  for (let round = 0; round < MAX_LOAD_ROUNDS; round++) {
    // Packages first: the compiler must only meet packages that are there.
    const packageProblems = await loadPackages(docPath, source);
    if (destroyed) break;
    if (packageProblems.length) {
      outcome = {diagnostics: packageProblems};
      break;
    }
    try {
      // world.compile also reports the warnings of a successful compile
      // (compiler.compile drops them); missing fonts are warnings.
      outcome = await compiler.runWithWorld({mainFilePath: WRAPPER_PATH}, async (world) => {
        const compiled = (await world.compile({diagnostics: 'full'})) as typeof outcome;
        if (!forPreview || compiled.diagnostics?.some(isError)) return compiled;
        const artifact = (await world.vector({diagnostics: 'full'})) as typeof outcome;
        // Videos only exist in presentations; the query costs little.
        const videos = /\bvideo/.test(source)
          ? presentVideos(await world.query({selector: VIDEO_LABEL, field: 'value'}).catch((): [] => []))
          : [];
        return {result: artifact.result, diagnostics: artifact.diagnostics ?? compiled.diagnostics, videos};
      });
    } catch (err) {
      outcome = {diagnostics: Array.isArray(err) ? (err as CompilerDiagnostic[]) : [{message: formatCompileError(err)}]};
    }
    const more = await projectFiles!.loadRequested(readFile, new Set([docPath, WRAPPER_PATH]));
    const fonts = await fontLibrary().provide(unknownFontFamilies(outcome.diagnostics ?? []), spaceFonts());
    syncLanguageServerFiles();
    if (destroyed) break;
    if (!more && !fonts && !(forPreview && (await restoreTemplate()))) break;
  }
  return outcome;
}

/**
 * Downloads the packages the document and the loaded space files import.
 * Returns an error for every import that cannot be satisfied.
 */
async function loadPackages(docPath: string, source: string): Promise<CompilerDiagnostic[]> {
  const sources = [
    {path: docPath, text: source},
    ...(projectFiles?.typstSources ?? []).filter((file) => file.path !== docPath),
  ];
  const problems = (await packageStore()?.ensure(sources)) ?? [];
  return problems.map((problem) => ({...problem, severity: 'error'}));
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
  packageStore()?.retry();
  templatesTried.clear();
  if (filesDocPath) {
    // Wiki navigation: drop the previous document of this instance.
    await $typst.unmapShadow(filesDocPath).catch((): void => undefined);
  } else {
    // The shared singleton outlives editor instances: files loaded for an
    // earlier document (maybe of another space) must not leak into this one.
    await $typst.resetShadow();
  }
  filesDocPath = docPath;
  syncLanguageServerFiles();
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
    // A package that could not be downloaded: say why (see packages.ts).
    const packageProblem = packageStore()?.explain(diagnostic.message ?? '');
    if (packageProblem) return {...diagnostic, message: packageProblem};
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
  const lines = source.split('\n');
  assistantDiagnostics = diagnostics.slice(0, 10).map((diagnostic) => {
    const position = diagnosticPath(diagnostic) === docPath ? parseRange(diagnostic.range) : undefined;
    const line = position ? (lines[position.startLine] ?? '').trim() : '';
    return {
      text: describeDiagnostic(diagnostic, docPath) + (line ? ` (Zeile im Quelltext: ${line})` : ''),
      error: isError(diagnostic),
      offset: position
        ? lines.slice(0, position.startLine).reduce((sum, text) => sum + text.length + 1, 0) + position.startColumn
        : undefined,
    };
  });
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

// The highlight styles are made for a white background. Mixing each colour
// with the text colour of the theme keeps the hues and stays readable on the
// dark surface as well.
function themedSyntaxColours(style: HighlightStyle): Record<string, {color: string}> {
  const rules: Record<string, {color: string}> = {};
  for (const spec of style.specs) {
    const name = style.style(Array.isArray(spec.tag) ? spec.tag : [spec.tag]);
    if (!name || typeof spec.color !== 'string') continue;
    for (const cls of name.split(' ')) {
      rules[`.${cls}`] = {color: `color-mix(in srgb, ${spec.color} 60%, var(--te-text))`};
    }
  }
  return rules;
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
  // A package that failed to download (no network): try again.
  if (packageStore()?.retry()) scheduleCompile();
  if (await projectFiles.refresh((path) => ocContext.readFile!(space, path))) scheduleCompile();
  syncLanguageServerFiles();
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
  if (collab) {
    // The Yjs session reports the content of the shared document itself.
    dirty.value = false;
    return;
  }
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
    const docPath = documentPath(props.resource?.path);
    const source = editorView.state.doc.toString();
    // The text may be newer than the last preview compile.
    const packageProblem = (await loadPackages(docPath, source))[0];
    if (packageProblem) throw new Error(packageProblem.message);
    await $typst.addSource(docPath, source);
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

async function openWikiTarget(target: string, successNotice = ''): Promise<boolean> {
  const currentPath = props.resource?.path ?? '/';
  const resolved = resolveWikiPath(currentPath, target);
  if (!resolved || resolved === currentPath) return false;
  if (!ocContext.openTyp || !props.space) {
    pdfNotice.value = 'Wiki-Navigation außerhalb von OpenCloud nicht verfügbar';
    window.setTimeout(() => (pdfNotice.value = ''), 4000);
    return false;
  }
  saveBeforeLeaving();
  pdfNotice.value = `Öffne ${resolved.split('/').pop()} …`;
  try {
    await ocContext.openTyp(props.space, resolved);
    if (successNotice) showNotice(successNotice, 6000);
    else pdfNotice.value = '';
    return true;
  } catch (err) {
    pdfNotice.value = `Navigation fehlgeschlagen: ${formatCompileError(err)}`;
    window.setTimeout(() => (pdfNotice.value = ''), 6000);
    return false;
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

/** A video shows the thumbnail of its poster image. */
function thumbnailEntry(image: StripImage): FolderEntry {
  return image.poster ?? image.entry;
}

function thumbnailKey(image: StripImage): string {
  const entry = thumbnailEntry(image);
  return `${entry.path}|${entry.modified}|${entry.size}`;
}

function imageTitle(image: StripImage): string {
  if (image.video) {
    return `${image.name}: Video für Präsentationen einfügen …${image.used ? ' (schon im Dokument verwendet)' : ''}`;
  }
  if (!image.supported) {
    return `${image.name}: Dieses Format (HEIC) liest Typst nicht. Bitte als JPEG speichern.`;
  }
  return `${image.name} einfügen …${image.used ? ' (schon im Dokument verwendet)' : ''}`;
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
    const url = await ocContext.loadThumbnail(props.space, thumbnailEntry(image));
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

function insertImageBlock(name: string, at?: number, step?: boolean): void {
  if (!editorView) return;
  const asStep = step ?? usesStepTemplate(editorView.state.doc.toString());
  insertOnOwnLine(imageSnippet(name, asStep), asStep, at);
}

/**
 * Inserts an image of the strip. A large photo goes in as scaled-down copy
 * (`foto-klein.jpg` next to the untouched original), created on first use.
 * `data` saves the download when the original was just uploaded from here;
 * `step` decides between a step with the photo and the plain image; left
 * out, the document decides (a step when it uses the template).
 */
async function insertImage(
  image: StripImage,
  at?: number,
  data?: ArrayBuffer,
  step?: boolean,
): Promise<void> {
  const space = props.space;
  if (!editorView || props.isReadOnly || !space || imageBusy.value) return;
  if (image.video) {
    await insertVideo(image, at, data, step);
    return;
  }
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
  insertImageBlock(name, at, step);
}

const VIDEO_ONLY_IN_PRESENTATIONS = `Videos lassen sich nur in Präsentationen einfügen (Vorlage ${PRESENTATION_PATH}).`;

/**
 * Inserts a video of the strip as slide of its own (`slide`, the default) or
 * alone. Without a poster image one is taken from the video first; when the
 * browser cannot decode it, the video goes in without one.
 */
async function insertVideo(image: StripImage, at?: number, data?: ArrayBuffer, slide?: boolean): Promise<void> {
  const space = props.space;
  if (!editorView || !space) return;
  if (!presentationActive.value) {
    showNotice(VIDEO_ONLY_IN_PRESENTATIONS, 8000);
    return;
  }
  let poster = image.poster?.name;
  if (!poster && ocContext.readFile && ocContext.uploadFile) {
    imageBusy.value = 'Vorschaubild wird erstellt …';
    try {
      const video = data ?? (await ocContext.readFile(space, image.path));
      const jpeg = await videoPoster(new Blob([video], {type: videoMediaType(image.name)}));
      const folder = imageFolderPath(documentPath(props.resource?.path));
      const name = posterName(image.name);
      if (!imageEntries.value.some((entry) => entry.name === name)) {
        await ocContext.uploadFile(space, `${folder}/${name}`, jpeg);
      }
      poster = name;
      void refreshImages();
    } catch (err) {
      showNotice(`Kein Vorschaubild, Video ohne eingefügt: ${formatCompileError(err)}`, 8000);
    } finally {
      imageBusy.value = '';
    }
  }
  if (destroyed || !editorView) return;
  const asSlide = slide ?? true;
  insertOnOwnLine(videoSnippet(image.name, poster, asSlide), asSlide, at);
}

// A click on a picture of the strip asks first how it goes in: as step with
// the photo or as plain image.
const imageMenu = ref<{image: StripImage; tile: HTMLElement; left: number; bottom: number} | null>(
  null,
);
const imageMenuElement = ref<HTMLElement>();

function openImageMenu(image: StripImage, event: MouseEvent): void {
  if (!editorView || props.isReadOnly || imageBusy.value) return;
  if (image.video && !presentationActive.value) {
    showNotice(VIDEO_ONLY_IN_PRESENTATIONS, 8000);
    return;
  }
  if (!image.supported) {
    void insertImage(image);
    return;
  }
  const tile = event.currentTarget as HTMLElement;
  const rect = tile.getBoundingClientRect();
  imageMenu.value = {
    image,
    tile,
    left: Math.max(4, Math.min(rect.left, window.innerWidth - 220)),
    bottom: window.innerHeight - rect.top,
  };
  void nextTick(() => imageMenuElement.value?.querySelector('button')?.focus());
}

function closeImageMenu(refocus = false): void {
  if (refocus) imageMenu.value?.tile.focus();
  imageMenu.value = null;
}

function onImageChoice(step: boolean): void {
  const image = imageMenu.value?.image;
  closeImageMenu();
  if (image) void insertImage(image, undefined, undefined, step);
}

/** Stores a pasted or dropped image in bilder/ and inserts it. */
async function addImageFile(
  file: File,
  pasted: boolean,
  at?: number,
  step?: boolean,
): Promise<void> {
  const space = props.space;
  if (!space || !ocContext.uploadFile || imageBusy.value) return;
  if (videoExtension(file)) {
    await addVideoFile(file, at, step);
    return;
  }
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
    stored = {...entry, used: false, supported: true, video: false, entry};
    void refreshImages();
  } catch (err) {
    showNotice(`Bild konnte nicht hochgeladen werden: ${formatCompileError(err)}`, 8000);
  } finally {
    imageBusy.value = '';
  }
  if (stored) await insertImage(stored, at, data, step);
}

/**
 * Stores a dropped video in bilder/ together with its poster image and
 * inserts it; only presentations take videos.
 */
async function addVideoFile(file: File, at?: number, slide?: boolean): Promise<void> {
  const space = props.space;
  const extension = videoExtension(file);
  if (!space || !ocContext.uploadFile || !extension) return;
  if (!presentationActive.value) {
    showNotice(VIDEO_ONLY_IN_PRESENTATIONS, 8000);
    return;
  }
  imageBusy.value = 'Video wird hochgeladen …';
  let stored: StripImage | undefined;
  let data: ArrayBuffer | undefined;
  try {
    data = await file.arrayBuffer();
    const folder = imageFolderPath(documentPath(props.resource?.path));
    await refreshImages();
    if (!imageFolderExists) {
      await ocContext.createFolder?.(space, folder).catch((): void => undefined);
    }
    const taken = new Set(imageEntries.value.map((entry) => entry.name));
    // The poster image must be free as well.
    let name = uniqueName(safeFileName(file.name, extension), taken);
    while (taken.has(posterName(name))) name = uniqueName(name, new Set([...taken, name]));
    await ocContext.uploadFile(space, `${folder}/${name}`, data);
    const entry = {name, path: `${folder}/${name}`, size: data.byteLength, modified: Date.now(), isFolder: false};
    stored = {...entry, used: false, supported: true, video: true, entry};
    void refreshImages();
  } catch (err) {
    showNotice(`Video konnte nicht hochgeladen werden: ${formatCompileError(err)}`, 8000);
  } finally {
    imageBusy.value = '';
  }
  if (stored) await insertVideo(stored, at, data, slide);
}

// "Aus OpenCloud holen …": a picture that lies somewhere in OpenCloud already
// is copied to bilder/ through the host's file dialog. Its notices show in
// the head of the strip.
const stripNotice = ref('');

function showStripNotice(text: string): void {
  stripNotice.value = text;
  window.setTimeout(() => {
    if (stripNotice.value === text) stripNotice.value = '';
  }, 8000);
}

function fetchImage(): void {
  ocContext.pickFile?.(
    props.resource,
    presentationActive.value ? STRIP_FILE_TYPES : IMAGE_FILE_TYPES,
    (file) => void copyPickedImage(file),
    `Bild nach ${IMAGE_FOLDER}/ holen`,
  );
}

/**
 * Copies the chosen file to bilder/, named like an upload; a large photo
 * gets its small copy right away. Nothing is inserted into the document.
 */
async function copyPickedImage(file: PickedFile): Promise<void> {
  const space = props.space;
  if (destroyed || !space || !ocContext.uploadFile || imageBusy.value) return;
  const folder = imageFolderPath(documentPath(props.resource?.path));
  const sameSpace = file.spaceId === undefined || file.spaceId === space.id;
  if (sameSpace && documentPath(file.path).replace(/\/[^/]*$/, '') === folder) {
    showStripNotice(`„${file.name}“ liegt schon in ${IMAGE_FOLDER}/, nichts kopiert.`);
    return;
  }
  const video = videoExtension({name: file.name, type: ''});
  const extension = video ?? imageExtension({name: file.name, type: ''});
  if (!extension) {
    showStripNotice(`Dieses Bildformat liest Typst nicht: ${file.name}`);
    return;
  }
  stripNotice.value = '';
  imageBusy.value = 'Bild wird geholt …';
  try {
    let data: ArrayBuffer;
    try {
      data = await file.read();
    } catch (err) {
      showStripNotice(`Bild konnte nicht gelesen werden: ${formatCompileError(err)}`);
      return;
    }
    try {
      await refreshImages();
      if (!imageFolderExists) {
        // Fails when the folder appeared meanwhile; the upload decides.
        await ocContext.createFolder?.(space, folder).catch((): void => undefined);
      }
      const taken = new Set(imageEntries.value.map((entry) => entry.name));
      let name = uniqueName(safeFileName(file.name, extension), taken);
      if (video) while (taken.has(posterName(name))) name = uniqueName(name, new Set([...taken, name]));
      await ocContext.uploadFile(space, `${folder}/${name}`, data);
      let notice = `„${name}“ liegt jetzt in ${IMAGE_FOLDER}/.`;
      const smallName = smallCopyName(name);
      if (video) {
        try {
          const jpeg = await videoPoster(new Blob([data], {type: videoMediaType(name)}));
          await ocContext.uploadFile(space, `${folder}/${posterName(name)}`, jpeg);
        } catch (err) {
          notice = `„${name}“ geholt, ohne Vorschaubild: ${formatCompileError(err)}`;
        }
      } else if (shrinkPhotos.value && needsSmallCopy(name, data.byteLength) && !taken.has(smallName)) {
        try {
          const small = await downscaleImage(data, SMALL_COPY_SIDE);
          if (small) await ocContext.uploadFile(space, `${folder}/${smallName}`, small);
        } catch (err) {
          notice = `„${name}“ geholt, Verkleinern fehlgeschlagen: ${formatCompileError(err)}`;
        }
      }
      showStripNotice(notice);
    } catch (err) {
      showStripNotice(`Bild konnte nicht nach ${IMAGE_FOLDER}/ kopiert werden: ${formatCompileError(err)}`);
    }
    await refreshImages();
  } finally {
    imageBusy.value = '';
  }
}

// --- Renaming an image of the strip: file, small copy and references ---------

const canRenameImages = computed(() => !props.isReadOnly && !!props.space && !!ocContext.moveFile);

type RenameResult =
  | {ok: true; name: string; references: number}
  | {ok: false; error: string};

/**
 * Gives an image of bilder/ a new name (`wanted` without extension; it is
 * cleaned like an upload and keeps the old extension). The file and its small
 * copy are moved, then all references of the open document follow in one
 * edit that a single "Rückgängig" takes back. A taken name is refused; when
 * moving fails, the document stays as it is. Safe to call for several images
 * one after the other.
 */
async function renameImage(oldName: string, wanted: string): Promise<RenameResult> {
  const space = props.space;
  const view = editorView;
  if (!view || !space || !canRenameImages.value || !ocContext.moveFile) {
    return {ok: false, error: 'Umbenennen ist hier nicht möglich.'};
  }
  if (imageBusy.value) return {ok: false, error: 'Bitte warten, bis die Bilderleiste fertig ist.'};
  const newName = renamedImageName(oldName, wanted);
  if (!newName) return {ok: false, error: 'Bitte einen Namen eingeben.'};
  if (newName === oldName) return {ok: false, error: 'Der Name ist unverändert.'};
  imageBusy.value = 'Bild wird umbenannt …';
  try {
    await refreshImages();
    const names = new Set(imageEntries.value.map((entry) => entry.name));
    if (!names.has(oldName)) {
      return {ok: false, error: `„${oldName}“ gibt es in ${IMAGE_FOLDER}/ nicht mehr.`};
    }
    const moves = imageRenameMoves(oldName, newName, names);
    if (!moves) return {ok: false, error: `„${newName}“ ist in ${IMAGE_FOLDER}/ schon vergeben.`};
    const folder = imageFolderPath(documentPath(props.resource?.path));
    const done: typeof moves = [];
    try {
      for (const move of moves) {
        await ocContext.moveFile(space, `${folder}/${move.from}`, `${folder}/${move.to}`);
        done.push(move);
      }
    } catch (err) {
      // Image and small copy keep their names together: undo what was moved.
      let undone = true;
      for (const move of done.reverse()) {
        await ocContext
          .moveFile(space, `${folder}/${move.to}`, `${folder}/${move.from}`)
          .catch(() => (undone = false));
      }
      await refreshImages();
      return {
        ok: false,
        error:
          `Umbenennen fehlgeschlagen: ${formatCompileError(err)}` +
          (undone ? '' : ` Achtung: „${oldName}“ heißt schon „${newName}“, die verkleinerte Kopie nicht.`),
      };
    }
    // The compiler reads the moved files anew under their new paths.
    await projectFiles?.forget(moves.flatMap((move) => [`${folder}/${move.from}`, `${folder}/${move.to}`]));
    syncLanguageServerFiles();
    const changes = renameImageReferences(view.state.doc.toString(), moves);
    if (changes.length && !destroyed) {
      asOneUndoStep(() =>
        view.dispatch({
          changes,
          annotations: [Transaction.userEvent.of('input.rename'), isolateHistory.of('full')],
        }),
      );
    } else {
      scheduleCompile();
    }
    await refreshImages();
    return {ok: true, name: newName, references: changes.length};
  } finally {
    imageBusy.value = '';
  }
}

const renameDialog = ref<{
  image: StripImage;
  name: string;
  references: number;
  error: string;
  busy: boolean;
} | null>(null);
const renameInput = ref<HTMLInputElement>();

const renameExtension = computed(() => /\.[^.]*$/.exec(renameDialog.value?.image.name ?? '')?.[0] ?? '');
const renameTarget = computed(() =>
  renameDialog.value ? renamedImageName(renameDialog.value.image.name, renameDialog.value.name) : '',
);
/** Why the typed name cannot be used ("" when it can). */
const renameProblem = computed(() => {
  const dialog = renameDialog.value;
  const target = renameTarget.value;
  if (!dialog || !target || target === dialog.image.name) return '';
  const names = new Set(imageEntries.value.map((entry) => entry.name));
  return imageRenameMoves(dialog.image.name, target, names)
    ? ''
    : `„${target}“ ist in ${IMAGE_FOLDER}/ schon vergeben.`;
});

function openRenameDialog(): void {
  const image = imageMenu.value?.image;
  closeImageMenu();
  if (!image || !editorView || !canRenameImages.value) return;
  const moves = [image.name, smallCopyName(image.name)].map((from) => ({from, to: ''}));
  renameDialog.value = {
    image,
    name: image.name.replace(/\.[^.]*$/, ''),
    references: renameImageReferences(editorView.state.doc.toString(), moves).length,
    error: '',
    busy: false,
  };
  void nextTick(() => {
    renameInput.value?.focus();
    renameInput.value?.select();
  });
}

function closeRenameDialog(): void {
  if (!renameDialog.value?.busy) renameDialog.value = null;
}

async function submitRename(): Promise<void> {
  const dialog = renameDialog.value;
  if (!dialog || dialog.busy) return;
  dialog.busy = true;
  dialog.error = '';
  const result = await renameImage(dialog.image.name, dialog.name);
  dialog.busy = false;
  if ('error' in result) {
    dialog.error = result.error;
    return;
  }
  renameDialog.value = null;
  showStripNotice(
    `„${dialog.image.name}“ heißt jetzt „${result.name}“; ` +
      (result.references === 1 ? '1 Verweis' : `${result.references} Verweise`) +
      ' im Dokument angepasst.',
  );
  editorView?.focus();
}

// --- "Namen vorschlagen …": telling names from the text in the images ---------
// (imageNames.ts). Offered where the server reads text (`ocr`) and answers
// requests (`chat`) and the images can be renamed.

const fileExtension = (name: string): string => /\.[^.]*$/.exec(name)?.[0] ?? '';

/** The images of the strip the document service reads. */
const nameableImages = computed(() =>
  images.value.filter((image) => IMAGE_FILE_TYPES.includes(fileExtension(image.name).slice(1).toLowerCase())),
);
const canSuggestNames = computed(
  () =>
    canRenameImages.value &&
    !!ocContext.readFile &&
    assistantServices.value.includes('ocr') &&
    assistantServices.value.includes('chat'),
);

type NameRow = {
  image: StripImage;
  chosen: boolean;
  /** The new name without extension. */
  name: string;
  /** Why there is no suggestion. */
  note: string;
  /** Why renaming failed. */
  error: string;
};
const nameDialog = ref<{
  /** Choosing the images, reading and asking, the suggestions. */
  phase: 'pick' | 'busy' | 'result';
  rows: NameRow[];
  progress: string;
  error: string;
  /** Renaming runs. */
  busy: boolean;
} | null>(null);
/** The requests of the open dialog; closing it cuts them off. */
let nameRun: {cancelled: boolean; abort?: () => void} | undefined;

function openNameDialog(): void {
  if (!canSuggestNames.value || imageBusy.value) return;
  nameDialog.value = {
    phase: 'pick',
    rows: nameableImages.value.map((image) => ({
      image,
      chosen: isCrypticImageName(image.name),
      name: '',
      note: '',
      error: '',
    })),
    progress: '',
    error: '',
    busy: false,
  };
}

function closeNameDialog(): void {
  if (nameDialog.value?.busy) return;
  if (nameRun) {
    nameRun.cancelled = true;
    nameRun.abort?.();
    nameRun = undefined;
  }
  nameDialog.value = null;
}

/**
 * Reads the text of every chosen image with the document service, then asks
 * the chat model once for all names. An image without readable text that the
 * document does not use is not part of that request and gets no suggestion.
 * Nothing is renamed here.
 */
async function suggestNames(): Promise<void> {
  const dialog = nameDialog.value;
  if (!dialog || dialog.phase !== 'pick') return;
  const chosen = dialog.rows.filter((row) => row.chosen);
  if (!chosen.length) return;
  const run: NonNullable<typeof nameRun> = {cancelled: false};
  nameRun = run;
  dialog.phase = 'busy';
  dialog.error = '';
  try {
    const source = editorView?.state.doc.toString() ?? '';
    const names = new Set(imageEntries.value.map((entry) => entry.name));
    const items: NameItem[] = [];
    for (const [index, row] of chosen.entries()) {
      dialog.progress = `Text wird gelesen (${index + 1} von ${chosen.length}) …`;
      // The small copy of a large photo is enough to read its text.
      const small = smallCopyName(row.image.name);
      const file = names.has(small) ? small : row.image.name;
      let data: ArrayBuffer;
      try {
        data = await readAssistantImage(`${IMAGE_FOLDER}/${file}`);
      } catch (err) {
        throw new Error(`„${row.image.name}“ konnte nicht gelesen werden: ${formatCompileError(err)}`);
      }
      let text: string;
      try {
        text = readableText((await readDocument(file, imageMediaType(file), toBase64(data), false)).markdown);
      } catch (err) {
        throw new Error(describeMistralError(err, 'ocr'));
      }
      if (run.cancelled) return;
      const place = imagePlace(source, row.image.name);
      if (text || place) items.push({name: row.image.name, text, place});
    }
    let suggestions = new Map<string, string>();
    if (items.length) {
      dialog.progress = 'Namen werden vorgeschlagen …';
      const request = requestNames(items);
      run.abort = request.abort;
      try {
        suggestions = await request.done;
      } catch (err) {
        throw new Error(describeMistralError(err, 'chat'));
      }
    }
    if (run.cancelled) return;
    // Every suggestion is free in bilder/ and among the others.
    const taken = new Set(names);
    const asked = new Set(items.map((item) => item.name));
    dialog.rows = chosen.map((row) => {
      const suggestion = suggestions.get(row.image.name);
      let name = '';
      if (suggestion) {
        const extension = fileExtension(row.image.name);
        const free = uniqueName(`${suggestion}${extension}`, taken);
        taken.add(free);
        taken.add(smallCopyName(free));
        name = free.slice(0, free.length - extension.length);
      }
      const note = name
        ? ''
        : asked.has(row.image.name)
          ? 'kein Vorschlag'
          : 'kein lesbarer Text, im Dokument nicht verwendet';
      return {...row, chosen: !!name, name, note, error: ''};
    });
    dialog.phase = 'result';
  } catch (err) {
    if (run.cancelled) return;
    dialog.phase = 'pick';
    dialog.error = err instanceof Error ? err.message : String(err);
  } finally {
    if (nameRun === run) nameRun = undefined;
  }
}

/** Per row of the suggestions: why the chosen name cannot be used ("" when it can). */
const nameProblems = computed((): string[] => {
  const dialog = nameDialog.value;
  if (!dialog || dialog.phase !== 'result') return [];
  const names = new Set(imageEntries.value.map((entry) => entry.name));
  const targets = dialog.rows.map((row) => (row.chosen ? renamedImageName(row.image.name, row.name) : ''));
  return dialog.rows.map((row, index) => {
    if (!row.chosen) return '';
    const target = targets[index]!;
    if (!target) return 'Name fehlt';
    if (target === row.image.name) return 'unverändert';
    if (targets.indexOf(target) !== index || targets.lastIndexOf(target) !== index) return 'doppelt vergeben';
    return imageRenameMoves(row.image.name, target, names) ? '' : `in ${IMAGE_FOLDER}/ schon vergeben`;
  });
});

/** Renames the chosen images one after the other (renameImage); what fails stays in the dialog. */
async function applyNames(): Promise<void> {
  const dialog = nameDialog.value;
  if (!dialog || dialog.phase !== 'result' || dialog.busy || nameProblems.value.some(Boolean)) return;
  dialog.busy = true;
  dialog.error = '';
  let renamed = 0;
  let references = 0;
  const left: NameRow[] = [];
  for (const row of dialog.rows) {
    if (!row.chosen) continue;
    const result = await renameImage(row.image.name, row.name);
    if ('error' in result) {
      row.error = result.error;
      left.push(row);
    } else {
      renamed += 1;
      references += result.references;
    }
  }
  dialog.busy = false;
  const done =
    `${renamed === 1 ? '1 Bild' : `${renamed} Bilder`} umbenannt, ` +
    `${references === 1 ? '1 Verweis' : `${references} Verweise`} im Dokument angepasst.`;
  if (left.length) {
    dialog.rows = left;
    dialog.error = `${done} ${left.length === 1 ? '1 Bild' : `${left.length} Bilder`} nicht umbenannt.`;
    return;
  }
  nameDialog.value = null;
  showStripNotice(done);
  editorView?.focus();
}

function imageFilesOf(transfer: DataTransfer | null): File[] {
  return [...(transfer?.files ?? [])].filter(
    (file) => file.type.startsWith('image/') || isUnsupportedImage(file.name) || !!videoExtension(file),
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
const insertToggle = ref<HTMLButtonElement>();

/** Escape closes the block menu and hands the focus back to its button. */
function closeInsertMenu(): void {
  if (!insertMenuOpen.value) return;
  insertMenuOpen.value = false;
  insertToggle.value?.focus();
}
const helpOpen = ref(false);
const photoInput = ref<HTMLInputElement>();

const canUploadImages = computed(() => !props.isReadOnly && !!props.space && !!ocContext.uploadFile);
// The file dialog of "Aus OpenCloud holen …" offers videos in a presentation.
const STRIP_FILE_TYPES = [...IMAGE_FILE_TYPES, 'mp4', 'm4v', 'webm'];

const canFetchImage = computed(() => canUploadImages.value && !!ocContext.pickFile);

/** Name of the space the shared templates come from ("" for the document's own space). */
function sharedTemplates(): string {
  const shared = ocContext.templateSpace?.();
  return shared && shared.id !== props.space?.id ? shared.name : '';
}

/**
 * Writes the starting version of a template to its fixed place in the
 * space. An existing template is never overwritten (the upload fails then).
 */
async function ensureTemplate(template: Template): Promise<boolean> {
  const space = props.space;
  if (props.isReadOnly || !space || !ocContext.uploadFile) return false;
  const data = new TextEncoder().encode(template.starter);
  try {
    const folder = template.path.replace(/\/[^/]*$/, '');
    await ocContext.createFolder?.(space, folder).catch((): void => undefined);
    await ocContext.uploadFile(space, template.path, data.buffer as ArrayBuffer);
  } catch {
    return false;
  }
  await projectFiles?.provide(template.path, data);
  syncLanguageServerFiles();
  showNotice(`Vorlage angelegt: ${template.path}`);
  return true;
}

/** The open document needs a template and the space has none: create it, once per document. */
async function restoreTemplate(): Promise<boolean> {
  let restored = false;
  for (const template of TEMPLATES) {
    if (templatesTried.has(template.path) || !projectFiles?.isMissing(template.path)) continue;
    templatesTried.add(template.path);
    if (await ensureTemplate(template)) restored = true;
  }
  return restored;
}

// A presentation (the document imports the presentation template) gets the
// kinds of slides in the insert menu and in the short help.
const presentationActive = computed(() => {
  void sourceRevision.value;
  return importsPresentation(editorView?.state.doc.toString() ?? contentToString(props.currentContent));
});
const insertBlocks = computed(() => (presentationActive.value ? [...SLIDE_BLOCKS, ...BLOCKS] : BLOCKS));
const helpTitle = computed(() =>
  presentationActive.value ? 'Bausteine für Präsentationen' : 'Bausteine für Arbeitsanweisungen',
);
const helpEntries = computed(() => (presentationActive.value ? [...SLIDE_HELP, ...BLOCK_HELP] : BLOCK_HELP));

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
  // A kind of DOCUMENT_KINDS, or the space path of an own template.
  art: DOCUMENT_KINDS[0]!.art,
  nummer: DOCUMENT_KINDS[0]!.prefix,
  titel: '',
  erstellt: '',
  ordner: '/',
});

/** An own template of the space; `source` once the file is read. */
type Muster = OwnTemplate & {source?: string; unreadable?: boolean};
// Listed anew every time the dialog opens.
const newDocTemplates = ref<Muster[]>([]);
let templateListRun = 0;
// A file whose content the assistant is to carry over into the new document.
const newDocFile = shallowRef<PickedFile>();

const canCreateDocument = computed(
  () =>
    !props.isReadOnly &&
    !!props.space &&
    !!ocContext.uploadFile &&
    !!ocContext.createFolder &&
    !!ocContext.openTyp,
);

const newDocIsPresentation = computed(() => isPresentationKind(newDoc.art));
/** The own template the dialog has selected (undefined for the kinds that come with the editor). */
const newDocMuster = computed(() => newDocTemplates.value.find((entry) => entry.path === newDoc.art));

// An own template asks for the fields its placeholders name; the title is always asked.
const newDocFields = computed(() => {
  const muster = newDocMuster.value;
  if (!muster) return {nummer: !newDocIsPresentation.value, autor: true};
  const used = placeholdersIn(muster.source ?? '');
  return {nummer: used.has('nummer'), autor: used.has('autor')};
});

/** An own template has to be read before a document can be created from it. */
const newDocReady = computed(() => !newDocMuster.value || newDocMuster.value.source !== undefined);

const newDocError = computed(() => {
  const muster = newDocMuster.value;
  return muster?.unreadable
    ? `Die Vorlage „${muster.name}“ (${muster.path}) ließ sich nicht lesen. Die Datei im Space prüfen oder eine andere Art wählen.`
    : newDoc.error;
});

/** Space path of the document the dialog would create ("" while incomplete). */
const newDocPath = computed(() => {
  // A presentation has no document number, an own template only with its placeholder.
  const nummer = newDocFields.value.nummer ? newDoc.nummer : '';
  const slug = newDoc.titel.trim() ? folderSlug({nummer, titel: newDoc.titel}) : '';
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
    newDoc.error = '';
  },
);

// An own template is read once, when it is selected.
watch(newDocMuster, (muster) => {
  if (muster && muster.source === undefined && !muster.unreadable) void readMuster(muster);
});

async function readMuster(muster: Muster): Promise<void> {
  try {
    if (!props.space || !ocContext.readFile) throw new Error('kein Zugriff auf den Space');
    muster.source = new TextDecoder().decode(await ocContext.readFile(props.space, muster.path));
  } catch {
    muster.unreadable = true;
  }
}

/** Lists the own templates of the space; a missing folder means there are none. */
async function loadOwnTemplates(): Promise<void> {
  const space = props.space;
  const run = ++templateListRun;
  let entries: FolderEntry[] = [];
  try {
    if (space && ocContext.listFolder) entries = await ocContext.listFolder(space, MUSTER_FOLDER);
  } catch {
    // No folder, no own templates.
  }
  const templates: Muster[] = ownTemplates(entries);
  // The one selected the last time comes with its text, so its fields do not flicker.
  const selected = templates.find((entry) => entry.path === newDoc.art);
  if (selected) await readMuster(selected);
  if (run !== templateListRun) return;
  newDocTemplates.value = templates;
  if (!selected && !DOCUMENT_KINDS.some((kind) => kind.art === newDoc.art)) newDoc.art = DOCUMENT_KINDS[0]!.art;
}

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
  void loadOwnTemplates();
}

function closeNewDocument(): void {
  newDoc.open = false;
  newDocFile.value = undefined;
}

/** Source of the document the dialog describes (undefined while an own template is not read). */
function newDocSource(date: Date): string | undefined {
  const muster = newDocMuster.value;
  if (!muster) return newDocumentSource(newDoc, date);
  if (muster.source === undefined) return undefined;
  return fillPlaceholders(muster.source, {
    titel: newDoc.titel,
    nummer: newDoc.nummer,
    autor: newDoc.erstellt,
    datum: germanDate(date),
  });
}

/** Creates the folder of the instruction with the document and `bilder/`, then opens it. */
async function createFromTemplate(): Promise<void> {
  const space = props.space;
  const path = newDocPath.value;
  const text = newDocSource(new Date());
  if (!space || !path || text === undefined || newDoc.busy || !canCreateDocument.value) return;
  const folder = path.replace(/\/[^/]*$/, '');
  newDoc.busy = true;
  newDoc.error = '';
  try {
    // The templates the document imports have to be in the space. A
    // presentation needs both: its own builds on the other.
    for (const template of templatesFor(text)) {
      try {
        await ocContext.readFile!(space, template.path);
      } catch {
        await ensureTemplate(template);
      }
    }
    // Fails when the folder exists already; the upload decides.
    await ocContext.createFolder!(space, folder).catch((): void => undefined);
    const source = new TextEncoder().encode(text);
    try {
      await ocContext.uploadFile!(space, path, source.buffer as ArrayBuffer);
    } catch {
      newDoc.error = `${path} ließ sich nicht anlegen. Gibt es das Dokument schon, oder fehlt der Ordner der Ablage?`;
      return;
    }
    await ocContext.createFolder!(space, `${folder}/${IMAGE_FOLDER}`).catch((): void => undefined);
    saveBeforeLeaving();
    // The new document opens ready for writing; a picked file goes to the assistant there.
    handOver({path, file: canTransferFile.value ? newDocFile.value : undefined});
    await ocContext.openTyp!(space, path);
    closeNewDocument();
    newDoc.titel = '';
  } catch (err) {
    withdrawHandover(path);
    newDoc.error = `Anlegen fehlgeschlagen: ${formatCompileError(err)}`;
  } finally {
    newDoc.busy = false;
  }
}

// --- Assistant (see assistant.ts and AssistantPanel.vue) ----------------------

// What the Mistral services of the server offer: `chat` (without it no
// assistant), `ocr` ("Text auslesen"), `search` (research with the server's
// own search) and `web_search` (research with Mistral's, the fallback on an
// older server). Empty without them.
const assistantServices = ref<string[]>([]);
/** Name of the chat model as the server reports it, for display. */
const assistantModel = ref('');
const assistantModels = ref<OfferedModel[]>([]);
const assistantSearchModel = ref('');
const assistantMaxTokens = ref(0);
const assistantOffered = computed(() => assistantServices.value.includes('chat'));
const assistantOpen = ref(false);

// "Neu aus Vorlage" offers to fill the new document from a file, where the
// assistant and OpenCloud's file dialog exist.
const canTransferFile = computed(() => assistantOffered.value && !props.isReadOnly && !!ocContext.pickFile);

function pickNewDocFile(): void {
  ocContext.pickFile?.(props.resource, CONTEXT_FILE_TYPES, (file) => {
    newDocFile.value = file;
  });
}

/** The action the assistant starts with in a document that arrives with a file ("Neu aus Vorlage"). */
function transferStart(handover: Handover | undefined): AssistantStart | undefined {
  // Without an assistant the document just opens.
  return handover?.file && assistantConfigured() ? {action: TRANSFER_ACTION, file: handover.file} : undefined;
}
const assistantStart = shallowRef(transferStart(arrival));

// The panel opens with that action once the document is open for writing and
// the server has told that it offers the assistant. It shows the request for
// review; nothing is sent.
watch(
  () => !!assistantStart.value && assistantOffered.value && !viewMode.value,
  (ready) => {
    if (ready) assistantOpen.value = true;
  },
);
// Diagnostics of the last compile, as they go along with a request.
let assistantDiagnostics: AssistantDiagnostic[] = [];

function assistantContext(): AssistantContext {
  const state = editorView?.state;
  const range = state?.selection.main;
  return {
    source: state?.doc.toString() ?? '',
    from: range?.from ?? 0,
    to: range?.to ?? 0,
    diagnostics: assistantDiagnostics,
  };
}

/**
 * Compiles the document with a suggested text in place of the current one
 * and returns the errors. Preview and markers stay as they are; afterwards
 * the compiler holds the text of the editor again.
 */
async function checkSource(source: string): Promise<string[]> {
  while (compileRunning) await new Promise((resolve) => window.setTimeout(resolve, 50));
  if (destroyed || !editorView) return [];
  compileRunning = true;
  const docPath = documentPath(props.resource?.path);
  try {
    const outcome = await compileSource(source, docPath, false);
    return clarifyMissingFiles((outcome.diagnostics ?? []).filter(isError), docPath, source)
      .slice(0, 5)
      .map((diagnostic) => describeDiagnostic(diagnostic, docPath));
  } finally {
    if (editorView) {
      await $typst.addSource(docPath, editorView.state.doc.toString()).catch((): void => undefined);
    }
    compileRunning = false;
    if (compileQueued) {
      compileQueued = false;
      void compileNow();
    }
  }
}

/**
 * Takes a suggestion over: one edit of its own in the history, so a single
 * "Rückgängig" takes all of it back. When the text moved because of edits
 * elsewhere, it is found again if it occurs exactly once.
 */
function applyAssistantChange(from: number, to: number, expected: string, insert: string): boolean {
  if (!editorView || props.isReadOnly) return false;
  const doc = editorView.state.doc.toString();
  if (to > doc.length || doc.slice(from, to) !== expected) {
    const at = expected ? doc.indexOf(expected) : -1;
    if (at < 0 || doc.indexOf(expected, at + 1) >= 0) return false;
    from = at;
    to = at + expected.length;
  }
  const view = editorView;
  asOneUndoStep(() =>
    view.dispatch({
      changes: {from, to, insert},
      selection: {anchor: from, head: from + insert.length},
      annotations: [Transaction.userEvent.of('input.assistant'), isolateHistory.of('full')],
      scrollIntoView: true,
    }),
  );
  editorView.focus();
  return true;
}

/**
 * Stores an image in bilder/ under a free name and returns that name: for the
 * images the document service found in a PDF, so a suggestion can use them.
 */
async function storeAssistantImage(wanted: string, data: ArrayBuffer): Promise<string> {
  const space = props.space;
  if (!space || !ocContext.uploadFile) throw new Error('kein Schreibzugriff auf den Space');
  const folder = imageFolderPath(documentPath(props.resource?.path));
  await refreshImages();
  if (!imageFolderExists) {
    // Fails when the folder appeared meanwhile; the upload decides.
    await ocContext.createFolder?.(space, folder).catch((): void => undefined);
  }
  const name = uniqueName(wanted, new Set(imageEntries.value.map((entry) => entry.name)));
  await ocContext.uploadFile(space, `${folder}/${name}`, data);
  await refreshImages();
  return name;
}

/** OpenCloud's file dialog, for a file that goes along with a request (only inside OpenCloud). */
const pickAssistantFile = ocContext.pickFile
  ? (fileTypes: string[], onPicked: (file: PickedFile) => void): void =>
      ocContext.pickFile?.(props.resource, fileTypes, onPicked)
  : undefined;

/**
 * The images of the strip a request can take along (raster formats the model
 * reads), each with its small copy as the file to send if there is one.
 */
const assistantImages = computed((): FolderImage[] => {
  const names = new Set(imageEntries.value.map((entry) => entry.name));
  return images.value
    .filter((image) => IMAGE_FILE_TYPES.includes(image.name.toLowerCase().split('.').pop() ?? ''))
    .map((image) => {
      const small = smallCopyName(image.name);
      return {
        name: image.name,
        path: `${IMAGE_FOLDER}/${names.has(small) ? small : image.name}`,
        preview: thumbnails[thumbnailKey(image)],
      };
    });
});

/** An image by its path as written in the document, for a request that takes it along. */
async function readAssistantImage(path: string): Promise<ArrayBuffer> {
  if (!ocContext.readFile || !props.space) throw new Error('kein Zugriff auf den Space');
  const base = documentPath(props.resource?.path).replace(/[^/]*$/, '');
  const parts: string[] = [];
  for (const segment of (path.startsWith('/') ? path : base + path).split('/')) {
    if (segment === '..') parts.pop();
    else if (segment && segment !== '.') parts.push(segment);
  }
  return ocContext.readFile(props.space, `/${parts.join('/')}`);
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

// Undo and redo: the history of CodeMirror, with a Yjs session the Yjs
// UndoManager, which takes back only what was typed in this editor.
function runUndo(): void {
  if (collab) collab.undo();
  else if (editorView) undo(editorView);
  editorView?.focus();
}

function runRedo(): void {
  if (collab) collab.redo();
  else if (editorView) redo(editorView);
  editorView?.focus();
}

/**
 * An edit that a single "Rückgängig" takes back as a whole. CodeMirror reads
 * the isolateHistory annotation of the edit, the Yjs UndoManager is told here.
 */
function asOneUndoStep(edit: () => void): void {
  if (collab) collab.isolate(edit);
  else edit();
}

// --- Preview zoom and pane divider ------------------------------------------

function zoomPreview(direction: number): void {
  const next = previewZoom.value * (direction > 0 ? 1.2 : 1 / 1.2);
  previewZoom.value = Math.min(3, Math.max(0.4, Math.round(next * 100) / 100));
}

/** Keyboard counterpart of dragging the divider. */
function nudgeDivider(step: number): void {
  editorPct.value = Math.min(80, Math.max(20, editorPct.value + step));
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

// A wrapper that keeps the component when the route moves to another .typ
// file first updates the resource, then loads and passes the new content.
// The flag defers the mode reset to the moment the new content actually
// arrives. (OpenCloud's own AppWrapper mounts a new editor for the next file
// instead; what the new document is to get is therefore kept in handover.ts.)
let pendingDocSwitch = false;

watch(
  () => props.resource?.id ?? props.resource?.path,
  (id, previous) => {
    if (id !== previous) pendingDocSwitch = true;
  },
);

/**
 * Another document has arrived in this editor (its text is in place): what
 * belonged to the previous one goes, and the mode follows the wiki flow.
 */
function enterDocument(text: string): void {
  pendingDocSwitch = false;
  lastEmitted = text;
  dirty.value = false;
  imageEntries.value = [];
  void refreshImages();
  // Wiki flow: existing pages open for reading, new (empty) pages for
  // writing - as does a document just created from the template, with
  // the cursor below its last heading.
  const handover = takeHandover(documentPath(props.resource?.path));
  viewMode.value = props.isReadOnly || presentOffer.value || (text.trim().length > 0 && !handover);
  if (handover) editorView?.dispatch({selection: {anchor: text.length}});
  // The messages of the compiler belong to the document that was open.
  assistantDiagnostics = [];
  assistantStart.value = transferStart(handover);
  scheduleCompile();
}

watch(
  () => props.currentContent,
  (value) => {
    // With a Yjs session the text arrives through the shared document.
    if (collab) return;
    if (value === undefined || value === null) return;
    const text = contentToString(value);
    if (pendingDocSwitch) {
      setEditorContent(text);
      enterDocument(text);
      syncLanguageServer();
      return;
    }
    // Ignore the echo of our own update:currentContent emissions.
    if (text === lastEmitted) return;
    lastEmitted = text;
    setEditorContent(text);
    scheduleCompile();
  },
);

// A session can take the write permission away while the editor is open
// (the AppWrapper locks it for a reload).
const readOnlyState = new Compartment();
watch(
  () => props.isReadOnly,
  (isReadOnly) => {
    editorView?.dispatch({effects: readOnlyState.reconfigure(EditorState.readOnly.of(isReadOnly))});
    collab?.setSilent(isReadOnly || viewMode.value);
    syncLanguageServer();
  },
);
watch(viewMode, (isViewing) => collab?.setSilent(props.isReadOnly || isViewing));

/** The state of the editor; with a Yjs session bound to the shared document. */
function createEditorState(doc: string, cursor?: number): EditorState {
  return EditorState.create({
    doc,
    selection: cursor === undefined ? undefined : {anchor: cursor},
    extensions: [
      // Ahead of basicSetup: its history keeps running underneath, but undo
      // and redo reach the Yjs UndoManager first.
      collab ? collab.extension : [],
      basicSetup,
      keymap.of([indentWithTab]),
      typstLanguage(),
      languageServerState.of([]),
      compilerMarkers,
      linter((view) => view.state.field(compilerMarkers), {
        delay: 0,
        needsRefresh: (update) =>
          update.transactions.some((tr) => tr.effects.some((e) => e.is(setCompilerMarkers))),
      }),
      lintGutter(),
      readOnlyState.of(EditorState.readOnly.of(props.isReadOnly)),
      EditorView.domEventHandlers({paste: onEditorImages, drop: onEditorImages}),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          sourceRevision.value++;
          scheduleCompile();
          scheduleEmit();
        }
      }),
      // Colours come from the OpenCloud theme (see --te-* in the style
      // block), so the editor follows the light and the dark mode.
      EditorView.theme({
        '&': {
          height: '100%',
          fontSize: '13px',
          color: 'var(--te-text)',
          backgroundColor: 'var(--te-field-bg)',
        },
        '.cm-scroller': {overflow: 'auto', fontFamily: "'DejaVu Sans Mono', monospace"},
        '.cm-content': {caretColor: 'var(--te-text)'},
        '.cm-cursor, .cm-dropCursor': {borderLeftColor: 'var(--te-text)'},
        '.cm-gutters': {
          backgroundColor: 'var(--te-bg)',
          color: 'var(--te-muted)',
          borderRight: '1px solid var(--te-border)',
        },
        '.cm-activeLine': {backgroundColor: 'var(--te-active-line)'},
        '.cm-activeLineGutter': {backgroundColor: 'var(--te-hover)', color: 'var(--te-text)'},
        '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
          {backgroundColor: 'var(--te-selection)'},
        '.cm-tooltip': {
          border: '1px solid var(--te-border)',
          backgroundColor: 'var(--te-bg)',
          color: 'var(--te-text)',
        },
        '.cm-tooltip-autocomplete ul li[aria-selected]': {
          backgroundColor: 'var(--te-accent)',
          color: 'var(--te-on-accent)',
        },
        '.cm-completionInfo, .cm-lsp-hover-tooltip, .cm-lsp-signature-tooltip': {
          backgroundColor: 'var(--te-bg)',
          color: 'var(--te-text)',
          maxWidth: 'min(36em, 80vw)',
        },
        '.cm-lsp-documentation': {
          padding: '4px 8px',
          maxHeight: '20em',
          overflow: 'auto',
          overflowWrap: 'anywhere',
          lineHeight: '1.45',
        },
        '.cm-lsp-documentation pre': {whiteSpace: 'pre-wrap', fontFamily: "'DejaVu Sans Mono', monospace"},
        '.cm-lsp-documentation a': {color: 'var(--te-accent)'},
        '.cm-lsp-active-parameter': {color: 'var(--te-accent)', fontWeight: 'bold'},
        '.cm-panels': {backgroundColor: 'var(--te-bg)', color: 'var(--te-text)'},
        ...themedSyntaxColours(defaultHighlightStyle),
        ...themedSyntaxColours(TypstHighlightSytle),
      }),
    ],
  });
}

// The session can replace the shared document (or hand over the first one)
// while the editor stays mounted, also for another file (wiki navigation in
// a wrapper that keeps the editor; OpenCloud's AppWrapper shows its loading
// screen in between and mounts a new editor). The old binding ends first:
// its cursor is withdrawn and its undo history dropped, and the editor gets
// a new state, so nothing of the old document reaches the new one.
watch(
  () => [props.ydoc, props.awareness] as const,
  () => {
    collab?.destroy();
    collab = bindShared();
    collab?.setSilent(props.isReadOnly || viewMode.value);
    followCollaborators();
    if (!editorView) return;
    const text = collab ? collab.text.toString() : editorView.state.doc.toString();
    lastEmitted = text;
    activeLanguageServerUri = undefined;
    editorView.setState(createEditorState(text));
    sourceRevision.value++;
    // With a session the text of another file arrives here, not as currentContent.
    if (collab && pendingDocSwitch) enterDocument(text);
    else scheduleCompile();
    syncLanguageServer();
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

  const initial = initialSource();
  lastEmitted = initial;
  editorView = new EditorView({
    parent: editorElement.value!,
    // A document just created from a template: the cursor below its last heading.
    state: createEditorState(initial, arrival ? initial.length : undefined),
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
  syncLanguageServer();

  // What the server offers is all that is asked without a click, once per
  // opening of the editor; the request carries no content of the document.
  if (!props.isReadOnly && assistantConfigured()) {
    void loadServices().then(({services, model, models, searchModel, maxTokens}) => {
      if (destroyed) return;
      assistantServices.value = services;
      assistantModel.value = model;
      assistantModels.value = models;
      assistantSearchModel.value = searchModel;
      assistantMaxTokens.value = maxTokens;
      // No assistant after all: the document that came with a file just stays open.
      if (!services.includes('chat')) assistantStart.value = undefined;
    });
  }
});

onBeforeUnmount(() => {
  destroyed = true;
  stopLanguageServer();
  if (nameRun) {
    nameRun.cancelled = true;
    nameRun.abort?.();
  }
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
  collab?.destroy();
  collab = undefined;
  stopCollaborators?.();
});
</script>

<style scoped>
/* Colours, font and radii come from the OpenCloud theme, so the light and
   the dark mode follow the host. The fallbacks are the light defaults of the
   design system and only apply outside OpenCloud. */
.typst-editor {
  --te-bg: var(--oc-role-surface-container, #f6f8fa);
  --te-border: var(--oc-role-outline-variant, #bfc8cc);
  --te-text: var(--oc-role-on-surface, #191c1d);
  --te-muted: var(--oc-role-on-surface-variant, #40484c);
  --te-hover: var(--oc-role-surface-container-highest, #eceef0);
  --te-field-bg: var(--oc-role-surface, #ffffff);
  --te-field-border: var(--oc-role-outline, #70787c);
  --te-accent: var(--oc-role-secondary, #20434f);
  --te-on-accent: var(--oc-role-on-secondary, #ffffff);
  --te-selection: var(--oc-role-secondary-container, #cfe6f1);
  --te-active-line: color-mix(in srgb, var(--te-text) 6%, transparent);
  --te-body-bg: var(--oc-role-surface-dim, #d8dadc);
  --te-error: var(--oc-role-error, #ba1a1a);
  --te-on-error: var(--oc-role-on-error, #ffffff);
  --te-error-bg: var(--oc-role-error-container, #ffdad6);
  --te-error-border: var(--oc-role-error, #ba1a1a);
  --te-error-text: var(--oc-role-on-error-container, #410002);
  --te-radius: var(--radius-sm, 0.25rem);
  --te-radius-lg: var(--radius-lg, 0.5rem);
  --te-shadow: 0 4px 16px color-mix(in srgb, var(--oc-role-shadow, #000000) 25%, transparent);

  container-type: inline-size;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--te-body-bg);
  color: var(--te-text);
  font-family: var(--oc-font-family, system-ui, sans-serif);
}

.typst-editor button {
  font-family: inherit;
}

.typst-editor :focus-visible {
  outline: 2px solid var(--te-accent);
  outline-offset: 1px;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 4px 8px;
  flex-wrap: wrap;
  min-height: 40px;
  padding: 4px 10px;
  background: var(--te-bg);
  border-bottom: 1px solid var(--te-border);
  color: var(--te-text);
  font-size: var(--oc-font-size, 0.875rem);
}

.app-label {
  font-weight: 600;
  color: var(--te-accent);
}

.toolbar-group {
  display: flex;
  align-items: center;
  gap: 2px;
}

/* A hairline between neighbouring groups instead of separator elements. */
.toolbar-group + .toolbar-group {
  padding-left: 8px;
  border-left: 1px solid var(--te-border);
}

.tb-btn {
  display: grid;
  place-items: center;
  min-width: 32px;
  height: 32px;
  padding: 0 4px;
  border: 0;
  border-radius: var(--te-radius);
  background: transparent;
  color: var(--te-text);
  cursor: pointer;
}

.tb-btn:hover:enabled {
  background: var(--te-hover);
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
  border: 1px solid var(--te-border);
  border-radius: var(--te-radius-lg);
  background: var(--te-bg);
  box-shadow: var(--te-shadow);
}

.insert-menu.image-menu {
  position: fixed;
  top: auto;
  margin: 0 0 4px;
}

.insert-menu button {
  padding: 5px 10px;
  border: 0;
  border-radius: var(--te-radius);
  background: transparent;
  color: var(--te-text);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.insert-menu button:hover:enabled {
  background: var(--te-hover);
}

.insert-menu button:disabled {
  opacity: 0.4;
  cursor: default;
}

.spacer {
  flex: 1;
}

.status-hint {
  color: var(--te-muted);
  font-size: 12px;
  white-space: nowrap;
}

/* Editing together: the connection and the people in the room. */
.collab-status {
  gap: 6px;
}

.collab-connection {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--te-muted);
  font-size: 12px;
  white-space: nowrap;
}

.collab-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--te-muted);
}

.collab-connection.connected .collab-dot {
  background: #2e7d32;
}

.collab-connection.connecting .collab-dot {
  opacity: 0.5;
}

.collab-connection.disconnected {
  color: var(--te-error);
}

.collab-connection.disconnected .collab-dot {
  background: var(--te-error);
}

.collab-people {
  display: inline-flex;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.collab-person {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  color: #ffffff;
  font-size: 10px;
  font-weight: 600;
  text-shadow: 0 0 2px rgba(0, 0, 0, 0.6);
  cursor: default;
}

.status-hint.error {
  color: var(--te-error);
}

.tb-btn-text {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--te-field-border);
  border-radius: var(--te-radius);
  background: var(--te-field-bg);
  color: var(--te-text);
  font-size: inherit;
  white-space: nowrap;
  cursor: pointer;
}

.tb-btn-text:hover:enabled {
  background: var(--te-hover);
}

.tb-btn-text.primary {
  border-color: var(--te-accent);
  background: var(--te-accent);
  color: var(--te-on-accent);
}

.tb-btn-text.primary:hover:enabled {
  background: color-mix(in srgb, var(--te-accent) 85%, var(--te-on-accent));
}

.tb-caret {
  width: 14px;
  height: 14px;
  margin: 0 -4px;
}

/* Narrow container (tablet, or OpenCloud with an open sidebar): labelled
   buttons keep only their icon; the label stays readable for screenreaders
   next to the aria-label. */
@container (max-width: 900px) {
  .tb-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .tb-btn-text {
    position: relative;
    padding: 0 6px;
  }

  .status-hint {
    max-width: 14em;
    overflow: hidden;
    text-overflow: ellipsis;
  }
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
  background: var(--te-field-bg);
}

.editor-host {
  flex: 1 1 auto;
  min-height: 0;
}

.image-strip {
  flex: 0 0 auto;
  border-top: 1px solid var(--te-border);
  background: var(--te-bg);
  color: var(--te-text);
  font-size: 12px;
}

.image-strip-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 6px;
  padding: 2px 8px;
}

.image-strip-folder {
  color: var(--te-muted);
  font-family: ui-monospace, monospace;
}

.image-strip-count {
  color: var(--te-muted);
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
  color: var(--te-muted);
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
  border: 1px solid var(--te-border);
  border-radius: var(--te-radius);
  background: var(--te-field-bg);
  color: inherit;
  font-size: 11px;
  cursor: pointer;
}

.image-tile:hover {
  border-color: var(--te-accent);
}

.image-tile.used {
  border-color: var(--te-accent);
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
  color: var(--te-muted);
}

.image-tile-blank .te-icon {
  width: 24px;
  height: 24px;
}

.image-tile-badge .te-icon {
  width: 12px;
  height: 12px;
}

.image-strip .tb-btn {
  min-width: 24px;
  height: 24px;
}

.image-strip-fetch {
  padding: 0 6px;
  font-size: 12px;
  white-space: nowrap;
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
  background: var(--te-accent);
  color: var(--te-on-accent);
  font-size: 11px;
}

.image-tile-play {
  position: absolute;
  top: 24px;
  left: 50%;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.55);
  color: #ffffff;
  transform: translateX(-50%);
  pointer-events: none;
}

.image-tile-play .te-icon {
  width: 20px;
  height: 20px;
}

.image-tile-badge.warn {
  background: var(--te-error);
  color: var(--te-on-error);
}

.editor-host :deep(.cm-editor) {
  height: 100%;
}

.pane-divider {
  flex: 0 0 5px;
  cursor: col-resize;
  background: var(--te-border);
  touch-action: none;
}

.pane-divider:hover,
.pane-divider:focus-visible {
  background: var(--te-accent);
}

.preview-pane {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  overflow: auto;
  background: var(--te-body-bg);
}

.boot-hint {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  max-width: 340px;
  margin: 15vh auto 0;
  padding: 16px;
  border: 1px solid var(--te-border);
  border-radius: var(--te-radius-lg);
  background: var(--te-bg);
  color: var(--te-muted);
  font-size: 13px;
  text-align: center;
}

.boot-hint strong {
  color: var(--te-text);
}

.boot-spinner {
  width: 22px;
  height: 22px;
  border: 3px solid var(--te-border);
  border-top-color: var(--te-accent);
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
  border: 1px solid var(--te-border);
  border-radius: var(--te-radius-lg);
  background: var(--te-bg);
  color: var(--te-text);
  font-size: 12px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15);
}

.preview-zoom button {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--te-radius);
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.preview-zoom .te-icon {
  width: 16px;
  height: 16px;
}

.preview-zoom button:hover {
  background: var(--te-hover);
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

.present-offer {
  position: sticky;
  top: 8px;
  z-index: 5;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin: 8px 16px 0;
  padding: 12px 16px;
  border: 1px solid var(--te-border);
  border-radius: var(--te-radius-lg);
  background: var(--te-bg);
  color: var(--te-text);
  font-size: 13px;
}

.present-start {
  height: 40px;
  padding: 0 18px;
  font-size: 15px;
  font-weight: 600;
}

.error-banner {
  position: sticky;
  top: 8px;
  z-index: 5;
  margin: 8px 16px 0;
  padding: 8px 12px;
  border: 1px solid var(--te-error-border);
  border-radius: var(--te-radius-lg);
  background: var(--te-error-bg);
  color: var(--te-error-text);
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
  background: color-mix(in srgb, var(--oc-role-scrim, #000000) 35%, transparent);
}

.about-dialog {
  margin-top: 12vh;
  width: min(360px, 90%);
  padding: 14px 16px;
  border: 1px solid var(--te-border);
  border-radius: var(--te-radius-lg);
  background: var(--te-bg);
  color: var(--te-text);
  box-shadow: var(--te-shadow);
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
  color: var(--te-muted);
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
  color: var(--te-text);
  font-weight: 600;
}

.help-dialog .help-list code {
  display: block;
  margin-top: 2px;
  color: var(--te-muted);
}

.new-dialog {
  width: min(420px, 92%);
}

.new-dialog label {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 8px;
  color: var(--te-muted);
  font-size: 12px;
}

.new-dialog input,
.new-dialog select {
  padding: 4px 6px;
  border: 1px solid var(--te-field-border);
  border-radius: var(--te-radius);
  background: var(--te-field-bg);
  color: var(--te-text);
  font-size: 13px;
}

.new-dialog p {
  margin: 0 0 8px;
  font-size: 12px;
}

.rename-dialog-row {
  display: flex;
  align-items: baseline;
  gap: 4px;
}

.rename-dialog-row input {
  flex: 1;
  min-width: 0;
}

.names-dialog {
  width: min(620px, 92%);
}

.names-list {
  max-height: 50vh;
  margin: 0 0 8px;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.names-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  padding: 2px 0;
  font-size: 12px;
}

.names-row input[type='text'] {
  flex: 1;
  min-width: 120px;
}

.names-old {
  flex: 0 1 200px;
}

.names-note {
  flex-basis: 100%;
  padding-left: 22px;
  color: var(--te-muted);
}

.new-dialog-error {
  color: var(--te-error);
}

.new-dialog-hint {
  color: var(--te-muted);
}

.new-dialog-file {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 8px;
  color: var(--te-muted);
  font-size: 12px;
}

.new-dialog-file .new-dialog-hint {
  margin: 0;
}

.new-dialog-file-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.new-dialog-file-name {
  overflow: hidden;
  color: var(--te-text);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.about-actions button,
.new-dialog-file button {
  padding: 4px 12px;
  border: 1px solid var(--te-field-border);
  border-radius: var(--te-radius);
  background: var(--te-field-bg);
  color: var(--te-text);
  font-size: 13px;
  cursor: pointer;
}

.about-actions button:hover,
.new-dialog-file button:hover {
  background: var(--te-hover);
}
</style>
