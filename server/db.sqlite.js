import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { db, initDatabase, getSetting, setSetting, PDF_STORAGE_DIR, COVERS_STORAGE_DIR } from './db.js';
import { lessonDownloadable } from './utils.js';
import { lessonInOpenFolder, openFolderIds } from './folderAccess.js';

function inTransaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Folder grants of a student: [{ section_id, course_id }]
function folderGrants(userId) {
  return db
    .prepare('SELECT sa.section_id, cs.course_id FROM section_access sa JOIN course_sections cs ON cs.id = sa.section_id WHERE sa.user_id = ?')
    .all(userId)
    .map((r) => ({ section_id: Number(r.section_id), course_id: Number(r.course_id) }));
}

function courseSections(courseId) {
  return db.prepare('SELECT id, title, sort_order, parent_id FROM course_sections WHERE course_id = ? ORDER BY sort_order ASC, id ASC').all(courseId);
}

// Folders of this course the student can open (empty set = none)
function openFoldersFor(userId, courseId, sections) {
  const granted = folderGrants(userId).filter((g) => g.course_id === Number(courseId)).map((g) => g.section_id);
  return granted.length ? openFolderIds(sections || courseSections(courseId), granted) : new Set();
}

export function createSqliteStore() {
  initDatabase();

  return {
    provider: 'sqlite',

    async getSetting(key, fallback = '') {
      return getSetting(key, fallback);
    },

    async listYoutubeLessons() {
      return db
        .prepare("SELECT id, course_id, title, youtube_id, section_id, sort_order FROM lessons WHERE type = 'video' AND youtube_id != '' ORDER BY course_id, sort_order ASC, id ASC")
        .all();
    },

    async listDriveLessons() {
      return db.prepare("SELECT id, course_id, drive_url FROM lessons WHERE type = 'drive'").all();
    },

    async getSettingFresh(key, fallback = '') {
      return getSetting(key, fallback);
    },

    async setSetting(key, value) {
      setSetting(key, String(value ?? ''));
    },

    async recordLoginEvent(e) {
      db.prepare(
        `INSERT INTO login_events (user_id, username, full_name, role, success, reason, ip, country, city, device, user_agent, flag, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        e.user_id ?? null,
        e.username || '',
        e.full_name || '',
        e.role || '',
        e.success ? 1 : 0,
        e.reason || '',
        e.ip || '',
        e.country || '',
        e.city || '',
        e.device || '',
        e.user_agent || '',
        e.flag || '',
        e.created_at || new Date().toISOString()
      );
    },

    // Newest first. Filters: username, ip, userId, since (ISO), success (bool), flaggedOnly, role
    async listLoginEvents({ limit = 20, username, ip, userId, since, success, flaggedOnly, role } = {}) {
      const where = [];
      const args = [];
      const add = (sql, value) => {
        where.push(sql);
        if (value !== undefined) args.push(value);
      };
      if (username) add('username = ?', String(username).toLowerCase());
      if (ip) add('ip = ?', ip);
      if (userId) add('user_id = ?', Number(userId));
      if (since) add('created_at >= ?', since);
      if (success !== undefined) add('success = ?', success ? 1 : 0);
      if (flaggedOnly) add("flag <> ''");
      if (role) add('role = ?', role);
      const sql = `SELECT * FROM login_events ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, id DESC LIMIT ?`;
      return db
        .prepare(sql)
        .all(...args, Math.min(1000, Math.max(1, Number(limit) || 20)))
        .map((r) => ({ ...r, success: Boolean(r.success) }));
    },

    async getPublicSettings() {
      const keys = ['platform_name', 'teacher_name', 'teacher_whatsapp', 'teacher_phone', 'request_banner_text', 'single_device_lock'];
      const out = {};
      for (const k of keys) out[k] = getSetting(k, '');
      return out;
    },

    async updateSettings(updates) {
      const allowed = ['platform_name', 'teacher_name', 'teacher_whatsapp', 'teacher_phone', 'request_banner_text', 'single_device_lock'];
      for (const k of allowed) {
        if (updates[k] !== undefined) setSetting(k, updates[k]);
      }
    },

    async findUserByUsername(username) {
      return db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)').get(username) || null;
    },

    async findUserById(id) {
      return (
        db.prepare('SELECT id, full_name, username, phone, role, is_active, approval_status, download_status, can_organize, session_version, notes, created_at FROM users WHERE id = ?').get(id) ||
        null
      );
    },

    async incrementSessionVersion(userId) {
      db.prepare('UPDATE users SET session_version = session_version + 1 WHERE id = ?').run(userId);
      const row = db.prepare('SELECT session_version FROM users WHERE id = ?').get(userId);
      return row ? row.session_version : 1;
    },

    async updateUserPassword(userId, passwordHash) {
      db.prepare('UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?').run(passwordHash, userId);
    },

    async listCoursesWithSummary(user) {
      const isAdmin = user?.role === 'admin' || user?.role === 'editor';
      const courses = isAdmin
        ? db.prepare('SELECT * FROM courses ORDER BY sort_order ASC, id DESC').all()
        : db.prepare('SELECT * FROM courses WHERE is_published = 1 ORDER BY sort_order ASC, id DESC').all();

      const enrolledIds = new Set();
      if (user && user.role === 'student') {
        const rows = db.prepare('SELECT course_id FROM enrollments WHERE user_id = ?').all(user.id);
        for (const r of rows) enrolledIds.add(Number(r.course_id));
      }
      const partialIds = new Set(user?.role === 'student' ? folderGrants(user.id).map((g) => g.course_id) : []);

      const lessonsStmt = db.prepare('SELECT id, title, description, type, duration_label, sort_order FROM lessons WHERE course_id = ? ORDER BY sort_order ASC, id ASC');
      const countStmt = db.prepare(`
        SELECT
          SUM(CASE WHEN type = 'video' THEN 1 ELSE 0 END) AS video_count,
          SUM(CASE WHEN type = 'pdf' THEN 1 ELSE 0 END) AS pdf_count,
          SUM(CASE WHEN type = 'drive' THEN 1 ELSE 0 END) AS drive_count
        FROM lessons WHERE course_id = ?
      `);

      return courses.map((c) => {
        const counts = countStmt.get(c.id) || { video_count: 0, pdf_count: 0, drive_count: 0 };
        const full = isAdmin || enrolledIds.has(Number(c.id));
        const hasAccess = full || partialIds.has(Number(c.id));
        const previewLessons = lessonsStmt.all(c.id).map((l) => ({
          id: l.id,
          title: l.title,
          description: l.description,
          type: l.type,
          duration_label: l.duration_label,
          sort_order: l.sort_order,
        }));
        return {
          ...c,
          is_published: Boolean(c.is_published),
          video_count: Number(counts.video_count || 0),
          pdf_count: Number(counts.pdf_count || 0),
          drive_count: Number(counts.drive_count || 0),
          has_access: hasAccess,
          access_scope: full ? 'full' : hasAccess ? 'partial' : 'none',
          lessons_preview: previewLessons,
        };
      });
    },

    async getCourseDetail(courseId, user) {
      const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
      if (!course) return null;
      const isAdmin = user?.role === 'admin' || user?.role === 'editor';
      if (!course.is_published && !isAdmin) return null;

      let fullAccess = isAdmin;
      if (!fullAccess && user?.role === 'student') {
        const enr = db.prepare('SELECT 1 FROM enrollments WHERE user_id = ? AND course_id = ?').get(user.id, courseId);
        fullAccess = Boolean(enr);
      }

      const lessonsRaw = db.prepare('SELECT * FROM lessons WHERE course_id = ? ORDER BY sort_order ASC, id ASC').all(courseId);
      const completedSet = new Set();
      if (user) {
        const progRows = db.prepare('SELECT lesson_id FROM lesson_progress WHERE user_id = ? AND completed = 1').all(user.id);
        for (const r of progRows) completedSet.add(Number(r.lesson_id));
      }

      const sections = courseSections(courseId);
      // Not the whole course? Maybe some folders were opened for this student.
      const openFolders = !fullAccess && user?.role === 'student' ? openFoldersFor(user.id, courseId, sections) : new Set();
      const hasAccess = fullAccess || openFolders.size > 0;

      const lessons = lessonsRaw.map((l) => {
        const canOpen = fullAccess || lessonInOpenFolder(l, openFolders);
        return {
        id: l.id,
        course_id: l.course_id,
        section_id: l.section_id ?? null,
        title: l.title,
        description: l.description,
        type: l.type,
        duration_label: l.duration_label,
        sort_order: l.sort_order,
        completed: completedSet.has(Number(l.id)),
        downloadable: lessonDownloadable(l),
        locked: hasAccess && !canOpen ? true : undefined,
        // Protected fields ONLY returned if enrolled (or the lesson's folder is opened) or admin
        ...(canOpen
          ? {
              download_url: isAdmin ? l.download_url || '' : undefined,
              youtube_id: l.type === 'video' ? l.youtube_id : undefined,
              drive_url: l.type === 'drive' ? l.drive_url : undefined,
              pdf_original_name: l.type === 'pdf' ? l.pdf_original_name : undefined,
              pdf_size: l.type === 'pdf' ? l.pdf_size : undefined,
            }
          : {}),
        };
      });

      return {
        ...course,
        is_published: Boolean(course.is_published),
        has_access: hasAccess,
        access_scope: fullAccess ? 'full' : hasAccess ? 'partial' : 'none',
        sections,
        lessons,
      };
    },

    // Access requires: admin, OR (course is published AND the student is enrolled).
    async getLessonWithAccess(lessonId, user) {
      const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
      if (!lesson) return { lesson: null, hasAccess: false };
      if (user.role === 'admin' || user.role === 'editor') return { lesson, hasAccess: true };
      const course = db.prepare('SELECT is_published FROM courses WHERE id = ?').get(lesson.course_id);
      if (!course?.is_published) return { lesson, hasAccess: false };
      const enr = db.prepare('SELECT 1 FROM enrollments WHERE user_id = ? AND course_id = ?').get(user.id, lesson.course_id);
      if (enr) return { lesson, hasAccess: true };
      return { lesson, hasAccess: lessonInOpenFolder(lesson, openFoldersFor(user.id, lesson.course_id)) };
    },

    async toggleLessonProgress(userId, lessonId, completed) {
      if (completed) {
        db.prepare('INSERT INTO lesson_progress (user_id, lesson_id, completed) VALUES (?, ?, 1) ON CONFLICT(user_id, lesson_id) DO UPDATE SET completed = 1, updated_at = datetime(\'now\')').run(
          userId,
          lessonId
        );
      } else {
        db.prepare('DELETE FROM lesson_progress WHERE user_id = ? AND lesson_id = ?').run(userId, lessonId);
      }
    },

    async createCourse(data) {
      const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM courses').get().m;
      const res = db
        .prepare(
          `INSERT INTO courses (title, subtitle, description, category, instructor, cover_theme, cover_image, price_label, is_published, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          data.title,
          data.subtitle,
          data.description,
          data.category,
          data.instructor,
          data.cover_theme,
          data.cover_image || '',
          data.price_label,
          data.is_published ? 1 : 0,
          Number(maxOrder) + 1
        );
      return db.prepare('SELECT * FROM courses WHERE id = ?').get(Number(res.lastInsertRowid));
    },

    async updateCourse(courseId, data) {
      db.prepare(
        `UPDATE courses SET title = ?, subtitle = ?, description = ?, category = ?, instructor = ?, cover_theme = ?, cover_image = ?, price_label = ?, is_published = ?
         WHERE id = ?`
      ).run(
        data.title,
        data.subtitle,
        data.description,
        data.category,
        data.instructor,
        data.cover_theme,
        data.cover_image || '',
        data.price_label,
        data.is_published ? 1 : 0,
        courseId
      );
      return db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
    },

    async deleteCourse(courseId) {
      const pdfLessons = db.prepare("SELECT pdf_filename FROM lessons WHERE course_id = ? AND type = 'pdf'").all(courseId);
      for (const l of pdfLessons) {
        if (l.pdf_filename) {
          const p = path.join(PDF_STORAGE_DIR, path.basename(l.pdf_filename));
          if (fs.existsSync(p)) fs.unlinkSync(p);
        }
      }
      db.prepare('DELETE FROM courses WHERE id = ?').run(courseId);
    },

    async createLesson(data) {
      const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM lessons WHERE course_id = ?').get(data.course_id).m;
      const res = db
        .prepare(
          `INSERT INTO lessons (course_id, title, description, type, youtube_id, drive_url, duration_label, pdf_filename, pdf_original_name, pdf_size, sort_order, section_id, download_url)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          data.course_id,
          data.title,
          data.description || '',
          data.type,
          data.youtube_id || '',
          data.drive_url || '',
          data.duration_label || '',
          data.pdf_filename || '',
          data.pdf_original_name || '',
          data.pdf_size || 0,
          Number(maxOrder) + 1,
          data.section_id || null,
          data.download_url || ''
        );
      return db.prepare('SELECT * FROM lessons WHERE id = ?').get(Number(res.lastInsertRowid));
    },

    // ---- Course folders (sections) ----
    async getSection(sectionId) {
      return db.prepare('SELECT * FROM course_sections WHERE id = ?').get(sectionId) || null;
    },

    async createSection(courseId, title, parentId = null) {
      const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM course_sections WHERE course_id = ?').get(courseId).m;
      const res = db
        .prepare('INSERT INTO course_sections (course_id, title, sort_order, parent_id) VALUES (?, ?, ?, ?)')
        .run(courseId, title, Number(maxOrder) + 1, parentId || null);
      return db.prepare('SELECT * FROM course_sections WHERE id = ?').get(Number(res.lastInsertRowid));
    },

    // Move a folder inside another folder (parentId null = top level of the course), at the end
    async setSectionParent(sectionId, parentId, sortOrder) {
      db.prepare('UPDATE course_sections SET parent_id = ?, sort_order = ? WHERE id = ?').run(parentId ?? null, sortOrder, sectionId);
    },

    async renameSection(sectionId, title) {
      db.prepare('UPDATE course_sections SET title = ? WHERE id = ?').run(title, sectionId);
    },

    // The folder's lessons and sub-folders are kept — they move one level up
    async deleteSection(sectionId) {
      inTransaction(() => {
        const parent = db.prepare('SELECT parent_id FROM course_sections WHERE id = ?').get(sectionId)?.parent_id ?? null;
        db.prepare('UPDATE lessons SET section_id = ? WHERE section_id = ?').run(parent, sectionId);
        db.prepare('UPDATE course_sections SET parent_id = ? WHERE parent_id = ?').run(parent, sectionId);
        db.prepare('DELETE FROM course_sections WHERE id = ?').run(sectionId);
      });
    },

    // Replace a student's payment records ([{ course_id, paid, amount }])
    async setStudentPayments(studentId, payments) {
      inTransaction(() => {
        db.prepare('DELETE FROM student_payments WHERE user_id = ?').run(studentId);
        const ins = db.prepare("INSERT INTO student_payments (user_id, course_id, paid, amount, updated_at) VALUES (?, ?, ?, ?, datetime('now'))");
        for (const p of payments) ins.run(studentId, p.course_id, p.paid ? 1 : 0, p.amount);
      });
    },

    // Every folder of every course (admin: choosing folders for a student)
    async listAllSections() {
      return db.prepare('SELECT id, course_id, title, sort_order, parent_id FROM course_sections ORDER BY course_id, sort_order ASC, id ASC').all();
    },

    // Replace the folders opened for a student
    async setStudentSections(studentId, sectionIds) {
      inTransaction(() => {
        db.prepare('DELETE FROM section_access WHERE user_id = ?').run(studentId);
        const ins = db.prepare('INSERT OR IGNORE INTO section_access (user_id, section_id) SELECT ?, id FROM course_sections WHERE id = ?');
        for (const id of sectionIds) ins.run(studentId, Number(id));
      });
    },

    async setSectionOrders(items) {
      const stmt = db.prepare('UPDATE course_sections SET sort_order = ? WHERE id = ?');
      inTransaction(() => items.forEach(({ id, sort_order }) => stmt.run(sort_order, id)));
    },

    async setLessonSection(lessonId, sectionId, sortOrder) {
      db.prepare('UPDATE lessons SET section_id = ?, sort_order = ? WHERE id = ?').run(sectionId || null, sortOrder, lessonId);
    },

    async setLessonOrders(items) {
      const stmt = db.prepare('UPDATE lessons SET sort_order = ? WHERE id = ?');
      inTransaction(() => items.forEach(({ id, sort_order }) => stmt.run(sort_order, id)));
    },

    async deleteLesson(lessonId) {
      const lesson = db.prepare('SELECT * FROM lessons WHERE id = ?').get(lessonId);
      if (lesson?.type === 'pdf' && lesson.pdf_filename) {
        const p = path.join(PDF_STORAGE_DIR, path.basename(lesson.pdf_filename));
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
      db.prepare('DELETE FROM lessons WHERE id = ?').run(lessonId);
    },

    async savePdfFile(buffer, originalName) {
      const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.pdf`;
      fs.writeFileSync(path.join(PDF_STORAGE_DIR, safeName), buffer);
      return { filename: safeName, originalName, size: buffer.length };
    },

    async getPdfBuffer(filename) {
      const filePath = path.join(PDF_STORAGE_DIR, path.basename(filename));
      if (!fs.existsSync(filePath)) return null;
      return fs.readFileSync(filePath);
    },

    async listStudents() {
      const students = db
        .prepare("SELECT id, full_name, username, phone, is_active, approval_status, download_status, notes, login_count, last_login_at, created_at FROM users WHERE role = 'student' ORDER BY id DESC")
        .all();
      const enrStmt = db.prepare('SELECT course_id FROM enrollments WHERE user_id = ?');
      const secStmt = db.prepare('SELECT section_id FROM section_access WHERE user_id = ?');
      const payStmt = db.prepare('SELECT course_id, paid, amount FROM student_payments WHERE user_id = ?');
      return students.map((s) => ({
        ...s,
        is_active: Boolean(s.is_active),
        course_ids: enrStmt.all(s.id).map((r) => Number(r.course_id)),
        section_ids: secStmt.all(s.id).map((r) => Number(r.section_id)),
        payments: payStmt.all(s.id).map((r) => ({ course_id: Number(r.course_id), paid: Boolean(r.paid), amount: Number(r.amount) || 0 })),
      }));
    },

    async createStudent({ full_name, username, phone, password, notes, course_ids = [] }) {
      const hash = await bcrypt.hash(password, 10);
      const userId = inTransaction(() => {
        const res = db
          .prepare("INSERT INTO users (full_name, username, phone, password_hash, role, is_active, notes) VALUES (?, ?, ?, ?, 'student', 1, ?)")
          .run(full_name, username, phone || '', hash, notes || '');
        const id = Number(res.lastInsertRowid);
        const insEnr = db.prepare('INSERT OR IGNORE INTO enrollments (user_id, course_id) VALUES (?, ?)');
        for (const cid of course_ids) insEnr.run(id, Number(cid));
        return id;
      });
      return {
        id: userId,
        full_name,
        username,
        phone: phone || '',
        is_active: true,
        approval_status: 'approved',
        notes: notes || '',
        course_ids: course_ids.map(Number),
      };
    },

    // Student self-signup: the account exists but can't log in until the teacher approves it.
    async registerStudent({ full_name, username, phone, password, notes }) {
      const hash = await bcrypt.hash(password, 10);
      const res = db
        .prepare("INSERT INTO users (full_name, username, phone, password_hash, role, is_active, approval_status, notes) VALUES (?, ?, ?, ?, 'student', 1, 'pending', ?)")
        .run(full_name, username, phone || '', hash, notes || '');
      return { id: Number(res.lastInsertRowid), full_name, username, approval_status: 'pending' };
    },

    // Approve / reject a student account. Leaving 'approved' also signs the student out everywhere.
    async setStudentApproval(studentId, status) {
      const sql =
        status === 'approved'
          ? "UPDATE users SET approval_status = ?, is_active = 1 WHERE id = ? AND role = 'student'"
          : "UPDATE users SET approval_status = ?, session_version = session_version + 1 WHERE id = ? AND role = 'student'";
      return db.prepare(sql).run(status, studentId).changes > 0;
    },

    async updateStudent(studentId, { full_name, phone, is_active, notes, password, course_ids }) {
      const hash = password ? await bcrypt.hash(password, 10) : null;
      inTransaction(() => {
        if (hash) {
          db.prepare("UPDATE users SET full_name = ?, phone = ?, is_active = ?, notes = ?, password_hash = ?, session_version = session_version + 1 WHERE id = ? AND role = 'student'").run(
            full_name,
            phone || '',
            is_active ? 1 : 0,
            notes || '',
            hash,
            studentId
          );
        } else {
          db.prepare("UPDATE users SET full_name = ?, phone = ?, is_active = ?, notes = ? WHERE id = ? AND role = 'student'").run(
            full_name,
            phone || '',
            is_active ? 1 : 0,
            notes || '',
            studentId
          );
        }
        if (Array.isArray(course_ids)) {
          db.prepare('DELETE FROM enrollments WHERE user_id = ?').run(studentId);
          const insEnr = db.prepare('INSERT OR IGNORE INTO enrollments (user_id, course_id) VALUES (?, ?)');
          for (const cid of course_ids) insEnr.run(studentId, Number(cid));
        }
      });
    },

    // Keeps only IDs of courses that actually exist (protects enrollment writes from bad input).
    async filterExistingCourseIds(ids) {
      const list = [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
      const exists = db.prepare('SELECT 1 FROM courses WHERE id = ?');
      return list.filter((id) => exists.get(id));
    },

    // Local mode streams PDFs through the server, so no signed links / direct uploads.
    async createPdfUploadUrl() {
      return null;
    },

    async getPdfAccessUrl() {
      return null;
    },

    async saveCoverImage(buffer, filename) {
      fs.mkdirSync(COVERS_STORAGE_DIR, { recursive: true });
      fs.writeFileSync(path.join(COVERS_STORAGE_DIR, path.basename(filename)), buffer);
      return `/api/covers/${path.basename(filename)}`;
    },

    // "اطلب تفعيل الكورس" — one click from a logged-in student on a locked course
    async requestCourseAccess(userId, courseId) {
      db.prepare(
        `INSERT INTO course_access_requests (user_id, course_id, status) VALUES (?, ?, 'pending')
         ON CONFLICT(user_id, course_id) DO UPDATE SET status = 'pending', created_at = datetime('now')`
      ).run(userId, courseId);
    },

    async listMyAccessRequests(userId) {
      return db
        .prepare('SELECT course_id, status FROM course_access_requests WHERE user_id = ?')
        .all(userId)
        .map((r) => ({ course_id: Number(r.course_id), status: r.status }));
    },

    // Requests for a course the student already has (teacher added it manually) are closed automatically.
    async listPendingAccessRequests() {
      db.prepare(
        `UPDATE course_access_requests SET status = 'approved'
         WHERE status = 'pending' AND EXISTS (SELECT 1 FROM enrollments e WHERE e.user_id = course_access_requests.user_id AND e.course_id = course_access_requests.course_id)`
      ).run();
      return db
        .prepare(
          `SELECT r.id, r.user_id, r.course_id, r.created_at, u.full_name, u.username, u.phone, c.title AS course_title
           FROM course_access_requests r
           JOIN users u ON u.id = r.user_id
           JOIN courses c ON c.id = r.course_id
           WHERE r.status = 'pending'
           ORDER BY r.created_at ASC, r.id ASC`
        )
        .all();
    },

    async resolveAccessRequest(requestId, status) {
      const req = db.prepare('SELECT user_id, course_id FROM course_access_requests WHERE id = ?').get(requestId);
      if (!req) return false;
      inTransaction(() => {
        if (status === 'approved') db.prepare('INSERT OR IGNORE INTO enrollments (user_id, course_id) VALUES (?, ?)').run(req.user_id, req.course_id);
        db.prepare('UPDATE course_access_requests SET status = ? WHERE id = ?').run(status, requestId);
      });
      return true;
    },

    async deleteStudent(studentId) {
      db.prepare("DELETE FROM users WHERE id = ? AND role = 'student'").run(studentId);
    },

    // Download permission: 'none' | 'pending' | 'approved' | 'rejected'
    async setDownloadStatus(studentId, status) {
      return db.prepare("UPDATE users SET download_status = ? WHERE id = ? AND role = 'student'").run(status, studentId).changes > 0;
    },

    async setLessonDownloadUrl(lessonId, url) {
      return db.prepare('UPDATE lessons SET download_url = ? WHERE id = ?').run(url || '', lessonId).changes > 0;
    },

    // ---- Assistant accounts (role 'editor'): only add content ----
    async touchLastSeen(userId) {
      db.prepare("UPDATE users SET last_seen_at = datetime('now') WHERE id = ?").run(userId);
    },

    async listEditors() {
      return db
        .prepare("SELECT id, full_name, username, phone, is_active, can_organize, notes, login_count, last_login_at, last_seen_at, created_at FROM users WHERE role = 'editor' ORDER BY id DESC")
        .all()
        .map((u) => ({ ...u, is_active: Boolean(u.is_active), can_organize: Boolean(u.can_organize) }));
    },

    async setEditorOrganize(id, allowed) {
      return db.prepare("UPDATE users SET can_organize = ? WHERE id = ? AND role = 'editor'").run(allowed ? 1 : 0, id).changes > 0;
    },

    async createEditor({ full_name, username, phone, password }) {
      const hash = await bcrypt.hash(password, 10);
      const res = db
        .prepare("INSERT INTO users (full_name, username, phone, password_hash, role, is_active, notes) VALUES (?, ?, ?, ?, 'editor', 1, '')")
        .run(full_name, username, phone || '', hash);
      return { id: Number(res.lastInsertRowid), full_name, username, phone: phone || '', is_active: true };
    },

    // Deactivating or changing the password signs the assistant out everywhere
    async updateEditor(id, { full_name, phone, is_active, password }) {
      const hash = password ? await bcrypt.hash(password, 10) : null;
      const bump = hash || !is_active ? ', session_version = session_version + 1' : '';
      const res = db
        .prepare(`UPDATE users SET full_name = ?, phone = ?, is_active = ?${hash ? ', password_hash = ?' : ''}${bump} WHERE id = ? AND role = 'editor'`)
        .run(...[full_name, phone || '', is_active ? 1 : 0, ...(hash ? [hash] : []), id]);
      return res.changes > 0;
    },

    async deleteEditor(id) {
      return db.prepare("DELETE FROM users WHERE id = ? AND role = 'editor'").run(id).changes > 0;
    },

    async createRequest({ student_name, phone, course_id, message }) {
      const res = db
        .prepare('INSERT INTO requests (student_name, phone, course_id, message, status) VALUES (?, ?, ?, ?, \'pending\')')
        .run(student_name, phone, course_id || null, message || '');
      return db.prepare('SELECT * FROM requests WHERE id = ?').get(Number(res.lastInsertRowid));
    },

    async listRequests() {
      return db
        .prepare(
          `SELECT r.*, c.title AS course_title
           FROM requests r
           LEFT JOIN courses c ON c.id = r.course_id
           ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.id DESC`
        )
        .all();
    },

    async updateRequestStatus(requestId, status) {
      db.prepare('UPDATE requests SET status = ? WHERE id = ?').run(status, requestId);
    },

    async deleteRequest(requestId) {
      db.prepare('DELETE FROM requests WHERE id = ?').run(requestId);
    },

    async recordLogin(userId) {
      db.prepare("UPDATE users SET login_count = login_count + 1, last_login_at = datetime('now') WHERE id = ?").run(userId);
    },

    async trackLessonActivity({ userId, lessonId, courseId, opens = 0, seconds = 0, duration = 0, position = 0, downloads = 0 }) {
      db.prepare(
        `INSERT INTO lesson_activity (user_id, lesson_id, course_id, open_count, seconds_spent, media_duration, max_position, download_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, lesson_id) DO UPDATE SET
           open_count = open_count + excluded.open_count,
           seconds_spent = seconds_spent + excluded.seconds_spent,
           media_duration = MAX(media_duration, excluded.media_duration),
           max_position = MAX(max_position, excluded.max_position),
           download_count = download_count + excluded.download_count,
           last_activity_at = datetime('now')`
      ).run(userId, lessonId, courseId, opens, seconds, duration, position, downloads);
    },

    async getAnalyticsOverview() {
      const students = db
        .prepare(
          `SELECT u.id, u.full_name, u.username, u.is_active, u.login_count, u.last_login_at,
                  COUNT(a.lesson_id) AS lessons_opened, COALESCE(SUM(a.open_count), 0) AS total_opens,
                  COALESCE(SUM(a.seconds_spent), 0) AS total_seconds, COALESCE(SUM(a.download_count), 0) AS total_downloads,
                  MAX(a.last_activity_at) AS last_activity_at
           FROM users u LEFT JOIN lesson_activity a ON a.user_id = u.id
           WHERE u.role = 'student'
           GROUP BY u.id
           ORDER BY total_seconds DESC, u.id DESC`
        )
        .all()
        .map((s) => ({ ...s, is_active: Boolean(s.is_active) }));
      const lessons = db
        .prepare(
          `SELECT l.id AS lesson_id, l.title, l.type, c.id AS course_id, c.title AS course_title,
                  COUNT(a.user_id) AS viewers, COALESCE(SUM(a.open_count), 0) AS total_opens,
                  COALESCE(SUM(a.seconds_spent), 0) AS total_seconds, COALESCE(SUM(a.download_count), 0) AS total_downloads
           FROM lessons l JOIN courses c ON c.id = l.course_id
           LEFT JOIN (SELECT la.* FROM lesson_activity la JOIN users su ON su.id = la.user_id AND su.role = 'student') a ON a.lesson_id = l.id
           GROUP BY l.id
           ORDER BY viewers DESC, total_seconds DESC, l.id`
        )
        .all();
      return { students, lessons };
    },

    async getStudentAnalytics(studentId) {
      return db
        .prepare(
          `SELECT a.*, l.title AS lesson_title, l.type AS lesson_type, c.title AS course_title,
                  CASE WHEN p.completed = 1 THEN 1 ELSE 0 END AS completed
           FROM lesson_activity a
           JOIN lessons l ON l.id = a.lesson_id
           JOIN courses c ON c.id = a.course_id
           LEFT JOIN lesson_progress p ON p.user_id = a.user_id AND p.lesson_id = a.lesson_id
           WHERE a.user_id = ?
           ORDER BY a.last_activity_at DESC, a.lesson_id`
        )
        .all(studentId)
        .map((r) => ({ ...r, completed: Boolean(r.completed) }));
    },

    async getAdminStats() {
      const students = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'student'").get().cnt;
      const courses = db.prepare('SELECT COUNT(*) AS cnt FROM courses').get().cnt;
      const lessons = db.prepare('SELECT COUNT(*) AS cnt FROM lessons').get().cnt;
      const pendingRequests = db.prepare("SELECT COUNT(*) AS cnt FROM requests WHERE status = 'pending'").get().cnt;
      const pendingSignups = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'student' AND approval_status = 'pending'").get().cnt;
      return {
        students: Number(students),
        courses: Number(courses),
        lessons: Number(lessons),
        pendingRequests: Number(pendingRequests),
        pendingSignups: Number(pendingSignups),
        provider: 'sqlite',
      };
    },
  };
}
