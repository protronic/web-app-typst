#!/usr/bin/env node
// Browser smoke test for the OpenCloud integration of src/App.vue.
//
// Prerequisites: `pnpm exec vite --config vite.harness.config.ts` (port 5301)
// and a Chromium binary (defaults to the Playwright-managed install).
//
// Drives the real UI: compiles the sample Typst document to a preview,
// edits the source and asserts the AppWrapper contract
// (update:currentContent + save).
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {checkAssistant, checkImageNames} from './assistant-checks.mjs';
import {checkLsp} from './lsp-checks.mjs';
import {checkYjs} from './yjs-checks.mjs';

const browser = await chromium.launch({
  executablePath: process.env.HARNESS_CHROMIUM ?? '/opt/pw-browsers/chromium',
});
const page = await browser.newPage({viewport: {width: 1280, height: 900}});
const consoleLines = [];
page.on('console', (msg) => consoleLines.push(`[${msg.type()}] ${msg.text()}`));
page.on('pageerror', (err) => consoleLines.push(`[pageerror] ${err.message}`));

// Stands for a dark OpenCloud theme: the host sets these variables on :root.
const DARK_THEME = {
  '--oc-font-family': 'Inter, sans-serif',
  '--oc-role-surface': '#111415',
  '--oc-role-surface-dim': '#0c0f10',
  '--oc-role-surface-container': '#1d2021',
  '--oc-role-surface-container-highest': '#323537',
  '--oc-role-on-surface': '#e1e3e4',
  '--oc-role-on-surface-variant': '#bfc8cc',
  '--oc-role-outline': '#899296',
  '--oc-role-outline-variant': '#40484c',
  '--oc-role-secondary': '#b3cad5',
  '--oc-role-on-secondary': '#1e333c',
  '--oc-role-secondary-container': '#354a53',
  '--oc-role-error': '#ffb4ab',
  '--oc-role-on-error': '#690005',
  '--oc-role-error-container': '#93000a',
  '--oc-role-on-error-container': '#ffdad6',
};

const problems = [];
const check = (condition, message) => {
  if (!condition) problems.push(message);
};

try {
  await page.goto('http://localhost:5301/', {waitUntil: 'networkidle'});

  // 1. Existing documents open in the wiki reading mode: preview only,
  // compiled by the WASM pipeline, editor pane hidden.
  await page.waitForSelector('.typst-preview svg', {timeout: 60000});
  check(
    !(await page.locator('.editor-pane').isVisible()),
    'reading mode should hide the editor pane',
  );
  const previewText = await page.evaluate(
    () => document.querySelector('.typst-preview')?.shadowRoot?.textContent ?? '',
  );
  check(
    (previewText ?? '').replace(/\s+/g, '').includes('Testdokument'),
    'preview should render the heading text',
  );

  // 1b. Files the document references are read from the space on demand -
  // only those (no folder listing).
  check(
    (previewText ?? '').replace(/\s+/g, ' ').includes('Gruß aus dem Kapitel'),
    'imported kapitel.typ should be rendered',
  );
  const hasImage = await page.evaluate(
    () => !!document.querySelector('.typst-preview')?.shadowRoot?.querySelector('image'),
  );
  check(hasImage, 'image from bilder/logo.svg should be rendered');
  const reads = await page.evaluate(() => [...new Set(window.__harness.reads)].sort());
  check(
    JSON.stringify(reads) === JSON.stringify(['/bilder/logo.svg', '/kapitel.typ']),
    `only referenced files should be read, got ${JSON.stringify(reads)}`,
  );

  // 1c. The about dialog links to the license file next to manifest.json.
  await page.click('button[aria-label="Über Typst Editor"]');
  await page.waitForSelector('.about-dialog[aria-label="Über Typst Editor"]', {timeout: 5000});
  const licenseLink = page.locator('.about-dialog a:has-text("Lizenzen der mitgelieferten Bestandteile")');
  check(await licenseLink.isVisible(), 'about dialog should show the third-party license link');
  const licenseHref = await licenseLink.getAttribute('href');
  check(
    licenseHref?.endsWith('THIRD-PARTY-LICENSES.txt'),
    `license link should end on THIRD-PARTY-LICENSES.txt, got "${licenseHref}"`,
  );
  check(
    (await licenseLink.getAttribute('target')) === '_blank' &&
      (await licenseLink.getAttribute('rel')) === 'noopener',
    'license link should open safely in a new tab',
  );
  await page.click('.about-dialog button:has-text("Schließen")');
  check(
    (await page.locator('.about-dialog[aria-label="Über Typst Editor"]').count()) === 0,
    'about dialog should close',
  );

  // 2. Switching to edit mode shows the CodeMirror source.
  await page.click('button:has-text("Bearbeiten")');
  await page.waitForSelector('.cm-content', {timeout: 20000});
  const source = await page.textContent('.cm-content');
  check(source?.includes('Testdokument'), 'editor should show the sample source');

  // 2b. Typst syntax highlighting: heading, function call and string get
  // their own styles.
  const highlighted = await page.evaluate(
    () => document.querySelectorAll('.cm-content .cm-line span[class]').length,
  );
  check(highlighted >= 5, `source should be syntax highlighted (${highlighted} styled spans)`);

  // 3. Editing emits updated content through the AppWrapper contract.
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nNeuer Absatz aus dem Harness.');
  await page.waitForFunction(() => window.__harness.emitted.length > 0, null, {
    timeout: 15000,
  });
  const emitted = await page.evaluate(() => window.__harness.emitted.at(-1));
  check(
    emitted?.includes('Neuer Absatz aus dem Harness.'),
    'emitted content should include the typed text',
  );

  // 4. The preview follows the edit.
  await page.waitForFunction(
    () =>
      document
        .querySelector('.typst-preview')
        ?.shadowRoot?.textContent?.replace(/\s+/g, ' ')
        .includes('Neuer Absatz'),
    null,
    {timeout: 30000},
  );

  // 4b. The formatting toolbar wraps the selection and undo reverts it.
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('button[title="Fett"]');
  await page.waitForTimeout(200);
  const afterBold = await page.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '');
  check(afterBold.includes('**'), 'bold button should insert asterisks');
  await page.click('button[title="Rückgängig"]');
  await page.waitForTimeout(200);
  const afterUndo = await page.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '');
  check(!afterUndo.includes('**'), 'undo should revert the bold markers');

  // 4c. The preview zoom control scales the preview.
  await page.click('.preview-zoom button[title="Vergrößern"]');
  const zoomLabel = await page.textContent('.preview-zoom span');
  check(zoomLabel?.includes('120'), `zoom should show 120%, got "${zoomLabel}"`);
  await page.click('.preview-zoom button[title="Verkleinern"]');

  // 4d. PDF export writes the compiled PDF next to the .typ in OpenCloud.
  await page.click('button[title="Als PDF nach OpenCloud exportieren"]');
  await page.waitForFunction(() => window.__harness.pdfSaves.length > 0, null, {timeout: 30000});
  const pdfSave = await page.evaluate(() => window.__harness.pdfSaves.at(-1));
  check(pdfSave?.path === '/notizen.pdf', `pdf should land at /notizen.pdf, got "${pdfSave?.path}"`);
  const pdfHead = String.fromCharCode(...(pdfSave?.head ?? []));
  check(pdfHead === '%PDF-', `pdf content should start with %PDF-, got "${pdfHead}"`);
  check((pdfSave?.size ?? 0) > 1000, `pdf suspiciously small: ${pdfSave?.size} bytes`);

  // 5. The save button triggers the wrapper save.
  await page.click('button[title="In OpenCloud speichern"]');
  await page.waitForFunction(() => window.__harness.saves > 0, null, {timeout: 10000});

  // 5a. Image strip: the folder bilder/ next to the document is listed with
  // thumbnails from the preview service; the picture the document uses is
  // marked.
  await page.waitForSelector('.image-tile', {timeout: 10000});
  const tiles = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.image-tile')].map((tile) => ({
        name: tile.getAttribute('data-name'),
        used: tile.classList.contains('used'),
        thumbnail: tile.querySelector('img')?.getAttribute('src') ?? '',
      })),
    );
  const editorText = () => page.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '');
  const previewImages = () =>
    page.evaluate(
      () => document.querySelector('.typst-preview')?.shadowRoot?.querySelectorAll('image').length ?? 0,
    );
  let strip = await tiles();
  check(
    strip.length === 1 && strip[0].name === 'logo.svg' && strip[0].used,
    `image strip should list the used logo.svg, got ${JSON.stringify(strip)}`,
  );
  check(
    (await page.evaluate(() => window.__harness.lists.at(-1))) === '/bilder',
    'the folder bilder/ next to the document should be listed',
  );

  // 5a'. The strip folds down to its head line and back; the choice is kept.
  await page.click('.image-strip-toggle');
  check(
    (await page.locator('.image-tile').count()) === 0 &&
      (await page.locator('.image-strip-head').isVisible()) &&
      (await page.locator('.image-strip-count').textContent())?.trim() === '(1)',
    'collapsed image strip should show only its head line with the number of images',
  );
  check(
    (await page.evaluate(() => window.localStorage.getItem('typst-editor.imageStripCollapsed'))) === '1',
    'collapsing the image strip should be remembered',
  );
  await page.click('.image-strip-toggle');
  await page.waitForSelector('.image-tile', {timeout: 10000});
  check(
    (await page.evaluate(() => window.localStorage.getItem('typst-editor.imageStripCollapsed'))) === '0',
    'expanding the image strip should be remembered',
  );

  // 5b. A photo uploaded elsewhere appears when returning to the window,
  // newest first; a click inserts it at the cursor and the preview shows it.
  const makeImage = (width, height, type, noisy) =>
    page.evaluate(
      async ([w, h, mime, noise]) => {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const context = canvas.getContext('2d');
        context.fillStyle = '#c33';
        context.fillRect(0, 0, w, h);
        if (noise) {
          // Noise keeps the JPEG large, like a real photo.
          const data = context.getImageData(0, 0, w, h);
          for (let i = 0; i < data.data.length; i++) data.data[i] = (Math.random() * 255) | 0;
          context.putImageData(data, 0, 0);
        }
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, 0.9));
        window.__testImage = new File([blob], mime === 'image/png' ? 'image.png' : 'Foto vom Handy.jpg', {
          type: mime,
        });
        return blob.size;
      },
      [width, height, type, noisy],
    );
  await makeImage(64, 48, 'image/png', false);
  await page.waitForTimeout(3100);
  await page.evaluate(async () => {
    window.__files.set('/bilder/foto-neu.png', await window.__testImage.arrayBuffer());
    window.__mtimes.set('/bilder/foto-neu.png', Date.now());
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForFunction(() => document.querySelectorAll('.image-tile').length === 2, null, {
    timeout: 10000,
  });
  strip = await tiles();
  check(
    strip[0].name === 'foto-neu.png' && !strip[0].used,
    `the new photo should come first and unused, got ${JSON.stringify(strip)}`,
  );
  check(
    strip.every((tile) => tile.thumbnail.startsWith('data:image/svg+xml')),
    'thumbnails should come from the preview service',
  );
  check(
    !(await page.evaluate(() => window.__harness.reads.includes('/bilder/foto-neu.png'))),
    'listing must not read the original of an unused picture',
  );
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  // A click asks first how the picture goes in; Escape closes the menu
  // without inserting and returns the focus to the tile.
  await page.click('.image-tile[data-name="foto-neu.png"]');
  await page.waitForSelector('.image-menu', {timeout: 5000});
  check(
    await page.evaluate(() => document.activeElement?.getAttribute('data-as') === 'schritt'),
    'the image menu should take the focus on its first entry',
  );
  await page.keyboard.press('Escape');
  check(!(await page.locator('.image-menu').count()), 'Escape should close the image menu');
  check(
    await page.evaluate(() => document.activeElement?.getAttribute('data-name') === 'foto-neu.png'),
    'Escape should return the focus to the picture',
  );
  check(
    !(await page.evaluate(() => document.querySelector('.cm-content')?.textContent?.includes('foto-neu.png'))),
    'closing the image menu must not insert anything',
  );
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('.image-tile[data-name="foto-neu.png"]');
  await page.click('.image-menu [data-as="bild"]');
  await page.waitForFunction(
    () => document.querySelector('.cm-content')?.textContent?.includes('#image("bilder/foto-neu.png")'),
    null,
    {timeout: 10000},
  );
  await page.waitForFunction(
    () => document.querySelector('.typst-preview')?.shadowRoot?.querySelectorAll('image').length === 2,
    null,
    {timeout: 30000},
  );
  check((await tiles())[0].used, 'the inserted photo should be marked as used');

  // 5c. Deleted pictures (and with them the folder) lead to the missing-file
  // message, not to an empty document.
  await page.waitForTimeout(3100);
  await page.evaluate(() => {
    window.__files.delete('/bilder/foto-neu.png');
    window.__files.delete('/bilder/logo.svg');
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForFunction(
    () => document.querySelector('.error-banner')?.textContent?.includes('Datei nicht gefunden: bilder/'),
    null,
    {timeout: 30000},
  );
  check((await previewImages()) > 0, 'the preview should keep the last good document');
  await page.waitForSelector('.image-strip-empty', {timeout: 10000});

  // 5d. Ctrl+V with a screenshot in the clipboard: the folder is created,
  // the file gets a telling name and is inserted.
  const dispatchImage = (kind) =>
    page.evaluate((eventKind) => {
      const transfer = new DataTransfer();
      transfer.items.add(window.__testImage);
      const target = document.querySelector('.cm-content');
      const box = target.getBoundingClientRect();
      target.dispatchEvent(
        eventKind === 'paste'
          ? new ClipboardEvent('paste', {clipboardData: transfer, bubbles: true, cancelable: true})
          : new DragEvent('drop', {
              dataTransfer: transfer,
              clientX: box.left + 40,
              clientY: box.bottom - 4,
              bubbles: true,
              cancelable: true,
            }),
      );
    }, kind);
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await dispatchImage('paste');
  await page.waitForFunction(() => window.__harness.uploads.length === 1, null, {timeout: 10000});
  const pasted = await page.evaluate(() => window.__harness.uploads[0]);
  check(
    /^\/bilder\/bildschirmfoto-\d{4}-\d\d-\d\d-\d{4}\.png$/.test(pasted.path),
    `pasted screenshot should get a telling name in bilder/, got "${pasted.path}"`,
  );
  check(
    JSON.stringify(await page.evaluate(() => window.__harness.foldersCreated)) === '["/bilder"]',
    'the missing folder bilder/ should be created once',
  );
  await page.waitForFunction(
    (path) => document.querySelector('.cm-content')?.textContent?.includes(`#image("${path}")`),
    pasted.path.slice(1),
    {timeout: 10000},
  );

  // 5e. A large photo dropped on the source is stored unchanged and inserted
  // as scaled-down copy (long side 2000 pixels).
  const photoBytes = await makeImage(3000, 2000, 'image/jpeg', true);
  check(photoBytes > 1024 * 1024, `test photo should exceed 1 MB, got ${photoBytes}`);
  await dispatchImage('drop');
  await page.waitForFunction(() => window.__harness.uploads.length === 3, null, {timeout: 30000});
  const dropped = await page.evaluate(async () => {
    const small = await createImageBitmap(new Blob([window.__files.get('/bilder/Foto-vom-Handy-klein.jpg')]));
    return {
      uploads: window.__harness.uploads.slice(1),
      smallSize: [small.width, small.height],
    };
  });
  check(
    dropped.uploads[0].path === '/bilder/Foto-vom-Handy.jpg' && dropped.uploads[0].size === photoBytes,
    `the original should be uploaded unchanged, got ${JSON.stringify(dropped.uploads)}`,
  );
  check(
    dropped.uploads[1].path === '/bilder/Foto-vom-Handy-klein.jpg' && dropped.uploads[1].size < photoBytes / 2,
    `a scaled-down copy should be uploaded, got ${JSON.stringify(dropped.uploads)}`,
  );
  check(
    JSON.stringify(dropped.smallSize) === '[2000,1333]',
    `the copy should be 2000 pixels wide, got ${JSON.stringify(dropped.smallSize)}`,
  );
  await page.waitForFunction(
    () =>
      document.querySelector('.cm-content')?.textContent?.includes('#image("bilder/Foto-vom-Handy-klein.jpg")'),
    null,
    {timeout: 10000},
  );
  strip = await tiles();
  check(
    strip.length === 2 && strip.every((tile) => tile.used) && !strip.some((tile) => tile.name.includes('-klein')),
    `the strip should show the originals as used and hide the copy, got ${JSON.stringify(strip)}`,
  );

  // 5f. "Aus OpenCloud holen …": a picture from elsewhere in OpenCloud is
  // copied to bilder/ through the (mocked) file dialog. It shows in the strip
  // and is not inserted; the original stays where it is.
  const fetchImage = async (path, space) => {
    const before = await page.evaluate(
      ([pick, pickSpace]) => {
        window.__pick = pick;
        window.__pickSpace = pickSpace;
        return {
          uploads: window.__harness.uploads.length,
          notice: document.querySelector('.image-strip-notice')?.textContent ?? '',
        };
      },
      [path, space],
    );
    await page.click('.image-strip-fetch:not([disabled])');
    await page.waitForFunction(
      (old) => {
        const notice = document.querySelector('.image-strip-notice')?.textContent;
        return !!notice && notice !== old;
      },
      before.notice,
      {timeout: 30000},
    );
    return page.evaluate(
      (from) => ({
        uploads: window.__harness.uploads.slice(from).map((upload) => upload.path),
        notice: document.querySelector('.image-strip-notice')?.textContent?.trim() ?? '',
      }),
      before.uploads,
    );
  };
  await page.evaluate((screenshotPath) => {
    window.__files.set('/fotos/Gehäuse außen.png', window.__files.get(screenshotPath));
    window.__files.set('/fotos/Foto-vom-Handy.jpg', window.__files.get('/bilder/Foto-vom-Handy.jpg'));
  }, pasted.path);
  const sourceBeforeFetch = await page.evaluate(() => document.querySelector('.cm-content')?.textContent);
  let fetched = await fetchImage('/fotos/Gehäuse außen.png');
  check(
    JSON.stringify(await page.evaluate(() => window.__harness.picks.at(-1))) ===
      '["png","jpg","jpeg","gif","webp"]',
    'the file dialog should offer the image types',
  );
  check(
    JSON.stringify(fetched.uploads) === '["/bilder/Gehäuse-außen.png"]' && fetched.notice.includes('Gehäuse-außen.png'),
    `the picked image should land in bilder/ under a cleaned name, got ${JSON.stringify(fetched)}`,
  );
  check(
    await page.evaluate(() => window.__files.has('/fotos/Gehäuse außen.png')),
    'the original of a fetched image should stay where it is',
  );
  strip = await tiles();
  check(
    strip.some((tile) => tile.name === 'Gehäuse-außen.png' && !tile.used),
    `the fetched image should show in the strip as unused, got ${JSON.stringify(strip)}`,
  );
  check(
    (await page.evaluate(() => document.querySelector('.cm-content')?.textContent)) === sourceBeforeFetch,
    'a fetched image should not be inserted into the document',
  );
  // The same name again gets a number.
  fetched = await fetchImage('/fotos/Gehäuse außen.png');
  check(
    JSON.stringify(fetched.uploads) === '["/bilder/Gehäuse-außen-2.png"]',
    `the same name should get a number, got ${JSON.stringify(fetched)}`,
  );
  // A large photo gets its small copy at once; the strip hides the copy.
  fetched = await fetchImage('/fotos/Foto-vom-Handy.jpg');
  check(
    JSON.stringify(fetched.uploads) === '["/bilder/Foto-vom-Handy-2.jpg","/bilder/Foto-vom-Handy-2-klein.jpg"]',
    `a fetched large photo should get a small copy, got ${JSON.stringify(fetched)}`,
  );
  const fetchedSmall = await page.evaluate(async () => {
    const small = await createImageBitmap(new Blob([window.__files.get('/bilder/Foto-vom-Handy-2-klein.jpg')]));
    return [small.width, small.height];
  });
  check(
    JSON.stringify(fetchedSmall) === '[2000,1333]',
    `the small copy of a fetched photo should be 2000 pixels wide, got ${JSON.stringify(fetchedSmall)}`,
  );
  strip = await tiles();
  check(
    strip.some((tile) => tile.name === 'Foto-vom-Handy-2.jpg') && !strip.some((tile) => tile.name.includes('-klein')),
    `the strip should show the fetched photo without its copy, got ${JSON.stringify(strip)}`,
  );
  // A file of the document's own bilder/ is not copied again …
  fetched = await fetchImage('/bilder/Gehäuse-außen.png');
  check(
    fetched.uploads.length === 0 && fetched.notice.includes('liegt schon in bilder/'),
    `a file of the own bilder/ should not be copied, got ${JSON.stringify(fetched)}`,
  );
  // … but the same path in another space is another file.
  fetched = await fetchImage('/bilder/Gehäuse-außen.png', 'space-2');
  check(
    JSON.stringify(fetched.uploads) === '["/bilder/Gehäuse-außen-3.png"]',
    `the same path in another space should be copied, got ${JSON.stringify(fetched)}`,
  );
  // A file that cannot be read leaves a notice in the strip.
  fetched = await fetchImage('/fotos/fehlt.png');
  check(
    fetched.uploads.length === 0 && fetched.notice.includes('konnte nicht gelesen werden'),
    `a failed read should show a notice, got ${JSON.stringify(fetched)}`,
  );
  // So does a failed upload.
  await page.evaluate(() => {
    window.__uploadFails = true;
  });
  fetched = await fetchImage('/fotos/Gehäuse außen.png');
  check(
    fetched.uploads.length === 0 && fetched.notice.includes('konnte nicht nach bilder/ kopiert werden'),
    `a failed upload should show a notice, got ${JSON.stringify(fetched)}`,
  );
  await page.evaluate(() => {
    window.__uploadFails = false;
    window.__pick = undefined;
    window.__pickSpace = undefined;
  });

  // 5g. "Umbenennen …": the file and its small copy get the new name, all
  // references of the document follow in one step that Ctrl+Z takes back.
  const bilder = () =>
    page.evaluate(() => [...window.__files.keys()].filter((path) => path.startsWith('/bilder/')).sort());
  const openRename = async (name) => {
    await page.click(`.image-tile[data-name="${name}"]`);
    await page.click('.image-menu [data-as="umbenennen"]');
    await page.waitForSelector('.rename-dialog', {timeout: 5000});
  };
  const renameError = () =>
    page.evaluate(() => document.querySelector('.rename-dialog .new-dialog-error')?.textContent?.trim() ?? '');
  // A second reference, to the original itself.
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n#image("bilder/Foto-vom-Handy.jpg")');
  const sourceBeforeRename = await editorText();
  const filesBeforeRename = await bilder();
  check(
    sourceBeforeRename.includes('"bilder/Foto-vom-Handy-klein.jpg"') &&
      sourceBeforeRename.includes('"bilder/Foto-vom-Handy.jpg"'),
    'the document should refer to the photo and to its small copy before renaming',
  );
  await openRename('Foto-vom-Handy.jpg');
  check(
    (await page.inputValue('.rename-dialog input[name="name"]')) === 'Foto-vom-Handy' &&
      (await page.locator('.rename-dialog-row span').textContent()) === '.jpg',
    'the rename dialog should ask for the name without its extension',
  );
  const renameHint = (await page.locator('.rename-dialog .new-dialog-hint').textContent()) ?? '';
  check(
    renameHint.includes('2 Verweise') && renameHint.includes('Andere .typ-Dateien im selben Ordner bleiben unverändert'),
    `the rename dialog should name the references and the other documents, got "${renameHint}"`,
  );
  // A taken name is refused.
  await page.fill('.rename-dialog input[name="name"]', 'Foto vom Handy 2');
  check(
    (await renameError()).includes('„Foto-vom-Handy-2.jpg“ ist in bilder/ schon vergeben') &&
      (await page.isDisabled('.rename-dialog button[type="submit"]')),
    `a taken name should be refused, got "${await renameError()}"`,
  );
  // A failed move leaves the document and the files alone …
  await page.fill('.rename-dialog input[name="name"]', 'Gehäuse: offen?');
  check(
    ((await page.locator('.rename-dialog .new-dialog-path').textContent()) ?? '').includes('bilder/Gehäuse-offen.jpg'),
    'the rename dialog should show the cleaned name with the old extension',
  );
  await page.evaluate(() => {
    window.__moveFails = '/bilder/';
  });
  await page.click('.rename-dialog button[type="submit"]');
  await page.waitForFunction(
    () => document.querySelector('.rename-dialog .new-dialog-error')?.textContent?.includes('Umbenennen fehlgeschlagen'),
    null,
    {timeout: 10000},
  );
  check((await editorText()) === sourceBeforeRename, 'a failed move must not change the document');
  check(
    JSON.stringify(await bilder()) === JSON.stringify(filesBeforeRename),
    'a failed move must not rename anything',
  );
  // … also when only the small copy cannot be moved: the photo gets its old name back.
  await page.evaluate(() => {
    window.__moveFails = '-klein';
  });
  await page.click('.rename-dialog button[type="submit"]:not([disabled])');
  await page.waitForFunction(() => window.__harness.moves.length === 2, null, {timeout: 10000});
  await page.waitForSelector('.rename-dialog button[type="submit"]:not([disabled])', {timeout: 10000});
  check(
    JSON.stringify(await page.evaluate(() => window.__harness.moves)) ===
      JSON.stringify([
        {from: '/bilder/Foto-vom-Handy.jpg', to: '/bilder/Gehäuse-offen.jpg'},
        {from: '/bilder/Gehäuse-offen.jpg', to: '/bilder/Foto-vom-Handy.jpg'},
      ]) &&
      (await editorText()) === sourceBeforeRename &&
      (await renameError()).includes('Umbenennen fehlgeschlagen'),
    `a failed move of the small copy should move the photo back, got ${JSON.stringify(await page.evaluate(() => window.__harness.moves))}`,
  );
  // Now it works.
  await page.evaluate(() => {
    window.__moveFails = undefined;
  });
  await page.click('.rename-dialog button[type="submit"]:not([disabled])');
  await page.waitForFunction(() => !document.querySelector('.rename-dialog'), null, {timeout: 10000});
  const filesAfterRename = await bilder();
  check(
    filesAfterRename.includes('/bilder/Gehäuse-offen.jpg') &&
      filesAfterRename.includes('/bilder/Gehäuse-offen-klein.jpg') &&
      !filesAfterRename.includes('/bilder/Foto-vom-Handy.jpg') &&
      !filesAfterRename.includes('/bilder/Foto-vom-Handy-klein.jpg') &&
      filesAfterRename.length === filesBeforeRename.length,
    `the photo and its small copy should have the new name, got ${JSON.stringify(filesAfterRename)}`,
  );
  const sourceAfterRename = await editorText();
  check(
    sourceAfterRename ===
      sourceBeforeRename
        .replace('"bilder/Foto-vom-Handy-klein.jpg"', '"bilder/Gehäuse-offen-klein.jpg"')
        .replace('"bilder/Foto-vom-Handy.jpg"', '"bilder/Gehäuse-offen.jpg"'),
    `all references should follow the new name, got "${sourceAfterRename.slice(-160)}"`,
  );
  strip = await tiles();
  check(
    strip.some((tile) => tile.name === 'Gehäuse-offen.jpg' && tile.used) &&
      !strip.some((tile) => tile.name === 'Foto-vom-Handy.jpg' || tile.name.includes('-klein')),
    `the strip should show the renamed photo as used, got ${JSON.stringify(strip)}`,
  );
  check(
    ((await page.locator('.image-strip-notice').textContent()) ?? '').includes('2 Verweise'),
    'the strip should report the rename',
  );
  // One Ctrl+Z restores the text (the editor has the focus again).
  await page.keyboard.press('Control+z');
  check((await editorText()) === sourceBeforeRename, 'Ctrl+Z should restore all references in one step');
  await page.keyboard.press('Control+y');
  check((await editorText()) === sourceAfterRename, 'redo should bring the new references back');
  await page.keyboard.press('Control+End');
  for (let i = 0; i < '\n#image("bilder/Gehäuse-offen.jpg")'.length; i++) {
    await page.keyboard.press('Backspace');
  }
  check(
    !(await editorText()).includes('"bilder/Gehäuse-offen.jpg"') &&
      (await editorText()).includes('"bilder/Gehäuse-offen-klein.jpg"'),
    'the test reference should be gone again',
  );

  // The deleted pictures come back; the document compiles again.
  await page.waitForTimeout(3100);
  await page.evaluate(async () => {
    window.__files.set(
      '/bilder/logo.svg',
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18" fill="teal"/></svg>',
    );
    const transfer = await new Promise((resolve) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 8;
      canvas.toBlob(resolve, 'image/png');
    });
    window.__files.set('/bilder/foto-neu.png', await transfer.arrayBuffer());
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForFunction(
    () =>
      !document.querySelector('.error-banner') &&
      document.querySelector('.typst-preview')?.shadowRoot?.querySelectorAll('image').length === 4,
    null,
    {timeout: 30000},
  );
  // Focus refreshes are throttled; the next ones belong to the steps below.
  await page.waitForTimeout(3100);

  // 6. A syntax error surfaces in the error banner and recovers.
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n$ unclosed');
  await page.waitForSelector('.error-banner', {timeout: 30000});
  for (let i = 0; i < '\n$ unclosed'.length; i++) {
    await page.keyboard.press('Backspace');
  }
  await page.waitForFunction(
    () => !document.querySelector('.error-banner'),
    null,
    {timeout: 30000},
  );

  // 6a. A missing file is reported with its name and marked in the source;
  // creating it elsewhere in OpenCloud and returning to the window fixes it.
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n#include "fehlt.typ"');
  await page.waitForFunction(
    () => document.querySelector('.error-banner')?.textContent?.includes('fehlt.typ'),
    null,
    {timeout: 30000},
  );
  await page.waitForSelector('.cm-lintRange-error', {timeout: 10000});
  const banner = await page.textContent('.error-banner');
  check(/:\d+:\d+:/.test(banner ?? ''), `error should name line and column, got "${banner}"`);
  await page.evaluate(() => {
    window.__files.set('/fehlt.typ', 'Jetzt angelegt.');
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForFunction(
    () =>
      !document.querySelector('.error-banner') &&
      document
        .querySelector('.typst-preview')
        ?.shadowRoot?.textContent?.replace(/\s+/g, ' ')
        .includes('Jetzt angelegt'),
    null,
    {timeout: 30000},
  );
  check(
    (await page.locator('.cm-lintRange-error').count()) === 0,
    'error marker should disappear after the fix',
  );

  // 6a2. A changed imported file is picked up when returning to the window
  // (focus refreshes are throttled to one per 3 s).
  await page.waitForTimeout(3100);
  await page.evaluate(() => {
    window.__files.set('/kapitel.typ', '#let gruss = [Geändert in OpenCloud.]\n');
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForFunction(
    () =>
      document
        .querySelector('.typst-preview')
        ?.shadowRoot?.textContent?.replace(/\s+/g, ' ')
        .includes('Geändert in OpenCloud'),
    null,
    {timeout: 30000},
  );
  for (let i = 0; i < '\n#include "fehlt.typ"'.length; i++) {
    await page.keyboard.press('Backspace');
  }

  // 6b. The preview styles must not leak into the host document: an icon
  // svg outside the app keeps its fill (the reported disappearing close X).
  const iconVisible = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.innerHTML =
      '<svg id="host-icon-probe" width="16" height="16"><path d="M2 2 L14 14 M14 2 L2 14"/></svg>';
    document.body.append(probe);
    const path = probe.querySelector('path');
    const fill = path ? getComputedStyle(path).fill : 'missing';
    const svgFill = getComputedStyle(probe.querySelector('svg')).fill;
    probe.remove();
    return {fill, svgFill};
  });
  check(
    iconVisible.svgFill !== 'none',
    `typst styles must not leak (host svg fill is "${iconVisible.svgFill}")`,
  );

  // 6c. A real mouse click on the wiki link (hit-testing through the shadow
  // DOM) navigates via the mocked router bridge; the mock swaps in an empty
  // "new page", which must open in edit mode.
  const linkBox = await page.evaluate(() => {
    const shadow = document.querySelector('.typst-preview')?.shadowRoot;
    const anchors = [...(shadow?.querySelectorAll('a') ?? [])];
    const hrefOf = (a) => a.getAttribute('href') ?? a.getAttribute('xlink:href') ?? '';
    const wiki = anchors.find((a) => hrefOf(a).includes('zweite-seite'));
    if (!wiki) return {count: anchors.length};
    const rect = wiki.getBoundingClientRect();
    return {
      count: anchors.length,
      href: hrefOf(wiki),
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    };
  });
  check(
    linkBox.href !== undefined,
    `preview should contain the wiki link (found ${linkBox.count} links)`,
  );
  if (linkBox.href !== undefined) {
    await page.mouse.click(linkBox.x, linkBox.y);
  }
  await page.waitForFunction(() => window.__harness.wikiNav.length > 0, null, {timeout: 5000});
  const nav = await page.evaluate(() => window.__harness.wikiNav.at(-1));
  check(nav?.space === 'space-1', `wiki nav should carry the space, got "${nav?.space}"`);
  check(
    nav?.to === '/zweite-seite.typ',
    `wiki nav target should resolve to /zweite-seite.typ, got "${nav?.to}"`,
  );
  await page.waitForTimeout(500);
  check(
    await page.locator('.editor-pane').isVisible(),
    'empty new wiki page should open in edit mode',
  );
  const newPageSource = await page.evaluate(
    () => document.querySelector('.cm-content')?.textContent ?? 'missing',
  );
  check(
    newPageSource.trim() === '',
    `new wiki page should start empty, got "${newPageSource.slice(0, 60)}"`,
  );

  // 6d. The toolbar no longer offers a switch to the removed WYSIWYG editor.
  check(
    (await page.locator('.typst-editor button:has-text("WYSIWYG")').count()) === 0,
    'toolbar must not offer a WYSIWYG button',
  );

  // 6e. Building blocks: the insert menu puts a step below the cursor and
  // adds the template import. The space has no template yet, so the editor
  // writes the starting version to its fixed place and the step compiles.
  const TEMPLATE = '/vorlagen/arbeitsanweisung.typ';
  const sourceText = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.cm-content .cm-line')].map((line) => line.textContent).join('\n'),
    );
  const insertBlock = async (id) => {
    await page.click('.insert-toggle');
    await page.click(`.insert-menu [data-block="${id}"]`);
  };
  const previewIdle = async () => {
    await page.waitForTimeout(700);
    await page.waitForFunction(
      () => !document.querySelector('.status-hint')?.textContent?.includes('Kompiliere'),
      null,
      {timeout: 60000},
    );
  };
  await page.click('.cm-content');
  await insertBlock('schritt');
  check(
    (await sourceText()).startsWith(`#import "${TEMPLATE}": *\n\n#schritt[Titel][`),
    `the menu should insert the import and a step, got "${(await sourceText()).slice(0, 80)}"`,
  );
  check((await page.locator('.insert-menu').count()) === 0, 'the insert menu should close after a choice');
  await page.keyboard.type('Deckel abnehmen');
  check((await sourceText()).includes('#schritt[Deckel abnehmen]['), 'typing should replace the selected placeholder');
  await page.waitForFunction((path) => window.__files.has(path), TEMPLATE, {timeout: 30000});
  await previewIdle();
  check(
    (await page.evaluate(() => window.__harness.foldersCreated)).includes('/vorlagen'),
    'the folder of the template should be created',
  );
  check(
    (await page.locator('.error-banner').count()) === 0,
    `a step should compile against the created template: ${await page.locator('.error-banner').allTextContents()}`,
  );
  // The next block goes below the step, not into its body.
  await insertBlock('hinweis-warnung');
  check(
    /\n\]\n\n#hinweis\(art: "warnung", titel: \[Titel\]\)\[\n {2}Text\n\]$/.test(await sourceText()),
    'a block should be inserted below the step the cursor is in',
  );
  for (const id of ['pruefungen', 'abhaken', 'ausfuellen', 'unterschriften']) await insertBlock(id);
  await previewIdle();
  check(
    (await page.locator('.error-banner').count()) === 0,
    `all building blocks should compile: ${await page.locator('.error-banner').allTextContents()}`,
  );

  // 6f. The short help lists the building blocks.
  await page.click('.help-toggle');
  const helpText = (await page.textContent('.help-dialog')) ?? '';
  check(
    ['Schritt mit Foto', 'Hinweis', 'Prüftabelle', 'Unterschriften', '#marke(1)', TEMPLATE].every((word) =>
      helpText.includes(word),
    ),
    'the short help should explain the building blocks',
  );
  await page.click('.help-dialog button:has-text("Schließen")');

  // 6g. New from template: a folder for the instruction with the document
  // (head filled in) and bilder/; it opens ready for writing.
  await page.click('button:has-text("Neu aus Vorlage")');
  check(
    (await page.inputValue('.new-dialog input[name="erstellt"]')) === 'Erika Beispiel',
    'the author should be preset with the logged-in user',
  );
  await page.fill('.new-dialog input[name="nummer"]', 'AA-007');
  await page.fill('.new-dialog input[name="titel"]', 'Lüfter tauschen');
  await page.fill('.new-dialog input[name="erstellt"]', 'M. Muster');
  const newPath = '/aa-007-luefter-tauschen/aa-007-luefter-tauschen.typ';
  check(
    ((await page.textContent('.new-dialog-path')) ?? '').includes(newPath),
    'the dialog should show where the document is created',
  );
  await page.click('.new-dialog button:has-text("Anlegen")');
  await page.waitForFunction((path) => window.__harness.wikiNav.at(-1)?.to === path, newPath, {timeout: 10000});
  await page.waitForFunction(() => !document.querySelector('.new-dialog'), null, {timeout: 10000});
  const created = await page.evaluate((path) => {
    const content = window.__files.get(path);
    return {
      source: content === undefined ? '' : new TextDecoder().decode(content),
      folders: window.__harness.foldersCreated,
    };
  }, newPath);
  check(
    created.source.includes(`#import "${TEMPLATE}": *`) &&
      created.source.includes('nummer: "AA-007"') &&
      created.source.includes('titel: "Lüfter tauschen"') &&
      created.source.includes('erstellt: "M. Muster"') &&
      /datum: "\d\d\.\d\d\.\d{4}"/.test(created.source),
    `the new document should have its head filled in, got "${created.source.slice(0, 200)}"`,
  );
  check(
    created.folders.includes('/aa-007-luefter-tauschen') &&
      created.folders.includes('/aa-007-luefter-tauschen/bilder'),
    `folder and bilder/ of the new instruction should be created, got ${JSON.stringify(created.folders)}`,
  );
  check(await page.locator('.editor-pane').isVisible(), 'the new instruction should open in edit mode');
  await previewIdle();
  const newPreview = await page.evaluate(
    () => document.querySelector('.typst-preview')?.shadowRoot?.textContent?.replace(/\s+/g, ' ') ?? '',
  );
  check(
    newPreview.includes('Lüfter tauschen') && newPreview.includes('AA-007'),
    'the preview should show the head of the new instruction',
  );
  // Creating the same instruction again is refused, nothing is overwritten.
  await page.click('button:has-text("Neu aus Vorlage")');
  check(
    (await page.inputValue('.new-dialog input[name="erstellt"]')) === 'M. Muster',
    'an author entered by hand should stay',
  );
  await page.fill('.new-dialog input[name="nummer"]', 'AA-007');
  await page.fill('.new-dialog input[name="titel"]', 'Lüfter tauschen');
  await page.click('.new-dialog button:has-text("Anlegen")');
  await page.waitForSelector('.new-dialog-error', {timeout: 10000});
  await page.click('.new-dialog button:has-text("Abbrechen")');

  // 6h. Acceptance: three steps with photos without typing Typst code. Each
  // photo is chosen in the menu, stored in bilder/ and handed to the step as
  // content (`bild: image("bilder/…")`).
  const pixel = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );
  for (const number of [1, 2, 3]) {
    await page.click('.insert-toggle');
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.click(`.insert-menu [data-block="schritt-foto"]`),
    ]);
    await chooser.setFiles({name: `Foto ${number}.png`, mimeType: 'image/png', buffer: pixel});
    await page.waitForFunction(
      (name) => document.querySelector('.cm-content')?.textContent?.includes(`bilder/${name}"))[Titel]`),
      `Foto-${number}.png`,
      {timeout: 10000},
    );
    await page.keyboard.type(`Schritt ${number}`);
  }
  const stepSource = await sourceText();
  check(
    [1, 2, 3].every((number) =>
      stepSource.includes(`\n#schritt(bild: image("bilder/Foto-${number}.png"))[Schritt ${number}][Text]`),
    ),
    `three steps with photo should stand below each other, got "${stepSource.slice(-300)}"`,
  );
  check(
    await page.evaluate(() =>
      [1, 2, 3].every((number) => window.__files.has(`/aa-007-luefter-tauschen/bilder/Foto-${number}.png`)),
    ),
    'the photos should be stored in bilder/ of the new instruction',
  );
  await page.waitForFunction(
    () => (document.querySelector('.typst-preview')?.shadowRoot?.querySelectorAll('image').length ?? 0) === 3,
    null,
    {timeout: 60000},
  );
  check(
    (await page.locator('.error-banner').count()) === 0,
    `the steps with photos should compile: ${await page.locator('.error-banner').allTextContents()}`,
  );

  // 6i. A change to the template in the space (accent colour) reaches the
  // document; an existing template is never overwritten by the editor.
  const previewHtml = () =>
    page.evaluate(() => document.querySelector('.typst-preview')?.shadowRoot?.innerHTML ?? '');
  check(
    (await previewHtml()).includes('#0b4f6c') && !(await previewHtml()).includes('#12ab34'),
    'the preview should use the accent colour of the starting template',
  );
  await page.waitForTimeout(3100);
  await page.evaluate((path) => {
    const template = new TextDecoder().decode(window.__files.get(path));
    window.__files.set(path, template.replace('#let akzent = rgb("#0b4f6c")', '#let akzent = rgb("#12ab34")'));
    window.dispatchEvent(new Event('focus'));
  }, TEMPLATE);
  await page.waitForFunction(
    () => document.querySelector('.typst-preview')?.shadowRoot?.innerHTML.includes('#12ab34'),
    null,
    {timeout: 60000},
  );
  check(
    (await page.evaluate(() => window.__harness.uploads.filter((upload) => upload.path.startsWith('/vorlagen/')))).length === 1,
    'the template should be written once only',
  );

  // 6j. New from template, kind "Präsentation": no document number, the
  // presentation template is written next to the other one, the document has
  // a title slide and one content slide, and the insert menu and the short
  // help offer the kinds of slides.
  const SLIDES = '/vorlagen/praesentation.typ';
  const shot = async (name) => {
    if (process.env.HARNESS_SCREENSHOTS) {
      await page.screenshot({path: `${process.env.HARNESS_SCREENSHOTS}/${name}.png`});
    }
  };
  check(
    (await page.locator('.insert-menu [data-block="folie"]').count()) === 0 &&
      !(await page.evaluate((path) => window.__files.has(path), SLIDES)),
    'an instruction should neither offer slides nor create the presentation template',
  );
  await page.click('button:has-text("Neu aus Vorlage")');
  check(
    (await page.locator('.new-dialog select[name="art"] option').allTextContents()).includes('Präsentation'),
    'the dialog should offer the kind "Präsentation"',
  );
  // The space has no folder /vorlagen/muster/: the kinds that come with the
  // editor and nothing else. The line below the select says where own
  // templates go; without the assistant no file is asked for.
  await page.waitForFunction(() => window.__harness.lists.includes('/vorlagen/muster'), null, {timeout: 10000});
  await page.waitForTimeout(200);
  check(
    (await page.locator('.new-dialog select[name="art"] option').allTextContents()).join('|') ===
      'Arbeitsanweisung|Prüfanleitung|Präsentation' &&
      (await page.locator('.new-dialog select[name="art"] optgroup').count()) === 0,
    'without own templates the dialog should offer exactly the three kinds, ungrouped',
  );
  const templateHint = ((await page.textContent('.new-dialog-hint')) ?? '').replace(/\s+/g, ' ');
  check(
    templateHint.includes('/vorlagen/muster/') && templateHint.includes('{{titel}}, {{nummer}}, {{autor}}, {{datum}}'),
    `the dialog should say where own templates go and name the placeholders, got "${templateHint}"`,
  );
  check(
    (await page.locator('.new-dialog-file').count()) === 0,
    'without the assistant the dialog should not offer to take the content from a file',
  );
  await page.selectOption('.new-dialog select[name="art"]', 'Präsentation');
  check(
    (await page.locator('.new-dialog input[name="nummer"]').count()) === 0,
    'a presentation should not ask for a document number',
  );
  await page.fill('.new-dialog input[name="titel"]', 'Nullserie KS-24');
  const slidesPath = '/nullserie-ks-24/nullserie-ks-24.typ';
  check(
    ((await page.textContent('.new-dialog-path')) ?? '').includes(slidesPath),
    `the dialog should show where the presentation is created, got "${await page.textContent('.new-dialog-path')}"`,
  );
  await shot('neu-aus-vorlage-praesentation');
  await page.click('.new-dialog button:has-text("Anlegen")');
  await page.waitForFunction((path) => window.__harness.wikiNav.at(-1)?.to === path, slidesPath, {timeout: 10000});
  await page.waitForFunction(() => !document.querySelector('.new-dialog'), null, {timeout: 10000});
  const slidesSource = await page.evaluate((path) => {
    const content = window.__files.get(path);
    return content === undefined ? '' : new TextDecoder().decode(content);
  }, slidesPath);
  check(
    slidesSource.includes(`#import "${SLIDES}": *`) &&
      slidesSource.includes('#show: praesentation.with(') &&
      slidesSource.includes('titel: "Nullserie KS-24"') &&
      slidesSource.includes('autor: "M. Muster"') &&
      /datum: "\d\d\.\d\d\.\d{4}"/.test(slidesSource) &&
      slidesSource.includes('#folie['),
    `the new presentation should have a title slide and a content slide, got "${slidesSource.slice(0, 300)}"`,
  );
  check(
    await page.evaluate((path) => window.__files.has(path), SLIDES),
    'the presentation template should be written to the space',
  );
  const slideCount = () =>
    page.evaluate(() => document.querySelector('.typst-preview')?.shadowRoot?.querySelectorAll('.typst-page').length ?? 0);
  await page.waitForFunction(
    () => document.querySelector('.typst-preview')?.shadowRoot?.textContent?.includes('Folientitel'),
    null,
    {timeout: 60000},
  );
  await previewIdle();
  check(
    (await page.locator('.error-banner').count()) === 0,
    `the new presentation should compile: ${await page.locator('.error-banner').allTextContents()}`,
  );
  check((await slideCount()) === 2, `the new presentation should have two slides, got ${await slideCount()}`);
  const slideSize = await page.evaluate(() => {
    const svg = document.querySelector('.typst-preview')?.shadowRoot?.querySelector('.typst-page');
    return {width: Number(svg?.getAttribute('data-page-width')), height: Number(svg?.getAttribute('data-page-height'))};
  });
  check(
    Math.abs(slideSize.width / slideSize.height - 16 / 9) < 0.01,
    `slides should be 16:9, got ${JSON.stringify(slideSize)}`,
  );
  // The kinds of slides come first in the menu, the other blocks stay.
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('.insert-toggle');
  const menuBlocks = await page.locator('.insert-menu [data-block]').evaluateAll((items) =>
    items.map((item) => item.getAttribute('data-block')),
  );
  check(
    ['folie', 'abschnitt', 'fotofolie', 'vollbild', 'abschluss', 'schritt'].every((id) => menuBlocks.includes(id)),
    `a presentation should offer the kinds of slides, got ${JSON.stringify(menuBlocks)}`,
  );
  await page.click('.insert-menu [data-block="abschnitt"]');
  await page.keyboard.type('Erfahrungen');
  await insertBlock('folie');
  await insertBlock('abschluss');
  check(
    !(await sourceText()).includes('arbeitsanweisung.typ'),
    'a block in a presentation must not add the import of the other template',
  );
  await page.waitForFunction(
    () => (document.querySelector('.typst-preview')?.shadowRoot?.querySelectorAll('.typst-page').length ?? 0) === 5,
    null,
    {timeout: 60000},
  ).catch(() => undefined);
  await previewIdle();
  check(
    (await page.locator('.error-banner').count()) === 0,
    `the inserted slides should compile: ${await page.locator('.error-banner').allTextContents()}`,
  );
  check((await slideCount()) === 5, `every slide block should add one slide, got ${await slideCount()} of 5`);

  // 6j'. A video dropped on a presentation: stored in bilder/ with a poster
  // image taken from it, inserted as slide of its own; the strip shows the
  // video with the poster as picture and hides the poster itself.
  const videoBase64 = readFileSync(new URL('../../../examples/praesentation/bilder/06-nahaufnahme.mp4', import.meta.url)).toString('base64');
  const uploadsBefore = await page.evaluate(() => window.__harness.uploads.length);
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.evaluate((base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'Ablauf Montage.mp4', {type: 'video/mp4'}));
    const target = document.querySelector('.cm-content');
    const box = target.getBoundingClientRect();
    target.dispatchEvent(
      new DragEvent('drop', {dataTransfer: transfer, clientX: box.left + 40, clientY: box.bottom - 4, bubbles: true, cancelable: true}),
    );
  }, videoBase64);
  await page.waitForFunction((count) => window.__harness.uploads.length === count + 2, uploadsBefore, {timeout: 30000});
  const videoUploads = await page.evaluate((count) => window.__harness.uploads.slice(count), uploadsBefore);
  check(
    videoUploads[0].path.endsWith('/bilder/Ablauf-Montage.mp4') &&
      videoUploads[0].size === Buffer.from(videoBase64, 'base64').length &&
      videoUploads[1].path.endsWith('/bilder/Ablauf-Montage-vorschau.jpg') &&
      videoUploads[1].size > 1000,
    `the video should be stored unchanged with a poster image, got ${JSON.stringify(videoUploads)}`,
  );
  const videoSlide = '#videofolie("bilder/Ablauf-Montage.mp4", vorschau: image("bilder/Ablauf-Montage-vorschau.jpg"))[Folientitel]';
  await page.waitForFunction((text) => document.querySelector('.cm-content')?.textContent?.includes(text), videoSlide, {timeout: 10000});
  await page.keyboard.type('Ablauf');
  await page.waitForFunction(
    () => (document.querySelector('.typst-preview')?.shadowRoot?.querySelectorAll('.typst-page').length ?? 0) === 6,
    null,
    {timeout: 60000},
  ).catch(() => undefined);
  await previewIdle();
  check(
    (await page.locator('.error-banner').count()) === 0,
    `the video slide should compile: ${await page.locator('.error-banner').allTextContents()}`,
  );
  check((await slideCount()) === 6, `the video should get a slide of its own, got ${await slideCount()} slides`);
  await page.waitForSelector('.image-tile.video[data-name="Ablauf-Montage.mp4"]', {timeout: 20000});
  check(
    (await page.locator('.image-tile[data-name="Ablauf-Montage-vorschau.jpg"]').count()) === 0,
    'the poster image should hide behind its video in the strip',
  );
  await page.waitForSelector('.image-tile.video.used .image-tile-play', {timeout: 10000});
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('.image-tile.video');
  const videoChoices = await page.locator('.image-menu [data-as]').evaluateAll((items) => items.map((item) => item.dataset.as));
  check(
    JSON.stringify(videoChoices.slice(0, 2)) === '["videofolie","video"]',
    `a video should offer a slide of its own or the video alone, got ${JSON.stringify(videoChoices)}`,
  );
  await page.click('.image-menu [data-as="video"]');
  await page.waitForFunction(
    () => document.querySelector('.cm-content')?.textContent?.includes('#video("bilder/Ablauf-Montage.mp4", vorschau: image("bilder/Ablauf-Montage-vorschau.jpg"))'),
    null,
    {timeout: 10000},
  );
  await previewIdle();
  check(
    (await page.locator('.error-banner').count()) === 0,
    `the video alone should compile: ${await page.locator('.error-banner').allTextContents()}`,
  );
  await shot('praesentation');
  await page.click('.help-toggle');
  const slideHelp = (await page.textContent('.help-dialog')) ?? '';
  check(
    ['Bausteine für Präsentationen', 'Abschnittsfolie', '#fotofolie(', 'Deckblatt', SLIDES, 'Hinweis'].every((word) =>
      slideHelp.includes(word),
    ),
    'the short help of a presentation should explain the kinds of slides',
  );
  await page.click('.help-dialog button:has-text("Schließen")');

  // 6k. Own templates: every .typ file in /vorlagen/muster/ of the space is a
  // complete document with placeholders ("Musterdokument"). The dialog lists
  // them next to the kinds that come with the editor, asks only for what
  // their placeholders name and fills them in. The first one is the example
  // of the repository.
  const MUSTER = '/vorlagen/muster';
  const protocolSource = readFileSync(
    new URL('../../../examples/vorlagen/muster/Besprechungsprotokoll.typ', import.meta.url),
    'utf8',
  );
  // Title and date only, with blanks and capitals in the braces; an unknown
  // placeholder; it imports the presentation template.
  const noticeSource = [
    '#import "/vorlagen/praesentation.typ": *',
    '',
    '#show: praesentation.with(titel: "{{ titel }}", untertitel: "Stand {{Datum}}", anlass: "{{projekt}}")',
    '',
    '#folie[Aushang][',
    '  - Punkt',
    ']',
    '',
  ].join('\n');
  await page.evaluate(
    ([folder, protocol, notice]) => {
      window.__files.set(`${folder}/Besprechungsprotokoll.typ`, protocol);
      window.__files.set(`${folder}/Aushang.typ`, notice);
      // Neither of these is a template: another kind of file and a folder.
      window.__files.set(`${folder}/liesmich.txt`, 'Kein Musterdokument.');
      window.__folders.add(`${folder}/Archiv.typ`);
    },
    [MUSTER, protocolSource, noticeSource],
  );
  const artSelect = '.new-dialog select[name="art"]';
  const submit = '.new-dialog button[type="submit"]';
  const fileSource = (path) =>
    page.evaluate((file) => {
      const content = window.__files.get(file);
      return content === undefined ? '' : typeof content === 'string' ? content : new TextDecoder().decode(content);
    }, path);
  const readsOf = (path) => page.evaluate((file) => window.__harness.reads.filter((read) => read === file).length, path);
  await page.click('button:has-text("Neu aus Vorlage")');
  await page.waitForSelector(`${artSelect} optgroup`, {state: 'attached', timeout: 10000});
  const artGroups = await page.locator(`${artSelect} optgroup`).evaluateAll((items) =>
    items.map((group) => `${group.label}: ${[...group.querySelectorAll('option')].map((option) => option.textContent.trim()).join(', ')}`),
  );
  check(
    artGroups.join(' | ') ===
      'Mitgeliefert: Arbeitsanweisung, Prüfanleitung, Präsentation | Eigene Vorlagen aus dem Space: Aushang, Besprechungsprotokoll',
    `the dialog should list the own templates by name in a group of their own, got "${artGroups.join(' | ')}"`,
  );
  // All four placeholders: number, title and author are asked for.
  await page.selectOption(artSelect, {label: 'Besprechungsprotokoll'});
  await page.waitForSelector('.new-dialog input[name="nummer"]', {timeout: 10000});
  check(
    (await page.inputValue('.new-dialog input[name="erstellt"]')) === 'M. Muster',
    'a template with {{autor}} should ask for the author, preset as for the other kinds',
  );
  await page.fill('.new-dialog input[name="nummer"]', 'BP-012');
  await page.fill('.new-dialog input[name="titel"]', 'Übergabe "Schicht B" \\ Halle 2');
  const protocolPath = '/bp-012-uebergabe-schicht-b-halle-2/bp-012-uebergabe-schicht-b-halle-2.typ';
  check(
    ((await page.textContent('.new-dialog-path')) ?? '').includes(protocolPath),
    `folder and file name should be made from number and title, got "${await page.textContent('.new-dialog-path')}"`,
  );
  await page.click(submit);
  await page.waitForFunction((path) => window.__harness.wikiNav.at(-1)?.to === path, protocolPath, {timeout: 10000});
  await page.waitForFunction(() => !document.querySelector('.new-dialog'), null, {timeout: 10000});
  const protocol = await fileSource(protocolPath);
  check(
    protocol.includes(`#import "${TEMPLATE}": *`) &&
      protocol.includes('art: "Besprechungsprotokoll"') &&
      protocol.includes('nummer: "BP-012"') &&
      // Quote and backslash are escaped the way a Typst string needs it.
      protocol.includes('titel: "Übergabe \\"Schicht B\\" \\\\ Halle 2"') &&
      protocol.includes('erstellt: "M. Muster"') &&
      /datum: "\d\d\.\d\d\.\d{4}"/.test(protocol) &&
      !protocol.includes('{{') &&
      protocol.includes('#abhaken('),
    `the placeholders of the template should be filled in, got "${protocol.slice(0, 700)}"`,
  );
  check(
    (await page.evaluate(() => window.__harness.foldersCreated)).includes(protocolPath.replace(/[^/]*$/, 'bilder')),
    'a document from an own template should get its folder bilder/ too',
  );
  check((await readsOf(`${MUSTER}/Besprechungsprotokoll.typ`)) === 1, 'a selected template should be read once');
  check(await page.locator('.editor-pane').isVisible(), 'a document from an own template should open in edit mode');
  await page.waitForFunction(
    () => document.querySelector('.typst-preview')?.shadowRoot?.textContent?.replace(/\s+/g, ' ').includes('Halle 2'),
    null,
    {timeout: 60000},
  );
  await previewIdle();
  const protocolPreview = await page.evaluate(
    () => document.querySelector('.typst-preview')?.shadowRoot?.textContent?.replace(/\s+/g, ' ') ?? '',
  );
  check(
    (await page.locator('.error-banner').count()) === 0,
    `the document from the example template should compile: ${await page.locator('.error-banner').allTextContents()}`,
  );
  check(
    protocolPreview.includes('BP-012') && protocolPreview.includes('Schicht B') && protocolPreview.includes('Beschlüsse'),
    'the preview should show head and sections of the protocol',
  );

  // Title and date only: neither number nor author is asked for. The
  // template it imports is missing in the space and is written there (the
  // open document does not use it, so nothing else restores it).
  await page.evaluate((path) => window.__files.delete(path), SLIDES);
  await page.click('button:has-text("Neu aus Vorlage")');
  await page.waitForSelector(`${artSelect} optgroup`, {state: 'attached', timeout: 10000});
  await page.selectOption(artSelect, {label: 'Aushang'});
  await page.fill('.new-dialog input[name="titel"]', 'Betriebsversammlung');
  await page.waitForSelector(`${submit}:enabled`, {timeout: 10000});
  check(
    (await page.locator('.new-dialog input[name="nummer"]').count()) === 0 &&
      (await page.locator('.new-dialog input[name="erstellt"]').count()) === 0,
    'a template without {{nummer}} and {{autor}} should ask for neither',
  );
  const noticePath = '/betriebsversammlung/betriebsversammlung.typ';
  check(
    ((await page.textContent('.new-dialog-path')) ?? '').includes(noticePath),
    `without {{nummer}} the path should be made from the title alone, got "${await page.textContent('.new-dialog-path')}"`,
  );
  await shot('neu-aus-vorlage-eigene');
  await page.click(submit);
  await page.waitForFunction((path) => window.__harness.wikiNav.at(-1)?.to === path, noticePath, {timeout: 10000});
  await page.waitForFunction(() => !document.querySelector('.new-dialog'), null, {timeout: 10000});
  const notice = await fileSource(noticePath);
  check(
    notice.includes('titel: "Betriebsversammlung"') &&
      /untertitel: "Stand \d\d\.\d\d\.\d{4}"/.test(notice) &&
      notice.includes('anlass: "{{projekt}}"'),
    `blanks and capitals in the braces should count, an unknown placeholder should stay, got "${notice.slice(0, 300)}"`,
  );
  check(
    (await page.evaluate((path) => window.__harness.uploads.filter((upload) => upload.path === path).length, SLIDES)) === 2 &&
      (await fileSource(SLIDES)).includes('#let praesentation('),
    'a template the Musterdokument imports and the space lacks should be written there',
  );
  await page.waitForFunction(
    () => document.querySelector('.typst-preview')?.shadowRoot?.textContent?.includes('Betriebsversammlung'),
    null,
    {timeout: 60000},
  );
  await previewIdle();
  check(
    (await page.locator('.error-banner').count()) === 0,
    `the document from the second template should compile: ${await page.locator('.error-banner').allTextContents()}`,
  );
  check((await slideCount()) === 2, `the notice should have a title slide and one slide, got ${await slideCount()}`);

  // A template that cannot be read is named and cannot be created; the kinds
  // that come with the editor still work.
  await page.click('button:has-text("Neu aus Vorlage")');
  await page.waitForSelector(`${artSelect} optgroup`, {state: 'attached', timeout: 10000});
  await page.waitForTimeout(200);
  await page.evaluate((path) => window.__files.delete(path), `${MUSTER}/Besprechungsprotokoll.typ`);
  await page.selectOption(artSelect, {label: 'Besprechungsprotokoll'});
  await page.fill('.new-dialog input[name="titel"]', 'Geht nicht');
  await page.waitForSelector('.new-dialog-error', {timeout: 10000});
  const unreadable = (await page.textContent('.new-dialog-error')) ?? '';
  check(
    unreadable.includes('Besprechungsprotokoll') && unreadable.includes('ließ sich nicht lesen'),
    `a template that cannot be read should be named, got "${unreadable}"`,
  );
  check(await page.isDisabled(submit), 'a template that cannot be read should not be created');
  await page.selectOption(artSelect, 'Arbeitsanweisung');
  check(
    (await page.locator('.new-dialog-error').count()) === 0 &&
      (await page.locator('.new-dialog input[name="nummer"]').count()) === 1 &&
      (await page.isEnabled(submit)),
    'another kind should be offered as before after a template that cannot be read',
  );
  await page.click('.new-dialog button:has-text("Abbrechen")');

  // 7. Remounting (second open) must not throw on the shared singleton;
  // the fresh instance starts in reading mode again and must not reuse files
  // loaded by the previous instance (they could belong to another space).
  const readsBefore = await page.evaluate(() => window.__harness.reads.length);
  await page.evaluate(() => window.__remount());
  await page.waitForSelector('.typst-preview svg', {timeout: 60000});
  await page.waitForFunction(
    (before) => window.__harness.reads.slice(before).includes('/kapitel.typ'),
    readsBefore,
    {timeout: 30000},
  );
  await page.click('button:has-text("Bearbeiten")');
  await page.waitForSelector('.cm-content', {timeout: 20000});

  // 15. Toolbar: every button carries an icon or a text and a name for
  // screenreaders, and is reachable with the keyboard.
  const buttons = await page.evaluate(() =>
    [...document.querySelectorAll('.typst-editor button')]
      .filter((button) => button.getClientRects().length)
      .map((button) => ({
        name: button.getAttribute('aria-label') ?? button.textContent?.trim() ?? '',
        label: button.getAttribute('aria-label') ?? '',
        toolbar: !!button.closest('.toolbar'),
        icon: !!button.querySelector('svg.te-icon path[d]'),
        text: button.textContent?.trim() ?? '',
        tabIndex: button.tabIndex,
      })),
  );
  const toolbarButtons = buttons.filter((button) => button.toolbar);
  check(toolbarButtons.length >= 16, `toolbar should hold all buttons, got ${toolbarButtons.length}`);
  for (const button of buttons) {
    check(button.name, `button without a name for screenreaders: ${JSON.stringify(button)}`);
    check(button.tabIndex >= 0, `button "${button.name}" should be reachable with Tab`);
  }
  for (const button of toolbarButtons) {
    check(button.label, `toolbar button "${button.name}" needs an aria-label`);
    check(button.icon, `toolbar button "${button.name}" should show an embedded icon`);
    check(!/[↶↷≔⒈🔗Σⓘ▾]/u.test(button.text), `toolbar button "${button.name}" still uses a text glyph`);
  }
  const groups = await page.evaluate(() =>
    [...document.querySelectorAll('.toolbar [role="group"]')].map((group) => group.getAttribute('aria-label')),
  );
  check(
    groups.join('|') === 'Verlauf|Formatierung|Einfügen|Ansicht|Dokument und Export',
    `toolbar groups should be ordered, got "${groups.join('|')}"`,
  );

  // 15a. Tab walks through the whole bar; Enter opens the block menu, Escape
  // closes it and returns the focus.
  const enabledCount = await page.evaluate(
    () => document.querySelectorAll('.toolbar button:enabled').length,
  );
  // Switching to the editor focuses it one frame later; wait for that, or it
  // takes the focus from the toolbar again.
  await page.waitForFunction(() => document.activeElement?.classList.contains('cm-content'));
  await page.focus('.toolbar button:enabled');
  for (let i = 1; i < enabledCount; i++) await page.keyboard.press('Tab');
  const lastFocused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  check(lastFocused === 'Über Typst Editor', `Tab should end on the last toolbar button, got "${lastFocused}"`);
  await page.focus('.insert-toggle');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.insert-menu', {timeout: 5000});
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  check(
    await page.evaluate(() => !!document.activeElement?.closest('.insert-menu')),
    'Tab should move into the open block menu',
  );
  await page.keyboard.press('Escape');
  check(!(await page.locator('.insert-menu').count()), 'Escape should close the block menu');
  check(
    await page.evaluate(() => document.activeElement?.classList.contains('insert-toggle')),
    'Escape should return the focus to the block button',
  );

  // 15b. Colours follow the OpenCloud theme variables (light and dark).
  const colours = () =>
    page.evaluate(() => ({
      toolbar: getComputedStyle(document.querySelector('.toolbar')).backgroundColor,
      text: getComputedStyle(document.querySelector('.toolbar')).color,
      editor: getComputedStyle(document.querySelector('.cm-editor')).backgroundColor,
      font: getComputedStyle(document.querySelector('.typst-editor')).fontFamily,
    }));
  const screenshot = async (name) => {
    if (!process.env.HARNESS_SCREENSHOTS) return;
    await page.waitForTimeout(300);
    await page.screenshot({path: `${process.env.HARNESS_SCREENSHOTS}/${name}.png`});
  };
  await page.click('.cm-content');
  await screenshot('hell');
  await page.evaluate((theme) => {
    for (const [name, value] of Object.entries(theme)) {
      document.documentElement.style.setProperty(name, value);
    }
    document.documentElement.style.colorScheme = 'dark';
  }, DARK_THEME);
  const dark = await colours();
  check(dark.toolbar === 'rgb(29, 32, 33)', `toolbar should use --oc-role-surface-container, got ${dark.toolbar}`);
  check(dark.text === 'rgb(225, 227, 228)', `toolbar text should use --oc-role-on-surface, got ${dark.text}`);
  check(dark.editor === 'rgb(17, 20, 21)', `editor should use --oc-role-surface, got ${dark.editor}`);
  check(dark.font.startsWith('Inter'), `font should follow --oc-font-family, got ${dark.font}`);
  await screenshot('dunkel');

  // 15c. Tablet width: the bar stays within the window and usable; labelled
  // buttons shrink to their icon.
  await page.setViewportSize({width: 768, height: 1024});
  await page.waitForTimeout(200);
  const narrow = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.querySelector('.toolbar').scrollWidth,
    height: document.querySelector('.toolbar').getBoundingClientRect().height,
    boxes: [...document.querySelectorAll('.toolbar button')].map((button) => {
      const box = button.getBoundingClientRect();
      return {name: button.getAttribute('aria-label'), left: box.left, right: box.right, width: box.width, height: box.height};
    }),
  }));
  check(narrow.scrollWidth <= narrow.width, `narrow toolbar should not overflow (${narrow.scrollWidth} > ${narrow.width})`);
  check(narrow.height <= 100, `narrow toolbar should stay compact, got ${narrow.height}px`);
  for (const box of narrow.boxes) {
    check(
      box.left >= 0 && box.right <= narrow.width && box.width >= 24 && box.height >= 24,
      `button "${box.name}" should stay usable at tablet width: ${JSON.stringify(box)}`,
    );
  }
  await page.click('button[title="Fett"]');
  await page.click('button[title="Rückgängig"]');
  await screenshot('dunkel-tablet');
  await page.evaluate((names) => {
    for (const name of names) document.documentElement.style.removeProperty(name);
    document.documentElement.style.colorScheme = '';
  }, Object.keys(DARK_THEME));
  await screenshot('hell-tablet');
  await page.setViewportSize({width: 1280, height: 900});

  const errors = await page.evaluate(() => window.__harness.errors);
  check(errors.length === 0, `page errors: ${errors.join(' | ')}`);

  // 15b. Without write permission nothing can be fetched into bilder/.
  await page.goto('http://localhost:5301/?readonly=1', {waitUntil: 'networkidle'});
  await page.waitForSelector('.typst-preview svg', {timeout: 60000});
  check(
    (await page.locator('.image-strip-fetch').count()) === 0,
    'a read-only document should not offer "Aus OpenCloud holen …"',
  );
  check(
    (await page.locator('.image-tile').count()) === 0,
    'a read-only document should not offer the pictures of the strip (insert, rename)',
  );
  check(
    (await page.locator('.collab-status').count()) === 0,
    'without a Yjs session the bar should show nothing about editing together',
  );

  // 16. The assistant (#7) against the mocked Mistral services, see assistant-checks.mjs.
  await checkAssistant(browser, check);

  // 17. "Namen vorschlagen …" of the image strip (#52) against the same mock.
  await checkImageNames(browser, check);

  // 18. Editing together (#38, #39): a shared Y.Doc with a second side, see yjs-checks.mjs.
  await checkYjs(browser, check);

  // 19. Optional Tinymist completion, hover, signature help and fallback (#42).
  await checkLsp(browser, check);
} catch (error) {
  problems.push(`harness run failed: ${error.message}`);
}

if (problems.length) {
  console.error(`✗ typst-editor harness\n  ${problems.join('\n  ')}`);
  console.error(consoleLines.slice(-30).join('\n'));
} else {
  console.log('✓ typst-editor harness: render, folder-files, about-licenses, highlighting, compile, view-toggle, edit, format, zoom, pdf, emit, save, image-strip, image-insert, image-missing, image-paste, image-drop, image-fetch, image-rename, error-recovery, missing-file, refresh, wiki-link, wiki-new-page, no-wysiwyg, blocks, template-created, block-help, new-from-template, photo-steps, template-change, presentation, own-templates, remount, toolbar-a11y, toolbar-keyboard, theme, narrow, assistant, image-names, yjs, lsp');
}

await browser.close();
process.exit(problems.length ? 1 : 0);
