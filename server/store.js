import { isProduction, isServerless } from './config.js';

let storeInstance = null;

const SUPABASE_CONNECT_ATTEMPTS = 3;

async function connectSupabaseWithRetry() {
  const { createSupabaseStore } = await import('./supabase/index.js');
  let lastErr;
  for (let attempt = 1; attempt <= SUPABASE_CONNECT_ATTEMPTS; attempt++) {
    try {
      return await createSupabaseStore();
    } catch (err) {
      lastErr = err;
      console.error(`[DB] Supabase connection attempt ${attempt}/${SUPABASE_CONNECT_ATTEMPTS} failed: ${err.message}`);
      if (attempt < SUPABASE_CONNECT_ATTEMPTS) await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
  throw lastErr;
}

// SQLite (node:sqlite) is only loaded when actually used, so a Supabase deployment
// never depends on the local database file or Node's experimental SQLite module.
async function createLocalStore() {
  const { createSqliteStore } = await import('./db.sqlite.js');
  return createSqliteStore();
}

export async function getStore() {
  if (storeInstance) return storeInstance;

  const hasSupabaseUrl = Boolean(process.env.SUPABASE_URL);
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const hasValidServiceKey = Boolean(serviceKey && !serviceKey.startsWith('sb_publishable_'));

  if (hasSupabaseUrl && hasValidServiceKey) {
    console.log('[DB] Connecting to Supabase PostgreSQL + Private Storage...');
    try {
      storeInstance = await connectSupabaseWithRetry();
      console.log('[DB] Supabase connected successfully.');
      return storeInstance;
    } catch (err) {
      if (isProduction()) {
        // Never silently switch production to an empty local database: real students
        // would lose their accounts and enrollments. Fail loudly so the host restarts us.
        throw new Error(`Supabase is configured but unreachable — refusing to start in production. (${err.message})`);
      }
      console.log('[DB] Falling back to local SQLite preview mode (development only).');
    }
  } else if (isServerless()) {
    // No writable disk on Vercel, so the local SQLite preview mode can't work there.
    throw new Error(
      'SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY غير مضافين في إعدادات Vercel (Settings → Environment Variables)'
    );
  } else if (hasSupabaseUrl) {
    console.log(
      '[DB] SUPABASE_URL is set, waiting for SUPABASE_SERVICE_ROLE_KEY (Secret key) in .env + supabase/schema.sql — running in local SQLite preview mode for now.'
    );
  } else {
    console.log('[DB] SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set — running in local SQLite preview mode.');
  }

  storeInstance = await createLocalStore();
  return storeInstance;
}
