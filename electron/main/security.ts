import path from 'path';
import { pathToFileURL } from 'url';
import type { IpcMainInvokeEvent, Session, WebContents } from 'electron';
import type { DesktopConfig } from '../shared/types';

function matchHostPattern(hostname: string, pattern: string): boolean {
  const lowerHost = hostname.toLowerCase();
  const lowerPattern = pattern.toLowerCase().trim();
  if (!lowerPattern) return false;
  if (lowerPattern.startsWith('*.')) {
    const suffix = lowerPattern.slice(2);
    return lowerHost === suffix || lowerHost.endsWith(`.${suffix}`);
  }
  return lowerHost === lowerPattern;
}

export function isTrustedNavigationUrl(rawUrl: string, config: DesktopConfig): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') {
      return config.allowedNavigationOrigins.includes(parsed.origin.toLowerCase());
    }
    if (
      config.allowInsecureLocalhostDev &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return config.allowedNavigationOrigins.includes(parsed.origin.toLowerCase());
    }
    return false;
  } catch {
    return false;
  }
}

export function isTrustedAuthPopupUrl(rawUrl: string, config: DesktopConfig): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'about:' && parsed.href === 'about:blank') {
      return true;
    }
    if (parsed.protocol !== 'https:') {
      // Allow local dev origin popup if explicitly in dev mode
      if (
        config.allowInsecureLocalhostDev &&
        parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
      ) {
        return config.allowedNavigationOrigins.includes(parsed.origin.toLowerCase());
      }
      return false;
    }
    if (config.allowedNavigationOrigins.includes(parsed.origin.toLowerCase())) {
      return true;
    }
    return config.allowedAuthHosts.some((pattern) =>
      matchHostPattern(parsed.hostname, pattern),
    );
  } catch {
    return false;
  }
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function isOfflinePageUrl(rawUrl: string, offlineHtmlPath: string): boolean {
  try {
    const expectedUrl = pathToFileURL(path.resolve(offlineHtmlPath)).href.toLowerCase();
    const parsed = new URL(rawUrl);
    const normalizedActual = `${parsed.origin}${parsed.pathname}`.toLowerCase();
    // file:// URLs have origin 'null', so compare href without query/hash
    const actualNoQuery = parsed.href.split(/[?#]/)[0]?.toLowerCase() ?? normalizedActual;
    return actualNoQuery === expectedUrl;
  } catch {
    return false;
  }
}

export function assertTrustedIpcSender(
  event: IpcMainInvokeEvent,
  config: DesktopConfig,
  offlineHtmlPath: string,
): void {
  const senderFrame = event.senderFrame;
  const senderUrl = senderFrame?.url || event.sender.getURL();
  if (!senderUrl) {
    throw new Error('Blocked IPC call from empty origin.');
  }
  const allowed =
    isTrustedNavigationUrl(senderUrl, config) ||
    isOfflinePageUrl(senderUrl, offlineHtmlPath);
  if (!allowed) {
    throw new Error(`Blocked IPC call from untrusted origin: ${senderUrl}`);
  }
}

/**
 * Removes Electron/<version> token from Chromium User-Agent so Google OAuth
 * (Firebase signInWithPopup) does not reject the desktop window with
 * `403 disallowed_useragent`, while preserving standard Chromium version info.
 */
export function buildCompatibleUserAgent(baseUserAgent: string): string {
  return baseUserAgent
    .replace(/\sElectron\/[^\s]+/g, '')
    .replace(/\ssiakad-presisi-desktop\/[^\s]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function buildDesktopCspHeader(config: DesktopConfig): string {
  const connectHosts = config.allowedConnectHosts
    .map((h) => `https://${h}`)
    .concat(
      config.allowInsecureLocalhostDev
        ? ['http://localhost:*', 'http://127.0.0.1:*', 'ws://localhost:*', 'ws://127.0.0.1:*']
        : [],
    );

  const authFrameHosts = [
    'https://accounts.google.com',
    'https://*.firebaseapp.com',
    'https://*.web.app',
    'https://apis.google.com',
  ];

  // Note: index.html includes an inline pre-paint theme/viewport script, and Vite/React/Tailwind
  // + Firebase Auth/Firestore + Cloudinary + Google Fonts require explicit HTTPS allowlists.
  // object-src 'none' and frame-ancestors 'none' prevent plugin injection and clickjacking.
  const directives = [
    `default-src 'self' ${config.allowedNavigationOrigins.join(' ')}`,
    `script-src 'self' 'unsafe-inline' ${config.allowedNavigationOrigins.join(' ')} https://apis.google.com https://www.gstatic.com`,
    `style-src 'self' 'unsafe-inline' ${config.allowedNavigationOrigins.join(' ')} https://fonts.googleapis.com`,
    `img-src 'self' data: blob: https://res.cloudinary.com https://*.googleusercontent.com https://*.gstatic.com ${config.allowedNavigationOrigins.join(' ')}`,
    `font-src 'self' data: https://fonts.gstatic.com ${config.allowedNavigationOrigins.join(' ')}`,
    `connect-src 'self' blob: data: ${connectHosts.join(' ')}`,
    `frame-src 'self' blob: ${authFrameHosts.join(' ')}`,
    `worker-src 'self' blob:`,
    `media-src 'self' blob: https://res.cloudinary.com`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self' https://accounts.google.com`,
    `frame-ancestors 'none'`,
  ];

  return directives.join('; ');
}

const ALLOWED_SESSION_PERMISSIONS = new Set([
  'clipboard-read',
  'clipboard-sanitized-write',
  'fullscreen',
]);

export function configureSessionSecurity(
  targetSession: Session,
  config: DesktopConfig,
): void {
  // Sanitize User-Agent for Google OAuth compatibility
  targetSession.setUserAgent(buildCompatibleUserAgent(targetSession.getUserAgent()));

  // Deny dangerous browser permissions by default (camera, mic, geolocation, USB, etc.)
  targetSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents.getURL();
    if (
      ALLOWED_SESSION_PERMISSIONS.has(permission) &&
      isTrustedNavigationUrl(url, config)
    ) {
      callback(true);
      return;
    }
    callback(false);
  });

  targetSession.setPermissionCheckHandler((webContents, permission) => {
    const url = webContents?.getURL() || '';
    return (
      ALLOWED_SESSION_PERMISSIONS.has(permission) &&
      isTrustedNavigationUrl(url, config)
    );
  });

  // Enforce CSP & security response headers on our trusted application origins
  const cspHeader = buildDesktopCspHeader(config);
  targetSession.webRequest.onHeadersReceived((details, callback) => {
    if (
      (details.resourceType === 'mainFrame' || details.resourceType === 'subFrame') &&
      isTrustedNavigationUrl(details.url, config)
    ) {
      const responseHeaders: Record<string, string | string[]> = {
        ...(details.responseHeaders ?? {}),
      };
      // Remove any existing conflicting CSP header key regardless of casing
      for (const key of Object.keys(responseHeaders)) {
        if (key.toLowerCase() === 'content-security-policy') {
          delete responseHeaders[key];
        }
      }
      responseHeaders['Content-Security-Policy'] = [cspHeader];
      responseHeaders['X-Content-Type-Options'] = ['nosniff'];
      callback({ responseHeaders });
      return;
    }
    callback({ responseHeaders: details.responseHeaders });
  });
}

export function hardenWebContentsNavigation(
  webContents: WebContents,
  config: DesktopConfig,
  offlineHtmlPath: string,
  openExternal: (url: string) => void,
): void {
  // Prevent <webview> tag creation unconditionally
  webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  // Restrict top-level navigation to trusted app origins and local offline UI
  webContents.on('will-navigate', (event, targetUrl) => {
    if (
      isTrustedNavigationUrl(targetUrl, config) ||
      isOfflinePageUrl(targetUrl, offlineHtmlPath)
    ) {
      return;
    }
    event.preventDefault();
    if (isSafeExternalUrl(targetUrl)) {
      openExternal(targetUrl);
    }
  });

  // Control popups: allow ONLY Firebase Auth / Google OAuth popups in a hardened child window.
  // Route other safe external HTTPS links to the default OS browser.
  webContents.setWindowOpenHandler(({ url }) => {
    if (isTrustedAuthPopupUrl(url, config)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          minimizable: false,
          maximizable: false,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false,
            webviewTag: false,
          },
        },
      };
    }

    if (isSafeExternalUrl(url)) {
      openExternal(url);
    }
    return { action: 'deny' };
  });

  // Also harden any newly spawned auth popup windows
  webContents.on('did-create-window', (childWindow) => {
    childWindow.setMenuBarVisibility(false);
    childWindow.removeMenu();
    childWindow.webContents.on('will-attach-webview', (event) => {
      event.preventDefault();
    });
    childWindow.webContents.on('will-navigate', (event, navUrl) => {
      if (!isTrustedAuthPopupUrl(navUrl, config)) {
        event.preventDefault();
      }
    });
    childWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (isSafeExternalUrl(url)) {
        openExternal(url);
      }
      return { action: 'deny' };
    });
  });
}
