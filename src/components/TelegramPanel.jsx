import React, { useEffect, useState } from 'react';
import { Send, Link2, Trash2, RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../lib/api';

// Admin settings card: link the teacher's Telegram account to the control bot.
export default function TelegramPanel({ showToast }) {
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setInfo(await apiRequest('/api/admin/telegram'));
    } catch (err) {
      setInfo({ configured: false, chats: [], error: err.message });
    }
  };

  useEffect(() => {
    load();
  }, []);

  const link = async () => {
    setBusy(true);
    try {
      const data = await apiRequest('/api/admin/telegram/link', { method: 'POST' });
      window.open(data.url, '_blank', 'noopener');
      showToast('افتح تيليجرام واضغط "Start" — بعدها ارجع هنا واضغط تحديث');
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    try {
      await apiRequest('/api/admin/telegram/test', { method: 'POST' });
      showToast('اتبعتت رسالة تجربة على تيليجرام ✅');
    } catch (err) {
      showToast(err.message);
    }
  };

  const unlink = async (id) => {
    if (!window.confirm('فك ربط الحساب ده؟ مش هيوصله إشعارات ولا هيقدر يتحكم في المنصة.')) return;
    await apiRequest(`/api/admin/telegram/chats/${id}`, { method: 'DELETE' });
    load();
  };

  const card = { padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' };
  const title = (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: 'var(--navy-deep)', fontSize: '1.05rem' }}>
      <Send size={18} color="#229ED9" />
      <span>بوت تيليجرام</span>
    </div>
  );
  const muted = { margin: 0, fontSize: '0.84rem', color: 'var(--muted)', lineHeight: 1.75 };

  if (!info) {
    return (
      <div className="classic-card" style={card}>
        {title}
        <p style={muted}>جاري التحميل...</p>
      </div>
    );
  }

  if (!info.configured) {
    return (
      <div className="classic-card" style={card}>
        {title}
        <p style={muted}>
          تحكم في المنصة من تيليجرام: قبول ورفض الطلاب، إضافة فيديوهات وملفات PDF، معرفة مين دخل وإمتى ومنين، وتنبيه فوري لو فيه حركة مشبوهة.
        </p>
        <ol style={{ margin: 0, paddingRight: '1.1rem', fontSize: '0.83rem', color: 'var(--muted)', lineHeight: 1.9 }}>
          <li>
            افتح{' '}
            <a href="https://t.me/BotFather" target="_blank" rel="noreferrer" style={{ color: '#229ED9', fontWeight: 700 }}>
              @BotFather
            </a>{' '}
            على تيليجرام وابعتله <code>/newbot</code>، اختار اسم للبوت، وانسخ الـ Token اللي هيديهولك.
          </li>
          <li>
            في Vercel ← Settings ← Environment Variables أضف <code>TELEGRAM_BOT_TOKEN</code> = التوكن، وبعدين اعمل Redeploy.
          </li>
          <li>ارجع هنا واضغط "ربط حسابي على تيليجرام".</li>
        </ol>
      </div>
    );
  }

  return (
    <div className="classic-card" style={card}>
      {title}
      {info.error ? (
        <p style={{ ...muted, color: 'var(--red-text)', display: 'flex', gap: '6px' }}>
          <AlertTriangle size={16} /> {info.error}
        </p>
      ) : (
        <p style={muted}>
          البوت: <strong dir="ltr">@{info.bot?.username}</strong>
          {info.webhook?.url ? ' — شغّال ✅' : ' — لسه محتاج ربط'}
          {info.webhook?.lastError ? <span style={{ color: 'var(--red-text)' }}> (آخر خطأ: {info.webhook.lastError})</span> : null}
        </p>
      )}

      <div>
        <div className="field-label">الحسابات المربوطة</div>
        {info.chats.length === 0 ? (
          <p style={muted}>مفيش حساب مربوط لسه.</p>
        ) : (
          info.chats.map((c) => (
            <div
              key={c.id}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '0.45rem 0.6rem', borderRadius: '10px', background: 'var(--bg-ivory)', marginBottom: '6px', fontSize: '0.86rem' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--ink)' }}>
                <CheckCircle2 size={15} color="#16a34a" />
                {c.name}
                {c.username ? <span style={{ color: 'var(--muted)' }} dir="ltr">@{c.username}</span> : null}
              </span>
              {!c.fromEnv && (
                <button type="button" className="btn btn-danger btn-sm" onClick={() => unlink(c.id)} title="فك الربط" style={{ padding: '0.3rem 0.5rem' }}>
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={link} disabled={busy}>
          <Link2 size={15} />
          <span>{info.chats.length ? 'ربط حساب تاني' : 'ربط حسابي على تيليجرام'}</span>
        </button>
        {info.chats.length > 0 && (
          <button type="button" className="btn btn-outline btn-sm" onClick={test}>
            <Send size={15} />
            <span>رسالة تجربة</span>
          </button>
        )}
        <button type="button" className="btn btn-outline btn-sm" onClick={load}>
          <RefreshCw size={15} />
          <span>تحديث</span>
        </button>
      </div>
      <p style={{ ...muted, fontSize: '0.78rem' }}>
        اللينك صالح لمدة ربع ساعة ولمرة واحدة. أي حد مربوط يقدر يتحكم في المنصة بالكامل — اربط حساباتك انت بس.
      </p>
    </div>
  );
}
