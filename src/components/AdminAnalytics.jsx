import React, { Fragment, useEffect, useMemo, useState } from 'react';
import { BarChart3, Clock, Eye, LogIn, Search, ChevronDown, ChevronUp, Video, FileText, Download, CheckCircle2, RefreshCw, Loader2, HardDrive } from 'lucide-react';
import { apiRequest } from '../lib/api';

// ---------- formatting helpers ----------
function parseTimestamp(value) {
  if (!value) return null;
  // SQLite returns "YYYY-MM-DD HH:MM:SS" in UTC without a zone marker
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${String(value).replace(' ', 'T')}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function timeAgo(value) {
  const d = parseTimestamp(value);
  if (!d) return '—';
  const sec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (sec < 60) return 'الآن';
  const min = Math.floor(sec / 60);
  if (min < 60) return `منذ ${min} دقيقة`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `منذ ${hrs} ساعة`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `منذ ${days} يوم`;
  return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds || 0));
  if (s === 0) return '—';
  if (s < 60) return `${s} ث`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h === 0) return `${m} د`;
  return m > 0 ? `${h} س ${m} د` : `${h} س`;
}

// How far the student got: % of the video, or page X of Y for a PDF
function reachLabel(row) {
  if (!row.media_duration) return { text: '—', pct: 0 };
  if (row.lesson_type === 'pdf') {
    const pct = Math.round((Math.min(row.max_position, row.media_duration) / row.media_duration) * 100);
    return { text: `صفحة ${row.max_position} من ${row.media_duration}`, pct };
  }
  const pct = Math.min(100, Math.round((row.max_position / row.media_duration) * 100));
  return { text: `${pct}% من الفيديو`, pct };
}

const SORTS = {
  seconds: { label: 'وقت المشاهدة', fn: (a, b) => b.total_seconds - a.total_seconds },
  logins: { label: 'مرات الدخول', fn: (a, b) => b.login_count - a.login_count },
  lessons: { label: 'عدد الدروس', fn: (a, b) => b.lessons_opened - a.lessons_opened },
  recent: {
    label: 'آخر نشاط',
    fn: (a, b) => (parseTimestamp(b.last_activity_at)?.getTime() || 0) - (parseTimestamp(a.last_activity_at)?.getTime() || 0),
  },
};

// ---------- component ----------
export default function AdminAnalytics() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sortKey, setSortKey] = useState('seconds');
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState('all');
  const [expandedId, setExpandedId] = useState(null);
  const [details, setDetails] = useState({}); // studentId -> lessons[] | 'loading' | { error }

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setData(await apiRequest('/api/admin/analytics'));
      setDetails({});
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const toggleStudent = async (id) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (Array.isArray(details[id])) return;
    setDetails((d) => ({ ...d, [id]: 'loading' }));
    try {
      const res = await apiRequest(`/api/admin/analytics/students/${id}`);
      setDetails((d) => ({ ...d, [id]: res.lessons }));
    } catch (err) {
      setDetails((d) => ({ ...d, [id]: { error: err.message } }));
    }
  };

  const students = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.students
      .filter((s) => !q || s.full_name.toLowerCase().includes(q) || s.username.toLowerCase().includes(q))
      .sort(SORTS[sortKey].fn);
  }, [data, search, sortKey]);

  const courseOptions = useMemo(() => {
    if (!data) return [];
    const map = new Map();
    for (const l of data.lessons) map.set(l.course_id, l.course_title);
    return [...map.entries()];
  }, [data]);

  const lessons = useMemo(() => {
    if (!data) return [];
    return data.lessons.filter((l) => courseFilter === 'all' || String(l.course_id) === courseFilter);
  }, [data, courseFilter]);

  const totals = useMemo(() => {
    if (!data) return null;
    const active = data.students.filter((s) => s.total_opens > 0 || s.login_count > 0);
    const top = [...data.students].sort(SORTS.seconds.fn)[0];
    return {
      activeStudents: active.length,
      totalSeconds: data.students.reduce((sum, s) => sum + s.total_seconds, 0),
      totalOpens: data.students.reduce((sum, s) => sum + s.total_opens, 0),
      topStudent: top && top.total_seconds > 0 ? top : null,
    };
  }, [data]);

  if (loading && !data) {
    return (
      <div className="classic-card" style={{ padding: '2.5rem', display: 'flex', justifyContent: 'center', gap: '10px', color: 'var(--navy-deep)', fontWeight: 700 }}>
        <Loader2 size={20} className="spin-icon" />
        <span>جاري تحميل الإحصائيات...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="classic-card" style={{ padding: '1.5rem', textAlign: 'center' }}>
        <p style={{ color: 'var(--red-text)', fontWeight: 700, margin: '0 0 1rem' }}>{error}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={load}>
          <RefreshCw size={14} />
          <span>إعادة المحاولة</span>
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      {/* Summary */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.8rem' }}>
        <SummaryCard icon={<LogIn size={18} />} label="طلاب نشطين" value={`${totals.activeStudents} من ${data.students.length}`} />
        <SummaryCard icon={<Clock size={18} />} label="إجمالي وقت المشاهدة" value={formatDuration(totals.totalSeconds)} />
        <SummaryCard icon={<Eye size={18} />} label="مرات فتح الدروس" value={totals.totalOpens} />
        <SummaryCard
          icon={<BarChart3 size={18} />}
          label="الأكثر مشاهدة"
          value={totals.topStudent ? totals.topStudent.full_name : '—'}
          hint={totals.topStudent ? formatDuration(totals.topStudent.total_seconds) : 'لا يوجد نشاط بعد'}
        />
      </div>

      {/* Students leaderboard */}
      <section className="classic-card" style={{ padding: '1.15rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '0.9rem' }}>
          <h2 className="font-classic" style={{ margin: 0, fontSize: '1.25rem', color: 'var(--navy-deep)' }}>
            نشاط الطلاب
          </h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            <div style={{ position: 'relative', width: '220px', maxWidth: '100%' }}>
              <Search size={15} style={{ position: 'absolute', right: '11px', top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
              <input className="input" style={{ paddingRight: '2.1rem' }} placeholder="ابحث عن طالب..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className="input" style={{ width: 'auto' }} value={sortKey} onChange={(e) => setSortKey(e.target.value)} aria-label="ترتيب حسب">
              {Object.entries(SORTS).map(([k, v]) => (
                <option key={k} value={k}>
                  ترتيب حسب: {v.label}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-outline btn-sm" onClick={load} disabled={loading} title="تحديث">
              <RefreshCw size={14} className={loading ? 'spin-icon' : undefined} />
            </button>
          </div>
        </div>

        {students.length === 0 ? (
          <p style={{ textAlign: 'center', color: 'var(--muted)', padding: '1.5rem 0' }}>لا يوجد طلاب.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>#</th>
                  <th style={thStyle}>الطالب</th>
                  <th style={thStyle}>مرات الدخول</th>
                  <th style={thStyle}>آخر دخول</th>
                  <th style={thStyle}>دروس فتحها</th>
                  <th style={thStyle}>وقت المشاهدة</th>
                  <th style={thStyle}>تحميلات PDF</th>
                  <th style={thStyle}>آخر نشاط</th>
                  <th style={thStyle} aria-label="تفاصيل" />
                </tr>
              </thead>
              <tbody>
                {students.map((s, idx) => {
                  const open = expandedId === s.id;
                  return (
                    <Fragment key={s.id}>
                      <tr onClick={() => toggleStudent(s.id)} style={{ cursor: 'pointer', background: open ? 'var(--gold-tint)' : undefined }}>
                        <td style={tdStyle}>{idx + 1}</td>
                        <td style={tdStyle}>
                          <div style={{ fontWeight: 700, color: 'var(--navy-deep)' }}>
                            {s.full_name}
                            {!s.is_active && <span style={{ marginInlineStart: 6, fontSize: '0.7rem', color: 'var(--red-text)' }}>(موقوف)</span>}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>@{s.username}</div>
                        </td>
                        <td style={tdNum}>{s.login_count}</td>
                        <td style={tdStyle}>{timeAgo(s.last_login_at)}</td>
                        <td style={tdNum}>{s.lessons_opened}</td>
                        <td style={{ ...tdNum, fontWeight: 700, color: 'var(--navy-deep)' }}>{formatDuration(s.total_seconds)}</td>
                        <td style={tdNum}>{s.total_downloads || '—'}</td>
                        <td style={tdStyle}>{timeAgo(s.last_activity_at)}</td>
                        <td style={tdStyle}>{open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={9} style={{ padding: '0.4rem 0.6rem 1rem', background: 'var(--surface-warm)', borderBottom: '1px solid var(--border-warm)' }}>
                            <StudentDetail state={details[s.id]} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Lessons ranking */}
      <section className="classic-card" style={{ padding: '1.15rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '0.9rem' }}>
          <h2 className="font-classic" style={{ margin: 0, fontSize: '1.25rem', color: 'var(--navy-deep)' }}>
            الدروس الأكثر مشاهدة
          </h2>
          <select className="input" style={{ width: 'auto' }} value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)} aria-label="الكورس">
            <option value="all">كل الكورسات</option>
            {courseOptions.map(([id, title]) => (
              <option key={id} value={String(id)}>
                {title}
              </option>
            ))}
          </select>
        </div>
        {lessons.length === 0 ? (
          <p style={{ textAlign: 'center', color: 'var(--muted)', padding: '1.5rem 0' }}>لا توجد دروس.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>الدرس</th>
                  <th style={thStyle}>الكورس</th>
                  <th style={thStyle}>عدد الطلاب</th>
                  <th style={thStyle}>مرات الفتح</th>
                  <th style={thStyle}>إجمالي الوقت</th>
                  <th style={thStyle}>تحميلات</th>
                </tr>
              </thead>
              <tbody>
                {lessons.map((l) => (
                  <tr key={l.lesson_id}>
                    <td style={tdStyle}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, color: 'var(--navy-deep)' }}>
                        <LessonIcon type={l.type} size={14} />
                        {l.title}
                      </span>
                    </td>
                    <td style={tdStyle}>{l.course_title}</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{l.viewers}</td>
                    <td style={tdNum}>{l.total_opens}</td>
                    <td style={tdNum}>{formatDuration(l.total_seconds)}</td>
                    <td style={tdNum}>{l.type === 'pdf' ? l.total_downloads : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function StudentDetail({ state, emptyText = 'لم يفتح هذا الطالب أي درس بعد.' }) {
  if (!state || state === 'loading') {
    return (
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--muted)', padding: '0.6rem' }}>
        <Loader2 size={16} className="spin-icon" />
        <span>جاري التحميل...</span>
      </div>
    );
  }
  if (state.error) return <p style={{ color: 'var(--red-text)', margin: '0.5rem' }}>{state.error}</p>;
  if (state.length === 0) return <p style={{ color: 'var(--muted)', margin: '0.5rem' }}>{emptyText}</p>;

  return (
    <table style={{ ...tableStyle, fontSize: '0.82rem' }}>
      <thead>
        <tr>
          <th style={thStyle}>الدرس</th>
          <th style={thStyle}>الكورس</th>
          <th style={thStyle}>مرات الفتح</th>
          <th style={thStyle}>وقت المشاهدة</th>
          <th style={thStyle}>وصل إلى</th>
          <th style={thStyle}>آخر مرة</th>
        </tr>
      </thead>
      <tbody>
        {state.map((row) => {
          const reach = reachLabel(row);
          return (
            <tr key={row.lesson_id}>
              <td style={tdStyle}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                  <LessonIcon type={row.lesson_type} size={13} />
                  {row.lesson_title}
                  {row.completed && <CheckCircle2 size={14} color="#166534" aria-label="أنهى الدرس" />}
                  {row.download_count > 0 && (
                    <span title="مرات التحميل" style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: 'var(--muted)' }}>
                      <Download size={12} />
                      {row.download_count}
                    </span>
                  )}
                </span>
              </td>
              <td style={tdStyle}>{row.course_title}</td>
              <td style={tdNum}>{row.open_count}</td>
              <td style={tdNum}>{formatDuration(row.seconds_spent)}</td>
              <td style={{ ...tdStyle, minWidth: 130 }}>
                <div style={{ fontSize: '0.76rem', marginBottom: 3 }}>{reach.text}</div>
                <div style={{ height: 5, background: 'var(--border-warm)', borderRadius: 99, overflow: 'hidden' }}>
                  <div style={{ width: `${reach.pct}%`, height: '100%', background: reach.pct >= 90 ? '#166534' : '#c4963a' }} />
                </div>
              </td>
              <td style={tdStyle}>{timeAgo(row.last_activity_at)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function LessonIcon({ type, size }) {
  if (type === 'video') return <Video size={size} />;
  if (type === 'drive') return <HardDrive size={size} color="#166534" />;
  return <FileText size={size} />;
}

function SummaryCard({ icon, label, value, hint }) {
  return (
    <div className="classic-card" style={{ padding: '0.9rem 1rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--muted)', fontSize: '0.8rem', fontWeight: 600 }}>
        {icon}
        <span>{label}</span>
      </div>
      <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--navy-deep)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</div>
      {hint && <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>{hint}</div>}
    </div>
  );
}

const tableStyle = { width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem', whiteSpace: 'nowrap' };
const thStyle = {
  textAlign: 'start',
  padding: '0.55rem 0.6rem',
  color: 'var(--muted)',
  fontWeight: 700,
  fontSize: '0.76rem',
  borderBottom: '2px solid var(--border-warm)',
};
const tdStyle = { padding: '0.6rem', borderBottom: '1px solid var(--border-warm)', verticalAlign: 'middle' };
const tdNum = { ...tdStyle, fontVariantNumeric: 'tabular-nums' };
