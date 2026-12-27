import React, { useMemo, useState } from 'react';
import {
  Video,
  HardDrive,
  FileText,
  Folder,
  FolderOpen,
  ChevronLeft,
  ChevronDown,
  ArrowUp,
  ArrowDown,
  FolderInput,
  Edit3,
  Trash2,
  X,
  Home,
  MoreHorizontal,
  CheckSquare,
} from 'lucide-react';
import Modal from './Modal';
import { apiRequest } from '../lib/api';
import { folderPaths, folderAndInside } from '../lib/folders';

const TYPE_ICON = {
  video: <Video size={15} color="#dc2626" />,
  pdf: <FileText size={15} color="#c4963a" />,
  drive: <HardDrive size={15} color="#16a34a" />,
};

// Course content as a file tree: folders open / close, click an item to see what you can do with it,
// "نقل لـ…" opens a folder picker, and several lessons can be ticked and moved / deleted together.
// canOrganize = false → the same tree, read-only.
export default function ContentOrganizer({ course, canOrganize, onChanged, onError }) {
  const [openFolders, setOpenFolders] = useState(() => new Set());
  const [selected, setSelected] = useState(null); // { kind: 'folder' | 'lesson', id }
  const [checked, setChecked] = useState(() => new Set()); // lesson ids ticked for a bulk action
  const [moveTarget, setMoveTarget] = useState(null); // { kind: 'folder', item } | { kind: 'lessons', items }
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(null); // key of the item that just moved

  const folders = useMemo(() => folderPaths(course?.sections), [course]);
  const lessons = course?.lessons || [];
  const known = useMemo(() => new Set(folders.map((f) => Number(f.id))), [folders]);
  const lessonsIn = (folderId) =>
    lessons.filter((l) => (folderId == null ? !l.section_id || !known.has(Number(l.section_id)) : Number(l.section_id) === Number(folderId)));
  const childFolders = (parentId) => folders.filter((f) => (f.parent ?? null) === (parentId ?? null));
  const totalIn = (folderId) => lessonsIn(folderId).length + childFolders(folderId).reduce((s, f) => s + totalIn(f.id), 0);
  const folderById = (id) => folders.find((f) => Number(f.id) === Number(id));

  const openWithParents = (folderId) =>
    setOpenFolders((prev) => {
      const next = new Set(prev);
      let f = folderById(folderId);
      while (f) {
        next.add(Number(f.id));
        f = f.parent != null ? folderById(f.parent) : null;
      }
      return next;
    });

  const toggleFolder = (id) =>
    setOpenFolders((prev) => {
      const next = new Set(prev);
      if (next.has(Number(id))) next.delete(Number(id));
      else next.add(Number(id));
      return next;
    });

  const run = async (fn, msg, flashKey) => {
    setBusy(true);
    try {
      await fn();
      await onChanged?.(msg);
      if (flashKey) {
        setFlash(flashKey);
        setTimeout(() => setFlash((k) => (k === flashKey ? null : k)), 2500);
      }
    } catch (err) {
      onError?.(err.message);
    } finally {
      setBusy(false);
    }
  };

  // ---- actions ----
  const moveFolder = (f, direction) =>
    run(() => apiRequest(`/api/admin/sections/${f.id}/move`, { method: 'POST', body: JSON.stringify({ direction }) }), '', `f${f.id}`);
  const renameFolder = (f) => {
    const title = window.prompt('الاسم الجديد للفولدر', f.title);
    if (!title?.trim() || title.trim() === f.title) return;
    run(() => apiRequest(`/api/admin/sections/${f.id}`, { method: 'PUT', body: JSON.stringify({ title: title.trim() }) }), 'اتغير اسم الفولدر ✅', `f${f.id}`);
  };
  const deleteFolder = (f) => {
    if (!window.confirm(`مسح فولدر "${f.title}"؟\n\nالدروس والفولدرات اللي جواه مش هتتمسح — هتطلع للمكان اللي فوقه.`)) return;
    setSelected(null);
    run(() => apiRequest(`/api/admin/sections/${f.id}`, { method: 'DELETE' }), 'اتمسح الفولدر');
  };
  const moveLesson = (l, direction) =>
    run(() => apiRequest(`/api/admin/lessons/${l.id}/move`, { method: 'POST', body: JSON.stringify({ direction }) }), '', `l${l.id}`);
  const deleteLessons = (list) => {
    const text = list.length === 1 ? `مسح "${list[0].title}"؟` : `مسح ${list.length} دروس؟\n\n${list.map((l) => `• ${l.title}`).join('\n')}`;
    if (!window.confirm(`${text}\n\nالمسح نهائي ومش هيرجع.`)) return;
    setSelected(null);
    run(async () => {
      for (const l of list) await apiRequest(`/api/admin/lessons/${l.id}`, { method: 'DELETE' });
      setChecked(new Set());
    }, list.length === 1 ? 'اتمسح الدرس' : `اتمسح ${list.length} دروس`);
  };

  // destination: null = the course itself (outside every folder)
  const doMove = (destId) => {
    const target = moveTarget;
    setMoveTarget(null);
    const where = destId == null ? 'برا الفولدرات' : `"${folderById(destId)?.title}"`;
    if (target.kind === 'folder') {
      run(
        () => apiRequest(`/api/admin/sections/${target.item.id}/parent`, { method: 'PUT', body: JSON.stringify({ parent_id: destId }) }),
        `اتنقل فولدر "${target.item.title}" لـ ${where} ✅`,
        `f${target.item.id}`
      ).then(() => destId != null && openWithParents(destId));
    } else {
      const list = target.items;
      run(
        async () => {
          for (const l of list) await apiRequest(`/api/admin/lessons/${l.id}/section`, { method: 'PUT', body: JSON.stringify({ section_id: destId }) });
          setChecked(new Set());
          setSelected(null);
        },
        list.length === 1 ? `اتنقل "${list[0].title}" لـ ${where} ✅` : `اتنقل ${list.length} دروس لـ ${where} ✅`,
        list.length === 1 ? `l${list[0].id}` : null
      ).then(() => destId != null && openWithParents(destId));
    }
  };

  const toggleCheck = (id) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const checkedLessons = lessons.filter((l) => checked.has(l.id));

  // ---- rendering ----
  const btn = (extra = {}) => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '5px',
    padding: '0.35rem 0.65rem',
    borderRadius: '9px',
    border: '1px solid var(--border-warm)',
    background: 'var(--surface)',
    color: 'var(--navy-deep)',
    fontFamily: 'inherit',
    fontWeight: 700,
    fontSize: '0.8rem',
    cursor: 'pointer',
    ...extra,
  });

  const ActionBar = ({ children }) => (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '6px',
        alignItems: 'center',
        margin: '0.2rem 0 0.5rem',
        padding: '0.5rem 0.6rem',
        borderRadius: '10px',
        background: 'var(--bg-ivory)',
        border: '1px dashed rgba(196,150,58,0.55)',
      }}
    >
      {children}
      <button type="button" style={btn({ marginInlineStart: 'auto', padding: '0.35rem 0.45rem' })} onClick={() => setSelected(null)} title="قفل">
        <X size={14} />
      </button>
    </div>
  );

  const rowStyle = (key, isSelected) => ({
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '0.45rem 0.6rem',
    borderRadius: '10px',
    cursor: 'pointer',
    background: flash === key ? 'var(--tint-green)' : isSelected ? 'rgba(196,150,58,0.14)' : 'transparent',
    border: `1px solid ${isSelected ? 'rgba(196,150,58,0.55)' : 'transparent'}`,
    transition: 'background 0.3s',
  });

  const renderLesson = (l, idx, siblings) => {
    const isSel = selected?.kind === 'lesson' && selected.id === l.id;
    return (
      <div key={`l${l.id}`}>
        <div style={rowStyle(`l${l.id}`, isSel)} onClick={() => canOrganize && setSelected(isSel ? null : { kind: 'lesson', id: l.id })}>
          {canOrganize && (
            <input
              type="checkbox"
              checked={checked.has(l.id)}
              onClick={(e) => e.stopPropagation()}
              onChange={() => toggleCheck(l.id)}
              title="علّم عشان تنقل أو تمسح كذا درس مرة واحدة"
              style={{ width: '16px', height: '16px', cursor: 'pointer' }}
            />
          )}
          <span style={{ display: 'flex' }}>{TYPE_ICON[l.type]}</span>
          <span style={{ flex: 1, fontSize: '0.88rem', color: 'var(--ink)' }}>{l.title}</span>
          {canOrganize && <MoreHorizontal size={16} color="var(--muted)" />}
        </div>
        {isSel && (
          <ActionBar>
            <button type="button" style={btn()} disabled={busy || idx === 0} onClick={() => moveLesson(l, 'up')}>
              <ArrowUp size={14} /> لفوق
            </button>
            <button type="button" style={btn()} disabled={busy || idx === siblings.length - 1} onClick={() => moveLesson(l, 'down')}>
              <ArrowDown size={14} /> لتحت
            </button>
            <button type="button" style={btn({ background: '#1d4ed8', color: '#fff', borderColor: '#1d4ed8' })} disabled={busy} onClick={() => setMoveTarget({ kind: 'lessons', items: [l] })}>
              <FolderInput size={14} /> نقل لفولدر تاني
            </button>
            <button type="button" style={btn({ color: 'var(--red-text)' })} disabled={busy} onClick={() => deleteLessons([l])}>
              <Trash2 size={14} /> مسح
            </button>
          </ActionBar>
        )}
      </div>
    );
  };

  const renderFolder = (f, idx, siblings) => {
    const open = openFolders.has(Number(f.id));
    const isSel = selected?.kind === 'folder' && selected.id === f.id;
    const inside = lessonsIn(f.id);
    const subs = childFolders(f.id);
    return (
      <div key={`f${f.id}`}>
        <div style={rowStyle(`f${f.id}`, isSel)} onClick={() => toggleFolder(f.id)}>
          {open ? <ChevronDown size={16} color="var(--muted)" /> : <ChevronLeft size={16} color="var(--muted)" />}
          {open ? <FolderOpen size={17} color="#c4963a" /> : <Folder size={17} color="#c4963a" />}
          <strong style={{ flex: 1, fontSize: '0.92rem', color: 'var(--navy-deep)' }}>
            {f.title} <span style={{ color: 'var(--muted)', fontWeight: 600, fontSize: '0.8rem' }}>({totalIn(f.id)})</span>
          </strong>
          {canOrganize && (
            <button
              type="button"
              style={btn({ padding: '0.25rem 0.55rem', background: isSel ? 'rgba(196,150,58,0.2)' : 'var(--surface)' })}
              onClick={(e) => {
                e.stopPropagation();
                setSelected(isSel ? null : { kind: 'folder', id: f.id });
              }}
            >
              <MoreHorizontal size={15} /> أوامر
            </button>
          )}
        </div>
        {isSel && (
          <ActionBar>
            <button type="button" style={btn()} disabled={busy || idx === 0} onClick={() => moveFolder(f, 'up')}>
              <ArrowUp size={14} /> لفوق
            </button>
            <button type="button" style={btn()} disabled={busy || idx === siblings.length - 1} onClick={() => moveFolder(f, 'down')}>
              <ArrowDown size={14} /> لتحت
            </button>
            <button type="button" style={btn({ background: '#1d4ed8', color: '#fff', borderColor: '#1d4ed8' })} disabled={busy} onClick={() => setMoveTarget({ kind: 'folder', item: f })}>
              <FolderInput size={14} /> نقل الفولدر
            </button>
            <button type="button" style={btn()} disabled={busy} onClick={() => renameFolder(f)}>
              <Edit3 size={14} /> تغيير الاسم
            </button>
            <button type="button" style={btn({ color: 'var(--red-text)' })} disabled={busy} onClick={() => deleteFolder(f)}>
              <Trash2 size={14} /> مسح الفولدر
            </button>
          </ActionBar>
        )}
        {open && (
          <div style={{ marginInlineStart: '14px', paddingInlineStart: '10px', borderInlineStart: '2px solid rgba(196,150,58,0.35)' }}>
            {inside.length === 0 && subs.length === 0 && <div style={{ fontSize: '0.8rem', color: 'var(--muted)', padding: '0.3rem 0.6rem' }}>فاضي</div>}
            {inside.map((l, i) => renderLesson(l, i, inside))}
            {subs.map((s, i) => renderFolder(s, i, subs))}
          </div>
        )}
      </div>
    );
  };

  // folder picker for "نقل لـ…"
  const picker = () => {
    if (!moveTarget) return null;
    const isFolder = moveTarget.kind === 'folder';
    const blocked = isFolder ? folderAndInside(course.sections, moveTarget.item.id) : new Set();
    const current = isFolder
      ? moveTarget.item.parent ?? null
      : moveTarget.items.length === 1
        ? known.has(Number(moveTarget.items[0].section_id))
          ? Number(moveTarget.items[0].section_id)
          : null
        : undefined;
    const name = isFolder ? `فولدر "${moveTarget.item.title}"` : moveTarget.items.length === 1 ? `"${moveTarget.items[0].title}"` : `${moveTarget.items.length} دروس`;
    const option = (key, label, depth, destId, disabled, note) => (
      <button
        key={key}
        type="button"
        disabled={disabled || busy}
        onClick={() => doMove(destId)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          width: '100%',
          textAlign: 'start',
          padding: '0.6rem 0.75rem',
          paddingInlineStart: `${0.75 + depth * 1.2}rem`,
          borderRadius: '10px',
          border: '1px solid var(--border-warm)',
          background: disabled ? 'transparent' : 'var(--surface)',
          color: disabled ? 'var(--muted)' : 'var(--navy-deep)',
          opacity: disabled ? 0.6 : 1,
          cursor: disabled ? 'not-allowed' : 'pointer',
          fontFamily: 'inherit',
          fontWeight: 700,
          fontSize: '0.9rem',
        }}
      >
        {destId == null ? <Home size={16} /> : <Folder size={16} color="#c4963a" />}
        <span style={{ flex: 1 }}>{label}</span>
        {note && <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>{note}</span>}
      </button>
    );
    return (
      <Modal open onClose={() => setMoveTarget(null)} title={`نقل ${name}`} subtitle="اختار المكان اللي عايز تنقله فيه" maxWidth={480}>
        <div style={{ padding: '1rem 1.2rem', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {option('top', 'الكورس نفسه (برا أي فولدر)', 0, null, current === null, current === null ? '📍 هو هنا دلوقتي' : '')}
          {folders.map((f) => {
            const here = current != null && Number(current) === Number(f.id);
            const isBlocked = blocked.has(Number(f.id));
            return option(f.id, f.depth ? f.path : f.title, f.depth + 1, Number(f.id), here || isBlocked, here ? '📍 هو هنا دلوقتي' : isBlocked ? 'مينفعش (جوه نفسه)' : '');
          })}
        </div>
      </Modal>
    );
  };

  if (!course) return null;
  const rootLessons = lessonsIn(null);
  const rootFolders = childFolders(null);
  const allOpen = folders.length > 0 && folders.every((f) => openFolders.has(Number(f.id)));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        {canOrganize && (
          <span style={{ flex: 1, fontSize: '0.8rem', color: 'var(--muted)', lineHeight: 1.7 }}>
            دوس على أي درس أو على «أوامر» جنب الفولدر عشان تظهرلك (لفوق • لتحت • نقل • تغيير اسم • مسح). ولو عايز تنقل كذا درس مرة واحدة علّم عليهم ☑.
          </span>
        )}
        {folders.length > 0 && (
          <button
            type="button"
            style={btn({ marginInlineStart: 'auto' })}
            onClick={() => setOpenFolders(allOpen ? new Set() : new Set(folders.map((f) => Number(f.id))))}
          >
            {allOpen ? 'قفل كل الفولدرات' : 'فتح كل الفولدرات'}
          </button>
        )}
      </div>

      {rootLessons.length === 0 && rootFolders.length === 0 && <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.88rem' }}>الكورس فاضي لسه.</p>}
      {/* same order the student sees: lessons outside folders first, then the folders */}
      {rootLessons.length > 0 && (
        <>
          {rootFolders.length > 0 && <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--muted)' }}>برا الفولدرات</div>}
          {rootLessons.map((l, i) => renderLesson(l, i, rootLessons))}
        </>
      )}
      {rootFolders.map((f, i) => renderFolder(f, i, rootFolders))}

      {canOrganize && checkedLessons.length > 0 && (
        <div
          style={{
            position: 'sticky',
            bottom: '0.8rem',
            zIndex: 5,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            marginTop: '0.6rem',
            padding: '0.65rem 0.8rem',
            borderRadius: '12px',
            background: 'var(--navy-solid)',
            color: '#fff',
            boxShadow: 'var(--shadow-md)',
          }}
        >
          <CheckSquare size={17} />
          <strong style={{ flex: 1, fontSize: '0.88rem' }}>اخترت {checkedLessons.length} {checkedLessons.length === 1 ? 'درس' : 'دروس'}</strong>
          <button type="button" style={btn({ background: '#1d4ed8', color: '#fff', borderColor: '#1d4ed8' })} disabled={busy} onClick={() => setMoveTarget({ kind: 'lessons', items: checkedLessons })}>
            <FolderInput size={14} /> نقلهم لفولدر
          </button>
          <button type="button" style={btn({ color: 'var(--red-text)' })} disabled={busy} onClick={() => deleteLessons(checkedLessons)}>
            <Trash2 size={14} /> مسحهم
          </button>
          <button type="button" style={btn()} onClick={() => setChecked(new Set())}>
            إلغاء الاختيار
          </button>
        </div>
      )}

      {picker()}
    </div>
  );
}
