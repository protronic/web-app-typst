/** Encode a space path without allowing spaces, `#` or `?` to change the URI. */
function encodePath(path: string): string {
  const withLeadingSlash = path.startsWith('/') ? path : `/${path}`;
  return withLeadingSlash.split('/').map(encodeURIComponent).join('/');
}

/** The open document keeps its real space path for later neighbouring files. */
export function documentUri(path: string): string {
  return `file://${encodePath(path || '/dokument.typ')}`;
}

/** The space root, not the OpenCloud URL, is Tinymist's project root. */
export function spaceRootUri(): string {
  return 'file:///';
}
