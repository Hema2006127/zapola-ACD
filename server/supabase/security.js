import { assertOk, fetchAllRows } from './client.js';

const KEEP_DAYS = 90;

function tableError(context, error) {
  const err = new Error(`[Supabase ${context}] ${error.message}`);
  err.schemaMissing = /login_events/.test(error.message);
  return err;
}

// Login history (who, when, from where, which device) + uncached settings reads for the Telegram bot.
export function createSecurityQueries({ supabase }) {
  return {
    async listYoutubeLessons() {
      return fetchAllRows(
        () =>
          supabase
            .from('lessons')
            .select('id, course_id, title, youtube_id, section_id, sort_order')
            .eq('type', 'video')
            .neq('youtube_id', '')
            .order('course_id')
            .order('sort_order')
            .order('id'),
        'listYoutubeLessons'
      );
    },

    async listDriveLessons() {
      return fetchAllRows(
        () => supabase.from('lessons').select('id, course_id, drive_url').eq('type', 'drive').order('id'),
        'listDriveLessons'
      );
    },

    // The normal getSetting is cached for 30s per server instance; the bot's state must be read fresh.
    async getSettingFresh(key, fallback = '') {
      const row = assertOk(await supabase.from('settings').select('value').eq('key', key).maybeSingle(), 'getSettingFresh');
      return row ? row.value : fallback;
    },

    async recordLoginEvent(e) {
      const { error } = await supabase.from('login_events').insert({
        user_id: e.user_id ?? null,
        username: e.username || '',
        full_name: e.full_name || '',
        role: e.role || '',
        success: Boolean(e.success),
        reason: e.reason || '',
        ip: e.ip || '',
        country: e.country || '',
        city: e.city || '',
        device: e.device || '',
        user_agent: e.user_agent || '',
        flag: e.flag || '',
        created_at: e.created_at || new Date().toISOString(),
      });
      if (error) throw tableError('recordLoginEvent', error);
      // Now and then, forget events older than 90 days
      if (Math.random() < 0.02) {
        const cutoff = new Date(Date.now() - KEEP_DAYS * 86400000).toISOString();
        await supabase.from('login_events').delete().lt('created_at', cutoff);
      }
    },

    // Newest first. Filters: username, ip, userId, since (ISO), success (bool), flaggedOnly, role
    async listLoginEvents({ limit = 20, username, ip, userId, since, success, flaggedOnly, role } = {}) {
      let q = supabase
        .from('login_events')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(Math.min(1000, Math.max(1, Number(limit) || 20)));
      if (username) q = q.eq('username', String(username).toLowerCase());
      if (ip) q = q.eq('ip', ip);
      if (userId) q = q.eq('user_id', Number(userId));
      if (since) q = q.gte('created_at', since);
      if (success !== undefined) q = q.eq('success', Boolean(success));
      if (flaggedOnly) q = q.neq('flag', '');
      if (role) q = q.eq('role', role);
      const { data, error } = await q;
      if (error) throw tableError('listLoginEvents', error);
      return data;
    },
  };
}
