/**
 * Packages from Typst Universe (`#import "@preview/name:version"`).
 *
 * The compiler resolves a package synchronously while it compiles, and it
 * remembers for good when a package was not there. typst.ts' own loader
 * therefore downloads with a synchronous XMLHttpRequest, which freezes the
 * page. Here the packages are loaded before the compile instead: the editor
 * scans the sources for package imports (and the downloaded packages for
 * theirs), fetches the archives asynchronously and only then compiles; the
 * compiler's synchronous request is answered from memory.
 *
 * Archives are kept in the browser's Cache Storage, so a package is
 * downloaded once per browser, not once per opening.
 *
 * Source: packages.typst.org directly (needs an entry in the CSP), or a
 * mirror on the OpenCloud server, set with the app option `packageUrl`
 * (apps.yaml), e.g. `/typst-packages`. A mirror on the same origin needs no
 * CSP entry and gets the user's access token, as the OpenCloud proxy only
 * lets logged-in users through.
 *
 * Limit: an import whose name is computed in the document is not seen by the
 * scan and fails with the compiler's "package not found".
 */

/** typst.ts' PackageSpec. */
export type PackageSpec = {namespace: string; name: string; version: string};

/** Default source; it needs an entry in the CSP (connect-src). */
export const PACKAGE_HOST = 'https://packages.typst.org';

type PackageSourceConfig = {
  /** Base URL; `<base>/preview/<name>-<version>.tar.gz` is fetched. */
  base: string;
  /** Access token for a mirror on the OpenCloud origin. */
  accessToken?: () => string | undefined;
};

let source: PackageSourceConfig = {base: PACKAGE_HOST};

/**
 * Sets where packages come from (app option `packageUrl`). An empty value
 * keeps packages.typst.org.
 */
export function configurePackageSource(base: string | undefined, accessToken?: () => string | undefined): void {
  const trimmed = (base ?? '').trim().replace(/\/+$/, '');
  source = trimmed ? {base: trimmed, accessToken} : {base: PACKAGE_HOST};
}

/** The configured source as shown in messages. */
function sourceName(): string {
  return source.base === PACKAGE_HOST ? PACKAGE_HOST : `Der Paket-Spiegel (${source.base})`;
}

/** Same origin as the page: the request may carry the user's token. */
function isSameOrigin(url: string): boolean {
  try {
    return new URL(url, location.href).origin === location.origin;
  } catch {
    return false;
  }
}

const CACHE_NAME = 'typst-editor-packages-v1';

/** Archives larger than this are not loaded into the browser. */
const MAX_PACKAGE_BYTES = 50 * 1024 * 1024;

export type PackageSource = {path: string; text: string};

/** A package one of the given sources imports and that could not be loaded. */
export type PackageProblem = {path: string; range: string; message: string};

/**
 * `key` is `<name>-<version>`; the download URL is built from it when the
 * archive is loaded, so a change of the source needs no new scan.
 */
type PackageImport = {name: string; key: string; index: number; length: number};

export class PackageStore {
  /** Keyed by `<name>-<version>`, like everything below. */
  private readonly archives = new Map<string, Uint8Array>();
  /** Package -> packages its Typst files import. */
  private readonly dependencies = new Map<string, PackageImport[]>();
  /** Package -> why the download failed. */
  private readonly failed = new Map<string, string>();
  private readonly loading = new Map<string, Promise<void>>();

  /**
   * The synchronous fetcher for `TypstSnippet.fetchPackageBy`. It looks the
   * archive up by the package, not by the URL typst.ts suggests, which always
   * points to packages.typst.org.
   */
  readonly pull = (spec: PackageSpec): Uint8Array | undefined =>
    spec.namespace === 'preview' ? this.archives.get(`${spec.name}-${spec.version}`) : undefined;

  /**
   * Loads every package the sources import, with the packages those need.
   * Returns the imports that cannot be satisfied; the compiler must not see
   * them, or it would not ask again once the package can be loaded.
   */
  async ensure(sources: PackageSource[]): Promise<PackageProblem[]> {
    const visited = new Set<string>();
    const visit = async (item: PackageImport): Promise<void> => {
      if (visited.has(item.key)) return;
      visited.add(item.key);
      await this.load(item.key);
      await Promise.all((this.dependencies.get(item.key) ?? []).map(visit));
    };
    const imports = sources.map((source) => ({source, found: findImports(source.text)}));
    await Promise.all(imports.flatMap(({found}) => found.map(visit)));
    return imports.flatMap(({source, found}) =>
      found
        .filter((item) => this.failed.has(item.key))
        .map((item) => ({
          path: source.path,
          range: rangeOf(source.text, item.index, item.length),
          message: failureMessage(item.name, this.failed.get(item.key)!),
        })),
    );
  }

  /**
   * A clearer message for the compiler's "package not found": a package of
   * a package that failed to download, or a namespace other than @preview.
   */
  explain(message: string): string | undefined {
    const name = /package not found \(searched for (@[^)]+)\)/.exec(message)?.[1];
    if (!name) return undefined;
    if (!name.startsWith('@preview/')) {
      return `Paket ${name} kann nicht geladen werden: Der Editor lädt nur Pakete aus Typst Universe (@preview).`;
    }
    const reason = this.failed.get(name.slice('@preview/'.length).replace(':', '-'));
    return reason ? failureMessage(name, reason) : undefined;
  }

  /** Forgets failed downloads; returns true when there were any to retry. */
  retry(): boolean {
    const any = this.failed.size > 0;
    this.failed.clear();
    return any;
  }

  private load(key: string): Promise<void> {
    if (this.archives.has(key) || this.failed.has(key)) return Promise.resolve();
    let running = this.loading.get(key);
    if (!running) {
      running = (async () => {
        try {
          const archive = await download(archiveUrl(key));
          this.dependencies.set(key, await importsOfArchive(archive));
          this.archives.set(key, archive);
        } catch (err) {
          this.failed.set(key, (err as Error).message);
        } finally {
          this.loading.delete(key);
        }
      })();
      this.loading.set(key, running);
    }
    return running;
  }
}

function archiveUrl(key: string): string {
  return `${source.base}/preview/${key}.tar.gz`;
}

function failureMessage(name: string, reason: string): string {
  return `Paket ${name} konnte nicht geladen werden: ${reason}`;
}

/** `import "@preview/name:1.2.3"` outside of line comments. */
function findImports(text: string): PackageImport[] {
  const found: PackageImport[] = [];
  const pattern = /\b(?:import|include)\s+("@preview\/([\w-]+):(\d+\.\d+\.\d+)")/g;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const lineStart = text.lastIndexOf('\n', match.index) + 1;
    if (text.slice(lineStart, match.index).includes('//')) continue;
    found.push({
      name: `@preview/${match[2]}:${match[3]}`,
      key: `${match[2]}-${match[3]}`,
      index: match.index + match[0].length - match[1]!.length,
      length: match[1]!.length,
    });
  }
  return found;
}

/** "line:column-line:column" (zero-based) like a compiler diagnostic. */
function rangeOf(text: string, index: number, length: number): string {
  const before = text.slice(0, index).split('\n');
  const line = before.length - 1;
  const column = before[line]!.length;
  return `${line}:${column}-${line}:${column + length}`;
}

async function download(url: string): Promise<Uint8Array> {
  // Cache Storage needs a secure context; without it every opening downloads.
  const cache =
    typeof caches === 'undefined' ? undefined : await caches.open(CACHE_NAME).catch((): undefined => undefined);
  const cached = await cache?.match(url).catch((): undefined => undefined);
  if (cached) return new Uint8Array(await cached.arrayBuffer());

  const headers: Record<string, string> = {};
  const token = isSameOrigin(url) ? source.accessToken?.() : undefined;
  if (token) headers.Authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(url, {credentials: 'omit', referrerPolicy: 'no-referrer', headers});
  } catch {
    // fetch does not tell a missing network from a CSP or CORS block.
    throw new Error(
      source.base === PACKAGE_HOST
        ? `${PACKAGE_HOST} ist nicht erreichbar (keine Netzverbindung, oder der Abruf ist auf diesem Server nicht freigegeben).`
        : `${sourceName()} ist nicht erreichbar.`,
    );
  }
  if (response.status === 404) {
    throw new Error('Paket oder Version gibt es in Typst Universe nicht (Name und Version prüfen).');
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(`${sourceName()} lehnt den Abruf ab (Status ${response.status}, Anmeldung abgelaufen?).`);
  }
  if (response.status === 502 || response.status === 504) {
    throw new Error(`${sourceName()} erreicht Typst Universe nicht (Status ${response.status}).`);
  }
  if (!response.ok) throw new Error(`Der Paketserver antwortet mit Status ${response.status}.`);
  const data = new Uint8Array(await response.arrayBuffer());
  if (data.byteLength > MAX_PACKAGE_BYTES) throw new Error('Das Paket ist zu groß.');
  await cache
    ?.put(url, new Response(data, {headers: {'Content-Type': 'application/gzip'}}))
    .catch((): undefined => undefined);
  return data;
}

/**
 * Package imports of the Typst files in a .tar.gz archive. Reads just enough
 * of the tar format to tell the files apart; the compiler unpacks the archive
 * itself. Without DecompressionStream (old browsers) nothing is found and
 * packages of packages are not loaded.
 */
async function importsOfArchive(archive: Uint8Array): Promise<PackageImport[]> {
  let tar: Uint8Array;
  try {
    const stream = new Blob([archive as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
    tar = new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return [];
  }
  const latin1 = new TextDecoder('latin1');
  const found = new Map<string, PackageImport>();
  let longName = false;
  for (let offset = 0; offset + 512 <= tar.length; ) {
    const header = tar.subarray(offset, offset + 512);
    const name = latin1.decode(header.subarray(0, 100)).replace(/\0.*$/, '');
    if (!name) break;
    const size = parseInt(latin1.decode(header.subarray(124, 136)), 8) || 0;
    const type = String.fromCharCode(header[156]!);
    // After a long-name record (GNU "L", pax "x") the real name is unknown.
    if ((type === '0' || type === '\0') && (longName || name.endsWith('.typ'))) {
      const text = new TextDecoder().decode(tar.subarray(offset + 512, offset + 512 + size));
      for (const item of findImports(text)) found.set(item.key, item);
    }
    longName = type === 'L' || type === 'x';
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return [...found.values()];
}
