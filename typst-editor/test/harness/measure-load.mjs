#!/usr/bin/env node
// Measures the built app size and cold-context loading in the browser harness.
// Not part of the regular test runs; the numbers go into docs/sprachserver.md.
//
// Prerequisites for loading measurements: the harness Vite server and Chromium,
// as for run-harness.mjs. Response payload bytes are measured without HTTP
// headers; the local Vite server does not gzip them.
//
//   node test/harness/measure-load.mjs [--dist dist/web] [--url http://localhost:5301]
//     [--runs 5] [--warmup 1] [--lsp-off] [--size-only | --load-only]
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {basename, extname, join, relative, resolve, sep} from 'node:path';
import {performance} from 'node:perf_hooks';
import {gzipSync} from 'node:zlib';
import {chromium} from 'playwright-core';

const args = process.argv.slice(2);
const usage = `Usage: node test/harness/measure-load.mjs [options]

  --dist <path>   Built directory to measure (default: dist; usually dist/web)
  --url <base>    Harness base URL (default: http://localhost:5301)
  --runs <n>      Measured runs, each in a fresh context (default: 5)
  --warmup <n>    Uncounted warm-up runs for Vite/browser (default: 0)
  --lsp-off       Add ?lsp=0, the harness opt-out for Tinymist
  --size-only     Only inspect --dist; do not start a browser
  --load-only     Only measure --url; do not inspect --dist
  --help          Show this help

Times for the editor and language server start at the click on "Bearbeiten".
Byte counts are sums of response payload lengths (Content-Length when present,
otherwise the response body), without headers; Vite serves them without gzip.
gzip sizes for dist files are computed separately per file with node:zlib at
its default compression level.`;

const values = {dist: 'dist', url: 'http://localhost:5301', runs: '5', warmup: '0'};
const switches = {'--lsp-off': false, '--size-only': false, '--load-only': false};
const valueOptions = new Map([
  ['--dist', 'dist'],
  ['--url', 'url'],
  ['--runs', 'runs'],
  ['--warmup', 'warmup'],
]);
for (let index = 0; index < args.length; index++) {
  const argument = args[index];
  if (argument === '--help') {
    console.log(usage);
    process.exit(0);
  }
  if (valueOptions.has(argument)) {
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`${argument} needs a value\n\n${usage}`);
    values[valueOptions.get(argument)] = value;
  } else if (Object.hasOwn(switches, argument)) {
    switches[argument] = true;
  } else {
    throw new Error(`Unknown option: ${argument}\n\n${usage}`);
  }
}
if (switches['--size-only'] && switches['--load-only']) {
  throw new Error('--size-only and --load-only cannot be combined');
}
const runs = Number(values.runs);
const warmup = Number(values.warmup);
if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer');
if (!Number.isInteger(warmup) || warmup < 0) throw new Error('--warmup must be a non-negative integer');
const target = new URL(values.url);
if (switches['--lsp-off']) target.searchParams.set('lsp', '0');

const mib = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
const elapsed = (start) => performance.now() - start;
const median = (numbers) => {
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const timeStat = (numbers) => {
  const sorted = [...numbers].sort((a, b) => a - b);
  return `${median(numbers).toFixed(1)} ms (${sorted[0].toFixed(1)}–${sorted.at(-1).toFixed(1)})`;
};
const byteStat = (numbers) => {
  const sorted = [...numbers].sort((a, b) => a - b);
  return `${mib(median(numbers))} (${mib(sorted[0])}–${mib(sorted.at(-1))})`;
};
const percentStat = (numbers) => {
  const sorted = [...numbers].sort((a, b) => a - b);
  return `${median(numbers).toFixed(1)} % (${sorted[0].toFixed(1)}–${sorted.at(-1).toFixed(1)})`;
};

function filesBelow(directory) {
  const files = [];
  for (const entry of readdirSync(directory, {withFileTypes: true})) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...filesBelow(path));
    else if (entry.isFile()) files.push({path, size: statSync(path).size});
  }
  return files;
}

function codeSize(files) {
  return files.reduce(
    (sum, file) => {
      const content = readFileSync(file.path);
      sum.count++;
      sum.raw += content.byteLength;
      sum.gzip += gzipSync(content).byteLength;
      return sum;
    },
    {count: 0, raw: 0, gzip: 0},
  );
}

function measureSize() {
  const root = resolve(values.dist);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error(`Dist directory not found: ${root}`);
  }
  const files = filesBelow(root).map((file) => ({
    ...file,
    name: relative(root, file.path).split(sep).join('/'),
  }));
  const total = files.reduce((sum, file) => sum + file.size, 0);
  console.log(`\nGröße: ${root}`);
  console.log(`Gesamt: ${files.length} Dateien, ${mib(total)} (${total} Bytes)`);
  console.log('Größte Dateien:');
  for (const file of [...files].sort((a, b) => b.size - a.size || a.name.localeCompare(b.name)).slice(0, 10)) {
    console.log(`  ${mib(file.size).padStart(12)}  ${file.name}`);
  }

  const isJs = (file) => ['.js', '.mjs'].includes(extname(file.path));
  const isWasm = (file) => extname(file.path) === '.wasm';
  const isTinymist = (file) => basename(file.path).startsWith('tinymist');
  const code = files.filter((file) => isJs(file) || isWasm(file));
  const javascript = code.filter(isJs);
  const tinymist = code.filter(isTinymist);
  const rows = [
    ['JavaScript gesamt (.js + .mjs)', javascript],
    ['  davon .js', javascript.filter((file) => extname(file.path) === '.js')],
    ['  davon .mjs', javascript.filter((file) => extname(file.path) === '.mjs')],
    ['WASM gesamt (.wasm)', code.filter(isWasm)],
    ['JS + WASM gesamt', code],
    ['Übrige JS + WASM (ohne Tinymist)', code.filter((file) => !isTinymist(file))],
  ];
  if (tinymist.length) {
    rows.push(
      ['Tinymist gesamt (tinymist*)', tinymist],
      ['  Tinymist JavaScript', tinymist.filter(isJs)],
      ['  Tinymist WASM', tinymist.filter(isWasm)],
    );
  }
  const labelWidth = Math.max(...rows.map(([label]) => label.length), 'Kategorie'.length);
  console.log('\nCode-Dateien; gzip ist die Summe der einzeln komprimierten Dateien (zlib, Standardstufe):');
  console.log(
    `${'Kategorie'.padEnd(labelWidth)}  ${'Dateien'.padStart(7)}  ${'roh'.padStart(12)}  ${'gzip'.padStart(12)}`,
  );
  for (const [label, group] of rows) {
    const size = codeSize(group);
    console.log(
      `${label.padEnd(labelWidth)}  ${String(size.count).padStart(7)}  ${mib(size.raw).padStart(12)}  ${mib(size.gzip).padStart(12)}`,
    );
  }
  console.log(tinymist.length ? `Tinymist-Dateien: ${tinymist.map((file) => file.name).join(', ')}` : 'Tinymist (tinymist*): entfällt');
}

function watchResponses(page) {
  const responses = [];
  const pending = new Set();
  const errors = [];
  let active = 0;
  let lastActivity = performance.now();
  const activity = () => {
    lastActivity = performance.now();
  };
  page.on('request', () => {
    active++;
    activity();
  });
  const finished = () => {
    active = Math.max(0, active - 1);
    activity();
  };
  page.on('requestfinished', finished);
  page.on('requestfailed', finished);
  page.on('response', (response) => {
    activity();
    const url = response.url();
    // Data URLs are generated in the page and do not use the network.
    if (!/^https?:/i.test(url)) return;
    const lengthHeader = response.headers()['content-length'];
    const contentLength = lengthHeader === undefined ? Number.NaN : Number(lengthHeader);
    if (Number.isFinite(contentLength) && contentLength >= 0) {
      // Unlike response.body(), this also works for large WASM responses after
      // Chrome has evicted them from the inspector cache, and includes workers.
      responses.push({url, bytes: response.status() === 304 || response.status() === 204 ? 0 : contentLength});
      return;
    }
    // Vite normally sends Content-Length. Keep a fallback for other harness
    // servers, while making any unavailable body visible instead of undercounting.
    const promise = response
      .body()
      .then((body) => {
        responses.push({url, bytes: body.byteLength});
      })
      .catch((error) => {
        errors.push(`${url}: ${error.message}`);
      })
      .finally(() => pending.delete(promise));
    pending.add(promise);
  });

  return async () => {
    const deadline = Date.now() + 30000;
    while ((active > 0 || performance.now() - lastActivity < 500) && Date.now() < deadline) {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
    }
    if (active > 0) throw new Error(`Network did not become idle (${active} active requests)`);
    await Promise.all([...pending]);
    if (errors.length) throw new Error(`Could not determine response sizes:\n${errors.join('\n')}`);
    const total = responses.reduce((sum, response) => sum + response.bytes, 0);
    const tinymist = responses
      .filter((response) => response.url.toLowerCase().includes('tinymist'))
      .reduce((sum, response) => sum + response.bytes, 0);
    return {total, tinymist, responses};
  };
}

async function measureRun(browser) {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  try {
    const page = await context.newPage();
    // A new context has a cold cache. Disable it explicitly as well, so repeated
    // requests within one run cannot turn the payload sum into a cache sum.
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', {cacheDisabled: true});
    const settleResponses = watchResponses(page);
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    const navigationStart = performance.now();
    await page.goto(target.href, {waitUntil: 'commit', timeout: 60000});
    await page.waitForSelector('.typst-preview svg', {timeout: 60000});
    const previewMs = elapsed(navigationStart);

    const editStart = performance.now();
    await page.click('button:has-text("Bearbeiten")', {timeout: 20000});
    await page.waitForSelector('.cm-content', {timeout: 20000});
    const editorMs = elapsed(editStart);

    const initialStatus = await page.evaluate(() => {
      const editor = document.querySelector('.typst-editor');
      if (!editor) throw new Error('.typst-editor is missing');
      return {exists: editor.hasAttribute('data-language-server'), status: editor.getAttribute('data-language-server')};
    });
    let languageServerMs = null;
    let languageServerLabel = 'entfällt (Attribut fehlt)';
    if (initialStatus.exists && !(switches['--lsp-off'] && initialStatus.status === 'off')) {
      await page.waitForFunction(
        () => ['ready', 'error'].includes(document.querySelector('.typst-editor')?.getAttribute('data-language-server')),
        null,
        {timeout: 60000, polling: 50},
      );
      const status = await page.getAttribute('.typst-editor', 'data-language-server');
      if (status !== 'ready') throw new Error(`Language server did not become ready: ${status}`);
      languageServerMs = elapsed(editStart);
      languageServerLabel = `${languageServerMs.toFixed(1)} ms`;
    } else if (initialStatus.exists) {
      languageServerLabel = 'aus (?lsp=0)';
    }

    const bytes = await settleResponses();
    if (pageErrors.length) throw new Error(`Page errors: ${pageErrors.join(' | ')}`);
    if (switches['--lsp-off'] && bytes.tinymist) {
      throw new Error(`Tinymist was requested despite ?lsp=0 (${bytes.tinymist} bytes)`);
    }
    return {previewMs, editorMs, languageServerMs, languageServerLabel, bytes};
  } finally {
    await context.close();
  }
}

async function measureLoad() {
  const browser = await chromium.launch({
    executablePath: process.env.HARNESS_CHROMIUM ?? '/opt/pw-browsers/chromium',
  });
  try {
    console.log(`\nLadezeit: ${target.href}`);
    console.log(`Chrome: ${browser.version()}; Warm-up-Läufe: ${warmup}; gemessene Läufe: ${runs}; jeweils frischer Kontext`);
    const results = [];
    for (let run = 0; run < warmup + runs; run++) {
      const counting = run >= warmup;
      const result = await measureRun(browser);
      if (counting) results.push(result);
      const prefix = counting ? `Lauf ${run - warmup + 1}` : `Warm-up ${run + 1}`;
      const share = result.bytes.total ? (100 * result.bytes.tinymist) / result.bytes.total : 0;
      console.log(
        `${prefix}: Vorschau ${result.previewMs.toFixed(1)} ms | Editor ${result.editorMs.toFixed(1)} ms | ` +
          `Sprachserver ${result.languageServerLabel} | Bytes ${mib(result.bytes.total)} | ` +
          `Tinymist ${mib(result.bytes.tinymist)} (${share.toFixed(1)} %)`,
      );
    }
    console.log('\nMedian (Spanne von Minimum bis Maximum):');
    console.log(`  Erste Vorschau (.typst-preview svg): ${timeStat(results.map((result) => result.previewMs))}`);
    console.log(`  Editor nach Klick (.cm-content): ${timeStat(results.map((result) => result.editorMs))}`);
    const languageServerTimes = results.map((result) => result.languageServerMs).filter((value) => value !== null);
    console.log(
      `  Sprachserver ready ab Klick: ${
        languageServerTimes.length === results.length
          ? timeStat(languageServerTimes)
          : [...new Set(results.map((result) => result.languageServerLabel))].join(', ')
      }`,
    );
    console.log(`  Übertragene Nutzdaten gesamt: ${byteStat(results.map((result) => result.bytes.total))}`);
    console.log(`  davon Tinymist: ${byteStat(results.map((result) => result.bytes.tinymist))}`);
    console.log(
      `  Tinymist-Anteil: ${percentStat(
        results.map((result) => (result.bytes.total ? (100 * result.bytes.tinymist) / result.bytes.total : 0)),
      )}`,
    );
    console.log('Hinweis: lokaler Dev-Server ohne Netzstrecke und ohne gzip; Nutzdaten ohne HTTP-Header (Content-Length, sonst Body).');
  } finally {
    await browser.close();
  }
}

if (!switches['--load-only']) measureSize();
if (!switches['--size-only']) await measureLoad();
