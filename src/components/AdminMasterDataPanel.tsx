import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import {
  ArrowUpRight,
  BookOpen,
  Edit3,
  GitMerge,
  Info,
  Layers,
  Plus,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { INDICATOR_SPRING, ModalOverlay } from './MotionPrimitives';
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
  syncMasterClassDependents,
} from '../services/academicService';
import {
  FIELD_LIMITS,
  GradeLevel,
  MasterClass,
  MasterMajor,
  MasterStudent,
  MasterStudentMergeRule,
  MasterSubject,
  StudentPromotionMapping,
  formatAdaptiveStudentName,
  isGeneralMajorClass,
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

  // Class Promotion (Naik Kelas)
  const [promoteModalOpen, setPromoteModalOpen] = useState(false);
  const [promoteMappings, setPromoteMappings] = useState<StudentPromotionMapping[]>([]);
  const [promotingStudents, setPromotingStudents] = useState(false);
  const [promoteNotice, setPromoteNotice] = useState('');

  const activeMasterStudents = useMemo(
    () => masterStudents.filter((s) => s.active !== false),
    [masterStudents],
  );

  const archivedMasterStudents = useMemo(
    () => masterStudents.filter((s) => s.active === false),
    [masterStudents],
  );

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
    const defaultClassId = filterMasterClassId || activeMasterClasses[0]?.id || '';
    setEditingMStudent(null);
    setMStuClassId(defaultClassId);
    setMStuNis('');
    setMStuName('');
    setMStuGender('L');
    setMStudentModalOpen(true);
  };

  const openEditMasterStudent = (stu: MasterStudent) => {
    setEditingMStudent(stu);
    setMStuClassId(stu.masterClassId);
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
    const existingInClass = masterStudents.filter((s) => s.masterClassId === mStuClassId);

    setSavingMStudent(true);
    try {
      await saveMasterStudent({
        id: editingMStudent?.id,
        masterClassId: mStuClassId,
        gradeLevel: mc.gradeLevel,
        majorId: mc.majorId || '',
        majorName: mc.majorName || '',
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
    setMBulkClassId(defaultClassId);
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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
            Dasbor Data Induk Sekolah
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Kelola kelas induk, mata pelajaran, daftar siswa, kenaikan kelas, serta aturan penggabungan siswa Kelas X untuk Rekap Gabungan dan Ekspor Excel.
          </p>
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
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <LayoutGroup id="master-data-tabs">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              {permittedTabs.includes('classes') && (
                <button
                  type="button"
                  onClick={() => setMasterTab('classes')}
                  className={`relative min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    masterTab === 'classes'
                      ? 'text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {masterTab === 'classes' && (
                    <motion.span
                      layoutId="master-data-tab-pill"
                      transition={INDICATOR_SPRING}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-slate-900 shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Kelas ({masterClasses.length})</span>
                </button>
              )}
              {permittedTabs.includes('subjects') && (
                <button
                  type="button"
                  onClick={() => setMasterTab('subjects')}
                  className={`relative min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    masterTab === 'subjects'
                      ? 'text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {masterTab === 'subjects' && (
                    <motion.span
                      layoutId="master-data-tab-pill"
                      transition={INDICATOR_SPRING}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-slate-900 shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Mata Pelajaran ({masterSubjects.length})</span>
                </button>
              )}
              {permittedTabs.includes('students') && (
                <button
                  type="button"
                  onClick={() => setMasterTab('students')}
                  className={`relative min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    masterTab === 'students'
                      ? 'text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {masterTab === 'students' && (
                    <motion.span
                      layoutId="master-data-tab-pill"
                      transition={INDICATOR_SPRING}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-slate-900 shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Daftar Siswa ({activeMasterStudents.length})</span>
                </button>
              )}
              {permittedTabs.includes('merge') && (
                <button
                  type="button"
                  onClick={() => setMasterTab('merge')}
                  className={`relative min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                    masterTab === 'merge'
                      ? 'text-teal-800 dark:text-teal-300'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {masterTab === 'merge' && (
                    <motion.span
                      layoutId="master-data-tab-pill"
                      transition={INDICATOR_SPRING}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-slate-900 shadow-xs"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <GitMerge className="w-3.5 h-3.5" />
                    Gabung Siswa ({masterMergeRules.length})
                  </span>
                </button>
              )}
            </div>
          </LayoutGroup>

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
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const gradeClassesDesc = [...activeMasterClasses].sort((a, b) => {
                    const order: Record<GradeLevel, number> = { XII: 0, XI: 1, X: 2, Lainnya: 3 };
                    return (order[a.gradeLevel] ?? 3) - (order[b.gradeLevel] ?? 3) || a.name.localeCompare(b.name, 'id');
                  });
                  const findNextClass = (src: MasterClass): string => {
                    const nextGrade: GradeLevel | null =
                      src.gradeLevel === 'X' ? 'XI' : src.gradeLevel === 'XI' ? 'XII' : null;
                    if (!nextGrade) return '';
                    const candidates = activeMasterClasses.filter((c) => c.gradeLevel === nextGrade);
                    const byMajorId = src.majorId
                      ? candidates.find((c) => c.majorId === src.majorId)
                      : undefined;
                    if (byMajorId) return byMajorId.id;
                    const byMajorName = src.majorName
                      ? candidates.find(
                          (c) =>
                            c.majorName.trim().toLowerCase() === src.majorName.trim().toLowerCase(),
                        )
                      : undefined;
                    return byMajorName?.id || candidates[0]?.id || '';
                  };
                  const initialMappings: StudentPromotionMapping[] = gradeClassesDesc.map((mc) => {
                    const stuCount = activeMasterStudents.filter((s) => s.masterClassId === mc.id).length;
                    if (stuCount === 0) {
                      return { sourceMasterClassId: mc.id, action: 'keep', targetMasterClassId: '' };
                    }
                    if (mc.gradeLevel === 'XII') {
                      return { sourceMasterClassId: mc.id, action: 'graduate', targetMasterClassId: '' };
                    }
                    const nextId = findNextClass(mc);
                    return {
                      sourceMasterClassId: mc.id,
                      action: nextId ? 'move' : 'keep',
                      targetMasterClassId: nextId,
                    };
                  });
                  setPromoteMappings(initialMappings);
                  setPromoteNotice('');
                  setPromoteModalOpen(true);
                }}
                disabled={activeMasterStudents.length === 0}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-xs font-semibold rounded-xl hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                Naik Kelas
              </button>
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
          {masterTab === 'merge' && (
            <button
              type="button"
              onClick={openNewMergeRule}
              disabled={mergeableMasterClasses.length === 0 || activeMasterSubjects.length === 0}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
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
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                  <div
                    ref={masterStudentsScrollRef}
                    className="overflow-auto max-h-[max(16rem,calc(100dvh-10.75rem-env(safe-area-inset-top,0px)))] lg:max-h-[max(18rem,calc(100dvh-7.75rem-env(safe-area-inset-top,0px)))] academic-scroll"
                  >
                    <table className="w-full text-left border-separate border-spacing-0 text-xs sm:text-sm [&_th]:border-b [&_th]:border-slate-200 dark:[&_th]:border-slate-700 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100 dark:[&_tbody_td]:border-slate-800">
                      <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800">
                        <tr className="bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200">
                          <th className={`hidden sm:table-cell py-3 px-3 w-12 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 0))}`}>No</th>
                          <th className={`py-3 px-3 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 1))}`}>NIS</th>
                          <th className={`py-3 px-3 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 2))}`}>Nama Lengkap</th>
                          <th className={`py-3 px-3 w-14 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 3))}`}>L/P</th>
                          <th className={`py-3 px-3 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 4))}`}>Kelas</th>
                          <th className={`py-3 px-3 text-right w-24 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 5))}`}>Aksi</th>
                        </tr>
                      </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredMasterStudents.map((stu, idx) => {
                        const mc = masterClassMap[stu.masterClassId];
                        return (
                          <tr key={stu.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td
                              onClick={() => selectCell(idx, 0, true)}
                              className={`hidden sm:table-cell py-2.5 px-3 font-mono text-xs text-slate-500 cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 0))}`}
                            >
                              {idx + 1}
                            </td>
                            <td
                              onClick={() => selectCell(idx, 1, true)}
                              className={`py-2.5 px-3 font-mono text-xs text-slate-600 dark:text-slate-300 cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 1))}`}
                            >
                              {stu.nis || '-'}
                            </td>
                            <td
                              title={stu.name}
                              onClick={() => selectCell(idx, 2, true)}
                              className={`py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100 cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 2))}`}
                            >
                              {formatAdaptiveStudentName(stu.name, adaptiveNameTier)}
                            </td>
                            <td
                              onClick={() => selectCell(idx, 3, true)}
                              className={`py-2.5 px-3 text-xs text-slate-600 dark:text-slate-300 cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 3))}`}
                            >
                              {stu.gender}
                            </td>
                            <td
                              onClick={() => selectCell(idx, 4, true)}
                              className={`py-2.5 px-3 text-xs text-slate-700 dark:text-slate-300 cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 4))}`}
                            >
                              {mc?.name || '-'}
                            </td>
                            <td
                              onClick={() => selectCell(idx, 5, true)}
                              className={`py-2.5 px-3 text-right cursor-pointer ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, idx, 5))}`}
                            >
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditMasterStudent(stu);
                                  }}
                                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
                </div>
              )}
            </div>
          )}

          {masterTab === 'merge' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/70 text-xs text-teal-900 dark:text-teal-200 flex items-start gap-2.5">
                <GitMerge className="w-4 h-4 shrink-0 mt-0.5 text-teal-700 dark:text-teal-400" />
                <span>
                  Aturan penggabungan siswa Kelas X ini <strong>hanya berlaku pada modul Rekap Gabungan dan Ekspor Excel</strong>. Pada modul <strong>Penilaian</strong> dan <strong>Daftar Hadir</strong>, data siswa tetap terpisah per kelas jurusan masing-masing.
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
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  {editingMClass ? 'Edit Kelas Induk' : 'Tambah Kelas Induk'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Atur tingkat, jurusan, nama kelas, dan wali kelas standar.
                </p>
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
              <div className="shrink-0 p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMClassModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-sm rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMClass}
                  className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer whitespace-nowrap"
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
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  {editingMSub ? 'Edit Mapel Induk' : 'Tambah Mapel Induk'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Tentukan nama mata pelajaran standar, KKM, dan kelompok pilihan.
                </p>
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
              <div className="shrink-0 p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMSubModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-sm rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMSub}
                  className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer whitespace-nowrap"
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
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  {editingMStudent ? 'Edit Siswa Induk' : 'Tambah Siswa Induk'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Lengkapi kelas induk, NIS, nama lengkap, dan jenis kelamin siswa.
                </p>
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
                  onChange={setMStuClassId}
                  options={activeMasterClasses.map((mc) => ({
                    value: mc.id,
                    label: mc.name,
                  }))}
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
              </div>
              <div className="shrink-0 p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMStudentModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-sm rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMStudent || !mStuClassId}
                  className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer whitespace-nowrap"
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
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  Impor Siswa Induk Sekaligus
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Tempel daftar siswa per baris untuk dimasukkan ke kelas induk tujuan.
                </p>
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
              </div>
              <div className="shrink-0 p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMBulkOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-sm rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={importingMBulk || !mBulkClassId}
                  className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer whitespace-nowrap"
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
            <div className="shrink-0 flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  {editingMergeRule ? 'Edit Aturan Penggabungan Siswa' : 'Tentukan Penggabungan Siswa'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Gabungkan daftar siswa lintas kelas atau jurusan untuk mata pelajaran tertentu.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMergeModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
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
                  Terapkan gabungan siswa ini pada Rekap Gabungan &amp; Ekspor Excel saat guru membuka salah satu kelas sumber di atas. Penilaian dan Daftar Hadir tetap terpisah per kelas.
                </span>
              </label>
            </div>

            <div className="shrink-0 flex justify-end gap-2 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
              <button
                type="button"
                onClick={() => setMergeModalOpen(false)}
                className="min-h-[42px] px-4 py-2 text-sm rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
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
                className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              >
                {savingMergeRule ? 'Menyimpan...' : 'Simpan Aturan'}
              </button>
            </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Naik Kelas / Pindahkan Siswa */}
      <AnimatePresence>
        {promoteModalOpen && (
          <ModalOverlay
            key="master-promote-modal"
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  Kenaikan Kelas &amp; Pemindahan Siswa
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pindahkan siswa antar jenjang (misal X → XI, XI → XII, XII → Lulus/Arsip). Kelas paling bawah yang ditinggalkan akan kosong siap diisi data siswa baru.
                </p>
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

            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {promoteMappings.map((mapping, idx) => {
                const srcClass = masterClassMap[mapping.sourceMasterClassId];
                if (!srcClass) return null;
                const count = activeMasterStudents.filter(
                  (s) => s.masterClassId === srcClass.id,
                ).length;

                return (
                  <div
                    key={srcClass.id}
                    className="p-3 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {srcClass.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Tingkat {srcClass.gradeLevel} · {count} siswa aktif
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Aksi untuk ${srcClass.name}`}
                        value={mapping.action}
                        onChange={(e) => {
                          const nextAction = e.target.value as StudentPromotionMapping['action'];
                          setPromoteMappings((prev) =>
                            prev.map((m, i) =>
                              i === idx
                                ? {
                                    ...m,
                                    action: nextAction,
                                    targetMasterClassId:
                                      nextAction === 'move'
                                        ? m.targetMasterClassId ||
                                          activeMasterClasses.find((c) => c.id !== srcClass.id)?.id ||
                                          ''
                                        : '',
                                  }
                                : m,
                            ),
                          );
                        }}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                      >
                        <option value="move">Pindah ke Kelas Tujuan</option>
                        <option value="graduate">Luluskan / Arsipkan</option>
                        <option value="keep">Biarkan Tetap</option>
                      </select>

                      {mapping.action === 'move' && (
                        <select
                          aria-label={`Kelas tujuan untuk ${srcClass.name}`}
                          value={mapping.targetMasterClassId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPromoteMappings((prev) =>
                              prev.map((m, i) =>
                                i === idx ? { ...m, targetMasterClassId: val } : m,
                              ),
                            );
                          }}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                        >
                          <option value="">-- Pilih Kelas Tujuan --</option>
                          {activeMasterClasses
                            .filter((c) => c.id !== srcClass.id)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.gradeLevel})
                              </option>
                            ))}
                        </select>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-xs text-teal-900 dark:text-teal-200 flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-teal-700 dark:text-teal-400" />
              <span>
                Seluruh pemindahan siswa akan tercatat dalam <strong>Riwayat Perubahan Data</strong> dan dapat dibatalkan kapan saja dengan satu klik <strong>Undo</strong>.
              </span>
            </div>
            </div>

            <div className="shrink-0 px-5 sm:px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex justify-end gap-2">
              <button
                type="button"
                disabled={promotingStudents}
                onClick={() => setPromoteModalOpen(false)}
                className="min-h-[42px] px-4 py-2 text-xs font-semibold rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={promotingStudents}
                onClick={async () => {
                  const invalidMove = promoteMappings.find(
                    (m) => m.action === 'move' && !m.targetMasterClassId,
                  );
                  if (invalidMove) {
                    setPromoteNotice('Pilih kelas tujuan untuk semua baris yang berstatus Pindah ke Kelas Tujuan.');
                    return;
                  }
                  setPromotingStudents(true);
                  setPromoteNotice('');
                  try {
                    await promoteMasterStudents({
                      masterClasses,
                      masterStudents,
                      mappings: promoteMappings,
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
                className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              >
                {promotingStudents ? 'Memproses...' : 'Jalankan Kenaikan Kelas'}
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>
    </div>
  );
};
