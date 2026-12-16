import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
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
} from '../lib/firebase';
import {
  AcademicSemester,
  ActivityDocumentation,
  AttendanceSession,
  AttendanceStatus,
  Chapter,
  ExcelMappingPreset,
  ExcelTemplateConfig,
  FIELD_LIMITS,
  GradeLevel,
  LearningActivity,
  MasterClass,
  MasterMajor,
  MasterStudent,
  MasterStudentMergeRule,
  MasterSubject,
  SchoolClass,
  SchoolExcelFormat,
  StaffAccount,
  Student,
  StudentGradeRecord,
  Subject,
  UserLastContext,
  createClientId,
  parseLearningObjectives,
  stripBabPrefix,
} from '../types/academic';

function requireUid(): string {
  const uid = auth?.currentUser?.uid;
  if (!uid) throw new Error('Pengguna belum login.');
  return uid;
}

// ==================== STAFF ACCOUNTS (ADMIN) ====================

export async function listStaffAccounts(): Promise<StaffAccount[]> {
  const path = 'staffAccounts';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<StaffAccount, 'id'>) }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'id'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertStaffAccount(input: {
  email: string;
  displayName: string;
  nip: string;
  role: 'admin' | 'guru';
  active: boolean;
  canAccessAllClasses: boolean;
  allowedClassIds: string[];
  isEdit: boolean;
}): Promise<void> {
  const uid = requireUid();
  const emailNorm = input.email.trim().toLowerCase().slice(0, FIELD_LIMITS.emailMax);
  const path = `staffAccounts/${emailNorm}`;
  const ref = doc(db, 'staffAccounts', emailNorm);

  try {
    const existing = input.isEdit ? await getDoc(ref) : null;
    if (existing && existing.exists()) {
      await updateDoc(ref, {
        displayName: input.displayName.trim().slice(0, FIELD_LIMITS.displayNameMax),
        nip: input.nip.trim().slice(0, FIELD_LIMITS.nipMax),
        role: input.role,
        active: input.active,
        canAccessAllClasses: input.canAccessAllClasses,
        allowedClassIds: input.allowedClassIds.slice(0, 50),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        email: emailNorm,
        displayName: input.displayName.trim().slice(0, FIELD_LIMITS.displayNameMax),
        nip: input.nip.trim().slice(0, FIELD_LIMITS.nipMax),
        role: input.role,
        active: input.active,
        canAccessAllClasses: input.canAccessAllClasses,
        allowedClassIds: input.allowedClassIds.slice(0, 50),
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, input.isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function removeStaffAccount(emailId: string): Promise<void> {
  const path = `staffAccounts/${emailId}`;
  try {
    await deleteDoc(doc(db, 'staffAccounts', emailId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== CLASSES & SUBJECTS ====================

export async function listClasses(
  staff: StaffAccount | null,
  isAdminOverride?: boolean,
): Promise<SchoolClass[]> {
  const path = 'classes';
  try {
    const isAdminUser =
      typeof isAdminOverride === 'boolean'
        ? isAdminOverride
        : staff?.role === 'admin' ||
          staff?.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

    if (isAdminUser) {
      const q = query(collection(db, path), orderBy('name'), limit(100));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }));
    }

    const uid = requireUid();
    const q = query(
      collection(db, path),
      where('createdBy', '==', uid),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveSchoolClass(input: {
  id?: string;
  name: string;
  academicYear: string;
  semester?: AcademicSemester;
  gradeLevel?: GradeLevel;
  majorId?: string;
  majorName?: string;
  masterClassId?: string;
  homeroomTeacher: string;
}): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('cls');
  const path = `classes/${id}`;
  const ref = doc(db, 'classes', id);

  const payload = {
    name: input.name.trim().slice(0, FIELD_LIMITS.classNameMax),
    academicYear: input.academicYear.trim().slice(0, FIELD_LIMITS.academicYearMax),
    semester: (input.semester === 'Genap' ? 'Genap' : 'Ganjil') as AcademicSemester,
    gradeLevel: (input.gradeLevel || 'Lainnya') as GradeLevel,
    majorId: (input.majorId || '').trim().slice(0, 128),
    majorName: (input.majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
    masterClassId: (input.masterClassId || '').trim().slice(0, 128),
    homeroomTeacher: input.homeroomTeacher.trim().slice(0, FIELD_LIMITS.displayNameMax),
  };

  try {
    if (input.id) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteSchoolClass(classId: string): Promise<void> {
  const path = `classes/${classId}`;
  try {
    await deleteDoc(doc(db, 'classes', classId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listSubjects(
  classId: string,
  isAdminUser = false,
): Promise<Subject[]> {
  const path = `classes/${classId}/subjects`;
  try {
    const q = isAdminUser
      ? query(collection(db, 'classes', classId, 'subjects'), limit(100))
      : query(
          collection(db, 'classes', classId, 'subjects'),
          where('createdBy', '==', requireUid()),
          limit(100),
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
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
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('sub');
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
    if (input.id) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        classId,
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteSubject(classId: string, subjectId: string): Promise<void> {
  const path = `classes/${classId}/subjects/${subjectId}`;
  try {
    await deleteDoc(doc(db, 'classes', classId, 'subjects', subjectId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== STUDENTS ====================

export async function listStudents(classId: string): Promise<Student[]> {
  const path = `classes/${classId}/students`;
  try {
    const q = query(
      collection(db, 'classes', classId, 'students'),
      where('classId', '==', classId),
      limit(150),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }))
      .sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'id'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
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
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('stu');
  const path = `classes/${classId}/students/${id}`;
  const ref = doc(db, 'classes', classId, 'students', id);

  try {
    if (input.id) {
      await updateDoc(ref, {
        nis: input.nis.trim().slice(0, FIELD_LIMITS.nisMax),
        name: input.name.trim().slice(0, FIELD_LIMITS.studentNameMax),
        gender: input.gender,
        orderIndex: input.orderIndex,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        classId,
        nis: input.nis.trim().slice(0, FIELD_LIMITS.nisMax),
        name: input.name.trim().slice(0, FIELD_LIMITS.studentNameMax),
        gender: input.gender,
        orderIndex: input.orderIndex,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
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
): Promise<void> {
  const uid = requireUid();
  const path = `classes/${classId}/students`;
  try {
    const batch = writeBatch(db);
    rows.slice(0, 100).forEach((row, idx) => {
      const id = createClientId('stu');
      const ref = doc(db, 'classes', classId, 'students', id);
      batch.set(ref, {
        classId,
        nis: row.nis.trim().slice(0, FIELD_LIMITS.nisMax),
        name: row.name.trim().slice(0, FIELD_LIMITS.studentNameMax),
        gender: row.gender,
        orderIndex: startOrderIndex + idx,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteStudent(classId: string, studentId: string): Promise<void> {
  const path = `classes/${classId}/students/${studentId}`;
  try {
    await deleteDoc(doc(db, 'classes', classId, 'students', studentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== CHAPTERS (BAB) & LEARNING ACTIVITIES ====================

export async function listChapters(classId: string, subjectId: string): Promise<Chapter[]> {
  const path = `classes/${classId}/subjects/${subjectId}/chapters`;
  try {
    const q = query(
      collection(db, 'classes', classId, 'subjects', subjectId, 'chapters'),
      where('classId', '==', classId),
      where('subjectId', '==', subjectId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Chapter, 'id'>) }))
      .sort((a, b) => a.orderIndex - b.orderIndex);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveChapter(
  classId: string,
  subjectId: string,
  input: { id?: string; title: string; learningObjective: string; orderIndex: number },
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('bab');
  const path = `classes/${classId}/subjects/${subjectId}/chapters/${id}`;
  const ref = doc(db, 'classes', classId, 'subjects', subjectId, 'chapters', id);

  try {
    if (input.id) {
      await updateDoc(ref, {
        title: input.title.trim().slice(0, FIELD_LIMITS.chapterTitleMax),
        learningObjective: input.learningObjective.trim().slice(0, FIELD_LIMITS.learningObjectiveMax),
        orderIndex: input.orderIndex,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        classId,
        subjectId,
        title: input.title.trim().slice(0, FIELD_LIMITS.chapterTitleMax),
        learningObjective: input.learningObjective.trim().slice(0, FIELD_LIMITS.learningObjectiveMax),
        orderIndex: input.orderIndex,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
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
): Promise<void> {
  const path = `classes/${classId}/subjects/${subjectId}/chapters/${chapterId}`;
  try {
    await deleteDoc(doc(db, 'classes', classId, 'subjects', subjectId, 'chapters', chapterId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listActivities(
  classId: string,
  subjectId: string,
): Promise<LearningActivity[]> {
  const path = `classes/${classId}/subjects/${subjectId}/activities`;
  try {
    const q = query(
      collection(db, 'classes', classId, 'subjects', subjectId, 'activities'),
      where('classId', '==', classId),
      where('subjectId', '==', subjectId),
      limit(200),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<LearningActivity, 'id'>) }))
      .sort((a, b) => a.orderIndex - b.orderIndex || a.date.localeCompare(b.date));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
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
    docText: string;
    docPhotoDataUrl?: string;
    hasPhoto: boolean;
    orderIndex: number;
  },
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('act');
  const path = `classes/${classId}/subjects/${subjectId}/activities/${id}`;
  const actRef = doc(db, 'classes', classId, 'subjects', subjectId, 'activities', id);
  const docRef = doc(db, 'classes', classId, 'subjects', subjectId, 'activityDocs', id);

  try {
    const hasPhotoFinal = Boolean(input.docPhotoDataUrl && input.docPhotoDataUrl.length > 0) || input.hasPhoto;

    if (input.id) {
      await updateDoc(actRef, {
        chapterId: input.chapterId,
        category: input.category,
        title: input.title.trim().slice(0, FIELD_LIMITS.activityTitleMax),
        date: input.date,
        dayName: input.dayName.trim().slice(0, 20),
        activityType: input.activityType,
        customTypeLabel: input.customTypeLabel.trim().slice(0, FIELD_LIMITS.customTypeMax),
        docText: input.docText.trim().slice(0, FIELD_LIMITS.docTextBriefMax),
        hasPhoto: hasPhotoFinal,
        orderIndex: input.orderIndex,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(actRef, {
        classId,
        subjectId,
        chapterId: input.chapterId,
        category: input.category,
        title: input.title.trim().slice(0, FIELD_LIMITS.activityTitleMax),
        date: input.date,
        dayName: input.dayName.trim().slice(0, 20),
        activityType: input.activityType,
        customTypeLabel: input.customTypeLabel.trim().slice(0, FIELD_LIMITS.customTypeMax),
        docText: input.docText.trim().slice(0, FIELD_LIMITS.docTextBriefMax),
        hasPhoto: hasPhotoFinal,
        orderIndex: input.orderIndex,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (input.docPhotoDataUrl !== undefined || input.docText.trim().length > 0) {
      const existingDoc = await getDoc(docRef);
      if (existingDoc.exists()) {
        await updateDoc(docRef, {
          docText: input.docText.trim().slice(0, FIELD_LIMITS.docTextFullMax),
          docPhotoDataUrl: (input.docPhotoDataUrl ?? (existingDoc.data().docPhotoDataUrl as string) ?? '').slice(
            0,
            FIELD_LIMITS.photoDataUrlMax,
          ),
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      } else if (input.docPhotoDataUrl || input.docText.trim().length > 0) {
        await setDoc(docRef, {
          activityId: id,
          docText: input.docText.trim().slice(0, FIELD_LIMITS.docTextFullMax),
          docPhotoDataUrl: (input.docPhotoDataUrl || '').slice(0, FIELD_LIMITS.photoDataUrlMax),
          updatedBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function getActivityDocumentation(
  classId: string,
  subjectId: string,
  activityId: string,
): Promise<ActivityDocumentation | null> {
  const path = `classes/${classId}/subjects/${subjectId}/activityDocs/${activityId}`;
  try {
    const snap = await getDoc(doc(db, 'classes', classId, 'subjects', subjectId, 'activityDocs', activityId));
    if (!snap.exists()) return null;
    return snap.data() as ActivityDocumentation;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function deleteActivity(
  classId: string,
  subjectId: string,
  activityId: string,
): Promise<void> {
  const path = `classes/${classId}/subjects/${subjectId}/activities/${activityId}`;
  try {
    await deleteDoc(doc(db, 'classes', classId, 'subjects', subjectId, 'activities', activityId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== STUDENT GRADES ====================

export async function listStudentGrades(
  classId: string,
  subjectId: string,
): Promise<Record<string, Record<string, number | null>>> {
  const path = `classes/${classId}/subjects/${subjectId}/studentGrades`;
  try {
    const q = query(
      collection(db, 'classes', classId, 'subjects', subjectId, 'studentGrades'),
      limit(150),
    );
    const snap = await getDocs(q);
    const result: Record<string, Record<string, number | null>> = {};
    snap.docs.forEach((d) => {
      const data = d.data() as StudentGradeRecord;
      result[d.id] = data.scores || {};
    });
    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveStudentGradesBatch(
  classId: string,
  subjectId: string,
  updates: { studentId: string; scores: Record<string, number | null>; exists: boolean }[],
): Promise<void> {
  if (updates.length === 0) return;
  const uid = requireUid();
  const path = `classes/${classId}/subjects/${subjectId}/studentGrades`;

  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
      const chunk = updates.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((item) => {
        const ref = doc(
          db,
          'classes',
          classId,
          'subjects',
          subjectId,
          'studentGrades',
          item.studentId,
        );
        const cleanScores: Record<string, number | null> = {};
        Object.entries(item.scores).forEach(([k, v]) => {
          if (typeof v === 'number' && !Number.isNaN(v)) {
            cleanScores[k] = Math.min(100, Math.max(0, v));
          }
        });

        if (item.exists) {
          batch.update(ref, {
            scores: cleanScores,
            updatedBy: uid,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(ref, {
            studentId: item.studentId,
            scores: cleanScores,
            updatedBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ==================== ATTENDANCE SESSIONS ====================

export async function listAttendanceSessions(
  classId: string,
  subjectId: string,
): Promise<AttendanceSession[]> {
  const path = `classes/${classId}/subjects/${subjectId}/attendanceSessions`;
  try {
    const q = query(
      collection(db, 'classes', classId, 'subjects', subjectId, 'attendanceSessions'),
      where('classId', '==', classId),
      where('subjectId', '==', subjectId),
      limit(200),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AttendanceSession, 'id'>) }))
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.meetingNumber - b.meetingNumber,
      );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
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
  },
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('att');
  const path = `classes/${classId}/subjects/${subjectId}/attendanceSessions/${id}`;
  const ref = doc(db, 'classes', classId, 'subjects', subjectId, 'attendanceSessions', id);

  try {
    if (input.id) {
      await updateDoc(ref, {
        meetingNumber: input.meetingNumber,
        date: input.date,
        dayName: input.dayName.trim().slice(0, 20),
        topic: input.topic.trim().slice(0, FIELD_LIMITS.topicMax),
        records: input.records,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        classId,
        subjectId,
        meetingNumber: input.meetingNumber,
        date: input.date,
        dayName: input.dayName.trim().slice(0, 20),
        topic: input.topic.trim().slice(0, FIELD_LIMITS.topicMax),
        records: input.records,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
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
): Promise<void> {
  const path = `classes/${classId}/subjects/${subjectId}/attendanceSessions/${sessionId}`;
  try {
    await deleteDoc(doc(db, 'classes', classId, 'subjects', subjectId, 'attendanceSessions', sessionId));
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
): Promise<ExcelMappingPreset[]> {
  const path = `classes/${classId}/subjects/${subjectId}/excelPresets`;
  try {
    const q = query(
      collection(db, 'classes', classId, 'subjects', subjectId, 'excelPresets'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ExcelMappingPreset, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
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

  try {
    if (input.id) {
      await updateDoc(ref, {
        name: input.name.trim().slice(0, FIELD_LIMITS.presetNameMax),
        sheetName: input.sheetName.trim().slice(0, 100),
        mode: input.mode,
        startRow: input.startRow,
        matchByColumn: input.matchByColumn.trim().slice(0, 10),
        mappings: cleanMappings,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        name: input.name.trim().slice(0, FIELD_LIMITS.presetNameMax),
        sheetName: input.sheetName.trim().slice(0, 100),
        mode: input.mode,
        startRow: input.startRow,
        matchByColumn: input.matchByColumn.trim().slice(0, 10),
        mappings: cleanMappings,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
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
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== ADMIN-MANAGED EXCEL PATOKAN TEMPLATE ====================

export async function getExcelTemplate(
  classId: string,
  subjectId: string,
): Promise<ExcelTemplateConfig | null> {
  const path = `classes/${classId}/subjects/${subjectId}/excelTemplates/default`;
  try {
    const snap = await getDoc(
      doc(db, 'classes', classId, 'subjects', subjectId, 'excelTemplates', 'default'),
    );
    if (!snap.exists()) return null;
    return {
      id: snap.id,
      ...(snap.data() as Omit<ExcelTemplateConfig, 'id'>),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveExcelTemplate(
  classId: string,
  subjectId: string,
  input: Omit<ExcelTemplateConfig, 'id' | 'createdBy'>,
): Promise<void> {
  const uid = requireUid();
  const path = `classes/${classId}/subjects/${subjectId}/excelTemplates/default`;
  const ref = doc(db, 'classes', classId, 'subjects', subjectId, 'excelTemplates', 'default');

  try {
    const existing = await getDoc(ref);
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

    if (existing.exists()) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ==================== SCHOOL-WIDE EXCEL PATOKAN FORMATS ====================

export async function listSchoolExcelFormats(
  isAdminUser: boolean,
): Promise<SchoolExcelFormat[]> {
  const path = 'schoolExcelFormats';
  try {
    const q = isAdminUser
      ? query(collection(db, 'schoolExcelFormats'), limit(50))
      : query(
          collection(db, 'schoolExcelFormats'),
          where('publishedForTeachers', '==', true),
          limit(50),
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SchoolExcelFormat, 'id'>),
      }))
      .sort((a, b) => a.schoolName.localeCompare(b.schoolName, 'id'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveSchoolExcelFormat(
  input: Omit<SchoolExcelFormat, 'id' | 'createdBy'> & { id?: string },
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('schxls');
  const path = `schoolExcelFormats/${id}`;
  const ref = doc(db, 'schoolExcelFormats', id);

  try {
    const existing = input.id ? await getDoc(ref) : null;
    const payload = {
      schoolName: (input.schoolName.trim() || 'Format Standar Sekolah').slice(
        0,
        FIELD_LIMITS.schoolNameMax,
      ),
      fileName: input.fileName.trim().slice(0, FIELD_LIMITS.excelFileNameMax),
      fileBase64: input.fileBase64.slice(0, FIELD_LIMITS.excelFileBase64Max),
      sheetName: input.sheetName.trim().slice(0, 100),
      mode: input.mode,
      startRow: input.startRow,
      matchByColumn: input.matchByColumn.trim().slice(0, 10),
      mappings: sanitizeMappings(input.mappings),
      publishedForTeachers: Boolean(input.publishedForTeachers),
    };

    if (existing && existing.exists()) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteSchoolExcelFormat(formatId: string): Promise<void> {
  const path = `schoolExcelFormats/${formatId}`;
  try {
    await deleteDoc(doc(db, 'schoolExcelFormats', formatId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== ADMIN MASTER DATA (JURUSAN, MAPEL, KELAS, SISWA) ====================

export async function listMasterMajors(isAdminUser: boolean): Promise<MasterMajor[]> {
  const path = 'masterMajors';
  try {
    const q = isAdminUser
      ? query(collection(db, path), limit(100))
      : query(collection(db, path), where('active', '==', true), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MasterMajor, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveMasterMajor(input: {
  id?: string;
  name: string;
  code: string;
  active?: boolean;
}): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('maj');
  const path = `masterMajors/${id}`;
  const ref = doc(db, 'masterMajors', id);

  const payload = {
    name: input.name.trim().slice(0, FIELD_LIMITS.majorNameMax),
    code: input.code.trim().toUpperCase().slice(0, FIELD_LIMITS.majorCodeMax),
    active: input.active ?? true,
  };

  try {
    if (input.id) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteMasterMajor(majorId: string): Promise<void> {
  const path = `masterMajors/${majorId}`;
  try {
    await deleteDoc(doc(db, 'masterMajors', majorId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listMasterSubjects(isAdminUser: boolean): Promise<MasterSubject[]> {
  const path = 'masterSubjects';
  try {
    const q = isAdminUser
      ? query(collection(db, path), limit(200))
      : query(collection(db, path), where('active', '==', true), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MasterSubject, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveMasterSubject(input: {
  id?: string;
  name: string;
  isVocationalB5: boolean;
  defaultKkm: number;
  active?: boolean;
}): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('msub');
  const path = `masterSubjects/${id}`;
  const ref = doc(db, 'masterSubjects', id);

  const payload = {
    name: input.name.trim().slice(0, FIELD_LIMITS.subjectNameMax),
    isVocationalB5: Boolean(input.isVocationalB5),
    defaultKkm: Math.min(100, Math.max(0, Number(input.defaultKkm) || 75)),
    active: input.active ?? true,
  };

  try {
    if (input.id) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteMasterSubject(subjectId: string): Promise<void> {
  const path = `masterSubjects/${subjectId}`;
  try {
    await deleteDoc(doc(db, 'masterSubjects', subjectId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listMasterClasses(isAdminUser: boolean): Promise<MasterClass[]> {
  const path = 'masterClasses';
  try {
    const q = isAdminUser
      ? query(collection(db, path), limit(200))
      : query(collection(db, path), where('active', '==', true), limit(200));
    const snap = await getDocs(q);
    const gradeOrder: Record<GradeLevel, number> = { X: 0, XI: 1, XII: 2, Lainnya: 3 };
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MasterClass, 'id'>) }))
      .sort(
        (a, b) =>
          (gradeOrder[a.gradeLevel] ?? 3) - (gradeOrder[b.gradeLevel] ?? 3) ||
          a.name.localeCompare(b.name, 'id'),
      );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveMasterClass(input: {
  id?: string;
  name: string;
  gradeLevel: GradeLevel;
  majorId: string;
  majorName: string;
  homeroomTeacher: string;
  active?: boolean;
}): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('mcls');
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
    if (input.id) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteMasterClass(classId: string): Promise<void> {
  const path = `masterClasses/${classId}`;
  try {
    await deleteDoc(doc(db, 'masterClasses', classId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listMasterStudents(isAdminUser: boolean): Promise<MasterStudent[]> {
  const path = 'masterStudents';
  try {
    const q = isAdminUser
      ? query(collection(db, path), limit(1000))
      : query(collection(db, path), where('active', '==', true), limit(1000));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MasterStudent, 'id'>) }))
      .sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'id'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveMasterStudent(input: {
  id?: string;
  masterClassId: string;
  gradeLevel: GradeLevel;
  majorId: string;
  majorName: string;
  nis: string;
  name: string;
  gender: 'L' | 'P';
  orderIndex: number;
  active?: boolean;
}): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('mstu');
  const path = `masterStudents/${id}`;
  const ref = doc(db, 'masterStudents', id);

  const payload = {
    masterClassId: input.masterClassId.trim().slice(0, 128),
    gradeLevel: input.gradeLevel,
    majorId: (input.majorId || '').trim().slice(0, 128),
    majorName: (input.majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
    nis: input.nis.trim().slice(0, FIELD_LIMITS.nisMax),
    name: input.name.trim().slice(0, FIELD_LIMITS.studentNameMax),
    gender: input.gender,
    orderIndex: input.orderIndex,
    active: input.active ?? true,
  };

  try {
    if (input.id) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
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
  rows: { nis: string; name: string; gender: 'L' | 'P' }[],
  startOrderIndex: number,
): Promise<void> {
  const uid = requireUid();
  const path = 'masterStudents';
  try {
    const batch = writeBatch(db);
    rows.slice(0, 150).forEach((row, idx) => {
      const id = createClientId('mstu');
      const ref = doc(db, 'masterStudents', id);
      batch.set(ref, {
        masterClassId: input.masterClassId.trim().slice(0, 128),
        gradeLevel: input.gradeLevel,
        majorId: (input.majorId || '').trim().slice(0, 128),
        majorName: (input.majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
        nis: row.nis.trim().slice(0, FIELD_LIMITS.nisMax),
        name: row.name.trim().slice(0, FIELD_LIMITS.studentNameMax),
        gender: row.gender,
        orderIndex: startOrderIndex + idx,
        active: true,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteMasterStudent(studentId: string): Promise<void> {
  const path = `masterStudents/${studentId}`;
  try {
    await deleteDoc(doc(db, 'masterStudents', studentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== ADMIN STUDENT MERGE RULES (PER KELAS & MAPEL) ====================

export async function listMasterMergeRules(
  isAdminUser: boolean,
): Promise<MasterStudentMergeRule[]> {
  const path = 'masterStudentMergeRules';
  try {
    const q = isAdminUser
      ? query(collection(db, path), limit(200))
      : query(collection(db, path), where('active', '==', true), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MasterStudentMergeRule, 'id'>) }))
      .sort(
        (a, b) =>
          a.targetMasterClassName.localeCompare(b.targetMasterClassName, 'id') ||
          a.masterSubjectName.localeCompare(b.masterSubjectName, 'id'),
      );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveMasterMergeRule(input: {
  id?: string;
  targetMasterClassId: string;
  targetMasterClassName: string;
  masterSubjectId: string;
  masterSubjectName: string;
  sourceMasterClassIds: string[];
  sourceMajorIds: string[];
  applyToSourceClasses: boolean;
  active?: boolean;
}): Promise<string> {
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
    if (input.id) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteMasterMergeRule(ruleId: string): Promise<void> {
  const path = `masterStudentMergeRules/${ruleId}`;
  try {
    await deleteDoc(doc(db, 'masterStudentMergeRules', ruleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== USER LAST CONTEXT PREFERENCES ====================

export async function getUserLastContext(userId: string): Promise<UserLastContext | null> {
  if (!userId) return null;
  const path = `userPreferences/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'userPreferences', userId));
    if (!snap.exists()) return null;
    return snap.data() as UserLastContext;
  } catch {
    return null;
  }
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

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        userId,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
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

  await saveSubject(target.classObj.id, {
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
  });

  await saveSchoolClass({
    id: target.classObj.id,
    name: targetClassName.trim() || target.classObj.name,
    academicYear: target.classObj.academicYear,
    semester: target.classObj.semester,
    gradeLevel: target.classObj.gradeLevel || 'X',
    majorId: target.classObj.majorId || '',
    majorName: combinedMajorName || target.classObj.majorName || '',
    masterClassId: target.classObj.masterClassId || '',
    homeroomTeacher: target.classObj.homeroomTeacher || '',
  });

  // 7. Optionally remove merged source subjects (and empty source classes)
  if (removeSourceSubjects) {
    for (const src of sourceDataList) {
      await deleteSubject(src.entry.classObj.id, src.entry.subject.id);
      const remainingSubjects = await listSubjects(src.entry.classObj.id, isAdminUser);
      if (remainingSubjects.length === 0) {
        await deleteSchoolClass(src.entry.classObj.id);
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

// ==================== CLASS CHANGE SYNC & DATA RECOVERY ====================

function normalizeRecoveryText(val?: string | null): string {
  return (val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeRecoveryAlphaNum(val?: string | null): string {
  return normalizeRecoveryText(val)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface RecoveryStudentMeta {
  id: string;
  nis: string;
  name: string;
  gender?: 'L' | 'P';
  orderIndex?: number;
  sourceLabel: string;
}

export function findAutoMatchedStudentId(
  meta: Pick<RecoveryStudentMeta, 'id' | 'nis' | 'name'> | undefined,
  currentStudents: Student[],
): string {
  if (!meta) return '';
  if (currentStudents.some((s) => s.id === meta.id)) return meta.id;

  const normNis = normalizeRecoveryText(meta.nis);
  if (normNis) {
    const byNis = currentStudents.find((s) => normalizeRecoveryText(s.nis) === normNis);
    if (byNis) return byNis.id;
  }

  const normName = normalizeRecoveryText(meta.name);
  if (normName) {
    const byName = currentStudents.find((s) => normalizeRecoveryText(s.name) === normName);
    if (byName) return byName.id;
  }

  const alphaName = normalizeRecoveryAlphaNum(meta.name);
  if (alphaName) {
    const byAlpha = currentStudents.find(
      (s) => normalizeRecoveryAlphaNum(s.name) === alphaName,
    );
    if (byAlpha) return byAlpha.id;
  }

  return '';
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
    }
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
        previousName && normalizeRecoveryText(cls.name) === normalizeRecoveryText(previousName);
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
    }
  }

  return { updatedStudents, updatedClasses };
}

export interface OrphanedStudentRecoveryItem {
  subjectId: string;
  subjectName: string;
  oldStudentId: string;
  knownNis: string;
  knownName: string;
  knownOrderIndex: number | null;
  sourceLabel: string;
  scoreCount: number;
  gradePreview: string;
  attendanceCount: number;
  attendancePreview: string;
  suggestedTargetStudentId: string;
}

export interface CrossClassRecoveryCandidate {
  classId: string;
  className: string;
  academicYear: string;
  semester?: AcademicSemester;
  masterClassId?: string;
  subjectCount: number;
  subjectNames: string[];
  gradeRecordCount: number;
  attendanceSessionCount: number;
}

export interface ClassRecoveryScanResult {
  legacyStudentsCount: number;
  scannedSubjectsCount: number;
  orphanedItems: OrphanedStudentRecoveryItem[];
  crossClassCandidates: CrossClassRecoveryCandidate[];
}

export async function scanClassRecoveryData(params: {
  classId: string;
  currentStudents: Student[];
  isAdminUser: boolean;
  allMasterStudents: MasterStudent[];
  allClasses: SchoolClass[];
}): Promise<ClassRecoveryScanResult> {
  const { classId, currentStudents, allMasterStudents, allClasses } = params;
  const uid = requireUid();
  const currentIdSet = new Set(currentStudents.map((s) => s.id));

  const [legacyStudents, ownClassSubjects] = await Promise.all([
    listStudents(classId),
    listSubjects(classId, false),
  ]);
  const classSubjects = ownClassSubjects.filter((s) => s.createdBy === uid);

  const metaById = new Map<string, RecoveryStudentMeta>();
  allMasterStudents.forEach((ms) => {
    metaById.set(ms.id, {
      id: ms.id,
      nis: ms.nis || '',
      name: ms.name || '',
      gender: ms.gender,
      orderIndex: ms.orderIndex,
      sourceLabel: ms.active === false ? 'Data Induk (Nonaktif)' : 'Data Induk',
    });
  });
  legacyStudents.forEach((ls) => {
    metaById.set(ls.id, {
      id: ls.id,
      nis: ls.nis || '',
      name: ls.name || '',
      gender: ls.gender,
      orderIndex: ls.orderIndex,
      sourceLabel: 'Daftar Siswa Lama Kelas',
    });
  });

  const orphanedItems: OrphanedStudentRecoveryItem[] = [];

  for (const sub of classSubjects) {
    const [activities, grades, sessions] = await Promise.all([
      listActivities(classId, sub.id),
      listStudentGrades(classId, sub.id),
      listAttendanceSessions(classId, sub.id),
    ]);

    const activityTitleMap: Record<string, string> = {};
    activities.forEach((act) => {
      activityTitleMap[act.id] = act.title;
    });

    const orphanedIds = new Set<string>();
    Object.entries(grades).forEach(([stuId, scores]) => {
      if (currentIdSet.has(stuId)) return;
      const hasAnyScore = Object.values(scores || {}).some(
        (v) => typeof v === 'number' && !Number.isNaN(v),
      );
      if (hasAnyScore) orphanedIds.add(stuId);
    });
    sessions.forEach((sess) => {
      Object.keys(sess.records || {}).forEach((stuId) => {
        if (!currentIdSet.has(stuId) && sess.records[stuId]) {
          orphanedIds.add(stuId);
        }
      });
    });

    orphanedIds.forEach((oldStuId) => {
      const stuScores = grades[oldStuId] || {};
      const validScoreEntries = Object.entries(stuScores).filter(
        ([, val]) => typeof val === 'number' && !Number.isNaN(val),
      );
      const gradePreview = validScoreEntries
        .slice(0, 4)
        .map(([actId, val]) => `${activityTitleMap[actId] || 'Aktivitas'}: ${val}`)
        .join(', ');

      let h = 0;
      let iCount = 0;
      let sCount = 0;
      let aCount = 0;
      let bCount = 0;
      sessions.forEach((sess) => {
        const st = sess.records?.[oldStuId];
        if (st === 'H') h += 1;
        else if (st === 'I') iCount += 1;
        else if (st === 'S') sCount += 1;
        else if (st === 'A') aCount += 1;
        else if (st === 'B') bCount += 1;
      });
      const attendanceCount = h + iCount + sCount + aCount + bCount;
      const attendancePreview =
        attendanceCount > 0
          ? `${attendanceCount} pertemuan (H:${h}, S:${sCount}, I:${iCount}, A:${aCount}${bCount ? `, B:${bCount}` : ''})`
          : '-';

      const meta = metaById.get(oldStuId);
      const suggestedTargetStudentId = findAutoMatchedStudentId(meta, currentStudents);

      orphanedItems.push({
        subjectId: sub.id,
        subjectName: sub.name,
        oldStudentId: oldStuId,
        knownNis: meta?.nis || '',
        knownName: meta?.name || '',
        knownOrderIndex: typeof meta?.orderIndex === 'number' ? meta.orderIndex : null,
        sourceLabel: meta?.sourceLabel || 'ID Lama Terputus',
        scoreCount: validScoreEntries.length,
        gradePreview: gradePreview || '-',
        attendanceCount,
        attendancePreview,
        suggestedTargetStudentId,
      });
    });
  }

  orphanedItems.sort(
    (a, b) =>
      a.subjectName.localeCompare(b.subjectName, 'id') ||
      (a.knownOrderIndex ?? 9999) - (b.knownOrderIndex ?? 9999) ||
      (a.knownName || a.oldStudentId).localeCompare(b.knownName || b.oldStudentId, 'id'),
  );

  // Scan only other classes owned by the current user (never touch another teacher's data)
  const otherClasses = allClasses.filter((c) => c.id !== classId && c.createdBy === uid);
  const crossClassCandidates: CrossClassRecoveryCandidate[] = [];

  for (const other of otherClasses.slice(0, 20)) {
    try {
      const otherSubs = (await listSubjects(other.id, false)).filter((s) => s.createdBy === uid);
      if (otherSubs.length === 0) continue;
      let gradeRecordCount = 0;
      let attendanceSessionCount = 0;
      for (const s of otherSubs.slice(0, 12)) {
        const [g, sess] = await Promise.all([
          listStudentGrades(other.id, s.id),
          listAttendanceSessions(other.id, s.id),
        ]);
        gradeRecordCount += Object.keys(g).length;
        attendanceSessionCount += sess.length;
      }
      if (gradeRecordCount > 0 || attendanceSessionCount > 0 || otherSubs.length > 0) {
        crossClassCandidates.push({
          classId: other.id,
          className: other.name,
          academicYear: other.academicYear,
          semester: other.semester,
          masterClassId: other.masterClassId,
          subjectCount: otherSubs.length,
          subjectNames: otherSubs.map((s) => s.name),
          gradeRecordCount,
          attendanceSessionCount,
        });
      }
    } catch {
      // skip inaccessible classes
    }
  }

  return {
    legacyStudentsCount: legacyStudents.length,
    scannedSubjectsCount: classSubjects.length,
    orphanedItems,
    crossClassCandidates,
  };
}

export async function applyOrphanedRecoveryMapping(params: {
  classId: string;
  mappings: Array<{
    subjectId: string;
    oldStudentId: string;
    targetStudentId: string;
  }>;
  cleanOldAttendanceKeys?: boolean;
}): Promise<{
  restoredGradeStudents: number;
  restoredGradeScores: number;
  restoredAttendanceSessions: number;
  restoredAttendanceMarks: number;
}> {
  const { classId, mappings, cleanOldAttendanceKeys = true } = params;
  const validMappings = mappings.filter(
    (m) => m.subjectId && m.oldStudentId && m.targetStudentId && m.oldStudentId !== m.targetStudentId,
  );

  if (validMappings.length === 0) {
    return {
      restoredGradeStudents: 0,
      restoredGradeScores: 0,
      restoredAttendanceSessions: 0,
      restoredAttendanceMarks: 0,
    };
  }

  const bySubject = new Map<string, Array<{ oldStudentId: string; targetStudentId: string }>>();
  validMappings.forEach((m) => {
    const arr = bySubject.get(m.subjectId) || [];
    arr.push({ oldStudentId: m.oldStudentId, targetStudentId: m.targetStudentId });
    bySubject.set(m.subjectId, arr);
  });

  const uid = requireUid();
  let restoredGradeStudents = 0;
  let restoredGradeScores = 0;
  let restoredAttendanceSessions = 0;
  let restoredAttendanceMarks = 0;

  for (const [subjectId, items] of bySubject.entries()) {
    const subSnap = await getDoc(doc(db, 'classes', classId, 'subjects', subjectId));
    if (!subSnap.exists() || subSnap.data()?.createdBy !== uid) {
      throw new Error('Pemulihan hanya diperbolehkan untuk data nilai dan kehadiran milik Anda sendiri.');
    }

    const [grades, sessions] = await Promise.all([
      listStudentGrades(classId, subjectId),
      listAttendanceSessions(classId, subjectId),
    ]);

    const existingGradeIds = new Set(Object.keys(grades));
    const updatedTargetMap: Record<string, Record<string, number | null>> = {};
    const oldGradeIdsToDelete = new Set<string>();

    items.forEach(({ oldStudentId, targetStudentId }) => {
      const oldScores = grades[oldStudentId];
      if (!oldScores) return;
      const base = updatedTargetMap[targetStudentId] || { ...(grades[targetStudentId] || {}) };
      let addedAny = false;
      Object.entries(oldScores).forEach(([actId, val]) => {
        if (typeof val === 'number' && !Number.isNaN(val)) {
          if (base[actId] === undefined || base[actId] === null) {
            base[actId] = val;
            restoredGradeScores += 1;
            addedAny = true;
          }
        }
      });
      if (addedAny) {
        updatedTargetMap[targetStudentId] = base;
      }
      oldGradeIdsToDelete.add(oldStudentId);
    });

    const gradeUpdates = Object.entries(updatedTargetMap).map(([studentId, scores]) => {
      restoredGradeStudents += 1;
      return {
        studentId,
        scores,
        exists: existingGradeIds.has(studentId),
      };
    });
    if (gradeUpdates.length > 0) {
      await saveStudentGradesBatch(classId, subjectId, gradeUpdates);
    }

    const deleteIds = Array.from(oldGradeIdsToDelete);
    for (let i = 0; i < deleteIds.length; i += 400) {
      const chunk = deleteIds.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((oldStuId) => {
        batch.delete(doc(db, 'classes', classId, 'subjects', subjectId, 'studentGrades', oldStuId));
      });
      await batch.commit();
    }

    for (const sess of sessions) {
      const nextRecords = { ...(sess.records || {}) };
      let sessDirty = false;
      items.forEach(({ oldStudentId, targetStudentId }) => {
        const oldStatus = nextRecords[oldStudentId];
        if (!oldStatus) return;
        if (!nextRecords[targetStudentId]) {
          nextRecords[targetStudentId] = oldStatus;
          restoredAttendanceMarks += 1;
          sessDirty = true;
        }
        if (cleanOldAttendanceKeys && nextRecords[oldStudentId]) {
          delete nextRecords[oldStudentId];
          sessDirty = true;
        }
      });

      if (sessDirty) {
        await saveAttendanceSession(classId, subjectId, {
          id: sess.id,
          meetingNumber: sess.meetingNumber,
          date: sess.date,
          dayName: sess.dayName,
          topic: sess.topic,
          records: nextRecords,
        });
        restoredAttendanceSessions += 1;
      }
    }
  }

  return {
    restoredGradeStudents,
    restoredGradeScores,
    restoredAttendanceSessions,
    restoredAttendanceMarks,
  };
}

export async function autoRemapClassStudentRecords(params: {
  classId: string;
  targetStudents: Student[];
  isAdminUser: boolean;
  allMasterStudents: MasterStudent[];
}): Promise<{
  restoredGradeStudents: number;
  restoredGradeScores: number;
  restoredAttendanceSessions: number;
  restoredAttendanceMarks: number;
}> {
  const { classId, targetStudents, allMasterStudents } = params;
  if (targetStudents.length === 0) {
    return {
      restoredGradeStudents: 0,
      restoredGradeScores: 0,
      restoredAttendanceSessions: 0,
      restoredAttendanceMarks: 0,
    };
  }

  const scan = await scanClassRecoveryData({
    classId,
    currentStudents: targetStudents,
    isAdminUser: false,
    allMasterStudents,
    allClasses: [],
  });

  const autoMappings = scan.orphanedItems
    .filter((item) => Boolean(item.suggestedTargetStudentId))
    .map((item) => ({
      subjectId: item.subjectId,
      oldStudentId: item.oldStudentId,
      targetStudentId: item.suggestedTargetStudentId,
    }));

  if (autoMappings.length === 0) {
    return {
      restoredGradeStudents: 0,
      restoredGradeScores: 0,
      restoredAttendanceSessions: 0,
      restoredAttendanceMarks: 0,
    };
  }

  return applyOrphanedRecoveryMapping({
    classId,
    mappings: autoMappings,
    cleanOldAttendanceKeys: true,
  });
}

export async function importClassSubjectsFromSourceClass(params: {
  sourceClassId: string;
  targetClassId: string;
  targetStudents: Student[];
  allMasterStudents: MasterStudent[];
  isAdminUser: boolean;
}): Promise<{
  importedSubjects: number;
  importedChapters: number;
  importedActivities: number;
  importedGradeStudents: number;
  importedAttendanceSessions: number;
}> {
  const { sourceClassId, targetClassId, targetStudents, allMasterStudents } = params;
  const uid = requireUid();
  if (sourceClassId === targetClassId) {
    throw new Error('Kelas sumber dan kelas tujuan tidak boleh sama.');
  }

  const [sourceClassSnap, targetClassSnap] = await Promise.all([
    getDoc(doc(db, 'classes', sourceClassId)),
    getDoc(doc(db, 'classes', targetClassId)),
  ]);
  if (
    !sourceClassSnap.exists() ||
    sourceClassSnap.data()?.createdBy !== uid ||
    !targetClassSnap.exists() ||
    targetClassSnap.data()?.createdBy !== uid
  ) {
    throw new Error('Pemulihan lintas kelas hanya berlaku untuk kelas dan data milik Anda sendiri.');
  }

  const [sourceLegacyStudents, rawSourceSubjects, rawTargetSubjects] = await Promise.all([
    listStudents(sourceClassId),
    listSubjects(sourceClassId, false),
    listSubjects(targetClassId, false),
  ]);
  const sourceSubjects = rawSourceSubjects.filter((s) => s.createdBy === uid);
  const targetSubjects = rawTargetSubjects.filter((s) => s.createdBy === uid);

  const sourceMetaMap = new Map<string, RecoveryStudentMeta>();
  allMasterStudents.forEach((ms) => {
    sourceMetaMap.set(ms.id, {
      id: ms.id,
      nis: ms.nis || '',
      name: ms.name || '',
      gender: ms.gender,
      orderIndex: ms.orderIndex,
      sourceLabel: 'Data Induk',
    });
  });
  sourceLegacyStudents.forEach((ls) => {
    sourceMetaMap.set(ls.id, {
      id: ls.id,
      nis: ls.nis || '',
      name: ls.name || '',
      gender: ls.gender,
      orderIndex: ls.orderIndex,
      sourceLabel: 'Siswa Kelas Sumber',
    });
  });

  let importedSubjects = 0;
  let importedChapters = 0;
  let importedActivities = 0;
  let importedGradeStudents = 0;
  let importedAttendanceSessions = 0;

  for (const srcSub of sourceSubjects) {
    let destSub = targetSubjects.find((ts) =>
      srcSub.masterSubjectId && ts.masterSubjectId
        ? ts.masterSubjectId === srcSub.masterSubjectId
        : normalizeRecoveryText(ts.name) === normalizeRecoveryText(srcSub.name),
    );

    if (!destSub) {
      const newSubId = await saveSubject(targetClassId, {
        name: srcSub.name,
        teacherEmail: srcSub.teacherEmail,
        teacherName: srcSub.teacherName,
        kkm: srcSub.kkm,
        masterSubjectId: srcSub.masterSubjectId,
        isVocationalB5: srcSub.isVocationalB5,
        majorId: srcSub.majorId,
        majorName: srcSub.majorName,
        mergedMasterClassIds: srcSub.mergedMasterClassIds,
      });
      destSub = {
        ...srcSub,
        id: newSubId,
        classId: targetClassId,
      };
      targetSubjects.push(destSub);
      importedSubjects += 1;
    }

    const [srcChapters, srcActivities, srcGrades, srcSessions, destChapters, destActivities, destGrades, destSessions] =
      await Promise.all([
        listChapters(sourceClassId, srcSub.id),
        listActivities(sourceClassId, srcSub.id),
        listStudentGrades(sourceClassId, srcSub.id),
        listAttendanceSessions(sourceClassId, srcSub.id),
        listChapters(targetClassId, destSub.id),
        listActivities(targetClassId, destSub.id),
        listStudentGrades(targetClassId, destSub.id),
        listAttendanceSessions(targetClassId, destSub.id),
      ]);

    const chapterIdMap: Record<string, string> = {};
    let nextChapOrder = destChapters.reduce((m, c) => Math.max(m, c.orderIndex || 0), 0) + 1;
    for (const sc of srcChapters) {
      const normTitle = normalizeRecoveryText(stripBabPrefix(sc.title) || sc.title);
      const existing = destChapters.find(
        (dc) => normalizeRecoveryText(stripBabPrefix(dc.title) || dc.title) === normTitle,
      );
      if (existing) {
        chapterIdMap[sc.id] = existing.id;
      } else {
        const newChId = await saveChapter(targetClassId, destSub.id, {
          title: sc.title,
          learningObjective: sc.learningObjective,
          orderIndex: nextChapOrder++,
        });
        chapterIdMap[sc.id] = newChId;
        destChapters.push({ ...sc, id: newChId, classId: targetClassId, subjectId: destSub.id });
        importedChapters += 1;
      }
    }

    const activityIdMap: Record<string, string> = {};
    let nextActOrder = destActivities.reduce((m, a) => Math.max(m, a.orderIndex || 0), 0) + 1;
    for (const sa of srcActivities) {
      const mappedChId =
        sa.category === 'chapter_activity' && sa.chapterId ? chapterIdMap[sa.chapterId] || '' : '';
      const existing = destActivities.find(
        (da) =>
          da.category === sa.category &&
          normalizeRecoveryText(da.title) === normalizeRecoveryText(sa.title) &&
          da.date === sa.date &&
          da.activityType === sa.activityType &&
          (da.category !== 'chapter_activity' || da.chapterId === mappedChId),
      );
      if (existing) {
        activityIdMap[sa.id] = existing.id;
      } else {
        const docData =
          sa.hasPhoto || sa.docText
            ? await getActivityDocumentation(sourceClassId, srcSub.id, sa.id)
            : null;
        const newActId = await saveActivity(targetClassId, destSub.id, {
          chapterId: mappedChId,
          category: sa.category,
          title: sa.title,
          date: sa.date,
          dayName: sa.dayName,
          activityType: sa.activityType,
          customTypeLabel: sa.customTypeLabel,
          docText: docData?.docText || sa.docText,
          docPhotoDataUrl: docData?.docPhotoDataUrl,
          hasPhoto: sa.hasPhoto,
          orderIndex: nextActOrder++,
        });
        activityIdMap[sa.id] = newActId;
        destActivities.push({
          ...sa,
          id: newActId,
          classId: targetClassId,
          subjectId: destSub.id,
          chapterId: mappedChId,
        });
        importedActivities += 1;
      }
    }

    // Remap student grades
    const existingDestGradeIds = new Set(Object.keys(destGrades));
    const gradeUpdatesMap: Record<string, Record<string, number | null>> = {};
    Object.entries(srcGrades).forEach(([srcStuId, scores]) => {
      const meta = sourceMetaMap.get(srcStuId);
      const targetStuId = findAutoMatchedStudentId(meta, targetStudents) || srcStuId;
      const base = gradeUpdatesMap[targetStuId] || { ...(destGrades[targetStuId] || {}) };
      let added = false;
      Object.entries(scores || {}).forEach(([oldActId, val]) => {
        if (typeof val === 'number' && !Number.isNaN(val)) {
          const newActId = activityIdMap[oldActId] || oldActId;
          if (base[newActId] === undefined || base[newActId] === null) {
            base[newActId] = val;
            added = true;
          }
        }
      });
      if (added) gradeUpdatesMap[targetStuId] = base;
    });

    const gradeBatch = Object.entries(gradeUpdatesMap).map(([studentId, scores]) => {
      importedGradeStudents += 1;
      return { studentId, scores, exists: existingDestGradeIds.has(studentId) };
    });
    if (gradeBatch.length > 0) {
      await saveStudentGradesBatch(targetClassId, destSub.id, gradeBatch);
    }

    // Remap attendance sessions
    let nextMeeting = destSessions.reduce((m, s) => Math.max(m, s.meetingNumber || 0), 0) + 1;
    for (const ss of srcSessions) {
      const mappedRecords: Record<string, AttendanceStatus> = {};
      Object.entries(ss.records || {}).forEach(([srcStuId, status]) => {
        const meta = sourceMetaMap.get(srcStuId);
        const targetStuId = findAutoMatchedStudentId(meta, targetStudents) || srcStuId;
        if (targetStuId && status) {
          mappedRecords[targetStuId] = status;
        }
      });

      const existingSess = destSessions.find(
        (ds) =>
          ds.date === ss.date &&
          (ds.meetingNumber === ss.meetingNumber ||
            normalizeRecoveryText(ds.topic) === normalizeRecoveryText(ss.topic)),
      );
      if (existingSess) {
        const mergedRecords = { ...mappedRecords, ...(existingSess.records || {}) };
        await saveAttendanceSession(targetClassId, destSub.id, {
          id: existingSess.id,
          meetingNumber: existingSess.meetingNumber,
          date: existingSess.date,
          dayName: existingSess.dayName,
          topic: existingSess.topic || ss.topic,
          records: mergedRecords,
        });
      } else {
        await saveAttendanceSession(targetClassId, destSub.id, {
          meetingNumber: nextMeeting++,
          date: ss.date,
          dayName: ss.dayName,
          topic: ss.topic,
          records: mappedRecords,
        });
        importedAttendanceSessions += 1;
      }
    }
  }

  return {
    importedSubjects,
    importedChapters,
    importedActivities,
    importedGradeStudents,
    importedAttendanceSessions,
  };
}




