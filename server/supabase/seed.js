import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { ENGINEERING_COURSES } from '../catalog.js';
import { CATALOG_SEEDED_KEY, initialAdminPassword, shouldSeedDemoData } from '../config.js';
import { createSamplePdfBuffer } from '../utils.js';

// Runs once at startup: makes sure the JWT secret, the admin account and the starter
// catalog exist. The catalog is seeded only once (tracked by CATALOG_SEEDED_KEY), so
// courses the teacher deletes later are never re-created.
export async function ensureSeedData({ supabase, bucket, settings }) {
  if (!process.env.JWT_SECRET && !(await settings.getSetting('jwt_secret'))) {
    await settings.setSetting('jwt_secret', crypto.randomBytes(32).toString('hex'));
  }

  const { count: userCount, error } = await supabase.from('users').select('id', { count: 'exact', head: true });
  if (error) {
    throw new Error(`[Supabase Schema Missing] Run supabase/schema.sql in Supabase SQL Editor first (${error.message})`);
  }

  let studentId = null;
  if (userCount === 0) {
    studentId = await seedUsers(supabase);
  } else if ((await settings.getSetting(CATALOG_SEEDED_KEY)) === '1') {
    return;
  } else {
    const { data: student } = await supabase.from('users').select('id').eq('username', 'student1').maybeSingle();
    studentId = student?.id || null;
  }

  const { count: courseCount } = await supabase.from('courses').select('id', { count: 'exact', head: true });
  const seeded = courseCount > 0 || (await seedCourses(supabase, bucket, studentId));
  if (seeded) await settings.setSetting(CATALOG_SEEDED_KEY, '1');
}

async function seedUsers(supabase) {
  await supabase.from('users').insert({
    full_name: 'إدارة منصة زعبوله',
    username: 'admin',
    phone: '01000000000',
    password_hash: await bcrypt.hash(initialAdminPassword(), 10),
    role: 'admin',
    is_active: true,
    notes: 'حساب الأدمن الرئيسي',
  });

  if (!shouldSeedDemoData()) return null;

  const { data: student } = await supabase
    .from('users')
    .insert({
      full_name: 'أحمد محمود الشافعي',
      username: 'student1',
      phone: '01012345678',
      password_hash: await bcrypt.hash('123456', 10),
      role: 'student',
      is_active: true,
      notes: 'طالب تجريبي لاختبار المشغل المحمي',
    })
    .select('id')
    .single();
  return student?.id || null;
}

async function seedCourses(supabase, bucket, studentId) {
  const { data: courses, error } = await supabase
    .from('courses')
    .insert(
      ENGINEERING_COURSES.map((c) => ({
        title: c.title,
        subtitle: c.subtitle,
        description: c.description,
        category: c.category,
        instructor: c.instructor,
        cover_theme: c.cover_theme,
        cover_image: c.cover_image,
        price_label: 'اطلب من المعلم',
        is_published: true,
        sort_order: c.sort_order,
      }))
    )
    .select('id, sort_order');

  if (error) {
    console.error(
      `[DB] Could not seed courses: ${error.message} — re-run supabase/schema.sql in the Supabase SQL Editor, then restart the server.`
    );
    return false;
  }
  if (!courses || courses.length === 0) return false;

  const dspId = courses.find((c) => c.sort_order === 1)?.id || courses[0].id;
  const osId = courses.find((c) => c.sort_order === 6)?.id || courses[courses.length - 1].id;

  const pdfName = `dsp-summary-${Date.now()}.pdf`;
  const pdfBuf = createSamplePdfBuffer('DSP - Digital Signal Processing Summary', 'Prepared exclusively for Zabola Platform Students');
  await supabase.storage.from(bucket).upload(pdfName, pdfBuf, { contentType: 'application/pdf', upsert: true });

  await supabase.from('lessons').insert([
    {
      course_id: dspId,
      title: 'المحاضرة الأولى: مقدمة في DSP وتحليل الإشارات',
      description: 'شرح أساسيات الإشارات الرقمية والـ Sampling.',
      type: 'video',
      youtube_id: 'rfscVS0vtbw',
      duration_label: '20 دقيقة',
      sort_order: 1,
    },
    {
      course_id: dspId,
      title: 'ملزمة القوانين والملخص (PDF محمي)',
      description: 'أهم قوانين الـ DSP والتمارين المحلولة.',
      type: 'pdf',
      duration_label: 'PDF • صفحة 1',
      pdf_filename: pdfName,
      pdf_original_name: 'DSP_Summary.pdf',
      pdf_size: pdfBuf.length,
      sort_order: 2,
    },
  ]);

  if (shouldSeedDemoData()) {
    if (studentId) await supabase.from('enrollments').insert({ user_id: studentId, course_id: dspId });
    await supabase.from('requests').insert({
      student_name: 'سارة خالد إبراهيم',
      phone: '01098765432',
      course_id: osId,
      message: 'أرغب في الاشتراك في كورس OS والحصول على بيانات الدخول.',
      status: 'pending',
    });
  }
  return true;
}
