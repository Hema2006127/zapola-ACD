// Supabase data store — assembled from one module per domain:
//   settings.js  users.js  courses.js  lessons.js  students.js  requests.js  stats.js  analytics.js  accessRequests.js  storage.js  seed.js
import { createSupabaseClient } from './client.js';
import { createSettingsQueries } from './settings.js';
import { createUserQueries } from './users.js';
import { createCourseQueries } from './courses.js';
import { createLessonQueries } from './lessons.js';
import { createStudentQueries } from './students.js';
import { createRequestQueries } from './requests.js';
import { createStatsQueries } from './stats.js';
import { createAnalyticsQueries } from './analytics.js';
import { createAccessRequestQueries } from './accessRequests.js';
import { createSecurityQueries } from './security.js';
import { createStorageQueries, ensureBuckets } from './storage.js';
import { ensureSeedData } from './seed.js';

export async function createSupabaseStore() {
  const supabase = createSupabaseClient();
  const bucket = process.env.SUPABASE_PDF_BUCKET || 'course-pdfs';
  const coversBucket = process.env.SUPABASE_COVERS_BUCKET || 'course-covers';

  await ensureBuckets(supabase, { pdfBucket: bucket, coversBucket });

  const settings = createSettingsQueries({ supabase });
  const storage = createStorageQueries({ supabase, bucket, coversBucket });
  const ctx = { supabase, bucket, storage };

  await ensureSeedData({ supabase, bucket, settings });

  return {
    provider: 'supabase',
    ...settings,
    ...storage,
    ...createUserQueries(ctx),
    ...createCourseQueries(ctx),
    ...createLessonQueries(ctx),
    ...createStudentQueries(ctx),
    ...createRequestQueries(ctx),
    ...createStatsQueries(ctx),
    ...createAnalyticsQueries(ctx),
    ...createAccessRequestQueries(ctx),
    ...createSecurityQueries(ctx),
  };
}
