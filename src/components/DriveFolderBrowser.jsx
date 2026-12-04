import React, { useEffect, useState } from 'react';
import { Folder, PlayCircle, FileText, File, ChevronLeft, ArrowRight, Loader2, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../lib/api';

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
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        {crumbs}
        <div style={{ padding: '8px 14px', background: 'var(--surface)' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpenFile(null)}>
            <ArrowRight size={15} />
            <span>رجوع للفولدر</span>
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
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '12px' }}>
            {items.map((it) => (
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
        )}
      </div>
      <style>{`.drive-item:hover { border-color: var(--gold-accent) !important; transform: translateY(-1px); }`}</style>
    </div>
  );
}
