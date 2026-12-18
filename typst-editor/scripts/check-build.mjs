import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const licensePath = fileURLToPath(new URL('../dist/web/THIRD-PARTY-LICENSES.txt', import.meta.url));
let text;
try {
  text = readFileSync(licensePath, 'utf8');
} catch (error) {
  console.error(`[check-build] Cannot read ${licensePath}. Run pnpm run build first.`);
  console.error(`[check-build] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

// yjs is provided by the host and not bundled, so it is not expected here.
const required = [
  ['Tinymist', /Tinymist/],
  ['typst.ts', /typst\.ts/],
  ['Libertinus Serif', /Libertinus Serif/],
  ['New Computer Modern', /New Computer Modern/],
  ['DejaVu', /DejaVu/],
  ['npm package @codemirror/state', /^Package: @codemirror\/state$/m],
  ['npm package y-codemirror.next', /^Package: y-codemirror\.next$/m],
  ['Apache License 2.0 text', /Apache License\s+Version 2\.0, January 2004/i],
  ['SIL Open Font License 1.1 text', /SIL OPEN FONT LICENSE Version 1\.1 - 26 February 2007/i],
  ['GUST Font License text', /GUST Font License/i],
  ['LPPL 1.3c text', /LPPL Version 1\.3c/],
];
const missing = required.filter(([, pattern]) => !pattern.test(text)).map(([name]) => name);
if (missing.length) {
  console.error(`[check-build] ${licensePath} is missing required entries:`);
  for (const name of missing) console.error(`[check-build] - ${name}`);
  process.exit(1);
}

const components = text.match(/^Package: /gm)?.length ?? 0;
console.log(
  `[check-build] OK: ${licensePath} (${Buffer.byteLength(text)} bytes, ${components} component entries)`,
);
