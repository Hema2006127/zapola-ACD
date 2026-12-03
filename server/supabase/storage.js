import { assertOk } from './client.js';

// PDFs live in a PRIVATE bucket (streamed through the API after an access check).
// Course covers live in a PUBLIC bucket so they survive redeploys on hosts with ephemeral disks.
export async function ensureBuckets(supabase, { pdfBucket, coversBucket }) {
  const buckets = assertOk(await supabase.storage.listBuckets(), 'listBuckets');
  const names = new Set(buckets.map((b) => b.name));
  if (!names.has(pdfBucket)) {
    assertOk(await supabase.storage.createBucket(pdfBucket, { public: false }), `createBucket(${pdfBucket})`);
  }
  if (!names.has(coversBucket)) {
    assertOk(await supabase.storage.createBucket(coversBucket, { public: true }), `createBucket(${coversBucket})`);
  }
}

export function createStorageQueries({ supabase, bucket, coversBucket }) {
  return {
    async savePdfFile(buffer, originalName) {
      const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.pdf`;
      const { error } = await supabase.storage.from(bucket).upload(safeName, buffer, {
        contentType: 'application/pdf',
        upsert: false,
      });
      if (error) throw new Error(`[Supabase savePdfFile] ${error.message}`);
      return { filename: safeName, originalName, size: buffer.length };
    },

    async getPdfBuffer(filename) {
      const { data, error } = await supabase.storage.from(bucket).download(filename);
      if (error || !data) return null;
      return Buffer.from(await data.arrayBuffer());
    },

    // Direct browser → Storage upload (bypasses the serverless 4.5 MB body limit).
    async createPdfUploadUrl() {
      const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.pdf`;
      const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(filename);
      if (error) throw new Error(`[Supabase createPdfUploadUrl] ${error.message}`);
      return { filename, uploadUrl: data.signedUrl };
    },

    // Confirms an uploaded file really exists and returns its size / type.
    async getPdfFileInfo(filename) {
      const { data, error } = await supabase.storage.from(bucket).list('', { search: filename, limit: 5 });
      if (error) throw new Error(`[Supabase getPdfFileInfo] ${error.message}`);
      const file = (data || []).find((f) => f.name === filename);
      return file ? { size: Number(file.metadata?.size || 0), mimetype: file.metadata?.mimetype || '' } : null;
    },

    // Short-lived link handed only to users who passed the access check; the browser
    // downloads the PDF from Storage directly (no 4.5 MB response limit, no server bandwidth).
    async getPdfAccessUrl(filename) {
      const { data, error } = await supabase.storage.from(bucket).createSignedUrl(filename, 120);
      if (error) throw new Error(`[Supabase getPdfAccessUrl] ${error.message}`);
      return data.signedUrl;
    },

    async removePdfFiles(filenames) {
      const paths = filenames.filter(Boolean);
      if (paths.length > 0) await supabase.storage.from(bucket).remove(paths);
    },

    async saveCoverImage(buffer, filename, contentType) {
      const { error } = await supabase.storage.from(coversBucket).upload(filename, buffer, { contentType, upsert: false, cacheControl: '31536000' }) // unique names → cache for a year;
      if (error) throw new Error(`[Supabase saveCoverImage] ${error.message}`);
      return supabase.storage.from(coversBucket).getPublicUrl(filename).data.publicUrl;
    },
  };
}
