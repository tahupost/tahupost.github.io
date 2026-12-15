import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Edit3,
  FolderPlus,
  Layers,
  Plus,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  bulkImportStudents,
  deleteSchoolClass,
  deleteStudent,
  deleteSubject,
  saveSchoolClass,
  saveStudent,
  saveSubject,
} from '../services/academicService';
import { FIELD_LIMITS, SchoolClass, Student, Subject } from '../types/academic';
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
  isAdmin: boolean;
  canCreateClass: boolean;
  currentUserUid: string;
  currentUserEmail: string;
  currentUserName: string;
  onReloadClasses: () => Promise<void>;
  onReloadClassChildren: () => Promise<void>;
}

export const ClassSubjectManager: React.FC<Props> = ({
  classes,
  selectedClassId,
  onSelectClass,
  subjects,
  selectedSubjectId,
  onSelectSubject,
  students,
  isAdmin,
  canCreateClass,
  currentUserUid,
  currentUserEmail,
  currentUserName,
  onReloadClasses,
  onReloadClassChildren,
}) => {
  const { requestDelete } = useDeleteConfirm();
  const tableScrollRef = useRef<HTMLDivElement>(null);
  useStickyTableScroll(tableScrollRef);
  const { activeCell, selectCell } = useTableCrosshair();
  const [activeTab, setActiveTab] = useState<'subjects' | 'students'>('subjects');

  // Class modal state
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<SchoolClass | null>(null);
  const [className, setClassName] = useState('');
  const [academicYear, setAcademicYear] = useState('2026/2027');
  const [homeroomTeacher, setHomeroomTeacher] = useState('');
  const [savingClass, setSavingClass] = useState(false);

  // Subject modal state
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [subjectName, setSubjectName] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [teacherEmail, setTeacherEmail] = useState('');
  const [kkm, setKkm] = useState(75);
  const [savingSubject, setSavingSubject] = useState(false);

  // Student modal state
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [studentNis, setStudentNis] = useState('');
  const [studentName, setStudentName] = useState('');
  const [studentGender, setStudentGender] = useState<'L' | 'P'>('L');
  const [savingStudent, setSavingStudent] = useState(false);

  // Bulk import state
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [importingBulk, setImportingBulk] = useState(false);

  const selectedClass = classes.find((c) => c.id === selectedClassId) || null;

  const openNewClass = () => {
    setEditingClass(null);
    setClassName('');
    setAcademicYear('2026/2027');
    setHomeroomTeacher('');
    setClassModalOpen(true);
  };

  const openEditClass = (cls: SchoolClass) => {
    setEditingClass(cls);
    setClassName(cls.name);
    setAcademicYear(cls.academicYear);
    setHomeroomTeacher(cls.homeroomTeacher || '');
    setClassModalOpen(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!className.trim()) return;
    setSavingClass(true);
    try {
      const savedId = await saveSchoolClass({
        id: editingClass?.id,
        name: className,
        academicYear,
        homeroomTeacher,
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
      description: `Tahun Ajaran ${cls.academicYear}${cls.homeroomTeacher ? ` · Wali Kelas: ${cls.homeroomTeacher}` : ''}. Data mapel, siswa, nilai, dan kehadiran di kelas ini akan dihapus.`,
      onConfirm: async () => {
        await deleteSchoolClass(cls.id);
        await onReloadClasses();
      },
    });
  };

  const openNewSubject = () => {
    setEditingSubject(null);
    setSubjectName('');
    setTeacherName(currentUserName);
    setTeacherEmail(currentUserEmail);
    setKkm(75);
    setSubjectModalOpen(true);
  };

  const openEditSubject = (sub: Subject) => {
    setEditingSubject(sub);
    setSubjectName(sub.name);
    setTeacherName(sub.teacherName || '');
    setTeacherEmail(sub.teacherEmail || '');
    setKkm(sub.kkm || 75);
    setSubjectModalOpen(true);
  };

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId || !subjectName.trim()) return;
    setSavingSubject(true);
    try {
      const savedId = await saveSubject(selectedClassId, {
        id: editingSubject?.id,
        name: subjectName,
        teacherName,
        teacherEmail,
        kkm,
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

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId || !bulkText.trim()) return;
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsed = lines.map((line) => {
      // Support formats: "2024001 | Budi Santoso | L" or "2024001, Budi Santoso" or "Budi Santoso"
      const parts = line.split(/[|,\t;]+/).map((p) => p.trim());
      if (parts.length >= 2 && /^\d+/.test(parts[0])) {
        const g = parts[2]?.toUpperCase() === 'P' ? 'P' : 'L';
        return { nis: parts[0], name: parts[1], gender: g as 'L' | 'P' };
      }
      return { nis: '', name: parts[0], gender: 'L' as 'L' | 'P' };
    });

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
            Kelas, Mata Pelajaran & Siswa
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Setiap kelas dapat membawahi banyak mata pelajaran sekaligus mengelola daftar siswa terpadu.
          </p>
        </div>
        {canCreateClass && (
          <button
            type="button"
            onClick={openNewClass}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4" />
            Tambah Kelas
          </button>
        )}
      </div>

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
                Tambahkan kelas pertama Anda untuk mulai mencatat mapel dan siswa.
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
                        TA {cls.academicYear}
                        {cls.homeroomTeacher ? ` · ${cls.homeroomTeacher}` : ''}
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
                Pilih atau buat kelas di sebelah kiri untuk mengelola Mata Pelajaran dan Siswa.
              </p>
            </div>
          ) : (
            <div>
              <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                    Kelas Terpilih · TA {selectedClass.academicYear}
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
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Mata pelajaran di bawah kelas {selectedClass.name}
                    </p>
                    <button
                      type="button"
                      onClick={openNewSubject}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold rounded-xl hover:bg-slate-800 dark:hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Tambah Mapel
                    </button>
                  </div>

                  {subjects.length === 0 ? (
                    <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                      <BookOpen className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                        Belum ada mata pelajaran di kelas ini
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Klik "Tambah Mapel" untuk menambahkan mata pelajaran baru.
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
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Siswa terdaftar pada kelas {selectedClass.name}
                    </p>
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
                  </div>

                  {students.length === 0 ? (
                    <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                      <Users className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                        Belum ada siswa di kelas ini
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Tambahkan siswa satu per satu atau tempel daftar nama siswa secara massal.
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
                            <th className={`py-2.5 px-3 text-right w-24 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 4))}`}>
                              Aksi
                            </th>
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

      {/* Modal Kelas */}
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
                {editingClass ? 'Edit Kelas' : 'Tambah Kelas Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setClassModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveClass} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5">Nama Kelas</label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.classNameMax}
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  placeholder="Contoh: X IPA 1 atau VII-A"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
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
                  disabled={savingClass}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {savingClass ? 'Menyimpan...' : 'Simpan Kelas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Mapel */}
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
                {editingSubject ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran'}
              </h3>
              <button
                type="button"
                onClick={() => setSubjectModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveSubject} className="space-y-4">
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
                  disabled={savingSubject}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {savingSubject ? 'Menyimpan...' : 'Simpan Mapel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Siswa */}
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

      {/* Modal Bulk Import Siswa */}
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
    </div>
  );
};
