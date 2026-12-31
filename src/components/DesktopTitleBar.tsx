import React from 'react';
import { GraduationCap } from 'lucide-react';
import { useWindowControlsOverlay } from '../hooks/useWindowControlsOverlay';

/**
 * Minimal native-style Desktop PWA title bar rendered ONLY when the browser activates
 * Window Controls Overlay (`display_override: ["window-controls-overlay", ...]`).
 * Keeps the window cleanly draggable across the entire top strip while reserving exact
 * safe coordinates for native Windows/macOS window control buttons.
 */
export const DesktopTitleBar: React.FC = () => {
  const { visible, height, x, width } = useWindowControlsOverlay();

  if (!visible || height <= 0) {
    return null;
  }

  return (
    <div
      data-desktop-titlebar="true"
      aria-hidden="true"
      style={{ height: `${height}px` }}
      className="wco-drag-region fixed top-0 inset-x-0 z-[95] bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800/80 select-none overflow-hidden"
    >
      <div
        style={{
          marginLeft: `env(titlebar-area-x, ${x}px)`,
          width: `env(titlebar-area-width, ${width > 0 ? `${width}px` : '100%'})`,
        }}
        className="h-full px-3 flex items-center gap-2 min-w-0"
      >
        <div className="w-5 h-5 rounded-md bg-teal-700 text-white flex items-center justify-center shrink-0 shadow-2xs">
          <GraduationCap className="w-3 h-3" />
        </div>
        <span className="text-[12px] font-semibold font-display tracking-tight text-slate-700 dark:text-slate-200 truncate">
          SIAKAD Presisi
        </span>
      </div>
    </div>
  );
};
