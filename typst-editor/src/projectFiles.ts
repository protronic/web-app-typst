/**
 * Files of the OpenCloud space next to the open document: the Typst compiler
 * asks for every file it needs (#import, #include, images, data files)
 * through the access model below. Unknown paths are recorded and answered
 * with "not there"; the editor then loads them from OpenCloud, maps them into
 * the compiler as shadow files and compiles again. Only files the document
 * actually uses are loaded - no folder listing, no project setup.
 *
 * The compiler root is the space root and the document sits at its real space
 * path, so relative (`bilder/logo.png`, `../vorlage.typ`) and space-absolute
 * (`/Vorlagen/brief.typ`) paths work as in a local Typst project.
 */

/**
 * Path of the wrapper that includes the document. It keeps the document at
 * its real space path; fonts are Typst's own defaults (see fonts.ts).
 */
export const WRAPPER_PATH = '/__typst-editor__/main.typ';

/** Files larger than this are not loaded into the browser. */
const MAX_FILE_BYTES = 50 * 1024 * 1024;

/**
 * Subset of typst.ts' WritableAccessModel (not exported as a type). Besides
 * recording it holds the unpacked files of downloaded packages (packages.ts),
 * which the package registry writes with insertFile.
 */
export class RequestRecorder {
  readonly requested = new Set<string>();
  private readonly packageFiles = new Map<string, {data: Uint8Array; mtime: Date}>();

  getMTime(path: string): Date | undefined {
    const file = this.packageFiles.get(path);
    if (file) return file.mtime;
    this.requested.add(path);
    return undefined;
  }

  isFile(): boolean {
    return true;
  }

  getRealPath(path: string): string {
    return path;
  }

  readAll(path: string): Uint8Array | undefined {
    const file = this.packageFiles.get(path);
    if (file) return file.data;
    this.requested.add(path);
    return undefined;
  }

  insertFile(path: string, data: Uint8Array, mtime: Date): void {
    if (!isSpacePath(path)) this.packageFiles.set(path, {data, mtime});
  }

  removeFile(path: string): void {
    this.packageFiles.delete(path);
  }

  /** Unpacked package bytes, without recording a new compiler request. */
  packageFile(path: string): Uint8Array | undefined {
    return this.packageFiles.get(path)?.data;
  }

  /** A snapshot for the language-server bridge (the compiler owns the cache). */
  get packageSnapshot(): {path: string; data: Uint8Array}[] {
    return [...this.packageFiles].map(([path, file]) => ({path, data: file.data}));
  }
}

type ReadFile = (path: string) => Promise<ArrayBuffer>;
type MapShadow = (path: string, content: Uint8Array) => Promise<void>;
type UnmapShadow = (path: string) => Promise<void>;

/** Loaded and missing files of one space; reset when the document changes. */
export class ProjectFiles {
  private readonly loaded = new Map<string, Uint8Array>();
  private readonly missing = new Set<string>();
  private readonly loading = new Map<string, Promise<boolean>>();
  private generation = 0;

  constructor(
    private readonly recorder: RequestRecorder,
    private readonly mapShadow: MapShadow,
    private readonly unmapShadow: UnmapShadow,
  ) {}

  /** Paths loaded from OpenCloud (for tests and the status line). */
  get loadedPaths(): string[] {
    return [...this.loaded.keys()];
  }

  /** Bytes loaded from OpenCloud, shared with the language-server bridge. */
  get snapshot(): {path: string; data: Uint8Array}[] {
    return [...this.loaded].map(([path, data]) => ({path, data}));
  }

  /** The loaded Typst files as text (scanned for package imports). */
  get typstSources(): {path: string; text: string}[] {
    return [...this.loaded]
      .filter(([path]) => path.endsWith('.typ'))
      .map(([path, data]) => ({path, text: new TextDecoder().decode(data)}));
  }

  isMissing(path: string): boolean {
    return this.missing.has(path);
  }

  /**
   * Read through the same cache as the compiler. Concurrent users share one
   * OpenCloud read and one shadow mapping; a missing file stays missing until
   * refresh, just as it does for the compiler.
   */
  async read(path: string, readFile: ReadFile | undefined): Promise<Uint8Array | undefined> {
    if (!isSpacePath(path)) return undefined;
    await this.loadOne(path, readFile);
    return this.loaded.get(path);
  }

  /** Load one path, deduplicated with loadRequested and language-server reads. */
  private loadOne(path: string, readFile: ReadFile | undefined): Promise<boolean> {
    if (this.loaded.has(path) || this.missing.has(path) || !readFile || !isSpacePath(path)) {
      return Promise.resolve(false);
    }
    const running = this.loading.get(path);
    if (running) return running;
    const generation = this.generation;
    const task = Promise.resolve().then(async (): Promise<boolean> => {
      try {
        const buffer = await readFile(path);
        if (buffer.byteLength > MAX_FILE_BYTES) throw new Error('too large');
        if (generation !== this.generation) return false;
        const data = new Uint8Array(buffer);
        await this.mapShadow(path, data);
        if (generation !== this.generation) {
          await this.unmapShadow(path).catch((): void => undefined);
          return false;
        }
        this.loaded.set(path, data);
        this.missing.delete(path);
        return true;
      } catch {
        if (generation === this.generation) this.missing.add(path);
        return false;
      } finally {
        if (generation === this.generation) this.loading.delete(path);
      }
    });
    this.loading.set(path, task);
    return task;
  }

  /**
   * Loads the files the last compile asked for. Returns true when at least
   * one new file arrived (worth compiling again).
   */
  async loadRequested(readFile: ReadFile | undefined, skip: Set<string>): Promise<boolean> {
    const paths = [...this.recorder.requested].filter(
      (path) => isSpacePath(path) && !skip.has(path) && !this.loaded.has(path) && !this.missing.has(path),
    );
    this.recorder.requested.clear();
    if (!paths.length || !readFile) return false;
    const results = await Promise.all(
      paths.map(async (path) => {
        const hadFile = this.loaded.has(path);
        await this.loadOne(path, readFile);
        return !hadFile && this.loaded.has(path);
      }),
    );
    return results.some(Boolean);
  }

  /** Hands over a file the editor just created itself (no re-read needed). */
  async provide(path: string, data: Uint8Array): Promise<void> {
    const generation = this.generation;
    await this.mapShadow(path, data);
    if (generation !== this.generation) {
      await this.unmapShadow(path).catch((): void => undefined);
      return;
    }
    this.loaded.set(path, data);
    this.missing.delete(path);
  }

  /**
   * Drops what is known about the paths (files moved by the editor itself):
   * the next compile asks OpenCloud for them again.
   */
  async forget(paths: string[]): Promise<void> {
    for (const path of paths) {
      this.missing.delete(path);
      if (!this.loaded.delete(path)) continue;
      await this.unmapShadow(path);
    }
  }

  /**
   * Re-reads the loaded files (changed elsewhere in OpenCloud) and retries
   * the missing ones (maybe created meanwhile) - the compiler does not ask
   * again for a path it could not read. Returns true when the next compile
   * can differ.
   */
  async refresh(readFile: ReadFile | undefined): Promise<boolean> {
    if (!readFile) return false;
    const generation = this.generation;
    let changed = false;
    const retry = [...this.missing];
    this.missing.clear();
    await Promise.all(
      retry.map(async (path) => {
        const hadFile = this.loaded.has(path);
        await this.loadOne(path, readFile);
        if (generation === this.generation && !hadFile && this.loaded.has(path)) changed = true;
      }),
    );
    await Promise.all(
      [...this.loaded].filter(([path]) => !retry.includes(path)).map(async ([path, previous]) => {
        if (generation !== this.generation) return;
        try {
          const data = new Uint8Array(await readFile(path));
          if (sameBytes(previous, data) || generation !== this.generation) return;
          await this.mapShadow(path, data);
          if (generation !== this.generation) {
            await this.unmapShadow(path).catch((): void => undefined);
            return;
          }
          this.loaded.set(path, data);
        } catch {
          if (generation !== this.generation) return;
          await this.unmapShadow(path);
          this.loaded.delete(path);
        }
        if (generation === this.generation) changed = true;
      }),
    );
    return generation === this.generation && changed;
  }

  async clear(): Promise<void> {
    this.generation++;
    const paths = [...this.loaded.keys()];
    this.loaded.clear();
    this.missing.clear();
    this.loading.clear();
    this.recorder.requested.clear();
    await Promise.all(paths.map((path) => this.unmapShadow(path)));
  }
}

/** Package files and the editor's own wrapper never come from OpenCloud. */
export function isSpacePath(path: string): boolean {
  return path.startsWith('/') && !path.startsWith('/@') && !path.startsWith('/__typst-editor__/');
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Space path of the open document; a fallback for documents without one. */
export function documentPath(resourcePath: string | undefined): string {
  const path = (resourcePath ?? '').trim();
  if (!path) return '/dokument.typ';
  return path.startsWith('/') ? path : `/${path}`;
}

export function wrapperSource(docPath: string): string {
  const quoted = docPath.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `#include "${quoted}"\n`;
}

/** A compiler diagnostic (typst.ts `diagnostics: 'full'`). */
export type CompilerDiagnostic = {
  package?: string;
  path?: string;
  severity?: string;
  range?: string;
  message?: string;
};

export type DiagnosticPosition = {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
};

/** Parses "line:column-line:column" (zero-based) of a diagnostic. */
export function parseRange(range: string | undefined): DiagnosticPosition | undefined {
  const match = /^(\d+):(\d+)-(\d+):(\d+)$/.exec(range?.trim() ?? '');
  if (!match) return undefined;
  const [startLine, startColumn, endLine, endColumn] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
  ];
  return {startLine, startColumn, endLine, endColumn};
}

/** The diagnostic's file as space path ("" for package files). */
export function diagnosticPath(diagnostic: CompilerDiagnostic): string {
  if (diagnostic.package) return '';
  const path = diagnostic.path ?? '';
  return path.startsWith('/') ? path : `/${path}`;
}

/** Path relative to the document's folder, for messages. */
export function relativeTo(docPath: string, path: string): string {
  const dir = docPath.replace(/[^/]*$/, '');
  return path.startsWith(dir) ? path.slice(dir.length) : path;
}
