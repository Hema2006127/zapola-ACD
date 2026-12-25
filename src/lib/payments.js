// Student payments: per course — paid or not + amount (entered by the teacher).

export const formatMoney = (n) => `${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م`;

// Courses a student has: the whole course, or some of its folders
export function studentCourseIds(student, folders) {
  const ids = new Set((student.course_ids || []).map(Number));
  const bySection = new Map((folders || []).map((f) => [Number(f.id), Number(f.course_id)]));
  for (const sid of student.section_ids || []) {
    const cid = bySection.get(Number(sid));
    if (cid) ids.add(cid);
  }
  return [...ids];
}

// { total, paidCourses, unpaidCourseIds } for one student
export function paymentSummary(student, folders) {
  const byCourse = new Map((student.payments || []).map((p) => [Number(p.course_id), p]));
  let total = 0;
  let paidCourses = 0;
  const unpaidCourseIds = [];
  for (const cid of studentCourseIds(student, folders)) {
    const p = byCourse.get(cid);
    if (p?.paid) {
      total += Number(p.amount) || 0;
      paidCourses += 1;
    } else unpaidCourseIds.push(cid);
  }
  return { total, paidCourses, unpaidCourseIds, byCourse };
}
