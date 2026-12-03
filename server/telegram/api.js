// Minimal Telegram Bot API client (no extra dependency) + "notify the teacher" helpers.
// Setup: TELEGRAM_BOT_TOKEN (from @BotFather) in the environment, then link your Telegram
// account from the admin panel (الإعدادات ← بوت تيليجرام).
import crypto from 'node:crypto';
import { waitUntil } from '@vercel/functions';

const API_BASE = () => process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
const token = () => (process.env.TELEGRAM_BOT_TOKEN || '').trim();

export const ADMIN_CHATS_KEY = 'telegram_admin_chats'; // JSON: [{ id, name, linked_at }]
export const LINK_CODE_KEY = 'telegram_link_code'; // "<code>:<expiresAtMs>"
export const NOTIFY_LOGINS_KEY = 'telegram_notify_logins'; // '1' → a message on every student login

export function telegramEnabled() {
  return Boolean(token());
}

// Telegram sends it back in the X-Telegram-Bot-Api-Secret-Token header, proving a webhook call is real.
export function webhookSecret() {
  if (process.env.TELEGRAM_WEBHOOK_SECRET) return process.env.TELEGRAM_WEBHOOK_SECRET;
  return crypto.createHash('sha256').update(`zabola-webhook:${token()}`).digest('hex').slice(0, 48);
}

export async function tg(method, params = {}) {
  if (!telegramEnabled()) throw new Error('TELEGRAM_BOT_TOKEN غير مضاف');
  const res = await fetch(`${API_BASE()}/bot${token()}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description || res.status}`);
  return data.result;
}

// Bots may download files up to 20 MB
export const MAX_BOT_DOWNLOAD = 20 * 1024 * 1024;

export async function downloadTelegramFile(fileId) {
  const file = await tg('getFile', { file_id: fileId });
  const res = await fetch(`${API_BASE()}/file/bot${token()}/${file.file_path}`, { signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`تعذر تحميل الملف من تيليجرام (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

export const escapeHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export function sendMessage(chatId, text, extra = {}) {
  return tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
}

// ---- Who receives notifications ----
export async function getAdminChats(store) {
  let chats = [];
  try {
    chats = JSON.parse((await store.getSettingFresh(ADMIN_CHATS_KEY, '[]')) || '[]');
  } catch {
    chats = [];
  }
  if (!Array.isArray(chats)) chats = [];
  // Optional extra chat ids from the environment (comma separated)
  for (const id of String(process.env.TELEGRAM_ADMIN_CHAT_IDS || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    if (!chats.some((c) => String(c.id) === id)) chats.push({ id, name: 'من إعدادات السيرفر', fromEnv: true });
  }
  return chats;
}

export async function saveAdminChats(store, chats) {
  await store.setSetting(ADMIN_CHATS_KEY, JSON.stringify(chats.filter((c) => !c.fromEnv)));
}

export async function isAdminChat(store, chatId) {
  return (await getAdminChats(store)).some((c) => String(c.id) === String(chatId));
}

// Sends to every linked admin chat; never throws (a Telegram outage must not break the platform).
export async function notifyAdmins(store, text, extra = {}) {
  if (!telegramEnabled()) return 0;
  let sent = 0;
  try {
    const chats = await getAdminChats(store);
    await Promise.all(
      chats.map((c) =>
        sendMessage(c.id, text, extra)
          .then(() => sent++)
          .catch((err) => console.warn(`[Telegram] notify ${c.id} failed: ${err.message}`))
      )
    );
  } catch (err) {
    console.warn(`[Telegram] notify failed: ${err.message}`);
  }
  return sent;
}

// Work that should finish after the HTTP response (Vercel keeps the function alive for it).
export function runInBackground(fn) {
  const p = Promise.resolve()
    .then(fn)
    .catch((err) => console.warn(`[Background] ${err.message}`));
  try {
    waitUntil(p);
  } catch {
    // not on Vercel — the promise simply keeps running
  }
  return p;
}

// ---- Formatting ----
const CAIRO = 'Africa/Cairo';

export function formatTime(iso, { withDate = true } = {}) {
  const d = new Date(String(iso).includes('T') || String(iso).endsWith('Z') ? iso : `${String(iso).replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('ar-EG', { timeZone: CAIRO, hour: 'numeric', minute: '2-digit' });
  if (!withDate) return time;
  const date = d.toLocaleDateString('ar-EG', { timeZone: CAIRO, day: 'numeric', month: 'numeric' });
  return `${date} ${time}`;
}

// Start of today in Cairo, as an ISO string
export function startOfTodayIso() {
  const now = new Date();
  const cairo = new Date(now.toLocaleString('en-US', { timeZone: CAIRO }));
  const offsetMs = cairo.getTime() - now.getTime();
  const midnightCairo = new Date(cairo);
  midnightCairo.setHours(0, 0, 0, 0);
  return new Date(midnightCairo.getTime() - offsetMs).toISOString();
}

let regionNames = null;
export function countryName(code) {
  if (!code) return '';
  try {
    regionNames ||= new Intl.DisplayNames(['ar'], { type: 'region' });
    return regionNames.of(code.toUpperCase()) || code;
  } catch {
    return code;
  }
}

export function placeLabel(e) {
  const parts = [e.city, countryName(e.country)].filter(Boolean);
  return parts.length ? parts.join('، ') : 'مكان غير معروف';
}
