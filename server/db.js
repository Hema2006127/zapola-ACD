import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import { createSamplePdfBuffer } from './utils.js';
import { ENGINEERING_COURSES } from './catalog.js';
import { CATALOG_SEEDED_KEY, initialAdminPassword, shouldSeedDemoData } from './config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const PDF_STORAGE_DIR = path.join(DATA_DIR, 'pdfs');
export const COVERS_STORAGE_DIR = path.join(DATA_DIR, 'covers');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(PDF_STORAGE_DIR, { recursive: true });
fs.mkdirSync(COVERS_STORAGE_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'zabola.db'));
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

function lessonsTableSql(name) {
  return `CREATE TABLE IF NOT EXISTS ${name} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      type TEXT NOT NULL CHECK(type IN ('video', 'pdf', 'drive')),
      youtube_id TEXT DEFAULT '',
      drive_url TEXT DEFAULT '',
      duration_label TEXT DEFAULT '',
      pdf_filename TEXT DEFAULT '',
      pdf_original_name TEXT DEFAULT '',
      pdf_size INTEGER DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      section_id INTEGER REFERENCES course_sections(id) ON DELETE SET NULL
    );`;
}

// SQLite can't alter a CHECK constraint, so older databases (type IN ('video','pdf'))
// get their lessons table rebuilt once to allow Google Drive lessons.
// Follows the official SQLite procedure: new table → copy → drop old → rename.
function migrateLessonsTableForDrive() {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'lessons'").get();
  if (!row || row.sql.includes("'drive'")) return;

  const cols = 'id, course_id, title, description, type, youtube_id, duration_label, pdf_filename, pdf_original_name, pdf_size, sort_order, created_at';
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN');
    db.exec('DROP TABLE IF EXISTS lessons_new;');
    db.exec(lessonsTableSql('lessons_new'));
    db.exec(`INSERT INTO lessons_new (${cols}) SELECT ${cols} FROM lessons;`);
    db.exec('DROP TABLE lessons;');
    db.exec('ALTER TABLE lessons_new RENAME TO lessons;');
    db.exec('COMMIT');
    console.log('[DB] Upgraded lessons table to support Google Drive lessons.');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}
// Same idea for the users table: older databases only allow role IN ('admin', 'student');
// rebuild it once (keeping every column and row) so assistant ("editor") accounts can exist.
function migrateUsersForEditorRole() {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  if (!row || row.sql.includes("'editor'")) return;
  const newSql = row.sql
    .replace(/^CREATE TABLE\s+("?users"?)/i, 'CREATE TABLE users_new')
    .replace(/CHECK\s*\(\s*role IN \('admin', 'student'\)\s*\)/, "CHECK(role IN ('admin', 'student', 'editor'))");
  if (!newSql.includes("'editor'")) throw new Error('[DB] could not upgrade the users table role check');
  const cols = db
    .prepare('PRAGMA table_info(users)')
    .all()
    .map((c) => c.name)
    .join(', ');
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN');
    db.exec('DROP TABLE IF EXISTS users_new;');
    db.exec(newSql);
    db.exec(`INSERT INTO users_new (${cols}) SELECT ${cols} FROM users;`);
    db.exec('DROP TABLE users;');
    db.exec('ALTER TABLE users_new RENAME TO users;');
    db.exec('COMMIT');
    console.log('[DB] Upgraded users table to allow assistant (editor) accounts.');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      phone TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'student', 'editor')) DEFAULT 'student',
      is_active INTEGER NOT NULL DEFAULT 1,
      session_version INTEGER NOT NULL DEFAULT 1,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subtitle TEXT DEFAULT '',
      description TEXT DEFAULT '',
      category TEXT DEFAULT 'عام',
      instructor TEXT DEFAULT 'المعلم',
      cover_theme TEXT DEFAULT 'navy',
      cover_image TEXT DEFAULT '',
      price_label TEXT DEFAULT 'اطلب من المعلم',
      is_published INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Folders inside a course ("Chapter 5", "Week 3"…) that group videos / PDFs / Drive links
    CREATE TABLE IF NOT EXISTS course_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    ${lessonsTableSql('lessons')}

    CREATE TABLE IF NOT EXISTS enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, course_id)
    );

    CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
      message TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lesson_progress (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      completed INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, lesson_id)
    );

    CREATE TABLE IF NOT EXISTS course_access_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, course_id)
    );

    CREATE TABLE IF NOT EXISTS lesson_activity (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      open_count INTEGER NOT NULL DEFAULT 0,
      seconds_spent INTEGER NOT NULL DEFAULT 0,
      media_duration INTEGER NOT NULL DEFAULT 0,
      max_position INTEGER NOT NULL DEFAULT 0,
      download_count INTEGER NOT NULL DEFAULT 0,
      first_opened_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_activity_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, lesson_id)
    );
    CREATE INDEX IF NOT EXISTS idx_lesson_activity_lesson ON lesson_activity(lesson_id);

    -- Every login attempt (who, when, from where, which device) + suspicious-activity flags
    CREATE TABLE IF NOT EXISTS login_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      username TEXT NOT NULL DEFAULT '',
      full_name TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT '',
      success INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      ip TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      device TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      flag TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_login_events_user ON login_events(username, created_at);
    CREATE INDEX IF NOT EXISTS idx_login_events_ip ON login_events(ip, created_at);
    CREATE INDEX IF NOT EXISTS idx_login_events_time ON login_events(created_at);
  `);

  // Safe migrations for existing databases
  const addColumnIfMissing = (table, column, definition) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  };
  addColumnIfMissing('courses', 'cover_image', "TEXT DEFAULT ''");
  addColumnIfMissing('users', 'login_count', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing('users', 'last_login_at', 'TEXT');
  // Self-signup: new student accounts wait for the teacher's approval ('pending' | 'approved' | 'rejected')
  addColumnIfMissing('users', 'approval_status', "TEXT NOT NULL DEFAULT 'approved'");
  migrateUsersForEditorRole();
  migrateLessonsTableForDrive();
  addColumnIfMissing('lessons', 'section_id', 'INTEGER REFERENCES course_sections(id) ON DELETE SET NULL');
  // Last time the user had the site open (assistants: online / offline)
  addColumnIfMissing('users', 'last_seen_at', 'TEXT');
  addColumnIfMissing('users', 'can_organize', 'INTEGER NOT NULL DEFAULT 0');
  // Folder inside a folder
  addColumnIfMissing('course_sections', 'parent_id', 'INTEGER REFERENCES course_sections(id) ON DELETE CASCADE');
  // Payments: per student per course — paid or not + the amount
  db.exec(`
    CREATE TABLE IF NOT EXISTS student_payments (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL,
      paid INTEGER NOT NULL DEFAULT 0,
      amount REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, course_id)
    );
  `);
  // Specific folders opened for a student (instead of the whole course)
  db.exec(`
    CREATE TABLE IF NOT EXISTS section_access (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      section_id INTEGER NOT NULL REFERENCES course_sections(id) ON DELETE CASCADE,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, section_id)
    );
  `);
  // Downloads: per-student permission ('none' | 'pending' | 'approved' | 'rejected') + optional link per lesson
  addColumnIfMissing('users', 'download_status', "TEXT NOT NULL DEFAULT 'none'");
  addColumnIfMissing('lessons', 'download_url', "TEXT NOT NULL DEFAULT ''");

  const defaultSettings = {
    platform_name: 'زعبوله',
    teacher_name: 'أ. زعبوله',
    teacher_whatsapp: '201000000000',
    teacher_phone: '01000000000',
    request_banner_text: 'الاشتراك متاح حصرياً عبر المعلم لحماية المحتوى التعليمي ومنحك بيانات الدخول الخاصة بك.',
    single_device_lock: '1',
    jwt_secret: crypto.randomBytes(32).toString('hex'),
  };

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v);
  }

  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (userCount === 0) {
    seedInitialData();
    setSetting(CATALOG_SEEDED_KEY, '1');
  } else if (getSetting(CATALOG_SEEDED_KEY) !== '1') {
    // One-time upgrade for databases created before the seed flag existed.
    // After this runs once, courses the teacher deletes are never re-created on restart.
    migrateToSixEngineeringCoursesIfNeeded();
    setSetting(CATALOG_SEEDED_KEY, '1');
  }
}

function migrateToSixEngineeringCoursesIfNeeded() {
  // Replace old generic placeholder courses if user hasn't added the 6 requested courses yet
  const existingTitles = new Set(db.prepare('SELECT title FROM courses').all().map((r) => r.title.toLowerCase()));
  const hasDsp = existingTitles.has('dsp');
  if (hasDsp) return;

  // Remove old initial dummy courses if present
  db.prepare("DELETE FROM courses WHERE title IN ('أساسيات البرمجة وتطوير الويب الحديث', 'الفيزياء التطبيقية ومهارات حل المسائل')").run();

  const insertCourse = db.prepare(`
    INSERT INTO courses (title, subtitle, description, category, instructor, cover_theme, cover_image, price_label, is_published, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'اطلب من المعلم', 1, ?)
  `);

  const createdIds = [];
  for (const c of ENGINEERING_COURSES) {
    if (!existingTitles.has(c.title.toLowerCase())) {
      const res = insertCourse.run(
        c.title,
        c.subtitle,
        c.description,
        c.category,
        c.instructor,
        c.cover_theme,
        c.cover_image,
        c.sort_order
      );
      createdIds.push({ key: c.key, id: Number(res.lastInsertRowid) });
    }
  }

  seedSampleLessonsForCourses(createdIds);
}

function seedSampleLessonsForCourses(courseIds) {
  const dspId = courseIds.find((x) => x.key === 'dsp')?.id;
  const insertLesson = db.prepare(`
    INSERT INTO lessons (course_id, title, description, type, youtube_id, duration_label, pdf_filename, pdf_original_name, pdf_size, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  if (dspId) {
    const pdfName = `dsp-summary-${Date.now()}.pdf`;
    const pdfBuf = createSamplePdfBuffer('DSP - Digital Signal Processing Summary', 'Prepared exclusively for Zabola Platform Students');
    fs.writeFileSync(path.join(PDF_STORAGE_DIR, pdfName), pdfBuf);

    insertLesson.run(dspId, 'المحاضرة الأولى: مقدمة في DSP وتحليل الإشارات', 'شرح أساسيات الإشارات الرقمية والـ Sampling.', 'video', 'rfscVS0vtbw', '20 دقيقة', '', '', 0, 1);
    insertLesson.run(dspId, 'ملزمة القوانين والملخص (PDF محمي)', 'أهم قوانين الـ DSP والتمارين المحلولة.', 'pdf', '', 'PDF • صفحة 1', pdfName, 'DSP_Summary.pdf', pdfBuf.length, 2);

    const demoStudent = db.prepare("SELECT id FROM users WHERE username = 'student1'").get();
    if (demoStudent) {
      db.prepare('INSERT OR IGNORE INTO enrollments (user_id, course_id) VALUES (?, ?)').run(demoStudent.id, dspId);
    }
  }
}

export function getSetting(key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    String(value ?? '')
  );
}

function seedInitialData() {
  const adminHash = bcrypt.hashSync(initialAdminPassword(), 10);

  const insertUser = db.prepare(`
    INSERT INTO users (full_name, username, phone, password_hash, role, is_active, notes)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `);

  insertUser.run('إدارة منصة زعبوله', 'admin', '01000000000', adminHash, 'admin', 'حساب الأدمن الرئيسي');
  if (shouldSeedDemoData()) {
    const studentHash = bcrypt.hashSync('123456', 10);
    insertUser.run('أحمد محمود الشافعي', 'student1', '01012345678', studentHash, 'student', 'طالب تجريبي لاختبار المشغل المحمي');
  }

  const insertCourse = db.prepare(`
    INSERT INTO courses (title, subtitle, description, category, instructor, cover_theme, cover_image, price_label, is_published, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'اطلب من المعلم', 1, ?)
  `);

  const createdIds = [];
  for (const c of ENGINEERING_COURSES) {
    const res = insertCourse.run(c.title, c.subtitle, c.description, c.category, c.instructor, c.cover_theme, c.cover_image, c.sort_order);
    createdIds.push({ key: c.key, id: Number(res.lastInsertRowid) });
  }

  seedSampleLessonsForCourses(createdIds);

  if (!shouldSeedDemoData()) return;
  const osId = createdIds.find((x) => x.key === 'os')?.id;
  db.prepare(`
    INSERT INTO requests (student_name, phone, course_id, message, status)
    VALUES (?, ?, ?, ?, 'pending')
  `).run('سارة خالد إبراهيم', '01098765432', osId || null, 'أرغب في الاشتراك في كورس OS والحصول على بيانات الدخول.');
}
