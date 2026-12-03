import React, { useEffect, useState } from 'react';
import { User, AtSign, Phone, KeyRound, Eye, EyeOff, UserPlus, CheckCircle2, ArrowLeft } from 'lucide-react';
import Modal from './Modal';
import { apiRequest } from '../lib/api';

const MIN_PASSWORD_LENGTH = 6;
const EMPTY_FORM = { full_name: '', username: '', phone: '', password: '', confirm: '' };

// Student self-signup. The account is created as "pending" — the teacher accepts or rejects it
// from the admin panel, and only then can the student log in.
export default function SignupModal({ open, onClose, onOpenLogin, courses = [] }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [courseIds, setCourseIds] = useState([]);
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [doneMessage, setDoneMessage] = useState('');

  useEffect(() => {
    if (open) {
      setError('');
      setDoneMessage('');
    }
  }, [open]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: key === 'username' ? e.target.value.replace(/\s+/g, '') : e.target.value }));

  const toggleCourse = (id) => setCourseIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^[A-Za-z0-9_.-]{3,30}$/.test(form.username)) {
      setError('اسم المستخدم من 3 إلى 30 حرف إنجليزي أو أرقام (بدون مسافات)');
      return;
    }
    if (form.password.length < MIN_PASSWORD_LENGTH) {
      setError(`كلمة المرور يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل`);
      return;
    }
    if (form.password !== form.confirm) {
      setError('كلمتا المرور غير متطابقتين');
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          full_name: form.full_name,
          username: form.username,
          phone: form.phone,
          password: form.password,
          course_ids: courseIds,
        }),
      });
      setDoneMessage(data.message || 'تم استلام طلبك ✨ زعبلوي هيقبل حسابك في أقرب وقت');
      setForm(EMPTY_FORM);
      setCourseIds([]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (doneMessage) {
    return (
      <Modal open={open} onClose={onClose} title="تم إنشاء حسابك" maxWidth={460}>
        <div style={{ textAlign: 'center', padding: '0.5rem 0 0.25rem' }}>
          <CheckCircle2 size={56} color="#16a34a" style={{ marginBottom: '0.75rem' }} />
          <h3 className="font-classic" style={{ margin: '0 0 0.5rem', color: 'var(--navy-deep)', fontSize: '1.35rem' }}>
            {doneMessage}
          </h3>
          <p style={{ color: 'var(--muted)', fontSize: '0.92rem', margin: '0 0 1.25rem', lineHeight: 1.8 }}>
            أول ما المعلم يوافق على حسابك تقدر تسجّل دخول باسم المستخدم وكلمة المرور اللي اخترتهم.
          </p>
          <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={onClose}>
            تمام
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={onClose} title="إنشاء حساب طالب جديد" subtitle="سجّل بياناتك والمعلم هيوافق على حسابك" maxWidth={480}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        {error && (
          <div
            style={{
              background: 'var(--tint-red)',
              border: '1px solid var(--tint-red-border)',
              color: 'var(--red-text)',
              padding: '0.7rem 0.9rem',
              borderRadius: '12px',
              fontSize: '0.88rem',
              fontWeight: 600,
            }}
          >
            {error}
          </div>
        )}

        <Field label="الاسم بالكامل" icon={<User size={17} />}>
          <input type="text" className="input" style={iconPad} value={form.full_name} onChange={set('full_name')} required autoFocus maxLength={120} />
        </Field>

        <Field label="اسم المستخدم (بالإنجليزي)" icon={<AtSign size={17} />}>
          <input
            type="text"
            className="input"
            style={iconPad}
            dir="ltr"
            placeholder="ahmed2006"
            value={form.username}
            onChange={set('username')}
            required
            maxLength={30}
            autoComplete="username"
          />
        </Field>

        <Field label="رقم الموبايل" icon={<Phone size={17} />}>
          <input type="tel" className="input" style={iconPad} dir="ltr" placeholder="01xxxxxxxxx" value={form.phone} onChange={set('phone')} required maxLength={20} />
        </Field>

        <Field label="كلمة المرور" icon={<KeyRound size={17} />}>
          <input
            type={showPass ? 'text' : 'password'}
            className="input"
            style={{ ...iconPad, paddingLeft: '2.5rem' }}
            value={form.password}
            onChange={set('password')}
            required
            autoComplete="new-password"
          />
          <button
            type="button"
            onClick={() => setShowPass((v) => !v)}
            aria-label="إظهار أو إخفاء كلمة المرور"
            style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)' }}
          >
            {showPass ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </Field>

        <Field label="تأكيد كلمة المرور" icon={<KeyRound size={17} />}>
          <input
            type={showPass ? 'text' : 'password'}
            className="input"
            style={iconPad}
            value={form.confirm}
            onChange={set('confirm')}
            required
            autoComplete="new-password"
          />
        </Field>

        {courses.length > 0 && (
          <div>
            <label className="field-label">الكورسات اللي عايز تشترك فيها (اختياري)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {courses.map((c) => {
                const on = courseIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleCourse(c.id)}
                    style={{
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      padding: '5px 11px',
                      borderRadius: '999px',
                      cursor: 'pointer',
                      border: `1px solid ${on ? '#c4963a' : 'var(--border-warm)'}`,
                      background: on ? 'var(--gold-tint)' : 'var(--surface)',
                      color: on ? 'var(--gold-text)' : 'var(--muted)',
                    }}
                  >
                    {c.title}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <button type="submit" disabled={loading} className="btn btn-gold" style={{ width: '100%', paddingBlock: '0.8rem' }}>
          <UserPlus size={17} />
          <span>{loading ? 'جاري الإرسال...' : 'إنشاء الحساب'}</span>
        </button>

        <div style={{ textAlign: 'center', fontSize: '0.86rem', color: 'var(--muted)' }}>
          عندك حساب بالفعل؟{' '}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenLogin();
            }}
            style={{ background: 'none', border: 'none', color: 'var(--navy-deep)', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
          >
            <span>تسجيل الدخول</span>
            <ArrowLeft size={14} />
          </button>
        </div>
      </form>
    </Modal>
  );
}

const iconPad = { paddingRight: '2.4rem' };

function Field({ label, icon, children }) {
  return (
    <div>
      <label className="field-label">{label}</label>
      <div style={{ position: 'relative' }}>
        <span style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)', display: 'flex' }}>{icon}</span>
        {children}
      </div>
    </div>
  );
}
