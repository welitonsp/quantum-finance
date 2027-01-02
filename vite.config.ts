/// <reference types="vitest" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { latestVersion } from './src/features/version/versionNumber';

function normalizePath(id: string): string {
  return id.replace(/\\/g, '/');
}

/**
 * Barreira de build: variáveis VITE_* são embutidas no bundle do navegador,
 * então uma chave privilegiada do Supabase (service_role JWT ou sb_secret_)
 * em VITE_SUPABASE_ANON_KEY vazaria mesmo com o guard de runtime do cliente.
 * Falha o build antes de gerar qualquer asset, sem ecoar o valor da chave.
 */
function isPrivilegedSupabaseKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1] ?? '', 'base64url').toString('utf8')) as { role?: unknown };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

function supabaseKeyGuard(): Plugin {
  return {
    name: 'supabase-key-guard',
    config(_config, { mode }) {
      const env = loadEnv(mode, process.cwd(), 'VITE_');
      const key = (env.VITE_SUPABASE_ANON_KEY ?? '').trim();
      if (key && isPrivilegedSupabaseKey(key)) {
        throw new Error('VITE_SUPABASE_ANON_KEY contém chave privilegiada do Supabase; use a chave anon/publishable.');
      }
    },
  };
}

// Recursos locais sob demanda, fora do precache do aplicativo.
function receiptOcrAssets(): Plugin {
  const files = new Map([
    ['ocr-v7.js', 'tesseract.js/dist/worker.min.js'],
    ['tesseract-core-lstm.js', 'tesseract.js-core/tesseract-core-lstm.js'],
    ['tesseract-core-lstm.wasm', 'tesseract.js-core/tesseract-core-lstm.wasm'],
    ['por.traineddata.gz', '@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz'],
    ['ocr-license.txt', 'tesseract.js-core/LICENSE'],
    ['worker.min.js.LICENSE.txt', 'tesseract.js/dist/worker.min.js.LICENSE.txt'],
  ]);
  const bytes = (file: string) => readFileSync(path.resolve(__dirname, 'node_modules', file));
  return {
    name: 'receipt-ocr-assets',
    generateBundle() {
      for (const [name, file] of files) this.emitFile({ type: 'asset', fileName: 'workers/' + name, source: bytes(file) });
    },
    configureServer(server) {
      server.middlewares.use('/workers', (req, res, next) => {
        const name = req.url?.slice(1) ?? '';
        const file = files.get(name);
        if (!file) return next();
        res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
        res.end(bytes(file));
      });
    },
  };
}

// Versão do app: o número da nota mais nova. O commit distingue duas publicações com a mesma nota.
const APP_VERSION = latestVersion(
  readdirSync(path.resolve(__dirname, 'src/features/version/notes')).map(file => file.replace(/\.json$/, '')),
);

function currentCommit(): string {
  const fromVercel = process.env.VERCEL_GIT_COMMIT_SHA;
  if (fromVercel) return fromVercel.slice(0, 7);
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}
const APP_COMMIT = currentCommit();

// O que está publicado, para o app aberto comparar com a própria versão. Fora do precache.
function versionFile(): Plugin {
  const source = JSON.stringify({ version: APP_VERSION, commit: APP_COMMIT });
  return {
    name: 'version-file',
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source }); },
    configureServer(server) {
      server.middlewares.use('/version.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(source);
      });
    },
  };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __APP_COMMIT__: JSON.stringify(APP_COMMIT),
  },
  plugins: [
    versionFile(),
    receiptOcrAssets(),
    supabaseKeyGuard(),
    react(),
    VitePWA({
      // injectManifest: SW customizado em src/sw.ts — recebe os avisos
      // (Web Push) no mesmo SW de caching.
      // navigateFallback e runtime caching de fonts vivem agora em src/sw.ts.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'masked-icon.svg'],
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        globIgnores: ['**/workers/*.js'],
      },
      manifest: {
        name: 'Quantum Finance',
        short_name: 'Quantum',
        description: 'Gestão Financeira de Elite com Inteligência Artificial',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        lang: 'pt-BR',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          {
            name: 'Nova Movimentação',
            short_name: 'Nova',
            url: '/?action=nova-movimentacao',
            icons: [{ src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Timeline Financeira',
            short_name: 'Timeline',
            url: '/?page=timeline',
            icons: [{ src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Copilot IA',
            short_name: 'Copilot',
            url: '/?page=copilot',
            icons: [{ src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
    }),
  ],

  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = normalizePath(id);

          if (!normalizedId.includes('/node_modules/')) {
            return undefined;
          }

          if (normalizedId.includes('/node_modules/@supabase/')) {
            return 'vendor-supabase';
          }

          if (
            normalizedId.includes('/node_modules/react/') ||
            normalizedId.includes('/node_modules/react-dom/') ||
            normalizedId.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }

          // Cálculos dos gráficos à parte do recharts: os dois juntos encostavam
          // no limite de 500 KB por arquivo.
          if (normalizedId.includes('/node_modules/d3-') || normalizedId.includes('/node_modules/victory-vendor/')) {
            return 'vendor-d3';
          }

          if (normalizedId.includes('/node_modules/recharts/')) {
            return 'vendor-charts';
          }

          if (
            normalizedId.includes('/node_modules/decimal.js') ||
            normalizedId.includes('/node_modules/zod/') ||
            normalizedId.includes('/node_modules/@tanstack/react-query/')
          ) {
            return 'vendor-utils';
          }

          if (
            normalizedId.includes('/node_modules/react-hot-toast/') ||
            normalizedId.includes('/node_modules/framer-motion/') ||
            normalizedId.includes('/node_modules/lucide-react/')
          ) {
            return 'vendor-ui';
          }

          return undefined;
        },
      },
    },
    chunkSizeWarningLimit: 500,
    sourcemap: false,
  },

  worker: {
    format: 'es',
  },

  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
    css: false,

    include: [
      'src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
    ],

    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.git/**',
      '**/.claude/**',
      '**/.claude/worktrees/**',
    ],

    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov', 'json-summary'],
      // O app inteiro: um arquivo sem teste nenhum conta como 0%.
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        '**/*.test.ts',
        '**/*.test.tsx',
        'src/**/*.d.ts',
        '**/.claude/**',
        '**/.claude/worktrees/**',
        // F-11: outbox IndexedDB — glue não exercitável em jsdom (sem fake-indexeddb,
        // que tocaria package-lock/zona protegida). O comportamento fail-safe é testado
        // em offlineOutbox.test.ts; as branches de sucesso do IndexedDB rodam no browser real.
        'src/shared/lib/offlineOutbox.ts',
      ],
      // Catraca: só subir com 0,5 ponto de folga sobre o medido no CI.
      // 25/12/2026, o gate passou a contar o app inteiro: linhas 83,92, instruções 81,12,
      // funções 78,89 e ramos 75,23. As anteriores contavam só uma lista de arquivos.
      thresholds: {
        lines: 83,
        functions: 78,
        branches: 74,
        statements: 80,
      },
    },
  },
});
