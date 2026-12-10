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
// Videos for presentations (#video of the presentation template). Typst
// shows their poster image `<name>-vorschau.jpg`; the presentation plays them.
const VIDEO = /\.(mp4|m4v|webm)$/i;
const POSTER_SUFFIX = '-vorschau';

const VIDEO_MIME_EXTENSIONS: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/x-m4v': 'm4v',
  'video/webm': 'webm',
};

/** Long side of a poster image taken from a video, in pixels. */
const POSTER_SIDE = 1280;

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
  /** Typst reads the format (a video: the presentation plays it). */
  supported: boolean;
  /** A video; `poster` is its poster image in the same folder, if there is one. */
  video: boolean;
  poster?: FolderEntry;
  entry: FolderEntry;
};

/** Space path of the image folder of a document. */
export function imageFolderPath(docPath: string): string {
  return docPath.replace(/[^/]*$/, '') + IMAGE_FOLDER;
}

export function isUnsupportedImage(name: string): boolean {
  return UNSUPPORTED_IMAGE.test(name);
}

export function isVideoName(name: string): boolean {
  return VIDEO.test(name);
}

/** Poster image of a video: `ablauf.mp4` -> `ablauf-vorschau.jpg`. */
export function posterName(name: string): string {
  return `${stem(name)}${POSTER_SUFFIX}.jpg`;
}

/** File extension for a dropped or picked video; undefined for anything else. */
export function videoExtension(file: {name: string; type: string}): string | undefined {
  const fromName = VIDEO.exec(file.name)?.[1]?.toLowerCase();
  return VIDEO_MIME_EXTENSIONS[file.type] ?? fromName;
}

/** MIME type of a video file, for playing it from a Blob. */
export function videoMediaType(name: string): string {
  const extension = VIDEO.exec(name)?.[1]?.toLowerCase();
  return extension === 'webm' ? 'video/webm' : 'video/mp4';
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
 * The images and videos of the folder listing, newest first. Scaled-down
 * copies are hidden behind their original and poster images behind their
 * video, which then count as used with them.
 */
export function stripImages(entries: FolderEntry[], source: string): StripImage[] {
  const used = usedImageNames(source);
  const files = entries.filter(
    (entry) =>
      !entry.isFolder &&
      (TYPST_IMAGE.test(entry.name) || UNSUPPORTED_IMAGE.test(entry.name) || VIDEO.test(entry.name)),
  );
  const originals = new Set(files.filter((entry) => !VIDEO.test(entry.name)).map((entry) => smallCopyName(entry.name)));
  const posters = new Map(
    files.filter((entry) => VIDEO.test(entry.name)).map((entry) => [posterName(entry.name), entry.name]),
  );
  const byName = new Map(files.map((entry) => [entry.name, entry]));
  return files
    .filter((entry) => !(stem(entry.name).endsWith(SMALL_COPY_SUFFIX) && originals.has(entry.name)))
    .filter((entry) => !posters.has(entry.name))
    .map((entry) => {
      const video = VIDEO.test(entry.name);
      const poster = video ? byName.get(posterName(entry.name)) : undefined;
      return {
        name: entry.name,
        path: entry.path,
        size: entry.size,
        modified: entry.modified,
        used: video
          ? used.has(entry.name)
          : used.has(entry.name) || used.has(smallCopyName(entry.name)),
        supported: video || TYPST_IMAGE.test(entry.name),
        video,
        ...(poster ? {poster} : {}),
        entry,
      };
    })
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

/** A file name without its extension, without characters that break paths or Typst strings. */
function safeStem(base: string): string {
  return base.replace(/[\\/"#<>:|?*\s]+/g, '-').replace(/^[-.]+|-+$/g, '');
}

/** Keeps a dropped file's name, without characters that break paths or Typst strings. */
export function safeFileName(name: string, extension: string): string {
  return `${safeStem(stem(name)) || 'bild'}.${extension}`;
}

/**
 * Name of an image after renaming it: the wanted name cleaned like an upload,
 * with the extension of the old name ("" when nothing usable is left).
 */
export function renamedImageName(oldName: string, wanted: string): string {
  const extension = /\.[^.]*$/.exec(oldName)?.[0] ?? '';
  let base = wanted.trim();
  // The dialog asks for the name without extension; a typed one is dropped.
  if (extension && base.toLowerCase().endsWith(extension.toLowerCase())) {
    base = base.slice(0, -extension.length);
  }
  const clean = safeStem(base);
  return clean ? `${clean}${extension}` : '';
}

export type FileMove = {from: string; to: string};

/**
 * The files to move when an image of `bilder/` gets a new name: the image and
 * its scaled-down copy, when there is one. Undefined when a name is taken
 * already (or the image would hide as the small copy of another one).
 */
export function imageRenameMoves(oldName: string, newName: string, names: Set<string>): FileMove[] | undefined {
  const moves = [{from: oldName, to: newName}];
  if (VIDEO.test(oldName)) {
    // A video takes its poster image along.
    const poster = posterName(oldName);
    if (names.has(poster)) moves.push({from: poster, to: posterName(newName)});
    if (moves.some((move) => move.from === move.to || names.has(move.to))) return undefined;
    return moves;
  }
  const small = smallCopyName(oldName);
  if (small !== oldName && names.has(small)) moves.push({from: small, to: smallCopyName(newName)});
  if (moves.some((move) => move.from === move.to || names.has(move.to))) return undefined;
  for (const name of names) {
    if (name !== oldName && smallCopyName(name) === newName) return undefined;
  }
  return moves;
}

/**
 * The edits that point the references `"bilder/<from>"` of the source to the
 * new names, in document order.
 */
export function renameImageReferences(
  source: string,
  moves: FileMove[],
): {from: number; to: number; insert: string}[] {
  const targets = new Map(moves.map((move) => [move.from, move.to]));
  const pattern = new RegExp(`"(?:\\./)?${IMAGE_FOLDER}/([^"/]+)"`, 'g');
  const changes: {from: number; to: number; insert: string}[] = [];
  for (const match of source.matchAll(pattern)) {
    const insert = targets.get(match[1]!);
    if (insert === undefined) continue;
    const to = match.index + match[0].length - 1;
    changes.push({from: to - match[1]!.length, to, insert});
  }
  return changes;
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

/** Source text for an image of `bilder/`; `selectFrom/selectTo` mark the title to overwrite. */
export function imageSnippet(
  name: string,
  asStep: boolean,
): {text: string; selectFrom: number; selectTo: number} {
  const path = `${IMAGE_FOLDER}/${name}`.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  if (!asStep) {
    const text = `#image("${path}")`;
    return {text, selectFrom: text.length, selectTo: text.length};
  }
  const head = `#schritt(bild: image("${path}"))[`;
  const title = 'Titel';
  return {
    text: `${head}${title}][Text]`,
    selectFrom: head.length,
    selectTo: head.length + title.length,
  };
}

/**
 * Source text for a video of `bilder/` in a presentation: a slide of its own
 * (`asSlide`, the title is selected) or the video alone. `poster` is the
 * name of its poster image, when there is one.
 */
export function videoSnippet(
  name: string,
  poster: string | undefined,
  asSlide: boolean,
): {text: string; selectFrom: number; selectTo: number} {
  const quoted = (file: string) => `"${`${IMAGE_FOLDER}/${file}`.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const preview = poster ? `, vorschau: image(${quoted(poster)})` : '';
  if (!asSlide) {
    const text = `#video(${quoted(name)}${preview})`;
    return {text, selectFrom: text.length, selectTo: text.length};
  }
  const head = `#videofolie(${quoted(name)}${preview})[`;
  const title = 'Folientitel';
  return {text: `${head}${title}]`, selectFrom: head.length, selectTo: head.length + title.length};
}

/**
 * A poster image for a video: the frame at one second (or a third of a
 * shorter video), as JPEG of at most POSTER_SIDE pixels on its long side.
 * Fails when the browser cannot decode the video.
 */
export async function videoPoster(data: Blob): Promise<ArrayBuffer> {
  const url = URL.createObjectURL(data);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const event = (name: string) =>
    new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Video lässt sich nicht lesen')), 20000);
      video.addEventListener(name, () => {
        window.clearTimeout(timer);
        resolve();
      }, {once: true});
      video.addEventListener('error', () => {
        window.clearTimeout(timer);
        reject(new Error('Video lässt sich im Browser nicht abspielen'));
      }, {once: true});
    });
  try {
    const loaded = event('loadeddata');
    video.src = url;
    await loaded;
    const at = Number.isFinite(video.duration) ? Math.min(1, video.duration / 3) : 0;
    if (at > 0) {
      const seeked = event('seeked');
      video.currentTime = at;
      await seeked;
    }
    if (!video.videoWidth || !video.videoHeight) throw new Error('Video ohne Bild');
    const scale = Math.min(1, POSTER_SIDE / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas not available');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) throw new Error('JPEG encoding failed');
    return await blob.arrayBuffer();
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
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
