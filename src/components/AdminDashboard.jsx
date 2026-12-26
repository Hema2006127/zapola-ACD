import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BookOpen,
  Users,
  Inbox,
  Settings,
  Plus,
  Trash2,
  Edit3,
  Video,
  FileText,
  Upload,
  KeyRound,
  Copy,
  Check,
  MessageCircle,
  ShieldCheck,
  Database,
  RefreshCw,
  Eye,
  UserPlus,
  Search,
  BarChart3,
  HardDrive,
  CheckCircle2,
  XCircle,
  Clock,
  Folder,
  FolderPlus,
  ArrowUp,
  ArrowDown,
  Download,
  Wallet,
  UserCog,
  Youtube,
} from 'lucide-react';
import Modal from './Modal';
import AdminAnalytics from './AdminAnalytics';
import TelegramPanel from './TelegramPanel';
import EditorsPanel from './EditorsPanel';
import YoutubeLinksPanel from './YoutubeLinksPanel';
import LoginLog from './LoginLog';
import { apiRequest } from '../lib/api';
import StudentFolderPicker from './StudentFolderPicker';
import StudentPaymentsEditor from './StudentPaymentsEditor';
import { formatMoney, paymentSummary, studentCourseIds } from '../lib/payments';
import { folderPaths, folderAndInside } from '../lib/folders';
import { compressImage } from '../lib/compressImage';
import { uploadPdfLesson, pdfTitleFromName } from '../lib/uploadPdf';
import { driveContentLabel } from './DriveViewer';

function generatePassword(len = 8) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function suggestUsername(name, phone) {
  const cleanPhone = String(phone || '').replace(/[^0-9]/g, '');
  if (cleanPhone.length >= 4) return `st${cleanPhone.slice(-6)}`;
  const slug = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 6);
  return `${slug || 'student'}${Math.floor(100 + Math.random() * 900)}`;
}

export default function AdminDashboard({ courses, publicConfig, onCoursesChanged, onConfigChanged, onPreviewCourse }) {
  const [tab, setTab] = useState('courses');
  const [addKind, setAddKind] = useState('video'); // which "add content" form is shown: video | drive | pdf
  const [stats, setStats] = useState({ students: 0, courses: 0, lessons: 0, pendingRequests: 0, provider: 'sqlite' });
  const [students, setStudents] = useState([]);
  const [toast, setToast] = useState('');

  // Course management state
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState(null);
  const [courseForm, setCourseForm] = useState({
    title: '',
    subtitle: '',
    description: '',
    category: 'عام',
    instructor: 'أ. زعبوله',
    cover_theme: 'navy',
    cover_image: '',
    price_label: 'اطلب من المعلم',
    is_published: true,
  });
  const [uploadingCover, setUploadingCover] = useState(false);

  // Lessons management inside selected course
  const [selectedCourseId, setSelectedCourseId] = useState(null);
  const [courseDetail, setCourseDetail] = useState(null);
  const [videoForm, setVideoForm] = useState({ title: '', youtube_url: '', duration_label: '', description: '', download_url: '' });
  const [pdfForm, setPdfForm] = useState({ title: '', description: '', files: [] });
  const [pdfProgress, setPdfProgress] = useState(''); // "جاري رفع 2 من 5"
  const [driveForm, setDriveForm] = useState({ title: '', drive_url: '', duration_label: '', description: '' });
  const [lessonBusy, setLessonBusy] = useState(false);
  const [targetSectionId, setTargetSectionId] = useState(''); // folder new lessons go into ('' = no folder)

  // Student management state
  const [studentSearch, setStudentSearch] = useState('');
  const [payEdit, setPayEdit] = useState(null); // quick paid / not paid from the student card: { id, payments }
  const [payBusy, setPayBusy] = useState(false);
  const [studentFilter, setStudentFilter] = useState('all'); // all | pending | approved | rejected | unpaid
  const [accessRequests, setAccessRequests] = useState([]); // "اطلب من زعبوله" course unlock requests
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState(null);
  const [studentForm, setStudentForm] = useState({
    full_name: '',
    username: '',
    phone: '',
    password: '',
    notes: '',
    is_active: true,
    course_ids: [],
    section_ids: [],
    payments: [],
    fromRequestId: null,
  });
  const [allFolders, setAllFolders] = useState([]); // every folder of every course (student folder access)
  const loadFolders = () =>
    apiRequest('/api/admin/folders')
      .then((d) => setAllFolders(d.folders || []))
      .catch(() => {});

  // Credentials share modal
  const [shareCreds, setShareCreds] = useState(null);
  const [copied, setCopied] = useState(false);

  // Settings & Password forms
  const [settingsForm, setSettingsForm] = useState({ ...publicConfig });
  const [passForm, setPassForm] = useState({ currentPassword: '', newPassword: '' });

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const loadAdminData = async () => {
    try {
      const [ov, st, ar] = await Promise.all([
        apiRequest('/api/admin/overview'),
        apiRequest('/api/admin/students'),
        apiRequest('/api/admin/access-requests'),
      ]);
      setStats(ov.stats);
      setStudents(st.students);
      setAccessRequests(ar.requests || []);
      loadFolders();
    } catch (err) {
      showToast(err.message);
    }
  };

  const loadSelectedCourse = async (cid) => {
    if (!cid) {
      setCourseDetail(null);
      return;
    }
    try {
      const data = await apiRequest(`/api/courses/${cid}`);
      setCourseDetail(data.course);
      setTargetSectionId((prev) => ((data.course.sections || []).some((sec) => String(sec.id) === String(prev)) ? prev : ''));
    } catch {
      setCourseDetail(null);
    }
  };

  useEffect(() => {
    loadAdminData();
  }, []);

  useEffect(() => {
    setSettingsForm({ ...publicConfig });
  }, [publicConfig]);

  useEffect(() => {
    if (!selectedCourseId && courses.length > 0) {
      setSelectedCourseId(courses[0].id);
    }
  }, [courses, selectedCourseId]);

  useEffect(() => {
    if (selectedCourseId) loadSelectedCourse(selectedCourseId);
  }, [selectedCourseId]);

  // Course CRUD
  const openNewCourse = () => {
    setEditingCourse(null);
    setCourseForm({
      title: '',
      subtitle: '',
      description: '',
      category: 'عام',
      instructor: publicConfig.teacher_name || 'أ. زعبوله',
      cover_theme: 'navy',
      cover_image: '',
      price_label: 'اطلب من المعلم',
      is_published: true,
    });
    setCourseModalOpen(true);
  };

  const openEditCourse = (c) => {
    setEditingCourse(c);
    setCourseForm({
      title: c.title,
      subtitle: c.subtitle || '',
      description: c.description || '',
      category: c.category || 'عام',
      instructor: c.instructor || 'أ. زعبوله',
      cover_theme: c.cover_theme || 'navy',
      cover_image: c.cover_image || '',
      price_label: c.price_label || 'اطلب من المعلم',
      is_published: Boolean(c.is_published),
    });
    setCourseModalOpen(true);
  };

  const handleCoverUpload = async (e) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    // Resize big photos in the browser first (faster upload, faster page for students)
    const file = await compressImage(picked);
    // Hosting platforms reject bigger request bodies before they reach the server
    if (file.size > 4 * 1024 * 1024) {
      showToast('حجم صورة الغلاف يجب ألا يزيد عن 4 ميجا — صغّر الصورة وحاول مرة أخرى');
      e.target.value = '';
      return;
    }
    setUploadingCover(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await apiRequest('/api/admin/courses/upload-cover', { method: 'POST', body: fd });
      setCourseForm((prev) => ({ ...prev, cover_image: res.url }));
      showToast('تم رفع صورة الغلاف');
    } catch (err) {
      showToast(err.message);
    } finally {
      setUploadingCover(false);
    }
  };

  const saveCourse = async (e) => {
    e.preventDefault();
    try {
      if (editingCourse) {
        await apiRequest(`/api/admin/courses/${editingCourse.id}`, {
          method: 'PUT',
          body: JSON.stringify(courseForm),
        });
        showToast('تم تحديث الكورس بنجاح');
      } else {
        const res = await apiRequest('/api/admin/courses', {
          method: 'POST',
          body: JSON.stringify(courseForm),
        });
        setSelectedCourseId(res.course.id);
        showToast('تم إنشاء الكورس الجديد بنجاح');
      }
      setCourseModalOpen(false);
      await onCoursesChanged();
      await loadAdminData();
      if (selectedCourseId) await loadSelectedCourse(selectedCourseId);
    } catch (err) {
      showToast(err.message);
    }
  };

  const deleteCourse = async (cid) => {
    if (!window.confirm('هل أنت متأكد من حذف هذا الكورس وجميع دروسه وملفاته؟')) return;
    try {
      await apiRequest(`/api/admin/courses/${cid}`, { method: 'DELETE' });
      if (selectedCourseId === cid) setSelectedCourseId(null);
      await onCoursesChanged();
      await loadAdminData();
      showToast('تم حذف الكورس');
    } catch (err) {
      showToast(err.message);
    }
  };

  // Lesson Creation
  const addVideoLesson = async (e) => {
    e.preventDefault();
    if (!selectedCourseId) return;
    setLessonBusy(true);
    try {
      await apiRequest(`/api/admin/courses/${selectedCourseId}/videos`, {
        method: 'POST',
        body: JSON.stringify({ ...videoForm, section_id: targetSectionId || null }),
      });
      setVideoForm({ title: '', youtube_url: '', duration_label: '', description: '', download_url: '' });
      await loadSelectedCourse(selectedCourseId);
      await onCoursesChanged();
      await loadAdminData();
      showToast('تمت إضافة فيديو اليوتيوب المحمي بنجاح');
    } catch (err) {
      showToast(err.message);
    } finally {
      setLessonBusy(false);
    }
  };

  const addDriveLesson = async (e) => {
    e.preventDefault();
    if (!selectedCourseId) return;
    setLessonBusy(true);
    try {
      await apiRequest(`/api/admin/courses/${selectedCourseId}/drive`, {
        method: 'POST',
        body: JSON.stringify({ ...driveForm, section_id: targetSectionId || null }),
      });
      setDriveForm({ title: '', drive_url: '', duration_label: '', description: '' });
      await loadSelectedCourse(selectedCourseId);
      await onCoursesChanged();
      await loadAdminData();
      showToast('تمت إضافة رابط Google Drive بنجاح');
    } catch (err) {
      showToast(err.message);
    } finally {
      setLessonBusy(false);
    }
  };

  // Uploads one PDF and creates its lesson
  const uploadOnePdf = (file, title, description) =>
    uploadPdfLesson({ courseId: selectedCourseId, sectionId: targetSectionId, file, title, description });

  // One or many PDFs at once. Each lesson is titled with its file name (without ".pdf"),
  // unless a single file is uploaded with a title typed in.
  const addPdfLesson = async (e) => {
    e.preventDefault();
    const files = pdfForm.files;
    if (!selectedCourseId || files.length === 0) return;
    setLessonBusy(true);
    const failed = [];
    try {
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setPdfProgress(files.length > 1 ? `جاري رفع ${i + 1} من ${files.length}: ${file.name}` : `جاري رفع ${file.name}`);
        const title = (files.length === 1 && pdfForm.title.trim()) || pdfTitleFromName(file.name);
        try {
          await uploadOnePdf(file, title, pdfForm.description);
        } catch (err) {
          failed.push(`${file.name} (${err.message})`);
        }
      }
      setPdfForm({ title: '', description: '', files: [] });
      const fileInput = document.getElementById('zabola-pdf-upload');
      if (fileInput) fileInput.value = '';
      await loadSelectedCourse(selectedCourseId);
      await onCoursesChanged();
      await loadAdminData();
      const done = files.length - failed.length;
      if (failed.length === 0) showToast(files.length > 1 ? `تم رفع ${done} ملفات PDF بنجاح` : 'تم رفع ملف الـ PDF المحمي بنجاح');
      else showToast(`اترفع ${done} من ${files.length} — فشل: ${failed.join('، ')}`);
    } catch (err) {
      showToast(err.message);
    } finally {
      setPdfProgress('');
      setLessonBusy(false);
    }
  };

  // ---- Folders inside the course ----
  const refreshCourse = async () => {
    await loadSelectedCourse(selectedCourseId);
    await onCoursesChanged();
  };

  const runFolderAction = async (fn, okMessage) => {
    try {
      await fn();
      await refreshCourse();
      if (okMessage) showToast(okMessage);
    } catch (err) {
      showToast(err.message);
    }
  };

  // parent: create it inside that folder
  const addSection = (parent = null) => {
    const title = window.prompt(parent ? `اسم الفولدر الجديد جوه "${parent.title}"` : 'اسم الفولدر الجديد (مثال: Chapter 5 أو Week 3)');
    if (!title?.trim()) return;
    runFolderAction(async () => {
      const data = await apiRequest(`/api/admin/courses/${selectedCourseId}/sections`, {
        method: 'POST',
        body: JSON.stringify({ title, parent_id: parent ? parent.id : null }),
      });
      setTargetSectionId(String(data.section.id));
    }, `تم إنشاء فولدر "${title.trim()}"${parent ? ` جوه "${parent.title}"` : ''} — الدروس الجديدة هتتضاف فيه`);
  };

  const renameSection = (sec) => {
    const title = window.prompt('اسم الفولدر', sec.title);
    if (!title?.trim() || title.trim() === sec.title) return;
    runFolderAction(() => apiRequest(`/api/admin/sections/${sec.id}`, { method: 'PUT', body: JSON.stringify({ title }) }), 'تم تغيير اسم الفولدر');
  };

  const deleteSection = (sec) => {
    if (!window.confirm(`حذف فولدر "${sec.title}"؟\nالدروس والفولدرات اللي جواه مش هتتمسح — هتتنقل للمستوى اللي فوقه.`)) return;
    runFolderAction(() => apiRequest(`/api/admin/sections/${sec.id}`, { method: 'DELETE' }), 'تم حذف الفولدر');
  };

  const moveSection = (sec, direction) =>
    runFolderAction(() => apiRequest(`/api/admin/sections/${sec.id}/move`, { method: 'POST', body: JSON.stringify({ direction }) }));

  // Move a folder inside another folder (null = top level of the course)
  const setSectionParent = (sec, parentId) =>
    runFolderAction(
      () => apiRequest(`/api/admin/sections/${sec.id}/parent`, { method: 'PUT', body: JSON.stringify({ parent_id: parentId || null }) }),
      'تم نقل الفولدر'
    );

  const moveLesson = (lesson, direction) =>
    runFolderAction(() => apiRequest(`/api/admin/lessons/${lesson.id}/move`, { method: 'POST', body: JSON.stringify({ direction }) }));

  const setLessonFolder = (lesson, sectionId) =>
    runFolderAction(
      () => apiRequest(`/api/admin/lessons/${lesson.id}/section`, { method: 'PUT', body: JSON.stringify({ section_id: sectionId || null }) }),
      'تم نقل الدرس'
    );

  const deleteLesson = async (lessonId) => {
    if (!window.confirm('حذف هذا الدرس؟')) return;
    try {
      await apiRequest(`/api/admin/lessons/${lessonId}`, { method: 'DELETE' });
      await loadSelectedCourse(selectedCourseId);
      await onCoursesChanged();
      await loadAdminData();
      showToast('تم حذف الدرس');
    } catch (err) {
      showToast(err.message);
    }
  };

  // Student CRUD
  const openCreateStudent = (prefill = null) => {
    setEditingStudent(null);
    setStudentForm({
      full_name: prefill?.student_name || '',
      username: prefill ? suggestUsername(prefill.student_name, prefill.phone) : '',
      phone: prefill?.phone || '',
      password: generatePassword(8),
      notes: prefill?.message || '',
      is_active: true,
      course_ids: prefill?.course_id ? [Number(prefill.course_id)] : courses[0] ? [courses[0].id] : [],
      section_ids: [],
      payments: [],
      fromRequestId: prefill?.id || null,
    });
    loadFolders();
    setStudentModalOpen(true);
  };

  const openEditStudent = (s) => {
    setEditingStudent(s);
    setStudentForm({
      full_name: s.full_name,
      username: s.username,
      phone: s.phone || '',
      password: '',
      notes: s.notes || '',
      is_active: Boolean(s.is_active),
      course_ids: s.course_ids || [],
      section_ids: s.section_ids || [],
      payments: (s.payments || []).map((p) => ({ ...p, amount: p.paid ? String(p.amount) : '' })),
      fromRequestId: null,
    });
    loadFolders();
    setStudentModalOpen(true);
  };

  const toggleStudentCourse = (cid) => {
    setStudentForm((prev) => {
      const exists = prev.course_ids.includes(cid);
      return {
        ...prev,
        course_ids: exists ? prev.course_ids.filter((id) => id !== cid) : [...prev.course_ids, cid],
      };
    });
  };

  const saveStudent = async (e) => {
    e.preventDefault();
    const fullCourses = new Set(studentForm.course_ids.map(Number));
    const payload = {
      ...studentForm,
      section_ids: studentForm.section_ids.filter((sid) => {
        const f = allFolders.find((x) => Number(x.id) === Number(sid));
        return f && !fullCourses.has(Number(f.course_id));
      }),
    };
    const hasCourse = new Set(studentCourseIds(payload, allFolders));
    payload.payments = (studentForm.payments || []).filter((p) => hasCourse.has(Number(p.course_id)));
    try {
      if (editingStudent) {
        await apiRequest(`/api/admin/students/${editingStudent.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        if (studentForm.password) {
          setShareCreds({
            full_name: studentForm.full_name,
            username: editingStudent.username,
            password: studentForm.password,
            phone: studentForm.phone,
            courseNames: courses.filter((c) => studentForm.course_ids.includes(c.id)).map((c) => c.title),
          });
        }
        showToast('تم تحديث بيانات الطالب');
      } else {
        await apiRequest('/api/admin/students', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setShareCreds({
          full_name: studentForm.full_name,
          username: studentForm.username,
          password: studentForm.password,
          phone: studentForm.phone,
          courseNames: courses.filter((c) => studentForm.course_ids.includes(c.id)).map((c) => c.title),
        });
        showToast('تم إنشاء حساب الطالب بنجاح — يمكنك إرسال البيانات الآن');
      }
      setStudentModalOpen(false);
      await loadAdminData();
    } catch (err) {
      showToast(err.message);
    }
  };

  const openPayEdit = (s) =>
    setPayEdit({ id: s.id, payments: (s.payments || []).map((p) => ({ course_id: Number(p.course_id), paid: Boolean(p.paid), amount: p.paid ? p.amount : '' })) });

  const savePayEdit = async (s) => {
    if (!payEdit) return;
    const hasCourse = new Set(studentCourseIds(s, allFolders));
    setPayBusy(true);
    try {
      await apiRequest(`/api/admin/students/${s.id}/payments`, {
        method: 'PUT',
        body: JSON.stringify({ payments: payEdit.payments.filter((p) => hasCourse.has(Number(p.course_id))) }),
      });
      setPayEdit(null);
      await loadAdminData();
      showToast(`تم حفظ الدفع لـ ${s.full_name} ✅`);
    } catch (err) {
      showToast(err.message);
    } finally {
      setPayBusy(false);
    }
  };

  const deleteStudent = async (sid) => {
    if (!window.confirm('هل أنت متأكد من حذف حساب هذا الطالب؟')) return;
    try {
      await apiRequest(`/api/admin/students/${sid}`, { method: 'DELETE' });
      await loadAdminData();
      showToast('تم حذف الطالب');
    } catch (err) {
      showToast(err.message);
    }
  };

  // Course unlock requests: accept = the course opens for the student immediately
  const resolveAccessRequest = async (r, status) => {
    try {
      await apiRequest(`/api/admin/access-requests/${r.id}`, { method: 'PUT', body: JSON.stringify({ status }) });
      await loadAdminData();
      showToast(status === 'approved' ? `تم تفعيل "${r.course_title}" لـ ${r.full_name} ✅` : 'تم رفض الطلب');
    } catch (err) {
      showToast(err.message);
    }
  };

  // Self-registered students: accept / reject
  const setApproval = async (s, status) => {
    if (status === 'rejected' && !window.confirm(`رفض حساب ${s.full_name}؟ لن يستطيع تسجيل الدخول.`)) return;
    try {
      await apiRequest(`/api/admin/students/${s.id}/approval`, { method: 'PUT', body: JSON.stringify({ status }) });
      await loadAdminData();
      showToast(status === 'approved' ? `تم قبول ${s.full_name} ✅ — اضغط "تعديل" لتحديد الكورسات المفعّلة له` : `تم رفض حساب ${s.full_name}`);
    } catch (err) {
      showToast(err.message);
    }
  };

  // Download permission: one per student, valid in every course they have
  const setDownloadStatus = async (s, status) => {
    try {
      await apiRequest(`/api/admin/students/${s.id}/download`, { method: 'PUT', body: JSON.stringify({ status }) });
      await loadAdminData();
      showToast(status === 'approved' ? `${s.full_name} يقدر ينزّل دلوقتي ⬇️` : status === 'rejected' ? 'اترفض طلب التنزيل' : `اتمنع ${s.full_name} من التنزيل`);
    } catch (err) {
      showToast(err.message);
    }
  };

  // Optional download link of a lesson (shown only to students allowed to download)
  const editDownloadUrl = async (lesson) => {
    const value = window.prompt(
      'لينك التنزيل للدرس ده (لينك جوجل درايف للفيديو أو أي لينك https).\nسيبه فاضي عشان تشيل التنزيل.',
      lesson.download_url || ''
    );
    if (value === null) return;
    try {
      await apiRequest(`/api/admin/lessons/${lesson.id}/download-url`, { method: 'PUT', body: JSON.stringify({ download_url: value }) });
      await loadSelectedCourse(selectedCourseId);
      showToast(value.trim() ? 'اتحفظ لينك التنزيل ✅' : 'اتشال لينك التنزيل');
    } catch (err) {
      showToast(err.message);
    }
  };

  const buildCredentialsMessage = (creds) => {
    const courseList = creds.courseNames?.length ? creds.courseNames.join('، ') : 'المتاحة لك';
    return [
      `مرحباً ${creds.full_name} 👋`,
      `تم تفعيل حسابك في منصة ${publicConfig.platform_name || 'زعبوله'} التعليمية:`,
      `🔗 رابط المنصة: ${window.location.origin}`,
      `👤 اسم المستخدم: ${creds.username}`,
      `🔑 كلمة المرور: ${creds.password}`,
      `📚 الكورسات المفعلة: ${courseList}`,
      `⚠️ تنبيه: المحتوى محمي ويظهر اسمك على الفيديو — يُرجى عدم مشاركة بيانات الدخول.`,
    ].join('\n');
  };

  const copyCredsMessage = async () => {
    if (!shareCreds) return;
    await navigator.clipboard.writeText(buildCredentialsMessage(shareCreds));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const saveSettings = async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settingsForm),
      });
      onConfigChanged(res.settings);
      showToast('تم حفظ إعدادات المنصة');
    } catch (err) {
      showToast(err.message);
    }
  };

  const changeAdminPassword = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(passForm),
      });
      setPassForm({ currentPassword: '', newPassword: '' });
      setStats((prev) => ({ ...prev, default_admin_password: false }));
      showToast('تم تغيير كلمة مرور الأدمن بنجاح');
    } catch (err) {
      showToast(err.message);
    }
  };

  const approvalOf = (s) => s.approval_status || 'approved';
  const pendingCount = students.filter((s) => approvalOf(s) === 'pending').length;
  const approvalRank = { pending: 0, approved: 1, rejected: 2 };
  const payInfo = new Map(students.map((s) => [s.id, paymentSummary(s, allFolders)]));
  const totalCollected = [...payInfo.values()].reduce((sum, p) => sum + p.total, 0);
  const unpaidCount = students.filter((s) => approvalOf(s) === 'approved' && payInfo.get(s.id).unpaidCourseIds.length > 0).length;
  const filteredStudents = students
    .filter((s) =>
      studentFilter === 'all'
        ? true
        : studentFilter === 'unpaid'
          ? approvalOf(s) === 'approved' && payInfo.get(s.id).unpaidCourseIds.length > 0
          : approvalOf(s) === studentFilter
    )
    .filter(
      (s) =>
        s.full_name.toLowerCase().includes(studentSearch.toLowerCase()) ||
        s.username.toLowerCase().includes(studentSearch.toLowerCase()) ||
        (s.phone || '').includes(studentSearch)
    )
    // New signups waiting for approval always come first
    .sort((a, b) => approvalRank[approvalOf(a)] - approvalRank[approvalOf(b)]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="container"
      style={{ paddingBlock: '1.5rem 4rem' }}
    >
      {/* Toast Feedback */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: '22px',
            left: '22px',
            zIndex: 1200,
            background: '#122338',
            color: '#fff',
            border: '1px solid #c4963a',
            padding: '0.75rem 1.2rem',
            borderRadius: '14px',
            boxShadow: '0 14px 32px rgba(0,0,0,0.25)',
            fontWeight: 700,
            fontSize: '0.9rem',
          }}
        >
          {toast}
        </div>
      )}

      {/* Header & DB Status */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          marginBottom: '1.35rem',
        }}
      >
        <div>
          <span style={{ color: 'var(--gold-accent)', fontWeight: 700, fontSize: '0.84rem' }}>لوحة تحكم المعلم</span>
          <h1 className="font-classic" style={{ margin: 0, fontSize: 'clamp(1.5rem, 3vw, 2.1rem)', color: 'var(--navy-deep)' }}>
            إدارة منصة {publicConfig.platform_name || 'زعبوله'}
          </h1>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '0.5rem 0.95rem',
            borderRadius: '999px',
            background: stats.provider === 'supabase' ? 'var(--tint-green)' : 'var(--tint-amber)',
            border: `1px solid ${stats.provider === 'supabase' ? 'var(--tint-green-border)' : 'var(--tint-amber-border)'}`,
            color: stats.provider === 'supabase' ? 'var(--green-text)' : 'var(--amber-text)',
            fontSize: '0.82rem',
            fontWeight: 700,
          }}
        >
          <Database size={15} />
          <span>{stats.provider === 'supabase' ? 'متصل بقاعدة بيانات Supabase' : 'وضع المعاينة المحلي (جاهز لربط Supabase)'}</span>
        </div>
      </div>

      {/* Security warning: admin still on the default password */}
      {stats.default_admin_password && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            flexWrap: 'wrap',
            padding: '0.85rem 1rem',
            marginBottom: '1rem',
            borderRadius: '10px',
            border: '1px solid #b4232a',
            background: 'rgba(180, 35, 42, 0.08)',
            color: '#8a1c22',
            fontWeight: 600,
          }}
        >
          <span>⚠️ حساب الأدمن ما زال يستخدم كلمة المرور الافتراضية — غيّرها الآن لحماية المنصة.</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setTab('settings')}>
            تغيير كلمة المرور
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '0.9rem',
          marginBottom: '1.4rem',
        }}
      >
        <KpiCard icon={<BookOpen size={20} />} label="إجمالي الكورسات" value={stats.courses} accent="#122338" />
        <KpiCard icon={<Video size={20} />} label="الدروس والملفات" value={stats.lessons} accent="#163f34" />
        <KpiCard icon={<Users size={20} />} label="حسابات الطلاب" value={stats.students} accent="#5c4022" />
        <KpiCard icon={<Inbox size={20} />} label="طلبات بانتظار الموافقة" value={pendingCount + accessRequests.length} accent="#c4963a" />
        <KpiCard icon={<Wallet size={20} />} label="إجمالي المدفوع" value={formatMoney(totalCollected)} accent="#15803d" />
      </div>

      {pendingCount > 0 && (
        <button
          type="button"
          onClick={() => {
            setTab('students');
            setStudentFilter('pending');
          }}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            background: 'var(--tint-amber)',
            border: '1px solid var(--tint-amber-border)',
            color: 'var(--amber-text)',
            borderRadius: '14px',
            padding: '0.8rem 1rem',
            marginBottom: '1rem',
            fontWeight: 700,
            fontSize: '0.92rem',
            cursor: 'pointer',
            textAlign: 'right',
          }}
        >
          <Clock size={18} />
          <span>فيه {pendingCount} طالب عامل حساب جديد ومستني موافقتك — اضغط هنا للمراجعة</span>
        </button>
      )}

      {accessRequests.length > 0 && (
        <button
          type="button"
          onClick={() => setTab('students')}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            background: 'var(--tint-blue)',
            border: '1px solid var(--tint-blue-border)',
            color: 'var(--blue-text)',
            borderRadius: '14px',
            padding: '0.8rem 1rem',
            marginBottom: '1rem',
            fontWeight: 700,
            fontSize: '0.92rem',
            cursor: 'pointer',
            textAlign: 'right',
          }}
        >
          <BookOpen size={18} />
          <span>فيه {accessRequests.length} طلب تفعيل كورس مستني موافقتك — اضغط هنا للمراجعة</span>
        </button>
      )}

      {/* Navigation Tabs */}
      <div style={{ display: 'flex', gap: '0.55rem', overflowX: 'auto', paddingBottom: '0.5rem', marginBottom: '1.25rem' }}>
        <TabButton active={tab === 'courses'} onClick={() => setTab('courses')} icon={<BookOpen size={17} />} label="الكورسات والدروس" />
        <TabButton
          active={tab === 'students'}
          onClick={() => setTab('students')}
          icon={<Users size={17} />}
          label={pendingCount + accessRequests.length > 0 ? `حسابات الطلاب (${pendingCount + accessRequests.length} جديد)` : 'حسابات الطلاب'}
        />
        <TabButton active={tab === 'analytics'} onClick={() => setTab('analytics')} icon={<BarChart3 size={17} />} label="الإحصائيات والمشاهدات" />
        <TabButton active={tab === 'editors'} onClick={() => setTab('editors')} icon={<UserCog size={17} />} label="المساعدين" />
        <TabButton active={tab === 'settings'} onClick={() => setTab('settings')} icon={<Settings size={17} />} label="الإعدادات" />
      </div>

      {/* TAB 1: COURSES & LESSONS */}
      {tab === 'courses' && (
        <div className="admin-courses-grid">
          {/* Course List Column */}
          <div className="classic-card" style={{ padding: '1.15rem', alignSelf: 'start' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.9rem' }}>
              <h2 className="font-classic" style={{ margin: 0, fontSize: '1.3rem', color: 'var(--navy-deep)' }}>
                الكورسات
              </h2>
              <button type="button" onClick={openNewCourse} className="btn btn-gold btn-sm">
                <Plus size={16} />
                <span>كورس جديد</span>
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {courses.map((c) => {
                const selected = c.id === selectedCourseId;
                return (
                  <div
                    key={c.id}
                    onClick={() => setSelectedCourseId(c.id)}
                    style={{
                      padding: '0.85rem',
                      borderRadius: '14px',
                      border: selected ? '1.5px solid var(--gold-accent)' : '1px solid var(--border-warm)',
                      background: selected ? 'var(--gold-tint)' : 'var(--surface)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--navy-deep)' }}>{c.title}</div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                          {c.video_count} فيديو • {c.pdf_count} PDF{c.file_count ? ` • ${c.file_count} ملف` : ''}
                          {c.drive_count ? ` • ${c.drive_count} درس درايف مش متقري` : ''} •{' '}
                          {c.is_published ? 'منشور' : 'مسودة'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '4px' }} onClick={(e) => e.stopPropagation()}>
                        <button type="button" title="معاينة الكورس" onClick={() => onPreviewCourse(c.id)} style={iconBtn}>
                          <Eye size={15} />
                        </button>
                        <button type="button" title="تعديل الكورس" onClick={() => openEditCourse(c)} style={iconBtn}>
                          <Edit3 size={15} />
                        </button>
                        <button type="button" title="حذف الكورس" onClick={() => deleteCourse(c.id)} style={{ ...iconBtn, color: 'var(--red-text)' }}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Selected Course Lessons & Uploaders */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {!courseDetail ? (
              <div className="classic-card" style={{ padding: '2rem', textAlign: 'center', color: 'var(--muted)' }}>
                اختر كورساً من القائمة لإضافة فيديوهات يوتيوب أو ملفات PDF
              </div>
            ) : (
              <>
                <div className="classic-card" style={{ padding: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.85rem', borderColor: 'rgba(196,150,58,0.55)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                    <h3 className="font-classic" style={{ margin: 0, fontSize: '1.2rem', color: 'var(--navy-deep)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Plus size={18} color="#c4963a" />
                      إضافة محتوى لـ {courseDetail.title}
                    </h3>
                    <div role="tablist" style={{ display: 'inline-flex', gap: '4px', padding: '4px', borderRadius: '12px', background: 'var(--bg-ivory-soft)', flexWrap: 'wrap' }}>
                      {[
                        ['video', <Youtube key="i" size={16} />, 'فيديو يوتيوب'],
                        ['drive', <HardDrive key="i" size={16} />, 'لينك درايف'],
                        ['pdf', <FileText key="i" size={16} />, 'ملفات PDF'],
                      ].map(([key, icon, label]) => (
                        <button
                          key={key}
                          type="button"
                          role="tab"
                          aria-selected={addKind === key}
                          onClick={() => setAddKind(key)}
                          className={addKind === key ? 'btn btn-primary btn-sm' : 'btn btn-sm'}
                          style={addKind === key ? undefined : { background: 'transparent', color: 'var(--muted)', border: 'none' }}
                        >
                          {icon}
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '0.7rem 0.85rem', borderRadius: '12px', background: 'var(--gold-tint)' }}>
                  <Folder size={19} color="#9a6e17" />
                  <span style={{ fontWeight: 800, color: 'var(--navy-deep)' }}>هيتضاف في:</span>
                  <select
                    className="input"
                    style={{ width: 'auto', minWidth: '200px', flex: '1 1 200px', maxWidth: '320px', paddingBlock: '0.45rem' }}
                    value={targetSectionId}
                    onChange={(e) => setTargetSectionId(e.target.value)}
                  >
                    <option value="">بدون فولدر</option>
                    {folderPaths(courseDetail.sections).map((sec) => (
                      <option key={sec.id} value={String(sec.id)}>
                        📁 {sec.path}
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={() => addSection()} className="btn btn-gold btn-sm">
                    <FolderPlus size={16} />
                    <span>فولدر جديد</span>
                  </button>
                </div>

                  {/* Add YouTube Video Form */}
                  {addKind === 'video' && (
                  <form onSubmit={addVideoLesson} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--navy-deep)', fontWeight: 800 }}>
                      <Video size={18} color="#c4963a" />
                      <span>إضافة فيديو من يوتيوب</span>
                    </div>
                    <input
                      type="text"
                      className="input"
                      placeholder="عنوان الدرس (مثال: الدرس الثالث)"
                      value={videoForm.title}
                      onChange={(e) => setVideoForm({ ...videoForm, title: e.target.value })}
                      required
                    />
                    <input
                      type="text"
                      className="input"
                      placeholder="رابط فيديو اليوتيوب (Watch / Share / Shorts)"
                      value={videoForm.youtube_url}
                      onChange={(e) => setVideoForm({ ...videoForm, youtube_url: e.target.value })}
                      required
                    />
                    <input
                      type="text"
                      className="input"
                      dir="ltr"
                      placeholder="لينك تنزيل (اختياري — مثلاً نفس الفيديو على جوجل درايف)"
                      value={videoForm.download_url}
                      onChange={(e) => setVideoForm({ ...videoForm, download_url: e.target.value })}
                    />
                    <input
                      type="text"
                      className="input"
                      placeholder="المدة (اختياري، مثال: 25 دقيقة)"
                      value={videoForm.duration_label}
                      onChange={(e) => setVideoForm({ ...videoForm, duration_label: e.target.value })}
                    />
                    <input
                      type="text"
                      className="input"
                      placeholder="وصف مختصر (اختياري)"
                      value={videoForm.description}
                      onChange={(e) => setVideoForm({ ...videoForm, description: e.target.value })}
                    />
                    <button type="submit" disabled={lessonBusy} className="btn btn-primary btn-sm">
                      <Plus size={16} />
                      <span>إضافة الفيديو للكورس</span>
                    </button>
                  </form>
                  )}

                  {/* Upload Protected PDF Form */}
                  {addKind === 'pdf' && (
                  <form onSubmit={addPdfLesson} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--navy-deep)', fontWeight: 800 }}>
                      <Upload size={18} color="#163f34" />
                      <span>رفع ملف PDF محمي</span>
                    </div>
                    <input
                      id="zabola-pdf-upload"
                      type="file"
                      multiple
                      accept="application/pdf,.pdf"
                      className="input"
                      style={{ padding: '0.5rem' }}
                      onChange={(e) =>
                        setPdfForm({
                          ...pdfForm,
                          // natural order: "ch2" before "ch10"
                          files: [...(e.target.files || [])].sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true })),
                        })
                      }
                      required
                    />
                    {pdfForm.files.length === 1 && (
                      <input
                        type="text"
                        className="input"
                        placeholder={`العنوان (اختياري — لو سبته فاضي: ${pdfTitleFromName(pdfForm.files[0].name)})`}
                        value={pdfForm.title}
                        onChange={(e) => setPdfForm({ ...pdfForm, title: e.target.value })}
                      />
                    )}
                    {pdfForm.files.length > 1 && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--muted)', background: 'var(--bg-ivory)', borderRadius: '10px', padding: '0.5rem 0.7rem', maxHeight: '120px', overflowY: 'auto' }}>
                        <strong style={{ color: 'var(--navy-deep)' }}>{pdfForm.files.length} ملفات — كل ملف هياخد اسمه:</strong>
                        {pdfForm.files.map((f) => (
                          <div key={f.name + f.size}>• {pdfTitleFromName(f.name)}</div>
                        ))}
                      </div>
                    )}
                    <input
                      type="text"
                      className="input"
                      placeholder="وصف مختصر للملف (اختياري)"
                      value={pdfForm.description}
                      onChange={(e) => setPdfForm({ ...pdfForm, description: e.target.value })}
                    />
                    {pdfProgress && <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#163f34' }}>{pdfProgress}</div>}
                    <button type="submit" disabled={lessonBusy} className="btn btn-emerald btn-sm">
                      <Upload size={16} />
                      <span>{pdfForm.files.length > 1 ? `رفع ${pdfForm.files.length} ملفات PDF` : 'رفع وإضافة الـ PDF'}</span>
                    </button>
                  </form>
                  )}

                  {/* Add Google Drive Link Form */}
                  {addKind === 'drive' && (
                  <form onSubmit={addDriveLesson} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--navy-deep)', fontWeight: 800 }}>
                      <HardDrive size={18} color="#166534" />
                      <span>إضافة رابط Google Drive</span>
                    </div>
                    <input
                      type="text"
                      className="input"
                      placeholder="عنوان الدرس"
                      value={driveForm.title}
                      onChange={(e) => setDriveForm({ ...driveForm, title: e.target.value })}
                      required
                    />
                    <input
                      type="url"
                      className="input"
                      dir="ltr"
                      placeholder="https://drive.google.com/file/d/..."
                      value={driveForm.drive_url}
                      onChange={(e) => setDriveForm({ ...driveForm, drive_url: e.target.value })}
                      required
                    />
                    <input
                      type="text"
                      className="input"
                      placeholder="المدة أو الوصف المختصر (اختياري)"
                      value={driveForm.duration_label}
                      onChange={(e) => setDriveForm({ ...driveForm, duration_label: e.target.value })}
                    />
                    <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--muted)', lineHeight: 1.6 }}>
                      يقبل: فيديو أو PDF أو أي ملف على درايف، مجلد كامل، أو مستند/عرض/شيت Google.
                      <br />
                      مهم: اجعل مشاركة الملف في درايف «أي شخص لديه الرابط» حتى يظهر للطلاب.
                    </p>
                    <button type="submit" disabled={lessonBusy} className="btn btn-primary btn-sm">
                      <Plus size={16} />
                      <span>إضافة رابط درايف للكورس</span>
                    </button>
                  </form>
                  )}
                </div>

                {/* Lessons List — grouped by folder */}
                <div className="classic-card" style={{ padding: '1.15rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
                    <h3 className="font-classic" style={{ margin: 0, fontSize: '1.25rem', color: 'var(--navy-deep)' }}>
                      دروس: {courseDetail.title} ({courseDetail.lessons?.length || 0})
                    </h3>
                    {courseDetail.lessons?.some((l) => l.type === 'drive') && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={lessonBusy}
                        title="بعد ما تضيف ملفات في فولدر درايف أو تغيّر المشاركة"
                        onClick={async () => {
                          setLessonBusy(true);
                          try {
                            const r = await apiRequest('/api/admin/drive-info/refresh', { method: 'POST' });
                            await loadSelectedCourse(selectedCourseId);
                            await onCoursesChanged();
                            showToast(
                              r.notPublic
                                ? `اتفحص ${r.checked} لينك — ${r.notPublic} منهم مش متشاركين للكل ⚠️`
                                : `اتفحص ${r.checked} لينك درايف ✅`
                            );
                          } catch (err) {
                            showToast(err.message);
                          } finally {
                            setLessonBusy(false);
                          }
                        }}
                      >
                        <HardDrive size={15} />
                        <span>إعادة فحص لينكات درايف</span>
                      </button>
                    )}
                  </div>
                  {courseDetail.lessons?.length === 0 && (courseDetail.sections || []).length === 0 ? (
                    <p style={{ color: 'var(--muted)', margin: 0 }}>لا توجد دروس بعد في هذا الكورس.</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                      {adminLessonGroups(courseDetail).map((group, _i, allGroups) => (
                        <div
                          key={group.key}
                          style={
                            group.section
                              ? {
                                  border: '1px solid rgba(196,150,58,0.45)',
                                  borderRadius: '14px',
                                  padding: '0.7rem',
                                  background: group.depth ? 'var(--surface)' : 'var(--surface-cream)',
                                  marginInlineStart: `${group.depth * 26}px`,
                                }
                              : undefined
                          }
                        >
                          {group.section && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.6rem', flexWrap: 'wrap' }}>
                              <Folder size={18} color="#9a6e17" />
                              <strong style={{ color: 'var(--navy-deep)', flex: 1, minWidth: '120px' }}>
                                {group.depth > 0 && <span style={{ color: 'var(--muted)', fontWeight: 600, fontSize: '0.8rem' }}>{group.parentPath} › </span>}
                                {group.section.title} <span style={{ color: 'var(--muted)', fontWeight: 600, fontSize: '0.8rem' }}>({group.lessons.length})</span>
                              </strong>
                              <button type="button" title="فولدر جديد جوه الفولدر ده" style={{ ...iconBtn, color: '#9a6e17' }} onClick={() => addSection(group.section)}>
                                <FolderPlus size={14} />
                              </button>
                              <button type="button" title="تحريك لفوق" style={iconBtn} disabled={group.first} onClick={() => moveSection(group.section, 'up')}>
                                <ArrowUp size={14} />
                              </button>
                              <button type="button" title="تحريك لتحت" style={iconBtn} disabled={group.last} onClick={() => moveSection(group.section, 'down')}>
                                <ArrowDown size={14} />
                              </button>
                              {(courseDetail.sections || []).length > 1 && (
                                <select
                                  className="input"
                                  title="نقل الفولدر لـ"
                                  value=""
                                  onChange={(e) => e.target.value && setSectionParent(group.section, e.target.value === 'top' ? null : e.target.value)}
                                  style={{ width: 'auto', maxWidth: '170px', padding: '0.2rem 0.4rem', fontSize: '0.78rem', height: '30px' }}
                                >
                                  <option value="">نقل لـ…</option>
                                  {group.section.parent_id != null && <option value="top">🏠 برا (أول مستوى)</option>}
                                  {(() => {
                                    const blocked = folderAndInside(courseDetail.sections, group.section.id);
                                    return folderPaths(courseDetail.sections)
                                      .filter((f) => !blocked.has(Number(f.id)) && Number(f.id) !== Number(group.section.parent_id))
                                      .map((f) => (
                                        <option key={f.id} value={f.id}>
                                          📁 جوه {f.path}
                                        </option>
                                      ));
                                  })()}
                                </select>
                              )}
                              <button type="button" title="تغيير الاسم" style={iconBtn} onClick={() => renameSection(group.section)}>
                                <Edit3 size={14} />
                              </button>
                              <button type="button" title="حذف الفولدر" style={{ ...iconBtn, color: 'var(--red-text)' }} onClick={() => deleteSection(group.section)}>
                                <Trash2 size={14} />
                              </button>
                            </div>
                          )}
                          {!group.section && allGroups.some((g) => g.section) && group.lessons.length > 0 && (
                            <div style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--muted)', marginBottom: '0.45rem' }}>بدون فولدر</div>
                          )}
                          {group.lessons.length === 0 ? (
                            group.section && (
                              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--muted)' }}>
                                {group.hasChildren
                                  ? 'مفيش دروس هنا مباشرة — المحتوى في الفولدرات اللي جواه.'
                                  : 'الفولدر فاضي — اختاره فوق في «الدروس الجديدة هتتضاف في» وضيف فيديوهات أو ملفات، أو انقل له دروس موجودة، أو اعمل فولدر جواه.'}
                              </p>
                            )
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                              {group.lessons.map((l, idx) => (
                                <div
                                  key={l.id}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '10px',
                                    flexWrap: 'wrap',
                                    padding: '0.65rem 0.85rem',
                                    borderRadius: '12px',
                                    border: '1px solid var(--border-warm)',
                                    background: 'var(--surface)',
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 220px' }}>
                                    <span style={{ color: 'var(--navy-deep)' }}>
                                      {l.type === 'video' ? (
                                        <Video size={18} />
                                      ) : l.type === 'drive' ? (
                                        <HardDrive size={18} color="#166534" />
                                      ) : (
                                        <FileText size={18} color="#9a6e17" />
                                      )}
                                    </span>
                                    <div style={{ minWidth: 0 }}>
                                      <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--navy-deep)' }}>
                                        {idx + 1}. {l.title}
                                      </div>
                                      <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                                        {l.type === 'video' ? (
                                          `YouTube ID: ${l.youtube_id}`
                                        ) : l.type === 'drive' ? (
                                          <>
                                            <a href={l.drive_url} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>
                                              {driveContentLabel(l.drive_info, l.drive_url)} ↗
                                            </a>
                                            {l.drive_info?.public === false && (
                                              <span
                                                style={{ color: 'var(--red-text)', fontWeight: 700, marginInlineStart: '6px' }}
                                                title='في درايف: Share ← General access ← "Anyone with the link"'
                                              >
                                                ⚠️ مش متشارك للكل — الطلاب مش هيقدروا يفتحوه
                                              </span>
                                            )}
                                          </>
                                        ) : (
                                          l.pdf_original_name || 'PDF'
                                        )}{' '}
                                        • {l.duration_label}
                                      </div>
                                    </div>
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                    {(courseDetail.sections || []).length > 0 && (
                                      <select
                                        className="input"
                                        title="نقل لفولدر"
                                        style={{ width: 'auto', maxWidth: '150px', padding: '0.3rem 0.5rem', fontSize: '0.78rem' }}
                                        value={group.section ? String(group.section.id) : ''}
                                        onChange={(e) => setLessonFolder(l, e.target.value)}
                                      >
                                        <option value="">بدون فولدر</option>
                                        {folderPaths(courseDetail.sections).map((sec) => (
                                          <option key={sec.id} value={String(sec.id)}>
                                            📁 {sec.path}
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                    <button type="button" title="لفوق" style={iconBtn} disabled={idx === 0} onClick={() => moveLesson(l, 'up')}>
                                      <ArrowUp size={14} />
                                    </button>
                                    <button type="button" title="لتحت" style={iconBtn} disabled={idx === group.lessons.length - 1} onClick={() => moveLesson(l, 'down')}>
                                      <ArrowDown size={14} />
                                    </button>
                                    {l.type === 'video' && (
                                      <button
                                        type="button"
                                        title={l.download_url ? 'لينك التنزيل (متضاف)' : 'إضافة لينك تنزيل'}
                                        style={{ ...iconBtn, color: l.download_url ? '#16a34a' : undefined }}
                                        onClick={() => editDownloadUrl(l)}
                                      >
                                        <Download size={14} />
                                      </button>
                                    )}
                                    <button type="button" onClick={() => deleteLesson(l.id)} className="btn btn-danger btn-sm">
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: STUDENTS MANAGEMENT */}
      {/* TAB: ANALYTICS — who logs in / watches the most */}
      {tab === 'analytics' && (
        <>
          <AdminAnalytics />
          <LoginLog />
        </>
      )}

      {tab === 'students' && students.some((s) => s.download_status === 'pending') && (
        <div className="classic-card" style={{ padding: '1.25rem', marginBottom: '1rem', borderColor: 'var(--tint-amber-border)' }}>
          <h3 className="font-classic" style={{ margin: '0 0 0.3rem', fontSize: '1.2rem', color: 'var(--navy-deep)' }}>
            طلبات إذن التنزيل ({students.filter((s) => s.download_status === 'pending').length})
          </h3>
          <p style={{ margin: '0 0 0.85rem', fontSize: '0.84rem', color: 'var(--muted)' }}>
            لو وافقت، الطالب هيقدر ينزّل الدروس اللي ليها لينك تنزيل في كل الكورسات المشترك فيها.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.75rem' }}>
            {students
              .filter((s) => s.download_status === 'pending')
              .map((s) => (
                <div
                  key={s.id}
                  style={{ border: '1px solid var(--tint-amber-border)', background: 'var(--tint-amber)', borderRadius: '14px', padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}
                >
                  <div>
                    <strong style={{ color: 'var(--navy-deep)' }}>{s.full_name}</strong>
                    <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                      @{s.username}
                      {s.phone ? ` • ${s.phone}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button type="button" onClick={() => setDownloadStatus(s, 'approved')} className="btn btn-sm" style={{ flex: 1, background: '#16a34a', color: '#fff' }}>
                      <CheckCircle2 size={15} />
                      <span>اسمح بالتنزيل</span>
                    </button>
                    <button type="button" onClick={() => setDownloadStatus(s, 'rejected')} className="btn btn-danger btn-sm" style={{ flex: 1 }}>
                      <XCircle size={15} />
                      <span>رفض</span>
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {tab === 'students' && accessRequests.length > 0 && (
        <div className="classic-card" style={{ padding: '1.25rem', marginBottom: '1rem', borderColor: 'var(--tint-blue-border)' }}>
          <h3 className="font-classic" style={{ margin: '0 0 0.85rem', fontSize: '1.2rem', color: 'var(--navy-deep)' }}>
            طلبات تفعيل الكورسات ({accessRequests.length})
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '0.75rem' }}>
            {accessRequests.map((r) => (
              <div
                key={r.id}
                style={{ border: '1px solid var(--tint-blue-border)', background: 'var(--tint-blue-soft)', borderRadius: '14px', padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}
              >
                <div>
                  <strong style={{ color: 'var(--navy-deep)' }}>{r.full_name}</strong>
                  <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                    @{r.username}
                    {r.phone ? ` • ${r.phone}` : ''}
                  </div>
                  <div style={{ marginTop: '6px', fontSize: '0.86rem' }}>
                    عايز يفعّل:{' '}
                    <span style={{ background: 'var(--gold-tint)', color: 'var(--gold-text)', padding: '2px 8px', borderRadius: '8px', fontWeight: 800 }}>
                      {r.course_title}
                    </span>
                  </div>
                  {r.created_at && <div style={{ fontSize: '0.74rem', color: 'var(--muted)', marginTop: '4px' }}>{formatSignupDate(r.created_at)}</div>}
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button type="button" onClick={() => resolveAccessRequest(r, 'approved')} className="btn btn-sm" style={{ flex: 1, background: '#16a34a', color: '#fff' }}>
                    <CheckCircle2 size={15} />
                    <span>قبول وتفعيل</span>
                  </button>
                  <button type="button" onClick={() => resolveAccessRequest(r, 'rejected')} className="btn btn-danger btn-sm" style={{ flex: 1 }}>
                    <XCircle size={15} />
                    <span>رفض</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'students' && (
        <div className="classic-card" style={{ padding: '1.25rem' }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              marginBottom: '1rem',
            }}
          >
            <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: '380px' }}>
              <Search size={16} style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
              <input
                type="text"
                className="input"
                style={{ paddingRight: '2.3rem' }}
                placeholder="ابحث باسم الطالب أو اليوزر أو الهاتف..."
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
              />
            </div>

            <button type="button" onClick={() => openCreateStudent(null)} className="btn btn-gold">
              <UserPlus size={17} />
              <span>إنشاء حساب طالب وباسورد</span>
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '10px',
              alignItems: 'center',
              padding: '0.7rem 0.9rem',
              borderRadius: '12px',
              background: 'var(--tint-green)',
              border: '1px solid var(--tint-green-border)',
              marginBottom: '0.9rem',
              fontWeight: 700,
              fontSize: '0.9rem',
            }}
          >
            <Wallet size={18} color="#16a34a" />
            <span style={{ color: 'var(--green-text)' }}>إجمالي المدفوع: {formatMoney(totalCollected)}</span>
            <span style={{ color: 'var(--muted)', fontWeight: 600 }}>•</span>
            <button
              type="button"
              onClick={() => setStudentFilter('unpaid')}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 700, fontSize: '0.9rem', color: unpaidCount ? 'var(--red-text)' : 'var(--muted)' }}
            >
              {unpaidCount ? `${unpaidCount} طالب لسه مادفعش كورس أو أكتر` : 'كل الطلاب دافعين ✓'}
            </button>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '1rem' }}>
            {[
              ['all', `الكل (${students.length})`],
              ['pending', `بانتظار الموافقة (${pendingCount})`],
              ['approved', 'المقبولين'],
              ['rejected', 'المرفوضين'],
              ['unpaid', `💸 لسه مادفعوش (${unpaidCount})`],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStudentFilter(key)}
                className={studentFilter === key ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}
              >
                {label}
              </button>
            ))}
          </div>

          {filteredStudents.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--muted)', padding: '2rem 0' }}>لا يوجد طلاب مطابقون للبحث.</p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '0.9rem' }}>
              {filteredStudents.map((s) => {
                const enrolledCourses = courses.filter((c) => s.course_ids.includes(c.id));
                const pay = payInfo.get(s.id);
                const paidChip = (cid) => {
                  const p = pay.byCourse.get(Number(cid));
                  return p?.paid ? ` • ✓ ${formatMoney(p.amount)}` : ' • لسه مادفعش';
                };
                return (
                  <div
                    key={s.id}
                    style={{
                      border: '1px solid var(--border-warm)',
                      borderRadius: '16px',
                      padding: '1rem',
                      background: approvalOf(s) === 'pending' ? 'var(--tint-amber)' : 'var(--surface-warm)',
                      borderColor: approvalOf(s) === 'pending' ? 'var(--tint-amber-border)' : undefined,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '0.75rem',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <strong style={{ fontSize: '1rem', color: 'var(--navy-deep)' }}>{s.full_name}</strong>
                        <span
                          style={{
                            fontSize: '0.73rem',
                            fontWeight: 700,
                            padding: '2px 9px',
                            borderRadius: '999px',
                            background: approvalOf(s) === 'pending' ? 'var(--tint-amber)' : s.is_active && approvalOf(s) === 'approved' ? 'var(--tint-green)' : 'var(--tint-red)',
                            color: approvalOf(s) === 'pending' ? 'var(--amber-text)' : s.is_active && approvalOf(s) === 'approved' ? 'var(--green-text)' : 'var(--red-text)',
                          }}
                        >
                          {approvalOf(s) === 'pending' ? 'بانتظار الموافقة' : approvalOf(s) === 'rejected' ? 'مرفوض' : s.is_active ? 'نشط' : 'موقوف'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.83rem', color: 'var(--muted)', marginTop: '3px' }}>
                        اسم المستخدم: <strong style={{ color: 'var(--navy-deep)' }}>@{s.username}</strong>
                        {s.phone ? ` • ${s.phone}` : ''}
                      </div>
                      {approvalOf(s) !== 'approved' && s.created_at && (
                        <div style={{ fontSize: '0.76rem', color: 'var(--muted)', marginTop: '3px' }}>
                          سجّل في: {formatSignupDate(s.created_at)}
                        </div>
                      )}
                      {s.notes && (
                        <div style={{ fontSize: '0.78rem', color: 'var(--bronze-text)', marginTop: '5px', background: 'var(--bg-ivory)', borderRadius: '8px', padding: '4px 8px' }}>
                          {s.notes}
                        </div>
                      )}

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '0.6rem' }}>
                        {enrolledCourses.length === 0 && !(s.section_ids || []).length ? (
                          <span style={{ fontSize: '0.76rem', color: 'var(--amber-text)' }}>غير مشترك في أي كورس</span>
                        ) : (
                          enrolledCourses.map((c) => (
                            <button
                              type="button"
                              key={c.id}
                              onClick={() => openPayEdit(s)}
                              title="دوس عشان تحدد دفع ولا لا"
                              style={{
                                border: 'none',
                                cursor: 'pointer',
                                fontFamily: 'inherit',
                                fontSize: '0.73rem',
                                background: pay.byCourse.get(Number(c.id))?.paid ? 'var(--tint-green)' : 'var(--tint-red)',
                                color: pay.byCourse.get(Number(c.id))?.paid ? 'var(--green-text)' : 'var(--red-text)',
                                padding: '2px 8px',
                                borderRadius: '8px',
                                fontWeight: 700,
                              }}
                            >
                              {c.title}
                              {paidChip(c.id)}
                            </button>
                          ))
                        )}
                        {studentFolderLabels(s, courses, allFolders).map((label) => (
                          <span
                            key={label}
                            title="فولدر مفعّل للطالب (مش الكورس كامل)"
                            style={{ fontSize: '0.73rem', background: 'var(--tint-green)', color: 'var(--green-text)', padding: '2px 8px', borderRadius: '8px', fontWeight: 700 }}
                          >
                            📁 {label}
                          </span>
                        ))}
                      </div>
                      {studentCourseIds(s, allFolders).length > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '0.5rem', fontSize: '0.84rem', fontWeight: 800 }}>
                          <Wallet size={15} color="#16a34a" />
                          <span style={{ color: 'var(--green-text)' }}>الإجمالي: {formatMoney(pay.total)}</span>
                          {pay.unpaidCourseIds.length > 0 && (
                            <span style={{ color: 'var(--red-text)', fontWeight: 700 }}>• لسه مادفعش {pay.unpaidCourseIds.length} كورس</span>
                          )}
                        </div>
                      )}
                      {studentCourseIds(s, allFolders).length > 0 &&
                        (payEdit?.id === s.id ? (
                          <div style={{ marginTop: '0.6rem', padding: '0.7rem', borderRadius: '12px', border: '1px solid var(--tint-green-border)', background: 'var(--bg-ivory)' }}>
                            <StudentPaymentsEditor
                              courses={courses}
                              courseIds={studentCourseIds(s, allFolders)}
                              value={payEdit.payments}
                              onChange={(payments) => setPayEdit({ id: s.id, payments })}
                            />
                            <div style={{ display: 'flex', gap: '6px', marginTop: '0.6rem' }}>
                              <button type="button" disabled={payBusy} onClick={() => savePayEdit(s)} className="btn btn-sm" style={{ flex: 1, background: '#16a34a', color: '#fff' }}>
                                {payBusy ? 'جاري الحفظ…' : 'حفظ الدفع'}
                              </button>
                              <button type="button" disabled={payBusy} onClick={() => setPayEdit(null)} className="btn btn-outline btn-sm" style={{ flex: 1 }}>
                                إلغاء
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openPayEdit(s)}
                            className="btn btn-sm"
                            style={{ width: '100%', marginTop: '0.6rem', background: 'var(--tint-green)', color: 'var(--green-text)', border: '1px solid var(--tint-green-border)', fontWeight: 800 }}
                          >
                            <Wallet size={15} /> تحديد الدفع (دفع ولا لا)
                          </button>
                        ))}
                    </div>

                    {approvalOf(s) !== 'approved' && (
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          onClick={() => setApproval(s, 'approved')}
                          className="btn btn-sm"
                          style={{ flex: 1, background: '#16a34a', color: '#fff' }}
                        >
                          <CheckCircle2 size={15} />
                          <span>قبول</span>
                        </button>
                        {approvalOf(s) === 'pending' && (
                          <button type="button" onClick={() => setApproval(s, 'rejected')} className="btn btn-danger btn-sm" style={{ flex: 1 }}>
                            <XCircle size={15} />
                            <span>رفض</span>
                          </button>
                        )}
                      </div>
                    )}
                    {approvalOf(s) === 'approved' && (
                      <button
                        type="button"
                        onClick={() => setDownloadStatus(s, s.download_status === 'approved' ? 'none' : 'approved')}
                        className="btn btn-outline btn-sm"
                        style={{ color: s.download_status === 'approved' ? 'var(--green-text)' : 'var(--muted)' }}
                        title="إذن تنزيل الفيديوهات والملفات اللي ليها لينك تنزيل"
                      >
                        <Download size={14} />
                        <span>{s.download_status === 'approved' ? 'التنزيل مسموح — اضغط للمنع' : 'السماح بالتنزيل'}</span>
                      </button>
                    )}
                    <div style={{ display: 'flex', gap: '6px', borderTop: '1px solid var(--border-warm)', paddingTop: '0.65rem' }}>
                      <button type="button" onClick={() => openEditStudent(s)} className="btn btn-outline btn-sm" style={{ flex: 1 }}>
                        <Edit3 size={14} />
                        <span>تعديل / باسورد</span>
                      </button>
                      <button type="button" onClick={() => deleteStudent(s.id)} className="btn btn-danger btn-sm">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SETTINGS & SUPABASE INFO */}
      {tab === 'settings' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.1rem' }}>
          <form onSubmit={saveSettings} className="classic-card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <h3 className="font-classic" style={{ margin: 0, fontSize: '1.3rem', color: 'var(--navy-deep)' }}>
              إعدادات المنصة والتواصل
            </h3>
            <div>
              <label className="field-label">اسم المنصة</label>
              <input
                type="text"
                className="input"
                value={settingsForm.platform_name || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, platform_name: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">اسم المعلم</label>
              <input
                type="text"
                className="input"
                value={settingsForm.teacher_name || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, teacher_name: e.target.value })}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.7rem' }}>
              <div>
                <label className="field-label">رقم واتساب المعلم (بالكود الدولي)</label>
                <input
                  type="text"
                  className="input"
                  placeholder="201000000000"
                  value={settingsForm.teacher_whatsapp || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, teacher_whatsapp: e.target.value })}
                />
              </div>
              <div>
                <label className="field-label">هاتف التواصل</label>
                <input
                  type="text"
                  className="input"
                  value={settingsForm.teacher_phone || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, teacher_phone: e.target.value })}
                />
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 700 }}>
              <input
                type="checkbox"
                checked={settingsForm.single_device_lock !== '0'}
                onChange={(e) => setSettingsForm({ ...settingsForm, single_device_lock: e.target.checked ? '1' : '0' })}
              />
              <span>منع فتح نفس حساب الطالب من أكثر من جهاز في وقت واحد</span>
            </label>
            <button type="submit" className="btn btn-primary">
              حفظ الإعدادات
            </button>
          </form>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
            <form onSubmit={changeAdminPassword} className="classic-card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
              <h3 className="font-classic" style={{ margin: 0, fontSize: '1.3rem', color: 'var(--navy-deep)' }}>
                تغيير كلمة مرور الأدمن
              </h3>
              <input
                type="password"
                className="input"
                placeholder="كلمة المرور الحالية"
                value={passForm.currentPassword}
                onChange={(e) => setPassForm({ ...passForm, currentPassword: e.target.value })}
                required
              />
              <input
                type="password"
                className="input"
                placeholder="كلمة المرور الجديدة (6 أحرف على الأقل)"
                value={passForm.newPassword}
                onChange={(e) => setPassForm({ ...passForm, newPassword: e.target.value })}
                required
              />
              <button type="submit" className="btn btn-outline">
                <KeyRound size={16} />
                <span>تحديث كلمة المرور</span>
              </button>
            </form>

            <div className="classic-card" style={{ padding: '1.25rem', background: 'var(--surface-warm)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: 'var(--navy-deep)', marginBottom: '0.45rem' }}>
                <Database size={18} color="#c4963a" />
                <span>حالة ربط Supabase</span>
              </div>
              <p style={{ margin: '0 0 0.6rem', fontSize: '0.86rem', color: 'var(--muted)' }}>
                الوضع الحالي: <strong>{stats.provider === 'supabase' ? 'متصل بـ Supabase' : 'SQLite محلي للمعاينة'}</strong>
              </p>
              {stats.provider === 'supabase' ? (
                <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--muted)', lineHeight: 1.75 }}>
                  بعد أي تحديث جديد للمنصة شغّل ملف <code>supabase/schema.sql</code> تاني في SQL Editor — آمن ومش بيمسح بيانات.
                </p>
              ) : (
              <ol style={{ margin: 0, paddingRight: '1.1rem', fontSize: '0.83rem', color: 'var(--muted)', lineHeight: 1.75 }}>
                <li>أنشئ مشروعاً في Supabase ثم نفّذ ملف <code>supabase/schema.sql</code> في SQL Editor.</li>
                <li>أضف <code>SUPABASE_URL</code> و <code>SUPABASE_SERVICE_ROLE_KEY</code> في ملف <code>.env</code>.</li>
                <li>أعد تشغيل السيرفر ليعمل تلقائياً مع قاعدة بيانات وتخزين Supabase المحمي.</li>
              </ol>
              )}
            </div>
          </div>
          <TelegramPanel showToast={showToast} />
          <YoutubeLinksPanel courses={courses} folders={allFolders} />
        </div>
      )}

      {tab === 'editors' && (
        <div style={{ maxWidth: '900px' }}>
          <EditorsPanel showToast={showToast} />
        </div>
      )}

      {/* COURSE MODAL */}
      <Modal
        open={courseModalOpen}
        onClose={() => setCourseModalOpen(false)}
        title={editingCourse ? 'تعديل الكورس' : 'إضافة كورس جديد'}
      >
        <form onSubmit={saveCourse} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
          <div>
            <label className="field-label">اسم الكورس</label>
            <input
              type="text"
              className="input"
              value={courseForm.title}
              onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
              required
            />
          </div>
          <div>
            <label className="field-label">عنوان فرعي مختصر</label>
            <input
              type="text"
              className="input"
              value={courseForm.subtitle}
              onChange={(e) => setCourseForm({ ...courseForm, subtitle: e.target.value })}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.7rem' }}>
            <div>
              <label className="field-label">التصنيف</label>
              <input
                type="text"
                className="input"
                value={courseForm.category}
                onChange={(e) => setCourseForm({ ...courseForm, category: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">لون الغلاف الكلاسيكي</label>
              <select
                className="input"
                value={courseForm.cover_theme}
                onChange={(e) => setCourseForm({ ...courseForm, cover_theme: e.target.value })}
              >
                <option value="navy">كحلي ملكي</option>
                <option value="emerald">أخضر زمردي</option>
                <option value="burgundy">عنابي كلاسيكي</option>
                <option value="bronze">برونزي دافئ</option>
              </select>
            </div>
          </div>
          <div>
            <label className="field-label">صورة غلاف الكورس (اختياري — ارفع صورة أو ضع رابطاً)</label>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="text"
                className="input"
                style={{ flex: 1 }}
                placeholder="/images/courses/dsp.jpg"
                value={courseForm.cover_image}
                onChange={(e) => setCourseForm({ ...courseForm, cover_image: e.target.value })}
              />
              <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={15} />
                <span>{uploadingCover ? 'جاري الرفع...' : 'رفع صورة'}</span>
                <input type="file" accept="image/*" onChange={handleCoverUpload} style={{ display: 'none' }} />
              </label>
            </div>
          </div>
          <div>
            <label className="field-label">وصف الكورس</label>
            <textarea
              className="input"
              rows={3}
              value={courseForm.description}
              onChange={(e) => setCourseForm({ ...courseForm, description: e.target.value })}
            />
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem', fontWeight: 700 }}>
            <input
              type="checkbox"
              checked={courseForm.is_published}
              onChange={(e) => setCourseForm({ ...courseForm, is_published: e.target.checked })}
            />
            <span>نشر الكورس في الواجهة</span>
          </label>
          <button type="submit" className="btn btn-primary">
            {editingCourse ? 'حفظ التعديلات' : 'إنشاء الكورس'}
          </button>
        </form>
      </Modal>

      {/* STUDENT MODAL */}
      <Modal
        open={studentModalOpen}
        onClose={() => setStudentModalOpen(false)}
        title={editingStudent ? 'تعديل حساب الطالب' : 'إنشاء حساب طالب جديد'}
        subtitle="أنت فقط من يملك صلاحية إنشاء الحسابات وتحديد الكورسات"
      >
        <form onSubmit={saveStudent} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
          <div>
            <label className="field-label">اسم الطالب (يظهر كعلامة مائية على الفيديو والـ PDF)</label>
            <input
              type="text"
              className="input"
              value={studentForm.full_name}
              onChange={(e) => setStudentForm({ ...studentForm, full_name: e.target.value })}
              required
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.7rem' }}>
            <div>
              <label className="field-label">اسم المستخدم للدخول</label>
              <input
                type="text"
                className="input"
                value={studentForm.username}
                disabled={Boolean(editingStudent)}
                onChange={(e) => setStudentForm({ ...studentForm, username: e.target.value.replace(/\s+/g, '') })}
                required
              />
            </div>
            <div>
              <label className="field-label">رقم الهاتف / الواتساب</label>
              <input
                type="tel"
                className="input"
                value={studentForm.phone}
                onChange={(e) => setStudentForm({ ...studentForm, phone: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="field-label">
              {editingStudent ? 'كلمة مرور جديدة (اتركها فارغة للإبقاء على الحالية)' : 'كلمة المرور'}
            </label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                className="input"
                value={studentForm.password}
                onChange={(e) => setStudentForm({ ...studentForm, password: e.target.value })}
                required={!editingStudent}
              />
              <button
                type="button"
                onClick={() => setStudentForm({ ...studentForm, password: generatePassword(8) })}
                className="btn btn-outline btn-sm"
                title="توليد كلمة مرور عشوائية"
              >
                <RefreshCw size={15} />
                <span>توليد</span>
              </button>
            </div>
          </div>

          <div>
            <label className="field-label">الكورسات المفعلة للطالب</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '150px', overflowY: 'auto' }}>
              {courses.map((c) => (
                <label
                  key={c.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '0.45rem 0.65rem',
                    borderRadius: '10px',
                    border: '1px solid var(--border-warm)',
                    cursor: 'pointer',
                    fontSize: '0.88rem',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={studentForm.course_ids.includes(c.id)}
                    onChange={() => toggleStudentCourse(c.id)}
                  />
                  <span>{c.title}</span>
                </label>
              ))}
            </div>
          </div>

          <StudentFolderPicker
            courses={courses}
            folders={allFolders}
            courseIds={studentForm.course_ids}
            value={studentForm.section_ids}
            onChange={(ids) => setStudentForm((prev) => ({ ...prev, section_ids: ids }))}
          />

          <StudentPaymentsEditor
            courses={courses}
            courseIds={studentCourseIds(studentForm, allFolders)}
            value={studentForm.payments}
            onChange={(payments) => setStudentForm((prev) => ({ ...prev, payments }))}
          />

          {editingStudent && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem', fontWeight: 700 }}>
              <input
                type="checkbox"
                checked={studentForm.is_active}
                onChange={(e) => setStudentForm({ ...studentForm, is_active: e.target.checked })}
              />
              <span>الحساب نشط (إلغاء التحديد يوقف دخول الطالب فوراً)</span>
            </label>
          )}

          <button type="submit" className="btn btn-primary">
            <ShieldCheck size={17} />
            <span>{editingStudent ? 'حفظ التعديلات' : 'إنشاء الحساب وتجهيز الإرسال'}</span>
          </button>
        </form>
      </Modal>

      {/* SHARE CREDENTIALS MODAL */}
      <Modal
        open={Boolean(shareCreds)}
        onClose={() => setShareCreds(null)}
        title="بيانات دخول الطالب جاهزة للإرسال"
        subtitle="انسخ الرسالة أو أرسلها مباشرة عبر واتساب للطالب"
      >
        {shareCreds && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <pre
              style={{
                margin: 0,
                padding: '1rem',
                borderRadius: '14px',
                background: 'var(--bg-ivory)',
                border: '1px solid var(--border-warm)',
                whiteSpace: 'pre-wrap',
                fontFamily: 'inherit',
                fontSize: '0.88rem',
                lineHeight: 1.75,
                color: 'var(--navy-deep)',
              }}
            >
              {buildCredentialsMessage(shareCreds)}
            </pre>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" onClick={copyCredsMessage} className="btn btn-primary" style={{ flex: 1 }}>
                {copied ? <Check size={16} /> : <Copy size={16} />}
                <span>{copied ? 'تم النسخ!' : 'نسخ الرسالة'}</span>
              </button>
              {shareCreds.phone && (
                <a
                  href={`https://wa.me/${shareCreds.phone.replace(/[^0-9]/g, '').replace(/^0/, '20')}?text=${encodeURIComponent(
                    buildCredentialsMessage(shareCreds)
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-emerald"
                  style={{ flex: 1 }}
                >
                  <MessageCircle size={16} />
                  <span>إرسال عبر واتساب</span>
                </a>
              )}
            </div>
          </div>
        )}
      </Modal>

      <style>{`
        .admin-courses-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 1.15rem;
        }
        @media (min-width: 920px) {
          .admin-courses-grid {
            grid-template-columns: minmax(280px, 0.9fr) minmax(0, 1.7fr);
          }
        }
      `}</style>
    </motion.div>
  );
}

function KpiCard({ icon, label, value, accent }) {
  return (
    <div className="classic-card" style={{ padding: '1rem 1.15rem', display: 'flex', alignItems: 'center', gap: '12px' }}>
      <div
        style={{
          width: '44px',
          height: '44px',
          borderRadius: '12px',
          background: accent,
          color: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {icon}
      </div>
      <div>
        <div style={{ fontSize: '0.8rem', color: 'var(--muted)', fontWeight: 600 }}>{label}</div>
        <div className="font-classic" style={{ fontSize: '1.65rem', fontWeight: 700, color: 'var(--navy-deep)', lineHeight: 1.1 }}>
          {value}
        </div>
      </div>
    </div>
  );
}

function TabButton({ active, onClick, icon, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}`}
      style={{ flexShrink: 0 }}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

const iconBtn = {
  background: 'var(--bg-ivory)',
  border: '1px solid var(--border-warm)',
  borderRadius: '8px',
  width: '28px',
  height: '28px',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  color: 'var(--navy-deep)',
};

// SQLite stores "YYYY-MM-DD HH:MM:SS" (UTC, no zone); Supabase returns ISO with a zone.
function formatSignupDate(value) {
  const str = String(value);
  const date = new Date(str.includes('T') ? str : `${str.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? str : date.toLocaleString('ar-EG');
}

// Admin view of a course's lessons: "بدون فولدر" first, then every folder in tree order
// (folders inside folders are indented; empty ones are shown too, so they can be filled).
function adminLessonGroups(course) {
  const lessons = course?.lessons || [];
  const tree = folderPaths(course?.sections);
  const known = new Set(tree.map((sec) => Number(sec.id)));
  const siblingsOf = (sec) => tree.filter((x) => x.parent === sec.parent);
  return [
    { key: 'none', section: null, depth: 0, lessons: lessons.filter((l) => !l.section_id || !known.has(Number(l.section_id))) },
    ...tree.map((sec) => {
      const sibs = siblingsOf(sec);
      return {
        key: `s${sec.id}`,
        section: sec,
        depth: sec.depth,
        parentPath: sec.path.split(' › ').slice(0, -1).join(' › '),
        first: sibs[0]?.id === sec.id,
        last: sibs[sibs.length - 1]?.id === sec.id,
        hasChildren: tree.some((x) => x.parent === Number(sec.id)),
        lessons: lessons.filter((l) => Number(l.section_id) === Number(sec.id)),
      };
    }),
  ];
}

// "Course › Week 1 › lec" for every folder opened for a student
function studentFolderLabels(student, courses, folders) {
  const ids = new Set((student.section_ids || []).map(Number));
  if (!ids.size) return [];
  const out = [];
  for (const c of courses) {
    for (const f of folderPaths(folders.filter((x) => Number(x.course_id) === Number(c.id)))) {
      if (ids.has(Number(f.id))) out.push(`${c.title} › ${f.path}`);
    }
  }
  return out;
}
