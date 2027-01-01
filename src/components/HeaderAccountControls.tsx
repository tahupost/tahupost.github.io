import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  AlertTriangle,
  ArchiveRestore,
  Bell,
  Camera,
  Check,
  CheckCheck,
  ChevronRight,
  CloudOff,
  Copy,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  HelpCircle,
  Info,
  KeyRound,
  LogOut,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  User as UserIcon,
  UserCheck,
  UserCog,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import type { AdminViewMode, OperatorViewMode } from '../context/AuthContext';
import { useSyncStatus } from '../context/SyncContext';
import {
  buildOptimizedAvatarUrl,
  deleteProfilePhotoFromCloudinary,
  uploadProfilePhotoToCloudinary,
} from '../lib/cloudinaryClient';
import {
  createSystemNotification,
  deleteSystemNotification,
  listGradingLockOverridesForTeacher,
  listSystemNotifications,
  saveUserNotificationReadIds,
  subscribeSystemNotifications,
  subscribeUserNotificationReadState,
  updateOwnStaffProfile,
} from '../services/academicService';
import {
  FIELD_LIMITS,
  GradingLockOverride,
  GradingPolicySettings,
  NotificationCategory,
  NotificationTargetAudience,
  SchoolClass,
  StaffAccount,
  SystemNotification,
} from '../types/academic';
import {
  formatIndonesianNameWithDegrees,
  parseIndonesianNameAndDegrees,
} from '../utils/indonesianDegrees';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { isElectronDesktop, isWindowsDesktopBrowser } from '../utils/desktopBridge';
import { BackupRestoreModal } from './BackupRestoreModal';
import { DegreePicker } from './DegreePicker';
import { DROPDOWN_MOTION, ModalOverlay } from './MotionPrimitives';
import { SeamlessSelect } from './SeamlessSelect';
import {
  HeaderIconButtonSkeleton,
  HeaderProfileAvatarSkeleton,
  NotificationListSkeleton,
  ProfilePopoverIdentitySkeleton,
  SkeletonBox,
} from './SkeletonPrimitives';

const NOTIF_PILL_SPRING = {
  type: 'spring' as const,
  stiffness: 450,
  damping: 35,
  mass: 0.72,
};

const PRIMARY_ADMIN_CONTACT_EMAIL = 'admin@tahupost.net';
const WINDOWS_DESKTOP_RELEASES_URL =
  'https://github.com/tahupost/tahupost.github.io/releases/latest';
const WINDOWS_DESKTOP_RELEASES_API_URL =
  'https://api.github.com/repos/tahupost/tahupost.github.io/releases/latest';

interface WindowsReleaseInfo {
  tagName: string;
  releaseUrl: string;
  installerUrl: string | null;
  installerSizeBytes: number | null;
  portableUrl: string | null;
  portableSizeBytes: number | null;
}

function formatAssetSizeMb(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface HeaderAccountControlsProps {
  staffProfile: StaffAccount | null;
  firebaseUser: User | null;
  isOnline: boolean;
  isAdmin: boolean;
  isActualAdmin: boolean;
  isOperator: boolean;
  isActualOperator: boolean;
  canSendNotifications?: boolean;
  showOperatorViewSwitcher: boolean;
  adminViewMode: AdminViewMode;
  onSwitchAdminViewMode: (mode: AdminViewMode) => void;
  operatorViewMode: OperatorViewMode;
  onSwitchOperatorViewMode: (mode: OperatorViewMode) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  isFullscreen: boolean;
  isPwaApp: boolean;
  onToggleFullscreen: () => void;
  gradingPolicy: GradingPolicySettings;
  onLogout: () => Promise<void>;
  onRefreshProfile: () => Promise<void>;
  onOpenGradingPolicy?: () => void;
  onOpenUnlockPanel?: () => void;
  isHeaderLoading?: boolean;
  profileRefreshing?: boolean;
  classes?: SchoolClass[];
  selectedClassId?: string;
  selectedSubjectId?: string;
  onRestoreComplete?: (targetClassId: string, targetSubjectId: string) => void;
}

type UnifiedNotificationSource = 'admin' | 'system';

interface UnifiedNotificationItem {
  id: string;
  source: UnifiedNotificationSource;
  category: NotificationCategory;
  title: string;
  message: string;
  senderLabel: string;
  timestampMs: number;
  targetBadge?: string;
  canDelete?: boolean;
  persistentUnread?: boolean;
  actionLabel?: string;
  onAction?: () => void;
}

function resolveTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'object' && val !== null) {
    const rec = val as { toMillis?: () => number; seconds?: number };
    if (typeof rec.toMillis === 'function') return rec.toMillis();
    if (typeof rec.seconds === 'number') return rec.seconds * 1000;
  }
  return 0;
}

function formatRelativeTimeId(tsMs: number): string {
  if (!tsMs) return 'Baru saja';
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} hari lalu`;
  return new Date(tsMs).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatExpiryTimeId(ms: number): string {
  try {
    return new Date(ms).toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getInitials(name: string): string {
  const cleaned = name
    .replace(/,.*$/, '')
    .replace(/^(Dr\.|Prof\.|Ir\.|H\.|Hj\.|Drs\.|Dra\.)\s+/i, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getReadNotifsStorageKey(email?: string | null): string {
  const norm = (email || 'guest').trim().toLowerCase();
  return `siakad_read_notifications_${norm}`;
}

function loadReadNotificationIds(email?: string | null): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(getReadNotifsStorageKey(email));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((item): item is string => typeof item === 'string'));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function saveReadNotificationIds(email: string | null | undefined, ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = Array.from(ids).slice(-FIELD_LIMITS.notificationReadIdsMax);
    window.localStorage.setItem(getReadNotifsStorageKey(email), JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

async function compressAvatarFileToUploadPayload(
  file: File,
): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak didukung.'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Gagal memproses gambar di browser.'));
          return;
        }
        const minDim = Math.min(img.width, img.height);
        const sx = Math.max(0, (img.width - minDim) / 2);
        const sy = Math.max(0, (img.height - minDim) / 2);
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);

        const maxDataUrlChars = 480_000;
        const qualities = [0.84, 0.72, 0.58];
        for (const q of qualities) {
          const webp = canvas.toDataURL('image/webp', q);
          if (webp.startsWith('data:image/webp') && webp.length <= maxDataUrlChars) {
            resolve({ dataUrl: webp, mimeType: 'image/webp' });
            return;
          }
          const jpeg = canvas.toDataURL('image/jpeg', q);
          if (jpeg.length <= maxDataUrlChars) {
            resolve({ dataUrl: jpeg, mimeType: 'image/jpeg' });
            return;
          }
        }
        reject(new Error('Ukuran foto terlalu besar. Pilih gambar lain yang lebih kecil.'));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function getTargetAudienceLabel(target: NotificationTargetAudience, email?: string): string {
  switch (target) {
    case 'all':
      return 'Semua Pengguna';
    case 'guru':
      return 'Khusus Guru';
    case 'operator':
      return 'Khusus Operator';
    case 'admin':
      return 'Khusus Admin';
    case 'email':
      return email ? `Pribadi · ${email}` : 'Pengguna Tertentu';
    default:
      return 'Semua Pengguna';
  }
}

export const HeaderAccountControls: React.FC<HeaderAccountControlsProps> = ({
  staffProfile,
  firebaseUser,
  isOnline,
  isAdmin,
  isActualAdmin,
  isOperator,
  isActualOperator,
  canSendNotifications,
  showOperatorViewSwitcher,
  adminViewMode,
  onSwitchAdminViewMode,
  operatorViewMode,
  onSwitchOperatorViewMode,
  darkMode,
  onToggleDarkMode,
  isFullscreen,
  isPwaApp,
  onToggleFullscreen,
  gradingPolicy,
  onLogout,
  onRefreshProfile,
  onOpenGradingPolicy,
  onOpenUnlockPanel,
  isHeaderLoading = false,
  profileRefreshing = false,
  classes = [],
  selectedClassId,
  selectedSubjectId,
  onRestoreComplete,
}) => {
  const {
    syncStatus,
    isOnline: syncOnline,
    hasPendingWrites,
    lastSyncedAt,
    sharedDeviceMode,
    setSharedDeviceMode,
    clearLocalCache,
    clearingCache,
  } = useSyncStatus();
  const effectiveOnline = isOnline && syncOnline;
  const effectiveCanSendNotifications = Boolean(canSendNotifications ?? isAdmin);
  const effectiveNotifQueryRole: StaffAccount['role'] =
    isActualAdmin && adminViewMode === 'guru' ? 'guru' : staffProfile?.role || 'guru';
  const userUid = (firebaseUser?.uid || '').trim();
  const userEmail = (staffProfile?.email || firebaseUser?.email || '').trim().toLowerCase();
  const displayName =
    staffProfile?.displayName?.trim() ||
    firebaseUser?.displayName?.trim() ||
    userEmail ||
    'Pengguna SIAKAD';

  const savedCloudinaryPhotoUrl = staffProfile?.photoUrl?.trim() || '';
  const savedCloudinaryPublicId = staffProfile?.photoCloudinaryPublicId?.trim() || '';
  const legacyPhotoDataUrl = !savedCloudinaryPhotoUrl
    ? staffProfile?.photoDataUrl?.trim() || ''
    : '';
  const googlePhoto = firebaseUser?.photoURL?.trim() || '';
  const activeAvatarUrl =
    buildOptimizedAvatarUrl(savedCloudinaryPhotoUrl, 96) || legacyPhotoDataUrl || googlePhoto;
  const modalExistingAvatarUrl =
    buildOptimizedAvatarUrl(savedCloudinaryPhotoUrl, 160) || legacyPhotoDataUrl;

  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const [avatarLoaded, setAvatarLoaded] = useState(() => !activeAvatarUrl);
  const avatarImgRef = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    setAvatarLoadFailed(false);
    if (!activeAvatarUrl) {
      setAvatarLoaded(true);
      return;
    }
    const imgEl = avatarImgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      setAvatarLoaded(true);
    } else {
      setAvatarLoaded(false);
    }
  }, [activeAvatarUrl]);

  // Popover open states
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [backupRestoreOpen, setBackupRestoreOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);
  const profileContainerRef = useRef<HTMLDivElement | null>(null);
  const profilePopoverRef = useRef<HTMLDivElement | null>(null);

  // Notifications state (real-time synced across devices via Firestore)
  const [adminNotifications, setAdminNotifications] = useState<SystemNotification[]>([]);
  const [teacherOverrides, setTeacherOverrides] = useState<GradingLockOverride[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [hasLoadedNotifsOnce, setHasLoadedNotifsOnce] = useState(false);
  const [hasLoadedReadStateOnce, setHasLoadedReadStateOnce] = useState(false);
  const [notifForceRefreshing, setNotifForceRefreshing] = useState(false);
  const [readIds, setReadIds] = useState<Set<string>>(() => loadReadNotificationIds(userEmail));
  const [deletingNotifId, setDeletingNotifId] = useState<string | null>(null);
  const latestReadIdsRef = useRef<Set<string>>(readIds);
  const pendingLocalReadIdsRef = useRef<Set<string>>(new Set());
  const persistReadTimerRef = useRef<number | null>(null);
  const migratedLegacyReadIdsRef = useRef<boolean>(false);

  // Admin broadcast modal
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTitle, setComposeTitle] = useState('');
  const [composeMessage, setComposeMessage] = useState('');
  const [composeCategory, setComposeCategory] = useState<NotificationCategory>('info');
  const [composeTarget, setComposeTarget] = useState<NotificationTargetAudience>('all');
  const [composeTargetEmail, setComposeTargetEmail] = useState('');
  const [composeSaving, setComposeSaving] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);

  // Edit Profile modal
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [profileBaseName, setProfileBaseName] = useState('');
  const [profileDegrees, setProfileDegrees] = useState<string[]>([]);
  const [profileNip, setProfileNip] = useState('');
  const [profilePhotoDraft, setProfilePhotoDraft] = useState('');
  const [profilePhotoPendingUpload, setProfilePhotoPendingUpload] = useState<{
    dataBase64: string;
    mimeType: string;
  } | null>(null);
  const [profilePhotoResetToGoogle, setProfilePhotoResetToGoogle] = useState(false);
  const [profilePhotoProcessing, setProfilePhotoProcessing] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccessMsg, setProfileSuccessMsg] = useState<string | null>(null);
  const photoFileInputRef = useRef<HTMLInputElement | null>(null);

  // Help & Settings modal
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [copiedDiagnostic, setCopiedDiagnostic] = useState(false);
  const [refreshingSync, setRefreshingSync] = useState(false);
  const [focusSyncSection, setFocusSyncSection] = useState(false);
  const [cacheClearFeedback, setCacheClearFeedback] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);
  const syncSectionRef = useRef<HTMLDivElement | null>(null);

  // In-app PWA install state & iOS Safari guide modal
  const { isInstallable, isInstalled, isIOS, install: installPwaApp } = usePWAInstall();
  const [iosInstallModalOpen, setIosInstallModalOpen] = useState(false);
  const [installingPwa, setInstallingPwa] = useState(false);
  const showInstallPwaAction = !isPwaApp && !isInstalled && (isInstallable || isIOS);

  // Windows Desktop GitHub Releases download state (only shown on Windows desktop web browsers)
  const showWindowsDesktopDownload = useMemo(() => isWindowsDesktopBrowser(), []);
  const [windowsReleaseInfo, setWindowsReleaseInfo] = useState<WindowsReleaseInfo | null>(null);
  const [loadingWindowsRelease, setLoadingWindowsRelease] = useState(false);
  const windowsReleaseAttemptedRef = useRef(false);

  useEffect(() => {
    if (
      !helpModalOpen ||
      !showWindowsDesktopDownload ||
      !effectiveOnline ||
      windowsReleaseAttemptedRef.current
    ) {
      return;
    }
    windowsReleaseAttemptedRef.current = true;
    const controller = new AbortController();
    setLoadingWindowsRelease(true);

    void fetch(WINDOWS_DESKTOP_RELEASES_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {
          tag_name?: string;
          html_url?: string;
          assets?: Array<{
            name?: string;
            browser_download_url?: string;
            size?: number;
          }>;
        };
      })
      .then((data) => {
        if (!data) return;
        const assets = Array.isArray(data.assets) ? data.assets : [];
        const exeAssets = assets.filter(
          (a) =>
            typeof a.name === 'string' &&
            a.name.toLowerCase().endsWith('.exe') &&
            !a.name.toLowerCase().endsWith('.blockmap') &&
            typeof a.browser_download_url === 'string',
        );
        const installerAsset =
          exeAssets.find((a) => /setup/i.test(a.name || '')) ||
          exeAssets.find((a) => !/portable/i.test(a.name || '')) ||
          null;
        const portableAsset = exeAssets.find((a) => /portable/i.test(a.name || '')) || null;

        setWindowsReleaseInfo({
          tagName: typeof data.tag_name === 'string' ? data.tag_name : '',
          releaseUrl:
            typeof data.html_url === 'string' && data.html_url
              ? data.html_url
              : WINDOWS_DESKTOP_RELEASES_URL,
          installerUrl: installerAsset?.browser_download_url || null,
          installerSizeBytes:
            typeof installerAsset?.size === 'number' ? installerAsset.size : null,
          portableUrl: portableAsset?.browser_download_url || null,
          portableSizeBytes:
            typeof portableAsset?.size === 'number' ? portableAsset.size : null,
        });
      })
      .catch(() => {
        // Fallback link to GitHub Releases remains available
      })
      .finally(() => {
        setLoadingWindowsRelease(false);
      });

    return () => {
      controller.abort();
    };
  }, [helpModalOpen, showWindowsDesktopDownload, effectiveOnline]);

  const handleInstallPwaClick = useCallback(async () => {
    setProfileOpen(false);
    if (isIOS) {
      setHelpModalOpen(false);
      setIosInstallModalOpen(true);
      return;
    }
    if (!isInstallable || installingPwa) return;
    setInstallingPwa(true);
    try {
      await installPwaApp();
    } finally {
      setInstallingPwa(false);
    }
  }, [isIOS, isInstallable, installingPwa, installPwaApp]);

  useEffect(() => {
    if (!helpModalOpen || !focusSyncSection) return;
    const clearHighlight = window.setTimeout(() => {
      setFocusSyncSection(false);
    }, 1800);
    return () => {
      window.clearTimeout(clearHighlight);
    };
  }, [helpModalOpen, focusSyncSection]);

  const openSyncSettingsSection = useCallback(() => {
    setProfileOpen(false);
    setCacheClearFeedback(null);
    setFocusSyncSection(true);
    setHelpModalOpen(true);
  }, []);

  const formatLastSyncedAtId = (ts: number | null): string => {
    if (!ts) return 'Belum tercatat';
    try {
      const d = new Date(ts);
      const now = new Date();
      const sameDay =
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate();
      const timeStr = d.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
      if (sameDay) return `Hari ini, ${timeStr}`;
      return d.toLocaleString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return 'Baru saja';
    }
  };

  const syncDotClass =
    syncStatus === 'online'
      ? 'bg-emerald-500'
      : syncStatus === 'syncing'
        ? 'bg-amber-400 animate-pulse'
        : 'bg-rose-500';

  const syncStatusShortLabel =
    syncStatus === 'online'
      ? 'Online'
      : syncStatus === 'syncing'
        ? 'Menyinkronkan...'
        : 'Mode Offline';

  const syncBoxCopy =
    syncStatus === 'online'
      ? 'Online · Semua data telah terkirim ke server dan antrean sementara sudah kosong.'
      : syncStatus === 'syncing'
        ? 'Menyinkronkan · Mengirim data sementara ke server. Mohon jangan tutup halaman dulu.'
        : 'Mode Offline · Perubahan disimpan sementara di perangkat dan akan dikirim otomatis saat internet kembali.';

  useEffect(() => {
    latestReadIdsRef.current = readIds;
  }, [readIds]);

  const flushReadIdsToCloud = useCallback(
    async (idsToSave: Set<string>, targetUid: string) => {
      if (!targetUid) return;
      const snapshotList = Array.from(idsToSave).slice(-FIELD_LIMITS.notificationReadIdsMax);
      try {
        await saveUserNotificationReadIds(targetUid, snapshotList);
        snapshotList.forEach((id) => pendingLocalReadIdsRef.current.delete(id));
      } catch (err) {
        console.warn('Gagal menyinkronkan status baca notifikasi ke cloud:', err);
      }
    },
    [],
  );

  const scheduleCloudReadIdsSync = useCallback(
    (nextSet: Set<string>) => {
      latestReadIdsRef.current = nextSet;
      saveReadNotificationIds(userEmail, nextSet);
      if (!userUid) return;
      if (persistReadTimerRef.current !== null) {
        window.clearTimeout(persistReadTimerRef.current);
      }
      persistReadTimerRef.current = window.setTimeout(() => {
        persistReadTimerRef.current = null;
        void flushReadIdsToCloud(latestReadIdsRef.current, userUid);
      }, 220);
    },
    [userEmail, userUid, flushReadIdsToCloud],
  );

  // Real-time cross-device sync for user's notification read state (Firestore is source of truth)
  useEffect(() => {
    pendingLocalReadIdsRef.current.clear();
    migratedLegacyReadIdsRef.current = false;
    const localWarmCache = loadReadNotificationIds(userEmail);
    setReadIds(localWarmCache);
    latestReadIdsRef.current = localWarmCache;

    if (!userUid || !staffProfile) {
      setHasLoadedReadStateOnce(true);
      return;
    }

    setHasLoadedReadStateOnce(!isOnline);
    const unsub = subscribeUserNotificationReadState(
      userUid,
      ({ exists, readIds: remoteIds }) => {
        if (exists) {
          const merged = new Set<string>(remoteIds);
          pendingLocalReadIdsRef.current.forEach((id) => merged.add(id));
          setReadIds(merged);
          latestReadIdsRef.current = merged;
          saveReadNotificationIds(userEmail, merged);
        } else if (!migratedLegacyReadIdsRef.current && localWarmCache.size > 0) {
          migratedLegacyReadIdsRef.current = true;
          const seeded = new Set<string>(localWarmCache);
          pendingLocalReadIdsRef.current.forEach((id) => seeded.add(id));
          setReadIds(seeded);
          latestReadIdsRef.current = seeded;
          void flushReadIdsToCloud(seeded, userUid);
        } else {
          const next = new Set<string>(pendingLocalReadIdsRef.current);
          setReadIds(next);
          latestReadIdsRef.current = next;
          saveReadNotificationIds(userEmail, next);
        }
        setHasLoadedReadStateOnce(true);
      },
      () => {
        setHasLoadedReadStateOnce(true);
      },
    );

    return () => {
      unsub();
      if (persistReadTimerRef.current !== null) {
        window.clearTimeout(persistReadTimerRef.current);
        persistReadTimerRef.current = null;
        if (pendingLocalReadIdsRef.current.size > 0) {
          void flushReadIdsToCloud(latestReadIdsRef.current, userUid);
        }
      }
    };
  }, [userUid, userEmail, staffProfile?.id, isOnline, flushReadIdsToCloud]);

  const fetchNotifications = useCallback(
    async (forceRefresh = false) => {
      if (!userEmail || !staffProfile) return;
      setNotifLoading(true);
      if (forceRefresh) setNotifForceRefreshing(true);
      try {
        const [notifs, overrides] = await Promise.all([
          listSystemNotifications({
            isAdmin: effectiveCanSendNotifications,
            role: effectiveNotifQueryRole,
            email: userEmail,
            forceRefresh,
          }),
          listGradingLockOverridesForTeacher(userEmail, forceRefresh).catch(() => []),
        ]);
        setAdminNotifications(notifs);
        const now = Date.now();
        setTeacherOverrides(overrides.filter((o) => o.active && o.expiresAtMs > now));
      } catch (err) {
        console.warn('Gagal memuat notifikasi:', err);
      } finally {
        setNotifLoading(false);
        setNotifForceRefreshing(false);
        setHasLoadedNotifsOnce(true);
      }
    },
    [userEmail, staffProfile, effectiveCanSendNotifications, effectiveNotifQueryRole],
  );

  // Real-time cross-device subscription for admin/operator broadcasts + initial load of teacher lock overrides
  useEffect(() => {
    if (!userEmail || !staffProfile || !userUid) return;
    setNotifLoading(true);
    let overridesDone = false;
    let notifsDone = false;

    const finishInitialIfReady = () => {
      if (notifsDone) {
        setHasLoadedNotifsOnce(true);
      }
      if (notifsDone && overridesDone) {
        setNotifLoading(false);
      }
    };

    const unsubNotifs = subscribeSystemNotifications(
      {
        isAdmin: effectiveCanSendNotifications,
        role: effectiveNotifQueryRole,
        email: userEmail,
      },
      (notifs) => {
        setAdminNotifications(notifs);
        notifsDone = true;
        finishInitialIfReady();
      },
      () => {
        notifsDone = true;
        finishInitialIfReady();
      },
    );

    void listGradingLockOverridesForTeacher(userEmail, false)
      .then((overrides) => {
        const now = Date.now();
        setTeacherOverrides(overrides.filter((o) => o.active && o.expiresAtMs > now));
      })
      .catch(() => {})
      .finally(() => {
        overridesDone = true;
        finishInitialIfReady();
      });

    return () => {
      unsubNotifs();
    };
  }, [userUid, userEmail, staffProfile?.role, effectiveCanSendNotifications, effectiveNotifQueryRole]);

  const showNotifButtonSkeleton =
    isHeaderLoading ||
    (!hasLoadedNotifsOnce && notifLoading) ||
    (Boolean(userUid) && isOnline && !hasLoadedReadStateOnce);
  const showAvatarButtonSkeleton = isHeaderLoading || profileRefreshing;

  useEffect(() => {
    if (isHeaderLoading) {
      setNotifOpen(false);
      setProfileOpen(false);
    }
  }, [isHeaderLoading]);

  const handleAvatarImgRef = useCallback((el: HTMLImageElement | null) => {
    avatarImgRef.current = el;
    if (el && el.complete && el.naturalWidth > 0) {
      setAvatarLoaded(true);
    }
  }, []);

  // Close popovers on outside click or Escape
  useEffect(() => {
    if (!notifOpen && !profileOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifOpen && notifContainerRef.current && !notifContainerRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (
        profileOpen &&
        profileContainerRef.current &&
        !profileContainerRef.current.contains(target)
      ) {
        setProfileOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notifOpen, profileOpen]);

  // Prevent mouse wheel, trackpad, and touch gestures over the profile dropdown
  // from scrolling the underlying page/layout layer.
  useEffect(() => {
    if (!profileOpen) return;
    const popoverEl = profilePopoverRef.current;
    if (!popoverEl) return;

    let lastTouchY: number | null = null;

    const handleWheel = (e: WheelEvent) => {
      const canScrollY = popoverEl.scrollHeight > popoverEl.clientHeight + 1;
      if (!canScrollY) {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        return;
      }
      const atTop = popoverEl.scrollTop <= 0 && e.deltaY < 0;
      const atBottom =
        popoverEl.scrollTop + popoverEl.clientHeight >= popoverEl.scrollHeight - 1 &&
        e.deltaY > 0;
      if (atTop || atBottom) {
        if (e.cancelable) e.preventDefault();
      }
      e.stopPropagation();
    };

    const handleTouchStart = (e: TouchEvent) => {
      lastTouchY = e.touches.length === 1 ? e.touches[0].clientY : null;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        return;
      }
      const currentY = e.touches[0].clientY;
      const deltaY = lastTouchY !== null ? lastTouchY - currentY : 0;
      lastTouchY = currentY;

      const canScrollY = popoverEl.scrollHeight > popoverEl.clientHeight + 1;
      if (!canScrollY) {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        return;
      }
      const atTop = popoverEl.scrollTop <= 0 && deltaY < 0;
      const atBottom =
        popoverEl.scrollTop + popoverEl.clientHeight >= popoverEl.scrollHeight - 1 &&
        deltaY > 0;
      if (atTop || atBottom) {
        if (e.cancelable) e.preventDefault();
      }
      e.stopPropagation();
    };

    const handleTouchEnd = () => {
      lastTouchY = null;
    };

    popoverEl.addEventListener('wheel', handleWheel, { passive: false });
    popoverEl.addEventListener('touchstart', handleTouchStart, { passive: true });
    popoverEl.addEventListener('touchmove', handleTouchMove, { passive: false });
    popoverEl.addEventListener('touchend', handleTouchEnd, { passive: true });
    popoverEl.addEventListener('touchcancel', handleTouchEnd, { passive: true });

    return () => {
      popoverEl.removeEventListener('wheel', handleWheel);
      popoverEl.removeEventListener('touchstart', handleTouchStart);
      popoverEl.removeEventListener('touchmove', handleTouchMove);
      popoverEl.removeEventListener('touchend', handleTouchEnd);
      popoverEl.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [profileOpen]);

  // Build unified notifications list (Admin Firestore notices + live System notices)
  const unifiedNotifications = useMemo<UnifiedNotificationItem[]>(() => {
    const items: UnifiedNotificationItem[] = [];

    if (!isOnline) {
      items.push({
        id: 'sys_offline_now',
        source: 'system',
        category: 'urgent',
        title: 'Koneksi Internet Terputus',
        message:
          'Perangkat sedang dalam mode offline. Perubahan data akan disinkronkan kembali setelah jaringan pulih.',
        senderLabel: 'Sistem SIAKAD',
        timestampMs: Date.now(),
        persistentUnread: true,
      });
    }

    const nowMs = Date.now();
    teacherOverrides.forEach((ov) => {
      if (!ov.active || ov.expiresAtMs <= nowMs) return;
      items.push({
        id: `sys_unlock_${ov.id}_${ov.expiresAtMs}`,
        source: 'system',
        category: 'policy',
        title: `Buka Kunci Nilai Aktif · ${ov.activityTitle}`,
        message: `Admin (${ov.grantedByName}) membuka akses edit untuk ${ov.className} · ${ov.subjectName} hingga ${formatExpiryTimeId(ov.expiresAtMs)}.${ov.note ? ` Catatan: ${ov.note}` : ''}`,
        senderLabel: 'Sistem Kebijakan Nilai',
        timestampMs: resolveTimestampMs(ov.updatedAt) || resolveTimestampMs(ov.createdAt) || nowMs,
        actionLabel: onOpenUnlockPanel ? 'Kelola Izin' : undefined,
        onAction: onOpenUnlockPanel
          ? () => {
              setNotifOpen(false);
              onOpenUnlockPanel();
            }
          : undefined,
      });
    });

    if (gradingPolicy.lockEnabled) {
      const policySig = `sys_policy_${gradingPolicy.maxLateDays}_${gradingPolicy.lateDayMaxScores.join('-')}_${gradingPolicy.remedialMaxScore}`;
      items.push({
        id: policySig,
        source: 'system',
        category: 'policy',
        title: `Kebijakan Kunci Asesmen Aktif (H+${gradingPolicy.maxLateDays})`,
        message: `Pengeditan nilai otomatis dikunci setelah H+${gradingPolicy.maxLateDays} dari tanggal asesmen. Nilai remedial maks ${gradingPolicy.remedialMaxScore} dan susulan ${gradingPolicy.susulanMinScore}–${gradingPolicy.susulanMaxScore}.`,
        senderLabel: 'Sistem Kebijakan Nilai',
        timestampMs: resolveTimestampMs(gradingPolicy.updatedAt) || 0,
        actionLabel: isAdmin && onOpenGradingPolicy ? 'Atur Kebijakan' : undefined,
        onAction:
          isAdmin && onOpenGradingPolicy
            ? () => {
                setNotifOpen(false);
                onOpenGradingPolicy();
              }
            : undefined,
      });
    }

    adminNotifications.forEach((n) => {
      items.push({
        id: `admin_${n.id}`,
        source: 'admin',
        category: n.category,
        title: n.title,
        message: n.message,
        senderLabel: n.senderRole === 'operator' ? `${n.senderName} · Operator` : 'Admin',
        timestampMs: resolveTimestampMs(n.createdAt),
        targetBadge: effectiveCanSendNotifications
          ? getTargetAudienceLabel(n.targetAudience, n.targetEmail)
          : undefined,
        canDelete:
          effectiveCanSendNotifications && (isAdmin || (Boolean(userUid) && n.senderUid === userUid)),
      });
    });

    return items.sort((a, b) => {
      if (a.persistentUnread && !b.persistentUnread) return -1;
      if (!a.persistentUnread && b.persistentUnread) return 1;
      return b.timestampMs - a.timestampMs;
    });
  }, [
    isOnline,
    teacherOverrides,
    gradingPolicy,
    adminNotifications,
    isAdmin,
    effectiveCanSendNotifications,
    userUid,
    onOpenGradingPolicy,
    onOpenUnlockPanel,
  ]);

  const showNotifListSkeleton =
    notifLoading && (!hasLoadedNotifsOnce || unifiedNotifications.length === 0 || notifForceRefreshing);

  const unreadCount = useMemo(() => {
    return unifiedNotifications.filter((item) => item.persistentUnread || !readIds.has(item.id))
      .length;
  }, [unifiedNotifications, readIds]);

  const markAsRead = useCallback(
    (id: string) => {
      setReadIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        pendingLocalReadIdsRef.current.add(id);
        scheduleCloudReadIdsSync(next);
        return next;
      });
    },
    [scheduleCloudReadIdsSync],
  );

  const markAllAsRead = useCallback(() => {
    setReadIds((prev) => {
      let changed = false;
      const next = new Set(prev);
      unifiedNotifications.forEach((item) => {
        if (!item.persistentUnread && !next.has(item.id)) {
          next.add(item.id);
          pendingLocalReadIdsRef.current.add(item.id);
          changed = true;
        }
      });
      if (!changed) return prev;
      scheduleCloudReadIdsSync(next);
      return next;
    });
  }, [unifiedNotifications, scheduleCloudReadIdsSync]);

  useEffect(() => {
    if (!effectiveCanSendNotifications && composeOpen) {
      setComposeOpen(false);
    }
  }, [effectiveCanSendNotifications, composeOpen]);

  const handleDeleteAdminNotification = async (rawId: string) => {
    if (!effectiveCanSendNotifications) return;
    const docId = rawId.replace(/^admin_/, '');
    setDeletingNotifId(rawId);
    try {
      await deleteSystemNotification(docId);
      setAdminNotifications((prev) => prev.filter((item) => item.id !== docId));
    } catch (err) {
      console.error('Gagal menghapus notifikasi:', err);
    } finally {
      setDeletingNotifId(null);
    }
  };

  const handleSubmitNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveCanSendNotifications) return;
    setComposeError(null);
    const trimmedTitle = composeTitle.trim();
    const trimmedMessage = composeMessage.trim();
    const trimmedTargetEmail = composeTargetEmail.trim().toLowerCase();

    if (!trimmedTitle) {
      setComposeError('Judul notifikasi wajib diisi.');
      return;
    }
    if (!trimmedMessage) {
      setComposeError('Isi pesan notifikasi wajib diisi.');
      return;
    }
    if (
      composeTarget === 'email' &&
      !/^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9.-]+$/.test(trimmedTargetEmail)
    ) {
      setComposeError('Masukkan alamat email tujuan yang valid.');
      return;
    }

    setComposeSaving(true);
    try {
      const created = await createSystemNotification({
        title: trimmedTitle,
        message: trimmedMessage,
        category: composeCategory,
        targetAudience: composeTarget,
        targetEmail: composeTarget === 'email' ? trimmedTargetEmail : '',
        senderEmail: userEmail,
        senderName: isAdmin ? 'Admin' : displayName,
        senderRole: isAdmin ? 'admin' : 'operator',
      });
      setAdminNotifications((prev) => [created, ...prev]);
      setComposeTitle('');
      setComposeMessage('');
      setComposeCategory('info');
      setComposeTarget('all');
      setComposeTargetEmail('');
      setComposeOpen(false);
    } catch (err) {
      setComposeError(err instanceof Error ? err.message : 'Gagal mengirim notifikasi.');
    } finally {
      setComposeSaving(false);
    }
  };

  const openEditProfileModal = () => {
    const parsed = parseIndonesianNameAndDegrees(displayName);
    setProfileBaseName(parsed.baseName);
    setProfileDegrees(parsed.degrees);
    setProfileNip(staffProfile?.nip || '');
    setProfilePhotoDraft(modalExistingAvatarUrl);
    setProfilePhotoPendingUpload(null);
    setProfilePhotoResetToGoogle(false);
    setProfileError(null);
    setProfileSuccessMsg(null);
    setProfileOpen(false);
    setEditProfileOpen(true);
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setProfileError('File harus berupa gambar (JPG, PNG, atau WebP).');
      return;
    }
    setProfileError(null);
    setProfilePhotoProcessing(true);
    try {
      const compressed = await compressAvatarFileToUploadPayload(file);
      setProfilePhotoDraft(compressed.dataUrl);
      setProfilePhotoPendingUpload({
        dataBase64: compressed.dataUrl,
        mimeType: compressed.mimeType,
      });
      setProfilePhotoResetToGoogle(false);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Gagal memproses foto profil.');
    } finally {
      setProfilePhotoProcessing(false);
    }
  };

  const formattedProfileFullName = useMemo(
    () => formatIndonesianNameWithDegrees(profileBaseName, profileDegrees),
    [profileBaseName, profileDegrees],
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccessMsg(null);

    if (!userEmail) {
      setProfileError('Email akun tidak ditemukan.');
      return;
    }
    if (!profileBaseName.trim()) {
      setProfileError('Nama lengkap wajib diisi.');
      return;
    }
    if (formattedProfileFullName.length > FIELD_LIMITS.displayNameMax) {
      setProfileError(
        `Total panjang nama beserta gelar maksimal ${FIELD_LIMITS.displayNameMax} karakter.`,
      );
      return;
    }

    setProfileSaving(true);
    try {
      let nextPhotoUrl = savedCloudinaryPhotoUrl;
      let nextPhotoPublicId = savedCloudinaryPublicId;

      if (profilePhotoPendingUpload) {
        const uploaded = await uploadProfilePhotoToCloudinary({
          dataBase64: profilePhotoPendingUpload.dataBase64,
          mimeType: profilePhotoPendingUpload.mimeType,
          previousPublicId: savedCloudinaryPublicId,
        });
        if (!uploaded.ok) {
          setProfileError(uploaded.error);
          return;
        }
        nextPhotoUrl = uploaded.result.url;
        nextPhotoPublicId = uploaded.result.publicId;
      } else if (profilePhotoResetToGoogle) {
        nextPhotoUrl = '';
        nextPhotoPublicId = '';
        if (savedCloudinaryPublicId) {
          void deleteProfilePhotoFromCloudinary(savedCloudinaryPublicId);
        }
      } else if (!savedCloudinaryPhotoUrl && legacyPhotoDataUrl) {
        // Automatically migrate legacy Firestore base64 avatar to Cloudinary on profile save
        const mimeMatch = /^data:(image\/[a-z0-9.+-]+);base64,/i.exec(legacyPhotoDataUrl);
        const uploaded = await uploadProfilePhotoToCloudinary({
          dataBase64: legacyPhotoDataUrl,
          mimeType: mimeMatch ? mimeMatch[1].toLowerCase() : 'image/webp',
          previousPublicId: savedCloudinaryPublicId,
        });
        if (uploaded.ok) {
          nextPhotoUrl = uploaded.result.url;
          nextPhotoPublicId = uploaded.result.publicId;
        }
      }

      await updateOwnStaffProfile({
        email: userEmail,
        displayName: formattedProfileFullName,
        nip: profileNip,
        photoUrl: nextPhotoUrl,
        photoCloudinaryPublicId: nextPhotoPublicId,
      });
      await onRefreshProfile();
      setProfilePhotoPendingUpload(null);
      setProfilePhotoResetToGoogle(false);
      setEditProfileOpen(false);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan profil.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleCopyAccountDiagnostic = async () => {
    const roleLabel = isActualAdmin
      ? 'Administrator'
      : isActualOperator
        ? 'Operator'
        : 'Guru Pengampu';
    const text = [
      'Info Akun SIAKAD Presisi',
      `Nama: ${displayName}`,
      `Email: ${userEmail}`,
      `Peran: ${roleLabel}`,
      `NIP: ${staffProfile?.nip || '-'}`,
      `Status Jaringan: ${isOnline ? 'Online' : 'Offline'}`,
      `Mode Aplikasi: ${isElectronDesktop() ? 'Aplikasi Desktop Windows' : isPwaApp ? 'PWA Terpasang' : 'Browser Web'}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedDiagnostic(true);
      setTimeout(() => setCopiedDiagnostic(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const roleDisplayLabel = isAdmin
    ? 'Administrator'
    : isOperator
      ? 'Operator'
      : isActualAdmin
        ? 'Admin (Mode Guru)'
        : isActualOperator
          ? 'Operator (Mode Guru)'
          : 'Guru Pengampu';

  const renderCategoryIcon = (category: NotificationCategory) => {
    switch (category) {
      case 'urgent':
        return (
          <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-4 h-4" />
          </div>
        );
      case 'warning':
        return (
          <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
        );
      case 'policy':
        return (
          <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <KeyRound className="w-4 h-4" />
          </div>
        );
      default:
        return (
          <div className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
            <Info className="w-4 h-4" />
          </div>
        );
    }
  };

  return (
    <>
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Grouped Utility Controls: Fullscreen + Notification Bell */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {!isPwaApp &&
            (isHeaderLoading ? (
              <HeaderIconButtonSkeleton label="Memuat tombol layar penuh" />
            ) : (
              <button
                type="button"
                onClick={onToggleFullscreen}
                className="w-[38px] h-[38px] aspect-square flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                title={isFullscreen ? 'Keluar Layar Penuh' : 'Mode Layar Penuh'}
                aria-label={isFullscreen ? 'Keluar Layar Penuh' : 'Mode Layar Penuh'}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4 shrink-0" />
                ) : (
                  <Maximize2 className="w-4 h-4 shrink-0" />
                )}
              </button>
            ))}

          {/* Notification Bell Button + Popover */}
          <div ref={notifContainerRef} className="relative flex items-center shrink-0">
        {showNotifButtonSkeleton ? (
          <HeaderIconButtonSkeleton label="Memuat notifikasi" />
        ) : (
          <button
            type="button"
            onClick={() => {
              setProfileOpen(false);
              setNotifOpen((prev) => {
                const next = !prev;
                if (next) void fetchNotifications(false);
                return next;
              });
            }}
            className={`relative w-[38px] h-[38px] aspect-square flex items-center justify-center rounded-xl border transition-colors cursor-pointer shrink-0 ${
              notifOpen
                ? 'border-teal-600/60 dark:border-teal-500/60 bg-teal-50/70 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title={unreadCount > 0 ? `Notifikasi (${unreadCount} belum dibaca)` : 'Notifikasi'}
            aria-label={unreadCount > 0 ? `Notifikasi, ${unreadCount} belum dibaca` : 'Notifikasi'}
            aria-expanded={notifOpen}
            aria-haspopup="dialog"
          >
            <Bell className="w-4 h-4 shrink-0" />
            {unreadCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold leading-none tabular-nums ring-2 ring-white dark:ring-slate-900 flex items-center justify-center shadow-xs"
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
        )}

        <AnimatePresence>
          {notifOpen && (
            <motion.div
              key="header-notif-popover"
              role="dialog"
              aria-label="Pusat Notifikasi SIAKAD"
              initial={DROPDOWN_MOTION.initial}
              animate={DROPDOWN_MOTION.animate}
              exit={DROPDOWN_MOTION.exit}
              className="fixed sm:absolute right-3 sm:right-0 top-[calc(env(safe-area-inset-top,0px)+3.75rem)] sm:top-[calc(100%+8px)] z-50 w-[min(23rem,calc(100vw-1.5rem))] sm:w-[24.5rem] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-[0_18px_42px_-12px_rgba(15,23,42,0.22)] dark:shadow-[0_22px_48px_-12px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col max-h-[min(32rem,76dvh)]"
            >
              {/* Popover Header */}
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">
                      Notifikasi
                    </h3>
                    {unreadCount > 0 && (
                      <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                        · {unreadCount} baru
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Pemberitahuan sistem &amp; pengumuman admin
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void fetchNotifications(true)}
                    disabled={notifLoading}
                    title="Muat ulang notifikasi"
                    aria-label="Muat ulang notifikasi"
                    className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${notifLoading ? 'animate-spin' : ''}`} />
                  </button>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllAsRead}
                      title="Tandai semua sudah dibaca"
                      aria-label="Tandai semua sudah dibaca"
                      className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/50 transition-colors cursor-pointer"
                    >
                      <CheckCheck className="w-4 h-4" />
                    </button>
                  )}
                  {effectiveCanSendNotifications && (
                    <button
                      type="button"
                      onClick={() => {
                        setComposeError(null);
                        setNotifOpen(false);
                        setComposeOpen(true);
                      }}
                      className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1 bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>Kirim</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Notifications List */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800/80">
                {showNotifListSkeleton ? (
                  <NotificationListSkeleton rows={3} />
                ) : unifiedNotifications.length === 0 ? (
                  <div className="px-5 py-9 text-center space-y-2">
                    <div className="w-10 h-10 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex items-center justify-center">
                      <Bell className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Belum ada notifikasi
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      Notifikasi kebijakan sistem maupun pengumuman dari administrator akan tampil di sini.
                    </p>
                  </div>
                ) : (
                  unifiedNotifications.map((item) => {
                    const isUnread = item.persistentUnread || !readIds.has(item.id);
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          if (!item.persistentUnread) markAsRead(item.id);
                        }}
                        className={`px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                          isUnread
                            ? 'bg-teal-50/40 dark:bg-teal-950/20 hover:bg-teal-50/70 dark:hover:bg-teal-950/35'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        {renderCategoryIcon(item.category)}
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={`text-xs leading-snug ${
                                isUnread
                                  ? 'font-bold text-slate-900 dark:text-slate-100'
                                  : 'font-semibold text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {item.title}
                            </p>
                            {isUnread && (
                              <span
                                aria-label="Belum dibaca"
                                className="w-2 h-2 mt-1 rounded-full bg-teal-600 dark:bg-teal-400 shrink-0"
                              />
                            )}
                          </div>
                          <p className="text-[11.5px] text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-line">
                            {item.message}
                          </p>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            <span className="text-[10.5px] text-slate-400 dark:text-slate-500">
                              {item.senderLabel}
                              {item.targetBadge ? ` · ${item.targetBadge}` : ''}
                              {item.timestampMs ? ` · ${formatRelativeTimeId(item.timestampMs)}` : ''}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {item.actionLabel && item.onAction && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (!item.persistentUnread) markAsRead(item.id);
                                    item.onAction?.();
                                  }}
                                  className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                                >
                                  {item.actionLabel}
                                </button>
                              )}
                              {item.canDelete && (
                                <button
                                  type="button"
                                  disabled={deletingNotifId === item.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDeleteAdminNotification(item.id);
                                  }}
                                  title="Hapus pengumuman ini"
                                  aria-label="Hapus pengumuman ini"
                                  className="p-1 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer disabled:opacity-40"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
        </div>

        {/* Clean visual separator between utility controls and account profile avatar */}
        <span
          aria-hidden="true"
          className="h-5 w-px bg-slate-200/90 dark:bg-slate-700/80 rounded-full shrink-0"
        />

        {/* Rightmost Profile Icon Button + Seamless Popover */}
        <div ref={profileContainerRef} className="relative flex items-center shrink-0">
        {showAvatarButtonSkeleton ? (
          <HeaderProfileAvatarSkeleton />
        ) : (
          <button
            type="button"
            onClick={() => {
              setNotifOpen(false);
              setProfileOpen((prev) => !prev);
            }}
            className={`relative w-[38px] h-[38px] aspect-square flex items-center justify-center rounded-xl border transition-colors cursor-pointer shrink-0 ${
              profileOpen
                ? 'border-teal-600/60 dark:border-teal-500/60 bg-teal-50/70 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title={`${displayName} · ${syncStatusShortLabel}`}
            aria-label={`Menu profil ${displayName}, status ${syncStatusShortLabel}`}
            aria-expanded={profileOpen}
            aria-haspopup="menu"
          >
            <UserIcon className="w-4 h-4 shrink-0" />

            {/* Live Firestore Sync & Connectivity Indicator (static border ring; only inner dot pulses while syncing) */}
            <span
              aria-hidden="true"
              title={syncStatusShortLabel}
              className="pointer-events-none absolute -top-1 -right-1 w-3 h-3 rounded-full ring-2 ring-white dark:ring-slate-900 bg-white dark:bg-slate-900 flex items-center justify-center"
            >
              <span
                className={`block w-full h-full rounded-full transition-colors duration-200 ${syncDotClass}`}
              />
            </span>
          </button>
        )}

        <AnimatePresence>
          {profileOpen && (
            <motion.div
              ref={profilePopoverRef}
              key="header-profile-popover"
              role="menu"
              aria-label="Menu Profil Pengguna"
              initial={DROPDOWN_MOTION.initial}
              animate={DROPDOWN_MOTION.animate}
              exit={DROPDOWN_MOTION.exit}
              className="fixed sm:absolute right-3 sm:right-0 top-[calc(env(safe-area-inset-top,0px)+3.75rem)] sm:top-[calc(100%+8px)] z-50 w-[min(15.75rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-4.5rem)] sm:max-h-[calc(100dvh-5.5rem)] overflow-y-auto overscroll-contain touch-pan-y rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-[0_18px_42px_-12px_rgba(15,23,42,0.22)] dark:shadow-[0_22px_48px_-12px_rgba(0,0,0,0.65)]"
            >
              {/* Identity Header: Full Name + Degrees & Smaller Thinner Email + Compact Sync Status Box */}
              {profileRefreshing ? (
                <ProfilePopoverIdentitySkeleton />
              ) : (
                <div className="px-4 py-3.5 bg-slate-50/70 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800/80 space-y-2.5">
                  <div className="flex items-center gap-3">
                    <div className="relative w-10 h-10 rounded-full shrink-0 ring-1 ring-slate-200 dark:ring-slate-700">
                      <span className="relative w-full h-full rounded-full overflow-hidden bg-teal-700 text-white flex items-center justify-center">
                        {activeAvatarUrl && !avatarLoadFailed ? (
                          <>
                            {!avatarLoaded && (
                              <SkeletonBox className="absolute inset-0 w-full h-full rounded-full" />
                            )}
                            <img
                              ref={handleAvatarImgRef}
                              src={activeAvatarUrl}
                              alt={displayName}
                              width={40}
                              height={40}
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onLoad={() => setAvatarLoaded(true)}
                              onError={() => {
                                setAvatarLoadFailed(true);
                                setAvatarLoaded(true);
                              }}
                              className={`w-full h-full object-cover transition-opacity duration-200 ${
                                avatarLoaded ? 'opacity-100' : 'opacity-0'
                              }`}
                            />
                          </>
                        ) : (
                          <span className="text-xs font-bold select-none">
                            {getInitials(displayName)}
                          </span>
                        )}
                      </span>
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-white dark:ring-slate-950 bg-white dark:bg-slate-950 flex items-center justify-center"
                      >
                        <span
                          className={`block w-full h-full rounded-full transition-colors duration-200 ${syncDotClass}`}
                        />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-bold font-display text-slate-900 dark:text-slate-100 leading-snug truncate">
                        {displayName}
                      </p>
                      <p className="text-[11.5px] font-light text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {userEmail}
                      </p>
                      <p className="text-[10.5px] font-medium text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                        {roleDisplayLabel}
                      </p>
                    </div>
                  </div>

                  {/* Compact Clickable Sync Status Box (navigates to Settings > Sinkronisasi & Mode Offline) */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={openSyncSettingsSection}
                    title="Buka pengaturan Sinkronisasi & Mode Offline"
                    className={`w-full text-left rounded-xl border px-2.5 py-2 transition-colors cursor-pointer flex items-start gap-2 group ${
                      syncStatus === 'online'
                        ? 'bg-emerald-50/85 dark:bg-emerald-950/35 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100/75 dark:hover:bg-emerald-950/55'
                        : syncStatus === 'syncing'
                          ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-200/90 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 hover:bg-amber-100/75 dark:hover:bg-amber-950/60'
                          : 'bg-rose-50/85 dark:bg-rose-950/35 border-rose-200/80 dark:border-rose-800/60 text-rose-900 dark:text-rose-200 hover:bg-rose-100/75 dark:hover:bg-rose-950/55'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-1 w-2 h-2 rounded-full shrink-0 ${syncDotClass}`}
                    />
                    <span className="flex-1 text-[10.5px] leading-snug font-medium">
                      {syncBoxCopy}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 mt-0.5 shrink-0 opacity-60 group-hover:translate-x-0.5 transition-transform" />
                  </button>
                </div>
              )}

              {/* Action Menu Segment */}
              <div className="p-2 space-y-1">
                {/* 1. Edit Profil */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={openEditProfileModal}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <UserCog className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span className="flex-1 truncate">Edit Profil</span>
                </button>

                {/* 2. Switch Admin/Operator | Guru (Admin & Operator only, compact fit-content) */}
                {isActualAdmin && (
                  <div className="px-3 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0">
                      Mode
                    </span>
                    <LayoutGroup id="profile-admin-mode-switch">
                      <div
                        role="group"
                        aria-label="Pengalih Mode Admin dan Guru"
                        className="inline-flex items-center gap-0.5 p-[3px] rounded-[11px] border border-slate-200/90 dark:border-slate-700/80 bg-slate-100/95 dark:bg-slate-800/85 shrink-0"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSwitchAdminViewMode('admin');
                            setProfileOpen(false);
                          }}
                          className={`relative h-7 px-2.5 rounded-[7px] inline-flex items-center gap-1 text-[11.5px] font-semibold transition-colors duration-200 cursor-pointer whitespace-nowrap ${
                            adminViewMode === 'admin'
                              ? 'text-teal-800 dark:text-teal-200'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {adminViewMode === 'admin' && (
                            <motion.span
                              layoutId="profile-admin-mode-pill"
                              transition={NOTIF_PILL_SPRING}
                              aria-hidden="true"
                              className="absolute inset-0 rounded-[7px] bg-[#dff7f1] dark:bg-teal-400/16 shadow-xs transition-colors duration-200"
                            />
                          )}
                          <ShieldCheck className="relative z-10 w-3.5 h-3.5 shrink-0" />
                          <span className="relative z-10">Admin</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onSwitchAdminViewMode('guru');
                            setProfileOpen(false);
                          }}
                          className={`relative h-7 px-2.5 rounded-[7px] inline-flex items-center gap-1 text-[11.5px] font-semibold transition-colors duration-200 cursor-pointer whitespace-nowrap ${
                            adminViewMode === 'guru'
                              ? 'text-amber-800 dark:text-amber-200'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {adminViewMode === 'guru' && (
                            <motion.span
                              layoutId="profile-admin-mode-pill"
                              transition={NOTIF_PILL_SPRING}
                              aria-hidden="true"
                              className="absolute inset-0 rounded-[7px] bg-[#fef5d6] dark:bg-amber-400/16 shadow-xs transition-colors duration-200"
                            />
                          )}
                          <UserCheck className="relative z-10 w-3.5 h-3.5 shrink-0" />
                          <span className="relative z-10">Guru</span>
                        </button>
                      </div>
                    </LayoutGroup>
                  </div>
                )}

                {showOperatorViewSwitcher && (
                  <div className="px-3 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0">
                      Mode
                    </span>
                    <LayoutGroup id="profile-operator-mode-switch">
                      <div
                        role="group"
                        aria-label="Pengalih Mode Operator dan Guru"
                        className="inline-flex items-center gap-0.5 p-[3px] rounded-[11px] border border-slate-200/90 dark:border-slate-700/80 bg-slate-100/95 dark:bg-slate-800/85 shrink-0"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSwitchOperatorViewMode('operator');
                            setProfileOpen(false);
                          }}
                          className={`relative h-7 px-2.5 rounded-[7px] inline-flex items-center gap-1 text-[11.5px] font-semibold transition-colors duration-200 cursor-pointer whitespace-nowrap ${
                            operatorViewMode === 'operator'
                              ? 'text-blue-800 dark:text-blue-200'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {operatorViewMode === 'operator' && (
                            <motion.span
                              layoutId="profile-operator-mode-pill"
                              transition={NOTIF_PILL_SPRING}
                              aria-hidden="true"
                              className="absolute inset-0 rounded-[7px] bg-[#dfecff] dark:bg-blue-400/16 shadow-xs transition-colors duration-200"
                            />
                          )}
                          <Database className="relative z-10 w-3.5 h-3.5 shrink-0" />
                          <span className="relative z-10">Operator</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onSwitchOperatorViewMode('guru');
                            setProfileOpen(false);
                          }}
                          className={`relative h-7 px-2.5 rounded-[7px] inline-flex items-center gap-1 text-[11.5px] font-semibold transition-colors duration-200 cursor-pointer whitespace-nowrap ${
                            operatorViewMode === 'guru'
                              ? 'text-amber-800 dark:text-amber-200'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {operatorViewMode === 'guru' && (
                            <motion.span
                              layoutId="profile-operator-mode-pill"
                              transition={NOTIF_PILL_SPRING}
                              aria-hidden="true"
                              className="absolute inset-0 rounded-[7px] bg-[#fef5d6] dark:bg-amber-400/16 shadow-xs transition-colors duration-200"
                            />
                          )}
                          <UserCheck className="relative z-10 w-3.5 h-3.5 shrink-0" />
                          <span className="relative z-10">Guru</span>
                        </button>
                      </div>
                    </LayoutGroup>
                  </div>
                )}

                {/* 3. Switch Light/Dark Mode */}
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={darkMode}
                  onClick={onToggleDarkMode}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center justify-between gap-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {darkMode ? (
                      <Moon className="w-4 h-4 text-indigo-400 shrink-0" />
                    ) : (
                      <Sun className="w-4 h-4 text-amber-500 shrink-0" />
                    )}
                    <span className="truncate">{darkMode ? 'Mode Gelap' : 'Mode Terang'}</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={`w-9 h-5 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${
                      darkMode ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full bg-white shadow-xs transition-transform duration-200 ${
                        darkMode ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>

                {/* 4. Cadangkan & Pulihkan Data */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileOpen(false);
                    setBackupRestoreOpen(true);
                  }}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <ArchiveRestore className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span className="flex-1 truncate">Cadangkan &amp; Pulihkan</span>
                </button>

                {showInstallPwaAction && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={installingPwa}
                    onClick={() => void handleInstallPwaClick()}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold text-teal-700 dark:text-teal-300 bg-teal-50/70 dark:bg-teal-950/40 hover:bg-teal-100/80 dark:hover:bg-teal-950/65 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span className="flex-1 truncate">
                      {installingPwa ? 'Memasang Aplikasi...' : 'Pasang Aplikasi SIAKAD'}
                    </span>
                  </button>
                )}

                {/* 5. Pengaturan Bantuan */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileOpen(false);
                    setHelpModalOpen(true);
                  }}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <HelpCircle className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span className="flex-1 truncate">Pengaturan &amp; Bantuan</span>
                </button>
              </div>

              {/* Divider + Logout */}
              <div className="p-2 pt-1.5 border-t border-slate-100 dark:border-slate-800/80">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileOpen(false);
                    void onLogout();
                  }}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span>Keluar</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        </div>
      </div>

      {/* Modal Edit Profil Pengguna */}
      <AnimatePresence>
        {editProfileOpen && (
          <ModalOverlay
            key="edit-own-profile-modal"
            onBackdropClick={() => !profileSaving && setEditProfileOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <UserCog className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 leading-tight">
                    Edit Profil
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    Perbarui foto, nama beserta gelar, dan NIP akun Anda
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={profileSaving}
                onClick={() => setEditProfileOpen(false)}
                aria-label="Tutup modal edit profil"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveProfile(e)}
              className="flex-1 min-h-0 flex flex-col overflow-hidden"
            >
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
                {/* Avatar Upload / Reset to Google Photo */}
                <div className="flex items-center gap-4">
                  <div className="relative w-16 h-16 rounded-full shrink-0 ring-2 ring-slate-200 dark:ring-slate-700 overflow-hidden bg-teal-700 text-white flex items-center justify-center">
                    {profilePhotoProcessing ? (
                      <SkeletonBox className="w-full h-full rounded-full" />
                    ) : profilePhotoDraft || googlePhoto ? (
                      <img
                        src={profilePhotoDraft || googlePhoto}
                        alt={formattedProfileFullName || displayName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-lg font-bold select-none">
                        {getInitials(formattedProfileFullName || displayName)}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Foto Profil
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Default menggunakan foto akun Google Anda. Foto baru diunggah ke Cloudinary agar ringan dan cepat dimuat.
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <input
                        ref={photoFileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handlePhotoFileChange(e)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={profilePhotoProcessing || profileSaving}
                        onClick={() => photoFileInputRef.current?.click()}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/70 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Camera className="w-3.5 h-3.5 shrink-0" />
                        <span>{profilePhotoProcessing ? 'Memproses...' : 'Ganti Foto'}</span>
                      </button>
                      {profilePhotoDraft && (
                        <button
                          type="button"
                          disabled={profileSaving}
                          onClick={() => {
                            setProfilePhotoDraft('');
                            setProfilePhotoPendingUpload(null);
                            setProfilePhotoResetToGoogle(true);
                          }}
                          className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3 shrink-0" />
                          <span>Foto Google</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Email (Read-Only) */}
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Email Akun Google
                  </label>
                  <input
                    type="email"
                    value={userEmail}
                    disabled
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 text-xs font-medium cursor-not-allowed"
                  />
                </div>

                {/* Nama Lengkap */}
                <div className="space-y-1">
                  <label
                    htmlFor="profile-base-name"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Nama Lengkap (tanpa gelar)
                  </label>
                  <input
                    id="profile-base-name"
                    type="text"
                    required
                    value={profileBaseName}
                    onChange={(e) => setProfileBaseName(e.target.value)}
                    maxLength={FIELD_LIMITS.displayNameMax}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-teal-600 dark:focus:border-teal-500"
                  />
                </div>

                {/* Gelar Akademik */}
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Gelar Akademik
                  </label>
                  <DegreePicker
                    selectedDegrees={profileDegrees}
                    onChange={setProfileDegrees}
                    disabled={profileSaving}
                  />
                  {formattedProfileFullName && (
                    <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">
                        Pratinjau:{' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {formattedProfileFullName}
                        </strong>
                      </span>
                      <span
                        className={`tabular-nums shrink-0 ${
                          formattedProfileFullName.length > FIELD_LIMITS.displayNameMax
                            ? 'text-rose-600 font-semibold'
                            : ''
                        }`}
                      >
                        {formattedProfileFullName.length}/{FIELD_LIMITS.displayNameMax}
                      </span>
                    </div>
                  )}
                </div>

                {/* NIP */}
                <div className="space-y-1">
                  <label
                    htmlFor="profile-nip"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    NIP / Nomor Induk Pegawai (opsional)
                  </label>
                  <input
                    id="profile-nip"
                    type="text"
                    value={profileNip}
                    onChange={(e) => setProfileNip(e.target.value)}
                    maxLength={FIELD_LIMITS.nipMax}
                    placeholder="Contoh: 198805122019031004"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm font-mono focus:outline-none focus:border-teal-600 dark:focus:border-teal-500"
                  />
                </div>

                {profileError && (
                  <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{profileError}</span>
                  </div>
                )}

                {profileSuccessMsg && (
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                    <Check className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{profileSuccessMsg}</span>
                  </div>
                )}
              </div>

              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={profileSaving}
                  onClick={() => setEditProfileOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={profileSaving || profilePhotoProcessing}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-4 h-4 shrink-0" />
                  <span>{profileSaving ? 'Menyimpan...' : 'Simpan Profil'}</span>
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Pengaturan & Bantuan */}
      <AnimatePresence>
        {helpModalOpen && (
          <ModalOverlay
            key="help-settings-modal"
            onBackdropClick={() => setHelpModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <HelpCircle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 leading-tight">
                    Pengaturan &amp; Bantuan
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    Preferensi tampilan, panduan singkat, dan informasi dukungan SIAKAD
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHelpModalOpen(false)}
                aria-label="Tutup pengaturan dan bantuan"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              data-popup-scroll="true"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-5 text-xs"
            >
              {/* Sinkronisasi & Mode Offline */}
              <div ref={syncSectionRef} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <HardDrive className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                    Sinkronisasi &amp; Mode Offline
                  </h4>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10.5px] font-semibold ${
                      syncStatus === 'online'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        : syncStatus === 'syncing'
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                          : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${syncDotClass}`} />
                    {syncStatusShortLabel}
                  </span>
                </div>

                <div
                  className={`rounded-xl border divide-y divide-slate-100 dark:divide-slate-800/80 overflow-hidden transition-[border-color,box-shadow] duration-500 ease-out ${
                    focusSyncSection
                      ? 'border-teal-500/80 dark:border-teal-400/80 shadow-[0_0_0_3px_rgba(20,184,166,0.16)] dark:shadow-[0_0_0_3px_rgba(45,212,191,0.18)]'
                      : 'border-slate-200 dark:border-slate-800 shadow-none'
                  }`}
                >
                  <div
                    className={`px-3.5 py-3 space-y-1.5 transition-colors duration-500 ease-out ${
                      focusSyncSection
                        ? 'bg-teal-50/75 dark:bg-teal-950/35'
                        : 'bg-slate-50/70 dark:bg-slate-950/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400">
                        Terakhir tersinkron ke server
                      </span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                        {formatLastSyncedAtId(lastSyncedAt)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      Data akademik yang diubah saat offline atau jaringan lambat disimpan aman di antrean lokal perangkat (IndexedDB), lalu dikirim otomatis ke server dan antrean dikosongkan begitu koneksi kembali normal.
                    </p>
                  </div>

                  {/* Toggle Perangkat Bersama / Sekolah */}
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        Perangkat Bersama / Sekolah
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Otomatis hapus cache lokal saat Keluar (jika antrean kosong)
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={sharedDeviceMode}
                      onClick={() => setSharedDeviceMode(!sharedDeviceMode)}
                      className={`w-10 h-5.5 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 cursor-pointer ${
                        sharedDeviceMode ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-full bg-white shadow-xs transition-transform duration-200 ${
                          sharedDeviceMode ? 'translate-x-4.5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Hapus Cache Lokal (Auto-disabled when hasPendingWrites is true) */}
                  <div className="px-3.5 py-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          Hapus Cache Lokal
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {hasPendingWrites
                            ? 'Dinonaktifkan sementara: masih ada data lokal menunggu dikirim ke server.'
                            : 'Bersihkan salinan cache IndexedDB di browser ini dan muat ulang.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={hasPendingWrites || clearingCache}
                        onClick={async () => {
                          setCacheClearFeedback(null);
                          const res = await clearLocalCache({ reloadAfter: true });
                          if (!res.cleared) {
                            setCacheClearFeedback({
                              type: 'error',
                              text:
                                res.reason ||
                                'Cache lokal belum dapat dihapus saat ini.',
                            });
                          }
                        }}
                        className="h-8 px-3 rounded-lg border border-rose-200 dark:border-rose-800/80 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100/80 dark:hover:bg-rose-950/60 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-rose-700 dark:text-rose-300 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{clearingCache ? 'Menghapus...' : 'Hapus Cache Lokal'}</span>
                      </button>
                    </div>
                    {cacheClearFeedback && (
                      <p
                        className={`text-[11px] font-medium px-2.5 py-1.5 rounded-lg ${
                          cacheClearFeedback.type === 'error'
                            ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/60'
                            : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60'
                        }`}
                      >
                        {cacheClearFeedback.text}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Preferensi Cepat */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold font-display text-slate-900 dark:text-slate-100">
                  Preferensi Tampilan &amp; Akun
                </h4>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 overflow-hidden">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {darkMode ? (
                        <Moon className="w-4 h-4 text-indigo-400 shrink-0" />
                      ) : (
                        <Sun className="w-4 h-4 text-amber-500 shrink-0" />
                      )}
                      <div>
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          Tema Aplikasi
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Saat ini aktif: {darkMode ? 'Mode Gelap' : 'Mode Terang'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onToggleDarkMode}
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
                    >
                      Ubah Tema
                    </button>
                  </div>

                  {!isPwaApp && (
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isFullscreen ? (
                          <Minimize2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                        ) : (
                          <Maximize2 className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                        )}
                        <div>
                          <p className="font-semibold text-slate-800 dark:text-slate-200">
                            Mode Layar Penuh
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {isElectronDesktop()
                              ? 'Memperluas ruang kerja tabel akademik ke seluruh layar (F11)'
                              : 'Memperluas ruang kerja tabel akademik pada browser'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onToggleFullscreen}
                        className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
                      >
                        {isFullscreen ? 'Keluar' : 'Aktifkan'}
                      </button>
                    </div>
                  )}

                  {showInstallPwaAction && (
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Smartphone className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                        <div>
                          <p className="font-semibold text-slate-800 dark:text-slate-200">
                            Pasang Aplikasi SIAKAD
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Akses lebih cepat dari layar utama &amp; dukungan mode offline
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={installingPwa}
                        onClick={() => void handleInstallPwaClick()}
                        className="h-8 px-3 rounded-lg border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                        <span>{installingPwa ? 'Memasang...' : 'Pasang'}</span>
                      </button>
                    </div>
                  )}

                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {effectiveOnline ? (
                        <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <CloudOff className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                      <div>
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          Segarkan Profil &amp; Notifikasi
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {effectiveOnline
                            ? 'Perbarui data akun dan notifikasi terbaru dari server'
                            : 'Menunggu koneksi internet kembali aktif'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={refreshingSync || !effectiveOnline}
                      onClick={async () => {
                        setRefreshingSync(true);
                        try {
                          await onRefreshProfile();
                          await fetchNotifications(true);
                        } finally {
                          setRefreshingSync(false);
                        }
                      }}
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${refreshingSync ? 'animate-spin' : ''}`}
                      />
                      <span>Segarkan</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Aplikasi Desktop Windows (khusus browser desktop Windows di luar Electron) */}
              {showWindowsDesktopDownload && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Monitor className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                      Aplikasi Desktop Windows
                    </h4>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-[10.5px] font-mono font-semibold text-slate-700 dark:text-slate-300">
                      {windowsReleaseInfo?.tagName
                        ? windowsReleaseInfo.tagName
                        : loadingWindowsRelease
                          ? 'Memeriksa rilis...'
                          : 'GitHub Releases'}
                    </span>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 space-y-3">
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      Pasang SIAKAD Presisi versi desktop Windows (x64) untuk pengalaman jendela mandiri dengan cache lokal terverifikasi, pembaruan tampilan otomatis, dan dukungan penuh mode offline.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {windowsReleaseInfo?.installerUrl ? (
                        <>
                          <a
                            href={windowsReleaseInfo.installerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 px-3 rounded-lg border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Unduh Installer (.exe)
                              {windowsReleaseInfo.installerSizeBytes
                                ? ` · ${formatAssetSizeMb(windowsReleaseInfo.installerSizeBytes)}`
                                : ''}
                            </span>
                          </a>
                          {windowsReleaseInfo.portableUrl && (
                            <a
                              href={windowsReleaseInfo.portableUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                Portable (.exe)
                                {windowsReleaseInfo.portableSizeBytes
                                  ? ` · ${formatAssetSizeMb(windowsReleaseInfo.portableSizeBytes)}`
                                  : ''}
                              </span>
                            </a>
                          )}
                          <a
                            href={windowsReleaseInfo.releaseUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <span>Catatan Rilis</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        </>
                      ) : (
                        <a
                          href={windowsReleaseInfo?.releaseUrl || WINDOWS_DESKTOP_RELEASES_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-3 rounded-lg border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5 shrink-0" />
                          <span>Unduh untuk Windows (GitHub Releases)</span>
                          <ExternalLink className="w-3 h-3 shrink-0 opacity-85" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Panduan Cepat */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold font-display text-slate-900 dark:text-slate-100">
                  Panduan Cepat SIAKAD
                </h4>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 space-y-2.5 text-slate-600 dark:text-slate-300 leading-relaxed">
                  <p>
                    <strong className="text-slate-900 dark:text-slate-100">1. Interaksi Tabel Akademik:</strong>{' '}
                    Klik sekali pada sel nilai atau kehadiran untuk menyorot baris &amp; kolom; klik lagi untuk melepas sorotan. Klik dua kali (double-click) sel untuk membuka detail lengkap dan mengedit data tunggal.
                  </p>
                  <p>
                    <strong className="text-slate-900 dark:text-slate-100">2. Kebijakan Kunci Penilaian:</strong>{' '}
                    Jika asesmen telah melewati batas hari edit, hubungi Admin SIAKAD untuk pengajuan buka kunci sementara. Status izin akan muncul otomatis di ikon notifikasi.
                  </p>
                  <p>
                    <strong className="text-slate-900 dark:text-slate-100">3. Indikator Sinkronisasi:</strong>{' '}
                    Titik hijau menandakan online &amp; tersinkron, titik kuning berkedip menandakan sedang mengirim antrean data ke server, dan titik merah menandakan mode offline.
                  </p>
                </div>
              </div>

              {/* Dukungan Admin */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold font-display text-slate-900 dark:text-slate-100">
                  Bantuan &amp; Dukungan Administrator
                </h4>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                      Kontak Administrator Utama
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {PRIMARY_ADMIN_CONTACT_EMAIL} · Peran Anda: {roleDisplayLabel}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyAccountDiagnostic()}
                    className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {copiedDiagnostic ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Info Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Salin Info Akun</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setHelpModalOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Kirim Notifikasi Admin & Operator */}
      <AnimatePresence>
        {composeOpen && effectiveCanSendNotifications && (
          <ModalOverlay
            key="compose-admin-notif-modal"
            onBackdropClick={() => !composeSaving && setComposeOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <Send className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 leading-tight">
                    Kirim Notifikasi &amp; Pengumuman
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    Publikasikan pengumuman ke pengguna SIAKAD
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={composeSaving}
                onClick={() => setComposeOpen(false)}
                aria-label="Tutup modal kirim notifikasi"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSubmitNotification(e)}
              className="flex-1 min-h-0 flex flex-col overflow-hidden"
            >
              <div
                data-popup-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
              >
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Kategori
                    </span>
                    <SeamlessSelect
                      ariaLabel="Pilih Kategori Notifikasi"
                      size="compact"
                      variant="surface"
                      value={composeCategory}
                      onChange={(val) => setComposeCategory(val as NotificationCategory)}
                      disabled={composeSaving}
                      options={[
                        { value: 'info', label: 'Informasi' },
                        { value: 'policy', label: 'Kebijakan' },
                        { value: 'warning', label: 'Peringatan' },
                        { value: 'urgent', label: 'Penting / Mendesak' },
                      ]}
                    />
                  </div>

                  <div className="space-y-1">
                    <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Target Penerima
                    </span>
                    <SeamlessSelect
                      ariaLabel="Pilih Target Penerima Notifikasi"
                      size="compact"
                      variant="surface"
                      value={composeTarget}
                      onChange={(val) => setComposeTarget(val as NotificationTargetAudience)}
                      disabled={composeSaving}
                      options={[
                        { value: 'all', label: 'Semua Pengguna' },
                        { value: 'guru', label: 'Khusus Guru' },
                        { value: 'operator', label: 'Khusus Operator' },
                        { value: 'admin', label: 'Khusus Admin' },
                        { value: 'email', label: 'Email Tertentu' },
                      ]}
                    />
                  </div>
                </div>

                {composeTarget === 'email' && (
                  <div className="space-y-1">
                    <label
                      htmlFor="notif-target-email"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Email Tujuan
                    </label>
                    <input
                      id="notif-target-email"
                      type="email"
                      required
                      value={composeTargetEmail}
                      onChange={(e) => setComposeTargetEmail(e.target.value)}
                      maxLength={FIELD_LIMITS.emailMax}
                      placeholder="nama.guru@gmail.com"
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:border-teal-600"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="notif-title"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Judul Notifikasi
                    </label>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {composeTitle.length}/{FIELD_LIMITS.notificationTitleMax}
                    </span>
                  </div>
                  <input
                    id="notif-title"
                    type="text"
                    required
                    value={composeTitle}
                    onChange={(e) => setComposeTitle(e.target.value)}
                    maxLength={FIELD_LIMITS.notificationTitleMax}
                    placeholder="Contoh: Batas Akhir Input Nilai Semester Genap"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="notif-message"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Pesan
                    </label>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {composeMessage.length}/{FIELD_LIMITS.notificationMessageMax}
                    </span>
                  </div>
                  <textarea
                    id="notif-message"
                    required
                    rows={4}
                    value={composeMessage}
                    onChange={(e) => setComposeMessage(e.target.value)}
                    maxLength={FIELD_LIMITS.notificationMessageMax}
                    placeholder="Tuliskan informasi penting yang ingin disampaikan kepada guru atau staf..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs leading-relaxed resize-none focus:outline-none focus:border-teal-600"
                  />
                </div>

                {composeError && (
                  <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{composeError}</span>
                  </div>
                )}
              </div>

              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-nowrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={composeSaving}
                  onClick={() => setComposeOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={composeSaving}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 hover:border-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5 shrink-0" />
                  <span>{composeSaving ? 'Mengirim...' : 'Kirim Notifikasi'}</span>
                </button>
              </div>
            </form>
          </ModalOverlay>
        )}
      </AnimatePresence>

      {/* Modal Cadangkan & Pulihkan Data Mandiri */}
      <BackupRestoreModal
        isOpen={backupRestoreOpen}
        onClose={() => setBackupRestoreOpen(false)}
        classes={classes}
        defaultClassId={selectedClassId}
        defaultSubjectId={selectedSubjectId}
        currentUserUid={userUid}
        currentUserEmail={userEmail}
        currentUserName={displayName}
        isAdmin={isActualAdmin}
        isOnline={effectiveOnline}
        onRestoreComplete={onRestoreComplete}
      />

      {/* Modal Panduan Instalasi iOS Safari */}
      <AnimatePresence>
        {iosInstallModalOpen && (
          <ModalOverlay
            key="ios-pwa-install-guide-modal"
            onBackdropClick={() => setIosInstallModalOpen(false)}
            panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100 leading-tight">
                    Pasang SIAKAD di iPhone / iPad
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    Tambahkan ke Layar Utama lewat Safari
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIosInstallModalOpen(false)}
                aria-label="Tutup panduan pasang aplikasi"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <p>
                <strong className="text-slate-900 dark:text-slate-100">1.</strong> Ketuk tombol{' '}
                <strong className="text-slate-900 dark:text-slate-100">Bagikan (Share)</strong> di bar navigasi Safari.
              </p>
              <p>
                <strong className="text-slate-900 dark:text-slate-100">2.</strong> Gulir ke bawah lalu pilih{' '}
                <strong className="text-slate-900 dark:text-slate-100">Tambah ke Layar Utama (Add to Home Screen)</strong>.
              </p>
              <p>
                <strong className="text-slate-900 dark:text-slate-100">3.</strong> Ketuk{' '}
                <strong className="text-slate-900 dark:text-slate-100">Tambah (Add)</strong> untuk memasang SIAKAD Presisi sebagai aplikasi mandiri.
              </p>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setIosInstallModalOpen(false)}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </ModalOverlay>
        )}
      </AnimatePresence>
    </>
  );
};
