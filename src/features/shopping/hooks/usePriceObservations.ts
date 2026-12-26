import {
type UsePriceObservationsReturn
} from './priceObservationRules';
import { usePriceObservationsSupabase } from './usePriceObservationsSupabase';

export type { UsePriceObservationsReturn } from './priceObservationRules';

export const usePriceObservations: (uid: string) => UsePriceObservationsReturn =
  usePriceObservationsSupabase;
