import { apiRequest } from './api';

// Uploads one PDF and creates its lesson. Used by the admin panel and the assistant page.
// Supabase: straight to Storage with a one-time signed link (Vercel caps requests at 4.5 MB).
// Local mode: classic multipart upload.
export async function uploadPdfLesson({ courseId, sectionId, file, title, description = '' }) {
  const target = await apiRequest(`/api/admin/courses/${courseId}/pdfs/upload-url`, { method: 'POST' });
  if (target.direct) {
    const put = await fetch(target.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: file,
    });
    if (!put.ok) throw new Error('فشل رفع الملف إلى التخزين — حاول مرة أخرى');
    await apiRequest(`/api/admin/courses/${courseId}/pdfs/register`, {
      method: 'POST',
      body: JSON.stringify({
        title,
        description,
        filename: target.filename,
        original_name: file.name,
        section_id: sectionId || null,
      }),
    });
  } else {
    const fd = new FormData();
    fd.append('title', title);
    fd.append('description', description);
    fd.append('section_id', sectionId || '');
    fd.append('file', file);
    await apiRequest(`/api/admin/courses/${courseId}/pdfs`, { method: 'POST', body: fd });
  }
}

// "co ch5 - summary.pdf" → "co ch5 - summary"
export function pdfTitleFromName(name) {
  return (
    String(name || '')
      .replace(/\.pdf$/i, '')
      .replace(/[_]+/g, ' ')
      .trim()
      .slice(0, 160) || 'ملف PDF'
  );
}

// natural order: "ch2" before "ch10"
export const sortFilesNaturally = (files) => [...(files || [])].sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
