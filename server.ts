import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const BOOTSTRAPPED_ADMIN_EMAIL = 'astohuwawei@gmail.com';
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const MONITORING_SCOPE = 'https://www.googleapis.com/auth/monitoring.read';

const PROJECT_ID_RE = /^[a-z0-9-]+$/;
const DATABASE_ID_RE = /^[a-zA-Z0-9()_-]+$/;

// Official Firestore Spark Free Tier daily quota reference
const DAILY_FREE_QUOTA = {
  reads: 50_000,
  writes: 20_000,
  deletes: 20_000,
} as const;

interface AppletFirebaseConfig {
  projectId: string;
  databaseId: string;
}

function loadFirebaseTargetConfig(): AppletFirebaseConfig {
  let fileProjectId = '';
  let fileDatabaseId = '(default)';
  try {
    const configPath = path.join(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      if (typeof parsed.projectId === 'string') fileProjectId = parsed.projectId.trim();
      if (typeof parsed.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.trim()) {
        fileDatabaseId = parsed.firestoreDatabaseId.trim();
      }
    }
  } catch {
    // Fallback to environment variables
  }

  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    fileProjectId
  ).trim();
  const databaseId = (
    process.env.FIREBASE_DATABASE_ID ||
    process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
    fileDatabaseId ||
    '(default)'
  ).trim();

  if (!projectId || !PROJECT_ID_RE.test(projectId)) {
    throw new Error('Invalid or missing Firebase projectId configuration.');
  }
  if (!DATABASE_ID_RE.test(databaseId)) {
    throw new Error('Invalid Firestore databaseId configuration.');
  }

  return { projectId, databaseId };
}

const FIREBASE_TARGET = loadFirebaseTargetConfig();

// ==================== GOOGLE X509 CERT CACHE & JWT VERIFICATION ====================

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && now < certCache.expiresAt) {
    return certCache.certs;
  }

  const res = await fetch(FIREBASE_CERTS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error('Failed to fetch Firebase public signing certificates.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;

  certCache = {
    certs,
    expiresAt: now + ttlSec * 1000,
  };
  return certs;
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  authTime: number;
  rawToken: string;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed bearer token.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
  };

  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  } catch {
    throw new Error('Invalid token encoding.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm.');
  }

  const certs = await getFirebasePublicCerts();
  const publicCert = certs[header.kid];
  if (!publicCert) {
    throw new Error('Unknown signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isSignatureValid = verifier.verify(publicCert, base64UrlDecode(sigB64));
  if (!isSignatureValid) {
    throw new Error('Invalid token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_TARGET.projectId}`;

  if (payload.aud !== FIREBASE_TARGET.projectId) {
    throw new Error('Invalid token audience.');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Invalid token issuer.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
    throw new Error('Invalid token subject.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issue timestamp.');
  }
  if (typeof payload.email !== 'string' || !payload.email.trim() || payload.email_verified !== true) {
    throw new Error('Verified email required.');
  }

  return {
    uid: payload.sub.trim(),
    email: payload.email.trim().toLowerCase(),
    authTime: typeof payload.auth_time === 'number' ? payload.auth_time : 0,
    rawToken: token,
  };
}

// ==================== SERVER-SIDE ADMIN ROLE VERIFICATION (5m CACHE) ====================

interface AdminCheckCacheEntry {
  isAdmin: boolean;
  expiresAt: number;
}

const adminVerificationCache = new Map<string, AdminCheckCacheEntry>();
const ADMIN_CACHE_TTL_MS = 5 * 60 * 1000;

interface FirestoreRestDoc {
  fields?: Record<
    string,
    {
      stringValue?: string;
      booleanValue?: boolean;
    }
  >;
}

async function fetchFirestoreDocWithUserToken(
  docRelativePath: string,
  userIdToken: string,
): Promise<FirestoreRestDoc | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_TARGET.projectId}/databases/${encodeURIComponent(
    FIREBASE_TARGET.databaseId,
  )}/documents/${docRelativePath}`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${userIdToken}`,
      Accept: 'application/json',
    },
  });
  if (res.status === 404 || res.status === 403) {
    return null;
  }
  if (!res.ok) {
    return null;
  }
  return (await res.json()) as FirestoreRestDoc;
}

async function verifyServerAdminAccess(user: VerifiedFirebaseUser): Promise<boolean> {
  if (user.email === BOOTSTRAPPED_ADMIN_EMAIL) {
    return true;
  }

  const cacheKey = `${user.uid}|${user.email}|${user.authTime}`;
  const cached = adminVerificationCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.isAdmin;
  }

  let isAdmin = false;
  try {
    const staffDoc = await fetchFirestoreDocWithUserToken(
      `staffAccounts/${encodeURIComponent(user.email)}`,
      user.rawToken,
    );
    const roleVal = staffDoc?.fields?.role?.stringValue || '';
    const activeVal = staffDoc?.fields?.active?.booleanValue;
    if (roleVal === 'admin' && activeVal !== false) {
      isAdmin = true;
    } else {
      const adminDoc = await fetchFirestoreDocWithUserToken(
        `admins/${encodeURIComponent(user.uid)}`,
        user.rawToken,
      );
      if (adminDoc && adminDoc.fields) {
        isAdmin = true;
      }
    }
  } catch {
    isAdmin = false;
  }

  adminVerificationCache.set(cacheKey, {
    isAdmin,
    expiresAt: Date.now() + ADMIN_CACHE_TTL_MS,
  });

  // Cap memory growth
  if (adminVerificationCache.size > 500) {
    const firstKey = adminVerificationCache.keys().next().value;
    if (firstKey) adminVerificationCache.delete(firstKey);
  }

  return isAdmin;
}

// ==================== GOOGLE CLOUD MONITORING OAUTH2 TOKEN ====================

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface MonitoringTokenCache {
  accessToken: string;
  expiresAt: number;
  authMode: 'service_account' | 'adc_metadata';
}

let monitoringTokenCache: MonitoringTokenCache | null = null;

function parseServiceAccountFromEnv(): ServiceAccountKey | null {
  const raw = (process.env.GCP_MONITORING_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;

  let jsonText = raw;
  if (!raw.startsWith('{')) {
    try {
      jsonText = Buffer.from(raw, 'base64').toString('utf8').trim();
    } catch {
      return null;
    }
  }

  try {
    const parsed = JSON.parse(jsonText) as Partial<ServiceAccountKey>;
    if (
      typeof parsed.client_email === 'string' &&
      parsed.client_email.includes('@') &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('BEGIN')
    ) {
      return {
        client_email: parsed.client_email.trim(),
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        token_uri:
          typeof parsed.token_uri === 'string' && parsed.token_uri.startsWith('https://')
            ? parsed.token_uri
            : GOOGLE_OAUTH_TOKEN_URL,
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function getCloudMonitoringAccessToken(): Promise<
  | { ok: true; accessToken: string; authMode: 'service_account' | 'adc_metadata' }
  | { ok: false; status: 'not_configured' | 'error'; message: string }
> {
  const now = Date.now();
  if (monitoringTokenCache && now < monitoringTokenCache.expiresAt) {
    return {
      ok: true,
      accessToken: monitoringTokenCache.accessToken,
      authMode: monitoringTokenCache.authMode,
    };
  }

  const sa = parseServiceAccountFromEnv();
  if (sa) {
    try {
      const iat = Math.floor(now / 1000);
      const exp = iat + 3600;
      const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const claimSet = base64UrlEncode(
        JSON.stringify({
          iss: sa.client_email,
          scope: MONITORING_SCOPE,
          aud: GOOGLE_OAUTH_TOKEN_URL,
          iat,
          exp,
        }),
      );
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(`${header}.${claimSet}`);
      signer.end();
      const signature = base64UrlEncode(signer.sign(sa.private_key));
      const assertion = `${header}.${claimSet}.${signature}`;

      const tokenRes = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }),
      });
      if (!tokenRes.ok) {
        return {
          ok: false,
          status: 'error',
          message:
            'Gagal memperoleh token OAuth2 dari Service Account Cloud Monitoring. Periksa kunci privat dan izin IAM service account.',
        };
      }
      const tokenData = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
      if (!tokenData.access_token) {
        return {
          ok: false,
          status: 'error',
          message: 'Respons token Google Cloud Monitoring tidak valid.',
        };
      }
      const expiresInSec = Math.max(120, Number(tokenData.expires_in) || 3600);
      monitoringTokenCache = {
        accessToken: tokenData.access_token,
        expiresAt: now + (expiresInSec - 60) * 1000,
        authMode: 'service_account',
      };
      return {
        ok: true,
        accessToken: tokenData.access_token,
        authMode: 'service_account',
      };
    } catch {
      return {
        ok: false,
        status: 'error',
        message: 'Terjadi kesalahan saat menandatangani kredensial Service Account Cloud Monitoring.',
      };
    }
  }

  // Fallback for Cloud Run / GCE runtime with attached ADC service account
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const metaRes = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: controller.signal,
      },
    );
    clearTimeout(timer);
    if (metaRes.ok) {
      const tokenData = (await metaRes.json()) as { access_token?: string; expires_in?: number };
      if (tokenData.access_token) {
        const expiresInSec = Math.max(120, Number(tokenData.expires_in) || 1800);
        monitoringTokenCache = {
          accessToken: tokenData.access_token,
          expiresAt: now + (expiresInSec - 60) * 1000,
          authMode: 'adc_metadata',
        };
        return {
          ok: true,
          accessToken: tokenData.access_token,
          authMode: 'adc_metadata',
        };
      }
    }
  } catch {
    // Metadata server unavailable in local/sandbox environment
  }

  return {
    ok: false,
    status: 'not_configured',
    message:
      'Kredensial server Google Cloud Monitoring (GCP_MONITORING_SERVICE_ACCOUNT_JSON) belum dikonfigurasi.',
  };
}

// ==================== CLOUD MONITORING FIRESTORE METRICS QUERY ====================

interface MonitoringTimeSeriesPoint {
  interval?: { startTime?: string; endTime?: string };
  value?: { int64Value?: string; doubleValue?: number };
}

interface MonitoringTimeSeries {
  metric?: { type?: string; labels?: Record<string, string> };
  resource?: { type?: string; labels?: Record<string, string> };
  points?: MonitoringTimeSeriesPoint[];
}

interface MonitoringResponse {
  timeSeries?: MonitoringTimeSeries[];
  error?: { code?: number; message?: string; status?: string };
}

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

interface FirestoreMetricsPayload {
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
        alerts: { level: 'warning' | 'critical'; metric: 'reads' | 'writes' | 'deletes'; message: string }[];
      }
    | {
        available: false;
        status: 'not_configured' | 'permission_denied' | 'api_disabled' | 'error';
        title: string;
        reason: string;
        setupSteps: string[];
      };
}

function getSetupSteps(): string[] {
  return [
    `Aktifkan Cloud Monitoring API (monitoring.googleapis.com) pada proyek Google Cloud "${FIREBASE_TARGET.projectId}".`,
    'Buat Service Account di Google Cloud IAM dengan peran minimal "Monitoring Viewer" (roles/monitoring.viewer).',
    'Unduh kunci JSON Service Account lalu simpan ke environment variable server (Secret) bernama GCP_MONITORING_SERVICE_ACCOUNT_JSON (jangan pernah menggunakan prefix VITE_ atau menyimpannya di frontend).',
    'Jika aplikasi dijalankan di Cloud Run dalam proyek yang sama, cukup berikan peran roles/monitoring.viewer pada runtime Service Account Cloud Run.',
  ];
}

function formatUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function buildDateRangeKeys(days: number): string[] {
  const keys: string[] = [];
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(todayUtc.getTime() - i * 86_400_000);
    keys.push(formatUtcDateKey(d));
  }
  return keys;
}

function extractPointNumber(pt: MonitoringTimeSeriesPoint): number {
  if (!pt.value) return 0;
  if (typeof pt.value.int64Value === 'string') {
    const n = Number(pt.value.int64Value);
    return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
  }
  if (typeof pt.value.doubleValue === 'number' && Number.isFinite(pt.value.doubleValue)) {
    return Math.max(0, Math.round(pt.value.doubleValue));
  }
  return 0;
}

async function queryCloudMonitoringMetric(
  accessToken: string,
  metricTypes: string[],
  startTimeIso: string,
  endTimeIso: string,
): Promise<
  | {
      ok: true;
      byDate: Map<string, number>;
      matchedMetricType: string;
      scope: 'database' | 'project';
    }
  | { ok: false; status: 'permission_denied' | 'api_disabled' | 'error'; message: string }
> {
  let lastMatchedMetric = metricTypes[0];

  for (const metricType of metricTypes) {
    const url = new URL(
      `https://monitoring.googleapis.com/v3/projects/${FIREBASE_TARGET.projectId}/timeSeries`,
    );
    url.searchParams.set('filter', `metric.type="${metricType}"`);
    url.searchParams.set('interval.startTime', startTimeIso);
    url.searchParams.set('interval.endTime', endTimeIso);
    url.searchParams.set('aggregation.alignmentPeriod', '86400s');
    url.searchParams.set('aggregation.perSeriesAligner', 'ALIGN_SUM');
    url.searchParams.set('view', 'FULL');

    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });

    if (res.status === 403) {
      let errMsg = '';
      try {
        const body = (await res.json()) as MonitoringResponse;
        errMsg = body.error?.message || '';
      } catch {
        // ignore
      }
      if (/not been used|disabled|enable it/i.test(errMsg)) {
        return {
          ok: false,
          status: 'api_disabled',
          message:
            'Cloud Monitoring API (monitoring.googleapis.com) belum diaktifkan pada proyek Google Cloud ini.',
        };
      }
      return {
        ok: false,
        status: 'permission_denied',
        message:
          'Service Account server tidak memiliki izin membaca Cloud Monitoring (butuh peran roles/monitoring.viewer).',
      };
    }

    if (res.status === 404) {
      continue;
    }

    if (!res.ok) {
      return {
        ok: false,
        status: 'error',
        message: `Google Cloud Monitoring mengembalikan status HTTP ${res.status}.`,
      };
    }

    const body = (await res.json()) as MonitoringResponse;
    const seriesList = Array.isArray(body.timeSeries) ? body.timeSeries : [];
    if (seriesList.length === 0) {
      lastMatchedMetric = metricType;
      continue;
    }

    // Prefer series matching this specific Firestore databaseId if labels include database_id
    const matchingDbSeries = seriesList.filter((ts) => {
      const dbLabel = ts.resource?.labels?.database_id || ts.metric?.labels?.database_id || '';
      return dbLabel === FIREBASE_TARGET.databaseId;
    });
    const selectedSeries = matchingDbSeries.length > 0 ? matchingDbSeries : seriesList;
    const scope: 'database' | 'project' = matchingDbSeries.length > 0 ? 'database' : 'project';

    const byDate = new Map<string, number>();
    for (const ts of selectedSeries) {
      for (const pt of ts.points || []) {
        const refIso = pt.interval?.startTime || pt.interval?.endTime || '';
        if (!refIso) continue;
        const dateKey = refIso.slice(0, 10);
        const val = extractPointNumber(pt);
        byDate.set(dateKey, (byDate.get(dateKey) || 0) + val);
      }
    }

    return {
      ok: true,
      byDate,
      matchedMetricType: metricType,
      scope,
    };
  }

  // Metric exists and query succeeded, just zero activity recorded in the period
  return {
    ok: true,
    byDate: new Map<string, number>(),
    matchedMetricType: lastMatchedMetric,
    scope: 'project',
  };
}

function buildQuotaSummary(used: number, limitVal: number): QuotaMetricSummary {
  const safeUsed = Math.max(0, Math.round(used));
  const percent = limitVal > 0 ? Number(((safeUsed / limitVal) * 100).toFixed(1)) : 0;
  const remaining = Math.max(0, limitVal - safeUsed);
  const level: 'normal' | 'warning' | 'critical' =
    percent >= 90 ? 'critical' : percent >= 70 ? 'warning' : 'normal';
  return { used: safeUsed, limit: limitVal, remaining, percent, level };
}

interface MetricsCacheEntry {
  payload: FirestoreMetricsPayload;
  expiresAt: number;
}

const metricsResponseCache = new Map<number, MetricsCacheEntry>();
const METRICS_CACHE_TTL_MS = 5 * 60 * 1000;
const lastManualRefreshByUid = new Map<string, number>();

async function fetchActualFirestoreMetrics(days: number): Promise<FirestoreMetricsPayload> {
  const consoleUrl = `https://console.firebase.google.com/project/${FIREBASE_TARGET.projectId}/firestore/usage`;
  const basePayload = {
    projectId: FIREBASE_TARGET.projectId,
    databaseId: FIREBASE_TARGET.databaseId,
    days,
    fetchedAt: new Date().toISOString(),
    cached: false,
    quotaReference: {
      reads: DAILY_FREE_QUOTA.reads,
      writes: DAILY_FREE_QUOTA.writes,
      deletes: DAILY_FREE_QUOTA.deletes,
      planNote:
        'Acuan kuota gratis harian Cloud Firestore Spark (50.000 READ, 20.000 WRITE, 20.000 DELETE per hari UTC).',
    },
    consoleUrl,
  };

  const tokenResult = await getCloudMonitoringAccessToken();
  if (!tokenResult.ok) {
    return {
      ...basePayload,
      actualMetrics: {
        available: false,
        status: tokenResult.status,
        title:
          tokenResult.status === 'not_configured'
            ? 'Metrik Aktual Cloud Monitoring Belum Dikonfigurasi'
            : 'Gagal Menghubungi Google Cloud Monitoring',
        reason: tokenResult.message,
        setupSteps: getSetupSteps(),
      },
    };
  }

  const now = new Date();
  const startUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (days - 1), 0, 0, 0),
  );
  const startIso = startUtc.toISOString();
  const endIso = now.toISOString();

  const [readsRes, writesRes, deletesRes] = await Promise.all([
    queryCloudMonitoringMetric(
      tokenResult.accessToken,
      [
        'firestore.googleapis.com/document/read_ops_count',
        'firestore.googleapis.com/document/read_count',
      ],
      startIso,
      endIso,
    ),
    queryCloudMonitoringMetric(
      tokenResult.accessToken,
      [
        'firestore.googleapis.com/document/write_ops_count',
        'firestore.googleapis.com/document/write_count',
      ],
      startIso,
      endIso,
    ),
    queryCloudMonitoringMetric(
      tokenResult.accessToken,
      [
        'firestore.googleapis.com/document/delete_ops_count',
        'firestore.googleapis.com/document/delete_count',
      ],
      startIso,
      endIso,
    ),
  ]);

  const firstFailure = [readsRes, writesRes, deletesRes].find((r) => !r.ok);
  if (firstFailure && !firstFailure.ok) {
    const titleMap = {
      api_disabled: 'Cloud Monitoring API Belum Aktif',
      permission_denied: 'Izin IAM Cloud Monitoring Belum Mencukupi',
      error: 'Gagal Memuat Metrik Cloud Monitoring',
    };
    return {
      ...basePayload,
      actualMetrics: {
        available: false,
        status: firstFailure.status,
        title: titleMap[firstFailure.status],
        reason: firstFailure.message,
        setupSteps: getSetupSteps(),
      },
    };
  }

  const rOk = readsRes as Extract<typeof readsRes, { ok: true }>;
  const wOk = writesRes as Extract<typeof writesRes, { ok: true }>;
  const dOk = deletesRes as Extract<typeof deletesRes, { ok: true }>;

  const dateKeys = buildDateRangeKeys(days);
  const dailySeries: DailyMetricRow[] = dateKeys.map((date) => ({
    date,
    reads: rOk.byDate.get(date) || 0,
    writes: wOk.byDate.get(date) || 0,
    deletes: dOk.byDate.get(date) || 0,
  }));

  const todayRow = dailySeries[dailySeries.length - 1] || {
    date: formatUtcDateKey(now),
    reads: 0,
    writes: 0,
    deletes: 0,
  };

  const totals = dailySeries.reduce(
    (acc, row) => ({
      reads: acc.reads + row.reads,
      writes: acc.writes + row.writes,
      deletes: acc.deletes + row.deletes,
    }),
    { reads: 0, writes: 0, deletes: 0 },
  );

  const quotaUsage = {
    reads: buildQuotaSummary(todayRow.reads, DAILY_FREE_QUOTA.reads),
    writes: buildQuotaSummary(todayRow.writes, DAILY_FREE_QUOTA.writes),
    deletes: buildQuotaSummary(todayRow.deletes, DAILY_FREE_QUOTA.deletes),
  };

  const alerts: {
    level: 'warning' | 'critical';
    metric: 'reads' | 'writes' | 'deletes';
    message: string;
  }[] = [];

  (
    [
      ['reads', 'READ', quotaUsage.reads],
      ['writes', 'WRITE', quotaUsage.writes],
      ['deletes', 'DELETE', quotaUsage.deletes],
    ] as const
  ).forEach(([metric, label, info]) => {
    if (info.percent >= 100) {
      alerts.push({
        level: 'critical',
        metric,
        message: `Kuota gratis harian ${label} telah terlampaui (${info.percent}% · ${info.used.toLocaleString('id-ID')} / ${info.limit.toLocaleString('id-ID')}).`,
      });
    } else if (info.level === 'critical') {
      alerts.push({
        level: 'critical',
        metric,
        message: `Penggunaan ${label} hari ini mencapai ${info.percent}% dari kuota gratis harian (sisa ${info.remaining.toLocaleString('id-ID')}).`,
      });
    } else if (info.level === 'warning') {
      alerts.push({
        level: 'warning',
        metric,
        message: `Penggunaan ${label} hari ini mendekati batas (${info.percent}% · sisa ${info.remaining.toLocaleString('id-ID')}).`,
      });
    }
  });

  const scope =
    rOk.scope === 'database' || wOk.scope === 'database' || dOk.scope === 'database'
      ? 'database'
      : 'project';

  return {
    ...basePayload,
    actualMetrics: {
      available: true,
      metricSource: `Google Cloud Monitoring (${rOk.matchedMetricType.replace('firestore.googleapis.com/', '')})`,
      scope,
      todayDate: todayRow.date,
      today: {
        reads: todayRow.reads,
        writes: todayRow.writes,
        deletes: todayRow.deletes,
      },
      totals,
      dailySeries,
      quotaUsage,
      alerts,
    },
  };
}

// ==================== EXPRESS APP SETUP ====================

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Admin-only actual Firestore usage metrics endpoint
  app.get('/api/admin/firestore-metrics', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Autentikasi diperlukan untuk mengakses metrik database.' });
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token || token.length > 8192) {
      res.status(401).json({ error: 'Token autentikasi tidak valid.' });
      return;
    }

    let verifiedUser: VerifiedFirebaseUser;
    try {
      verifiedUser = await verifyFirebaseIdToken(token);
    } catch {
      res.status(401).json({ error: 'Sesi login tidak valid atau telah kedaluwarsa. Silakan muat ulang halaman.' });
      return;
    }

    const isAdmin = await verifyServerAdminAccess(verifiedUser);
    if (!isAdmin) {
      res.status(403).json({
        error: 'Akses ditolak. Halaman pemantauan penggunaan database hanya dapat diakses oleh Administrator terverifikasi.',
      });
      return;
    }

    // Strict input validation for query params
    const rawDays = typeof req.query.days === 'string' ? Number.parseInt(req.query.days, 10) : 14;
    const days = Number.isFinite(rawDays) ? Math.min(30, Math.max(1, rawDays)) : 14;
    const wantRefresh = req.query.refresh === '1';

    const cached = metricsResponseCache.get(days);
    const now = Date.now();
    const lastRefresh = lastManualRefreshByUid.get(verifiedUser.uid) || 0;
    const allowBypassCache = wantRefresh && now - lastRefresh >= 15_000;

    if (cached && now < cached.expiresAt && !allowBypassCache) {
      res.status(200).json({ ...cached.payload, cached: true });
      return;
    }

    if (wantRefresh) {
      lastManualRefreshByUid.set(verifiedUser.uid, now);
    }

    try {
      const fresh = await fetchActualFirestoreMetrics(days);
      metricsResponseCache.set(days, {
        payload: fresh,
        expiresAt: now + METRICS_CACHE_TTL_MS,
      });
      res.status(200).json(fresh);
    } catch {
      res.status(500).json({ error: 'Terjadi gangguan internal saat membaca metrik Cloud Monitoring.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
