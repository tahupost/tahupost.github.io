import fs from 'fs';
import path from 'path';
import { screen } from 'electron';

export interface SavedWindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized: boolean;
}

const DEFAULT_WIDTH = 1366;
const DEFAULT_HEIGHT = 840;
const MIN_WIDTH = 900;
const MIN_HEIGHT = 600;

export function loadSavedWindowBounds(userDataDir: string): SavedWindowBounds {
  const primaryArea = screen.getPrimaryDisplay().workArea;
  const fallbackWidth = Math.min(DEFAULT_WIDTH, Math.max(MIN_WIDTH, primaryArea.width - 60));
  const fallbackHeight = Math.min(DEFAULT_HEIGHT, Math.max(MIN_HEIGHT, primaryArea.height - 60));
  const fallback: SavedWindowBounds = {
    width: fallbackWidth,
    height: fallbackHeight,
    isMaximized: false,
  };

  const filePath = path.join(userDataDir, 'window-state.json');
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<SavedWindowBounds>;
    const width =
      typeof raw.width === 'number' && Number.isFinite(raw.width)
        ? Math.max(MIN_WIDTH, Math.min(raw.width, primaryArea.width))
        : fallbackWidth;
    const height =
      typeof raw.height === 'number' && Number.isFinite(raw.height)
        ? Math.max(MIN_HEIGHT, Math.min(raw.height, primaryArea.height))
        : fallbackHeight;

    let x: number | undefined;
    let y: number | undefined;
    if (
      typeof raw.x === 'number' &&
      Number.isFinite(raw.x) &&
      typeof raw.y === 'number' &&
      Number.isFinite(raw.y)
    ) {
      const displays = screen.getAllDisplays();
      const visibleOnSomeDisplay = displays.some((display) => {
        const area = display.workArea;
        return (
          raw.x! + 100 >= area.x &&
          raw.x! <= area.x + area.width - 100 &&
          raw.y! + 60 >= area.y &&
          raw.y! <= area.y + area.height - 60
        );
      });
      if (visibleOnSomeDisplay) {
        x = Math.round(raw.x);
        y = Math.round(raw.y);
      }
    }

    return {
      width: Math.round(width),
      height: Math.round(height),
      x,
      y,
      isMaximized: Boolean(raw.isMaximized),
    };
  } catch {
    return fallback;
  }
}

export function saveWindowBounds(userDataDir: string, bounds: SavedWindowBounds): void {
  const filePath = path.join(userDataDir, 'window-state.json');
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(bounds, null, 2)}\n`, 'utf-8');
  } catch {
    // Non-fatal
  }
}

export const WINDOW_MIN_WIDTH = MIN_WIDTH;
export const WINDOW_MIN_HEIGHT = MIN_HEIGHT;
