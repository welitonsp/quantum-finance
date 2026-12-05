/** Nunca habilitado por build de produção, inclusive em preview Vercel. */
export const TEST_MANUAL_CASH = import.meta.env.DEV
  && import.meta.env.VITE_TEST_MANUAL_CASH === 'true'
  && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(import.meta.env.VITE_SUPABASE_URL ?? '');
