export type StaffRole = 'admin' | 'guru' | 'operator';

export type OperatorFeatureKey =
  | 'master_classes'
  | 'master_subjects'
  | 'master_students'
  | 'master_merge'
  | 'teacher_classes'
  | 'report_card_formats'
  | 'excel_formats'
  | 'exam_schedules'
  | 'grading_policy'
  | 'grading_lock_overrides'
  | 'global_history'
  | 'manage_accounts'
  | 'db_monitor'
  | 'send_notifications';

export interface OperatorFeatureOption {
  key: OperatorFeatureKey;
  label: string;
  shortLabel: string;
  description: string;
  group: 'master' | 'admin_tools';
}

export const ALL_OPERATOR_FEATURES: OperatorFeatureKey[] = [
  'master_classes',
  'master_subjects',
  'master_students',
  'master_merge',
  'teacher_classes',
  'report_card_formats',
  'excel_formats',
  'exam_schedules',
  'grading_policy',
  'grading_lock_overrides',
  'global_history',
  'manage_accounts',
  'db_monitor',
  'send_notifications',
];

export const DEFAULT_OPERATOR_FEATURES: OperatorFeatureKey[] = [
  'master_classes',
  'master_subjects',
  'master_students',
  'master_merge',
];

export const OPERATOR_FEATURE_OPTIONS: OperatorFeatureOption[] = [
  {
    key: 'master_classes',
    label: 'Data Induk Kelas & Jurusan',
    shortLabel: 'Kelas Induk',
    description: 'Tambah, ubah, dan hapus daftar kelas induk serta jurusan sekolah.',
    group: 'master',
  },
  {
    key: 'master_subjects',
    label: 'Data Induk Mata Pelajaran',
    shortLabel: 'Mapel Induk',
    description: 'Kelola daftar mata pelajaran induk beserta KKM dan kategori B5.',
    group: 'master',
  },
  {
    key: 'master_students',
    label: 'Data Induk Siswa & Naik Kelas',
    shortLabel: 'Siswa Induk',
    description: 'Kelola daftar siswa induk, impor massal, serta kenaikan kelas.',
    group: 'master',
  },
  {
    key: 'master_merge',
    label: 'Aturan Gabung Siswa',
    shortLabel: 'Gabung Siswa',
    description: 'Atur penggabungan daftar siswa lintas kelas/jurusan pada mapel tertentu.',
    group: 'master',
  },
  {
    key: 'teacher_classes',
    label: 'Data Kelas & Mapel Guru',
    shortLabel: 'Kelas Guru',
    description: 'Melihat direktori seluruh kelas kerja dan mapel yang dikelola para guru.',
    group: 'admin_tools',
  },
  {
    key: 'report_card_formats',
    label: 'Kelola Format Nilai Rapor Sekolah',
    shortLabel: 'Format Rapor',
    description: 'Buat, sunting, dan publikasikan format tabel Nilai Rapor resmi sekolah.',
    group: 'admin_tools',
  },
  {
    key: 'excel_formats',
    label: 'Kelola Format Ekspor Excel Sekolah',
    shortLabel: 'Format Excel',
    description: 'Unggah, petakan kolom, dan publikasikan template Excel resmi sekolah.',
    group: 'admin_tools',
  },
  {
    key: 'exam_schedules',
    label: 'Jadwal Asesmen Susulan & Remedial',
    shortLabel: 'Jadwal Susulan',
    description: 'Atur jadwal UTS/UAS serta aktivasi paket Asesmen Susulan & Remedial.',
    group: 'admin_tools',
  },
  {
    key: 'grading_policy',
    label: 'Dasbor Kebijakan Penilaian',
    shortLabel: 'Kebijakan Nilai',
    description: 'Atur kunci asesmen, batas hari keterlambatan, dan rentang nilai susulan/remedial.',
    group: 'admin_tools',
  },
  {
    key: 'grading_lock_overrides',
    label: 'Buka Kunci Nilai Asesmen Guru',
    shortLabel: 'Buka Kunci Nilai',
    description: 'Beri izin sementara kepada guru terdaftar untuk menginput atau mengedit nilai asesmen yang terkunci.',
    group: 'admin_tools',
  },
  {
    key: 'global_history',
    label: 'Riwayat Aktivitas Semua Pengguna',
    shortLabel: 'Riwayat Global',
    description: 'Melihat log login dan riwayat perubahan data seluruh akun SIAKAD.',
    group: 'admin_tools',
  },
  {
    key: 'manage_accounts',
    label: 'Manajemen Akun Pengguna',
    shortLabel: 'Kelola Akun',
    description: 'Tambah, ubah, dan kelola akun Guru Pengampu dan Operator (non-Admin).',
    group: 'admin_tools',
  },
  {
    key: 'db_monitor',
    label: 'Monitor & Efisiensi Database',
    shortLabel: 'Monitor DB',
    description: 'Pantau statistik pembacaan, penulisan, dan efisiensi penggunaan database.',
    group: 'admin_tools',
  },
  {
    key: 'send_notifications',
    label: 'Kirim Notifikasi & Pengumuman',
    shortLabel: 'Kirim Notifikasi',
    description: 'Membuat, mempublikasikan, dan mengelola pengumuman sistem ke pengguna SIAKAD.',
    group: 'admin_tools',
  },
];

export function sanitizeOperatorFeatures(raw?: unknown): OperatorFeatureKey[] {
  if (!Array.isArray(raw)) return [];
  const validSet = new Set<string>(ALL_OPERATOR_FEATURES);
  const seen = new Set<OperatorFeatureKey>();
  const result: OperatorFeatureKey[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && validSet.has(item)) {
      const key = item as OperatorFeatureKey;
      if (!seen.has(key)) {
        seen.add(key);
        result.push(key);
      }
    }
  }
  return result;
}

export function resolveOperatorFeatures(
  staff?: Pick<StaffAccount, 'role' | 'operatorFeatures'> | null,
): OperatorFeatureKey[] {
  if (!staff || staff.role !== 'operator') return [];
  if (Array.isArray(staff.operatorFeatures)) {
    return sanitizeOperatorFeatures(staff.operatorFeatures);
  }
  return [...DEFAULT_OPERATOR_FEATURES];
}

export interface StaffAccount {
  id: string; // normalized lowercase email
  email: string;
  displayName: string;
  nip: string;
  photoUrl?: string;
  photoCloudinaryPublicId?: string;
  photoDataUrl?: string;
  role: StaffRole;
  active: boolean;
  canAccessAllClasses: boolean;
  allowedClassIds: string[];
  operatorFeatures?: OperatorFeatureKey[];
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type NotificationCategory = 'info' | 'warning' | 'urgent' | 'policy';
export type NotificationTargetAudience = 'all' | 'guru' | 'operator' | 'admin' | 'email';

export interface SystemNotification {
  id: string;
  title: string;
  message: string;
  category: NotificationCategory;
  targetAudience: NotificationTargetAudience;
  targetEmail: string;
  senderUid: string;
  senderEmail: string;
  senderName: string;
  senderRole: StaffRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserNotificationReadState {
  userId: string;
  readIds: string[];
  updatedAt?: unknown;
}

export type AcademicSemester = 'Ganjil' | 'Genap';

export type GradeLevel = 'X' | 'XI' | 'XII' | 'Lainnya';

export interface MasterMajor {
  id: string;
  name: string;
  code: string;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MasterSubject {
  id: string;
  name: string;
  isVocationalB5: boolean;
  defaultKkm: number;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MasterClass {
  id: string;
  name: string;
  gradeLevel: GradeLevel;
  majorId: string;
  majorName: string;
  academicYear?: string;
  semester?: AcademicSemester;
  homeroomTeacher: string;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MasterStudent {
  id: string;
  masterClassId: string;
  gradeLevel: GradeLevel;
  majorId: string;
  majorName: string;
  nextMajorId?: string;
  nextMajorName?: string;
  nis: string;
  name: string;
  gender: 'L' | 'P';
  orderIndex: number;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MasterStudentMergeRule {
  id: string;
  targetMasterClassId: string;
  targetMasterClassName: string;
  masterSubjectId: string;
  masterSubjectName: string;
  sourceMasterClassIds: string[];
  sourceMajorIds: string[];
  applyToSourceClasses: boolean;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserLastContext {
  userId: string;
  lastClassId: string;
  lastSubjectId: string;
  subjectByClass: Record<string, string>;
  clientUpdatedAt: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SchoolClass {
  id: string;
  name: string;
  academicYear: string;
  semester?: AcademicSemester;
  gradeLevel?: GradeLevel;
  majorId?: string;
  majorName?: string;
  masterClassId?: string;
  homeroomTeacher: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Student {
  id: string;
  classId: string;
  nis: string;
  name: string;
  gender: 'L' | 'P';
  orderIndex: number;
  className?: string;
  majorId?: string;
  majorName?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Subject {
  id: string;
  classId: string;
  name: string;
  teacherEmail: string;
  teacherName: string;
  kkm: number;
  shortId?: string;
  masterSubjectId?: string;
  isVocationalB5?: boolean;
  majorId?: string;
  majorName?: string;
  mergedMasterClassIds?: string[];
  combinedWeights?: CombinedWeights;
  nonTestSource?: NonTestSourceType;
  nonTestActivityIds?: string[];
  reportFormatId?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Chapter {
  id: string;
  classId: string;
  subjectId: string;
  title: string;
  learningObjective: string;
  orderIndex: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ActivityCategory = 'chapter_activity' | 'mid_semester' | 'semester';

export type AssessmentCategory = 'formatif' | 'sumatif';

export type ActivityType =
  | 'Ulangan Harian'
  | 'Tugas Individu'
  | 'Tugas Kelompok'
  | 'Tanya Jawab'
  | 'Tugas Praktik'
  | 'Lain-lain'
  | 'Mid Semester'
  | 'Semester';

export const CHAPTER_ACTIVITY_TYPES: ActivityType[] = [
  'Tugas Individu',
  'Tugas Kelompok',
  'Tanya Jawab',
  'Tugas Praktik',
  'Lain-lain',
];

export const SUMATIF_CHAPTER_ACTIVITY_TYPES: ActivityType[] = [
  'Ulangan Harian',
  ...CHAPTER_ACTIVITY_TYPES,
];

export type SumatifScope = 'lingkup_materi' | 'akhir_semester';

export interface LearningActivity {
  id: string;
  classId: string;
  subjectId: string;
  chapterId: string;
  category: ActivityCategory;
  assessmentCategory?: AssessmentCategory;
  sumatifScope?: SumatifScope;
  objectiveIndex?: number;
  objectiveText?: string;
  title: string;
  date: string; // YYYY-MM-DD
  dayName: string;
  activityType: ActivityType;
  customTypeLabel: string;
  docText: string;
  hasPhoto: boolean;
  hasDocFile?: boolean;
  hasLink?: boolean;
  orderIndex: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type StorageProviderKind = 'firestore' | 'cloudinary';

export interface ActivityDocumentation {
  activityId: string;
  docText: string;
  docPhotoDataUrl: string;
  docPhotoOriginalSize?: number;
  docPhotoCompressedSize?: number;
  docPhotoStorageProvider?: StorageProviderKind;
  docPhotoCloudinaryPublicId?: string;
  docPhotoCloudinaryVersion?: number;
  docPhotoCloudinaryFormat?: string;
  docPhotoMimeType?: string;
  docFileName?: string;
  docFileMimeType?: string;
  docFileOriginalSize?: number;
  docFileStoredSize?: number;
  docFileEncoding?: 'none' | 'gzip';
  docFileChunkCount?: number;
  docFileStorageProvider?: StorageProviderKind;
  docFileCloudinaryPublicId?: string;
  docFileCloudinaryVersion?: number;
  docFileCloudinaryFormat?: string;
  docLinkUrl?: string;
  docLinkTitle?: string;
  docLinkDescription?: string;
  docLinkImage?: string;
  docLinkSiteName?: string;
  updatedBy: string;
}

export type SpecialAssessmentKind = 'susulan' | 'remedial_mid' | 'remedial_sem';

export interface StudentGradeSpecialEntry {
  kind: SpecialAssessmentKind;
  originalScore: number | null;
  appliedScore: number;
  updatedAtIso: string;
}

export interface StudentGradeRecord {
  studentId: string;
  scores: Record<string, number | null>;
  remedialMeta?: Record<string, StudentGradeSpecialEntry>;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExamRemedialSettings {
  id: string; // 'exam_remedial_schedule'
  enabled: boolean;
  midExamStartDate: string; // '' or YYYY-MM-DD
  midExamEndDate: string; // '' or YYYY-MM-DD
  semExamStartDate: string; // '' or YYYY-MM-DD
  semExamEndDate: string; // '' or YYYY-MM-DD
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GradingPolicySettings {
  id: string; // 'grading_policy'
  lockEnabled: boolean; // true = enforce late max score caps & past-deadline edit lock for teachers
  maxLateDays: number; // configurable 1..30 days (default 3)
  lateDayMaxScores: number[]; // length === maxLateDays; index 0 = H+1, index 1 = H+2, ...
  lateDay1MaxScore: number; // backward-compatible mirror of lateDayMaxScores[0]
  lateDay2MaxScore: number; // backward-compatible mirror of lateDayMaxScores[1]
  lateDay3MaxScore: number; // backward-compatible mirror of lateDayMaxScores[2]
  susulanMinScore: number; // default 75 (0..100)
  susulanMaxScore: number; // default 80 (0..100)
  remedialMaxScore: number; // default 75 (0..100)
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GradingLockOverride {
  id: string;
  teacherEmail: string;
  teacherName: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  activityId: string;
  activityTitle: string;
  activityDate: string; // YYYY-MM-DD
  durationMinutes: number;
  durationLabel: string;
  expiresAtMs: number;
  active: boolean;
  grantedByUid: string;
  grantedByName: string;
  grantedByEmail: string;
  note: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AttendanceStatus = 'H' | 'I' | 'S' | 'A' | 'B';

export interface AttendanceSession {
  id: string;
  classId: string;
  subjectId: string;
  meetingNumber: number;
  date: string; // YYYY-MM-DD
  dayName: string;
  topic: string;
  records: Record<string, AttendanceStatus>;
  notes?: Record<string, string>;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AttendanceLabel =
  | 'Sangat Rajin'
  | 'Rajin'
  | 'Cukup'
  | 'Malas'
  | 'Sangat Malas'
  | 'Belum Ada Data';

export interface AttendanceSummary {
  hadir: number;
  izin: number;
  sakit: number;
  alpa: number;
  bolos: number;
  totalMeetings: number;
  score: number | null;
  label: AttendanceLabel;
}

export type ExcelMappingKind =
  | 'single_subject'
  | 'col_series'
  | 'row_series'
  | 'combined_bab';

export type TeacherNonTestSourceType =
  | 'sumatif_lm_practice_avg'
  | 'formatif_practice_avg'
  | 'manual_activities'
  | 'empty';

export type NonTestSourceType =
  | TeacherNonTestSourceType
  | 'practice_avg'
  | 'other_avg'
  | 'attendance_score'
  | 'both_avg';

export interface ExcelColumnMapping {
  id: string;
  dataKey: string;
  label: string;
  excelColumn: string; // e.g., 'D', 'E' (for table / series start column)
  targetCell: string; // e.g., 'G14' (for single_cells / start cell)
  studentId?: string; // legacy compatibility
  sheetName?: string;
  mappingKind?: ExcelMappingKind;
  startRow?: number;
  headerRow?: number;
  valueStartRow?: number;
  colStep?: number;
  nonTestSource?: NonTestSourceType;
  matchByColumn?: string;
  decimalPlaces?: number | null; // null/undefined = otomatis; 0, 1, 2, 3 = jumlah angka di belakang koma
  chapterIndex?: number; // 0-based chapter index for chapter-specific averages
  manualValue?: string; // fixed manual text/number value
  formulaExpression?: string; // custom math expression evaluated per student
}

export function formatBabText(text: string): string {
  return (text || '').replace(/\bBAB(?=\s|\d|:|\.|–|—|-|$)/g, 'Bab');
}

export function stripBabPrefix(title: string): string {
  const trimmed = formatBabText(title.trim());
  const stripped = trimmed
    .replace(/^bab\s*(?:[ivxlcdm]+|\d+)?\s*[:.\-–—]?\s*/i, '')
    .trim();
  return formatBabText(stripped || trimmed);
}

export function parseLearningObjectives(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^(?:[-•*]\s+|\d+[.)]\s+)/, '').trim())
    .filter((line) => line.length > 0);
}

export function formatAcademicYearWithSemester(
  academicYear?: string,
  semester?: AcademicSemester | string,
): string {
  const year = (academicYear || '').trim();
  if (!year) return semester ? `Semester ${semester}` : '';
  if (/ganjil|genap/i.test(year)) return year;
  if (semester === 'Ganjil' || semester === 'Genap') {
    return `${year} - Semester ${semester}`;
  }
  return year;
}

export function getDefaultAcademicPeriod(date: Date = new Date()): {
  academicYear: string;
  semester: AcademicSemester;
} {
  const year = date.getFullYear();
  const month = date.getMonth() + 1; // 1..12
  if (month >= 7) {
    return {
      academicYear: `${year}/${year + 1}`,
      semester: 'Ganjil',
    };
  }
  return {
    academicYear: `${year - 1}/${year}`,
    semester: 'Genap',
  };
}

export function isGradeXClass(cls?: Pick<SchoolClass, 'gradeLevel' | 'name'> | null): boolean {
  if (!cls) return false;
  if (cls.gradeLevel === 'X') return true;
  if (cls.gradeLevel && cls.gradeLevel !== 'Lainnya') return false;
  return /^(?:kelas\s+)?(?:x|10)(?:\b|[\s\-_/])/i.test(cls.name.trim());
}

export function isVocationalB5Subject(sub?: Pick<Subject, 'isVocationalB5' | 'name'> | null): boolean {
  if (!sub) return false;
  if (sub.isVocationalB5) return true;
  return /pilihan\s+kejuruan|\bb5\b|mapel\s+kejuruan/i.test(sub.name.trim());
}

export function isGeneralMajorClass(
  cls?: Pick<MasterClass, 'majorId' | 'majorName'> | Pick<SchoolClass, 'majorId' | 'majorName'> | null,
): boolean {
  if (!cls) return false;
  const mId = (cls.majorId || '').trim();
  const mName = (cls.majorName || '').trim();
  return (!mId && !mName) || /^umum$/i.test(mName);
}

export type OtoTrackCode = 'TKR' | 'TAB';

export const OTO_TRACK_CODES: OtoTrackCode[] = ['TKR', 'TAB'];

export function isGradeXOtoClass(
  cls?: Pick<MasterClass, 'gradeLevel' | 'name' | 'majorId' | 'majorName'> | null,
  majorMap?: Record<string, MasterMajor>,
): boolean {
  if (!cls || cls.gradeLevel !== 'X') return false;
  const linkedMajor = cls.majorId ? majorMap?.[cls.majorId] : undefined;
  const tokens = [
    cls.name || '',
    cls.majorName || '',
    linkedMajor?.code || '',
    linkedMajor?.name || '',
  ].join(' ');
  return /\boto\b|otomotif/i.test(tokens);
}

export function resolveOtoTrackCode(
  input?:
    | string
    | {
        code?: string;
        name?: string;
        majorName?: string;
        nextMajorId?: string;
        nextMajorName?: string;
      }
    | null,
): OtoTrackCode | null {
  if (!input) return null;
  const text =
    typeof input === 'string'
      ? input
      : [
          input.code || '',
          input.name || '',
          input.majorName || '',
          input.nextMajorName || '',
          input.nextMajorId || '',
        ].join(' ');
  if (/\btkr\b|tkro|kendaraan\s+ringan/i.test(text)) return 'TKR';
  if (/\btab\b|alat\s+berat/i.test(text)) return 'TAB';
  return null;
}

export function getStudentOtoTrack(
  stu: Pick<MasterStudent, 'nextMajorId' | 'nextMajorName'>,
  majorMap?: Record<string, MasterMajor>,
): OtoTrackCode | null {
  if (stu.nextMajorId && majorMap?.[stu.nextMajorId]) {
    const fromMajor = resolveOtoTrackCode({
      code: majorMap[stu.nextMajorId].code,
      name: majorMap[stu.nextMajorId].name,
    });
    if (fromMajor) return fromMajor;
  }
  return resolveOtoTrackCode({
    nextMajorId: stu.nextMajorId,
    nextMajorName: stu.nextMajorName,
  });
}

function normalizeClassMajorToken(
  cls: Pick<MasterClass, 'name' | 'majorId' | 'majorName'>,
  majorMap?: Record<string, MasterMajor>,
): string {
  const linked = cls.majorId ? majorMap?.[cls.majorId] : undefined;
  const code = (linked?.code || '').trim().toLowerCase();
  if (code) return code;
  const mName = (linked?.name || cls.majorName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (mName) return mName;
  return (cls.name || '')
    .trim()
    .replace(/^(?:kelas\s+)?(?:xii|xi|x|12|11|10)\b[\s\-_/]*/i, '')
    .replace(/\s+(?:\d+|[a-z])$/i, '')
    .trim()
    .toLowerCase();
}

function extractParallelSuffix(className: string): string {
  const match = (className || '').trim().match(/\s+(\d+|[a-z])$/i);
  return match ? match[1].toLowerCase() : '';
}

export function findOtoGradeXITargetClass(
  track: OtoTrackCode,
  activeMasterClasses: MasterClass[],
  majorMap?: Record<string, MasterMajor>,
): MasterClass | null {
  const gradeXI = activeMasterClasses.filter(
    (c) => c.active !== false && c.gradeLevel === 'XI',
  );
  return (
    gradeXI.find((c) => {
      const linked = c.majorId ? majorMap?.[c.majorId] : undefined;
      return (
        resolveOtoTrackCode({
          code: linked?.code,
          name: linked?.name,
          majorName: c.majorName,
        }) === track || resolveOtoTrackCode(c.name) === track
      );
    }) || null
  );
}

export function resolveOtoMajorOption(
  track: OtoTrackCode,
  activeMasterClasses: MasterClass[],
  activeMasterMajors: MasterMajor[],
): {
  track: OtoTrackCode;
  majorId: string;
  majorName: string;
  targetClass: MasterClass | null;
} {
  const majorMap: Record<string, MasterMajor> = {};
  activeMasterMajors.forEach((m) => {
    majorMap[m.id] = m;
  });
  const targetClass = findOtoGradeXITargetClass(track, activeMasterClasses, majorMap);
  const matchedMajor =
    (targetClass?.majorId ? majorMap[targetClass.majorId] : undefined) ||
    activeMasterMajors.find(
      (m) => resolveOtoTrackCode({ code: m.code, name: m.name }) === track,
    );
  return {
    track,
    majorId: matchedMajor?.id || targetClass?.majorId || track,
    majorName: matchedMajor?.name || targetClass?.majorName || track,
    targetClass,
  };
}

export function findSameMajorNextGradeClass(
  src: MasterClass,
  activeMasterClasses: MasterClass[],
  majorMap?: Record<string, MasterMajor>,
): MasterClass | null {
  const nextGrade: GradeLevel | null =
    src.gradeLevel === 'X' ? 'XI' : src.gradeLevel === 'XI' ? 'XII' : null;
  if (!nextGrade) return null;
  if (isGradeXOtoClass(src, majorMap)) return null;

  const candidates = activeMasterClasses.filter(
    (c) => c.active !== false && c.gradeLevel === nextGrade,
  );
  if (candidates.length === 0) return null;

  const srcIsGeneral = isGeneralMajorClass(src);
  const srcToken = normalizeClassMajorToken(src, majorMap);
  const srcMajorName = (src.majorName || '').trim().toLowerCase();

  const sameMajor = candidates.filter((c) => {
    if (srcIsGeneral) return isGeneralMajorClass(c);
    if (src.majorId && c.majorId && src.majorId === c.majorId) return true;
    if (srcMajorName && (c.majorName || '').trim().toLowerCase() === srcMajorName) return true;
    const candToken = normalizeClassMajorToken(c, majorMap);
    return Boolean(srcToken && candToken && srcToken === candToken);
  });

  if (sameMajor.length === 0) return null;
  if (sameMajor.length === 1) return sameMajor[0];

  const srcSuffix = extractParallelSuffix(src.name);
  if (srcSuffix) {
    const suffixMatch = sameMajor.find((c) => extractParallelSuffix(c.name) === srcSuffix);
    if (suffixMatch) return suffixMatch;
  }
  return sameMajor[0];
}

export interface ExcelMappingPreset {
  id: string;
  name: string;
  sheetName: string;
  mode: 'table' | 'single_cells';
  startRow: number;
  matchByColumn: string;
  mappings: ExcelColumnMapping[];
  templateFileId?: string;
  templateFileName?: string;
  isDefaultForFile?: boolean;
  scope?: 'global' | 'subject';
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExcelTemplateConfig {
  id: string;
  fileName: string;
  fileBase64: string;
  sheetName: string;
  mode: 'table' | 'single_cells';
  startRow: number;
  matchByColumn: string;
  mappings: ExcelColumnMapping[];
  publishedForTeachers?: boolean;
  createdBy: string;
}

export interface ExcelTemplateFile {
  id: string;
  name: string;
  description: string;
  fileName: string;
  fileSizeBytes: number;
  sheetNames: string[];
  defaultSheetName: string;
  storageProvider: 'cloudinary';
  cloudinaryPublicId: string;
  cloudinaryVersion: number;
  uploadedByUid: string;
  uploadedByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SchoolExcelFormat {
  id: string;
  schoolName: string;
  fileName: string;
  fileBase64: string;
  fileStorageProvider?: 'cloudinary' | 'firestore';
  templateFileId?: string;
  fileCloudinaryPublicId?: string;
  fileCloudinaryVersion?: number;
  fileSizeBytes?: number;
  sheetName: string;
  mode: 'table' | 'single_cells';
  startRow: number;
  matchByColumn: string;
  mappings: ExcelColumnMapping[];
  presetId?: string;
  presetName?: string;
  publishedForTeachers: boolean;
  createdBy: string;
}

export interface ExcelExportHistoryEntry {
  id: string;
  userId: string;
  formatId: string;
  formatName: string;
  outputFileName: string;
  className: string;
  subjectName: string;
  sheetNames: string[];
  writtenCells: number;
  studentCount: number;
  nonTestSourceLabel: string;
  exportedAtIso: string;
  createdAt?: unknown;
}

export interface ExcelExportFavorite {
  id: string; // matches formatId
  userId: string;
  formatId: string;
  formatName: string;
  fileName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ReportCardDirection = 'horizontal' | 'vertical';

export type ReportCardRoundingMode = 'integer' | '1_decimal' | '2_decimal';

export type ReportCardHeaderColor =
  | 'default'
  | 'teal'
  | 'blue'
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'slate';

export type ReportCardAutoExpandKind =
  | 'none'
  | 'chapters'
  | 'chapters_sumatif_lm'
  | 'daily_activities'
  | 'chapter_activities'
  | 'formatif_activities'
  | 'sumatif_activities'
  | 'sumatif_lm_activities'
  | 'sumatif_as_activities'
  | 'chapter_formatif_activities'
  | 'chapter_sumatif_activities'
  | 'chapter_sumatif_lm_activities'
  | 'chapter_sumatif_as_activities'
  | 'chapter_objectives'
  | 'mid_activities'
  | 'sem_activities'
  | 'manual_series';

export type ReportCardDataSource =
  | 'row_number'
  | 'student_name'
  | 'student_nis'
  | 'student_gender'
  | 'student_class'
  | 'student_major'
  | 'attendance_hadir'
  | 'attendance_sakit'
  | 'attendance_izin'
  | 'attendance_alpa'
  | 'attendance_bolos'
  | 'attendance_score'
  | 'attendance_label'
  | 'chapter_avg'
  | 'chapter_formatif_avg'
  | 'chapter_sumatif_avg'
  | 'chapter_sumatif_lm_avg'
  | 'chapter_sumatif_as_avg'
  | 'daily_avg'
  | 'formatif_avg'
  | 'sumatif_avg'
  | 'sumatif_lm_avg'
  | 'sumatif_as_avg'
  | 'sumatif_as_tes_avg'
  | 'sumatif_as_nontes_avg'
  | 'practice_avg'
  | 'other_avg'
  | 'non_test_auto'
  | 'mid_avg'
  | 'sem_avg'
  | 'semester_avg'
  | 'weighted_combined'
  | 'completion_status'
  | 'predicate_letter'
  | 'predicate_desc'
  | 'manual_text'
  | 'formula_avg'
  | 'formula_weighted'
  | 'formula_sum'
  | 'formula_min'
  | 'formula_max'
  | 'formula_custom';

export type ReportCardSubHeaderMode =
  | 'none'
  | 'manual'
  | 'chapter_title'
  | 'chapter_objective'
  | 'activity_objective'
  | 'assessment_category'
  | 'activity_title'
  | 'activity_date'
  | 'custom_template';

export interface ReportCardColumnDef {
  id: string;
  label: string;
  kind: 'leaf' | 'group';
  autoExpand?: ReportCardAutoExpandKind;
  sourceType: ReportCardDataSource;
  chapterIndex?: number;
  manualValue?: string;
  manualPrefix?: string;
  manualCount?: number;
  labelTemplate?: string;
  subLabelTemplate?: string;
  subHeaderMode?: ReportCardSubHeaderMode;
  subHeaderText?: string;
  formulaTargets?: string[];
  formulaWeights?: Record<string, number>;
  formulaExpression?: string;
  align?: 'left' | 'center' | 'right';
  widthPx?: number;
  highlight?: 'none' | 'primary' | 'subtle';
  headerColor?: ReportCardHeaderColor;
  decimalPlaces?: number | null;
  suffix?: string;
  emptyDisplay?: string;
  fontBold?: boolean;
  textWrap?: boolean;
  subColumns?: ReportCardColumnDef[];
}

export type ReportCardSubColumnDef = ReportCardColumnDef;

export type ReportCardFooterAggregation =
  | 'class_avg'
  | 'class_max'
  | 'class_min'
  | 'class_sum'
  | 'pass_count'
  | 'pass_rate'
  | 'manual';

export interface ReportCardFooterRowDef {
  id: string;
  label: string;
  aggregation: ReportCardFooterAggregation;
  manualValue?: string;
}

export interface ReportCardPredicateRules {
  mode: 'auto_kkm' | 'custom';
  minA: number;
  minB: number;
  minC: number;
  labelA?: string;
  labelB?: string;
  labelC?: string;
  labelD?: string;
}

export interface ReportCardTableOptions {
  stickyLeftCount?: number;
  emptyCellText?: string;
  density?: 'comfortable' | 'normal' | 'compact';
  zebraStriping?: boolean;
  showStatsPanel?: boolean;
  showPredicateDistribution?: boolean;
  headerUppercase?: boolean;
  borderStyle?: 'grid' | 'horizontal';
  predicateRules?: ReportCardPredicateRules;
}

export interface SchoolReportCardFormat {
  id: string;
  name: string;
  schoolName: string;
  description: string;
  direction: ReportCardDirection;
  roundingMode: ReportCardRoundingMode;
  kkmOverride: number | null;
  primaryScoreColumnKey: string;
  publishedForTeachers: boolean;
  columns: ReportCardColumnDef[];
  footerRows: ReportCardFooterRowDef[];
  tableOptions?: ReportCardTableOptions;
  createdBy: string;
}

export type DataChangeAction = 'create' | 'update' | 'delete' | 'batch';

export type DataChangeEntityType =
  | 'masterClass'
  | 'masterSubject'
  | 'masterStudent'
  | 'masterMajor'
  | 'masterMergeRule'
  | 'studentPromotion'
  | 'studentMajorTransfer'
  | 'schoolClass'
  | 'subject'
  | 'student'
  | 'chapter'
  | 'activity'
  | 'studentGrades'
  | 'attendanceSession';

export interface DataChangeBatchItem {
  collectionPath: string;
  docId: string;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
}

export interface DataChangeLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRole;
  action: DataChangeAction;
  entityType: DataChangeEntityType;
  entityLabel: string;
  summary: string;
  targetCollectionPath: string;
  targetDocId: string;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  batchItems: DataChangeBatchItem[];
  undone: boolean;
  undoneBy: string;
  undoneAt?: unknown;
  createdAt?: unknown;
}

export interface UserLoginLog {
  id: string;
  userId: string;
  email: string;
  displayName: string;
  role: StaffRole;
  provider: string;
  deviceInfo: string;
  createdAt?: unknown;
}

export interface StudentPromotionMapping {
  sourceMasterClassId: string;
  action: 'move' | 'graduate' | 'keep';
  targetMasterClassId: string;
}

export type AdaptiveNameTier = 'full' | 'compact' | 'ultra';

export function formatAdaptiveStudentName(fullName: string, tier: AdaptiveNameTier): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1 || tier === 'full') {
    return parts.join(' ') || fullName;
  }
  if (parts.length === 2) {
    if (tier === 'ultra' && `${parts[0]} ${parts[1]}`.length > 14) {
      return `${parts[0]} ${parts[1].charAt(0).toUpperCase()}.`;
    }
    return `${parts[0]} ${parts[1]}`;
  }
  if (tier === 'compact') {
    const restInitials = parts
      .slice(2)
      .map((w) => `${w.charAt(0).toUpperCase()}.`)
      .join('');
    return `${parts[0]} ${parts[1]} ${restInitials}`;
  }
  // ultra tier: keep first full word + dot-joined initials for remaining words (at least 2 tokens)
  const restInitials = parts
    .slice(1)
    .map((w) => `${w.charAt(0).toUpperCase()}.`)
    .join('');
  return `${parts[0]} ${restInitials}`;
}

export interface CombinedWeights {
  attendance: number;
  daily: number;
  midSemester: number;
  semester: number;
}

export const DEFAULT_COMBINED_WEIGHTS: CombinedWeights = {
  attendance: 10,
  daily: 40,
  midSemester: 25,
  semester: 25,
};

export function normalizeCombinedWeights(
  raw?: Partial<CombinedWeights> | null,
): CombinedWeights {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_COMBINED_WEIGHTS };
  }
  const fields: Array<keyof CombinedWeights> = [
    'attendance',
    'daily',
    'midSemester',
    'semester',
  ];
  const parsed: CombinedWeights = { ...DEFAULT_COMBINED_WEIGHTS };
  for (const key of fields) {
    const val = raw[key];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 100) {
      return { ...DEFAULT_COMBINED_WEIGHTS };
    }
    parsed[key] = Math.round(val * 100) / 100;
  }
  const sum = parsed.attendance + parsed.daily + parsed.midSemester + parsed.semester;
  if (Math.abs(sum - 100) > 0.0001) {
    return { ...DEFAULT_COMBINED_WEIGHTS };
  }
  return parsed;
}

export interface SharedReportVisibility {
  attendance: boolean;
  grades: boolean;
  susulan?: boolean;
  combined: boolean;
  reportCard?: boolean;
}

export interface SharedReportMeta {
  className: string;
  majorName: string;
  academicYear: string;
  semester: string;
  subjectName: string;
  teacherName: string;
  homeroomTeacher?: string;
  reportFormatId?: string;
  nonTestSource?: NonTestSourceType;
  nonTestActivityIds?: string[];
  kkm: number;
  weights: CombinedWeights;
}

export interface SharedStudentSnapshot {
  id: string;
  nis: string;
  name: string;
  gender: 'L' | 'P';
  orderIndex: number;
  className?: string;
  majorName?: string;
}

export interface SharedChapterSnapshot {
  id: string;
  title: string;
  learningObjective: string;
  orderIndex: number;
}

export interface SharedActivitySnapshot {
  id: string;
  chapterId: string;
  category: ActivityCategory;
  assessmentCategory?: AssessmentCategory;
  sumatifScope?: SumatifScope;
  objectiveIndex?: number;
  objectiveText?: string;
  title: string;
  date: string;
  dayName: string;
  activityType: ActivityType;
  customTypeLabel: string;
  docText?: string;
  hasPhoto?: boolean;
  hasDocFile?: boolean;
  hasLink?: boolean;
  orderIndex: number;
}

export interface SharedActivityDocMeta {
  docText?: string;
  hasPhoto?: boolean;
  photoStorageProvider?: StorageProviderKind;
  photoCloudinaryPublicId?: string;
  photoCloudinaryVersion?: number;
  photoCloudinaryFormat?: string;
  photoMimeType?: string;
  photoOriginalSize?: number;
  photoCompressedSize?: number;
  hasDocFile?: boolean;
  docFileStorageProvider?: StorageProviderKind;
  docFileCloudinaryPublicId?: string;
  docFileCloudinaryVersion?: number;
  docFileCloudinaryFormat?: string;
  docFileName?: string;
  docFileMimeType?: string;
  docFileOriginalSize?: number;
  docFileStoredSize?: number;
  docFileEncoding?: 'none' | 'gzip';
  hasLink?: boolean;
  docLinkUrl?: string;
  docLinkTitle?: string;
  docLinkDescription?: string;
  docLinkImage?: string;
  docLinkSiteName?: string;
}

export interface SharedAttendanceSessionSnapshot {
  id: string;
  meetingNumber: number;
  date: string;
  dayName: string;
  topic: string;
  records: Record<string, AttendanceStatus>;
  notes?: Record<string, string>;
}

export interface SharedAcademicLink {
  shortId: string;
  classId: string;
  subjectId: string;
  ownerUid: string;
  enabled: boolean;
  visibility: SharedReportVisibility;
  meta: SharedReportMeta;
  students: SharedStudentSnapshot[];
  chapters: SharedChapterSnapshot[];
  activities: SharedActivitySnapshot[];
  activityDocsMeta?: Record<string, SharedActivityDocMeta>;
  grades: Record<string, Record<string, number | null>>;
  sessions: SharedAttendanceSessionSnapshot[];
  combinedStudents?: SharedStudentSnapshot[];
  combinedChapters?: SharedChapterSnapshot[];
  combinedActivities?: SharedActivitySnapshot[];
  combinedGrades?: Record<string, Record<string, number | null>>;
  combinedSessions?: SharedAttendanceSessionSnapshot[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const SHORT_SHARE_ID_REGEX = /^[a-z0-9]{12}$/;

// Blueprint limits verbatim for client validation sync
export const FIELD_LIMITS = {
  emailMax: 128,
  attendanceNoteMax: 200,
  displayNameMax: 100,
  nipMax: 40,
  classNameMax: 80,
  majorNameMax: 80,
  majorCodeMax: 20,
  academicYearMax: 40,
  studentNameMax: 120,
  nisMax: 40,
  subjectNameMax: 100,
  chapterTitleMax: 120,
  learningObjectiveMax: 1000,
  activityTitleMax: 120,
  customTypeMax: 60,
  docTextBriefMax: 2000,
  docTextFullMax: 5000,
  photoDataUrlMax: 450000,
  docFileNameMax: 180,
  docFileMimeMax: 120,
  docFileChunkMax: 700000,
  cloudinaryPublicIdMax: 240,
  docLinkUrlMax: 1000,
  docLinkTitleMax: 200,
  docLinkDescriptionMax: 400,
  docLinkImageMax: 1000,
  docLinkSiteNameMax: 100,
  topicMax: 200,
  presetNameMax: 100,
  schoolNameMax: 120,
  excelFileNameMax: 150,
  excelFileBase64Max: 850000,
  excelTemplateNameMax: 120,
  excelTemplateDescMax: 300,
  excelTemplateMaxBytes: 5 * 1024 * 1024,
  logLabelMax: 160,
  logSummaryMax: 300,
  logPathMax: 240,
  deviceInfoMax: 200,
  providerMax: 40,
  avatarPhotoMax: 150000,
  photoUrlMax: 500,
  notificationTitleMax: 120,
  notificationMessageMax: 800,
  notificationReadIdsMax: 200,
  notificationReadIdLengthMax: 120,
};

export function createClientId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function normalizeCompositeSegment(val?: string | null): string {
  return (val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function toAsciiSlug(val?: string | null, maxLen = 28): string {
  const cleaned = (val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.slice(0, maxLen).replace(/-+$/g, '');
}

/**
 * Generates a deterministic, Firestore-safe document ID (<= 128 chars, [a-zA-Z0-9_-])
 * from normalized composite keys using two independent 32-bit FNV-1a hashes (64-bit hex).
 */
export function buildDeterministicDocId(
  prefix: string,
  parts: Array<string | null | undefined>,
  labelHint?: string,
): string {
  const canonical = parts.map((p) => normalizeCompositeSegment(p)).join('::');

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i += 1) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(36).padStart(7, '0');
  const hex2 = (h2 >>> 0).toString(36).padStart(7, '0');
  const safePrefix = toAsciiSlug(prefix, 12) || 'doc';
  const hintSlug = toAsciiSlug(labelHint, 24);
  const raw = hintSlug
    ? `${safePrefix}_${hintSlug}_${hex1}${hex2}`
    : `${safePrefix}_${hex1}${hex2}`;
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
}

const SHORT_ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/**
 * Generates a deterministic 12-character lowercase alphanumeric ID ([a-z0-9]{12})
 * combining teacher, stable class/major identity, stable subject identity, academic year & semester.
 * Guarantees at least one digit and one lowercase letter.
 */
export function buildSubjectShortId(params: {
  teacherKey: string;
  classStableId: string;
  subjectStableId: string;
  academicYear?: string;
  semester?: string;
}): string {
  const canonical = [
    normalizeCompositeSegment(params.teacherKey),
    normalizeCompositeSegment(params.classStableId),
    normalizeCompositeSegment(params.subjectStableId),
    normalizeCompositeSegment(params.academicYear),
    normalizeCompositeSegment(params.semester || 'Ganjil'),
  ].join('||');

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  for (let i = 0; i < canonical.length; i += 1) {
    const ch = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i * 31), 0x85ebca6b);
    h3 = Math.imul(h3 ^ (ch * 17 + i), 0xc2b2ae35);
  }

  const chars: string[] = [];
  for (let idx = 0; idx < 12; idx += 1) {
    const mixed =
      Math.imul(h1 ^ (idx * 0x27d4eb2d), 0x165667b1) ^
      Math.imul(h2 + idx * 97, 0x9e3779b1) ^
      (h3 >>> (idx % 16));
    const unsigned = mixed >>> 0;
    chars.push(SHORT_ID_ALPHABET[unsigned % 36]);
    h1 = Math.imul(h1 ^ unsigned, 0x01000193);
  }

  const hasDigit = chars.some((c) => c >= '0' && c <= '9');
  const hasLetter = chars.some((c) => c >= 'a' && c <= 'z');
  if (!hasDigit) {
    chars[2] = String((h2 >>> 0) % 10);
  }
  if (!hasLetter) {
    chars[7] = SHORT_ID_ALPHABET[10 + ((h3 >>> 0) % 26)];
  }
  return chars.join('');
}

export function resolveSubjectShortId(
  sub: Pick<Subject, 'id' | 'classId' | 'shortId' | 'masterSubjectId' | 'teacherEmail' | 'createdBy' | 'name'>,
  cls?: Pick<SchoolClass, 'id' | 'masterClassId' | 'academicYear' | 'semester'> | null,
): string {
  const existing = (sub.shortId || '').trim().toLowerCase();
  if (SHORT_SHARE_ID_REGEX.test(existing)) {
    return existing;
  }
  const teacherKey =
    (sub.createdBy || '').trim() ||
    (sub.teacherEmail || '').trim().toLowerCase() ||
    'guru';
  const classStableId =
    (cls?.masterClassId || '').trim() ||
    (cls?.id || sub.classId || '').trim() ||
    sub.id;
  const subjectStableId =
    (sub.masterSubjectId || '').trim() ||
    sub.id ||
    sub.name;
  return buildSubjectShortId({
    teacherKey,
    classStableId,
    subjectStableId,
    academicYear: cls?.academicYear || '',
    semester: cls?.semester || 'Ganjil',
  });
}

export function getSharedReportUrl(shortId: string): string {
  if (typeof window === 'undefined') return `/${shortId}`;
  return `${window.location.origin}/${shortId}`;
}

export function extractShortShareIdFromPathname(pathname: string): string | null {
  const match = pathname.trim().match(/^\/([a-z0-9]{12})\/?$/i);
  return match ? match[1].toLowerCase() : null;
}

export type NotFoundReason = 'share_link' | 'directory';

export type ResolvedAppRoute =
  | { kind: 'app' }
  | { kind: 'shared'; shortId: string }
  | { kind: 'not_found'; reason: NotFoundReason; requestedCode?: string; requestedPath?: string };

function safeDecodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function looksLikeShareCode(value: string): boolean {
  const trimmed = value.trim();
  return /^[a-z0-9]{4,24}$/i.test(trimmed) && /[a-z]/i.test(trimmed) && /\d/.test(trimmed);
}

export function resolveSharedRouteFromLocation(
  pathname: string,
  search: string,
): ResolvedAppRoute {
  const rawPath = (pathname || '/').trim();
  const params = new URLSearchParams(search || '');

  // 1. Direct path shortlink (e.g. domain.com/xxxxxxxxxxxx)
  const segments = rawPath.split('/').filter(Boolean).map(safeDecodeSegment);
  const isRootPath =
    segments.length === 0 ||
    (segments.length === 1 && segments[0].toLowerCase() === 'index.html');

  if (!isRootPath) {
    if (segments.length === 1) {
      const trimmedSeg = segments[0].trim();
      const candidate = trimmedSeg.toLowerCase();
      if (SHORT_SHARE_ID_REGEX.test(candidate)) {
        return { kind: 'shared', shortId: candidate };
      }
      if (looksLikeShareCode(trimmedSeg)) {
        return {
          kind: 'not_found',
          reason: 'share_link',
          requestedCode: trimmedSeg,
        };
      }
      return {
        kind: 'not_found',
        reason: 'directory',
        requestedPath: `/${segments.join('/')}`,
      };
    }
    return {
      kind: 'not_found',
      reason: 'directory',
      requestedPath: `/${segments.join('/')}`,
    };
  }

  // 2. Query-forwarded shortlink from 404.html or legacy URL (domain.com/?id=xxxxxxxxxxxx)
  if (params.has('id')) {
    const rawId = (params.get('id') || '').trim();
    const normalized = rawId.toLowerCase();
    if (SHORT_SHARE_ID_REGEX.test(normalized)) {
      return { kind: 'shared', shortId: normalized };
    }
    return {
      kind: 'not_found',
      reason: 'share_link',
      requestedCode: rawId || undefined,
    };
  }

  // 3. Unknown web app directory forwarded by 404.html (domain.com/?notfound=/...)
  if (params.has('notfound')) {
    const missingPath = (params.get('notfound') || '').trim();
    return {
      kind: 'not_found',
      reason: 'directory',
      requestedPath: missingPath || undefined,
    };
  }

  return { kind: 'app' };
}

const INDONESIAN_DAYS = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

export function getIndonesianDayName(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return 'Senin';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
  return INDONESIAN_DAYS[dateObj.getDay()] || 'Senin';
}

export function formatShortDateId(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Attendance Scoring Formula:
 * Hadir = 1, Sakit = 0.8, Izin = 0.7, Alpa = 0, Bolos = 0
 * Skor = ((H*1 + S*0.8 + I*0.7 + A*0 + B*0) / (TotalPertemuan * 1)) * 100
 */
export function computeAttendanceSummary(
  studentId: string,
  sessions: AttendanceSession[],
): AttendanceSummary {
  let hadir = 0;
  let izin = 0;
  let sakit = 0;
  let alpa = 0;
  let bolos = 0;

  for (const session of sessions) {
    const status = session.records?.[studentId];
    if (status === 'H') hadir += 1;
    else if (status === 'I') izin += 1;
    else if (status === 'S') sakit += 1;
    else if (status === 'A') alpa += 1;
    else if (status === 'B') bolos += 1;
  }

  const totalMeetings = sessions.length;
  if (totalMeetings === 0) {
    return {
      hadir,
      izin,
      sakit,
      alpa,
      bolos,
      totalMeetings: 0,
      score: null,
      label: 'Belum Ada Data',
    };
  }

  const weightedPoints = hadir * 1 + sakit * 0.8 + izin * 0.7 + alpa * 0 + bolos * 0;
  const score = Math.round(((weightedPoints / (totalMeetings * 1)) * 100) * 10) / 10;

  let label: AttendanceLabel = 'Sangat Malas';
  if (score >= 90) label = 'Sangat Rajin';
  else if (score >= 80) label = 'Rajin';
  else if (score >= 70) label = 'Cukup';
  else if (score >= 55) label = 'Malas';

  return {
    hadir,
    izin,
    sakit,
    alpa,
    bolos,
    totalMeetings,
    score,
    label,
  };
}

export function computeAverage(values: (number | null | undefined)[]): number | null {
  const valid = values.filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
  if (valid.length === 0) return null;
  const sum = valid.reduce((acc, n) => acc + n, 0);
  return Math.round((sum / valid.length) * 10) / 10;
}

export function isMidSemesterActivity(
  act: Pick<LearningActivity, 'category' | 'activityType'>,
): boolean {
  return act.category === 'mid_semester' || act.activityType === 'Mid Semester';
}

export function isSemesterExamActivity(
  act: Pick<LearningActivity, 'category' | 'activityType'>,
): boolean {
  return act.category === 'semester' || act.activityType === 'Semester';
}

export function isDailyActivity(
  act: Pick<LearningActivity, 'category' | 'activityType'>,
): boolean {
  return (
    act.category === 'chapter_activity' &&
    !isMidSemesterActivity(act) &&
    !isSemesterExamActivity(act)
  );
}

export function isFormatifActivity(
  act: Pick<LearningActivity, 'category' | 'activityType' | 'assessmentCategory'>,
): boolean {
  return act.assessmentCategory === 'formatif';
}

export function isSumatifActivity(
  act: Pick<LearningActivity, 'category' | 'activityType' | 'assessmentCategory'>,
): boolean {
  if (act.assessmentCategory === 'sumatif') return true;
  if (act.assessmentCategory === 'formatif') return false;
  return isMidSemesterActivity(act) || isSemesterExamActivity(act);
}

export function resolveSumatifScope(
  act: Pick<LearningActivity, 'category' | 'activityType' | 'assessmentCategory' | 'sumatifScope'>,
): SumatifScope | null {
  if (!isSumatifActivity(act)) return null;
  if (act.sumatifScope === 'lingkup_materi' || act.sumatifScope === 'akhir_semester') {
    return act.sumatifScope;
  }
  if (isSemesterExamActivity(act)) {
    return 'akhir_semester';
  }
  // Mid Semester (UTS) & aktivitas sumatif harian default ke Sumatif Lingkup Materi
  return 'lingkup_materi';
}

export function isSumatifLingkupMateriActivity(
  act: Pick<LearningActivity, 'category' | 'activityType' | 'assessmentCategory' | 'sumatifScope'>,
): boolean {
  return resolveSumatifScope(act) === 'lingkup_materi';
}

export function isSumatifAkhirSemesterActivity(
  act: Pick<LearningActivity, 'category' | 'activityType' | 'assessmentCategory' | 'sumatifScope'>,
): boolean {
  return resolveSumatifScope(act) === 'akhir_semester';
}

export function isStandaloneSumatifAsActivity(
  act: Pick<LearningActivity, 'category' | 'activityType' | 'assessmentCategory' | 'sumatifScope'>,
): boolean {
  return (
    act.category === 'chapter_activity' &&
    !isMidSemesterActivity(act) &&
    !isSemesterExamActivity(act) &&
    isSumatifAkhirSemesterActivity(act)
  );
}

export function isChapterDailyActivity(
  act: Pick<LearningActivity, 'category' | 'activityType' | 'assessmentCategory' | 'sumatifScope'>,
): boolean {
  return isDailyActivity(act) && !isStandaloneSumatifAsActivity(act);
}

export function formatSumatifScopeLabel(
  scope?: SumatifScope | null,
  short = false,
): string {
  if (scope === 'lingkup_materi') {
    return short ? 'Sumatif LM' : 'Sumatif Lingkup Materi';
  }
  if (scope === 'akhir_semester') {
    return short ? 'Sumatif AS' : 'Sumatif Akhir Semester';
  }
  return '';
}

export function formatAssessmentCategoryLabel(
  cat?: AssessmentCategory,
  sumatifScope?: SumatifScope | null,
  short = false,
): string {
  if (cat === 'formatif') return 'Formatif';
  if (cat === 'sumatif') {
    if (sumatifScope) {
      return formatSumatifScopeLabel(sumatifScope, short);
    }
    return 'Sumatif';
  }
  return '';
}

export function resolveActivityObjective(
  act: Pick<LearningActivity, 'chapterId' | 'objectiveIndex' | 'objectiveText'>,
  chapter?: Pick<Chapter, 'learningObjective'> | null,
): { index: number; label: string; text: string } | null {
  const objectives = chapter ? parseLearningObjectives(chapter.learningObjective) : [];
  if (typeof act.objectiveIndex === 'number' && act.objectiveIndex >= 0) {
    const resolvedText =
      (objectives[act.objectiveIndex] || act.objectiveText || '').trim();
    if (resolvedText) {
      return {
        index: act.objectiveIndex,
        label: `TP ${act.objectiveIndex + 1}`,
        text: resolvedText,
      };
    }
  }
  if (act.objectiveText && act.objectiveText.trim()) {
    const matchIdx = objectives.findIndex(
      (tp) => tp.trim().toLowerCase() === act.objectiveText!.trim().toLowerCase(),
    );
    const idx = matchIdx >= 0 ? matchIdx : 0;
    return {
      index: idx,
      label: `TP ${idx + 1}`,
      text: act.objectiveText.trim(),
    };
  }
  if (objectives.length === 1) {
    return {
      index: 0,
      label: 'TP 1',
      text: objectives[0],
    };
  }
  return null;
}

export function computeSemesterAverage(
  midAvg: number | null,
  semAvg: number | null,
): number | null {
  return computeAverage([midAvg, semAvg]);
}

export function getCompletionStatus(score: number | null, threshold = 75): 'Tuntas' | 'Tidak Tuntas' | 'Belum Dinilai' {
  if (score === null || Number.isNaN(score)) return 'Belum Dinilai';
  return score >= threshold ? 'Tuntas' : 'Tidak Tuntas';
}

export async function compressImageToDataUrl(file: File, maxDimension = 840, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file foto.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak didukung browser.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length > FIELD_LIMITS.photoDataUrlMax) {
          // Retry with stronger compression
          const compact = canvas.toDataURL('image/jpeg', 0.48);
          resolve(compact.slice(0, FIELD_LIMITS.photoDataUrlMax));
        } else {
          resolve(dataUrl);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
