import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  KeyRound,
  Lock,
  Loader2,
  AlertCircle,
  Database,
  Eye,
  EyeOff,
  Shield,
  UserRoundCheck,
  Landmark,
  Users,
  TrendingUp,
  FileBarChart2,
  ChevronRight,
  ChevronLeft,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
  FileSpreadsheet,
  CheckCircle2,
  Clock,
  SlidersHorizontal,
  CalendarClock,
  History,
  X,
} from 'lucide-react';
import {
  AdminMemoryData,
  AdminSectionId,
  AdminSessionAuth,
  AdminSyncModule,
  CierreEstado,
  CierreMensual,
  GeneralSyncState,
  HistorialPostCierreItem,
  UserRole,
} from '../types';
import {
  ADMIN_SYNC_MODULES,
  changePassword,
  GENERAL_SYNC_MODULES,
} from '../api';
import { SyncStatus } from '../sync/syncService';
import { GENERAL_MODULE_TO_SHEET } from '../sync/generalCache';
import { CuentasPorPagarModule } from './admin/CuentasPorPagarModule';
import { SueldosModule } from './admin/SueldosModule';
import { VentasUtilidadesModule } from './admin/VentasUtilidadesModule';
import { ReportesAdminModule } from './admin/ReportesAdminModule';
import {
  CierreMensualModule,
  HistorialPostCierreModule,
} from './admin/CierreMensualModule';
import { PrintableDocument, PrintDocumentModal } from './admin/PrintDocumentModal';
import { ConfirmDialog } from './admin/ConfirmDialog';
import {
  AdminMobileHeaderOverride,
  AdminScreenHeaderSlotProvider,
  AdminStickyScreenHeader,
  scrollAdminToTop,
} from './admin/MobileSubScreenHeader';
import {
  BACK_PRIORITY,
  useRegisterBackModal,
  useRegisterBackScreen,
} from '../hooks/useBackNavigation';
import { OFFICIAL_LOGO_URL } from '../utils/brandAssets';
import { useAntiAutofillPassword } from '../hooks/useAntiAutofillPassword';
import { countPendingAuditAdjustments } from '../utils/historialPostCierreHelpers';

interface AdminViewProps {
  token: string;
  role: UserRole | null;
  adminAuth: AdminSessionAuth | null;
  adminData: AdminMemoryData;
  adminSyncing: boolean;
  syncingAdminModules: AdminSyncModule[];
  adminSyncStatus: SyncStatus;
  adminSyncError: string | null;
  generalSyncState: GeneralSyncState;
  generalSyncing: boolean;
  generalSyncStatus: SyncStatus;
  generalSyncError: string | null;
  isOnline: boolean;
  sheetsConnected: boolean;
  lockNotice: string | null;
  adminHomeSignal?: number;
  cierresMensuales: CierreMensual[];
  postClosingHistory: HistorialPostCierreItem[];
  cierresLoading: boolean;
  onRefreshCierres: () => Promise<void>;
  onActiveSectionChange?: (sectionId: AdminSectionId | null) => void;
  onSetMonthEstado: (params: {
    anio: number;
    mes: number;
    estado: CierreEstado;
    passwordCierre: string;
  }) => Promise<{ success: boolean; error?: string }>;
  onMarkPostClosingAccounted: (id: string) => Promise<void>;
  onUnlockAdmin: (password: string) => Promise<{ success: boolean; error?: string }>;
  onLockAdmin: () => void;
  onSyncAdmin: (modules?: AdminSyncModule[]) => Promise<void>;
  onSyncAllAdmin?: () => Promise<void>;
  onSyncAdminModules: (modules: AdminSyncModule[]) => Promise<void>;
  onPlanillaDeletedLocally: (planillaId: string) => void;
  onAdminAuthInvalid: (error?: string) => void;
  onSyncGeneral: () => Promise<void>;
  onResetGeneralCache: () => Promise<void>;
  onSuccessToast: (msg: string) => void;
  onErrorToast: (msg: string) => void;
  onSessionExpired: () => void;
}

interface AdminMenuItem {
  id: AdminSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  iconBadgeClass: string;
  group: 'gestion' | 'control' | 'configuracion';
}

export const ADMIN_MENU_ITEMS: AdminMenuItem[] = [
  {
    id: 'cuentas_por_pagar',
    label: 'Cuentas por pagar',
    icon: Landmark,
    iconBadgeClass: 'liquid-glass-icon',
    group: 'gestion',
  },
  {
    id: 'sueldos',
    label: 'Sueldos',
    icon: Users,
    iconBadgeClass: 'liquid-glass-icon',
    group: 'gestion',
  },
  {
    id: 'ventas_utilidades',
    label: 'Ventas y utilidades',
    icon: TrendingUp,
    iconBadgeClass: 'liquid-glass-icon',
    group: 'gestion',
  },
  {
    id: 'reportes_administrativos',
    label: 'Reportes',
    icon: FileBarChart2,
    iconBadgeClass: 'liquid-glass-icon',
    group: 'gestion',
  },
  {
    id: 'cierre_mensual',
    label: 'Cierre mensual',
    icon: CalendarClock,
    iconBadgeClass: 'liquid-glass-icon',
    group: 'control',
  },
  {
    id: 'historial_post_cierre',
    label: 'Ajustes al cierre',
    icon: History,
    iconBadgeClass: 'liquid-glass-icon',
    group: 'control',
  },
  {
    id: 'passwords',
    label: 'Contraseñas',
    icon: KeyRound,
    iconBadgeClass: 'liquid-glass-icon',
    group: 'configuracion',
  },
  {
    id: 'base_datos_sync',
    label: 'Base de datos',
    icon: Database,
    iconBadgeClass: 'liquid-glass-icon',
    group: 'configuracion',
  },
];

const GESTION_ITEMS = ADMIN_MENU_ITEMS.filter((i) => i.group === 'gestion');
const CONTROL_ITEMS = ADMIN_MENU_ITEMS.filter((i) => i.group === 'control');
const CONFIG_ITEMS = ADMIN_MENU_ITEMS.filter((i) => i.group === 'configuracion');

const ADMIN_MODULE_LABELS: Record<(typeof ADMIN_SYNC_MODULES)[number], string> = {
  acreedores: 'Clientes',
  deudas: 'Deudas',
  planes_pago: 'Planes de pago',
  pagos_deudas: 'Pagos de deudas',
  trabajadores: 'Trabajadores',
  planillas: 'Planillas',
  planillas_detalle: 'Detalle de planillas',
  ventas_mensuales: 'Ventas mensuales',
};

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Sin sincronizar';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('es-BO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getLatestIso(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta)) return b;
  if (Number.isNaN(tb)) return a;
  return ta >= tb ? a : b;
}

export const AdminView: React.FC<AdminViewProps> = ({
  token,
  role,
  adminAuth,
  adminData,
  adminSyncing,
  syncingAdminModules,
  adminSyncStatus,
  adminSyncError,
  generalSyncState,
  generalSyncing,
  generalSyncStatus,
  generalSyncError,
  isOnline,
  sheetsConnected,
  lockNotice,
  adminHomeSignal = 0,
  cierresMensuales,
  postClosingHistory,
  cierresLoading,
  onRefreshCierres,
  onActiveSectionChange,
  onSetMonthEstado,
  onMarkPostClosingAccounted,
  onUnlockAdmin,
  onLockAdmin,
  onSyncAdmin,
  onSyncAllAdmin,
  onSyncAdminModules,
  onPlanillaDeletedLocally,
  onAdminAuthInvalid,
  onSyncGeneral,
  onResetGeneralCache,
  onSuccessToast,
  onErrorToast,
  onSessionExpired,
}) => {
  // Mandatory unlock form state (always cleared / never autofilled)
  const [adminPass, setAdminPass] = useState('');
  const [showUnlockPass, setShowUnlockPass] = useState(false);
  const [unlockLoading, setUnlockLoading] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // Desktop active section & Mobile active section (null = grouped iOS Settings list)
  const [desktopSection, setDesktopSection] = useState<AdminSectionId>('cuentas_por_pagar');
  const [mobileSection, setMobileSection] = useState<AdminSectionId | null>(null);
  const [moduleResetSignal, setModuleResetSignal] = useState<number>(0);
  const [mobileHeaderOverride, setMobileHeaderOverride] =
    useState<AdminMobileHeaderOverride | null>(null);

  // Print / PDF modal document
  const [printDoc, setPrintDoc] = useState<PrintableDocument | null>(null);

  // Ajustes posteriores al cierre pendientes de contabilizar (excluye cierres y reaperturas normales)
  const pendingAjustesCount = useMemo(
    () => countPendingAuditAdjustments(postClosingHistory),
    [postClosingHistory]
  );

  // User Password Change Form
  const [userNewPass, setUserNewPass] = useState('');
  const [userConfirmPass, setUserConfirmPass] = useState('');
  const [showUserPass, setShowUserPass] = useState(false);
  const [userLoading, setUserLoading] = useState(false);

  // Admin Password Change Form
  const [adminNewPass, setAdminNewPass] = useState('');
  const [adminConfirmPass, setAdminConfirmPass] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [adminLoading, setAdminLoading] = useState(false);

  // Base de datos screen state
  const [clearingCache, setClearingCache] = useState(false);
  const [confirmClearCacheOpen, setConfirmClearCacheOpen] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [showTechScreen, setShowTechScreen] = useState(false);

  // Viewport detection (lg = 1024px) to avoid mounting duplicate desktop + mobile modules
  const [isDesktopLg, setIsDesktopLg] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
    return window.matchMedia('(min-width: 1024px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const syncViewport = () => setIsDesktopLg(mq.matches);
    syncViewport();
    mq.addEventListener('change', syncViewport);
    return () => mq.removeEventListener('change', syncViewport);
  }, []);

  // External fixed header portal slots (Level 2) for desktop and mobile
  const [desktopSlotEl, setDesktopSlotEl] = useState<HTMLDivElement | null>(null);
  const [desktopHeaderCount, setDesktopHeaderCount] = useState(0);
  const registerDesktopHeader = useCallback(() => {
    setDesktopHeaderCount((c) => c + 1);
    return () => setDesktopHeaderCount((c) => Math.max(0, c - 1));
  }, []);
  const desktopSlotContext = useMemo(
    () => ({
      slotElement: desktopSlotEl,
      registerMountedHeader: registerDesktopHeader,
    }),
    [desktopSlotEl, registerDesktopHeader]
  );

  const [mobileSlotEl, setMobileSlotEl] = useState<HTMLDivElement | null>(null);
  const [mobileHeaderCount, setMobileHeaderCount] = useState(0);
  const registerMobileHeader = useCallback(() => {
    setMobileHeaderCount((c) => c + 1);
    return () => setMobileHeaderCount((c) => Math.max(0, c - 1));
  }, []);

  const handleMobileHeaderChange = useCallback(
    (header: AdminMobileHeaderOverride | null) => {
      setMobileHeaderOverride(header);
    },
    []
  );

  const handleSelectSection = (id: AdminSectionId) => {
    setDesktopSection(id);
    if (!isDesktopLg) {
      setMobileSection(id);
    }
    setModuleResetSignal((n) => n + 1);
    setMobileHeaderOverride(null);
    setShowTechScreen(false);
    scrollAdminToTop();
  };

  const handleMobileBackToMenu = useCallback(() => {
    setMobileSection(null);
    setMobileHeaderOverride(null);
    setShowTechScreen(false);
    scrollAdminToTop();
  }, []);

  const mobileSlotContext = useMemo(
    () => ({
      slotElement: mobileSlotEl,
      registerMountedHeader: registerMobileHeader,
      fallbackOnBack: handleMobileBackToMenu,
    }),
    [mobileSlotEl, registerMobileHeader, handleMobileBackToMenu]
  );

  // Back navigation registrations
  useRegisterBackModal(confirmClearCacheOpen, () => setConfirmClearCacheOpen(false), !clearingCache);
  useRegisterBackScreen(Boolean(adminAuth) && showTechScreen, BACK_PRIORITY.DETAIL, () => {
    setShowTechScreen(false);
    scrollAdminToTop();
  });
  useRegisterBackScreen(
    Boolean(adminAuth) && !isDesktopLg && mobileSection !== null,
    BACK_PRIORITY.ADMIN_MOBILE_SECTION,
    handleMobileBackToMenu
  );

  // Password autofill hardening
  const activePasswordSection = isDesktopLg ? desktopSection : mobileSection;
  const unlockAutofill = useAntiAutofillPassword({
    value: adminPass,
    onResetEmpty: () => setAdminPass(''),
    activeKey: `unlock-${Boolean(adminAuth)}`,
    disabled: unlockLoading,
  });
  const userNewAutofill = useAntiAutofillPassword({
    value: userNewPass,
    onResetEmpty: () => setUserNewPass(''),
    activeKey: `u-new-${Boolean(adminAuth)}-${activePasswordSection === 'passwords'}`,
    disabled: userLoading,
  });
  const userConfirmAutofill = useAntiAutofillPassword({
    value: userConfirmPass,
    onResetEmpty: () => setUserConfirmPass(''),
    activeKey: `u-conf-${Boolean(adminAuth)}-${activePasswordSection === 'passwords'}`,
    disabled: userLoading,
  });
  const adminNewAutofill = useAntiAutofillPassword({
    value: adminNewPass,
    onResetEmpty: () => setAdminNewPass(''),
    activeKey: `a-new-${Boolean(adminAuth)}-${activePasswordSection === 'passwords'}`,
    disabled: adminLoading,
  });
  const adminConfirmAutofill = useAntiAutofillPassword({
    value: adminConfirmPass,
    onResetEmpty: () => setAdminConfirmPass(''),
    activeKey: `a-conf-${Boolean(adminAuth)}-${activePasswordSection === 'passwords'}`,
    disabled: adminLoading,
  });

  // Reset mobile detail view, print preview and sensitive password fields whenever locked
  useEffect(() => {
    setAdminPass('');
    setShowUnlockPass(false);
    setUnlockError(null);
    if (!adminAuth) {
      setMobileSection(null);
      setMobileHeaderOverride(null);
      setPrintDoc(null);
      setShowTechScreen(false);
      setConfirmClearCacheOpen(false);
      setUserNewPass('');
      setUserConfirmPass('');
      setShowUserPass(false);
      setAdminNewPass('');
      setAdminConfirmPass('');
      setShowAdminPass(false);
    }
  }, [adminAuth]);

  // Notify App of active visible section for selective background sync
  const activeVisibleSection: AdminSectionId | null = adminAuth
    ? isDesktopLg
      ? desktopSection
      : mobileSection
    : null;

  useEffect(() => {
    if (!adminAuth) {
      onActiveSectionChange?.(null);
      return;
    }
    onActiveSectionChange?.(activeVisibleSection);
  }, [adminAuth, activeVisibleSection, onActiveSectionChange]);

  // Al pulsar "Administración" estando ya dentro de Administración: volver al menú principal
  useEffect(() => {
    if (adminHomeSignal > 0) {
      setMobileSection(null);
      setMobileHeaderOverride(null);
      setShowTechScreen(false);
      setModuleResetSignal((n) => n + 1);
      scrollAdminToTop();
    }
  }, [adminHomeSignal]);

  // Unlock handler using real admin.unlock action
  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminPass.trim()) {
      setUnlockError('Ingrese la contraseña de administrador.');
      return;
    }

    setUnlockLoading(true);
    setUnlockError(null);
    try {
      const res = await onUnlockAdmin(adminPass.trim());
      if (res.success) {
        setAdminPass('');
        setShowUnlockPass(false);
      } else {
        setUnlockError(res.error || 'Contraseña de administrador incorrecta.');
      }
    } catch (err: unknown) {
      setUnlockError(err instanceof Error ? err.message : 'Error al verificar contraseña.');
    } finally {
      setUnlockLoading(false);
    }
  };

  // Token with admin role for original changePassword action
  const getPasswordActionToken = (): string | null => {
    if (adminAuth?.adminSessionToken) return adminAuth.adminSessionToken;
    if (role === 'admin') return token;
    return null;
  };

  const handleChangeUserPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (userNewPass.length < 3) {
      onErrorToast('La contraseña debe tener al menos 3 caracteres.');
      return;
    }
    if (userNewPass !== userConfirmPass) {
      onErrorToast('Las contraseñas no coinciden.');
      return;
    }

    const actionToken = getPasswordActionToken();
    if (!actionToken) {
      onErrorToast('No se encontró una sesión administrativa válida.');
      return;
    }

    setUserLoading(true);
    try {
      const res = await changePassword(actionToken, 'usuario', userNewPass.trim());
      if (res.success) {
        onSuccessToast('Contraseña de usuario actualizada.');
        setUserNewPass('');
        setUserConfirmPass('');
      } else if (res.error?.includes('Sesión') || res.error?.includes('token')) {
        if (actionToken === token) {
          onSessionExpired();
        } else {
          onLockAdmin();
          onErrorToast('La autorización administrativa venció. Ingrese nuevamente.');
        }
      } else {
        onErrorToast(res.error || 'Error al cambiar contraseña.');
      }
    } catch (err: unknown) {
      onErrorToast(err instanceof Error ? err.message : 'Error al cambiar contraseña.');
    } finally {
      setUserLoading(false);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adminNewPass.length < 3) {
      onErrorToast('La contraseña debe tener al menos 3 caracteres.');
      return;
    }
    if (adminNewPass !== adminConfirmPass) {
      onErrorToast('Las contraseñas no coinciden.');
      return;
    }

    const actionToken = getPasswordActionToken();
    if (!actionToken) {
      onErrorToast('No se encontró una sesión administrativa válida.');
      return;
    }

    setAdminLoading(true);
    try {
      const res = await changePassword(actionToken, 'admin', adminNewPass.trim());
      if (res.success) {
        onSuccessToast('Contraseña de administrador actualizada.');
        setAdminNewPass('');
        setAdminConfirmPass('');
      } else if (res.error?.includes('Sesión') || res.error?.includes('token')) {
        if (actionToken === token) {
          onSessionExpired();
        } else {
          onLockAdmin();
          onErrorToast('La autorización administrativa venció. Ingrese nuevamente.');
        }
      } else {
        onErrorToast(res.error || 'Error al cambiar contraseña de administrador.');
      }
    } catch (err: unknown) {
      onErrorToast(err instanceof Error ? err.message : 'Error de comunicación.');
    } finally {
      setAdminLoading(false);
    }
  };

  const handleConfirmClearCache = async () => {
    setClearingCache(true);
    try {
      await onResetGeneralCache();
      setConfirmClearCacheOpen(false);
    } finally {
      setClearingCache(false);
    }
  };

  const handleSyncAllNow = async () => {
    if (!isOnline) {
      onErrorToast('Sin conexión a Internet.');
      return;
    }
    setSyncingAll(true);
    try {
      await Promise.allSettled([
        onSyncAllAdmin ? onSyncAllAdmin() : onSyncAdmin(ADMIN_SYNC_MODULES),
        onSyncGeneral(),
      ]);
    } finally {
      setSyncingAll(false);
    }
  };

  const isAnySyncing = syncingAll || adminSyncing || generalSyncing;
  const hasSyncError =
    isOnline &&
    (adminSyncStatus === 'error' ||
      generalSyncStatus === 'error' ||
      Boolean(adminSyncError) ||
      Boolean(generalSyncError));
  const combinedError = adminSyncError || generalSyncError;
  const lastSuccessIso = getLatestIso(adminData.lastSyncedAt, generalSyncState.lastSyncedAt);

  const loadedSet = useMemo(
    () => new Set<AdminSyncModule>(adminData.loadedModules || []),
    [adminData.loadedModules]
  );
  const syncingModSet = useMemo(
    () => new Set<AdminSyncModule>(syncingAdminModules),
    [syncingAdminModules]
  );

  // Clean real summary metadata for grouped mobile list (selective / honest per module)
  const getSectionMeta = (id: AdminSectionId): string => {
    switch (id) {
      case 'cuentas_por_pagar': {
        const mods: AdminSyncModule[] = ['acreedores', 'deudas', 'planes_pago', 'pagos_deudas'];
        const loaded = mods.some((m) => loadedSet.has(m));
        if (!loaded) {
          return mods.some((m) => syncingModSet.has(m))
            ? 'Cargando...'
            : 'Clientes, préstamos y pagos';
        }
        return `${adminData.acreedores.length} clientes · ${adminData.deudas.length} deudas`;
      }
      case 'sueldos': {
        const mods: AdminSyncModule[] = ['trabajadores', 'planillas', 'planillas_detalle'];
        const loaded = mods.some((m) => loadedSet.has(m));
        if (!loaded) {
          return mods.some((m) => syncingModSet.has(m))
            ? 'Cargando...'
            : 'Trabajadores y planillas';
        }
        return `${adminData.trabajadores.length} trabajadores · ${adminData.planillas.length} planillas`;
      }
      case 'ventas_utilidades': {
        const loaded = loadedSet.has('ventas_mensuales');
        if (!loaded) {
          return syncingModSet.has('ventas_mensuales')
            ? 'Cargando...'
            : 'Historial y comparativa anual';
        }
        return `${adminData.ventas_mensuales.length} meses`;
      }
      case 'reportes_administrativos':
        return 'General, cuentas por pagar y sueldos';
      case 'cierre_mensual': {
        if (cierresLoading && cierresMensuales.length === 0) return 'Cargando...';
        const closedCount = cierresMensuales.filter((c) => c.Estado === 'CERRADO').length;
        return closedCount > 0 ? `${closedCount} mes(es) cerrado(s)` : 'Control por período';
      }
      case 'historial_post_cierre': {
        if (cierresLoading && postClosingHistory.length === 0) return 'Cargando...';
        return pendingAjustesCount > 0
          ? `${pendingAjustesCount} pendiente${pendingAjustesCount === 1 ? '' : 's'} de contabilizar`
          : 'Sin ajustes pendientes';
      }
      case 'passwords':
        return 'Usuario y administrador';
      case 'base_datos_sync':
        if (!isOnline) return 'Sin conexión';
        if (isAnySyncing) return 'Sincronizando...';
        if (hasSyncError) return 'Error de sincronización';
        return sheetsConnected && lastSuccessIso ? 'Actualizado' : 'Pendiente';
    }
  };

  // ============================================================================
  // 1. MANDATORY LOCK GATE (EVERY ENTRY TO ADMINISTRACIÓN)
  // ============================================================================
  if (!adminAuth) {
    return (
      <div className="min-h-[calc(100vh-8rem)] md:min-h-screen admin-glass-canvas flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-md glass-panel rounded-3xl p-6 sm:p-7">
          <div className="text-center">
            <div className="inline-flex items-center justify-center px-2 py-1 mb-3">
              <img
                src={OFFICIAL_LOGO_URL}
                alt="Tienda Ibnias"
                className="h-10 w-auto object-contain block"
                loading="eager"
                decoding="async"
              />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Administración
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Ingrese la contraseña de administrador para continuar.
            </p>
          </div>

          {lockNotice && !unlockError && (
            <div className="mt-4 flex items-start gap-2 p-3 rounded-xl bg-amber-50/90 border border-amber-200/90 text-xs text-amber-800">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <span>{lockNotice}</span>
            </div>
          )}

          {unlockError && (
            <div className="mt-4 flex items-start gap-2 p-3 rounded-xl bg-red-50/90 border border-red-200/90 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-500 mt-0.5" />
              <span>{unlockError}</span>
            </div>
          )}

          <form onSubmit={handleUnlockSubmit} className="mt-5 space-y-3.5" autoComplete="off">
            <div>
              <label
                htmlFor="admin-unlock-password"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Contraseña de administrador
              </label>
              <div className="relative">
                <input
                  ref={unlockAutofill.inputRef}
                  id="admin-unlock-password"
                  name="ibnias_admin_unlock_code"
                  type={showUnlockPass ? 'text' : 'password'}
                  value={adminPass}
                  onChange={(e) => {
                    unlockAutofill.markUserInteraction();
                    setAdminPass(e.target.value);
                  }}
                  placeholder="Ingrese su contraseña"
                  {...unlockAutofill.antiAutofillProps}
                  autoFocus
                  className="w-full h-11 rounded-xl border border-slate-300/90 bg-white px-3.5 pr-11 text-sm font-medium text-slate-900 focus:bg-white focus:border-[#D20201] focus:ring-2 focus:ring-[#D20201]/15 focus:outline-none transition"
                />
                <button
                  type="button"
                  onClick={() => setShowUnlockPass((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showUnlockPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {showUnlockPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              id="unlock-admin-btn"
              type="submit"
              disabled={unlockLoading}
              className="w-full h-11 rounded-xl bg-[#D20201] hover:bg-[#B80201] active:bg-[#9E0101] text-white font-semibold text-sm shadow-xs transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
            >
              {unlockLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Verificando...</span>
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" />
                  <span>Ingresar</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 2. SECTION CONTENT RENDERER
  // ============================================================================
  const renderSectionContent = (sectionId: AdminSectionId, isMobileContext = false) => {
    const sectionModuleMap: Partial<Record<AdminSectionId, AdminSyncModule[]>> = {
      cuentas_por_pagar: ['acreedores', 'deudas', 'planes_pago', 'pagos_deudas'],
      sueldos: ['trabajadores', 'planillas', 'planillas_detalle'],
      ventas_utilidades: ['ventas_mensuales'],
      reportes_administrativos: ['acreedores', 'trabajadores'],
    };
    const sectionMods = sectionModuleMap[sectionId] || [];
    const sectionSyncing =
      sectionMods.length > 0
        ? sectionMods.some((m) => syncingModSet.has(m))
        : adminSyncing;

    const commonProps = {
      token,
      adminKey: adminAuth.adminKey,
      adminData,
      syncing: sectionSyncing,
      syncError: adminSyncError,
      resetSignal: moduleResetSignal,
      onSyncModules: onSyncAdminModules,
      onAdminAuthInvalid,
      onPrintDocument: (doc: PrintableDocument) => setPrintDoc(doc),
      onSuccessToast,
      onErrorToast,
      ...(isMobileContext ? { onMobileHeaderChange: handleMobileHeaderChange } : {}),
    };

    if (sectionId === 'cuentas_por_pagar') {
      return <CuentasPorPagarModule {...commonProps} />;
    }

    if (sectionId === 'sueldos') {
      return (
        <SueldosModule
          {...commonProps}
          onPlanillaDeletedLocally={onPlanillaDeletedLocally}
        />
      );
    }

    if (sectionId === 'ventas_utilidades') {
      return <VentasUtilidadesModule {...commonProps} />;
    }

    if (sectionId === 'reportes_administrativos') {
      return <ReportesAdminModule {...commonProps} />;
    }

    if (sectionId === 'cierre_mensual') {
      return (
        <CierreMensualModule
          cierres={cierresMensuales}
          loading={cierresLoading}
          onRefresh={onRefreshCierres}
          onSetMonthEstado={onSetMonthEstado}
        />
      );
    }

    if (sectionId === 'historial_post_cierre') {
      return (
        <HistorialPostCierreModule
          items={postClosingHistory}
          loading={cierresLoading}
          acreedores={adminData.acreedores}
          deudas={adminData.deudas}
          pagosDeudas={adminData.pagos_deudas}
          trabajadores={adminData.trabajadores}
          onRefresh={onRefreshCierres}
          onMarkContabilizado={onMarkPostClosingAccounted}
        />
      );
    }

    if (sectionId === 'passwords') {
      return (
        <div data-admin-passwords-section="true" className="space-y-4 max-w-xl">
          {/* 1. Contraseña de usuario */}
          <div className="glass-panel rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-200/70">
              <div className="h-9 w-9 rounded-xl liquid-glass-icon flex items-center justify-center shrink-0">
                <UserRoundCheck className="h-[18px] w-[18px]" strokeWidth={1.85} />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  Contraseña de usuario
                </h2>
                <p className="text-xs text-slate-500">Clave de inicio de sesión para operadores</p>
              </div>
            </div>

            <form
              onSubmit={handleChangeUserPassword}
              className="mt-4 space-y-3.5"
              autoComplete="off"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="admin-user-pass-new"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Nueva contraseña
                  </label>
                  <div className="relative">
                    <input
                      ref={userNewAutofill.inputRef}
                      id="admin-user-pass-new"
                      name="ibnias_operator_pass_new"
                      type={showUserPass ? 'text' : 'password'}
                      value={userNewPass}
                      onChange={(e) => {
                        userNewAutofill.markUserInteraction();
                        setUserNewPass(e.target.value);
                      }}
                      placeholder="Nueva contraseña"
                      required
                      {...userNewAutofill.antiAutofillProps}
                      className="w-full h-10 rounded-xl border border-slate-300/90 bg-white px-3 pr-9 text-sm font-medium text-slate-900 focus:bg-white focus:border-[#D20201] focus:ring-2 focus:ring-[#D20201]/15 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowUserPass((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="Mostrar u ocultar contraseña de usuario"
                    >
                      {showUserPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-user-pass-confirm"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Confirmar contraseña
                  </label>
                  <input
                    ref={userConfirmAutofill.inputRef}
                    id="admin-user-pass-confirm"
                    name="ibnias_operator_pass_confirm"
                    type={showUserPass ? 'text' : 'password'}
                    value={userConfirmPass}
                    onChange={(e) => {
                      userConfirmAutofill.markUserInteraction();
                      setUserConfirmPass(e.target.value);
                    }}
                    placeholder="Repita la contraseña"
                    required
                    {...userConfirmAutofill.antiAutofillProps}
                    className="w-full h-10 rounded-xl border border-slate-300/90 bg-white px-3 text-sm font-medium text-slate-900 focus:bg-white focus:border-[#D20201] focus:ring-2 focus:ring-[#D20201]/15 focus:outline-none"
                  />
                </div>
              </div>

              <button
                id="btn-cambiar-pass-usuario"
                type="submit"
                disabled={userLoading}
                className="w-full sm:w-auto px-5 h-10 rounded-xl bg-[#D20201] hover:bg-[#B80201] active:bg-[#9E0101] text-white font-semibold text-xs sm:text-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
              >
                {userLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Actualizando...</span>
                  </>
                ) : (
                  <span>Guardar cambios</span>
                )}
              </button>
            </form>
          </div>

          {/* 2. Contraseña de administrador */}
          <div className="glass-panel rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-200/70">
              <div className="h-9 w-9 rounded-xl liquid-glass-icon flex items-center justify-center shrink-0">
                <KeyRound className="h-[18px] w-[18px]" strokeWidth={1.85} />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  Contraseña de administrador
                </h2>
                <p className="text-xs text-slate-500">
                  Clave de acceso a Administración y edición
                </p>
              </div>
            </div>

            <form
              onSubmit={handleChangeAdminPassword}
              className="mt-4 space-y-3.5"
              autoComplete="off"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="admin-master-pass-new"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Nueva contraseña
                  </label>
                  <div className="relative">
                    <input
                      ref={adminNewAutofill.inputRef}
                      id="admin-master-pass-new"
                      name="ibnias_admin_pass_new"
                      type={showAdminPass ? 'text' : 'password'}
                      value={adminNewPass}
                      onChange={(e) => {
                        adminNewAutofill.markUserInteraction();
                        setAdminNewPass(e.target.value);
                      }}
                      placeholder="Nueva clave"
                      required
                      {...adminNewAutofill.antiAutofillProps}
                      className="w-full h-10 rounded-xl border border-slate-300/90 bg-white px-3 pr-9 text-sm font-medium text-slate-900 focus:bg-white focus:border-[#D20201] focus:ring-2 focus:ring-[#D20201]/15 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPass((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="Mostrar u ocultar contraseña de administrador"
                    >
                      {showAdminPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-master-pass-confirm"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Confirmar contraseña
                  </label>
                  <input
                    ref={adminConfirmAutofill.inputRef}
                    id="admin-master-pass-confirm"
                    name="ibnias_admin_pass_confirm"
                    type={showAdminPass ? 'text' : 'password'}
                    value={adminConfirmPass}
                    onChange={(e) => {
                      adminConfirmAutofill.markUserInteraction();
                      setAdminConfirmPass(e.target.value);
                    }}
                    placeholder="Repita la clave"
                    required
                    {...adminConfirmAutofill.antiAutofillProps}
                    className="w-full h-10 rounded-xl border border-slate-300/90 bg-white px-3 text-sm font-medium text-slate-900 focus:bg-white focus:border-[#D20201] focus:ring-2 focus:ring-[#D20201]/15 focus:outline-none"
                  />
                </div>
              </div>

              <button
                id="btn-cambiar-pass-admin"
                type="submit"
                disabled={adminLoading}
                className="w-full sm:w-auto px-5 h-10 rounded-xl bg-[#D20201] hover:bg-[#B80201] active:bg-[#9E0101] text-white font-semibold text-xs sm:text-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
              >
                {adminLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Actualizando...</span>
                  </>
                ) : (
                  <span>Guardar cambios</span>
                )}
              </button>
            </form>
          </div>
        </div>
      );
    }

    // base_datos_sync — Clean Settings Screen + Secondary Technical Information Screen
    const generalRowsTotal = GENERAL_SYNC_MODULES.reduce(
      (sum, m) => sum + (generalSyncState.moduleCounts[m] ?? 0),
      0
    );
    const adminRowsTotal = ADMIN_SYNC_MODULES.reduce(
      (sum, m) => sum + (adminData.snapshots[m]?.filas?.length ?? 0),
      0
    );

    if (showTechScreen) {
      return (
        <div className="space-y-3 max-w-2xl">
          <AdminStickyScreenHeader
            title="Información técnica"
            subtitle="Base de datos"
            onBack={() => {
              setShowTechScreen(false);
              scrollAdminToTop();
            }}
          />

          <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-slate-200/70">
            <div className="p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                Módulos generales
              </p>
              <div className="divide-y divide-slate-100 text-xs">
                {GENERAL_SYNC_MODULES.map((mod) => {
                  const meta = GENERAL_MODULE_TO_SHEET[mod];
                  const ver = generalSyncState.versiones[mod];
                  const count = generalSyncState.moduleCounts[mod];
                  return (
                    <div key={mod} className="py-2 flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-800">{meta.label}</span>
                      <span className="text-slate-500 tabular-nums shrink-0">
                        {ver !== undefined ? `v${ver}` : '—'} · {count ?? 0} filas
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                Módulos administrativos
              </p>
              <div className="divide-y divide-slate-100 text-xs">
                {ADMIN_SYNC_MODULES.map((mod) => {
                  const ver = adminData.versiones[mod];
                  const rowsCount = adminData.snapshots[mod]?.filas?.length ?? 0;
                  return (
                    <div key={mod} className="py-2 flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-800">{ADMIN_MODULE_LABELS[mod]}</span>
                      <span className="text-slate-500 tabular-nums shrink-0">
                        {ver !== undefined ? `v${ver}` : '—'} · {rowsCount} filas
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      );
    }

    const sheetsStatusLabel = !isOnline
      ? 'Sin conexión'
      : hasSyncError
      ? 'Con error'
      : sheetsConnected
      ? 'Conectado'
      : 'Pendiente';

    const sheetsStatusTone = !isOnline
      ? 'text-amber-700'
      : hasSyncError
      ? 'text-red-700'
      : sheetsConnected
      ? 'text-emerald-700'
      : 'text-slate-600';

    const syncStatusLabel = !isOnline
      ? 'Sin conexión'
      : isAnySyncing
      ? 'Sincronizando...'
      : hasSyncError
      ? 'Error de sincronización'
      : lastSuccessIso
      ? 'Actualizado'
      : 'Pendiente';

    const syncStatusTone = !isOnline
      ? 'text-amber-700'
      : isAnySyncing
      ? 'text-blue-700'
      : hasSyncError
      ? 'text-red-700'
      : lastSuccessIso
      ? 'text-emerald-700'
      : 'text-slate-600';

    return (
      <div className="space-y-3 max-w-2xl">
        {/* Card 1: Estado de conexión y sincronización */}
        <div className="glass-panel rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200/70 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Estado</h2>
            {hasSyncError && isOnline && (
              <button
                type="button"
                onClick={() => void handleSyncAllNow()}
                disabled={isAnySyncing}
                className="h-7 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Reintentar</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200/60 text-xs sm:text-sm">
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-slate-600">
                {isOnline ? (
                  <Wifi className="h-4 w-4 text-emerald-600 shrink-0" />
                ) : (
                  <WifiOff className="h-4 w-4 text-amber-600 shrink-0" />
                )}
                <span className="font-medium">Conexión</span>
              </div>
              <span
                className={`font-semibold whitespace-nowrap ${
                  isOnline ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {isOnline ? 'En línea' : 'Sin conexión'}
              </span>
            </div>

            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-slate-600">
                <FileSpreadsheet className="h-4 w-4 text-slate-600 shrink-0" />
                <span className="font-medium">Servidor en la nube</span>
              </div>
              <span className={`font-semibold whitespace-nowrap ${sheetsStatusTone}`}>
                {sheetsStatusLabel}
              </span>
            </div>

            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-slate-600">
                {isAnySyncing ? (
                  <Loader2 className="h-4 w-4 text-blue-600 animate-spin shrink-0" />
                ) : hasSyncError ? (
                  <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                )}
                <span className="font-medium">Sincronización</span>
              </div>
              <span className={`font-semibold whitespace-nowrap ${syncStatusTone}`}>
                {syncStatusLabel}
              </span>
            </div>

            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-slate-600">
                <Clock className="h-4 w-4 text-slate-400 shrink-0" />
                <span className="font-medium">Última actualización</span>
              </div>
              <span className="font-semibold text-slate-800 tabular-nums whitespace-nowrap text-xs">
                {formatDateTime(lastSuccessIso)}
              </span>
            </div>
          </div>

          {hasSyncError && combinedError && (
            <div className="mx-4 mb-3.5 mt-1 px-3 py-2 rounded-xl bg-red-50 border border-red-200/80 text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
              <span className="truncate">{combinedError}</span>
            </div>
          )}
        </div>

        {/* Card 2: Registros y acciones */}
        <div className="glass-panel rounded-2xl overflow-hidden">
          <div className="divide-y divide-slate-200/60 text-xs sm:text-sm">
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="font-medium text-slate-600">Registros generales</span>
              <span className="font-bold text-slate-900 tabular-nums whitespace-nowrap">
                {generalRowsTotal.toLocaleString('en-US')}
              </span>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="font-medium text-slate-600">Registros administrativos</span>
              <span className="font-bold text-slate-900 tabular-nums whitespace-nowrap">
                {adminRowsTotal.toLocaleString('en-US')}
              </span>
            </div>
          </div>

          <div className="px-4 py-3 border-t border-slate-200/70 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleSyncAllNow()}
              disabled={isAnySyncing || !isOnline}
              className="h-10 px-4 rounded-xl bg-[#D20201] hover:bg-[#B80201] active:bg-[#9E0101] text-white text-xs sm:text-sm font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 whitespace-nowrap"
            >
              {isAnySyncing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              <span>Sincronizar ahora</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmClearCacheOpen(true)}
              disabled={clearingCache || generalSyncing}
              className="h-10 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 whitespace-nowrap"
            >
              {clearingCache ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4 text-slate-500" />
              )}
              <span>Limpiar caché local</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowTechScreen(true);
              scrollAdminToTop();
            }}
            className="w-full px-4 py-3 border-t border-slate-200/70 flex items-center justify-between gap-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50/70 active:bg-slate-100 transition cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-slate-500" />
              <span>Información técnica</span>
            </span>
            <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
          </button>
        </div>
      </div>
    );
  };

  const activeMobileMeta = mobileSection
    ? ADMIN_MENU_ITEMS.find((item) => item.id === mobileSection)
    : null;

  const activeSyncingNow =
    activeVisibleSection === 'cierre_mensual' ||
    activeVisibleSection === 'historial_post_cierre'
      ? cierresLoading
      : activeVisibleSection === 'cuentas_por_pagar'
      ? (['acreedores', 'deudas', 'planes_pago', 'pagos_deudas'] as AdminSyncModule[]).some((m) =>
          syncingModSet.has(m)
        )
      : activeVisibleSection === 'sueldos'
      ? (['trabajadores', 'planillas', 'planillas_detalle'] as AdminSyncModule[]).some((m) =>
          syncingModSet.has(m)
        )
      : activeVisibleSection === 'ventas_utilidades'
      ? syncingModSet.has('ventas_mensuales')
      : adminSyncing;

  // Botones Actualizar y Salir de Administración (icono X rojo #DC2626 sobre blanco)
  const renderIconActions = () => (
    <div className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={() => void onSyncAdmin()}
        disabled={activeSyncingNow || !isOnline}
        title={
          !isOnline
            ? 'Sin conexión'
            : adminSyncStatus === 'error'
            ? 'Error de sincronización. Reintentar'
            : 'Actualizar'
        }
        aria-label="Actualizar"
        className={`relative h-9 w-9 rounded-xl bg-white hover:bg-slate-50 border text-slate-700 flex items-center justify-center transition cursor-pointer disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
          adminSyncStatus === 'error' && isOnline
            ? 'border-red-300 text-red-600'
            : 'border-slate-200'
        }`}
      >
        {activeSyncingNow ? (
          <Loader2 className="h-4 w-4 animate-spin text-[#1E40AF]" />
        ) : (
          <RefreshCw
            className={`h-4 w-4 ${
              adminSyncStatus === 'error' && isOnline ? 'text-red-600' : 'text-slate-700'
            }`}
          />
        )}
        {adminSyncStatus === 'error' && isOnline && !activeSyncingNow && (
          <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-red-600" />
        )}
      </button>

      <button
        type="button"
        onClick={onLockAdmin}
        title="Salir de Administración"
        aria-label="Salir de Administración"
        className="h-9 w-9 rounded-xl bg-white hover:bg-rose-50/70 border border-slate-200 text-[#DC2626] flex items-center justify-center transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
      >
        <X className="h-4 w-4 text-[#DC2626]" strokeWidth={2.25} />
      </button>
    </div>
  );

  // ============================================================================
  // 3. UNLOCKED ADMINISTRATION LAYOUT
  //    4 niveles fijos fuera de scroll en escritorio y móvil/tablet:
  //    1) Barra superior Administración
  //    2) Encabezado fijo de pantalla (portal)
  //    3) Contenedor desplazable (pt-0 -> pt-[14px])
  //    4) Encabezados de tabla sticky top-0
  // ============================================================================
  return (
    <>
      <div className="no-print admin-glass-canvas flex-1 min-h-0 h-full overflow-hidden flex flex-col">
        {isDesktopLg ? (
          <>
            {/* NIVEL 1 ESCRITORIO: BARRA SUPERIOR ADMINISTRACIÓN */}
            <header
              id="admin-desktop-topbar"
              className="shrink-0 h-13 px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-4 z-40"
            >
              <div className="flex items-center gap-2.5">
                <span className="h-2 w-2 rounded-full bg-[#D20201]" aria-hidden="true" />
                <h1 className="text-base font-bold tracking-tight text-slate-900">
                  Administración
                </h1>
              </div>
              {renderIconActions()}
            </header>

            <div className="flex flex-1 min-h-0 overflow-hidden">
              <aside
                aria-label="Menú de Administración"
                className="w-[264px] shrink-0 border-r border-slate-200 bg-white overflow-y-auto admin-scroll px-3 py-3.5 space-y-4"
              >
                {[
                  { id: 'gestion', title: 'GESTIÓN ADMINISTRATIVA', items: GESTION_ITEMS },
                  { id: 'control', title: 'CONTROL CONTABLE', items: CONTROL_ITEMS },
                  { id: 'configuracion', title: 'CONFIGURACIÓN', items: CONFIG_ITEMS },
                ].map((section, idx) => (
                  <div
                    key={section.id}
                    data-admin-menu-section={section.id}
                    className={idx > 0 ? 'pt-3 border-t border-slate-200/80' : ''}
                  >
                    <p className="px-3 pb-1.5 text-[11px] font-bold tracking-wider text-slate-500">
                      {section.title}
                    </p>
                    <div className="space-y-1">
                      {section.items.map((item) => {
                        const Icon = item.icon;
                        const active = desktopSection === item.id;
                        const showPendingBadge =
                          item.id === 'historial_post_cierre' && pendingAjustesCount > 0;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectSection(item.id)}
                            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D20201] ${
                              active
                                ? 'bg-[#FFF2F2] text-[#D20201] border border-[#FBC5C5] shadow-2xs'
                                : 'text-slate-800 hover:bg-slate-50 hover:text-slate-950 border border-transparent'
                            }`}
                          >
                            <div
                              className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${
                                active ? 'liquid-glass-icon-active' : item.iconBadgeClass
                              }`}
                            >
                              <Icon className="h-4 w-4" strokeWidth={1.85} />
                            </div>
                            <span
                              className={`flex-1 min-w-0 text-[13px] font-semibold leading-snug ${
                                active ? 'text-[#D20201]' : 'text-slate-900'
                              }`}
                            >
                              {item.label}
                            </span>
                            {showPendingBadge && (
                              <span
                                data-pending-ajustes-badge="desktop"
                                className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-md bg-amber-100 text-amber-800 border border-amber-300/90 text-[11px] font-bold tabular-nums shrink-0"
                                aria-label={`${pendingAjustesCount} ajuste${pendingAjustesCount === 1 ? '' : 's'} pendiente${pendingAjustesCount === 1 ? '' : 's'}`}
                              >
                                {pendingAjustesCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </aside>

              <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
                {/* NIVEL 2 ESCRITORIO: ENCABEZADO FIJO DE PANTALLA */}
                <div
                  ref={setDesktopSlotEl}
                  className={desktopHeaderCount > 0 ? 'shrink-0 z-30 bg-[#f3f5f8]' : 'hidden'}
                />

                {/* NIVEL 3 ESCRITORIO: ÚNICO CONTENEDOR CON SCROLL */}
                <section
                  id="admin-content-scroll"
                  className="flex-1 min-h-0 min-w-0 overflow-y-auto admin-scroll px-4 xl:px-5 pt-0"
                >
                  <AdminScreenHeaderSlotProvider value={desktopSlotContext}>
                    <div className="max-w-5xl mx-auto pt-[14px] pb-8 space-y-3">
                      {renderSectionContent(desktopSection)}
                    </div>
                  </AdminScreenHeaderSlotProvider>
                </section>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* NIVEL 1 MÓVIL/TABLET: BARRA SUPERIOR ADMINISTRACIÓN */}
            <header
              id="admin-mobile-topbar"
              className="shrink-0 h-12 px-3.5 sm:px-5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 z-40"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2 w-2 rounded-full bg-[#D20201] shrink-0" aria-hidden="true" />
                <h1 className="text-base font-bold tracking-tight text-slate-900 truncate">
                  Administración
                </h1>
              </div>
              {renderIconActions()}
            </header>

            {!mobileSection ? (
              <div
                id="admin-content-scroll-mobile"
                className="flex-1 min-h-0 min-w-0 overflow-y-auto admin-scroll px-3.5 sm:px-5 pt-0"
              >
                <div className="max-w-2xl mx-auto pt-[14px] pb-6 space-y-4">
                  {[
                    { id: 'gestion', title: 'GESTIÓN ADMINISTRATIVA', items: GESTION_ITEMS },
                    { id: 'control', title: 'CONTROL CONTABLE', items: CONTROL_ITEMS },
                    { id: 'configuracion', title: 'CONFIGURACIÓN', items: CONFIG_ITEMS },
                  ].map((section) => (
                    <section key={section.id} className="space-y-1.5">
                      <h2 className="px-2 text-[11px] font-bold tracking-wider text-slate-500">
                        {section.title}
                      </h2>
                      <div className="glass-panel rounded-2xl divide-y divide-slate-200/70 overflow-hidden">
                        {section.items.map((item) => {
                          const Icon = item.icon;
                          const showPendingBadge =
                            item.id === 'historial_post_cierre' && pendingAjustesCount > 0;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleSelectSection(item.id)}
                              className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-slate-50/70 active:bg-slate-100/80 transition touch-manipulation cursor-pointer min-h-[56px]"
                            >
                              <div
                                className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${item.iconBadgeClass}`}
                              >
                                <Icon className="h-4 w-4" strokeWidth={1.85} />
                              </div>
                              <div className="flex-1 min-w-0">
                                <span className="block text-sm font-bold text-slate-900 leading-snug">
                                  {item.label}
                                </span>
                                <span className="block text-xs text-slate-500 truncate mt-0.5">
                                  {getSectionMeta(item.id)}
                                </span>
                              </div>
                              {showPendingBadge && (
                                <span
                                  data-pending-ajustes-badge="mobile"
                                  className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-md bg-amber-100 text-amber-800 border border-amber-300/90 text-[11px] font-bold tabular-nums shrink-0"
                                  aria-label={`${pendingAjustesCount} ajuste${pendingAjustesCount === 1 ? '' : 's'} pendiente${pendingAjustesCount === 1 ? '' : 's'}`}
                                >
                                  {pendingAjustesCount}
                                </span>
                              )}
                              <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {/* NIVEL 2 MÓVIL/TABLET: ENCABEZADO FIJO DE PANTALLA */}
                <div className="shrink-0 z-30 bg-[#f3f5f8]">
                  <div
                    ref={setMobileSlotEl}
                    className={mobileHeaderCount > 0 ? 'w-full' : 'hidden'}
                  />
                  {mobileHeaderCount === 0 && (
                    <div
                      data-admin-sticky-header="true"
                      className="flex items-center justify-between gap-2.5 h-14 px-3.5 sm:px-5 bg-[#f3f5f8] border-b border-slate-200"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={mobileHeaderOverride?.onBack || handleMobileBackToMenu}
                          aria-label="Volver"
                          className="h-9 w-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 active:scale-95 transition flex items-center justify-center shrink-0 touch-manipulation cursor-pointer"
                        >
                          <ChevronLeft className="h-5 w-5" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <h2 className="text-sm sm:text-base font-bold text-slate-900 leading-tight truncate">
                            {mobileHeaderOverride?.title || activeMobileMeta?.label || 'Administración'}
                          </h2>
                          {mobileHeaderOverride?.subtitle && (
                            <p className="text-[11px] text-slate-500 leading-tight truncate mt-0.5">
                              {mobileHeaderOverride.subtitle}
                            </p>
                          )}
                        </div>
                      </div>
                      {mobileHeaderOverride?.rightActions && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {mobileHeaderOverride.rightActions}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* NIVEL 3 MÓVIL/TABLET: ÚNICO CONTENEDOR CON SCROLL */}
                <section
                  id="admin-content-scroll-mobile"
                  className="flex-1 min-h-0 min-w-0 overflow-y-auto admin-scroll px-3.5 sm:px-5 pt-0"
                >
                  <AdminScreenHeaderSlotProvider value={mobileSlotContext}>
                    <div className="max-w-3xl mx-auto pt-[14px] pb-8 space-y-3">
                      {renderSectionContent(mobileSection, true)}
                    </div>
                  </AdminScreenHeaderSlotProvider>
                </section>
              </>
            )}
          </>
        )}
      </div>

      {/* Confirmación para limpiar caché local */}
      <ConfirmDialog
        open={confirmClearCacheOpen}
        title="Limpiar caché local"
        message="Se borrará la copia local de los módulos generales y se volverán a descargar desde el servidor. Ningún registro guardado será eliminado."
        confirmLabel="Limpiar y resincronizar"
        loading={clearingCache}
        onCancel={() => setConfirmClearCacheOpen(false)}
        onConfirm={() => void handleConfirmClearCache()}
      />

      {/* Unified A4 / Half-A4 Print & Save-as-PDF Modal + Dedicated Print Root */}
      <PrintDocumentModal document={printDoc} onClose={() => setPrintDoc(null)} />
    </>
  );
};
