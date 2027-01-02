import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BookOpen,
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  CloudUpload,
  Download,
  Edit3,
  Eye,
  FileText,
  Filter,
  FolderPlus,
  GraduationCap,
  Info,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Lock,
  Maximize2,
  Paperclip,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Target,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import {
  ACADEMIC_TABLE_TOKENS,
  AcademicTableCard,
  AcademicTableViewport,
} from './AcademicTable';
import { ModalOverlay } from './MotionPrimitives';
import { AdaptiveTabGroup } from './AdaptiveTabGroup';
import { DocumentPreviewModal, DocumentPreviewPayload } from './DocumentPreviewModal';
import { LinkPreviewCard } from './LinkPreviewCard';
import { SpecialAssessmentPanel } from './SpecialAssessmentPanel';
import { AdminGradingPolicyPanel } from './AdminGradingPolicyPanel';
import { GradingLockOverridePanel } from './GradingLockOverridePanel';
import {
  DetailSkeleton,
  InlineLoadingIndicator,
  TableSkeleton,
} from './SkeletonPrimitives';
import { useDelayedLoading } from '../hooks/useDelayedLoading';
import {
  ActivityLinkPreview,
  buildFallbackLinkPreview,
  fetchLinkPreview,
  isSafeHttpUrl,
  normalizeHttpUrl,
} from '../lib/linkPreviewClient';
import {
  DEFAULT_EXAM_REMEDIAL_SETTINGS,
  DEFAULT_GRADING_POLICY_SETTINGS,
  deleteActivity,
  deleteChapter,
  downloadActivityDocumentBlob,
  getActivityDocumentation,
  getCachedGradingPolicySettings,
  getCachedStudentGradeMeta,
  getExamRemedialSettings,
  getGradingPolicySettings,
  listGradingLockOverridesForTeacher,
  loadActivityPhotoDisplayUrl,
  removeActivityAttachment,
  GradeConflictItem,
  StudentGradeRecordMeta,
  saveActivity,
  saveChapter,
  saveStudentGradesBatch,
  saveStudentGradesWithConflictCheck,
  updateActivityAssessmentCategory,
} from '../services/academicService';
import { areNumberMapsEqual } from '../lib/firestoreCache';
import {
  ACCEPTED_DOCUMENT_INPUT,
  CompressedPhotoResult,
  PreparedDocumentResult,
  compressActivityPhoto,
  decodeActivityDocumentChunks,
  formatBytesId,
  prepareActivityDocument,
} from '../lib/fileCompression';
import { trackFileCompression } from '../lib/firestoreUsageTracker';
import { prefetchPrivateActivityAsset } from '../lib/cloudinaryClient';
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
  ActivityCategory,
  ActivityDocumentation,
  ActivityType,
  AssessmentCategory,
  AttendanceSession,
  CHAPTER_ACTIVITY_TYPES,
  Chapter,
  ExamRemedialSettings,
  FIELD_LIMITS,
  GradingLockOverride,
  GradingPolicySettings,
  LearningActivity,
  SUMATIF_CHAPTER_ACTIVITY_TYPES,
  StorageProviderKind,
  Student,
  StudentGradeSpecialEntry,
  Subject,
  SumatifScope,
  computeAverage,
  computeSemesterAverage,
  formatAdaptiveStudentName,
  formatAssessmentCategoryLabel,
  formatBabText,
  formatShortDateId,
  getCompletionStatus,
  getIndonesianDayName,
  getTodayIsoDate,
  isChapterDailyActivity,
  isFormatifActivity,
  isMidSemesterActivity,
  isSemesterExamActivity,
  isStandaloneSumatifAsActivity,
  isSumatifActivity,
  isSumatifLingkupMateriActivity,
  parseLearningObjectives,
  resolveActivityObjective,
  resolveSumatifScope,
} from '../types/academic';
import {
  evaluateSpecialAssessmentPackage,
  formatLongDateWithDayId,
} from '../utils/remedialSchedule';
import {
  ActivityGradingPolicyStatus,
  evaluateActivityGradingPolicy,
  formatOverrideExpiryId,
  formatRemainingDurationId,
  isGradingLockOverrideActive,
} from '../utils/gradingPolicy';

interface Props {
  classId: string;
  subject: Subject;
  students: Student[];
  chapters: Chapter[];
  activities: LearningActivity[];
  grades: Record<string, Record<string, number | null>>;
  sessions?: AttendanceSession[];
  onReload: () => Promise<void>;
  onOpenShareModal?: () => void;
  isAdmin?: boolean;
  canManageExamSchedule?: boolean;
  canManageGradingPolicy?: boolean;
  canManageGradingLockOverrides?: boolean;
  currentUserEmail?: string;
  currentUserName?: string;
  isInitialLoading?: boolean;
  isRefreshing?: boolean;
  pendingGradeStudentIds?: Set<string>;
  gradeRecordMeta?: Record<string, StudentGradeRecordMeta>;
}

const FrozenGradebookSlot = React.memo<{
  active: boolean;
  renderContent: () => React.ReactNode;
}>(
  ({ renderContent }) => <>{renderContent()}</>,
  (_prev, next) => !next.active,
);

const KeepAliveGradebookPanel: React.FC<{
  active: boolean;
  renderContent: () => React.ReactNode;
}> = ({ active, renderContent }) => (
  <div className={active ? undefined : 'hidden'} aria-hidden={!active || undefined}>
    <FrozenGradebookSlot active={active} renderContent={renderContent} />
  </div>
);

export const GradesModule: React.FC<Props> = ({
  classId,
  subject,
  students,
  chapters,
  activities,
  grades,
  sessions = [],
  onReload,
  onOpenShareModal,
  isAdmin = false,
  canManageExamSchedule = false,
  canManageGradingPolicy,
  canManageGradingLockOverrides,
  currentUserEmail = '',
  currentUserName = '',
  isInitialLoading = false,
  isRefreshing = false,
  pendingGradeStudentIds,
  gradeRecordMeta = {},
}) => {
  const showTableSkeleton = useDelayedLoading(isInitialLoading, 160);
  const effectiveCanManageGradingPolicy = canManageGradingPolicy ?? isAdmin;
  const effectiveCanManageGradingLockOverrides =
    canManageGradingLockOverrides ?? isAdmin;
  const { requestDelete } = useDeleteConfirm();
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const adaptiveNameTier = useAdaptiveNameTier();
  const { activeCell, setActiveCell, selectCell } = useTableCrosshair();
  const [viewMode, setViewMode] = useState<'table' | 'missing' | 'special'>(() => {
    try {
      const saved = window.sessionStorage.getItem('siakad_grades_viewmode');
      if (saved === 'table' || saved === 'missing' || saved === 'special') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'table';
  });
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  useEffect(() => {
    if (!effectiveCanManageGradingPolicy && policyModalOpen) {
      setPolicyModalOpen(false);
    }
    if (!effectiveCanManageGradingLockOverrides && unlockModalOpen) {
      setUnlockModalOpen(false);
    }
  }, [
    effectiveCanManageGradingPolicy,
    effectiveCanManageGradingLockOverrides,
    policyModalOpen,
    unlockModalOpen,
  ]);
  useEffect(() => {
    try {
      window.sessionStorage.setItem('siakad_grades_viewmode', viewMode);
    } catch {
      // ignore
    }
  }, [viewMode]);
  const [hasVisitedTableTab, setHasVisitedTableTab] = useState<boolean>(() => viewMode === 'table');
  useEffect(() => {
    if (viewMode === 'table' && !hasVisitedTableTab) {
      setHasVisitedTableTab(true);
    }
  }, [viewMode, hasVisitedTableTab]);
  useStickyTableScroll(
    tableScrollRef,
    `${isInitialLoading}:${hasVisitedTableTab}:${students.length > 0}:${activities.length > 0}`,
  );
  const [missingStatusFilter, setMissingStatusFilter] = useState<'all' | 'unsubmitted' | 'below_kkm'>('all');
  const [missingActivityFilter, setMissingActivityFilter] = useState<string>('all');
  const [selectedMissingStudentId, setSelectedMissingStudentId] = useState<string>('');
  const [missingSidebarScrolled, setMissingSidebarScrolled] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [gradeEditorBaseline, setGradeEditorBaseline] = useState<
    Record<string, { updatedAtMs: number; scores: Record<string, number | null> }>
  >({});
  const [gradeConflictState, setGradeConflictState] = useState<{
    title: string;
    conflicts: GradeConflictItem[];
    pendingUpdates: {
      studentId: string;
      studentName?: string;
      scores: Record<string, number | null>;
      baselineScores: Record<string, number | null>;
      expectedUpdatedAtMs: number;
      exists: boolean;
    }[];
    successMessage: string;
    source: 'activity_modal' | 'student_modal' | 'single_cell';
  } | null>(null);
  const [resolvingGradeConflict, setResolvingGradeConflict] = useState(false);

  useEffect(() => {
    if (!saveMessage) return;
    const timer = window.setTimeout(() => {
      setSaveMessage(null);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [saveMessage]);

  // Exam schedule & remedial package settings (shared across school, managed by Admin/Operator)
  const [examSettings, setExamSettings] = useState<ExamRemedialSettings>(
    DEFAULT_EXAM_REMEDIAL_SETTINGS,
  );
  const [examScheduleModalOpen, setExamScheduleModalOpen] = useState(false);

  // Admin-only grading policy settings (late caps, >3 day assessment lock, susulan & remedial bounds)
  const [gradingPolicy, setGradingPolicy] = useState<GradingPolicySettings>(
    () => getCachedGradingPolicySettings() || DEFAULT_GRADING_POLICY_SETTINGS,
  );
  const gradingPolicyVersionRef = useRef(0);
  const [lockedNoticeTarget, setLockedNoticeTarget] = useState<{
    activity: LearningActivity;
    policyStatus: ActivityGradingPolicyStatus;
  } | null>(null);
  const [scoreModalError, setScoreModalError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const policyVersionAtStart = gradingPolicyVersionRef.current;
    void getExamRemedialSettings()
      .then((loaded) => {
        if (!cancelled) setExamSettings(loaded);
      })
      .catch(() => {
        // Keep defaults if unavailable
      });
    void getGradingPolicySettings()
      .then((loaded) => {
        if (!cancelled && gradingPolicyVersionRef.current === policyVersionAtStart) {
          setGradingPolicy(loaded);
        }
      })
      .catch(() => {
        // Keep defaults if unavailable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const scheduleEval = useMemo(
    () => evaluateSpecialAssessmentPackage(examSettings),
    [examSettings],
  );

  // Temporary unlock grants for locked assessments (granted by Admin / authorized Operator)
  const [lockOverrides, setLockOverrides] = useState<GradingLockOverride[]>([]);
  const [overridesReloadSeq, setOverridesReloadSeq] = useState(0);
  const [overrideNowMs, setOverrideNowMs] = useState(() => Date.now());

  useEffect(() => {
    const targetEmail = (
      effectiveCanManageGradingLockOverrides
        ? subject.teacherEmail || currentUserEmail || ''
        : currentUserEmail || ''
    )
      .trim()
      .toLowerCase();
    if (!targetEmail) {
      setLockOverrides([]);
      return;
    }
    let cancelled = false;
    void listGradingLockOverridesForTeacher(targetEmail, overridesReloadSeq > 0)
      .then((items) => {
        if (!cancelled) {
          setLockOverrides(items);
          setOverrideNowMs(Date.now());
        }
      })
      .catch(() => {
        if (!cancelled) setLockOverrides([]);
      });
    return () => {
      cancelled = true;
    };
  }, [
    classId,
    subject.id,
    subject.teacherEmail,
    currentUserEmail,
    effectiveCanManageGradingLockOverrides,
    overridesReloadSeq,
  ]);

  const subjectOverrideByActivityId = useMemo(() => {
    const map: Record<string, GradingLockOverride> = {};
    lockOverrides.forEach((ov) => {
      if (
        ov.classId === classId &&
        ov.subjectId === subject.id &&
        isGradingLockOverrideActive(ov, overrideNowMs)
      ) {
        const existing = map[ov.activityId];
        if (!existing || ov.expiresAtMs > existing.expiresAtMs) {
          map[ov.activityId] = ov;
        }
      }
    });
    return map;
  }, [lockOverrides, classId, subject.id, overrideNowMs]);

  useEffect(() => {
    const now = Date.now();
    let nearestExpiry: number | null = null;
    lockOverrides.forEach((ov) => {
      if (ov.classId === classId && ov.subjectId === subject.id && ov.expiresAtMs > now) {
        if (nearestExpiry === null || ov.expiresAtMs < nearestExpiry) {
          nearestExpiry = ov.expiresAtMs;
        }
      }
    });
    if (nearestExpiry === null) return;
    const delay = Math.max(500, nearestExpiry - now + 500);
    const timer = window.setTimeout(() => {
      setOverrideNowMs(Date.now());
    }, Math.min(delay, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [lockOverrides, classId, subject.id, overrideNowMs]);

  const activityPolicyMap = useMemo(() => {
    const map: Record<string, ActivityGradingPolicyStatus> = {};
    activities.forEach((act) => {
      map[act.id] = evaluateActivityGradingPolicy(
        act,
        gradingPolicy,
        undefined,
        subjectOverrideByActivityId[act.id],
        overrideNowMs,
      );
    });
    return map;
  }, [activities, gradingPolicy, subjectOverrideByActivityId, overrideNowMs]);

  const getActivityPolicy = (
    act: LearningActivity,
    nowOverrideMs?: number,
  ): ActivityGradingPolicyStatus => {
    if (typeof nowOverrideMs === 'number') {
      return evaluateActivityGradingPolicy(
        act,
        gradingPolicy,
        undefined,
        subjectOverrideByActivityId[act.id],
        nowOverrideMs,
      );
    }
    return (
      activityPolicyMap[act.id] ||
      evaluateActivityGradingPolicy(
        act,
        gradingPolicy,
        undefined,
        subjectOverrideByActivityId[act.id],
        overrideNowMs,
      )
    );
  };

  const allActivitiesLocked = useMemo(
    () =>
      activities.length > 0 &&
      activities.every((act) => {
        const st = activityPolicyMap[act.id];
        return st ? st.isLockedForTeacher : false;
      }),
    [activities, activityPolicyMap],
  );

  const gradeMeta = useMemo(
    () => getCachedStudentGradeMeta(classId, subject.id),
    [classId, subject.id, grades],
  );

  // Chapter modal
  const [chapterModalOpen, setChapterModalOpen] = useState(false);
  const [editingChapter, setEditingChapter] = useState<Chapter | null>(null);
  const [chapterTitle, setChapterTitle] = useState('');
  const [chapterObjective, setChapterObjective] = useState('');
  const [chapterSaveError, setChapterSaveError] = useState<string | null>(null);
  const [savingChapter, setSavingChapter] = useState(false);
  const [chapterSlmWarning, setChapterSlmWarning] = useState<{
    prevChapter: Chapter;
    lastActivity: LearningActivity | null;
  } | null>(null);
  const [pendingPromoteActivity, setPendingPromoteActivity] = useState<{
    chapter: Chapter;
    activity: LearningActivity;
  } | null>(null);

  // Chapter Objective Viewer & All Chapters Summary Modal
  const [objectiveViewerChapter, setObjectiveViewerChapter] = useState<Chapter | null>(null);
  const [allChaptersModalOpen, setAllChaptersModalOpen] = useState(false);

  // Activity modal
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<LearningActivity | null>(null);
  const [actCategory, setActCategory] = useState<ActivityCategory>('chapter_activity');
  const [actChapterId, setActChapterId] = useState('');
  const [actAssessmentCategory, setActAssessmentCategory] =
    useState<AssessmentCategory>('formatif');
  const [actSumatifScope, setActSumatifScope] = useState<SumatifScope>('lingkup_materi');
  const [actObjectiveIndex, setActObjectiveIndex] = useState<number | null>(null);
  const [actTitle, setActTitle] = useState('');
  const [actDate, setActDate] = useState(getTodayIsoDate());
  const [actType, setActType] = useState<ActivityType>('Tugas Individu');
  const [actCustomType, setActCustomType] = useState('');
  const [actDocText, setActDocText] = useState('');

  // Table filter state (Formatif, Sumatif, Bab, UTS & UAS, Tujuan Pembelajaran)
  type GradeTableFilterMode =
    | 'all'
    | 'formatif'
    | 'sumatif'
    | 'chapter'
    | 'exams'
    | 'objective';
  const [gradeFilterMode, setGradeFilterMode] = useState<GradeTableFilterMode>('all');
  const [lastSubFilterMode, setLastSubFilterMode] = useState<'sumatif' | 'chapter' | 'objective'>('sumatif');
  const [gradeSumatifScopeFilter, setGradeSumatifScopeFilter] = useState<'all' | SumatifScope>('all');
  const [gradeFilterChapterId, setGradeFilterChapterId] = useState<string>('all');
  const [gradeFilterObjectiveKey, setGradeFilterObjectiveKey] = useState<string>('all');
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);

  const viewModeSwitchGroupId = useId();
  const assessmentSwitchGroupId = useId();
  const sumatifScopeSwitchGroupId = useId();
  const missingFilterGroupId = useId();
  const tableFilterGroupId = useId();
  const tableSumatifSubFilterGroupId = useId();

  const extractTimestampMs = (val: unknown): number => {
    if (!val) return 0;
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    if (val instanceof Date) return Number.isFinite(val.getTime()) ? val.getTime() : 0;
    if (typeof val === 'string') {
      const parsed = Date.parse(val);
      return Number.isFinite(parsed) ? parsed : 0;
    }
    if (typeof val === 'object') {
      const obj = val as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
      if (typeof obj.toMillis === 'function') {
        const ms = obj.toMillis();
        return Number.isFinite(ms) ? ms : 0;
      }
      if (typeof obj.seconds === 'number') {
        return obj.seconds * 1000 + Math.floor((obj.nanoseconds || 0) / 1e6);
      }
    }
    return 0;
  };

  const latestChapterId = useMemo(() => {
    if (chapters.length === 0) return '';
    let latest = chapters[0];
    let latestOrder = Number(latest.orderIndex) || 0;
    let latestCreatedMs = extractTimestampMs(latest.createdAt);

    for (let i = 1; i < chapters.length; i += 1) {
      const ch = chapters[i];
      const chOrder = Number(ch.orderIndex) || 0;
      const chCreatedMs = extractTimestampMs(ch.createdAt);
      if (chOrder > latestOrder) {
        latest = ch;
        latestOrder = chOrder;
        latestCreatedMs = chCreatedMs;
      } else if (chOrder === latestOrder) {
        if (chCreatedMs > 0 || latestCreatedMs > 0) {
          if (chCreatedMs >= latestCreatedMs) {
            latest = ch;
            latestCreatedMs = chCreatedMs;
          }
        } else {
          latest = ch;
        }
      }
    }
    return latest.id;
  }, [chapters]);

  const selectedModalChapter = useMemo(
    () => chapters.find((ch) => ch.id === actChapterId) || null,
    [chapters, actChapterId],
  );

  const selectedModalChapterObjectives = useMemo(
    () =>
      selectedModalChapter
        ? parseLearningObjectives(selectedModalChapter.learningObjective)
        : [],
    [selectedModalChapter],
  );

  const computeNextAssessmentTitle = (targetChapterId: string): string => {
    if (!targetChapterId) {
      return 'Asesmen 1';
    }
    const chapterActs = activities
      .filter((a) => isChapterDailyActivity(a) && a.chapterId === targetChapterId)
      .sort((a, b) => {
        const orderDiff = (Number(a.orderIndex) || 0) - (Number(b.orderIndex) || 0);
        if (orderDiff !== 0) return orderDiff;
        const createdDiff = extractTimestampMs(a.createdAt) - extractTimestampMs(b.createdAt);
        if (createdDiff !== 0) return createdDiff;
        return (a.date || '').localeCompare(b.date || '');
      });

    if (chapterActs.length === 0) {
      return 'Asesmen 1';
    }

    const usedNumbers = new Set<number>();
    let maxNumber = 0;
    let latestNumber: number | null = null;

    chapterActs.forEach((act) => {
      const match = act.title.trim().match(/^Asesmen\s+(\d+)$/i);
      if (match) {
        const num = Number.parseInt(match[1], 10);
        if (Number.isFinite(num) && num > 0) {
          usedNumbers.add(num);
          if (num > maxNumber) maxNumber = num;
          latestNumber = num;
        }
      }
    });

    if (latestNumber !== null) {
      const nextFromLatest = latestNumber + 1;
      return `Asesmen ${usedNumbers.has(nextFromLatest) ? maxNumber + 1 : nextFromLatest}`;
    }

    return `Asesmen ${chapterActs.length + 1}`;
  };

  const handleModalChapterChange = (nextChapterId: string) => {
    setActChapterId(nextChapterId);
    const ch = chapters.find((c) => c.id === nextChapterId) || null;
    const objs = ch ? parseLearningObjectives(ch.learningObjective) : [];
    if (objs.length === 0) {
      setActObjectiveIndex(null);
    } else {
      setActObjectiveIndex(0);
    }
    if (
      !editingActivity &&
      actCategory === 'chapter_activity' &&
      (!actTitle.trim() || /^Asesmen\s+\d+$/i.test(actTitle.trim()))
    ) {
      setActTitle(computeNextAssessmentTitle(nextChapterId));
    }
  };
  const [actPhotoDataUrl, setActPhotoDataUrl] = useState<string>('');
  const [actPhotoResult, setActPhotoResult] = useState<CompressedPhotoResult | null>(null);
  const [actPhotoRemoved, setActPhotoRemoved] = useState(false);
  const [actPhotoError, setActPhotoError] = useState<string | null>(null);
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [actDocFileDraft, setActDocFileDraft] = useState<PreparedDocumentResult | null>(null);
  const [actExistingDocMeta, setActExistingDocMeta] = useState<{
    fileName: string;
    mimeType: string;
    originalSize: number;
    storedSize: number;
    encoding: 'none' | 'gzip';
    chunkCount: number;
    storageProvider?: StorageProviderKind;
  } | null>(null);
  const [actExistingPhotoUrl, setActExistingPhotoUrl] = useState('');
  const actExistingPhotoRevokeRef = useRef<(() => void) | null>(null);
  const [actDocFileRemoved, setActDocFileRemoved] = useState(false);
  const [actDocFileError, setActDocFileError] = useState<string | null>(null);
  const [actLinkInput, setActLinkInput] = useState('');
  const [actLinkPreview, setActLinkPreview] = useState<ActivityLinkPreview | null>(null);
  const [actLinkRemoved, setActLinkRemoved] = useState(false);
  const [actLinkError, setActLinkError] = useState<string | null>(null);
  const [fetchingLinkPreview, setFetchingLinkPreview] = useState(false);
  const [actSaveError, setActSaveError] = useState<string | null>(null);
  const [preparingDocFile, setPreparingDocFile] = useState(false);
  const [savingActivity, setSavingActivity] = useState(false);

  // Documentation viewer modal
  const [docModalActivity, setDocModalActivity] = useState<LearningActivity | null>(null);
  const [docDetails, setDocDetails] = useState<ActivityDocumentation | null>(null);
  const [docPhotoUrl, setDocPhotoUrl] = useState('');
  const docPhotoRevokeRef = useRef<(() => void) | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);

  // Activity Full Detail modal (separate from Score Editor modal)
  const [detailModalActivity, setDetailModalActivity] = useState<LearningActivity | null>(null);
  const [detailDoc, setDetailDoc] = useState<ActivityDocumentation | null>(null);
  const [detailPhotoUrl, setDetailPhotoUrl] = useState('');
  const detailPhotoRevokeRef = useRef<(() => void) | null>(null);
  const [loadingDetailDoc, setLoadingDetailDoc] = useState(false);
  const [downloadingDoc, setDownloadingDoc] = useState(false);
  const [openingDocPreview, setOpeningDocPreview] = useState(false);
  const [removingAttachment, setRemovingAttachment] = useState(false);
  const [docActionError, setDocActionError] = useState<string | null>(null);
  const [docPreviewPayload, setDocPreviewPayload] = useState<DocumentPreviewPayload | null>(null);

  const hasAttachedDocument = (docData: ActivityDocumentation | null | undefined): boolean =>
    Boolean(
      docData?.docFileName &&
        ((docData.docFileChunkCount || 0) > 0 || Boolean(docData.docFileCloudinaryPublicId)),
    );

  useEffect(() => {
    return () => {
      actExistingPhotoRevokeRef.current?.();
      docPhotoRevokeRef.current?.();
      detailPhotoRevokeRef.current?.();
    };
  }, []);

  // Keep stacked detail/doc/objective modals synchronized with live data after child edits
  useEffect(() => {
    setDetailModalActivity((prev) => {
      if (!prev) return null;
      return activities.find((a) => a.id === prev.id) || null;
    });
    setDocModalActivity((prev) => {
      if (!prev) return null;
      return activities.find((a) => a.id === prev.id) || null;
    });
  }, [activities]);

  useEffect(() => {
    setObjectiveViewerChapter((prev) => {
      if (!prev) return null;
      return chapters.find((ch) => ch.id === prev.id) || null;
    });
  }, [chapters]);

  // Dedicated Score Editor Modals (outside read-only table)
  const [scoreModalActivity, setScoreModalActivity] = useState<LearningActivity | null>(null);
  const [scoreModalStudent, setScoreModalStudent] = useState<Student | null>(null);
  const [modalScoresDraft, setModalScoresDraft] = useState<Record<string, string>>({});
  const [modalSearch, setModalSearch] = useState('');
  const [savingModalScores, setSavingModalScores] = useState(false);
  const [cellActionPopupOpen, setCellActionPopupOpen] = useState(false);
  const [singleCellEditMode, setSingleCellEditMode] = useState(false);
  const [singleCellScoreDraft, setSingleCellScoreDraft] = useState('');
  const [singleCellError, setSingleCellError] = useState<string | null>(null);
  const [savingSingleCell, setSavingSingleCell] = useState(false);

  const openCellActionDetail = useCallback(() => {
    setSingleCellEditMode(false);
    setSingleCellError(null);
    setCellActionPopupOpen(true);
  }, []);

  const { handleCellClick } = useTableCellInteraction(selectCell, openCellActionDetail);

  const closeCellActionPopup = () => {
    if (savingSingleCell) return;
    setCellActionPopupOpen(false);
    setSingleCellEditMode(false);
    setSingleCellError(null);
  };

  const kkm = subject.kkm || 75;

  const dailyActivities = useMemo(
    () => activities.filter((a) => isChapterDailyActivity(a)),
    [activities],
  );

  const standaloneSumatifAsActivities = useMemo(
    () => activities.filter((a) => isStandaloneSumatifAsActivity(a)),
    [activities],
  );

  const chapterActivitiesMap = useMemo(() => {
    const map: Record<string, LearningActivity[]> = {};
    chapters.forEach((ch) => {
      map[ch.id] = [];
    });
    dailyActivities.forEach((a) => {
      if (map[a.chapterId]) {
        map[a.chapterId].push(a);
      }
    });
    return map;
  }, [chapters, dailyActivities]);

  const midActivities = useMemo(
    () => activities.filter((a) => isMidSemesterActivity(a)),
    [activities],
  );
  const semesterActivities = useMemo(
    () => activities.filter((a) => isSemesterExamActivity(a)),
    [activities],
  );

  // All Tujuan Pembelajaran (TP) entries across chapters for the Tujuan Pembelajaran filter
  const allObjectiveEntries = useMemo(() => {
    const entries: Array<{
      key: string;
      chapter: Chapter;
      chapterIdx: number;
      tpIdx: number;
      tpLabel: string;
      tpText: string;
      activities: LearningActivity[];
    }> = [];
    chapters.forEach((ch, chIdx) => {
      const tpList = parseLearningObjectives(ch.learningObjective);
      const chActs = chapterActivitiesMap[ch.id] || [];
      tpList.forEach((tpText, tpIdx) => {
        const linkedActs = chActs.filter((act) => {
          const resolved = resolveActivityObjective(act, ch);
          return resolved?.index === tpIdx;
        });
        entries.push({
          key: `${ch.id}::${tpIdx}`,
          chapter: ch,
          chapterIdx: chIdx,
          tpIdx,
          tpLabel: `TP ${tpIdx + 1}`,
          tpText,
          activities: linkedActs,
        });
      });
    });
    return entries;
  }, [chapters, chapterActivitiesMap]);

  useEffect(() => {
    setActiveCell(null);
  }, [
    gradeFilterMode,
    gradeSumatifScopeFilter,
    gradeFilterChapterId,
    gradeFilterObjectiveKey,
    subject.id,
    classId,
  ]);

  useEffect(() => {
    if (
      gradeFilterChapterId !== 'all' &&
      !chapters.some((c) => c.id === gradeFilterChapterId)
    ) {
      setGradeFilterChapterId('all');
    }
  }, [chapters, gradeFilterChapterId]);

  useEffect(() => {
    if (
      gradeFilterObjectiveKey !== 'all' &&
      !allObjectiveEntries.some((entry) => entry.key === gradeFilterObjectiveKey)
    ) {
      setGradeFilterObjectiveKey('all');
    }
  }, [allObjectiveEntries, gradeFilterObjectiveKey]);

  interface TableGroupBlock {
    id: string;
    label: string;
    chapter?: Chapter;
    objectiveText?: string;
    activities: LearningActivity[];
    avgHeaderLabel: string;
    headerBgClass: string;
  }

  const visibleTableModel = useMemo(() => {
    const groups: TableGroupBlock[] = [];
    let visibleMid: LearningActivity[] = [];
    let visibleStandaloneSas: LearningActivity[] = [];
    let visibleSem: LearningActivity[] = [];
    let showGroupRecap = false;
    let groupRecapTitle = 'Rekap Nilai Harian';
    let groupRecapAvgLabel = 'Rata Harian';
    let groupRecapActivities: LearningActivity[] = [];
    let showSemRecap = false;
    let semRecapTitle = 'Rekap Nilai Semester';
    let semRecapAvgLabel = 'Rata Semester';

    if (gradeFilterMode === 'all') {
      chapters.forEach((ch) => {
        groups.push({
          id: ch.id,
          label: formatBabText(ch.title),
          chapter: ch,
          activities: chapterActivitiesMap[ch.id] || [],
          avgHeaderLabel: 'Rata Bab',
          headerBgClass: 'bg-[#f2fbf9] dark:bg-[#112427] text-teal-900 dark:text-teal-200',
        });
      });
      showGroupRecap = chapters.length > 0 || dailyActivities.length > 0;
      groupRecapTitle = 'Rekap Nilai Harian';
      groupRecapAvgLabel = 'Rata Harian';
      groupRecapActivities = dailyActivities;
      visibleMid = midActivities;
      visibleStandaloneSas = standaloneSumatifAsActivities;
      visibleSem = semesterActivities;
      showSemRecap = true;
    } else if (gradeFilterMode === 'formatif') {
      const matchedDaily: LearningActivity[] = [];
      chapters.forEach((ch) => {
        const chActs = (chapterActivitiesMap[ch.id] || []).filter((a) =>
          isFormatifActivity(a),
        );
        if (chActs.length > 0) {
          matchedDaily.push(...chActs);
          groups.push({
            id: ch.id,
            label: formatBabText(ch.title),
            chapter: ch,
            activities: chActs,
            avgHeaderLabel: 'Rata Formatif',
            headerBgClass: 'bg-[#f0f7fe] dark:bg-[#102030] text-sky-900 dark:text-sky-200',
          });
        }
      });
      visibleMid = midActivities.filter((a) => isFormatifActivity(a));
      visibleSem = semesterActivities.filter((a) => isFormatifActivity(a));
      const allMatched = [...matchedDaily, ...visibleMid, ...visibleSem];
      showGroupRecap = allMatched.length > 0 && visibleMid.length === 0 && visibleSem.length === 0;
      groupRecapTitle = 'Rekap Nilai Formatif';
      groupRecapAvgLabel = 'Rata Formatif';
      groupRecapActivities = matchedDaily;
      showSemRecap = visibleMid.length > 0 || visibleSem.length > 0;
    } else if (gradeFilterMode === 'sumatif') {
      const matchesSumatif = (act: LearningActivity) => {
        if (!isSumatifActivity(act)) return false;
        if (gradeSumatifScopeFilter === 'all') return true;
        return resolveSumatifScope(act) === gradeSumatifScopeFilter;
      };
      const matchedDaily: LearningActivity[] = [];
      if (gradeSumatifScopeFilter !== 'akhir_semester') {
        chapters.forEach((ch) => {
          const chActs = (chapterActivitiesMap[ch.id] || []).filter(matchesSumatif);
          if (chActs.length > 0) {
            matchedDaily.push(...chActs);
            groups.push({
              id: ch.id,
              label: formatBabText(ch.title),
              chapter: ch,
              activities: chActs,
              avgHeaderLabel: 'Rata Sumatif',
              headerBgClass: 'bg-[#fef9ee] dark:bg-[#231d12] text-amber-900 dark:text-amber-200',
            });
          }
        });
      }
      visibleMid = midActivities.filter(matchesSumatif);
      visibleStandaloneSas = standaloneSumatifAsActivities.filter(matchesSumatif);
      visibleSem = semesterActivities.filter(matchesSumatif);

      if (gradeSumatifScopeFilter === 'lingkup_materi') {
        const slmCombined = [...matchedDaily, ...visibleMid];
        showGroupRecap = slmCombined.length > 0;
        groupRecapTitle = 'Rekap Sumatif Lingkup Materi';
        groupRecapAvgLabel = 'Rata Sumatif LM';
        groupRecapActivities = slmCombined;
        showSemRecap = visibleSem.length > 0;
      } else if (gradeSumatifScopeFilter === 'akhir_semester') {
        showGroupRecap = false;
        showSemRecap =
          visibleStandaloneSas.length > 0 || visibleSem.length > 0 || visibleMid.length > 0;
        semRecapTitle = 'Rekap Sumatif Akhir Semester';
        semRecapAvgLabel = 'Rata Sumatif AS';
      } else {
        showGroupRecap = matchedDaily.length > 0;
        groupRecapTitle = 'Rekap Sumatif Bab';
        groupRecapAvgLabel = 'Rata Sumatif';
        groupRecapActivities = matchedDaily;
        showSemRecap =
          visibleMid.length > 0 || visibleStandaloneSas.length > 0 || visibleSem.length > 0;
      }
    } else if (gradeFilterMode === 'chapter') {
      const targetChapters =
        gradeFilterChapterId === 'all'
          ? chapters
          : chapters.filter((ch) => ch.id === gradeFilterChapterId);
      const matchedDaily: LearningActivity[] = [];
      targetChapters.forEach((ch) => {
        const chActs = chapterActivitiesMap[ch.id] || [];
        matchedDaily.push(...chActs);
        groups.push({
          id: ch.id,
          label: formatBabText(ch.title),
          chapter: ch,
          activities: chActs,
          avgHeaderLabel: 'Rata Bab',
          headerBgClass: 'bg-[#f2fbf9] dark:bg-[#112427] text-teal-900 dark:text-teal-200',
        });
      });
      showGroupRecap = gradeFilterChapterId === 'all' && targetChapters.length > 0;
      groupRecapTitle = 'Rekap Nilai Harian';
      groupRecapAvgLabel = 'Rata Harian';
      groupRecapActivities = matchedDaily;
    } else if (gradeFilterMode === 'exams') {
      visibleMid = midActivities;
      visibleSem = semesterActivities;
      showSemRecap = visibleMid.length > 0 || visibleSem.length > 0;
      semRecapTitle = 'Rekap UTS & UAS';
      semRecapAvgLabel = 'Rata Semester';
    } else if (gradeFilterMode === 'objective') {
      const targetEntries =
        gradeFilterObjectiveKey === 'all'
          ? allObjectiveEntries.filter((e) => e.activities.length > 0)
          : allObjectiveEntries.filter((e) => e.key === gradeFilterObjectiveKey);
      const matchedTpActs: LearningActivity[] = [];
      targetEntries.forEach((entry) => {
        matchedTpActs.push(...entry.activities);
        groups.push({
          id: entry.key,
          label: `Bab ${entry.chapterIdx + 1} · ${entry.tpLabel}`,
          chapter: entry.chapter,
          objectiveText: entry.tpText,
          activities: entry.activities,
          avgHeaderLabel: 'Rata TP',
          headerBgClass: 'bg-[#effaf4] dark:bg-[#10241c] text-emerald-900 dark:text-emerald-200',
        });
      });
      showGroupRecap = groups.length > 1;
      groupRecapTitle = 'Rekap Tujuan Pembelajaran';
      groupRecapAvgLabel = 'Rata TP';
      groupRecapActivities = matchedTpActs;
    }

    const totalVisibleActivities =
      groups.reduce((sum, g) => sum + g.activities.length, 0) +
      visibleMid.length +
      visibleStandaloneSas.length +
      visibleSem.length;
    const hasVisibleColumns =
      groups.length > 0 ||
      showGroupRecap ||
      visibleMid.length > 0 ||
      visibleStandaloneSas.length > 0 ||
      visibleSem.length > 0 ||
      showSemRecap;

    return {
      groups,
      visibleMidActivities: visibleMid,
      visibleStandaloneSasActivities: visibleStandaloneSas,
      visibleSemesterActivities: visibleSem,
      showGroupRecap,
      groupRecapTitle,
      groupRecapAvgLabel,
      groupRecapActivities,
      showSemRecap,
      semRecapTitle,
      semRecapAvgLabel,
      totalVisibleActivities,
      hasVisibleColumns,
    };
  }, [
    gradeFilterMode,
    gradeSumatifScopeFilter,
    gradeFilterChapterId,
    gradeFilterObjectiveKey,
    chapters,
    chapterActivitiesMap,
    dailyActivities,
    standaloneSumatifAsActivities,
    midActivities,
    semesterActivities,
    allObjectiveEntries,
  ]);

  const colRanges = useMemo(() => {
    let cursor = 2;
    const groupRanges: Record<string, { start: number; end: number }> = {};
    visibleTableModel.groups.forEach((grp) => {
      const len = grp.activities.length + 2;
      groupRanges[grp.id] = { start: cursor, end: cursor + len - 1 };
      cursor += len;
    });
    const dailyRecapStart = visibleTableModel.showGroupRecap ? cursor : -1;
    if (visibleTableModel.showGroupRecap) {
      cursor += 2;
    }
    const midStart = cursor;
    cursor += visibleTableModel.visibleMidActivities.length;
    const standaloneSasStart = cursor;
    cursor += visibleTableModel.visibleStandaloneSasActivities.length;
    const semStart = cursor;
    cursor += visibleTableModel.visibleSemesterActivities.length;
    const semRecapStart = visibleTableModel.showSemRecap ? cursor : -1;
    return {
      groupRanges,
      dailyRecapStart,
      midStart,
      standaloneSasStart,
      semStart,
      semRecapStart,
    };
  }, [visibleTableModel]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) => s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q),
    );
  }, [students, searchQuery]);

  const orderedActivitiesWithGroup = useMemo(() => {
    const list: { activity: LearningActivity; groupLabel: string }[] = [];
    chapters.forEach((ch) => {
      const chActs = chapterActivitiesMap[ch.id] || [];
      chActs.forEach((act) => {
        list.push({
          activity: act,
          groupLabel: formatBabText(ch.title),
        });
      });
    });
    midActivities.forEach((act) => {
      list.push({ activity: act, groupLabel: 'Mid Semester (UTS)' });
    });
    standaloneSumatifAsActivities.forEach((act) => {
      list.push({ activity: act, groupLabel: 'Sumatif Akhir Semester' });
    });
    semesterActivities.forEach((act) => {
      list.push({ activity: act, groupLabel: 'Semester (UAS)' });
    });
    return list;
  }, [
    chapters,
    chapterActivitiesMap,
    midActivities,
    standaloneSumatifAsActivities,
    semesterActivities,
  ]);

  const missingTrackerData = useMemo(() => {
    type MissingIssueKind = 'empty' | 'zero' | 'below_kkm';
    interface StudentIssueItem {
      activity: LearningActivity;
      groupLabel: string;
      score: number | null;
      kind: MissingIssueKind;
    }

    const allStudentsWithIssues: {
      student: Student;
      issues: StudentIssueItem[];
      emptyOrZeroCount: number;
      belowKkmCount: number;
    }[] = [];

    let totalUnsubmitted = 0;
    let totalBelowKkm = 0;

    students.forEach((stu) => {
      const stuScores = grades[stu.id] || {};
      const issues: StudentIssueItem[] = [];
      let emptyOrZeroCount = 0;
      let belowKkmCount = 0;

      orderedActivitiesWithGroup.forEach(({ activity, groupLabel }) => {
        const raw = stuScores[activity.id];
        if (raw === null || raw === undefined) {
          issues.push({ activity, groupLabel, score: null, kind: 'empty' });
          emptyOrZeroCount += 1;
          totalUnsubmitted += 1;
        } else if (raw === 0) {
          issues.push({ activity, groupLabel, score: 0, kind: 'zero' });
          emptyOrZeroCount += 1;
          totalUnsubmitted += 1;
        } else if (raw < kkm) {
          issues.push({ activity, groupLabel, score: raw, kind: 'below_kkm' });
          belowKkmCount += 1;
          totalBelowKkm += 1;
        }
      });

      if (issues.length > 0) {
        allStudentsWithIssues.push({
          student: stu,
          issues,
          emptyOrZeroCount,
          belowKkmCount,
        });
      }
    });

    const q = searchQuery.trim().toLowerCase();
    const visibleRows = allStudentsWithIssues
      .filter((entry) => {
        if (!q) return true;
        return (
          entry.student.name.toLowerCase().includes(q) ||
          entry.student.nis.toLowerCase().includes(q)
        );
      })
      .map((entry) => {
        const filteredIssues = entry.issues.filter((item) => {
          const matchAct =
            missingActivityFilter === 'all' || item.activity.id === missingActivityFilter;
          const matchStatus =
            missingStatusFilter === 'all'
              ? true
              : missingStatusFilter === 'unsubmitted'
                ? item.kind === 'empty' || item.kind === 'zero'
                : item.kind === 'below_kkm';
          return matchAct && matchStatus;
        });
        return {
          ...entry,
          filteredIssues,
        };
      })
      .filter((entry) => entry.filteredIssues.length > 0);

    return {
      studentsWithAnyIssueCount: allStudentsWithIssues.length,
      totalUnsubmitted,
      totalBelowKkm,
      visibleRows,
    };
  }, [
    students,
    grades,
    orderedActivitiesWithGroup,
    kkm,
    searchQuery,
    missingActivityFilter,
    missingStatusFilter,
  ]);

  const activeMissingRow = useMemo(() => {
    const rows = missingTrackerData.visibleRows;
    if (rows.length === 0) return null;
    return (
      rows.find((entry) => entry.student.id === selectedMissingStudentId) ||
      rows[0]
    );
  }, [missingTrackerData.visibleRows, selectedMissingStudentId]);

  const activeMissingStudentIndex = useMemo(() => {
    if (!activeMissingRow) return 0;
    const idx = missingTrackerData.visibleRows.findIndex(
      (entry) => entry.student.id === activeMissingRow.student.id,
    );
    return idx >= 0 ? idx : 0;
  }, [missingTrackerData.visibleRows, activeMissingRow]);

  useEffect(() => {
    const rows = missingTrackerData.visibleRows;
    if (rows.length === 0) {
      if (selectedMissingStudentId !== '') setSelectedMissingStudentId('');
      setMissingSidebarScrolled(false);
      return;
    }
    if (!rows.some((entry) => entry.student.id === selectedMissingStudentId)) {
      setSelectedMissingStudentId(rows[0].student.id);
    }
  }, [missingTrackerData.visibleRows, selectedMissingStudentId]);

  // Dedicated Activity Score Editor Modal handlers
  const openActivityScoreEditor = (act: LearningActivity) => {
    const policyStatus = getActivityPolicy(act, Date.now());
    if (policyStatus.isLockedForTeacher) {
      setScoreModalActivity(null);
      setScoreModalStudent(null);
      setLockedNoticeTarget({ activity: act, policyStatus });
      return;
    }
    const initial: Record<string, string> = {};
    const baseline: Record<string, { updatedAtMs: number; scores: Record<string, number | null> }> = {};
    students.forEach((stu) => {
      const v = grades[stu.id]?.[act.id];
      initial[stu.id] = typeof v === 'number' ? String(v) : '';
      baseline[stu.id] = {
        updatedAtMs: gradeRecordMeta[stu.id]?.updatedAtMs ?? 0,
        scores: { ...(grades[stu.id] || {}) },
      };
    });
    setGradeEditorBaseline(baseline);
    setModalScoresDraft(initial);
    setModalSearch('');
    setScoreModalError(null);
    setScoreModalStudent(null);
    setScoreModalActivity(act);
  };

  const handleSaveActivityModalScores = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scoreModalActivity) return;

    const policyStatus = getActivityPolicy(scoreModalActivity, Date.now());
    if (policyStatus.isLockedForTeacher) {
      setScoreModalActivity(null);
      setLockedNoticeTarget({ activity: scoreModalActivity, policyStatus });
      return;
    }

    const effectiveCap =
      policyStatus.maxAllowedScore !== null
        ? policyStatus.maxAllowedScore
        : 100;

    setScoreModalError(null);
    const violations: string[] = [];
    const updates: {
      studentId: string;
      studentName?: string;
      scores: Record<string, number | null>;
      baselineScores: Record<string, number | null>;
      expectedUpdatedAtMs: number;
      exists: boolean;
    }[] = [];

    students.forEach((stu) => {
      const raw = (modalScoresDraft[stu.id] ?? '').trim();
      let parsed: number | null = null;
      if (raw !== '') {
        const n = Number(raw);
        if (!Number.isNaN(n)) {
          parsed = Math.min(100, Math.max(0, n));
        }
      }
      const baselineEntry = gradeEditorBaseline[stu.id];
      const baseScores = baselineEntry?.scores ?? grades[stu.id] ?? {};
      const prevVal = baseScores[scoreModalActivity.id] ?? null;
      if (prevVal !== parsed) {
        if (parsed !== null && parsed > effectiveCap) {
          violations.push(`${stu.name} (${parsed} > maks. ${effectiveCap})`);
          return;
        }
        const nextScores: Record<string, number | null> = {
          ...baseScores,
        };
        if (parsed === null) {
          delete nextScores[scoreModalActivity.id];
        } else {
          nextScores[scoreModalActivity.id] = parsed;
        }
        updates.push({
          studentId: stu.id,
          studentName: stu.name,
          scores: nextScores,
          baselineScores: baseScores,
          expectedUpdatedAtMs: baselineEntry?.updatedAtMs ?? gradeRecordMeta[stu.id]?.updatedAtMs ?? 0,
          exists: Boolean(grades[stu.id] || baselineEntry?.updatedAtMs),
        });
      }
    });

    if (violations.length > 0) {
      setScoreModalError(
        `Nilai melebihi batas keterlambatan H+${policyStatus.daysLate} (maksimal ${effectiveCap}): ${violations.slice(0, 3).join(', ')}${violations.length > 3 ? ` dan ${violations.length - 3} siswa lainnya` : ''}.`,
      );
      return;
    }

    setSavingModalScores(true);
    try {
      if (updates.length > 0) {
        const successMsg = `Nilai kolom "${scoreModalActivity.title}" berhasil diperbarui (${updates.length} siswa).`;
        const res = await saveStudentGradesWithConflictCheck(classId, subject.id, updates);
        if (res.status === 'conflict' && res.conflicts && res.conflicts.length > 0) {
          setGradeConflictState({
            title: `Konflik Nilai · ${scoreModalActivity.title}`,
            conflicts: res.conflicts,
            pendingUpdates: updates,
            successMessage: successMsg,
            source: 'activity_modal',
          });
          return;
        }
        if (res.status === 'saved') {
          setSaveMessage(successMsg);
          void onReload();
        }
      }
      setScoreModalActivity(null);
    } finally {
      setSavingModalScores(false);
    }
  };

  // Dedicated Student Score Editor Modal handlers
  const openStudentScoreEditor = (stu: Student) => {
    const initial: Record<string, string> = {};
    activities.forEach((act) => {
      const v = grades[stu.id]?.[act.id];
      initial[act.id] = typeof v === 'number' ? String(v) : '';
    });
    setGradeEditorBaseline({
      [stu.id]: {
        updatedAtMs: gradeRecordMeta[stu.id]?.updatedAtMs ?? 0,
        scores: { ...(grades[stu.id] || {}) },
      },
    });
    setModalScoresDraft(initial);
    setScoreModalError(null);
    setScoreModalActivity(null);
    setScoreModalStudent(stu);
  };

  const handleSaveStudentModalScores = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scoreModalStudent) return;

    setScoreModalError(null);
    const baselineEntry = gradeEditorBaseline[scoreModalStudent.id];
    const currentScores = baselineEntry?.scores ?? grades[scoreModalStudent.id] ?? {};
    const nextScores: Record<string, number | null> = {
      ...currentScores,
    };
    const violations: string[] = [];

    const saveNowMs = Date.now();
    activities.forEach((act) => {
      const actPolicy = getActivityPolicy(act, saveNowMs);
      if (actPolicy.isLockedForTeacher) {
        // Hard guard: never mutate locked assessments while policy lock is active
        return;
      }

      const raw = (modalScoresDraft[act.id] ?? '').trim();
      let parsed: number | null = null;
      if (raw !== '') {
        const n = Number(raw);
        if (!Number.isNaN(n)) {
          parsed = Math.min(100, Math.max(0, n));
        }
      }
      const prevVal = currentScores[act.id] ?? null;
      if (prevVal === parsed) return;

      const effectiveCap =
        actPolicy.maxAllowedScore !== null
          ? actPolicy.maxAllowedScore
          : 100;

      if (parsed !== null && parsed > effectiveCap) {
        violations.push(`"${act.title}" (maks. ${effectiveCap}, H+${actPolicy.daysLate})`);
        return;
      }

      if (parsed === null) {
        delete nextScores[act.id];
      } else {
        nextScores[act.id] = parsed;
      }
    });

    if (violations.length > 0) {
      setScoreModalError(
        `Beberapa nilai melebihi batas keterlambatan: ${violations.slice(0, 3).join(', ')}${violations.length > 3 ? ` (+${violations.length - 3} lainnya)` : ''}.`,
      );
      return;
    }

    setSavingModalScores(true);
    try {
      if (areNumberMapsEqual(currentScores, nextScores)) {
        setSaveMessage(`Tidak ada perubahan nilai untuk ${scoreModalStudent.name}.`);
        setScoreModalStudent(null);
        return;
      }
      const updates = [
        {
          studentId: scoreModalStudent.id,
          studentName: scoreModalStudent.name,
          scores: nextScores,
          baselineScores: currentScores,
          expectedUpdatedAtMs:
            baselineEntry?.updatedAtMs ?? gradeRecordMeta[scoreModalStudent.id]?.updatedAtMs ?? 0,
          exists: Boolean(grades[scoreModalStudent.id] || baselineEntry?.updatedAtMs),
        },
      ];
      const successMsg = `Nilai siswa ${scoreModalStudent.name} berhasil disimpan.`;
      const res = await saveStudentGradesWithConflictCheck(classId, subject.id, updates);
      if (res.status === 'conflict' && res.conflicts && res.conflicts.length > 0) {
        setGradeConflictState({
          title: `Konflik Nilai · ${scoreModalStudent.name}`,
          conflicts: res.conflicts,
          pendingUpdates: updates,
          successMessage: successMsg,
          source: 'student_modal',
        });
        return;
      }
      if (res.status === 'saved') {
        setSaveMessage(successMsg);
        void onReload();
      }
      setScoreModalStudent(null);
    } finally {
      setSavingModalScores(false);
    }
  };

  // Resolve currently highlighted cell in read-only table for quick action bar
  const selectedTableContext = useMemo(() => {
    if (!activeCell) return null;
    const stu = filteredStudents[activeCell.row] || null;
    if (!stu) return null;
    let act: LearningActivity | null = null;
    for (const grp of visibleTableModel.groups) {
      const start = colRanges.groupRanges[grp.id]?.start ?? 2;
      if (activeCell.col >= start && activeCell.col < start + grp.activities.length) {
        act = grp.activities[activeCell.col - start] || null;
        break;
      }
    }
    if (
      !act &&
      activeCell.col >= colRanges.midStart &&
      activeCell.col < colRanges.midStart + visibleTableModel.visibleMidActivities.length
    ) {
      act = visibleTableModel.visibleMidActivities[activeCell.col - colRanges.midStart] || null;
    }
    if (
      !act &&
      activeCell.col >= colRanges.standaloneSasStart &&
      activeCell.col <
        colRanges.standaloneSasStart + visibleTableModel.visibleStandaloneSasActivities.length
    ) {
      act =
        visibleTableModel.visibleStandaloneSasActivities[
          activeCell.col - colRanges.standaloneSasStart
        ] || null;
    }
    if (
      !act &&
      activeCell.col >= colRanges.semStart &&
      activeCell.col < colRanges.semStart + visibleTableModel.visibleSemesterActivities.length
    ) {
      act = visibleTableModel.visibleSemesterActivities[activeCell.col - colRanges.semStart] || null;
    }
    return { student: stu, activity: act };
  }, [activeCell, filteredStudents, visibleTableModel, colRanges]);

  const startSingleCellEdit = (student: Student, activity: LearningActivity) => {
    const policy = getActivityPolicy(activity, Date.now());
    if (policy.isLockedForTeacher) return;
    const currentVal = grades[student.id]?.[activity.id];
    setGradeEditorBaseline({
      [student.id]: {
        updatedAtMs: gradeRecordMeta[student.id]?.updatedAtMs ?? 0,
        scores: { ...(grades[student.id] || {}) },
      },
    });
    setSingleCellScoreDraft(typeof currentVal === 'number' ? String(currentVal) : '');
    setSingleCellError(null);
    setSingleCellEditMode(true);
  };

  const handleSaveSingleCellScore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTableContext?.activity) return;
    const { student, activity } = selectedTableContext;
    setSingleCellError(null);

    const actPolicy = getActivityPolicy(activity, Date.now());
    if (actPolicy.isLockedForTeacher) {
      setSingleCellError('Pengeditan nilai dikunci oleh kebijakan penilaian sistem SIAKAD.');
      return;
    }

    const raw = singleCellScoreDraft.trim();
    let parsed: number | null = null;
    if (raw !== '') {
      const n = Number(raw);
      if (Number.isNaN(n) || n < 0 || n > 100) {
        setSingleCellError('Masukkan nilai angka yang valid antara 0 hingga 100.');
        return;
      }
      parsed = n;
    }

    const effectiveCap =
      actPolicy.maxAllowedScore !== null ? actPolicy.maxAllowedScore : 100;
    if (parsed !== null && parsed > effectiveCap) {
      setSingleCellError(
        `Nilai melebihi batas keterlambatan H+${actPolicy.daysLate} (maksimal ${effectiveCap}).`,
      );
      return;
    }

    const baselineEntry = gradeEditorBaseline[student.id];
    const currentScores = baselineEntry?.scores ?? grades[student.id] ?? {};
    const nextScores: Record<string, number | null> = { ...currentScores };
    if (parsed === null) {
      delete nextScores[activity.id];
    } else {
      nextScores[activity.id] = parsed;
    }

    if (areNumberMapsEqual(currentScores, nextScores)) {
      setSingleCellEditMode(false);
      return;
    }

    setSavingSingleCell(true);
    try {
      const updates = [
        {
          studentId: student.id,
          studentName: student.name,
          scores: nextScores,
          baselineScores: currentScores,
          expectedUpdatedAtMs:
            baselineEntry?.updatedAtMs ?? gradeRecordMeta[student.id]?.updatedAtMs ?? 0,
          exists: Boolean(grades[student.id] || baselineEntry?.updatedAtMs),
        },
      ];
      const successMsg = `Nilai ${student.name} pada "${activity.title}" berhasil diperbarui.`;
      const res = await saveStudentGradesWithConflictCheck(classId, subject.id, updates);
      if (res.status === 'conflict' && res.conflicts && res.conflicts.length > 0) {
        setGradeConflictState({
          title: `Konflik Nilai · ${student.name}`,
          conflicts: res.conflicts,
          pendingUpdates: updates,
          successMessage: successMsg,
          source: 'single_cell',
        });
        return;
      }
      if (res.status === 'saved') {
        setSaveMessage(successMsg);
        void onReload();
      }
      setSingleCellEditMode(false);
    } finally {
      setSavingSingleCell(false);
    }
  };

  const handleUseServerGradeData = () => {
    if (!gradeConflictState) return;
    const { source } = gradeConflictState;
    setGradeConflictState(null);
    if (source === 'activity_modal') setScoreModalActivity(null);
    if (source === 'student_modal') setScoreModalStudent(null);
    if (source === 'single_cell') setSingleCellEditMode(false);
    setSaveMessage('Data nilai terbaru dari server dipertahankan.');
  };

  const handleOverwriteWithLocalGradeData = async () => {
    if (!gradeConflictState || resolvingGradeConflict) return;
    setResolvingGradeConflict(true);
    try {
      const { pendingUpdates, successMessage, source } = gradeConflictState;
      const res = await saveStudentGradesWithConflictCheck(
        classId,
        subject.id,
        pendingUpdates,
        { forceOverwrite: true },
      );
      setGradeConflictState(null);
      if (source === 'activity_modal') setScoreModalActivity(null);
      if (source === 'student_modal') setScoreModalStudent(null);
      if (source === 'single_cell') setSingleCellEditMode(false);
      if (res.status === 'saved') {
        setSaveMessage(successMessage);
        void onReload();
      }
    } finally {
      setResolvingGradeConflict(false);
    }
  };

  // Chapter Modal Handlers
  const openAddChapterForm = () => {
    setEditingChapter(null);
    setChapterTitle(`Bab ${chapters.length + 1}: `);
    setChapterObjective('');
    setChapterSaveError(null);
    setChapterModalOpen(true);
  };

  const openAddChapter = () => {
    if (chapters.length > 0) {
      const prevChapter = chapters[chapters.length - 1];
      const prevActs = chapterActivitiesMap[prevChapter.id] || [];
      const hasSlm = prevActs.some((act) => isSumatifLingkupMateriActivity(act));
      if (!hasSlm) {
        const lastActivity = prevActs.length > 0 ? prevActs[prevActs.length - 1] : null;
        setChapterSlmWarning({ prevChapter, lastActivity });
        return;
      }
    }
    setPendingPromoteActivity(null);
    openAddChapterForm();
  };

  const handleProceedCreateChapterWithWarning = () => {
    if (chapterSlmWarning?.lastActivity) {
      setPendingPromoteActivity({
        chapter: chapterSlmWarning.prevChapter,
        activity: chapterSlmWarning.lastActivity,
      });
    } else {
      setPendingPromoteActivity(null);
    }
    openAddChapterForm();
  };

  const openEditChapter = (ch: Chapter) => {
    setPendingPromoteActivity(null);
    setEditingChapter(ch);
    setChapterTitle(formatBabText(ch.title));
    setChapterObjective(ch.learningObjective || '');
    setChapterSaveError(null);
    setChapterModalOpen(true);
  };

  const handleSaveChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = chapterTitle.trim();
    if (!trimmedTitle || /:\s*$/.test(trimmedTitle)) {
      setChapterSaveError('Nama Bab wajib diisi dengan lengkap.');
      return;
    }
    const parsedObjectives = parseLearningObjectives(chapterObjective);
    if (parsedObjectives.length === 0) {
      setChapterSaveError('Minimal 1 Tujuan Pembelajaran (TP) wajib dimasukkan.');
      return;
    }
    setChapterSaveError(null);
    setSavingChapter(true);
    try {
      const maxChapterOrderIndex = chapters.reduce(
        (max, ch) => Math.max(max, Number(ch.orderIndex) || 0),
        0,
      );
      await saveChapter(classId, subject.id, {
        id: editingChapter?.id,
        title: formatBabText(chapterTitle),
        learningObjective: chapterObjective.trim(),
        orderIndex: editingChapter ? editingChapter.orderIndex : maxChapterOrderIndex + 1,
      });
      if (!editingChapter && pendingPromoteActivity) {
        const { chapter: prevCh, activity: prevAct } = pendingPromoteActivity;
        await updateActivityAssessmentCategory(
          classId,
          subject.id,
          prevAct.id,
          'sumatif',
          'lingkup_materi',
          prevAct.title,
        );
        setSaveMessage(
          `Bab baru ditambahkan & "${prevAct.title}" pada ${formatBabText(prevCh.title)} otomatis ditetapkan sebagai Sumatif Lingkup Materi.`,
        );
        setPendingPromoteActivity(null);
      }
      setChapterModalOpen(false);
      setChapterSlmWarning(null);
      await onReload();
    } finally {
      setSavingChapter(false);
    }
  };

  const handleDeleteChapter = (ch: Chapter) => {
    const targetClassId = classId;
    const targetSubjectId = subject.id;
    const actCount = chapterActivitiesMap[ch.id]?.length || 0;
    requestDelete({
      key: `chapter:${targetClassId}:${targetSubjectId}:${ch.id}`,
      title: 'Menghapus Bab Pembelajaran',
      targetLabel: formatBabText(ch.title),
      description: `Mata Pelajaran ${subject.name} · ${actCount} aktivitas penilaian di dalam Bab ini ikut terhapus.`,
      onConfirm: async () => {
        await deleteChapter(targetClassId, targetSubjectId, ch.id);
        await onReload();
      },
    });
  };

  // Activity Modal Handlers
  const openAddActivity = (
    category: ActivityCategory,
    defaultChapterId?: string,
  ) => {
    if (category === 'mid_semester' && midActivities.length >= 1) {
      return;
    }
    if (category === 'semester' && semesterActivities.length >= 1) {
      return;
    }
    const noChaptersYet = category === 'chapter_activity' && chapters.length === 0;
    const targetChapterId = defaultChapterId || latestChapterId;
    const targetChapter = chapters.find((c) => c.id === targetChapterId) || null;
    const targetObjs = targetChapter
      ? parseLearningObjectives(targetChapter.learningObjective)
      : [];
    setEditingActivity(null);
    setActCategory(category);
    setActChapterId(noChaptersYet ? '' : targetChapterId);
    setActAssessmentCategory(
      category === 'mid_semester' || category === 'semester' || noChaptersYet
        ? 'sumatif'
        : 'formatif',
    );
    setActSumatifScope(
      category === 'semester' || noChaptersYet ? 'akhir_semester' : 'lingkup_materi',
    );
    setActObjectiveIndex(
      category === 'chapter_activity' && !noChaptersYet && targetObjs.length > 0 ? 0 : null,
    );
    setActTitle(
      category === 'mid_semester'
        ? 'Mid Semester'
        : category === 'semester'
          ? 'Semester'
          : noChaptersYet
            ? `Sumatif Akhir Semester ${standaloneSumatifAsActivities.length + 1}`
            : computeNextAssessmentTitle(targetChapterId),
    );
    setActDate(getTodayIsoDate());
    setActType(
      category === 'mid_semester'
        ? 'Mid Semester'
        : category === 'semester'
          ? 'Semester'
          : noChaptersYet
            ? SUMATIF_CHAPTER_ACTIVITY_TYPES[0]
            : CHAPTER_ACTIVITY_TYPES[0],
    );
    setActCustomType('');
    setActDocText('');
    setActPhotoDataUrl('');
    actExistingPhotoRevokeRef.current?.();
    actExistingPhotoRevokeRef.current = null;
    setActExistingPhotoUrl('');
    setActPhotoResult(null);
    setActPhotoRemoved(false);
    setActPhotoError(null);
    setActDocFileDraft(null);
    setActExistingDocMeta(null);
    setActDocFileRemoved(false);
    setActDocFileError(null);
    setActLinkInput('');
    setActLinkPreview(null);
    setActLinkRemoved(false);
    setActLinkError(null);
    setFetchingLinkPreview(false);
    setActSaveError(null);
    setActivityModalOpen(true);
  };

  const openEditActivity = async (act: LearningActivity) => {
    const parentChapter = act.chapterId
      ? chapters.find((c) => c.id === act.chapterId) || null
      : null;
    const chObjs = parentChapter
      ? parseLearningObjectives(parentChapter.learningObjective)
      : [];
    const resolvedObj = resolveActivityObjective(act, parentChapter);
    let initialObjIdx: number | null = null;
    if (act.category === 'chapter_activity' && chObjs.length > 0) {
      if (chObjs.length === 1) {
        initialObjIdx = 0;
      } else if (
        resolvedObj &&
        resolvedObj.index >= 0 &&
        resolvedObj.index < chObjs.length
      ) {
        initialObjIdx = resolvedObj.index;
      } else {
        initialObjIdx = 0;
      }
    }

    setEditingActivity(act);
    setActCategory(act.category);
    setActChapterId(act.chapterId);
    const initialAssessCat: AssessmentCategory =
      act.assessmentCategory ||
      (isMidSemesterActivity(act) ||
      isSemesterExamActivity(act) ||
      act.activityType === 'Ulangan Harian'
        ? 'sumatif'
        : 'formatif');
    setActAssessmentCategory(initialAssessCat);
    setActSumatifScope(
      resolveSumatifScope(act) ||
        (isSemesterExamActivity(act) ? 'akhir_semester' : 'lingkup_materi'),
    );
    setActObjectiveIndex(initialObjIdx);
    setActTitle(act.title);
    setActDate(act.date);
    setActType(act.activityType);
    setActCustomType(act.customTypeLabel || '');
    setActDocText(act.docText || '');
    setActPhotoDataUrl('');
    actExistingPhotoRevokeRef.current?.();
    actExistingPhotoRevokeRef.current = null;
    setActExistingPhotoUrl('');
    setActPhotoResult(null);
    setActPhotoRemoved(false);
    setActPhotoError(null);
    setActDocFileDraft(null);
    setActExistingDocMeta(null);
    setActDocFileRemoved(false);
    setActDocFileError(null);
    setActLinkInput('');
    setActLinkPreview(null);
    setActLinkRemoved(false);
    setActLinkError(null);
    setFetchingLinkPreview(false);
    setActSaveError(null);
    setActivityModalOpen(true);
    if (act.hasPhoto || act.hasDocFile || act.hasLink) {
      const docData = await getActivityDocumentation(classId, subject.id, act.id);
      if (docData?.docText) {
        setActDocText(docData.docText);
      }
      if (docData && (docData.docPhotoCloudinaryPublicId || docData.docPhotoDataUrl)) {
        try {
          const loaded = await loadActivityPhotoDisplayUrl(classId, subject.id, act.id, docData);
          if (loaded) {
            actExistingPhotoRevokeRef.current = loaded.revoke;
            setActExistingPhotoUrl(loaded.url);
          }
        } catch {
          // Non-fatal if private photo temporarily unavailable
        }
      }
      if (hasAttachedDocument(docData) && docData) {
        setActExistingDocMeta({
          fileName: docData.docFileName || 'dokumen',
          mimeType: docData.docFileMimeType || 'application/octet-stream',
          originalSize: docData.docFileOriginalSize || 0,
          storedSize: docData.docFileStoredSize || 0,
          encoding: docData.docFileEncoding || 'none',
          chunkCount: docData.docFileChunkCount || 0,
          storageProvider: docData.docFileStorageProvider,
        });
        if (docData.docFileStorageProvider === 'cloudinary' && docData.docFileCloudinaryPublicId) {
          prefetchPrivateActivityAsset({
            classId,
            subjectId: subject.id,
            activityId: act.id,
            kind: 'document',
            publicId: docData.docFileCloudinaryPublicId,
            version: docData.docFileCloudinaryVersion,
          });
        }
      }
      if (docData?.docLinkUrl && isSafeHttpUrl(docData.docLinkUrl)) {
        setActLinkInput(docData.docLinkUrl);
        setActLinkPreview({
          url: docData.docLinkUrl,
          title: docData.docLinkTitle || '',
          description: docData.docLinkDescription || '',
          image: docData.docLinkImage || '',
          siteName: docData.docLinkSiteName || '',
        });
      }
    }
  };

  const handleLoadLinkPreview = async (rawOverride?: string): Promise<ActivityLinkPreview | null> => {
    const raw = (rawOverride ?? actLinkInput).trim();
    setActLinkError(null);
    if (!raw) {
      setActLinkPreview(null);
      if (editingActivity?.hasLink) {
        setActLinkRemoved(true);
      }
      return null;
    }

    const normalized = normalizeHttpUrl(raw);
    if (!normalized) {
      setActLinkError('URL tidak valid. Masukkan alamat web lengkap (contoh: https://contoh.com/materi).');
      return null;
    }

    if (actLinkPreview && actLinkPreview.url === normalized && !actLinkRemoved) {
      return actLinkPreview;
    }

    setFetchingLinkPreview(true);
    try {
      const preview = await fetchLinkPreview(normalized);
      setActLinkInput(preview.url);
      setActLinkPreview(preview);
      setActLinkRemoved(false);
      return preview;
    } catch (err) {
      setActLinkError(
        err instanceof Error ? err.message : 'Gagal memuat pratinjau tautan web.',
      );
      return null;
    } finally {
      setFetchingLinkPreview(false);
    }
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setActPhotoError(null);
    setCompressingPhoto(true);
    try {
      const result = await compressActivityPhoto(file);
      setActPhotoDataUrl(result.dataUrl);
      setActPhotoResult(result);
      setActPhotoRemoved(false);
    } catch (err) {
      setActPhotoError(
        err instanceof Error ? err.message : 'Gagal mengompres file foto.',
      );
    } finally {
      setCompressingPhoto(false);
    }
  };

  const handleDocFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setActDocFileError(null);
    setPreparingDocFile(true);
    try {
      const prepared = await prepareActivityDocument(file);
      setActDocFileDraft(prepared);
      setActDocFileRemoved(false);
    } catch (err) {
      setActDocFileError(
        err instanceof Error ? err.message : 'Gagal memproses file dokumen.',
      );
    } finally {
      setPreparingDocFile(false);
    }
  };

  const handleOpenImagePreview = (
    imageUrl: string,
    title: string,
    opts?: {
      originalSize?: number;
      storedSize?: number;
      storageProvider?: 'cloudinary' | 'firestore';
      subtitle?: string;
    },
  ) => {
    if (!imageUrl) return;
    setDocPreviewPayload({
      kind: 'image',
      fileName: title || 'Foto Dokumentasi',
      mimeType: 'image/webp',
      imageUrl,
      originalSize: opts?.originalSize,
      storedSize: opts?.storedSize,
      storageProvider: opts?.storageProvider,
      subtitle: opts?.subtitle,
    });
  };

  const handleOpenDraftDocPreview = async (draft: PreparedDocumentResult) => {
    setOpeningDocPreview(true);
    setActDocFileError(null);
    try {
      const blob = await decodeActivityDocumentChunks(
        draft.chunks,
        draft.encoding,
        draft.mimeType,
      );
      setDocPreviewPayload({
        kind: 'document',
        fileName: draft.fileName,
        mimeType: draft.mimeType,
        blob,
        originalSize: draft.originalBytes,
        storedSize: draft.storedBytes,
        decompressedFromGzip: draft.encoding === 'gzip',
        subtitle: 'Draf siap simpan',
      });
    } catch (err) {
      setActDocFileError(
        err instanceof Error ? err.message : 'Gagal membuka pratinjau file dokumen.',
      );
    } finally {
      setOpeningDocPreview(false);
    }
  };

  const handleOpenEditingExistingDocPreview = async () => {
    if (!editingActivity) return;
    setOpeningDocPreview(true);
    setActDocFileError(null);
    try {
      const docData = await getActivityDocumentation(classId, subject.id, editingActivity.id);
      if (!docData) {
        throw new Error('Data dokumen tidak ditemukan.');
      }
      const { blob, fileName, decompressedFromGzip, storageProvider } =
        await downloadActivityDocumentBlob(classId, subject.id, editingActivity.id, docData, 'inline');
      setDocPreviewPayload({
        kind: 'document',
        fileName,
        mimeType: docData.docFileMimeType || blob.type || 'application/octet-stream',
        blob,
        originalSize: docData.docFileOriginalSize,
        storedSize: docData.docFileStoredSize,
        decompressedFromGzip,
        storageProvider,
      });
    } catch (err) {
      setActDocFileError(
        err instanceof Error ? err.message : 'Gagal membuka pratinjau file dokumen.',
      );
    } finally {
      setOpeningDocPreview(false);
    }
  };

  const handleOpenAttachedDocPreview = async (
    act: LearningActivity,
    docData: ActivityDocumentation,
  ) => {
    setOpeningDocPreview(true);
    setDocActionError(null);
    try {
      const { blob, fileName, decompressedFromGzip, storageProvider } =
        await downloadActivityDocumentBlob(classId, subject.id, act.id, docData, 'inline');
      setDocPreviewPayload({
        kind: 'document',
        fileName,
        mimeType: docData.docFileMimeType || blob.type || 'application/octet-stream',
        blob,
        originalSize: docData.docFileOriginalSize,
        storedSize: docData.docFileStoredSize,
        decompressedFromGzip,
        storageProvider,
      });
    } catch (err) {
      setDocActionError(
        err instanceof Error ? err.message : 'Gagal membuka pratinjau file dokumen.',
      );
    } finally {
      setOpeningDocPreview(false);
    }
  };

  const handleDownloadAttachedDoc = async (
    act: LearningActivity,
    docData: ActivityDocumentation,
  ) => {
    setDownloadingDoc(true);
    setDocActionError(null);
    try {
      const { blob, fileName } = await downloadActivityDocumentBlob(
        classId,
        subject.id,
        act.id,
        docData,
        'attachment',
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setDocActionError(
        err instanceof Error ? err.message : 'Gagal mengunduh file dokumen.',
      );
    } finally {
      setDownloadingDoc(false);
    }
  };

  const handleSaveActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actTitle.trim()) return;
    const isStandaloneSas =
      actCategory === 'chapter_activity' &&
      actAssessmentCategory === 'sumatif' &&
      actSumatifScope === 'akhir_semester';
    if (actCategory === 'chapter_activity' && !isStandaloneSas && !actChapterId) {
      setActSaveError('Pilih Bab terlebih dahulu untuk asesmen yang terikat pada Bab.');
      return;
    }

    if (!editingActivity) {
      if (actCategory === 'mid_semester' && midActivities.length >= 1) {
        setActSaveError(
          'Mid Semester (UTS) hanya dapat ditambahkan 1 kali dalam 1 semester.',
        );
        return;
      }
      if (actCategory === 'semester' && semesterActivities.length >= 1) {
        setActSaveError(
          'Semester (UAS) hanya dapat ditambahkan 1 kali dalam 1 semester.',
        );
        return;
      }
    }

    setSavingActivity(true);
    setActSaveError(null);
    try {
      const dayName = getIndonesianDayName(actDate);
      const finalType: ActivityType =
        actCategory === 'mid_semester'
          ? 'Mid Semester'
          : actCategory === 'semester'
            ? 'Semester'
            : actType;

      const hasPhotoNow = actPhotoRemoved
        ? false
        : Boolean(actPhotoDataUrl || actExistingPhotoUrl) || Boolean(editingActivity?.hasPhoto);
      const hasDocFileNow = actDocFileRemoved
        ? false
        : Boolean(actDocFileDraft) || Boolean(actExistingDocMeta) || Boolean(editingActivity?.hasDocFile);

      // Resolve web link attachment (auto-fetch preview if user typed URL and saved directly)
      let resolvedLinkPreview: ActivityLinkPreview | null = actLinkRemoved ? null : actLinkPreview;
      const trimmedLinkInput = actLinkInput.trim();
      let shouldRemoveLink = actLinkRemoved;
      if (!actLinkRemoved && trimmedLinkInput) {
        const normalizedUrl = normalizeHttpUrl(trimmedLinkInput);
        if (!normalizedUrl) {
          setActLinkError('URL tautan tidak valid. Pastikan diawali http:// atau https://.');
          setSavingActivity(false);
          return;
        }
        if (!resolvedLinkPreview || resolvedLinkPreview.url !== normalizedUrl) {
          try {
            resolvedLinkPreview = await fetchLinkPreview(normalizedUrl);
          } catch (linkErr) {
            if (linkErr instanceof Error && /tidak diizinkan|kredensial|Port khusus|lokal|internal/i.test(linkErr.message)) {
              setActLinkError(linkErr.message);
              setSavingActivity(false);
              return;
            }
            resolvedLinkPreview = buildFallbackLinkPreview(normalizedUrl);
          }
        }
      } else if (!trimmedLinkInput && editingActivity?.hasLink) {
        shouldRemoveLink = true;
        resolvedLinkPreview = null;
      }

      const hasLinkNow = shouldRemoveLink ? false : Boolean(resolvedLinkPreview?.url);

      let resolvedProviders: {
        photoProvider?: StorageProviderKind;
        docProvider?: StorageProviderKind;
      } = {};

      let finalObjectiveIndex: number | null = null;
      let finalObjectiveText: string | undefined = undefined;
      if (
        actCategory === 'chapter_activity' &&
        !isStandaloneSas &&
        selectedModalChapterObjectives.length > 0
      ) {
        if (selectedModalChapterObjectives.length === 1) {
          finalObjectiveIndex = 0;
          finalObjectiveText = selectedModalChapterObjectives[0];
        } else {
          const safeIdx =
            actObjectiveIndex !== null &&
            actObjectiveIndex >= 0 &&
            actObjectiveIndex < selectedModalChapterObjectives.length
              ? actObjectiveIndex
              : 0;
          finalObjectiveIndex = safeIdx;
          finalObjectiveText = selectedModalChapterObjectives[safeIdx];
        }
      }

      await saveActivity(classId, subject.id, {
        id: editingActivity?.id,
        chapterId: actCategory === 'chapter_activity' && !isStandaloneSas ? actChapterId : '',
        category: actCategory,
        assessmentCategory: actAssessmentCategory,
        sumatifScope: actAssessmentCategory === 'sumatif' ? actSumatifScope : null,
        objectiveIndex: finalObjectiveIndex,
        objectiveText: finalObjectiveText,
        title: actTitle,
        date: actDate,
        dayName,
        activityType: finalType,
        customTypeLabel: finalType === 'Lain-lain' ? actCustomType : '',
        docText: actDocText,
        docPhotoDataUrl: actPhotoRemoved
          ? ''
          : actPhotoResult
            ? actPhotoDataUrl
            : undefined,
        docPhotoFileName: actPhotoResult?.fileName,
        docPhotoMimeType: actPhotoResult?.outputMimeType,
        docPhotoOriginalSize: actPhotoResult?.originalBytes,
        docPhotoCompressedSize: actPhotoResult?.compressedBytes,
        removePhoto: actPhotoRemoved,
        hasPhoto: hasPhotoNow,
        hasDocFile: hasDocFileNow,
        docFile: actDocFileDraft
          ? {
              fileName: actDocFileDraft.fileName,
              mimeType: actDocFileDraft.mimeType,
              originalBytes: actDocFileDraft.originalBytes,
              storedBytes: actDocFileDraft.storedBytes,
              encoding: actDocFileDraft.encoding,
              chunks: actDocFileDraft.chunks,
            }
          : undefined,
        removeDocFile: actDocFileRemoved,
        hasLink: hasLinkNow,
        docLinkUrl: resolvedLinkPreview?.url,
        docLinkTitle: resolvedLinkPreview?.title,
        docLinkDescription: resolvedLinkPreview?.description,
        docLinkImage: resolvedLinkPreview?.image,
        docLinkSiteName: resolvedLinkPreview?.siteName,
        removeLink: shouldRemoveLink,
        orderIndex: editingActivity
          ? editingActivity.orderIndex
          : activities.reduce((max, act) => Math.max(max, Number(act.orderIndex) || 0), 0) + 1,
        onStorageResolved: (info) => {
          resolvedProviders = info;
        },
      });

      // Record compression savings into cumulative telemetry once persisted
      if (actPhotoResult && !actPhotoRemoved) {
        trackFileCompression({
          fileKind: 'image',
          fileName: actPhotoResult.fileName,
          mimeType: actPhotoResult.outputMimeType,
          method: actPhotoResult.method,
          originalBytes: actPhotoResult.originalBytes,
          compressedBytes: actPhotoResult.compressedBytes,
          dimensions: `${actPhotoResult.width}x${actPhotoResult.height}`,
          storageProvider: resolvedProviders.photoProvider,
        });
      }
      if (actDocFileDraft && !actDocFileRemoved) {
        trackFileCompression({
          fileKind: 'document',
          fileName: actDocFileDraft.fileName,
          mimeType: actDocFileDraft.mimeType,
          method: actDocFileDraft.method,
          originalBytes: actDocFileDraft.originalBytes,
          compressedBytes: actDocFileDraft.storedBytes,
          storageProvider: resolvedProviders.docProvider,
        });
      }

      const editedActivityId = editingActivity?.id || null;
      actExistingPhotoRevokeRef.current?.();
      actExistingPhotoRevokeRef.current = null;
      setActExistingPhotoUrl('');
      setActivityModalOpen(false);
      await onReload();
      if (editedActivityId && detailModalActivity?.id === editedActivityId) {
        setDetailDoc(null);
        detailPhotoRevokeRef.current?.();
        detailPhotoRevokeRef.current = null;
        setDetailPhotoUrl('');
        setDocActionError(null);
        if (hasPhotoNow || hasDocFileNow || hasLinkNow || actDocText.trim()) {
          setLoadingDetailDoc(true);
          try {
            const refreshedDoc = await getActivityDocumentation(
              classId,
              subject.id,
              editedActivityId,
            );
            setDetailDoc(refreshedDoc);
            if (
              refreshedDoc &&
              (refreshedDoc.docPhotoCloudinaryPublicId || refreshedDoc.docPhotoDataUrl)
            ) {
              const loaded = await loadActivityPhotoDisplayUrl(
                classId,
                subject.id,
                editedActivityId,
                refreshedDoc,
              );
              if (loaded) {
                detailPhotoRevokeRef.current = loaded.revoke;
                setDetailPhotoUrl(loaded.url);
              }
            }
          } catch {
            // Non-fatal if preview photo refresh fails
          } finally {
            setLoadingDetailDoc(false);
          }
        } else {
          setLoadingDetailDoc(false);
        }
      }
    } catch (err) {
      setActSaveError(
        err instanceof Error ? err.message : 'Gagal menyimpan kolom penilaian dan lampiran.',
      );
    } finally {
      setSavingActivity(false);
    }
  };

  const handleDeleteActivity = (act: LearningActivity) => {
    const targetClassId = classId;
    const targetSubjectId = subject.id;
    const typeLabel =
      act.activityType === 'Lain-lain' && act.customTypeLabel
        ? act.customTypeLabel
        : act.activityType;
    requestDelete({
      key: `activity:${targetClassId}:${targetSubjectId}:${act.id}`,
      title: 'Menghapus Kolom Penilaian',
      targetLabel: act.title,
      description: `${typeLabel} · ${act.dayName}, ${formatShortDateId(act.date)} (${subject.name}).`,
      onConfirm: async () => {
        await deleteActivity(targetClassId, targetSubjectId, act.id);
        setDetailModalActivity((prev) => (prev?.id === act.id ? null : prev));
        setDocModalActivity((prev) => (prev?.id === act.id ? null : prev));
        await onReload();
      },
    });
  };

  const handleRemoveActivityAttachment = (
    act: LearningActivity,
    target: 'photo' | 'document' | 'link' | 'both' | 'all',
    fileLabel?: string,
  ) => {
    const title =
      target === 'photo'
        ? 'Menghapus Foto Dokumentasi'
        : target === 'document'
          ? 'Menghapus File Dokumen'
          : target === 'link'
            ? 'Menghapus Lampiran Tautan'
            : 'Menghapus Semua Lampiran Dokumentasi';
    const targetLabel =
      (target === 'document' || target === 'link') && fileLabel
        ? fileLabel
        : `${act.title} (${
            target === 'photo'
              ? 'Foto Dokumentasi'
              : target === 'document'
                ? 'File Dokumen'
                : target === 'link'
                  ? 'Tautan Web'
                  : 'Semua Lampiran'
          })`;
    const description =
      target === 'photo'
        ? 'Foto dokumentasi akan dihapus permanen tanpa menghapus aktivitas pembelajaran, catatan, maupun nilai siswa.'
        : target === 'document'
          ? 'File dokumen lampiran akan dihapus permanen tanpa menghapus aktivitas pembelajaran, catatan, maupun nilai siswa.'
          : target === 'link'
            ? 'Tautan halaman web akan dihapus dari aktivitas pembelajaran ini tanpa menghapus catatan maupun nilai siswa.'
            : 'Semua lampiran dokumentasi akan dihapus permanen tanpa menghapus aktivitas pembelajaran, catatan, maupun nilai siswa.';

    requestDelete({
      key: `attachment:${classId}:${subject.id}:${act.id}:${target}`,
      title,
      targetLabel,
      description,
      onConfirm: async () => {
        setRemovingAttachment(true);
        setDocActionError(null);
        try {
          const result = await removeActivityAttachment(classId, subject.id, act, target);
          const clearPhoto = target === 'photo' || target === 'both' || target === 'all';

          if (docModalActivity?.id === act.id) {
            if (clearPhoto) {
              docPhotoRevokeRef.current?.();
              docPhotoRevokeRef.current = null;
              setDocPhotoUrl('');
            }
            setDocDetails(result.updatedDoc);
            setDocModalActivity((prev) =>
              prev
                ? {
                    ...prev,
                    hasPhoto: result.hasPhoto,
                    hasDocFile: result.hasDocFile,
                    hasLink: result.hasLink,
                  }
                : prev,
            );
          }

          if (detailModalActivity?.id === act.id) {
            if (clearPhoto) {
              detailPhotoRevokeRef.current?.();
              detailPhotoRevokeRef.current = null;
              setDetailPhotoUrl('');
            }
            setDetailDoc(result.updatedDoc);
            setDetailModalActivity((prev) =>
              prev
                ? {
                    ...prev,
                    hasPhoto: result.hasPhoto,
                    hasDocFile: result.hasDocFile,
                    hasLink: result.hasLink,
                  }
                : prev,
            );
          }

          await onReload();
        } catch (err) {
          setDocActionError(
            err instanceof Error ? err.message : 'Gagal menghapus lampiran dokumentasi.',
          );
          throw err;
        } finally {
          setRemovingAttachment(false);
        }
      },
    });
  };

  const openDocViewer = async (act: LearningActivity) => {
    setDocModalActivity(act);
    setDocDetails(null);
    docPhotoRevokeRef.current?.();
    docPhotoRevokeRef.current = null;
    setDocPhotoUrl('');
    setDocActionError(null);
    setLoadingDoc(true);
    try {
      const data = await getActivityDocumentation(classId, subject.id, act.id);
      setDocDetails(data);
      if (data?.docFileStorageProvider === 'cloudinary' && data.docFileCloudinaryPublicId) {
        prefetchPrivateActivityAsset({
          classId,
          subjectId: subject.id,
          activityId: act.id,
          kind: 'document',
          publicId: data.docFileCloudinaryPublicId,
          version: data.docFileCloudinaryVersion,
        });
      }
      if (data && (data.docPhotoCloudinaryPublicId || data.docPhotoDataUrl)) {
        try {
          const loaded = await loadActivityPhotoDisplayUrl(classId, subject.id, act.id, data);
          if (loaded) {
            docPhotoRevokeRef.current = loaded.revoke;
            setDocPhotoUrl(loaded.url);
          }
        } catch (err) {
          setDocActionError(
            err instanceof Error ? err.message : 'Gagal memuat foto dokumentasi privat.',
          );
        }
      }
    } finally {
      setLoadingDoc(false);
    }
  };

  const openDetailModal = async (act: LearningActivity) => {
    setDetailModalActivity(act);
    setDetailDoc(null);
    detailPhotoRevokeRef.current?.();
    detailPhotoRevokeRef.current = null;
    setDetailPhotoUrl('');
    setDocActionError(null);
    if (act.hasPhoto || act.hasDocFile || act.hasLink || act.docText) {
      setLoadingDetailDoc(true);
      try {
        const data = await getActivityDocumentation(classId, subject.id, act.id);
        setDetailDoc(data);
        if (data?.docFileStorageProvider === 'cloudinary' && data.docFileCloudinaryPublicId) {
          prefetchPrivateActivityAsset({
            classId,
            subjectId: subject.id,
            activityId: act.id,
            kind: 'document',
            publicId: data.docFileCloudinaryPublicId,
            version: data.docFileCloudinaryVersion,
          });
        }
        if (data && (data.docPhotoCloudinaryPublicId || data.docPhotoDataUrl)) {
          try {
            const loaded = await loadActivityPhotoDisplayUrl(classId, subject.id, act.id, data);
            if (loaded) {
              detailPhotoRevokeRef.current = loaded.revoke;
              setDetailPhotoUrl(loaded.url);
            }
          } catch (err) {
            setDocActionError(
              err instanceof Error ? err.message : 'Gagal memuat foto dokumentasi privat.',
            );
          }
        }
      } finally {
        setLoadingDetailDoc(false);
      }
    } else {
      setLoadingDetailDoc(false);
    }
  };

  const renderSpecialGradeBadge = (
    meta: StudentGradeSpecialEntry | null | undefined,
    variant: 'table' | 'full' = 'table',
  ) => {
    if (!meta) return null;
    const origText =
      meta.originalScore === null || meta.originalScore === undefined
        ? 'Kosong'
        : String(meta.originalScore);
    const dateIso = meta.updatedAtIso ? meta.updatedAtIso.slice(0, 10) : '';
    const dateSuffix = dateIso ? ` · ${formatShortDateId(dateIso)}` : '';

    if (meta.kind === 'susulan') {
      return (
        <span
          title={`Nilai diperbarui melalui Asesmen Susulan (Nilai awal: ${origText}${dateSuffix})`}
          className={`inline-flex items-center justify-center rounded font-semibold leading-none whitespace-nowrap border bg-sky-50 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border-sky-200/90 dark:border-sky-800/80 ${
            variant === 'table' ? 'px-1.5 py-[2px] text-[9px]' : 'px-2 py-0.5 text-[10.5px]'
          }`}
        >
          {variant === 'table' ? 'Susulan' : 'Asesmen Susulan'}
        </span>
      );
    }
    if (meta.kind === 'remedial_mid') {
      return (
        <span
          title={`Nilai diperbarui melalui Remedial UTS — nilai tetap 75 (Nilai awal: ${origText}${dateSuffix})`}
          className={`inline-flex items-center justify-center rounded font-semibold leading-none whitespace-nowrap border bg-violet-50 dark:bg-violet-950/70 text-violet-800 dark:text-violet-300 border-violet-200/90 dark:border-violet-800/80 ${
            variant === 'table' ? 'px-1.5 py-[2px] text-[9px]' : 'px-2 py-0.5 text-[10.5px]'
          }`}
        >
          {variant === 'table' ? 'Rem. UTS' : 'Remedial UTS'}
        </span>
      );
    }
    return (
      <span
        title={`Nilai diperbarui melalui Remedial UAS — nilai tetap 75 (Nilai awal: ${origText}${dateSuffix})`}
        className={`inline-flex items-center justify-center rounded font-semibold leading-none whitespace-nowrap border bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-200/90 dark:border-amber-800/80 ${
          variant === 'table' ? 'px-1.5 py-[2px] text-[9px]' : 'px-2 py-0.5 text-[10.5px]'
        }`}
      >
        {variant === 'table' ? 'Rem. UAS' : 'Remedial UAS'}
      </span>
    );
  };

  const renderKetuntasan = (avg: number | null) => {
    const status = getCompletionStatus(avg, kkm);
    if (status === 'Belum Dinilai') {
      return <span className="text-xs text-slate-400">-</span>;
    }
    if (status === 'Tuntas') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Tuntas
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        Tidak Tuntas
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Header & Actions Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3.5">
          <div className="min-w-0">
            <h2 className="text-xl font-bold font-display tracking-tight text-slate-900 dark:text-slate-100">
              Penilaian Pembelajaran · {subject.name}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>
                Ketuntasan otomatis KKM {kkm} (≥ {kkm} Tuntas, &lt; {kkm} Tidak Tuntas)
              </span>
              {isRefreshing && <InlineLoadingIndicator label="Menyegarkan..." />}
            </p>
          </div>

          {(canManageExamSchedule ||
            effectiveCanManageGradingPolicy ||
            effectiveCanManageGradingLockOverrides ||
            onOpenShareModal) && (
            <div className="w-full xl:w-auto flex flex-wrap items-center gap-2 shrink-0">
              {canManageExamSchedule && (
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('special');
                    setExamScheduleModalOpen(true);
                  }}
                  className="flex-auto xl:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                  title="Atur Jadwal Paket Asesmen Susulan & Remedial UTS/UAS"
                >
                  <Settings2 className="w-3.5 h-3.5 shrink-0" />
                  Jadwal Ujian &amp; Remedial
                </button>
              )}

              {effectiveCanManageGradingPolicy && (
                <button
                  type="button"
                  onClick={() => setPolicyModalOpen(true)}
                  className={`flex-auto xl:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                    policyModalOpen
                      ? 'bg-teal-700 border-teal-700 text-white hover:bg-teal-800'
                      : 'bg-white dark:bg-slate-900 border-indigo-300 dark:border-indigo-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-indigo-800 dark:text-indigo-300'
                  }`}
                  title="Dasbor Kebijakan Penilaian Khusus Admin (Batas Keterlambatan, Kunci Asesmen, Susulan & Remedial)"
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Dasbor Kebijakan Nilai</span>
                  <span
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      policyModalOpen
                        ? 'bg-white/20 text-white'
                        : gradingPolicy.lockEnabled
                          ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {gradingPolicy.lockEnabled ? (
                      <>
                        <Lock className="w-2.5 h-2.5" />
                        Kunci Aktif
                      </>
                    ) : (
                      <>
                        <Unlock className="w-2.5 h-2.5" />
                        Kunci Nonaktif
                      </>
                    )}
                  </span>
                </button>
              )}

              {effectiveCanManageGradingLockOverrides && (
                <button
                  type="button"
                  onClick={() => setUnlockModalOpen(true)}
                  className={`flex-auto xl:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                    unlockModalOpen
                      ? 'bg-emerald-700 border-emerald-700 text-white hover:bg-emerald-800'
                      : 'bg-white dark:bg-slate-900 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                  }`}
                  title="Beri izin sementara bagi guru untuk menginput/mengedit nilai asesmen yang terkunci batas waktu"
                >
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>Buka Kunci Nilai</span>
                </button>
              )}

              {onOpenShareModal && (
                <button
                  type="button"
                  onClick={onOpenShareModal}
                  className="flex-auto xl:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-teal-800 dark:text-teal-300 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                  title="Bagikan Shortlink Laporan Siswa"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                  Bagikan
                </button>
              )}
            </div>
          )}
        </div>

        {/* Core Assessment Creation Bar (Always balanced 2x2 on mobile, 4-col full width on sm+) */}
        <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            onClick={openAddChapter}
            className="min-h-[40px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
            Tambah Bab
          </button>

          <button
            type="button"
            onClick={() => openAddActivity('chapter_activity')}
            className="min-h-[40px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            Tambah Aktivitas
          </button>

          <button
            type="button"
            onClick={() => openAddActivity('mid_semester')}
            disabled={midActivities.length >= 1}
            title={
              midActivities.length >= 1
                ? 'Mid Semester (UTS) sudah ditambahkan — hanya diperbolehkan 1 kali dalam 1 semester'
                : 'Tambah kolom nilai Mid Semester (UTS)'
            }
            className="min-h-[40px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-55 disabled:hover:bg-white dark:disabled:hover:bg-slate-900 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            {midActivities.length >= 1 ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                Mid Semester
              </>
            ) : (
              '+ Mid Semester'
            )}
          </button>

          <button
            type="button"
            onClick={() => openAddActivity('semester')}
            disabled={semesterActivities.length >= 1}
            title={
              semesterActivities.length >= 1
                ? 'Semester (UAS) sudah ditambahkan — hanya diperbolehkan 1 kali dalam 1 semester'
                : 'Tambah kolom nilai Semester (UAS)'
            }
            className="min-h-[40px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-55 disabled:hover:bg-white dark:disabled:hover:bg-slate-900 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            {semesterActivities.length >= 1 ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                Semester
              </>
            ) : (
              '+ Semester'
            )}
          </button>
        </div>
      </div>

      {/* Compact Summary Card: Struktur Bab & Tujuan Pembelajaran */}
      {chapters.length > 0 && (() => {
        const totalTpCount = chapters.reduce(
          (sum, ch) => sum + parseLearningObjectives(ch.learningObjective).length,
          0,
        );
        const chaptersWithTp = chapters.filter(
          (ch) => parseLearningObjectives(ch.learningObjective).length > 0,
        ).length;
        const previewChapters = chapters.slice(0, 3);
        const remainingCount = Math.max(0, chapters.length - previewChapters.length);

        return (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  Struktur Bab &amp; Tujuan Pembelajaran
                </span>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                  <span className="font-semibold text-teal-700 dark:text-teal-400">
                    {chapters.length} Bab
                  </span>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <span>
                    {totalTpCount} TP ({chaptersWithTp}/{chapters.length} terisi)
                  </span>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <span>{dailyActivities.length} Aktivitas</span>
                </div>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {previewChapters
                  .map(
                    (ch) =>
                      `${formatBabText(ch.title)} (${chapterActivitiesMap[ch.id]?.length || 0})`,
                  )
                  .join(' · ')}
                {remainingCount > 0 ? ` · +${remainingCount} bab lainnya` : ''}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setAllChaptersModalOpen(true)}
                className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                Lihat Semua Bab ({chapters.length})
              </button>
            </div>
          </div>
        );
      })()}

      {/* Search, View Switch & Save Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          <div className="relative w-full sm:flex-1 sm:min-w-[200px] sm:max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau NIS siswa..."
              className="w-full h-[44px] pl-9 pr-8 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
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

          <AdaptiveTabGroup<'table' | 'missing' | 'special'>
            layoutGroupId={`grades-view-mode-${viewModeSwitchGroupId}`}
            ariaLabel="Mode tampilan penilaian"
            variant="surface"
            size="md"
            value={viewMode}
            onChange={setViewMode}
            className="md:w-fit"
            items={[
              {
                id: 'table',
                label: 'Tabel Rekap Lengkap',
                icon: Table2,
                tone: 'teal',
              },
              {
                id: 'missing',
                label: 'Belum Setor & < KKM',
                icon: ClipboardList,
                tone: 'rose',
                badge:
                  missingTrackerData.studentsWithAnyIssueCount > 0 ? (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 tabular-nums">
                      {missingTrackerData.studentsWithAnyIssueCount}
                    </span>
                  ) : undefined,
              },
              {
                id: 'special',
                label: 'Susulan & Remedial',
                icon: CalendarClock,
                tone: 'amber',
                badge: scheduleEval.anyWindowActive ? (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
                    Aktif
                  </span>
                ) : undefined,
              },
            ]}
          />
        </div>
      </div>

      {/* Standalone Dismissible Status Notice (outside toolbar card so search & tab group layout stays clean) */}
      <AnimatePresence initial={false}>
        {saveMessage && (
          <motion.div
            key="grades-save-notice"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-2xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/80 dark:bg-emerald-950/35 px-3.5 py-2.5 sm:px-4 flex items-center justify-between gap-2.5"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <p className="text-xs font-medium text-emerald-900 dark:text-emerald-200 leading-relaxed">
                {saveMessage}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSaveMessage(null)}
              aria-label="Tutup notifikasi"
              className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Filter Daftar Nilai is seamlessly integrated inside the unified Gradebook card below */}

      {/* Main Content */}
      {viewMode === 'special' ? (
        <SpecialAssessmentPanel
          classId={classId}
          subjectId={subject.id}
          subjectName={subject.name}
          kkm={kkm}
          students={students}
          chapters={chapters}
          activities={activities}
          grades={grades}
          sessions={sessions}
          gradeMeta={gradeMeta}
          searchQuery={searchQuery}
          settings={examSettings}
          gradingPolicy={gradingPolicy}
          scheduleEval={scheduleEval}
          canManageExamSchedule={canManageExamSchedule}
          settingsModalOpen={examScheduleModalOpen}
          onOpenSettingsModal={() => setExamScheduleModalOpen(true)}
          onCloseSettingsModal={() => setExamScheduleModalOpen(false)}
          onSettingsSaved={(next) => setExamSettings(next)}
          onReloadGrades={onReload}
          onQuickAddExamActivity={(category) => openAddActivity(category)}
          onOpenActivityDetail={(act) => void openDetailModal(act)}
        />
      ) : isInitialLoading ? (
        showTableSkeleton ? (
          <TableSkeleton variant="gradebook" rows={7} columns={6} />
        ) : (
          <div className="min-h-[260px]" aria-hidden="true" />
        )
      ) : students.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
          <BookOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada siswa di kelas ini
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Tambahkan daftar siswa pada menu "Kelas & Mapel" terlebih dahulu untuk mulai menginput nilai.
          </p>
        </div>
      ) : activities.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
          <FolderPlus className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada kolom penilaian
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
            Mulai dengan menambahkan Bab dan Aktivitas Pembelajaran, atau tambahkan kolom Mid Semester / Semester.
          </p>
          <button
            type="button"
            onClick={openAddChapter}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Buat Bab Pertama
          </button>
        </div>
      ) : viewMode === 'missing' ? (
        /* Missing Submissions & Below-KKM Student Task Tracker */
        <div className="space-y-4">
          {/* Summary Strip & Filters */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Siswa Perlu Tindak Lanjut
                </p>
                <p className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
                  {missingTrackerData.studentsWithAnyIssueCount}
                  <span className="text-xs font-normal text-slate-500 ml-1.5">
                    / {students.length} siswa
                  </span>
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/50">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  Asesmen Kosong / Nilai 0
                </p>
                <p className="text-xl font-bold font-mono text-amber-800 dark:text-amber-300 mt-1">
                  {missingTrackerData.totalUnsubmitted}
                  <span className="text-xs font-normal ml-1.5">item asesmen</span>
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-900/50">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                  Nilai Di Bawah KKM (&lt; {kkm})
                </p>
                <p className="text-xl font-bold font-mono text-rose-700 dark:text-rose-300 mt-1">
                  {missingTrackerData.totalBelowKkm}
                  <span className="text-xs font-normal ml-1.5">item asesmen</span>
                </p>
              </div>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <AdaptiveTabGroup
                layoutGroupId={`missing-filter-${missingFilterGroupId}`}
                ariaLabel="Filter jenis kendala nilai"
                variant="surface"
                size="sm"
                value={missingStatusFilter}
                onChange={(next) => setMissingStatusFilter(next)}
                items={[
                  { id: 'all', label: 'Semua Kendala', icon: ClipboardList, tone: 'slate' },
                  { id: 'unsubmitted', label: 'Belum Setor (Kosong / 0)', icon: AlertTriangle, tone: 'amber' },
                  { id: 'below_kkm', label: `Nilai < KKM (${kkm})`, icon: AlertCircle, tone: 'rose' },
                ]}
              />

              <div className="w-full md:w-72">
                <SeamlessSelect
                  ariaLabel="Filter berdasarkan asesmen"
                  variant="subtle"
                  value={missingActivityFilter}
                  onChange={setMissingActivityFilter}
                  placeholder="Semua Aktivitas Penilaian"
                  options={[
                    { value: 'all', label: 'Semua Asesmen & Penilaian' },
                    ...orderedActivitiesWithGroup.map(({ activity, groupLabel }) => ({
                      value: activity.id,
                      label: `${activity.title} · ${groupLabel}`,
                    })),
                  ]}
                />
              </div>
            </div>
          </div>

          {missingTrackerData.visibleRows.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto mb-3" />
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Tidak ada asesmen kosong atau nilai di bawah KKM pada filter ini
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Semua siswa yang ditampilkan sudah menyetor dan memenuhi ketuntasan KKM {kkm}.
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
                {/* Mobile & Tablet Student Picker + Stepper */}
                <div className="lg:hidden p-4 border-b border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      Pilih Siswa ({missingTrackerData.visibleRows.length})
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {activeMissingStudentIndex + 1} / {missingTrackerData.visibleRows.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={activeMissingStudentIndex <= 0}
                      onClick={() => {
                        const prev = missingTrackerData.visibleRows[activeMissingStudentIndex - 1];
                        if (prev) setSelectedMissingStudentId(prev.student.id);
                      }}
                      aria-label="Siswa sebelumnya"
                      className="h-[44px] w-[44px] aspect-square inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <div className="flex-1 min-w-0">
                      <SeamlessSelect
                        ariaLabel="Pilih siswa belum setor atau di bawah KKM"
                        value={activeMissingRow?.student.id || ''}
                        onChange={setSelectedMissingStudentId}
                        options={missingTrackerData.visibleRows.map((entry) => ({
                          value: entry.student.id,
                          label: `${entry.student.name} (${entry.filteredIssues.length} kendala)`,
                        }))}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={
                        activeMissingStudentIndex >= missingTrackerData.visibleRows.length - 1
                      }
                      onClick={() => {
                        const next = missingTrackerData.visibleRows[activeMissingStudentIndex + 1];
                        if (next) setSelectedMissingStudentId(next.student.id);
                      }}
                      aria-label="Siswa berikutnya"
                      className="h-[44px] w-[44px] aspect-square inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Desktop Student List Sidebar */}
                <div className="hidden lg:block lg:col-span-4 lg:border-r border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30">
                  <div
                    className={`relative z-10 px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between gap-2 transition-shadow duration-200 ${
                      missingSidebarScrolled
                        ? 'shadow-[0_4px_12px_-4px_rgba(15,23,42,0.14)] dark:shadow-[0_6px_14px_-4px_rgba(0,0,0,0.5)]'
                        : ''
                    }`}
                  >
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      Daftar Siswa
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {missingTrackerData.visibleRows.length} siswa
                    </span>
                  </div>
                  <div
                    onScroll={(e) => setMissingSidebarScrolled(e.currentTarget.scrollTop > 1)}
                    className="max-h-[520px] overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800 academic-scroll"
                  >
                    {missingTrackerData.visibleRows.map((entry) => {
                      const isSelected = activeMissingRow?.student.id === entry.student.id;
                      const entryUnsubCount = entry.filteredIssues.filter(
                        (i) => i.kind === 'empty' || i.kind === 'zero',
                      ).length;
                      const entryBelowCount = entry.filteredIssues.filter(
                        (i) => i.kind === 'below_kkm',
                      ).length;
                      return (
                        <button
                          key={entry.student.id}
                          type="button"
                          onClick={() => setSelectedMissingStudentId(entry.student.id)}
                          className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                            isSelected
                              ? 'bg-teal-50/90 dark:bg-teal-950/40 text-teal-950 dark:text-teal-100'
                              : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-semibold truncate ${
                                isSelected ? 'text-teal-900 dark:text-teal-200' : ''
                              }`}
                            >
                              {entry.student.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              <span className="font-mono">{entry.student.nis || '-'}</span>
                              {entryUnsubCount > 0 && (
                                <>
                                  <span> · </span>
                                  <span className="text-amber-700 dark:text-amber-400 font-medium">
                                    {entryUnsubCount} belum setor
                                  </span>
                                </>
                              )}
                              {entryBelowCount > 0 && (
                                <>
                                  <span> · </span>
                                  <span className="text-rose-700 dark:text-rose-400 font-medium">
                                    {entryBelowCount} &lt; KKM
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                          <ChevronRight
                            className={`w-4 h-4 shrink-0 ${
                              isSelected
                                ? 'text-teal-700 dark:text-teal-400'
                                : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Focused Selected Student Detail */}
                {activeMissingRow &&
                  (() => {
                    const { student, filteredIssues } = activeMissingRow;
                    const unsubmittedCount = filteredIssues.filter(
                      (i) => i.kind === 'empty' || i.kind === 'zero',
                    ).length;
                    const belowCount = filteredIssues.filter(
                      (i) => i.kind === 'below_kkm',
                    ).length;
                    return (
                      <div className="lg:col-span-8 bg-white dark:bg-slate-900">
                        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                                {student.name}
                                {pendingGradeStudentIds?.has(student.id) && (
                                  <span
                                    title="Perubahan nilai tersimpan sementara di perangkat, menunggu sinkronisasi ke server"
                                    className="inline-flex items-center gap-1 ml-1.5 px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200/80 dark:border-amber-800/70 text-[10px] font-semibold align-middle"
                                  >
                                    <CloudUpload className="w-3 h-3 animate-pulse" />
                                    Antrean
                                  </span>
                                )}
                              </h3>
                              {student.nis && (
                                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                                  NIS: {student.nis}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
                              {unsubmittedCount > 0 && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                  <AlertTriangle className="w-3 h-3" />
                                  {unsubmittedCount} Belum Setor (Kosong / 0)
                                </span>
                              )}
                              {belowCount > 0 && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                                  <AlertCircle className="w-3 h-3" />
                                  {belowCount} Di Bawah KKM (&lt; {kkm})
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={allActivitiesLocked}
                              onClick={() => {
                                if (allActivitiesLocked) return;
                                openStudentScoreEditor(student);
                              }}
                              title={
                                allActivitiesLocked
                                  ? 'Pengeditan nilai dibatasi oleh kebijakan server sistem SIAKAD'
                                  : 'Lengkapi nilai siswa'
                              }
                              className="min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                            >
                              {allActivitiesLocked ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : (
                                <Edit3 className="w-3.5 h-3.5" />
                              )}
                              {allActivitiesLocked ? 'Nilai Terkunci' : 'Lengkapi Nilai'}
                            </button>

                            <div className="hidden lg:flex items-center gap-1 shrink-0 pl-1 border-l border-slate-200 dark:border-slate-700">
                              <span className="text-[11px] font-mono text-slate-500 tabular-nums mx-1">
                                {activeMissingStudentIndex + 1} /{' '}
                                {missingTrackerData.visibleRows.length}
                              </span>
                              <button
                                type="button"
                                disabled={activeMissingStudentIndex <= 0}
                                onClick={() => {
                                  const prev =
                                    missingTrackerData.visibleRows[activeMissingStudentIndex - 1];
                                  if (prev) setSelectedMissingStudentId(prev.student.id);
                                }}
                                aria-label="Siswa sebelumnya"
                                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                              >
                                <ChevronLeft className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={
                                  activeMissingStudentIndex >=
                                  missingTrackerData.visibleRows.length - 1
                                }
                                onClick={() => {
                                  const next =
                                    missingTrackerData.visibleRows[activeMissingStudentIndex + 1];
                                  if (next) setSelectedMissingStudentId(next.student.id);
                                }}
                                aria-label="Siswa berikutnya"
                                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                              >
                                <ChevronRight className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="p-3.5 sm:p-4">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {filteredIssues.map(({ activity, groupLabel, score, kind }) => {
                              const isUnsubmitted = kind === 'empty' || kind === 'zero';
                              const typeLabel =
                                activity.activityType === 'Lain-lain' && activity.customTypeLabel
                                  ? activity.customTypeLabel
                                  : activity.activityType;
                              const hasDocText = Boolean(activity.docText && activity.docText.trim());
                              const hasAnyDoc =
                                hasDocText ||
                                Boolean(activity.hasPhoto) ||
                                Boolean(activity.hasDocFile) ||
                                Boolean(activity.hasLink);
                              return (
                                <div
                                  key={activity.id}
                                  className={`p-3 rounded-xl border transition-colors flex flex-col justify-between gap-2.5 ${
                                    isUnsubmitted
                                      ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/60'
                                      : 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/60'
                                  }`}
                                >
                                  <div className="space-y-2">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-snug">
                                          {activity.title}
                                        </p>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                                          {groupLabel} · {typeLabel}
                                        </p>
                                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                                          {activity.dayName}, {formatShortDateId(activity.date)}
                                        </p>
                                      </div>
                                      <span
                                        className={`shrink-0 px-2 py-1 rounded-lg font-mono text-[11px] font-bold ${
                                          kind === 'empty'
                                            ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                            : kind === 'zero'
                                              ? 'bg-amber-200/80 dark:bg-amber-900/70 text-amber-900 dark:text-amber-200'
                                              : 'bg-rose-200/80 dark:bg-rose-900/70 text-rose-900 dark:text-rose-200'
                                        }`}
                                      >
                                        {kind === 'empty' ? 'Kosong' : `Nilai ${score}`}
                                      </span>
                                    </div>

                                    {/* Detail Dokumentasi Asesmen */}
                                    <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 space-y-1">
                                      <div className="flex items-center justify-between gap-1.5">
                                        <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">
                                          <FileText className="w-3 h-3 text-teal-700 dark:text-teal-400 shrink-0" />
                                          Dokumentasi Asesmen
                                        </span>
                                        <div className="flex items-center gap-2">
                                          {activity.hasPhoto && (
                                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 dark:text-teal-400">
                                              <Camera className="w-3 h-3 shrink-0" />
                                              Foto
                                            </span>
                                          )}
                                          {activity.hasDocFile && (
                                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-700 dark:text-indigo-400">
                                              <Paperclip className="w-3 h-3 shrink-0" />
                                              Dokumen
                                            </span>
                                          )}
                                          {activity.hasLink && (
                                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-700 dark:text-sky-400">
                                              <Link2 className="w-3 h-3 shrink-0" />
                                              Tautan
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                      {hasDocText ? (
                                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3 whitespace-pre-line">
                                          {activity.docText}
                                        </p>
                                      ) : (
                                        <p className="text-[11px] italic text-slate-400 dark:text-slate-500">
                                          {(() => {
                                            const parts: string[] = [];
                                            if (activity.hasPhoto) parts.push('foto');
                                            if (activity.hasDocFile) parts.push('dokumen');
                                            if (activity.hasLink) parts.push('tautan web');
                                            return parts.length > 0
                                              ? `Dokumentasi berupa lampiran ${parts.join(', ')} asesmen.`
                                              : 'Belum ada catatan dokumentasi pada asesmen ini.';
                                          })()}
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 pt-1">
                                    <button
                                      type="button"
                                      onClick={() => void openDetailModal(activity)}
                                      className="flex-1 min-h-[32px] inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-teal-500 text-slate-700 dark:text-slate-200 text-[11px] font-semibold transition-colors cursor-pointer"
                                      title={
                                        hasAnyDoc
                                          ? 'Buka detail & dokumentasi lengkap asesmen ini'
                                          : 'Buka detail asesmen ini'
                                      }
                                    >
                                      <Info className="w-3 h-3 text-teal-700 dark:text-teal-400 shrink-0" />
                                      {hasAnyDoc ? 'Lihat Dokumentasi' : 'Detail Asesmen'}
                                    </button>
                                    {(() => {
                                      const actPolicy = getActivityPolicy(activity);
                                      const isLocked = actPolicy.isLockedForTeacher;
                                      return (
                                        <button
                                          type="button"
                                          onClick={() => openActivityScoreEditor(activity)}
                                          className={`min-h-[32px] inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
                                            isLocked
                                              ? 'bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                                              : 'bg-teal-700 hover:bg-teal-800 text-white'
                                          }`}
                                          title={
                                            isLocked
                                              ? `Pengeditan dibatasi kebijakan server SIAKAD (> ${actPolicy.maxLateDays} hari) — klik untuk detail`
                                              : 'Edit nilai pada kolom asesmen ini'
                                          }
                                        >
                                          {isLocked ? (
                                            <Lock className="w-3 h-3 shrink-0" />
                                          ) : (
                                            <Edit3 className="w-3 h-3 shrink-0" />
                                          )}
                                          {isLocked ? 'Terkunci' : 'Edit Nilai'}
                                        </button>
                                      );
                                    })()}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })()}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Keep Unified Gradebook Card mounted once visited so returning to Tabel Rekap Lengkap is instant */}
      {!isInitialLoading && students.length > 0 && activities.length > 0 && hasVisitedTableTab && (
        <KeepAliveGradebookPanel
          active={viewMode === 'table'}
          renderContent={() => {
          const activeFilterSummary = (() => {
            if (gradeFilterMode === 'all') {
              return 'Semua kolom penilaian';
            }
            if (gradeFilterMode === 'formatif') {
              return 'Formatif';
            }
            if (gradeFilterMode === 'sumatif') {
              if (gradeSumatifScopeFilter === 'lingkup_materi') {
                return 'Sumatif · Lingkup Materi (Bab & UTS)';
              }
              if (gradeSumatifScopeFilter === 'akhir_semester') {
                return 'Sumatif · Akhir Semester (Mandiri & UAS)';
              }
              return 'Sumatif · Semua Lingkup';
            }
            if (gradeFilterMode === 'chapter') {
              if (gradeFilterChapterId === 'all') return 'Bab · Semua Bab';
              const foundCh = chapters.find((c) => c.id === gradeFilterChapterId);
              return foundCh ? `Bab · ${formatBabText(foundCh.title)}` : 'Bab';
            }
            if (gradeFilterMode === 'exams') {
              return 'UTS & UAS';
            }
            if (gradeFilterMode === 'objective') {
              if (gradeFilterObjectiveKey === 'all') {
                return 'Tujuan Pembelajaran · Semua TP';
              }
              const foundTp = allObjectiveEntries.find((e) => e.key === gradeFilterObjectiveKey);
              return foundTp
                ? `Tujuan Pembelajaran · Bab ${foundTp.chapterIdx + 1} ${foundTp.tpLabel}`
                : 'Tujuan Pembelajaran';
            }
            return 'Semua';
          })();

          const hasSubFilter =
            gradeFilterMode === 'sumatif' ||
            gradeFilterMode === 'chapter' ||
            gradeFilterMode === 'objective';

          return (
            <AcademicTableCard>
              {/* Seamless Integrated Filter Header & Collapsible Panel */}
              <div className="border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-slate-900">
                <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-teal-50/90 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                      <Filter className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-tight truncate">
                          Filter Daftar Nilai
                        </p>
                        <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap">
                          {filteredStudents.length} siswa · {visibleTableModel.totalVisibleActivities} asesmen
                        </span>
                      </div>
                      <p
                        className={`text-[11px] leading-tight mt-0.5 truncate ${
                          gradeFilterMode !== 'all'
                            ? 'font-semibold text-teal-700 dark:text-teal-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {activeFilterSummary}
                        <span className="sm:hidden font-mono tabular-nums text-slate-400 dark:text-slate-500">
                          {' '}· {filteredStudents.length} siswa
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                    {gradeFilterMode !== 'all' && (
                      <button
                        type="button"
                        onClick={() => {
                          setGradeFilterMode('all');
                          setGradeSumatifScopeFilter('all');
                          setGradeFilterChapterId('all');
                          setGradeFilterObjectiveKey('all');
                        }}
                        className="min-h-[34px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        title="Reset filter ke semua kolom nilai"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        <span className="hidden sm:inline">Reset</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setFilterPanelOpen((prev) => !prev)}
                      aria-expanded={filterPanelOpen}
                      className={`min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        filterPanelOpen
                          ? 'border-teal-300/80 dark:border-teal-800 bg-teal-50/80 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200'
                          : 'border-slate-200/90 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                      <span>{filterPanelOpen ? 'Sembunyikan' : 'Lihat Filter'}</span>
                      {filterPanelOpen ? (
                        <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Expandable Filter Panel */}
                <AnimatePresence initial={false}>
                  {filterPanelOpen && (
                    <motion.div
                      key="grade-filter-panel"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div
                        className={`px-3.5 pb-3.5 pt-3 sm:px-4 sm:pb-4 border-t border-slate-100 dark:border-slate-800/80 grid transition-[grid-template-rows] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          hasSubFilter
                            ? 'grid-cols-1 grid-rows-[auto_1fr] gap-y-3 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] xl:grid-rows-[auto] xl:gap-x-4 xl:gap-y-0 xl:items-start'
                            : 'grid-cols-1 grid-rows-[auto_0fr] gap-y-0 xl:grid-cols-[minmax(0,1fr)_minmax(0,0fr)] xl:grid-rows-[auto] xl:gap-x-0 xl:gap-y-0 xl:items-start'
                        }`}
                      >
                        <div className="min-w-0 space-y-1.5">
                          <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            Kategori Daftar Nilai
                          </span>
                          <AdaptiveTabGroup
                            layoutGroupId={`grade-table-filter-${tableFilterGroupId}`}
                            ariaLabel="Filter daftar nilai penilaian"
                            variant="surface"
                            size="md"
                            fullWidth
                            value={gradeFilterMode}
                            onChange={(next) => {
                              setGradeFilterMode(next);
                              if (next === 'sumatif' || next === 'chapter' || next === 'objective') {
                                setLastSubFilterMode(next);
                              }
                              if (next !== 'sumatif') {
                                setGradeSumatifScopeFilter('all');
                              }
                            }}
                            items={[
                              { id: 'all', label: 'Semua', icon: Layers, tone: 'slate' },
                              { id: 'formatif', label: 'Formatif', icon: ClipboardList, tone: 'sky' },
                              { id: 'sumatif', label: 'Sumatif', icon: Award, tone: 'amber' },
                              { id: 'chapter', label: 'Bab', icon: BookOpen, tone: 'teal' },
                              { id: 'exams', label: 'UTS & UAS', icon: GraduationCap, tone: 'orange' },
                              { id: 'objective', label: 'Tujuan Pembelajaran', icon: Target, tone: 'emerald' },
                            ]}
                          />
                        </div>

                        <div
                          aria-hidden={!hasSubFilter}
                          className={`min-w-0 min-h-0 overflow-hidden ${
                            hasSubFilter ? '' : 'pointer-events-none select-none'
                          }`}
                        >
                          <div
                            className={`pt-3 border-t border-slate-100 dark:border-slate-800 xl:pt-0 xl:border-t-0 xl:border-l xl:pl-4 transition-[opacity,transform,border-color] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                              hasSubFilter
                                ? 'opacity-100 translate-y-0 xl:translate-x-0 xl:border-slate-100 dark:xl:border-slate-800 duration-250 delay-75'
                                : 'opacity-0 -translate-y-1 xl:translate-y-0 xl:translate-x-3 xl:border-transparent duration-150 delay-0'
                            }`}
                          >
                            <AnimatePresence mode="wait" initial={false}>
                              {(hasSubFilter ? gradeFilterMode : lastSubFilterMode) === 'sumatif' && (
                                <motion.div
                                  key="subfilter-sumatif"
                                  initial={{ opacity: 0, y: 4 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -3 }}
                                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                  className="space-y-1.5"
                                >
                                  <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                    Lingkup Penilaian Sumatif
                                  </span>
                                  <AdaptiveTabGroup
                                    layoutGroupId={`grade-sumatif-subfilter-${tableSumatifSubFilterGroupId}`}
                                    ariaLabel="Filter jenis sumatif"
                                    variant="surface"
                                    size="md"
                                    fullWidth
                                    value={gradeSumatifScopeFilter}
                                    onChange={setGradeSumatifScopeFilter}
                                    items={[
                                      { id: 'all', label: 'Semua Sumatif', icon: Award, tone: 'amber' },
                                      { id: 'lingkup_materi', label: 'Sumatif Lingkup Materi', icon: BookOpen, tone: 'teal' },
                                      { id: 'akhir_semester', label: 'Sumatif Akhir Semester', icon: GraduationCap, tone: 'blue' },
                                    ]}
                                  />
                                </motion.div>
                              )}

                              {(hasSubFilter ? gradeFilterMode : lastSubFilterMode) === 'chapter' && (
                                <motion.div
                                  key="subfilter-chapter"
                                  initial={{ opacity: 0, y: 4 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -3 }}
                                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                  className="space-y-1.5"
                                >
                                  <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                    Pilih Bab / Lingkup Materi
                                  </span>
                                  <SeamlessSelect
                                    ariaLabel="Pilih Bab untuk filter daftar nilai"
                                    size="compact"
                                    variant="subtle"
                                    value={gradeFilterChapterId}
                                    onChange={setGradeFilterChapterId}
                                    options={[
                                      {
                                        value: 'all',
                                        label: `Semua Bab (${chapters.length} Bab · ${dailyActivities.length} aktivitas)`,
                                      },
                                      ...chapters.map((ch) => ({
                                        value: ch.id,
                                        label: `${formatBabText(ch.title)} (${chapterActivitiesMap[ch.id]?.length || 0} aktivitas)`,
                                      })),
                                    ]}
                                  />
                                </motion.div>
                              )}

                              {(hasSubFilter ? gradeFilterMode : lastSubFilterMode) === 'objective' && (
                                <motion.div
                                  key="subfilter-objective"
                                  initial={{ opacity: 0, y: 4 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -3 }}
                                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                  className="space-y-1.5"
                                >
                                  <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                    Pilih Tujuan Pembelajaran (TP)
                                  </span>
                                  <SeamlessSelect
                                    ariaLabel="Pilih Tujuan Pembelajaran untuk filter daftar nilai"
                                    size="compact"
                                    variant="subtle"
                                    value={gradeFilterObjectiveKey}
                                    onChange={setGradeFilterObjectiveKey}
                                    options={[
                                      {
                                        value: 'all',
                                        label: `Semua Tujuan Pembelajaran (${allObjectiveEntries.filter((e) => e.activities.length > 0).length} TP terisi aktivitas)`,
                                      },
                                      ...allObjectiveEntries.map((entry) => ({
                                        value: entry.key,
                                        label: `Bab ${entry.chapterIdx + 1} · ${entry.tpLabel} — ${
                                          entry.tpText.length > 64 ? `${entry.tpText.slice(0, 64)}…` : entry.tpText
                                        } (${entry.activities.length})`,
                                        sublabel: entry.tpText.length > 64 ? entry.tpText : undefined,
                                      })),
                                    ]}
                                  />
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {!visibleTableModel.hasVisibleColumns ? (
                <div className="px-5 py-10 text-center space-y-3">
                  <div className="w-11 h-11 rounded-2xl bg-slate-100/80 dark:bg-slate-800/80 flex items-center justify-center mx-auto">
                    <Filter className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                  </div>
                  <div className="space-y-1 max-w-md mx-auto">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Belum ada kolom nilai untuk filter ini
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {gradeFilterMode === 'formatif'
                        ? 'Belum ada aktivitas penilaian berkategori Formatif pada mata pelajaran ini.'
                        : gradeFilterMode === 'sumatif'
                          ? gradeSumatifScopeFilter === 'lingkup_materi'
                            ? 'Belum ada aktivitas Sumatif Lingkup Materi pada mata pelajaran ini.'
                            : gradeSumatifScopeFilter === 'akhir_semester'
                              ? 'Belum ada aktivitas Sumatif Akhir Semester pada mata pelajaran ini.'
                              : 'Belum ada aktivitas penilaian berkategori Sumatif pada mata pelajaran ini.'
                          : gradeFilterMode === 'exams'
                            ? 'Belum ada kolom nilai Mid Semester (UTS) maupun Semester (UAS).'
                            : gradeFilterMode === 'objective'
                              ? 'Belum ada aktivitas penilaian yang tertaut pada Tujuan Pembelajaran (TP) terpilih.'
                              : 'Belum ada Bab atau kolom penilaian yang ditampilkan.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setGradeFilterMode('all');
                      setGradeSumatifScopeFilter('all');
                      setGradeFilterChapterId('all');
                      setGradeFilterObjectiveKey('all');
                    }}
                    className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Tampilkan Semua Nilai
                  </button>
                </div>
              ) : (
                <AcademicTableViewport ref={tableScrollRef} height="docked">
                  <table className={ACADEMIC_TABLE_TOKENS.table}>
                    <thead className={ACADEMIC_TABLE_TOKENS.thead}>
                      {/* Row 1: Bab / TP & Exam Group Headers */}
                      <tr className={ACADEMIC_TABLE_TOKENS.theadRow}>
                        <th
                          rowSpan={2}
                          className={`hidden sm:table-cell left-0 ${ACADEMIC_TABLE_TOKENS.thSticky} py-3 px-2 ${ACADEMIC_TABLE_TOKENS.stickySep} w-10 min-w-[40px] max-w-[40px] text-center align-middle transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 0))}`}
                        >
                          No
                        </th>
                        <th
                          rowSpan={2}
                          className={`left-0 sm:left-[40px] ${ACADEMIC_TABLE_TOKENS.thSticky} py-3 px-3 sm:px-3.5 ${ACADEMIC_TABLE_TOKENS.stickySep} w-[132px] min-w-[132px] max-w-[144px] sm:w-[196px] sm:min-w-[196px] sm:max-w-[216px] align-middle sticky-col-shadow transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 1))}`}
                        >
                          Nama Siswa
                        </th>

                        {visibleTableModel.groups.map((grp) => {
                          const colSpan = grp.activities.length + 2; // activities + Rata + Ketuntasan
                          const range = colRanges.groupRanges[grp.id];
                          return (
                            <th
                              key={grp.id}
                              colSpan={colSpan}
                              title={grp.objectiveText ? `${grp.label}: ${grp.objectiveText}` : grp.label}
                              className={`py-2.5 px-3 text-center text-xs font-semibold ${ACADEMIC_TABLE_TOKENS.groupSep} ${grp.headerBgClass} transition-colors ${getHeaderCrosshairClass(range ? isColumnInCrosshair(activeCell, range.start, range.end) : false)}`}
                            >
                              <div className="flex flex-col items-center justify-center gap-0.5">
                                <div className="flex items-center justify-center gap-2">
                                  <span className="truncate max-w-[240px]">{grp.label}</span>
                                  {grp.chapter && (
                                    <button
                                      type="button"
                                      onClick={() => setObjectiveViewerChapter(grp.chapter!)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-semibold bg-white/90 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 rounded-md text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/50 transition-colors cursor-pointer shrink-0"
                                      title="Lihat Tujuan Pembelajaran"
                                    >
                                      <Target className="w-3 h-3" />
                                      TP
                                    </button>
                                  )}
                                </div>
                                {grp.objectiveText && (
                                  <span className="text-[10.5px] font-normal text-slate-500 dark:text-slate-400 truncate max-w-[280px]">
                                    {grp.objectiveText}
                                  </span>
                                )}
                              </div>
                            </th>
                          );
                        })}

                        {visibleTableModel.showGroupRecap && (
                          <th
                            colSpan={2}
                            className={`py-2.5 px-3 text-center text-xs font-semibold text-slate-700 dark:text-slate-200 ${ACADEMIC_TABLE_TOKENS.groupSep} bg-[#f8fafc] dark:bg-[#111927] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.dailyRecapStart, colRanges.dailyRecapStart + 1))}`}
                          >
                            {visibleTableModel.groupRecapTitle}
                          </th>
                        )}

                        {visibleTableModel.visibleMidActivities.length > 0 && (
                          <th
                            colSpan={visibleTableModel.visibleMidActivities.length}
                            className={`py-2.5 px-3 text-center text-xs font-semibold text-sky-900 dark:text-sky-200 ${ACADEMIC_TABLE_TOKENS.groupSep} bg-[#f0f7fe] dark:bg-[#102030] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.midStart, colRanges.midStart + visibleTableModel.visibleMidActivities.length - 1))}`}
                          >
                            Mid Semester (UTS)
                          </th>
                        )}

                        {visibleTableModel.visibleStandaloneSasActivities.length > 0 && (
                          <th
                            colSpan={visibleTableModel.visibleStandaloneSasActivities.length}
                            className={`py-2.5 px-3 text-center text-xs font-semibold text-amber-900 dark:text-amber-200 ${ACADEMIC_TABLE_TOKENS.groupSep} bg-[#fff7eb] dark:bg-[#241c12] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.standaloneSasStart, colRanges.standaloneSasStart + visibleTableModel.visibleStandaloneSasActivities.length - 1))}`}
                          >
                            Sumatif Akhir Semester
                          </th>
                        )}

                        {visibleTableModel.visibleSemesterActivities.length > 0 && (
                          <th
                            colSpan={visibleTableModel.visibleSemesterActivities.length}
                            className={`py-2.5 px-3 text-center text-xs font-semibold text-blue-900 dark:text-blue-200 ${ACADEMIC_TABLE_TOKENS.groupSep} bg-[#eff6ff] dark:bg-[#111e33] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.semStart, colRanges.semStart + visibleTableModel.visibleSemesterActivities.length - 1))}`}
                          >
                            Semester (UAS)
                          </th>
                        )}

                        {visibleTableModel.showSemRecap && (
                          <th
                            colSpan={2}
                            className={`py-2.5 px-3 text-center text-xs font-semibold text-blue-900 dark:text-blue-200 bg-[#f3f8ff] dark:bg-[#101c2e] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.semRecapStart, colRanges.semRecapStart + 1))}`}
                          >
                            {visibleTableModel.semRecapTitle}
                          </th>
                        )}
                      </tr>

                      {/* Row 2: Individual Activity Columns */}
                      <tr className={`${ACADEMIC_TABLE_TOKENS.theadSubRow} text-[11px] text-slate-500 dark:text-slate-400`}>
                        {visibleTableModel.groups.map((grp) => {
                          const grpActs = grp.activities;
                          const grpStart = colRanges.groupRanges[grp.id]?.start ?? 2;
                          return (
                            <React.Fragment key={grp.id}>
                              {grpActs.map((act, aIdx) => {
                                const linkedObj = grp.chapter
                                  ? resolveActivityObjective(act, grp.chapter)
                                  : null;
                                const resolvedScope = resolveSumatifScope(act);
                                const assessShortLabel = formatAssessmentCategoryLabel(
                                  act.assessmentCategory,
                                  resolvedScope,
                                  true,
                                );
                                const assessFullLabel = formatAssessmentCategoryLabel(
                                  act.assessmentCategory,
                                  resolvedScope,
                                  false,
                                );
                                const actPolicy = getActivityPolicy(act);
                                const isLocked = actPolicy.isLockedForTeacher;
                                const isLateCap =
                                  actPolicy.maxAllowedScore !== null &&
                                  actPolicy.maxAllowedScore < 100;
                                const dayDateLabel = `${getIndonesianDayName(act.date)}, ${formatShortDateId(act.date)}`;
                                const headerTooltip = isLocked
                                  ? `${act.title} (${dayDateLabel}) · ${actPolicy.lockReasonTitle} — klik untuk detail & informasi`
                                  : isLateCap
                                    ? `${act.title} (${dayDateLabel}) · Terlambat ${actPolicy.daysLate} hari (Maks ${actPolicy.maxAllowedScore}) — klik untuk detail & edit nilai`
                                    : `${act.title} (${dayDateLabel}) — klik untuk melihat detail & mengedit nilai`;
                                return (
                                  <th
                                    key={act.id}
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => void openDetailModal(act)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        void openDetailModal(act);
                                      }
                                    }}
                                    title={headerTooltip}
                                    className={`py-2.5 px-2.5 min-w-[126px] max-w-[158px] w-[136px] align-top cursor-pointer select-none transition-colors hover:bg-teal-50/70 dark:hover:bg-teal-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600 ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, grpStart + aIdx))}`}
                                  >
                                    <div className="flex flex-col gap-0.5 text-left">
                                      <span className="font-semibold text-[11.5px] text-slate-800 dark:text-slate-100 leading-tight truncate block">
                                        {act.title}
                                      </span>
                                      <span className="text-[10px] font-medium text-teal-700 dark:text-teal-400 truncate block leading-tight">
                                        {act.activityType === 'Lain-lain' && act.customTypeLabel
                                          ? act.customTypeLabel
                                          : act.activityType}
                                      </span>
                                      {(assessShortLabel || linkedObj) && (
                                        <div className="flex flex-wrap items-center gap-1 mt-0.5 text-[10px] font-semibold leading-tight">
                                          {assessShortLabel && (
                                            <span
                                              title={assessFullLabel}
                                              className={
                                                act.assessmentCategory === 'sumatif'
                                                  ? resolvedScope === 'akhir_semester'
                                                    ? 'text-blue-700 dark:text-blue-300'
                                                    : 'text-amber-700 dark:text-amber-300'
                                                  : 'text-sky-700 dark:text-sky-300'
                                              }
                                            >
                                              {assessShortLabel}
                                            </span>
                                          )}
                                          {assessShortLabel && linkedObj && (
                                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                                              ·
                                            </span>
                                          )}
                                          {linkedObj && (
                                            <span
                                              title={`${linkedObj.label}: ${linkedObj.text}`}
                                              className="font-mono text-teal-700 dark:text-teal-300"
                                            >
                                              {linkedObj.label}
                                            </span>
                                          )}
                                        </div>
                                      )}
                                      <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate block leading-tight mt-0.5">
                                        {dayDateLabel}
                                      </span>
                                      {!isLocked && isLateCap ? (
                                        <span className="text-[9.5px] font-mono font-semibold text-amber-700 dark:text-amber-400 truncate block leading-tight mt-0.5">
                                          H+{actPolicy.daysLate} · Maks {actPolicy.maxAllowedScore}
                                        </span>
                                      ) : null}
                                    </div>
                                  </th>
                                );
                              })}
                              <th
                                className={`py-2.5 px-2.5 min-w-[82px] text-center font-semibold text-slate-600 dark:text-slate-300 bg-[#f5f8fb] dark:bg-[#131d2d] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, grpStart + grpActs.length))}`}
                              >
                                {grp.avgHeaderLabel}
                              </th>
                              <th
                                className={`py-2.5 px-2.5 min-w-[104px] text-center font-semibold text-slate-600 dark:text-slate-300 ${ACADEMIC_TABLE_TOKENS.groupSep} bg-[#f5f8fb] dark:bg-[#131d2d] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, grpStart + grpActs.length + 1))}`}
                              >
                                Ketuntasan
                              </th>
                            </React.Fragment>
                          );
                        })}

                        {visibleTableModel.showGroupRecap && (
                          <>
                            <th
                              className={`py-2.5 px-2.5 min-w-[90px] text-center font-semibold text-slate-600 dark:text-slate-300 bg-[#f5f8fb] dark:bg-[#131d2d] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.dailyRecapStart))}`}
                            >
                              {visibleTableModel.groupRecapAvgLabel}
                            </th>
                            <th
                              className={`py-2.5 px-2.5 min-w-[108px] text-center font-semibold text-slate-600 dark:text-slate-300 ${ACADEMIC_TABLE_TOKENS.groupSep} bg-[#f5f8fb] dark:bg-[#131d2d] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.dailyRecapStart + 1))}`}
                            >
                              Status
                            </th>
                          </>
                        )}

                        {visibleTableModel.visibleMidActivities.map((act, mIdx) => {
                          const actPolicy = getActivityPolicy(act);
                          const isLocked = actPolicy.isLockedForTeacher;
                          const isLateCap =
                            actPolicy.maxAllowedScore !== null &&
                            actPolicy.maxAllowedScore < 100;
                          const resolvedScope = resolveSumatifScope(act);
                          const scopeShortLabel = formatAssessmentCategoryLabel(
                            act.assessmentCategory || 'sumatif',
                            resolvedScope,
                            true,
                          );
                          const scopeFullLabel = formatAssessmentCategoryLabel(
                            act.assessmentCategory || 'sumatif',
                            resolvedScope,
                            false,
                          );
                          const dayDateLabel = `${getIndonesianDayName(act.date)}, ${formatShortDateId(act.date)}`;
                          const headerTooltip = isLocked
                            ? `${act.title} (${dayDateLabel}) · ${actPolicy.lockReasonTitle} — klik untuk detail & informasi`
                            : isLateCap
                              ? `${act.title} (${dayDateLabel}) · Terlambat ${actPolicy.daysLate} hari (Maks ${actPolicy.maxAllowedScore}) — klik untuk detail & edit nilai`
                              : `${act.title} (${dayDateLabel}) — klik untuk melihat detail & mengedit nilai`;
                          const isLastMid = mIdx === visibleTableModel.visibleMidActivities.length - 1;
                          return (
                            <th
                              key={act.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => void openDetailModal(act)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  void openDetailModal(act);
                                }
                              }}
                              title={headerTooltip}
                              className={`py-2.5 px-2.5 min-w-[122px] max-w-[148px] w-[130px] ${isLastMid ? ACADEMIC_TABLE_TOKENS.groupSep : ''} align-top cursor-pointer select-none transition-colors hover:bg-sky-50/70 dark:hover:bg-sky-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-600 ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.midStart + mIdx))}`}
                            >
                              <div className="flex flex-col gap-0.5 text-left">
                                <span className="font-semibold text-[11.5px] text-slate-800 dark:text-slate-100 leading-tight truncate block">
                                  {act.title}
                                </span>
                                <div className="flex flex-wrap items-center gap-1 mt-0.5 text-[10px] font-semibold leading-tight">
                                  <span className="text-sky-700 dark:text-sky-400">UTS</span>
                                  {scopeShortLabel && (
                                    <>
                                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                                      <span
                                        title={scopeFullLabel}
                                        className={
                                          resolvedScope === 'akhir_semester'
                                            ? 'text-blue-700 dark:text-blue-300'
                                            : 'text-amber-700 dark:text-amber-300'
                                        }
                                      >
                                        {scopeShortLabel}
                                      </span>
                                    </>
                                  )}
                                </div>
                                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate block leading-tight mt-0.5">
                                  {dayDateLabel}
                                </span>
                                {!isLocked && isLateCap ? (
                                  <span className="text-[9.5px] font-mono font-semibold text-amber-700 dark:text-amber-400 truncate block leading-tight mt-0.5">
                                    H+{actPolicy.daysLate} · Maks {actPolicy.maxAllowedScore}
                                  </span>
                                ) : null}
                              </div>
                            </th>
                          );
                        })}

                        {visibleTableModel.visibleStandaloneSasActivities.map((act, saIdx) => {
                          const actPolicy = getActivityPolicy(act);
                          const isLocked = actPolicy.isLockedForTeacher;
                          const isLateCap =
                            actPolicy.maxAllowedScore !== null &&
                            actPolicy.maxAllowedScore < 100;
                          const dayDateLabel = `${getIndonesianDayName(act.date)}, ${formatShortDateId(act.date)}`;
                          const headerTooltip = isLocked
                            ? `${act.title} (${dayDateLabel}) · ${actPolicy.lockReasonTitle} — klik untuk detail & informasi`
                            : isLateCap
                              ? `${act.title} (${dayDateLabel}) · Terlambat ${actPolicy.daysLate} hari (Maks ${actPolicy.maxAllowedScore}) — klik untuk detail & edit nilai`
                              : `${act.title} (${dayDateLabel}) — klik untuk melihat detail & mengedit nilai`;
                          const isLastSas = saIdx === visibleTableModel.visibleStandaloneSasActivities.length - 1;
                          return (
                            <th
                              key={act.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => void openDetailModal(act)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  void openDetailModal(act);
                                }
                              }}
                              title={headerTooltip}
                              className={`py-2.5 px-2.5 min-w-[126px] max-w-[158px] w-[136px] ${isLastSas ? ACADEMIC_TABLE_TOKENS.groupSep : ''} align-top cursor-pointer select-none transition-colors hover:bg-amber-50/70 dark:hover:bg-amber-950/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-600 ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.standaloneSasStart + saIdx))}`}
                            >
                              <div className="flex flex-col gap-0.5 text-left">
                                <span className="font-semibold text-[11.5px] text-slate-800 dark:text-slate-100 leading-tight truncate block">
                                  {act.title}
                                </span>
                                <span className="text-[10px] font-medium text-amber-700 dark:text-amber-400 truncate block leading-tight">
                                  {act.activityType === 'Lain-lain' && act.customTypeLabel
                                    ? act.customTypeLabel
                                    : act.activityType}
                                  {' · '}Sumatif AS
                                </span>
                                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate block leading-tight mt-0.5">
                                  {dayDateLabel}
                                </span>
                                {!isLocked && isLateCap ? (
                                  <span className="text-[9.5px] font-mono font-semibold text-amber-700 dark:text-amber-400 truncate block leading-tight mt-0.5">
                                    H+{actPolicy.daysLate} · Maks {actPolicy.maxAllowedScore}
                                  </span>
                                ) : null}
                              </div>
                            </th>
                          );
                        })}

                        {visibleTableModel.visibleSemesterActivities.map((act, sIdx) => {
                          const actPolicy = getActivityPolicy(act);
                          const isLocked = actPolicy.isLockedForTeacher;
                          const isLateCap =
                            actPolicy.maxAllowedScore !== null &&
                            actPolicy.maxAllowedScore < 100;
                          const resolvedScope = resolveSumatifScope(act);
                          const scopeShortLabel = formatAssessmentCategoryLabel(
                            act.assessmentCategory || 'sumatif',
                            resolvedScope,
                            true,
                          );
                          const scopeFullLabel = formatAssessmentCategoryLabel(
                            act.assessmentCategory || 'sumatif',
                            resolvedScope,
                            false,
                          );
                          const dayDateLabel = `${getIndonesianDayName(act.date)}, ${formatShortDateId(act.date)}`;
                          const headerTooltip = isLocked
                            ? `${act.title} (${dayDateLabel}) · ${actPolicy.lockReasonTitle} — klik untuk detail & informasi`
                            : isLateCap
                              ? `${act.title} (${dayDateLabel}) · Terlambat ${actPolicy.daysLate} hari (Maks ${actPolicy.maxAllowedScore}) — klik untuk detail & edit nilai`
                              : `${act.title} (${dayDateLabel}) — klik untuk melihat detail & mengedit nilai`;
                          const isLastSem = sIdx === visibleTableModel.visibleSemesterActivities.length - 1;
                          return (
                            <th
                              key={act.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => void openDetailModal(act)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  void openDetailModal(act);
                                }
                              }}
                              title={headerTooltip}
                              className={`py-2.5 px-2.5 min-w-[122px] max-w-[148px] w-[130px] ${isLastSem ? ACADEMIC_TABLE_TOKENS.groupSep : ''} align-top cursor-pointer select-none transition-colors hover:bg-blue-50/70 dark:hover:bg-blue-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.semStart + sIdx))}`}
                            >
                              <div className="flex flex-col gap-0.5 text-left">
                                <span className="font-semibold text-[11.5px] text-slate-800 dark:text-slate-100 leading-tight truncate block">
                                  {act.title}
                                </span>
                                <div className="flex flex-wrap items-center gap-1 mt-0.5 text-[10px] font-semibold leading-tight">
                                  <span className="text-blue-700 dark:text-blue-400">UAS</span>
                                  {scopeShortLabel && (
                                    <>
                                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                                      <span
                                        title={scopeFullLabel}
                                        className={
                                          resolvedScope === 'lingkup_materi'
                                            ? 'text-amber-700 dark:text-amber-300'
                                            : 'text-blue-700 dark:text-blue-300'
                                        }
                                      >
                                        {scopeShortLabel}
                                      </span>
                                    </>
                                  )}
                                </div>
                                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate block leading-tight mt-0.5">
                                  {dayDateLabel}
                                </span>
                                {!isLocked && isLateCap ? (
                                  <span className="text-[9.5px] font-mono font-semibold text-amber-700 dark:text-amber-400 truncate block leading-tight mt-0.5">
                                    H+{actPolicy.daysLate} · Maks {actPolicy.maxAllowedScore}
                                  </span>
                                ) : null}
                              </div>
                            </th>
                          );
                        })}

                        {visibleTableModel.showSemRecap && (
                          <>
                            <th
                              className={`py-2.5 px-2.5 min-w-[96px] text-center font-semibold text-blue-800 dark:text-blue-300 bg-[#f3f8ff] dark:bg-[#101c2e] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.semRecapStart))}`}
                            >
                              {visibleTableModel.semRecapAvgLabel}
                            </th>
                            <th
                              className={`py-2.5 px-2.5 min-w-[108px] text-center font-semibold text-blue-800 dark:text-blue-300 bg-[#f3f8ff] dark:bg-[#101c2e] transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, colRanges.semRecapStart + 1))}`}
                            >
                              Status
                            </th>
                          </>
                        )}
                      </tr>
                    </thead>

                    <tbody>
                      {filteredStudents.map((stu, idx) => {
                        const stuScores = grades[stu.id] || {};
                        const stuMeta = gradeMeta[stu.id] || {};
                        const groupRecapAvg = computeAverage(
                          visibleTableModel.groupRecapActivities.map((a) => stuScores[a.id]),
                        );
                        const midAvg = computeAverage(
                          visibleTableModel.visibleMidActivities.map((a) => stuScores[a.id]),
                        );
                        const semAllActs = [
                          ...visibleTableModel.visibleStandaloneSasActivities,
                          ...visibleTableModel.visibleSemesterActivities,
                        ];
                        const semAvg = computeAverage(semAllActs.map((a) => stuScores[a.id]));
                        const semesterAvg =
                          gradeFilterMode === 'sumatif' &&
                          gradeSumatifScopeFilter === 'akhir_semester'
                            ? computeAverage(
                                [
                                  ...visibleTableModel.visibleMidActivities,
                                  ...semAllActs,
                                ].map((a) => stuScores[a.id]),
                              )
                            : computeSemesterAverage(midAvg, semAvg);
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
                              <div className="flex items-center gap-1.5 min-w-0">
                                <p
                                  title={
                                    pendingGradeStudentIds?.has(stu.id)
                                      ? `${stu.name} — Tersimpan sementara di perangkat, menunggu sinkronisasi`
                                      : stu.name
                                  }
                                  className="font-semibold text-slate-900 dark:text-slate-100 truncate leading-snug"
                                >
                                  {formatAdaptiveStudentName(stu.name, adaptiveNameTier)}
                                </p>
                                {pendingGradeStudentIds?.has(stu.id) && (
                                  <span
                                    title="Perubahan nilai tersimpan sementara di perangkat, menunggu sinkronisasi ke server"
                                    className="inline-flex items-center justify-center shrink-0 text-amber-500 dark:text-amber-400"
                                  >
                                    <CloudUpload className="w-3.5 h-3.5 animate-pulse" />
                                  </span>
                                )}
                              </div>
                              {stu.nis?.trim() && (
                                <p className="text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums truncate mt-0.5 leading-none">
                                  {stu.nis}
                                </p>
                              )}
                            </td>

                            {visibleTableModel.groups.map((grp) => {
                              const grpActs = grp.activities;
                              const grpAvg = computeAverage(grpActs.map((a) => stuScores[a.id]));
                              const grpStart = colRanges.groupRanges[grp.id]?.start ?? 2;
                              return (
                                <React.Fragment key={grp.id}>
                                  {grpActs.map((act, aIdx) => {
                                    const val = stuScores[act.id];
                                    const specialMeta = stuMeta[act.id];
                                    const colIdx = grpStart + aIdx;
                                    return (
                                      <td
                                        key={act.id}
                                        onClick={() => handleCellClick(idx, colIdx)}
                                        className={`py-2.5 px-2.5 text-center cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colIdx))}`}
                                      >
                                        <div className="inline-flex flex-col items-center gap-0.5">
                                          <span
                                            className={`inline-block min-w-[2.25rem] font-mono tabular-nums text-xs font-semibold ${
                                              typeof val === 'number'
                                                ? val >= kkm
                                                  ? 'text-slate-800 dark:text-slate-100'
                                                  : 'text-rose-700 dark:text-rose-400'
                                                : 'text-slate-300 dark:text-slate-600'
                                            }`}
                                          >
                                            {val === null || val === undefined ? '—' : val}
                                          </span>
                                          {renderSpecialGradeBadge(specialMeta, 'table')}
                                        </div>
                                      </td>
                                    );
                                  })}
                                  <td
                                    onClick={() => handleCellClick(idx, grpStart + grpActs.length)}
                                    className={`py-2.5 px-2.5 text-center font-mono tabular-nums text-xs font-bold text-slate-800 dark:text-slate-200 bg-slate-50/55 dark:bg-slate-800/20 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, grpStart + grpActs.length))}`}
                                  >
                                    {grpAvg !== null ? grpAvg : '—'}
                                  </td>
                                  <td
                                    onClick={() =>
                                      handleCellClick(idx, grpStart + grpActs.length + 1)
                                    }
                                    className={`py-2.5 px-2.5 text-center ${ACADEMIC_TABLE_TOKENS.groupSep} bg-slate-50/55 dark:bg-slate-800/20 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, grpStart + grpActs.length + 1))}`}
                                  >
                                    {renderKetuntasan(grpAvg)}
                                  </td>
                                </React.Fragment>
                              );
                            })}

                            {visibleTableModel.showGroupRecap && (
                              <>
                                <td
                                  onClick={() => handleCellClick(idx, colRanges.dailyRecapStart)}
                                  className={`py-2.5 px-2.5 text-center font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-slate-100 bg-slate-50/55 dark:bg-slate-800/20 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colRanges.dailyRecapStart))}`}
                                >
                                  {groupRecapAvg !== null ? groupRecapAvg : '—'}
                                </td>
                                <td
                                  onClick={() =>
                                    handleCellClick(idx, colRanges.dailyRecapStart + 1)
                                  }
                                  className={`py-2.5 px-2.5 text-center ${ACADEMIC_TABLE_TOKENS.groupSep} bg-slate-50/55 dark:bg-slate-800/20 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colRanges.dailyRecapStart + 1))}`}
                                >
                                  {renderKetuntasan(groupRecapAvg)}
                                </td>
                              </>
                            )}

                            {visibleTableModel.visibleMidActivities.map((act, mIdx) => {
                              const val = stuScores[act.id];
                              const specialMeta = stuMeta[act.id];
                              const colIdx = colRanges.midStart + mIdx;
                              const isLastMid = mIdx === visibleTableModel.visibleMidActivities.length - 1;
                              return (
                                <td
                                  key={act.id}
                                  onClick={() => handleCellClick(idx, colIdx)}
                                  className={`py-2.5 px-2.5 ${isLastMid ? ACADEMIC_TABLE_TOKENS.groupSep : ''} text-center cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colIdx))}`}
                                >
                                  <div className="inline-flex flex-col items-center gap-0.5">
                                    <span
                                      className={`inline-block min-w-[2.25rem] font-mono tabular-nums text-xs font-semibold ${
                                        typeof val === 'number'
                                          ? val >= kkm
                                            ? 'text-slate-800 dark:text-slate-100'
                                            : 'text-rose-700 dark:text-rose-400'
                                          : 'text-slate-300 dark:text-slate-600'
                                      }`}
                                    >
                                      {val === null || val === undefined ? '—' : val}
                                    </span>
                                    {renderSpecialGradeBadge(specialMeta, 'table')}
                                  </div>
                                </td>
                              );
                            })}

                            {visibleTableModel.visibleStandaloneSasActivities.map((act, saIdx) => {
                              const val = stuScores[act.id];
                              const specialMeta = stuMeta[act.id];
                              const colIdx = colRanges.standaloneSasStart + saIdx;
                              const isLastSas = saIdx === visibleTableModel.visibleStandaloneSasActivities.length - 1;
                              return (
                                <td
                                  key={act.id}
                                  onClick={() => handleCellClick(idx, colIdx)}
                                  className={`py-2.5 px-2.5 ${isLastSas ? ACADEMIC_TABLE_TOKENS.groupSep : ''} text-center cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colIdx))}`}
                                >
                                  <div className="inline-flex flex-col items-center gap-0.5">
                                    <span
                                      className={`inline-block min-w-[2.25rem] font-mono tabular-nums text-xs font-semibold ${
                                        typeof val === 'number'
                                          ? val >= kkm
                                            ? 'text-slate-800 dark:text-slate-100'
                                            : 'text-rose-700 dark:text-rose-400'
                                          : 'text-slate-300 dark:text-slate-600'
                                      }`}
                                    >
                                      {val === null || val === undefined ? '—' : val}
                                    </span>
                                    {renderSpecialGradeBadge(specialMeta, 'table')}
                                  </div>
                                </td>
                              );
                            })}

                            {visibleTableModel.visibleSemesterActivities.map((act, sIdx) => {
                              const val = stuScores[act.id];
                              const specialMeta = stuMeta[act.id];
                              const colIdx = colRanges.semStart + sIdx;
                              const isLastSem = sIdx === visibleTableModel.visibleSemesterActivities.length - 1;
                              return (
                                <td
                                  key={act.id}
                                  onClick={() => handleCellClick(idx, colIdx)}
                                  className={`py-2.5 px-2.5 ${isLastSem ? ACADEMIC_TABLE_TOKENS.groupSep : ''} text-center cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colIdx))}`}
                                >
                                  <div className="inline-flex flex-col items-center gap-0.5">
                                    <span
                                      className={`inline-block min-w-[2.25rem] font-mono tabular-nums text-xs font-semibold ${
                                        typeof val === 'number'
                                          ? val >= kkm
                                            ? 'text-slate-800 dark:text-slate-100'
                                            : 'text-rose-700 dark:text-rose-400'
                                          : 'text-slate-300 dark:text-slate-600'
                                      }`}
                                    >
                                      {val === null || val === undefined ? '—' : val}
                                    </span>
                                    {renderSpecialGradeBadge(specialMeta, 'table')}
                                  </div>
                                </td>
                              );
                            })}

                            {visibleTableModel.showSemRecap && (
                              <>
                                <td
                                  onClick={() => handleCellClick(idx, colRanges.semRecapStart)}
                                  className={`py-2.5 px-2.5 text-center font-mono tabular-nums text-xs font-bold text-blue-900 dark:text-blue-200 bg-blue-50/35 dark:bg-blue-950/20 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colRanges.semRecapStart))}`}
                                >
                                  {semesterAvg !== null ? semesterAvg : '—'}
                                </td>
                                <td
                                  onClick={() =>
                                    handleCellClick(idx, colRanges.semRecapStart + 1)
                                  }
                                  className={`py-2.5 px-2.5 text-center bg-blue-50/35 dark:bg-blue-950/20 cursor-pointer select-none transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, colRanges.semRecapStart + 1))}`}
                                >
                                  {renderKetuntasan(semesterAvg)}
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </AcademicTableViewport>
              )}
            </AcademicTableCard>
          );
        }}
        />
      )}

      {/* Modal Tambah/Edit Bab */}
      <AnimatePresence>
        {chapterModalOpen && (
          <ModalOverlay
            key="grade-chapter-modal"
            onBackdropClick={
              savingChapter
                ? undefined
                : () => {
                    setChapterModalOpen(false);
                    setPendingPromoteActivity(null);
                    setChapterSaveError(null);
                  }
            }
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  {editingChapter ? (
                    <Edit3 className="w-4 h-4" />
                  ) : (
                    <FolderPlus className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {editingChapter ? 'Edit Bab & Tujuan Pembelajaran' : 'Tambah Bab Baru'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Atur nama Bab dan daftar tujuan pembelajaran mata pelajaran.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setChapterModalOpen(false);
                  setPendingPromoteActivity(null);
                  setChapterSaveError(null);
                }}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveChapter} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
              {!editingChapter && pendingPromoteActivity && (
                <div className="px-3.5 py-2.5 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                    Saat Bab baru ini disimpan, asesmen terakhir pada{' '}
                    <strong>{formatBabText(pendingPromoteActivity.chapter.title)}</strong> ({' '}
                    <strong>{pendingPromoteActivity.activity.title}</strong> ) akan otomatis diubah menjadi{' '}
                    <strong>Sumatif Lingkup Materi</strong>.
                  </p>
                </div>
              )}
              {chapterSaveError && (
                <div className="px-3.5 py-2.5 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/80 dark:bg-rose-950/35 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <p className="text-xs font-medium text-rose-800 dark:text-rose-200 leading-relaxed">
                    {chapterSaveError}
                  </p>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Nama Bab <span className="text-rose-600 dark:text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.chapterTitleMax}
                  value={chapterTitle}
                  onChange={(e) => {
                    setChapterTitle(e.target.value);
                    if (chapterSaveError) setChapterSaveError(null);
                  }}
                  placeholder="Contoh: Bab 1: Aljabar Linear"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-semibold">
                    Tujuan Pembelajaran Bab <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <span
                    className={`text-[11px] font-semibold ${
                      parseLearningObjectives(chapterObjective).length > 0
                        ? 'text-teal-700 dark:text-teal-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {parseLearningObjectives(chapterObjective).length > 0
                      ? `${parseLearningObjectives(chapterObjective).length} TP terisi`
                      : 'Wajib minimal 1 TP'}
                  </span>
                </div>
                <textarea
                  rows={4}
                  required
                  maxLength={FIELD_LIMITS.learningObjectiveMax}
                  value={chapterObjective}
                  onChange={(e) => {
                    setChapterObjective(e.target.value);
                    if (chapterSaveError) setChapterSaveError(null);
                  }}
                  placeholder="Tuliskan minimal 1 tujuan pembelajaran (1 baris = 1 poin TP)..."
                  className={`w-full p-3.5 text-sm rounded-xl border bg-white dark:bg-slate-950 ${
                    chapterSaveError && parseLearningObjectives(chapterObjective).length === 0
                      ? 'border-rose-400 dark:border-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-500/30'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Wajib diisi minimal 1 poin tujuan pembelajaran. Gunakan baris baru (Enter) untuk menambahkan poin TP ke-2 dan seterusnya.
                </p>
              </div>
              </div>
              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setChapterModalOpen(false);
                    setPendingPromoteActivity(null);
                    setChapterSaveError(null);
                  }}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    savingChapter ||
                    !chapterTitle.trim() ||
                    /:\s*$/.test(chapterTitle.trim()) ||
                    parseLearningObjectives(chapterObjective).length === 0
                  }
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-teal-700 disabled:hover:border-teal-700 text-white text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  {savingChapter ? 'Menyimpan...' : 'Simpan Bab'}
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Tambah/Edit Aktivitas */}
      <AnimatePresence>
        {activityModalOpen && (
          <ModalOverlay
            key="grade-activity-modal"
            onBackdropClick={savingActivity ? undefined : () => setActivityModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  {editingActivity ? (
                    <Edit3 className="w-4 h-4" />
                  ) : (
                    <ClipboardList className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {editingActivity
                      ? 'Edit Kolom Penilaian'
                      : actCategory === 'mid_semester'
                        ? 'Tambah Kolom Mid Semester'
                        : actCategory === 'semester'
                          ? 'Tambah Kolom Semester'
                          : 'Tambah Aktivitas Pembelajaran'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Lengkapi detail kolom nilai, tanggal pelaksanaan, catatan, dan dokumentasi.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActivityModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveActivity} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
              {/* Kategori Penilaian: Formatif / Sumatif */}
              {(() => {
                const isStandaloneSasDraft =
                  actCategory === 'chapter_activity' &&
                  actAssessmentCategory === 'sumatif' &&
                  actSumatifScope === 'akhir_semester';
                const requiresChapterForDraft =
                  actCategory === 'chapter_activity' && !isStandaloneSasDraft;

                return (
                  <>
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">
                          Kategori Penilaian
                        </label>
                        <AdaptiveTabGroup
                          layoutGroupId={`assessment-cat-${assessmentSwitchGroupId}`}
                          ariaLabel="Kategori Penilaian"
                          variant="surface"
                          fullWidth
                          value={actAssessmentCategory}
                          onChange={(next) => {
                            setActAssessmentCategory(next);
                            if (actCategory === 'chapter_activity') {
                              const topType =
                                next === 'sumatif'
                                  ? SUMATIF_CHAPTER_ACTIVITY_TYPES[0]
                                  : CHAPTER_ACTIVITY_TYPES[0];
                              setActType(topType);
                              if (topType !== 'Lain-lain') {
                                setActCustomType('');
                              }
                              if (next === 'formatif') {
                                const fallbackChId = actChapterId || latestChapterId;
                                if (!actChapterId && fallbackChId) {
                                  handleModalChapterChange(fallbackChId);
                                }
                                if (
                                  !editingActivity &&
                                  /^Sumatif Akhir Semester \d+$/i.test(actTitle.trim())
                                ) {
                                  setActTitle(computeNextAssessmentTitle(fallbackChId));
                                }
                              }
                            }
                          }}
                          items={[
                            { id: 'formatif', label: 'Formatif', icon: ClipboardList, tone: 'sky' },
                            { id: 'sumatif', label: 'Sumatif', icon: Award, tone: 'amber' },
                          ]}
                        />
                        {actAssessmentCategory === 'formatif' && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                            Formatif: asesmen proses &amp; umpan balik belajar harian di dalam Bab.
                          </p>
                        )}
                      </div>

                      {actAssessmentCategory === 'sumatif' && (
                        <div>
                          <label className="block text-xs font-semibold mb-1.5">
                            Opsi Penilaian Sumatif
                          </label>
                          <AdaptiveTabGroup
                            layoutGroupId={`sumatif-scope-${sumatifScopeSwitchGroupId}`}
                            ariaLabel="Opsi Penilaian Sumatif"
                            variant="surface"
                            fullWidth
                            value={actSumatifScope}
                            onChange={(nextScope) => {
                              setActSumatifScope(nextScope);
                              if (actCategory === 'chapter_activity') {
                                if (nextScope === 'akhir_semester') {
                                  if (
                                    !editingActivity &&
                                    (!actTitle.trim() || /^Asesmen\s+\d+$/i.test(actTitle.trim()))
                                  ) {
                                    setActTitle(
                                      `Sumatif Akhir Semester ${standaloneSumatifAsActivities.length + 1}`,
                                    );
                                  }
                                } else {
                                  const fallbackChId = actChapterId || latestChapterId;
                                  if (!actChapterId && fallbackChId) {
                                    handleModalChapterChange(fallbackChId);
                                  }
                                  if (
                                    !editingActivity &&
                                    /^Sumatif Akhir Semester \d+$/i.test(actTitle.trim())
                                  ) {
                                    setActTitle(computeNextAssessmentTitle(fallbackChId));
                                  }
                                }
                              }
                            }}
                            items={[
                              {
                                id: 'lingkup_materi',
                                label: 'Sumatif Lingkup Materi',
                                icon: BookOpen,
                                tone: 'teal',
                              },
                              {
                                id: 'akhir_semester',
                                label: 'Sumatif Akhir Semester',
                                icon: GraduationCap,
                                tone: 'blue',
                              },
                            ]}
                          />
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                            {actCategory === 'mid_semester'
                              ? actSumatifScope === 'lingkup_materi'
                                ? 'Mid Semester (UTS) dikelompokkan sebagai Sumatif Lingkup Materi untuk mengukur ketercapaian materi yang telah dipelajari hingga tengah semester.'
                                : 'Mid Semester (UTS) dikelompokkan sebagai Sumatif Akhir Semester untuk penilaian capaian komprehensif semester berjalan.'
                              : actCategory === 'semester'
                                ? actSumatifScope === 'akhir_semester'
                                  ? 'Semester (UAS) dikelompokkan sebagai Sumatif Akhir Semester untuk mengukur ketercapaian seluruh lingkup materi dalam satu semester.'
                                  : 'Semester (UAS) dikelompokkan sebagai Sumatif Lingkup Materi untuk melengkapi penilaian capaian lingkup materi.'
                                : actSumatifScope === 'lingkup_materi'
                                  ? 'Sumatif Lingkup Materi: asesmen untuk mengukur ketercapaian tujuan pembelajaran setelah menyelesaikan satu Bab atau lingkup materi.'
                                  : 'Sumatif Akhir Semester: asesmen menyeluruh di akhir semester untuk mengukur capaian seluruh materi tanpa terikat pada satu Bab tertentu.'}
                          </p>
                        </div>
                      )}
                    </div>

                    {requiresChapterForDraft && (
                      <>
                        <div>
                          <label className="block text-xs font-semibold mb-1.5">Pilih Bab</label>
                          {chapters.length === 0 ? (
                            <div className="px-3.5 py-2.5 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                              Belum ada Bab pada mata pelajaran ini. Tambahkan Bab terlebih dahulu, atau pilih <strong>Sumatif → Sumatif Akhir Semester</strong> untuk asesmen yang berdiri sendiri tanpa Bab.
                            </div>
                          ) : (
                            <SeamlessSelect
                              ariaLabel="Pilih Bab"
                              value={actChapterId}
                              onChange={handleModalChapterChange}
                              placeholder="Pilih Bab"
                              options={chapters.map((ch) => ({
                                value: ch.id,
                                label: formatBabText(ch.title),
                              }))}
                            />
                          )}
                        </div>

                        {/* Tujuan Pembelajaran (TP) Terkait */}
                        {chapters.length > 0 && (
                          <div>
                            <label className="block text-xs font-semibold mb-1.5">
                              Tujuan Pembelajaran (TP) Terkait
                            </label>
                            {selectedModalChapterObjectives.length === 0 ? (
                              <div className="px-3 py-2.5 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500 dark:text-slate-400">
                                Bab ini belum memiliki Tujuan Pembelajaran (TP). Tambahkan TP pada pengaturan Bab agar dapat ditautkan.
                              </div>
                            ) : selectedModalChapterObjectives.length === 1 ? (
                              <div className="px-3.5 py-2.5 rounded-xl border border-teal-200 dark:border-teal-800/80 bg-teal-50/60 dark:bg-teal-950/30 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-teal-800 dark:text-teal-300">
                                    <Target className="w-3.5 h-3.5 shrink-0" />
                                    TP 1
                                  </span>
                                  <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-md bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-200">
                                    Terpilih Otomatis
                                  </span>
                                </div>
                                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                                  {selectedModalChapterObjectives[0]}
                                </p>
                              </div>
                            ) : (
                              <SeamlessSelect
                                ariaLabel="Tujuan Pembelajaran Terkait"
                                value={String(
                                  actObjectiveIndex !== null &&
                                    actObjectiveIndex >= 0 &&
                                    actObjectiveIndex < selectedModalChapterObjectives.length
                                    ? actObjectiveIndex
                                    : 0,
                                )}
                                onChange={(val) => {
                                  const parsed = Number(val);
                                  setActObjectiveIndex(Number.isFinite(parsed) ? parsed : 0);
                                }}
                                placeholder="Pilih Tujuan Pembelajaran (TP)"
                                options={selectedModalChapterObjectives.map((tp, idx) => ({
                                  value: String(idx),
                                  label: `TP ${idx + 1} — ${tp.length > 72 ? `${tp.slice(0, 72)}…` : tp}`,
                                  sublabel: tp.length > 72 ? tp : undefined,
                                }))}
                              />
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </>
                );
              })()}

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Judul Aktivitas / Kolom Nilai
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.activityTitleMax}
                  value={actTitle}
                  onChange={(e) => setActTitle(e.target.value)}
                  placeholder="Misal: Asesmen 1, Kuis Persamaan, Praktikum"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    Tanggal ({getIndonesianDayName(actDate)})
                  </label>
                  <input
                    type="date"
                    required
                    value={actDate}
                    onChange={(e) => setActDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>

                {actCategory === 'chapter_activity' && (
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Jenis Aktivitas</label>
                    <SeamlessSelect
                      ariaLabel="Jenis Aktivitas"
                      value={actType}
                      onChange={(val) => setActType(val as ActivityType)}
                      options={(actAssessmentCategory === 'sumatif'
                        ? SUMATIF_CHAPTER_ACTIVITY_TYPES
                        : CHAPTER_ACTIVITY_TYPES
                      ).map((type) => ({
                        value: type,
                        label: type,
                      }))}
                    />
                  </div>
                )}
              </div>

              {actCategory === 'chapter_activity' && actType === 'Lain-lain' && (
                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    Keterangan Jenis Aktivitas Lainnya
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.customTypeMax}
                    value={actCustomType}
                    onChange={(e) => setActCustomType(e.target.value)}
                    placeholder="Contoh: Proyek Portofolio, Presentasi"
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Dokumentasi Aktivitas (Teks / Catatan)
                </label>
                <textarea
                  rows={3}
                  maxLength={FIELD_LIMITS.docTextBriefMax}
                  value={actDocText}
                  onChange={(e) => setActDocText(e.target.value)}
                  placeholder="Catatan pelaksanaan aktivitas, rubrik singkat, atau deskripsi asesmen..."
                  className="w-full p-3.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold">
                    Dokumentasi Foto (Opsional · Maks. 5 MB)
                  </label>
                  <span className="text-[10.5px] text-teal-700 dark:text-teal-400 font-medium">
                    Kompresi otomatis ke ratusan KB
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                    <Camera className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    {compressingPhoto ? 'Mengompres Foto...' : 'Pilih / Ambil Foto'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoSelect}
                      className="hidden"
                    />
                  </label>
                  {(actPhotoDataUrl || (actExistingPhotoUrl && !actPhotoRemoved)) && (
                    <button
                      type="button"
                      onClick={() =>
                        requestDelete({
                          key: `photo:${editingActivity?.id || 'draft'}`,
                          title: 'Menghapus Foto Dokumentasi',
                          targetLabel: actTitle.trim() || editingActivity?.title || 'Foto Dokumentasi Aktivitas',
                          description: 'Foto lampiran akan dihapus dari aktivitas penilaian ini.',
                          onConfirm: async () => {
                            setActPhotoDataUrl('');
                            actExistingPhotoRevokeRef.current?.();
                            actExistingPhotoRevokeRef.current = null;
                            setActExistingPhotoUrl('');
                            setActPhotoResult(null);
                            setActPhotoRemoved(true);
                          },
                        })
                      }
                      className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
                    >
                      Hapus Foto
                    </button>
                  )}
                </div>
                {actPhotoError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                    {actPhotoError}
                  </p>
                )}
                {actPhotoResult && (
                  <div className="p-2.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-teal-900 dark:text-teal-200">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Sparkles className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                      {actPhotoResult.method} ({actPhotoResult.width}×{actPhotoResult.height}px)
                    </span>
                    <span className="font-mono tabular-nums font-bold">
                      {formatBytesId(actPhotoResult.originalBytes)} → {formatBytesId(actPhotoResult.compressedBytes)}
                      {actPhotoResult.savedBytes > 0
                        ? ` (hemat ${actPhotoResult.savedPercent}%)`
                        : ' (sudah optimal)'}
                    </span>
                  </div>
                )}
                {(actPhotoDataUrl || (actExistingPhotoUrl && !actPhotoRemoved)) && (
                  <div className="mt-2 relative inline-block group">
                    <img
                      src={actPhotoDataUrl || actExistingPhotoUrl}
                      alt="Pratinjau dokumentasi aktivitas"
                      onClick={() =>
                        handleOpenImagePreview(
                          actPhotoDataUrl || actExistingPhotoUrl,
                          actPhotoResult?.fileName || `Foto · ${actTitle.trim() || 'Dokumentasi'}`,
                          {
                            originalSize: actPhotoResult?.originalBytes,
                            storedSize: actPhotoResult?.compressedBytes,
                            subtitle: actPhotoResult
                              ? `${actPhotoResult.width}×${actPhotoResult.height}px`
                              : 'Pratinjau foto',
                          },
                        )
                      }
                      className="max-h-44 rounded-xl border border-slate-200 dark:border-slate-700 object-contain cursor-zoom-in"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenImagePreview(
                          actPhotoDataUrl || actExistingPhotoUrl,
                          actPhotoResult?.fileName || `Foto · ${actTitle.trim() || 'Dokumentasi'}`,
                          {
                            originalSize: actPhotoResult?.originalBytes,
                            storedSize: actPhotoResult?.compressedBytes,
                            subtitle: actPhotoResult
                              ? `${actPhotoResult.width}×${actPhotoResult.height}px`
                              : 'Pratinjau foto',
                          },
                        )
                      }
                      className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 text-[11px] font-semibold text-teal-700 dark:text-teal-300 cursor-pointer"
                    >
                      <Maximize2 className="w-3 h-3" />
                      Buka Pratinjau Foto
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold">
                    Lampiran File Dokumen (Opsional · Maks. 2 MB)
                  </label>
                  <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                    PDF, Word, Excel, PPT, TXT, CSV
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                    <Paperclip className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    {preparingDocFile ? 'Memproses Dokumen...' : 'Pilih File Dokumen'}
                    <input
                      type="file"
                      accept={ACCEPTED_DOCUMENT_INPUT}
                      onChange={handleDocFileSelect}
                      className="hidden"
                    />
                  </label>
                  {(actDocFileDraft || (actExistingDocMeta && !actDocFileRemoved)) && (
                    <button
                      type="button"
                      onClick={() =>
                        requestDelete({
                          key: `docfile:${editingActivity?.id || 'draft'}`,
                          title: 'Menghapus File Dokumen',
                          targetLabel:
                            actDocFileDraft?.fileName ||
                            actExistingDocMeta?.fileName ||
                            'Lampiran Dokumen',
                          description: 'File dokumen lampiran akan dihapus dari aktivitas pembelajaran ini.',
                          onConfirm: async () => {
                            setActDocFileDraft(null);
                            setActExistingDocMeta(null);
                            setActDocFileRemoved(true);
                          },
                        })
                      }
                      className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
                    >
                      Hapus Dokumen
                    </button>
                  )}
                </div>
                {actDocFileError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                    {actDocFileError}
                  </p>
                )}
                {actDocFileDraft ? (
                  <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100 truncate">
                        <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="truncate">{actDocFileDraft.fileName}</span>
                      </span>
                      <span className="font-mono text-[11px] font-bold text-indigo-700 dark:text-indigo-300 shrink-0">
                        {formatBytesId(actDocFileDraft.originalBytes)} → {formatBytesId(actDocFileDraft.storedBytes)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-indigo-800 dark:text-indigo-300">
                        {actDocFileDraft.method}
                        {actDocFileDraft.savedBytes > 0
                          ? ` · Hemat ${formatBytesId(actDocFileDraft.savedBytes)} (${actDocFileDraft.savedPercent}%)`
                          : ' · Siap disimpan privat'}
                      </p>
                      <button
                        type="button"
                        disabled={openingDocPreview}
                        onClick={() => void handleOpenDraftDocPreview(actDocFileDraft)}
                        className="min-h-[30px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {openingDocPreview ? 'Membuka...' : 'Pratinjau Dokumen'}
                      </button>
                    </div>
                  </div>
                ) : actExistingDocMeta && !actDocFileRemoved ? (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200 truncate">
                      <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span className="truncate">{actExistingDocMeta.fileName}</span>
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {actExistingDocMeta.storageProvider === 'cloudinary' ? 'Privat · ' : ''}
                        {formatBytesId(actExistingDocMeta.storedSize || actExistingDocMeta.originalSize)}
                      </span>
                      <button
                        type="button"
                        disabled={openingDocPreview}
                        onClick={() => void handleOpenEditingExistingDocPreview()}
                        className="min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        {openingDocPreview ? 'Membuka...' : 'Pratinjau'}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Lampiran Tautan / Halaman Web */}
              <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="act-link-url-input"
                    className="block text-xs font-semibold"
                  >
                    Lampiran Tautan / Halaman Web (Opsional)
                  </label>
                  <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                    Kartu pratinjau · Buka di tab baru
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="act-link-url-input"
                      type="url"
                      value={actLinkInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setActLinkInput(val);
                        setActLinkError(null);
                        if (!val.trim()) {
                          setActLinkPreview(null);
                          if (editingActivity?.hasLink) setActLinkRemoved(true);
                        } else {
                          setActLinkRemoved(false);
                        }
                      }}
                      onPaste={(e) => {
                        const pasted = e.clipboardData.getData('text');
                        if (pasted && normalizeHttpUrl(pasted)) {
                          setTimeout(() => {
                            void handleLoadLinkPreview(pasted);
                          }, 30);
                        }
                      }}
                      onBlur={() => {
                        if (actLinkInput.trim() && (!actLinkPreview || actLinkPreview.url !== normalizeHttpUrl(actLinkInput))) {
                          void handleLoadLinkPreview();
                        }
                      }}
                      placeholder="https://contoh.com/materi-atau-asesmen"
                      className="w-full min-h-[42px] pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={fetchingLinkPreview || !actLinkInput.trim()}
                    onClick={() => void handleLoadLinkPreview()}
                    className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-semibold text-teal-700 dark:text-teal-300 cursor-pointer shrink-0"
                  >
                    {fetchingLinkPreview ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Memuat...
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Pratinjau Tautan
                      </>
                    )}
                  </button>
                </div>

                {actLinkError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                    {actLinkError}
                  </p>
                )}

                {fetchingLinkPreview && (
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-4 h-4 text-teal-600 animate-spin shrink-0" />
                    <span>Mengambil judul, deskripsi, dan gambar pratinjau tautan...</span>
                  </div>
                )}

                {!fetchingLinkPreview && actLinkPreview && !actLinkRemoved && (
                  <LinkPreviewCard
                    url={actLinkPreview.url}
                    title={actLinkPreview.title}
                    description={actLinkPreview.description}
                    image={actLinkPreview.image}
                    siteName={actLinkPreview.siteName}
                    compact
                    onRemove={() => {
                      setActLinkInput('');
                      setActLinkPreview(null);
                      setActLinkRemoved(true);
                      setActLinkError(null);
                    }}
                  />
                )}
              </div>

              {actSaveError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-medium">
                  {actSaveError}
                </div>
              )}

              </div>

              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActivityModalOpen(false)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingActivity || compressingPhoto || preparingDocFile || fetchingLinkPreview}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {savingActivity ? 'Menyimpan...' : 'Simpan Kolom'}
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Tujuan Pembelajaran Bab */}
      <AnimatePresence>
        {objectiveViewerChapter && (
          <ModalOverlay
            key="grade-objective-modal"
            onBackdropClick={() => setObjectiveViewerChapter(null)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <Target className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight break-words">
                    {formatBabText(objectiveViewerChapter.title)}
                  </h3>
                  <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 mt-0.5 truncate">
                    Tujuan Pembelajaran Bab · {subject.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setObjectiveViewerChapter(null)}
                aria-label="Tutup"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div
              data-popup-scroll="true"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5"
            >
              {(() => {
                const tpList = parseLearningObjectives(
                  objectiveViewerChapter.learningObjective,
                );
                if (tpList.length === 0) {
                  return (
                    <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                      Belum ada tujuan pembelajaran yang dicatat untuk Bab ini.
                    </p>
                  );
                }
                return (
                  <ol className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
                    {tpList.map((tp, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800"
                      >
                        <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-400 shrink-0 min-w-[1.5rem] pt-0.5">
                          {idx + 1}.
                        </span>
                        <span className="leading-relaxed">{tp}</span>
                      </li>
                    ))}
                  </ol>
                );
              })()}
            </div>
            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setObjectiveViewerChapter(null)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Tutup
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Dokumentasi Aktivitas */}
      <AnimatePresence>
        {docModalActivity && (
          <ModalOverlay
            key="grade-doc-modal"
            onBackdropClick={() => setDocModalActivity(null)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight break-words">
                    {docModalActivity.title}
                  </h3>
                  <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 mt-0.5 truncate">
                    {docModalActivity.activityType === 'Lain-lain' && docModalActivity.customTypeLabel
                      ? docModalActivity.customTypeLabel
                      : docModalActivity.activityType}{' '}
                    · {docModalActivity.dayName}, {formatShortDateId(docModalActivity.date)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDocModalActivity(null)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              data-popup-scroll="true"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5"
            >
              {loadingDoc ? (
                <DetailSkeleton variant="media" />
              ) : (
                <div className="space-y-4">
                  {docPhotoUrl && (
                    <div className="space-y-1.5">
                      <div className="relative group">
                        <img
                          src={docPhotoUrl}
                          alt={`Dokumentasi ${docModalActivity.title}`}
                          onClick={() =>
                            handleOpenImagePreview(docPhotoUrl, `Foto · ${docModalActivity.title}`, {
                              originalSize: docDetails?.docPhotoOriginalSize,
                              storedSize: docDetails?.docPhotoCompressedSize,
                              storageProvider: docDetails?.docPhotoStorageProvider,
                            })
                          }
                          className="w-full max-h-80 object-contain rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-zoom-in"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenImagePreview(docPhotoUrl, `Foto · ${docModalActivity.title}`, {
                              originalSize: docDetails?.docPhotoOriginalSize,
                              storedSize: docDetails?.docPhotoCompressedSize,
                              storageProvider: docDetails?.docPhotoStorageProvider,
                            })
                          }
                          className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-900 text-white text-[11px] font-semibold shadow-sm backdrop-blur-xs cursor-pointer"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                          Perbesar Foto
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          {docDetails?.docPhotoStorageProvider === 'cloudinary' && (
                            <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold">
                              <Lock className="w-3 h-3" />
                              Foto Privat · Cloudinary
                            </span>
                          )}
                          {(docDetails?.docPhotoCompressedSize || 0) > 0 && (
                            <span className="font-mono">
                              Foto terkompresi: {formatBytesId(docDetails?.docPhotoCompressedSize || 0)}
                              {(docDetails?.docPhotoOriginalSize || 0) > (docDetails?.docPhotoCompressedSize || 0)
                                ? ` (dari ${formatBytesId(docDetails?.docPhotoOriginalSize || 0)})`
                                : ''}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={removingAttachment}
                          onClick={() => handleRemoveActivityAttachment(docModalActivity, 'photo')}
                          className="min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                          Hapus Foto
                        </button>
                      </div>
                    </div>
                  )}
                  {hasAttachedDocument(docDetails) && docDetails && (
                    <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 space-y-2.5">
                      <div className="min-w-0">
                        <button
                          type="button"
                          disabled={openingDocPreview || downloadingDoc || removingAttachment}
                          onClick={() => void handleOpenAttachedDocPreview(docModalActivity, docDetails)}
                          className="text-left text-xs font-bold text-slate-900 dark:text-slate-100 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-1.5 max-w-full cursor-pointer"
                        >
                          <Paperclip className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          <span className="truncate underline-offset-2 hover:underline">{docDetails.docFileName}</span>
                        </button>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono">
                            Tersimpan: {formatBytesId(docDetails.docFileStoredSize || docDetails.docFileOriginalSize || 0)}
                            {(docDetails.docFileOriginalSize || 0) > (docDetails.docFileStoredSize || 0)
                              ? ` (asli ${formatBytesId(docDetails.docFileOriginalSize || 0)})`
                              : ''}
                          </span>
                          {docDetails.docFileStorageProvider === 'cloudinary' && (
                            <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold">
                              <Lock className="w-3 h-3" />
                              Privat · Cloudinary
                            </span>
                          )}
                          {docDetails.docFileEncoding === 'gzip' && (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              Dekompresi GZIP otomatis
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={openingDocPreview || downloadingDoc || removingAttachment}
                          onClick={() => void handleOpenAttachedDocPreview(docModalActivity, docDetails)}
                          className="min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {openingDocPreview ? 'Membuka Pratinjau...' : 'Buka Pratinjau'}
                        </button>
                        <button
                          type="button"
                          disabled={downloadingDoc || openingDocPreview || removingAttachment}
                          onClick={() => void handleDownloadAttachedDoc(docModalActivity, docDetails)}
                          className="min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/60 disabled:opacity-50 text-indigo-700 dark:text-indigo-300 text-xs font-semibold cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {downloadingDoc ? 'Mengunduh...' : 'Unduh'}
                        </button>
                        <button
                          type="button"
                          disabled={removingAttachment || openingDocPreview || downloadingDoc}
                          onClick={() =>
                            handleRemoveActivityAttachment(
                              docModalActivity,
                              'document',
                              docDetails.docFileName,
                            )
                          }
                          className="min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/70 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus Dokumen
                        </button>
                      </div>
                    </div>
                  )}
                  {docDetails?.docLinkUrl && isSafeHttpUrl(docDetails.docLinkUrl) && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                        Tautan Halaman Web
                      </p>
                      <LinkPreviewCard
                        url={docDetails.docLinkUrl}
                        title={docDetails.docLinkTitle}
                        description={docDetails.docLinkDescription}
                        image={docDetails.docLinkImage}
                        siteName={docDetails.docLinkSiteName}
                        removing={removingAttachment}
                        onRemove={() =>
                          handleRemoveActivityAttachment(
                            docModalActivity,
                            'link',
                            docDetails.docLinkTitle || docDetails.docLinkUrl,
                          )
                        }
                      />
                    </div>
                  )}
                  {docActionError && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                      {docActionError}
                    </p>
                  )}
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs font-semibold text-slate-500 mb-1">
                      Catatan Dokumentasi
                    </p>
                    <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                      {docDetails?.docText || docModalActivity.docText || 'Tidak ada catatan teks.'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-between gap-2">
              <div className="min-w-0">
                {docPhotoUrl && hasAttachedDocument(docDetails) && (
                  <button
                    type="button"
                    disabled={removingAttachment}
                    onClick={() => handleRemoveActivityAttachment(docModalActivity, 'both')}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/70 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span className="sm:hidden">Hapus Semua</span>
                    <span className="hidden sm:inline">Hapus Semua File</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDocModalActivity(null)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Tutup
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Detail Lengkap Aktivitas Pembelajaran (Terpisah dari Edit Nilai) */}
      <AnimatePresence>
        {detailModalActivity && (() => {
          const parentChapter = detailModalActivity.chapterId
            ? chapters.find((ch) => ch.id === detailModalActivity.chapterId) || null
            : null;
          const tpList = parentChapter
            ? parseLearningObjectives(parentChapter.learningObjective)
            : [];
          const labelText =
            detailModalActivity.activityType === 'Lain-lain' && detailModalActivity.customTypeLabel
              ? detailModalActivity.customTypeLabel
              : detailModalActivity.activityType;
          const categoryText =
            detailModalActivity.category === 'mid_semester'
              ? 'Mid Semester (UTS)'
              : detailModalActivity.category === 'semester'
                ? 'Semester (UAS)'
                : isStandaloneSumatifAsActivity(detailModalActivity)
                  ? 'Sumatif Akhir Semester (Mandiri)'
                  : 'Aktivitas Pembelajaran Bab';

          return (
            <ModalOverlay
              key="grade-detail-modal"
              onBackdropClick={() => setDetailModalActivity(null)}
              panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                    <ClipboardList className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 truncate">
                      Detail Lengkap Kolom Penilaian · {categoryText}
                    </p>
                    <h3 className="text-base sm:text-lg font-bold font-display mt-0.5 leading-tight break-words">
                      {detailModalActivity.title}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailModalActivity(null)}
                  aria-label="Tutup"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div
                data-popup-scroll="true"
                className="p-5 overflow-y-auto overscroll-contain space-y-4 flex-1 min-h-0"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Label / Jenis</p>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {labelText}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Kategori Penilaian</p>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {formatAssessmentCategoryLabel(
                        detailModalActivity.assessmentCategory ||
                          (isMidSemesterActivity(detailModalActivity) ||
                          isSemesterExamActivity(detailModalActivity)
                            ? 'sumatif'
                            : undefined),
                        resolveSumatifScope(detailModalActivity),
                      ) || 'Belum diatur'}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Hari &amp; Tanggal</p>
                    <p className="text-sm font-semibold font-mono text-slate-900 dark:text-slate-100 mt-0.5">
                      {getIndonesianDayName(detailModalActivity.date)}, {formatShortDateId(detailModalActivity.date)}
                    </p>
                  </div>
                </div>

                {parentChapter && (() => {
                  const linkedObj = resolveActivityObjective(detailModalActivity, parentChapter);
                  return (
                    <div className="p-3.5 rounded-xl bg-teal-50/50 dark:bg-teal-950/20 border border-teal-200/80 dark:border-teal-800/60 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-teal-900 dark:text-teal-200">
                          {formatBabText(parentChapter.title)}
                        </p>
                        {linkedObj && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-teal-700 text-white">
                            <Target className="w-3 h-3" />
                            Terkait {linkedObj.label}
                          </span>
                        )}
                      </div>
                      {tpList.length > 0 ? (
                        <ol className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                          {tpList.map((tp, idx) => {
                            const isLinked = linkedObj?.index === idx;
                            return (
                              <li
                                key={idx}
                                className={`flex items-start gap-1.5 rounded-lg px-2 py-1 ${
                                  isLinked
                                    ? 'bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-700 font-medium text-slate-900 dark:text-slate-100'
                                    : ''
                                }`}
                              >
                                <span className="font-mono font-bold text-teal-700 dark:text-teal-400 shrink-0">
                                  TP {idx + 1}.
                                </span>
                                <span className="leading-relaxed flex-1">{tp}</span>
                                {isLinked && (
                                  <span className="shrink-0 text-[10px] font-semibold text-teal-700 dark:text-teal-300">
                                    Dipilih
                                  </span>
                                )}
                              </li>
                            );
                          })}
                        </ol>
                      ) : (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Tujuan pembelajaran Bab belum diisi.
                        </p>
                      )}
                    </div>
                  );
                })()}

                {loadingDetailDoc ? (
                  <DetailSkeleton variant="media" />
                ) : (
                  <div className="space-y-3">
                    {detailPhotoUrl && (
                      <div className="space-y-1">
                        <div className="relative group">
                          <img
                            src={detailPhotoUrl}
                            alt={`Dokumentasi ${detailModalActivity.title}`}
                            onClick={() =>
                              handleOpenImagePreview(
                                detailPhotoUrl,
                                `Foto · ${detailModalActivity.title}`,
                                {
                                  originalSize: detailDoc?.docPhotoOriginalSize,
                                  storedSize: detailDoc?.docPhotoCompressedSize,
                                  storageProvider: detailDoc?.docPhotoStorageProvider,
                                },
                              )
                            }
                            className="w-full max-h-64 object-contain rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-zoom-in"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenImagePreview(
                                detailPhotoUrl,
                                `Foto · ${detailModalActivity.title}`,
                                {
                                  originalSize: detailDoc?.docPhotoOriginalSize,
                                  storedSize: detailDoc?.docPhotoCompressedSize,
                                  storageProvider: detailDoc?.docPhotoStorageProvider,
                                },
                              )
                            }
                            className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/80 hover:bg-slate-900 text-white text-[11px] font-semibold shadow-sm backdrop-blur-xs cursor-pointer"
                          >
                            <Maximize2 className="w-3 h-3" />
                            Perbesar Foto
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            {detailDoc?.docPhotoStorageProvider === 'cloudinary' && (
                              <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold">
                                <Lock className="w-3 h-3" />
                                Foto Privat · Cloudinary
                              </span>
                            )}
                            {(detailDoc?.docPhotoCompressedSize || 0) > 0 && (
                              <span className="font-mono">
                                Terkompresi: {formatBytesId(detailDoc?.docPhotoCompressedSize || 0)}
                                {(detailDoc?.docPhotoOriginalSize || 0) > (detailDoc?.docPhotoCompressedSize || 0)
                                  ? ` (dari ${formatBytesId(detailDoc?.docPhotoOriginalSize || 0)})`
                                  : ''}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={removingAttachment}
                            onClick={() => handleRemoveActivityAttachment(detailModalActivity, 'photo')}
                            className="min-h-[28px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                            Hapus Foto
                          </button>
                        </div>
                      </div>
                    )}
                    {hasAttachedDocument(detailDoc) && detailDoc && (
                      <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 space-y-2">
                        <div className="min-w-0">
                          <button
                            type="button"
                            disabled={openingDocPreview || downloadingDoc || removingAttachment}
                            onClick={() => void handleOpenAttachedDocPreview(detailModalActivity, detailDoc)}
                            className="text-left text-xs font-bold text-slate-900 dark:text-slate-100 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-1.5 max-w-full cursor-pointer"
                          >
                            <Paperclip className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            <span className="truncate underline-offset-2 hover:underline">{detailDoc.docFileName}</span>
                          </button>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-mono">
                              {formatBytesId(detailDoc.docFileStoredSize || detailDoc.docFileOriginalSize || 0)}
                              {(detailDoc.docFileOriginalSize || 0) > (detailDoc.docFileStoredSize || 0)
                                ? ` (asli ${formatBytesId(detailDoc.docFileOriginalSize || 0)})`
                                : ''}
                            </span>
                            {detailDoc.docFileStorageProvider === 'cloudinary' && (
                              <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold">
                                <Lock className="w-3 h-3" />
                                Privat
                              </span>
                            )}
                            {detailDoc.docFileEncoding === 'gzip' && (
                              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                Dekompresi GZIP otomatis
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={openingDocPreview || downloadingDoc || removingAttachment}
                            onClick={() => void handleOpenAttachedDocPreview(detailModalActivity, detailDoc)}
                            className="min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {openingDocPreview ? 'Membuka Pratinjau...' : 'Buka Pratinjau'}
                          </button>
                          <button
                            type="button"
                            disabled={downloadingDoc || openingDocPreview || removingAttachment}
                            onClick={() => void handleDownloadAttachedDoc(detailModalActivity, detailDoc)}
                            className="min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-xl bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/60 disabled:opacity-50 text-indigo-700 dark:text-indigo-300 text-xs font-semibold cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {downloadingDoc ? 'Mengunduh...' : 'Unduh'}
                          </button>
                          <button
                            type="button"
                            disabled={removingAttachment || openingDocPreview || downloadingDoc}
                            onClick={() =>
                              handleRemoveActivityAttachment(
                                detailModalActivity,
                                'document',
                                detailDoc.docFileName,
                              )
                            }
                            className="min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/70 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus Dokumen
                          </button>
                        </div>
                      </div>
                    )}
                    {detailDoc?.docLinkUrl && isSafeHttpUrl(detailDoc.docLinkUrl) && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                          <Link2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                          Tautan Halaman Web
                        </p>
                        <LinkPreviewCard
                          url={detailDoc.docLinkUrl}
                          title={detailDoc.docLinkTitle}
                          description={detailDoc.docLinkDescription}
                          image={detailDoc.docLinkImage}
                          siteName={detailDoc.docLinkSiteName}
                          compact
                          removing={removingAttachment}
                          onRemove={() =>
                            handleRemoveActivityAttachment(
                              detailModalActivity,
                              'link',
                              detailDoc.docLinkTitle || detailDoc.docLinkUrl,
                            )
                          }
                        />
                      </div>
                    )}
                    {docActionError && (
                      <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                        {docActionError}
                      </p>
                    )}
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Catatan Dokumentasi
                      </p>
                      <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                        {detailDoc?.docText || detailModalActivity.docText || 'Tidak ada catatan dokumentasi.'}
                      </p>
                    </div>
                    {(() => {
                      const detailPolicy = getActivityPolicy(detailModalActivity);
                      if (
                        detailPolicy.hasTemporaryUnlock &&
                        detailPolicy.temporaryUnlockExpiresAtMs
                      ) {
                        return (
                          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/35 p-3.5 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                            <p className="font-bold flex items-center gap-1.5">
                              <Unlock className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                              Izin Edit Sementara Aktif (
                              {formatRemainingDurationId(
                                detailPolicy.temporaryUnlockExpiresAtMs,
                                overrideNowMs,
                              )}
                              )
                            </p>
                            <p className="leading-relaxed text-emerald-800/95 dark:text-emerald-300/90">
                              Kunci batas waktu asesmen dibuka sementara oleh{' '}
                              <span className="font-semibold">
                                {detailPolicy.temporaryUnlockGrantedByName || 'Pengelola SIAKAD'}
                              </span>{' '}
                              hingga{' '}
                              <span className="font-mono font-semibold">
                                {formatOverrideExpiryId(detailPolicy.temporaryUnlockExpiresAtMs)}
                              </span>
                              .
                              {detailPolicy.temporaryUnlockNote
                                ? ` Catatan: ${detailPolicy.temporaryUnlockNote}`
                                : ''}
                            </p>
                          </div>
                        );
                      }
                      if (!detailPolicy.isLockedForTeacher) return null;
                      return (
                        <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/80 dark:bg-amber-950/35 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                          <p className="font-bold flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                            {detailPolicy.lockReasonTitle}
                          </p>
                          <p className="leading-relaxed text-amber-800/95 dark:text-amber-300/90">
                            {detailPolicy.lockReasonSummary}
                            {detailPolicy.lockContactHint ? ` ${detailPolicy.lockContactHint}` : ''}
                          </p>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-nowrap items-center justify-between gap-1.5 sm:gap-2 shrink-0 bg-white dark:bg-slate-900">
                <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      void openEditActivity(detailModalActivity);
                    }}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Edit3 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    <span className="sm:hidden">Edit Info</span>
                    <span className="hidden sm:inline">Edit Info Kolom</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleDeleteActivity(detailModalActivity);
                    }}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    Hapus
                  </button>
                </div>
                {(() => {
                  const detailLocked = getActivityPolicy(detailModalActivity).isLockedForTeacher;
                  return (
                    <button
                      type="button"
                      disabled={detailLocked}
                      onClick={() => {
                        if (detailLocked) return;
                        openActivityScoreEditor(detailModalActivity);
                      }}
                      title={
                        detailLocked
                          ? 'Pengeditan nilai dibatasi oleh kebijakan server sistem SIAKAD'
                          : 'Edit nilai khusus kolom ini'
                      }
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:border-slate-200 dark:disabled:border-slate-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {detailLocked ? (
                        <Lock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      ) : (
                        <SlidersHorizontal className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      )}
                      <span className="sm:hidden">
                        {detailLocked ? 'Terkunci' : 'Edit Nilai'}
                      </span>
                      <span className="hidden sm:inline">
                        {detailLocked ? 'Edit Nilai Terkunci' : 'Edit Nilai Kolom Ini'}
                      </span>
                    </button>
                  );
                })()}
              </div>
            </ModalOverlay>
          );
        })()}
      </AnimatePresence>

      {/* Modal Khusus Edit Nilai per Kolom / Aktivitas */}
      <AnimatePresence>
        {scoreModalActivity && (() => {
          const modalPolicy = getActivityPolicy(scoreModalActivity);
          if (modalPolicy.isLockedForTeacher) return null;
          const effectiveCap =
            modalPolicy.maxAllowedScore !== null
              ? modalPolicy.maxAllowedScore
              : 100;
          const isLateCapActive = effectiveCap < 100;

          return (
            <ModalOverlay
              key="grade-score-activity-modal"
              onBackdropClick={savingModalScores ? undefined : () => setScoreModalActivity(null)}
              panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                    <Edit3 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 truncate">
                      Ruang Edit Nilai Khusus · {modalPolicy.assessmentKindLabel} · {formatShortDateId(scoreModalActivity.date)}
                    </p>
                    <h3 className="text-base sm:text-lg font-bold font-display mt-0.5 leading-tight break-words">
                      {scoreModalActivity.title}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setScoreModalActivity(null)}
                  aria-label="Tutup"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveActivityModalScores} className="flex flex-col min-h-0 flex-1">
                <div className="px-5 pt-4 pb-2 shrink-0 space-y-2.5">
                  {isLateCapActive && (
                    <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/80 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-bold">
                          Batas Keterlambatan H+{modalPolicy.daysLate} · Nilai Maksimal {effectiveCap}
                        </p>
                        <p className="text-amber-800/90 dark:text-amber-300/90">
                          Penginputan atau perubahan nilai hari ini dibatasi maksimal{' '}
                          <strong className="font-mono">{effectiveCap}</strong> (berlaku untuk asesmen Formatif &amp; Sumatif). Nilai lama yang tidak diubah tetap dipertahankan.
                        </p>
                      </div>
                    </div>
                  )}

                  {modalPolicy.hasTemporaryUnlock &&
                    modalPolicy.temporaryUnlockExpiresAtMs && (
                      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
                        <Unlock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <p className="font-bold">
                            Izin Edit Sementara Aktif ·{' '}
                            {formatRemainingDurationId(
                              modalPolicy.temporaryUnlockExpiresAtMs,
                              overrideNowMs,
                            )}
                          </p>
                          <p className="text-emerald-800/90 dark:text-emerald-300/90">
                            Dibuka oleh{' '}
                            <span className="font-semibold">
                              {modalPolicy.temporaryUnlockGrantedByName || 'Pengelola SIAKAD'}
                            </span>{' '}
                            hingga{' '}
                            <span className="font-mono font-semibold">
                              {formatOverrideExpiryId(modalPolicy.temporaryUnlockExpiresAtMs)}
                            </span>{' '}
                            (batas nilai hingga 100).
                            {modalPolicy.temporaryUnlockNote
                              ? ` Catatan: ${modalPolicy.temporaryUnlockNote}`
                              : ''}
                          </p>
                        </div>
                      </div>
                    )}

                  {!gradingPolicy.lockEnabled && modalPolicy.daysLate >= 1 && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
                      <Unlock className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                      <span>
                        Kunci asesmen sedang dinonaktifkan oleh Admin — pengeditan nilai dibuka hingga maksimal 100.
                      </span>
                    </div>
                  )}

                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={modalSearch}
                      onChange={(e) => setModalSearch(e.target.value)}
                      placeholder="Cari nama atau NIS siswa..."
                      className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                </div>

                <div
                  data-popup-scroll="true"
                  className="p-5 pt-2 overflow-y-auto overscroll-contain space-y-2.5 flex-1 min-h-0"
                >
                  {students
                    .filter((stu) => {
                      const q = modalSearch.trim().toLowerCase();
                      if (!q) return true;
                      return stu.name.toLowerCase().includes(q) || stu.nis.toLowerCase().includes(q);
                    })
                    .map((stu, idx) => {
                      const rawVal = modalScoresDraft[stu.id] ?? '';
                      const parsedNum =
                        rawVal.trim() !== '' && !Number.isNaN(Number(rawVal))
                          ? Number(rawVal)
                          : null;
                      const prevVal = grades[stu.id]?.[scoreModalActivity.id] ?? null;
                      const isChanged = parsedNum !== prevVal;
                      const exceedsCap =
                        isChanged && parsedNum !== null && parsedNum > effectiveCap;
                      const specialMeta = gradeMeta[stu.id]?.[scoreModalActivity.id];
                      return (
                        <div
                          key={stu.id}
                          className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                            exceedsCap
                              ? 'border-rose-300 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/20'
                              : 'border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {idx + 1}. {stu.name}
                              </p>
                              {renderSpecialGradeBadge(specialMeta, 'full')}
                            </div>
                            <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                              {stu.nis?.trim() && (
                                <>
                                  <span className="font-mono">{stu.nis}</span>
                                  <span>·</span>
                                </>
                              )}
                              {renderKetuntasan(parsedNum)}
                            </div>
                            {exceedsCap && (
                              <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-400 mt-0.5">
                                Maksimal {effectiveCap} (terlambat {modalPolicy.daysLate} hari)
                              </p>
                            )}
                          </div>
                          <input
                            type="number"
                            min={0}
                            max={isChanged || prevVal === null ? effectiveCap : 100}
                            step="0.5"
                            value={rawVal}
                            onChange={(e) => {
                              setScoreModalError(null);
                              setModalScoresDraft((prev) => ({
                                ...prev,
                                [stu.id]: e.target.value,
                              }));
                            }}
                            placeholder={`0-${effectiveCap}`}
                            className={`w-24 min-h-[42px] px-2.5 py-1.5 text-center font-mono text-sm font-bold rounded-xl border bg-slate-50 dark:bg-slate-950 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 shrink-0 ${
                              exceedsCap
                                ? 'border-rose-500 text-rose-700 dark:text-rose-300 focus:ring-rose-500'
                                : 'border-slate-200 dark:border-slate-700 focus:ring-teal-600'
                            }`}
                          />
                        </div>
                      );
                    })}
                </div>

                {scoreModalError && (
                  <div className="mx-5 mb-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-start gap-2 shrink-0">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{scoreModalError}</span>
                  </div>
                )}

                <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-nowrap items-center justify-end gap-2 shrink-0 bg-white dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => setScoreModalActivity(null)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingModalScores}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Save className="w-4 h-4 shrink-0" />
                    {savingModalScores ? 'Menyimpan...' : 'Simpan Perubahan Nilai'}
                  </button>
                </div>
              </form>
            </ModalOverlay>
          );
        })()}
      </AnimatePresence>

      {/* Modal Khusus Edit Semua Nilai Satu Siswa */}
      <AnimatePresence>
        {scoreModalStudent && (() => {
          const renderStudentActivityRow = (act: LearningActivity, showType: boolean) => {
            const actPolicy = getActivityPolicy(act);
            const isLocked = actPolicy.isLockedForTeacher;
            const effectiveCap =
              actPolicy.maxAllowedScore !== null
                ? actPolicy.maxAllowedScore
                : 100;
            const rawVal = modalScoresDraft[act.id] ?? '';
            const parsedNum =
              rawVal.trim() !== '' && !Number.isNaN(Number(rawVal))
                ? Number(rawVal)
                : null;
            const prevVal = grades[scoreModalStudent.id]?.[act.id] ?? null;
            const isChanged = parsedNum !== prevVal;
            const exceedsCap = !isLocked && isChanged && parsedNum !== null && parsedNum > effectiveCap;

            return (
              <div
                key={act.id}
                className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                  exceedsCap
                    ? 'border-rose-300 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/20'
                    : isLocked
                      ? 'border-amber-200/80 dark:border-amber-900/50 bg-amber-50/30 dark:bg-amber-950/15'
                      : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {act.title}
                    </p>
                    {renderSpecialGradeBadge(
                      gradeMeta[scoreModalStudent.id]?.[act.id],
                      'full',
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    {showType ? `${act.activityType} · ` : ''}
                    {formatShortDateId(act.date)}
                  </p>
                  {isLocked ? (
                    <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 mt-0.5">
                      Terkunci (H+{actPolicy.daysLate}) · Klik nilai untuk melihat keterangan
                    </p>
                  ) : actPolicy.hasTemporaryUnlock &&
                    actPolicy.temporaryUnlockExpiresAtMs ? (
                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                      Izin edit sementara aktif ·{' '}
                      {formatRemainingDurationId(
                        actPolicy.temporaryUnlockExpiresAtMs,
                        overrideNowMs,
                      )}
                    </p>
                  ) : effectiveCap < 100 ? (
                    <p
                      className={`text-[11px] font-semibold mt-0.5 ${
                        exceedsCap
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      Terlambat {actPolicy.daysLate} hari · Maks. {effectiveCap}
                    </p>
                  ) : null}
                </div>

                {isLocked ? (
                  <button
                    type="button"
                    onClick={() =>
                      setLockedNoticeTarget({ activity: act, policyStatus: actPolicy })
                    }
                    title="Pengeditan terkunci — klik untuk melihat penjelasan"
                    className="w-24 min-h-[42px] px-2.5 py-1.5 inline-flex items-center justify-center gap-1.5 font-mono text-sm font-bold rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors cursor-pointer shrink-0"
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
                    <span>{prevVal === null ? '-' : prevVal}</span>
                  </button>
                ) : (
                  <input
                    type="number"
                    min={0}
                    max={isChanged || prevVal === null ? effectiveCap : 100}
                    step="0.5"
                    value={rawVal}
                    onChange={(e) => {
                      setScoreModalError(null);
                      setModalScoresDraft((prev) => ({
                        ...prev,
                        [act.id]: e.target.value,
                      }));
                    }}
                    placeholder={`0-${effectiveCap}`}
                    className={`w-24 min-h-[42px] px-2.5 py-1.5 text-center font-mono text-sm font-bold rounded-xl border bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 shrink-0 ${
                      exceedsCap
                        ? 'border-rose-500 text-rose-700 dark:text-rose-300 focus:ring-rose-500'
                        : 'border-slate-200 dark:border-slate-700 focus:ring-teal-600'
                    }`}
                  />
                )}
              </div>
            );
          };

          return (
            <ModalOverlay
              key="grade-score-student-modal"
              onBackdropClick={savingModalScores ? undefined : () => setScoreModalStudent(null)}
              panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                    <Award className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 truncate">
                      Ruang Edit Nilai Siswa
                      {scoreModalStudent.nis?.trim() ? ` · NIS ${scoreModalStudent.nis}` : ''}
                    </p>
                    <h3 className="text-base sm:text-lg font-bold font-display mt-0.5 leading-tight break-words">
                      {scoreModalStudent.name}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setScoreModalStudent(null)}
                  aria-label="Tutup"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveStudentModalScores} className="flex flex-col min-h-0 flex-1">
                <div
                  data-popup-scroll="true"
                  className="p-5 overflow-y-auto overscroll-contain space-y-5 flex-1 min-h-0"
                >
                  {chapters.map((ch) => {
                    const chActs = chapterActivitiesMap[ch.id] || [];
                    if (chActs.length === 0) return null;
                    return (
                      <div key={ch.id} className="space-y-2">
                        <p className="text-xs font-bold text-teal-800 dark:text-teal-300 tracking-wide">
                          {formatBabText(ch.title)}
                        </p>
                        <div className="space-y-2">
                          {chActs.map((act) => renderStudentActivityRow(act, true))}
                        </div>
                      </div>
                    );
                  })}

                  {midActivities.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold text-sky-800 dark:text-sky-300 uppercase tracking-wide">
                        Mid Semester (UTS)
                      </p>
                      <div className="space-y-2">
                        {midActivities.map((act) => renderStudentActivityRow(act, false))}
                      </div>
                    </div>
                  )}

                  {standaloneSumatifAsActivities.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold text-violet-800 dark:text-violet-300 uppercase tracking-wide">
                        Sumatif Akhir Semester
                      </p>
                      <div className="space-y-2">
                        {standaloneSumatifAsActivities.map((act) =>
                          renderStudentActivityRow(act, true),
                        )}
                      </div>
                    </div>
                  )}

                  {semesterActivities.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold text-indigo-800 dark:text-indigo-300 uppercase tracking-wide">
                        Semester (UAS)
                      </p>
                      <div className="space-y-2">
                        {semesterActivities.map((act) => renderStudentActivityRow(act, false))}
                      </div>
                    </div>
                  )}
                </div>

                {scoreModalError && (
                  <div className="mx-5 mb-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-start gap-2 shrink-0">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{scoreModalError}</span>
                  </div>
                )}

                <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-nowrap items-center justify-end gap-2 shrink-0 bg-white dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => setScoreModalStudent(null)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingModalScores}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Save className="w-4 h-4 shrink-0" />
                    {savingModalScores ? 'Menyimpan...' : 'Simpan Nilai Siswa'}
                  </button>
                </div>
              </form>
            </ModalOverlay>
          );
        })()}
      </AnimatePresence>

      {/* Modal Info & Edit 1 Sel Nilai Terpilih */}
      <AnimatePresence>
        {cellActionPopupOpen && selectedTableContext && (() => {
          const cellActPolicy = selectedTableContext.activity
            ? getActivityPolicy(selectedTableContext.activity)
            : null;
          const cellActLocked = Boolean(
            cellActPolicy && cellActPolicy.isLockedForTeacher,
          );
          const effectiveCap =
            cellActPolicy && cellActPolicy.maxAllowedScore !== null
              ? cellActPolicy.maxAllowedScore
              : 100;
          const recordedScore = selectedTableContext.activity
            ? grades[selectedTableContext.student.id]?.[selectedTableContext.activity.id]
            : undefined;
          const cellChapter = selectedTableContext.activity?.chapterId
            ? chapters.find((ch) => ch.id === selectedTableContext.activity!.chapterId) || null
            : null;
          const cellLinkedObj =
            selectedTableContext.activity && cellChapter
              ? resolveActivityObjective(selectedTableContext.activity, cellChapter)
              : null;

          return (
            <ModalOverlay
              key="grade-cell-action-modal"
              onBackdropClick={savingSingleCell ? undefined : closeCellActionPopup}
              panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
            >
              <form
                onSubmit={(e) => {
                  if (singleCellEditMode && selectedTableContext.activity) {
                    void handleSaveSingleCellScore(e);
                  } else {
                    e.preventDefault();
                  }
                }}
                className="flex flex-col min-h-0 max-h-[90dvh]"
              >
                <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                        cellActLocked
                          ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800'
                          : 'bg-teal-50 dark:bg-teal-950/60 border-teal-200 dark:border-teal-800'
                      }`}
                    >
                      {cellActLocked ? (
                        <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                      ) : singleCellEditMode ? (
                        <Edit3 className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      ) : (
                        <Info className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                        {singleCellEditMode ? 'Edit Nilai Sel' : 'Informasi Sel Penilaian'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {subject.name}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={savingSingleCell}
                    onClick={closeCellActionPopup}
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer shrink-0"
                    aria-label="Tutup informasi sel"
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
                          {selectedTableContext.student.name}
                        </p>
                        {selectedTableContext.student.nis?.trim() && (
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            NIS: {selectedTableContext.student.nis}
                          </p>
                        )}
                      </div>
                    </div>

                    {selectedTableContext.activity ? (
                      <>
                        {cellChapter && (
                          <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 flex items-start justify-between gap-3">
                            <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Bab</span>
                            <div className="text-right min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                                {formatBabText(cellChapter.title)}
                              </p>
                              {cellLinkedObj && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {cellLinkedObj.label}
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                        <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 flex items-start justify-between gap-3">
                          <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Aktivitas</span>
                          <div className="text-right min-w-0">
                            <p className="font-semibold text-teal-700 dark:text-teal-400 break-words">
                              {selectedTableContext.activity.title}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {selectedTableContext.activity.category === 'mid_semester'
                                ? 'Mid Semester (UTS)'
                                : selectedTableContext.activity.category === 'semester'
                                  ? 'Semester (UAS)'
                                  : selectedTableContext.activity.activityType === 'Lain-lain' &&
                                      selectedTableContext.activity.customTypeLabel
                                    ? selectedTableContext.activity.customTypeLabel
                                    : selectedTableContext.activity.activityType}{' '}
                              · {formatShortDateId(selectedTableContext.activity.date)}
                            </p>
                          </div>
                        </div>

                        {!singleCellEditMode && (
                          <>
                            <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 flex items-center justify-between gap-3">
                              <span className="text-xs text-slate-500 dark:text-slate-400">Nilai Tercatat</span>
                              <div className="flex items-center gap-2">
                                {renderSpecialGradeBadge(
                                  gradeMeta[selectedTableContext.student.id]?.[selectedTableContext.activity.id],
                                  'full',
                                )}
                                <span className="font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                                  {recordedScore ?? '-'}
                                </span>
                              </div>
                            </div>
                            {cellActPolicy && (
                              <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 flex items-center justify-between gap-3 text-xs">
                                <span className="text-slate-500 dark:text-slate-400">Status Edit</span>
                                <span
                                  className={`font-semibold text-right ${
                                    cellActLocked
                                      ? 'text-rose-700 dark:text-rose-400'
                                      : cellActPolicy.maxAllowedScore !== null &&
                                          cellActPolicy.maxAllowedScore < 100
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-emerald-700 dark:text-emerald-400'
                                  }`}
                                >
                                  {cellActPolicy.shortBadge}
                                </span>
                              </div>
                            )}
                            {(() => {
                              const cellSpecial =
                                gradeMeta[selectedTableContext.student.id]?.[selectedTableContext.activity.id];
                              if (!cellSpecial) return null;
                              const origVal =
                                cellSpecial.originalScore === null || cellSpecial.originalScore === undefined
                                  ? 'Kosong'
                                  : String(cellSpecial.originalScore);
                              return (
                                <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 flex items-center justify-between gap-3 text-xs">
                                  <span className="text-slate-500 dark:text-slate-400">Keterangan Perubahan</span>
                                  <span className="font-medium text-slate-700 dark:text-slate-200 text-right">
                                    Nilai awal: <span className="font-mono font-semibold">{origVal}</span>
                                    {cellSpecial.updatedAtIso
                                      ? ` · ${formatShortDateId(cellSpecial.updatedAtIso.slice(0, 10))}`
                                      : ''}
                                  </span>
                                </div>
                              );
                            })()}
                          </>
                        )}
                      </>
                    ) : (
                      <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2.5 text-xs text-slate-500 dark:text-slate-400">
                        Sel ringkasan nilai dipilih. Anda dapat membuka editor untuk memperbarui seluruh nilai siswa ini.
                      </div>
                    )}
                  </div>

                  {singleCellEditMode && selectedTableContext.activity && (
                    <div className="rounded-xl border border-teal-200/80 dark:border-teal-800/70 bg-teal-50/40 dark:bg-teal-950/25 p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="single-cell-score-input"
                          className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          Input Nilai Baru (0 – {effectiveCap})
                        </label>
                        {singleCellScoreDraft !== '' && (
                          <button
                            type="button"
                            onClick={() => {
                              setSingleCellScoreDraft('');
                              setSingleCellError(null);
                            }}
                            className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                          >
                            Kosongkan
                          </button>
                        )}
                      </div>
                      <input
                        id="single-cell-score-input"
                        type="number"
                        step="any"
                        min={0}
                        max={effectiveCap}
                        autoFocus
                        value={singleCellScoreDraft}
                        onChange={(e) => {
                          setSingleCellScoreDraft(e.target.value);
                          setSingleCellError(null);
                        }}
                        placeholder="Kosongkan jika belum ada nilai"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-base font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
                      />
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          Nilai sebelumnya:{' '}
                          <strong className="font-mono text-slate-700 dark:text-slate-200">
                            {recordedScore ?? 'Kosong'}
                          </strong>
                        </span>
                        {effectiveCap < 100 && cellActPolicy && (
                          <span className="font-semibold text-amber-700 dark:text-amber-400">
                            Maks. {effectiveCap} (H+{cellActPolicy.daysLate})
                          </span>
                        )}
                      </div>
                      {singleCellError && (
                        <div className="rounded-lg border border-rose-200 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{singleCellError}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {!singleCellEditMode && cellActLocked && cellActPolicy && (
                    <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/85 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                      <p className="font-bold flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                        {cellActPolicy.lockReasonTitle}
                      </p>
                      <p className="leading-relaxed text-amber-800/95 dark:text-amber-300/90">
                        {cellActPolicy.lockReasonSummary}
                        {cellActPolicy.lockContactHint ? ` ${cellActPolicy.lockContactHint}` : ''}
                      </p>
                    </div>
                  )}
                </div>

                <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                  {singleCellEditMode && selectedTableContext.activity ? (
                    <>
                      <button
                        key="grade-cell-cancel"
                        type="button"
                        disabled={savingSingleCell}
                        onClick={() => {
                          setSingleCellEditMode(false);
                          setSingleCellError(null);
                        }}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Batal
                      </button>
                      <button
                        key="grade-cell-save"
                        type="submit"
                        disabled={savingSingleCell}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Save className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        <span>{savingSingleCell ? 'Menyimpan...' : 'Simpan Nilai'}</span>
                      </button>
                    </>
                  ) : selectedTableContext.activity ? (
                    <>
                      <button
                        key="grade-cell-close"
                        type="button"
                        onClick={closeCellActionPopup}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Tutup
                      </button>
                      <button
                        key="grade-cell-edit"
                        type="button"
                        disabled={cellActLocked}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (cellActLocked) return;
                          startSingleCellEdit(
                            selectedTableContext.student,
                            selectedTableContext.activity!,
                          );
                        }}
                        title={
                          cellActLocked
                            ? `Pengeditan dibatasi kebijakan server sistem SIAKAD (> ${cellActPolicy?.maxLateDays ?? gradingPolicy.maxLateDays} hari)`
                            : 'Edit nilai khusus sel ini'
                        }
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:border-slate-200 dark:disabled:border-slate-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {cellActLocked ? (
                          <Lock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        ) : (
                          <Edit3 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        )}
                        <span>{cellActLocked ? 'Edit Terkunci' : 'Edit Nilai'}</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        key="grade-summary-close"
                        type="button"
                        onClick={closeCellActionPopup}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Tutup
                      </button>
                      <button
                        key="grade-summary-edit-all"
                        type="button"
                        disabled={allActivitiesLocked}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (allActivitiesLocked) return;
                          setCellActionPopupOpen(false);
                          openStudentScoreEditor(selectedTableContext.student);
                        }}
                        title={
                          allActivitiesLocked
                            ? 'Seluruh asesmen pada mapel ini dibatasi kebijakan server sistem SIAKAD'
                            : 'Buka editor nilai siswa (asesmen terkunci tetap tidak dapat diedit)'
                        }
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:border-slate-200 dark:disabled:border-slate-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {allActivitiesLocked ? (
                          <Lock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        ) : (
                          <SlidersHorizontal className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        )}
                        <span className="sm:hidden">Semua Nilai</span>
                        <span className="hidden sm:inline">Edit Semua Nilai Siswa</span>
                      </button>
                    </>
                  )}
                </div>
              </form>
            </ModalOverlay>
          );
        })()}
      </AnimatePresence>

      {/* Modal Pemberitahuan Kunci Pengeditan Asesmen (Kebijakan Server SIAKAD) */}
      <AnimatePresence>
        {lockedNoticeTarget && (
          <ModalOverlay
            key="grade-locked-notice-modal"
            onBackdropClick={() => setLockedNoticeTarget(null)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-[480px] w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="shrink-0 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] sm:text-base font-bold font-display text-slate-900 dark:text-slate-100 leading-snug">
                    {lockedNoticeTarget.policyStatus.lockReasonTitle}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {lockedNoticeTarget.policyStatus.assessmentKindLabel} ·{' '}
                    {lockedNoticeTarget.activity.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLockedNoticeTarget(null)}
                aria-label="Tutup pemberitahuan"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              data-popup-scroll="true"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3.5 text-xs"
            >
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400">Tanggal Asesmen</span>
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 text-right">
                    {formatLongDateWithDayId(lockedNoticeTarget.activity.date)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 dark:border-slate-800 pt-2">
                  <span className="text-slate-500 dark:text-slate-400">
                    Batas Edit (H+{lockedNoticeTarget.policyStatus.maxLateDays})
                  </span>
                  <span className="font-mono font-semibold text-amber-700 dark:text-amber-400 text-right">
                    {lockedNoticeTarget.policyStatus.deadlineDateIso
                      ? formatLongDateWithDayId(lockedNoticeTarget.policyStatus.deadlineDateIso)
                      : '-'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 dark:border-slate-800 pt-2">
                  <span className="text-slate-500 dark:text-slate-400">Keterlambatan</span>
                  <span className="font-mono font-bold text-rose-700 dark:text-rose-400 text-right">
                    H+{lockedNoticeTarget.policyStatus.daysLate} (Lewat {lockedNoticeTarget.policyStatus.maxLateDays} hari)
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 text-slate-700 dark:text-slate-300 leading-relaxed">
                <p className="font-medium text-slate-900 dark:text-slate-100">
                  {lockedNoticeTarget.policyStatus.lockReasonSummary}
                </p>
                {lockedNoticeTarget.policyStatus.lockContactHint && (
                  <p className="text-slate-600 dark:text-slate-400">
                    {lockedNoticeTarget.policyStatus.lockContactHint}
                  </p>
                )}
              </div>
            </div>

            <div className="shrink-0 px-3.5 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-1.5 sm:gap-2">
              {effectiveCanManageGradingLockOverrides && (
                <button
                  type="button"
                  onClick={() => setUnlockModalOpen(true)}
                  className="min-h-[38px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-950/80 text-emerald-800 dark:text-emerald-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">Buka Kunci</span>
                  <span className="hidden sm:inline">Buka Kunci Nilai</span>
                </button>
              )}
              {effectiveCanManageGradingPolicy && (
                <button
                  type="button"
                  onClick={() => setPolicyModalOpen(true)}
                  className="min-h-[38px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 text-indigo-800 dark:text-indigo-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">Kebijakan</span>
                  <span className="hidden sm:inline">Dasbor Kebijakan</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setLockedNoticeTarget(null)}
                className="min-h-[38px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Mengerti
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Daftar Semua Bab & Tujuan Pembelajaran */}
      <AnimatePresence>
        {allChaptersModalOpen && (() => {
          const totalTpCount = chapters.reduce(
            (acc, ch) => acc + parseLearningObjectives(ch.learningObjective).length,
            0,
          );
          const totalChapterActivitiesCount = chapters.reduce(
            (acc, ch) => acc + (chapterActivitiesMap[ch.id]?.length || 0),
            0,
          );
          return (
            <ModalOverlay
              key="grade-all-chapters-modal"
              onBackdropClick={() => setAllChaptersModalOpen(false)}
              panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="shrink-0 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 flex items-center justify-center shrink-0">
                    <Target className="w-4 h-4 sm:w-5 sm:h-5 text-teal-700 dark:text-teal-400" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[15px] sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-snug truncate">
                      Struktur Bab &amp; Tujuan Pembelajaran
                    </h3>
                    <p className="text-[11.5px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {subject.name} · {chapters.length} Bab · {totalTpCount} TP · {totalChapterActivitiesCount} Aktivitas
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAllChaptersModalOpen(false)}
                  aria-label="Tutup daftar bab"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5"
              >
                {chapters.length === 0 ? (
                  <div className="py-10 px-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 space-y-2">
                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                      Belum ada Bab pada mata pelajaran ini
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Tambahkan Bab dan Tujuan Pembelajaran terlebih dahulu melalui tombol di bawah.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {chapters.map((ch) => {
                      const count = chapterActivitiesMap[ch.id]?.length || 0;
                      const tpList = parseLearningObjectives(ch.learningObjective);
                      return (
                        <div
                          key={ch.id}
                          className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 flex flex-col justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                                {formatBabText(ch.title)}
                              </p>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    openEditChapter(ch);
                                  }}
                                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                                  title="Edit Bab"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleDeleteChapter(ch);
                                  }}
                                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                  title="Hapus Bab"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {tpList.length === 0 ? (
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                                Tujuan pembelajaran belum diisi.
                              </p>
                            ) : (
                              <ol className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                                {tpList.map((tp, idx) => (
                                  <li key={idx} className="flex items-start gap-1.5 leading-relaxed">
                                    <span className="font-mono font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                                      {idx + 1}.
                                    </span>
                                    <span>{tp}</span>
                                  </li>
                                ))}
                              </ol>
                            )}
                          </div>

                          <div className="flex items-center justify-between pt-2.5 border-t border-slate-200/70 dark:border-slate-800 text-xs">
                            <span className="text-slate-500 font-mono">{count} aktivitas</span>
                            <button
                              type="button"
                              onClick={() => {
                                openAddActivity('chapter_activity', ch.id);
                              }}
                              className="font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                            >
                              + Tambah Kolom
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end sm:justify-between gap-2.5">
                <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                  <BookOpen className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                  <span className="truncate">
                    <strong className="font-mono text-slate-800 dark:text-slate-200">{chapters.length}</strong> Bab ·{' '}
                    <strong className="font-mono text-slate-800 dark:text-slate-200">{totalTpCount}</strong> TP ·{' '}
                    <strong className="font-mono text-slate-800 dark:text-slate-200">{totalChapterActivitiesCount}</strong> Aktivitas
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:flex sm:flex-nowrap sm:items-center gap-2 w-full sm:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      openAddChapter();
                    }}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FolderPlus className="w-4 h-4 shrink-0" />
                    Tambah Bab
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllChaptersModalOpen(false)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </ModalOverlay>
          );
        })()}
      </AnimatePresence>

      {/* Modal Notifikasi Bab Sebelumnya Belum Memiliki Sumatif Lingkup Materi */}
      <AnimatePresence>
        {chapterSlmWarning && (
          <ModalOverlay
            key="chapter-slm-warning-modal"
            onBackdropClick={() => setChapterSlmWarning(null)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 leading-tight">
                    Belum Ada Sumatif Lingkup Materi
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Konfirmasi sebelum membuat Bab baru
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChapterSlmWarning(null)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              data-popup-scroll="true"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-3.5"
            >
              <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                <strong>{formatBabText(chapterSlmWarning.prevChapter.title)}</strong> belum memiliki
                asesmen berkategori <strong>Sumatif Lingkup Materi</strong>.
              </p>

              {chapterSlmWarning.lastActivity ? (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2">
                  <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                    Jika Anda tetap melanjutkan membuat Bab baru, asesmen terakhir pada bab tersebut
                    akan <strong>otomatis diubah menjadi Sumatif Lingkup Materi</strong> saat Bab baru
                    disimpan:
                  </p>
                  <div className="pt-2.5 border-t border-amber-200/80 dark:border-amber-800/60 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {chapterSlmWarning.lastActivity.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {chapterSlmWarning.lastActivity.activityType === 'Lain-lain' &&
                        chapterSlmWarning.lastActivity.customTypeLabel
                          ? chapterSlmWarning.lastActivity.customTypeLabel
                          : chapterSlmWarning.lastActivity.activityType}
                        {chapterSlmWarning.lastActivity.date
                          ? ` · ${formatShortDateId(chapterSlmWarning.lastActivity.date)}`
                          : ''}
                      </p>
                    </div>
                    <span className="shrink-0 inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200">
                      → Sumatif LM
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3.5">
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Bab sebelumnya juga belum memiliki aktivitas asesmen apa pun. Anda dapat tetap
                    melanjutkan membuat Bab baru, lalu menambahkan asesmen Sumatif Lingkup Materi pada{' '}
                    <strong>{formatBabText(chapterSlmWarning.prevChapter.title)}</strong> kapan saja.
                  </p>
                </div>
              )}
            </div>

            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="grid grid-cols-2 sm:flex sm:flex-nowrap sm:items-center sm:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setChapterSlmWarning(null)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleProceedCreateChapterWithWarning}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Tetap Lanjutkan
                </button>
              </div>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Dasbor Kebijakan Penilaian */}
      <AnimatePresence>
        {policyModalOpen && effectiveCanManageGradingPolicy && (
          <ModalOverlay
            key="grade-policy-settings-modal"
            onBackdropClick={() => setPolicyModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
          >
            <AdminGradingPolicyPanel
              asModal
              policy={gradingPolicy}
              onPolicySaved={(next) => {
                gradingPolicyVersionRef.current += 1;
                setGradingPolicy(next);
                setSaveMessage(
                  next.lockEnabled
                    ? 'Kebijakan penilaian & kunci asesmen diperbarui.'
                    : 'Kunci asesmen dinonaktifkan — guru dapat kembali mengedit seluruh asesmen.',
                );
              }}
              onOpenUnlockPanel={
                effectiveCanManageGradingLockOverrides
                  ? () => {
                      if (unlockModalOpen) {
                        setPolicyModalOpen(false);
                      } else {
                        setUnlockModalOpen(true);
                      }
                    }
                  : undefined
              }
              onBackToTable={() => setPolicyModalOpen(false)}
            />
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Buka Kunci Nilai Asesmen Guru */}
      <AnimatePresence>
        {unlockModalOpen && effectiveCanManageGradingLockOverrides && (
          <ModalOverlay
            key="grade-unlock-override-modal"
            onBackdropClick={() => setUnlockModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
          >
            <GradingLockOverridePanel
              asModal
              policy={gradingPolicy}
              grantedByName={currentUserName || 'Pengelola SIAKAD'}
              grantedByEmail={currentUserEmail || ''}
              onOverridesChanged={() => {
                setOverrideNowMs(Date.now());
                setOverridesReloadSeq((v) => v + 1);
              }}
              onOpenPolicyPanel={
                effectiveCanManageGradingPolicy
                  ? () => {
                      if (policyModalOpen) {
                        setUnlockModalOpen(false);
                      } else {
                        setPolicyModalOpen(true);
                      }
                    }
                  : undefined
              }
              onBackToTable={() => setUnlockModalOpen(false)}
            />
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Deteksi Konflik Perubahan Nilai (Transaksi Ringan) */}
      <AnimatePresence>
        {gradeConflictState && (
          <ModalOverlay
            key="grade-conflict-resolution-modal"
            onBackdropClick={() => {
              if (!resolvingGradeConflict) setGradeConflictState(null);
            }}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {gradeConflictState.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Data nilai di server telah diperbarui lebih baru dari versi yang sedang Anda buka. Pilih data yang ingin dipertahankan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={resolvingGradeConflict}
                onClick={() => setGradeConflictState(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                aria-label="Tutup dialog konflik"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
              {gradeConflictState.conflicts.map((conflict) => {
                const activityTitleMap = new Map(activities.map((a) => [a.id, a.title]));
                const allKeys = Array.from(
                  new Set([
                    ...Object.keys(conflict.serverScores || {}),
                    ...Object.keys(conflict.localScores || {}),
                  ]),
                ).filter(
                  (actId) =>
                    (conflict.serverScores?.[actId] ?? null) !==
                    (conflict.localScores?.[actId] ?? null),
                );
                const serverTimeLabel = conflict.serverUpdatedAtMs
                  ? new Intl.DateTimeFormat('id-ID', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    }).format(new Date(conflict.serverUpdatedAtMs))
                  : 'Baru saja';

                return (
                  <div
                    key={conflict.studentId}
                    className="rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {conflict.studentName ||
                          students.find((s) => s.id === conflict.studentId)?.name ||
                          'Siswa'}
                      </p>
                      <span className="text-[10.5px] font-medium text-amber-700 dark:text-amber-300 shrink-0">
                        Server · {serverTimeLabel}
                      </span>
                    </div>
                    {conflict.serverUpdatedBy && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Diperbarui terakhir oleh ID pengguna:{' '}
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {conflict.serverUpdatedBy.slice(0, 14)}
                          {conflict.serverUpdatedBy.length > 14 ? '…' : ''}
                        </span>
                      </p>
                    )}

                    {allKeys.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {allKeys.slice(0, 6).map((actId) => {
                          const sVal = conflict.serverScores?.[actId];
                          const lVal = conflict.localScores?.[actId];
                          return (
                            <div
                              key={actId}
                              className="flex items-center justify-between gap-2 text-[11px] bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 rounded-lg px-2.5 py-1.5"
                            >
                              <span className="text-slate-700 dark:text-slate-300 truncate font-medium">
                                {activityTitleMap.get(actId) || 'Asesmen'}
                              </span>
                              <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                                  Server: {typeof sVal === 'number' ? sVal : '—'}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-bold">
                                  Anda: {typeof lVal === 'number' ? lVal : '—'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                        {allKeys.length > 6 && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            +{allKeys.length - 6} kolom penilaian lainnya berbeda.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={resolvingGradeConflict}
                onClick={handleUseServerGradeData}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                Gunakan Data Server
              </button>
              <button
                type="button"
                disabled={resolvingGradeConflict}
                onClick={() => void handleOverwriteWithLocalGradeData()}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                {resolvingGradeConflict && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Timpa dengan Data Saya
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Pratinjau Dokumen Privat (Dekompresi GZIP Otomatis) */}
      <DocumentPreviewModal
        preview={docPreviewPayload}
        onClose={() => setDocPreviewPayload(null)}
      />
    </div>
  );
};
