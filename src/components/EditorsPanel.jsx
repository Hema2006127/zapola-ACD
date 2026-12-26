import React, { useEffect, useState } from 'react';
import { UserCog, UserPlus, Trash2, KeyRound, Pause, Play, ChevronDown, ChevronUp, Clock, FolderCog } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { StudentDetail, formatDuration, timeAgo } from './AdminAnalytics';

const EMPTY = { full_name: '', username: '', phone: '', password: '' };

// Admin settings card: assistant accounts that can only add videos / files to courses.
export default function EditorsPanel({ showToast }) {
  const [editors, setEditors] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState(null); // assistant whose watched lessons are shown
  const [detail, setDetail] = useState(null);

  const load = async () => {
    try {
      setEditors((await apiRequest('/api/admin/editors')).editors || []);
    } catch (err) {
      showToast(err.message);
    }
  };

  useEffect(() => {
    load();
    // keep "online" fresh while the panel is open
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') apiRequest('/api/admin/editors').then((d) => setEditors(d.editors || [])).catch(() => {});
    }, 60_000);
    return () => clearInterval(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleDetail = async (ed) => {
    if (openId === ed.id) {
      setOpenId(null);
      return;
    }
    setOpenId(ed.id);
    setDetail('loading');
    try {
      setDetail((await apiRequest(`/api/admin/analytics/students/${ed.id}`)).lessons || []);
    } catch (err) {
      setDetail({ error: err.message });
    }
  };

  const act = async (fn, msg) => {
    setBusy(true);
    try {
      await fn();
      await load();
      if (msg) showToast(msg);
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  const create = (e) => {
    e.preventDefault();
    act(async () => {
      await apiRequest('/api/admin/editors', { method: 'POST', body: JSON.stringify(form) });
      setForm(EMPTY);
    }, 'اتعمل حساب المساعد ✅ — ابعتله اسم المستخدم وكلمة المرور');
  };

  const update = (ed, changes, msg) =>
    act(
      () =>
        apiRequest(`/api/admin/editors/${ed.id}`, {
          method: 'PUT',
          body: JSON.stringify({ full_name: ed.full_name, phone: ed.phone, is_active: ed.is_active, ...changes }),
        }),
      msg
    );

  // Permission: move / reorder / rename / delete folders and lessons
  const toggleOrganize = (ed) =>
    act(
      () => apiRequest(`/api/admin/editors/${ed.id}/organize`, { method: 'PUT', body: JSON.stringify({ can_organize: !ed.can_organize }) }),
      ed.can_organize ? `اتشالت صلاحية التنظيم من ${ed.full_name}` : `${ed.full_name} بقى يقدر ينقل ويرتب ويمسح الفولدرات والدروس ✅`
    );

  const resetPassword = (ed) => {
    const password = window.prompt(`كلمة مرور جديدة لـ ${ed.full_name} (6 أحرف على الأقل)`);
    if (password) update(ed, { password }, 'اتغيرت كلمة المرور — وخرج من كل الأجهزة');
  };

  const remove = (ed) => {
    if (window.confirm(`مسح حساب المساعد "${ed.full_name}"؟ المحتوى اللي ضافه هيفضل موجود.`)) {
      act(() => apiRequest(`/api/admin/editors/${ed.id}`, { method: 'DELETE' }), 'اتمسح الحساب');
    }
  };

  const set = (k) => (e) => setForm({ ...form, [k]: k === 'username' ? e.target.value.replace(/\s+/g, '') : e.target.value });

  return (
    <div className="classic-card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: 'var(--navy-deep)', fontSize: '1.05rem' }}>
        <UserCog size={18} color="#c4963a" />
        <span>حسابات المساعدين</span>
      </div>
      <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)', lineHeight: 1.75 }}>
        المساعد يقدر يفتح كل الكورسات ويضيف فيديوهات ولينكات درايف وملفات PDF وفولدرات. مايشوفش الطلاب أو الإعدادات.
        ولو فعّلت له <strong>«صلاحية التنظيم»</strong> يقدر كمان ينقل الفولدرات والدروس ويطلّعها لفوق أو ينزّلها لتحت ويغيّر الأسماء ويمسح.
      </p>

      {editors.map((ed) => (
        <div key={ed.id} style={{ borderRadius: '10px', background: 'var(--bg-ivory)', fontSize: '0.86rem', overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', padding: '0.5rem 0.65rem' }}>
            <span style={{ color: 'var(--ink)', display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <span>
                <span
                  title={ed.online ? 'متصل الآن' : 'مش متصل'}
                  style={{
                    display: 'inline-block',
                    width: '9px',
                    height: '9px',
                    borderRadius: '50%',
                    background: ed.online ? '#16a34a' : '#94a3b8',
                    boxShadow: ed.online ? '0 0 0 3px rgba(22,163,74,0.2)' : 'none',
                    marginInlineEnd: '6px',
                  }}
                />
                <strong>{ed.full_name}</strong>{' '}
                <span dir="ltr" style={{ color: 'var(--muted)' }}>
                  {ed.username}
                </span>
                {!ed.is_active && <span style={{ color: 'var(--red-text)', fontWeight: 700 }}> — موقوف</span>}
              </span>
              <span style={{ fontSize: '0.78rem', color: ed.online ? 'var(--green-text)' : 'var(--muted)', fontWeight: 700 }}>
                {ed.online ? '🟢 متصل الآن' : ed.last_seen_at ? `آخر ظهور ${timeAgo(ed.last_seen_at)}` : ed.last_login_at ? `آخر دخول ${timeAgo(ed.last_login_at)}` : 'لسه مادخلش'}
                {ed.online && ed.watching_now && ed.last_lesson_title ? ` • بيتفرج دلوقتي على: ${ed.last_lesson_title}` : ''}
              </span>
              <span style={{ fontSize: '0.78rem', color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Clock size={12} />
                {ed.lessons_opened ? `اتفرج ${formatDuration(ed.total_seconds)} • فتح ${ed.lessons_opened} درس` : 'مافتحش أي درس لسه'}
              </span>
              <label
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 700, cursor: busy ? 'default' : 'pointer', color: ed.can_organize ? 'var(--green-text)' : 'var(--muted)' }}
                title="نقل وترتيب (لفوق / لتحت) وتغيير اسم ومسح الفولدرات والدروس"
              >
                <input type="checkbox" checked={Boolean(ed.can_organize)} disabled={busy} onChange={() => toggleOrganize(ed)} />
                <FolderCog size={14} />
                صلاحية التنظيم (نقل • ترتيب • مسح)
              </label>
            </span>
            <span style={{ display: 'flex', gap: '4px' }}>
              <button type="button" className="btn btn-outline btn-sm" style={{ padding: '0.3rem 0.5rem' }} title="شاف إيه" onClick={() => toggleDetail(ed)}>
                {openId === ed.id ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                <span>شاف إيه</span>
              </button>
              <button type="button" className="btn btn-outline btn-sm" style={{ padding: '0.3rem 0.5rem' }} disabled={busy} title={ed.is_active ? 'إيقاف' : 'تفعيل'}
                onClick={() => update(ed, { is_active: !ed.is_active }, ed.is_active ? 'اتوقف الحساب' : 'اتفعّل الحساب')}>
                {ed.is_active ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <button type="button" className="btn btn-outline btn-sm" style={{ padding: '0.3rem 0.5rem' }} disabled={busy} title="تغيير كلمة المرور" onClick={() => resetPassword(ed)}>
                <KeyRound size={14} />
              </button>
              <button type="button" className="btn btn-danger btn-sm" style={{ padding: '0.3rem 0.5rem' }} disabled={busy} title="مسح" onClick={() => remove(ed)}>
                <Trash2 size={14} />
              </button>
            </span>
          </div>
          {openId === ed.id && (
            <div style={{ overflowX: 'auto', borderTop: '1px solid var(--border-warm)', background: 'var(--surface)' }}>
              <StudentDetail state={detail} emptyText="المساعد ده مافتحش أي درس لسه." />
            </div>
          )}
        </div>
      ))}

      <form onSubmit={create} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
        <input className="input" placeholder="اسم المساعد" value={form.full_name} onChange={set('full_name')} required />
        <input className="input" dir="ltr" placeholder="username" value={form.username} onChange={set('username')} required />
        <input className="input" dir="ltr" placeholder="رقم الموبايل (اختياري)" value={form.phone} onChange={set('phone')} />
        <input className="input" type="text" placeholder="كلمة المرور" value={form.password} onChange={set('password')} required autoComplete="new-password" />
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy} style={{ gridColumn: '1 / -1' }}>
          <UserPlus size={16} />
          <span>إضافة مساعد</span>
        </button>
      </form>
    </div>
  );
}
