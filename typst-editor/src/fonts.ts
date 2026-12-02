/**
 * Fonts of the compiler. The fonts the Typst CLI embeds are bundled, so a
 * document looks the same here: the three defaults (text, code, math) load
 * with the compiler, every other family only when a document asks for it.
 * A family that is not bundled is looked up in a fixed folder of the space
 * (house fonts), by file name.
 *
 * "Asks for it" is the compiler's warning `unknown font family: …`: the
 * editor adds the fonts and compiles again, like for other files of the
 * space (see projectFiles.ts).
 */
import type {FolderEntry} from './ocContext';
import type {CompilerDiagnostic} from './projectFiles';
import libertinus from '@expo-google-fonts/libertinus-serif/400Regular/LibertinusSerif_400Regular.ttf?url';
import libertinusItalic from '@expo-google-fonts/libertinus-serif/400Regular_Italic/LibertinusSerif_400Regular_Italic.ttf?url';
import libertinusSemiBold from '@expo-google-fonts/libertinus-serif/600SemiBold/LibertinusSerif_600SemiBold.ttf?url';
import libertinusSemiBoldItalic from '@expo-google-fonts/libertinus-serif/600SemiBold_Italic/LibertinusSerif_600SemiBold_Italic.ttf?url';
import libertinusBold from '@expo-google-fonts/libertinus-serif/700Bold/LibertinusSerif_700Bold.ttf?url';
import libertinusBoldItalic from '@expo-google-fonts/libertinus-serif/700Bold_Italic/LibertinusSerif_700Bold_Italic.ttf?url';
import mono from 'dejavu-fonts-ttf/ttf/DejaVuSansMono.ttf?url';
import monoBold from 'dejavu-fonts-ttf/ttf/DejaVuSansMono-Bold.ttf?url';
import monoOblique from 'dejavu-fonts-ttf/ttf/DejaVuSansMono-Oblique.ttf?url';
import monoBoldOblique from 'dejavu-fonts-ttf/ttf/DejaVuSansMono-BoldOblique.ttf?url';
import newCmMath from './fonts/NewCMMath-Regular.otf?url';
import newCm from './fonts/NewCM10-Regular.otf?url';
import newCmBold from './fonts/NewCM10-Bold.otf?url';
import newCmItalic from './fonts/NewCM10-Italic.otf?url';
import newCmBoldItalic from './fonts/NewCM10-BoldItalic.otf?url';
import sans from 'dejavu-fonts-ttf/ttf/DejaVuSans.ttf?url';
import sansBold from 'dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf?url';
import sansOblique from 'dejavu-fonts-ttf/ttf/DejaVuSans-Oblique.ttf?url';
import sansBoldOblique from 'dejavu-fonts-ttf/ttf/DejaVuSans-BoldOblique.ttf?url';
import serif from 'dejavu-fonts-ttf/ttf/DejaVuSerif.ttf?url';
import serifBold from 'dejavu-fonts-ttf/ttf/DejaVuSerif-Bold.ttf?url';
import serifItalic from 'dejavu-fonts-ttf/ttf/DejaVuSerif-Italic.ttf?url';
import serifBoldItalic from 'dejavu-fonts-ttf/ttf/DejaVuSerif-BoldItalic.ttf?url';
import dejavuMath from 'dejavu-fonts-ttf/ttf/DejaVuMathTeXGyre.ttf?url';

/**
 * Typst's defaults for text, code and math. A missing default does not
 * produce a warning, so these load with the compiler.
 */
export const STARTUP_FONTS = [
  libertinus,
  libertinusItalic,
  libertinusSemiBold,
  libertinusSemiBoldItalic,
  libertinusBold,
  libertinusBoldItalic,
  mono,
  monoBold,
  monoOblique,
  monoBoldOblique,
  newCmMath,
];

/** Bundled families that load on demand, by lower-case family name. */
const ON_DEMAND_FONTS: Record<string, string[]> = {
  'new computer modern': [newCm, newCmBold, newCmItalic, newCmBoldItalic],
  'dejavu sans': [sans, sansBold, sansOblique, sansBoldOblique],
  'dejavu serif': [serif, serifBold, serifItalic, serifBoldItalic],
  'dejavu math tex gyre': [dejavuMath],
};

/** Folder of the space with the house fonts (TTF, OTF). */
export const SPACE_FONT_FOLDER = '/vorlagen/schriften';

/** Font files larger than this are not loaded into the browser. */
const MAX_FONT_BYTES = 30 * 1024 * 1024;

/** Lower-case families the compiler did not find (its warnings). */
export function unknownFontFamilies(diagnostics: CompilerDiagnostic[]): string[] {
  const families = diagnostics.flatMap((diagnostic) => {
    const family = /^unknown font family: (.+)$/.exec(diagnostic.message ?? '')?.[1];
    return family ? [family.trim().toLowerCase()] : [];
  });
  return [...new Set(families)];
}

/** "Fira Sans" and "FiraSans-Bold.ttf" compare by "firasans". */
function fontKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export type SpaceFontAccess = {
  /** Identifies the space; its fonts are dropped when another one opens. */
  key: string;
  listFolder: (path: string) => Promise<FolderEntry[]>;
  readFile: (path: string) => Promise<ArrayBuffer>;
};

/**
 * The fonts added after the start. One instance belongs to one compiler:
 * the compiler takes a complete font set, so every addition hands over all
 * fonts again (startup fonts included, from the browser cache).
 */
export class FontLibrary {
  private readonly bundled = new Map<string, Uint8Array[]>();
  private readonly fromSpace = new Map<string, Uint8Array>();
  private readonly tried = new Set<string>();
  private startup: Uint8Array[] | undefined;
  private spaceKey = '';

  constructor(private readonly apply: (fonts: Uint8Array[]) => Promise<void>) {}

  /** Space paths of the loaded house fonts (for tests). */
  get spacePaths(): string[] {
    return [...this.fromSpace.keys()];
  }

  /** Lets the next compile look again for families that were not found. */
  retry(): void {
    this.tried.clear();
  }

  /**
   * Adds the given families: bundled ones from the app, all others from the
   * font folder of the space. Returns true when the compiler got new fonts
   * (worth compiling again).
   */
  async provide(families: string[], space: SpaceFontAccess | undefined): Promise<boolean> {
    let changed = false;
    if (space && space.key !== this.spaceKey) {
      // The compiler outlives the editor: no fonts of another space.
      changed = this.fromSpace.size > 0;
      this.fromSpace.clear();
      this.tried.clear();
      this.spaceKey = space.key;
    }
    const wanted = families.filter((family) => !this.tried.has(family));
    for (const family of wanted) this.tried.add(family);
    const foreign: string[] = [];
    for (const family of wanted) {
      const urls = ON_DEMAND_FONTS[family];
      if (!urls) {
        foreign.push(family);
      } else if (!this.bundled.has(family)) {
        this.bundled.set(family, await Promise.all(urls.map(fetchFont)));
        changed = true;
      }
    }
    if (foreign.length && space && (await this.loadFromSpace(foreign, space))) changed = true;
    if (changed) {
      this.startup ??= await Promise.all(STARTUP_FONTS.map(fetchFont));
      await this.apply([...this.startup, ...[...this.bundled.values()].flat(), ...this.fromSpace.values()]);
    }
    return changed;
  }

  /**
   * Loads the files named like a wanted family ("Fira Sans" -> FiraSans-Bold.ttf).
   * Other files stay where they are: documents often list fonts that exist
   * nowhere (fallback lists), and that must not pull in the whole folder.
   */
  private async loadFromSpace(families: string[], space: SpaceFontAccess): Promise<boolean> {
    let entries: FolderEntry[];
    try {
      entries = await space.listFolder(SPACE_FONT_FOLDER);
    } catch {
      return false; // no font folder in this space
    }
    const keys = families.map(fontKey);
    const wanted = entries.filter(
      (entry) =>
        !entry.isFolder &&
        /\.(ttf|otf)$/i.test(entry.name) &&
        entry.size <= MAX_FONT_BYTES &&
        keys.some((key) => fontKey(entry.name).startsWith(key)),
    );
    const results = await Promise.all(
      wanted
        .filter((file) => !this.fromSpace.has(file.path))
        .map(async (file) => {
          try {
            this.fromSpace.set(file.path, new Uint8Array(await space.readFile(file.path)));
            return true;
          } catch {
            return false;
          }
        }),
    );
    return results.some(Boolean);
  }
}

async function fetchFont(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return new Uint8Array(await response.arrayBuffer());
}
