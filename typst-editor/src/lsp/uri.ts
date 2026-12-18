/** Encode a path without allowing spaces, `#` or `?` to change the URI. */
function encodePath(path: string): string {
  const withLeadingSlash = path.startsWith('/') ? path : `/${path}`;
  return withLeadingSlash
    .split('/')
    .map(encodeURIComponent)
    .join('/')
    // Tinymist's package URLs leave @ unescaped.
    .replace(/%40/g, '@');
}

function decodePath(path: string): string | undefined {
  try {
    return path.split('/').map(decodeURIComponent).join('/');
  } catch {
    return undefined;
  }
}

/**
 * Tinymist treats `file:///` as an unnamed buffer and its WASM file-path
 * conversion does not percent-decode. `untitled:` is the web build's other
 * URL form: it decodes path segments and therefore also carries spaces and #.
 * A fixed virtual root keeps absolute Typst imports rooted at the space.
 */
export const VIRTUAL_ROOT = '/__typst_lsp__';

function fromVirtualPath(path: string | undefined): string | undefined {
  if (!path) return undefined;
  if (path === VIRTUAL_ROOT) return '/';
  if (path.startsWith(`${VIRTUAL_ROOT}/`)) return path.slice(VIRTUAL_ROOT.length) || '/';
  // typst.ts uses /@memory/fetch/packages/... for unpacked packages.
  if (path.startsWith('/@')) return path;
  return undefined;
}

/** URI of a file in the shared virtual space. Package paths stay file URLs. */
export function spacePathToUri(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (normalized.startsWith('/@')) return `file://${encodePath(normalized)}`;
  // path_to_url in the WASM build emits untitled:<path without leading slash>.
  return `untitled:${encodePath(VIRTUAL_ROOT + normalized).slice(1)}`;
}

/** The open document keeps its real space path below the virtual root. */
export function documentUri(path: string): string {
  return spacePathToUri(path || '/dokument.typ');
}

/** The virtual space root, not the OpenCloud URL, is Tinymist's project root. */
export function spaceRootUri(): string {
  return `untitled:${encodePath(VIRTUAL_ROOT).slice(1)}`;
}

/**
 * Map a Tinymist URI back to a compiler path. Undefined means a standard
 * library or another URI outside the shared space; those targets are only
 * reported, never opened as OpenCloud files. The raw parser intentionally
 * keeps literal # and ? in untitled paths: the WASM path_to_url emits them.
 */
export function spacePathFromUri(uri: string): string | undefined {
  if (uri.startsWith('untitled:')) {
    const raw = uri.slice('untitled:'.length);
    return fromVirtualPath(decodePath(raw.startsWith('/') ? raw : `/${raw}`));
  }
  // Do not use URL.pathname here: it would discard a literal # emitted by
  // Tinymist's WASM path_to_url. Canonical URIs from spacePathToUri are encoded.
  const match = /^file:\/\/([^/]*)(\/.*)$/s.exec(uri);
  if (match) return fromVirtualPath(decodePath(match[2]));
  try {
    const url = new URL(uri);
    return url.protocol === 'file:' ? fromVirtualPath(decodePath(url.pathname)) : undefined;
  } catch {
    return undefined;
  }
}

export function isPackagePath(path: string): boolean {
  return path.startsWith('/@');
}

/** Whether two URIs name the same file in the shared space. */
export function sameFileUri(a: string, b: string): boolean {
  const left = spacePathFromUri(a);
  const right = spacePathFromUri(b);
  return left !== undefined && right !== undefined ? left === right : a === b;
}

/** The path typst.ts uses for an unpacked Typst Universe package. */
export function packagePath(namespace: string, name: string, version: string): string {
  return `/@memory/fetch/packages/${namespace}/${name}/${version}`;
}
