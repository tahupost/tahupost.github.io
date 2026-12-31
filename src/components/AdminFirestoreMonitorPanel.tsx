import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Cloud,
  Database,
  FileArchive,
  FileText,
  HardDrive,
  Info,
  Layers,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { User } from 'firebase/auth';
import { SUBTAB_TRANSITION } from './MotionPrimitives';
import { AdaptiveTabGroup } from './AdaptiveTabGroup';
import { InlineLoadingIndicator } from './SkeletonPrimitives';
import { ACADEMIC_TABLE_TOKENS, AcademicTableViewport } from './AcademicTable';
import {
  CompressionSummarySnapshot,
  DailyTelemetryBucket,
  FeatureUsageBreakdown,
  InternalUsageSnapshot,
  OperationUsageBreakdown,
  flushPendingTelemetryNow,
  getInternalUsageSnapshot,
  getTodayDateKeyWib,
  mergeServerDailyHistory,
  resetLocalCumulativeTelemetry,
  subscribeInternalUsage,
} from '../lib/firestoreUsageTracker';
import { buildApiUrl } from '../lib/apiBase';
import { getCacheStats } from '../lib/firestoreCache';
import { formatBytesId } from '../lib/fileCompression';

interface CloudinaryFreeTierSpec {
  planName: string;
  monthlyCreditsLimit: number;
  bytesPerStorageCredit: number;
  bytesPerBandwidthCredit: number;
  transformationsPerCredit: number;
}

interface CloudinaryMonthlyBucket {
  month: string;
  uploadedBytes: number;
  originalBytes: number;
  bandwidthBytes: number;
  transformations: number;
  uploads: number;
  downloads: number;
}

interface LiveCloudinaryUsageSnapshot {
  synced: boolean;
  syncedAt: string;
  plan: string;
  lastUpdated: string;
  creditsLimit: number;
  creditsUsage: number;
  creditsUsedPercent: number;
  accountStorageBytes: number;
  accountStorageCredits: number;
  accountBandwidthBytes: number;
  accountBandwidthCredits: number;
  accountTransformations: number;
  accountTransformCredits: number;
  accountResourcesCount: number;
  accountObjectsCount: number;
  accountRequestsCount: number;
  siakadTotalFiles: number;
  siakadTotalBytes: number;
  siakadImageCount: number;
  siakadImageBytes: number;
  siakadDocumentCount: number;
  siakadDocumentBytes: number;
  inventoryTruncated: boolean;
}

interface ServerCloudinarySection {
  configured: boolean;
  cloudName: string;
  freeTierSpec: CloudinaryFreeTierSpec;
  currentMonthKey: string;
  currentMonth: CloudinaryMonthlyBucket;
  liveUsage?: LiveCloudinaryUsageSnapshot | null;
  metrics: {
    activeStorageBytes: number;
    totalUploadedBytes: number;
    totalUploadedOriginalBytes: number;
    totalUploadedFiles: number;
    totalDeletedFiles: number;
    totalDeletedBytes: number;
    totalBandwidthBytes: number;
    totalTransformations: number;
    totalDownloads: number;
  };
}

interface ServerUsageMetricsResponse {
  version: number;
  storagePath: string;
  projectId: string;
  databaseId: string;
  startedAt: string;
  updatedAt: string;
  sessionsRecorded: number;
  firestore: {
    totals: {
      reads: number;
      writes: number;
      deletes: number;
      cacheHits: number;
      dedupedRequests: number;
      skippedNoOpWrites: number;
      totalNetworkOps: number;
    };
    byFeature: FeatureUsageBreakdown[];
    byOperation: OperationUsageBreakdown[];
    dailySeries: DailyTelemetryBucket[];
  };
  compression: CompressionSummarySnapshot;
  cloudinary?: ServerCloudinarySection;
}

const DEFAULT_CLOUDINARY_SPEC: CloudinaryFreeTierSpec = {
  planName: 'Cloudinary Free Plan',
  monthlyCreditsLimit: 25,
  bytesPerStorageCredit: 1024 * 1024 * 1024,
  bytesPerBandwidthCredit: 1024 * 1024 * 1024,
  transformationsPerCredit: 1000,
};

function formatCredit(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '0,0000';
  if (val < 0.01) return val.toFixed(4).replace('.', ',');
  if (val < 1) return val.toFixed(3).replace('.', ',');
  return val.toFixed(2).replace('.', ',');
}

interface Props {
  firebaseUser: User | null;
}

function formatNum(val: number): string {
  return Math.max(0, Math.round(val)).toLocaleString('id-ID');
}

function formatTimestampLocal(isoOrMs: string | number): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(isoOrMs));
  } catch {
    return String(isoOrMs);
  }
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

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function computeNiceYMax(maxVal: number): number {
  if (!Number.isFinite(maxVal) || maxVal <= 8) return 8;
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxVal)));
  const normalized = maxVal / magnitude;
  const steps = [1.2, 1.6, 2, 2.4, 3.2, 4, 5, 6, 8, 10];
  const chosen = steps.find((s) => normalized <= s) ?? 10;
  return Math.max(8, Math.ceil(chosen * magnitude));
}

function buildContinuousDailySeries(
  rawSeries: DailyTelemetryBucket[],
  todayKey: string,
): { series: DailyTelemetryBucket[]; activeDaysCount: number } {
  const byDate = new Map<string, DailyTelemetryBucket>();
  for (const row of rawSeries) {
    if (!row || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue;
    if (row.date > todayKey) continue;
    byDate.set(row.date, row);
  }

  const minWindowStart = shiftDateKey(todayKey, -6); // Minimum 7-day rolling timeline ending today
  const maxWindowStart = shiftDateKey(todayKey, -29); // Maximum 30-day rolling timeline ending today

  const recordedDates = Array.from(byDate.keys()).sort();
  let windowStart = minWindowStart;
  if (recordedDates.length > 0) {
    const earliest = recordedDates[0];
    if (earliest < minWindowStart) {
      windowStart = earliest < maxWindowStart ? maxWindowStart : earliest;
    }
  }

  const series: DailyTelemetryBucket[] = [];
  let cursor = windowStart;
  let guard = 0;
  while (cursor <= todayKey && guard < 31) {
    const existing = byDate.get(cursor);
    series.push(
      existing || {
        date: cursor,
        reads: 0,
        writes: 0,
        deletes: 0,
        cacheHits: 0,
        filesCompressed: 0,
        bytesSaved: 0,
      },
    );
    cursor = shiftDateKey(cursor, 1);
    guard += 1;
  }

  const activeDaysCount = series.filter(
    (d) =>
      d.reads > 0 ||
      d.writes > 0 ||
      d.deletes > 0 ||
      d.cacheHits > 0 ||
      d.filesCompressed > 0,
  ).length;

  return { series, activeDaysCount };
}

export const AdminFirestoreMonitorPanel: React.FC<Props> = ({ firebaseUser }) => {
  const [sectionView, setSectionView] = useState<'all' | 'database' | 'storage'>(() => {
    try {
      const saved = window.sessionStorage.getItem('siakad_monitor_subtab');
      if (saved === 'all' || saved === 'database' || saved === 'storage') return saved;
    } catch {
      // ignore
    }
    return 'all';
  });
  useEffect(() => {
    try {
      window.sessionStorage.setItem('siakad_monitor_subtab', sectionView);
    } catch {
      // ignore
    }
  }, [sectionView]);
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [apiError, setApiError] = useState('');
  const [serverMetrics, setServerMetrics] = useState<ServerUsageMetricsResponse | null>(null);
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [showCloudinaryGuide, setShowCloudinaryGuide] = useState(false);
  const [todayDateKey, setTodayDateKey] = useState<string>(() => getTodayDateKeyWib());

  // Live local cumulative snapshot (0 Firestore quota)
  const [localSnapshot, setLocalSnapshot] = useState<InternalUsageSnapshot>(() =>
    getInternalUsageSnapshot(),
  );
  const [cacheStats, setCacheStats] = useState(() => getCacheStats());

  useEffect(() => {
    const unsub = subscribeInternalUsage(() => {
      setLocalSnapshot(getInternalUsageSnapshot());
      setCacheStats(getCacheStats());
    });
    return unsub;
  }, []);

  // Automatically advance chart X-axis when WIB calendar date rolls over
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextKey = getTodayDateKeyWib();
      setTodayDateKey((prev) => (prev === nextKey ? prev : nextKey));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Preserve server multi-day history into browser localStorage (protects against ephemeral server restarts)
  useEffect(() => {
    if (serverMetrics?.firestore?.dailySeries && serverMetrics.firestore.dailySeries.length > 0) {
      mergeServerDailyHistory(serverMetrics.firestore.dailySeries);
    }
  }, [serverMetrics]);

  const fetchServerMetrics = useCallback(
    async (flushFirst = true, forceCloudinaryRefresh = false) => {
      if (!firebaseUser) return;
      setLoading(true);
      setApiError('');
      try {
        if (flushFirst) {
          await flushPendingTelemetryNow(false);
        }
        const idToken = await firebaseUser.getIdToken();
        const endpoint = forceCloudinaryRefresh
          ? '/api/admin/usage-metrics?refresh=1'
          : '/api/admin/usage-metrics';
        const res = await fetch(buildApiUrl(endpoint), {
          headers: {
            Authorization: `Bearer ${idToken}`,
            Accept: 'application/json',
          },
        });
        const data = (await res.json().catch(() => null)) as
          | ServerUsageMetricsResponse
          | { error?: string }
          | null;

        if (!res.ok) {
          const msg =
            (data && 'error' in data && data.error) ||
            `Gagal memuat file metrik server (HTTP ${res.status}).`;
          setApiError(msg);
          return;
        }
        if (data && 'firestore' in data && 'compression' in data) {
          setServerMetrics(data);
        } else {
          setApiError('Format data metrik akumulatif tidak valid.');
        }
      } catch {
        setApiError(
          'Tidak dapat terhubung ke server metrik (/api/admin/usage-metrics). Menampilkan data akumulatif lokal browser.',
        );
      } finally {
        setLoading(false);
      }
    },
    [firebaseUser],
  );

  useEffect(() => {
    void fetchServerMetrics(true, false);
  }, [fetchServerMetrics]);

  const handleResetAll = async (scope: 'all' | 'firestore' | 'compression') => {
    if (!firebaseUser) return;
    setResetting(true);
    setApiError('');
    try {
      const idToken = await firebaseUser.getIdToken();
      const res = await fetch(buildApiUrl('/api/admin/usage-metrics/reset'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
          Accept: 'application/json',
        },
        body: JSON.stringify({ scope }),
      });
      const data = (await res.json().catch(() => null)) as
        | ServerUsageMetricsResponse
        | { error?: string }
        | null;

      resetLocalCumulativeTelemetry(scope);
      if (res.ok && data && 'firestore' in data) {
        setServerMetrics(data);
      } else if (!res.ok && data && 'error' in data && data.error) {
        setApiError(data.error);
      }
      setConfirmResetOpen(false);
    } catch {
      resetLocalCumulativeTelemetry(scope);
      setConfirmResetOpen(false);
    } finally {
      setResetting(false);
    }
  };

  // Merge server-persisted daily history with local cumulative daily buckets (live updates + restart resilience)
  const mergedDailySeries = useMemo(() => {
    const map = new Map<string, DailyTelemetryBucket>();
    const ingest = (rows?: DailyTelemetryBucket[]) => {
      if (!Array.isArray(rows)) return;
      for (const row of rows) {
        if (!row || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue;
        const prev = map.get(row.date);
        if (!prev) {
          map.set(row.date, { ...row });
        } else {
          map.set(row.date, {
            date: row.date,
            reads: Math.max(prev.reads, row.reads),
            writes: Math.max(prev.writes, row.writes),
            deletes: Math.max(prev.deletes, row.deletes),
            cacheHits: Math.max(prev.cacheHits, row.cacheHits),
            filesCompressed: Math.max(prev.filesCompressed, row.filesCompressed),
            bytesSaved: Math.max(prev.bytesSaved, row.bytesSaved),
          });
        }
      }
    };
    ingest(serverMetrics?.firestore?.dailySeries);
    ingest(localSnapshot.dailySeries);
    return Array.from(map.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-30);
  }, [serverMetrics?.firestore?.dailySeries, localSnapshot.dailySeries]);

  // Prefer server-persisted JSON file (accumulated across all browsers/restarts), fallback to local cumulative snapshot
  const activeFirestore = serverMetrics
    ? {
        ...serverMetrics.firestore,
        dailySeries: mergedDailySeries,
      }
    : {
        totals: localSnapshot.totals,
        byFeature: localSnapshot.byFeature,
        byOperation: localSnapshot.byOperation,
        dailySeries: mergedDailySeries,
      };
  const activeCompression = serverMetrics ? serverMetrics.compression : localSnapshot.compression;
  const startedAt = serverMetrics?.startedAt || localSnapshot.startedAt;
  const updatedAt = serverMetrics?.updatedAt || localSnapshot.updatedAt;

  const dbEfficiency = useMemo(() => {
    const totalReadsAndHits = activeFirestore.totals.reads + activeFirestore.totals.cacheHits;
    const cacheHitRate =
      totalReadsAndHits > 0
        ? Number(((activeFirestore.totals.cacheHits / totalReadsAndHits) * 100).toFixed(1))
        : 0;
    const maxFeatureOps = activeFirestore.byFeature.reduce(
      (max, f) => Math.max(max, f.reads + f.writes + f.deletes),
      1,
    );
    const totalFeatureNetworkOps = activeFirestore.byFeature.reduce(
      (sum, f) => sum + f.reads + f.writes + f.deletes,
      0,
    );
    return { cacheHitRate, maxFeatureOps, totalFeatureNetworkOps };
  }, [activeFirestore]);

  const storageEfficiency = useMemo(() => {
    const totalSavedPct =
      activeCompression.totalOriginalBytes > 0
        ? Number(
            (
              (activeCompression.totalSavedBytes / activeCompression.totalOriginalBytes) *
              100
            ).toFixed(1),
          )
        : 0;
    const imageSavedPct =
      activeCompression.imageOriginalBytes > 0
        ? Number(
            (
              (activeCompression.imageSavedBytes / activeCompression.imageOriginalBytes) *
              100
            ).toFixed(1),
          )
        : 0;
    const docSavedPct =
      activeCompression.documentOriginalBytes > 0
        ? Number(
            (
              (activeCompression.documentSavedBytes / activeCompression.documentOriginalBytes) *
              100
            ).toFixed(1),
          )
        : 0;
    const avgCompressedImageBytes =
      activeCompression.imageFiles > 0
        ? Math.round(activeCompression.imageCompressedBytes / activeCompression.imageFiles)
        : 0;
    const avgOriginalImageBytes =
      activeCompression.imageFiles > 0
        ? Math.round(activeCompression.imageOriginalBytes / activeCompression.imageFiles)
        : 0;
    return {
      totalSavedPct,
      imageSavedPct,
      docSavedPct,
      avgCompressedImageBytes,
      avgOriginalImageBytes,
    };
  }, [activeCompression]);

  const cloudinaryStats = useMemo(() => {
    const cloud = serverMetrics?.cloudinary;
    const live = cloud?.liveUsage?.synced ? cloud.liveUsage : null;
    const spec = cloud?.freeTierSpec || DEFAULT_CLOUDINARY_SPEC;
    const gbStorage = spec.bytesPerStorageCredit || 1024 * 1024 * 1024;
    const gbBandwidth = spec.bytesPerBandwidthCredit || 1024 * 1024 * 1024;
    const txPerCredit = spec.transformationsPerCredit || 1000;
    const monthlyLimit = live?.creditsLimit || spec.monthlyCreditsLimit || 25;

    const localActiveStorageBytes = cloud?.metrics?.activeStorageBytes ?? 0;
    const activeStorageBytes = live
      ? Math.max(live.accountStorageBytes, live.siakadTotalBytes)
      : localActiveStorageBytes;

    const localMonthBandwidthBytes = cloud?.currentMonth?.bandwidthBytes ?? 0;
    const monthBandwidthBytes = live
      ? Math.max(live.accountBandwidthBytes, localMonthBandwidthBytes)
      : localMonthBandwidthBytes;

    const localMonthTransformations = cloud?.currentMonth?.transformations ?? 0;
    const monthTransformations = live
      ? Math.max(live.accountTransformations, localMonthTransformations)
      : localMonthTransformations;

    const monthUploads = cloud?.currentMonth?.uploads ?? 0;
    const monthDownloads = live
      ? Math.max(live.accountRequestsCount, cloud?.currentMonth?.downloads ?? 0)
      : cloud?.currentMonth?.downloads ?? 0;

    const storageCredits = live
      ? Math.max(live.accountStorageCredits, activeStorageBytes / gbStorage)
      : activeStorageBytes / gbStorage;
    const bandwidthCredits = live
      ? Math.max(live.accountBandwidthCredits, monthBandwidthBytes / gbBandwidth)
      : monthBandwidthBytes / gbBandwidth;
    const transformCredits = live
      ? Math.max(live.accountTransformCredits, monthTransformations / txPerCredit)
      : monthTransformations / txPerCredit;

    const calculatedCredits = storageCredits + bandwidthCredits + transformCredits;
    const totalUsedCredits = live
      ? Math.max(live.creditsUsage, calculatedCredits)
      : calculatedCredits;
    const remainingCredits = Math.max(0, monthlyLimit - totalUsedCredits);
    const usedPercent = Math.min(100, Number(((totalUsedCredits / monthlyLimit) * 100).toFixed(2)));

    // Benchmark compression savings against Cloudinary 1 Credit = 1 GB storage rule
    const uncompressedStorageCredits = activeCompression.totalOriginalBytes / gbStorage;
    const compressedStorageCredits = activeCompression.totalCompressedBytes / gbStorage;
    const savedStorageCredits = Math.max(0, activeCompression.totalSavedBytes / gbStorage);

    const estPhotosPerCredit =
      storageEfficiency.avgCompressedImageBytes > 0
        ? Math.floor(gbStorage / storageEfficiency.avgCompressedImageBytes)
        : Math.floor(gbStorage / (250 * 1024));

    const warningLevel: 'safe' | 'warning' | 'critical' =
      usedPercent >= 90 ? 'critical' : usedPercent >= 70 ? 'warning' : 'safe';

    return {
      configured: Boolean(cloud?.configured),
      cloudName: cloud?.cloudName || '',
      liveSynced: Boolean(live),
      liveSyncedAt: live?.syncedAt || '',
      livePlan: live?.plan || 'Free',
      siakadTotalFiles: live?.siakadTotalFiles ?? 0,
      siakadTotalBytes: live?.siakadTotalBytes ?? 0,
      siakadImageCount: live?.siakadImageCount ?? 0,
      siakadDocumentCount: live?.siakadDocumentCount ?? 0,
      accountObjectsCount: live
        ? Math.max(live.accountObjectsCount, live.accountResourcesCount, live.siakadTotalFiles)
        : 0,
      currentMonthKey: cloud?.currentMonthKey || new Date().toISOString().slice(0, 7),
      monthlyLimit,
      activeStorageBytes,
      totalUploadedFiles: cloud?.metrics?.totalUploadedFiles ?? 0,
      totalDeletedFiles: cloud?.metrics?.totalDeletedFiles ?? 0,
      monthBandwidthBytes,
      monthTransformations,
      monthUploads,
      monthDownloads,
      storageCredits,
      bandwidthCredits,
      transformCredits,
      totalUsedCredits,
      remainingCredits,
      usedPercent,
      uncompressedStorageCredits,
      compressedStorageCredits,
      savedStorageCredits,
      estPhotosPerCredit,
      warningLevel,
    };
  }, [serverMetrics, activeCompression, storageEfficiency.avgCompressedImageBytes]);

  // SVG chart model for continuous daily database requests (min 7 days, grows daily up to 30 days)
  const dailyChart = useMemo(() => {
    const { series, activeDaysCount } = buildContinuousDailySeries(
      activeFirestore.dailySeries,
      todayDateKey,
    );
    if (series.length < 2) return null;

    const width = 716;
    const height = 236;
    const padL = 12;
    const padR = 20;
    const padT = 18;
    const padB = 34;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    let maxVal = 0;
    series.forEach((row) => {
      maxVal = Math.max(maxVal, row.reads, row.writes, row.deletes, row.cacheHits);
    });
    const yMax = computeNiceYMax(maxVal);

    const getX = (idx: number) => padL + (idx / (series.length - 1)) * plotW;
    const getY = (val: number) => padT + plotH - (Math.min(yMax, Math.max(0, val)) / yMax) * plotH;

    const buildPath = (key: 'reads' | 'writes' | 'deletes' | 'cacheHits') =>
      series
        .map(
          (row, idx) =>
            `${idx === 0 ? 'M' : 'L'} ${getX(idx).toFixed(1)} ${getY(row[key]).toFixed(1)}`,
        )
        .join(' ');

    const baselineY = (padT + plotH).toFixed(1);
    const readsPath = buildPath('reads');
    const readsAreaPath = `${readsPath} L ${getX(series.length - 1).toFixed(1)} ${baselineY} L ${getX(0).toFixed(1)} ${baselineY} Z`;

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      val: Math.round(yMax * ratio),
      y: getY(yMax * ratio),
    }));
    const xLabelStep =
      series.length <= 8 ? 1 : series.length <= 15 ? 2 : series.length <= 22 ? 3 : 5;
    const colStep = plotW / (series.length - 1);

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      colStep,
      yTicks,
      xLabelStep,
      series,
      activeDaysCount,
      todayKey: todayDateKey,
      getX,
      getY,
      readsPath,
      readsAreaPath,
      writesPath: buildPath('writes'),
      cachePath: buildPath('cacheHits'),
    };
  }, [activeFirestore.dailySeries, todayDateKey]);

  const activeDaySummary = useMemo(() => {
    if (!dailyChart || dailyChart.series.length === 0) return null;
    if (hoveredDayIdx !== null && dailyChart.series[hoveredDayIdx]) {
      return {
        bucket: dailyChart.series[hoveredDayIdx],
        isToday: dailyChart.series[hoveredDayIdx].date === dailyChart.todayKey,
        isHovered: true,
      };
    }
    const latest = dailyChart.series[dailyChart.series.length - 1];
    return {
      bucket: latest,
      isToday: latest.date === dailyChart.todayKey,
      isHovered: false,
    };
  }, [dailyChart, hoveredDayIdx]);

  return (
    <div className="space-y-6">
      {/* Unified Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0 mt-0.5">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-bold font-display text-slate-900 dark:text-slate-100">
                  Monitor Database &amp; Efisiensi Storage
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                  <ShieldCheck className="w-3 h-3" />
                  Khusus Admin
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Menghimpun estimasi penggunaan Firestore per modul dan efisiensi kompresi file dokumentasi secara akumulatif lintas sesi browser tanpa batas waktu sesi.
              </p>
            </div>
          </div>

          <div className="w-full lg:w-auto flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
            <AdaptiveTabGroup
              layoutGroupId="admin-monitor-view-tabs"
              ariaLabel="Filter tampilan dasbor"
              variant="surface"
              value={sectionView}
              onChange={(next) => setSectionView(next)}
              items={[
                { id: 'all', label: 'Semua', icon: Layers, tone: 'slate' },
                { id: 'database', label: 'Database', icon: Database, tone: 'blue' },
                { id: 'storage', label: 'Kompresi Storage', icon: HardDrive, tone: 'emerald' },
              ]}
            />

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => void fetchServerMetrics(true, true)}
                disabled={loading}
                className="flex-1 sm:flex-none h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
                Sinkronkan
              </button>

              <button
                type="button"
                onClick={() => setConfirmResetOpen((v) => !v)}
                className="flex-1 sm:flex-none h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:border-rose-300 dark:hover:border-rose-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                Reset
              </button>
            </div>
          </div>
        </div>

        {/* Inline Safe Reset Confirmation */}
        {confirmResetOpen && (
          <div className="mt-4 p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="text-rose-900 dark:text-rose-200">
              <p className="font-bold">Reset data akumulatif di {serverMetrics?.storagePath || 'file JSON'}?</p>
              <p className="text-[11px] opacity-90 mt-0.5">
                Pilih bagian yang ingin direset ke nol. Tindakan ini tidak memengaruhi data kelas, nilai, atau file di Firebase.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleResetAll('firestore')}
                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold hover:bg-rose-100 dark:hover:bg-rose-950/60 cursor-pointer"
              >
                Reset Database
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleResetAll('compression')}
                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold hover:bg-rose-100 dark:hover:bg-rose-950/60 cursor-pointer"
              >
                Reset Kompresi
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleResetAll('all')}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
              >
                {resetting ? 'Mereset...' : 'Reset Semua'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="min-h-[34px] px-2.5 py-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 font-semibold cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        )}

        {/* Metadata Strip */}
        <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              Penyimpanan permanen:{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {serverMetrics?.storagePath || 'localStorage (offline)'}
              </strong>
            </span>
            <span>
              Akumulatif sejak:{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {formatTimestampLocal(startedAt)}
              </strong>
            </span>
            {serverMetrics && (
              <span>
                Total sesi tercatat:{' '}
                <strong className="font-mono text-slate-700 dark:text-slate-200">
                  {formatNum(serverMetrics.sessionsRecorded)}
                </strong>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {loading && <InlineLoadingIndicator label="Menyinkronkan metrik..." />}
            <span>
              Entri cache aktif:{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {cacheStats.entries}
              </strong>
            </span>
            <span>
              Diperbarui:{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {formatTimestampLocal(updatedAt)}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {apiError && (
        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>{apiError}</span>
        </div>
      )}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={sectionView}
          initial={SUBTAB_TRANSITION.initial}
          animate={SUBTAB_TRANSITION.animate}
          exit={SUBTAB_TRANSITION.exit}
          className="space-y-6"
        >
          {/* ==================== SECTION A: STORAGE COMPRESSION EFFICIENCY ==================== */}
          {(sectionView === 'all' || sectionView === 'storage') && (
            <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Efisiensi Kompresi File &amp; Penyimpanan Privat Cloudinary
              </h2>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Foto maks. 5 MB → ratusan KB · Dokumen maks. 2 MB (GZIP lossless + dekompresi otomatis)
            </span>
          </div>

          {/* 4 Storage Efficiency KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Total Storage Dihemat
                </span>
                <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatBytesId(activeCompression.totalSavedBytes)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Efisiensi rata-rata{' '}
                <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                  {storageEfficiency.totalSavedPct}%
                </strong>{' '}
                lebih ringan
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Ukuran Asli → Tersimpan
                </span>
                <FileArchive className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              </div>
              <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatBytesId(activeCompression.totalCompressedBytes)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Dari total asli{' '}
                <strong className="font-mono text-slate-700 dark:text-slate-200">
                  {formatBytesId(activeCompression.totalOriginalBytes)}
                </strong>
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Total File Terkompresi
                </span>
                <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatNum(activeCompression.totalFiles)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                <strong className="font-mono text-teal-700 dark:text-teal-400">
                  {formatNum(activeCompression.imageFiles)}
                </strong>{' '}
                foto ·{' '}
                <strong className="font-mono text-indigo-600 dark:text-indigo-400">
                  {formatNum(activeCompression.documentFiles)}
                </strong>{' '}
                dokumen
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Rata-rata Ukuran Foto Akhir
                </span>
                <Camera className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                {activeCompression.imageFiles > 0
                  ? formatBytesId(storageEfficiency.avgCompressedImageBytes)
                  : '—'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {activeCompression.imageFiles > 0
                  ? `Rata-rata sebelum kompres: ${formatBytesId(storageEfficiency.avgOriginalImageBytes)}`
                  : 'Belum ada foto diunggah'}
              </p>
            </div>
          </div>

          {/* Photo vs Document Breakdown Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Camera className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                    Foto Dokumentasi (Maks. 5 MB → Ratusan KB)
                  </h3>
                </div>
                <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  Hemat {storageEfficiency.imageSavedPct}%
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                <div
                  className="h-full bg-teal-600 dark:bg-teal-500 transition-all duration-300"
                  style={{
                    width: `${
                      activeCompression.imageOriginalBytes > 0
                        ? Math.max(
                            3,
                            Math.round(
                              (activeCompression.imageCompressedBytes /
                                activeCompression.imageOriginalBytes) *
                                100,
                            ),
                          )
                        : 0
                    }%`,
                  }}
                />
                <div
                  className="h-full bg-emerald-400/50 dark:bg-emerald-500/30 transition-all duration-300"
                  style={{ width: `${storageEfficiency.imageSavedPct}%` }}
                />
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Ukuran Asli</p>
                  <p className="font-mono font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                    {formatBytesId(activeCompression.imageOriginalBytes)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Setelah Kompres</p>
                  <p className="font-mono font-bold text-teal-700 dark:text-teal-400 mt-0.5">
                    {formatBytesId(activeCompression.imageCompressedBytes)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Storage Dihemat</p>
                  <p className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatBytesId(activeCompression.imageSavedBytes)}
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                    File Dokumen (Maks. 2 MB · GZIP Lossless)
                  </h3>
                </div>
                <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                  Hemat {storageEfficiency.docSavedPct}%
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                <div
                  className="h-full bg-indigo-600 dark:bg-indigo-500 transition-all duration-300"
                  style={{
                    width: `${
                      activeCompression.documentOriginalBytes > 0
                        ? Math.max(
                            3,
                            Math.round(
                              (activeCompression.documentCompressedBytes /
                                activeCompression.documentOriginalBytes) *
                                100,
                            ),
                          )
                        : 0
                    }%`,
                  }}
                />
                <div
                  className="h-full bg-emerald-400/50 dark:bg-emerald-500/30 transition-all duration-300"
                  style={{ width: `${storageEfficiency.docSavedPct}%` }}
                />
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Ukuran Asli</p>
                  <p className="font-mono font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                    {formatBytesId(activeCompression.documentOriginalBytes)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Tersimpan</p>
                  <p className="font-mono font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
                    {formatBytesId(activeCompression.documentCompressedBytes)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Storage Dihemat</p>
                  <p className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatBytesId(activeCompression.documentSavedBytes)}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Cloudinary Free-Tier 25-Credit Benchmark Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Cloud className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Patokan Kuota Object Storage Cloudinary (Paket Gratis · {cloudinaryStats.monthlyLimit} Kredit / Bulan)
                  </h3>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Standar paket gratis: <strong className="font-mono text-slate-700 dark:text-slate-200">1 Kredit</strong> = 1 GB Storage · 1 GB Bandwidth · 1.000 Transformasi · Aset disimpan privat (mode <span className="font-mono">authenticated</span>)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {cloudinaryStats.configured ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      <Lock className="w-3 h-3" />
                      Cloudinary Privat Aktif ({cloudinaryStats.cloudName})
                    </span>
                    {cloudinaryStats.liveSynced && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                        <CheckCircle2 className="w-3 h-3" />
                        Sinkron Langsung Console
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                      <AlertTriangle className="w-3 h-3" />
                      Belum Dikonfigurasi (Fallback Firestore)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCloudinaryGuide((prev) => !prev)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {showCloudinaryGuide ? 'Tutup Panduan' : 'Cara Aktivasi'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {!cloudinaryStats.configured && showCloudinaryGuide && (
              <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-950 dark:text-amber-200 space-y-2">
                <p className="font-bold">Langkah Aktivasi Penyimpanan Privat Cloudinary:</p>
                <ol className="list-decimal list-inside space-y-1 text-[11.5px] leading-relaxed">
                  <li>Buat akun gratis di <strong className="font-mono">cloudinary.com</strong> (25 Kredit/bulan gratis tanpa kartu kredit).</li>
                  <li>Buka <strong>Dashboard</strong> Cloudinary lalu salin <strong>Cloud Name</strong>, <strong>API Key</strong>, dan <strong>API Secret</strong>.</li>
                  <li>Tambahkan 3 variabel rahasia di server (<strong className="font-mono">Settings → Secrets</strong> atau file <strong className="font-mono">.env</strong>): <span className="font-mono">CLOUDINARY_CLOUD_NAME</span>, <span className="font-mono">CLOUDINARY_API_KEY</span>, dan <span className="font-mono">CLOUDINARY_API_SECRET</span>.</li>
                  <li>Muat ulang server. Semua unggahan foto &amp; dokumen baru otomatis masuk ke Cloudinary secara privat (tidak bisa dibuka lewat URL langsung dari luar aplikasi).</li>
                </ol>
              </div>
            )}

            {/* Monthly Credit Meter */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  {cloudinaryStats.liveSynced
                    ? `Pemakaian Kredit Aktual Cloudinary (${cloudinaryStats.livePlan} · ${cloudinaryStats.currentMonthKey})`
                    : `Estimasi Pemakaian Kredit Bulan ${cloudinaryStats.currentMonthKey}`}
                </span>
                <div className="flex items-center gap-3 font-mono tabular-nums">
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {formatCredit(cloudinaryStats.totalUsedCredits)} / {cloudinaryStats.monthlyLimit} Kredit ({cloudinaryStats.usedPercent}%)
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    Sisa: {formatCredit(cloudinaryStats.remainingCredits)} Kredit
                  </span>
                </div>
              </div>
              <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    cloudinaryStats.warningLevel === 'critical'
                      ? 'bg-rose-600'
                      : cloudinaryStats.warningLevel === 'warning'
                        ? 'bg-amber-500'
                        : 'bg-sky-600 dark:bg-sky-500'
                  }`}
                  style={{
                    width: `${
                      cloudinaryStats.totalUsedCredits > 0
                        ? Math.max(1.5, cloudinaryStats.usedPercent)
                        : 0
                    }%`,
                  }}
                />
              </div>
              {cloudinaryStats.warningLevel !== 'safe' && (
                <div
                  className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                    cloudinaryStats.warningLevel === 'critical'
                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                      : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {cloudinaryStats.warningLevel === 'critical'
                      ? 'Peringatan Kritis: Pemakaian kredit bulanan Cloudinary sudah mendekati/melewati batas 25 Kredit gratis.'
                      : 'Peringatan: Pemakaian kredit bulanan Cloudinary telah melewati 70% dari kuota 25 Kredit gratis.'}
                  </span>
                </div>
              )}
            </div>

            {/* 3 Spec Pillars: Storage, Bandwidth, Transformations */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Storage Aktif (1 Kredit = 1 GB)
                  </span>
                  <span className="font-mono font-bold text-sky-700 dark:text-sky-400">
                    {formatCredit(cloudinaryStats.storageCredits)} Kr
                  </span>
                </div>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatBytesId(cloudinaryStats.activeStorageBytes)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {cloudinaryStats.liveSynced
                    ? `${formatNum(cloudinaryStats.siakadTotalFiles)} aset SIAKAD aktif (${formatNum(cloudinaryStats.siakadImageCount)} foto · ${formatNum(cloudinaryStats.siakadDocumentCount)} dokumen)${
                        cloudinaryStats.accountObjectsCount > cloudinaryStats.siakadTotalFiles
                          ? ` · Total akun: ${formatNum(cloudinaryStats.accountObjectsCount)} aset`
                          : ''
                      }`
                    : `${formatNum(cloudinaryStats.totalUploadedFiles)} unggah · ${formatNum(cloudinaryStats.totalDeletedFiles)} hapus`}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Bandwidth Bulan Ini (1 Kredit = 1 GB)
                  </span>
                  <span className="font-mono font-bold text-indigo-700 dark:text-indigo-400">
                    {formatCredit(cloudinaryStats.bandwidthCredits)} Kr
                  </span>
                </div>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatBytesId(cloudinaryStats.monthBandwidthBytes)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {formatNum(cloudinaryStats.monthDownloads)} akses/permintaan aset bulan ini
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Transformasi (1 Kredit = 1.000)
                  </span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {formatCredit(cloudinaryStats.transformCredits)} Kr
                  </span>
                </div>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatNum(cloudinaryStats.monthTransformations)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Hemat transformasi: kompresi berjalan di browser sebelum unggah
                </p>
              </div>
            </div>

            {/* Credit Savings Impact Banner */}
            <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <p className="text-[11px] text-emerald-900/80 dark:text-emerald-300/80">
                  Tanpa Kompresi vs Dengan Kompresi
                </p>
                <p className="font-mono font-bold text-emerald-950 dark:text-emerald-100 mt-0.5">
                  {formatCredit(cloudinaryStats.uncompressedStorageCredits)} → {formatCredit(cloudinaryStats.compressedStorageCredits)} Kredit
                </p>
              </div>
              <div>
                <p className="text-[11px] text-emerald-900/80 dark:text-emerald-300/80">
                  Total Kredit Storage Dihemat
                </p>
                <p className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {formatCredit(cloudinaryStats.savedStorageCredits)} Kredit ({formatBytesId(activeCompression.totalSavedBytes)})
                </p>
              </div>
              <div>
                <p className="text-[11px] text-emerald-900/80 dark:text-emerald-300/80">
                  Kapasitas Est. per 1 Kredit (1 GB)
                </p>
                <p className="font-mono font-bold text-emerald-950 dark:text-emerald-100 mt-0.5">
                  ±{formatNum(cloudinaryStats.estPhotosPerCredit)} foto terkompresi
                </p>
              </div>
            </div>
          </div>

          {/* Recent Compressed Uploads Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Riwayat Kompresi File Dokumentasi
              </h3>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {activeCompression.recentUploads.length} file terbaru
              </span>
            </div>
            {activeCompression.recentUploads.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1">
                <p className="font-semibold text-slate-700 dark:text-slate-300">
                  Belum ada file foto atau dokumen yang diunggah.
                </p>
                <p>
                  Saat guru mengunggah foto (maks. 5 MB) atau file dokumen (maks. 2 MB) pada aktivitas pembelajaran di tab Penilaian, statistik kompresi dan kapasitas storage yang dihemat akan tercatat otomatis di sini.
                </p>
              </div>
            ) : (
              <AcademicTableViewport height="compact">
                <table className={`${ACADEMIC_TABLE_TOKENS.table} min-w-[720px] text-xs`}>
                  <thead className={ACADEMIC_TABLE_TOKENS.thead}>
                    <tr className={ACADEMIC_TABLE_TOKENS.theadRow}>
                      <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 whitespace-nowrap`}>Waktu</th>
                      <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 whitespace-nowrap`}>Nama File</th>
                      <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 whitespace-nowrap`}>Jenis</th>
                      <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 whitespace-nowrap`}>Penyimpanan</th>
                      <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 text-right whitespace-nowrap`}>Asli</th>
                      <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 text-right whitespace-nowrap`}>Hasil</th>
                      <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 text-right whitespace-nowrap`}>Dihemat</th>
                      <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-4 whitespace-nowrap`}>Metode</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeCompression.recentUploads.slice(0, 20).map((item) => (
                      <tr
                        key={item.id}
                        className={ACADEMIC_TABLE_TOKENS.row}
                      >
                        <td className="py-2.5 px-4 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap border-b border-slate-100/90 dark:border-slate-800/70">
                          {formatTimestampLocal(item.timestamp)}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 max-w-[220px] truncate border-b border-slate-100/90 dark:border-slate-800/70">
                          {item.fileName}
                          {item.dimensions && (
                            <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                              ({item.dimensions})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap border-b border-slate-100/90 dark:border-slate-800/70">
                          <span
                            className={`text-[11px] font-semibold ${
                              item.fileKind === 'image'
                                ? 'text-teal-700 dark:text-teal-400'
                                : 'text-blue-700 dark:text-blue-400'
                            }`}
                          >
                            {item.fileKind === 'image' ? 'Foto' : 'Dokumen'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap border-b border-slate-100/90 dark:border-slate-800/70">
                          {item.storageProvider === 'cloudinary' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 dark:text-sky-400">
                              <Lock className="w-3 h-3 shrink-0" />
                              Cloudinary Privat
                            </span>
                          ) : item.storageProvider === 'firestore' ? (
                            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                              Firestore
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap border-b border-slate-100/90 dark:border-slate-800/70">
                          {formatBytesId(item.originalBytes)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400 whitespace-nowrap border-b border-slate-100/90 dark:border-slate-800/70">
                          {formatBytesId(item.compressedBytes)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap border-b border-slate-100/90 dark:border-slate-800/70">
                          {formatBytesId(item.savedBytes)} ({item.savedPercent}%)
                        </td>
                        <td className="py-2.5 px-4 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap border-b border-slate-100/90 dark:border-slate-800/70">
                          {item.method}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </AcademicTableViewport>
            )}
          </div>
        </section>
      )}

      {/* ==================== SECTION B: CUMULATIVE DATABASE REQUEST ACTIVITY ==================== */}
      {(sectionView === 'all' || sectionView === 'database') && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Estimasi Aktivitas Database Akumulatif &amp; Beban per Modul
              </h2>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Pencatatan ini berjalan di luar Firestore (0 kuota READ/WRITE/DELETE)
            </span>
          </div>

          <div className="p-3.5 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/70 flex items-start gap-2.5 text-xs text-sky-900 dark:text-sky-200">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
            <span>
              Angka di bawah ini adalah akumulasi permanen operasi SDK aplikasi lintas sesi browser yang disimpan otomatis ke{' '}
              <strong className="font-mono">data/app-usage-metrics.json</strong>. Berguna untuk memantau modul mana yang paling aktif mengakses database serta efektivitas lapisan cache aplikasi.
            </span>
          </div>

          {/* 4 Cumulative Database KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-1.5">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Total READ Akumulatif
              </span>
              <p className="text-2xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                {formatNum(activeFirestore.totals.reads)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Dokumen dibaca dari jaringan
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-1.5">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Total WRITE Akumulatif
              </span>
              <p className="text-2xl font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                {formatNum(activeFirestore.totals.writes)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Penulisan sia-sia dilewati:{' '}
                <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                  {formatNum(activeFirestore.totals.skippedNoOpWrites)}
                </strong>
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-1.5">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Total DELETE Akumulatif
              </span>
              <p className="text-2xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
                {formatNum(activeFirestore.totals.deletes)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Request duplikat dicegah:{' '}
                <strong className="font-mono text-slate-700 dark:text-slate-200">
                  {formatNum(activeFirestore.totals.dedupedRequests)}
                </strong>
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Rasio Efisiensi Cache
                </span>
                <Zap className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {dbEfficiency.cacheHitRate}%
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Est. READ dihemat:{' '}
                <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                  {formatNum(activeFirestore.totals.cacheHits)}
                </strong>
              </p>
            </div>
          </div>

          {/* Cumulative Daily Trend Chart */}
          {dailyChart && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Tren Harian Aktivitas Akumulatif (Maks. 30 Hari Terakhir)
                  </h3>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    ({dailyChart.series.length} hari &bull; {dailyChart.activeDaysCount} aktif)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
                  <span className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-400">
                    <span className="w-2.5 h-2.5 rounded-full bg-teal-600" />
                    READ
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                    <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />
                    WRITE
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    Cache Dihemat
                  </span>
                </div>
              </div>

              {activeDaySummary && (
                <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono">
                  <strong className="text-slate-800 dark:text-slate-100">
                    {formatShortDate(activeDaySummary.bucket.date)}
                    {activeDaySummary.isToday ? ' (Hari Ini)' : ''}
                  </strong>
                  <span className="text-teal-700 dark:text-teal-400">
                    READ: {formatNum(activeDaySummary.bucket.reads)}
                  </span>
                  <span className="text-indigo-600 dark:text-indigo-400">
                    WRITE: {formatNum(activeDaySummary.bucket.writes)}
                  </span>
                  <span className="text-rose-600 dark:text-rose-400">
                    DELETE: {formatNum(activeDaySummary.bucket.deletes)}
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    Cache Hit: {formatNum(activeDaySummary.bucket.cacheHits)}
                  </span>
                  {activeDaySummary.bucket.bytesSaved > 0 && (
                    <span className="text-slate-600 dark:text-slate-300">
                      Storage Hemat: {formatBytesId(activeDaySummary.bucket.bytesSaved)}
                    </span>
                  )}
                </div>
              )}

              <div className="relative flex items-stretch w-full">
                {/* Sticky/Pinned Vertical Y-Axis Rail (stays fixed on left during horizontal scroll) */}
                <div
                  aria-hidden="true"
                  className="relative shrink-0 w-12 sm:w-[52px] bg-white dark:bg-slate-900 select-none z-10"
                >
                  {dailyChart.yTicks.map((t, i) => (
                    <span
                      key={i}
                      style={{ top: `${(t.y / dailyChart.height) * 100}%` }}
                      className="absolute right-2 -translate-y-1/2 text-[10px] leading-none font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap"
                    >
                      {t.val >= 1000 ? `${(t.val / 1000).toFixed(1)}k` : t.val}
                    </span>
                  ))}
                </div>

                {/* Scrollable Chart Plot Area */}
                <div className="flex-1 min-w-0 overflow-x-auto academic-scroll">
                  <svg
                    viewBox={`0 0 ${dailyChart.width} ${dailyChart.height}`}
                    className="block w-full min-w-[500px] h-auto select-none"
                    onMouseLeave={() => setHoveredDayIdx(null)}
                  >
                    <defs>
                      <linearGradient id="siakadDailyReadsArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0d9488" stopOpacity="0.18" />
                        <stop offset="100%" stopColor="#0d9488" stopOpacity="0.01" />
                      </linearGradient>
                    </defs>

                    {dailyChart.yTicks.map((t, i) => (
                      <line
                        key={i}
                        x1={0}
                        x2={dailyChart.width - dailyChart.padR}
                        y1={t.y}
                        y2={t.y}
                        className={
                          i === 0
                            ? 'stroke-slate-300 dark:stroke-slate-700'
                            : 'stroke-slate-200 dark:stroke-slate-800'
                        }
                        strokeDasharray={i === 0 ? undefined : '3 3'}
                      />
                    ))}

                    {/* Subtle area gradient under READ trend line */}
                    <path d={dailyChart.readsAreaPath} fill="url(#siakadDailyReadsArea)" />

                    {/* Trend lines for all 3 series */}
                    <path
                      d={dailyChart.cachePath}
                      fill="none"
                      className="stroke-emerald-500"
                      strokeWidth="2"
                      strokeDasharray="4 3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={dailyChart.writesPath}
                      fill="none"
                      className="stroke-indigo-600 dark:stroke-indigo-400"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={dailyChart.readsPath}
                      fill="none"
                      className="stroke-teal-600 dark:stroke-teal-400"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />

                    {/* Interactive hover/tap crosshair & data points */}
                    {dailyChart.series.map((row, idx) => {
                      const cx = dailyChart.getX(idx);
                      const isHovered = hoveredDayIdx === idx;
                      const isToday = row.date === dailyChart.todayKey;
                      const isLast = idx === dailyChart.series.length - 1;
                      const showLabel =
                        isLast ||
                        (idx % dailyChart.xLabelStep === 0 &&
                          dailyChart.series.length - 1 - idx >= Math.ceil(dailyChart.xLabelStep / 2));
                      const hitLeft = Math.max(0, cx - dailyChart.colStep / 2);
                      const hitRight = Math.min(
                        dailyChart.width - dailyChart.padR,
                        cx + dailyChart.colStep / 2,
                      );
                      const hasActivity =
                        row.reads > 0 || row.writes > 0 || row.cacheHits > 0 || isToday;

                      return (
                        <g
                          key={row.date}
                          onMouseEnter={() => setHoveredDayIdx(idx)}
                          onClick={() => setHoveredDayIdx(idx)}
                          className="cursor-pointer"
                        >
                        <rect
                          x={hitLeft}
                          y={dailyChart.padT}
                          width={Math.max(12, hitRight - hitLeft)}
                          height={dailyChart.plotH + dailyChart.padB}
                          fill="transparent"
                        />
                        {isHovered && (
                          <line
                            x1={cx}
                            x2={cx}
                            y1={dailyChart.padT}
                            y2={dailyChart.padT + dailyChart.plotH}
                            className="stroke-slate-300 dark:stroke-slate-600"
                            strokeWidth="1"
                            strokeDasharray="3 3"
                          />
                        )}
                        {(isHovered || hasActivity) && (
                          <>
                            <circle
                              cx={cx}
                              cy={dailyChart.getY(row.cacheHits)}
                              r={isHovered ? 4.5 : row.cacheHits > 0 ? 3 : 2}
                              className="fill-emerald-500 stroke-white dark:stroke-slate-900"
                              strokeWidth="1.5"
                            />
                            <circle
                              cx={cx}
                              cy={dailyChart.getY(row.writes)}
                              r={isHovered ? 4.5 : row.writes > 0 ? 3 : 2}
                              className="fill-indigo-600 dark:fill-indigo-400 stroke-white dark:stroke-slate-900"
                              strokeWidth="1.5"
                            />
                            <circle
                              cx={cx}
                              cy={dailyChart.getY(row.reads)}
                              r={isHovered ? 5.5 : row.reads > 0 || isToday ? 3.8 : 2.2}
                              className="fill-teal-600 dark:fill-teal-400 stroke-white dark:stroke-slate-900"
                              strokeWidth="1.5"
                            />
                          </>
                        )}
                        {showLabel && (
                          <text
                            x={cx}
                            y={dailyChart.height - 10}
                            textAnchor={isLast ? 'end' : idx === 0 ? 'start' : 'middle'}
                            className={
                              isToday || isHovered
                                ? 'fill-teal-700 dark:fill-teal-400 text-[10px] font-mono font-bold'
                                : 'fill-slate-500 dark:fill-slate-400 text-[10px] font-mono'
                            }
                          >
                            {formatShortDate(row.date)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                  </svg>
                </div>
              </div>
            </div>
          )}

          {/* Module Breakdown & Top Operations */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Ranked Modules */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Modul Paling Sering Melakukan Request
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {activeFirestore.byFeature.length} modul
                </span>
              </div>

              {activeFirestore.byFeature.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  Belum ada aktivitas request tercatat.
                </p>
              ) : (
                <div className="space-y-3.5">
                  {activeFirestore.byFeature.map((f) => {
                    const netOps = f.reads + f.writes + f.deletes;
                    const barWidth = Math.max(4, Math.round((netOps / dbEfficiency.maxFeatureOps) * 100));
                    const sharePct =
                      dbEfficiency.totalFeatureNetworkOps > 0
                        ? ((netOps / dbEfficiency.totalFeatureNetworkOps) * 100).toFixed(1)
                        : '0.0';
                    return (
                      <div key={f.feature} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                            {f.feature}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                            <strong className="text-slate-900 dark:text-slate-100">
                              {formatNum(netOps)}
                            </strong>{' '}
                            ops ({sharePct}%)
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-teal-600 dark:bg-teal-500 transition-all duration-300"
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          <span className="text-teal-700 dark:text-teal-400">
                            R: {formatNum(f.reads)}
                          </span>
                          <span className="text-indigo-600 dark:text-indigo-400">
                            W: {formatNum(f.writes)}
                          </span>
                          <span className="text-rose-600 dark:text-rose-400">
                            D: {formatNum(f.deletes)}
                          </span>
                          <span className="text-emerald-700 dark:text-emerald-400">
                            Cache: +{formatNum(f.cacheHits)}
                          </span>
                          {f.deduped > 0 && <span>Dedupe: {formatNum(f.deduped)}</span>}
                          {f.skippedWrites > 0 && <span>Skip: {formatNum(f.skippedWrites)}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Top Operations Table */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Operasi Query Paling Aktif
                </h3>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Top {activeFirestore.byOperation.length}
                </span>
              </div>
              {activeFirestore.byOperation.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 p-6 text-center">
                  Belum ada operasi query tercatat.
                </p>
              ) : (
                <AcademicTableViewport height="compact" className="flex-1">
                  <table className={`${ACADEMIC_TABLE_TOKENS.table} min-w-[380px] text-xs`}>
                    <thead className={ACADEMIC_TABLE_TOKENS.thead}>
                      <tr className={ACADEMIC_TABLE_TOKENS.theadRow}>
                        <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3.5 whitespace-nowrap`}>Operasi</th>
                        <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3 text-right whitespace-nowrap`}>Call</th>
                        <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3 text-right whitespace-nowrap`}>R</th>
                        <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3 text-right whitespace-nowrap`}>W</th>
                        <th className={`${ACADEMIC_TABLE_TOKENS.th} py-2.5 px-3 text-right whitespace-nowrap`}>Cache</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeFirestore.byOperation.slice(0, 15).map((op) => (
                        <tr
                          key={`${op.feature}:${op.operation}`}
                          className={ACADEMIC_TABLE_TOKENS.row}
                        >
                          <td className="py-2.5 px-3.5 border-b border-slate-100/90 dark:border-slate-800/70">
                            <p className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate max-w-[190px]">
                              {op.operation}
                            </p>
                            <p className="text-[10px] text-slate-400 mt-0.5">{op.feature}</p>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 border-b border-slate-100/90 dark:border-slate-800/70 whitespace-nowrap">
                            {formatNum(op.calls)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400 font-semibold border-b border-slate-100/90 dark:border-slate-800/70 whitespace-nowrap">
                            {formatNum(op.reads)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-600 dark:text-blue-400 font-semibold border-b border-slate-100/90 dark:border-slate-800/70 whitespace-nowrap">
                            {formatNum(op.writes)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 border-b border-slate-100/90 dark:border-slate-800/70 whitespace-nowrap">
                            {formatNum(op.cacheHits)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </AcademicTableViewport>
              )}
            </div>
          </div>

          {/* Recent Live Activity Log (current browser stream) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Log Aktivitas Request Terbaru (Browser Ini)
              </h3>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {localSnapshot.recentEvents.length} kejadian
              </span>
            </div>
            {localSnapshot.recentEvents.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 p-5 text-center">
                Belum ada kejadian baru pada tab browser ini.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {localSnapshot.recentEvents.slice(0, 25).map((ev) => {
                  const badgeStyle =
                    ev.kind === 'read'
                      ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                      : ev.kind === 'write'
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                        : ev.kind === 'delete'
                          ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                          : ev.kind === 'cache_hit'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : ev.kind === 'compression'
                              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';
                  const kindLabel =
                    ev.kind === 'read'
                      ? `READ +${ev.count}`
                      : ev.kind === 'write'
                        ? `WRITE +${ev.count}`
                        : ev.kind === 'delete'
                          ? `DEL +${ev.count}`
                          : ev.kind === 'cache_hit'
                            ? `CACHE +${ev.count}`
                            : ev.kind === 'dedupe'
                              ? 'DEDUPE'
                              : ev.kind === 'compression'
                                ? 'KOMPRES'
                                : `SKIP +${ev.count}`;
                  return (
                    <div
                      key={ev.id}
                      className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-2 py-0.5 rounded-md font-mono text-[10px] font-bold shrink-0 ${badgeStyle}`}
                        >
                          {kindLabel}
                        </span>
                        <span className="font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                          {ev.feature}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {ev.operation}
                          {ev.target ? ` · ${ev.target}` : ''}
                        </span>
                      </div>
                      <span className="font-mono text-[10.5px] text-slate-400 shrink-0">
                        {new Date(ev.timestamp).toLocaleTimeString('id-ID')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
