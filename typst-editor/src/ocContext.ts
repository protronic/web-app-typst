import type {Resource, SpaceResource} from '@opencloud-eu/web-client';

type SavePdfFn = (space: SpaceResource, path: string, content: ArrayBuffer) => Promise<void>;

/**
 * Bridge to the OpenCloud WebDAV client and router. Filled by index.ts when
 * the extension is registered inside the OpenCloud runtime; stays empty
 * outside of it (the test harness injects a mock). Kept in its own module so
 * App.vue does not need to import @opencloud-eu/web-pkg, which only exists
 * as a shared module inside the OpenCloud host.
 *
 * openTyp navigates to another .typ file of the given space, creating the
 * file empty first when it does not exist yet (wiki "new page" flow).
 */
type OpenTypFn = (space: SpaceResource, targetResourcePath: string) => Promise<void>;
/**
 * readFile loads another file of the space (for #import, #include, images,
 * data files) by its space path; rejects when it does not exist.
 */
type ReadFileFn = (space: SpaceResource, path: string) => Promise<ArrayBuffer>;


/** One entry of a folder listing. */
export type FolderEntry = {
  name: string;
  /** Space path. */
  path: string;
  size: number;
  /** Last modification, milliseconds since the epoch (0 when unknown). */
  modified: number;
  isFolder: boolean;
  /** The host's resource object, needed for the preview service. */
  resource?: unknown;
};
/** listFolder lists the direct children of a folder; rejects when it does not exist. */
type ListFolderFn = (space: SpaceResource, path: string) => Promise<FolderEntry[]>;
/** uploadFile writes a new file; rejects when the path exists already. */
type UploadFileFn = (space: SpaceResource, path: string, content: ArrayBuffer) => Promise<void>;
/** moveFile moves (renames) a file inside the space; rejects when the target exists already. */
type MoveFileFn = (space: SpaceResource, from: string, to: string) => Promise<void>;
type CreateFolderFn = (space: SpaceResource, path: string) => Promise<void>;
/**
 * loadThumbnail asks OpenCloud's preview service for a small rendition of a
 * listed file and resolves to an image URL (undefined: no preview).
 */
type LoadThumbnailFn = (space: SpaceResource, entry: FolderEntry) => Promise<string | undefined>;
/**
 * onFilesChanged subscribes to OpenCloud's change notifications (server-sent
 * events: uploads, renames, deletions) and returns the unsubscribe function.
 */
type OnFilesChangedFn = (callback: () => void) => () => void;
/** userName is the display name of the logged-in user ("" when unknown). */
type UserNameFn = () => string;
/**
 * A file chosen in OpenCloud's file dialog; `read` loads its content. `path`
 * is the path inside its space, `spaceId` names that space (undefined when
 * the host does not tell: the space of the document then).
 */
export type PickedFile = {
  name: string;
  path: string;
  size: number;
  spaceId?: string;
  read: () => Promise<ArrayBuffer>;
};
/**
 * pickFile opens OpenCloud's own file dialog (the one behind "Öffnen" in the
 * file menu of an editor) in the folder of the open document. `onPicked` is
 * called with the chosen file; closing the dialog calls nothing. `title`
 * replaces the default heading of the dialog.
 */
type PickFileFn = (
  resource: Resource | undefined,
  fileTypes: string[],
  onPicked: (file: PickedFile) => void,
  title?: string,
) => void;

/**
 * templateSpace is the space the shared templates come from (see
 * templateSpace.ts); undefined when none is set or the user cannot see it.
 */
type TemplateSpaceFn = () => SpaceResource | undefined;
/**
 * presentRequested: the document was opened with "Präsentation vorführen"
 * (its own route), so the editor offers to start the presentation.
 */
type PresentRequestedFn = () => boolean;

export const ocContext: {
  savePdf?: SavePdfFn;
  openTyp?: OpenTypFn;
  readFile?: ReadFileFn;
  listFolder?: ListFolderFn;
  uploadFile?: UploadFileFn;
  createFolder?: CreateFolderFn;
  moveFile?: MoveFileFn;
  loadThumbnail?: LoadThumbnailFn;
  onFilesChanged?: OnFilesChangedFn;
  userName?: UserNameFn;
  pickFile?: PickFileFn;
  templateSpace?: TemplateSpaceFn;
  presentRequested?: PresentRequestedFn;
} = {};
