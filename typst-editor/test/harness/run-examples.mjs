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
import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const examplesDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../examples');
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
];

const args = process.argv.slice(2);
const outDir = args.includes('--out') ? resolve(args[args.indexOf('--out') + 1]) : '';
const update = args.includes('--update');
const only = args.filter((arg) => arg.endsWith('.typ'));

// Acceptance of the image strip: a photo put into bilder/ appears there
// (newest first, not yet used), one click adds a step with it and the
// preview shows it.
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
      await page.goto(`http://localhost:5301/examples.html?doc=${encodeURIComponent(example.doc)}`);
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
} finally {
  await browser.close();
}

console.log(report.map((line) => `  ${line}`).join('\n'));
if (problems.length) {
  console.error('✗ typst-editor examples:\n' + problems.map((problem) => `  - ${problem}`).join('\n'));
  process.exit(1);
}
console.log('✓ typst-editor examples: compile, pages, files, pdf');
