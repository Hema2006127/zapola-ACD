import React, { useEffect, useMemo, useState } from 'react';
import { Youtube, Copy, Check, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { buildFolderTree, flattenTree, folderPaths } from '../lib/folders';

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers / no permission: hidden textarea fallback
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

// The message that gets copied: course name, then every video (folder › title) with its link
export function buildCourseLinksText(course, videos) {
  const lines = [`📚 الكورس: ${course.title}`, `🎬 عدد الفيديوهات: ${videos.length}`, ''];
  videos.forEach((v, i) => {
    lines.push(`${i + 1}. ${v.folder ? `${v.folder} › ` : ''}${v.title}`);
    lines.push(v.url);
    lines.push('');
  });
  return lines.join('\n').trim();
}

// Settings: copy the YouTube links of each course on its own (to share with someone)
export default function YoutubeLinksPanel({ courses, folders }) {
  const [lessons, setLessons] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null); // course id with its list shown
  const [copied, setCopied] = useState(''); // key of the last copied item

  const load = async () => {
    setError('');
    try {
      const data = await apiRequest('/api/admin/youtube-links');
      setLessons(data.lessons || []);
    } catch (err) {
      setError(err.message);
      setLessons([]);
    }
  };

  useEffect(() => {
    load();
  }, []);

  // Per course: videos in the same order the student sees them, with their folder path
  const groups = useMemo(() => {
    if (!lessons) return [];
    return courses
      .map((c) => {
        const sections = (folders || []).filter((f) => Number(f.course_id) === Number(c.id));
        const pathOf = new Map(folderPaths(sections).map((s) => [Number(s.id), s.path]));
        const own = lessons.filter((l) => Number(l.course_id) === Number(c.id));
        const ordered = flattenTree(buildFolderTree({ lessons: own, sections }));
        return {
          course: c,
          videos: ordered.map((l) => ({ ...l, folder: l.section_id ? pathOf.get(Number(l.section_id)) || '' : '' })),
        };
      })
      .filter((g) => g.videos.length > 0);
  }, [lessons, courses, folders]);

  const doCopy = async (key, text) => {
    if (await copyText(text)) {
      setCopied(key);
      setTimeout(() => setCopied((k) => (k === key ? '' : k)), 2000);
    }
  };

  return (
    <div className="classic-card" style={{ padding: '1.25rem', gridColumn: '1 / -1' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
        <h3 className="font-classic" style={{ margin: 0, fontSize: '1.3rem', color: 'var(--navy-deep)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Youtube size={22} color="#dc2626" /> لينكات فيديوهات اليوتيوب (للمشاركة)
        </h3>
        <button type="button" className="btn btn-outline btn-sm" onClick={load}>
          <RefreshCw size={14} /> تحديث
        </button>
      </div>
      <p style={{ margin: '0.4rem 0 0.9rem', fontSize: '0.85rem', color: 'var(--muted)' }}>
        كل كورس لوحده: دوس "نسخ لينكات الكورس" وهيتنسخ اسم الكورس واسم كل فيديو ولينكه — ابعته لأي حد على واتساب أو تيليجرام.
      </p>

      {error && <p style={{ color: 'var(--red-text)', fontSize: '0.85rem' }}>{error}</p>}
      {lessons === null ? (
        <p style={{ color: 'var(--muted)', fontSize: '0.88rem' }}>جاري التحميل…</p>
      ) : groups.length === 0 ? (
        <p style={{ color: 'var(--muted)', fontSize: '0.88rem' }}>مفيش فيديوهات يوتيوب في أي كورس لسه.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          {groups.map(({ course, videos }) => {
            const isOpen = open === course.id;
            const allKey = `c${course.id}`;
            return (
              <div key={course.id} style={{ border: '1px solid var(--border-warm)', borderRadius: '12px', background: 'var(--surface-warm)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '0.65rem 0.8rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : course.id)}
                    style={{
                      flex: '1 1 200px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      textAlign: 'start',
                      padding: 0,
                      color: 'var(--navy-deep)',
                    }}
                  >
                    {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    <strong style={{ fontSize: '0.98rem' }}>{course.title}</strong>
                    <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>• {videos.length} فيديو</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => doCopy(allKey, buildCourseLinksText(course, videos))}
                    style={{ background: copied === allKey ? '#16a34a' : '#dc2626', color: '#fff', minWidth: '170px' }}
                  >
                    {copied === allKey ? <Check size={15} /> : <Copy size={15} />}
                    {copied === allKey ? 'اتنسخ ✓' : 'نسخ لينكات الكورس'}
                  </button>
                </div>

                {isOpen && (
                  <div style={{ borderTop: '1px solid var(--border-warm)', padding: '0.5rem 0.8rem', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {videos.map((v, i) => {
                      const key = `v${v.id}`;
                      return (
                        <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '0.35rem 0', borderBottom: i < videos.length - 1 ? '1px dashed var(--border-warm)' : 'none' }}>
                          <span style={{ fontSize: '0.78rem', color: 'var(--muted)', minWidth: '22px' }}>{i + 1}.</span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--navy-deep)' }}>
                              {v.folder && <span style={{ color: 'var(--muted)', fontWeight: 600 }}>📁 {v.folder} › </span>}
                              {v.title}
                            </div>
                            <a href={v.url} target="_blank" rel="noopener noreferrer" dir="ltr" style={{ fontSize: '0.78rem', color: '#2563eb', wordBreak: 'break-all' }}>
                              {v.url}
                            </a>
                          </div>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            title="نسخ اسم الفيديو واللينك"
                            onClick={() => doCopy(key, `📚 ${course.title}\n${v.folder ? `${v.folder} › ` : ''}${v.title}\n${v.url}`)}
                            style={{ flexShrink: 0 }}
                          >
                            {copied === key ? <Check size={14} color="#16a34a" /> : <Copy size={14} />}
                            {copied === key ? 'اتنسخ' : 'نسخ'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
