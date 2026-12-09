import React from 'react';
import { Folder } from 'lucide-react';
import { folderPaths } from '../lib/folders';

// Student form: open specific folders of a course instead of the whole course.
// A folder also opens every folder inside it. Courses already checked in full are skipped.
export default function StudentFolderPicker({ courses, folders, courseIds, value, onChange }) {
  const selected = new Set((value || []).map(Number));
  const list = courses
    .filter((c) => !courseIds.includes(c.id))
    .map((c) => ({ course: c, folders: folderPaths(folders.filter((f) => Number(f.course_id) === Number(c.id))) }))
    .filter((x) => x.folders.length > 0);

  if (list.length === 0) return null;

  const toggle = (id) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  };

  return (
    <div>
      <label className="field-label">أو فولدرات معينة بس (بدل الكورس كامل)</label>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '220px', overflowY: 'auto' }}>
        {list.map(({ course, folders: tree }) => {
          const chosen = tree.filter((f) => selected.has(Number(f.id))).length;
          return (
            <details
              key={course.id}
              open={chosen > 0}
              style={{ border: '1px solid var(--border-warm)', borderRadius: '10px', padding: '0.4rem 0.65rem', fontSize: '0.86rem' }}
            >
              <summary style={{ cursor: 'pointer', fontWeight: 700, color: 'var(--navy-deep)' }}>
                {course.title}
                {chosen > 0 && <span style={{ color: 'var(--green-text)', marginInlineStart: '6px' }}>({chosen} مفعّل)</span>}
              </summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px' }}>
                {tree.map((f) => {
                  // opened through a parent folder that's already checked
                  let p = f.parent;
                  let viaParent = false;
                  while (p != null) {
                    if (selected.has(p)) viaParent = true;
                    p = tree.find((x) => Number(x.id) === p)?.parent ?? null;
                  }
                  return (
                    <label
                      key={f.id}
                      style={{ display: 'flex', alignItems: 'center', gap: '6px', paddingInlineStart: `${f.depth * 18}px`, cursor: viaParent ? 'default' : 'pointer' }}
                    >
                      <input type="checkbox" checked={viaParent || selected.has(Number(f.id))} disabled={viaParent} onChange={() => toggle(Number(f.id))} />
                      <Folder size={14} color="#9a6e17" />
                      <span>{f.title}</span>
                      {viaParent && <span style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>(مع الفولدر اللي فوقه)</span>}
                    </label>
                  );
                })}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}
