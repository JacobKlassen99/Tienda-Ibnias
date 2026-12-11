import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LogOut, X } from 'lucide-react';

export const BACK_PRIORITY = {
  POPOVER: 100,
  MODAL: 80,
  SUBDETAIL: 60,
  DETAIL: 50,
  SUBMODULE: 30,
  ADMIN_MOBILE_SECTION: 20,
  TAB_ADMIN: 12,
  TAB_REPORTES: 10,
  ROOT_EXIT: 0,
} as const;

export interface BackLayerEntry {
  id: number;
  priority: number;
  order: number;
  handler: () => boolean | void;
}

/**
 * Orden determinista LIFO por prioridad para pruebas y runtime:
 * POPOVER (100) > MODAL (80) > SUBDETAIL (60) > DETAIL (50) > SUBMODULE (30)
 * > ADMIN_MOBILE_SECTION (20) > TAB_ADMIN (12) > TAB_REPORTES (10) > ROOT_EXIT (0).
 */
export function resolveTopBackHandler(entries: readonly BackLayerEntry[]): BackLayerEntry | null {
  if (!entries.length) return null;
  let top = entries[0];
  for (let i = 1; i < entries.length; i += 1) {
    const candidate = entries[i];
    if (
      candidate.priority > top.priority ||
      (candidate.priority === top.priority && candidate.order > top.order)
    ) {
      top = candidate;
    }
  }
  return top;
}

interface BackNavigationContextValue {
  registerLayer: (priority: number, handlerRef: React.MutableRefObject<() => boolean | void>) => () => void;
  triggerBack: () => void;
  openExitConfirm: () => void;
  exitConfirmOpen: boolean;
  closeExitConfirm: () => void;
}

const BackNavigationContext = createContext<BackNavigationContextValue | null>(null);

function isGuardState(state: unknown, expected: 'base' | 'active'): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    (state as Record<string, unknown>).__ibniasGuard === expected
  );
}

interface BackNavigationProviderProps {
  enabled: boolean;
  children: React.ReactNode;
}

export const BackNavigationProvider: React.FC<BackNavigationProviderProps> = ({
  enabled,
  children,
}) => {
  const entriesRef = useRef<Array<{ id: number; priority: number; order: number; handlerRef: React.MutableRefObject<() => boolean | void> }>>([]);
  const nextIdRef = useRef(1);
  const nextOrderRef = useRef(1);
  const allowExitRef = useRef(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);

  const openExitConfirm = useCallback(() => {
    setExitConfirmOpen(true);
  }, []);

  const closeExitConfirm = useCallback(() => {
    setExitConfirmOpen(false);
  }, []);

  const registerLayer = useCallback(
    (priority: number, handlerRef: React.MutableRefObject<() => boolean | void>) => {
      const id = nextIdRef.current++;
      const order = nextOrderRef.current++;
      entriesRef.current.push({ id, priority, order, handlerRef });
      return () => {
        entriesRef.current = entriesRef.current.filter((entry) => entry.id !== id);
      };
    },
    []
  );

  const triggerBack = useCallback(() => {
    if (exitConfirmOpen) {
      setExitConfirmOpen(false);
      return;
    }

    const activeEntries: BackLayerEntry[] = entriesRef.current.map((entry) => ({
      id: entry.id,
      priority: entry.priority,
      order: entry.order,
      handler: () => entry.handlerRef.current(),
    }));

    const top = resolveTopBackHandler(activeEntries);
    if (top) {
      const result = top.handler();
      if (result === false) {
        return;
      }
      return;
    }

    setExitConfirmOpen(true);
  }, [exitConfirmOpen]);

  const confirmAppExit = useCallback(() => {
    setExitConfirmOpen(false);
    if (typeof window === 'undefined') return;
    allowExitRef.current = true;
    try {
      window.close();
    } catch {
      // Ignorado si el navegador bloquea window.close()
    }
    window.setTimeout(() => {
      if (window.closed) return;
      if (window.history.length > 2) {
        window.history.go(-2);
      } else if (window.history.length > 1) {
        window.history.back();
      }
      window.setTimeout(() => {
        allowExitRef.current = false;
      }, 400);
    }, 80);
  }, []);

  const triggerBackRef = useRef(triggerBack);
  triggerBackRef.current = triggerBack;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      setExitConfirmOpen(false);
      return;
    }

    allowExitRef.current = false;

    const current = window.history.state;
    if (!isGuardState(current, 'active')) {
      if (!isGuardState(current, 'base')) {
        const preserved =
          typeof current === 'object' && current !== null ? (current as Record<string, unknown>) : {};
        window.history.replaceState({ ...preserved, __ibniasGuard: 'base' }, '');
      }
      window.history.pushState({ __ibniasGuard: 'active' }, '');
    }

    const handlePopState = () => {
      if (allowExitRef.current) return;
      if (!isGuardState(window.history.state, 'active')) {
        window.history.pushState({ __ibniasGuard: 'active' }, '');
      }
      triggerBackRef.current();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [enabled]);

  const contextValue = useMemo<BackNavigationContextValue>(
    () => ({
      registerLayer,
      triggerBack,
      openExitConfirm,
      exitConfirmOpen,
      closeExitConfirm,
    }),
    [registerLayer, triggerBack, openExitConfirm, exitConfirmOpen, closeExitConfirm]
  );

  return (
    <BackNavigationContext.Provider value={contextValue}>
      {children}
      {enabled && exitConfirmOpen && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-xs no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="exit-app-confirm-title"
          data-exit-confirm-modal="true"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl border border-slate-200">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-rose-50 border border-rose-200/80 text-[#DC2626] flex items-center justify-center shrink-0">
                  <LogOut className="h-5 w-5" />
                </div>
                <div>
                  <h3
                    id="exit-app-confirm-title"
                    className="text-base font-bold text-slate-900"
                  >
                    Salir de Tienda Ibnias
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                    ¿Estás seguro de que quieres salir de la aplicación?
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeExitConfirm}
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-6 flex gap-2.5">
              <button
                type="button"
                onClick={closeExitConfirm}
                className="flex-1 h-11 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-sm font-semibold transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmAppExit}
                className="flex-1 h-11 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold shadow-sm transition flex items-center justify-center cursor-pointer"
              >
                Salir
              </button>
            </div>
          </div>
        </div>
      )}
    </BackNavigationContext.Provider>
  );
};

export function useBackLayer(
  active: boolean,
  priority: number,
  handler: () => boolean | void
): void {
  const context = useContext(BackNavigationContext);
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!active || !context) return;
    return context.registerLayer(priority, handlerRef);
  }, [active, priority, context]);
}

export function useRegisterBackDismissible(active: boolean, onDismiss: () => void): void {
  useBackLayer(active, BACK_PRIORITY.POPOVER, () => {
    onDismiss();
  });
}

export function useRegisterBackModal(
  active: boolean,
  onClose: () => void,
  canClose: boolean = true
): void {
  useBackLayer(active, BACK_PRIORITY.MODAL, () => {
    if (!canClose) return false;
    onClose();
    return true;
  });
}

export function useRegisterBackScreen(
  active: boolean,
  priority: number,
  onBack: () => boolean | void
): void {
  useBackLayer(active, priority, onBack);
}

export function useTriggerAppBack(): () => void {
  const context = useContext(BackNavigationContext);
  return context?.triggerBack ?? (() => {});
}
