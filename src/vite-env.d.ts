/// <reference types="vite/client" />

/** Número da nota de versão mais nova (vite.config.ts). */
declare const __APP_VERSION__: string;
/** Commit publicado, 7 caracteres; vazio quando o build não sabe. */
declare const __APP_COMMIT__: string;

declare module '*?worker' {
  const workerConstructor: {
    new (options?: { name?: string }): Worker;
  };
  export default workerConstructor;
}

declare module '*?url' {
  const url: string;
  export default url;
}

declare module '*.css';
