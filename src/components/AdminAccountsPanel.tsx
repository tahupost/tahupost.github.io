import React, { useEffect, useState } from 'react';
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

interface Props {
  classes: SchoolClass[];
  onRefreshAuth: () => Promise<void>;
}

export const AdminAccountsPanel: React.FC<Props> = ({ classes, onRefreshAuth }) => {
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
        canAccessAllClasses: role === 'admin' ? true : canAccessAllClasses,
        allowedClassIds: role === 'admin' || canAccessAllClasses ? [] : allowedClassIds,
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

  const handleDelete = async (acc: StaffAccount) => {
    if (acc.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) return;
    await removeStaffAccount(acc.id);
    await loadAccounts();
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
          <div className="overflow-x-auto academic-scroll">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4">Nama & NIP</th>
                  <th className="py-3 px-4">Email Google</th>
                  <th className="py-3 px-4">Peran</th>
                  <th className="py-3 px-4">Akses Kelas</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {accounts.map((acc) => {
                  const isRoot = acc.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
                  return (
                    <tr
                      key={acc.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {acc.displayName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {acc.nip ? `NIP ${acc.nip}` : 'Tanpa NIP'}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300 font-mono text-xs">
                        {acc.email}
                      </td>
                      <td className="py-3.5 px-4">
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
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {acc.role === 'admin' || acc.canAccessAllClasses
                          ? 'Semua Kelas'
                          : `${acc.allowedClassIds.length} Kelas Terpilih`}
                      </td>
                      <td className="py-3.5 px-4">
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
                      <td className="py-3.5 px-4 text-right">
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
                              onClick={() => void handleDelete(acc)}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl">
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
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as 'admin' | 'guru')}
                    className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="guru">Guru Pengampu</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Status Akun
                  </label>
                  <select
                    value={active ? '1' : '0'}
                    onChange={(e) => setActive(e.target.value === '1')}
                    className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="1">Aktif (Dapat Masuk)</option>
                    <option value="0">Nonaktif (Dibekukan)</option>
                  </select>
                </div>
              </div>

              {role === 'guru' && (
                <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
                  <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={canAccessAllClasses}
                      onChange={(e) => setCanAccessAllClasses(e.target.checked)}
                      className="w-4 h-4 rounded text-teal-700 focus:ring-teal-600"
                    />
                    Izinkan akses ke seluruh kelas
                  </label>

                  {!canAccessAllClasses && (
                    <div>
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                        Pilih kelas yang diampu guru ini:
                      </p>
                      {classes.length === 0 ? (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                          Belum ada kelas dibuat. Buat kelas terlebih dahulu atau izinkan akses semua kelas.
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto p-2 rounded-xl border border-slate-200 dark:border-slate-700">
                          {classes.map((cls) => (
                            <label
                              key={cls.id}
                              className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer py-1"
                            >
                              <input
                                type="checkbox"
                                checked={allowedClassIds.includes(cls.id)}
                                onChange={() => toggleClassId(cls.id)}
                                className="w-4 h-4 rounded text-teal-700"
                              />
                              <span className="truncate">{cls.name}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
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
