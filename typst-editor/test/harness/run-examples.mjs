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
    pages: 7,
    reads: [
      '/praesentation/bilder/04-klemmen.jpg',
      '/praesentation/bilder/05-fertig.jpg',
      '/vorlagen/arbeitsanweisung.typ',
      '/vorlagen/praesentation.typ',
    ],
    fontWarning: ['inter', 'arial', 'liberation sans'],
    reference: 'editor',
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
    pages: 7,
    reads: [
      '/praesentation/bilder/04-klemmen.jpg',
      '/praesentation/bilder/05-fertig.jpg',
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
