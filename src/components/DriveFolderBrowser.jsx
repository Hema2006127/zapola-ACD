import React, { useEffect, useState } from 'react';
import { Folder, PlayCircle, FileText, File, ChevronLeft, ChevronRight, ArrowRight, Loader2, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../lib/api';

// Shown in this order, each kind under its own heading so students know what they're opening
const GROUPS = [
  { type: 'folder', label: 'فولدرات' },
  { type: 'video', label: 'فيديوهات' },
  { type: 'pdf', label: 'ملفات PDF' },
  { type: 'file', label: 'ملفات تانية' },
];
const KIND_LABEL = { video: 'فيديو', pdf: 'PDF', file: 'ملف' };

const ICON = {
  folder: <Folder size={38} color="#c4963a" fill="rgba(196,150,58,0.18)" />,
  video: <PlayCircle size={38} color="#2563eb" />,
  pdf: <FileText size={38} color="#dc2626" />,
  file: <File size={38} color="#64748b" />,
};

// Opens a Drive-folder lesson inside the platform: sub-folders, then any file (video / PDF / …)
// plays in Drive's preview player right here — students never leave the page.
export default function DriveFolderBrowser({ lessonId, title }) {
  const [path, setPath] = useState([{ id: null, name: title }]); // breadcrumb
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [openFile, setOpenFile] = useState(null);
  const current = path[path.length - 1];

  useEffect(() => {
    setPath([{ id: null, name: title }]);
    setOpenFile(null);
  }, [lessonId, title]);

  useEffect(() => {
    let active = true;
    setItems(null);
    setError('');
    apiRequest(`/api/lessons/${lessonId}/drive-folder${current.id ? `?folder=${encodeURIComponent(current.id)}` : ''}`)
      .then((data) => active && setItems(data.items || []))
      .catch((err) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [lessonId, current.id]);

  const goTo = (index) => {
    setOpenFile(null);
    setPath((p) => p.slice(0, index + 1));
  };

  const open = (it) => {
    if (it.type === 'folder') {
      setOpenFile(null);
      setPath((p) => [...p, { id: it.id, name: it.name }]);
    } else {
      setOpenFile(it);
    }
  };

  const crumbs = (
    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px', padding: '10px 14px', borderBottom: '1px solid var(--border-warm)', background: 'var(--surface)', fontSize: '0.86rem' }}>
      {path.map((p, i) => (
        <React.Fragment key={`${p.id}-${i}`}>
          {i > 0 && <ChevronLeft size={14} color="var(--muted)" />}
          <button
            type="button"
            onClick={() => goTo(i)}
            disabled={i === path.length - 1 && !openFile}
            style={{
              background: 'none',
              border: 'none',
              padding: '2px 4px',
              cursor: i === path.length - 1 && !openFile ? 'default' : 'pointer',
              color: i === path.length - 1 && !openFile ? 'var(--navy-deep)' : 'var(--gold-text)',
              fontWeight: 700,
              fontFamily: 'inherit',
            }}
          >
            {i === 0 ? '📁 ' : ''}
            {p.name}
          </button>
        </React.Fragment>
      ))}
      {openFile && (
        <>
          <ChevronLeft size={14} color="var(--muted)" />
          <span style={{ fontWeight: 700, color: 'var(--navy-deep)', padding: '2px 4px' }}>{openFile.name}</span>
        </>
      )}
    </div>
  );

  if (openFile) {
    // same order as on screen: videos, then PDFs, then other files
    const kindOf = (it) => (ICON[it.type] ? it.type : 'file');
    const files = GROUPS.filter((g) => g.type !== 'folder').flatMap((g) => (items || []).filter((it) => kindOf(it) === g.type));
    const at = files.findIndex((it) => it.id === openFile.id);
    const prev = at > 0 ? files[at - 1] : null;
    const next = at >= 0 && at < files.length - 1 ? files[at + 1] : null;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        {crumbs}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', padding: '8px 14px', background: 'var(--surface)' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpenFile(null)}>
            <ArrowRight size={15} />
            <span>رجوع للفولدر</span>
          </button>
          <span style={{ flex: 1 }} />
          {files.length > 1 && (
            <span style={{ fontSize: '0.8rem', color: 'var(--muted)', fontWeight: 700 }}>
              {KIND_LABEL[openFile.type] || 'ملف'} • {at + 1} من {files.length} في الفولدر
            </span>
          )}
          <button type="button" className="btn btn-outline btn-sm" disabled={!prev} onClick={() => prev && setOpenFile(prev)} title={prev?.name}>
            <ChevronRight size={15} />
            <span>السابق</span>
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={!next} onClick={() => next && setOpenFile(next)} title={next?.name}>
            <span>التالي</span>
            <ChevronLeft size={15} />
          </button>
        </div>
        <div style={{ position: 'relative', flex: 1, background: '#000' }}>
          <iframe
            key={openFile.id}
            src={`https://drive.google.com/file/d/${openFile.id}/preview`}
            title={openFile.name}
            allow="autoplay; fullscreen"
            allowFullScreen
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
          />
          {/* covers Drive's "open in new window" button so students stay on the platform */}
          <div style={{ position: 'absolute', top: 0, right: 0, width: '64px', height: '60px' }} />
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {crumbs}
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px', background: 'var(--surface)' }}>
        {error ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--red-text)', fontWeight: 700 }}>
            <AlertTriangle size={18} /> {error}
          </div>
        ) : items === null ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--navy-deep)', fontWeight: 700 }}>
            <Loader2 size={20} className="spin-icon" /> جاري فتح الفولدر...
          </div>
        ) : items.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>الفولدر ده فاضي.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {GROUPS.map((g) => {
              const list = items.filter((it) => (ICON[it.type] ? it.type : 'file') === g.type);
              if (!list.length) return null;
              return (
                <section key={g.type}>
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--muted)', marginBottom: '8px' }}>
                    {g.label} ({list.length})
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '12px' }}>
                    {list.map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => open(it)}
                        title={it.name}
                        className="drive-item"
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '14px 8px',
                          borderRadius: '14px',
                          border: '1px solid var(--border-warm)',
                          background: 'var(--surface-warm)',
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                          color: 'var(--ink)',
                        }}
                      >
                        {ICON[it.type] || ICON.file}
                        <span style={{ fontSize: '0.82rem', fontWeight: 700, textAlign: 'center', wordBreak: 'break-word', lineHeight: 1.35, direction: 'ltr' }}>
                          {it.name}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
      <style>{`.drive-item:hover { border-color: var(--gold-accent) !important; transform: translateY(-1px); }`}</style>
    </div>
  );
}
