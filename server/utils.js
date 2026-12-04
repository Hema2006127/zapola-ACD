export function extractYouTubeId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) return id;
    }

    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const vParam = url.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;

      const parts = url.pathname.split('/').filter(Boolean);
      const markers = ['embed', 'shorts', 'live', 'v'];
      for (let i = 0; i < parts.length - 1; i++) {
        if (markers.includes(parts[i]) && /^[a-zA-Z0-9_-]{11}$/.test(parts[i + 1])) {
          return parts[i + 1];
        }
      }
    }
  } catch {
    // fallback regex below
  }

  const match = trimmed.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : null;
}

const GOOGLE_ID = /^[a-zA-Z0-9_-]{10,}$/;
const DOCS_TYPES = ['document', 'spreadsheets', 'presentation', 'forms'];

/**
 * Turns any Google Drive / Docs share link into an embeddable preview URL.
 * Supported:
 *   drive.google.com/file/d/ID/view        → file preview (video, PDF, image, Office files…)
 *   drive.google.com/open?id=ID, /uc?id=ID → file preview
 *   drive.google.com/drive/folders/ID      → embedded folder view
 *   docs.google.com/{document|spreadsheets|presentation}/d/ID/… → read-only preview
 *   docs.google.com/forms/d/ID/…           → embedded form
 * Returns { embedUrl, kind: 'file' | 'folder' | 'doc' } or null when the link isn't a Google Drive link.
 */
export function parseGoogleDriveUrl(input) {
  if (!input || typeof input !== 'string') return null;
  let url;
  try {
    const trimmed = input.trim();
    url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'drive.google.com') {
    const dIdx = parts.indexOf('d');
    // /file/d/ID/… or /file/u/0/d/ID/… (multi-account links)
    if (parts[0] === 'file' && dIdx !== -1 && GOOGLE_ID.test(parts[dIdx + 1] || '')) {
      return { embedUrl: `https://drive.google.com/file/d/${parts[dIdx + 1]}/preview`, kind: 'file' };
    }
    const folderIdx = parts.indexOf('folders');
    if (folderIdx !== -1 && GOOGLE_ID.test(parts[folderIdx + 1] || '')) {
      return { embedUrl: `https://drive.google.com/embeddedfolderview?id=${parts[folderIdx + 1]}#grid`, kind: 'folder' };
    }
    const idParam = url.searchParams.get('id');
    if (idParam && GOOGLE_ID.test(idParam)) {
      return { embedUrl: `https://drive.google.com/file/d/${idParam}/preview`, kind: 'file' };
    }
    return null;
  }

  if (host === 'docs.google.com') {
    const type = parts[0];
    const dIdx = parts.indexOf('d');
    // Forms share links look like /forms/d/e/<long id>/viewform
    const id = parts[dIdx + 1] === 'e' ? parts[dIdx + 2] : parts[dIdx + 1];
    if (!DOCS_TYPES.includes(type) || dIdx === -1 || !GOOGLE_ID.test(id || '')) return null;
    if (type === 'forms') {
      const prefix = parts[dIdx + 1] === 'e' ? 'd/e' : 'd';
      return { embedUrl: `https://docs.google.com/forms/${prefix}/${id}/viewform?embedded=true`, kind: 'doc' };
    }
    return { embedUrl: `https://docs.google.com/${type}/d/${id}/preview`, kind: 'doc' };
  }

  return null;
}

export function sanitizeText(value, maxLen = 500) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function createSamplePdfBuffer(titleText, subtitleText) {
  const streamContent = [
    'BT',
    '/F1 20 Tf',
    '72 740 Td',
    `(Zabola Academy - Protected Study Sheet) Tj`,
    '/F1 13 Tf',
    '0 -32 Td',
    `(${titleText}) Tj`,
    '/F1 11 Tf',
    '0 -24 Td',
    `(${subtitleText}) Tj`,
    '0 -36 Td',
    '(1. Key Concepts & Summary Notes:) Tj',
    '0 -20 Td',
    '(   - All lessons are protected with dynamic student watermark.) Tj',
    '0 -18 Td',
    '(   - Direct PDF download is disabled for content security.) Tj',
    '0 -18 Td',
    '(   - Review the video lecture alongside this summary sheet.) Tj',
    '0 -32 Td',
    '(2. Practice Questions:) Tj',
    '0 -20 Td',
    '(   Q1: Explain the primary principle covered in Lesson 1.) Tj',
    '0 -18 Td',
    '(   Q2: Apply the formula to the guided example from the video.) Tj',
    '0 -18 Td',
    '(   Q3: Write down your key takeaways for teacher discussion.) Tj',
    'ET',
  ].join('\n');

  const objects = [];
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  objects.push(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n'
  );
  objects.push(
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`
  );
  objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

/**
 * A lesson's optional "download link" (shown only to students the teacher allowed to download).
 * Google Drive file links become direct-download links; any other http(s) link is kept as is.
 * Returns '' for an empty input and null for an invalid one.
 */
export function normalizeDownloadUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  const drive = driveFileDownloadUrl(raw);
  if (drive) return drive;
  try {
    const url = new URL(raw);
    return ['http:', 'https:'].includes(url.protocol) ? url.toString().slice(0, 800) : null;
  } catch {
    return null;
  }
}

// Any Google Drive *file* link (share or preview) → direct download link; null for folders / Docs / other sites
export function driveFileDownloadUrl(input) {
  const parsed = parseGoogleDriveUrl(input);
  if (!parsed || parsed.kind !== 'file') return null;
  const id = parsed.embedUrl.match(/\/file\/d\/([^/]+)\//)?.[1];
  return id ? `https://drive.google.com/uc?export=download&id=${id}` : null;
}

// Can this lesson be downloaded (by a student the teacher allowed)? A link set by the teacher,
// or a Google Drive file. PDFs have their own download button in the viewer.
export function lessonDownloadable(lesson) {
  if (lesson.download_url) return true;
  return lesson.type === 'drive' && /\/file\/d\//.test(lesson.drive_url || '');
}
