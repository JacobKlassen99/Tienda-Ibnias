import {
  AdminSyncModule,
  CompararVentasResponseData,
  ReporteDeudasResponseData,
  ReporteGeneralResponseData,
  ReportePeriodoPayload,
  ReporteSueldosCriterio,
  ReporteSueldosResponseData,
  ResumenVentasResponseData,
} from '../types';
import {
  adminReportesDeudas,
  adminReportesGeneral,
  adminReportesSueldos,
  adminVentasComparar,
  adminVentasResumen,
  isAdminAuthError,
} from '../api';

// ============================================================================
// CACHÉ COMPARTIDA EN MEMORIA PARA REPORTES ADMINISTRATIVOS Y REGISTRO GENERAL
// (Vive durante toda la sesión administrativa autorizada; NUNCA se guarda en
// localStorage/sessionStorage/IndexedDB y se limpia al bloquear o cerrar sesión)
// ============================================================================

export type ReporteDeudasQueryPayload = ReportePeriodoPayload & { AcreedorID?: string };
export type ReporteSueldosQueryPayload = ReportePeriodoPayload & {
  TrabajadorID?: string;
  Criterio?: ReporteSueldosCriterio;
};
export type VentasResumenQueryPayload = { Anio?: number; Desde?: string; Hasta?: string };
export type VentasCompararQueryPayload = { Anio: number; AnioAnterior: number };

interface CacheEntry<T, P> {
  key: string;
  payload: P;
  data: T;
  fetchedAt: number;
  dirty?: boolean;
}

export interface CachedReportResult<T> {
  success: boolean;
  data?: T;
  fromCache?: boolean;
  stale?: boolean;
  authInvalid?: boolean;
  error?: string;
}

let cacheEpoch = 0;

const generalCache = new Map<string, CacheEntry<ReporteGeneralResponseData, ReportePeriodoPayload>>();
const deudasCache = new Map<string, CacheEntry<ReporteDeudasResponseData, ReporteDeudasQueryPayload>>();
const sueldosCache = new Map<string, CacheEntry<ReporteSueldosResponseData, ReporteSueldosQueryPayload>>();
const ventasResumenCache = new Map<
  string,
  CacheEntry<ResumenVentasResponseData, VentasResumenQueryPayload>
>();
const ventasCompararCache = new Map<
  string,
  CacheEntry<CompararVentasResponseData, VentasCompararQueryPayload>
>();

const inFlightRequests = new Map<string, Promise<CachedReportResult<unknown>>>();
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignorar errores de suscriptores individuales
    }
  });
}

export function subscribeAdminReportsCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAdminReportsCacheEpoch(): number {
  return cacheEpoch;
}

/**
 * Limpia completamente todos los reportes y consultas en memoria.
 * Se invoca automáticamente al bloquear Administración o cerrar sesión.
 */
export function clearAdminReportsCache(): void {
  cacheEpoch += 1;
  generalCache.clear();
  deudasCache.clear();
  sueldosCache.clear();
  ventasResumenCache.clear();
  ventasCompararCache.clear();
  inFlightRequests.clear();
  notifyListeners();
}

// ============================================================================
// CLAVES CANÓNICAS POR FILTRO
// ============================================================================

function periodKeyPart(payload: ReportePeriodoPayload): string {
  if (payload.Desde || payload.Hasta) {
    return `rango:${payload.Desde || ''}..${payload.Hasta || ''}`;
  }
  if (payload.Anio && payload.Mes) {
    return `mes:${payload.Anio}-${String(payload.Mes).padStart(2, '0')}`;
  }
  return `anio:${payload.Anio || ''}`;
}

export function buildGeneralReportKey(payload: ReportePeriodoPayload): string {
  return `general|${periodKeyPart(payload)}`;
}

export function buildDeudasReportKey(payload: ReporteDeudasQueryPayload): string {
  return `deudas|${periodKeyPart(payload)}|acr:${payload.AcreedorID || ''}`;
}

export function buildSueldosReportKey(payload: ReporteSueldosQueryPayload): string {
  return `sueldos|${periodKeyPart(payload)}|trab:${payload.TrabajadorID || ''}|crit:${
    payload.Criterio || 'PAGADO'
  }`;
}

export function buildVentasResumenKey(payload: VentasResumenQueryPayload): string {
  if (payload.Desde || payload.Hasta) {
    return `vres|rango:${payload.Desde || ''}..${payload.Hasta || ''}`;
  }
  return `vres|anio:${payload.Anio || ''}`;
}

export function buildVentasCompararKey(payload: VentasCompararQueryPayload): string {
  return `vcmp|${payload.Anio}vs${payload.AnioAnterior}`;
}

// ============================================================================
// LECTURA SINCRÓNICA (SIN PARPADEO NI CEROS TEMPORALES)
// ============================================================================

export function getCachedReporteGeneral(
  payload: ReportePeriodoPayload
): ReporteGeneralResponseData | null {
  return generalCache.get(buildGeneralReportKey(payload))?.data ?? null;
}

export function getCachedReporteDeudas(
  payload: ReporteDeudasQueryPayload
): ReporteDeudasResponseData | null {
  return deudasCache.get(buildDeudasReportKey(payload))?.data ?? null;
}

export function getCachedReporteSueldos(
  payload: ReporteSueldosQueryPayload
): ReporteSueldosResponseData | null {
  return sueldosCache.get(buildSueldosReportKey(payload))?.data ?? null;
}

export function getCachedVentasResumen(
  payload: VentasResumenQueryPayload
): ResumenVentasResponseData | null {
  return ventasResumenCache.get(buildVentasResumenKey(payload))?.data ?? null;
}

export function getCachedVentasComparar(
  payload: VentasCompararQueryPayload
): CompararVentasResponseData | null {
  return ventasCompararCache.get(buildVentasCompararKey(payload))?.data ?? null;
}

export function isCachedReportDirty(key: string): boolean {
  return Boolean(
    generalCache.get(key)?.dirty ||
      deudasCache.get(key)?.dirty ||
      sueldosCache.get(key)?.dirty ||
      ventasResumenCache.get(key)?.dirty ||
      ventasCompararCache.get(key)?.dirty
  );
}

/**
 * Marca como desactualizados únicamente los reportes afectados por los módulos modificados,
 * SIN borrar los datos previos en caché (Stale-While-Revalidate).
 * Los datos siguen mostrándose al instante y se revalidan en segundo plano al abrir la pantalla.
 */
export function invalidateAdminReportsCacheForModules(modules: AdminSyncModule[]): void {
  if (!modules || modules.length === 0) return;

  const modSet = new Set(modules);
  const affectsDeudas =
    modSet.has('acreedores') ||
    modSet.has('deudas') ||
    modSet.has('planes_pago') ||
    modSet.has('pagos_deudas');
  const affectsSueldos =
    modSet.has('trabajadores') ||
    modSet.has('planillas') ||
    modSet.has('planillas_detalle');
  const affectsVentas = modSet.has('ventas_mensuales');

  let changed = false;

  if (affectsDeudas) {
    deudasCache.forEach((entry) => {
      entry.dirty = true;
      changed = true;
    });
  }
  if (affectsSueldos) {
    sueldosCache.forEach((entry) => {
      entry.dirty = true;
      changed = true;
    });
  }
  if (affectsVentas) {
    ventasResumenCache.forEach((entry) => {
      entry.dirty = true;
      changed = true;
    });
    ventasCompararCache.forEach((entry) => {
      entry.dirty = true;
      changed = true;
    });
  }
  if (affectsDeudas || affectsSueldos || affectsVentas) {
    generalCache.forEach((entry) => {
      entry.dirty = true;
      changed = true;
    });
  }

  if (changed) {
    notifyListeners();
  }
}

export function isReportRequestInFlight(cacheKey: string): boolean {
  return inFlightRequests.has(cacheKey) || inFlightRequests.has(`${cacheKey}::refresh`);
}

// ============================================================================
// CONSULTAS CON DEDUPLICACIÓN Y ACTUALIZACIÓN EN SEGUNDO PLANO
// ============================================================================

async function runCachedFetch<T, P>(params: {
  key: string;
  payload: P;
  cache: Map<string, CacheEntry<T, P>>;
  forceRefresh?: boolean;
  fetcher: () => Promise<{ success: boolean; data?: T; error?: string }>;
}): Promise<CachedReportResult<T>> {
  const { key, payload, cache, forceRefresh, fetcher } = params;

  const existing = cache.get(key);
  if (!forceRefresh && existing && !existing.dirty) {
    return { success: true, data: existing.data, fromCache: true };
  }

  const inflightKey = forceRefresh ? `${key}::refresh` : key;
  const activePromise =
    inFlightRequests.get(inflightKey) || (!forceRefresh ? inFlightRequests.get(`${key}::refresh`) : undefined);
  if (activePromise) {
    return activePromise as Promise<CachedReportResult<T>>;
  }

  const requestEpoch = cacheEpoch;
  const task: Promise<CachedReportResult<T>> = (async () => {
    try {
      const res = await fetcher();
      if (requestEpoch !== cacheEpoch) {
        return { success: false, stale: true };
      }
      if (!res.success || !res.data) {
        const authInvalid = isAdminAuthError(res.error);
        return {
          success: false,
          authInvalid,
          error: res.error || 'No se pudo cargar el reporte administrativo.',
        };
      }
      cache.set(key, {
        key,
        payload,
        data: res.data,
        fetchedAt: Date.now(),
        dirty: false,
      });
      notifyListeners();
      return { success: true, data: res.data, fromCache: false };
    } catch (err: unknown) {
      if (requestEpoch !== cacheEpoch) {
        return { success: false, stale: true };
      }
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Error de red al consultar reporte.',
      };
    }
  })().finally(() => {
    if (inFlightRequests.get(inflightKey) === task) {
      inFlightRequests.delete(inflightKey);
    }
  });

  inFlightRequests.set(inflightKey, task as Promise<CachedReportResult<unknown>>);
  return task;
}

export function fetchCachedReporteGeneral(
  token: string,
  adminKey: string,
  payload: ReportePeriodoPayload,
  options?: { forceRefresh?: boolean }
): Promise<CachedReportResult<ReporteGeneralResponseData>> {
  return runCachedFetch({
    key: buildGeneralReportKey(payload),
    payload,
    cache: generalCache,
    forceRefresh: options?.forceRefresh,
    fetcher: () => adminReportesGeneral(token, adminKey, payload),
  });
}

export function fetchCachedReporteDeudas(
  token: string,
  adminKey: string,
  payload: ReporteDeudasQueryPayload,
  options?: { forceRefresh?: boolean }
): Promise<CachedReportResult<ReporteDeudasResponseData>> {
  return runCachedFetch({
    key: buildDeudasReportKey(payload),
    payload,
    cache: deudasCache,
    forceRefresh: options?.forceRefresh,
    fetcher: () => adminReportesDeudas(token, adminKey, payload),
  });
}

export function fetchCachedReporteSueldos(
  token: string,
  adminKey: string,
  payload: ReporteSueldosQueryPayload,
  options?: { forceRefresh?: boolean }
): Promise<CachedReportResult<ReporteSueldosResponseData>> {
  return runCachedFetch({
    key: buildSueldosReportKey(payload),
    payload,
    cache: sueldosCache,
    forceRefresh: options?.forceRefresh,
    fetcher: () => adminReportesSueldos(token, adminKey, payload),
  });
}

export function fetchCachedVentasResumen(
  token: string,
  adminKey: string,
  payload: VentasResumenQueryPayload,
  options?: { forceRefresh?: boolean }
): Promise<CachedReportResult<ResumenVentasResponseData>> {
  return runCachedFetch({
    key: buildVentasResumenKey(payload),
    payload,
    cache: ventasResumenCache,
    forceRefresh: options?.forceRefresh,
    fetcher: () => adminVentasResumen(token, adminKey, payload),
  });
}

export function fetchCachedVentasComparar(
  token: string,
  adminKey: string,
  payload: VentasCompararQueryPayload,
  options?: { forceRefresh?: boolean }
): Promise<CachedReportResult<CompararVentasResponseData>> {
  return runCachedFetch({
    key: buildVentasCompararKey(payload),
    payload,
    cache: ventasCompararCache,
    forceRefresh: options?.forceRefresh,
    fetcher: () => adminVentasComparar(token, adminKey, payload),
  });
}

// ============================================================================
// PRECARGA INICIAL Y ACTUALIZACIÓN SELECTIVA EN SEGUNDO PLANO
// ============================================================================

/**
 * Precarga en paralelo los reportes administrativos predeterminados al desbloquear
 * Administración (Registro general del año actual, Reporte general del mes actual,
 * Reporte de cuentas por pagar del mes actual, Reporte de sueldos del mes actual,
 * Resumen anual y Comparación anual de ventas).
 */
export async function preloadDefaultAdminReports(
  token: string,
  adminKey: string,
  nowDate: Date = new Date()
): Promise<void> {
  if (!token || !adminKey) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const year = nowDate.getFullYear();
  const month = nowDate.getMonth() + 1;

  await Promise.allSettled([
    // Registro general (default en Cuentas por pagar: año actual)
    fetchCachedReporteDeudas(token, adminKey, { Anio: year }),
    // Reportes administrativos (default: mes actual)
    fetchCachedReporteGeneral(token, adminKey, { Anio: year, Mes: month }),
    fetchCachedReporteDeudas(token, adminKey, { Anio: year, Mes: month }),
    fetchCachedReporteSueldos(token, adminKey, {
      Anio: year,
      Mes: month,
      Criterio: 'PAGADO',
    }),
    // Ventas y utilidades (default: año actual + comparación con año anterior)
    fetchCachedVentasResumen(token, adminKey, { Anio: year }),
    fetchCachedVentasComparar(token, adminKey, { Anio: year, AnioAnterior: year - 1 }),
  ]);
}

/**
 * Actualiza en segundo plano únicamente los reportes en caché afectados por los
 * módulos modificados, conservando visibles los datos previos hasta recibir la
 * respuesta actualizada (sin borrar datos ni mostrar ceros temporales).
 */
export async function refreshAffectedAdminReports(
  modules: AdminSyncModule[],
  token: string,
  adminKey: string
): Promise<void> {
  if (!token || !adminKey || modules.length === 0) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const modSet = new Set(modules);
  const affectsDeudas =
    modSet.has('acreedores') ||
    modSet.has('deudas') ||
    modSet.has('planes_pago') ||
    modSet.has('pagos_deudas');
  const affectsSueldos =
    modSet.has('trabajadores') ||
    modSet.has('planillas') ||
    modSet.has('planillas_detalle');
  const affectsVentas = modSet.has('ventas_mensuales');

  const tasks: Array<Promise<unknown>> = [];

  if (affectsDeudas) {
    deudasCache.forEach((entry) => {
      tasks.push(
        fetchCachedReporteDeudas(token, adminKey, entry.payload, { forceRefresh: true })
      );
    });
  }

  if (affectsSueldos) {
    sueldosCache.forEach((entry) => {
      tasks.push(
        fetchCachedReporteSueldos(token, adminKey, entry.payload, { forceRefresh: true })
      );
    });
  }

  if (affectsVentas) {
    ventasResumenCache.forEach((entry) => {
      tasks.push(
        fetchCachedVentasResumen(token, adminKey, entry.payload, { forceRefresh: true })
      );
    });
    ventasCompararCache.forEach((entry) => {
      tasks.push(
        fetchCachedVentasComparar(token, adminKey, entry.payload, { forceRefresh: true })
      );
    });
  }

  if (affectsDeudas || affectsSueldos || affectsVentas) {
    generalCache.forEach((entry) => {
      tasks.push(
        fetchCachedReporteGeneral(token, adminKey, entry.payload, { forceRefresh: true })
      );
    });
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}

export function getAdminReportsCacheStats(): {
  general: number;
  deudas: number;
  sueldos: number;
  ventasResumen: number;
  ventasComparar: number;
} {
  return {
    general: generalCache.size,
    deudas: deudasCache.size,
    sueldos: sueldosCache.size,
    ventasResumen: ventasResumenCache.size,
    ventasComparar: ventasCompararCache.size,
  };
}
