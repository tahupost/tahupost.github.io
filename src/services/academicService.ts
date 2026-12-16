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
  MasterSubject,
  SchoolClass,
  SchoolExcelFormat,
  StaffAccount,
  Student,
  StudentGradeRecord,
  Subject,
  createClientId,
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
      Boolean(isAdminOverride) ||
      staff?.role === 'admin' ||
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
  },
): Promise<string> {
  const uid = requireUid();
  const id = input.id || createClientId('sub');
  const path = `classes/${classId}/subjects/${id}`;
  const ref = doc(db, 'classes', classId, 'subjects', id);

  const payload = {
    name: input.name.trim().slice(0, FIELD_LIMITS.subjectNameMax),
    teacherEmail: input.teacherEmail.trim().toLowerCase().slice(0, FIELD_LIMITS.emailMax),
    teacherName: input.teacherName.trim().slice(0, FIELD_LIMITS.displayNameMax),
    kkm: Math.min(100, Math.max(0, Number(input.kkm) || 75)),
    masterSubjectId: (input.masterSubjectId || '').trim().slice(0, 128),
    isVocationalB5: Boolean(input.isVocationalB5),
    majorId: (input.majorId || '').trim().slice(0, 128),
    majorName: (input.majorName || '').trim().slice(0, FIELD_LIMITS.majorNameMax),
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
    const batch = writeBatch(db);
    updates.forEach((item) => {
      const ref = doc(db, 'classes', classId, 'subjects', subjectId, 'studentGrades', item.studentId);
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
  academicYear: string;
  semester: AcademicSemester;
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
    academicYear: input.academicYear.trim().slice(0, FIELD_LIMITS.academicYearMax),
    semester: (input.semester === 'Genap' ? 'Genap' : 'Ganjil') as AcademicSemester,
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



