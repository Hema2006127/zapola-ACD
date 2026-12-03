// Login history + suspicious-activity detection. Every login attempt is saved (who, when, where from,
// which device); unusual patterns are flagged and sent to the teacher on Telegram right away.
import { NOTIFY_LOGINS_KEY, escapeHtml, formatTime, notifyAdmins, placeLabel, runInBackground } from './telegram/api.js';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

const REASONS = {
  ok: 'دخول ناجح',
  wrong_password: 'كلمة سر غلط',
  no_user: 'اسم مستخدم مش موجود',
  pending: 'حساب لسه قيد المراجعة',
  rejected: 'حساب مرفوض',
  inactive: 'حساب موقوف',
};
export const reasonLabel = (r) => REASONS[r] || r || '';

function header(req, name) {
  const v = req.headers[name];
  if (!v) return '';
  try {
    return decodeURIComponent(String(v)).slice(0, 80);
  } catch {
    return String(v).slice(0, 80);
  }
}

// "Android • Chrome", "iPhone • Safari", "Windows • Edge"…
export function deviceLabel(ua = '') {
  const os = /iPad/.test(ua)
    ? 'iPad'
    : /iPhone|iPod/.test(ua)
      ? 'iPhone'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'جهاز غير معروف';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /SamsungBrowser/.test(ua)
        ? 'Samsung'
        : /Firefox|FxiOS/.test(ua)
          ? 'Firefox'
          : /Chrome|CriOS/.test(ua)
            ? 'Chrome'
            : /Safari/.test(ua)
              ? 'Safari'
              : '';
  return browser ? `${os} • ${browser}` : os;
}

export function clientInfo(req) {
  const ua = String(req.headers['user-agent'] || '').slice(0, 300);
  return {
    ip: header(req, 'x-real-ip') || req.ip || '',
    // Vercel adds the visitor's location (from the IP address) to every request
    country: header(req, 'x-vercel-ip-country'),
    city: header(req, 'x-vercel-ip-city'),
    user_agent: ua,
    device: deviceLabel(ua),
  };
}

const within = (events, ms, now) => events.filter((e) => now - new Date(e.created_at).getTime() <= ms);

// Looks at the recent history of this account / IP and returns the reasons this attempt is suspicious.
async function detect(store, evt, now) {
  const flags = [];
  const since = new Date(now - 24 * HOUR).toISOString();
  const history = evt.username ? await store.listLoginEvents({ username: evt.username, since, limit: 300 }) : [];

  if (!evt.success) {
    const fails = within(history.filter((e) => !e.success), 15 * MIN, now).length + 1;
    const limit = evt.role === 'admin' || evt.role === 'editor' ? 3 : 5;
    if (fails === limit || fails === limit * 3) {
      flags.push(`${fails} محاولات دخول غلط على الحساب ده في ربع ساعة`);
    }
    // One IP trying many different accounts (password guessing)
    if (evt.ip) {
      const ipFails = await store.listLoginEvents({ ip: evt.ip, success: false, since: new Date(now - 15 * MIN).toISOString(), limit: 300 });
      const before = new Set(ipFails.map((e) => e.username));
      const after = new Set([...before, evt.username]);
      if (before.size < 4 && after.size >= 4) flags.push(`نفس الـ IP جرّب يدخل على ${after.size} حسابات مختلفة`);
    }
    return flags;
  }

  if (evt.role !== 'student') return flags;
  const ok = history.filter((e) => e.success);

  // Same account from many networks / devices in one day → probably shared with friends
  const ips = new Set(ok.map((e) => e.ip).filter(Boolean));
  if (evt.ip && !ips.has(evt.ip) && ips.size + 1 >= 3) {
    flags.push(`الحساب اتفتح من ${ips.size + 1} أماكن/شبكات مختلفة في آخر 24 ساعة — ممكن يكون متشارك`);
  }
  const devices = new Set(ok.map((e) => e.device).filter(Boolean));
  if (evt.device && !devices.has(evt.device) && devices.size + 1 >= 3) {
    flags.push(`الحساب اتفتح من ${devices.size + 1} أجهزة مختلفة في آخر 24 ساعة`);
  }
  // Logged in again and again (with the single-device lock, two people keep kicking each other out)
  const lastHour = within(ok, HOUR, now).length + 1;
  if (lastHour === 6) flags.push('دخل 6 مرات في ساعة واحدة — غالباً أكتر من شخص بيستخدم الحساب');

  const prevCountry = ok.find((e) => e.country)?.country;
  if (evt.country && prevCountry && prevCountry !== evt.country) {
    flags.push(`دخول من دولة مختلفة عن المرة اللي فاتت (${placeLabel({ country: prevCountry })} ← ${placeLabel({ country: evt.country })})`);
  } else if (evt.country && evt.country !== 'EG' && !prevCountry) {
    flags.push('دخول من خارج مصر (أو VPN)');
  }
  return flags;
}

function eventLines(e) {
  const who = e.full_name ? `${escapeHtml(e.full_name)} (<code>${escapeHtml(e.username)}</code>)` : `<code>${escapeHtml(e.username)}</code>`;
  return [
    `👤 ${who}${e.role === 'admin' ? ' — أدمن' : e.role === 'editor' ? ' — مساعد' : ''}`,
    `🕒 ${formatTime(e.created_at)}`,
    `📍 ${escapeHtml(placeLabel(e))}`,
    `📱 ${escapeHtml(e.device)}`,
    `🌐 <code>${escapeHtml(e.ip || '—')}</code>`,
    e.success ? '' : `❌ ${reasonLabel(e.reason)}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function studentButtons(userId) {
  if (!userId) return undefined;
  return {
    inline_keyboard: [
      [
        { text: '👤 ملف الطالب', callback_data: `st:${userId}` },
        { text: '🚪 اطرده من كل الأجهزة', callback_data: `so:${userId}` },
      ],
      [{ text: '⏸ إيقاف الحساب', callback_data: `sa:${userId}:0` }],
    ],
  };
}

/**
 * Saves a login attempt and alerts the teacher on Telegram when needed. Runs after the response
 * is sent, so it never slows down or breaks the login itself.
 *   user: the matched account (or null), username: what was typed, reason: see REASONS
 */
export function trackLogin(store, req, { user, username, success, reason }) {
  const info = clientInfo(req);
  return runInBackground(async () => {
    const now = Date.now();
    const evt = {
      ...info,
      user_id: user?.id ?? null,
      username: String(user?.username || username || '').toLowerCase().slice(0, 80),
      full_name: user?.full_name || '',
      role: user?.role || '',
      success,
      reason,
      created_at: new Date(now).toISOString(),
    };

    let flags = [];
    try {
      flags = await detect(store, evt, now);
    } catch (err) {
      if (!err.schemaMissing) console.warn(`[Security] detect failed: ${err.message}`);
    }
    evt.flag = flags.join(' • ').slice(0, 500);

    try {
      await store.recordLoginEvent(evt);
    } catch (err) {
      console.warn(`[Security] recordLoginEvent failed: ${err.message}${err.schemaMissing ? ' — run supabase/schema.sql' : ''}`);
    }

    if (flags.length) {
      await notifyAdmins(store, `🚨 <b>حركة مشبوهة</b>\n${flags.map((f) => `• ${escapeHtml(f)}`).join('\n')}\n\n${eventLines(evt)}`, {
        reply_markup: evt.role === 'student' ? studentButtons(evt.user_id) : undefined,
      });
    } else if (success && evt.role === 'admin') {
      await notifyAdmins(store, `🔑 <b>دخول للوحة الأدمن</b>\n${eventLines(evt)}\n\nلو مش انت — غيّر كلمة السر فوراً.`);
    } else if (success && evt.role === 'editor') {
      await notifyAdmins(store, `🧑‍💻 <b>دخول مساعد</b>\n${eventLines(evt)}`, { disable_notification: true });
    } else if (success && evt.role === 'student' && (await store.getSettingFresh(NOTIFY_LOGINS_KEY, '0')) === '1') {
      await notifyAdmins(store, `✅ <b>دخول طالب</b>\n${eventLines(evt)}`, { reply_markup: studentButtons(evt.user_id), disable_notification: true });
    }
  });
}

export { eventLines };
