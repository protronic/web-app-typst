#!/usr/bin/env node
// Measures what large phone photos cost in the editor: compile time and PDF
// size for 20 photos of 12 megapixels, as originals and as the scaled-down
// copies the image strip inserts (long side 2000 pixels). Also reports
// whether a photo with EXIF rotation is shown upright. Not part of the test
// runs; the numbers go into the pull request.
//
// Prerequisites as for run-harness.mjs (vite on port 5301, Chromium).
//
//   node test/harness/measure-photos.mjs [--count <n>] [--shot <file.png>]
import {chromium} from 'playwright-core';

const args = process.argv.slice(2);
const COUNT = args.includes('--count') ? Number(args[args.indexOf('--count') + 1]) : 20;
const shot = args.includes('--shot') ? args[args.indexOf('--shot') + 1] : '';

const browser = await chromium.launch({
  executablePath: process.env.HARNESS_CHROMIUM ?? '/opt/pw-browsers/chromium',
});
const page = await browser.newPage({viewport: {width: 1280, height: 900}});

const imagesInPreview = () =>
  page.evaluate(
    () => document.querySelector('.typst-preview')?.shadowRoot?.querySelectorAll('image').length ?? 0,
  );

async function setSource(text) {
  await page.click('.cm-content');
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(text);
}

// Replaces the document and waits until the preview shows it: `marker` is a
// word of the text, `count` the number of images.
async function compileWith(text, marker, count) {
  const start = Date.now();
  await setSource(text);
  try {
    await page.waitForFunction(
      ([word, expected]) => {
        const root = document.querySelector('.typst-preview')?.shadowRoot;
        return (
          !document.querySelector('.error-banner') &&
          root?.textContent?.includes(word) &&
          root.querySelectorAll('image').length === expected
        );
      },
      [marker, count],
      {timeout: 300000, polling: 50},
    );
  } catch {
    const state = await page.evaluate(() => ({
      banner: document.querySelector('.error-banner')?.textContent ?? '',
      status: document.querySelector('.status-hint')?.textContent ?? '',
      errors: window.__harness.errors,
    }));
    throw new Error(`keine Vorschau mit ${count} Bildern (${await imagesInPreview()}): ${JSON.stringify(state)}`);
  }
  return Date.now() - start;
}

async function exportPdf() {
  const before = await page.evaluate(() => window.__harness.pdfSaves.length);
  const start = Date.now();
  await page.click('button[title="Als PDF nach OpenCloud exportieren"]');
  await page.waitForFunction((count) => window.__harness.pdfSaves.length > count, before, {
    timeout: 600000,
    polling: 50,
  });
  return {ms: Date.now() - start, bytes: await page.evaluate(() => window.__harness.pdfSaves.at(-1).size)};
}

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const documentFor = (suffix, marker) =>
  `#set page(width: 21cm, height: 29.7cm, margin: 1.5cm)\n${marker}\n` +
  Array.from({length: COUNT}, (_, i) => `#image("bilder/gross-${i}${suffix}.jpg", width: 8cm)`).join('\n') +
  '\n';

try {
  await page.goto('http://localhost:5301/', {waitUntil: 'networkidle'});
  await page.waitForSelector('.typst-preview svg', {timeout: 60000});
  await page.click('button:has-text("Bearbeiten")');
  await page.waitForSelector('.cm-content');

  // 20 different photo-like pictures (4000 x 3000) and their small copies.
  const sizes = await page.evaluate(async (count) => {
    const encode = (canvas, quality) =>
      new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality)).then((blob) => blob.arrayBuffer());
    let original = 0;
    let small = 0;
    for (let n = 0; n < count; n++) {
      const canvas = document.createElement('canvas');
      canvas.width = 4000;
      canvas.height = 3000;
      const context = canvas.getContext('2d');
      const gradient = context.createLinearGradient(0, 0, 4000, 3000);
      gradient.addColorStop(0, `hsl(${n * 18}, 60%, 60%)`);
      gradient.addColorStop(1, `hsl(${n * 18 + 120}, 50%, 30%)`);
      context.fillStyle = gradient;
      context.fillRect(0, 0, 4000, 3000);
      // Sensor-like noise brings the JPEG to the size of a phone photo.
      const pixels = context.getImageData(0, 0, 4000, 3000);
      for (let i = 0; i < pixels.data.length; i += 4) {
        const noise = (Math.random() - 0.5) * 36;
        pixels.data[i] += noise;
        pixels.data[i + 1] += noise;
        pixels.data[i + 2] += noise;
      }
      context.putImageData(pixels, 0, 0);
      const big = await encode(canvas, 0.9);
      const reduced = document.createElement('canvas');
      reduced.width = 2000;
      reduced.height = 1500;
      const reducedContext = reduced.getContext('2d');
      reducedContext.imageSmoothingQuality = 'high';
      reducedContext.drawImage(canvas, 0, 0, 2000, 1500);
      const little = await encode(reduced, 0.85);
      window.__files.set(`/bilder/gross-${n}.jpg`, big);
      window.__files.set(`/bilder/gross-${n}-klein.jpg`, little);
      original += big.byteLength;
      small += little.byteLength;
    }
    return {original, small};
  }, COUNT);
  console.log(`${COUNT} Testfotos erzeugt`);

  for (const [label, suffix, bytes] of [
    ['Originale (12 MP)', '', sizes.original],
    ['verkleinerte Kopien (2000 px)', '-klein', sizes.small],
  ]) {
    const first = await compileWith(documentFor(suffix, `Erster${suffix}`), `Erster${suffix}`, COUNT);
    // A typical edit afterwards: the pictures are already loaded and decoded.
    const again = await compileWith(documentFor(suffix, `Zweiter${suffix}`), `Zweiter${suffix}`, COUNT);
    const pdf = await exportPdf();
    console.log(
      `${label}: ${COUNT} Dateien, ${mb(bytes)} | erstes Kompilieren ${first} ms | ` +
        `nach Änderung ${again} ms | PDF-Export ${pdf.ms} ms, ${mb(pdf.bytes)}`,
    );
  }
  if (shot) await page.screenshot({path: shot});

  // EXIF orientation 6 (rotate 90° clockwise) on a 400 x 200 picture: shown
  // upright, the image in the preview is taller than wide.
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 200;
    canvas.getContext('2d').fillRect(0, 0, 400, 200);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    const jpeg = new Uint8Array(await blob.arrayBuffer());
    // APP1 segment: "Exif\0\0", big-endian TIFF header, one IFD entry (0x0112 = 6).
    const exif = [
      0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00,
      0x08, 0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00,
    ];
    const rotated = new Uint8Array(jpeg.length + exif.length);
    rotated.set(jpeg.subarray(0, 2));
    rotated.set(exif, 2);
    rotated.set(jpeg.subarray(2), 2 + exif.length);
    window.__files.set('/bilder/hochkant.jpg', rotated.buffer);
  });
  await compileWith('#set page(width: 10cm, height: auto)\nHochkant\n#image("bilder/hochkant.jpg", width: 3cm)\n', 'Hochkant', 1);
  const box = await page.evaluate(() => {
    const image = document.querySelector('.typst-preview').shadowRoot.querySelector('image');
    return {width: Number(image.getAttribute('width')), height: Number(image.getAttribute('height'))};
  });
  console.log(
    `EXIF-Drehung: Bild 400 x 200 mit Orientation 6 erscheint ${Math.round(box.width)} x ${Math.round(box.height)} ` +
      `(${box.height > box.width ? 'hochkant, Drehung wird beachtet' : 'quer, Drehung wird NICHT beachtet'})`,
  );
  console.log(`(${await imagesInPreview()} Bild in der Vorschau)`);
} finally {
  await browser.close();
}
