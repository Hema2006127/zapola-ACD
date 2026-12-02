// Shared constants used by both data stores (Supabase + local SQLite) and the API layer.

export const PUBLIC_SETTING_KEYS = [
  'platform_name',
  'teacher_name',
  'teacher_whatsapp',
  'teacher_phone',
  'request_banner_text',
  'single_device_lock',
];

export const MIN_PASSWORD_LENGTH = 6;

// Marks that the starter catalog (6 courses + sample lessons) was seeded once,
// so courses the teacher deletes later are never re-created on restart.
export const CATALOG_SEEDED_KEY = 'catalog_seeded';

export const DEFAULT_ADMIN_PASSWORD = 'admin123';

// Vercel sets VERCEL=1 on every deployment (production and preview).
export function isServerless() {
  return Boolean(process.env.VERCEL);
}

export function isProduction() {
  return process.env.NODE_ENV === 'production' || isServerless();
}

// First admin password: set ADMIN_INITIAL_PASSWORD in .env before the first run.
export function initialAdminPassword() {
  return process.env.ADMIN_INITIAL_PASSWORD || DEFAULT_ADMIN_PASSWORD;
}

// Demo data (student1 account, sample request) is only seeded outside production.
export function shouldSeedDemoData() {
  return !isProduction();
}
