import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {basename, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Plugin} from 'vite';

const PROJECT_ROOT = fileURLToPath(new URL('.', import.meta.url));
const LICENSE_ROOT = join(PROJECT_ROOT, 'licenses');
const OUTPUT_NAME = 'THIRD-PARTY-LICENSES.txt';
const LICENSE_FILE = /^(?:LICENSE|LICENCE|COPYING|NOTICE)(?:$|[._-])/i;

type PackageOverride = {
  label?: string;
  version?: string;
  license?: string;
  source?: string;
  additionalSources?: string[];
  licenseFiles?: string[];
  notes?: string[];
};

type LicenseText = {name: string; text: string};
type Component = {
  name: string;
  npmName?: string;
  version: string;
  license: string;
  sources: string[];
  notes: string[];
  texts: LicenseText[];
};

/** Licenses that are absent from an npm tarball, plus display clarifications. */
const PACKAGE_OVERRIDES: Record<string, PackageOverride> = {
  'tinymist-web': {
    label: 'Tinymist',
    version: '0.14.20',
    source: 'https://github.com/Myriad-Dreamin/tinymist/tree/v0.14.20',
    licenseFiles: ['tinymist-Apache-2.0.txt'],
    notes: ['License text retrieved from the Tinymist v0.14.20 tag; see licenses/SOURCES.txt.'],
  },
  '@myriaddreamin/typst-ts-web-compiler': {
    label: 'typst.ts',
    version: '0.7.0',
    licenseFiles: ['typst.ts-Apache-2.0.txt'],
    notes: ['License text retrieved from the typst.ts v0.7.0 tag; see licenses/SOURCES.txt.'],
  },
  '@myriaddreamin/typst-ts-renderer': {
    label: 'typst.ts',
    version: '0.7.0',
    licenseFiles: ['typst.ts-Apache-2.0.txt'],
    notes: ['License text retrieved from the typst.ts v0.7.0 tag; see licenses/SOURCES.txt.'],
  },
  '@expo-google-fonts/libertinus-serif': {
    label: 'Libertinus Serif',
    version: '0.4.0',
    additionalSources: ['https://github.com/googlefonts/libertinus'],
    notes: [
      'LICENSE covers the Expo npm wrapper (MIT); LICENSE_FONT covers the Libertinus Serif font software (OFL-1.1).',
      'Both files are reproduced below so the wrapper and font notices remain distinct.',
      'Font metadata.json identifies Google Fonts v1, lastModified 2025-07-30; version 0.4.0 above is the npm wrapper version.',
    ],
  },
  'dejavu-fonts-ttf': {
    label: 'DejaVu',
    version: '2.37.3',
    license: 'LicenseRef-DejaVu',
    additionalSources: ['https://github.com/dejavu-fonts/dejavu-fonts'],
    notes: [
      'LicenseRef-DejaVu covers the complete LICENSE text, including Bitstream-Vera, Arev, TeX Gyre and AMSfont notices.',
      'README.md identifies the font release as DejaVu 2.37; version 2.37.3 above is the npm package version.',
    ],
  },
};

type ManualComponent = Omit<Component, 'texts'> & {licenseFiles: string[]};

const TYPST: ManualComponent = {
  name: 'Typst (Rust crates linked into the typst.ts and Tinymist WASM binaries)',
  version: '0.14.2',
  license: 'Apache-2.0',
  sources: [
    'https://github.com/typst/typst/tree/v0.14.2',
    'https://github.com/Myriad-Dreamin/typst/tree/951788cc614cd805d5d786e17bbf93796df73d10 (typst.ts build revision)',
    'https://github.com/Myriad-Dreamin/typst/tree/28af048d65cbb7a5fc78f3ca1a20c9e885384a62 (Tinymist build revision)',
  ],
  notes: [
    'Versions and build revisions were verified in the v0.7.0 typst.ts and v0.14.20 Tinymist Cargo.lock files.',
    'LICENSE and NOTICE are byte-identical at all three listed revisions. The NOTICE is reproduced in full.',
  ],
  licenseFiles: ['typst-Apache-2.0.txt', 'typst-NOTICE.txt'],
};

const TYPST_ASSETS: ManualComponent = {
  name: 'typst-assets (assets linked into the typst.ts and Tinymist WASM binaries)',
  version: '0.14.2',
  license: 'Apache-2.0',
  sources: ['https://github.com/typst/typst-assets/tree/v0.14.2'],
  notes: [
    'The complete NOTICE is included conservatively for its font, ICC/ICU and other asset notices.',
    'Link-time retention of each optional asset and a complete crate-level SBOM were not analyzed; see licenses/SOURCES.txt.',
  ],
  licenseFiles: ['typst-assets-Apache-2.0.txt', 'typst-assets-NOTICE.txt'],
};

const NEW_COMPUTER_MODERN: ManualComponent = {
  name: 'New Computer Modern',
  version: '7.0.4',
  license: 'LicenseRef-GUST-Font-License',
  sources: [
    'https://github.com/typst/typst-assets/tree/v0.14.2/files/fonts',
    'https://www.gust.org.pl/fonts/licenses/GUST-FONT-LICENSE.txt',
    'https://www.latex-project.org/lppl/lppl-1-3c.txt',
  ],
  notes: [
    'Local NewCM10-*.otf and NewCMMath-Regular.otf files, copied unchanged from typst-assets v0.14.2.',
    'The typst-assets v0.14.2 NOTICE assigns GUST Font License 1.0 to NewCM*.otf; GUST incorporates LPPL-1.3c.',
    'SPDX has no GUST Font License ID, so LicenseRef-GUST-Font-License is used. See licenses/SOURCES.txt.',
  ],
  licenseFiles: ['NewCM-GUST-FONT-LICENSE.txt', 'NewCM-LPPL-1.3c.txt'],
};

export type ThirdPartyLicensesOptions = {
  /** Shared with the worker plugin so separately bundled workers are included. */
  moduleIds?: Set<string>;
  /** Only the main-build instance emits the final asset. */
  emit?: boolean;
};

/**
 * Collect packages from rendered chunks and emitted assets, then write their
 * notices. Rolldown's OutputChunk.modules contains only modules in the output;
 * OutputAsset.originalFileNames retains the source paths of ?url and CSS assets.
 */
export function thirdPartyLicenses(options: ThirdPartyLicensesOptions = {}): Plugin {
  const moduleIds = options.moduleIds ?? new Set<string>();
  const emit = options.emit ?? true;
  let watch = false;

  return {
    name: emit ? 'third-party-licenses' : 'third-party-licenses-worker',
    apply: 'build',
    configResolved(config) {
      watch = Boolean(config.build.watch);
    },
    buildStart() {
      // A production build is a fresh inventory. In watch mode, retain worker
      // entries whose cached worker bundle does not run its plugins again.
      if (emit && !watch) moduleIds.clear();
    },
    generateBundle(_outputOptions, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type === 'chunk') {
          for (const id of Object.keys(output.modules ?? {})) moduleIds.add(id);
          continue;
        }

        moduleIds.add(`asset:${output.fileName}`);
        const asset = output as typeof output & {
          originalFileNames?: string[];
          originalFileName?: string | null;
        };
        const originals =
          asset.originalFileNames ?? (asset.originalFileName ? [asset.originalFileName] : []);
        for (const id of originals) moduleIds.add(id);
      }

      if (!emit) return;
      const components = collectComponents([...moduleIds]);
      this.emitFile({type: 'asset', fileName: OUTPUT_NAME, source: render(components)});
    },
  };
}

function collectComponents(moduleIds: string[]): Component[] {
  const packages = new Map<string, Component>();
  const problems: string[] = [];

  for (const id of moduleIds) {
    const path = cleanModuleId(id);
    if (!/(?:^|\/)node_modules\//.test(path)) continue;
    // Module Federation generates these wrappers for host-provided shares;
    // __mf__virtual is not an upstream package and has no license of its own.
    if (path.includes('/node_modules/__mf__virtual/')) continue;

    const packageDir = findPackageDir(path);
    if (!packageDir) {
      problems.push(`Cannot find package.json above bundled module ${id}`);
      continue;
    }

    try {
      const component = readPackage(packageDir);
      packages.set(`${component.npmName}@${component.version}`, component);
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }

  if (problems.length) {
    throw new Error(
      `Third-party license generation failed:\n${[...new Set(problems)].map((p) => `- ${p}`).join('\n')}\n` +
        'Add the exact upstream license text under licenses/ and map the package in PACKAGE_OVERRIDES.',
    );
  }

  const components = [...packages.values()].sort((a, b) =>
    `${a.npmName ?? a.name}@${a.version}`.localeCompare(`${b.npmName ?? b.name}@${b.version}`),
  );
  const names = new Set(components.flatMap((component) => (component.npmName ? [component.npmName] : [])));
  const hasTypst = [
    'tinymist-web',
    '@myriaddreamin/typst.ts',
    '@myriaddreamin/typst-ts-web-compiler',
    '@myriaddreamin/typst-ts-renderer',
  ].some((name) => names.has(name));
  const hasTypstAssets =
    names.has('tinymist-web') || names.has('@myriaddreamin/typst-ts-web-compiler');
  const hasNewComputerModern = moduleIds.some((id) => /NewCM(?:10|Math)/.test(id));

  if (hasTypst) components.push(manualComponent(TYPST));
  if (hasTypstAssets) components.push(manualComponent(TYPST_ASSETS));
  if (hasNewComputerModern) components.push(manualComponent(NEW_COMPUTER_MODERN));
  return components;
}

function readPackage(packageDir: string): Component {
  const manifestPath = join(packageDir, 'package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    name?: string;
    version?: string;
    license?: unknown;
    repository?: unknown;
    homepage?: string;
  };
  if (!manifest.name || !manifest.version) {
    throw new Error(`Bundled package ${manifestPath} has no name or version`);
  }

  const override = PACKAGE_OVERRIDES[manifest.name] ?? {};
  if (override.version && override.version !== manifest.version) {
    throw new Error(
      `${manifest.name} ${manifest.version} does not match the maintained license for ${override.version}; ` +
        'update licenses/ and PACKAGE_OVERRIDES before building',
    );
  }

  const declaredLicense = licenseName(manifest.license);
  const nativeFiles = readdirSync(packageDir, {withFileTypes: true})
    .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const maintainedFiles = override.licenseFiles ?? [];
  if (!nativeFiles.length && !maintainedFiles.length) {
    throw new Error(
      `${manifest.name}@${manifest.version} is bundled but has no LICENSE/LICENCE/COPYING/NOTICE file and no maintained text in licenses/`,
    );
  }

  // Never discard a native NOTICE when a maintained fallback is also mapped.
  const texts = [
    ...nativeFiles.map((name) => ({
      name,
      text: readNonEmpty(join(packageDir, name), `${manifest.name}@${manifest.version}`),
    })),
    ...maintainedFiles.map((name) => readMaintainedLicense(name)),
  ];
  const notes = [...(override.notes ?? [])];
  if (override.license && declaredLicense && override.license !== declaredLicense) {
    notes.unshift(`npm package.json license field: ${declaredLicense}`);
  }
  const repository = repositoryName(manifest.repository);
  const fallbackSource = `https://www.npmjs.com/package/${manifest.name}/v/${manifest.version}`;

  return {
    name: `${manifest.name}${override.label ? ` (${override.label})` : ''}`,
    npmName: manifest.name,
    version: manifest.version,
    license: override.license ?? declaredLicense ?? 'NOASSERTION',
    sources: [override.source ?? repository ?? manifest.homepage ?? fallbackSource, ...(override.additionalSources ?? [])],
    notes: [
      ...notes,
      ...(repository && typeof manifest.repository === 'object' && manifest.repository !== null && 'directory' in manifest.repository
        ? [`Repository directory: ${String((manifest.repository as {directory?: unknown}).directory ?? '')}`]
        : []),
      ...(!declaredLicense ? ['package.json declares no license; NOASSERTION is reported.'] : []),
      `License text: ${[...nativeFiles, ...maintainedFiles.map((name) => `licenses/${name}`)].join(', ')}`,
    ],
    texts,
  };
}

function manualComponent(component: ManualComponent): Component {
  const {licenseFiles, ...metadata} = component;
  return {...metadata, texts: licenseFiles.map(readMaintainedLicense)};
}

function readMaintainedLicense(name: string): LicenseText {
  if (!/^[\w.-]+$/.test(name)) throw new Error(`Invalid maintained license file name: ${name}`);
  return {name: `licenses/${name}`, text: readNonEmpty(join(LICENSE_ROOT, name), name)};
}

function readNonEmpty(path: string, owner: string): string {
  if (!existsSync(path)) throw new Error(`Missing license text for ${owner}: ${path}`);
  const text = readFileSync(path, 'utf8');
  if (!text.trim()) throw new Error(`Empty license text for ${owner}: ${path}`);
  return text;
}

function findPackageDir(modulePath: string): string | undefined {
  let current = existsSync(modulePath) && statSync(modulePath).isDirectory() ? modulePath : dirname(modulePath);
  while (true) {
    // Do not mistake the application manifest for a package when a generated
    // directory directly below node_modules has no complete identity.
    if (basename(current) === 'node_modules') return undefined;
    const manifestPath = join(current, 'package.json');
    if (existsSync(manifestPath)) {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {name?: string; version?: string};
      // zod and other packages use nested manifests only for module format.
      // Continue to the nearest manifest with the actual package identity.
      if (manifest.name && manifest.version) return current;
    }
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

function cleanModuleId(id: string): string {
  let path = id.replace(/^\0/, '').replace(/^\/@fs\//, '/').split(/[?#]/, 1)[0]!;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the original path if it contains a literal percent sequence.
  }
  return path;
}

function licenseName(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value)) return value.map(licenseName).filter(Boolean).join(' OR ') || undefined;
  if (value && typeof value === 'object') {
    const record = value as {type?: unknown; name?: unknown};
    return licenseName(record.type ?? record.name);
  }
  return undefined;
}

function repositoryName(value: unknown): string | undefined {
  const candidate =
    typeof value === 'string'
      ? value
      : value && typeof value === 'object' && 'url' in value
        ? String((value as {url?: unknown}).url ?? '')
        : '';
  if (!candidate) return undefined;
  if (/^[\w.-]+\/[\w.-]+$/.test(candidate)) return `https://github.com/${candidate}`;
  return candidate.replace(/^git\+/, '').replace(/^git:\/\//, 'https://');
}

function render(components: Component[]): string {
  const header = `THIRD-PARTY LICENSE NOTICES
===========================

Typst Editor itself is licensed under the MIT License; see the repository LICENSE file.
This file lists the third-party components distributed in dist/web.

npm entries are generated at build time from Rolldown output-chunk modules and
emitted-asset origin paths, including separately bundled workers and ?url assets.
Host-provided external packages are excluded unless their modules are actually
present in an output. License texts are repeated per package so that every
copyright line remains attached to its package. Hand-maintained inputs and their
upstream tags/commits are documented in licenses/SOURCES.txt.

WASM scope: Typst 0.14.2 and typst-assets 0.14.2 were verified from the tagged
Cargo.lock files and are listed below with LICENSE/NOTICE. This npm-based build
does not produce a complete crate-by-crate SBOM for other Rust dependencies or
prove the link-time retention of every optional typst-assets file; those remain
explicit limitations rather than silently inferred license entries.

Components: ${components.length}
`;

  return (
    header +
    components
      .map((component) => {
        const metadata = [
          `Package: ${component.name}`,
          `Version: ${component.version}`,
          `License: ${component.license}`,
          ...component.sources.map((source, index) => `${index ? 'Additional source' : 'Source'}: ${source}`),
          ...component.notes.map((note) => `Note: ${note}`),
        ].join('\n');
        const texts = component.texts
          .map((license) => `\n--- ${license.name} ---\n\n${license.text.trimEnd()}\n`)
          .join('\n');
        return `\n${'='.repeat(80)}\n${metadata}\n${'-'.repeat(80)}${texts}`;
      })
      .join('')
  );
}
