// Browser checks for the optional Tinymist language server (issue #42).
// All completion/hover/signature assertions use CodeMirror's real tooltip DOM.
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
  await setSource(disabled, '#ima');
  await complete(disabled);
  check((await completionLabels(disabled)).includes('image'), 'simple completion should work with languageServer=false');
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
  check(
    (await shared.evaluate(() => window.__harness.errors)).length === 0,
    `Yjs/LSP page errors: ${await shared.evaluate(() => window.__harness.errors.join(' | '))}`,
  );
  await context.close();
}

export async function checkLsp(browser, check) {
  const scenarios = [
    ['normal completion, documentation, hover and signature', checkNormal],
    ['WASM failure fallback', checkFailure],
    ['reading mode, read-only and disabled loading', checkLoadingAndDisabled],
    ['document and Yjs synchronization', checkSynchronization],
  ];
  for (const [name, scenario] of scenarios) {
    try {
      await scenario(browser, check);
    } catch (error) {
      check(false, `${name} failed: ${error?.stack ?? error}`);
    }
  }
}
