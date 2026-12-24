// Security hardening shared by the API: response headers, same-site check for requests that change
// data, login brute-force limits that work across serverless instances, and image-type sniffing.
import { clientInfo } from './security.js';

// Headers that stop clickjacking, MIME sniffing and leaking full URLs to other sites.
export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; base-uri 'self'; object-src 'none'");
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

// Requests that change data must come from the site itself (defense in depth on top of the
// SameSite cookie). Browsers always send Origin on cross-site POST/PUT/PATCH/DELETE.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export function sameSiteOnly({ exempt = [] } = {}) {
  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method) || exempt.some((p) => req.path.startsWith(p))) return next();
    const origin = req.get('origin');
    if (!origin) return next(); // non-browser clients (curl, Telegram) — cookies are still required for anything private
    let originHost;
    try {
      originHost = new URL(origin).host;
    } catch {
      return res.status(403).json({ error: 'طلب غير مسموح' });
    }
    const allowed = new Set([req.get('host'), req.get('x-forwarded-host')].filter(Boolean));
    for (const u of [process.env.PUBLIC_SITE_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`]) {
      try {
        if (u) allowed.add(new URL(u).host);
      } catch {}
    }
    // local development: Vite (5173) proxies to the API on another port
    if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(originHost)) return next();
    if (allowed.has(originHost)) return next();
    return res.status(403).json({ error: 'طلب غير مسموح' });
  };
}

// Failed logins are saved in the database (login_events), so the limit holds across all serverless
// instances — unlike an in-memory counter. Returns seconds to wait, or 0.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS_PER_USER = 8; // same as the in-memory limiter in app.js
const MAX_FAILS_PER_IP = 30;
export async function loginLockSeconds(store, req, username) {
  if (!store.listLoginEvents) return 0;
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const waitFor = (events) => {
    const oldest = events[events.length - 1];
    const t = new Date(String(oldest.created_at).includes('T') ? oldest.created_at : `${String(oldest.created_at).replace(' ', 'T')}Z`).getTime();
    return Math.max(60, Math.ceil((t + WINDOW_MS - Date.now()) / 1000));
  };
  try {
    const ip = clientInfo(req).ip;
    const [byUser, byIp] = await Promise.all([
      store.listLoginEvents({ username: String(username).toLowerCase(), success: false, since, limit: MAX_FAILS_PER_USER }),
      ip ? store.listLoginEvents({ ip, success: false, since, limit: MAX_FAILS_PER_IP }) : [],
    ]);
    // only wrong passwords / unknown users count (not "account pending")
    const fails = (list) => list.filter((e) => e.reason === 'wrong_password' || e.reason === 'no_user');
    const u = fails(byUser);
    const i = fails(byIp);
    if (u.length >= MAX_FAILS_PER_USER) return waitFor(u);
    if (i.length >= MAX_FAILS_PER_IP) return waitFor(i);
  } catch {
    // login history table missing → fall back to the in-memory limiter only
  }
  return 0;
}

// Real image type from the file's first bytes (the browser-supplied type can't be trusted).
export function detectImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: '.jpg' };
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: '.png' };
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return { mime: 'image/webp', ext: '.webp' };
  return null;
}

// Course cover link: only our own uploads or an https image link
export function safeCoverUrl(value) {
  const url = String(value || '').trim().slice(0, 400);
  if (!url) return '';
  if (/^\/api\/covers\/[\w.-]+$/.test(url)) return url;
  if (/^\/images\/[\w./-]+$/.test(url) && !url.includes('..')) return url;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}
