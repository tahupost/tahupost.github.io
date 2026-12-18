import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Info,
  Layers,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  InternalUsageSnapshot,
  getInternalUsageSnapshot,
  resetInternalUsageSession,
  subscribeInternalUsage,
} from '../lib/firestoreUsageTracker';
import { getCacheStats } from '../lib/firestoreCache';

interface DailyMetricRow {
  date: string;
  reads: number;
  writes: number;
  deletes: number;
}

interface QuotaMetricSummary {
  used: number;
  limit: number;
  remaining: number;
  percent: number;
  level: 'normal' | 'warning' | 'critical';
}

interface FirestoreMetricsApiResponse {
  projectId: string;
  databaseId: string;
  days: number;
  fetchedAt: string;
  cached: boolean;
  quotaReference: {
    reads: number;
    writes: number;
    deletes: number;
    planNote: string;
  };
  consoleUrl: string;
  actualMetrics:
    | {
        available: true;
        metricSource: string;
        scope: 'database' | 'project';
        todayDate: string;
        today: { reads: number; writes: number; deletes: number };
        totals: { reads: number; writes: number; deletes: number };
        dailySeries: DailyMetricRow[];
        quotaUsage: {
          reads: QuotaMetricSummary;
          writes: QuotaMetricSummary;
          deletes: QuotaMetricSummary;
        };
        alerts: {
          level: 'warning' | 'critical';
          metric: 'reads' | 'writes' | 'deletes';
          message: string;
        }[];
      }
    | {
        available: false;
        status: 'not_configured' | 'permission_denied' | 'api_disabled' | 'error';
        title: string;
        reason: string;
        setupSteps: string[];
      };
}

interface Props {
  firebaseUser: User | null;
}

function formatNum(val: number): string {
  return Math.max(0, Math.round(val)).toLocaleString('id-ID');
}

function formatShortDate(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate;
  try {
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      timeZone: 'UTC',
    }).format(dt);
  } catch {
    return isoDate;
  }
}

function formatTimestampLocal(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatDurationMinutes(startedAt: number): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
  if (diffSec < 60) return `${diffSec} dtk`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} mnt`;
  const hrs = Math.floor(mins / 60);
  return `${hrs} jam ${mins % 60} mnt`;
}

export const AdminFirestoreMonitorPanel: React.FC<Props> = ({ firebaseUser }) => {
  const [days, setDays] = useState<7 | 14 | 30>(14);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState('');
  const [metrics, setMetrics] = useState<FirestoreMetricsApiResponse | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [visibleSeries, setVisibleSeries] = useState({
    reads: true,
    writes: true,
    deletes: true,
  });

  // Live in-memory internal session activity (0 Firestore reads/writes)
  const [internalUsage, setInternalUsage] = useState<InternalUsageSnapshot>(() =>
    getInternalUsageSnapshot(),
  );
  const [cacheStats, setCacheStats] = useState(() => getCacheStats());

  useEffect(() => {
    const unsub = subscribeInternalUsage(() => {
      setInternalUsage(getInternalUsageSnapshot());
      setCacheStats(getCacheStats());
    });
    return unsub;
  }, []);

  const fetchMetrics = useCallback(
    async (targetDays: 7 | 14 | 30, forceRefresh = false) => {
      if (!firebaseUser) return;
      setLoading(true);
      setApiError('');
      try {
        const idToken = await firebaseUser.getIdToken();
        const url = `/api/admin/firestore-metrics?days=${targetDays}${forceRefresh ? '&refresh=1' : ''}`;
        const res = await fetch(url, {
          headers: {
            Authorization: `Bearer ${idToken}`,
            Accept: 'application/json',
          },
        });
        const data = (await res.json().catch(() => null)) as
          | FirestoreMetricsApiResponse
          | { error?: string }
          | null;

        if (!res.ok) {
          const msg =
            (data && 'error' in data && data.error) ||
            `Gagal memuat metrik server (HTTP ${res.status}).`;
          setApiError(msg);
          return;
        }
        if (data && 'actualMetrics' in data) {
          setMetrics(data);
        } else {
          setApiError('Format respons server pemantauan tidak valid.');
        }
      } catch {
        setApiError(
          'Tidak dapat terhubung ke endpoint server pemantauan (/api/admin/firestore-metrics).',
        );
      } finally {
        setLoading(false);
      }
    },
    [firebaseUser],
  );

  useEffect(() => {
    void fetchMetrics(days, false);
  }, [days, fetchMetrics]);

  // Compute SVG chart geometry when actual daily series is available
  const chartModel = useMemo(() => {
    if (!metrics?.actualMetrics.available) return null;
    const series = metrics.actualMetrics.dailySeries;
    if (series.length === 0) return null;

    const width = 760;
    const height = 250;
    const padL = 56;
    const padR = 18;
    const padT = 18;
    const padB = 34;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    let maxVal = 10;
    series.forEach((row) => {
      if (visibleSeries.reads) maxVal = Math.max(maxVal, row.reads);
      if (visibleSeries.writes) maxVal = Math.max(maxVal, row.writes);
      if (visibleSeries.deletes) maxVal = Math.max(maxVal, row.deletes);
    });
    // Round maxVal up cleanly
    const niceStep = Math.pow(10, Math.floor(Math.log10(maxVal)));
    const yMax = Math.ceil(maxVal / niceStep) * niceStep || 10;

    const getX = (idx: number) =>
      series.length === 1 ? padL + plotW / 2 : padL + (idx / (series.length - 1)) * plotW;
    const getY = (val: number) => padT + plotH - (val / yMax) * plotH;

    const buildPath = (key: 'reads' | 'writes' | 'deletes') =>
      series
        .map((row, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(idx).toFixed(1)} ${getY(row[key]).toFixed(1)}`)
        .join(' ');

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      val: Math.round(yMax * ratio),
      y: getY(yMax * ratio),
    }));

    const xLabelStep = series.length <= 7 ? 1 : series.length <= 14 ? 2 : 5;

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      yMax,
      yTicks,
      xLabelStep,
      series,
      getX,
      getY,
      readsPath: buildPath('reads'),
      writesPath: buildPath('writes'),
      deletesPath: buildPath('deletes'),
    };
  }, [metrics, visibleSeries]);

  const internalEfficiency = useMemo(() => {
    const totalReadsAndHits = internalUsage.totals.reads + internalUsage.totals.cacheHits;
    const cacheHitRate =
      totalReadsAndHits > 0
        ? Number(((internalUsage.totals.cacheHits / totalReadsAndHits) * 100).toFixed(1))
        : 0;
    const maxFeatureOps = internalUsage.byFeature.reduce(
      (max, f) => Math.max(max, f.reads + f.writes + f.deletes),
      1,
    );
    return { cacheHitRate, maxFeatureOps };
  }, [internalUsage]);

  const actual = metrics?.actualMetrics;
  const hoveredRow =
    chartModel && hoveredIdx !== null && chartModel.series[hoveredIdx]
      ? chartModel.series[hoveredIdx]
      : null;

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0 mt-0.5">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-bold font-display text-slate-900 dark:text-slate-100">
                  Pemantauan Penggunaan Cloud Firestore
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                  <ShieldCheck className="w-3 h-3" />
                  Khusus Admin Terverifikasi
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Memisahkan metrik aktual kuota dari Google Cloud Monitoring (melalui server) dengan estimasi aktivitas sesi browser lokal. Halaman ini tidak menulis atau membaca koleksi Firestore untuk mencatat metriknya sendiri.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Rentang hari metrik"
              className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              {([7, 14, 30] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    days === d
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {d} Hari
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void fetchMetrics(days, true)}
              disabled={loading}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Perbarui
            </button>

            {metrics?.consoleUrl && (
              <a
                href={metrics.consoleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors"
              >
                <span>Firebase Console</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>

        {metrics && (
          <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                Proyek: <strong className="font-mono text-slate-700 dark:text-slate-200">{metrics.projectId}</strong>
              </span>
              <span>
                Database: <strong className="font-mono text-slate-700 dark:text-slate-200">{metrics.databaseId}</strong>
              </span>
            </div>
            <span>
              Diperbarui: <strong className="font-mono text-slate-700 dark:text-slate-200">{formatTimestampLocal(metrics.fetchedAt)}</strong>
              {metrics.cached ? ' (cache server 5 mnt)' : ''}
            </span>
          </div>
        )}
      </div>

      {/* SECTION 1: ACTUAL GOOGLE CLOUD MONITORING METRICS */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              1. Metrik Aktual Cloud Firestore (Google Cloud Monitoring)
            </h2>
          </div>
          {actual?.available && (
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Sumber: {actual.metricSource} · Cakupan: {actual.scope === 'database' ? 'Database Ini' : 'Seluruh Proyek'}
            </span>
          )}
        </div>

        {apiError && (
          <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-800 dark:text-rose-200 space-y-1">
              <p className="font-bold">Gagal Mengambil Metrik dari Server</p>
              <p>{apiError}</p>
            </div>
          </div>
        )}

        {loading && !metrics && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-36 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
              />
            ))}
          </div>
        )}

        {/* ACTUAL METRICS AVAILABLE */}
        {actual?.available && (
          <>
            {/* Quota Alerts */}
            {actual.alerts.length > 0 ? (
              <div className="space-y-2">
                {actual.alerts.map((al, idx) => (
                  <div
                    key={`${al.metric}-${idx}`}
                    className={`p-3.5 rounded-2xl border flex items-start gap-3 text-xs ${
                      al.level === 'critical'
                        ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                        : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="font-medium">{al.message}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  Konsumsi kuota harian READ, WRITE, dan DELETE hari ini ({actual.todayDate} UTC) berada dalam batas aman (&lt; 70% kuota gratis harian).
                </span>
              </div>
            )}

            {/* 3 KPI Cards: READ, WRITE, DELETE */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(
                [
                  {
                    key: 'reads' as const,
                    label: 'READ Aktual',
                    today: actual.today.reads,
                    periodTotal: actual.totals.reads,
                    quota: actual.quotaUsage.reads,
                    accentText: 'text-teal-700 dark:text-teal-400',
                    barColor: 'bg-teal-600 dark:bg-teal-500',
                  },
                  {
                    key: 'writes' as const,
                    label: 'WRITE Aktual',
                    today: actual.today.writes,
                    periodTotal: actual.totals.writes,
                    quota: actual.quotaUsage.writes,
                    accentText: 'text-indigo-700 dark:text-indigo-400',
                    barColor: 'bg-indigo-600 dark:bg-indigo-500',
                  },
                  {
                    key: 'deletes' as const,
                    label: 'DELETE Aktual',
                    today: actual.today.deletes,
                    periodTotal: actual.totals.deletes,
                    quota: actual.quotaUsage.deletes,
                    accentText: 'text-rose-700 dark:text-rose-400',
                    barColor: 'bg-rose-600 dark:bg-rose-500',
                  },
                ]
              ).map((card) => {
                const barStyle =
                  card.quota.level === 'critical'
                    ? 'bg-rose-600 dark:bg-rose-500'
                    : card.quota.level === 'warning'
                      ? 'bg-amber-500'
                      : card.barColor;

                return (
                  <div
                    key={card.key}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {card.label} · Hari Ini
                      </span>
                      <span
                        className={`text-xs font-mono font-bold tabular-nums ${
                          card.quota.level === 'critical'
                            ? 'text-rose-600 dark:text-rose-400'
                            : card.quota.level === 'warning'
                              ? 'text-amber-600 dark:text-amber-400'
                              : card.accentText
                        }`}
                      >
                        {card.quota.percent}%
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatNum(card.today)}
                      </p>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        / {formatNum(card.quota.limit)}
                      </span>
                    </div>

                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barStyle}`}
                        style={{ width: `${Math.min(100, card.quota.percent)}%` }}
                      />
                    </div>

                    <div className="pt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">
                      <span>
                        Est. sisa hari ini:{' '}
                        <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                          {formatNum(card.quota.remaining)}
                        </strong>
                      </span>
                      <span>
                        Total {days} hr:{' '}
                        <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                          {formatNum(card.periodTotal)}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Trend Chart */}
            {chartModel && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        Grafik Tren Penggunaan Harian ({days} Hari Terakhir · UTC)
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Arahkan kursor pada titik grafik untuk melihat rincian harian aktual.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {(
                      [
                        ['reads', 'READ', 'bg-teal-600'],
                        ['writes', 'WRITE', 'bg-indigo-600'],
                        ['deletes', 'DELETE', 'bg-rose-600'],
                      ] as const
                    ).map(([k, lbl, dot]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() =>
                          setVisibleSeries((prev) => ({ ...prev, [k]: !prev[k] }))
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer transition-opacity ${
                          visibleSeries[k]
                            ? 'border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800'
                            : 'border-slate-200/50 dark:border-slate-800 text-slate-400 opacity-50'
                        }`}
                      >
                        <span className={`w-2.5 h-2.5 rounded-full ${dot}`} />
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Hover Readout Bar */}
                <div className="min-h-[28px] flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-xs">
                  {hoveredRow ? (
                    <>
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {formatShortDate(hoveredRow.date)} ({hoveredRow.date})
                      </span>
                      <span className="font-mono tabular-nums text-teal-700 dark:text-teal-400">
                        READ: <strong>{formatNum(hoveredRow.reads)}</strong>
                      </span>
                      <span className="font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                        WRITE: <strong>{formatNum(hoveredRow.writes)}</strong>
                      </span>
                      <span className="font-mono tabular-nums text-rose-700 dark:text-rose-400">
                        DELETE: <strong>{formatNum(hoveredRow.deletes)}</strong>
                      </span>
                    </>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">
                      Total {days} hari: READ {formatNum(actual.totals.reads)} · WRITE{' '}
                      {formatNum(actual.totals.writes)} · DELETE {formatNum(actual.totals.deletes)}
                    </span>
                  )}
                </div>

                <div className="w-full overflow-x-auto">
                  <svg
                    viewBox={`0 0 ${chartModel.width} ${chartModel.height}`}
                    className="w-full min-w-[540px] h-auto select-none"
                    onMouseLeave={() => setHoveredIdx(null)}
                    role="img"
                    aria-label="Grafik tren penggunaan Firestore harian"
                  >
                    {/* Gridlines & Y labels */}
                    {chartModel.yTicks.map((tick, idx) => (
                      <g key={idx}>
                        <line
                          x1={chartModel.padL}
                          x2={chartModel.width - chartModel.padR}
                          y1={tick.y}
                          y2={tick.y}
                          stroke="currentColor"
                          className="text-slate-200 dark:text-slate-800"
                          strokeDasharray={idx === 0 ? undefined : '3 3'}
                        />
                        <text
                          x={chartModel.padL - 8}
                          y={tick.y + 4}
                          textAnchor="end"
                          className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                        >
                          {tick.val >= 1000 ? `${(tick.val / 1000).toFixed(tick.val % 1000 === 0 ? 0 : 1)}k` : tick.val}
                        </text>
                      </g>
                    ))}

                    {/* Hover Guide Line */}
                    {hoveredIdx !== null && chartModel.series[hoveredIdx] && (
                      <line
                        x1={chartModel.getX(hoveredIdx)}
                        x2={chartModel.getX(hoveredIdx)}
                        y1={chartModel.padT}
                        y2={chartModel.height - chartModel.padB}
                        stroke="currentColor"
                        className="text-slate-300 dark:text-slate-600"
                        strokeWidth="1.5"
                      />
                    )}

                    {/* Lines */}
                    {visibleSeries.reads && (
                      <path
                        d={chartModel.readsPath}
                        fill="none"
                        stroke="#0d9488"
                        strokeWidth="2.4"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    )}
                    {visibleSeries.writes && (
                      <path
                        d={chartModel.writesPath}
                        fill="none"
                        stroke="#4f46e5"
                        strokeWidth="2.2"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    )}
                    {visibleSeries.deletes && (
                      <path
                        d={chartModel.deletesPath}
                        fill="none"
                        stroke="#e11d48"
                        strokeWidth="2"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    )}

                    {/* Data Points & Invisible Hover Columns */}
                    {chartModel.series.map((row, idx) => {
                      const cx = chartModel.getX(idx);
                      const showLabel =
                        idx % chartModel.xLabelStep === 0 || idx === chartModel.series.length - 1;
                      const isHovered = hoveredIdx === idx;
                      const sliceW = chartModel.plotW / Math.max(1, chartModel.series.length);

                      return (
                        <g key={row.date}>
                          {visibleSeries.reads && (
                            <circle
                              cx={cx}
                              cy={chartModel.getY(row.reads)}
                              r={isHovered ? 4.5 : 2.8}
                              fill="#0d9488"
                            />
                          )}
                          {visibleSeries.writes && (
                            <circle
                              cx={cx}
                              cy={chartModel.getY(row.writes)}
                              r={isHovered ? 4.5 : 2.8}
                              fill="#4f46e5"
                            />
                          )}
                          {visibleSeries.deletes && (
                            <circle
                              cx={cx}
                              cy={chartModel.getY(row.deletes)}
                              r={isHovered ? 4.5 : 2.6}
                              fill="#e11d48"
                            />
                          )}
                          {showLabel && (
                            <text
                              x={cx}
                              y={chartModel.height - 10}
                              textAnchor="middle"
                              className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                            >
                              {formatShortDate(row.date)}
                            </text>
                          )}
                          <rect
                            x={cx - sliceW / 2}
                            y={chartModel.padT}
                            width={sliceW}
                            height={chartModel.plotH}
                            fill="transparent"
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredIdx(idx)}
                          />
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            )}

            {/* Daily History Table */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Riwayat Penggunaan Harian Aktual
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {metrics?.quotaReference.planNote}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Tanggal (UTC)</th>
                      <th className="py-2.5 px-4 font-semibold text-right">READ</th>
                      <th className="py-2.5 px-4 font-semibold text-right">% Kuota READ</th>
                      <th className="py-2.5 px-4 font-semibold text-right">WRITE</th>
                      <th className="py-2.5 px-4 font-semibold text-right">% Kuota WRITE</th>
                      <th className="py-2.5 px-4 font-semibold text-right">DELETE</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Total Operasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {[...actual.dailySeries].reverse().map((row) => {
                      const readPct = ((row.reads / (metrics?.quotaReference.reads || 50000)) * 100).toFixed(1);
                      const writePct = ((row.writes / (metrics?.quotaReference.writes || 20000)) * 100).toFixed(1);
                      const total = row.reads + row.writes + row.deletes;
                      return (
                        <tr key={row.date} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-2.5 px-4 font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                            {row.date}
                            {row.date === actual.todayDate && (
                              <span className="ml-2 text-[10px] font-sans font-semibold text-teal-700 dark:text-teal-400">
                                Hari ini
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400 font-semibold">
                            {formatNum(row.reads)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {readPct}%
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-indigo-700 dark:text-indigo-400 font-semibold">
                            {formatNum(row.writes)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {writePct}%
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-rose-700 dark:text-rose-400 font-semibold">
                            {formatNum(row.deletes)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                            {formatNum(total)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* HONEST UNAVAILABLE STATE (NEVER FABRICATES NUMBERS) */}
        {actual && !actual.available && (
          <div className="bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-amber-800/80 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                      {actual.title}
                    </h3>
                    <span className="text-[11px] font-mono font-semibold text-amber-700 dark:text-amber-300">
                      Status: Belum Tersedia
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {actual.reason}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Sesuai kebijakan akurasi, sistem <strong>tidak menampilkan angka simulasi atau perkiraan palsu</strong> sebagai pengganti metrik aktual Cloud Monitoring.
                  </p>
                </div>
              </div>

              {metrics?.consoleUrl && (
                <a
                  href={metrics.consoleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 text-xs font-semibold shrink-0"
                >
                  <span>Lihat Kuota Aktual di Firebase Console</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            {/* Required Server Setup Checklist */}
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Konfigurasi Server yang Dibutuhkan untuk Mengaktifkan Metrik Aktual:
              </p>
              <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {actual.setupSteps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>

            {/* Static Daily Free Tier Reference (clearly labeled as reference, not usage) */}
            {metrics && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Referensi Kuota Gratis READ / Hari
                  </p>
                  <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {formatNum(metrics.quotaReference.reads)}
                  </p>
                </div>
                <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Referensi Kuota Gratis WRITE / Hari
                  </p>
                  <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {formatNum(metrics.quotaReference.writes)}
                  </p>
                </div>
                <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Referensi Kuota Gratis DELETE / Hari
                  </p>
                  <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {formatNum(metrics.quotaReference.deletes)}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* SECTION 2: INTERNAL CLIENT SESSION DIAGNOSTICS (0 FIRESTORE QUOTA) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              2. Aktivitas Internal Aplikasi (Estimasi Sesi Browser Lokal)
            </h2>
          </div>

          <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              Durasi sesi: <strong className="font-mono">{formatDurationMinutes(internalUsage.sessionStartedAt)}</strong>
            </span>
            <span>
              Entri cache aktif: <strong className="font-mono">{cacheStats.entries}</strong>
            </span>
            <button
              type="button"
              onClick={() => resetInternalUsageSession()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Sesi
            </button>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/70 flex items-start gap-2.5 text-xs text-sky-900 dark:text-sky-200">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
          <span>
            <strong>Catatan Akurasi:</strong> Angka di bawah ini hanya mencatat permintaan SDK Firestore dari sesi browser Anda saat ini di memori lokal (<strong>0 kuota Firestore terpakai</strong> untuk pencatatan). Data ini berguna untuk mengidentifikasi modul mana yang paling aktif dan mengukur efektivitas cache, <strong>bukan</strong> total konsumsi tagihan proyek dari seluruh guru/perangkat.
          </span>
        </div>

        {/* Session KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">READ Sesi Ini</p>
            <p className="text-xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400 mt-1">
              {formatNum(internalUsage.totals.reads)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">WRITE Sesi Ini</p>
            <p className="text-xl font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-400 mt-1">
              {formatNum(internalUsage.totals.writes)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">DELETE Sesi Ini</p>
            <p className="text-xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400 mt-1">
              {formatNum(internalUsage.totals.deletes)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">READ Dihemat (Cache)</p>
            <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
              {formatNum(internalUsage.totals.cacheHits)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Duplikat Dicegah</p>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {formatNum(internalUsage.totals.dedupedRequests)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Efisiensi Cache</p>
            <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
              {internalEfficiency.cacheHitRate}%
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5 font-mono">
              {formatNum(internalUsage.totals.skippedNoOpWrites)} no-op write dilewati
            </p>
          </div>
        </div>

        {/* Top Request-Generating Features & Operations */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Feature Breakdown */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <Layers className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                Fitur Paling Banyak Menghasilkan Request (Sesi Ini)
              </h3>
            </div>
            {internalUsage.byFeature.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada operasi Firestore tercatat pada sesi ini.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3.5 font-semibold">Fitur / Modul</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">READ</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">WRITE</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">DEL</th>
                      <th className="py-2.5 px-3.5 font-semibold text-right">Cache Hit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {internalUsage.byFeature.map((row) => {
                      const netTotal = row.reads + row.writes + row.deletes;
                      const barPct = Math.round((netTotal / internalEfficiency.maxFeatureOps) * 100);
                      return (
                        <tr key={row.feature} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-2.5 px-3.5">
                            <div className="font-semibold text-slate-800 dark:text-slate-200">
                              {row.feature}
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 mt-1 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-teal-600/80 dark:bg-teal-500/80"
                                style={{ width: `${Math.min(100, barPct)}%` }}
                              />
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400 font-semibold">
                            {formatNum(row.reads)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                            {formatNum(row.writes)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-rose-700 dark:text-rose-400">
                            {formatNum(row.deletes)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatNum(row.cacheHits)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Top Operations */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <Activity className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                Operasi Query / Tulis Teratas (Sesi Ini)
              </h3>
            </div>
            {internalUsage.byOperation.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada operasi tercatat pada sesi ini.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3.5 font-semibold">Operasi</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">R</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">W</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">D</th>
                      <th className="py-2.5 px-3.5 font-semibold text-right">Cache</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {internalUsage.byOperation.slice(0, 10).map((op) => (
                      <tr key={op.operation} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2 px-3.5">
                          <div className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                            {op.operation}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {op.feature} · {op.calls}x dipanggil
                          </div>
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400">
                          {formatNum(op.reads)}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                          {formatNum(op.writes)}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums text-rose-700 dark:text-rose-400">
                          {formatNum(op.deletes)}
                        </td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatNum(op.cacheHits)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
