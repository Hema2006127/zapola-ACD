import { assertOk } from './client.js';
import { folderGrants } from './courses.js';
import { lessonInOpenFolder, openFolderIds } from '../folderAccess.js';

export function createLessonQueries({ supabase, storage }) {
  return {
    // Access requires: admin, OR (course is published AND the student is enrolled).
    async getLessonWithAccess(lessonId, user) {
      const { data: row, error } = await supabase.from('lessons').select('*, courses(is_published)').eq('id', lessonId).maybeSingle();
      if (error) throw new Error(`[Supabase getLessonWithAccess] ${error.message}`);
      if (!row) return { lesson: null, hasAccess: false };

      const { courses: course, ...lesson } = row;
      if (user.role === 'admin' || user.role === 'editor') return { lesson, hasAccess: true };
      if (!course?.is_published) return { lesson, hasAccess: false };

      const { data: enr } = await supabase
        .from('enrollments')
        .select('id')
        .eq('user_id', user.id)
        .eq('course_id', lesson.course_id)
        .maybeSingle();
      if (enr) return { lesson, hasAccess: true };
      // Folder opened for this student?
      if (lesson.section_id == null) return { lesson, hasAccess: false };
      const granted = (await folderGrants(supabase, user.id)).filter((g) => g.course_id === Number(lesson.course_id)).map((g) => g.section_id);
      if (!granted.length) return { lesson, hasAccess: false };
      const { data: sections } = await supabase.from('course_sections').select('*').eq('course_id', lesson.course_id);
      return { lesson, hasAccess: lessonInOpenFolder(lesson, openFolderIds(sections || [], granted)) };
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
            ...(data.section_id ? { section_id: data.section_id } : {}),
            // only sent when set, so adding lessons keeps working before schema.sql is re-run
            ...(data.download_url ? { download_url: data.download_url } : {}),
          })
          .select()
          .single(),
        'createLesson'
      );
    },

    // ---- Course folders (sections) ----
    async getSection(sectionId) {
      const { data, error } = await supabase.from('course_sections').select('*').eq('id', sectionId).maybeSingle();
      if (error) return null;
      return data || null;
    },

    async createSection(courseId, title, parentId = null) {
      const { data: maxRow } = await supabase
        .from('course_sections')
        .select('sort_order')
        .eq('course_id', courseId)
        .order('sort_order', { ascending: false })
        .limit(1)
        .maybeSingle();
      const { data, error } = await supabase
        .from('course_sections')
        .insert({ course_id: courseId, title, sort_order: Number(maxRow?.sort_order || 0) + 1, ...(parentId ? { parent_id: parentId } : {}) })
        .select()
        .single();
      if (error) {
        const err = new Error(`[Supabase createSection] ${error.message}`);
        err.schemaMissing = /course_sections|section_id|parent_id/.test(error.message);
        throw err;
      }
      return data;
    },

    // Move a folder inside another folder (parentId null = top level of the course), at the end
    async setSectionParent(sectionId, parentId, sortOrder) {
      assertOk(
        await supabase.from('course_sections').update({ parent_id: parentId ?? null, sort_order: sortOrder }).eq('id', sectionId),
        'setSectionParent'
      );
    },

    async renameSection(sectionId, title) {
      assertOk(await supabase.from('course_sections').update({ title }).eq('id', sectionId), 'renameSection');
    },

    // The folder's lessons and sub-folders are kept — they move one level up
    async deleteSection(sectionId) {
      const { data: sec } = await supabase.from('course_sections').select('*').eq('id', sectionId).maybeSingle();
      const parent = sec?.parent_id ?? null;
      assertOk(await supabase.from('lessons').update({ section_id: parent }).eq('section_id', sectionId), 'deleteSection.lessons');
      if (sec && 'parent_id' in sec) {
        assertOk(await supabase.from('course_sections').update({ parent_id: parent }).eq('parent_id', sectionId), 'deleteSection.children');
      }
      assertOk(await supabase.from('course_sections').delete().eq('id', sectionId), 'deleteSection');
    },

    // Every folder of every course (admin: choosing folders for a student)
    async listAllSections() {
      const { data, error } = await supabase.from('course_sections').select('*').order('course_id').order('sort_order').order('id');
      if (error) return [];
      return (data || []).map((s) => ({ id: s.id, course_id: s.course_id, title: s.title, sort_order: s.sort_order, parent_id: s.parent_id ?? null }));
    },

    // Replace the folders opened for a student
    async setStudentSections(studentId, sectionIds) {
      const ids = [...new Set(sectionIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
      if (ids.length) {
        const { error } = await supabase
          .from('section_access')
          .upsert(ids.map((sid) => ({ user_id: studentId, section_id: sid })), { onConflict: 'user_id,section_id', ignoreDuplicates: true });
        if (error) {
          const err = new Error(`[Supabase setStudentSections] ${error.message}`);
          err.schemaMissing = /section_access/.test(error.message);
          throw err;
        }
      }
      let removal = supabase.from('section_access').delete().eq('user_id', studentId);
      if (ids.length) removal = removal.not('section_id', 'in', `(${ids.join(',')})`);
      const { error } = await removal;
      if (error && !/section_access/.test(error.message)) throw new Error(`[Supabase setStudentSections.remove] ${error.message}`);
    },

    async setSectionOrders(items) {
      for (const { id, sort_order } of items) {
        assertOk(await supabase.from('course_sections').update({ sort_order }).eq('id', id), 'setSectionOrders');
      }
    },

    async setLessonSection(lessonId, sectionId, sortOrder) {
      assertOk(await supabase.from('lessons').update({ section_id: sectionId || null, sort_order: sortOrder }).eq('id', lessonId), 'setLessonSection');
    },

    async setLessonOrders(items) {
      for (const { id, sort_order } of items) {
        assertOk(await supabase.from('lessons').update({ sort_order }).eq('id', id), 'setLessonOrders');
      }
    },

    async deleteLesson(lessonId) {
      const { data: lesson } = await supabase.from('lessons').select('type, pdf_filename').eq('id', lessonId).maybeSingle();
      if (lesson?.type === 'pdf') await storage.removePdfFiles([lesson.pdf_filename]);
      assertOk(await supabase.from('lessons').delete().eq('id', lessonId), 'deleteLesson');
    },
  };
}
