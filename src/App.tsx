import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarCheck2,
  ClipboardList,
  Database,
  FileSpreadsheet,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogOut,
  Maximize2,
  Menu,
  Minimize2,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  ShieldCheck,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import { AdminAccountsPanel } from './components/AdminAccountsPanel';
import { AdminMasterDataPanel } from './components/AdminMasterDataPanel';
import { AttendanceModule } from './components/AttendanceModule';
import { ClassSubjectManager } from './components/ClassSubjectManager';
import { CombinedRecapModule } from './components/CombinedRecapModule';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExcelMapperModule } from './components/ExcelMapperModule';
import { GradesModule } from './components/GradesModule';
import { LoginView } from './components/LoginView';
import { SeamlessSelect } from './components/SeamlessSelect';
import { AdminViewMode, AuthProvider, useAuth } from './context/AuthContext';
import { DeleteConfirmProvider } from './context/DeleteConfirmContext';
import {
  findAutoMatchedStudentId,
  getUserLastContext,
  listActivities,
  listAttendanceSessions,
  listChapters,
  listClasses,
  listMasterClasses,
  listMasterMajors,
  listMasterMergeRules,
  listMasterStudents,
  listMasterSubjects,
  listStudentGrades,
  listStudents,
  listSubjects,
  saveUserLastContext,
} from './services/academicService';
import {
  AttendanceSession,
  Chapter,
  CombinedWeights,
  LearningActivity,
  MasterClass,
  MasterMajor,
  MasterStudent,
  MasterStudentMergeRule,
  MasterSubject,
  SchoolClass,
  Student,
  Subject,
  computeAttendanceSummary,
  computeAverage,
  formatAcademicYearWithSemester,
  isGeneralMajorClass,
  isGradeXClass,
  isVocationalB5Subject,
} from './types/academic';

type NavTab =
  | 'overview'
  | 'master'
  | 'classes'
  | 'grades'
  | 'attendance'
  | 'combined'
  | 'excel'
  | 'accounts';

interface LocalLastContext {
  classId: string;
  subjectId: string;
  subjectByClass: Record<string, string>;
  clientUpdatedAt: number;
}

function AcademicWorkspace() {
  const {
    authReady,
    authStatus,
    firebaseUser,
    staffProfile,
    isAdmin,
    isActualAdmin,
    adminViewMode,
    setAdminViewMode,
    logout,
    refreshProfile,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('siakad_theme') === 'dark';
    } catch {
      return false;
    }
  });

  // Academic Data State
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [legacyStudents, setLegacyStudents] = useState<Student[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [activities, setActivities] = useState<LearningActivity[]>([]);
  const [grades, setGrades] = useState<Record<string, Record<string, number | null>>>({});
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  // Admin Master Data Catalogs
  const [masterMajors, setMasterMajors] = useState<MasterMajor[]>([]);
  const [masterSubjects, setMasterSubjects] = useState<MasterSubject[]>([]);
  const [masterClasses, setMasterClasses] = useState<MasterClass[]>([]);
  const [masterStudents, setMasterStudents] = useState<MasterStudent[]>([]);
  const [masterMergeRules, setMasterMergeRules] = useState<MasterStudentMergeRule[]>([]);
  const [masterInitialTab, setMasterInitialTab] = useState<
    'classes' | 'subjects' | 'students' | 'merge'
  >('classes');
  const [openRecoverySignal, setOpenRecoverySignal] = useState(0);

  const [weights, setWeights] = useState<CombinedWeights>({
    attendance: 10,
    daily: 40,
    midSemester: 25,
    semester: 25,
  });

  // Per-user last opened/managed class & subject memory (instant localStorage + Firestore cloud sync)
  const lastContextStorageKey = useMemo(() => {
    const userKey = firebaseUser?.uid || staffProfile?.email || 'default';
    const modeSuffix = isActualAdmin ? `_${adminViewMode}` : '';
    return `siakad_last_context_${userKey}${modeSuffix}`;
  }, [firebaseUser?.uid, staffProfile?.email, isActualAdmin, adminViewMode]);

  const lastContextRef = useRef<LocalLastContext>({
    classId: '',
    subjectId: '',
    subjectByClass: {},
    clientUpdatedAt: 0,
  });
  const selectedClassIdRef = useRef<string>('');
  const activeClassLoadRef = useRef<string>('');

  const readLastContext = useCallback((): LocalLastContext => {
    try {
      const raw = localStorage.getItem(lastContextStorageKey);
      if (!raw) return { classId: '', subjectId: '', subjectByClass: {}, clientUpdatedAt: 0 };
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') {
        return { classId: '', subjectId: '', subjectByClass: {}, clientUpdatedAt: 0 };
      }
      return {
        classId: typeof parsed.classId === 'string' ? parsed.classId : '',
        subjectId: typeof parsed.subjectId === 'string' ? parsed.subjectId : '',
        subjectByClass:
          parsed.subjectByClass && typeof parsed.subjectByClass === 'object'
            ? parsed.subjectByClass
            : {},
        clientUpdatedAt:
          typeof parsed.clientUpdatedAt === 'number' ? parsed.clientUpdatedAt : 0,
      };
    } catch {
      return { classId: '', subjectId: '', subjectByClass: {}, clientUpdatedAt: 0 };
    }
  }, [lastContextStorageKey]);

  const persistLastContext = useCallback(
    (next: LocalLastContext, syncRemote = true) => {
      lastContextRef.current = next;
      try {
        localStorage.setItem(lastContextStorageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      if (syncRemote && firebaseUser?.uid && next.classId && !(isActualAdmin && adminViewMode === 'guru')) {
        void saveUserLastContext(firebaseUser.uid, {
          lastClassId: next.classId,
          lastSubjectId: next.subjectId,
          subjectByClass: next.subjectByClass,
          clientUpdatedAt: next.clientUpdatedAt,
        });
      }
    },
    [lastContextStorageKey, firebaseUser?.uid, isActualAdmin, adminViewMode],
  );

  const handleSelectClass = useCallback(
    (nextClassId: string) => {
      const prevCtx = lastContextRef.current;
      const mappedSubjectId = nextClassId ? prevCtx.subjectByClass[nextClassId] || '' : '';
      selectedClassIdRef.current = nextClassId;
      setSelectedClassId(nextClassId);
      setSelectedSubjectId('');
      if (nextClassId) {
        persistLastContext({
          classId: nextClassId,
          subjectId: mappedSubjectId,
          subjectByClass: { ...prevCtx.subjectByClass },
          clientUpdatedAt: Date.now(),
        });
      }
    },
    [persistLastContext],
  );

  const handleSelectSubject = useCallback(
    (nextSubjectId: string) => {
      const clsId = selectedClassIdRef.current;
      setSelectedSubjectId(nextSubjectId);
      if (clsId) {
        const prevCtx = lastContextRef.current;
        const subjectByClass = { ...prevCtx.subjectByClass };
        if (nextSubjectId) {
          subjectByClass[clsId] = nextSubjectId;
        }
        persistLastContext({
          classId: clsId,
          subjectId: nextSubjectId,
          subjectByClass,
          clientUpdatedAt: Date.now(),
        });
      }
    },
    [persistLastContext],
  );

  const handleSelectClassAndSubject = useCallback(
    (nextClassId: string, nextSubjectId: string) => {
      selectedClassIdRef.current = nextClassId;
      setSelectedClassId(nextClassId);
      setSelectedSubjectId(nextSubjectId);
      if (nextClassId) {
        const prevCtx = lastContextRef.current;
        const subjectByClass = { ...prevCtx.subjectByClass };
        if (nextSubjectId) {
          subjectByClass[nextClassId] = nextSubjectId;
        }
        persistLastContext({
          classId: nextClassId,
          subjectId: nextSubjectId,
          subjectByClass,
          clientUpdatedAt: Date.now(),
        });
      }
    },
    [persistLastContext],
  );

  const handleSwitchAdminViewMode = useCallback(
    (mode: AdminViewMode) => {
      if (!isActualAdmin || mode === adminViewMode) return;
      selectedClassIdRef.current = '';
      activeClassLoadRef.current = '';
      setSelectedClassId('');
      setSelectedSubjectId('');
      setClasses([]);
      setSubjects([]);
      setLegacyStudents([]);
      setChapters([]);
      setActivities([]);
      setGrades({});
      setSessions([]);
      if (mode === 'guru' && (activeTab === 'master' || activeTab === 'accounts')) {
        setActiveTab('overview');
      }
      setAdminViewMode(mode);
    },
    [isActualAdmin, adminViewMode, activeTab, setAdminViewMode],
  );

  useEffect(() => {
    if (!isAdmin && (activeTab === 'master' || activeTab === 'accounts')) {
      setActiveTab('overview');
    }
  }, [isAdmin, activeTab]);

  // Theme sync
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('siakad_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  // Fullscreen listener
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fallback immersive mode toggle if browser/iframe blocks native Fullscreen API
      setIsFullscreen((prev) => !prev);
    }
  };

  // Load Admin Master Data catalogs & Student Merge Rules
  const loadMasterData = useCallback(async () => {
    if (authStatus !== 'authorized') return;
    try {
      const [majors, mSubs, mClasses, mStudents, mMergeRules] = await Promise.all([
        listMasterMajors(isAdmin),
        listMasterSubjects(isAdmin),
        listMasterClasses(isAdmin),
        listMasterStudents(isAdmin),
        listMasterMergeRules(isAdmin),
      ]);
      setMasterMajors(majors);
      setMasterSubjects(mSubs);
      setMasterClasses(mClasses);
      setMasterStudents(mStudents);
      setMasterMergeRules(mMergeRules);
    } catch {
      // Master catalogs may be empty initially
    }
  }, [authStatus, isAdmin]);

  useEffect(() => {
    void loadMasterData();
  }, [loadMasterData]);

  // Load classes when authorized & deterministically restore last interacted class (localStorage + Firestore)
  const loadClasses = useCallback(async () => {
    if (authStatus !== 'authorized') return;
    setLoadingData(true);
    try {
      const isTestingGuruMode = isActualAdmin && adminViewMode === 'guru';
      const [list, remotePref] = await Promise.all([
        listClasses(staffProfile, isAdmin),
        firebaseUser?.uid && !isTestingGuruMode
          ? getUserLastContext(firebaseUser.uid)
          : Promise.resolve(null),
      ]);

      const localPref = readLastContext();
      const useRemotePrimary =
        Boolean(remotePref?.lastClassId) &&
        ((remotePref?.clientUpdatedAt || 0) >= localPref.clientUpdatedAt || !localPref.classId);

      const mergedSubjectByClass: Record<string, string> = useRemotePrimary
        ? { ...localPref.subjectByClass, ...(remotePref?.subjectByClass || {}) }
        : { ...(remotePref?.subjectByClass || {}), ...localPref.subjectByClass };

      const mergedContext: LocalLastContext = {
        classId: useRemotePrimary ? remotePref?.lastClassId || '' : localPref.classId,
        subjectId: useRemotePrimary ? remotePref?.lastSubjectId || '' : localPref.subjectId,
        subjectByClass: mergedSubjectByClass,
        clientUpdatedAt: Math.max(localPref.clientUpdatedAt, remotePref?.clientUpdatedAt || 0),
      };

      lastContextRef.current = mergedContext;
      try {
        localStorage.setItem(lastContextStorageKey, JSON.stringify(mergedContext));
      } catch {
        // ignore
      }

      setClasses(list);
      const current = selectedClassIdRef.current;
      let resolvedClassId = '';
      if (current && list.some((c) => c.id === current)) {
        resolvedClassId = current;
      } else if (mergedContext.classId && list.some((c) => c.id === mergedContext.classId)) {
        resolvedClassId = mergedContext.classId;
      } else if (localPref.classId && list.some((c) => c.id === localPref.classId)) {
        resolvedClassId = localPref.classId;
      } else {
        resolvedClassId = list[0]?.id || '';
      }

      selectedClassIdRef.current = resolvedClassId;
      setSelectedClassId(resolvedClassId);
    } finally {
      setLoadingData(false);
    }
  }, [authStatus, staffProfile, isAdmin, isActualAdmin, adminViewMode, firebaseUser?.uid, readLastContext, lastContextStorageKey]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  // Load subjects & legacy students when selectedClassId changes & deterministically restore last subject
  const loadClassChildren = useCallback(async () => {
    const targetClassId = selectedClassId;
    activeClassLoadRef.current = targetClassId;

    if (authStatus !== 'authorized' || !targetClassId) {
      setSubjects([]);
      setLegacyStudents([]);
      setSelectedSubjectId('');
      return;
    }
    setLoadingData(true);
    try {
      const [subList, stuList] = await Promise.all([
        listSubjects(targetClassId, isAdmin),
        listStudents(targetClassId),
      ]);
      if (activeClassLoadRef.current !== targetClassId) return;

      setSubjects(subList);
      setLegacyStudents(stuList);

      const saved = lastContextRef.current;
      const preferred =
        saved.subjectByClass[targetClassId] ||
        (saved.classId === targetClassId ? saved.subjectId : '');

      let resolvedSubjectId = '';
      setSelectedSubjectId((prev) => {
        if (prev && subList.some((s) => s.id === prev)) {
          resolvedSubjectId = prev;
          return prev;
        }
        if (preferred && subList.some((s) => s.id === preferred)) {
          resolvedSubjectId = preferred;
          return preferred;
        }
        resolvedSubjectId = subList[0]?.id || '';
        return resolvedSubjectId;
      });

      if (resolvedSubjectId && saved.subjectByClass[targetClassId] !== resolvedSubjectId) {
        persistLastContext({
          classId: targetClassId,
          subjectId: resolvedSubjectId,
          subjectByClass: {
            ...saved.subjectByClass,
            [targetClassId]: resolvedSubjectId,
          },
          clientUpdatedAt: Date.now(),
        });
      }
    } finally {
      if (activeClassLoadRef.current === targetClassId) {
        setLoadingData(false);
      }
    }
  }, [authStatus, selectedClassId, isAdmin, persistLastContext]);

  useEffect(() => {
    void loadClassChildren();
  }, [loadClassChildren]);

  // Load subject data (chapters, activities, grades, attendanceSessions)
  const loadSubjectData = useCallback(async () => {
    if (authStatus !== 'authorized' || !selectedClassId || !selectedSubjectId) {
      setChapters([]);
      setActivities([]);
      setGrades({});
      setSessions([]);
      return;
    }
    setLoadingData(true);
    try {
      const [chList, actList, gradeMap, sessList] = await Promise.all([
        listChapters(selectedClassId, selectedSubjectId),
        listActivities(selectedClassId, selectedSubjectId),
        listStudentGrades(selectedClassId, selectedSubjectId),
        listAttendanceSessions(selectedClassId, selectedSubjectId),
      ]);
      setChapters(chList);
      setActivities(actList);
      setGrades(gradeMap);
      setSessions(sessList);
    } finally {
      setLoadingData(false);
    }
  }, [authStatus, selectedClassId, selectedSubjectId]);

  useEffect(() => {
    void loadSubjectData();
  }, [loadSubjectData]);

  const selectedClass = classes.find((c) => c.id === selectedClassId) || null;
  const selectedSubject = subjects.find((s) => s.id === selectedSubjectId) || null;
  const canCreateClass = authStatus === 'authorized';

  // Resolve effective student roster:
  // 1. Check Admin Student Merge Rules (matching Kelas + Mapel) first.
  // 2. Otherwise fall back to Grade X auto-combine (non-B5) / B5 per major, or regular master class students.
  // 3. Legacy classes without masterClassId continue using their own subcollection students.
  const { students, studentRosterInfo } = useMemo(() => {
    if (!selectedClass) {
      return {
        students: [] as Student[],
        studentRosterInfo: { source: 'legacy' as const, label: '' },
      };
    }

    const activeMasterStudents = masterStudents.filter((s) => s.active !== false);

    if (!selectedClass.masterClassId) {
      return {
        students: legacyStudents,
        studentRosterInfo: { source: 'legacy' as const, label: 'Daftar siswa lokal kelas' },
      };
    }

    const isGradeX = isGradeXClass(selectedClass);
    const isB5 = isVocationalB5Subject(selectedSubject);
    const selectedMasterClass =
      masterClasses.find((mc) => mc.id === selectedClass.masterClassId) || null;
    const isGeneralMajor = isGeneralMajorClass(selectedMasterClass || selectedClass);
    const subjectMergedClassIds = (selectedSubject?.mergedMasterClassIds || []).filter(Boolean);

    const activeMergeRules = masterMergeRules.filter((r) => r.active !== false);
    const matchedMergeRule = selectedSubject
      ? activeMergeRules.find((r) => {
          const subjectMatch = selectedSubject.masterSubjectId
            ? r.masterSubjectId === selectedSubject.masterSubjectId
            : r.masterSubjectName.trim().toLowerCase() === selectedSubject.name.trim().toLowerCase();
          if (!subjectMatch) return false;
          if (r.targetMasterClassId === selectedClass.masterClassId) return true;
          if (
            r.applyToSourceClasses &&
            r.sourceMasterClassIds.includes(selectedClass.masterClassId || '')
          ) {
            return true;
          }
          return false;
        })
      : undefined;

    let matched: MasterStudent[] = [];
    let label = `Tersinkronisasi otomatis dari Data Induk (${selectedClass.name})`;
    let shouldSortAlphabetically = false;

    if (subjectMergedClassIds.length > 0) {
      matched = activeMasterStudents.filter((ms) =>
        subjectMergedClassIds.includes(ms.masterClassId),
      );
      const sourceNames = subjectMergedClassIds
        .map((id) => masterClasses.find((mc) => mc.id === id)?.name)
        .filter(Boolean)
        .join(', ');
      label = `Merger Jurusan (${sourceNames || `${subjectMergedClassIds.length} kelas`}) · ${selectedSubject?.name || ''}`;
      shouldSortAlphabetically = true;
    } else if (matchedMergeRule) {
      matched = activeMasterStudents.filter((ms) => {
        if (!matchedMergeRule.sourceMasterClassIds.includes(ms.masterClassId)) return false;
        if (matchedMergeRule.sourceMajorIds && matchedMergeRule.sourceMajorIds.length > 0) {
          return matchedMergeRule.sourceMajorIds.includes(ms.majorId);
        }
        return true;
      });
      const sourceNames = matchedMergeRule.sourceMasterClassIds
        .map((id) => masterClasses.find((mc) => mc.id === id)?.name)
        .filter(Boolean)
        .join(', ');
      label = `Gabungan Siswa (Aturan Admin) · ${sourceNames || `${matchedMergeRule.sourceMasterClassIds.length} kelas`}`;
      shouldSortAlphabetically = true;
    } else if (isGeneralMajor) {
      const targetGrade =
        selectedMasterClass?.gradeLevel ||
        selectedClass.gradeLevel ||
        (isGradeX ? 'X' : 'Lainnya');
      if (targetGrade !== 'Lainnya') {
        matched = activeMasterStudents.filter((ms) => ms.gradeLevel === targetGrade);
        label = `Kelas ${targetGrade} (Jurusan Umum) · Gabungan otomatis semua jurusan`;
        shouldSortAlphabetically = true;
      } else {
        matched = activeMasterStudents.filter(
          (ms) => ms.masterClassId === selectedClass.masterClassId,
        );
      }
    } else if (isGradeX) {
      if (isB5) {
        const targetMajorId = selectedSubject?.majorId || selectedClass.majorId || '';
        const targetMajorName = selectedSubject?.majorName || selectedClass.majorName || '';
        if (targetMajorId) {
          matched = activeMasterStudents.filter(
            (ms) =>
              ms.gradeLevel === 'X' &&
              (ms.majorId === targetMajorId ||
                (selectedClass.masterClassId && ms.masterClassId === selectedClass.masterClassId)),
          );
          label = `Kelas X · Mapel Pilihan Kejuruan (B5) · Jurusan ${targetMajorName || 'Terpilih'}`;
        } else {
          matched = activeMasterStudents.filter(
            (ms) => ms.masterClassId === selectedClass.masterClassId,
          );
          label = `Kelas X · Mapel Pilihan Kejuruan (B5) · ${selectedClass.name}`;
        }
      } else {
        matched = activeMasterStudents.filter((ms) => ms.gradeLevel === 'X');
        label = 'Kelas X Gabungan (Semua Jurusan) · Otomatis untuk mapel non-B5';
        shouldSortAlphabetically = true;
      }
    } else {
      matched = activeMasterStudents.filter(
        (ms) => ms.masterClassId === selectedClass.masterClassId,
      );
      if (selectedClass.majorName) {
        label = `Tersinkronisasi dari Data Induk · ${selectedClass.name} (${selectedClass.majorName})`;
      }
    }

    const sorted = [...matched].sort((a, b) =>
      shouldSortAlphabetically
        ? a.name.localeCompare(b.name, 'id') || a.nis.localeCompare(b.nis, 'id')
        : a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'id'),
    );

    const mapped: Student[] = sorted.map((ms, idx) => ({
      id: ms.id,
      classId: selectedClass.id,
      nis: ms.nis,
      name: ms.name,
      gender: ms.gender,
      orderIndex: idx + 1,
      className: masterClasses.find((mc) => mc.id === ms.masterClassId)?.name || '',
      majorId: ms.majorId,
      majorName: ms.majorName,
      createdBy: ms.createdBy,
    }));

    return {
      students: mapped,
      studentRosterInfo: { source: 'master' as const, label },
    };
  }, [selectedClass, selectedSubject, masterStudents, masterMergeRules, masterClasses, legacyStudents]);

  // Live bridge for orphaned grade/attendance keys caused by editing class/master-class linkage (owner-only)
  const { effectiveGrades, effectiveSessions, orphanedRecoverySummary } = useMemo(() => {
    const isOwnSelectedSubject = Boolean(
      selectedSubject && firebaseUser?.uid && selectedSubject.createdBy === firebaseUser.uid,
    );
    if (!isOwnSelectedSubject) {
      return {
        effectiveGrades: grades,
        effectiveSessions: sessions,
        orphanedRecoverySummary: {
          totalOrphanedIds: 0,
          autoMatchedCount: 0,
          unmappedCount: 0,
        },
      };
    }

    const currentIdSet = new Set(students.map((s) => s.id));
    const metaById = new Map<string, { id: string; nis: string; name: string }>();
    masterStudents.forEach((ms) => {
      metaById.set(ms.id, { id: ms.id, nis: ms.nis || '', name: ms.name || '' });
    });
    legacyStudents.forEach((ls) => {
      metaById.set(ls.id, { id: ls.id, nis: ls.nis || '', name: ls.name || '' });
    });

    const orphanedIds = new Set<string>();
    Object.entries(grades).forEach(([stuId, scores]) => {
      if (currentIdSet.has(stuId)) return;
      if (Object.values(scores || {}).some((v) => typeof v === 'number' && !Number.isNaN(v))) {
        orphanedIds.add(stuId);
      }
    });
    sessions.forEach((sess) => {
      Object.keys(sess.records || {}).forEach((stuId) => {
        if (!currentIdSet.has(stuId) && sess.records[stuId]) {
          orphanedIds.add(stuId);
        }
      });
    });

    if (orphanedIds.size === 0 || students.length === 0) {
      return {
        effectiveGrades: grades,
        effectiveSessions: sessions,
        orphanedRecoverySummary: {
          totalOrphanedIds: orphanedIds.size,
          autoMatchedCount: 0,
          unmappedCount: orphanedIds.size,
        },
      };
    }

    const oldToNewMap = new Map<string, string>();
    let autoMatchedCount = 0;
    let unmappedCount = 0;
    let pendingRecoveryCount = 0;

    orphanedIds.forEach((oldId) => {
      const targetId = findAutoMatchedStudentId(metaById.get(oldId), students);
      if (!targetId) {
        unmappedCount += 1;
        pendingRecoveryCount += 1;
        return;
      }
      oldToNewMap.set(oldId, targetId);

      const oldScores = grades[oldId] || {};
      const targetScores = grades[targetId] || {};
      const hasMissingScore = Object.entries(oldScores).some(
        ([actId, val]) =>
          typeof val === 'number' &&
          !Number.isNaN(val) &&
          (targetScores[actId] === undefined || targetScores[actId] === null),
      );
      const hasMissingAtt = sessions.some(
        (sess) => Boolean(sess.records?.[oldId]) && !sess.records?.[targetId],
      );
      if (hasMissingScore || hasMissingAtt) {
        autoMatchedCount += 1;
        pendingRecoveryCount += 1;
      }
    });

    if (oldToNewMap.size === 0) {
      return {
        effectiveGrades: grades,
        effectiveSessions: sessions,
        orphanedRecoverySummary: {
          totalOrphanedIds: pendingRecoveryCount,
          autoMatchedCount,
          unmappedCount,
        },
      };
    }

    const bridgedGrades: Record<string, Record<string, number | null>> = {};
    Object.entries(grades).forEach(([stuId, scores]) => {
      bridgedGrades[stuId] = { ...scores };
    });
    oldToNewMap.forEach((targetId, oldId) => {
      const oldScores = grades[oldId];
      if (!oldScores) return;
      if (!bridgedGrades[targetId]) bridgedGrades[targetId] = {};
      Object.entries(oldScores).forEach(([actId, val]) => {
        if (typeof val === 'number' && !Number.isNaN(val)) {
          if (bridgedGrades[targetId][actId] === undefined || bridgedGrades[targetId][actId] === null) {
            bridgedGrades[targetId][actId] = val;
          }
        }
      });
    });

    const bridgedSessions: AttendanceSession[] = sessions.map((sess) => {
      const nextRecords = { ...(sess.records || {}) };
      oldToNewMap.forEach((targetId, oldId) => {
        const st = nextRecords[oldId];
        if (st && !nextRecords[targetId]) {
          nextRecords[targetId] = st;
        }
      });
      return {
        ...sess,
        records: nextRecords,
      };
    });

    return {
      effectiveGrades: bridgedGrades,
      effectiveSessions: bridgedSessions,
      orphanedRecoverySummary: {
        totalOrphanedIds: pendingRecoveryCount,
        autoMatchedCount,
        unmappedCount,
      },
    };
  }, [selectedSubject, firebaseUser?.uid, students, masterStudents, legacyStudents, grades, sessions]);

  const overviewStats = useMemo(() => {
    const attScores = students
      .map((s) => computeAttendanceSummary(s.id, effectiveSessions).score)
      .filter((v): v is number => v !== null);
    const avgAtt = computeAverage(attScores);

    const dailyActs = activities.filter((a) => a.category === 'chapter_activity');
    const dailyAvgs = students
      .map((s) => computeAverage(dailyActs.map((a) => effectiveGrades[s.id]?.[a.id])))
      .filter((v): v is number => v !== null);
    const avgDaily = computeAverage(dailyAvgs);

    return {
      studentCount: students.length,
      chapterCount: chapters.length,
      activityCount: activities.length,
      sessionCount: effectiveSessions.length,
      avgAtt,
      avgDaily,
    };
  }, [students, effectiveSessions, activities, effectiveGrades, chapters]);

  if (!authReady || authStatus === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center animate-pulse">
            <GraduationCap className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
            Menyiapkan ruang kerja akademik...
          </p>
        </div>
      </div>
    );
  }

  if (authStatus !== 'authorized') {
    return <LoginView />;
  }

  const navItems: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'Ringkasan', icon: LayoutDashboard },
    ...(isAdmin ? [{ id: 'master' as NavTab, label: 'Data Induk', icon: Database }] : []),
    { id: 'classes', label: 'Kelas & Mapel', icon: Layers },
    { id: 'grades', label: 'Penilaian', icon: ClipboardList },
    { id: 'attendance', label: 'Daftar Hadir', icon: CalendarCheck2 },
    { id: 'combined', label: 'Rekap Gabungan', icon: BookOpen },
    { id: 'excel', label: 'Ekspor Excel', icon: FileSpreadsheet },
    ...(isAdmin ? [{ id: 'accounts' as NavTab, label: 'Kelola Akun', icon: ShieldCheck }] : []),
  ];

  const mobileTabs: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'classes', label: 'Kelas', icon: Layers },
    { id: 'grades', label: 'Nilai', icon: ClipboardList },
    { id: 'attendance', label: 'Hadir', icon: CalendarCheck2 },
    { id: 'combined', label: 'Gabungan', icon: BookOpen },
    { id: 'excel', label: 'Excel', icon: FileSpreadsheet },
  ];

  const renderSubjectRequiredNotice = (targetLabel: string) => (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center max-w-xl mx-auto mt-4">
      <BookOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
      <h3 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
        Pilih Kelas & Mata Pelajaran
      </h3>
      <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 mb-5">
        Untuk membuka modul {targetLabel}, pastikan Anda telah membuat Kelas dan memilih Mata Pelajaran di bawah kelas tersebut.
      </p>
      <button
        type="button"
        onClick={() => setActiveTab('classes')}
        className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
      >
        <Layers className="w-4 h-4" />
        Atur Kelas & Mapel
      </button>
    </div>
  );

  return (
    <div
      data-fullscreen-scroller={isFullscreen ? 'true' : undefined}
      className={`min-h-screen w-full flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 ${
        isFullscreen ? 'fixed inset-0 z-50 overflow-y-auto overflow-x-hidden' : ''
      }`}
    >
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden lg:flex lg:sticky lg:top-0 lg:h-screen flex-col shrink-0 bg-white dark:bg-slate-900 transition-all duration-200 ${
          sidebarCollapsed ? 'w-[76px]' : 'w-[256px]'
        }`}
      >
        <div className="h-16 lg:h-[calc(4rem+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="flex items-center gap-2.5 text-left cursor-pointer"
            >
              <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
                <GraduationCap className="w-4 h-4" />
              </div>
              <span className="font-bold font-display text-base tracking-tight whitespace-nowrap">
                SIAKAD Presisi
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer mx-auto"
            title={sidebarCollapsed ? 'Perluas Sidebar' : 'Ciutkan Sidebar'}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto academic-scroll border-r border-slate-200 dark:border-slate-800">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                className={`w-full min-h-[42px] flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-100'
                } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span>{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-r border-slate-200 dark:border-slate-800 space-y-2">
          {!sidebarCollapsed && staffProfile && (
            <div className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 space-y-2">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                  {staffProfile.displayName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {isAdmin
                    ? 'Administrator'
                    : isActualAdmin
                      ? 'Guru Pengampu (Mode Uji)'
                      : 'Guru Pengampu'}
                </p>
              </div>
              {isActualAdmin && (
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => handleSwitchAdminViewMode('admin')}
                    className={`min-h-[28px] px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      adminViewMode === 'admin'
                        ? 'bg-teal-700 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchAdminViewMode('guru')}
                    className={`min-h-[28px] px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      adminViewMode === 'guru'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Guru
                  </button>
                </div>
              )}
            </div>
          )}
          {sidebarCollapsed && isActualAdmin && (
            <button
              type="button"
              onClick={() =>
                handleSwitchAdminViewMode(adminViewMode === 'admin' ? 'guru' : 'admin')
              }
              title={
                adminViewMode === 'admin'
                  ? 'Mode Admin · Klik untuk Uji Mode Guru Pengampu'
                  : 'Mode Guru Pengampu · Klik untuk Kembali ke Mode Admin'
              }
              className={`w-full min-h-[38px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                adminViewMode === 'admin'
                  ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
              }`}
            >
              {adminViewMode === 'admin' ? (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              ) : (
                <UserCheck className="w-4 h-4 shrink-0" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => void logout()}
            title="Keluar"
            className={`w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl transition-colors cursor-pointer ${
              sidebarCollapsed ? 'justify-center px-0' : ''
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Keluar</span>}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className={`flex-1 flex flex-col min-w-0 ${isFullscreen ? 'self-start min-h-full' : ''}`}>
        {/* Top Bar (Curved-screen & Fullscreen safe-area aware) */}
        <header
          data-fullscreen={isFullscreen ? 'true' : 'false'}
          className="sticky top-0 z-40 shrink-0 w-full max-w-full overflow-x-clip box-border lg:h-[calc(4rem+env(safe-area-inset-top,0px))] bg-white/95 dark:bg-slate-900/95 lg:bg-white lg:dark:bg-slate-900 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 safe-header flex items-center justify-between gap-2 sm:gap-4"
        >
          {/* Left: Mobile Brand/Menu OR Desktop Class+Subject Selectors */}
          <div className="flex flex-1 items-center gap-2 sm:gap-2.5 min-w-0 overflow-hidden">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden shrink-0 w-9 h-9 sm:w-10 sm:h-10 aspect-square flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <span className="lg:hidden font-bold font-display text-sm truncate">
              {navItems.find((n) => n.id === activeTab)?.label || 'SIAKAD Presisi'}
            </span>

            {/* Desktop Class & Subject Contextual Switcher */}
            <div className="hidden lg:flex items-center gap-2">
              <SeamlessSelect
                ariaLabel="Pilih Kelas"
                size="compact"
                variant="subtle"
                value={selectedClassId}
                onChange={handleSelectClass}
                placeholder="Belum ada kelas"
                className="min-w-[180px] max-w-[270px]"
                options={classes.map((c) => ({
                  value: c.id,
                  label: `Kelas: ${c.name} (${c.academicYear} · ${c.semester || 'Ganjil'})`,
                }))}
              />

              <span className="text-slate-300 dark:text-slate-700">/</span>

              <SeamlessSelect
                ariaLabel="Pilih Mata Pelajaran"
                size="compact"
                variant="subtle"
                value={selectedSubjectId}
                onChange={handleSelectSubject}
                disabled={subjects.length === 0}
                placeholder="Belum ada mapel"
                className="min-w-[188px] max-w-[250px]"
                options={subjects.map((sub) => ({
                  value: sub.id,
                  label: `Mapel: ${sub.name}`,
                }))}
              />
            </div>
          </div>

          {/* Right: Admin/Guru Mode Switcher + Theme Toggle + Fullscreen App Toggle */}
          <div className="flex items-center gap-1.5 shrink-0">
            {isActualAdmin && (
              <div
                role="group"
                aria-label="Pengalih Mode Admin dan Guru Pengampu"
                className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0"
              >
                <button
                  type="button"
                  onClick={() => handleSwitchAdminViewMode('admin')}
                  title="Tampilan & Akses Administrator"
                  className={`min-h-[32px] inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    adminViewMode === 'admin'
                      ? 'bg-teal-700 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
                  <span>Admin</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchAdminViewMode('guru')}
                  title="Tampilan & Akses Guru Pengampu (Inspeksi & Pengujian)"
                  className={`min-h-[32px] inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    adminViewMode === 'guru'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
                  <span>Guru</span>
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="w-9 h-9 sm:w-10 sm:h-10 aspect-square flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              title={darkMode ? 'Mode Terang' : 'Mode Gelap'}
              aria-label={darkMode ? 'Mode Terang' : 'Mode Gelap'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="w-9 h-9 sm:w-10 sm:h-10 aspect-square lg:w-auto lg:h-10 lg:aspect-auto lg:px-3.5 lg:gap-2 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              title={isFullscreen ? 'Keluar Layar Penuh' : 'Mode Layar Penuh'}
              aria-label={isFullscreen ? 'Keluar Layar Penuh' : 'Mode Layar Penuh'}
            >
              <span className="hidden lg:inline text-xs font-semibold whitespace-nowrap">
                {isFullscreen ? 'Keluar Layar Penuh' : 'Layar Penuh'}
              </span>
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4 shrink-0" />
              ) : (
                <Maximize2 className="w-4 h-4 shrink-0" />
              )}
            </button>
          </div>
        </header>

        {/* Mobile Non-Sticky Context Selector (scrolls naturally to respect 15% mobile sticky cap) */}
        <div className="lg:hidden shrink-0 safe-main pt-3 grid grid-cols-2 gap-2.5">
          <SeamlessSelect
            ariaLabel="Pilih Kelas Mobile"
            size="compact"
            value={selectedClassId}
            onChange={handleSelectClass}
            placeholder="Belum ada kelas"
            className="min-w-0 [&>button]:min-h-[44px]"
            options={classes.map((c) => ({
              value: c.id,
              label: `${c.name} · ${c.academicYear} (${c.semester || 'Ganjil'})`,
            }))}
          />
          <SeamlessSelect
            ariaLabel="Pilih Mapel Mobile"
            size="compact"
            value={selectedSubjectId}
            onChange={handleSelectSubject}
            disabled={subjects.length === 0}
            placeholder="Belum ada mapel"
            className="min-w-0 [&>button]:min-h-[44px]"
            options={subjects.map((sub) => ({
              value: sub.id,
              label: sub.name,
            }))}
          />
        </div>

        {/* Workspace Viewport */}
        <main className="flex-1 min-w-0 safe-main py-4 sm:py-6 lg:py-8 pb-24 lg:pb-10 max-w-[1440px] w-full mx-auto">
          {loadingData && classes.length === 0 ? (
            <div className="space-y-4">
              <div className="h-24 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl animate-pulse" />
              <div className="h-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl animate-pulse" />
            </div>
          ) : (
            <>
              {selectedClass &&
                selectedSubject &&
                selectedSubject.createdBy === firebaseUser?.uid &&
                orphanedRecoverySummary.totalOrphanedIds > 0 &&
                activeTab !== 'master' &&
                activeTab !== 'accounts' && (
                  <div className="mb-4 p-3.5 sm:p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-100">
                      <RotateCcw className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">
                          Ditemukan {orphanedRecoverySummary.totalOrphanedIds} data nilai/kehadiran siswa lama pada kelas {selectedClass.name}
                        </p>
                        <p className="text-amber-800 dark:text-amber-200/90 mt-0.5">
                          {orphanedRecoverySummary.autoMatchedCount > 0
                            ? `${orphanedRecoverySummary.autoMatchedCount} siswa otomatis dicocokkan dan ditampilkan sementara. `
                            : ''}
                          Simpan pemulihan secara permanen ke database agar seluruh nilai & daftar hadir tersinkron penuh.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('classes');
                        setOpenRecoverySignal((n) => n + 1);
                      }}
                      className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-xl shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Pulihkan Permanen Sekarang
                    </button>
                  </div>
                )}

              {activeTab === 'overview' && (
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div className="flex items-start gap-3.5">
                      <div className="w-11 h-11 rounded-2xl bg-teal-700 text-white flex items-center justify-center shrink-0 shadow-xs mt-0.5">
                        <GraduationCap className="w-6 h-6" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                          Selamat datang, {staffProfile?.displayName}
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-bold font-display tracking-tight mt-0.5">
                          {selectedClass && selectedSubject
                            ? `${selectedClass.name} · ${selectedSubject.name}`
                            : 'Ringkasan Akademik'}
                        </h1>
                        {selectedClass && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            {formatAcademicYearWithSemester(selectedClass.academicYear, selectedClass.semester)}
                            {selectedClass.majorName ? ` · Jurusan ${selectedClass.majorName}` : ''}
                            {studentRosterInfo.source === 'master' ? ` · ${studentRosterInfo.label}` : ''}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 self-start">
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('master')}
                          className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl cursor-pointer"
                        >
                          <Database className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                          Data Induk Sekolah
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveTab('classes')}
                        className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
                      >
                        <Layers className="w-4 h-4" />
                        Kelola Kelas & Mapel
                      </button>
                    </div>
                  </div>

                  {/* KPI Row */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Siswa Aktif</p>
                      <p className="text-2xl sm:text-3xl font-bold font-mono mt-1">
                        {overviewStats.studentCount}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 truncate">
                        {selectedClass
                          ? `${selectedClass.name}${selectedClass.semester ? ` (${selectedClass.semester})` : ''}`
                          : 'Pilih kelas'}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">BAB & Aktivitas</p>
                      <p className="text-2xl sm:text-3xl font-bold font-mono mt-1">
                        {overviewStats.chapterCount} / {overviewStats.activityCount}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        Rata harian: {overviewStats.avgDaily ?? '-'}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Pertemuan Hadir</p>
                      <p className="text-2xl sm:text-3xl font-bold font-mono mt-1">
                        {overviewStats.sessionCount}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        Skor hadir: {overviewStats.avgAtt !== null ? `${overviewStats.avgAtt}%` : '-'}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Mapel di Kelas Ini</p>
                      <p className="text-2xl sm:text-3xl font-bold font-mono mt-1">
                        {subjects.length}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        {classes.length} kelas dikelola
                      </p>
                    </div>
                  </div>

                  {/* Quick Module Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <button
                      type="button"
                      onClick={() => setActiveTab('grades')}
                      className="text-left p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700 rounded-2xl transition-colors cursor-pointer"
                    >
                      <ClipboardList className="w-6 h-6 text-teal-700 dark:text-teal-400 mb-3" />
                      <h3 className="text-base font-bold font-display">Penilaian Terproteksi</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                        Kelola BAB, poin TP bernomor, dokumentasi, UTS & UAS dengan tabel rekap terkunci dan ruang edit nilai khusus agar aman dari salah sentuh.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('attendance')}
                      className="text-left p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700 rounded-2xl transition-colors cursor-pointer"
                    >
                      <CalendarCheck2 className="w-6 h-6 text-teal-700 dark:text-teal-400 mb-3" />
                      <h3 className="text-base font-bold font-display">Daftar Hadir & Grafik</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                        Catat kehadiran per pertemuan menggunakan daftar siswa otomatis dari Data Induk, lengkap dengan skor bobot dan predikat.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('combined')}
                      className="text-left p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700 rounded-2xl transition-colors cursor-pointer"
                    >
                      <BookOpen className="w-6 h-6 text-teal-700 dark:text-teal-400 mb-3" />
                      <h3 className="text-base font-bold font-display">Rekap Gabungan</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                        Gabungkan skor kehadiran, rata-rata BAB, UTS, dan UAS dengan bobot fleksibel serta status ketuntasan per siswa.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('excel')}
                      className="text-left p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700 rounded-2xl transition-colors cursor-pointer"
                    >
                      <FileSpreadsheet className="w-6 h-6 text-teal-700 dark:text-teal-400 mb-3" />
                      <h3 className="text-base font-bold font-display">Ekspor Format Excel</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                        Gunakan format Excel sekolah dari Admin, pilih sumber nilai non-tes yang tersedia, lalu unduh duplikat utuh tanpa merusak rumus.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {activeTab === 'master' && isAdmin && (
                <AdminMasterDataPanel
                  masterMajors={masterMajors}
                  masterSubjects={masterSubjects}
                  masterClasses={masterClasses}
                  masterStudents={masterStudents}
                  masterMergeRules={masterMergeRules}
                  onReloadMasterData={loadMasterData}
                  onReloadWorkspaceClasses={loadClasses}
                  initialTab={masterInitialTab}
                />
              )}

              {activeTab === 'classes' && (
                <ClassSubjectManager
                  classes={classes}
                  selectedClassId={selectedClassId}
                  onSelectClass={handleSelectClass}
                  subjects={subjects}
                  selectedSubjectId={selectedSubjectId}
                  onSelectSubject={handleSelectSubject}
                  students={students}
                  studentRosterInfo={studentRosterInfo}
                  masterMajors={masterMajors}
                  masterSubjects={masterSubjects}
                  masterClasses={masterClasses}
                  masterStudents={masterStudents}
                  isAdmin={isAdmin}
                  canCreateClass={canCreateClass}
                  currentUserUid={firebaseUser?.uid || ''}
                  currentUserEmail={staffProfile?.email || ''}
                  currentUserName={staffProfile?.displayName || ''}
                  onReloadClasses={loadClasses}
                  onReloadClassChildren={loadClassChildren}
                  onSelectClassAndSubject={handleSelectClassAndSubject}
                  onReloadSubjectData={loadSubjectData}
                  openRecoverySignal={openRecoverySignal}
                  onOpenMasterDashboard={(tab) => {
                    if (tab) setMasterInitialTab(tab);
                    setActiveTab('master');
                  }}
                />
              )}

              {activeTab === 'grades' &&
                (selectedClass && selectedSubject ? (
                  <GradesModule
                    classId={selectedClass.id}
                    subject={selectedSubject}
                    students={students}
                    chapters={chapters}
                    activities={activities}
                    grades={effectiveGrades}
                    onReload={loadSubjectData}
                  />
                ) : (
                  renderSubjectRequiredNotice('Penilaian Pembelajaran')
                ))}

              {activeTab === 'attendance' &&
                (selectedClass ? (
                  <AttendanceModule
                    isAdmin={isAdmin}
                    classes={classes}
                    selectedClassId={selectedClass.id}
                    selectedSubjectId={selectedSubjectId}
                    onSelectClassAndSubject={handleSelectClassAndSubject}
                    sessions={effectiveSessions}
                    students={students}
                    subjects={subjects}
                    onReload={loadSubjectData}
                  />
                ) : (
                  renderSubjectRequiredNotice('Daftar Hadir')
                ))}

              {activeTab === 'combined' &&
                (selectedClass && selectedSubject ? (
                  <CombinedRecapModule
                    subject={selectedSubject}
                    students={students}
                    chapters={chapters}
                    activities={activities}
                    grades={effectiveGrades}
                    sessions={effectiveSessions}
                    weights={weights}
                    onChangeWeights={setWeights}
                  />
                ) : (
                  renderSubjectRequiredNotice('Rekap Gabungan')
                ))}

              {activeTab === 'excel' &&
                (selectedClass && selectedSubject ? (
                  <ExcelMapperModule
                    isAdmin={isAdmin}
                    schoolClass={selectedClass}
                    subject={selectedSubject}
                    students={students}
                    chapters={chapters}
                    activities={activities}
                    grades={effectiveGrades}
                    sessions={effectiveSessions}
                    weights={weights}
                  />
                ) : isAdmin ? (
                  <ExcelMapperModule
                    isAdmin={true}
                    schoolClass={
                      selectedClass || {
                        id: '',
                        name: 'Contoh Kelas',
                        academicYear: '2025/2026',
                        homeroomTeacher: '-',
                        createdBy: firebaseUser?.uid || '',
                      }
                    }
                    subject={
                      selectedSubject || {
                        id: '',
                        classId: '',
                        name: 'Contoh Mata Pelajaran',
                        teacherEmail: staffProfile?.email || '',
                        teacherName: staffProfile?.displayName || '-',
                        kkm: 75,
                        createdBy: firebaseUser?.uid || '',
                      }
                    }
                    students={students}
                    chapters={chapters}
                    activities={activities}
                    grades={effectiveGrades}
                    sessions={effectiveSessions}
                    weights={weights}
                  />
                ) : (
                  renderSubjectRequiredNotice('Ekspor ke File Excel')
                ))}

              {activeTab === 'accounts' && isAdmin && (
                <AdminAccountsPanel classes={classes} onRefreshAuth={refreshProfile} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Thumb-Zone Navigation (fixed bottom, h-16) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe">
        <div className="grid grid-cols-5 h-16 items-center">
          {mobileTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                  active
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-semibold tracking-tight">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div
          data-popup-overlay="true"
          className="lg:hidden fixed inset-0 z-50 flex"
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div
            data-popup-scroll="true"
            className="relative w-72 max-w-[82vw] bg-white dark:bg-slate-900 h-full flex flex-col justify-between p-4 shadow-2xl overflow-y-auto overscroll-contain"
          >
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center">
                    <GraduationCap className="w-4 h-4" />
                  </div>
                  <span className="font-bold font-display text-base">SIAKAD Presisi</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="mt-4 space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium cursor-pointer ${
                        active
                          ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              {staffProfile && (
                <div className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 space-y-2">
                  <div>
                    <p className="text-xs font-bold truncate">{staffProfile.displayName}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {isAdmin
                        ? 'Administrator'
                        : isActualAdmin
                          ? 'Guru Pengampu (Mode Uji)'
                          : 'Guru Pengampu'}{' '}
                      · {staffProfile.email}
                    </p>
                  </div>
                  {isActualAdmin && (
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          handleSwitchAdminViewMode('admin');
                          setMobileMenuOpen(false);
                        }}
                        className={`min-h-[34px] inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                          adminViewMode === 'admin'
                            ? 'bg-teal-700 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Mode Admin
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleSwitchAdminViewMode('guru');
                          setMobileMenuOpen(false);
                        }}
                        className={`min-h-[34px] inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                          adminViewMode === 'guru'
                            ? 'bg-amber-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        Mode Guru
                      </button>
                    </div>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-semibold rounded-xl cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Keluar Akun
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <DeleteConfirmProvider>
          <AcademicWorkspace />
        </DeleteConfirmProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
