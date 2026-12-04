/**
 * Shared templates from a space of their own. Without it every space carries
 * its own copy of the templates and house fonts under /vorlagen (template.ts,
 * fonts.ts). With a template space set, that folder is read from there first,
 * whatever space the document lies in: one place for logo, colours and fonts,
 * and all documents follow.
 *
 * The space is named by the app option `templateSpace` in apps.yaml
 * (`typst-editor: config: templateSpace: Vorlagen`, a start parameter) or,
 * when that is missing, by TYPST_TEMPLATE_SPACE at build time. Both take the
 * name or the id of a project space.
 *
 * The paths stay the same: `/vorlagen/arbeitsanweisung.typ` of a document is
 * `/vorlagen/arbeitsanweisung.typ` of the template space. What is not there
 * comes from the space of the document as before, and so does everything
 * when the user cannot see the template space (not a member, public link).
 */
import type {SpaceResource} from '@opencloud-eu/web-client';
import type {ocContext} from './ocContext';

/** The folder that is shared; the same path in every space. */
export const TEMPLATE_ROOT = '/vorlagen';

export function isTemplatePath(path: string): boolean {
  return path === TEMPLATE_ROOT || path.startsWith(`${TEMPLATE_ROOT}/`);
}

/** Name or id of the template space: the app option, else the build default ("" for none). */
export function configuredTemplateSpace(option: unknown): string {
  const fromConfig = typeof option === 'string' ? option.trim() : '';
  return fromConfig || __TEMPLATE_SPACE__.trim();
}

type SpaceLike = {id: string | number; name?: string; driveType?: string; disabled?: boolean};

/**
 * The project space with this id or, failing that, this name. Names are not
 * unique in OpenCloud: the first space of that name wins, the id is exact.
 */
export function findTemplateSpace<S extends SpaceLike>(spaces: S[], wanted: string): S | undefined {
  if (!wanted) return undefined;
  const usable = spaces.filter((space) => space.driveType === 'project' && !space.disabled);
  return usable.find((space) => String(space.id) === wanted) ?? usable.find((space) => space.name === wanted);
}

/**
 * Routes the reads below /vorlagen through the template space. Writes are not
 * routed: a template the editor has to create (none found anywhere) lands in
 * the space of the document, as without a template space.
 */
export function routeTemplateSpace(
  context: typeof ocContext,
  resolve: () => SpaceResource | undefined,
): void {
  const {readFile, listFolder} = context;
  context.templateSpace = resolve;
  const sharedFor = (space: SpaceResource, path: string): SpaceResource | undefined => {
    const shared = isTemplatePath(path) ? resolve() : undefined;
    return shared && shared.id !== space.id ? shared : undefined;
  };
  if (readFile) {
    context.readFile = async (space, path) => {
      const shared = sharedFor(space, path);
      if (shared) {
        try {
          return await readFile(shared, path);
        } catch {
          // Not in the template space: the document's own space may have it.
        }
      }
      return readFile(space, path);
    };
  }
  if (listFolder) {
    // The font folder: the files of the template space plus those only the
    // document's space has (readFile above resolves them the same way).
    context.listFolder = async (space, path) => {
      const shared = sharedFor(space, path);
      if (!shared) return listFolder(space, path);
      const [common, own] = await Promise.allSettled([listFolder(shared, path), listFolder(space, path)]);
      if (common.status === 'rejected') {
        if (own.status === 'rejected') throw own.reason;
        return own.value;
      }
      const names = new Set(common.value.map((entry) => entry.name));
      const extra = own.status === 'fulfilled' ? own.value.filter((entry) => !names.has(entry.name)) : [];
      return [...common.value, ...extra];
    };
  }
}
