import {defineConfig} from '@opencloud-eu/extension-sdk';
import {buildInfoDefine} from './build-info';
import {thirdPartyLicenses} from './third-party-licenses.ts';

const licenseModuleIds = new Set<string>();

export default defineConfig({
  name: 'typst-editor',
  define: buildInfoDefine(),
  plugins: [thirdPartyLicenses({moduleIds: licenseModuleIds})],
  worker: {
    format: 'es',
    plugins: () => [thirdPartyLicenses({moduleIds: licenseModuleIds, emit: false})],
  },
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
  },
});
