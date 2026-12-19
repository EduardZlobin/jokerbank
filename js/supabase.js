import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

// Подставьте свои значения (Project Settings → API). anon-ключ публичный: защита — RLS и RPC.
export const SUPABASE_URL = 'https://hssyfdeuzjmpaivmftkn.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_LVFt14V0K2WeaG_PGoEddg_L68jPX4Z';

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
export const CUR = { USD: '$', EUR: '€', UAH: '₴', RUB: '₽', KZR: '◈' };
export const fmt = (n, c) => `${CUR[c] || ''}${Number(n).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
export const fmtDate = d => new Date(d).toLocaleString('ru-RU');
