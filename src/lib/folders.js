// Course folders can live inside other folders (section.parent_id). Helpers to show them as a tree.

// Folders in tree order with their full path ("Week 1 › lec") and depth — for <select> pickers.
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
      out.push({ ...s, path, depth, parent });
      walk(Number(s.id), path, depth + 1);
    }
  };
  walk(null, '', 0);
  return out;
}

// { lessons: lessons without a folder, folders: [node] } where
// node = { key, section, title, lessons, children: [node], total: lessons in this folder and all inside it }
export function buildFolderTree(course) {
  const lessons = course?.lessons || [];
  const flat = folderPaths(course?.sections);
  const known = new Set(flat.map((s) => Number(s.id)));
  const nodes = new Map(
    flat.map((s) => [
      Number(s.id),
      { key: String(s.id), section: s, title: s.title, lessons: lessons.filter((l) => Number(l.section_id) === Number(s.id)), children: [] },
    ])
  );
  const roots = [];
  for (const s of flat) {
    const node = nodes.get(Number(s.id));
    if (s.parent == null) roots.push(node);
    else nodes.get(s.parent).children.push(node);
  }
  const count = (node) => (node.total = node.lessons.length + node.children.reduce((sum, c) => sum + count(c), 0));
  roots.forEach(count);
  return { lessons: lessons.filter((l) => !l.section_id || !known.has(Number(l.section_id))), folders: roots };
}

// Lessons in display order: loose lessons, then each folder (its lessons, then the folders inside it)
export function flattenTree(tree) {
  const out = [...tree.lessons];
  const walk = (node) => {
    out.push(...node.lessons);
    node.children.forEach(walk);
  };
  tree.folders.forEach(walk);
  return out;
}

// Ids of the folder and every folder inside it
export function folderAndInside(sections, folderId) {
  const open = new Set([Number(folderId)]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of sections || []) {
      if (s.parent_id != null && open.has(Number(s.parent_id)) && !open.has(Number(s.id))) {
        open.add(Number(s.id));
        grew = true;
      }
    }
  }
  return open;
}
