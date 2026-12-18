/**
 * Package dist/web as dist/typst-editor-<version>.zip.
 * Run through `pnpm run release:zip`, which builds dist/web first.
 *
 * Existing awesome-apps archives contain one top-level app directory. This
 * matches OpenCloud's installation model: after extraction, the app directory
 * is copied into the apps path and manifest.json sits at that directory's root.
 */

import {createHash} from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const appName = 'typst-editor';
const appDir = fileURLToPath(new URL('../', import.meta.url));
const webDir = join(appDir, 'dist', 'web');
const manifestPath = join(webDir, 'manifest.json');
const packageJson = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8'));
const version = packageJson.version;
const archivePath = join(appDir, 'dist', `${appName}-${version}.zip`);
const archivedManifest = `${appName}/manifest.json`;

if (!version || typeof version !== 'string') {
  throw new Error('package.json does not contain a valid version.');
}
if (!existsSync(manifestPath)) {
  throw new Error(`Build output is incomplete: ${manifestPath} is missing.`);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
if (typeof manifest.entrypoint !== 'string' || !manifest.entrypoint) {
  throw new Error(`${manifestPath} does not contain a valid entrypoint.`);
}
const archivedEntrypoint = `${appName}/${manifest.entrypoint}`;

function runZip(args, options = {}) {
  const result = spawnSync('zip', args, {
    encoding: 'utf8',
    ...options,
  });
  if (result.error?.code === 'ENOENT') {
    throw new Error('The system program "zip" is required. Install zip and run `pnpm run release:zip` again.');
  }
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const details = (result.stderr || result.stdout || '').trim();
    throw new Error(`zip ${args.join(' ')} failed${details ? `:\n${details}` : '.'}`);
  }
  return result;
}

// Check before deleting a previous archive so a missing tool is reported early.
runZip(['-v'], {stdio: 'ignore'});
rmSync(archivePath, {force: true});

const stagingDir = mkdtempSync(join(tmpdir(), `${appName}-release-`));
try {
  cpSync(webDir, join(stagingDir, appName), {recursive: true});
  runZip(['-q', '-r', archivePath, appName], {cwd: stagingDir});
} finally {
  rmSync(stagingDir, {recursive: true, force: true});
}

// Read the central directory back instead of assuming the paths are correct.
const listing = runZip(['-sf', archivePath]).stdout;
const entries = listing
  .split('\n')
  .filter((line) => line.startsWith('  '))
  .map((line) => line.slice(2));
for (const required of [archivedManifest, archivedEntrypoint]) {
  if (!entries.includes(required)) {
    throw new Error(`Archive verification failed: ${required} is missing from ${archivePath}.`);
  }
}

const {size} = statSync(archivePath);
const sha256 = createHash('sha256').update(readFileSync(archivePath)).digest('hex');
console.log(`Archive: ${archivePath}`);
console.log(`Size: ${size} bytes (${(size / 1024 / 1024).toFixed(2)} MiB)`);
console.log(`SHA-256: ${sha256}`);
console.log(`Verified: ${archivedManifest} and ${archivedEntrypoint}`);
