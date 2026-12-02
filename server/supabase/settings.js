import { PUBLIC_SETTING_KEYS } from '../config.js';
import { assertOk } from './client.js';

// Settings are read on every authenticated request (jwt_secret, single_device_lock),
// so they are cached in memory and refreshed on change or after a short TTL.
const CACHE_TTL_MS = 30_000;

export function createSettingsQueries({ supabase }) {
  let cache = null;
  let cachedAt = 0;

  async function loadAll() {
    if (cache && Date.now() - cachedAt < CACHE_TTL_MS) return cache;
    const rows = assertOk(await supabase.from('settings').select('key, value'), 'settings.load');
    cache = new Map(rows.map((r) => [r.key, r.value]));
    cachedAt = Date.now();
    return cache;
  }

  const invalidate = () => {
    cache = null;
  };

  return {
    async getSetting(key, fallback = '') {
      if (key === 'jwt_secret' && process.env.JWT_SECRET) return process.env.JWT_SECRET;
      const all = await loadAll();
      return all.has(key) ? all.get(key) : fallback;
    },

    async setSetting(key, value) {
      assertOk(await supabase.from('settings').upsert({ key, value: String(value ?? '') }, { onConflict: 'key' }), 'setSetting');
      invalidate();
    },

    async getPublicSettings() {
      const all = await loadAll();
      const out = {};
      for (const k of PUBLIC_SETTING_KEYS) out[k] = all.get(k) ?? '';
      return out;
    },

    async updateSettings(updates) {
      const rows = PUBLIC_SETTING_KEYS.filter((k) => updates[k] !== undefined).map((k) => ({ key: k, value: String(updates[k] ?? '') }));
      if (rows.length > 0) {
        assertOk(await supabase.from('settings').upsert(rows, { onConflict: 'key' }), 'updateSettings');
        invalidate();
      }
    },
  };
}
