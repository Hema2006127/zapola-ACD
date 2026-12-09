import { lessonDownloadable } from '../utils.js';
import { assertOk, fetchAllRows, toIdList } from './client.js';
import { lessonInOpenFolder, openFolderIds } from '../folderAccess.js';

function lessonPreview(l) {
  return {
    id: l.id,
    title: l.title,
    description: l.description,
    type: l.type,
    duration_label: l.duration_label,
    sort_order: l.sort_order,
    section_id: l.section_id ?? null,
  };
}

function courseRow(data) {
  return {
    title: data.title,
    subtitle: data.subtitle,
    description: data.description,
    category: data.category,
    instructor: data.instructor,
    cover_theme: data.cover_theme,
    cover_image: data.cover_image || '',
    price_label: data.price_label,
    is_published: Boolean(data.is_published),
  };
}

// Folders opened for a student instead of the whole course: [{ section_id, course_id }].
// Empty if schema.sql hasn't been re-run yet (section_access table missing).
export async function folderGrants(supabase, userId) {
  const { data, error } = await supabase.from('section_access').select('section_id').eq('user_id', userId);
  if (error || !data?.length) return [];
  const ids = data.map((r) => Number(r.section_id));
  const { data: secs, error: secErr } = await supabase.from('course_sections').select('id, course_id').in('id', ids);
  if (secErr) return [];
  return (secs || []).map((s) => ({ section_id: Number(s.id), course_id: Number(s.course_id) }));
}

async function isEnrolled(supabase, userId, courseId) {
  const { data } = await supabase.from('enrollments').select('id').eq('user_id', userId).eq('course_id', courseId).maybeSingle();
  return Boolean(data);
}

// The catalog (courses, lessons, folders) is the same for every visitor and changes rarely,
// so non-admin reads are kept in memory for a short time. Admin reads always hit the database,
// and any admin change clears the cache (see clearCatalogCache in app.js).
const CATALOG_TTL_MS = 60_000;

export function createCourseQueries({ supabase, storage }) {
  const cache = new Map();
  async function cached(key, useCache, load) {
    if (!useCache) return load();
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CATALOG_TTL_MS) return hit.value;
    const value = await load();
    cache.set(key, { value, at: Date.now() });
    return value;
  }

  // Courses + all lesson previews (no protected fields)
  async function loadCatalog(isAdmin) {
    let query = supabase.from('courses').select('*').order('sort_order', { ascending: true }).order('id', { ascending: false });
    if (!isAdmin) query = query.eq('is_published', true);
    // Never select youtube_id / drive_url / pdf_filename here — this list is public.
    const [coursesRes, lessons] = await Promise.all([
      query,
      fetchAllRows(
        () =>
          supabase
            .from('lessons')
            .select('id, course_id, title, description, type, duration_label, sort_order')
            .order('sort_order', { ascending: true })
            .order('id', { ascending: true }),
        'listCoursesWithSummary.lessons'
      ),
    ]);
    return { courses: assertOk(coursesRes, 'listCoursesWithSummary.courses'), lessons };
  }

  // One course with its full lesson rows and folders (filtered per user afterwards)
  async function loadCourse(courseId) {
    const [courseRes, lessonsRes, sectionsRes] = await Promise.all([
      supabase.from('courses').select('*').eq('id', courseId).maybeSingle(),
      supabase.from('lessons').select('*').eq('course_id', courseId).order('sort_order', { ascending: true }).order('id', { ascending: true }),
      // Folders (empty list if schema.sql hasn't been re-run yet)
      supabase
        .from('course_sections')
        .select('*')
        .eq('course_id', courseId)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
    ]);
    if (courseRes.error) throw new Error(`[Supabase getCourseDetail] ${courseRes.error.message}`);
    return {
      course: courseRes.data || null,
      lessons: assertOk(lessonsRes, 'getCourseDetail.lessons'),
      sections: sectionsRes.error ? [] : (sectionsRes.data || []).map((s) => ({ id: s.id, title: s.title, sort_order: s.sort_order, parent_id: s.parent_id ?? null })),
    };
  }

  return {
    clearCatalogCache() {
      cache.clear();
    },

    async listCoursesWithSummary(user) {
      const isAdmin = user?.role === 'admin' || user?.role === 'editor';
      const isStudent = user?.role === 'student';
      const [{ courses, lessons }, enrs, grants] = await Promise.all([
        cached('catalog', !isAdmin, () => loadCatalog(isAdmin)),
        isStudent ? supabase.from('enrollments').select('course_id').eq('user_id', user.id).then((r) => assertOk(r, 'listCoursesWithSummary.enr')) : [],
        isStudent ? folderGrants(supabase, user.id) : [],
      ]);
      const enrolledIds = new Set(enrs.map((r) => Number(r.course_id)));
      const partialIds = new Set(grants.map((g) => g.course_id));

      const lessonsByCourse = new Map();
      for (const l of lessons) {
        const cid = Number(l.course_id);
        if (!lessonsByCourse.has(cid)) lessonsByCourse.set(cid, []);
        lessonsByCourse.get(cid).push(l);
      }

      return courses.map((c) => {
        const cLessons = lessonsByCourse.get(Number(c.id)) || [];
        const full = isAdmin || enrolledIds.has(Number(c.id));
        const hasAccess = full || partialIds.has(Number(c.id));
        return {
          ...c,
          is_published: Boolean(c.is_published),
          video_count: cLessons.filter((l) => l.type === 'video').length,
          pdf_count: cLessons.filter((l) => l.type === 'pdf').length,
          drive_count: cLessons.filter((l) => l.type === 'drive').length,
          has_access: hasAccess,
          access_scope: full ? 'full' : hasAccess ? 'partial' : 'none',
          lessons_preview: cLessons.map(lessonPreview),
        };
      });
    },

    async getCourseDetail(courseId, user) {
      const isAdmin = user?.role === 'admin' || user?.role === 'editor';
      const isStudent = user?.role === 'student';
      const [{ course, lessons: lessonsRaw, sections }, enrolled, grants, prog] = await Promise.all([
        cached(`course:${courseId}`, !isAdmin, () => loadCourse(courseId)),
        isStudent ? isEnrolled(supabase, user.id, courseId) : false,
        isStudent ? folderGrants(supabase, user.id) : [],
        user
          ? supabase
              .from('lesson_progress')
              .select('lesson_id')
              .eq('user_id', user.id)
              .eq('completed', true)
              .then((r) => assertOk(r, 'getCourseDetail.progress'))
          : [],
      ]);
      if (!course) return null;
      if (!course.is_published && !isAdmin) return null;

      const fullAccess = isAdmin || enrolled;
      // Not the whole course? Maybe some folders were opened for this student.
      const granted = fullAccess ? [] : grants.filter((g) => g.course_id === Number(courseId)).map((g) => g.section_id);
      const openFolders = granted.length ? openFolderIds(sections, granted) : new Set();
      const hasAccess = fullAccess || openFolders.size > 0;
      const completedSet = new Set(prog.map((r) => Number(r.lesson_id)));

      const lessons = lessonsRaw.map((l) => {
        const canOpen = fullAccess || lessonInOpenFolder(l, openFolders);
        return {
        ...lessonPreview(l),
        course_id: l.course_id,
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

    async createCourse(data) {
      const { data: maxRow } = await supabase.from('courses').select('sort_order').order('sort_order', { ascending: false }).limit(1).maybeSingle();
      return assertOk(
        await supabase
          .from('courses')
          .insert({ ...courseRow(data), sort_order: Number(maxRow?.sort_order || 0) + 1 })
          .select()
          .single(),
        'createCourse'
      );
    },

    async updateCourse(courseId, data) {
      return assertOk(await supabase.from('courses').update(courseRow(data)).eq('id', courseId).select().single(), 'updateCourse');
    },

    async deleteCourse(courseId) {
      const pdfs = assertOk(await supabase.from('lessons').select('pdf_filename').eq('course_id', courseId).eq('type', 'pdf'), 'deleteCourse.pdfs');
      await storage.removePdfFiles(pdfs.map((p) => p.pdf_filename));
      assertOk(await supabase.from('courses').delete().eq('id', courseId), 'deleteCourse');
    },

    // Keeps only IDs of courses that actually exist (protects enrollment writes from bad input).
    async filterExistingCourseIds(ids) {
      const list = toIdList(ids);
      if (list.length === 0) return [];
      const rows = assertOk(await supabase.from('courses').select('id').in('id', list), 'filterExistingCourseIds');
      const existing = new Set(rows.map((r) => Number(r.id)));
      return list.filter((id) => existing.has(id));
    },
  };
}
