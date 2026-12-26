import type { RecurringTask } from '../shared/types/transaction';
import { useRecurringSupabase } from './supabase/useRecurringSupabase';

export interface UseRecurringReturn {
  recurringTasks: RecurringTask[];
  loading: boolean;
  error: string | null;
  readyForEstimates?: boolean;
  addRecurring: (data: Omit<RecurringTask, 'id'>) => Promise<string | undefined>;
  updateRecurring: (id: string, data: Partial<RecurringTask>) => Promise<void>;
  removeRecurring: (id: string) => Promise<void>;
}

export const useRecurring: (uid: string) => UseRecurringReturn =
  useRecurringSupabase;
