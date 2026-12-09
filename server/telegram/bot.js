// Telegram bot for the teacher: approve students & course requests, add videos / Drive links / PDFs,
// see who logged in (when, where from, which device) and get alerted about suspicious activity.
// Telegram calls POST /api/telegram/webhook for every message or button press.
import { extractYouTubeId, parseGoogleDriveUrl } from '../utils.js';
import { folderPaths } from '../folderAccess.js';
import {
  ADMIN_CHATS_KEY,
  LINK_CODE_KEY,
  MAX_BOT_DOWNLOAD,
  NOTIFY_LOGINS_KEY,
  downloadTelegramFile,
  escapeHtml,
  formatTime,
  getAdminChats,
  isAdminChat,
  placeLabel,
  saveAdminChats,
  sendMessage,
  startOfTodayIso,
  tg,
} from './api.js';
import { reasonLabel } from '../security.js';
import { refreshDriveInfo } from '../driveInfo.js';

const ADMIN = { id: 0, role: 'admin' }; // reads courses the way the admin panel does (drafts included)
const STATE_KEY = (chatId) => `telegram_state:${chatId}`;
const MAX_PDF_BYTES = 50 * 1024 * 1024;

export const BOT_COMMANDS = [
  { command: 'menu', description: 'القائمة الرئيسية' },
  { command: 'add', description: 'إضافة فيديو / لينك درايف / PDF' },
  { command: 'pending', description: 'طلبات الحسابات الجديدة' },
  { command: 'requests', description: 'طلبات تفعيل الكورسات' },
  { command: 'logins', description: 'آخر تسجيلات الدخول (أو /logins اسم_المستخدم)' },
  { command: 'alerts', description: 'الحركات المشبوهة' },
  { command: 'students', description: 'الطلاب والبحث عنهم' },
  { command: 'stats', description: 'نظرة عامة' },
  { command: 'done', description: 'إنهاء وضع الإضافة' },
];

// ---------- small helpers ----------
const recentUpdates = new Set(); // Telegram may retry an update — never process it twice
function alreadySeen(updateId) {
  if (updateId === undefined) return false;
  if (recentUpdates.has(updateId)) return true;
  recentUpdates.add(updateId);
  if (recentUpdates.size > 300) recentUpdates.delete(recentUpdates.values().next().value);
  return false;
}

const short = (s, n = 40) => {
  const t = String(s || '');
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const kb = (rows) => ({ inline_keyboard: rows.filter((r) => r && r.length) });
const btn = (text, data) => ({ text, callback_data: data });

async function getState(store, chatId) {
  try {
    const s = JSON.parse((await store.getSettingFresh(STATE_KEY(chatId), '')) || '{}');
    return s && typeof s === 'object' ? s : {};
  } catch {
    return {};
  }
}
const setState = (store, chatId, state) => store.setSetting(STATE_KEY(chatId), JSON.stringify(state || {}));

function pdfTitleFromName(name) {
  return (
    String(name || '')
      .replace(/\.pdf$/i, '')
      .replace(/[_]+/g, ' ')
      .trim()
      .slice(0, 160) || 'ملف PDF'
  );
}

async function youtubeTitle(id) {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return '';
    return String((await res.json()).title || '').slice(0, 160);
  } catch {
    return '';
  }
}

// ---------- screens ----------
async function homeScreen(store) {
  const notify = (await store.getSettingFresh(NOTIFY_LOGINS_KEY, '0')) === '1';
  const stats = await store.getAdminStats();
  let reqCount = 0;
  try {
    reqCount = (await store.listPendingAccessRequests()).length;
  } catch {
    reqCount = 0;
  }
  return {
    text: '🎓 <b>لوحة تحكم منصة زعبوله</b>\nاختار اللي عايزه، أو ابعتلي على طول لينك يوتيوب / درايف أو ملف PDF وأنا أضيفه.',
    reply_markup: kb([
      [btn('📊 نظرة عامة', 'm:stats'), btn('➕ إضافة محتوى', 'm:add')],
      [btn(`🆕 طلبات الحسابات (${stats.pendingSignups || 0})`, 'm:signups'), btn(`🔓 طلبات الكورسات (${reqCount})`, 'm:reqs')],
      [btn('🔐 آخر دخول', 'm:logins'), btn('🚨 حركات مشبوهة', 'm:alerts')],
      [btn('👥 الطلاب', 'm:students'), btn(`🔔 إشعار كل دخول: ${notify ? 'شغّال' : 'مقفول'}`, 'm:notify')],
    ]),
  };
}

async function statsScreen(store) {
  const s = await store.getAdminStats();
  let today = [];
  let flagged = [];
  try {
    const since = startOfTodayIso();
    [today, flagged] = await Promise.all([
      store.listLoginEvents({ since, success: true, role: 'student', limit: 1000 }),
      store.listLoginEvents({ since, flaggedOnly: true, limit: 200 }),
    ]);
  } catch {
    // login_events table not created yet
  }
  const activeToday = new Set(today.map((e) => e.username)).size;
  return {
    text: [
      '📊 <b>نظرة عامة</b>',
      `👥 الطلاب: <b>${s.students}</b>`,
      `📚 الكورسات: <b>${s.courses}</b> — الدروس: <b>${s.lessons}</b>`,
      `🆕 حسابات مستنية موافقتك: <b>${s.pendingSignups || 0}</b>`,
      '',
      `🔐 طلاب دخلوا النهارده: <b>${activeToday}</b> (${today.length} مرة دخول)`,
      `🚨 حركات مشبوهة النهارده: <b>${flagged.length}</b>`,
    ].join('\n'),
    reply_markup: kb([[btn('🔙 القائمة', 'm:home')]]),
  };
}

function loginLine(e) {
  const who = e.full_name ? `${escapeHtml(short(e.full_name, 28))} (<code>${escapeHtml(e.username)}</code>)` : `<code>${escapeHtml(e.username)}</code>`;
  const status = e.success ? '✅' : '❌';
  const extra = e.success ? '' : ` — ${reasonLabel(e.reason)}`;
  return `${status} <b>${formatTime(e.created_at)}</b> ${who}${extra}\n      📍 ${escapeHtml(placeLabel(e))} · 📱 ${escapeHtml(e.device)} · <code>${escapeHtml(e.ip)}</code>${
    e.flag ? `\n      🚨 ${escapeHtml(e.flag)}` : ''
  }`;
}

async function loginsScreen(store, { username, flaggedOnly } = {}) {
  let events;
  try {
    events = await store.listLoginEvents({
      limit: 15,
      username,
      flaggedOnly,
      since: flaggedOnly ? new Date(Date.now() - 14 * 86400000).toISOString() : undefined,
    });
  } catch (err) {
    if (err.schemaMissing) return { text: '⚠️ سجل الدخول مش مفعّل لسه — شغّل ملف supabase/schema.sql في Supabase SQL Editor.' };
    throw err;
  }
  const title = flaggedOnly ? '🚨 <b>الحركات المشبوهة (آخر 14 يوم)</b>' : username ? `🔐 <b>سجل دخول ${escapeHtml(username)}</b>` : '🔐 <b>آخر تسجيلات الدخول</b>';
  const body = events.length ? events.map(loginLine).join('\n\n') : flaggedOnly ? 'مفيش أي حاجة مشبوهة 👌' : 'لسه مفيش تسجيلات دخول.';
  return {
    text: `${title}\n\n${body}${username || flaggedOnly ? '' : '\n\n💡 لسجل طالب معيّن: /logins اسم_المستخدم'}`,
    reply_markup: kb([[btn('🔄 تحديث', flaggedOnly ? 'm:alerts' : username ? `sl:u:${short(username, 40)}` : 'm:logins'), btn('🔙 القائمة', 'm:home')]]),
  };
}

async function findStudent(store, id) {
  return (await store.listStudents()).find((s) => Number(s.id) === Number(id)) || null;
}

const APPROVAL = { pending: '⏳ قيد المراجعة', approved: '✅ مقبول', rejected: '❌ مرفوض' };
const DOWNLOAD_LABEL = { none: 'مش مسموح', pending: '⏳ طالب إذن', approved: '✅ مسموح', rejected: '❌ اترفض' };

async function studentCard(store, id) {
  const s = await findStudent(store, id);
  if (!s) return { text: 'الطالب ده مش موجود (ممكن يكون اتمسح).' };
  const courses = await store.listCoursesWithSummary(ADMIN);
  const titles = courses.filter((c) => s.course_ids.includes(Number(c.id))).map((c) => `   • ${escapeHtml(c.title)}`);
  const lines = [
    `👤 <b>${escapeHtml(s.full_name)}</b>`,
    `اسم المستخدم: <code>${escapeHtml(s.username)}</code>`,
    s.phone ? `📞 <code>${escapeHtml(s.phone)}</code>` : '',
    `الحالة: ${APPROVAL[s.approval_status] || s.approval_status} — ${s.is_active ? 'نشط' : '⏸ موقوف'}`,
    `📚 الكورسات (${titles.length}):${titles.length ? `\n${titles.join('\n')}` : ' مفيش'}`,
    s.login_count !== undefined ? `🔐 دخل ${s.login_count || 0} مرة${s.last_login_at ? ` — آخر مرة ${formatTime(s.last_login_at)}` : ''}` : '',
    `⬇️ التنزيل: ${DOWNLOAD_LABEL[s.download_status] || DOWNLOAD_LABEL.none}`,
    s.notes ? `📝 ${escapeHtml(short(s.notes, 300))}` : '',
  ];
  return {
    text: lines.filter(Boolean).join('\n'),
    reply_markup: kb([
      s.approval_status !== 'approved' ? [btn('✅ قبول الحساب', `ap:${s.id}:a`), btn('❌ رفض', `ap:${s.id}:r`)] : null,
      [btn('➕ إضافة كورس', `sc:${s.id}`), btn('➖ شيل كورس', `scr:${s.id}`)],
      [s.is_active ? btn('⏸ إيقاف الحساب', `sa:${s.id}:0`) : btn('▶️ تفعيل الحساب', `sa:${s.id}:1`), btn('🚪 خروج من كل الأجهزة', `so:${s.id}`)],
      s.download_status === 'approved'
        ? [btn('🚫 امنع التنزيل', `dl:${s.id}:n`)]
        : s.download_status === 'pending'
          ? [btn('✅ اسمح بالتنزيل', `dl:${s.id}:a`), btn('❌ رفض التنزيل', `dl:${s.id}:r`)]
          : [btn('⬇️ اسمح بالتنزيل', `dl:${s.id}:a`)],
      [btn('🔐 سجل دخوله', `sl:${s.id}`), btn('🔙 القائمة', 'm:home')],
    ]),
  };
}

async function studentsScreen(store, query) {
  const all = await store.listStudents();
  const q = String(query || '').trim().toLowerCase();
  const list = q
    ? all.filter((s) => [s.full_name, s.username, s.phone].some((v) => String(v || '').toLowerCase().includes(q))).slice(0, 12)
    : all.slice(0, 12);
  const text = q
    ? list.length
      ? `🔎 نتايج البحث عن "${escapeHtml(query)}":`
      : `🔎 مفيش طالب بالاسم ده: "${escapeHtml(query)}"`
    : `👥 <b>الطلاب</b> (${all.length}) — دول آخر المسجلين.\n💡 ابعت اسم أو يوزر أو رقم موبايل للبحث.`;
  return {
    text,
    reply_markup: kb([
      ...list.map((s) => [btn(`${s.approval_status === 'pending' ? '⏳ ' : s.is_active ? '' : '⏸ '}${short(s.full_name, 30)} (${short(s.username, 20)})`, `st:${s.id}`)]),
      [btn('🔙 القائمة', 'm:home')],
    ]),
  };
}

function signupMessage(s) {
  return {
    text: [
      '🆕 <b>طلب حساب جديد</b>',
      `👤 ${escapeHtml(s.full_name)}`,
      `اسم المستخدم: <code>${escapeHtml(s.username)}</code>`,
      s.phone ? `📞 <code>${escapeHtml(s.phone)}</code>` : '',
      s.notes ? `📚 ${escapeHtml(s.notes)}` : '',
      s.created_at ? `🕒 ${formatTime(s.created_at)}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    reply_markup: kb([[btn('✅ قبول', `ap:${s.id}:a`), btn('❌ رفض', `ap:${s.id}:r`)], [btn('👤 ملف الطالب', `st:${s.id}`)]]),
  };
}

function accessRequestMessage(r) {
  return {
    text: [
      '🔓 <b>طلب تفعيل كورس</b>',
      `👤 ${escapeHtml(r.full_name)} (<code>${escapeHtml(r.username)}</code>)`,
      r.phone ? `📞 <code>${escapeHtml(r.phone)}</code>` : '',
      `📚 ${escapeHtml(r.course_title)}`,
    ]
      .filter(Boolean)
      .join('\n'),
    reply_markup: kb([[btn('✅ قبول وتفعيل', `ar:${r.user_id}:${r.course_id}:a`), btn('❌ رفض', `ar:${r.user_id}:${r.course_id}:r`)], [btn('👤 ملف الطالب', `st:${r.user_id}`)]]),
  };
}

function downloadRequestMessage(u) {
  return {
    text: [
      '⬇️ <b>طلب إذن تنزيل</b>',
      `👤 ${escapeHtml(u.full_name)} (<code>${escapeHtml(u.username)}</code>)`,
      u.phone ? `📞 <code>${escapeHtml(u.phone)}</code>` : '',
      'لو وافقت هيقدر ينزّل الفيديوهات والملفات اللي ليها لينك تنزيل في كل الكورسات المشترك فيها.',
    ]
      .filter(Boolean)
      .join('\n'),
    reply_markup: kb([[btn('✅ اسمح بالتنزيل', `dl:${u.id}:a`), btn('❌ رفض', `dl:${u.id}:r`)], [btn('👤 ملف الطالب', `st:${u.id}`)]]),
  };
}
export const buildDownloadRequestNotification = downloadRequestMessage;

// Used by the API to notify the teacher the moment a student signs up / asks for a course
export const buildSignupNotification = signupMessage;
export const buildAccessRequestNotification = accessRequestMessage;

async function courseChooser(store, title = '➕ <b>إضافة محتوى</b>\nاختار الكورس:') {
  const courses = await store.listCoursesWithSummary(ADMIN);
  return {
    text: title,
    reply_markup: kb([...courses.map((c) => [btn(`${c.is_published ? '' : '🙈 '}${short(c.title, 45)}`, `tc:${c.id}`)]), [btn('🔙 القائمة', 'm:home')]]),
  };
}

async function folderChooser(store, courseId) {
  const course = await store.getCourseDetail(Number(courseId), ADMIN);
  if (!course) return { text: 'الكورس ده مش موجود.' };
  const sections = folderPaths(course.sections);
  return {
    text: `📚 <b>${escapeHtml(course.title)}</b>\nتحطه في أنهي فولدر؟`,
    reply_markup: kb([
      ...sections.map((s) => [btn(`📁 ${short(s.path, 45)}`, `ts:${course.id}:${s.id}`)]),
      [btn('📄 بدون فولدر', `ts:${course.id}:0`), btn('➕ فولدر جديد', `tn:${course.id}`)],
      [btn('🔙 الكورسات', 'm:add')],
    ]),
  };
}

// ---------- adding content ----------
function extractItems(text) {
  const items = [];
  for (const rawLine of String(text || '').split('\n')) {
    const urls = rawLine.match(/https?:\/\/\S+|(?:www\.)?(?:youtu\.be|youtube\.com|drive\.google\.com|docs\.google\.com)\/\S+/gi) || [];
    if (!urls.length) continue;
    let title = rawLine;
    for (const u of urls) title = title.replace(u, ' ');
    title = title.replace(/^[\s\-–—|:•*]+|[\s\-–—|:•*]+$/g, '').trim().slice(0, 160);
    for (const url of urls) {
      const youtubeId = extractYouTubeId(url);
      if (youtubeId) {
        items.push({ kind: 'youtube', youtubeId, title: urls.length === 1 ? title : '' });
        continue;
      }
      const drive = parseGoogleDriveUrl(url);
      if (drive) items.push({ kind: 'drive', embedUrl: drive.embedUrl, driveKind: drive.kind, title: urls.length === 1 ? title : '' });
      else items.push({ kind: 'unknown', url });
    }
  }
  return items;
}

async function addItem(store, target, item) {
  const base = { course_id: Number(target.cid), section_id: target.sid ? Number(target.sid) : null, description: '' };
  if (item.kind === 'youtube') {
    const title = item.title || (await youtubeTitle(item.youtubeId)) || 'فيديو شرح';
    await store.createLesson({ ...base, title, type: 'video', youtube_id: item.youtubeId, duration_label: 'فيديو شرح' });
    return `🎬 ${title}`;
  }
  if (item.kind === 'drive') {
    const label = { file: 'ملف من Google Drive', folder: 'مجلد Google Drive', doc: 'مستند Google' }[item.driveKind] || 'Google Drive';
    const title = item.title || label;
    await store.createLesson({ ...base, title, type: 'drive', drive_url: item.embedUrl, duration_label: label });
    await refreshDriveInfo(store, [item.embedUrl]).catch(() => {});
    return `📂 ${title}`;
  }
  if (item.kind === 'pdf') {
    const buffer = await downloadTelegramFile(item.fileId);
    if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('الملف ده مش PDF سليم');
    if (buffer.length > MAX_PDF_BYTES) throw new Error('حجم الملف أكبر من 50MB');
    const saved = await store.savePdfFile(buffer, item.fileName || 'file.pdf');
    const kbSize = Math.max(1, Math.round(saved.size / 1024));
    const sizeLabel = kbSize >= 1024 ? `${(kbSize / 1024).toFixed(1)} MB` : `${kbSize} KB`;
    await store.createLesson({
      ...base,
      title: item.title,
      type: 'pdf',
      duration_label: `PDF • ${sizeLabel}`,
      pdf_filename: saved.filename,
      pdf_original_name: item.fileName || `${item.title}.pdf`,
      pdf_size: saved.size,
    });
    return `📄 ${item.title}`;
  }
  throw new Error('اللينك ده مش يوتيوب ولا جوجل درايف');
}

async function addItems(store, chatId, target, items) {
  const done = [];
  const failed = [];
  for (const item of items) {
    try {
      done.push(await addItem(store, target, item));
    } catch (err) {
      failed.push(`${item.title || item.fileName || item.url || ''}: ${err.message}`);
    }
  }
  if (done.length) store.clearCatalogCache?.();
  const lines = [];
  if (done.length) lines.push(`✅ اتضاف في <b>${escapeHtml(target.label)}</b>:\n${done.map((d) => `• ${escapeHtml(d)}`).join('\n')}`);
  if (failed.length) lines.push(`⚠️ ماتضافش:\n${failed.map((f) => `• ${escapeHtml(f)}`).join('\n')}`);
  await sendMessage(chatId, lines.join('\n\n') || 'مفيش حاجة اتضافت.', {
    reply_markup: kb([[btn('📁 غيّر المكان', 'm:add'), btn('✔️ خلصت', 'tx')]]),
  });
}

async function setTarget(store, chatId, courseId, sectionId) {
  const course = await store.getCourseDetail(Number(courseId), ADMIN);
  if (!course) return sendMessage(chatId, 'الكورس ده مش موجود.');
  const section = sectionId ? folderPaths(course.sections).find((s) => Number(s.id) === Number(sectionId)) : null;
  if (sectionId && !section) return sendMessage(chatId, 'الفولدر ده مش موجود.');
  const label = section ? `${course.title} › ${section.path}` : `${course.title} (بدون فولدر)`;
  const state = await getState(store, chatId);
  const pending = state.pending || [];
  const target = { cid: course.id, sid: section ? section.id : 0, label };
  await setState(store, chatId, { target });
  if (pending.length) return addItems(store, chatId, target, pending);
  return sendMessage(
    chatId,
    `📍 تمام — أي حاجة هتبعتها دلوقتي هتتضاف في:\n<b>${escapeHtml(label)}</b>\n\nابعت:\n• لينك يوتيوب (العنوان بيتجاب لوحده، أو اكتب العنوان قبل اللينك في نفس السطر)\n• لينك جوجل درايف (اكتب اسم الدرس قبل اللينك)\n• ملف أو كذا ملف PDF (الاسم بياخده من اسم الملف أو من الكابشن)\n\nممكن تبعت كذا لينك في رسالة واحدة، كل لينك في سطر.`,
    { reply_markup: kb([[btn('📁 غيّر المكان', 'm:add'), btn('✔️ خلصت', 'tx')]]) }
  );
}

// Content arrived (links / PDF). With a target → add now; otherwise remember it and ask where.
async function receiveContent(store, chatId, items) {
  const state = await getState(store, chatId);
  if (state.target) return addItems(store, chatId, state.target, items);
  await setState(store, chatId, { ...state, pending: [...(state.pending || []), ...items].slice(-30) });
  const screen = await courseChooser(store, `📥 استلمت ${items.length === 1 ? 'حاجة واحدة' : `${items.length} حاجات`} — تحب أضيفها في أنهي كورس؟`);
  return sendMessage(chatId, screen.text, { reply_markup: screen.reply_markup });
}

// ---------- linking a Telegram account to the platform ----------
async function tryLink(store, chat, code) {
  const stored = await store.getSettingFresh(LINK_CODE_KEY, '');
  const [expected, expires] = stored.split(':');
  if (!expected || expected !== code || Date.now() > Number(expires)) return false;
  const chats = (await getAdminChats(store)).filter((c) => !c.fromEnv && String(c.id) !== String(chat.id));
  const name = [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.title || chat.username || String(chat.id);
  chats.push({ id: String(chat.id), name, username: chat.username || '', linked_at: new Date().toISOString() });
  await saveAdminChats(store, chats);
  await store.setSetting(LINK_CODE_KEY, '');
  return true;
}

// ---------- entry point ----------
export async function handleTelegramUpdate(store, update) {
  if (alreadySeen(update?.update_id)) return;
  const msg = update.message;
  const cq = update.callback_query;
  const chat = msg?.chat || cq?.message?.chat;
  if (!chat) return;
  const chatId = String(chat.id);

  if (msg?.text?.startsWith('/start')) {
    const code = msg.text.split(/\s+/)[1];
    if (code && (await tryLink(store, chat, code))) {
      await sendMessage(chatId, '🎉 <b>تم ربط حسابك بمنصة زعبوله</b>\nمن دلوقتي هتوصلك هنا طلبات الطلاب والحركات المشبوهة، وتقدر تتحكم في المنصة من هنا.');
      const home = await homeScreen(store);
      return sendMessage(chatId, home.text, { reply_markup: home.reply_markup });
    }
  }

  if (!(await isAdminChat(store, chatId))) {
    if (cq) return tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'غير مصرح' }).catch(() => {});
    if (msg) {
      return sendMessage(chatId, '🔒 البوت ده خاص بإدارة منصة زعبوله.\nلو انت المعلم: افتح لوحة الأدمن ← الإعدادات ← "ربط تيليجرام".');
    }
    return;
  }

  try {
    if (cq) return await handleCallback(store, chatId, cq);
    if (msg) return await handleMessage(store, chatId, msg);
  } catch (err) {
    console.error('[Telegram bot]', err);
    if (cq) await tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'حصل خطأ' }).catch(() => {});
    await sendMessage(chatId, `⚠️ حصل خطأ: ${escapeHtml(err.message)}`).catch(() => {});
  }
}

async function show(chatId, screen, editMessage) {
  const extra = { reply_markup: screen.reply_markup };
  if (editMessage) {
    try {
      return await tg('editMessageText', {
        chat_id: chatId,
        message_id: editMessage.message_id,
        text: screen.text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...extra,
      });
    } catch (err) {
      if (/not modified/.test(err.message)) return null;
      // message too old / not text → send a fresh one
    }
  }
  return sendMessage(chatId, screen.text, extra);
}

async function handleMessage(store, chatId, msg) {
  const text = (msg.text || msg.caption || '').trim();
  const cmd = msg.text?.startsWith('/') ? msg.text.split(/\s+/)[0].slice(1).split('@')[0].toLowerCase() : '';
  const arg = msg.text?.startsWith('/') ? msg.text.split(/\s+/).slice(1).join(' ').trim() : '';

  if (cmd) {
    if (['start', 'menu', 'help'].includes(cmd)) return show(chatId, await homeScreen(store));
    if (cmd === 'stats') return show(chatId, await statsScreen(store));
    if (cmd === 'add') return show(chatId, await courseChooser(store));
    if (cmd === 'pending') return sendSignups(store, chatId);
    if (cmd === 'requests') return sendAccessRequests(store, chatId);
    if (cmd === 'logins') return show(chatId, await loginsScreen(store, { username: arg || undefined }));
    if (cmd === 'alerts') return show(chatId, await loginsScreen(store, { flaggedOnly: true }));
    if (cmd === 'students') return show(chatId, await studentsScreen(store, arg));
    if (cmd === 'done') {
      await setState(store, chatId, {});
      return sendMessage(chatId, '✔️ تمام، خرجنا من وضع الإضافة.');
    }
    return show(chatId, await homeScreen(store));
  }

  const state = await getState(store, chatId);

  // Waiting for a new folder name
  if (state.awaiting?.type === 'section_name' && text) {
    const section = await store.createSection(Number(state.awaiting.cid), text.slice(0, 120));
    store.clearCatalogCache?.();
    await setState(store, chatId, { pending: state.pending });
    await sendMessage(chatId, `📁 اتعمل فولدر "<b>${escapeHtml(section.title || text)}</b>"`);
    return setTarget(store, chatId, state.awaiting.cid, section.id);
  }

  if (msg.document) {
    const d = msg.document;
    const isPdf = d.mime_type === 'application/pdf' || /\.pdf$/i.test(d.file_name || '');
    if (!isPdf) return sendMessage(chatId, '⚠️ بقبل ملفات PDF بس. الفيديوهات ضيفها كلينك يوتيوب أو جوجل درايف.');
    if (d.file_size > MAX_BOT_DOWNLOAD) {
      return sendMessage(chatId, '⚠️ تيليجرام مش بيسمح للبوتات تحمّل ملفات أكبر من 20MB — ارفع الملف ده من لوحة الأدمن على الموقع.');
    }
    return receiveContent(store, chatId, [{ kind: 'pdf', fileId: d.file_id, fileName: d.file_name || 'file.pdf', title: (msg.caption || '').trim().slice(0, 160) || pdfTitleFromName(d.file_name) }]);
  }

  if (msg.video || msg.photo || msg.audio || msg.voice || msg.animation) {
    return sendMessage(chatId, '⚠️ ارفع الفيديو على يوتيوب أو جوجل درايف وابعتلي اللينك — المنصة بتعرض الفيديوهات من هناك.');
  }

  const items = extractItems(text);
  if (items.length) {
    const unknown = items.filter((i) => i.kind === 'unknown');
    const good = items.filter((i) => i.kind !== 'unknown');
    if (unknown.length && !good.length) return sendMessage(chatId, '⚠️ اللينك ده مش يوتيوب ولا جوجل درايف.');
    return receiveContent(store, chatId, good);
  }

  // Anything else = search for a student
  if (text) return show(chatId, await studentsScreen(store, text));
}

async function sendSignups(store, chatId) {
  const pending = (await store.listStudents()).filter((s) => s.approval_status === 'pending');
  if (!pending.length) return sendMessage(chatId, '🆕 مفيش طلبات حسابات جديدة 👌', { reply_markup: kb([[btn('🔙 القائمة', 'm:home')]]) });
  await sendMessage(chatId, `🆕 <b>${pending.length} طلب حساب مستنيين موافقتك:</b>`);
  for (const s of pending.slice(0, 15)) {
    const m = signupMessage(s);
    await sendMessage(chatId, m.text, { reply_markup: m.reply_markup });
  }
}

async function sendAccessRequests(store, chatId) {
  let reqs = [];
  try {
    reqs = await store.listPendingAccessRequests();
  } catch {
    return sendMessage(chatId, '⚠️ طلبات الكورسات مش مفعّلة لسه — شغّل ملف supabase/schema.sql.');
  }
  if (!reqs.length) return sendMessage(chatId, '🔓 مفيش طلبات تفعيل كورسات 👌', { reply_markup: kb([[btn('🔙 القائمة', 'm:home')]]) });
  await sendMessage(chatId, `🔓 <b>${reqs.length} طلب تفعيل كورس:</b>`);
  for (const r of reqs.slice(0, 15)) {
    const m = accessRequestMessage(r);
    await sendMessage(chatId, m.text, { reply_markup: m.reply_markup });
  }
}

// Marks a notification as handled: keeps its text, adds the result, removes the buttons
async function closeNotification(chatId, message, resultLine) {
  const text = `${message.text || ''}\n\n${resultLine}`;
  await tg('editMessageText', { chat_id: chatId, message_id: message.message_id, text, disable_web_page_preview: true }).catch(() => {});
}

async function updateStudentFields(store, student, changes) {
  await store.updateStudent(student.id, {
    full_name: student.full_name,
    phone: student.phone,
    is_active: student.is_active,
    notes: student.notes,
    course_ids: student.course_ids,
    ...changes,
  });
}

async function handleCallback(store, chatId, cq) {
  const data = cq.data || '';
  const [kind, a, b, c] = data.split(':');
  const message = cq.message;
  let toast = '';

  switch (kind) {
    case 'm': {
      if (a === 'home') await show(chatId, await homeScreen(store), message);
      else if (a === 'stats') await show(chatId, await statsScreen(store), message);
      else if (a === 'logins') await show(chatId, await loginsScreen(store), message);
      else if (a === 'alerts') await show(chatId, await loginsScreen(store, { flaggedOnly: true }), message);
      else if (a === 'students') await show(chatId, await studentsScreen(store), message);
      else if (a === 'add') await show(chatId, await courseChooser(store), message);
      else if (a === 'signups') await sendSignups(store, chatId);
      else if (a === 'reqs') await sendAccessRequests(store, chatId);
      else if (a === 'notify') {
        const on = (await store.getSettingFresh(NOTIFY_LOGINS_KEY, '0')) === '1';
        await store.setSetting(NOTIFY_LOGINS_KEY, on ? '0' : '1');
        toast = on ? 'اتقفل إشعار كل دخول (الحركات المشبوهة هتفضل توصلك)' : 'هيوصلك إشعار مع كل دخول طالب';
        await show(chatId, await homeScreen(store), message);
      }
      break;
    }

    // signup approval: ap:<userId>:a|r
    case 'ap': {
      const status = b === 'a' ? 'approved' : 'rejected';
      const ok = await store.setStudentApproval(Number(a), status);
      toast = ok ? (status === 'approved' ? 'تم قبول الحساب ✅' : 'تم رفض الحساب') : 'الطالب مش موجود';
      if (ok) await closeNotification(chatId, message, status === 'approved' ? '✅ تم القبول — يقدر يسجّل دخول دلوقتي' : '❌ تم الرفض');
      break;
    }

    // course access request: ar:<userId>:<courseId>:a|r
    case 'ar': {
      const status = c === 'a' ? 'approved' : 'rejected';
      let reqs = [];
      try {
        reqs = await store.listPendingAccessRequests();
      } catch {
        reqs = [];
      }
      const req = reqs.find((r) => Number(r.user_id) === Number(a) && Number(r.course_id) === Number(b));
      if (!req) {
        toast = 'الطلب ده اتقفل خلاص';
        await closeNotification(chatId, message, 'ℹ️ الطلب ده اتقفل خلاص');
        break;
      }
      await store.resolveAccessRequest(req.id, status);
      store.clearCatalogCache?.();
      toast = status === 'approved' ? 'اتفعّل الكورس للطالب ✅' : 'تم رفض الطلب';
      await closeNotification(chatId, message, status === 'approved' ? '✅ اتقبل واتفعّل الكورس' : '❌ اترفض');
      break;
    }

    case 'st':
      await show(chatId, await studentCard(store, a), message);
      break;

    // download permission: dl:<id>:a (allow) | r (reject) | n (take it back)
    case 'dl': {
      const status = { a: 'approved', r: 'rejected', n: 'none' }[b];
      if (!status) break;
      const done = await store.setDownloadStatus(Number(a), status);
      toast = !done ? 'الطالب مش موجود' : status === 'approved' ? 'اتسمح له بالتنزيل ✅' : status === 'rejected' ? 'اترفض طلب التنزيل' : 'اتمنع من التنزيل';
      if (!done) break;
      if (message?.text?.startsWith('👤')) await show(chatId, await studentCard(store, a), message);
      else await closeNotification(chatId, message, status === 'approved' ? '✅ اتسمح له بالتنزيل' : '❌ اترفض');
      break;
    }

    // sign out everywhere
    case 'so': {
      await store.incrementSessionVersion(Number(a));
      toast = 'اتعمل تسجيل خروج للطالب من كل الأجهزة';
      if (message?.text?.startsWith('👤')) await show(chatId, await studentCard(store, a), message);
      else await closeNotification(chatId, message, '🚪 اتعمل خروج من كل الأجهزة');
      break;
    }

    // activate / deactivate: sa:<id>:1|0
    case 'sa': {
      const s = await findStudent(store, a);
      if (!s) {
        toast = 'الطالب مش موجود';
        break;
      }
      await updateStudentFields(store, s, { is_active: b === '1' });
      if (b !== '1') await store.incrementSessionVersion(s.id);
      toast = b === '1' ? 'الحساب اتفعّل ▶️' : 'الحساب اتوقف ⏸';
      await show(chatId, await studentCard(store, a), message);
      break;
    }

    // choose a course to add / remove for a student
    case 'sc':
    case 'scr': {
      const s = await findStudent(store, a);
      if (!s) {
        toast = 'الطالب مش موجود';
        break;
      }
      const courses = await store.listCoursesWithSummary(ADMIN);
      const adding = kind === 'sc';
      const options = courses.filter((co) => s.course_ids.includes(Number(co.id)) !== adding);
      await show(
        chatId,
        {
          text: `${adding ? '➕ إضافة كورس لـ' : '➖ شيل كورس من'} <b>${escapeHtml(s.full_name)}</b>:${options.length ? '' : `\n\n${adding ? 'عنده كل الكورسات خلاص.' : 'مش مشترك في أي كورس.'}`}`,
          reply_markup: kb([...options.map((co) => [btn(short(co.title, 45), `${adding ? 'sca' : 'scd'}:${s.id}:${co.id}`)]), [btn('🔙 رجوع', `st:${s.id}`)]]),
        },
        message
      );
      break;
    }

    case 'sca':
    case 'scd': {
      const s = await findStudent(store, a);
      if (!s) {
        toast = 'الطالب مش موجود';
        break;
      }
      const cid = Number(b);
      const ids = kind === 'sca' ? [...new Set([...s.course_ids, cid])] : s.course_ids.filter((x) => Number(x) !== cid);
      await updateStudentFields(store, s, { course_ids: await store.filterExistingCourseIds(ids) });
      store.clearCatalogCache?.();
      toast = kind === 'sca' ? 'اتفعّل الكورس ✅' : 'اتشال الكورس';
      await show(chatId, await studentCard(store, a), message);
      break;
    }

    // a student's login history: sl:<id> or sl:u:<username>
    case 'sl': {
      let username = a === 'u' ? b : '';
      if (!username) username = (await findStudent(store, a))?.username || '';
      await show(chatId, await loginsScreen(store, { username: username || undefined }), message);
      break;
    }

    // add content: course → folder
    case 'tc':
      await show(chatId, await folderChooser(store, a), message);
      break;
    case 'ts':
      await tg('editMessageReplyMarkup', { chat_id: chatId, message_id: message.message_id }).catch(() => {});
      await setTarget(store, chatId, a, Number(b) || 0);
      break;
    case 'tn': {
      const state = await getState(store, chatId);
      await setState(store, chatId, { ...state, awaiting: { type: 'section_name', cid: Number(a) } });
      await sendMessage(chatId, '📁 ابعت اسم الفولدر الجديد (مثلاً: Chapter 3 أو Week 5)');
      break;
    }
    case 'tx':
      await setState(store, chatId, {});
      toast = 'تمام ✔️';
      await tg('editMessageReplyMarkup', { chat_id: chatId, message_id: message.message_id }).catch(() => {});
      break;
    default:
      break;
  }

  await tg('answerCallbackQuery', { callback_query_id: cq.id, text: toast || undefined }).catch(() => {});
}

export { ADMIN_CHATS_KEY };
