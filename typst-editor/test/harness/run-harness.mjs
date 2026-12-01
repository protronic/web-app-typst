#!/usr/bin/env node
// Browser smoke test for the OpenCloud integration of src/App.vue.
//
// Prerequisites: `pnpm exec vite --config vite.harness.config.ts` (port 5301)
// and a Chromium binary (defaults to the Playwright-managed install).
//
// Drives the real UI: compiles the sample Typst document to a preview,
// edits the source and asserts the AppWrapper contract
// (update:currentContent + save).
import {chromium} from 'playwright-core';

const browser = await chromium.launch({
  executablePath: process.env.HARNESS_CHROMIUM ?? '/opt/pw-browsers/chromium',
});
const page = await browser.newPage({viewport: {width: 1280, height: 900}});
const consoleLines = [];
page.on('console', (msg) => consoleLines.push(`[${msg.type()}] ${msg.text()}`));
page.on('pageerror', (err) => consoleLines.push(`[pageerror] ${err.message}`));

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
  await page.click('.image-tile[data-name="foto-neu.png"]');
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

  const errors = await page.evaluate(() => window.__harness.errors);
  check(errors.length === 0, `page errors: ${errors.join(' | ')}`);
} catch (error) {
  problems.push(`harness run failed: ${error.message}`);
}

if (problems.length) {
  console.error(`✗ typst-editor harness\n  ${problems.join('\n  ')}`);
  console.error(consoleLines.slice(-30).join('\n'));
} else {
  console.log('✓ typst-editor harness: render, folder-files, highlighting, compile, view-toggle, edit, format, zoom, pdf, emit, save, image-strip, image-insert, image-missing, image-paste, image-drop, error-recovery, missing-file, refresh, wiki-link, wiki-new-page, no-wysiwyg, remount');
}

await browser.close();
process.exit(problems.length ? 1 : 0);
