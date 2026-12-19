import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

// Подставьте свои значения (Project Settings → API). anon-ключ публичный: защита — RLS и RPC.
export const SUPABASE_URL = 'https://YOUR-PROJECT.supabase.co';
export const SUPABASE_ANON_KEY = 'YOUR-ANON-KEY';

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
export const CUR = { USD: '$', EUR: '€', UAH: '₴', RUB: '₽', KZR: '◈' };
export const fmt = (n, c) => `${CUR[c] || ''}${Number(n).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
export const fmtDate = d => new Date(d).toLocaleString('ru-RU');
