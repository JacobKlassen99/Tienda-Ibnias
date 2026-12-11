import {
  Acreedor,
  AdminMemoryData,
  AdminSyncModule,
  BackendOptions,
  Deuda,
  DeudaEstado,
  DeudaModalidad,
  DeudaMoneda,
  FrecuenciaPago,
  GeneralMemoryData,
  GeneralSyncModule,
  GeneralSyncState,
  PagoDeuda,
  Planilla,
  PlanillaDetalle,
  PlanillaEstado,
  PlanillaLineaEstado,
  PlanillaPeriodo,
  PlanPagoCuota,
  SyncSnapshot,
  SyncVersionsMap,
  TipoPagoDeuda,
  TipoSueldo,
  Trabajador,
  VentaMensual,
  CuotaEstado,
} from '../types';
import {
  ADMIN_SYNC_MODULES,
  DEFAULT_OPTIONS,
  GENERAL_SHEET_TO_SYNC_MODULE,
  GENERAL_SYNC_MODULES,
  getOptionsWithStatus,
  isAdminAuthError,
  snapshotToObjects,
  syncAdminModules,
  syncGeneralModules,
} from '../api';
import {
  buildKnownGeneralVersions,
  CachedGeneralModuleRecord,
  clearGeneralCacheIDB,
  generalSnapshotsToRegistroItems,
  readAllGeneralModulesFromIDB,
  removeSnapshotRowInRecords,
  updateSnapshotRowInRecords,
  writeBackendOptionsToIDB,
  writeGeneralModulesToIDB,
} from './generalCache';
import { clearAdminReportsCache } from './adminReportsCache';
import { toCalendarISO } from '../utils/calendarDate';

// ============================================================================
// UTILIDADES DE NORMALIZACIÓN PARA SNAPSHOTS ADMINISTRATIVOS
// ============================================================================

function toStr(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toNum(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && !Number.isNaN(value)) return value;
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function toBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const norm = value.trim().toLowerCase();
    if (norm === 'true' || norm === '1' || norm === 'si' || norm === 'sí') return true;
    if (norm === 'false' || norm === '0' || norm === 'no') return false;
  }
  return fallback;
}

function parseAcreedores(snapshot?: SyncSnapshot): Acreedor[] {
  return snapshotToObjects<Record<string, unknown>>(snapshot).map((r) => ({
    ID: toStr(r.ID),
    Nombre: toStr(r.Nombre),
    Telefono: toStr(r.Telefono),
    Observacion: toStr(r.Observacion),
    Activo: toBool(r.Activo, true),
    CreadoEn: toStr(r.CreadoEn),
    ActualizadoEn: toStr(r.ActualizadoEn),
  }));
}

function parseDeudas(snapshot?: SyncSnapshot): Deuda[] {
  return snapshotToObjects<Record<string, unknown>>(snapshot).map((r) => ({
    ID: toStr(r.ID),
    AcreedorID: toStr(r.AcreedorID),
    Modalidad: (toStr(r.Modalidad).toUpperCase() === 'PLAN' ? 'PLAN' : 'NORMAL') as DeudaModalidad,
    FechaInicial: toStr(r.FechaInicial),
    Detalle: toStr(r.Detalle),
    Moneda: (toStr(r.Moneda).toUpperCase() === 'USD' ? 'USD' : 'BS') as DeudaMoneda,
    CapitalInicial: toNum(r.CapitalInicial),
    TasaAnual: toNum(r.TasaAnual),
    CuotaMensual: toNum(r.CuotaMensual),
    IntervaloDias: toNum(r.IntervaloDias),
    Estado: (toStr(r.Estado).toUpperCase() === 'CANCELADA' ? 'CANCELADA' : 'ACTIVA') as DeudaEstado,
    Observacion: toStr(r.Observacion),
    CreadoEn: toStr(r.CreadoEn),
    ActualizadoEn: toStr(r.ActualizadoEn),
    TipoCambioInicial: toNum(r.TipoCambioInicial, 1),
    CapitalInicialBs: toNum(r.CapitalInicialBs),
    MetodoRecepcion: toStr(r.MetodoRecepcion),
    NumeroRecibo: toStr(r.NumeroRecibo),
  }));
}

function parsePlanesPago(snapshot?: SyncSnapshot): PlanPagoCuota[] {
  return snapshotToObjects<Record<string, unknown>>(snapshot).map((r) => ({
    ID: toStr(r.ID),
    DeudaID: toStr(r.DeudaID),
    NumeroCuota: toNum(r.NumeroCuota),
    FechaProgramada: toStr(r.FechaProgramada),
    DiasAcumulados: toNum(r.DiasAcumulados),
    DiasPeriodo: toNum(r.DiasPeriodo),
    SaldoAnterior: toNum(r.SaldoAnterior),
    PagoPrevisto: toNum(r.PagoPrevisto),
    InteresPrevisto: toNum(r.InteresPrevisto),
    CapitalPrevisto: toNum(r.CapitalPrevisto),
    SaldoPrevisto: toNum(r.SaldoPrevisto),
    Estado: (toStr(r.Estado).toUpperCase() === 'PAGADA' ? 'PAGADA' : 'PENDIENTE') as CuotaEstado,
    PagoID: toStr(r.PagoID),
    ActualizadoEn: toStr(r.ActualizadoEn),
  }));
}

function parsePagosDeudas(snapshot?: SyncSnapshot): PagoDeuda[] {
  return snapshotToObjects<Record<string, unknown>>(snapshot).map((r) => {
    const tipoRaw = toStr(r.TipoPago).toUpperCase();
    const tipoPago: TipoPagoDeuda =
      tipoRaw === 'PROGRAMADO' || tipoRaw === 'EXTRAORDINARIO' || tipoRaw === 'ACUMULADO'
        ? tipoRaw
        : 'NORMAL';
    return {
      ID: toStr(r.ID),
      DeudaID: toStr(r.DeudaID),
      AcreedorID: toStr(r.AcreedorID),
      CuotaID: toStr(r.CuotaID),
      TipoPago: tipoPago,
      FechaReal: toStr(r.FechaReal),
      FechaProgramada: toStr(r.FechaProgramada),
      DiasInteres: toNum(r.DiasInteres),
      NumeroRecibo: toStr(r.NumeroRecibo),
      Detalle: toStr(r.Detalle),
      Moneda: (toStr(r.Moneda).toUpperCase() === 'USD' ? 'USD' : 'BS') as DeudaMoneda,
      TipoCambio: toNum(r.TipoCambio, 1),
      SaldoAnterior: toNum(r.SaldoAnterior),
      ImportePago: toNum(r.ImportePago),
      Interes: toNum(r.Interes),
      Capital: toNum(r.Capital),
      SaldoRestante: toNum(r.SaldoRestante),
      ImporteBs: toNum(r.ImporteBs),
      InteresBs: toNum(r.InteresBs),
      CapitalBs: toNum(r.CapitalBs),
      MetodoPago: toStr(r.MetodoPago),
      Observacion: toStr(r.Observacion),
      GrupoPagoID: toStr(r.GrupoPagoID) || undefined,
      CreadoEn: toStr(r.CreadoEn),
      ActualizadoEn: toStr(r.ActualizadoEn),
    };
  });
}

function parseTrabajadores(snapshot?: SyncSnapshot): Trabajador[] {
  return snapshotToObjects<Record<string, unknown>>(snapshot).map((r) => ({
    ID: toStr(r.ID),
    Nombre: toStr(r.Nombre),
    Activo: toBool(r.Activo, true),
    RecibeSueldo: toBool(r.RecibeSueldo, true),
    TipoSueldo: (toStr(r.TipoSueldo).toUpperCase() === 'HORA' ? 'HORA' : 'FIJO') as TipoSueldo,
    ImporteMensual: toNum(r.ImporteMensual),
    PrecioHora: toNum(r.PrecioHora),
    FrecuenciaPago: (toStr(r.FrecuenciaPago).toUpperCase() === 'QUINCENAL'
      ? 'QUINCENAL'
      : 'MENSUAL') as FrecuenciaPago,
    MetodoPago: toStr(r.MetodoPago),
    Observacion: toStr(r.Observacion),
    CreadoEn: toStr(r.CreadoEn),
    ActualizadoEn: toStr(r.ActualizadoEn),
  }));
}

function parsePlanillas(snapshot?: SyncSnapshot): Planilla[] {
  return snapshotToObjects<Record<string, unknown>>(snapshot).map((r) => ({
    ID: toStr(r.ID),
    Anio: toNum(r.Anio),
    Mes: toNum(r.Mes),
    Estado: (toStr(r.Estado).toUpperCase() === 'CERRADA' ? 'CERRADA' : 'ABIERTA') as PlanillaEstado,
    Observacion: toStr(r.Observacion),
    CreadoEn: toStr(r.CreadoEn),
    ActualizadoEn: toStr(r.ActualizadoEn),
  }));
}

function parsePlanillasDetalle(snapshot?: SyncSnapshot): PlanillaDetalle[] {
  return snapshotToObjects<Record<string, unknown>>(snapshot).map((r) => {
    const periodoRaw = toStr(r.Periodo).toUpperCase();
    const periodo: PlanillaPeriodo =
      periodoRaw === 'PRIMERA' || periodoRaw === 'SEGUNDA' ? periodoRaw : 'MENSUAL';
    return {
      ID: toStr(r.ID),
      PlanillaID: toStr(r.PlanillaID),
      TrabajadorID: toStr(r.TrabajadorID),
      NombreTrabajador: toStr(r.NombreTrabajador),
      TipoSueldo: (toStr(r.TipoSueldo).toUpperCase() === 'HORA' ? 'HORA' : 'FIJO') as TipoSueldo,
      Periodo: periodo,
      FechaDesde: toStr(r.FechaDesde),
      FechaHasta: toStr(r.FechaHasta),
      Cantidad: toNum(r.Cantidad),
      Precio: toNum(r.Precio),
      TotalBs: toNum(r.TotalBs),
      FechaPago: toStr(r.FechaPago),
      MetodoPago: toStr(r.MetodoPago),
      NumeroRecibo: toStr(r.NumeroRecibo),
      Estado: (toStr(r.Estado).toUpperCase() === 'PAGADO'
        ? 'PAGADO'
        : 'PENDIENTE') as PlanillaLineaEstado,
      Observacion: toStr(r.Observacion),
      CreadoEn: toStr(r.CreadoEn),
      ActualizadoEn: toStr(r.ActualizadoEn),
    };
  });
}

function parseVentasMensuales(snapshot?: SyncSnapshot): VentaMensual[] {
  return snapshotToObjects<Record<string, unknown>>(snapshot).map((r) => ({
    ID: toStr(r.ID),
    Anio: toNum(r.Anio),
    Mes: toNum(r.Mes),
    VentasEfectivo: toNum(r.VentasEfectivo),
    VentasBanco: toNum(r.VentasBanco),
    VentasCuenta: toNum(r.VentasCuenta),
    TotalVentas: toNum(r.TotalVentas),
    Utilidades: toNum(r.Utilidades),
    Compras: toNum(r.Compras),
    Observacion: toStr(r.Observacion),
    CreadoEn: toStr(r.CreadoEn),
    ActualizadoEn: toStr(r.ActualizadoEn),
  }));
}

// ============================================================================
// ALMACÉN EN MEMORIA EXCLUSIVO PARA DATOS ADMINISTRATIVOS PRIVADOS
// (Nunca persistir en IndexedDB, localStorage ni sessionStorage)
// ============================================================================

export const ADMIN_MODULE_FRESH_TTL_MS = 45_000;

export function createEmptyAdminMemoryData(): AdminMemoryData {
  return {
    acreedores: [],
    deudas: [],
    planes_pago: [],
    pagos_deudas: [],
    trabajadores: [],
    planillas: [],
    planillas_detalle: [],
    ventas_mensuales: [],
    versiones: {},
    snapshots: {},
    lastSyncedAt: null,
    loadedModules: [],
    moduleSyncedAt: {},
  };
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

let adminMemoryState: AdminMemoryData = createEmptyAdminMemoryData();
let adminEpoch = 0;
const activeAdminControllers = new Set<AbortController>();
const inFlightAdminModulePromises = new Map<AdminSyncModule, Promise<AdminSyncResult>>();
let pendingAdminWaiters = new Map<AdminSyncModule, Promise<AdminSyncResult>>();

export function getAdminMemoryData(): AdminMemoryData {
  return adminMemoryState;
}

export function getAdminSyncEpoch(): number {
  return adminEpoch;
}

export function isAdminModuleLoaded(mod: AdminSyncModule): boolean {
  return Boolean(adminMemoryState.loadedModules?.includes(mod));
}

export function getAdminModulesNeedingSync(
  modules: AdminSyncModule[],
  maxAgeMs = ADMIN_MODULE_FRESH_TTL_MS
): AdminSyncModule[] {
  const now = Date.now();
  const syncedAtMap = adminMemoryState.moduleSyncedAt || {};
  return modules.filter((mod) => {
    if (!isAdminModuleLoaded(mod)) return true;
    const last = syncedAtMap[mod];
    if (!last) return true;
    return now - last >= maxAgeMs;
  });
}

export function getUnloadedAdminModules(modules: AdminSyncModule[]): AdminSyncModule[] {
  return modules.filter((mod) => !isAdminModuleLoaded(mod));
}

/**
 * Bloquea el acceso administrativo abortando peticiones en curso y subiendo la época,
 * pero conserva la copia temporal en memoria JS para reingreso rápido tras validar contraseña.
 */
export function lockAdminMemoryKeepCache(): void {
  adminEpoch += 1;
  activeAdminControllers.forEach((ctrl) => {
    try {
      ctrl.abort();
    } catch {
      // Ignorar errores al abortar
    }
  });
  activeAdminControllers.clear();
  inFlightAdminModulePromises.clear();
  pendingAdminWaiters.clear();
}

/**
 * Elimina inmediatamente todos los datos administrativos en memoria,
 * invalida cualquier petición pendiente y aborta la sincronización en curso.
 */
export function clearAdminMemory(): void {
  lockAdminMemoryKeepCache();
  adminMemoryState = createEmptyAdminMemoryData();
  clearAdminReportsCache();
}

/**
 * Remueve una planilla y sus líneas de la memoria administrativa
 * únicamente después de que el servidor haya confirmado su eliminación.
 */
export function removePlanillaFromAdminMemory(planillaId: string): AdminMemoryData {
  adminMemoryState = {
    ...adminMemoryState,
    planillas: adminMemoryState.planillas.filter((p) => p.ID !== planillaId),
    planillas_detalle: adminMemoryState.planillas_detalle.filter(
      (l) => l.PlanillaID !== planillaId
    ),
  };
  return adminMemoryState;
}

export interface AdminSyncResult {
  success: boolean;
  data: AdminMemoryData;
  updatedModules: AdminSyncModule[];
  authInvalid?: boolean;
  stale?: boolean;
  offline?: boolean;
  error?: string;
}

async function runSingleAdminSync(
  token: string,
  adminKey: string,
  modules: AdminSyncModule[]
): Promise<AdminSyncResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      success: false,
      data: adminMemoryState,
      updatedModules: [],
      offline: true,
      error: 'Sin conexión a Internet.',
    };
  }

  const requestEpoch = adminEpoch;
  const controller = new AbortController();
  activeAdminControllers.add(controller);

  try {
    const knownVersions: SyncVersionsMap<AdminSyncModule> = {};
    for (const mod of modules) {
      const hasSnapshot = Boolean(
        adminMemoryState.snapshots[mod] &&
          Array.isArray(adminMemoryState.snapshots[mod]?.encabezados) &&
          Array.isArray(adminMemoryState.snapshots[mod]?.filas)
      );
      if (hasSnapshot && adminMemoryState.versiones[mod] !== undefined) {
        knownVersions[mod] = adminMemoryState.versiones[mod];
      }
    }

    const res = await syncAdminModules(
      token,
      adminKey,
      { Modulos: modules, Versiones: knownVersions },
      controller.signal
    );

    // Si se bloqueó o salió de Administración durante la petición, descartar sin tocar memoria
    if (requestEpoch !== adminEpoch || controller.signal.aborted) {
      return {
        success: false,
        data: createEmptyAdminMemoryData(),
        updatedModules: [],
        stale: true,
      };
    }

    if (!res.success || !res.data) {
      const authInvalid = isAdminAuthError(res.error);
      if (authInvalid) {
        clearAdminMemory();
      }
      const isOffline =
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        Boolean(res.error?.toLowerCase().includes('sin conexión'));
      return {
        success: false,
        data: adminMemoryState,
        updatedModules: [],
        authInvalid,
        offline: isOffline,
        error: res.error || 'No se pudo sincronizar la información administrativa.',
      };
    }

    const nowMs = Date.now();
    const nextSnapshots: Partial<Record<AdminSyncModule, SyncSnapshot>> = {
      ...adminMemoryState.snapshots,
    };
    const nextVersions: SyncVersionsMap<AdminSyncModule> = {
      ...adminMemoryState.versiones,
      ...(res.data.Versiones || {}),
    };
    const nextSyncedAtMap: Partial<Record<AdminSyncModule, number>> = {
      ...(adminMemoryState.moduleSyncedAt || {}),
    };
    const nextLoadedSet = new Set<AdminSyncModule>(adminMemoryState.loadedModules || []);

    const updatedModules: AdminSyncModule[] = [];
    const incomingModulos = res.data.Modulos || {};

    for (const mod of modules) {
      nextSyncedAtMap[mod] = nowMs;
      nextLoadedSet.add(mod);
      const incomingSnapshot = incomingModulos[mod];
      if (
        incomingSnapshot &&
        Array.isArray(incomingSnapshot.encabezados) &&
        Array.isArray(incomingSnapshot.filas)
      ) {
        nextSnapshots[mod] = incomingSnapshot;
        updatedModules.push(mod);
      }
    }

    const nextState: AdminMemoryData = {
      acreedores: updatedModules.includes('acreedores')
        ? parseAcreedores(nextSnapshots.acreedores)
        : adminMemoryState.acreedores,
      deudas: updatedModules.includes('deudas')
        ? parseDeudas(nextSnapshots.deudas)
        : adminMemoryState.deudas,
      planes_pago: updatedModules.includes('planes_pago')
        ? parsePlanesPago(nextSnapshots.planes_pago)
        : adminMemoryState.planes_pago,
      pagos_deudas: updatedModules.includes('pagos_deudas')
        ? parsePagosDeudas(nextSnapshots.pagos_deudas)
        : adminMemoryState.pagos_deudas,
      trabajadores: updatedModules.includes('trabajadores')
        ? parseTrabajadores(nextSnapshots.trabajadores)
        : adminMemoryState.trabajadores,
      planillas: updatedModules.includes('planillas')
        ? parsePlanillas(nextSnapshots.planillas)
        : adminMemoryState.planillas,
      planillas_detalle: updatedModules.includes('planillas_detalle')
        ? parsePlanillasDetalle(nextSnapshots.planillas_detalle)
        : adminMemoryState.planillas_detalle,
      ventas_mensuales: updatedModules.includes('ventas_mensuales')
        ? parseVentasMensuales(nextSnapshots.ventas_mensuales)
        : adminMemoryState.ventas_mensuales,
      versiones: nextVersions,
      snapshots: nextSnapshots,
      lastSyncedAt: res.data.Fecha || new Date().toISOString(),
      loadedModules: Array.from(nextLoadedSet),
      moduleSyncedAt: nextSyncedAtMap,
    };

    // Verificación final de época antes de escribir en memoria
    if (requestEpoch !== adminEpoch) {
      return {
        success: false,
        data: createEmptyAdminMemoryData(),
        updatedModules: [],
        stale: true,
      };
    }

    adminMemoryState = nextState;

    return {
      success: true,
      data: nextState,
      updatedModules,
    };
  } catch (err: unknown) {
    if (requestEpoch !== adminEpoch) {
      return {
        success: false,
        data: createEmptyAdminMemoryData(),
        updatedModules: [],
        stale: true,
      };
    }
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return {
      success: false,
      data: adminMemoryState,
      updatedModules: [],
      offline: isOffline,
      error: isOffline
        ? 'Sin conexión a Internet.'
        : err instanceof Error
          ? err.message
          : 'Error de sincronización administrativa.',
    };
  } finally {
    activeAdminControllers.delete(controller);
  }
}

function mergeAdminSyncResults(results: AdminSyncResult[]): AdminSyncResult {
  if (results.length === 0) {
    return {
      success: true,
      data: adminMemoryState,
      updatedModules: [],
    };
  }
  const staleRes = results.find((r) => r.stale);
  if (staleRes) return staleRes;
  const authInvalidRes = results.find((r) => r.authInvalid);
  if (authInvalidRes) return authInvalidRes;

  const updatedSet = new Set<AdminSyncModule>();
  let anySuccess = false;
  let allSuccess = true;
  let firstError: string | undefined;
  let anyOffline = false;

  for (const r of results) {
    if (r.success) {
      anySuccess = true;
      r.updatedModules.forEach((m) => updatedSet.add(m));
    } else {
      allSuccess = false;
      if (!firstError && r.error) firstError = r.error;
      if (r.offline) anyOffline = true;
    }
  }

  return {
    success: allSuccess || anySuccess,
    data: adminMemoryState,
    updatedModules: Array.from(updatedSet),
    offline: !anySuccess && anyOffline,
    error: !allSuccess ? firstError : undefined,
  };
}

/**
 * Sincroniza de forma selectiva por versiones los módulos administrativos en memoria.
 * Deduplica por módulo:
 * - Solicitudes de los mismos módulos reutilizan la promesa en curso sin duplicar HTTP.
 * - Solicitudes de módulos distintos corren en paralelo sin bloquearse ni omitirse entre sí.
 * - Solicitudes post-mutación (`waitForInFlight: true`) esperan únicamente a los módulos
 *   en solapamiento antes de lanzar un único pase fresco para esos módulos.
 */
export async function syncAdminData(
  token: string,
  adminKey: string,
  modules: AdminSyncModule[] = ADMIN_SYNC_MODULES,
  options?: { waitForInFlight?: boolean }
): Promise<AdminSyncResult> {
  const uniqueModules = Array.from(new Set(modules));
  if (uniqueModules.length === 0) {
    return {
      success: true,
      data: adminMemoryState,
      updatedModules: [],
    };
  }

  const waitEpoch = adminEpoch;

  if (options?.waitForInFlight) {
    const overlapping = new Set<Promise<AdminSyncResult>>();
    for (const mod of uniqueModules) {
      const active = inFlightAdminModulePromises.get(mod) || pendingAdminWaiters.get(mod);
      if (active) overlapping.add(active);
    }

    if (overlapping.size > 0) {
      let followUp!: Promise<AdminSyncResult>;
      followUp = (async () => {
        try {
          await Promise.allSettled(Array.from(overlapping));
        } finally {
          for (const mod of uniqueModules) {
            if (pendingAdminWaiters.get(mod) === followUp) {
              pendingAdminWaiters.delete(mod);
            }
          }
        }
        if (waitEpoch !== adminEpoch) {
          return {
            success: false,
            data: createEmptyAdminMemoryData(),
            updatedModules: [],
            stale: true,
          };
        }
        return syncAdminData(token, adminKey, uniqueModules, { waitForInFlight: false });
      })();

      for (const mod of uniqueModules) {
        pendingAdminWaiters.set(mod, followUp);
      }
      return followUp;
    }
  }

  const reusedPromises = new Set<Promise<AdminSyncResult>>();
  const missingModules: AdminSyncModule[] = [];

  for (const mod of uniqueModules) {
    const active = inFlightAdminModulePromises.get(mod);
    if (active) {
      reusedPromises.add(active);
    } else {
      missingModules.push(mod);
    }
  }

  let missingTask: Promise<AdminSyncResult> | null = null;
  if (missingModules.length > 0) {
    missingTask = runSingleAdminSync(token, adminKey, missingModules).finally(() => {
      for (const mod of missingModules) {
        if (inFlightAdminModulePromises.get(mod) === missingTask) {
          inFlightAdminModulePromises.delete(mod);
        }
      }
    });
    for (const mod of missingModules) {
      inFlightAdminModulePromises.set(mod, missingTask);
    }
  }

  const promisesToAwait = Array.from(reusedPromises);
  if (missingTask) promisesToAwait.push(missingTask);

  const settled = await Promise.all(promisesToAwait);
  return mergeAdminSyncResults(settled);
}

// ============================================================================
// SINCRONIZACIÓN SELECTIVA CENTRALIZADA PARA MÓDULOS GENERALES (MEMORIA + IDB)
// ============================================================================

export function createEmptyGeneralMemoryData(): GeneralMemoryData {
  return {
    records: [],
    options: {
      inventario: [...DEFAULT_OPTIONS.inventario],
      caja: [...DEFAULT_OPTIONS.caja],
      compra: [...DEFAULT_OPTIONS.compra],
    },
    optionsLoadedFromServer: false,
    versiones: {},
    moduleCounts: {},
    lastSyncedAt: null,
    hasHydratedCache: false,
  };
}

export const GENERAL_FRESH_TTL_MS = 35_000;

let generalMemoryState: GeneralMemoryData = createEmptyGeneralMemoryData();
let generalSnapshotsCache: Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>> = {};
const inFlightGeneralModulePromises = new Map<GeneralSyncModule, Promise<GeneralSyncResult>>();
const pendingGeneralWaiters = new Map<GeneralSyncModule, Promise<GeneralSyncResult>>();
const activeGeneralControllers = new Set<AbortController>();
let generalLastSyncAttemptAt = 0;

export function getGeneralMemoryData(): GeneralMemoryData {
  return generalMemoryState;
}

export function isGeneralCacheFresh(maxAgeMs = GENERAL_FRESH_TTL_MS): boolean {
  if (!generalLastSyncAttemptAt || generalMemoryState.records.length === 0) return false;
  return Date.now() - generalLastSyncAttemptAt < maxAgeMs;
}

export function clearGeneralMemory(): void {
  activeGeneralControllers.forEach((ctrl) => {
    try {
      ctrl.abort();
    } catch {
      // Ignorar errores al abortar
    }
  });
  activeGeneralControllers.clear();
  inFlightGeneralModulePromises.clear();
  pendingGeneralWaiters.clear();
  generalLastSyncAttemptAt = 0;
  generalSnapshotsCache = {};
  generalMemoryState = createEmptyGeneralMemoryData();
}

export interface GeneralSyncResult {
  success: boolean;
  state: GeneralSyncState;
  data: GeneralMemoryData;
  updatedModules: GeneralSyncModule[];
  offline?: boolean;
  error?: string;
}

function buildGeneralSyncState(
  records: Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>>,
  lastSyncedAt: string | null
): GeneralSyncState {
  const versiones: SyncVersionsMap<GeneralSyncModule> = {};
  const moduleCounts: Partial<Record<GeneralSyncModule, number>> = {};

  for (const mod of GENERAL_SYNC_MODULES) {
    const rec = records[mod];
    if (rec) {
      if (rec.version !== null && rec.version !== undefined) {
        versiones[mod] = rec.version;
      }
      moduleCounts[mod] = Array.isArray(rec.snapshot?.filas) ? rec.snapshot.filas.length : 0;
    }
  }

  return {
    versiones,
    lastSyncedAt,
    moduleCounts,
  };
}

function buildGeneralMemoryFromSnapshots(
  snapshots: Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>>,
  lastSyncedAt: string | null,
  options: BackendOptions,
  optionsLoadedFromServer: boolean,
  hasHydratedCache: boolean
): GeneralMemoryData {
  const syncState = buildGeneralSyncState(snapshots, lastSyncedAt);
  return {
    records: generalSnapshotsToRegistroItems(snapshots),
    options,
    optionsLoadedFromServer,
    versiones: syncState.versiones,
    moduleCounts: syncState.moduleCounts,
    lastSyncedAt: syncState.lastSyncedAt,
    hasHydratedCache,
  };
}

export async function hydrateGeneralMemoryFromIDB(): Promise<{
  state: GeneralSyncState;
  data: GeneralMemoryData;
}> {
  const { records, lastSyncedAt, options } = await readAllGeneralModulesFromIDB();
  generalSnapshotsCache = records;

  const resolvedOptions =
    options ||
    (generalMemoryState.optionsLoadedFromServer
      ? generalMemoryState.options
      : createEmptyGeneralMemoryData().options);

  generalMemoryState = buildGeneralMemoryFromSnapshots(
    records,
    lastSyncedAt,
    resolvedOptions,
    generalMemoryState.optionsLoadedFromServer,
    Object.keys(records).length > 0 || options !== null
  );

  return {
    state: buildGeneralSyncState(records, lastSyncedAt),
    data: generalMemoryState,
  };
}

export async function getCachedGeneralSyncState(): Promise<GeneralSyncState> {
  const { records, lastSyncedAt } = await readAllGeneralModulesFromIDB();
  return buildGeneralSyncState(records, lastSyncedAt);
}

/**
 * Reconcilia de inmediato una fila editada dentro de la caché en memoria e IndexedDB
 * reemplazando la fila original por su número real en Sheets (nunca duplica).
 */
export async function reconcileEditedGeneralRecordLocally(
  hoja: string,
  row: number,
  newValores: (string | number)[]
): Promise<{ state: GeneralSyncState; data: GeneralMemoryData }> {
  const updatedRecords = updateSnapshotRowInRecords(
    generalSnapshotsCache,
    hoja,
    row,
    newValores
  );
  generalSnapshotsCache = updatedRecords;
  const syncedAt = generalMemoryState.lastSyncedAt || new Date().toISOString();
  generalMemoryState = buildGeneralMemoryFromSnapshots(
    updatedRecords,
    syncedAt,
    generalMemoryState.options,
    generalMemoryState.optionsLoadedFromServer,
    true
  );
  await writeGeneralModulesToIDB(updatedRecords, syncedAt);
  return {
    state: buildGeneralSyncState(updatedRecords, syncedAt),
    data: generalMemoryState,
  };
}

/**
 * Remueve localmente una fila eliminada antes de ejecutar la resincronización completa
 * del módulo afectado para actualizar los `numerosFila`.
 */
export async function reconcileDeletedGeneralRecordLocally(
  hoja: string,
  row: number
): Promise<{ state: GeneralSyncState; data: GeneralMemoryData }> {
  const updatedRecords = removeSnapshotRowInRecords(generalSnapshotsCache, hoja, row);
  generalSnapshotsCache = updatedRecords;
  const syncedAt = generalMemoryState.lastSyncedAt || new Date().toISOString();
  generalMemoryState = buildGeneralMemoryFromSnapshots(
    updatedRecords,
    syncedAt,
    generalMemoryState.options,
    generalMemoryState.optionsLoadedFromServer,
    true
  );
  await writeGeneralModulesToIDB(updatedRecords, syncedAt);
  return {
    state: buildGeneralSyncState(updatedRecords, syncedAt),
    data: generalMemoryState,
  };
}

async function runSingleGeneralSync(
  token: string,
  modules: GeneralSyncModule[] = GENERAL_SYNC_MODULES,
  options?: {
    forceModules?: GeneralSyncModule[];
    fetchOptions?: boolean;
  }
): Promise<GeneralSyncResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (!generalMemoryState.hasHydratedCache) {
      await hydrateGeneralMemoryFromIDB();
    }
    return {
      success: false,
      state: buildGeneralSyncState(generalSnapshotsCache, generalMemoryState.lastSyncedAt),
      data: generalMemoryState,
      updatedModules: [],
      offline: true,
      error: 'Sin conexión a Internet.',
    };
  }

  const controller = new AbortController();
  activeGeneralControllers.add(controller);

  try {
    let existingRecords = generalSnapshotsCache;
    let prevSyncedAt = generalMemoryState.lastSyncedAt;
    let currentOptions = generalMemoryState.options;

    if (!generalMemoryState.hasHydratedCache || Object.keys(existingRecords).length === 0) {
      const idbData = await readAllGeneralModulesFromIDB();
      existingRecords = idbData.records;
      prevSyncedAt = idbData.lastSyncedAt;
      if (idbData.options && !generalMemoryState.optionsLoadedFromServer) {
        currentOptions = idbData.options;
      }
      generalSnapshotsCache = existingRecords;
      if (Object.keys(existingRecords).length > 0 || idbData.options) {
        generalMemoryState = buildGeneralMemoryFromSnapshots(
          existingRecords,
          prevSyncedAt,
          currentOptions,
          generalMemoryState.optionsLoadedFromServer,
          true
        );
      }
    }

    const knownVersions = buildKnownGeneralVersions(existingRecords);
    if (options?.forceModules && options.forceModules.length > 0) {
      for (const forced of options.forceModules) {
        delete knownVersions[forced];
      }
    }

    const shouldFetchOptions =
      Boolean(options?.fetchOptions) || !generalMemoryState.optionsLoadedFromServer;

    const [res, optsRes] = await Promise.all([
      syncGeneralModules(
        token,
        {
          Modulos: modules,
          Versiones: knownVersions,
        },
        controller.signal
      ),
      shouldFetchOptions
        ? getOptionsWithStatus(token)
        : Promise.resolve<{ options: BackendOptions; fromServer: boolean } | null>(null),
    ]);

    let nextOptions = generalMemoryState.options;
    let nextOptionsLoadedFromServer = generalMemoryState.optionsLoadedFromServer;

    if (optsRes && optsRes.fromServer) {
      nextOptions = optsRes.options;
      nextOptionsLoadedFromServer = true;
      void writeBackendOptionsToIDB(optsRes.options);
    }

    if (!res.success || !res.data) {
      const isOffline =
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        Boolean(res.error?.toLowerCase().includes('sin conexión'));

      if (optsRes && optsRes.fromServer) {
        generalMemoryState = {
          ...generalMemoryState,
          options: nextOptions,
          optionsLoadedFromServer: true,
        };
      }

      return {
        success: false,
        state: buildGeneralSyncState(generalSnapshotsCache, generalMemoryState.lastSyncedAt),
        data: generalMemoryState,
        updatedModules: [],
        offline: isOffline,
        error: res.error || 'No se pudo sincronizar la caché general.',
      };
    }

    const syncTimestamp = res.data.Fecha || new Date().toISOString();
    const latestRecords: Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>> = {
      ...generalSnapshotsCache,
    };
    const updatedModules: GeneralSyncModule[] = [];
    const incomingModulos = res.data.Modulos || {};
    const incomingVersiones = res.data.Versiones || {};

    for (const mod of modules) {
      const incomingSnapshot = incomingModulos[mod];
      const nextVersion =
        incomingVersiones[mod] !== undefined
          ? incomingVersiones[mod]
          : latestRecords[mod]?.version ?? null;

      if (
        incomingSnapshot &&
        Array.isArray(incomingSnapshot.encabezados) &&
        Array.isArray(incomingSnapshot.filas)
      ) {
        const normalizedSnapshot: SyncSnapshot = {
          encabezados: incomingSnapshot.encabezados,
          filas: incomingSnapshot.filas,
          numerosFila:
            Array.isArray(incomingSnapshot.numerosFila) &&
            incomingSnapshot.numerosFila.length === incomingSnapshot.filas.length
              ? incomingSnapshot.numerosFila.map((n) => Number(n))
              : incomingSnapshot.filas.map((_, idx) => idx + 2),
        };
        latestRecords[mod] = {
          module: mod,
          version: nextVersion ?? null,
          snapshot: normalizedSnapshot,
          updatedAt: syncTimestamp,
        };
        updatedModules.push(mod);
      } else if (latestRecords[mod]) {
        latestRecords[mod] = {
          ...latestRecords[mod]!,
          version: nextVersion ?? null,
          updatedAt: syncTimestamp,
        };
      }
    }

    generalSnapshotsCache = latestRecords;
    generalLastSyncAttemptAt = Date.now();
    generalMemoryState = buildGeneralMemoryFromSnapshots(
      latestRecords,
      syncTimestamp,
      nextOptions,
      nextOptionsLoadedFromServer,
      true
    );

    await writeGeneralModulesToIDB(latestRecords, syncTimestamp);

    return {
      success: true,
      state: buildGeneralSyncState(latestRecords, syncTimestamp),
      data: generalMemoryState,
      updatedModules,
    };
  } catch (err: unknown) {
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return {
      success: false,
      state: buildGeneralSyncState(generalSnapshotsCache, generalMemoryState.lastSyncedAt),
      data: generalMemoryState,
      updatedModules: [],
      offline: isOffline,
      error: isOffline
        ? 'Sin conexión a Internet.'
        : err instanceof Error
          ? err.message
          : 'Error de sincronización general.',
    };
  } finally {
    activeGeneralControllers.delete(controller);
  }
}

function mergeGeneralSyncResults(results: GeneralSyncResult[]): GeneralSyncResult {
  if (results.length === 0) {
    return {
      success: true,
      state: buildGeneralSyncState(generalSnapshotsCache, generalMemoryState.lastSyncedAt),
      data: generalMemoryState,
      updatedModules: [],
    };
  }
  const updatedSet = new Set<GeneralSyncModule>();
  let anySuccess = false;
  let allSuccess = true;
  let firstError: string | undefined;
  let anyOffline = false;

  for (const r of results) {
    if (r.success) {
      anySuccess = true;
      r.updatedModules.forEach((m) => updatedSet.add(m));
    } else {
      allSuccess = false;
      if (!firstError && r.error) firstError = r.error;
      if (r.offline) anyOffline = true;
    }
  }

  return {
    success: allSuccess || anySuccess,
    state: buildGeneralSyncState(generalSnapshotsCache, generalMemoryState.lastSyncedAt),
    data: generalMemoryState,
    updatedModules: Array.from(updatedSet),
    offline: !anySuccess && anyOffline,
    error: !allSuccess ? firstError : undefined,
  };
}

/**
 * Sincroniza de forma selectiva y centralizada los 5 módulos generales contra Google Sheets
 * con deduplicación por módulo y coalescencia post-mutación.
 */
export async function syncGeneralData(
  token: string,
  modules: GeneralSyncModule[] = GENERAL_SYNC_MODULES,
  options?: {
    forceModules?: GeneralSyncModule[];
    waitForInFlight?: boolean;
    fetchOptions?: boolean;
  }
): Promise<GeneralSyncResult> {
  const uniqueModules = Array.from(new Set(modules));
  if (uniqueModules.length === 0) {
    return {
      success: true,
      state: buildGeneralSyncState(generalSnapshotsCache, generalMemoryState.lastSyncedAt),
      data: generalMemoryState,
      updatedModules: [],
    };
  }

  if (options?.waitForInFlight) {
    const overlapping = new Set<Promise<GeneralSyncResult>>();
    for (const mod of uniqueModules) {
      const active = inFlightGeneralModulePromises.get(mod) || pendingGeneralWaiters.get(mod);
      if (active) overlapping.add(active);
    }

    if (overlapping.size > 0) {
      let followUp!: Promise<GeneralSyncResult>;
      followUp = (async () => {
        try {
          await Promise.allSettled(Array.from(overlapping));
        } finally {
          for (const mod of uniqueModules) {
            if (pendingGeneralWaiters.get(mod) === followUp) {
              pendingGeneralWaiters.delete(mod);
            }
          }
        }
        return syncGeneralData(token, uniqueModules, {
          forceModules: options.forceModules,
          fetchOptions: options.fetchOptions,
          waitForInFlight: false,
        });
      })();

      for (const mod of uniqueModules) {
        pendingGeneralWaiters.set(mod, followUp);
      }
      return followUp;
    }
  }

  const forcedSet = new Set(options?.forceModules || []);
  const reusedPromises = new Set<Promise<GeneralSyncResult>>();
  const missingModules: GeneralSyncModule[] = [];

  for (const mod of uniqueModules) {
    const active = inFlightGeneralModulePromises.get(mod);
    if (active && !forcedSet.has(mod)) {
      reusedPromises.add(active);
    } else if (active && forcedSet.has(mod)) {
      // Si el caller fuerza sincronización fresca de un módulo actualmente en vuelo, esperar primero
      return syncGeneralData(token, uniqueModules, { ...options, waitForInFlight: true });
    } else {
      missingModules.push(mod);
    }
  }

  let missingTask: Promise<GeneralSyncResult> | null = null;
  if (missingModules.length > 0) {
    missingTask = runSingleGeneralSync(token, missingModules, options).finally(() => {
      for (const mod of missingModules) {
        if (inFlightGeneralModulePromises.get(mod) === missingTask) {
          inFlightGeneralModulePromises.delete(mod);
        }
      }
    });
    for (const mod of missingModules) {
      inFlightGeneralModulePromises.set(mod, missingTask);
    }
  }

  const promisesToAwait = Array.from(reusedPromises);
  if (missingTask) promisesToAwait.push(missingTask);

  const settled = await Promise.all(promisesToAwait);
  return mergeGeneralSyncResults(settled);
}

export async function resetGeneralCache(): Promise<void> {
  clearGeneralMemory();
  await clearGeneralCacheIDB();
}

// ============================================================================
// VERIFICACIÓN EN SERVIDOR TRAS TIMEOUT O CONEXIÓN INTERRUMPIDA EN ESCRITURAS
// (Evita duplicar operaciones si Google Sheets sí procesó la escritura)
// ============================================================================

export interface WriteVerificationOutcome {
  status: 'persisted' | 'not_persisted' | 'unverified';
  data?: AdminMemoryData | GeneralMemoryData;
  authInvalid?: boolean;
  error?: string;
}

export async function verifyGeneralWriteOutcome(params: {
  token: string;
  hoja: string;
  mode: 'create' | 'edit' | 'delete';
  row?: number;
  expectedFechaISO?: string;
  expectedProducto?: string;
  expectedDetalle?: string;
  expectedMonto?: number;
  expectedRawValores?: (string | number)[];
}): Promise<WriteVerificationOutcome> {
  const mod = GENERAL_SHEET_TO_SYNC_MODULE[params.hoja];
  if (!mod) {
    return { status: 'unverified', error: 'Módulo desconocido para verificación.' };
  }

  const prevSnapshotCount = (generalSnapshotsCache[mod]?.snapshot?.filas || []).length;
  const syncRes = await syncGeneralData(params.token, [mod], {
    forceModules: [mod],
    waitForInFlight: true,
  });

  if (!syncRes.success) {
    return { status: 'unverified', error: syncRes.error };
  }

  const modRecords = syncRes.data.records.filter((r) => r.hoja === params.hoja);

  if (params.mode === 'create') {
    const targetIso = params.expectedFechaISO ? toCalendarISO(params.expectedFechaISO) : '';
    const normProd = (params.expectedProducto || '').trim().toLowerCase();
    const normDet = (params.expectedDetalle || '').trim().toLowerCase();
    const targetMonto = params.expectedMonto ?? 0;

    const matched = modRecords.some((r) => {
      const rIso = toCalendarISO(r.fecha);
      if (targetIso && rIso !== targetIso) return false;
      if (Math.abs((r.monto || 0) - targetMonto) > 0.01) return false;
      const rProd = (r.producto || '').trim().toLowerCase();
      const rDet = (r.detalle || '').trim().toLowerCase();
      if (normProd && rProd !== normProd) return false;
      if (normDet && rDet !== normDet && params.hoja !== 'Bonificaciones') return false;
      return true;
    });

    const newSnapshotCount = (generalSnapshotsCache[mod]?.snapshot?.filas || []).length;
    const countCheck = prevSnapshotCount > 0 ? newSnapshotCount > prevSnapshotCount : true;
    if (matched && countCheck) {
      return { status: 'persisted', data: syncRes.data };
    }
    return { status: 'not_persisted', data: syncRes.data };
  }

  if (params.mode === 'edit' && params.row) {
    const rowRecord = modRecords.find((r) => r.row === params.row);
    if (!rowRecord) return { status: 'not_persisted', data: syncRes.data };
    if (params.expectedRawValores && rowRecord.rawValores) {
      const same = params.expectedRawValores.every((val, idx) => {
        const current = rowRecord.rawValores?.[idx];
        if (typeof val === 'number') {
          return Math.abs(Number(current ?? 0) - val) <= 0.01;
        }
        return String(current ?? '').trim() === String(val ?? '').trim();
      });
      return { status: same ? 'persisted' : 'not_persisted', data: syncRes.data };
    }
    return { status: 'not_persisted', data: syncRes.data };
  }

  if (params.mode === 'delete' && params.row) {
    const rowRecord = modRecords.find((r) => r.row === params.row);
    if (!rowRecord) {
      return { status: 'persisted', data: syncRes.data };
    }
    if (params.expectedRawValores && rowRecord.rawValores) {
      const stillOriginal = params.expectedRawValores.every(
        (val, idx) => String(rowRecord.rawValores?.[idx] ?? '').trim() === String(val ?? '').trim()
      );
      return { status: stillOriginal ? 'not_persisted' : 'persisted', data: syncRes.data };
    }
    return { status: 'not_persisted', data: syncRes.data };
  }

  return { status: 'unverified' };
}

export async function verifyAdminWriteOutcome(params: {
  token: string;
  adminKey: string;
  modules: AdminSyncModule[];
  check: (data: AdminMemoryData) => boolean;
}): Promise<WriteVerificationOutcome> {
  const syncRes = await syncAdminData(params.token, params.adminKey, params.modules, {
    waitForInFlight: true,
  });

  if (!syncRes.success) {
    return {
      status: 'unverified',
      authInvalid: syncRes.authInvalid,
      error: syncRes.error,
    };
  }

  return {
    status: params.check(syncRes.data) ? 'persisted' : 'not_persisted',
    data: syncRes.data,
  };
}
