import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { MOTION_EASE_OUT } from '../components/MotionPrimitives';

export interface DeleteNotificationRequest {
  key: string;
  title: string;
  targetLabel: string;
  description?: string;
  onConfirm: () => Promise<void>;
}

interface PendingDeleteItem extends DeleteNotificationRequest {
  id: string;
  expiresAt: number;
  durationMs: number;
  executing: boolean;
  error: string | null;
}

interface DeleteConfirmContextValue {
  requestDelete: (req: DeleteNotificationRequest) => void;
}

const COUNTDOWN_MS = 10_000;

const DeleteConfirmContext = createContext<DeleteConfirmContextValue | null>(null);

export function DeleteConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pendingItems, setPendingItems] = useState<PendingDeleteItem[]>([]);
  const [now, setNow] = useState<number>(() => Date.now());
  const executingKeysRef = useRef<Set<string>>(new Set());

  const executeItem = useCallback(async (item: PendingDeleteItem) => {
    if (executingKeysRef.current.has(item.key)) return;
    executingKeysRef.current.add(item.key);

    setPendingItems((prev) =>
      prev.map((p) => (p.id === item.id ? { ...p, executing: true, error: null } : p)),
    );

    try {
      await item.onConfirm();
      setPendingItems((prev) => prev.filter((p) => p.id !== item.id));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal menghapus data.';
      setPendingItems((prev) =>
        prev.map((p) =>
          p.id === item.id ? { ...p, executing: false, error: message } : p,
        ),
      );
    } finally {
      executingKeysRef.current.delete(item.key);
    }
  }, []);

  const requestDelete = useCallback((req: DeleteNotificationRequest) => {
    const startNow = Date.now();
    setNow(startNow);
    setPendingItems((prev) => {
      if (prev.some((p) => p.key === req.key)) {
        return prev;
      }
      const nextItem: PendingDeleteItem = {
        ...req,
        id: `${req.key}_${startNow}`,
        expiresAt: startNow + COUNTDOWN_MS,
        durationMs: COUNTDOWN_MS,
        executing: false,
        error: null,
      };
      return [...prev, nextItem];
    });
  }, []);

  const cancelItem = useCallback((id: string) => {
    setPendingItems((prev) => prev.filter((p) => p.id !== id));
  }, []);

  useEffect(() => {
    if (pendingItems.length === 0) return;

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
    }, 100);

    return () => window.clearInterval(timer);
  }, [pendingItems.length]);

  useEffect(() => {
    const hasExpired = pendingItems.some(
      (item) => !item.executing && !item.error && now >= item.expiresAt,
    );
    if (!hasExpired) return;

    setPendingItems((prev) =>
      prev.filter((item) => item.executing || Boolean(item.error) || now < item.expiresAt),
    );
  }, [now, pendingItems]);

  return (
    <DeleteConfirmContext.Provider value={{ requestDelete }}>
      {children}

      <div
        aria-live="assertive"
        className="fixed z-[120] bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 left-1/2 -translate-x-1/2 lg:left-auto lg:right-6 lg:translate-x-0 w-[calc(100%-1.5rem)] max-w-md space-y-2.5 pointer-events-none"
      >
        <AnimatePresence initial={false}>
          {pendingItems.map((item) => {
            const remainingMs = Math.max(0, item.expiresAt - now);
            const remainingSeconds = Math.ceil(remainingMs / 1000);
            const progressPct = Math.max(
              0,
              Math.min(100, (remainingMs / item.durationMs) * 100),
            );

            return (
              <motion.div
                key={item.id}
                layout
                initial={{ opacity: 0, y: 16, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.97 }}
                transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
                role="alertdialog"
                aria-label={item.title}
                className="pointer-events-auto bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/70 rounded-2xl shadow-2xl shadow-slate-950/15 dark:shadow-black/50 overflow-hidden"
              >
                <div className="p-3.5 sm:p-4">
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200/80 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 mt-0.5">
                      <Trash2 className="w-4 h-4" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-rose-700 dark:text-rose-300 truncate">
                          {item.title}
                        </p>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!item.error && (
                            <span className="px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 font-mono text-[11px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                              {item.executing ? 'Menghapus...' : `${remainingSeconds} dtk`}
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={item.executing}
                            onClick={() => cancelItem(item.id)}
                            className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                            aria-label="Batalkan penghapusan"
                            title="Batalkan"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 break-words">
                        {item.targetLabel}
                      </p>

                      {item.error ? (
                        <p className="text-xs text-rose-600 dark:text-rose-400 mt-1 break-words">
                          {item.error}
                        </p>
                      ) : (
                        <>
                          {item.description && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                              {item.description}
                            </p>
                          )}
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                            Penghapusan otomatis dibatalkan jika waktu habis.
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={item.executing}
                      onClick={() => cancelItem(item.id)}
                      className="min-h-[36px] inline-flex items-center justify-center px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {item.error ? 'Tutup' : 'Batalkan'}
                    </button>
                    {!item.error && (
                      <button
                        type="button"
                        disabled={item.executing}
                        onClick={() => void executeItem(item)}
                        className="min-h-[36px] inline-flex items-center justify-center px-3.5 py-1.5 rounded-xl border border-rose-600 dark:border-rose-500 bg-rose-600 hover:bg-rose-700 hover:border-rose-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {item.executing ? 'Menghapus...' : 'Hapus Sekarang'}
                      </button>
                    )}
                  </div>
                </div>

                {!item.error && (
                  <div className="h-1 w-full bg-rose-100 dark:bg-rose-950/70">
                    <div
                      className="h-full bg-rose-600 dark:bg-rose-500 transition-[width] duration-100 ease-linear"
                      style={{ width: `${item.executing ? 0 : progressPct}%` }}
                    />
                  </div>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </DeleteConfirmContext.Provider>
  );
}

export function useDeleteConfirm(): DeleteConfirmContextValue {
  const ctx = useContext(DeleteConfirmContext);
  if (!ctx) {
    throw new Error('useDeleteConfirm must be used inside DeleteConfirmProvider');
  }
  return ctx;
}
