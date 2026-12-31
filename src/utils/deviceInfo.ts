export type OsBrand =
  | 'android'
  | 'ios'
  | 'ipados'
  | 'windows'
  | 'macos'
  | 'linux'
  | 'chromeos'
  | 'unknown';

export type BrowserBrand =
  | 'chrome'
  | 'edge'
  | 'safari'
  | 'firefox'
  | 'opera'
  | 'samsung'
  | 'brave'
  | 'vivaldi'
  | 'uc'
  | 'unknown';

export type DeviceCategory = 'mobile' | 'tablet' | 'desktop';

export interface ParsedDeviceInfo {
  osBrand: OsBrand;
  osLabel: string;
  browserBrand: BrowserBrand;
  browserLabel: string;
  resolution: string | null;
  deviceCategory: DeviceCategory;
  raw: string;
}

interface NavigatorUADataLike {
  platform?: string;
  mobile?: boolean;
  brands?: Array<{ brand: string; version: string }>;
  getHighEntropyValues?: (
    hints: string[],
  ) => Promise<{
    platform?: string;
    platformVersion?: string;
    fullVersionList?: Array<{ brand: string; version: string }>;
  }>;
}

interface ExtendedNavigator extends Navigator {
  userAgentData?: NavigatorUADataLike;
  brave?: {
    isBrave?: () => Promise<boolean>;
  };
}

function detectOsFromUserAgent(
  ua: string,
  maxTouchPoints: number,
  winPlatformVersionMajor?: number,
): string {
  if (/Android/i.test(ua)) {
    const match = ua.match(/Android\s+(\d+)/i);
    return match?.[1] ? `Android ${match[1]}` : 'Android';
  }

  const isIpad =
    /iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  if (isIpad) {
    const match = ua.match(/OS\s+(\d+)/i);
    return match?.[1] ? `iPadOS ${match[1]}` : 'iPadOS';
  }

  if (/iPhone|iPod/i.test(ua)) {
    const match = ua.match(/OS\s+(\d+)/i);
    return match?.[1] ? `iOS ${match[1]}` : 'iOS';
  }

  if (/CrOS/i.test(ua)) {
    return 'ChromeOS';
  }

  if (/Windows/i.test(ua)) {
    if (typeof winPlatformVersionMajor === 'number') {
      if (winPlatformVersionMajor >= 13) return 'Windows 11';
      if (winPlatformVersionMajor >= 1) return 'Windows 10';
    }
    if (/Windows NT 10\.0/i.test(ua)) return 'Windows 10/11';
    if (/Windows NT 6\.3/i.test(ua)) return 'Windows 8.1';
    if (/Windows NT 6\.2/i.test(ua)) return 'Windows 8';
    if (/Windows NT 6\.1/i.test(ua)) return 'Windows 7';
    return 'Windows';
  }

  if (/Mac OS X|Macintosh/i.test(ua)) {
    return 'macOS';
  }

  if (/Ubuntu/i.test(ua)) {
    return 'Ubuntu Linux';
  }

  if (/Linux/i.test(ua)) {
    return 'Linux';
  }

  return 'OS Lainnya';
}

function detectBrowserFromUserAgent(ua: string, isBraveBrowser: boolean): string {
  const samsungMatch = ua.match(/SamsungBrowser\/(\d+)/i);
  if (samsungMatch) {
    return samsungMatch[1]
      ? `Samsung Internet ${samsungMatch[1]}`
      : 'Samsung Internet';
  }

  const edgeMatch = ua.match(/(?:EdgA|EdgiOS|Edg)\/(\d+)/i);
  if (edgeMatch) {
    return edgeMatch[1] ? `Edge ${edgeMatch[1]}` : 'Edge';
  }

  const operaMatch = ua.match(/(?:OPR|Opera|OPiOS)\/(\d+)/i);
  if (operaMatch) {
    return operaMatch[1] ? `Opera ${operaMatch[1]}` : 'Opera';
  }

  const vivaldiMatch = ua.match(/Vivaldi\/(\d+)/i);
  if (vivaldiMatch) {
    return vivaldiMatch[1] ? `Vivaldi ${vivaldiMatch[1]}` : 'Vivaldi';
  }

  const ucMatch = ua.match(/UCBrowser\/(\d+)/i);
  if (ucMatch) {
    return ucMatch[1] ? `UC Browser ${ucMatch[1]}` : 'UC Browser';
  }

  if (isBraveBrowser || /Brave/i.test(ua)) {
    const braveVer = ua.match(/(?:Brave|Chrome)\/(\d+)/i);
    return braveVer?.[1] ? `Brave ${braveVer[1]}` : 'Brave';
  }

  const firefoxMatch = ua.match(/(?:Firefox|FxiOS)\/(\d+)/i);
  if (firefoxMatch) {
    return firefoxMatch[1] ? `Firefox ${firefoxMatch[1]}` : 'Firefox';
  }

  const chromeMatch = ua.match(/(?:Chrome|CriOS)\/(\d+)/i);
  if (chromeMatch) {
    return chromeMatch[1] ? `Chrome ${chromeMatch[1]}` : 'Chrome';
  }

  if (/Safari/i.test(ua)) {
    const safariVer = ua.match(/Version\/(\d+)/i);
    return safariVer?.[1] ? `Safari ${safariVer[1]}` : 'Safari';
  }

  return 'Browser Web';
}

/**
 * Detects the current OS, browser (with major version when available), and
 * viewport dimensions into a compact single-line string compatible with the
 * Firestore `loginLogs.deviceInfo` field (`<= 200` chars).
 */
export async function detectCurrentDeviceInfoAsync(maxLength = 200): Promise<string> {
  if (typeof navigator === 'undefined') {
    return 'OS Lainnya · Browser Web';
  }

  const nav = navigator as ExtendedNavigator;
  const ua = nav.userAgent || '';
  const maxTouchPoints = typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0;

  let isBraveBrowser = false;
  try {
    if (nav.brave?.isBrave) {
      isBraveBrowser = Boolean(await nav.brave.isBrave());
    } else if (nav.userAgentData?.brands?.some((b) => /Brave/i.test(b.brand))) {
      isBraveBrowser = true;
    }
  } catch {
    isBraveBrowser = false;
  }

  let winPlatformVersionMajor: number | undefined;
  try {
    if (
      /Windows/i.test(ua) &&
      nav.userAgentData?.getHighEntropyValues
    ) {
      const hints = await nav.userAgentData.getHighEntropyValues(['platformVersion']);
      if (hints?.platformVersion) {
        const major = Number.parseInt(hints.platformVersion.split('.')[0] || '', 10);
        if (!Number.isNaN(major)) {
          winPlatformVersionMajor = major;
        }
      }
    }
  } catch {
    // Fallback to User-Agent parsing when Client Hints are unavailable
  }

  const osLabel = detectOsFromUserAgent(ua, maxTouchPoints, winPlatformVersionMajor);
  const isDesktopRuntime =
    typeof window !== 'undefined' && window.siakadDesktop?.isDesktop === true;
  const browserLabel = isDesktopRuntime
    ? 'SIAKAD Desktop'
    : detectBrowserFromUserAgent(ua, isBraveBrowser);
  const screenInfo =
    typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0
      ? ` (${window.innerWidth}x${window.innerHeight})`
      : '';

  return `${osLabel} · ${browserLabel}${screenInfo}`.slice(0, maxLength);
}

function classifyOsBrand(osText: string): OsBrand {
  const lower = osText.toLowerCase();
  if (lower.includes('android')) return 'android';
  if (lower.includes('ipados') || lower.includes('ipad')) return 'ipados';
  if (lower.includes('ios') || lower.includes('iphone') || lower.includes('ipod')) {
    return 'ios';
  }
  if (lower.includes('win')) return 'windows';
  if (lower.includes('mac') || lower.includes('darwin') || lower.includes('os x')) {
    return 'macos';
  }
  if (lower.includes('chromeos') || lower.includes('chrome os') || lower.includes('cros')) {
    return 'chromeos';
  }
  if (
    lower.includes('linux') ||
    lower.includes('ubuntu') ||
    lower.includes('fedora') ||
    lower.includes('debian')
  ) {
    return 'linux';
  }
  return 'unknown';
}

function classifyBrowserBrand(browserText: string): BrowserBrand {
  const lower = browserText.toLowerCase();
  if (lower.includes('samsung')) return 'samsung';
  if (lower.includes('edge') || lower.includes('edg')) return 'edge';
  if (lower.includes('opera') || lower.includes('opr')) return 'opera';
  if (lower.includes('brave')) return 'brave';
  if (lower.includes('vivaldi')) return 'vivaldi';
  if (lower.includes('uc browser') || lower.includes('ucbrowser')) return 'uc';
  if (lower.includes('firefox') || lower.includes('fxios')) return 'firefox';
  if (lower.includes('chrome') || lower.includes('crios') || lower.includes('chromium')) {
    return 'chrome';
  }
  if (lower.includes('safari')) return 'safari';
  return 'unknown';
}

function inferDeviceCategory(
  osBrand: OsBrand,
  resolution: string | null,
): DeviceCategory {
  let width: number | null = null;
  if (resolution) {
    const dims = resolution.match(/(\d+)\s*[x×]\s*(\d+)/i);
    if (dims?.[1]) {
      width = Number.parseInt(dims[1], 10);
    }
  }

  if (osBrand === 'ipados') return 'tablet';
  if (osBrand === 'android') {
    if (width !== null && width >= 640 && width <= 1180) return 'tablet';
    return 'mobile';
  }
  if (osBrand === 'ios') {
    if (width !== null && width >= 744) return 'tablet';
    return 'mobile';
  }
  if (
    osBrand === 'windows' ||
    osBrand === 'macos' ||
    osBrand === 'linux' ||
    osBrand === 'chromeos'
  ) {
    return 'desktop';
  }
  if (width !== null) {
    if (width < 640) return 'mobile';
    if (width < 1024) return 'tablet';
  }
  return 'desktop';
}

/**
 * Parses both legacy (`Android · Chrome (390x844)`, `Browser · Web`) and
 * enriched (`Windows 11 · Edge 131 (1440x900)`) `deviceInfo` strings into
 * structured OS and Browser metadata for icons and responsive badges.
 */
export function parseLoginDeviceInfo(raw?: string | null): ParsedDeviceInfo {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return {
      osBrand: 'unknown',
      osLabel: 'Tidak Diketahui',
      browserBrand: 'unknown',
      browserLabel: 'Browser Web',
      resolution: null,
      deviceCategory: 'desktop',
      raw: '',
    };
  }

  let working = trimmed;
  let resolution: string | null = null;
  const resMatch = working.match(/\s*\((\d{2,5})\s*[x×]\s*(\d{2,5})\)\s*$/i);
  if (resMatch) {
    resolution = `${resMatch[1]}×${resMatch[2]}`;
    working = working.slice(0, resMatch.index).trim();
  }

  const parts = working
    .split(/\s*[·•|]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  const rawOs = parts[0] || '';
  const rawBrowser = parts[1] || '';

  const osBrand = classifyOsBrand(rawOs || working);
  const browserBrand = classifyBrowserBrand(rawBrowser || working);

  const normalizedOsLabel =
    !rawOs || rawOs.toLowerCase() === 'browser'
      ? osBrand === 'unknown'
        ? 'OS Tidak Dikenal'
        : osBrand.toUpperCase()
      : rawOs;

  const normalizedBrowserLabel =
    !rawBrowser || rawBrowser.toLowerCase() === 'web'
      ? browserBrand === 'unknown'
        ? 'Browser Web'
        : browserBrand.charAt(0).toUpperCase() + browserBrand.slice(1)
      : rawBrowser;

  return {
    osBrand,
    osLabel: normalizedOsLabel,
    browserBrand,
    browserLabel: normalizedBrowserLabel,
    resolution,
    deviceCategory: inferDeviceCategory(osBrand, resolution),
    raw: trimmed,
  };
}
