import React, { useState } from 'react';
import { Lock, User, KeyRound, Eye, EyeOff, ArrowLeft, Info, UserPlus } from 'lucide-react';
import Modal from './Modal';
import { apiRequest } from '../lib/api';

export default function LoginModal({ open, onClose, onSuccess, onOpenRequest, onOpenSignup }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showDemo, setShowDemo] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setUsername('');
      setPassword('');
      onSuccess(data.user);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (u, p) => {
    setUsername(u);
    setPassword(p);
    setError('');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="تسجيل الدخول إلى زعبوله"
      subtitle="أدخل اسم المستخدم وكلمة المرور الخاصة بحسابك"
      maxWidth={460}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {error && (
          <div
            style={{
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#b91c1c',
              padding: '0.7rem 0.9rem',
              borderRadius: '12px',
              fontSize: '0.88rem',
              fontWeight: 600,
            }}
          >
            {error}
          </div>
        )}

        <div>
          <label className="field-label">اسم المستخدم أو الكود</label>
          <div style={{ position: 'relative' }}>
            <User
              size={17}
              style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }}
            />
            <input
              type="text"
              className="input"
              style={{ paddingRight: '2.4rem' }}
              placeholder="مثال: student1 أو admin"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              autoFocus
            />
          </div>
        </div>

        <div>
          <label className="field-label">كلمة المرور</label>
          <div style={{ position: 'relative' }}>
            <KeyRound
              size={17}
              style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }}
            />
            <input
              type={showPass ? 'text' : 'password'}
              className="input"
              style={{ paddingRight: '2.4rem', paddingLeft: '2.5rem' }}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              aria-label="إظهار أو إخفاء كلمة المرور"
              style={{
                position: 'absolute',
                left: '10px',
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--muted)',
              }}
            >
              {showPass ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
        </div>

        <button type="submit" disabled={loading} className="btn btn-primary" style={{ width: '100%', paddingBlock: '0.8rem' }}>
          <Lock size={17} />
          <span>{loading ? 'جاري التحقق...' : 'دخول آمن'}</span>
        </button>

        <div
          style={{
            marginTop: '0.25rem',
            padding: '0.85rem',
            borderRadius: '14px',
            background: 'var(--bg-ivory)',
            border: '1px solid var(--border-warm)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: '0.86rem', color: 'var(--muted)', fontWeight: 600 }}>ليس لديك حساب بعد؟</span>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSignup();
              }}
              className="btn btn-gold btn-sm"
            >
              <UserPlus size={15} />
              <span>إنشاء حساب</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenRequest();
              }}
              className="btn btn-outline btn-sm"
            >
              <span>اطلب من المعلم</span>
              <ArrowLeft size={15} />
            </button>
          </div>
        </div>

        {/* Collapsible Demo Credentials Helper — development only, never shipped in the production build */}
        {import.meta.env.DEV && (
        <div style={{ borderTop: '1px dashed var(--border-warm)', paddingTop: '0.75rem' }}>
          <button
            type="button"
            onClick={() => setShowDemo((v) => !v)}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--muted)',
              fontSize: '0.82rem',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: 0,
            }}
          >
            <Info size={14} />
            <span>{showDemo ? 'إخفاء بيانات التجربة السريعة' : 'عرض بيانات التجربة السريعة (للمعاينة)'}</span>
          </button>
          {showDemo && (
            <div style={{ display: 'flex', gap: '8px', marginTop: '0.6rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => fillDemo('admin', 'admin123')}>
                ملء حساب المعلم (admin)
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => fillDemo('student1', '123456')}>
                ملء حساب طالب (student1)
              </button>
            </div>
          )}
        </div>
        )}
      </form>
    </Modal>
  );
}
