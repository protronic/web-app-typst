/**
 * Package dist/web as dist/typst-editor-<version>.zip using only Node.js.
 * Run through `pnpm run release:zip`, which builds dist/web first.
 * dist/web must contain manifest.json and THIRD-PARTY-LICENSES.txt.
 *
 * Existing awesome-apps archives contain one top-level app directory. This
 * matches OpenCloud's installation model: after extraction, the app directory
 * is copied into the apps path and manifest.json sits at that directory's root.
 * The written central directory is read back to verify the archive contents.
 */

import {createHash} from 'node:crypto';
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  readdirSync,
  readSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import * as zlib from 'node:zlib';

const appName = 'typst-editor';
const appDir = fileURLToPath(new URL('../', import.meta.url));
const webDir = join(appDir, 'dist', 'web');
const manifestPath = join(webDir, 'manifest.json');
const licensesPath = join(webDir, 'THIRD-PARTY-LICENSES.txt');
const packageJson = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8'));
const version = packageJson.version;
const archivePath = join(appDir, 'dist', `${appName}-${version}.zip`);
const archivedManifest = `${appName}/manifest.json`;
const archivedLicenses = `${appName}/THIRD-PARTY-LICENSES.txt`;

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const UTF8_FLAG = 0x0800;
const VERSION_MADE_BY_UNIX = (3 << 8) | 20;
const FILE_ATTRIBUTES = (0o100644 * 0x10000) >>> 0;
const DIRECTORY_ATTRIBUTES = ((0o40755 * 0x10000) | 0x10) >>> 0;
const ZIP32_LIMIT = 0x1_0000_0000;
const MAX_UINT16 = 0xffff;
const MAX_ENTRIES = MAX_UINT16;

if (!version || typeof version !== 'string') {
  throw new Error('package.json does not contain a valid version.');
}
if (!existsSync(manifestPath)) {
  throw new Error(`Build output is incomplete: ${manifestPath} is missing.`);
}
if (!existsSync(licensesPath) || !statSync(licensesPath).isFile()) {
  throw new Error(`Build output is incomplete: ${licensesPath} is missing.`);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
if (typeof manifest.entrypoint !== 'string' || !manifest.entrypoint) {
  throw new Error(`${manifestPath} does not contain a valid entrypoint.`);
}
const archivedEntrypoint = `${appName}/${manifest.entrypoint}`;

let crcTable;

function crc32(data) {
  // zlib.crc32 is only available in newer Node 20 releases.
  if (typeof zlib.crc32 === 'function') {
    return zlib.crc32(data) >>> 0;
  }

  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let value = n;
      for (let bit = 0; bit < 8; bit++) {
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      }
      crcTable[n] = value >>> 0;
    }
  }

  let value = 0xffffffff;
  for (const byte of data) {
    value = (crcTable[(value ^ byte) & 0xff] ^ (value >>> 8)) >>> 0;
  }
  return (value ^ 0xffffffff) >>> 0;
}

function assertZip32Value(value, description) {
  if (value >= ZIP32_LIMIT) {
    throw new Error(`${description} reaches or exceeds 4 GiB; ZIP64 is not supported.`);
  }
}

function dosTimestamp(date) {
  // DOS timestamps have no timezone and conventionally use local time.
  const year = date.getFullYear();
  if (year < 1980) {
    return {time: 0, date: (1 << 5) | 1};
  }
  if (year > 2107) {
    return {
      time: (23 << 11) | (59 << 5) | 29,
      date: ((2107 - 1980) << 9) | (12 << 5) | 31,
    };
  }
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function createEntry(name, path, directory, stats) {
  const nameBytes = Buffer.from(name, 'utf8');
  if (nameBytes.length > MAX_UINT16) {
    throw new Error(`Archive entry name exceeds 65535 UTF-8 bytes: ${name}`);
  }
  if (!directory) {
    assertZip32Value(stats.size, `File ${path}`);
  }
  return {name, nameBytes, path, directory, mtime: stats.mtime};
}

function collectEntries(directory, relativeDirectory = '') {
  const entries = [];
  for (const child of readdirSync(directory, {withFileTypes: true})) {
    const relativePath = relativeDirectory ? `${relativeDirectory}/${child.name}` : child.name;
    const path = join(directory, child.name);
    if (child.isDirectory()) {
      entries.push(createEntry(`${appName}/${relativePath}/`, path, true, statSync(path)));
      for (const entry of collectEntries(path, relativePath)) {
        entries.push(entry);
      }
    } else if (child.isFile()) {
      entries.push(createEntry(`${appName}/${relativePath}`, path, false, statSync(path)));
    } else {
      throw new Error(`Cannot archive unsupported file type: ${path}`);
    }
  }
  return entries;
}

function writeAll(fd, buffer) {
  let offset = 0;
  while (offset < buffer.length) {
    const written = writeSync(fd, buffer, offset, buffer.length - offset);
    if (written === 0) {
      throw new Error('Could not write the ZIP archive.');
    }
    offset += written;
  }
}

function readAll(fd, buffer, position) {
  let offset = 0;
  while (offset < buffer.length) {
    const read = readSync(fd, buffer, offset, buffer.length - offset, position + offset);
    if (read === 0) {
      throw new Error('Unexpected end of the ZIP archive.');
    }
    offset += read;
  }
}

function writeArchive(entries, path) {
  const fd = openSync(path, 'w');
  const centralEntries = [];
  let archiveOffset = 0;

  try {
    for (const entry of entries) {
      assertZip32Value(archiveOffset, `Local header offset for ${entry.name}`);
      const data = entry.directory ? Buffer.alloc(0) : readFileSync(entry.path);
      if (!entry.directory) {
        assertZip32Value(data.length, `File ${entry.path}`);
      }

      const deflated = data.length === 0 ? data : zlib.deflateRawSync(data, {level: 9});
      const method = deflated.length < data.length ? 8 : 0;
      const payload = method === 8 ? deflated : data;
      const checksum = crc32(data);
      const timestamp = dosTimestamp(entry.mtime);
      const localSize = 30 + entry.nameBytes.length + payload.length;
      assertZip32Value(archiveOffset + localSize, `Archive data after ${entry.name}`);

      const header = Buffer.alloc(30);
      header.writeUInt32LE(LOCAL_HEADER_SIGNATURE, 0);
      header.writeUInt16LE(method === 8 ? 20 : 10, 4);
      header.writeUInt16LE(UTF8_FLAG, 6);
      header.writeUInt16LE(method, 8);
      header.writeUInt16LE(timestamp.time, 10);
      header.writeUInt16LE(timestamp.date, 12);
      header.writeUInt32LE(checksum, 14);
      header.writeUInt32LE(payload.length, 18);
      header.writeUInt32LE(data.length, 22);
      header.writeUInt16LE(entry.nameBytes.length, 26);
      header.writeUInt16LE(0, 28);

      writeAll(fd, header);
      writeAll(fd, entry.nameBytes);
      writeAll(fd, payload);

      centralEntries.push({
        ...entry,
        method,
        crc: checksum,
        compressedSize: payload.length,
        size: data.length,
        offset: archiveOffset,
        ...timestamp,
      });
      archiveOffset += localSize;
    }

    const centralOffset = archiveOffset;
    const centralSize = centralEntries.reduce((size, entry) => size + 46 + entry.nameBytes.length, 0);
    assertZip32Value(centralOffset, 'Central directory offset');
    assertZip32Value(centralSize, 'Central directory size');
    assertZip32Value(centralOffset + centralSize + 22, 'Archive size');

    for (const entry of centralEntries) {
      const header = Buffer.alloc(46);
      header.writeUInt32LE(CENTRAL_HEADER_SIGNATURE, 0);
      header.writeUInt16LE(VERSION_MADE_BY_UNIX, 4);
      header.writeUInt16LE(entry.method === 8 ? 20 : 10, 6);
      header.writeUInt16LE(UTF8_FLAG, 8);
      header.writeUInt16LE(entry.method, 10);
      header.writeUInt16LE(entry.time, 12);
      header.writeUInt16LE(entry.date, 14);
      header.writeUInt32LE(entry.crc, 16);
      header.writeUInt32LE(entry.compressedSize, 20);
      header.writeUInt32LE(entry.size, 24);
      header.writeUInt16LE(entry.nameBytes.length, 28);
      header.writeUInt16LE(0, 30);
      header.writeUInt16LE(0, 32);
      header.writeUInt16LE(0, 34);
      header.writeUInt16LE(0, 36);
      header.writeUInt32LE(entry.directory ? DIRECTORY_ATTRIBUTES : FILE_ATTRIBUTES, 38);
      header.writeUInt32LE(entry.offset, 42);
      writeAll(fd, header);
      writeAll(fd, entry.nameBytes);
    }

    const end = Buffer.alloc(22);
    end.writeUInt32LE(END_SIGNATURE, 0);
    end.writeUInt16LE(0, 4);
    end.writeUInt16LE(0, 6);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(centralOffset, 16);
    end.writeUInt16LE(0, 20);
    writeAll(fd, end);
  } finally {
    closeSync(fd);
  }
}

function invalidArchive(path) {
  return new Error(`Archive verification failed: invalid ZIP structure in ${path}.`);
}

function readCentralDirectory(path) {
  const {size} = statSync(path);
  if (size < 22) {
    throw invalidArchive(path);
  }

  const fd = openSync(path, 'r');
  try {
    const endOffset = size - 22;
    const end = Buffer.alloc(22);
    readAll(fd, end, endOffset);
    const entryCount = end.readUInt16LE(10);
    if (
      end.readUInt32LE(0) !== END_SIGNATURE ||
      end.readUInt16LE(4) !== 0 ||
      end.readUInt16LE(6) !== 0 ||
      end.readUInt16LE(8) !== entryCount ||
      end.readUInt16LE(20) !== 0
    ) {
      throw invalidArchive(path);
    }

    const centralSize = end.readUInt32LE(12);
    const centralOffset = end.readUInt32LE(16);
    if (centralOffset + centralSize !== endOffset) {
      throw invalidArchive(path);
    }
    const central = Buffer.alloc(centralSize);
    readAll(fd, central, centralOffset);

    const names = [];
    let offset = 0;
    while (offset < central.length) {
      if (offset + 46 > central.length || central.readUInt32LE(offset) !== CENTRAL_HEADER_SIGNATURE) {
        throw invalidArchive(path);
      }
      const nameLength = central.readUInt16LE(offset + 28);
      const extraLength = central.readUInt16LE(offset + 30);
      const commentLength = central.readUInt16LE(offset + 32);
      const recordLength = 46 + nameLength + extraLength + commentLength;
      if (offset + recordLength > central.length || !(central.readUInt16LE(offset + 8) & UTF8_FLAG)) {
        throw invalidArchive(path);
      }
      names.push(central.toString('utf8', offset + 46, offset + 46 + nameLength));
      offset += recordLength;
    }
    if (names.length !== entryCount) {
      throw invalidArchive(path);
    }
    return names;
  } finally {
    closeSync(fd);
  }
}

const entries = collectEntries(webDir);
entries.push(createEntry(`${appName}/`, webDir, true, statSync(webDir)));
entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
if (entries.length > MAX_ENTRIES) {
  throw new Error(
    `Archive would contain ${entries.length} entries; ZIP without ZIP64 supports at most 65535 entries.`,
  );
}

// All input checks happen before deleting a previous archive.
rmSync(archivePath, {force: true});
try {
  writeArchive(entries, archivePath);
} catch (error) {
  rmSync(archivePath, {force: true});
  throw error;
}

// Read the central directory back instead of assuming the paths are correct.
const archivedEntries = readCentralDirectory(archivePath);
for (const entry of archivedEntries) {
  if (!entry.startsWith(`${appName}/`)) {
    throw new Error(`Archive verification failed: ${entry} is outside ${appName}/ in ${archivePath}.`);
  }
}
for (const required of [archivedManifest, archivedEntrypoint, archivedLicenses]) {
  if (!archivedEntries.includes(required)) {
    throw new Error(`Archive verification failed: ${required} is missing from ${archivePath}.`);
  }
}

const {size} = statSync(archivePath);
const sha256 = createHash('sha256').update(readFileSync(archivePath)).digest('hex');
console.log(`Archive: ${archivePath}`);
console.log(`Size: ${size} bytes (${(size / 1024 / 1024).toFixed(2)} MiB)`);
console.log(`SHA-256: ${sha256}`);
console.log(`Verified: ${archivedManifest}, ${archivedEntrypoint} and ${archivedLicenses}`);
