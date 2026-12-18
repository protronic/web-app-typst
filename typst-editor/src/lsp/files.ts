import {spacePathFromUri, spacePathToUri} from './uri';
import type {TinymistFileRequest, TinymistFileUpdate, TinymistTransport} from './transport';

export type SharedFile = {path: string; data: Uint8Array};
export type SharedFileReader = (path: string) => Promise<Uint8Array | undefined>;

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Main-thread side of the shared virtual file system. The compiler remains the
 * owner of all reads: this class only snapshots its caches and answers watch
 * requests through the supplied shared reader.
 */
export class LanguageServerFiles {
  private readonly known = new Map<string, Uint8Array>();
  private readonly unsubscribe: () => void;
  private disposed = false;

  constructor(
    private readonly transport: TinymistTransport,
    private readonly readFile: SharedFileReader,
  ) {
    this.unsubscribe = transport.onFileRequest((request) => this.answer(request));
  }

  /** Send only additions, changes and removals since the previous snapshot. */
  sync(files: SharedFile[]): void {
    if (this.disposed) return;
    try {
      const next = new Map<string, Uint8Array>();
      for (const file of files) {
        if (!file.path || !file.data) continue;
        next.set(spacePathToUri(file.path), file.data);
      }
      const updates: TinymistFileUpdate[] = [];
      for (const [uri, data] of next) {
        const previous = this.known.get(uri);
        if (!previous || !sameBytes(previous, data)) updates.push({uri, data});
      }
      const removes = [...this.known.keys()].filter((uri) => !next.has(uri));
      this.known.clear();
      for (const [uri, data] of next) this.known.set(uri, data);
      if (updates.length || removes.length) this.transport.sendFiles(updates, removes);
    } catch {
      // A failure of the optional analysis must not enter the compile path.
    }
  }

  clear(): void {
    this.sync([]);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribe();
    this.known.clear();
  }

  private answer(request: TinymistFileRequest): void {
    void Promise.all(
      request.inserts.map(async (uri): Promise<TinymistFileUpdate> => {
        const path = spacePathFromUri(uri);
        if (!path) return {uri, error: 'URI is outside the shared space'};
        // Tinymist can emit raw spaces/# in a watch URI. Answer with the
        // canonical encoded URI so fsChange decodes to the same real path.
        const canonical = spacePathToUri(path);
        try {
          const data = await this.readFile(path);
          return data ? {uri: canonical, data} : {uri: canonical, error: 'File is not available in the shared cache'};
        } catch (error) {
          return {uri: canonical, error: error instanceof Error ? error.message : String(error)};
        }
      }),
    ).then((files) => {
      if (!this.disposed) this.transport.sendFileResponse(request.id, files);
    });
  }
}
