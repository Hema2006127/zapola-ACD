import { assertOk, escapeLike } from './client.js';

const PUBLIC_USER_COLUMNS = 'id, full_name, username, phone, role, is_active, session_version, notes, created_at';

export function createUserQueries({ supabase }) {
  return {
    async findUserByUsername(username) {
      const rows = assertOk(
        await supabase.from('users').select('*').ilike('username', escapeLike(username)).limit(1),
        'findUserByUsername'
      );
      return rows[0] || null;
    },

    async findUserById(id) {
      const { data, error } = await supabase.from('users').select(PUBLIC_USER_COLUMNS).eq('id', id).maybeSingle();
      if (error) throw new Error(`[Supabase findUserById] ${error.message}`);
      return data || null;
    },

    async incrementSessionVersion(userId) {
      const user = assertOk(await supabase.from('users').select('session_version').eq('id', userId).single(), 'incrementSessionVersion.read');
      const nextVer = Number(user.session_version || 1) + 1;
      assertOk(await supabase.from('users').update({ session_version: nextVer }).eq('id', userId), 'incrementSessionVersion.update');
      return nextVer;
    },

    async updateUserPassword(userId, passwordHash) {
      const user = assertOk(await supabase.from('users').select('session_version').eq('id', userId).single(), 'updateUserPassword.read');
      const nextVer = Number(user.session_version || 1) + 1;
      assertOk(
        await supabase.from('users').update({ password_hash: passwordHash, session_version: nextVer }).eq('id', userId),
        'updateUserPassword.update'
      );
    },
  };
}
