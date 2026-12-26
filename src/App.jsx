import React, { Suspense, lazy, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  GraduationCap,
  Video,
  FileText,
  LogIn,
  UserPlus,
  Moon,
  Sun,
  LogOut,
  LayoutDashboard,
  Lock,
  Unlock,
  Menu,
  X,
  Play,
  BookOpen,
  HardDrive,
} from 'lucide-react';
import { apiRequest } from './lib/api';
import LoginModal from './components/LoginModal';
import SignupModal from './components/SignupModal';
import DuaReminder from './components/DuaReminder';
import { readCache, writeCache } from './lib/localCache';
import { getTheme, setTheme } from './lib/theme';

// Loaded only when opened — keeps the first page light (the PDF reader alone is ~1 MB)
const CoursePlayerView = lazy(() => import('./components/CoursePlayerView'));
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const EditorDashboard = lazy(() => import('./components/EditorDashboard'));

export default function App() {
  const [user, setUser] = useState(null);
  const [courses, setCourses] = useState(() => readCache('courses') || []);
  const [publicConfig, setPublicConfig] = useState(() => readCache('config') || { platform_name: 'زعبوله', teacher_name: 'أ. زعبوله' });
  // With a cached catalog the page shows immediately; fresh data replaces it a moment later
  const [loading, setLoading] = useState(() => !readCache('courses'));

  const [view, setView] = useState('home'); // 'home' | 'course' | 'admin'
  const [activeCourseId, setActiveCourseId] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('الكل');

  const [loginOpen, setLoginOpen] = useState(false);
  const [theme, setThemeState] = useState(getTheme);
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    setThemeState(next);
  };
  const [signupOpen, setSignupOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const fetchAll = async () => {
    try {
      const [meRes, cfgRes, crsRes] = await Promise.all([
        apiRequest('/api/auth/me'),
        apiRequest('/api/public/config'),
        apiRequest('/api/courses'),
      ]);
      setUser(meRes.user);
      setPublicConfig(cfgRes);
      setCourses(crsRes.courses || []);
      writeCache('config', cfgRes);
      writeCache('courses', crsRes.courses || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const refreshCourses = async () => {
    const crsRes = await apiRequest('/api/courses');
    setCourses(crsRes.courses || []);
    writeCache('courses', crsRes.courses || []);
  };

  // Assistants: tell the server every minute that the site is open (admin sees "online")
  useEffect(() => {
    if (user?.role !== 'editor') return undefined;
    const ping = () => {
      if (document.visibilityState !== 'visible') return;
      apiRequest('/api/me/ping', { method: 'POST' })
        .then((d) => {
          // the admin may have given / taken the "organize content" permission meanwhile
          if (typeof d?.can_organize === 'boolean') setUser((u) => (u && u.can_organize !== d.can_organize ? { ...u, can_organize: d.can_organize } : u));
        })
        .catch(() => {});
    };
    ping();
    const timer = setInterval(ping, 60_000);
    document.addEventListener('visibilitychange', ping);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', ping);
    };
  }, [user?.id, user?.role]);

  useEffect(() => {
    fetchAll();
  }, []);

  const handleLoginSuccess = async (loggedUser) => {
    setUser(loggedUser);
    await refreshCourses();
    if (loggedUser.role === 'admin') {
      setView('admin');
    } else if (loggedUser.role === 'editor') {
      setView('editor');
    }
  };

  const handleLogout = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setView('home');
    setActiveCourseId(null);
    await refreshCourses();
  };

  const openCourse = (courseId) => {
    setActiveCourseId(courseId);
    setView('course');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openSignup = () => {
    setSignupOpen(true);
    setMobileMenuOpen(false);
  };

  const categories = ['الكل', ...Array.from(new Set(courses.map((c) => c.category).filter(Boolean)))];
  const visibleCourses =
    selectedCategory === 'الكل' ? courses : courses.filter((c) => c.category === selectedCategory);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Sticky Classic-Modern Header */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 100,
          background: 'var(--header-bg)',
          backdropFilter: 'blur(12px)',
          borderBottom: '1px solid var(--border-warm)',
        }}
      >
        <div
          className="container"
          style={{
            height: '72px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          {/* Brand Logo */}
          <button
            type="button"
            onClick={() => {
              setView('home');
              setActiveCourseId(null);
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              textAlign: 'right',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '14px',
                background: 'linear-gradient(135deg, #122338, #1d3552)',
                border: '1.5px solid #c4963a',
                color: '#e7cf96',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 6px 16px rgba(18,35,56,0.18)',
              }}
            >
              <GraduationCap size={23} />
            </div>
            <div>
              <div className="font-classic" style={{ fontSize: '1.45rem', fontWeight: 700, color: 'var(--navy-deep)', lineHeight: 1.05 }}>
                منصة {publicConfig.platform_name || 'زعبوله'}
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--muted)', fontWeight: 600 }}>أكاديمية تعليمية محمية</div>
            </div>
          </button>

          {/* Desktop Nav */}
          <nav className="desktop-nav" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={() => setView('home')}
              className={`btn btn-sm ${view === 'home' ? 'btn-primary' : 'btn-outline'}`}
            >
              <BookOpen size={16} />
              <span>الكورسات</span>
            </button>

            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={() => setView('admin')}
                className={`btn btn-sm ${view === 'admin' ? 'btn-gold' : 'btn-outline'}`}
              >
                <LayoutDashboard size={16} />
                <span>لوحة المعلم (الأدمن)</span>
              </button>
            )}

            {user?.role === 'editor' && (
              <button
                type="button"
                onClick={() => setView('editor')}
                className={`btn btn-sm ${view === 'editor' ? 'btn-gold' : 'btn-outline'}`}
              >
                <LayoutDashboard size={16} />
                <span>إضافة محتوى</span>
              </button>
            )}

            {user ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginRight: '4px' }}>
                <span
                  style={{
                    fontSize: '0.83rem',
                    fontWeight: 700,
                    color: 'var(--navy-deep)',
                    background: 'var(--surface)',
                    border: '1px solid var(--border-warm)',
                    padding: '0.4rem 0.8rem',
                    borderRadius: '10px',
                  }}
                >
                  {user.full_name}
                </span>
                <button type="button" onClick={handleLogout} className="btn btn-outline btn-sm" title="تسجيل الخروج">
                  <LogOut size={15} />
                  <span>خروج</span>
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: '6px' }}>
                <button type="button" onClick={() => setSignupOpen(true)} className="btn btn-gold btn-sm">
                  <UserPlus size={16} />
                  <span>إنشاء حساب</span>
                </button>
                <button type="button" onClick={() => setLoginOpen(true)} className="btn btn-primary btn-sm">
                  <LogIn size={16} />
                  <span>دخول الطلاب / المعلم</span>
                </button>
              </div>
            )}
          </nav>

          {/* Light / dark mode (visible on phones and desktop) */}
          <button
            type="button"
            className="theme-toggle-btn"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}
            title={theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>

          {/* Mobile Hamburger */}
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="القائمة"
          >
            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>

        {/* Mobile Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              style={{
                overflow: 'hidden',
                background: 'var(--surface)',
                borderTop: '1px solid var(--border-warm)',
                paddingInline: '1rem',
              }}
            >
              <div style={{ paddingBlock: '1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {user && (
                  <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--navy-deep)', paddingBottom: '0.35rem' }}>
                    مرحباً، {user.full_name}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setView('home');
                    setMobileMenuOpen(false);
                  }}
                  className="btn btn-outline"
                  style={{ width: '100%' }}
                >
                  <BookOpen size={16} />
                  <span>الكورسات</span>
                </button>
                {user?.role === 'editor' && (
                  <button
                    type="button"
                    onClick={() => {
                      setView('editor');
                      setMobileMenuOpen(false);
                    }}
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                  >
                    <LayoutDashboard size={16} />
                    <span>إضافة محتوى</span>
                  </button>
                )}
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setView('admin');
                      setMobileMenuOpen(false);
                    }}
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                  >
                    <LayoutDashboard size={16} />
                    <span>لوحة المعلم (الأدمن)</span>
                  </button>
                )}
                {user ? (
                  <button type="button" onClick={handleLogout} className="btn btn-danger" style={{ width: '100%' }}>
                    <LogOut size={16} />
                    <span>تسجيل الخروج</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setLoginOpen(true);
                      setMobileMenuOpen(false);
                    }}
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                  >
                    <LogIn size={16} />
                    <span>تسجيل الدخول</span>
                  </button>
                )}
                {!user && (
                  <button
                    type="button"
                    onClick={() => {
                      setSignupOpen(true);
                      setMobileMenuOpen(false);
                    }}
                    className="btn btn-gold"
                    style={{ width: '100%' }}
                  >
                    <UserPlus size={16} />
                    <span>إنشاء حساب جديد</span>
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <DuaReminder />

      {/* Main Content Area */}
      <main style={{ flex: 1 }}>
        {loading ? (
          <div className="container" style={{ paddingBlock: '5rem', textAlign: 'center', color: 'var(--muted)' }}>
            جاري تحميل منصة زعبوله...
          </div>
        ) : view === 'admin' && user?.role === 'admin' ? (
          <Suspense fallback={<PageLoading />}>
          <AdminDashboard
            courses={courses}
            publicConfig={publicConfig}
            onCoursesChanged={refreshCourses}
            onConfigChanged={setPublicConfig}
            onPreviewCourse={openCourse}
          />
          </Suspense>
        ) : view === 'editor' && user?.role === 'editor' ? (
          <Suspense fallback={<PageLoading />}>
            <EditorDashboard courses={courses} canOrganize={Boolean(user.can_organize)} onCoursesChanged={refreshCourses} onPreviewCourse={openCourse} />
          </Suspense>
        ) : view === 'course' && activeCourseId ? (
          <Suspense fallback={<PageLoading />}>
          <CoursePlayerView
            courseId={activeCourseId}
            user={user}
            onBack={() => {
              setView('home');
              setActiveCourseId(null);
            }}
            onOpenLogin={() => setLoginOpen(true)}
            onOpenSignup={openSignup}
          />
          </Suspense>
        ) : (
          /* HOME CATALOG VIEW */
          <div>
            {/* Classic-Modern Hero */}
            <section style={{ paddingBlock: 'clamp(2.2rem, 5vw, 3.8rem) 2rem' }}>
              <div className="container">
                <motion.div
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45 }}
                  style={{
                    background: 'linear-gradient(145deg, var(--surface) 0%, var(--surface-cream) 100%)',
                    border: '1px solid rgba(196, 150, 58, 0.35)',
                    borderRadius: '26px',
                    padding: 'clamp(1.8rem, 4vw, 3rem) clamp(1.25rem, 3vw, 2.5rem)',
                    boxShadow: 'var(--shadow-md)',
                    textAlign: 'center',
                    position: 'relative',
                    overflow: 'hidden',
                  }}
                >
                  <h1
                    className="font-classic"
                    style={{
                      margin: '0 0 0.5rem',
                      fontSize: 'clamp(2.1rem, 4.8vw, 3.4rem)',
                      lineHeight: 1.25,
                      color: 'var(--navy-deep)',
                    }}
                  >
                    زعبوله معاكم <span style={{ color: '#a87a1d' }}>لاتخافو</span>
                  </h1>

                  <p
                    className="font-classic"
                    style={{
                      margin: '0 auto 1.65rem',
                      fontSize: 'clamp(1.25rem, 2.6vw, 1.75rem)',
                      color: 'var(--emerald-deep)',
                      fontWeight: 700,
                    }}
                  >
                    وهلا بيكم زعبلاوين
                  </p>

                  <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                    <a href="#courses-section" className="btn btn-primary">
                      <Play size={17} />
                      <span>تصفح الكورسات</span>
                    </a>
                    {!user && (
                      <button type="button" onClick={() => setLoginOpen(true)} className="btn btn-outline">
                        <LogIn size={17} />
                        <span>دخول الطلاب</span>
                      </button>
                    )}
                    {!user && (
                      <button type="button" onClick={() => setSignupOpen(true)} className="btn btn-gold">
                        <UserPlus size={17} />
                        <span>إنشاء حساب</span>
                      </button>
                    )}
                  </div>
                </motion.div>
              </div>
            </section>

            {/* Courses Section */}
            <section id="courses-section" className="container" style={{ paddingBlock: '1rem 4rem' }}>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  marginBottom: '1.35rem',
                }}
              >
                <div>
                  <h2 className="font-classic" style={{ margin: 0, fontSize: 'clamp(1.5rem, 3vw, 2rem)', color: 'var(--navy-deep)' }}>
                    الكورسات التعليمية المتاحة
                  </h2>
                  <p style={{ margin: '0.15rem 0 0', fontSize: '0.9rem', color: 'var(--muted)' }}>
                    اختر الكورس للاطلاع على منهج الفيديوهات والملفات
                  </p>
                </div>

                {/* Category Filter Pills */}
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`btn btn-sm ${selectedCategory === cat ? 'btn-primary' : 'btn-outline'}`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {visibleCourses.length === 0 ? (
                <div className="classic-card" style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--muted)' }}>
                  لا توجد كورسات منشورة في هذا التصنيف حالياً.
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(305px, 1fr))',
                    gap: '1.25rem',
                  }}
                >
                  {visibleCourses.map((course, index) => (
                    <motion.article
                      key={course.id}
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.35, delay: index * 0.06 }}
                      whileHover={{ y: -4 }}
                      className="classic-card"
                      style={{
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div>
                        {/* Course Cover Image or Classic Theme Header */}
                        {course.cover_image ? (
                          <div style={{ position: 'relative', height: '185px', overflow: 'hidden', borderBottom: '2px solid rgba(196, 150, 58, 0.5)' }}>
                            <img
                              src={course.cover_image}
                              alt={course.title}
                              loading="lazy"
                              decoding="async"
                              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                            />
                            <div
                              style={{
                                position: 'absolute',
                                inset: 0,
                                background: 'linear-gradient(180deg, rgba(12,22,36,0.55) 0%, rgba(12,22,36,0.05) 55%, rgba(12,22,36,0.65) 100%)',
                              }}
                            />
                            <div
                              style={{
                                position: 'absolute',
                                top: '12px',
                                left: '12px',
                                right: '12px',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '8px',
                              }}
                            >
                              <span
                                style={{
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  padding: '3px 10px',
                                  borderRadius: '999px',
                                  background: 'rgba(18, 35, 56, 0.78)',
                                  color: '#fff',
                                  border: '1px solid rgba(255,255,255,0.22)',
                                  backdropFilter: 'blur(4px)',
                                }}
                              >
                                {course.category}
                              </span>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  padding: '3px 10px',
                                  borderRadius: '999px',
                                  background: course.has_access ? 'rgba(22, 163, 74, 0.85)' : 'rgba(18, 35, 56, 0.82)',
                                  color: course.has_access ? '#fff' : '#f5e6c3',
                                  border: '1px solid rgba(196,150,58,0.45)',
                                }}
                              >
                                {course.has_access ? <Unlock size={12} /> : <Lock size={12} />}
                                <span>{course.access_scope === 'partial' ? 'مُفعل جزء منه' : course.has_access ? 'مُفعل لك' : 'محمي'}</span>
                              </span>
                            </div>
                            <div style={{ position: 'absolute', bottom: '10px', right: '14px', left: '14px', color: '#fff' }}>
                              <h3 className="font-classic" style={{ margin: 0, fontSize: '1.55rem', lineHeight: 1.2, textShadow: '0 2px 8px rgba(0,0,0,0.6)' }}>
                                {course.title}
                              </h3>
                              {course.subtitle && (
                                <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#f5e6c3', textShadow: '0 1px 4px rgba(0,0,0,0.8)' }}>
                                  {course.subtitle}
                                </p>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div
                            className={`cover-${course.cover_theme || 'navy'}`}
                            style={{
                              padding: '1.35rem 1.25rem',
                              color: '#fff',
                              position: 'relative',
                              borderBottom: '2px solid rgba(196, 150, 58, 0.5)',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '0.75rem' }}>
                              <span
                                style={{
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  padding: '3px 10px',
                                  borderRadius: '999px',
                                  background: 'rgba(255,255,255,0.14)',
                                  border: '1px solid rgba(255,255,255,0.2)',
                                }}
                              >
                                {course.category}
                              </span>

                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  padding: '3px 10px',
                                  borderRadius: '999px',
                                  background: course.has_access ? 'rgba(22, 163, 74, 0.25)' : 'rgba(196, 150, 58, 0.25)',
                                  color: course.has_access ? '#bbf7d0' : '#f5e6c3',
                                }}
                              >
                                {course.has_access ? <Unlock size={12} /> : <Lock size={12} />}
                                <span>{course.access_scope === 'partial' ? 'مُفعل جزء منه' : course.has_access ? 'مُفعل لك' : 'محمي'}</span>
                              </span>
                            </div>

                            <h3 className="font-classic" style={{ margin: '0 0 0.25rem', fontSize: '1.4rem', lineHeight: 1.3 }}>
                              {course.title}
                            </h3>
                            {course.subtitle && (
                              <p style={{ margin: 0, fontSize: '0.84rem', color: 'rgba(255,255,255,0.82)' }}>{course.subtitle}</p>
                            )}
                          </div>
                        )}

                        {/* Card Body */}
                        <div style={{ padding: '1.15rem 1.25rem' }}>
                          <p
                            style={{
                              margin: '0 0 1rem',
                              fontSize: '0.88rem',
                              color: 'var(--muted)',
                              display: '-webkit-box',
                              WebkitLineClamp: 3,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                            }}
                          >
                            {course.description || 'كورس تعليمي متكامل يشمل شروحات فيديو وملفات PDF محمية.'}
                          </p>

                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '12px',
                              flexWrap: 'wrap',
                              fontSize: '0.8rem',
                              color: 'var(--navy-deep)',
                              fontWeight: 700,
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                              <Video size={15} color="#c4963a" />
                              {course.video_count} فيديو
                            </span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                              <FileText size={15} color="#163f34" />
                              {course.pdf_count} ملف PDF
                            </span>
                            {course.file_count > 0 && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                <HardDrive size={15} color="#166534" />
                                {course.file_count} ملف
                              </span>
                            )}
                            {course.drive_count > 0 && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                <HardDrive size={15} color="#166534" />
                                {course.drive_count} درس
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Card Actions */}
                      <div
                        style={{
                          padding: '0.9rem 1.25rem',
                          borderTop: '1px solid var(--border-warm)',
                          background: 'var(--surface-warm)',
                          display: 'flex',
                          gap: '8px',
                        }}
                      >
                        {course.has_access ? (
                          <button type="button" onClick={() => openCourse(course.id)} className="btn btn-primary" style={{ width: '100%' }}>
                            <Play size={16} />
                            <span>دخول الكورس والمشاهدة</span>
                          </button>
                        ) : (
                          <>
                            {!user && (
                              <button type="button" onClick={openSignup} className="btn btn-gold" style={{ flex: 1 }}>
                                <UserPlus size={15} />
                                <span>إنشاء حساب</span>
                              </button>
                            )}
                            <button type="button" onClick={() => openCourse(course.id)} className="btn btn-outline" style={{ flex: user ? 1 : undefined }}>
                              المحتوى
                            </button>
                          </>
                        )}
                      </div>
                    </motion.article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* Classic Footer */}
      <footer
        style={{
          background: '#122338',
          color: 'rgba(255,255,255,0.82)',
          borderTop: '2px solid rgba(196, 150, 58, 0.45)',
          paddingBlock: '1.5rem',
        }}
      >
        <div
          className="container"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            fontSize: '0.86rem',
          }}
        >
          <div>
            <strong className="font-classic" style={{ fontSize: '1.15rem', color: '#e7cf96' }}>
              منصة {publicConfig.platform_name || 'زعبوله'} التعليمية
            </strong>{' '}
            — جميع الفيديوهات والملفات محمية ومخصصة للطلاب المشتركين فقط.
          </div>
          {!user && (
            <button type="button" onClick={openSignup} className="btn btn-gold btn-sm">
              إنشاء حساب
            </button>
          )}
        </div>
      </footer>

      {/* Modals */}
      <LoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onSuccess={handleLoginSuccess}
        onOpenSignup={() => setSignupOpen(true)}
      />

      <SignupModal open={signupOpen} onClose={() => setSignupOpen(false)} onOpenLogin={() => setLoginOpen(true)} courses={courses} />


      <style>{`
        .theme-toggle-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: var(--surface);
          border: 1px solid var(--border-warm);
          border-radius: 10px;
          width: 40px;
          height: 40px;
          cursor: pointer;
          color: var(--gold-accent);
          flex-shrink: 0;
          margin-inline-start: 8px;
        }
        .theme-toggle-btn:hover {
          border-color: var(--gold-accent);
        }
        .mobile-menu-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: var(--surface);
          border: 1px solid var(--border-warm);
          border-radius: 10px;
          width: 40px;
          height: 40px;
          cursor: pointer;
          color: var(--navy-deep);
        }
        @media (min-width: 860px) {
          .mobile-menu-btn {
            display: none !important;
          }
        }
        @media (max-width: 859px) {
          .desktop-nav {
            display: none !important;
          }
        }
      `}</style>
    </div>
  );
}

function PageLoading() {
  return (
    <div className="container" style={{ paddingBlock: '4rem', textAlign: 'center', color: 'var(--muted)' }}>
      جاري التحميل...
    </div>
  );
}
