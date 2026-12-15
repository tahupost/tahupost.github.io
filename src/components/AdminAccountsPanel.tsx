import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../lib/firebase';
import {
  listStaffAccounts,
  removeStaffAccount,
  upsertStaffAccount,
} from '../services/academicService';
import { FIELD_LIMITS, SchoolClass, StaffAccount } from '../types/academic';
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
  onRefreshAuth: () => Promise<void>;
}

export const AdminAccountsPanel: React.FC<Props> = ({ classes, onRefreshAuth }) => {
  const { requestDelete } = useDeleteConfirm();
  const tableScrollRef = useRef<HTMLDivElement>(null);
  useStickyTableScroll(tableScrollRef);
  const { activeCell, selectCell } = useTableCrosshair();
  const [accounts, setAccounts] = useState<StaffAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<StaffAccount | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [nip, setNip] = useState('');
  const [role, setRole] = useState<'admin' | 'guru'>('guru');
  const [active, setActive] = useState(true);
  const [canAccessAllClasses, setCanAccessAllClasses] = useState(true);
  const [allowedClassIds, setAllowedClassIds] = useState<string[]>([]);

  const loadAccounts = async () => {
    setLoading(true);
    try {
      const list = await listStaffAccounts();
      setAccounts(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAccounts();
  }, []);

  const openCreateModal = () => {
    setEditingAccount(null);
    setEmail('');
    setDisplayName('');
    setNip('');
    setRole('guru');
    setActive(true);
    setCanAccessAllClasses(true);
    setAllowedClassIds([]);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (acc: StaffAccount) => {
    setEditingAccount(acc);
    setEmail(acc.email);
    setDisplayName(acc.displayName);
    setNip(acc.nip || '');
    setRole(acc.role);
    setActive(acc.active);
    setCanAccessAllClasses(acc.canAccessAllClasses);
    setAllowedClassIds(acc.allowedClassIds || []);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const toggleClassId = (classId: string) => {
    setAllowedClassIds((prev) =>
      prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!/^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9.-]+$/.test(trimmedEmail)) {
      setErrorMsg('Format email Google tidak valid.');
      return;
    }
    if (!displayName.trim()) {
      setErrorMsg('Nama lengkap wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      await upsertStaffAccount({
        email: trimmedEmail,
        displayName,
        nip,
        role,
        active,
        canAccessAllClasses: role === 'admin',
        allowedClassIds: [],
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
    requestDelete({
      key: `account:${acc.id}`,
      title: 'Menghapus Akun Pengguna',
      targetLabel: `${acc.displayName} (${acc.email})`,
      description: `Peran: ${acc.role === 'admin' ? 'Administrator' : 'Guru Pengampu'}. Akses masuk akun ini akan dicabut.`,
      onConfirm: async () => {
        await removeStaffAccount(acc.id);
        await loadAccounts();
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
            Manajemen Akun Admin & Guru Pengampu
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Hanya akun Google yang didaftarkan di sini yang dapat masuk ke sistem penilaian dan daftar hadir.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer shrink-0 whitespace-nowrap"
        >
          <UserPlus className="w-4 h-4" />
          Tambah Akun Baru
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            <div className="h-10 bg-slate-100 dark:bg-slate-800 rounded-lg animate-pulse" />
            <div className="h-10 bg-slate-100 dark:bg-slate-800 rounded-lg animate-pulse" />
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
          <div
            ref={tableScrollRef}
            className="overflow-auto max-h-[max(15rem,calc(100dvh-11.5rem))] lg:max-h-[max(18rem,calc(100dvh-8.5rem))] academic-scroll"
          >
            <table className="w-full text-left border-separate border-spacing-0 [&_th]:border-b [&_th]:border-slate-200 dark:[&_th]:border-slate-800 [&_tbody_td]:border-b [&_tbody_td]:border-slate-100 dark:[&_tbody_td]:border-slate-800">
              <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-800">
                <tr className="bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className={`py-3 px-4 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 0))}`}>
                    Nama & NIP
                  </th>
                  <th className={`py-3 px-4 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 1))}`}>
                    Email Google
                  </th>
                  <th className={`py-3 px-4 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 2))}`}>
                    Peran
                  </th>
                  <th className={`py-3 px-4 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 3))}`}>
                    Akses Kelas
                  </th>
                  <th className={`py-3 px-4 transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 4))}`}>
                    Status
                  </th>
                  <th className={`py-3 px-4 text-right transition-colors ${getHeaderCrosshairClass(isColumnInCrosshair(activeCell, 5))}`}>
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {accounts.map((acc, rowIdx) => {
                  const isRoot = acc.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
                  return (
                    <tr
                      key={acc.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td
                        onClick={() => selectCell(rowIdx, 0, true)}
                        className={`py-3.5 px-4 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, rowIdx, 0))}`}
                      >
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {acc.displayName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {acc.nip ? `NIP ${acc.nip}` : 'Tanpa NIP'}
                        </p>
                      </td>
                      <td
                        onClick={() => selectCell(rowIdx, 1, true)}
                        className={`py-3.5 px-4 text-slate-700 dark:text-slate-300 font-mono text-xs cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, rowIdx, 1))}`}
                      >
                        {acc.email}
                      </td>
                      <td
                        onClick={() => selectCell(rowIdx, 2, true)}
                        className={`py-3.5 px-4 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, rowIdx, 2))}`}
                      >
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                          <ShieldCheck
                            className={`w-3.5 h-3.5 ${
                              acc.role === 'admin'
                                ? 'text-teal-600 dark:text-teal-400'
                                : 'text-sky-600 dark:text-sky-400'
                            }`}
                          />
                          {acc.role === 'admin' ? 'Administrator' : 'Guru Pengampu'}
                        </span>
                      </td>
                      <td
                        onClick={() => selectCell(rowIdx, 3, true)}
                        className={`py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, rowIdx, 3))}`}
                      >
                        {acc.role === 'admin' ? 'Semua Kelas & Mapel' : 'Kelas & Mapel Sendiri'}
                      </td>
                      <td
                        onClick={() => selectCell(rowIdx, 4, true)}
                        className={`py-3.5 px-4 cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, rowIdx, 4))}`}
                      >
                        {acc.active ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Aktif
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 dark:text-rose-400">
                            Nonaktif
                          </span>
                        )}
                      </td>
                      <td
                        onClick={() => selectCell(rowIdx, 5, true)}
                        className={`py-3.5 px-4 text-right cursor-pointer transition-colors ${getBodyCellCrosshairClass(getCrosshairKind(activeCell, rowIdx, 5))}`}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(acc)}
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            title="Edit Akun"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {!isRoot && (
                            <button
                              type="button"
                              onClick={() => handleDelete(acc)}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                              title="Hapus Akun"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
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

      {/* Create/Edit Modal */}
      {modalOpen && (
        <div
          data-popup-overlay="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div
            data-popup-scroll="true"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                {editingAccount ? 'Edit Akun Pengguna' : 'Daftarkan Akun Manual'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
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
                    Nama Lengkap
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.displayNameMax}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Nama beserta gelar"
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Peran Pengguna
                  </label>
                  <SeamlessSelect
                    ariaLabel="Peran Pengguna"
                    variant="subtle"
                    value={role}
                    onChange={(val) => setRole(val as 'admin' | 'guru')}
                    options={[
                      { value: 'guru', label: 'Guru Pengampu' },
                      { value: 'admin', label: 'Administrator' },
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
                    onChange={(val) => setActive(val === '1')}
                    options={[
                      { value: '1', label: 'Aktif (Dapat Masuk)' },
                      { value: '0', label: 'Nonaktif (Dibekukan)' },
                    ]}
                  />
                </div>
              </div>

              {role === 'guru' && (
                <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Guru pengampu hanya dapat mengakses dan mengelola kelas serta mata pelajaran yang ditambahkan sendiri.
                  </p>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Akun'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
