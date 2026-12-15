import React, { useState } from 'react';
import {
  BookOpenCheck,
  FileSpreadsheet,
  GraduationCap,
  LogIn,
  LogOut,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const LoginView: React.FC = () => {
  const { authStatus, firebaseUser, isConfigured, configError, loginError, loginWithGoogle, logout } = useAuth();
  const [imgError, setImgError] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const handleLogin = async () => {
    setSigningIn(true);
    try {
      await loginWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  if (authStatus === 'unauthorized' && firebaseUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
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
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-center">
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
                Pengelolaan Nilai Harian, Daftar Hadir & Pemetaan Excel
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed mb-8 max-w-xl">
                Satu ruang kerja akademik untuk mencatat penilaian per BAB dan tujuan pembelajaran, memantau skor kehadiran otomatis, serta mengisi langsung sel file Excel yang sudah ada.
              </p>

              <div className="space-y-4 mb-8 border-t border-slate-100 dark:border-slate-800 pt-6">
                <div className="flex items-start gap-3">
                  <BookOpenCheck className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Rekap Nilai Per BAB, UTS & UAS
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Lengkap dengan dokumentasi foto atau teks aktivitas serta label ketuntasan otomatis.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <UserCheck className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Daftar Hadir & Skor Kedisiplinan
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Hitung skor bobot Hadir, Sakit, Izin, Alpa, dan Bolos dengan pengelompokan kelas & mapel.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <FileSpreadsheet className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Deteksi Sheet & Sel File Excel Asli
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Petakan data ke sheet dan koordinat sel tertentu tanpa merusak format file Excel Anda.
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
                Akses terbatas untuk Administrator dan Guru Pengampu yang telah didaftarkan manual oleh Admin.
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
                <GraduationCap className="w-14 h-14 mb-3 opacity-80" />
                <p className="text-base font-semibold font-display">Ruang Kerja Akademik Digital</p>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent flex items-end p-6 sm:p-8">
              <div className="text-white">
                <p className="text-xs font-medium text-teal-200 mb-1">
                  Sinkronisasi Cloud & Mode Layar Penuh
                </p>
                <p className="text-sm sm:text-base font-medium leading-snug max-w-md">
                  Terhubung langsung ke Firebase Firestore untuk pencatatan di ruang kelas lewat ponsel maupun desktop.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
