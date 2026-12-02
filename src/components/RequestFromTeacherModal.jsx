import React, { useEffect, useState } from 'react';
import { MessageCircle, Phone, Send, CheckCircle2, Sparkles } from 'lucide-react';
import Modal from './Modal';
import { apiRequest } from '../lib/api';

export default function RequestFromTeacherModal({ open, onClose, courses = [], selectedCourseId = '', publicConfig = {} }) {
  const [studentName, setStudentName] = useState('');
  const [phone, setPhone] = useState('');
  const [courseId, setCourseId] = useState(selectedCourseId || '');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setCourseId(selectedCourseId ? String(selectedCourseId) : '');
      setSubmitted(false);
      setError('');
    }
  }, [open, selectedCourseId]);

  const selectedCourse = courses.find((c) => String(c.id) === String(courseId));
  const whatsappClean = String(publicConfig.teacher_whatsapp || '').replace(/[^0-9]/g, '');
  const whatsappText = encodeURIComponent(
    `السلام عليكم، أرغب في طلب الاشتراك في منصة زعبوله${selectedCourse ? ` (كورس: ${selectedCourse.title})` : ''}. اسمي: ${
      studentName || 'طالب جديد'
    }`
  );
  const whatsappUrl = whatsappClean ? `https://wa.me/${whatsappClean}?text=${whatsappText}` : null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiRequest('/api/requests', {
        method: 'POST',
        body: JSON.stringify({
          student_name: studentName,
          phone,
          course_id: courseId ? Number(courseId) : null,
          message,
        }),
      });
      setSubmitted(true);
      setStudentName('');
      setPhone('');
      setMessage('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="اطلب من المعلم"
      subtitle="إنشاء الحسابات وتفعيل الكورسات يتم حصرياً عبر المعلم لحماية المحتوى"
      maxWidth={540}
    >
      {submitted ? (
        <div style={{ textAlign: 'center', padding: '1rem 0.5rem' }}>
          <div
            style={{
              width: '64px',
              height: '64px',
              margin: '0 auto 1rem',
              borderRadius: '50%',
              background: '#ecfdf5',
              color: '#15803d',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '1px solid #bbf7d0',
            }}
          >
            <CheckCircle2 size={32} />
          </div>
          <h4 className="font-classic" style={{ margin: '0 0 0.4rem', fontSize: '1.4rem', color: 'var(--navy-deep)' }}>
            تم إرسال طلبك إلى المعلم بنجاح
          </h4>
          <p style={{ margin: '0 0 1.25rem', color: 'var(--muted)', fontSize: '0.92rem' }}>
            سيقوم {publicConfig.teacher_name || 'المعلم'} بمراجعة طلبك وإرسال اسم المستخدم وكلمة المرور الخاصة بك قريباً.
          </p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
            {whatsappUrl && (
              <a href={whatsappUrl} target="_blank" rel="noreferrer" className="btn btn-emerald">
                <MessageCircle size={18} />
                <span>تواصل سريع عبر واتساب</span>
              </a>
            )}
            <button type="button" className="btn btn-outline" onClick={onClose}>
              إغلاق
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Prominent "اطلب من المعلم" Banner */}
          <div
            style={{
              background: 'linear-gradient(135deg, #122338 0%, #1d3552 100%)',
              color: '#fff',
              padding: '1rem 1.15rem',
              borderRadius: '16px',
              border: '1px solid rgba(196, 150, 58, 0.45)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#e7cf96', fontWeight: 700, fontSize: '0.92rem' }}>
              <Sparkles size={16} />
              <span>اطلب من المعلم تفعيل حسابك</span>
            </div>
            <p style={{ margin: '0.35rem 0 0.85rem', fontSize: '0.86rem', color: 'rgba(255,255,255,0.86)' }}>
              {publicConfig.request_banner_text ||
                'الاشتراك متاح حصرياً عبر المعلم لحماية المحتوى التعليمي ومنحك بيانات الدخول الخاصة بك.'}
            </p>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {whatsappUrl && (
                <a href={whatsappUrl} target="_blank" rel="noreferrer" className="btn btn-gold btn-sm">
                  <MessageCircle size={16} />
                  <span>اطلب عبر واتساب المعلم</span>
                </a>
              )}
              {publicConfig.teacher_phone && (
                <a
                  href={`tel:${publicConfig.teacher_phone}`}
                  className="btn btn-sm"
                  style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)' }}
                >
                  <Phone size={15} />
                  <span>{publicConfig.teacher_phone}</span>
                </a>
              )}
            </div>
          </div>

          <div className="classic-divider" style={{ fontSize: '0.82rem', fontWeight: 700 }}>
            أو أرسل طلبك من هنا مباشرة
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {error && (
              <div style={{ background: '#fef2f2', color: '#b91c1c', padding: '0.65rem 0.9rem', borderRadius: '10px', fontSize: '0.86rem' }}>
                {error}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem' }}>
              <div>
                <label className="field-label">اسم الطالب بالكامل</label>
                <input
                  type="text"
                  className="input"
                  placeholder="الاسم الثلاثي"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="field-label">رقم الهاتف / الواتساب</label>
                <input
                  type="tel"
                  className="input"
                  placeholder="010xxxxxxxx"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label className="field-label">الكورس المطلوب</label>
              <select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                <option value="">-- اختر الكورس (أو اشتراك عام) --</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label">ملاحظة للمعلم (اختياري)</label>
              <textarea
                className="input"
                rows={2}
                placeholder="مثال: الصف الدراسي أو وقت التواصل المناسب..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>

            <button type="submit" disabled={loading} className="btn btn-primary" style={{ width: '100%' }}>
              <Send size={16} />
              <span>{loading ? 'جاري إرسال الطلب...' : 'إرسال طلب الاشتراك للمعلم'}</span>
            </button>
          </form>
        </div>
      )}
    </Modal>
  );
}
