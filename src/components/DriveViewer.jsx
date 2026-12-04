import React, { useEffect, useState } from 'react';
import { HardDrive, ExternalLink, Loader2 } from 'lucide-react';
import { useLessonTracker } from '../lib/useLessonTracker';

export function driveKind(embedUrl = '') {
  if (embedUrl.includes('embeddedfolderview')) return 'folder';
  if (embedUrl.includes('docs.google.com')) return 'doc';
  return 'file';
}

export const DRIVE_KIND_LABEL = { file: 'ملف Google Drive', folder: 'مجلد Google Drive', doc: 'مستند Google' };

// What's inside a Drive lesson, read by the server from Drive: "فيديو", "ملف PDF", "فولدر: 3 فيديو • 4 PDF"…
export function driveContentLabel(info, embedUrl = '') {
  if (!info || info.public === false) return DRIVE_KIND_LABEL[driveKind(embedUrl)] || 'Google Drive';
  if (info.kind === 'video') return 'فيديو';
  if (info.kind === 'pdf') return 'ملف PDF';
  if (info.kind === 'doc') return 'مستند Google';
  if (info.kind === 'folder') {
    const parts = [];
    if (info.videos) parts.push(`${info.videos} فيديو`);
    if (info.pdfs) parts.push(`${info.pdfs} PDF`);
    if (info.files) parts.push(`${info.files} ملف`);
    return parts.length ? `فولدر: ${parts.join(' • ')}` : 'فولدر';
  }
  return 'ملف';
}

// The old automatic labels saved with Drive lessons ("ملف من Google Drive"…) add nothing next to the above
export const DEFAULT_DRIVE_LABELS = ['ملف من Google Drive', 'مجلد Google Drive', 'مستند Google'];

// Embeds a Google Drive file / folder / Google Doc inside the lesson page.
// Viewing time is tracked like PDFs (only while the tab is visible).
export default function DriveViewer({ lessonId, title, embedUrl }) {
  const tracker = useLessonTracker(lessonId);
  const [loaded, setLoaded] = useState(false);
  const kind = driveKind(embedUrl);

  useEffect(() => {
    setLoaded(false);
  }, [embedUrl]);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') tracker.addSeconds(1);
    }, 1000);
    return () => clearInterval(id);
  }, [tracker]);

  return (
    <div className="classic-card" style={{ overflow: 'hidden', border: '1px solid rgba(196, 150, 58, 0.35)', background: 'var(--reader-bg)' }}>
      <div
        style={{
          background: '#122338',
          color: '#fff',
          padding: '10px 14px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <HardDrive size={18} color="#e7cf96" />
          <span style={{ fontWeight: 700, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
          <span style={{ fontSize: '0.72rem', color: '#e7cf96', whiteSpace: 'nowrap' }}>{DRIVE_KIND_LABEL[kind]}</span>
        </div>
        <a
          href={embedUrl}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '5px 10px',
            borderRadius: '8px',
            background: 'rgba(255,255,255,0.12)',
            color: '#fff',
            textDecoration: 'none',
            fontSize: '0.8rem',
            fontWeight: 700,
          }}
        >
          <ExternalLink size={14} />
          <span>فتح في صفحة كاملة</span>
        </a>
      </div>

      <div style={{ position: 'relative', height: 'clamp(380px, 72vh, 780px)', background: '#fff' }}>
        {!loaded && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              color: '#122338',
              fontWeight: 700,
            }}
          >
            <Loader2 size={20} className="spin-icon" />
            <span>جاري تحميل المحتوى من Google Drive...</span>
          </div>
        )}
        <iframe
          key={embedUrl}
          src={embedUrl}
          title={title}
          onLoad={() => setLoaded(true)}
          allow="autoplay; fullscreen"
          allowFullScreen
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
        />
      </div>
    </div>
  );
}
