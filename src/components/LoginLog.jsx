import React, { useEffect, useState } from 'react';
import { ShieldAlert, LogIn, RefreshCw, MapPin, Smartphone } from 'lucide-react';
import { apiRequest } from '../lib/api';

const REASONS = {
  wrong_password: 'كلمة سر غلط',
  no_user: 'اسم مستخدم مش موجود',
  pending: 'قيد المراجعة',
  rejected: 'حساب مرفوض',
  inactive: 'حساب موقوف',
};

function when(value) {
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${String(value).replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ar-EG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function place(e) {
  let country = e.country;
  try {
    country = e.country ? new Intl.DisplayNames(['ar'], { type: 'region' }).of(e.country) : '';
  } catch {
    // keep the code
  }
  return [e.city, country].filter(Boolean).join('، ') || 'غير معروف';
}

// Who logged in, when, from where and on which device — plus suspicious-activity flags.
export default function LoginLog() {
  const [events, setEvents] = useState(null);
  const [flagged, setFlagged] = useState(false);
  const [setupNeeded, setSetupNeeded] = useState(false);

  const load = async (onlyFlagged = flagged) => {
    setEvents(null);
    try {
      const data = await apiRequest(`/api/admin/login-events?limit=60${onlyFlagged ? '&flagged=1' : ''}`);
      setEvents(data.events || []);
      setSetupNeeded(Boolean(data.setupNeeded));
    } catch {
      setEvents([]);
    }
  };

  useEffect(() => {
    load(flagged);
  }, [flagged]); // eslint-disable-line react-hooks/exhaustive-deps

  const chip = (on) => ({
    fontSize: '0.8rem',
    fontWeight: 700,
    padding: '5px 12px',
    borderRadius: '999px',
    cursor: 'pointer',
    border: `1px solid ${on ? '#c4963a' : 'var(--border-warm)'}`,
    background: on ? 'var(--gold-tint)' : 'var(--surface)',
    color: on ? 'var(--gold-text)' : 'var(--muted)',
  });

  return (
    <div className="classic-card" style={{ padding: '1.15rem', marginTop: '1.1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '0.8rem' }}>
        <h3 className="font-classic" style={{ margin: 0, fontSize: '1.25rem', color: 'var(--navy-deep)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <LogIn size={19} /> سجل الدخول
        </h3>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button type="button" style={chip(!flagged)} onClick={() => setFlagged(false)}>
            الكل
          </button>
          <button type="button" style={chip(flagged)} onClick={() => setFlagged(true)}>
            🚨 المشبوه بس
          </button>
          <button type="button" style={chip(false)} onClick={() => load()} title="تحديث">
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {setupNeeded && (
        <p style={{ margin: '0 0 0.6rem', fontSize: '0.85rem', color: 'var(--amber-text)' }}>
          سجل الدخول مش مفعّل لسه — شغّل ملف <code>supabase/schema.sql</code> في Supabase SQL Editor.
        </p>
      )}

      {events === null ? (
        <p style={{ color: 'var(--muted)', fontSize: '0.88rem' }}>جاري التحميل...</p>
      ) : events.length === 0 ? (
        <p style={{ color: 'var(--muted)', fontSize: '0.88rem' }}>{flagged ? 'مفيش أي حاجة مشبوهة 👌' : 'لسه مفيش تسجيلات دخول.'}</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '520px', overflowY: 'auto' }}>
          {events.map((e) => (
            <div
              key={e.id}
              style={{
                padding: '0.55rem 0.75rem',
                borderRadius: '12px',
                fontSize: '0.84rem',
                background: e.flag ? 'var(--tint-red)' : 'var(--bg-ivory)',
                border: `1px solid ${e.flag ? 'var(--tint-red-border)' : 'transparent'}`,
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 12px' }}>
                <span>{e.success ? '✅' : '❌'}</span>
                <strong style={{ color: 'var(--navy-deep)' }}>{e.full_name || e.username}</strong>
                <span style={{ color: 'var(--muted)' }} dir="ltr">
                  {e.username}
                </span>
                {e.role === 'admin' && <span style={{ color: 'var(--gold-text)', fontWeight: 700 }}>أدمن</span>}
                {e.role === 'editor' && <span style={{ color: 'var(--blue-text)', fontWeight: 700 }}>مساعد</span>}
                {!e.success && <span style={{ color: 'var(--red-text)', fontWeight: 700 }}>{REASONS[e.reason] || e.reason}</span>}
                <span style={{ color: 'var(--muted)', marginInlineStart: 'auto' }}>{when(e.created_at)}</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', color: 'var(--muted)', marginTop: '3px', fontSize: '0.8rem' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <MapPin size={13} /> {place(e)}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Smartphone size={13} /> {e.device || '—'}
                </span>
                <span dir="ltr">{e.ip}</span>
              </div>
              {e.flag && (
                <div style={{ marginTop: '4px', color: 'var(--red-text)', fontWeight: 700, fontSize: '0.8rem', display: 'flex', gap: '5px' }}>
                  <ShieldAlert size={14} style={{ flexShrink: 0, marginTop: '2px' }} /> {e.flag}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
