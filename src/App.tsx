import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ActiveTab,
  AdminMemoryData,
  AdminSectionId,
  AdminSessionAuth,
  AdminSyncModule,
  CierreEstado,
  CierreMensual,
  GeneralMemoryData,
  GeneralSyncModule,
  GeneralSyncState,
  HistorialPostCierreItem,
  UserRole,
} from './types';
import {
  ADMIN_SYNC_MODULES,
  adminCierresContabilizar,
  adminCierresEstado,
  adminCierresHistorial,
  adminCierresListar,
  adminLock,
  adminLockOnUnload,
  adminUnlock,
  isAdminAuthError,
  isAmbiguousWriteResponse,
  login,
  registerClosedMonthInterceptor,
} from './api';
import {
  clearAdminMemory,
  clearGeneralMemory,
  createEmptyAdminMemoryData,
  createEmptyGeneralMemoryData,
  getAdminMemoryData,
  getAdminModulesNeedingSync,
  hydrateGeneralMemoryFromIDB,
  isGeneralCacheFresh,
  lockAdminMemoryKeepCache,
  reconcileDeletedGeneralRecordLocally,
  reconcileEditedGeneralRecordLocally,
  removePlanillaFromAdminMemory,
  resetGeneralCache,
  syncAdminData,
  syncGeneralData,
  SyncStatus,
} from './sync/syncService';
import {
  invalidateAdminReportsCacheForModules,
  refreshAffectedAdminReports,
} from './sync/adminReportsCache';
import {
  extractPeriodFromClosedMonthError,
  normalizeCierresResponse,
  normalizeHistorialCierresResponse,
} from './utils/cierreMensual';
import { getLocalTodayCalendarISO } from './utils/calendarDate';
import { translateAdminError } from './utils/adminFormat';
import { Navbar } from './components/Navbar';
import { LoginView } from './components/LoginView';
import { RegisterForms } from './components/RegisterForms';
import { ReportsView } from './components/ReportsView';
import { AdminView } from './components/AdminView';
import { ClosedMonthAuthModal } from './components/admin/ClosedMonthAuthModal';
import { ToastContainer, ToastMessage } from './components/Toast';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAUpdateBanner } from './components/PWAUpdateBanner';
import { PWAInstallPrompt } from './components/PWAInstallPrompt';
import { usePWAUpdate } from './hooks/usePWAUpdate';
import { usePwaUpdateGuard } from './utils/pwaUpdateGuard';
import {
  BACK_PRIORITY,
  BackNavigationProvider,
  useRegisterBackScreen,
} from './hooks/useBackNavigation';

const AppRootBackGuards: React.FC<{
  activeTab: ActiveTab;
  onBackFromAdmin: () => void;
  onBackFromReportes: () => void;
}> = ({ activeTab, onBackFromAdmin, onBackFromReportes }) => {
  useRegisterBackScreen(activeTab === 'admin', BACK_PRIORITY.TAB_ADMIN, onBackFromAdmin);
  useRegisterBackScreen(activeTab === 'reportes', BACK_PRIORITY.TAB_REPORTES, onBackFromReportes);
  return null;
};

const STORAGE_TOKEN_KEY = 'ibnias_token_v1';
const STORAGE_ROLE_KEY = 'ibnias_role_v1';
const LEGACY_CIERRES_STORAGE_KEY = 'ibnias_cierres_mensuales_v1';
const LEGACY_POST_CIERRE_STORAGE_KEY = 'ibnias_historial_post_cierre_v1';
const FOCUS_SYNC_COOLDOWN_MS = 15_000;

const EMPTY_GENERAL_SYNC_STATE: GeneralSyncState = {
  versiones: {},
  lastSyncedAt: null,
  moduleCounts: {},
};

export default function App() {
  const [token, setToken] = useState<string | null>(() => {
    return localStorage.getItem(STORAGE_TOKEN_KEY);
  });
  const [role, setRole] = useState<UserRole | null>(() => {
    return (localStorage.getItem(STORAGE_ROLE_KEY) as UserRole) || null;
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>('registrar');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [sheetsConnected, setSheetsConnected] = useState<boolean>(false);

  // Autorización administrativa y datos privados EXCLUSIVAMENTE EN MEMORIA
  const [adminAuth, setAdminAuth] = useState<AdminSessionAuth | null>(null);
  const [adminData, setAdminData] = useState<AdminMemoryData>(() =>
    createEmptyAdminMemoryData()
  );
  const [adminSyncStatus, setAdminSyncStatus] = useState<SyncStatus>('idle');
  const [adminSyncError, setAdminSyncError] = useState<string | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [adminHomeSignal, setAdminHomeSignal] = useState<number>(0);

  // Cierre mensual e historial centralizados en Google Sheets (EXCLUSIVAMENTE EN MEMORIA)
  const [cierresMensuales, setCierresMensuales] = useState<CierreMensual[]>([]);
  const [postClosingHistory, setPostClosingHistory] = useState<HistorialPostCierreItem[]>([]);
  const [cierresLoading, setCierresLoading] = useState<boolean>(false);

  // Modal global para autorización excepcional ante respuestas MES_CERRADO del backend
  const [closedMonthChallenge, setClosedMonthChallenge] = useState<{
    action: string;
    error: string;
    anio?: number;
    mes?: number;
    submitting: boolean;
    modalError: string | null;
    retryWithPassword: (passwordCierre: string) => Promise<{ ok: boolean; error?: string }>;
    resolve: (completed: boolean) => void;
  } | null>(null);

  // Estado de sincronización selectiva general (en memoria + respaldado por IndexedDB)
  const [generalData, setGeneralData] = useState<GeneralMemoryData>(() =>
    createEmptyGeneralMemoryData()
  );
  const [generalSyncState, setGeneralSyncState] = useState<GeneralSyncState>(
    EMPTY_GENERAL_SYNC_STATE
  );
  const [generalSyncStatus, setGeneralSyncStatus] = useState<SyncStatus>('idle');
  const [generalSyncError, setGeneralSyncError] = useState<string | null>(null);
  const [generalInitialLoading, setGeneralInitialLoading] = useState<boolean>(false);

  // Mapeo estricto de secciones administrativas a los módulos mínimos requeridos
  const getModulesForAdminSection = useCallback(
    (sectionId: AdminSectionId | null): AdminSyncModule[] => {
      switch (sectionId) {
        case 'cuentas_por_pagar':
          return ['acreedores', 'deudas', 'planes_pago', 'pagos_deudas'];
        case 'sueldos':
          return ['trabajadores', 'planillas', 'planillas_detalle'];
        case 'ventas_utilidades':
          return ['ventas_mensuales'];
        case 'reportes_administrativos':
          return ['acreedores', 'trabajadores'];
        default:
          return [];
      }
    },
    []
  );

  // Refs para acceso inmediato sin cierres obsoletos (especialmente en unload/lock)
  const tokenRef = useRef<string | null>(token);
  const activeTabRef = useRef<ActiveTab>(activeTab);
  const adminAuthRef = useRef<AdminSessionAuth | null>(adminAuth);
  const activeAdminSectionRef = useRef<AdminSectionId | null>(null);
  const cierresLastSyncedAtRef = useRef<number>(0);
  const lastFocusSyncRef = useRef<number>(0);
  const adminSyncCountRef = useRef<number>(0);
  const generalSyncCountRef = useRef<number>(0);
  const [syncingAdminModules, setSyncingAdminModules] = useState<AdminSyncModule[]>([]);

  tokenRef.current = token;
  activeTabRef.current = activeTab;
  adminAuthRef.current = adminAuth;

  const adminSyncing = adminSyncStatus === 'syncing';
  const generalSyncing = generalSyncStatus === 'syncing';

  // PWA Auto Update detection (manual confirmation only, protected by dirty/pending guards)
  const { showBanner, updating, blockedReason, updateNow, dismissUpdate } = usePWAUpdate();

  usePwaUpdateGuard(
    'closed-month-auth-challenge',
    Boolean(closedMonthChallenge),
    'Finaliza o cancela la autorización de mes cerrado antes de actualizar la aplicación.'
  );

  // Escuchar conectividad real del navegador
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
    };
    const onOffline = () => {
      setIsOnline(false);
      setSheetsConnected(false);
      setGeneralSyncStatus((prev) => (prev === 'syncing' ? 'offline' : 'offline'));
      setAdminSyncStatus((prev) => (prev === 'idle' ? 'idle' : 'offline'));
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Keep general session localStorage synchronized (adminAuth is NEVER stored here)
  useEffect(() => {
    if (token && role) {
      localStorage.setItem(STORAGE_TOKEN_KEY, token);
      localStorage.setItem(STORAGE_ROLE_KEY, role);
    } else {
      localStorage.removeItem(STORAGE_TOKEN_KEY);
      localStorage.removeItem(STORAGE_ROLE_KEY);
    }
  }, [token, role]);

  // Limpiar claves heredadas de localStorage para cierres e historial (Sheets es fuente única)
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_CIERRES_STORAGE_KEY);
      localStorage.removeItem(LEGACY_POST_CIERRE_STORAGE_KEY);
    } catch {
      // Ignorar errores de almacenamiento
    }
  }, []);

  // Toast Helpers
  const addToast = useCallback(
    (type: 'success' | 'error' | 'warning', title: string, message?: string) => {
      const id = Date.now().toString() + Math.random().toString(36).substring(2, 5);
      setToasts((prev) => [...prev, { id, type, title, message }]);
    },
    []
  );

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Revocar autorización administrativa local + servidor y limpiar datos privados de memoria
  const lockAdminSession = useCallback(
    (options?: { notifyReason?: string; showToast?: boolean; wipeMemory?: boolean }) => {
      const prevAuth = adminAuthRef.current;
      const currentToken = tokenRef.current;

      if (options?.wipeMemory !== false) {
        clearAdminMemory();
      } else {
        lockAdminMemoryKeepCache();
      }
      adminSyncCountRef.current = 0;
      setSyncingAdminModules([]);
      cierresLastSyncedAtRef.current = 0;
      activeAdminSectionRef.current = null;
      adminAuthRef.current = null;
      setAdminAuth(null);
      setAdminData(createEmptyAdminMemoryData());
      setCierresMensuales([]);
      setPostClosingHistory([]);
      setCierresLoading(false);
      setAdminSyncStatus('idle');
      setAdminSyncError(null);

      if (options?.notifyReason) {
        setLockNotice(options.notifyReason);
      } else {
        setLockNotice(null);
      }

      if (options?.showToast && options.notifyReason) {
        addToast('warning', 'Administración bloqueada', options.notifyReason);
      }

      if (currentToken && prevAuth?.adminKey) {
        void adminLock(currentToken, prevAuth.adminKey);
      }
    },
    [addToast]
  );

  // Sincronización selectiva general centralizada (Memoria + IndexedDB)
  const handleSyncGeneral = useCallback(
    async (options?: {
      showFeedback?: boolean;
      modules?: GeneralSyncModule[];
      forceModules?: GeneralSyncModule[];
      waitForInFlight?: boolean;
      fetchOptions?: boolean;
    }): Promise<boolean> => {
      const currentToken = tokenRef.current;
      if (!currentToken) return false;

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setIsOnline(false);
        setSheetsConnected(false);
        setGeneralSyncStatus('offline');
        setGeneralSyncError('Sin conexión a Internet.');
        if (options?.showFeedback) {
          addToast('warning', 'Sin conexión', 'No hay conexión a Internet para sincronizar.');
        }
        return false;
      }

      generalSyncCountRef.current += 1;
      setGeneralSyncStatus('syncing');
      try {
        const result = await syncGeneralData(currentToken, options?.modules, {
          forceModules: options?.forceModules,
          waitForInFlight: options?.waitForInFlight,
          fetchOptions: options?.fetchOptions,
        });
        setGeneralSyncState(result.state);
        setGeneralData(result.data);
        if (result.success) {
          setSheetsConnected(true);
          setGeneralSyncError(null);
          setGeneralSyncStatus('synced');
          if (options?.showFeedback) {
            const count = result.updatedModules.length;
            addToast(
              'success',
              'Sincronización completada',
              count > 0
                ? `${count} módulo(s) actualizado(s).`
                : 'Los datos generales ya están al día.'
            );
          }
          return true;
        } else {
          if (result.offline) {
            setIsOnline(false);
            setSheetsConnected(false);
            setGeneralSyncStatus('offline');
          } else {
            setSheetsConnected(false);
            setGeneralSyncStatus('error');
          }
          setGeneralSyncError(result.error || 'No se pudo completar la sincronización general.');
          if (options?.showFeedback) {
            addToast(
              'warning',
              'Sincronización general',
              result.error || 'No se pudo completar la sincronización general.'
            );
          }
          return false;
        }
      } finally {
        generalSyncCountRef.current = Math.max(0, generalSyncCountRef.current - 1);
        if (generalSyncCountRef.current === 0) {
          setGeneralSyncStatus((prev) => (prev === 'syncing' ? 'idle' : prev));
        }
      }
    },
    [addToast]
  );

  const handleSyncGeneralModule = useCallback(
    async (mod: GeneralSyncModule, opts?: { force?: boolean }): Promise<boolean> => {
      return handleSyncGeneral({
        modules: [mod],
        forceModules: opts?.force === false ? undefined : [mod],
        waitForInFlight: true,
      });
    },
    [handleSyncGeneral]
  );

  const handleReconcileEditedRecord = useCallback(
    async (hoja: string, row: number, newValores: (string | number)[]) => {
      const { state, data } = await reconcileEditedGeneralRecordLocally(hoja, row, newValores);
      setGeneralSyncState(state);
      setGeneralData(data);
    },
    []
  );

  const handleReconcileDeletedRecord = useCallback(async (hoja: string, row: number) => {
    const { state, data } = await reconcileDeletedGeneralRecordLocally(hoja, row);
    setGeneralSyncState(state);
    setGeneralData(data);
  }, []);

  // Sincronización selectiva administrativa (EXCLUSIVAMENTE EN MEMORIA)
  const handleSyncAdmin = useCallback(
    async (
      overrideAdminKey?: string,
      options?: {
        showFeedback?: boolean;
        modules?: AdminSyncModule[];
        waitForInFlight?: boolean;
      }
    ) => {
      const currentToken = tokenRef.current;
      const activeKey = overrideAdminKey || adminAuthRef.current?.adminKey;
      if (!currentToken || !activeKey) return;

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setIsOnline(false);
        setSheetsConnected(false);
        setAdminSyncStatus('offline');
        setAdminSyncError('Sin conexión a Internet.');
        if (options?.showFeedback) {
          addToast('warning', 'Sin conexión', 'No hay conexión a Internet para sincronizar.');
        }
        return;
      }

      const requestedMods = options?.modules ?? ADMIN_SYNC_MODULES;
      if (requestedMods.length === 0) return;

      adminSyncCountRef.current += 1;
      setSyncingAdminModules((prev) => Array.from(new Set([...prev, ...requestedMods])));
      setAdminSyncStatus('syncing');
      try {
        const result = await syncAdminData(
          currentToken,
          activeKey,
          requestedMods,
          { waitForInFlight: options?.waitForInFlight }
        );

        // Si se bloqueó o salió de Administración durante la petición, descartar sin efecto
        if (result.stale || adminAuthRef.current?.adminKey !== activeKey) {
          return;
        }

        if (result.authInvalid) {
          lockAdminSession({
            notifyReason:
              result.error ||
              'La autorización administrativa venció o no es válida. Ingrese su contraseña nuevamente.',
            showToast: true,
            wipeMemory: true,
          });
          return;
        }

        if (result.success) {
          setSheetsConnected(true);
          setAdminSyncError(null);
          setAdminSyncStatus('synced');
          setAdminData(result.data);
          if (result.updatedModules.length > 0) {
            invalidateAdminReportsCacheForModules(result.updatedModules);
            if (
              activeAdminSectionRef.current === 'reportes_administrativos' ||
              activeAdminSectionRef.current === 'ventas_utilidades'
            ) {
              void refreshAffectedAdminReports(result.updatedModules, currentToken, activeKey);
            }
          }
          if (options?.showFeedback) {
            const count = result.updatedModules.length;
            addToast(
              'success',
              'Sincronización completada',
              count > 0
                ? `${count} módulo(s) administrativo(s) actualizado(s).`
                : 'Los módulos administrativos ya están al día.'
            );
          }
        } else {
          if (result.offline) {
            setIsOnline(false);
            setSheetsConnected(false);
            setAdminSyncStatus('offline');
          } else {
            setSheetsConnected(false);
            setAdminSyncStatus('error');
          }
          setAdminSyncError(
            result.error || 'No se pudieron sincronizar los módulos administrativos.'
          );
          if (options?.showFeedback) {
            addToast(
              'error',
              'Error de sincronización',
              result.error || 'No se pudieron sincronizar los módulos administrativos.'
            );
          }
        }
      } finally {
        adminSyncCountRef.current = Math.max(0, adminSyncCountRef.current - 1);
        setSyncingAdminModules((prev) =>
          prev.filter((m) => !requestedMods.includes(m))
        );
        if (adminSyncCountRef.current === 0) {
          setAdminSyncStatus((prev) => (prev === 'syncing' ? 'idle' : prev));
        }
      }
    },
    [addToast, lockAdminSession]
  );

  const handleSyncAdminModules = useCallback(
    async (modules: AdminSyncModule[]) => {
      await handleSyncAdmin(undefined, { modules, waitForInFlight: true });
      const currentToken = tokenRef.current;
      const activeKey = adminAuthRef.current?.adminKey;
      if (currentToken && activeKey && modules.length > 0) {
        invalidateAdminReportsCacheForModules(modules);
        if (
          activeAdminSectionRef.current === 'reportes_administrativos' ||
          activeAdminSectionRef.current === 'ventas_utilidades'
        ) {
          void refreshAffectedAdminReports(modules, currentToken, activeKey);
        }
      }
    },
    [handleSyncAdmin]
  );

  const handlePlanillaDeletedLocally = useCallback((planillaId: string) => {
    const nextData = removePlanillaFromAdminMemory(planillaId);
    setAdminData(nextData);
  }, []);

  const handleAdminAuthInvalid = useCallback(
    (error?: string) => {
      lockAdminSession({
        notifyReason:
          error ||
          'La autorización administrativa venció o no es válida. Ingrese su contraseña nuevamente.',
        showToast: true,
        wipeMemory: true,
      });
    },
    [lockAdminSession]
  );

  // Cargar cierres e historial centralizados desde Google Sheets mediante acciones independientes
  const handleLoadCierresAndHistorial = useCallback(
    async (overrideAdminKey?: string) => {
      const currentToken = tokenRef.current;
      const activeKey = overrideAdminKey || adminAuthRef.current?.adminKey;
      if (!currentToken || !activeKey) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      setCierresLoading(true);
      try {
        const [cierresRes, historialRes] = await Promise.all([
          adminCierresListar(currentToken, activeKey),
          adminCierresHistorial(currentToken, activeKey),
        ]);

        if (adminAuthRef.current?.adminKey !== activeKey) {
          return;
        }

        if (
          (!cierresRes.success && isAdminAuthError(cierresRes.error)) ||
          (!historialRes.success && isAdminAuthError(historialRes.error))
        ) {
          handleAdminAuthInvalid(cierresRes.error || historialRes.error);
          return;
        }

        if (cierresRes.success) {
          setCierresMensuales(normalizeCierresResponse(cierresRes.data));
        }
        if (historialRes.success) {
          setPostClosingHistory(normalizeHistorialCierresResponse(historialRes.data));
        }
        if (cierresRes.success || historialRes.success) {
          cierresLastSyncedAtRef.current = Date.now();
        }
      } finally {
        setCierresLoading(false);
      }
    },
    [handleAdminAuthInvalid]
  );

  // Sincronización selectiva automática al abrir o cambiar de sección administrativa (SWR)
  const handleActiveAdminSectionChange = useCallback(
    (sectionId: AdminSectionId | null) => {
      activeAdminSectionRef.current = sectionId;
      const activeKey = adminAuthRef.current?.adminKey;
      if (!activeKey || !sectionId) return;

      if (sectionId === 'cierre_mensual' || sectionId === 'historial_post_cierre') {
        const ageMs = Date.now() - cierresLastSyncedAtRef.current;
        if (cierresLastSyncedAtRef.current === 0 || ageMs >= 45_000) {
          void handleLoadCierresAndHistorial(activeKey);
        }
        if (sectionId === 'historial_post_cierre') {
          const lookupToSync = getAdminModulesNeedingSync([
            'acreedores',
            'deudas',
            'pagos_deudas',
            'trabajadores',
          ]);
          if (lookupToSync.length > 0) {
            void handleSyncAdmin(activeKey, { modules: lookupToSync, showFeedback: false });
          }
        }
        return;
      }

      const needed = getModulesForAdminSection(sectionId);
      if (needed.length === 0) return;

      const toSync = getAdminModulesNeedingSync(needed);
      if (toSync.length > 0) {
        void handleSyncAdmin(activeKey, { modules: toSync });
      }
    },
    [getModulesForAdminSection, handleLoadCierresAndHistorial, handleSyncAdmin]
  );

  // Registrar interceptor global de MES_CERRADO (reenvía operación original con passwordCierre)
  useEffect(() => {
    return registerClosedMonthInterceptor(
      (ctx, retryWithPassword) =>
        new Promise<boolean>((resolve) => {
          const parsed = extractPeriodFromClosedMonthError(ctx.error);
          setClosedMonthChallenge({
            action: ctx.action,
            error: ctx.error,
            anio: parsed?.anio,
            mes: parsed?.mes,
            submitting: false,
            modalError: null,
            retryWithPassword,
            resolve,
          });
        }),
      () => {
        if (adminAuthRef.current?.adminKey) {
          void handleLoadCierresAndHistorial(adminAuthRef.current.adminKey);
        }
      }
    );
  }, [handleLoadCierresAndHistorial]);

  const handleConfirmClosedMonthChallenge = async (passwordCierre: string) => {
    if (!closedMonthChallenge || closedMonthChallenge.submitting) return;
    setClosedMonthChallenge((prev) =>
      prev ? { ...prev, submitting: true, modalError: null } : null
    );
    try {
      const outcome = await closedMonthChallenge.retryWithPassword(passwordCierre);
      if (outcome.ok) {
        const resolver = closedMonthChallenge.resolve;
        setClosedMonthChallenge(null);
        resolver(true);
      } else {
        setClosedMonthChallenge((prev) =>
          prev
            ? {
                ...prev,
                submitting: false,
                modalError: translateAdminError(
                  outcome.error,
                  'Contraseña de administrador incorrecta.'
                ),
              }
            : null
        );
      }
    } catch (err: unknown) {
      setClosedMonthChallenge((prev) =>
        prev
          ? {
              ...prev,
              submitting: false,
              modalError: translateAdminError(
                err instanceof Error ? err.message : null,
                'No se pudo completar la autorización.'
              ),
            }
          : null
      );
    }
  };

  const handleCancelClosedMonthChallenge = () => {
    if (!closedMonthChallenge || closedMonthChallenge.submitting) return;
    const resolver = closedMonthChallenge.resolve;
    setClosedMonthChallenge(null);
    resolver(false);
  };

  // Desbloqueo administrativo: expiresIn: null significa sin vencimiento independiente mientras la sesión principal sea válida
  const handleUnlockAdmin = useCallback(
    async (password: string): Promise<{ success: boolean; error?: string }> => {
      const currentToken = tokenRef.current;
      if (!currentToken) {
        return { success: false, error: 'Sesión no disponible.' };
      }

      const res = await adminUnlock(currentToken, password);
      if (!res.success || !res.data?.adminKey) {
        return {
          success: false,
          error: res.error || 'Contraseña de administrador incorrecta.',
        };
      }

      const rawExpiresIn = res.data.expiresIn;
      const expiresIn =
        rawExpiresIn === null || rawExpiresIn === undefined
          ? null
          : Number.isFinite(Number(rawExpiresIn)) && Number(rawExpiresIn) > 0
            ? Number(rawExpiresIn)
            : null;
      const now = Date.now();
      const expiresAt = expiresIn !== null ? now + expiresIn * 1000 : null;

      // Si el usuario inició sesión con rol 'user', obtener token admin en memoria para cambio de contraseñas
      let adminSessionToken: string | undefined;
      if (role !== 'admin') {
        const loginRes = await login(password);
        if (loginRes.success && loginRes.token && loginRes.role === 'admin') {
          adminSessionToken = loginRes.token;
        }
      }

      if (!tokenRef.current) {
        void adminLock(currentToken, res.data.adminKey);
        return { success: false, error: 'La sesión principal fue cerrada.' };
      }

      const nextAuth: AdminSessionAuth = {
        adminKey: res.data.adminKey,
        expiresIn,
        unlockedAt: now,
        expiresAt,
        adminSessionToken,
      };

      adminAuthRef.current = nextAuth;
      setAdminAuth(nextAuth);
      setAdminData(getAdminMemoryData());
      setLockNotice(null);

      // Carga selectiva al desbloquear: solo la sección inicial activa en escritorio
      // (en móvil inicia en menú y carga el módulo al ingresar)
      const isDesktopNow =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(min-width: 1024px)').matches;
      const initialSection: AdminSectionId | null = isDesktopNow ? 'cuentas_por_pagar' : null;
      activeAdminSectionRef.current = initialSection;
      if (initialSection) {
        const needed = getModulesForAdminSection(initialSection);
        const toSync = getAdminModulesNeedingSync(needed);
        if (toSync.length > 0) {
          void handleSyncAdmin(nextAuth.adminKey, { modules: toSync });
        }
      }

      // Cargar cierres y ajustes una sola vez en segundo plano si aún no fueron sincronizados
      // para mostrar de inmediato el indicador de ajustes pendientes sin consultas repetitivas
      if (cierresLastSyncedAtRef.current === 0) {
        void handleLoadCierresAndHistorial(nextAuth.adminKey);
      }

      return { success: true };
    },
    [role, getModulesForAdminSection, handleSyncAdmin, handleLoadCierresAndHistorial]
  );

  // Cerrar o reabrir mes directamente en Google Sheets (admin.cierres.estado + passwordCierre)
  const handleSetMonthEstado = useCallback(
    async (params: {
      anio: number;
      mes: number;
      estado: CierreEstado;
      passwordCierre: string;
    }): Promise<{ success: boolean; error?: string }> => {
      const currentToken = tokenRef.current;
      const activeKey = adminAuthRef.current?.adminKey;
      if (!currentToken || !activeKey) {
        return { success: false, error: 'La sesión administrativa no está activa.' };
      }

      const res = await adminCierresEstado(currentToken, activeKey, params.passwordCierre, {
        Anio: params.anio,
        Mes: params.mes,
        Estado: params.estado,
      });

      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          const checkRes = await adminCierresListar(currentToken, activeKey);
          if (checkRes.success) {
            const list = normalizeCierresResponse(checkRes.data);
            setCierresMensuales(list);
            const persisted = list.some(
              (c) =>
                c.Anio === params.anio &&
                c.Mes === params.mes &&
                c.Estado === params.estado
            );
            if (persisted) {
              addToast(
                'success',
                params.estado === 'CERRADO' ? 'Mes cerrado' : 'Mes reabierto',
                `${params.mes.toString().padStart(2, '0')}/${params.anio} confirmado correctamente.`
              );
              await handleLoadCierresAndHistorial(activeKey);
              return { success: true };
            }
          }
          return {
            success: false,
            error:
              'Tiempo de espera agotado. Verifique el estado del período antes de reintentar para evitar duplicados.',
          };
        }
        if (isAdminAuthError(res.error)) {
          handleAdminAuthInvalid(res.error);
        }
        return {
          success: false,
          error: translateAdminError(res.error, 'No se pudo actualizar el estado del mes.'),
        };
      }

      addToast(
        'success',
        params.estado === 'CERRADO' ? 'Mes cerrado' : 'Mes reabierto',
        `${params.mes.toString().padStart(2, '0')}/${params.anio} actualizado correctamente.`
      );
      await handleLoadCierresAndHistorial(activeKey);
      return { success: true };
    },
    [addToast, handleAdminAuthInvalid, handleLoadCierresAndHistorial]
  );

  // Marcar registro del historial como contabilizado (admin.cierres.contabilizar)
  const handleMarkPostClosingAccounted = useCallback(
    async (id: string) => {
      const currentToken = tokenRef.current;
      const activeKey = adminAuthRef.current?.adminKey;
      if (!currentToken || !activeKey) return;

      const res = await adminCierresContabilizar(currentToken, activeKey, { ID: id });
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          const histRes = await adminCierresHistorial(currentToken, activeKey);
          if (histRes.success) {
            const list = normalizeHistorialCierresResponse(histRes.data);
            setPostClosingHistory(list);
            const item = list.find((h) => h.ID === id);
            if (item?.Contabilizado) {
              addToast(
                'success',
                'Modificación contabilizada',
                'Registro confirmado correctamente.'
              );
              return;
            }
          }
          addToast(
            'error',
            'Pendiente de confirmación',
            'No se recibió confirmación a tiempo. Actualice el historial para verificar si ya fue contabilizado.'
          );
          return;
        }
        if (isAdminAuthError(res.error)) {
          handleAdminAuthInvalid(res.error);
          return;
        }
        addToast(
          'error',
          'Error al contabilizar',
          translateAdminError(res.error, 'No se pudo marcar la modificación como contabilizada.')
        );
        return;
      }

      const nowIso = new Date().toISOString();
      setPostClosingHistory((prev) =>
        prev.map((item) =>
          item.ID === id ? { ...item, Contabilizado: true, ActualizadoEn: nowIso } : item
        )
      );
      addToast('success', 'Ajuste contabilizado', 'Registro confirmado correctamente.');
      await handleLoadCierresAndHistorial(activeKey);
    },
    [addToast, handleAdminAuthInvalid, handleLoadCierresAndHistorial]
  );

  // Reiniciar caché local general (IndexedDB) y volver a sincronizar
  const handleResetGeneralCache = useCallback(async () => {
    await resetGeneralCache();
    setGeneralSyncState(EMPTY_GENERAL_SYNC_STATE);
    setGeneralData(createEmptyGeneralMemoryData());
    await handleSyncGeneral({ showFeedback: true, fetchOptions: true });
  }, [handleSyncGeneral]);

  // Cargar estado inicial desde IndexedDB y sincronizar inmediatamente al abrir sesión
  useEffect(() => {
    if (!token) {
      clearGeneralMemory();
      setGeneralSyncState(EMPTY_GENERAL_SYNC_STATE);
      setGeneralData(createEmptyGeneralMemoryData());
      setGeneralInitialLoading(false);
      return;
    }

    let cancelled = false;
    setGeneralInitialLoading(true);

    hydrateGeneralMemoryFromIDB()
      .then((hydrated) => {
        if (cancelled) return;
        setGeneralSyncState(hydrated.state);
        setGeneralData(hydrated.data);
        if (hydrated.data.records.length > 0) {
          setGeneralInitialLoading(false);
        }
        return handleSyncGeneral({ fetchOptions: true });
      })
      .finally(() => {
        if (!cancelled) {
          setGeneralInitialLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, handleSyncGeneral]);

  // Sincronización automática al recuperar foco o visibilidad (selectiva por pantalla y >= 15s)
  useEffect(() => {
    if (!token) return;

    const triggerFocusSync = () => {
      if (document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      const now = Date.now();
      if (now - lastFocusSyncRef.current < FOCUS_SYNC_COOLDOWN_MS) return;
      lastFocusSyncRef.current = now;

      if (activeTabRef.current !== 'admin') {
        if (generalSyncCountRef.current === 0 && !isGeneralCacheFresh()) {
          void handleSyncGeneral();
        }
        return;
      }

      if (adminAuthRef.current?.adminKey && adminSyncCountRef.current === 0) {
        const activeSec = activeAdminSectionRef.current;
        if (activeSec === 'cierre_mensual' || activeSec === 'historial_post_cierre') {
          void handleLoadCierresAndHistorial(adminAuthRef.current.adminKey);
        } else if (activeSec) {
          const mods = getModulesForAdminSection(activeSec);
          if (mods.length > 0) {
            void handleSyncAdmin(adminAuthRef.current.adminKey, { modules: mods });
          }
        }
      }
    };

    window.addEventListener('focus', triggerFocusSync);
    document.addEventListener('visibilitychange', triggerFocusSync);

    return () => {
      window.removeEventListener('focus', triggerFocusSync);
      document.removeEventListener('visibilitychange', triggerFocusSync);
    };
  }, [token, handleSyncGeneral, handleSyncAdmin, handleLoadCierresAndHistorial, getModulesForAdminSection]);

  // Revocar autorización administrativa en el servidor al recargar o cerrar pestaña
  useEffect(() => {
    const handleUnload = () => {
      const currentToken = tokenRef.current;
      const currentAdmin = adminAuthRef.current;
      if (currentToken && currentAdmin?.adminKey) {
        adminAuthRef.current = null;
        adminLockOnUnload(currentToken, currentAdmin.adminKey);
      }
      clearAdminMemory();
    };

    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, []);

  // Cambio de pestaña general: reutiliza caché sin re-descargar innecesariamente;
  // si los datos generales superaron la ventana de frescura, actualiza en segundo plano sin bloquear.
  const handleSelectTab = useCallback(
    (nextTab: ActiveTab) => {
      if (nextTab === 'admin') {
        if (activeTabRef.current === 'admin') {
          setAdminHomeSignal((s) => s + 1);
        }
        setLockNotice(null);
      } else if (nextTab === 'reportes' && tokenRef.current) {
        if (!isGeneralCacheFresh() && generalSyncCountRef.current === 0) {
          void handleSyncGeneral();
        }
      }
      setActiveTab(nextTab);
    },
    [handleSyncGeneral]
  );

  // Auth Handlers (conservan el comportamiento original de sesión general)
  const handleLoginSuccess = (newToken: string, newRole: UserRole) => {
    lockAdminSession({ wipeMemory: true });
    setToken(newToken);
    setRole(newRole);
    addToast(
      'success',
      'Sesión iniciada',
      `Bienvenido a Tienda Ibnias (${newRole === 'admin' ? 'Administrador' : 'Usuario'})`
    );
  };

  const handleLogout = () => {
    lockAdminSession({ wipeMemory: true });
    clearGeneralMemory();
    setToken(null);
    setRole(null);
    setActiveTab('registrar');
    addToast('warning', 'Sesión cerrada');
  };

  const handleSessionExpired = () => {
    lockAdminSession({ wipeMemory: true });
    clearGeneralMemory();
    setToken(null);
    setRole(null);
    addToast('error', 'Sesión expirada', 'Por favor ingrese su contraseña nuevamente.');
  };

  // If not logged in, show Login Screen
  if (!token || !role) {
    return (
      <>
        <LoginView onSuccess={handleLoginSuccess} />
        <ToastContainer toasts={toasts} onDismiss={removeToast} />
        <OfflineIndicator />
        <PWAUpdateBanner
          show={showBanner}
          updating={updating}
          blockedReason={blockedReason}
          hasBottomNav={false}
          onUpdate={updateNow}
          onDismiss={dismissUpdate}
        />
        <PWAInstallPrompt suppressed={showBanner} hasBottomNav={false} />
      </>
    );
  }

  const isAdminUnlockedView = activeTab === 'admin' && Boolean(adminAuth);
  const [curYearStr, curMonthStr] = getLocalTodayCalendarISO().split('-');
  const currentCalYear = Number(curYearStr);
  const currentCalMonth = Number(curMonthStr);
  const isCurrentMonthClosed = cierresMensuales.some(
    (c) => c.Anio === currentCalYear && c.Mes === currentCalMonth && c.Estado === 'CERRADO'
  );

  return (
    <BackNavigationProvider enabled={Boolean(token && role)}>
      <AppRootBackGuards
        activeTab={activeTab}
        onBackFromAdmin={() => {
          lockAdminSession({ wipeMemory: true });
          setActiveTab('registrar');
        }}
        onBackFromReportes={() => {
          setActiveTab('registrar');
        }}
      />
      <div
        className={`w-full overflow-x-hidden bg-slate-100 text-slate-900 selection:bg-wine-700 selection:text-white ${
          isAdminUnlockedView ? 'h-[100dvh] overflow-hidden flex flex-col' : 'min-h-screen'
        }`}
      >
        {/* Desktop Fixed Left Sidebar + Mobile Compact Header + Mobile Fixed Bottom Bar */}
        <Navbar
          currentTab={activeTab}
          onSelectTab={handleSelectTab}
          role={role}
          adminUnlocked={Boolean(adminAuth)}
          onLogout={handleLogout}
        />

        {/* Main Content Area (shifted right on desktop for fixed 64w sidebar, zero offset when printing) */}
        <div
          className={`md:pl-64 print:pl-0 flex flex-col min-w-0 ${
            isAdminUnlockedView
              ? 'flex-1 min-h-0 overflow-hidden pb-[calc(58px+env(safe-area-inset-bottom,0px))] md:pb-0'
              : 'min-h-screen'
          }`}
        >
          <main
            className={`flex-1 w-full min-w-0 ${
              isAdminUnlockedView
                ? 'min-h-0 flex flex-col overflow-hidden pb-0'
                : activeTab === 'admin'
                ? 'pb-20 md:pb-0'
                : 'pb-24 md:pb-8'
            }`}
          >
          {activeTab === 'registrar' && (
            <div className="w-full max-w-4xl mx-auto py-2">
              <RegisterForms
                token={token}
                options={generalData.options}
                onSuccessToast={(msg) => addToast('success', 'Registro Exitoso', msg)}
                onErrorToast={(msg) => addToast('error', 'Error al Guardar', msg)}
                onSessionExpired={handleSessionExpired}
                onDataChanged={(mod) => void handleSyncGeneralModule(mod)}
              />
            </div>
          )}

          {activeTab === 'reportes' && (
            <div className="w-full max-w-5xl mx-auto">
              <ReportsView
                token={token}
                role={role}
                records={generalData.records}
                moduleOptions={generalData.options}
                initialLoading={generalInitialLoading}
                refreshing={generalSyncing}
                isOnline={isOnline}
                onRefresh={() => handleSyncGeneral({ showFeedback: true, fetchOptions: true })}
                onSyncModule={(mod) => handleSyncGeneralModule(mod, { force: true })}
                onReconcileEditedRecord={handleReconcileEditedRecord}
                onReconcileDeletedRecord={handleReconcileDeletedRecord}
                onSuccessToast={(msg) => addToast('success', 'Operación Completada', msg)}
                onErrorToast={(msg) => addToast('error', 'Error en Registros', msg)}
                onSessionExpired={handleSessionExpired}
              />
            </div>
          )}

          {activeTab === 'admin' && (
            <AdminView
              token={token}
              role={role}
              adminAuth={adminAuth}
              adminData={adminData}
              adminSyncing={adminSyncing}
              syncingAdminModules={syncingAdminModules}
              adminSyncStatus={adminSyncStatus}
              adminSyncError={adminSyncError}
              generalSyncState={generalSyncState}
              generalSyncing={generalSyncing}
              generalSyncStatus={generalSyncStatus}
              generalSyncError={generalSyncError}
              isOnline={isOnline}
              sheetsConnected={sheetsConnected}
              lockNotice={lockNotice}
              adminHomeSignal={adminHomeSignal}
              cierresMensuales={cierresMensuales}
              postClosingHistory={postClosingHistory}
              cierresLoading={cierresLoading}
              onRefreshCierres={() => handleLoadCierresAndHistorial()}
              onActiveSectionChange={handleActiveAdminSectionChange}
              onSetMonthEstado={handleSetMonthEstado}
              onMarkPostClosingAccounted={handleMarkPostClosingAccounted}
              onUnlockAdmin={handleUnlockAdmin}
              onLockAdmin={() =>
                lockAdminSession({
                  notifyReason: 'Administración bloqueada manualmente.',
                  showToast: true,
                  wipeMemory: true,
                })
              }
              onSyncAdmin={async (sectionMods?: AdminSyncModule[]) => {
                const activeSec = activeAdminSectionRef.current;
                if (!sectionMods && (activeSec === 'cierre_mensual' || activeSec === 'historial_post_cierre')) {
                  await handleLoadCierresAndHistorial();
                  return;
                }
                const targetMods = sectionMods ?? (activeSec ? getModulesForAdminSection(activeSec) : ADMIN_SYNC_MODULES);
                if (targetMods.length > 0) {
                  await handleSyncAdmin(undefined, { modules: targetMods, showFeedback: true });
                } else {
                  await handleSyncAdmin(undefined, { modules: ADMIN_SYNC_MODULES, showFeedback: true });
                }
              }}
              onSyncAllAdmin={async () => {
                await Promise.all([
                  handleSyncAdmin(undefined, { modules: ADMIN_SYNC_MODULES, showFeedback: true }),
                  handleLoadCierresAndHistorial(),
                ]);
              }}
              onSyncAdminModules={handleSyncAdminModules}
              onPlanillaDeletedLocally={handlePlanillaDeletedLocally}
              onAdminAuthInvalid={handleAdminAuthInvalid}
              onSyncGeneral={async () => {
                await handleSyncGeneral({ showFeedback: true });
              }}
              onResetGeneralCache={handleResetGeneralCache}
              onSuccessToast={(msg) => addToast('success', 'Administración', msg)}
              onErrorToast={(msg) => addToast('error', 'Error de Administración', msg)}
              onSessionExpired={handleSessionExpired}
            />
          )}
        </main>
      </div>

      {/* Modal global de autorización excepcional para períodos cerrados */}
      <ClosedMonthAuthModal
        open={Boolean(closedMonthChallenge)}
        anio={closedMonthChallenge?.anio}
        mes={closedMonthChallenge?.mes}
        isCurrentMonthClosed={isCurrentMonthClosed}
        submitting={Boolean(closedMonthChallenge?.submitting)}
        error={closedMonthChallenge?.modalError ?? null}
        onConfirm={handleConfirmClosedMonthChallenge}
        onCancel={handleCancelClosedMonthChallenge}
      />

      {/* Global Notifications & Offline status (excluded from printed documents) */}
      <div className="no-print">
        <ToastContainer toasts={toasts} onDismiss={removeToast} />
        <OfflineIndicator />
        <PWAUpdateBanner
          show={showBanner}
          updating={updating}
          blockedReason={blockedReason}
          hasBottomNav={true}
          onUpdate={updateNow}
          onDismiss={dismissUpdate}
        />
        <PWAInstallPrompt suppressed={showBanner} hasBottomNav={true} />
      </div>
      </div>
    </BackNavigationProvider>
  );
}
