import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BookOpen,
  CalendarCheck2,
  ClipboardList,
  CloudUpload,
  Database,
  FileSpreadsheet,
  FolderKanban,
  GraduationCap,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { ActivityHistoryPanel } from './components/ActivityHistoryPanel';
import { AdaptiveTabGroup, type AdaptiveTabTone } from './components/AdaptiveTabGroup';
import { AdminAccountsPanel } from './components/AdminAccountsPanel';
import { AdminFirestoreMonitorPanel } from './components/AdminFirestoreMonitorPanel';
import { AdminGradingPolicyPanel } from './components/AdminGradingPolicyPanel';
import { AdminMasterDataPanel } from './components/AdminMasterDataPanel';
import { AdminTeacherClassesPanel } from './components/AdminTeacherClassesPanel';
import { AttendanceModule } from './components/AttendanceModule';
import { ClassSubjectManager } from './components/ClassSubjectManager';
import { CombinedRecapModule } from './components/CombinedRecapModule';
import { DesktopUpdateBanner } from './components/DesktopUpdateBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExcelMapperModule } from './components/ExcelMapperModule';
import { GradesModule } from './components/GradesModule';
import { GradingLockOverridePanel } from './components/GradingLockOverridePanel';
import { HeaderAccountControls } from './components/HeaderAccountControls';
import { LoginView } from './components/LoginView';
import { getDesktopBridge } from './utils/desktopBridge';
import { ReportCardModule } from './components/ReportCardModule';
import { SeamlessSelect } from './components/SeamlessSelect';
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'motion/react';
import {
  INDICATOR_SPRING,
  MOTION_EASE_OUT,
  ModalOverlay,
  PAGE_TRANSITION_VARIANTS,
} from './components/MotionPrimitives';
import { ShareReportModal } from './components/ShareReportModal';
import { SharedStudentView } from './components/SharedStudentView';
import { NotFoundView, useLockScrollAndZoom } from './components/NotFoundView';
import {
  AccountsPageSkeleton,
  AttendancePageSkeleton,
  ClassSubjectPageSkeleton,
  DashboardOverviewSkeleton,
  DbMonitorPageSkeleton,
  EvaluationPageSkeleton,
  ExcelMapperPageSkeleton,
  GradesPageSkeleton,
  HeaderDesktopContextSkeleton,
  HeaderMobileBrandSkeleton,
  HistoryPageSkeleton,
  InlineLoadingIndicator,
  MasterDataPageSkeleton,
  ReportCardPageSkeleton,
  SkeletonBox,
  TeacherClassesPageSkeleton,
} from './components/SkeletonPrimitives';
import { useDelayedLoading } from './hooks/useDelayedLoading';
import {
  AdminViewMode,
  AuthProvider,
  OperatorViewMode,
  useAuth,
} from './context/AuthContext';
import { DeleteConfirmProvider } from './context/DeleteConfirmContext';
import { SyncProvider, useSyncStatus } from './context/SyncContext';
import { isFirestoreOfflineError } from './lib/firebase';
import {
  ClassCreatorInfo,
  DEFAULT_GRADING_POLICY_SETTINGS,
  StudentGradeRecordMeta,
  ensureSubjectTeacherDisplayName,
  getCachedGradingPolicySettings,
  getGradingPolicySettings,
  getSharedAcademicLink,
  getUserLastContext,
  listActivities,
  listAttendanceSessions,
  listChapters,
  listClasses,
  listCreatorDisplayMap,
  listMasterClasses,
  listMasterMajors,
  listMasterMergeRules,
  listMasterStudents,
  listMasterSubjects,
  listStudentGrades,
  listStudents,
  listSubjects,
  saveUserLastContext,
  sortClassesNewestFirst,
  subscribeActivities,
  subscribeAttendanceSessions,
  subscribeChapters,
  subscribeMasterStudentsByClassIds,
  subscribeStudentGrades,
  subscribeStudents,
  syncActiveSharedAcademicLink,
  updateSubjectCombinedWeights,
} from './services/academicService';
import { syncStatusBarWithHeader } from './utils/statusBarSync';
import { setPwaInstallabilityEnabled } from './utils/pwaControl';
import {
  AttendanceSession,
  Chapter,
  CombinedWeights,
  DEFAULT_COMBINED_WEIGHTS,
  GradingPolicySettings,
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
  isDailyActivity,
  normalizeCombinedWeights,
  resolveSharedRouteFromLocation,
  resolveSubjectShortId,
  formatAcademicYearWithSemester,
  isGeneralMajorClass,
  isGradeXClass,
  stripBabPrefix,
} from './types/academic';

type NavTab =
  | 'overview'
  | 'master'
  | 'classes'
  | 'teacherClasses'
  | 'grades'
  | 'attendance'
  | 'combined'
  | 'reportCard'
  | 'excel'
  | 'history'
  | 'accounts'
  | 'dbMonitor';

const VALID_NAV_TABS: readonly NavTab[] = [
  'overview',
  'master',
  'classes',
  'teacherClasses',
  'grades',
  'attendance',
  'combined',
  'reportCard',
  'excel',
  'history',
  'accounts',
  'dbMonitor',
];

const ACTIVE_TAB_STORAGE_KEY = 'siakad_active_tab';
const MASTER_SUBTAB_STORAGE_KEY = 'siakad_master_subtab';

function readPersistedActiveTab(): NavTab {
  if (typeof window === 'undefined') return 'overview';
  try {
    const raw =
      window.sessionStorage.getItem(ACTIVE_TAB_STORAGE_KEY) ||
      window.localStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
    if (raw && (VALID_NAV_TABS as readonly string[]).includes(raw)) {
      return raw as NavTab;
    }
  } catch {
    // ignore storage errors
  }
  return 'overview';
}

function persistActiveTab(tab: NavTab): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(ACTIVE_TAB_STORAGE_KEY, tab);
  } catch {
    // ignore
  }
  try {
    window.localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, tab);
  } catch {
    // ignore
  }
}

function readPersistedMasterSubTab(): 'classes' | 'subjects' | 'students' | 'merge' {
  if (typeof window === 'undefined') return 'classes';
  try {
    const raw = window.sessionStorage.getItem(MASTER_SUBTAB_STORAGE_KEY);
    if (raw === 'classes' || raw === 'subjects' || raw === 'students' || raw === 'merge') {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'classes';
}

interface LocalLastContext {
  classId: string;
  subjectId: string;
  subjectByClass: Record<string, string>;
  clientUpdatedAt: number;
}

interface RawSiblingPayload {
  sibChapters: Chapter[];
  sibActivities: LearningActivity[];
  sibGrades: Record<string, Record<string, number | null>>;
  sibSessions: AttendanceSession[];
}

interface RawSiblingRecapState {
  key: string;
  payloads: RawSiblingPayload[];
}

interface ModeSwitchOption<T extends string> {
  value: T;
  label: string;
  title?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: AdaptiveTabTone;
}

interface ModeSegmentedSwitchProps<T extends string> {
  value: T;
  options: [ModeSwitchOption<T>, ModeSwitchOption<T>];
  onChange: (next: T) => void;
  ariaLabel: string;
  variant: 'header' | 'sidebar' | 'drawer';
}

function ModeSegmentedSwitch<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  variant,
}: ModeSegmentedSwitchProps<T>) {
  const isHeader = variant === 'header';
  return (
    <AdaptiveTabGroup<T>
      layoutGroupId={`mode-segmented-switch-${variant}`}
      ariaLabel={ariaLabel}
      variant="surface"
      size="sm"
      fullWidth={!isHeader}
      fitContent={isHeader}
      compact={isHeader}
      className={isHeader ? 'shrink-0' : 'w-full'}
      value={value}
      onChange={onChange}
      items={options.map((opt) => ({
        id: opt.value,
        label: opt.label,
        icon: opt.icon,
        tone: opt.tone,
        title: opt.title,
      }))}
    />
  );
}

function AcademicWorkspace() {
  const {
    authReady,
    authStatus,
    firebaseUser,
    staffProfile,
    isAdmin,
    isActualAdmin,
    isOperator,
    isActualOperator,
    operatorFeatures,
    canManageMasterData,
    canViewTeacherClasses,
    canManageReportCardFormats,
    canManageExcelFormats,
    canManageExamSchedules,
    canManageGradingPolicy,
    canManageGradingLockOverrides,
    canViewGlobalHistory,
    canManageAccounts,
    canViewDbMonitor,
    canSendNotifications,
    canUseTeachingWorkspace,
    canUseTeachingClasses,
    canUseTeachingGrades,
    canUseTeachingAttendance,
    canUseTeachingCombined,
    canUseTeachingReportCard,
    canUseTeachingExcel,
    canUseTeachingShare,
    adminViewMode,
    setAdminViewMode,
    operatorViewMode,
    setOperatorViewMode,
    logout,
    refreshProfile,
    profileRefreshing,
  } = useAuth();

  const canManageMasterClasses = isAdmin || (isOperator && operatorFeatures.includes('master_classes'));
  const canManageMasterSubjects = isAdmin || (isOperator && operatorFeatures.includes('master_subjects'));
  const canManageMasterStudents = isAdmin || (isOperator && operatorFeatures.includes('master_students'));
  const canManageMasterMerge = isAdmin || (isOperator && operatorFeatures.includes('master_merge'));
  const allowedMasterTabs = useMemo<('classes' | 'subjects' | 'students' | 'merge')[]>(() => {
    const tabs: ('classes' | 'subjects' | 'students' | 'merge')[] = [];
    if (canManageMasterClasses) tabs.push('classes');
    if (canManageMasterSubjects) tabs.push('subjects');
    if (canManageMasterStudents) tabs.push('students');
    if (canManageMasterMerge) tabs.push('merge');
    return tabs;
  }, [canManageMasterClasses, canManageMasterSubjects, canManageMasterStudents, canManageMasterMerge]);
  const canAccessExcelModule = canUseTeachingExcel || canManageExcelFormats;
  const canAccessReportCardModule = canUseTeachingReportCard || canManageReportCardFormats;
  const showOperatorViewSwitcher = isActualOperator && canUseTeachingWorkspace;

  const [activeTab, setActiveTab] = useState<NavTab>(() => readPersistedActiveTab());
  const [standalonePolicyModalOpen, setStandalonePolicyModalOpen] = useState(false);
  const [standaloneUnlockModalOpen, setStandaloneUnlockModalOpen] = useState(false);
  const [standaloneGradingPolicy, setStandaloneGradingPolicy] = useState<GradingPolicySettings>(
    () => getCachedGradingPolicySettings() || DEFAULT_GRADING_POLICY_SETTINGS,
  );
  const [tabDirection, setTabDirection] = useState<number>(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const appRootRef = useRef<HTMLDivElement | null>(null);
  const desktopSidebarRef = useRef<HTMLElement | null>(null);
  const desktopNavRef = useRef<HTMLElement | null>(null);
  const mobileNavRef = useRef<HTMLElement | null>(null);
  const [desktopNavShadow, setDesktopNavShadow] = useState({ top: false, bottom: false });
  const [mobileNavShadow, setMobileNavShadow] = useState({ top: false, bottom: false });
  const [mainHeaderShadow, setMainHeaderShadow] = useState(false);
  const [mobileFooterShadow, setMobileFooterShadow] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const { syncStatus, isOnline, hasPendingWrites, sharedDeviceMode, clearLocalCache } =
    useSyncStatus();
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [isPwaApp, setIsPwaApp] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const matchesDisplayMode = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some(
      (mode) => window.matchMedia?.(`(display-mode: ${mode})`)?.matches,
    );
    const iosStandalone =
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    const androidTwa =
      typeof document !== 'undefined' && document.referrer.startsWith('android-app://');
    return matchesDisplayMode || iosStandalone || androidTwa;
  });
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
  const [gradeRecordMeta, setGradeRecordMeta] = useState<Record<string, StudentGradeRecordMeta>>(
    {},
  );
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [pendingLegacyStudentIds, setPendingLegacyStudentIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [pendingMasterStudentIds, setPendingMasterStudentIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [pendingGradeStudentIds, setPendingGradeStudentIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [pendingAttendanceSessionIds, setPendingAttendanceSessionIds] = useState<Set<string>>(
    () => new Set(),
  );
  const pendingStudentIds = useMemo(() => {
    const merged = new Set<string>();
    pendingLegacyStudentIds.forEach((id) => merged.add(id));
    pendingMasterStudentIds.forEach((id) => merged.add(id));
    return merged;
  }, [pendingLegacyStudentIds, pendingMasterStudentIds]);
  const [loadedSlices, setLoadedSlices] = useState<{
    subjectKey: string;
    grades: boolean;
    attendance: boolean;
  }>({ subjectKey: '', grades: false, attendance: false });
  const [loadingClasses, setLoadingClasses] = useState(false);
  const [hasLoadedClassesOnce, setHasLoadedClassesOnce] = useState(false);
  const [loadingClassChildren, setLoadingClassChildren] = useState(false);
  const [loadedChildrenClassId, setLoadedChildrenClassId] = useState('');
  const [loadingSubjectData, setLoadingSubjectData] = useState(false);
  const [dataLoadError, setDataLoadError] = useState<string | null>(null);

  // Admin Master Data Catalogs
  const [masterMajors, setMasterMajors] = useState<MasterMajor[]>([]);
  const [masterSubjects, setMasterSubjects] = useState<MasterSubject[]>([]);
  const [masterClasses, setMasterClasses] = useState<MasterClass[]>([]);
  const [masterStudents, setMasterStudents] = useState<MasterStudent[]>([]);
  const [masterMergeRules, setMasterMergeRules] = useState<MasterStudentMergeRule[]>([]);
  const [masterInitialTab, setMasterInitialTab] = useState<
    'classes' | 'subjects' | 'students' | 'merge'
  >(() => readPersistedMasterSubTab());

  const [weights, setWeights] = useState<CombinedWeights>({ ...DEFAULT_COMBINED_WEIGHTS });

  const [rawSiblingRecap, setRawSiblingRecap] = useState<RawSiblingRecapState | null>(null);
  const [creatorDisplayMap, setCreatorDisplayMap] = useState<Record<string, ClassCreatorInfo>>({});
  const [shareModalTarget, setShareModalTarget] = useState<{
    schoolClass: SchoolClass;
    subject: Subject;
  } | null>(null);
  const pendingShareSyncRef = useRef(false);
  const healedShareKeyRef = useRef<string>('');
  const classesRef = useRef<SchoolClass[]>([]);
  const activeSubjectLoadKeyRef = useRef<string>('');
  const remoteContextTimerRef = useRef<number | null>(null);

  // Per-user last opened/managed class & subject memory (instant localStorage + Firestore cloud sync)
  const lastContextStorageKey = useMemo(() => {
    const userKey = firebaseUser?.uid || staffProfile?.email || 'default';
    const modeSuffix = isActualAdmin
      ? `_${adminViewMode}`
      : isActualOperator
        ? `_${operatorViewMode}`
        : '';
    return `siakad_last_context_${userKey}${modeSuffix}`;
  }, [
    firebaseUser?.uid,
    staffProfile?.email,
    isActualAdmin,
    adminViewMode,
    isActualOperator,
    operatorViewMode,
  ]);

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

  useEffect(() => {
    return () => {
      if (remoteContextTimerRef.current !== null) {
        window.clearTimeout(remoteContextTimerRef.current);
        remoteContextTimerRef.current = null;
      }
    };
  }, []);

  const persistLastContext = useCallback(
    (next: LocalLastContext, syncRemote = true) => {
      lastContextRef.current = next;
      try {
        localStorage.setItem(lastContextStorageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      const isSimulatedGuru =
        (isActualAdmin && adminViewMode === 'guru') ||
        (isActualOperator && operatorViewMode === 'guru');
      if (syncRemote && firebaseUser?.uid && next.classId && !isSimulatedGuru) {
        const uid = firebaseUser.uid;
        if (remoteContextTimerRef.current !== null) {
          window.clearTimeout(remoteContextTimerRef.current);
        }
        // Debounce remote Firestore sync so rapid class+subject auto-selection only writes once
        remoteContextTimerRef.current = window.setTimeout(() => {
          remoteContextTimerRef.current = null;
          const latest = lastContextRef.current;
          if (!latest.classId) return;
          void saveUserLastContext(uid, {
            lastClassId: latest.classId,
            lastSubjectId: latest.subjectId,
            subjectByClass: latest.subjectByClass,
            clientUpdatedAt: latest.clientUpdatedAt,
          });
        }, 2500);
      }
    },
    [
      lastContextStorageKey,
      firebaseUser?.uid,
      isActualAdmin,
      adminViewMode,
      isActualOperator,
      operatorViewMode,
    ],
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
      setHasLoadedClassesOnce(false);
      setLoadingClasses(true);
      setLoadedChildrenClassId('');
      setSelectedClassId('');
      setSelectedSubjectId('');
      setClasses([]);
      setSubjects([]);
      setLegacyStudents([]);
      setChapters([]);
      setActivities([]);
      setGrades({});
      setSessions([]);
      if (
        mode === 'guru' &&
        (activeTab === 'master' ||
          activeTab === 'accounts' ||
          activeTab === 'teacherClasses' ||
          activeTab === 'dbMonitor')
      ) {
        setActiveTab('overview');
      }
      setAdminViewMode(mode);
    },
    [isActualAdmin, adminViewMode, activeTab, setAdminViewMode],
  );

  const handleSwitchOperatorViewMode = useCallback(
    (mode: OperatorViewMode) => {
      if (!isActualOperator || mode === operatorViewMode) return;
      selectedClassIdRef.current = '';
      activeClassLoadRef.current = '';
      setHasLoadedClassesOnce(false);
      setLoadingClasses(true);
      setLoadedChildrenClassId('');
      setSelectedClassId('');
      setSelectedSubjectId('');
      setClasses([]);
      setSubjects([]);
      setLegacyStudents([]);
      setChapters([]);
      setActivities([]);
      setGrades({});
      setSessions([]);
      if (
        mode === 'guru' &&
        (activeTab === 'master' ||
          activeTab === 'teacherClasses' ||
          activeTab === 'accounts' ||
          activeTab === 'dbMonitor')
      ) {
        setActiveTab('overview');
      }
      setOperatorViewMode(mode);
    },
    [isActualOperator, operatorViewMode, activeTab, setOperatorViewMode],
  );

  useEffect(() => {
    // Wait until auth & staff profile are fully resolved before enforcing tab permissions,
    // so refreshing any page in browser or PWA never resets activeTab back to Ringkasan.
    if (!authReady || authStatus !== 'authorized') return;
    if (!canManageMasterData && activeTab === 'master') {
      setActiveTab('overview');
    }
    if (!canManageAccounts && activeTab === 'accounts') {
      setActiveTab('overview');
    }
    if (!canViewDbMonitor && activeTab === 'dbMonitor') {
      setActiveTab('overview');
    }
    if (!canViewTeacherClasses && activeTab === 'teacherClasses') {
      setActiveTab('overview');
    }
    if (!canUseTeachingClasses && activeTab === 'classes') {
      setActiveTab(canManageMasterData ? 'master' : 'overview');
    }
    if (!canUseTeachingGrades && activeTab === 'grades') {
      setActiveTab(canManageMasterData ? 'master' : 'overview');
    }
    if (!canUseTeachingAttendance && activeTab === 'attendance') {
      setActiveTab(canManageMasterData ? 'master' : 'overview');
    }
    if (!canUseTeachingCombined && activeTab === 'combined') {
      setActiveTab(canManageMasterData ? 'master' : 'overview');
    }
    if (!canAccessExcelModule && activeTab === 'excel') {
      setActiveTab(canManageMasterData ? 'master' : 'overview');
    }
    if (!canAccessReportCardModule && activeTab === 'reportCard') {
      setActiveTab(canManageMasterData ? 'master' : 'overview');
    }
  }, [
    authReady,
    authStatus,
    canManageMasterData,
    canManageAccounts,
    canViewDbMonitor,
    canViewTeacherClasses,
    canUseTeachingClasses,
    canUseTeachingGrades,
    canUseTeachingAttendance,
    canUseTeachingCombined,
    canAccessExcelModule,
    canAccessReportCardModule,
    activeTab,
  ]);

  useEffect(() => {
    if (!authReady || authStatus !== 'authorized') return;
    persistActiveTab(activeTab);
    if (activeTab !== 'grades') {
      setStandalonePolicyModalOpen(false);
      setStandaloneUnlockModalOpen(false);
    }
  }, [authReady, authStatus, activeTab]);

  useEffect(() => {
    if (standalonePolicyModalOpen && !canManageGradingPolicy) {
      setStandalonePolicyModalOpen(false);
    }
    if (standaloneUnlockModalOpen && !canManageGradingLockOverrides) {
      setStandaloneUnlockModalOpen(false);
    }
  }, [
    standalonePolicyModalOpen,
    standaloneUnlockModalOpen,
    canManageGradingPolicy,
    canManageGradingLockOverrides,
  ]);

  useEffect(() => {
    if (authStatus !== 'authorized' && !standalonePolicyModalOpen && !standaloneUnlockModalOpen) {
      return;
    }
    let cancelled = false;
    void getGradingPolicySettings()
      .then((loaded) => {
        if (!cancelled) setStandaloneGradingPolicy(loaded);
      })
      .catch(() => {
        // keep cached/default
      });
    return () => {
      cancelled = true;
    };
  }, [authStatus, standalonePolicyModalOpen, standaloneUnlockModalOpen]);

  // Perform logout with optional shared-device local cache cleanup
  const performLogout = useCallback(async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const canSafelyClearCache = sharedDeviceMode && !hasPendingWrites;
      await logout();
      setLogoutConfirmOpen(false);
      if (canSafelyClearCache) {
        await clearLocalCache({ reloadAfter: true });
      }
    } finally {
      setLoggingOut(false);
    }
  }, [loggingOut, sharedDeviceMode, hasPendingWrites, logout, clearLocalCache]);

  const handleRequestLogout = useCallback(async () => {
    if (syncStatus === 'syncing' || hasPendingWrites) {
      setLogoutConfirmOpen(true);
      return;
    }
    await performLogout();
  }, [syncStatus, hasPendingWrites, performLogout]);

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
    syncStatusBarWithHeader();
  }, [darkMode]);

  // Keep PWA installability active on the main app route (login & workspace) and sync status bar
  useEffect(() => {
    setPwaInstallabilityEnabled(true);
    const rafId = window.requestAnimationFrame(() => {
      syncStatusBarWithHeader();
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [authReady, authStatus]);

  // Fullscreen & PWA display-mode listener
  useEffect(() => {
    const desktopBridge = getDesktopBridge();
    let unsubDesktopWindow: (() => void) | null = null;
    if (desktopBridge) {
      void desktopBridge
        .getWindowState()
        .then((st) => setIsFullscreen(Boolean(st.isFullScreen)))
        .catch(() => {});
      unsubDesktopWindow = desktopBridge.onWindowStateChanged((st) => {
        setIsFullscreen(Boolean(st.isFullScreen));
      });
    }

    const handleFsChange = () => {
      if (!desktopBridge) {
        setIsFullscreen(Boolean(document.fullscreenElement));
      }
    };
    const updatePwaMode = () => {
      const matchesDisplayMode = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some(
        (mode) => window.matchMedia?.(`(display-mode: ${mode})`)?.matches,
      );
      const iosStandalone =
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      const androidTwa = document.referrer.startsWith('android-app://');
      setIsPwaApp(matchesDisplayMode || iosStandalone || androidTwa);
    };
    const standaloneMq = window.matchMedia?.('(display-mode: standalone)');
    standaloneMq?.addEventListener?.('change', updatePwaMode);
    window.addEventListener('appinstalled', updatePwaMode);
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => {
      unsubDesktopWindow?.();
      standaloneMq?.removeEventListener?.('change', updatePwaMode);
      window.removeEventListener('appinstalled', updatePwaMode);
      document.removeEventListener('fullscreenchange', handleFsChange);
    };
  }, []);

  const toggleFullscreen = async () => {
    const desktopBridge = getDesktopBridge();
    if (desktopBridge) {
      try {
        const nextState = await desktopBridge.toggleFullscreen();
        setIsFullscreen(Boolean(nextState.isFullScreen));
        return;
      } catch {
        // fallback below
      }
    }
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

  // Load compact Master Data catalogs (Majors, Subjects, Classes, MergeRules).
  // Full masterStudents (up to 1,000 docs) is ONLY fetched when visiting Data Induk ('master');
  // teaching tabs load ONLY students for the active class & its merge scope via listMasterStudentsByClassIds.
  const loadMasterData = useCallback(
    async (forceRefresh = false) => {
      if (authStatus !== 'authorized') return;
      try {
        const [majors, mSubs, mClasses, mMergeRules] = await Promise.all([
          listMasterMajors(canManageMasterClasses, forceRefresh),
          listMasterSubjects(canManageMasterSubjects, forceRefresh),
          listMasterClasses(canManageMasterClasses, forceRefresh),
          listMasterMergeRules(canManageMasterMerge, forceRefresh),
        ]);
        setMasterMajors(majors);
        setMasterSubjects(mSubs);
        setMasterClasses(mClasses);
        setMasterMergeRules(mMergeRules);
        if (activeTab === 'master' && canManageMasterData) {
          const allStudents = await listMasterStudents(canManageMasterStudents, forceRefresh);
          setMasterStudents(allStudents);
        }
      } catch {
        // Master catalogs may be empty initially
      }
    },
    [
      authStatus,
      activeTab,
      canManageMasterData,
      canManageMasterClasses,
      canManageMasterSubjects,
      canManageMasterStudents,
      canManageMasterMerge,
    ],
  );

  // Load compact catalogs once on login / role change (cached 10m so tab changes = 0 reads)
  useEffect(() => {
    if (authStatus !== 'authorized') return;
    let cancelled = false;
    void Promise.all([
      listMasterMajors(canManageMasterClasses),
      listMasterSubjects(canManageMasterSubjects),
      listMasterClasses(canManageMasterClasses),
      listMasterMergeRules(canManageMasterMerge),
    ])
      .then(([majors, mSubs, mClasses, mMergeRules]) => {
        if (cancelled) return;
        setMasterMajors(majors);
        setMasterSubjects(mSubs);
        setMasterClasses(mClasses);
        setMasterMergeRules(mMergeRules);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    authStatus,
    canManageMasterClasses,
    canManageMasterSubjects,
    canManageMasterMerge,
  ]);

  // Load full masterStudents ONLY when user opens Data Induk ('master')
  useEffect(() => {
    if (authStatus !== 'authorized' || activeTab !== 'master' || !canManageMasterData) return;
    let cancelled = false;
    void listMasterStudents(canManageMasterStudents)
      .then((allStudents) => {
        if (!cancelled) setMasterStudents(allStudents);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authStatus, activeTab, canManageMasterData, canManageMasterStudents]);

  // Load classes when authorized & deterministically restore last interacted class (localStorage + Firestore)
  const loadClasses = useCallback(
    async (forceRefresh = false) => {
      if (authStatus !== 'authorized') return;
      setLoadingClasses(true);
      setDataLoadError(null);
      try {
        const isTestingGuruMode =
          (isActualAdmin && adminViewMode === 'guru') ||
          (isActualOperator && operatorViewMode === 'guru');
        const canListAllClasses = isAdmin || canViewTeacherClasses;
        const [list, remotePref] = await Promise.all([
          listClasses(staffProfile, canListAllClasses, forceRefresh),
          firebaseUser?.uid && !isTestingGuruMode
            ? getUserLastContext(firebaseUser.uid, forceRefresh)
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

        classesRef.current = list;
        setClasses(list);
        if (!canListAllClasses) {
          setCreatorDisplayMap({});
        }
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
      } catch (err) {
        setDataLoadError(
          isFirestoreOfflineError(err)
            ? 'Koneksi ke Cloud Firestore sedang terputus. Periksa internet lalu muat ulang data.'
            : 'Gagal memuat daftar kelas dari database.',
        );
      } finally {
        setLoadingClasses(false);
        setHasLoadedClassesOnce(true);
      }
    },
    [
      authStatus,
      staffProfile,
      isAdmin,
      canViewTeacherClasses,
      isActualAdmin,
      adminViewMode,
      isActualOperator,
      operatorViewMode,
      firebaseUser?.uid,
      readLastContext,
      lastContextStorageKey,
    ],
  );

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  // Lazy-load creatorDisplayMap ONLY when opening tabs that display creator names
  useEffect(() => {
    const canListAllClasses = isAdmin || canViewTeacherClasses;
    if (
      authStatus !== 'authorized' ||
      !canListAllClasses ||
      classes.length === 0 ||
      (activeTab !== 'classes' && activeTab !== 'teacherClasses')
    ) {
      return;
    }
    let cancelled = false;
    void listCreatorDisplayMap(classes)
      .then((map) => {
        if (!cancelled) setCreatorDisplayMap(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authStatus, isAdmin, canViewTeacherClasses, activeTab, classes]);

  // Load subjects & legacy students when selectedClassId changes & deterministically restore last subject.
  // Skips querying classes/{id}/students when the class is linked to masterClassId (0 wasted reads!).
  const loadClassChildren = useCallback(
    async (forceRefresh = false) => {
      const targetClassId = selectedClassId;
      activeClassLoadRef.current = targetClassId;

      if (authStatus !== 'authorized' || !targetClassId) {
        setSubjects([]);
        setLegacyStudents([]);
        setSelectedSubjectId('');
        setLoadedChildrenClassId('');
        setLoadingClassChildren(false);
        return;
      }
      setLoadingClassChildren(true);
      try {
        const targetClass = classesRef.current.find((c) => c.id === targetClassId);
        const needsLegacyStudents = !targetClass?.masterClassId;

        const [subList, stuList] = await Promise.all([
          listSubjects(targetClassId, isAdmin || canViewTeacherClasses, forceRefresh),
          needsLegacyStudents
            ? listStudents(targetClassId, forceRefresh)
            : Promise.resolve([] as Student[]),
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
      } catch (err) {
        if (activeClassLoadRef.current === targetClassId) {
          setDataLoadError(
            isFirestoreOfflineError(err)
              ? 'Koneksi ke Cloud Firestore sedang terputus. Periksa internet lalu muat ulang data.'
              : 'Gagal memuat mata pelajaran dan siswa untuk kelas ini.',
          );
        }
      } finally {
        if (activeClassLoadRef.current === targetClassId) {
          setLoadingClassChildren(false);
          setLoadedChildrenClassId(targetClassId);
        }
      }
    },
    [authStatus, selectedClassId, isAdmin, canViewTeacherClasses, persistLastContext],
  );

  useEffect(() => {
    void loadClassChildren();
  }, [loadClassChildren]);

  // Real-time onSnapshot listener for legacy students so offline writes appear immediately
  // via Firestore latency compensation and carry per-row pending-write metadata.
  const selectedClassNeedsLegacyStudents = useMemo(() => {
    const cls = classes.find((c) => c.id === selectedClassId);
    return Boolean(cls && !cls.masterClassId);
  }, [classes, selectedClassId]);

  useEffect(() => {
    if (authStatus !== 'authorized' || !selectedClassId || !selectedClassNeedsLegacyStudents) {
      setPendingLegacyStudentIds(new Set());
      return;
    }
    const unsub = subscribeStudents(selectedClassId, (payload) => {
      setLegacyStudents(payload.students);
      setPendingLegacyStudentIds(payload.pendingIds);
    });
    return () => unsub();
  }, [authStatus, selectedClassId, selectedClassNeedsLegacyStudents]);

  // Live onSnapshot subscriptions for chapters, activities, grades, and attendance sessions.
  // Enables instant offline latency compensation & per-document hasPendingWrites badges.
  useEffect(() => {
    if (authStatus !== 'authorized' || !selectedClassId || !selectedSubjectId) {
      activeSubjectLoadKeyRef.current = '';
      setChapters([]);
      setActivities([]);
      setGrades({});
      setGradeRecordMeta({});
      setSessions([]);
      setPendingGradeStudentIds(new Set());
      setPendingAttendanceSessionIds(new Set());
      setLoadedSlices({ subjectKey: '', grades: false, attendance: false });
      setLoadingSubjectData(false);
      return;
    }

    const subjectKey = `${selectedClassId}:${selectedSubjectId}`;
    activeSubjectLoadKeyRef.current = subjectKey;
    setChapters([]);
    setActivities([]);
    setGrades({});
    setGradeRecordMeta({});
    setSessions([]);
    setPendingGradeStudentIds(new Set());
    setPendingAttendanceSessionIds(new Set());
    setLoadedSlices({ subjectKey, grades: false, attendance: false });
    setLoadingSubjectData(true);

    let chaptersReady = false;
    let activitiesReady = false;
    let gradesReady = false;
    let attendanceReady = false;

    const markReadyState = () => {
      if (activeSubjectLoadKeyRef.current !== subjectKey) return;
      const gReady = chaptersReady && activitiesReady && gradesReady;
      setLoadedSlices({
        subjectKey,
        grades: gReady,
        attendance: attendanceReady,
      });
      if (gReady && attendanceReady) {
        setLoadingSubjectData(false);
      }
    };

    const handleSubError = (err: unknown) => {
      if (activeSubjectLoadKeyRef.current !== subjectKey) return;
      if (!isFirestoreOfflineError(err)) {
        setDataLoadError('Gagal memuat data nilai dan kehadiran.');
      }
      setLoadingSubjectData(false);
    };

    const unsubChapters = subscribeChapters(
      selectedClassId,
      selectedSubjectId,
      (payload) => {
        if (activeSubjectLoadKeyRef.current !== subjectKey) return;
        setChapters(payload.chapters);
        chaptersReady = true;
        markReadyState();
      },
      handleSubError,
    );

    const unsubActivities = subscribeActivities(
      selectedClassId,
      selectedSubjectId,
      (payload) => {
        if (activeSubjectLoadKeyRef.current !== subjectKey) return;
        setActivities(payload.activities);
        activitiesReady = true;
        markReadyState();
      },
      handleSubError,
    );

    const unsubGrades = subscribeStudentGrades(
      selectedClassId,
      selectedSubjectId,
      (payload) => {
        if (activeSubjectLoadKeyRef.current !== subjectKey) return;
        setGrades(payload.grades);
        setGradeRecordMeta(payload.recordMeta);
        setPendingGradeStudentIds(payload.pendingIds);
        gradesReady = true;
        markReadyState();
      },
      handleSubError,
    );

    const unsubAttendance = subscribeAttendanceSessions(
      selectedClassId,
      selectedSubjectId,
      (payload) => {
        if (activeSubjectLoadKeyRef.current !== subjectKey) return;
        setSessions(payload.sessions);
        setPendingAttendanceSessionIds(payload.pendingIds);
        attendanceReady = true;
        markReadyState();
      },
      handleSubError,
    );

    return () => {
      unsubChapters();
      unsubActivities();
      unsubGrades();
      unsubAttendance();
    };
  }, [authStatus, selectedClassId, selectedSubjectId]);

  // Manual refresh helper (non-blocking during normal saves since onSnapshot is live;
  // only fetches from server when explicitly forced while online).
  const loadSubjectData = useCallback(
    async (forceRefresh = false) => {
      if (authStatus !== 'authorized' || !selectedClassId || !selectedSubjectId) return;
      if (!forceRefresh) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      const subjectKey = `${selectedClassId}:${selectedSubjectId}`;
      setLoadingSubjectData(true);
      try {
        const [chList, actList, gradeMap, sessList] = await Promise.all([
          listChapters(selectedClassId, selectedSubjectId, true),
          listActivities(selectedClassId, selectedSubjectId, true),
          listStudentGrades(selectedClassId, selectedSubjectId, true),
          listAttendanceSessions(selectedClassId, selectedSubjectId, true),
        ]);
        if (activeSubjectLoadKeyRef.current !== subjectKey) return;
        setChapters(chList);
        setActivities(actList);
        setGrades(gradeMap);
        setSessions(sessList);
        setLoadedSlices({ subjectKey, grades: true, attendance: true });
      } catch (err) {
        if (activeSubjectLoadKeyRef.current === subjectKey && !isFirestoreOfflineError(err)) {
          setDataLoadError('Gagal memuat ulang data nilai dan kehadiran.');
        }
      } finally {
        if (activeSubjectLoadKeyRef.current === subjectKey) {
          setLoadingSubjectData(false);
        }
      }
    },
    [authStatus, selectedClassId, selectedSubjectId],
  );

  const reloadSubjectDataAndSyncShare = useCallback(async () => {
    pendingShareSyncRef.current = true;
  }, []);

  // Dynamically resolve class & subject labels from Master Data by stable ID
  // so Master Class / Major / Subject renames never break or hide workspace links.
  const resolvedClasses = useMemo(() => {
    const majorById = Object.fromEntries(masterMajors.map((mj) => [mj.id, mj]));
    const masterClassById = Object.fromEntries(masterClasses.map((mc) => [mc.id, mc]));
    const resolved = classes.map((c) => {
      if (!c.masterClassId || c.majorName?.includes(',')) return c;
      const mc = masterClassById[c.masterClassId];
      if (!mc) return c;
      const maj = mc.majorId ? majorById[mc.majorId] : undefined;
      return {
        ...c,
        name: mc.name,
        gradeLevel: mc.gradeLevel,
        majorId: mc.majorId,
        majorName: maj?.name || mc.majorName,
        homeroomTeacher: mc.homeroomTeacher || c.homeroomTeacher,
      };
    });
    return sortClassesNewestFirst(resolved);
  }, [classes, masterClasses, masterMajors]);

  const resolvedSubjects = useMemo(() => {
    const masterSubjectById = Object.fromEntries(masterSubjects.map((ms) => [ms.id, ms]));
    return subjects.map((s) => {
      if (!s.masterSubjectId) return s;
      const ms = masterSubjectById[s.masterSubjectId];
      if (!ms) return s;
      return {
        ...s,
        name: ms.name,
        isVocationalB5: ms.isVocationalB5,
      };
    });
  }, [subjects, masterSubjects]);

  const selectedClass = resolvedClasses.find((c) => c.id === selectedClassId) || null;
  const selectedSubject = resolvedSubjects.find((s) => s.id === selectedSubjectId) || null;
  const canCreateClass = authStatus === 'authorized';

  // Sync combined grade weights from the selected subject persisted in Firestore
  useEffect(() => {
    setWeights(normalizeCombinedWeights(selectedSubject?.combinedWeights));
  }, [
    selectedSubject?.id,
    selectedSubject?.combinedWeights?.attendance,
    selectedSubject?.combinedWeights?.daily,
    selectedSubject?.combinedWeights?.midSemester,
    selectedSubject?.combinedWeights?.semester,
  ]);

  // Selective masterStudents loader for active teaching context:
  // Only fetches students for the currently selected class (+ its merge scope when needed)
  // instead of reading all 1,000 school students on every teacher login.
  const neededMasterClassIdsKey = useMemo(() => {
    if (activeTab === 'master' || !selectedClass?.masterClassId) return '';
    const ids = new Set<string>([selectedClass.masterClassId]);
    (selectedSubject?.mergedMasterClassIds || []).forEach((id) => {
      if (id) ids.add(id);
    });

    const needCombinedClasses =
      activeTab === 'combined' ||
      activeTab === 'reportCard' ||
      activeTab === 'excel' ||
      Boolean(shareModalTarget);

    if (needCombinedClasses) {
      const activeMergeRules = masterMergeRules.filter((r) => r.active !== false);
      const selectedMasterClass =
        masterClasses.find((mc) => mc.id === selectedClass.masterClassId) || null;
      if (selectedSubject) {
        const matchedRule = activeMergeRules.find((r) => {
          const subjectMatch = selectedSubject.masterSubjectId
            ? r.masterSubjectId === selectedSubject.masterSubjectId
            : r.masterSubjectName.trim().toLowerCase() === selectedSubject.name.trim().toLowerCase();
          if (!subjectMatch) return false;
          if (r.targetMasterClassId === selectedClass.masterClassId) return true;
          return (
            r.applyToSourceClasses &&
            r.sourceMasterClassIds.includes(selectedClass.masterClassId || '')
          );
        });
        if (matchedRule) {
          matchedRule.sourceMasterClassIds.forEach((id) => {
            if (id) ids.add(id);
          });
        }
      }
      if (isGeneralMajorClass(selectedMasterClass || selectedClass)) {
        const targetGrade =
          selectedMasterClass?.gradeLevel ||
          selectedClass.gradeLevel ||
          (isGradeXClass(selectedClass) ? 'X' : 'Lainnya');
        if (targetGrade !== 'Lainnya') {
          masterClasses
            .filter((mc) => mc.gradeLevel === targetGrade)
            .forEach((mc) => ids.add(mc.id));
        }
      }
    }

    return Array.from(ids).sort().join(',');
  }, [
    activeTab,
    shareModalTarget,
    selectedClass,
    selectedSubject,
    masterMergeRules,
    masterClasses,
  ]);

  useEffect(() => {
    if (authStatus !== 'authorized' || !neededMasterClassIdsKey) {
      setPendingMasterStudentIds(new Set());
      return;
    }
    const classIds = neededMasterClassIdsKey.split(',').filter(Boolean);
    const unsub = subscribeMasterStudentsByClassIds(
      classIds,
      canManageMasterStudents,
      (payload) => {
        setMasterStudents((prev) => {
          const fetchedClassSet = new Set(classIds);
          const kept = prev.filter((s) => !fetchedClassSet.has(s.masterClassId));
          const byId = new Map<string, MasterStudent>();
          kept.forEach((s) => byId.set(s.id, s));
          payload.students.forEach((s) => byId.set(s.id, s));
          return Array.from(byId.values()).sort(
            (a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'id'),
          );
        });
        setPendingMasterStudentIds(payload.pendingIds);
      },
    );
    return () => {
      unsub();
    };
  }, [authStatus, neededMasterClassIdsKey, canManageMasterStudents]);

  // 1) Separate student roster for Kelas & Mapel, Penilaian, and Daftar Hadir:
  //    Each class/major keeps its own student list (only merged if a manual Grade X merger was applied).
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

    const subjectMergedClassIds = (selectedSubject?.mergedMasterClassIds || []).filter(Boolean);
    let matched: MasterStudent[] = [];
    let label = selectedClass.majorName
      ? `Tersinkronisasi dari Data Induk · ${selectedClass.name} (${selectedClass.majorName})`
      : `Tersinkronisasi otomatis dari Data Induk (${selectedClass.name})`;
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
    } else {
      matched = activeMasterStudents.filter(
        (ms) => ms.masterClassId === selectedClass.masterClassId,
      );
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
  }, [selectedClass, selectedSubject, masterStudents, masterClasses, legacyStudents]);

  // 2) Merged student scope ONLY for Rekap Gabungan & Ekspor Excel
  const combinedScope = useMemo(() => {
    if (!selectedClass || !selectedClass.masterClassId) {
      return {
        combinedStudents: students,
        sourceMasterClassIds: [] as string[],
      };
    }

    const subjectMergedClassIds = (selectedSubject?.mergedMasterClassIds || []).filter(Boolean);
    if (subjectMergedClassIds.length > 0) {
      return {
        combinedStudents: students,
        sourceMasterClassIds: [] as string[],
      };
    }

    const activeMasterStudents = masterStudents.filter((s) => s.active !== false);
    const activeMergeRules = masterMergeRules.filter((r) => r.active !== false);
    const selectedMasterClass =
      masterClasses.find((mc) => mc.id === selectedClass.masterClassId) || null;
    const isGeneralMajor = isGeneralMajorClass(selectedMasterClass || selectedClass);
    const isGradeX = isGradeXClass(selectedClass);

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
    let sourceMasterClassIds: string[] = [];

    if (matchedMergeRule) {
      sourceMasterClassIds = [...matchedMergeRule.sourceMasterClassIds];
      matched = activeMasterStudents.filter((ms) => {
        if (!sourceMasterClassIds.includes(ms.masterClassId)) return false;
        if (matchedMergeRule.sourceMajorIds && matchedMergeRule.sourceMajorIds.length > 0) {
          return matchedMergeRule.sourceMajorIds.includes(ms.majorId);
        }
        return true;
      });
    } else if (isGeneralMajor) {
      const targetGrade =
        selectedMasterClass?.gradeLevel ||
        selectedClass.gradeLevel ||
        (isGradeX ? 'X' : 'Lainnya');
      if (targetGrade !== 'Lainnya') {
        sourceMasterClassIds = masterClasses
          .filter((mc) => mc.gradeLevel === targetGrade)
          .map((mc) => mc.id);
        matched = activeMasterStudents.filter((ms) => ms.gradeLevel === targetGrade);
      }
    }

    if (matched.length === 0) {
      return {
        combinedStudents: students,
        sourceMasterClassIds: [] as string[],
      };
    }

    const sorted = [...matched].sort(
      (a, b) => a.name.localeCompare(b.name, 'id') || a.nis.localeCompare(b.nis, 'id'),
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
      combinedStudents: mapped,
      sourceMasterClassIds,
    };
  }, [
    selectedClass,
    selectedSubject,
    students,
    masterStudents,
    masterMergeRules,
    masterClasses,
  ]);

  // Stable fetch key for sibling class recap data: NEVER depends on chapters/activities/grades/sessions
  // so editing a score or attendance in the active class never triggers duplicate Firestore sibling fetches.
  const siblingFetchKey = useMemo(() => {
    if (
      (activeTab !== 'combined' && activeTab !== 'reportCard' && activeTab !== 'excel' && !shareModalTarget) ||
      !selectedClass ||
      !selectedSubject ||
      combinedScope.sourceMasterClassIds.length === 0
    ) {
      return '';
    }
    return [
      selectedClass.id,
      selectedSubject.id,
      [...combinedScope.sourceMasterClassIds].sort().join(','),
      resolvedClasses.length,
    ].join('|');
  }, [
    activeTab,
    shareModalTarget,
    selectedClass,
    selectedSubject,
    combinedScope.sourceMasterClassIds,
    resolvedClasses.length,
  ]);

  useEffect(() => {
    if (!siblingFetchKey || !selectedClass || !selectedSubject) {
      setRawSiblingRecap(null);
      return;
    }
    let cancelled = false;

    const loadSiblingRecapData = async () => {
      const targetYear = selectedClass.academicYear;
      const targetSemester = selectedClass.semester || 'Ganjil';
      const sourceSet = new Set(combinedScope.sourceMasterClassIds);

      const siblingClasses = resolvedClasses.filter(
        (c) =>
          c.id !== selectedClass.id &&
          c.masterClassId &&
          sourceSet.has(c.masterClassId) &&
          c.academicYear === targetYear &&
          (c.semester || 'Ganjil') === targetSemester &&
          (!selectedClass.createdBy || c.createdBy === selectedClass.createdBy),
      );

      if (siblingClasses.length === 0) {
        if (!cancelled) {
          setRawSiblingRecap({
            key: siblingFetchKey,
            payloads: [],
          });
        }
        return;
      }

      try {
        const fetched = await Promise.all(
          siblingClasses.map(async (sibClass) => {
            const sibSubjects = await listSubjects(sibClass.id, isAdmin);
            const matchedSibSubject = sibSubjects.find((sub) => {
              if (selectedSubject.masterSubjectId && sub.masterSubjectId) {
                return sub.masterSubjectId === selectedSubject.masterSubjectId;
              }
              return (
                sub.name.trim().toLowerCase() === selectedSubject.name.trim().toLowerCase()
              );
            });
            if (!matchedSibSubject) return null;
            const [sibChapters, sibActivities, sibGrades, sibSessions] = await Promise.all([
              listChapters(sibClass.id, matchedSibSubject.id),
              listActivities(sibClass.id, matchedSibSubject.id),
              listStudentGrades(sibClass.id, matchedSibSubject.id),
              listAttendanceSessions(sibClass.id, matchedSibSubject.id),
            ]);
            return { sibChapters, sibActivities, sibGrades, sibSessions };
          }),
        );

        if (!cancelled) {
          setRawSiblingRecap({
            key: siblingFetchKey,
            payloads: fetched.filter((p): p is RawSiblingPayload => p !== null),
          });
        }
      } catch {
        if (!cancelled) setRawSiblingRecap(null);
      }
    };

    void loadSiblingRecapData();
    return () => {
      cancelled = true;
    };
  }, [
    siblingFetchKey,
    selectedClass,
    selectedSubject,
    combinedScope.sourceMasterClassIds,
    resolvedClasses,
    isAdmin,
  ]);

  // Pure in-memory merge of current class data + cached sibling payloads (0 Firestore calls on local edits)
  const effectiveCombinedRecap = useMemo(() => {
    if (!rawSiblingRecap || rawSiblingRecap.key !== siblingFetchKey || rawSiblingRecap.payloads.length === 0) {
      return { chapters, activities, grades, sessions };
    }

    const mergedChapters: Chapter[] = chapters.map((c) => ({ ...c }));
    const mergedActivities: LearningActivity[] = activities.map((a) => ({ ...a }));
    const mergedGrades: Record<string, Record<string, number | null>> = {};
    Object.entries(grades).forEach(([stuId, scoreMap]) => {
      mergedGrades[stuId] = { ...scoreMap };
    });
    const mergedSessions: AttendanceSession[] = sessions.map((s) => ({
      ...s,
      records: { ...(s.records || {}) },
    }));

    const normChTitle = (title: string) =>
      (stripBabPrefix(title) || title).trim().toLowerCase();

    for (const payload of rawSiblingRecap.payloads) {
      const chapterMap: Record<string, string> = {};
      payload.sibChapters.forEach((sibCh, idx) => {
        const targetKey = normChTitle(sibCh.title);
        const foundByTitle = mergedChapters.find((mc) => normChTitle(mc.title) === targetKey);
        if (foundByTitle) {
          chapterMap[sibCh.id] = foundByTitle.id;
        } else if (mergedChapters[idx]) {
          chapterMap[sibCh.id] = mergedChapters[idx].id;
        } else {
          mergedChapters.push({ ...sibCh });
          chapterMap[sibCh.id] = sibCh.id;
        }
      });

      const activityMap: Record<string, string> = {};
      payload.sibActivities.forEach((sibAct) => {
        const mappedChId = sibAct.chapterId ? chapterMap[sibAct.chapterId] || sibAct.chapterId : undefined;
        const normActTitle = sibAct.title.trim().toLowerCase();

        let matchedAct = mergedActivities.find((ma) => {
          if (ma.category !== sibAct.category) return false;
          if (sibAct.category === 'chapter_activity') {
            return ma.chapterId === mappedChId && ma.title.trim().toLowerCase() === normActTitle;
          }
          return true;
        });

        if (!matchedAct && sibAct.category === 'chapter_activity') {
          const sibSameChapterActs = payload.sibActivities.filter(
            (a) => a.category === 'chapter_activity' && a.chapterId === sibAct.chapterId,
          );
          const sibIdx = sibSameChapterActs.findIndex((a) => a.id === sibAct.id);
          const targetSameChapterActs = mergedActivities.filter(
            (a) => a.category === 'chapter_activity' && a.chapterId === mappedChId,
          );
          if (sibIdx >= 0 && targetSameChapterActs[sibIdx]) {
            matchedAct = targetSameChapterActs[sibIdx];
          }
        }

        if (matchedAct) {
          activityMap[sibAct.id] = matchedAct.id;
        } else {
          mergedActivities.push({
            ...sibAct,
            chapterId: mappedChId ?? sibAct.chapterId,
          });
          activityMap[sibAct.id] = sibAct.id;
        }
      });

      Object.entries(payload.sibGrades).forEach(([stuId, scoreMap]) => {
        if (!mergedGrades[stuId]) mergedGrades[stuId] = {};
        Object.entries(scoreMap || {}).forEach(([oldActId, val]) => {
          if (typeof val === 'number' && !Number.isNaN(val)) {
            const targetActId = activityMap[oldActId] || oldActId;
            if (
              mergedGrades[stuId][targetActId] === undefined ||
              mergedGrades[stuId][targetActId] === null
            ) {
              mergedGrades[stuId][targetActId] = val;
            }
          }
        });
      });

      payload.sibSessions.forEach((sibSess) => {
        const matchedSess = mergedSessions.find(
          (ms) => ms.meetingNumber === sibSess.meetingNumber,
        );
        if (matchedSess) {
          matchedSess.records = {
            ...(sibSess.records || {}),
            ...(matchedSess.records || {}),
          };
        } else {
          mergedSessions.push({
            ...sibSess,
            records: { ...(sibSess.records || {}) },
          });
        }
      });
    }

    mergedSessions.sort(
      (a, b) => a.meetingNumber - b.meetingNumber || a.date.localeCompare(b.date),
    );

    return {
      chapters: mergedChapters,
      activities: mergedActivities,
      grades: mergedGrades,
      sessions: mergedSessions,
    };
  }, [rawSiblingRecap, siblingFetchKey, chapters, activities, grades, sessions]);

  const currentSubjectKey =
    selectedClass && selectedSubject ? `${selectedClass.id}:${selectedSubject.id}` : '';
  const hasGradesLoaded =
    Boolean(currentSubjectKey) &&
    loadedSlices.subjectKey === currentSubjectKey &&
    loadedSlices.grades;
  const hasAttendanceLoaded =
    Boolean(currentSubjectKey) &&
    loadedSlices.subjectKey === currentSubjectKey &&
    loadedSlices.attendance;
  const hasCombinedScope = combinedScope.sourceMasterClassIds.length > 0;
  const siblingRecapReady =
    !hasCombinedScope ||
    (Boolean(siblingFetchKey) && rawSiblingRecap?.key === siblingFetchKey);
  const canIncludeCombinedSnapshot =
    hasCombinedScope && hasGradesLoaded && hasAttendanceLoaded && siblingRecapReady;

  useEffect(() => {
    if (!pendingShareSyncRef.current || !selectedClass || !selectedSubject || !isOnline) return;
    pendingShareSyncRef.current = false;
    void syncActiveSharedAcademicLink({
      schoolClass: selectedClass,
      subject: selectedSubject,
      teacherDisplayName:
        selectedSubject.teacherEmail?.trim().toLowerCase() ===
        staffProfile?.email?.trim().toLowerCase()
          ? staffProfile?.displayName
          : undefined,
      weights,
      students: students.length > 0 ? students : undefined,
      chapters: hasGradesLoaded ? chapters : undefined,
      activities: hasGradesLoaded ? activities : undefined,
      grades: hasGradesLoaded ? grades : undefined,
      sessions: hasAttendanceLoaded ? sessions : undefined,
      combinedStudents: canIncludeCombinedSnapshot
        ? combinedScope.combinedStudents
        : undefined,
      combinedChapters: canIncludeCombinedSnapshot
        ? effectiveCombinedRecap.chapters
        : undefined,
      combinedActivities: canIncludeCombinedSnapshot
        ? effectiveCombinedRecap.activities
        : undefined,
      combinedGrades: canIncludeCombinedSnapshot
        ? effectiveCombinedRecap.grades
        : undefined,
      combinedSessions: canIncludeCombinedSnapshot
        ? effectiveCombinedRecap.sessions
        : undefined,
      preserveExistingCombined: hasCombinedScope && !canIncludeCombinedSnapshot,
    });
  }, [
    chapters,
    activities,
    grades,
    sessions,
    hasGradesLoaded,
    hasAttendanceLoaded,
    hasCombinedScope,
    canIncludeCombinedSnapshot,
    selectedClass,
    selectedSubject,
    weights,
    students,
    combinedScope.combinedStudents,
    effectiveCombinedRecap,
  ]);

  // One-shot self-healing sync: repairs any previously saved shared link whose sessions or Non-Tes meta drifted out of sync
  useEffect(() => {
    if (!selectedClass || !selectedSubject || !hasAttendanceLoaded) return;
    const shortId = resolveSubjectShortId(selectedSubject, selectedClass);
    const healSig = [
      shortId,
      sessions.length,
      canIncludeCombinedSnapshot ? effectiveCombinedRecap.sessions.length : 'no-comb',
      selectedSubject.nonTestSource || '',
      JSON.stringify(selectedSubject.nonTestActivityIds ?? null),
      selectedSubject.reportFormatId || '',
    ].join('|');
    if (healedShareKeyRef.current === healSig) return;

    let cancelled = false;
    void (async () => {
      try {
        const existing = await getSharedAcademicLink(shortId);
        if (cancelled) return;
        healedShareKeyRef.current = healSig;
        if (!existing || !existing.enabled) return;

        const driftedMainSessions =
          sessions.length > 0 && (existing.sessions?.length ?? 0) !== sessions.length;
        const driftedCombinedSessions =
          canIncludeCombinedSnapshot &&
          effectiveCombinedRecap.sessions.length > 0 &&
          (existing.combinedSessions?.length ?? 0) !== effectiveCombinedRecap.sessions.length;
        const driftedNonTestSource =
          Boolean(selectedSubject.nonTestSource) &&
          existing.meta?.nonTestSource !== selectedSubject.nonTestSource;
        const driftedNonTestActivityIds =
          selectedSubject.nonTestActivityIds !== undefined &&
          JSON.stringify(existing.meta?.nonTestActivityIds ?? null) !==
            JSON.stringify(selectedSubject.nonTestActivityIds);
        const driftedFormatId =
          Boolean(selectedSubject.reportFormatId) &&
          existing.meta?.reportFormatId !== selectedSubject.reportFormatId;

        if (
          driftedMainSessions ||
          driftedCombinedSessions ||
          driftedNonTestSource ||
          driftedNonTestActivityIds ||
          driftedFormatId
        ) {
          await syncActiveSharedAcademicLink({
            schoolClass: selectedClass,
            subject: selectedSubject,
            teacherDisplayName:
              selectedSubject.teacherEmail?.trim().toLowerCase() ===
              staffProfile?.email?.trim().toLowerCase()
                ? staffProfile?.displayName
                : undefined,
            weights,
            students: students.length > 0 ? students : undefined,
            chapters: hasGradesLoaded ? chapters : undefined,
            activities: hasGradesLoaded ? activities : undefined,
            grades: hasGradesLoaded ? grades : undefined,
            sessions,
            combinedStudents: canIncludeCombinedSnapshot
              ? combinedScope.combinedStudents
              : undefined,
            combinedChapters: canIncludeCombinedSnapshot
              ? effectiveCombinedRecap.chapters
              : undefined,
            combinedActivities: canIncludeCombinedSnapshot
              ? effectiveCombinedRecap.activities
              : undefined,
            combinedGrades: canIncludeCombinedSnapshot
              ? effectiveCombinedRecap.grades
              : undefined,
            combinedSessions: canIncludeCombinedSnapshot
              ? effectiveCombinedRecap.sessions
              : undefined,
            preserveExistingCombined: hasCombinedScope && !canIncludeCombinedSnapshot,
          });
        }
      } catch {
        // Silent self-heal: ignore transient errors
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    selectedClass,
    selectedSubject,
    hasGradesLoaded,
    hasAttendanceLoaded,
    hasCombinedScope,
    canIncludeCombinedSnapshot,
    sessions,
    chapters,
    activities,
    grades,
    students,
    weights,
    combinedScope.combinedStudents,
    effectiveCombinedRecap,
    staffProfile?.displayName,
    staffProfile?.email,
  ]);

  useEffect(() => {
    if (!selectedClass || !selectedSubject || !staffProfile?.displayName) return;
    const subjectEmail = (selectedSubject.teacherEmail || '').trim().toLowerCase();
    const staffEmail = (staffProfile.email || '').trim().toLowerCase();
    if (!subjectEmail || subjectEmail !== staffEmail) return;
    const latestName = staffProfile.displayName.trim();
    if (!latestName || (selectedSubject.teacherName || '').trim() === latestName) return;

    let cancelled = false;
    void ensureSubjectTeacherDisplayName(selectedClass, selectedSubject, latestName).then(
      (didUpdate) => {
        if (!cancelled && didUpdate) {
          setSubjects((prev) =>
            prev.map((s) => (s.id === selectedSubject.id ? { ...s, teacherName: latestName } : s)),
          );
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [selectedClass, selectedSubject, staffProfile?.email, staffProfile?.displayName]);

  const overviewStats = useMemo(() => {
    const attScores = students
      .map((s) => computeAttendanceSummary(s.id, sessions).score)
      .filter((v): v is number => v !== null);
    const avgAtt = computeAverage(attScores);

    const dailyActs = activities.filter((a) => isDailyActivity(a));
    const dailyAvgs = students
      .map((s) => computeAverage(dailyActs.map((a) => grades[s.id]?.[a.id])))
      .filter((v): v is number => v !== null);
    const avgDaily = computeAverage(dailyAvgs);

    return {
      studentCount: students.length,
      chapterCount: chapters.length,
      activityCount: activities.length,
      sessionCount: sessions.length,
      avgAtt,
      avgDaily,
    };
  }, [students, sessions, activities, grades, chapters]);

  const syncNavScrollShadow = useCallback(
    (
      el: HTMLElement | null,
      setter: React.Dispatch<React.SetStateAction<{ top: boolean; bottom: boolean }>>,
    ) => {
      if (!el) {
        setter((prev) => (prev.top || prev.bottom ? { top: false, bottom: false } : prev));
        return;
      }
      const nextTop = el.scrollTop > 1;
      const nextBottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      setter((prev) =>
        prev.top === nextTop && prev.bottom === nextBottom
          ? prev
          : { top: nextTop, bottom: nextBottom },
      );
    },
    [],
  );

  useEffect(() => {
    if (authStatus !== 'authorized') return;
    const syncAll = () => {
      syncNavScrollShadow(desktopNavRef.current, setDesktopNavShadow);
      syncNavScrollShadow(mobileNavRef.current, setMobileNavShadow);
    };
    const rafId = window.requestAnimationFrame(syncAll);
    window.addEventListener('resize', syncAll);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncAll);
      if (desktopNavRef.current) ro.observe(desktopNavRef.current);
      if (mobileNavRef.current) ro.observe(mobileNavRef.current);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncAll);
      ro?.disconnect();
    };
  }, [
    authStatus,
    sidebarCollapsed,
    mobileMenuOpen,
    adminViewMode,
    operatorViewMode,
    isAdmin,
    canManageMasterData,
    canUseTeachingWorkspace,
    canViewTeacherClasses,
    canAccessReportCardModule,
    canAccessExcelModule,
    syncNavScrollShadow,
  ]);

  useEffect(() => {
    if (authStatus !== 'authorized') {
      setMainHeaderShadow(false);
      setMobileFooterShadow(false);
      return;
    }

    const syncMainScrollShadows = () => {
      const scroller = isFullscreen && appRootRef.current ? appRootRef.current : null;
      const scrollTop = scroller
        ? scroller.scrollTop
        : window.scrollY || document.documentElement?.scrollTop || 0;
      const clientHeight = scroller
        ? scroller.clientHeight
        : window.innerHeight || document.documentElement?.clientHeight || 0;
      const scrollHeight = scroller
        ? scroller.scrollHeight
        : document.documentElement?.scrollHeight || document.body?.scrollHeight || 0;

      const nextTop = scrollTop > 1;
      const nextBottom = scrollTop + clientHeight < scrollHeight - 1;
      setMainHeaderShadow((prev) => (prev === nextTop ? prev : nextTop));
      setMobileFooterShadow((prev) => (prev === nextBottom ? prev : nextBottom));
    };

    const rafId = window.requestAnimationFrame(syncMainScrollShadows);
    const settleTimerId = window.setTimeout(syncMainScrollShadows, 240);
    const scrollTarget: Window | HTMLDivElement =
      isFullscreen && appRootRef.current ? appRootRef.current : window;
    scrollTarget.addEventListener('scroll', syncMainScrollShadows, { passive: true });
    window.addEventListener('resize', syncMainScrollShadows);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncMainScrollShadows);
      if (isFullscreen && appRootRef.current) {
        ro.observe(appRootRef.current);
        Array.from(appRootRef.current.children).forEach((child) => {
          if (child instanceof HTMLElement) ro?.observe(child);
        });
      } else if (document.body) {
        ro.observe(document.body);
      }
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimerId);
      ro?.disconnect();
      scrollTarget.removeEventListener('scroll', syncMainScrollShadows);
      window.removeEventListener('resize', syncMainScrollShadows);
    };
  }, [authStatus, isFullscreen, activeTab]);

  useEffect(() => {
    if (!authReady || authStatus !== 'authorized') return;
    const asideEl = desktopSidebarRef.current;
    if (!asideEl) return;

    const handleSidebarWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      const navEl = desktopNavRef.current;
      if (!navEl) {
        e.preventDefault();
        return;
      }
      const inNav = navEl.contains(e.target as Node);
      const canScroll = navEl.scrollHeight > navEl.clientHeight + 1;
      if (!inNav || !canScroll) {
        e.preventDefault();
        return;
      }
      const atTop = navEl.scrollTop <= 0 && e.deltaY < 0;
      const atBottom =
        navEl.scrollTop + navEl.clientHeight >= navEl.scrollHeight - 1 && e.deltaY > 0;
      if (atTop || atBottom) {
        e.preventDefault();
      }
    };

    asideEl.addEventListener('wheel', handleSidebarWheel, { passive: false });
    return () => {
      asideEl.removeEventListener('wheel', handleSidebarWheel);
    };
  }, [authReady, authStatus]);

  const isInitialClassesPending =
    authStatus === 'authorized' &&
    !dataLoadError &&
    (!hasLoadedClassesOnce || (loadingClasses && classes.length === 0));
  const isClassChildrenPending =
    Boolean(selectedClassId) &&
    !dataLoadError &&
    (loadingClassChildren || loadedChildrenClassId !== selectedClassId);
  const isTeachingContextPending = isInitialClassesPending || isClassChildrenPending;
  const isTabWaitingForClasses =
    isInitialClassesPending &&
    (activeTab === 'overview' ||
      activeTab === 'classes' ||
      activeTab === 'teacherClasses' ||
      activeTab === 'grades' ||
      activeTab === 'attendance' ||
      activeTab === 'combined' ||
      activeTab === 'reportCard' ||
      activeTab === 'excel');
  const isGradesInitialLoading =
    !dataLoadError &&
    Boolean(selectedClass && selectedSubject) &&
    !hasGradesLoaded;
  const isGradesRefreshing = loadingSubjectData && hasGradesLoaded;
  const isAttendanceInitialLoading =
    !dataLoadError &&
    (isClassChildrenPending ||
      (Boolean(selectedClass && selectedSubject) && !hasAttendanceLoaded));
  const isAttendanceRefreshing =
    !isClassChildrenPending && loadingSubjectData && hasAttendanceLoaded;
  const isCombinedInitialLoading =
    !dataLoadError &&
    Boolean(selectedClass && selectedSubject) &&
    (!hasGradesLoaded || !hasAttendanceLoaded);
  const isCombinedRefreshing =
    loadingSubjectData && hasGradesLoaded && hasAttendanceLoaded;
  const showOverviewKpiSkeleton = useDelayedLoading(
    Boolean(selectedClassId) && (isClassChildrenPending || isCombinedInitialLoading),
    150,
  );

  const isInitialAuthLoading = !authReady || authStatus === 'loading';
  useLockScrollAndZoom(isInitialAuthLoading);

  if (isInitialAuthLoading) {
    const blockInteraction = (e: React.SyntheticEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        onClick={blockInteraction}
        onMouseDown={blockInteraction}
        onPointerDown={blockInteraction}
        onTouchStart={blockInteraction}
        onDoubleClick={blockInteraction}
        onContextMenu={blockInteraction}
        className="fixed inset-0 z-[100] w-screen h-[100dvh] flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6 text-center overflow-hidden overscroll-none touch-none select-none cursor-default"
      >
        <div className="pointer-events-none select-none flex flex-col items-center justify-center gap-3">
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
    ...(canManageMasterData ? [{ id: 'master' as NavTab, label: 'Data Induk', icon: Database }] : []),
    ...(canUseTeachingClasses ? [{ id: 'classes' as NavTab, label: 'Kelas & Mapel', icon: Layers }] : []),
    ...(canViewTeacherClasses ? [{ id: 'teacherClasses' as NavTab, label: 'Data Kelas Guru', icon: FolderKanban }] : []),
    ...(canUseTeachingGrades ? [{ id: 'grades' as NavTab, label: 'Penilaian', icon: ClipboardList }] : []),
    ...(canUseTeachingAttendance ? [{ id: 'attendance' as NavTab, label: 'Daftar Hadir', icon: CalendarCheck2 }] : []),
    ...(canUseTeachingCombined ? [{ id: 'combined' as NavTab, label: 'Evaluasi Belajar', icon: BookOpen }] : []),
    ...(canAccessReportCardModule ? [{ id: 'reportCard' as NavTab, label: 'Nilai Rapor', icon: Award }] : []),
    ...(canAccessExcelModule ? [{ id: 'excel' as NavTab, label: 'Ekspor Excel', icon: FileSpreadsheet }] : []),
    { id: 'history', label: 'Riwayat', icon: History },
    ...(canManageAccounts ? [{ id: 'accounts' as NavTab, label: 'Kelola Akun', icon: ShieldCheck }] : []),
    ...(canViewDbMonitor ? [{ id: 'dbMonitor' as NavTab, label: 'Monitor & Efisiensi', icon: Activity }] : []),
  ];

  const mobileTabs: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = canUseTeachingWorkspace
    ? [
        ...(canUseTeachingClasses ? [{ id: 'classes' as NavTab, label: 'Kelas', icon: Layers }] : []),
        ...(canUseTeachingGrades ? [{ id: 'grades' as NavTab, label: 'Nilai', icon: ClipboardList }] : []),
        ...(canUseTeachingAttendance ? [{ id: 'attendance' as NavTab, label: 'Hadir', icon: CalendarCheck2 }] : []),
        ...(canUseTeachingCombined ? [{ id: 'combined' as NavTab, label: 'Evaluasi', icon: BookOpen }] : []),
        ...(canAccessReportCardModule ? [{ id: 'reportCard' as NavTab, label: 'Rapor', icon: Award }] : []),
        ...(canAccessExcelModule ? [{ id: 'excel' as NavTab, label: 'Excel', icon: FileSpreadsheet }] : []),
      ]
    : [
        { id: 'overview', label: 'Ringkasan', icon: LayoutDashboard },
        ...(canManageMasterData ? [{ id: 'master' as NavTab, label: 'Data Induk', icon: Database }] : []),
        ...(canViewTeacherClasses ? [{ id: 'teacherClasses' as NavTab, label: 'Kelas Guru', icon: FolderKanban }] : []),
        ...(canAccessReportCardModule ? [{ id: 'reportCard' as NavTab, label: 'Rapor', icon: Award }] : []),
        ...(canManageExcelFormats ? [{ id: 'excel' as NavTab, label: 'Excel', icon: FileSpreadsheet }] : []),
        { id: 'history', label: 'Riwayat', icon: History },
      ];

  const navigateToTab = (nextTab: NavTab) => {
    if (nextTab === activeTab) return;
    const prevMobileIdx = mobileTabs.findIndex((t) => t.id === activeTab);
    const nextMobileIdx = mobileTabs.findIndex((t) => t.id === nextTab);
    if (prevMobileIdx !== -1 && nextMobileIdx !== -1) {
      setTabDirection(nextMobileIdx > prevMobileIdx ? 1 : -1);
    } else {
      setTabDirection(0);
    }
    setActiveTab(nextTab);
    if (typeof window !== 'undefined' && window.scrollY > 120) {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  };

  const overviewQuickCardCount =
    (canUseTeachingWorkspace ? 3 : 0) +
    (!canUseTeachingWorkspace && canManageMasterData ? 1 : 0) +
    (!canUseTeachingWorkspace && canViewTeacherClasses ? 1 : 0) +
    (canAccessReportCardModule ? 1 : 0) +
    (canAccessExcelModule ? 1 : 0);

  const renderActiveTabSkeleton = (tab: NavTab) => {
    switch (tab) {
      case 'overview':
        return (
          <DashboardOverviewSkeleton
            canManageMasterData={canManageMasterData}
            canUseTeachingWorkspace={canUseTeachingWorkspace}
            quickCardCount={overviewQuickCardCount}
          />
        );
      case 'master':
        return <MasterDataPageSkeleton tabCount={allowedMasterTabs.length || 4} />;
      case 'classes':
        return (
          <ClassSubjectPageSkeleton
            isAdmin={isAdmin}
            canManageMasterData={canManageMasterData}
            canCreateClass={canCreateClass}
            canViewTeacherClasses={canViewTeacherClasses}
          />
        );
      case 'teacherClasses':
        return <TeacherClassesPageSkeleton />;
      case 'grades':
        return (
          <GradesPageSkeleton
            canManageExamSchedule={canManageExamSchedules}
            canManageGradingPolicy={canManageGradingPolicy}
            canManageGradingLockOverrides={canManageGradingLockOverrides}
            canShare={canUseTeachingShare}
          />
        );
      case 'attendance':
        return <AttendancePageSkeleton canShare={canUseTeachingShare} />;
      case 'combined':
        return <EvaluationPageSkeleton canShare={canUseTeachingShare} />;
      case 'reportCard':
        return (
          <ReportCardPageSkeleton
            canManageFormats={canManageReportCardFormats}
            hasSubjectContext={
              Boolean(selectedClass && selectedSubject) ||
              canUseTeachingReportCard ||
              !canManageReportCardFormats
            }
          />
        );
      case 'excel':
        return <ExcelMapperPageSkeleton canManageFormats={canManageExcelFormats} />;
      case 'history':
        return <HistoryPageSkeleton />;
      case 'accounts':
        return <AccountsPageSkeleton />;
      case 'dbMonitor':
        return <DbMonitorPageSkeleton />;
      default:
        return (
          <DashboardOverviewSkeleton
            canManageMasterData={canManageMasterData}
            canUseTeachingWorkspace={canUseTeachingWorkspace}
            quickCardCount={overviewQuickCardCount}
          />
        );
    }
  };

  const renderSubjectRequiredNotice = (
    targetLabel: string,
    extraContent?: React.ReactNode,
  ) => (
    <div className="flex-1 w-full flex flex-col items-center justify-center">
      <div className="w-full max-w-xl space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-10 text-center w-full">
          <BookOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <h3 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
            Pilih Kelas &amp; Mata Pelajaran
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 mb-5">
            Untuk membuka modul {targetLabel}, pastikan Anda telah membuat Kelas dan memilih Mata Pelajaran di bawah kelas tersebut.
          </p>
          <button
            type="button"
            onClick={() => navigateToTab('classes')}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 bg-teal-700 hover:bg-teal-800 active:scale-[0.98] text-white text-sm font-semibold rounded-xl transition-all cursor-pointer"
          >
            <Layers className="w-4 h-4" />
            Atur Kelas &amp; Mapel
          </button>
        </div>
        {extraContent}
      </div>
    </div>
  );

  return (
    <div
      ref={appRootRef}
      data-app-root="true"
      data-fullscreen-scroller={isFullscreen ? 'true' : undefined}
      className={`min-h-dvh w-full flex bg-slate-50 lg:bg-white dark:bg-slate-950 lg:dark:bg-slate-900 text-slate-900 dark:text-slate-100 ${
        isFullscreen ? 'fixed inset-0 z-50 overflow-y-auto overflow-x-hidden' : ''
      }`}
    >
      {/* Desktop Left Sidebar (Seamless L-Frame Chrome) */}
      <aside
        data-app-desktop-only="true"
        ref={desktopSidebarRef}
        className={`hidden lg:flex lg:sticky lg:top-0 lg:h-[100dvh] lg:max-h-[100dvh] overflow-hidden overscroll-none flex-col shrink-0 bg-white dark:bg-slate-900 transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          sidebarCollapsed ? 'w-[76px]' : 'w-[256px]'
        }`}
      >
        <div
          className={`sticky top-0 z-10 bg-white dark:bg-slate-900 h-16 lg:h-[calc(4rem+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] px-4 flex items-center gap-2 shrink-0 overflow-hidden transition-shadow duration-200 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between'
          } ${
            desktopNavShadow.top
              ? 'shadow-[0_6px_14px_-6px_rgba(15,23,42,0.14)] dark:shadow-[0_8px_18px_-6px_rgba(0,0,0,0.55)]'
              : 'shadow-none'
          }`}
        >
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => navigateToTab('overview')}
              className="flex items-center gap-2.5 text-left cursor-pointer min-w-0 group"
            >
              <div className="w-8 h-8 rounded-xl bg-teal-700 text-white shadow-xs flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-[1.03]">
                <GraduationCap className="w-4 h-4" />
              </div>
              <div className="flex flex-col justify-center min-w-0">
                <span className="font-bold font-display text-[15px] leading-[1.15] tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
                  SIAKAD Presisi
                </span>
                <span className="mt-0.5 text-[10.5px] font-normal leading-[1.2] text-slate-500 dark:text-slate-400 whitespace-nowrap truncate">
                  Sistem Informasi Akademik
                </span>
              </div>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 transition-colors cursor-pointer shrink-0"
            title={sidebarCollapsed ? 'Perluas Sidebar' : 'Ciutkan Sidebar'}
            aria-label={sidebarCollapsed ? 'Perluas Sidebar' : 'Ciutkan Sidebar'}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <LayoutGroup id="desktop-sidebar-nav">
          <nav
            ref={desktopNavRef}
            onScroll={(e) => syncNavScrollShadow(e.currentTarget, setDesktopNavShadow)}
            className="flex-1 min-h-0 px-3 pt-1 pb-3 space-y-1 overflow-y-auto overscroll-contain touch-pan-y"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateToTab(item.id)}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={`relative w-full min-h-[42px] flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                    active
                      ? 'text-teal-800 dark:text-teal-300 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-100'
                  } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
                >
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-active-bg"
                      transition={INDICATOR_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-xl bg-teal-50 dark:bg-teal-950/50"
                    />
                  )}
                  <Icon className="relative z-10 w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="relative z-10 truncate">{item.label}</span>}
                </button>
              );
            })}
          </nav>
        </LayoutGroup>

        <div
          className={`sticky bottom-0 z-10 bg-white dark:bg-slate-900 px-3 pb-3 pt-1 shrink-0 transition-shadow duration-200 ${
            desktopNavShadow.bottom
              ? 'shadow-[0_-6px_14px_-6px_rgba(15,23,42,0.14)] dark:shadow-[0_-8px_18px_-6px_rgba(0,0,0,0.55)]'
              : 'shadow-none'
          }`}
        >
          <div className="border-t border-slate-200/80 dark:border-slate-800/80 pt-3 space-y-2">
          {!sidebarCollapsed && staffProfile && (
            <div className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 space-y-2">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                  {staffProfile.displayName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {isAdmin
                    ? 'Administrator'
                    : isOperator
                      ? 'Operator'
                      : 'Guru Pengampu'}
                </p>
              </div>
              {isActualAdmin && (
                <ModeSegmentedSwitch
                  variant="sidebar"
                  ariaLabel="Pengalih Mode Admin dan Guru Pengampu"
                  value={adminViewMode}
                  onChange={handleSwitchAdminViewMode}
                  options={[
                    {
                      value: 'admin',
                      label: 'Admin',
                      icon: ShieldCheck,
                      tone: 'teal',
                    },
                    {
                      value: 'guru',
                      label: 'Guru',
                      icon: UserCheck,
                      tone: 'amber',
                    },
                  ]}
                />
              )}
              {showOperatorViewSwitcher && (
                <ModeSegmentedSwitch
                  variant="sidebar"
                  ariaLabel="Pengalih Mode Operator dan Guru Pengampu"
                  value={operatorViewMode}
                  onChange={handleSwitchOperatorViewMode}
                  options={[
                    {
                      value: 'operator',
                      label: 'Operator',
                      icon: Database,
                      tone: 'blue',
                    },
                    {
                      value: 'guru',
                      label: 'Guru',
                      icon: UserCheck,
                      tone: 'amber',
                    },
                  ]}
                />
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
                  ? 'Mode Admin · Klik untuk Beralih ke Mode Guru Pengampu'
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
          {sidebarCollapsed && showOperatorViewSwitcher && (
            <button
              type="button"
              onClick={() =>
                handleSwitchOperatorViewMode(
                  operatorViewMode === 'operator' ? 'guru' : 'operator',
                )
              }
              title={
                operatorViewMode === 'operator'
                  ? 'Mode Operator · Klik untuk Beralih ke Mode Guru Pengampu'
                  : 'Mode Guru Pengampu · Klik untuk Kembali ke Mode Operator'
              }
              className={`w-full min-h-[38px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                operatorViewMode === 'operator'
                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
              }`}
            >
              {operatorViewMode === 'operator' ? (
                <Database className="w-4 h-4 shrink-0" />
              ) : (
                <UserCheck className="w-4 h-4 shrink-0" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRequestLogout()}
            title="Keluar"
            className={`w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl transition-colors cursor-pointer ${
              sidebarCollapsed ? 'justify-center px-0' : ''
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Keluar</span>}
          </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className={`flex-1 flex flex-col min-w-0 ${isFullscreen ? 'self-start min-h-full' : ''}`}>
        {/* Top Bar (Unified L-Frame on Desktop, Curved-screen & Fullscreen safe-area aware) */}
        <header
          data-app-header="true"
          data-fullscreen={isFullscreen ? 'true' : 'false'}
          className={`sticky top-0 z-[45] shrink-0 w-full max-w-full overflow-visible box-border lg:h-[calc(4rem+env(safe-area-inset-top,0px))] bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 lg:border-b-0 safe-header flex items-center justify-between gap-2 sm:gap-4 transition-shadow duration-200 ${
            mainHeaderShadow
              ? 'shadow-[0_6px_14px_-6px_rgba(15,23,42,0.14)] dark:shadow-[0_8px_18px_-6px_rgba(0,0,0,0.55)] lg:shadow-none'
              : 'shadow-none'
          }`}
        >
          {/* Desktop L-Frame scroll shadow aligned to main content edge + seamless top hairline */}
          <div
            data-app-desktop-only="true"
            aria-hidden="true"
            className={`hidden lg:block pointer-events-none absolute inset-y-0 left-[17px] right-0 transition-shadow duration-200 ${
              mainHeaderShadow
                ? 'shadow-[0_6px_14px_-6px_rgba(15,23,42,0.14)] dark:shadow-[0_8px_18px_-6px_rgba(0,0,0,0.55)]'
                : 'shadow-none'
            }`}
          />
          <div
            data-app-desktop-only="true"
            aria-hidden="true"
            className="hidden lg:block pointer-events-none absolute bottom-0 left-[17px] right-0 h-px bg-slate-200 dark:bg-slate-800"
          />
          <svg
            data-app-desktop-only="true"
            aria-hidden="true"
            viewBox="0 0 17 17"
            className="hidden lg:block pointer-events-none absolute left-0 top-[calc(100%-1px)] w-[17px] h-[17px]"
          >
            <path
              d="M0 0 H17 V0.5 H16.5 A16 16 0 0 0 0.5 16.5 V17 H0 Z"
              className="fill-white dark:fill-slate-900"
            />
            <path
              d="M17 0.5 H16.5 A16 16 0 0 0 0.5 16.5 V17"
              fill="none"
              strokeWidth="1"
              className="stroke-slate-200 dark:stroke-slate-800"
            />
          </svg>

          {/* Left: Mobile Brand/Menu OR Desktop Class+Subject Selectors */}
          <div className="flex flex-1 items-center gap-2 sm:gap-2.5 min-w-0 overflow-hidden">
            {isInitialClassesPending ? (
              <>
                <HeaderMobileBrandSkeleton />
                <HeaderDesktopContextSkeleton canUseTeachingWorkspace={canUseTeachingWorkspace} />
              </>
            ) : (
              <>
                <button
                  data-app-mobile-only="true"
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className={`lg:hidden shrink-0 w-[38px] h-[38px] aspect-square flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                    mobileMenuOpen
                      ? 'border-teal-600/60 dark:border-teal-500/60 bg-teal-50/70 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  aria-label="Menu"
                  aria-expanded={mobileMenuOpen}
                >
                  <Menu className="w-4 h-4 shrink-0" />
                </button>

                <button
                  data-app-mobile-only="true"
                  type="button"
                  onClick={() => navigateToTab('overview')}
                  className="lg:hidden inline-flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
                  aria-label="SIAKAD Presisi - Beranda"
                >
                  <span className="w-9 h-9 aspect-square rounded-xl bg-teal-700 text-white shadow-xs flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-[1.03]">
                    <GraduationCap className="w-5 h-5 shrink-0" />
                  </span>
                  <span className="flex flex-col justify-center min-w-0">
                    <span className="font-bold font-display text-sm leading-tight tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
                      SIAKAD Presisi
                    </span>
                    <span className="text-[11px] leading-tight text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {navItems.find((n) => n.id === activeTab)?.label || 'Ringkasan'}
                    </span>
                  </span>
                </button>

                {/* Desktop Class & Subject Contextual Switcher */}
                {canUseTeachingWorkspace ? (
                  <div data-app-desktop-only="true" className="hidden lg:flex items-center gap-2">
                    <SeamlessSelect
                      ariaLabel="Pilih Kelas"
                      variant="subtle"
                      size="compact"
                      value={selectedClassId}
                      onChange={handleSelectClass}
                      loading={isInitialClassesPending}
                      placeholder={isInitialClassesPending ? 'Memuat kelas...' : 'Belum ada kelas'}
                      className="min-w-[180px] max-w-[270px] [&>button]:h-[38px]"
                      options={resolvedClasses.map((c) => ({
                        value: c.id,
                        label: `Kelas: ${c.name} (${c.academicYear} · ${c.semester || 'Ganjil'})`,
                      }))}
                    />

                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 select-none">
                      /
                    </span>

                    <SeamlessSelect
                      ariaLabel="Pilih Mata Pelajaran"
                      variant="subtle"
                      size="compact"
                      value={selectedSubjectId}
                      onChange={handleSelectSubject}
                      loading={isTeachingContextPending}
                      disabled={resolvedSubjects.length === 0}
                      placeholder={isTeachingContextPending ? 'Memuat mapel...' : 'Belum ada mapel'}
                      className="min-w-[188px] max-w-[250px] [&>button]:h-[38px]"
                      options={resolvedSubjects.map((sub) => ({
                        value: sub.id,
                        label: `Mapel: ${sub.name}`,
                      }))}
                    />
                  </div>
                ) : (
                  <span data-app-desktop-only="true" className="hidden lg:inline font-bold font-display text-sm text-slate-700 dark:text-slate-200 truncate">
                    {navItems.find((n) => n.id === activeTab)?.label || 'SIAKAD Presisi'}
                  </span>
                )}
              </>
            )}
          </div>

          {/* Right: Grouped Utility Icons (Fullscreen + Notifications) separated cleanly from Profile Avatar */}
          <HeaderAccountControls
            staffProfile={staffProfile}
            firebaseUser={firebaseUser}
            isOnline={isOnline}
            isAdmin={isAdmin}
            isActualAdmin={isActualAdmin}
            isOperator={isOperator}
            isActualOperator={isActualOperator}
            canSendNotifications={canSendNotifications}
            showOperatorViewSwitcher={showOperatorViewSwitcher}
            adminViewMode={adminViewMode}
            onSwitchAdminViewMode={handleSwitchAdminViewMode}
            operatorViewMode={operatorViewMode}
            onSwitchOperatorViewMode={handleSwitchOperatorViewMode}
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            isFullscreen={isFullscreen}
            isPwaApp={isPwaApp}
            onToggleFullscreen={() => void toggleFullscreen()}
            gradingPolicy={standaloneGradingPolicy}
            onLogout={handleRequestLogout}
            onRefreshProfile={refreshProfile}
            isHeaderLoading={isInitialClassesPending}
            profileRefreshing={profileRefreshing}
            onOpenGradingPolicy={
              canManageGradingPolicy ? () => setStandalonePolicyModalOpen(true) : undefined
            }
            onOpenUnlockPanel={
              canManageGradingLockOverrides
                ? () => setStandaloneUnlockModalOpen(true)
                : undefined
            }
            classes={resolvedClasses}
            selectedClassId={selectedClassId}
            selectedSubjectId={selectedSubjectId}
            onRestoreComplete={(targetClassId, targetSubjectId) => {
              if (targetClassId === selectedClassId && targetSubjectId === selectedSubjectId) {
                void loadSubjectData(true);
                void reloadSubjectDataAndSyncShare();
              }
            }}
          />
        </header>

        {/* Recessed Workspace Canvas (Seamless Rounded Inner Sheet on Desktop) */}
        <div
          data-app-canvas="true"
          className="flex-1 flex flex-col min-w-0 lg:min-h-[calc(100dvh-4rem)] lg:bg-slate-50 lg:dark:bg-slate-950 lg:border-l lg:border-slate-200 lg:dark:border-slate-800 lg:rounded-tl-[16px]"
        >
          {/* Mobile Non-Sticky Context Selector (scrolls naturally to respect 15% mobile sticky cap) */}
          {canUseTeachingWorkspace && (
            <div data-app-mobile-grid="true" className="lg:hidden shrink-0 safe-main pt-3.5 sm:pt-6 grid grid-cols-2 gap-2.5">
              <SeamlessSelect
                ariaLabel="Pilih Kelas Mobile"
                size="compact"
                value={selectedClassId}
                onChange={handleSelectClass}
                loading={isInitialClassesPending}
                placeholder={isInitialClassesPending ? 'Memuat kelas...' : 'Belum ada kelas'}
                className="min-w-0 [&>button]:min-h-[44px]"
                options={resolvedClasses.map((c) => ({
                  value: c.id,
                  label: `${c.name} · ${c.academicYear} (${c.semester || 'Ganjil'})`,
                }))}
              />
              <SeamlessSelect
                ariaLabel="Pilih Mapel Mobile"
                size="compact"
                value={selectedSubjectId}
                onChange={handleSelectSubject}
                loading={isTeachingContextPending}
                disabled={resolvedSubjects.length === 0}
                placeholder={isTeachingContextPending ? 'Memuat mapel...' : 'Belum ada mapel'}
                className="min-w-0 [&>button]:min-h-[44px]"
                options={resolvedSubjects.map((sub) => ({
                  value: sub.id,
                  label: sub.name,
                }))}
              />
            </div>
          )}

          {/* Workspace Viewport */}
          <main data-app-main="true" className="flex-1 flex flex-col min-w-0 safe-main safe-main-viewport max-w-[1440px] w-full mx-auto">
          {isTabWaitingForClasses ? (
            renderActiveTabSkeleton(activeTab)
          ) : (
            <>
              {dataLoadError && (
                <div className="mb-4 p-3.5 sm:p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs text-rose-800 dark:text-rose-200">
                    <WifiOff className="w-4 h-4 shrink-0" />
                    <span>{dataLoadError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDataLoadError(null);
                      void loadMasterData(true);
                      void loadClasses(true);
                      void loadClassChildren(true);
                      void loadSubjectData(true);
                    }}
                    className="min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-xl shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Muat Ulang Data
                  </button>
                </div>
              )}

              <AnimatePresence mode="wait" initial={false} custom={tabDirection}>
                <motion.div
                  key={activeTab}
                  custom={tabDirection}
                  variants={PAGE_TRANSITION_VARIANTS}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  className="w-full flex-1 flex flex-col"
                >
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-teal-700 text-white flex items-center justify-center shrink-0 shadow-xs mt-0.5">
                          <GraduationCap className="w-6 h-6" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                            Selamat datang, {staffProfile?.displayName}
                          </p>
                          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight mt-0.5 text-slate-900 dark:text-slate-100">
                            {selectedClass && selectedSubject
                              ? `${selectedClass.name} · ${selectedSubject.name}`
                              : 'Ringkasan Akademik'}
                          </h1>
                          {selectedClass && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span>
                                {formatAcademicYearWithSemester(selectedClass.academicYear, selectedClass.semester)}
                                {selectedClass.majorName ? ` · Jurusan ${selectedClass.majorName}` : ''}
                                {studentRosterInfo.source === 'master' ? ` · ${studentRosterInfo.label}` : ''}
                              </span>
                              {isCombinedRefreshing && (
                                <InlineLoadingIndicator label="Menyegarkan data..." />
                              )}
                            </p>
                          )}
                        </div>
                      </div>
                      {(canManageMasterData || canUseTeachingWorkspace) && (
                        <div className="w-full lg:w-auto flex flex-wrap items-center gap-2 shrink-0">
                          {canManageMasterData && (
                            <button
                              type="button"
                              onClick={() => navigateToTab('master')}
                              className="flex-auto lg:flex-none min-h-[40px] inline-flex items-center justify-center gap-2 px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-[0.98] text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl transition-all cursor-pointer whitespace-nowrap"
                            >
                              <Database className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                              Data Induk Sekolah
                            </button>
                          )}
                          {canUseTeachingWorkspace && (
                            <button
                              type="button"
                              onClick={() => navigateToTab('classes')}
                              className="flex-auto lg:flex-none min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-teal-700 hover:bg-teal-800 active:scale-[0.98] text-white text-xs font-semibold rounded-xl transition-all cursor-pointer whitespace-nowrap"
                            >
                              <Layers className="w-4 h-4 shrink-0" />
                              Kelola Kelas &amp; Mapel
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* KPI Row */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Siswa Aktif</p>
                      {showOverviewKpiSkeleton && isClassChildrenPending ? (
                        <SkeletonBox className="h-7 sm:h-8 w-16 rounded-lg mt-1.5" />
                      ) : (
                        <p className="text-2xl sm:text-3xl font-bold font-mono mt-1">
                          {overviewStats.studentCount}
                        </p>
                      )}
                      <p className="text-xs text-slate-500 mt-1 truncate">
                        {selectedClass
                          ? `${selectedClass.name}${selectedClass.semester ? ` (${selectedClass.semester})` : ''}`
                          : 'Pilih kelas'}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Bab & Aktivitas</p>
                      {showOverviewKpiSkeleton ? (
                        <SkeletonBox className="h-7 sm:h-8 w-20 rounded-lg mt-1.5" />
                      ) : (
                        <p className="text-2xl sm:text-3xl font-bold font-mono mt-1">
                          {overviewStats.chapterCount} / {overviewStats.activityCount}
                        </p>
                      )}
                      {showOverviewKpiSkeleton ? (
                        <SkeletonBox className="h-3.5 w-24 rounded mt-2" />
                      ) : (
                        <p className="text-xs text-slate-500 mt-1">
                          Rata harian: {overviewStats.avgDaily ?? '-'}
                        </p>
                      )}
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Pertemuan Hadir</p>
                      {showOverviewKpiSkeleton ? (
                        <SkeletonBox className="h-7 sm:h-8 w-14 rounded-lg mt-1.5" />
                      ) : (
                        <p className="text-2xl sm:text-3xl font-bold font-mono mt-1">
                          {overviewStats.sessionCount}
                        </p>
                      )}
                      {showOverviewKpiSkeleton ? (
                        <SkeletonBox className="h-3.5 w-24 rounded mt-2" />
                      ) : (
                        <p className="text-xs text-slate-500 mt-1">
                          Skor hadir: {overviewStats.avgAtt !== null ? `${overviewStats.avgAtt}%` : '-'}
                        </p>
                      )}
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Mapel di Kelas Ini</p>
                      {showOverviewKpiSkeleton && isClassChildrenPending ? (
                        <SkeletonBox className="h-7 sm:h-8 w-14 rounded-lg mt-1.5" />
                      ) : (
                        <p className="text-2xl sm:text-3xl font-bold font-mono mt-1">
                          {resolvedSubjects.length}
                        </p>
                      )}
                      <p className="text-xs text-slate-500 mt-1">
                        {resolvedClasses.length} kelas dikelola
                      </p>
                    </div>
                  </div>

                  {/* Quick Module Cards */}
                  <div
                    className={`grid gap-4 ${
                      overviewQuickCardCount === 2
                        ? 'grid-cols-1 sm:grid-cols-2'
                        : overviewQuickCardCount === 3 || overviewQuickCardCount === 5
                          ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                          : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
                    }`}
                  >
                    {canUseTeachingWorkspace && (
                      <>
                        <button
                          type="button"
                          onClick={() => navigateToTab('grades')}
                          className="text-left p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99] rounded-2xl transition-all duration-150 cursor-pointer"
                        >
                          <ClipboardList className="w-6 h-6 text-teal-700 dark:text-teal-400 mb-3" />
                          <h3 className="text-base font-bold font-display">Penilaian Akademik</h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                            Kelola Bab, tujuan pembelajaran bernomor, dokumentasi aktivitas, nilai harian, UTS, UAS, susulan/remedial, serta kebijakan kunci edit dengan riwayat undo.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => navigateToTab('attendance')}
                          className="text-left p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99] rounded-2xl transition-all duration-150 cursor-pointer"
                        >
                          <CalendarCheck2 className="w-6 h-6 text-teal-700 dark:text-teal-400 mb-3" />
                          <h3 className="text-base font-bold font-display">Daftar Hadir &amp; Grafik</h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                            Catat kehadiran 5 status per pertemuan terpisah per kelas dengan daftar siswa tersinkronisasi dari Data Induk, lengkap dengan ringkasan skor dan grafik tren.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => navigateToTab('combined')}
                          className="text-left p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99] rounded-2xl transition-all duration-150 cursor-pointer"
                        >
                          <BookOpen className="w-6 h-6 text-teal-700 dark:text-teal-400 mb-3" />
                          <h3 className="text-base font-bold font-display">Evaluasi Belajar</h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                            Pantau ringkasan kehadiran, grafik perkembangan nilai per bab, serta kesimpulan evaluasi perkembangan belajar setiap siswa secara otomatis maupun manual.
                          </p>
                        </button>
                      </>
                    )}

                    {!canUseTeachingWorkspace && canManageMasterData && (
                      <button
                        type="button"
                        onClick={() => navigateToTab('master')}
                        className="text-left p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99] rounded-2xl transition-all duration-150 cursor-pointer"
                      >
                        <Database className="w-6 h-6 text-teal-700 dark:text-teal-400 mb-3" />
                        <h3 className="text-base font-bold font-display">Data Induk Sekolah</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                          Kelola data induk kelas, mata pelajaran, siswa, kenaikan kelas, dan aturan gabung siswa sesuai izin yang diberikan Admin.
                        </p>
                      </button>
                    )}

                    {!canUseTeachingWorkspace && canViewTeacherClasses && (
                      <button
                        type="button"
                        onClick={() => navigateToTab('teacherClasses')}
                        className="text-left p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99] rounded-2xl transition-all duration-150 cursor-pointer"
                      >
                        <FolderKanban className="w-6 h-6 text-teal-700 dark:text-teal-400 mb-3" />
                        <h3 className="text-base font-bold font-display">Data Kelas Guru</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                          Pantau seluruh kelas kerja beserta mata pelajaran yang telah dibuat para guru pengampu.
                        </p>
                      </button>
                    )}

                    {canAccessReportCardModule && (
                      <button
                        type="button"
                        onClick={() => navigateToTab('reportCard')}
                        className="text-left p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99] rounded-2xl transition-all duration-150 cursor-pointer"
                      >
                        <Award className="w-6 h-6 text-teal-700 dark:text-teal-400 mb-3" />
                        <h3 className="text-base font-bold font-display">Nilai Rapor</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                          Susun format grid nilai rapor presisi dengan aturan gabung siswa, hitung pembulatan nilai akhir, cetak PDF, atau ekspor langsung ke Excel patokan.
                        </p>
                      </button>
                    )}

                    {canAccessExcelModule && (
                      <button
                        type="button"
                        onClick={() => navigateToTab('excel')}
                        className="text-left p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99] rounded-2xl transition-all duration-150 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-6 h-6 text-teal-700 dark:text-teal-400 mb-3" />
                        <h3 className="text-base font-bold font-display">Ekspor File Excel</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                          Pilih file Excel patokan dari pustaka Cloudinary beserta preset target sel yang tertaut, atur sumber nilai non-tes, lalu unduh salinan utuh tanpa merusak rumus asli.
                        </p>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'master' && canManageMasterData && (
                <AdminMasterDataPanel
                  isAdmin={isAdmin}
                  allowedTabs={allowedMasterTabs}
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

              {activeTab === 'classes' && canUseTeachingClasses && (
                <ClassSubjectManager
                  classes={resolvedClasses}
                  selectedClassId={selectedClassId}
                  onSelectClass={handleSelectClass}
                  subjects={resolvedSubjects}
                  selectedSubjectId={selectedSubjectId}
                  onSelectSubject={handleSelectSubject}
                  students={students}
                  studentRosterInfo={studentRosterInfo}
                  masterMajors={masterMajors}
                  masterSubjects={masterSubjects}
                  masterClasses={masterClasses}
                  masterStudents={masterStudents}
                  isAdmin={isAdmin}
                  canManageMasterData={canManageMasterData}
                  canCreateClass={canCreateClass}
                  creatorDisplayMap={creatorDisplayMap}
                  currentUserUid={firebaseUser?.uid || ''}
                  currentUserEmail={staffProfile?.email || ''}
                  currentUserName={staffProfile?.displayName || ''}
                  onReloadClasses={loadClasses}
                  onReloadClassChildren={loadClassChildren}
                  onSelectClassAndSubject={handleSelectClassAndSubject}
                  onReloadSubjectData={loadSubjectData}
                  onOpenMasterDashboard={(tab) => {
                    if (tab && allowedMasterTabs.includes(tab)) {
                      setMasterInitialTab(tab);
                    } else if (allowedMasterTabs[0]) {
                      setMasterInitialTab(allowedMasterTabs[0]);
                    }
                    navigateToTab('master');
                  }}
                  onOpenAllTeacherClasses={
                    canViewTeacherClasses ? () => navigateToTab('teacherClasses') : undefined
                  }
                  onOpenShareSubject={
                    canUseTeachingShare
                      ? (cls, sub) => setShareModalTarget({ schoolClass: cls, subject: sub })
                      : undefined
                  }
                  isLoadingChildren={isClassChildrenPending}
                  pendingStudentIds={pendingStudentIds}
                />
              )}

              {activeTab === 'teacherClasses' && canViewTeacherClasses && (
                <AdminTeacherClassesPanel
                  classes={resolvedClasses}
                  creatorDisplayMap={creatorDisplayMap}
                  currentUserUid={firebaseUser?.uid || ''}
                  currentUserName={staffProfile?.displayName || ''}
                  currentUserEmail={staffProfile?.email || ''}
                  onReloadClasses={() => loadClasses(true)}
                  onOpenWorkspaceClass={(clsId, subId, targetTab = 'classes') => {
                    if (!canUseTeachingWorkspace) return;
                    if (subId) {
                      handleSelectClassAndSubject(clsId, subId);
                    } else {
                      handleSelectClass(clsId);
                    }
                    navigateToTab(targetTab);
                  }}
                />
              )}

              {activeTab === 'grades' &&
                canUseTeachingGrades &&
                (selectedClass && selectedSubject ? (
                  <GradesModule
                    classId={selectedClass.id}
                    subject={selectedSubject}
                    students={students}
                    chapters={chapters}
                    activities={activities}
                    grades={grades}
                    sessions={sessions}
                    isInitialLoading={isGradesInitialLoading}
                    isRefreshing={isGradesRefreshing}
                    onReload={reloadSubjectDataAndSyncShare}
                    isAdmin={isAdmin}
                    canManageExamSchedule={canManageExamSchedules}
                    canManageGradingPolicy={canManageGradingPolicy}
                    canManageGradingLockOverrides={canManageGradingLockOverrides}
                    currentUserEmail={staffProfile?.email || firebaseUser?.email || ''}
                    currentUserName={staffProfile?.displayName || firebaseUser?.displayName || ''}
                    pendingGradeStudentIds={pendingGradeStudentIds}
                    gradeRecordMeta={gradeRecordMeta}
                    onOpenShareModal={
                      canUseTeachingShare
                        ? () =>
                            setShareModalTarget({
                              schoolClass: selectedClass,
                              subject: selectedSubject,
                            })
                        : undefined
                    }
                  />
                ) : isTeachingContextPending ? (
                  <GradesPageSkeleton
                    canManageExamSchedule={canManageExamSchedules}
                    canManageGradingPolicy={canManageGradingPolicy}
                    canManageGradingLockOverrides={canManageGradingLockOverrides}
                    canShare={canUseTeachingShare}
                  />
                ) : (
                  <>
                    {renderSubjectRequiredNotice(
                      'Penilaian Pembelajaran',
                      (canManageGradingLockOverrides || canManageGradingPolicy) ? (
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 w-full text-center space-y-3">
                          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                            Akses Pengelolaan Penilaian Tanpa Memilih Kelas
                          </p>
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            {canManageGradingLockOverrides && (
                              <button
                                type="button"
                                onClick={() => setStandaloneUnlockModalOpen(true)}
                                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-semibold transition-colors cursor-pointer"
                              >
                                <KeyRound className="w-4 h-4" />
                                Buka Kunci Nilai Guru
                              </button>
                            )}
                            {canManageGradingPolicy && (
                              <button
                                type="button"
                                onClick={() => setStandalonePolicyModalOpen(true)}
                                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-indigo-300 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 text-xs font-semibold transition-colors cursor-pointer"
                              >
                                <ShieldCheck className="w-4 h-4" />
                                Dasbor Kebijakan Nilai
                              </button>
                            )}
                          </div>
                        </div>
                      ) : undefined,
                    )}

                    <AnimatePresence>
                      {standalonePolicyModalOpen && canManageGradingPolicy && (
                        <ModalOverlay
                          key="standalone-grade-policy-modal"
                          onBackdropClick={() => setStandalonePolicyModalOpen(false)}
                          panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
                        >
                          <AdminGradingPolicyPanel
                            asModal
                            policy={standaloneGradingPolicy}
                            onPolicySaved={(next) => setStandaloneGradingPolicy(next)}
                            onOpenUnlockPanel={
                              canManageGradingLockOverrides
                                ? () => {
                                    if (standaloneUnlockModalOpen) {
                                      setStandalonePolicyModalOpen(false);
                                    } else {
                                      setStandaloneUnlockModalOpen(true);
                                    }
                                  }
                                : undefined
                            }
                            onBackToTable={() => setStandalonePolicyModalOpen(false)}
                          />
                        </ModalOverlay>
                      )}
                    </AnimatePresence>

                    <AnimatePresence>
                      {standaloneUnlockModalOpen && canManageGradingLockOverrides && (
                        <ModalOverlay
                          key="standalone-grade-unlock-modal"
                          onBackdropClick={() => setStandaloneUnlockModalOpen(false)}
                          panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
                        >
                          <GradingLockOverridePanel
                            asModal
                            policy={standaloneGradingPolicy}
                            grantedByName={
                              staffProfile?.displayName ||
                              firebaseUser?.displayName ||
                              'Pengelola SIAKAD'
                            }
                            grantedByEmail={staffProfile?.email || firebaseUser?.email || ''}
                            onOpenPolicyPanel={
                              canManageGradingPolicy
                                ? () => {
                                    if (standalonePolicyModalOpen) {
                                      setStandaloneUnlockModalOpen(false);
                                    } else {
                                      setStandalonePolicyModalOpen(true);
                                    }
                                  }
                                : undefined
                            }
                            onBackToTable={() => setStandaloneUnlockModalOpen(false)}
                          />
                        </ModalOverlay>
                      )}
                    </AnimatePresence>
                  </>
                ))}

              {activeTab === 'attendance' &&
                canUseTeachingAttendance &&
                (selectedClass ? (
                  <AttendanceModule
                    isAdmin={isAdmin}
                    classes={resolvedClasses}
                    selectedClassId={selectedClass.id}
                    selectedSubjectId={selectedSubjectId}
                    onSelectClassAndSubject={handleSelectClassAndSubject}
                    sessions={sessions}
                    students={students}
                    subjects={resolvedSubjects}
                    isInitialLoading={isAttendanceInitialLoading}
                    isRefreshing={isAttendanceRefreshing}
                    onReload={reloadSubjectDataAndSyncShare}
                    pendingAttendanceSessionIds={pendingAttendanceSessionIds}
                    onOpenShareModal={
                      selectedSubject && canUseTeachingShare
                        ? () =>
                            setShareModalTarget({
                              schoolClass: selectedClass,
                              subject: selectedSubject,
                            })
                        : undefined
                    }
                  />
                ) : isInitialClassesPending ? (
                  <AttendancePageSkeleton canShare={canUseTeachingShare} />
                ) : (
                  renderSubjectRequiredNotice('Daftar Hadir')
                ))}

              {activeTab === 'combined' &&
                canUseTeachingCombined &&
                (selectedClass && selectedSubject ? (
                  <CombinedRecapModule
                    schoolClass={selectedClass}
                    subject={selectedSubject}
                    students={combinedScope.combinedStudents}
                    chapters={effectiveCombinedRecap.chapters}
                    activities={effectiveCombinedRecap.activities}
                    grades={effectiveCombinedRecap.grades}
                    sessions={effectiveCombinedRecap.sessions}
                    isInitialLoading={isCombinedInitialLoading}
                    isRefreshing={isCombinedRefreshing}
                    weights={weights}
                    onChangeWeights={async (nextWeights) => {
                      const savedWeights = await updateSubjectCombinedWeights(
                        selectedClass.id,
                        selectedSubject.id,
                        nextWeights,
                      );
                      setWeights(savedWeights);
                      setSubjects((prev) =>
                        prev.map((s) =>
                          s.id === selectedSubject.id
                            ? { ...s, combinedWeights: savedWeights }
                            : s,
                        ),
                      );
                      void syncActiveSharedAcademicLink({
                        schoolClass: selectedClass,
                        subject: { ...selectedSubject, combinedWeights: savedWeights },
                        weights: savedWeights,
                        students: students.length > 0 ? students : undefined,
                        chapters: hasGradesLoaded ? chapters : undefined,
                        activities: hasGradesLoaded ? activities : undefined,
                        grades: hasGradesLoaded ? grades : undefined,
                        sessions: hasAttendanceLoaded ? sessions : undefined,
                        combinedStudents: canIncludeCombinedSnapshot
                          ? combinedScope.combinedStudents
                          : undefined,
                        combinedChapters: canIncludeCombinedSnapshot
                          ? effectiveCombinedRecap.chapters
                          : undefined,
                        combinedActivities: canIncludeCombinedSnapshot
                          ? effectiveCombinedRecap.activities
                          : undefined,
                        combinedGrades: canIncludeCombinedSnapshot
                          ? effectiveCombinedRecap.grades
                          : undefined,
                        combinedSessions: canIncludeCombinedSnapshot
                          ? effectiveCombinedRecap.sessions
                          : undefined,
                        preserveExistingCombined:
                          hasCombinedScope && !canIncludeCombinedSnapshot,
                      });
                    }}
                    onOpenShareModal={
                      canUseTeachingShare
                        ? () =>
                            setShareModalTarget({
                              schoolClass: selectedClass,
                              subject: selectedSubject,
                            })
                        : undefined
                    }
                  />
                ) : isTeachingContextPending ? (
                  <EvaluationPageSkeleton canShare={canUseTeachingShare} />
                ) : (
                  renderSubjectRequiredNotice('Evaluasi Belajar')
                ))}

              {activeTab === 'reportCard' &&
                canAccessReportCardModule &&
                (selectedClass && selectedSubject ? (
                  <ReportCardModule
                    isAdmin={canManageReportCardFormats}
                    schoolClass={selectedClass}
                    subject={selectedSubject}
                    students={combinedScope.combinedStudents}
                    chapters={effectiveCombinedRecap.chapters}
                    activities={effectiveCombinedRecap.activities}
                    grades={effectiveCombinedRecap.grades}
                    sessions={effectiveCombinedRecap.sessions}
                    weights={weights}
                    teacherName={selectedSubject.teacherName || staffProfile?.displayName}
                    onSubjectNonTestSourceUpdated={(nextSrc, nextActivityIds) => {
                      setSubjects((prev) =>
                        prev.map((s) =>
                          s.id === selectedSubject.id
                            ? {
                                ...s,
                                nonTestSource: nextSrc,
                                ...(nextActivityIds !== undefined
                                  ? { nonTestActivityIds: nextActivityIds }
                                  : {}),
                              }
                            : s,
                        ),
                      );
                    }}
                    onSubjectReportFormatUpdated={(nextFormatId) => {
                      setSubjects((prev) =>
                        prev.map((s) =>
                          s.id === selectedSubject.id
                            ? { ...s, reportFormatId: nextFormatId }
                            : s,
                        ),
                      );
                    }}
                  />
                ) : isTeachingContextPending ? (
                  <ReportCardPageSkeleton
                    canManageFormats={canManageReportCardFormats}
                    hasSubjectContext={canUseTeachingReportCard || !canManageReportCardFormats}
                  />
                ) : canManageReportCardFormats ? (
                  <ReportCardModule
                    isAdmin={true}
                    schoolClass={selectedClass}
                    subject={selectedSubject}
                    students={combinedScope.combinedStudents}
                    chapters={effectiveCombinedRecap.chapters}
                    activities={effectiveCombinedRecap.activities}
                    grades={effectiveCombinedRecap.grades}
                    sessions={effectiveCombinedRecap.sessions}
                    weights={weights}
                    teacherName={staffProfile?.displayName}
                  />
                ) : (
                  renderSubjectRequiredNotice('Nilai Rapor')
                ))}

              {activeTab === 'excel' &&
                canAccessExcelModule &&
                (selectedClass && selectedSubject ? (
                  <ExcelMapperModule
                    isAdmin={canManageExcelFormats}
                    currentUserName={
                      staffProfile?.displayName || firebaseUser?.displayName || 'Admin SIAKAD'
                    }
                    schoolClass={selectedClass}
                    subject={selectedSubject}
                    students={combinedScope.combinedStudents}
                    chapters={effectiveCombinedRecap.chapters}
                    activities={effectiveCombinedRecap.activities}
                    grades={effectiveCombinedRecap.grades}
                    sessions={effectiveCombinedRecap.sessions}
                    weights={weights}
                    onSubjectNonTestSourceUpdated={(nextSrc, nextActivityIds) => {
                      setSubjects((prev) =>
                        prev.map((s) =>
                          s.id === selectedSubject.id
                            ? {
                                ...s,
                                nonTestSource: nextSrc,
                                ...(nextActivityIds !== undefined
                                  ? { nonTestActivityIds: nextActivityIds }
                                  : {}),
                              }
                            : s,
                        ),
                      );
                    }}
                  />
                ) : isTeachingContextPending ? (
                  <ExcelMapperPageSkeleton canManageFormats={canManageExcelFormats} />
                ) : canManageExcelFormats ? (
                  <ExcelMapperModule
                    isAdmin={true}
                    currentUserName={
                      staffProfile?.displayName || firebaseUser?.displayName || 'Admin SIAKAD'
                    }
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
                    students={combinedScope.combinedStudents}
                    chapters={effectiveCombinedRecap.chapters}
                    activities={effectiveCombinedRecap.activities}
                    grades={effectiveCombinedRecap.grades}
                    sessions={effectiveCombinedRecap.sessions}
                    weights={weights}
                  />
                ) : (
                  renderSubjectRequiredNotice('Ekspor ke File Excel')
                ))}

              {activeTab === 'history' && (
                <ActivityHistoryPanel
                  isAdmin={canViewGlobalHistory}
                  onReloadAfterUndo={async () => {
                    await Promise.all([
                      loadMasterData(),
                      loadClasses(),
                      loadClassChildren(),
                      loadSubjectData(),
                    ]);
                  }}
                />
              )}

              {activeTab === 'accounts' && canManageAccounts && (
                <AdminAccountsPanel classes={resolvedClasses} onRefreshAuth={refreshProfile} />
              )}

              {activeTab === 'dbMonitor' && canViewDbMonitor && (
                <AdminFirestoreMonitorPanel firebaseUser={firebaseUser} />
              )}
                </motion.div>
              </AnimatePresence>
            </>
          )}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Thumb-Zone Navigation (fixed bottom, vertically centered with smooth sliding top bar & scroll shadow) */}
      <LayoutGroup id="mobile-footer-nav">
        <nav
          data-app-mobile-nav="true"
          className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 pb-safe transition-shadow duration-200 ${
            mobileFooterShadow
              ? 'shadow-[0_-6px_14px_-6px_rgba(15,23,42,0.14)] dark:shadow-[0_-8px_18px_-6px_rgba(0,0,0,0.55)]'
              : 'shadow-none'
          }`}
        >
          <div className="flex items-stretch h-16">
            {mobileTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => navigateToTab(tab.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex-1 min-w-0 h-full px-0.5 flex flex-col items-center justify-center gap-1 cursor-pointer select-none transition-colors duration-200 active:scale-95 ${
                    active
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="mobile-footer-active-indicator"
                      transition={INDICATOR_SPRING}
                      aria-hidden="true"
                      className="absolute -top-px inset-x-1.5 sm:inset-x-2.5 h-[3.5px] rounded-b-full bg-teal-700 dark:bg-teal-400"
                    />
                  )}
                  <Icon
                    className={`w-5 h-5 shrink-0 transition-transform duration-200 ${
                      active ? '-translate-y-0.5' : ''
                    }`}
                  />
                  <span className="max-w-full truncate text-[10px] leading-none font-semibold tracking-tight">
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </LayoutGroup>

      {/* Mobile Drawer Menu */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            key="mobile-drawer"
            data-app-mobile-only="true"
            data-popup-overlay="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
            className="lg:hidden fixed inset-0 z-50 flex"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.24, ease: MOTION_EASE_OUT }}
              className="relative w-72 max-w-[82vw] bg-white dark:bg-slate-900 h-full max-h-[100dvh] flex flex-col shadow-2xl overflow-hidden"
            >
              {/* Sticky Mobile Drawer Header */}
              <div
                className={`shrink-0 sticky top-0 z-10 bg-white dark:bg-slate-900 px-4 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 transition-shadow duration-200 ${
                  mobileNavShadow.top
                    ? 'shadow-[0_6px_14px_-6px_rgba(15,23,42,0.14)] dark:shadow-[0_8px_18px_-6px_rgba(0,0,0,0.55)]'
                    : 'shadow-none'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-teal-700 text-white shadow-xs flex items-center justify-center shrink-0">
                    <GraduationCap className="w-4 h-4" />
                  </div>
                  <div className="flex flex-col justify-center min-w-0">
                    <span className="font-bold font-display text-[15px] leading-[1.15] tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
                      SIAKAD Presisi
                    </span>
                    <span className="mt-0.5 text-[10.5px] font-normal leading-[1.2] text-slate-500 dark:text-slate-400 whitespace-nowrap truncate">
                      Sistem Informasi Akademik
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Feature Menu List Only */}
              <nav
                ref={mobileNavRef}
                data-popup-scroll="true"
                onScroll={(e) => syncNavScrollShadow(e.currentTarget, setMobileNavShadow)}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-4 py-3 space-y-1"
              >
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        navigateToTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </nav>

              {/* Sticky Mobile Drawer Footer */}
              <div
                className={`shrink-0 sticky bottom-0 z-10 bg-white dark:bg-slate-900 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))] border-t border-slate-200 dark:border-slate-800 space-y-3 transition-shadow duration-200 ${
                  mobileNavShadow.bottom
                    ? 'shadow-[0_-6px_14px_-6px_rgba(15,23,42,0.14)] dark:shadow-[0_-8px_18px_-6px_rgba(0,0,0,0.55)]'
                    : 'shadow-none'
                }`}
              >
                {staffProfile && (
                  <div className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 space-y-2">
                    <div>
                      <p className="text-xs font-bold truncate">{staffProfile.displayName}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {isAdmin
                          ? 'Administrator'
                          : isOperator
                            ? 'Operator'
                            : 'Guru Pengampu'}{' '}
                        · {staffProfile.email}
                      </p>
                    </div>
                    {isActualAdmin && (
                      <ModeSegmentedSwitch
                        variant="drawer"
                        ariaLabel="Pengalih Mode Admin dan Guru Pengampu"
                        value={adminViewMode}
                        onChange={(mode) => {
                          handleSwitchAdminViewMode(mode);
                        }}
                        options={[
                          {
                            value: 'admin',
                            label: 'Mode Admin',
                            icon: ShieldCheck,
                            tone: 'teal',
                          },
                          {
                            value: 'guru',
                            label: 'Mode Guru',
                            icon: UserCheck,
                            tone: 'amber',
                          },
                        ]}
                      />
                    )}
                    {showOperatorViewSwitcher && (
                      <ModeSegmentedSwitch
                        variant="drawer"
                        ariaLabel="Pengalih Mode Operator dan Guru Pengampu"
                        value={operatorViewMode}
                        onChange={(mode) => {
                          handleSwitchOperatorViewMode(mode);
                        }}
                        options={[
                          {
                            value: 'operator',
                            label: 'Mode Operator',
                            icon: Database,
                            tone: 'blue',
                          },
                          {
                            value: 'guru',
                            label: 'Mode Guru',
                            icon: UserCheck,
                            tone: 'amber',
                          },
                        ]}
                      />
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void handleRequestLogout();
                  }}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Keluar Akun
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ShareReportModal
        isOpen={Boolean(shareModalTarget)}
        schoolClass={shareModalTarget?.schoolClass || null}
        subject={shareModalTarget?.subject || null}
        teacherDisplayName={
          shareModalTarget?.subject?.teacherEmail?.trim().toLowerCase() ===
          staffProfile?.email?.trim().toLowerCase()
            ? staffProfile?.displayName
            : undefined
        }
        weights={weights}
        workspaceSnapshot={
          selectedClass && selectedSubject
            ? {
                classId: selectedClass.id,
                subjectId: selectedSubject.id,
                students: students.length > 0 ? students : undefined,
                chapters: hasGradesLoaded ? chapters : undefined,
                activities: hasGradesLoaded ? activities : undefined,
                grades: hasGradesLoaded ? grades : undefined,
                sessions: hasAttendanceLoaded ? sessions : undefined,
                ...(canIncludeCombinedSnapshot
                  ? {
                      combinedStudents: combinedScope.combinedStudents,
                      combinedChapters: effectiveCombinedRecap.chapters,
                      combinedActivities: effectiveCombinedRecap.activities,
                      combinedGrades: effectiveCombinedRecap.grades,
                      combinedSessions: effectiveCombinedRecap.sessions,
                    }
                  : hasCombinedScope
                    ? { preserveExistingCombined: true }
                    : {}),
              }
            : null
        }
        onClose={() => setShareModalTarget(null)}
      />

      {/* Modal Pengaman Logout saat masih ada antrean sinkronisasi (hasPendingWrites) */}
      <AnimatePresence>
        {logoutConfirmOpen && (
          <ModalOverlay
            key="logout-pending-sync-guard-modal"
            onBackdropClick={() => {
              if (!loggingOut) setLogoutConfirmOpen(false);
            }}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl"
          >
            <div className="p-5 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  {syncStatus === 'syncing' ? (
                    <CloudUpload className="w-5 h-5 animate-pulse" />
                  ) : (
                    <AlertTriangle className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Masih Ada Data Belum Tersinkronisasi
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    {syncStatus === 'syncing'
                      ? 'Sistem sedang mengirim data sementara ke server. Keluar sekarang berisiko menunda pengiriman perubahan terakhir Anda.'
                      : 'Anda sedang dalam mode offline dan masih terdapat antrean perubahan lokal di perangkat yang belum terkirim ke server.'}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 px-3.5 py-2.5 text-[11.5px] text-amber-800 dark:text-amber-200 leading-relaxed">
                Disarankan menunggu hingga status kembali <span className="font-semibold">Online (Hijau)</span> sebelum keluar agar seluruh nilai dan absensi tercatat di server.
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={() => setLogoutConfirmOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  Tunggu Sinkronisasi
                </button>
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={() => void performLogout()}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  {loggingOut && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Tetap Keluar
                </button>
              </div>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>
    </div>
  );
}

function DesktopBannerHost() {
  const { hasPendingWrites } = useSyncStatus();
  return <DesktopUpdateBanner hasPendingWrites={hasPendingWrites} />;
}

export default function App() {
  const route =
    typeof window !== 'undefined'
      ? resolveSharedRouteFromLocation(window.location.pathname, window.location.search)
      : { kind: 'app' as const };

  useEffect(() => {
    setPwaInstallabilityEnabled(route.kind === 'app');
  }, [route.kind]);

  if (route.kind === 'shared') {
    return (
      <MotionConfig reducedMotion="user">
        <ErrorBoundary>
          <DeleteConfirmProvider>
            <SharedStudentView shortId={route.shortId} />
          </DeleteConfirmProvider>
        </ErrorBoundary>
      </MotionConfig>
    );
  }

  if (route.kind === 'not_found') {
    return (
      <MotionConfig reducedMotion="user">
        <ErrorBoundary>
          <NotFoundView
            reason={route.reason}
            requestedCode={route.requestedCode}
            requestedPath={route.requestedPath}
          />
        </ErrorBoundary>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <SyncProvider>
          <AuthProvider>
            <DeleteConfirmProvider>
              <AcademicWorkspace />
            </DeleteConfirmProvider>
          </AuthProvider>
          <DesktopBannerHost />
        </SyncProvider>
      </ErrorBoundary>
    </MotionConfig>
  );
}
