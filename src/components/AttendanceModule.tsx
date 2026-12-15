import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarPlus,
  CheckCheck,
  Edit3,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  deleteAttendanceSession,
  listAttendanceSessions,
  listStudents,
  listSubjects,
  saveAttendanceSession,
} from '../services/academicService';
import { useDeleteConfirm } from '../context/DeleteConfirmContext';
import {
  getBodyCellCrosshairClass,
  getCrosshairKind,
  getHeaderCrosshairClass,
  getStickyCellBgClass,
  isColumnInCrosshair,
  useStickyTableScroll,
  useTableCrosshair,
} from '../hooks/useTableInteractions';
import { SeamlessSelect } from './SeamlessSelect';
import {
  AttendanceLabel,
  AttendanceSession,
  AttendanceStatus,
  FIELD_LIMITS,
  SchoolClass,
  Student,
  Subject,
  computeAttendanceSummary,
  formatShortDateId,
  getIndonesianDayName,
  getTodayIsoDate,
} from '../types/academic';

interface Props {
  isAdmin?: boolean;
  classes: SchoolClass[];
  selectedClassId: string;
  selectedSubjectId: string;
  onSelectClassAndSubject: (classId: string, subjectId: string) => void;
  sessions: AttendanceSession[];
  students: Student[];
  subjects: Subject[];
  onReload: () => Promise<void>;
}

const STATUS_CONFIG: Record<
  AttendanceStatus,
  { label: string; short: string; cellClass: string; btnActive: string }
> = {
  H: {
    label: 'Hadir',
    short: 'H',
    cellClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    btnActive: 'bg-emerald-600 text-white border-emerald-600',
  },
  I: {
    label: 'Izin',
    short: 'I',
    cellClass: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
    btnActive: 'bg-sky-600 text-white border-sky-600',
  },
  S: {
    label: 'Sakit',
    short: 'S',
    cellClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    btnActive: 'bg-amber-500 text-white border-amber-500',
  },
  A: {
    label: 'Alpa',
    short: 'A',
    cellClass: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
    btnActive: 'bg-rose-600 text-white border-rose-600',
  },
  B: {
    label: 'Bolos',
    short: 'B',
    cellClass: 'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200 dark:bg-fuchsia-950/50 dark:text-fuchsia-300 dark:border-fuchsia-800',
    btnActive: 'bg-fuchsia-600 text-white border-fuchsia-600',
  },
};

const LABEL_BADGE_STYLE: Record<AttendanceLabel, string> = {
  'Sangat Rajin': 'text-emerald-700 dark:text-emerald-400',
  Rajin: 'text-teal-700 dark:text-teal-400',
  Cukup: 'text-amber-700 dark:text-amber-400',
  Malas: 'text-orange-700 dark:text-orange-400',
  'Sangat Malas': 'text-rose-700 dark:text-rose-400',
  'Belum Ada Data': 'text-slate-400',
};

function computeSuggestedMeetingNumber(
  date: string,
  existingSessions: AttendanceSession[],
  editingId?: string,
): number {
  const others = existingSessions.filter((s) => s.id !== editingId);
  const matchingDate = existingSessions.find((s) => s.date === date && s.id !== editingId);
  if (matchingDate) return matchingDate.meetingNumber;
  if (others.length === 0) return 1;
  // Determine chronological position based on date
  const earlierCount = others.filter((s) => s.date < date).length;
  const maxNum = others.reduce((m, s) => Math.max(m, s.meetingNumber), 0);
  if (earlierCount === others.length) return maxNum + 1;
  return earlierCount + 1;
}

export const AttendanceModule: React.FC<Props> = ({
  isAdmin = false,
  classes,
  selectedClassId,
  selectedSubjectId,
  onSelectClassAndSubject,
  sessions,
  students,
  subjects,
  onReload,
}) => {
  const { requestDelete } = useDeleteConfirm();
  const tableScrollRef = useRef<HTMLDivElement>(null);
  useStickyTableScroll(tableScrollRef);
  const { activeCell, selectCell } = useTableCrosshair();
  const [searchQuery, setSearchQuery] = useState('');

  // Modal / Form state for Input & Edit Kehadiran
  const [formOpen, setFormOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<AttendanceSession | null>(null);
  const [formClassId, setFormClassId] = useState(selectedClassId);
  const [formSubjectId, setFormSubjectId] = useState(selectedSubjectId);
  const [formSubjects, setFormSubjects] = useState<Subject[]>(subjects);
  const [formStudents, setFormStudents] = useState<Student[]>(students);
  const [formSessions, setFormSessions] = useState<AttendanceSession[]>(sessions);
  const [formDate, setFormDate] = useState(getTodayIsoDate());
  const [formMeetingNumber, setFormMeetingNumber] = useState(1);
  const [formTopic, setFormTopic] = useState('');
  const [formRecords, setFormRecords] = useState<Record<string, AttendanceStatus>>({});
  const [loadingFormData, setLoadingFormData] = useState(false);
  const [savingSession, setSavingSession] = useState(false);

  const sortedSessions = useMemo(
    () =>
      [...sessions].sort(
        (a, b) => a.date.localeCompare(b.date) || a.meetingNumber - b.meetingNumber,
      ),
    [sessions],
  );

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) => s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q),
    );
  }, [students, searchQuery]);

  const currentSubject = subjects.find((s) => s.id === selectedSubjectId) || null;

  const openNewAttendanceForm = () => {
    setEditingSession(null);
    setFormClassId(selectedClassId);
    setFormSubjectId(selectedSubjectId);
    setFormSubjects(subjects);
    setFormStudents(students);
    setFormSessions(sortedSessions);
    const today = getTodayIsoDate();
    setFormDate(today);
    setFormMeetingNumber(computeSuggestedMeetingNumber(today, sortedSessions));
    setFormTopic('');
    const initialRecords: Record<string, AttendanceStatus> = {};
    students.forEach((stu) => {
      initialRecords[stu.id] = 'H';
    });
    setFormRecords(initialRecords);
    setFormOpen(true);
  };

  const openEditAttendanceForm = (session: AttendanceSession) => {
    setEditingSession(session);
    setFormClassId(selectedClassId);
    setFormSubjectId(selectedSubjectId);
    setFormSubjects(subjects);
    setFormStudents(students);
    setFormSessions(sortedSessions);
    setFormDate(session.date);
    setFormMeetingNumber(session.meetingNumber);
    setFormTopic(session.topic || '');
    const merged: Record<string, AttendanceStatus> = {};
    students.forEach((stu) => {
      merged[stu.id] = session.records?.[stu.id] || 'H';
    });
    setFormRecords(merged);
    setFormOpen(true);
  };

  // Auto-load Subjects & Students when Class changes inside the Attendance Input Form
  const handleFormClassChange = async (newClassId: string) => {
    setFormClassId(newClassId);
    setLoadingFormData(true);
    try {
      const [subs, stus] = await Promise.all([
        listSubjects(newClassId, isAdmin),
        listStudents(newClassId),
      ]);
      setFormSubjects(subs);
      setFormStudents(stus);
      const firstSubId = subs[0]?.id || '';
      setFormSubjectId(firstSubId);

      const newRecords: Record<string, AttendanceStatus> = {};
      stus.forEach((stu) => {
        newRecords[stu.id] = 'H';
      });
      setFormRecords(newRecords);

      if (firstSubId) {
        const sess = await listAttendanceSessions(newClassId, firstSubId);
        setFormSessions(sess);
        setFormMeetingNumber(computeSuggestedMeetingNumber(formDate, sess));
      } else {
        setFormSessions([]);
        setFormMeetingNumber(1);
      }
    } finally {
      setLoadingFormData(false);
    }
  };

  const handleFormSubjectChange = async (newSubId: string) => {
    setFormSubjectId(newSubId);
    if (!formClassId || !newSubId) return;
    setLoadingFormData(true);
    try {
      const sess = await listAttendanceSessions(formClassId, newSubId);
      setFormSessions(sess);
      setFormMeetingNumber(computeSuggestedMeetingNumber(formDate, sess, editingSession?.id));
    } finally {
      setLoadingFormData(false);
    }
  };

  // Auto-update meeting number when date changes
  const handleFormDateChange = (newDate: string) => {
    setFormDate(newDate);
    if (!editingSession) {
      setFormMeetingNumber(computeSuggestedMeetingNumber(newDate, formSessions));
    }
  };

  // Check if selected date matches an existing session when creating new
  useEffect(() => {
    if (!formOpen || editingSession) return;
    const match = formSessions.find((s) => s.date === formDate);
    if (match) {
      setFormMeetingNumber(match.meetingNumber);
    }
  }, [formDate, formOpen, editingSession, formSessions]);

  const markAllPresent = () => {
    const next: Record<string, AttendanceStatus> = {};
    formStudents.forEach((stu) => {
      next[stu.id] = 'H';
    });
    setFormRecords(next);
  };

  const handleSaveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formClassId || !formSubjectId) return;
    setSavingSession(true);
    try {
      await saveAttendanceSession(formClassId, formSubjectId, {
        id: editingSession?.id,
        meetingNumber: Math.max(1, Number(formMeetingNumber) || 1),
        date: formDate,
        dayName: getIndonesianDayName(formDate),
        topic: formTopic,
        records: formRecords,
      });
      setFormOpen(false);
      if (formClassId !== selectedClassId || formSubjectId !== selectedSubjectId) {
        onSelectClassAndSubject(formClassId, formSubjectId);
      } else {
        await onReload();
      }
    } finally {
      setSavingSession(false);
    }
  };

  const handleDeleteSession = (sess: AttendanceSession) => {
    const targetClassId = selectedClassId;
    const targetSubjectId = selectedSubjectId;
    requestDelete({
      key: `attendance:${targetClassId}:${targetSubjectId}:${sess.id}`,
      title: 'Menghapus Pertemuan Kehadiran',
      targetLabel: `Pertemuan ${sess.meetingNumber} · ${sess.dayName}, ${formatShortDateId(sess.date)}`,
      description: `${currentSubject ? `${currentSubject.name}` : 'Daftar hadir'}${sess.topic ? ` · Topik: ${sess.topic}` : ''}. Catatan hadir siswa pada pertemuan ini akan dihapus.`,
      onConfirm: async () => {
        await deleteAttendanceSession(targetClassId, targetSubjectId, sess.id);
        await onReload();
      },
    });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
            Rekap & Input Daftar Hadir {currentSubject ? `· ${currentSubject.name}` : ''}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Bobot skor: Hadir (1), Sakit (0.8), Izin (0.7), Alpa (0), Bolos (0)
          </p>
        </div>
        <button
          type="button"
          onClick={openNewAttendanceForm}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer shrink-0 whitespace-nowrap"
        >
          <CalendarPlus className="w-4 h-4" />
          Input Kehadiran Baru
        </button>
      </div>

      {/* Legend & Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {(Object.keys(STATUS_CONFIG) as AttendanceStatus[]).map((code) => (
            <div key={code} className="inline-flex items-center gap-1.5">
              <span
                className={`w-6 h-6 rounded-md border flex items-center justify-center font-mono font-bold text-[11px] ${STATUS_CONFIG[code].cellClass}`}
              >
                {code}
              </span>
              <span className="text-slate-600 dark:text-slate-300 font-medium">
                {STATUS_CONFIG[code].label}
              </span>
            </div>
          ))}
        </div>

        <div className="relative w-full lg:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama siswa..."
            className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
      </div>

      {/* Attendance Matrix Table */}
      {students.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
          <UserCheck className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada siswa terdaftar di kelas ini
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Tambahkan siswa di menu Kelas & Mapel terlebih dahulu.
          </p>
        </div>
      ) : sortedSessions.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
          <CalendarPlus className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada catatan pertemuan kehadiran
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
            Klik "Input Kehadiran Baru" untuk mencatat pertemuan pertama pada mata pelajaran ini.
          </p>
          <button
            type="button"
            onClick={openNewAttendanceForm}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
          >
            <CalendarPlus className="w-4 h-4" />
            Catat Pertemuan 1
          </button>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div
            ref={tableScrollRef}
            className="overflow-auto max-h-[max(15rem,calc(100dvh-11.5rem))] lg:max-h-[max(18rem,calc(100dvh-8.5rem))] academic-scroll"
          >
            <table className="w-full border-separate border-spacing-0 text-left text-xs sm:text-sm [&_th]:border-b [&_th]:border-slate-200 dark:[&_th]:border-slate-700 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100 dark:[&_tbody_td]:border-slate-800">
              <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800">
                <tr className="bg-slate-100 dark:bg-slate-800">
                  <th
                    className={`sticky left-0 z-30 bg-slate-100 dark:bg-slate-800 py-3 px-1.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 w-10 min-w-[40px] max-w-[40px] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 0))}`}
                  >
                    No
                  </th>
                  <th
                    className={`sticky left-[40px] z-30 bg-slate-100 dark:bg-slate-800 py-3 px-2.5 sm:px-3 font-semibold border-r border-slate-200 dark:border-slate-700 w-[136px] min-w-[136px] max-w-[136px] sm:w-[190px] sm:min-w-[190px] sm:max-w-[210px] shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)] dark:shadow-[4px_0_8px_-4px_rgba(0,0,0,0.45)] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 1))}`}
                  >
                    Nama Siswa
                  </th>

                  {sortedSessions.map((sess, sIdx) => {
                    const colIdx = 2 + sIdx;
                    return (
                      <th
                        key={sess.id}
                        className={`py-2 px-2.5 min-w-[110px] border-r border-slate-200 dark:border-slate-700 text-center align-top transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colIdx))}`}
                      >
                        <div className="flex flex-col items-center gap-1">
                          <div className="flex items-center gap-1">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              P{sess.meetingNumber}
                            </span>
                            <button
                              type="button"
                              onClick={() => openEditAttendanceForm(sess)}
                              className="p-1 rounded-md text-teal-700 dark:text-teal-400 hover:bg-teal-100/70 dark:hover:bg-teal-900/40 cursor-pointer"
                              title={`Edit Pertemuan ${sess.meetingNumber}`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSession(sess)}
                              className="p-1 rounded-md text-rose-600 hover:bg-rose-100/70 dark:hover:bg-rose-900/40 cursor-pointer"
                              title={`Hapus Pertemuan ${sess.meetingNumber}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                            {sess.dayName}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500">
                            {formatShortDateId(sess.date)}
                          </span>
                        </div>
                      </th>
                    );
                  })}

                  <th
                    className={`py-3 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 bg-emerald-50 dark:bg-emerald-950 w-10 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 2 + sortedSessions.length))}`}
                  >
                    H
                  </th>
                  <th
                    className={`py-3 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 bg-sky-50 dark:bg-sky-950 w-10 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 3 + sortedSessions.length))}`}
                  >
                    I
                  </th>
                  <th
                    className={`py-3 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 bg-amber-50 dark:bg-amber-950 w-10 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 4 + sortedSessions.length))}`}
                  >
                    S
                  </th>
                  <th
                    className={`py-3 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 bg-rose-50 dark:bg-rose-950 w-10 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 5 + sortedSessions.length))}`}
                  >
                    A
                  </th>
                  <th
                    className={`py-3 px-2 text-center font-semibold border-r border-slate-200 dark:border-slate-700 bg-fuchsia-50 dark:bg-fuchsia-950 w-10 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 6 + sortedSessions.length))}`}
                  >
                    B
                  </th>
                  <th
                    className={`py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 whitespace-nowrap transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 7 + sortedSessions.length))}`}
                  >
                    Total
                  </th>
                  <th
                    className={`py-3 px-2.5 text-center font-semibold border-r border-slate-200 dark:border-slate-700 whitespace-nowrap transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 8 + sortedSessions.length))}`}
                  >
                    Skor (%)
                  </th>
                  <th
                    className={`py-3 px-3 text-center font-semibold whitespace-nowrap min-w-[115px] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 9 + sortedSessions.length))}`}
                  >
                    Predikat
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredStudents.map((stu, idx) => {
                  const summary = computeAttendanceSummary(stu.id, sortedSessions);
                  const baseCol = 2 + sortedSessions.length;
                  const kind0 = getCrosshairKind(activeCell, idx, 0);
                  const kind1 = getCrosshairKind(activeCell, idx, 1);

                  return (
                    <tr
                      key={stu.id}
                      className="group hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td
                        onClick={() => selectCell(idx, 0, true)}
                        className={`sticky left-0 z-10 py-2.5 px-1.5 text-center font-mono text-xs text-slate-500 border-r border-slate-200 dark:border-slate-800 w-10 min-w-[40px] max-w-[40px] cursor-pointer transition-colors ${getStickyCellBgClass(kind0)}`}
                      >
                        {idx + 1}
                      </td>
                      <td
                        onClick={() => selectCell(idx, 1, true)}
                        className={`sticky left-[40px] z-10 py-2.5 px-2.5 sm:px-3 border-r border-slate-200 dark:border-slate-800 w-[136px] min-w-[136px] max-w-[136px] sm:w-[190px] sm:min-w-[190px] sm:max-w-[210px] shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)] dark:shadow-[4px_0_8px_-4px_rgba(0,0,0,0.45)] cursor-pointer transition-colors ${getStickyCellBgClass(kind1)}`}
                      >
                        <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {stu.name}
                        </p>
                      </td>

                      {sortedSessions.map((sess, sIdx) => {
                        const st = sess.records?.[stu.id];
                        const colIdx = 2 + sIdx;
                        return (
                          <td
                            key={sess.id}
                            onClick={() => selectCell(idx, colIdx, true)}
                            className={`py-2 px-2 text-center border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colIdx))}`}
                          >
                            {st ? (
                              <span
                                className={`inline-flex items-center justify-center w-8 h-7 rounded-lg border font-mono text-xs font-bold ${STATUS_CONFIG[st].cellClass}`}
                                title={STATUS_CONFIG[st].label}
                              >
                                {st}
                              </span>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">-</span>
                            )}
                          </td>
                        );
                      })}

                      <td
                        onClick={() => selectCell(idx, baseCol, true)}
                        className={`py-2 px-2 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol))}`}
                      >
                        {summary.hadir}
                      </td>
                      <td
                        onClick={() => selectCell(idx, baseCol + 1, true)}
                        className={`py-2 px-2 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 1))}`}
                      >
                        {summary.izin}
                      </td>
                      <td
                        onClick={() => selectCell(idx, baseCol + 2, true)}
                        className={`py-2 px-2 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 2))}`}
                      >
                        {summary.sakit}
                      </td>
                      <td
                        onClick={() => selectCell(idx, baseCol + 3, true)}
                        className={`py-2 px-2 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 3))}`}
                      >
                        {summary.alpa}
                      </td>
                      <td
                        onClick={() => selectCell(idx, baseCol + 4, true)}
                        className={`py-2 px-2 text-center font-mono font-semibold border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 4))}`}
                      >
                        {summary.bolos}
                      </td>
                      <td
                        onClick={() => selectCell(idx, baseCol + 5, true)}
                        className={`py-2 px-2.5 text-center font-mono font-bold border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 5))}`}
                      >
                        {summary.totalMeetings}
                      </td>
                      <td
                        onClick={() => selectCell(idx, baseCol + 6, true)}
                        className={`py-2 px-2.5 text-center font-mono font-bold text-slate-900 dark:text-slate-100 border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 6))}`}
                      >
                        {summary.score !== null ? summary.score.toFixed(1) : '-'}
                      </td>
                      <td
                        onClick={() => selectCell(idx, baseCol + 7, true)}
                        className={`py-2 px-3 text-center cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 7))}`}
                      >
                        <span className={`text-xs font-bold whitespace-nowrap ${LABEL_BADGE_STYLE[summary.label]}`}>
                          {summary.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Input / Edit Kehadiran */}
      {formOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-3 sm:p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[92dvh] flex flex-col shadow-xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold font-display">
                  {editingSession
                    ? `Edit Kehadiran · Pertemuan ${editingSession.meetingNumber}`
                    : 'Input Daftar Hadir Pertemuan'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pilih kelas, mapel muncul otomatis, dan pertemuan mengikuti urutan tanggal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveSession}
              data-popup-scroll="true"
              className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Kelas</label>
                  <SeamlessSelect
                    ariaLabel="Kelas"
                    disabled={Boolean(editingSession)}
                    value={formClassId}
                    onChange={(val) => void handleFormClassChange(val)}
                    placeholder="Belum ada kelas"
                    options={classes.map((c) => ({
                      value: c.id,
                      label: c.name,
                    }))}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Mata Pelajaran (Otomatis sesuai Kelas)
                  </label>
                  <SeamlessSelect
                    ariaLabel="Mata Pelajaran"
                    disabled={Boolean(editingSession) || loadingFormData || formSubjects.length === 0}
                    value={formSubjectId}
                    onChange={(val) => void handleFormSubjectChange(val)}
                    placeholder="Belum ada mapel"
                    options={formSubjects.map((sub) => ({
                      value: sub.id,
                      label: sub.name,
                    }))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Tanggal ({getIndonesianDayName(formDate)})
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => handleFormDateChange(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Pertemuan Ke- (Otomatis)
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={500}
                    value={formMeetingNumber}
                    onChange={(e) => setFormMeetingNumber(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Materi / Topik (Opsional)</label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.topicMax}
                    value={formTopic}
                    onChange={(e) => setFormTopic(e.target.value)}
                    placeholder="Pokok bahasan..."
                    className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Daftar Siswa ({formStudents.length})
                </span>
                <button
                  type="button"
                  onClick={markAllPresent}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl hover:bg-emerald-100 cursor-pointer"
                >
                  <CheckCheck className="w-4 h-4" />
                  Tandai Semua Hadir
                </button>
              </div>

              {loadingFormData ? (
                <div className="h-32 bg-slate-100 dark:bg-slate-800 rounded-xl animate-pulse" />
              ) : formStudents.length === 0 ? (
                <p className="text-xs text-amber-600 py-4 text-center">
                  Kelas yang dipilih belum memiliki daftar siswa.
                </p>
              ) : (
                <div className="space-y-2">
                  {formStudents.map((stu, idx) => {
                    const currentStatus = formRecords[stu.id] || 'H';
                    return (
                      <div
                        key={stu.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {idx + 1}. {stu.name}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {stu.nis || 'Tanpa NIS'}
                          </p>
                        </div>

                        <div className="grid grid-cols-5 gap-1.5 shrink-0">
                          {(Object.keys(STATUS_CONFIG) as AttendanceStatus[]).map((code) => {
                            const active = currentStatus === code;
                            return (
                              <button
                                key={code}
                                type="button"
                                onClick={() =>
                                  setFormRecords((prev) => ({ ...prev, [stu.id]: code }))
                                }
                                className={`min-h-[42px] min-w-[44px] px-2 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                                  active
                                    ? STATUS_CONFIG[code].btnActive
                                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                }`}
                                title={STATUS_CONFIG[code].label}
                              >
                                {code}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="min-h-[44px] px-4 py-2 text-sm rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingSession || !formSubjectId || formStudents.length === 0}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {savingSession ? 'Menyimpan...' : 'Simpan Kehadiran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
