// Folder-level access: a student can be given specific folders of a course instead of the whole
// course. A folder grant also opens every folder inside it (any depth).

// sections: [{ id, parent_id }] of one course; grantedIds: folder ids the student was given.
// Returns the Set of folder ids the student can open.
export function openFolderIds(sections, grantedIds) {
  const children = new Map();
  const known = new Set();
  for (const s of sections || []) {
    const id = Number(s.id);
    known.add(id);
    const parent = s.parent_id == null ? null : Number(s.parent_id);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(id);
  }
  const open = new Set();
  const queue = [...(grantedIds || [])].map(Number).filter((id) => known.has(id));
  while (queue.length) {
    const id = queue.shift();
    if (open.has(id)) continue;
    open.add(id);
    for (const child of children.get(id) || []) queue.push(child);
  }
  return open;
}

export function lessonInOpenFolder(lesson, openIds) {
  return lesson?.section_id != null && openIds.has(Number(lesson.section_id));
}

// Folders in tree order with their full path ("Week 1 › lec"), for pickers
export function folderPaths(sections) {
  const list = sections || [];
  const ids = new Set(list.map((s) => Number(s.id)));
  const byParent = new Map();
  for (const s of list) {
    const parent = s.parent_id != null && ids.has(Number(s.parent_id)) ? Number(s.parent_id) : null;
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(s);
  }
  const out = [];
  const seen = new Set();
  const walk = (parent, prefix, depth) => {
    for (const s of byParent.get(parent) || []) {
      if (seen.has(Number(s.id))) continue;
      seen.add(Number(s.id));
      const path = prefix ? `${prefix} › ${s.title}` : s.title;
      out.push({ ...s, path, depth });
      walk(Number(s.id), path, depth + 1);
    }
  };
  walk(null, '', 0);
  return out;
}
