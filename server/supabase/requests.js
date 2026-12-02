import { assertOk } from './client.js';

export function createRequestQueries({ supabase }) {
  return {
    async createRequest({ student_name, phone, course_id, message }) {
      return assertOk(
        await supabase
          .from('requests')
          .insert({ student_name, phone, course_id: course_id || null, message: message || '', status: 'pending' })
          .select()
          .single(),
        'createRequest'
      );
    },

    async listRequests() {
      const reqs = assertOk(await supabase.from('requests').select('*, courses(title)').order('id', { ascending: false }), 'listRequests');
      // Pending first, then newest first
      reqs.sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (a.status !== 'pending' && b.status === 'pending') return 1;
        return Number(b.id) - Number(a.id);
      });
      return reqs.map(({ courses, ...r }) => ({ ...r, course_title: courses?.title || null }));
    },

    async updateRequestStatus(requestId, status) {
      assertOk(await supabase.from('requests').update({ status }).eq('id', requestId), 'updateRequestStatus');
    },

    async deleteRequest(requestId) {
      assertOk(await supabase.from('requests').delete().eq('id', requestId), 'deleteRequest');
    },
  };
}
