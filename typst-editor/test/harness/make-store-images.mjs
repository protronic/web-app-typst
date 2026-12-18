#!/usr/bin/env node
// Captures the catalogue cover and screenshots from the real editor UI.
// Every PNG is 1800x1200 (exactly 3:2), using a 1440x960 viewport at 1.25x.
//
// Prerequisites: `pnpm exec vite --config vite.harness.config.ts` (port 5301)
// and a Chromium binary (defaults to the Playwright-managed install).
//
//   node test/harness/make-store-images.mjs
//
// Writes docs/awesome-apps/cover.png and screenshots/1.png through 4.png.
// Screenshot 5 (the assistant against the mock gateway) is optional: a failure
// skips only that picture. No real model or external service is contacted.
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const outDir = join(root, 'docs/awesome-apps');
const BASE = 'http://localhost:5301';
const PRUEFANLEITUNG = '/pruefanleitung-kleinsteuerung/pruefanleitung-kleinsteuerung.typ';
const PRAESENTATION = '/praesentation/praesentation.typ';
const WIDTH = 1800;
const HEIGHT = 1200;

// Guard the source of every document used below. The rendered text is checked
// again before each capture; raster images are reviewed separately.
const sourceFiles = [
  `examples${PRUEFANLEITUNG}`,
  `examples${PRAESENTATION}`,
  'examples/vorlagen/arbeitsanweisung.typ',
  'examples/vorlagen/praesentation.typ',
];
for (const file of sourceFiles) {
  if (/protronic/i.test(readFileSync(join(root, file), 'utf8'))) {
    throw new Error(`${file} contains a company reference; refusing to capture it`);
  }
}

mkdirSync(join(outDir, 'screenshots'), {recursive: true});
const browser = await chromium.launch({
  executablePath: process.env.HARNESS_CHROMIUM ?? '/opt/pw-browsers/chromium',
});
const context = await browser.newContext({
  viewport: {width: 1440, height: 960},
  deviceScaleFactor: 1.25,
  colorScheme: 'light',
  locale: 'de-DE',
});
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message));

async function mockGateway(method, body) {
  const response = await fetch(`${BASE}/llm/__mock`, {
    method,
    headers: {'Content-Type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`mock gateway: HTTP ${response.status}`);
}

async function goto(url) {
  await page.goto(url, {waitUntil: 'domcontentloaded'});
  // The examples intentionally name unavailable fonts before their DejaVu
  // fallback. Omit that expected harness warning from the catalogue pictures;
  // compile errors and busy states still fail the capture below.
  await page.addStyleTag({content: '.toolbar > .font-warning { display: none !important; }'});
}

async function openExample(doc, pages) {
  await goto(`${BASE}/examples.html?doc=${encodeURIComponent(doc)}`);
  await waitForCompile(pages);
}

async function waitForCompile(pages) {
  await page.waitForFunction(
    (expected) => {
      const root = document.querySelector('.typst-preview')?.shadowRoot;
      const status = document.querySelector('.toolbar > .status-hint')?.textContent ?? '';
      return (
        (root?.querySelectorAll('svg > g.typst-page').length ?? 0) === expected &&
        !document.querySelector('.boot-hint') &&
        !document.querySelector('.error-banner') &&
        !/Kompiliere|Typst wird geladen|PDF wird erstellt|Speichern/.test(status)
      );
    },
    pages,
    {timeout: 120000},
  );
  // Referenced files arrive in rounds. Let the final Vue update and image
  // decoding settle before taking any measurements for the scroll position.
  await page.waitForTimeout(600);
  await waitForAssets();
}

async function waitForIdle() {
  await page.waitForFunction(
    () => {
      const status = document.querySelector('.toolbar > .status-hint')?.textContent ?? '';
      return (
        !document.querySelector('.boot-hint') &&
        !/Kompiliere|Typst wird geladen|PDF wird erstellt|Speichern|Änderungen ausstehend/.test(status)
      );
    },
    undefined,
    {timeout: 120000},
  );
}

async function waitForAssets() {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const root = document.querySelector('.typst-preview')?.shadowRoot;
    const sources = [...(root?.querySelectorAll('image') ?? [])]
      .map((image) => image.getAttribute('href') ?? image.getAttribute('xlink:href'))
      .filter(Boolean);
    await Promise.all(
      sources.map(
        (src) =>
          new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve();
            image.onerror = () => reject(new Error(`preview image did not load: ${src.slice(0, 100)}`));
            image.src = src;
          }),
      ),
    );
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.waitForFunction(
    () =>
      [...document.images].every(
        (image) => !image.getAttribute('src') || (image.complete && image.naturalWidth > 0),
      ),
    undefined,
    {timeout: 20000},
  );
  await page.waitForTimeout(200);
}

async function edit() {
  await page.click('button[aria-label="Bearbeiten"]');
  await page.waitForSelector('.editor-pane:visible .cm-content', {timeout: 20000});
  await page.waitForTimeout(500);
}

async function setStrip(collapsed) {
  const button = page.locator('.image-strip-toggle');
  if (!(await button.count())) return;
  const isCollapsed = (await button.getAttribute('aria-label')) === 'Bilderleiste ausklappen';
  if (isCollapsed === collapsed) return;
  await button.click();
  await page.waitForFunction(
    (wanted) =>
      document.querySelector('.image-strip-toggle')?.getAttribute('aria-label') ===
      (wanted ? 'Bilderleiste ausklappen' : 'Bilderleiste einklappen'),
    collapsed,
  );
  await page.waitForTimeout(200);
}

async function setDivider(value) {
  await page.focus('.pane-divider');
  const current = Number(await page.locator('.pane-divider').getAttribute('aria-valuenow'));
  if ((value - current) % 2 !== 0) throw new Error(`divider value ${value} is not reachable from ${current}`);
  const key = value > current ? 'ArrowRight' : 'ArrowLeft';
  for (let at = current; at !== value; at += value > current ? 2 : -2) await page.keyboard.press(key);
  await page.evaluate(() => document.activeElement?.blur());
  await page.waitForTimeout(150);
}

// Uses CodeMirror's own search to bring a line into its virtual viewport,
// then puts that line near the top without changing the document.
async function sourceLine(query) {
  await page.click('.cm-content');
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Control+f');
  const input = page.locator('.cm-search input[name="search"]');
  await input.waitFor({timeout: 5000});
  await input.click();
  await page.keyboard.type(query);
  await page.waitForTimeout(250);
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    (text) => document.querySelector('.cm-activeLine')?.textContent.includes(text),
    query,
    {timeout: 10000},
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Home');
  await page.evaluate(() => {
    const line = document.querySelector('.cm-activeLine');
    const scroller = document.querySelector('.cm-scroller');
    if (!line || !scroller) throw new Error('the searched source line is not visible');
    const lineBox = line.getBoundingClientRect();
    const scrollerBox = scroller.getBoundingClientRect();
    scroller.scrollTop += lineBox.top - scrollerBox.top - 70;
  });
  await page.waitForTimeout(150);
}

async function previewPage(index, {center = false, offset = 8} = {}) {
  await page.evaluate(
    ({index, center, offset}) => {
      const pane = document.querySelector('.preview-pane');
      const sheet = document.querySelector('.typst-preview')?.shadowRoot?.querySelectorAll('.page-sheet')[index];
      if (!pane || !sheet) throw new Error(`preview page ${index + 1} is missing`);
      const paneBox = pane.getBoundingClientRect();
      const sheetBox = sheet.getBoundingClientRect();
      const top = center ? paneBox.top + (paneBox.height - sheetBox.height) / 2 : paneBox.top + offset;
      pane.scrollTop += sheetBox.top - top;
    },
    {index, center, offset},
  );
  await page.waitForTimeout(250);
}

async function assertFullPage(index) {
  const box = await page.evaluate((index) => {
    const pane = document.querySelector('.preview-pane').getBoundingClientRect();
    const sheet = document.querySelector('.typst-preview').shadowRoot.querySelectorAll('.page-sheet')[index];
    const rect = sheet.getBoundingClientRect();
    return {paneTop: pane.top, paneBottom: pane.bottom, top: rect.top, bottom: rect.bottom};
  }, index);
  if (box.top < box.paneTop - 1 || box.bottom > box.paneBottom + 1) {
    throw new Error(`preview page ${index + 1} is not fully visible: ${JSON.stringify(box)}`);
  }
}

async function assertCleanCapture() {
  const state = await page.evaluate(() => {
    const text = [document.body.innerText];
    for (const selector of ['.typst-preview', '.present-stage']) {
      const root = document.querySelector(selector)?.shadowRoot;
      if (root) text.push(root.textContent ?? '');
    }
    return {
      text: text.join('\n'),
      error: document.querySelector('.error-banner')?.textContent ?? '',
      errorStatus: document.querySelector('.toolbar > .status-hint.error')?.textContent ?? '',
      exampleErrors: window.__examples?.errors ?? [],
      harnessErrors: window.__harness?.errors ?? [],
    };
  });
  if (/protronic/i.test(state.text)) throw new Error('rendered page contains a company reference');
  if (state.error || state.errorStatus) throw new Error(`compile error: ${state.error || state.errorStatus}`);
  if (state.exampleErrors.length || state.harnessErrors.length || pageErrors.length) {
    throw new Error(`page errors: ${[...state.exampleErrors, ...state.harnessErrors, ...pageErrors].join(' | ')}`);
  }
}

async function capture(name) {
  await waitForIdle();
  await waitForAssets();
  await assertCleanCapture();
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(2, 2);
  await page.waitForTimeout(150);
  const png = await page.screenshot({type: 'png'});
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (width !== WIDTH || height !== HEIGHT) {
    throw new Error(`${name}: expected ${WIDTH}x${HEIGHT}, got ${width}x${height}`);
  }
  const target = join(outDir, name);
  mkdirSync(dirname(target), {recursive: true});
  writeFileSync(target, png);
  console.log(`${relative(root, target)}: ${width}x${height}`);
}

async function makeCover() {
  await openExample(PRUEFANLEITUNG, 4);
  await edit();
  await setStrip(true);
  // A slightly wider source column lets the complete A4 page fit beside it.
  await setDivider(54);
  await sourceLine('image("bilder/01-pruefaufbau.jpg")');
  await previewPage(1, {center: true});
  await assertFullPage(1);
  await capture('cover.png');
}

async function makeEditorDetail() {
  await openExample(PRUEFANLEITUNG, 4);
  await edit();
  await setStrip(false);
  await setDivider(50);
  await sourceLine('image("bilder/02-status-led.jpg")');
  await previewPage(2);
  await capture('screenshots/1.png');
}

async function makeReadingMode() {
  await openExample(PRUEFANLEITUNG, 4);
  await page.click('.preview-zoom button[title="Verkleinern"]');
  await page.click('.preview-zoom button[title="Verkleinern"]');
  await page.waitForFunction(() => document.querySelector('.preview-zoom span')?.textContent === '69%');
  // Keep the first page at its natural opening position: no preceding page
  // fragment above it, while the complete title page fits at this zoom.
  await previewPage(0, {offset: 46});
  await assertFullPage(0);
  await capture('screenshots/2.png');
}

async function makePresentation() {
  await openExample(PRAESENTATION, 9);
  await edit();
  await setStrip(true);
  await setDivider(50);
  await sourceLine('image("bilder/04-klemmen.jpg")');
  await previewPage(3);
  await capture('screenshots/3.png');

  await page.click('.present-button');
  await page.waitForSelector('.typst-present');
  await page.keyboard.press('8');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.typst-present')?.dataset.slide === '8');
  await page.waitForTimeout(350);
  await page.mouse.move(700, 500);
  await page.mouse.move(720, 520, {steps: 3});
  await page.waitForSelector('.present-bar.shown');
  await capture('screenshots/4.png');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.typst-present', {state: 'detached'});
}

async function makeAssistant() {
  await mockGateway('DELETE');
  await goto(`${BASE}/?aiUrl=/llm`);
  await waitForCompile(1);
  await edit();
  await setDivider(38);
  await setStrip(true);
  await page.waitForSelector('button[aria-label="Assistent"]', {timeout: 10000});
  await page.click('button[aria-label="Assistent"]');
  await page.waitForSelector('.ai-panel');
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nDer Text ist sehr lang und umständlich.');
  await page.keyboard.press('Shift+Home');
  await page.click('[data-action="umformulieren"]');
  await page.waitForSelector('[data-ai="review"]');
  await mockGateway('POST', {
    text: 'Gern.\n<vorschlag>\nDer Text ist kurz und eindeutig.\n</vorschlag>',
  });
  await page.click('[data-ai="send"]');
  await page.waitForFunction(
    () => {
      const apply = document.querySelector('[data-ai="apply"]');
      return apply && !apply.disabled && !document.querySelector('[data-ai="compile-warning"]');
    },
    undefined,
    {timeout: 30000},
  );
  await capture('screenshots/5.png');
}

try {
  await makeCover();
  await makeEditorDetail();
  await makeReadingMode();
  await makePresentation();
  rmSync(join(outDir, 'screenshots/5.png'), {force: true});
  try {
    await makeAssistant();
  } catch (error) {
    console.warn(`Optional screenshots/5.png skipped: ${error.message}`);
  }
} finally {
  await mockGateway('DELETE').catch(() => undefined);
  await browser.close();
}
