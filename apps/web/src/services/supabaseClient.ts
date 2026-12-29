import { createClient } from '@supabase/supabase-js';
import { APP_SCHEMA } from './appSchema';
import { createAuthService } from './authService';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** true quando as variáveis do Supabase estão configuradas (.env do apps/web) */
export const supabaseEnabled = !!url && !!anonKey;

/**
 * Cliente do ecossistema sempre apontando para o schema do app neste ambiente (planlifedrb ou planlifedrb_dev, ADR 0007).
 * Só a chave anon vai para o navegador; o service_role fica exclusivamente no servidor.
 */
export const supabase = supabaseEnabled
  ? createClient(url!, anonKey!, {
      db: { schema: APP_SCHEMA },
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

const service = supabase ? createAuthService(supabase) : null;

const notConfigured = () => {
  throw new Error('Supabase não configurado: defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY');
};

export const loginPlanLife: ReturnType<typeof createAuthService>['loginPlanLife'] = (...a) => (service ? service.loginPlanLife(...a) : notConfigured());
export const cadastrarPlanLife: ReturnType<typeof createAuthService>['cadastrarPlanLife'] = (...a) => (service ? service.cadastrarPlanLife(...a) : notConfigured());
export const logoutPlanLife: ReturnType<typeof createAuthService>['logoutPlanLife'] = () => (service ? service.logoutPlanLife() : notConfigured());
export const trocarSenhaPlanLife: ReturnType<typeof createAuthService>['trocarSenhaPlanLife'] = (...a) => (service ? service.trocarSenhaPlanLife(...a) : notConfigured());
