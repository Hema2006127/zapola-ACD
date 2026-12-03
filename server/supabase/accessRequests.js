import { assertOk, toIdList } from './client.js';

// "اطلب تفعيل الكورس": a logged-in student asks the teacher to unlock a course with one click.
export function createAccessRequestQueries({ supabase }) {
  return {
    // (Re)opens the request as pending — a rejected student may ask again.
    async requestCourseAccess(userId, courseId) {
      const { error } = await supabase
        .from('course_access_requests')
        .upsert(
          { user_id: userId, course_id: courseId, status: 'pending', created_at: new Date().toISOString() },
          { onConflict: 'user_id,course_id' }
        );
      if (error) {
        const err = new Error(`[Supabase requestCourseAccess] ${error.message}`);
        err.schemaMissing = /course_access_requests/.test(error.message);
        throw err;
      }
    },

    async listMyAccessRequests(userId) {
      return assertOk(
        await supabase.from('course_access_requests').select('course_id, status').eq('user_id', userId),
        'listMyAccessRequests'
      ).map((r) => ({ course_id: Number(r.course_id), status: r.status }));
    },

    // Pending requests with student + course names. Requests for a course the student
    // already has (e.g. the teacher added it from the student's account) are closed automatically.
    async listPendingAccessRequests() {
      const reqs = assertOk(
        await supabase
          .from('course_access_requests')
          .select('id, user_id, course_id, created_at')
          .eq('status', 'pending')
          .order('created_at', { ascending: true }),
        'listPendingAccessRequests'
      );
      if (reqs.length === 0) return [];

      const userIds = toIdList(reqs.map((r) => r.user_id));
      const courseIds = toIdList(reqs.map((r) => r.course_id));
      const [users, courses, enrs] = await Promise.all([
        supabase.from('users').select('id, full_name, username, phone').in('id', userIds),
        supabase.from('courses').select('id, title').in('id', courseIds),
        supabase.from('enrollments').select('user_id, course_id').in('user_id', userIds),
      ]);
      const userById = new Map(assertOk(users, 'listPendingAccessRequests.users').map((u) => [Number(u.id), u]));
      const courseById = new Map(assertOk(courses, 'listPendingAccessRequests.courses').map((c) => [Number(c.id), c]));
      const enrolled = new Set(assertOk(enrs, 'listPendingAccessRequests.enrollments').map((e) => `${e.user_id}:${e.course_id}`));

      const stale = reqs.filter((r) => enrolled.has(`${r.user_id}:${r.course_id}`)).map((r) => r.id);
      if (stale.length) await supabase.from('course_access_requests').update({ status: 'approved' }).in('id', stale);

      return reqs
        .filter((r) => !enrolled.has(`${r.user_id}:${r.course_id}`))
        .map((r) => {
          const u = userById.get(Number(r.user_id));
          const c = courseById.get(Number(r.course_id));
          return {
            id: Number(r.id),
            user_id: Number(r.user_id),
            course_id: Number(r.course_id),
            created_at: r.created_at,
            full_name: u?.full_name || '',
            username: u?.username || '',
            phone: u?.phone || '',
            course_title: c?.title || '',
          };
        });
    },

    // approved → the course is unlocked for the student right away
    async resolveAccessRequest(requestId, status) {
      const req = assertOk(
        await supabase.from('course_access_requests').select('id, user_id, course_id').eq('id', requestId).maybeSingle(),
        'resolveAccessRequest.read'
      );
      if (!req) return false;
      if (status === 'approved') {
        assertOk(
          await supabase
            .from('enrollments')
            .upsert({ user_id: req.user_id, course_id: req.course_id }, { onConflict: 'user_id,course_id', ignoreDuplicates: true }),
          'resolveAccessRequest.enroll'
        );
      }
      assertOk(await supabase.from('course_access_requests').update({ status }).eq('id', requestId), 'resolveAccessRequest.update');
      return true;
    },
  };
}
