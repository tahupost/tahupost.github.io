import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Download,
  Layers,
  Printer,
  Search,
  Share2,
  Target,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  MOTION_EASE_IN,
  MOTION_EASE_OUT,
  ModalOverlay,
  SUBTAB_TRANSITION,
} from './MotionPrimitives';
import { AdaptiveTabGroup } from './AdaptiveTabGroup';
import styles from './CombinedRecapModule.module.css';
import {
  AttendanceSession,
  Chapter,
  CombinedWeights,
  LearningActivity,
  SchoolClass,
  Student,
  Subject,
  computeAttendanceSummary,
  formatAcademicYearWithSemester,
} from '../types/academic';
import {
  ASSESSMENT_DISCIPLINE_TEXT_CLASS,
  ATTENDANCE_LABEL_TEXT_CLASS,
  ATTENDANCE_STATUS_VISUALS,
  ChapterEvaluationPoint,
  ChapterTrendDirection,
  buildAssessmentDisciplineSummary,
  buildChapterEvaluationSeries,
  buildStudentEvaluationConclusion,
  formatScoreNumber,
} from '../utils/evaluationAnalytics';
import {
  CombinedRecapExportPayload,
  exportCombinedRecapPdf,
  triggerDirectBrowserPrint,
} from '../utils/combinedRecapExport';
import {
  ButtonSpinner,
  InlineLoadingIndicator,
  TableSkeleton,
} from './SkeletonPrimitives';
import { useDelayedLoading } from '../hooks/useDelayedLoading';

interface Props {
  schoolClass?: SchoolClass | null;
  subject: Subject;
  students: Student[];
  chapters: Chapter[];
  activities: LearningActivity[];
  grades: Record<string, Record<string, number | null>>;
  sessions: AttendanceSession[];
  weights?: CombinedWeights;
  onChangeWeights?: (next: CombinedWeights) => Promise<void> | void;
  onOpenShareModal?: () => void;
  embedded?: boolean;
  externalSearchQuery?: string;
  isInitialLoading?: boolean;
  isRefreshing?: boolean;
}

type ChartMode = 'bar' | 'line';

const TREND_LABEL_MAP: Record<ChapterTrendDirection, { label: string; toneClass: string }> = {
  meningkat: {
    label: 'Tren Meningkat',
    toneClass: 'text-emerald-700 dark:text-emerald-400',
  },
  stabil: {
    label: 'Stabil & Konsisten',
    toneClass: 'text-teal-700 dark:text-teal-400',
  },
  fluktuatif: {
    label: 'Fluktuatif',
    toneClass: 'text-amber-700 dark:text-amber-400',
  },
  menurun: {
    label: 'Perlu Perhatian (Menurun)',
    toneClass: 'text-rose-700 dark:text-rose-400',
  },
  belum_cukup: {
    label: 'Tren Belum Terlihat',
    toneClass: 'text-slate-500 dark:text-slate-400',
  },
};

const StudentPassportAvatar: React.FC<{ gender?: 'L' | 'P'; name: string }> = ({
  gender,
  name,
}) => {
  const isFemale = gender === 'P';

  return (
    <div
      role="img"
      aria-label={`Foto pas siswa ${isFemale ? 'perempuan' : 'laki-laki'} ${name}`}
      className="w-14 h-14 aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-gradient-to-b from-teal-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 shrink-0"
    >
      {isFemale ? (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full block"
        >
          <rect width="48" height="48" className="fill-teal-50/90 dark:fill-slate-800" />
          <circle cx="24" cy="20" r="16" className="fill-white/55 dark:fill-teal-950/35" />
          <path
            d="M12.5 21C12.5 12.8 17.4 8 24 8C30.6 8 35.5 12.8 35.5 21V32.5C35.5 34.4 34.1 35.8 32.2 35.8H15.8C13.9 35.8 12.5 34.4 12.5 32.5V21Z"
            className="fill-slate-700 dark:fill-slate-600"
          />
          <path
            d="M6.5 48C7.4 39.2 13.8 34.8 24 34.8C34.2 34.8 40.6 39.2 41.5 48H6.5Z"
            className="fill-white dark:fill-slate-200"
          />
          <path
            d="M6.5 48C7.4 39.2 13.8 34.8 24 34.8C34.2 34.8 40.6 39.2 41.5 48"
            className="stroke-slate-200 dark:stroke-slate-400"
            strokeWidth="1"
          />
          <path
            d="M19 35.1L24 40.2L29 35.1"
            className="fill-slate-100 dark:fill-slate-300 stroke-slate-300 dark:stroke-slate-500"
            strokeWidth="1"
            strokeLinejoin="round"
          />
          <path
            d="M22.7 39L24 40.6L25.3 39L26 48H22L22.7 39Z"
            className="fill-teal-700 dark:fill-teal-600"
          />
          <rect
            x="21"
            y="29.5"
            width="6"
            height="6.2"
            rx="3"
            className="fill-amber-200/95 dark:fill-amber-300/85"
          />
          <ellipse
            cx="24"
            cy="21.5"
            rx="7.8"
            ry="9"
            className="fill-amber-100 dark:fill-amber-200/90"
          />
          <path
            d="M16 19.6C16.6 13.5 19.9 10.6 24.4 10.6C28.9 10.6 31.7 13.7 32 19.6C30.2 16.4 27.3 15 23.6 15C20.4 15 17.9 16.6 16 19.6Z"
            className="fill-slate-700 dark:fill-slate-600"
          />
          <circle cx="21.2" cy="21.6" r="0.9" className="fill-slate-700" />
          <circle cx="26.8" cy="21.6" r="0.9" className="fill-slate-700" />
          <path
            d="M22 25.4C23 26.3 25 26.3 26 25.4"
            className="stroke-slate-600/80"
            strokeWidth="1"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full block"
        >
          <rect width="48" height="48" className="fill-teal-50/90 dark:fill-slate-800" />
          <circle cx="24" cy="20" r="16" className="fill-white/55 dark:fill-teal-950/35" />
          <path
            d="M5.5 48C6.6 38.8 13.4 34.4 24 34.4C34.6 34.4 41.4 38.8 42.5 48H5.5Z"
            className="fill-white dark:fill-slate-200"
          />
          <path
            d="M5.5 48C6.6 38.8 13.4 34.4 24 34.4C34.6 34.4 41.4 38.8 42.5 48"
            className="stroke-slate-200 dark:stroke-slate-400"
            strokeWidth="1"
          />
          <path
            d="M18.4 34.8L24 40.4L29.6 34.8"
            className="fill-slate-100 dark:fill-slate-300 stroke-slate-300 dark:stroke-slate-500"
            strokeWidth="1"
            strokeLinejoin="round"
          />
          <path
            d="M22.4 38.8L24 40.7L25.6 38.8L26.3 48H21.7L22.4 38.8Z"
            className="fill-teal-700 dark:fill-teal-600"
          />
          <rect
            x="20.7"
            y="29.2"
            width="6.6"
            height="6.4"
            rx="3.2"
            className="fill-amber-200/95 dark:fill-amber-300/85"
          />
          <circle cx="15.8" cy="21.6" r="1.8" className="fill-amber-200/90 dark:fill-amber-300/80" />
          <circle cx="32.2" cy="21.6" r="1.8" className="fill-amber-200/90 dark:fill-amber-300/80" />
          <ellipse
            cx="24"
            cy="21.2"
            rx="8"
            ry="9.2"
            className="fill-amber-100 dark:fill-amber-200/90"
          />
          <path
            d="M15.6 19.8C15.6 12.6 19.1 8.8 24.4 8.8C29.8 8.8 32.5 12.4 32.4 19.8C31.6 15.8 29.4 14.2 26.5 13.9C24.2 13.6 22 14.5 19.1 14.8C17.4 15 16.4 16.9 15.6 19.8Z"
            className="fill-slate-800 dark:fill-slate-600"
          />
          <circle cx="21.1" cy="21.6" r="0.9" className="fill-slate-700" />
          <circle cx="26.9" cy="21.6" r="0.9" className="fill-slate-700" />
          <path
            d="M22 25.4C23 26.3 25 26.3 26 25.4"
            className="stroke-slate-600/80"
            strokeWidth="1"
            strokeLinecap="round"
          />
        </svg>
      )}
    </div>
  );
};

interface ChapterChartProps {
  points: ChapterEvaluationPoint[];
  kkm: number;
  mode: ChartMode;
  focusedChapterId: string | null;
  onFocusChapter: (chapterId: string | null) => void;
}

function buildTopRoundedBarPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): string {
  const r = Math.max(0, Math.min(radius, width / 2, height));
  const bottom = y + height;
  const right = x + width;
  return `M ${x} ${bottom} L ${x} ${y + r} Q ${x} ${y} ${x + r} ${y} L ${right - r} ${y} Q ${right} ${y} ${right} ${y + r} L ${right} ${bottom} Z`;
}

const ChapterProgressionChart: React.FC<ChapterChartProps> = ({
  points,
  kkm,
  mode,
  focusedChapterId,
  onFocusChapter,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const rawGradientId = useId();
  const gradientId = `siakad-eval-area-${rawGradientId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [measuredWidth, setMeasuredWidth] = useState<number>(640);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.floor(el.getBoundingClientRect().width);
      if (next > 0) setMeasuredWidth(next);
    };

    updateWidth();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateWidth);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  const count = points.length;
  // Always fit 100% inside the measured container width with symmetrical left & right margins
  const svgWidth = Math.max(240, measuredWidth);
  const isCompact = svgWidth < 400;
  const sidePad = isCompact ? 34 : 42;
  const padLeft = sidePad;
  const padRight = sidePad;
  const padTop = 28;
  const padBottom = 46;
  const chartHeight = 248;
  const plotHeight = chartHeight - padTop - padBottom;
  const plotRight = svgWidth - padRight;
  const plotWidth = Math.max(120, plotRight - padLeft);
  const slotWidth = plotWidth / Math.max(1, count);

  const yForScore = (val: number) =>
    padTop + plotHeight - (Math.min(100, Math.max(0, val)) / 100) * plotHeight;

  const xCenterForIndex = (idx: number) => {
    if (count === 1) return padLeft + plotWidth / 2;
    return padLeft + slotWidth * idx + slotWidth / 2;
  };

  const formatAxisLabel = (shortLabel: string) => {
    if (slotWidth >= 46) return shortLabel;
    if (slotWidth >= 30) return shortLabel.replace(/^Bab\s*/i, 'B');
    return shortLabel.replace(/^Bab\s*/i, '');
  };

  const scoreFontSize = slotWidth < 28 ? 8.5 : slotWidth < 42 ? 9.5 : 11;
  const axisFontSize = slotWidth < 30 ? 9.5 : slotWidth < 46 ? 10 : 11;
  const tickFontSize = isCompact ? 9 : 10;
  const ungradedLabel = slotWidth >= 38 ? 'Belum' : '—';
  const highSubLabel = slotWidth >= 48 ? 'Tertinggi' : slotWidth >= 34 ? 'Maks' : '';
  const lowSubLabel = slotWidth >= 48 ? 'Terendah' : slotWidth >= 34 ? 'Min' : '';

  const kkmY = yForScore(kkm);
  const gridTicks = [0, 25, 50, 75, 100];

  const gradedCoords = points
    .map((pt, idx) =>
      pt.score !== null
        ? {
            pt,
            x: xCenterForIndex(idx),
            y: yForScore(pt.score),
          }
        : null,
    )
    .filter((c): c is { pt: ChapterEvaluationPoint; x: number; y: number } => c !== null);

  const linePath =
    gradedCoords.length >= 2
      ? gradedCoords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ')
      : '';

  const areaPath =
    gradedCoords.length >= 2
      ? `${linePath} L ${gradedCoords[gradedCoords.length - 1].x} ${padTop + plotHeight} L ${gradedCoords[0].x} ${padTop + plotHeight} Z`
      : '';

  const barWidth = Math.min(44, Math.max(8, slotWidth * 0.54));
  const barRadius = barWidth < 14 ? 3 : 6;
  const pointBaseRadius = slotWidth < 26 ? 3.5 : slotWidth < 40 ? 4.2 : 5;

  return (
    <div ref={containerRef} className={styles.chartContainer}>
      <svg
        width="100%"
        height={chartHeight}
        viewBox={`0 0 ${svgWidth} ${chartHeight}`}
        className="block w-full select-none"
        role="img"
        aria-label="Grafik perkembangan nilai per bab"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0f766e" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0f766e" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal Gridlines & Y-Axis Ticks */}
        {gridTicks.map((tick) => {
          const ty = yForScore(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={plotRight}
                y1={ty}
                y2={ty}
                className={
                  tick === 0
                    ? 'stroke-slate-300 dark:stroke-slate-700'
                    : 'stroke-slate-200/80 dark:stroke-slate-800'
                }
                strokeWidth="1"
              />
              <text
                x={padLeft - 7}
                y={ty + 3.5}
                textAnchor="end"
                fontSize={tickFontSize}
                className="fill-slate-400 dark:fill-slate-500 font-mono"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* KKM Reference Line (Stacked compact label in equal right gutter for visual symmetry) */}
        {kkm > 0 && kkm <= 100 && (
          <g>
            <line
              x1={padLeft}
              x2={plotRight}
              y1={kkmY}
              y2={kkmY}
              className="stroke-amber-500/85 dark:stroke-amber-400/80"
              strokeWidth="1.25"
              strokeDasharray="4 4"
            />
            <text
              x={plotRight + 7}
              y={kkmY - 1.5}
              textAnchor="start"
              fontSize={isCompact ? 8 : 8.5}
              className="fill-amber-700/90 dark:fill-amber-400/90 font-mono font-semibold"
            >
              KKM
            </text>
            <text
              x={plotRight + 7}
              y={kkmY + 8.5}
              textAnchor="start"
              fontSize={tickFontSize}
              className="fill-amber-700 dark:fill-amber-400 font-mono font-bold"
            >
              {kkm}
            </text>
          </g>
        )}

        {/* Bar Mode (Flat bottom anchored on baseline, rounded top corners) */}
        {mode === 'bar' &&
          points.map((pt, idx) => {
            const cx = xCenterForIndex(idx);
            const isFocused = focusedChapterId === pt.chapterId;
            const axisLabel = formatAxisLabel(pt.shortLabel);

            if (pt.score === null) {
              const placeholderH = 26;
              const py = padTop + plotHeight - placeholderH;
              return (
                <g
                  key={pt.chapterId}
                  onMouseEnter={() => onFocusChapter(pt.chapterId)}
                  onMouseLeave={() => onFocusChapter(null)}
                  onClick={() =>
                    onFocusChapter(isFocused ? null : pt.chapterId)
                  }
                  className="cursor-pointer"
                >
                  <path
                    d={buildTopRoundedBarPath(
                      cx - barWidth / 2,
                      py,
                      barWidth,
                      placeholderH,
                      barRadius,
                    )}
                    className="fill-slate-100/80 dark:fill-slate-800/60 stroke-slate-300 dark:stroke-slate-700"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={cx}
                    y={py - 6}
                    textAnchor="middle"
                    fontSize={9}
                    className="fill-slate-400 dark:fill-slate-500 font-medium"
                  >
                    {ungradedLabel}
                  </text>
                  <text
                    x={cx}
                    y={padTop + plotHeight + 17}
                    textAnchor="middle"
                    fontSize={axisFontSize}
                    className={`font-semibold ${
                      isFocused
                        ? 'fill-teal-700 dark:fill-teal-300'
                        : 'fill-slate-500 dark:fill-slate-400'
                    }`}
                  >
                    {axisLabel}
                  </text>
                </g>
              );
            }

            const topY = yForScore(pt.score);
            const barH = Math.max(4, padTop + plotHeight - topY);
            const barFillClass = pt.belowKkm
              ? 'fill-rose-500 dark:fill-rose-500'
              : pt.isHighest
                ? 'fill-emerald-600 dark:fill-emerald-500'
                : 'fill-teal-600 dark:fill-teal-500';

            return (
              <g
                key={pt.chapterId}
                onMouseEnter={() => onFocusChapter(pt.chapterId)}
                onMouseLeave={() => onFocusChapter(null)}
                onClick={() => onFocusChapter(isFocused ? null : pt.chapterId)}
                className={styles.chartBar}
              >
                {isFocused && (
                  <rect
                    x={cx - barWidth / 2 - 3}
                    y={padTop}
                    width={barWidth + 6}
                    height={plotHeight}
                    rx={Math.min(8, barRadius + 2)}
                    className="fill-slate-100/70 dark:fill-slate-800/40"
                  />
                )}
                <path
                  d={buildTopRoundedBarPath(
                    cx - barWidth / 2,
                    topY,
                    barWidth,
                    barH,
                    barRadius,
                  )}
                  className={barFillClass}
                  opacity={focusedChapterId && !isFocused ? 0.65 : 1}
                />
                <text
                  x={cx}
                  y={Math.max(14, topY - 7)}
                  textAnchor="middle"
                  fontSize={scoreFontSize}
                  className={`font-mono font-bold ${
                    pt.belowKkm
                      ? 'fill-rose-700 dark:fill-rose-400'
                      : pt.isHighest
                        ? 'fill-emerald-700 dark:fill-emerald-400'
                        : 'fill-slate-800 dark:fill-slate-100'
                  }`}
                >
                  {formatScoreNumber(pt.score)}
                </text>
                <text
                  x={cx}
                  y={padTop + plotHeight + 17}
                  textAnchor="middle"
                  fontSize={axisFontSize}
                  className={`font-semibold ${
                    isFocused
                      ? 'fill-teal-700 dark:fill-teal-300'
                      : 'fill-slate-600 dark:fill-slate-300'
                  }`}
                >
                  {axisLabel}
                </text>
                {pt.isHighest && highSubLabel && (
                  <text
                    x={cx}
                    y={padTop + plotHeight + 31}
                    textAnchor="middle"
                    fontSize={9}
                    className="fill-emerald-700 dark:fill-emerald-400 font-semibold"
                  >
                    {highSubLabel}
                  </text>
                )}
                {pt.isLowest && !pt.isHighest && lowSubLabel && (
                  <text
                    x={cx}
                    y={padTop + plotHeight + 31}
                    textAnchor="middle"
                    fontSize={9}
                    className="fill-amber-700 dark:fill-amber-400 font-semibold"
                  >
                    {lowSubLabel}
                  </text>
                )}
              </g>
            );
          })}

        {/* Line Mode */}
        {mode === 'line' && (
          <>
            {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
            {linePath && (
              <path
                d={linePath}
                fill="none"
                className="stroke-teal-600 dark:stroke-teal-400"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {points.map((pt, idx) => {
              const cx = xCenterForIndex(idx);
              const isFocused = focusedChapterId === pt.chapterId;
              const axisLabel = formatAxisLabel(pt.shortLabel);

              if (pt.score === null) {
                return (
                  <g
                    key={pt.chapterId}
                    onMouseEnter={() => onFocusChapter(pt.chapterId)}
                    onMouseLeave={() => onFocusChapter(null)}
                    onClick={() => onFocusChapter(isFocused ? null : pt.chapterId)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={cx}
                      cy={padTop + plotHeight - 12}
                      r={Math.max(3, pointBaseRadius - 0.5)}
                      className="fill-slate-100 dark:fill-slate-800 stroke-slate-400 dark:stroke-slate-500"
                      strokeWidth="1.5"
                      strokeDasharray="2 2"
                    />
                    <text
                      x={cx}
                      y={padTop + plotHeight - 22}
                      textAnchor="middle"
                      fontSize={9}
                      className="fill-slate-400 dark:fill-slate-500 font-medium"
                    >
                      {ungradedLabel}
                    </text>
                    <text
                      x={cx}
                      y={padTop + plotHeight + 17}
                      textAnchor="middle"
                      fontSize={axisFontSize}
                      className="fill-slate-500 dark:fill-slate-400 font-semibold"
                    >
                      {axisLabel}
                    </text>
                  </g>
                );
              }

              const cy = yForScore(pt.score);
              const pointColorClass = pt.belowKkm
                ? 'fill-rose-600 dark:fill-rose-400'
                : pt.isHighest
                  ? 'fill-emerald-600 dark:fill-emerald-400'
                  : 'fill-teal-600 dark:fill-teal-400';

              return (
                <g
                  key={pt.chapterId}
                  onMouseEnter={() => onFocusChapter(pt.chapterId)}
                  onMouseLeave={() => onFocusChapter(null)}
                  onClick={() => onFocusChapter(isFocused ? null : pt.chapterId)}
                  className={styles.chartPoint}
                >
                  {isFocused && (
                    <line
                      x1={cx}
                      x2={cx}
                      y1={padTop}
                      y2={padTop + plotHeight}
                      className="stroke-teal-500/35"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isFocused ? pointBaseRadius + 1.5 : pointBaseRadius}
                    className={`${pointColorClass} stroke-white dark:stroke-slate-900`}
                    strokeWidth="2"
                  />
                  <text
                    x={cx}
                    y={Math.max(14, cy - 10)}
                    textAnchor="middle"
                    fontSize={scoreFontSize}
                    className={`font-mono font-bold ${
                      pt.belowKkm
                        ? 'fill-rose-700 dark:fill-rose-400'
                        : pt.isHighest
                          ? 'fill-emerald-700 dark:fill-emerald-400'
                          : 'fill-slate-800 dark:fill-slate-100'
                    }`}
                  >
                    {formatScoreNumber(pt.score)}
                  </text>
                  <text
                    x={cx}
                    y={padTop + plotHeight + 17}
                    textAnchor="middle"
                    fontSize={axisFontSize}
                    className={`font-semibold ${
                      isFocused
                        ? 'fill-teal-700 dark:fill-teal-300'
                        : 'fill-slate-600 dark:fill-slate-300'
                    }`}
                  >
                    {axisLabel}
                  </text>
                  {pt.isHighest && highSubLabel && (
                    <text
                      x={cx}
                      y={padTop + plotHeight + 31}
                      textAnchor="middle"
                      fontSize={9}
                      className="fill-emerald-700 dark:fill-emerald-400 font-semibold"
                    >
                      {highSubLabel}
                    </text>
                  )}
                  {pt.isLowest && !pt.isHighest && lowSubLabel && (
                    <text
                      x={cx}
                      y={padTop + plotHeight + 31}
                      textAnchor="middle"
                      fontSize={9}
                      className="fill-amber-700 dark:fill-amber-400 font-semibold"
                    >
                      {lowSubLabel}
                    </text>
                  )}
                </g>
              );
            })}
          </>
        )}
      </svg>
    </div>
  );
};

export const CombinedRecapModule: React.FC<Props> = ({
  schoolClass,
  subject,
  students,
  chapters,
  activities,
  grades,
  sessions,
  onOpenShareModal,
  embedded = false,
  externalSearchQuery = '',
  isInitialLoading = false,
  isRefreshing = false,
}) => {
  const showEvaluationSkeleton = useDelayedLoading(isInitialLoading, 160);
  const chartTabsGroupId = useId();
  const originClassTabsGroupId = useId();
  const [searchQuery, setSearchQuery] = useState('');
  const [originClassFilter, setOriginClassFilter] = useState<string>('all');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [mobileListOpen, setMobileListOpen] = useState(false);
  const [chartMode, setChartMode] = useState<ChartMode>('bar');
  const [focusedChapterId, setFocusedChapterId] = useState<string | null>(null);
  const [copiedTpDesc, setCopiedTpDesc] = useState(false);
  const [showTpChapterMatrix, setShowTpChapterMatrix] = useState(true);
  const [tpChapterSlideIndex, setTpChapterSlideIndex] = useState(0);
  const [tpChapterSlideDir, setTpChapterSlideDir] = useState<number>(1);
  const [expandedOtherActivityRate, setExpandedOtherActivityRate] = useState(false);
  const studentRailListRef = useRef<HTMLDivElement | null>(null);
  const [studentRailScrolled, setStudentRailScrolled] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printPreviewPayload, setPrintPreviewPayload] =
    useState<CombinedRecapExportPayload | null>(null);

  const kkm = subject.kkm || 75;

  const availableOriginClasses = useMemo(() => {
    const names = new Set<string>();
    students.forEach((stu) => {
      const clsName = (stu.className || '').trim();
      if (clsName) names.add(clsName);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'id'));
  }, [students]);

  useEffect(() => {
    if (
      originClassFilter !== 'all' &&
      !availableOriginClasses.includes(originClassFilter)
    ) {
      setOriginClassFilter('all');
    }
  }, [availableOriginClasses, originClassFilter]);

  const effectiveSearchQuery = searchQuery.trim() || externalSearchQuery.trim();

  // Compute attendance, assessment discipline & chapter evaluation summary once per loaded student (zero extra Firestore reads)
  const studentEvaluations = useMemo(() => {
    return students.map((stu) => {
      const att = computeAttendanceSummary(stu.id, sessions);
      const assessmentDiscipline = buildAssessmentDisciplineSummary({
        studentId: stu.id,
        sessions,
        activities,
        studentGrades: grades[stu.id],
        kkm,
      });
      const { points, stats } = buildChapterEvaluationSeries(
        chapters,
        activities,
        grades[stu.id],
        kkm,
      );
      return {
        student: stu,
        att,
        assessmentDiscipline,
        chapterPoints: points,
        chapterStats: stats,
      };
    });
  }, [students, sessions, chapters, activities, grades, kkm]);

  const filteredEvaluations = useMemo(() => {
    const q = effectiveSearchQuery.toLowerCase();
    return studentEvaluations.filter((entry) => {
      const matchesQuery =
        !q ||
        entry.student.name.toLowerCase().includes(q) ||
        (entry.student.nis || '').toLowerCase().includes(q);
      if (!matchesQuery) return false;

      if (originClassFilter !== 'all') {
        const clsName = (entry.student.className || '').trim();
        if (clsName !== originClassFilter) return false;
      }
      return true;
    });
  }, [studentEvaluations, effectiveSearchQuery, originClassFilter]);

  useEffect(() => {
    setExpandedOtherActivityRate(false);
    setTpChapterSlideIndex(0);
    setTpChapterSlideDir(1);
  }, [selectedStudentId]);

  useEffect(() => {
    const syncRailShadow = () => {
      const el = studentRailListRef.current;
      const next = Boolean(el && el.scrollTop > 1);
      setStudentRailScrolled((prev) => (prev === next ? prev : next));
    };
    const rafId = window.requestAnimationFrame(syncRailShadow);
    window.addEventListener('resize', syncRailShadow);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && studentRailListRef.current) {
      ro = new ResizeObserver(syncRailShadow);
      ro.observe(studentRailListRef.current);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncRailShadow);
      ro?.disconnect();
    };
  }, [filteredEvaluations.length]);

  useEffect(() => {
    if (filteredEvaluations.length === 0) return;
    const stillVisible = filteredEvaluations.some(
      (r) => r.student.id === selectedStudentId,
    );
    if (!stillVisible) {
      setSelectedStudentId(filteredEvaluations[0].student.id);
    }
  }, [filteredEvaluations, selectedStudentId]);

  useEffect(() => {
    setFocusedChapterId(null);
    setCopiedTpDesc(false);
  }, [selectedStudentId, subject.id]);

  const activeIndex = useMemo(() => {
    if (filteredEvaluations.length === 0) return -1;
    const idx = filteredEvaluations.findIndex(
      (r) => r.student.id === selectedStudentId,
    );
    return idx >= 0 ? idx : 0;
  }, [filteredEvaluations, selectedStudentId]);

  const activeEval = activeIndex >= 0 ? filteredEvaluations[activeIndex] : null;

  const activeConclusion = useMemo(() => {
    if (!activeEval) return null;
    return buildStudentEvaluationConclusion({
      studentName: activeEval.student.name,
      subjectName: subject.name,
      kkm,
      attendance: activeEval.att,
      chapterStats: activeEval.chapterStats,
      chapterPoints: activeEval.chapterPoints,
    });
  }, [activeEval, subject.name, kkm]);

  const handleCopyTpDescription = async () => {
    if (!activeConclusion) return;
    const text = activeConclusion.tpNarrativeSummary;
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedTpDesc(true);
      window.setTimeout(() => setCopiedTpDesc(false), 2000);
    } catch {
      // Ignore clipboard permission errors silently
    }
  };

  const focusedChapter = useMemo(() => {
    if (!activeEval || !focusedChapterId) return null;
    return (
      activeEval.chapterPoints.find((p) => p.chapterId === focusedChapterId) || null
    );
  }, [activeEval, focusedChapterId]);

  const academicYearLabel = (schoolClass?.academicYear || '').trim();
  const semesterLabel = schoolClass?.semester || '';
  const periodLabel = formatAcademicYearWithSemester(
    academicYearLabel,
    semesterLabel,
  );
  const teacherName = (subject.teacherName || '').trim();

  const resolvedStudentClassName =
    activeEval?.student.className?.trim() || schoolClass?.name || '-';
  const resolvedStudentMajorName =
    activeEval?.student.majorName?.trim() ||
    schoolClass?.majorName?.trim() ||
    subject.majorName?.trim() ||
    '';

  const buildExportPayload = (): CombinedRecapExportPayload | null => {
    if (!activeEval || !activeConclusion) return null;
    return {
      studentId: activeEval.student.id,
      studentName: activeEval.student.name,
      studentNis: activeEval.student.nis?.trim() || '-',
      className: resolvedStudentClassName,
      majorName: resolvedStudentMajorName || '-',
      subjectName: subject.name,
      teacherName,
      academicYear: academicYearLabel || '-',
      semester: semesterLabel || '-',
      periodLabel,
      kkm,
      chartMode,
      attendance: activeEval.att,
      assessmentDiscipline: activeEval.assessmentDiscipline,
      chapterPoints: activeEval.chapterPoints,
      chapterStats: activeEval.chapterStats,
      conclusion: activeConclusion,
    };
  };

  const handleExportPdf = () => {
    const payload = buildExportPayload();
    if (!payload || exportingPdf) return;
    setExportingPdf(true);
    window.setTimeout(() => {
      try {
        exportCombinedRecapPdf(payload);
      } finally {
        setExportingPdf(false);
      }
    }, 40);
  };

  const handlePrintEvaluation = () => {
    const payload = buildExportPayload();
    if (!payload) return;
    const { triggered } = triggerDirectBrowserPrint(payload);
    if (!triggered) {
      setPrintPreviewPayload(payload);
    }
  };

  const handleSelectPrevStudent = () => {
    if (filteredEvaluations.length <= 1 || activeIndex <= 0) return;
    setSelectedStudentId(filteredEvaluations[activeIndex - 1].student.id);
  };

  const handleSelectNextStudent = () => {
    if (
      filteredEvaluations.length <= 1 ||
      activeIndex >= filteredEvaluations.length - 1
    ) {
      return;
    }
    setSelectedStudentId(filteredEvaluations[activeIndex + 1].student.id);
  };

  const attendancePct = activeEval?.att.score ?? null;
  const attendanceBarWidth =
    attendancePct !== null ? Math.min(100, Math.max(0, attendancePct)) : 0;
  const attendanceBarColorClass =
    attendancePct === null
      ? 'bg-slate-300 dark:bg-slate-700'
      : attendancePct >= 80
        ? 'bg-emerald-600 dark:bg-emerald-500'
        : attendancePct >= 60
          ? 'bg-amber-500 dark:bg-amber-400'
          : 'bg-rose-600 dark:bg-rose-500';

  const hasActiveFilters =
    searchQuery.trim().length > 0 || originClassFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setOriginClassFilter('all');
  };

  return (
    <div className={`${styles.evaluationRoot} space-y-5`}>
      {/* Page Content Header (Local to Evaluasi Belajar — hidden in shared student link view) */}
      {!embedded && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100 tracking-tight text-balance">
                Evaluasi Belajar
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {subject.name}
                </span>
                {schoolClass?.name && (
                  <>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                      ·
                    </span>
                    <span>{schoolClass.name}</span>
                  </>
                )}
                {periodLabel && (
                  <>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                      ·
                    </span>
                    <span>{periodLabel}</span>
                  </>
                )}
                {teacherName && (
                  <>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                      ·
                    </span>
                    <span>Guru: {teacherName}</span>
                  </>
                )}
                {isRefreshing && <InlineLoadingIndicator label="Menyegarkan..." />}
              </p>
            </div>

            <div className="w-full lg:w-auto flex flex-wrap items-center gap-2 shrink-0">
              {onOpenShareModal && (
                <button
                  type="button"
                  onClick={onOpenShareModal}
                  className="flex-auto lg:flex-none min-h-[38px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0 text-teal-700 dark:text-teal-400" />
                  Bagikan
                </button>
              )}
              <button
                type="button"
                onClick={handlePrintEvaluation}
                disabled={!activeEval}
                title="Cetak evaluasi belajar siswa ini"
                className="flex-auto lg:flex-none min-h-[38px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Printer className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                Cetak
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={!activeEval || exportingPdf}
                title="Unduh file PDF evaluasi belajar siswa ini"
                className="flex-auto lg:flex-none min-h-[38px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-1.5 sm:py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {exportingPdf ? (
                  <ButtonSpinner className="w-3.5 h-3.5" />
                ) : (
                  <Download className="w-3.5 h-3.5 shrink-0" />
                )}
                {exportingPdf ? 'Mengekspor...' : 'Ekspor PDF'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search & Student Navigation Toolbar */}
      {(() => {
        const hasToolbarLeftControls = !embedded || availableOriginClasses.length > 1;
        return (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
            <div
              className={
                hasToolbarLeftControls
                  ? 'flex flex-col lg:flex-row lg:items-center justify-between gap-3'
                  : 'flex items-center justify-between gap-2.5 sm:gap-3'
              }
            >
              {hasToolbarLeftControls && (
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
                  {!embedded && (
                    <div className="relative flex-1 sm:max-w-xs min-w-0">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari nama atau NIS siswa..."
                        className="w-full min-h-[40px] pl-9 pr-8 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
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
                  )}

                  {availableOriginClasses.length > 1 && (
                    <AdaptiveTabGroup
                      layoutGroupId={`eval-origin-class-${originClassTabsGroupId}`}
                      ariaLabel="Filter kelas asal siswa"
                      variant="accent"
                      size="sm"
                      singleRowForFourAt="sm"
                      value={originClassFilter}
                      onChange={(next) => setOriginClassFilter(next)}
                      items={[
                        { id: 'all', label: 'Semua Kelas', icon: Layers },
                        ...availableOriginClasses.map((clsName) => ({
                          id: clsName,
                          label: clsName,
                          icon: Users,
                        })),
                      ]}
                    />
                  )}
                </div>
              )}

              <div
                className={
                  hasToolbarLeftControls
                    ? 'flex items-center justify-between lg:justify-end gap-2 min-w-0'
                    : 'flex items-center justify-between gap-2.5 sm:gap-3 w-full min-w-0'
                }
              >
                {/* Mobile / Tablet Student Picker Trigger */}
                {filteredEvaluations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMobileListOpen((v) => !v)}
                    aria-expanded={mobileListOpen}
                    aria-controls="evaluation-student-dropdown-list"
                    className={`xl:hidden flex-1 min-w-0 ${
                      hasToolbarLeftControls
                        ? 'sm:flex-none sm:max-w-[240px]'
                        : 'sm:max-w-xs'
                    } min-h-[38px] inline-flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer ${
                      mobileListOpen
                        ? 'border-teal-600/60 dark:border-teal-500/60 bg-white dark:bg-slate-900'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <span className="truncate">
                      {activeEval ? activeEval.student.name : 'Pilih Siswa'}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform duration-200 ease-out ${
                        mobileListOpen ? 'rotate-180 text-teal-600 dark:text-teal-400' : ''
                      }`}
                    />
                  </button>
                )}

                {/* Desktop balanced active student summary when left toolbar controls are omitted */}
                {!hasToolbarLeftControls && (
                  <div className="hidden xl:flex items-center gap-2 min-w-0 text-xs text-slate-500 dark:text-slate-400">
                    <span className="shrink-0">Siswa dipilih:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {activeEval ? activeEval.student.name : 'Tidak ditemukan'}
                    </span>
                  </div>
                )}

                <div
                  className={`flex items-center gap-1.5 shrink-0 ${
                    !hasToolbarLeftControls ? 'ml-auto' : ''
                  }`}
                >
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 px-1 whitespace-nowrap">
                    {filteredEvaluations.length > 0
                      ? `${activeIndex + 1} / ${filteredEvaluations.length}`
                      : '0 / 0'}
                  </span>
                  <button
                    type="button"
                    onClick={handleSelectPrevStudent}
                    disabled={activeIndex <= 0}
                    aria-label="Siswa sebelumnya"
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleSelectNextStudent}
                    disabled={
                      activeIndex < 0 || activeIndex >= filteredEvaluations.length - 1
                    }
                    aria-label="Siswa berikutnya"
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Collapsible Student List for Mobile / Tablet (Smooth Height + Opacity Motion) */}
            <AnimatePresence initial={false}>
              {mobileListOpen && filteredEvaluations.length > 0 && (
                <motion.div
                  id="evaluation-student-dropdown-list"
                  key="evaluation-student-dropdown-list"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{
                    height: 'auto',
                    opacity: 1,
                    transition: {
                      height: { duration: 0.24, ease: MOTION_EASE_OUT },
                      opacity: { duration: 0.18, ease: MOTION_EASE_OUT },
                    },
                  }}
                  exit={{
                    height: 0,
                    opacity: 0,
                    transition: {
                      height: { duration: 0.19, ease: MOTION_EASE_IN },
                      opacity: { duration: 0.12, ease: MOTION_EASE_IN },
                    },
                  }}
                  className="xl:hidden overflow-hidden will-change-[height,opacity]"
                >
                  <div className="pt-3">
                    <motion.div
                      initial={{ y: -6 }}
                      animate={{
                        y: 0,
                        transition: { duration: 0.22, ease: MOTION_EASE_OUT },
                      }}
                      exit={{
                        y: -4,
                        transition: { duration: 0.15, ease: MOTION_EASE_IN },
                      }}
                      className="pt-3 border-t border-slate-100 dark:border-slate-800 max-h-60 overflow-y-auto academic-scroll space-y-1"
                    >
                      {filteredEvaluations.map((entry, idx) => {
                        const isSelected = activeEval?.student.id === entry.student.id;
                        return (
                          <button
                            key={entry.student.id}
                            type="button"
                            onClick={() => {
                              setSelectedStudentId(entry.student.id);
                              setMobileListOpen(false);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-900 dark:text-teal-200 font-semibold'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <span className="text-[11px] font-mono tabular-nums text-slate-400 w-5 shrink-0">
                                {idx + 1}.
                              </span>
                              <div className="min-w-0">
                                <p className="text-xs truncate">{entry.student.name}</p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                                  NIS {entry.student.nis || '-'}
                                </p>
                              </div>
                            </div>
                            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                              {entry.att.score !== null ? `${entry.att.score.toFixed(0)}%` : '—'}
                            </span>
                          </button>
                        );
                      })}
                    </motion.div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })()}

      {/* Main Content Area: Loading Skeleton, Empty State, or Evaluation Dashboard */}
      {isInitialLoading ? (
        showEvaluationSkeleton ? (
          <TableSkeleton variant="evaluation" showKpis rows={5} columns={5} />
        ) : (
          <div className="min-h-[300px]" aria-hidden="true" />
        )
      ) : !activeEval || !activeConclusion ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {students.length === 0
              ? 'Belum ada data siswa pada kelas ini.'
              : 'Tidak ada siswa yang sesuai dengan pencarian.'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {students.length === 0
              ? 'Tambahkan siswa melalui Data Induk atau Kelas & Mapel untuk mulai melihat evaluasi belajar.'
              : 'Coba ubah kata kunci nama atau NIS siswa, atau reset filter kelas asal.'}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white transition-colors cursor-pointer"
            >
              Reset Filter
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[236px_minmax(0,1fr)] 2xl:grid-cols-[260px_minmax(0,1fr)] gap-5 items-start">
          {/* Desktop Student Rail */}
          <aside className="hidden xl:flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden xl:sticky xl:top-20 max-h-[calc(100vh-6.5rem)]">
            <div
              className={`relative z-10 shrink-0 bg-white dark:bg-slate-900 px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 transition-shadow duration-200 ${
                studentRailScrolled
                  ? 'shadow-[0_6px_14px_-6px_rgba(15,23,42,0.14)] dark:shadow-[0_8px_18px_-6px_rgba(0,0,0,0.55)]'
                  : 'shadow-none'
              }`}
            >
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Daftar Siswa
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {filteredEvaluations.length} siswa
              </span>
            </div>
            <div
              ref={studentRailListRef}
              onScroll={(e) => {
                const next = e.currentTarget.scrollTop > 1;
                setStudentRailScrolled((prev) => (prev === next ? prev : next));
              }}
              className="p-2 overflow-y-auto academic-scroll space-y-0.5"
            >
              {filteredEvaluations.map((entry, idx) => {
                const isSelected = activeEval.student.id === entry.student.id;
                return (
                  <button
                    key={entry.student.id}
                    type="button"
                    onClick={() => setSelectedStudentId(entry.student.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-900 dark:text-teal-200'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span
                        className={`text-[11px] font-mono tabular-nums w-5 shrink-0 ${
                          isSelected
                            ? 'text-teal-700 dark:text-teal-400 font-bold'
                            : 'text-slate-400'
                        }`}
                      >
                        {idx + 1}.
                      </span>
                      <div className="min-w-0">
                        <p
                          className={`text-xs truncate ${
                            isSelected ? 'font-bold' : 'font-medium'
                          }`}
                        >
                          {entry.student.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                          {entry.student.nis || '-'}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-mono tabular-nums shrink-0 ${
                        isSelected
                          ? 'text-teal-700 dark:text-teal-300 font-semibold'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {entry.att.score !== null ? `${entry.att.score.toFixed(0)}%` : '—'}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Main Single-Student Evaluation Dashboard */}
          <div className="min-w-0 space-y-5">
            {/* 1. Identitas Siswa & Informasi Akademik (Stacked two-tier layout: zero collision on all viewports) */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <StudentPassportAvatar
                  gender={activeEval.student.gender}
                  name={activeEval.student.name}
                />
                <div className="min-w-0 flex-1">
                  <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100 leading-snug break-words">
                    {activeEval.student.name}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-mono tabular-nums">
                      NIS {activeEval.student.nis?.trim() || '-'}
                    </span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                      ·
                    </span>
                    <span>Kelas {resolvedStudentClassName}</span>
                    {resolvedStudentMajorName && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span>{resolvedStudentMajorName}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Academic Context Metadata */}
              <dl
                className={`grid grid-cols-2 ${
                  teacherName ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
                } gap-x-4 gap-y-2.5 pt-3.5 border-t border-slate-100 dark:border-slate-800 text-xs`}
              >
                <div className="min-w-0">
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                    Mata Pelajaran
                  </dt>
                  <dd className="font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                    {subject.name}
                  </dd>
                </div>
                {teacherName && (
                  <div className="min-w-0">
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                      Guru Pengampu
                    </dt>
                    <dd className="font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                      {teacherName}
                    </dd>
                  </div>
                )}
                <div className="min-w-0">
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tahun Ajaran
                  </dt>
                  <dd className="font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate mt-0.5">
                    {academicYearLabel || '-'}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                    Semester
                  </dt>
                  <dd className="font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                    {semesterLabel || '-'}
                  </dd>
                </div>
              </dl>
            </section>

            {/* 2. Ringkasan Kehadiran (5 Kartu Statistik: Hadir, Sakit, Izin, Alpa, Bolos) */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div>
                  <h3 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100">
                    Ringkasan Kehadiran
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Total{' '}
                    <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                      {activeEval.att.totalMeetings}
                    </span>{' '}
                    pertemuan tercatat pada mata pelajaran ini
                  </p>
                </div>
                <div className="flex items-baseline gap-2 sm:text-right">
                  <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {attendancePct !== null ? `${attendancePct.toFixed(1)}%` : '—'}
                  </span>
                  <span
                    className={`text-xs font-semibold ${ATTENDANCE_LABEL_TEXT_CLASS[activeEval.att.label]}`}
                  >
                    {activeEval.att.label}
                  </span>
                </div>
              </div>

              {/* Attendance Progress Bar */}
              <div className="space-y-1.5">
                <div
                  className={`${styles.progressTrack} bg-slate-100 dark:bg-slate-800`}
                  role="progressbar"
                  aria-valuenow={Math.round(attendanceBarWidth)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Persentase kehadiran siswa"
                >
                  <div
                    className={`${styles.progressFill} ${attendanceBarColorClass}`}
                    style={{ width: `${attendanceBarWidth}%` }}
                  />
                </div>
              </div>

              {/* 5 Separate Status Cards Using Exact Daftar Hadir Colors */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-2.5 lg:gap-3">
                {ATTENDANCE_STATUS_VISUALS.map((statusMeta, idx) => {
                  const countVal = activeEval.att[statusMeta.countKey];
                  const pctOfMeetings =
                    activeEval.att.totalMeetings > 0
                      ? Math.round((countVal / activeEval.att.totalMeetings) * 100)
                      : null;

                  return (
                    <div
                      key={statusMeta.code}
                      className={`min-w-0 rounded-xl border px-3 py-2.5 sm:px-3 sm:py-3 flex flex-col justify-between gap-2 ${statusMeta.badgeClass} ${
                        idx === 4 ? 'col-span-2 sm:col-span-1' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span className="text-xs font-semibold truncate">
                          {statusMeta.label}
                        </span>
                        <span
                          className={`inline-flex items-center justify-center w-5 h-5 sm:w-6 sm:h-6 rounded-md text-[10px] sm:text-[11px] font-bold font-mono border shrink-0 ${statusMeta.solidClass}`}
                        >
                          {statusMeta.code}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-1.5 min-w-0">
                        <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums leading-none">
                          {countVal}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums opacity-80 shrink-0">
                          {pctOfMeetings !== null ? `${pctOfMeetings}%` : '—'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 2B. Kedisiplinan Mengikuti Asesmen (Sinkron Daftar Hadir & Rate Jenis Aktivitas) */}
            {(() => {
              const disc = activeEval.assessmentDiscipline;
              const discRateWidth =
                disc.participationRate !== null
                  ? Math.min(100, Math.max(0, disc.participationRate))
                  : 0;
              const discBarClass =
                disc.participationRate === null
                  ? 'bg-slate-300 dark:bg-slate-700'
                  : disc.participationRate >= 85
                    ? 'bg-teal-600 dark:bg-teal-500'
                    : disc.participationRate >= 65
                      ? 'bg-amber-500'
                      : 'bg-rose-600';

              return (
                <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                    <div>
                      <h3 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <ClipboardCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                        Kedisiplinan Mengikuti Asesmen
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Sinkronisasi daftar hadir &amp; asesmen pada tanggal yang sama ·{' '}
                        <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                          {disc.completedAssessments}/{disc.totalAssessments}
                        </span>{' '}
                        asesmen diikuti
                      </p>
                    </div>
                    <div className="flex items-baseline gap-2 sm:text-right">
                      <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {disc.participationRate !== null
                          ? `${disc.participationRate.toFixed(1)}%`
                          : '—'}
                      </span>
                      <span
                        className={`text-xs font-semibold ${ASSESSMENT_DISCIPLINE_TEXT_CLASS[disc.disciplineLabel]}`}
                      >
                        {disc.disciplineLabel}
                      </span>
                    </div>
                  </div>

                  {/* Overall Assessment Participation Bar */}
                  <div
                    className={`${styles.progressTrack} bg-slate-100 dark:bg-slate-800`}
                    role="progressbar"
                    aria-valuenow={Math.round(discRateWidth)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Persentase keikutsertaan asesmen siswa"
                  >
                    <div
                      className={`${styles.progressFill} ${discBarClass}`}
                      style={{ width: `${discRateWidth}%` }}
                    />
                  </div>

                  {/* 3 Synchronized Discipline Summary Tiles */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-3.5 py-3 flex flex-col justify-between gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Asesmen Diikuti
                      </span>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 leading-none">
                          {disc.completedAssessments}
                          <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
                            /{disc.totalAssessments}
                          </span>
                        </span>
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {disc.missingAssessments > 0
                            ? `${disc.missingAssessments} belum diikuti`
                            : 'Lengkap'}
                        </span>
                      </div>
                    </div>

                    <div
                      className={`rounded-xl border px-3.5 py-3 flex flex-col justify-between gap-1.5 ${
                        disc.presentWithoutAssessmentCount > 0
                          ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30'
                          : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25'
                      }`}
                    >
                      <span
                        className={`text-[11px] font-semibold flex items-center gap-1 ${
                          disc.presentWithoutAssessmentCount > 0
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {disc.presentWithoutAssessmentCount > 0 ? (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        )}
                        Hadir Tidak Ikut Asesmen
                      </span>
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className={`text-xl font-bold font-mono tabular-nums leading-none ${
                            disc.presentWithoutAssessmentCount > 0
                              ? 'text-rose-700 dark:text-rose-300'
                              : 'text-emerald-800 dark:text-emerald-300'
                          }`}
                        >
                          {disc.presentWithoutAssessmentCount}
                        </span>
                        <span className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                          {disc.syncedAssessmentCount > 0
                            ? `dari ${disc.syncedAssessmentCount} tanggal hadir`
                            : 'Belum ada tanggal sinkron'}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-3.5 py-3 flex flex-col justify-between gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Kepatuhan Saat Hadir
                      </span>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 leading-none">
                          {disc.presentComplianceRate !== null
                            ? `${disc.presentComplianceRate.toFixed(1)}%`
                            : '—'}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {disc.syncedAssessmentCount > 0
                            ? `${disc.presentFollowedCount}/${disc.syncedAssessmentCount} diikuti`
                            : 'Sinkron tanggal otomatis'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Detailed list of Present-but-Did-Not-Take-Assessment (exact same date) */}
                  {disc.presentWithoutAssessmentItems.length > 0 && (
                    <div className="rounded-xl border border-rose-200/80 dark:border-rose-900/70 bg-rose-50/50 dark:bg-rose-950/20 p-3 space-y-2">
                      <p className="text-xs font-bold text-rose-800 dark:text-rose-300">
                        Catatan Hadir di Kelas Namun Tidak Mengikuti Asesmen ({disc.presentWithoutAssessmentItems.length})
                      </p>
                      <div className="divide-y divide-rose-200/60 dark:divide-rose-900/50">
                        {disc.presentWithoutAssessmentItems.map((item) => (
                          <div
                            key={`${item.activityId}-${item.date}`}
                            className="py-1.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {item.title}
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                {' '}
                                · {item.activityTypeLabel}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] shrink-0">
                              <span className="font-mono text-slate-600 dark:text-slate-300">
                                {item.dayName ? `${item.dayName}, ` : ''}
                                {item.dateFormatted}
                                {item.meetingNumber ? ` (P${item.meetingNumber})` : ''}
                              </span>
                              <span className="font-semibold text-rose-700 dark:text-rose-400">
                                {item.reason === 'zero' ? 'Nilai 0' : 'Nilai kosong'}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Per-Activity Type Completion Rates (Tugas Individu, Praktik, Tanya Jawab, Kelompok, dll.) */}
                  {disc.activityTypeRates.length > 0 ? (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                          Rate Keikutsertaan per Jenis Asesmen
                        </p>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {disc.activityTypeRates.length} jenis aktivitas
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 items-start">
                        {disc.activityTypeRates.map((tr) => {
                          const rateColor =
                            tr.completionRate >= 85
                              ? 'text-teal-700 dark:text-teal-400'
                              : tr.completionRate >= 65
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-rose-700 dark:text-rose-400';
                          const fillColor =
                            tr.completionRate >= 85
                              ? 'bg-teal-600 dark:bg-teal-500'
                              : tr.completionRate >= 65
                                ? 'bg-amber-500'
                                : 'bg-rose-600';
                          const hasExpandableDetails =
                            tr.typeKey === 'Lain-lain' &&
                            Array.isArray(tr.subDetails) &&
                            tr.subDetails.length > 0;
                          const isExpanded = hasExpandableDetails && expandedOtherActivityRate;

                          return (
                            <div
                              key={tr.typeKey}
                              className={`rounded-xl border transition-colors ${
                                hasExpandableDetails
                                  ? isExpanded
                                    ? 'border-teal-300 dark:border-teal-800 bg-white dark:bg-slate-900/90'
                                    : 'border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 hover:border-teal-300 dark:hover:border-teal-800'
                                  : 'border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50'
                              }`}
                            >
                              {hasExpandableDetails ? (
                                <button
                                  type="button"
                                  onClick={() => setExpandedOtherActivityRate((prev) => !prev)}
                                  aria-expanded={isExpanded}
                                  className="w-full text-left px-3 py-2.5 space-y-2 cursor-pointer"
                                >
                                  <div className="flex items-center justify-between gap-2 min-w-0">
                                    <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                      <span className="truncate">{tr.label}</span>
                                      <ChevronDown
                                        className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${
                                          isExpanded ? 'rotate-180 text-teal-600 dark:text-teal-400' : ''
                                        }`}
                                      />
                                    </span>
                                    <span
                                      className={`text-xs font-bold font-mono tabular-nums shrink-0 ${rateColor}`}
                                    >
                                      {tr.completionRate.toFixed(0)}%
                                    </span>
                                  </div>
                                  <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                                    <div
                                      className={`h-full rounded-full transition-all ${fillColor}`}
                                      style={{
                                        width: `${Math.min(100, Math.max(0, tr.completionRate))}%`,
                                      }}
                                    />
                                  </div>
                                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span className="font-mono tabular-nums">
                                      {tr.completedCount}/{tr.totalCount} diikuti
                                    </span>
                                    <span className="truncate">
                                      {tr.averageScore !== null
                                        ? `Rata ${formatScoreNumber(tr.averageScore)}`
                                        : 'Belum dinilai'}
                                    </span>
                                  </div>
                                  {tr.presentMissedCount > 0 && (
                                    <p className="text-[10.5px] font-medium text-rose-700 dark:text-rose-400">
                                      {tr.presentMissedCount}x hadir tidak mengikuti
                                    </p>
                                  )}
                                </button>
                              ) : (
                                <div className="px-3 py-2.5 space-y-2">
                                  <div className="flex items-baseline justify-between gap-2 min-w-0">
                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                      {tr.label}
                                    </span>
                                    <span
                                      className={`text-xs font-bold font-mono tabular-nums shrink-0 ${rateColor}`}
                                    >
                                      {tr.completionRate.toFixed(0)}%
                                    </span>
                                  </div>
                                  <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                                    <div
                                      className={`h-full rounded-full transition-all ${fillColor}`}
                                      style={{
                                        width: `${Math.min(100, Math.max(0, tr.completionRate))}%`,
                                      }}
                                    />
                                  </div>
                                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span className="font-mono tabular-nums">
                                      {tr.completedCount}/{tr.totalCount} diikuti
                                    </span>
                                    <span className="truncate">
                                      {tr.averageScore !== null
                                        ? `Rata ${formatScoreNumber(tr.averageScore)}`
                                        : 'Belum dinilai'}
                                    </span>
                                  </div>
                                  {tr.presentMissedCount > 0 && (
                                    <p className="text-[10.5px] font-medium text-rose-700 dark:text-rose-400">
                                      {tr.presentMissedCount}x hadir tidak mengikuti
                                    </p>
                                  )}
                                </div>
                              )}

                              <AnimatePresence initial={false}>
                                {isExpanded && tr.subDetails && (
                                  <motion.div
                                    key="other-activity-subdetails"
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{
                                      height: 'auto',
                                      opacity: 1,
                                      transition: {
                                        height: { duration: 0.2, ease: MOTION_EASE_OUT },
                                        opacity: { duration: 0.16, ease: MOTION_EASE_OUT },
                                      },
                                    }}
                                    exit={{
                                      height: 0,
                                      opacity: 0,
                                      transition: {
                                        height: { duration: 0.16, ease: MOTION_EASE_IN },
                                        opacity: { duration: 0.1, ease: MOTION_EASE_IN },
                                      },
                                    }}
                                    className="overflow-hidden"
                                  >
                                    <div className="px-3 pb-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5">
                                      <p className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                                        Rincian Lain-lain ({tr.subDetails.length})
                                      </p>
                                      {tr.subDetails.map((sub) => (
                                        <div
                                          key={sub.label}
                                          className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 px-2.5 py-1.5 space-y-0.5"
                                        >
                                          <div className="flex items-center justify-between gap-2 text-[11px]">
                                            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                              {sub.label}
                                            </span>
                                            <span className="font-mono tabular-nums font-bold text-teal-700 dark:text-teal-400 shrink-0">
                                              {sub.completionRate.toFixed(0)}%
                                            </span>
                                          </div>
                                          <div className="flex items-center justify-between gap-2 text-[10.5px] text-slate-500 dark:text-slate-400">
                                            <span className="font-mono tabular-nums">
                                              {sub.completedCount}/{sub.totalCount} diikuti
                                            </span>
                                            <span>
                                              {sub.averageScore !== null
                                                ? `Rata ${formatScoreNumber(sub.averageScore)}`
                                                : 'Belum dinilai'}
                                            </span>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Belum ada kolom asesmen yang tercatat pada mata pelajaran ini.
                    </p>
                  )}
                </section>
              );
            })()}

            {/* 3. Evaluasi Perkembangan Nilai per Bab */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100">
                    Evaluasi Perkembangan Nilai per Bab
                  </h3>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>Satu nilai agregat per bab · KKM {kkm}</span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                      ·
                    </span>
                    <span
                      className={`font-semibold ${TREND_LABEL_MAP[activeEval.chapterStats.trend].toneClass}`}
                    >
                      {TREND_LABEL_MAP[activeEval.chapterStats.trend].label}
                    </span>
                  </div>
                </div>

                {/* Interactive Bar / Line Chart Toggle with Seamless Sliding Indicator */}
                {activeEval.chapterPoints.length > 0 && (
                  <AdaptiveTabGroup
                    layoutGroupId={`eval-chart-tabs-${chartTabsGroupId}`}
                    ariaLabel="Mode tampilan grafik nilai per bab"
                    variant="surface"
                    size="sm"
                    value={chartMode}
                    onChange={(next) => setChartMode(next)}
                    className="shrink-0"
                    items={[
                      { id: 'bar', label: 'Batang', icon: BarChart3 },
                      { id: 'line', label: 'Garis', icon: TrendingUp },
                    ]}
                  />
                )}
              </div>

              {activeEval.chapterPoints.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    Belum ada bab pada mata pelajaran ini
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Grafik perkembangan nilai akan tampil otomatis setelah bab dan penilaian harian dicatat pada modul Penilaian.
                  </p>
                </div>
              ) : (
                <>
                  {/* Chart Canvas */}
                  <div className="space-y-3">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={chartMode}
                        initial={SUBTAB_TRANSITION.initial}
                        animate={SUBTAB_TRANSITION.animate}
                        exit={SUBTAB_TRANSITION.exit}
                      >
                        <ChapterProgressionChart
                          points={activeEval.chapterPoints}
                          kkm={kkm}
                          mode={chartMode}
                          focusedChapterId={focusedChapterId}
                          onFocusChapter={setFocusedChapterId}
                        />
                      </motion.div>
                    </AnimatePresence>

                    {/* Focused Chapter Inspection Bar / Legend */}
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        {focusedChapter ? (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-700 dark:text-slate-200">
                            <span className="font-semibold">{focusedChapter.fullLabel}</span>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                              ·
                            </span>
                            <span className="font-mono tabular-nums font-bold">
                              {formatScoreNumber(focusedChapter.score)}
                            </span>
                            {focusedChapter.formatifScore !== null && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-200/80 dark:border-sky-800/70 text-[10px] font-semibold text-sky-700 dark:text-sky-300 font-mono tabular-nums">
                                Formatif {formatScoreNumber(focusedChapter.formatifScore)}
                              </span>
                            )}
                            {focusedChapter.sumatifScore !== null && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-950/60 border border-violet-200/80 dark:border-violet-800/70 text-[10px] font-semibold text-violet-700 dark:text-violet-300 font-mono tabular-nums">
                                Sumatif {formatScoreNumber(focusedChapter.sumatifScore)}
                              </span>
                            )}
                            {focusedChapter.objectives.length > 0 && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-[10px] font-semibold text-teal-700 dark:text-teal-300">
                                {focusedChapter.objectives.length} TP terkait
                              </span>
                            )}
                            {focusedChapter.score !== null && (
                              <>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                                  ·
                                </span>
                                <span
                                  className={
                                    focusedChapter.belowKkm
                                      ? 'text-rose-700 dark:text-rose-400 font-semibold'
                                      : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                  }
                                >
                                  {focusedChapter.belowKkm
                                    ? `Di bawah KKM (${kkm}) — perlu ditingkatkan`
                                    : `Memenuhi KKM (${kkm})`}
                                </span>
                              </>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 dark:bg-emerald-500" />
                              Bab Tertinggi
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-xs bg-teal-600 dark:bg-teal-500" />
                              Tuntas (&ge; {kkm})
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" />
                              Perlu Ditingkatkan (&lt; {kkm})
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-xs border border-dashed border-slate-400 bg-slate-100 dark:bg-slate-800" />
                              Belum Dinilai
                            </span>
                          </div>
                        )}
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                          Ketuk atau arahkan ke bab untuk detail judul &amp; TP
                        </span>
                      </div>

                      {focusedChapter && (
                        <div className="rounded-xl border border-teal-200/80 dark:border-teal-900/70 bg-teal-50/40 dark:bg-teal-950/20 px-3 py-2.5 space-y-2">
                          <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                            {focusedChapter.chapterTpDescription}
                          </p>
                          {focusedChapter.objectives.length > 0 && (
                            <div className="space-y-1 pt-1 border-t border-teal-200/60 dark:border-teal-900/50">
                              {focusedChapter.objectives.map((obj) => (
                                <div
                                  key={`${focusedChapter.chapterId}-tp-${obj.index}`}
                                  className="flex items-start justify-between gap-2 text-[11px]"
                                >
                                  <div className="min-w-0 text-slate-700 dark:text-slate-300 leading-snug">
                                    <span className="font-bold text-teal-800 dark:text-teal-300 mr-1.5">
                                      {obj.label}:
                                    </span>
                                    <span>{obj.text}</span>
                                  </div>
                                  <span
                                    className={`shrink-0 font-mono tabular-nums font-semibold px-1.5 py-0.5 rounded border text-[10px] ${
                                      obj.effectiveScore === null
                                        ? 'border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500'
                                        : obj.belowKkm
                                          ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                                          : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                    }`}
                                  >
                                    {obj.effectiveScore !== null
                                      ? `${formatScoreNumber(obj.effectiveScore)}${
                                          obj.isDirectScore ? '' : ' (Bab)'
                                        }`
                                      : 'Belum dinilai'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Descriptive Statistics Strip (Learning Evaluation Only — Not Report Card Grade) */}
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        Statistik Deskriptif Evaluasi Bab
                      </h4>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Untuk evaluasi perkembangan belajar, bukan nilai akhir rapor
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-3 2xl:grid-cols-5 gap-2.5">
                      <div className="min-w-0 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          Rata-rata Bab Dinilai
                        </p>
                        <p
                          className={`mt-1 ${
                            activeEval.chapterStats.averageScore !== null
                              ? 'text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100'
                              : 'text-xs font-medium italic text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {activeEval.chapterStats.averageScore !== null
                            ? formatScoreNumber(activeEval.chapterStats.averageScore)
                            : 'Belum dinilai'}
                        </p>
                      </div>

                      <div className="min-w-0 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          Nilai Tertinggi
                        </p>
                        <p className="mt-1 text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          {activeEval.chapterStats.highest
                            ? formatScoreNumber(activeEval.chapterStats.highest.score)
                            : '—'}
                        </p>
                        {activeEval.chapterStats.highest && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {activeEval.chapterStats.highest.shortLabel}
                          </p>
                        )}
                      </div>

                      <div className="min-w-0 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          Nilai Terendah
                        </p>
                        <p
                          className={`mt-1 text-base font-bold font-mono tabular-nums ${
                            activeEval.chapterStats.lowest?.belowKkm
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {activeEval.chapterStats.lowest
                            ? formatScoreNumber(activeEval.chapterStats.lowest.score)
                            : '—'}
                        </p>
                        {activeEval.chapterStats.lowest && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {activeEval.chapterStats.lowest.shortLabel}
                          </p>
                        )}
                      </div>

                      <div className="min-w-0 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          Bab Sudah Dinilai
                        </p>
                        <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {activeEval.chapterStats.gradedCount}
                          <span className="text-xs font-normal text-slate-400 dark:text-slate-500">
                            {' '}
                            / {activeEval.chapterStats.totalChapters}
                          </span>
                        </p>
                      </div>

                      <div className="min-w-0 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 col-span-2 sm:col-span-1">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          Bab Belum Dinilai
                        </p>
                        <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {activeEval.chapterStats.ungradedCount}
                          <span className="text-xs font-normal text-slate-400 dark:text-slate-500">
                            {' '}
                            bab
                          </span>
                        </p>
                      </div>
                    </div>

                    {(activeEval.chapterStats.formatifAverage !== null ||
                      activeEval.chapterStats.sumatifAverage !== null) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                        <div className="min-w-0 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/60 px-3 py-2 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-sky-800 dark:text-sky-300">
                            Rata-rata Formatif
                          </span>
                          <span className="text-sm font-bold font-mono tabular-nums text-sky-900 dark:text-sky-200">
                            {activeEval.chapterStats.formatifAverage !== null
                              ? formatScoreNumber(activeEval.chapterStats.formatifAverage)
                              : 'Belum dinilai'}
                          </span>
                        </div>
                        <div className="min-w-0 rounded-xl bg-violet-50/70 dark:bg-violet-950/30 border border-violet-200/70 dark:border-violet-800/60 px-3 py-2 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-violet-800 dark:text-violet-300">
                            Rata-rata Sumatif
                          </span>
                          <span className="text-sm font-bold font-mono tabular-nums text-violet-900 dark:text-violet-200">
                            {activeEval.chapterStats.sumatifAverage !== null
                              ? formatScoreNumber(activeEval.chapterStats.sumatifAverage)
                              : 'Belum dinilai'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Compact Per-Chapter Aggregate Reference List (One Aggregate Per Bab — Zero Individual Tasks) */}
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                    <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-2">
                      {activeEval.chapterPoints.map((pt) => {
                        const isFocused = focusedChapterId === pt.chapterId;
                        const evaluatedTpCount = pt.objectives.filter(
                          (o) => o.effectiveScore !== null,
                        ).length;
                        const masteredTpCount = pt.objectives.filter(
                          (o) => o.effectiveScore !== null && !o.belowKkm,
                        ).length;
                        const weakTpCount = pt.objectives.filter(
                          (o) => o.effectiveScore !== null && o.belowKkm,
                        ).length;
                        const tpMetaText =
                          pt.objectives.length === 0
                            ? ''
                            : evaluatedTpCount === 0
                              ? ` · ${pt.objectives.length} TP`
                              : weakTpCount > 0
                                ? ` · ${weakTpCount} TP perlu penguatan`
                                : ` · ${masteredTpCount}/${pt.objectives.length} TP tuntas`;
                        return (
                          <button
                            key={pt.chapterId}
                            type="button"
                            onClick={() =>
                              setFocusedChapterId(isFocused ? null : pt.chapterId)
                            }
                            className={`text-left px-3 py-2.5 rounded-xl border transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                              isFocused
                                ? 'border-teal-500 bg-teal-50/50 dark:bg-teal-950/30 dark:border-teal-600'
                                : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                                {pt.shortLabel}
                                {pt.title && pt.title !== pt.shortLabel
                                  ? ` · ${pt.title}`
                                  : ''}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                {pt.score === null
                                  ? 'Belum ada nilai bab'
                                  : pt.belowKkm
                                    ? 'Perlu ditingkatkan'
                                    : pt.isHighest
                                      ? 'Pencapaian tertinggi'
                                      : pt.isLowest
                                        ? 'Pencapaian terendah'
                                        : 'Memenuhi KKM'}
                                {tpMetaText && (
                                  <span
                                    className={
                                      weakTpCount > 0
                                        ? 'text-rose-600 dark:text-rose-400 font-medium'
                                        : evaluatedTpCount > 0
                                          ? 'text-teal-700 dark:text-teal-400 font-medium'
                                          : ''
                                    }
                                  >
                                    {tpMetaText}
                                  </span>
                                )}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 text-xs font-mono tabular-nums font-bold ${
                                pt.score === null
                                  ? 'text-slate-400 dark:text-slate-500 font-sans font-medium italic'
                                  : pt.belowKkm
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : pt.isHighest
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {formatScoreNumber(pt.score)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </section>

            {/* 4. Kesimpulan Evaluasi Perkembangan Belajar */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
              <div>
                <h3 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100">
                  Kesimpulan Evaluasi Perkembangan Belajar
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Disusun otomatis berdasarkan data kehadiran aktual, capaian nilai antarbab (lingkup materi), dan ketercapaian Tujuan Pembelajaran (TP).
                </p>
              </div>

              <div className={styles.conclusionGrid}>
                {/* Aspect A: Kehadiran */}
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-2.5">
                  <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                    A. Evaluasi Kehadiran
                  </p>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {activeConclusion.attendanceHeadline}
                  </h4>
                  <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    {activeConclusion.attendanceSummary}
                  </p>
                  {activeConclusion.attendanceDetailPoints.length > 0 && (
                    <ul className="space-y-1.5 pt-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                      {activeConclusion.attendanceDetailPoints.map((point, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {point}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Aspect B: Hasil Pembelajaran */}
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-2.5">
                  <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                    B. Evaluasi Hasil Pembelajaran
                  </p>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {activeConclusion.learningHeadline}
                  </h4>
                  <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    {activeConclusion.learningSummary}
                  </p>
                  {activeConclusion.learningDetailPoints.length > 0 && (
                    <ul className="space-y-1.5 pt-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                      {activeConclusion.learningDetailPoints.map((point, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {point}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Aspect C: Deskripsi Sinkron TP (Tujuan Pembelajaran) & Keterkaitan Bab (Lingkup Materi) */}
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Target className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                    <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                      C. Deskripsi Capaian TP (Tujuan Pembelajaran) &amp; Keterkaitan Bab (Lingkup Materi)
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {activeEval.chapterStats.totalObjectives > 0 && (
                      <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300">
                        {activeEval.chapterStats.masteredObjectives}/{activeEval.chapterStats.evaluatedObjectives} TP tuntas
                        {activeEval.chapterStats.totalObjectives >
                        activeEval.chapterStats.evaluatedObjectives
                          ? ` (${activeEval.chapterStats.totalObjectives} total)`
                          : ''}
                      </span>
                    )}
                    {activeConclusion.hasTpData && (
                      <button
                        type="button"
                        onClick={() => void handleCopyTpDescription()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-400 transition-colors cursor-pointer"
                        title="Salin paragraf deskripsi capaian TP & lingkup materi"
                      >
                        {copiedTpDesc ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            Tersalin
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            Salin Deskripsi
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {activeConclusion.tpNarrativeHeadline}
                  </h4>
                  <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 rounded-xl px-3.5 py-3">
                    {activeConclusion.tpNarrativeSummary}
                  </p>
                  {activeConclusion.tpDetailPoints.length > 0 && (
                    <ul className="space-y-1.5 pt-0.5 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                      {activeConclusion.tpDetailPoints.map((point, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {point}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Per-Bab (Lingkup Materi) <-> TP Synchronization Matrix */}
                {activeConclusion.tpChapterLinks.length > 0 && (
                  <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setShowTpChapterMatrix((prev) => !prev)}
                      className="w-full flex items-center justify-between gap-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-teal-700 dark:hover:text-teal-400 transition-colors cursor-pointer"
                    >
                      <span>
                        Rincian Keterkaitan Bab (Lingkup Materi) &amp; Tujuan Pembelajaran ({activeConclusion.tpChapterLinks.length} bab)
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${
                          showTpChapterMatrix ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {showTpChapterMatrix && (() => {
                      const totalChapterSlides = activeConclusion.tpChapterLinks.length;
                      const safeSlideIdx = Math.min(
                        Math.max(0, tpChapterSlideIndex),
                        Math.max(0, totalChapterSlides - 1),
                      );
                      const chLink = activeConclusion.tpChapterLinks[safeSlideIdx];
                      if (!chLink) return null;

                      const handlePrevChapterSlide = () => {
                        if (safeSlideIdx <= 0) return;
                        setTpChapterSlideDir(-1);
                        setTpChapterSlideIndex(safeSlideIdx - 1);
                      };
                      const handleNextChapterSlide = () => {
                        if (safeSlideIdx >= totalChapterSlides - 1) return;
                        setTpChapterSlideDir(1);
                        setTpChapterSlideIndex(safeSlideIdx + 1);
                      };

                      return (
                        <div className="space-y-2.5">
                          {totalChapterSlides > 1 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-500 dark:text-slate-400">
                                Bab {safeSlideIdx + 1} dari {totalChapterSlides}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={handlePrevChapterSlide}
                                  disabled={safeSlideIdx <= 0}
                                  aria-label="Bab sebelumnya"
                                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                                >
                                  <ChevronLeft className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={handleNextChapterSlide}
                                  disabled={safeSlideIdx >= totalChapterSlides - 1}
                                  aria-label="Bab berikutnya"
                                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                                >
                                  <ChevronRight className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="overflow-hidden">
                            <AnimatePresence mode="wait" initial={false}>
                              <motion.div
                                key={chLink.chapterId}
                                initial={{ opacity: 0, x: tpChapterSlideDir * 24 }}
                                animate={{
                                  opacity: 1,
                                  x: 0,
                                  transition: { duration: 0.18, ease: MOTION_EASE_OUT },
                                }}
                                exit={{
                                  opacity: 0,
                                  x: tpChapterSlideDir * -24,
                                  transition: { duration: 0.14, ease: MOTION_EASE_IN },
                                }}
                                className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                      {chLink.fullLabel}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span
                                      className={`text-xs font-mono tabular-nums font-bold px-2 py-0.5 rounded-md border ${
                                        chLink.chapterScore === null
                                          ? 'border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 font-sans italic font-normal'
                                          : chLink.belowKkm
                                            ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                                            : 'border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                                      }`}
                                    >
                                      {chLink.chapterScore !== null
                                        ? `Nilai Bab ${formatScoreNumber(chLink.chapterScore)}`
                                        : 'Belum dinilai'}
                                    </span>
                                  </div>
                                </div>

                                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                  {chLink.chapterNarrative}
                                </p>

                                {chLink.objectives.length > 0 && (
                                  <div className="space-y-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                                    {chLink.objectives.map((obj) => (
                                      <div
                                        key={`${chLink.chapterId}-link-${obj.index}`}
                                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-[11px] bg-slate-50/80 dark:bg-slate-950/60 rounded-lg px-2.5 py-1.5"
                                      >
                                        <div className="min-w-0 text-slate-700 dark:text-slate-300 leading-snug">
                                          <span className="font-bold text-teal-700 dark:text-teal-400 mr-1.5">
                                            {obj.label}
                                          </span>
                                          <span>{obj.text}</span>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          <span
                                            className={`font-semibold text-[10px] ${
                                              obj.effectiveScore === null
                                                ? 'text-slate-400 dark:text-slate-500 italic'
                                                : obj.belowKkm
                                                  ? 'text-rose-700 dark:text-rose-400'
                                                  : 'text-emerald-700 dark:text-emerald-400'
                                            }`}
                                          >
                                            {obj.statusLabel}
                                          </span>
                                          <span
                                            className={`font-mono tabular-nums font-bold px-1.5 py-0.5 rounded border text-[10px] ${
                                              obj.effectiveScore === null
                                                ? 'border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500'
                                                : obj.belowKkm
                                                  ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                                                  : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                            }`}
                                          >
                                            {obj.effectiveScore !== null
                                              ? `${formatScoreNumber(obj.effectiveScore)}${
                                                  obj.isDirectScore ? '' : ' (Bab)'
                                                }`
                                              : '—'}
                                          </span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </motion.div>
                            </AnimatePresence>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              {/* Integrated Conclusion Banner */}
              <div
                className={`rounded-xl border p-4 space-y-1.5 ${
                  activeConclusion.hasSufficientData
                    ? 'border-teal-200 dark:border-teal-900/70 bg-teal-50/50 dark:bg-teal-950/25'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60'
                }`}
              >
                <p
                  className={`text-xs font-bold ${
                    activeConclusion.hasSufficientData
                      ? 'text-teal-800 dark:text-teal-300'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Ringkasan Kesimpulan — {activeConclusion.overallHeadline}
                </p>
                <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed">
                  {activeConclusion.overallSummary}
                </p>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Fallback In-App Print Preview Modal (when iframe/WebView blocks window.print()) */}
      <AnimatePresence>
        {printPreviewPayload && (
          <ModalOverlay
            onBackdropClick={() => setPrintPreviewPayload(null)}
            panelClassName="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <Printer className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100 leading-tight truncate">
                    Pratinjau Cetak Evaluasi Belajar
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {printPreviewPayload.studentName} · {printPreviewPayload.subjectName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPrintPreviewPayload(null)}
                aria-label="Tutup pratinjau cetak"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              data-popup-scroll="true"
              className="p-4 sm:p-5 max-h-[70vh] overflow-y-auto overscroll-contain academic-scroll bg-slate-50 dark:bg-slate-950 space-y-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-5">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="min-w-0">
                    <h4 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                      Evaluasi Belajar
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {printPreviewPayload.subjectName} · {printPreviewPayload.className}
                      {printPreviewPayload.periodLabel
                        ? ` · ${printPreviewPayload.periodLabel}`
                        : ''}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-teal-700 dark:text-teal-400">
                    SIAKAD Presisi
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3.5">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                      {printPreviewPayload.studentName}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300 mt-0.5 font-mono">
                      NIS {printPreviewPayload.studentNis} · {printPreviewPayload.className}
                    </p>
                  </div>
                  <div className="sm:text-right text-slate-600 dark:text-slate-300 space-y-0.5">
                    {printPreviewPayload.teacherName && (
                      <p>Guru: {printPreviewPayload.teacherName}</p>
                    )}
                    <p>
                      TA {printPreviewPayload.academicYear} · Semester {printPreviewPayload.semester}
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      Ringkasan Kehadiran ({printPreviewPayload.attendance.totalMeetings} Pertemuan)
                    </span>
                    <span className="font-mono font-bold text-teal-700 dark:text-teal-400">
                      {printPreviewPayload.attendance.score !== null
                        ? `${printPreviewPayload.attendance.score.toFixed(1)}% · ${printPreviewPayload.attendance.label}`
                        : 'Belum Ada Data'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {ATTENDANCE_STATUS_VISUALS.map((st) => (
                      <div
                        key={st.code}
                        className={`rounded-lg border px-2.5 py-2 ${st.badgeClass}`}
                      >
                        <p className="text-[11px] font-semibold">
                          {st.label} ({st.code})
                        </p>
                        <p className="text-lg font-bold font-mono tabular-nums mt-0.5">
                          {printPreviewPayload.attendance[st.countKey]}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Kedisiplinan Mengikuti Asesmen in Print Preview */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      Kedisiplinan Mengikuti Asesmen ({printPreviewPayload.assessmentDiscipline.completedAssessments}/{printPreviewPayload.assessmentDiscipline.totalAssessments})
                    </span>
                    <span className="font-mono font-bold text-teal-700 dark:text-teal-400">
                      {printPreviewPayload.assessmentDiscipline.participationRate !== null
                        ? `${printPreviewPayload.assessmentDiscipline.participationRate.toFixed(1)}% · ${printPreviewPayload.assessmentDiscipline.disciplineLabel}`
                        : 'Belum Ada Data'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-2.5 py-2">
                      <p className="text-[11px] text-slate-500">Hadir Tidak Ikut Asesmen</p>
                      <p
                        className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                          printPreviewPayload.assessmentDiscipline.presentWithoutAssessmentCount > 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {printPreviewPayload.assessmentDiscipline.presentWithoutAssessmentCount} kali
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-2.5 py-2">
                      <p className="text-[11px] text-slate-500">Kepatuhan Saat Hadir</p>
                      <p className="text-base font-bold font-mono tabular-nums mt-0.5 text-slate-900 dark:text-slate-100">
                        {printPreviewPayload.assessmentDiscipline.presentComplianceRate !== null
                          ? `${printPreviewPayload.assessmentDiscipline.presentComplianceRate.toFixed(1)}%`
                          : '—'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-2.5 py-2">
                      <p className="text-[11px] text-slate-500">Jenis Aktivitas</p>
                      <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200 mt-1 line-clamp-2">
                        {printPreviewPayload.assessmentDiscipline.activityTypeRates.length > 0
                          ? printPreviewPayload.assessmentDiscipline.activityTypeRates
                              .map((tr) => `${tr.label} ${tr.completionRate.toFixed(0)}%`)
                              .join(' · ')
                          : 'Belum ada asesmen'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Perkembangan Nilai per Bab
                    </p>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {printPreviewPayload.chartMode === 'line'
                        ? 'Grafik Garis'
                        : 'Grafik Batang'}{' '}
                      · KKM {printPreviewPayload.kkm}
                    </span>
                  </div>
                  {printPreviewPayload.chapterPoints.length > 0 && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                      <ChapterProgressionChart
                        points={printPreviewPayload.chapterPoints}
                        kkm={printPreviewPayload.kkm}
                        mode={printPreviewPayload.chartMode}
                        focusedChapterId={null}
                        onFocusChapter={() => {}}
                      />
                    </div>
                  )}
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    {printPreviewPayload.chapterPoints.map((pt) => (
                      <div
                        key={pt.chapterId}
                        className="px-3.5 py-2 space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                            {pt.fullLabel}
                          </span>
                          <span
                            className={`font-mono font-bold shrink-0 ${
                              pt.score === null
                                ? 'text-slate-400 font-sans italic font-normal'
                                : pt.belowKkm
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {formatScoreNumber(pt.score)}
                          </span>
                        </div>
                        {pt.objectives.length > 0 && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                            {pt.chapterTpDescription}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-1.5">
                  <p className="text-[11px] font-bold text-teal-700 dark:text-teal-400">
                    C. Deskripsi Capaian TP &amp; Keterkaitan Bab (Lingkup Materi)
                  </p>
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {printPreviewPayload.conclusion.tpNarrativeHeadline}
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                    {printPreviewPayload.conclusion.tpNarrativeSummary}
                  </p>
                  {printPreviewPayload.conclusion.tpDetailPoints.length > 0 && (
                    <ul className="space-y-1 pt-0.5 text-[11px] text-slate-600 dark:text-slate-400 list-disc pl-4">
                      {printPreviewPayload.conclusion.tpDetailPoints.map((pt, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {pt}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/50 dark:bg-teal-950/30 p-3.5 space-y-1">
                  <p className="text-xs font-bold text-teal-800 dark:text-teal-300">
                    {printPreviewPayload.conclusion.overallHeadline}
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                    {printPreviewPayload.conclusion.overallSummary}
                  </p>
                </div>
              </div>
            </div>

            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPrintPreviewPayload(null)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => exportCombinedRecapPdf(printPreviewPayload)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Unduh PDF</span>
                <span className="hidden sm:inline">Unduh PDF untuk Cetak</span>
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>
    </div>
  );
};
