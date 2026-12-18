import {defineConfig} from '@opencloud-eu/extension-sdk';
import {buildInfoDefine} from './build-info';

export default defineConfig({
  name: 'typst-editor',
  define: buildInfoDefine(),
  worker: {format: 'es'},
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
  },
});
