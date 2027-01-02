import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Edit3,
  Plus,
  ShieldCheck,
  Sliders,
  Trash2,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { MOTION_EASE_OUT, ModalOverlay } from './MotionPrimitives';
import { ACADEMIC_TABLE_TOKENS, AcademicTableViewport } from './AcademicTable';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../lib/firebase';
import {
  listStaffAccounts,
  removeStaffAccount,
  upsertStaffAccount,
} from '../services/academicService';
import {
  ALL_OPERATOR_FEATURES,
  DEFAULT_OPERATOR_FEATURES,
  FIELD_LIMITS,
  OPERATOR_FEATURE_OPTIONS,
  OperatorFeatureKey,
  SchoolClass,
  StaffAccount,
  StaffRole,
  resolveOperatorFeatures,
} from '../types/academic';
import { useAuth } from '../context/AuthContext';
import { useDeleteConfirm } from '../context/DeleteConfirmContext';
import { useStickyTableScroll } from '../hooks/useTableInteractions';
import { SeamlessSelect } from './SeamlessSelect';
import { DegreePicker } from './DegreePicker';
import { InlineLoadingIndicator, ListSkeleton } from './SkeletonPrimitives';
import { useDelayedLoading } from '../hooks/useDelayedLoading';
import {
  formatIndonesianNameWithDegrees,
  parseIndonesianNameAndDegrees,
} from '../utils/indonesianDegrees';

interface Props {
  classes: SchoolClass[];
  onRefreshAuth: () => Promise<void>;
}

const OPERATOR_FEATURE_GROUPS: {
  id: 'master' | 'admin_tools';
  title: string;
}[] = [
  { id: 'master', title: 'Data Induk Sekolah' },
  { id: 'admin_tools', title: 'Pengelolaan & Pemantauan Sistem' },
];

export const AdminAccountsPanel: React.FC<Props> = ({ onRefreshAuth }) => {
  const { isAdmin: isTrueAdmin, firebaseUser, operatorFeatures: callerOperatorFeatures } = useAuth();
  const { requestDelete } = useDeleteConfirm();
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const [accounts, setAccounts] = useState<StaffAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const isInitialLoading = loading && accounts.length === 0;
  useStickyTableScroll(tableScrollRef, `${isInitialLoading}:${Boolean(loadError)}:${accounts.length > 0}`);
  const isRefreshing = loading && accounts.length > 0;
  const showAccountsSkeleton = useDelayedLoading(isInitialLoading, 160);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<StaffAccount | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedOperatorIds, setExpandedOperatorIds] = useState<Record<string, boolean>>({});

  const toggleExpandedOperator = (accountId: string) => {
    setExpandedOperatorIds((prev) => ({ ...prev, [accountId]: !prev[accountId] }));
  };

  const [email, setEmail] = useState('');
  const [baseName, setBaseName] = useState('');
  const [selectedDegrees, setSelectedDegrees] = useState<string[]>([]);
  const [nip, setNip] = useState('');
  const [role, setRole] = useState<StaffRole>('guru');
  const [active, setActive] = useState(true);
  const [operatorFeatures, setOperatorFeatures] = useState<OperatorFeatureKey[]>(
    () => [...DEFAULT_OPERATOR_FEATURES],
  );

  const formattedFullName = useMemo(
    () => formatIndonesianNameWithDegrees(baseName, selectedDegrees),
    [baseName, selectedDegrees],
  );

  const loadAccounts = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await listStaffAccounts();
      setAccounts(list);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Gagal memuat daftar akun pengguna.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAccounts();
  }, []);

  const callerEmailLower = (firebaseUser?.email || '').trim().toLowerCase();
  const isEditingOwnAccount = Boolean(
    editingAccount && callerEmailLower && editingAccount.email.trim().toLowerCase() === callerEmailLower,
  );
  const isSelfPrivilegeLocked = !isTrueAdmin && isEditingOwnAccount;
  const assignableOperatorFeatureSet = useMemo(
    () => new Set<OperatorFeatureKey>(isTrueAdmin ? ALL_OPERATOR_FEATURES : callerOperatorFeatures),
    [isTrueAdmin, callerOperatorFeatures],
  );
  const assignableOperatorFeatures = useMemo(
    () => ALL_OPERATOR_FEATURES.filter((k) => assignableOperatorFeatureSet.has(k)),
    [assignableOperatorFeatureSet],
  );

  const openCreateModal = () => {
    setEditingAccount(null);
    setEmail('');
    setBaseName('');
    setSelectedDegrees([]);
    setNip('');
    setRole('guru');
    setActive(true);
    setOperatorFeatures(
      isTrueAdmin
        ? [...DEFAULT_OPERATOR_FEATURES]
        : DEFAULT_OPERATOR_FEATURES.filter((k) => assignableOperatorFeatureSet.has(k)),
    );
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (acc: StaffAccount) => {
    const parsed = parseIndonesianNameAndDegrees(acc.displayName);
    setEditingAccount(acc);
    setEmail(acc.email);
    setBaseName(parsed.baseName);
    setSelectedDegrees(parsed.degrees);
    setNip(acc.nip || '');
    setRole(acc.role);
    setActive(acc.active);
    setOperatorFeatures(
      acc.role === 'operator'
        ? resolveOperatorFeatures(acc)
        : isTrueAdmin
          ? [...DEFAULT_OPERATOR_FEATURES]
          : DEFAULT_OPERATOR_FEATURES.filter((k) => assignableOperatorFeatureSet.has(k)),
    );
    setErrorMsg(null);
    setModalOpen(true);
  };

  const toggleOperatorFeature = (featureKey: OperatorFeatureKey) => {
    if (isSelfPrivilegeLocked) return;
    if (!isTrueAdmin && !assignableOperatorFeatureSet.has(featureKey)) return;
    setOperatorFeatures((prev) =>
      prev.includes(featureKey)
        ? prev.filter((item) => item !== featureKey)
        : [...prev, featureKey],
    );
  };

  const toggleOperatorFeatureGroup = (groupId: 'master' | 'admin_tools') => {
    if (isSelfPrivilegeLocked) return;
    const groupKeys = OPERATOR_FEATURE_OPTIONS.filter(
      (opt) => opt.group === groupId && (isTrueAdmin || assignableOperatorFeatureSet.has(opt.key)),
    ).map((opt) => opt.key);
    setOperatorFeatures((prev) => {
      const allSelected = groupKeys.length > 0 && groupKeys.every((key) => prev.includes(key));
      if (allSelected) {
        return prev.filter((key) => !groupKeys.includes(key));
      }
      const next = new Set<OperatorFeatureKey>(prev);
      groupKeys.forEach((key) => next.add(key));
      return ALL_OPERATOR_FEATURES.filter((key) => next.has(key));
    });
  };

  const getOperatorFeatureLabels = (acc: StaffAccount): string[] => {
    const features = resolveOperatorFeatures(acc);
    return features
      .map((key) => OPERATOR_FEATURE_OPTIONS.find((opt) => opt.key === key)?.shortLabel || key)
      .filter(Boolean);
  };

  const summarizeOperatorFeatures = (acc: StaffAccount): string => {
    const features = resolveOperatorFeatures(acc);
    if (features.length === 0) return 'Belum ada fitur operator aktif';
    if (features.length === ALL_OPERATOR_FEATURES.length) {
      return `Semua fitur operator aktif (${features.length})`;
    }
    const labels = getOperatorFeatureLabels(acc);
    if (labels.length <= 4) return labels.join(', ');
    return `${labels.slice(0, 4).join(', ')} +${labels.length - 4} lainnya`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!/^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9.-]+$/.test(trimmedEmail)) {
      setErrorMsg('Format email Google tidak valid.');
      return;
    }
    if (!baseName.trim()) {
      setErrorMsg('Nama lengkap wajib diisi.');
      return;
    }
    const combinedDisplayName = formatIndonesianNameWithDegrees(baseName, selectedDegrees);
    if (combinedDisplayName.length > FIELD_LIMITS.displayNameMax) {
      setErrorMsg(
        `Total panjang nama beserta gelar maksimal ${FIELD_LIMITS.displayNameMax} karakter (saat ini ${combinedDisplayName.length} karakter).`,
      );
      return;
    }
    if (role === 'operator' && operatorFeatures.length === 0) {
      setErrorMsg('Pilih minimal satu fitur yang dapat diakses oleh Operator.');
      return;
    }

    setSaving(true);
    try {
      await upsertStaffAccount({
        email: trimmedEmail,
        displayName: combinedDisplayName,
        nip,
        role,
        active,
        canAccessAllClasses: role === 'admin',
        allowedClassIds: [],
        operatorFeatures: role === 'operator' ? operatorFeatures : [],
        isEdit: Boolean(editingAccount),
      });
      setModalOpen(false);
      await loadAccounts();
      await onRefreshAuth();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan akun.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (acc: StaffAccount) => {
    if (acc.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) return;
    const roleLabel =
      acc.role === 'admin'
        ? 'Administrator'
        : acc.role === 'operator'
          ? 'Operator'
          : 'Guru Pengampu';
    requestDelete({
      key: `account:${acc.id}`,
      title: 'Menghapus Akun Pengguna',
      targetLabel: `${acc.displayName} (${acc.email})`,
      description: `Peran: ${roleLabel}. Akses masuk akun ini akan dicabut.`,
      onConfirm: async () => {
        await removeStaffAccount(acc.id);
        await loadAccounts();
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl font-bold font-display tracking-tight text-slate-900 dark:text-slate-100">
              Manajemen Akun Admin, Operator &amp; Guru Pengampu
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>
                Hanya akun Google yang didaftarkan di sini yang dapat masuk ke sistem penilaian dan daftar hadir.
              </span>
              {isRefreshing && <InlineLoadingIndicator label="Menyegarkan..." />}
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4 shrink-0" />
            Tambah Akun Baru
          </button>
        </div>
      </div>

      <div
        data-academic-table-card="true"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
      >
        {isInitialLoading ? (
          showAccountsSkeleton ? (
            <ListSkeleton variant="accounts" rows={5} />
          ) : (
            <div className="min-h-[240px]" aria-hidden="true" />
          )
        ) : loadError && accounts.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
              Gagal Memuat Daftar Akun
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => void loadAccounts()}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : accounts.length === 0 ? (
          <div className="p-10 text-center">
            <Users className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Belum ada akun Guru Pengampu terdaftar.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
              Tambahkan email Google guru pengampu agar mereka dapat login dan mengisi nilai atau daftar hadir.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 bg-slate-900 dark:bg-teal-700 text-white text-sm font-medium rounded-xl cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Daftarkan Guru Pertama
            </button>
          </div>
        ) : (
          <AcademicTableViewport ref={tableScrollRef} height="docked">
            <table className={`${ACADEMIC_TABLE_TOKENS.table} min-w-[780px] text-xs sm:text-[13px]`}>
              <thead className={ACADEMIC_TABLE_TOKENS.thead}>
                <tr className={ACADEMIC_TABLE_TOKENS.theadRow}>
                  <th
                    className={`${ACADEMIC_TABLE_TOKENS.th} sticky left-0 z-20 lg:static bg-[#f8fafc] dark:bg-[#111927] py-2.5 px-4 min-w-[170px] max-w-[220px] lg:max-w-none sticky-col-shadow lg:shadow-none`}
                  >
                    Nama &amp; NIP
                  </th>
                  <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 whitespace-nowrap`}>
                    Email Google
                  </th>
                  <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 whitespace-nowrap`}>
                    Peran
                  </th>
                  <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 whitespace-nowrap`}>
                    Akses Fitur
                  </th>
                  <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 whitespace-nowrap`}>
                    Status
                  </th>
                  <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 text-right whitespace-nowrap`}>
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((acc) => {
                  const isRoot = acc.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
                  const canModifyTarget = isTrueAdmin || acc.role !== 'admin';
                  const operatorLabels = acc.role === 'operator' ? getOperatorFeatureLabels(acc) : [];
                  const isExpanded = Boolean(expandedOperatorIds[acc.id]);

                  return (
                    <tr
                      key={acc.id}
                      className={`${ACADEMIC_TABLE_TOKENS.row} group`}
                    >
                      <td className="sticky left-0 z-10 lg:static bg-white dark:bg-slate-900 group-hover:bg-[#f8fafc] dark:group-hover:bg-[#172133] min-w-[170px] max-w-[220px] lg:max-w-none py-3 px-4 align-middle border-b border-slate-100/90 dark:border-slate-800/70 sticky-col-shadow lg:shadow-none transition-colors">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 leading-snug break-words">
                          {acc.displayName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                          {acc.nip ? `NIP ${acc.nip}` : 'Tanpa NIP'}
                        </p>
                      </td>
                      <td className="py-3 px-4 align-middle text-slate-600 dark:text-slate-300 font-mono text-xs border-b border-slate-100/90 dark:border-slate-800/70 whitespace-nowrap">
                        {acc.email}
                      </td>
                      <td className="py-3 px-4 align-middle border-b border-slate-100/90 dark:border-slate-800/70 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          <ShieldCheck
                            className={`w-3.5 h-3.5 shrink-0 ${
                              acc.role === 'admin'
                                ? 'text-teal-600 dark:text-teal-400'
                                : acc.role === 'operator'
                                  ? 'text-blue-600 dark:text-blue-400'
                                  : 'text-sky-600 dark:text-sky-400'
                            }`}
                          />
                          {acc.role === 'admin'
                            ? 'Administrator'
                            : acc.role === 'operator'
                              ? 'Operator'
                              : 'Guru Pengampu'}
                        </span>
                      </td>
                      <td className="py-3 px-4 align-middle text-xs text-slate-600 dark:text-slate-300 max-w-[300px] border-b border-slate-100/90 dark:border-slate-800/70">
                        {acc.role === 'admin' ? (
                          <span>Akses Penuh Seluruh Sistem</span>
                        ) : acc.role === 'guru' ? (
                          <span>Kelas &amp; Mapel Sendiri</span>
                        ) : operatorLabels.length === 0 ? (
                          <span className="text-slate-400 dark:text-slate-500">
                            Belum ada fitur aktif
                          </span>
                        ) : (
                          <div className="space-y-1.5">
                            <button
                              type="button"
                              onClick={() => toggleExpandedOperator(acc.id)}
                              aria-expanded={isExpanded}
                              className="inline-flex items-center gap-1 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-teal-700 dark:hover:text-teal-400 transition-colors cursor-pointer"
                              title="Klik untuk melihat rincian akses fitur operator"
                            >
                              <span>{summarizeOperatorFeatures(acc)}</span>
                              <ChevronDown
                                className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${
                                  isExpanded ? 'rotate-180 text-teal-600 dark:text-teal-400' : ''
                                }`}
                              />
                            </button>
                            {isExpanded && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {operatorLabels.map((label) => (
                                  <span
                                    key={label}
                                    className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100/90 dark:bg-slate-800 text-[10.5px] font-medium text-slate-700 dark:text-slate-200"
                                  >
                                    {label}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 align-middle border-b border-slate-100/90 dark:border-slate-800/70 whitespace-nowrap">
                        {acc.active ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            Aktif
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">
                            <XCircle className="w-3.5 h-3.5 shrink-0" />
                            Nonaktif
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 align-middle text-right border-b border-slate-100/90 dark:border-slate-800/70 whitespace-nowrap">
                        {canModifyTarget ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(acc)}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                              title="Edit Akun"
                              aria-label={`Edit akun ${acc.displayName}`}
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            {!isRoot && (
                              <button
                                type="button"
                                onClick={() => handleDelete(acc)}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                title="Hapus Akun"
                                aria-label={`Hapus akun ${acc.displayName}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            Khusus Admin
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </AcademicTableViewport>
        )}
      </div>

      {/* Create/Edit Modal */}
      <AnimatePresence>
        {modalOpen && (
          <ModalOverlay
            key="admin-account-modal"
            onBackdropClick={saving ? undefined : () => setModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="shrink-0 p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  {editingAccount ? (
                    <Edit3 className="w-4 h-4" />
                  ) : (
                    <UserPlus className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {editingAccount ? 'Edit Akun Pengguna' : 'Daftarkan Akun Manual'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    Atur email Google, nama, gelar akademik, peran, dan hak akses pengguna.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
                {errorMsg && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                    {errorMsg}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Email Akun Google
                  </label>
                  <input
                    type="email"
                    required
                    disabled={Boolean(editingAccount)}
                    maxLength={FIELD_LIMITS.emailMax}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="contoh: guru.matematika@gmail.com"
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Nama Lengkap (Tanpa Gelar)
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.displayNameMax}
                      value={baseName}
                      onChange={(e) => setBaseName(e.target.value)}
                      placeholder="Contoh: Ahmad Fauzi"
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      NIP / Kode Guru (Opsional)
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.nipMax}
                      value={nip}
                      onChange={(e) => setNip(e.target.value)}
                      placeholder="198801..."
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Gelar Akademik (Opsional)
                  </label>
                  <DegreePicker
                    selectedDegrees={selectedDegrees}
                    onChange={setSelectedDegrees}
                  />
                  {(baseName.trim() || selectedDegrees.length > 0) && (
                    <div className="mt-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Pratinjau Penulisan Nama &amp; Gelar
                        </p>
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                          {formattedFullName || '-'}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] font-mono shrink-0 ${
                          formattedFullName.length > FIELD_LIMITS.displayNameMax
                            ? 'text-rose-600 dark:text-rose-400 font-bold'
                            : 'text-slate-400'
                        }`}
                      >
                        {formattedFullName.length}/{FIELD_LIMITS.displayNameMax}
                      </span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Peran Pengguna
                    </label>
                    <SeamlessSelect
                      ariaLabel="Peran Pengguna"
                      variant="subtle"
                      value={role}
                      disabled={isSelfPrivilegeLocked}
                      onChange={(val) => {
                        if (isSelfPrivilegeLocked) return;
                        setRole(val as StaffRole);
                      }}
                      options={[
                        { value: 'guru', label: 'Guru Pengampu' },
                        { value: 'operator', label: 'Operator' },
                        ...(isTrueAdmin ? [{ value: 'admin', label: 'Administrator' }] : []),
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Status Akun
                    </label>
                    <SeamlessSelect
                      ariaLabel="Status Akun"
                      variant="subtle"
                      value={active ? '1' : '0'}
                      disabled={isSelfPrivilegeLocked}
                      onChange={(val) => {
                        if (isSelfPrivilegeLocked) return;
                        setActive(val === '1');
                      }}
                      options={[
                        { value: '1', label: 'Aktif (Dapat Masuk)' },
                        { value: '0', label: 'Nonaktif (Dibekukan)' },
                      ]}
                    />
                  </div>
                </div>
                {isSelfPrivilegeLocked && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400">
                    Peran, status aktif, dan hak fitur akun Anda sendiri hanya dapat diubah oleh Administrator untuk menjaga keamanan sistem.
                  </p>
                )}

                <AnimatePresence initial={false} mode="wait">
                {role === 'guru' && (
                  <motion.div
                    key="role-guru-info"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16, ease: MOTION_EASE_OUT }}
                    className="border-t border-slate-100 dark:border-slate-800 pt-3"
                  >
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Guru pengampu hanya dapat mengakses dan mengelola kelas serta mata pelajaran yang ditambahkan sendiri.
                    </p>
                  </motion.div>
                )}

                {role === 'operator' && (
                  <motion.div
                    key="role-operator-perms"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                    className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Sliders className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            Hak Akses Fitur Operator ({operatorFeatures.length}/{ALL_OPERATOR_FEATURES.length})
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Tentukan fitur yang boleh diakses oleh akun Operator ini.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-semibold">
                        <button
                          type="button"
                          disabled={isSelfPrivilegeLocked}
                          onClick={() => setOperatorFeatures([...assignableOperatorFeatures])}
                          className="text-teal-700 dark:text-teal-400 hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Pilih Semua
                        </button>
                        <span className="text-slate-300 dark:text-slate-700">|</span>
                        <button
                          type="button"
                          disabled={isSelfPrivilegeLocked}
                          onClick={() =>
                            setOperatorFeatures(
                              DEFAULT_OPERATOR_FEATURES.filter((k) =>
                                assignableOperatorFeatureSet.has(k),
                              ),
                            )
                          }
                          className="text-slate-600 dark:text-slate-300 hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Standar
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3.5 pt-1">
                      {OPERATOR_FEATURE_GROUPS.map((group, groupIdx) => {
                        const groupItems = OPERATOR_FEATURE_OPTIONS.filter(
                          (opt) => opt.group === group.id,
                        );
                        const groupCheckedCount = groupItems.filter((opt) =>
                          operatorFeatures.includes(opt.key),
                        ).length;
                        const allGroupChecked =
                          groupItems.length > 0 && groupCheckedCount === groupItems.length;
                        return (
                          <div
                            key={group.id}
                            className={`space-y-2 ${
                              groupIdx > 0
                                ? 'pt-3.5 border-t border-slate-200/80 dark:border-slate-800'
                                : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                {group.title} ({groupCheckedCount}/{groupItems.length})
                              </p>
                              <button
                                type="button"
                                disabled={isSelfPrivilegeLocked}
                                onClick={() => toggleOperatorFeatureGroup(group.id)}
                                className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                {allGroupChecked ? 'Hapus Grup' : 'Pilih Semua Grup'}
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {groupItems.map((opt) => {
                                const checked = operatorFeatures.includes(opt.key);
                                const isDisabledOption =
                                  isSelfPrivilegeLocked ||
                                  (!isTrueAdmin && !assignableOperatorFeatureSet.has(opt.key));
                                return (
                                  <label
                                    key={opt.key}
                                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition-colors ${
                                      isDisabledOption
                                        ? 'opacity-55 cursor-not-allowed bg-slate-50/70 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-800'
                                        : checked
                                          ? 'cursor-pointer bg-indigo-50/50 dark:bg-indigo-950/30 border-indigo-300 dark:border-indigo-700/80'
                                          : 'cursor-pointer bg-white dark:bg-slate-950/40 border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/60'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={isDisabledOption}
                                      onChange={() => toggleOperatorFeature(opt.key)}
                                      className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0 disabled:cursor-not-allowed"
                                    />
                                    <span className="min-w-0">
                                      <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                                        {opt.label}
                                      </span>
                                      <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                                        {opt.description}
                                      </span>
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      Ruang Kerja Mengajar (modul akademik dasar) otomatis tersedia bagi seluruh pengguna terdaftar (Admin, Operator, dan Guru).
                    </p>
                  </motion.div>
                )}
                </AnimatePresence>
              </div>

              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Akun'}
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>
    </div>
  );
};
