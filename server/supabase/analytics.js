import { assertOk, fetchAllRows } from './client.js';

// Student activity tracking + admin analytics. Aggregation happens inside Postgres
// (see analytics_* functions in supabase/schema.sql), so the server never pulls raw rows in bulk.
export function createAnalyticsQueries({ supabase }) {
  return {
    async recordLogin(userId) {
      assertOk(await supabase.rpc('record_user_login', { p_user_id: userId }), 'recordLogin');
    },

    async trackLessonActivity({ userId, lessonId, courseId, opens = 0, seconds = 0, duration = 0, position = 0, downloads = 0 }) {
      assertOk(
        await supabase.rpc('track_lesson_activity', {
          p_user_id: userId,
          p_lesson_id: lessonId,
          p_course_id: courseId,
          p_opens: opens,
          p_seconds: seconds,
          p_duration: duration,
          p_position: position,
          p_downloads: downloads,
        }),
        'trackLessonActivity'
      );
    },

    async getAnalyticsOverview() {
      const [students, lessons] = await Promise.all([
        fetchAllRows(() => supabase.rpc('analytics_students'), 'analytics_students'),
        fetchAllRows(() => supabase.rpc('analytics_lessons'), 'analytics_lessons'),
      ]);
      const num = (v) => Number(v || 0);
      return {
        students: students.map((s) => ({
          ...s,
          login_count: num(s.login_count),
          lessons_opened: num(s.lessons_opened),
          total_opens: num(s.total_opens),
          total_seconds: num(s.total_seconds),
          total_downloads: num(s.total_downloads),
        })),
        lessons: lessons.map((l) => ({
          ...l,
          viewers: num(l.viewers),
          total_opens: num(l.total_opens),
          total_seconds: num(l.total_seconds),
          total_downloads: num(l.total_downloads),
        })),
      };
    },

    async getStudentAnalytics(studentId) {
      const [activity, progress] = await Promise.all([
        fetchAllRows(
          () =>
            supabase
              .from('lesson_activity')
              .select('*, lessons(title, type, sort_order), courses(title)')
              .eq('user_id', studentId)
              .order('last_activity_at', { ascending: false })
              .order('lesson_id'),
          'getStudentAnalytics.activity'
        ),
        fetchAllRows(
          () => supabase.from('lesson_progress').select('lesson_id').eq('user_id', studentId).eq('completed', true),
          'getStudentAnalytics.progress'
        ),
      ]);
      const completed = new Set(progress.map((p) => Number(p.lesson_id)));
      return activity.map(({ lessons: lesson, courses: course, ...a }) => ({
        ...a,
        lesson_title: lesson?.title || '',
        lesson_type: lesson?.type || '',
        course_title: course?.title || '',
        completed: completed.has(Number(a.lesson_id)),
      }));
    },
  };
}
