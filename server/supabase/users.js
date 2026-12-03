import { assertOk, escapeLike } from './client.js';

// select('*') (minus the hash) instead of a fixed column list, so newer optional columns such as
// approval_status don't break sessions on a database where schema.sql hasn't been re-run yet.
export function withoutSecrets(row) {
  if (!row) return row;
  const { password_hash: _omit, ...rest } = row;
  return rest;
}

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
      const { data, error } = await supabase.from('users').select('*').eq('id', id).maybeSingle();
      if (error) throw new Error(`[Supabase findUserById] ${error.message}`);
      return withoutSecrets(data) || null;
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
