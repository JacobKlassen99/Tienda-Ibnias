export type UserRole = 'user' | 'admin';

export interface SessionState {
  token: string | null;
  role: UserRole | null;
  authenticated: boolean;
}

export interface BackendOptions {
  inventario: string[];
  caja: string[];
  compra: string[];
}

export type RecordOperation = 'updateRecord' | 'deleteRecord';

export type WriteStatus = 'idle' | 'saving' | 'saved' | 'pending_confirmation' | 'error';

export interface AuthorizeRecordResponse {
  success: boolean;
  authorizationKey?: string;
  expiresIn?: number;
  error?: string;
  timedOut?: boolean;
  ambiguousWrite?: boolean;
  data?: {
    authorizationKey?: string;
    expiresIn?: number;
  };
}

export type RegistroOrigen =
  | 'Inventario'
  | 'Efectivo y Banco'
  | 'Vencidos'
  | 'Compra bienes y Construccion'
  | 'Bonificaciones';

export interface RegistroItem {
  id: string;
  hoja: string;
  origen: RegistroOrigen;
  row: number;
  fecha: string;
  producto?: string;
  detalle?: string;
  cantidad?: number;
  precio?: number;
  precioCompra?: number;
  precioVenta?: number;
  monto: number;
  rawValores?: (string | number)[];
}

export interface GastoRecord {
  fecha: string;
  producto: string;
  detalle: string;
  origen: 'Inventario' | 'Caja & Banco' | 'Efectivo y Banco' | 'Bonificaciones' | string;
  monto: number;
  cantidad?: number;
  precio?: number;
  hoja: string;
  row: number;
}

export interface BonificacionRecord {
  fecha: string;
  producto?: string;
  detalle: string;
  origen?: string;
  monto: number;
  hoja: string;
  row: number;
}

export interface ReportGastosResponse {
  success: boolean;
  tipo: 'gastos';
  periodo: string;
  anio: number | null;
  mes: number | null;
  total: number;
  cantidad: number;
  registros: GastoRecord[];
  error?: string;
}

export interface ReportBonificacionesResponse {
  success: boolean;
  tipo: 'bonificaciones';
  periodo?: string;
  total: number;
  cantidad: number;
  registros: BonificacionRecord[];
  error?: string;
}

export type ActiveTab = 'registrar' | 'reportes' | 'admin';

export type RegisterFormType =
  | 'inventario'
  | 'caja_banco'
  | 'vencidos'
  | 'compra'
  | 'bonificaciones';

// ============================================================================
// NUEVA ARQUITECTURA ADMINISTRATIVA Y SINCRONIZACIÓN SELECTIVA
// ============================================================================

export interface PostApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  timedOut?: boolean;
  ambiguousWrite?: boolean;
  isNetworkError?: boolean;
  status?: number;
}

// --- Autorización administrativa (solo en memoria) ---

export interface AdminUnlockResponseData {
  adminKey: string;
  expiresIn: number | null;
}

export interface AdminLockResponseData {
  locked: boolean;
}

export interface AdminSessionAuth {
  adminKey: string;
  expiresIn: number | null;
  unlockedAt: number;
  expiresAt: number | null;
  /** Token con rol admin conservado exclusivamente en memoria para cambio de contraseñas */
  adminSessionToken?: string;
}

export type AdminSectionId =
  | 'cuentas_por_pagar'
  | 'sueldos'
  | 'ventas_utilidades'
  | 'reportes_administrativos'
  | 'cierre_mensual'
  | 'historial_post_cierre'
  | 'password_usuario'
  | 'password_admin'
  | 'base_datos_sync';

// --- Sincronización por versiones ---

export type GeneralSyncModule =
  | 'retiro_inventario'
  | 'gastos_caja_banco'
  | 'vencidos'
  | 'compra_bienes_construccion'
  | 'bonificaciones';

export type AdminSyncModule =
  | 'acreedores'
  | 'deudas'
  | 'planes_pago'
  | 'pagos_deudas'
  | 'trabajadores'
  | 'planillas'
  | 'planillas_detalle'
  | 'ventas_mensuales';

export type SyncCellValue = string | number | boolean | null | undefined;

export interface SyncSnapshot {
  encabezados: string[];
  filas: SyncCellValue[][];
  numerosFila?: number[];
}

export type SyncVersionsMap<M extends string = string> = Partial<Record<M, number | string>>;

export interface SyncRequestData<M extends string> {
  Modulos: M[];
  Versiones: SyncVersionsMap<M>;
}

export interface SyncResponseData<M extends string> {
  Versiones: SyncVersionsMap<M>;
  Modulos?: Partial<Record<M, SyncSnapshot>>;
  Fecha: string;
}

// --- 5. Cuentas por Pagar ---

export type MetodoPago = 'Efectivo' | 'Banco' | 'Transferencia';
export type DeudaModalidad = 'NORMAL' | 'PLAN';
export type DeudaMoneda = 'BS' | 'USD';
export type DeudaEstado = 'ACTIVA' | 'CANCELADA';
export type CuotaEstado = 'PENDIENTE' | 'PAGADA';
export type TipoPagoDeuda = 'NORMAL' | 'PROGRAMADO' | 'EXTRAORDINARIO' | 'ACUMULADO';

export interface Acreedor {
  ID: string;
  Nombre: string;
  Telefono: string;
  Observacion: string;
  Activo: boolean;
  CreadoEn: string;
  ActualizadoEn: string;
}

export interface Deuda {
  ID: string;
  AcreedorID: string;
  Modalidad: DeudaModalidad;
  FechaInicial: string;
  Detalle: string;
  Moneda: DeudaMoneda;
  CapitalInicial: number;
  TasaAnual: number;
  CuotaMensual: number;
  IntervaloDias: number;
  Estado: DeudaEstado;
  Observacion: string;
  CreadoEn: string;
  ActualizadoEn: string;
  TipoCambioInicial: number;
  CapitalInicialBs: number;
  MetodoRecepcion: string;
  NumeroRecibo: string;
}

export interface PlanPagoCuota {
  ID: string;
  DeudaID: string;
  NumeroCuota: number;
  FechaProgramada: string;
  DiasAcumulados: number;
  DiasPeriodo: number;
  SaldoAnterior: number;
  PagoPrevisto: number;
  InteresPrevisto: number;
  CapitalPrevisto: number;
  SaldoPrevisto: number;
  Estado: CuotaEstado;
  PagoID: string;
  ActualizadoEn: string;
}

export interface PagoDeuda {
  ID: string;
  DeudaID: string;
  AcreedorID: string;
  CuotaID: string;
  TipoPago: TipoPagoDeuda;
  FechaReal: string;
  FechaProgramada: string;
  DiasInteres: number;
  NumeroRecibo: string;
  Detalle: string;
  Moneda: DeudaMoneda;
  TipoCambio: number;
  SaldoAnterior: number;
  ImportePago: number;
  Interes: number;
  Capital: number;
  SaldoRestante: number;
  ImporteBs: number;
  InteresBs: number;
  CapitalBs: number;
  MetodoPago: MetodoPago | string;
  Observacion: string;
  GrupoPagoID?: string;
  CreadoEn: string;
  ActualizadoEn: string;
}

export interface GuardarAcreedorPayload {
  ID?: string;
  Nombre: string;
  Telefono?: string;
  Observacion?: string;
  Activo: boolean;
}

export interface EliminarAcreedorPayload {
  ID: string;
}

export interface CrearDeudaPayload {
  AcreedorID: string;
  Modalidad: DeudaModalidad;
  FechaInicial: string;
  Detalle: string;
  Moneda: DeudaMoneda;
  CapitalInicial: number;
  TipoCambioInicial: number;
  TasaAnual?: number;
  CuotaMensual?: number;
  MetodoRecepcion?: MetodoPago | string;
  NumeroRecibo?: string;
  Observacion?: string;
}

export interface CrearDeudaResponseData {
  deuda: Deuda;
  cantidadCuotas: number;
}

export interface EditarDeudaPayload {
  DeudaID: string;
  AcreedorID?: string;
  FechaInicial?: string;
  CapitalInicial?: number;
  Moneda?: DeudaMoneda;
  TipoCambioInicial?: number;
  TasaAnual?: number;
  CuotaMensual?: number;
  Detalle: string;
  Observacion?: string;
}

export interface EditarDeudaResponseData {
  deuda: Deuda;
  cantidadCuotas?: number;
}

export interface EliminarDeudaPayload {
  DeudaID: string;
}

export interface PagarDeudaPayload {
  DeudaID: string;
  CuotaID?: string;
  FechaReal: string;
  ImportePago?: number;
  TipoCambio: number;
  MetodoPago: MetodoPago | string;
  NumeroRecibo?: string;
  Detalle?: string;
  Observacion?: string;
}

export interface PagoExtraDeudaPayload {
  DeudaID: string;
  FechaReal: string;
  ImportePago: number;
  TipoCambio: number;
  MetodoPago: MetodoPago | string;
  NumeroRecibo?: string;
  Detalle?: string;
  Observacion?: string;
}

export interface CambiarCuotaDeudaPayload {
  DeudaID: string;
  CuotaMensual: number;
}

export interface EditarPagoDeudaPayload {
  ID: string;
  NumeroRecibo?: string;
  Detalle?: string;
  Observacion?: string;
  MetodoPago?: MetodoPago | string;
  TipoCambio?: number;
  FechaReal?: string;
  ImportePago?: number;
}

export interface EliminarPagoDeudaPayload {
  ID: string;
}

export interface ModificarImporteNormalPayload {
  ID: string;
  ImportePago: number;
}

export interface EliminarPagoNormalPayload {
  ID: string;
}

export interface PagarAcumuladoPayload {
  AcreedorID: string;
  Moneda: DeudaMoneda;
  FechaReal: string;
  ImportePago: number;
  TipoCambio: number;
  MetodoPago: MetodoPago | string;
  Detalle?: string;
  Observacion?: string;
}

export interface EditarPagoAcumuladoPayload {
  GrupoPagoID: string;
  FechaReal?: string;
  ImportePago?: number;
  TipoCambio?: number;
  MetodoPago?: MetodoPago | string;
  Detalle?: string;
  Observacion?: string;
}

export interface EliminarPagoAcumuladoPayload {
  GrupoPagoID: string;
}

// --- 6. Sueldos ---

export type TipoSueldo = 'FIJO' | 'HORA';
export type FrecuenciaPago = 'MENSUAL' | 'QUINCENAL';
export type PlanillaPeriodo = 'PRIMERA' | 'SEGUNDA' | 'MENSUAL';
export type PlanillaEstado = 'ABIERTA' | 'CERRADA';
export type PlanillaLineaEstado = 'PENDIENTE' | 'PAGADO';

export interface Trabajador {
  ID: string;
  Nombre: string;
  Activo: boolean;
  RecibeSueldo: boolean;
  TipoSueldo: TipoSueldo;
  ImporteMensual: number;
  PrecioHora: number;
  FrecuenciaPago: FrecuenciaPago;
  MetodoPago: MetodoPago | string;
  Observacion: string;
  CreadoEn: string;
  ActualizadoEn: string;
}

export interface Planilla {
  ID: string;
  Anio: number;
  Mes: number;
  Estado: PlanillaEstado;
  Observacion: string;
  CreadoEn: string;
  ActualizadoEn: string;
}

export interface PlanillaDetalle {
  ID: string;
  PlanillaID: string;
  TrabajadorID: string;
  NombreTrabajador: string;
  TipoSueldo: TipoSueldo;
  Periodo: PlanillaPeriodo;
  FechaDesde: string;
  FechaHasta: string;
  Cantidad: number;
  Precio: number;
  TotalBs: number;
  FechaPago: string;
  MetodoPago: MetodoPago | string;
  NumeroRecibo: string;
  Estado: PlanillaLineaEstado;
  Observacion: string;
  CreadoEn: string;
  ActualizadoEn: string;
}

export interface GuardarTrabajadorPayload {
  ID?: string;
  Nombre: string;
  Activo: boolean;
  RecibeSueldo: boolean;
  TipoSueldo: TipoSueldo;
  ImporteMensual: number;
  PrecioHora: number;
  FrecuenciaPago: FrecuenciaPago;
  MetodoPago: MetodoPago | string;
  Observacion?: string;
}

export interface EliminarTrabajadorPayload {
  ID: string;
}

export interface GenerarPlanillaPayload {
  Anio: number;
  Mes: number;
  Observacion?: string;
}

export interface AgregarLineaPlanillaPayload {
  PlanillaID: string;
  TrabajadorID: string;
  Periodo: PlanillaPeriodo;
}

export interface EditarLineaPlanillaPayload {
  ID: string;
  Cantidad: number;
  Precio: number;
  MetodoPago: MetodoPago | string;
  Observacion?: string;
}

export interface EliminarLineaPlanillaPayload {
  ID: string;
}

export interface PagarLineaPlanillaPayload {
  ID: string;
  FechaPago: string;
  MetodoPago: MetodoPago | string;
}

export interface PagarLineaPlanillaResponseData {
  ID?: string;
  NumeroRecibo?: string;
  Estado?: PlanillaLineaEstado;
  FechaPago?: string;
  MetodoPago?: MetodoPago | string;
  linea?: PlanillaDetalle;
  registro?: PlanillaDetalle;
  [key: string]: unknown;
}

export interface EditarPagoPlanillaPayload {
  ID: string;
  FechaPago: string;
  MetodoPago: MetodoPago | string;
  Observacion?: string;
}

export interface AnularPagoPlanillaPayload {
  ID: string;
}

export interface EliminarPlanillaPayload {
  ID: string;
}

export interface EliminarPlanillaResponseData {
  ok: boolean;
  ID: string;
  Anio: number;
  Mes: number;
}

export interface CambiarEstadoPlanillaPayload {
  ID: string;
  Estado: PlanillaEstado;
}

export interface ConsultarPlanillaPayload {
  ID: string;
}

export interface ConsultarPlanillaResponseData {
  planilla: Planilla;
  lineas: PlanillaDetalle[];
  totalBs: number;
  pagadoBs: number;
  pendienteBs: number;
}

// --- 7. Ventas y Utilidades ---

export interface VentaMensual {
  ID: string;
  Anio: number;
  Mes: number;
  VentasEfectivo: number;
  VentasBanco: number;
  VentasCuenta: number;
  TotalVentas: number;
  Utilidades: number;
  Compras: number;
  Observacion: string;
  CreadoEn: string;
  ActualizadoEn: string;
}

export interface GuardarVentaPayload {
  ID?: string;
  Anio: number;
  Mes: number;
  VentasEfectivo: number;
  VentasBanco: number;
  VentasCuenta: number;
  Utilidades: number;
  Compras: number;
  Observacion?: string;
}

export interface EliminarVentaPayload {
  ID: string;
}

export interface ListarVentasPayload {
  Anio?: number;
}

export interface ResumenVentasPayload {
  Anio?: number;
  Desde?: string; // AAAA-MM
  Hasta?: string; // AAAA-MM
}

export interface VentasTotales {
  VentasEfectivo: number;
  VentasBanco: number;
  VentasCuenta: number;
  TotalVentas: number;
  Utilidades: number;
  Compras: number;
  MargenUtilidades: number;
}

export interface ResumenVentasResponseData {
  registros: VentaMensual[];
  totales: VentasTotales;
  MesesRegistrados: number;
}

export interface CompararVentasPayload {
  Anio: number;
  AnioAnterior?: number;
}

export interface ComparacionVentaMes {
  Mes: number;
  Actual: VentaMensual | null;
  Anterior: VentaMensual | null;
  DiferenciaVentas: number;
  VariacionVentas: number | null;
}

export interface CompararVentasResponseData {
  Anio: number;
  AnioAnterior: number;
  Actual: VentasTotales;
  Anterior: VentasTotales;
  Meses: ComparacionVentaMes[];
}

// --- 8. Reportes Administrativos ---

export interface ReportePeriodoPayload {
  Anio?: number;
  Mes?: number;
  Desde?: string; // AAAA-MM-DD
  Hasta?: string; // AAAA-MM-DD
}

export interface ReporteDeudasPayload extends ReportePeriodoPayload {
  AcreedorID?: string;
}

export interface ReporteDeudasRegistroGeneralItem {
  Fecha: string;
  Nombre: string;
  Detalle: string;
  Metodo: string;
  Prestamo: number;
  Devolucion: number;
  TC: number;
  Moneda?: DeudaMoneda | string;
  GrupoPagoID?: string;
  DeudaID?: string;
  PagoID?: string;
}

export interface ReporteDeudasSaldoItem {
  DeudaID: string;
  AcreedorID: string;
  Nombre: string;
  Moneda: DeudaMoneda | string;
  Saldo: number;
}

export interface ReporteDeudasTotales {
  PrestamosBs: number;
  PagosBs: number;
  InteresBs: number;
  CapitalBs: number;
  RegistroPrestamoBs: number;
  RegistroDevolucionBs: number;
  SaldoInicialBs?: number;
  SaldoInicialUSD?: number;
  SaldoBs: number;
  SaldoUSD: number;
}

export interface ReporteDeudasResponseData {
  recibidas: Deuda[];
  pagos: PagoDeuda[];
  acreedores: Record<string, unknown>[] | Acreedor[];
  registroGeneral: ReporteDeudasRegistroGeneralItem[];
  saldosAlInicio?: ReporteDeudasSaldoItem[];
  saldosAlCierre?: ReporteDeudasSaldoItem[];
  totales: ReporteDeudasTotales;
}

export type ReporteSueldosCriterio = 'PAGADO' | 'TRABAJADO';

export interface ReporteSueldosPayload extends ReportePeriodoPayload {
  TrabajadorID?: string;
  Criterio?: ReporteSueldosCriterio;
}

export interface ReporteSueldosResponseData {
  lineas: PlanillaDetalle[];
  trabajadores: Record<string, unknown>[] | Trabajador[];
  totalBs: number;
  pagadoBs: number;
}

export interface ReporteGeneralTotales {
  SueldosPagadosBs: number;
  PagosAcreedoresBs: number;
  InteresesBs: number;
  CapitalBs: number;
  TotalDesembolsosBs: number;
  VentasBs: number;
  UtilidadesBs: number;
  ComprasBs: number;
}

export interface ReporteGeneralResponseData {
  periodo: Record<string, unknown>;
  deudas: ReporteDeudasResponseData;
  sueldos: ReporteSueldosResponseData;
  ventas: ResumenVentasResponseData;
  criterioVentas: string;
  totales: ReporteGeneralTotales;
}

// --- Estado de datos administrativos en memoria ---

export interface AdminMemoryData {
  acreedores: Acreedor[];
  deudas: Deuda[];
  planes_pago: PlanPagoCuota[];
  pagos_deudas: PagoDeuda[];
  trabajadores: Trabajador[];
  planillas: Planilla[];
  planillas_detalle: PlanillaDetalle[];
  ventas_mensuales: VentaMensual[];
  versiones: SyncVersionsMap<AdminSyncModule>;
  snapshots: Partial<Record<AdminSyncModule, SyncSnapshot>>;
  lastSyncedAt: string | null;
  loadedModules?: AdminSyncModule[];
  moduleSyncedAt?: Partial<Record<AdminSyncModule, number>>;
}

export interface GeneralSyncState {
  versiones: SyncVersionsMap<GeneralSyncModule>;
  lastSyncedAt: string | null;
  moduleCounts: Partial<Record<GeneralSyncModule, number>>;
}

export interface GeneralMemoryData {
  records: RegistroItem[];
  options: BackendOptions;
  optionsLoadedFromServer: boolean;
  versiones: SyncVersionsMap<GeneralSyncModule>;
  moduleCounts: Partial<Record<GeneralSyncModule, number>>;
  lastSyncedAt: string | null;
  hasHydratedCache: boolean;
}

// --- 9. Cierre mensual centralizado e historial de modificaciones posteriores ---

export type CierreEstado = 'ABIERTO' | 'CERRADO';

export interface CierreMensual {
  /** Periodo en formato YYYY-MM (columna ID en Cierres_Mensuales) */
  ID: string;
  Anio: number;
  Mes: number;
  Estado: CierreEstado;
  ActualizadoEn?: string;
}

export interface HistorialPostCierreItem {
  ID: string;
  Fecha: string;
  Periodo: string;
  Anio: number;
  Mes: number;
  Modulo: string;
  Operacion: string;
  Anterior: string;
  Nuevo: string;
  Contabilizado: boolean;
  ActualizadoEn?: string;
}

export interface CambiarEstadoCierrePayload {
  Anio: number;
  Mes: number;
  Estado: CierreEstado;
}

export interface ContabilizarCierrePayload {
  ID: string;
}



