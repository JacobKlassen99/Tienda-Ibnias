import { useCallback, useEffect, useMemo, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type InstallBrowserKind = 'safari' | 'chrome' | 'edge' | 'firefox' | 'inapp' | 'other';

export interface InstallPlatformInfo {
  isIOS: boolean;
  isIPad: boolean;
  isAndroid: boolean;
  isDesktop: boolean;
  isMacSafari: boolean;
  browser: InstallBrowserKind;
}

export interface InstallGuideStep {
  number: 1 | 2 | 3;
  icon: 'share' | 'plus-square' | 'check' | 'menu' | 'download';
  title: string;
  hint?: string;
}

export interface BrowserInstallGuide {
  heading: string;
  note?: string;
  steps: InstallGuideStep[];
}

export const PWA_INSTALL_SESSION_DISMISS_KEY = 'ibnias_pwa_install_dismissed_session_v2';
export const PWA_INSTALL_REOPEN_EVENT = 'ibnias:open-pwa-install';

// Captura temprana del evento beforeinstallprompt antes de que monte React
let capturedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<(ev: BeforeInstallPromptEvent | null) => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    capturedDeferredPrompt = e as BeforeInstallPromptEvent;
    promptListeners.forEach((fn) => fn(capturedDeferredPrompt));
  });
  window.addEventListener('appinstalled', () => {
    capturedDeferredPrompt = null;
    promptListeners.forEach((fn) => fn(null));
  });
}

export function detectStandaloneMode(
  win: Pick<Window, 'matchMedia' | 'navigator'> | undefined = typeof window !== 'undefined'
    ? window
    : undefined,
  doc: Pick<Document, 'referrer'> | undefined = typeof document !== 'undefined'
    ? document
    : undefined
): boolean {
  if (!win) return false;
  try {
    if (typeof win.matchMedia === 'function') {
      if (win.matchMedia('(display-mode: standalone)').matches) return true;
      if (win.matchMedia('(display-mode: window-controls-overlay)').matches) return true;
      if (win.matchMedia('(display-mode: fullscreen)').matches) return true;
    }
  } catch {
    // Ignore matchMedia errors in restricted environments
  }
  const nav = win.navigator as Navigator & { standalone?: boolean };
  if (nav?.standalone === true) return true;
  if (doc?.referrer && doc.referrer.startsWith('android-app://')) return true;
  return false;
}

export function detectInstallPlatform(
  userAgent?: string,
  platform?: string,
  maxTouchPoints?: number
): InstallPlatformInfo {
  const ua = (
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  ).trim();
  const plat = (
    platform ?? (typeof navigator !== 'undefined' ? navigator.platform : '')
  ).trim();
  const touchPoints =
    maxTouchPoints ?? (typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0);

  const lower = ua.toLowerCase();
  const isIPad =
    /ipad/i.test(ua) || (plat === 'MacIntel' && touchPoints > 1);
  const isIOS = /iphone|ipod/i.test(ua) || isIPad;
  const isAndroid = !isIOS && /android/i.test(ua);
  const isDesktop = !isIOS && !isAndroid;

  let browser: InstallBrowserKind = 'other';
  if (isIOS) {
    if (/fban|fbav|instagram|whatsapp|line\/|micromessenger|tiktok/i.test(ua)) {
      browser = 'inapp';
    } else if (/crios/i.test(ua)) {
      browser = 'chrome';
    } else if (/edgios/i.test(ua)) {
      browser = 'edge';
    } else if (/fxios/i.test(ua)) {
      browser = 'firefox';
    } else if (/safari/i.test(ua)) {
      browser = 'safari';
    }
  } else {
    if (/edg\//i.test(ua) || /edga\//i.test(ua)) {
      browser = 'edge';
    } else if (/firefox|fxios/i.test(ua)) {
      browser = 'firefox';
    } else if (/chrome|chromium/i.test(ua) && !/opr\//i.test(ua)) {
      browser = 'chrome';
    } else if (/safari/i.test(ua) && !/chrome|chromium|android/i.test(ua)) {
      browser = 'safari';
    }
  }

  const isMacSafari =
    isDesktop && /macintosh/i.test(lower) && browser === 'safari';

  return {
    isIOS,
    isIPad,
    isAndroid,
    isDesktop,
    isMacSafari,
    browser,
  };
}

export function getBrowserInstallGuide(info: InstallPlatformInfo): BrowserInstallGuide {
  if (info.isIOS) {
    const deviceLabel = info.isIPad ? 'iPad' : 'iPhone';
    if (info.browser === 'inapp') {
      return {
        heading: `Instalar en ${deviceLabel}`,
        note: 'Abre esta página en Safari para poder instalar la aplicación:',
        steps: [
          { number: 1, icon: 'share', title: 'Pulsa Compartir', hint: 'En Safari, toca el botón Compartir' },
          { number: 2, icon: 'plus-square', title: 'Selecciona Añadir a pantalla de inicio' },
          { number: 3, icon: 'check', title: 'Pulsa Añadir' },
        ],
      };
    }

    if (info.browser === 'chrome' || info.browser === 'edge') {
      const shareHint = info.browser === 'chrome'
        ? 'En la barra superior derecha de Chrome'
        : 'En el menú inferior de Edge';
      return {
        heading: `Instalar en ${deviceLabel}`,
        steps: [
          { number: 1, icon: 'share', title: 'Pulsa Compartir', hint: shareHint },
          { number: 2, icon: 'plus-square', title: 'Selecciona Añadir a pantalla de inicio' },
          { number: 3, icon: 'check', title: 'Pulsa Añadir' },
        ],
      };
    }

    if (info.browser === 'firefox') {
      return {
        heading: `Instalar en ${deviceLabel}`,
        note: 'En iOS, la instalación directa requiere usar el botón Compartir o abrir en Safari:',
        steps: [
          { number: 1, icon: 'share', title: 'Pulsa Compartir', hint: 'Desde el menú de Firefox o en Safari' },
          { number: 2, icon: 'plus-square', title: 'Selecciona Añadir a pantalla de inicio' },
          { number: 3, icon: 'check', title: 'Pulsa Añadir' },
        ],
      };
    }

    // Safari iOS / iPadOS (predeterminado)
    return {
      heading: `Instalar en ${deviceLabel}`,
      steps: [
        {
          number: 1,
          icon: 'share',
          title: 'Pulsa Compartir',
          hint: info.isIPad ? 'En la barra superior de Safari' : 'En la barra inferior de Safari',
        },
        { number: 2, icon: 'plus-square', title: 'Selecciona Añadir a pantalla de inicio' },
        { number: 3, icon: 'check', title: 'Pulsa Añadir' },
      ],
    };
  }

  if (info.isAndroid) {
    if (info.browser === 'firefox') {
      return {
        heading: 'Instalar en Android (Firefox)',
        steps: [
          { number: 1, icon: 'menu', title: 'Pulsa el menú ⋮', hint: 'En la barra de Firefox' },
          { number: 2, icon: 'download', title: 'Selecciona Instalar' },
          { number: 3, icon: 'check', title: 'Confirma Añadir' },
        ],
      };
    }
    return {
      heading: 'Instalar en Android',
      steps: [
        { number: 1, icon: 'menu', title: 'Pulsa el menú ⋮', hint: 'En la esquina superior derecha' },
        { number: 2, icon: 'download', title: 'Selecciona Instalar aplicación', hint: 'O Añadir a pantalla de inicio' },
        { number: 3, icon: 'check', title: 'Pulsa Instalar' },
      ],
    };
  }

  if (info.isMacSafari) {
    return {
      heading: 'Instalar en Mac (Safari)',
      steps: [
        { number: 1, icon: 'share', title: 'Pulsa Compartir', hint: 'O abre el menú Archivo' },
        { number: 2, icon: 'plus-square', title: 'Selecciona Añadir al Dock' },
        { number: 3, icon: 'check', title: 'Pulsa Añadir' },
      ],
    };
  }

  if (info.browser === 'firefox') {
    return {
      heading: 'Instalar en computadora',
      note: 'Firefox en computadora no instala aplicaciones web directamente. Ábrela en Chrome o Edge:',
      steps: [
        { number: 1, icon: 'download', title: 'Abre Tienda Ibnias en Chrome o Edge' },
        { number: 2, icon: 'menu', title: 'Pulsa el icono Instalar en la barra de direcciones' },
        { number: 3, icon: 'check', title: 'Confirma Instalar' },
      ],
    };
  }

  return {
    heading: 'Instalar en computadora',
    steps: [
      { number: 1, icon: 'download', title: 'Pulsa el icono Instalar', hint: 'En el extremo derecho de la barra de direcciones' },
      { number: 2, icon: 'menu', title: 'O abre el menú del navegador', hint: 'Guardar y compartir → Instalar Tienda Ibnias' },
      { number: 3, icon: 'check', title: 'Confirma Instalar' },
    ],
  };
}

function readSessionDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(PWA_INSTALL_SESSION_DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

export function triggerReopenPWAInstallPrompt(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PWA_INSTALL_SESSION_DISMISS_KEY);
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new CustomEvent(PWA_INSTALL_REOPEN_EVENT));
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => capturedDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandaloneMode());
  const [dismissedInSession, setDismissedInSession] = useState<boolean>(() =>
    readSessionDismissed()
  );

  const platformInfo = useMemo(() => detectInstallPlatform(), []);
  const installGuide = useMemo(() => getBrowserInstallGuide(platformInfo), [platformInfo]);

  useEffect(() => {
    setIsInstalled(detectStandaloneMode());

    const handleCaptured = (ev: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(ev);
    };
    promptListeners.add(handleCaptured);

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    const handleReopen = () => {
      setDismissedInSession(false);
    };

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    const handleDisplayChange = () => {
      setIsInstalled(detectStandaloneMode());
    };

    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener(PWA_INSTALL_REOPEN_EVENT, handleReopen);
    mediaQuery?.addEventListener?.('change', handleDisplayChange);

    return () => {
      promptListeners.delete(handleCaptured);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener(PWA_INSTALL_REOPEN_EVENT, handleReopen);
      mediaQuery?.removeEventListener?.('change', handleDisplayChange);
    };
  }, []);

  const dismissForSession = useCallback(() => {
    setDismissedInSession(true);
    try {
      window.sessionStorage.setItem(PWA_INSTALL_SESSION_DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
        capturedDeferredPrompt = null;
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  }, [deferredPrompt]);

  const shouldShowPrompt = !isInstalled && !dismissedInSession;

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS: platformInfo.isIOS,
    platformInfo,
    installGuide,
    dismissedInSession,
    shouldShowPrompt,
    dismissForSession,
    install,
  };
}
