import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Building2,
  Database,
  Edit3,
  FolderPlus,
  Info,
  Layers,
  Plus,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  bulkImportMasterStudents,
  bulkImportStudents,
  deleteMasterClass,
  deleteMasterMajor,
  deleteMasterStudent,
  deleteMasterSubject,
  deleteSchoolClass,
  deleteStudent,
  deleteSubject,
  saveMasterClass,
  saveMasterMajor,
  saveMasterStudent,
  saveMasterSubject,
  saveSchoolClass,
  saveStudent,
  saveSubject,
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
  isGradeXClass,
} from '../types/academic';
import { useDeleteConfirm } from '../context/DeleteConfirmContext';
import {
  getBodyCellCrosshairClass,
  getCrosshairKind,
  getHeaderCrosshairClass,
  isColumnInCrosshair,
  useStickyTableScroll,
  useTableCrosshair,
} from '../hooks/useTableInteractions';
import { SeamlessSelect } from './SeamlessSelect';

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
  canCreateClass: boolean;
  currentUserUid: string;
  currentUserEmail: string;
  currentUserName: string;
  onReloadClasses: () => Promise<void>;
  onReloadClassChildren: () => Promise<void>;
  onReloadMasterData: () => Promise<void>;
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
  canCreateClass,
  currentUserUid,
  currentUserEmail,
  currentUserName,
  onReloadClasses,
  onReloadClassChildren,
  onReloadMasterData,
}) => {
  const { requestDelete } = useDeleteConfirm();
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const masterStudentsScrollRef = useRef<HTMLDivElement>(null);
  useStickyTableScroll(tableScrollRef);
  useStickyTableScroll(masterStudentsScrollRef);
  const { activeCell, selectCell } = useTableCrosshair();
  const { activeCell: masterActiveCell, selectCell: selectMasterCell } = useTableCrosshair();

  const [sectionMode, setSectionMode] = useState<'workspace' | 'master'>('workspace');
  const [masterTab, setMasterTab] = useState<'majors' | 'classes' | 'subjects' | 'students'>('classes');
  const [activeTab, setActiveTab] = useState<'subjects' | 'students'>('subjects');

  // ==================== WORKSPACE CLASS MODAL STATE ====================
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<SchoolClass | null>(null);
  const [selectedMasterClassId, setSelectedMasterClassId] = useState('');
  const [className, setClassName] = useState('');
  const [academicYear, setAcademicYear] = useState('2026/2027');
  const [semester, setSemester] = useState<AcademicSemester>('Ganjil');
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
  const [teacherEmail, setTeacherEmail] = useState('');
  const [kkm, setKkm] = useState(75);
  const [savingSubject, setSavingSubject] = useState(false);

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

  // ==================== ADMIN MASTER DATA MODALS ====================
  // Master Major
  const [majorModalOpen, setMajorModalOpen] = useState(false);
  const [editingMajor, setEditingMajor] = useState<MasterMajor | null>(null);
  const [majorNameInput, setMajorNameInput] = useState('');
  const [majorCodeInput, setMajorCodeInput] = useState('');
  const [savingMajor, setSavingMajor] = useState(false);

  // Master Class
  const [mClassModalOpen, setMClassModalOpen] = useState(false);
  const [editingMClass, setEditingMClass] = useState<MasterClass | null>(null);
  const [mClassName, setMClassName] = useState('');
  const [mClassGradeLevel, setMClassGradeLevel] = useState<GradeLevel>('X');
  const [mClassMajorId, setMClassMajorId] = useState('');
  const [mClassYear, setMClassYear] = useState('2026/2027');
  const [mClassSemester, setMClassSemester] = useState<AcademicSemester>('Ganjil');
  const [mClassHomeroom, setMClassHomeroom] = useState('');
  const [savingMClass, setSavingMClass] = useState(false);

  // Master Subject
  const [mSubModalOpen, setMSubModalOpen] = useState(false);
  const [editingMSub, setEditingMSub] = useState<MasterSubject | null>(null);
  const [mSubName, setMSubName] = useState('');
  const [mSubIsB5, setMSubIsB5] = useState(false);
  const [mSubKkm, setMSubKkm] = useState(75);
  const [savingMSub, setSavingMSub] = useState(false);

  // Master Student
  const [filterMasterClassId, setFilterMasterClassId] = useState<string>('');
  const [filterMasterMajorId, setFilterMasterMajorId] = useState<string>('');
  const [mStudentModalOpen, setMStudentModalOpen] = useState(false);
  const [editingMStudent, setEditingMStudent] = useState<MasterStudent | null>(null);
  const [mStuClassId, setMStuClassId] = useState('');
  const [mStuMajorId, setMStuMajorId] = useState('');
  const [mStuNis, setMStuNis] = useState('');
  const [mStuName, setMStuName] = useState('');
  const [mStuGender, setMStuGender] = useState<'L' | 'P'>('L');
  const [savingMStudent, setSavingMStudent] = useState(false);
  const [mBulkOpen, setMBulkOpen] = useState(false);
  const [mBulkClassId, setMBulkClassId] = useState('');
  const [mBulkMajorId, setMBulkMajorId] = useState('');
  const [mBulkText, setMBulkText] = useState('');
  const [importingMBulk, setImportingMBulk] = useState(false);

  const selectedClass = classes.find((c) => c.id === selectedClassId) || null;
  const activeMasterClasses = useMemo(
    () => masterClasses.filter((mc) => mc.active !== false),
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

  const filteredMasterStudents = useMemo(() => {
    return masterStudents.filter((stu) => {
      if (filterMasterClassId && stu.masterClassId !== filterMasterClassId) return false;
      if (filterMasterMajorId && stu.majorId !== filterMasterMajorId) return false;
      return true;
    });
  }, [masterStudents, filterMasterClassId, filterMasterMajorId]);

  const masterClassMap = useMemo(() => {
    const map: Record<string, MasterClass> = {};
    masterClasses.forEach((mc) => {
      map[mc.id] = mc;
    });
    return map;
  }, [masterClasses]);

  const masterMajorMap = useMemo(() => {
    const map: Record<string, MasterMajor> = {};
    masterMajors.forEach((mm) => {
      map[mm.id] = mm;
    });
    return map;
  }, [masterMajors]);

  // ==================== WORKSPACE CLASS HANDLERS ====================
  const applyMasterClassSelection = (mcId: string) => {
    setSelectedMasterClassId(mcId);
    const mc = activeMasterClasses.find((item) => item.id === mcId);
    if (!mc) return;
    setClassName(mc.name);
    setAcademicYear(mc.academicYear);
    setSemester(mc.semester || 'Ganjil');
    setGradeLevel(mc.gradeLevel || 'Lainnya');
    setClassMajorId(mc.majorId || '');
    setHomeroomTeacher(mc.homeroomTeacher || '');
  };

  const openNewClass = () => {
    setEditingClass(null);
    if (activeMasterClasses.length > 0) {
      applyMasterClassSelection(activeMasterClasses[0].id);
    } else {
      setSelectedMasterClassId('');
      setClassName('');
      setAcademicYear('2026/2027');
      setSemester('Ganjil');
      setGradeLevel('X');
      setClassMajorId('');
      setHomeroomTeacher('');
    }
    setClassModalOpen(true);
  };

  const openEditClass = (cls: SchoolClass) => {
    setEditingClass(cls);
    setSelectedMasterClassId(cls.masterClassId || '');
    setClassName(cls.name);
    setAcademicYear(cls.academicYear);
    setSemester(cls.semester || 'Ganjil');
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
    const finalYear = chosenMaster && !isAdmin ? chosenMaster.academicYear : academicYear.trim();
    const finalSemester: AcademicSemester =
      chosenMaster && !isAdmin ? chosenMaster.semester || 'Ganjil' : semester;
    const finalGrade: GradeLevel =
      chosenMaster && !isAdmin ? chosenMaster.gradeLevel : gradeLevel;
    const finalMajorId =
      finalGrade === 'X'
        ? classMajorId
        : chosenMaster
          ? chosenMaster.majorId
          : classMajorId;
    const finalMajorName = finalMajorId ? masterMajorMap[finalMajorId]?.name || '' : '';
    const finalHomeroom =
      chosenMaster && !isAdmin ? chosenMaster.homeroomTeacher || '' : homeroomTeacher;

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
        masterClassId: selectedMasterClassId || editingClass?.masterClassId || '',
        homeroomTeacher: finalHomeroom,
      });
      setClassModalOpen(false);
      await onReloadClasses();
      onSelectClass(savedId);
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
    setTeacherEmail(currentUserEmail);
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
    setTeacherEmail(sub.teacherEmail || '');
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
    const isClassX = isGradeXClass(selectedClass);
    const needsB5Major = isClassX && finalIsB5;
    const finalMajorId = needsB5Major ? subjectMajorId : selectedClass?.majorId || '';
    const finalMajorName = finalMajorId ? masterMajorMap[finalMajorId]?.name || selectedClass?.majorName || '' : '';

    if (!finalName) return;
    if (needsB5Major && activeMasterMajors.length > 0 && !finalMajorId) return;

    setSavingSubject(true);
    try {
      const savedId = await saveSubject(selectedClassId, {
        id: editingSubject?.id,
        name: finalName,
        teacherName,
        teacherEmail,
        kkm,
        masterSubjectId: selectedMasterSubjectId || editingSubject?.masterSubjectId || '',
        isVocationalB5: finalIsB5,
        majorId: finalMajorId,
        majorName: finalMajorName,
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

  // ==================== ADMIN MASTER DATA HANDLERS ====================
  const openNewMajor = () => {
    setEditingMajor(null);
    setMajorNameInput('');
    setMajorCodeInput('');
    setMajorModalOpen(true);
  };

  const openEditMajor = (maj: MasterMajor) => {
    setEditingMajor(maj);
    setMajorNameInput(maj.name);
    setMajorCodeInput(maj.code || '');
    setMajorModalOpen(true);
  };

  const handleSaveMajor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!majorNameInput.trim()) return;
    setSavingMajor(true);
    try {
      await saveMasterMajor({
        id: editingMajor?.id,
        name: majorNameInput,
        code: majorCodeInput,
        active: true,
      });
      setMajorModalOpen(false);
      await onReloadMasterData();
    } finally {
      setSavingMajor(false);
    }
  };

  const handleDeleteMajor = (maj: MasterMajor) => {
    requestDelete({
      key: `masterMajor:${maj.id}`,
      title: 'Menghapus Jurusan Induk',
      targetLabel: maj.name,
      description: `Kode: ${maj.code || '-'}. Pastikan tidak ada kelas aktif yang bergantung pada jurusan ini.`,
      onConfirm: async () => {
        await deleteMasterMajor(maj.id);
        await onReloadMasterData();
      },
    });
  };

  const openNewMasterClass = () => {
    setEditingMClass(null);
    setMClassName('');
    setMClassGradeLevel('X');
    setMClassMajorId('');
    setMClassYear('2026/2027');
    setMClassSemester('Ganjil');
    setMClassHomeroom('');
    setMClassModalOpen(true);
  };

  const openEditMasterClass = (mc: MasterClass) => {
    setEditingMClass(mc);
    setMClassName(mc.name);
    setMClassGradeLevel(mc.gradeLevel);
    setMClassMajorId(mc.majorId || '');
    setMClassYear(mc.academicYear);
    setMClassSemester(mc.semester || 'Ganjil');
    setMClassHomeroom(mc.homeroomTeacher || '');
    setMClassModalOpen(true);
  };

  const handleSaveMasterClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mClassName.trim() || !mClassYear.trim()) return;
    setSavingMClass(true);
    try {
      const majorName = mClassMajorId ? masterMajorMap[mClassMajorId]?.name || '' : '';
      await saveMasterClass({
        id: editingMClass?.id,
        name: mClassName,
        gradeLevel: mClassGradeLevel,
        majorId: mClassMajorId,
        majorName,
        academicYear: mClassYear,
        semester: mClassSemester,
        homeroomTeacher: mClassHomeroom,
        active: true,
      });
      setMClassModalOpen(false);
      await onReloadMasterData();
    } finally {
      setSavingMClass(false);
    }
  };

  const handleDeleteMasterClass = (mc: MasterClass) => {
    requestDelete({
      key: `masterClass:${mc.id}`,
      title: 'Menghapus Kelas Induk',
      targetLabel: mc.name,
      description: `Tingkat ${mc.gradeLevel} · ${formatAcademicYearWithSemester(mc.academicYear, mc.semester)}${mc.majorName ? ` · Jurusan ${mc.majorName}` : ''}.`,
      onConfirm: async () => {
        await deleteMasterClass(mc.id);
        await onReloadMasterData();
      },
    });
  };

  const openNewMasterSubject = () => {
    setEditingMSub(null);
    setMSubName('');
    setMSubIsB5(false);
    setMSubKkm(75);
    setMSubModalOpen(true);
  };

  const openEditMasterSubject = (ms: MasterSubject) => {
    setEditingMSub(ms);
    setMSubName(ms.name);
    setMSubIsB5(Boolean(ms.isVocationalB5));
    setMSubKkm(ms.defaultKkm || 75);
    setMSubModalOpen(true);
  };

  const handleSaveMasterSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mSubName.trim()) return;
    setSavingMSub(true);
    try {
      await saveMasterSubject({
        id: editingMSub?.id,
        name: mSubName,
        isVocationalB5: mSubIsB5,
        defaultKkm: mSubKkm,
        active: true,
      });
      setMSubModalOpen(false);
      await onReloadMasterData();
    } finally {
      setSavingMSub(false);
    }
  };

  const handleDeleteMasterSubject = (ms: MasterSubject) => {
    requestDelete({
      key: `masterSubject:${ms.id}`,
      title: 'Menghapus Mata Pelajaran Induk',
      targetLabel: ms.name,
      description: `${ms.isVocationalB5 ? 'Mapel Pilihan Kejuruan (B5) · ' : ''}KKM Standar ${ms.defaultKkm}.`,
      onConfirm: async () => {
        await deleteMasterSubject(ms.id);
        await onReloadMasterData();
      },
    });
  };

  const openNewMasterStudent = () => {
    const defaultClassId = filterMasterClassId || activeMasterClasses[0]?.id || '';
    const mc = masterClassMap[defaultClassId];
    setEditingMStudent(null);
    setMStuClassId(defaultClassId);
    setMStuMajorId(filterMasterMajorId || mc?.majorId || '');
    setMStuNis('');
    setMStuName('');
    setMStuGender('L');
    setMStudentModalOpen(true);
  };

  const openEditMasterStudent = (stu: MasterStudent) => {
    setEditingMStudent(stu);
    setMStuClassId(stu.masterClassId);
    setMStuMajorId(stu.majorId || '');
    setMStuNis(stu.nis || '');
    setMStuName(stu.name);
    setMStuGender(stu.gender);
    setMStudentModalOpen(true);
  };

  const handleSaveMasterStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mStuClassId || !mStuName.trim()) return;
    const mc = masterClassMap[mStuClassId];
    if (!mc) return;
    const finalMajorId = mStuMajorId || mc.majorId || '';
    const finalMajorName = finalMajorId ? masterMajorMap[finalMajorId]?.name || mc.majorName || '' : '';
    const existingInClass = masterStudents.filter((s) => s.masterClassId === mStuClassId);

    setSavingMStudent(true);
    try {
      await saveMasterStudent({
        id: editingMStudent?.id,
        masterClassId: mStuClassId,
        gradeLevel: mc.gradeLevel,
        majorId: finalMajorId,
        majorName: finalMajorName,
        nis: mStuNis,
        name: mStuName,
        gender: mStuGender,
        orderIndex: editingMStudent ? editingMStudent.orderIndex : existingInClass.length + 1,
        active: true,
      });
      setMStudentModalOpen(false);
      await onReloadMasterData();
    } finally {
      setSavingMStudent(false);
    }
  };

  const openMasterBulkImport = () => {
    const defaultClassId = filterMasterClassId || activeMasterClasses[0]?.id || '';
    const mc = masterClassMap[defaultClassId];
    setMBulkClassId(defaultClassId);
    setMBulkMajorId(filterMasterMajorId || mc?.majorId || '');
    setMBulkText('');
    setMBulkOpen(true);
  };

  const handleMasterBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mBulkClassId || !mBulkText.trim()) return;
    const mc = masterClassMap[mBulkClassId];
    if (!mc) return;
    const parsed = parseBulkRows(mBulkText);
    if (parsed.length === 0) return;

    const finalMajorId = mBulkMajorId || mc.majorId || '';
    const finalMajorName = finalMajorId ? masterMajorMap[finalMajorId]?.name || mc.majorName || '' : '';
    const existingInClass = masterStudents.filter((s) => s.masterClassId === mBulkClassId);

    setImportingMBulk(true);
    try {
      await bulkImportMasterStudents(
        {
          masterClassId: mBulkClassId,
          gradeLevel: mc.gradeLevel,
          majorId: finalMajorId,
          majorName: finalMajorName,
        },
        parsed,
        existingInClass.length + 1,
      );
      setMBulkText('');
      setMBulkOpen(false);
      await onReloadMasterData();
    } finally {
      setImportingMBulk(false);
    }
  };

  const handleDeleteMasterStudent = (stu: MasterStudent) => {
    const mc = masterClassMap[stu.masterClassId];
    requestDelete({
      key: `masterStudent:${stu.id}`,
      title: 'Menghapus Siswa Induk',
      targetLabel: stu.name,
      description: `NIS: ${stu.nis || '-'} · Kelas ${mc?.name || '-'} ${stu.majorName ? `· Jurusan ${stu.majorName}` : ''}.`,
      onConfirm: async () => {
        await deleteMasterStudent(stu.id);
        await onReloadMasterData();
      },
    });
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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
            {isAdmin && sectionMode === 'master'
              ? 'Data Induk Sekolah (Admin)'
              : 'Kelas, Mata Pelajaran & Siswa'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {isAdmin && sectionMode === 'master'
              ? 'Kelola daftar jurusan, kelas per semester, mata pelajaran (termasuk Pilihan Kejuruan B5), dan daftar siswa induk sekolah.'
              : isAdmin
                ? 'Kelola ruang kerja kelas & mapel aktif atau beralih ke Data Induk Sekolah untuk mengatur master kelas, jurusan, mapel, dan siswa.'
                : 'Pilih kelas, jurusan, dan mata pelajaran yang telah disiapkan Admin. Daftar siswa tersinkronisasi otomatis tanpa input manual.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {isAdmin && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() => setSectionMode('workspace')}
                className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  sectionMode === 'workspace'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                Ruang Kerja
              </button>
              <button
                type="button"
                onClick={() => setSectionMode('master')}
                className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  sectionMode === 'master'
                    ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <Database className="w-3.5 h-3.5" />
                Data Induk Admin
              </button>
            </div>
          )}

          {sectionMode === 'workspace' && canCreateClass && (
            <button
              type="button"
              onClick={openNewClass}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <FolderPlus className="w-4 h-4" />
              {isAdmin ? 'Tambah Kelas' : 'Pilih Kelas'}
            </button>
          )}
        </div>
      </div>

      {/* ==================== ADMIN MASTER DATA PANEL ==================== */}
      {isAdmin && sectionMode === 'master' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() => setMasterTab('majors')}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  masterTab === 'majors'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Jurusan ({masterMajors.length})
              </button>
              <button
                type="button"
                onClick={() => setMasterTab('classes')}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  masterTab === 'classes'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Kelas ({masterClasses.length})
              </button>
              <button
                type="button"
                onClick={() => setMasterTab('subjects')}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  masterTab === 'subjects'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Mata Pelajaran ({masterSubjects.length})
              </button>
              <button
                type="button"
                onClick={() => setMasterTab('students')}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  masterTab === 'students'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Daftar Siswa Induk ({masterStudents.length})
              </button>
            </div>

            {masterTab === 'majors' && (
              <button
                type="button"
                onClick={openNewMajor}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Jurusan
              </button>
            )}
            {masterTab === 'classes' && (
              <button
                type="button"
                onClick={openNewMasterClass}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Kelas Induk
              </button>
            )}
            {masterTab === 'subjects' && (
              <button
                type="button"
                onClick={openNewMasterSubject}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Mapel Induk
              </button>
            )}
            {masterTab === 'students' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openMasterBulkImport}
                  disabled={activeMasterClasses.length === 0}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Impor Banyak Siswa
                </button>
                <button
                  type="button"
                  onClick={openNewMasterStudent}
                  disabled={activeMasterClasses.length === 0}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Tambah Siswa Induk
                </button>
              </div>
            )}
          </div>

          <div className="p-4 sm:p-5">
            {masterTab === 'majors' && (
              masterMajors.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                  <Building2 className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Belum ada jurusan terdaftar
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Tambahkan jurusan (misal: TKJ, RPL, IPA, IPS, Akuntansi) agar bisa dipilih pada kelas dan siswa.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {masterMajors.map((maj) => (
                    <div
                      key={maj.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {maj.name}
                        </p>
                        <p className="text-xs font-mono text-teal-700 dark:text-teal-400 mt-0.5">
                          {maj.code || 'Tanpa Kode'}
                        </p>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditMajor(maj)}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title="Edit Jurusan"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMajor(maj)}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Hapus Jurusan"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}

            {masterTab === 'classes' && (
              masterClasses.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                  <Layers className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Belum ada kelas induk terdaftar
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Tambahkan kelas per tingkat (X, XI, XII), jurusan, dan semester Ganjil/Genap agar Guru Pengampu tinggal memilih.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {masterClasses.map((mc) => {
                    const stuCount = masterStudents.filter(
                      (s) => s.active !== false && s.masterClassId === mc.id,
                    ).length;
                    return (
                      <div
                        key={mc.id}
                        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-mono font-bold px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300">
                              {mc.gradeLevel}
                            </span>
                            <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                              {mc.name}
                            </p>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                            {formatAcademicYearWithSemester(mc.academicYear, mc.semester)}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {mc.majorName ? `Jurusan: ${mc.majorName}` : 'Umum / Gabungan Kelas X'} ·{' '}
                            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                              {stuCount} siswa
                            </span>
                          </p>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditMasterClass(mc)}
                            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Edit Kelas Induk"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMasterClass(mc)}
                            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title="Hapus Kelas Induk"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {masterTab === 'subjects' && (
              masterSubjects.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                  <BookOpen className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Belum ada mata pelajaran induk terdaftar
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Tambahkan daftar mata pelajaran sekolah dan tandai Mata Pelajaran Pilihan Kejuruan (B5) bila berlaku.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {masterSubjects.map((ms) => (
                    <div
                      key={ms.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {ms.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
                          KKM Standar: {ms.defaultKkm}
                        </p>
                        {ms.isVocationalB5 && (
                          <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1">
                            Pilihan Kejuruan (B5) · Per Jurusan di Kelas X
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditMasterSubject(ms)}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title="Edit Mapel Induk"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMasterSubject(ms)}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Hapus Mapel Induk"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}

            {masterTab === 'students' && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/70 text-xs text-teal-900 dark:text-teal-200 flex items-start gap-2.5">
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-teal-700 dark:text-teal-400" />
                  <span>
                    Input daftar siswa berdasarkan Kelas dan Jurusan di sini. Untuk <strong>Kelas X (10)</strong>, sistem otomatis menggabungkan seluruh siswa Kelas X pada semua mata pelajaran umum, dan memfilter sesuai jurusan khusus untuk <strong>Mata Pelajaran Pilihan Kejuruan (B5)</strong>.
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Filter Kelas Induk
                    </label>
                    <SeamlessSelect
                      ariaLabel="Filter Kelas Induk"
                      variant="subtle"
                      value={filterMasterClassId}
                      onChange={setFilterMasterClassId}
                      options={[
                        { value: '', label: `Semua Kelas (${masterStudents.length} siswa)` },
                        ...masterClasses.map((mc) => ({
                          value: mc.id,
                          label: `${mc.name} · ${formatAcademicYearWithSemester(mc.academicYear, mc.semester)}`,
                        })),
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Filter Jurusan
                    </label>
                    <SeamlessSelect
                      ariaLabel="Filter Jurusan"
                      variant="subtle"
                      value={filterMasterMajorId}
                      onChange={setFilterMasterMajorId}
                      options={[
                        { value: '', label: 'Semua Jurusan' },
                        ...masterMajors.map((mm) => ({
                          value: mm.id,
                          label: mm.code ? `${mm.name} (${mm.code})` : mm.name,
                        })),
                      ]}
                    />
                  </div>
                </div>

                {filteredMasterStudents.length === 0 ? (
                  <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                    <Users className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      Belum ada siswa pada filter ini
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {activeMasterClasses.length === 0
                        ? 'Buat Kelas Induk terlebih dahulu sebelum menambahkan siswa.'
                        : 'Tambahkan siswa satu per satu atau impor daftar siswa sekaligus.'}
                    </p>
                  </div>
                ) : (
                  <div
                    ref={masterStudentsScrollRef}
                    className="overflow-auto max-h-[max(15rem,calc(100dvh-14rem))] academic-scroll border border-slate-200 dark:border-slate-800 rounded-xl"
                  >
                    <table className="w-full text-left border-separate border-spacing-0 text-sm [&_th]:border-b [&_th]:border-slate-200 dark:[&_th]:border-slate-800 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100 dark:[&_tbody_td]:border-slate-800">
                      <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-800">
                        <tr className="bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <th className={`py-2.5 px-3 w-12 ${getHeaderCrosshairClass(isColumnInCrosshair(masterActiveCell, 0))}`}>No</th>
                          <th className={`py-2.5 px-3 ${getHeaderCrosshairClass(isColumnInCrosshair(masterActiveCell, 1))}`}>NIS</th>
                          <th className={`py-2.5 px-3 ${getHeaderCrosshairClass(isColumnInCrosshair(masterActiveCell, 2))}`}>Nama Lengkap</th>
                          <th className={`py-2.5 px-3 w-14 ${getHeaderCrosshairClass(isColumnInCrosshair(masterActiveCell, 3))}`}>L/P</th>
                          <th className={`py-2.5 px-3 ${getHeaderCrosshairClass(isColumnInCrosshair(masterActiveCell, 4))}`}>Kelas</th>
                          <th className={`py-2.5 px-3 ${getHeaderCrosshairClass(isColumnInCrosshair(masterActiveCell, 5))}`}>Jurusan</th>
                          <th className={`py-2.5 px-3 text-right w-24 ${getHeaderCrosshairClass(isColumnInCrosshair(masterActiveCell, 6))}`}>Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredMasterStudents.map((stu, idx) => {
                          const mc = masterClassMap[stu.masterClassId];
                          return (
                            <tr key={stu.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                              <td
                                onClick={() => selectMasterCell(idx, 0, true)}
                                className={`py-2.5 px-3 font-mono text-xs text-slate-500 cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(masterActiveCell, idx, 0))}`}
                              >
                                {idx + 1}
                              </td>
                              <td
                                onClick={() => selectMasterCell(idx, 1, true)}
                                className={`py-2.5 px-3 font-mono text-xs text-slate-600 dark:text-slate-300 cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(masterActiveCell, idx, 1))}`}
                              >
                                {stu.nis || '-'}
                              </td>
                              <td
                                onClick={() => selectMasterCell(idx, 2, true)}
                                className={`py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100 cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(masterActiveCell, idx, 2))}`}
                              >
                                {stu.name}
                              </td>
                              <td
                                onClick={() => selectMasterCell(idx, 3, true)}
                                className={`py-2.5 px-3 text-xs text-slate-600 dark:text-slate-300 cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(masterActiveCell, idx, 3))}`}
                              >
                                {stu.gender}
                              </td>
                              <td
                                onClick={() => selectMasterCell(idx, 4, true)}
                                className={`py-2.5 px-3 text-xs text-slate-700 dark:text-slate-300 cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(masterActiveCell, idx, 4))}`}
                              >
                                {mc?.name || '-'}
                              </td>
                              <td
                                onClick={() => selectMasterCell(idx, 5, true)}
                                className={`py-2.5 px-3 text-xs text-slate-600 dark:text-slate-300 cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(masterActiveCell, idx, 5))}`}
                              >
                                {stu.majorName || '-'}
                              </td>
                              <td
                                onClick={() => selectMasterCell(idx, 6, true)}
                                className={`py-2.5 px-3 text-right cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(masterActiveCell, idx, 6))}`}
                              >
                                <div className="inline-flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditMasterStudent(stu)}
                                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    title="Edit Siswa"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMasterStudent(stu)}
                                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                    title="Hapus Siswa"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ==================== WORKSPACE CLASSES & SUBJECTS ==================== */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Class Directory */}
          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="flex items-center justify-between px-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Daftar Kelas ({classes.length})
              </span>
            </div>
            {classes.length === 0 ? (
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
                {classes.map((cls) => {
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
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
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
                  </div>

                  {/* Segmented Control */}
                  <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl self-start">
                    <button
                      type="button"
                      onClick={() => setActiveTab('subjects')}
                      className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                        activeTab === 'subjects'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      Mata Pelajaran ({subjects.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('students')}
                      className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                        activeTab === 'students'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      Daftar Siswa ({students.length})
                    </button>
                  </div>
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

                    {subjects.length === 0 ? (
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
                          return (
                            <div
                              key={sub.id}
                              className={`p-4 rounded-xl border transition-colors flex flex-col justify-between gap-3 ${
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
                                <div className="flex items-center gap-0.5">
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
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                          {studentRosterInfo.label || `Siswa terdaftar pada kelas ${selectedClass.name}`}
                        </p>
                      </div>

                      {studentRosterInfo.source === 'master' ? (
                        isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setFilterMasterClassId(selectedClass.masterClassId || '');
                              setMasterTab('students');
                              setSectionMode('master');
                            }}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-teal-300 dark:border-teal-800 text-teal-800 dark:text-teal-300 text-xs font-semibold rounded-xl hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer whitespace-nowrap"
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
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            Impor Banyak Siswa
                          </button>
                          <button
                            type="button"
                            onClick={openNewStudent}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold rounded-xl hover:bg-slate-800 dark:hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            Tambah Siswa
                          </button>
                        </div>
                      )}
                    </div>

                    {students.length === 0 ? (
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
                    ) : (
                      <div
                        ref={tableScrollRef}
                        className="overflow-auto max-h-[max(15rem,calc(100dvh-11.5rem))] lg:max-h-[max(18rem,calc(100dvh-8.5rem))] academic-scroll border border-slate-200 dark:border-slate-800 rounded-xl"
                      >
                        <table className="w-full text-left border-separate border-spacing-0 text-sm [&_th]:border-b [&_th]:border-slate-200 dark:[&_th]:border-slate-800 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100 dark:[&_tbody_td]:border-slate-800">
                          <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-800">
                            <tr className="bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                              <th className={`py-2.5 px-3 w-12 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 0))}`}>
                                No
                              </th>
                              <th className={`py-2.5 px-3 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 1))}`}>
                                NIS
                              </th>
                              <th className={`py-2.5 px-3 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 2))}`}>
                                Nama Lengkap
                              </th>
                              <th className={`py-2.5 px-3 w-16 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 3))}`}>
                                L/P
                              </th>
                              {studentRosterInfo.source === 'master' ? (
                                <th className={`py-2.5 px-3 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 4))}`}>
                                  Jurusan
                                </th>
                              ) : (
                                <th className={`py-2.5 px-3 text-right w-24 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 4))}`}>
                                  Aksi
                                </th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {students.map((stu, idx) => (
                              <tr
                                key={stu.id}
                                className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                              >
                                <td
                                  onClick={() => selectCell(idx, 0, true)}
                                  className={`py-2.5 px-3 font-mono text-xs text-slate-500 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 0))}`}
                                >
                                  {idx + 1}
                                </td>
                                <td
                                  onClick={() => selectCell(idx, 1, true)}
                                  className={`py-2.5 px-3 font-mono text-xs text-slate-600 dark:text-slate-300 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 1))}`}
                                >
                                  {stu.nis || '-'}
                                </td>
                                <td
                                  onClick={() => selectCell(idx, 2, true)}
                                  className={`py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 2))}`}
                                >
                                  {stu.name}
                                </td>
                                <td
                                  onClick={() => selectCell(idx, 3, true)}
                                  className={`py-2.5 px-3 text-xs text-slate-600 dark:text-slate-300 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 3))}`}
                                >
                                  {stu.gender}
                                </td>
                                {studentRosterInfo.source === 'master' ? (
                                  <td
                                    onClick={() => selectCell(idx, 4, true)}
                                    className={`py-2.5 px-3 text-xs text-slate-600 dark:text-slate-300 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 4))}`}
                                  >
                                    {stu.majorName || '-'}
                                  </td>
                                ) : (
                                  <td
                                    onClick={() => selectCell(idx, 4, true)}
                                    className={`py-2.5 px-3 text-right cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 4))}`}
                                  >
                                    <div className="inline-flex items-center gap-0.5">
                                      <button
                                        type="button"
                                        onClick={() => openEditStudent(stu)}
                                        className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteStudent(stu)}
                                        className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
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
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODAL WORKSPACE KELAS ==================== */}
      {classModalOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div
            data-popup-scroll="true"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold font-display">
                {editingClass ? 'Edit Kelas' : isAdmin ? 'Tambah Kelas Kerja' : 'Pilih Kelas dari Data Induk'}
              </h3>
              <button
                type="button"
                onClick={() => setClassModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!isAdmin && activeMasterClasses.length === 0 ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                  Admin belum menambahkan daftar Kelas Induk. Hubungi Administrator untuk mengisi Data Induk Kelas, Jurusan, dan Siswa terlebih dahulu.
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setClassModalOpen(false)}
                    className="min-h-[42px] px-4 py-2 text-sm rounded-xl bg-slate-100 dark:bg-slate-800 cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveClass} className="space-y-4">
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
                        label: `${mc.name} · ${formatAcademicYearWithSemester(mc.academicYear, mc.semester)}${mc.majorName ? ` · ${mc.majorName}` : ''}`,
                      }))}
                    />
                  </div>
                )}

                {!isAdmin && selectedMasterClassPreview ? (
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                      Detail Kelas Terpilih
                    </p>
                    <p className="text-slate-600 dark:text-slate-400">
                      Tingkat: <strong className="text-slate-900 dark:text-slate-100">{selectedMasterClassPreview.gradeLevel}</strong> ·{' '}
                      {formatAcademicYearWithSemester(
                        selectedMasterClassPreview.academicYear,
                        selectedMasterClassPreview.semester,
                      )}
                    </p>
                    <p className="text-slate-600 dark:text-slate-400">
                      Jurusan: <strong className="text-slate-900 dark:text-slate-100">{selectedMasterClassPreview.majorName || 'Umum / Gabungan Kelas X'}</strong>
                    </p>
                    {selectedMasterClassPreview.homeroomTeacher && (
                      <p className="text-slate-600 dark:text-slate-400">
                        Wali Kelas: <strong className="text-slate-900 dark:text-slate-100">{selectedMasterClassPreview.homeroomTeacher}</strong>
                      </p>
                    )}
                    {selectedMasterClassPreview.gradeLevel === 'X' && (
                      <p className="text-[11px] text-teal-700 dark:text-teal-400 pt-1">
                        Khusus Kelas X: semua siswa Kelas X digabung otomatis untuk mapel umum, dan dipisah per jurusan untuk Mapel Pilihan Kejuruan (B5).
                      </p>
                    )}
                  </div>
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
                          placeholder="Contoh: X-1 atau XI TKJ 1"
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

                    {activeMasterMajors.length > 0 && (
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">
                          Jurusan {gradeLevel === 'X' ? '(Opsional untuk Kelas X)' : ''}
                        </label>
                        <SeamlessSelect
                          ariaLabel="Jurusan Kelas"
                          value={classMajorId}
                          onChange={setClassMajorId}
                          options={[
                            { value: '', label: 'Umum / Gabungan' },
                            ...activeMasterMajors.map((mm) => ({
                              value: mm.id,
                              label: mm.code ? `${mm.name} (${mm.code})` : mm.name,
                            })),
                          ]}
                        />
                      </div>
                    )}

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

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setClassModalOpen(false)}
                    className="min-h-[44px] px-4 py-2 text-sm rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingClass || (!isAdmin && !selectedMasterClassId)}
                    className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer"
                  >
                    {savingClass ? 'Menyimpan...' : 'Simpan Kelas'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODAL WORKSPACE MAPEL ==================== */}
      {subjectModalOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div
            data-popup-scroll="true"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold font-display">
                {editingSubject ? 'Edit Mata Pelajaran' : isAdmin ? 'Tambah Mata Pelajaran' : 'Pilih Mata Pelajaran'}
              </h3>
              <button
                type="button"
                onClick={() => setSubjectModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!isAdmin && activeMasterSubjects.length === 0 ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                  Admin belum menambahkan daftar Mata Pelajaran Induk. Hubungi Administrator untuk mengisi Data Induk Mata Pelajaran terlebih dahulu.
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setSubjectModalOpen(false)}
                    className="min-h-[42px] px-4 py-2 text-sm rounded-xl bg-slate-100 dark:bg-slate-800 cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveSubject} className="space-y-4">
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
                    <div>
                      <label className="block text-xs font-semibold mb-1.5 text-amber-800 dark:text-amber-300">
                        Pilih Jurusan (Khusus Mapel Pilihan Kejuruan - B5 Kelas X)
                      </label>
                      <SeamlessSelect
                        ariaLabel="Pilih Jurusan B5"
                        value={subjectMajorId}
                        onChange={setSubjectMajorId}
                        placeholder="Pilih jurusan..."
                        options={activeMasterMajors.map((mm) => ({
                          value: mm.id,
                          label: mm.code ? `${mm.name} (${mm.code})` : mm.name,
                        }))}
                      />
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        Hanya siswa Kelas X pada jurusan ini yang dimuat untuk mata pelajaran pilihan kejuruan (B5).
                      </p>
                    </div>
                  )}

                {isSelectedWorkspaceClassX &&
                  !(selectedMasterSubjectPreview?.isVocationalB5 || subjectIsVocationalB5) && (
                    <div className="p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/70 dark:border-teal-800/60 text-xs text-teal-800 dark:text-teal-200">
                      Seluruh siswa Kelas X dari semua jurusan akan digabung otomatis pada mata pelajaran ini.
                    </div>
                  )}

                <div>
                  <label className="block text-xs font-semibold mb-1.5">Nama Guru Pengampu</label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.displayNameMax}
                    value={teacherName}
                    onChange={(e) => setTeacherName(e.target.value)}
                    placeholder="Nama guru pengampu"
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold mb-1.5">Email Guru (Opsional)</label>
                    <input
                      type="email"
                      maxLength={FIELD_LIMITS.emailMax}
                      value={teacherEmail}
                      onChange={(e) => setTeacherEmail(e.target.value)}
                      placeholder="guru@gmail.com"
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">KKM</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={kkm}
                      onChange={(e) => setKkm(Number(e.target.value))}
                      className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setSubjectModalOpen(false)}
                    className="min-h-[44px] px-4 py-2 text-sm rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingSubject || (!isAdmin && !selectedMasterSubjectId)}
                    className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer"
                  >
                    {savingSubject ? 'Menyimpan...' : 'Simpan Mapel'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ==================== LEGACY STUDENT MODALS ==================== */}
      {studentModalOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div
            data-popup-scroll="true"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold font-display">
                {editingStudent ? 'Edit Data Siswa' : 'Tambah Siswa Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setStudentModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStudent} className="space-y-4">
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
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStudentModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 text-sm rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingStudent}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {savingStudent ? 'Menyimpan...' : 'Simpan Siswa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {bulkOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div
            data-popup-scroll="true"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-bold font-display">Impor Banyak Siswa Sekaligus</h3>
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3 leading-relaxed">
              Tempel daftar siswa satu baris per siswa. Format yang didukung: <span className="font-mono">NIS | Nama Siswa | L/P</span> atau cukup <span className="font-mono">Nama Siswa</span> saja.
            </p>
            <form onSubmit={handleBulkImport} className="space-y-4">
              <textarea
                rows={7}
                required
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={`2026001 | Ahmad Fauzi | L\n2026002 | Siti Rahma | P\nBudi Pratama`}
                className="w-full p-3.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBulkOpen(false)}
                  className="min-h-[44px] px-4 py-2 text-sm rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={importingBulk}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {importingBulk ? 'Mengimpor...' : 'Impor Sekarang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== ADMIN MASTER MODALS ==================== */}
      {majorModalOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div
            data-popup-scroll="true"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold font-display">
                {editingMajor ? 'Edit Jurusan' : 'Tambah Jurusan Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setMajorModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMajor} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5">Nama Jurusan</label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.majorNameMax}
                  value={majorNameInput}
                  onChange={(e) => setMajorNameInput(e.target.value)}
                  placeholder="Contoh: Teknik Komputer dan Jaringan"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Kode Singkat (Opsional)</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.majorCodeMax}
                  value={majorCodeInput}
                  onChange={(e) => setMajorCodeInput(e.target.value)}
                  placeholder="Contoh: TKJ"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono uppercase"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMajorModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 text-sm rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMajor}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {savingMajor ? 'Menyimpan...' : 'Simpan Jurusan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {mClassModalOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div
            data-popup-scroll="true"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold font-display">
                {editingMClass ? 'Edit Kelas Induk' : 'Tambah Kelas Induk'}
              </h3>
              <button
                type="button"
                onClick={() => setMClassModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMasterClass} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Tingkat</label>
                  <SeamlessSelect
                    ariaLabel="Tingkat Kelas Induk"
                    value={mClassGradeLevel}
                    onChange={(val) => setMClassGradeLevel(val as GradeLevel)}
                    options={GRADE_LEVEL_OPTIONS}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1.5">Nama Kelas</label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.classNameMax}
                    value={mClassName}
                    onChange={(e) => setMClassName(e.target.value)}
                    placeholder="Contoh: X-1 atau XI TKJ 1"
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
                    value={mClassYear}
                    onChange={(e) => setMClassYear(e.target.value)}
                    placeholder="2026/2027"
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Semester</label>
                  <SeamlessSelect
                    ariaLabel="Semester Kelas Induk"
                    value={mClassSemester}
                    onChange={(val) => setMClassSemester(val as AcademicSemester)}
                    options={SEMESTER_OPTIONS}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Jurusan {mClassGradeLevel === 'X' ? '(Opsional untuk Kelas X)' : ''}
                </label>
                <SeamlessSelect
                  ariaLabel="Jurusan Kelas Induk"
                  value={mClassMajorId}
                  onChange={setMClassMajorId}
                  options={[
                    { value: '', label: 'Umum / Gabungan Kelas X' },
                    ...activeMasterMajors.map((mm) => ({
                      value: mm.id,
                      label: mm.code ? `${mm.name} (${mm.code})` : mm.name,
                    })),
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Wali Kelas (Opsional)</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.displayNameMax}
                  value={mClassHomeroom}
                  onChange={(e) => setMClassHomeroom(e.target.value)}
                  placeholder="Nama wali kelas"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMClassModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 text-sm rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMClass}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {savingMClass ? 'Menyimpan...' : 'Simpan Kelas Induk'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {mSubModalOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div
            data-popup-scroll="true"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold font-display">
                {editingMSub ? 'Edit Mapel Induk' : 'Tambah Mapel Induk'}
              </h3>
              <button
                type="button"
                onClick={() => setMSubModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMasterSubject} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5">Nama Mata Pelajaran</label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.subjectNameMax}
                  value={mSubName}
                  onChange={(e) => setMSubName(e.target.value)}
                  placeholder="Contoh: Matematika, Informatika, atau Mapel Pilihan Kejuruan"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">KKM Standar</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={mSubKkm}
                  onChange={(e) => setMSubKkm(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mSubIsB5}
                  onChange={(e) => setMSubIsB5(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-teal-700"
                />
                <span className="text-xs leading-relaxed">
                  <strong className="block text-slate-900 dark:text-slate-100">
                    Mata Pelajaran Pilihan Kejuruan (B5)
                  </strong>
                  <span className="text-slate-500 dark:text-slate-400">
                    Jika dicentang, pada Kelas X hanya siswa dari jurusan terpilih yang dimuat (tidak digabung semua siswa Kelas X).
                  </span>
                </span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMSubModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 text-sm rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMSub}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {savingMSub ? 'Menyimpan...' : 'Simpan Mapel Induk'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {mStudentModalOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div
            data-popup-scroll="true"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold font-display">
                {editingMStudent ? 'Edit Siswa Induk' : 'Tambah Siswa Induk'}
              </h3>
              <button
                type="button"
                onClick={() => setMStudentModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMasterStudent} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5">Kelas Induk</label>
                <SeamlessSelect
                  ariaLabel="Kelas Induk Siswa"
                  value={mStuClassId}
                  onChange={(val) => {
                    setMStuClassId(val);
                    const mc = masterClassMap[val];
                    if (mc?.majorId) setMStuMajorId(mc.majorId);
                  }}
                  options={activeMasterClasses.map((mc) => ({
                    value: mc.id,
                    label: `${mc.name} · ${formatAcademicYearWithSemester(mc.academicYear, mc.semester)}`,
                  }))}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Jurusan Siswa (Penting untuk B5 Kelas X & Jurusan XI/XII)
                </label>
                <SeamlessSelect
                  ariaLabel="Jurusan Siswa Induk"
                  value={mStuMajorId}
                  onChange={setMStuMajorId}
                  options={[
                    { value: '', label: 'Belum Ditentukan / Umum' },
                    ...activeMasterMajors.map((mm) => ({
                      value: mm.id,
                      label: mm.code ? `${mm.name} (${mm.code})` : mm.name,
                    })),
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">NIS / Nomor Induk</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.nisMax}
                  value={mStuNis}
                  onChange={(e) => setMStuNis(e.target.value)}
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
                  value={mStuName}
                  onChange={(e) => setMStuName(e.target.value)}
                  placeholder="Nama lengkap siswa"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Jenis Kelamin</label>
                <SeamlessSelect
                  ariaLabel="Jenis Kelamin Siswa Induk"
                  value={mStuGender}
                  onChange={(val) => setMStuGender(val as 'L' | 'P')}
                  options={[
                    { value: 'L', label: 'Laki-laki (L)' },
                    { value: 'P', label: 'Perempuan (P)' },
                  ]}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMStudentModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 text-sm rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMStudent || !mStuClassId}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {savingMStudent ? 'Menyimpan...' : 'Simpan Siswa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {mBulkOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div
            data-popup-scroll="true"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-bold font-display">Impor Siswa Induk Sekaligus</h3>
              <button
                type="button"
                onClick={() => setMBulkOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleMasterBulkImport} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Kelas Target</label>
                  <SeamlessSelect
                    ariaLabel="Kelas Target Impor"
                    value={mBulkClassId}
                    onChange={(val) => {
                      setMBulkClassId(val);
                      const mc = masterClassMap[val];
                      if (mc?.majorId) setMBulkMajorId(mc.majorId);
                    }}
                    options={activeMasterClasses.map((mc) => ({
                      value: mc.id,
                      label: `${mc.name} (${mc.semester || 'Ganjil'})`,
                    }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Jurusan Target</label>
                  <SeamlessSelect
                    ariaLabel="Jurusan Target Impor"
                    value={mBulkMajorId}
                    onChange={setMBulkMajorId}
                    options={[
                      { value: '', label: 'Umum / Tanpa Jurusan' },
                      ...activeMasterMajors.map((mm) => ({
                        value: mm.id,
                        label: mm.code ? `${mm.name} (${mm.code})` : mm.name,
                      })),
                    ]}
                  />
                </div>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Tempel daftar siswa satu baris per siswa. Format: <span className="font-mono">NIS | Nama Siswa | L/P</span> atau cukup <span className="font-mono">Nama Siswa</span>.
              </p>
              <textarea
                rows={7}
                required
                value={mBulkText}
                onChange={(e) => setMBulkText(e.target.value)}
                placeholder={`2026001 | Ahmad Fauzi | L\n2026002 | Siti Rahma | P\nBudi Pratama`}
                className="w-full p-3.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMBulkOpen(false)}
                  className="min-h-[44px] px-4 py-2 text-sm rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={importingMBulk || !mBulkClassId}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {importingMBulk ? 'Mengimpor...' : 'Impor ke Data Induk'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
