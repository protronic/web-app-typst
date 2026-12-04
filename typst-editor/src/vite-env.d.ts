/// <reference types="vite/client" />

declare module '*.wasm?url' {
  const src: string;
  export default src;
}

declare module '*.ttf?url' {
  const src: string;
  export default src;
}

declare module '*.otf?url' {
  const src: string;
  export default src;
}

declare module '*.typ?raw' {
  const source: string;
  export default source;
}

// Injected at build time, see build-info.ts.
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;
declare const __APP_BUILD_TIME__: string;
declare const __TEMPLATE_SPACE__: string;
