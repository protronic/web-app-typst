/**
 * Photos and screenshots of a document live in the folder `bilder/` next to
 * it (see examples/README.md). Helpers for the image strip of the editor:
 * which files of that folder are shown, how new files are named, what gets
 * inserted into the source and how large photos are scaled down.
 */
import type {FolderEntry} from './ocContext';

/** Fixed folder name, relative to the document. */
export const IMAGE_FOLDER = 'bilder';

/** Long side of the scaled-down copy of a large photo, in pixels. */
export const SMALL_COPY_SIDE = 2000;

/** Only JPEG photos above this size are worth a scaled-down copy. */
const SMALL_COPY_MIN_BYTES = 1024 * 1024;

const SMALL_COPY_SUFFIX = '-klein';

// Formats the Typst compiler reads (PDF images are left out on purpose).
const TYPST_IMAGE = /\.(png|jpe?g|gif|svg|webp)$/i;
// iPhone default format: shown in the strip, but Typst cannot read it.
const UNSUPPORTED_IMAGE = /\.(heic|heif)$/i;

const MIME_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/webp': 'webp',
};

export type StripImage = {
  name: string;
  /** Space path of the file. */
  path: string;
  size: number;
  modified: number;
  /** Referenced by the document (directly or through its small copy). */
  used: boolean;
  /** Typst reads the format. */
  supported: boolean;
  entry: FolderEntry;
};

/** Space path of the image folder of a document. */
export function imageFolderPath(docPath: string): string {
  return docPath.replace(/[^/]*$/, '') + IMAGE_FOLDER;
}

export function isUnsupportedImage(name: string): boolean {
  return UNSUPPORTED_IMAGE.test(name);
}

function stem(name: string): string {
  return name.replace(/\.[^.]*$/, '');
}

/** Name of the scaled-down copy of a photo: `foto.jpg` -> `foto-klein.jpg`. */
export function smallCopyName(name: string): string {
  return `${stem(name)}${SMALL_COPY_SUFFIX}.jpg`;
}

export function needsSmallCopy(name: string, size: number): boolean {
  return /\.jpe?g$/i.test(name) && size > SMALL_COPY_MIN_BYTES && !stem(name).endsWith(SMALL_COPY_SUFFIX);
}

/** File names of `bilder/` the source refers to. */
export function usedImageNames(source: string): Set<string> {
  const names = new Set<string>();
  const pattern = new RegExp(`"(?:\\./)?${IMAGE_FOLDER}/([^"/]+)"`, 'g');
  for (const match of source.matchAll(pattern)) names.add(match[1]!);
  return names;
}

/**
 * The images of the folder listing, newest first. Scaled-down copies are
 * hidden behind their original, which then counts as used with them.
 */
export function stripImages(entries: FolderEntry[], source: string): StripImage[] {
  const used = usedImageNames(source);
  const files = entries.filter(
    (entry) => !entry.isFolder && (TYPST_IMAGE.test(entry.name) || UNSUPPORTED_IMAGE.test(entry.name)),
  );
  const originals = new Set(files.map((entry) => smallCopyName(entry.name)));
  return files
    .filter((entry) => !(stem(entry.name).endsWith(SMALL_COPY_SUFFIX) && originals.has(entry.name)))
    .map((entry) => ({
      name: entry.name,
      path: entry.path,
      size: entry.size,
      modified: entry.modified,
      used: used.has(entry.name) || used.has(smallCopyName(entry.name)),
      supported: TYPST_IMAGE.test(entry.name),
      entry,
    }))
    .sort((a, b) => b.modified - a.modified || a.name.localeCompare(b.name));
}

/** File extension for a pasted or dropped image; undefined when Typst cannot read it. */
export function imageExtension(file: {name: string; type: string}): string | undefined {
  const fromName = TYPST_IMAGE.exec(file.name)?.[1]?.toLowerCase();
  return MIME_EXTENSIONS[file.type] ?? fromName;
}

/** `bildschirmfoto-2026-12-01-0941.png` */
export function screenshotName(date: Date, extension: string): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return `bildschirmfoto-${day}-${two(date.getHours())}${two(date.getMinutes())}.${extension}`;
}

/** Keeps a dropped file's name, without characters that break paths or Typst strings. */
export function safeFileName(name: string, extension: string): string {
  const base = stem(name)
    .replace(/[\\/"#<>:|?*\s]+/g, '-')
    .replace(/^[-.]+|-+$/g, '');
  return `${base || 'bild'}.${extension}`;
}

/** Appends -2, -3, … until the name is free. */
export function uniqueName(name: string, taken: Set<string>): string {
  if (!taken.has(name)) return name;
  const extension = /\.[^.]*$/.exec(name)?.[0] ?? '';
  for (let counter = 2; ; counter++) {
    const candidate = `${stem(name)}-${counter}${extension}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** The document uses the work instruction template (`schritt` with photo). */
export function usesStepTemplate(source: string): boolean {
  return /#import\s+"[^"]*arbeitsanweisung\.typ"/.test(source) || /^\s*#schritt\(/m.test(source);
}

/** Path of an image of `bilder/` as it goes into a Typst string. */
function imagePath(name: string): string {
  return `${IMAGE_FOLDER}/${name}`.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Snippet around a title placeholder; `selectFrom/selectTo` mark the title to overwrite. */
function titledSnippet(head: string): {text: string; selectFrom: number; selectTo: number} {
  const title = 'Titel';
  return {
    text: `${head}${title}][Text]`,
    selectFrom: head.length,
    selectTo: head.length + title.length,
  };
}

/** Source text for an image of `bilder/`; `selectFrom/selectTo` mark the title to overwrite. */
export function imageSnippet(
  name: string,
  asStep: boolean,
): {text: string; selectFrom: number; selectTo: number} {
  const path = imagePath(name);
  if (!asStep) {
    const text = `#image("${path}")`;
    return {text, selectFrom: text.length, selectTo: text.length};
  }
  return titledSnippet(`#schritt(bild: image("${path}"))[`);
}

/** Source text for an image as slide with text on the left and the photo on the right. */
export function slideImageSnippet(name: string): {text: string; selectFrom: number; selectTo: number} {
  return titledSnippet(`#foto-folie(bild: image("${imagePath(name)}"))[`);
}

/**
 * Scales an image down to `maxSide` on its long side and returns it as JPEG;
 * undefined when it is small enough already. The browser applies the EXIF
 * orientation while decoding, so the copy is upright without metadata.
 */
export async function downscaleImage(
  data: ArrayBuffer,
  maxSide: number,
): Promise<ArrayBuffer | undefined> {
  const bitmap = await createImageBitmap(new Blob([data]));
  try {
    const scale = maxSide / Math.max(bitmap.width, bitmap.height);
    if (scale >= 1) return undefined;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas not available');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85),
    );
    if (!blob) throw new Error('JPEG encoding failed');
    return await blob.arrayBuffer();
  } finally {
    bitmap.close();
  }
}
