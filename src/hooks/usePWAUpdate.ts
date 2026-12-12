import { useState, useEffect, useCallback, useRef } from 'react';
import { registerSW } from 'virtual:pwa-register';
import {
  getActivePwaUpdateBlockers,
  subscribePwaUpdateGuards,
} from '../utils/pwaUpdateGuard';

export const SESSION_DISMISSED_KEY = 'ibnias_pwa_update_dismissed_session';
const CHECK_THROTTLE_MS = 30_000;
const PERIODIC_CHECK_MS = 30 * 60 * 1000;

export function usePWAUpdate() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [updateFunction, setUpdateFunction] = useState<
    ((reloadPage?: boolean) => Promise<void>) | null
  >(null);
  const [isDismissed, setIsDismissed] = useState<boolean>(() => {
    // Session-only dismissal: sessionStorage clears when app/tab closes so pending updates reappear on reopen
    try {
      return sessionStorage.getItem(SESSION_DISMISSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [updating, setUpdating] = useState(false);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);

  const userInitiatedUpdateRef = useRef(false);
  const lastCheckAtRef = useRef(0);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    const checkForUpdates = (force = false) => {
      const reg = registrationRef.current;
      if (!reg) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      const now = Date.now();
      if (!force && now - lastCheckAtRef.current < CHECK_THROTTLE_MS) return;
      lastCheckAtRef.current = now;

      if (reg.waiting) {
        setNeedRefresh(true);
      }

      reg.update().catch(() => {
        // Ignore transient offline/check errors
      });
    };

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onOfflineReady() {
        // App assets cached for offline use
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        registrationRef.current = registration;

        if (registration.waiting) {
          setNeedRefresh(true);
        }

        // Immediate update check after registration completes
        checkForUpdates(true);
      },
      onRegisterError(error) {
        console.warn('SW registration failed:', error);
      },
    });

    setUpdateFunction(() => updateSW);

    const checkInterval = window.setInterval(() => {
      checkForUpdates(false);
    }, PERIODIC_CHECK_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates(false);
      }
    };

    const handleFocus = () => {
      checkForUpdates(false);
    };

    const handleOnline = () => {
      checkForUpdates(true);
    };

    // Only reload on controllerchange if the user explicitly clicked "Actualizar aplicación"
    const handleControllerChange = () => {
      if (userInitiatedUpdateRef.current) {
        window.location.reload();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    }

    return () => {
      window.clearInterval(checkInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
    };
  }, []);

  // Limpiar aviso de bloqueo automáticamente cuando terminen los formularios/operaciones pendientes
  useEffect(() => {
    if (!blockedReason) return;
    return subscribePwaUpdateGuards(() => {
      if (getActivePwaUpdateBlockers().length === 0) {
        setBlockedReason(null);
      }
    });
  }, [blockedReason]);

  // Dismiss notification for current session only
  const dismissUpdate = useCallback(() => {
    try {
      sessionStorage.setItem(SESSION_DISMISSED_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
    setBlockedReason(null);
    setIsDismissed(true);
  }, []);

  // Activate pending SW and reload ONLY when no dirty forms / active saves block it
  const updateNow = useCallback(async () => {
    if (updating) return;

    const blockers = getActivePwaUpdateBlockers();
    if (blockers.length > 0) {
      setBlockedReason(blockers[0]);
      return;
    }

    setBlockedReason(null);
    setUpdating(true);
    userInitiatedUpdateRef.current = true;

    try {
      sessionStorage.removeItem(SESSION_DISMISSED_KEY);
    } catch {
      // Ignore
    }

    if (!updateFunction) {
      window.location.reload();
      return;
    }

    try {
      await updateFunction(true);
    } catch (err) {
      console.warn('Error activating service worker update, reloading directly:', err);
      window.location.reload();
    }
  }, [updateFunction, updating]);

  const showBanner = needRefresh && !isDismissed;

  return {
    showBanner,
    needRefresh,
    updating,
    blockedReason,
    updateNow,
    dismissUpdate,
  };
}
