import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CloudUpload,
  Copy,
  Database,
  Edit3,
  Eye,
  EyeOff,
  FolderPlus,
  GitMerge,
  Layers,
  Plus,
  Share2,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { ModalOverlay } from './MotionPrimitives';
import { AdaptiveTabGroup } from './AdaptiveTabGroup';
import { ACADEMIC_TABLE_TOKENS, AcademicTableViewport } from './AcademicTable';
import {
  ClassCreatorInfo,
  GradeXMergeEntry,
  bulkImportStudents,
  deleteSchoolClass,
  deleteStudent,
  deleteSubject,
  listSubjects,
  mergeGradeXMajorSubjects,
  saveSchoolClass,
  saveStudent,
  saveSubject,
  sortClassesNewestFirst,
} from '../services/academicService';
import {
  AcademicSemester,
  FIELD_LIMITS,
  GradeLevel,
  MasterClass,
  MasterMajor,
  MasterStudent,
  MasterSubject,
  SchoolClass,
  Student,
  Subject,
  formatAcademicYearWithSemester,
  formatAdaptiveStudentName,
  getDefaultAcademicPeriod,
  isGeneralMajorClass,
  isGradeXClass,
  resolveSubjectShortId,
} from '../types/academic';
import { useDeleteConfirm } from '../context/DeleteConfirmContext';
import {
  getBodyCellCrosshairClass,
  getCrosshairKind,
  getHeaderCrosshairClass,
  isColumnInCrosshair,
  useAdaptiveNameTier,
  useStickyTableScroll,
  useTableCrosshair,
} from '../hooks/useTableInteractions';
import { SeamlessSelect } from './SeamlessSelect';
import { ListSkeleton, SkeletonBox, TableSkeleton } from './SkeletonPrimitives';

interface Props {
  classes: SchoolClass[];
  selectedClassId: string;
  onSelectClass: (id: string) => void;
  subjects: Subject[];
  selectedSubjectId: string;
  onSelectSubject: (id: string) => void;
  students: Student[];
  studentRosterInfo: { source: 'master' | 'legacy'; label: string };
  masterMajors: MasterMajor[];
  masterSubjects: MasterSubject[];
  masterClasses: MasterClass[];
  masterStudents: MasterStudent[];
  isAdmin: boolean;
  canManageMasterData?: boolean;
  canCreateClass: boolean;
  creatorDisplayMap?: Record<string, ClassCreatorInfo>;
  currentUserUid: string;
  currentUserEmail: string;
  currentUserName: string;
  onReloadClasses: () => Promise<void>;
  onReloadClassChildren: () => Promise<void>;
  onSelectClassAndSubject?: (classId: string, subjectId: string) => void;
  onReloadSubjectData?: () => Promise<void>;
  onOpenMasterDashboard?: (
    tab?: 'classes' | 'subjects' | 'students' | 'merge',
  ) => void;
  onOpenAllTeacherClasses?: () => void;
  onOpenShareSubject?: (schoolClass: SchoolClass, subject: Subject) => void;
  isLoadingChildren?: boolean;
  pendingStudentIds?: Set<string>;
}

interface MergeCandidateGroup {
  key: string;
  subjectName: string;
  teacherName: string;
  teacherEmail: string;
  entries: GradeXMergeEntry[];
}

const GRADE_LEVEL_OPTIONS: { value: GradeLevel; label: string }[] = [
  { value: 'X', label: 'Kelas X (10)' },
  { value: 'XI', label: 'Kelas XI (11)' },
  { value: 'XII', label: 'Kelas XII (12)' },
  { value: 'Lainnya', label: 'Lainnya' },
];

const SEMESTER_OPTIONS: { value: AcademicSemester; label: string }[] = [
  { value: 'Ganjil', label: 'Semester Ganjil' },
  { value: 'Genap', label: 'Semester Genap' },
];

export const ClassSubjectManager: React.FC<Props> = ({
  classes,
  selectedClassId,
  onSelectClass,
  subjects,
  selectedSubjectId,
  onSelectSubject,
  students,
  studentRosterInfo,
  masterMajors,
  masterSubjects,
  masterClasses,
  masterStudents,
  isAdmin,
  canManageMasterData,
  canCreateClass,
  creatorDisplayMap,
  currentUserUid,
  currentUserEmail,
  currentUserName,
  onReloadClasses,
  onReloadClassChildren,
  onSelectClassAndSubject,
  onReloadSubjectData,
  onOpenMasterDashboard,
  onOpenAllTeacherClasses,
  onOpenShareSubject,
  isLoadingChildren = false,
  pendingStudentIds,
}) => {
  const { requestDelete } = useDeleteConfirm();
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const adaptiveNameTier = useAdaptiveNameTier();
  const { activeCell, selectCell } = useTableCrosshair();

  const [activeTab, setActiveTab] = useState<'subjects' | 'students'>('subjects');
  useStickyTableScroll(tableScrollRef, `${activeTab}:${isLoadingChildren}:${students.length > 0}`);

  // ==================== WORKSPACE CLASS MODAL STATE ====================
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<SchoolClass | null>(null);
  const [selectedMasterClassId, setSelectedMasterClassId] = useState('');
  const [className, setClassName] = useState('');
  const [academicYear, setAcademicYear] = useState(() => getDefaultAcademicPeriod().academicYear);
  const [semester, setSemester] = useState<AcademicSemester>(() => getDefaultAcademicPeriod().semester);
  const [gradeLevel, setGradeLevel] = useState<GradeLevel>('X');
  const [classMajorId, setClassMajorId] = useState('');
  const [homeroomTeacher, setHomeroomTeacher] = useState('');
  const [savingClass, setSavingClass] = useState(false);

  // ==================== WORKSPACE SUBJECT MODAL STATE ====================
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [selectedMasterSubjectId, setSelectedMasterSubjectId] = useState('');
  const [subjectName, setSubjectName] = useState('');
  const [subjectIsVocationalB5, setSubjectIsVocationalB5] = useState(false);
  const [subjectMajorId, setSubjectMajorId] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [kkm, setKkm] = useState(75);
  const [savingSubject, setSavingSubject] = useState(false);
  const [revealedShortIds, setRevealedShortIds] = useState<Record<string, boolean>>({});
  const [copiedShortId, setCopiedShortId] = useState<string | null>(null);

  // ==================== LEGACY STUDENT MODAL STATE ====================
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [studentNis, setStudentNis] = useState('');
  const [studentName, setStudentName] = useState('');
  const [studentGender, setStudentGender] = useState<'L' | 'P'>('L');
  const [savingStudent, setSavingStudent] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [importingBulk, setImportingBulk] = useState(false);

  // ==================== GRADE X MAJOR MERGE MODAL STATE ====================
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [loadingMergeCandidates, setLoadingMergeCandidates] = useState(false);
  const [mergeGroups, setMergeGroups] = useState<MergeCandidateGroup[]>([]);
  const [selectedMergeGroupKey, setSelectedMergeGroupKey] = useState('');
  const [mergeCheckedClassIds, setMergeCheckedClassIds] = useState<string[]>([]);
  const [mergeTargetClassId, setMergeTargetClassId] = useState('');
  const [mergeTargetClassName, setMergeTargetClassName] = useState('');
  const [mergeClassNameManual, setMergeClassNameManual] = useState(false);
  const [mergeRemoveSources, setMergeRemoveSources] = useState(true);
  const [mergingMajors, setMergingMajors] = useState(false);
  const [mergeError, setMergeError] = useState('');
  const [mergeSuccessMsg, setMergeSuccessMsg] = useState('');

  const selectedClass = classes.find((c) => c.id === selectedClassId) || null;
  const gradeXClasses = useMemo(() => classes.filter((c) => isGradeXClass(c)), [classes]);
  const masterClassMap = useMemo(() => {
    const map: Record<string, MasterClass> = {};
    masterClasses.forEach((mc) => {
      map[mc.id] = mc;
    });
    return map;
  }, [masterClasses]);
  const activeMasterClasses = useMemo(
    () => masterClasses.filter((mc) => mc.active !== false && !isGeneralMajorClass(mc)),
    [masterClasses],
  );
  const activeMasterMajors = useMemo(
    () => masterMajors.filter((mm) => mm.active !== false),
    [masterMajors],
  );
  const activeMasterSubjects = useMemo(
    () => masterSubjects.filter((ms) => ms.active !== false),
    [masterSubjects],
  );

  const masterMajorMap = useMemo(() => {
    const map: Record<string, MasterMajor> = {};
    masterMajors.forEach((mm) => {
      map[mm.id] = mm;
    });
    return map;
  }, [masterMajors]);

  const getClassCreatorLabel = (cls: SchoolClass): string => {
    const info = cls.createdBy ? creatorDisplayMap?.[cls.createdBy] : undefined;
    if (info?.name) return info.name;
    if (currentUserUid && cls.createdBy === currentUserUid) {
      return currentUserName || currentUserEmail || 'Anda';
    }
    if (cls.id === selectedClassId) {
      const matchedSub = subjects.find(
        (sub) => sub.createdBy === cls.createdBy && (sub.teacherName || sub.teacherEmail),
      );
      if (matchedSub) return matchedSub.teacherName || matchedSub.teacherEmail;
    }
    return cls.createdBy ? `Pengguna (${cls.createdBy.slice(0, 6)}...)` : '';
  };

  const displayedClasses = useMemo(() => {
    const sorted = sortClassesNewestFirst(classes);
    return isAdmin ? sorted.slice(0, 5) : sorted;
  }, [classes, isAdmin]);

  // ==================== WORKSPACE CLASS HANDLERS ====================
  const applyMasterClassSelection = (mcId: string) => {
    setSelectedMasterClassId(mcId);
    const mc = activeMasterClasses.find((item) => item.id === mcId);
    if (!mc) return;
    setClassName(mc.name);
    setGradeLevel(mc.gradeLevel || 'Lainnya');
    setClassMajorId(mc.majorId || '');
    setHomeroomTeacher(mc.homeroomTeacher || '');
  };

  const openNewClass = () => {
    const defaultPeriod = getDefaultAcademicPeriod(new Date());
    setEditingClass(null);
    setAcademicYear(defaultPeriod.academicYear);
    setSemester(defaultPeriod.semester);
    if (activeMasterClasses.length > 0) {
      applyMasterClassSelection(activeMasterClasses[0].id);
    } else {
      setSelectedMasterClassId('');
      setClassName('');
      setGradeLevel('X');
      setClassMajorId('');
      setHomeroomTeacher('');
    }
    setClassModalOpen(true);
  };

  const openEditClass = (cls: SchoolClass) => {
    const fallbackPeriod = getDefaultAcademicPeriod(new Date());
    setEditingClass(cls);
    setSelectedMasterClassId(cls.masterClassId || '');
    setClassName(cls.name);
    setAcademicYear(cls.academicYear || fallbackPeriod.academicYear);
    setSemester(cls.semester || fallbackPeriod.semester);
    setGradeLevel(cls.gradeLevel || 'Lainnya');
    setClassMajorId(cls.majorId || '');
    setHomeroomTeacher(cls.homeroomTeacher || '');
    setClassModalOpen(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenMaster = activeMasterClasses.find((mc) => mc.id === selectedMasterClassId);

    // Non-admin teachers must select from Admin Master Classes
    if (!isAdmin && !editingClass && !chosenMaster) return;

    const finalName = chosenMaster && !isAdmin ? chosenMaster.name : className.trim();
    const finalYear = academicYear.trim();
    const finalSemester: AcademicSemester = semester === 'Genap' ? 'Genap' : 'Ganjil';
    const finalGrade: GradeLevel =
      chosenMaster && !isAdmin ? chosenMaster.gradeLevel : gradeLevel;
    const finalMajorId = chosenMaster ? chosenMaster.majorId : classMajorId;
    const finalMajorName = finalMajorId ? masterMajorMap[finalMajorId]?.name || '' : '';
    const finalHomeroom =
      chosenMaster && !isAdmin ? chosenMaster.homeroomTeacher || '' : homeroomTeacher;
    const nextMasterClassId = selectedMasterClassId || editingClass?.masterClassId || '';

    if (!finalName || !finalYear) return;

    setSavingClass(true);
    try {
      const savedId = await saveSchoolClass({
        id: editingClass?.id,
        name: finalName,
        academicYear: finalYear,
        semester: finalSemester,
        gradeLevel: finalGrade,
        majorId: finalMajorId,
        majorName: finalMajorName,
        masterClassId: nextMasterClassId,
        homeroomTeacher: finalHomeroom,
      });

      setClassModalOpen(false);
      await onReloadClasses();
      onSelectClass(savedId);
      await onReloadClassChildren();
      await onReloadSubjectData?.();
    } finally {
      setSavingClass(false);
    }
  };

  const handleDeleteClass = (cls: SchoolClass) => {
    requestDelete({
      key: `class:${cls.id}`,
      title: 'Menghapus Kelas',
      targetLabel: cls.name,
      description: `${formatAcademicYearWithSemester(cls.academicYear, cls.semester)}${cls.homeroomTeacher ? ` · Wali Kelas: ${cls.homeroomTeacher}` : ''}. Data mapel, nilai, dan kehadiran pada kelas kerja ini akan dihapus.`,
      onConfirm: async () => {
        await deleteSchoolClass(cls.id);
        await onReloadClasses();
      },
    });
  };

  // ==================== WORKSPACE SUBJECT HANDLERS ====================
  const applyMasterSubjectSelection = (msId: string) => {
    setSelectedMasterSubjectId(msId);
    const ms = activeMasterSubjects.find((item) => item.id === msId);
    if (!ms) return;
    setSubjectName(ms.name);
    setSubjectIsVocationalB5(Boolean(ms.isVocationalB5));
    setKkm(ms.defaultKkm || 75);
    if (!ms.isVocationalB5) {
      setSubjectMajorId('');
    } else if (selectedClass?.majorId) {
      setSubjectMajorId(selectedClass.majorId);
    } else if (activeMasterMajors.length > 0 && !subjectMajorId) {
      setSubjectMajorId(activeMasterMajors[0].id);
    }
  };

  const openNewSubject = () => {
    setEditingSubject(null);
    setTeacherName(currentUserName);
    setSubjectMajorId(selectedClass?.majorId || '');
    if (activeMasterSubjects.length > 0) {
      applyMasterSubjectSelection(activeMasterSubjects[0].id);
    } else {
      setSelectedMasterSubjectId('');
      setSubjectName('');
      setSubjectIsVocationalB5(false);
      setKkm(75);
    }
    setSubjectModalOpen(true);
  };

  const openEditSubject = (sub: Subject) => {
    setEditingSubject(sub);
    setSelectedMasterSubjectId(sub.masterSubjectId || '');
    setSubjectName(sub.name);
    setSubjectIsVocationalB5(Boolean(sub.isVocationalB5));
    setSubjectMajorId(sub.majorId || selectedClass?.majorId || '');
    setTeacherName(sub.teacherName || '');
    setKkm(sub.kkm || 75);
    setSubjectModalOpen(true);
  };

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId) return;
    const chosenMaster = activeMasterSubjects.find((ms) => ms.id === selectedMasterSubjectId);
    if (!isAdmin && !editingSubject && !chosenMaster) return;

    const finalName = chosenMaster && !isAdmin ? chosenMaster.name : subjectName.trim();
    const finalIsB5 = chosenMaster && !isAdmin ? Boolean(chosenMaster.isVocationalB5) : subjectIsVocationalB5;
    const hasMergedClasses = Boolean(editingSubject?.mergedMasterClassIds?.length);
    const finalMajorId = hasMergedClasses ? '' : selectedClass?.majorId || '';
    const finalMajorName = hasMergedClasses
      ? editingSubject?.majorName || selectedClass?.majorName || ''
      : selectedClass?.majorName || '';

    const finalTeacherName = editingSubject
      ? (
          editingSubject.teacherName ||
          (editingSubject.createdBy === currentUserUid ? currentUserName : '')
        ).trim()
      : (currentUserName || currentUserEmail).trim();
    const finalTeacherEmail = editingSubject
      ? (editingSubject.teacherEmail || currentUserEmail).trim()
      : currentUserEmail.trim();

    if (!finalName) return;

    setSavingSubject(true);
    try {
      const savedId = await saveSubject(selectedClassId, {
        id: editingSubject?.id,
        name: finalName,
        teacherName: finalTeacherName,
        teacherEmail: finalTeacherEmail,
        kkm,
        masterSubjectId: selectedMasterSubjectId || editingSubject?.masterSubjectId || '',
        isVocationalB5: finalIsB5,
        majorId: finalMajorId,
        majorName: finalMajorName,
        mergedMasterClassIds: editingSubject?.mergedMasterClassIds,
      });
      setSubjectModalOpen(false);
      await onReloadClassChildren();
      onSelectSubject(savedId);
    } finally {
      setSavingSubject(false);
    }
  };

  const handleDeleteSubject = (sub: Subject) => {
    const targetClassId = selectedClassId;
    if (!targetClassId) return;
    requestDelete({
      key: `subject:${targetClassId}:${sub.id}`,
      title: 'Menghapus Mata Pelajaran',
      targetLabel: sub.name,
      description: `${selectedClass ? `Kelas ${selectedClass.name} · ` : ''}KKM ${sub.kkm}${sub.teacherName ? ` · Pengampu: ${sub.teacherName}` : ''}. Nilai dan daftar hadir mapel ini akan terhapus.`,
      onConfirm: async () => {
        await deleteSubject(targetClassId, sub.id);
        await onReloadClassChildren();
      },
    });
  };

  // ==================== LEGACY STUDENT HANDLERS ====================
  const openNewStudent = () => {
    setEditingStudent(null);
    setStudentNis('');
    setStudentName('');
    setStudentGender('L');
    setStudentModalOpen(true);
  };

  const openEditStudent = (stu: Student) => {
    setEditingStudent(stu);
    setStudentNis(stu.nis || '');
    setStudentName(stu.name);
    setStudentGender(stu.gender);
    setStudentModalOpen(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId || !studentName.trim()) return;
    setSavingStudent(true);
    try {
      await saveStudent(selectedClassId, {
        id: editingStudent?.id,
        nis: studentNis,
        name: studentName,
        gender: studentGender,
        orderIndex: editingStudent ? editingStudent.orderIndex : students.length + 1,
      });
      setStudentModalOpen(false);
      await onReloadClassChildren();
    } finally {
      setSavingStudent(false);
    }
  };

  const parseBulkRows = (text: string) => {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return lines.map((line) => {
      const parts = line.split(/[|,\t;]+/).map((p) => p.trim());
      if (parts.length >= 2 && /^\d+/.test(parts[0])) {
        const g = parts[2]?.toUpperCase() === 'P' ? 'P' : 'L';
        return { nis: parts[0], name: parts[1], gender: g as 'L' | 'P' };
      }
      return { nis: '', name: parts[0], gender: 'L' as 'L' | 'P' };
    });
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId || !bulkText.trim()) return;
    const parsed = parseBulkRows(bulkText);
    if (parsed.length === 0) return;
    setImportingBulk(true);
    try {
      await bulkImportStudents(selectedClassId, parsed, students.length + 1);
      setBulkText('');
      setBulkOpen(false);
      await onReloadClassChildren();
    } finally {
      setImportingBulk(false);
    }
  };

  const handleDeleteStudent = (stu: Student) => {
    const targetClassId = selectedClassId;
    if (!targetClassId) return;
    requestDelete({
      key: `student:${targetClassId}:${stu.id}`,
      title: 'Menghapus Data Siswa',
      targetLabel: stu.name,
      description: `NIS: ${stu.nis || '-'} · ${stu.gender === 'P' ? 'Perempuan' : 'Laki-laki'}${selectedClass ? ` · Kelas ${selectedClass.name}` : ''}.`,
      onConfirm: async () => {
        await deleteStudent(targetClassId, stu.id);
        await onReloadClassChildren();
      },
    });
  };

  const buildMergedGradeXClassName = (entries: GradeXMergeEntry[]) => {
    const tokens = Array.from(
      new Set(
        entries
          .map((e) => {
            const cleaned = e.classObj.name.replace(/^(?:kelas\s+)?(?:x|10)\s*/i, '').trim();
            return cleaned || e.classObj.majorName || e.classObj.name;
          })
          .filter(Boolean),
      ),
    );
    if (tokens.length === 0) return 'X Gabungan';
    if (tokens.length === 1) return `X ${tokens[0]}`;
    return `X (${tokens.join(' + ')})`.slice(0, FIELD_LIMITS.classNameMax);
  };

  const applyMergeGroupSelection = (
    group: MergeCandidateGroup | undefined,
    preferredClassId?: string,
  ) => {
    if (!group) {
      setMergeCheckedClassIds([]);
      setMergeTargetClassId('');
      setMergeTargetClassName('');
      return;
    }
    const allClassIds = group.entries.map((e) => e.classObj.id);
    const defaultTargetId =
      preferredClassId && allClassIds.includes(preferredClassId)
        ? preferredClassId
        : allClassIds[0] || '';
    setMergeCheckedClassIds(allClassIds);
    setMergeTargetClassId(defaultTargetId);
    setMergeTargetClassName(buildMergedGradeXClassName(group.entries));
    setMergeClassNameManual(false);
  };

  const openGradeXMergeModal = async () => {
    setMergeModalOpen(true);
    setMergeError('');
    setLoadingMergeCandidates(true);
    try {
      const perClassSubjects = await Promise.all(
        gradeXClasses.map(async (cls) => ({
          classObj: cls,
          subs: await listSubjects(cls.id, isAdmin),
        })),
      );

      const groupMap = new Map<string, MergeCandidateGroup>();
      perClassSubjects.forEach(({ classObj, subs }) => {
        subs.forEach((sub) => {
          const subjectKey = sub.masterSubjectId
            ? `id:${sub.masterSubjectId}`
            : `name:${sub.name.trim().toLowerCase()}`;
          const teacherEmailNorm = sub.teacherEmail.trim().toLowerCase();
          const teacherNameNorm = sub.teacherName.trim().toLowerCase();
          const teacherKey = teacherEmailNorm || teacherNameNorm || sub.createdBy;
          const fullKey = `${subjectKey}::${teacherKey}`;

          const existing = groupMap.get(fullKey);
          if (existing) {
            if (!existing.entries.some((e) => e.classObj.id === classObj.id)) {
              existing.entries.push({ classObj, subject: sub });
            }
          } else {
            groupMap.set(fullKey, {
              key: fullKey,
              subjectName: sub.name,
              teacherName: sub.teacherName || currentUserName || 'Guru Pengampu',
              teacherEmail: sub.teacherEmail || '',
              entries: [{ classObj, subject: sub }],
            });
          }
        });
      });

      const eligible = Array.from(groupMap.values()).filter((g) => g.entries.length >= 2);
      setMergeGroups(eligible);

      const currentMatch = eligible.find((g) =>
        g.entries.some(
          (e) => e.classObj.id === selectedClassId && e.subject.id === selectedSubjectId,
        ),
      );
      const chosenGroup = currentMatch || eligible[0];
      setSelectedMergeGroupKey(chosenGroup?.key || '');
      applyMergeGroupSelection(chosenGroup, selectedClassId);
    } catch (err) {
      setMergeError(err instanceof Error ? err.message : 'Gagal memuat kandidat merger kelas X.');
    } finally {
      setLoadingMergeCandidates(false);
    }
  };

  const activeMergeGroup = useMemo(
    () => mergeGroups.find((g) => g.key === selectedMergeGroupKey) || null,
    [mergeGroups, selectedMergeGroupKey],
  );

  const toggleMergeCheckedClass = (classId: string) => {
    if (!activeMergeGroup) return;
    const nextIds = mergeCheckedClassIds.includes(classId)
      ? mergeCheckedClassIds.filter((id) => id !== classId)
      : [...mergeCheckedClassIds, classId];
    setMergeCheckedClassIds(nextIds);
    if (!nextIds.includes(mergeTargetClassId)) {
      setMergeTargetClassId(nextIds[0] || '');
    }
    if (!mergeClassNameManual) {
      const checkedEntries = activeMergeGroup.entries.filter((e) =>
        nextIds.includes(e.classObj.id),
      );
      setMergeTargetClassName(buildMergedGradeXClassName(checkedEntries));
    }
  };

  const handleExecuteGradeXMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMergeGroup) return;
    const checkedEntries = activeMergeGroup.entries.filter((item) =>
      mergeCheckedClassIds.includes(item.classObj.id),
    );
    if (checkedEntries.length < 2) {
      setMergeError('Pilih minimal 2 kelas jurusan berbeda untuk digabungkan.');
      return;
    }
    const targetEntry =
      checkedEntries.find((item) => item.classObj.id === mergeTargetClassId) || checkedEntries[0];
    const sourceEntries = checkedEntries.filter(
      (item) => item.classObj.id !== targetEntry.classObj.id,
    );
    if (sourceEntries.length === 0) return;

    setMergingMajors(true);
    setMergeError('');
    try {
      const result = await mergeGradeXMajorSubjects({
        target: targetEntry,
        sources: sourceEntries,
        targetClassName: mergeTargetClassName.trim() || targetEntry.classObj.name,
        removeSourceSubjects: mergeRemoveSources,
        isAdminUser: isAdmin,
        masterClassMap,
      });

      setMergeModalOpen(false);
      setMergeSuccessMsg(
        `Berhasil menyatukan ${checkedEntries.length} jurusan ke "${mergeTargetClassName.trim() || targetEntry.classObj.name}" (${result.mergedChapters} Bab, ${result.mergedActivities} aktivitas, ${result.mergedGradeRecords} data nilai siswa, ${result.mergedAttendanceSessions} pertemuan hadir).`,
      );
      await onReloadClasses();
      onSelectClassAndSubject?.(result.targetClassId, result.targetSubjectId);
      await onReloadClassChildren();
      await onReloadSubjectData?.();
    } catch (err) {
      setMergeError(
        err instanceof Error ? err.message : 'Gagal menyatukan data nilai dan kehadiran.',
      );
    } finally {
      setMergingMajors(false);
    }
  };

  const selectedMasterClassPreview = activeMasterClasses.find(
    (mc) => mc.id === selectedMasterClassId,
  );
  const selectedMasterSubjectPreview = activeMasterSubjects.find(
    (ms) => ms.id === selectedMasterSubjectId,
  );
  const isSelectedWorkspaceClassX = isGradeXClass(selectedClass);

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl font-bold font-display tracking-tight text-slate-900 dark:text-slate-100">
              Kelas, Mata Pelajaran &amp; Siswa
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              {isAdmin
                ? 'Kelola kelas kerja dan mata pelajaran aktif. Penambahan kelas induk, mapel induk, siswa, dan aturan gabung siswa tersedia di dasbor Data Induk.'
                : 'Pilih kelas dari Admin, lalu tentukan Tahun Ajaran, Semester, dan Mata Pelajaran yang Anda ampu. Satu kelas dasar dapat dibuat untuk beberapa tahun ajaran atau mapel.'}
            </p>
          </div>

          {(gradeXClasses.length >= 2 ||
            ((canManageMasterData ?? isAdmin) && onOpenMasterDashboard) ||
            canCreateClass) && (
            <div className="w-full xl:w-auto flex flex-wrap items-center gap-2 shrink-0">
              {gradeXClasses.length >= 2 && (
                <button
                  type="button"
                  onClick={openGradeXMergeModal}
                  className="flex-auto xl:flex-none min-h-[40px] inline-flex items-center justify-center gap-2 px-3.5 py-2 border border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 hover:bg-teal-100/80 dark:hover:bg-teal-950/70 text-teal-800 dark:text-teal-300 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  <GitMerge className="w-4 h-4 shrink-0" />
                  Merger Jurusan Kelas X
                </button>
              )}

              {(canManageMasterData ?? isAdmin) && onOpenMasterDashboard && (
                <button
                  type="button"
                  onClick={() => onOpenMasterDashboard('classes')}
                  className="flex-auto xl:flex-none min-h-[40px] inline-flex items-center justify-center gap-2 px-3.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Database className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  Buka Dasbor Data Induk
                </button>
              )}

              {canCreateClass && (
                <button
                  type="button"
                  onClick={openNewClass}
                  className="flex-auto xl:flex-none min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <FolderPlus className="w-4 h-4 shrink-0" />
                  {isAdmin ? 'Tambah Kelas' : 'Pilih Kelas'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {mergeSuccessMsg && (
        <div className="p-3.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs text-teal-900 dark:text-teal-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <GitMerge className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>{mergeSuccessMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setMergeSuccessMsg('')}
            className="text-teal-700 dark:text-teal-400 hover:opacity-70 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ==================== WORKSPACE CLASSES & SUBJECTS ==================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Class Directory */}
          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2 px-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {isAdmin
                  ? `Kelas Terbaru (${displayedClasses.length}/${classes.length})`
                  : `Daftar Kelas (${classes.length})`}
              </span>
              {isAdmin && onOpenAllTeacherClasses && (
                <button
                  type="button"
                  onClick={onOpenAllTeacherClasses}
                  className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer shrink-0"
                >
                  Lihat Semua
                </button>
              )}
            </div>
            {displayedClasses.length === 0 ? (
              <div className="py-10 px-4 text-center">
                <Layers className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Belum ada kelas
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {isAdmin
                    ? 'Tambahkan kelas di ruang kerja atau atur Data Induk Admin terlebih dahulu.'
                    : 'Klik "Pilih Kelas" untuk memilih kelas yang telah disiapkan Admin.'}
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-1.5">
                {displayedClasses.map((cls) => {
                  const isSelected = cls.id === selectedClassId;
                  return (
                    <div
                      key={cls.id}
                      className={`flex items-center justify-between gap-2 p-3 rounded-xl transition-colors ${
                        isSelected
                          ? 'bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 border border-transparent'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectClass(cls.id)}
                        className="flex-1 text-left min-w-0 cursor-pointer"
                      >
                        <p
                          className={`text-sm font-semibold truncate ${
                            isSelected
                              ? 'text-teal-900 dark:text-teal-100'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {cls.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {formatAcademicYearWithSemester(cls.academicYear, cls.semester)}
                          {cls.majorName ? ` · ${cls.majorName}` : ''}
                        </p>
                        {isAdmin && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                            Ditambahkan oleh:{' '}
                            <span className="font-semibold text-teal-700 dark:text-teal-400">
                              {getClassCreatorLabel(cls)}
                            </span>
                          </p>
                        )}
                      </button>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditClass(cls)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                          title="Edit Kelas"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {(isAdmin || (currentUserUid && cls.createdBy === currentUserUid)) && (
                          <button
                            type="button"
                            onClick={() => handleDeleteClass(cls)}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title="Hapus Kelas"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Class Children (Subjects & Students) */}
          <div
            data-academic-table-card="true"
            className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
          >
            {!selectedClass ? (
              <div className="p-12 text-center">
                <BookOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Pilih atau tambahkan kelas di sebelah kiri untuk mengelola Mata Pelajaran dan melihat Siswa.
                </p>
              </div>
            ) : (
              <div>
                <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                      Kelas Terpilih · {formatAcademicYearWithSemester(selectedClass.academicYear, selectedClass.semester)}
                      {selectedClass.majorName ? ` · ${selectedClass.majorName}` : ''}
                    </p>
                    <h3 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                      {selectedClass.name}
                    </h3>
                    {isAdmin && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Ditambahkan oleh:{' '}
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {getClassCreatorLabel(selectedClass)}
                        </span>
                      </p>
                    )}
                  </div>

                  {/* Segmented Control */}
                  <AdaptiveTabGroup
                    layoutGroupId="class-subject-subtabs"
                    ariaLabel="Tab detail kelas"
                    variant="surface"
                    value={activeTab}
                    onChange={(next) => setActiveTab(next)}
                    className="self-stretch sm:self-start"
                    items={[
                      {
                        id: 'subjects',
                        label: `Mata Pelajaran (${subjects.length})`,
                        icon: BookOpen,
                        tone: 'teal',
                      },
                      {
                        id: 'students',
                        label: `Daftar Siswa (${students.length})`,
                        icon: Users,
                        tone: 'blue',
                      },
                    ]}
                  />
                </div>

                {activeTab === 'subjects' ? (
                  <div className="p-4 sm:p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Mata pelajaran di bawah kelas {selectedClass.name}
                      </p>
                      <button
                        type="button"
                        onClick={openNewSubject}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold rounded-xl hover:bg-slate-800 dark:hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {isAdmin ? 'Tambah Mapel' : 'Pilih Mapel'}
                      </button>
                    </div>

                    {isLoadingChildren ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="status" aria-busy="true" aria-label="Memuat mata pelajaran">
                        {Array.from({ length: 4 }).map((_, idx) => (
                          <div
                            key={idx}
                            className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-1.5 flex-1 min-w-0">
                                <SkeletonBox className="h-4 w-36 rounded" />
                                <SkeletonBox className="h-3 w-28 rounded" />
                                <SkeletonBox className="h-3 w-20 rounded" />
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <SkeletonBox className="w-8 h-8 rounded-lg" />
                                <SkeletonBox className="w-8 h-8 rounded-lg" />
                              </div>
                            </div>
                            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                              <SkeletonBox className="h-3 w-28 rounded" />
                              <SkeletonBox className="h-5 w-5 rounded" />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : subjects.length === 0 ? (
                      <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                        <BookOpen className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                          Belum ada mata pelajaran di kelas ini
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          Klik "{isAdmin ? 'Tambah Mapel' : 'Pilih Mapel'}" untuk menambahkan mata pelajaran.
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {subjects.map((sub) => {
                          const isActiveSub = sub.id === selectedSubjectId;
                          const shortId = resolveSubjectShortId(sub, selectedClass);
                          const isRevealed = Boolean(revealedShortIds[sub.id]);
                          const isCopied = copiedShortId === sub.id;
                          return (
                            <div
                              key={sub.id}
                              className={`p-4 rounded-xl border transition-colors flex flex-col justify-between gap-2.5 ${
                                isActiveSub
                                  ? 'border-teal-300 dark:border-teal-700 bg-teal-50/40 dark:bg-teal-950/20'
                                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => onSelectSubject(sub.id)}
                                  className="text-left flex-1 min-w-0 cursor-pointer"
                                >
                                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                                    {sub.name}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                                    Pengampu: {sub.teacherName || '-'}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                                    KKM: {sub.kkm}
                                    {sub.isVocationalB5
                                      ? ` · Pilihan Kejuruan (B5)${sub.majorName ? ` (${sub.majorName})` : ''}`
                                      : ''}
                                  </p>
                                </button>
                                <div className="flex items-center gap-0.5 shrink-0">
                                  {onOpenShareSubject && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenShareSubject(selectedClass, sub)}
                                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                                      title="Bagikan Laporan Siswa"
                                    >
                                      <Share2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openEditSubject(sub)}
                                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    title="Edit Mapel"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteSubject(sub)}
                                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                    title="Hapus Mapel"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* 12-Character Relasi ID (hidden by default) */}
                              <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px]">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-slate-400 dark:text-slate-500 font-medium shrink-0">
                                    ID:
                                  </span>
                                  <code className="font-mono font-semibold text-slate-700 dark:text-slate-200 tracking-wider select-all truncate">
                                    {isRevealed ? shortId : '••••••••••••'}
                                  </code>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {isRevealed && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void navigator.clipboard?.writeText(shortId);
                                        setCopiedShortId(sub.id);
                                        window.setTimeout(() => {
                                          setCopiedShortId((prev) => (prev === sub.id ? null : prev));
                                        }, 1600);
                                      }}
                                      className="p-1 rounded-md text-slate-500 hover:text-teal-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                      title="Salin ID Mapel"
                                    >
                                      {isCopied ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRevealedShortIds((prev) => ({
                                        ...prev,
                                        [sub.id]: !prev[sub.id],
                                      }))
                                    }
                                    className="p-1 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    title={isRevealed ? 'Sembunyikan ID' : 'Tampilkan ID'}
                                    aria-label={isRevealed ? 'Sembunyikan ID' : 'Tampilkan ID'}
                                  >
                                    {isRevealed ? (
                                      <EyeOff className="w-3.5 h-3.5" />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                          {studentRosterInfo.label || `Siswa terdaftar pada kelas ${selectedClass.name}`}
                        </p>
                      </div>

                      {studentRosterInfo.source === 'master' ? (
                        (canManageMasterData ?? isAdmin) && onOpenMasterDashboard && (
                          <button
                            type="button"
                            onClick={() => onOpenMasterDashboard('students')}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-teal-300 dark:border-teal-800 text-teal-800 dark:text-teal-300 text-xs font-semibold rounded-xl hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer whitespace-nowrap transition-colors"
                          >
                            <Database className="w-3.5 h-3.5" />
                            Kelola Siswa di Data Induk
                          </button>
                        )
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setBulkOpen(true)}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            Impor Banyak Siswa
                          </button>
                          <button
                            type="button"
                            onClick={openNewStudent}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold rounded-xl hover:bg-slate-800 dark:hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            Tambah Siswa
                          </button>
                        </div>
                      )}
                    </div>

                    {isLoadingChildren ? (
                      <div className="p-4 sm:p-5">
                        <TableSkeleton rows={6} columns={5} />
                      </div>
                    ) : students.length === 0 ? (
                      <div className="p-4 sm:p-5">
                        <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                          <Users className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                            Belum ada siswa pada kelas/mapel ini
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            {studentRosterInfo.source === 'master'
                              ? 'Admin belum mengisi daftar siswa induk untuk kelas/jurusan ini.'
                              : 'Tambahkan siswa satu per satu atau tempel daftar nama siswa secara massal.'}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <AcademicTableViewport ref={tableScrollRef} height="docked">
                        <table className={`${ACADEMIC_TABLE_TOKENS.table} text-xs sm:text-[13px]`}>
                          <thead className={ACADEMIC_TABLE_TOKENS.thead}>
                            <tr className={ACADEMIC_TABLE_TOKENS.theadRow}>
                              <th className={`${ACADEMIC_TABLE_TOKENS.th} hidden sm:table-cell py-2.5 px-3.5 w-12 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 0))}`}>
                                No
                              </th>
                              <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3.5 transition-colors whitespace-nowrap ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 1))}`}>
                                NIS
                              </th>
                              <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3.5 transition-colors whitespace-nowrap ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 2))}`}>
                                Nama Lengkap
                              </th>
                              <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3 w-14 text-center transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 3))}`}>
                                L/P
                              </th>
                              {studentRosterInfo.source === 'master' ? (
                                <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3.5 transition-colors whitespace-nowrap ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 4))}`}>
                                  Kelas
                                </th>
                              ) : (
                                <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3.5 text-right w-24 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 4))}`}>
                                  Aksi
                                </th>
                              )}
                            </tr>
                          </thead>
                          <tbody>
                            {students.map((stu, idx) => (
                              <tr
                                key={stu.id}
                                className={ACADEMIC_TABLE_TOKENS.row}
                              >
                                <td
                                  onClick={() => selectCell(idx, 0, true)}
                                  className={`hidden sm:table-cell py-2.5 px-3.5 font-mono text-xs tabular-nums text-slate-500 border-b border-slate-100/90 dark:border-slate-800/70 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 0))}`}
                                >
                                  {idx + 1}
                                </td>
                                <td
                                  onClick={() => selectCell(idx, 1, true)}
                                  className={`py-2.5 px-3.5 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 border-b border-slate-100/90 dark:border-slate-800/70 cursor-pointer transition-colors whitespace-nowrap ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 1))}`}
                                >
                                  {stu.nis || '-'}
                                </td>
                                <td
                                  title={
                                    pendingStudentIds?.has(stu.id)
                                      ? `${stu.name} — Tersimpan sementara di perangkat, menunggu sinkronisasi`
                                      : stu.name
                                  }
                                  className={`py-2.5 px-3.5 font-medium text-slate-900 dark:text-slate-100 border-b border-slate-100/90 dark:border-slate-800/70 transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 2))}`}
                                >
                                  <span className="inline-flex items-center gap-1.5 min-w-0">
                                    <span className="truncate">
                                      {formatAdaptiveStudentName(stu.name, adaptiveNameTier)}
                                    </span>
                                    {pendingStudentIds?.has(stu.id) && (
                                      <span
                                        title="Tersimpan sementara di perangkat, menunggu sinkronisasi ke server"
                                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200/80 dark:border-amber-800/70 shrink-0"
                                      >
                                        <CloudUpload className="w-3 h-3 animate-pulse" />
                                      </span>
                                    )}
                                  </span>
                                </td>
                                <td
                                  onClick={() => selectCell(idx, 3, true)}
                                  className={`py-2.5 px-3 text-center text-xs text-slate-600 dark:text-slate-300 border-b border-slate-100/90 dark:border-slate-800/70 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 3))}`}
                                >
                                  {stu.gender}
                                </td>
                                {studentRosterInfo.source === 'master' ? (
                                  <td
                                    onClick={() => selectCell(idx, 4, true)}
                                    className={`py-2.5 px-3.5 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-100/90 dark:border-slate-800/70 cursor-pointer transition-colors whitespace-nowrap ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 4))}`}
                                  >
                                    {stu.className || stu.majorName || selectedClass.name}
                                  </td>
                                ) : (
                                  <td
                                    onClick={() => selectCell(idx, 4, true)}
                                    className={`py-2.5 px-3.5 text-right border-b border-slate-100/90 dark:border-slate-800/70 cursor-pointer transition-colors whitespace-nowrap ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 4))}`}
                                  >
                                    <div className="inline-flex items-center gap-0.5">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openEditStudent(stu);
                                        }}
                                        className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                                        title="Edit Siswa"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleDeleteStudent(stu);
                                        }}
                                        className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                                        title="Hapus Siswa"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </AcademicTableViewport>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

      {/* ==================== MODAL WORKSPACE KELAS ==================== */}
      <AnimatePresence>
        {classModalOpen && (
          <ModalOverlay
            key="class-modal"
            onBackdropClick={savingClass ? undefined : () => setClassModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  {editingClass ? (
                    <Edit3 className="w-4 h-4" />
                  ) : (
                    <FolderPlus className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {editingClass ? 'Edit Kelas' : isAdmin ? 'Tambah Kelas Kerja' : 'Pilih Kelas dari Data Induk'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Tentukan kelas kerja, tahun ajaran, dan semester aktif.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setClassModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!isAdmin && activeMasterClasses.length === 0 ? (
              <div className="flex flex-col min-h-0 flex-1">
                <div
                  data-popup-scroll="true"
                  className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5"
                >
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                    Admin belum menambahkan daftar Kelas Induk. Hubungi Administrator untuk mengisi Data Induk Kelas, Jurusan, dan Siswa terlebih dahulu.
                  </div>
                </div>
                <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setClassModalOpen(false)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveClass} className="flex flex-col min-h-0 flex-1">
                <div
                  data-popup-scroll="true"
                  className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
                >
                {activeMasterClasses.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">
                      Pilih Kelas (Data Induk Admin)
                    </label>
                    <SeamlessSelect
                      ariaLabel="Pilih Kelas Induk"
                      value={selectedMasterClassId}
                      onChange={applyMasterClassSelection}
                      placeholder="Pilih kelas..."
                      options={activeMasterClasses.map((mc) => ({
                        value: mc.id,
                        label: `${mc.name}${mc.majorName ? ` · ${mc.majorName}` : ''}`,
                      }))}
                    />
                  </div>
                )}

                {!isAdmin && selectedMasterClassPreview ? (
                  <>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        Detail Kelas Dasar Terpilih
                      </p>
                      <p className="text-slate-600 dark:text-slate-400">
                        Tingkat: <strong className="text-slate-900 dark:text-slate-100">{selectedMasterClassPreview.gradeLevel}</strong> · Kelas:{' '}
                        <strong className="text-slate-900 dark:text-slate-100">{selectedMasterClassPreview.name}</strong>
                      </p>
                      {selectedMasterClassPreview.homeroomTeacher && (
                        <p className="text-slate-600 dark:text-slate-400">
                          Wali Kelas: <strong className="text-slate-900 dark:text-slate-100">{selectedMasterClassPreview.homeroomTeacher}</strong>
                        </p>
                      )}
                      {selectedMasterClassPreview.gradeLevel === 'X' && (
                        <p className="text-[11px] text-teal-700 dark:text-teal-400 pt-1">
                          Khusus Kelas X: semua siswa Kelas X digabung otomatis untuk mapel umum, dan khusus siswa kelas ini untuk Mapel Pilihan Kejuruan (B5).
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">Tahun Ajaran</label>
                        <input
                          type="text"
                          required
                          maxLength={FIELD_LIMITS.academicYearMax}
                          value={academicYear}
                          onChange={(e) => setAcademicYear(e.target.value)}
                          placeholder="2026/2027"
                          className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">Semester</label>
                        <SeamlessSelect
                          ariaLabel="Semester"
                          value={semester}
                          onChange={(val) => setSemester(val as AcademicSemester)}
                          options={SEMESTER_OPTIONS}
                        />
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 -mt-2">
                      Terisi otomatis sesuai tanggal saat ini (masih dapat diedit manual). Anda dapat membuat kelas kerja berbeda dari kelas dasar yang sama untuk tahun ajaran atau mapel lain.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">Tingkat</label>
                        <SeamlessSelect
                          ariaLabel="Tingkat Kelas"
                          value={gradeLevel}
                          onChange={(val) => setGradeLevel(val as GradeLevel)}
                          options={GRADE_LEVEL_OPTIONS}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold mb-1.5">Nama Kelas</label>
                        <input
                          type="text"
                          required
                          maxLength={FIELD_LIMITS.classNameMax}
                          value={className}
                          onChange={(e) => setClassName(e.target.value)}
                          placeholder="Contoh: X OTO atau XI TKJ 1"
                          className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">Tahun Ajaran</label>
                        <input
                          type="text"
                          required
                          maxLength={FIELD_LIMITS.academicYearMax}
                          value={academicYear}
                          onChange={(e) => setAcademicYear(e.target.value)}
                          placeholder="2026/2027"
                          className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">Semester</label>
                        <SeamlessSelect
                          ariaLabel="Semester"
                          value={semester}
                          onChange={(val) => setSemester(val as AcademicSemester)}
                          options={SEMESTER_OPTIONS}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold mb-1.5">Wali Kelas (Opsional)</label>
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.displayNameMax}
                        value={homeroomTeacher}
                        onChange={(e) => setHomeroomTeacher(e.target.value)}
                        placeholder="Nama wali kelas"
                        className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </>
                )}

                </div>

                <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setClassModalOpen(false)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingClass || (!isAdmin && !selectedMasterClassId)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {savingClass ? 'Menyimpan...' : 'Simpan Kelas'}
                  </button>
                </div>
              </form>
            )}
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* ==================== MODAL WORKSPACE MAPEL ==================== */}
      <AnimatePresence>
        {subjectModalOpen && (
          <ModalOverlay
            key="subject-modal"
            onBackdropClick={savingSubject ? undefined : () => setSubjectModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  {editingSubject ? (
                    <Edit3 className="w-4 h-4" />
                  ) : (
                    <BookOpen className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {editingSubject ? 'Edit Mata Pelajaran' : isAdmin ? 'Tambah Mata Pelajaran' : 'Pilih Mata Pelajaran'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Pilih mata pelajaran dan atur nilai KKM untuk kelas ini.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSubjectModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!isAdmin && activeMasterSubjects.length === 0 ? (
              <div className="flex flex-col min-h-0 flex-1">
                <div
                  data-popup-scroll="true"
                  className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5"
                >
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                    Admin belum menambahkan daftar Mata Pelajaran Induk. Hubungi Administrator untuk mengisi Data Induk Mata Pelajaran terlebih dahulu.
                  </div>
                </div>
                <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSubjectModalOpen(false)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveSubject} className="flex flex-col min-h-0 flex-1">
                <div
                  data-popup-scroll="true"
                  className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
                >
                {selectedClass && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                    Kelas: <strong className="text-slate-900 dark:text-slate-100">{selectedClass.name}</strong> ·{' '}
                    <span className="font-mono text-teal-700 dark:text-teal-400">
                      {formatAcademicYearWithSemester(selectedClass.academicYear, selectedClass.semester)}
                    </span>
                  </div>
                )}
                {activeMasterSubjects.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">
                      Pilih Mata Pelajaran (Data Induk Admin)
                    </label>
                    <SeamlessSelect
                      ariaLabel="Pilih Mata Pelajaran Induk"
                      value={selectedMasterSubjectId}
                      onChange={applyMasterSubjectSelection}
                      placeholder="Pilih mata pelajaran..."
                      options={activeMasterSubjects.map((ms) => ({
                        value: ms.id,
                        label: ms.isVocationalB5
                          ? `${ms.name} [Pilihan Kejuruan - B5]`
                          : ms.name,
                      }))}
                    />
                  </div>
                )}

                {isAdmin && (
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Nama Mata Pelajaran</label>
                    <input
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.subjectNameMax}
                      value={subjectName}
                      onChange={(e) => setSubjectName(e.target.value)}
                      placeholder="Contoh: Matematika Wajib"
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                )}

                {isSelectedWorkspaceClassX &&
                  (selectedMasterSubjectPreview?.isVocationalB5 || subjectIsVocationalB5) && (
                    <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300">
                      Khusus Mapel Pilihan Kejuruan (B5) di Kelas X: hanya siswa dari kelas <strong>{selectedClass?.name}</strong> yang dimuat (tidak digabung lintas kelas).
                    </div>
                  )}

                {isSelectedWorkspaceClassX &&
                  !(selectedMasterSubjectPreview?.isVocationalB5 || subjectIsVocationalB5) && (
                    <div className="p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/70 dark:border-teal-800/60 text-xs text-teal-800 dark:text-teal-200">
                      Seluruh siswa Kelas X akan digabung otomatis pada mata pelajaran ini (kecuali ada aturan khusus dari Admin).
                    </div>
                  )}

                <div>
                  <label className="block text-xs font-semibold mb-1.5">Nama Guru Pengampu</label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.displayNameMax}
                    value={editingSubject ? teacherName : currentUserName || currentUserEmail}
                    readOnly
                    disabled
                    aria-readonly="true"
                    placeholder="Nama guru pengampu"
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 cursor-not-allowed"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Terkunci otomatis sesuai nama akun untuk mencegah data bertabrakan.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">KKM</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={kkm}
                    onChange={(e) => setKkm(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                </div>

                <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSubjectModalOpen(false)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingSubject || (!isAdmin && !selectedMasterSubjectId)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {savingSubject ? 'Menyimpan...' : 'Simpan Mapel'}
                  </button>
                </div>
              </form>
            )}
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* ==================== LEGACY STUDENT MODALS ==================== */}
      <AnimatePresence>
        {studentModalOpen && (
          <ModalOverlay
            key="student-modal"
            onBackdropClick={savingStudent ? undefined : () => setStudentModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  {editingStudent ? (
                    <Edit3 className="w-4 h-4" />
                  ) : (
                    <UserPlus className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {editingStudent ? 'Edit Data Siswa' : 'Tambah Siswa Baru'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Isi NIS, nama lengkap, dan jenis kelamin siswa untuk kelas ini.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStudentModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStudent} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
              <div>
                <label className="block text-xs font-semibold mb-1.5">NIS / Nomor Induk</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.nisMax}
                  value={studentNis}
                  onChange={(e) => setStudentNis(e.target.value)}
                  placeholder="Contoh: 2026001"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Nama Lengkap Siswa</label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.studentNameMax}
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="Nama siswa"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Jenis Kelamin</label>
                <SeamlessSelect
                  ariaLabel="Jenis Kelamin"
                  value={studentGender}
                  onChange={(val) => setStudentGender(val as 'L' | 'P')}
                  options={[
                    { value: 'L', label: 'Laki-laki (L)' },
                    { value: 'P', label: 'Perempuan (P)' },
                  ]}
                />
              </div>
              </div>
              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStudentModalOpen(false)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingStudent}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {savingStudent ? 'Menyimpan...' : 'Simpan Siswa'}
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {bulkOpen && (
          <ModalOverlay
            key="bulk-student-modal"
            onBackdropClick={importingBulk ? undefined : () => setBulkOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <Upload className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    Impor Banyak Siswa Sekaligus
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Tempel daftar siswa satu baris per siswa untuk diimpor ke kelas aktif.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleBulkImport} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Tempel daftar siswa satu baris per siswa. Format yang didukung: <span className="font-mono">NIS | Nama Siswa | L/P</span> atau cukup <span className="font-mono">Nama Siswa</span> saja.
              </p>
              <textarea
                rows={7}
                required
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={`2026001 | Ahmad Fauzi | L\n2026002 | Siti Rahma | P\nBudi Pratama`}
                className="w-full p-3.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              </div>
              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBulkOpen(false)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={importingBulk}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {importingBulk ? 'Mengimpor...' : 'Impor Sekarang'}
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* ==================== MODAL MERGER JURUSAN KELAS X ==================== */}
      <AnimatePresence>
        {mergeModalOpen && (
          <ModalOverlay
            key="grade-x-merge-modal"
            onBackdropClick={mergingMajors ? undefined : () => setMergeModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <GitMerge className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                    Merger Jurusan Kelas X
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Satukan siswa, Bab, aktivitas nilai, dan daftar hadir dari beberapa jurusan Kelas X dengan mapel &amp; pengampu yang sama.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMergeModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {loadingMergeCandidates ? (
              <div className="flex flex-col min-h-0 flex-1">
                <div
                  data-popup-scroll="true"
                  className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5"
                >
                  <ListSkeleton variant="mergeCandidates" rows={3} />
                </div>
                <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMergeModalOpen(false)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : mergeGroups.length === 0 ? (
              <div className="flex flex-col min-h-0 flex-1">
                <div
                  data-popup-scroll="true"
                  className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5"
                >
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                    Belum ditemukan 2 atau lebih kelas jurusan berbeda di Kelas X yang memiliki <strong>mata pelajaran</strong> dan <strong>guru pengampu</strong> yang sama. Pastikan Anda sudah menambahkan minimal 2 kelas jurusan Kelas X dengan mata pelajaran dan pengampu yang sama terlebih dahulu.
                  </div>
                </div>
                <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMergeModalOpen(false)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleExecuteGradeXMerge} className="flex flex-col min-h-0 flex-1">
                <div
                  data-popup-scroll="true"
                  className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
                >
                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    Mata Pelajaran &amp; Guru Pengampu
                  </label>
                  <SeamlessSelect
                    ariaLabel="Pilih Grup Merger Kelas X"
                    value={selectedMergeGroupKey}
                    onChange={(val) => {
                      setSelectedMergeGroupKey(val);
                      const grp = mergeGroups.find((g) => g.key === val);
                      applyMergeGroupSelection(grp, selectedClassId);
                    }}
                    options={mergeGroups.map((grp) => ({
                      value: grp.key,
                      label: `${grp.subjectName} — ${grp.teacherName} (${grp.entries.length} jurusan)`,
                    }))}
                  />
                </div>

                {activeMergeGroup && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold mb-1.5">
                        Pilih Kelas Jurusan Kelas X yang Ingin Dimerger ({mergeCheckedClassIds.length} dipilih)
                      </label>
                      <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 space-y-1.5 bg-slate-50/70 dark:bg-slate-950/60">
                        {activeMergeGroup.entries.map((entry) => {
                          const checked = mergeCheckedClassIds.includes(entry.classObj.id);
                          return (
                            <label
                              key={entry.classObj.id}
                              className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-white dark:hover:bg-slate-900 cursor-pointer text-xs"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleMergeCheckedClass(entry.classObj.id)}
                                  className="w-4 h-4 accent-teal-700"
                                />
                                <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {entry.classObj.name}
                                </span>
                              </span>
                              <span className="text-[11px] text-slate-500 shrink-0">
                                {entry.classObj.majorName || entry.subject.majorName || 'Kelas X'} ·{' '}
                                {formatAcademicYearWithSemester(
                                  entry.classObj.academicYear,
                                  entry.classObj.semester,
                                )}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold mb-1.5">
                        Kelas Tujuan Utama (Menampung Data Gabungan)
                      </label>
                      <SeamlessSelect
                        ariaLabel="Kelas Tujuan Utama Merger"
                        value={mergeTargetClassId}
                        onChange={setMergeTargetClassId}
                        options={activeMergeGroup.entries
                          .filter((e) => mergeCheckedClassIds.includes(e.classObj.id))
                          .map((e) => ({
                            value: e.classObj.id,
                            label: `${e.classObj.name}${e.classObj.majorName ? ` · ${e.classObj.majorName}` : ''}`,
                          }))}
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold mb-1.5">
                        Nama Kelas Hasil Merger
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={FIELD_LIMITS.classNameMax}
                        value={mergeTargetClassName}
                        onChange={(e) => {
                          setMergeTargetClassName(e.target.value);
                          setMergeClassNameManual(e.target.value.trim().length > 0);
                        }}
                        placeholder="Contoh: X (OTO + TKJ)"
                        className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>

                    <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={mergeRemoveSources}
                        onChange={(e) => setMergeRemoveSources(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-teal-700"
                      />
                      <span className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        Hapus entri mapel di kelas jurusan sumber setelah seluruh nilai &amp; kehadiran berhasil disatukan (kelas sumber kosong juga ikut dirapikan agar tidak ganda).
                      </span>
                    </label>
                  </>
                )}

                {mergeError && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                    {mergeError}
                  </div>
                )}

                </div>

                <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMergeModalOpen(false)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={mergingMajors || mergeCheckedClassIds.length < 2 || !mergeTargetClassId}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <GitMerge className="w-4 h-4 shrink-0" />
                    {mergingMajors ? 'Menyatukan Data...' : 'Satukan Nilai & Kehadiran'}
                  </button>
                </div>
              </form>
            )}
          </ModalOverlay>
        )}
      </AnimatePresence>

    </div>
  );
};
