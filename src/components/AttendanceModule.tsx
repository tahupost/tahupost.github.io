import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  CalendarPlus,
  CheckCheck,
  CloudUpload,
  Edit3,
  FileText,
  Info,
  MessageSquareText,
  Save,
  Search,
  Share2,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { ModalOverlay } from './MotionPrimitives';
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
  useAdaptiveNameTier,
  useStickyTableScroll,
  useTableCellInteraction,
  useTableCrosshair,
} from '../hooks/useTableInteractions';
import { SeamlessSelect } from './SeamlessSelect';
import {
  ACADEMIC_TABLE_TOKENS,
  AcademicTableCard,
  AcademicTableViewport,
} from './AcademicTable';
import {
  AttendanceSummaryChartSkeleton,
  InlineLoadingIndicator,
  ListSkeleton,
  TableSkeleton,
} from './SkeletonPrimitives';
import { useDelayedLoading } from '../hooks/useDelayedLoading';
import {
  AttendanceLabel,
  AttendanceSession,
  AttendanceStatus,
  FIELD_LIMITS,
  SchoolClass,
  Student,
  Subject,
  computeAttendanceSummary,
  formatAdaptiveStudentName,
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
  isInitialLoading?: boolean;
  isRefreshing?: boolean;
  onReload: () => Promise<void>;
  onOpenShareModal?: () => void;
  pendingAttendanceSessionIds?: Set<string>;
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
  isInitialLoading = false,
  isRefreshing = false,
  onReload,
  onOpenShareModal,
  pendingAttendanceSessionIds,
}) => {
  const showAttendanceSkeleton = useDelayedLoading(isInitialLoading, 160);
  const { requestDelete } = useDeleteConfirm();
  const tableScrollRef = useRef<HTMLDivElement>(null);
  useStickyTableScroll(
    tableScrollRef,
    `${isInitialLoading}:${students.length > 0}:${sessions.length > 0}`,
  );
  const adaptiveNameTier = useAdaptiveNameTier();
  const { activeCell, selectCell } = useTableCrosshair();
  const [searchQuery, setSearchQuery] = useState('');

  // Modal / Form state for Detail, Input, Edit Info & Edit Kehadiran
  const [detailSessionId, setDetailSessionId] = useState<string | null>(null);
  const detailSession = useMemo(
    () => (detailSessionId ? sessions.find((s) => s.id === detailSessionId) || null : null),
    [sessions, detailSessionId],
  );
  const [detailStatusFilter, setDetailStatusFilter] = useState<'ALL' | AttendanceStatus>('ALL');
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'create' | 'edit_info' | 'edit_attendance'>('create');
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
  const [formNotes, setFormNotes] = useState<Record<string, string>>({});
  const [loadingFormData, setLoadingFormData] = useState(false);
  const [savingSession, setSavingSession] = useState(false);

  // Cell detail popup & inline single-cell edit state
  const [cellDetailOpen, setCellDetailOpen] = useState(false);
  const [cellEditMode, setCellEditMode] = useState(false);
  const [cellDraftStatus, setCellDraftStatus] = useState<AttendanceStatus>('H');
  const [cellDraftNote, setCellDraftNote] = useState('');
  const [savingCellAttendance, setSavingCellAttendance] = useState(false);

  const openAttendanceCellDetail = useCallback(() => {
    setCellEditMode(false);
    setCellDetailOpen(true);
  }, []);

  const { handleCellClick } = useTableCellInteraction(selectCell, openAttendanceCellDetail);

  const closeAttendanceCellPopup = () => {
    if (savingCellAttendance) return;
    setCellDetailOpen(false);
    setCellEditMode(false);
  };

  const openAttendanceDetail = (sess: AttendanceSession) => {
    setDetailStatusFilter('ALL');
    setDetailSessionId(sess.id);
  };

  const activeClassName = useMemo(
    () => classes.find((c) => c.id === selectedClassId)?.name || '',
    [classes, selectedClassId],
  );
  const activeSubjectName = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId)?.name || '',
    [subjects, selectedSubjectId],
  );

  const detailStats = useMemo(() => {
    if (!detailSession) {
      return { H: 0, I: 0, S: 0, A: 0, B: 0, unset: 0, total: 0, rate: 0 };
    }
    const counts = { H: 0, I: 0, S: 0, A: 0, B: 0, unset: 0 };
    students.forEach((st) => {
      const code = detailSession.records?.[st.id];
      if (code && code in counts) {
        counts[code] += 1;
      } else {
        counts.unset += 1;
      }
    });
    const total = students.length;
    const rate = total > 0 ? Math.round((counts.H / total) * 100) : 0;
    return { ...counts, total, rate };
  }, [detailSession, students]);

  const detailFilteredStudents = useMemo(() => {
    if (!detailSession) return [];
    if (detailStatusFilter === 'ALL') return students;
    return students.filter((st) => detailSession.records?.[st.id] === detailStatusFilter);
  }, [detailSession, detailStatusFilter, students]);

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

  const selectedCellContext = useMemo(() => {
    if (!activeCell) return null;
    const student = filteredStudents[activeCell.row] || null;
    if (!student) return null;
    const sessionIndex = activeCell.col - 2;
    const session =
      sessionIndex >= 0 && sessionIndex < sortedSessions.length
        ? sortedSessions[sessionIndex]
        : null;
    const summary = computeAttendanceSummary(student.id, sortedSessions);
    const izinDetails = sortedSessions
      .filter((sess) => sess.records?.[student.id] === 'I')
      .map((sess) => ({
        session: sess,
        note: sess.notes?.[student.id]?.trim() || '',
      }));
    return { student, session, summary, izinDetails };
  }, [activeCell, filteredStudents, sortedSessions]);

  const startSingleCellEdit = (student: Student, session: AttendanceSession) => {
    const currentStatus = session.records?.[student.id] || 'H';
    const currentNote = session.notes?.[student.id] || '';
    setCellDraftStatus(currentStatus);
    setCellDraftNote(currentStatus === 'I' ? currentNote : '');
    setCellEditMode(true);
  };

  const handleSaveSingleCellAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCellContext?.session || !selectedClassId || !selectedSubjectId) return;
    const { student, session } = selectedCellContext;

    const nextRecords: Record<string, AttendanceStatus> = {
      ...(session.records || {}),
      [student.id]: cellDraftStatus,
    };
    const nextNotes: Record<string, string> = {
      ...(session.notes || {}),
    };
    const trimmedNote = cellDraftNote.trim().slice(0, FIELD_LIMITS.attendanceNoteMax);
    if (cellDraftStatus === 'I' && trimmedNote) {
      nextNotes[student.id] = trimmedNote;
    } else {
      delete nextNotes[student.id];
    }

    setSavingCellAttendance(true);
    try {
      await saveAttendanceSession(selectedClassId, selectedSubjectId, {
        id: session.id,
        meetingNumber: session.meetingNumber,
        date: session.date,
        dayName: session.dayName,
        topic: session.topic || '',
        records: nextRecords,
        notes: nextNotes,
      });
      await onReload();
      setCellEditMode(false);
    } finally {
      setSavingCellAttendance(false);
    }
  };

  const [hoveredMeetingId, setHoveredMeetingId] = useState<string | null>(null);

  const attendanceChartSummary = useMemo(() => {
    const counts: Record<AttendanceStatus, number> = { H: 0, I: 0, S: 0, A: 0, B: 0 };
    let totalMarks = 0;

    const sessionTrend = sortedSessions.slice(-14).map((sess) => {
      let h = 0;
      let i = 0;
      let s = 0;
      let a = 0;
      let b = 0;
      students.forEach((stu) => {
        const st = sess.records?.[stu.id];
        if (st === 'H') {
          h += 1;
          counts.H += 1;
          totalMarks += 1;
        } else if (st === 'I') {
          i += 1;
          counts.I += 1;
          totalMarks += 1;
        } else if (st === 'S') {
          s += 1;
          counts.S += 1;
          totalMarks += 1;
        } else if (st === 'A') {
          a += 1;
          counts.A += 1;
          totalMarks += 1;
        } else if (st === 'B') {
          b += 1;
          counts.B += 1;
          totalMarks += 1;
        }
      });
      const recorded = h + i + s + a + b;
      const denom = recorded > 0 ? recorded : Math.max(1, students.length);
      const pct = Math.round((h / denom) * 100);
      return {
        id: sess.id,
        meetingNumber: sess.meetingNumber,
        date: sess.date,
        dayName: sess.dayName,
        hadir: h,
        izin: i,
        sakit: s,
        alpa: a,
        bolos: b,
        total: denom,
        pct,
      };
    });

    // Include earlier sessions beyond slice(-14) in total counts if any
    if (sortedSessions.length > 14) {
      sortedSessions.slice(0, sortedSessions.length - 14).forEach((sess) => {
        students.forEach((stu) => {
          const st = sess.records?.[stu.id];
          if (st && counts[st] !== undefined) {
            counts[st] += 1;
            totalMarks += 1;
          }
        });
      });
    }

    const scoreList = students
      .map((stu) => computeAttendanceSummary(stu.id, sortedSessions).score)
      .filter((v): v is number => v !== null);
    const avgScore =
      scoreList.length > 0
        ? Math.round((scoreList.reduce((acc, v) => acc + v, 0) / scoreList.length) * 10) / 10
        : null;

    const segments: {
      code: AttendanceStatus;
      label: string;
      count: number;
      pct: number;
      color: string;
      dotClass: string;
    }[] = [
      { code: 'H', label: 'Hadir', count: counts.H, pct: totalMarks ? Math.round((counts.H / totalMarks) * 100) : 0, color: '#059669', dotClass: 'bg-emerald-600' },
      { code: 'I', label: 'Izin', count: counts.I, pct: totalMarks ? Math.round((counts.I / totalMarks) * 100) : 0, color: '#0284c7', dotClass: 'bg-sky-600' },
      { code: 'S', label: 'Sakit', count: counts.S, pct: totalMarks ? Math.round((counts.S / totalMarks) * 100) : 0, color: '#f59e0b', dotClass: 'bg-amber-500' },
      { code: 'A', label: 'Alpa', count: counts.A, pct: totalMarks ? Math.round((counts.A / totalMarks) * 100) : 0, color: '#e11d48', dotClass: 'bg-rose-600' },
      { code: 'B', label: 'Bolos', count: counts.B, pct: totalMarks ? Math.round((counts.B / totalMarks) * 100) : 0, color: '#c026d3', dotClass: 'bg-fuchsia-600' },
    ];

    return {
      counts,
      totalMarks,
      avgScore,
      segments,
      sessionTrend,
    };
  }, [students, sortedSessions]);

  const currentSubject = subjects.find((s) => s.id === selectedSubjectId) || null;

  const openNewAttendanceForm = () => {
    setFormMode('create');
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
    setFormNotes({});
    setFormOpen(true);
  };

  const openEditInfoForm = (session: AttendanceSession) => {
    setFormMode('edit_info');
    setEditingSession(session);
    setFormClassId(selectedClassId);
    setFormSubjectId(selectedSubjectId);
    setFormSubjects(subjects);
    setFormStudents(students);
    setFormSessions(sortedSessions);
    setFormDate(session.date);
    setFormMeetingNumber(session.meetingNumber);
    setFormTopic(session.topic || '');
    setFormRecords(session.records ? { ...session.records } : {});
    setFormNotes(session.notes ? { ...session.notes } : {});
    setFormOpen(true);
  };

  const openEditAttendanceForm = (session: AttendanceSession) => {
    setFormMode('edit_attendance');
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
    setFormNotes(session.notes ? { ...session.notes } : {});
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
      setFormNotes({});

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
    setFormNotes({});
  };

  const handleSaveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formClassId || !formSubjectId) return;
    setSavingSession(true);
    try {
      if (formMode === 'edit_info' && editingSession) {
        await saveAttendanceSession(formClassId, formSubjectId, {
          id: editingSession.id,
          meetingNumber: Math.max(1, Number(formMeetingNumber) || 1),
          date: formDate,
          dayName: getIndonesianDayName(formDate),
          topic: formTopic,
          records: editingSession.records || {},
          notes: editingSession.notes || {},
        });
      } else if (formMode === 'edit_attendance' && editingSession) {
        await saveAttendanceSession(formClassId, formSubjectId, {
          id: editingSession.id,
          meetingNumber: editingSession.meetingNumber,
          date: editingSession.date,
          dayName: editingSession.dayName,
          topic: editingSession.topic || '',
          records: formRecords,
          notes: formNotes,
        });
      } else {
        await saveAttendanceSession(formClassId, formSubjectId, {
          id: editingSession?.id,
          meetingNumber: Math.max(1, Number(formMeetingNumber) || 1),
          date: formDate,
          dayName: getIndonesianDayName(formDate),
          topic: formTopic,
          records: formRecords,
          notes: formNotes,
        });
      }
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
        setDetailSessionId((prev) => (prev === sess.id ? null : prev));
        await onReload();
      },
    });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl font-bold font-display tracking-tight text-slate-900 dark:text-slate-100">
              Rekap &amp; Input Daftar Hadir {currentSubject ? `· ${currentSubject.name}` : ''}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>Bobot skor: Hadir (1), Sakit (0.8), Izin (0.7), Alpa (0), Bolos (0)</span>
              {isRefreshing && <InlineLoadingIndicator label="Menyegarkan..." />}
            </p>
          </div>
          <div className="w-full lg:w-auto flex flex-wrap items-center gap-2 shrink-0">
            {onOpenShareModal && currentSubject && (
              <button
                type="button"
                onClick={onOpenShareModal}
                className="flex-auto lg:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-teal-800 dark:text-teal-300 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                title="Bagikan Shortlink Laporan Siswa"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                Bagikan
              </button>
            )}
            <button
              type="button"
              onClick={openNewAttendanceForm}
              className="flex-auto lg:flex-none min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <CalendarPlus className="w-4 h-4 shrink-0" />
              Input Kehadiran Baru
            </button>
          </div>
        </div>
      </div>

      {/* Attendance Matrix & Summary */}
      {isInitialLoading ? (
        showAttendanceSkeleton ? (
          <div className="space-y-5">
            <AttendanceSummaryChartSkeleton />
            <TableSkeleton variant="attendance" rows={7} columns={6} />
          </div>
        ) : (
          <div className="min-h-[360px]" aria-hidden="true" />
        )
      ) : students.length === 0 ? (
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
        <>
          {/* Compact Attendance Summary Chart */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
              {/* Left: Donut Composition + Counts */}
              <div className="lg:col-span-5 flex items-center gap-4">
                <div className="relative w-24 h-24 shrink-0">
                  <svg viewBox="0 0 96 96" className="w-full h-full -rotate-90" aria-label="Grafik komposisi kehadiran">
                    <circle
                      cx="48"
                      cy="48"
                      r="36"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="12"
                      className="text-slate-100 dark:text-slate-800"
                    />
                    {(() => {
                      const circumference = 2 * Math.PI * 36;
                      let offsetAcc = 0;
                      return attendanceChartSummary.segments.map((seg) => {
                        if (seg.count === 0 || attendanceChartSummary.totalMarks === 0) return null;
                        const length = (seg.count / attendanceChartSummary.totalMarks) * circumference;
                        const dashOffset = -offsetAcc;
                        offsetAcc += length;
                        return (
                          <circle
                            key={seg.code}
                            cx="48"
                            cy="48"
                            r="36"
                            fill="none"
                            stroke={seg.color}
                            strokeWidth="12"
                            strokeDasharray={`${length} ${circumference}`}
                            strokeDashoffset={dashOffset}
                          />
                        );
                      });
                    })()}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                    <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 leading-none">
                      {attendanceChartSummary.avgScore !== null
                        ? `${attendanceChartSummary.avgScore.toFixed(0)}%`
                        : '-'}
                    </span>
                    <span className="text-[9px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                      Rata Skor
                    </span>
                  </div>
                </div>

                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold font-display text-slate-800 dark:text-slate-100">
                      <BarChart3 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      Ringkasan Kehadiran
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {sortedSessions.length} pertemuan
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {attendanceChartSummary.segments.map((seg) => (
                      <div
                        key={seg.code}
                        className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 px-1.5 py-1 text-center"
                        title={`${seg.label}: ${seg.count} (${seg.pct}%)`}
                      >
                        <div className="flex items-center justify-center gap-1">
                          <span className={`w-1.5 h-1.5 rounded-full ${seg.dotClass}`} />
                          <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                            {seg.code}
                          </span>
                        </div>
                        <p className="text-xs font-bold font-mono text-slate-900 dark:text-slate-100 leading-tight mt-0.5">
                          {seg.count}
                        </p>
                        <p className="text-[9px] font-mono text-slate-500 leading-tight">
                          {seg.pct}%
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right: Per-Meeting Hadir Percentage Bar Trend */}
              <div className="lg:col-span-7 lg:border-l lg:border-slate-200/80 dark:lg:border-slate-800 lg:pl-4">
                {(() => {
                  const activeTrend =
                    attendanceChartSummary.sessionTrend.find((t) => t.id === hoveredMeetingId) ||
                    attendanceChartSummary.sessionTrend[attendanceChartSummary.sessionTrend.length - 1];
                  return (
                    <>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          Tren Persentase Hadir per Pertemuan
                          {sortedSessions.length > 14 ? ' (14 Terakhir)' : ''}
                        </span>
                        {activeTrend && (
                          <span className="text-[11px] font-mono text-teal-700 dark:text-teal-400 font-semibold truncate">
                            P{activeTrend.meetingNumber} ({formatShortDateId(activeTrend.date)}): {activeTrend.hadir}/{activeTrend.total} Hadir ({activeTrend.pct}%)
                          </span>
                        )}
                      </div>
                      <div className="h-[74px] flex items-end gap-1.5 pt-2 pb-0.5 px-1 rounded-xl bg-slate-50/80 dark:bg-slate-950/70 border border-slate-200/60 dark:border-slate-800/80">
                        {attendanceChartSummary.sessionTrend.map((item) => {
                          const isHovered = hoveredMeetingId === item.id;
                          const barColor =
                            item.pct >= 85
                              ? 'bg-emerald-600 dark:bg-emerald-500'
                              : item.pct >= 65
                                ? 'bg-teal-600 dark:bg-teal-500'
                                : 'bg-amber-500';
                          return (
                            <div
                              key={item.id}
                              onMouseEnter={() => setHoveredMeetingId(item.id)}
                              onMouseLeave={() => setHoveredMeetingId(null)}
                              onClick={() => setHoveredMeetingId(item.id)}
                              className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1 cursor-pointer group"
                              title={`P${item.meetingNumber} · ${item.dayName}, ${formatShortDateId(item.date)} · Hadir ${item.hadir}/${item.total} (${item.pct}%)`}
                            >
                              <div className="w-full max-w-[24px] h-[46px] flex items-end">
                                <div
                                  style={{ height: `${Math.max(8, item.pct)}%` }}
                                  className={`w-full rounded-t-md transition-all ${barColor} ${
                                    isHovered ? 'ring-2 ring-teal-700/40 dark:ring-teal-300/40 brightness-110' : 'opacity-90 group-hover:opacity-100'
                                  }`}
                                />
                              </div>
                              <span className="text-[9px] font-mono font-semibold text-slate-500 dark:text-slate-400 leading-none truncate">
                                P{item.meetingNumber}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          </div>

          <AcademicTableCard>
            {/* Integrated Legend, Search & Count Toolbar */}
            <div className={`${ACADEMIC_TABLE_TOKENS.toolbar} flex flex-col lg:flex-row lg:items-center justify-between gap-3`}>
              <div className="flex flex-nowrap items-center justify-between sm:justify-start gap-1.5 sm:gap-3.5 w-full lg:w-auto text-[11px] sm:text-xs">
                {(Object.keys(STATUS_CONFIG) as AttendanceStatus[]).map((code) => (
                  <div key={code} className="inline-flex items-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap">
                    <span
                      className={`w-[18px] h-[18px] sm:w-6 sm:h-6 rounded-md sm:rounded-lg flex items-center justify-center font-mono font-bold text-[10px] sm:text-[11px] shrink-0 ${STATUS_CONFIG[code].cellClass.replace(/\bborder-\S+/g, '')}`}
                    >
                      {code}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap">
                      {STATUS_CONFIG[code].label}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2.5 w-full lg:w-auto">
                <div className="relative flex-1 lg:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama siswa..."
                    className="w-full h-[38px] pl-9 pr-8 py-1.5 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Hapus pencarian"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                  {filteredStudents.length}/{students.length} siswa
                </span>
              </div>
            </div>

            <AcademicTableViewport ref={tableScrollRef} height="docked">
              <table className={ACADEMIC_TABLE_TOKENS.table}>
                <thead className={ACADEMIC_TABLE_TOKENS.thead}>
                  <tr className={ACADEMIC_TABLE_TOKENS.theadRow}>
                    <th
                      className={`hidden sm:table-cell left-0 ${ACADEMIC_TABLE_TOKENS.thSticky} py-2.5 px-2 text-center ${ACADEMIC_TABLE_TOKENS.stickySep} w-10 min-w-[40px] max-w-[40px] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 0))}`}
                    >
                      No
                    </th>
                    <th
                      className={`left-0 sm:left-[40px] ${ACADEMIC_TABLE_TOKENS.thSticky} py-2.5 px-3 sm:px-3.5 ${ACADEMIC_TABLE_TOKENS.stickySep} w-[132px] min-w-[132px] max-w-[144px] sm:w-[196px] sm:min-w-[196px] sm:max-w-[216px] sticky-col-shadow transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 1))}`}
                    >
                      Nama Siswa
                    </th>

                    {sortedSessions.map((sess, sIdx) => {
                      const colIdx = 2 + sIdx;
                      const isLastSession = sIdx === sortedSessions.length - 1;
                      return (
                        <th
                          key={sess.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => openAttendanceDetail(sess)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openAttendanceDetail(sess);
                            }
                          }}
                          title={
                            pendingAttendanceSessionIds?.has(sess.id)
                              ? `Pertemuan ${sess.meetingNumber} (${sess.dayName}, ${formatShortDateId(sess.date)}) · Tersimpan sementara di perangkat, menunggu sinkronisasi`
                              : `Klik untuk melihat detail Pertemuan ${sess.meetingNumber} (${sess.dayName}, ${formatShortDateId(sess.date)})`
                          }
                          className={`group/th py-2 px-2 min-w-[76px] ${isLastSession ? ACADEMIC_TABLE_TOKENS.groupSep : ''} text-center align-middle cursor-pointer select-none transition-colors hover:bg-teal-50/70 dark:hover:bg-teal-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-500 ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colIdx))}`}
                        >
                          <div className="flex flex-col items-center gap-0.5 leading-tight">
                            <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-slate-800 dark:text-slate-100 group-hover/th:text-teal-700 dark:group-hover/th:text-teal-300 transition-colors leading-none">
                              P{sess.meetingNumber}
                              {pendingAttendanceSessionIds?.has(sess.id) && (
                                <CloudUpload
                                  className="w-3 h-3 text-amber-500 dark:text-amber-400 animate-pulse shrink-0"
                                  aria-label="Menunggu sinkronisasi"
                                />
                              )}
                            </span>
                            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 leading-tight whitespace-nowrap">
                              {sess.dayName}
                            </span>
                            <span className="text-[9.5px] font-mono tabular-nums text-slate-400 dark:text-slate-500 leading-none whitespace-nowrap">
                              {formatShortDateId(sess.date)}
                            </span>
                          </div>
                        </th>
                      );
                    })}

                    <th
                      className={`py-2.5 px-2 text-center text-[11px] font-bold text-emerald-700 dark:text-emerald-400 bg-[#f3fbf7] dark:bg-[#10231c] w-10 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 2 + sortedSessions.length))}`}
                    >
                      H
                    </th>
                    <th
                      className={`py-2.5 px-2 text-center text-[11px] font-bold text-sky-700 dark:text-sky-400 bg-[#f2f8fe] dark:bg-[#10202f] w-10 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 3 + sortedSessions.length))}`}
                    >
                      I
                    </th>
                    <th
                      className={`py-2.5 px-2 text-center text-[11px] font-bold text-amber-700 dark:text-amber-400 bg-[#fefaf0] dark:bg-[#231d12] w-10 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 4 + sortedSessions.length))}`}
                    >
                      S
                    </th>
                    <th
                      className={`py-2.5 px-2 text-center text-[11px] font-bold text-rose-700 dark:text-rose-400 bg-[#fff4f5] dark:bg-[#27151a] w-10 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 5 + sortedSessions.length))}`}
                    >
                      A
                    </th>
                    <th
                      className={`py-2.5 px-2 text-center text-[11px] font-bold text-fuchsia-700 dark:text-fuchsia-400 bg-[#fdf4ff] dark:bg-[#241628] ${ACADEMIC_TABLE_TOKENS.groupSep} w-10 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 6 + sortedSessions.length))}`}
                    >
                      B
                    </th>
                    <th
                      className={`py-2.5 px-2.5 text-center ${ACADEMIC_TABLE_TOKENS.th} whitespace-nowrap transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 7 + sortedSessions.length))}`}
                    >
                      Total
                    </th>
                    <th
                      className={`py-2.5 px-2.5 text-center ${ACADEMIC_TABLE_TOKENS.th} whitespace-nowrap transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 8 + sortedSessions.length))}`}
                    >
                      Skor (%)
                    </th>
                    <th
                      className={`py-2.5 px-3 text-center ${ACADEMIC_TABLE_TOKENS.th} whitespace-nowrap min-w-[112px] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 9 + sortedSessions.length))}`}
                    >
                      Predikat
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={10 + sortedSessions.length}
                        className="px-4 py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400"
                      >
                        Tidak ada nama siswa yang cocok dengan pencarian &ldquo;{searchQuery}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((stu, idx) => {
                      const summary = computeAttendanceSummary(stu.id, sortedSessions);
                      const baseCol = 2 + sortedSessions.length;
                      const kind0 = getCrosshairKind(activeCell, idx, 0);
                      const kind1 = getCrosshairKind(activeCell, idx, 1);

                      return (
                        <tr key={stu.id} className={ACADEMIC_TABLE_TOKENS.row}>
                          <td
                            className={`hidden sm:table-cell sticky left-0 z-10 py-2.5 px-2 text-center font-mono tabular-nums text-xs text-slate-400 dark:text-slate-500 ${ACADEMIC_TABLE_TOKENS.stickySep} w-10 min-w-[40px] max-w-[40px] select-none transition-colors ${getStickyCellBgClass(kind0)}`}
                          >
                            {idx + 1}
                          </td>
                          <td
                            className={`sticky left-0 sm:left-[40px] z-10 py-2.5 px-3 sm:px-3.5 ${ACADEMIC_TABLE_TOKENS.stickySep} w-[132px] min-w-[132px] max-w-[144px] sm:w-[196px] sm:min-w-[196px] sm:max-w-[216px] sticky-col-shadow select-none transition-colors ${getStickyCellBgClass(kind1)}`}
                          >
                            <p
                              title={stu.name}
                              className="font-semibold text-slate-900 dark:text-slate-100 truncate leading-snug"
                            >
                              {formatAdaptiveStudentName(stu.name, adaptiveNameTier)}
                            </p>
                          </td>

                          {sortedSessions.map((sess, sIdx) => {
                            const st = sess.records?.[stu.id];
                            const izinNote = st === 'I' ? sess.notes?.[stu.id]?.trim() : '';
                            const isSessionPending = Boolean(pendingAttendanceSessionIds?.has(sess.id));
                            const colIdx = 2 + sIdx;
                            const isLastSession = sIdx === sortedSessions.length - 1;
                            return (
                              <td
                                key={sess.id}
                                onClick={() => handleCellClick(idx, colIdx)}
                                className={`py-2 px-2 text-center ${isLastSession ? ACADEMIC_TABLE_TOKENS.groupSep : ''} cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colIdx))}`}
                              >
                                {st ? (
                                  <span
                                    className={`relative inline-flex items-center justify-center w-7 h-7 rounded-lg font-mono text-xs font-bold ${STATUS_CONFIG[st].cellClass.replace(/\bborder-\S+/g, '')}`}
                                    title={
                                      [
                                        izinNote
                                          ? `${STATUS_CONFIG[st].label}: ${izinNote}`
                                          : STATUS_CONFIG[st].label,
                                        isSessionPending ? 'Menunggu sinkronisasi server' : '',
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')
                                    }
                                  >
                                    {st}
                                    {izinNote && (
                                      <span
                                        className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-sky-600 dark:bg-sky-400 ring-2 ring-white dark:ring-slate-900"
                                        aria-hidden="true"
                                      />
                                    )}
                                    {isSessionPending && (
                                      <span
                                        className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-white dark:ring-slate-900 animate-pulse"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </span>
                                ) : (
                                  <span className="text-slate-300 dark:text-slate-600">—</span>
                                )}
                              </td>
                            );
                          })}

                          <td
                            onClick={() => handleCellClick(idx, baseCol)}
                            className={`py-2.5 px-2 text-center font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol))}`}
                          >
                            {summary.hadir}
                          </td>
                          <td
                            onClick={() => handleCellClick(idx, baseCol + 1)}
                            className={`py-2.5 px-2 text-center font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 1))}`}
                          >
                            {summary.izin}
                          </td>
                          <td
                            onClick={() => handleCellClick(idx, baseCol + 2)}
                            className={`py-2.5 px-2 text-center font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 2))}`}
                          >
                            {summary.sakit}
                          </td>
                          <td
                            onClick={() => handleCellClick(idx, baseCol + 3)}
                            className={`py-2.5 px-2 text-center font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 3))}`}
                          >
                            {summary.alpa}
                          </td>
                          <td
                            onClick={() => handleCellClick(idx, baseCol + 4)}
                            className={`py-2.5 px-2 text-center font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-200 ${ACADEMIC_TABLE_TOKENS.groupSep} cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 4))}`}
                          >
                            {summary.bolos}
                          </td>
                          <td
                            onClick={() => handleCellClick(idx, baseCol + 5)}
                            className={`py-2.5 px-2.5 text-center font-mono tabular-nums text-xs font-bold text-slate-800 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-800/20 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 5))}`}
                          >
                            {summary.totalMeetings}
                          </td>
                          <td
                            onClick={() => handleCellClick(idx, baseCol + 6)}
                            className={`py-2.5 px-2.5 text-center font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-800/20 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 6))}`}
                          >
                            {summary.score !== null ? summary.score.toFixed(1) : '—'}
                          </td>
                          <td
                            onClick={() => handleCellClick(idx, baseCol + 7)}
                            className={`py-2.5 px-3 text-center cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, baseCol + 7))}`}
                          >
                            <span className={`text-xs font-semibold whitespace-nowrap ${LABEL_BADGE_STYLE[summary.label]}`}>
                              {summary.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </AcademicTableViewport>
          </AcademicTableCard>
        </>
      )}

      {/* Modal Input Kehadiran Baru / Edit Info Pertemuan / Edit Kehadiran Siswa */}
      <AnimatePresence>
        {formOpen && (
          <ModalOverlay
            key={`attendance-form-modal-${formMode}`}
            onBackdropClick={savingSession ? undefined : () => setFormOpen(false)}
            overlayClassName="bg-slate-950/50 p-3 sm:p-4"
            panelClassName={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-h-[90dvh] flex flex-col shadow-xl overflow-hidden ${
              formMode === 'edit_info' ? 'max-w-lg' : 'max-w-2xl'
            }`}
          >
            <div className="shrink-0 p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  {formMode === 'edit_info' ? (
                    <CalendarDays className="w-4 h-4" />
                  ) : formMode === 'edit_attendance' ? (
                    <UserCheck className="w-4 h-4" />
                  ) : (
                    <CalendarPlus className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {formMode === 'edit_info' && editingSession
                      ? `Edit Info · Pertemuan ${editingSession.meetingNumber}`
                      : formMode === 'edit_attendance' && editingSession
                        ? `Edit Kehadiran · Pertemuan ${editingSession.meetingNumber}`
                        : 'Input Daftar Hadir Pertemuan'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {formMode === 'edit_info'
                      ? 'Perbarui tanggal, nomor pertemuan, atau materi/topik pertemuan.'
                      : formMode === 'edit_attendance'
                        ? 'Perbarui status kehadiran siswa (H/I/S/A/B) pada pertemuan ini.'
                        : 'Pilih kelas, mapel muncul otomatis, dan pertemuan mengikuti urutan tanggal.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveSession}
              className="flex flex-col flex-1 min-h-0"
            >
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4"
              >
                {formMode === 'create' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold mb-1">Kelas</label>
                      <SeamlessSelect
                        ariaLabel="Kelas"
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
                        loading={loadingFormData}
                        disabled={loadingFormData || formSubjects.length === 0}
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
                )}

                {formMode === 'edit_info' && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {activeClassName || 'Kelas'}
                    </span>
                    <span>·</span>
                    <span>{activeSubjectName || 'Mata Pelajaran'}</span>
                  </div>
                )}

                {(formMode === 'create' || formMode === 'edit_info') && (
                  <div
                    className={`grid grid-cols-1 gap-3 ${
                      formMode === 'edit_info' ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
                    }`}
                  >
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
                        Pertemuan Ke-{formMode === 'create' ? ' (Otomatis)' : ''}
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
                    <div className={formMode === 'edit_info' ? 'sm:col-span-2' : ''}>
                      <label className="block text-xs font-semibold mb-1">
                        Materi / Topik (Opsional)
                      </label>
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
                )}

                {formMode === 'edit_attendance' && editingSession && (
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Pertemuan {editingSession.meetingNumber} · {editingSession.dayName},{' '}
                        {formatShortDateId(editingSession.date)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {editingSession.topic?.trim()
                          ? `Materi: ${editingSession.topic}`
                          : 'Tidak ada catatan materi.'}
                      </p>
                    </div>
                    <span className="text-[11px] font-medium text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/50 border border-teal-200/80 dark:border-teal-800/70 px-2.5 py-1 rounded-lg shrink-0 self-start sm:self-auto">
                      Mode Edit Kehadiran
                    </span>
                  </div>
                )}

                {(formMode === 'create' || formMode === 'edit_attendance') && (
                  <>
                    <div
                      className={`flex items-center justify-between ${
                        formMode === 'create'
                          ? 'pt-2 border-t border-slate-100 dark:border-slate-800'
                          : ''
                      }`}
                    >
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
                      <ListSkeleton variant="attendanceChecklist" rows={5} />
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
                              className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5"
                            >
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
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

                              {currentStatus === 'I' && (
                                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80">
                                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-700 dark:text-sky-400 mb-1">
                                    <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
                                    <span>Keterangan / Alasan Izin (opsional)</span>
                                  </label>
                                  <input
                                    type="text"
                                    maxLength={FIELD_LIMITS.attendanceNoteMax}
                                    value={formNotes[stu.id] || ''}
                                    onChange={(e) =>
                                      setFormNotes((prev) => ({
                                        ...prev,
                                        [stu.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Contoh: Acara keluarga, lomba sekolah, keperluan mendesak..."
                                    className="w-full px-3 py-2 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/40 dark:bg-sky-950/25 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    savingSession ||
                    !formSubjectId ||
                    (formMode === 'edit_info'
                      ? !formDate || !formMeetingNumber || formMeetingNumber < 1
                      : formStudents.length === 0)
                  }
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {savingSession
                    ? 'Menyimpan...'
                    : formMode === 'edit_info'
                      ? 'Simpan Info'
                      : 'Simpan Kehadiran'}
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Detail Pertemuan Daftar Hadir (Read-Only dengan tombol Edit di footer) */}
      <AnimatePresence>
        {detailSession && (
          <ModalOverlay
            key="attendance-detail-modal"
            onBackdropClick={() => setDetailSessionId(null)}
            panelClassName="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden"
          >
            <div className="shrink-0 p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/80 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                  <CalendarDays className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                    Detail Pertemuan {detailSession.meetingNumber}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {detailSession.dayName}, {formatShortDateId(detailSession.date)}
                    {activeClassName ? ` · ${activeClassName}` : ''}
                    {activeSubjectName ? ` · ${activeSubjectName}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailSessionId(null)}
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0"
                aria-label="Tutup detail pertemuan"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div data-popup-scroll="true" className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
              {/* Topik & Tingkat Kehadiran */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-8 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                    <FileText className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    <span>Materi / Topik Pertemuan</span>
                  </div>
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-100 break-words">
                    {detailSession.topic?.trim() ? detailSession.topic : 'Tidak ada catatan materi.'}
                  </p>
                </div>
                <div className="sm:col-span-4 p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/35 border border-teal-200/80 dark:border-teal-800/70 flex flex-col justify-center">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-300">
                    Tingkat Kehadiran
                  </span>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-2xl font-bold font-display text-teal-800 dark:text-teal-200">
                      {detailStats.rate}%
                    </span>
                    <span className="text-xs text-teal-700/80 dark:text-teal-300/80">
                      ({detailStats.H}/{detailStats.total} siswa)
                    </span>
                  </div>
                </div>
              </div>

              {/* Ringkasan Status & Filter Cepat */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Ringkasan Status Kehadiran
                  </span>
                  {detailStatusFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setDetailStatusFilter('ALL')}
                      className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      Tampilkan Semua ({detailStats.total})
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                  {(['H', 'I', 'S', 'A', 'B'] as AttendanceStatus[]).map((code) => {
                    const active = detailStatusFilter === code;
                    const count = detailStats[code];
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() =>
                          setDetailStatusFilter((prev) => (prev === code ? 'ALL' : code))
                        }
                        className={`p-2 sm:p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                          active
                            ? `${STATUS_CONFIG[code].btnActive} shadow-sm ring-2 ring-offset-1 ring-teal-500/40 dark:ring-offset-slate-900`
                            : `${STATUS_CONFIG[code].cellClass} hover:brightness-95 dark:hover:brightness-110`
                        }`}
                        title={`Filter status ${STATUS_CONFIG[code].label}`}
                      >
                        <div className="text-base sm:text-lg font-bold font-mono leading-tight">
                          {count}
                        </div>
                        <div className="text-[10px] sm:text-[11px] font-semibold leading-tight mt-0.5 truncate">
                          {STATUS_CONFIG[code].label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Daftar Siswa Read-Only */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Daftar Kehadiran Siswa
                    {detailStatusFilter !== 'ALL'
                      ? ` · Status ${STATUS_CONFIG[detailStatusFilter].label}`
                      : ''}
                  </span>
                  <span>{detailFilteredStudents.length} siswa</span>
                </div>

                {detailFilteredStudents.length === 0 ? (
                  <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                    Tidak ada siswa dengan status{' '}
                    {detailStatusFilter === 'ALL'
                      ? 'kehadiran ini'
                      : STATUS_CONFIG[detailStatusFilter].label}
                    .
                  </div>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                    {detailFilteredStudents.map((student) => {
                      const originalIndex = students.findIndex((s) => s.id === student.id);
                      const status = detailSession.records?.[student.id];
                      const izinReason =
                        status === 'I' ? detailSession.notes?.[student.id]?.trim() : '';
                      return (
                        <div
                          key={student.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white dark:bg-slate-900/70"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {originalIndex + 1}. {student.name}
                            </p>
                            {student.nis && (
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                NIS: {student.nis}
                              </p>
                            )}
                            {izinReason && (
                              <p className="mt-1 inline-flex items-start gap-1 text-xs text-sky-700 dark:text-sky-300 break-words">
                                <MessageSquareText className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>Alasan izin: {izinReason}</span>
                              </p>
                            )}
                          </div>
                          {status ? (
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold shrink-0 ${STATUS_CONFIG[status].cellClass}`}
                            >
                              <span className="font-mono font-bold">{status}</span>
                              <span>· {STATUS_CONFIG[status].label}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-400 shrink-0">
                              Belum diisi
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Footer 1 Baris: Hapus (kiri) · Edit Info & Edit Kehadiran terpisah (kanan) */}
            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  void handleDeleteSession(detailSession);
                }}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-800/70 rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Hapus</span>
              </button>

              <div className="flex flex-nowrap items-center justify-end gap-1.5 sm:gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setDetailSessionId(null)}
                  className="hidden sm:inline-flex min-h-[40px] items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    openEditInfoForm(detailSession);
                  }}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-teal-800 dark:text-teal-300 border border-teal-300 dark:border-teal-800 text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Edit3 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span>Edit Info</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    openEditAttendanceForm(detailSession);
                  }}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 text-white text-xs sm:text-sm font-semibold rounded-xl shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <UserCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span>Edit Kehadiran</span>
                </button>
              </div>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Detail & Edit 1 Sel Kehadiran */}
      <AnimatePresence>
        {cellDetailOpen && selectedCellContext && (() => {
          const { student, session, summary, izinDetails } = selectedCellContext;
          const recordedStatus = session ? session.records?.[student.id] : undefined;
          const recordedIzinNote = session ? session.notes?.[student.id]?.trim() || '' : '';

          return (
            <ModalOverlay
              key="attendance-cell-detail-modal"
              onBackdropClick={savingCellAttendance ? undefined : closeAttendanceCellPopup}
              panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
            >
              <form
                onSubmit={(e) => {
                  if (cellEditMode && session) {
                    void handleSaveSingleCellAttendance(e);
                  } else {
                    e.preventDefault();
                  }
                }}
                className="flex flex-col min-h-0 max-h-[90dvh]"
              >
                <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
                      {cellEditMode ? (
                        <Edit3 className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      ) : (
                        <Info className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                        {cellEditMode ? 'Edit Kehadiran Siswa' : 'Informasi Sel Kehadiran'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {activeSubjectName || 'Daftar Hadir'}
                        {activeClassName ? ` · ${activeClassName}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={savingCellAttendance}
                    onClick={closeAttendanceCellPopup}
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer shrink-0"
                    aria-label="Tutup informasi sel kehadiran"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div
                  data-popup-scroll="true"
                  className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-3"
                >
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-3.5 space-y-2.5 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-slate-500 dark:text-slate-400">Siswa</span>
                      <div className="text-right min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {student.name}
                        </p>
                        {student.nis?.trim() && (
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            NIS: {student.nis}
                          </p>
                        )}
                      </div>
                    </div>

                    {session ? (
                      <>
                        <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 flex items-start justify-between gap-3">
                          <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                            Pertemuan
                          </span>
                          <div className="text-right min-w-0">
                            <p className="font-semibold text-teal-700 dark:text-teal-400">
                              Pertemuan {session.meetingNumber}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {session.dayName}, {formatShortDateId(session.date)}
                            </p>
                          </div>
                        </div>

                        {session.topic?.trim() && (
                          <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 flex items-start justify-between gap-3">
                            <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                              Materi
                            </span>
                            <p className="text-xs font-medium text-slate-700 dark:text-slate-200 text-right break-words">
                              {session.topic}
                            </p>
                          </div>
                        )}

                        {!cellEditMode && (
                          <>
                            <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 flex items-center justify-between gap-3">
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                Status Kehadiran
                              </span>
                              {recordedStatus ? (
                                <span
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold ${STATUS_CONFIG[recordedStatus].cellClass}`}
                                >
                                  <span className="font-mono font-bold">{recordedStatus}</span>
                                  <span>· {STATUS_CONFIG[recordedStatus].label}</span>
                                </span>
                              ) : (
                                <span className="text-xs font-medium text-slate-400">
                                  Belum diisi
                                </span>
                              )}
                            </div>

                            {(recordedStatus === 'I' || recordedIzinNote) && (
                              <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 space-y-1">
                                <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-400">
                                  <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
                                  <span>Keterangan Izin</span>
                                </div>
                                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed break-words">
                                  {recordedIzinNote || 'Belum ada keterangan alasan izin yang dicatat.'}
                                </p>
                              </div>
                            )}
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 flex items-center justify-between gap-3">
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            Predikat &amp; Skor
                          </span>
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-xs font-semibold ${LABEL_BADGE_STYLE[summary.label]}`}
                            >
                              {summary.label}
                            </span>
                            <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                              {summary.score !== null ? summary.score.toFixed(1) : '—'}
                            </span>
                          </div>
                        </div>

                        <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 grid grid-cols-5 gap-1.5 text-center">
                          {(
                            [
                              ['H', summary.hadir],
                              ['I', summary.izin],
                              ['S', summary.sakit],
                              ['A', summary.alpa],
                              ['B', summary.bolos],
                            ] as [AttendanceStatus, number][]
                          ).map(([code, count]) => (
                            <div
                              key={code}
                              className={`py-1.5 px-1 rounded-lg border ${STATUS_CONFIG[code].cellClass}`}
                            >
                              <div className="font-mono text-sm font-bold leading-tight">
                                {count}
                              </div>
                              <div className="text-[10px] font-semibold leading-tight mt-0.5">
                                {STATUS_CONFIG[code].label}
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>

                  {!session && izinDetails.length > 0 && (
                    <div className="rounded-xl border border-sky-200/80 dark:border-sky-800/70 bg-sky-50/50 dark:bg-sky-950/25 p-3.5 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-800 dark:text-sky-300">
                        <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
                        <span>Riwayat Keterangan Izin ({izinDetails.length})</span>
                      </div>
                      <div className="space-y-1.5">
                        {izinDetails.map(({ session: izSess, note }) => (
                          <div
                            key={izSess.id}
                            className="rounded-lg bg-white/80 dark:bg-slate-900/70 border border-sky-100 dark:border-sky-900/60 px-3 py-2 text-xs"
                          >
                            <div className="font-semibold text-slate-800 dark:text-slate-100">
                              Pertemuan {izSess.meetingNumber} · {formatShortDateId(izSess.date)}
                            </div>
                            <p className="text-slate-600 dark:text-slate-300 mt-0.5 break-words">
                              {note || 'Tidak ada keterangan izin tercatat.'}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {cellEditMode && session && (
                    <div className="rounded-xl border border-teal-200/80 dark:border-teal-800/70 bg-teal-50/40 dark:bg-teal-950/25 p-3.5 space-y-3">
                      <div>
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                          Pilih Status Kehadiran
                        </span>
                        <div className="grid grid-cols-5 gap-1.5">
                          {(Object.keys(STATUS_CONFIG) as AttendanceStatus[]).map((code) => {
                            const active = cellDraftStatus === code;
                            return (
                              <button
                                key={code}
                                type="button"
                                onClick={() => setCellDraftStatus(code)}
                                className={`min-h-[42px] px-1.5 py-1.5 rounded-xl border text-center transition-all cursor-pointer ${
                                  active
                                    ? STATUS_CONFIG[code].btnActive
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                }`}
                                title={STATUS_CONFIG[code].label}
                              >
                                <div className="font-mono text-xs font-bold leading-tight">
                                  {code}
                                </div>
                                <div className="text-[10px] font-medium leading-tight mt-0.5 truncate">
                                  {STATUS_CONFIG[code].label}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {cellDraftStatus === 'I' && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor="single-cell-izin-note"
                              className="flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-400"
                            >
                              <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
                              <span>Keterangan / Alasan Izin</span>
                            </label>
                            {cellDraftNote && (
                              <button
                                type="button"
                                onClick={() => setCellDraftNote('')}
                                className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                              >
                                Hapus
                              </button>
                            )}
                          </div>
                          <input
                            id="single-cell-izin-note"
                            type="text"
                            autoFocus
                            maxLength={FIELD_LIMITS.attendanceNoteMax}
                            value={cellDraftNote}
                            onChange={(e) => setCellDraftNote(e.target.value)}
                            placeholder="Contoh: Acara keluarga, lomba sekolah, keperluan mendesak..."
                            className="w-full px-3 py-2.5 rounded-xl border border-sky-200 dark:border-sky-800/80 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/35 focus:border-sky-500"
                          />
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 text-right font-mono">
                            {cellDraftNote.length}/{FIELD_LIMITS.attendanceNoteMax}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                  {cellEditMode && session ? (
                    <>
                      <button
                        key="att-cell-cancel"
                        type="button"
                        disabled={savingCellAttendance}
                        onClick={() => setCellEditMode(false)}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Batal
                      </button>
                      <button
                        key="att-cell-save"
                        type="submit"
                        disabled={savingCellAttendance}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Save className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        <span>{savingCellAttendance ? 'Menyimpan...' : 'Simpan'}</span>
                      </button>
                    </>
                  ) : session ? (
                    <>
                      <button
                        key="att-cell-close"
                        type="button"
                        onClick={closeAttendanceCellPopup}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Tutup
                      </button>
                      <button
                        key="att-cell-edit"
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          startSingleCellEdit(student, session);
                        }}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Edit3 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        <span>Edit Kehadiran</span>
                      </button>
                    </>
                  ) : (
                    <button
                      key="att-summary-close"
                      type="button"
                      onClick={closeAttendanceCellPopup}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Tutup
                    </button>
                  )}
                </div>
              </form>
            </ModalOverlay>
          );
        })()}
      </AnimatePresence>
    </div>
  );
};
