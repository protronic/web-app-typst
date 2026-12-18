import {fileURLToPath} from 'node:url';
import vue from '@vitejs/plugin-vue';
import {defineConfig} from 'vite';
import {buildInfoDefine} from './build-info';
import {mockGateway} from './test/harness/mock-gateway';

// Dev-only config for test/harness: mounts src/App.vue the same way the
// OpenCloud AppWrapper does, without Module Federation.
export default defineConfig({
  root: 'test/harness',
  // The mocked Mistral services answer /llm/mistral/v1/… on the address of the page.
  plugins: [vue(), mockGateway('/llm')],
  define: buildInfoDefine(),
  worker: {format: 'es'},
  server: {
    port: 5301,
    strictPort: true,
    // examples.html reads the documents of ../examples (the mocked space).
    fs: {
      allow: [
        fileURLToPath(new URL('.', import.meta.url)),
        fileURLToPath(new URL('../examples', import.meta.url)),
      ],
    },
  },
});
