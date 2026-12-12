import {
  BackendOptions,
  ReportGastosResponse,
  ReportBonificacionesResponse,
  RegistroItem,
  RegistroOrigen,
  UserRole,
  PostApiResponse,
  AdminUnlockResponseData,
  AdminLockResponseData,
  GeneralSyncModule,
  AdminSyncModule,
  SyncRequestData,
  SyncResponseData,
  SyncSnapshot,
  AuthorizeRecordResponse,
  RecordOperation,
  RegisterFormType,
  GuardarAcreedorPayload,
  EliminarAcreedorPayload,
  CrearDeudaPayload,
  CrearDeudaResponseData,
  EditarDeudaPayload,
  EditarDeudaResponseData,
  EliminarDeudaPayload,
  PagarDeudaPayload,
  PagoExtraDeudaPayload,
  CambiarCuotaDeudaPayload,
  EditarPagoDeudaPayload,
  EliminarPagoDeudaPayload,
  ModificarImporteNormalPayload,
  EliminarPagoNormalPayload,
  PagarAcumuladoPayload,
  EditarPagoAcumuladoPayload,
  EliminarPagoAcumuladoPayload,
  GuardarTrabajadorPayload,
  EliminarTrabajadorPayload,
  GenerarPlanillaPayload,
  AgregarLineaPlanillaPayload,
  EditarLineaPlanillaPayload,
  EliminarLineaPlanillaPayload,
  PagarLineaPlanillaPayload,
  PagarLineaPlanillaResponseData,
  EditarPagoPlanillaPayload,
  AnularPagoPlanillaPayload,
  EliminarPlanillaPayload,
  EliminarPlanillaResponseData,
  CambiarEstadoPlanillaPayload,
  ConsultarPlanillaPayload,
  ConsultarPlanillaResponseData,
  GuardarVentaPayload,
  EliminarVentaPayload,
  ListarVentasPayload,
  ResumenVentasPayload,
  ResumenVentasResponseData,
  CompararVentasPayload,
  CompararVentasResponseData,
  VentaMensual,
  ReporteDeudasPayload,
  ReporteDeudasResponseData,
  ReporteSueldosPayload,
  ReporteSueldosResponseData,
  ReportePeriodoPayload,
  ReporteGeneralResponseData,
  CambiarEstadoCierrePayload,
  ContabilizarCierrePayload,
} from './types';
import { parseCalendarDate, toCalendarDMY } from './utils/calendarDate';

export const API_URL =
  'https://script.google.com/macros/s/AKfycbylpYv9EFutRv_kmbo0sohrmlMOXYZE7idpyMtLOT1QfEyfrE7iVcgQG5YGnklvxlyx/exec';

// Default options fallback if network fails
export const DEFAULT_OPTIONS: BackendOptions = {
  inventario: [
    'Para Clientes',
    'Material de Limpieza',
    'Uso propio',
    'Refrigerio',
    'Gastos Administrativos',
    'Mantenimiento Jardin',
    'Decoracion y Eventos',
    'Regalos',
    'Otros',
  ],
  caja: [
    'Para Clientes',
    'Material de Limpieza',
    'Uso propio',
    'CRE',
    'Gastos Administrativos',
    'Fletes',
    'Mantenimiento Jardin',
    'Decoracion y Eventos',
    'Regalos',
    'Otros',
  ],
  compra: ['Compra de Bienes', 'Construccion'],
};

export const SHEETS_CONFIG: {
  hoja: string;
  origen: RegistroOrigen;
}[] = [
  { hoja: 'Retiro de inventario', origen: 'Inventario' },
  { hoja: 'Gastos de Caja y Banco', origen: 'Efectivo y Banco' },
  { hoja: 'Vencidos', origen: 'Vencidos' },
  { hoja: 'Compra bienes y Construccion', origen: 'Compra bienes y Construccion' },
  { hoja: 'Bonificaciones', origen: 'Bonificaciones' },
];

export const GENERAL_SHEET_TO_SYNC_MODULE: Record<string, GeneralSyncModule> = {
  'Retiro de inventario': 'retiro_inventario',
  'Gastos de Caja y Banco': 'gastos_caja_banco',
  Vencidos: 'vencidos',
  'Compra bienes y Construccion': 'compra_bienes_construccion',
  Bonificaciones: 'bonificaciones',
};

export const REGISTER_FORM_TO_SYNC_MODULE: Record<RegisterFormType, GeneralSyncModule> = {
  inventario: 'retiro_inventario',
  caja_banco: 'gastos_caja_banco',
  vencidos: 'vencidos',
  compra: 'compra_bienes_construccion',
  bonificaciones: 'bonificaciones',
};

export interface SheetRowResponse {
  row: number;
  valores: (string | number)[];
}

export const MODULE_COLUMN_COUNTS: Record<string, number> = {
  'Retiro de inventario': 6,
  'Gastos de Caja y Banco': 4,
  Vencidos: 6,
  'Compra bienes y Construccion': 4,
  Bonificaciones: 3,
};

export function getModuleExpectedColumnCount(hoja: string): number {
  return MODULE_COLUMN_COUNTS[hoja] ?? 4;
}

export function roundMoney2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function toNumericCell(cell: unknown): number | null {
  if (typeof cell === 'number') {
    return Number.isFinite(cell) ? cell : null;
  }
  if (cell === null || cell === undefined) return null;
  const trimmed = String(cell).trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeCellValue(cell: unknown): string | number {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : 0;
  if (typeof cell === 'boolean') return String(cell);
  return String(cell);
}

/**
 * Transforma una fila de Google Sheets en un RegistroItem tipado y estructurado,
 * respetando el orden estricto de columnas del módulo, preservando fechas calendario
 * y conservando movimientos válidos con importe 0.
 */
export function parseSheetRow(
  hoja: string,
  origen: RegistroOrigen,
  row: number,
  valores: (string | number | boolean | null | undefined)[]
): RegistroItem | null {
  if (!valores || valores.length === 0) return null;
  if (!Number.isInteger(row) || row < 2) return null;

  const expectedCols = getModuleExpectedColumnCount(hoja);
  const slicedRaw = valores.slice(0, expectedCols).map(normalizeCellValue);

  const col0Str = String(slicedRaw[0] ?? '').trim();
  const col0Upper = col0Str.toUpperCase();
  if (
    !col0Str ||
    col0Upper === 'FECHA' ||
    col0Str === '31/12/1969' ||
    col0Upper === 'TOTAL' ||
    col0Upper === 'SUBTOTAL' ||
    col0Upper === 'SUMA'
  ) {
    return null;
  }

  // Excluir filas que no tengan una fecha calendario válida en la columna A
  // (filtra encabezados, filas vacías y filas pertenecientes solo a listas auxiliares)
  const parsedDate = parseCalendarDate(slicedRaw[0]);
  if (!parsedDate) {
    return null;
  }

  const hasContentBeyondDate = slicedRaw
    .slice(1)
    .some((cell) => String(cell ?? '').trim() !== '');
  if (!hasContentBeyondDate) {
    return null;
  }

  const fecha = toCalendarDMY(slicedRaw[0]) || col0Str;
  let producto = '';
  let detalle = '';
  let cantidad: number | undefined;
  let precio: number | undefined;
  let precioCompra: number | undefined;
  let precioVenta: number | undefined;
  let monto = 0;

  if (hoja === 'Retiro de inventario') {
    // [Fecha, Cantidad, Producto, Detalle, Precio, Total]
    const c1Num = toNumericCell(slicedRaw[1]);
    const c2Num = toNumericCell(slicedRaw[2]);

    if (c1Num !== null) {
      cantidad = c1Num;
      producto = String(slicedRaw[2] ?? '').trim();
    } else if (c2Num !== null) {
      producto = String(slicedRaw[1] ?? '').trim();
      cantidad = c2Num;
    } else {
      cantidad = 1;
      producto = String(slicedRaw[2] ?? '').trim();
    }

    detalle = String(slicedRaw[3] ?? '').trim();
    const c4Num = toNumericCell(slicedRaw[4]);
    const c5Num = toNumericCell(slicedRaw[5]);
    precio = c4Num !== null ? roundMoney2(c4Num) : 0;
    monto = c5Num !== null ? roundMoney2(c5Num) : roundMoney2((cantidad ?? 0) * precio);
  } else if (hoja === 'Gastos de Caja y Banco' || hoja === 'Compra bienes y Construccion') {
    // [Fecha, Producto, Detalle, Precio]
    producto = String(slicedRaw[1] ?? '').trim();
    detalle = String(slicedRaw[2] ?? '').trim();
    const c3Num = toNumericCell(slicedRaw[3]);
    const c2Num = toNumericCell(slicedRaw[2]);

    if (c3Num !== null) {
      precio = roundMoney2(c3Num);
      monto = precio;
    } else if (String(slicedRaw[3] ?? '').trim() === '' && c2Num !== null) {
      precio = roundMoney2(c2Num);
      monto = precio;
    } else {
      precio = 0;
      monto = 0;
    }

    if (!producto && detalle && c3Num !== null) {
      producto = detalle;
    }
  } else if (hoja === 'Vencidos') {
    // [Fecha, Cantidad, Producto, PrecioCompra, PrecioVenta, Pérdida]
    const c1Num = toNumericCell(slicedRaw[1]);
    const c2Num = toNumericCell(slicedRaw[2]);

    if (c1Num !== null) {
      cantidad = c1Num;
      producto = String(slicedRaw[2] ?? '').trim();
    } else if (c2Num !== null) {
      producto = String(slicedRaw[1] ?? '').trim();
      cantidad = c2Num;
    } else {
      cantidad = 1;
      producto = String(slicedRaw[2] ?? slicedRaw[1] ?? '').trim();
    }

    const c3Num = toNumericCell(slicedRaw[3]);
    const c4Num = toNumericCell(slicedRaw[4]);
    const c5Num = toNumericCell(slicedRaw[5]);

    precioCompra = c3Num !== null ? roundMoney2(c3Num) : 0;
    precioVenta = c4Num !== null ? roundMoney2(c4Num) : 0;
    detalle = 'Vencido';

    const computedPerdida = roundMoney2(Math.abs((precioCompra - precioVenta) * (cantidad ?? 0)));
    monto = c5Num !== null ? roundMoney2(Math.abs(c5Num)) : computedPerdida;
  } else if (hoja === 'Bonificaciones') {
    // [Fecha, Detalle, Monto]
    producto = String(slicedRaw[1] ?? '').trim();
    detalle = '';
    const c2Num = toNumericCell(slicedRaw[2]);
    const c1Num = toNumericCell(slicedRaw[1]);

    if (c2Num !== null) {
      monto = roundMoney2(Math.abs(c2Num));
    } else if (c1Num !== null && !producto.match(/[a-zA-ZáéíóúñÁÉÍÓÚÑ]/)) {
      monto = roundMoney2(Math.abs(c1Num));
      producto = 'Bonificación';
    } else {
      monto = 0;
    }
  } else {
    producto = String(slicedRaw[1] ?? '').trim();
    detalle = String(slicedRaw[2] ?? '').trim();
    const c3Num = toNumericCell(slicedRaw[3]);
    monto = c3Num !== null ? roundMoney2(c3Num) : 0;
  }

  if (!producto) {
    producto =
      hoja === 'Vencidos'
        ? 'Vencido'
        : hoja === 'Bonificaciones'
          ? 'Bonificación'
          : 'Sin descripción';
  }

  return {
    id: `${hoja}-${row}`,
    hoja,
    origen,
    row,
    fecha,
    producto,
    detalle,
    cantidad,
    precio,
    precioCompra,
    precioVenta,
    monto,
    rawValores: slicedRaw,
  };
}

interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  error?: string;
  token?: string;
  role?: UserRole;
  data?: T;
  row?: number;
  total?: number;
  perdida?: number;
  timedOut?: boolean;
  ambiguousWrite?: boolean;
  isNetworkError?: boolean;
  status?: number;
  [key: string]: unknown;
}

export const READ_TIMEOUT_MS = 18_000;
export const WRITE_TIMEOUT_MS = 35_000;
const READ_RETRY_DELAYS_MS = [350, 900];

const READ_POST_ACTIONS = new Set<string>([
  'sync',
  'admin.sync',
  'admin.cierres.listar',
  'admin.cierres.historial',
  'admin.planillas.consultar',
  'admin.ventas.listar',
  'admin.ventas.resumen',
  'admin.ventas.comparar',
  'admin.reportes.deudas',
  'admin.reportes.sueldos',
  'admin.reportes.general',
]);

const READ_GET_ACTIONS = new Set<string>(['ping', 'login', 'options', 'records', 'report']);

const inFlightWriteMap = new Map<string, Promise<unknown>>();

export function isReadPostAction(action: string): boolean {
  return READ_POST_ACTIONS.has(action);
}

export function isAmbiguousWriteResponse(
  res?: { success?: boolean; timedOut?: boolean; ambiguousWrite?: boolean } | null
): boolean {
  return Boolean(res && !res.success && (res.timedOut || res.ambiguousWrite));
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isRetryableHttpStatus(status?: number): boolean {
  return typeof status === 'number' && status >= 500 && status <= 599;
}

function waitMsWithSignal(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      resolve(false);
    };
    const timer = globalThis.setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function buildWriteKey(action: string, payload: unknown): string {
  try {
    return `${action}:${JSON.stringify(payload)}`;
  } catch {
    return `${action}:unserializable:${Date.now()}`;
  }
}

async function runDeduplicatedWrite<R>(key: string, runner: () => Promise<R>): Promise<R> {
  const existing = inFlightWriteMap.get(key) as Promise<R> | undefined;
  if (existing) {
    return existing;
  }
  const promise = runner().finally(() => {
    inFlightWriteMap.delete(key);
  });
  inFlightWriteMap.set(key, promise);
  return promise;
}

/**
 * Detecta si un error del backend corresponde a un mes cerrado (MES_CERRADO).
 */
export function isClosedMonthError(error?: string): boolean {
  if (!error) return false;
  return error.toUpperCase().includes('MES_CERRADO');
}

function isClosedMonthPasswordFailure(error?: string): boolean {
  if (!error) return false;
  if (isClosedMonthError(error)) return true;
  const norm = error
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    norm.includes('passwordcierre') ||
    norm.includes('contrasena') ||
    norm.includes('password') ||
    norm.includes('clave') ||
    norm.includes('mes cerrado')
  );
}

export interface ClosedMonthChallengeContext {
  action: string;
  error: string;
}

export type ClosedMonthChallengeHandler = (
  ctx: ClosedMonthChallengeContext,
  retryWithPassword: (passwordCierre: string) => Promise<{
    ok: boolean;
    error?: string;
  }>
) => Promise<boolean>;

export type ClosedMonthSuccessListener = (action: string) => void;

let closedMonthChallengeHandler: ClosedMonthChallengeHandler | null = null;
let closedMonthSuccessListener: ClosedMonthSuccessListener | null = null;

/**
 * Registra el manejador global de autorización excepcional para respuestas MES_CERRADO.
 * La contraseña ingresada nunca se persiste ni se reutiliza entre operaciones.
 */
export function registerClosedMonthInterceptor(
  handler: ClosedMonthChallengeHandler | null,
  onSuccess?: ClosedMonthSuccessListener | null
): () => void {
  closedMonthChallengeHandler = handler;
  closedMonthSuccessListener = onSuccess ?? null;
  return () => {
    if (closedMonthChallengeHandler === handler) {
      closedMonthChallengeHandler = null;
    }
    if (closedMonthSuccessListener === (onSuccess ?? null)) {
      closedMonthSuccessListener = null;
    }
  };
}

async function maybeHandleClosedMonthRetry<R extends { success: boolean; error?: string }>(params: {
  action: string;
  initialResponse: R;
  alreadyHasPassword: boolean;
  resendWithPassword: (passwordCierre: string) => Promise<R>;
}): Promise<R> {
  const { action, initialResponse, alreadyHasPassword, resendWithPassword } = params;
  if (
    alreadyHasPassword ||
    initialResponse.success ||
    !isClosedMonthError(initialResponse.error) ||
    action === 'admin.cierres.estado' ||
    !closedMonthChallengeHandler
  ) {
    return initialResponse;
  }

  let finalResponse: R | null = null;
  const completed = await closedMonthChallengeHandler(
    { action, error: initialResponse.error || 'MES_CERRADO' },
    async (passwordCierre: string) => {
      const retryRes = await resendWithPassword(passwordCierre.trim());
      if (retryRes.success) {
        finalResponse = retryRes;
        try {
          closedMonthSuccessListener?.(action);
        } catch {
          // Ignorar errores del listener de refresco
        }
        return { ok: true };
      }
      if (isClosedMonthPasswordFailure(retryRes.error)) {
        return {
          ok: false,
          error: retryRes.error || 'Contraseña de administrador incorrecta.',
        };
      }
      // Error de negocio distinto de la contraseña: cerrar modal y devolver al llamador
      finalResponse = retryRes;
      return { ok: true };
    }
  );

  if (completed && finalResponse) {
    return finalResponse;
  }

  return {
    ...initialResponse,
    success: false,
    error: 'Operación cancelada.',
  };
}

/**
 * Ejecuta una petición GET con timeout estricto y distinción entre lecturas (con reintento controlado)
 * y escrituras (sin reintento automático para evitar registros duplicados).
 */
async function executeGetRequest<T = unknown>(
  paramsData: Record<string, unknown>
): Promise<ApiResponse<T>> {
  const action = String(paramsData.action || '');
  const isRead = READ_GET_ACTIONS.has(action);
  const timeoutMs = isRead ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS;

  const performOnce = async (): Promise<ApiResponse<T>> => {
    if (isBrowserOffline()) {
      return {
        success: false,
        error: isRead
          ? 'Sin conexión a Internet.'
          : 'Esta operación requiere conexión a Internet.',
        isNetworkError: true,
      };
    }

    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(paramsData)) {
      if (value !== undefined && value !== null) {
        if (Array.isArray(value) || (typeof value === 'object' && value !== null)) {
          query.set(key, JSON.stringify(value));
        } else {
          query.set(key, String(value));
        }
      }
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const res = await fetch(`${API_URL}?${query.toString()}`, {
        signal: controller.signal,
      });

      if (!res.ok) {
        return {
          success: false,
          error: `Error en el servidor: HTTP ${res.status}`,
          status: res.status,
          isNetworkError: isRetryableHttpStatus(res.status),
        };
      }

      const data = (await res.json()) as ApiResponse<T>;
      return data;
    } catch (err: unknown) {
      if (timedOut) {
        return {
          success: false,
          timedOut: true,
          ambiguousWrite: !isRead,
          isNetworkError: true,
          error: isRead
            ? 'Tiempo de espera agotado al consultar el servidor.'
            : 'Tiempo de espera agotado mientras se guardaba la operación.',
        };
      }
      if (isBrowserOffline()) {
        return {
          success: false,
          isNetworkError: true,
          ambiguousWrite: !isRead,
          error: 'Sin conexión a Internet.',
        };
      }
      const message =
        err instanceof Error ? err.message : 'Error desconocido al conectar con el servidor';
      return {
        success: false,
        isNetworkError: true,
        ambiguousWrite: !isRead,
        error: message,
      };
    } finally {
      globalThis.clearTimeout(timeoutId);
    }
  };

  if (!isRead) {
    return runDeduplicatedWrite(buildWriteKey(`GET:${action}`, paramsData), performOnce);
  }

  let lastRes = await performOnce();
  for (let i = 0; i < READ_RETRY_DELAYS_MS.length; i++) {
    const shouldRetry =
      !lastRes.success &&
      (lastRes.timedOut || lastRes.isNetworkError || isRetryableHttpStatus(lastRes.status)) &&
      !isBrowserOffline();
    if (!shouldRetry) break;
    const canContinue = await waitMsWithSignal(READ_RETRY_DELAYS_MS[i]);
    if (!canContinue) break;
    lastRes = await performOnce();
  }
  return lastRes;
}

async function sendGetRequest<T = unknown>(paramsData: Record<string, unknown>): Promise<ApiResponse<T>> {
  const initialResponse = await executeGetRequest<T>(paramsData);
  return maybeHandleClosedMonthRetry({
    action: String(paramsData.action || ''),
    initialResponse,
    alreadyHasPassword: Boolean(paramsData.passwordCierre),
    resendWithPassword: (passwordCierre) =>
      executeGetRequest<T>({ ...paramsData, passwordCierre }),
  });
}

// Alias de compatibilidad hacia atrás
const postRequest = sendGetRequest;

/**
 * Iniciar sesión con credenciales
 */
export async function login(
  password: string,
  username?: string
): Promise<{ success: boolean; token?: string; role?: UserRole; error?: string }> {
  const params: Record<string, unknown> = {
    action: 'login',
    password: password.trim(),
  };
  if (username && username.trim()) {
    params.username = username.trim();
  }
  const data = await executeGetRequest<{ token?: string; role?: UserRole }>(params);
  if (!data.success) {
    const detail = data.error || 'Credenciales incorrectas.';
    const isConn = data.timedOut || data.isNetworkError;
    return {
      success: false,
      error: isConn
        ? `No se pudo iniciar sesión (${detail}). Verifique su conexión.`
        : detail,
    };
  }
  return {
    success: true,
    token: data.token,
    role: data.role as UserRole,
  };
}

export async function getOptionsWithStatus(
  token?: string | null
): Promise<{ options: BackendOptions; fromServer: boolean }> {
  try {
    if (isBrowserOffline()) {
      return { options: DEFAULT_OPTIONS, fromServer: false };
    }
    const params: Record<string, unknown> = { action: 'options' };
    if (token) params.token = token;
    const data = await executeGetRequest<{
      inventario?: string[];
      caja?: string[];
      compra?: string[];
    }>(params);
    if (data.success && Array.isArray(data.inventario) && Array.isArray(data.caja)) {
      return {
        options: {
          inventario: data.inventario,
          caja: data.caja,
          compra:
            Array.isArray(data.compra) && data.compra.length > 0
              ? data.compra
              : DEFAULT_OPTIONS.compra,
        },
        fromServer: true,
      };
    }
  } catch (err) {
    console.warn('Error al cargar opciones remotas, usando respaldo:', err);
  }
  return { options: DEFAULT_OPTIONS, fromServer: false };
}

/**
 * Obtener opciones de detalles para los formularios desde la API (no requiere sesión)
 */
export async function getOptions(token?: string | null): Promise<BackendOptions> {
  const res = await getOptionsWithStatus(token);
  return res.options;
}

/**
 * Guardar Retiro de Inventario
 */
export async function addInventory(
  token: string,
  data: {
    fecha: string;
    producto: string;
    detalle: string;
    cantidad: number;
    precio: number;
  }
) {
  return sendGetRequest({
    action: 'addInventory',
    token,
    fecha: data.fecha,
    producto: data.producto.trim(),
    detalle: data.detalle,
    cantidad: Number(data.cantidad),
    precio: Number(data.precio),
  });
}

/**
 * Guardar Gastos de Caja & Banco
 */
export async function addCashExpense(
  token: string,
  data: {
    fecha: string;
    producto: string;
    detalle: string;
    precio: number;
  }
) {
  return sendGetRequest({
    action: 'addCashExpense',
    token,
    fecha: data.fecha,
    producto: data.producto.trim(),
    detalle: data.detalle,
    precio: Number(data.precio),
  });
}

/**
 * Guardar Vencidos
 */
export async function addExpired(
  token: string,
  data: {
    fecha: string;
    producto: string;
    cantidad: number;
    precioCompra: number;
    precioVenta: number;
  }
) {
  return sendGetRequest({
    action: 'addExpired',
    token,
    fecha: data.fecha,
    producto: data.producto.trim(),
    cantidad: Number(data.cantidad),
    precioCompra: Number(data.precioCompra),
    precioVenta: Number(data.precioVenta),
  });
}

/**
 * Guardar Compra de Bienes y Construcción
 */
export async function addPurchase(
  token: string,
  data: {
    fecha: string;
    producto: string;
    detalle: string;
    precio: number;
  }
) {
  return sendGetRequest({
    action: 'addPurchase',
    token,
    fecha: data.fecha,
    producto: data.producto.trim(),
    detalle: data.detalle,
    precio: Number(data.precio),
  });
}

/**
 * Guardar Bonificaciones
 */
export async function addBonus(
  token: string,
  data: {
    fecha: string;
    detalle: string;
    monto: number;
  }
) {
  return sendGetRequest({
    action: 'addBonus',
    token,
    fecha: data.fecha,
    detalle: data.detalle.trim(),
    monto: Number(data.monto),
  });
}

/**
 * Consultar registros de una hoja específica de Google Sheets (no requiere sesión)
 */
export async function getSheetRecords(
  hoja: string,
  token?: string | null
): Promise<{ success: boolean; hoja?: string; registros?: SheetRowResponse[]; error?: string }> {
  const params: Record<string, unknown> = {
    action: 'records',
    hoja,
  };
  if (token) params.token = token;
  return executeGetRequest<{ hoja?: string; registros?: SheetRowResponse[] }>(params) as Promise<{
    success: boolean;
    hoja?: string;
    registros?: SheetRowResponse[];
    error?: string;
  }>;
}

/**
 * Carga todos los registros de las 5 hojas de Google Sheets de Tienda Ibnias
 */
export async function getAllSheetRecords(token?: string | null): Promise<{
  success: boolean;
  registros: RegistroItem[];
  errors: Record<string, string>;
}> {
  const allItems: RegistroItem[] = [];
  const errors: Record<string, string> = {};
  const seenSheetRows = new Set<string>();

  const pushItem = (item: RegistroItem) => {
    if (item.row && item.row > 0) {
      const rowKey = `${item.hoja}-${item.row}`;
      if (!seenSheetRows.has(rowKey)) {
        seenSheetRows.add(rowKey);
        allItems.push(item);
      }
    } else {
      allItems.push(item);
    }
  };

  const sheetPromises = SHEETS_CONFIG.map(async ({ hoja, origen }) => {
    try {
      const res = await getSheetRecords(hoja, token);
      const rawList =
        (res && typeof res === 'object' && 'registros' in res && Array.isArray((res as any).registros)) ? (res as any).registros :
        (res && typeof res === 'object' && 'data' in res && Array.isArray((res as any).data)) ? (res as any).data :
        (res && typeof res === 'object' && 'rows' in res && Array.isArray((res as any).rows)) ? (res as any).rows :
        (Array.isArray(res) ? res : []);

      if (rawList.length > 0) {
        rawList.forEach((r: any, idx: number) => {
          const rowNum = Number(r?.row ?? r?.rowIndex ?? r?.[0] ?? (idx + 1));
          const valores = Array.isArray(r) ? r : (r?.valores || r?.values || r?.data || Object.values(r));
          if (Array.isArray(valores) && valores.length > 0) {
            const item = parseSheetRow(hoja, origen, rowNum, valores);
            if (item) {
              pushItem(item);
            }
          }
        });
      } else if (res && typeof res === 'object' && (res as any).error) {
        errors[hoja] = (res as any).error;
      }
    } catch (e: unknown) {
      errors[hoja] = e instanceof Error ? e.message : 'Error de red';
    }
  });

  await Promise.allSettled(sheetPromises);

  return {
    success: allItems.length > 0 || Object.keys(errors).length === 0,
    registros: allItems,
    errors,
  };
}

/**
 * Consultar Reporte de Gastos (Retiro inventario + Caja y Banco)
 */
export async function getGastosReport(
  token?: string | null,
  filters?: {
    periodo?: 'todo' | 'mes' | 'anio';
    anio?: number;
    mes?: number;
    detalle?: string;
  }
): Promise<ReportGastosResponse> {
  const params: Record<string, unknown> = {
    action: 'report',
    tipo: 'gastos',
  };
  if (token) params.token = token;
  if (filters?.periodo && filters.periodo !== 'todo') params.periodo = filters.periodo;
  if (filters?.anio) params.anio = filters.anio;
  if (filters?.mes) params.mes = filters.mes;
  if (filters?.detalle && filters.detalle !== 'todos') params.detalle = filters.detalle;
  return executeGetRequest(params) as unknown as Promise<ReportGastosResponse>;
}

/**
 * Consultar Reporte de Bonificaciones
 */
export async function getBonificacionesReport(token?: string | null): Promise<ReportBonificacionesResponse> {
  const params: Record<string, unknown> = {
    action: 'report',
    tipo: 'bonificaciones',
  };
  if (token) params.token = token;
  return executeGetRequest(params) as unknown as Promise<ReportBonificacionesResponse>;
}

/**
 * Actualizar registro mediante POST JSON (rol admin, incluye valoresOriginales)
 */
export async function updateRecord(
  token: string,
  hoja: string,
  row: number,
  valores: (string | number)[],
  valoresOriginales?: (string | number)[]
) {
  return sendTopLevelPostRequest({
    action: 'updateRecord',
    token,
    hoja,
    row,
    valores,
    ...(valoresOriginales ? { valoresOriginales } : {}),
  });
}

/**
 * Eliminar registro mediante POST JSON (rol admin, incluye valoresOriginales)
 */
export async function deleteRecord(
  token: string,
  hoja: string,
  row: number,
  valoresOriginales?: (string | number)[]
) {
  return sendTopLevelPostRequest({
    action: 'deleteRecord',
    token,
    hoja,
    row,
    ...(valoresOriginales ? { valoresOriginales } : {}),
  });
}

/**
 * Envía petición POST con todos los campos en el nivel superior del JSON
 * (para authorizeRecord, updateRecord y deleteRecord con authorizationKey).
 * Nunca reintenta escrituras automáticamente tras timeout o interrupción.
 */
async function executeTopLevelPostRequest<T = Record<string, unknown>>(
  bodyPayload: Record<string, unknown>,
  timeoutMs = WRITE_TIMEOUT_MS
): Promise<ApiResponse<T> & Record<string, unknown>> {
  const action = String(bodyPayload.action || '');
  const isAuthOnly = action === 'records.authorize';

  const performOnce = async (): Promise<ApiResponse<T> & Record<string, unknown>> => {
    if (isBrowserOffline()) {
      return {
        success: false,
        isNetworkError: true,
        error: 'Esta operación requiere conexión a Internet.',
      };
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=UTF-8',
        },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status,
          isNetworkError: isRetryableHttpStatus(res.status),
          ambiguousWrite: !isAuthOnly && isRetryableHttpStatus(res.status),
          error: 'No se pudo completar la conexión con el servidor. Intente nuevamente.',
        };
      }

      return (await res.json()) as ApiResponse<T> & Record<string, unknown>;
    } catch (err: unknown) {
      if (timedOut) {
        return {
          success: false,
          timedOut: true,
          ambiguousWrite: !isAuthOnly,
          isNetworkError: true,
          error: 'Tiempo de espera agotado al conectar con el servidor.',
        };
      }
      if (isBrowserOffline()) {
        return {
          success: false,
          isNetworkError: true,
          ambiguousWrite: !isAuthOnly,
          error: 'Sin conexión a Internet.',
        };
      }
      return {
        success: false,
        isNetworkError: true,
        ambiguousWrite: !isAuthOnly,
        error: err instanceof Error ? err.message : 'Error al conectar con el servidor.',
      };
    } finally {
      globalThis.clearTimeout(timeoutId);
    }
  };

  return runDeduplicatedWrite(buildWriteKey(`TOP:${action}`, bodyPayload), performOnce);
}

async function sendTopLevelPostRequest<T = Record<string, unknown>>(
  bodyPayload: Record<string, unknown>,
  timeoutMs = WRITE_TIMEOUT_MS
): Promise<ApiResponse<T> & Record<string, unknown>> {
  const initialResponse = await executeTopLevelPostRequest<T>(bodyPayload, timeoutMs);
  return maybeHandleClosedMonthRetry({
    action: String(bodyPayload.action || ''),
    initialResponse,
    alreadyHasPassword: Boolean(bodyPayload.passwordCierre),
    resendWithPassword: (passwordCierre) =>
      executeTopLevelPostRequest<T>({ ...bodyPayload, passwordCierre }, timeoutMs),
  });
}

/**
 * Autorizar edición o eliminación de un registro específico para usuario estándar.
 * La contraseña se envía únicamente en el cuerpo POST usando la acción `records.authorize`.
 */
export async function authorizeRecord(params: {
  token: string;
  password: string;
  operacion: RecordOperation;
  hoja: string;
  row: number;
  valoresOriginales: (string | number)[];
}): Promise<AuthorizeRecordResponse> {
  const res = await sendTopLevelPostRequest<{
    authorizationKey?: string;
    expiresIn?: number;
  }>({
    action: 'records.authorize',
    token: params.token,
    password: params.password.trim(),
    operacion: params.operacion,
    hoja: params.hoja,
    row: params.row,
    valoresOriginales: params.valoresOriginales,
  });

  const rawKey =
    typeof res.authorizationKey === 'string' && res.authorizationKey.trim()
      ? res.authorizationKey.trim()
      : res.data && typeof res.data.authorizationKey === 'string' && res.data.authorizationKey.trim()
        ? res.data.authorizationKey.trim()
        : undefined;

  const expiresInRaw =
    res.expiresIn !== undefined
      ? res.expiresIn
      : res.data?.expiresIn;

  return {
    success: res.success === true && Boolean(rawKey),
    authorizationKey: rawKey,
    expiresIn: expiresInRaw !== undefined ? Number(expiresInRaw) : undefined,
    error: res.error || res.message,
    timedOut: res.timedOut,
    ambiguousWrite: res.ambiguousWrite,
    data: res.data,
  };
}

/**
 * Actualizar un registro general mediante POST con authorizationKey de un solo uso.
 */
export async function updateRecordWithAuth(params: {
  token: string;
  authorizationKey: string;
  hoja: string;
  row: number;
  valores: (string | number)[];
}) {
  return sendTopLevelPostRequest({
    action: 'updateRecord',
    token: params.token,
    authorizationKey: params.authorizationKey,
    hoja: params.hoja,
    row: params.row,
    valores: params.valores,
  });
}

/**
 * Eliminar un registro general mediante POST con authorizationKey de un solo uso.
 */
export async function deleteRecordWithAuth(params: {
  token: string;
  authorizationKey: string;
  hoja: string;
  row: number;
}) {
  return sendTopLevelPostRequest({
    action: 'deleteRecord',
    token: params.token,
    authorizationKey: params.authorizationKey,
    hoja: params.hoja,
    row: params.row,
  });
}

/**
 * Cambiar contraseña de acceso (usuario) o de administrador (admin)
 */
export async function changePassword(
  token: string,
  tipo: 'usuario' | 'admin',
  nuevaPassword: string
) {
  return sendGetRequest({
    action: 'changePassword',
    token,
    tipo,
    nuevaPassword,
  });
}

// ============================================================================
// NUEVA API ADMINISTRATIVA Y SINCRONIZACIÓN (POST JSON text/plain;charset=UTF-8)
// ============================================================================

export const GENERAL_SYNC_MODULES: GeneralSyncModule[] = [
  'retiro_inventario',
  'gastos_caja_banco',
  'vencidos',
  'compra_bienes_construccion',
  'bonificaciones',
];

export const ADMIN_SYNC_MODULES: AdminSyncModule[] = [
  'acreedores',
  'deudas',
  'planes_pago',
  'pagos_deudas',
  'trabajadores',
  'planillas',
  'planillas_detalle',
  'ventas_mensuales',
];

const GENERAL_SYNC_SET = new Set<string>(GENERAL_SYNC_MODULES);
const ADMIN_SYNC_SET = new Set<string>(ADMIN_SYNC_MODULES);

const DEFAULT_POST_TIMEOUT_MS = 25_000;

interface PostRequestOptions {
  action: string;
  token: string;
  adminKey?: string;
  passwordCierre?: string;
  data?: unknown;
  signal?: AbortSignal;
  keepalive?: boolean;
  requireOnline?: boolean;
  timeoutMs?: number;
}

/**
 * Envía peticiones POST con JSON serializado en text/plain;charset=UTF-8
 * para evitar preflight CORS innecesario en Google Apps Script.
 * - Lecturas (`READ_POST_ACTIONS`): timeout de 18s y hasta 2 reintentos controlados ante timeout/red/5xx.
 * - Escrituras: timeout de 35s, deduplicación de envío idéntico simultáneo y CERO reintentos automáticos
 *   (marca `timedOut`/`ambiguousWrite` para verificar en servidor antes de permitir reintento manual).
 */
async function executeAdminPostRequestOnce<T = unknown>(
  options: PostRequestOptions
): Promise<PostApiResponse<T>> {
  const {
    action,
    token,
    adminKey,
    passwordCierre,
    data,
    signal,
    keepalive,
    requireOnline = false,
    timeoutMs,
  } = options;

  const isRead = isReadPostAction(action);
  const effectiveTimeoutMs = timeoutMs ?? (isRead ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS);

  if (isBrowserOffline()) {
    return {
      success: false,
      isNetworkError: true,
      error: requireOnline
        ? 'Esta operación requiere conexión a Internet.'
        : 'Sin conexión a Internet.',
    };
  }

  if (signal?.aborted) {
    return {
      success: false,
      error: 'Operación cancelada.',
    };
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };

  if (signal) {
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timeoutId =
    !keepalive && effectiveTimeoutMs > 0
      ? globalThis.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, effectiveTimeoutMs)
      : null;

  try {
    const bodyPayload: Record<string, unknown> = {
      action,
      token,
    };

    if (adminKey !== undefined) {
      bodyPayload.adminKey = adminKey;
    }

    if (passwordCierre !== undefined) {
      bodyPayload.passwordCierre = passwordCierre;
    }

    if (data !== undefined) {
      bodyPayload.data = data;
    }

    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=UTF-8',
      },
      body: JSON.stringify(bodyPayload),
      signal: keepalive ? signal : controller.signal,
      keepalive,
    });

    if (!res.ok) {
      const retryable = isRetryableHttpStatus(res.status);
      return {
        success: false,
        status: res.status,
        isNetworkError: retryable,
        ambiguousWrite: !isRead && retryable,
        error: 'No se pudo completar la conexión con el servidor. Intente nuevamente.',
      };
    }

    const parsed = (await res.json()) as PostApiResponse<T>;
    return parsed;
  } catch (err: unknown) {
    if (timedOut) {
      return {
        success: false,
        timedOut: true,
        ambiguousWrite: !isRead,
        isNetworkError: true,
        error: isRead
          ? 'Tiempo de espera agotado al consultar el servidor.'
          : 'Tiempo de espera agotado mientras se guardaba el registro.',
      };
    }
    if ((err instanceof DOMException && err.name === 'AbortError') || signal?.aborted) {
      return {
        success: false,
        error: 'Operación cancelada.',
      };
    }
    if (isBrowserOffline()) {
      return {
        success: false,
        isNetworkError: true,
        ambiguousWrite: !isRead,
        error: 'Sin conexión a Internet.',
      };
    }
    const message =
      err instanceof Error ? err.message : 'Error desconocido al conectar con el servidor';
    return {
      success: false,
      isNetworkError: true,
      ambiguousWrite: !isRead,
      error: message,
    };
  } finally {
    if (timeoutId !== null) {
      globalThis.clearTimeout(timeoutId);
    }
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function executeAdminPostRequest<T = unknown>(
  options: PostRequestOptions
): Promise<PostApiResponse<T>> {
  const isRead = isReadPostAction(options.action);

  if (!isRead) {
    if (options.keepalive) {
      return executeAdminPostRequestOnce<T>(options);
    }
    return runDeduplicatedWrite(
      buildWriteKey(`POST:${options.action}`, {
        token: options.token,
        adminKey: options.adminKey,
        passwordCierre: options.passwordCierre,
        data: options.data,
      }),
      () => executeAdminPostRequestOnce<T>(options)
    );
  }

  let lastRes = await executeAdminPostRequestOnce<T>(options);
  for (let i = 0; i < READ_RETRY_DELAYS_MS.length; i++) {
    const shouldRetry =
      !lastRes.success &&
      !options.signal?.aborted &&
      !isBrowserOffline() &&
      (lastRes.timedOut || lastRes.isNetworkError || isRetryableHttpStatus(lastRes.status));
    if (!shouldRetry) break;
    const canContinue = await waitMsWithSignal(READ_RETRY_DELAYS_MS[i], options.signal);
    if (!canContinue) break;
    lastRes = await executeAdminPostRequestOnce<T>(options);
  }
  return lastRes;
}

async function sendAdminPostRequest<T = unknown>(
  options: PostRequestOptions
): Promise<PostApiResponse<T>> {
  const initialResponse = await executeAdminPostRequest<T>(options);
  return maybeHandleClosedMonthRetry({
    action: options.action,
    initialResponse,
    alreadyHasPassword: Boolean(options.passwordCierre),
    resendWithPassword: (passwordCierre) =>
      executeAdminPostRequest<T>({ ...options, passwordCierre }),
  });
}

/**
 * Detecta si una respuesta del backend indica autorización administrativa inválida o vencida.
 * Nunca clasifica MES_CERRADO ni errores de passwordCierre como expiración de adminKey.
 */
export function isAdminAuthError(error?: string): boolean {
  if (!error || isClosedMonthError(error)) return false;
  const normalized = error
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (normalized.includes('passwordcierre') || normalized.includes('mes cerrado')) {
    return false;
  }
  return (
    normalized.includes('adminkey') ||
    normalized.includes('autorizacion administrativa') ||
    normalized.includes('clave administrativa') ||
    normalized.includes('administracion bloqueada') ||
    normalized.includes('acceso administrativo') ||
    (normalized.includes('autorizacion') &&
      (normalized.includes('invalida') ||
        normalized.includes('vencida') ||
        normalized.includes('expirada') ||
        normalized.includes('requerida')))
  );
}

/**
 * Convierte un snapshot matricial { encabezados, filas } en un array de objetos tipados.
 */
export function snapshotToObjects<T extends Record<string, unknown>>(
  snapshot?: SyncSnapshot | null
): T[] {
  if (!snapshot || !Array.isArray(snapshot.encabezados) || !Array.isArray(snapshot.filas)) {
    return [];
  }

  const headers = snapshot.encabezados.map((h) => String(h ?? '').trim());
  const result: T[] = [];

  for (const row of snapshot.filas) {
    if (!Array.isArray(row)) continue;
    const isEmpty = row.every((cell) => cell === '' || cell === null || cell === undefined);
    if (isEmpty) continue;

    const item: Record<string, unknown> = {};
    for (let i = 0; i < headers.length; i++) {
      const key = headers[i];
      if (!key) continue;
      item[key] = i < row.length ? row[i] : '';
    }
    result.push(item as T);
  }

  return result;
}

// --- 3. AUTORIZACIÓN ADMINISTRATIVA ---

export async function adminUnlock(
  token: string,
  password: string,
  signal?: AbortSignal
): Promise<PostApiResponse<AdminUnlockResponseData>> {
  return sendAdminPostRequest<AdminUnlockResponseData>({
    action: 'admin.unlock',
    token,
    data: { password: password.trim() },
    signal,
    requireOnline: true,
  });
}

export async function adminLock(
  token: string,
  adminKey: string
): Promise<PostApiResponse<AdminLockResponseData>> {
  return sendAdminPostRequest<AdminLockResponseData>({
    action: 'admin.lock',
    token,
    adminKey,
    keepalive: true,
  });
}

/**
 * Intenta revocar la autorización administrativa al recargar o cerrar la página.
 */
export function adminLockOnUnload(token: string, adminKey: string): void {
  if (!token || !adminKey) return;
  const payload = JSON.stringify({
    action: 'admin.lock',
    token,
    adminKey,
  });

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
      const sent = navigator.sendBeacon(API_URL, blob);
      if (sent) return;
    }
  } catch {
    // Fallback to fetch keepalive
  }

  try {
    void fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=UTF-8',
      },
      body: payload,
      keepalive: true,
    });
  } catch {
    // Ignorar fallos de red durante el cierre de pestaña
  }
}

// --- 4. SINCRONIZACIÓN SELECTIVA ---

export async function syncGeneralModules(
  token: string,
  data: SyncRequestData<GeneralSyncModule>,
  signal?: AbortSignal
): Promise<PostApiResponse<SyncResponseData<GeneralSyncModule>>> {
  // Defensa explícita: nunca solicitar configuracion ni Sesiones
  const safeModulos = data.Modulos.filter((m) => GENERAL_SYNC_SET.has(m));
  const safeVersiones: SyncRequestData<GeneralSyncModule>['Versiones'] = {};
  for (const mod of safeModulos) {
    if (data.Versiones[mod] !== undefined && data.Versiones[mod] !== null) {
      safeVersiones[mod] = data.Versiones[mod];
    }
  }

  return sendAdminPostRequest<SyncResponseData<GeneralSyncModule>>({
    action: 'sync',
    token,
    data: {
      Modulos: safeModulos,
      Versiones: safeVersiones,
    },
    signal,
  });
}

export async function syncAdminModules(
  token: string,
  adminKey: string,
  data: SyncRequestData<AdminSyncModule>,
  signal?: AbortSignal
): Promise<PostApiResponse<SyncResponseData<AdminSyncModule>>> {
  // Defensa explícita: solo módulos administrativos autorizados
  const safeModulos = data.Modulos.filter((m) => ADMIN_SYNC_SET.has(m));
  const safeVersiones: SyncRequestData<AdminSyncModule>['Versiones'] = {};
  for (const mod of safeModulos) {
    if (data.Versiones[mod] !== undefined && data.Versiones[mod] !== null) {
      safeVersiones[mod] = data.Versiones[mod];
    }
  }

  return sendAdminPostRequest<SyncResponseData<AdminSyncModule>>({
    action: 'admin.sync',
    token,
    adminKey,
    data: {
      Modulos: safeModulos,
      Versiones: safeVersiones,
    },
    signal,
  });
}

// --- 5. CUENTAS POR PAGAR ---

export async function adminAcreedoresGuardar(
  token: string,
  adminKey: string,
  data: GuardarAcreedorPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.acreedores.guardar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminAcreedoresEliminar(
  token: string,
  adminKey: string,
  data: EliminarAcreedorPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.acreedores.eliminar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasCrear(
  token: string,
  adminKey: string,
  data: CrearDeudaPayload,
  signal?: AbortSignal
): Promise<PostApiResponse<CrearDeudaResponseData>> {
  return sendAdminPostRequest<CrearDeudaResponseData>({
    action: 'admin.deudas.crear',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasEditar(
  token: string,
  adminKey: string,
  data: EditarDeudaPayload,
  signal?: AbortSignal
): Promise<PostApiResponse<EditarDeudaResponseData>> {
  return sendAdminPostRequest<EditarDeudaResponseData>({
    action: 'admin.deudas.editar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasEliminar(
  token: string,
  adminKey: string,
  data: EliminarDeudaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.deudas.eliminar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasPagar(
  token: string,
  adminKey: string,
  data: PagarDeudaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.deudas.pagar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasExtra(
  token: string,
  adminKey: string,
  data: PagoExtraDeudaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.deudas.extra',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasCuota(
  token: string,
  adminKey: string,
  data: CambiarCuotaDeudaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.deudas.cuota',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasEditarPago(
  token: string,
  adminKey: string,
  data: EditarPagoDeudaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.deudas.editarPago',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasEliminarPago(
  token: string,
  adminKey: string,
  data: EliminarPagoDeudaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.deudas.eliminarPago',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasModificarImporteNormal(
  token: string,
  adminKey: string,
  data: ModificarImporteNormalPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.deudas.modificarImporteNormal',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasEliminarPagoNormal(
  token: string,
  adminKey: string,
  data: EliminarPagoNormalPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.deudas.eliminarPagoNormal',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasPagarAcumulado(
  token: string,
  adminKey: string,
  data: PagarAcumuladoPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.deudas.pagarAcumulado',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasEditarPagoAcumulado(
  token: string,
  adminKey: string,
  data: EditarPagoAcumuladoPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.deudas.editarPagoAcumulado',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminDeudasEliminarPagoAcumulado(
  token: string,
  adminKey: string,
  data: EliminarPagoAcumuladoPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.deudas.eliminarPagoAcumulado',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

// --- 6. SUELDOS ---

export async function adminTrabajadoresGuardar(
  token: string,
  adminKey: string,
  data: GuardarTrabajadorPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.trabajadores.guardar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminTrabajadoresEliminar(
  token: string,
  adminKey: string,
  data: EliminarTrabajadorPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.trabajadores.eliminar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminPlanillasGenerar(
  token: string,
  adminKey: string,
  data: GenerarPlanillaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.planillas.generar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminPlanillasAgregarLinea(
  token: string,
  adminKey: string,
  data: AgregarLineaPlanillaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.planillas.agregarLinea',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminPlanillasEditarLinea(
  token: string,
  adminKey: string,
  data: EditarLineaPlanillaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.planillas.editarLinea',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminPlanillasEliminarLinea(
  token: string,
  adminKey: string,
  data: EliminarLineaPlanillaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.planillas.eliminarLinea',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminPlanillasPagar(
  token: string,
  adminKey: string,
  data: PagarLineaPlanillaPayload,
  signal?: AbortSignal
): Promise<PostApiResponse<PagarLineaPlanillaResponseData>> {
  return sendAdminPostRequest<PagarLineaPlanillaResponseData>({
    action: 'admin.planillas.pagar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminPlanillasEditarPago(
  token: string,
  adminKey: string,
  data: EditarPagoPlanillaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.planillas.editarPago',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminPlanillasAnularPago(
  token: string,
  adminKey: string,
  data: AnularPagoPlanillaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.planillas.anularPago',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminPlanillasEliminar(
  token: string,
  adminKey: string,
  data: EliminarPlanillaPayload,
  signal?: AbortSignal
): Promise<PostApiResponse<EliminarPlanillaResponseData>> {
  return sendAdminPostRequest<EliminarPlanillaResponseData>({
    action: 'admin.planillas.eliminar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminPlanillasEstado(
  token: string,
  adminKey: string,
  data: CambiarEstadoPlanillaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.planillas.estado',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminPlanillasConsultar(
  token: string,
  adminKey: string,
  data: ConsultarPlanillaPayload,
  signal?: AbortSignal
): Promise<PostApiResponse<ConsultarPlanillaResponseData>> {
  return sendAdminPostRequest<ConsultarPlanillaResponseData>({
    action: 'admin.planillas.consultar',
    token,
    adminKey,
    data,
    signal,
  });
}

// --- 7. VENTAS Y UTILIDADES ---

export async function adminVentasGuardar(
  token: string,
  adminKey: string,
  data: GuardarVentaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.ventas.guardar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminVentasEliminar(
  token: string,
  adminKey: string,
  data: EliminarVentaPayload,
  signal?: AbortSignal
) {
  return sendAdminPostRequest({
    action: 'admin.ventas.eliminar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminVentasListar(
  token: string,
  adminKey: string,
  data: ListarVentasPayload = {},
  signal?: AbortSignal
): Promise<PostApiResponse<VentaMensual[]>> {
  return sendAdminPostRequest<VentaMensual[]>({
    action: 'admin.ventas.listar',
    token,
    adminKey,
    data,
    signal,
  });
}

export async function adminVentasResumen(
  token: string,
  adminKey: string,
  data: ResumenVentasPayload = {},
  signal?: AbortSignal
): Promise<PostApiResponse<ResumenVentasResponseData>> {
  return sendAdminPostRequest<ResumenVentasResponseData>({
    action: 'admin.ventas.resumen',
    token,
    adminKey,
    data,
    signal,
  });
}

export async function adminVentasComparar(
  token: string,
  adminKey: string,
  data: CompararVentasPayload,
  signal?: AbortSignal
): Promise<PostApiResponse<CompararVentasResponseData>> {
  return sendAdminPostRequest<CompararVentasResponseData>({
    action: 'admin.ventas.comparar',
    token,
    adminKey,
    data,
    signal,
  });
}

// --- 8. REPORTES ADMINISTRATIVOS ---

export async function adminReportesDeudas(
  token: string,
  adminKey: string,
  data: ReporteDeudasPayload = {},
  signal?: AbortSignal
): Promise<PostApiResponse<ReporteDeudasResponseData>> {
  return sendAdminPostRequest<ReporteDeudasResponseData>({
    action: 'admin.reportes.deudas',
    token,
    adminKey,
    data,
    signal,
  });
}

export async function adminReportesSueldos(
  token: string,
  adminKey: string,
  data: ReporteSueldosPayload = {},
  signal?: AbortSignal
): Promise<PostApiResponse<ReporteSueldosResponseData>> {
  return sendAdminPostRequest<ReporteSueldosResponseData>({
    action: 'admin.reportes.sueldos',
    token,
    adminKey,
    data,
    signal,
  });
}

export async function adminReportesGeneral(
  token: string,
  adminKey: string,
  data: ReportePeriodoPayload = {},
  signal?: AbortSignal
): Promise<PostApiResponse<ReporteGeneralResponseData>> {
  return sendAdminPostRequest<ReporteGeneralResponseData>({
    action: 'admin.reportes.general',
    token,
    adminKey,
    data,
    signal,
  });
}

// --- 9. CIERRE MENSUAL CENTRALIZADO E HISTORIAL (Google Sheets) ---

export async function adminCierresListar(
  token: string,
  adminKey: string,
  signal?: AbortSignal
): Promise<PostApiResponse<unknown>> {
  return sendAdminPostRequest<unknown>({
    action: 'admin.cierres.listar',
    token,
    adminKey,
    data: {},
    signal,
  });
}

export async function adminCierresHistorial(
  token: string,
  adminKey: string,
  signal?: AbortSignal
): Promise<PostApiResponse<unknown>> {
  return sendAdminPostRequest<unknown>({
    action: 'admin.cierres.historial',
    token,
    adminKey,
    data: {},
    signal,
  });
}

export async function adminCierresEstado(
  token: string,
  adminKey: string,
  passwordCierre: string,
  data: CambiarEstadoCierrePayload,
  signal?: AbortSignal
): Promise<PostApiResponse<unknown>> {
  return sendAdminPostRequest<unknown>({
    action: 'admin.cierres.estado',
    token,
    adminKey,
    passwordCierre: passwordCierre.trim(),
    data,
    signal,
    requireOnline: true,
  });
}

export async function adminCierresContabilizar(
  token: string,
  adminKey: string,
  data: ContabilizarCierrePayload,
  signal?: AbortSignal
): Promise<PostApiResponse<unknown>> {
  return sendAdminPostRequest<unknown>({
    action: 'admin.cierres.contabilizar',
    token,
    adminKey,
    data,
    signal,
    requireOnline: true,
  });
}

