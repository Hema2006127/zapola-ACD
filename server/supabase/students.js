import bcrypt from 'bcryptjs';
import { assertOk, fetchAllRows, toIdList } from './client.js';

const STUDENT_COLUMNS = 'id, full_name, username, phone, is_active, notes, created_at';

// Sync a student's enrollments to exactly `courseIds` without a "delete everything first" window:
// add the new ones, then remove only the ones no longer selected.
async function syncEnrollments(supabase, studentId, courseIds) {
  const ids = toIdList(courseIds);
  if (ids.length > 0) {
    assertOk(
      await supabase
        .from('enrollments')
        .upsert(ids.map((cid) => ({ user_id: studentId, course_id: cid })), { onConflict: 'user_id,course_id', ignoreDuplicates: true }),
      'syncEnrollments.add'
    );
  }
  let removal = supabase.from('enrollments').delete().eq('user_id', studentId);
  if (ids.length > 0) removal = removal.not('course_id', 'in', `(${ids.join(',')})`);
  assertOk(await removal, 'syncEnrollments.remove');
}

export function createStudentQueries({ supabase }) {
  return {
    async listStudents() {
      const students = assertOk(
        await supabase.from('users').select(STUDENT_COLUMNS).eq('role', 'student').order('id', { ascending: false }),
        'listStudents.users'
      );
      const enrs = await fetchAllRows(() => supabase.from('enrollments').select('user_id, course_id').order('user_id').order('course_id'), 'listStudents.enrollments');
      const byUser = new Map();
      for (const e of enrs) {
        const uid = Number(e.user_id);
        if (!byUser.has(uid)) byUser.set(uid, []);
        byUser.get(uid).push(Number(e.course_id));
      }
      return students.map((s) => ({ ...s, is_active: Boolean(s.is_active), course_ids: byUser.get(Number(s.id)) || [] }));
    },

    async createStudent({ full_name, username, phone, password, notes, course_ids = [] }) {
      const created = assertOk(
        await supabase
          .from('users')
          .insert({
            full_name,
            username,
            phone: phone || '',
            password_hash: await bcrypt.hash(password, 10),
            role: 'student',
            is_active: true,
            notes: notes || '',
          })
          .select(STUDENT_COLUMNS)
          .single(),
        'createStudent.user'
      );

      const ids = toIdList(course_ids);
      if (ids.length > 0) {
        const { error } = await supabase.from('enrollments').insert(ids.map((cid) => ({ user_id: created.id, course_id: cid })));
        if (error) {
          // Roll back so a retry doesn't fail with "username already exists"
          await supabase.from('users').delete().eq('id', created.id);
          throw new Error(`[Supabase createStudent.enrollments] ${error.message}`);
        }
      }

      return { ...created, is_active: Boolean(created.is_active), course_ids: ids };
    },

    async updateStudent(studentId, { full_name, phone, is_active, notes, password, course_ids }) {
      const patch = { full_name, phone: phone || '', is_active: Boolean(is_active), notes: notes || '' };
      if (password) {
        const existing = assertOk(await supabase.from('users').select('session_version').eq('id', studentId).single(), 'updateStudent.sv');
        patch.password_hash = await bcrypt.hash(password, 10);
        patch.session_version = Number(existing.session_version || 1) + 1;
      }
      assertOk(await supabase.from('users').update(patch).eq('id', studentId).eq('role', 'student'), 'updateStudent.user');

      if (Array.isArray(course_ids)) await syncEnrollments(supabase, studentId, course_ids);
    },

    async deleteStudent(studentId) {
      assertOk(await supabase.from('users').delete().eq('id', studentId).eq('role', 'student'), 'deleteStudent');
    },
  };
}
