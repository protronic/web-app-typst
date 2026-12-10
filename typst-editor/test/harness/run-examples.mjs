#!/usr/bin/env node
// Compiles every document of ../examples in the real editor (examples.html)
// and checks the result: no compile error, the expected number of pages and
// exactly the expected files read from the mocked space.
//
// Prerequisites: `pnpm exec vite --config vite.harness.config.ts` (port 5301)
// and a Chromium binary (defaults to the Playwright-managed install).
//
// Options:
//   --out <dir>   write the PDF the editor exports for each example to <dir>
//   --update      refresh the reference PDFs next to the sources (examples
//                 with `reference: 'editor'`)
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const examplesDir = resolve(here, '../../../examples');
// Stands for packages.typst.org: the archives the examples need, as
// downloaded from there. The test never reaches the internet.
const packagesDir = join(here, 'packages');
const PACKAGE_HOST = 'https://packages.typst.org';
const WRAPPER_PATH = '/__typst-editor__/main.typ';

// reference: 'cli' = the PDF next to the source was made with the Typst CLI
// and is kept; 'editor' = it is the editor's own export (--update rewrites it).
// fontWarning: families the editor reports as missing (neither bundled nor
// in /vorlagen/schriften of the space); pdfFonts: fonts the PDF must embed.
const EXAMPLES = [
  {
    doc: '/petition/petition.typ',
    // Two pages like the reference (Typst CLI). This needs Libertinus Serif,
    // which the editor bundles; with the wider DejaVu faces it would be three.
    pages: 2,
    reads: [],
    // The headings fall back to DejaVu Sans, loaded on demand.
    fontWarning: ['inter', 'arial', 'liberation sans'],
    pdfFonts: ['LibertinusSerif', 'DejaVuSans'],
    reference: 'cli',
  },
  {
    // House font from the space, a bundled font loaded on demand and the
    // three defaults (text, code, math).
    doc: '/hausschrift/hausschrift.typ',
    pages: 1,
    reads: [
      '/vorlagen/schriften/AtkinsonHyperlegible-Bold.ttf',
      '/vorlagen/schriften/AtkinsonHyperlegible-Regular.ttf',
    ],
    pdfFonts: ['AtkinsonHyperlegible', 'NewCM10', 'LibertinusSerif', 'DejaVuSansMono', 'NewCMMath'],
    reference: 'editor',
  },
  {
    doc: '/montage-steuerung/montage-steuerung.typ',
    pages: 4,
    reads: [
      '/montage-steuerung/bilder/01-gehaeuse.jpg',
      '/montage-steuerung/bilder/02-hutschiene.jpg',
      '/montage-steuerung/bilder/03-leitungen.jpg',
      '/montage-steuerung/bilder/04-klemmen.jpg',
      '/montage-steuerung/bilder/05-fertig.jpg',
      '/vorlagen/arbeitsanweisung.typ',
    ],
    fontWarning: ['inter', 'arial', 'liberation sans'],
    reference: 'editor',
    // A new photo in bilder/ shows up in the image strip; a click inserts it
    // as a new step (checked after everything else).
    newPhoto: {name: '06-neu.jpg', copyOf: '05-fertig.jpg'},
  },
  {
    doc: '/pruefanleitung-kleinsteuerung/pruefanleitung-kleinsteuerung.typ',
    pages: 4,
    reads: [
      '/pruefanleitung-kleinsteuerung/bilder/01-pruefaufbau.jpg',
      '/pruefanleitung-kleinsteuerung/bilder/02-status-led.jpg',
      '/pruefanleitung-kleinsteuerung/bilder/03-diagnose.png',
      '/vorlagen/arbeitsanweisung.typ',
    ],
    fontWarning: ['inter', 'arial', 'liberation sans'],
    reference: 'editor',
  },
  {
    // Slides 16:9 from the presentation template, which imports the template
    // for work instructions: one slide of each kind, photos from bilder/.
    doc: '/praesentation/praesentation.typ',
    pages: 9,
    reads: [
      '/praesentation/bilder/04-klemmen.jpg',
      '/praesentation/bilder/05-fertig.jpg',
      '/praesentation/bilder/06-nahaufnahme-vorschau.jpg',
      '/vorlagen/arbeitsanweisung.typ',
      '/vorlagen/praesentation.typ',
    ],
    fontWarning: ['inter', 'arial', 'liberation sans'],
    reference: 'editor',
    // Presented from the editor, one slide per screen (checkPresentation);
    // slide 6 plays a video over its poster image.
    present: true,
    video: {slide: 6, file: '/praesentation/bilder/06-nahaufnahme.mp4'},
  },
  {
    // A package from Typst Universe, served by the local package source.
    doc: '/paket/paket.typ',
    pages: 1,
    reads: [],
    packages: ['/preview/showybox-2.0.4.tar.gz'],
    reference: 'editor',
  },
];

// The app option templateSpace (examples.html?templateSpace=Vorlagen): the
// folder /vorlagen lies in a space of its own, the space of the document has
// none. `own` lists what the space of the document holds itself; `reads`
// names a file of the template space as `Vorlagen:/path`, `missing` the
// lookups that found nothing.
const TEMPLATE_SPACE = [
  {
    // Template and photos come from two spaces.
    doc: '/montage-steuerung/montage-steuerung.typ',
    pages: 4,
    reads: [
      '/montage-steuerung/bilder/01-gehaeuse.jpg',
      '/montage-steuerung/bilder/02-hutschiene.jpg',
      '/montage-steuerung/bilder/03-leitungen.jpg',
      '/montage-steuerung/bilder/04-klemmen.jpg',
      '/montage-steuerung/bilder/05-fertig.jpg',
      'Vorlagen:/vorlagen/arbeitsanweisung.typ',
    ],
    missing: [],
  },
  {
    // The house fonts are listed and read in the template space.
    doc: '/hausschrift/hausschrift.typ',
    pages: 1,
    reads: [
      'Vorlagen:/vorlagen/schriften/AtkinsonHyperlegible-Bold.ttf',
      'Vorlagen:/vorlagen/schriften/AtkinsonHyperlegible-Regular.ttf',
    ],
    missing: [],
  },
  {
    // A template only the space of the document has is found there; the one
    // it imports comes from the template space again.
    doc: '/praesentation/praesentation.typ',
    own: ['/vorlagen/praesentation.typ'],
    pages: 9,
    reads: [
      '/praesentation/bilder/04-klemmen.jpg',
      '/praesentation/bilder/05-fertig.jpg',
      '/praesentation/bilder/06-nahaufnahme-vorschau.jpg',
      '/vorlagen/praesentation.typ',
      'Vorlagen:/vorlagen/arbeitsanweisung.typ',
    ],
    missing: ['Vorlagen:/vorlagen/praesentation.typ'],
  },
];

const args = process.argv.slice(2);
const outDir = args.includes('--out') ? resolve(args[args.indexOf('--out') + 1]) : '';
const update = args.includes('--update');
const only = args.filter((arg) => arg.endsWith('.typ'));

// Acceptance of the image strip: a photo put into bilder/ appears there
// (newest first, not yet used), a click with the choice "Als Schritt mit
// Foto" adds a step with it and the preview shows it.
async function checkNewPhoto(page, example, imagesBefore, fail) {
  const folder = example.doc.replace(/[^/]*$/, 'bilder/');
  const {name, copyOf} = example.newPhoto;
  await page.click('button:has-text("Bearbeiten")');
  await page.waitForSelector('.image-tile', {timeout: 20000});
  const before = await page.locator('.image-tile').count();
  if ((await page.locator('.image-tile.used').count()) !== before) {
    fail('all pictures of the example should be marked as used in the image strip');
  }
  await page.evaluate(
    ([path, source]) => {
      window.__examples.addFile(path, source);
      window.dispatchEvent(new Event('focus'));
    },
    [folder + name, folder + copyOf],
  );
  await page.waitForFunction((count) => document.querySelectorAll('.image-tile').length > count, before, {
    timeout: 20000,
  });
  const first = page.locator('.image-tile').first();
  if ((await first.getAttribute('data-name')) !== name) fail('the new photo should come first in the image strip');
  if ((await first.getAttribute('class')).includes('used')) fail('the new photo must not be marked as used yet');
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await first.click();
  await page.click('.image-menu [data-as="schritt"]');
  const step = `#schritt(bild: image("bilder/${name}"))[Titel][Text]`;
  await page.waitForFunction((text) => document.querySelector('.cm-content')?.textContent?.includes(text), step, {timeout: 10000});
  await page.waitForFunction(
    (count) =>
      (document.querySelector('.typst-preview')?.shadowRoot?.querySelectorAll('image').length ?? 0) > count,
    imagesBefore,
    {timeout: 120000},
  );
  if (await page.locator('.error-banner').count()) fail('the inserted step should compile');
  if (!(await first.getAttribute('class')).includes('used')) fail('the inserted photo should be marked as used');
}

const EXAMPLES_URL = 'http://localhost:5301/examples.html';

// What the presentation shows: counter, black screen, the pages that are
// drawn and where the sheet of the slide lies in the window.
function presentState(page) {
  return page.evaluate(() => {
    const root = document.querySelector('.typst-present');
    if (!root) return null;
    const stage = root.querySelector('.present-stage').shadowRoot;
    const shown = (list) => [...list].map((el, i) => (el.style.display === 'none' ? 0 : i + 1)).filter(Boolean);
    const pages = stage.querySelectorAll('svg > g.typst-page');
    const sheets = stage.querySelectorAll('svg > .page-sheet');
    const visible = shown(pages);
    const sheet = sheets[visible[0] - 1]?.getBoundingClientRect();
    const box = root.getBoundingClientRect();
    const corners = [
      [2, 2],
      [innerWidth - 3, 2],
      [2, innerHeight - 3],
      [innerWidth - 3, innerHeight - 3],
    ];
    return {
      counter: root.querySelector('.present-counter').textContent.trim(),
      black: root.dataset.black === 'true' && !!root.querySelector('.present-black'),
      fullscreen: root.dataset.fullscreen === 'true',
      bar: root.querySelector('.present-bar').classList.contains('shown'),
      visible,
      visibleSheets: shown(sheets),
      pageRatio:
        Number(pages[visible[0] - 1]?.getAttribute('data-page-width')) /
        Number(pages[visible[0] - 1]?.getAttribute('data-page-height')),
      sheet: sheet ? {left: sheet.left, top: sheet.top, width: sheet.width, height: sheet.height} : null,
      window: {width: innerWidth, height: innerHeight},
      covers: box.left === 0 && box.top === 0 && box.width === innerWidth && box.height === innerHeight,
      onTop: corners.every(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.typst-present')),
    };
  });
}

// The video of the current slide: element, position over the poster image,
// playing state and time.
function videoState(page) {
  return page.evaluate(() => {
    const root = document.querySelector('.typst-present');
    const stage = root.querySelector('.present-stage').shadowRoot;
    const pages = [...stage.querySelectorAll('svg > g.typst-page')];
    const current = pages.find((page) => page.style.display !== 'none');
    const video = current?.querySelector('foreignObject.present-video video');
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return {left: r.left, top: r.top, width: r.width, height: r.height};
    };
    // The poster: the largest picture of the slide.
    const images = [...(current?.querySelectorAll('image') ?? [])].map(rect).sort((a, b) => b.width * b.height - a.width * a.height);
    return {
      state: root.dataset.video,
      all: stage.querySelectorAll('video').length,
      video: video
        ? {
            rect: rect(video),
            paused: video.paused,
            time: video.currentTime,
            src: video.src,
            error: video.dataset.error ?? (video.error ? String(video.error.code) : ''),
            ready: video.readyState,
          }
        : null,
      poster: images[0] ?? null,
    };
  });
}

// Slide with a video: it plays over its poster image when the slide shows,
// K, the button of the bar and a click on it stop and start it, another
// slide and the black screen stop it, coming back starts it from the start.
async function checkVideo(page, example, expectSlide, fail) {
  const slide = example.video.slide;
  const waitFor = async (what, test, timeout = 15000) => {
    const until = Date.now() + timeout;
    let state;
    while (Date.now() < until) {
      state = await videoState(page);
      if (test(state)) return state;
      await page.waitForTimeout(100);
    }
    fail(`video: ${what}, got ${JSON.stringify(state)}`);
    return state;
  };
  for (const digit of String(slide)) await page.keyboard.press(digit);
  await page.keyboard.press('Enter');
  await expectSlide(page, slide, 'slide with the video');
  const playing = await waitFor('it should play when its slide shows', (s) => s.video && !s.video.paused && s.video.time > 0.3 && s.state === 'playing');
  if (!playing.video?.src.startsWith('blob:')) fail(`video: expected a blob URL, got ${playing.video?.src}`);
  if (!(await page.evaluate((file) => window.__examples.reads.includes(file), example.video.file))) {
    fail(`video: ${example.video.file} should be read from the space`);
  }
  const {rect} = playing.video;
  const poster = playing.poster;
  if (!poster || ['left', 'top', 'width', 'height'].some((key) => Math.abs(rect[key] - poster[key]) > 2)) {
    fail(`video: it should lie over its poster image, video ${JSON.stringify(rect)}, poster ${JSON.stringify(poster)}`);
  }
  if (process.env.HARNESS_SCREENSHOTS) {
    await page.screenshot({path: join(resolve(process.env.HARNESS_SCREENSHOTS), 'vorfuehren-video.png')});
  }
  await page.keyboard.press('k');
  await waitFor('K should stop it', (s) => s.video.paused && s.state === 'paused');
  await page.keyboard.press('K');
  await waitFor('K again should play it', (s) => !s.video.paused && s.state === 'playing');
  await page.mouse.click(rect.left + rect.width / 2, rect.top + rect.height / 2);
  await waitFor('a click on the video should stop it', (s) => s.video.paused);
  await expectSlide(page, slide, 'a click on the video does not turn the slide');
  await page.mouse.move(200, 200);
  await page.mouse.move(240, 230, {steps: 3});
  await page.click('.present-bar .present-video-toggle');
  await waitFor('the button of the bar should play it', (s) => !s.video.paused);
  await page.keyboard.press('b');
  await waitFor('the black screen should stop it', (s) => s.video.paused);
  await page.keyboard.press('b');
  await waitFor('it should go on after the black screen', (s) => !s.video.paused);
  await page.keyboard.press('ArrowRight');
  await expectSlide(page, slide + 1, 'after the video slide');
  const away = await videoState(page);
  if (away.state || away.video) fail(`video: the next slide has none, got ${JSON.stringify(away)}`);
  await page.keyboard.press('ArrowLeft');
  await waitFor('back on its slide it should play from the start', (s) => s.video && !s.video.paused && s.video.time < 3);
  await page.keyboard.press('Home');
  await expectSlide(page, 1, 'Home after the video');
  if ((await page.evaluate(() => [...document.querySelector('.typst-present .present-stage').shadowRoot.querySelectorAll('video')].some((v) => !v.paused)))) {
    fail('video: no video should play on another slide');
  }
  report.push(`${example.doc} (Video): plays on slide ${slide}`);
}

// Acceptance of the presentation mode with examples/praesentation: start at
// the slide in view, every key, click and swipe, counter, black screen, the
// slide fills the window in its own aspect ratio (16:10 and 4:3 windows),
// Escape ends. Then the overlay without fullscreen, a read-only document and
// "Öffnen mit" > "Präsentation vorführen".
async function checkPresentation(example, fail) {
  const url = (extra = {}) => `${EXAMPLES_URL}?${new URLSearchParams({doc: example.doc, ...extra})}`;
  const total = example.pages;
  const expectSlide = async (page, slide, what) => {
    const state = await presentState(page);
    if (!state) return fail(`${what}: the presentation is not open`);
    if (state.counter !== `${slide} / ${total}`) fail(`${what}: expected the counter "${slide} / ${total}", got "${state.counter}"`);
    if (JSON.stringify(state.visible) !== JSON.stringify([slide]) || JSON.stringify(state.visibleSheets) !== JSON.stringify([slide])) {
      fail(`${what}: expected only slide ${slide} to be drawn, got ${JSON.stringify(state.visible)}`);
    }
    if (state.black) fail(`${what}: the screen should not be black`);
    return state;
  };
  const expectFit = async (page, what) => {
    const state = await presentState(page);
    const {sheet, window: win} = state;
    if (!state.covers || !state.onTop) fail(`${what}: the presentation should cover the whole window`);
    if (!sheet) return fail(`${what}: no slide drawn`);
    if (Math.abs(sheet.width / sheet.height - state.pageRatio) > 0.01) {
      fail(`${what}: aspect ratio ${(sheet.width / sheet.height).toFixed(3)} instead of ${state.pageRatio.toFixed(3)}`);
    }
    const fills = Math.abs(sheet.width - win.width) < 1.5 || Math.abs(sheet.height - win.height) < 1.5;
    const inside = sheet.left > -1 && sheet.top > -1 && sheet.width < win.width + 1.5 && sheet.height < win.height + 1.5;
    const centred =
      Math.abs(sheet.left * 2 + sheet.width - win.width) < 2 && Math.abs(sheet.top * 2 + sheet.height - win.height) < 2;
    if (!fills || !inside || !centred) {
      fail(`${what}: the slide should fill the window ${win.width}x${win.height} centred, got ${JSON.stringify(sheet)}`);
    }
  };

  const page = await browser.newPage({viewport: {width: 1280, height: 800}});
  try {
    await page.goto(url());
    await waitForCompile(page);
    if ((await page.locator('.present-button').count()) !== 1) return fail('a presentation should offer "Vorführen"');
    // Slide 3 in view: the presentation starts there.
    await page.evaluate(() => {
      const pane = document.querySelector('.preview-pane');
      const sheet = document.querySelector('.typst-preview').shadowRoot.querySelectorAll('.page-sheet')[2];
      pane.scrollTop += sheet.getBoundingClientRect().top - pane.getBoundingClientRect().top - 4;
    });
    await page.click('.present-button');
    await page.waitForSelector('.typst-present');
    await page.waitForTimeout(300);
    const started = await expectSlide(page, 3, 'start at the slide in view');
    if (started?.bar) fail('the control bar should be hidden until the mouse moves');
    await expectFit(page, 'window 16:10');
    if (process.env.HARNESS_SCREENSHOTS) {
      await page.screenshot({path: join(resolve(process.env.HARNESS_SCREENSHOTS), 'vorfuehren.png')});
    }

    const keys = [
      ['ArrowRight', 4],
      ['ArrowDown', 5],
      ['Space', 6],
      ['PageDown', 7],
      ['PageDown', 8],
      ['PageDown', 9],
      ['PageDown', 9],
      ['ArrowLeft', 8],
      ['ArrowUp', 7],
      ['PageUp', 6],
      ['Home', 1],
      ['PageUp', 1],
      ['End', 9],
    ];
    for (const [key, slide] of keys) {
      await page.keyboard.press(key);
      await expectSlide(page, slide, `key ${key}`);
    }
    await page.keyboard.press('3');
    await page.keyboard.press('Enter');
    await expectSlide(page, 3, 'keys 3, Enter');
    await page.keyboard.press('1');
    await page.keyboard.press('2');
    await page.keyboard.press('Enter');
    await expectSlide(page, total, 'keys 1, 2, Enter (beyond the last slide)');
    await page.keyboard.press('2');
    await page.keyboard.press('Enter');
    await expectSlide(page, 2, 'keys 2, Enter');
    await page.keyboard.press('Enter');
    await expectSlide(page, 2, 'Enter without a number');

    // Black screen: B and "." switch it, a navigation key only brings the slide back.
    for (const key of ['b', '.']) {
      await page.keyboard.press(key);
      let state = await presentState(page);
      if (!state.black || state.counter !== `2 / ${total}`) fail(`key ${key} should switch the screen black`);
      await page.keyboard.press(key);
      await expectSlide(page, 2, `key ${key} again`);
    }
    await page.keyboard.press('b');
    await page.keyboard.press('ArrowRight');
    await expectSlide(page, 2, 'a key while the screen is black');

    // Click and swipe (pointer events, as from a tablet).
    await page.mouse.click(400, 300);
    await expectSlide(page, 3, 'click');
    const swipe = async (from, to) => {
      await page.mouse.move(from, 400);
      await page.mouse.down();
      await page.mouse.move((from + to) / 2, 404, {steps: 3});
      await page.mouse.move(to, 408, {steps: 3});
      await page.mouse.up();
    };
    await swipe(900, 500);
    await expectSlide(page, 4, 'swipe to the left');
    await swipe(500, 900);
    await expectSlide(page, 3, 'swipe to the right');

    // The control bar shows with the mouse and hides again.
    const withBar = await presentState(page);
    if (!withBar.bar) fail('the control bar should show when the mouse moves');
    await page.click('.present-bar button[aria-label="Nächste Folie"]');
    await expectSlide(page, 4, 'button "Nächste Folie"');
    await page.click('.present-bar button[aria-label="Vorherige Folie"]');
    await expectSlide(page, 3, 'button "Vorherige Folie"');
    await page.waitForTimeout(3000);
    if ((await presentState(page)).bar) fail('the control bar should hide when the mouse rests');

    // A 4:3 window: black bars above and below, same aspect ratio.
    await page.setViewportSize({width: 1024, height: 768});
    await page.waitForTimeout(300);
    await expectFit(page, 'window 4:3');
    await expectSlide(page, 3, 'after resizing');

    if (example.video) await checkVideo(page, example, expectSlide, fail);

    await page.keyboard.press('Escape');
    await page.waitForSelector('.typst-present', {state: 'detached'});
    if (await page.evaluate(() => !!document.fullscreenElement)) fail('Escape should leave fullscreen');
    if (example.video) {
      const left = await page.evaluate(() => document.querySelectorAll('video').length);
      if (left) fail(`no video should be left after the presentation, got ${left}`);
    }
    if (!(await page.locator('.present-button').isVisible())) fail('the editor should be back after Escape');
    const errors = await page.evaluate(() => window.__examples.errors);
    if (errors.length) fail(`page errors while presenting: ${errors.join(' | ')}`);
    report.push(`${example.doc} (Vorführen): ${total} slides, fullscreen ${started?.fullscreen ? 'granted' : 'refused, overlay'}`);
  } catch (err) {
    fail(`presentation: ${err}`);
  } finally {
    await page.close();
  }

  // The browser refuses fullscreen; the file is read-only.
  const refused = await browser.newPage({viewport: {width: 1024, height: 768}});
  try {
    await refused.addInitScript(() => {
      Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('fullscreen refused'));
    });
    await refused.goto(url({readonly: '1'}));
    await waitForCompile(refused);
    if ((await refused.locator('.status-hint:has-text("Schreibgeschützt")').count()) !== 1) fail('expected a read-only editor');
    await refused.click('.present-button');
    await refused.waitForSelector('.typst-present');
    await refused.waitForTimeout(300);
    const state = await expectSlide(refused, 1, 'read-only, without fullscreen');
    if (state?.fullscreen) fail('fullscreen was refused, the presentation should be an overlay');
    await expectFit(refused, 'overlay without fullscreen');
    await refused.mouse.move(300, 300);
    await refused.mouse.move(340, 320, {steps: 3});
    await refused.click('.present-bar button[aria-label="Vorführung beenden"]');
    await refused.waitForSelector('.typst-present', {state: 'detached'});
  } catch (err) {
    fail(`presentation without fullscreen: ${err}`);
  } finally {
    await refused.close();
  }

  // "Öffnen mit" > "Präsentation vorführen": reading mode without source and
  // a button to start; a document without the template gets a hint instead.
  const opened = await browser.newPage({viewport: {width: 1280, height: 800}});
  try {
    await opened.goto(url({present: '1'}));
    await waitForCompile(opened);
    if (await opened.locator('.editor-pane').isVisible()) fail('"Präsentation vorführen" should open without the source');
    if (await opened.locator('.typst-present').count()) fail('the presentation must not start without a click');
    await opened.click('.present-offer button:has-text("Vorführung starten")');
    await opened.waitForSelector('.typst-present');
    await expectSlide(opened, 1, '"Vorführung starten"');
    await opened.keyboard.press('Escape');
    await opened.waitForSelector('.typst-present', {state: 'detached'});
    if (!(await opened.locator('.present-start').isVisible())) fail('the start button should stay after the presentation');

    const other = EXAMPLES.find((entry) => !entry.present && !entry.packages).doc;
    await opened.goto(`${EXAMPLES_URL}?${new URLSearchParams({doc: other, present: '1'})}`);
    await waitForCompile(opened);
    const hint = (await opened.locator('.present-offer').textContent()) ?? '';
    if (!hint.includes('lässt sich nicht vorführen')) fail(`expected a hint for ${other}, got "${hint}"`);
    if (await opened.locator('.present-start, .present-button').count()) fail(`${other} is no presentation and must not offer one`);
    if (await opened.locator('.editor-pane').isVisible()) fail(`${other} should show in reading mode`);
    await opened.click('.present-offer button:has-text("Schließen")');
    if (await opened.locator('.present-offer').count()) fail('the hint should close');
  } catch (err) {
    fail(`"Präsentation vorführen": ${err}`);
  } finally {
    await opened.close();
  }
}

// Answers requests to the package server from packagesDir (404 for anything
// else) or, with offline, lets them fail like a missing network. Returns the
// requested paths.
async function mockPackageSource(page, {offline = false} = {}) {
  const requests = [];
  await page.route(`${PACKAGE_HOST}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    const file = join(packagesDir, path);
    if (offline) return route.abort('internetdisconnected');
    if (!existsSync(file)) return route.fulfill({status: 404, body: 'not found'});
    return route.fulfill({
      status: 200,
      contentType: 'application/gzip',
      headers: {'access-control-allow-origin': '*'},
      body: readFileSync(file),
    });
  });
  return requests;
}

async function waitForCompile(page) {
  await page.waitForFunction(
    () =>
      !!document.querySelector('.typst-preview')?.shadowRoot?.querySelector('svg') ||
      !!document.querySelector('.error-banner'),
    undefined,
    {timeout: 120000},
  );
  // Referenced files arrive in rounds; wait until the editor is idle.
  await page.waitForFunction(
    () => !document.querySelector('.status-hint')?.textContent?.includes('Kompiliere'),
    undefined,
    {timeout: 120000},
  );
  await page.waitForTimeout(500);
}

// Acceptance of the packages: opening the document again does not download
// the package again, and without network (or for an unknown version) the
// editor explains the problem instead of showing the raw compiler error.
// With a mirror (app option packageUrl) the packages come from there.
async function checkPackages(page, example, requests, fail) {
  if (JSON.stringify(requests) !== JSON.stringify(example.packages)) {
    fail(`expected the package downloads ${JSON.stringify(example.packages)}, got ${JSON.stringify(requests)}`);
  }
  await page.reload();
  await waitForCompile(page);
  if (await page.locator('.error-banner').count()) fail('the document should compile when opened again');
  if (requests.length !== example.packages.length) {
    fail(`opening again must not download packages again, got ${JSON.stringify(requests)}`);
  }

  // An unknown version, typed into the open document.
  await page.click('button:has-text("Bearbeiten")');
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n#import "@preview/showybox:99.0.0": showybox');
  await page.waitForSelector('.error-banner', {timeout: 120000});
  const unknown = await page.locator('.error-banner').textContent();
  if (!unknown.includes('Paket @preview/showybox:99.0.0 konnte nicht geladen werden') || !unknown.includes('gibt es in Typst Universe nicht')) {
    fail(`an unknown package version should be explained, got "${unknown}"`);
  }

  // A fresh browser profile (nothing cached) without network.
  const offline = await browser.newPage({viewport: {width: 1280, height: 900}});
  try {
    const attempts = await mockPackageSource(offline, {offline: true});
    await offline.goto(`http://localhost:5301/examples.html?doc=${encodeURIComponent(example.doc)}`);
    await waitForCompile(offline);
    const message = (await offline.locator('.error-banner').count())
      ? await offline.locator('.error-banner').textContent()
      : '';
    if (!message.includes('Paket @preview/showybox:2.0.4 konnte nicht geladen werden') || !message.includes('nicht erreichbar')) {
      fail(`without network the editor should explain that the package could not be loaded, got "${message}"`);
    }
    if (/package not found|searched for/.test(message)) fail(`raw compiler error shown without network: "${message}"`);
    if (attempts.length !== example.packages.length) {
      fail(`expected one download attempt per package without network, got ${JSON.stringify(attempts)}`);
    }
  } finally {
    await offline.close();
  }

  // A mirror on the OpenCloud server (app option packageUrl): packages come
  // from the same origin with the user's token, packages.typst.org is not
  // contacted.
  const mirrored = await browser.newPage({viewport: {width: 1280, height: 900}});
  try {
    const direct = await mockPackageSource(mirrored, {offline: true});
    const viaMirror = [];
    await mirrored.route('http://localhost:5301/typst-packages/**', (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace(/^\/typst-packages/, '');
      viaMirror.push(path);
      if (request.headers().authorization !== 'Bearer harness-token') {
        return route.fulfill({status: 401, body: 'unauthorized'});
      }
      const file = join(packagesDir, path);
      if (!existsSync(file)) return route.fulfill({status: 404, body: 'not found'});
      return route.fulfill({status: 200, contentType: 'application/gzip', body: readFileSync(file)});
    });
    await mirrored.goto(
      `http://localhost:5301/examples.html?doc=${encodeURIComponent(example.doc)}&packageUrl=/typst-packages`,
    );
    await waitForCompile(mirrored);
    if (await mirrored.locator('.error-banner').count()) {
      fail(`with a mirror the document should compile: ${await mirrored.locator('.error-banner').textContent()}`);
    }
    if (JSON.stringify(viaMirror) !== JSON.stringify(example.packages)) {
      fail(`expected the downloads ${JSON.stringify(example.packages)} from the mirror, got ${JSON.stringify(viaMirror)}`);
    }
    if (direct.length) fail(`with a mirror packages.typst.org must not be contacted, got ${JSON.stringify(direct)}`);
  } finally {
    await mirrored.close();
  }
}

const browser = await chromium.launch({
  executablePath: process.env.HARNESS_CHROMIUM ?? '/opt/pw-browsers/chromium',
});
const problems = [];
const report = [];

try {
  for (const example of EXAMPLES) {
    if (only.length && !only.some((name) => example.doc.endsWith(name))) continue;
    const page = await browser.newPage({viewport: {width: 1280, height: 900}});
    const fail = (message) => problems.push(`${example.doc}: ${message}`);
    try {
      const packageRequests = await mockPackageSource(page);
      await page.goto(`http://localhost:5301/examples.html?doc=${encodeURIComponent(example.doc)}`);
      await waitForCompile(page);

      const result = await page.evaluate(async (wrapperPath) => {
        const root = document.querySelector('.typst-preview')?.shadowRoot;
        const compiler = await window.__typst.getCompiler();
        let diagnostics = [];
        try {
          const outcome = await compiler.runWithWorld({mainFilePath: wrapperPath}, (world) =>
            world.compile({diagnostics: 'full'}),
          );
          diagnostics = outcome.diagnostics ?? [];
        } catch (err) {
          diagnostics = Array.isArray(err) ? err : [{severity: 'error', message: String(err)}];
        }
        return {
          error: document.querySelector('.error-banner')?.textContent ?? '',
          fontWarning: document.querySelector('.font-warning')?.textContent?.trim() ?? '',
          pages: root?.querySelectorAll('.typst-page').length ?? 0,
          images: root?.querySelectorAll('image').length ?? 0,
          // Every page lies on its own sheet, separated by a visible gap.
          sheets: [...(root?.querySelectorAll('.page-sheet') ?? [])].map((sheet) => {
            const box = sheet.getBoundingClientRect();
            return {top: box.top, bottom: box.bottom};
          }),
          reads: [...new Set(window.__examples.reads)].sort(),
          missing: [...new Set(window.__examples.missing)].sort(),
          errors: window.__examples.errors,
          warnings: diagnostics
            .filter((diag) => (diag.severity ?? 'error').toLowerCase() !== 'error')
            .map((diag) => diag.message ?? ''),
        };
      }, WRAPPER_PATH);

      if (result.error) fail(`compile error: ${result.error}`);
      if (result.errors.length) fail(`page errors: ${result.errors.join(' | ')}`);
      if (result.missing.length) fail(`files not found: ${result.missing.join(', ')}`);
      const fontWarning = example.fontWarning ? `Schrift fehlt: ${example.fontWarning.join(', ')}` : '';
      if (result.fontWarning !== fontWarning) {
        fail(`expected the font warning "${fontWarning}", got "${result.fontWarning}"`);
      }
      if (result.pages !== example.pages) fail(`expected ${example.pages} pages, got ${result.pages}`);
      if (result.sheets.length !== result.pages) {
        fail(`expected one sheet per page, got ${result.sheets.length} for ${result.pages} pages`);
      }
      if (result.sheets.some((sheet, i) => i > 0 && sheet.top - result.sheets[i - 1].bottom < 4)) {
        fail('pages are not visibly separated in the preview');
      }
      if (JSON.stringify(result.reads) !== JSON.stringify([...example.reads].sort())) {
        fail(`unexpected files read: ${JSON.stringify(result.reads)}`);
      }

      // The PDF export must work for every example.
      let pdf;
      if (!result.error) {
        await page.click('button:has-text("PDF")');
        await page.waitForFunction(() => window.__examples.pdfBase64.length > 0, undefined, {
          timeout: 120000,
        });
        pdf = Buffer.from(await page.evaluate(() => window.__examples.pdfBase64), 'base64');
        if (pdf.subarray(0, 5).toString() !== '%PDF-') fail('PDF export is not a PDF');
        for (const font of example.pdfFonts ?? []) {
          if (!pdf.includes(`+${font}`)) fail(`the PDF does not embed the font ${font}`);
        }
        const name = example.doc.split('/').pop().replace(/\.typ$/, '.pdf');
        if (outDir) {
          mkdirSync(outDir, {recursive: true});
          writeFileSync(join(outDir, name), pdf);
        }
        if (update && example.reference === 'editor') {
          writeFileSync(join(examplesDir, example.doc.replace(/\.typ$/, '.pdf')), pdf);
        }
      }
      // "Vorführen" only for documents that import the presentation template,
      // for reading and for writing.
      for (const mode of ['Bearbeiten', 'Lesemodus']) {
        if ((await page.locator('.present-button').count()) !== (example.present ? 1 : 0)) {
          fail(`"Vorführen" should ${example.present ? '' : 'not '}be offered (before "${mode}")`);
        }
        await page.click(`button[aria-label="${mode}"]`);
      }
      if (example.present && !result.error) await checkPresentation(example, fail);
      if (example.newPhoto && !result.error) await checkNewPhoto(page, example, result.images, fail);
      if (example.packages) await checkPackages(page, example, packageRequests, fail);
      else if (packageRequests.length) fail(`unexpected package downloads: ${JSON.stringify(packageRequests)}`);
      report.push(
        `${example.doc}: ${result.pages} pages, ${result.images} images, ` +
          `${result.reads.length} files, pdf ${pdf ? `${Math.round(pdf.length / 1024)} kB` : '-'}` +
          (result.warnings.length ? `\n    warnings: ${[...new Set(result.warnings)].join(' | ')}` : ''),
      );
    } catch (err) {
      fail(String(err));
    } finally {
      await page.close();
    }
  }

  for (const example of TEMPLATE_SPACE) {
    if (only.length && !only.some((name) => example.doc.endsWith(name))) continue;
    const page = await browser.newPage({viewport: {width: 1280, height: 900}});
    const fail = (message) => problems.push(`${example.doc} (templateSpace): ${message}`);
    try {
      const query = new URLSearchParams({doc: example.doc, templateSpace: 'Vorlagen'});
      if (example.own) query.set('own', example.own.join(','));
      await page.goto(`http://localhost:5301/examples.html?${query}`);
      await waitForCompile(page);
      const result = await page.evaluate(() => ({
        error: document.querySelector('.error-banner')?.textContent ?? '',
        pages: document.querySelector('.typst-preview')?.shadowRoot?.querySelectorAll('.typst-page').length ?? 0,
        reads: [...new Set(window.__examples.reads)].sort(),
        missing: [...new Set(window.__examples.missing)].sort(),
        errors: window.__examples.errors,
      }));
      if (result.error) fail(`compile error: ${result.error}`);
      if (result.errors.length) fail(`page errors: ${result.errors.join(' | ')}`);
      if (result.pages !== example.pages) fail(`expected ${example.pages} pages, got ${result.pages}`);
      if (JSON.stringify(result.reads) !== JSON.stringify([...example.reads].sort())) {
        fail(`unexpected files read: ${JSON.stringify(result.reads)}`);
      }
      if (JSON.stringify(result.missing) !== JSON.stringify([...example.missing].sort())) {
        fail(`unexpected lookups without result: ${JSON.stringify(result.missing)}`);
      }
      // The about dialog names the space, so a deployment can be checked.
      await page.click('button[aria-label="Über Typst Editor"]');
      const about = (await page.locator('.about-dialog').textContent()) ?? '';
      if (!about.includes('Space „Vorlagen“')) fail(`the about dialog should name the template space, got "${about}"`);
      report.push(`${example.doc} (templateSpace): ${result.pages} pages, ${result.reads.length} files`);
    } catch (err) {
      fail(String(err));
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}

console.log(report.map((line) => `  ${line}`).join('\n'));
if (problems.length) {
  console.error('✗ typst-editor examples:\n' + problems.map((problem) => `  - ${problem}`).join('\n'));
  process.exit(1);
}
console.log('✓ typst-editor examples: compile, pages, files, pdf');
