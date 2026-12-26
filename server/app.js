// The Express API (all /api routes). Used by:
//   server/index.js — local / VPS / Render: also serves the built frontend and listens on a port
//   api/index.js    — Vercel serverless function
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { AUTH_COOKIE_NAME, attachUser, authCookieOptions, canOrganize, isStaff, requireAdmin, requireAuth, requireOrganizer, requireStaff, signAuthToken } from './auth.js';
import { driveFileDownloadUrl, extractYouTubeId, normalizeDownloadUrl, parseGoogleDriveUrl, sanitizeText } from './utils.js';
import { getYouTubeStoryboard } from './youtubeStoryboard.js';
import {
  applyDriveCounts,
  classifyDriveItem,
  folderIsInside,
  needsCheck,
  publicDriveInfo,
  readDriveInfoMap,
  readFolderCached,
  refreshDriveInfo,
} from './driveInfo.js';
import { DEFAULT_ADMIN_PASSWORD, MIN_PASSWORD_LENGTH } from './config.js';
import { createRateLimiter } from './rateLimit.js';
import { trackLogin } from './security.js';
import { detectImageType, loginLockSeconds, safeCoverUrl, sameSiteOnly, securityHeaders } from './hardening.js';
import {
  LINK_CODE_KEY,
  escapeHtml,
  getAdminChats,
  notifyAdmins,
  runInBackground,
  saveAdminChats,
  telegramEnabled,
  tg,
  webhookSecret,
} from './telegram/api.js';
import {
  BOT_COMMANDS,
  buildAccessRequestNotification,
  buildDownloadRequestNotification,
  buildSignupNotification,
  handleTelegramUpdate,
} from './telegram/bot.js';

// Brute-force protection: failed logins are counted per IP and per username.
const loginIpLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 20 });
const loginUserLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 8 });
// Spam protection for the public "اطلب من المعلم" form.
const requestFormLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 5 });
// Spam protection for student self-signup.
const signupLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 5 });

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
const PENDING_APPROVAL_MESSAGE = 'تم استلام طلبك ✨ زعبلوي هيقبل حسابك في أقرب وقت';
const APPROVAL_STATUSES = ['pending', 'approved', 'rejected'];

// Analytics must never break the main feature (login, viewing, downloading):
// if tracking fails (e.g. the Supabase analytics SQL hasn't been run yet) just log it once.
const trackingWarned = new Set();
async function safeTrack(label, fn) {
  try {
    await fn();
  } catch (err) {
    if (!trackingWarned.has(label)) {
      trackingWarned.add(label);
      console.warn(`[Analytics] ${label} failed: ${err.message} — run supabase/schema.sql to enable student analytics.`);
    }
  }
}

const clampInt = (value, min, max) => Math.min(max, Math.max(min, Math.round(Number(value) || 0)));

function tooManyAttempts(res, limiter, key) {
  const minutes = Math.ceil(limiter.retryAfterSeconds(key) / 60);
  res.setHeader('Retry-After', String(limiter.retryAfterSeconds(key)));
  return res.status(429).json({ error: `محاولات كثيرة — حاول مرة أخرى بعد ${minutes} دقيقة` });
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
// Local-mode covers (SQLite). Created lazily by the SQLite store — never at import time,
// because serverless hosts (Vercel) have a read-only filesystem.
const COVERS_DIR = path.join(ROOT_DIR, 'data', 'covers');

// Serverless platforms cap request bodies (Vercel: 4.5 MB). Large PDFs therefore go
// straight from the browser to Supabase Storage via a signed upload URL (see /pdfs/upload-url).
const MAX_COVER_BYTES = 4 * 1024 * 1024;
const MAX_PDF_BYTES = 50 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_BYTES }, // local mode only — Supabase uses direct uploads
  fileFilter: (_req, file, cb) => {
    const isPdf = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      return cb(Object.assign(new Error('يُسمح برفع ملفات PDF فقط'), { isUploadValidation: true }));
    }
    cb(null, true);
  },
});

const uploadCover = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_COVER_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(Object.assign(new Error('يُسمح برفع ملفات الصور فقط'), { isUploadValidation: true }));
    }
    cb(null, true);
  },
});

// Returns the list with `id` swapped one step up/down, or null if it can't move.
function moveInList(list, id, direction) {
  const i = list.findIndex((x) => Number(x.id) === Number(id));
  const j = direction === 'up' ? i - 1 : direction === 'down' ? i + 1 : -1;
  if (i < 0 || j < 0 || j >= list.length) return null;
  const copy = [...list];
  [copy[i], copy[j]] = [copy[j], copy[i]];
  return copy;
}

// Constant-time string compare (secrets)
function sameSecret(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

// "2026-01-02 10:00:00" (SQLite, UTC) or ISO → ms
function toTime(value) {
  if (!value) return 0;
  const str = String(value);
  const t = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(str) ? str : `${str.replace(' ', 'T')}Z`).getTime();
  return Number.isNaN(t) ? 0 : t;
}

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function createApp(store) {
  const app = express();

  // ---- What's inside each Google Drive link (video / PDF / folder contents) ----
  let driveLessonsCache = null; // { at, list }
  let driveRefresh = null; // one background check at a time
  async function driveContext() {
    if (!driveLessonsCache || Date.now() - driveLessonsCache.at > 60_000) {
      let list = [];
      try {
        list = await store.listDriveLessons();
      } catch {
        list = [];
      }
      driveLessonsCache = { at: Date.now(), list };
    }
    const list = driveLessonsCache.list;
    const map = await readDriveInfoMap(store);
    // links never checked (or due for a re-check) are read from Drive in the background
    const due = list.map((l) => l.drive_url).filter((u) => needsCheck(map[u]));
    if (due.length && !driveRefresh) {
      driveRefresh = runInBackground(() => refreshDriveInfo(store, due.slice(0, 40))).finally(() => {
        driveRefresh = null;
      });
    }
    return { list, map };
  }

  // section_id from a request → null (no folder), the id (folder of this course), or false (invalid)
  async function resolveSectionId(courseId, raw) {
    if (raw === undefined || raw === null || raw === '' || Number(raw) === 0) return null;
    const section = await store.getSection(Number(raw));
    return section && Number(section.course_id) === Number(courseId) ? Number(section.id) : false;
  }

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeaders);
  // the Telegram webhook is checked with its own secret header
  app.use('/api', sameSiteOnly({ exempt: ['/telegram/webhook'] }));
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  // Covers get unique file names, so browsers may keep them for a long time
  app.use('/api/covers', express.static(COVERS_DIR, { maxAge: '365d', immutable: true }));
  app.use(attachUser(store));

  // Any admin change (course, lesson, folder…) clears the server's catalog cache
  app.use('/api/admin', (req, res, next) => {
    if (req.method !== 'GET') {
      res.on('finish', () => {
        store.clearCatalogCache?.();
        driveLessonsCache = null;
      });
    }
    next();
  });

  // Health & Public Config
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, provider: store.provider });
  });

  app.get(
    '/api/public/config',
    asyncHandler(async (_req, res) => {
      const settings = await store.getPublicSettings();
      // Same for everyone → the CDN may serve it for a minute (and a stale copy while refreshing)
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
      res.json({ ...settings, provider: store.provider });
    })
  );

  // Auth Routes
  // Student self-signup → account is created as "pending" and the teacher approves/rejects it from the admin panel.
  app.post(
    '/api/auth/register',
    asyncHandler(async (req, res) => {
      const full_name = sanitizeText(req.body?.full_name, 120);
      const username = sanitizeText(req.body?.username, 80).replace(/\s+/g, '');
      // Accept Arabic-Indic digits (٠١٢…) too
      const phone = sanitizeText(req.body?.phone, 40).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
      const password = String(req.body?.password || '');

      if (!full_name) return res.status(400).json({ error: 'يرجى كتابة اسمك بالكامل' });
      if (!USERNAME_RE.test(username)) {
        return res.status(400).json({ error: 'اسم المستخدم من 3 إلى 30 حرف إنجليزي أو أرقام (بدون مسافات)' });
      }
      if (!/^[0-9+\s-]{8,20}$/.test(phone)) return res.status(400).json({ error: 'يرجى إدخال رقم موبايل صحيح' });
      if (password.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `كلمة المرور يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل` });
      }

      if (signupLimiter.isLimited(req.ip)) return tooManyAttempts(res, signupLimiter, req.ip);

      if (await store.findUserByUsername(username)) {
        return res.status(409).json({ error: 'اسم المستخدم ده مستخدم قبل كده — اختار اسم تاني' });
      }

      // Courses the student says they want — saved as a note for the teacher (no access is granted here)
      const wanted = await store.filterExistingCourseIds(Array.isArray(req.body?.course_ids) ? req.body.course_ids : []);
      let notes = '';
      if (wanted.length > 0) {
        const titles = (await store.listCoursesWithSummary(null)).filter((c) => wanted.includes(Number(c.id))).map((c) => c.title);
        if (titles.length) notes = `الكورسات المطلوبة: ${titles.join('، ')}`;
      }

      try {
        const created = await store.registerStudent({ full_name, username, phone, password, notes });
        // Telegram: the teacher gets the request with ✅ / ❌ buttons
        runInBackground(() => {
          const m = buildSignupNotification({ ...created, full_name, username, phone, notes, created_at: new Date().toISOString() });
          return notifyAdmins(store, m.text, { reply_markup: m.reply_markup });
        });
      } catch (err) {
        if (err.schemaMissing) {
          return res.status(503).json({ error: 'إنشاء الحسابات غير مفعّل بعد — يرجى التواصل مع المعلم', detail: err.message });
        }
        if (/duplicate|unique/i.test(err.message)) {
          return res.status(409).json({ error: 'اسم المستخدم ده مستخدم قبل كده — اختار اسم تاني' });
        }
        throw err;
      }
      signupLimiter.hit(req.ip);
      res.status(201).json({ ok: true, message: PENDING_APPROVAL_MESSAGE });
    })
  );

  app.post(
    '/api/auth/login',
    asyncHandler(async (req, res) => {
      const username = sanitizeText(req.body?.username, 100);
      const password = String(req.body?.password || '');

      if (!username || !password) {
        return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور' });
      }

      const ipKey = req.ip;
      const userKey = username.toLowerCase();
      if (loginIpLimiter.isLimited(ipKey)) return tooManyAttempts(res, loginIpLimiter, ipKey);
      if (loginUserLimiter.isLimited(userKey)) return tooManyAttempts(res, loginUserLimiter, userKey);
      // Same limit across every server instance (failed attempts are saved in the login history)
      const lockSeconds = await loginLockSeconds(store, req, username);
      if (lockSeconds) {
        res.setHeader('Retry-After', String(lockSeconds));
        return res.status(429).json({ error: `محاولات دخول كتير غلط — جرّب تاني بعد ${Math.ceil(lockSeconds / 60)} دقيقة` });
      }

      const user = await store.findUserByUsername(username);
      // Compare against a dummy hash when the user doesn't exist, so the response time doesn't reveal which usernames exist
      const passwordOk = await bcrypt.compare(password, user?.password_hash || DUMMY_HASH);
      if (!user || !passwordOk) {
        loginIpLimiter.hit(ipKey);
        loginUserLimiter.hit(userKey);
        trackLogin(store, req, { user, username, success: false, reason: user ? 'wrong_password' : 'no_user' });
        return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' });
      }
      loginUserLimiter.reset(userKey);
      if (user.approval_status === 'pending') {
        trackLogin(store, req, { user, username, success: false, reason: 'pending' });
        return res.status(403).json({ error: 'حسابك لسه قيد المراجعة — زعبلوي هيقبله في أقرب وقت', pending: true });
      }
      if (user.approval_status === 'rejected') {
        trackLogin(store, req, { user, username, success: false, reason: 'rejected' });
        return res.status(403).json({ error: 'لم يتم قبول طلب إنشاء الحساب — تواصل مع المعلم' });
      }
      if (!user.is_active) {
        trackLogin(store, req, { user, username, success: false, reason: 'inactive' });
        return res.status(403).json({ error: 'تم إيقاف هذا الحساب مؤقتاً — تواصل مع المعلم' });
      }
      trackLogin(store, req, { user, username, success: true, reason: 'ok' });

      if (user.role === 'student') {
        await safeTrack('recordLogin', () => store.recordLogin(user.id));
      }

      // Single-device lock: a new student login invalidates the session on any other device
      let sessionVersion = user.session_version;
      const singleDeviceLock = (await store.getSetting('single_device_lock', '1')) === '1';
      if (user.role === 'student' && singleDeviceLock) {
        sessionVersion = await store.incrementSessionVersion(user.id);
      }

      const token = await signAuthToken(store, {
        id: user.id,
        role: user.role,
        session_version: sessionVersion,
      });

      res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions(req));

      res.json({
        user: {
          id: user.id,
          full_name: user.full_name,
          username: user.username,
          phone: user.phone,
          role: user.role,
          download_status: user.download_status || 'none',
          can_organize: canOrganize(user),
        },
      });
    })
  );

  app.post(
    '/api/auth/logout',
    asyncHandler(async (req, res) => {
      // Revoke the token server-side too, so a copied cookie stops working after logout
      if (req.user) await store.incrementSessionVersion(req.user.id);
      res.clearCookie(AUTH_COOKIE_NAME, { path: '/' });
      res.json({ ok: true });
    })
  );

  app.get('/api/auth/me', (req, res) => {
    if (!req.user) return res.json({ user: null });
    res.json({
      user: {
        id: req.user.id,
        full_name: req.user.full_name,
        username: req.user.username,
        phone: req.user.phone,
        role: req.user.role,
        download_status: req.user.download_status || 'none',
        can_organize: canOrganize(req.user),
      },
    });
  });

  app.post(
    '/api/auth/change-password',
    requireAuth,
    asyncHandler(async (req, res) => {
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      if (newPassword.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `كلمة المرور الجديدة يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل` });
      }
      const fullUser = await store.findUserByUsername(req.user.username);
      if (!fullUser || !(await bcrypt.compare(currentPassword, fullUser.password_hash))) {
        return res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة' });
      }
      const hash = await bcrypt.hash(newPassword, 10);
      await store.updateUserPassword(req.user.id, hash);

      // Re-issue fresh cookie (all other sessions are now invalid)
      const freshUser = await store.findUserById(req.user.id);
      const token = await signAuthToken(store, freshUser);
      res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions(req));
      res.json({ ok: true });
    })
  );

  // Courses & Protected Content
  app.get(
    '/api/courses',
    asyncHandler(async (req, res) => {
      const courses = await store.listCoursesWithSummary(req.user);
      const { list, map } = await driveContext();
      res.json({
        courses: courses.map((c) => applyDriveCounts(c, list.filter((l) => Number(l.course_id) === Number(c.id)), map)),
      });
    })
  );

  app.get(
    '/api/courses/:id',
    asyncHandler(async (req, res) => {
      const courseId = Number(req.params.id);
      if (!courseId) return res.status(400).json({ error: 'معرف الكورس غير صالح' });
      const course = await store.getCourseDetail(courseId, req.user);
      if (!course) return res.status(404).json({ error: 'الكورس غير موجود' });
      const { list, map } = await driveContext();
      const urlById = new Map(list.map((l) => [Number(l.id), l.drive_url]));
      course.lessons = course.lessons.map((l) =>
        l.type === 'drive' ? { ...l, drive_info: publicDriveInfo(map[urlById.get(Number(l.id))]) } : l
      );
      res.json({ course });
    })
  );

  // One-click "اطلب تفعيل الكورس" from a logged-in student on a locked course
  app.post(
    '/api/courses/:id/access-request',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (req.user.role !== 'student') return res.status(400).json({ error: 'هذا الطلب متاح للطلاب فقط' });
      const courseId = Number(req.params.id);
      const course = courseId ? await store.getCourseDetail(courseId, req.user) : null;
      if (!course) return res.status(404).json({ error: 'الكورس غير موجود' });
      if (course.access_scope === 'full') return res.json({ ok: true, status: 'approved' });
      try {
        const alreadyPending = (await store.listMyAccessRequests(req.user.id).catch(() => [])).some(
          (r) => Number(r.course_id) === courseId && r.status === 'pending'
        );
        await store.requestCourseAccess(req.user.id, courseId);
        if (!alreadyPending) {
          runInBackground(() => {
            const m = buildAccessRequestNotification({
              user_id: req.user.id,
              course_id: courseId,
              full_name: req.user.full_name,
              username: req.user.username,
              phone: req.user.phone,
              course_title: course.title,
            });
            return notifyAdmins(store, m.text, { reply_markup: m.reply_markup });
          });
        }
      } catch (err) {
        if (err.schemaMissing) return res.status(503).json({ error: 'الخدمة غير مفعّلة بعد — تواصل مع المعلم', detail: err.message });
        throw err;
      }
      res.status(201).json({ ok: true, status: 'pending' });
    })
  );

  app.get(
    '/api/my/access-requests',
    requireAuth,
    asyncHandler(async (req, res) => {
      try {
        res.json({ requests: await store.listMyAccessRequests(req.user.id) });
      } catch {
        res.json({ requests: [] }); // table not created yet → behave as "no requests"
      }
    })
  );

  app.post(
    '/api/lessons/:id/progress',
    requireAuth,
    asyncHandler(async (req, res) => {
      const lessonId = Number(req.params.id);
      const completed = Boolean(req.body?.completed);
      const { lesson, hasAccess } = await store.getLessonWithAccess(lessonId, req.user);
      if (!lesson) return res.status(404).json({ error: 'الدرس غير موجود' });
      if (!hasAccess) return res.status(403).json({ error: 'غير مصرح لك بالوصول لهذا الكورس' });
      await store.toggleLessonProgress(req.user.id, lessonId, completed);
      res.json({ ok: true, completed });
    })
  );

  // Student viewing activity (sent by the video player / PDF viewer every ~20s and on close).
  // Students and assistants are tracked (assistants are shown separately, not in the lesson stats);
  // the teacher previewing lessons isn't.
  app.post(
    '/api/lessons/:id/activity',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (req.user.role !== 'student' && req.user.role !== 'editor') return res.json({ ok: true, tracked: false });
      const lessonId = Number(req.params.id);
      const { lesson, hasAccess } = await store.getLessonWithAccess(lessonId, req.user);
      if (!lesson) return res.status(404).json({ error: 'الدرس غير موجود' });
      if (!hasAccess) return res.status(403).json({ error: 'غير مصرح لك بالوصول لهذا الكورس' });

      await safeTrack('trackLessonActivity', () =>
        store.trackLessonActivity({
          userId: req.user.id,
          lessonId,
          courseId: lesson.course_id,
          opens: req.body?.opened ? 1 : 0,
          seconds: clampInt(req.body?.seconds, 0, 120), // capped per report so stats can't be inflated
          duration: clampInt(req.body?.duration, 0, 24 * 3600),
          position: clampInt(req.body?.position, 0, 24 * 3600),
        })
      );
      res.json({ ok: true, tracked: true });
    })
  );

  // ---- Downloads: a student asks once; when the teacher approves, they can download every lesson that
  // has a download link (or is a Google Drive file) in all the courses they have access to.
  app.post(
    '/api/my/download-request',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (req.user.role !== 'student') return res.json({ ok: true, status: 'approved' });
      const current = req.user.download_status || 'none';
      if (current === 'approved' || current === 'pending') return res.json({ ok: true, status: current });
      try {
        await store.setDownloadStatus(req.user.id, 'pending');
      } catch (err) {
        if (err.schemaMissing) return res.status(503).json({ error: 'التنزيل مش مفعّل لسه — تواصل مع المعلم', detail: err.message });
        throw err;
      }
      runInBackground(() => {
        const m = buildDownloadRequestNotification(req.user);
        return notifyAdmins(store, m.text, { reply_markup: m.reply_markup });
      });
      res.status(201).json({ ok: true, status: 'pending' });
    })
  );

  app.get(
    '/api/lessons/:id/download',
    requireAuth,
    asyncHandler(async (req, res) => {
      const lessonId = Number(req.params.id);
      const { lesson, hasAccess } = await store.getLessonWithAccess(lessonId, req.user);
      if (!lesson) return res.status(404).json({ error: 'الدرس غير موجود' });
      if (!hasAccess) return res.status(403).json({ error: 'غير مصرح لك بالوصول لهذا الكورس' });
      if (!isStaff(req.user) && req.user.download_status !== 'approved') {
        return res.status(403).json({ error: 'محتاج إذن تنزيل من المعلم الأول', needsPermission: true });
      }
      const url = lesson.download_url || (lesson.type === 'drive' ? driveFileDownloadUrl(lesson.drive_url) : null);
      if (!url) return res.status(404).json({ error: 'الدرس ده مفيهوش لينك تنزيل' });
      if (req.user.role === 'student') {
        await safeTrack('trackDownload', () =>
          store.trackLessonActivity({ userId: req.user.id, lessonId, courseId: lesson.course_id, downloads: 1 })
        );
      }
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ url });
    })
  );

  // Browse a Drive-folder lesson inside the platform (instead of Drive's own page).
  // ?folder=<id> opens a sub-folder; it must be inside the lesson's folder.
  app.get(
    '/api/lessons/:id/drive-folder',
    requireAuth,
    asyncHandler(async (req, res) => {
      const { lesson, hasAccess } = await store.getLessonWithAccess(Number(req.params.id), req.user);
      if (!lesson || lesson.type !== 'drive') return res.status(404).json({ error: 'الدرس غير موجود' });
      if (!hasAccess) return res.status(403).json({ error: 'غير مصرح لك بالوصول لهذا الكورس' });
      const rootId = String(lesson.drive_url || '').match(/embeddedfolderview\?id=([^&#]+)/)?.[1];
      if (!rootId) return res.status(400).json({ error: 'الدرس ده مش فولدر' });
      const target = String(req.query.folder || rootId);
      if (!/^[A-Za-z0-9_-]{10,}$/.test(target)) return res.status(400).json({ error: 'فولدر غير صالح' });
      if (!(await folderIsInside(rootId, target))) return res.status(404).json({ error: 'الفولدر ده مش جوه الدرس' });
      const items = await readFolderCached(target);
      if (!items) {
        return res.status(403).json({ error: 'الفولدر ده مش متشارك للكل على جوجل درايف — كلّم المعلم', notPublic: true });
      }
      res.setHeader('Cache-Control', 'private, max-age=120');
      res.json({
        items: items
          .map((it) => ({ id: it.id, name: it.name, type: it.isFolder ? 'folder' : classifyDriveItem(it.name, it.mime) }))
          // folders first, then natural order ("lec 2" before "lec 10")
          .sort((a, b) => (b.type === 'folder') - (a.type === 'folder') || a.name.localeCompare(b.name, undefined, { numeric: true })),
      });
    })
  );

  // Seek-bar preview frames for a YouTube lesson (null when YouTube doesn't provide them)
  app.get(
    '/api/lessons/:id/storyboard',
    requireAuth,
    asyncHandler(async (req, res) => {
      const { lesson, hasAccess } = await store.getLessonWithAccess(Number(req.params.id), req.user);
      if (!lesson || lesson.type !== 'video') return res.status(404).json({ error: 'الدرس غير موجود' });
      if (!hasAccess) return res.status(403).json({ error: 'غير مصرح لك بالوصول لهذا الكورس' });
      const storyboard = await getYouTubeStoryboard(lesson.youtube_id);
      res.setHeader('Cache-Control', storyboard ? 'private, max-age=3600' : 'private, no-store');
      res.json({ storyboard });
    })
  );

  // PDF access: checks the subscription, then returns where the browser should fetch the file from.
  //   Supabase → a signed Storage link valid for 2 minutes (works on Vercel for any file size)
  //   SQLite   → the /stream route below
  // ?download=1 counts a download in the student's stats.
  app.get(
    '/api/pdfs/:lessonId/access',
    requireAuth,
    asyncHandler(async (req, res) => {
      const lessonId = Number(req.params.lessonId);
      const { lesson, hasAccess } = await store.getLessonWithAccess(lessonId, req.user);
      if (!lesson || lesson.type !== 'pdf') return res.status(404).json({ error: 'ملف PDF غير موجود' });
      if (!hasAccess) return res.status(403).json({ error: 'هذا الملف محمي — اطلب الاشتراك من المعلم' });

      if (req.query.download === '1' && req.user.role === 'student') {
        await safeTrack('trackDownload', () =>
          store.trackLessonActivity({ userId: req.user.id, lessonId, courseId: lesson.course_id, downloads: 1 })
        );
      }
      const url = (await store.getPdfAccessUrl(lesson.pdf_filename)) || `/api/pdfs/${lessonId}/stream`;
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ url, filename: lesson.pdf_original_name || `${lesson.title || 'lesson'}.pdf` });
    })
  );

  // Protected PDF Streaming (local mode; on Supabase the browser uses the signed link from /access)
  app.get(
    '/api/pdfs/:lessonId/stream',
    requireAuth,
    asyncHandler(async (req, res) => {
      const lessonId = Number(req.params.lessonId);
      const { lesson, hasAccess } = await store.getLessonWithAccess(lessonId, req.user);
      if (!lesson || lesson.type !== 'pdf') {
        return res.status(404).json({ error: 'ملف PDF غير موجود' });
      }
      if (!hasAccess) {
        return res.status(403).json({ error: 'هذا الملف محمي — اطلب الاشتراك من المعلم' });
      }
      const buffer = await store.getPdfBuffer(lesson.pdf_filename);
      if (!buffer) {
        return res.status(404).json({ error: 'تعذر العثور على الملف في المخزن' });
      }

      // ?download=1 → served as an attachment (downloads are counted in /access, not here)
      const isDownload = req.query.download === '1';
      const fileName = lesson.pdf_original_name || `${lesson.title || 'lesson'}.pdf`;
      const asciiName = fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `${isDownload ? 'attachment' : 'inline'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
      );
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buffer);
    })
  );

  // Public "اطلب من المعلم" Request Submission
  app.post(
    '/api/requests',
    asyncHandler(async (req, res) => {
      const student_name = sanitizeText(req.body?.student_name, 120);
      const phone = sanitizeText(req.body?.phone, 40);
      const course_id = req.body?.course_id ? Number(req.body.course_id) : null;
      const message = sanitizeText(req.body?.message, 600);

      if (!student_name || !phone) {
        return res.status(400).json({ error: 'يرجى كتابة الاسم ورقم الهاتف / الواتساب' });
      }
      if (requestFormLimiter.isLimited(req.ip)) return tooManyAttempts(res, requestFormLimiter, req.ip);
      requestFormLimiter.hit(req.ip);

      const created = await store.createRequest({ student_name, phone, course_id, message });
      res.status(201).json({ request: created });
    })
  );

  // ==================== ADMIN ENDPOINTS ====================
  app.get(
    '/api/admin/overview',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const stats = await store.getAdminStats();
      const admin = await store.findUserByUsername(req.user.username);
      stats.default_admin_password = Boolean(admin && (await bcrypt.compare(DEFAULT_ADMIN_PASSWORD, admin.password_hash)));
      res.json({ stats });
    })
  );

  app.post(
    '/api/admin/courses/upload-cover',
    requireAdmin,
    uploadCover.single('image'),
    asyncHandler(async (req, res) => {
      if (!req.file) return res.status(400).json({ error: 'يرجى اختيار صورة' });
      // Trust the file's bytes, not the name / type the browser sent (blocks SVG / HTML disguised as images)
      const kind = detectImageType(req.file.buffer);
      if (!kind) return res.status(400).json({ error: 'الصورة لازم تكون JPG أو PNG أو WEBP' });
      const filename = `cover-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${kind.ext}`;
      // Supabase: public storage bucket (survives redeploys). SQLite: local data/covers.
      const url = await store.saveCoverImage(req.file.buffer, filename, kind.mime);
      res.status(201).json({ url });
    })
  );

  app.post(
    '/api/admin/courses',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const title = sanitizeText(req.body?.title, 160);
      if (!title) return res.status(400).json({ error: 'عنوان الكورس مطلوب' });

      const course = await store.createCourse({
        title,
        subtitle: sanitizeText(req.body?.subtitle, 220),
        description: sanitizeText(req.body?.description, 2000),
        category: sanitizeText(req.body?.category, 80) || 'عام',
        instructor: sanitizeText(req.body?.instructor, 100) || 'أ. زعبوله',
        cover_theme: ['navy', 'emerald', 'burgundy', 'bronze'].includes(req.body?.cover_theme) ? req.body.cover_theme : 'navy',
        cover_image: safeCoverUrl(req.body?.cover_image),
        price_label: sanitizeText(req.body?.price_label, 80) || 'اطلب من المعلم',
        is_published: req.body?.is_published !== false,
      });
      res.status(201).json({ course });
    })
  );

  app.put(
    '/api/admin/courses/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const courseId = Number(req.params.id);
      const title = sanitizeText(req.body?.title, 160);
      if (!title) return res.status(400).json({ error: 'عنوان الكورس مطلوب' });

      const course = await store.updateCourse(courseId, {
        title,
        subtitle: sanitizeText(req.body?.subtitle, 220),
        description: sanitizeText(req.body?.description, 2000),
        category: sanitizeText(req.body?.category, 80) || 'عام',
        instructor: sanitizeText(req.body?.instructor, 100) || 'أ. زعبوله',
        cover_theme: ['navy', 'emerald', 'burgundy', 'bronze'].includes(req.body?.cover_theme) ? req.body.cover_theme : 'navy',
        cover_image: safeCoverUrl(req.body?.cover_image),
        price_label: sanitizeText(req.body?.price_label, 80) || 'اطلب من المعلم',
        is_published: req.body?.is_published !== false,
      });
      res.json({ course });
    })
  );

  app.delete(
    '/api/admin/courses/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      await store.deleteCourse(Number(req.params.id));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/courses/:id/videos',
    requireStaff,
    asyncHandler(async (req, res) => {
      const course_id = Number(req.params.id);
      const title = sanitizeText(req.body?.title, 160);
      const youtubeUrl = sanitizeText(req.body?.youtube_url, 400);
      const youtube_id = extractYouTubeId(youtubeUrl);

      if (!title) return res.status(400).json({ error: 'عنوان الفيديو مطلوب' });
      if (!youtube_id) return res.status(400).json({ error: 'رابط اليوتيوب غير صحيح — يرجى لصق رابط فيديو يوتيوب صالح' });
      const download_url = normalizeDownloadUrl(req.body?.download_url);
      if (download_url === null) return res.status(400).json({ error: 'لينك التنزيل غير صحيح — الصق لينك جوجل درايف أو أي لينك يبدأ بـ https' });

      const section_id = await resolveSectionId(course_id, req.body?.section_id);
      if (section_id === false) return res.status(400).json({ error: 'الفولدر غير موجود في هذا الكورس' });

      const lesson = await store.createLesson({
        course_id,
        section_id,
        title,
        description: sanitizeText(req.body?.description, 1000),
        type: 'video',
        youtube_id,
        duration_label: sanitizeText(req.body?.duration_label, 60) || 'فيديو شرح',
        download_url,
      });
      res.status(201).json({ lesson });
    })
  );

  // Google Drive lesson: any Drive file (video / PDF / image…), folder, or Google Docs/Sheets/Slides/Forms link
  app.post(
    '/api/admin/courses/:id/drive',
    requireStaff,
    asyncHandler(async (req, res) => {
      const course_id = Number(req.params.id);
      const title = sanitizeText(req.body?.title, 160);
      const drive = parseGoogleDriveUrl(sanitizeText(req.body?.drive_url, 600));

      if (!title) return res.status(400).json({ error: 'عنوان الدرس مطلوب' });
      if (!drive) {
        return res.status(400).json({ error: 'رابط Google Drive غير صحيح — الصق رابط ملف أو مجلد من درايف أو مستند Google' });
      }

      const section_id = await resolveSectionId(course_id, req.body?.section_id);
      if (section_id === false) return res.status(400).json({ error: 'الفولدر غير موجود في هذا الكورس' });

      const defaultLabel = { file: 'ملف من Google Drive', folder: 'مجلد Google Drive', doc: 'مستند Google' }[drive.kind];
      try {
        const lesson = await store.createLesson({
          course_id,
          section_id,
          title,
          description: sanitizeText(req.body?.description, 1000),
          type: 'drive',
          drive_url: drive.embedUrl,
          duration_label: sanitizeText(req.body?.duration_label, 60) || defaultLabel,
        });
        let drive_info = null;
        try {
          drive_info = publicDriveInfo((await refreshDriveInfo(store, [drive.embedUrl]))[drive.embedUrl]);
        } catch {
          drive_info = null;
        }
        res.status(201).json({ lesson: { ...lesson, drive_info } });
      } catch (err) {
        if (/drive_url|lessons_type_check|check constraint/i.test(err.message)) {
          return res.status(503).json({ error: 'دروس Google Drive غير مفعّلة بعد — شغّل ملف supabase/schema.sql في Supabase SQL Editor' });
        }
        throw err;
      }
    })
  );

  // Large-PDF upload, step 1: get a one-time signed upload link (Supabase).
  // { direct: false } means local mode — the dashboard then uses the multipart route below.
  app.post(
    '/api/admin/courses/:id/pdfs/upload-url',
    requireStaff,
    asyncHandler(async (_req, res) => {
      const target = await store.createPdfUploadUrl();
      res.json(target ? { direct: true, ...target } : { direct: false });
    })
  );

  // Large-PDF upload, step 2: after the browser PUT the file to Storage, create the lesson.
  app.post(
    '/api/admin/courses/:id/pdfs/register',
    requireStaff,
    asyncHandler(async (req, res) => {
      const course_id = Number(req.params.id);
      const title = sanitizeText(req.body?.title, 160);
      const filename = String(req.body?.filename || '');
      const originalName = sanitizeText(req.body?.original_name, 200) || `${title}.pdf`;
      if (!title) return res.status(400).json({ error: 'عنوان ملف الـ PDF مطلوب' });
      if (!/^\d+-[a-z0-9]+\.pdf$/.test(filename)) return res.status(400).json({ error: 'اسم الملف غير صالح' });
      const section_id = await resolveSectionId(course_id, req.body?.section_id);
      if (section_id === false) return res.status(400).json({ error: 'الفولدر غير موجود في هذا الكورس' });

      const info = await store.getPdfFileInfo(filename);
      if (!info) return res.status(400).json({ error: 'لم يكتمل رفع الملف — حاول مرة أخرى' });
      if (info.mimetype && info.mimetype !== 'application/pdf') {
        await store.removePdfFiles([filename]);
        return res.status(400).json({ error: 'يُسمح برفع ملفات PDF فقط' });
      }
      if (info.size > MAX_PDF_BYTES) {
        await store.removePdfFiles([filename]);
        return res.status(413).json({ error: 'حجم الملف أكبر من الحد المسموح (50 MB)' });
      }

      const sizeKb = Math.max(1, Math.round(info.size / 1024));
      const sizeLabel = sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`;
      const lesson = await store.createLesson({
        course_id,
        section_id,
        title,
        description: sanitizeText(req.body?.description, 1000),
        type: 'pdf',
        duration_label: `PDF • ${sizeLabel}`,
        pdf_filename: filename,
        pdf_original_name: originalName,
        pdf_size: info.size,
      });
      res.status(201).json({ lesson });
    })
  );

  app.post(
    '/api/admin/courses/:id/pdfs',
    requireStaff,
    upload.single('file'),
    asyncHandler(async (req, res) => {
      const course_id = Number(req.params.id);
      const title = sanitizeText(req.body?.title, 160);
      if (!title) return res.status(400).json({ error: 'عنوان ملف الـ PDF مطلوب' });
      if (!req.file) return res.status(400).json({ error: 'يرجى اختيار ملف PDF للرفع' });
      const section_id = await resolveSectionId(course_id, req.body?.section_id);
      if (section_id === false) return res.status(400).json({ error: 'الفولدر غير موجود في هذا الكورس' });

      const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
      const saved = await store.savePdfFile(req.file.buffer, originalName);
      const sizeKb = Math.max(1, Math.round(saved.size / 1024));
      const sizeLabel = sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`;

      const lesson = await store.createLesson({
        course_id,
        section_id,
        title,
        description: sanitizeText(req.body?.description, 1000),
        type: 'pdf',
        duration_label: `PDF • ${sizeLabel}`,
        pdf_filename: saved.filename,
        pdf_original_name: originalName,
        pdf_size: saved.size,
      });
      res.status(201).json({ lesson });
    })
  );

  // Re-read every Drive link now (e.g. after adding files to a Drive folder)
  app.post(
    '/api/admin/drive-info/refresh',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const list = await store.listDriveLessons();
      const map = await refreshDriveInfo(store, list.map((l) => l.drive_url));
      const infos = list.map((l) => map[l.drive_url]).filter(Boolean);
      res.json({
        checked: list.length,
        notPublic: infos.filter((i) => i.public === false).length,
        failed: infos.filter((i) => i.failed).length,
      });
    })
  );

  // ---- Course folders (sections): "Chapter 5", "Week 3"… ----
  app.post(
    '/api/admin/courses/:id/sections',
    requireStaff,
    asyncHandler(async (req, res) => {
      const courseId = Number(req.params.id);
      const title = sanitizeText(req.body?.title, 120);
      if (!title) return res.status(400).json({ error: 'اسم الفولدر مطلوب' });
      if (!(await store.getCourseDetail(courseId, req.user))) return res.status(404).json({ error: 'الكورس غير موجود' });
      // parent_id: create it inside another folder of the same course
      const parentId = await resolveSectionId(courseId, req.body?.parent_id);
      if (parentId === false) return res.status(400).json({ error: 'الفولدر الأب غير موجود في هذا الكورس' });
      try {
        res.status(201).json({ section: await store.createSection(courseId, title, parentId) });
      } catch (err) {
        if (err.schemaMissing) {
          return res.status(503).json({ error: 'الفولدرات غير مفعّلة بعد — شغّل ملف supabase/schema.sql في Supabase SQL Editor' });
        }
        throw err;
      }
    })
  );

  app.put(
    '/api/admin/sections/:id',
    requireOrganizer,
    asyncHandler(async (req, res) => {
      const title = sanitizeText(req.body?.title, 120);
      if (!title) return res.status(400).json({ error: 'اسم الفولدر مطلوب' });
      if (!(await store.getSection(Number(req.params.id)))) return res.status(404).json({ error: 'الفولدر غير موجود' });
      await store.renameSection(Number(req.params.id), title);
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/sections/:id',
    requireOrganizer,
    asyncHandler(async (req, res) => {
      if (!(await store.getSection(Number(req.params.id)))) return res.status(404).json({ error: 'الفولدر غير موجود' });
      await store.deleteSection(Number(req.params.id));
      res.json({ ok: true });
    })
  );

  // Move a folder up / down
  app.post(
    '/api/admin/sections/:id/move',
    requireOrganizer,
    asyncHandler(async (req, res) => {
      const section = await store.getSection(Number(req.params.id));
      if (!section) return res.status(404).json({ error: 'الفولدر غير موجود' });
      const course = await store.getCourseDetail(Number(section.course_id), req.user);
      const parentOf = (s) => (s.parent_id == null ? null : Number(s.parent_id));
      const siblings = (course.sections || []).filter((s) => parentOf(s) === parentOf(section));
      const ordered = moveInList(siblings, section.id, req.body?.direction);
      if (ordered) await store.setSectionOrders(ordered.map((s, i) => ({ id: s.id, sort_order: i + 1 })));
      res.json({ ok: true });
    })
  );

  // Move a folder inside another folder of the same course (parent_id: null → top level); it goes to the end there
  app.put(
    '/api/admin/sections/:id/parent',
    requireOrganizer,
    asyncHandler(async (req, res) => {
      const section = await store.getSection(Number(req.params.id));
      if (!section) return res.status(404).json({ error: 'الفولدر غير موجود' });
      const courseId = Number(section.course_id);
      const parentId = await resolveSectionId(courseId, req.body?.parent_id);
      if (parentId === false) return res.status(400).json({ error: 'الفولدر اللي هتنقل له مش موجود في نفس الكورس' });
      const course = await store.getCourseDetail(courseId, req.user);
      const sections = course.sections || [];
      // can't go inside itself or one of its own sub-folders
      if (parentId != null) {
        const inside = new Set([Number(section.id)]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const s of sections) {
            if (s.parent_id != null && inside.has(Number(s.parent_id)) && !inside.has(Number(s.id))) {
              inside.add(Number(s.id));
              grew = true;
            }
          }
        }
        if (inside.has(Number(parentId))) return res.status(400).json({ error: 'مينفعش تنقل الفولدر جوه نفسه أو جوه فولدر من اللي جواه' });
      }
      const siblings = sections.filter((s) => (s.parent_id == null ? null : Number(s.parent_id)) === (parentId ?? null) && Number(s.id) !== Number(section.id));
      const maxOrder = Math.max(0, ...siblings.map((s) => Number(s.sort_order) || 0));
      await store.setSectionParent(Number(section.id), parentId ?? null, maxOrder + 1);
      res.json({ ok: true });
    })
  );

  // Put a lesson in a folder (section_id: null → "بدون فولدر"); it goes to the end of that folder
  app.put(
    '/api/admin/lessons/:id/section',
    requireOrganizer,
    asyncHandler(async (req, res) => {
      const { lesson } = await store.getLessonWithAccess(Number(req.params.id), req.user);
      if (!lesson) return res.status(404).json({ error: 'الدرس غير موجود' });
      const section_id = await resolveSectionId(Number(lesson.course_id), req.body?.section_id);
      if (section_id === false) return res.status(400).json({ error: 'الفولدر غير موجود في هذا الكورس' });
      const course = await store.getCourseDetail(Number(lesson.course_id), req.user);
      const maxOrder = Math.max(0, ...course.lessons.map((l) => Number(l.sort_order) || 0));
      await store.setLessonSection(lesson.id, section_id, maxOrder + 1);
      res.json({ ok: true });
    })
  );

  // Move a lesson up / down inside its folder
  app.post(
    '/api/admin/lessons/:id/move',
    requireOrganizer,
    asyncHandler(async (req, res) => {
      const { lesson } = await store.getLessonWithAccess(Number(req.params.id), req.user);
      if (!lesson) return res.status(404).json({ error: 'الدرس غير موجود' });
      const course = await store.getCourseDetail(Number(lesson.course_id), req.user);
      const group = course.lessons.filter((l) => (l.section_id ?? null) === (lesson.section_id ?? null));
      const ordered = moveInList(group, lesson.id, req.body?.direction);
      if (ordered) {
        // keep the folder's slots, just reorder who sits in them
        const slots = group.map((l) => Number(l.sort_order) || 0).sort((a, b) => a - b);
        const distinct = new Set(slots).size === slots.length;
        await store.setLessonOrders(ordered.map((l, i) => ({ id: l.id, sort_order: distinct ? slots[i] : i + 1 })));
      }
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/lessons/:id',
    requireOrganizer,
    asyncHandler(async (req, res) => {
      await store.deleteLesson(Number(req.params.id));
      res.json({ ok: true });
    })
  );

  // "I'm still here" — sent every minute while the site is open (assistants), so the admin sees who's online.
  // Written at most once a minute per user per server instance.
  const lastSeenWrites = new Map();
  app.post(
    '/api/me/ping',
    requireAuth,
    asyncHandler(async (req, res) => {
      const now = Date.now();
      if (req.user.role === 'editor' && now - (lastSeenWrites.get(req.user.id) || 0) > 50_000) {
        lastSeenWrites.set(req.user.id, now);
        await store.touchLastSeen(req.user.id).catch(() => {});
      }
      res.json({ ok: true, can_organize: canOrganize(req.user) });
    })
  );

  // Every YouTube video of every course (title + link) — the admin copies them per course to share
  app.get(
    '/api/admin/youtube-links',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const lessons = await store.listYoutubeLessons();
      res.json({
        lessons: lessons.map((l) => ({
          id: l.id,
          course_id: l.course_id,
          title: l.title,
          section_id: l.section_id ?? null,
          sort_order: l.sort_order,
          url: `https://www.youtube.com/watch?v=${encodeURIComponent(l.youtube_id)}`,
        })),
      });
    })
  );

  // Every folder of every course — used when opening specific folders for a student
  app.get(
    '/api/admin/folders',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json({ folders: await store.listAllSections() });
    })
  );

  // Keeps only ids of folders that exist
  async function filterExistingSectionIds(ids) {
    if (!Array.isArray(ids)) return undefined;
    const known = new Set((await store.listAllSections()).map((s) => Number(s.id)));
    return [...new Set(ids.map(Number))].filter((id) => known.has(id));
  }

  // [{ course_id, paid, amount }] from the student form → only existing courses, sane amounts
  async function cleanPayments(raw) {
    if (!Array.isArray(raw)) return undefined;
    const courseIds = await store.filterExistingCourseIds(raw.map((p) => p?.course_id));
    const seen = new Set();
    const out = [];
    for (const p of raw) {
      const cid = Number(p?.course_id);
      if (!courseIds.includes(cid) || seen.has(cid)) continue;
      seen.add(cid);
      // "١٬٥٠٠ ج" → 1500; negative → 0
      const digits = String(p?.amount ?? 0).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[^\d.-]/g, '');
      const amount = Math.round(Math.min(10_000_000, Math.max(0, Number(digits) || 0)) * 100) / 100;
      out.push({ course_id: cid, paid: Boolean(p?.paid), amount: p?.paid ? amount : 0 });
    }
    return out;
  }

  async function saveStudentPayments(studentId, payments) {
    if (!payments) return;
    try {
      await store.setStudentPayments(studentId, payments);
    } catch (err) {
      if (err.schemaMissing) {
        const e = new Error('حفظ المدفوعات محتاج تشغيل ملف supabase/schema.sql في Supabase SQL Editor (باقي البيانات اتحفظت)');
        e.status = 503;
        throw e;
      }
      throw err;
    }
  }

  async function saveStudentFolders(studentId, sectionIds) {
    if (!sectionIds) return;
    try {
      await store.setStudentSections(studentId, sectionIds);
    } catch (err) {
      if (err.schemaMissing) {
        const e = new Error('تفعيل فولدرات معينة محتاج تشغيل ملف supabase/schema.sql في Supabase SQL Editor');
        e.status = 503;
        throw e;
      }
      throw err;
    }
  }

  // Admin Student Management
  app.get(
    '/api/admin/students',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const students = await store.listStudents();
      res.json({ students });
    })
  );

  app.post(
    '/api/admin/students',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const full_name = sanitizeText(req.body?.full_name, 120);
      const username = sanitizeText(req.body?.username, 80).replace(/\s+/g, '');
      const phone = sanitizeText(req.body?.phone, 40);
      const password = String(req.body?.password || '');
      const notes = sanitizeText(req.body?.notes, 500);
      const course_ids = await store.filterExistingCourseIds(Array.isArray(req.body?.course_ids) ? req.body.course_ids : []);

      if (!full_name || !username || password.length < MIN_PASSWORD_LENGTH) {
        return res
          .status(400)
          .json({ error: `يرجى إدخال اسم الطالب، اسم المستخدم، وكلمة مرور (${MIN_PASSWORD_LENGTH} أحرف على الأقل)` });
      }

      const existing = await store.findUserByUsername(username);
      if (existing) {
        return res.status(409).json({ error: 'اسم المستخدم مسجل بالفعل — اختر اسماً آخر' });
      }

      const section_ids = await filterExistingSectionIds(req.body?.section_ids);
      const student = await store.createStudent({ full_name, username, phone, password, notes, course_ids });
      await saveStudentFolders(student.id, section_ids);
      const payments = await cleanPayments(req.body?.payments);
      await saveStudentPayments(student.id, payments);
      res.status(201).json({ student: { ...student, section_ids: section_ids || [], payments: payments || [] } });
    })
  );

  app.put(
    '/api/admin/students/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const studentId = Number(req.params.id);
      const full_name = sanitizeText(req.body?.full_name, 120);
      if (!full_name) return res.status(400).json({ error: 'اسم الطالب مطلوب' });

      const password = req.body?.password ? String(req.body.password) : '';
      if (password && password.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `كلمة المرور يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل` });
      }

      await store.updateStudent(studentId, {
        full_name,
        phone: sanitizeText(req.body?.phone, 40),
        is_active: req.body?.is_active !== false,
        notes: sanitizeText(req.body?.notes, 500),
        password: password || undefined,
        course_ids: Array.isArray(req.body?.course_ids) ? await store.filterExistingCourseIds(req.body.course_ids) : undefined,
      });
      await saveStudentFolders(studentId, await filterExistingSectionIds(req.body?.section_ids));
      await saveStudentPayments(studentId, await cleanPayments(req.body?.payments));
      res.json({ ok: true });
    })
  );

  // Quick paid / not paid from the student card (payments only — the full list for that student)
  app.put(
    '/api/admin/students/:id/payments',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const studentId = Number(req.params.id);
      const payments = await cleanPayments(req.body?.payments);
      if (!payments) return res.status(400).json({ error: 'بيانات الدفع ناقصة' });
      const student = (await store.listStudents()).find((s) => Number(s.id) === studentId);
      if (!student) return res.status(404).json({ error: 'الطالب مش موجود' });
      await saveStudentPayments(studentId, payments);
      res.json({ ok: true, payments });
    })
  );

  // Course unlock requests ("اطلب تفعيل الكورس")
  app.get(
    '/api/admin/access-requests',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      try {
        res.json({ requests: await store.listPendingAccessRequests() });
      } catch (err) {
        res.json({ requests: [], setupNeeded: true, detail: err.message });
      }
    })
  );

  app.put(
    '/api/admin/access-requests/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const status = String(req.body?.status || '');
      if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'حالة غير صالحة' });
      const ok = await store.resolveAccessRequest(Number(req.params.id), status);
      if (!ok) return res.status(404).json({ error: 'الطلب غير موجود' });
      res.json({ ok: true, status });
    })
  );

  app.put(
    '/api/admin/students/:id/download',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const status = String(req.body?.status || '');
      if (!['none', 'pending', 'approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'حالة غير صالحة' });
      try {
        const ok = await store.setDownloadStatus(Number(req.params.id), status);
        if (!ok) return res.status(404).json({ error: 'الطالب غير موجود' });
      } catch (err) {
        if (err.schemaMissing) return res.status(503).json({ error: 'التنزيل مش مفعّل لسه — شغّل ملف supabase/schema.sql في Supabase SQL Editor' });
        throw err;
      }
      res.json({ ok: true, status });
    })
  );

  app.put(
    '/api/admin/lessons/:id/download-url',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const url = normalizeDownloadUrl(req.body?.download_url);
      if (url === null) return res.status(400).json({ error: 'لينك التنزيل غير صحيح — الصق لينك جوجل درايف أو أي لينك يبدأ بـ https' });
      try {
        const ok = await store.setLessonDownloadUrl(Number(req.params.id), url);
        if (!ok) return res.status(404).json({ error: 'الدرس غير موجود' });
      } catch (err) {
        if (err.schemaMissing) return res.status(503).json({ error: 'التنزيل مش مفعّل لسه — شغّل ملف supabase/schema.sql في Supabase SQL Editor' });
        throw err;
      }
      res.json({ ok: true, download_url: url });
    })
  );

  // Approve / reject a self-registered student (or move them back to pending)
  app.put(
    '/api/admin/students/:id/approval',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const status = String(req.body?.status || '');
      if (!APPROVAL_STATUSES.includes(status)) return res.status(400).json({ error: 'حالة غير صالحة' });
      const ok = await store.setStudentApproval(Number(req.params.id), status);
      if (!ok) return res.status(404).json({ error: 'الطالب غير موجود' });
      res.json({ ok: true, status });
    })
  );

  app.delete(
    '/api/admin/students/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      await store.deleteStudent(Number(req.params.id));
      res.json({ ok: true });
    })
  );

  // Admin Analytics — who logs in / watches the most, and how much of each lesson
  app.get(
    '/api/admin/analytics',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      try {
        res.json(await store.getAnalyticsOverview());
      } catch (err) {
        res.status(503).json({ error: 'الإحصائيات غير مفعّلة بعد — شغّل ملف supabase/schema.sql في Supabase SQL Editor', detail: err.message });
      }
    })
  );

  app.get(
    '/api/admin/analytics/students/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const lessons = await store.getStudentAnalytics(Number(req.params.id));
      res.json({ lessons });
    })
  );

  // Admin Requests ("اطلب من المعلم")
  app.get(
    '/api/admin/requests',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const requests = await store.listRequests();
      res.json({ requests });
    })
  );

  app.patch(
    '/api/admin/requests/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const status = req.body?.status;
      if (!['pending', 'approved', 'rejected'].includes(status)) {
        return res.status(400).json({ error: 'حالة الطلب غير صالحة' });
      }
      await store.updateRequestStatus(Number(req.params.id), status);
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/requests/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      await store.deleteRequest(Number(req.params.id));
      res.json({ ok: true });
    })
  );

  // ==================== ASSISTANT ACCOUNTS (role "editor") ====================
  // Only the admin creates them. An assistant can open every course and add videos, Drive links,
  // PDFs and folders — no deleting, no editing courses, no students, no settings.
  app.get(
    '/api/admin/editors',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      try {
        const editors = await store.listEditors();
        // what each assistant watched (same data as a student's analytics)
        const withActivity = await Promise.all(
          editors.map(async (ed) => {
            const rows = await store.getStudentAnalytics(ed.id).catch(() => []);
            const latest = rows.reduce((a, r) => (!a || toTime(r.last_activity_at) > toTime(a.last_activity_at) ? r : a), null);
            return {
              ...ed,
              total_seconds: rows.reduce((sum, r) => sum + Number(r.seconds_spent || 0), 0),
              lessons_opened: rows.length,
              last_activity_at: latest?.last_activity_at || null,
              last_lesson_title: latest?.lesson_title || '',
              last_course_title: latest?.course_title || '',
              // the site pings every minute while it's open
              online: Boolean(ed.is_active) && Date.now() - toTime(ed.last_seen_at) < 150_000,
              // the player reports every 20s, so recent activity = watching right now
              watching_now: Boolean(latest) && Date.now() - toTime(latest.last_activity_at) < 90_000,
            };
          })
        );
        res.json({ editors: withActivity, server_time: new Date().toISOString() });
      } catch (err) {
        res.json({ editors: [], detail: err.message });
      }
    })
  );

  app.post(
    '/api/admin/editors',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const full_name = sanitizeText(req.body?.full_name, 120);
      const username = sanitizeText(req.body?.username, 80).replace(/\s+/g, '');
      const phone = sanitizeText(req.body?.phone, 40);
      const password = String(req.body?.password || '');
      if (!full_name) return res.status(400).json({ error: 'اكتب اسم المساعد' });
      if (!USERNAME_RE.test(username)) {
        return res.status(400).json({ error: 'اسم المستخدم من 3 إلى 30 حرف إنجليزي أو أرقام (بدون مسافات)' });
      }
      if (password.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `كلمة المرور يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل` });
      }
      if (await store.findUserByUsername(username)) return res.status(409).json({ error: 'اسم المستخدم ده مستخدم قبل كده' });
      try {
        res.status(201).json({ editor: await store.createEditor({ full_name, username, phone, password }) });
      } catch (err) {
        if (err.schemaMissing) {
          return res.status(503).json({ error: 'حسابات المساعدين مش مفعّلة لسه — شغّل ملف supabase/schema.sql في Supabase SQL Editor' });
        }
        if (/duplicate|unique/i.test(err.message)) return res.status(409).json({ error: 'اسم المستخدم ده مستخدم قبل كده' });
        throw err;
      }
    })
  );

  app.put(
    '/api/admin/editors/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const full_name = sanitizeText(req.body?.full_name, 120);
      const password = req.body?.password ? String(req.body.password) : '';
      if (!full_name) return res.status(400).json({ error: 'اكتب اسم المساعد' });
      if (password && password.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `كلمة المرور يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل` });
      }
      const ok = await store.updateEditor(Number(req.params.id), {
        full_name,
        phone: sanitizeText(req.body?.phone, 40),
        is_active: req.body?.is_active !== false,
        password: password || undefined,
      });
      if (!ok) return res.status(404).json({ error: 'الحساب غير موجود' });
      res.json({ ok: true });
    })
  );

  // Allow / stop an assistant organizing content (move / reorder / delete folders and lessons)
  app.put(
    '/api/admin/editors/:id/organize',
    requireAdmin,
    asyncHandler(async (req, res) => {
      try {
        const ok = await store.setEditorOrganize(Number(req.params.id), req.body?.can_organize === true);
        if (!ok) return res.status(404).json({ error: 'الحساب غير موجود' });
        res.json({ ok: true });
      } catch (err) {
        if (err.schemaMissing) {
          return res.status(503).json({ error: 'صلاحية التنظيم محتاجة تشغيل ملف supabase/schema.sql في Supabase SQL Editor' });
        }
        throw err;
      }
    })
  );

  app.delete(
    '/api/admin/editors/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      if (!(await store.deleteEditor(Number(req.params.id)))) return res.status(404).json({ error: 'الحساب غير موجود' });
      res.json({ ok: true });
    })
  );

  // ==================== TELEGRAM BOT ====================
  // Telegram calls this for every message / button press (registered by "ربط تيليجرام" below).
  app.post(
    '/api/telegram/webhook',
    asyncHandler(async (req, res) => {
      if (!telegramEnabled() || !sameSecret(req.get('x-telegram-bot-api-secret-token'), webhookSecret())) {
        return res.status(401).json({ error: 'unauthorized' });
      }
      try {
        await handleTelegramUpdate(store, req.body || {});
      } catch (err) {
        console.error('[Telegram webhook]', err);
      }
      res.json({ ok: true }); // always 200, otherwise Telegram keeps re-sending the same update
    })
  );

  const publicBaseUrl = (req) => {
    if (process.env.PUBLIC_SITE_URL) return process.env.PUBLIC_SITE_URL.replace(/\/+$/, '');
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
    return `${req.protocol}://${req.get('host')}`;
  };

  app.get(
    '/api/admin/telegram',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      if (!telegramEnabled()) return res.json({ configured: false, chats: [] });
      const chats = await getAdminChats(store);
      try {
        const [me, hook] = await Promise.all([tg('getMe'), tg('getWebhookInfo')]);
        res.json({
          configured: true,
          bot: { username: me.username, name: me.first_name },
          webhook: { url: hook.url || '', pending: hook.pending_update_count || 0, lastError: hook.last_error_message || '' },
          chats,
        });
      } catch (err) {
        res.json({ configured: true, error: `التوكن غير صحيح أو تيليجرام مش متاح: ${err.message}`, chats });
      }
    })
  );

  // Registers the webhook and returns a one-time t.me link that links the teacher's Telegram account
  app.post(
    '/api/admin/telegram/link',
    requireAdmin,
    asyncHandler(async (req, res) => {
      if (!telegramEnabled()) return res.status(400).json({ error: 'أضف TELEGRAM_BOT_TOKEN في إعدادات السيرفر الأول' });
      const base = publicBaseUrl(req);
      if (!base.startsWith('https://')) {
        return res.status(400).json({ error: 'تيليجرام بيحتاج رابط https — اربط البوت من الموقع المرفوع (Vercel) مش من الجهاز المحلي' });
      }
      try {
        await tg('setWebhook', {
          url: `${base}/api/telegram/webhook`,
          secret_token: webhookSecret(),
          allowed_updates: ['message', 'callback_query'],
          max_connections: 5,
        });
        await tg('setMyCommands', { commands: BOT_COMMANDS });
        const me = await tg('getMe');
        const code = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
        await store.setSetting(LINK_CODE_KEY, `${code}:${Date.now() + 15 * 60 * 1000}`);
        res.json({ url: `https://t.me/${me.username}?start=${code}`, bot: me.username });
      } catch (err) {
        res.status(502).json({ error: `تعذر الاتصال بتيليجرام: ${err.message}` });
      }
    })
  );

  app.delete(
    '/api/admin/telegram/chats/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const chats = (await getAdminChats(store)).filter((c) => String(c.id) !== String(req.params.id));
      await saveAdminChats(store, chats);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/telegram/test',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const sent = await notifyAdmins(store, `👋 رسالة تجربة من لوحة الأدمن — البوت شغّال.\n(${escapeHtml(req.user.full_name || req.user.username)})`);
      if (!sent) return res.status(400).json({ error: 'مفيش حساب تيليجرام مربوط، أو الإرسال فشل' });
      res.json({ ok: true, sent });
    })
  );

  // Login history for the admin panel (?flagged=1 → suspicious only, ?username=…)
  app.get(
    '/api/admin/login-events',
    requireAdmin,
    asyncHandler(async (req, res) => {
      try {
        const events = await store.listLoginEvents({
          limit: Math.min(200, Number(req.query.limit) || 50),
          username: req.query.username ? String(req.query.username) : undefined,
          flaggedOnly: req.query.flagged === '1',
        });
        res.json({ events });
      } catch (err) {
        res.json({ events: [], setupNeeded: Boolean(err.schemaMissing), detail: err.message });
      }
    })
  );

  // Admin Settings
  app.put(
    '/api/admin/settings',
    requireAdmin,
    asyncHandler(async (req, res) => {
      await store.updateSettings({
        platform_name: sanitizeText(req.body?.platform_name, 80) || 'زعبوله',
        teacher_name: sanitizeText(req.body?.teacher_name, 80) || 'أ. زعبوله',
        teacher_whatsapp: sanitizeText(req.body?.teacher_whatsapp, 40),
        teacher_phone: sanitizeText(req.body?.teacher_phone, 40),
        request_banner_text: sanitizeText(req.body?.request_banner_text, 400),
        single_device_lock: req.body?.single_device_lock === false || req.body?.single_device_lock === '0' ? '0' : '1',
      });
      const settings = await store.getPublicSettings();
      res.json({ settings });
    })
  );

  // Error handler
  app.use((err, _req, res, _next) => {
    // Upload validation errors (wrong file type / too large) are client errors, not server crashes
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'حجم الملف أكبر من الحد المسموح' : err.message;
      return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: msg });
    }
    if (err.isUploadValidation) {
      return res.status(400).json({ error: err.message });
    }
    console.error('[API Error]', err);
    const status = Number(err.status || err.statusCode) || 500;
    // body-parser errors (bad JSON / too large) are the client's; anything else unexpected stays private
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'بيانات غير صالحة' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'حجم البيانات أكبر من المسموح' });
    res.status(status).json({ error: status >= 500 && !err.expose && !err.status ? 'حدث خطأ في الخادم — حاول مرة تانية' : err.message });
  });

  return app;
}
