import { createClient } from '@supabase/supabase-js';

export function createSupabaseClient() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function assertOk(result, context) {
  if (result.error) {
    throw new Error(`[Supabase ${context}] ${result.error.message}`);
  }
  return result.data;
}

// Escape LIKE wildcards so `.ilike()` performs an exact case-insensitive match
// (otherwise "_" and "%" in usernames act as wildcards).
export function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

// Supabase (PostgREST) caps every response at 1000 rows by default. For lists that can
// grow past that (enrollments, lessons, analytics) fetch page by page.
const PAGE_SIZE = 1000;
export async function fetchAllRows(buildQuery, context) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = assertOk(await buildQuery().range(from, from + PAGE_SIZE - 1), context);
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

export function toIdList(ids) {
  return [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}
