// Reset a forgotten admin password.
//
//   npm run reset-admin                       → generates a strong random password for "admin"
//   npm run reset-admin -- --password NewPass  → sets the given password
//   npm run reset-admin -- --username teacher  → targets another admin account
//
// Works on whichever database the server uses: Supabase when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
// are set in .env, otherwise the local SQLite file. All existing sessions of that account are logged out.
import 'dotenv/config';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { MIN_PASSWORD_LENGTH } from '../config.js';

function readArg(name) {
  const idx = process.argv.indexOf(`--${name}`);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

function generatePassword(length = 12) {
  // No look-alike characters (0/O, 1/l/I) so it's easy to type
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

const username = readArg('username') || 'admin';
const password = readArg('password') || generatePassword();

if (password.length < MIN_PASSWORD_LENGTH) {
  console.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  process.exit(1);
}

const hash = await bcrypt.hash(password, 10);
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const useSupabase = Boolean(process.env.SUPABASE_URL && serviceKey && !serviceKey.startsWith('sb_publishable_'));

if (useSupabase) {
  const { createSupabaseClient } = await import('../supabase/client.js');
  const supabase = createSupabaseClient();
  const { data: user, error } = await supabase
    .from('users')
    .select('id, session_version')
    .eq('username', username)
    .eq('role', 'admin')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!user) {
    console.error(`No admin account named "${username}" in Supabase.`);
    process.exit(1);
  }
  const { error: updErr } = await supabase
    .from('users')
    .update({ password_hash: hash, session_version: Number(user.session_version || 1) + 1, is_active: true })
    .eq('id', user.id);
  if (updErr) throw new Error(updErr.message);
} else {
  const { db, initDatabase } = await import('../db.js');
  initDatabase();
  const res = db
    .prepare("UPDATE users SET password_hash = ?, session_version = session_version + 1, is_active = 1 WHERE username = ? AND role = 'admin'")
    .run(hash, username);
  if (res.changes === 0) {
    console.error(`No admin account named "${username}" in the local database.`);
    process.exit(1);
  }
}

console.log(`\n✔ Admin password reset (${useSupabase ? 'Supabase' : 'local SQLite'})`);
console.log(`  Username: ${username}`);
console.log(`  Password: ${password}\n`);
console.log('Log in and change it from the dashboard (الإعدادات). If login says "too many attempts", restart the server.');
