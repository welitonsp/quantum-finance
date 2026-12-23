import { DATA_BACKEND } from '../../shared/config/backend';

/** Folha salva só existe no Supabase e com a trava do app ligada. */
export const PAYROLL_SAVE_ENABLED = DATA_BACKEND === 'supabase' && import.meta.env.VITE_ENABLE_PAYROLL_SAVE === 'true';
