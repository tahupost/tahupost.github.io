import JSZip from 'jszip';
import {
  Timestamp,
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { buildApiUrl } from '../lib/apiBase';
import {
  fetchPrivateActivityAssetBlob,
  uploadPrivateFileToCloudinary,
} from '../lib/cloudinaryClient';
import { clearAllFirestoreCache } from '../lib/firestoreCache';
import {
  trackFirestoreDelete,
  trackFirestoreRead,
  trackFirestoreWrite,
} from '../lib/firestoreUsageTracker';
import { listSubjects } from './academicService';
import {
  AcademicSemester,
  ActivityCategory,
  ActivityType,
  AssessmentCategory,
  AttendanceSession,
  AttendanceStatus,
  Chapter,
  CombinedWeights,
  FIELD_LIMITS,
  LearningActivity,
  SchoolClass,
  StudentGradeSpecialEntry,
  Subject,
  SumatifScope,
} from '../types/academic';

// ==================== CONSTANTS & LIMITS ====================

export const BACKUP_SCHEMA_VERSION = '2.0';
const MAX_ARCHIVE_FILE_BYTES = 50 * 1024 * 1024; // 50 MB zip file guard
const MAX_ARCHIVE_ENTRIES = 500;
const MAX_DATA_JSON_BYTES = 12 * 1024 * 1024; // 12 MB data.json guard
const MAX_BATCH_OPS = 450; // Safely below Firestore's 500 operations per writeBatch limit
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_CATEGORIES = new Set<ActivityCategory>(['chapter_activity', 'mid_semester', 'semester']);
const VALID_ACTIVITY_TYPES = new Set<ActivityType>([
  'Ulangan Harian',
  'Tugas Individu',
  'Tugas Kelompok',
  'Tanya Jawab',
  'Tugas Praktik',
  'Lain-lain',
  'Mid Semester',
  'Semester',
]);
const VALID_ASSESSMENT_CATEGORIES = new Set<AssessmentCategory>(['formatif', 'sumatif']);
const VALID_SUMATIF_SCOPES = new Set<SumatifScope>(['lingkup_materi', 'akhir_semester']);
const VALID_ATTENDANCE_STATUSES = new Set<AttendanceStatus>(['H', 'I', 'S', 'A', 'B']);

// ==================== TYPES ====================

export interface SerializedFirestoreTimestamp {
  __siakadType: 'firestore_timestamp';
  seconds: number;
  nanoseconds: number;
  iso: string;
}

export interface BackupAttachmentDescriptor {
  archivePath: string;
  activityId: string;
  kind: 'photo' | 'document';
  fileName: string;
  mimeType: string;
  originalBytes: number;
  sha256: string;
  bytes: number;
}

export interface BackupFileIntegrityEntry {
  sha256: string;
  bytes: number;
}

export interface BackupManifest {
  versiSkema: '2.0';
  guruId: string;
  guruEmail: string;
  guruName: string;
  tahunAjaran: string;
  semester: AcademicSemester;
  kelasId: string;
  namaKelas: string;
  mapelId: string;
  namaMapel: string;
  tanggalBackup: string;
  jumlahDokumen: number;
  rincianDokumen: {
    chapters: number;
    activities: number;
    activityDocs: number;
    studentGrades: number;
    attendanceSessions: number;
  };
  sertakanLampiran: boolean;
  jumlahLampiran: number;
  integrity: {
    dataSha256: string;
    dataBytes: number;
    fileHashes: Record<string, BackupFileIntegrityEntry>;
    entryList: string[];
    nonce: string;
    issuedAtMs: number;
  };
}

export interface BackupSealFile {
  schemaVersion: '2.0';
  alg: 'HMAC-SHA256';
  signature: string;
  commentSeal: string;
  manifestSha256: string;
  manifestBytes: number;
  archiveStructureSha256: string;
  nonce: string;
  issuedAtMs: number;
}

export interface BackupRawDoc<T = Record<string, unknown>> {
  id: string;
  data: T;
}

export interface BackupActivityDocPayload extends Record<string, unknown> {
  activityId: string;
  docText: string;
  docPhotoDataUrl: string;
  __localPhotoPath?: string;
  __localPhotoFileName?: string;
  __localPhotoMimeType?: string;
  __localDocPath?: string;
  __localDocFileName?: string;
  __localDocMimeType?: string;
}

export interface BackupDataPayload {
  versiSkema: '2.0';
  scope: {
    tahunAjaran: string;
    semester: AcademicSemester;
    kelasId: string;
    namaKelas: string;
    mapelId: string;
    namaMapel: string;
  };
  subjectSettings: {
    kkm?: number;
    combinedWeights?: CombinedWeights;
    nonTestSource?: string;
    nonTestActivityIds?: string[];
    reportFormatId?: string;
  };
  attachments: BackupAttachmentDescriptor[];
  collections: {
    chapters: BackupRawDoc[];
    activities: BackupRawDoc[];
    activityDocs: BackupRawDoc<BackupActivityDocPayload>[];
    studentGrades: BackupRawDoc[];
    attendanceSessions: BackupRawDoc[];
  };
}

export interface VerifiedBackupArchive {
  fileName: string;
  fileSizeBytes: number;
  manifest: BackupManifest;
  seal: BackupSealFile;
  data: BackupDataPayload;
  zip: JSZip;
}

export type RestoreMode = 'merge' | 'replace';

export type BackupProgressStage =
  | 'collecting'
  | 'downloading_assets'
  | 'sealing'
  | 'packaging'
  | 'done';

export interface BackupProgressUpdate {
  stage: BackupProgressStage;
  percent: number;
  message: string;
}

export type RestoreProgressStage =
  | 'extracting'
  | 'uploading_assets'
  | 'syncing_db'
  | 'done';

export interface RestoreProgressUpdate {
  stage: RestoreProgressStage;
  percent: number;
  message: string;
}

export interface BackupExecutionResult {
  fileName: string;
  manifest: BackupManifest;
  archiveBytes: number;
  attachmentWarnings: string[];
}

export interface RestoreExecutionResult {
  targetClassName: string;
  targetSubjectName: string;
  targetAcademicYear: string;
  targetSemester: AcademicSemester;
  mode: RestoreMode;
  restoredCounts: {
    chapters: number;
    activities: number;
    activityDocs: number;
    studentGrades: number;
    attendanceSessions: number;
    attachmentsUploaded: number;
  };
  attachmentWarnings: string[];
}

// ==================== ACCESS CONTROL HELPERS ====================

export function normalizeClassSemester(cls: SchoolClass): AcademicSemester {
  return cls.semester === 'Genap' ? 'Genap' : 'Ganjil';
}

/**
 * Strictly returns only classes the authenticated user is allowed to backup/restore
 * (mirrors firestore.rules: isAdmin || cls.createdBy == request.auth.uid).
 */
export function filterAccessibleClassesForBackup(
  classes: SchoolClass[],
  userUid: string,
  isAdmin: boolean,
): SchoolClass[] {
  const cleanUid = userUid.trim();
  if (!cleanUid) return [];
  return classes.filter((cls) => isAdmin || cls.createdBy === cleanUid);
}

/**
 * Loads only subjects inside classId that the user is authorized to manage
 * (mirrors firestore.rules: canAccessSubject(classId, subjectId)).
 */
export async function listAccessibleSubjectsForBackup(
  schoolClass: SchoolClass,
  userUid: string,
  isAdmin: boolean,
): Promise<Subject[]> {
  const cleanUid = userUid.trim();
  if (!cleanUid || !schoolClass?.id) return [];
  if (!isAdmin && schoolClass.createdBy !== cleanUid) {
    return [];
  }
  const allSubs = await listSubjects(schoolClass.id, isAdmin, false);
  return allSubs.filter((sub) => isAdmin || sub.createdBy === cleanUid);
}

// ==================== TIMESTAMP-SAFE SERIALIZATION ====================

function isTimestampLike(val: unknown): val is { seconds: number; nanoseconds: number; toMillis?: () => number } {
  if (!val || typeof val !== 'object') return false;
  if (val instanceof Timestamp) return true;
  const rec = val as Record<string, unknown>;
  return (
    typeof rec.seconds === 'number' &&
    typeof rec.nanoseconds === 'number' &&
    Number.isFinite(rec.seconds) &&
    Number.isFinite(rec.nanoseconds) &&
    (typeof rec.toMillis === 'function' || Object.keys(rec).length <= 3)
  );
}

function isSerializedTimestamp(val: unknown): val is SerializedFirestoreTimestamp {
  if (!val || typeof val !== 'object') return false;
  const rec = val as Record<string, unknown>;
  return (
    rec.__siakadType === 'firestore_timestamp' &&
    typeof rec.seconds === 'number' &&
    typeof rec.nanoseconds === 'number' &&
    Number.isFinite(rec.seconds) &&
    Number.isFinite(rec.nanoseconds)
  );
}

export function serializeFirestoreValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (val instanceof Date) {
    const ms = val.getTime();
    const seconds = Math.floor(ms / 1000);
    const nanoseconds = (ms % 1000) * 1_000_000;
    return {
      __siakadType: 'firestore_timestamp',
      seconds,
      nanoseconds,
      iso: val.toISOString(),
    } satisfies SerializedFirestoreTimestamp;
  }
  if (isTimestampLike(val)) {
    const ms =
      typeof val.toMillis === 'function'
        ? val.toMillis()
        : val.seconds * 1000 + Math.floor(val.nanoseconds / 1_000_000);
    return {
      __siakadType: 'firestore_timestamp',
      seconds: Math.trunc(val.seconds),
      nanoseconds: Math.trunc(val.nanoseconds),
      iso: new Date(ms).toISOString(),
    } satisfies SerializedFirestoreTimestamp;
  }
  if (Array.isArray(val)) {
    return val.map((item) => serializeFirestoreValue(item));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = serializeFirestoreValue(v);
      }
    }
    return out;
  }
  return val;
}

export function deserializeFirestoreValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (isSerializedTimestamp(val)) {
    return new Timestamp(Math.trunc(val.seconds), Math.trunc(val.nanoseconds));
  }
  if (Array.isArray(val)) {
    return val.map((item) => deserializeFirestoreValue(item));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = deserializeFirestoreValue(v);
      }
    }
    return out;
  }
  return val;
}

// ==================== CRYPTOGRAPHIC & BINARY HELPERS ====================

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const hashBuffer = await crypto.subtle.digest('SHA-256', buf);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256StringHex(text: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(text));
}

function generateSecureNonceHex(byteLen = 16): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function computeArchiveStructureCanonicalString(params: {
  manifestSha256: string;
  manifestBytes: number;
  dataSha256: string;
  dataBytes: number;
  fileHashes: Record<string, BackupFileIntegrityEntry>;
  entryList: string[];
}): string {
  const sortedFileKeys = Object.keys(params.fileHashes).sort();
  const fileLines = sortedFileKeys.map(
    (path) => `${path}|${params.fileHashes[path].bytes}|${params.fileHashes[path].sha256}`,
  );
  return [
    'ARCHIVE-STRUCTURE-V2',
    `manifest|${params.manifestBytes}|${params.manifestSha256}`,
    `data|${params.dataBytes}|${params.dataSha256}`,
    `entries|${[...params.entryList].sort().join(',')}`,
    ...fileLines,
  ].join('\n');
}

function sanitizeFileSlug(raw: string, fallback: string, maxLen = 36): string {
  const slug = (raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
  return slug || fallback;
}

function sanitizeAttachmentFileName(raw: string, fallbackExt: string): string {
  const cleanBase = (raw || 'lampiran')
    .replace(/[/\\:*?"<>|\x00-\x1f]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  if (!cleanBase) return `lampiran.${fallbackExt}`;
  if (cleanBase.includes('.')) return cleanBase;
  return `${cleanBase}.${fallbackExt}`;
}

function inferExtensionFromMime(mimeType: string, fallback: string): string {
  const m = (mimeType || '').toLowerCase();
  if (m.includes('webp')) return 'webp';
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
  if (m.includes('png')) return 'png';
  if (m.includes('pdf')) return 'pdf';
  if (m.includes('wordprocessingml')) return 'docx';
  if (m.includes('msword')) return 'doc';
  if (m.includes('spreadsheetml')) return 'xlsx';
  if (m.includes('ms-excel')) return 'xls';
  if (m.includes('presentationml')) return 'pptx';
  if (m.includes('ms-powerpoint')) return 'ppt';
  if (m.includes('csv')) return 'csv';
  if (m.includes('plain')) return 'txt';
  return fallback;
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } | null {
  const match = /^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const mimeType = match[1] || 'application/octet-stream';
  const binaryStr = atob(match[2]);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return { blob: new Blob([bytes], { type: mimeType }), mimeType };
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function maybeGzipBlobForUpload(blob: Blob): Promise<{ blob: Blob; encoding: 'gzip' | 'none' }> {
  if (typeof CompressionStream === 'undefined' || blob.size < 2048) {
    return { blob, encoding: 'none' };
  }
  try {
    const cs = new CompressionStream('gzip');
    const compressedStream = blob.stream().pipeThrough(cs);
    const compressedBlob = await new Response(compressedStream).blob();
    if (compressedBlob.size > 0 && compressedBlob.size < blob.size * 0.95) {
      return { blob: compressedBlob, encoding: 'gzip' };
    }
  } catch {
    // Fallback to uncompressed
  }
  return { blob, encoding: 'none' };
}

async function getAuthBearerToken(): Promise<string> {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('Sesi login Firebase tidak ditemukan. Silakan masuk ulang.');
  }
  return user.getIdToken();
}

function isTrustedCloudinaryUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return parsed.protocol === 'https:' && parsed.hostname === 'res.cloudinary.com';
  } catch {
    return false;
  }
}

// ==================== SERVER SEALING & VERIFICATION CLIENT ====================

async function requestServerBackupSeal(payload: {
  schemaVersion: '2.0';
  guruId: string;
  tahunAjaran: string;
  semester: AcademicSemester;
  kelasId: string;
  mapelId: string;
  dataSha256: string;
  manifestSha256: string;
  archiveStructureSha256: string;
  nonce: string;
  issuedAtMs: number;
}): Promise<{ signature: string; commentSeal: string; alg: 'HMAC-SHA256' }> {
  const token = await getAuthBearerToken();
  const res = await fetch(buildApiUrl('/api/backup/sign'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => null)) as
    | { ok?: boolean; signature?: string; commentSeal?: string; alg?: string; error?: string }
    | null;
  if (!res.ok || !data?.ok || !data.signature || !data.commentSeal) {
    throw new Error(
      data?.error ||
        `Gagal menyegel keamanan arsip backup di server (HTTP ${res.status}). Pastikan koneksi internet stabil dan server backend aktif.`,
    );
  }
  return {
    signature: data.signature,
    commentSeal: data.commentSeal,
    alg: 'HMAC-SHA256',
  };
}

async function requestServerBackupVerification(payload: {
  schemaVersion: '2.0';
  guruId: string;
  tahunAjaran: string;
  semester: AcademicSemester;
  kelasId: string;
  mapelId: string;
  dataSha256: string;
  manifestSha256: string;
  archiveStructureSha256: string;
  nonce: string;
  issuedAtMs: number;
  signature: string;
  commentSeal: string;
}): Promise<{ valid: boolean; reason?: string }> {
  const token = await getAuthBearerToken();
  const res = await fetch(buildApiUrl('/api/backup/verify'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => null)) as
    | { valid?: boolean; reason?: string; error?: string }
    | null;
  if (!res.ok || !data) {
    throw new Error(
      data?.error ||
        `Gagal memverifikasi segel keamanan backup di server (HTTP ${res.status}). Pastikan koneksi internet aktif.`,
    );
  }
  return {
    valid: data.valid === true,
    reason: data.reason,
  };
}

// ==================== UNSIGNED CLOUDINARY PRESET FALLBACK UPLOADER ====================

interface UnsignedCloudinaryUploadResult {
  secureUrl: string;
  publicId: string;
  version: number;
  format: string;
  bytes: number;
}

function getUnsignedCloudinaryConfig(): { cloudName: string; uploadPreset: string } | null {
  const cloudName = String(import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
  const uploadPreset = String(import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();
  if (!cloudName || !uploadPreset) return null;
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(cloudName)) return null;
  return { cloudName, uploadPreset };
}

async function uploadBlobViaUnsignedPreset(params: {
  blob: Blob;
  fileName: string;
  folder: string;
}): Promise<UnsignedCloudinaryUploadResult | null> {
  const cfg = getUnsignedCloudinaryConfig();
  if (!cfg) return null;

  const formData = new FormData();
  formData.append('file', params.blob, params.fileName);
  formData.append('upload_preset', cfg.uploadPreset);
  formData.append('folder', params.folder);

  // resource_type: 'auto' supports both images and PDF/Office documents seamlessly
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/auto/upload`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) return null;
  const json = (await res.json().catch(() => null)) as {
    secure_url?: string;
    public_id?: string;
    version?: number;
    format?: string;
    bytes?: number;
  } | null;
  if (!json?.secure_url || !json?.public_id || !isTrustedCloudinaryUrl(json.secure_url)) {
    return null;
  }
  return {
    secureUrl: json.secure_url,
    publicId: json.public_id,
    version: typeof json.version === 'number' ? json.version : 0,
    format: typeof json.format === 'string' ? json.format : '',
    bytes: typeof json.bytes === 'number' ? json.bytes : params.blob.size,
  };
}

// ==================== BACKUP EXECUTION ====================

export async function createAcademicBackupZip(params: {
  schoolClass: SchoolClass;
  subject: Subject;
  includeAttachments: boolean;
  guruUid: string;
  guruEmail: string;
  guruName: string;
  isAdmin: boolean;
  onProgress?: (update: BackupProgressUpdate) => void;
}): Promise<BackupExecutionResult> {
  const {
    schoolClass,
    subject,
    includeAttachments,
    guruUid,
    guruEmail,
    guruName,
    isAdmin,
    onProgress,
  } = params;

  const cleanUid = guruUid.trim();
  if (!cleanUid) {
    throw new Error('Akun pengguna belum terautentikasi.');
  }
  if (!isAdmin && (schoolClass.createdBy !== cleanUid || subject.createdBy !== cleanUid)) {
    throw new Error('Anda tidak memiliki hak akses untuk mencadangkan kelas atau mapel ini.');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'Koneksi internet diperlukan untuk membuat cadangan tersegel dan mengunduh lampiran dari server.',
    );
  }

  const classId = schoolClass.id;
  const subjectId = subject.id;
  const tahunAjaran = schoolClass.academicYear || '';
  const semester = normalizeClassSemester(schoolClass);

  onProgress?.({
    stage: 'collecting',
    percent: 12,
    message: 'Mengambil data bab, aktivitas, nilai, dan daftar hadir dari Firestore...',
  });

  // 1. Read all subcollections belonging to (classId, subjectId) with firestore.rules-compliant predicates
  const chaptersQuery = query(
    collection(db, 'classes', classId, 'subjects', subjectId, 'chapters'),
    where('classId', '==', classId),
    where('subjectId', '==', subjectId),
    limit(150),
  );
  const activitiesQuery = query(
    collection(db, 'classes', classId, 'subjects', subjectId, 'activities'),
    where('classId', '==', classId),
    where('subjectId', '==', subjectId),
    limit(300),
  );
  const activityDocsQuery = query(
    collection(db, 'classes', classId, 'subjects', subjectId, 'activityDocs'),
    limit(300),
  );
  const studentGradesQuery = query(
    collection(db, 'classes', classId, 'subjects', subjectId, 'studentGrades'),
    limit(250),
  );
  const attendanceQuery = query(
    collection(db, 'classes', classId, 'subjects', subjectId, 'attendanceSessions'),
    where('classId', '==', classId),
    where('subjectId', '==', subjectId),
    limit(300),
  );

  const [chaptersSnap, activitiesSnap, activityDocsSnap, gradesSnap, attendanceSnap] =
    await Promise.all([
      getDocs(chaptersQuery),
      getDocs(activitiesQuery),
      getDocs(activityDocsQuery),
      getDocs(studentGradesQuery),
      getDocs(attendanceQuery),
    ]);

  trackFirestoreRead('Kelas & Mapel', 'backupReadChapters', chaptersSnap.size, `classes/${classId}/subjects/${subjectId}/chapters`);
  trackFirestoreRead('Penilaian', 'backupReadActivities', activitiesSnap.size, `classes/${classId}/subjects/${subjectId}/activities`);
  trackFirestoreRead('Penilaian', 'backupReadActivityDocs', activityDocsSnap.size, `classes/${classId}/subjects/${subjectId}/activityDocs`);
  trackFirestoreRead('Penilaian', 'backupReadGrades', gradesSnap.size, `classes/${classId}/subjects/${subjectId}/studentGrades`);
  trackFirestoreRead('Daftar Hadir', 'backupReadAttendance', attendanceSnap.size, `classes/${classId}/subjects/${subjectId}/attendanceSessions`);

  const chapters: BackupRawDoc[] = chaptersSnap.docs.map((d) => ({
    id: d.id,
    data: serializeFirestoreValue(d.data()) as Record<string, unknown>,
  }));
  const activities: BackupRawDoc[] = activitiesSnap.docs.map((d) => ({
    id: d.id,
    data: serializeFirestoreValue(d.data()) as Record<string, unknown>,
  }));
  const studentGrades: BackupRawDoc[] = gradesSnap.docs.map((d) => ({
    id: d.id,
    data: serializeFirestoreValue(d.data()) as Record<string, unknown>,
  }));
  const attendanceSessions: BackupRawDoc[] = attendanceSnap.docs.map((d) => ({
    id: d.id,
    data: serializeFirestoreValue(d.data()) as Record<string, unknown>,
  }));

  const zip = new JSZip();
  const attachmentDescriptors: BackupAttachmentDescriptor[] = [];
  const fileHashes: Record<string, BackupFileIntegrityEntry> = {};
  const attachmentWarnings: string[] = [];
  const usedArchivePaths = new Set<string>();

  const reserveUniqueArchivePath = (desiredName: string): string => {
    let candidate = `files/${desiredName}`;
    let counter = 2;
    while (usedArchivePaths.has(candidate)) {
      const dotIdx = desiredName.lastIndexOf('.');
      const stem = dotIdx > 0 ? desiredName.slice(0, dotIdx) : desiredName;
      const ext = dotIdx > 0 ? desiredName.slice(dotIdx) : '';
      candidate = `files/${stem}_${counter}${ext}`;
      counter += 1;
    }
    usedArchivePaths.add(candidate);
    return candidate;
  };

  // 2. Process activityDocs and optionally download attachments from Cloudinary / legacy storage
  const rawActivityDocs = activityDocsSnap.docs;
  const serializedActivityDocs: BackupRawDoc<BackupActivityDocPayload>[] = [];

  for (let i = 0; i < rawActivityDocs.length; i += 1) {
    const docSnap = rawActivityDocs[i];
    const actId = docSnap.id;
    const raw = serializeFirestoreValue(docSnap.data()) as BackupActivityDocPayload;

    if (includeAttachments) {
      const progressPct = 28 + Math.round(((i + 1) / Math.max(1, rawActivityDocs.length)) * 38);
      onProgress?.({
        stage: 'downloading_assets',
        percent: progressPct,
        message: `Mengunduh lampiran aktivitas (${i + 1}/${rawActivityDocs.length})...`,
      });

      // 2a. Photo attachment
      const hasCloudinaryPhoto =
        raw.docPhotoStorageProvider === 'cloudinary' &&
        typeof raw.docPhotoCloudinaryPublicId === 'string' &&
        raw.docPhotoCloudinaryPublicId.trim().length > 0;
      const rawPhotoDataUrl = typeof raw.docPhotoDataUrl === 'string' ? raw.docPhotoDataUrl.trim() : '';

      if (hasCloudinaryPhoto || rawPhotoDataUrl) {
        try {
          let photoBlob: Blob | null = null;
          let photoMime =
            typeof raw.docPhotoMimeType === 'string' && raw.docPhotoMimeType
              ? raw.docPhotoMimeType
              : 'image/webp';

          if (hasCloudinaryPhoto) {
            const fetched = await fetchPrivateActivityAssetBlob({
              classId,
              subjectId,
              activityId: actId,
              kind: 'photo',
              disposition: 'attachment',
              publicId: String(raw.docPhotoCloudinaryPublicId),
              version:
                typeof raw.docPhotoCloudinaryVersion === 'number'
                  ? raw.docPhotoCloudinaryVersion
                  : undefined,
            });
            photoBlob = fetched.blob;
            photoMime = fetched.contentType || photoMime;
          } else if (isTrustedCloudinaryUrl(rawPhotoDataUrl)) {
            const res = await fetch(rawPhotoDataUrl);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            photoBlob = await res.blob();
            photoMime = res.headers.get('content-type') || photoMime;
          } else if (rawPhotoDataUrl.startsWith('data:image/')) {
            const parsed = dataUrlToBlob(rawPhotoDataUrl);
            if (parsed) {
              photoBlob = parsed.blob;
              photoMime = parsed.mimeType;
            }
          }

          if (photoBlob && photoBlob.size > 0) {
            const ext =
              (typeof raw.docPhotoCloudinaryFormat === 'string' && raw.docPhotoCloudinaryFormat) ||
              inferExtensionFromMime(photoMime, 'webp');
            const safeName = sanitizeAttachmentFileName(`foto_${actId}.${ext}`, ext);
            const archivePath = reserveUniqueArchivePath(safeName);
            const bytes = new Uint8Array(await photoBlob.arrayBuffer());
            const hash = await sha256Hex(bytes);

            zip.file(archivePath, bytes, { binary: true });
            fileHashes[archivePath] = { sha256: hash, bytes: bytes.byteLength };
            attachmentDescriptors.push({
              archivePath,
              activityId: actId,
              kind: 'photo',
              fileName: safeName,
              mimeType: photoMime,
              originalBytes:
                typeof raw.docPhotoOriginalSize === 'number' && raw.docPhotoOriginalSize > 0
                  ? raw.docPhotoOriginalSize
                  : bytes.byteLength,
              sha256: hash,
              bytes: bytes.byteLength,
            });

            // Remap URL / remote reference in data.json to local archive path
            raw.docPhotoDataUrl = archivePath;
            raw.__localPhotoPath = archivePath;
            raw.__localPhotoFileName = safeName;
            raw.__localPhotoMimeType = photoMime;
            delete raw.docPhotoCloudinaryPublicId;
            delete raw.docPhotoCloudinaryVersion;
            delete raw.docPhotoCloudinaryFormat;
            delete raw.docPhotoStorageProvider;
          }
        } catch (err) {
          attachmentWarnings.push(
            `Foto aktivitas ${actId} gagal diunduh: ${err instanceof Error ? err.message : 'kesalahan jaringan'}`,
          );
        }
      }

      // 2b. Document attachment (PDF / Office / TXT)
      const hasCloudinaryDoc =
        raw.docFileStorageProvider === 'cloudinary' &&
        typeof raw.docFileCloudinaryPublicId === 'string' &&
        raw.docFileCloudinaryPublicId.trim().length > 0;
      const chunkCount =
        typeof raw.docFileChunkCount === 'number' && raw.docFileChunkCount > 0
          ? raw.docFileChunkCount
          : 0;

      if (hasCloudinaryDoc || chunkCount > 0) {
        try {
          let docBlob: Blob | null = null;
          let docMime =
            typeof raw.docFileMimeType === 'string' && raw.docFileMimeType
              ? raw.docFileMimeType
              : 'application/octet-stream';
          const origFileName =
            typeof raw.docFileName === 'string' && raw.docFileName.trim()
              ? raw.docFileName.trim()
              : `dokumen_${actId}.pdf`;

          if (hasCloudinaryDoc) {
            const fetched = await fetchPrivateActivityAssetBlob({
              classId,
              subjectId,
              activityId: actId,
              kind: 'document',
              disposition: 'attachment',
              publicId: String(raw.docFileCloudinaryPublicId),
              version:
                typeof raw.docFileCloudinaryVersion === 'number'
                  ? raw.docFileCloudinaryVersion
                  : undefined,
            });
            docBlob = fetched.blob;
            docMime = fetched.contentType || docMime;
          } else if (chunkCount > 0) {
            // Legacy Firestore chunked document
            const chunksSnap = await getDocs(
              query(
                collection(db, 'classes', classId, 'subjects', subjectId, 'activityDocs', actId, 'fileChunks'),
                where('activityId', '==', actId),
                limit(10),
              ),
            );
            trackFirestoreRead('Penilaian', 'backupReadLegacyDocChunks', chunksSnap.size, `classes/${classId}/subjects/${subjectId}/activityDocs/${actId}/fileChunks`);
            const orderedChunks = chunksSnap.docs
              .map((c) => c.data() as { chunkIndex?: number; data?: string })
              .sort((a, b) => (a.chunkIndex ?? 0) - (b.chunkIndex ?? 0));
            const combinedB64 = orderedChunks.map((c) => c.data || '').join('');
            if (combinedB64) {
              const binaryStr = atob(combinedB64);
              const rawBytes = new Uint8Array(binaryStr.length);
              for (let j = 0; j < binaryStr.length; j += 1) {
                rawBytes[j] = binaryStr.charCodeAt(j);
              }
              let finalBlob = new Blob([rawBytes], { type: docMime });
              if (raw.docFileEncoding === 'gzip' && typeof DecompressionStream !== 'undefined') {
                const ds = new DecompressionStream('gzip');
                finalBlob = await new Response(finalBlob.stream().pipeThrough(ds), {
                  headers: { 'Content-Type': docMime },
                }).blob();
              }
              docBlob = finalBlob;
            }
          }

          if (docBlob && docBlob.size > 0) {
            const ext = inferExtensionFromMime(docMime, 'bin');
            const safeName = sanitizeAttachmentFileName(origFileName, ext);
            const archivePath = reserveUniqueArchivePath(safeName);
            const bytes = new Uint8Array(await docBlob.arrayBuffer());
            const hash = await sha256Hex(bytes);

            zip.file(archivePath, bytes, { binary: true });
            fileHashes[archivePath] = { sha256: hash, bytes: bytes.byteLength };
            attachmentDescriptors.push({
              archivePath,
              activityId: actId,
              kind: 'document',
              fileName: origFileName,
              mimeType: docMime,
              originalBytes:
                typeof raw.docFileOriginalSize === 'number' && raw.docFileOriginalSize > 0
                  ? raw.docFileOriginalSize
                  : bytes.byteLength,
              sha256: hash,
              bytes: bytes.byteLength,
            });

            raw.__localDocPath = archivePath;
            raw.__localDocFileName = origFileName;
            raw.__localDocMimeType = docMime;
            delete raw.docFileCloudinaryPublicId;
            delete raw.docFileCloudinaryVersion;
            delete raw.docFileCloudinaryFormat;
            delete raw.docFileStorageProvider;
            raw.docFileChunkCount = 0;
          }
        } catch (err) {
          attachmentWarnings.push(
            `Dokumen aktivitas ${actId} gagal diunduh: ${err instanceof Error ? err.message : 'kesalahan jaringan'}`,
          );
        }
      }
    } else {
      // Text-only backup: strip remote Cloudinary / binary payloads cleanly so restore won't point to broken objects
      raw.docPhotoDataUrl = '';
      delete raw.docPhotoStorageProvider;
      delete raw.docPhotoCloudinaryPublicId;
      delete raw.docPhotoCloudinaryVersion;
      delete raw.docPhotoCloudinaryFormat;
      delete raw.docPhotoMimeType;
      delete raw.docPhotoOriginalSize;
      delete raw.docPhotoCompressedSize;
      delete raw.docFileName;
      delete raw.docFileMimeType;
      delete raw.docFileOriginalSize;
      delete raw.docFileStoredSize;
      delete raw.docFileEncoding;
      delete raw.docFileChunkCount;
      delete raw.docFileStorageProvider;
      delete raw.docFileCloudinaryPublicId;
      delete raw.docFileCloudinaryVersion;
      delete raw.docFileCloudinaryFormat;
    }

    serializedActivityDocs.push({ id: actId, data: raw });
  }

  // If text-only backup, mark activities hasPhoto/hasDocFile false so UI stays accurate after restore
  const finalActivities: BackupRawDoc[] = includeAttachments
    ? activities
    : activities.map((act) => ({
        id: act.id,
        data: {
          ...act.data,
          hasPhoto: false,
          hasDocFile: false,
        },
      }));

  // 3. Serialize data.json and compute SHA-256
  onProgress?.({
    stage: 'sealing',
    percent: 72,
    message: 'Menghitung sidik jari SHA-256 dan menyegel arsip dengan tanda tangan server...',
  });

  const dataPayload: BackupDataPayload = {
    versiSkema: '2.0',
    scope: {
      tahunAjaran,
      semester,
      kelasId: classId,
      namaKelas: schoolClass.name,
      mapelId: subjectId,
      namaMapel: subject.name,
    },
    subjectSettings: {
      kkm: subject.kkm,
      combinedWeights: subject.combinedWeights,
      nonTestSource: subject.nonTestSource,
      nonTestActivityIds: subject.nonTestActivityIds,
      reportFormatId: subject.reportFormatId,
    },
    attachments: attachmentDescriptors,
    collections: {
      chapters,
      activities: finalActivities,
      activityDocs: serializedActivityDocs,
      studentGrades,
      attendanceSessions,
    },
  };

  const dataJsonText = JSON.stringify(dataPayload, null, 2);
  const dataJsonBytes = new TextEncoder().encode(dataJsonText);
  const dataSha256 = await sha256Hex(dataJsonBytes);

  const jumlahDokumen =
    chapters.length +
    finalActivities.length +
    serializedActivityDocs.length +
    studentGrades.length +
    attendanceSessions.length;

  const issuedAtMs = Date.now();
  const nonce = generateSecureNonceHex(16);
  const entryList = ['manifest.json', 'data.json', 'integrity.seal', ...Object.keys(fileHashes)].sort();

  const manifest: BackupManifest = {
    versiSkema: '2.0',
    guruId: cleanUid,
    guruEmail: guruEmail.trim().toLowerCase(),
    guruName: guruName.trim() || guruEmail.trim() || 'Guru SIAKAD',
    tahunAjaran,
    semester,
    kelasId: classId,
    namaKelas: schoolClass.name,
    mapelId: subjectId,
    namaMapel: subject.name,
    tanggalBackup: new Date(issuedAtMs).toISOString(),
    jumlahDokumen,
    rincianDokumen: {
      chapters: chapters.length,
      activities: finalActivities.length,
      activityDocs: serializedActivityDocs.length,
      studentGrades: studentGrades.length,
      attendanceSessions: attendanceSessions.length,
    },
    sertakanLampiran: includeAttachments,
    jumlahLampiran: attachmentDescriptors.length,
    integrity: {
      dataSha256,
      dataBytes: dataJsonBytes.byteLength,
      fileHashes,
      entryList,
      nonce,
      issuedAtMs,
    },
  };

  const manifestJsonText = JSON.stringify(manifest, null, 2);
  const manifestJsonBytes = new TextEncoder().encode(manifestJsonText);
  const manifestSha256 = await sha256Hex(manifestJsonBytes);

  const structureCanonical = computeArchiveStructureCanonicalString({
    manifestSha256,
    manifestBytes: manifestJsonBytes.byteLength,
    dataSha256,
    dataBytes: dataJsonBytes.byteLength,
    fileHashes,
    entryList,
  });
  const archiveStructureSha256 = await sha256StringHex(structureCanonical);

  // Obtain server-side HMAC-SHA256 cryptographic seal (cannot be forged client-side)
  const serverSeal = await requestServerBackupSeal({
    schemaVersion: '2.0',
    guruId: cleanUid,
    tahunAjaran,
    semester,
    kelasId: classId,
    mapelId: subjectId,
    dataSha256,
    manifestSha256,
    archiveStructureSha256,
    nonce,
    issuedAtMs,
  });

  const sealFilePayload: BackupSealFile = {
    schemaVersion: '2.0',
    alg: serverSeal.alg,
    signature: serverSeal.signature,
    commentSeal: serverSeal.commentSeal,
    manifestSha256,
    manifestBytes: manifestJsonBytes.byteLength,
    archiveStructureSha256,
    nonce,
    issuedAtMs,
  };

  onProgress?.({
    stage: 'packaging',
    percent: 88,
    message: 'Mengemas arsip .zip tersegel untuk diunduh...',
  });

  zip.file('manifest.json', manifestJsonBytes, { binary: true });
  zip.file('data.json', dataJsonBytes, { binary: true });
  zip.file('integrity.seal', JSON.stringify(sealFilePayload, null, 2));

  const archiveBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    comment: serverSeal.commentSeal,
  });

  // Build requested archive filename:
  // backup_[mapel]_[kelas]_[tahunAjaran]_[semester]_[tanggal].zip
  const datePart = new Date(issuedAtMs).toISOString().slice(0, 10);
  const fileName = [
    'backup',
    sanitizeFileSlug(subject.name, 'mapel', 28),
    sanitizeFileSlug(schoolClass.name, 'kelas', 24),
    sanitizeFileSlug(tahunAjaran, 'ta', 16),
    sanitizeFileSlug(semester, 'sem', 12),
    datePart,
  ].join('_') + '.zip';

  // Trigger clean browser download
  const objectUrl = URL.createObjectURL(archiveBlob);
  try {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }

  onProgress?.({
    stage: 'done',
    percent: 100,
    message: `Backup berhasil dibuat dan diunduh (${fileName}).`,
  });

  return {
    fileName,
    manifest,
    archiveBytes: archiveBlob.size,
    attachmentWarnings,
  };
}

// ==================== TAMPER-PROOF ARCHIVE INSPECTOR ====================

function isSafeArchiveEntryPath(entryName: string): boolean {
  if (!entryName || entryName.length > 240) return false;
  if (entryName.startsWith('/') || entryName.startsWith('\\')) return false;
  if (entryName.includes('..') || entryName.includes('\\') || entryName.includes('\0')) {
    return false;
  }
  return true;
}

export async function inspectAndVerifyBackupZip(params: {
  file: File;
  currentUserUid: string;
  isAdmin: boolean;
}): Promise<VerifiedBackupArchive> {
  const { file, currentUserUid, isAdmin } = params;

  if (!file.name.toLowerCase().endsWith('.zip')) {
    throw new Error('Format file tidak didukung. Unggah arsip cadangan berekstensi .zip.');
  }
  if (file.size <= 0) {
    throw new Error('File backup kosong atau rusak (corrupt).');
  }
  if (file.size > MAX_ARCHIVE_FILE_BYTES) {
    throw new Error('Ukuran file arsip melebihi batas keamanan maksimal (50 MB).');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'Koneksi internet diperlukan untuk memverifikasi segel keamanan arsip dengan server sebelum pemulihan.',
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new Error('File tidak dapat dibaca sebagai arsip ZIP yang valid (file rusak / corrupt).');
  }

  // 1. Check ZIP-level anti-repack comment seal
  const zipComment = ((zip as unknown as { comment?: string }).comment || '').trim();
  if (!zipComment || !zipComment.startsWith('SIAKAD-PRESISI-SEAL-V2:')) {
    throw new Error(
      'Arsip tidak memiliki segel keamanan resmi SIAKAD Presisi atau terdeteksi pernah dibongkar/dikemas ulang (file tidak valid / corrupt).',
    );
  }

  // 2. Inspect every ZIP entry for path traversal, extra files, symlinks, and zip bombs
  const actualFileEntries: string[] = [];
  const rawZipEntries = Object.values(zip.files);
  if (rawZipEntries.length > MAX_ARCHIVE_ENTRIES) {
    throw new Error('Struktur arsip melebihi batas jumlah file yang diizinkan (corrupt).');
  }

  for (const entry of rawZipEntries) {
    if (!isSafeArchiveEntryPath(entry.name)) {
      throw new Error(
        'Struktur path di dalam arsip mengandung karakter terlarang dan dinyatakan tidak valid (corrupt).',
      );
    }
    // Reject symlinks if unix permissions present (0120000)
    const unixMode = (entry as unknown as { unixPermissions?: number | null }).unixPermissions;
    if (typeof unixMode === 'number' && (unixMode & 0o170000) === 0o120000) {
      throw new Error('Arsip mengandung tautan simbolik tidak sah (file tidak valid / corrupt).');
    }
    if (entry.dir) {
      // Only allow the `files/` directory entry itself
      if (entry.name !== 'files/') {
        throw new Error(
          'Arsip mengandung folder tambahan yang tidak dikenali — terdeteksi pernah dibongkar/dimodifikasi (corrupt).',
        );
      }
      continue;
    }
    actualFileEntries.push(entry.name);
  }

  const manifestEntry = zip.file('manifest.json');
  const dataEntry = zip.file('data.json');
  const sealEntry = zip.file('integrity.seal');
  if (!manifestEntry || !dataEntry || !sealEntry) {
    throw new Error(
      'File backup tidak lengkap (manifest.json, data.json, atau segel integritas hilang). Arsip dianggap corrupt.',
    );
  }

  // 3. Read raw bytes of manifest.json, data.json, integrity.seal
  const [manifestBytes, dataBytes, sealBytes] = await Promise.all([
    manifestEntry.async('uint8array'),
    dataEntry.async('uint8array'),
    sealEntry.async('uint8array'),
  ]);

  if (dataBytes.byteLength > MAX_DATA_JSON_BYTES || manifestBytes.byteLength > 2 * 1024 * 1024) {
    throw new Error('Ukuran payload JSON di dalam arsip melebihi batas aman (corrupt).');
  }

  const safeParseBackupJson = <T,>(bytes: Uint8Array): T =>
    JSON.parse(new TextDecoder().decode(bytes), (key, value) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return undefined;
      }
      return value;
    }) as T;

  let manifest: BackupManifest;
  let seal: BackupSealFile;
  let data: BackupDataPayload;
  try {
    manifest = safeParseBackupJson<BackupManifest>(manifestBytes);
    seal = safeParseBackupJson<BackupSealFile>(sealBytes);
    data = safeParseBackupJson<BackupDataPayload>(dataBytes);
  } catch {
    throw new Error('Isi JSON di dalam arsip rusak dan tidak dapat diproses (file corrupt).');
  }

  // 4. Validate manifest & seal schema strictly
  if (
    !manifest ||
    manifest.versiSkema !== '2.0' ||
    !manifest.integrity ||
    !seal ||
    seal.schemaVersion !== '2.0' ||
    seal.alg !== 'HMAC-SHA256' ||
    !data ||
    data.versiSkema !== '2.0' ||
    !data.collections
  ) {
    throw new Error(
      'Format skema atau segel kriptografi arsip tidak dikenali. File tidak valid atau sudah dimodifikasi (corrupt).',
    );
  }

  // 5. Cross-check comment seal & detached seal fields
  if (
    zipComment !== seal.commentSeal ||
    seal.nonce !== manifest.integrity.nonce ||
    seal.issuedAtMs !== manifest.integrity.issuedAtMs
  ) {
    throw new Error(
      'Segel keamanan arsip tidak sinkron — file terdeteksi pernah dibongkar atau dimodifikasi (corrupt).',
    );
  }

  // 6. Strict file entry allowlist check (no injected files like .DS_Store, no missing files)
  const expectedEntries = [
    'manifest.json',
    'data.json',
    'integrity.seal',
    ...Object.keys(manifest.integrity.fileHashes || {}),
  ].sort();
  const sortedActualEntries = [...actualFileEntries].sort();
  if (
    sortedActualEntries.length !== expectedEntries.length ||
    sortedActualEntries.some((name, idx) => name !== expectedEntries[idx])
  ) {
    throw new Error(
      'Daftar file di dalam arsip tidak sesuai dengan segel asli — arsip terdeteksi pernah dibongkar, ditambah, atau dikurangi (file corrupt).',
    );
  }

  // 7. Recompute exact SHA-256 of manifest.json, data.json, and EVERY file in files/
  const [actualManifestSha256, actualDataSha256] = await Promise.all([
    sha256Hex(manifestBytes),
    sha256Hex(dataBytes),
  ]);

  if (
    actualManifestSha256 !== seal.manifestSha256 ||
    manifestBytes.byteLength !== seal.manifestBytes
  ) {
    throw new Error(
      'Metadata manifest.json telah dimodifikasi dari kondisi aslinya (file backup tidak valid / corrupt).',
    );
  }
  if (
    actualDataSha256 !== manifest.integrity.dataSha256 ||
    dataBytes.byteLength !== manifest.integrity.dataBytes
  ) {
    throw new Error(
      'Isi data.json terdeteksi telah diubah atau rusak — hash integritas SHA-256 tidak cocok (file corrupt).',
    );
  }

  let totalUncompressedBytes =
    manifestBytes.byteLength + dataBytes.byteLength + sealBytes.byteLength;
  const verifiedFileHashes: Record<string, BackupFileIntegrityEntry> = {};

  for (const [archivePath, expectedMeta] of Object.entries(manifest.integrity.fileHashes || {})) {
    if (!archivePath.startsWith('files/') || !isSafeArchiveEntryPath(archivePath)) {
      throw new Error('Path file lampiran di dalam arsip tidak valid (corrupt).');
    }
    const fEntry = zip.file(archivePath);
    if (!fEntry) {
      throw new Error(`Lampiran ${archivePath} hilang dari arsip backup (file corrupt).`);
    }
    const fBytes = await fEntry.async('uint8array');
    totalUncompressedBytes += fBytes.byteLength;
    if (totalUncompressedBytes > MAX_ARCHIVE_FILE_BYTES) {
      throw new Error('Total ukuran data hasil ekstraksi melebihi batas aman (corrupt).');
    }
    const actualFileHash = await sha256Hex(fBytes);
    if (actualFileHash !== expectedMeta.sha256 || fBytes.byteLength !== expectedMeta.bytes) {
      throw new Error(
        `Lampiran "${archivePath}" terdeteksi telah dimodifikasi atau rusak (hash tidak cocok / corrupt).`,
      );
    }
    verifiedFileHashes[archivePath] = {
      sha256: actualFileHash,
      bytes: fBytes.byteLength,
    };
  }

  const recomputedStructureCanonical = computeArchiveStructureCanonicalString({
    manifestSha256: actualManifestSha256,
    manifestBytes: manifestBytes.byteLength,
    dataSha256: actualDataSha256,
    dataBytes: dataBytes.byteLength,
    fileHashes: verifiedFileHashes,
    entryList: sortedActualEntries,
  });
  const recomputedStructureSha256 = await sha256StringHex(recomputedStructureCanonical);

  if (recomputedStructureSha256 !== seal.archiveStructureSha256) {
    throw new Error(
      'Struktur integritas arsip tidak cocok — arsip terdeteksi pernah dibongkar/dikemas ulang (file corrupt).',
    );
  }

  // 8. Enforce account ownership before even calling server verification
  if (!isAdmin && manifest.guruId !== currentUserUid.trim()) {
    throw new Error(
      'File backup ini milik akun guru lain dan tidak dapat dipulihkan menggunakan akun Anda.',
    );
  }

  // 9. Cryptographic HMAC-SHA256 verification on backend server (timingSafeEqual)
  const serverVerification = await requestServerBackupVerification({
    schemaVersion: '2.0',
    guruId: manifest.guruId,
    tahunAjaran: manifest.tahunAjaran,
    semester: manifest.semester,
    kelasId: manifest.kelasId,
    mapelId: manifest.mapelId,
    dataSha256: actualDataSha256,
    manifestSha256: actualManifestSha256,
    archiveStructureSha256: recomputedStructureSha256,
    nonce: seal.nonce,
    issuedAtMs: seal.issuedAtMs,
    signature: seal.signature,
    commentSeal: zipComment,
  });

  if (!serverVerification.valid) {
    throw new Error(
      serverVerification.reason ||
        'Verifikasi tanda tangan keamanan gagal. File backup tidak valid atau pernah dimodifikasi (corrupt).',
    );
  }

  // 10. Validate collections arrays exist
  const cols = data.collections;
  if (
    !Array.isArray(cols.chapters) ||
    !Array.isArray(cols.activities) ||
    !Array.isArray(cols.activityDocs) ||
    !Array.isArray(cols.studentGrades) ||
    !Array.isArray(cols.attendanceSessions)
  ) {
    throw new Error('Struktur koleksi data.json tidak lengkap (file corrupt).');
  }

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    manifest,
    seal,
    data,
    zip,
  };
}

// ==================== FIRESTORE RULES-COMPLIANT SANITIZERS ====================

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.slice(0, maxLen);
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeChapterDoc(
  raw: Record<string, unknown>,
  targetClassId: string,
  targetSubjectId: string,
  uid: string,
  existingMeta?: { createdBy: string; createdAt: unknown },
): Record<string, unknown> {
  return {
    classId: targetClassId,
    subjectId: targetSubjectId,
    title: clampStr(raw.title, FIELD_LIMITS.chapterTitleMax, 'Bab Tanpa Judul').trim() || 'Bab',
    learningObjective: clampStr(raw.learningObjective, FIELD_LIMITS.learningObjectiveMax, ''),
    orderIndex: Math.trunc(clampNum(raw.orderIndex, 0, 1000, 0)),
    createdBy: existingMeta?.createdBy || uid,
    createdAt: existingMeta?.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function sanitizeActivityDocMeta(
  raw: Record<string, unknown>,
  targetClassId: string,
  targetSubjectId: string,
  uid: string,
  existingMeta?: { createdBy: string; createdAt: unknown },
): Record<string, unknown> {
  const category = VALID_CATEGORIES.has(raw.category as ActivityCategory)
    ? (raw.category as ActivityCategory)
    : 'chapter_activity';
  const activityType = VALID_ACTIVITY_TYPES.has(raw.activityType as ActivityType)
    ? (raw.activityType as ActivityType)
    : 'Tugas Individu';
  const rawDate = typeof raw.date === 'string' && ISO_DATE_RE.test(raw.date)
    ? raw.date
    : new Date().toISOString().slice(0, 10);
  const payload: Record<string, unknown> = {
    classId: targetClassId,
    subjectId: targetSubjectId,
    chapterId: clampStr(raw.chapterId, 128, ''),
    category,
    title: clampStr(raw.title, FIELD_LIMITS.activityTitleMax, 'Aktivitas').trim() || 'Aktivitas',
    date: rawDate,
    dayName: clampStr(raw.dayName, 20, 'Senin').trim() || 'Senin',
    activityType,
    customTypeLabel: clampStr(raw.customTypeLabel, 60, ''),
    docText: clampStr(raw.docText, 2000, ''),
    hasPhoto: raw.hasPhoto === true,
    hasDocFile: raw.hasDocFile === true,
    hasLink: raw.hasLink === true,
    orderIndex: Math.trunc(clampNum(raw.orderIndex, 0, 1000, 0)),
    createdBy: existingMeta?.createdBy || uid,
    createdAt: existingMeta?.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (VALID_ASSESSMENT_CATEGORIES.has(raw.assessmentCategory as AssessmentCategory)) {
    payload.assessmentCategory = raw.assessmentCategory;
  }
  if (VALID_SUMATIF_SCOPES.has(raw.sumatifScope as SumatifScope)) {
    payload.sumatifScope = raw.sumatifScope;
  }
  if (typeof raw.objectiveIndex === 'number' && Number.isFinite(raw.objectiveIndex)) {
    payload.objectiveIndex = Math.trunc(clampNum(raw.objectiveIndex, 0, 50, 0));
  }
  if (typeof raw.objectiveText === 'string' && raw.objectiveText.trim()) {
    payload.objectiveText = clampStr(raw.objectiveText, 300, '');
  }
  return payload;
}

function sanitizeActivityDocumentationDoc(
  raw: Record<string, unknown>,
  activityId: string,
  uid: string,
  existingMeta?: { createdAt: unknown },
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    activityId,
    docText: clampStr(raw.docText, 5000, ''),
    docPhotoDataUrl: clampStr(raw.docPhotoDataUrl, 450_000, ''),
    updatedBy: uid,
    createdAt: existingMeta?.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const optionalStringLimits: Record<string, number> = {
    docPhotoCloudinaryPublicId: 240,
    docPhotoCloudinaryFormat: 20,
    docPhotoMimeType: 80,
    docFileName: 180,
    docFileMimeType: 120,
    docFileCloudinaryPublicId: 240,
    docFileCloudinaryFormat: 20,
    docLinkUrl: 1000,
    docLinkTitle: 200,
    docLinkDescription: 400,
    docLinkImage: 1000,
    docLinkSiteName: 100,
  };
  for (const [k, maxLen] of Object.entries(optionalStringLimits)) {
    if (typeof raw[k] === 'string' && (raw[k] as string).length > 0) {
      payload[k] = clampStr(raw[k], maxLen);
    }
  }

  if (raw.docPhotoStorageProvider === 'cloudinary' || raw.docPhotoStorageProvider === 'firestore') {
    payload.docPhotoStorageProvider = raw.docPhotoStorageProvider;
  }
  if (raw.docFileStorageProvider === 'cloudinary' || raw.docFileStorageProvider === 'firestore') {
    payload.docFileStorageProvider = raw.docFileStorageProvider;
  }
  if (raw.docFileEncoding === 'none' || raw.docFileEncoding === 'gzip') {
    payload.docFileEncoding = raw.docFileEncoding;
  }
  if (typeof raw.docPhotoOriginalSize === 'number' && raw.docPhotoOriginalSize >= 0) {
    payload.docPhotoOriginalSize = Math.trunc(clampNum(raw.docPhotoOriginalSize, 0, 10_000_000, 0));
  }
  if (typeof raw.docPhotoCompressedSize === 'number' && raw.docPhotoCompressedSize >= 0) {
    payload.docPhotoCompressedSize = Math.trunc(clampNum(raw.docPhotoCompressedSize, 0, 10_000_000, 0));
  }
  if (typeof raw.docPhotoCloudinaryVersion === 'number' && raw.docPhotoCloudinaryVersion >= 0) {
    payload.docPhotoCloudinaryVersion = Math.trunc(raw.docPhotoCloudinaryVersion);
  }
  if (typeof raw.docFileOriginalSize === 'number' && raw.docFileOriginalSize >= 0) {
    payload.docFileOriginalSize = Math.trunc(clampNum(raw.docFileOriginalSize, 0, 5_000_000, 0));
  }
  if (typeof raw.docFileStoredSize === 'number' && raw.docFileStoredSize >= 0) {
    payload.docFileStoredSize = Math.trunc(clampNum(raw.docFileStoredSize, 0, 5_000_000, 0));
  }
  if (typeof raw.docFileChunkCount === 'number' && raw.docFileChunkCount >= 0) {
    payload.docFileChunkCount = Math.trunc(clampNum(raw.docFileChunkCount, 0, 6, 0));
  }
  if (typeof raw.docFileCloudinaryVersion === 'number' && raw.docFileCloudinaryVersion >= 0) {
    payload.docFileCloudinaryVersion = Math.trunc(raw.docFileCloudinaryVersion);
  }

  return payload;
}

function sanitizeStudentGradeDoc(
  raw: Record<string, unknown>,
  studentId: string,
  uid: string,
  existingDoc?: {
    createdAt: unknown;
    scores: Record<string, number | null>;
    remedialMeta?: Record<string, StudentGradeSpecialEntry>;
  },
): Record<string, unknown> {
  const incomingScores: Record<string, number | null> = {};
  if (raw.scores && typeof raw.scores === 'object' && !Array.isArray(raw.scores)) {
    for (const [actId, val] of Object.entries(raw.scores as Record<string, unknown>)) {
      if (!SAFE_ID_RE.test(actId)) continue;
      if (typeof val === 'number' && Number.isFinite(val)) {
        incomingScores[actId] = Math.min(100, Math.max(0, val));
      } else if (val === null) {
        incomingScores[actId] = null;
      }
    }
  }

  const mergedScores = existingDoc
    ? { ...existingDoc.scores, ...incomingScores }
    : incomingScores;

  // Cap at 250 keys per firestore.rules
  const cappedScores: Record<string, number | null> = {};
  for (const key of Object.keys(mergedScores).slice(0, 250)) {
    cappedScores[key] = mergedScores[key];
  }

  const payload: Record<string, unknown> = {
    studentId,
    scores: cappedScores,
    updatedBy: uid,
    createdAt: existingDoc?.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const rawMeta =
    raw.remedialMeta && typeof raw.remedialMeta === 'object' && !Array.isArray(raw.remedialMeta)
      ? (raw.remedialMeta as Record<string, StudentGradeSpecialEntry>)
      : undefined;
  const mergedMeta =
    existingDoc?.remedialMeta || rawMeta
      ? { ...(existingDoc?.remedialMeta || {}), ...(rawMeta || {}) }
      : undefined;
  if (mergedMeta && Object.keys(mergedMeta).length > 0) {
    const cappedMeta: Record<string, StudentGradeSpecialEntry> = {};
    for (const key of Object.keys(mergedMeta).slice(0, 250)) {
      cappedMeta[key] = mergedMeta[key];
    }
    payload.remedialMeta = cappedMeta;
  }

  return payload;
}

function sanitizeAttendanceSessionDoc(
  raw: Record<string, unknown>,
  targetClassId: string,
  targetSubjectId: string,
  uid: string,
  existingMeta?: { createdBy: string; createdAt: unknown },
): Record<string, unknown> {
  const rawDate =
    typeof raw.date === 'string' && ISO_DATE_RE.test(raw.date)
      ? raw.date
      : new Date().toISOString().slice(0, 10);

  const sanitizedRecords: Record<string, AttendanceStatus> = {};
  if (raw.records && typeof raw.records === 'object' && !Array.isArray(raw.records)) {
    for (const [stuId, st] of Object.entries(raw.records as Record<string, unknown>).slice(0, 200)) {
      if (SAFE_ID_RE.test(stuId) && VALID_ATTENDANCE_STATUSES.has(st as AttendanceStatus)) {
        sanitizedRecords[stuId] = st as AttendanceStatus;
      }
    }
  }

  const sanitizedNotes: Record<string, string> = {};
  if (raw.notes && typeof raw.notes === 'object' && !Array.isArray(raw.notes)) {
    for (const [stuId, note] of Object.entries(raw.notes as Record<string, unknown>).slice(0, 200)) {
      if (SAFE_ID_RE.test(stuId) && typeof note === 'string' && note.trim()) {
        sanitizedNotes[stuId] = clampStr(note.trim(), FIELD_LIMITS.attendanceNoteMax);
      }
    }
  }

  const payload: Record<string, unknown> = {
    classId: targetClassId,
    subjectId: targetSubjectId,
    meetingNumber: Math.trunc(clampNum(raw.meetingNumber, 1, 500, 1)),
    date: rawDate,
    dayName: clampStr(raw.dayName, 20, 'Senin').trim() || 'Senin',
    topic: clampStr(raw.topic, 200, ''),
    records: sanitizedRecords,
    createdBy: existingMeta?.createdBy || uid,
    createdAt: existingMeta?.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (Object.keys(sanitizedNotes).length > 0) {
    payload.notes = sanitizedNotes;
  }

  return payload;
}

// ==================== CHUNKED WRITEBATCH EXECUTOR ====================

type BatchOperation =
  | { kind: 'set'; ref: ReturnType<typeof doc>; data: Record<string, unknown> }
  | { kind: 'delete'; ref: ReturnType<typeof doc> };

async function commitChunkedWriteBatches(
  operations: BatchOperation[],
  onBatchProgress?: (completed: number, total: number) => void,
): Promise<void> {
  if (operations.length === 0) return;
  let completed = 0;
  for (let i = 0; i < operations.length; i += MAX_BATCH_OPS) {
    const slice = operations.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const op of slice) {
      if (op.kind === 'set') {
        batch.set(op.ref, op.data);
      } else {
        batch.delete(op.ref);
      }
    }
    await batch.commit();
    completed += slice.length;
    onBatchProgress?.(completed, operations.length);
  }
}

// ==================== RESTORE EXECUTION ====================

export async function restoreAcademicBackupArchive(params: {
  verifiedArchive: VerifiedBackupArchive;
  targetClass: SchoolClass;
  targetSubject: Subject;
  mode: RestoreMode;
  currentUserUid: string;
  isAdmin: boolean;
  onProgress?: (update: RestoreProgressUpdate) => void;
}): Promise<RestoreExecutionResult> {
  const {
    verifiedArchive,
    targetClass,
    targetSubject,
    mode,
    currentUserUid,
    isAdmin,
    onProgress,
  } = params;

  const uid = currentUserUid.trim();
  if (!uid) {
    throw new Error('Akun pengguna belum terautentikasi.');
  }
  if (!isAdmin && (targetClass.createdBy !== uid || targetSubject.createdBy !== uid)) {
    throw new Error('Anda tidak memiliki izin menulis ke kelas atau mata pelajaran target ini.');
  }
  if (!isAdmin && verifiedArchive.manifest.guruId !== uid) {
    throw new Error('File backup milik akun guru lain tidak dapat dipulihkan.');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Koneksi internet diperlukan untuk memulihkan data dan mengunggah lampiran.');
  }

  const targetClassId = targetClass.id;
  const targetSubjectId = targetSubject.id;
  const targetAcademicYear = targetClass.academicYear || '';
  const targetSemester = normalizeClassSemester(targetClass);

  // Step 1: Extract & deserialize Timestamps
  onProgress?.({
    stage: 'extracting',
    percent: 12,
    message: 'Mengekstrak data.json dan mengonversi stempel waktu Firestore...',
  });

  const deserializedData = deserializeFirestoreValue(verifiedArchive.data) as BackupDataPayload;
  const { chapters, activities, activityDocs, studentGrades, attendanceSessions } =
    deserializedData.collections;

  // Step 2: Re-upload attachments in files/ to Cloudinary & remap URLs in activityDocs
  const attachmentWarnings: string[] = [];
  let attachmentsUploaded = 0;

  const remappedActivityDocs: BackupRawDoc<BackupActivityDocPayload>[] = [];
  const legacyChunkWrites: { activityId: string; chunkIndex: number; data: string }[] = [];

  const attachmentEntries = verifiedArchive.data.attachments || [];
  const attachmentCount = attachmentEntries.length;
  let processedAttachments = 0;

  const folderPath = `siakad-restore/${sanitizeFileSlug(targetAcademicYear, 'ta', 16)}/${sanitizeFileSlug(targetSemester, 'sem', 10)}/${targetClassId}/${targetSubjectId}`;

  const attachmentMetaByPath = new Map<string, BackupAttachmentDescriptor>();
  for (const desc of attachmentEntries) {
    attachmentMetaByPath.set(desc.archivePath, desc);
  }

  for (const docItem of activityDocs) {
    if (!SAFE_ID_RE.test(docItem.id)) continue;
    const actId = docItem.id;
    const cloned: BackupActivityDocPayload = { ...docItem.data };

    const localPhotoPath =
      typeof cloned.__localPhotoPath === 'string' && cloned.__localPhotoPath.startsWith('files/')
        ? cloned.__localPhotoPath
        : typeof cloned.docPhotoDataUrl === 'string' && cloned.docPhotoDataUrl.startsWith('files/')
          ? cloned.docPhotoDataUrl
          : '';

    const localDocPath =
      typeof cloned.__localDocPath === 'string' && cloned.__localDocPath.startsWith('files/')
        ? cloned.__localDocPath
        : '';

    delete cloned.__localPhotoPath;
    delete cloned.__localPhotoFileName;
    delete cloned.__localPhotoMimeType;
    delete cloned.__localDocPath;
    delete cloned.__localDocFileName;
    delete cloned.__localDocMimeType;

    // 2a. Upload restored photo
    if (localPhotoPath) {
      processedAttachments += 1;
      onProgress?.({
        stage: 'uploading_assets',
        percent: 18 + Math.round((processedAttachments / Math.max(1, attachmentCount)) * 34),
        message: `Mengunggah ulang lampiran ke Cloudinary (${processedAttachments}/${attachmentCount})...`,
      });

      const entry = verifiedArchive.zip.file(localPhotoPath);
      const desc = attachmentMetaByPath.get(localPhotoPath);
      if (entry) {
        try {
          const bytes = await entry.async('uint8array');
          const mimeType = desc?.mimeType || 'image/webp';
          const fileName = desc?.fileName || `foto_${actId}.webp`;
          const blob = new Blob([new Uint8Array(bytes)], { type: mimeType });
          const dataBase64 = await blobToBase64(blob);

          const serverUpload = await uploadPrivateFileToCloudinary({
            classId: targetClassId,
            subjectId: targetSubjectId,
            activityId: actId,
            kind: 'photo',
            fileName,
            mimeType,
            encoding: 'none',
            dataBase64,
            originalBytes: desc?.originalBytes || bytes.byteLength,
          });

          if (serverUpload.ok) {
            cloned.docPhotoStorageProvider = 'cloudinary';
            cloned.docPhotoCloudinaryPublicId = serverUpload.result.publicId;
            cloned.docPhotoCloudinaryVersion = serverUpload.result.version;
            cloned.docPhotoCloudinaryFormat = serverUpload.result.format;
            cloned.docPhotoMimeType = serverUpload.result.mimeType;
            cloned.docPhotoCompressedSize = serverUpload.result.bytes;
            cloned.docPhotoDataUrl = '';
            attachmentsUploaded += 1;
          } else {
            // Try Unsigned Upload Preset (resource_type: 'auto') if configured
            const unsigned = await uploadBlobViaUnsignedPreset({
              blob,
              fileName,
              folder: folderPath,
            });
            if (unsigned) {
              cloned.docPhotoStorageProvider = 'firestore';
              cloned.docPhotoDataUrl = unsigned.secureUrl;
              cloned.docPhotoCloudinaryPublicId = unsigned.publicId;
              cloned.docPhotoCloudinaryVersion = unsigned.version;
              cloned.docPhotoCloudinaryFormat = unsigned.format;
              cloned.docPhotoMimeType = mimeType;
              cloned.docPhotoCompressedSize = unsigned.bytes;
              attachmentsUploaded += 1;
            } else {
              // Final graceful fallback to inline dataUrl if small enough
              const inlineUrl = `data:${mimeType};base64,${dataBase64}`;
              if (inlineUrl.length <= 440_000) {
                cloned.docPhotoStorageProvider = 'firestore';
                cloned.docPhotoDataUrl = inlineUrl;
                attachmentsUploaded += 1;
              } else {
                cloned.docPhotoDataUrl = '';
                attachmentWarnings.push(`Foto "${fileName}" dilewati karena Cloudinary belum aktif.`);
              }
            }
          }
        } catch (err) {
          cloned.docPhotoDataUrl = '';
          attachmentWarnings.push(
            `Gagal mengunggah foto aktivitas ${actId}: ${err instanceof Error ? err.message : 'error'}`,
          );
        }
      } else {
        cloned.docPhotoDataUrl = '';
      }
    }

    // 2b. Upload restored document (PDF / Office / TXT)
    if (localDocPath) {
      processedAttachments += 1;
      onProgress?.({
        stage: 'uploading_assets',
        percent: 18 + Math.round((processedAttachments / Math.max(1, attachmentCount)) * 34),
        message: `Mengunggah ulang lampiran ke Cloudinary (${processedAttachments}/${attachmentCount})...`,
      });

      const entry = verifiedArchive.zip.file(localDocPath);
      const desc = attachmentMetaByPath.get(localDocPath);
      if (entry) {
        try {
          const bytes = await entry.async('uint8array');
          const mimeType = desc?.mimeType || 'application/pdf';
          const fileName = desc?.fileName || `dokumen_${actId}.pdf`;
          const rawBlob = new Blob([new Uint8Array(bytes)], { type: mimeType });
          const { blob: preparedBlob, encoding } = await maybeGzipBlobForUpload(rawBlob);
          const dataBase64 = await blobToBase64(preparedBlob);

          const serverUpload = await uploadPrivateFileToCloudinary({
            classId: targetClassId,
            subjectId: targetSubjectId,
            activityId: actId,
            kind: 'document',
            fileName,
            mimeType,
            encoding,
            dataBase64,
            originalBytes: desc?.originalBytes || bytes.byteLength,
          });

          if (serverUpload.ok) {
            cloned.docFileStorageProvider = 'cloudinary';
            cloned.docFileCloudinaryPublicId = serverUpload.result.publicId;
            cloned.docFileCloudinaryVersion = serverUpload.result.version;
            cloned.docFileCloudinaryFormat = serverUpload.result.format;
            cloned.docFileName = fileName;
            cloned.docFileMimeType = mimeType;
            cloned.docFileOriginalSize = desc?.originalBytes || bytes.byteLength;
            cloned.docFileStoredSize = serverUpload.result.bytes;
            cloned.docFileEncoding = encoding;
            cloned.docFileChunkCount = 0;
            attachmentsUploaded += 1;
          } else {
            const unsigned = await uploadBlobViaUnsignedPreset({
              blob: rawBlob,
              fileName,
              folder: folderPath,
            });
            if (unsigned) {
              cloned.docFileStorageProvider = 'cloudinary';
              cloned.docFileCloudinaryPublicId = unsigned.publicId;
              cloned.docFileCloudinaryVersion = unsigned.version;
              cloned.docFileCloudinaryFormat = unsigned.format;
              cloned.docFileName = fileName;
              cloned.docFileMimeType = mimeType;
              cloned.docFileOriginalSize = desc?.originalBytes || bytes.byteLength;
              cloned.docFileStoredSize = unsigned.bytes;
              cloned.docFileEncoding = 'none';
              cloned.docFileChunkCount = 0;
              if (!cloned.docLinkUrl) {
                cloned.docLinkUrl = unsigned.secureUrl;
                cloned.docLinkTitle = fileName;
              }
              attachmentsUploaded += 1;
            } else {
              // Fallback to Firestore fileChunks (<= 6 chunks x 650KB)
              const CHUNK_CHAR_SIZE = 650_000;
              const chunkCount = Math.ceil(dataBase64.length / CHUNK_CHAR_SIZE);
              if (chunkCount <= 6) {
                for (let c = 0; c < chunkCount; c += 1) {
                  legacyChunkWrites.push({
                    activityId: actId,
                    chunkIndex: c,
                    data: dataBase64.slice(c * CHUNK_CHAR_SIZE, (c + 1) * CHUNK_CHAR_SIZE),
                  });
                }
                cloned.docFileStorageProvider = 'firestore';
                cloned.docFileName = fileName;
                cloned.docFileMimeType = mimeType;
                cloned.docFileOriginalSize = desc?.originalBytes || bytes.byteLength;
                cloned.docFileStoredSize = preparedBlob.size;
                cloned.docFileEncoding = encoding;
                cloned.docFileChunkCount = chunkCount;
                attachmentsUploaded += 1;
              } else {
                attachmentWarnings.push(
                  `Dokumen "${fileName}" terlalu besar untuk fallback Firestore saat Cloudinary nonaktif.`,
                );
              }
            }
          }
        } catch (err) {
          attachmentWarnings.push(
            `Gagal mengunggah dokumen aktivitas ${actId}: ${err instanceof Error ? err.message : 'error'}`,
          );
        }
      }
    }

    remappedActivityDocs.push({ id: actId, data: cloned });
  }

  // Step 3: Synchronize to Firestore with chunked writeBatch (<= 450 ops per batch)
  onProgress?.({
    stage: 'syncing_db',
    percent: 58,
    message: 'Memeriksa data target di Firestore...',
  });

  const [existingChaptersSnap, existingActivitiesSnap, existingDocsSnap, existingGradesSnap, existingSessionsSnap] =
    await Promise.all([
      getDocs(
        query(
          collection(db, 'classes', targetClassId, 'subjects', targetSubjectId, 'chapters'),
          where('classId', '==', targetClassId),
          where('subjectId', '==', targetSubjectId),
          limit(200),
        ),
      ),
      getDocs(
        query(
          collection(db, 'classes', targetClassId, 'subjects', targetSubjectId, 'activities'),
          where('classId', '==', targetClassId),
          where('subjectId', '==', targetSubjectId),
          limit(300),
        ),
      ),
      getDocs(
        query(
          collection(db, 'classes', targetClassId, 'subjects', targetSubjectId, 'activityDocs'),
          limit(300),
        ),
      ),
      getDocs(
        query(
          collection(db, 'classes', targetClassId, 'subjects', targetSubjectId, 'studentGrades'),
          limit(250),
        ),
      ),
      getDocs(
        query(
          collection(db, 'classes', targetClassId, 'subjects', targetSubjectId, 'attendanceSessions'),
          where('classId', '==', targetClassId),
          where('subjectId', '==', targetSubjectId),
          limit(300),
        ),
      ),
    ]);

  // 3a. In REPLACE mode, clear existing target data first so every restored doc is a clean create
  if (mode === 'replace') {
    onProgress?.({
      stage: 'syncing_db',
      percent: 66,
      message: 'Menghapus data lama pada target sebelum menimpa (mode Replace)...',
    });

    const deleteOps: BatchOperation[] = [];
    for (const d of existingDocsSnap.docs) {
      const chunkCount = Number(d.data()?.docFileChunkCount || 0);
      if (chunkCount > 0) {
        const cSnap = await getDocs(
          query(
            collection(db, 'classes', targetClassId, 'subjects', targetSubjectId, 'activityDocs', d.id, 'fileChunks'),
            where('activityId', '==', d.id),
            limit(10),
          ),
        );
        cSnap.docs.forEach((cDoc) => deleteOps.push({ kind: 'delete', ref: cDoc.ref }));
      }
      deleteOps.push({ kind: 'delete', ref: d.ref });
    }
    existingChaptersSnap.docs.forEach((d) => deleteOps.push({ kind: 'delete', ref: d.ref }));
    existingActivitiesSnap.docs.forEach((d) => deleteOps.push({ kind: 'delete', ref: d.ref }));
    existingGradesSnap.docs.forEach((d) => deleteOps.push({ kind: 'delete', ref: d.ref }));
    existingSessionsSnap.docs.forEach((d) => deleteOps.push({ kind: 'delete', ref: d.ref }));

    if (deleteOps.length > 0) {
      await commitChunkedWriteBatches(deleteOps);
      trackFirestoreDelete(
        'Kelas & Mapel',
        'restoreReplaceDeleteOld',
        deleteOps.length,
        `classes/${targetClassId}/subjects/${targetSubjectId}`,
      );
    }
  }

  // Build existing lookup maps for MERGE mode (so updates preserve createdBy & createdAt per firestore.rules)
  const existingChapterMap = new Map<string, { createdBy: string; createdAt: unknown }>();
  const existingActivityMap = new Map<string, { createdBy: string; createdAt: unknown }>();
  const existingActivityDocMap = new Map<string, { createdAt: unknown }>();
  const existingGradeMap = new Map<
    string,
    {
      createdAt: unknown;
      scores: Record<string, number | null>;
      remedialMeta?: Record<string, StudentGradeSpecialEntry>;
    }
  >();
  const existingSessionMap = new Map<string, { createdBy: string; createdAt: unknown }>();

  if (mode === 'merge') {
    existingChaptersSnap.docs.forEach((d) => {
      const data = d.data();
      existingChapterMap.set(d.id, {
        createdBy: String(data.createdBy || uid),
        createdAt: data.createdAt,
      });
    });
    existingActivitiesSnap.docs.forEach((d) => {
      const data = d.data();
      existingActivityMap.set(d.id, {
        createdBy: String(data.createdBy || uid),
        createdAt: data.createdAt,
      });
    });
    existingDocsSnap.docs.forEach((d) => {
      existingActivityDocMap.set(d.id, { createdAt: d.data().createdAt });
    });
    existingGradesSnap.docs.forEach((d) => {
      const data = d.data();
      existingGradeMap.set(d.id, {
        createdAt: data.createdAt,
        scores: (data.scores as Record<string, number | null>) || {},
        remedialMeta: data.remedialMeta as Record<string, StudentGradeSpecialEntry> | undefined,
      });
    });
    existingSessionsSnap.docs.forEach((d) => {
      const data = d.data();
      existingSessionMap.set(d.id, {
        createdBy: String(data.createdBy || uid),
        createdAt: data.createdAt,
      });
    });
  }

  // 3b. Build all write operations (remapped to targetClassId / targetSubjectId)
  const writeOps: BatchOperation[] = [];
  let restoredChapters = 0;
  let restoredActivities = 0;
  let restoredDocs = 0;
  let restoredGrades = 0;
  let restoredSessions = 0;

  for (const ch of chapters) {
    if (!SAFE_ID_RE.test(ch.id)) continue;
    const ref = doc(db, 'classes', targetClassId, 'subjects', targetSubjectId, 'chapters', ch.id);
    const payload = sanitizeChapterDoc(
      ch.data,
      targetClassId,
      targetSubjectId,
      uid,
      existingChapterMap.get(ch.id),
    );
    writeOps.push({ kind: 'set', ref, data: payload });
    restoredChapters += 1;
  }

  for (const act of activities) {
    if (!SAFE_ID_RE.test(act.id)) continue;
    const ref = doc(db, 'classes', targetClassId, 'subjects', targetSubjectId, 'activities', act.id);
    const payload = sanitizeActivityDocMeta(
      act.data,
      targetClassId,
      targetSubjectId,
      uid,
      existingActivityMap.get(act.id),
    );
    writeOps.push({ kind: 'set', ref, data: payload });
    restoredActivities += 1;
  }

  for (const docItem of remappedActivityDocs) {
    if (!SAFE_ID_RE.test(docItem.id)) continue;
    const ref = doc(db, 'classes', targetClassId, 'subjects', targetSubjectId, 'activityDocs', docItem.id);
    const payload = sanitizeActivityDocumentationDoc(
      docItem.data,
      docItem.id,
      uid,
      existingActivityDocMap.get(docItem.id),
    );
    writeOps.push({ kind: 'set', ref, data: payload });
    restoredDocs += 1;
  }

  for (const chunk of legacyChunkWrites) {
    const chunkRef = doc(
      db,
      'classes',
      targetClassId,
      'subjects',
      targetSubjectId,
      'activityDocs',
      chunk.activityId,
      'fileChunks',
      `chunk_${chunk.chunkIndex}`,
    );
    writeOps.push({
      kind: 'set',
      ref: chunkRef,
      data: {
        activityId: chunk.activityId,
        chunkIndex: chunk.chunkIndex,
        data: chunk.data,
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  for (const grd of studentGrades) {
    if (!SAFE_ID_RE.test(grd.id)) continue;
    const ref = doc(db, 'classes', targetClassId, 'subjects', targetSubjectId, 'studentGrades', grd.id);
    const payload = sanitizeStudentGradeDoc(
      grd.data,
      grd.id,
      uid,
      existingGradeMap.get(grd.id),
    );
    writeOps.push({ kind: 'set', ref, data: payload });
    restoredGrades += 1;
  }

  for (const sess of attendanceSessions) {
    if (!SAFE_ID_RE.test(sess.id)) continue;
    const ref = doc(db, 'classes', targetClassId, 'subjects', targetSubjectId, 'attendanceSessions', sess.id);
    const payload = sanitizeAttendanceSessionDoc(
      sess.data,
      targetClassId,
      targetSubjectId,
      uid,
      existingSessionMap.get(sess.id),
    );
    writeOps.push({ kind: 'set', ref, data: payload });
    restoredSessions += 1;
  }

  onProgress?.({
    stage: 'syncing_db',
    percent: 76,
    message: `Menyinkronkan ${writeOps.length} dokumen ke Firestore (batch maks. 450 operasi)...`,
  });

  await commitChunkedWriteBatches(writeOps, (completed, total) => {
    const pct = 76 + Math.round((completed / Math.max(1, total)) * 22);
    onProgress?.({
      stage: 'syncing_db',
      percent: pct,
      message: `Menyimpan ke Firestore (${completed}/${total} dokumen)...`,
    });
  });

  if (writeOps.length > 0) {
    trackFirestoreWrite(
      'Kelas & Mapel',
      mode === 'replace' ? 'restoreReplaceWriteBatch' : 'restoreMergeWriteBatch',
      writeOps.length,
      `classes/${targetClassId}/subjects/${targetSubjectId}`,
    );
  }

  clearAllFirestoreCache();

  onProgress?.({
    stage: 'done',
    percent: 100,
    message: 'Pemulihan & sinkronisasi selesai!',
  });

  return {
    targetClassName: targetClass.name,
    targetSubjectName: targetSubject.name,
    targetAcademicYear,
    targetSemester,
    mode,
    restoredCounts: {
      chapters: restoredChapters,
      activities: restoredActivities,
      activityDocs: restoredDocs,
      studentGrades: restoredGrades,
      attendanceSessions: restoredSessions,
      attachmentsUploaded,
    },
    attachmentWarnings,
  };
}

// Re-export helpers for UI formatting
export function formatArchiveSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatBackupDateId(iso: string): string {
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso || '-';
  }
}

export type BackupScopeSummary = {
  chapters: Chapter[];
  activities: LearningActivity[];
  sessions: AttendanceSession[];
};
