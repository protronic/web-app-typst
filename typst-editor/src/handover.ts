/**
 * What "Neu aus Vorlage" hands to the document it creates: the document opens
 * for writing, and a file picked in the dialog goes to the assistant.
 *
 * It is kept here, outside the component, because the editor that creates the
 * document is not the one that shows it: OpenCloud's AppWrapper puts its
 * loading spinner in place of the editor while the next file loads and mounts
 * a new one afterwards (web-pkg 8.3.0). A wrapper that keeps the component
 * swaps resource and content instead. Either way the editor asks here for the
 * handover of the document it shows.
 */
import type {PickedFile} from './ocContext';

export type Handover = {
  /** Space path of the new document. */
  path: string;
  /** A file whose content the assistant is to carry over into the document. */
  file?: PickedFile;
};

let pending: Handover | undefined;

/** Announces the document the editor is about to navigate to. */
export function handOver(handover: Handover): void {
  pending = handover;
}

/** The navigation failed: nothing waits for this document any more. */
export function withdrawHandover(path: string): void {
  if (pending?.path === path) pending = undefined;
}

/** The handover for the document at this path, exactly once. */
export function takeHandover(path: string): Handover | undefined {
  if (pending?.path !== path) return undefined;
  const taken = pending;
  pending = undefined;
  return taken;
}
