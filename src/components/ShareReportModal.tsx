import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Link2,
  Loader2,
  RefreshCw,
  Share2,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { ModalOverlay } from './MotionPrimitives';
import {
  getSharedAcademicLink,
  saveSharedAcademicLink,
} from '../services/academicService';
import {
  AttendanceSession,
  Chapter,
  CombinedWeights,
  LearningActivity,
  SchoolClass,
  SharedAcademicLink,
  SharedReportVisibility,
  Student,
  Subject,
  formatAcademicYearWithSemester,
  getSharedReportUrl,
  resolveSubjectShortId,
} from '../types/academic';

export interface WorkspaceShareSnapshot {
  classId: string;
  subjectId: string;
  students?: Student[];
  chapters?: Chapter[];
  activities?: LearningActivity[];
  grades?: Record<string, Record<string, number | null>>;
  sessions?: AttendanceSession[];
  combinedStudents?: Student[];
  combinedChapters?: Chapter[];
  combinedActivities?: LearningActivity[];
  combinedGrades?: Record<string, Record<string, number | null>>;
  combinedSessions?: AttendanceSession[];
  preserveExistingCombined?: boolean;
}

interface Props {
  isOpen: boolean;
  schoolClass: SchoolClass | null;
  subject: Subject | null;
  teacherDisplayName?: string;
  weights?: CombinedWeights;
  workspaceSnapshot?: WorkspaceShareSnapshot | null;
  onClose: () => void;
  onSaved?: (link: SharedAcademicLink) => void;
}

export const ShareReportModal: React.FC<Props> = ({
  isOpen,
  schoolClass,
  subject,
  teacherDisplayName,
  weights,
  workspaceSnapshot,
  onClose,
  onSaved,
}) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [visibility, setVisibility] = useState<SharedReportVisibility>({
    attendance: false,
    grades: false,
    susulan: true,
    combined: true,
    reportCard: true,
  });
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const shortId =
    schoolClass && subject ? resolveSubjectShortId(subject, schoolClass) : '';
  const shareUrl = shortId ? getSharedReportUrl(shortId) : '';

  useEffect(() => {
    if (!isOpen || !shortId) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setCopiedUrl(false);
    setCopiedId(false);

    void (async () => {
      try {
        const existing = await getSharedAcademicLink(shortId);
        if (cancelled) return;
        if (existing) {
          setEnabled(Boolean(existing.enabled));
          setVisibility({
            attendance: false,
            grades: false,
            susulan: existing.visibility?.susulan !== false,
            combined: Boolean(existing.visibility?.combined),
            reportCard: existing.visibility?.reportCard !== false,
          });
        } else {
          setEnabled(true);
          setVisibility({
            attendance: false,
            grades: false,
            susulan: true,
            combined: true,
            reportCard: true,
          });
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Gagal memuat pengaturan shortlink.',
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, shortId]);

  const showModal = Boolean(isOpen && schoolClass && subject);

  const selectedCount =
    (visibility.susulan !== false ? 1 : 0) +
    (visibility.combined ? 1 : 0) +
    (visibility.reportCard !== false ? 1 : 0);

  const handleCopy = async (value: string, type: 'url' | 'id') => {
    try {
      await navigator.clipboard?.writeText(value);
      if (type === 'url') {
        setCopiedUrl(true);
        window.setTimeout(() => setCopiedUrl(false), 1800);
      } else {
        setCopiedId(true);
        window.setTimeout(() => setCopiedId(false), 1800);
      }
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (enabled && selectedCount === 0) {
      setErrorMsg(
        'Centang minimal satu bagian (Asesmen Susulan, Evaluasi Belajar, atau Nilai Rapor) agar tautan aktif dapat dilihat siswa.',
      );
      return;
    }

    if (!schoolClass || !subject) return;
    setSaving(true);
    try {
      const matchesWorkspace =
        workspaceSnapshot &&
        workspaceSnapshot.classId === schoolClass.id &&
        workspaceSnapshot.subjectId === subject.id;

      const saved = await saveSharedAcademicLink({
        schoolClass,
        subject,
        enabled,
        visibility,
        teacherDisplayName,
        weights,
        ...(matchesWorkspace
          ? {
              students: workspaceSnapshot.students,
              chapters: workspaceSnapshot.chapters,
              activities: workspaceSnapshot.activities,
              grades: workspaceSnapshot.grades,
              sessions: workspaceSnapshot.sessions,
              combinedStudents: workspaceSnapshot.combinedStudents,
              combinedChapters: workspaceSnapshot.combinedChapters,
              combinedActivities: workspaceSnapshot.combinedActivities,
              combinedGrades: workspaceSnapshot.combinedGrades,
              combinedSessions: workspaceSnapshot.combinedSessions,
              preserveExistingCombined: workspaceSnapshot.preserveExistingCombined,
            }
          : {}),
      });

      setSuccessMsg(
        enabled
          ? 'Pengaturan shortlink disimpan. Siswa cukup me-refresh tautan untuk melihat perubahan.'
          : 'Tautan berbagi berhasil dinonaktifkan.',
      );
      onSaved?.(saved);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan pengaturan shortlink.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {showModal && schoolClass && subject && (
        <ModalOverlay
          key="share-report-modal"
          onBackdropClick={saving ? undefined : onClose}
          overlayClassName="bg-slate-950/60 p-4"
          panelClassName="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl"
        >
        <div className="shrink-0 px-5 py-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                Bagikan Laporan Siswa (Read-Only)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {subject.name} · {schoolClass.name} ({formatAcademicYearWithSemester(schoolClass.academicYear, schoolClass.semester)})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex flex-col min-h-0 flex-1">
          <div
            data-popup-scroll="true"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-5"
          >
          {/* Shortlink & 12-Char ID Box */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                Shortlink Siswa
              </span>
              <button
                type="button"
                onClick={() => void handleCopy(shortId, 'id')}
                className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-slate-500 hover:text-teal-700 cursor-pointer"
                title="Salin ID 12 karakter"
              >
                ID: <span className="text-slate-800 dark:text-slate-200">{shortId}</span>
                {copiedId ? (
                  <Check className="w-3 h-3 text-emerald-600" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
              </button>
            </div>

            <div className="flex items-stretch gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-0 h-10 px-3 text-xs font-mono font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 select-all focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="button"
                onClick={() => void handleCopy(shareUrl, 'url')}
                className="h-10 px-3.5 rounded-xl bg-slate-900 dark:bg-teal-700 hover:bg-slate-800 dark:hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Tersalin
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Salin Link
                  </>
                )}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Tautan selalu sama. Jika Anda mengubah pilihan data di bawah, siswa cukup me-refresh halaman link ini untuk melihat tampilan terbaru.
            </p>
          </div>

          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
              Memuat konfigurasi tautan...
            </div>
          ) : (
            <>
              {/* Link Activation Switch */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Status Tautan Publik
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {enabled
                      ? 'Aktif · Siswa dapat melihat laporan (hanya baca).'
                      : 'Nonaktif · Tautan tidak bisa diakses siswa.'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => setEnabled((prev) => !prev)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                    enabled ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                      enabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Visibility Checkboxes */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                    Data yang Ditampilkan ke Siswa
                  </label>
                  <span className="text-[11px] font-medium text-slate-500">
                    {selectedCount} dari 3 dipilih
                  </span>
                </div>

                <div className="space-y-2">
                  {[
                    {
                      key: 'susulan' as const,
                      title: 'Asesmen Susulan',
                      desc: 'Daftar asesmen harian susulan beserta lampiran & catatan dokumentasi bagi siswa berstatus Sakit (S) atau Izin (I).',
                    },
                    {
                      key: 'combined' as const,
                      title: 'Evaluasi Belajar',
                      desc: 'Ringkasan kehadiran (5 status), grafik perkembangan nilai per bab, serta kesimpulan evaluasi perkembangan belajar siswa.',
                    },
                    {
                      key: 'reportCard' as const,
                      title: 'Nilai Rapor',
                      desc: 'Tampilan Nilai Rapor resmi sekolah lengkap dengan statistik dan tabel rincian nilai.',
                    },
                  ].map((item) => {
                    const checked =
                      item.key === 'reportCard'
                        ? visibility.reportCard !== false
                        : item.key === 'susulan'
                          ? visibility.susulan !== false
                          : Boolean(visibility[item.key]);
                    return (
                      <label
                        key={item.key}
                        className={`flex items-start gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${
                          checked
                            ? 'border-teal-300 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/20'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setVisibility((prev) => ({
                              ...prev,
                              [item.key]: e.target.checked,
                            }))
                          }
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {item.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {item.desc}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}
          </div>

          <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Tutup
            </button>
            <button
              type="submit"
              disabled={loading || saving}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  Menyimpan...
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  Simpan &amp; Terapkan
                </>
              )}
            </button>
          </div>
        </form>
        </ModalOverlay>
      )}
    </AnimatePresence>
  );
};
