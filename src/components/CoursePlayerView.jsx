import React, { Suspense, lazy, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  PlayCircle,
  FileText,
  Lock,
  CheckCircle2,
  Circle,
  ShieldCheck,
  UserPlus,
  ChevronRight,
  ChevronLeft,
  HardDrive,
  Send,
  Clock,
  Folder,
  Home,
} from 'lucide-react';
import ProtectedVideoPlayer from './ProtectedVideoPlayer';
import LessonDownloadButton from './LessonDownloadButton';
const ProtectedPdfViewer = lazy(() => import('./ProtectedPdfViewer'));
import DriveViewer, { DEFAULT_DRIVE_LABELS, driveContentLabel } from './DriveViewer';
import { apiRequest } from '../lib/api';
import { buildFolderTree, flattenTree } from '../lib/folders';

// Lessons in display order, skipping ones this student can't open (folder not activated for them)
const openLessonsOf = (course) => flattenTree(buildFolderTree(course)).filter((l) => !l.locked);

export default function CoursePlayerView({ courseId, user, onBack, onOpenLogin, onOpenSignup }) {
  const [course, setCourse] = useState(null);
  const [activeLessonId, setActiveLessonId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // One-click "اطلب من زعبوله" for a logged-in student on a locked course: null | 'pending' | 'rejected' | 'approved'
  const [accessStatus, setAccessStatus] = useState(null);
  const [requesting, setRequesting] = useState(false);
  const [requestError, setRequestError] = useState('');
  // Folder shown in the sidebar: undefined = follow the lesson being watched, null = top of the course
  const [browseKey, setBrowseKey] = useState(undefined);

  // Next / previous lesson (or picking one) → the sidebar follows it into its folder
  useEffect(() => {
    setBrowseKey(undefined);
  }, [activeLessonId, courseId]);

  const loadCourse = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest(`/api/courses/${courseId}`);
      setCourse(data.course);
      const open = openLessonsOf(data.course);
      if (open.length) {
        setActiveLessonId((prev) => (open.some((l) => l.id === prev) ? prev : open[0].id));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCourse();
  }, [courseId, user?.id]);

  useEffect(() => {
    setAccessStatus(null);
    setRequestError('');
    if (user?.role !== 'student') return;
    let cancelled = false;
    apiRequest('/api/my/access-requests')
      .then((data) => {
        const mine = data.requests.find((r) => Number(r.course_id) === Number(courseId));
        if (!cancelled) setAccessStatus(mine?.status || null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [courseId, user?.id, user?.role]);

  const requestAccess = async () => {
    setRequesting(true);
    setRequestError('');
    try {
      const data = await apiRequest(`/api/courses/${courseId}/access-request`, { method: 'POST' });
      if (data.status === 'approved') await loadCourse();
      else setAccessStatus('pending');
    } catch (err) {
      setRequestError(err.message);
    } finally {
      setRequesting(false);
    }
  };

  if (loading) {
    return (
      <div className="container" style={{ paddingBlock: '3rem', textAlign: 'center', color: 'var(--muted)' }}>
        جاري تحميل محتوى الكورس المحمي...
      </div>
    );
  }

  if (error || !course) {
    return (
      <div className="container" style={{ paddingBlock: '3rem', textAlign: 'center' }}>
        <div className="classic-card" style={{ padding: '2rem', maxWidth: '480px', marginInline: 'auto' }}>
          <p style={{ color: 'var(--red-text)', fontWeight: 700 }}>{error || 'تعذر العثور على الكورس'}</p>
          <button type="button" className="btn btn-outline" onClick={onBack}>
            العودة إلى الكورسات
          </button>
        </div>
      </div>
    );
  }

  const tree = buildFolderTree(course);
  const allLessons = flattenTree(tree);
  const partial = course.access_scope === 'partial';
  // Lessons this student can open, in display order — used for "previous / next lesson" and progress
  const lessons = allLessons.filter((l) => !l.locked);
  const activeIndex = lessons.findIndex((l) => l.id === activeLessonId);
  const activeLesson = activeIndex >= 0 ? lessons[activeIndex] : lessons[0] || null;
  const completedCount = lessons.filter((l) => l.completed).length;
  const progressPct = lessons.length > 0 ? Math.round((completedCount / lessons.length) * 100) : 0;

  const renderLesson = (lesson, number) => {
              const isSelected = activeLesson?.id === lesson.id && course.has_access;
              const isLocked = !course.has_access || lesson.locked;
              return (
                <button
                  key={lesson.id}
                  type="button"
                  title={lesson.locked ? 'الفولدر ده مش مفعّل لك' : undefined}
                  onClick={() => {
                    if (!isLocked) setActiveLessonId(lesson.id);
                    else if (!user) onOpenLogin();
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'right',
                    padding: '0.75rem 0.85rem',
                    borderRadius: '12px',
                    border: isSelected ? '1.5px solid var(--gold-accent)' : '1px solid var(--border-warm)',
                    background: isSelected ? 'var(--gold-tint)' : 'var(--surface)',
                    cursor: lesson.locked ? 'not-allowed' : 'pointer',
                    opacity: lesson.locked ? 0.6 : 1,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px',
                    transition: 'all 0.18s ease',
                  }}
                >
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '10px',
                      flexShrink: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: isLocked
                        ? '#f1f5f9'
                        : lesson.type === 'video'
                        ? 'rgba(18, 35, 56, 0.08)'
                        : 'rgba(196, 150, 58, 0.15)',
                      color: isLocked ? '#64748b' : lesson.type === 'video' ? 'var(--navy-deep)' : '#9a6e17',
                    }}
                  >
                    {isLocked ? (
                      <Lock size={15} />
                    ) : lesson.type === 'video' ? (
                      <PlayCircle size={17} />
                    ) : lesson.type === 'drive' ? (
                      lesson.drive_info?.kind === 'video' ? (
                        <PlayCircle size={17} />
                      ) : lesson.drive_info?.kind === 'pdf' ? (
                        <FileText size={16} />
                      ) : lesson.drive_info?.kind === 'folder' ? (
                        <Folder size={16} />
                      ) : (
                        <HardDrive size={16} />
                      )
                    ) : (
                      <FileText size={16} />
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--navy-deep)', lineHeight: 1.4 }}>
                      {number}. {lesson.title}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '3px' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
                        {lesson.type === 'video' ? 'فيديو' : lesson.type === 'drive' ? driveContentLabel(lesson.drive_info, lesson.drive_url) : 'ملف PDF'}
                        {lesson.duration_label && !DEFAULT_DRIVE_LABELS.includes(lesson.duration_label) && lesson.duration_label !== 'فيديو شرح'
                          ? ` • ${lesson.duration_label}`
                          : ''}
                      </span>
                      {lesson.completed && <CheckCircle2 size={14} color="#15803d" />}
                    </div>
                  </div>
                </button>
              );
  };

  // ---- Sidebar: one folder at a time (like a file manager) ----
  const nodeByKey = new Map();
  const parentKey = new Map();
  const index = (nodes, parent) =>
    nodes.forEach((n) => {
      nodeByKey.set(n.key, n);
      parentKey.set(n.key, parent);
      index(n.children, n.key);
    });
  index(tree.folders, null);
  const activeFolderKey = activeLesson?.section_id != null && nodeByKey.has(String(activeLesson.section_id)) ? String(activeLesson.section_id) : null;
  const currentKey = browseKey === undefined ? activeFolderKey : browseKey;
  const current = currentKey ? nodeByKey.get(currentKey) : null;
  const crumbs = [];
  for (let k = currentKey; k; k = parentKey.get(k)) crumbs.unshift(nodeByKey.get(k));
  const shownFolders = (current ? current.children : tree.folders).filter((n) => n.total > 0);
  const shownLessons = current ? current.lessons : tree.lessons;
  const holdsActive = (node) => node.lessons.some((l) => l.id === activeLesson?.id) || node.children.some(holdsActive);

  const renderFolderRow = (node) => {
    const nodeLessons = flattenTree({ lessons: [], folders: [node] });
    const done = nodeLessons.filter((l) => l.completed && !l.locked).length;
    const allLocked = course.has_access && nodeLessons.every((l) => l.locked);
    const here = course.has_access && holdsActive(node);
    const parts = [`${node.total} ${node.total > 10 || node.total < 3 ? 'درس' : 'دروس'}`];
    const subCount = node.children.filter((c) => c.total > 0).length;
    if (subCount) parts.push(`${subCount} فولدر جواه`);
    if (allLocked) parts.push('مش مفعّل لك');
    else if (course.has_access && done > 0) parts.push(done === nodeLessons.length ? 'خلصته ✓' : `خلصت ${done}`);
    return (
      <button
        key={node.key}
        type="button"
        onClick={() => setBrowseKey(node.key)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '0.75rem 0.85rem',
          borderRadius: '12px',
          border: here ? '1.5px solid var(--gold-accent)' : '1px solid var(--border-warm)',
          background: 'var(--surface-warm)',
          cursor: 'pointer',
          textAlign: 'right',
          opacity: allLocked ? 0.65 : 1,
        }}
      >
        <span
          style={{
            width: '34px',
            height: '34px',
            borderRadius: '10px',
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(196, 150, 58, 0.15)',
            color: '#9a6e17',
          }}
        >
          {allLocked ? <Lock size={16} /> : <Folder size={18} />}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontWeight: 800, fontSize: '0.92rem', color: 'var(--navy-deep)' }}>{node.title}</span>
          <span style={{ display: 'block', fontSize: '0.74rem', color: 'var(--muted)', marginTop: '1px' }}>
            {parts.join(' • ')}
            {here && <span style={{ color: 'var(--gold-text)', fontWeight: 700 }}> • انت هنا</span>}
          </span>
        </span>
        <ChevronLeft size={18} color="var(--muted)" />
      </button>
    );
  };

  const groupLabel = (text) => (
    <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--muted)', margin: '0.35rem 0.15rem 0' }}>{text}</div>
  );

  const toggleCompletion = async (lesson) => {
    if (!user || !course.has_access) return;
    const nextVal = !lesson.completed;
    try {
      await apiRequest(`/api/lessons/${lesson.id}/progress`, {
        method: 'POST',
        body: JSON.stringify({ completed: nextVal }),
      });
      setCourse((prev) => ({
        ...prev,
        lessons: prev.lessons.map((l) => (l.id === lesson.id ? { ...l, completed: nextVal } : l)),
      }));
    } catch {
      // ignore
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="container"
      style={{ paddingBlock: '1.5rem 3.5rem' }}
    >
      {/* Top Breadcrumb & Course Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          marginBottom: '1.25rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <button type="button" onClick={onBack} className="btn btn-outline btn-sm">
            <ArrowRight size={16} />
            <span>كل الكورسات</span>
          </button>
          <div>
            <span style={{ fontSize: '0.78rem', color: 'var(--gold-accent)', fontWeight: 700 }}>{course.category}</span>
            <h1 className="font-classic" style={{ margin: 0, fontSize: 'clamp(1.35rem, 2.5vw, 1.85rem)', color: 'var(--navy-deep)' }}>
              {course.title}
            </h1>
          </div>
        </div>

        {partial ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                background: 'var(--tint-green)',
                border: '1px solid var(--tint-green-border)',
                color: 'var(--green-text)',
                padding: '0.45rem 0.9rem',
                borderRadius: '999px',
                fontSize: '0.82rem',
                fontWeight: 700,
              }}
            >
              <ShieldCheck size={16} />
              <span>مفعّل لك جزء من الكورس</span>
            </span>
            {accessStatus === 'pending' ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--amber-text)', fontSize: '0.82rem', fontWeight: 700 }}>
                <Clock size={15} />
                <span>طلب الكورس كامل قيد المراجعة</span>
              </span>
            ) : (
              <button type="button" onClick={requestAccess} disabled={requesting} className="btn btn-outline btn-sm">
                <Send size={15} />
                <span>{requesting ? 'جاري الإرسال...' : 'اطلب الكورس كامل'}</span>
              </button>
            )}
          </div>
        ) : course.has_access ? (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              background: 'var(--tint-green)',
              border: '1px solid var(--tint-green-border)',
              color: 'var(--green-text)',
              padding: '0.45rem 0.9rem',
              borderRadius: '999px',
              fontSize: '0.82rem',
              fontWeight: 700,
            }}
          >
            <ShieldCheck size={16} />
            <span>الاشتراك مُفعل • {user?.full_name}</span>
          </div>
        ) : !user ? (
          <button type="button" onClick={onOpenSignup} className="btn btn-gold">
            <UserPlus size={16} />
            <span>إنشاء حساب</span>
          </button>
        ) : user.role === 'student' && accessStatus === 'pending' ? (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'var(--tint-amber)', border: '1px solid var(--tint-amber-border)', color: 'var(--amber-text)', padding: '0.45rem 0.9rem', borderRadius: '999px', fontSize: '0.82rem', fontWeight: 700 }}>
            <Clock size={15} />
            <span>طلبك قيد المراجعة</span>
          </span>
        ) : user.role === 'student' ? (
          <button type="button" onClick={requestAccess} disabled={requesting} className="btn btn-gold">
            <Send size={16} />
            <span>{requesting ? 'جاري الإرسال...' : 'اطلب من زعبوله'}</span>
          </button>
        ) : null}
      </div>

      {/* Main Responsive Workspace Grid */}
      <div className="player-layout">
        {/* Main Stage (Video / PDF / Lock Screen) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', minWidth: 0 }}>
          {!course.has_access ? (
            <div
              className="classic-card"
              style={{
                padding: '2.5rem 1.5rem',
                textAlign: 'center',
                background: 'linear-gradient(145deg, #122338 0%, #1d3552 100%)',
                color: '#fff',
                borderRadius: '20px',
                border: '1px solid rgba(196, 150, 58, 0.45)',
              }}
            >
              <div
                style={{
                  width: '72px',
                  height: '72px',
                  borderRadius: '50%',
                  background: 'rgba(196, 150, 58, 0.16)',
                  border: '1px solid rgba(196, 150, 58, 0.45)',
                  color: '#e7cf96',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 1rem',
                }}
              >
                <Lock size={32} />
              </div>
              <h2 className="font-classic" style={{ margin: '0 0 0.5rem', fontSize: '1.7rem', color: '#fff' }}>
                هذا المحتوى التعليمي محمي
              </h2>
              <p style={{ maxWidth: '500px', margin: '0 auto 1.5rem', color: 'rgba(255,255,255,0.82)', fontSize: '0.96rem' }}>
                {!user
                  ? 'لمشاهدة الفيديوهات وملفات الـ PDF، سجّل الدخول بحسابك أو أنشئ حساب جديد.'
                  : accessStatus === 'pending'
                  ? 'تم إرسال طلبك ✨ زعبلوي هيفعّل لك الكورس في أقرب وقت.'
                  : accessStatus === 'rejected'
                  ? 'لم يتم قبول طلبك السابق — تقدر تبعت طلب جديد أو تتواصل مع المعلم.'
                  : 'الكورس ده مش مفعّل على حسابك — دوس الزرار وزعبوله هيفعّله لك.'}
              </p>
              {requestError && (
                <p style={{ color: '#fecaca', fontWeight: 700, margin: '-0.75rem 0 1rem', fontSize: '0.9rem' }}>{requestError}</p>
              )}
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
                {user?.role === 'student' && accessStatus !== 'pending' && (
                  <button type="button" onClick={requestAccess} disabled={requesting} className="btn btn-gold">
                    <Send size={17} />
                    <span>{requesting ? 'جاري الإرسال...' : 'اطلب من زعبوله يفعّل الكورس'}</span>
                  </button>
                )}
                {user?.role === 'student' && accessStatus === 'pending' && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: 'rgba(196,150,58,0.18)', border: '1px solid rgba(196,150,58,0.5)', color: '#e7cf96', padding: '0.6rem 1.1rem', borderRadius: '12px', fontWeight: 700 }}>
                    <Clock size={17} />
                    <span>طلبك قيد المراجعة</span>
                  </span>
                )}
                {!user && (
                  <button type="button" onClick={onOpenSignup} className="btn btn-gold">
                    <UserPlus size={17} />
                    <span>إنشاء حساب جديد</span>
                  </button>
                )}
                {!user && (
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="btn"
                    style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: '1px solid rgba(255,255,255,0.25)' }}
                  >
                    تسجيل الدخول بحساب حالي
                  </button>
                )}
              </div>
            </div>
          ) : !activeLesson ? (
            <div className="classic-card" style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--muted)' }}>
              لم تتم إضافة دروس لهذا الكورس بعد.
            </div>
          ) : (
            <>
              {activeLesson.type === 'video' ? (
                <ProtectedVideoPlayer
                  lessonId={activeLesson.id}
                  youtubeId={activeLesson.youtube_id}
                  title={activeLesson.title}
                  studentName={user?.full_name || 'طالب زعبوله'}
                  username={user?.username || 'student'}
                />
              ) : activeLesson.type === 'drive' ? (
                <DriveViewer lessonId={activeLesson.id} title={activeLesson.title} embedUrl={activeLesson.drive_url || ''} />
              ) : (
                <Suspense
                  fallback={
                    <div className="classic-card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--muted)' }}>
                      جاري تجهيز قارئ الـ PDF...
                    </div>
                  }
                >
                  <ProtectedPdfViewer
                    lessonId={activeLesson.id}
                    title={activeLesson.title}
                    studentName={user?.full_name || 'طالب زعبوله'}
                    username={user?.username || 'student'}
                  />
                </Suspense>
              )}

              {/* Active Lesson Details & Controls */}
              <div
                className="classic-card"
                style={{
                  padding: '1.15rem 1.35rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.85rem',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.2rem' }}>
                      <span
                        style={{
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          padding: '2px 10px',
                          borderRadius: '999px',
                          background: activeLesson.type === 'video' ? 'var(--tint-blue)' : activeLesson.type === 'drive' ? 'var(--tint-green)' : 'var(--tint-amber)',
                          color: activeLesson.type === 'video' ? 'var(--blue-text)' : activeLesson.type === 'drive' ? 'var(--green-text)' : 'var(--amber-text)',
                        }}
                      >
                        {activeLesson.type === 'video'
                          ? 'فيديو يوتيوب محمي'
                          : activeLesson.type === 'drive'
                          ? driveContentLabel(activeLesson.drive_info, activeLesson.drive_url)
                          : 'ملف PDF — متاح للتحميل'}
                      </span>
                      {activeLesson.duration_label && (
                        <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>{activeLesson.duration_label}</span>
                      )}
                    </div>
                    <h2 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--navy-deep)' }}>{activeLesson.title}</h2>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: '8px' }}>
                    <LessonDownloadButton key={activeLesson.id} lesson={activeLesson} user={user} />
                    <button
                      type="button"
                      onClick={() => toggleCompletion(activeLesson)}
                      className={`btn btn-sm ${activeLesson.completed ? 'btn-emerald' : 'btn-outline'}`}
                    >
                      {activeLesson.completed ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                      <span>{activeLesson.completed ? 'مكتمل' : 'تحديد كمكتمل'}</span>
                    </button>
                  </div>
                </div>

                {activeLesson.description && (
                  <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.92rem' }}>{activeLesson.description}</p>
                )}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderTop: '1px solid var(--border-warm)',
                    paddingTop: '0.75rem',
                    gap: '8px',
                  }}
                >
                  <button
                    type="button"
                    disabled={activeIndex <= 0}
                    onClick={() => setActiveLessonId(lessons[activeIndex - 1].id)}
                    className="btn btn-outline btn-sm"
                  >
                    <ChevronRight size={16} />
                    <span>الدرس السابق</span>
                  </button>
                  <button
                    type="button"
                    disabled={activeIndex < 0 || activeIndex >= lessons.length - 1}
                    onClick={() => setActiveLessonId(lessons[activeIndex + 1].id)}
                    className="btn btn-primary btn-sm"
                  >
                    <span>الدرس التالي</span>
                    <ChevronLeft size={16} />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Course Syllabus Sidebar */}
        <aside className="classic-card" style={{ padding: '1.15rem', alignSelf: 'start' }}>
          <div style={{ marginBottom: '0.9rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
              <h3 className="font-classic" style={{ margin: 0, fontSize: '1.25rem', color: 'var(--navy-deep)' }}>
                محتوى الكورس
              </h3>
              <span style={{ fontSize: '0.8rem', color: 'var(--muted)', fontWeight: 700 }}>
                {partial ? `${lessons.length} من ${allLessons.length} مفعّلين لك` : `${allLessons.length} دروس`}
              </span>
            </div>

            {course.has_access && lessons.length > 0 && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--muted)', marginBottom: '4px' }}>
                  <span>تقدمك في الكورس</span>
                  <span style={{ fontWeight: 700, color: 'var(--emerald-deep)' }}>{progressPct}%</span>
                </div>
                <div style={{ height: '7px', background: 'var(--bg-ivory-soft)', borderRadius: '999px', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${progressPct}%`,
                      height: '100%',
                      background: 'linear-gradient(90deg, #163f34, #c4963a)',
                      transition: 'width 0.35s ease',
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            {(crumbs.length > 0 || tree.folders.length > 0) && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '2px',
                  padding: '0.5rem 0.6rem',
                  borderRadius: '10px',
                  background: 'var(--bg-ivory-soft)',
                  fontSize: '0.8rem',
                }}
              >
                <button
                  type="button"
                  onClick={() => setBrowseKey(null)}
                  disabled={!current}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'none', border: 'none', padding: '2px 4px', cursor: current ? 'pointer' : 'default', color: current ? 'var(--gold-text)' : 'var(--navy-deep)', fontWeight: 800, fontFamily: 'inherit' }}
                >
                  <Home size={14} />
                  <span>الكورس</span>
                </button>
                {crumbs.map((node, i) => (
                  <React.Fragment key={node.key}>
                    <ChevronLeft size={13} color="var(--muted)" />
                    <button
                      type="button"
                      onClick={() => setBrowseKey(node.key)}
                      disabled={i === crumbs.length - 1}
                      style={{ background: 'none', border: 'none', padding: '2px 4px', cursor: i === crumbs.length - 1 ? 'default' : 'pointer', color: i === crumbs.length - 1 ? 'var(--navy-deep)' : 'var(--gold-text)', fontWeight: 800, fontFamily: 'inherit' }}
                    >
                      {node.title}
                    </button>
                  </React.Fragment>
                ))}
              </div>
            )}
            {current && (
              <button type="button" className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setBrowseKey(parentKey.get(current.key) ?? null)}>
                <ChevronRight size={15} />
                <span>رجوع{crumbs.length > 1 ? ` لـ ${crumbs[crumbs.length - 2].title}` : ' لمحتوى الكورس'}</span>
              </button>
            )}
            {/* same order as "الدرس التالي": this folder's lessons, then the folders inside it */}
            {shownFolders.length > 0 && shownLessons.length > 0 && groupLabel(current ? `📚 الدروس في ${current.title}` : '📚 دروس عامة')}
            {shownLessons.map((lesson, idx) => renderLesson(lesson, idx + 1))}
            {shownFolders.length > 0 && shownLessons.length > 0 && groupLabel(current ? `📁 فولدرات جوه ${current.title}` : '📁 الفولدرات')}
            {shownFolders.map(renderFolderRow)}
            {shownFolders.length === 0 && shownLessons.length === 0 && (
              <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.85rem' }}>مفيش محتوى هنا لسه.</p>
            )}
          </div>

          {course.description && (
            <div style={{ marginTop: '1.1rem', paddingTop: '0.9rem', borderTop: '1px solid var(--border-warm)' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--navy-deep)', marginBottom: '0.25rem' }}>
                عن الكورس
              </div>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)' }}>{course.description}</p>
            </div>
          )}
        </aside>
      </div>

      <style>{`
        .player-layout {
          display: grid;
          grid-template-columns: 1fr;
          gap: 1.25rem;
        }
        @media (min-width: 980px) {
          .player-layout {
            grid-template-columns: minmax(0, 1.85fr) minmax(300px, 0.95fr);
          }
        }
      `}</style>
    </motion.div>
  );
}
