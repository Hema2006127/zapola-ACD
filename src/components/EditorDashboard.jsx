import React, { useEffect, useMemo, useState } from 'react';
import { Video, HardDrive, FileText, Upload, FolderPlus, Folder, Eye, PlusCircle, ArrowUp, ArrowDown, Trash2, Edit3, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { folderPaths, folderAndInside } from '../lib/folders';
import { uploadPdfLesson, pdfTitleFromName, sortFilesNaturally } from '../lib/uploadPdf';

const TYPE_ICON = { video: <Video size={15} />, pdf: <FileText size={15} />, drive: <HardDrive size={15} /> };

// Page for assistant accounts (role "editor"): add videos, Drive links, PDFs and folders to any course.
// With the admin's "organize" permission (canOrganize) they can also move / reorder / rename / delete folders and lessons.
export default function EditorDashboard({ courses, canOrganize = false, onCoursesChanged, onPreviewCourse }) {
  const [courseId, setCourseId] = useState(courses[0]?.id || '');
  const [course, setCourse] = useState(null);
  const [sectionId, setSectionId] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [progress, setProgress] = useState('');
  const [video, setVideo] = useState({ title: '', youtube_url: '', download_url: '' });
  const [drive, setDrive] = useState({ title: '', drive_url: '' });
  const [pdf, setPdf] = useState({ title: '', files: [] });

  useEffect(() => {
    if (!courseId && courses[0]) setCourseId(courses[0].id);
  }, [courses, courseId]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4500);
  };

  const loadCourse = async (id = courseId) => {
    if (!id) return;
    try {
      const data = await apiRequest(`/api/courses/${id}`);
      setCourse(data.course);
    } catch (err) {
      showToast(err.message);
    }
  };

  useEffect(() => {
    setCourse(null);
    setSectionId('');
    loadCourse(courseId);
  }, [courseId]); // eslint-disable-line react-hooks/exhaustive-deps

  const afterAdd = async (msg) => {
    await loadCourse();
    onCoursesChanged?.();
    showToast(msg);
  };

  const run = async (fn) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const newFolder = () =>
    run(async () => {
      // with a folder selected, the new folder goes inside it
      const parent = folderPaths(course?.sections).find((f) => String(f.id) === String(sectionId));
      const title = window.prompt(parent ? `اسم الفولدر الجديد جوه "${parent.path}"` : 'اسم الفولدر الجديد (مثلاً: Chapter 3 أو Week 5)');
      if (!title?.trim()) return;
      const data = await apiRequest(`/api/admin/courses/${courseId}/sections`, {
        method: 'POST',
        body: JSON.stringify({ title: title.trim(), parent_id: parent ? parent.id : null }),
      });
      await loadCourse();
      setSectionId(String(data.section.id));
      showToast(`اتعمل فولدر "${data.section.title}"`);
    });

  // ---- organize (only with the admin's permission) ----
  const organize = (fn, msg) =>
    run(async () => {
      await fn();
      await loadCourse();
      onCoursesChanged?.();
      if (msg) showToast(msg);
    });

  const moveFolder = (sec, direction) =>
    organize(() => apiRequest(`/api/admin/sections/${sec.id}/move`, { method: 'POST', body: JSON.stringify({ direction }) }));
  const setFolderParent = (sec, parentId) =>
    organize(
      () => apiRequest(`/api/admin/sections/${sec.id}/parent`, { method: 'PUT', body: JSON.stringify({ parent_id: parentId || null }) }),
      'اتنقل الفولدر ✅'
    );
  const renameFolder = (sec) => {
    const title = window.prompt('اسم الفولدر', sec.title);
    if (!title?.trim() || title.trim() === sec.title) return;
    organize(() => apiRequest(`/api/admin/sections/${sec.id}`, { method: 'PUT', body: JSON.stringify({ title: title.trim() }) }), 'اتغير اسم الفولدر');
  };
  const deleteFolder = (sec) => {
    if (!window.confirm(`مسح فولدر "${sec.title}"؟\nالدروس والفولدرات اللي جواه مش هتتمسح — هتطلع للمستوى اللي فوقه.`)) return;
    organize(async () => {
      await apiRequest(`/api/admin/sections/${sec.id}`, { method: 'DELETE' });
      if (String(sectionId) === String(sec.id)) setSectionId('');
    }, 'اتمسح الفولدر');
  };
  const moveLesson = (l, direction) =>
    organize(() => apiRequest(`/api/admin/lessons/${l.id}/move`, { method: 'POST', body: JSON.stringify({ direction }) }));
  const setLessonFolder = (l, sid) =>
    organize(() => apiRequest(`/api/admin/lessons/${l.id}/section`, { method: 'PUT', body: JSON.stringify({ section_id: sid || null }) }), 'اتنقل الدرس ✅');
  const deleteLesson = (l) => {
    if (!window.confirm(`مسح "${l.title}"؟ مش هيرجع تاني.`)) return;
    organize(() => apiRequest(`/api/admin/lessons/${l.id}`, { method: 'DELETE' }), 'اتمسح الدرس');
  };

  const addVideo = (e) => {
    e.preventDefault();
    run(async () => {
      await apiRequest(`/api/admin/courses/${courseId}/videos`, { method: 'POST', body: JSON.stringify({ ...video, section_id: sectionId || null }) });
      setVideo({ title: '', youtube_url: '', download_url: '' });
      await afterAdd('اتضاف الفيديو ✅');
    });
  };

  const addDrive = (e) => {
    e.preventDefault();
    run(async () => {
      await apiRequest(`/api/admin/courses/${courseId}/drive`, { method: 'POST', body: JSON.stringify({ ...drive, section_id: sectionId || null }) });
      setDrive({ title: '', drive_url: '' });
      await afterAdd('اتضاف لينك درايف ✅');
    });
  };

  const addPdfs = (e) => {
    e.preventDefault();
    const files = pdf.files;
    if (!files.length) return;
    run(async () => {
      const failed = [];
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setProgress(files.length > 1 ? `جاري رفع ${i + 1} من ${files.length}: ${file.name}` : `جاري رفع ${file.name}`);
        const title = (files.length === 1 && pdf.title.trim()) || pdfTitleFromName(file.name);
        try {
          await uploadPdfLesson({ courseId, sectionId, file, title });
        } catch (err) {
          failed.push(`${file.name} (${err.message})`);
        }
      }
      setPdf({ title: '', files: [] });
      const input = document.getElementById('editor-pdf-upload');
      if (input) input.value = '';
      const done = files.length - failed.length;
      await afterAdd(failed.length ? `اترفع ${done} من ${files.length} — فشل: ${failed.join('، ')}` : `اترفع ${done} ملف PDF ✅`);
    });
  };

  const allFolders = useMemo(() => folderPaths(course?.sections), [course]);
  const groups = useMemo(() => {
    if (!course) return [];
    const known = new Set(allFolders.map((s) => Number(s.id)));
    const loose = course.lessons.filter((l) => !l.section_id || !known.has(Number(l.section_id)));
    return [
      ...(loose.length ? [{ key: 'none', title: 'بدون فولدر', lessons: loose, depth: 0 }] : []),
      ...allFolders.map((s) => {
        const siblings = allFolders.filter((x) => x.parent === s.parent);
        const idx = siblings.findIndex((x) => x.id === s.id);
        return {
          key: s.id,
          section: s,
          title: s.path,
          depth: s.depth,
          first: idx === 0,
          last: idx === siblings.length - 1,
          lessons: course.lessons.filter((l) => Number(l.section_id) === Number(s.id)),
        };
      }),
    ];
  }, [course, allFolders]);
  const iconBtn = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '8px', border: '1px solid var(--border-warm)', background: 'var(--surface)', color: 'var(--navy-deep)', cursor: 'pointer', padding: 0 };
  const smallSelect = { width: 'auto', maxWidth: '220px', padding: '0.25rem 0.4rem', fontSize: '0.78rem', height: '28px' };

  const card = { padding: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.7rem' };
  const head = (icon, text) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: 'var(--navy-deep)' }}>
      {icon}
      <span>{text}</span>
    </div>
  );

  return (
    <div className="container" style={{ paddingBlock: '2rem' }}>
      <h2 className="font-classic" style={{ margin: '0 0 0.3rem', fontSize: '1.8rem', color: 'var(--navy-deep)' }}>
        إضافة محتوى للكورسات
      </h2>
      <p style={{ margin: '0 0 1.2rem', color: 'var(--muted)', fontSize: '0.92rem' }}>
        {canOrganize
          ? 'حساب مساعد — تقدر تضيف فيديوهات ولينكات درايف وملفات PDF وفولدرات، وكمان تنظّم المحتوى (نقل وترتيب ومسح) من القايمة اللي تحت.'
          : 'حساب مساعد — تقدر تضيف فيديوهات ولينكات درايف وملفات PDF وفولدرات. المسح والتعديل من الأدمن بس.'}
      </p>

      {toast && (
        <div style={{ position: 'fixed', bottom: '1.2rem', insetInline: 0, margin: '0 auto', width: 'fit-content', maxWidth: '92vw', zIndex: 50, background: 'var(--navy-solid)', color: '#fff', padding: '0.7rem 1.1rem', borderRadius: '12px', fontWeight: 700, boxShadow: 'var(--shadow-md)' }}>
          {toast}
        </div>
      )}

      {courses.length === 0 ? (
        <div className="classic-card" style={{ padding: '2rem', textAlign: 'center', color: 'var(--muted)' }}>
          مفيش كورسات لسه — الأدمن لازم يعمل كورس الأول.
        </div>
      ) : (
        <>
          <div className="classic-card" style={{ ...card, marginBottom: '1.1rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.8rem', alignItems: 'end' }}>
              <div>
                <label className="field-label">الكورس</label>
                <select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                      {c.is_published ? '' : ' (مخفي)'}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label">هيتضاف في فولدر</label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <select className="input" value={sectionId} onChange={(e) => setSectionId(e.target.value)} disabled={!course}>
                    <option value="">بدون فولدر</option>
                    {folderPaths(course?.sections).map((s) => (
                      <option key={s.id} value={s.id}>
                        📁 {s.path}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="btn btn-outline btn-sm" onClick={newFolder} disabled={busy || !course} title="فولدر جديد (لو مختار فولدر، هيتعمل جواه)">
                    <FolderPlus size={16} />
                    <span>فولدر جديد</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.1rem', marginBottom: '1.1rem' }}>
            <form onSubmit={addVideo} className="classic-card" style={card}>
              {head(<Video size={18} color="#dc2626" />, 'فيديو يوتيوب')}
              <input className="input" placeholder="عنوان الفيديو" value={video.title} onChange={(e) => setVideo({ ...video, title: e.target.value })} required />
              <input className="input" dir="ltr" placeholder="https://youtu.be/..." value={video.youtube_url} onChange={(e) => setVideo({ ...video, youtube_url: e.target.value })} required />
              <input className="input" dir="ltr" placeholder="لينك تنزيل (اختياري)" value={video.download_url} onChange={(e) => setVideo({ ...video, download_url: e.target.value })} />
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !course}>
                <PlusCircle size={16} />
                <span>إضافة الفيديو</span>
              </button>
            </form>

            <form onSubmit={addDrive} className="classic-card" style={card}>
              {head(<HardDrive size={18} color="#16a34a" />, 'لينك جوجل درايف')}
              <input className="input" placeholder="اسم الدرس" value={drive.title} onChange={(e) => setDrive({ ...drive, title: e.target.value })} required />
              <input className="input" dir="ltr" placeholder="https://drive.google.com/..." value={drive.drive_url} onChange={(e) => setDrive({ ...drive, drive_url: e.target.value })} required />
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !course}>
                <PlusCircle size={16} />
                <span>إضافة اللينك</span>
              </button>
            </form>

            <form onSubmit={addPdfs} className="classic-card" style={card}>
              {head(<FileText size={18} color="#c4963a" />, 'ملفات PDF')}
              <input
                id="editor-pdf-upload"
                type="file"
                multiple
                accept="application/pdf,.pdf"
                className="input"
                style={{ padding: '0.5rem' }}
                onChange={(e) => setPdf({ ...pdf, files: sortFilesNaturally(e.target.files) })}
                required
              />
              {pdf.files.length === 1 && (
                <input
                  className="input"
                  placeholder={`العنوان (اختياري — لو سبته فاضي: ${pdfTitleFromName(pdf.files[0].name)})`}
                  value={pdf.title}
                  onChange={(e) => setPdf({ ...pdf, title: e.target.value })}
                />
              )}
              {pdf.files.length > 1 && (
                <div style={{ fontSize: '0.78rem', color: 'var(--muted)', background: 'var(--bg-ivory)', borderRadius: '10px', padding: '0.5rem 0.7rem', maxHeight: '110px', overflowY: 'auto' }}>
                  <strong style={{ color: 'var(--navy-deep)' }}>{pdf.files.length} ملفات — كل ملف هياخد اسمه:</strong>
                  {pdf.files.map((f) => (
                    <div key={f.name + f.size}>• {pdfTitleFromName(f.name)}</div>
                  ))}
                </div>
              )}
              {progress && <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--green-text)' }}>{progress}</div>}
              <button type="submit" className="btn btn-gold btn-sm" disabled={busy || !course}>
                <Upload size={16} />
                <span>{pdf.files.length > 1 ? `رفع ${pdf.files.length} ملفات` : 'رفع الملف'}</span>
              </button>
            </form>
          </div>

          <div className="classic-card" style={card}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              {head(<Folder size={18} />, course ? `محتوى "${course.title}" (${course.lessons.length} درس)` : 'جاري التحميل...')}
              {course && (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => onPreviewCourse(course.id)}>
                  <Eye size={15} />
                  <span>افتح الكورس</span>
                </button>
              )}
            </div>
            {canOrganize && course && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 700, color: 'var(--green-text)', background: 'var(--tint-green)', borderRadius: '10px', padding: '0.4rem 0.7rem' }}>
                <ShieldCheck size={15} /> معاك صلاحية التنظيم: ↑↓ للترتيب، «نقل لـ» عشان تنقل فولدر أو درس، والسلة للمسح.
              </div>
            )}
            {course && groups.length === 0 && <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.88rem' }}>الكورس فاضي لسه.</p>}
            {groups.map((g) => {
              const blocked = g.section ? folderAndInside(course.sections, g.section.id) : null;
              return (
                <div
                  key={g.key}
                  style={{
                    marginInlineStart: `${(g.depth || 0) * 22}px`,
                    ...(g.section ? { borderInlineStart: '3px solid rgba(196,150,58,0.45)', paddingInlineStart: '0.6rem' } : {}),
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', margin: '0.3rem 0' }}>
                    <span style={{ fontWeight: 800, color: 'var(--navy-deep)', fontSize: '0.9rem', flex: '1 1 160px' }}>
                      {g.key === 'none' ? '📄' : '📁'} {g.section ? g.section.title : g.title}{' '}
                      <span style={{ color: 'var(--muted)', fontWeight: 600 }}>({g.lessons.length})</span>
                    </span>
                    {canOrganize && g.section && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                        <button type="button" title="لفوق" style={iconBtn} disabled={busy || g.first} onClick={() => moveFolder(g.section, 'up')}>
                          <ArrowUp size={14} />
                        </button>
                        <button type="button" title="لتحت" style={iconBtn} disabled={busy || g.last} onClick={() => moveFolder(g.section, 'down')}>
                          <ArrowDown size={14} />
                        </button>
                        <select
                          className="input"
                          title="نقل الفولدر لـ"
                          style={smallSelect}
                          disabled={busy}
                          value=""
                          onChange={(e) => e.target.value && setFolderParent(g.section, e.target.value === 'top' ? null : e.target.value)}
                        >
                          <option value="">نقل لـ…</option>
                          {g.section.parent != null && <option value="top">🏠 برا (أول مستوى في الكورس)</option>}
                          {allFolders
                            .filter((f) => !blocked.has(Number(f.id)) && Number(f.id) !== Number(g.section.parent))
                            .map((f) => (
                              <option key={f.id} value={f.id}>
                                📁 جوه {f.path}
                              </option>
                            ))}
                        </select>
                        <button type="button" title="تغيير الاسم" style={iconBtn} disabled={busy} onClick={() => renameFolder(g.section)}>
                          <Edit3 size={14} />
                        </button>
                        <button type="button" title="مسح الفولدر" style={{ ...iconBtn, color: 'var(--red-text)' }} disabled={busy} onClick={() => deleteFolder(g.section)}>
                          <Trash2 size={14} />
                        </button>
                      </span>
                    )}
                  </div>
                  {g.lessons.map((l, idx) => (
                    <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '0.35rem 0.6rem', fontSize: '0.86rem', color: 'var(--ink)', flexWrap: 'wrap' }}>
                      <span style={{ color: 'var(--muted)', display: 'flex' }}>{TYPE_ICON[l.type]}</span>
                      <span style={{ flex: '1 1 150px' }}>{l.title}</span>
                      {canOrganize && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <button type="button" title="لفوق" style={iconBtn} disabled={busy || idx === 0} onClick={() => moveLesson(l, 'up')}>
                            <ArrowUp size={13} />
                          </button>
                          <button type="button" title="لتحت" style={iconBtn} disabled={busy || idx === g.lessons.length - 1} onClick={() => moveLesson(l, 'down')}>
                            <ArrowDown size={13} />
                          </button>
                          <select
                            className="input"
                            title="نقل الدرس لفولدر"
                            style={smallSelect}
                            disabled={busy}
                            value={l.section_id ? String(l.section_id) : ''}
                            onChange={(e) => setLessonFolder(l, e.target.value)}
                          >
                            <option value="">بدون فولدر</option>
                            {allFolders.map((f) => (
                              <option key={f.id} value={f.id}>
                                📁 {f.path}
                              </option>
                            ))}
                          </select>
                          <button type="button" title="مسح الدرس" style={{ ...iconBtn, color: 'var(--red-text)' }} disabled={busy} onClick={() => deleteLesson(l)}>
                            <Trash2 size={13} />
                          </button>
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
