import { defineConfig, devices } from '@playwright/test';
import { APP_URL, localSupabase } from './e2e/helpers/stack';

// O app e o banco contam o dia por Brasília. Sem isto, entre 21h e meia-noite o
// computador do CI (em UTC) já está no dia seguinte e o banco recusa a data como futura.
const TIME_ZONE = 'America/Sao_Paulo';
process.env.TZ = TIME_ZONE;

const { API_URL, ANON_KEY } = localSupabase();
// Fora de dist/: o build de teste nunca se mistura com o de produção.
const OUT = 'node_modules/.cache/e2e-dist';

export default defineConfig({
  testDir: './e2e',
  // Cada teste tem a própria conta, então rodam em paralelo.
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 3,
  reporter: [['list'], ['html', { outputFolder: 'e2e-report', open: 'never' }]],

  use: {
    baseURL: APP_URL,
    timezoneId: TIME_ZONE,
    // O service worker responderia no lugar das rotas simuladas dos testes.
    serviceWorkers: 'block',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },

  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Navegador já instalado na máquina, quando não é o que o Playwright baixa.
        ...(process.env.QF_CHROMIUM ? { launchOptions: { executablePath: process.env.QF_CHROMIUM } } : {}),
      },
    },
  ],

  webServer: {
    // O mesmo build que vai para a Vercel (sem Firebase), apontado para o Supabase local.
    command: `npx vite build --outDir ${OUT} && npx vite preview --outDir ${OUT} --port 5173 --strictPort --host localhost`,
    url: APP_URL,
    env: {
      VITE_AUTH_PROVIDER: 'supabase',
      VITE_SUPABASE_URL: API_URL,
      VITE_SUPABASE_ANON_KEY: ANON_KEY,
      // Ligado em produção; necessário para o ciclo propor, confirmar e gravar do Agente.
      VITE_ENABLE_AGENT_ROUTER: 'true',
      // Só libera a pausa da carga automática (qf:e2e:no-auto-load-history).
      VITE_USE_EMULATOR: 'true',
    },
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
