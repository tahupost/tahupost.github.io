import React, { useState } from 'react';
import {
  BookOpenCheck,
  FileSpreadsheet,
  GraduationCap,
  LogIn,
  LogOut,
  RotateCcw,
  ShieldAlert,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const LoginView: React.FC = () => {
  const {
    authStatus,
    firebaseUser,
    isConfigured,
    configError,
    loginError,
    connectionError,
    loginWithGoogle,
    logout,
    refreshProfile,
  } = useAuth();
  const [imgError, setImgError] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const handleLogin = async () => {
    setSigningIn(true);
    try {
      await loginWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  const handleRetryConnection = async () => {
    setRetrying(true);
    try {
      await refreshProfile();
    } finally {
      setRetrying(false);
    }
  };

  if (authStatus === 'connection_error' && firebaseUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6 pt-[calc(1.5rem+env(safe-area-inset-top,0px)+var(--wco-titlebar-height,0px))]">
        <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400 mb-5">
            <WifiOff className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-100 mb-2">
            Koneksi Database Terputus
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-3">
            Anda sudah masuk sebagai{' '}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {firebaseUser.email}
            </span>
            , namun aplikasi belum mendapat respons dari server Cloud Firestore.
          </p>
          {connectionError && (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-6">
              {connectionError}
            </p>
          )}
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              disabled={retrying}
              onClick={() => void handleRetryConnection()}
              className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-medium rounded-xl transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              {retrying ? 'Menghubungkan Ulang...' : 'Coba Hubungkan Ulang'}
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (authStatus === 'unauthorized' && firebaseUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6 pt-[calc(1.5rem+env(safe-area-inset-top,0px)+var(--wco-titlebar-height,0px))]">
        <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400 mb-5">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-100 mb-2">
            Akses Akun Belum Terdaftar
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-4">
            Akun Google <span className="font-semibold text-slate-900 dark:text-slate-100">{firebaseUser.email}</span> belum didaftarkan atau sedang dinonaktifkan oleh Administrator.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-6">
            Pendaftaran akun Guru Pengampu maupun Admin hanya dapat dibuat secara manual oleh Administrator melalui panel Manajemen Akun.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={logout}
              className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium rounded-xl hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Keluar & Gunakan Akun Lain
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 pt-[calc(env(safe-area-inset-top,0px)+var(--wco-titlebar-height,0px))] flex flex-col justify-center">
      <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm">
          {/* Left Panel: Auth & Features */}
          <div className="lg:col-span-6 p-6 sm:p-10 lg:p-12 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2.5 mb-8">
                <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <span className="text-lg font-bold font-display tracking-tight text-slate-900 dark:text-slate-100">
                  SIAKAD Presisi
                </span>
              </div>

              <h1 className="text-3xl sm:text-4xl font-bold font-display tracking-tight text-slate-900 dark:text-slate-100 leading-tight mb-4 [text-wrap:balance]">
                Manajemen Penilaian, Daftar Hadir & Ekspor Format Excel Sekolah
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed mb-8 max-w-xl">
                Ruang kerja akademik terpadu berbasis Data Induk sekolah: kelas, jurusan, mata pelajaran, dan daftar siswa tersinkronisasi otomatis melalui ID stabil untuk penilaian per Bab, daftar hadir, kenaikan kelas, riwayat perubahan dengan undo, hingga ekspor format Excel resmi sekolah.
              </p>

              <div className="space-y-4 mb-8 border-t border-slate-100 dark:border-slate-800 pt-6">
                <div className="flex items-start gap-3">
                  <BookOpenCheck className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Penilaian Per Bab, TP Bertingkat, UTS & UAS Terstruktur
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Kelola Bab, tujuan pembelajaran bernomor, dokumentasi aktivitas, nilai harian, UTS, dan UAS pada tabel adaptif dengan kontrol edit kolom maupun siswa.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <UserCheck className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Data Induk Terpusat, Daftar Hadir & Evaluasi Belajar
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Data induk kelas, jurusan, mapel, kenaikan kelas siswa, dan aturan penggabungan dikelola Admin atau Operator Data Induk; daftar hadir tetap terpisah per kelas dan tergabung otomatis saat rekap serta ekspor.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <FileSpreadsheet className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Ekspor Format Excel Sekolah & Riwayat Perubahan
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Pilih format Excel resmi sekolah, atur sumber nilai non-tes, unduh salinan utuh tanpa merusak rumus asli, serta pantau riwayat login dan undo perubahan data kapan saja.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div>
              {!isConfigured && (
                <div className="mb-4 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                  <p className="font-semibold mb-1">Konfigurasi Firebase Belum Terpasang di Build Ini</p>
                  <p>
                    {configError
                      ? configError
                      : 'Variabel VITE_FIREBASE_* belum diisi saat build. Tambahkan nilai VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_STORAGE_BUCKET, VITE_FIREBASE_MESSAGING_SENDER_ID, VITE_FIREBASE_APP_ID, dan VITE_FIREBASE_FIRESTORE_DATABASE_ID di GitHub Repository Settings → Secrets and variables → Actions, lalu jalankan ulang workflow deploy.'}
                  </p>
                </div>
              )}

              {loginError && (
                <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {loginError}
                </div>
              )}

              <button
                type="button"
                onClick={handleLogin}
                disabled={signingIn || !isConfigured}
                className="w-full min-h-[48px] flex items-center justify-center gap-2.5 px-6 py-3 bg-teal-700 hover:bg-teal-800 active:scale-[0.99] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-all cursor-pointer disabled:cursor-not-allowed"
              >
                <LogIn className="w-4 h-4" />
                {signingIn ? 'Menghubungkan ke Google...' : 'Masuk dengan Akun Google'}
              </button>

              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 text-center">
                Akses terbatas untuk Administrator, Operator Data Induk, dan Guru Pengampu yang terdaftar di sistem.
              </p>
            </div>
          </div>

          {/* Right Panel: Editorial Photography */}
          <div className="lg:col-span-6 relative min-h-[240px] lg:min-h-[540px] bg-slate-100 dark:bg-slate-800">
            {!imgError ? (
              <img
                src="./src/assets/images/academic_workspace_hero_1797298946004.jpg"
                alt="Meja kerja guru dan buku catatan nilai di ruang belajar modern"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-gradient-to-br from-teal-900 to-slate-900 text-white">
                <div className="w-16 h-16 rounded-2xl bg-teal-700 text-white flex items-center justify-center mb-3 shadow-lg">
                  <GraduationCap className="w-9 h-9" />
                </div>
                <p className="text-base font-semibold font-display">SIAKAD Presisi</p>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent flex items-end p-6 sm:p-8">
              <div className="text-white">
                <p className="text-xs font-medium text-teal-200 mb-1">
                  Sinkronisasi Real-Time & Lanjut Kerja Otomatis
                </p>
                <p className="text-sm sm:text-base font-medium leading-snug max-w-md">
                  Terhubung ke cloud untuk pencatatan di ponsel maupun desktop, dan langsung membuka kembali kelas serta mapel terakhir yang Anda kelola.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
