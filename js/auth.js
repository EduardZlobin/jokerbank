import { sb } from './supabase.js?v=202612301338';

export const signIn = () => sb.auth.signInWithOAuth({ provider: 'discord', options: { redirectTo: location.href } });
export const signOut = async () => { await sb.auth.signOut(); location.href = location.pathname; };

// null, если не вошёл. Профиль создаёт триггер на auth.users.
export async function profile() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const { data } = await sb.from('profiles').select('discord_id,username,avatar_url').maybeSingle();
  return data;
}
