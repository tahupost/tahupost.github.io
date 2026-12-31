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
