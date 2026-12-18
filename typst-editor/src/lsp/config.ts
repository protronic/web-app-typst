// The language server is optional and enabled unless the host explicitly sets
// `typst-editor: config: languageServer: false` in apps.yaml.
let enabled = true;

export function configureLanguageServer(value: unknown): void {
  enabled = value !== false;
}

export function languageServerEnabled(): boolean {
  return enabled;
}

export const LANGUAGE_SERVER_ERROR_MESSAGE =
  'Sprachserver nicht verfügbar: Vervollständigung und Hilfe sind eingeschränkt.';
