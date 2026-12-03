import { assertOk, fetchAllRows, toIdList } from './client.js';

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

async function isEnrolled(supabase, userId, courseId) {
  const { data } = await supabase.from('enrollments').select('id').eq('user_id', userId).eq('course_id', courseId).maybeSingle();
  return Boolean(data);
}

export function createCourseQueries({ supabase, storage }) {
  return {
    async listCoursesWithSummary(user) {
      const isAdmin = user?.role === 'admin';
      let query = supabase.from('courses').select('*').order('sort_order', { ascending: true }).order('id', { ascending: false });
      if (!isAdmin) query = query.eq('is_published', true);
      const courses = assertOk(await query, 'listCoursesWithSummary.courses');

      const enrolledIds = new Set();
      if (user?.role === 'student') {
        const enrs = assertOk(await supabase.from('enrollments').select('course_id').eq('user_id', user.id), 'listCoursesWithSummary.enr');
        for (const r of enrs) enrolledIds.add(Number(r.course_id));
      }

      // Never select youtube_id / drive_url / pdf_filename here — this list is public.
      const lessons = await fetchAllRows(
        () =>
          supabase
            .from('lessons')
            .select('id, course_id, title, description, type, duration_label, sort_order')
            .order('sort_order', { ascending: true })
            .order('id', { ascending: true }),
        'listCoursesWithSummary.lessons'
      );

      const lessonsByCourse = new Map();
      for (const l of lessons) {
        const cid = Number(l.course_id);
        if (!lessonsByCourse.has(cid)) lessonsByCourse.set(cid, []);
        lessonsByCourse.get(cid).push(l);
      }

      return courses.map((c) => {
        const cLessons = lessonsByCourse.get(Number(c.id)) || [];
        return {
          ...c,
          is_published: Boolean(c.is_published),
          video_count: cLessons.filter((l) => l.type === 'video').length,
          pdf_count: cLessons.filter((l) => l.type === 'pdf').length,
          drive_count: cLessons.filter((l) => l.type === 'drive').length,
          has_access: isAdmin || enrolledIds.has(Number(c.id)),
          lessons_preview: cLessons.map(lessonPreview),
        };
      });
    },

    async getCourseDetail(courseId, user) {
      const { data: course, error } = await supabase.from('courses').select('*').eq('id', courseId).maybeSingle();
      if (error) throw new Error(`[Supabase getCourseDetail] ${error.message}`);
      if (!course) return null;

      const isAdmin = user?.role === 'admin';
      if (!course.is_published && !isAdmin) return null;

      const hasAccess = isAdmin || (user?.role === 'student' && (await isEnrolled(supabase, user.id, courseId)));

      const lessonsRaw = assertOk(
        await supabase
          .from('lessons')
          .select('*')
          .eq('course_id', courseId)
          .order('sort_order', { ascending: true })
          .order('id', { ascending: true }),
        'getCourseDetail.lessons'
      );

      const completedSet = new Set();
      if (user) {
        const prog = assertOk(
          await supabase.from('lesson_progress').select('lesson_id').eq('user_id', user.id).eq('completed', true),
          'getCourseDetail.progress'
        );
        for (const r of prog) completedSet.add(Number(r.lesson_id));
      }

      const lessons = lessonsRaw.map((l) => ({
        ...lessonPreview(l),
        course_id: l.course_id,
        completed: completedSet.has(Number(l.id)),
        // Protected fields ONLY returned if enrolled or admin
        ...(hasAccess
          ? {
              youtube_id: l.type === 'video' ? l.youtube_id : undefined,
              drive_url: l.type === 'drive' ? l.drive_url : undefined,
              pdf_original_name: l.type === 'pdf' ? l.pdf_original_name : undefined,
              pdf_size: l.type === 'pdf' ? l.pdf_size : undefined,
            }
          : {}),
      }));

      // Folders (empty list if schema.sql hasn't been re-run yet)
      const { data: sections } = await supabase
        .from('course_sections')
        .select('id, title, sort_order')
        .eq('course_id', courseId)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true });

      return { ...course, is_published: Boolean(course.is_published), has_access: hasAccess, sections: sections || [], lessons };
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
