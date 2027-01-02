import 'dotenv/config';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { v2 as cloudinary } from 'cloudinary';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const BOOTSTRAPPED_ADMIN_EMAIL = 'astohuwawei@gmail.com';
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const PROJECT_ID_RE = /^[a-z0-9-]+$/;
const DATABASE_ID_RE = /^[a-zA-Z0-9()_-]+$/;
const OPERATION_NAME_RE = /^[a-zA-Z0-9_.:-]{1,80}$/;
const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SHORT_SHARE_ID_RE = /^[a-z0-9]{12}$/;
const CLOUDINARY_CLOUD_NAME_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const CLOUDINARY_PUBLIC_ID_RE = /^[a-zA-Z0-9/_.-]{4,240}$/;

const CLOUDINARY_FREE_TIER_SPEC = {
  planName: 'Cloudinary Free Plan',
  monthlyCreditsLimit: 25,
  bytesPerStorageCredit: 1024 * 1024 * 1024, // 1 GB = 1 credit
  bytesPerBandwidthCredit: 1024 * 1024 * 1024, // 1 GB = 1 credit
  transformationsPerCredit: 1000, // 1,000 transformations = 1 credit
};

const MAX_PHOTO_UPLOAD_BYTES = 1_500_000; // Compressed photos are ~150-350 KB
const MAX_DOC_UPLOAD_BYTES = 2_200_000; // 2 MB + small overhead
const MAX_EXCEL_TEMPLATE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB Excel patokan (.xlsx)
const MAX_GUNZIP_OUTPUT_BYTES = 5 * 1024 * 1024; // 5 MB decompression bomb guard

const ALLOWED_PHOTO_MIMES = new Set(['image/webp', 'image/jpeg', 'image/png']);
const SAFE_DOC_MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
};
const INLINE_PREVIEWABLE_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/plain; charset=utf-8',
  'text/csv',
  'text/csv; charset=utf-8',
  'image/webp',
  'image/jpeg',
  'image/png',
]);

interface CloudinaryServerConfig {
  configured: boolean;
  cloudName: string;
}

function initCloudinaryConfig(): CloudinaryServerConfig {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();

  if (
    !cloudName ||
    !apiKey ||
    !apiSecret ||
    !CLOUDINARY_CLOUD_NAME_RE.test(cloudName)
  ) {
    return { configured: false, cloudName: '' };
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });

  return { configured: true, cloudName };
}

const CLOUDINARY_CFG = initCloudinaryConfig();

const ALLOWED_FEATURE_AREAS = new Set([
  'Auth & Profil',
  'Data Induk',
  'Kelas & Mapel',
  'Penilaian',
  'Daftar Hadir',
  'Rekap Gabungan',
  'Ekspor Excel',
  'Riwayat',
  'Berbagi Laporan',
  'Preferensi',
  'Cadangkan & Pulihkan',
]);

// Confined JSON telemetry storage inside repo /data directory
const DATA_DIR = path.resolve(__dirname, 'data');
const TELEMETRY_FILE_PATH = path.resolve(DATA_DIR, 'app-usage-metrics.json');
if (!TELEMETRY_FILE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Telemetry file path escapes confined data directory.');
}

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
    signal: AbortSignal.timeout(10_000),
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
  canMonitorDb: boolean;
  canManageExcelFormats: boolean;
  expiresAt: number;
}

const adminVerificationCache = new Map<string, AdminCheckCacheEntry>();
const ADMIN_CACHE_TTL_MS = 5 * 60 * 1000;

interface FirestoreRestValue {
  stringValue?: string;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  arrayValue?: {
    values?: FirestoreRestValue[];
  };
  mapValue?: {
    fields?: Record<string, FirestoreRestValue>;
  };
}

interface FirestoreRestDoc {
  fields?: Record<string, FirestoreRestValue>;
}

function getFsStr(fields: Record<string, FirestoreRestValue> | undefined, key: string): string {
  const val = fields?.[key]?.stringValue;
  return typeof val === 'string' ? val : '';
}

function getFsBool(fields: Record<string, FirestoreRestValue> | undefined, key: string): boolean {
  return fields?.[key]?.booleanValue === true;
}

function getFsNum(fields: Record<string, FirestoreRestValue> | undefined, key: string): number {
  const raw = fields?.[key];
  if (!raw) return 0;
  if (typeof raw.doubleValue === 'number' && Number.isFinite(raw.doubleValue)) return raw.doubleValue;
  if (typeof raw.integerValue === 'string') {
    const parsed = Number(raw.integerValue);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

async function fetchFirestoreDocWithUserToken(
  docRelativePath: string,
  userIdToken?: string,
): Promise<FirestoreRestDoc | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_TARGET.projectId}/databases/${encodeURIComponent(
    FIREBASE_TARGET.databaseId,
  )}/documents/${docRelativePath}`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (userIdToken) {
    headers.Authorization = `Bearer ${userIdToken}`;
  }

  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404 || res.status === 403 || !res.ok) {
    return null;
  }
  return (await res.json()) as FirestoreRestDoc;
}

async function verifyServerPrivileges(
  user: VerifiedFirebaseUser,
): Promise<{ isAdmin: boolean; canMonitorDb: boolean; canManageExcelFormats: boolean }> {
  if (user.email === BOOTSTRAPPED_ADMIN_EMAIL) {
    return { isAdmin: true, canMonitorDb: true, canManageExcelFormats: true };
  }

  const cacheKey = `${user.uid}|${user.email}|${user.authTime}`;
  const cached = adminVerificationCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return {
      isAdmin: cached.isAdmin,
      canMonitorDb: cached.canMonitorDb,
      canManageExcelFormats: cached.canManageExcelFormats,
    };
  }

  let isAdmin = false;
  let canMonitorDb = false;
  let canManageExcelFormats = false;
  try {
    const staffDoc = await fetchFirestoreDocWithUserToken(
      `staffAccounts/${encodeURIComponent(user.email)}`,
      user.rawToken,
    );
    const roleVal = staffDoc?.fields?.role?.stringValue || '';
    const activeVal = staffDoc?.fields?.active?.booleanValue;
    if (roleVal === 'admin' && activeVal !== false) {
      isAdmin = true;
      canMonitorDb = true;
      canManageExcelFormats = true;
    } else if (roleVal === 'operator' && activeVal !== false) {
      const featureValues = staffDoc?.fields?.operatorFeatures?.arrayValue?.values || [];
      if (featureValues.some((v) => v.stringValue === 'db_monitor')) {
        canMonitorDb = true;
      }
      if (featureValues.some((v) => v.stringValue === 'excel_formats')) {
        canManageExcelFormats = true;
      }
    }

    if (!isAdmin) {
      const adminDoc = await fetchFirestoreDocWithUserToken(
        `admins/${encodeURIComponent(user.uid)}`,
        user.rawToken,
      );
      if (adminDoc && adminDoc.fields) {
        isAdmin = true;
        canMonitorDb = true;
        canManageExcelFormats = true;
      }
    }
  } catch {
    isAdmin = false;
    canMonitorDb = false;
    canManageExcelFormats = false;
  }

  adminVerificationCache.set(cacheKey, {
    isAdmin,
    canMonitorDb,
    canManageExcelFormats,
    expiresAt: Date.now() + ADMIN_CACHE_TTL_MS,
  });

  if (adminVerificationCache.size > 500) {
    const firstKey = adminVerificationCache.keys().next().value;
    if (firstKey) adminVerificationCache.delete(firstKey);
  }

  return { isAdmin, canMonitorDb, canManageExcelFormats };
}

const activeStaffVerificationCache = new Map<string, { active: boolean; expiresAt: number }>();
const ACTIVE_STAFF_CACHE_TTL_MS = 2 * 60 * 1000;

async function verifyServerActiveStaff(user: VerifiedFirebaseUser): Promise<boolean> {
  if (user.email === BOOTSTRAPPED_ADMIN_EMAIL) {
    return true;
  }
  const cacheKey = `${user.uid}|${user.email}|${user.authTime}`;
  const cached = activeStaffVerificationCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.active;
  }
  let active = false;
  try {
    const staffDoc = await fetchFirestoreDocWithUserToken(
      `staffAccounts/${encodeURIComponent(user.email)}`,
      user.rawToken,
    );
    if (staffDoc?.fields && staffDoc.fields.active?.booleanValue !== false) {
      active = true;
    } else {
      const adminDoc = await fetchFirestoreDocWithUserToken(
        `admins/${encodeURIComponent(user.uid)}`,
        user.rawToken,
      );
      if (adminDoc && adminDoc.fields) {
        active = true;
      }
    }
  } catch {
    active = false;
  }
  activeStaffVerificationCache.set(cacheKey, {
    active,
    expiresAt: Date.now() + ACTIVE_STAFF_CACHE_TTL_MS,
  });
  if (activeStaffVerificationCache.size > 500) {
    const firstKey = activeStaffVerificationCache.keys().next().value;
    if (firstKey) activeStaffVerificationCache.delete(firstKey);
  }
  return active;
}

const firestoreDocMetaCache = new Map<string, { doc: FirestoreRestDoc | null; expiresAt: number }>();
const FIRESTORE_META_CACHE_TTL_MS = 45_000;

async function fetchFirestoreDocCached(
  cacheKey: string,
  docRelativePath: string,
  userIdToken?: string,
  ttlMs = FIRESTORE_META_CACHE_TTL_MS,
): Promise<FirestoreRestDoc | null> {
  const now = Date.now();
  const cached = firestoreDocMetaCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return cached.doc;
  }
  const doc = await fetchFirestoreDocWithUserToken(docRelativePath, userIdToken);
  // Cache positive hits for full TTL, negative hits briefly (5s) so newly saved docs appear promptly
  firestoreDocMetaCache.set(cacheKey, {
    doc,
    expiresAt: now + (doc ? ttlMs : 5_000),
  });
  if (firestoreDocMetaCache.size > 400) {
    const firstKey = firestoreDocMetaCache.keys().next().value;
    if (firstKey) firestoreDocMetaCache.delete(firstKey);
  }
  return doc;
}

function invalidateFirestoreDocMetaCacheBySubstr(substr: string): void {
  for (const key of firestoreDocMetaCache.keys()) {
    if (key.includes(substr)) {
      firestoreDocMetaCache.delete(key);
    }
  }
}

async function verifyServerAdminAccess(user: VerifiedFirebaseUser): Promise<boolean> {
  const priv = await verifyServerPrivileges(user);
  return priv.isAdmin;
}

async function verifyServerDbMonitorAccess(user: VerifiedFirebaseUser): Promise<boolean> {
  const priv = await verifyServerPrivileges(user);
  return priv.isAdmin || priv.canMonitorDb;
}

async function verifyServerExcelFormatAccess(user: VerifiedFirebaseUser): Promise<boolean> {
  const priv = await verifyServerPrivileges(user);
  return priv.isAdmin || priv.canManageExcelFormats;
}

// ==================== CUMULATIVE JSON TELEMETRY STORE ====================

interface StoredFeatureUsage {
  feature: string;
  reads: number;
  writes: number;
  deletes: number;
  cacheHits: number;
  deduped: number;
  skippedWrites: number;
  operations: number;
  lastActivityAt: number;
}

interface StoredOperationUsage {
  operation: string;
  feature: string;
  reads: number;
  writes: number;
  deletes: number;
  cacheHits: number;
  calls: number;
  lastActivityAt: number;
}

interface StoredDailyBucket {
  date: string;
  reads: number;
  writes: number;
  deletes: number;
  cacheHits: number;
  filesCompressed: number;
  bytesSaved: number;
}

interface StoredCompressionUpload {
  id: string;
  timestamp: number;
  fileKind: 'image' | 'document';
  fileName: string;
  mimeType: string;
  method: string;
  originalBytes: number;
  compressedBytes: number;
  savedBytes: number;
  savedPercent: number;
  dimensions?: string;
  storageProvider?: 'cloudinary' | 'firestore';
}

interface StoredCloudinaryMonthlyBucket {
  month: string; // YYYY-MM (WIB)
  uploadedBytes: number;
  originalBytes: number;
  bandwidthBytes: number;
  transformations: number;
  uploads: number;
  downloads: number;
}

interface StoredCloudinaryMetrics {
  activeStorageBytes: number;
  totalUploadedBytes: number;
  totalUploadedOriginalBytes: number;
  totalUploadedFiles: number;
  totalDeletedFiles: number;
  totalDeletedBytes: number;
  totalBandwidthBytes: number;
  totalTransformations: number;
  totalDownloads: number;
  monthly: Record<string, StoredCloudinaryMonthlyBucket>;
}

interface CumulativeMetricsStore {
  version: number;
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
    };
    byFeature: Record<string, StoredFeatureUsage>;
    byOperation: Record<string, StoredOperationUsage>;
    daily: Record<string, StoredDailyBucket>;
  };
  compression: {
    totalFiles: number;
    imageFiles: number;
    documentFiles: number;
    totalOriginalBytes: number;
    totalCompressedBytes: number;
    totalSavedBytes: number;
    imageOriginalBytes: number;
    imageCompressedBytes: number;
    imageSavedBytes: number;
    documentOriginalBytes: number;
    documentCompressedBytes: number;
    documentSavedBytes: number;
    recentUploads: StoredCompressionUpload[];
  };
  cloudinary: StoredCloudinaryMetrics;
}

function createEmptyCloudinaryMetrics(): StoredCloudinaryMetrics {
  return {
    activeStorageBytes: 0,
    totalUploadedBytes: 0,
    totalUploadedOriginalBytes: 0,
    totalUploadedFiles: 0,
    totalDeletedFiles: 0,
    totalDeletedBytes: 0,
    totalBandwidthBytes: 0,
    totalTransformations: 0,
    totalDownloads: 0,
    monthly: {},
  };
}

function createEmptyMetricsStore(nowIso = new Date().toISOString()): CumulativeMetricsStore {
  return {
    version: 1,
    startedAt: nowIso,
    updatedAt: nowIso,
    sessionsRecorded: 0,
    firestore: {
      totals: {
        reads: 0,
        writes: 0,
        deletes: 0,
        cacheHits: 0,
        dedupedRequests: 0,
        skippedNoOpWrites: 0,
      },
      byFeature: {},
      byOperation: {},
      daily: {},
    },
    compression: {
      totalFiles: 0,
      imageFiles: 0,
      documentFiles: 0,
      totalOriginalBytes: 0,
      totalCompressedBytes: 0,
      totalSavedBytes: 0,
      imageOriginalBytes: 0,
      imageCompressedBytes: 0,
      imageSavedBytes: 0,
      documentOriginalBytes: 0,
      documentCompressedBytes: 0,
      documentSavedBytes: 0,
      recentUploads: [],
    },
    cloudinary: createEmptyCloudinaryMetrics(),
  };
}

function sanitizeNonNegativeInt(val: unknown, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.min(max, Math.max(0, Math.floor(val)));
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function loadMetricsStoreSync(): CumulativeMetricsStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(TELEMETRY_FILE_PATH)) {
      const initial = createEmptyMetricsStore();
      fs.writeFileSync(TELEMETRY_FILE_PATH, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = fs.readFileSync(TELEMETRY_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<CumulativeMetricsStore>;
    const base = createEmptyMetricsStore(
      typeof parsed.startedAt === 'string' && parsed.startedAt ? parsed.startedAt : undefined,
    );
    return {
      ...base,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : base.updatedAt,
      sessionsRecorded: sanitizeNonNegativeInt(parsed.sessionsRecorded, 1_000_000_000),
      firestore: {
        totals: {
          reads: sanitizeNonNegativeInt(parsed.firestore?.totals?.reads, 1_000_000_000),
          writes: sanitizeNonNegativeInt(parsed.firestore?.totals?.writes, 1_000_000_000),
          deletes: sanitizeNonNegativeInt(parsed.firestore?.totals?.deletes, 1_000_000_000),
          cacheHits: sanitizeNonNegativeInt(parsed.firestore?.totals?.cacheHits, 1_000_000_000),
          dedupedRequests: sanitizeNonNegativeInt(
            parsed.firestore?.totals?.dedupedRequests,
            1_000_000_000,
          ),
          skippedNoOpWrites: sanitizeNonNegativeInt(
            parsed.firestore?.totals?.skippedNoOpWrites,
            1_000_000_000,
          ),
        },
        byFeature: (() => {
          const raw = parsed.firestore?.byFeature;
          const sanitized: Record<string, StoredFeatureUsage> = {};
          if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            for (const [k, v] of Object.entries(raw)) {
              if (!ALLOWED_FEATURE_AREAS.has(k) || !v || typeof v !== 'object') continue;
              sanitized[k] = v as StoredFeatureUsage;
            }
          }
          return sanitized;
        })(),
        byOperation: (() => {
          const raw = parsed.firestore?.byOperation;
          const sanitized: Record<string, StoredOperationUsage> = {};
          if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            for (const [k, v] of Object.entries(raw)) {
              if (
                k === '__proto__' ||
                k === 'constructor' ||
                k === 'prototype' ||
                !v ||
                typeof v !== 'object'
              ) {
                continue;
              }
              sanitized[k] = v as StoredOperationUsage;
            }
          }
          return sanitized;
        })(),
        daily: (() => {
          const rawDaily = parsed.firestore?.daily;
          const sanitized: Record<string, StoredDailyBucket> = {};
          if (rawDaily && typeof rawDaily === 'object') {
            for (const [k, v] of Object.entries(rawDaily)) {
              if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue;
              const rec = v as Partial<StoredDailyBucket>;
              sanitized[k] = {
                date: k,
                reads: sanitizeNonNegativeInt(rec.reads, 1_000_000_000),
                writes: sanitizeNonNegativeInt(rec.writes, 1_000_000_000),
                deletes: sanitizeNonNegativeInt(rec.deletes, 1_000_000_000),
                cacheHits: sanitizeNonNegativeInt(rec.cacheHits, 1_000_000_000),
                filesCompressed: sanitizeNonNegativeInt(rec.filesCompressed, 1_000_000_000),
                bytesSaved: sanitizeNonNegativeInt(rec.bytesSaved, Number.MAX_SAFE_INTEGER),
              };
            }
          }
          return sanitized;
        })(),
      },
      compression: {
        totalFiles: sanitizeNonNegativeInt(parsed.compression?.totalFiles, 1_000_000_000),
        imageFiles: sanitizeNonNegativeInt(parsed.compression?.imageFiles, 1_000_000_000),
        documentFiles: sanitizeNonNegativeInt(parsed.compression?.documentFiles, 1_000_000_000),
        totalOriginalBytes: sanitizeNonNegativeInt(
          parsed.compression?.totalOriginalBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        totalCompressedBytes: sanitizeNonNegativeInt(
          parsed.compression?.totalCompressedBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        totalSavedBytes: sanitizeNonNegativeInt(
          parsed.compression?.totalSavedBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        imageOriginalBytes: sanitizeNonNegativeInt(
          parsed.compression?.imageOriginalBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        imageCompressedBytes: sanitizeNonNegativeInt(
          parsed.compression?.imageCompressedBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        imageSavedBytes: sanitizeNonNegativeInt(
          parsed.compression?.imageSavedBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        documentOriginalBytes: sanitizeNonNegativeInt(
          parsed.compression?.documentOriginalBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        documentCompressedBytes: sanitizeNonNegativeInt(
          parsed.compression?.documentCompressedBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        documentSavedBytes: sanitizeNonNegativeInt(
          parsed.compression?.documentSavedBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        recentUploads: Array.isArray(parsed.compression?.recentUploads)
          ? parsed.compression.recentUploads.slice(0, 100)
          : [],
      },
      cloudinary: {
        activeStorageBytes: sanitizeNonNegativeInt(
          parsed.cloudinary?.activeStorageBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        totalUploadedBytes: sanitizeNonNegativeInt(
          parsed.cloudinary?.totalUploadedBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        totalUploadedOriginalBytes: sanitizeNonNegativeInt(
          parsed.cloudinary?.totalUploadedOriginalBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        totalUploadedFiles: sanitizeNonNegativeInt(
          parsed.cloudinary?.totalUploadedFiles,
          1_000_000_000,
        ),
        totalDeletedFiles: sanitizeNonNegativeInt(
          parsed.cloudinary?.totalDeletedFiles,
          1_000_000_000,
        ),
        totalDeletedBytes: sanitizeNonNegativeInt(
          parsed.cloudinary?.totalDeletedBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        totalBandwidthBytes: sanitizeNonNegativeInt(
          parsed.cloudinary?.totalBandwidthBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        totalTransformations: sanitizeNonNegativeInt(
          parsed.cloudinary?.totalTransformations,
          1_000_000_000,
        ),
        totalDownloads: sanitizeNonNegativeInt(
          parsed.cloudinary?.totalDownloads,
          1_000_000_000,
        ),
        monthly: (() => {
          const raw = parsed.cloudinary?.monthly;
          const sanitized: Record<string, StoredCloudinaryMonthlyBucket> = {};
          if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            for (const [k, v] of Object.entries(raw)) {
              if (!/^\d{4}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue;
              sanitized[k] = v as StoredCloudinaryMonthlyBucket;
            }
          }
          return sanitized;
        })(),
      },
    };
  } catch {
    return createEmptyMetricsStore();
  }
}

let metricsStore: CumulativeMetricsStore = loadMetricsStoreSync();
let writeChain: Promise<void> = Promise.resolve();

function persistMetricsStoreAsync(): Promise<void> {
  const snapshotJson = JSON.stringify(metricsStore, null, 2);
  const tmpPath = `${TELEMETRY_FILE_PATH}.tmp`;
  writeChain = writeChain
    .then(async () => {
      await fsp.mkdir(DATA_DIR, { recursive: true });
      await fsp.writeFile(tmpPath, snapshotJson, 'utf8');
      await fsp.rename(tmpPath, TELEMETRY_FILE_PATH);
    })
    .catch((err) => {
      console.error('Gagal menyimpan data/app-usage-metrics.json:', err);
    });
  return writeChain;
}

function getTodayDateKey(): string {
  // WIB (UTC+7) friendly local calendar date for school reports
  const wibMs = Date.now() + 7 * 60 * 60 * 1000;
  return new Date(wibMs).toISOString().slice(0, 10);
}

function getCurrentMonthKey(): string {
  return getTodayDateKey().slice(0, 7);
}

function getOrCreateDailyBucket(dateKey: string): StoredDailyBucket {
  let bucket = metricsStore.firestore.daily[dateKey];
  if (!bucket) {
    bucket = {
      date: dateKey,
      reads: 0,
      writes: 0,
      deletes: 0,
      cacheHits: 0,
      filesCompressed: 0,
      bytesSaved: 0,
    };
    metricsStore.firestore.daily[dateKey] = bucket;
  }
  return bucket;
}

function getOrCreateCloudinaryMonthBucket(monthKey: string): StoredCloudinaryMonthlyBucket {
  let bucket = metricsStore.cloudinary.monthly[monthKey];
  if (!bucket) {
    bucket = {
      month: monthKey,
      uploadedBytes: 0,
      originalBytes: 0,
      bandwidthBytes: 0,
      transformations: 0,
      uploads: 0,
      downloads: 0,
    };
    metricsStore.cloudinary.monthly[monthKey] = bucket;
  }
  return bucket;
}

function pruneMetricsStoreMaps(): void {
  const dailyKeys = Object.keys(metricsStore.firestore.daily).sort();
  if (dailyKeys.length > 365) {
    for (const oldKey of dailyKeys.slice(0, dailyKeys.length - 365)) {
      delete metricsStore.firestore.daily[oldKey];
    }
  }

  const monthKeys = Object.keys(metricsStore.cloudinary.monthly).sort();
  if (monthKeys.length > 24) {
    for (const oldKey of monthKeys.slice(0, monthKeys.length - 24)) {
      delete metricsStore.cloudinary.monthly[oldKey];
    }
  }

  const opEntries = Object.entries(metricsStore.firestore.byOperation);
  if (opEntries.length > 120) {
    opEntries
      .sort(
        (a, b) =>
          b[1].reads + b[1].writes + b[1].deletes - (a[1].reads + a[1].writes + a[1].deletes) ||
          b[1].calls - a[1].calls,
      )
      .slice(120)
      .forEach(([k]) => {
        delete metricsStore.firestore.byOperation[k];
      });
  }

  if (metricsStore.compression.recentUploads.length > 100) {
    metricsStore.compression.recentUploads.length = 100;
  }
}

// Per-UID light rate limiter for telemetry ingestion (prevents accidental flood)
const lastTelemetryPostByUid = new Map<string, number>();
const lastCloudinaryUploadByUid = new Map<string, number>();
const sharedAssetRateByIp = new Map<string, { windowStart: number; count: number }>();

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

const LIVE_CLOUDINARY_CACHE_TTL_MS = 60_000;
const LIVE_CLOUDINARY_FORCE_COOLDOWN_MS = 5_000;
let liveCloudinaryUsageCache: {
  snapshot: LiveCloudinaryUsageSnapshot;
  fetchedAt: number;
} | null = null;
let liveCloudinaryUsageInFlight: Promise<LiveCloudinaryUsageSnapshot | null> | null = null;

function invalidateLiveCloudinaryUsageCache(): void {
  liveCloudinaryUsageCache = null;
}

function toFiniteNonNegative(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

async function scanSiakadCloudinaryResources(
  resourceType: 'image' | 'raw',
  deliveryType: 'authenticated' | 'upload' = 'authenticated',
  prefix = 'siakad-docs/',
): Promise<{ count: number; bytes: number; truncated: boolean }> {
  let count = 0;
  let bytes = 0;
  let nextCursor: string | undefined;
  let pages = 0;
  const maxPages = 3; // Up to 1,500 files per resource type

  while (pages < maxPages) {
    pages += 1;
    const res = (await cloudinary.api.resources({
      resource_type: resourceType,
      type: deliveryType,
      prefix,
      max_results: 500,
      ...(nextCursor ? { next_cursor: nextCursor } : {}),
    })) as {
      resources?: Array<{ bytes?: unknown }>;
      next_cursor?: string;
    };

    const items = Array.isArray(res?.resources) ? res.resources : [];
    for (const item of items) {
      count += 1;
      bytes += toFiniteNonNegative(item?.bytes);
    }

    if (typeof res?.next_cursor === 'string' && res.next_cursor) {
      nextCursor = res.next_cursor;
    } else {
      nextCursor = undefined;
      break;
    }
  }

  return { count, bytes, truncated: Boolean(nextCursor) };
}

async function fetchLiveCloudinaryUsageSnapshot(
  forceRefresh = false,
): Promise<LiveCloudinaryUsageSnapshot | null> {
  if (!CLOUDINARY_CFG.configured) return null;

  const now = Date.now();
  if (liveCloudinaryUsageCache) {
    const age = now - liveCloudinaryUsageCache.fetchedAt;
    if (!forceRefresh && age < LIVE_CLOUDINARY_CACHE_TTL_MS) {
      return liveCloudinaryUsageCache.snapshot;
    }
    if (forceRefresh && age < LIVE_CLOUDINARY_FORCE_COOLDOWN_MS) {
      return liveCloudinaryUsageCache.snapshot;
    }
  }

  if (liveCloudinaryUsageInFlight) {
    return liveCloudinaryUsageInFlight;
  }

  liveCloudinaryUsageInFlight = (async () => {
    try {
      const [usageRes, imgRes, rawRes, excelTplRes, avatarRes] = await Promise.allSettled([
        cloudinary.api.usage() as Promise<Record<string, unknown>>,
        scanSiakadCloudinaryResources('image', 'authenticated', 'siakad-docs/'),
        scanSiakadCloudinaryResources('raw', 'authenticated', 'siakad-docs/'),
        scanSiakadCloudinaryResources('raw', 'authenticated', 'siakad-excel-templates/'),
        scanSiakadCloudinaryResources('image', 'upload', 'siakad-avatars/'),
      ]);

      const usage = usageRes.status === 'fulfilled' ? usageRes.value : null;
      const img =
        imgRes.status === 'fulfilled'
          ? imgRes.value
          : { count: 0, bytes: 0, truncated: false };
      const raw =
        rawRes.status === 'fulfilled'
          ? rawRes.value
          : { count: 0, bytes: 0, truncated: false };
      const excelTpls =
        excelTplRes.status === 'fulfilled'
          ? excelTplRes.value
          : { count: 0, bytes: 0, truncated: false };
      const avatars =
        avatarRes.status === 'fulfilled'
          ? avatarRes.value
          : { count: 0, bytes: 0, truncated: false };

      if (
        !usage &&
        imgRes.status === 'rejected' &&
        rawRes.status === 'rejected' &&
        excelTplRes.status === 'rejected' &&
        avatarRes.status === 'rejected'
      ) {
        return liveCloudinaryUsageCache?.snapshot || null;
      }

      const creditsObj = (usage?.credits || {}) as Record<string, unknown>;
      const storageObj = (usage?.storage || {}) as Record<string, unknown>;
      const bandwidthObj = (usage?.bandwidth || {}) as Record<string, unknown>;
      const transformObj = (usage?.transformations || {}) as Record<string, unknown>;
      const objectsObj = (usage?.objects || {}) as Record<string, unknown>;

      const totalRawCount = raw.count + excelTpls.count;
      const totalRawBytes = raw.bytes + excelTpls.bytes;
      const siakadTotalFiles = img.count + totalRawCount + avatars.count;
      const siakadTotalBytes = img.bytes + totalRawBytes + avatars.bytes;
      const accountStorageBytes = toFiniteNonNegative(storageObj.usage);

      const snapshot: LiveCloudinaryUsageSnapshot = {
        synced: true,
        syncedAt: new Date().toISOString(),
        plan: sanitizeText(usage?.plan, 40) || 'Free',
        lastUpdated: sanitizeText(usage?.last_updated, 40) || '',
        creditsLimit: toFiniteNonNegative(creditsObj.limit) || CLOUDINARY_FREE_TIER_SPEC.monthlyCreditsLimit,
        creditsUsage: toFiniteNonNegative(creditsObj.usage),
        creditsUsedPercent: toFiniteNonNegative(creditsObj.used_percent),
        accountStorageBytes,
        accountStorageCredits: toFiniteNonNegative(storageObj.credits_usage),
        accountBandwidthBytes: toFiniteNonNegative(bandwidthObj.usage),
        accountBandwidthCredits: toFiniteNonNegative(bandwidthObj.credits_usage),
        accountTransformations: toFiniteNonNegative(transformObj.usage),
        accountTransformCredits: toFiniteNonNegative(transformObj.credits_usage),
        accountResourcesCount: toFiniteNonNegative(usage?.resources),
        accountObjectsCount: toFiniteNonNegative(objectsObj.usage),
        accountRequestsCount: toFiniteNonNegative(usage?.requests),
        siakadTotalFiles,
        siakadTotalBytes,
        siakadImageCount: img.count,
        siakadImageBytes: img.bytes,
        siakadDocumentCount: totalRawCount,
        siakadDocumentBytes: totalRawBytes,
        inventoryTruncated: img.truncated || raw.truncated || excelTpls.truncated,
      };

      // Keep local mirror aligned with actual live storage even after ephemeral Render restarts
      const accurateActiveBytes = Math.max(accountStorageBytes, siakadTotalBytes);
      if (accurateActiveBytes !== metricsStore.cloudinary.activeStorageBytes) {
        metricsStore.cloudinary.activeStorageBytes = accurateActiveBytes;
      }

      liveCloudinaryUsageCache = { snapshot, fetchedAt: Date.now() };
      return snapshot;
    } catch (err) {
      console.error('Cloudinary live usage sync error:', err);
      return liveCloudinaryUsageCache?.snapshot || null;
    } finally {
      liveCloudinaryUsageInFlight = null;
    }
  })();

  return liveCloudinaryUsageInFlight;
}

function buildAdminMetricsResponse(liveUsage: LiveCloudinaryUsageSnapshot | null = null) {
  const byFeature = Object.values(metricsStore.firestore.byFeature).sort(
    (a, b) =>
      b.reads + b.writes + b.deletes - (a.reads + a.writes + a.deletes) ||
      b.lastActivityAt - a.lastActivityAt,
  );
  const byOperation = Object.values(metricsStore.firestore.byOperation)
    .sort(
      (a, b) =>
        b.reads + b.writes + b.deletes - (a.reads + a.writes + a.deletes) ||
        b.calls - a.calls,
    )
    .slice(0, 25);
  const dailySeries = Object.values(metricsStore.firestore.daily)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-30);

  const currentMonthKey = getCurrentMonthKey();
  const currentMonthBucket = metricsStore.cloudinary.monthly[currentMonthKey] || {
    month: currentMonthKey,
    uploadedBytes: 0,
    originalBytes: 0,
    bandwidthBytes: 0,
    transformations: 0,
    uploads: 0,
    downloads: 0,
  };

  const effectiveActiveStorageBytes = liveUsage
    ? Math.max(liveUsage.accountStorageBytes, liveUsage.siakadTotalBytes)
    : metricsStore.cloudinary.activeStorageBytes;

  return {
    version: metricsStore.version,
    storagePath: 'data/app-usage-metrics.json',
    projectId: FIREBASE_TARGET.projectId,
    databaseId: FIREBASE_TARGET.databaseId,
    startedAt: metricsStore.startedAt,
    updatedAt: metricsStore.updatedAt,
    sessionsRecorded: metricsStore.sessionsRecorded,
    firestore: {
      totals: {
        ...metricsStore.firestore.totals,
        totalNetworkOps:
          metricsStore.firestore.totals.reads +
          metricsStore.firestore.totals.writes +
          metricsStore.firestore.totals.deletes,
      },
      byFeature,
      byOperation,
      dailySeries,
    },
    compression: {
      ...metricsStore.compression,
      recentUploads: metricsStore.compression.recentUploads.slice(0, 50),
    },
    cloudinary: {
      configured: CLOUDINARY_CFG.configured,
      cloudName: CLOUDINARY_CFG.configured ? CLOUDINARY_CFG.cloudName : '',
      freeTierSpec: CLOUDINARY_FREE_TIER_SPEC,
      currentMonthKey,
      currentMonth: currentMonthBucket,
      liveUsage,
      metrics: {
        activeStorageBytes: effectiveActiveStorageBytes,
        totalUploadedBytes: metricsStore.cloudinary.totalUploadedBytes,
        totalUploadedOriginalBytes: metricsStore.cloudinary.totalUploadedOriginalBytes,
        totalUploadedFiles: metricsStore.cloudinary.totalUploadedFiles,
        totalDeletedFiles: metricsStore.cloudinary.totalDeletedFiles,
        totalDeletedBytes: metricsStore.cloudinary.totalDeletedBytes,
        totalBandwidthBytes: metricsStore.cloudinary.totalBandwidthBytes,
        totalTransformations: metricsStore.cloudinary.totalTransformations,
        totalDownloads: metricsStore.cloudinary.totalDownloads,
      },
    },
  };
}

// ==================== CLOUDINARY PRIVATE ASSET HELPERS ====================

function encodeContentDisposition(
  disposition: 'inline' | 'attachment',
  fileName: string,
): string {
  const cleanName = sanitizeText(fileName, 160).replace(/["\\/\r\n]/g, '_') || 'dokumen';
  const asciiFallback = cleanName.replace(/[^\x20-\x7E]/g, '_') || 'dokumen';
  const utf8Encoded = encodeURIComponent(cleanName);
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
}

function resolveSafeDocumentExtAndMime(fileName: string): { ext: string; mime: string } | null {
  const clean = sanitizeText(fileName, 160);
  const match = /\.([a-zA-Z0-9]+)$/.exec(clean);
  const ext = match ? match[1].toLowerCase() : '';
  if (!ext || !SAFE_DOC_MIME_BY_EXT[ext]) return null;
  return { ext, mime: SAFE_DOC_MIME_BY_EXT[ext] };
}

const MAX_AVATAR_UPLOAD_BYTES = 512 * 1024; // 512 KB compressed avatar limit

// Bounded in-memory LRU buffer cache for Cloudinary assets (makes repeat proxy fetches <2ms)
const ASSET_BUFFER_CACHE_MAX_TOTAL_BYTES = 24 * 1024 * 1024; // 24 MB
const ASSET_BUFFER_CACHE_MAX_ITEM_BYTES = 5.5 * 1024 * 1024; // 5.5 MB per file (supports Excel templates)
const ASSET_BUFFER_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const cloudinaryAssetBufferCache = new Map<
  string,
  { buffer: Buffer; expiresAt: number }
>();
let cloudinaryAssetBufferCacheBytes = 0;

function getAssetBufferCacheKey(params: {
  publicId: string;
  resourceType: 'image' | 'raw';
  version?: number;
}): string {
  return `${params.resourceType}:${params.publicId}:v${params.version || 0}`;
}

function getCachedCloudinaryBuffer(key: string): Buffer | null {
  const entry = cloudinaryAssetBufferCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cloudinaryAssetBufferCache.delete(key);
    cloudinaryAssetBufferCacheBytes = Math.max(
      0,
      cloudinaryAssetBufferCacheBytes - entry.buffer.byteLength,
    );
    return null;
  }
  // Refresh LRU recency
  cloudinaryAssetBufferCache.delete(key);
  cloudinaryAssetBufferCache.set(key, entry);
  return entry.buffer;
}

function putCachedCloudinaryBuffer(key: string, buffer: Buffer): void {
  if (buffer.byteLength <= 0 || buffer.byteLength > ASSET_BUFFER_CACHE_MAX_ITEM_BYTES) {
    return;
  }
  const existing = cloudinaryAssetBufferCache.get(key);
  if (existing) {
    cloudinaryAssetBufferCacheBytes = Math.max(
      0,
      cloudinaryAssetBufferCacheBytes - existing.buffer.byteLength,
    );
    cloudinaryAssetBufferCache.delete(key);
  }
  while (
    cloudinaryAssetBufferCacheBytes + buffer.byteLength > ASSET_BUFFER_CACHE_MAX_TOTAL_BYTES &&
    cloudinaryAssetBufferCache.size > 0
  ) {
    const oldestKey = cloudinaryAssetBufferCache.keys().next().value;
    if (!oldestKey) break;
    const oldestVal = cloudinaryAssetBufferCache.get(oldestKey);
    cloudinaryAssetBufferCache.delete(oldestKey);
    if (oldestVal) {
      cloudinaryAssetBufferCacheBytes = Math.max(
        0,
        cloudinaryAssetBufferCacheBytes - oldestVal.buffer.byteLength,
      );
    }
  }
  cloudinaryAssetBufferCache.set(key, {
    buffer,
    expiresAt: Date.now() + ASSET_BUFFER_CACHE_TTL_MS,
  });
  cloudinaryAssetBufferCacheBytes += buffer.byteLength;
}

function evictCachedCloudinaryBuffersByPublicId(publicId: string): void {
  for (const [key, entry] of cloudinaryAssetBufferCache.entries()) {
    if (key.includes(`:${publicId}:`)) {
      cloudinaryAssetBufferCache.delete(key);
      cloudinaryAssetBufferCacheBytes = Math.max(
        0,
        cloudinaryAssetBufferCacheBytes - entry.buffer.byteLength,
      );
    }
  }
}

function isValidImageMagicBytes(buf: Buffer): boolean {
  if (buf.byteLength < 12) return false;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return true;
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return true;
  }
  return false;
}

function isValidXlsxZipMagicBytes(buf: Buffer): boolean {
  if (buf.byteLength < 4) return false;
  // Standard OOXML .xlsx is a ZIP archive starting with PK\x03\x04
  return buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}

const MAX_UPLOAD_GUNZIP_BYTES = 10 * 1024 * 1024; // 10 MB decompression bomb guard

function isValidDocumentMagicBytes(
  rawBuf: Buffer,
  ext: string,
  encoding: 'gzip' | 'none',
): boolean {
  if (rawBuf.byteLength <= 0) return false;
  let contentBuf = rawBuf;
  if (encoding === 'gzip') {
    if (rawBuf.byteLength < 10 || rawBuf[0] !== 0x1f || rawBuf[1] !== 0x8b) {
      return false;
    }
    try {
      contentBuf = zlib.gunzipSync(rawBuf, { maxOutputLength: MAX_UPLOAD_GUNZIP_BYTES });
    } catch {
      return false;
    }
  }
  if (contentBuf.byteLength <= 0) return false;

  const lowerExt = ext.toLowerCase();
  if (lowerExt === 'pdf') {
    const head = contentBuf.subarray(0, 16).toString('latin1');
    return head.includes('%PDF-');
  }
  if (['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'].includes(lowerExt)) {
    return (
      contentBuf.byteLength >= 4 &&
      contentBuf[0] === 0x50 &&
      contentBuf[1] === 0x4b &&
      (contentBuf[2] === 0x03 || contentBuf[2] === 0x05) &&
      (contentBuf[3] === 0x04 || contentBuf[3] === 0x06)
    );
  }
  if (['doc', 'xls', 'ppt'].includes(lowerExt)) {
    const isOle2 =
      contentBuf.byteLength >= 8 &&
      contentBuf[0] === 0xd0 &&
      contentBuf[1] === 0xcf &&
      contentBuf[2] === 0x11 &&
      contentBuf[3] === 0xe0 &&
      contentBuf[4] === 0xa1 &&
      contentBuf[5] === 0xb1 &&
      contentBuf[6] === 0x1a &&
      contentBuf[7] === 0xe1;
    const isZip =
      contentBuf.byteLength >= 4 &&
      contentBuf[0] === 0x50 &&
      contentBuf[1] === 0x4b &&
      contentBuf[2] === 0x03 &&
      contentBuf[3] === 0x04;
    const isRtf =
      lowerExt === 'doc' &&
      contentBuf.subarray(0, 8).toString('latin1').startsWith('{\\rtf');
    return isOle2 || isZip || isRtf;
  }
  if (lowerExt === 'rtf') {
    return contentBuf.subarray(0, 10).toString('latin1').trimStart().startsWith('{\\rtf');
  }
  if (lowerExt === 'txt' || lowerExt === 'csv') {
    const inspectLen = Math.min(contentBuf.byteLength, 512);
    for (let i = 0; i < inspectLen; i += 1) {
      if (contentBuf[i] === 0x00) return false;
    }
    return true;
  }
  return false;
}

function isSafeScopedCloudinaryPublicId(publicId: string, requiredPrefix: string): boolean {
  return (
    Boolean(publicId) &&
    CLOUDINARY_PUBLIC_ID_RE.test(publicId) &&
    !publicId.includes('..') &&
    publicId.startsWith(requiredPrefix)
  );
}

function computeUserAvatarPrefix(uid: string): string {
  const uidHash = crypto.createHash('sha256').update(uid).digest('hex').slice(0, 20);
  return `siakad-avatars/${uidHash}/`;
}

function uploadBufferToCloudinaryPrivate(params: {
  buffer: Buffer;
  publicId: string;
  resourceType: 'image' | 'raw';
}): Promise<{ publicId: string; version: number; format: string; bytes: number }> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: params.resourceType,
        type: 'authenticated',
        public_id: params.publicId,
        overwrite: true,
        invalidate: true,
        use_filename: false,
        unique_filename: false,
      },
      (err, result) => {
        if (err || !result) {
          reject(err || new Error('Cloudinary upload failed.'));
          return;
        }
        resolve({
          publicId: String(result.public_id || params.publicId),
          version: Number(result.version) || 0,
          format: String(result.format || ''),
          bytes: Number(result.bytes) || params.buffer.byteLength,
        });
      },
    );
    stream.end(params.buffer);
  });
}

function uploadProfilePhotoBufferToCloudinary(params: {
  buffer: Buffer;
  publicId: string;
}): Promise<{ publicId: string; version: number; format: string; bytes: number; url: string }> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: 'image',
        type: 'upload',
        public_id: params.publicId,
        format: 'webp',
        overwrite: true,
        invalidate: true,
        use_filename: false,
        unique_filename: false,
        transformation: [
          {
            width: 320,
            height: 320,
            crop: 'fill',
            gravity: 'face',
            quality: 'auto:good',
          },
        ],
      },
      (err, result) => {
        if (err || !result) {
          reject(err || new Error('Cloudinary avatar upload failed.'));
          return;
        }
        const publicId = String(result.public_id || params.publicId);
        const version = Number(result.version) || 0;
        const format = String(result.format || 'webp');
        const canonicalUrl = cloudinary.url(publicId, {
          resource_type: 'image',
          type: 'upload',
          secure: true,
          ...(version > 0 ? { version } : {}),
          format,
        });
        resolve({
          publicId,
          version,
          format,
          bytes: Number(result.bytes) || params.buffer.byteLength,
          url: canonicalUrl,
        });
      },
    );
    stream.end(params.buffer);
  });
}

function buildSignedCloudinaryCdnUrl(params: {
  publicId: string;
  resourceType: 'image' | 'raw';
  format?: string;
  version?: number;
  optimizeImage?: boolean;
}): string {
  if (!CLOUDINARY_PUBLIC_ID_RE.test(params.publicId) || params.publicId.includes('..')) {
    throw new Error('Public ID Cloudinary tidak valid.');
  }
  const url = cloudinary.url(params.publicId, {
    resource_type: params.resourceType,
    type: 'authenticated',
    sign_url: true,
    secure: true,
    ...(params.version && params.version > 0 ? { version: params.version } : {}),
    ...(params.resourceType === 'image'
      ? {
          ...(params.format && !params.optimizeImage ? { format: params.format } : {}),
          ...(params.optimizeImage
            ? {
                transformation: [
                  {
                    width: 1600,
                    crop: 'limit',
                    fetch_format: 'auto',
                    quality: 'auto:good',
                  },
                ],
              }
            : {}),
        }
      : {}),
  });
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') {
    throw new Error('URL CDN Cloudinary tidak valid.');
  }
  return url;
}

async function fetchPrivateCloudinaryBuffer(params: {
  publicId: string;
  resourceType: 'image' | 'raw';
  format?: string;
  version?: number;
}): Promise<Buffer> {
  if (!CLOUDINARY_PUBLIC_ID_RE.test(params.publicId) || params.publicId.includes('..')) {
    throw new Error('Public ID Cloudinary tidak valid.');
  }

  const cacheKey = getAssetBufferCacheKey(params);
  const cached = getCachedCloudinaryBuffer(cacheKey);
  if (cached) {
    return cached;
  }

  const MAX_CLOUDINARY_FETCH_BYTES = 10 * 1024 * 1024; // 10 MB safety cap

  // Primary: fast global edge CDN (res.cloudinary.com) with signed authenticated delivery
  let upstream: globalThis.Response | null = null;
  try {
    const cdnUrl = buildSignedCloudinaryCdnUrl({
      publicId: params.publicId,
      resourceType: params.resourceType,
      format: params.format,
      version: params.version,
      optimizeImage: false,
    });
    upstream = await fetch(cdnUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    upstream = null;
  }

  // Fallback: signed api.cloudinary.com private download endpoint if edge CDN rejects
  if (!upstream || !upstream.ok) {
    const expiresAt = Math.floor(Date.now() / 1000) + 120;
    const formatArg = params.resourceType === 'raw' ? '' : params.format || 'webp';
    const signedDownloadUrl = cloudinary.utils.private_download_url(params.publicId, formatArg, {
      resource_type: params.resourceType,
      type: 'authenticated',
      expires_at: expiresAt,
    });

    // Strict SSRF host guard: must hit official Cloudinary endpoints only
    const parsedFallback = new URL(signedDownloadUrl);
    if (parsedFallback.protocol !== 'https:' || parsedFallback.hostname !== 'api.cloudinary.com') {
      throw new Error('URL unduhan Cloudinary tidak valid.');
    }

    upstream = await fetch(signedDownloadUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    });
  }

  if (!upstream.ok) {
    throw new Error(`Cloudinary menolak permintaan aset (HTTP ${upstream.status}).`);
  }

  const contentLengthHeader = Number(upstream.headers.get('content-length') || '0');
  if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_CLOUDINARY_FETCH_BYTES) {
    throw new Error('Ukuran aset Cloudinary melebihi batas aman server.');
  }

  const arrBuf = await upstream.arrayBuffer();
  if (arrBuf.byteLength > MAX_CLOUDINARY_FETCH_BYTES) {
    throw new Error('Ukuran aset Cloudinary melebihi batas aman server.');
  }
  const buf = Buffer.from(arrBuf);
  putCachedCloudinaryBuffer(cacheKey, buf);
  return buf;
}

function recordCloudinaryBandwidthUsage(bytes: number): void {
  const safeBytes = sanitizeNonNegativeInt(bytes, 20_000_000);
  if (safeBytes <= 0) return;
  const monthKey = getCurrentMonthKey();
  const bucket = getOrCreateCloudinaryMonthBucket(monthKey);
  metricsStore.cloudinary.totalBandwidthBytes += safeBytes;
  metricsStore.cloudinary.totalDownloads += 1;
  bucket.bandwidthBytes += safeBytes;
  bucket.downloads += 1;
  metricsStore.updatedAt = new Date().toISOString();
  pruneMetricsStoreMaps();
  void persistMetricsStoreAsync();
}

function maybeDecompressGzipBuffer(
  rawBuffer: Buffer,
  encodingHint: string,
): { buffer: Buffer; decompressed: boolean } {
  const hasGzipMagic =
    rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b;
  if (encodingHint === 'gzip' || hasGzipMagic) {
    const out = zlib.gunzipSync(rawBuffer, {
      maxOutputLength: MAX_GUNZIP_OUTPUT_BYTES,
    });
    return { buffer: out, decompressed: true };
  }
  return { buffer: rawBuffer, decompressed: false };
}

// ==================== AUTH HELPER FOR EXPRESS ROUTES ====================

async function authenticateBearerUser(
  req: Request,
  res: Response,
): Promise<VerifiedFirebaseUser | null> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autentikasi diperlukan untuk mengakses endpoint ini.' });
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 8192) {
    res.status(401).json({ error: 'Token autentikasi tidak valid.' });
    return null;
  }
  try {
    return await verifyFirebaseIdToken(token);
  } catch {
    res.status(401).json({
      error: 'Sesi login tidak valid atau telah kedaluwarsa. Silakan muat ulang halaman.',
    });
    return null;
  }
}

// ==================== EXPRESS APP SETUP ====================

const CNAME_HOSTNAME_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function normalizeAllowedOrigin(raw: string): string | null {
  let trimmed = raw
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim()
    .replace(/\/+$/, '');
  if (!trimmed || trimmed === '*' || trimmed.includes('*')) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) && CNAME_HOSTNAME_RE.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function buildAllowedCorsOrigins(): Set<string> {
  const allowed = new Set<string>();

  // 1. Explicit comma-separated ALLOWED_ORIGINS env var (e.g. GitHub Pages & custom domains)
  const rawList = (process.env.ALLOWED_ORIGINS || '').split(',');
  for (const item of rawList) {
    const normalized = normalizeAllowedOrigin(item);
    if (normalized) allowed.add(normalized);
  }

  // 2. Automatically allow custom domain configured in repository CNAME (e.g. https://guru.tahupost.net)
  for (const cnamePath of [path.join(__dirname, 'CNAME'), path.join(__dirname, 'dist', 'CNAME')]) {
    try {
      if (fs.existsSync(cnamePath)) {
        const cnameHost = fs.readFileSync(cnamePath, 'utf8').trim();
        if (CNAME_HOSTNAME_RE.test(cnameHost)) {
          allowed.add(`https://${cnameHost.toLowerCase()}`);
        }
      }
    } catch {
      // Non-fatal
    }
  }

  // 3. Allow own deployment URLs if configured
  for (const envUrl of [process.env.APP_URL, process.env.RENDER_EXTERNAL_URL]) {
    if (envUrl) {
      const normalized = normalizeAllowedOrigin(envUrl);
      if (normalized) allowed.add(normalized);
    }
  }

  return allowed;
}

const ALLOWED_CORS_ORIGINS = buildAllowedCorsOrigins();

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const isProd = process.env.NODE_ENV === 'production';
  const PRODUCTION_CSP = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'self' blob: data: https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://*.web.app https://res.cloudinary.com https://api.github.com https://accounts.google.com",
    "frame-src 'self' blob: https://accounts.google.com https://*.firebaseapp.com https://*.web.app https://apis.google.com",
    "worker-src 'self' blob:",
    "media-src 'self' blob: https://res.cloudinary.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
  ].join('; ');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    const forwardedProto = typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim().toLowerCase()
      : '';
    if (isProd && (req.secure || forwardedProto === 'https')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (isProd && !req.path.startsWith('/api/')) {
      res.setHeader('Content-Security-Policy', PRODUCTION_CSP);
    }
    next();
  });

  // Bounded global API rate limiter (protects all /api/* routes from abuse and DoS)
  const GLOBAL_API_WINDOW_MS = 60_000;
  const GLOBAL_API_MAX_REQUESTS = 300;
  const globalApiRateByIp = new Map<string, { windowStart: number; count: number }>();

  app.use('/api', (req, res, next) => {
    if (req.method === 'OPTIONS') {
      next();
      return;
    }
    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 80);
    const now = Date.now();
    const limit = req.path === '/health' ? 120 : GLOBAL_API_MAX_REQUESTS;
    const key = req.path === '/health' ? `health:${clientIp}` : `api:${clientIp}`;
    const entry = globalApiRateByIp.get(key);
    if (!entry || now - entry.windowStart > GLOBAL_API_WINDOW_MS) {
      globalApiRateByIp.set(key, { windowStart: now, count: 1 });
    } else if (entry.count >= limit) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({ error: 'Terlalu banyak permintaan ke server. Silakan coba lagi sebentar.' });
      return;
    } else {
      entry.count += 1;
    }
    if (globalApiRateByIp.size > 2000) {
      for (const [k, v] of globalApiRateByIp.entries()) {
        if (now - v.windowStart > GLOBAL_API_WINDOW_MS) {
          globalApiRateByIp.delete(k);
        }
      }
      while (globalApiRateByIp.size > 2000) {
        const firstKey = globalApiRateByIp.keys().next().value;
        if (!firstKey) break;
        globalApiRateByIp.delete(firstKey);
      }
    }
    next();
  });

  // Strict origin-allowlist CORS middleware for cross-origin frontend (e.g. GitHub Pages -> Render API)
  // Never emits wildcard "*" on authenticated endpoints.
  app.use('/api', (req, res, next) => {
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const isSameOrigin =
      Boolean(originHeader) &&
      (() => {
        try {
          const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
          if (!host) return false;
          const parsed = new URL(originHeader);
          return parsed.host.toLowerCase() === host.toLowerCase();
        } catch {
          return false;
        }
      })();

    const isAllowed =
      Boolean(originHeader) &&
      (isSameOrigin || ALLOWED_CORS_ORIGINS.has(originHeader.toLowerCase()));

    if (originHeader) {
      res.setHeader('Vary', 'Origin');
    }

    if (isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, HEAD, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept');
      res.setHeader(
        'Access-Control-Expose-Headers',
        'X-Decompressed-From-Gzip, Content-Disposition, Content-Type',
      );
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    if (req.method === 'OPTIONS') {
      if (!originHeader || isAllowed) {
        res.status(204).end();
      } else {
        res.status(403).json({
          error:
            'Origin frontend belum terdaftar di ALLOWED_ORIGINS server. Tambahkan domain GitHub Anda pada Environment Variables Render.',
        });
      }
      return;
    }

    next();
  });

  const apiJsonParser = express.json({ limit: '64kb' });

  // Lightweight public health check for Render healthCheckPath & UptimeRobot keep-alive pings
  // Consumes 0 Firestore reads, 0 Cloudinary credits, and never exposes internal config or secrets
  app.head('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).end();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      status: 'ok',
      service: 'siakad-presisi',
      timestamp: new Date().toISOString(),
    });
  });

  // Authenticated staff telemetry flush endpoint -> persists accumulatively into data/app-usage-metrics.json
  app.post('/api/telemetry/usage', apiJsonParser, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const verifiedUser = await authenticateBearerUser(req, res);
    if (!verifiedUser) return;

    if (!(await verifyServerActiveStaff(verifiedUser))) {
      res.status(403).json({ error: 'Hanya akun staf aktif yang dapat mengirim telemetri.' });
      return;
    }

    const now = Date.now();
    const prevPost = lastTelemetryPostByUid.get(verifiedUser.uid) || 0;
    if (now - prevPost < 800) {
      res.status(202).json({ ok: true, throttled: true });
      return;
    }
    lastTelemetryPostByUid.set(verifiedUser.uid, now);
    if (lastTelemetryPostByUid.size > 1000) {
      const firstKey = lastTelemetryPostByUid.keys().next().value;
      if (firstKey) lastTelemetryPostByUid.delete(firstKey);
    }

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Payload telemetri tidak valid.' });
      return;
    }

    const isNewSession = body.newSession === true;
    const rawFeatures = Array.isArray(body.features) ? body.features.slice(0, 20) : [];
    const rawOperations = Array.isArray(body.operations) ? body.operations.slice(0, 40) : [];
    const rawCompressions = Array.isArray(body.compressionEvents)
      ? body.compressionEvents.slice(0, 20)
      : [];

    let changed = false;
    const dateKey = getTodayDateKey();
    const dailyBucket = getOrCreateDailyBucket(dateKey);

    if (isNewSession) {
      metricsStore.sessionsRecorded += 1;
      changed = true;
    }

    for (const item of rawFeatures) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const feature = sanitizeText(rec.feature, 40);
      if (!ALLOWED_FEATURE_AREAS.has(feature)) continue;

      const reads = sanitizeNonNegativeInt(rec.reads, 50_000);
      const writes = sanitizeNonNegativeInt(rec.writes, 50_000);
      const deletes = sanitizeNonNegativeInt(rec.deletes, 50_000);
      const cacheHits = sanitizeNonNegativeInt(rec.cacheHits, 50_000);
      const deduped = sanitizeNonNegativeInt(rec.deduped, 50_000);
      const skippedWrites = sanitizeNonNegativeInt(rec.skippedWrites, 50_000);
      const operations = sanitizeNonNegativeInt(rec.operations, 50_000);

      if (
        reads === 0 &&
        writes === 0 &&
        deletes === 0 &&
        cacheHits === 0 &&
        deduped === 0 &&
        skippedWrites === 0
      ) {
        continue;
      }

      metricsStore.firestore.totals.reads += reads;
      metricsStore.firestore.totals.writes += writes;
      metricsStore.firestore.totals.deletes += deletes;
      metricsStore.firestore.totals.cacheHits += cacheHits;
      metricsStore.firestore.totals.dedupedRequests += deduped;
      metricsStore.firestore.totals.skippedNoOpWrites += skippedWrites;

      dailyBucket.reads += reads;
      dailyBucket.writes += writes;
      dailyBucket.deletes += deletes;
      dailyBucket.cacheHits += cacheHits;

      const existing = Object.prototype.hasOwnProperty.call(metricsStore.firestore.byFeature, feature)
        ? metricsStore.firestore.byFeature[feature]
        : {
            feature,
            reads: 0,
            writes: 0,
            deletes: 0,
            cacheHits: 0,
            deduped: 0,
            skippedWrites: 0,
            operations: 0,
            lastActivityAt: now,
          };
      existing.reads += reads;
      existing.writes += writes;
      existing.deletes += deletes;
      existing.cacheHits += cacheHits;
      existing.deduped += deduped;
      existing.skippedWrites += skippedWrites;
      existing.operations += operations;
      existing.lastActivityAt = now;
      metricsStore.firestore.byFeature[feature] = existing;
      changed = true;
    }

    for (const item of rawOperations) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const feature = sanitizeText(rec.feature, 40);
      const operation = sanitizeText(rec.operation, 80);
      if (!ALLOWED_FEATURE_AREAS.has(feature) || !OPERATION_NAME_RE.test(operation)) continue;

      const reads = sanitizeNonNegativeInt(rec.reads, 50_000);
      const writes = sanitizeNonNegativeInt(rec.writes, 50_000);
      const deletes = sanitizeNonNegativeInt(rec.deletes, 50_000);
      const cacheHits = sanitizeNonNegativeInt(rec.cacheHits, 50_000);
      const calls = sanitizeNonNegativeInt(rec.calls, 50_000);

      if (reads === 0 && writes === 0 && deletes === 0 && cacheHits === 0 && calls === 0) {
        continue;
      }

      const key = `${feature}::${operation}`;
      const existing = Object.prototype.hasOwnProperty.call(metricsStore.firestore.byOperation, key)
        ? metricsStore.firestore.byOperation[key]
        : {
            operation,
            feature,
            reads: 0,
            writes: 0,
            deletes: 0,
            cacheHits: 0,
            calls: 0,
            lastActivityAt: now,
          };
      existing.reads += reads;
      existing.writes += writes;
      existing.deletes += deletes;
      existing.cacheHits += cacheHits;
      existing.calls += calls;
      existing.lastActivityAt = now;
      metricsStore.firestore.byOperation[key] = existing;
      changed = true;
    }

    for (const item of rawCompressions) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const fileKind = rec.fileKind === 'document' ? 'document' : rec.fileKind === 'image' ? 'image' : null;
      if (!fileKind) continue;

      const originalBytes = sanitizeNonNegativeInt(rec.originalBytes, 15_000_000);
      const compressedBytes = sanitizeNonNegativeInt(rec.compressedBytes, 15_000_000);
      if (originalBytes <= 0 || compressedBytes <= 0) continue;

      const savedBytes = Math.max(0, originalBytes - compressedBytes);
      const savedPercent = Number(((savedBytes / originalBytes) * 100).toFixed(1));
      const fileName = sanitizeText(rec.fileName, 140) || (fileKind === 'image' ? 'foto.webp' : 'dokumen');
      const mimeType = sanitizeText(rec.mimeType, 100) || 'application/octet-stream';
      const method = sanitizeText(rec.method, 60) || (fileKind === 'image' ? 'Kompresi Gambar Adaptif' : 'Kompresi GZIP');
      const dimensions = sanitizeText(rec.dimensions, 32) || undefined;
      const storageProvider =
        rec.storageProvider === 'cloudinary'
          ? 'cloudinary'
          : rec.storageProvider === 'firestore'
            ? 'firestore'
            : undefined;
      const eventId =
        sanitizeText(rec.id, 64) || `cmp_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

      // Deduplicate by eventId if retried
      if (metricsStore.compression.recentUploads.some((u) => u.id === eventId)) {
        continue;
      }

      metricsStore.compression.totalFiles += 1;
      metricsStore.compression.totalOriginalBytes += originalBytes;
      metricsStore.compression.totalCompressedBytes += compressedBytes;
      metricsStore.compression.totalSavedBytes += savedBytes;

      if (fileKind === 'image') {
        metricsStore.compression.imageFiles += 1;
        metricsStore.compression.imageOriginalBytes += originalBytes;
        metricsStore.compression.imageCompressedBytes += compressedBytes;
        metricsStore.compression.imageSavedBytes += savedBytes;
      } else {
        metricsStore.compression.documentFiles += 1;
        metricsStore.compression.documentOriginalBytes += originalBytes;
        metricsStore.compression.documentCompressedBytes += compressedBytes;
        metricsStore.compression.documentSavedBytes += savedBytes;
      }

      dailyBucket.filesCompressed += 1;
      dailyBucket.bytesSaved += savedBytes;

      metricsStore.compression.recentUploads.unshift({
        id: eventId,
        timestamp: now,
        fileKind,
        fileName,
        mimeType,
        method,
        originalBytes,
        compressedBytes,
        savedBytes,
        savedPercent,
        ...(dimensions ? { dimensions } : {}),
        ...(storageProvider ? { storageProvider } : {}),
      });
      changed = true;
    }

    if (changed) {
      metricsStore.updatedAt = new Date(now).toISOString();
      pruneMetricsStoreMaps();
      await persistMetricsStoreAsync();
    }

    res.status(200).json({ ok: true, updatedAt: metricsStore.updatedAt });
  });

  // Admin & authorized Operator (db_monitor) cumulative usage + compression efficiency read endpoint
  app.get('/api/admin/usage-metrics', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const verifiedUser = await authenticateBearerUser(req, res);
    if (!verifiedUser) return;

    const canMonitorDb = await verifyServerDbMonitorAccess(verifiedUser);
    if (!canMonitorDb) {
      res.status(403).json({
        error:
          'Akses ditolak. Halaman Monitor & Efisiensi hanya dapat diakses oleh Administrator atau Operator berizin.',
      });
      return;
    }

    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const liveUsage = await fetchLiveCloudinaryUsageSnapshot(forceRefresh);
    res.status(200).json(buildAdminMetricsResponse(liveUsage));
  });

  // Admin & authorized Operator (db_monitor) explicit reset endpoint for cumulative JSON metrics
  app.post('/api/admin/usage-metrics/reset', apiJsonParser, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const verifiedUser = await authenticateBearerUser(req, res);
    if (!verifiedUser) return;

    const canMonitorDb = await verifyServerDbMonitorAccess(verifiedUser);
    if (!canMonitorDb) {
      res.status(403).json({
        error: 'Akses ditolak. Hanya Administrator atau Operator berizin yang dapat mereset data metrik.',
      });
      return;
    }

    const body = (req.body || {}) as { scope?: unknown };
    const scope =
      body.scope === 'firestore' || body.scope === 'compression' ? body.scope : 'all';
    const nowIso = new Date().toISOString();

    if (scope === 'all') {
      metricsStore = createEmptyMetricsStore(nowIso);
    } else if (scope === 'firestore') {
      const fresh = createEmptyMetricsStore(nowIso);
      metricsStore.firestore = fresh.firestore;
      metricsStore.updatedAt = nowIso;
    } else if (scope === 'compression') {
      const fresh = createEmptyMetricsStore(nowIso);
      metricsStore.compression = fresh.compression;
      metricsStore.cloudinary = fresh.cloudinary;
      metricsStore.updatedAt = nowIso;
    }

    await persistMetricsStoreAsync();
    const liveUsage = await fetchLiveCloudinaryUsageSnapshot(false);
    res.status(200).json(buildAdminMetricsResponse(liveUsage));
  });

  // ==================== CLOUDINARY PRIVATE STORAGE API ROUTES ====================

  const uploadJsonParser = express.json({ limit: '4mb' });

  // Authenticated status check (returns only boolean, never exposes keys/secrets)
  app.get('/api/cloudinary/status', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const verifiedUser = await authenticateBearerUser(req, res);
    if (!verifiedUser) return;
    if (!(await verifyServerActiveStaff(verifiedUser))) {
      res.status(403).json({ error: 'Hanya akun staf aktif yang dapat memeriksa status penyimpanan.' });
      return;
    }
    res.status(200).json({ configured: CLOUDINARY_CFG.configured });
  });

  // Authenticated private upload to Cloudinary (type: authenticated)
  app.post('/api/cloudinary/upload', uploadJsonParser, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const verifiedUser = await authenticateBearerUser(req, res);
    if (!verifiedUser) return;

    if (!CLOUDINARY_CFG.configured) {
      res.status(503).json({
        error:
          'Cloudinary belum dikonfigurasi di server. Tambahkan CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, dan CLOUDINARY_API_SECRET.',
        code: 'CLOUDINARY_NOT_CONFIGURED',
      });
      return;
    }

    const now = Date.now();
    const prevUpload = lastCloudinaryUploadByUid.get(verifiedUser.uid) || 0;
    if (now - prevUpload < 350) {
      res.status(429).json({ error: 'Terlalu banyak permintaan unggah secara bersamaan. Coba lagi sebentar.' });
      return;
    }
    lastCloudinaryUploadByUid.set(verifiedUser.uid, now);
    if (lastCloudinaryUploadByUid.size > 1000) {
      const firstKey = lastCloudinaryUploadByUid.keys().next().value;
      if (firstKey) lastCloudinaryUploadByUid.delete(firstKey);
    }

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Payload unggah tidak valid.' });
      return;
    }

    const classId = sanitizeText(body.classId, 128);
    const subjectId = sanitizeText(body.subjectId, 128);
    const activityId = sanitizeText(body.activityId, 128);
    const kind = body.kind === 'photo' ? 'photo' : body.kind === 'document' ? 'document' : null;
    const rawFileName = sanitizeText(body.fileName, 160);
    const rawMime = sanitizeText(body.mimeType, 120).toLowerCase();
    const encoding = body.encoding === 'gzip' ? 'gzip' : 'none';
    const rawDataBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64.trim() : '';
    const originalBytes = sanitizeNonNegativeInt(body.originalBytes, 10_000_000);

    if (
      !kind ||
      !SAFE_DOC_ID_RE.test(classId) ||
      !SAFE_DOC_ID_RE.test(subjectId) ||
      !SAFE_DOC_ID_RE.test(activityId) ||
      !rawDataBase64
    ) {
      res.status(400).json({ error: 'Parameter unggah tidak lengkap atau tidak valid.' });
      return;
    }

    // Verify caller actually has access to this class/subject in Firestore using their own Firebase token
    const subjectDoc = await fetchFirestoreDocWithUserToken(
      `classes/${encodeURIComponent(classId)}/subjects/${encodeURIComponent(subjectId)}`,
      verifiedUser.rawToken,
    );
    if (!subjectDoc || !subjectDoc.fields) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengunggah file pada mata pelajaran ini.' });
      return;
    }

    // Strip optional data URI prefix safely
    const commaIdx = rawDataBase64.indexOf(',');
    const pureBase64 =
      rawDataBase64.startsWith('data:') && commaIdx !== -1
        ? rawDataBase64.slice(commaIdx + 1)
        : rawDataBase64;

    const buffer = Buffer.from(pureBase64, 'base64');
    if (buffer.byteLength <= 0) {
      res.status(400).json({ error: 'Isi file kosong atau tidak valid.' });
      return;
    }

    let resourceType: 'image' | 'raw';
    let publicId: string;
    let safeMimeType: string;
    const uniqueSuffix = `${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

    if (kind === 'photo') {
      if (!ALLOWED_PHOTO_MIMES.has(rawMime)) {
        res.status(400).json({ error: 'Format foto harus WebP, JPEG, atau PNG.' });
        return;
      }
      if (buffer.byteLength > MAX_PHOTO_UPLOAD_BYTES) {
        res.status(400).json({ error: 'Ukuran foto hasil kompresi melebihi batas aman (1,5 MB).' });
        return;
      }
      if (!isValidImageMagicBytes(buffer)) {
        res.status(400).json({ error: 'Isi file bukan gambar WebP, JPEG, atau PNG yang valid.' });
        return;
      }
      resourceType = 'image';
      safeMimeType = rawMime;
      publicId = `siakad-docs/${classId}/${subjectId}/${activityId}/photo_${uniqueSuffix}`;
    } else {
      const resolvedDoc = resolveSafeDocumentExtAndMime(rawFileName);
      if (!resolvedDoc) {
        res.status(400).json({
          error:
            'Format dokumen tidak diizinkan. Gunakan PDF, Word, Excel, PowerPoint, TXT, CSV, RTF, atau ODF.',
        });
        return;
      }
      if (buffer.byteLength > MAX_DOC_UPLOAD_BYTES) {
        res.status(400).json({ error: 'Ukuran file dokumen melebihi batas maksimal 2 MB.' });
        return;
      }
      if (!isValidDocumentMagicBytes(buffer, resolvedDoc.ext, encoding)) {
        res.status(400).json({
          error: 'Signature isi file dokumen tidak sesuai dengan format ekstensi yang diizinkan.',
        });
        return;
      }
      resourceType = 'raw';
      safeMimeType = resolvedDoc.mime;
      const extSuffix = encoding === 'gzip' ? `${resolvedDoc.ext}.gz` : resolvedDoc.ext;
      publicId = `siakad-docs/${classId}/${subjectId}/${activityId}/doc_${uniqueSuffix}.${extSuffix}`;
    }

    try {
      const uploaded = await uploadBufferToCloudinaryPrivate({
        buffer,
        publicId,
        resourceType,
      });

      // Pre-warm server RAM buffer cache so immediate subsequent reads return in <2ms
      putCachedCloudinaryBuffer(
        getAssetBufferCacheKey({
          publicId: uploaded.publicId,
          resourceType,
          version: uploaded.version,
        }),
        buffer,
      );
      invalidateFirestoreDocMetaCacheBySubstr(`/${activityId}`);

      const monthKey = getCurrentMonthKey();
      const monthBucket = getOrCreateCloudinaryMonthBucket(monthKey);
      metricsStore.cloudinary.activeStorageBytes += uploaded.bytes;
      metricsStore.cloudinary.totalUploadedBytes += uploaded.bytes;
      metricsStore.cloudinary.totalUploadedOriginalBytes += Math.max(originalBytes, uploaded.bytes);
      metricsStore.cloudinary.totalUploadedFiles += 1;
      monthBucket.uploadedBytes += uploaded.bytes;
      monthBucket.originalBytes += Math.max(originalBytes, uploaded.bytes);
      monthBucket.uploads += 1;
      metricsStore.updatedAt = new Date().toISOString();
      pruneMetricsStoreMaps();
      void persistMetricsStoreAsync();
      invalidateLiveCloudinaryUsageCache();

      res.status(200).json({
        storageProvider: 'cloudinary',
        publicId: uploaded.publicId,
        version: uploaded.version,
        format: uploaded.format,
        bytes: uploaded.bytes,
        mimeType: safeMimeType,
      });
    } catch (err) {
      console.error('Cloudinary upload error:', err);
      res.status(502).json({
        error: 'Gagal mengunggah file ke Cloudinary. Periksa kredensial dan koneksi server Cloudinary.',
      });
    }
  });

  // Authenticated profile photo upload to Cloudinary public edge CDN (strictly scoped per user UID)
  app.post('/api/cloudinary/profile-photo', uploadJsonParser, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const verifiedUser = await authenticateBearerUser(req, res);
    if (!verifiedUser) return;

    if (!CLOUDINARY_CFG.configured) {
      res.status(503).json({
        error:
          'Cloudinary belum dikonfigurasi di server. Tambahkan CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, dan CLOUDINARY_API_SECRET.',
        code: 'CLOUDINARY_NOT_CONFIGURED',
      });
      return;
    }

    const now = Date.now();
    const prevUpload = lastCloudinaryUploadByUid.get(verifiedUser.uid) || 0;
    if (now - prevUpload < 400) {
      res.status(429).json({ error: 'Terlalu banyak permintaan unggah foto. Coba lagi sebentar.' });
      return;
    }
    lastCloudinaryUploadByUid.set(verifiedUser.uid, now);

    const isActiveStaff = await verifyServerActiveStaff(verifiedUser);
    if (!isActiveStaff) {
      res.status(403).json({ error: 'Hanya akun staf aktif yang diizinkan mengunggah foto profil.' });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Payload foto profil tidak valid.' });
      return;
    }

    const rawMime = sanitizeText(body.mimeType, 80).toLowerCase();
    const rawDataBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64.trim() : '';
    const previousPublicId = sanitizeText(body.previousPublicId, 240);

    if (!ALLOWED_PHOTO_MIMES.has(rawMime) || !rawDataBase64) {
      res.status(400).json({ error: 'Format foto profil harus WebP, JPEG, atau PNG.' });
      return;
    }

    const commaIdx = rawDataBase64.indexOf(',');
    const pureBase64 =
      rawDataBase64.startsWith('data:') && commaIdx !== -1
        ? rawDataBase64.slice(commaIdx + 1)
        : rawDataBase64;
    const buffer = Buffer.from(pureBase64, 'base64');

    if (buffer.byteLength <= 0 || buffer.byteLength > MAX_AVATAR_UPLOAD_BYTES) {
      res.status(400).json({ error: 'Ukuran foto profil tidak valid atau melebihi batas 512 KB.' });
      return;
    }
    if (!isValidImageMagicBytes(buffer)) {
      res.status(400).json({ error: 'Isi file bukan gambar WebP, JPEG, atau PNG yang valid.' });
      return;
    }

    const userPrefix = computeUserAvatarPrefix(verifiedUser.uid);
    const uniqueSuffix = `${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const publicId = `${userPrefix}avatar_${uniqueSuffix}`;

    try {
      const uploaded = await uploadProfilePhotoBufferToCloudinary({
        buffer,
        publicId,
      });

      // Clean up old avatar asynchronously if it belongs strictly to this user
      if (
        previousPublicId &&
        previousPublicId !== uploaded.publicId &&
        previousPublicId.startsWith(userPrefix) &&
        CLOUDINARY_PUBLIC_ID_RE.test(previousPublicId) &&
        !previousPublicId.includes('..')
      ) {
        void cloudinary.uploader
          .destroy(previousPublicId, {
            resource_type: 'image',
            type: 'upload',
            invalidate: true,
          })
          .catch(() => {});
      }

      const monthKey = getCurrentMonthKey();
      const monthBucket = getOrCreateCloudinaryMonthBucket(monthKey);
      metricsStore.cloudinary.activeStorageBytes += uploaded.bytes;
      metricsStore.cloudinary.totalUploadedBytes += uploaded.bytes;
      metricsStore.cloudinary.totalUploadedOriginalBytes += Math.max(buffer.byteLength, uploaded.bytes);
      metricsStore.cloudinary.totalUploadedFiles += 1;
      monthBucket.uploadedBytes += uploaded.bytes;
      monthBucket.originalBytes += Math.max(buffer.byteLength, uploaded.bytes);
      monthBucket.uploads += 1;
      metricsStore.updatedAt = new Date().toISOString();
      pruneMetricsStoreMaps();
      void persistMetricsStoreAsync();
      invalidateLiveCloudinaryUsageCache();

      res.status(200).json({
        storageProvider: 'cloudinary',
        publicId: uploaded.publicId,
        version: uploaded.version,
        format: uploaded.format,
        bytes: uploaded.bytes,
        url: uploaded.url,
      });
    } catch (err) {
      console.error('Cloudinary profile photo upload error:', err);
      res.status(502).json({
        error: 'Gagal mengunggah foto profil ke Cloudinary. Silakan coba lagi.',
      });
    }
  });

  // Authenticated profile photo delete on Cloudinary (strictly confined to caller's own UID prefix)
  app.post('/api/cloudinary/profile-photo/delete', apiJsonParser, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const verifiedUser = await authenticateBearerUser(req, res);
    if (!verifiedUser) return;

    if (!(await verifyServerActiveStaff(verifiedUser))) {
      res.status(403).json({ error: 'Hanya akun staf aktif yang diizinkan menghapus foto profil.' });
      return;
    }

    if (!CLOUDINARY_CFG.configured) {
      res.status(200).json({ ok: true, skipped: true });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    const publicId = sanitizeText(body?.publicId, 240);
    const userPrefix = computeUserAvatarPrefix(verifiedUser.uid);

    if (
      !publicId ||
      !publicId.startsWith(userPrefix) ||
      !CLOUDINARY_PUBLIC_ID_RE.test(publicId) ||
      publicId.includes('..')
    ) {
      res.status(400).json({ error: 'Public ID foto profil tidak valid.' });
      return;
    }

    try {
      await cloudinary.uploader.destroy(publicId, {
        resource_type: 'image',
        type: 'upload',
        invalidate: true,
      });
      metricsStore.cloudinary.totalDeletedFiles += 1;
      metricsStore.updatedAt = new Date().toISOString();
      void persistMetricsStoreAsync();
      invalidateLiveCloudinaryUsageCache();
      res.status(200).json({ ok: true });
    } catch (err) {
      console.error('Cloudinary profile photo delete error:', err);
      res.status(502).json({ error: 'Gagal menghapus foto profil lama di Cloudinary.' });
    }
  });

  // Authenticated private delete on Cloudinary (strictly confined to caller's class/subject prefix)
  app.post('/api/cloudinary/delete', apiJsonParser, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const verifiedUser = await authenticateBearerUser(req, res);
    if (!verifiedUser) return;

    if (!CLOUDINARY_CFG.configured) {
      res.status(200).json({ ok: true, skipped: true });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Payload penghapusan tidak valid.' });
      return;
    }

    const classId = sanitizeText(body.classId, 128);
    const subjectId = sanitizeText(body.subjectId, 128);
    const publicId = sanitizeText(body.publicId, 240);
    const kind = body.kind === 'photo' ? 'photo' : body.kind === 'document' ? 'document' : null;
    const storedBytes = sanitizeNonNegativeInt(body.storedBytes, 15_000_000);

    if (
      !kind ||
      !SAFE_DOC_ID_RE.test(classId) ||
      !SAFE_DOC_ID_RE.test(subjectId) ||
      !CLOUDINARY_PUBLIC_ID_RE.test(publicId) ||
      publicId.includes('..') ||
      !publicId.startsWith(`siakad-docs/${classId}/${subjectId}/`)
    ) {
      res.status(400).json({ error: 'Parameter penghapusan file tidak valid.' });
      return;
    }

    const subjectDoc = await fetchFirestoreDocWithUserToken(
      `classes/${encodeURIComponent(classId)}/subjects/${encodeURIComponent(subjectId)}`,
      verifiedUser.rawToken,
    );
    if (!subjectDoc || !subjectDoc.fields) {
      res.status(403).json({ error: 'Anda tidak memiliki izin menghapus file pada mata pelajaran ini.' });
      return;
    }

    try {
      await cloudinary.uploader.destroy(publicId, {
        resource_type: kind === 'photo' ? 'image' : 'raw',
        type: 'authenticated',
        invalidate: true,
      });

      evictCachedCloudinaryBuffersByPublicId(publicId);
      invalidateFirestoreDocMetaCacheBySubstr(`classes/${encodeURIComponent(classId)}/subjects/${encodeURIComponent(subjectId)}`);

      if (storedBytes > 0) {
        metricsStore.cloudinary.activeStorageBytes = Math.max(
          0,
          metricsStore.cloudinary.activeStorageBytes - storedBytes,
        );
        metricsStore.cloudinary.totalDeletedBytes += storedBytes;
      }
      metricsStore.cloudinary.totalDeletedFiles += 1;
      metricsStore.updatedAt = new Date().toISOString();
      void persistMetricsStoreAsync();
      invalidateLiveCloudinaryUsageCache();

      res.status(200).json({ ok: true });
    } catch (err) {
      console.error('Cloudinary destroy error:', err);
      res.status(502).json({ error: 'Gagal menghapus file lama di Cloudinary.' });
    }
  });

  // Fast Direct-CDN signed URL resolver for authenticated Teachers/Admins (eliminates double-hop proxy download)
  app.get('/api/cloudinary/asset-url', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, max-age=60');
    const verifiedUser = await authenticateBearerUser(req, res);
    if (!verifiedUser) return;

    if (!CLOUDINARY_CFG.configured) {
      res.status(503).json({ error: 'Layanan Cloudinary belum dikonfigurasi di server.' });
      return;
    }

    const classId = sanitizeText(req.query.classId, 128);
    const subjectId = sanitizeText(req.query.subjectId, 128);
    const activityId = sanitizeText(req.query.activityId, 128);
    const kind = req.query.kind === 'photo' ? 'photo' : req.query.kind === 'document' ? 'document' : null;

    if (
      !kind ||
      !SAFE_DOC_ID_RE.test(classId) ||
      !SAFE_DOC_ID_RE.test(subjectId) ||
      !SAFE_DOC_ID_RE.test(activityId)
    ) {
      res.status(400).json({ error: 'Parameter akses file tidak valid.' });
      return;
    }

    const docPath = `classes/${encodeURIComponent(classId)}/subjects/${encodeURIComponent(subjectId)}/activityDocs/${encodeURIComponent(activityId)}`;
    const docSnap = await fetchFirestoreDocCached(
      `act:${verifiedUser.uid}:${docPath}`,
      docPath,
      verifiedUser.rawToken,
    );
    if (!docSnap || !docSnap.fields) {
      res.status(403).json({ error: 'Dokumentasi aktivitas tidak ditemukan atau akses ditolak.' });
      return;
    }

    const expectedScopePrefix = `siakad-docs/${classId}/${subjectId}/`;
    const fields = docSnap.fields;
    try {
      if (kind === 'photo') {
        const publicId = getFsStr(fields, 'docPhotoCloudinaryPublicId');
        const format = getFsStr(fields, 'docPhotoCloudinaryFormat') || 'webp';
        const version = getFsNum(fields, 'docPhotoCloudinaryVersion');
        const mimeType = getFsStr(fields, 'docPhotoMimeType') || 'image/webp';
        if (!isSafeScopedCloudinaryPublicId(publicId, expectedScopePrefix)) {
          res.status(404).json({ error: 'Foto Cloudinary tidak tersedia pada aktivitas ini.' });
          return;
        }
        const safeMime = ALLOWED_PHOTO_MIMES.has(mimeType.toLowerCase()) ? mimeType : 'image/webp';
        const cdnUrl = buildSignedCloudinaryCdnUrl({
          publicId,
          resourceType: 'image',
          format,
          version,
          optimizeImage: true,
        });
        res.status(200).json({
          url: cdnUrl,
          publicId,
          version,
          format,
          mimeType: safeMime,
          encoding: 'none',
          fileName: `foto_${activityId}.${format}`,
        });
        return;
      }

      const publicId = getFsStr(fields, 'docFileCloudinaryPublicId');
      const version = getFsNum(fields, 'docFileCloudinaryVersion');
      const encoding = getFsStr(fields, 'docFileEncoding') || 'none';
      const fileName = getFsStr(fields, 'docFileName') || 'dokumen';
      const resolvedDoc = resolveSafeDocumentExtAndMime(fileName);
      if (!isSafeScopedCloudinaryPublicId(publicId, expectedScopePrefix) || !resolvedDoc) {
        res.status(404).json({ error: 'Dokumen Cloudinary tidak tersedia pada aktivitas ini.' });
        return;
      }
      const cdnUrl = buildSignedCloudinaryCdnUrl({
        publicId,
        resourceType: 'raw',
        version,
        optimizeImage: false,
      });
      res.status(200).json({
        url: cdnUrl,
        publicId,
        version,
        format: resolvedDoc.ext,
        mimeType: resolvedDoc.mime,
        encoding,
        fileName,
      });
    } catch (err) {
      console.error('Private Cloudinary signed CDN URL error:', err);
      res.status(502).json({ error: 'Gagal membuat tautan cepat Cloudinary.' });
    }
  });

  // Private asset proxy for authenticated Teachers/Admins (Edge CDN primary + RAM LRU cache + auto-decompress GZIP)
  app.get('/api/cloudinary/asset', async (req: Request, res: Response) => {
    const verifiedUser = await authenticateBearerUser(req, res);
    if (!verifiedUser) return;

    if (!CLOUDINARY_CFG.configured) {
      res.status(503).json({ error: 'Layanan Cloudinary belum dikonfigurasi di server.' });
      return;
    }

    const classId = sanitizeText(req.query.classId, 128);
    const subjectId = sanitizeText(req.query.subjectId, 128);
    const activityId = sanitizeText(req.query.activityId, 128);
    const kind = req.query.kind === 'photo' ? 'photo' : req.query.kind === 'document' ? 'document' : null;
    const requestedDisposition = req.query.disposition === 'inline' ? 'inline' : 'attachment';

    if (
      !kind ||
      !SAFE_DOC_ID_RE.test(classId) ||
      !SAFE_DOC_ID_RE.test(subjectId) ||
      !SAFE_DOC_ID_RE.test(activityId)
    ) {
      res.status(400).json({ error: 'Parameter akses file tidak valid.' });
      return;
    }

    const docPath = `classes/${encodeURIComponent(classId)}/subjects/${encodeURIComponent(subjectId)}/activityDocs/${encodeURIComponent(activityId)}`;
    const docSnap = await fetchFirestoreDocCached(
      `act:${verifiedUser.uid}:${docPath}`,
      docPath,
      verifiedUser.rawToken,
    );
    if (!docSnap || !docSnap.fields) {
      res.status(403).json({ error: 'Dokumentasi aktivitas tidak ditemukan atau akses ditolak.' });
      return;
    }

    const expectedScopePrefix = `siakad-docs/${classId}/${subjectId}/`;
    const fields = docSnap.fields;
    try {
      if (kind === 'photo') {
        const publicId = getFsStr(fields, 'docPhotoCloudinaryPublicId');
        const format = getFsStr(fields, 'docPhotoCloudinaryFormat') || 'webp';
        const version = getFsNum(fields, 'docPhotoCloudinaryVersion');
        const mimeType = getFsStr(fields, 'docPhotoMimeType') || 'image/webp';
        if (!isSafeScopedCloudinaryPublicId(publicId, expectedScopePrefix)) {
          res.status(404).json({ error: 'Foto Cloudinary tidak tersedia pada aktivitas ini.' });
          return;
        }
        const etag = `"${publicId}:v${version || 0}"`;
        if (req.headers['if-none-match'] === etag) {
          res.setHeader('ETag', etag);
          res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
          res.status(304).end();
          return;
        }
        const safeMime = ALLOWED_PHOTO_MIMES.has(mimeType.toLowerCase()) ? mimeType : 'image/webp';
        const rawBuf = await fetchPrivateCloudinaryBuffer({
          publicId,
          resourceType: 'image',
          format,
          version,
        });
        recordCloudinaryBandwidthUsage(rawBuf.byteLength);

        res.setHeader('Content-Type', safeMime);
        res.setHeader('ETag', etag);
        res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Content-Disposition', encodeContentDisposition('inline', `foto_${activityId}.${format}`));
        res.status(200).send(rawBuf);
        return;
      }

      // kind === 'document'
      const publicId = getFsStr(fields, 'docFileCloudinaryPublicId');
      const version = getFsNum(fields, 'docFileCloudinaryVersion');
      const encoding = getFsStr(fields, 'docFileEncoding') || 'none';
      const fileName = getFsStr(fields, 'docFileName') || 'dokumen';
      const resolvedDoc = resolveSafeDocumentExtAndMime(fileName);
      if (!isSafeScopedCloudinaryPublicId(publicId, expectedScopePrefix) || !resolvedDoc) {
        res.status(404).json({ error: 'Dokumen Cloudinary tidak tersedia pada aktivitas ini.' });
        return;
      }

      const etag = `"${publicId}:v${version || 0}"`;
      if (req.headers['if-none-match'] === etag) {
        res.setHeader('ETag', etag);
        res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
        res.status(304).end();
        return;
      }

      const rawBuf = await fetchPrivateCloudinaryBuffer({
        publicId,
        resourceType: 'raw',
        version,
      });
      recordCloudinaryBandwidthUsage(rawBuf.byteLength);

      const { buffer: finalBuf, decompressed } = maybeDecompressGzipBuffer(rawBuf, encoding);
      const canInline =
        requestedDisposition === 'inline' && INLINE_PREVIEWABLE_MIMES.has(resolvedDoc.mime);

      res.setHeader('Content-Type', resolvedDoc.mime);
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('X-Decompressed-From-Gzip', decompressed ? 'true' : 'false');
      res.setHeader(
        'Content-Disposition',
        encodeContentDisposition(canInline ? 'inline' : 'attachment', fileName),
      );
      res.status(200).send(finalBuf);
    } catch (err) {
      console.error('Private Cloudinary asset proxy error:', err);
      res.status(502).json({ error: 'Gagal mengambil atau mendekode file dari Cloudinary.' });
    }
  });

  // Fast Direct-CDN signed URL resolver for Shared Student Reports (strictly gated by enabled sharedAcademicLinks/{shortId})
  app.get('/api/cloudinary/shared-asset-url', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, max-age=60');
    if (!CLOUDINARY_CFG.configured) {
      res.status(503).json({ error: 'Layanan penyimpanan file Cloudinary belum aktif.' });
      return;
    }

    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 80);
    const now = Date.now();
    const rateEntry = sharedAssetRateByIp.get(clientIp);
    if (!rateEntry || now - rateEntry.windowStart > 60_000) {
      sharedAssetRateByIp.set(clientIp, { windowStart: now, count: 1 });
    } else if (rateEntry.count >= 90) {
      res.status(429).json({ error: 'Terlalu banyak permintaan akses file. Coba lagi 1 menit lagi.' });
      return;
    } else {
      rateEntry.count += 1;
    }
    if (sharedAssetRateByIp.size > 1000) {
      const firstKey = sharedAssetRateByIp.keys().next().value;
      if (firstKey) sharedAssetRateByIp.delete(firstKey);
    }

    const shortId = sanitizeText(req.query.shortId, 20).toLowerCase();
    const activityId = sanitizeText(req.query.activityId, 128);
    const kind = req.query.kind === 'photo' ? 'photo' : req.query.kind === 'document' ? 'document' : null;

    if (!kind || !SHORT_SHARE_ID_RE.test(shortId) || !SAFE_DOC_ID_RE.test(activityId)) {
      res.status(400).json({ error: 'Parameter tautan berbagi tidak valid.' });
      return;
    }

    const sharedSnap = await fetchFirestoreDocCached(
      `share:${shortId}`,
      `sharedAcademicLinks/${encodeURIComponent(shortId)}`,
    );
    if (!sharedSnap || !sharedSnap.fields) {
      res.status(404).json({ error: 'Tautan laporan tidak ditemukan atau sudah dinonaktifkan guru.' });
      return;
    }

    const rootFields = sharedSnap.fields;
    const enabled = getFsBool(rootFields, 'enabled');
    const visFields = rootFields.visibility?.mapValue?.fields;
    const canViewGrades = getFsBool(visFields, 'grades') || getFsBool(visFields, 'combined');
    if (!enabled || !canViewGrades) {
      res.status(403).json({ error: 'Akses dokumentasi aktivitas tidak diaktifkan pada tautan ini.' });
      return;
    }

    const docsMetaMap = rootFields.activityDocsMeta?.mapValue?.fields;
    const actMeta = docsMetaMap?.[activityId]?.mapValue?.fields;
    if (!actMeta) {
      res.status(404).json({ error: 'Lampiran tidak ditemukan untuk aktivitas tersebut.' });
      return;
    }

    try {
      if (kind === 'photo') {
        const publicId = getFsStr(actMeta, 'photoCloudinaryPublicId');
        const format = getFsStr(actMeta, 'photoCloudinaryFormat') || 'webp';
        const version = getFsNum(actMeta, 'photoCloudinaryVersion');
        const mimeType = getFsStr(actMeta, 'photoMimeType') || 'image/webp';
        if (!isSafeScopedCloudinaryPublicId(publicId, 'siakad-docs/')) {
          res.status(404).json({ error: 'Foto tidak tersedia untuk aktivitas ini.' });
          return;
        }
        const safeMime = ALLOWED_PHOTO_MIMES.has(mimeType.toLowerCase()) ? mimeType : 'image/webp';
        const cdnUrl = buildSignedCloudinaryCdnUrl({
          publicId,
          resourceType: 'image',
          format,
          version,
          optimizeImage: true,
        });
        res.status(200).json({
          url: cdnUrl,
          publicId,
          version,
          format,
          mimeType: safeMime,
          encoding: 'none',
          fileName: `foto_${activityId}.${format}`,
        });
        return;
      }

      const publicId = getFsStr(actMeta, 'docFileCloudinaryPublicId');
      const version = getFsNum(actMeta, 'docFileCloudinaryVersion');
      const encoding = getFsStr(actMeta, 'docFileEncoding') || 'none';
      const fileName = getFsStr(actMeta, 'docFileName') || 'dokumen';
      const resolvedDoc = resolveSafeDocumentExtAndMime(fileName);
      if (!isSafeScopedCloudinaryPublicId(publicId, 'siakad-docs/') || !resolvedDoc) {
        res.status(404).json({ error: 'Dokumen tidak tersedia untuk aktivitas ini.' });
        return;
      }
      const cdnUrl = buildSignedCloudinaryCdnUrl({
        publicId,
        resourceType: 'raw',
        version,
        optimizeImage: false,
      });
      res.status(200).json({
        url: cdnUrl,
        publicId,
        version,
        format: resolvedDoc.ext,
        mimeType: resolvedDoc.mime,
        encoding,
        fileName,
      });
    } catch (err) {
      console.error('Shared Cloudinary signed CDN URL error:', err);
      res.status(502).json({ error: 'Gagal membuat tautan cepat lampiran.' });
    }
  });

  // Private asset proxy for Shared Student Reports (strictly gated by enabled sharedAcademicLinks/{shortId})
  app.get('/api/cloudinary/shared-asset', async (req: Request, res: Response) => {
    if (!CLOUDINARY_CFG.configured) {
      res.status(503).json({ error: 'Layanan penyimpanan file Cloudinary belum aktif.' });
      return;
    }

    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 80);
    const now = Date.now();
    const rateEntry = sharedAssetRateByIp.get(clientIp);
    if (!rateEntry || now - rateEntry.windowStart > 60_000) {
      sharedAssetRateByIp.set(clientIp, { windowStart: now, count: 1 });
    } else if (rateEntry.count >= 60) {
      res.status(429).json({ error: 'Terlalu banyak permintaan akses file. Coba lagi 1 menit lagi.' });
      return;
    } else {
      rateEntry.count += 1;
    }
    if (sharedAssetRateByIp.size > 1000) {
      const firstKey = sharedAssetRateByIp.keys().next().value;
      if (firstKey) sharedAssetRateByIp.delete(firstKey);
    }

    const shortId = sanitizeText(req.query.shortId, 20).toLowerCase();
    const activityId = sanitizeText(req.query.activityId, 128);
    const kind = req.query.kind === 'photo' ? 'photo' : req.query.kind === 'document' ? 'document' : null;
    const requestedDisposition = req.query.disposition === 'inline' ? 'inline' : 'attachment';

    if (!kind || !SHORT_SHARE_ID_RE.test(shortId) || !SAFE_DOC_ID_RE.test(activityId)) {
      res.status(400).json({ error: 'Parameter tautan berbagi tidak valid.' });
      return;
    }

    // Firestore rules only allow reading sharedAcademicLinks/{shortId} when enabled == true
    const sharedSnap = await fetchFirestoreDocCached(
      `share:${shortId}`,
      `sharedAcademicLinks/${encodeURIComponent(shortId)}`,
    );
    if (!sharedSnap || !sharedSnap.fields) {
      res.status(404).json({ error: 'Tautan laporan tidak ditemukan atau sudah dinonaktifkan guru.' });
      return;
    }

    const rootFields = sharedSnap.fields;
    const enabled = getFsBool(rootFields, 'enabled');
    const visFields = rootFields.visibility?.mapValue?.fields;
    const canViewGrades = getFsBool(visFields, 'grades') || getFsBool(visFields, 'combined');
    if (!enabled || !canViewGrades) {
      res.status(403).json({ error: 'Akses dokumentasi aktivitas tidak diaktifkan pada tautan ini.' });
      return;
    }

    const docsMetaMap = rootFields.activityDocsMeta?.mapValue?.fields;
    const actMeta = docsMetaMap?.[activityId]?.mapValue?.fields;
    if (!actMeta) {
      res.status(404).json({ error: 'Lampiran tidak ditemukan untuk aktivitas tersebut.' });
      return;
    }

    try {
      if (kind === 'photo') {
        const publicId = getFsStr(actMeta, 'photoCloudinaryPublicId');
        const format = getFsStr(actMeta, 'photoCloudinaryFormat') || 'webp';
        const version = getFsNum(actMeta, 'photoCloudinaryVersion');
        const mimeType = getFsStr(actMeta, 'photoMimeType') || 'image/webp';
        if (!isSafeScopedCloudinaryPublicId(publicId, 'siakad-docs/')) {
          res.status(404).json({ error: 'Foto tidak tersedia untuk aktivitas ini.' });
          return;
        }
        const etag = `"${publicId}:v${version || 0}"`;
        if (req.headers['if-none-match'] === etag) {
          res.setHeader('ETag', etag);
          res.setHeader('Cache-Control', 'private, max-age=300');
          res.status(304).end();
          return;
        }
        const safeMime = ALLOWED_PHOTO_MIMES.has(mimeType.toLowerCase()) ? mimeType : 'image/webp';
        const rawBuf = await fetchPrivateCloudinaryBuffer({
          publicId,
          resourceType: 'image',
          format,
          version,
        });
        recordCloudinaryBandwidthUsage(rawBuf.byteLength);

        res.setHeader('Content-Type', safeMime);
        res.setHeader('ETag', etag);
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Content-Disposition', encodeContentDisposition('inline', `foto_${activityId}.${format}`));
        res.status(200).send(rawBuf);
        return;
      }

      const publicId = getFsStr(actMeta, 'docFileCloudinaryPublicId');
      const version = getFsNum(actMeta, 'docFileCloudinaryVersion');
      const encoding = getFsStr(actMeta, 'docFileEncoding') || 'none';
      const fileName = getFsStr(actMeta, 'docFileName') || 'dokumen';
      const resolvedDoc = resolveSafeDocumentExtAndMime(fileName);
      if (!isSafeScopedCloudinaryPublicId(publicId, 'siakad-docs/') || !resolvedDoc) {
        res.status(404).json({ error: 'Dokumen tidak tersedia untuk aktivitas ini.' });
        return;
      }

      const etag = `"${publicId}:v${version || 0}"`;
      if (req.headers['if-none-match'] === etag) {
        res.setHeader('ETag', etag);
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.status(304).end();
        return;
      }

      const rawBuf = await fetchPrivateCloudinaryBuffer({
        publicId,
        resourceType: 'raw',
        version,
      });
      recordCloudinaryBandwidthUsage(rawBuf.byteLength);

      const { buffer: finalBuf, decompressed } = maybeDecompressGzipBuffer(rawBuf, encoding);
      const canInline =
        requestedDisposition === 'inline' && INLINE_PREVIEWABLE_MIMES.has(resolvedDoc.mime);

      res.setHeader('Content-Type', resolvedDoc.mime);
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('X-Decompressed-From-Gzip', decompressed ? 'true' : 'false');
      res.setHeader(
        'Content-Disposition',
        encodeContentDisposition(canInline ? 'inline' : 'attachment', fileName),
      );
      res.status(200).send(finalBuf);
    } catch (err) {
      console.error('Shared Cloudinary asset proxy error:', err);
      res.status(502).json({ error: 'Gagal mengambil atau mendekode file lampiran.' });
    }
  });

  // ==================== CLOUDINARY EXCEL PATOKAN TEMPLATE STORAGE ROUTES ====================

  const excelTemplateUploadParser = express.json({ limit: '8mb' });
  const EXCEL_TEMPLATE_PREFIX = 'siakad-excel-templates/';
  const XLSX_MIME =
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  async function resolveAuthorizedExcelTemplateDescriptor(
    req: Request,
    res: Response,
  ): Promise<{
    publicId: string;
    version: number;
    fileName: string;
    isPublicScope: boolean;
  } | null> {
    const templateFileId = sanitizeText(req.query.templateFileId, 128);
    const formatId = sanitizeText(req.query.formatId, 128);

    if ((!templateFileId && !formatId) || (templateFileId && !SAFE_DOC_ID_RE.test(templateFileId)) || (formatId && !SAFE_DOC_ID_RE.test(formatId))) {
      res.status(400).json({ error: 'Parameter ID file Excel patokan tidak valid.' });
      return null;
    }

    const authHeader = req.headers.authorization || '';
    const hasBearer = authHeader.startsWith('Bearer ');
    let verifiedUser: VerifiedFirebaseUser | null = null;

    if (hasBearer) {
      verifiedUser = await authenticateBearerUser(req, res);
      if (!verifiedUser) return null;
    } else {
      // Unauthenticated public access is strictly restricted to published schoolExcelFormats (for shared student report previews)
      if (!formatId) {
        res.status(401).json({ error: 'Autentikasi diperlukan untuk mengakses file Excel patokan.' });
        return null;
      }
      const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 80);
      const now = Date.now();
      const rateEntry = sharedAssetRateByIp.get(clientIp);
      if (!rateEntry || now - rateEntry.windowStart > 60_000) {
        sharedAssetRateByIp.set(clientIp, { windowStart: now, count: 1 });
      } else if (rateEntry.count >= 60) {
        res.status(429).json({ error: 'Terlalu banyak permintaan akses file. Coba lagi 1 menit lagi.' });
        return null;
      } else {
        rateEntry.count += 1;
      }
      if (sharedAssetRateByIp.size > 1000) {
        const firstKey = sharedAssetRateByIp.keys().next().value;
        if (firstKey) sharedAssetRateByIp.delete(firstKey);
      }
    }

    let docSnap: FirestoreRestDoc | null = null;
    let publicId = '';
    let version = 0;
    let fileName = 'patokan.xlsx';

    if (templateFileId && verifiedUser) {
      const docPath = `excelTemplateFiles/${encodeURIComponent(templateFileId)}`;
      docSnap = await fetchFirestoreDocCached(
        `xlstpl:${verifiedUser.uid}:${docPath}`,
        docPath,
        verifiedUser.rawToken,
      );
      if (!docSnap || !docSnap.fields) {
        res.status(403).json({ error: 'File Excel patokan tidak ditemukan atau akses ditolak.' });
        return null;
      }
      publicId = getFsStr(docSnap.fields, 'cloudinaryPublicId');
      version = getFsNum(docSnap.fields, 'cloudinaryVersion');
      fileName = getFsStr(docSnap.fields, 'fileName') || 'patokan.xlsx';
    } else if (formatId) {
      const docPath = `schoolExcelFormats/${encodeURIComponent(formatId)}`;
      const cacheKey = verifiedUser ? `schfmt:${verifiedUser.uid}:${docPath}` : `schfmt:pub:${docPath}`;
      docSnap = await fetchFirestoreDocCached(cacheKey, docPath, verifiedUser?.rawToken);
      if (!docSnap || !docSnap.fields) {
        res.status(verifiedUser ? 403 : 404).json({
          error: 'Format Excel patokan tidak ditemukan atau akses ditolak.',
        });
        return null;
      }
      if (!verifiedUser && !getFsBool(docSnap.fields, 'publishedForTeachers')) {
        res.status(403).json({ error: 'Format Excel ini belum dipublikasikan.' });
        return null;
      }
      publicId = getFsStr(docSnap.fields, 'fileCloudinaryPublicId');
      version = getFsNum(docSnap.fields, 'fileCloudinaryVersion');
      fileName = getFsStr(docSnap.fields, 'fileName') || 'patokan.xlsx';
    }

    if (
      !publicId ||
      !publicId.startsWith(EXCEL_TEMPLATE_PREFIX) ||
      !CLOUDINARY_PUBLIC_ID_RE.test(publicId) ||
      publicId.includes('..')
    ) {
      res.status(404).json({ error: 'File Excel patokan di Cloudinary tidak tersedia.' });
      return null;
    }

    return {
      publicId,
      version,
      fileName: fileName.toLowerCase().endsWith('.xlsx') ? fileName : `${fileName}.xlsx`,
      isPublicScope: !verifiedUser,
    };
  }

  // Authenticated Admin/Operator upload of Excel patokan (.xlsx) to Cloudinary private raw storage
  app.post(
    '/api/cloudinary/excel-template/upload',
    excelTemplateUploadParser,
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const verifiedUser = await authenticateBearerUser(req, res);
      if (!verifiedUser) return;

      if (!CLOUDINARY_CFG.configured) {
        res.status(503).json({
          error:
            'Cloudinary belum dikonfigurasi di server. Tambahkan CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, dan CLOUDINARY_API_SECRET.',
          code: 'CLOUDINARY_NOT_CONFIGURED',
        });
        return;
      }

      const canManage = await verifyServerExcelFormatAccess(verifiedUser);
      if (!canManage) {
        res.status(403).json({
          error:
            'Hanya Administrator atau Operator berizin Format Ekspor Excel yang dapat mengunggah file patokan.',
        });
        return;
      }

      const now = Date.now();
      const prevUpload = lastCloudinaryUploadByUid.get(verifiedUser.uid) || 0;
      if (now - prevUpload < 400) {
        res.status(429).json({
          error: 'Terlalu banyak permintaan unggah secara bersamaan. Coba lagi sebentar.',
        });
        return;
      }
      lastCloudinaryUploadByUid.set(verifiedUser.uid, now);
      if (lastCloudinaryUploadByUid.size > 1000) {
        const firstKey = lastCloudinaryUploadByUid.keys().next().value;
        if (firstKey) lastCloudinaryUploadByUid.delete(firstKey);
      }

      const body = req.body as Record<string, unknown> | null;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Payload unggah file Excel tidak valid.' });
        return;
      }

      const rawFileName = sanitizeText(body.fileName, 150);
      const rawDataBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64.trim() : '';

      if (!rawFileName || !rawFileName.toLowerCase().endsWith('.xlsx') || !rawDataBase64) {
        res.status(400).json({ error: 'File patokan harus berformat Excel (.xlsx).' });
        return;
      }

      const commaIdx = rawDataBase64.indexOf(',');
      const pureBase64 =
        rawDataBase64.startsWith('data:') && commaIdx !== -1
          ? rawDataBase64.slice(commaIdx + 1)
          : rawDataBase64;
      const buffer = Buffer.from(pureBase64, 'base64');

      if (buffer.byteLength <= 0) {
        res.status(400).json({ error: 'Isi file Excel kosong atau tidak valid.' });
        return;
      }
      if (buffer.byteLength > MAX_EXCEL_TEMPLATE_UPLOAD_BYTES) {
        res.status(400).json({
          error: 'Ukuran file Excel melebihi batas maksimal 5 MB untuk penyimpanan Cloudinary.',
        });
        return;
      }
      if (!isValidXlsxZipMagicBytes(buffer)) {
        res.status(400).json({
          error: 'Isi file bukan arsip Excel (.xlsx) yang valid.',
        });
        return;
      }

      const uniqueSuffix = `${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const publicId = `${EXCEL_TEMPLATE_PREFIX}tpl_${uniqueSuffix}.xlsx`;

      try {
        const uploaded = await uploadBufferToCloudinaryPrivate({
          buffer,
          publicId,
          resourceType: 'raw',
        });

        putCachedCloudinaryBuffer(
          getAssetBufferCacheKey({
            publicId: uploaded.publicId,
            resourceType: 'raw',
            version: uploaded.version,
          }),
          buffer,
        );

        const monthKey = getCurrentMonthKey();
        const monthBucket = getOrCreateCloudinaryMonthBucket(monthKey);
        metricsStore.cloudinary.activeStorageBytes += uploaded.bytes;
        metricsStore.cloudinary.totalUploadedBytes += uploaded.bytes;
        metricsStore.cloudinary.totalUploadedOriginalBytes += Math.max(buffer.byteLength, uploaded.bytes);
        metricsStore.cloudinary.totalUploadedFiles += 1;
        monthBucket.uploadedBytes += uploaded.bytes;
        monthBucket.originalBytes += Math.max(buffer.byteLength, uploaded.bytes);
        monthBucket.uploads += 1;
        metricsStore.updatedAt = new Date().toISOString();
        pruneMetricsStoreMaps();
        void persistMetricsStoreAsync();
        invalidateLiveCloudinaryUsageCache();

        res.status(200).json({
          storageProvider: 'cloudinary',
          publicId: uploaded.publicId,
          version: uploaded.version,
          format: 'xlsx',
          bytes: uploaded.bytes,
          mimeType: XLSX_MIME,
        });
      } catch (err) {
        console.error('Cloudinary Excel template upload error:', err);
        res.status(502).json({
          error: 'Gagal mengunggah file Excel ke Cloudinary. Periksa kredensial dan koneksi server.',
        });
      }
    },
  );

  // Authenticated Admin/Operator delete of Excel patokan (.xlsx) from Cloudinary
  app.post(
    '/api/cloudinary/excel-template/delete',
    apiJsonParser,
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const verifiedUser = await authenticateBearerUser(req, res);
      if (!verifiedUser) return;

      if (!CLOUDINARY_CFG.configured) {
        res.status(200).json({ ok: true, skipped: true });
        return;
      }

      const canManage = await verifyServerExcelFormatAccess(verifiedUser);
      if (!canManage) {
        res.status(403).json({
          error: 'Hanya Administrator atau Operator berizin yang dapat menghapus file Excel patokan.',
        });
        return;
      }

      const body = req.body as Record<string, unknown> | null;
      const publicId = sanitizeText(body?.publicId, 240);
      const storedBytes = sanitizeNonNegativeInt(body?.storedBytes, 15_000_000);

      if (
        !publicId ||
        !publicId.startsWith(EXCEL_TEMPLATE_PREFIX) ||
        !CLOUDINARY_PUBLIC_ID_RE.test(publicId) ||
        publicId.includes('..')
      ) {
        res.status(400).json({ error: 'Public ID file Excel patokan tidak valid.' });
        return;
      }

      try {
        await cloudinary.uploader.destroy(publicId, {
          resource_type: 'raw',
          type: 'authenticated',
          invalidate: true,
        });

        evictCachedCloudinaryBuffersByPublicId(publicId);
        invalidateFirestoreDocMetaCacheBySubstr('excelTemplateFiles/');
        invalidateFirestoreDocMetaCacheBySubstr('schoolExcelFormats/');

        if (storedBytes > 0) {
          metricsStore.cloudinary.activeStorageBytes = Math.max(
            0,
            metricsStore.cloudinary.activeStorageBytes - storedBytes,
          );
          metricsStore.cloudinary.totalDeletedBytes += storedBytes;
        }
        metricsStore.cloudinary.totalDeletedFiles += 1;
        metricsStore.updatedAt = new Date().toISOString();
        void persistMetricsStoreAsync();
        invalidateLiveCloudinaryUsageCache();

        res.status(200).json({ ok: true });
      } catch (err) {
        console.error('Cloudinary Excel template delete error:', err);
        res.status(502).json({ error: 'Gagal menghapus file Excel patokan di Cloudinary.' });
      }
    },
  );

  // Fast Direct-CDN signed URL resolver for Excel patokan templates
  app.get('/api/cloudinary/excel-template/asset-url', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, max-age=60');
    if (!CLOUDINARY_CFG.configured) {
      res.status(503).json({ error: 'Layanan Cloudinary belum dikonfigurasi di server.' });
      return;
    }

    const desc = await resolveAuthorizedExcelTemplateDescriptor(req, res);
    if (!desc) return;

    try {
      const cdnUrl = buildSignedCloudinaryCdnUrl({
        publicId: desc.publicId,
        resourceType: 'raw',
        version: desc.version,
        optimizeImage: false,
      });
      res.status(200).json({
        url: cdnUrl,
        publicId: desc.publicId,
        version: desc.version,
        format: 'xlsx',
        mimeType: XLSX_MIME,
        encoding: 'none',
        fileName: desc.fileName,
      });
    } catch (err) {
      console.error('Cloudinary Excel template signed CDN URL error:', err);
      res.status(502).json({ error: 'Gagal membuat tautan cepat file Excel patokan.' });
    }
  });

  // Server-cached proxy fallback for Excel patokan templates
  app.get('/api/cloudinary/excel-template/asset', async (req: Request, res: Response) => {
    if (!CLOUDINARY_CFG.configured) {
      res.status(503).json({ error: 'Layanan Cloudinary belum dikonfigurasi di server.' });
      return;
    }

    const desc = await resolveAuthorizedExcelTemplateDescriptor(req, res);
    if (!desc) return;

    try {
      const etag = `"${desc.publicId}:v${desc.version || 0}"`;
      const cacheControl = desc.isPublicScope
        ? 'public, max-age=86400, immutable'
        : 'private, max-age=86400, immutable';
      if (req.headers['if-none-match'] === etag) {
        res.setHeader('ETag', etag);
        res.setHeader('Cache-Control', cacheControl);
        res.status(304).end();
        return;
      }

      const rawBuf = await fetchPrivateCloudinaryBuffer({
        publicId: desc.publicId,
        resourceType: 'raw',
        version: desc.version,
      });
      recordCloudinaryBandwidthUsage(rawBuf.byteLength);

      res.setHeader('Content-Type', XLSX_MIME);
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', cacheControl);
      res.setHeader('Content-Disposition', encodeContentDisposition('attachment', desc.fileName));
      res.status(200).send(rawBuf);
    } catch (err) {
      console.error('Cloudinary Excel template asset proxy error:', err);
      res.status(502).json({ error: 'Gagal mengambil file Excel patokan dari Cloudinary.' });
    }
  });

  // ==================== TAMPER-PROOF BACKUP SEALING & VERIFICATION API ====================

  const BACKUP_EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);
  const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
  const BACKUP_NONCE_RE = /^[a-f0-9]{16,64}$/;
  const BACKUP_RATE_WINDOW_MS = 60_000;
  const BACKUP_RATE_MAX = 30;
  const backupRateByUid = new Map<string, number[]>();

  function checkBackupRateLimit(uid: string): boolean {
    const now = Date.now();
    const list = backupRateByUid.get(uid) || [];
    const recent = list.filter((ts) => now - ts < BACKUP_RATE_WINDOW_MS);
    if (recent.length >= BACKUP_RATE_MAX) {
      backupRateByUid.set(uid, recent);
      return false;
    }
    recent.push(now);
    backupRateByUid.set(uid, recent);
    if (backupRateByUid.size > 500) {
      for (const [key, timestamps] of backupRateByUid.entries()) {
        if (timestamps.every((ts) => now - ts >= BACKUP_RATE_WINDOW_MS)) {
          backupRateByUid.delete(key);
        }
      }
    }
    return true;
  }

  function resolveBackupSigningKey(): { key: Buffer; mode: 'configured' | 'derived' | 'ephemeral' } {
    const explicitSecret = (process.env.BACKUP_SIGNING_SECRET || '').trim();
    if (explicitSecret.length >= 16) {
      return {
        key: crypto
          .createHmac('sha256', explicitSecret)
          .update(`siakad-presisi-backup-v2:${FIREBASE_TARGET.projectId}`)
          .digest(),
        mode: 'configured',
      };
    }
    const cloudSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
    if (cloudSecret.length >= 16) {
      return {
        key: crypto
          .createHmac('sha256', cloudSecret)
          .update(`siakad-presisi-backup-v2:${FIREBASE_TARGET.projectId}:${FIREBASE_TARGET.databaseId}`)
          .digest(),
        mode: 'derived',
      };
    }
    return { key: BACKUP_EPHEMERAL_FALLBACK_KEY, mode: 'ephemeral' };
  }

  function buildCanonicalBackupSealMessage(fields: {
    schemaVersion: string;
    guruId: string;
    tahunAjaran: string;
    semester: string;
    kelasId: string;
    mapelId: string;
    dataSha256: string;
    manifestSha256: string;
    archiveStructureSha256: string;
    nonce: string;
    issuedAtMs: number;
  }): string {
    return [
      'SIAKAD-PRESISI-BACKUP-SEAL-V2',
      fields.schemaVersion,
      fields.guruId,
      fields.tahunAjaran,
      fields.semester,
      fields.kelasId,
      fields.mapelId,
      fields.dataSha256,
      fields.manifestSha256,
      fields.archiveStructureSha256,
      fields.nonce,
      String(fields.issuedAtMs),
    ].join('\n');
  }

  function computeBackupSealHmac(canonicalMessage: string): { signature: string; mode: string } {
    const { key, mode } = resolveBackupSigningKey();
    const signature = crypto
      .createHmac('sha256', key)
      .update(canonicalMessage, 'utf8')
      .digest('hex');
    return { signature, mode };
  }

  function parseBackupSealRequestBody(body: Record<string, unknown>) {
    const schemaVersion = sanitizeText(body.schemaVersion, 24);
    const guruId = sanitizeText(body.guruId, 128);
    const tahunAjaran = sanitizeText(body.tahunAjaran, 40);
    const semester = sanitizeText(body.semester, 20);
    const kelasId = sanitizeText(body.kelasId, 128);
    const mapelId = sanitizeText(body.mapelId, 128);
    const dataSha256 = sanitizeText(body.dataSha256, 64).toLowerCase();
    const manifestSha256 = sanitizeText(body.manifestSha256, 64).toLowerCase();
    const archiveStructureSha256 = sanitizeText(body.archiveStructureSha256, 64).toLowerCase();
    const nonce = sanitizeText(body.nonce, 64).toLowerCase();
    const issuedAtMs = Number(body.issuedAtMs);

    if (
      schemaVersion !== '2.0' ||
      !SAFE_DOC_ID_RE.test(guruId) ||
      !tahunAjaran ||
      (semester !== 'Ganjil' && semester !== 'Genap') ||
      !SAFE_DOC_ID_RE.test(kelasId) ||
      !SAFE_DOC_ID_RE.test(mapelId) ||
      !SHA256_HEX_RE.test(dataSha256) ||
      !SHA256_HEX_RE.test(manifestSha256) ||
      !SHA256_HEX_RE.test(archiveStructureSha256) ||
      !BACKUP_NONCE_RE.test(nonce) ||
      !Number.isFinite(issuedAtMs) ||
      issuedAtMs <= 0
    ) {
      return null;
    }

    return {
      schemaVersion,
      guruId,
      tahunAjaran,
      semester,
      kelasId,
      mapelId,
      dataSha256,
      manifestSha256,
      archiveStructureSha256,
      nonce,
      issuedAtMs,
    };
  }

  app.post('/api/backup/sign', apiJsonParser, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const verifiedUser = await authenticateBearerUser(req, res);
    if (!verifiedUser) return;

    if (!(await verifyServerActiveStaff(verifiedUser))) {
      res.status(403).json({ error: 'Akun staf tidak aktif.' });
      return;
    }

    if (!checkBackupRateLimit(verifiedUser.uid)) {
      res.status(429).json({ error: 'Terlalu banyak permintaan penyegelan backup. Coba sebentar lagi.' });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const parsed = parseBackupSealRequestBody(body);
    if (!parsed) {
      res.status(400).json({ error: 'Payload integritas arsip backup tidak valid.' });
      return;
    }

    const isAdmin = await verifyServerAdminAccess(verifiedUser);
    if (!isAdmin && parsed.guruId !== verifiedUser.uid) {
      res.status(403).json({ error: 'Anda tidak berwenang menyegel backup milik akun lain.' });
      return;
    }

    const canonical = buildCanonicalBackupSealMessage(parsed);
    const { signature, mode } = computeBackupSealHmac(canonical);
    const commentFingerprint = crypto
      .createHash('sha256')
      .update(`${signature}:${parsed.archiveStructureSha256}`)
      .digest('hex')
      .slice(0, 32);

    res.status(200).json({
      ok: true,
      alg: 'HMAC-SHA256',
      signature,
      commentSeal: `SIAKAD-PRESISI-SEAL-V2:${commentFingerprint}`,
      keyMode: mode,
    });
  });

  app.post('/api/backup/verify', apiJsonParser, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const verifiedUser = await authenticateBearerUser(req, res);
    if (!verifiedUser) return;

    if (!(await verifyServerActiveStaff(verifiedUser))) {
      res.status(403).json({ error: 'Akun staf tidak aktif.' });
      return;
    }

    if (!checkBackupRateLimit(verifiedUser.uid)) {
      res.status(429).json({ error: 'Terlalu banyak permintaan verifikasi backup. Coba sebentar lagi.' });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const parsed = parseBackupSealRequestBody(body);
    const providedSignature = sanitizeText(body.signature, 64).toLowerCase();
    const providedCommentSeal = sanitizeText(body.commentSeal, 128);

    if (!parsed || !SHA256_HEX_RE.test(providedSignature)) {
      res.status(200).json({
        valid: false,
        reason: 'Tanda tangan kriptografi atau metadata integritas tidak valid.',
      });
      return;
    }

    const isAdmin = await verifyServerAdminAccess(verifiedUser);
    if (!isAdmin && parsed.guruId !== verifiedUser.uid) {
      res.status(200).json({
        valid: false,
        reason: 'Arsip backup ini terikat ke akun guru lain dan tidak dapat dipulihkan oleh akun Anda.',
      });
      return;
    }

    const canonical = buildCanonicalBackupSealMessage(parsed);
    const { signature: expectedSignature } = computeBackupSealHmac(canonical);
    const expectedCommentFingerprint = crypto
      .createHash('sha256')
      .update(`${expectedSignature}:${parsed.archiveStructureSha256}`)
      .digest('hex')
      .slice(0, 32);
    const expectedCommentSeal = `SIAKAD-PRESISI-SEAL-V2:${expectedCommentFingerprint}`;

    const sigBufA = Buffer.from(providedSignature, 'hex');
    const sigBufB = Buffer.from(expectedSignature, 'hex');
    const sigValid =
      sigBufA.length === sigBufB.length && crypto.timingSafeEqual(sigBufA, sigBufB);

    const commentBufA = Buffer.from(providedCommentSeal, 'utf8');
    const commentBufB = Buffer.from(expectedCommentSeal, 'utf8');
    const commentValid =
      commentBufA.length === commentBufB.length && crypto.timingSafeEqual(commentBufA, commentBufB);

    if (!sigValid || !commentValid) {
      res.status(200).json({
        valid: false,
        reason:
          'Segel keamanan arsip tidak cocok. File backup terdeteksi pernah dibongkar, dimodifikasi, atau dikemas ulang sehingga dianggap korup.',
      });
      return;
    }

    res.status(200).json({
      valid: true,
    });
  });

  // ==================== LINK PREVIEW (OPENGRAPH CARD) ====================

  const LINK_PREVIEW_RATE_WINDOW_MS = 60_000;
  const LINK_PREVIEW_RATE_MAX = 20;
  const LINK_PREVIEW_MAX_HTML_BYTES = 262_144; // 256 KB
  const LINK_PREVIEW_TIMEOUT_MS = 6_000;
  const LINK_PREVIEW_MAX_REDIRECTS = 3;
  const linkPreviewRateMap = new Map<string, number[]>();

  function checkLinkPreviewRateLimit(uid: string): boolean {
    const now = Date.now();
    const list = linkPreviewRateMap.get(uid) || [];
    const recent = list.filter((ts) => now - ts < LINK_PREVIEW_RATE_WINDOW_MS);
    if (recent.length >= LINK_PREVIEW_RATE_MAX) {
      linkPreviewRateMap.set(uid, recent);
      return false;
    }
    recent.push(now);
    linkPreviewRateMap.set(uid, recent);
    if (linkPreviewRateMap.size > 500) {
      for (const [key, timestamps] of linkPreviewRateMap.entries()) {
        if (timestamps.every((ts) => now - ts >= LINK_PREVIEW_RATE_WINDOW_MS)) {
          linkPreviewRateMap.delete(key);
        }
      }
    }
    return true;
  }

  function isPrivateIpv4(ip: string): boolean {
    const parts = ip.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b, c] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // Private 172.16.0.0/12
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 192 && b === 168) return true; // Private 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmark
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  function isPrivateOrReservedIp(rawIp: string): boolean {
    const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
    const version = net.isIP(ip);
    if (version === 4) {
      return isPrivateIpv4(ip);
    }
    if (version === 6) {
      if (ip === '::' || ip === '::1') return true;
      if (ip.startsWith('::ffff:')) {
        const mapped = ip.slice(7);
        if (net.isIP(mapped) === 4) {
          return isPrivateIpv4(mapped);
        }
        const hexParts = mapped.split(':');
        if (hexParts.length === 2) {
          const hi = parseInt(hexParts[0], 16);
          const lo = parseInt(hexParts[1], 16);
          if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
            const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
            return isPrivateIpv4(v4);
          }
        }
        return true;
      }
      const firstHextet = parseInt(ip.split(':')[0] || '0', 16);
      if (Number.isNaN(firstHextet)) return true;
      // Unique local fc00::/7, link-local fe80::/10, multicast ff00::/8
      if ((firstHextet & 0xfe00) === 0xfc00) return true;
      if ((firstHextet & 0xffc0) === 0xfe80) return true;
      if ((firstHextet & 0xff00) === 0xff00) return true;
      if (ip.startsWith('2001:db8:') || ip.startsWith('2001:0db8:')) return true;
      return false;
    }
    return true;
  }

  function isBlockedHostname(hostname: string): boolean {
    const lower = hostname.trim().toLowerCase().replace(/\.+$/, '');
    if (!lower) return true;
    if (
      lower === 'localhost' ||
      lower.endsWith('.localhost') ||
      lower.endsWith('.local') ||
      lower.endsWith('.internal') ||
      lower.endsWith('.home.arpa') ||
      lower === 'metadata.google.internal'
    ) {
      return true;
    }
    const bare = lower.replace(/^\[|\]$/g, '');
    if (net.isIP(bare) !== 0) {
      return isPrivateOrReservedIp(bare);
    }
    return !lower.includes('.');
  }

  async function validatePublicPreviewUrl(rawUrl: string): Promise<URL> {
    if (!rawUrl || rawUrl.length > 2048) {
      throw new Error('URL tautan tidak valid atau terlalu panjang.');
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error('Format URL tautan tidak valid.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Hanya tautan HTTP atau HTTPS yang diizinkan.');
    }
    if (parsed.username || parsed.password) {
      throw new Error('Tautan tidak boleh mengandung kredensial.');
    }
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
      throw new Error('Port khusus pada tautan tidak diizinkan.');
    }
    if (isBlockedHostname(parsed.hostname)) {
      throw new Error('Alamat lokal atau internal tidak diizinkan.');
    }

    const bareHost = parsed.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(bareHost) !== 0) {
      if (isPrivateOrReservedIp(bareHost)) {
        throw new Error('Alamat jaringan lokal atau internal tidak diizinkan.');
      }
      return parsed;
    }

    const records = await dns.lookup(bareHost, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      throw new Error('Domain tautan tidak dapat ditemukan.');
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error('Alamat tujuan mengarah ke jaringan internal yang tidak diizinkan.');
      }
    }
    return parsed;
  }

  function decodeHtmlEntities(input: string): string {
    return input
      .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
        const cp = parseInt(hex, 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
      })
      .replace(/&#(\d+);/g, (_m, dec: string) => {
        const cp = parseInt(dec, 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
      })
      .replace(/&nbsp;/gi, ' ')
      .replace(/&quot;/gi, '"')
      .replace(/&apos;|&#39;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&');
  }

  function cleanPreviewText(raw: string, maxLen: number): string {
    return decodeHtmlEntities(raw)
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);
  }

  function extractHtmlLinkMeta(html: string, baseUrl: string): {
    title: string;
    description: string;
    image: string;
    siteName: string;
  } {
    const metaTags: Array<Record<string, string>> = [];
    const metaRe = /<meta\s+([^>]{1,1500})>/gi;
    let m: RegExpExecArray | null;
    while ((m = metaRe.exec(html)) !== null) {
      const attrs: Record<string, string> = {};
      const attrRe = /([a-zA-Z0-9:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
      let a: RegExpExecArray | null;
      while ((a = attrRe.exec(m[1])) !== null) {
        const key = a[1].toLowerCase();
        const val = a[2] ?? a[3] ?? a[4] ?? '';
        attrs[key] = val;
      }
      if (attrs.content && (attrs.property || attrs.name)) {
        metaTags.push(attrs);
      }
    }

    const findMeta = (keys: string[]): string => {
      for (const k of keys) {
        const hit = metaTags.find(
          (tag) =>
            (tag.property || '').toLowerCase() === k || (tag.name || '').toLowerCase() === k,
        );
        if (hit?.content?.trim()) return hit.content.trim();
      }
      return '';
    };

    const titleTagMatch = /<title[^>]*>([\s\S]{1,400}?)<\/title>/i.exec(html);
    const rawTitle =
      findMeta(['og:title', 'twitter:title']) || (titleTagMatch ? titleTagMatch[1] : '');
    const rawDesc = findMeta(['og:description', 'twitter:description', 'description']);
    const rawSiteName = findMeta(['og:site_name', 'application-name']);
    const rawImage = findMeta(['og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src']);

    let safeImage = '';
    if (rawImage) {
      try {
        const resolvedImg = new URL(decodeHtmlEntities(rawImage).trim(), baseUrl);
        if (
          (resolvedImg.protocol === 'http:' || resolvedImg.protocol === 'https:') &&
          !resolvedImg.username &&
          !resolvedImg.password &&
          !isBlockedHostname(resolvedImg.hostname)
        ) {
          safeImage = resolvedImg.toString().slice(0, 1000);
        }
      } catch {
        safeImage = '';
      }
    }

    const hostFallback = (() => {
      try {
        return new URL(baseUrl).hostname.replace(/^www\./i, '');
      } catch {
        return '';
      }
    })();

    return {
      title: cleanPreviewText(rawTitle || hostFallback, 200),
      description: cleanPreviewText(rawDesc, 400),
      image: safeImage,
      siteName: cleanPreviewText(rawSiteName || hostFallback, 100),
    };
  }

  app.post('/api/link-preview', apiJsonParser, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const authUser = await authenticateBearerUser(req, res);
    if (!authUser) return;

    if (!(await verifyServerActiveStaff(authUser))) {
      res.status(403).json({ error: 'Hanya akun staf aktif yang dapat mengambil pratinjau tautan.' });
      return;
    }

    if (!checkLinkPreviewRateLimit(authUser.uid)) {
      res.status(429).json({ error: 'Terlalu banyak permintaan pratinjau tautan. Coba lagi sebentar.' });
      return;
    }

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    let currentUrl: URL;
    try {
      currentUrl = await validatePublicPreviewUrl(rawUrl);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'URL tautan tidak valid.',
      });
      return;
    }

    const fallbackHost = currentUrl.hostname.replace(/^www\./i, '');
    const buildFallback = (urlStr: string) => ({
      url: urlStr.slice(0, 1000),
      title: fallbackHost.slice(0, 200),
      description: '',
      image: '',
      siteName: fallbackHost.slice(0, 100),
      fallback: true,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LINK_PREVIEW_TIMEOUT_MS);

    try {
      let response: globalThis.Response | null = null;
      let hops = 0;

      while (hops <= LINK_PREVIEW_MAX_REDIRECTS) {
        response = await fetch(currentUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (compatible; SIAKADPresisiLinkPreview/1.0; +https://siakad.local)',
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
            'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
          },
        });

        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          if (!location || hops === LINK_PREVIEW_MAX_REDIRECTS) {
            break;
          }
          const nextTarget = new URL(location, currentUrl.toString()).toString();
          currentUrl = await validatePublicPreviewUrl(nextTarget);
          hops += 1;
          continue;
        }
        break;
      }

      const finalUrlStr = currentUrl.toString().slice(0, 1000);
      if (!response || !response.ok) {
        res.status(200).json(buildFallback(finalUrlStr));
        return;
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
        res.status(200).json(buildFallback(finalUrlStr));
        return;
      }

      let html = '';
      if (response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let bytesRead = 0;
        while (bytesRead < LINK_PREVIEW_MAX_HTML_BYTES) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            bytesRead += value.byteLength;
            html += decoder.decode(value, { stream: true });
            if (/<\/head>/i.test(html)) {
              try {
                await reader.cancel();
              } catch {
                // Ignore cancel errors
              }
              break;
            }
          }
        }
        html += decoder.decode();
      }

      const extracted = extractHtmlLinkMeta(html, finalUrlStr);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.status(200).json({
        url: finalUrlStr,
        title: extracted.title || fallbackHost.slice(0, 200),
        description: extracted.description,
        image: extracted.image,
        siteName: extracted.siteName || fallbackHost.slice(0, 100),
        fallback: false,
      });
    } catch (err) {
      if (err instanceof Error && /tidak diizinkan|kredensial|Port khusus/i.test(err.message)) {
        res.status(400).json({ error: err.message });
        return;
      }
      res.status(200).json(buildFallback(currentUrl.toString()));
    } finally {
      clearTimeout(timer);
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    // HMR is disabled in this environment; serve a WebSocket-free /@vite/client shim
    // so CSS style injection works cleanly without opening failing wss://:24678 connections.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    decline: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const parsed = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (parsed.search ? '&' + parsed.search.slice(1) : '') + (parsed.hash || '');
}
export class ErrorOverlay {
  constructor(err) {
    this.err = err;
  }
  close() {}
}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    // Explicitly serve only /.well-known (e.g. Android TWA assetlinks.json) while denying all other dotfiles
    app.use(
      '/.well-known',
      express.static(path.join(distDir, '.well-known'), {
        dotfiles: 'ignore',
        setHeaders: (res, filePath) => {
          res.setHeader('Access-Control-Allow-Origin', '*');
          if (filePath.endsWith('.json')) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
          }
        },
      }),
    );
    app.use(
      express.static(distDir, {
        dotfiles: 'deny',
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.endsWith('.webmanifest') || normalized.endsWith('/manifest.json')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
            res.setHeader('Access-Control-Allow-Origin', '*');
          } else if (
            /\/(?:sw|registerSW)\.js$/i.test(normalized) ||
            /\/workbox-[^/]+\.js$/i.test(normalized)
          ) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (
            normalized.includes('/screenshots/') ||
            /\/(?:pwa-[^/]+\.png|apple-touch-icon\.png|favicon\.svg)$/i.test(normalized)
          ) {
            res.setHeader('Access-Control-Allow-Origin', '*');
          }
        },
      }),
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      if (req.path.startsWith('/.well-known/')) {
        res.status(404).end();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Sanitized Express error handler: never expose stack traces or raw parser internals
  app.use((err: unknown, req: Request, res: Response, _next: express.NextFunction) => {
    const statusErr = err as { status?: number; type?: string };
    if (statusErr?.type === 'entity.too.large' || statusErr?.status === 413) {
      res.status(413).json({ error: 'Ukuran payload melebihi batas aman server.' });
      return;
    }
    if (err instanceof SyntaxError && statusErr?.status === 400) {
      res.status(400).json({ error: 'Format payload JSON tidak valid.' });
      return;
    }
    console.error(`Unhandled server error on ${req.method} ${req.path}:`, err);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Terjadi kesalahan internal pada server.' });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
