import React, { useMemo } from 'react';
import { Check, ListChecks } from 'lucide-react';
import {
  Chapter,
  LearningActivity,
  formatAssessmentCategoryLabel,
  formatBabText,
  formatShortDateId,
  isFormatifActivity,
  isSumatifActivity,
  resolveSumatifScope,
} from '../types/academic';

interface Props {
  eligibleActivities: LearningActivity[];
  chapters: Chapter[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  compact?: boolean;
}

export const ManualNonTestActivityPicker: React.FC<Props> = ({
  eligibleActivities,
  chapters,
  selectedIds,
  onChange,
  compact = false,
}) => {
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const chapterIndexMap = useMemo(() => {
    const sorted = [...chapters].sort((a, b) => a.orderIndex - b.orderIndex);
    const map = new Map<string, { label: string; title: string }>();
    sorted.forEach((ch, idx) => {
      map.set(ch.id, {
        label: `Bab ${idx + 1}`,
        title: formatBabText(ch.title),
      });
    });
    return map;
  }, [chapters]);

  const toggleActivity = (id: string) => {
    if (selectedSet.has(id)) {
      onChange(selectedIds.filter((item) => item !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const handleSelectAll = () => {
    onChange(eligibleActivities.map((a) => a.id));
  };

  const handleClearAll = () => {
    onChange([]);
  };

  if (eligibleActivities.length === 0) return null;

  const allSelected = selectedIds.length >= eligibleActivities.length;

  return (
    <div className="rounded-xl border border-teal-200/80 dark:border-teal-800/70 bg-teal-50/40 dark:bg-teal-950/25 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ListChecks className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            Pilih Asesmen Non Tes (Tugas Praktik &amp; Lain-lain)
          </span>
          <span
            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
              selectedIds.length > 0
                ? 'bg-teal-100 text-teal-800 dark:bg-teal-900/60 dark:text-teal-200'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
            }`}
          >
            {selectedIds.length} / {eligibleActivities.length} dipilih
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-semibold">
          {!allSelected && (
            <button
              type="button"
              onClick={handleSelectAll}
              className="text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
            >
              Pilih Semua
            </button>
          )}
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:underline cursor-pointer"
            >
              Hapus Pilihan
            </button>
          )}
        </div>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
        Terkunci hanya pada jenis aktivitas <span className="font-semibold text-slate-700 dark:text-slate-300">Tugas Praktik</span> dan{' '}
        <span className="font-semibold text-slate-700 dark:text-slate-300">Lain-lain</span>. Jika memilih lebih dari satu asesmen, nilai akhir diambil dari rata-ratanya.
      </p>

      <div
        className={`grid grid-cols-1 ${
          compact ? '' : 'sm:grid-cols-2'
        } gap-1.5 max-h-56 overflow-y-auto academic-scroll pr-0.5`}
      >
        {eligibleActivities.map((act) => {
          const checked = selectedSet.has(act.id);
          const chInfo = act.chapterId ? chapterIndexMap.get(act.chapterId) : undefined;
          const resolvedCat = isSumatifActivity(act)
            ? 'sumatif'
            : isFormatifActivity(act)
              ? 'formatif'
              : act.assessmentCategory;
          const catLabel = formatAssessmentCategoryLabel(resolvedCat, resolveSumatifScope(act));
          const typeLabel =
            act.activityType === 'Lain-lain' && act.customTypeLabel?.trim()
              ? `Lain-lain · ${act.customTypeLabel.trim()}`
              : act.activityType;
          const dateLabel = act.date ? formatShortDateId(act.date) : '';

          return (
            <button
              key={act.id}
              type="button"
              onClick={() => toggleActivity(act.id)}
              className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors flex items-start gap-2.5 cursor-pointer ${
                checked
                  ? 'border-teal-500 bg-white dark:bg-slate-900 shadow-xs'
                  : 'border-slate-200/90 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <span
                className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                  checked
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950'
                }`}
              >
                {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
              </span>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {act.title}
                </div>
                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                  <span
                    className={`px-1.5 py-0.5 rounded font-semibold ${
                      act.activityType === 'Tugas Praktik'
                        ? 'bg-teal-100/80 text-teal-800 dark:bg-teal-900/50 dark:text-teal-200'
                        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {typeLabel}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-medium">
                    {catLabel}
                  </span>
                  {chInfo && (
                    <span className="text-slate-500 dark:text-slate-400 font-medium">
                      {chInfo.label}
                    </span>
                  )}
                  {dateLabel && (
                    <span className="text-slate-400 dark:text-slate-500">
                      • {dateLabel}
                    </span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {selectedIds.length === 0 && (
        <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
          Belum ada asesmen dipilih. Kolom Nilai Sumatif Akhir Semester Non Tes akan kosong sampai minimal 1 asesmen dipilih.
        </p>
      )}
    </div>
  );
};
