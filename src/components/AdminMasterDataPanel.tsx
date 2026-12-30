import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Compass,
  Edit3,
  GitMerge,
  Info,
  Layers,
  Plus,
  Search,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ModalOverlay } from './MotionPrimitives';
import { AdaptiveTabGroup, AdaptiveTabItem } from './AdaptiveTabGroup';
import { ACADEMIC_TABLE_TOKENS, AcademicTableViewport } from './AcademicTable';
import {
  bulkImportMasterStudents,
  deleteMasterClass,
  deleteMasterMergeRule,
  deleteMasterStudent,
  deleteMasterSubject,
  promoteMasterStudents,
  saveMasterClass,
  saveMasterMajor,
  saveMasterMergeRule,
  saveMasterStudent,
  saveMasterSubject,
  saveOtoStudentTracks,
  syncMasterClassDependents,
  transferMasterStudentsMajor,
} from '../services/academicService';
import {
  FIELD_LIMITS,
  GradeLevel,
  MasterClass,
  MasterMajor,
  MasterStudent,
  MasterStudentMergeRule,
  MasterSubject,
  OTO_TRACK_CODES,
  OtoTrackCode,
  findOtoGradeXITargetClass,
  findSameMajorNextGradeClass,
  formatAdaptiveStudentName,
  getStudentOtoTrack,
  isGeneralMajorClass,
  isGradeXOtoClass,
  resolveOtoMajorOption,
  resolveOtoTrackCode,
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

type MasterTabId = 'classes' | 'subjects' | 'students' | 'merge';

const ALL_MASTER_TABS: MasterTabId[] = ['classes', 'subjects', 'students', 'merge'];

interface Props {
  isAdmin?: boolean;
  allowedTabs?: MasterTabId[];
  masterMajors: MasterMajor[];
  masterSubjects: MasterSubject[];
  masterClasses: MasterClass[];
  masterStudents: MasterStudent[];
  masterMergeRules: MasterStudentMergeRule[];
  onReloadMasterData: () => Promise<void>;
  onReloadWorkspaceClasses?: () => Promise<void>;
  initialTab?: MasterTabId;
}

const GRADE_LEVEL_OPTIONS: { value: GradeLevel; label: string }[] = [
  { value: 'X', label: 'Kelas X (10)' },
  { value: 'XI', label: 'Kelas XI (11)' },
  { value: 'XII', label: 'Kelas XII (12)' },
  { value: 'Lainnya', label: 'Lainnya' },
];

export const AdminMasterDataPanel: React.FC<Props> = ({
  isAdmin = true,
  allowedTabs,
  masterMajors,
  masterSubjects,
  masterClasses,
  masterStudents,
  masterMergeRules,
  onReloadMasterData,
  onReloadWorkspaceClasses,
  initialTab = 'classes',
}) => {
  const { requestDelete } = useDeleteConfirm();
  const masterStudentsScrollRef = useRef<HTMLDivElement>(null);
  const adaptiveNameTier = useAdaptiveNameTier();
  const { activeCell, selectCell } = useTableCrosshair();

  const permittedTabs = useMemo<MasterTabId[]>(() => {
    if (!allowedTabs || allowedTabs.length === 0) return ALL_MASTER_TABS;
    return ALL_MASTER_TABS.filter((tab) => allowedTabs.includes(tab));
  }, [allowedTabs]);

  const [masterTab, setMasterTab] = useState<MasterTabId>(() =>
    permittedTabs.includes(initialTab) ? initialTab : permittedTabs[0] || 'classes',
  );

  useEffect(() => {
    if (!permittedTabs.includes(masterTab) && permittedTabs.length > 0) {
      setMasterTab(permittedTabs[0]);
    }
  }, [permittedTabs, masterTab]);

  useEffect(() => {
    if (permittedTabs.includes(initialTab)) {
      setMasterTab(initialTab);
    }
  }, [initialTab, permittedTabs]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem('siakad_master_subtab', masterTab);
    } catch {
      // ignore storage errors
    }
  }, [masterTab]);

  // Master Class
  const [mClassModalOpen, setMClassModalOpen] = useState(false);
  const [editingMClass, setEditingMClass] = useState<MasterClass | null>(null);
  const [mClassName, setMClassName] = useState('');
  const [mClassNameAutoSync, setMClassNameAutoSync] = useState(true);
  const [mClassGradeLevel, setMClassGradeLevel] = useState<GradeLevel>('X');
  const [mClassMajorId, setMClassMajorId] = useState('');
  const [mClassHomeroom, setMClassHomeroom] = useState('');
  const [savingMClass, setSavingMClass] = useState(false);
  const [addingInlineMajor, setAddingInlineMajor] = useState(false);
  const [inlineMajorName, setInlineMajorName] = useState('');
  const [inlineMajorCode, setInlineMajorCode] = useState('');
  const [savingInlineMajor, setSavingInlineMajor] = useState(false);

  // Master Subject
  const [mSubModalOpen, setMSubModalOpen] = useState(false);
  const [editingMSub, setEditingMSub] = useState<MasterSubject | null>(null);
  const [mSubName, setMSubName] = useState('');
  const [mSubIsB5, setMSubIsB5] = useState(false);
  const [mSubKkm, setMSubKkm] = useState(75);
  const [savingMSub, setSavingMSub] = useState(false);

  // Master Student
  const [filterMasterClassId, setFilterMasterClassId] = useState<string>('');
  const [mStudentModalOpen, setMStudentModalOpen] = useState(false);
  const [editingMStudent, setEditingMStudent] = useState<MasterStudent | null>(null);
  const [mStuClassId, setMStuClassId] = useState('');
  const [mStuNis, setMStuNis] = useState('');
  const [mStuName, setMStuName] = useState('');
  const [mStuGender, setMStuGender] = useState<'L' | 'P'>('L');
  const [mStuOtoTrack, setMStuOtoTrack] = useState<OtoTrackCode | ''>('');
  const [savingMStudent, setSavingMStudent] = useState(false);
  const [mBulkOpen, setMBulkOpen] = useState(false);
  const [mBulkClassId, setMBulkClassId] = useState('');
  const [mBulkText, setMBulkText] = useState('');
  const [importingMBulk, setImportingMBulk] = useState(false);

  // Student Merge Rules (Admin determines Class + Subject student combination)
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [editingMergeRule, setEditingMergeRule] = useState<MasterStudentMergeRule | null>(null);
  const [mergeTargetClassId, setMergeTargetClassId] = useState('');
  const [mergeSubjectId, setMergeSubjectId] = useState('');
  const [mergeSourceClassIds, setMergeSourceClassIds] = useState<string[]>([]);
  const [mergeApplyToSources, setMergeApplyToSources] = useState(true);
  const [savingMergeRule, setSavingMergeRule] = useState(false);

  const activeMasterMajors = useMemo(
    () => masterMajors.filter((mm) => mm.active !== false),
    [masterMajors],
  );
  const activeMasterClasses = useMemo(
    () => masterClasses.filter((mc) => mc.active !== false),
    [masterClasses],
  );
  const mergeableMasterClasses = useMemo(
    () => activeMasterClasses.filter((mc) => !isGeneralMajorClass(mc)),
    [activeMasterClasses],
  );
  const mergeTargetMasterClasses = useMemo(() => {
    const gradeX = activeMasterClasses.filter((mc) => mc.gradeLevel === 'X');
    const generalGradeX = gradeX.filter((mc) => isGeneralMajorClass(mc));
    const base = generalGradeX.length > 0 ? generalGradeX : gradeX;
    if (
      editingMergeRule?.targetMasterClassId &&
      !base.some((mc) => mc.id === editingMergeRule.targetMasterClassId)
    ) {
      const existingTarget = activeMasterClasses.find(
        (mc) => mc.id === editingMergeRule.targetMasterClassId,
      );
      if (existingTarget) return [existingTarget, ...base];
    }
    return base;
  }, [activeMasterClasses, editingMergeRule]);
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

  const masterClassMap = useMemo(() => {
    const map: Record<string, MasterClass> = {};
    masterClasses.forEach((mc) => {
      map[mc.id] = mc;
    });
    return map;
  }, [masterClasses]);

  const masterSubjectMap = useMemo(() => {
    const map: Record<string, MasterSubject> = {};
    masterSubjects.forEach((ms) => {
      map[ms.id] = ms;
    });
    return map;
  }, [masterSubjects]);

  // Class Promotion (Naik Kelas Ketat 1 Tingkat Jurusan Sama)
  const [promoteModalOpen, setPromoteModalOpen] = useState(false);
  const [promotingStudents, setPromotingStudents] = useState(false);
  const [promoteNotice, setPromoteNotice] = useState('');

  // X OTO Specialization Manager (TKR / TAB untuk Kelas XI)
  const [otoTrackModalOpen, setOtoTrackModalOpen] = useState(false);
  const [otoTrackDraft, setOtoTrackDraft] = useState<Record<string, OtoTrackCode | ''>>({});
  const [otoTrackSearch, setOtoTrackSearch] = useState('');
  const [otoTrackFilter, setOtoTrackFilter] = useState<'all' | 'TKR' | 'TAB' | 'unset'>('all');
  const [savingOtoTracks, setSavingOtoTracks] = useState(false);
  const [otoTrackNotice, setOtoTrackNotice] = useState('');

  // Separate Major Transfer Menu (Pindah Jurusan Siswa)
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferSourceClassId, setTransferSourceClassId] = useState('');
  const [transferTargetClassId, setTransferTargetClassId] = useState('');
  const [transferTargetOtoTrack, setTransferTargetOtoTrack] = useState<OtoTrackCode | ''>('');
  const [transferSelectedIds, setTransferSelectedIds] = useState<string[]>([]);
  const [transferSearch, setTransferSearch] = useState('');
  const [transferringStudents, setTransferringStudents] = useState(false);
  const [transferNotice, setTransferNotice] = useState('');

  const activeMasterStudents = useMemo(
    () => masterStudents.filter((s) => s.active !== false),
    [masterStudents],
  );

  const archivedMasterStudents = useMemo(
    () => masterStudents.filter((s) => s.active === false),
    [masterStudents],
  );

  const gradeXOtoClasses = useMemo(
    () => activeMasterClasses.filter((mc) => isGradeXOtoClass(mc, masterMajorMap)),
    [activeMasterClasses, masterMajorMap],
  );

  const gradeXOtoClassIds = useMemo(
    () => new Set(gradeXOtoClasses.map((mc) => mc.id)),
    [gradeXOtoClasses],
  );

  const gradeXOtoStudents = useMemo(
    () => activeMasterStudents.filter((stu) => gradeXOtoClassIds.has(stu.masterClassId)),
    [activeMasterStudents, gradeXOtoClassIds],
  );

  const otoUnassignedCount = useMemo(
    () => gradeXOtoStudents.filter((stu) => !getStudentOtoTrack(stu, masterMajorMap)).length,
    [gradeXOtoStudents, masterMajorMap],
  );

  const otoTrackOptions = useMemo(
    () =>
      OTO_TRACK_CODES.map((track) =>
        resolveOtoMajorOption(track, activeMasterClasses, activeMasterMajors),
      ),
    [activeMasterClasses, activeMasterMajors],
  );

  const promotionPreview = useMemo(() => {
    const gradeOrder: Record<GradeLevel, number> = { XII: 0, XI: 1, X: 2, Lainnya: 3 };
    const sortedClasses = [...activeMasterClasses].sort(
      (a, b) =>
        (gradeOrder[a.gradeLevel] ?? 3) - (gradeOrder[b.gradeLevel] ?? 3) ||
        a.name.localeCompare(b.name, 'id'),
    );

    const rows = sortedClasses.map((mc) => {
      const studentsInClass = activeMasterStudents.filter((s) => s.masterClassId === mc.id);
      const count = studentsInClass.length;

      if (mc.gradeLevel === 'XII') {
        return {
          sourceClass: mc,
          count,
          kind: 'graduate' as const,
          targetClass: null as MasterClass | null,
          otoSplit: null,
          blocker: null as string | null,
        };
      }

      if (isGradeXOtoClass(mc, masterMajorMap)) {
        const tkrCount = studentsInClass.filter(
          (s) => getStudentOtoTrack(s, masterMajorMap) === 'TKR',
        ).length;
        const tabCount = studentsInClass.filter(
          (s) => getStudentOtoTrack(s, masterMajorMap) === 'TAB',
        ).length;
        const unsetCount = count - tkrCount - tabCount;
        const tkrClass = findOtoGradeXITargetClass('TKR', activeMasterClasses, masterMajorMap);
        const tabClass = findOtoGradeXITargetClass('TAB', activeMasterClasses, masterMajorMap);
        let blocker: string | null = null;
        if (count > 0) {
          if (unsetCount > 0) {
            blocker = `${unsetCount} siswa belum diatur jurusan TKR/TAB`;
          } else if (tkrCount > 0 && !tkrClass) {
            blocker = 'Kelas XI TKR belum tersedia di Data Induk Kelas';
          } else if (tabCount > 0 && !tabClass) {
            blocker = 'Kelas XI TAB belum tersedia di Data Induk Kelas';
          }
        }
        return {
          sourceClass: mc,
          count,
          kind: 'oto_split' as const,
          targetClass: null as MasterClass | null,
          otoSplit: { tkrCount, tabCount, unsetCount, tkrClass, tabClass },
          blocker,
        };
      }

      if (mc.gradeLevel === 'X' || mc.gradeLevel === 'XI') {
        const targetClass = findSameMajorNextGradeClass(mc, activeMasterClasses, masterMajorMap);
        const nextGrade = mc.gradeLevel === 'X' ? 'XI' : 'XII';
        const blocker =
          count > 0 && !targetClass
            ? `Kelas ${nextGrade}${mc.majorName ? ` ${mc.majorName}` : ''} belum tersedia`
            : null;
        return {
          sourceClass: mc,
          count,
          kind: 'same_major' as const,
          targetClass,
          otoSplit: null,
          blocker,
        };
      }

      return {
        sourceClass: mc,
        count,
        kind: 'unsupported' as const,
        targetClass: null as MasterClass | null,
        otoSplit: null,
        blocker: null as string | null,
      };
    });

    const totalMoving = rows.reduce((sum, r) => {
      if (r.kind === 'same_major' || r.kind === 'oto_split') return sum + r.count;
      return sum;
    }, 0);
    const totalGraduating = rows.reduce((sum, r) => (r.kind === 'graduate' ? sum + r.count : sum), 0);
    const blockers = rows.filter((r) => Boolean(r.blocker));
    return { rows, totalMoving, totalGraduating, blockers };
  }, [activeMasterClasses, activeMasterStudents, masterMajorMap]);

  const filteredMasterStudents = useMemo(() => {
    if (filterMasterClassId === '__ARCHIVED__') {
      return archivedMasterStudents;
    }
    return activeMasterStudents.filter((stu) => {
      if (filterMasterClassId && stu.masterClassId !== filterMasterClassId) return false;
      return true;
    });
  }, [activeMasterStudents, archivedMasterStudents, filterMasterClassId]);

  useStickyTableScroll(
    masterStudentsScrollRef,
    `${masterTab}:${filteredMasterStudents.length > 0}`,
  );

  const parseBulkRows = (text: string, isTargetXOto: boolean) => {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return lines.map((line) => {
      const parts = line.split(/[|,\t;]+/).map((p) => p.trim());
      let nis = '';
      let name = parts[0] || '';
      let gender: 'L' | 'P' = 'L';
      let rawTrack = '';

      if (parts.length >= 2 && /^\d+/.test(parts[0])) {
        nis = parts[0];
        name = parts[1];
        if (parts[2]?.toUpperCase() === 'P') gender = 'P';
        else if (parts[2]?.toUpperCase() === 'L') gender = 'L';
        else if (parts[2] && resolveOtoTrackCode(parts[2])) rawTrack = parts[2];
        if (parts[3]) rawTrack = parts[3];
      } else if (parts.length >= 2) {
        if (parts[1]?.toUpperCase() === 'P' || parts[1]?.toUpperCase() === 'L') {
          gender = parts[1].toUpperCase() === 'P' ? 'P' : 'L';
          if (parts[2]) rawTrack = parts[2];
        } else {
          rawTrack = parts[1];
        }
      }

      const detectedTrack = isTargetXOto ? resolveOtoTrackCode(rawTrack) : null;
      const trackInfo = detectedTrack
        ? resolveOtoMajorOption(detectedTrack, activeMasterClasses, activeMasterMajors)
        : null;

      return {
        nis,
        name,
        gender,
        nextMajorId: trackInfo?.majorId || '',
        nextMajorName: trackInfo?.majorName || '',
      };
    });
  };

  // ==================== CLASS HANDLERS ====================
  const buildAutoMasterClassName = (
    grade: GradeLevel,
    major?: { name?: string; code?: string } | null,
  ): string => {
    const gradeLabel = grade === 'Lainnya' ? '' : grade;
    const majorToken = (major?.code || major?.name || '').trim();
    const isGeneralMajor = !majorToken || /^umum$/i.test(majorToken);
    if (isGeneralMajor) {
      return gradeLabel;
    }
    return gradeLabel ? `${gradeLabel} ${majorToken}` : majorToken;
  };

  const resolveSelectedMajorForAutoName = (majorId: string) => {
    if (!majorId) return null;
    if (masterMajorMap[majorId]) return masterMajorMap[majorId];
    if (editingMClass?.majorId === majorId && editingMClass.majorName) {
      return { name: editingMClass.majorName, code: '' };
    }
    return null;
  };

  const openNewMasterClass = () => {
    const initialMajorId = activeMasterMajors[0]?.id || '';
    const initialMajor = initialMajorId ? masterMajorMap[initialMajorId] || null : null;
    setEditingMClass(null);
    setMClassGradeLevel('X');
    setMClassMajorId(initialMajorId);
    setMClassName(buildAutoMasterClassName('X', initialMajor));
    setMClassNameAutoSync(true);
    setMClassHomeroom('');
    setAddingInlineMajor(false);
    setInlineMajorName('');
    setInlineMajorCode('');
    setMClassModalOpen(true);
  };

  const openEditMasterClass = (mc: MasterClass) => {
    const existingMajor = mc.majorId
      ? masterMajorMap[mc.majorId] || (mc.majorName ? { name: mc.majorName, code: '' } : null)
      : null;
    const expectedAuto = buildAutoMasterClassName(mc.gradeLevel, existingMajor);
    setEditingMClass(mc);
    setMClassName(mc.name);
    setMClassNameAutoSync(mc.name.trim() === expectedAuto.trim());
    setMClassGradeLevel(mc.gradeLevel);
    setMClassMajorId(mc.majorId || '');
    setMClassHomeroom(mc.homeroomTeacher || '');
    setAddingInlineMajor(false);
    setInlineMajorName('');
    setInlineMajorCode('');
    setMClassModalOpen(true);
  };

  const handleMasterGradeChange = (nextGrade: GradeLevel) => {
    setMClassGradeLevel(nextGrade);
    if (mClassNameAutoSync || !mClassName.trim()) {
      const majorForName =
        addingInlineMajor && (inlineMajorCode.trim() || inlineMajorName.trim())
          ? { name: inlineMajorName.trim(), code: inlineMajorCode.trim().toUpperCase() }
          : resolveSelectedMajorForAutoName(mClassMajorId);
      setMClassName(buildAutoMasterClassName(nextGrade, majorForName));
      setMClassNameAutoSync(true);
    }
  };

  const handleMasterMajorChange = (nextMajorId: string) => {
    setMClassMajorId(nextMajorId);
    if (mClassNameAutoSync || !mClassName.trim()) {
      const majorForName = resolveSelectedMajorForAutoName(nextMajorId);
      setMClassName(buildAutoMasterClassName(mClassGradeLevel, majorForName));
      setMClassNameAutoSync(true);
    }
  };

  const handleCreateInlineMajor = async () => {
    const trimmedName = inlineMajorName.trim();
    const trimmedCode = inlineMajorCode.trim().toUpperCase();
    if (!trimmedName) return;
    setSavingInlineMajor(true);
    try {
      const existingMatch = activeMasterMajors.find(
        (mm) => mm.name.trim().toLowerCase() === trimmedName.toLowerCase(),
      );
      const majorId = existingMatch
        ? existingMatch.id
        : await saveMasterMajor({
            name: trimmedName,
            code: trimmedCode,
            active: true,
          });
      await onReloadMasterData();
      setMClassMajorId(majorId);
      if (mClassNameAutoSync || !mClassName.trim()) {
        const majorForName = existingMatch || { name: trimmedName, code: trimmedCode };
        setMClassName(buildAutoMasterClassName(mClassGradeLevel, majorForName));
        setMClassNameAutoSync(true);
      }
      setAddingInlineMajor(false);
      setInlineMajorName('');
      setInlineMajorCode('');
    } finally {
      setSavingInlineMajor(false);
    }
  };

  const handleSaveMasterClass = async (e: React.FormEvent) => {
    e.preventDefault();
    let finalClassName = mClassName.trim();
    if (!finalClassName && !addingInlineMajor) return;
    setSavingMClass(true);
    try {
      let resolvedMajorId = mClassMajorId;
      let resolvedMajorName = resolvedMajorId
        ? masterMajorMap[resolvedMajorId]?.name ||
          (editingMClass?.majorId === resolvedMajorId ? editingMClass.majorName : '') ||
          ''
        : '';

      if (addingInlineMajor && inlineMajorName.trim()) {
        const trimmedName = inlineMajorName.trim();
        const trimmedCode = inlineMajorCode.trim().toUpperCase();
        const existingMatch = activeMasterMajors.find(
          (mm) => mm.name.trim().toLowerCase() === trimmedName.toLowerCase(),
        );
        if (existingMatch) {
          resolvedMajorId = existingMatch.id;
          resolvedMajorName = existingMatch.name;
        } else {
          resolvedMajorId = await saveMasterMajor({
            name: trimmedName,
            code: trimmedCode,
            active: true,
          });
          resolvedMajorName = trimmedName.slice(0, FIELD_LIMITS.majorNameMax);
        }
        if (mClassNameAutoSync || !finalClassName) {
          finalClassName = buildAutoMasterClassName(
            mClassGradeLevel,
            existingMatch || { name: trimmedName, code: trimmedCode },
          );
        }
      }

      if (!finalClassName) return;

      const savedMasterId = await saveMasterClass({
        id: editingMClass?.id,
        name: finalClassName,
        gradeLevel: mClassGradeLevel,
        majorId: resolvedMajorId,
        majorName: resolvedMajorName,
        homeroomTeacher: mClassHomeroom,
        active: true,
      });

      if (editingMClass) {
        await syncMasterClassDependents({
          masterClassId: savedMasterId,
          name: finalClassName,
          previousName: editingMClass.name,
          gradeLevel: mClassGradeLevel,
          majorId: resolvedMajorId,
          majorName: resolvedMajorName,
          masterStudents,
          isAdminUser: isAdmin,
        });
        await onReloadWorkspaceClasses?.();
      }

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
      description: `Tingkat ${mc.gradeLevel}${mc.majorName ? ` · Jurusan ${mc.majorName}` : ''}.`,
      onConfirm: async () => {
        await deleteMasterClass(mc.id);
        await onReloadMasterData();
      },
    });
  };

  // ==================== SUBJECT HANDLERS ====================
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

  // ==================== STUDENT HANDLERS ====================
  const openNewMasterStudent = () => {
    const defaultClassId =
      filterMasterClassId && filterMasterClassId !== '__ARCHIVED__'
        ? filterMasterClassId
        : activeMasterClasses[0]?.id || '';
    setEditingMStudent(null);
    setMStuClassId(defaultClassId);
    setMStuNis('');
    setMStuName('');
    setMStuGender('L');
    setMStuOtoTrack('');
    setMStudentModalOpen(true);
  };

  const openEditMasterStudent = (stu: MasterStudent) => {
    setEditingMStudent(stu);
    setMStuClassId(stu.masterClassId);
    setMStuNis(stu.nis || '');
    setMStuName(stu.name);
    setMStuGender(stu.gender);
    setMStuOtoTrack(getStudentOtoTrack(stu, masterMajorMap) || '');
    setMStudentModalOpen(true);
  };

  const handleSaveMasterStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mStuClassId || !mStuName.trim()) return;
    const mc = masterClassMap[mStuClassId];
    if (!mc) return;
    const existingInClass = masterStudents.filter((s) => s.masterClassId === mStuClassId);
    const isXOto = isGradeXOtoClass(mc, masterMajorMap);
    const resolvedTrack =
      isXOto && mStuOtoTrack
        ? resolveOtoMajorOption(mStuOtoTrack, activeMasterClasses, activeMasterMajors)
        : null;

    setSavingMStudent(true);
    try {
      await saveMasterStudent({
        id: editingMStudent?.id,
        masterClassId: mStuClassId,
        gradeLevel: mc.gradeLevel,
        majorId: mc.majorId || '',
        majorName: mc.majorName || '',
        nextMajorId: resolvedTrack?.majorId || '',
        nextMajorName: resolvedTrack?.majorName || '',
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
    const defaultClassId =
      filterMasterClassId && filterMasterClassId !== '__ARCHIVED__'
        ? filterMasterClassId
        : activeMasterClasses[0]?.id || '';
    setMBulkClassId(defaultClassId);
    setMBulkText('');
    setMBulkOpen(true);
  };

  const handleMasterBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mBulkClassId || !mBulkText.trim()) return;
    const mc = masterClassMap[mBulkClassId];
    if (!mc) return;
    const parsed = parseBulkRows(mBulkText, isGradeXOtoClass(mc, masterMajorMap));
    if (parsed.length === 0) return;

    const existingInClass = masterStudents.filter((s) => s.masterClassId === mBulkClassId);

    setImportingMBulk(true);
    try {
      await bulkImportMasterStudents(
        {
          masterClassId: mBulkClassId,
          gradeLevel: mc.gradeLevel,
          majorId: mc.majorId || '',
          majorName: mc.majorName || '',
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
      description: `NIS: ${stu.nis || '-'} · Kelas ${mc?.name || '-'}.`,
      onConfirm: async () => {
        await deleteMasterStudent(stu.id);
        await onReloadMasterData();
      },
    });
  };

  // ==================== X OTO SPECIALIZATION HANDLERS ====================
  const openOtoTrackModal = () => {
    const initialDraft: Record<string, OtoTrackCode | ''> = {};
    gradeXOtoStudents.forEach((stu) => {
      initialDraft[stu.id] = getStudentOtoTrack(stu, masterMajorMap) || '';
    });
    setOtoTrackDraft(initialDraft);
    setOtoTrackSearch('');
    setOtoTrackFilter('all');
    setOtoTrackNotice('');
    setOtoTrackModalOpen(true);
  };

  const handleSaveOtoTracks = async () => {
    setSavingOtoTracks(true);
    setOtoTrackNotice('');
    try {
      const updates = gradeXOtoStudents.map((stu) => {
        const chosen = otoTrackDraft[stu.id] || '';
        if (!chosen) {
          return { student: stu, nextMajorId: '', nextMajorName: '' };
        }
        const opt = resolveOtoMajorOption(chosen, activeMasterClasses, activeMasterMajors);
        return {
          student: stu,
          nextMajorId: opt.majorId,
          nextMajorName: opt.majorName,
        };
      });
      await saveOtoStudentTracks({ updates });
      await onReloadMasterData();
      setOtoTrackModalOpen(false);
    } catch (err) {
      setOtoTrackNotice(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan jurusan Kelas X OTO.',
      );
    } finally {
      setSavingOtoTracks(false);
    }
  };

  // ==================== MAJOR TRANSFER (PINDAH JURUSAN) HANDLERS ====================
  const getSameGradeTransferTargets = (sourceClassId: string): MasterClass[] => {
    const srcCls = masterClassMap[sourceClassId];
    if (!srcCls) return [];
    return activeMasterClasses.filter(
      (c) => c.id !== srcCls.id && c.gradeLevel === srcCls.gradeLevel,
    );
  };

  const openTransferModal = (preselectedStudent?: MasterStudent) => {
    const classesWithStudents = activeMasterClasses.filter((mc) =>
      activeMasterStudents.some((s) => s.masterClassId === mc.id),
    );
    const defaultSourceId =
      preselectedStudent?.masterClassId ||
      (filterMasterClassId &&
      filterMasterClassId !== '__ARCHIVED__' &&
      activeMasterStudents.some((s) => s.masterClassId === filterMasterClassId)
        ? filterMasterClassId
        : classesWithStudents[0]?.id || activeMasterClasses[0]?.id || '');

    const targetOptions = getSameGradeTransferTargets(defaultSourceId);
    setTransferSourceClassId(defaultSourceId);
    setTransferTargetClassId(targetOptions[0]?.id || '');
    setTransferTargetOtoTrack('');
    setTransferSelectedIds(preselectedStudent ? [preselectedStudent.id] : []);
    setTransferSearch('');
    setTransferNotice('');
    setTransferModalOpen(true);
  };

  const handleTransferSourceClassChange = (nextSourceId: string) => {
    setTransferSourceClassId(nextSourceId);
    setTransferSelectedIds([]);
    const targets = getSameGradeTransferTargets(nextSourceId);
    setTransferTargetClassId(targets[0]?.id || '');
    setTransferTargetOtoTrack('');
    setTransferNotice('');
  };

  const handleConfirmMajorTransfer = async () => {
    const targetCls = masterClassMap[transferTargetClassId];
    if (!targetCls) {
      setTransferNotice('Pilih kelas jurusan tujuan terlebih dahulu.');
      return;
    }
    if (transferSelectedIds.length === 0) {
      setTransferNotice('Pilih minimal satu siswa yang akan dipindahkan jurusannya.');
      return;
    }
    const targetIsXOto = isGradeXOtoClass(targetCls, masterMajorMap);
    if (targetIsXOto && !transferTargetOtoTrack) {
      setTransferNotice('Pilih jurusan lanjutan kelas XI (TKR atau TAB) untuk siswa yang masuk ke X OTO.');
      return;
    }
    const otoOpt =
      targetIsXOto && transferTargetOtoTrack
        ? resolveOtoMajorOption(transferTargetOtoTrack, activeMasterClasses, activeMasterMajors)
        : null;

    setTransferringStudents(true);
    setTransferNotice('');
    try {
      await transferMasterStudentsMajor({
        studentIds: transferSelectedIds,
        targetMasterClass: targetCls,
        masterStudents,
        masterClasses,
        masterMajors,
        nextMajorId: otoOpt?.majorId || '',
        nextMajorName: otoOpt?.majorName || '',
      });
      await onReloadMasterData();
      if (onReloadWorkspaceClasses) await onReloadWorkspaceClasses();
      setTransferModalOpen(false);
    } catch (err) {
      setTransferNotice(
        err instanceof Error ? err.message : 'Gagal memindahkan jurusan siswa.',
      );
    } finally {
      setTransferringStudents(false);
    }
  };

  // ==================== STUDENT MERGE RULE HANDLERS ====================
  const openNewMergeRule = () => {
    const defaultTarget =
      activeMasterClasses.find((mc) => mc.gradeLevel === 'X' && isGeneralMajorClass(mc)) ||
      activeMasterClasses.find((mc) => mc.gradeLevel === 'X') ||
      mergeableMasterClasses[0];
    const defaultSubject = activeMasterSubjects[0];
    setEditingMergeRule(null);
    setMergeTargetClassId(defaultTarget?.id || '');
    setMergeSubjectId(defaultSubject?.id || '');
    const gradeXSources = mergeableMasterClasses
      .filter((mc) => mc.gradeLevel === 'X')
      .map((mc) => mc.id);
    if (gradeXSources.length > 0) {
      setMergeSourceClassIds(gradeXSources);
    } else if (defaultTarget && !isGeneralMajorClass(defaultTarget)) {
      setMergeSourceClassIds([defaultTarget.id]);
    } else {
      setMergeSourceClassIds([]);
    }
    setMergeApplyToSources(true);
    setMergeModalOpen(true);
  };

  const openEditMergeRule = (rule: MasterStudentMergeRule) => {
    setEditingMergeRule(rule);
    setMergeTargetClassId(rule.targetMasterClassId);
    setMergeSubjectId(rule.masterSubjectId);
    setMergeSourceClassIds(rule.sourceMasterClassIds || []);
    setMergeApplyToSources(Boolean(rule.applyToSourceClasses));
    setMergeModalOpen(true);
  };

  const toggleSourceClassId = (id: string) => {
    setMergeSourceClassIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSaveMergeRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeTargetClassId || !mergeSubjectId || mergeSourceClassIds.length === 0) return;
    const targetCls = masterClassMap[mergeTargetClassId];
    const targetSub = masterSubjectMap[mergeSubjectId];
    if (!targetCls || !targetSub) return;

    setSavingMergeRule(true);
    try {
      await saveMasterMergeRule({
        id: editingMergeRule?.id,
        targetMasterClassId: targetCls.id,
        targetMasterClassName: targetCls.name,
        masterSubjectId: targetSub.id,
        masterSubjectName: targetSub.name,
        sourceMasterClassIds: mergeSourceClassIds,
        sourceMajorIds: [],
        applyToSourceClasses: mergeApplyToSources,
        active: true,
      });
      setMergeModalOpen(false);
      await onReloadMasterData();
    } finally {
      setSavingMergeRule(false);
    }
  };

  const handleDeleteMergeRule = (rule: MasterStudentMergeRule) => {
    requestDelete({
      key: `mergeRule:${rule.id}`,
      title: 'Menghapus Aturan Penggabungan Siswa',
      targetLabel: `${rule.targetMasterClassName} · ${rule.masterSubjectName}`,
      description: 'Siswa pada kelas dan mapel ini akan kembali dimuat sesuai kelas asalnya masing-masing.',
      onConfirm: async () => {
        await deleteMasterMergeRule(rule.id);
        await onReloadMasterData();
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl font-bold font-display tracking-tight text-slate-900 dark:text-slate-100">
              Dasbor Data Induk Sekolah
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              Kelola kelas induk, mata pelajaran, daftar siswa, kenaikan kelas, serta aturan penggabungan siswa Kelas X untuk Evaluasi Belajar dan Ekspor Excel.
            </p>
          </div>
        </div>
      </div>

      {/* Summary KPI Row */}
      <div
        className={`grid gap-3 ${
          permittedTabs.length === 1
            ? 'grid-cols-1 max-w-xs'
            : permittedTabs.length === 2
              ? 'grid-cols-2'
              : permittedTabs.length === 3
                ? 'grid-cols-2 lg:grid-cols-3'
                : 'grid-cols-2 lg:grid-cols-4'
        }`}
      >
        {permittedTabs.includes('classes') && (
          <button
            type="button"
            onClick={() => setMasterTab('classes')}
            className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer ${
              masterTab === 'classes'
                ? 'bg-teal-50/70 dark:bg-teal-950/40 border-teal-300 dark:border-teal-700'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
            }`}
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">Kelas Induk</p>
            <p className="text-2xl font-bold font-mono mt-1">{masterClasses.length}</p>
          </button>
        )}
        {permittedTabs.includes('subjects') && (
          <button
            type="button"
            onClick={() => setMasterTab('subjects')}
            className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer ${
              masterTab === 'subjects'
                ? 'bg-teal-50/70 dark:bg-teal-950/40 border-teal-300 dark:border-teal-700'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
            }`}
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">Mata Pelajaran</p>
            <p className="text-2xl font-bold font-mono mt-1">{masterSubjects.length}</p>
          </button>
        )}
        {permittedTabs.includes('students') && (
          <button
            type="button"
            onClick={() => setMasterTab('students')}
            className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer ${
              masterTab === 'students'
                ? 'bg-teal-50/70 dark:bg-teal-950/40 border-teal-300 dark:border-teal-700'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
            }`}
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">Siswa Induk</p>
            <p className="text-2xl font-bold font-mono mt-1">{masterStudents.length}</p>
          </button>
        )}
        {permittedTabs.includes('merge') && (
          <button
            type="button"
            onClick={() => setMasterTab('merge')}
            className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer ${
              masterTab === 'merge'
                ? 'bg-teal-50/70 dark:bg-teal-950/40 border-teal-300 dark:border-teal-700'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
            }`}
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">Aturan Gabung Siswa</p>
            <p className="text-2xl font-bold font-mono mt-1">{masterMergeRules.length}</p>
          </button>
        )}
      </div>

      {/* Main Card */}
      <div
        data-academic-table-card="true"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
      >
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <AdaptiveTabGroup
            layoutGroupId="master-data-tabs"
            ariaLabel="Navigasi data induk sekolah"
            variant="surface"
            value={masterTab}
            onChange={(next) => setMasterTab(next)}
            items={[
              ...(permittedTabs.includes('classes')
                ? [
                    {
                      id: 'classes' as const,
                      label: `Kelas (${masterClasses.length})`,
                      icon: Layers,
                      tone: 'teal' as const,
                    },
                  ]
                : []),
              ...(permittedTabs.includes('subjects')
                ? [
                    {
                      id: 'subjects' as const,
                      label: `Mata Pelajaran (${masterSubjects.length})`,
                      icon: BookOpen,
                      tone: 'blue' as const,
                    },
                  ]
                : []),
              ...(permittedTabs.includes('students')
                ? [
                    {
                      id: 'students' as const,
                      label: `Daftar Siswa (${activeMasterStudents.length})`,
                      icon: Users,
                      tone: 'emerald' as const,
                    },
                  ]
                : []),
              ...(permittedTabs.includes('merge')
                ? [
                    {
                      id: 'merge' as const,
                      label: `Gabung Siswa (${masterMergeRules.length})`,
                      icon: GitMerge,
                      tone: 'orange' as const,
                    },
                  ]
                : []),
            ] satisfies AdaptiveTabItem<MasterTabId>[]}
          />

          {masterTab === 'classes' && (
            <button
              type="button"
              onClick={openNewMasterClass}
              className="h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Kelas Induk
            </button>
          )}
          {masterTab === 'subjects' && (
            <button
              type="button"
              onClick={openNewMasterSubject}
              className="h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Mapel Induk
            </button>
          )}
          {masterTab === 'students' && (
            <div className="flex flex-wrap items-center gap-2">
              {gradeXOtoClasses.length > 0 && (
                <button
                  type="button"
                  onClick={openOtoTrackModal}
                  disabled={gradeXOtoStudents.length === 0}
                  className="h-[44px] inline-flex items-center gap-1.5 px-3 py-2 border border-teal-300 dark:border-teal-700 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200 text-xs font-semibold rounded-xl hover:bg-teal-100 dark:hover:bg-teal-900/50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Compass className="w-3.5 h-3.5" />
                  Jurusan X OTO
                  {otoUnassignedCount > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-800 dark:text-amber-200 font-mono text-[10px] font-bold">
                      {otoUnassignedCount} belum
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => openTransferModal()}
                disabled={activeMasterStudents.length === 0 || activeMasterClasses.length < 2}
                className="h-[44px] inline-flex items-center gap-1.5 px-3 py-2 border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200 text-xs font-semibold rounded-xl hover:bg-sky-100 dark:hover:bg-sky-900/50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Pindah Jurusan
              </button>
              <button
                type="button"
                onClick={() => {
                  setPromoteNotice('');
                  setPromoteModalOpen(true);
                }}
                disabled={activeMasterStudents.length === 0}
                className="h-[44px] inline-flex items-center gap-1.5 px-3 py-2 border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-xs font-semibold rounded-xl hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                Naik Kelas
              </button>
              <button
                type="button"
                onClick={openMasterBulkImport}
                disabled={activeMasterClasses.length === 0}
                className="h-[44px] inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Impor Banyak Siswa
              </button>
              <button
                type="button"
                onClick={openNewMasterStudent}
                disabled={activeMasterClasses.length === 0}
                className="h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Tambah Siswa Induk
              </button>
            </div>
          )}
          {masterTab === 'merge' && (
            <button
              type="button"
              onClick={openNewMergeRule}
              disabled={mergeableMasterClasses.length === 0 || activeMasterSubjects.length === 0}
              className="h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
            >
              <GitMerge className="w-3.5 h-3.5" />
              Tentukan Penggabungan Siswa
            </button>
          )}
        </div>

        <div className="p-4 sm:p-5">
          {masterTab === 'classes' && (
            masterClasses.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                <Layers className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Belum ada kelas induk terdaftar
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Tambahkan kelas dasar gabungan tingkat &amp; jurusan (misal: X OTO) agar Guru Pengampu tinggal memilih lalu menentukan tahun ajaran dan semesternya.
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
                          {mc.majorName ? `Jurusan: ${mc.majorName} · ` : ''}
                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {stuCount} siswa
                          </span>
                        </p>
                        {mc.homeroomTeacher && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            Wali Kelas: {mc.homeroomTeacher}
                          </p>
                        )}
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
                          Pilihan Kejuruan (B5) · Per Jurusan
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
                  Daftarkan siswa berdasarkan <strong>Kelas Induk</strong> (misal: X OTO) di sini. Untuk menggabungkan siswa pada kelas &amp; mata pelajaran tertentu (misalnya seluruh siswa Kelas X pada mapel umum), atur di tab <strong>Gabung Siswa</strong>.
                </span>
              </div>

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
                    { value: '', label: `Semua Kelas Aktif (${activeMasterStudents.length} siswa)` },
                    ...masterClasses.map((mc) => ({
                      value: mc.id,
                      label: `${mc.name} (${activeMasterStudents.filter((s) => s.masterClassId === mc.id).length})`,
                    })),
                    ...(archivedMasterStudents.length > 0
                      ? [{ value: '__ARCHIVED__', label: `Arsip / Lulus (${archivedMasterStudents.length} siswa)` }]
                      : []),
                  ]}
                />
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
                <div className="-mx-4 sm:-mx-5 -mb-4 sm:-mb-5 border-t border-slate-100 dark:border-slate-800/80">
                  <AcademicTableViewport ref={masterStudentsScrollRef} height="docked">
                    <table className={`${ACADEMIC_TABLE_TOKENS.table} text-xs sm:text-[13px]`}>
                      <thead className={ACADEMIC_TABLE_TOKENS.thead}>
                        <tr className={ACADEMIC_TABLE_TOKENS.theadRow}>
                          <th className={`${ACADEMIC_TABLE_TOKENS.th} hidden sm:table-cell py-2.5 px-3.5 w-12 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 0))}`}>No</th>
                          <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3.5 transition-colors whitespace-nowrap ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 1))}`}>NIS</th>
                          <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3.5 transition-colors whitespace-nowrap ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 2))}`}>Nama Lengkap</th>
                          <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3 w-14 text-center transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 3))}`}>L/P</th>
                          <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3.5 transition-colors whitespace-nowrap ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 4))}`}>Kelas</th>
                          <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3.5 text-right w-28 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 5))}`}>Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredMasterStudents.map((stu, idx) => {
                          const mc = masterClassMap[stu.masterClassId];
                          return (
                            <tr key={stu.id} className={ACADEMIC_TABLE_TOKENS.row}>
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
                                title={stu.name}
                                onClick={() => selectCell(idx, 2, true)}
                                className={`py-2.5 px-3.5 font-medium text-slate-900 dark:text-slate-100 border-b border-slate-100/90 dark:border-slate-800/70 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 2))}`}
                              >
                                {formatAdaptiveStudentName(stu.name, adaptiveNameTier)}
                              </td>
                              <td
                                onClick={() => selectCell(idx, 3, true)}
                                className={`py-2.5 px-3 text-center text-xs text-slate-600 dark:text-slate-300 border-b border-slate-100/90 dark:border-slate-800/70 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 3))}`}
                              >
                                {stu.gender}
                              </td>
                              <td
                                onClick={() => selectCell(idx, 4, true)}
                                className={`py-2.5 px-3.5 text-xs text-slate-700 dark:text-slate-300 border-b border-slate-100/90 dark:border-slate-800/70 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 4))}`}
                              >
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="whitespace-nowrap">{mc?.name || '-'}</span>
                                  {mc && isGradeXOtoClass(mc, masterMajorMap) && (() => {
                                    const track = getStudentOtoTrack(stu, masterMajorMap);
                                    if (track === 'TKR') {
                                      return (
                                        <span className="px-1.5 py-0.5 rounded-md bg-teal-50/90 dark:bg-teal-950/60 text-[10px] font-bold text-teal-800 dark:text-teal-300 whitespace-nowrap">
                                          XI: TKR
                                        </span>
                                      );
                                    }
                                    if (track === 'TAB') {
                                      return (
                                        <span className="px-1.5 py-0.5 rounded-md bg-sky-50/90 dark:bg-sky-950/60 text-[10px] font-bold text-sky-800 dark:text-sky-300 whitespace-nowrap">
                                          XI: TAB
                                        </span>
                                      );
                                    }
                                    return (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openOtoTrackModal();
                                        }}
                                        className="px-1.5 py-0.5 rounded-md bg-amber-50/90 dark:bg-amber-950/50 text-[10px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-900/50 cursor-pointer transition-colors whitespace-nowrap"
                                        title="Klik untuk atur jurusan TKR/TAB"
                                      >
                                        Belum pilih TKR/TAB
                                      </button>
                                    );
                                  })()}
                                </div>
                              </td>
                              <td
                                onClick={() => selectCell(idx, 5, true)}
                                className={`py-2.5 px-3.5 text-right border-b border-slate-100/90 dark:border-slate-800/70 cursor-pointer transition-colors whitespace-nowrap ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 5))}`}
                              >
                                <div className="inline-flex items-center gap-0.5">
                                  {stu.active !== false && activeMasterClasses.length >= 2 && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openTransferModal(stu);
                                      }}
                                      className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer transition-colors"
                                      title="Pindah Jurusan"
                                    >
                                      <ArrowLeftRight className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openEditMasterStudent(stu);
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
                                      handleDeleteMasterStudent(stu);
                                    }}
                                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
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
                  </AcademicTableViewport>
                </div>
              )}
            </div>
          )}

          {masterTab === 'merge' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/70 text-xs text-teal-900 dark:text-teal-200 flex items-start gap-2.5">
                <GitMerge className="w-4 h-4 shrink-0 mt-0.5 text-teal-700 dark:text-teal-400" />
                <span>
                  Aturan penggabungan siswa Kelas X ini <strong>hanya berlaku pada modul Evaluasi Belajar dan Ekspor Excel</strong>. Pada modul <strong>Penilaian</strong> dan <strong>Daftar Hadir</strong>, data siswa tetap terpisah per kelas jurusan masing-masing.
                </span>
              </div>

              {masterMergeRules.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                  <GitMerge className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Belum ada aturan penggabungan siswa
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                    Secara bawaan, siswa tampil sesuai kelas dan jurusannya. Klik &quot;Tentukan Penggabungan Siswa&quot; jika pada kelas dan mapel tertentu siswanya digabung.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {masterMergeRules.map((rule) => {
                    const sourceNames = rule.sourceMasterClassIds
                      .map((id) => masterClassMap[id]?.name)
                      .filter(Boolean);
                    const mergedCount = masterStudents.filter(
                      (s) =>
                        s.active !== false &&
                        rule.sourceMasterClassIds.includes(s.masterClassId),
                    ).length;

                    return (
                      <div
                        key={rule.id}
                        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300">
                              {masterClassMap[rule.targetMasterClassId]?.name || rule.targetMasterClassName}
                            </span>
                            <span className="text-xs text-slate-400">·</span>
                            <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                              {masterSubjectMap[rule.masterSubjectId]?.name || rule.masterSubjectName}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            Gabungan kelas:{' '}
                            <span className="font-semibold">
                              {sourceNames.length > 0 ? sourceNames.join(', ') : `${rule.sourceMasterClassIds.length} kelas`}
                            </span>
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Total siswa tergabung:{' '}
                            <span className="font-mono font-semibold text-teal-700 dark:text-teal-400">
                              {mergedCount} siswa
                            </span>
                          </p>
                          {rule.applyToSourceClasses && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Berlaku otomatis untuk seluruh kelas sumber di atas pada mapel ini
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditMergeRule(rule)}
                            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Edit Aturan Gabung"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMergeRule(rule)}
                            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title="Hapus Aturan Gabung"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ==================== MODAL KELAS INDUK ==================== */}
      <AnimatePresence>
        {mClassModalOpen && (
          <ModalOverlay
            key="master-class-modal"
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  {editingMClass ? (
                    <Edit3 className="w-4 h-4" />
                  ) : (
                    <Layers className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {editingMClass ? 'Edit Kelas Induk' : 'Tambah Kelas Induk'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Atur tingkat, jurusan, nama kelas, dan wali kelas standar.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMClassModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMasterClass} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
              <div>
                <label className="block text-xs font-semibold mb-1.5">Tingkat</label>
                <SeamlessSelect
                  ariaLabel="Tingkat Kelas Induk"
                  value={mClassGradeLevel}
                  onChange={(val) => handleMasterGradeChange(val as GradeLevel)}
                  options={GRADE_LEVEL_OPTIONS}
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold">Jurusan</label>
                  <button
                    type="button"
                    onClick={() => {
                      const nextOpen = !addingInlineMajor;
                      setAddingInlineMajor(nextOpen);
                      if (!nextOpen) {
                        setInlineMajorName('');
                        setInlineMajorCode('');
                        if (mClassNameAutoSync) {
                          setMClassName(
                            buildAutoMasterClassName(
                              mClassGradeLevel,
                              resolveSelectedMajorForAutoName(mClassMajorId),
                            ),
                          );
                        }
                      }
                    }}
                    className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    {addingInlineMajor ? (
                      'Tutup Input Jurusan Baru'
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        Tambah Jurusan
                      </>
                    )}
                  </button>
                </div>
                <SeamlessSelect
                  ariaLabel="Jurusan Kelas Induk"
                  value={mClassMajorId}
                  onChange={handleMasterMajorChange}
                  options={[
                    { value: '', label: 'Umum / Tanpa Jurusan Khusus' },
                    ...activeMasterMajors.map((mm) => ({
                      value: mm.id,
                      label: mm.code ? `${mm.name} (${mm.code})` : mm.name,
                    })),
                    ...(mClassMajorId &&
                    !activeMasterMajors.some((mm) => mm.id === mClassMajorId) &&
                    editingMClass?.majorId === mClassMajorId &&
                    editingMClass.majorName
                      ? [{ value: mClassMajorId, label: editingMClass.majorName }]
                      : []),
                  ]}
                />
                {addingInlineMajor && (
                  <div className="p-3 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/50 dark:bg-teal-950/30 space-y-2.5">
                    <p className="text-[11px] font-semibold text-teal-900 dark:text-teal-200">
                      Tambah Jurusan Baru
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          maxLength={FIELD_LIMITS.majorNameMax}
                          value={inlineMajorName}
                          onChange={(e) => {
                            const nextName = e.target.value;
                            setInlineMajorName(nextName);
                            if (mClassNameAutoSync) {
                              const draftMajor =
                                nextName.trim() || inlineMajorCode.trim()
                                  ? { name: nextName.trim(), code: inlineMajorCode.trim().toUpperCase() }
                                  : resolveSelectedMajorForAutoName(mClassMajorId);
                              setMClassName(buildAutoMasterClassName(mClassGradeLevel, draftMajor));
                            }
                          }}
                          placeholder="Nama jurusan (mis. Teknik Otomotif)"
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <input
                          type="text"
                          maxLength={FIELD_LIMITS.majorCodeMax}
                          value={inlineMajorCode}
                          onChange={(e) => {
                            const nextCode = e.target.value;
                            setInlineMajorCode(nextCode);
                            if (mClassNameAutoSync) {
                              const draftMajor =
                                inlineMajorName.trim() || nextCode.trim()
                                  ? { name: inlineMajorName.trim(), code: nextCode.trim().toUpperCase() }
                                  : resolveSelectedMajorForAutoName(mClassMajorId);
                              setMClassName(buildAutoMasterClassName(mClassGradeLevel, draftMajor));
                            }
                          }}
                          placeholder="Kode (OTO)"
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono uppercase"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Langsung tersimpan dan dipilih untuk kelas ini.
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setAddingInlineMajor(false);
                            setInlineMajorName('');
                            setInlineMajorCode('');
                            if (mClassNameAutoSync) {
                              setMClassName(
                                buildAutoMasterClassName(
                                  mClassGradeLevel,
                                  resolveSelectedMajorForAutoName(mClassMajorId),
                                ),
                              );
                            }
                          }}
                          className="min-h-[34px] px-2.5 py-1 text-xs rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={savingInlineMajor || !inlineMajorName.trim()}
                          onClick={handleCreateInlineMajor}
                          className="min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white cursor-pointer"
                        >
                          {savingInlineMajor ? 'Menyimpan...' : 'Simpan Jurusan'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-semibold">
                    Nama Kelas (Gabungan Kelas &amp; Jurusan)
                  </label>
                  {!mClassNameAutoSync && (
                    <button
                      type="button"
                      onClick={() => {
                        const majorForName =
                          addingInlineMajor && (inlineMajorCode.trim() || inlineMajorName.trim())
                            ? { name: inlineMajorName.trim(), code: inlineMajorCode.trim().toUpperCase() }
                            : resolveSelectedMajorForAutoName(mClassMajorId);
                        setMClassName(buildAutoMasterClassName(mClassGradeLevel, majorForName));
                        setMClassNameAutoSync(true);
                      }}
                      className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      Isi Otomatis
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.classNameMax}
                  value={mClassName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setMClassName(val);
                    setMClassNameAutoSync(val.trim() === '');
                  }}
                  placeholder="Contoh: X OTO, XI, atau XI TKJ 1"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                  Terisi otomatis sesuai Tingkat dan Jurusan (bila Jurusan Umum, hanya terisi nama kelas saja seperti <strong>X</strong>). Masih bisa diedit manual jika perlu.
                </p>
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
              </div>
              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMClassModalOpen(false)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMClass}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {savingMClass ? 'Menyimpan...' : 'Simpan Kelas Induk'}
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* ==================== MODAL MAPEL INDUK ==================== */}
      <AnimatePresence>
        {mSubModalOpen && (
          <ModalOverlay
            key="master-subject-modal"
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  {editingMSub ? (
                    <Edit3 className="w-4 h-4" />
                  ) : (
                    <BookOpen className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {editingMSub ? 'Edit Mapel Induk' : 'Tambah Mapel Induk'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Tentukan nama mata pelajaran standar, KKM, dan kelompok pilihan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMSubModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMasterSubject} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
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
                    Jika dicentang, pada Kelas X hanya siswa dari jurusan terpilih yang dimuat.
                  </span>
                </span>
              </label>
              </div>
              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMSubModalOpen(false)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMSub}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {savingMSub ? 'Menyimpan...' : 'Simpan Mapel Induk'}
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* ==================== MODAL SISWA INDUK ==================== */}
      <AnimatePresence>
        {mStudentModalOpen && (
          <ModalOverlay
            key="master-student-modal"
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  {editingMStudent ? (
                    <Edit3 className="w-4 h-4" />
                  ) : (
                    <UserPlus className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {editingMStudent ? 'Edit Siswa Induk' : 'Tambah Siswa Induk'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Lengkapi kelas induk, NIS, nama lengkap, dan jenis kelamin siswa.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMStudentModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMasterStudent} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
              <div>
                <label className="block text-xs font-semibold mb-1.5">Kelas Induk</label>
                <SeamlessSelect
                  ariaLabel="Kelas Induk Siswa"
                  value={mStuClassId}
                  onChange={(val) => {
                    setMStuClassId(val);
                    const nextMc = masterClassMap[val];
                    if (!isGradeXOtoClass(nextMc, masterMajorMap)) {
                      setMStuOtoTrack('');
                    }
                  }}
                  options={activeMasterClasses.map((mc) => ({
                    value: mc.id,
                    label: mc.name,
                  }))}
                />
              </div>
              {mStuClassId && isGradeXOtoClass(masterClassMap[mStuClassId], masterMajorMap) && (
                <div className="p-3.5 rounded-xl border border-teal-200 dark:border-teal-800/70 bg-teal-50/50 dark:bg-teal-950/25 space-y-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-teal-900 dark:text-teal-200">
                      Jurusan Lanjutan Kelas XI (Khusus X OTO)
                    </label>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      Menentukan kelas jurusan otomatis saat siswa naik ke kelas XI.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {otoTrackOptions.map((opt) => {
                      const active = mStuOtoTrack === opt.track;
                      return (
                        <button
                          key={opt.track}
                          type="button"
                          onClick={() => setMStuOtoTrack(opt.track)}
                          className={`min-h-[42px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-teal-600 dark:border-teal-400 bg-teal-700 text-white shadow-xs'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-teal-400'
                          }`}
                        >
                          <span className="block text-xs font-bold">{opt.track}</span>
                          <span
                            className={`block text-[10px] truncate mt-0.5 ${
                              active ? 'text-teal-100' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {opt.targetClass ? `→ ${opt.targetClass.name}` : `Kelas XI ${opt.track}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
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
              </div>
              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMStudentModalOpen(false)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMStudent || !mStuClassId}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {savingMStudent ? 'Menyimpan...' : 'Simpan Siswa'}
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* ==================== MODAL IMPOR BANYAK SISWA INDUK ==================== */}
      <AnimatePresence>
        {mBulkOpen && (
          <ModalOverlay
            key="master-bulk-modal"
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <Upload className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    Impor Siswa Induk Sekaligus
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Tempel daftar siswa per baris untuk dimasukkan ke kelas induk tujuan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMBulkOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleMasterBulkImport} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
              <div>
                <label className="block text-xs font-semibold mb-1.5">Kelas Target</label>
                <SeamlessSelect
                  ariaLabel="Kelas Target Impor"
                  value={mBulkClassId}
                  onChange={setMBulkClassId}
                  options={activeMasterClasses.map((mc) => ({
                    value: mc.id,
                    label: mc.name,
                  }))}
                />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {mBulkClassId && isGradeXOtoClass(masterClassMap[mBulkClassId], masterMajorMap) ? (
                  <>
                    Tempel daftar siswa satu baris per siswa. Format:{' '}
                    <span className="font-mono">NIS | Nama Siswa | L/P | TKR/TAB</span> (kolom jurusan opsional, bisa diatur nanti di menu <strong>Jurusan X OTO</strong>).
                  </>
                ) : (
                  <>
                    Tempel daftar siswa satu baris per siswa. Format: <span className="font-mono">NIS | Nama Siswa | L/P</span> atau cukup <span className="font-mono">Nama Siswa</span>.
                  </>
                )}
              </p>
              <textarea
                rows={7}
                required
                value={mBulkText}
                onChange={(e) => setMBulkText(e.target.value)}
                placeholder={
                  mBulkClassId && isGradeXOtoClass(masterClassMap[mBulkClassId], masterMajorMap)
                    ? `2026001 | Ahmad Fauzi | L | TKR\n2026002 | Siti Rahma | P | TAB\nBudi Pratama | L | TKR`
                    : `2026001 | Ahmad Fauzi | L\n2026002 | Siti Rahma | P\nBudi Pratama`
                }
                className="w-full p-3.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              </div>
              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMBulkOpen(false)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={importingMBulk || !mBulkClassId}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {importingMBulk ? 'Mengimpor...' : 'Impor ke Data Induk'}
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* ==================== MODAL ATURAN GABUNG SISWA ==================== */}
      <AnimatePresence>
        {mergeModalOpen && (
          <ModalOverlay
            key="master-merge-modal"
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <form
              onSubmit={handleSaveMergeRule}
              className="flex flex-col min-h-0 flex-1"
            >
            <div className="shrink-0 flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <GitMerge className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {editingMergeRule ? 'Edit Aturan Penggabungan Siswa' : 'Tentukan Penggabungan Siswa'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Gabungkan daftar siswa lintas kelas atau jurusan untuk mata pelajaran tertentu.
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

            <div
              data-popup-scroll="true"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-4 space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Pilih Kelas Induk Utama
                </label>
                <SeamlessSelect
                  ariaLabel="Pilih Kelas Target Penggabungan"
                  value={mergeTargetClassId}
                  onChange={(val) => {
                    setMergeTargetClassId(val);
                    const targetMc = masterClassMap[val];
                    if (targetMc && !isGeneralMajorClass(targetMc) && !mergeSourceClassIds.includes(val)) {
                      setMergeSourceClassIds((prev) => [val, ...prev]);
                    }
                  }}
                  placeholder="Belum ada Kelas X (Umum)"
                  options={mergeTargetMasterClasses.map((mc) => ({
                    value: mc.id,
                    label: mc.majorName
                      ? `${mc.name} · ${mc.majorName}`
                      : isGeneralMajorClass(mc)
                        ? `${mc.name} (Umum)`
                        : mc.name,
                  }))}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Pilih Mata Pelajaran yang Siswanya Digabung
                </label>
                <SeamlessSelect
                  ariaLabel="Pilih Mata Pelajaran Penggabungan"
                  value={mergeSubjectId}
                  onChange={setMergeSubjectId}
                  options={activeMasterSubjects.map((ms) => ({
                    value: ms.id,
                    label: ms.isVocationalB5 ? `${ms.name} [Pilihan Kejuruan - B5]` : ms.name,
                  }))}
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-semibold">
                    Gabungkan Siswa dari Kelas-Kelas Berikut ({mergeSourceClassIds.length} dipilih)
                  </label>
                  {mergeTargetClassId && masterClassMap[mergeTargetClassId] && (
                    <button
                      type="button"
                      onClick={() => {
                        const grade = masterClassMap[mergeTargetClassId].gradeLevel;
                        setMergeSourceClassIds(
                          mergeableMasterClasses
                            .filter((mc) => mc.gradeLevel === grade)
                            .map((mc) => mc.id),
                        );
                      }}
                      className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      Pilih Semua Tingkat {masterClassMap[mergeTargetClassId].gradeLevel}
                    </button>
                  )}
                </div>
                <div className="max-h-44 overflow-y-auto overscroll-auto rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 space-y-1.5 bg-slate-50/70 dark:bg-slate-950/60">
                  {mergeableMasterClasses.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-2 text-center">
                      Belum ada kelas berjurusan khusus.
                    </p>
                  ) : (
                    mergeableMasterClasses.map((mc) => {
                      const checked = mergeSourceClassIds.includes(mc.id);
                      return (
                        <label
                          key={mc.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-900 cursor-pointer text-xs"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSourceClassId(mc.id)}
                              className="w-4 h-4 accent-teal-700"
                            />
                            <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {mc.name}
                            </span>
                          </span>
                          <span className="text-[11px] text-slate-500 shrink-0">
                            Tingkat {mc.gradeLevel}{mc.majorName ? ` · ${mc.majorName}` : ''}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={mergeApplyToSources}
                  onChange={(e) => setMergeApplyToSources(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-teal-700"
                />
                <span className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Terapkan gabungan siswa ini pada Evaluasi Belajar &amp; Ekspor Excel saat guru membuka salah satu kelas sumber di atas. Penilaian dan Daftar Hadir tetap terpisah per kelas.
                </span>
              </label>
            </div>

            <div className="shrink-0 flex flex-nowrap items-center justify-end gap-2 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setMergeModalOpen(false)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={
                  savingMergeRule ||
                  !mergeTargetClassId ||
                  !mergeSubjectId ||
                  mergeSourceClassIds.length === 0
                }
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {savingMergeRule ? 'Menyimpan...' : 'Simpan Aturan'}
              </button>
            </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* ==================== MODAL KENAIKAN KELAS OTOMATIS (1 TINGKAT JURUSAN SAMA) ==================== */}
      <AnimatePresence>
        {promoteModalOpen && (
          <ModalOverlay
            key="master-promote-modal"
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <ArrowUpRight className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    Kenaikan Kelas Otomatis
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                    Setiap kelas otomatis naik 1 tingkat pada jurusan yang sama (X → XI, XI → XII, XII → Lulus/Arsip). Khusus X OTO otomatis masuk ke XI TKR atau XI TAB sesuai jurusan pilihan siswa.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={promotingStudents}
                onClick={() => setPromoteModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              data-popup-scroll="true"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-4"
            >
              {promoteNotice && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {promoteNotice}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Siswa Naik 1 Tingkat</p>
                  <p className="text-lg font-bold font-mono text-teal-700 dark:text-teal-400 mt-0.5">
                    {promotionPreview.totalMoving} siswa
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Lulus / Arsip (Kelas XII)</p>
                  <p className="text-lg font-bold font-mono text-amber-700 dark:text-amber-400 mt-0.5">
                    {promotionPreview.totalGraduating} siswa
                  </p>
                </div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {promotionPreview.rows.map((row) => {
                  const { sourceClass, count, kind, targetClass, otoSplit, blocker } = row;
                  return (
                    <div
                      key={sourceClass.id}
                      className="p-3.5 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {sourceClass.gradeLevel}
                          </span>
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {sourceClass.name}
                          </p>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {count} siswa aktif{sourceClass.majorName ? ` · ${sourceClass.majorName}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                        {count === 0 ? (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 italic">
                            Kosong (tidak diproses)
                          </span>
                        ) : kind === 'graduate' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-300">
                            <ArrowRight className="w-3.5 h-3.5" />
                            Lulus / Diarsipkan
                          </span>
                        ) : kind === 'oto_split' && otoSplit ? (
                          <div className="flex flex-col sm:items-end gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold ${
                                  otoSplit.tkrCount > 0 && !otoSplit.tkrClass
                                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                                    : 'bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300'
                                }`}
                              >
                                <ArrowRight className="w-3 h-3" />
                                {otoSplit.tkrClass ? otoSplit.tkrClass.name : 'XI TKR (belum dibuat)'}: {otoSplit.tkrCount}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold ${
                                  otoSplit.tabCount > 0 && !otoSplit.tabClass
                                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                                    : 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-300'
                                }`}
                              >
                                <ArrowRight className="w-3 h-3" />
                                {otoSplit.tabClass ? otoSplit.tabClass.name : 'XI TAB (belum dibuat)'}: {otoSplit.tabCount}
                              </span>
                            </div>
                            {otoSplit.unsetCount > 0 && (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                  {otoSplit.unsetCount} siswa belum diatur TKR/TAB
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    openOtoTrackModal();
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Atur Jurusan X OTO
                                </button>
                              </div>
                            )}
                          </div>
                        ) : kind === 'same_major' ? (
                          targetClass ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs font-semibold text-teal-800 dark:text-teal-300">
                              <ArrowRight className="w-3.5 h-3.5" />
                              {targetClass.name}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {blocker}
                            </span>
                          )
                        ) : (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            Di luar jenjang X–XII
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-xs text-teal-900 dark:text-teal-200 flex items-start gap-2">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-teal-700 dark:text-teal-400" />
                <span>
                  Jika ada siswa yang ingin berpindah ke jurusan lain, gunakan menu terpisah <strong>Pindah Jurusan</strong>. Seluruh kenaikan kelas tercatat di <strong>Riwayat Perubahan Data</strong> dan dapat dibatalkan kapan saja dengan <strong>Undo</strong>.
                </span>
              </div>
            </div>

            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={promotingStudents}
                onClick={() => setPromoteModalOpen(false)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  promotingStudents ||
                  promotionPreview.blockers.length > 0 ||
                  promotionPreview.totalMoving + promotionPreview.totalGraduating === 0
                }
                onClick={async () => {
                  setPromotingStudents(true);
                  setPromoteNotice('');
                  try {
                    await promoteMasterStudents({
                      masterClasses,
                      masterMajors,
                      masterStudents,
                    });
                    await onReloadMasterData();
                    if (onReloadWorkspaceClasses) await onReloadWorkspaceClasses();
                    setPromoteModalOpen(false);
                  } catch (err) {
                    setPromoteNotice(
                      err instanceof Error ? err.message : 'Gagal memproses kenaikan kelas.',
                    );
                  } finally {
                    setPromotingStudents(false);
                  }
                }}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {promotingStudents ? 'Memproses...' : 'Jalankan Kenaikan Kelas'}
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* ==================== MODAL ATUR JURUSAN KHUSUS KELAS X OTO (TKR / TAB) ==================== */}
      <AnimatePresence>
        {otoTrackModalOpen && (() => {
          const tkrOpt = otoTrackOptions.find((o) => o.track === 'TKR')!;
          const tabOpt = otoTrackOptions.find((o) => o.track === 'TAB')!;
          const totalCount = gradeXOtoStudents.length;
          const draftTkrCount = gradeXOtoStudents.filter((s) => otoTrackDraft[s.id] === 'TKR').length;
          const draftTabCount = gradeXOtoStudents.filter((s) => otoTrackDraft[s.id] === 'TAB').length;
          const draftUnsetCount = totalCount - draftTkrCount - draftTabCount;

          const changedCount = gradeXOtoStudents.filter((s) => {
            const current = getStudentOtoTrack(s, masterMajorMap) || '';
            const next = otoTrackDraft[s.id] || '';
            return current !== next;
          }).length;

          const filteredList = gradeXOtoStudents.filter((s) => {
            const val = otoTrackDraft[s.id] || '';
            if (otoTrackFilter === 'TKR' && val !== 'TKR') return false;
            if (otoTrackFilter === 'TAB' && val !== 'TAB') return false;
            if (otoTrackFilter === 'unset' && val !== '') return false;
            const q = otoTrackSearch.trim().toLowerCase();
            if (!q) return true;
            return s.name.toLowerCase().includes(q) || (s.nis || '').toLowerCase().includes(q);
          });

          return (
            <ModalOverlay
              key="master-oto-track-modal"
              panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
            >
              <div className="shrink-0 px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/70 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <Compass className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                      Penjurusan Khusus Kelas X OTO
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                      Pilih jurusan kelas XI (TKR atau TAB) untuk setiap siswa X OTO. Saat kenaikan kelas, siswa otomatis masuk ke kelas jurusannya masing-masing.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={savingOtoTracks}
                  onClick={() => setOtoTrackModalOpen(false)}
                  aria-label="Tutup"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-4"
              >
                {otoTrackNotice && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                    {otoTrackNotice}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="p-3 rounded-xl border border-teal-200/80 dark:border-teal-800/70 bg-teal-50/50 dark:bg-teal-950/25">
                    <p className="text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                      TKR {tkrOpt.targetClass ? `→ ${tkrOpt.targetClass.name}` : ''}
                    </p>
                    <p className="text-lg font-bold font-mono text-teal-900 dark:text-teal-200 mt-0.5">
                      {draftTkrCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl border border-sky-200/80 dark:border-sky-800/70 bg-sky-50/50 dark:bg-sky-950/25">
                    <p className="text-[11px] font-semibold text-sky-800 dark:text-sky-300">
                      TAB {tabOpt.targetClass ? `→ ${tabOpt.targetClass.name}` : ''}
                    </p>
                    <p className="text-lg font-bold font-mono text-sky-900 dark:text-sky-200 mt-0.5">
                      {draftTabCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                    <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Belum Diatur
                    </p>
                    <p
                      className={`text-lg font-bold font-mono mt-0.5 ${
                        draftUnsetCount > 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {draftUnsetCount}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={otoTrackSearch}
                      onChange={(e) => setOtoTrackSearch(e.target.value)}
                      placeholder="Cari nama atau NIS siswa X OTO..."
                      className="w-full h-[44px] pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                  <AdaptiveTabGroup
                    layoutGroupId="oto-track-filter-tabs"
                    ariaLabel="Filter pilihan jurusan X OTO"
                    variant="surface"
                    size="sm"
                    value={otoTrackFilter}
                    onChange={(next) => setOtoTrackFilter(next)}
                    className="shrink-0"
                    items={[
                      { id: 'all', label: `Semua (${totalCount})`, icon: Layers, tone: 'slate' },
                      { id: 'TKR', label: `TKR (${draftTkrCount})`, icon: Compass, tone: 'sky' },
                      { id: 'TAB', label: `TAB (${draftTabCount})`, icon: ArrowLeftRight, tone: 'teal' },
                      { id: 'unset', label: `Belum (${draftUnsetCount})`, icon: AlertTriangle, tone: 'amber' },
                    ]}
                  />
                </div>

                {filteredList.length === 0 ? (
                  <div className="py-8 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                    Tidak ada siswa yang cocok dengan filter ini.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    {filteredList.map((stu, idx) => {
                      const selected = otoTrackDraft[stu.id] || '';
                      return (
                        <div
                          key={stu.id}
                          className="p-3 bg-white dark:bg-slate-900 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {idx + 1}. {stu.name}
                            </p>
                            {stu.nis?.trim() && (
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                NIS {stu.nis}
                              </p>
                            )}
                          </div>
                          <div
                            role="group"
                            aria-label={`Pilihan jurusan untuk ${stu.name}`}
                            className="inline-flex items-center gap-1 p-1 rounded-[13px] border border-slate-200/90 dark:border-slate-700/80 bg-slate-100/95 dark:bg-slate-800/85 shrink-0"
                          >
                            {OTO_TRACK_CODES.map((code) => {
                              const isActive = selected === code;
                              const TrackIcon = code === 'TKR' ? Compass : ArrowLeftRight;
                              const activeToneClass =
                                code === 'TKR'
                                  ? 'bg-sky-50/95 dark:bg-sky-950/85 ring-1 ring-sky-200/85 dark:ring-sky-700/50 text-sky-800 dark:text-sky-200'
                                  : 'bg-indigo-50/95 dark:bg-indigo-950/85 ring-1 ring-indigo-200/85 dark:ring-indigo-700/50 text-indigo-800 dark:text-indigo-200';
                              const activeIconClass =
                                code === 'TKR'
                                  ? 'text-sky-600 dark:text-sky-400'
                                  : 'text-indigo-600 dark:text-indigo-400';
                              const inactiveIconClass =
                                code === 'TKR'
                                  ? 'text-sky-600/75 dark:text-sky-400/70'
                                  : 'text-indigo-600/75 dark:text-indigo-400/70';
                              return (
                                <button
                                  key={code}
                                  type="button"
                                  aria-pressed={isActive}
                                  onClick={() =>
                                    setOtoTrackDraft((prev) => ({
                                      ...prev,
                                      [stu.id]: code,
                                    }))
                                  }
                                  className={`inline-flex items-center justify-center gap-1.5 h-[34px] px-2.5 rounded-[8px] text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                                    isActive
                                      ? `shadow-xs ${activeToneClass}`
                                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-900/40'
                                  }`}
                                >
                                  <TrackIcon
                                    className={`w-3.5 h-3.5 shrink-0 ${
                                      isActive ? activeIconClass : inactiveIconClass
                                    }`}
                                  />
                                  <span>{code}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end sm:justify-between gap-2">
                <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 truncate">
                  {changedCount > 0 ? (
                    <strong className="text-teal-700 dark:text-teal-400">
                      {changedCount} perubahan siap disimpan
                    </strong>
                  ) : draftUnsetCount === 0 && totalCount > 0 ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Semua siswa X OTO sudah memiliki jurusan XI
                    </span>
                  ) : (
                    'Pilih TKR atau TAB untuk setiap siswa'
                  )}
                </span>
                <div className="flex flex-nowrap items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={savingOtoTracks}
                    onClick={() => setOtoTrackModalOpen(false)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={savingOtoTracks || changedCount === 0}
                    onClick={handleSaveOtoTracks}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {savingOtoTracks ? 'Menyimpan...' : 'Simpan Penjurusan'}
                  </button>
                </div>
              </div>
            </ModalOverlay>
          );
        })()}
      </AnimatePresence>

      {/* ==================== MODAL PINDAH JURUSAN SISWA (TERPISAH DARI NAIK KELAS) ==================== */}
      <AnimatePresence>
        {transferModalOpen && (() => {
          const sourceCls = masterClassMap[transferSourceClassId] || null;
          const targetCls = masterClassMap[transferTargetClassId] || null;
          const sameGradeTargets = getSameGradeTransferTargets(transferSourceClassId);
          const sourceIsXOto = Boolean(sourceCls && isGradeXOtoClass(sourceCls, masterMajorMap));
          const targetIsXOto = Boolean(targetCls && isGradeXOtoClass(targetCls, masterMajorMap));

          const studentsInSource = activeMasterStudents.filter(
            (s) => s.masterClassId === transferSourceClassId,
          );
          const filteredSourceStudents = studentsInSource.filter((s) => {
            const q = transferSearch.trim().toLowerCase();
            if (!q) return true;
            return s.name.toLowerCase().includes(q) || (s.nis || '').toLowerCase().includes(q);
          });

          const allVisibleSelected =
            filteredSourceStudents.length > 0 &&
            filteredSourceStudents.every((s) => transferSelectedIds.includes(s.id));

          const classesWithStudents = activeMasterClasses.filter((mc) =>
            activeMasterStudents.some((s) => s.masterClassId === mc.id),
          );

          return (
            <ModalOverlay
              key="master-transfer-major-modal"
              panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
            >
              <div className="shrink-0 px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200/80 dark:border-sky-800/70 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
                    <ArrowLeftRight className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                      Pindah Jurusan Siswa
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                      Pindahkan satu atau beberapa siswa ke kelas jurusan lain pada tingkat yang sama. Menu ini terpisah dari kenaikan kelas.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={transferringStudents}
                  onClick={() => setTransferModalOpen(false)}
                  aria-label="Tutup"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-4"
              >
                {transferNotice && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                    {transferNotice}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Kelas Asal</label>
                    <SeamlessSelect
                      ariaLabel="Kelas Asal Pindah Jurusan"
                      value={transferSourceClassId}
                      onChange={handleTransferSourceClassChange}
                      placeholder="Pilih kelas asal"
                      options={classesWithStudents.map((mc) => ({
                        value: mc.id,
                        label: `${mc.name} (${activeMasterStudents.filter((s) => s.masterClassId === mc.id).length} siswa)`,
                      }))}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">
                      Kelas / Jurusan Tujuan{sourceCls ? ` (Tingkat ${sourceCls.gradeLevel})` : ''}
                    </label>
                    <SeamlessSelect
                      ariaLabel="Kelas Tujuan Pindah Jurusan"
                      value={transferTargetClassId}
                      onChange={(val) => {
                        setTransferTargetClassId(val);
                        setTransferTargetOtoTrack('');
                        setTransferNotice('');
                      }}
                      placeholder={
                        sourceCls
                          ? `Belum ada kelas lain di Tingkat ${sourceCls.gradeLevel}`
                          : 'Pilih kelas tujuan'
                      }
                      options={sameGradeTargets.map((mc) => ({
                        value: mc.id,
                        label: mc.majorName ? `${mc.name} · ${mc.majorName}` : mc.name,
                      }))}
                    />
                  </div>
                </div>

                {sourceIsXOto && (
                  <div className="p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-xs text-teal-900 dark:text-teal-200 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Ingin mengganti pilihan <strong>TKR ↔ TAB</strong> tanpa keluar dari kelas X OTO?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        openOtoTrackModal();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold cursor-pointer shrink-0"
                    >
                      Buka Jurusan X OTO
                    </button>
                  </div>
                )}

                {targetIsXOto && (
                  <div className="p-3.5 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/50 dark:bg-teal-950/25 space-y-2">
                    <label className="block text-xs font-semibold text-teal-900 dark:text-teal-200">
                      Pilih Jurusan Lanjutan Kelas XI (Wajib untuk siswa masuk X OTO)
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {otoTrackOptions.map((opt) => {
                        const active = transferTargetOtoTrack === opt.track;
                        return (
                          <button
                            key={opt.track}
                            type="button"
                            onClick={() => setTransferTargetOtoTrack(opt.track)}
                            className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                              active
                                ? 'border-teal-600 dark:border-teal-400 bg-teal-700 text-white'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-teal-400'
                            }`}
                          >
                            {opt.track}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {sameGradeTargets.length === 0 && sourceCls && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                    Belum ada kelas jurusan lain pada Tingkat {sourceCls.gradeLevel}. Tambahkan kelas tujuan terlebih dahulu di tab <strong>Kelas</strong>.
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Pilih Siswa ({transferSelectedIds.length} dipilih)
                    </label>
                    {filteredSourceStudents.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (allVisibleSelected) {
                            const visibleIds = new Set(filteredSourceStudents.map((s) => s.id));
                            setTransferSelectedIds((prev) =>
                              prev.filter((id) => !visibleIds.has(id)),
                            );
                          } else {
                            setTransferSelectedIds((prev) =>
                              Array.from(
                                new Set([...prev, ...filteredSourceStudents.map((s) => s.id)]),
                              ),
                            );
                          }
                        }}
                        className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        {allVisibleSelected ? 'Batal Pilih Semua' : 'Pilih Semua'}
                      </button>
                    )}
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={transferSearch}
                      onChange={(e) => setTransferSearch(e.target.value)}
                      placeholder="Cari nama atau NIS siswa..."
                      className="w-full min-h-[38px] pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>

                  <div className="max-h-56 overflow-y-auto overscroll-auto rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredSourceStudents.length === 0 ? (
                      <p className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                        Tidak ada siswa di kelas asal ini.
                      </p>
                    ) : (
                      filteredSourceStudents.map((stu) => {
                        const checked = transferSelectedIds.includes(stu.id);
                        const otoTrack = sourceIsXOto ? getStudentOtoTrack(stu, masterMajorMap) : null;
                        return (
                          <label
                            key={stu.id}
                            className={`flex items-center justify-between gap-2.5 px-3 py-2.5 cursor-pointer text-xs transition-colors ${
                              checked
                                ? 'bg-sky-50/70 dark:bg-sky-950/30'
                                : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setTransferSelectedIds((prev) =>
                                    prev.includes(stu.id)
                                      ? prev.filter((id) => id !== stu.id)
                                      : [...prev, stu.id],
                                  )
                                }
                                className="w-4 h-4 accent-sky-700 shrink-0"
                              />
                              <span className="min-w-0">
                                <span className="block font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {stu.name}
                                </span>
                                {stu.nis?.trim() && (
                                  <span className="block text-[11px] font-mono text-slate-500">
                                    NIS {stu.nis}
                                  </span>
                                )}
                              </span>
                            </span>
                            {otoTrack && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                                XI: {otoTrack}
                              </span>
                            )}
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                {transferSelectedIds.length > 0 && sourceCls && targetCls && (
                  <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-2">
                    <ArrowLeftRight className="w-4 h-4 shrink-0 mt-0.5 text-sky-700 dark:text-sky-400" />
                    <span>
                      <strong>{transferSelectedIds.length} siswa</strong> akan dipindahkan dari{' '}
                      <strong>{sourceCls.name}</strong> ke <strong>{targetCls.name}</strong>
                      {targetIsXOto && transferTargetOtoTrack
                        ? ` (jurusan XI: ${transferTargetOtoTrack})`
                        : ''}
                      . Tercatat di Riwayat Perubahan Data dan dapat di-<strong>Undo</strong>.
                    </span>
                  </div>
                )}
              </div>

              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={transferringStudents}
                  onClick={() => setTransferModalOpen(false)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={
                    transferringStudents ||
                    transferSelectedIds.length === 0 ||
                    !transferTargetClassId ||
                    (targetIsXOto && !transferTargetOtoTrack)
                  }
                  onClick={handleConfirmMajorTransfer}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-sky-700 dark:border-sky-600 bg-sky-700 hover:bg-sky-800 hover:border-sky-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {transferringStudents ? 'Memindahkan...' : 'Pindahkan Jurusan'}
                </button>
              </div>
            </ModalOverlay>
          );
        })()}
      </AnimatePresence>
    </div>
  );
};
