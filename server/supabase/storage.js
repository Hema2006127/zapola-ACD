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

    async removePdfFiles(filenames) {
      const paths = filenames.filter(Boolean);
      if (paths.length > 0) await supabase.storage.from(bucket).remove(paths);
    },

    async saveCoverImage(buffer, filename, contentType) {
      const { error } = await supabase.storage.from(coversBucket).upload(filename, buffer, { contentType, upsert: false });
      if (error) throw new Error(`[Supabase saveCoverImage] ${error.message}`);
      return supabase.storage.from(coversBucket).getPublicUrl(filename).data.publicUrl;
    },
  };
}
