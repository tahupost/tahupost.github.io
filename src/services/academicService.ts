import {
  DocumentData,
  DocumentReference,
  DocumentSnapshot,
  Query,
  QuerySnapshot,
  collection,
  deleteDoc,
  deleteField,
  doc,
  documentId,
  getDoc,
  getDocFromCache,
  getDocs,
  getDocsFromCache,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  safeSaveDoc,
} from '../lib/firebase';
import {
  reportNetworkFailure,
  reportSnapshotSyncMeta,
  unregisterSnapshotSyncSource,
} from '../lib/syncRuntime';
import {
  CACHE_TTL,
  areNumberMapsEqual,
  getCachedArrayItem,
  getCachedValue,
  getOrFetchCached,
  invalidateCacheKey,
  invalidateCachePrefix,
  patchCachedByPrefix,
  patchCachedValue,
  setCachedValue,
} from '../lib/firestoreCache';
import {
  trackFirestoreDelete,
  trackFirestoreRead,
  trackFirestoreSkippedNoOpWrite,
  trackFirestoreWrite,
} from '../lib/firestoreUsageTracker';
import { decodeActivityDocumentChunks } from '../lib/fileCompression';
import { detectCurrentDeviceInfoAsync } from '../utils/deviceInfo';
import {
  deleteExcelTemplateFromCloudinary,
  deletePrivateFileFromCloudinary,
  fetchExcelTemplateBlob,
  fetchPrivateActivityAssetBlob,
  uploadExcelTemplateToCloudinary,
  uploadPrivateFileToCloudinary,
  warmActivityAssetCache,
  warmExcelTemplateCache,
} from '../lib/cloudinaryClient';
import { isSafeHttpUrl } from '../lib/linkPreviewClient';
import {
  AcademicSemester,
  ActivityDocumentation,
  AttendanceSession,
  AttendanceStatus,
  Chapter,
  CombinedWeights,
  DataChangeAction,
  DataChangeBatchItem,
  DataChangeEntityType,
  DataChangeLog,
  ExamRemedialSettings,
  ExcelColumnMapping,
  ExcelExportFavorite,
  ExcelExportHistoryEntry,
  ExcelMappingPreset,
  ExcelTemplateConfig,
  ExcelTemplateFile,
  FIELD_LIMITS,
  GradeLevel,
  GradingLockOverride,
  GradingPolicySettings,
  LearningActivity,
  MasterClass,
  MasterMajor,
  MasterStudent,
  MasterStudentMergeRule,
  MasterSubject,
  NonTestSourceType,
  NotificationCategory,
  NotificationTargetAudience,
  OperatorFeatureKey,
  SHORT_SHARE_ID_REGEX,
  SchoolClass,
  SchoolExcelFormat,
  SchoolReportCardFormat,
  SharedAcademicLink,
  SharedActivityDocMeta,
  SharedActivitySnapshot,
  SharedAttendanceSessionSnapshot,
  SharedChapterSnapshot,
  SharedReportMeta,
  SharedReportVisibility,
  SharedStudentSnapshot,
  StaffAccount,
  StaffRole,
  StorageProviderKind,
  Student,
  StudentGradeRecord,
  StudentGradeSpecialEntry,
  Subject,
  SystemNotification,
  UserLastContext,
  UserLoginLog,
  buildDeterministicDocId,
  buildSubjectShortId,
  createClientId,
  findOtoGradeXITargetClass,
  findSameMajorNextGradeClass,
  formatBabText,
  getStudentOtoTrack,
  getTodayIsoDate,
  isGradeXOtoClass,
  normalizeCombinedWeights,
  parseLearningObjectives,
  resolveSubjectShortId,
  sanitizeOperatorFeatures,
  stripBabPrefix,
} from '../types/academic';
import { evaluateActivityGradingPolicy } from '../utils/gradingPolicy';

function requireUid(): string {
  const uid = auth?.currentUser?.uid;
  if (!uid) throw new Error('Pengguna belum login.');
  return uid;
}

async function getDocResilient<T extends DocumentData>(
  ref: DocumentReference<T>,
): Promise<DocumentSnapshot<T>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    try {
      return await getDocFromCache(ref);
    } catch {
      // Cache miss while offline; fall through to standard getDoc so caller handles offline fallback
    }
  }
  try {
    return await getDoc(ref);
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      reportNetworkFailure();
      try {
        return await getDocFromCache(ref);
      } catch {
        // Cache miss
      }
    }
    throw err;
  }
}

async function getDocsResilient<T extends DocumentData>(
  q: Query<T>,
): Promise<QuerySnapshot<T>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    try {
      return await getDocsFromCache(q);
    } catch {
      // Fall through
    }
  }
  try {
    return await getDocs(q);
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      reportNetworkFailure();
      try {
        return await getDocsFromCache(q);
      } catch {
        // Cache miss
      }
    }
    throw err;
  }
}

let currentAuditActor: { role: StaffRole; displayName: string; email: string } | null = null;

export function setAuditActorContext(
  actor: { role: StaffRole; displayName: string; email: string } | null,
): void {
  currentAuditActor = actor;
}

function getActorMeta() {
  const user = auth?.currentUser;
  const uid = user?.uid || '';
  const email = (currentAuditActor?.email || user?.email || '')
    .trim()
    .toLowerCase()
    .slice(0, FIELD_LIMITS.emailMax);
  const displayName = (
    currentAuditActor?.displayName ||
    user?.displayName ||
    email ||
    'Pengguna'
  )
    .trim()
    .slice(0, FIELD_LIMITS.displayNameMax);
  const role: StaffRole =
    currentAuditActor?.role ||
    (email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() ? 'admin' : 'guru');
  return { uid, email, displayName, role };
}

function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (depth > 4) return null;
  if (typeof value === 'boolean' || typeof value === 'number') {
    return Number.isNaN(value) ? null : value;
  }
  if (typeof value === 'string') {
    return value.slice(0, 1200);
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, 100)
      .map((item) => sanitizeAuditValue(item, depth + 1))
      .filter((v) => v !== undefined);
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toDate === 'function' || typeof obj.toMillis === 'function') {
      return null;
    }
    const clean: Record<string, unknown> = {};
    let count = 0;
    for (const [k, v] of Object.entries(obj)) {
      if (count >= 90) break;
      if (
        k === 'createdAt' ||
        k === 'updatedAt' ||
        k === 'undoneAt' ||
        k === 'docPhotoDataUrl' ||
        k === 'fileBase64' ||
        v === undefined
      ) {
        continue;
      }
      if (typeof v === 'object' && v !== null) {
        const maybeTs = v as { toDate?: unknown };
        if (typeof maybeTs.toDate === 'function') continue;
      }
      clean[k] = sanitizeAuditValue(v, depth + 1);
      count += 1;
    }
    return clean;
  }
  return String(value).slice(0, 300);
}

function sanitizeAuditSnapshot(
  raw: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const cleaned = sanitizeAuditValue(raw, 0);
  if (!cleaned || typeof cleaned !== 'object' || Array.isArray(cleaned)) return null;
  return cleaned as Record<string, unknown>;
}

async function recordDataChange(params: {
  action: DataChangeAction;
  entityType: DataChangeEntityType;
  entityLabel: string;
  summary: string;
  targetCollectionPath: string;
  targetDocId: string;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
  batchItems?: DataChangeBatchItem[];
}): Promise<string | null> {
  const actor = getActorMeta();
  if (!actor.uid || !actor.email) return null;
  try {
    const id = createClientId('chg');
    const cleanBatch = (params.batchItems || []).slice(0, 280).map((item) => ({
      collectionPath: item.collectionPath.slice(0, FIELD_LIMITS.logPathMax),
      docId: item.docId.slice(0, 128),
      beforeData: sanitizeAuditSnapshot(item.beforeData),
      afterData: sanitizeAuditSnapshot(item.afterData),
    }));
    await safeSaveDoc(
      () =>
        setDoc(doc(db, 'changeLogs', id), {
          actorUid: actor.uid.slice(0, 128),
          actorEmail: actor.email,
          actorName: actor.displayName || 'Pengguna',
          actorRole: actor.role,
          action: params.action,
          entityType: params.entityType,
          entityLabel: (params.entityLabel || params.entityType).trim().slice(0, FIELD_LIMITS.logLabelMax) || 'Data',
          summary: (params.summary || params.action).trim().slice(0, FIELD_LIMITS.logSummaryMax) || 'Perubahan data',
          targetCollectionPath: params.targetCollectionPath.slice(0, FIELD_LIMITS.logPathMax),
          targetDocId: params.targetDocId.slice(0, 128),
          beforeData: sanitizeAuditSnapshot(params.beforeData),
          afterData: sanitizeAuditSnapshot(params.afterData),
          batchItems: cleanBatch,
          undone: false,
          undoneBy: '',
          undoneAt: null,
          createdAt: serverTimestamp(),
        }),
      { silentToast: true, timeoutMs: 2000 },
    );
    trackFirestoreWrite('Riwayat', 'recordDataChange', 1, `changeLogs/${id}`);
    invalidateCachePrefix('changeLogs:');
    return id;
  } catch (err) {
    console.warn('Gagal mencatat riwayat perubahan data:', err);
    return null;
  }
}

export async function recordUserLogin(input: {
  userId: string;
  email: string;
  displayName: string;
  role: StaffRole;
  provider?: string;
}): Promise<void> {
  if (!input.userId || !input.email) return;
  try {
    const id = createClientId('lgn');
    const deviceInfo = await detectCurrentDeviceInfoAsync(FIELD_LIMITS.deviceInfoMax);

    await setDoc(doc(db, 'loginLogs', id), {
      userId: input.userId.slice(0, 128),
      email: input.email.trim().toLowerCase().slice(0, FIELD_LIMITS.emailMax),
      displayName: (input.displayName || input.email).trim().slice(0, FIELD_LIMITS.displayNameMax),
      role: input.role,
      provider: (input.provider || 'google.com').slice(0, FIELD_LIMITS.providerMax),
      deviceInfo,
      createdAt: serverTimestamp(),
    });
    trackFirestoreWrite('Auth & Profil', 'recordUserLogin', 1, `loginLogs/${id}`);
    invalidateCachePrefix('loginLogs:');
  } catch (err) {
    console.warn('Gagal mencatat riwayat login:', err);
  }
}

export async function listLoginLogs(
  isAdminView: boolean,
  maxRows = 150,
  forceRefresh = false,
): Promise<UserLoginLog[]> {
  const path = 'loginLogs';
  const uid = isAdminView ? 'all' : requireUid();
  const cacheKey = `loginLogs:${isAdminView ? 'admin' : uid}:${maxRows}`;

  return getOrFetchCached({
    key: cacheKey,
    ttlMs: CACHE_TTL.HISTORY_LOGS,
    feature: 'Riwayat',
    operation: 'listLoginLogs',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = isAdminView
          ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(maxRows))
          : query(
              collection(db, path),
              where('userId', '==', uid),
              orderBy('createdAt', 'desc'),
              limit(maxRows),
            );
        const snap = await getDocs(q);
        trackFirestoreRead('Riwayat', 'listLoginLogs', snap.size, path);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserLoginLog, 'id'>) }));
      } catch (err) {
        // Fallback without orderBy if composite index isn't created yet
        try {
          const fallbackLimit = Math.min(Math.max(maxRows, 10), 100);
          const qFallback = isAdminView
            ? query(collection(db, path), limit(fallbackLimit))
            : query(collection(db, path), where('userId', '==', uid), limit(fallbackLimit));
          const snap = await getDocs(qFallback);
          trackFirestoreRead('Riwayat', 'listLoginLogsFallback', snap.size, path);
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserLoginLog, 'id'>) }));
          return rows
            .sort((a, b) => {
              const ta = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
              const tb = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
              return tb - ta;
            })
            .slice(0, maxRows);
        } catch {
          handleFirestoreError(err, OperationType.LIST, path);
        }
      }
    },
  });
}

export async function listChangeLogs(
  isAdminView: boolean,
  maxRows = 50,
  forceRefresh = false,
): Promise<DataChangeLog[]> {
  const path = 'changeLogs';
  const uid = isAdminView ? 'all' : requireUid();
  const cacheKey = `changeLogs:${isAdminView ? 'admin' : uid}:${maxRows}`;

  return getOrFetchCached({
    key: cacheKey,
    ttlMs: CACHE_TTL.HISTORY_LOGS,
    feature: 'Riwayat',
    operation: 'listChangeLogs',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = isAdminView
          ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(maxRows))
          : query(
              collection(db, path),
              where('actorUid', '==', uid),
              orderBy('createdAt', 'desc'),
              limit(maxRows),
            );
        const snap = await getDocs(q);
        trackFirestoreRead('Riwayat', 'listChangeLogs', snap.size, path);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DataChangeLog, 'id'>) }));
      } catch (err) {
        try {
          const fallbackLimit = Math.min(Math.max(maxRows, 20), 100);
          const qFallback = isAdminView
            ? query(collection(db, path), limit(fallbackLimit))
            : query(collection(db, path), where('actorUid', '==', uid), limit(fallbackLimit));
          const snap = await getDocs(qFallback);
          trackFirestoreRead('Riwayat', 'listChangeLogsFallback', snap.size, path);
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DataChangeLog, 'id'>) }));
          return rows
            .sort((a, b) => {
              const ta = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
              const tb = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
              return tb - ta;
            })
            .slice(0, maxRows);
        } catch {
          handleFirestoreError(err, OperationType.LIST, path);
        }
      }
    },
  });
}

// ==================== STAFF ACCOUNTS (ADMIN) ====================

export async function listStaffAccounts(forceRefresh = false): Promise<StaffAccount[]> {
  const path = 'staffAccounts';
  return getOrFetchCached({
    key: 'staffAccounts:all',
    ttlMs: CACHE_TTL.STAFF_ACCOUNTS,
    feature: 'Auth & Profil',
    operation: 'listStaffAccounts',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(collection(db, path), limit(100));
        const snap = await getDocs(q);
        trackFirestoreRead('Auth & Profil', 'listStaffAccounts', snap.size, path);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<StaffAccount, 'id'>) }))
          .sort((a, b) => a.displayName.localeCompare(b.displayName, 'id'));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function upsertStaffAccount(input: {
  email: string;
  displayName: string;
  nip: string;
  role: StaffRole;
  active: boolean;
  canAccessAllClasses: boolean;
  allowedClassIds: string[];
  operatorFeatures?: OperatorFeatureKey[];
  isEdit: boolean;
}): Promise<void> {
  const uid = requireUid();
  const emailNorm = input.email.trim().toLowerCase().slice(0, FIELD_LIMITS.emailMax);
  const path = `staffAccounts/${emailNorm}`;
  const ref = doc(db, 'staffAccounts', emailNorm);
  const sanitizedOperatorFeatures =
    input.role === 'operator' ? sanitizeOperatorFeatures(input.operatorFeatures) : [];

  try {
    const cachedExisting = getCachedArrayItem<StaffAccount>('staffAccounts:', emailNorm);
    const existingExists =
      cachedExisting !== null
        ? true
        : input.isEdit
          ? (trackFirestoreRead('Auth & Profil', 'getStaffAccount', 1, path), (await getDoc(ref)).exists())
          : false;
    const cleanPayload = {
      displayName: input.displayName.trim().slice(0, FIELD_LIMITS.displayNameMax),
      nip: input.nip.trim().slice(0, FIELD_LIMITS.nipMax),
      role: input.role,
      active: input.active,
      canAccessAllClasses: input.canAccessAllClasses,
      allowedClassIds: input.allowedClassIds.slice(0, 50),
      operatorFeatures: sanitizedOperatorFeatures,
    };
    if (existingExists) {
      await updateDoc(ref, {
        ...cleanPayload,
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Auth & Profil', 'updateStaffAccount', 1, path);
    } else {
      await setDoc(ref, {
        email: emailNorm,
        ...cleanPayload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Auth & Profil', 'createStaffAccount', 1, path);
    }
    patchCachedValue<StaffAccount[]>('staffAccounts:all', (prev) => {
      const nextItem: StaffAccount = {
        ...(cachedExisting || { createdBy: uid }),
        id: emailNorm,
        email: emailNorm,
        ...cleanPayload,
      };
      const filtered = prev.filter((item) => item.id !== emailNorm);
      return [...filtered, nextItem].sort((a, b) => a.displayName.localeCompare(b.displayName, 'id'));
    });
    invalidateCachePrefix('creatorDisplayMap:');
    if (input.isEdit && cleanPayload.displayName) {
      void syncStaffDisplayNameToSharedLinks(emailNorm, cleanPayload.displayName);
    }
  } catch (err) {
    handleFirestoreError(err, input.isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

async function syncStaffDisplayNameToSharedLinks(
  emailNorm: string,
  newDisplayName: string,
): Promise<void> {
  try {
    const linksSnap = await getDocs(query(collection(db, 'sharedAcademicLinks'), limit(200)));
    trackFirestoreRead('Berbagi Laporan', 'syncStaffDisplayNameLinks', linksSnap.size, 'sharedAcademicLinks');

    await Promise.all(
      linksSnap.docs.map(async (linkDoc) => {
        const data = linkDoc.data() as SharedAcademicLink;
        if (!data.classId || !data.subjectId) return;
        try {
          const subjRef = doc(db, 'classes', data.classId, 'subjects', data.subjectId);
          const subjSnap = await getDoc(subjRef);
          if (!subjSnap.exists()) return;
          const subj = subjSnap.data() as Subject;
          if ((subj.teacherEmail || '').trim().toLowerCase() !== emailNorm) return;

          if ((subj.teacherName || '').trim() !== newDisplayName) {
            await updateDoc(subjRef, {
              teacherName: newDisplayName,
              updatedAt: serverTimestamp(),
            });
            trackFirestoreWrite('Kelas & Mapel', 'syncSubjectTeacherName', 1, subjRef.path);
            patchCachedByPrefix<Subject[]>(`subjects:${data.classId}:`, (prev) =>
              prev.map((s) => (s.id === data.subjectId ? { ...s, teacherName: newDisplayName } : s)),
            );
          }

          if ((data.meta?.teacherName || '').trim() !== newDisplayName) {
            const nextMeta: SharedReportMeta = {
              ...data.meta,
              teacherName: newDisplayName,
            };
            await updateDoc(linkDoc.ref, {
              meta: nextMeta,
              updatedAt: serverTimestamp(),
            });
            trackFirestoreWrite('Berbagi Laporan', 'syncSharedLinkTeacherName', 1, linkDoc.ref.path);
            invalidateCacheKey(`sharedLink:${data.shortId}`);
            invalidateCacheKey(`publicSharedLink:${data.shortId}`);
          }
        } catch {
          // Non-fatal per-document sync
        }
      }),
    );
  } catch {
    // Non-fatal background sync
  }
}

export async function removeStaffAccount(emailId: string): Promise<void> {
  const path = `staffAccounts/${emailId}`;
  try {
    await deleteDoc(doc(db, 'staffAccounts', emailId));
    trackFirestoreDelete('Auth & Profil', 'removeStaffAccount', 1, path);
    patchCachedValue<StaffAccount[]>('staffAccounts:all', (prev) =>
      prev.filter((item) => item.id !== emailId),
    );
    invalidateCachePrefix('creatorDisplayMap:');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== CLASSES & SUBJECTS ====================

export function getClassTimestampMs(ts: unknown): number {
  if (!ts) return 0;
  try {
    if (typeof ts === 'object' && ts !== null) {
      if ('toMillis' in ts && typeof (ts as { toMillis: unknown }).toMillis === 'function') {
        return (ts as { toMillis: () => number }).toMillis();
      }
      if ('toDate' in ts && typeof (ts as { toDate: unknown }).toDate === 'function') {
        return (ts as { toDate: () => Date }).toDate().getTime();
      }
      if ('seconds' in ts && typeof (ts as { seconds: unknown }).seconds === 'number') {
        const secs = (ts as { seconds: number }).seconds;
        const nanos =
          'nanoseconds' in ts && typeof (ts as { nanoseconds: unknown }).nanoseconds === 'number'
            ? (ts as { nanoseconds: number }).nanoseconds
            : 0;
        return secs * 1000 + Math.floor(nanos / 1_000_000);
      }
    }
    if (ts instanceof Date) return ts.getTime();
    if (typeof ts === 'number') return ts;
  } catch {
    return 0;
  }
  return 0;
}

export function sortClassesNewestFirst(items: SchoolClass[]): SchoolClass[] {
  return [...items].sort((a, b) => {
    const ta = getClassTimestampMs(a.createdAt) || getClassTimestampMs(a.updatedAt);
    const tb = getClassTimestampMs(b.createdAt) || getClassTimestampMs(b.updatedAt);
    if (tb !== ta) return tb - ta;
    return a.name.localeCompare(b.name, 'id');
  });
}

export async function listClasses(
  staff: StaffAccount | null,
  isAdminOverride?: boolean,
  forceRefresh = false,
): Promise<SchoolClass[]> {
  const path = 'classes';
  const isAdminUser =
    typeof isAdminOverride === 'boolean'
      ? isAdminOverride
      : staff?.role === 'admin' ||
        staff?.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
  const scopeKey = isAdminUser ? 'admin' : requireUid();
  const cacheKey = `classes:${scopeKey}`;

  return getOrFetchCached({
    key: cacheKey,
    ttlMs: CACHE_TTL.CLASSES_LIST,
    feature: 'Kelas & Mapel',
    operation: 'listClasses',
    forceRefresh,
    fetcher: async () => {
      try {
        if (isAdminUser) {
          try {
            const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
            const snap = await getDocs(q);
            trackFirestoreRead('Kelas & Mapel', 'listClasses', snap.size, path);
            return sortClassesNewestFirst(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) })),
            );
          } catch {
            const qFallback = query(collection(db, path), limit(200));
            const snap = await getDocs(qFallback);
            trackFirestoreRead('Kelas & Mapel', 'listClassesFallback', snap.size, path);
            return sortClassesNewestFirst(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) })),
            );
          }
        }

        const q = query(
          collection(db, path),
          where('createdBy', '==', scopeKey),
          limit(200),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Kelas & Mapel', 'listClasses', snap.size, path);
        return sortClassesNewestFirst(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) })),
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function saveSchoolClass(
  input: {
    id?: string;
    name: string;
    academicYear: string;
    semester?: AcademicSemester;
    gradeLevel?: GradeLevel;
    majorId?: string;
    majorName?: string;
    masterClassId?: string;
    homeroomTeacher: string;
  },
  skipAudit = false,
): Promise<string> {
  const uid = requireUid();
  const normSemester: AcademicSemester = input.semester === 'Genap' ? 'Genap' : 'Ganjil';
  const classIdentityKey =
    (input.masterClassId || '').trim() ||
    `${input.name.trim().toLowerCase()}|${(input.majorId || input.majorName || '').trim().toLowerCase()}`;
  const id =
    input.id ||
    buildDeterministicDocId(
      'cls',
      [uid, classIdentityKey, input.academicYear, normSemester],
      input.name,
    );
  const path = `classes/${id}`;
  const ref = doc(db, 'classes', id);

  const payload = {
    name: input.name.trim().slice(0, FIELD_LIMITS.classNameMax),
    academicYear: input.academicYear.trim().slice(0, FIELD_LIMITS.academicYearMax),
    semester: normSemester,
    gradeLevel: (input.gradeLevel || 'Lainnya') as GradeLevel,
    majorId: (input.majorId || '').trim().slice(0, 128),
    majorName: (input.majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
    masterClassId: (input.masterClassId || '').trim().slice(0, 128),
    homeroomTeacher: input.homeroomTeacher.trim().slice(0, FIELD_LIMITS.displayNameMax),
  };

  try {
    const cachedBefore = getCachedArrayItem<SchoolClass>('classes:', id);
    let beforeSnapData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    let shouldUpdateExisting = Boolean(input.id) || Boolean(cachedBefore);

    if (input.id) {
      if (!skipAudit && !beforeSnapData) {
        trackFirestoreRead('Kelas & Mapel', 'getClassForAudit', 1, path);
        const snap = await getDoc(ref);
        beforeSnapData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      }
    } else if (!cachedBefore) {
      // Single point lookup instead of scanning 100 classes
      try {
        trackFirestoreRead('Kelas & Mapel', 'checkClassExists', 1, path);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          shouldUpdateExisting = true;
          beforeSnapData = snap.data() as Record<string, unknown>;
        }
      } catch {
        // Non-existent doc lookup may trigger rules evaluation if not owner; fall back to create
        shouldUpdateExisting = false;
      }
    }

    if (shouldUpdateExisting) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Kelas & Mapel', 'updateSchoolClass', 1, path);
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Kelas & Mapel', 'createSchoolClass', 1, path);
    }

    const nowTs = Date.now();
    patchCachedByPrefix<SchoolClass[]>('classes:', (prev) => {
      const existingItem = prev.find((c) => c.id === id);
      const nextItem: SchoolClass = {
        ...(existingItem || { createdBy: uid, createdAt: nowTs }),
        id,
        ...payload,
        updatedAt: nowTs,
      };
      return sortClassesNewestFirst([...prev.filter((c) => c.id !== id), nextItem]);
    });

    if (!skipAudit) {
      await recordDataChange({
        action: shouldUpdateExisting ? 'update' : 'create',
        entityType: 'schoolClass',
        entityLabel: `Kelas ${payload.name}`,
        summary: shouldUpdateExisting
          ? `Memperbarui kelas ${payload.name} (${payload.academicYear})`
          : `Menambahkan kelas ${payload.name} (${payload.academicYear})`,
        targetCollectionPath: 'classes',
        targetDocId: id,
        beforeData: beforeSnapData,
        afterData: payload,
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteSchoolClass(classId: string, skipAudit = false): Promise<void> {
  const path = `classes/${classId}`;
  const ref = doc(db, 'classes', classId);
  try {
    const cachedBefore = getCachedArrayItem<SchoolClass>('classes:', classId);
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!skipAudit && !beforeData && isBrowserOnline) {
      trackFirestoreRead('Kelas & Mapel', 'getClassForDeleteAudit', 1, path);
      const snap = await getDoc(ref);
      beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    }
    await safeSaveDoc(() => deleteDoc(ref), { operation: 'delete' });
    trackFirestoreDelete('Kelas & Mapel', 'deleteSchoolClass', 1, path);
    patchCachedByPrefix<SchoolClass[]>('classes:', (prev) => prev.filter((c) => c.id !== classId));
    invalidateCachePrefix(`subjects:${classId}:`);
    invalidateCachePrefix(`students:${classId}`);
    invalidateCachePrefix(`chapters:${classId}:`);
    invalidateCachePrefix(`activities:${classId}:`);
    invalidateCachePrefix(`studentGrades:${classId}:`);
    invalidateCachePrefix(`attendanceSessions:${classId}:`);
    if (!skipAudit && beforeData) {
      void recordDataChange({
        action: 'delete',
        entityType: 'schoolClass',
        entityLabel: `Kelas ${String(beforeData.name || classId)}`,
        summary: `Menghapus kelas ${String(beforeData.name || classId)}`,
        targetCollectionPath: 'classes',
        targetDocId: classId,
        beforeData,
        afterData: null,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listSubjects(
  classId: string,
  isAdminUser = false,
  forceRefresh = false,
): Promise<Subject[]> {
  const path = `classes/${classId}/subjects`;
  const scopeKey = isAdminUser ? 'admin' : requireUid();
  const cacheKey = `subjects:${classId}:${scopeKey}`;

  return getOrFetchCached({
    key: cacheKey,
    ttlMs: CACHE_TTL.SUBJECTS_LIST,
    feature: 'Kelas & Mapel',
    operation: 'listSubjects',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = isAdminUser
          ? query(collection(db, 'classes', classId, 'subjects'), limit(100))
          : query(
              collection(db, 'classes', classId, 'subjects'),
              where('createdBy', '==', scopeKey),
              limit(100),
            );
        const snap = await getDocs(q);
        trackFirestoreRead('Kelas & Mapel', 'listSubjects', snap.size, path);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) }))
          .sort((a, b) => a.name.localeCompare(b.name, 'id'));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function saveSubject(
  classId: string,
  input: {
    id?: string;
    name: string;
    teacherEmail: string;
    teacherName: string;
    kkm: number;
    masterSubjectId?: string;
    isVocationalB5?: boolean;
    majorId?: string;
    majorName?: string;
    mergedMasterClassIds?: string[];
  },
  skipAudit = false,
): Promise<string> {
  const uid = requireUid();
  const subjectIdentityKey =
    (input.masterSubjectId || '').trim() || input.name.trim().toLowerCase();
  const teacherIdentityKey =
    input.teacherEmail.trim().toLowerCase() || uid;
  const id =
    input.id ||
    buildDeterministicDocId(
      'sub',
      [uid, teacherIdentityKey, classId, subjectIdentityKey],
      input.name,
    );
  const path = `classes/${classId}/subjects/${id}`;
  const ref = doc(db, 'classes', classId, 'subjects', id);

  const cleanMergedIds =
    input.mergedMasterClassIds !== undefined
      ? Array.from(
          new Set(input.mergedMasterClassIds.map((mId) => mId.trim()).filter(Boolean)),
        )
          .slice(0, 50)
          .map((mId) => mId.slice(0, 128))
      : undefined;

  const payload = {
    name: input.name.trim().slice(0, FIELD_LIMITS.subjectNameMax),
    teacherEmail: input.teacherEmail.trim().toLowerCase().slice(0, FIELD_LIMITS.emailMax),
    teacherName: input.teacherName.trim().slice(0, FIELD_LIMITS.displayNameMax),
    kkm: Math.min(100, Math.max(0, Number(input.kkm) || 75)),
    masterSubjectId: (input.masterSubjectId || '').trim().slice(0, 128),
    isVocationalB5: Boolean(input.isVocationalB5),
    majorId: (input.majorId || '').trim().slice(0, 128),
    majorName: (input.majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
    ...(cleanMergedIds !== undefined ? { mergedMasterClassIds: cleanMergedIds } : {}),
  };

  try {
    const cachedSubject = getCachedArrayItem<Subject>(`subjects:${classId}:`, id);
    let beforeData: Record<string, unknown> | null = cachedSubject
      ? ({ ...cachedSubject } as Record<string, unknown>)
      : null;
    let shouldUpdateExisting = Boolean(input.id) || Boolean(cachedSubject);

    let classData: Partial<SchoolClass> | null = getCachedArrayItem<SchoolClass>('classes:', classId);
    if (!classData) {
      trackFirestoreRead('Kelas & Mapel', 'getClassForSubjectShortId', 1, `classes/${classId}`);
      const classSnap = await getDoc(doc(db, 'classes', classId));
      classData = classSnap.exists() ? (classSnap.data() as Partial<SchoolClass>) : null;
    }

    if (input.id) {
      if (!beforeData) {
        trackFirestoreRead('Kelas & Mapel', 'getSubjectForAudit', 1, path);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          beforeData = snap.data() as Record<string, unknown>;
        }
      }
    } else if (!cachedSubject) {
      try {
        trackFirestoreRead('Kelas & Mapel', 'checkSubjectExists', 1, path);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          shouldUpdateExisting = true;
          beforeData = snap.data() as Record<string, unknown>;
        }
      } catch {
        shouldUpdateExisting = false;
      }
    }

    const existingShortId =
      typeof beforeData?.shortId === 'string' &&
      SHORT_SHARE_ID_REGEX.test(beforeData.shortId.trim().toLowerCase())
        ? beforeData.shortId.trim().toLowerCase()
        : '';

    const resolvedShortId =
      existingShortId ||
      buildSubjectShortId({
        teacherKey: String(beforeData?.createdBy || teacherIdentityKey || uid),
        classStableId: (classData?.masterClassId || '').trim() || classId,
        subjectStableId: (input.masterSubjectId || '').trim() || id,
        academicYear: (classData?.academicYear || '').trim(),
        semester: (classData?.semester || 'Ganjil').trim(),
      });

    const finalPayload = {
      ...payload,
      shortId: resolvedShortId,
    };

    if (shouldUpdateExisting) {
      await updateDoc(ref, {
        ...finalPayload,
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Kelas & Mapel', 'updateSubject', 1, path);
    } else {
      await setDoc(ref, {
        classId,
        ...finalPayload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Kelas & Mapel', 'createSubject', 1, path);
    }

    patchCachedByPrefix<Subject[]>(`subjects:${classId}:`, (prev) => {
      const existingItem = prev.find((s) => s.id === id);
      const nextItem: Subject = {
        ...(existingItem || { classId, createdBy: uid }),
        id,
        classId,
        ...finalPayload,
      };
      return [...prev.filter((s) => s.id !== id), nextItem].sort((a, b) =>
        a.name.localeCompare(b.name, 'id'),
      );
    });

    if (!skipAudit) {
      await recordDataChange({
        action: shouldUpdateExisting ? 'update' : 'create',
        entityType: 'subject',
        entityLabel: `Mapel ${payload.name}`,
        summary: shouldUpdateExisting
          ? `Memperbarui mapel ${payload.name} (KKM ${payload.kkm})`
          : `Menambahkan mapel ${payload.name} (KKM ${payload.kkm})`,
        targetCollectionPath: `classes/${classId}/subjects`,
        targetDocId: id,
        beforeData: beforeData,
        afterData: { classId, ...finalPayload },
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateSubjectCombinedWeights(
  classId: string,
  subjectId: string,
  weights: CombinedWeights,
): Promise<CombinedWeights> {
  requireUid();
  const cleanWeights = normalizeCombinedWeights({
    attendance: Math.floor(Number(weights.attendance)),
    daily: Math.floor(Number(weights.daily)),
    midSemester: Math.floor(Number(weights.midSemester)),
    semester: Math.floor(Number(weights.semester)),
  });
  const rawSum =
    Math.floor(Number(weights.attendance)) +
    Math.floor(Number(weights.daily)) +
    Math.floor(Number(weights.midSemester)) +
    Math.floor(Number(weights.semester));
  if (rawSum !== 100) {
    throw new Error('Total komposisi bobot nilai akhir harus tepat 100%.');
  }
  const path = `classes/${classId}/subjects/${subjectId}`;
  const cachedSub = getCachedArrayItem<Subject>(`subjects:${classId}:`, subjectId);
  if (cachedSub?.combinedWeights) {
    const prev = normalizeCombinedWeights(cachedSub.combinedWeights);
    if (
      prev.attendance === cleanWeights.attendance &&
      prev.daily === cleanWeights.daily &&
      prev.midSemester === cleanWeights.midSemester &&
      prev.semester === cleanWeights.semester
    ) {
      trackFirestoreSkippedNoOpWrite('Rekap Gabungan', 'updateSubjectCombinedWeights', 1, path);
      return cleanWeights;
    }
  }
  const ref = doc(db, 'classes', classId, 'subjects', subjectId);
  try {
    await updateDoc(ref, {
      combinedWeights: cleanWeights,
      updatedAt: serverTimestamp(),
    });
    trackFirestoreWrite('Rekap Gabungan', 'updateSubjectCombinedWeights', 1, path);
    patchCachedByPrefix<Subject[]>(`subjects:${classId}:`, (prev) =>
      prev.map((s) => (s.id === subjectId ? { ...s, combinedWeights: cleanWeights } : s)),
    );
    return cleanWeights;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteSubject(classId: string, subjectId: string, skipAudit = false): Promise<void> {
  const path = `classes/${classId}/subjects/${subjectId}`;
  const ref = doc(db, 'classes', classId, 'subjects', subjectId);
  try {
    const cachedBefore = getCachedArrayItem<Subject>(`subjects:${classId}:`, subjectId);
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!skipAudit && !beforeData && isBrowserOnline) {
      trackFirestoreRead('Kelas & Mapel', 'getSubjectForDeleteAudit', 1, path);
      const snap = await getDoc(ref);
      beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    }
    await safeSaveDoc(() => deleteDoc(ref), { operation: 'delete' });
    trackFirestoreDelete('Kelas & Mapel', 'deleteSubject', 1, path);
    patchCachedByPrefix<Subject[]>(`subjects:${classId}:`, (prev) =>
      prev.filter((s) => s.id !== subjectId),
    );
    invalidateCacheKey(`chapters:${classId}:${subjectId}`);
    invalidateCacheKey(`activities:${classId}:${subjectId}`);
    invalidateCacheKey(`studentGrades:${classId}:${subjectId}`);
    invalidateCacheKey(`attendanceSessions:${classId}:${subjectId}`);
    if (!skipAudit && beforeData) {
      void recordDataChange({
        action: 'delete',
        entityType: 'subject',
        entityLabel: `Mapel ${String(beforeData.name || subjectId)}`,
        summary: `Menghapus mapel ${String(beforeData.name || subjectId)}`,
        targetCollectionPath: `classes/${classId}/subjects`,
        targetDocId: subjectId,
        beforeData,
        afterData: null,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== STUDENTS ====================

export async function listStudents(classId: string, forceRefresh = false): Promise<Student[]> {
  const path = `classes/${classId}/students`;
  return getOrFetchCached({
    key: `students:${classId}`,
    ttlMs: CACHE_TTL.STUDENTS_LIST,
    feature: 'Kelas & Mapel',
    operation: 'listStudents',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, 'classes', classId, 'students'),
          where('classId', '==', classId),
          limit(150),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Kelas & Mapel', 'listStudents', snap.size, path);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }))
          .sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'id'));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function saveStudent(
  classId: string,
  input: {
    id?: string;
    nis: string;
    name: string;
    gender: 'L' | 'P';
    orderIndex: number;
  },
  skipAudit = false,
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('stu');
  const path = `classes/${classId}/students/${id}`;
  const ref = doc(db, 'classes', classId, 'students', id);

  const payload = {
    nis: input.nis.trim().slice(0, FIELD_LIMITS.nisMax),
    name: input.name.trim().slice(0, FIELD_LIMITS.studentNameMax),
    gender: input.gender,
    orderIndex: input.orderIndex,
  };

  try {
    const cachedBefore = getCachedArrayItem<Student>(`students:${classId}`, id);
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (input.id) {
      if (!skipAudit && !beforeData && isBrowserOnline) {
        trackFirestoreRead('Kelas & Mapel', 'getStudentForAudit', 1, path);
        const snap = await getDoc(ref);
        beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      }
      await safeSaveDoc(() =>
        updateDoc(ref, {
          ...payload,
          updatedAt: serverTimestamp(),
        }),
      );
      trackFirestoreWrite('Kelas & Mapel', 'updateStudent', 1, path);
    } else {
      await safeSaveDoc(() =>
        setDoc(ref, {
          classId,
          ...payload,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      trackFirestoreWrite('Kelas & Mapel', 'createStudent', 1, path);
    }
    patchCachedValue<Student[]>(`students:${classId}`, (prev) => {
      const existingItem = prev.find((s) => s.id === id);
      const nextItem: Student = {
        ...(existingItem || { classId, createdBy: uid }),
        id,
        classId,
        ...payload,
      };
      return [...prev.filter((s) => s.id !== id), nextItem].sort(
        (a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'id'),
      );
    });
    if (!skipAudit) {
      void recordDataChange({
        action: input.id ? 'update' : 'create',
        entityType: 'student',
        entityLabel: `Siswa ${payload.name}`,
        summary: input.id
          ? `Memperbarui siswa ${payload.name}`
          : `Menambahkan siswa ${payload.name}`,
        targetCollectionPath: `classes/${classId}/students`,
        targetDocId: id,
        beforeData,
        afterData: { classId, ...payload },
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function bulkImportStudents(
  classId: string,
  rows: { nis: string; name: string; gender: 'L' | 'P' }[],
  startOrderIndex: number,
  skipAudit = false,
): Promise<void> {
  const uid = requireUid();
  const path = `classes/${classId}/students`;
  try {
    const batch = writeBatch(db);
    const batchItems: DataChangeBatchItem[] = [];
    const createdStudents: Student[] = [];
    const targetRows = rows.slice(0, 100);
    targetRows.forEach((row, idx) => {
      const id = createClientId('stu');
      const ref = doc(db, 'classes', classId, 'students', id);
      const itemData = {
        classId,
        nis: row.nis.trim().slice(0, FIELD_LIMITS.nisMax),
        name: row.name.trim().slice(0, FIELD_LIMITS.studentNameMax),
        gender: row.gender,
        orderIndex: startOrderIndex + idx,
      };
      batch.set(ref, {
        ...itemData,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      createdStudents.push({ id, ...itemData, createdBy: uid });
      batchItems.push({
        collectionPath: path,
        docId: id,
        beforeData: null,
        afterData: itemData,
      });
    });
    await safeSaveDoc(() => batch.commit());
    trackFirestoreWrite('Kelas & Mapel', 'bulkImportStudents', targetRows.length, path);
    patchCachedValue<Student[]>(`students:${classId}`, (prev) =>
      [...prev, ...createdStudents].sort(
        (a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'id'),
      ),
    );
    if (!skipAudit && batchItems.length > 0) {
      void recordDataChange({
        action: 'batch',
        entityType: 'student',
        entityLabel: `Impor ${batchItems.length} Siswa`,
        summary: `Mengimpor ${batchItems.length} siswa secara massal`,
        targetCollectionPath: path,
        targetDocId: '',
        beforeData: null,
        afterData: null,
        batchItems,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteStudent(classId: string, studentId: string, skipAudit = false): Promise<void> {
  const path = `classes/${classId}/students/${studentId}`;
  const ref = doc(db, 'classes', classId, 'students', studentId);
  try {
    const cachedBefore = getCachedArrayItem<Student>(`students:${classId}`, studentId);
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!skipAudit && !beforeData && isBrowserOnline) {
      trackFirestoreRead('Kelas & Mapel', 'getStudentForDeleteAudit', 1, path);
      const snap = await getDoc(ref);
      beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    }
    await safeSaveDoc(() => deleteDoc(ref), { operation: 'delete' });
    trackFirestoreDelete('Kelas & Mapel', 'deleteStudent', 1, path);
    patchCachedValue<Student[]>(`students:${classId}`, (prev) =>
      prev.filter((s) => s.id !== studentId),
    );
    if (!skipAudit && beforeData) {
      void recordDataChange({
        action: 'delete',
        entityType: 'student',
        entityLabel: `Siswa ${String(beforeData.name || studentId)}`,
        summary: `Menghapus siswa ${String(beforeData.name || studentId)}`,
        targetCollectionPath: `classes/${classId}/students`,
        targetDocId: studentId,
        beforeData,
        afterData: null,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== CHAPTERS (BAB) & LEARNING ACTIVITIES ====================

export async function listChapters(
  classId: string,
  subjectId: string,
  forceRefresh = false,
): Promise<Chapter[]> {
  const path = `classes/${classId}/subjects/${subjectId}/chapters`;
  return getOrFetchCached({
    key: `chapters:${classId}:${subjectId}`,
    ttlMs: CACHE_TTL.CHAPTERS_ACTIVITIES,
    feature: 'Penilaian',
    operation: 'listChapters',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, 'classes', classId, 'subjects', subjectId, 'chapters'),
          where('classId', '==', classId),
          where('subjectId', '==', subjectId),
          limit(100),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Penilaian', 'listChapters', snap.size, path);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Chapter, 'id'>) }))
          .sort((a, b) => a.orderIndex - b.orderIndex);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function saveChapter(
  classId: string,
  subjectId: string,
  input: { id?: string; title: string; learningObjective: string; orderIndex: number },
  skipAudit = false,
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('bab');
  const path = `classes/${classId}/subjects/${subjectId}/chapters/${id}`;
  const ref = doc(db, 'classes', classId, 'subjects', subjectId, 'chapters', id);

  const payload = {
    title: formatBabText(input.title).trim().slice(0, FIELD_LIMITS.chapterTitleMax),
    learningObjective: input.learningObjective.trim().slice(0, FIELD_LIMITS.learningObjectiveMax),
    orderIndex: input.orderIndex,
  };

  try {
    const cachedBefore = getCachedArrayItem<Chapter>(`chapters:${classId}:${subjectId}`, id);
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (input.id) {
      if (!skipAudit && !beforeData && isBrowserOnline) {
        trackFirestoreRead('Penilaian', 'getChapterForAudit', 1, path);
        const snap = await getDoc(ref);
        beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      }
      await safeSaveDoc(() =>
        updateDoc(ref, {
          ...payload,
          updatedAt: serverTimestamp(),
        }),
      );
      trackFirestoreWrite('Penilaian', 'updateChapter', 1, path);
    } else {
      await safeSaveDoc(() =>
        setDoc(ref, {
          classId,
          subjectId,
          ...payload,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      trackFirestoreWrite('Penilaian', 'createChapter', 1, path);
    }
    patchCachedValue<Chapter[]>(`chapters:${classId}:${subjectId}`, (prev) => {
      const existingItem = prev.find((c) => c.id === id);
      const nextItem: Chapter = {
        ...(existingItem || { classId, subjectId, createdBy: uid }),
        id,
        classId,
        subjectId,
        ...payload,
      };
      return [...prev.filter((c) => c.id !== id), nextItem].sort((a, b) => a.orderIndex - b.orderIndex);
    });
    if (!skipAudit) {
      void recordDataChange({
        action: input.id ? 'update' : 'create',
        entityType: 'chapter',
        entityLabel: `Bab ${payload.title}`,
        summary: input.id
          ? `Memperbarui Bab "${payload.title}"`
          : `Menambahkan Bab "${payload.title}"`,
        targetCollectionPath: `classes/${classId}/subjects/${subjectId}/chapters`,
        targetDocId: id,
        beforeData,
        afterData: { classId, subjectId, ...payload },
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteChapter(
  classId: string,
  subjectId: string,
  chapterId: string,
  skipAudit = false,
): Promise<void> {
  const path = `classes/${classId}/subjects/${subjectId}/chapters/${chapterId}`;
  const ref = doc(db, 'classes', classId, 'subjects', subjectId, 'chapters', chapterId);
  try {
    const cachedBefore = getCachedArrayItem<Chapter>(`chapters:${classId}:${subjectId}`, chapterId);
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!skipAudit && !beforeData && isBrowserOnline) {
      trackFirestoreRead('Penilaian', 'getChapterForDeleteAudit', 1, path);
      const snap = await getDoc(ref);
      beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    }
    await safeSaveDoc(() => deleteDoc(ref), { operation: 'delete' });
    trackFirestoreDelete('Penilaian', 'deleteChapter', 1, path);
    patchCachedValue<Chapter[]>(`chapters:${classId}:${subjectId}`, (prev) =>
      prev.filter((c) => c.id !== chapterId),
    );
    if (!skipAudit && beforeData) {
      void recordDataChange({
        action: 'delete',
        entityType: 'chapter',
        entityLabel: `Bab ${String(beforeData.title || chapterId)}`,
        summary: `Menghapus Bab "${String(beforeData.title || chapterId)}"`,
        targetCollectionPath: `classes/${classId}/subjects/${subjectId}/chapters`,
        targetDocId: chapterId,
        beforeData,
        afterData: null,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listActivities(
  classId: string,
  subjectId: string,
  forceRefresh = false,
): Promise<LearningActivity[]> {
  const path = `classes/${classId}/subjects/${subjectId}/activities`;
  return getOrFetchCached({
    key: `activities:${classId}:${subjectId}`,
    ttlMs: CACHE_TTL.CHAPTERS_ACTIVITIES,
    feature: 'Penilaian',
    operation: 'listActivities',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, 'classes', classId, 'subjects', subjectId, 'activities'),
          where('classId', '==', classId),
          where('subjectId', '==', subjectId),
          limit(200),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Penilaian', 'listActivities', snap.size, path);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<LearningActivity, 'id'>) }))
          .sort((a, b) => a.orderIndex - b.orderIndex || a.date.localeCompare(b.date));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export interface ActivityDocFileUploadPayload {
  fileName: string;
  mimeType: string;
  originalBytes: number;
  storedBytes: number;
  encoding: 'none' | 'gzip';
  chunks: string[];
}

export async function saveActivity(
  classId: string,
  subjectId: string,
  input: {
    id?: string;
    chapterId: string;
    category: LearningActivity['category'];
    title: string;
    date: string;
    dayName: string;
    activityType: LearningActivity['activityType'];
    customTypeLabel: string;
    assessmentCategory?: LearningActivity['assessmentCategory'];
    sumatifScope?: LearningActivity['sumatifScope'] | null;
    objectiveIndex?: number | null;
    objectiveText?: string;
    docText: string;
    docPhotoDataUrl?: string;
    docPhotoFileName?: string;
    docPhotoMimeType?: string;
    docPhotoOriginalSize?: number;
    docPhotoCompressedSize?: number;
    removePhoto?: boolean;
    hasPhoto: boolean;
    hasDocFile?: boolean;
    docFile?: ActivityDocFileUploadPayload | null;
    removeDocFile?: boolean;
    hasLink?: boolean;
    docLinkUrl?: string;
    docLinkTitle?: string;
    docLinkDescription?: string;
    docLinkImage?: string;
    docLinkSiteName?: string;
    removeLink?: boolean;
    orderIndex: number;
    onStorageResolved?: (info: {
      photoProvider?: StorageProviderKind;
      docProvider?: StorageProviderKind;
    }) => void;
  },
  skipAudit = false,
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('act');
  const path = `classes/${classId}/subjects/${subjectId}/activities/${id}`;
  const actRef = doc(db, 'classes', classId, 'subjects', subjectId, 'activities', id);
  const docRef = doc(db, 'classes', classId, 'subjects', subjectId, 'activityDocs', id);

  try {
    const isNewPhotoUpload = Boolean(
      !input.removePhoto && input.docPhotoDataUrl && input.docPhotoDataUrl.startsWith('data:'),
    );
    const isNewDocUpload = Boolean(
      !input.removeDocFile && input.docFile && input.docFile.chunks.length > 0,
    );
    const cleanIncomingLinkUrl =
      !input.removeLink && input.docLinkUrl && isSafeHttpUrl(input.docLinkUrl)
        ? input.docLinkUrl.trim().slice(0, FIELD_LIMITS.docLinkUrlMax)
        : '';
    const hasLinkInput = cleanIncomingLinkUrl.length > 0;

    const hasPhotoFinal = input.removePhoto
      ? false
      : isNewPhotoUpload || input.hasPhoto;
    const hasDocFileFinal = input.removeDocFile
      ? false
      : isNewDocUpload || Boolean(input.hasDocFile);
    const hasLinkFinal = input.removeLink
      ? false
      : hasLinkInput || Boolean(input.hasLink);

    // Upload new files to private Cloudinary BEFORE writing Firestore activity metadata
    // so upload errors fail cleanly without leaving dangling references.
    let uploadedCloudinaryPhoto: {
      publicId: string;
      version: number;
      format: string;
      bytes: number;
      mimeType: string;
    } | null = null;
    let photoStorageResolved: StorageProviderKind | undefined;

    if (isNewPhotoUpload && input.docPhotoDataUrl) {
      const mimeMatch = /^data:([^;]+);base64,/i.exec(input.docPhotoDataUrl);
      const inferredMime = (input.docPhotoMimeType || mimeMatch?.[1] || 'image/webp').toLowerCase();
      const photoAttempt = await uploadPrivateFileToCloudinary({
        classId,
        subjectId,
        activityId: id,
        kind: 'photo',
        fileName: input.docPhotoFileName || 'foto_aktivitas.webp',
        mimeType: inferredMime,
        encoding: 'none',
        dataBase64: input.docPhotoDataUrl,
        originalBytes: input.docPhotoOriginalSize || input.docPhotoCompressedSize || 0,
      });
      if (photoAttempt.ok) {
        uploadedCloudinaryPhoto = {
          publicId: photoAttempt.result.publicId,
          version: photoAttempt.result.version,
          format: photoAttempt.result.format,
          bytes: photoAttempt.result.bytes,
          mimeType: photoAttempt.result.mimeType,
        };
        photoStorageResolved = 'cloudinary';
      } else if (photoAttempt.notConfigured) {
        photoStorageResolved = 'firestore';
      } else {
        throw new Error(photoAttempt.error);
      }
    }

    let uploadedCloudinaryDoc: {
      publicId: string;
      version: number;
      format: string;
      bytes: number;
      mimeType: string;
    } | null = null;
    let docStorageResolved: StorageProviderKind | undefined;

    if (isNewDocUpload && input.docFile) {
      // Avoid tripping per-UID 350ms upload throttle when both photo & document are saved together
      if (isNewPhotoUpload && uploadedCloudinaryPhoto) {
        await new Promise((resolve) => setTimeout(resolve, 380));
      }
      const docAttempt = await uploadPrivateFileToCloudinary({
        classId,
        subjectId,
        activityId: id,
        kind: 'document',
        fileName: input.docFile.fileName,
        mimeType: input.docFile.mimeType,
        encoding: input.docFile.encoding,
        dataBase64: input.docFile.chunks.join(''),
        originalBytes: input.docFile.originalBytes,
      });
      if (docAttempt.ok) {
        uploadedCloudinaryDoc = {
          publicId: docAttempt.result.publicId,
          version: docAttempt.result.version,
          format: docAttempt.result.format,
          bytes: docAttempt.result.bytes,
          mimeType: docAttempt.result.mimeType,
        };
        docStorageResolved = 'cloudinary';
      } else if (docAttempt.notConfigured) {
        docStorageResolved = 'firestore';
      } else {
        // Roll back newly uploaded Cloudinary photo if document upload fails
        if (uploadedCloudinaryPhoto) {
          void deletePrivateFileFromCloudinary({
            classId,
            subjectId,
            publicId: uploadedCloudinaryPhoto.publicId,
            kind: 'photo',
            storedBytes: uploadedCloudinaryPhoto.bytes,
          });
        }
        throw new Error(docAttempt.error);
      }
    }

    const cleanAssessmentCategory =
      input.assessmentCategory === 'formatif' || input.assessmentCategory === 'sumatif'
        ? input.assessmentCategory
        : undefined;
    const cleanSumatifScope =
      cleanAssessmentCategory === 'sumatif' &&
      (input.sumatifScope === 'lingkup_materi' || input.sumatifScope === 'akhir_semester')
        ? input.sumatifScope
        : undefined;
    const cleanObjectiveIndex =
      typeof input.objectiveIndex === 'number' &&
      Number.isFinite(input.objectiveIndex) &&
      input.objectiveIndex >= 0 &&
      input.objectiveIndex <= 50
        ? Math.floor(input.objectiveIndex)
        : undefined;
    const cleanObjectiveText =
      cleanObjectiveIndex !== undefined && typeof input.objectiveText === 'string' && input.objectiveText.trim()
        ? input.objectiveText.trim().slice(0, 300)
        : undefined;

    const actPayload = {
      chapterId: input.chapterId,
      category: input.category,
      ...(cleanAssessmentCategory ? { assessmentCategory: cleanAssessmentCategory } : {}),
      ...(cleanSumatifScope ? { sumatifScope: cleanSumatifScope } : {}),
      ...(cleanObjectiveIndex !== undefined ? { objectiveIndex: cleanObjectiveIndex } : {}),
      ...(cleanObjectiveText ? { objectiveText: cleanObjectiveText } : {}),
      title: input.title.trim().slice(0, FIELD_LIMITS.activityTitleMax),
      date: input.date,
      dayName: input.dayName.trim().slice(0, 20),
      activityType: input.activityType,
      customTypeLabel: input.customTypeLabel.trim().slice(0, FIELD_LIMITS.customTypeMax),
      docText: input.docText.trim().slice(0, FIELD_LIMITS.docTextBriefMax),
      hasPhoto: hasPhotoFinal,
      hasDocFile: hasDocFileFinal,
      hasLink: hasLinkFinal,
      orderIndex: input.orderIndex,
    };

    const cachedBefore = getCachedArrayItem<LearningActivity>(`activities:${classId}:${subjectId}`, id);
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (input.id) {
      if (!skipAudit && !beforeData && isBrowserOnline) {
        trackFirestoreRead('Penilaian', 'getActivityForAudit', 1, path);
        const snap = await getDoc(actRef);
        beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      }
      const updateBody: Record<string, unknown> = {
        ...actPayload,
        updatedAt: serverTimestamp(),
      };
      if (!cleanAssessmentCategory) {
        updateBody.assessmentCategory = deleteField();
      }
      if (!cleanSumatifScope) {
        updateBody.sumatifScope = deleteField();
      }
      if (cleanObjectiveIndex === undefined) {
        updateBody.objectiveIndex = deleteField();
        updateBody.objectiveText = deleteField();
      } else if (!cleanObjectiveText) {
        updateBody.objectiveText = deleteField();
      }
      await safeSaveDoc(() => updateDoc(actRef, updateBody));
      trackFirestoreWrite('Penilaian', 'updateActivity', 1, path);
    } else {
      await safeSaveDoc(() =>
        setDoc(actRef, {
          classId,
          subjectId,
          ...actPayload,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      trackFirestoreWrite('Penilaian', 'createActivity', 1, path);
    }

    patchCachedValue<LearningActivity[]>(`activities:${classId}:${subjectId}`, (prev) => {
      const existingItem = prev.find((a) => a.id === id);
      const nextItem: LearningActivity = {
        ...(existingItem || { classId, subjectId, createdBy: uid }),
        id,
        classId,
        subjectId,
        ...actPayload,
      };
      if (!cleanAssessmentCategory) delete nextItem.assessmentCategory;
      if (cleanObjectiveIndex === undefined) {
        delete nextItem.objectiveIndex;
        delete nextItem.objectiveText;
      } else if (!cleanObjectiveText) {
        delete nextItem.objectiveText;
      }
      return [...prev.filter((a) => a.id !== id), nextItem].sort(
        (a, b) => a.orderIndex - b.orderIndex || a.date.localeCompare(b.date),
      );
    });

    const shouldTouchDoc =
      isNewPhotoUpload ||
      input.removePhoto === true ||
      isNewDocUpload ||
      input.removeDocFile === true ||
      hasLinkInput ||
      input.removeLink === true ||
      input.docText.trim().length > 0;

    if (shouldTouchDoc) {
      const docCacheKey = `activityDoc:${classId}:${subjectId}:${id}`;
      const chunkCacheKey = `activityDocChunks:${classId}:${subjectId}:${id}`;
      const cachedDoc = getCachedValue<ActivityDocumentation | null>(docCacheKey);
      let existingDocData: ActivityDocumentation | null = null;
      let docExists = false;

      if (cachedDoc.hit) {
        existingDocData = cachedDoc.value;
        docExists = existingDocData !== null;
      } else {
        trackFirestoreRead('Penilaian', 'getActivityDocBeforeSave', 1, docRef.path);
        const existingDoc = await getDoc(docRef);
        docExists = existingDoc.exists();
        existingDocData = docExists ? (existingDoc.data() as ActivityDocumentation) : null;
      }

      const nextDocText = input.docText.trim().slice(0, FIELD_LIMITS.docTextFullMax);

      // Resolve Photo fields
      const oldCloudinaryPhotoId = existingDocData?.docPhotoCloudinaryPublicId || '';
      const oldCloudinaryPhotoBytes = existingDocData?.docPhotoCompressedSize || 0;
      let nextPhotoDataUrl = existingDocData?.docPhotoDataUrl || '';
      let nextPhotoOriginalSize = existingDocData?.docPhotoOriginalSize || 0;
      let nextPhotoCompressedSize = existingDocData?.docPhotoCompressedSize || 0;
      let nextPhotoProvider: StorageProviderKind =
        existingDocData?.docPhotoStorageProvider === 'cloudinary' ? 'cloudinary' : 'firestore';
      let nextPhotoPublicId = oldCloudinaryPhotoId;
      let nextPhotoVersion = existingDocData?.docPhotoCloudinaryVersion || 0;
      let nextPhotoFormat = existingDocData?.docPhotoCloudinaryFormat || '';
      let nextPhotoMimeType = existingDocData?.docPhotoMimeType || '';
      let shouldDeleteOldCloudinaryPhoto = false;

      if (input.removePhoto) {
        if (oldCloudinaryPhotoId) shouldDeleteOldCloudinaryPhoto = true;
        nextPhotoDataUrl = '';
        nextPhotoOriginalSize = 0;
        nextPhotoCompressedSize = 0;
        nextPhotoProvider = 'firestore';
        nextPhotoPublicId = '';
        nextPhotoVersion = 0;
        nextPhotoFormat = '';
        nextPhotoMimeType = '';
      } else if (uploadedCloudinaryPhoto) {
        if (oldCloudinaryPhotoId && oldCloudinaryPhotoId !== uploadedCloudinaryPhoto.publicId) {
          shouldDeleteOldCloudinaryPhoto = true;
        }
        nextPhotoDataUrl = '';
        nextPhotoOriginalSize = Math.max(0, Math.floor(input.docPhotoOriginalSize || uploadedCloudinaryPhoto.bytes));
        nextPhotoCompressedSize = Math.max(0, Math.floor(uploadedCloudinaryPhoto.bytes));
        nextPhotoProvider = 'cloudinary';
        nextPhotoPublicId = uploadedCloudinaryPhoto.publicId.slice(0, FIELD_LIMITS.cloudinaryPublicIdMax);
        nextPhotoVersion = Math.max(0, Math.floor(uploadedCloudinaryPhoto.version));
        nextPhotoFormat = uploadedCloudinaryPhoto.format.slice(0, 20);
        nextPhotoMimeType = uploadedCloudinaryPhoto.mimeType.slice(0, FIELD_LIMITS.docFileMimeMax);
        if (input.docPhotoDataUrl) {
          void fetch(input.docPhotoDataUrl)
            .then((r) => r.blob())
            .then((blob) => {
              warmActivityAssetCache({
                scope: 'private',
                publicId: nextPhotoPublicId,
                version: nextPhotoVersion,
                kind: 'photo',
                blob,
                contentType: nextPhotoMimeType || blob.type || 'image/webp',
                decompressedFromGzip: false,
              });
            })
            .catch(() => {});
        }
      } else if (isNewPhotoUpload && input.docPhotoDataUrl) {
        // Fallback to Firestore when Cloudinary is not yet configured
        if (oldCloudinaryPhotoId) shouldDeleteOldCloudinaryPhoto = true;
        nextPhotoDataUrl = input.docPhotoDataUrl.slice(0, FIELD_LIMITS.photoDataUrlMax);
        nextPhotoOriginalSize = Math.max(0, Math.floor(input.docPhotoOriginalSize || 0));
        nextPhotoCompressedSize = Math.max(0, Math.floor(input.docPhotoCompressedSize || 0));
        nextPhotoProvider = 'firestore';
        nextPhotoPublicId = '';
        nextPhotoVersion = 0;
        nextPhotoFormat = '';
        nextPhotoMimeType = (input.docPhotoMimeType || 'image/webp').slice(0, FIELD_LIMITS.docFileMimeMax);
      }

      // Resolve Document fields
      const prevChunkCount = Math.max(0, Number(existingDocData?.docFileChunkCount) || 0);
      const oldCloudinaryDocId = existingDocData?.docFileCloudinaryPublicId || '';
      const oldCloudinaryDocBytes = existingDocData?.docFileStoredSize || 0;
      let nextFileName = existingDocData?.docFileName || '';
      let nextFileMimeType = existingDocData?.docFileMimeType || '';
      let nextFileOriginalSize = existingDocData?.docFileOriginalSize || 0;
      let nextFileStoredSize = existingDocData?.docFileStoredSize || 0;
      let nextFileEncoding: 'none' | 'gzip' = existingDocData?.docFileEncoding || 'none';
      let nextFileChunkCount = prevChunkCount;
      let nextFileProvider: StorageProviderKind =
        existingDocData?.docFileStorageProvider === 'cloudinary' ? 'cloudinary' : 'firestore';
      let nextFilePublicId = oldCloudinaryDocId;
      let nextFileVersion = existingDocData?.docFileCloudinaryVersion || 0;
      let nextFileFormat = existingDocData?.docFileCloudinaryFormat || '';
      let shouldDeleteOldCloudinaryDoc = false;
      let writeFirestoreChunks = false;
      let pruneAllFirestoreChunks = false;

      if (input.removeDocFile) {
        if (oldCloudinaryDocId) shouldDeleteOldCloudinaryDoc = true;
        nextFileName = '';
        nextFileMimeType = '';
        nextFileOriginalSize = 0;
        nextFileStoredSize = 0;
        nextFileEncoding = 'none';
        nextFileChunkCount = 0;
        nextFileProvider = 'firestore';
        nextFilePublicId = '';
        nextFileVersion = 0;
        nextFileFormat = '';
        if (prevChunkCount > 0) pruneAllFirestoreChunks = true;
      } else if (uploadedCloudinaryDoc && input.docFile) {
        if (oldCloudinaryDocId && oldCloudinaryDocId !== uploadedCloudinaryDoc.publicId) {
          shouldDeleteOldCloudinaryDoc = true;
        }
        nextFileName = input.docFile.fileName.trim().slice(0, FIELD_LIMITS.docFileNameMax);
        nextFileMimeType = uploadedCloudinaryDoc.mimeType.trim().slice(0, FIELD_LIMITS.docFileMimeMax);
        nextFileOriginalSize = Math.max(0, Math.floor(input.docFile.originalBytes));
        nextFileStoredSize = Math.max(0, Math.floor(uploadedCloudinaryDoc.bytes));
        nextFileEncoding = input.docFile.encoding;
        nextFileChunkCount = 0;
        nextFileProvider = 'cloudinary';
        nextFilePublicId = uploadedCloudinaryDoc.publicId.slice(0, FIELD_LIMITS.cloudinaryPublicIdMax);
        nextFileVersion = Math.max(0, Math.floor(uploadedCloudinaryDoc.version));
        nextFileFormat = uploadedCloudinaryDoc.format.slice(0, 20);
        if (prevChunkCount > 0) pruneAllFirestoreChunks = true;
        if (input.docFile.chunks.length > 0) {
          void decodeActivityDocumentChunks(
            input.docFile.chunks,
            input.docFile.encoding,
            nextFileMimeType || 'application/octet-stream',
          )
            .then((blob) => {
              warmActivityAssetCache({
                scope: 'private',
                publicId: nextFilePublicId,
                version: nextFileVersion,
                kind: 'document',
                blob,
                contentType: nextFileMimeType || blob.type || 'application/octet-stream',
                decompressedFromGzip: input.docFile?.encoding === 'gzip',
              });
            })
            .catch(() => {});
        }
      } else if (isNewDocUpload && input.docFile) {
        // Fallback to Firestore fileChunks when Cloudinary is not yet configured
        if (oldCloudinaryDocId) shouldDeleteOldCloudinaryDoc = true;
        nextFileName = input.docFile.fileName.trim().slice(0, FIELD_LIMITS.docFileNameMax);
        nextFileMimeType = input.docFile.mimeType.trim().slice(0, FIELD_LIMITS.docFileMimeMax);
        nextFileOriginalSize = Math.max(0, Math.floor(input.docFile.originalBytes));
        nextFileStoredSize = Math.max(0, Math.floor(input.docFile.storedBytes));
        nextFileEncoding = input.docFile.encoding;
        nextFileChunkCount = input.docFile.chunks.length;
        nextFileProvider = 'firestore';
        nextFilePublicId = '';
        nextFileVersion = 0;
        nextFileFormat = '';
        writeFirestoreChunks = true;
      }

      // Resolve Web Link fields
      let nextLinkUrl = existingDocData?.docLinkUrl || '';
      let nextLinkTitle = existingDocData?.docLinkTitle || '';
      let nextLinkDescription = existingDocData?.docLinkDescription || '';
      let nextLinkImage = existingDocData?.docLinkImage || '';
      let nextLinkSiteName = existingDocData?.docLinkSiteName || '';

      if (input.removeLink) {
        nextLinkUrl = '';
        nextLinkTitle = '';
        nextLinkDescription = '';
        nextLinkImage = '';
        nextLinkSiteName = '';
      } else if (hasLinkInput) {
        nextLinkUrl = cleanIncomingLinkUrl;
        nextLinkTitle = (input.docLinkTitle || '').trim().slice(0, FIELD_LIMITS.docLinkTitleMax);
        nextLinkDescription = (input.docLinkDescription || '')
          .trim()
          .slice(0, FIELD_LIMITS.docLinkDescriptionMax);
        nextLinkImage =
          input.docLinkImage && isSafeHttpUrl(input.docLinkImage)
            ? input.docLinkImage.trim().slice(0, FIELD_LIMITS.docLinkImageMax)
            : '';
        nextLinkSiteName = (input.docLinkSiteName || '')
          .trim()
          .slice(0, FIELD_LIMITS.docLinkSiteNameMax);
      }

      const docBodyFields = {
        docText: nextDocText,
        docPhotoDataUrl: nextPhotoDataUrl,
        docPhotoOriginalSize: nextPhotoOriginalSize,
        docPhotoCompressedSize: nextPhotoCompressedSize,
        docPhotoStorageProvider: nextPhotoProvider,
        docPhotoCloudinaryPublicId: nextPhotoPublicId,
        docPhotoCloudinaryVersion: nextPhotoVersion,
        docPhotoCloudinaryFormat: nextPhotoFormat,
        docPhotoMimeType: nextPhotoMimeType,
        docFileName: nextFileName,
        docFileMimeType: nextFileMimeType,
        docFileOriginalSize: nextFileOriginalSize,
        docFileStoredSize: nextFileStoredSize,
        docFileEncoding: nextFileEncoding,
        docFileChunkCount: nextFileChunkCount,
        docFileStorageProvider: nextFileProvider,
        docFileCloudinaryPublicId: nextFilePublicId,
        docFileCloudinaryVersion: nextFileVersion,
        docFileCloudinaryFormat: nextFileFormat,
        docLinkUrl: nextLinkUrl,
        docLinkTitle: nextLinkTitle,
        docLinkDescription: nextLinkDescription,
        docLinkImage: nextLinkImage,
        docLinkSiteName: nextLinkSiteName,
        updatedBy: uid,
      };

      const hasAnyDocPayload =
        nextPhotoDataUrl.length > 0 ||
        nextPhotoPublicId.length > 0 ||
        nextDocText.length > 0 ||
        nextFileChunkCount > 0 ||
        nextFilePublicId.length > 0 ||
        nextLinkUrl.length > 0;

      if (docExists) {
        await safeSaveDoc(
          () =>
            updateDoc(docRef, {
              ...docBodyFields,
              updatedAt: serverTimestamp(),
            }),
          { silentToast: true },
        );
        trackFirestoreWrite('Penilaian', 'updateActivityDoc', 1, docRef.path);
      } else if (hasAnyDocPayload) {
        await safeSaveDoc(
          () =>
            setDoc(docRef, {
              activityId: id,
              ...docBodyFields,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          { silentToast: true },
        );
        trackFirestoreWrite('Penilaian', 'createActivityDoc', 1, docRef.path);
      }

      // Write or prune legacy Firestore document chunks
      if (writeFirestoreChunks && input.docFile) {
        const batch = writeBatch(db);
        let writeCount = 0;
        let deleteCount = 0;
        input.docFile.chunks.forEach((chunkStr, idx) => {
          const chunkRef = doc(
            db,
            'classes',
            classId,
            'subjects',
            subjectId,
            'activityDocs',
            id,
            'fileChunks',
            `chunk_${idx}`,
          );
          batch.set(chunkRef, {
            activityId: id,
            chunkIndex: idx,
            data: chunkStr.slice(0, FIELD_LIMITS.docFileChunkMax),
            updatedBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          writeCount += 1;
        });
        for (let staleIdx = input.docFile.chunks.length; staleIdx < prevChunkCount; staleIdx += 1) {
          const staleRef = doc(
            db,
            'classes',
            classId,
            'subjects',
            subjectId,
            'activityDocs',
            id,
            'fileChunks',
            `chunk_${staleIdx}`,
          );
          batch.delete(staleRef);
          deleteCount += 1;
        }
        await batch.commit();
        if (writeCount > 0) {
          trackFirestoreWrite('Penilaian', 'saveActivityDocChunks', writeCount, `${docRef.path}/fileChunks`);
        }
        if (deleteCount > 0) {
          trackFirestoreDelete('Penilaian', 'pruneActivityDocChunks', deleteCount, `${docRef.path}/fileChunks`);
        }
        setCachedValue<string[]>(chunkCacheKey, [...input.docFile.chunks], CACHE_TTL.ACTIVITY_DOC, input.docFile.chunks.length);
      } else if (pruneAllFirestoreChunks && prevChunkCount > 0) {
        const batch = writeBatch(db);
        for (let idx = 0; idx < prevChunkCount; idx += 1) {
          const chunkRef = doc(
            db,
            'classes',
            classId,
            'subjects',
            subjectId,
            'activityDocs',
            id,
            'fileChunks',
            `chunk_${idx}`,
          );
          batch.delete(chunkRef);
        }
        await batch.commit();
        trackFirestoreDelete('Penilaian', 'deleteActivityDocChunks', prevChunkCount, `${docRef.path}/fileChunks`);
        invalidateCacheKey(chunkCacheKey);
      }

      // Best-effort cleanup of replaced or removed Cloudinary objects
      if (shouldDeleteOldCloudinaryPhoto && oldCloudinaryPhotoId) {
        void deletePrivateFileFromCloudinary({
          classId,
          subjectId,
          publicId: oldCloudinaryPhotoId,
          kind: 'photo',
          storedBytes: oldCloudinaryPhotoBytes,
        });
      }
      if (shouldDeleteOldCloudinaryDoc && oldCloudinaryDocId) {
        void deletePrivateFileFromCloudinary({
          classId,
          subjectId,
          publicId: oldCloudinaryDocId,
          kind: 'document',
          storedBytes: oldCloudinaryDocBytes,
        });
      }

      setCachedValue<ActivityDocumentation | null>(
        docCacheKey,
        {
          activityId: id,
          ...docBodyFields,
        },
        CACHE_TTL.ACTIVITY_DOC,
        1,
      );
    }

    input.onStorageResolved?.({
      photoProvider: photoStorageResolved,
      docProvider: docStorageResolved,
    });

    if (!skipAudit) {
      await recordDataChange({
        action: input.id ? 'update' : 'create',
        entityType: 'activity',
        entityLabel: `Aktivitas ${actPayload.title}`,
        summary: input.id
          ? `Memperbarui aktivitas "${actPayload.title}" (${actPayload.activityType})`
          : `Menambahkan aktivitas "${actPayload.title}" (${actPayload.activityType})`,
        targetCollectionPath: `classes/${classId}/subjects/${subjectId}/activities`,
        targetDocId: id,
        beforeData,
        afterData: { classId, subjectId, ...actPayload },
      });
    }

    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateActivityAssessmentCategory(
  classId: string,
  subjectId: string,
  activityId: string,
  assessmentCategory: LearningActivity['assessmentCategory'],
  sumatifScope: LearningActivity['sumatifScope'] | null,
  activityTitle?: string,
): Promise<void> {
  requireUid();
  const path = `classes/${classId}/subjects/${subjectId}/activities/${activityId}`;
  const actRef = doc(db, 'classes', classId, 'subjects', subjectId, 'activities', activityId);
  try {
    const cachedBefore = getCachedArrayItem<LearningActivity>(
      `activities:${classId}:${subjectId}`,
      activityId,
    );
    const updatePayload: Record<string, unknown> = {
      assessmentCategory,
      sumatifScope: assessmentCategory === 'sumatif' ? sumatifScope || 'lingkup_materi' : deleteField(),
      updatedAt: serverTimestamp(),
    };
    await updateDoc(actRef, updatePayload);
    trackFirestoreWrite('Penilaian', 'updateActivityAssessmentCategory', 1, path);

    patchCachedValue<LearningActivity[]>(`activities:${classId}:${subjectId}`, (prev) =>
      prev.map((a) => {
        if (a.id !== activityId) return a;
        const next: LearningActivity = {
          ...a,
          assessmentCategory,
        };
        if (assessmentCategory === 'sumatif') {
          next.sumatifScope = sumatifScope || 'lingkup_materi';
        } else {
          delete next.sumatifScope;
        }
        return next;
      }),
    );

    const labelTitle = activityTitle || cachedBefore?.title || activityId;
    await recordDataChange({
      action: 'update',
      entityType: 'activity',
      entityLabel: `Aktivitas ${labelTitle}`,
      summary:
        assessmentCategory === 'sumatif'
          ? `Otomatis menetapkan "${labelTitle}" sebagai ${
              (sumatifScope || 'lingkup_materi') === 'akhir_semester'
                ? 'Sumatif Akhir Semester'
                : 'Sumatif Lingkup Materi'
            }`
          : `Memperbarui kategori "${labelTitle}" menjadi Formatif`,
      targetCollectionPath: `classes/${classId}/subjects/${subjectId}/activities`,
      targetDocId: activityId,
      beforeData: cachedBefore
        ? {
            assessmentCategory: cachedBefore.assessmentCategory,
            sumatifScope: cachedBefore.sumatifScope ?? null,
          }
        : undefined,
      afterData: {
        assessmentCategory,
        sumatifScope: assessmentCategory === 'sumatif' ? sumatifScope || 'lingkup_materi' : null,
      },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function getActivityDocumentation(
  classId: string,
  subjectId: string,
  activityId: string,
  forceRefresh = false,
): Promise<ActivityDocumentation | null> {
  const path = `classes/${classId}/subjects/${subjectId}/activityDocs/${activityId}`;
  return getOrFetchCached<ActivityDocumentation | null>({
    key: `activityDoc:${classId}:${subjectId}:${activityId}`,
    ttlMs: CACHE_TTL.ACTIVITY_DOC,
    feature: 'Penilaian',
    operation: 'getActivityDocumentation',
    forceRefresh,
    estimateDocs: () => 1,
    fetcher: async () => {
      try {
        const snap = await getDocResilient(
          doc(db, 'classes', classId, 'subjects', subjectId, 'activityDocs', activityId),
        );
        trackFirestoreRead('Penilaian', 'getActivityDocumentation', 1, path);
        if (!snap.exists()) return null;
        return snap.data() as ActivityDocumentation;
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          throw err;
        }
        handleFirestoreError(err, OperationType.GET, path);
      }
    },
    onError: (err) => {
      if (isFirestoreOfflineError(err)) {
        reportNetworkFailure();
        return { handled: true, value: null, cacheable: false };
      }
      return { handled: false };
    },
  });
}

export async function loadActivityPhotoDisplayUrl(
  classId: string,
  subjectId: string,
  activityId: string,
  docData: Pick<
    ActivityDocumentation,
    | 'docPhotoDataUrl'
    | 'docPhotoStorageProvider'
    | 'docPhotoCloudinaryPublicId'
    | 'docPhotoCloudinaryVersion'
  > | null,
): Promise<{ url: string; revoke: () => void; provider: StorageProviderKind } | null> {
  if (!docData) return null;
  if (docData.docPhotoStorageProvider === 'cloudinary' && docData.docPhotoCloudinaryPublicId) {
    const { blob } = await fetchPrivateActivityAssetBlob({
      classId,
      subjectId,
      activityId,
      kind: 'photo',
      disposition: 'inline',
      publicId: docData.docPhotoCloudinaryPublicId,
      version: docData.docPhotoCloudinaryVersion,
    });
    const url = URL.createObjectURL(blob);
    return {
      url,
      revoke: () => URL.revokeObjectURL(url),
      provider: 'cloudinary',
    };
  }
  if (docData.docPhotoDataUrl) {
    return {
      url: docData.docPhotoDataUrl,
      revoke: () => {},
      provider: 'firestore',
    };
  }
  return null;
}

export async function downloadActivityDocumentBlob(
  classId: string,
  subjectId: string,
  activityId: string,
  docMeta: Pick<
    ActivityDocumentation,
    | 'docFileName'
    | 'docFileMimeType'
    | 'docFileEncoding'
    | 'docFileChunkCount'
    | 'docFileStorageProvider'
    | 'docFileCloudinaryPublicId'
    | 'docFileCloudinaryVersion'
  >,
  disposition: 'inline' | 'attachment' = 'attachment',
): Promise<{
  blob: Blob;
  fileName: string;
  decompressedFromGzip: boolean;
  storageProvider: StorageProviderKind;
}> {
  if (!docMeta.docFileName) {
    throw new Error('Dokumen lampiran tidak ditemukan pada aktivitas ini.');
  }

  // Private Cloudinary path: instant 2-tier cache + direct res.cloudinary.com CDN + browser GZIP decode
  if (docMeta.docFileStorageProvider === 'cloudinary' && docMeta.docFileCloudinaryPublicId) {
    const { blob, decompressedFromGzip } = await fetchPrivateActivityAssetBlob({
      classId,
      subjectId,
      activityId,
      kind: 'document',
      disposition,
      publicId: docMeta.docFileCloudinaryPublicId,
      version: docMeta.docFileCloudinaryVersion,
    });
    return {
      blob,
      fileName: docMeta.docFileName,
      decompressedFromGzip,
      storageProvider: 'cloudinary',
    };
  }

  // Legacy Firestore chunk path: auto-decompresses GZIP client-side
  const path = `classes/${classId}/subjects/${subjectId}/activityDocs/${activityId}/fileChunks`;
  const chunkCount = Math.max(0, Number(docMeta.docFileChunkCount) || 0);
  if (chunkCount === 0) {
    throw new Error('Dokumen lampiran tidak ditemukan pada aktivitas ini.');
  }

  const chunks = await getOrFetchCached<string[]>({
    key: `activityDocChunks:${classId}:${subjectId}:${activityId}`,
    ttlMs: CACHE_TTL.ACTIVITY_DOC,
    feature: 'Penilaian',
    operation: 'getActivityDocChunks',
    estimateDocs: (arr) => Math.max(1, arr.length),
    fetcher: async () => {
      try {
        const q = query(
          collection(
            db,
            'classes',
            classId,
            'subjects',
            subjectId,
            'activityDocs',
            activityId,
            'fileChunks',
          ),
          where('activityId', '==', activityId),
          limit(6),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Penilaian', 'getActivityDocChunks', snap.size, path);
        const rows = snap.docs
          .map((d) => d.data() as { chunkIndex?: number; data?: string })
          .sort((a, b) => (a.chunkIndex ?? 0) - (b.chunkIndex ?? 0));
        return rows.map((r) => String(r.data || ''));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });

  if (chunks.length === 0) {
    throw new Error('Data file dokumen tidak ditemukan atau sudah terhapus.');
  }

  const blob = await decodeActivityDocumentChunks(
    chunks,
    docMeta.docFileEncoding || 'none',
    docMeta.docFileMimeType || 'application/octet-stream',
  );
  return {
    blob,
    fileName: docMeta.docFileName,
    decompressedFromGzip: docMeta.docFileEncoding === 'gzip',
    storageProvider: 'firestore',
  };
}

/**
 * Deletes only the attached photo and/or document file of a learning activity
 * (cleaning up Cloudinary objects, Firestore fileChunks, and activityDocs fields)
 * while preserving the learning activity itself, its notes, and all student grades.
 */
export async function removeActivityAttachment(
  classId: string,
  subjectId: string,
  activity: LearningActivity,
  target: 'photo' | 'document' | 'link' | 'both' | 'all',
): Promise<{
  updatedDoc: ActivityDocumentation | null;
  hasPhoto: boolean;
  hasDocFile: boolean;
  hasLink: boolean;
}> {
  const uid = requireUid();
  const id = activity.id;
  const actPath = `classes/${classId}/subjects/${subjectId}/activities/${id}`;
  const actRef = doc(db, 'classes', classId, 'subjects', subjectId, 'activities', id);
  const docRef = doc(db, 'classes', classId, 'subjects', subjectId, 'activityDocs', id);
  const docCacheKey = `activityDoc:${classId}:${subjectId}:${id}`;
  const chunkCacheKey = `activityDocChunks:${classId}:${subjectId}:${id}`;

  try {
    const cachedDoc = getCachedValue<ActivityDocumentation | null>(docCacheKey);
    let existingDoc: ActivityDocumentation | null = null;
    if (cachedDoc.hit) {
      existingDoc = cachedDoc.value;
    } else {
      trackFirestoreRead('Penilaian', 'getActivityDocForAttachmentDelete', 1, docRef.path);
      const snap = await getDoc(docRef);
      existingDoc = snap.exists() ? (snap.data() as ActivityDocumentation) : null;
    }

    const removePhoto = target === 'photo' || target === 'both' || target === 'all';
    const removeDoc = target === 'document' || target === 'both' || target === 'all';
    const removeLink = target === 'link' || target === 'all';

    const oldCloudinaryPhotoId = existingDoc?.docPhotoCloudinaryPublicId || '';
    const oldCloudinaryPhotoBytes = existingDoc?.docPhotoCompressedSize || 0;
    const oldCloudinaryDocId = existingDoc?.docFileCloudinaryPublicId || '';
    const oldCloudinaryDocBytes = existingDoc?.docFileStoredSize || 0;
    const oldDocFileName = existingDoc?.docFileName || '';
    const oldLinkUrl = existingDoc?.docLinkUrl || '';
    const prevChunkCount = Math.max(0, Number(existingDoc?.docFileChunkCount) || 0);

    const nextDocText = existingDoc?.docText || activity.docText || '';

    const nextPhotoDataUrl = removePhoto ? '' : (existingDoc?.docPhotoDataUrl || '');
    const nextPhotoOriginalSize = removePhoto ? 0 : (existingDoc?.docPhotoOriginalSize || 0);
    const nextPhotoCompressedSize = removePhoto ? 0 : (existingDoc?.docPhotoCompressedSize || 0);
    const nextPhotoProvider: StorageProviderKind = removePhoto
      ? 'firestore'
      : existingDoc?.docPhotoStorageProvider === 'cloudinary'
        ? 'cloudinary'
        : 'firestore';
    const nextPhotoPublicId = removePhoto ? '' : oldCloudinaryPhotoId;
    const nextPhotoVersion = removePhoto ? 0 : (existingDoc?.docPhotoCloudinaryVersion || 0);
    const nextPhotoFormat = removePhoto ? '' : (existingDoc?.docPhotoCloudinaryFormat || '');
    const nextPhotoMimeType = removePhoto ? '' : (existingDoc?.docPhotoMimeType || '');

    const nextFileName = removeDoc ? '' : oldDocFileName;
    const nextFileMimeType = removeDoc ? '' : (existingDoc?.docFileMimeType || '');
    const nextFileOriginalSize = removeDoc ? 0 : (existingDoc?.docFileOriginalSize || 0);
    const nextFileStoredSize = removeDoc ? 0 : (existingDoc?.docFileStoredSize || 0);
    const nextFileEncoding: 'none' | 'gzip' = removeDoc
      ? 'none'
      : existingDoc?.docFileEncoding === 'gzip'
        ? 'gzip'
        : 'none';
    const nextFileChunkCount = removeDoc ? 0 : prevChunkCount;
    const nextFileProvider: StorageProviderKind = removeDoc
      ? 'firestore'
      : existingDoc?.docFileStorageProvider === 'cloudinary'
        ? 'cloudinary'
        : 'firestore';
    const nextFilePublicId = removeDoc ? '' : oldCloudinaryDocId;
    const nextFileVersion = removeDoc ? 0 : (existingDoc?.docFileCloudinaryVersion || 0);
    const nextFileFormat = removeDoc ? '' : (existingDoc?.docFileCloudinaryFormat || '');

    const nextLinkUrl = removeLink ? '' : oldLinkUrl;
    const nextLinkTitle = removeLink ? '' : (existingDoc?.docLinkTitle || '');
    const nextLinkDescription = removeLink ? '' : (existingDoc?.docLinkDescription || '');
    const nextLinkImage = removeLink ? '' : (existingDoc?.docLinkImage || '');
    const nextLinkSiteName = removeLink ? '' : (existingDoc?.docLinkSiteName || '');

    const nextHasPhoto = removePhoto
      ? false
      : Boolean(nextPhotoDataUrl || nextPhotoPublicId || activity.hasPhoto);
    const nextHasDocFile = removeDoc
      ? false
      : Boolean(
          nextFileName && (nextFileChunkCount > 0 || Boolean(nextFilePublicId)),
        ) || Boolean(activity.hasDocFile && !removeDoc);
    const nextHasLink = removeLink
      ? false
      : Boolean(nextLinkUrl) || Boolean(activity.hasLink && !removeLink);

    // 1. Update only attachment flags on the learning activity (activity & grades remain intact)
    await updateDoc(actRef, {
      hasPhoto: nextHasPhoto,
      hasDocFile: nextHasDocFile,
      hasLink: nextHasLink,
      updatedAt: serverTimestamp(),
    });
    trackFirestoreWrite('Penilaian', 'removeActivityAttachmentFlags', 1, actPath);

    patchCachedValue<LearningActivity[]>(`activities:${classId}:${subjectId}`, (prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, hasPhoto: nextHasPhoto, hasDocFile: nextHasDocFile, hasLink: nextHasLink }
          : item,
      ),
    );

    // 2. Clean up legacy Firestore document chunks if document was removed
    if (removeDoc && prevChunkCount > 0) {
      const batch = writeBatch(db);
      for (let idx = 0; idx < prevChunkCount; idx += 1) {
        const chunkRef = doc(
          db,
          'classes',
          classId,
          'subjects',
          subjectId,
          'activityDocs',
          id,
          'fileChunks',
          `chunk_${idx}`,
        );
        batch.delete(chunkRef);
      }
      await batch.commit();
      trackFirestoreDelete(
        'Penilaian',
        'deleteActivityDocChunks',
        prevChunkCount,
        `${docRef.path}/fileChunks`,
      );
      invalidateCacheKey(chunkCacheKey);
    }

    // 3. Update or remove activityDocs record cleanly
    const docBodyFields = {
      docText: nextDocText.trim().slice(0, FIELD_LIMITS.docTextFullMax),
      docPhotoDataUrl: nextPhotoDataUrl,
      docPhotoOriginalSize: nextPhotoOriginalSize,
      docPhotoCompressedSize: nextPhotoCompressedSize,
      docPhotoStorageProvider: nextPhotoProvider,
      docPhotoCloudinaryPublicId: nextPhotoPublicId,
      docPhotoCloudinaryVersion: nextPhotoVersion,
      docPhotoCloudinaryFormat: nextPhotoFormat,
      docPhotoMimeType: nextPhotoMimeType,
      docFileName: nextFileName,
      docFileMimeType: nextFileMimeType,
      docFileOriginalSize: nextFileOriginalSize,
      docFileStoredSize: nextFileStoredSize,
      docFileEncoding: nextFileEncoding,
      docFileChunkCount: nextFileChunkCount,
      docFileStorageProvider: nextFileProvider,
      docFileCloudinaryPublicId: nextFilePublicId,
      docFileCloudinaryVersion: nextFileVersion,
      docFileCloudinaryFormat: nextFileFormat,
      docLinkUrl: nextLinkUrl,
      docLinkTitle: nextLinkTitle,
      docLinkDescription: nextLinkDescription,
      docLinkImage: nextLinkImage,
      docLinkSiteName: nextLinkSiteName,
      updatedBy: uid,
    };

    const hasAnyDocPayload =
      docBodyFields.docText.length > 0 ||
      docBodyFields.docPhotoDataUrl.length > 0 ||
      docBodyFields.docPhotoCloudinaryPublicId.length > 0 ||
      docBodyFields.docFileChunkCount > 0 ||
      docBodyFields.docFileCloudinaryPublicId.length > 0 ||
      docBodyFields.docLinkUrl.length > 0;

    let updatedDoc: ActivityDocumentation | null = null;
    if (existingDoc) {
      if (hasAnyDocPayload) {
        await updateDoc(docRef, {
          ...docBodyFields,
          updatedAt: serverTimestamp(),
        });
        trackFirestoreWrite('Penilaian', 'clearActivityDocAttachment', 1, docRef.path);
        updatedDoc = { activityId: id, ...docBodyFields };
        setCachedValue<ActivityDocumentation | null>(docCacheKey, updatedDoc, CACHE_TTL.ACTIVITY_DOC, 1);
      } else {
        await deleteDoc(docRef);
        trackFirestoreDelete('Penilaian', 'deleteEmptyActivityDoc', 1, docRef.path);
        updatedDoc = null;
        setCachedValue<ActivityDocumentation | null>(docCacheKey, null, CACHE_TTL.ACTIVITY_DOC, 1);
      }
    }

    // 4. Delete removed private files from Cloudinary (also updates Cloudinary storage telemetry)
    if (removePhoto && oldCloudinaryPhotoId) {
      void deletePrivateFileFromCloudinary({
        classId,
        subjectId,
        publicId: oldCloudinaryPhotoId,
        kind: 'photo',
        storedBytes: oldCloudinaryPhotoBytes,
      });
    }
    if (removeDoc && oldCloudinaryDocId) {
      void deletePrivateFileFromCloudinary({
        classId,
        subjectId,
        publicId: oldCloudinaryDocId,
        kind: 'document',
        storedBytes: oldCloudinaryDocBytes,
      });
    }

    // 5. Record change log
    const targetDesc =
      target === 'photo'
        ? 'foto dokumentasi'
        : target === 'document'
          ? `file dokumen${oldDocFileName ? ` "${oldDocFileName}"` : ''}`
          : target === 'link'
            ? 'lampiran tautan web'
            : 'semua lampiran dokumentasi';

    await recordDataChange({
      action: 'update',
      entityType: 'activity',
      entityLabel: `Aktivitas ${activity.title}`,
      summary: `Menghapus ${targetDesc} pada aktivitas "${activity.title}" tanpa menghapus aktivitas pembelajaran`,
      targetCollectionPath: `classes/${classId}/subjects/${subjectId}/activities`,
      targetDocId: id,
      beforeData: {
        hasPhoto: activity.hasPhoto,
        hasDocFile: Boolean(activity.hasDocFile),
        hasLink: Boolean(activity.hasLink),
        docFileName: oldDocFileName,
      },
      afterData: {
        hasPhoto: nextHasPhoto,
        hasDocFile: nextHasDocFile,
        hasLink: nextHasLink,
        docFileName: nextFileName,
      },
    });

    return {
      updatedDoc,
      hasPhoto: nextHasPhoto,
      hasDocFile: nextHasDocFile,
      hasLink: nextHasLink,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, actPath);
  }
}

export async function deleteActivity(
  classId: string,
  subjectId: string,
  activityId: string,
  skipAudit = false,
): Promise<void> {
  const path = `classes/${classId}/subjects/${subjectId}/activities/${activityId}`;
  const ref = doc(db, 'classes', classId, 'subjects', subjectId, 'activities', activityId);
  const docRef = doc(db, 'classes', classId, 'subjects', subjectId, 'activityDocs', activityId);
  try {
    const cachedBefore = getCachedArrayItem<LearningActivity>(
      `activities:${classId}:${subjectId}`,
      activityId,
    );
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    if (!skipAudit && !beforeData) {
      trackFirestoreRead('Penilaian', 'getActivityForDeleteAudit', 1, path);
      const snap = await getDoc(ref);
      beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    }

    // Best-effort cleanup of Cloudinary objects, activityDocs doc, and legacy Firestore chunks
    if (beforeData?.hasPhoto || beforeData?.hasDocFile || beforeData?.docText) {
      try {
        const docCacheKey = `activityDoc:${classId}:${subjectId}:${activityId}`;
        const cachedDoc = getCachedValue<ActivityDocumentation | null>(docCacheKey);
        let existingDoc: ActivityDocumentation | null = null;
        if (cachedDoc.hit) {
          existingDoc = cachedDoc.value;
        } else {
          const docSnap = await getDoc(docRef);
          trackFirestoreRead('Penilaian', 'getActivityDocForDelete', 1, docRef.path);
          existingDoc = docSnap.exists() ? (docSnap.data() as ActivityDocumentation) : null;
        }

        if (existingDoc?.docPhotoCloudinaryPublicId) {
          void deletePrivateFileFromCloudinary({
            classId,
            subjectId,
            publicId: existingDoc.docPhotoCloudinaryPublicId,
            kind: 'photo',
            storedBytes: existingDoc.docPhotoCompressedSize || 0,
          });
        }
        if (existingDoc?.docFileCloudinaryPublicId) {
          void deletePrivateFileFromCloudinary({
            classId,
            subjectId,
            publicId: existingDoc.docFileCloudinaryPublicId,
            kind: 'document',
            storedBytes: existingDoc.docFileStoredSize || 0,
          });
        }

        if (beforeData?.hasDocFile && (existingDoc?.docFileChunkCount || 0) > 0) {
          const chunksSnap = await getDocs(
            query(
              collection(
                db,
                'classes',
                classId,
                'subjects',
                subjectId,
                'activityDocs',
                activityId,
                'fileChunks',
              ),
              where('activityId', '==', activityId),
              limit(6),
            ),
          );
          trackFirestoreRead('Penilaian', 'listActivityDocChunksForDelete', chunksSnap.size, `${path}/fileChunks`);
          if (!chunksSnap.empty) {
            const batch = writeBatch(db);
            chunksSnap.docs.forEach((d) => batch.delete(d.ref));
            await batch.commit();
            trackFirestoreDelete('Penilaian', 'deleteActivityDocChunks', chunksSnap.size, `${path}/fileChunks`);
          }
        }

        if (existingDoc) {
          await safeSaveDoc(() => deleteDoc(docRef), { silentToast: true });
          trackFirestoreDelete('Penilaian', 'deleteActivityDoc', 1, docRef.path);
        }
      } catch {
        // Ignore non-critical cleanup failure
      }
    }

    await safeSaveDoc(() => deleteDoc(ref), { operation: 'delete' });
    trackFirestoreDelete('Penilaian', 'deleteActivity', 1, path);

    patchCachedValue<LearningActivity[]>(`activities:${classId}:${subjectId}`, (prev) =>
      prev.filter((a) => a.id !== activityId),
    );
    invalidateCacheKey(`activityDoc:${classId}:${subjectId}:${activityId}`);
    invalidateCacheKey(`activityDocChunks:${classId}:${subjectId}:${activityId}`);
    if (!skipAudit && beforeData) {
      void recordDataChange({
        action: 'delete',
        entityType: 'activity',
        entityLabel: `Aktivitas ${String(beforeData.title || activityId)}`,
        summary: `Menghapus aktivitas "${String(beforeData.title || activityId)}"`,
        targetCollectionPath: `classes/${classId}/subjects/${subjectId}/activities`,
        targetDocId: activityId,
        beforeData,
        afterData: null,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== STUDENT GRADES ====================

export type StudentGradeMetaMap = Record<string, Record<string, StudentGradeSpecialEntry>>;

function sanitizeSpecialMetaMap(
  raw?: Record<string, StudentGradeSpecialEntry> | null,
): Record<string, StudentGradeSpecialEntry> {
  const clean: Record<string, StudentGradeSpecialEntry> = {};
  if (!raw || typeof raw !== 'object') return clean;
  Object.entries(raw).forEach(([actId, entry]) => {
    if (!entry || typeof entry !== 'object') return;
    if (
      entry.kind !== 'susulan' &&
      entry.kind !== 'remedial_mid' &&
      entry.kind !== 'remedial_sem'
    ) {
      return;
    }
    if (typeof entry.appliedScore !== 'number' || Number.isNaN(entry.appliedScore)) return;
    clean[actId] = {
      kind: entry.kind,
      originalScore:
        typeof entry.originalScore === 'number' && !Number.isNaN(entry.originalScore)
          ? Math.min(100, Math.max(0, entry.originalScore))
          : null,
      appliedScore: Math.min(100, Math.max(0, entry.appliedScore)),
      updatedAtIso:
        typeof entry.updatedAtIso === 'string' ? entry.updatedAtIso.slice(0, 20) : '',
    };
  });
  return clean;
}

export function getCachedStudentGradeMeta(
  classId: string,
  subjectId: string,
): StudentGradeMetaMap {
  const cached = getCachedValue<StudentGradeMetaMap>(
    `studentGradesMeta:${classId}:${subjectId}`,
  );
  return cached.hit && cached.value ? cached.value : {};
}

export async function listStudentGrades(
  classId: string,
  subjectId: string,
  forceRefresh = false,
): Promise<Record<string, Record<string, number | null>>> {
  const path = `classes/${classId}/subjects/${subjectId}/studentGrades`;
  return getOrFetchCached({
    key: `studentGrades:${classId}:${subjectId}`,
    ttlMs: CACHE_TTL.GRADES_ATTENDANCE,
    feature: 'Penilaian',
    operation: 'listStudentGrades',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, 'classes', classId, 'subjects', subjectId, 'studentGrades'),
          limit(150),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Penilaian', 'listStudentGrades', snap.size, path);
        const result: Record<string, Record<string, number | null>> = {};
        const metaResult: StudentGradeMetaMap = {};
        snap.docs.forEach((d) => {
          const data = d.data() as StudentGradeRecord;
          result[d.id] = data.scores || {};
          if (data.remedialMeta && typeof data.remedialMeta === 'object') {
            metaResult[d.id] = sanitizeSpecialMetaMap(data.remedialMeta);
          }
        });
        setCachedValue<StudentGradeMetaMap>(
          `studentGradesMeta:${classId}:${subjectId}`,
          metaResult,
          CACHE_TTL.GRADES_ATTENDANCE,
          snap.size,
        );
        return result;
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function saveStudentGradesBatch(
  classId: string,
  subjectId: string,
  updates: {
    studentId: string;
    scores: Record<string, number | null>;
    exists: boolean;
    remedialMeta?: Record<string, StudentGradeSpecialEntry>;
  }[],
  skipAudit = false,
): Promise<void> {
  if (updates.length === 0) return;
  const uid = requireUid();
  const path = `classes/${classId}/subjects/${subjectId}/studentGrades`;
  const cacheKey = `studentGrades:${classId}:${subjectId}`;
  const metaCacheKey = `studentGradesMeta:${classId}:${subjectId}`;
  const cachedMapRes = getCachedValue<Record<string, Record<string, number | null>>>(cacheKey);
  const cachedMap = cachedMapRes.hit ? cachedMapRes.value : null;
  const cachedMetaRes = getCachedValue<StudentGradeMetaMap>(metaCacheKey);
  const cachedMeta = cachedMetaRes.hit ? cachedMetaRes.value : null;

  // Incremental diffing: sanitize & skip any student whose scores & remedialMeta did not actually change
  const effectiveUpdates: {
    studentId: string;
    cleanScores: Record<string, number | null>;
    cleanMeta?: Record<string, StudentGradeSpecialEntry>;
    exists: boolean;
    beforeScores: Record<string, number | null> | null;
  }[] = [];

  for (const item of updates) {
    const cleanScores: Record<string, number | null> = {};
    Object.entries(item.scores).forEach(([k, v]) => {
      if (typeof v === 'number' && !Number.isNaN(v)) {
        cleanScores[k] = Math.min(100, Math.max(0, v));
      }
    });

    const hasExplicitMeta = item.remedialMeta !== undefined;
    const cleanMeta = hasExplicitMeta ? sanitizeSpecialMetaMap(item.remedialMeta) : undefined;

    const cachedPrev = cachedMap?.[item.studentId];
    const cachedPrevMeta = cachedMeta?.[item.studentId] || {};
    const actuallyExists = item.exists || cachedPrev !== undefined;
    const scoresEqual =
      actuallyExists && cachedPrev !== undefined && areNumberMapsEqual(cachedPrev, cleanScores);
    const metaEqual =
      !hasExplicitMeta ||
      JSON.stringify(cachedPrevMeta) === JSON.stringify(cleanMeta || {});

    if (scoresEqual && metaEqual) {
      trackFirestoreSkippedNoOpWrite('Penilaian', 'saveStudentGradesBatch', 1, `${path}/${item.studentId}`);
      continue;
    }

    effectiveUpdates.push({
      studentId: item.studentId,
      cleanScores,
      cleanMeta,
      exists: actuallyExists,
      beforeScores: cachedPrev !== undefined ? { ...cachedPrev } : null,
    });
  }

  if (effectiveUpdates.length === 0) return;

  try {
    const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    // Only read from Firestore for audit if cache missed for an existing doc AND browser is online
    const beforeSnapshots = !skipAudit
      ? await Promise.all(
          effectiveUpdates.map(async (item) => {
            if (!item.exists) return null;
            if (item.beforeScores !== null) {
              return {
                studentId: item.studentId,
                scores: item.beforeScores,
              } as Record<string, unknown>;
            }
            if (!isBrowserOnline) return null;
            const ref = doc(db, 'classes', classId, 'subjects', subjectId, 'studentGrades', item.studentId);
            trackFirestoreRead('Penilaian', 'getGradeForAudit', 1, ref.path);
            const snap = await getDoc(ref);
            return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
          }),
        )
      : [];

    const batchItems: DataChangeBatchItem[] = [];
    const CHUNK_SIZE = 400;
    for (let i = 0; i < effectiveUpdates.length; i += CHUNK_SIZE) {
      const chunk = effectiveUpdates.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((item, localIdx) => {
        const globalIdx = i + localIdx;
        const ref = doc(
          db,
          'classes',
          classId,
          'subjects',
          subjectId,
          'studentGrades',
          item.studentId,
        );

        if (item.exists) {
          const updatePayload: Record<string, unknown> = {
            scores: item.cleanScores,
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          };
          if (item.cleanMeta !== undefined) {
            updatePayload.remedialMeta = item.cleanMeta;
          }
          batch.update(ref, updatePayload);
        } else {
          const createPayload: Record<string, unknown> = {
            studentId: item.studentId,
            scores: item.cleanScores,
            updatedBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (item.cleanMeta !== undefined) {
            createPayload.remedialMeta = item.cleanMeta;
          }
          batch.set(ref, createPayload);
        }

        if (!skipAudit) {
          batchItems.push({
            collectionPath: path,
            docId: item.studentId,
            beforeData: beforeSnapshots[globalIdx] || null,
            afterData: {
              studentId: item.studentId,
              scores: item.cleanScores,
              ...(item.cleanMeta !== undefined ? { remedialMeta: item.cleanMeta } : {}),
              updatedBy: uid,
            },
          });
        }
      });
      await safeSaveDoc(() => batch.commit());
      trackFirestoreWrite('Penilaian', 'saveStudentGradesBatch', chunk.length, path);
    }

    // Incrementally patch in-memory grades cache so caller never needs to re-read whole collection
    patchCachedValue<Record<string, Record<string, number | null>>>(cacheKey, (prev) => {
      const next = { ...prev };
      effectiveUpdates.forEach((item) => {
        next[item.studentId] = { ...item.cleanScores };
      });
      return next;
    });
    patchCachedValue<StudentGradeMetaMap>(metaCacheKey, (prev) => {
      const next = { ...prev };
      effectiveUpdates.forEach((item) => {
        if (item.cleanMeta !== undefined) {
          next[item.studentId] = { ...item.cleanMeta };
        }
      });
      return next;
    });

    if (!skipAudit && batchItems.length > 0) {
      void recordDataChange({
        action: 'batch',
        entityType: 'studentGrades',
        entityLabel: `Nilai ${batchItems.length} Siswa`,
        summary: `Menyimpan perubahan nilai untuk ${batchItems.length} siswa`,
        targetCollectionPath: path,
        targetDocId: '',
        beforeData: null,
        afterData: null,
        batchItems,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface StudentGradeRecordMeta {
  updatedAtMs: number;
  updatedBy: string;
}

export interface GradeConflictItem {
  studentId: string;
  studentName?: string;
  serverScores: Record<string, number | null>;
  serverUpdatedAtMs: number;
  serverUpdatedBy: string;
  localScores: Record<string, number | null>;
  baselineScores: Record<string, number | null>;
}

export interface SaveGradesWithConflictResult {
  status: 'saved' | 'queued_offline' | 'conflict';
  conflicts?: GradeConflictItem[];
}

function resolveDocTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'object' && val !== null) {
    const rec = val as { toMillis?: () => number; seconds?: number };
    if (typeof rec.toMillis === 'function') return rec.toMillis();
    if (typeof rec.seconds === 'number') return rec.seconds * 1000;
  }
  return 0;
}

/**
 * Lightweight conflict-aware grade saver using Firestore runTransaction when online.
 * Compares server updatedAt & updatedBy against the baseline captured when the teacher
 * opened the grade editor. Falls back seamlessly to offline IndexedDB queue when offline.
 */
export async function saveStudentGradesWithConflictCheck(
  classId: string,
  subjectId: string,
  updates: {
    studentId: string;
    studentName?: string;
    scores: Record<string, number | null>;
    baselineScores: Record<string, number | null>;
    expectedUpdatedAtMs: number;
    exists: boolean;
    remedialMeta?: Record<string, StudentGradeSpecialEntry>;
  }[],
  options: {
    forceOverwrite?: boolean;
    skipAudit?: boolean;
  } = {},
): Promise<SaveGradesWithConflictResult> {
  if (updates.length === 0) return { status: 'saved' };

  const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (!isBrowserOnline) {
    await saveStudentGradesBatch(classId, subjectId, updates, options.skipAudit);
    return { status: 'queued_offline' };
  }

  const uid = requireUid();
  const path = `classes/${classId}/subjects/${subjectId}/studentGrades`;
  const cacheKey = `studentGrades:${classId}:${subjectId}`;
  const metaCacheKey = `studentGradesMeta:${classId}:${subjectId}`;

  const prepared = updates.map((item) => {
    const cleanScores: Record<string, number | null> = {};
    Object.entries(item.scores).forEach(([k, v]) => {
      if (typeof v === 'number' && !Number.isNaN(v)) {
        cleanScores[k] = Math.min(100, Math.max(0, v));
      }
    });
    const cleanMeta =
      item.remedialMeta !== undefined ? sanitizeSpecialMetaMap(item.remedialMeta) : undefined;
    return {
      ...item,
      cleanScores,
      cleanMeta,
    };
  });

  try {
    const conflicts: GradeConflictItem[] = [];
    const batchItems: DataChangeBatchItem[] = [];

    const txResult = await runTransaction(db, async (tx) => {
      const serverSnaps = await Promise.all(
        prepared.map(async (item) => {
          const ref = doc(
            db,
            'classes',
            classId,
            'subjects',
            subjectId,
            'studentGrades',
            item.studentId,
          );
          const snap = await tx.get(ref);
          return { item, ref, snap };
        }),
      );

      trackFirestoreRead('Penilaian', 'transactionCheckGrades', serverSnaps.length, path);

      if (!options.forceOverwrite) {
        for (const { item, snap } of serverSnaps) {
          if (!snap.exists()) continue;
          const data = snap.data() as StudentGradeRecord;
          const serverUpdatedAtMs = resolveDocTimestampMs(data.updatedAt);
          const serverUpdatedBy = typeof data.updatedBy === 'string' ? data.updatedBy : '';
          const serverScores = (data.scores || {}) as Record<string, number | null>;

          const serverIsNewer =
            serverUpdatedAtMs > 0 &&
            (item.expectedUpdatedAtMs === 0 ||
              serverUpdatedAtMs > item.expectedUpdatedAtMs + 1000);

          if (serverIsNewer && !areNumberMapsEqual(serverScores, item.baselineScores)) {
            conflicts.push({
              studentId: item.studentId,
              studentName: item.studentName,
              serverScores,
              serverUpdatedAtMs,
              serverUpdatedBy,
              localScores: item.cleanScores,
              baselineScores: item.baselineScores,
            });
          }
        }
      }

      if (conflicts.length > 0) {
        return { conflicted: true as const };
      }

      for (const { item, ref, snap } of serverSnaps) {
        const beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
        if (snap.exists()) {
          const updatePayload: Record<string, unknown> = {
            scores: item.cleanScores,
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          };
          if (item.cleanMeta !== undefined) {
            updatePayload.remedialMeta = item.cleanMeta;
          }
          tx.update(ref, updatePayload);
        } else {
          const createPayload: Record<string, unknown> = {
            studentId: item.studentId,
            scores: item.cleanScores,
            updatedBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (item.cleanMeta !== undefined) {
            createPayload.remedialMeta = item.cleanMeta;
          }
          tx.set(ref, createPayload);
        }

        if (!options.skipAudit) {
          batchItems.push({
            collectionPath: path,
            docId: item.studentId,
            beforeData,
            afterData: {
              studentId: item.studentId,
              scores: item.cleanScores,
              ...(item.cleanMeta !== undefined ? { remedialMeta: item.cleanMeta } : {}),
              updatedBy: uid,
            },
          });
        }
      }

      return { conflicted: false as const };
    });

    if (txResult.conflicted) {
      return { status: 'conflict', conflicts };
    }

    trackFirestoreWrite('Penilaian', 'transactionSaveGrades', prepared.length, path);

    patchCachedValue<Record<string, Record<string, number | null>>>(cacheKey, (prev) => {
      const next = { ...prev };
      prepared.forEach((item) => {
        next[item.studentId] = { ...item.cleanScores };
      });
      return next;
    });
    patchCachedValue<StudentGradeMetaMap>(metaCacheKey, (prev) => {
      const next = { ...prev };
      prepared.forEach((item) => {
        if (item.cleanMeta !== undefined) {
          next[item.studentId] = { ...item.cleanMeta };
        }
      });
      return next;
    });

    if (!options.skipAudit && batchItems.length > 0) {
      void recordDataChange({
        action: 'batch',
        entityType: 'studentGrades',
        entityLabel: `Nilai ${batchItems.length} Siswa`,
        summary: `Menyimpan perubahan nilai untuk ${batchItems.length} siswa`,
        targetCollectionPath: path,
        targetDocId: '',
        beforeData: null,
        afterData: null,
        batchItems,
      });
    }

    return { status: 'saved' };
  } catch (err) {
    // If network dropped mid-transaction, fall back cleanly to offline IndexedDB queue
    if (isFirestoreOfflineError(err)) {
      await saveStudentGradesBatch(classId, subjectId, updates, options.skipAudit);
      return { status: 'queued_offline' };
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ==================== ATTENDANCE SESSIONS ====================

export async function listAttendanceSessions(
  classId: string,
  subjectId: string,
  forceRefresh = false,
): Promise<AttendanceSession[]> {
  const path = `classes/${classId}/subjects/${subjectId}/attendanceSessions`;
  return getOrFetchCached({
    key: `attendanceSessions:${classId}:${subjectId}`,
    ttlMs: CACHE_TTL.GRADES_ATTENDANCE,
    feature: 'Daftar Hadir',
    operation: 'listAttendanceSessions',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, 'classes', classId, 'subjects', subjectId, 'attendanceSessions'),
          where('classId', '==', classId),
          where('subjectId', '==', subjectId),
          limit(200),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Daftar Hadir', 'listAttendanceSessions', snap.size, path);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AttendanceSession, 'id'>) }))
          .sort(
            (a, b) =>
              a.date.localeCompare(b.date) || a.meetingNumber - b.meetingNumber,
          );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

function sanitizeAttendanceNotes(
  notes: Record<string, string> | undefined,
  records: Record<string, AttendanceStatus>,
): Record<string, string> {
  if (!notes) return {};
  const clean: Record<string, string> = {};
  let count = 0;
  for (const [stuId, raw] of Object.entries(notes)) {
    if (count >= 200) break;
    if (records[stuId] !== 'I') continue;
    const trimmed = String(raw || '').trim().slice(0, FIELD_LIMITS.attendanceNoteMax);
    if (trimmed) {
      clean[stuId] = trimmed;
      count += 1;
    }
  }
  return clean;
}

export async function saveAttendanceSession(
  classId: string,
  subjectId: string,
  input: {
    id?: string;
    meetingNumber: number;
    date: string;
    dayName: string;
    topic: string;
    records: Record<string, AttendanceStatus>;
    notes?: Record<string, string>;
  },
  skipAudit = false,
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('att');
  const path = `classes/${classId}/subjects/${subjectId}/attendanceSessions/${id}`;
  const ref = doc(db, 'classes', classId, 'subjects', subjectId, 'attendanceSessions', id);

  const sanitizedNotes = sanitizeAttendanceNotes(input.notes, input.records);
  const payload = {
    meetingNumber: input.meetingNumber,
    date: input.date,
    dayName: input.dayName.trim().slice(0, 20),
    topic: input.topic.trim().slice(0, FIELD_LIMITS.topicMax),
    records: input.records,
    notes: sanitizedNotes,
  };

  try {
    const cachedBefore = getCachedArrayItem<AttendanceSession>(
      `attendanceSessions:${classId}:${subjectId}`,
      id,
    );
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (input.id) {
      if (!skipAudit && !beforeData && isBrowserOnline) {
        trackFirestoreRead('Daftar Hadir', 'getAttendanceForAudit', 1, path);
        const snap = await getDoc(ref);
        beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      }
      await safeSaveDoc(() =>
        updateDoc(ref, {
          ...payload,
          updatedAt: serverTimestamp(),
        }),
      );
      trackFirestoreWrite('Daftar Hadir', 'updateAttendanceSession', 1, path);
    } else {
      await safeSaveDoc(() =>
        setDoc(ref, {
          classId,
          subjectId,
          ...payload,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      trackFirestoreWrite('Daftar Hadir', 'createAttendanceSession', 1, path);
    }

    patchCachedValue<AttendanceSession[]>(`attendanceSessions:${classId}:${subjectId}`, (prev) => {
      const existingItem = prev.find((s) => s.id === id);
      const nextItem: AttendanceSession = {
        ...(existingItem || { classId, subjectId, createdBy: uid }),
        id,
        classId,
        subjectId,
        ...payload,
      };
      return [...prev.filter((s) => s.id !== id), nextItem].sort(
        (a, b) => a.date.localeCompare(b.date) || a.meetingNumber - b.meetingNumber,
      );
    });

    if (!skipAudit) {
      void recordDataChange({
        action: input.id ? 'update' : 'create',
        entityType: 'attendanceSession',
        entityLabel: `Pertemuan ${payload.meetingNumber} (${payload.date})`,
        summary: input.id
          ? `Memperbarui sesi kehadiran P${payload.meetingNumber} tanggal ${payload.date}`
          : `Mencatat sesi kehadiran P${payload.meetingNumber} tanggal ${payload.date}`,
        targetCollectionPath: `classes/${classId}/subjects/${subjectId}/attendanceSessions`,
        targetDocId: id,
        beforeData,
        afterData: { classId, subjectId, ...payload },
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteAttendanceSession(
  classId: string,
  subjectId: string,
  sessionId: string,
  skipAudit = false,
): Promise<void> {
  const path = `classes/${classId}/subjects/${subjectId}/attendanceSessions/${sessionId}`;
  const ref = doc(db, 'classes', classId, 'subjects', subjectId, 'attendanceSessions', sessionId);
  try {
    const cachedBefore = getCachedArrayItem<AttendanceSession>(
      `attendanceSessions:${classId}:${subjectId}`,
      sessionId,
    );
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!skipAudit && !beforeData && isBrowserOnline) {
      trackFirestoreRead('Daftar Hadir', 'getAttendanceForDeleteAudit', 1, path);
      const snap = await getDoc(ref);
      beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    }
    await safeSaveDoc(() => deleteDoc(ref), { operation: 'delete' });
    trackFirestoreDelete('Daftar Hadir', 'deleteAttendanceSession', 1, path);
    patchCachedValue<AttendanceSession[]>(`attendanceSessions:${classId}:${subjectId}`, (prev) =>
      prev.filter((s) => s.id !== sessionId),
    );
    if (!skipAudit && beforeData) {
      void recordDataChange({
        action: 'delete',
        entityType: 'attendanceSession',
        entityLabel: `Pertemuan ${String(beforeData.meetingNumber || '')} (${String(beforeData.date || '')})`,
        summary: `Menghapus sesi kehadiran P${String(beforeData.meetingNumber || '')} tanggal ${String(beforeData.date || '')}`,
        targetCollectionPath: `classes/${classId}/subjects/${subjectId}/attendanceSessions`,
        targetDocId: sessionId,
        beforeData,
        afterData: null,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== EXCEL MAPPING PRESETS ====================

function sanitizeMappings(mappings: ExcelTemplateConfig['mappings']): ExcelTemplateConfig['mappings'] {
  return mappings.slice(0, 100).map((m) => {
    const clean: Record<string, unknown> = {};
    Object.entries(m).forEach(([k, v]) => {
      if (v !== undefined) clean[k] = v;
    });
    return clean as unknown as ExcelTemplateConfig['mappings'][number];
  });
}

export async function listExcelPresets(
  classId: string,
  subjectId: string,
  forceRefresh = false,
): Promise<ExcelMappingPreset[]> {
  const path = `classes/${classId}/subjects/${subjectId}/excelPresets`;
  return getOrFetchCached({
    key: `excelPresets:${classId}:${subjectId}`,
    ttlMs: CACHE_TTL.EXCEL_FORMATS,
    feature: 'Ekspor Excel',
    operation: 'listExcelPresets',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, 'classes', classId, 'subjects', subjectId, 'excelPresets'),
          limit(50),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Ekspor Excel', 'listExcelPresets', snap.size, path);
        return snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ExcelMappingPreset, 'id'>),
        }));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function saveExcelPreset(
  classId: string,
  subjectId: string,
  input: Omit<ExcelMappingPreset, 'id' | 'createdBy'> & { id?: string },
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('xls');
  const path = `classes/${classId}/subjects/${subjectId}/excelPresets/${id}`;
  const ref = doc(db, 'classes', classId, 'subjects', subjectId, 'excelPresets', id);
  const cleanMappings = sanitizeMappings(input.mappings);
  const payload = {
    name: input.name.trim().slice(0, FIELD_LIMITS.presetNameMax),
    sheetName: input.sheetName.trim().slice(0, 100),
    mode: input.mode,
    startRow: input.startRow,
    matchByColumn: input.matchByColumn.trim().slice(0, 10),
    mappings: cleanMappings,
  };

  try {
    if (input.id) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Ekspor Excel', 'updateExcelPreset', 1, path);
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Ekspor Excel', 'createExcelPreset', 1, path);
    }
    patchCachedValue<ExcelMappingPreset[]>(`excelPresets:${classId}:${subjectId}`, (prev) => {
      const nextItem: ExcelMappingPreset = { id, ...payload, createdBy: uid };
      return [...prev.filter((p) => p.id !== id), nextItem];
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteExcelPreset(
  classId: string,
  subjectId: string,
  presetId: string,
): Promise<void> {
  const path = `classes/${classId}/subjects/${subjectId}/excelPresets/${presetId}`;
  try {
    await deleteDoc(doc(db, 'classes', classId, 'subjects', subjectId, 'excelPresets', presetId));
    trackFirestoreDelete('Ekspor Excel', 'deleteExcelPreset', 1, path);
    patchCachedValue<ExcelMappingPreset[]>(`excelPresets:${classId}:${subjectId}`, (prev) =>
      prev.filter((p) => p.id !== presetId),
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== ADMIN-MANAGED EXCEL PATOKAN TEMPLATE ====================

export async function getExcelTemplate(
  classId: string,
  subjectId: string,
  forceRefresh = false,
): Promise<ExcelTemplateConfig | null> {
  const path = `classes/${classId}/subjects/${subjectId}/excelTemplates/default`;
  return getOrFetchCached<ExcelTemplateConfig | null>({
    key: `excelTemplate:${classId}:${subjectId}`,
    ttlMs: CACHE_TTL.EXCEL_FORMATS,
    feature: 'Ekspor Excel',
    operation: 'getExcelTemplate',
    forceRefresh,
    estimateDocs: () => 1,
    fetcher: async () => {
      try {
        trackFirestoreRead('Ekspor Excel', 'getExcelTemplate', 1, path);
        const snap = await getDocResilient(
          doc(db, 'classes', classId, 'subjects', subjectId, 'excelTemplates', 'default'),
        );
        if (!snap.exists()) return null;
        return {
          id: snap.id,
          ...(snap.data() as Omit<ExcelTemplateConfig, 'id'>),
        };
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          throw err;
        }
        handleFirestoreError(err, OperationType.GET, path);
      }
    },
    onError: (err) => {
      if (isFirestoreOfflineError(err)) {
        reportNetworkFailure();
        return { handled: true, value: null, cacheable: false };
      }
      return { handled: false };
    },
  });
}

export async function saveExcelTemplate(
  classId: string,
  subjectId: string,
  input: Omit<ExcelTemplateConfig, 'id' | 'createdBy'>,
): Promise<void> {
  const uid = requireUid();
  const path = `classes/${classId}/subjects/${subjectId}/excelTemplates/default`;
  const ref = doc(db, 'classes', classId, 'subjects', subjectId, 'excelTemplates', 'default');
  const cacheKey = `excelTemplate:${classId}:${subjectId}`;

  try {
    const cached = getCachedValue<ExcelTemplateConfig | null>(cacheKey);
    let docExists: boolean;
    let existingCreatedBy = uid;
    if (cached.hit) {
      docExists = cached.value !== null;
      if (cached.value?.createdBy) existingCreatedBy = cached.value.createdBy;
    } else {
      trackFirestoreRead('Ekspor Excel', 'checkExcelTemplateExists', 1, path);
      const existing = await getDoc(ref);
      docExists = existing.exists();
      if (docExists) {
        existingCreatedBy = String((existing.data() as Partial<ExcelTemplateConfig>).createdBy || uid);
      }
    }

    const payload = {
      fileName: input.fileName.trim().slice(0, FIELD_LIMITS.excelFileNameMax),
      fileBase64: input.fileBase64.slice(0, FIELD_LIMITS.excelFileBase64Max),
      sheetName: input.sheetName.trim().slice(0, 100),
      mode: input.mode,
      startRow: input.startRow,
      matchByColumn: input.matchByColumn.trim().slice(0, 10),
      mappings: sanitizeMappings(input.mappings),
      publishedForTeachers: Boolean(input.publishedForTeachers),
    };

    if (docExists) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Ekspor Excel', 'updateExcelTemplate', 1, path);
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Ekspor Excel', 'createExcelTemplate', 1, path);
    }

    setCachedValue<ExcelTemplateConfig>(
      cacheKey,
      { id: 'default', ...payload, createdBy: existingCreatedBy },
      CACHE_TTL.EXCEL_FORMATS,
      1,
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ==================== SCHOOL-WIDE EXCEL PATOKAN FORMATS ====================

export async function listSchoolExcelFormats(
  isAdminUser: boolean,
  forceRefresh = false,
): Promise<SchoolExcelFormat[]> {
  const path = 'schoolExcelFormats';
  const scope = isAdminUser ? 'all' : 'pub';
  return getOrFetchCached({
    key: `schoolExcelFormats:${scope}`,
    ttlMs: CACHE_TTL.EXCEL_FORMATS,
    feature: 'Ekspor Excel',
    operation: 'listSchoolExcelFormats',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = isAdminUser
          ? query(collection(db, 'schoolExcelFormats'), limit(50))
          : query(
              collection(db, 'schoolExcelFormats'),
              where('publishedForTeachers', '==', true),
              limit(50),
            );
        const snap = await getDocs(q);
        trackFirestoreRead('Ekspor Excel', 'listSchoolExcelFormats', snap.size, path);
        return snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SchoolExcelFormat, 'id'>),
          }))
          .sort((a, b) => a.schoolName.localeCompare(b.schoolName, 'id'));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function listPublicSchoolExcelFormats(
  forceRefresh = false,
): Promise<SchoolExcelFormat[]> {
  const path = 'schoolExcelFormats';
  return getOrFetchCached({
    key: 'publicSchoolExcelFormats:pub',
    ttlMs: CACHE_TTL.EXCEL_FORMATS,
    feature: 'Berbagi Laporan',
    operation: 'listPublicSchoolExcelFormats',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, 'schoolExcelFormats'),
          where('publishedForTeachers', '==', true),
          limit(50),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Berbagi Laporan', 'listPublicSchoolExcelFormats', snap.size, path);
        return snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SchoolExcelFormat, 'id'>),
          }))
          .sort((a, b) => a.schoolName.localeCompare(b.schoolName, 'id'));
      } catch {
        return [] as SchoolExcelFormat[];
      }
    },
  });
}

export async function saveSchoolExcelFormat(
  input: Omit<SchoolExcelFormat, 'id' | 'createdBy'> & { id?: string },
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('schxls');
  const path = `schoolExcelFormats/${id}`;
  const ref = doc(db, 'schoolExcelFormats', id);

  try {
    const cachedExisting = input.id
      ? getCachedArrayItem<SchoolExcelFormat>('schoolExcelFormats:', id)
      : null;
    let docExists = Boolean(cachedExisting);
    if (input.id && !cachedExisting) {
      trackFirestoreRead('Ekspor Excel', 'checkSchoolExcelFormatExists', 1, path);
      const existing = await getDoc(ref);
      docExists = existing.exists();
    }

    const isCloudinary =
      input.fileStorageProvider === 'cloudinary' && Boolean(input.fileCloudinaryPublicId?.trim());

    const payload: Record<string, unknown> = {
      schoolName: (input.schoolName.trim() || 'Format Standar Sekolah').slice(
        0,
        FIELD_LIMITS.schoolNameMax,
      ),
      fileName: input.fileName.trim().slice(0, FIELD_LIMITS.excelFileNameMax),
      fileBase64: isCloudinary
        ? ''
        : input.fileBase64.slice(0, FIELD_LIMITS.excelFileBase64Max),
      fileStorageProvider: isCloudinary ? 'cloudinary' : 'firestore',
      templateFileId: (input.templateFileId || '').trim().slice(0, 128),
      fileCloudinaryPublicId: isCloudinary
        ? (input.fileCloudinaryPublicId || '').trim().slice(0, FIELD_LIMITS.cloudinaryPublicIdMax)
        : '',
      fileCloudinaryVersion: isCloudinary ? Math.max(0, Number(input.fileCloudinaryVersion) || 0) : 0,
      fileSizeBytes: Math.max(0, Math.min(10_485_760, Math.floor(Number(input.fileSizeBytes) || 0))),
      sheetName: input.sheetName.trim().slice(0, 100),
      mode: input.mode,
      startRow: input.startRow,
      matchByColumn: input.matchByColumn.trim().slice(0, 10),
      mappings: sanitizeMappings(input.mappings),
      presetId: (input.presetId || '').trim().slice(0, 128),
      presetName: (input.presetName || '').trim().slice(0, FIELD_LIMITS.presetNameMax),
      publishedForTeachers: Boolean(input.publishedForTeachers),
    };

    if (docExists) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Ekspor Excel', 'updateSchoolExcelFormat', 1, path);
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Ekspor Excel', 'createSchoolExcelFormat', 1, path);
    }

    const savedItem: SchoolExcelFormat = {
      id,
      schoolName: String(payload.schoolName),
      fileName: String(payload.fileName),
      fileBase64: String(payload.fileBase64),
      fileStorageProvider: payload.fileStorageProvider as 'cloudinary' | 'firestore',
      templateFileId: String(payload.templateFileId),
      fileCloudinaryPublicId: String(payload.fileCloudinaryPublicId),
      fileCloudinaryVersion: Number(payload.fileCloudinaryVersion) || 0,
      fileSizeBytes: Number(payload.fileSizeBytes) || 0,
      sheetName: String(payload.sheetName),
      mode: payload.mode as 'table' | 'single_cells',
      startRow: Number(payload.startRow),
      matchByColumn: String(payload.matchByColumn),
      mappings: payload.mappings as SchoolExcelFormat['mappings'],
      presetId: String(payload.presetId),
      presetName: String(payload.presetName),
      publishedForTeachers: Boolean(payload.publishedForTeachers),
      createdBy: cachedExisting?.createdBy || uid,
    };
    patchCachedByPrefix<SchoolExcelFormat[]>('schoolExcelFormats:', (prev, key) => {
      const filtered = prev.filter((item) => item.id !== id);
      if (key.endsWith(':pub') && !savedItem.publishedForTeachers) {
        return filtered;
      }
      return [...filtered, savedItem].sort((a, b) => a.schoolName.localeCompare(b.schoolName, 'id'));
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteSchoolExcelFormat(formatId: string): Promise<void> {
  const path = `schoolExcelFormats/${formatId}`;
  try {
    await deleteDoc(doc(db, 'schoolExcelFormats', formatId));
    trackFirestoreDelete('Ekspor Excel', 'deleteSchoolExcelFormat', 1, path);
    patchCachedByPrefix<SchoolExcelFormat[]>('schoolExcelFormats:', (prev) =>
      prev.filter((item) => item.id !== formatId),
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== PUSTAKA FILE EXCEL PATOKAN (CLOUDINARY) ====================

const EXCEL_TEMPLATE_FILES_COLLECTION = 'excelTemplateFiles';

function arrayBufferToBase64Chunked(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function decodeBase64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function hasSchoolExcelFormatFile(fmt?: Partial<SchoolExcelFormat> | null): boolean {
  if (!fmt) return false;
  if (fmt.fileStorageProvider === 'cloudinary' && Boolean(fmt.fileCloudinaryPublicId?.trim())) {
    return true;
  }
  return Boolean(fmt.fileBase64 && fmt.fileBase64.length > 0);
}

export async function loadExcelTemplateFileBuffer(file: ExcelTemplateFile): Promise<ArrayBuffer> {
  const fetched = await fetchExcelTemplateBlob({
    templateFileId: file.id,
    publicId: file.cloudinaryPublicId,
    version: file.cloudinaryVersion,
  });
  return fetched.blob.arrayBuffer();
}

export async function loadSchoolExcelFormatBuffer(
  fmt: SchoolExcelFormat,
  options?: { publicAccess?: boolean },
): Promise<ArrayBuffer> {
  if (fmt.fileStorageProvider === 'cloudinary' && fmt.fileCloudinaryPublicId?.trim()) {
    const fetched = await fetchExcelTemplateBlob({
      formatId: fmt.id || undefined,
      templateFileId: !options?.publicAccess ? fmt.templateFileId || undefined : undefined,
      publicId: fmt.fileCloudinaryPublicId.trim(),
      version: fmt.fileCloudinaryVersion || 0,
      publicAccess: options?.publicAccess,
    });
    return fetched.blob.arrayBuffer();
  }
  if (!fmt.fileBase64) {
    throw new Error('File Excel patokan belum tersedia untuk format ini.');
  }
  return decodeBase64ToArrayBuffer(fmt.fileBase64);
}

export async function listExcelTemplateFiles(forceRefresh = false): Promise<ExcelTemplateFile[]> {
  const path = EXCEL_TEMPLATE_FILES_COLLECTION;
  return getOrFetchCached({
    key: 'excelTemplateFiles:all',
    ttlMs: CACHE_TTL.EXCEL_FORMATS,
    feature: 'Ekspor Excel',
    operation: 'listExcelTemplateFiles',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, EXCEL_TEMPLATE_FILES_COLLECTION),
          where('storageProvider', '==', 'cloudinary'),
          limit(100),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Ekspor Excel', 'listExcelTemplateFiles', snap.size, path);
        return snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ExcelTemplateFile, 'id'>),
          }))
          .sort((a, b) => {
            const ta =
              typeof a.createdAt === 'number'
                ? a.createdAt
                : (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
            const tb =
              typeof b.createdAt === 'number'
                ? b.createdAt
                : (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
            return tb - ta || a.name.localeCompare(b.name, 'id');
          });
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function uploadAndCreateExcelTemplateFile(params: {
  name: string;
  description?: string;
  fileName: string;
  buffer: ArrayBuffer;
  sheetNames: string[];
  defaultSheetName: string;
  uploadedByName: string;
}): Promise<ExcelTemplateFile> {
  const uid = requireUid();
  const cleanFileName = params.fileName.trim().slice(0, FIELD_LIMITS.excelFileNameMax);
  const cleanName = (
    params.name.trim() ||
    cleanFileName.replace(/\.xlsx$/i, '') ||
    'Template Excel Patokan'
  ).slice(0, FIELD_LIMITS.excelTemplateNameMax);
  const cleanDescription = (params.description || '').trim().slice(0, FIELD_LIMITS.excelTemplateDescMax);
  const cleanSheets = (params.sheetNames.length > 0 ? params.sheetNames : ['Sheet1'])
    .map((s) => s.trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, 50);
  const safeSheets = cleanSheets.length > 0 ? cleanSheets : ['Sheet1'];
  const cleanDefaultSheet = (
    safeSheets.includes(params.defaultSheetName) ? params.defaultSheetName : safeSheets[0]
  ).slice(0, 100);
  const cleanUploader = (params.uploadedByName.trim() || 'Admin SIAKAD').slice(
    0,
    FIELD_LIMITS.displayNameMax,
  );

  const dataBase64 = arrayBufferToBase64Chunked(params.buffer);
  const uploadAttempt = await uploadExcelTemplateToCloudinary({
    fileName: cleanFileName,
    dataBase64,
  });

  if (!uploadAttempt.ok) {
    throw new Error(uploadAttempt.error);
  }

  const uploaded = uploadAttempt.result;
  warmExcelTemplateCache({
    publicId: uploaded.publicId,
    version: uploaded.version,
    buffer: params.buffer,
  });

  const id = createClientId('xlstpl');
  const path = `${EXCEL_TEMPLATE_FILES_COLLECTION}/${id}`;
  const ref = doc(db, EXCEL_TEMPLATE_FILES_COLLECTION, id);

  const payload = {
    name: cleanName,
    description: cleanDescription,
    fileName: cleanFileName,
    fileSizeBytes: Math.max(1, uploaded.bytes || params.buffer.byteLength),
    sheetNames: safeSheets,
    defaultSheetName: cleanDefaultSheet,
    storageProvider: 'cloudinary' as const,
    cloudinaryPublicId: uploaded.publicId.slice(0, FIELD_LIMITS.cloudinaryPublicIdMax),
    cloudinaryVersion: Math.max(0, Number(uploaded.version) || 0),
    uploadedByUid: uid,
    uploadedByName: cleanUploader,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, payload);
    trackFirestoreWrite('Ekspor Excel', 'createExcelTemplateFile', 1, path);

    const createdItem: ExcelTemplateFile = {
      id,
      ...payload,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    patchCachedByPrefix<ExcelTemplateFile[]>('excelTemplateFiles:', (prev) => [
      createdItem,
      ...prev.filter((item) => item.id !== id),
    ]);

    return createdItem;
  } catch (err) {
    // Roll back Cloudinary orphan on Firestore metadata failure
    void deleteExcelTemplateFromCloudinary({
      publicId: uploaded.publicId,
      storedBytes: uploaded.bytes,
    });
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

function normalizeEditableXlsxFileName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/]+/g, '-')
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const baseWithoutExt = cleaned.replace(/\.xlsx$/i, '').trim();
  if (!baseWithoutExt) return '';
  const maxBase = Math.max(1, FIELD_LIMITS.excelFileNameMax - 5);
  return `${baseWithoutExt.slice(0, maxBase)}.xlsx`;
}

export async function updateExcelTemplateFileMeta(
  fileId: string,
  input: { name: string; description?: string; fileName?: string },
): Promise<{ name: string; description: string; fileName?: string }> {
  requireUid();
  const path = `${EXCEL_TEMPLATE_FILES_COLLECTION}/${fileId}`;
  const cleanName = input.name.trim().slice(0, FIELD_LIMITS.excelTemplateNameMax);
  if (!cleanName) {
    throw new Error('Nama file patokan tidak boleh kosong.');
  }
  const cleanDescription = (input.description || '').trim().slice(0, FIELD_LIMITS.excelTemplateDescMax);
  let cleanFileName: string | undefined;
  if (input.fileName !== undefined) {
    cleanFileName = normalizeEditableXlsxFileName(input.fileName);
    if (!cleanFileName) {
      throw new Error('Nama file Excel (.xlsx) tidak boleh kosong.');
    }
  }

  try {
    const updatePayload: Record<string, unknown> = {
      name: cleanName,
      description: cleanDescription,
      updatedAt: serverTimestamp(),
    };
    if (cleanFileName !== undefined) {
      updatePayload.fileName = cleanFileName;
    }

    await updateDoc(doc(db, EXCEL_TEMPLATE_FILES_COLLECTION, fileId), updatePayload);
    trackFirestoreWrite('Ekspor Excel', 'updateExcelTemplateFileMeta', 1, path);
    patchCachedByPrefix<ExcelTemplateFile[]>('excelTemplateFiles:', (prev) =>
      prev.map((item) =>
        item.id === fileId
          ? {
              ...item,
              name: cleanName,
              description: cleanDescription,
              ...(cleanFileName !== undefined ? { fileName: cleanFileName } : {}),
              updatedAt: Date.now(),
            }
          : item,
      ),
    );

    // Sync renamed fileName to linked schoolExcelFormats & excelMappingPresets (best-effort)
    if (cleanFileName !== undefined) {
      try {
        const [allFormats, allPresets] = await Promise.all([
          listSchoolExcelFormats(true, false).catch(() => [] as SchoolExcelFormat[]),
          listGlobalExcelMappingPresets(false).catch(() => [] as ExcelMappingPreset[]),
        ]);
        const linkedFormats = allFormats.filter(
          (fmt) => fmt.templateFileId === fileId && fmt.fileName !== cleanFileName,
        );
        const linkedPresets = allPresets.filter(
          (p) => p.templateFileId === fileId && p.templateFileName !== cleanFileName,
        );

        if (linkedFormats.length > 0) {
          await Promise.all(
            linkedFormats.map((fmt) =>
              updateDoc(doc(db, 'schoolExcelFormats', fmt.id), {
                fileName: cleanFileName,
                updatedAt: serverTimestamp(),
              }),
            ),
          );
          trackFirestoreWrite(
            'Ekspor Excel',
            'syncRenamedFileToSchoolFormats',
            linkedFormats.length,
            'schoolExcelFormats',
          );
          patchCachedByPrefix<SchoolExcelFormat[]>('schoolExcelFormats:', (prev) =>
            prev.map((fmt) =>
              fmt.templateFileId === fileId ? { ...fmt, fileName: cleanFileName! } : fmt,
            ),
          );
        }

        if (linkedPresets.length > 0) {
          await Promise.all(
            linkedPresets.map((p) =>
              updateDoc(doc(db, EXCEL_MAPPING_PRESETS_COLLECTION, p.id), {
                templateFileName: cleanFileName,
                updatedAt: serverTimestamp(),
              }),
            ),
          );
          trackFirestoreWrite(
            'Ekspor Excel',
            'syncRenamedFileToPresets',
            linkedPresets.length,
            EXCEL_MAPPING_PRESETS_COLLECTION,
          );
          patchCachedByPrefix<ExcelMappingPreset[]>('excelMappingPresets:', (prev) =>
            prev.map((p) =>
              p.templateFileId === fileId ? { ...p, templateFileName: cleanFileName! } : p,
            ),
          );
        }
      } catch {
        // Non-fatal propagation
      }
    }

    return {
      name: cleanName,
      description: cleanDescription,
      ...(cleanFileName !== undefined ? { fileName: cleanFileName } : {}),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteExcelTemplateFile(file: ExcelTemplateFile): Promise<void> {
  requireUid();
  const path = `${EXCEL_TEMPLATE_FILES_COLLECTION}/${file.id}`;
  try {
    await deleteDoc(doc(db, EXCEL_TEMPLATE_FILES_COLLECTION, file.id));
    trackFirestoreDelete('Ekspor Excel', 'deleteExcelTemplateFile', 1, path);
    patchCachedByPrefix<ExcelTemplateFile[]>('excelTemplateFiles:', (prev) =>
      prev.filter((item) => item.id !== file.id),
    );
    if (file.cloudinaryPublicId) {
      void deleteExcelTemplateFromCloudinary({
        publicId: file.cloudinaryPublicId,
        storedBytes: file.fileSizeBytes,
      });
    }
    // Detach any global presets that pointed to this deleted template file so their mappings stay intact
    try {
      const existingPresets = await listGlobalExcelMappingPresets(false);
      const linkedPresets = existingPresets.filter((p) => p.templateFileId === file.id);
      if (linkedPresets.length > 0) {
        await Promise.all(
          linkedPresets.map((p) =>
            updateDoc(doc(db, EXCEL_MAPPING_PRESETS_COLLECTION, p.id), {
              templateFileId: '',
              templateFileName: '',
              isDefaultForFile: false,
              updatedAt: serverTimestamp(),
            }),
          ),
        );
        trackFirestoreWrite(
          'Ekspor Excel',
          'detachPresetsFromDeletedTemplateFile',
          linkedPresets.length,
          EXCEL_MAPPING_PRESETS_COLLECTION,
        );
        patchCachedByPrefix<ExcelMappingPreset[]>('excelMappingPresets:', (prev) =>
          prev.map((p) =>
            p.templateFileId === file.id
              ? { ...p, templateFileId: '', templateFileName: '', isDefaultForFile: false, updatedAt: Date.now() }
              : p,
          ),
        );
      }
    } catch {
      // Non-fatal cleanup
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== PRESET TARGET SEL TERHUBUNG FILE PATOKAN ====================

const EXCEL_MAPPING_PRESETS_COLLECTION = 'excelMappingPresets';

function sortGlobalExcelPresets(items: ExcelMappingPreset[]): ExcelMappingPreset[] {
  return [...items].sort((a, b) => {
    if (Boolean(a.isDefaultForFile) !== Boolean(b.isDefaultForFile)) {
      return a.isDefaultForFile ? -1 : 1;
    }
    const ta =
      typeof a.updatedAt === 'number'
        ? a.updatedAt
        : (a.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
    const tb =
      typeof b.updatedAt === 'number'
        ? b.updatedAt
        : (b.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
    return tb - ta || a.name.localeCompare(b.name, 'id');
  });
}

export async function listGlobalExcelMappingPresets(
  forceRefresh = false,
): Promise<ExcelMappingPreset[]> {
  const path = EXCEL_MAPPING_PRESETS_COLLECTION;
  return getOrFetchCached({
    key: 'excelMappingPresets:all',
    ttlMs: CACHE_TTL.EXCEL_FORMATS,
    feature: 'Ekspor Excel',
    operation: 'listGlobalExcelMappingPresets',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, EXCEL_MAPPING_PRESETS_COLLECTION),
          where('scope', '==', 'global'),
          limit(100),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Ekspor Excel', 'listGlobalExcelMappingPresets', snap.size, path);
        return sortGlobalExcelPresets(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ExcelMappingPreset, 'id'>),
            scope: 'global' as const,
          })),
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

async function clearOtherDefaultPresetsForFile(
  templateFileId: string,
  keepPresetId: string,
): Promise<void> {
  if (!templateFileId) return;
  try {
    const existing = await listGlobalExcelMappingPresets(false);
    const others = existing.filter(
      (p) => p.id !== keepPresetId && p.templateFileId === templateFileId && p.isDefaultForFile,
    );
    if (others.length === 0) return;
    await Promise.all(
      others.map((p) =>
        updateDoc(doc(db, EXCEL_MAPPING_PRESETS_COLLECTION, p.id), {
          isDefaultForFile: false,
          updatedAt: serverTimestamp(),
        }),
      ),
    );
    trackFirestoreWrite(
      'Ekspor Excel',
      'clearOtherDefaultPresetsForFile',
      others.length,
      EXCEL_MAPPING_PRESETS_COLLECTION,
    );
    patchCachedByPrefix<ExcelMappingPreset[]>('excelMappingPresets:', (prev) =>
      sortGlobalExcelPresets(
        prev.map((p) =>
          p.id !== keepPresetId && p.templateFileId === templateFileId && p.isDefaultForFile
            ? { ...p, isDefaultForFile: false, updatedAt: Date.now() }
            : p,
        ),
      ),
    );
  } catch {
    // Non-fatal demotion
  }
}

export async function saveGlobalExcelMappingPreset(input: {
  id?: string;
  name: string;
  sheetName: string;
  mode: 'table' | 'single_cells';
  startRow: number;
  matchByColumn: string;
  mappings: ExcelColumnMapping[];
  templateFileId?: string;
  templateFileName?: string;
  isDefaultForFile?: boolean;
}): Promise<ExcelMappingPreset> {
  const uid = requireUid();
  const id = input.id || createClientId('xlspst');
  const path = `${EXCEL_MAPPING_PRESETS_COLLECTION}/${id}`;
  const ref = doc(db, EXCEL_MAPPING_PRESETS_COLLECTION, id);

  const cleanName = input.name.trim().slice(0, FIELD_LIMITS.presetNameMax);
  if (!cleanName) {
    throw new Error('Nama preset pengaturan target sel tidak boleh kosong.');
  }

  const cleanTemplateFileId = (input.templateFileId || '').trim().slice(0, 128);
  const cleanTemplateFileName = cleanTemplateFileId
    ? (input.templateFileName || '').trim().slice(0, FIELD_LIMITS.excelFileNameMax)
    : '';
  const cleanIsDefault = Boolean(cleanTemplateFileId && input.isDefaultForFile);
  const cleanMappings = sanitizeMappings(input.mappings);

  const payload = {
    name: cleanName,
    sheetName: (input.sheetName.trim() || 'Sheet1').slice(0, 100),
    mode: input.mode,
    startRow: Math.max(1, Math.min(10000, Math.floor(Number(input.startRow) || 2))),
    matchByColumn: (input.matchByColumn || '').trim().slice(0, 10),
    mappings: cleanMappings,
    templateFileId: cleanTemplateFileId,
    templateFileName: cleanTemplateFileName,
    isDefaultForFile: cleanIsDefault,
    scope: 'global' as const,
  };

  try {
    const cachedExisting = input.id
      ? getCachedArrayItem<ExcelMappingPreset>('excelMappingPresets:', id)
      : null;
    let docExists = Boolean(cachedExisting);
    if (input.id && !cachedExisting) {
      trackFirestoreRead('Ekspor Excel', 'checkGlobalExcelPresetExists', 1, path);
      const snap = await getDoc(ref);
      docExists = snap.exists();
    }

    if (docExists) {
      await updateDoc(ref, {
        name: payload.name,
        sheetName: payload.sheetName,
        mode: payload.mode,
        startRow: payload.startRow,
        matchByColumn: payload.matchByColumn,
        mappings: payload.mappings,
        templateFileId: payload.templateFileId,
        templateFileName: payload.templateFileName,
        isDefaultForFile: payload.isDefaultForFile,
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Ekspor Excel', 'updateGlobalExcelMappingPreset', 1, path);
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Ekspor Excel', 'createGlobalExcelMappingPreset', 1, path);
    }

    if (cleanIsDefault && cleanTemplateFileId) {
      await clearOtherDefaultPresetsForFile(cleanTemplateFileId, id);
    }

    const savedItem: ExcelMappingPreset = {
      id,
      ...payload,
      createdBy: cachedExisting?.createdBy || uid,
      createdAt: cachedExisting?.createdAt || Date.now(),
      updatedAt: Date.now(),
    };

    patchCachedByPrefix<ExcelMappingPreset[]>('excelMappingPresets:', (prev) =>
      sortGlobalExcelPresets([...prev.filter((p) => p.id !== id), savedItem]),
    );

    return savedItem;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function linkGlobalExcelPresetToTemplateFile(
  preset: ExcelMappingPreset,
  templateFile: Pick<ExcelTemplateFile, 'id' | 'name' | 'fileName'> | null,
  setAsDefault = false,
): Promise<ExcelMappingPreset> {
  requireUid();
  const path = `${EXCEL_MAPPING_PRESETS_COLLECTION}/${preset.id}`;
  const cleanTemplateFileId = templateFile ? templateFile.id.trim().slice(0, 128) : '';
  const cleanTemplateFileName = templateFile
    ? (templateFile.fileName || templateFile.name || '').trim().slice(0, FIELD_LIMITS.excelFileNameMax)
    : '';
  const cleanIsDefault = Boolean(cleanTemplateFileId && setAsDefault);

  try {
    await updateDoc(doc(db, EXCEL_MAPPING_PRESETS_COLLECTION, preset.id), {
      templateFileId: cleanTemplateFileId,
      templateFileName: cleanTemplateFileName,
      isDefaultForFile: cleanIsDefault,
      updatedAt: serverTimestamp(),
    });
    trackFirestoreWrite('Ekspor Excel', 'linkGlobalExcelPresetToTemplateFile', 1, path);

    if (cleanIsDefault && cleanTemplateFileId) {
      await clearOtherDefaultPresetsForFile(cleanTemplateFileId, preset.id);
    }

    const updatedItem: ExcelMappingPreset = {
      ...preset,
      templateFileId: cleanTemplateFileId,
      templateFileName: cleanTemplateFileName,
      isDefaultForFile: cleanIsDefault,
      scope: 'global',
      updatedAt: Date.now(),
    };

    patchCachedByPrefix<ExcelMappingPreset[]>('excelMappingPresets:', (prev) =>
      sortGlobalExcelPresets([...prev.filter((p) => p.id !== preset.id), updatedItem]),
    );

    return updatedItem;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteGlobalExcelMappingPreset(presetId: string): Promise<void> {
  requireUid();
  const path = `${EXCEL_MAPPING_PRESETS_COLLECTION}/${presetId}`;
  try {
    await deleteDoc(doc(db, EXCEL_MAPPING_PRESETS_COLLECTION, presetId));
    trackFirestoreDelete('Ekspor Excel', 'deleteGlobalExcelMappingPreset', 1, path);
    patchCachedByPrefix<ExcelMappingPreset[]>('excelMappingPresets:', (prev) =>
      prev.filter((item) => item.id !== presetId),
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== FORMAT NILAI RAPOR RESMI SEKOLAH (ADMIN ONLY WRITE) ====================

const VALID_SUB_HEADER_MODES = new Set([
  'none',
  'manual',
  'chapter_title',
  'chapter_objective',
  'activity_objective',
  'assessment_category',
  'activity_title',
  'activity_date',
  'custom_template',
]);

function sanitizeReportCardColumnRecursive(
  col: SchoolReportCardFormat['columns'][number],
  depth = 0,
): SchoolReportCardFormat['columns'][number] {
  const cleanWeights: Record<string, number> = {};
  if (col.formulaWeights && typeof col.formulaWeights === 'object') {
    Object.entries(col.formulaWeights).forEach(([k, v]) => {
      const num = Number(v);
      if (k.trim() && Number.isFinite(num) && num >= 0 && num <= 1000) {
        cleanWeights[k.trim().slice(0, 60)] = num;
      }
    });
  }
  const kind: 'leaf' | 'group' = col.kind === 'group' && depth < 6 ? 'group' : 'leaf';
  const subColumns =
    kind === 'group' && Array.isArray(col.subColumns)
      ? col.subColumns.slice(0, 30).map((sub) => sanitizeReportCardColumnRecursive(sub, depth + 1))
      : [];

  return {
    id: String(col.id || createClientId('col')).trim().slice(0, 60),
    label: String(col.label || 'Kolom').trim().slice(0, 100),
    kind,
    sourceType: col.sourceType || 'manual_text',
    autoExpand: col.autoExpand || 'none',
    chapterIndex:
      typeof col.chapterIndex === 'number' && Number.isFinite(col.chapterIndex)
        ? Math.max(1, Math.min(30, Math.round(col.chapterIndex)))
        : 1,
    manualValue: String(col.manualValue ?? '').slice(0, 140),
    manualPrefix: String(col.manualPrefix ?? 'Kolom').slice(0, 40),
    manualCount:
      typeof col.manualCount === 'number' && Number.isFinite(col.manualCount)
        ? Math.max(1, Math.min(20, Math.round(col.manualCount)))
        : 3,
    labelTemplate: String(col.labelTemplate ?? '').slice(0, 80),
    subLabelTemplate: String(col.subLabelTemplate ?? '').slice(0, 80),
    subHeaderMode:
      col.subHeaderMode && VALID_SUB_HEADER_MODES.has(col.subHeaderMode)
        ? col.subHeaderMode
        : ('none' as const),
    subHeaderText: String(col.subHeaderText ?? '').slice(0, 260),
    formulaTargets: Array.isArray(col.formulaTargets)
      ? col.formulaTargets
          .map((t) => String(t).trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 40)
      : [],
    formulaWeights: cleanWeights,
    formulaExpression: String(col.formulaExpression ?? '').slice(0, 300),
    align:
      col.align === 'left'
        ? ('left' as const)
        : col.align === 'right'
          ? ('right' as const)
          : ('center' as const),
    widthPx:
      typeof col.widthPx === 'number' && Number.isFinite(col.widthPx)
        ? Math.max(44, Math.min(380, Math.round(col.widthPx)))
        : 92,
    highlight:
      col.highlight === 'primary'
        ? ('primary' as const)
        : col.highlight === 'subtle'
          ? ('subtle' as const)
          : ('none' as const),
    headerColor: 'default' as const,
    decimalPlaces:
      col.decimalPlaces === 0 || col.decimalPlaces === 1 || col.decimalPlaces === 2
        ? col.decimalPlaces
        : null,
    suffix: String(col.suffix ?? '').slice(0, 16),
    emptyDisplay: String(col.emptyDisplay ?? '').slice(0, 16),
    fontBold: Boolean(col.fontBold),
    textWrap: Boolean(col.textWrap),
    subColumns,
  };
}

function sanitizeReportCardTableOptions(
  opts?: SchoolReportCardFormat['tableOptions'],
): NonNullable<SchoolReportCardFormat['tableOptions']> {
  const pred = opts?.predicateRules;
  return {
    stickyLeftCount:
      typeof opts?.stickyLeftCount === 'number' && Number.isFinite(opts.stickyLeftCount)
        ? Math.max(0, Math.min(6, Math.round(opts.stickyLeftCount)))
        : 2,
    emptyCellText:
      opts?.emptyCellText !== undefined ? String(opts.emptyCellText).slice(0, 12) : '—',
    density:
      opts?.density === 'compact' || opts?.density === 'comfortable'
        ? opts.density
        : ('normal' as const),
    zebraStriping: opts?.zebraStriping !== false,
    showStatsPanel: opts?.showStatsPanel !== false,
    showPredicateDistribution: opts?.showPredicateDistribution !== false,
    headerUppercase: Boolean(opts?.headerUppercase),
    borderStyle: opts?.borderStyle === 'horizontal' ? ('horizontal' as const) : ('grid' as const),
    predicateRules: {
      mode: pred?.mode === 'custom' ? ('custom' as const) : ('auto_kkm' as const),
      minA:
        typeof pred?.minA === 'number' && Number.isFinite(pred.minA)
          ? Math.max(0, Math.min(100, pred.minA))
          : 90,
      minB:
        typeof pred?.minB === 'number' && Number.isFinite(pred.minB)
          ? Math.max(0, Math.min(100, pred.minB))
          : 80,
      minC:
        typeof pred?.minC === 'number' && Number.isFinite(pred.minC)
          ? Math.max(0, Math.min(100, pred.minC))
          : 75,
      labelA: String(pred?.labelA ?? 'A').trim().slice(0, 16) || 'A',
      labelB: String(pred?.labelB ?? 'B').trim().slice(0, 16) || 'B',
      labelC: String(pred?.labelC ?? 'C').trim().slice(0, 16) || 'C',
      labelD: String(pred?.labelD ?? 'D').trim().slice(0, 16) || 'D',
    },
  };
}

export async function listSchoolReportCardFormats(
  isAdminUser: boolean,
  forceRefresh = false,
): Promise<SchoolReportCardFormat[]> {
  const path = 'schoolReportCardFormats';
  const scope = isAdminUser ? 'all' : 'pub';
  return getOrFetchCached({
    key: `schoolReportCardFormats:${scope}`,
    ttlMs: CACHE_TTL.MASTER_CATALOG,
    feature: 'Nilai Rapor',
    operation: 'listSchoolReportCardFormats',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = isAdminUser
          ? query(collection(db, path), limit(50))
          : query(collection(db, path), where('publishedForTeachers', '==', true), limit(50));
        const snap = await getDocs(q);
        trackFirestoreRead('Nilai Rapor', 'listSchoolReportCardFormats', snap.size, path);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolReportCardFormat, 'id'>) }))
          .sort((a, b) => a.name.localeCompare(b.name, 'id'));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function listPublicSchoolReportCardFormats(
  forceRefresh = false,
): Promise<SchoolReportCardFormat[]> {
  const path = 'schoolReportCardFormats';
  return getOrFetchCached({
    key: 'publicSchoolReportCardFormats:pub',
    ttlMs: CACHE_TTL.MASTER_CATALOG,
    feature: 'Berbagi Laporan',
    operation: 'listPublicSchoolReportCardFormats',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, path),
          where('publishedForTeachers', '==', true),
          limit(50),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Berbagi Laporan', 'listPublicSchoolReportCardFormats', snap.size, path);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolReportCardFormat, 'id'>) }))
          .sort((a, b) => a.name.localeCompare(b.name, 'id'));
      } catch {
        return [] as SchoolReportCardFormat[];
      }
    },
  });
}

export async function saveSchoolReportCardFormat(input: {
  id?: string;
  name: string;
  schoolName: string;
  description: string;
  direction: SchoolReportCardFormat['direction'];
  roundingMode: SchoolReportCardFormat['roundingMode'];
  kkmOverride: number | null;
  primaryScoreColumnKey: string;
  publishedForTeachers: boolean;
  columns: SchoolReportCardFormat['columns'];
  footerRows: SchoolReportCardFormat['footerRows'];
  tableOptions?: SchoolReportCardFormat['tableOptions'];
}): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('rcfmt');
  const path = `schoolReportCardFormats/${id}`;
  const ref = doc(db, 'schoolReportCardFormats', id);

  const sanitizedKkm =
    input.kkmOverride === null || input.kkmOverride === undefined
      ? null
      : Math.max(0, Math.min(100, Number(input.kkmOverride)));

  const payload = {
    name: input.name.trim().slice(0, 140) || 'Format Rapor Sekolah',
    schoolName: input.schoolName.trim().slice(0, 160),
    description: input.description.trim().slice(0, 400),
    direction: input.direction === 'vertical' ? ('vertical' as const) : ('horizontal' as const),
    roundingMode:
      input.roundingMode === '1_decimal' || input.roundingMode === '2_decimal'
        ? input.roundingMode
        : ('integer' as const),
    kkmOverride: Number.isFinite(sanitizedKkm) ? sanitizedKkm : null,
    primaryScoreColumnKey: input.primaryScoreColumnKey.trim().slice(0, 80),
    publishedForTeachers: Boolean(input.publishedForTeachers),
    columns: (input.columns || []).slice(0, 60).map((col) => sanitizeReportCardColumnRecursive(col, 0)),
    footerRows: (input.footerRows || []).slice(0, 15).map((f) => ({
      id: String(f.id || createClientId('rcf')).trim().slice(0, 60),
      label: String(f.label || 'Ringkasan').trim().slice(0, 80),
      aggregation: f.aggregation || 'class_avg',
      manualValue: String(f.manualValue ?? '').slice(0, 80),
    })),
    tableOptions: sanitizeReportCardTableOptions(input.tableOptions),
  };

  try {
    const cachedExisting = getCachedArrayItem<SchoolReportCardFormat>(
      'schoolReportCardFormats:',
      id,
    );
    let docExists = Boolean(cachedExisting);
    if (!cachedExisting && input.id) {
      trackFirestoreRead('Nilai Rapor', 'checkSchoolReportCardFormatExists', 1, path);
      docExists = (await getDoc(ref)).exists();
    }

    if (docExists) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Nilai Rapor', 'updateSchoolReportCardFormat', 1, path);
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Nilai Rapor', 'createSchoolReportCardFormat', 1, path);
    }

    const savedItem: SchoolReportCardFormat = {
      id,
      ...payload,
      createdBy: cachedExisting?.createdBy || uid,
    };
    patchCachedByPrefix<SchoolReportCardFormat[]>('schoolReportCardFormats:', (prev, key) => {
      const filtered = prev.filter((item) => item.id !== id);
      if (key.endsWith(':pub') && !savedItem.publishedForTeachers) {
        return filtered;
      }
      return [...filtered, savedItem].sort((a, b) => a.name.localeCompare(b.name, 'id'));
    });
    patchCachedByPrefix<SchoolReportCardFormat[]>('publicSchoolReportCardFormats:', (prev) => {
      const filtered = prev.filter((item) => item.id !== id);
      if (!savedItem.publishedForTeachers) return filtered;
      return [...filtered, savedItem].sort((a, b) => a.name.localeCompare(b.name, 'id'));
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteSchoolReportCardFormat(formatId: string): Promise<void> {
  const path = `schoolReportCardFormats/${formatId}`;
  try {
    await deleteDoc(doc(db, 'schoolReportCardFormats', formatId));
    trackFirestoreDelete('Nilai Rapor', 'deleteSchoolReportCardFormat', 1, path);
    patchCachedByPrefix<SchoolReportCardFormat[]>('schoolReportCardFormats:', (prev) =>
      prev.filter((item) => item.id !== formatId),
    );
    patchCachedByPrefix<SchoolReportCardFormat[]>('publicSchoolReportCardFormats:', (prev) =>
      prev.filter((item) => item.id !== formatId),
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== ADMIN MASTER DATA (JURUSAN, MAPEL, KELAS, SISWA) ====================

export async function listMasterMajors(
  isAdminUser: boolean,
  forceRefresh = false,
): Promise<MasterMajor[]> {
  const path = 'masterMajors';
  const scope = isAdminUser ? 'all' : 'act';
  return getOrFetchCached({
    key: `masterMajors:${scope}`,
    ttlMs: CACHE_TTL.MASTER_CATALOG,
    feature: 'Data Induk',
    operation: 'listMasterMajors',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = isAdminUser
          ? query(collection(db, path), limit(100))
          : query(collection(db, path), where('active', '==', true), limit(100));
        const snap = await getDocs(q);
        trackFirestoreRead('Data Induk', 'listMasterMajors', snap.size, path);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<MasterMajor, 'id'>) }))
          .sort((a, b) => a.name.localeCompare(b.name, 'id'));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function saveMasterMajor(
  input: {
    id?: string;
    name: string;
    code: string;
    active?: boolean;
  },
  skipAudit = false,
): Promise<string> {
  const uid = requireUid();
  const id =
    input.id ||
    buildDeterministicDocId('maj', [input.code || input.name, input.name], input.code || input.name);
  const path = `masterMajors/${id}`;
  const ref = doc(db, 'masterMajors', id);

  const payload = {
    name: input.name.trim().slice(0, FIELD_LIMITS.majorNameMax),
    code: input.code.trim().toUpperCase().slice(0, FIELD_LIMITS.majorCodeMax),
    active: input.active ?? true,
  };

  try {
    const cachedExisting = getCachedArrayItem<MasterMajor>('masterMajors:', id);
    let beforeData: Record<string, unknown> | null = cachedExisting
      ? ({ ...cachedExisting } as Record<string, unknown>)
      : null;
    let docExists = Boolean(cachedExisting);
    if (!cachedExisting) {
      trackFirestoreRead('Data Induk', 'checkMasterMajorExists', 1, path);
      const snap = await getDoc(ref);
      docExists = snap.exists();
      if (docExists) {
        beforeData = snap.data() as Record<string, unknown>;
      }
    }

    if (docExists) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
      trackFirestoreWrite('Data Induk', 'updateMasterMajor', 1, path);
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Data Induk', 'createMasterMajor', 1, path);
    }

    const savedItem: MasterMajor = {
      id,
      ...payload,
      createdBy: cachedExisting?.createdBy || uid,
    };
    patchCachedByPrefix<MasterMajor[]>('masterMajors:', (prev, key) => {
      const filtered = prev.filter((item) => item.id !== id);
      if (key.endsWith(':act') && savedItem.active === false) return filtered;
      return [...filtered, savedItem].sort((a, b) => a.name.localeCompare(b.name, 'id'));
    });

    if (!skipAudit) {
      await recordDataChange({
        action: input.id ? 'update' : 'create',
        entityType: 'masterMajor',
        entityLabel: `Jurusan ${payload.code || payload.name}`,
        summary: input.id
          ? `Memperbarui jurusan induk ${payload.name} (${payload.code})`
          : `Menambahkan jurusan induk ${payload.name} (${payload.code})`,
        targetCollectionPath: 'masterMajors',
        targetDocId: id,
        beforeData,
        afterData: payload,
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteMasterMajor(majorId: string, skipAudit = false): Promise<void> {
  const path = `masterMajors/${majorId}`;
  const ref = doc(db, 'masterMajors', majorId);
  try {
    const cachedBefore = getCachedArrayItem<MasterMajor>('masterMajors:', majorId);
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    if (!skipAudit && !beforeData) {
      trackFirestoreRead('Data Induk', 'getMasterMajorForDelete', 1, path);
      const snap = await getDoc(ref);
      beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    }
    await deleteDoc(ref);
    trackFirestoreDelete('Data Induk', 'deleteMasterMajor', 1, path);
    patchCachedByPrefix<MasterMajor[]>('masterMajors:', (prev) =>
      prev.filter((item) => item.id !== majorId),
    );
    if (!skipAudit && beforeData) {
      await recordDataChange({
        action: 'delete',
        entityType: 'masterMajor',
        entityLabel: `Jurusan ${String(beforeData.name || majorId)}`,
        summary: `Menghapus jurusan induk ${String(beforeData.name || majorId)}`,
        targetCollectionPath: 'masterMajors',
        targetDocId: majorId,
        beforeData,
        afterData: null,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listMasterSubjects(
  isAdminUser: boolean,
  forceRefresh = false,
): Promise<MasterSubject[]> {
  const path = 'masterSubjects';
  const scope = isAdminUser ? 'all' : 'act';
  return getOrFetchCached({
    key: `masterSubjects:${scope}`,
    ttlMs: CACHE_TTL.MASTER_CATALOG,
    feature: 'Data Induk',
    operation: 'listMasterSubjects',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = isAdminUser
          ? query(collection(db, path), limit(200))
          : query(collection(db, path), where('active', '==', true), limit(200));
        const snap = await getDocs(q);
        trackFirestoreRead('Data Induk', 'listMasterSubjects', snap.size, path);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<MasterSubject, 'id'>) }))
          .sort((a, b) => a.name.localeCompare(b.name, 'id'));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function saveMasterSubject(
  input: {
    id?: string;
    name: string;
    isVocationalB5: boolean;
    defaultKkm: number;
    active?: boolean;
  },
  skipAudit = false,
): Promise<string> {
  const uid = requireUid();
  const id = input.id || buildDeterministicDocId('msub', [input.name], input.name);
  const path = `masterSubjects/${id}`;
  const ref = doc(db, 'masterSubjects', id);

  const payload = {
    name: input.name.trim().slice(0, FIELD_LIMITS.subjectNameMax),
    isVocationalB5: Boolean(input.isVocationalB5),
    defaultKkm: Math.min(100, Math.max(0, Number(input.defaultKkm) || 75)),
    active: input.active ?? true,
  };

  try {
    const cachedExisting = getCachedArrayItem<MasterSubject>('masterSubjects:', id);
    let beforeData: Record<string, unknown> | null = cachedExisting
      ? ({ ...cachedExisting } as Record<string, unknown>)
      : null;
    let docExists = Boolean(cachedExisting);
    if (!cachedExisting) {
      trackFirestoreRead('Data Induk', 'checkMasterSubjectExists', 1, path);
      const snap = await getDoc(ref);
      docExists = snap.exists();
      if (docExists) {
        beforeData = snap.data() as Record<string, unknown>;
      }
    }

    if (docExists) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
      trackFirestoreWrite('Data Induk', 'updateMasterSubject', 1, path);
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Data Induk', 'createMasterSubject', 1, path);
    }

    const savedItem: MasterSubject = {
      id,
      ...payload,
      createdBy: cachedExisting?.createdBy || uid,
    };
    patchCachedByPrefix<MasterSubject[]>('masterSubjects:', (prev, key) => {
      const filtered = prev.filter((item) => item.id !== id);
      if (key.endsWith(':act') && savedItem.active === false) return filtered;
      return [...filtered, savedItem].sort((a, b) => a.name.localeCompare(b.name, 'id'));
    });

    if (!skipAudit) {
      await recordDataChange({
        action: input.id ? 'update' : 'create',
        entityType: 'masterSubject',
        entityLabel: `Mapel Induk ${payload.name}`,
        summary: input.id
          ? `Memperbarui mapel induk ${payload.name} (KKM ${payload.defaultKkm})`
          : `Menambahkan mapel induk ${payload.name} (KKM ${payload.defaultKkm})`,
        targetCollectionPath: 'masterSubjects',
        targetDocId: id,
        beforeData,
        afterData: payload,
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteMasterSubject(subjectId: string, skipAudit = false): Promise<void> {
  const path = `masterSubjects/${subjectId}`;
  const ref = doc(db, 'masterSubjects', subjectId);
  try {
    const cachedBefore = getCachedArrayItem<MasterSubject>('masterSubjects:', subjectId);
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    if (!skipAudit && !beforeData) {
      trackFirestoreRead('Data Induk', 'getMasterSubjectForDelete', 1, path);
      const snap = await getDoc(ref);
      beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    }
    await deleteDoc(ref);
    trackFirestoreDelete('Data Induk', 'deleteMasterSubject', 1, path);
    patchCachedByPrefix<MasterSubject[]>('masterSubjects:', (prev) =>
      prev.filter((item) => item.id !== subjectId),
    );
    if (!skipAudit && beforeData) {
      await recordDataChange({
        action: 'delete',
        entityType: 'masterSubject',
        entityLabel: `Mapel Induk ${String(beforeData.name || subjectId)}`,
        summary: `Menghapus mapel induk ${String(beforeData.name || subjectId)}`,
        targetCollectionPath: 'masterSubjects',
        targetDocId: subjectId,
        beforeData,
        afterData: null,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

const MASTER_GRADE_ORDER: Record<GradeLevel, number> = { X: 0, XI: 1, XII: 2, Lainnya: 3 };

function sortMasterClassesList(list: MasterClass[]): MasterClass[] {
  return [...list].sort(
    (a, b) =>
      (MASTER_GRADE_ORDER[a.gradeLevel] ?? 3) - (MASTER_GRADE_ORDER[b.gradeLevel] ?? 3) ||
      a.name.localeCompare(b.name, 'id'),
  );
}

export async function listMasterClasses(
  isAdminUser: boolean,
  forceRefresh = false,
): Promise<MasterClass[]> {
  const path = 'masterClasses';
  const scope = isAdminUser ? 'all' : 'act';
  return getOrFetchCached({
    key: `masterClasses:${scope}`,
    ttlMs: CACHE_TTL.MASTER_CATALOG,
    feature: 'Data Induk',
    operation: 'listMasterClasses',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = isAdminUser
          ? query(collection(db, path), limit(200))
          : query(collection(db, path), where('active', '==', true), limit(200));
        const snap = await getDocs(q);
        trackFirestoreRead('Data Induk', 'listMasterClasses', snap.size, path);
        return sortMasterClassesList(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MasterClass, 'id'>) })),
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function saveMasterClass(
  input: {
    id?: string;
    name: string;
    gradeLevel: GradeLevel;
    majorId: string;
    majorName: string;
    homeroomTeacher: string;
    active?: boolean;
  },
  skipAudit = false,
): Promise<string> {
  const uid = requireUid();
  const id =
    input.id ||
    buildDeterministicDocId(
      'mcls',
      [input.gradeLevel, input.majorId || input.majorName || 'umum', input.name],
      input.name,
    );
  const path = `masterClasses/${id}`;
  const ref = doc(db, 'masterClasses', id);

  const payload = {
    name: input.name.trim().slice(0, FIELD_LIMITS.classNameMax),
    gradeLevel: input.gradeLevel,
    majorId: (input.majorId || '').trim().slice(0, 128),
    majorName: (input.majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
    homeroomTeacher: input.homeroomTeacher.trim().slice(0, FIELD_LIMITS.displayNameMax),
    active: input.active ?? true,
  };

  try {
    const cachedExisting = getCachedArrayItem<MasterClass>('masterClasses:', id);
    let beforeData: Record<string, unknown> | null = cachedExisting
      ? ({ ...cachedExisting } as Record<string, unknown>)
      : null;
    let docExists = Boolean(cachedExisting);
    if (!cachedExisting) {
      trackFirestoreRead('Data Induk', 'checkMasterClassExists', 1, path);
      const snap = await getDoc(ref);
      docExists = snap.exists();
      if (docExists) {
        beforeData = snap.data() as Record<string, unknown>;
      }
    }

    if (docExists) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
      trackFirestoreWrite('Data Induk', 'updateMasterClass', 1, path);
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Data Induk', 'createMasterClass', 1, path);
    }

    const savedItem: MasterClass = {
      id,
      ...payload,
      createdBy: cachedExisting?.createdBy || uid,
    };
    patchCachedByPrefix<MasterClass[]>('masterClasses:', (prev, key) => {
      const filtered = prev.filter((item) => item.id !== id);
      if (key.endsWith(':act') && savedItem.active === false) return filtered;
      return sortMasterClassesList([...filtered, savedItem]);
    });

    if (!skipAudit) {
      await recordDataChange({
        action: input.id ? 'update' : 'create',
        entityType: 'masterClass',
        entityLabel: `Kelas Induk ${payload.name}`,
        summary: input.id
          ? `Memperbarui kelas induk ${payload.name}`
          : `Menambahkan kelas induk ${payload.name}`,
        targetCollectionPath: 'masterClasses',
        targetDocId: id,
        beforeData,
        afterData: payload,
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteMasterClass(classId: string, skipAudit = false): Promise<void> {
  const path = `masterClasses/${classId}`;
  const ref = doc(db, 'masterClasses', classId);
  try {
    const cachedBefore = getCachedArrayItem<MasterClass>('masterClasses:', classId);
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    if (!skipAudit && !beforeData) {
      trackFirestoreRead('Data Induk', 'getMasterClassForDelete', 1, path);
      const snap = await getDoc(ref);
      beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    }
    await deleteDoc(ref);
    trackFirestoreDelete('Data Induk', 'deleteMasterClass', 1, path);
    patchCachedByPrefix<MasterClass[]>('masterClasses:', (prev) =>
      prev.filter((item) => item.id !== classId),
    );
    if (!skipAudit && beforeData) {
      await recordDataChange({
        action: 'delete',
        entityType: 'masterClass',
        entityLabel: `Kelas Induk ${String(beforeData.name || classId)}`,
        summary: `Menghapus kelas induk ${String(beforeData.name || classId)}`,
        targetCollectionPath: 'masterClasses',
        targetDocId: classId,
        beforeData,
        afterData: null,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

function sortMasterStudentsList(list: MasterStudent[]): MasterStudent[] {
  return [...list].sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'id'));
}

export async function listMasterStudents(
  isAdminUser: boolean,
  forceRefresh = false,
): Promise<MasterStudent[]> {
  const path = 'masterStudents';
  const scope = isAdminUser ? 'all' : 'act';
  return getOrFetchCached({
    key: `masterStudents:${scope}`,
    ttlMs: CACHE_TTL.MASTER_CATALOG,
    feature: 'Data Induk',
    operation: 'listMasterStudents',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = isAdminUser
          ? query(collection(db, path), limit(1000))
          : query(collection(db, path), where('active', '==', true), limit(1000));
        const snap = await getDocs(q);
        trackFirestoreRead('Data Induk', 'listMasterStudents', snap.size, path);
        const allList = sortMasterStudentsList(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MasterStudent, 'id'>) })),
        );

        // Warm per-class caches so subsequent selective queries incur 0 reads
        const byClass = new Map<string, MasterStudent[]>();
        allList.forEach((stu) => {
          const mcId = stu.masterClassId || '';
          if (!mcId) return;
          const bucket = byClass.get(mcId) || [];
          bucket.push(stu);
          byClass.set(mcId, bucket);
        });
        byClass.forEach((rows, mcId) => {
          setCachedValue(
            `masterStudentsByClass:${scope}:${mcId}`,
            rows,
            CACHE_TTL.MASTER_CATALOG,
            rows.length,
          );
        });

        return allList;
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

/**
 * Selective masterStudents loader: only fetches students belonging to the
 * requested masterClassIds instead of reading the entire school roster (up to 1,000 docs).
 * Reuses full masterStudents cache or per-class cache whenever warm.
 */
export async function listMasterStudentsByClassIds(
  masterClassIds: string[],
  isAdminUser: boolean,
  forceRefresh = false,
): Promise<MasterStudent[]> {
  const uniqueClassIds = Array.from(new Set(masterClassIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueClassIds.length === 0) return [];

  const scope = isAdminUser ? 'all' : 'act';

  // Fast path 1: Full school masterStudents cache is already warm
  if (!forceRefresh) {
    const fullCache = getCachedValue<MasterStudent[]>(`masterStudents:${scope}`);
    if (fullCache.hit) {
      const targetSet = new Set(uniqueClassIds);
      return fullCache.value.filter((stu) => targetSet.has(stu.masterClassId));
    }
  }

  // Fast path 2: Collect per-class cache hits and identify only uncached class IDs
  const collected: MasterStudent[] = [];
  const missingClassIds: string[] = [];

  for (const mcId of uniqueClassIds) {
    if (!forceRefresh) {
      const perClassHit = getCachedValue<MasterStudent[]>(`masterStudentsByClass:${scope}:${mcId}`);
      if (perClassHit.hit) {
        collected.push(...perClassHit.value);
        continue;
      }
    }
    missingClassIds.push(mcId);
  }

  if (missingClassIds.length === 0) {
    return sortMasterStudentsList(collected);
  }

  const path = 'masterStudents';
  const sortedMissing = [...missingClassIds].sort();
  const batchKey = `masterStudentsBatch:${scope}:${sortedMissing.join(',')}`;

  const fetchedMissing = await getOrFetchCached({
    key: batchKey,
    ttlMs: CACHE_TTL.MASTER_CATALOG,
    feature: 'Data Induk',
    operation: 'listMasterStudentsByClassIds',
    forceRefresh,
    fetcher: async () => {
      try {
        const rows: MasterStudent[] = [];
        // Firestore 'in' operator supports up to 30 values per query
        for (let i = 0; i < sortedMissing.length; i += 30) {
          const chunk = sortedMissing.slice(i, i + 30);
          let snap;
          try {
            const q = isAdminUser
              ? query(collection(db, path), where('masterClassId', 'in', chunk), limit(500))
              : query(
                  collection(db, path),
                  where('masterClassId', 'in', chunk),
                  where('active', '==', true),
                  limit(500),
                );
            snap = await getDocs(q);
          } catch (innerErr) {
            // Fallback without composite index if (masterClassId + active) index isn't provisioned yet
            const code = (innerErr as { code?: string })?.code || '';
            if (!isAdminUser && (code === 'failed-precondition' || String(innerErr).includes('index'))) {
              const fallbackQ = query(
                collection(db, path),
                where('masterClassId', 'in', chunk),
                limit(500),
              );
              snap = await getDocs(fallbackQ);
            } else {
              throw innerErr;
            }
          }
          trackFirestoreRead('Data Induk', 'listMasterStudentsByClassIds', snap.size, path);
          snap.docs.forEach((d) => {
            const item = { id: d.id, ...(d.data() as Omit<MasterStudent, 'id'>) };
            if (isAdminUser || item.active !== false) {
              rows.push(item);
            }
          });
        }

        // Populate per-class caches (including empty classes so they won't re-query!)
        const grouped = new Map<string, MasterStudent[]>();
        sortedMissing.forEach((mcId) => grouped.set(mcId, []));
        rows.forEach((stu) => {
          const list = grouped.get(stu.masterClassId);
          if (list) list.push(stu);
        });
        grouped.forEach((list, mcId) => {
          const sorted = sortMasterStudentsList(list);
          setCachedValue(
            `masterStudentsByClass:${scope}:${mcId}`,
            sorted,
            CACHE_TTL.MASTER_CATALOG,
            Math.max(1, sorted.length),
          );
        });

        return rows;
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });

  // Deduplicate by student id and sort
  const byId = new Map<string, MasterStudent>();
  [...collected, ...fetchedMissing].forEach((stu) => byId.set(stu.id, stu));
  return sortMasterStudentsList(Array.from(byId.values()));
}

export async function saveMasterStudent(
  input: {
    id?: string;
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
    active?: boolean;
  },
  skipAudit = false,
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('mstu');
  const path = `masterStudents/${id}`;
  const ref = doc(db, 'masterStudents', id);

  const payload = {
    masterClassId: input.masterClassId.trim().slice(0, 128),
    gradeLevel: input.gradeLevel,
    majorId: (input.majorId || '').trim().slice(0, 128),
    majorName: (input.majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
    nextMajorId: (input.nextMajorId || '').trim().slice(0, 128),
    nextMajorName: (input.nextMajorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
    nis: input.nis.trim().slice(0, FIELD_LIMITS.nisMax),
    name: input.name.trim().slice(0, FIELD_LIMITS.studentNameMax),
    gender: input.gender,
    orderIndex: input.orderIndex,
    active: input.active ?? true,
  };

  try {
    const cachedBefore = input.id
      ? getCachedArrayItem<MasterStudent>('masterStudents:', id) ||
        getCachedArrayItem<MasterStudent>('masterStudentsByClass:', id)
      : null;
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    if (input.id) {
      if (!skipAudit && !beforeData) {
        trackFirestoreRead('Data Induk', 'getMasterStudentForAudit', 1, path);
        const snap = await getDoc(ref);
        beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      }
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
      trackFirestoreWrite('Data Induk', 'updateMasterStudent', 1, path);
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Data Induk', 'createMasterStudent', 1, path);
    }

    const savedItem: MasterStudent = {
      id,
      ...payload,
      createdBy: cachedBefore?.createdBy || uid,
    };
    patchCachedByPrefix<MasterStudent[]>('masterStudents:', (prev, key) => {
      const filtered = prev.filter((item) => item.id !== id);
      if (key.endsWith(':act') && savedItem.active === false) return filtered;
      return sortMasterStudentsList([...filtered, savedItem]);
    });
    patchCachedByPrefix<MasterStudent[]>('masterStudentsByClass:', (prev, key) => {
      const parts = key.split(':');
      const scope = parts[1];
      const keyMcId = parts.slice(2).join(':');
      const filtered = prev.filter((item) => item.id !== id);
      if (keyMcId === savedItem.masterClassId && !(scope === 'act' && savedItem.active === false)) {
        return sortMasterStudentsList([...filtered, savedItem]);
      }
      return filtered;
    });
    invalidateCachePrefix('masterStudentsBatch:');

    if (!skipAudit) {
      await recordDataChange({
        action: input.id ? 'update' : 'create',
        entityType: 'masterStudent',
        entityLabel: `Siswa Induk ${payload.name}`,
        summary: input.id
          ? `Memperbarui siswa induk ${payload.name}`
          : `Menambahkan siswa induk ${payload.name}`,
        targetCollectionPath: 'masterStudents',
        targetDocId: id,
        beforeData,
        afterData: payload,
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function bulkImportMasterStudents(
  input: {
    masterClassId: string;
    gradeLevel: GradeLevel;
    majorId: string;
    majorName: string;
  },
  rows: {
    nis: string;
    name: string;
    gender: 'L' | 'P';
    nextMajorId?: string;
    nextMajorName?: string;
  }[],
  startOrderIndex: number,
  skipAudit = false,
): Promise<void> {
  const uid = requireUid();
  const path = 'masterStudents';
  try {
    const batch = writeBatch(db);
    const batchItems: DataChangeBatchItem[] = [];
    const createdItems: MasterStudent[] = [];
    rows.slice(0, 150).forEach((row, idx) => {
      const id = createClientId('mstu');
      const ref = doc(db, 'masterStudents', id);
      const itemData = {
        masterClassId: input.masterClassId.trim().slice(0, 128),
        gradeLevel: input.gradeLevel,
        majorId: (input.majorId || '').trim().slice(0, 128),
        majorName: (input.majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
        nextMajorId: (row.nextMajorId || '').trim().slice(0, 128),
        nextMajorName: (row.nextMajorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
        nis: row.nis.trim().slice(0, FIELD_LIMITS.nisMax),
        name: row.name.trim().slice(0, FIELD_LIMITS.studentNameMax),
        gender: row.gender,
        orderIndex: startOrderIndex + idx,
        active: true,
      };
      batch.set(ref, {
        ...itemData,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      createdItems.push({ id, ...itemData, createdBy: uid });
      batchItems.push({
        collectionPath: 'masterStudents',
        docId: id,
        beforeData: null,
        afterData: itemData,
      });
    });
    if (createdItems.length === 0) return;
    await batch.commit();
    trackFirestoreWrite('Data Induk', 'bulkImportMasterStudents', createdItems.length, path);

    patchCachedByPrefix<MasterStudent[]>('masterStudents:', (prev) =>
      sortMasterStudentsList([...prev, ...createdItems]),
    );
    patchCachedByPrefix<MasterStudent[]>('masterStudentsByClass:', (prev, key) => {
      const keyMcId = key.split(':').slice(2).join(':');
      if (keyMcId !== input.masterClassId.trim()) return prev;
      return sortMasterStudentsList([...prev, ...createdItems]);
    });
    invalidateCachePrefix('masterStudentsBatch:');

    if (!skipAudit && batchItems.length > 0) {
      await recordDataChange({
        action: 'batch',
        entityType: 'masterStudent',
        entityLabel: `Impor ${batchItems.length} Siswa Induk`,
        summary: `Mengimpor ${batchItems.length} siswa induk ke kelas ${input.majorName || input.gradeLevel}`,
        targetCollectionPath: 'masterStudents',
        targetDocId: '',
        beforeData: null,
        afterData: null,
        batchItems,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteMasterStudent(studentId: string, skipAudit = false): Promise<void> {
  const path = `masterStudents/${studentId}`;
  const ref = doc(db, 'masterStudents', studentId);
  try {
    const cachedBefore =
      getCachedArrayItem<MasterStudent>('masterStudents:', studentId) ||
      getCachedArrayItem<MasterStudent>('masterStudentsByClass:', studentId);
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    if (!skipAudit && !beforeData) {
      trackFirestoreRead('Data Induk', 'getMasterStudentForDelete', 1, path);
      const snap = await getDoc(ref);
      beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    }
    await deleteDoc(ref);
    trackFirestoreDelete('Data Induk', 'deleteMasterStudent', 1, path);

    patchCachedByPrefix<MasterStudent[]>('masterStudents:', (prev) =>
      prev.filter((item) => item.id !== studentId),
    );
    patchCachedByPrefix<MasterStudent[]>('masterStudentsByClass:', (prev) =>
      prev.filter((item) => item.id !== studentId),
    );
    invalidateCachePrefix('masterStudentsBatch:');

    if (!skipAudit && beforeData) {
      await recordDataChange({
        action: 'delete',
        entityType: 'masterStudent',
        entityLabel: `Siswa Induk ${String(beforeData.name || studentId)}`,
        summary: `Menghapus siswa induk ${String(beforeData.name || studentId)}`,
        targetCollectionPath: 'masterStudents',
        targetDocId: studentId,
        beforeData,
        afterData: null,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== ADMIN STUDENT MERGE RULES (PER KELAS & MAPEL) ====================

function sortMasterMergeRulesList(list: MasterStudentMergeRule[]): MasterStudentMergeRule[] {
  return [...list].sort(
    (a, b) =>
      a.targetMasterClassName.localeCompare(b.targetMasterClassName, 'id') ||
      a.masterSubjectName.localeCompare(b.masterSubjectName, 'id'),
  );
}

export async function listMasterMergeRules(
  isAdminUser: boolean,
  forceRefresh = false,
): Promise<MasterStudentMergeRule[]> {
  const path = 'masterStudentMergeRules';
  const scope = isAdminUser ? 'all' : 'act';
  return getOrFetchCached({
    key: `masterMergeRules:${scope}`,
    ttlMs: CACHE_TTL.MASTER_CATALOG,
    feature: 'Data Induk',
    operation: 'listMasterMergeRules',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = isAdminUser
          ? query(collection(db, path), limit(200))
          : query(collection(db, path), where('active', '==', true), limit(200));
        const snap = await getDocs(q);
        trackFirestoreRead('Data Induk', 'listMasterMergeRules', snap.size, path);
        return sortMasterMergeRulesList(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MasterStudentMergeRule, 'id'>) })),
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function saveMasterMergeRule(
  input: {
    id?: string;
    targetMasterClassId: string;
    targetMasterClassName: string;
    masterSubjectId: string;
    masterSubjectName: string;
    sourceMasterClassIds: string[];
    sourceMajorIds: string[];
    applyToSourceClasses: boolean;
    active?: boolean;
  },
  skipAudit = false,
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('mrg');
  const path = `masterStudentMergeRules/${id}`;
  const ref = doc(db, 'masterStudentMergeRules', id);

  const cleanSourceClasses = Array.from(
    new Set(input.sourceMasterClassIds.map((s) => s.trim()).filter(Boolean)),
  ).slice(0, 50);
  const cleanSourceMajors = Array.from(
    new Set(input.sourceMajorIds.map((s) => s.trim()).filter(Boolean)),
  ).slice(0, 50);

  const payload = {
    targetMasterClassId: input.targetMasterClassId.trim().slice(0, 128),
    targetMasterClassName: input.targetMasterClassName.trim().slice(0, FIELD_LIMITS.classNameMax),
    masterSubjectId: input.masterSubjectId.trim().slice(0, 128),
    masterSubjectName: input.masterSubjectName.trim().slice(0, FIELD_LIMITS.subjectNameMax),
    sourceMasterClassIds: cleanSourceClasses,
    sourceMajorIds: cleanSourceMajors,
    applyToSourceClasses: Boolean(input.applyToSourceClasses),
    active: input.active ?? true,
  };

  try {
    const cachedBefore = input.id
      ? getCachedArrayItem<MasterStudentMergeRule>('masterMergeRules:', id)
      : null;
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    if (input.id) {
      if (!skipAudit && !beforeData) {
        trackFirestoreRead('Data Induk', 'getMasterMergeRuleForAudit', 1, path);
        const snap = await getDoc(ref);
        beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      }
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
      trackFirestoreWrite('Data Induk', 'updateMasterMergeRule', 1, path);
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Data Induk', 'createMasterMergeRule', 1, path);
    }

    const savedItem: MasterStudentMergeRule = {
      id,
      ...payload,
      createdBy: cachedBefore?.createdBy || uid,
    };
    patchCachedByPrefix<MasterStudentMergeRule[]>('masterMergeRules:', (prev, key) => {
      const filtered = prev.filter((item) => item.id !== id);
      if (key.endsWith(':act') && savedItem.active === false) return filtered;
      return sortMasterMergeRulesList([...filtered, savedItem]);
    });

    if (!skipAudit) {
      await recordDataChange({
        action: input.id ? 'update' : 'create',
        entityType: 'masterMergeRule',
        entityLabel: `Aturan Gabung ${payload.targetMasterClassName} - ${payload.masterSubjectName}`,
        summary: input.id
          ? `Memperbarui aturan gabung siswa ${payload.targetMasterClassName} (${payload.masterSubjectName})`
          : `Menambahkan aturan gabung siswa ${payload.targetMasterClassName} (${payload.masterSubjectName})`,
        targetCollectionPath: 'masterStudentMergeRules',
        targetDocId: id,
        beforeData,
        afterData: payload,
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteMasterMergeRule(ruleId: string, skipAudit = false): Promise<void> {
  const path = `masterStudentMergeRules/${ruleId}`;
  const ref = doc(db, 'masterStudentMergeRules', ruleId);
  try {
    const cachedBefore = getCachedArrayItem<MasterStudentMergeRule>('masterMergeRules:', ruleId);
    let beforeData: Record<string, unknown> | null = cachedBefore
      ? ({ ...cachedBefore } as Record<string, unknown>)
      : null;
    if (!skipAudit && !beforeData) {
      trackFirestoreRead('Data Induk', 'getMasterMergeRuleForDelete', 1, path);
      const snap = await getDoc(ref);
      beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    }
    await deleteDoc(ref);
    trackFirestoreDelete('Data Induk', 'deleteMasterMergeRule', 1, path);
    patchCachedByPrefix<MasterStudentMergeRule[]>('masterMergeRules:', (prev) =>
      prev.filter((item) => item.id !== ruleId),
    );
    if (!skipAudit && beforeData) {
      await recordDataChange({
        action: 'delete',
        entityType: 'masterMergeRule',
        entityLabel: `Aturan Gabung ${String(beforeData.targetMasterClassName || ruleId)}`,
        summary: `Menghapus aturan gabung siswa ${String(beforeData.targetMasterClassName || ruleId)}`,
        targetCollectionPath: 'masterStudentMergeRules',
        targetDocId: ruleId,
        beforeData,
        afterData: null,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== USER LAST CONTEXT PREFERENCES ====================

function areStringMapsEqual(a: Record<string, string>, b: Record<string, string>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

export async function getUserLastContext(
  userId: string,
  forceRefresh = false,
): Promise<UserLastContext | null> {
  if (!userId) return null;
  const path = `userPreferences/${userId}`;
  return getOrFetchCached({
    key: `userPref:${userId}`,
    ttlMs: CACHE_TTL.USER_PREF,
    feature: 'Preferensi',
    operation: 'getUserLastContext',
    forceRefresh,
    estimateDocs: () => 1,
    fetcher: async () => {
      try {
        trackFirestoreRead('Preferensi', 'getUserLastContext', 1, path);
        const snap = await getDoc(doc(db, 'userPreferences', userId));
        if (!snap.exists()) return null;
        return snap.data() as UserLastContext;
      } catch {
        return null;
      }
    },
  });
}

export async function saveUserLastContext(
  userId: string,
  input: {
    lastClassId: string;
    lastSubjectId: string;
    subjectByClass: Record<string, string>;
    clientUpdatedAt: number;
  },
): Promise<void> {
  if (!userId) return;
  const path = `userPreferences/${userId}`;
  const ref = doc(db, 'userPreferences', userId);
  const cleanMap: Record<string, string> = {};
  Object.entries(input.subjectByClass || {})
    .slice(0, 90)
    .forEach(([k, v]) => {
      if (k && typeof v === 'string' && v) {
        cleanMap[k.slice(0, 128)] = v.slice(0, 128);
      }
    });

  const payload = {
    lastClassId: (input.lastClassId || '').slice(0, 128),
    lastSubjectId: (input.lastSubjectId || '').slice(0, 128),
    subjectByClass: cleanMap,
    clientUpdatedAt: Number(input.clientUpdatedAt) || Date.now(),
  };

  // Skip no-op writes if cached preference already matches the desired context
  const cacheKey = `userPref:${userId}`;
  const cached = getCachedValue<UserLastContext | null>(cacheKey);
  if (
    cached.hit &&
    cached.value &&
    (cached.value.lastClassId || '') === payload.lastClassId &&
    (cached.value.lastSubjectId || '') === payload.lastSubjectId &&
    areStringMapsEqual(cached.value.subjectByClass || {}, payload.subjectByClass)
  ) {
    trackFirestoreSkippedNoOpWrite('Preferensi', 'saveUserLastContext', 1);
    return;
  }

  try {
    let docExists: boolean;
    if (cached.hit) {
      docExists = cached.value !== null;
    } else {
      trackFirestoreRead('Preferensi', 'checkUserPrefExists', 1, path);
      const existing = await getDoc(ref);
      docExists = existing.exists();
    }

    if (docExists) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Preferensi', 'updateUserLastContext', 1, path);
    } else {
      await setDoc(ref, {
        userId,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Preferensi', 'createUserLastContext', 1, path);
    }

    setCachedValue<UserLastContext>(cacheKey, { userId, ...payload }, CACHE_TTL.USER_PREF, 1);
  } catch {
    // Best-effort cloud sync alongside localStorage
  }
}

// ==================== MERGER JURUSAN KELAS X (GURU PENGAMPU SAMA) ====================

export interface GradeXMergeEntry {
  classObj: SchoolClass;
  subject: Subject;
}

export async function mergeGradeXMajorSubjects(params: {
  target: GradeXMergeEntry;
  sources: GradeXMergeEntry[];
  targetClassName: string;
  removeSourceSubjects: boolean;
  isAdminUser: boolean;
  masterClassMap?: Record<string, MasterClass>;
}): Promise<{
  targetClassId: string;
  targetSubjectId: string;
  mergedChapters: number;
  mergedActivities: number;
  mergedGradeRecords: number;
  mergedAttendanceSessions: number;
}> {
  const { target, sources, targetClassName, removeSourceSubjects, isAdminUser, masterClassMap } = params;
  if (sources.length === 0) {
    throw new Error('Pilih minimal 2 kelas jurusan untuk melakukan merger.');
  }

  const allEntries = [target, ...sources];

  // 1. Load chapters, activities, grades, attendance sessions from target and all sources
  const loaded = await Promise.all(
    allEntries.map(async (entry) => {
      const [chapters, activities, grades, sessions] = await Promise.all([
        listChapters(entry.classObj.id, entry.subject.id),
        listActivities(entry.classObj.id, entry.subject.id),
        listStudentGrades(entry.classObj.id, entry.subject.id),
        listAttendanceSessions(entry.classObj.id, entry.subject.id),
      ]);
      return { entry, chapters, activities, grades, sessions };
    }),
  );

  const targetData = loaded[0];
  const sourceDataList = loaded.slice(1);

  // If legacy class without masterClassId, also merge legacy student rows
  if (!target.classObj.masterClassId) {
    const targetStudents = await listStudents(target.classObj.id);
    const existingKeys = new Set(
      targetStudents.map((s) => `${(s.nis || '').trim().toLowerCase()}|${s.name.trim().toLowerCase()}`),
    );
    let orderIdx = targetStudents.length + 1;
    for (const src of sourceDataList) {
      const srcStudents = await listStudents(src.entry.classObj.id);
      for (const stu of srcStudents) {
        const key = `${(stu.nis || '').trim().toLowerCase()}|${stu.name.trim().toLowerCase()}`;
        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          await saveStudent(target.classObj.id, {
            nis: stu.nis,
            name: stu.name,
            gender: stu.gender,
            orderIndex: orderIdx++,
          });
        }
      }
    }
  }

  // 2. Merge chapters
  const targetChapters = [...targetData.chapters];
  let nextChapterOrder =
    targetChapters.reduce((max, c) => Math.max(max, c.orderIndex || 0), 0) + 1;
  const chapterIdMap: Record<string, string> = {};
  let mergedChaptersCount = targetChapters.length;

  for (const src of sourceDataList) {
    for (const srcCh of src.chapters) {
      const normTitle = (stripBabPrefix(srcCh.title) || srcCh.title).trim().toLowerCase();
      const matched = targetChapters.find(
        (tc) => (stripBabPrefix(tc.title) || tc.title).trim().toLowerCase() === normTitle,
      );
      if (matched) {
        chapterIdMap[`${src.entry.subject.id}:${srcCh.id}`] = matched.id;
        const existingTps = parseLearningObjectives(matched.learningObjective);
        const incomingTps = parseLearningObjectives(srcCh.learningObjective);
        const existingNorm = new Set(existingTps.map((t) => t.toLowerCase()));
        const additions = incomingTps.filter((t) => !existingNorm.has(t.toLowerCase()));
        if (additions.length > 0) {
          const combinedObj = [...existingTps, ...additions].join('\n');
          matched.learningObjective = combinedObj;
          await saveChapter(target.classObj.id, target.subject.id, {
            id: matched.id,
            title: matched.title,
            learningObjective: combinedObj,
            orderIndex: matched.orderIndex,
          });
        }
      } else {
        const newOrder = nextChapterOrder++;
        const newChId = await saveChapter(target.classObj.id, target.subject.id, {
          title: srcCh.title,
          learningObjective: srcCh.learningObjective,
          orderIndex: newOrder,
        });
        const created: Chapter = {
          ...srcCh,
          id: newChId,
          classId: target.classObj.id,
          subjectId: target.subject.id,
          orderIndex: newOrder,
        };
        targetChapters.push(created);
        chapterIdMap[`${src.entry.subject.id}:${srcCh.id}`] = newChId;
        mergedChaptersCount += 1;
      }
    }
  }

  // 3. Merge learning activities & documentation
  const targetActivities = [...targetData.activities];
  let nextActivityOrder =
    targetActivities.reduce((max, a) => Math.max(max, a.orderIndex || 0), 0) + 1;
  const activityIdMap: Record<string, string> = {};
  let mergedActivitiesCount = targetActivities.length;

  for (const src of sourceDataList) {
    for (const srcAct of src.activities) {
      const mappedChapterId =
        srcAct.category === 'chapter_activity' && srcAct.chapterId
          ? chapterIdMap[`${src.entry.subject.id}:${srcAct.chapterId}`] || ''
          : '';

      const matched = targetActivities.find(
        (ta) =>
          ta.category === srcAct.category &&
          ta.title.trim().toLowerCase() === srcAct.title.trim().toLowerCase() &&
          ta.date === srcAct.date &&
          ta.activityType === srcAct.activityType &&
          (ta.category !== 'chapter_activity' || ta.chapterId === mappedChapterId),
      );

      if (matched) {
        activityIdMap[`${src.entry.subject.id}:${srcAct.id}`] = matched.id;
        if ((!matched.hasPhoto && srcAct.hasPhoto) || (!matched.docText && srcAct.docText)) {
          const srcDoc = await getActivityDocumentation(
            src.entry.classObj.id,
            src.entry.subject.id,
            srcAct.id,
          );
          if (srcDoc?.docPhotoDataUrl || srcDoc?.docText || srcAct.docText) {
            await saveActivity(target.classObj.id, target.subject.id, {
              id: matched.id,
              chapterId: matched.chapterId,
              category: matched.category,
              assessmentCategory: matched.assessmentCategory || srcAct.assessmentCategory,
              objectiveIndex:
                typeof matched.objectiveIndex === 'number'
                  ? matched.objectiveIndex
                  : srcAct.objectiveIndex,
              objectiveText: matched.objectiveText || srcAct.objectiveText,
              title: matched.title,
              date: matched.date,
              dayName: matched.dayName,
              activityType: matched.activityType,
              customTypeLabel: matched.customTypeLabel,
              docText: matched.docText || srcDoc?.docText || srcAct.docText,
              docPhotoDataUrl: srcDoc?.docPhotoDataUrl,
              hasPhoto: matched.hasPhoto || srcAct.hasPhoto,
              orderIndex: matched.orderIndex,
            });
          }
        }
      } else {
        const srcDoc =
          srcAct.hasPhoto || srcAct.docText
            ? await getActivityDocumentation(
                src.entry.classObj.id,
                src.entry.subject.id,
                srcAct.id,
              )
            : null;
        const newOrder = nextActivityOrder++;
        const newActId = await saveActivity(target.classObj.id, target.subject.id, {
          chapterId: mappedChapterId,
          category: srcAct.category,
          assessmentCategory: srcAct.assessmentCategory,
          objectiveIndex: srcAct.objectiveIndex,
          objectiveText: srcAct.objectiveText,
          title: srcAct.title,
          date: srcAct.date,
          dayName: srcAct.dayName,
          activityType: srcAct.activityType,
          customTypeLabel: srcAct.customTypeLabel,
          docText: srcDoc?.docText || srcAct.docText,
          docPhotoDataUrl: srcDoc?.docPhotoDataUrl,
          hasPhoto: srcAct.hasPhoto,
          orderIndex: newOrder,
        });
        const created: LearningActivity = {
          ...srcAct,
          id: newActId,
          classId: target.classObj.id,
          subjectId: target.subject.id,
          chapterId: mappedChapterId,
          orderIndex: newOrder,
        };
        targetActivities.push(created);
        activityIdMap[`${src.entry.subject.id}:${srcAct.id}`] = newActId;
        mergedActivitiesCount += 1;
      }
    }
  }

  // 4. Merge student grade records
  const existingGradeStudentIds = new Set(Object.keys(targetData.grades));
  const mergedGrades: Record<string, Record<string, number | null>> = {};
  Object.entries(targetData.grades).forEach(([stuId, scores]) => {
    mergedGrades[stuId] = { ...scores };
  });
  const dirtyStudents = new Set<string>();

  for (const src of sourceDataList) {
    Object.entries(src.grades).forEach(([stuId, scores]) => {
      if (!mergedGrades[stuId]) mergedGrades[stuId] = {};
      Object.entries(scores || {}).forEach(([oldActId, val]) => {
        if (typeof val === 'number' && !Number.isNaN(val)) {
          const newActId = activityIdMap[`${src.entry.subject.id}:${oldActId}`] || oldActId;
          if (mergedGrades[stuId][newActId] === undefined || mergedGrades[stuId][newActId] === null) {
            mergedGrades[stuId][newActId] = val;
            dirtyStudents.add(stuId);
          }
        }
      });
    });
  }

  const gradeUpdates = Array.from(dirtyStudents).map((studentId) => ({
    studentId,
    scores: mergedGrades[studentId],
    exists: existingGradeStudentIds.has(studentId),
  }));
  await saveStudentGradesBatch(target.classObj.id, target.subject.id, gradeUpdates);

  // 5. Merge attendance sessions
  const targetSessions = [...targetData.sessions];
  let nextMeetingNum =
    targetSessions.reduce((max, s) => Math.max(max, s.meetingNumber || 0), 0) + 1;
  const dirtySessionIds = new Set<string>();

  for (const src of sourceDataList) {
    for (const srcSess of src.sessions) {
      const matched = targetSessions.find(
        (ts) =>
          ts.date === srcSess.date &&
          (ts.meetingNumber === srcSess.meetingNumber ||
            ts.topic.trim().toLowerCase() === srcSess.topic.trim().toLowerCase()),
      );
      if (matched) {
        matched.records = { ...(srcSess.records || {}), ...(matched.records || {}) };
        matched.notes = { ...(srcSess.notes || {}), ...(matched.notes || {}) };
        if (!matched.topic && srcSess.topic) matched.topic = srcSess.topic;
        dirtySessionIds.add(matched.id);
      } else {
        const assignedNum = nextMeetingNum++;
        const newSessId = await saveAttendanceSession(target.classObj.id, target.subject.id, {
          meetingNumber: assignedNum,
          date: srcSess.date,
          dayName: srcSess.dayName,
          topic: srcSess.topic,
          records: { ...(srcSess.records || {}) },
          notes: { ...(srcSess.notes || {}) },
        });
        targetSessions.push({
          ...srcSess,
          id: newSessId,
          classId: target.classObj.id,
          subjectId: target.subject.id,
          meetingNumber: assignedNum,
        });
      }
    }
  }

  // Sort chronologically and ensure sequential meetingNumber values
  const sortedSessions = [...targetSessions].sort(
    (a, b) => a.date.localeCompare(b.date) || a.meetingNumber - b.meetingNumber,
  );
  for (let idx = 0; idx < sortedSessions.length; idx += 1) {
    const sess = sortedSessions[idx];
    const desiredNumber = idx + 1;
    if (dirtySessionIds.has(sess.id) || sess.meetingNumber !== desiredNumber) {
      await saveAttendanceSession(target.classObj.id, target.subject.id, {
        id: sess.id,
        meetingNumber: desiredNumber,
        date: sess.date,
        dayName: sess.dayName,
        topic: sess.topic,
        records: sess.records,
        notes: sess.notes,
      });
    }
  }

  // 6. Update target Subject (mergedMasterClassIds) & target SchoolClass (name + majorName)
  const allMergedMasterIds = Array.from(
    new Set(
      allEntries.flatMap((e) => [
        ...(e.subject.mergedMasterClassIds || []),
        ...(e.classObj.masterClassId ? [e.classObj.masterClassId] : []),
      ]),
    ),
  ).filter(Boolean);

  const majorLabels = Array.from(
    new Set(
      allEntries
        .map((e) => {
          const mc = e.classObj.masterClassId ? masterClassMap?.[e.classObj.masterClassId] : undefined;
          return (
            mc?.majorName ||
            e.classObj.majorName ||
            e.subject.majorName ||
            e.classObj.name.replace(/^(?:kelas\s+)?(?:x|10)\s+/i, '').trim()
          );
        })
        .filter(Boolean),
    ),
  );
  const combinedMajorName = majorLabels.join(', ').slice(0, FIELD_LIMITS.majorNameMax);

  await saveSubject(
    target.classObj.id,
    {
      id: target.subject.id,
      name: target.subject.name,
      teacherEmail: target.subject.teacherEmail,
      teacherName: target.subject.teacherName,
      kkm: target.subject.kkm,
      masterSubjectId: target.subject.masterSubjectId,
      isVocationalB5: target.subject.isVocationalB5,
      majorId: '',
      majorName: combinedMajorName,
      mergedMasterClassIds: allMergedMasterIds,
    },
    true,
  );

  await saveSchoolClass(
    {
      id: target.classObj.id,
      name: targetClassName.trim() || target.classObj.name,
      academicYear: target.classObj.academicYear,
      semester: target.classObj.semester,
      gradeLevel: target.classObj.gradeLevel || 'X',
      majorId: target.classObj.majorId || '',
      majorName: combinedMajorName || target.classObj.majorName || '',
      masterClassId: target.classObj.masterClassId || '',
      homeroomTeacher: target.classObj.homeroomTeacher || '',
    },
    true,
  );

  // 7. Optionally remove merged source subjects (and empty source classes)
  if (removeSourceSubjects) {
    for (const src of sourceDataList) {
      await deleteSubject(src.entry.classObj.id, src.entry.subject.id, true);
      const remainingSubjects = await listSubjects(src.entry.classObj.id, isAdminUser);
      if (remainingSubjects.length === 0) {
        await deleteSchoolClass(src.entry.classObj.id, true);
      }
    }
  }

  return {
    targetClassId: target.classObj.id,
    targetSubjectId: target.subject.id,
    mergedChapters: mergedChaptersCount,
    mergedActivities: mergedActivitiesCount,
    mergedGradeRecords: Object.keys(mergedGrades).length,
    mergedAttendanceSessions: sortedSessions.length,
  };
}

// ==================== CLASS CHANGE SYNC, PROMOTION & UNDO ====================

function normalizeTextMatch(val?: string | null): string {
  return (val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export async function syncMasterClassDependents(params: {
  masterClassId: string;
  name: string;
  previousName?: string;
  gradeLevel: GradeLevel;
  majorId: string;
  majorName: string;
  masterStudents: MasterStudent[];
  isAdminUser: boolean;
}): Promise<{ updatedStudents: number; updatedClasses: number }> {
  const {
    masterClassId,
    name,
    previousName,
    gradeLevel,
    majorId,
    majorName,
    masterStudents,
    isAdminUser,
  } = params;

  const affectedStudents = masterStudents.filter((ms) => ms.masterClassId === masterClassId);
  let updatedStudents = 0;

  for (let i = 0; i < affectedStudents.length; i += 400) {
    const chunk = affectedStudents.slice(i, i + 400);
    const batch = writeBatch(db);
    let chunkWrites = 0;
    chunk.forEach((stu) => {
      if (
        stu.gradeLevel !== gradeLevel ||
        (stu.majorId || '') !== (majorId || '') ||
        (stu.majorName || '') !== (majorName || '')
      ) {
        batch.update(doc(db, 'masterStudents', stu.id), {
          gradeLevel,
          majorId: (majorId || '').trim().slice(0, 128),
          majorName: (majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
          updatedAt: serverTimestamp(),
        });
        chunkWrites += 1;
        updatedStudents += 1;
      }
    });
    if (chunkWrites > 0) {
      await batch.commit();
      trackFirestoreWrite('Data Induk', 'syncMasterClassStudents', chunkWrites, 'masterStudents');
    }
  }

  if (updatedStudents > 0) {
    const cleanMajorId = (majorId || '').trim().slice(0, 128);
    const cleanMajorName = (majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax);
    patchCachedByPrefix<MasterStudent[]>('masterStudents:', (prev) =>
      prev.map((stu) =>
        stu.masterClassId === masterClassId
          ? { ...stu, gradeLevel, majorId: cleanMajorId, majorName: cleanMajorName }
          : stu,
      ),
    );
    patchCachedByPrefix<MasterStudent[]>('masterStudentsByClass:', (prev, key) => {
      const keyMcId = key.split(':').slice(2).join(':');
      if (keyMcId !== masterClassId) return prev;
      return prev.map((stu) => ({
        ...stu,
        gradeLevel,
        majorId: cleanMajorId,
        majorName: cleanMajorName,
      }));
    });
    invalidateCachePrefix('masterStudentsBatch:');
  }

  const allWorkspaceClasses = await listClasses(null, isAdminUser);
  const affectedClasses = allWorkspaceClasses.filter((c) => c.masterClassId === masterClassId);
  let updatedClasses = 0;

  for (let i = 0; i < affectedClasses.length; i += 400) {
    const chunk = affectedClasses.slice(i, i + 400);
    const batch = writeBatch(db);
    let chunkWrites = 0;
    chunk.forEach((cls) => {
      const shouldSyncName =
        previousName && normalizeTextMatch(cls.name) === normalizeTextMatch(previousName);
      const nextName = shouldSyncName ? name.trim().slice(0, FIELD_LIMITS.classNameMax) : cls.name;
      if (
        cls.name !== nextName ||
        cls.gradeLevel !== gradeLevel ||
        (cls.majorId || '') !== (majorId || '') ||
        (cls.majorName || '') !== (majorName || '')
      ) {
        batch.update(doc(db, 'classes', cls.id), {
          name: nextName,
          gradeLevel,
          majorId: (majorId || '').trim().slice(0, 128),
          majorName: (majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
          updatedAt: serverTimestamp(),
        });
        chunkWrites += 1;
        updatedClasses += 1;
      }
    });
    if (chunkWrites > 0) {
      await batch.commit();
      trackFirestoreWrite('Kelas & Mapel', 'syncMasterClassWorkspaceClasses', chunkWrites, 'classes');
    }
  }

  if (updatedClasses > 0) {
    invalidateCachePrefix('classes:');
  }

  return { updatedStudents, updatedClasses };
}

export async function saveOtoStudentTracks(params: {
  updates: {
    student: MasterStudent;
    nextMajorId: string;
    nextMajorName: string;
  }[];
}): Promise<{ updatedCount: number }> {
  requireUid();
  const { updates } = params;
  const changed = updates.filter((item) => {
    const nextId = item.nextMajorId.trim().slice(0, 128);
    const nextName = item.nextMajorName.trim().slice(0, FIELD_LIMITS.majorNameMax);
    return (
      (item.student.nextMajorId || '').trim() !== nextId ||
      (item.student.nextMajorName || '').trim() !== nextName
    );
  });

  if (changed.length === 0) {
    return { updatedCount: 0 };
  }

  const batchItems: DataChangeBatchItem[] = [];
  for (let i = 0; i < changed.length; i += 400) {
    const chunk = changed.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach(({ student, nextMajorId, nextMajorName }) => {
      const cleanId = nextMajorId.trim().slice(0, 128);
      const cleanName = nextMajorName.trim().slice(0, FIELD_LIMITS.majorNameMax);
      const beforeData: Record<string, unknown> = {
        nextMajorId: student.nextMajorId || '',
        nextMajorName: student.nextMajorName || '',
      };
      const afterData: Record<string, unknown> = {
        nextMajorId: cleanId,
        nextMajorName: cleanName,
      };
      batch.update(doc(db, 'masterStudents', student.id), {
        ...afterData,
        updatedAt: serverTimestamp(),
      });
      batchItems.push({
        collectionPath: 'masterStudents',
        docId: student.id,
        beforeData,
        afterData,
      });
    });
    await batch.commit();
    trackFirestoreWrite('Data Induk', 'saveOtoStudentTracks', chunk.length, 'masterStudents');
  }

  const trackPatchById = new Map(
    changed.map((c) => [
      c.student.id,
      {
        nextMajorId: c.nextMajorId.trim().slice(0, 128),
        nextMajorName: c.nextMajorName.trim().slice(0, FIELD_LIMITS.majorNameMax),
      },
    ]),
  );
  patchCachedByPrefix<MasterStudent[]>('masterStudents:', (prev) =>
    prev.map((stu) => {
      const p = trackPatchById.get(stu.id);
      return p ? { ...stu, ...p } : stu;
    }),
  );
  patchCachedByPrefix<MasterStudent[]>('masterStudentsByClass:', (prev) =>
    prev.map((stu) => {
      const p = trackPatchById.get(stu.id);
      return p ? { ...stu, ...p } : stu;
    }),
  );
  invalidateCachePrefix('masterStudentsBatch:');

  const LOG_CHUNK = 240;
  const totalParts = Math.ceil(batchItems.length / LOG_CHUNK);
  for (let i = 0; i < batchItems.length; i += LOG_CHUNK) {
    const slice = batchItems.slice(i, i + LOG_CHUNK);
    const partLabel =
      totalParts > 1 ? ` (Bagian ${Math.floor(i / LOG_CHUNK) + 1}/${totalParts})` : '';
    await recordDataChange({
      action: 'batch',
      entityType: 'masterStudent',
      entityLabel: `Penjurusan Kelas X OTO${partLabel}`,
      summary: `Mengatur jurusan lanjutan (TKR/TAB) untuk ${changed.length} siswa Kelas X OTO${partLabel}`,
      targetCollectionPath: 'masterStudents',
      targetDocId: '',
      beforeData: null,
      afterData: null,
      batchItems: slice,
    });
  }

  return { updatedCount: changed.length };
}

export async function promoteMasterStudents(params: {
  masterClasses: MasterClass[];
  masterMajors: MasterMajor[];
  masterStudents: MasterStudent[];
}): Promise<{ movedCount: number; graduatedCount: number }> {
  requireUid();
  const { masterClasses, masterMajors, masterStudents } = params;
  const activeMasterClasses = masterClasses.filter((mc) => mc.active !== false);
  const classMap = new Map<string, MasterClass>();
  activeMasterClasses.forEach((mc) => classMap.set(mc.id, mc));

  const majorMap: Record<string, MasterMajor> = {};
  masterMajors.forEach((mm) => {
    majorMap[mm.id] = mm;
  });

  const activeStudents = masterStudents.filter((s) => s.active !== false);
  const batchItems: DataChangeBatchItem[] = [];
  const updateJobs: {
    id: string;
    patch: {
      masterClassId?: string;
      gradeLevel?: GradeLevel;
      majorId?: string;
      majorName?: string;
      nextMajorId?: string;
      nextMajorName?: string;
      active?: boolean;
    };
  }[] = [];

  let movedCount = 0;
  let graduatedCount = 0;
  const unassignedOtoNames: string[] = [];
  const missingTargetLabels = new Set<string>();

  activeStudents.forEach((stu) => {
    const srcCls = classMap.get(stu.masterClassId);
    if (!srcCls) return;

    const beforeData: Record<string, unknown> = {
      masterClassId: stu.masterClassId,
      gradeLevel: stu.gradeLevel,
      majorId: stu.majorId || '',
      majorName: stu.majorName || '',
      nextMajorId: stu.nextMajorId || '',
      nextMajorName: stu.nextMajorName || '',
      active: stu.active !== false,
    };

    if (srcCls.gradeLevel === 'XII') {
      const patch = { active: false };
      updateJobs.push({ id: stu.id, patch });
      batchItems.push({
        collectionPath: 'masterStudents',
        docId: stu.id,
        beforeData,
        afterData: { ...beforeData, ...patch },
      });
      graduatedCount += 1;
      return;
    }

    if (isGradeXOtoClass(srcCls, majorMap)) {
      const track = getStudentOtoTrack(stu, majorMap);
      if (!track) {
        unassignedOtoNames.push(stu.name);
        return;
      }
      const targetCls = findOtoGradeXITargetClass(track, activeMasterClasses, majorMap);
      if (!targetCls) {
        missingTargetLabels.add(`XI ${track}`);
        return;
      }
      const patch = {
        masterClassId: targetCls.id,
        gradeLevel: targetCls.gradeLevel,
        majorId: (targetCls.majorId || '').trim().slice(0, 128),
        majorName: (targetCls.majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
        nextMajorId: '',
        nextMajorName: '',
      };
      updateJobs.push({ id: stu.id, patch });
      batchItems.push({
        collectionPath: 'masterStudents',
        docId: stu.id,
        beforeData,
        afterData: { ...beforeData, ...patch },
      });
      movedCount += 1;
      return;
    }

    if (srcCls.gradeLevel === 'X' || srcCls.gradeLevel === 'XI') {
      const targetCls = findSameMajorNextGradeClass(srcCls, activeMasterClasses, majorMap);
      if (!targetCls) {
        const nextGrade = srcCls.gradeLevel === 'X' ? 'XI' : 'XII';
        missingTargetLabels.add(
          `${nextGrade}${srcCls.majorName ? ` ${srcCls.majorName}` : ''}`,
        );
        return;
      }
      const patch = {
        masterClassId: targetCls.id,
        gradeLevel: targetCls.gradeLevel,
        majorId: (targetCls.majorId || '').trim().slice(0, 128),
        majorName: (targetCls.majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
        nextMajorId: '',
        nextMajorName: '',
      };
      updateJobs.push({ id: stu.id, patch });
      batchItems.push({
        collectionPath: 'masterStudents',
        docId: stu.id,
        beforeData,
        afterData: { ...beforeData, ...patch },
      });
      movedCount += 1;
    }
  });

  if (unassignedOtoNames.length > 0) {
    throw new Error(
      `Masih ada ${unassignedOtoNames.length} siswa Kelas X OTO yang belum diatur jurusan lanjutannya (TKR/TAB). Atur terlebih dahulu sebelum menjalankan kenaikan kelas.`,
    );
  }

  if (missingTargetLabels.size > 0) {
    throw new Error(
      `Kelas tujuan tingkat berikutnya belum tersedia: ${Array.from(missingTargetLabels).join(', ')}. Buat kelas tersebut terlebih dahulu di tab Kelas.`,
    );
  }

  if (updateJobs.length === 0) {
    throw new Error('Tidak ada siswa aktif pada jenjang X–XII yang dapat diproses kenaikan kelas.');
  }

  for (let i = 0; i < updateJobs.length; i += 400) {
    const chunk = updateJobs.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach((job) => {
      batch.update(doc(db, 'masterStudents', job.id), {
        ...job.patch,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    trackFirestoreWrite('Data Induk', 'promoteMasterStudents', chunk.length, 'masterStudents');
  }

  const promoPatchById = new Map(updateJobs.map((j) => [j.id, j.patch]));
  patchCachedByPrefix<MasterStudent[]>('masterStudents:', (prev, key) => {
    const next = prev
      .map((stu) => {
        const p = promoPatchById.get(stu.id);
        return p ? { ...stu, ...p } : stu;
      })
      .filter((stu) => !(key.endsWith(':act') && stu.active === false));
    return sortMasterStudentsList(next);
  });
  invalidateCachePrefix('masterStudentsByClass:');
  invalidateCachePrefix('masterStudentsBatch:');

  const LOG_CHUNK = 240;
  const totalParts = Math.ceil(batchItems.length / LOG_CHUNK);
  for (let i = 0; i < batchItems.length; i += LOG_CHUNK) {
    const slice = batchItems.slice(i, i + LOG_CHUNK);
    const partLabel =
      totalParts > 1 ? ` (Bagian ${Math.floor(i / LOG_CHUNK) + 1}/${totalParts})` : '';
    await recordDataChange({
      action: 'batch',
      entityType: 'studentPromotion',
      entityLabel: `Kenaikan Kelas${partLabel}`,
      summary: `Menaikkan ${movedCount} siswa 1 tingkat sesuai jurusannya dan meluluskan/mengarsipkan ${graduatedCount} siswa kelas XII${partLabel}`,
      targetCollectionPath: 'masterStudents',
      targetDocId: '',
      beforeData: null,
      afterData: null,
      batchItems: slice,
    });
  }

  return { movedCount, graduatedCount };
}

export async function transferMasterStudentsMajor(params: {
  studentIds: string[];
  targetMasterClass: MasterClass;
  masterStudents: MasterStudent[];
  masterClasses: MasterClass[];
  masterMajors: MasterMajor[];
  nextMajorId?: string;
  nextMajorName?: string;
}): Promise<{ transferredCount: number }> {
  requireUid();
  const {
    studentIds,
    targetMasterClass,
    masterStudents,
    masterClasses,
    masterMajors,
    nextMajorId = '',
    nextMajorName = '',
  } = params;

  const selectedSet = new Set(studentIds);
  const classMap = new Map<string, MasterClass>();
  masterClasses.forEach((mc) => classMap.set(mc.id, mc));

  const majorMap: Record<string, MasterMajor> = {};
  masterMajors.forEach((mm) => {
    majorMap[mm.id] = mm;
  });

  const targetIsXOto = isGradeXOtoClass(targetMasterClass, majorMap);
  const cleanNextMajorId = targetIsXOto ? nextMajorId.trim().slice(0, 128) : '';
  const cleanNextMajorName = targetIsXOto
    ? nextMajorName.trim().slice(0, FIELD_LIMITS.majorNameMax)
    : '';

  const targets = masterStudents.filter(
    (s) =>
      s.active !== false &&
      selectedSet.has(s.id) &&
      s.masterClassId !== targetMasterClass.id,
  );

  if (targets.length === 0) {
    throw new Error('Pilih minimal satu siswa aktif yang akan dipindahkan ke jurusan tujuan.');
  }

  for (const stu of targets) {
    if (
      stu.gradeLevel !== 'Lainnya' &&
      targetMasterClass.gradeLevel !== 'Lainnya' &&
      stu.gradeLevel !== targetMasterClass.gradeLevel
    ) {
      throw new Error(
        `Siswa ${stu.name} berada di tingkat ${stu.gradeLevel}. Pindah jurusan hanya dilakukan pada tingkat yang sama.`,
      );
    }
  }

  const existingInTargetCount = masterStudents.filter(
    (s) => s.active !== false && s.masterClassId === targetMasterClass.id,
  ).length;

  const batchItems: DataChangeBatchItem[] = [];
  const sourceClassNames = new Set<string>();

  for (let i = 0; i < targets.length; i += 400) {
    const chunk = targets.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach((stu, idx) => {
      const srcCls = classMap.get(stu.masterClassId);
      if (srcCls?.name) sourceClassNames.add(srcCls.name);

      const beforeData: Record<string, unknown> = {
        masterClassId: stu.masterClassId,
        gradeLevel: stu.gradeLevel,
        majorId: stu.majorId || '',
        majorName: stu.majorName || '',
        nextMajorId: stu.nextMajorId || '',
        nextMajorName: stu.nextMajorName || '',
        orderIndex: stu.orderIndex,
      };
      const patch = {
        masterClassId: targetMasterClass.id,
        gradeLevel: targetMasterClass.gradeLevel,
        majorId: (targetMasterClass.majorId || '').trim().slice(0, 128),
        majorName: (targetMasterClass.majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
        nextMajorId: cleanNextMajorId,
        nextMajorName: cleanNextMajorName,
        orderIndex: existingInTargetCount + i + idx + 1,
      };
      batch.update(doc(db, 'masterStudents', stu.id), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      batchItems.push({
        collectionPath: 'masterStudents',
        docId: stu.id,
        beforeData,
        afterData: patch,
      });
    });
    await batch.commit();
    trackFirestoreWrite('Data Induk', 'transferMasterStudentsMajor', chunk.length, 'masterStudents');
  }

  const transferPatchById = new Map(
    batchItems.map((item) => [item.docId, item.afterData as Partial<MasterStudent>]),
  );
  patchCachedByPrefix<MasterStudent[]>('masterStudents:', (prev) =>
    sortMasterStudentsList(
      prev.map((stu) => {
        const p = transferPatchById.get(stu.id);
        return p ? { ...stu, ...p } : stu;
      }),
    ),
  );
  invalidateCachePrefix('masterStudentsByClass:');
  invalidateCachePrefix('masterStudentsBatch:');

  const fromLabel = Array.from(sourceClassNames).join(', ') || 'kelas asal';
  const studentPreview =
    targets.length === 1 ? targets[0].name : `${targets.length} siswa`;
  await recordDataChange({
    action: 'batch',
    entityType: 'studentMajorTransfer',
    entityLabel: `Pindah Jurusan (${studentPreview})`,
    summary: `Memindahkan ${studentPreview} dari ${fromLabel} ke ${targetMasterClass.name}${
      targetIsXOto && cleanNextMajorName ? ` (Pilihan ${cleanNextMajorName})` : ''
    }`,
    targetCollectionPath: 'masterStudents',
    targetDocId: '',
    beforeData: null,
    afterData: null,
    batchItems,
  });

  return { transferredCount: targets.length };
}

function splitCollectionPathAndDocRef(collectionPath: string, docId: string) {
  const segments = collectionPath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  return doc(db, segments[0], ...segments.slice(1), docId);
}

const IMMUTABLE_RESTORE_KEYS = new Set([
  'createdBy',
  'createdAt',
  'updatedAt',
  'classId',
  'subjectId',
  'studentId',
  'activityId',
]);

export async function undoDataChangeLog(log: DataChangeLog): Promise<void> {
  const uid = requireUid();
  if (log.undone) {
    throw new Error('Perubahan ini sudah pernah di-undo.');
  }

  if (log.action === 'batch' && log.batchItems.length > 0) {
    for (let i = 0; i < log.batchItems.length; i += 400) {
      const chunk = log.batchItems.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((item) => {
        const ref = splitCollectionPathAndDocRef(item.collectionPath, item.docId);
        if (!item.beforeData) {
          batch.delete(ref);
        } else {
          const cleanPatch: Record<string, unknown> = {};
          Object.entries(item.beforeData).forEach(([k, v]) => {
            if (!IMMUTABLE_RESTORE_KEYS.has(k) && v !== undefined) {
              cleanPatch[k] = v;
            }
          });
          if (item.collectionPath.endsWith('/studentGrades')) {
            cleanPatch.updatedBy = uid;
          }
          batch.update(ref, {
            ...cleanPatch,
            updatedAt: serverTimestamp(),
          });
        }
      });
      await batch.commit();
      const delCount = chunk.filter((item) => !item.beforeData).length;
      const updCount = chunk.length - delCount;
      if (delCount > 0) trackFirestoreDelete('Riwayat', 'undoBatchDelete', delCount, log.targetCollectionPath);
      if (updCount > 0) trackFirestoreWrite('Riwayat', 'undoBatchUpdate', updCount, log.targetCollectionPath);
    }
  } else if (log.action === 'create') {
    if (!log.targetCollectionPath || !log.targetDocId) {
      throw new Error('Target dokumen untuk undo tidak ditemukan.');
    }
    const ref = splitCollectionPathAndDocRef(log.targetCollectionPath, log.targetDocId);
    await deleteDoc(ref);
    trackFirestoreDelete('Riwayat', 'undoCreateDelete', 1, `${log.targetCollectionPath}/${log.targetDocId}`);
  } else if (log.action === 'update') {
    if (!log.targetCollectionPath || !log.targetDocId || !log.beforeData) {
      throw new Error('Data sebelumnya tidak tersedia untuk di-undo.');
    }
    const ref = splitCollectionPathAndDocRef(log.targetCollectionPath, log.targetDocId);
    const cleanPatch: Record<string, unknown> = {};
    Object.entries(log.beforeData).forEach(([k, v]) => {
      if (!IMMUTABLE_RESTORE_KEYS.has(k) && v !== undefined) {
        cleanPatch[k] = v;
      }
    });
    if (log.entityType === 'studentGrades') {
      cleanPatch.updatedBy = uid;
    }
    await updateDoc(ref, {
      ...cleanPatch,
      updatedAt: serverTimestamp(),
    });
    trackFirestoreWrite('Riwayat', 'undoUpdateRestore', 1, `${log.targetCollectionPath}/${log.targetDocId}`);
  } else if (log.action === 'delete') {
    if (!log.targetCollectionPath || !log.targetDocId || !log.beforeData) {
      throw new Error('Snapshot data yang dihapus tidak tersedia untuk dipulihkan.');
    }
    const ref = splitCollectionPathAndDocRef(log.targetCollectionPath, log.targetDocId);
    const restorePayload: Record<string, unknown> = {};
    Object.entries(log.beforeData).forEach(([k, v]) => {
      if (k !== 'createdAt' && k !== 'updatedAt' && k !== 'createdBy' && k !== 'updatedBy' && v !== undefined) {
        restorePayload[k] = v;
      }
    });
    if (log.entityType === 'studentGrades') {
      restorePayload.studentId = log.targetDocId;
      restorePayload.updatedBy = uid;
    } else {
      restorePayload.createdBy = uid;
    }
    restorePayload.createdAt = serverTimestamp();
    restorePayload.updatedAt = serverTimestamp();
    await setDoc(ref, restorePayload);
    trackFirestoreWrite('Riwayat', 'undoDeleteRestore', 1, `${log.targetCollectionPath}/${log.targetDocId}`);
  }

  await updateDoc(doc(db, 'changeLogs', log.id), {
    undone: true,
    undoneBy: uid,
    undoneAt: serverTimestamp(),
  });
  trackFirestoreWrite('Riwayat', 'markChangeLogUndone', 1, `changeLogs/${log.id}`);

  // Invalidate affected domain caches so restored state is immediately consistent
  invalidateCachePrefix('changeLogs:');
  const p = log.targetCollectionPath || '';
  if (p.includes('masterStudents')) {
    invalidateCachePrefix('masterStudents:');
    invalidateCachePrefix('masterStudentsByClass:');
    invalidateCachePrefix('masterStudentsBatch:');
  } else if (p.includes('masterClasses')) {
    invalidateCachePrefix('masterClasses:');
  } else if (p.includes('masterSubjects')) {
    invalidateCachePrefix('masterSubjects:');
  } else if (p.includes('masterMajors')) {
    invalidateCachePrefix('masterMajors:');
  } else if (p.includes('masterStudentMergeRules')) {
    invalidateCachePrefix('masterMergeRules:');
  } else if (p.includes('/studentGrades')) {
    invalidateCachePrefix('studentGrades:');
  } else if (p.includes('/attendanceSessions')) {
    invalidateCachePrefix('attendanceSessions:');
  } else if (p.includes('/activities')) {
    invalidateCachePrefix('activities:');
  } else if (p.includes('/chapters')) {
    invalidateCachePrefix('chapters:');
  } else if (p.includes('/students')) {
    invalidateCachePrefix('students:');
  } else if (p.includes('/subjects')) {
    invalidateCachePrefix('subjects:');
  } else if (p === 'classes') {
    invalidateCachePrefix('classes:');
  } else if (p.includes('staffAccounts')) {
    invalidateCachePrefix('staffAccounts:');
  }
}

export interface ClassCreatorInfo {
  name: string;
  email?: string;
  role?: StaffRole;
}

/**
 * Optimized creator UID -> display name map:
 * - Caches result for 10 minutes.
 * - Reuses cached staffAccounts + small admins query (limit 30).
 * - Eliminates the old 200-doc changeLogs & 200-doc loginLogs scans!
 * - Only performs small fallback lookups (loginLogs limit 25 + max 5 cached subject lists)
 *   if specific class creator UIDs are still unresolved.
 */
export async function listCreatorDisplayMap(
  classList?: SchoolClass[],
  forceRefresh = false,
): Promise<Record<string, ClassCreatorInfo>> {
  const uniqueCreatorUids = Array.from(
    new Set((classList || []).map((c) => (c.createdBy || '').trim()).filter(Boolean)),
  ).sort();
  const cacheKey = `creatorDisplayMap:${uniqueCreatorUids.join(',') || 'base'}`;

  return getOrFetchCached({
    key: cacheKey,
    ttlMs: CACHE_TTL.CREATOR_MAP,
    feature: 'Kelas & Mapel',
    operation: 'listCreatorDisplayMap',
    forceRefresh,
    fetcher: async () => {
      const uidMap: Record<string, ClassCreatorInfo> = {};
      const emailToStaff: Record<string, { displayName: string; role: StaffRole }> = {};

      const [staffRes, adminsRes] = await Promise.allSettled([
        listStaffAccounts(forceRefresh),
        getDocs(query(collection(db, 'admins'), limit(30))),
      ]);

      if (staffRes.status === 'fulfilled') {
        staffRes.value.forEach((acc) => {
          const emailKey = (acc.email || acc.id || '').trim().toLowerCase();
          if (emailKey && acc.displayName) {
            emailToStaff[emailKey] = {
              displayName: acc.displayName,
              role: (acc.role as StaffRole) || 'guru',
            };
          }
        });
      }

      const registerUid = (uid: string, name?: string, email?: string, role?: StaffRole) => {
        const cleanUid = (uid || '').trim();
        if (!cleanUid) return;
        const emailNorm = (email || '').trim().toLowerCase();
        const staffInfo = emailNorm ? emailToStaff[emailNorm] : undefined;
        const resolvedName = (staffInfo?.displayName || name || emailNorm || '').trim();
        const resolvedRole = staffInfo?.role || role;
        if (!uidMap[cleanUid] && (resolvedName || emailNorm)) {
          uidMap[cleanUid] = {
            name: resolvedName || emailNorm,
            email: emailNorm || undefined,
            role: resolvedRole,
          };
        } else if (uidMap[cleanUid] && staffInfo && uidMap[cleanUid].name !== staffInfo.displayName) {
          uidMap[cleanUid] = {
            name: staffInfo.displayName,
            email: emailNorm || uidMap[cleanUid].email,
            role: staffInfo.role,
          };
        }
      };

      if (adminsRes.status === 'fulfilled') {
        trackFirestoreRead('Kelas & Mapel', 'listAdminsForCreatorMap', adminsRes.value.size, 'admins');
        adminsRes.value.docs.forEach((d) => {
          const data = d.data() as { displayName?: string; email?: string };
          registerUid(d.id, data.displayName, data.email, 'admin');
        });
      }

      // Only query a compact slice of recent loginLogs if there are unresolved class creator UIDs
      const hasUnresolvedUids = uniqueCreatorUids.some((uid) => !uidMap[uid]);
      if (hasUnresolvedUids || uniqueCreatorUids.length === 0) {
        try {
          const recentLogins = await listLoginLogs(true, 25, forceRefresh);
          recentLogins.forEach((log) => {
            registerUid(log.userId || '', log.displayName, log.email, log.role);
          });
        } catch {
          // Ignore if non-admin lacks loginLogs access
        }
      }

      // Final tiny fallback: inspect cached subjects for at most 5 still-missing unique creators
      if (classList && classList.length > 0) {
        const seenMissingCreators = new Set<string>();
        const missingClasses: SchoolClass[] = [];
        for (const cls of classList) {
          if (cls.createdBy && !uidMap[cls.createdBy] && !seenMissingCreators.has(cls.createdBy)) {
            seenMissingCreators.add(cls.createdBy);
            missingClasses.push(cls);
            if (missingClasses.length >= 5) break;
          }
        }
        if (missingClasses.length > 0) {
          await Promise.allSettled(
            missingClasses.map(async (cls) => {
              const subs = await listSubjects(cls.id, true);
              const creatorSub =
                subs.find((s) => s.createdBy === cls.createdBy && (s.teacherName || s.teacherEmail)) ||
                subs.find((s) => s.teacherName || s.teacherEmail);
              if (creatorSub) {
                registerUid(cls.createdBy, creatorSub.teacherName, creatorSub.teacherEmail);
              }
            }),
          );
        }
      }

      return uidMap;
    },
  });
}

export async function listAllClassesSubjectsMap(
  classIds: string[],
  isAdminUser = true,
  forceRefresh = false,
): Promise<Record<string, Subject[]>> {
  const result: Record<string, Subject[]> = {};
  const uniqueIds = Array.from(new Set(classIds.filter(Boolean)));
  for (let i = 0; i < uniqueIds.length; i += 10) {
    const chunk = uniqueIds.slice(i, i + 10);
    const settled = await Promise.allSettled(
      chunk.map(async (clsId) => ({
        clsId,
        subs: await listSubjects(clsId, isAdminUser, forceRefresh),
      })),
    );
    settled.forEach((res) => {
      if (res.status === 'fulfilled') {
        result[res.value.clsId] = res.value.subs;
      }
    });
  }
  return result;
}

// ==================== SHARED STUDENT REPORT LINKS ====================

function toSharedStudents(list: Student[]): SharedStudentSnapshot[] {
  return list.slice(0, 300).map((s) => ({
    id: s.id,
    nis: (s.nis || '').slice(0, FIELD_LIMITS.nisMax),
    name: (s.name || '').slice(0, FIELD_LIMITS.studentNameMax),
    gender: s.gender === 'P' ? 'P' : 'L',
    orderIndex: Number(s.orderIndex) || 0,
    ...(s.className ? { className: s.className.slice(0, FIELD_LIMITS.classNameMax) } : {}),
    ...(s.majorName ? { majorName: s.majorName.slice(0, FIELD_LIMITS.majorNameMax) } : {}),
  }));
}

function toSharedChapters(list: Chapter[]): SharedChapterSnapshot[] {
  return list.slice(0, 100).map((c) => ({
    id: c.id,
    title: formatBabText(c.title || '').slice(0, FIELD_LIMITS.chapterTitleMax),
    learningObjective: (c.learningObjective || '').slice(0, FIELD_LIMITS.learningObjectiveMax),
    orderIndex: Number(c.orderIndex) || 0,
  }));
}

function toSharedActivities(list: LearningActivity[]): SharedActivitySnapshot[] {
  return list.slice(0, 300).map((a) => ({
    id: a.id,
    chapterId: a.chapterId || '',
    category: a.category,
    ...(a.assessmentCategory === 'formatif' || a.assessmentCategory === 'sumatif'
      ? { assessmentCategory: a.assessmentCategory }
      : {}),
    ...(a.sumatifScope === 'lingkup_materi' || a.sumatifScope === 'akhir_semester'
      ? { sumatifScope: a.sumatifScope }
      : {}),
    ...(typeof a.objectiveIndex === 'number' && a.objectiveIndex >= 0
      ? { objectiveIndex: Math.floor(a.objectiveIndex) }
      : {}),
    ...(a.objectiveText ? { objectiveText: a.objectiveText.slice(0, 300) } : {}),
    title: (a.title || '').slice(0, FIELD_LIMITS.activityTitleMax),
    date: a.date || '',
    dayName: a.dayName || '',
    activityType: a.activityType,
    customTypeLabel: (a.customTypeLabel || '').slice(0, FIELD_LIMITS.customTypeMax),
    docText: (a.docText || '').slice(0, FIELD_LIMITS.docTextBriefMax),
    hasPhoto: Boolean(a.hasPhoto),
    hasDocFile: Boolean(a.hasDocFile),
    hasLink: Boolean(a.hasLink),
    orderIndex: Number(a.orderIndex) || 0,
  }));
}

function toSharedSessions(list: AttendanceSession[]): SharedAttendanceSessionSnapshot[] {
  return list.slice(0, 300).map((sess) => {
    const cleanNotes = sanitizeAttendanceNotes(sess.notes, sess.records || {});
    return {
      id: sess.id,
      meetingNumber: Number(sess.meetingNumber) || 1,
      date: sess.date || '',
      dayName: sess.dayName || '',
      topic: (sess.topic || '').slice(0, FIELD_LIMITS.topicMax),
      records: sess.records || {},
      ...(Object.keys(cleanNotes).length > 0 ? { notes: cleanNotes } : {}),
    };
  });
}

function toSharedGrades(
  gradesMap: Record<string, Record<string, number | null>>,
): Record<string, Record<string, number | null>> {
  const clean: Record<string, Record<string, number | null>> = {};
  Object.entries(gradesMap)
    .slice(0, 300)
    .forEach(([stuId, scoreObj]) => {
      const stuClean: Record<string, number | null> = {};
      Object.entries(scoreObj || {}).forEach(([actId, val]) => {
        if (typeof val === 'number' && !Number.isNaN(val)) {
          stuClean[actId] = Math.min(100, Math.max(0, val));
        }
      });
      clean[stuId] = stuClean;
    });
  return clean;
}

export async function getSharedAcademicLink(
  shortId: string,
  forceRefresh = false,
): Promise<SharedAcademicLink | null> {
  const normalized = shortId.trim().toLowerCase();
  if (!SHORT_SHARE_ID_REGEX.test(normalized)) return null;
  const path = `sharedAcademicLinks/${normalized}`;
  return getOrFetchCached({
    key: `sharedLink:${normalized}`,
    ttlMs: CACHE_TTL.SHARED_LINK,
    feature: 'Berbagi Laporan',
    operation: 'getSharedAcademicLink',
    forceRefresh,
    estimateDocs: () => 1,
    fetcher: async () => {
      try {
        trackFirestoreRead('Berbagi Laporan', 'getSharedAcademicLink', 1, path);
        const snap = await getDoc(doc(db, 'sharedAcademicLinks', normalized));
        if (!snap.exists()) return null;
        return snap.data() as SharedAcademicLink;
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, path);
      }
    },
  });
}

export async function getPublicSharedAcademicLink(
  shortId: string,
  forceRefresh = false,
): Promise<{ status: 'ok'; data: SharedAcademicLink } | { status: 'not_found' | 'error'; message?: string }> {
  const normalized = shortId.trim().toLowerCase();
  if (!SHORT_SHARE_ID_REGEX.test(normalized)) {
    return { status: 'not_found' };
  }
  const path = `sharedAcademicLinks/${normalized}`;
  return getOrFetchCached({
    key: `publicSharedLink:${normalized}`,
    ttlMs: CACHE_TTL.SHARED_LINK,
    feature: 'Berbagi Laporan',
    operation: 'getPublicSharedAcademicLink',
    forceRefresh,
    estimateDocs: () => 1,
    fetcher: async () => {
      try {
        trackFirestoreRead('Berbagi Laporan', 'getPublicSharedAcademicLink', 1, path);
        const snap = await getDoc(doc(db, 'sharedAcademicLinks', normalized));
        if (!snap.exists()) {
          return { status: 'not_found' as const };
        }
        const data = snap.data() as SharedAcademicLink;
        if (!data.enabled) {
          return { status: 'not_found' as const };
        }
        return { status: 'ok' as const, data };
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'permission-denied' || code === 'not-found') {
          return { status: 'not_found' as const };
        }
        return {
          status: 'error' as const,
          message: err instanceof Error ? err.message : 'Gagal memuat tautan laporan siswa.',
        };
      }
    },
  });
}

export interface SaveSharedAcademicLinkInput {
  schoolClass: SchoolClass;
  subject: Subject;
  enabled: boolean;
  visibility: SharedReportVisibility;
  teacherDisplayName?: string;
  reportFormatId?: string;
  nonTestSource?: NonTestSourceType;
  nonTestActivityIds?: string[];
  weights?: CombinedWeights;
  students?: Student[];
  chapters?: Chapter[];
  activities?: LearningActivity[];
  grades?: Record<string, Record<string, number | null>>;
  sessions?: AttendanceSession[];
  combinedStudents?: Student[];
  combinedChapters?: Chapter[];
  combinedActivities?: LearningActivity[];
  combinedGrades?: Record<string, Record<string, number | null>>;
  combinedSessions?: AttendanceSession[];
  /** Keep existing combined* snapshots when background sync runs from a tab without sibling recap data loaded */
  preserveExistingCombined?: boolean;
}

async function resolveTeacherFullNameWithDegrees(
  subject: Subject,
  fallbackDisplayName?: string,
): Promise<string> {
  const teacherEmail = (subject.teacherEmail || auth.currentUser?.email || '')
    .trim()
    .toLowerCase();

  // Prefer cached staffAccounts list if already loaded (Admin)
  if (teacherEmail) {
    const cachedStaffList = getCachedValue<StaffAccount[]>('staffAccounts:all');
    if (cachedStaffList.hit) {
      const matched = cachedStaffList.value.find(
        (acc) => acc.email.trim().toLowerCase() === teacherEmail,
      );
      if (matched?.displayName?.trim()) {
        return matched.displayName.trim();
      }
    }

    // Try direct read of staffAccounts/{teacherEmail} (allowed for Admin or the teacher's own account)
    try {
      const staffSnap = await getDoc(doc(db, 'staffAccounts', teacherEmail));
      trackFirestoreRead(
        'Berbagi Laporan',
        'resolveTeacherDegrees',
        1,
        `staffAccounts/${teacherEmail}`,
      );
      if (staffSnap.exists()) {
        const staffData = staffSnap.data() as Partial<StaffAccount>;
        if (staffData.displayName?.trim()) {
          return staffData.displayName.trim();
        }
      }
    } catch {
      // Fall back gracefully if signed-in user cannot read another staff member's profile
    }
  }

  const fallback = (fallbackDisplayName || '').trim();
  const subjectName = (subject.teacherName || '').trim();
  if (fallback && (!subjectName || fallback.length >= subjectName.length)) {
    return fallback;
  }
  return subjectName || fallback || '';
}

async function resolveSharedStudentsFallback(
  schoolClass: SchoolClass,
  subject: Subject,
): Promise<Student[]> {
  if (schoolClass.masterClassId) {
    const classIds = Array.from(
      new Set([schoolClass.masterClassId, ...(subject.mergedMasterClassIds || [])].filter(Boolean)),
    );
    try {
      const masterRows = await listMasterStudentsByClassIds(classIds, false);
      const activeRows = masterRows.filter((s) => s.active !== false);
      if (activeRows.length > 0) {
        return activeRows.map((ms, idx) => ({
          id: ms.id,
          classId: schoolClass.id,
          nis: ms.nis,
          name: ms.name,
          gender: ms.gender,
          orderIndex: Number.isFinite(ms.orderIndex) ? ms.orderIndex : idx + 1,
          className: schoolClass.name,
          majorName: ms.majorName,
          createdBy: ms.createdBy,
        }));
      }
    } catch {
      // Fall back to legacy subcollection below
    }
  }
  return listStudents(schoolClass.id);
}

export async function saveSharedAcademicLink(
  input: SaveSharedAcademicLinkInput,
): Promise<SharedAcademicLink> {
  const uid = requireUid();
  const shortId = resolveSubjectShortId(input.subject, input.schoolClass);
  const path = `sharedAcademicLinks/${shortId}`;
  const ref = doc(db, 'sharedAcademicLinks', shortId);
  const cacheKey = `sharedLink:${shortId}`;

  const weights: CombinedWeights = input.weights || {
    attendance: 15,
    daily: 35,
    midSemester: 25,
    semester: 25,
  };

  const showSusulan = input.visibility.susulan !== false;
  const showReportCard = input.visibility.reportCard !== false;
  const hasAnyVisibility =
    showSusulan ||
    input.visibility.attendance ||
    input.visibility.grades ||
    input.visibility.combined ||
    showReportCard;
  const needGradesData =
    input.enabled &&
    (showSusulan || input.visibility.grades || input.visibility.combined || showReportCard);
  const needAttendanceData =
    input.enabled &&
    (showSusulan || input.visibility.attendance || input.visibility.combined || showReportCard);
  const needStudentsData = input.enabled && hasAnyVisibility;

  try {
    const hasNonEmptyStudents = Array.isArray(input.students) && input.students.length > 0;
    const hasNonEmptyChapters = Array.isArray(input.chapters) && input.chapters.length > 0;
    const hasNonEmptyActivities = Array.isArray(input.activities) && input.activities.length > 0;
    const hasNonEmptyGrades =
      input.grades !== undefined && Object.keys(input.grades).length > 0;
    const hasNonEmptySessions = Array.isArray(input.sessions) && input.sessions.length > 0;

    const [
      resolvedStudents,
      resolvedChapters,
      resolvedActivities,
      resolvedGrades,
      resolvedSessions,
      resolvedTeacherName,
    ] = await Promise.all([
      needStudentsData
        ? hasNonEmptyStudents
          ? Promise.resolve(input.students!)
          : resolveSharedStudentsFallback(input.schoolClass, input.subject)
        : Promise.resolve([] as Student[]),
      needGradesData
        ? hasNonEmptyChapters
          ? Promise.resolve(input.chapters!)
          : listChapters(input.schoolClass.id, input.subject.id)
        : Promise.resolve([] as Chapter[]),
      needGradesData
        ? hasNonEmptyActivities
          ? Promise.resolve(input.activities!)
          : listActivities(input.schoolClass.id, input.subject.id)
        : Promise.resolve([] as LearningActivity[]),
      needGradesData
        ? hasNonEmptyGrades
          ? Promise.resolve(input.grades!)
          : listStudentGrades(input.schoolClass.id, input.subject.id)
        : Promise.resolve({} as Record<string, Record<string, number | null>>),
      needAttendanceData
        ? hasNonEmptySessions
          ? Promise.resolve(input.sessions!)
          : listAttendanceSessions(input.schoolClass.id, input.subject.id)
        : Promise.resolve([] as AttendanceSession[]),
      resolveTeacherFullNameWithDegrees(input.subject, input.teacherDisplayName),
    ]);

    const homeroomTeacherClean = (input.schoolClass.homeroomTeacher || '')
      .trim()
      .slice(0, FIELD_LIMITS.displayNameMax);
    const reportFormatIdClean = (input.reportFormatId || input.subject.reportFormatId || '')
      .trim()
      .slice(0, 128);
    const resolvedNonTestSource = input.nonTestSource || input.subject.nonTestSource;
    const rawNonTestActivityIds =
      input.nonTestActivityIds !== undefined
        ? input.nonTestActivityIds
        : input.subject.nonTestActivityIds;
    const resolvedNonTestActivityIds =
      rawNonTestActivityIds !== undefined
        ? Array.from(
            new Set(
              rawNonTestActivityIds
                .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
                .map((id) => id.trim().slice(0, 128)),
            ),
          ).slice(0, 100)
        : undefined;

    const meta: SharedReportMeta = {
      className: (input.schoolClass.name || '').trim().slice(0, FIELD_LIMITS.classNameMax),
      majorName: (input.schoolClass.majorName || input.subject.majorName || '')
        .trim()
        .slice(0, FIELD_LIMITS.majorNameMax),
      academicYear: (input.schoolClass.academicYear || '').trim().slice(0, FIELD_LIMITS.academicYearMax),
      semester: (input.schoolClass.semester || 'Ganjil').trim().slice(0, 20),
      subjectName: (input.subject.name || 'Mata Pelajaran').trim().slice(0, FIELD_LIMITS.subjectNameMax),
      teacherName: resolvedTeacherName.slice(0, FIELD_LIMITS.displayNameMax),
      ...(homeroomTeacherClean ? { homeroomTeacher: homeroomTeacherClean } : {}),
      ...(reportFormatIdClean ? { reportFormatId: reportFormatIdClean } : {}),
      ...(resolvedNonTestSource ? { nonTestSource: resolvedNonTestSource } : {}),
      ...(resolvedNonTestActivityIds !== undefined
        ? { nonTestActivityIds: resolvedNonTestActivityIds }
        : {}),
      kkm: Math.min(100, Math.max(0, Number(input.subject.kkm) || 75)),
      weights: {
        attendance: Number(weights.attendance) || 0,
        daily: Number(weights.daily) || 0,
        midSemester: Number(weights.midSemester) || 0,
        semester: Number(weights.semester) || 0,
      },
    };

    const studentsSnap = toSharedStudents(resolvedStudents);
    const chaptersSnap = needGradesData ? toSharedChapters(resolvedChapters) : [];
    const activitiesSnap = needGradesData ? toSharedActivities(resolvedActivities) : [];
    const gradesSnap = needGradesData ? toSharedGrades(resolvedGrades) : {};
    const sessionsSnap = needAttendanceData ? toSharedSessions(resolvedSessions) : [];

    // Collect lightweight activity documentation & private Cloudinary references (never base64 blobs)
    const activityDocsMeta: Record<string, SharedActivityDocMeta> = {};
    if (needGradesData) {
      const candidateActs = new Map<string, LearningActivity>();
      for (const act of resolvedActivities) {
        if (
          act.hasPhoto ||
          act.hasDocFile ||
          act.hasLink ||
          (act.docText && act.docText.trim().length > 0)
        ) {
          candidateActs.set(act.id, act);
        }
      }
      if (input.combinedActivities) {
        for (const act of input.combinedActivities) {
          if (
            !candidateActs.has(act.id) &&
            (act.hasPhoto ||
              act.hasDocFile ||
              act.hasLink ||
              (act.docText && act.docText.trim().length > 0))
          ) {
            candidateActs.set(act.id, act);
          }
        }
      }

      const actList = Array.from(candidateActs.values()).slice(0, 120);
      await Promise.all(
        actList.map(async (act) => {
          try {
            const docData = await getActivityDocumentation(
              act.classId || input.schoolClass.id,
              act.subjectId || input.subject.id,
              act.id,
            );
            const metaEntry: SharedActivityDocMeta = {};
            const finalText = (docData?.docText || act.docText || '')
              .trim()
              .slice(0, FIELD_LIMITS.docTextFullMax);
            if (finalText) metaEntry.docText = finalText;

            if (docData?.docPhotoStorageProvider === 'cloudinary' && docData.docPhotoCloudinaryPublicId) {
              metaEntry.hasPhoto = true;
              metaEntry.photoStorageProvider = 'cloudinary';
              metaEntry.photoCloudinaryPublicId = docData.docPhotoCloudinaryPublicId.slice(
                0,
                FIELD_LIMITS.cloudinaryPublicIdMax,
              );
              metaEntry.photoCloudinaryVersion = Math.max(0, Number(docData.docPhotoCloudinaryVersion) || 0);
              metaEntry.photoCloudinaryFormat = (docData.docPhotoCloudinaryFormat || 'webp').slice(0, 20);
              metaEntry.photoMimeType = (docData.docPhotoMimeType || 'image/webp').slice(
                0,
                FIELD_LIMITS.docFileMimeMax,
              );
              metaEntry.photoOriginalSize = Math.max(0, Number(docData.docPhotoOriginalSize) || 0);
              metaEntry.photoCompressedSize = Math.max(0, Number(docData.docPhotoCompressedSize) || 0);
            } else if (act.hasPhoto) {
              metaEntry.hasPhoto = true;
              metaEntry.photoStorageProvider = 'firestore';
            }

            if (docData?.docFileStorageProvider === 'cloudinary' && docData.docFileCloudinaryPublicId && docData.docFileName) {
              metaEntry.hasDocFile = true;
              metaEntry.docFileStorageProvider = 'cloudinary';
              metaEntry.docFileCloudinaryPublicId = docData.docFileCloudinaryPublicId.slice(
                0,
                FIELD_LIMITS.cloudinaryPublicIdMax,
              );
              metaEntry.docFileCloudinaryVersion = Math.max(0, Number(docData.docFileCloudinaryVersion) || 0);
              metaEntry.docFileCloudinaryFormat = (docData.docFileCloudinaryFormat || '').slice(0, 20);
              metaEntry.docFileName = docData.docFileName.slice(0, FIELD_LIMITS.docFileNameMax);
              metaEntry.docFileMimeType = (docData.docFileMimeType || 'application/octet-stream').slice(
                0,
                FIELD_LIMITS.docFileMimeMax,
              );
              metaEntry.docFileOriginalSize = Math.max(0, Number(docData.docFileOriginalSize) || 0);
              metaEntry.docFileStoredSize = Math.max(0, Number(docData.docFileStoredSize) || 0);
              metaEntry.docFileEncoding = docData.docFileEncoding === 'gzip' ? 'gzip' : 'none';
            } else if (act.hasDocFile && docData?.docFileName) {
              metaEntry.hasDocFile = true;
              metaEntry.docFileStorageProvider = 'firestore';
              metaEntry.docFileName = docData.docFileName.slice(0, FIELD_LIMITS.docFileNameMax);
            }

            if (docData?.docLinkUrl && isSafeHttpUrl(docData.docLinkUrl)) {
              metaEntry.hasLink = true;
              metaEntry.docLinkUrl = docData.docLinkUrl.trim().slice(0, FIELD_LIMITS.docLinkUrlMax);
              if (docData.docLinkTitle?.trim()) {
                metaEntry.docLinkTitle = docData.docLinkTitle
                  .trim()
                  .slice(0, FIELD_LIMITS.docLinkTitleMax);
              }
              if (docData.docLinkDescription?.trim()) {
                metaEntry.docLinkDescription = docData.docLinkDescription
                  .trim()
                  .slice(0, FIELD_LIMITS.docLinkDescriptionMax);
              }
              if (docData.docLinkImage && isSafeHttpUrl(docData.docLinkImage)) {
                metaEntry.docLinkImage = docData.docLinkImage
                  .trim()
                  .slice(0, FIELD_LIMITS.docLinkImageMax);
              }
              if (docData.docLinkSiteName?.trim()) {
                metaEntry.docLinkSiteName = docData.docLinkSiteName
                  .trim()
                  .slice(0, FIELD_LIMITS.docLinkSiteNameMax);
              }
            }

            if (Object.keys(metaEntry).length > 0) {
              activityDocsMeta[act.id] = metaEntry;
            }
          } catch {
            if (act.docText) {
              activityDocsMeta[act.id] = {
                docText: act.docText.slice(0, FIELD_LIMITS.docTextBriefMax),
              };
            }
          }
        }),
      );
    }

    const cachedLink = getCachedValue<SharedAcademicLink | null>(cacheKey);
    let docExists: boolean;
    let existingDoc: Partial<SharedAcademicLink> | null = null;
    let existingOwnerUid = '';
    if (cachedLink.hit) {
      docExists = cachedLink.value !== null;
      existingDoc = cachedLink.value;
      existingOwnerUid = String(cachedLink.value?.ownerUid || '');
    } else {
      trackFirestoreRead('Berbagi Laporan', 'checkSharedLinkExists', 1, path);
      const existingSnap = await getDoc(ref);
      docExists = existingSnap.exists();
      if (docExists) {
        existingDoc = existingSnap.data() as Partial<SharedAcademicLink>;
        existingOwnerUid = String(existingDoc.ownerUid || '');
      }
    }

    const hasDistinctCombined =
      input.enabled &&
      (showSusulan || input.visibility.combined || showReportCard) &&
      Boolean(input.combinedStudents && input.combinedStudents.length > 0);

    const shouldPreserveCombined =
      !hasDistinctCombined &&
      Boolean(input.preserveExistingCombined) &&
      input.enabled &&
      (showSusulan || input.visibility.combined || showReportCard) &&
      Array.isArray(existingDoc?.combinedStudents) &&
      existingDoc.combinedStudents.length > 0;

    const combinedPayload = hasDistinctCombined
      ? {
          combinedStudents: toSharedStudents(input.combinedStudents!),
          combinedChapters: toSharedChapters(
            input.combinedChapters && input.combinedChapters.length > 0
              ? input.combinedChapters
              : resolvedChapters,
          ),
          combinedActivities: toSharedActivities(
            input.combinedActivities && input.combinedActivities.length > 0
              ? input.combinedActivities
              : resolvedActivities,
          ),
          combinedGrades: toSharedGrades(
            input.combinedGrades && Object.keys(input.combinedGrades).length > 0
              ? input.combinedGrades
              : resolvedGrades,
          ),
          combinedSessions: toSharedSessions(
            input.combinedSessions && input.combinedSessions.length > 0
              ? input.combinedSessions
              : resolvedSessions,
          ),
        }
      : shouldPreserveCombined && existingDoc
        ? {
            combinedStudents: existingDoc.combinedStudents || [],
            combinedChapters:
              existingDoc.combinedChapters && existingDoc.combinedChapters.length > 0
                ? existingDoc.combinedChapters
                : chaptersSnap,
            combinedActivities:
              existingDoc.combinedActivities && existingDoc.combinedActivities.length > 0
                ? existingDoc.combinedActivities
                : activitiesSnap,
            combinedGrades:
              existingDoc.combinedGrades && Object.keys(existingDoc.combinedGrades).length > 0
                ? existingDoc.combinedGrades
                : gradesSnap,
            combinedSessions:
              existingDoc.combinedSessions && existingDoc.combinedSessions.length > 0
                ? existingDoc.combinedSessions
                : sessionsSnap,
          }
        : {
            combinedStudents: [],
            combinedChapters: [],
            combinedActivities: [],
            combinedGrades: {},
            combinedSessions: [],
          };

    const ownerUid = (
      docExists ? existingOwnerUid : input.subject.createdBy || uid
    ).trim() || uid;

    const basePayload: SharedAcademicLink = {
      shortId,
      classId: input.schoolClass.id,
      subjectId: input.subject.id,
      ownerUid,
      enabled: Boolean(input.enabled),
      visibility: {
        attendance: Boolean(input.visibility.attendance),
        grades: Boolean(input.visibility.grades),
        susulan: showSusulan,
        combined: Boolean(input.visibility.combined),
        reportCard: showReportCard,
      },
      meta,
      students: studentsSnap,
      chapters: chaptersSnap,
      activities: activitiesSnap,
      activityDocsMeta,
      grades: gradesSnap,
      sessions: sessionsSnap,
      ...combinedPayload,
    };

    if (docExists) {
      await updateDoc(ref, {
        enabled: basePayload.enabled,
        visibility: basePayload.visibility,
        meta: basePayload.meta,
        students: basePayload.students,
        chapters: basePayload.chapters,
        activities: basePayload.activities,
        activityDocsMeta: basePayload.activityDocsMeta,
        grades: basePayload.grades,
        sessions: basePayload.sessions,
        combinedStudents: basePayload.combinedStudents,
        combinedChapters: basePayload.combinedChapters,
        combinedActivities: basePayload.combinedActivities,
        combinedGrades: basePayload.combinedGrades,
        combinedSessions: basePayload.combinedSessions,
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Berbagi Laporan', 'updateSharedAcademicLink', 1, path);
    } else {
      await setDoc(ref, {
        ...basePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Berbagi Laporan', 'createSharedAcademicLink', 1, path);
    }

    setCachedValue<SharedAcademicLink>(cacheKey, basePayload, CACHE_TTL.SHARED_LINK, 1);
    invalidateCacheKey(`publicSharedLink:${shortId}`);

    // Backfill shortId onto subject doc if missing
    if (!input.subject.shortId || !SHORT_SHARE_ID_REGEX.test(input.subject.shortId)) {
      try {
        await updateDoc(doc(db, 'classes', input.schoolClass.id, 'subjects', input.subject.id), {
          shortId,
          updatedAt: serverTimestamp(),
        });
        trackFirestoreWrite(
          'Kelas & Mapel',
          'backfillSubjectShortId',
          1,
          `classes/${input.schoolClass.id}/subjects/${input.subject.id}`,
        );
        patchCachedByPrefix<Subject[]>(`subjects:${input.schoolClass.id}:`, (prev) =>
          prev.map((s) => (s.id === input.subject.id ? { ...s, shortId } : s)),
        );
      } catch {
        // Non-fatal if teacher lacks update or already synced
      }
    }

    return basePayload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncActiveSharedAcademicLink(
  input: Omit<SaveSharedAcademicLinkInput, 'enabled' | 'visibility'>,
): Promise<void> {
  const shortId = resolveSubjectShortId(input.subject, input.schoolClass);
  try {
    // Hits cache (including negative cache for null/disabled), avoiding extra reads on every save
    const existing = await getSharedAcademicLink(shortId);
    if (!existing || !existing.enabled) return;
    await saveSharedAcademicLink({
      ...input,
      enabled: true,
      visibility: {
        attendance: Boolean(existing.visibility?.attendance),
        grades: Boolean(existing.visibility?.grades),
        susulan: existing.visibility?.susulan !== false,
        combined: Boolean(existing.visibility?.combined),
        reportCard: existing.visibility?.reportCard !== false,
      },
      reportFormatId:
        input.reportFormatId || input.subject.reportFormatId || existing.meta?.reportFormatId,
      nonTestSource: input.nonTestSource || input.subject.nonTestSource || existing.meta?.nonTestSource,
      nonTestActivityIds:
        input.nonTestActivityIds !== undefined
          ? input.nonTestActivityIds
          : input.subject.nonTestActivityIds !== undefined
            ? input.subject.nonTestActivityIds
            : existing.meta?.nonTestActivityIds,
      weights: input.weights || existing.meta?.weights,
    });
  } catch {
    // Silent background sync: never interrupt user save workflow
  }
}

export async function updateSubjectNonTestSource(
  schoolClass: SchoolClass,
  subject: Subject,
  nonTestSource: NonTestSourceType,
  nonTestActivityIds?: string[],
): Promise<void> {
  const cleanActivityIds =
    nonTestActivityIds !== undefined
      ? Array.from(
          new Set(
            nonTestActivityIds
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim().slice(0, 128)),
          ),
        ).slice(0, 100)
      : undefined;

  try {
    const subjRef = doc(db, 'classes', schoolClass.id, 'subjects', subject.id);
    const subjectPatch: Record<string, unknown> = {
      nonTestSource,
      updatedAt: serverTimestamp(),
    };
    if (cleanActivityIds !== undefined) {
      subjectPatch.nonTestActivityIds = cleanActivityIds;
    }
    await updateDoc(subjRef, subjectPatch);
    trackFirestoreWrite('Kelas & Mapel', 'updateSubjectNonTestSource', 1, subjRef.path);
    patchCachedByPrefix<Subject[]>(`subjects:${schoolClass.id}:`, (prev) =>
      prev.map((s) =>
        s.id === subject.id
          ? {
              ...s,
              nonTestSource,
              ...(cleanActivityIds !== undefined ? { nonTestActivityIds: cleanActivityIds } : {}),
            }
          : s,
      ),
    );
  } catch {
    // Non-fatal if teacher lacks permission on subject doc
  }

  try {
    const shortId = resolveSubjectShortId(subject, schoolClass);
    const existingLink = await getSharedAcademicLink(shortId);
    const needsSessionBackfill =
      Boolean(existingLink?.enabled) &&
      (existingLink?.sessions?.length ?? 0) === 0;
    const prevIdsSig = JSON.stringify(existingLink?.meta?.nonTestActivityIds ?? null);
    const nextIds =
      cleanActivityIds !== undefined ? cleanActivityIds : existingLink?.meta?.nonTestActivityIds;
    const nextIdsSig = JSON.stringify(nextIds ?? null);
    if (
      existingLink &&
      (existingLink.meta?.nonTestSource !== nonTestSource ||
        prevIdsSig !== nextIdsSig ||
        needsSessionBackfill)
    ) {
      const nextMeta: SharedReportMeta = {
        ...existingLink.meta,
        nonTestSource,
        ...(nextIds !== undefined ? { nonTestActivityIds: nextIds } : {}),
      };
      const updatePatch: Record<string, unknown> = {
        meta: nextMeta,
        updatedAt: serverTimestamp(),
      };
      let updatedSessions = existingLink.sessions;
      let updatedCombinedSessions = existingLink.combinedSessions;
      if (needsSessionBackfill) {
        const freshSessions = await listAttendanceSessions(schoolClass.id, subject.id);
        if (freshSessions.length > 0) {
          updatedSessions = toSharedSessions(freshSessions);
          updatePatch.sessions = updatedSessions;
          if (
            (existingLink.combinedStudents?.length ?? 0) > 0 &&
            (existingLink.combinedSessions?.length ?? 0) === 0
          ) {
            updatedCombinedSessions = updatedSessions;
            updatePatch.combinedSessions = updatedCombinedSessions;
          }
        }
      }
      const linkRef = doc(db, 'sharedAcademicLinks', shortId);
      await updateDoc(linkRef, updatePatch);
      trackFirestoreWrite('Berbagi Laporan', 'syncSharedLinkNonTestSource', 1, linkRef.path);
      setCachedValue<SharedAcademicLink>(
        `sharedLink:${shortId}`,
        {
          ...existingLink,
          meta: nextMeta,
          sessions: updatedSessions,
          combinedSessions: updatedCombinedSessions,
        },
        CACHE_TTL.SHARED_LINK,
        1,
      );
      invalidateCacheKey(`publicSharedLink:${shortId}`);
    }
  } catch {
    // Non-fatal silent sync
  }
}

export async function updateSubjectReportFormatId(
  schoolClass: SchoolClass,
  subject: Subject,
  reportFormatId: string,
): Promise<void> {
  const cleanId = reportFormatId.trim().slice(0, 128);
  if (!cleanId) return;

  try {
    const subjRef = doc(db, 'classes', schoolClass.id, 'subjects', subject.id);
    await updateDoc(subjRef, {
      reportFormatId: cleanId,
      updatedAt: serverTimestamp(),
    });
    trackFirestoreWrite('Kelas & Mapel', 'updateSubjectReportFormatId', 1, subjRef.path);
    patchCachedByPrefix<Subject[]>(`subjects:${schoolClass.id}:`, (prev) =>
      prev.map((s) => (s.id === subject.id ? { ...s, reportFormatId: cleanId } : s)),
    );
  } catch {
    // Non-fatal if teacher lacks permission on subject doc
  }

  try {
    const shortId = resolveSubjectShortId(subject, schoolClass);
    const existingLink = await getSharedAcademicLink(shortId);
    if (existingLink && existingLink.meta?.reportFormatId !== cleanId) {
      const nextMeta: SharedReportMeta = {
        ...existingLink.meta,
        reportFormatId: cleanId,
      };
      const linkRef = doc(db, 'sharedAcademicLinks', shortId);
      await updateDoc(linkRef, {
        meta: nextMeta,
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Berbagi Laporan', 'syncSharedLinkReportFormat', 1, linkRef.path);
      setCachedValue<SharedAcademicLink>(
        `sharedLink:${shortId}`,
        { ...existingLink, meta: nextMeta },
        CACHE_TTL.SHARED_LINK,
        1,
      );
      invalidateCacheKey(`publicSharedLink:${shortId}`);
    }
  } catch {
    // Non-fatal silent sync
  }
}

export async function ensureSubjectTeacherDisplayName(
  schoolClass: SchoolClass,
  subject: Subject,
  latestDisplayName: string,
): Promise<boolean> {
  const cleanName = latestDisplayName.trim().slice(0, FIELD_LIMITS.displayNameMax);
  if (!cleanName || (subject.teacherName || '').trim() === cleanName) {
    return false;
  }

  let updated = false;
  try {
    const subjRef = doc(db, 'classes', schoolClass.id, 'subjects', subject.id);
    await updateDoc(subjRef, {
      teacherName: cleanName,
      updatedAt: serverTimestamp(),
    });
    trackFirestoreWrite('Kelas & Mapel', 'ensureSubjectTeacherDisplayName', 1, subjRef.path);
    patchCachedByPrefix<Subject[]>(`subjects:${schoolClass.id}:`, (prev) =>
      prev.map((s) => (s.id === subject.id ? { ...s, teacherName: cleanName } : s)),
    );
    updated = true;
  } catch {
    // Non-fatal if user lacks update permissions on the subject
  }

  try {
    const shortId = resolveSubjectShortId(subject, schoolClass);
    const existingLink = await getSharedAcademicLink(shortId);
    if (existingLink && (existingLink.meta?.teacherName || '').trim() !== cleanName) {
      const nextMeta: SharedReportMeta = {
        ...existingLink.meta,
        teacherName: cleanName,
      };
      const linkRef = doc(db, 'sharedAcademicLinks', shortId);
      await updateDoc(linkRef, {
        meta: nextMeta,
        updatedAt: serverTimestamp(),
      });
      trackFirestoreWrite('Berbagi Laporan', 'ensureSharedLinkTeacherName', 1, linkRef.path);
      setCachedValue<SharedAcademicLink>(
        `sharedLink:${shortId}`,
        { ...existingLink, meta: nextMeta },
        CACHE_TTL.SHARED_LINK,
        1,
      );
      invalidateCacheKey(`publicSharedLink:${shortId}`);
      updated = true;
    }
  } catch {
    // Non-fatal silent sync
  }

  return updated;
}

// ==================== EXAM & REMEDIAL SCHEDULE SETTINGS ====================

const EXAM_REMEDIAL_SETTING_DOC_ID = 'exam_remedial_schedule';
const EXAM_REMEDIAL_CACHE_KEY = 'academicSettings:exam_remedial_schedule';
const EXAM_REMEDIAL_LOCAL_STORAGE_KEY = 'siakad_cache_exam_remedial_schedule';

export const DEFAULT_EXAM_REMEDIAL_SETTINGS: ExamRemedialSettings = {
  id: EXAM_REMEDIAL_SETTING_DOC_ID,
  enabled: false,
  midExamStartDate: '',
  midExamEndDate: '',
  semExamStartDate: '',
  semExamEndDate: '',
  updatedBy: '',
};

function sanitizeOptionalIsoDateStr(val?: string | null): string {
  const s = (val || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function sanitizeExamRemedialSettings(
  raw: Partial<ExamRemedialSettings> | null | undefined,
): ExamRemedialSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_EXAM_REMEDIAL_SETTINGS };
  }
  return {
    id: EXAM_REMEDIAL_SETTING_DOC_ID,
    enabled: Boolean(raw.enabled),
    midExamStartDate: sanitizeOptionalIsoDateStr(raw.midExamStartDate),
    midExamEndDate: sanitizeOptionalIsoDateStr(raw.midExamEndDate),
    semExamStartDate: sanitizeOptionalIsoDateStr(raw.semExamStartDate),
    semExamEndDate: sanitizeOptionalIsoDateStr(raw.semExamEndDate),
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : '',
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

function readLocalExamRemedialSettings(): ExamRemedialSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_EXAM_REMEDIAL_SETTINGS };
  try {
    const raw = window.localStorage.getItem(EXAM_REMEDIAL_LOCAL_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_EXAM_REMEDIAL_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ExamRemedialSettings>;
    return sanitizeExamRemedialSettings(parsed);
  } catch {
    return { ...DEFAULT_EXAM_REMEDIAL_SETTINGS };
  }
}

function writeLocalExamRemedialSettings(settings: ExamRemedialSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      EXAM_REMEDIAL_LOCAL_STORAGE_KEY,
      JSON.stringify({
        id: EXAM_REMEDIAL_SETTING_DOC_ID,
        enabled: settings.enabled,
        midExamStartDate: settings.midExamStartDate,
        midExamEndDate: settings.midExamEndDate,
        semExamStartDate: settings.semExamStartDate,
        semExamEndDate: settings.semExamEndDate,
        updatedBy: settings.updatedBy || '',
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

export async function getExamRemedialSettings(
  forceRefresh = false,
): Promise<ExamRemedialSettings> {
  const path = `academicSettings/${EXAM_REMEDIAL_SETTING_DOC_ID}`;
  return getOrFetchCached<ExamRemedialSettings>({
    key: EXAM_REMEDIAL_CACHE_KEY,
    ttlMs: CACHE_TTL.MASTER_CATALOG,
    feature: 'Penilaian',
    operation: 'getExamRemedialSettings',
    forceRefresh,
    fetcher: async () => {
      try {
        const ref = doc(db, 'academicSettings', EXAM_REMEDIAL_SETTING_DOC_ID);
        const snap = await getDocResilient(ref);
        trackFirestoreRead('Penilaian', 'getExamRemedialSettings', 1, path);
        const resolved = snap.exists()
          ? sanitizeExamRemedialSettings(snap.data() as Partial<ExamRemedialSettings>)
          : { ...DEFAULT_EXAM_REMEDIAL_SETTINGS };
        writeLocalExamRemedialSettings(resolved);
        return resolved;
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          throw err;
        }
        handleFirestoreError(err, OperationType.GET, path);
      }
    },
    onError: (err) => {
      if (isFirestoreOfflineError(err)) {
        reportNetworkFailure();
        return {
          handled: true,
          value: readLocalExamRemedialSettings(),
          cacheable: false,
        };
      }
      return { handled: false };
    },
  });
}

export async function saveExamRemedialSettings(payload: {
  enabled: boolean;
  midExamStartDate: string;
  midExamEndDate: string;
  semExamStartDate: string;
  semExamEndDate: string;
}): Promise<ExamRemedialSettings> {
  const uid = requireUid();
  const path = `academicSettings/${EXAM_REMEDIAL_SETTING_DOC_ID}`;
  const ref = doc(db, 'academicSettings', EXAM_REMEDIAL_SETTING_DOC_ID);

  const midStart = sanitizeOptionalIsoDateStr(payload.midExamStartDate);
  const midEnd = sanitizeOptionalIsoDateStr(payload.midExamEndDate);
  const semStart = sanitizeOptionalIsoDateStr(payload.semExamStartDate);
  const semEnd = sanitizeOptionalIsoDateStr(payload.semExamEndDate);

  const midComplete = Boolean(midStart && midEnd);
  const midIncomplete = Boolean(midStart) !== Boolean(midEnd);
  const semComplete = Boolean(semStart && semEnd);
  const semIncomplete = Boolean(semStart) !== Boolean(semEnd);

  if (midIncomplete) {
    throw new Error('Lengkapi kedua tanggal UTS (mulai dan selesai) atau kosongkan keduanya.');
  }
  if (midComplete && midEnd < midStart) {
    throw new Error('Tanggal selesai UTS tidak boleh lebih awal dari tanggal mulai UTS.');
  }
  if (semIncomplete) {
    throw new Error('Lengkapi kedua tanggal UAS (mulai dan selesai) atau kosongkan keduanya.');
  }
  if (semComplete && semEnd < semStart) {
    throw new Error('Tanggal selesai UAS tidak boleh lebih awal dari tanggal mulai UAS.');
  }
  if (Boolean(payload.enabled) && !midComplete && !semComplete) {
    throw new Error(
      'Paket Asesmen Susulan & Remedial hanya dapat diaktifkan jika minimal satu rentang tanggal valid (UTS atau UAS) telah diisi lengkap.',
    );
  }

  const cleanData = {
    enabled: Boolean(payload.enabled),
    midExamStartDate: midStart,
    midExamEndDate: midEnd,
    semExamStartDate: semStart,
    semExamEndDate: semEnd,
    updatedBy: uid,
  };

  try {
    const existingSnap = await getDoc(ref);
    trackFirestoreRead('Penilaian', 'checkExamRemedialSettings', 1, path);

    if (existingSnap.exists()) {
      await updateDoc(ref, {
        ...cleanData,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...cleanData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    trackFirestoreWrite('Penilaian', 'saveExamRemedialSettings', 1, path);

    const saved: ExamRemedialSettings = {
      id: EXAM_REMEDIAL_SETTING_DOC_ID,
      ...cleanData,
    };
    setCachedValue<ExamRemedialSettings>(
      EXAM_REMEDIAL_CACHE_KEY,
      saved,
      CACHE_TTL.MASTER_CATALOG,
      1,
    );
    writeLocalExamRemedialSettings(saved);
    return saved;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ==================== ADMIN GRADING POLICY SETTINGS ====================

const GRADING_POLICY_SETTING_DOC_ID = 'grading_policy';
const GRADING_POLICY_CACHE_KEY = 'academicSettings:grading_policy';
const GRADING_POLICY_LOCAL_STORAGE_KEY = 'siakad_cache_grading_policy';
let gradingPolicySaveVersion = 0;

export const DEFAULT_GRADING_POLICY_SETTINGS: GradingPolicySettings = {
  id: GRADING_POLICY_SETTING_DOC_ID,
  lockEnabled: true,
  maxLateDays: 3,
  lateDayMaxScores: [90, 85, 80],
  lateDay1MaxScore: 90,
  lateDay2MaxScore: 85,
  lateDay3MaxScore: 80,
  susulanMinScore: 75,
  susulanMaxScore: 80,
  remedialMaxScore: 75,
  updatedBy: '',
};

export function getCachedGradingPolicySettings(): GradingPolicySettings | null {
  const cached = getCachedValue<GradingPolicySettings>(GRADING_POLICY_CACHE_KEY);
  return cached.hit ? cached.value : null;
}

function sanitizePolicyScore(val: unknown, fallback: number): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.min(100, Math.max(0, num)) * 10) / 10;
}

function sanitizePolicyMaxLateDays(val: unknown, fallback = 3): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(30, Math.max(1, Math.round(num)));
}

function sanitizeLateDayMaxScoresArray(
  rawScores: unknown,
  maxLateDays: number,
  legacyFallbacks: [number, number, number],
): number[] {
  const arr = Array.isArray(rawScores) ? rawScores : [];
  const result: number[] = [];
  for (let i = 0; i < maxLateDays; i++) {
    if (i < arr.length && Number.isFinite(Number(arr[i]))) {
      result.push(sanitizePolicyScore(arr[i], legacyFallbacks[i] ?? 75));
    } else if (i < legacyFallbacks.length) {
      result.push(legacyFallbacks[i]);
    } else {
      const prev = result[i - 1] ?? 80;
      result.push(Math.max(0, Math.round((prev - 5) * 10) / 10));
    }
  }
  return result;
}

function sanitizeGradingPolicySettings(
  raw: Partial<GradingPolicySettings> | null | undefined,
): GradingPolicySettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_GRADING_POLICY_SETTINGS,
      lateDayMaxScores: [...DEFAULT_GRADING_POLICY_SETTINGS.lateDayMaxScores],
    };
  }
  const legacyDefaults: [number, number, number] = [
    sanitizePolicyScore(raw.lateDay1MaxScore, DEFAULT_GRADING_POLICY_SETTINGS.lateDay1MaxScore),
    sanitizePolicyScore(raw.lateDay2MaxScore, DEFAULT_GRADING_POLICY_SETTINGS.lateDay2MaxScore),
    sanitizePolicyScore(raw.lateDay3MaxScore, DEFAULT_GRADING_POLICY_SETTINGS.lateDay3MaxScore),
  ];
  const inferredDays =
    Array.isArray(raw.lateDayMaxScores) && raw.lateDayMaxScores.length > 0
      ? raw.lateDayMaxScores.length
      : DEFAULT_GRADING_POLICY_SETTINGS.maxLateDays;
  const maxLateDays = sanitizePolicyMaxLateDays(
    raw.maxLateDays !== undefined ? raw.maxLateDays : inferredDays,
    DEFAULT_GRADING_POLICY_SETTINGS.maxLateDays,
  );
  const lateDayMaxScores = sanitizeLateDayMaxScoresArray(
    raw.lateDayMaxScores,
    maxLateDays,
    legacyDefaults,
  );
  const lastLateScore = lateDayMaxScores[lateDayMaxScores.length - 1] ?? 80;
  const susulanMinScore = sanitizePolicyScore(
    raw.susulanMinScore,
    DEFAULT_GRADING_POLICY_SETTINGS.susulanMinScore,
  );
  const susulanMaxScore = Math.max(
    susulanMinScore,
    sanitizePolicyScore(raw.susulanMaxScore, DEFAULT_GRADING_POLICY_SETTINGS.susulanMaxScore),
  );
  return {
    id: GRADING_POLICY_SETTING_DOC_ID,
    lockEnabled:
      typeof raw.lockEnabled === 'boolean'
        ? raw.lockEnabled
        : DEFAULT_GRADING_POLICY_SETTINGS.lockEnabled,
    maxLateDays,
    lateDayMaxScores,
    lateDay1MaxScore: lateDayMaxScores[0] ?? legacyDefaults[0],
    lateDay2MaxScore: lateDayMaxScores[1] ?? lastLateScore,
    lateDay3MaxScore: lateDayMaxScores[2] ?? lastLateScore,
    susulanMinScore,
    susulanMaxScore,
    remedialMaxScore: sanitizePolicyScore(
      raw.remedialMaxScore,
      DEFAULT_GRADING_POLICY_SETTINGS.remedialMaxScore,
    ),
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : '',
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

function readLocalGradingPolicySettings(): GradingPolicySettings {
  if (typeof window === 'undefined') {
    return sanitizeGradingPolicySettings(null);
  }
  try {
    const raw = window.localStorage.getItem(GRADING_POLICY_LOCAL_STORAGE_KEY);
    if (!raw) return sanitizeGradingPolicySettings(null);
    return sanitizeGradingPolicySettings(JSON.parse(raw) as Partial<GradingPolicySettings>);
  } catch {
    return sanitizeGradingPolicySettings(null);
  }
}

function writeLocalGradingPolicySettings(settings: GradingPolicySettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      GRADING_POLICY_LOCAL_STORAGE_KEY,
      JSON.stringify({
        id: GRADING_POLICY_SETTING_DOC_ID,
        lockEnabled: settings.lockEnabled,
        maxLateDays: settings.maxLateDays,
        lateDayMaxScores: settings.lateDayMaxScores,
        lateDay1MaxScore: settings.lateDay1MaxScore,
        lateDay2MaxScore: settings.lateDay2MaxScore,
        lateDay3MaxScore: settings.lateDay3MaxScore,
        susulanMinScore: settings.susulanMinScore,
        susulanMaxScore: settings.susulanMaxScore,
        remedialMaxScore: settings.remedialMaxScore,
        updatedBy: settings.updatedBy || '',
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

export async function getGradingPolicySettings(
  forceRefresh = false,
): Promise<GradingPolicySettings> {
  const path = `academicSettings/${GRADING_POLICY_SETTING_DOC_ID}`;
  const versionAtStart = gradingPolicySaveVersion;
  return getOrFetchCached<GradingPolicySettings>({
    key: GRADING_POLICY_CACHE_KEY,
    ttlMs: CACHE_TTL.MASTER_CATALOG,
    feature: 'Penilaian',
    operation: 'getGradingPolicySettings',
    forceRefresh,
    fetcher: async () => {
      try {
        const ref = doc(db, 'academicSettings', GRADING_POLICY_SETTING_DOC_ID);
        const snap = await getDocResilient(ref);
        trackFirestoreRead('Penilaian', 'getGradingPolicySettings', 1, path);

        // If a newer save completed while this read was in flight, never overwrite with stale data
        if (gradingPolicySaveVersion !== versionAtStart) {
          const fresher = getCachedValue<GradingPolicySettings>(GRADING_POLICY_CACHE_KEY);
          if (fresher.hit) {
            return fresher.value;
          }
        }

        const resolved = snap.exists()
          ? sanitizeGradingPolicySettings(snap.data() as Partial<GradingPolicySettings>)
          : sanitizeGradingPolicySettings(null);
        writeLocalGradingPolicySettings(resolved);
        return resolved;
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          throw err;
        }
        handleFirestoreError(err, OperationType.GET, path);
      }
    },
    onError: (err) => {
      if (isFirestoreOfflineError(err)) {
        reportNetworkFailure();
        return {
          handled: true,
          value: readLocalGradingPolicySettings(),
          cacheable: false,
        };
      }
      return { handled: false };
    },
  });
}

export async function saveGradingPolicySettings(payload: {
  lockEnabled: boolean;
  maxLateDays: number;
  lateDayMaxScores: number[];
  susulanMinScore: number;
  susulanMaxScore: number;
  remedialMaxScore: number;
}): Promise<GradingPolicySettings> {
  const uid = requireUid();
  const path = `academicSettings/${GRADING_POLICY_SETTING_DOC_ID}`;
  const ref = doc(db, 'academicSettings', GRADING_POLICY_SETTING_DOC_ID);

  const susulanMinScore = sanitizePolicyScore(
    payload.susulanMinScore,
    DEFAULT_GRADING_POLICY_SETTINGS.susulanMinScore,
  );
  const susulanMaxScore = sanitizePolicyScore(
    payload.susulanMaxScore,
    DEFAULT_GRADING_POLICY_SETTINGS.susulanMaxScore,
  );
  if (susulanMinScore > susulanMaxScore) {
    throw new Error(
      'Nilai minimal asesmen susulan tidak boleh lebih besar dari nilai maksimalnya.',
    );
  }

  const maxLateDays = sanitizePolicyMaxLateDays(
    payload.maxLateDays,
    DEFAULT_GRADING_POLICY_SETTINGS.maxLateDays,
  );
  const lateDayMaxScores = sanitizeLateDayMaxScoresArray(
    payload.lateDayMaxScores,
    maxLateDays,
    [
      DEFAULT_GRADING_POLICY_SETTINGS.lateDay1MaxScore,
      DEFAULT_GRADING_POLICY_SETTINGS.lateDay2MaxScore,
      DEFAULT_GRADING_POLICY_SETTINGS.lateDay3MaxScore,
    ],
  );
  const lastLateScore = lateDayMaxScores[lateDayMaxScores.length - 1] ?? 80;

  const cleanData = {
    lockEnabled: Boolean(payload.lockEnabled),
    maxLateDays,
    lateDayMaxScores,
    lateDay1MaxScore: lateDayMaxScores[0] ?? DEFAULT_GRADING_POLICY_SETTINGS.lateDay1MaxScore,
    lateDay2MaxScore: lateDayMaxScores[1] ?? lastLateScore,
    lateDay3MaxScore: lateDayMaxScores[2] ?? lastLateScore,
    susulanMinScore,
    susulanMaxScore,
    remedialMaxScore: sanitizePolicyScore(
      payload.remedialMaxScore,
      DEFAULT_GRADING_POLICY_SETTINGS.remedialMaxScore,
    ),
    updatedBy: uid,
  };

  try {
    const existingSnap = await getDoc(ref);
    trackFirestoreRead('Penilaian', 'checkGradingPolicySettings', 1, path);

    if (existingSnap.exists()) {
      await updateDoc(ref, {
        ...cleanData,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...cleanData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    trackFirestoreWrite('Penilaian', 'saveGradingPolicySettings', 1, path);

    gradingPolicySaveVersion += 1;
    const saved: GradingPolicySettings = {
      id: GRADING_POLICY_SETTING_DOC_ID,
      ...cleanData,
      createdAt: existingSnap.exists()
        ? (existingSnap.data() as Partial<GradingPolicySettings>).createdAt
        : undefined,
    };
    setCachedValue<GradingPolicySettings>(
      GRADING_POLICY_CACHE_KEY,
      saved,
      CACHE_TTL.MASTER_CATALOG,
      1,
    );
    writeLocalGradingPolicySettings(saved);
    return saved;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ==================== EXCEL EXPORT HISTORY & FAVORITES (PER USER) ====================

export async function listExcelExportHistory(
  forceRefresh = false,
): Promise<ExcelExportHistoryEntry[]> {
  const uid = requireUid();
  const path = `users/${uid}/excelExportHistory`;
  return getOrFetchCached({
    key: `excelExportHistory:${uid}`,
    ttlMs: CACHE_TTL.EXCEL_FORMATS,
    feature: 'Ekspor Excel',
    operation: 'listExcelExportHistory',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, 'users', uid, 'excelExportHistory'),
          where('userId', '==', uid),
          limit(50),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Ekspor Excel', 'listExcelExportHistory', snap.size, path);
        return snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ExcelExportHistoryEntry, 'id'>),
          }))
          .sort((a, b) => (b.exportedAtIso || '').localeCompare(a.exportedAtIso || ''));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function addExcelExportHistoryEntry(input: {
  formatId: string;
  formatName: string;
  outputFileName: string;
  className: string;
  subjectName: string;
  sheetNames: string[];
  writtenCells: number;
  studentCount: number;
  nonTestSourceLabel: string;
}): Promise<ExcelExportHistoryEntry> {
  const uid = requireUid();
  const id = createClientId('xlh');
  const path = `users/${uid}/excelExportHistory/${id}`;
  const ref = doc(db, 'users', uid, 'excelExportHistory', id);
  const exportedAtIso = new Date().toISOString().slice(0, 40);

  const cleanSheetNames = (input.sheetNames || [])
    .map((s) => String(s || '').trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, 30);

  const payload = {
    userId: uid,
    formatId: String(input.formatId || '').trim().slice(0, 128),
    formatName: (String(input.formatName || 'Format Excel Sekolah').trim() || 'Format Excel Sekolah').slice(0, 140),
    outputFileName: (String(input.outputFileName || 'ekspor.xlsx').trim() || 'ekspor.xlsx').slice(0, 200),
    className: String(input.className || '').trim().slice(0, 100),
    subjectName: String(input.subjectName || '').trim().slice(0, 120),
    sheetNames: cleanSheetNames,
    writtenCells: Math.max(0, Math.min(1000000, Math.round(Number(input.writtenCells) || 0))),
    studentCount: Math.max(0, Math.min(1000, Math.round(Number(input.studentCount) || 0))),
    nonTestSourceLabel: String(input.nonTestSourceLabel || '').trim().slice(0, 120),
    exportedAtIso,
  };

  try {
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
    });
    trackFirestoreWrite('Ekspor Excel', 'addExcelExportHistoryEntry', 1, path);

    const entry: ExcelExportHistoryEntry = { id, ...payload };
    patchCachedValue<ExcelExportHistoryEntry[]>(`excelExportHistory:${uid}`, (prev) =>
      [entry, ...prev.filter((item) => item.id !== id)].slice(0, 50),
    );
    return entry;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteExcelExportHistoryEntry(entryId: string): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/excelExportHistory/${entryId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'excelExportHistory', entryId));
    trackFirestoreDelete('Ekspor Excel', 'deleteExcelExportHistoryEntry', 1, path);
    patchCachedValue<ExcelExportHistoryEntry[]>(`excelExportHistory:${uid}`, (prev) =>
      prev.filter((item) => item.id !== entryId),
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function clearExcelExportHistory(entryIds: string[]): Promise<void> {
  if (entryIds.length === 0) return;
  const uid = requireUid();
  const path = `users/${uid}/excelExportHistory`;
  try {
    const batch = writeBatch(db);
    entryIds.slice(0, 100).forEach((entryId) => {
      batch.delete(doc(db, 'users', uid, 'excelExportHistory', entryId));
    });
    await batch.commit();
    trackFirestoreDelete('Ekspor Excel', 'clearExcelExportHistory', Math.min(entryIds.length, 100), path);
    setCachedValue<ExcelExportHistoryEntry[]>(
      `excelExportHistory:${uid}`,
      [],
      CACHE_TTL.EXCEL_FORMATS,
      0,
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listExcelExportFavorites(
  forceRefresh = false,
): Promise<ExcelExportFavorite[]> {
  const uid = requireUid();
  const path = `users/${uid}/excelExportFavorites`;
  return getOrFetchCached({
    key: `excelExportFavorites:${uid}`,
    ttlMs: CACHE_TTL.EXCEL_FORMATS,
    feature: 'Ekspor Excel',
    operation: 'listExcelExportFavorites',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, 'users', uid, 'excelExportFavorites'),
          where('userId', '==', uid),
          limit(50),
        );
        const snap = await getDocs(q);
        trackFirestoreRead('Ekspor Excel', 'listExcelExportFavorites', snap.size, path);
        return snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ExcelExportFavorite, 'id'>),
          }))
          .sort((a, b) => a.formatName.localeCompare(b.formatName, 'id'));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

export async function toggleExcelExportFavorite(input: {
  formatId: string;
  formatName: string;
  fileName: string;
  currentlyFavorited: boolean;
}): Promise<boolean> {
  const uid = requireUid();
  const formatId = String(input.formatId || '').trim().slice(0, 128);
  if (!formatId) return false;
  const path = `users/${uid}/excelExportFavorites/${formatId}`;
  const ref = doc(db, 'users', uid, 'excelExportFavorites', formatId);

  try {
    if (input.currentlyFavorited) {
      await deleteDoc(ref);
      trackFirestoreDelete('Ekspor Excel', 'removeExcelExportFavorite', 1, path);
      patchCachedValue<ExcelExportFavorite[]>(`excelExportFavorites:${uid}`, (prev) =>
        prev.filter((item) => item.formatId !== formatId),
      );
      return false;
    }

    const payload = {
      userId: uid,
      formatId,
      formatName: (String(input.formatName || 'Format Excel Sekolah').trim() || 'Format Excel Sekolah').slice(0, 140),
      fileName: String(input.fileName || '').trim().slice(0, 160),
    };
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    trackFirestoreWrite('Ekspor Excel', 'addExcelExportFavorite', 1, path);
    const saved: ExcelExportFavorite = { id: formatId, ...payload };
    patchCachedValue<ExcelExportFavorite[]>(`excelExportFavorites:${uid}`, (prev) =>
      [...prev.filter((item) => item.formatId !== formatId), saved].sort((a, b) =>
        a.formatName.localeCompare(b.formatName, 'id'),
      ),
    );
    return true;
  } catch (err) {
    handleFirestoreError(err, input.currentlyFavorited ? OperationType.DELETE : OperationType.CREATE, path);
  }
}

// ==================== GRADING LOCK OVERRIDES (TEMPORARY TEACHER UNLOCK) ====================

const GRADING_LOCK_OVERRIDES_COLLECTION = 'gradingLockOverrides';
const GRADING_LOCK_OVERRIDES_CACHE_TTL_MS = 60_000;

export interface LockedAssessmentItem {
  key: string; // `${classId}::${subjectId}::${activityId}`
  teacherEmail: string;
  teacherName: string;
  classId: string;
  className: string;
  academicYear: string;
  semester?: AcademicSemester;
  subjectId: string;
  subjectName: string;
  chapterTitle?: string;
  activity: LearningActivity;
  daysLate: number;
  maxLateDays: number;
  assessmentKindLabel: string;
  deadlineDateIso: string;
}

export interface LockedTeacherAssessmentsGroup {
  teacherEmail: string;
  teacherName: string;
  teacherRole: StaffRole;
  nip: string;
  assessments: LockedAssessmentItem[];
}

export async function listGradingLockOverridesForTeacher(
  teacherEmail: string,
  forceRefresh = false,
): Promise<GradingLockOverride[]> {
  const emailNorm = (teacherEmail || '').trim().toLowerCase();
  if (!emailNorm) return [];
  const path = GRADING_LOCK_OVERRIDES_COLLECTION;

  return getOrFetchCached<GradingLockOverride[]>({
    key: `gradingLockOverrides:teacher:${emailNorm}`,
    ttlMs: GRADING_LOCK_OVERRIDES_CACHE_TTL_MS,
    feature: 'Penilaian',
    operation: 'listGradingLockOverridesForTeacher',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(
          collection(db, path),
          where('teacherEmail', '==', emailNorm),
          limit(100),
        );
        const snap = await getDocsResilient(q);
        trackFirestoreRead('Penilaian', 'listGradingLockOverridesForTeacher', snap.size, path);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<GradingLockOverride, 'id'>) }))
          .sort((a, b) => b.expiresAtMs - a.expiresAtMs);
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          throw err;
        }
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
    onError: (err) => {
      if (isFirestoreOfflineError(err)) {
        reportNetworkFailure();
        return { handled: true, value: [], cacheable: false };
      }
      return { handled: false };
    },
  });
}

export async function listAllGradingLockOverrides(
  forceRefresh = false,
): Promise<GradingLockOverride[]> {
  const path = GRADING_LOCK_OVERRIDES_COLLECTION;
  return getOrFetchCached({
    key: 'gradingLockOverrides:all',
    ttlMs: GRADING_LOCK_OVERRIDES_CACHE_TTL_MS,
    feature: 'Penilaian',
    operation: 'listAllGradingLockOverrides',
    forceRefresh,
    fetcher: async () => {
      try {
        const q = query(collection(db, path), limit(250));
        const snap = await getDocs(q);
        trackFirestoreRead('Penilaian', 'listAllGradingLockOverrides', snap.size, path);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<GradingLockOverride, 'id'>) }))
          .sort((a, b) => b.expiresAtMs - a.expiresAtMs);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
  });
}

async function runInBatches<T, R>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const chunkResults = await Promise.all(chunk.map(worker));
    results.push(...chunkResults);
  }
  return results;
}

export async function listLockedTeacherAssessments(
  policy: GradingPolicySettings,
  forceRefresh = false,
): Promise<LockedTeacherAssessmentsGroup[]> {
  if (!policy.lockEnabled) {
    return [];
  }

  const [staffAccounts, allClasses] = await Promise.all([
    listStaffAccounts(forceRefresh),
    listClasses(null, true, forceRefresh),
  ]);

  const activeStaffByEmail = new Map<string, StaffAccount>();
  const activeStaffByName = new Map<string, StaffAccount[]>();
  staffAccounts.forEach((acc) => {
    if (!acc.active) return;
    const normEmail = (acc.email || '').trim().toLowerCase();
    if (normEmail) {
      activeStaffByEmail.set(normEmail, acc);
    }
    const normName = (acc.displayName || '').trim().toLowerCase();
    if (normName) {
      const arr = activeStaffByName.get(normName) || [];
      arr.push(acc);
      activeStaffByName.set(normName, arr);
    }
  });

  if (activeStaffByEmail.size === 0 || allClasses.length === 0) {
    return [];
  }

  const classSubjectsPairs = await runInBatches(allClasses, 8, async (cls) => {
    try {
      const subs = await listSubjects(cls.id, true, forceRefresh);
      return { cls, subs };
    } catch {
      return { cls, subs: [] as Subject[] };
    }
  });

  const matchedTargets: {
    staff: StaffAccount;
    cls: SchoolClass;
    sub: Subject;
  }[] = [];

  classSubjectsPairs.forEach(({ cls, subs }) => {
    subs.forEach((sub) => {
      const subEmail = (sub.teacherEmail || '').trim().toLowerCase();
      let matchedStaff = subEmail ? activeStaffByEmail.get(subEmail) : undefined;
      if (!matchedStaff && sub.teacherName) {
        const byName = activeStaffByName.get(sub.teacherName.trim().toLowerCase());
        if (byName && byName.length === 1) {
          matchedStaff = byName[0];
        }
      }
      if (matchedStaff) {
        matchedTargets.push({ staff: matchedStaff, cls, sub });
      }
    });
  });

  if (matchedTargets.length === 0) {
    return [];
  }

  const todayIso = getTodayIsoDate();
  const groupMap = new Map<string, LockedTeacherAssessmentsGroup>();

  await runInBatches(matchedTargets, 8, async ({ staff, cls, sub }) => {
    try {
      const acts = await listActivities(cls.id, sub.id, forceRefresh);
      const lockedEntries = acts
        .map((act) => ({
          act,
          // Evaluate strictly against the base grading policy (ignore existing overrides)
          // so locked assessments remain visible for granting/extending duration.
          st: evaluateActivityGradingPolicy(act, policy, todayIso, null),
        }))
        .filter(({ st }) => st.isLockedForTeacher);

      if (lockedEntries.length === 0) return;

      const chapterTitleById = new Map<string, string>();
      if (lockedEntries.some(({ act }) => Boolean(act.chapterId))) {
        try {
          const chapters = await listChapters(cls.id, sub.id, forceRefresh);
          chapters.forEach((ch) => {
            const label = formatBabText(ch.title || '').trim();
            if (label) {
              chapterTitleById.set(ch.id, label);
            }
          });
        } catch {
          // Ignore chapter lookup failure gracefully
        }
      }

      lockedEntries.forEach(({ act, st }) => {
        const normEmail = staff.email.trim().toLowerCase();
        let group = groupMap.get(normEmail);
        if (!group) {
          group = {
            teacherEmail: normEmail,
            teacherName: staff.displayName,
            teacherRole: staff.role,
            nip: staff.nip || '',
            assessments: [],
          };
          groupMap.set(normEmail, group);
        }

        group.assessments.push({
          key: `${cls.id}::${sub.id}::${act.id}`,
          teacherEmail: normEmail,
          teacherName: staff.displayName,
          classId: cls.id,
          className: cls.name,
          academicYear: cls.academicYear || '',
          semester: cls.semester,
          subjectId: sub.id,
          subjectName: sub.name,
          chapterTitle: act.chapterId ? chapterTitleById.get(act.chapterId) : undefined,
          activity: act,
          daysLate: st.daysLate,
          maxLateDays: st.maxLateDays,
          assessmentKindLabel: st.assessmentKindLabel,
          deadlineDateIso: st.deadlineDateIso,
        });
      });
    } catch {
      // Skip inaccessible subject silently
    }
  });

  const groups = Array.from(groupMap.values());
  groups.forEach((g) => {
    g.assessments.sort(
      (a, b) =>
        b.activity.date.localeCompare(a.activity.date) ||
        a.className.localeCompare(b.className, 'id') ||
        a.subjectName.localeCompare(b.subjectName, 'id'),
    );
  });
  groups.sort((a, b) => a.teacherName.localeCompare(b.teacherName, 'id'));
  return groups;
}

export async function grantGradingLockOverridesBatch(input: {
  items: LockedAssessmentItem[];
  durationMinutes: number;
  durationLabel: string;
  note?: string;
  grantedByName: string;
  grantedByEmail: string;
}): Promise<GradingLockOverride[]> {
  const uid = requireUid();
  if (!input.items || input.items.length === 0) {
    throw new Error('Pilih minimal satu asesmen terkunci terlebih dahulu.');
  }
  const durationMinutes = Math.round(Number(input.durationMinutes));
  if (!Number.isFinite(durationMinutes) || durationMinutes < 15 || durationMinutes > 43200) {
    throw new Error('Durasi izin edit harus antara 15 menit hingga 30 hari.');
  }

  const durationLabel = (input.durationLabel || `${durationMinutes} Menit`).trim().slice(0, 60);
  const note = (input.note || '').trim().slice(0, 240);
  const grantedByName = (input.grantedByName || 'Pengelola SIAKAD').trim().slice(0, 100);
  const grantedByEmail = (input.grantedByEmail || auth?.currentUser?.email || '')
    .trim()
    .toLowerCase()
    .slice(0, FIELD_LIMITS.emailMax);
  const expiresAtMs = Date.now() + durationMinutes * 60_000;

  const savedList: GradingLockOverride[] = [];

  for (const item of input.items) {
    const teacherEmail = item.teacherEmail.trim().toLowerCase().slice(0, FIELD_LIMITS.emailMax);
    const overrideId = buildDeterministicDocId('glo', [
      teacherEmail,
      item.classId,
      item.subjectId,
      item.activity.id,
    ]);
    const path = `${GRADING_LOCK_OVERRIDES_COLLECTION}/${overrideId}`;
    const ref = doc(db, GRADING_LOCK_OVERRIDES_COLLECTION, overrideId);

    const payload = {
      teacherEmail,
      teacherName: (item.teacherName || teacherEmail).trim().slice(0, FIELD_LIMITS.displayNameMax),
      classId: item.classId,
      className: (item.className || 'Kelas').trim().slice(0, FIELD_LIMITS.classNameMax),
      subjectId: item.subjectId,
      subjectName: (item.subjectName || 'Mata Pelajaran').trim().slice(0, FIELD_LIMITS.subjectNameMax),
      activityId: item.activity.id,
      activityTitle: (item.activity.title || 'Asesmen').trim().slice(0, FIELD_LIMITS.activityTitleMax),
      activityDate: item.activity.date,
      durationMinutes,
      durationLabel,
      expiresAtMs,
      active: true,
      grantedByUid: uid,
      grantedByName,
      grantedByEmail,
      note,
    };

    try {
      const existingSnap = await getDoc(ref);
      trackFirestoreRead('Penilaian', 'checkGradingLockOverride', 1, path);
      if (existingSnap.exists()) {
        await updateDoc(ref, {
          teacherName: payload.teacherName,
          className: payload.className,
          subjectName: payload.subjectName,
          activityTitle: payload.activityTitle,
          activityDate: payload.activityDate,
          durationMinutes: payload.durationMinutes,
          durationLabel: payload.durationLabel,
          expiresAtMs: payload.expiresAtMs,
          active: true,
          grantedByUid: payload.grantedByUid,
          grantedByName: payload.grantedByName,
          grantedByEmail: payload.grantedByEmail,
          note: payload.note,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      trackFirestoreWrite('Penilaian', 'grantGradingLockOverride', 1, path);
      savedList.push({ id: overrideId, ...payload });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }

  invalidateCachePrefix('gradingLockOverrides:');
  return savedList;
}

export async function revokeGradingLockOverride(overrideId: string): Promise<void> {
  requireUid();
  const path = `${GRADING_LOCK_OVERRIDES_COLLECTION}/${overrideId}`;
  try {
    await deleteDoc(doc(db, GRADING_LOCK_OVERRIDES_COLLECTION, overrideId));
    trackFirestoreDelete('Penilaian', 'revokeGradingLockOverride', 1, path);
    invalidateCachePrefix('gradingLockOverrides:');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateOwnStaffProfile(input: {
  email: string;
  displayName: string;
  nip: string;
  photoUrl: string;
  photoCloudinaryPublicId: string;
}): Promise<{
  displayName: string;
  nip: string;
  photoUrl: string;
  photoCloudinaryPublicId: string;
}> {
  requireUid();
  const emailNorm = input.email.trim().toLowerCase().slice(0, FIELD_LIMITS.emailMax);
  const path = `staffAccounts/${emailNorm}`;
  const ref = doc(db, 'staffAccounts', emailNorm);
  const cleanDisplayName = input.displayName.trim().slice(0, FIELD_LIMITS.displayNameMax);
  const cleanNip = input.nip.trim().slice(0, FIELD_LIMITS.nipMax);
  const rawPhotoUrl = (input.photoUrl || '').trim().slice(0, FIELD_LIMITS.photoUrlMax);
  const cleanPhotoUrl =
    !rawPhotoUrl || rawPhotoUrl.startsWith('https://res.cloudinary.com/') ? rawPhotoUrl : '';
  const cleanPhotoPublicId = cleanPhotoUrl
    ? (input.photoCloudinaryPublicId || '').trim().slice(0, FIELD_LIMITS.cloudinaryPublicIdMax)
    : '';

  try {
    await updateDoc(ref, {
      displayName: cleanDisplayName,
      nip: cleanNip,
      photoUrl: cleanPhotoUrl,
      photoCloudinaryPublicId: cleanPhotoPublicId,
      photoDataUrl: '',
      updatedAt: serverTimestamp(),
    });
    trackFirestoreWrite('Auth & Profil', 'updateOwnStaffProfile', 1, path);

    patchCachedValue<StaffAccount[]>('staffAccounts:all', (prev) =>
      prev.map((item) =>
        item.id === emailNorm
          ? {
              ...item,
              displayName: cleanDisplayName,
              nip: cleanNip,
              photoUrl: cleanPhotoUrl,
              photoCloudinaryPublicId: cleanPhotoPublicId,
              photoDataUrl: '',
            }
          : item,
      ),
    );
    invalidateCachePrefix('creatorDisplayMap:');
    if (cleanDisplayName) {
      void syncStaffDisplayNameToSharedLinks(emailNorm, cleanDisplayName);
    }
    return {
      displayName: cleanDisplayName,
      nip: cleanNip,
      photoUrl: cleanPhotoUrl,
      photoCloudinaryPublicId: cleanPhotoPublicId,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

const SYSTEM_NOTIFICATIONS_COLLECTION = 'systemNotifications';

function resolveNotificationTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'object' && value !== null) {
    const rec = value as { toMillis?: () => number; seconds?: number };
    if (typeof rec.toMillis === 'function') {
      return rec.toMillis();
    }
    if (typeof rec.seconds === 'number') {
      return rec.seconds * 1000;
    }
  }
  return 0;
}

export async function listSystemNotifications(params: {
  isAdmin: boolean;
  role: StaffRole;
  email: string;
  forceRefresh?: boolean;
}): Promise<SystemNotification[]> {
  requireUid();
  const emailNorm = (params.email || '').trim().toLowerCase();
  const cacheKey = `systemNotifications:${params.isAdmin ? 'admin' : `${params.role}:${emailNorm}`}`;
  const path = SYSTEM_NOTIFICATIONS_COLLECTION;

  return getOrFetchCached<SystemNotification[]>({
    key: cacheKey,
    ttlMs: 90_000,
    forceRefresh: Boolean(params.forceRefresh),
    feature: 'Notifikasi',
    operation: 'listSystemNotifications',
    fetcher: async () => {
      try {
        const colRef = collection(db, SYSTEM_NOTIFICATIONS_COLLECTION);
        if (params.isAdmin) {
          const snap = await getDocsResilient(query(colRef, limit(40)));
          trackFirestoreRead('Notifikasi', 'listSystemNotificationsAdmin', snap.size, path);
          return snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<SystemNotification, 'id'>) }))
            .sort(
              (a, b) =>
                resolveNotificationTimestampMs(b.createdAt) -
                resolveNotificationTimestampMs(a.createdAt),
            );
        }

        const queries = [
          getDocsResilient(query(colRef, where('targetAudience', '==', 'all'), limit(25))),
          getDocsResilient(query(colRef, where('targetAudience', '==', params.role), limit(20))),
          emailNorm
            ? getDocsResilient(
                query(
                  colRef,
                  where('targetAudience', '==', 'email'),
                  where('targetEmail', '==', emailNorm),
                  limit(15),
                ),
              )
            : Promise.resolve(null),
        ];

        const [allSnap, roleSnap, emailSnap] = await Promise.all(queries);
        const totalRead =
          (allSnap?.size || 0) + (roleSnap?.size || 0) + (emailSnap?.size || 0);
        trackFirestoreRead('Notifikasi', 'listSystemNotificationsStaff', totalRead, path);

        const merged = new Map<string, SystemNotification>();
        [allSnap, roleSnap, emailSnap].forEach((snap) => {
          snap?.docs.forEach((d) => {
            merged.set(d.id, {
              id: d.id,
              ...(d.data() as Omit<SystemNotification, 'id'>),
            });
          });
        });

        return Array.from(merged.values()).sort(
          (a, b) =>
            resolveNotificationTimestampMs(b.createdAt) -
            resolveNotificationTimestampMs(a.createdAt),
        );
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          throw err;
        }
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
    onError: (err) => {
      if (isFirestoreOfflineError(err)) {
        reportNetworkFailure();
        return { handled: true, value: [], cacheable: false };
      }
      return { handled: false };
    },
  });
}

export async function createSystemNotification(input: {
  title: string;
  message: string;
  category: NotificationCategory;
  targetAudience: NotificationTargetAudience;
  targetEmail?: string;
  senderEmail: string;
  senderName: string;
  senderRole: StaffRole;
}): Promise<SystemNotification> {
  const uid = requireUid();
  const id = createClientId('notif');
  const path = `${SYSTEM_NOTIFICATIONS_COLLECTION}/${id}`;
  const cleanTitle = input.title.trim().slice(0, FIELD_LIMITS.notificationTitleMax);
  const cleanMessage = input.message.trim().slice(0, FIELD_LIMITS.notificationMessageMax);
  const cleanTargetEmail =
    input.targetAudience === 'email'
      ? (input.targetEmail || '').trim().toLowerCase().slice(0, FIELD_LIMITS.emailMax)
      : '';
  const cleanSenderEmail = input.senderEmail.trim().toLowerCase().slice(0, FIELD_LIMITS.emailMax);
  const cleanSenderName = (input.senderName || cleanSenderEmail)
    .trim()
    .slice(0, FIELD_LIMITS.displayNameMax);

  const payload = {
    title: cleanTitle,
    message: cleanMessage,
    category: input.category,
    targetAudience: input.targetAudience,
    targetEmail: cleanTargetEmail,
    senderUid: uid,
    senderEmail: cleanSenderEmail,
    senderName: cleanSenderName,
    senderRole: input.senderRole,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, SYSTEM_NOTIFICATIONS_COLLECTION, id), payload);
    trackFirestoreWrite('Notifikasi', 'createSystemNotification', 1, path);
    invalidateCachePrefix('systemNotifications:');
    return {
      id,
      ...payload,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteSystemNotification(notificationId: string): Promise<void> {
  requireUid();
  const path = `${SYSTEM_NOTIFICATIONS_COLLECTION}/${notificationId}`;
  try {
    await deleteDoc(doc(db, SYSTEM_NOTIFICATIONS_COLLECTION, notificationId));
    trackFirestoreDelete('Notifikasi', 'deleteSystemNotification', 1, path);
    invalidateCachePrefix('systemNotifications:');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

function sanitizeNotificationReadIds(rawIds: Iterable<string>): string[] {
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawIds) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim().slice(0, FIELD_LIMITS.notificationReadIdLengthMax);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    deduped.push(clean);
  }
  return deduped.slice(-FIELD_LIMITS.notificationReadIdsMax);
}

export function subscribeSystemNotifications(
  params: {
    isAdmin: boolean;
    role: StaffRole;
    email: string;
  },
  onUpdate: (notifications: SystemNotification[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const uid = auth?.currentUser?.uid;
  if (!uid) {
    return () => {};
  }

  const emailNorm = (params.email || '').trim().toLowerCase();
  const colRef = collection(db, SYSTEM_NOTIFICATIONS_COLLECTION);
  const path = SYSTEM_NOTIFICATIONS_COLLECTION;

  if (params.isAdmin) {
    let firstSnap = true;
    const syncSourceKey = 'onSnapshot:systemNotifications:admin';
    const unsub = onSnapshot(
      query(colRef, limit(40)),
      { includeMetadataChanges: true },
      (snap) => {
        reportSnapshotSyncMeta(syncSourceKey, {
          hasPendingWrites: snap.metadata.hasPendingWrites,
          fromCache: snap.metadata.fromCache,
        });
        if (firstSnap) {
          trackFirestoreRead('Notifikasi', 'subscribeSystemNotificationsAdmin', snap.size, path);
          firstSnap = false;
        }
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SystemNotification, 'id'>) }))
          .sort(
            (a, b) =>
              resolveNotificationTimestampMs(b.createdAt) -
              resolveNotificationTimestampMs(a.createdAt),
          );
        onUpdate(items);
      },
      (err) => {
        console.warn('Firestore systemNotifications listener error:', err);
        onError?.(err);
      },
    );
    return () => {
      unregisterSnapshotSyncSource(syncSourceKey);
      unsub();
    };
  }

  const buckets = new Map<string, SystemNotification[]>();
  const readyKeys = new Set<string>();
  const queries: Array<{ key: string; q: ReturnType<typeof query> }> = [
    { key: 'all', q: query(colRef, where('targetAudience', '==', 'all'), limit(25)) },
    { key: 'role', q: query(colRef, where('targetAudience', '==', params.role), limit(20)) },
  ];
  if (emailNorm) {
    queries.push({
      key: 'email',
      q: query(
        colRef,
        where('targetAudience', '==', 'email'),
        where('targetEmail', '==', emailNorm),
        limit(15),
      ),
    });
  }

  const emitMerged = () => {
    if (readyKeys.size < queries.length) return;
    const merged = new Map<string, SystemNotification>();
    buckets.forEach((list) => {
      list.forEach((item) => merged.set(item.id, item));
    });
    const sorted = Array.from(merged.values()).sort(
      (a, b) =>
        resolveNotificationTimestampMs(b.createdAt) -
        resolveNotificationTimestampMs(a.createdAt),
    );
    onUpdate(sorted);
  };

  const unsubscribers = queries.map(({ key, q }) => {
    let firstSnap = true;
    const syncSourceKey = `onSnapshot:systemNotifications:${key}`;
    const unsub = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        reportSnapshotSyncMeta(syncSourceKey, {
          hasPendingWrites: snap.metadata.hasPendingWrites,
          fromCache: snap.metadata.fromCache,
        });
        if (firstSnap) {
          trackFirestoreRead('Notifikasi', `subscribeSystemNotifications_${key}`, snap.size, path);
          firstSnap = false;
        }
        buckets.set(
          key,
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SystemNotification, 'id'>) })),
        );
        readyKeys.add(key);
        emitMerged();
      },
      (err) => {
        console.warn(`Firestore systemNotifications (${key}) listener error:`, err);
        buckets.set(key, []);
        readyKeys.add(key);
        emitMerged();
        onError?.(err);
      },
    );
    return () => {
      unregisterSnapshotSyncSource(syncSourceKey);
      unsub();
    };
  });

  return () => {
    unsubscribers.forEach((unsub) => {
      try {
        unsub();
      } catch {
        // ignore cleanup error
      }
    });
  };
}

export function subscribeUserNotificationReadState(
  userId: string,
  onUpdate: (state: { exists: boolean; readIds: string[] }) => void,
  onError?: (err: unknown) => void,
): () => void {
  const cleanUid = (userId || '').trim();
  if (!cleanUid || !auth?.currentUser?.uid || auth.currentUser.uid !== cleanUid) {
    return () => {};
  }
  const path = `users/${cleanUid}/notificationState/readState`;
  const ref = doc(db, 'users', cleanUid, 'notificationState', 'readState');
  const syncSourceKey = `onSnapshot:notificationReadState:${cleanUid}`;
  let firstSnap = true;

  const unsub = onSnapshot(
    ref,
    { includeMetadataChanges: true },
    (snap) => {
      reportSnapshotSyncMeta(syncSourceKey, {
        hasPendingWrites: snap.metadata.hasPendingWrites,
        fromCache: snap.metadata.fromCache,
      });
      if (firstSnap) {
        trackFirestoreRead('Notifikasi', 'subscribeUserNotificationReadState', 1, path);
        firstSnap = false;
      }
      if (!snap.exists()) {
        onUpdate({ exists: false, readIds: [] });
        return;
      }
      const data = snap.data() as { readIds?: unknown } | undefined;
      const rawList = Array.isArray(data?.readIds)
        ? data.readIds.filter((item): item is string => typeof item === 'string')
        : [];
      onUpdate({
        exists: true,
        readIds: sanitizeNotificationReadIds(rawList),
      });
    },
    (err) => {
      console.warn('Firestore notification readState listener error:', err);
      onError?.(err);
    },
  );
  return () => {
    unregisterSnapshotSyncSource(syncSourceKey);
    unsub();
  };
}

export async function saveUserNotificationReadIds(
  userId: string,
  readIds: Iterable<string>,
): Promise<string[]> {
  const uid = requireUid();
  if (uid !== userId.trim()) {
    throw new Error('Tidak dapat memperbarui status notifikasi pengguna lain.');
  }
  const path = `users/${uid}/notificationState/readState`;
  const ref = doc(db, 'users', uid, 'notificationState', 'readState');
  const cleanIds = sanitizeNotificationReadIds(readIds);

  try {
    await safeSaveDoc(
      () =>
        setDoc(ref, {
          userId: uid,
          readIds: cleanIds,
          updatedAt: serverTimestamp(),
        }),
      { silentToast: true, timeoutMs: 2500 },
    );
    trackFirestoreWrite('Notifikasi', 'saveUserNotificationReadIds', 1, path);
    return cleanIds;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ==================== LIVE ONSNAPSHOT SUBSCRIPTIONS (OFFLINE LATENCY COMPENSATION) ====================

export function subscribeStudents(
  classId: string,
  onUpdate: (payload: {
    students: Student[];
    pendingIds: Set<string>;
    fromCache: boolean;
    hasPendingWrites: boolean;
  }) => void,
  onError?: (err: unknown) => void,
): () => void {
  if (!classId || !auth?.currentUser?.uid) return () => {};
  const path = `classes/${classId}/students`;
  const syncSourceKey = `onSnapshot:students:${classId}`;
  const q = query(
    collection(db, 'classes', classId, 'students'),
    where('classId', '==', classId),
    limit(150),
  );
  let firstSnap = true;

  const unsub = onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      reportSnapshotSyncMeta(syncSourceKey, {
        hasPendingWrites: snap.metadata.hasPendingWrites,
        fromCache: snap.metadata.fromCache,
      });
      if (firstSnap) {
        trackFirestoreRead('Kelas & Mapel', 'subscribeStudents', snap.size, path);
        firstSnap = false;
      }
      const pendingIds = new Set<string>();
      const students = snap.docs
        .map((d) => {
          if (d.metadata.hasPendingWrites) pendingIds.add(d.id);
          return { id: d.id, ...(d.data() as Omit<Student, 'id'>) };
        })
        .sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'id'));
      setCachedValue<Student[]>(`students:${classId}`, students, CACHE_TTL.STUDENTS_LIST, snap.size);
      onUpdate({
        students,
        pendingIds,
        fromCache: snap.metadata.fromCache,
        hasPendingWrites: snap.metadata.hasPendingWrites,
      });
    },
    (err) => {
      console.warn('Firestore subscribeStudents listener error:', err);
      onError?.(err);
    },
  );
  return () => {
    unregisterSnapshotSyncSource(syncSourceKey);
    unsub();
  };
}

export function subscribeMasterStudentsByClassIds(
  classIds: string[],
  isAdminUser: boolean,
  onUpdate: (payload: {
    students: MasterStudent[];
    pendingIds: Set<string>;
    fromCache: boolean;
    hasPendingWrites: boolean;
  }) => void,
  onError?: (err: unknown) => void,
): () => void {
  const uniqueIds = Array.from(new Set(classIds.filter(Boolean))).sort();
  if (uniqueIds.length === 0 || !auth?.currentUser?.uid) return () => {};

  const path = 'masterStudents';
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += 30) {
    chunks.push(uniqueIds.slice(i, i + 30));
  }

  const bucketDocs = new Map<number, MasterStudent[]>();
  const bucketPending = new Map<number, Set<string>>();
  const bucketMeta = new Map<number, { fromCache: boolean; hasPendingWrites: boolean }>();

  const emitCombined = () => {
    const byId = new Map<string, MasterStudent>();
    const pendingIds = new Set<string>();
    let anyFromCache = false;
    let anyPending = false;
    bucketDocs.forEach((list) => list.forEach((s) => byId.set(s.id, s)));
    bucketPending.forEach((set) => set.forEach((id) => pendingIds.add(id)));
    bucketMeta.forEach((meta) => {
      if (meta.fromCache) anyFromCache = true;
      if (meta.hasPendingWrites) anyPending = true;
    });
    const sorted = sortMasterStudentsList(Array.from(byId.values()));
    onUpdate({
      students: sorted,
      pendingIds,
      fromCache: anyFromCache,
      hasPendingWrites: anyPending,
    });
  };

  const unsubscribers = chunks.map((chunk, chunkIdx) => {
    const syncSourceKey = `onSnapshot:masterStudents:${chunk.join(',')}`;
    let firstSnap = true;
    const activeQuery = isAdminUser
      ? query(collection(db, path), where('masterClassId', 'in', chunk), limit(500))
      : query(
          collection(db, path),
          where('masterClassId', 'in', chunk),
          where('active', '==', true),
          limit(500),
        );

    let activeUnsub: (() => void) | null = null;

    const attach = (qRef: ReturnType<typeof query>, allowFallback: boolean) => {
      activeUnsub = onSnapshot(
        qRef,
        { includeMetadataChanges: true },
        (snap) => {
          reportSnapshotSyncMeta(syncSourceKey, {
            hasPendingWrites: snap.metadata.hasPendingWrites,
            fromCache: snap.metadata.fromCache,
          });
          if (firstSnap) {
            trackFirestoreRead('Data Induk', 'subscribeMasterStudentsByClassIds', snap.size, path);
            firstSnap = false;
          }
          const rows: MasterStudent[] = [];
          const pending = new Set<string>();
          snap.docs.forEach((d) => {
            const item = { id: d.id, ...(d.data() as Omit<MasterStudent, 'id'>) };
            if (isAdminUser || item.active !== false) {
              rows.push(item);
              if (d.metadata.hasPendingWrites) pending.add(d.id);
            }
          });
          bucketDocs.set(chunkIdx, rows);
          bucketPending.set(chunkIdx, pending);
          bucketMeta.set(chunkIdx, {
            fromCache: snap.metadata.fromCache,
            hasPendingWrites: snap.metadata.hasPendingWrites,
          });
          emitCombined();
        },
        (err) => {
          const code = (err as { code?: string })?.code || '';
          if (
            allowFallback &&
            !isAdminUser &&
            (code === 'failed-precondition' || String(err).includes('index'))
          ) {
            const fallbackQ = query(
              collection(db, path),
              where('masterClassId', 'in', chunk),
              limit(500),
            );
            attach(fallbackQ, false);
            return;
          }
          console.warn('Firestore subscribeMasterStudents listener error:', err);
          onError?.(err);
        },
      );
    };

    attach(activeQuery, true);

    return () => {
      unregisterSnapshotSyncSource(syncSourceKey);
      if (activeUnsub) activeUnsub();
    };
  });

  return () => {
    unsubscribers.forEach((u) => {
      try {
        u();
      } catch {
        // ignore
      }
    });
  };
}

export function subscribeChapters(
  classId: string,
  subjectId: string,
  onUpdate: (payload: {
    chapters: Chapter[];
    pendingIds: Set<string>;
    fromCache: boolean;
    hasPendingWrites: boolean;
  }) => void,
  onError?: (err: unknown) => void,
): () => void {
  if (!classId || !subjectId || !auth?.currentUser?.uid) return () => {};
  const path = `classes/${classId}/subjects/${subjectId}/chapters`;
  const syncSourceKey = `onSnapshot:chapters:${classId}:${subjectId}`;
  const q = query(
    collection(db, 'classes', classId, 'subjects', subjectId, 'chapters'),
    where('classId', '==', classId),
    where('subjectId', '==', subjectId),
    limit(100),
  );
  let firstSnap = true;

  const unsub = onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      reportSnapshotSyncMeta(syncSourceKey, {
        hasPendingWrites: snap.metadata.hasPendingWrites,
        fromCache: snap.metadata.fromCache,
      });
      if (firstSnap) {
        trackFirestoreRead('Penilaian', 'subscribeChapters', snap.size, path);
        firstSnap = false;
      }
      const pendingIds = new Set<string>();
      const chapters = snap.docs
        .map((d) => {
          if (d.metadata.hasPendingWrites) pendingIds.add(d.id);
          return { id: d.id, ...(d.data() as Omit<Chapter, 'id'>) };
        })
        .sort((a, b) => a.orderIndex - b.orderIndex);
      setCachedValue<Chapter[]>(
        `chapters:${classId}:${subjectId}`,
        chapters,
        CACHE_TTL.CHAPTERS_ACTIVITIES,
        snap.size,
      );
      onUpdate({
        chapters,
        pendingIds,
        fromCache: snap.metadata.fromCache,
        hasPendingWrites: snap.metadata.hasPendingWrites,
      });
    },
    (err) => {
      console.warn('Firestore subscribeChapters listener error:', err);
      onError?.(err);
    },
  );
  return () => {
    unregisterSnapshotSyncSource(syncSourceKey);
    unsub();
  };
}

export function subscribeActivities(
  classId: string,
  subjectId: string,
  onUpdate: (payload: {
    activities: LearningActivity[];
    pendingIds: Set<string>;
    fromCache: boolean;
    hasPendingWrites: boolean;
  }) => void,
  onError?: (err: unknown) => void,
): () => void {
  if (!classId || !subjectId || !auth?.currentUser?.uid) return () => {};
  const path = `classes/${classId}/subjects/${subjectId}/activities`;
  const syncSourceKey = `onSnapshot:activities:${classId}:${subjectId}`;
  const q = query(
    collection(db, 'classes', classId, 'subjects', subjectId, 'activities'),
    where('classId', '==', classId),
    where('subjectId', '==', subjectId),
    limit(200),
  );
  let firstSnap = true;

  const unsub = onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      reportSnapshotSyncMeta(syncSourceKey, {
        hasPendingWrites: snap.metadata.hasPendingWrites,
        fromCache: snap.metadata.fromCache,
      });
      if (firstSnap) {
        trackFirestoreRead('Penilaian', 'subscribeActivities', snap.size, path);
        firstSnap = false;
      }
      const pendingIds = new Set<string>();
      const activities = snap.docs
        .map((d) => {
          if (d.metadata.hasPendingWrites) pendingIds.add(d.id);
          return { id: d.id, ...(d.data() as Omit<LearningActivity, 'id'>) };
        })
        .sort((a, b) => a.orderIndex - b.orderIndex || a.date.localeCompare(b.date));
      setCachedValue<LearningActivity[]>(
        `activities:${classId}:${subjectId}`,
        activities,
        CACHE_TTL.CHAPTERS_ACTIVITIES,
        snap.size,
      );
      onUpdate({
        activities,
        pendingIds,
        fromCache: snap.metadata.fromCache,
        hasPendingWrites: snap.metadata.hasPendingWrites,
      });
    },
    (err) => {
      console.warn('Firestore subscribeActivities listener error:', err);
      onError?.(err);
    },
  );
  return () => {
    unregisterSnapshotSyncSource(syncSourceKey);
    unsub();
  };
}

export function subscribeStudentGrades(
  classId: string,
  subjectId: string,
  onUpdate: (payload: {
    grades: Record<string, Record<string, number | null>>;
    gradeMeta: StudentGradeMetaMap;
    recordMeta: Record<string, StudentGradeRecordMeta>;
    pendingIds: Set<string>;
    fromCache: boolean;
    hasPendingWrites: boolean;
  }) => void,
  onError?: (err: unknown) => void,
): () => void {
  if (!classId || !subjectId || !auth?.currentUser?.uid) return () => {};
  const path = `classes/${classId}/subjects/${subjectId}/studentGrades`;
  const syncSourceKey = `onSnapshot:studentGrades:${classId}:${subjectId}`;
  const q = query(
    collection(db, 'classes', classId, 'subjects', subjectId, 'studentGrades'),
    limit(150),
  );
  let firstSnap = true;

  const unsub = onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      reportSnapshotSyncMeta(syncSourceKey, {
        hasPendingWrites: snap.metadata.hasPendingWrites,
        fromCache: snap.metadata.fromCache,
      });
      if (firstSnap) {
        trackFirestoreRead('Penilaian', 'subscribeStudentGrades', snap.size, path);
        firstSnap = false;
      }
      const gradesResult: Record<string, Record<string, number | null>> = {};
      const metaResult: StudentGradeMetaMap = {};
      const recordMeta: Record<string, StudentGradeRecordMeta> = {};
      const pendingIds = new Set<string>();

      snap.docs.forEach((d) => {
        if (d.metadata.hasPendingWrites) pendingIds.add(d.id);
        const data = d.data() as StudentGradeRecord;
        gradesResult[d.id] = data.scores || {};
        if (data.remedialMeta && typeof data.remedialMeta === 'object') {
          metaResult[d.id] = sanitizeSpecialMetaMap(data.remedialMeta);
        }
        recordMeta[d.id] = {
          updatedAtMs: resolveDocTimestampMs(data.updatedAt),
          updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
        };
      });

      setCachedValue<Record<string, Record<string, number | null>>>(
        `studentGrades:${classId}:${subjectId}`,
        gradesResult,
        CACHE_TTL.GRADES_ATTENDANCE,
        snap.size,
      );
      setCachedValue<StudentGradeMetaMap>(
        `studentGradesMeta:${classId}:${subjectId}`,
        metaResult,
        CACHE_TTL.GRADES_ATTENDANCE,
        snap.size,
      );

      onUpdate({
        grades: gradesResult,
        gradeMeta: metaResult,
        recordMeta,
        pendingIds,
        fromCache: snap.metadata.fromCache,
        hasPendingWrites: snap.metadata.hasPendingWrites,
      });
    },
    (err) => {
      console.warn('Firestore subscribeStudentGrades listener error:', err);
      onError?.(err);
    },
  );
  return () => {
    unregisterSnapshotSyncSource(syncSourceKey);
    unsub();
  };
}

export function subscribeAttendanceSessions(
  classId: string,
  subjectId: string,
  onUpdate: (payload: {
    sessions: AttendanceSession[];
    pendingIds: Set<string>;
    fromCache: boolean;
    hasPendingWrites: boolean;
  }) => void,
  onError?: (err: unknown) => void,
): () => void {
  if (!classId || !subjectId || !auth?.currentUser?.uid) return () => {};
  const path = `classes/${classId}/subjects/${subjectId}/attendanceSessions`;
  const syncSourceKey = `onSnapshot:attendanceSessions:${classId}:${subjectId}`;
  const q = query(
    collection(db, 'classes', classId, 'subjects', subjectId, 'attendanceSessions'),
    where('classId', '==', classId),
    where('subjectId', '==', subjectId),
    limit(200),
  );
  let firstSnap = true;

  const unsub = onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      reportSnapshotSyncMeta(syncSourceKey, {
        hasPendingWrites: snap.metadata.hasPendingWrites,
        fromCache: snap.metadata.fromCache,
      });
      if (firstSnap) {
        trackFirestoreRead('Daftar Hadir', 'subscribeAttendanceSessions', snap.size, path);
        firstSnap = false;
      }
      const pendingIds = new Set<string>();
      const sessions = snap.docs
        .map((d) => {
          if (d.metadata.hasPendingWrites) pendingIds.add(d.id);
          return { id: d.id, ...(d.data() as Omit<AttendanceSession, 'id'>) };
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.meetingNumber - b.meetingNumber);
      setCachedValue<AttendanceSession[]>(
        `attendanceSessions:${classId}:${subjectId}`,
        sessions,
        CACHE_TTL.GRADES_ATTENDANCE,
        snap.size,
      );
      onUpdate({
        sessions,
        pendingIds,
        fromCache: snap.metadata.fromCache,
        hasPendingWrites: snap.metadata.hasPendingWrites,
      });
    },
    (err) => {
      console.warn('Firestore subscribeAttendanceSessions listener error:', err);
      onError?.(err);
    },
  );
  return () => {
    unregisterSnapshotSyncSource(syncSourceKey);
    unsub();
  };
}





