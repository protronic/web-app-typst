// Browser checks for the optional Tinymist language server (issues #42/#43).
// All completion/hover/signature assertions use CodeMirror's real tooltip DOM.
import {readFileSync} from 'node:fs';

const BASE = 'http://localhost:5301';
const ERROR_TEXT = 'Sprachserver nicht verfügbar: Vervollständigung und Hilfe sind eingeschränkt.';

async function openDocument(page, query = '', edit = true) {
  await page.goto(`${BASE}/${query}`, {waitUntil: 'networkidle'});
  await page.waitForSelector('.typst-preview svg', {timeout: 60000});
  if (edit) {
    await page.click('button:has-text("Bearbeiten")');
    await page.waitForSelector('.cm-content', {timeout: 20000});
  }
}

async function waitLanguageServer(page, status, timeout = 60000) {
  await page.waitForFunction(
    (wanted) => document.querySelector('.typst-editor')?.getAttribute('data-language-server') === wanted,
    status,
    {timeout},
  );
}

async function setSource(page, source) {
  await page.click('.cm-content');
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(source);
}

async function sourceText(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('.cm-content .cm-line')].map((line) => line.textContent).join('\n'),
  );
}

async function complete(page) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Space');
  await page.waitForSelector('.cm-tooltip-autocomplete', {timeout: 30000});
}

async function completionLabels(page) {
  return page.locator('.cm-tooltip-autocomplete .cm-completionLabel').allTextContents();
}

async function waitCompletionInfo(page, text) {
  await page.waitForFunction(
    (wanted) =>
      [...document.querySelectorAll('.cm-completionInfo')].some((element) => element.textContent.includes(wanted)),
    text,
    {timeout: 30000},
  );
  return page.locator('.cm-completionInfo').allTextContents();
}

async function selectCompletion(page, label) {
  // CodeMirror intentionally ignores completion navigation during its 75 ms
  // interaction delay; an immediate arrow would move the text cursor instead.
  await page.waitForTimeout(100);
  for (let index = 0; index < 30; index++) {
    const selected = await page.locator('.cm-tooltip-autocomplete li[aria-selected="true"] .cm-completionLabel').textContent();
    if (selected === label) return;
    await page.keyboard.press('ArrowDown');
  }
  throw new Error(`completion ${label} did not become selected`);
}

async function hoverWord(page, word, last = false) {
  const point = await page.evaluate(
    ({word: wanted, last: useLast}) => {
      const lines = [...document.querySelectorAll('.cm-content .cm-line')].filter((line) =>
        line.textContent.includes(wanted),
      );
      const line = useLast ? lines.at(-1) : lines[0];
      if (!line) return null;
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const at = node.textContent.indexOf(wanted);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + wanted.length);
        const box = range.getBoundingClientRect();
        return {x: box.x + box.width / 2, y: box.y + box.height / 2};
      }
      return null;
    },
    {word, last},
  );
  if (!point) throw new Error(`no visible source position for ${word}`);
  await page.mouse.move(point.x, point.y);
  await page.waitForSelector('.cm-lsp-hover-tooltip', {timeout: 30000});
  return page.textContent('.cm-lsp-hover-tooltip');
}

async function clickWord(page, word, last = false, lineNeedle = '') {
  await page.bringToFront();
  await page.locator('.cm-content').focus();
  const point = await page.evaluate(
    ({word: wanted, last: useLast, lineNeedle: neededLine}) => {
      const lines = [...document.querySelectorAll('.cm-content .cm-line')].filter(
        (line) => line.textContent.includes(wanted) && line.textContent.includes(neededLine),
      );
      const line = useLast ? lines.at(-1) : lines[0];
      if (!line) return null;
      line.scrollIntoView({block: 'center'});
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const at = node.textContent.indexOf(wanted);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + wanted.length);
        const box = range.getBoundingClientRect();
        return {x: box.x + box.width / 2, y: box.y + box.height / 2};
      }
      return null;
    },
    {word, last, lineNeedle},
  );
  if (!point) throw new Error(`no visible source position for ${word}`);
  await page.mouse.click(point.x, point.y);
}

async function waitNotice(page, text) {
  await page.waitForFunction(
    (wanted) => [...document.querySelectorAll('.status-hint')].some((element) => element.textContent.includes(wanted)),
    text,
    {timeout: 15000},
  );
}

async function waitActiveLine(page, text) {
  await page.waitForFunction(
    (wanted) => document.querySelector('.cm-content .cm-line.cm-activeLine')?.textContent.includes(wanted),
    text,
    {timeout: 15000},
  );
}

async function currentSourceInPage(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('.cm-content .cm-line')].map((line) => line.textContent).join('\n'),
  );
}

async function formatAndUndo(page, messy, keyboard = false) {
  await setSource(page, messy);
  await page.waitForTimeout(400);
  if (keyboard) {
    await page.click('.cm-content');
    await page.keyboard.press('Shift+Alt+F');
  } else {
    await page.click('.format-document');
  }
  await page.waitForFunction(
    (before) =>
      [...document.querySelectorAll('.cm-content .cm-line')].map((line) => line.textContent).join('\n') !== before,
    messy,
    {timeout: 30000},
  );
  const formatted = await currentSourceInPage(page);
  await page.click('.cm-content');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(
    (before) =>
      [...document.querySelectorAll('.cm-content .cm-line')].map((line) => line.textContent).join('\n') === before,
    messy,
    {timeout: 15000},
  );
  return formatted;
}

async function clickWikiLink(page) {
  const before = await page.evaluate(() => window.__harness.wikiNav.length);
  const point = await page.evaluate(() => {
    const shadow = document.querySelector('.typst-preview')?.shadowRoot;
    const hrefOf = (anchor) => anchor.getAttribute('href') ?? anchor.getAttribute('xlink:href') ?? '';
    const anchor = [...(shadow?.querySelectorAll('a') ?? [])].find((item) => hrefOf(item).includes('zweite-seite'));
    if (!anchor) return null;
    anchor.scrollIntoView({block: 'center'});
    const box = anchor.getBoundingClientRect();
    return {x: box.x + box.width / 2, y: box.y + box.height / 2};
  });
  if (!point) throw new Error('wiki link not found in preview');
  await page.mouse.click(point.x, point.y);
  await page.waitForFunction((count) => window.__harness.wikiNav.length > count, before, {timeout: 5000});
}

function watchTinymistRequests(page) {
  const requests = [];
  page.on('request', (request) => {
    if (request.url().includes('tinymist')) requests.push(request.url());
  });
  return requests;
}

const wasmRequests = (requests) => requests.filter((url) => /tinymist_bg[^/]*\.wasm(?:$|\?)/.test(url));
const workerRequests = (requests) => requests.filter((url) => url.includes('tinymist.worker'));

async function checkNormal(browser, check) {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__tinymistWorkerStates = [];
    const OriginalWorker = window.Worker;
    window.Worker = class extends OriginalWorker {
      constructor(url, options) {
        super(url, options);
        if (!String(url).includes('tinymist.worker')) return;
        const state = {terminated: false};
        window.__tinymistWorkerStates.push(state);
        const terminate = this.terminate.bind(this);
        this.terminate = () => {
          state.terminated = true;
          return terminate();
        };
      }
    };
  });
  await openDocument(page);
  await waitLanguageServer(page, 'ready');

  await setSource(page, '#ima');
  await complete(page);
  const functions = await completionLabels(page);
  check(
    functions.filter((label) => label === 'image').length === 1,
    `LSP function completion should contain image exactly once: ${JSON.stringify(functions)}`,
  );
  check(new Set(functions).size === functions.length, `completion labels should not be duplicated: ${functions}`);
  const functionInfo = await waitCompletionInfo(page, 'A raster or vector graphic');
  check(
    functionInfo.join(' ').includes('A raster or vector graphic'),
    'function completion should show the server documentation in its info tooltip',
  );

  await page.keyboard.press('Escape');
  await setSource(page, '#image(');
  await complete(page);
  const parameters = await completionLabels(page);
  check(
    parameters.filter((label) => label === 'alt').length === 1 && parameters.filter((label) => label === 'width').length === 1,
    `image parameters should contain alt and width once: ${JSON.stringify(parameters)}`,
  );
  await waitCompletionInfo(page, 'An alternative description of the image');
  await selectCompletion(page, 'width');
  await waitCompletionInfo(page, 'The width of the image');

  await page.keyboard.press('Escape');
  await page.click('.cm-content');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('#image(');
  await page.waitForSelector('.cm-lsp-signature-tooltip', {timeout: 30000});
  const signature = (await page.textContent('.cm-lsp-signature-tooltip')) ?? '';
  check(
    signature.includes('image(') && signature.includes('source') && signature.includes('width'),
    `signature help should show the image parameters: ${signature.slice(0, 160)}`,
  );

  await page.mouse.move(0, 0);
  await setSource(page, '#image("bilder/logo.svg")\n#let schritt(nr, body) = block[*#nr* #body]\n#schritt(1)[Text]');
  const hover = await hoverWord(page, 'image');
  check(hover.includes('A raster or vector graphic'), 'hover should show the image documentation');
  const safe = await page.locator('.cm-lsp-hover-tooltip').evaluate((element) => ({
    active: element.querySelectorAll('script, img, iframe, object, embed, svg, style').length,
    links: [...element.querySelectorAll('a')].map((anchor) => ({
      protocol: anchor.protocol,
      target: anchor.target,
      rel: anchor.rel,
    })),
  }));
  check(safe.active === 0, 'documentation must not contain active or remotely loading elements');
  check(
    safe.links.every(
      (link) =>
        ['http:', 'https:', 'mailto:'].includes(link.protocol) &&
        link.target === '_blank' &&
        link.rel.includes('noopener') &&
        link.rel.includes('noreferrer'),
    ),
    `documentation links should be sanitized: ${JSON.stringify(safe.links)}`,
  );

  // Remounting terminates the old optional worker; the fresh reading-mode
  // editor does not replace it until somebody explicitly edits again.
  await page.evaluate(() => window.__remount());
  await page.waitForSelector('.typst-preview svg', {timeout: 60000});
  await page.waitForTimeout(300);
  check(
    await page.evaluate(
      () => window.__tinymistWorkerStates.length > 0 && window.__tinymistWorkerStates.every((state) => state.terminated),
    ),
    'unmount should terminate the Tinymist worker',
  );
  check(
    (await page.evaluate(() => window.__harness.errors)).length === 0,
    `language-server page errors: ${await page.evaluate(() => window.__harness.errors.join(' | '))}`,
  );
  await context.close();
}

async function checkFailure(browser, check) {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  const page = await context.newPage();
  await page.route('**/tinymist_bg*.wasm', (route) => route.fulfill({status: 500, body: 'intentional test failure'}));
  await openDocument(page);
  await waitLanguageServer(page, 'error');
  check((await page.textContent('.language-server-warning'))?.includes(ERROR_TEXT), 'WASM failure should show the German notice');
  check(await page.locator('.format-document').isDisabled(), 'formatting should be disabled after a WASM failure');

  await setSource(page, '= Fallback\n\nDer Editor arbeitet weiter.');
  await page.waitForFunction(
    () => document.querySelector('.typst-preview')?.shadowRoot?.textContent?.includes('Der Editor arbeitet weiter'),
    null,
    {timeout: 60000},
  );
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Tipp');
  await page.waitForFunction(
    () => window.__harness.emitted.at(-1)?.includes('Tipp'),
    null,
    {timeout: 10000},
  );
  const saves = await page.evaluate(() => window.__harness.saves);
  await page.click('button[title="In OpenCloud speichern"]');
  await page.waitForFunction((count) => window.__harness.saves > count, saves, {timeout: 10000});

  await setSource(page, '#ima');
  await complete(page);
  const simple = await page.locator('.cm-tooltip-autocomplete li').evaluateAll((items) =>
    items.map((item) => ({
      label: item.querySelector('.cm-completionLabel')?.textContent ?? '',
      detail: item.querySelector('.cm-completionDetail')?.textContent ?? '',
    })),
  );
  check(
    simple.some((item) => item.label === 'image' && item.detail.includes('Typst built-in element')),
    `simple completion should remain active after WASM failure: ${JSON.stringify(simple)}`,
  );
  check(
    (await page.evaluate(() => window.__harness.errors)).length === 0,
    `WASM failure must not cause page errors: ${await page.evaluate(() => window.__harness.errors.join(' | '))}`,
  );
  await context.close();
}

async function checkLoadingAndDisabled(browser, check) {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  const page = await context.newPage();
  const requests = watchTinymistRequests(page);
  await openDocument(page, '', false);
  await page.waitForTimeout(500);
  check(workerRequests(requests).length === 0 && wasmRequests(requests).length === 0, 'reading mode must not request worker or WASM');
  check((await page.locator('.format-document').count()) === 0, 'reading mode must not offer document formatting');
  await page.click('button:has-text("Bearbeiten")');
  await waitLanguageServer(page, 'ready');
  check(workerRequests(requests).length > 0 && wasmRequests(requests).length > 0, 'edit mode should request worker and WASM');

  const readOnly = await context.newPage();
  const readOnlyRequests = watchTinymistRequests(readOnly);
  await openDocument(readOnly, '?readonly=1', false);
  await readOnly.waitForTimeout(500);
  check(
    workerRequests(readOnlyRequests).length === 0 && wasmRequests(readOnlyRequests).length === 0,
    'a read-only file must not request worker or WASM',
  );
  await readOnly.close();

  const disabled = await context.newPage();
  const disabledRequests = watchTinymistRequests(disabled);
  await openDocument(disabled, '?lsp=0');
  await disabled.waitForTimeout(750);
  check(
    (await disabled.getAttribute('.typst-editor', 'data-language-server')) === 'off' &&
      workerRequests(disabledRequests).length === 0 &&
      wasmRequests(disabledRequests).length === 0,
    'languageServer=false must leave worker and WASM unrequested',
  );
  check(await disabled.locator('.format-document').isDisabled(), 'formatting should be disabled with languageServer=false');
  await setSource(disabled, '#ima');
  await complete(disabled);
  check((await completionLabels(disabled)).includes('image'), 'simple completion should work with languageServer=false');
  await disabled.keyboard.press('Escape');
  const beforeShortcut = await sourceText(disabled);
  await disabled.keyboard.press('Shift+Alt+F');
  await disabled.waitForTimeout(250);
  check((await sourceText(disabled)) === beforeShortcut, 'the formatting shortcut must be harmless without a language server');
  await context.close();
}

async function checkSynchronization(browser, check) {
  const context = await browser.newContext({viewport: {width: 1400, height: 1000}});
  const page = await context.newPage();
  const requests = watchTinymistRequests(page);
  await openDocument(page);
  await waitLanguageServer(page, 'ready');
  const workersBefore = workerRequests(requests).length;
  const wasmBefore = wasmRequests(requests).length;
  await page.evaluate(() => window.__files.delete('/zweite-seite.typ'));
  await clickWikiLink(page);
  await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.trim() === '', null, {timeout: 10000});
  check(await page.locator('.editor-pane').isVisible(), 'an empty wiki target should stay in edit mode');
  await waitLanguageServer(page, 'ready');
  check(
    workerRequests(requests).length === workersBefore && wasmRequests(requests).length === wasmBefore,
    'a document URI change should reuse the running worker instead of loading WASM again',
  );

  await setSource(page, '#let schritt(nr, body) = block[*#nr* #body]\n#sch');
  await page.keyboard.press('Control+End');
  await complete(page);
  const switched = await completionLabels(page);
  check(
    switched.filter((label) => label === 'schritt').length === 1,
    `completion after document switch should use the new URI and text: ${JSON.stringify(switched)}`,
  );
  await waitCompletionInfo(page, 'schritt');
  await page.keyboard.press('Escape');
  const switchedHover = await hoverWord(page, 'schritt');
  check(switchedHover.includes('schritt'), 'hover after document switch should use the new document');
  await page.close();

  const shared = await context.newPage();
  await openDocument(shared, '?yjs=1');
  await waitLanguageServer(shared, 'ready');
  await shared.evaluate(() =>
    window.__yjs.peerInsert('\n#let schritt(nr, body) = block[*#nr* #body]\n#sch'),
  );
  await shared.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('#sch'), null, {timeout: 5000});
  await shared.click('.cm-content');
  await shared.keyboard.press('Control+End');
  await complete(shared);
  const remote = await completionLabels(shared);
  check(
    remote.filter((label) => label === 'schritt').length === 1,
    `a remote Yjs change should reach didChange before completion: ${JSON.stringify(remote)}`,
  );
  await shared.keyboard.press('Escape');

  // main.ts replaces the complete Y.Doc, so App.vue takes its setState path.
  await shared.evaluate(() => window.__yjs.replace('#let ersetzt(x) = x\n#ers'));
  await shared.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('#ers'), null, {timeout: 5000});
  await shared.click('.cm-content');
  await shared.keyboard.press('Control+End');
  await complete(shared);
  const replaced = await completionLabels(shared);
  check(
    replaced.filter((label) => label === 'ersetzt').length === 1 && !replaced.includes('schritt'),
    `completion after a Y.Doc replacement should use only the new state: ${JSON.stringify(replaced)}`,
  );
  await shared.keyboard.press('Escape');
  const replacedHover = await hoverWord(shared, 'ersetzt');
  check(replacedHover.includes('ersetzt'), 'hover after a Y.Doc replacement should use the new state');
  await shared.keyboard.press('Escape');
  const messy = '#let f(x)={\n      x\n}\n#let g( a,b )=[#a #b]\n';
  const formatted = await formatAndUndo(shared, messy, true);
  check(formatted.includes('#let f(x) = {'), `Yjs formatting should apply the server edits: ${formatted}`);
  await shared.waitForFunction((before) => window.__yjs.peerText() === before, messy, {timeout: 15000});
  check((await shared.evaluate(() => window.__yjs.peerText())) === messy, 'one Yjs undo should restore the complete messy document');
  check(
    (await shared.evaluate(() => window.__harness.errors)).length === 0,
    `Yjs/LSP page errors: ${await shared.evaluate(() => window.__harness.errors.join(' | '))}`,
  );
  await context.close();
}

async function openExample(page, doc) {
  await page.goto(`${BASE}/examples.html?doc=${encodeURIComponent(doc)}`, {waitUntil: 'networkidle'});
  await page.waitForSelector('.typst-preview svg', {timeout: 60000});
  await page.click('button:has-text("Bearbeiten")');
  await page.waitForSelector('.cm-content', {timeout: 20000});
  await waitLanguageServer(page, 'ready');
}

async function checkSharedSpaceAndFormatting(browser, check) {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  const page = await context.newPage();
  await openDocument(page);
  await waitLanguageServer(page, 'ready');
  await page.waitForTimeout(500);
  const readCount = (path) => page.evaluate((wanted) => window.__harness.reads.filter((read) => read === wanted).length, path);
  check((await readCount('/kapitel.typ')) === 1, 'the language server must reuse the compiler read of kapitel.typ');
  check((await readCount('/bilder/logo.svg')) === 1, 'the language server must reuse the compiler read of the image');

  await setSource(page, '#import "kapitel.typ": *\n#gr');
  await page.waitForTimeout(400);
  await complete(page);
  const imported = await completionLabels(page);
  check(imported.includes('gruss'), `completion should include names from the imported space file: ${JSON.stringify(imported)}`);
  check((await readCount('/kapitel.typ')) === 1, 'completion must not read the imported file a second time');
  await page.keyboard.press('Escape');

  await setSource(page, '#let lokal(x) = x\n\n#lokal(1)');
  await page.waitForTimeout(400);
  await clickWord(page, 'lokal', true);
  await page.keyboard.press('F12');
  await waitActiveLine(page, '#let lokal');
  check(true, 'F12 should move the cursor to a definition in the same document');
  await page.keyboard.down('Control');
  await clickWord(page, 'lokal', true);
  await page.keyboard.up('Control');
  await waitActiveLine(page, '#let lokal');
  check(true, 'Ctrl+click should use the same definition command');

  const messy = '#let f(x)={\n      x\n}\n#let g( a,b )=[#a #b]\n';
  const formatted = await formatAndUndo(page, messy, false);
  check(formatted.includes('#let f(x) = {'), `the toolbar should format the document: ${formatted}`);
  check((await sourceText(page)) === messy, 'one Ctrl+Z should undo the complete formatting edit');

  await setSource(page, '#import "kapitel.typ": *\n#gruss');
  await page.waitForTimeout(400);
  const navigationBefore = await page.evaluate(() => window.__harness.wikiNav.length);
  await clickWord(page, 'gruss', true);
  await page.keyboard.press('F12');
  await page.waitForFunction((count) => window.__harness.wikiNav.length > count, navigationBefore, {timeout: 15000});
  const navigation = await page.evaluate(() => window.__harness.wikiNav.at(-1));
  check(navigation?.to === '/kapitel.typ', `a definition in another space file should use wiki navigation: ${JSON.stringify(navigation)}`);
  check(
    (await page.evaluate(() => window.__harness.errors)).length === 0,
    `shared-file/definition page errors: ${await page.evaluate(() => window.__harness.errors.join(' | '))}`,
  );
  await context.close();
}

async function checkMontageTemplate(browser, check) {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  const page = await context.newPage();
  await openExample(page, '/montage-steuerung/montage-steuerung.typ');
  await page.waitForTimeout(500);
  const initialReads = await page.evaluate(() => [...window.__examples.reads]);
  const paths = [...new Set(initialReads)];
  check(paths.includes('/vorlagen/arbeitsanweisung.typ'), 'the montage example should load its shared template');

  await setSource(page, '#import "../vorlagen/arbeitsanweisung.typ": *\n#hin');
  await page.waitForTimeout(400);
  await complete(page);
  const labels = await completionLabels(page);
  check(labels.includes('hinweis'), `completion should offer a name from the montage template: ${JSON.stringify(labels)}`);
  await page.keyboard.press('Escape');

  await setSource(page, '#import "../vorlagen/arbeitsanweisung.typ": *\n#hinweis(art: "hinweis")[Text]');
  await page.waitForTimeout(400);
  await clickWord(page, 'hinweis', true);
  await page.keyboard.press('F12');
  await waitNotice(page, '/vorlagen/arbeitsanweisung.typ:34');
  check(true, 'a template definition should report its file and line when no wiki router exists');

  const messy = '#let f(x)={\n      x\n}\n#let g( a,b )=[#a #b]\n';
  const formatted = await formatAndUndo(page, messy, false);
  check(formatted.includes('#let f(x) = {'), `formatting should work in the examples harness: ${formatted}`);
  const reads = await page.evaluate(() => [...window.__examples.reads]);
  check(
    paths.every((path) => reads.filter((read) => read === path).length === 1),
    `the language server must not duplicate example file reads: ${JSON.stringify(reads)}`,
  );
  check(
    (await page.evaluate(() => window.__examples.errors)).length === 0,
    `montage LSP page errors: ${await page.evaluate(() => window.__examples.errors.join(' | '))}`,
  );
  await context.close();
}

async function checkPackageBridge(browser, check) {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  const page = await context.newPage();
  const requests = [];
  const archive = readFileSync(new URL('./packages/preview/showybox-2.0.4.tar.gz', import.meta.url));
  await page.route('https://packages.typst.org/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path !== '/preview/showybox-2.0.4.tar.gz') return route.fulfill({status: 404, body: 'not found'});
    return route.fulfill({
      status: 200,
      contentType: 'application/gzip',
      headers: {'access-control-allow-origin': '*'},
      body: archive,
    });
  });
  await openExample(page, '/paket/paket.typ');
  await page.waitForTimeout(500);
  await page.click('.cm-content');
  await page.keyboard.press('Control+Home');
  for (let line = 0; line < 12; line++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Home');
  for (let column = 0; column < 5; column++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('F12');
  await waitNotice(page, 'Definition im Paket:');
  const notice = (await page.locator('.status-hint').allTextContents()).join(' ');
  check(notice.includes('showy.typ:30'), `a package definition should be reported without navigation: ${notice}`);
  check(
    JSON.stringify(requests) === JSON.stringify(['/preview/showybox-2.0.4.tar.gz']),
    `the package mirror should be read once: ${JSON.stringify(requests)}`,
  );

  await setSource(page, '#import "@preview/showybox:2.0.4": showybox\n#showy');
  await page.waitForTimeout(400);
  await complete(page);
  check((await completionLabels(page)).includes('showybox'), 'completion should use names from the unpacked package');
  check(requests.length === 1, 'package completion must not download the archive again');
  check(
    (await page.evaluate(() => window.__examples.errors)).length === 0,
    `package LSP page errors: ${await page.evaluate(() => window.__examples.errors.join(' | '))}`,
  );
  await context.close();
}

export async function checkLsp(browser, check) {
  const scenarios = [
    ['normal completion, documentation, hover and signature', checkNormal],
    ['WASM failure fallback', checkFailure],
    ['reading mode, read-only and disabled loading', checkLoadingAndDisabled],
    ['document and Yjs synchronization', checkSynchronization],
    ['shared space files, definitions and formatting', checkSharedSpaceAndFormatting],
    ['montage template completion, definition and formatting', checkMontageTemplate],
    ['unpacked package files and mirror cache', checkPackageBridge],
  ];
  for (const [name, scenario] of scenarios) {
    try {
      await scenario(browser, check);
    } catch (error) {
      check(false, `${name} failed: ${error?.stack ?? error}`);
    }
  }
}
