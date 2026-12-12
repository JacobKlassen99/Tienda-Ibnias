import { useEffect } from 'react';

interface GuardEntry {
  reason: string;
}

const activeGuards = new Map<string, GuardEntry>();
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber error
    }
  });
}

export function setPwaUpdateGuard(id: string, active: boolean, reason: string): void {
  const existed = activeGuards.has(id);
  if (active) {
    const prev = activeGuards.get(id);
    if (!prev || prev.reason !== reason) {
      activeGuards.set(id, { reason });
      notifyListeners();
    }
  } else if (existed) {
    activeGuards.delete(id);
    notifyListeners();
  }
}

export function clearPwaUpdateGuard(id: string): void {
  if (activeGuards.delete(id)) {
    notifyListeners();
  }
}

export function subscribePwaUpdateGuards(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function hasActiveDomFormOrPendingDialog(): string | null {
  if (typeof document === 'undefined') return null;

  // Modales con formularios abiertos o pendientes de confirmación
  const openDialogForms = document.querySelectorAll('[role="dialog"] form');
  if (openDialogForms.length > 0) {
    return 'Tienes una operación abierta en curso. Finaliza o cancela antes de actualizar.';
  }

  // Avisos visibles de guardado en curso o pendiente de confirmación
  const pendingStatus = document.querySelector(
    '[data-write-status="saving"], [data-write-status="pending_confirmation"]'
  );
  if (pendingStatus) {
    return 'Hay un registro guardándose o pendiente de confirmación. Espera un momento antes de actualizar.';
  }

  return null;
}

export function getActivePwaUpdateBlockers(): string[] {
  const reasons = Array.from(activeGuards.values()).map((entry) => entry.reason);
  const domBlocker = hasActiveDomFormOrPendingDialog();
  if (domBlocker && !reasons.includes(domBlocker)) {
    reasons.push(domBlocker);
  }
  return reasons;
}

export function hasActivePwaUpdateBlockers(): boolean {
  return getActivePwaUpdateBlockers().length > 0;
}

/**
 * Registra una condición de bloqueo temporal para evitar recargas por actualización PWA
 * mientras el usuario llena un formulario, edita un registro o espera confirmación del servidor.
 */
export function usePwaUpdateGuard(id: string, active: boolean, reason: string): void {
  useEffect(() => {
    setPwaUpdateGuard(id, active, reason);
    return () => {
      clearPwaUpdateGuard(id);
    };
  }, [id, active, reason]);
}
