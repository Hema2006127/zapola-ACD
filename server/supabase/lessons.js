import { assertOk } from './client.js';

export function createLessonQueries({ supabase, storage }) {
  return {
    // Access requires: admin, OR (course is published AND the student is enrolled).
    async getLessonWithAccess(lessonId, user) {
      const { data: row, error } = await supabase.from('lessons').select('*, courses(is_published)').eq('id', lessonId).maybeSingle();
      if (error) throw new Error(`[Supabase getLessonWithAccess] ${error.message}`);
      if (!row) return { lesson: null, hasAccess: false };

      const { courses: course, ...lesson } = row;
      if (user.role === 'admin') return { lesson, hasAccess: true };
      if (!course?.is_published) return { lesson, hasAccess: false };

      const { data: enr } = await supabase
        .from('enrollments')
        .select('id')
        .eq('user_id', user.id)
        .eq('course_id', lesson.course_id)
        .maybeSingle();
      return { lesson, hasAccess: Boolean(enr) };
    },

    async toggleLessonProgress(userId, lessonId, completed) {
      if (completed) {
        assertOk(
          await supabase
            .from('lesson_progress')
            .upsert({ user_id: userId, lesson_id: lessonId, completed: true, updated_at: new Date().toISOString() }, { onConflict: 'user_id,lesson_id' }),
          'toggleLessonProgress.upsert'
        );
      } else {
        assertOk(await supabase.from('lesson_progress').delete().eq('user_id', userId).eq('lesson_id', lessonId), 'toggleLessonProgress.delete');
      }
    },

    async createLesson(data) {
      const { data: maxRow } = await supabase
        .from('lessons')
        .select('sort_order')
        .eq('course_id', data.course_id)
        .order('sort_order', { ascending: false })
        .limit(1)
        .maybeSingle();

      return assertOk(
        await supabase
          .from('lessons')
          .insert({
            course_id: data.course_id,
            title: data.title,
            description: data.description || '',
            type: data.type,
            youtube_id: data.youtube_id || '',
            // Only sent for Drive lessons, so video/PDF lessons keep working even before the Drive migration SQL runs
            ...(data.type === 'drive' ? { drive_url: data.drive_url } : {}),
            duration_label: data.duration_label || '',
            pdf_filename: data.pdf_filename || '',
            pdf_original_name: data.pdf_original_name || '',
            pdf_size: data.pdf_size || 0,
            sort_order: Number(maxRow?.sort_order || 0) + 1,
          })
          .select()
          .single(),
        'createLesson'
      );
    },

    async deleteLesson(lessonId) {
      const { data: lesson } = await supabase.from('lessons').select('type, pdf_filename').eq('id', lessonId).maybeSingle();
      if (lesson?.type === 'pdf') await storage.removePdfFiles([lesson.pdf_filename]);
      assertOk(await supabase.from('lessons').delete().eq('id', lessonId), 'deleteLesson');
    },
  };
}
