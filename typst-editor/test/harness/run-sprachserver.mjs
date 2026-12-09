#!/usr/bin/env node
// Experiment for docs/sprachserver.md, not part of the app and not part of the
// regular browser tests: loads the official WebAssembly build of Tinymist
// (`tinymist-web.tar.gz` of a GitHub release) in a web worker, sends
// `initialize` and asks for a completion and a hover for a small document.
//
// The build is downloaded to the temp directory (never into the checkout) and
// checked against the pinned SHA-256. No dev server is needed: the page, the
// worker and the build are served to the browser by Playwright itself.
//
// Options:
//   --pkg <dir>   use an unpacked build (directory with tinymist.js and
//                 tinymist_bg.wasm) instead of downloading the pinned release
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {chromium} from 'playwright-core';

// Last Tinymist release built against Typst 0.14.2, the Typst of typst.ts 0.7.0.
const VERSION = '0.14.20';
const SHA256 = '354a5f7f5396f97f5a3ee9e2630f9256f100f356e31e1672128b30b701238323';
const URL_ = `https://github.com/Myriad-Dreamin/tinymist/releases/download/v${VERSION}/tinymist-web.tar.gz`;

const here = dirname(fileURLToPath(import.meta.url));
const ORIGIN = 'http://sprachserver.test';

async function downloadBuild() {
  const dir = join(tmpdir(), `tinymist-web-${VERSION}`);
  const pkg = join(dir, 'package', 'pkg');
  if (existsSync(join(pkg, 'tinymist_bg.wasm'))) return pkg;
  console.log(`Lade ${URL_}`);
  const response = await fetch(URL_);
  if (!response.ok) throw new Error(`Download fehlgeschlagen: ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());
  const hash = createHash('sha256').update(archive).digest('hex');
  if (hash !== SHA256) throw new Error(`SHA-256 passt nicht: ${hash}`);
  mkdirSync(dir, {recursive: true});
  const file = join(dir, 'tinymist-web.tar.gz');
  writeFileSync(file, archive);
  execFileSync('tar', ['-xzf', file, '-C', dir]);
  return pkg;
}

const pkgArg = process.argv.indexOf('--pkg');
const pkg = pkgArg >= 0 ? resolve(process.argv[pkgArg + 1]) : await downloadBuild();
const wasm = readFileSync(join(pkg, 'tinymist_bg.wasm'));
const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;
console.log(`Build: ${pkg}`);
console.log(`tinymist_bg.wasm: ${mb(wasm.length)} roh, ${mb(gzipSync(wasm, {level: 9}).length)} gzip`);

const FILES = {
  '/': [join(here, 'sprachserver.html'), 'text/html'],
  '/sprachserver.worker.js': [join(here, 'sprachserver.worker.js'), 'text/javascript'],
  '/tinymist/tinymist.js': [join(pkg, 'tinymist.js'), 'text/javascript'],
  '/tinymist/tinymist_bg.wasm': [join(pkg, 'tinymist_bg.wasm'), 'application/wasm'],
};

// A step with a photo, a mistake (unknown variable) and a formula. Typst stops
// at the first error, so the diagnostics are collected three times: for the
// whole document, without the photo and without the mistake (the formula then
// shows whether the analysis has a math font).
const DOC = `#set text(lang: "de")
#let schritt(nr, body) = block[*Schritt #nr:* #body]

= Montage
#schritt(1)[Gehäuse öffnen.]
#image("bilder/01-gehaeuse.jpg", width: 50%)
#unbekannt
$ a^2 + b^2 = c^2 $
#sch
`;
const URI = 'file:///montage/main.typ';
const lines = DOC.split('\n');
const without = (...needles) => lines.filter((l) => !needles.some((n) => l.includes(n))).join('\n');
const VARIANTS = [
  {name: 'ganzes Dokument', text: DOC, expect: 'failed to load file'},
  {name: 'ohne Foto', text: without('#image'), expect: 'unknown variable'},
  {name: 'ohne Foto und ohne Fehler', text: without('#image', '#unbekannt').replace('\n#sch\n', '\n')},
];
const position = (needle, offset = 0) => {
  const line = lines.findIndex((l) => l.includes(needle));
  return {line, character: lines[line].indexOf(needle) + offset};
};

const browser = await chromium.launch({
  executablePath: process.env.HARNESS_CHROMIUM ?? '/opt/pw-browsers/chromium',
});
let failed = false;
const check = (ok, text) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
  if (!ok) failed = true;
};
try {
  const page = await browser.newPage();
  page.on('console', (m) => m.type() === 'error' && console.log(`[browser] ${m.text()}`));
  page.on('pageerror', (e) => console.log(`[browser] ${e.message}`));
  await page.route(`${ORIGIN}/**`, (route) => {
    const entry = FILES[new URL(route.request().url()).pathname];
    if (!entry) return route.fulfill({status: 404, body: 'not found'});
    return route.fulfill({body: readFileSync(entry[0]), contentType: entry[1]});
  });
  await page.goto(`${ORIGIN}/`);

  const ready = await page.evaluate(() => window.lsp.started);
  check(true, `Server gestartet: ${ready.version.split('\n')[0]}`);
  console.log(
    `     WASM laden ${ready.fetchMs.toFixed(0)} ms, instanziieren ${ready.instantiateMs.toFixed(0)} ms, ` +
      `Server anlegen ${ready.serverMs.toFixed(0)} ms`,
  );

  const result = await page.evaluate(
    async ({doc, uri, completionAt, hoverAt, variants}) => {
      const {lsp} = window;
      const time = async (fn) => {
        const t = performance.now();
        const value = await fn();
        return {value, ms: performance.now() - t};
      };
      const init = await time(() =>
        lsp.request('initialize', {
          processId: null,
          rootUri: 'file:///montage',
          workspaceFolders: [{uri: 'file:///montage', name: 'montage'}],
          capabilities: {
            textDocument: {
              hover: {contentFormat: ['markdown', 'plaintext']},
              completion: {completionItem: {snippetSupport: true}},
              publishDiagnostics: {},
            },
          },
          initializationOptions: {},
        }),
      );
      lsp.notify('initialized', {});
      const textDocument = {uri};
      lsp.notify('textDocument/didOpen', {
        textDocument: {uri, languageId: 'typst', version: 1, text: doc},
      });
      const completion = await time(() =>
        lsp.request('textDocument/completion', {textDocument, position: completionAt}),
      );
      const hover = await time(() =>
        lsp.request('textDocument/hover', {textDocument, position: hoverAt}),
      );
      // Diagnostics arrive as notifications after the analysis compiled; the
      // last one within the waiting time counts.
      const diagnostics = [];
      for (const [index, variant] of variants.entries()) {
        lsp.notifications.length = 0;
        lsp.notify('textDocument/didChange', {
          textDocument: {uri, version: index + 2},
          contentChanges: [{text: variant.text}],
        });
        await new Promise((r) => setTimeout(r, 3000));
        const published = lsp.notifications.filter(
          (n) => n.method === 'textDocument/publishDiagnostics' && n.params.uri === uri,
        );
        diagnostics.push(published.at(-1)?.params.diagnostics ?? null);
      }
      return {init, completion, hover, diagnostics};
    },
    {doc: DOC, uri: URI, completionAt: position('#sch', 4), hoverAt: position('#schritt(1)', 3), variants: VARIANTS},
  );

  const caps = result.init.value?.capabilities ?? {};
  check(Boolean(caps.completionProvider && caps.hoverProvider), `initialize (${result.init.ms.toFixed(0)} ms): ${Object.keys(caps).length} Fähigkeiten`);

  const items = result.completion.value?.items ?? result.completion.value ?? [];
  const labels = items.map((i) => i.label);
  check(labels.includes('schritt'), `completion für "#sch" (${result.completion.ms.toFixed(0)} ms): ${labels.length} Vorschläge, z. B. ${labels.slice(0, 5).join(', ')}`);

  const contents = result.hover.value?.contents;
  const hoverText = typeof contents === 'string' ? contents : (contents?.value ?? JSON.stringify(contents ?? null));
  check(hoverText.includes('schritt'), `hover auf "schritt" (${result.hover.ms.toFixed(0)} ms): ${hoverText.replace(/\s+/g, ' ').slice(0, 120)}`);

  for (const [index, variant] of VARIANTS.entries()) {
    const list = result.diagnostics[index];
    const messages = (list ?? []).map((d) => d.message.split('\n')[0]);
    const ok = variant.expect ? messages.some((m) => m.includes(variant.expect)) : list !== null;
    check(ok, `Diagnosen, ${variant.name}: ${list === null ? 'keine Meldung des Servers' : messages.length}`);
    for (const m of messages) console.log(`     ${m}`);
  }
} catch (error) {
  check(false, String(error?.message ?? error));
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
