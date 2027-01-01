import { createClient } from './vendor/supabase.js';
const url = 'https://relebfpgeqyjwosfgino.supabase.co';
const key = 'sb_publishable_q94fVMgTOApJH6a5-kYS0Q_zPNflUzl';

// Un enlace de recuperación nunca sustituye la sesión normal ni se guarda en el dispositivo.
export const db = createClient(url, key, { auth: { detectSessionInUrl: false } });

export function recoveryAuth() {
  return createClient(url, key, {
    auth: {
      storageKey: 'josue-recovery',
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl(callback, params) {
        // El SDK ya leyó el fragmento. Retirarlo incluso si falla la validación remota.
        history.replaceState(history.state, '', callback.pathname);
        return ['recovery', 'invite', 'signup'].includes(params.type);
      },
    },
  }).auth;
}
