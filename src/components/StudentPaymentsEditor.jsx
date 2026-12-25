import React from 'react';
import { Wallet, CheckCircle2, XCircle } from 'lucide-react';
import { formatMoney } from '../lib/payments';

// Student form: for every course the student has (whole course or some folders) — paid or not + amount.
export default function StudentPaymentsEditor({ courses, courseIds, value, onChange }) {
  const list = courses.filter((c) => courseIds.includes(Number(c.id)));
  if (list.length === 0) return null;

  const byCourse = new Map((value || []).map((p) => [Number(p.course_id), p]));
  const update = (cid, changes) => {
    const current = byCourse.get(cid) || { course_id: cid, paid: false, amount: '' };
    const next = new Map(byCourse);
    next.set(cid, { ...current, ...changes });
    onChange([...next.values()]);
  };
  const total = list.reduce((sum, c) => {
    const p = byCourse.get(Number(c.id));
    return sum + (p?.paid ? Number(String(p.amount).replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x0660)) || 0 : 0);
  }, 0);

  return (
    <div>
      <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <Wallet size={15} color="#c4963a" />
        <span>الدفع</span>
      </label>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {list.map((c) => {
          const cid = Number(c.id);
          const p = byCourse.get(cid) || { paid: false, amount: '' };
          return (
            <div
              key={cid}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
                padding: '0.45rem 0.65rem',
                borderRadius: '10px',
                border: `1px solid ${p.paid ? 'var(--tint-green-border)' : 'var(--border-warm)'}`,
                background: p.paid ? 'var(--tint-green)' : 'transparent',
                fontSize: '0.88rem',
              }}
            >
              <span style={{ flex: '1 1 120px', fontWeight: 700, color: 'var(--navy-deep)' }}>{c.title}</span>
              <span style={{ display: 'inline-flex', borderRadius: '9px', overflow: 'hidden', border: '1px solid var(--border-warm)' }}>
                <button
                  type="button"
                  onClick={() => update(cid, { paid: true })}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '0.3rem 0.6rem',
                    border: 'none',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    background: p.paid ? '#16a34a' : 'transparent',
                    color: p.paid ? '#fff' : 'var(--muted)',
                  }}
                >
                  <CheckCircle2 size={14} /> دفع
                </button>
                <button
                  type="button"
                  onClick={() => update(cid, { paid: false })}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '0.3rem 0.6rem',
                    border: 'none',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    background: !p.paid ? '#b4232a' : 'transparent',
                    color: !p.paid ? '#fff' : 'var(--muted)',
                  }}
                >
                  <XCircle size={14} /> لسه
                </button>
              </span>
              {p.paid && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <input
                    className="input"
                    inputMode="decimal"
                    placeholder="المبلغ"
                    value={p.amount ?? ''}
                    onChange={(e) => update(cid, { amount: e.target.value })}
                    style={{ width: '100px', padding: '0.3rem 0.5rem', fontSize: '0.86rem' }}
                    aria-label={`المبلغ المدفوع في ${c.title}`}
                  />
                  <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>ج.م</span>
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: '6px', fontSize: '0.86rem', fontWeight: 800, color: 'var(--green-text)' }}>الإجمالي: {formatMoney(total)}</div>
    </div>
  );
}
