export {
  getSupabaseClient,
  requireSupabaseClient,
  requireSupabaseClientAsync,
  hydrateSupabasePublicConfig,
  isSupabaseConfigured,
  supabaseConfigStatus,
  checkSupabaseClientConnection,
} from './client';

export {
  SupabaseAppError,
  mapSupabaseError,
  withSupabaseRetry,
  isBrowserOnline,
  onNetworkStatusChange,
  type SupabaseErrorCategory,
} from './errors';

export { supabaseAuthService } from '../../services/supabaseAuthService';
export { supabaseDataService } from '../../services/supabaseDataService';
