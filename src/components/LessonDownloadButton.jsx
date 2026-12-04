import React, { useState } from 'react';
import { Download, Hourglass, Loader2 } from 'lucide-react';
import { apiRequest } from '../lib/api';

// "تنزيل" for a lesson that has a download link. Students need the teacher's permission once
// (one click sends the request); after approval they can download in every course they have access to.
// remembers a request made on one lesson while the student moves to the next ones
const knownStatus = new Map();

export default function LessonDownloadButton({ lesson, user }) {
  const [status, setStatusState] = useState(
    user?.role === 'student' ? knownStatus.get(user.id) || user.download_status || 'none' : 'approved'
  );
  const setStatus = (s) => {
    if (user) knownStatus.set(user.id, s);
    setStatusState(s);
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!lesson?.downloadable || !user) return null;

  const download = async () => {
    setBusy(true);
    setError('');
    try {
      const { url } = await apiRequest(`/api/lessons/${lesson.id}/download`);
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      setError(err.message);
      if (/إذن/.test(err.message)) setStatus('none');
    } finally {
      setBusy(false);
    }
  };

  const request = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await apiRequest('/api/my/download-request', { method: 'POST' });
      setStatus(data.status);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  let button;
  if (status === 'approved') {
    button = (
      <button type="button" className="btn btn-gold btn-sm" onClick={download} disabled={busy}>
        {busy ? <Loader2 size={16} className="spin-icon" /> : <Download size={16} />}
        <span>تنزيل</span>
      </button>
    );
  } else if (status === 'pending') {
    button = (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 700, color: 'var(--amber-text)', background: 'var(--tint-amber)', border: '1px solid var(--tint-amber-border)', padding: '0.35rem 0.75rem', borderRadius: '999px' }}>
        <Hourglass size={14} />
        طلب التنزيل قيد المراجعة
      </span>
    );
  } else {
    button = (
      <button type="button" className="btn btn-outline btn-sm" onClick={request} disabled={busy} title="المعلم هيوافق على طلبك">
        {busy ? <Loader2 size={16} className="spin-icon" /> : <Download size={16} />}
        <span>{status === 'rejected' ? 'اطلب إذن التنزيل تاني' : 'اطلب إذن التنزيل'}</span>
      </button>
    );
  }

  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
      {button}
      {error && <span style={{ fontSize: '0.75rem', color: 'var(--red-text)' }}>{error}</span>}
    </span>
  );
}
