import {
  type ApplicationInformation,
  AppWrapperRoute,
  defineWebApplication,
  FilePickerModal,
  ImageDimension,
  useClientService,
  usePreviewService,
  useAuthStore,
  useFolderLink,
  useGetMatchingSpace,
  useModals,
  useRouter,
  useSpacesStore,
  useUserStore,
} from '@opencloud-eu/web-pkg';
import type {Resource} from '@opencloud-eu/web-client';
import {markRaw} from 'vue';
import {useGettext} from 'vue3-gettext';
import App from './App.vue';
import {configureAssistant} from './mistral';
import {configureLanguageServer} from './lsp';
import {ocContext} from './ocContext';
import {configurePackageSource} from './packages';
import {configuredTemplateSpace, findTemplateSpace, routeTemplateSpace} from './templateSpace';
import {makeTypstAdapter} from './yjs';

const appId = 'typst-editor';

export default defineWebApplication({
  setup({applicationConfig}) {
    const {$gettext} = useGettext();
    const routeName = 'typst-editor-file';
    // "Öffnen mit" > "Präsentation vorführen": the same editor on its own route.
    const presentRouteName = 'typst-editor-present';

    // Optional Tinymist completion/hover/signature help. False in apps.yaml
    // disables both the worker and its WASM asset; the default is on.
    configureLanguageServer(applicationConfig?.languageServer);

    // Typst packages: packages.typst.org, or a mirror on the OpenCloud server
    // set in apps.yaml (`typst-editor: config: packageUrl: /typst-packages`).
    // The mirror sits behind the OpenCloud proxy and wants the user's token.
    try {
      const authStore = useAuthStore();
      configurePackageSource(
        typeof applicationConfig?.packageUrl === 'string' ? applicationConfig.packageUrl : undefined,
        () => authStore.accessToken || undefined,
      );
    } catch {
      configurePackageSource(undefined);
    }

    // Assistant: only with the address of the server's Mistral services set in
    // apps.yaml (`typst-editor: config: aiUrl: /llm`). They sit behind the
    // OpenCloud proxy like the package mirror; the token is read for every
    // request, as OpenCloud renews it.
    try {
      const authStore = useAuthStore();
      configureAssistant(
        typeof applicationConfig?.aiUrl === 'string' ? applicationConfig.aiUrl : undefined,
        () => authStore.accessToken || undefined,
      );
    } catch {
      configureAssistant(undefined);
    }

    try {
      // The PDF export writes the compiled document next to the .typ file.
      const clientService = useClientService();
      ocContext.savePdf = async (space, path, content) => {
        await clientService.webdav.putFileContents(space, {path, content, overwrite: true});
      };
    } catch {
      ocContext.savePdf = undefined;
    }

    try {
      // Files referenced by the document (#import, #include, images, data)
      // are read from the same space on demand.
      const clientService = useClientService();
      ocContext.readFile = async (space, path) => {
        const response = await clientService.webdav.getFileContents(
          space,
          {path},
          {responseType: 'arraybuffer', noCache: true},
        );
        return response.body as ArrayBuffer;
      };
    } catch {
      ocContext.readFile = undefined;
    }

    try {
      // Image strip: the folder `bilder/` next to the document is listed,
      // thumbnails come from the preview service, pasted and dropped images
      // are uploaded there.
      const clientService = useClientService();
      const previewService = usePreviewService();
      ocContext.listFolder = async (space, path) => {
        const {children = []} = await clientService.webdav.listFiles(space, {path});
        return children.map((child) => ({
          name: child.name ?? '',
          path: `${path.replace(/\/$/, '')}/${child.name}`,
          size: Number(child.size ?? 0) || 0,
          modified: Date.parse(child.mdate ?? '') || 0,
          isFolder: !!child.isFolder,
          resource: child,
        }));
      };
      ocContext.uploadFile = async (space, path, content) => {
        await clientService.webdav.putFileContents(space, {path, content, overwrite: false});
      };
      ocContext.createFolder = async (space, path) => {
        await clientService.webdav.createFolder(space, {path, fetchFolder: false});
      };
      // Renaming an image of the strip; an existing target is never replaced.
      ocContext.moveFile = async (space, from, to) => {
        await clientService.webdav.moveFiles(space, {path: from}, space, {path: to}, {overwrite: false});
      };
      ocContext.loadThumbnail = (space, entry) =>
        previewService.loadPreview(
          {
            space,
            resource: entry.resource as Resource,
            dimensions: ImageDimension.Thumbnail,
            processor: 'fit',
          },
          true,
          true,
        );
      // The host's event stream reports changes made elsewhere (the phone
      // uploading a photo); any file event refreshes the listing.
      const fileEvents = [
        'postprocessing-finished',
        'file-touched',
        'item-renamed',
        'item-trashed',
        'item-restored',
        'item-moved',
        'folder-created',
      ];
      ocContext.onFilesChanged = (callback) => {
        const listener = (): void => callback();
        const source = clientService.sseAuthenticated;
        for (const type of fileEvents) source.addEventListener(type, listener);
        return () => {
          for (const type of fileEvents) source.removeEventListener(type, listener);
        };
      };
    } catch {
      ocContext.listFolder = undefined;
      ocContext.uploadFile = undefined;
      ocContext.createFolder = undefined;
      ocContext.moveFile = undefined;
      ocContext.loadThumbnail = undefined;
      ocContext.onFilesChanged = undefined;
    }

    try {
      // Wiki navigation: open another .typ file of the same space. The route
      // is built the same way the host builds file routes - via the space's
      // drive alias plus the target's fileId - instead of string surgery on
      // the current URL. A missing target is created empty first, so wiki
      // links to new pages open the editor on a fresh document.
      const clientService = useClientService();
      const router = useRouter();
      ocContext.openTyp = async (space, targetResourcePath) => {
        let fileId: string | undefined;
        try {
          const info = await clientService.webdav.getFileInfo(space, {
            path: targetResourcePath,
          });
          fileId = info.fileId ?? info.id;
        } catch {
          const created = await clientService.webdav.putFileContents(space, {
            path: targetResourcePath,
            content: '',
          });
          fileId = created.fileId ?? created.id;
        }
        const route = router.currentRoute.value;
        // The stale fileId of the current document would send the AppWrapper's
        // replaceInvalidFileRoute back to the old file.
        const query = {...route.query};
        delete query.fileId;
        if (fileId) query.fileId = fileId;
        await router.push({
          name: route.name ?? routeName,
          params: {
            ...route.params,
            driveAliasAndItem: space.getDriveAliasAndItem({
              path: targetResourcePath,
            } as Parameters<typeof space.getDriveAliasAndItem>[0]),
          },
          query,
        });
      };
    } catch {
      ocContext.openTyp = undefined;
    }

    try {
      // Opened to present: the editor shows the document for reading and
      // offers the start (fullscreen needs a click of the user).
      const router = useRouter();
      ocContext.presentRequested = () => router.currentRoute.value.name === presentRouteName;
    } catch {
      ocContext.presentRequested = undefined;
    }

    try {
      // Shared templates: /vorlagen is read from the space named in apps.yaml
      // (`typst-editor: config: templateSpace: Vorlagen`, name or id) or at
      // build time (TYPST_TEMPLATE_SPACE), in every space the user works in.
      // Looked up on every read: the host loads the spaces after this setup.
      const wanted = configuredTemplateSpace(applicationConfig?.templateSpace);
      if (wanted) {
        const spacesStore = useSpacesStore();
        routeTemplateSpace(ocContext, () => findTemplateSpace(spacesStore.spaces, wanted));
      }
    } catch {
      // Without the spaces of the user every space keeps its own /vorlagen.
    }

    try {
      // "Neu aus Vorlage" names the logged-in user as the author.
      const userStore = useUserStore();
      ocContext.userName = () =>
        userStore.user?.displayName || userStore.user?.onPremisesSamAccountName || '';
    } catch {
      ocContext.userName = undefined;
    }

    try {
      // Assistant: a file of OpenCloud as context for a request. This is the
      // host's own file dialog (FilePickerModal, as behind "Öffnen" in the
      // file menu of the editors); the chosen file is read over WebDAV.
      const clientService = useClientService();
      const {dispatchModal} = useModals();
      const {getParentFolderLink} = useFolderLink();
      const {getMatchingSpace} = useGetMatchingSpace();
      ocContext.pickFile = (resource, fileTypes, onPicked, title) => {
        if (!resource) return;
        dispatchModal({
          elementClass: 'file-picker-modal',
          title: title ?? $gettext('Datei für den Assistenten wählen'),
          customComponent: markRaw(FilePickerModal),
          hideActions: true,
          focusTrapInitial: false,
          customComponentAttrs: () => ({
            allowedFileTypes: fileTypes,
            parentFolderLink: getParentFolderLink(resource),
            callbackFn: ({resource: picked}: {resource: Resource}) => {
              onPicked({
                name: picked.name ?? '',
                path: picked.path ?? '',
                size: Number(picked.size ?? 0) || 0,
                spaceId: getMatchingSpace(picked)?.id,
                read: async () => {
                  const space = getMatchingSpace(picked);
                  if (!space) throw new Error('Space nicht gefunden');
                  const response = await clientService.webdav.getFileContents(
                    space,
                    {path: picked.path, fileId: picked.fileId},
                    {responseType: 'arraybuffer', noCache: true},
                  );
                  return response.body as ArrayBuffer;
                },
              });
            },
          }),
        });
      };
    } catch {
      ocContext.pickFile = undefined;
    }

    // Editing together: the AppWrapper runs a Yjs session per file and hands
    // `ydoc` and `awareness` to the editor. Without `yjsServerUrl` in the
    // configuration of the host the session stays local (nobody else joins).
    const yjs = {makeAdapter: makeTypstAdapter};

    const routes = [
      {
        path: '/:driveAliasAndItem(.*)?',
        name: routeName,
        component: AppWrapperRoute(App, {
          applicationId: appId,
          fileContentOptions: {
            responseType: 'text',
          },
          yjs,
        }),
        meta: {
          authContext: 'hybrid',
          title: $gettext('Typst Editor'),
          patchCleanPath: true,
        },
      },
      {
        path: '/present/:driveAliasAndItem(.*)?',
        name: presentRouteName,
        component: AppWrapperRoute(App, {
          applicationId: appId,
          fileContentOptions: {
            responseType: 'text',
          },
          yjs,
        }),
        meta: {
          authContext: 'hybrid',
          title: $gettext('Präsentation vorführen'),
          patchCleanPath: true,
        },
      },
    ];

    const appInfo: ApplicationInformation = {
      id: appId,
      name: $gettext('Typst Editor'),
      icon: 'file-text',
      color: '#239dad',
      defaultExtension: 'typ',
      extensions: [
        {
          extension: 'typ',
          routeName,
          label: () => $gettext('Mit Typst Editor öffnen'),
          hasPriority: true,
          newFileMenu: {
            menuTitle: () => $gettext('Typst-Dokument'),
          },
        },
        {
          extension: 'typ',
          routeName: presentRouteName,
          label: () => $gettext('Präsentation vorführen'),
          icon: 'slideshow-3',
        },
      ],
    };

    return {
      appInfo,
      routes,
    };
  },
});
