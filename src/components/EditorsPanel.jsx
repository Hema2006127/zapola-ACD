import React, { useEffect, useState } from 'react';
import { UserCog, UserPlus, Trash2, KeyRound, Pause, Play } from 'lucide-react';
import { apiRequest } from '../lib/api';

const EMPTY = { full_name: '', username: '', phone: '', password: '' };

// Admin settings card: assistant accounts that can only add videos / files to courses.
export default function EditorsPanel({ showToast }) {
  const [editors, setEditors] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setEditors((await apiRequest('/api/admin/editors')).editors || []);
    } catch (err) {
      showToast(err.message);
    }
  };

  useEffect(() => {
    load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
        المساعد يقدر يفتح كل الكورسات ويضيف فيديوهات ولينكات درايف وملفات PDF وفولدرات بس. مايقدرش يمسح أو يعدّل، ولا يشوف الطلاب أو الإعدادات.
      </p>

      {editors.map((ed) => (
        <div
          key={ed.id}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', padding: '0.5rem 0.65rem', borderRadius: '10px', background: 'var(--bg-ivory)', fontSize: '0.86rem' }}
        >
          <span style={{ color: 'var(--ink)' }}>
            <strong>{ed.full_name}</strong>{' '}
            <span dir="ltr" style={{ color: 'var(--muted)' }}>
              {ed.username}
            </span>
            {!ed.is_active && <span style={{ color: 'var(--red-text)', fontWeight: 700 }}> — موقوف</span>}
          </span>
          <span style={{ display: 'flex', gap: '4px' }}>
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
