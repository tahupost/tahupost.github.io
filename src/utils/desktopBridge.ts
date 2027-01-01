import type { SiakadDesktopBridge } from '../types/desktop';

export function getDesktopBridge(): SiakadDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.siakadDesktop;
  if (bridge && bridge.isDesktop === true) {
    return bridge;
  }
  return null;
}

export function isElectronDesktop(): boolean {
  return getDesktopBridge() !== null;
}

/**
 * Returns true when running in a standard desktop web browser on Windows OS
 * (excluding Mobile/Windows Phone and excluding the already-installed Electron Desktop app).
 */
export function isWindowsDesktopBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  if (isElectronDesktop()) {
    return false;
  }
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string; mobile?: boolean };
  };
  if (nav.userAgentData?.mobile === true) {
    return false;
  }
  const platformHint = (nav.userAgentData?.platform || '').trim();
  if (platformHint) {
    return /^windows$/i.test(platformHint);
  }
  const ua = nav.userAgent || '';
  if (/Windows Phone|IEMobile|Android|iPhone|iPad|iPod|Mobile/i.test(ua)) {
    return false;
  }
  return /Windows NT|Win64|WOW64|Windows/i.test(ua);
}

/**
 * Checks whether the user is actively focused inside an editable form field
 * so desktop frontend update prompts never interrupt active data entry.
 */
export function isUserActivelyEditingInput(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!active || active === document.body || active === document.documentElement) {
    return false;
  }
  const tag = active.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') {
    return true;
  }
  if (tag === 'input') {
    const type = ((active as HTMLInputElement).type || 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file'].includes(type);
  }
  return (active as HTMLElement).isContentEditable === true;
}
