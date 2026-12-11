import {
  Acreedor,
  Deuda,
  DeudaMoneda,
  HistorialPostCierreItem,
  Trabajador,
} from '../types';
import {
  formatDateES,
  formatReceiptCurrency,
  MONTH_NAMES_ES,
} from './adminFormat';
import { parsePeriodId } from './cierreMensual';

export type AuditOperationCategory =
  | 'importacion'
  | 'creacion'
  | 'modificacion'
  | 'eliminacion';

export interface AuditLookupContext {
  acreedores?: Acreedor[];
  deudas?: Deuda[];
  trabajadores?: Trabajador[];
}

export interface AuditCxpMovementRow {
  id: string;
  fechaIso: string;
  fechaLabel: string;
  acreedorId: string;
  acreedorNombre: string;
  detalle: string;
  moneda: DeudaMoneda;
  prestamo: number;
  devolucion: number;
  metodoPago?: string;
  numeroRecibo?: string;
  grupoPagoId?: string;
  splitCount: number;
  tipo: 'PRESTAMO' | 'DEVOLUCION';
}

export interface AuditCurrencyTotals {
  moneda: DeudaMoneda;
  totalPrestamos: number;
  totalDevoluciones: number;
  /** Efecto neto sobre saldo por pagar: préstamos - devoluciones */
  efectoNeto: number;
}

export interface AuditFieldDiffRow {
  key: string;
  label: string;
  anterior: string;
  nuevo: string;
  changed: boolean;
  diferencia?: string;
}

export interface AuditAmountChangeSummary {
  moneda: DeudaMoneda;
  importeAnterior: number;
  importeNuevo: number;
  diferencia: number;
  /** Efecto contable estimado sobre saldo por pagar (+ aumenta deuda, - reduce deuda) */
  efectoEnSaldo?: number;
  etiquetaEfecto?: string;
}

export interface AuditDetailModel {
  category: AuditOperationCategory;
  operationLabel: string;
  moduleLabel: string;
  periodLabel: string;
  isCxp: boolean;
  summaryText: string;
  /** Movimientos estructurados (importaciones históricas, lotes, operaciones CXP) */
  movements: AuditCxpMovementRow[];
  hasMultipleAcreedores: boolean;
  currencyTotals: AuditCurrencyTotals[];
  /** Comparación legible de campos (modificaciones, altas/bajas individuales, otros módulos) */
  fieldRows: AuditFieldDiffRow[];
  amountChange?: AuditAmountChangeSummary;
  /** Nota informativa sobre el impacto contable en el período cerrado */
  accountingEffectNote?: string;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function toSafeString(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

function toSafeNumber(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/,/g, '').replace(/[^\d.-]/g, '').trim();
    const num = Number(cleaned);
    if (Number.isFinite(num)) return num;
  }
  return 0;
}

function hasNumericValue(v: unknown): boolean {
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string' && v.trim() !== '') {
    const cleaned = v.replace(/,/g, '').replace(/[^\d.-]/g, '').trim();
    return cleaned !== '' && Number.isFinite(Number(cleaned));
  }
  return false;
}

function normalizeMoneda(raw: unknown): DeudaMoneda {
  const s = toSafeString(raw).toUpperCase();
  if (s === 'USD' || s === 'US$' || s === '$US' || s === 'DOLAR' || s === 'DÓLAR' || s === 'DOLARES') {
    return 'USD';
  }
  return 'BS';
}

/**
 * Formatea cualquier representación de período (YYYY-MM, MM/YYYY, ISO 2026-01-01T08:00:00.000Z, Anio+Mes)
 * en español legible: "Enero 2026".
 */
export function formatAuditPeriodLabel(item: {
  Periodo?: string;
  Anio?: number;
  Mes?: number;
}): string {
  if (item.Anio && item.Mes && item.Mes >= 1 && item.Mes <= 12) {
    return `${MONTH_NAMES_ES[item.Mes - 1]} ${item.Anio}`;
  }
  const parsed = parsePeriodId(item.Periodo);
  if (parsed) {
    return `${MONTH_NAMES_ES[parsed.mes - 1]} ${parsed.anio}`;
  }
  const raw = toSafeString(item.Periodo);
  if (!raw) return '—';
  // Respaldo para fecha ISO completa (evitando desfase de huso horario al usar UTC cuando trae Z)
  const isoPrefix = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoPrefix) {
    const anio = Number(isoPrefix[1]);
    const mes = Number(isoPrefix[2]);
    if (anio > 2000 && mes >= 1 && mes <= 12) {
      return `${MONTH_NAMES_ES[mes - 1]} ${anio}`;
    }
  }
  return raw;
}

export function formatAuditModuleLabel(raw?: string): string {
  const s = toSafeString(raw);
  if (!s) return 'General';
  const norm = s.toLowerCase().replace(/\s+/g, '_');

  if (
    norm.includes('deuda') ||
    norm.includes('cuentas_por_pagar') ||
    norm.includes('cuentasporpagar') ||
    norm.includes('cxp') ||
    norm.includes('prestamo') ||
    norm.includes('pagos_deuda')
  ) {
    return 'Cuentas por pagar';
  }
  if (
    norm.includes('sueldo') ||
    norm.includes('planilla') ||
    norm.includes('trabajador')
  ) {
    return 'Sueldos';
  }
  if (norm.includes('venta') || norm.includes('utilidad')) {
    return 'Ventas y utilidades';
  }
  if (norm.includes('acreedor')) {
    return 'Clientes';
  }
  if (norm.includes('cierre')) {
    return 'Cierre mensual';
  }
  if (norm.includes('gasto')) return 'Gastos';
  if (norm.includes('inventario')) return 'Inventario';
  if (norm.includes('vencido')) return 'Vencidos';
  if (norm.includes('compra')) return 'Compras y construcción';
  if (norm.includes('bonific')) return 'Bonificaciones';

  const cleaned = s
    .replace(/^admin\./i, '')
    .replace(/[._-]+/g, ' ')
    .trim();
  if (!cleaned) return 'General';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function isCxpAuditModule(raw?: string): boolean {
  return formatAuditModuleLabel(raw) === 'Cuentas por pagar';
}

export function classifyAuditOperation(raw?: string): {
  category: AuditOperationCategory;
  label: string;
} {
  const s = toSafeString(raw);
  const upper = s
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (upper.includes('IMPORT')) {
    return { category: 'importacion', label: 'Importación histórica' };
  }
  if (
    upper.includes('ELIMIN') ||
    upper.includes('DELETE') ||
    upper.includes('ANUL') ||
    upper.includes('BORR') ||
    upper.includes('REMOVE')
  ) {
    if (upper.includes('PAGO_ACUMULADO') || upper.includes('PAGOACUMULADO')) {
      return { category: 'eliminacion', label: 'Eliminación de pago acumulado' };
    }
    if (upper.includes('PAGO')) {
      return { category: 'eliminacion', label: 'Eliminación de pago' };
    }
    if (upper.includes('DEUDA') || upper.includes('PRESTAMO')) {
      return { category: 'eliminacion', label: 'Eliminación de préstamo' };
    }
    return { category: 'eliminacion', label: 'Eliminación' };
  }
  if (
    upper.includes('EDIT') ||
    upper.includes('MODIF') ||
    upper.includes('UPDATE') ||
    upper.includes('CAMBIAR') ||
    upper.includes('ACTUALIZ')
  ) {
    if (upper.includes('PAGO_ACUMULADO') || upper.includes('PAGOACUMULADO')) {
      return { category: 'modificacion', label: 'Modificación de pago acumulado' };
    }
    if (upper.includes('PAGO')) {
      return { category: 'modificacion', label: 'Modificación de pago' };
    }
    if (upper.includes('CUOTA')) {
      return { category: 'modificacion', label: 'Cambio de cuota' };
    }
    if (upper.includes('DEUDA') || upper.includes('PRESTAMO')) {
      return { category: 'modificacion', label: 'Modificación de préstamo' };
    }
    return { category: 'modificacion', label: 'Modificación' };
  }
  if (
    upper.includes('CREAR') ||
    upper.includes('CREATE') ||
    upper.includes('NUEV') ||
    upper.includes('ALTA') ||
    upper.includes('REGISTR') ||
    upper.includes('PAGAR') ||
    upper.includes('PAGO') ||
    upper.includes('GENERAR') ||
    upper.includes('GUARDAR')
  ) {
    if (upper.includes('PAGAR_ACUMULADO') || upper.includes('PAGO_ACUMULADO') || upper.includes('PAGARACUMULADO')) {
      return { category: 'creacion', label: 'Registro de pago acumulado' };
    }
    if (upper.includes('PAGAR') || upper.includes('PAGO')) {
      return { category: 'creacion', label: 'Registro de pago' };
    }
    if (upper.includes('DEUDA') || upper.includes('PRESTAMO')) {
      return { category: 'creacion', label: 'Registro de préstamo' };
    }
    return { category: 'creacion', label: 'Registro nuevo' };
  }

  return { category: 'modificacion', label: 'Modificación' };
}

function parseRawAuditValue(raw?: string): unknown {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function extractIsoDateFromUnknown(raw: unknown): string {
  const s = toSafeString(raw);
  if (!s) return '';
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return s;
}

function buildLookupMaps(ctx?: AuditLookupContext) {
  const acreedorById = new Map<string, string>();
  for (const a of ctx?.acreedores || []) {
    if (a.ID) acreedorById.set(String(a.ID).trim(), a.Nombre);
  }
  const deudaById = new Map<string, Deuda>();
  for (const d of ctx?.deudas || []) {
    if (d.ID) deudaById.set(String(d.ID).trim(), d);
  }
  const trabajadorById = new Map<string, string>();
  for (const t of ctx?.trabajadores || []) {
    if (t.ID) trabajadorById.set(String(t.ID).trim(), t.Nombre);
  }
  return { acreedorById, deudaById, trabajadorById };
}

function resolveAcreedorName(
  record: Record<string, unknown>,
  lookups: ReturnType<typeof buildLookupMaps>
): { id: string; nombre: string } {
  const directName = toSafeString(
    record.AcreedorNombre ??
      record.NombreAcreedor ??
      record.acreedorNombre ??
      record.Cliente ??
      record.cliente ??
      record.Acreedor ??
      record.acreedor
  );
  // Si "Acreedor" parece un ID que existe en el mapa, resolverlo
  if (directName && lookups.acreedorById.has(directName)) {
    return { id: directName, nombre: lookups.acreedorById.get(directName)! };
  }

  let acreedorId = toSafeString(
    record.AcreedorID ?? record.acreedorId ?? record.acreedor_id
  );
  const deudaId = toSafeString(record.DeudaID ?? record.deudaId ?? record.deuda_id);

  if (!acreedorId && deudaId) {
    const linkedDeuda = lookups.deudaById.get(deudaId);
    if (linkedDeuda?.AcreedorID) {
      acreedorId = linkedDeuda.AcreedorID;
    }
  }

  if (acreedorId && lookups.acreedorById.has(acreedorId)) {
    return { id: acreedorId, nombre: lookups.acreedorById.get(acreedorId)! };
  }

  if (directName) {
    return { id: acreedorId, nombre: directName };
  }

  if (acreedorId) {
    return { id: acreedorId, nombre: acreedorId };
  }

  return { id: '', nombre: '—' };
}

interface RawExtractedMovement {
  id: string;
  fechaIso: string;
  acreedorId: string;
  acreedorNombre: string;
  detalle: string;
  moneda: DeudaMoneda;
  prestamo: number;
  devolucion: number;
  metodoPago: string;
  numeroRecibo: string;
  grupoPagoId: string;
  operacionRefId: string;
  creadoEn: string;
  deudaId: string;
  tipo: 'PRESTAMO' | 'DEVOLUCION';
}

function extractMovementFromObject(
  obj: Record<string, unknown>,
  lookups: ReturnType<typeof buildLookupMaps>,
  hintKind: 'auto' | 'prestamo' | 'devolucion',
  fallbackIndex: number,
  parentMeta?: { acreedorId?: string; acreedorNombre?: string; moneda?: DeudaMoneda }
): RawExtractedMovement | null {
  const moneda =
    obj.Moneda !== undefined || obj.moneda !== undefined
      ? normalizeMoneda(obj.Moneda ?? obj.moneda)
      : parentMeta?.moneda || 'BS';

  const resolvedAcreedor = resolveAcreedorName(obj, lookups);
  const acreedorId = resolvedAcreedor.id || parentMeta?.acreedorId || '';
  const acreedorNombre =
    resolvedAcreedor.nombre !== '—'
      ? resolvedAcreedor.nombre
      : parentMeta?.acreedorNombre || '—';

  const fechaIso = extractIsoDateFromUnknown(
    obj.FechaReal ??
      obj.FechaInicial ??
      obj.Fecha ??
      obj.fechaReal ??
      obj.fechaInicial ??
      obj.fecha ??
      obj.FechaMovimiento ??
      obj.fechaMovimiento
  );

  const detalle =
    toSafeString(
      obj.Detalle ??
        obj.detalle ??
        obj.Concepto ??
        obj.concepto ??
        obj.Descripcion ??
        obj.descripcion
    ) || '—';

  const metodoPago = toSafeString(
    obj.MetodoPago ?? obj.MetodoRecepcion ?? obj.metodoPago ?? obj.metodo
  );
  const numeroRecibo = toSafeString(
    obj.NumeroRecibo ?? obj.numeroRecibo ?? obj.Recibo ?? obj.recibo
  );
  const grupoPagoId = toSafeString(
    obj.GrupoPagoID ?? obj.grupoPagoId ?? obj.GrupoID ?? obj.grupoId
  );
  const operacionRefId = toSafeString(
    obj.PagoOriginalID ??
      obj.pagoOriginalId ??
      obj.OperacionID ??
      obj.operacionId ??
      obj.LotePagoID ??
      obj.lotePagoId
  );
  const creadoEn = toSafeString(obj.CreadoEn ?? obj.creadoEn);
  const deudaId = toSafeString(obj.DeudaID ?? obj.deudaId);
  const id = toSafeString(obj.ID ?? obj.id ?? obj.PagoID ?? obj.DeudaID) || `row-${fallbackIndex}`;

  // Determinar si es préstamo o devolución
  const explicitPrestamo = toSafeNumber(
    obj.Prestamo ??
      obj.prestamo ??
      obj.CapitalInicial ??
      obj.capitalInicial ??
      obj.ImporteOriginal ??
      obj.importeOriginal
  );
  const explicitDevolucion = toSafeNumber(
    obj.Devolucion ??
      obj.devolucion ??
      obj.ImportePago ??
      obj.importePago ??
      obj.Pago ??
      obj.pago
  );
  const genericAmount = toSafeNumber(obj.Importe ?? obj.importe ?? obj.Monto ?? obj.monto);

  const tipoRaw = toSafeString(
    obj.TipoMovimiento ?? obj.Tipo ?? obj.tipo ?? obj.TipoPago ?? obj.tipoPago ?? obj.Categoria
  ).toUpperCase();

  let prestamo = 0;
  let devolucion = 0;
  let tipo: 'PRESTAMO' | 'DEVOLUCION' = 'PRESTAMO';

  if (explicitPrestamo > 0 && explicitDevolucion <= 0) {
    prestamo = round2(explicitPrestamo);
    tipo = 'PRESTAMO';
  } else if (explicitDevolucion > 0 && explicitPrestamo <= 0) {
    devolucion = round2(explicitDevolucion);
    tipo = 'DEVOLUCION';
  } else if (hintKind === 'prestamo' && (explicitPrestamo > 0 || genericAmount > 0)) {
    prestamo = round2(explicitPrestamo || genericAmount);
    tipo = 'PRESTAMO';
  } else if (hintKind === 'devolucion' && (explicitDevolucion > 0 || genericAmount > 0)) {
    devolucion = round2(explicitDevolucion || genericAmount);
    tipo = 'DEVOLUCION';
  } else if (genericAmount > 0) {
    const looksLikePayment =
      tipoRaw.includes('PAGO') ||
      tipoRaw.includes('DEVOL') ||
      tipoRaw.includes('ABONO') ||
      tipoRaw.includes('EGRESO') ||
      tipoRaw.includes('SALIDA') ||
      tipoRaw === 'NORMAL' ||
      tipoRaw === 'ACUMULADO' ||
      tipoRaw === 'PROGRAMADO' ||
      tipoRaw === 'EXTRAORDINARIO';
    if (looksLikePayment) {
      devolucion = round2(genericAmount);
      tipo = 'DEVOLUCION';
    } else {
      prestamo = round2(genericAmount);
      tipo = 'PRESTAMO';
    }
  } else {
    return null;
  }

  return {
    id,
    fechaIso,
    acreedorId,
    acreedorNombre,
    detalle,
    moneda,
    prestamo,
    devolucion,
    metodoPago,
    numeroRecibo,
    grupoPagoId,
    operacionRefId,
    creadoEn,
    deudaId,
    tipo,
  };
}

/**
 * Agrupa únicamente las divisiones internas verificables de un mismo pago histórico.
 * REGLA ESTRICTA: nunca agrupa operaciones distintas solo por compartir la misma fecha.
 */
function collapseVerifiablePaymentSplits(
  rawList: RawExtractedMovement[]
): AuditCxpMovementRow[] {
  const result: AuditCxpMovementRow[] = [];
  const paymentGroupMap = new Map<string, number>();

  for (const m of rawList) {
    if (m.tipo === 'PRESTAMO') {
      result.push({
        id: m.id,
        fechaIso: m.fechaIso,
        fechaLabel: m.fechaIso ? formatDateES(m.fechaIso) : '—',
        acreedorId: m.acreedorId,
        acreedorNombre: m.acreedorNombre,
        detalle: m.detalle,
        moneda: m.moneda,
        prestamo: m.prestamo,
        devolucion: 0,
        metodoPago: m.metodoPago || undefined,
        numeroRecibo: m.numeroRecibo || undefined,
        splitCount: 1,
        tipo: 'PRESTAMO',
      });
      continue;
    }

    // Buscar una relación verificable entre divisiones internas de un mismo pago
    let verifiableKey: string | null = null;
    if (m.grupoPagoId) {
      verifiableKey = `grp:${m.grupoPagoId}:${m.moneda}`;
    } else if (m.operacionRefId) {
      verifiableKey = `op:${m.operacionRefId}:${m.moneda}`;
    } else if (m.numeroRecibo && m.fechaIso && m.acreedorId) {
      verifiableKey = `rec:${m.acreedorId}:${m.fechaIso}:${m.moneda}:${m.numeroRecibo.toUpperCase()}`;
    } else if (
      m.creadoEn &&
      m.acreedorId &&
      m.fechaIso &&
      m.deudaId &&
      m.detalle !== '—'
    ) {
      // Mismo instante exacto de creación (distribución automática interna del backend en varias deudas)
      const secTs = m.creadoEn.slice(0, 19);
      verifiableKey = `ts:${m.acreedorId}:${m.fechaIso}:${m.moneda}:${m.metodoPago}:${m.detalle.toLowerCase()}:${secTs}`;
    }

    if (verifiableKey && paymentGroupMap.has(verifiableKey)) {
      const existingIdx = paymentGroupMap.get(verifiableKey)!;
      const existing = result[existingIdx];
      existing.devolucion = round2(existing.devolucion + m.devolucion);
      existing.splitCount += 1;
      if (existing.detalle === '—' && m.detalle !== '—') {
        existing.detalle = m.detalle;
      }
      continue;
    }

    const row: AuditCxpMovementRow = {
      id: m.id,
      fechaIso: m.fechaIso,
      fechaLabel: m.fechaIso ? formatDateES(m.fechaIso) : '—',
      acreedorId: m.acreedorId,
      acreedorNombre: m.acreedorNombre,
      detalle: m.detalle,
      moneda: m.moneda,
      prestamo: 0,
      devolucion: m.devolucion,
      metodoPago: m.metodoPago || undefined,
      numeroRecibo: m.numeroRecibo || undefined,
      grupoPagoId: m.grupoPagoId || undefined,
      splitCount: 1,
      tipo: 'DEVOLUCION',
    };
    const newIndex = result.length;
    result.push(row);
    if (verifiableKey) {
      paymentGroupMap.set(verifiableKey, newIndex);
    }
  }

  // Ordenar cronológicamente (préstamos antes que devoluciones en la misma fecha, respetando orden original)
  return result
    .map((row, idx) => ({ row, idx }))
    .sort((a, b) => {
      if (a.row.fechaIso !== b.row.fechaIso) {
        return a.row.fechaIso.localeCompare(b.row.fechaIso);
      }
      return a.idx - b.idx;
    })
    .map((x) => x.row);
}

/**
 * Extrae una lista de movimientos de Cuentas por pagar desde cualquier estructura JSON
 * que envíe Apps Script en Anterior / Nuevo (importaciones históricas, lotes, distribuciones, etc.).
 */
function extractCxpMovementsFromPayload(
  payload: unknown,
  lookups: ReturnType<typeof buildLookupMaps>
): AuditCxpMovementRow[] {
  if (!payload || typeof payload !== 'object') return [];
  const extracted: RawExtractedMovement[] = [];
  let seq = 0;

  const visitArray = (
    arr: unknown[],
    hintKind: 'auto' | 'prestamo' | 'devolucion',
    parentMeta?: { acreedorId?: string; acreedorNombre?: string; moneda?: DeudaMoneda }
  ) => {
    for (const entry of arr) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const obj = entry as Record<string, unknown>;
      // Si un pago trae divisiones internas embebidas (`distribuciones` / `asignaciones` / `pagos`)
      const nestedSplits = obj.distribuciones ?? obj.asignaciones ?? obj.pagos;
      if (Array.isArray(nestedSplits) && nestedSplits.length > 0 && !hasNumericValue(obj.ImportePago ?? obj.Monto ?? obj.Importe)) {
        const subMeta = {
          acreedorId: toSafeString(obj.AcreedorID ?? obj.acreedorId) || parentMeta?.acreedorId,
          acreedorNombre: resolveAcreedorName(obj, lookups).nombre !== '—'
            ? resolveAcreedorName(obj, lookups).nombre
            : parentMeta?.acreedorNombre,
          moneda: obj.Moneda ? normalizeMoneda(obj.Moneda) : parentMeta?.moneda,
        };
        visitArray(nestedSplits, 'devolucion', subMeta);
        continue;
      }

      const mov = extractMovementFromObject(obj, lookups, hintKind, seq++, parentMeta);
      if (mov) extracted.push(mov);
    }
  };

  if (Array.isArray(payload)) {
    visitArray(payload, 'auto');
    return collapseVerifiablePaymentSplits(extracted);
  }

  const obj = payload as Record<string, unknown>;
  const parentAcreedor = resolveAcreedorName(obj, lookups);
  const parentMeta = {
    acreedorId: parentAcreedor.id || undefined,
    acreedorNombre: parentAcreedor.nombre !== '—' ? parentAcreedor.nombre : undefined,
    moneda: obj.Moneda !== undefined || obj.moneda !== undefined ? normalizeMoneda(obj.Moneda ?? obj.moneda) : undefined,
  };

  let foundCollection = false;
  const loanKeys = ['deudas', 'Deudas', 'prestamos', 'Prestamos'];
  const paymentKeys = ['pagos', 'Pagos', 'pagos_deudas', 'devoluciones', 'Devoluciones', 'distribuciones', 'Distribuciones'];
  const mixedKeys = ['movimientos', 'Movimientos', 'registros', 'Registros', 'operaciones', 'Operaciones', 'items', 'Items', 'detalle', 'Detalle'];

  for (const k of loanKeys) {
    if (Array.isArray(obj[k])) {
      foundCollection = true;
      visitArray(obj[k] as unknown[], 'prestamo', parentMeta);
    }
  }
  for (const k of paymentKeys) {
    if (Array.isArray(obj[k])) {
      foundCollection = true;
      visitArray(obj[k] as unknown[], 'devolucion', parentMeta);
    }
  }
  for (const k of mixedKeys) {
    if (Array.isArray(obj[k])) {
      foundCollection = true;
      visitArray(obj[k] as unknown[], 'auto', parentMeta);
    }
  }

  // Objeto con deuda y/o pago único anidado
  if (!foundCollection) {
    const singleLoan = obj.deuda ?? obj.Deuda ?? obj.prestamo ?? obj.Prestamo;
    const singlePayment = obj.pago ?? obj.Pago;
    if (singleLoan && typeof singleLoan === 'object' && !Array.isArray(singleLoan)) {
      const m = extractMovementFromObject(singleLoan as Record<string, unknown>, lookups, 'prestamo', seq++, parentMeta);
      if (m) extracted.push(m);
      foundCollection = true;
    }
    if (singlePayment && typeof singlePayment === 'object' && !Array.isArray(singlePayment)) {
      const m = extractMovementFromObject(singlePayment as Record<string, unknown>, lookups, 'devolucion', seq++, parentMeta);
      if (m) extracted.push(m);
      foundCollection = true;
    }
  }

  if (!foundCollection) {
    const single = extractMovementFromObject(obj, lookups, 'auto', seq++, parentMeta);
    if (single) extracted.push(single);
  }

  return collapseVerifiablePaymentSplits(extracted);
}

function computeCurrencyTotals(movements: AuditCxpMovementRow[]): AuditCurrencyTotals[] {
  const byMoneda = new Map<DeudaMoneda, { p: number; d: number }>();
  for (const m of movements) {
    const cur = byMoneda.get(m.moneda) || { p: 0, d: 0 };
    cur.p = round2(cur.p + m.prestamo);
    cur.d = round2(cur.d + m.devolucion);
    byMoneda.set(m.moneda, cur);
  }
  const order: DeudaMoneda[] = ['BS', 'USD'];
  const out: AuditCurrencyTotals[] = [];
  for (const mon of order) {
    const entry = byMoneda.get(mon);
    if (!entry) continue;
    out.push({
      moneda: mon,
      totalPrestamos: entry.p,
      totalDevoluciones: entry.d,
      efectoNeto: round2(entry.p - entry.d),
    });
  }
  return out;
}

const HUMAN_FIELD_LABELS: Record<string, string> = {
  AcreedorID: 'Acreedor',
  acreedorId: 'Acreedor',
  NombreAcreedor: 'Acreedor',
  AcreedorNombre: 'Acreedor',
  TrabajadorID: 'Trabajador',
  NombreTrabajador: 'Trabajador',
  FechaReal: 'Fecha del movimiento',
  FechaInicial: 'Fecha inicial',
  FechaPago: 'Fecha de pago',
  Fecha: 'Fecha',
  fecha: 'Fecha',
  Detalle: 'Detalle',
  detalle: 'Detalle',
  Concepto: 'Concepto',
  Moneda: 'Moneda',
  CapitalInicial: 'Préstamo (capital)',
  ImporteOriginal: 'Préstamo (capital)',
  ImportePago: 'Devolución (pago)',
  Importe: 'Importe',
  Monto: 'Importe',
  TotalBs: 'Total',
  TotalVentas: 'Ventas totales',
  Utilidad: 'Utilidad',
  MargenUtilidad: 'Margen de utilidad',
  MetodoPago: 'Método de pago',
  MetodoRecepcion: 'Método de recepción',
  TipoCambio: 'Tipo de cambio',
  TipoCambioInicial: 'Tipo de cambio',
  Interes: 'Interés',
  Capital: 'Capital',
  SaldoAnterior: 'Saldo anterior',
  SaldoRestante: 'Saldo restante',
  TasaAnual: 'Tasa anual',
  CuotaMensual: 'Cuota mensual',
  NumeroRecibo: 'Recibo N°',
  Observacion: 'Observación',
  Estado: 'Estado',
  Cantidad: 'Cantidad',
  Precio: 'Precio',
  Periodo: 'Período',
  Anio: 'Año',
  Mes: 'Mes',
};

const HIDDEN_TECHNICAL_KEYS = new Set([
  'ID',
  'id',
  'DeudaID',
  'deudaId',
  'PlanillaID',
  'CuotaID',
  'GrupoPagoID',
  'CreadoEn',
  'ActualizadoEn',
  'CapitalInicialBs',
  'ImporteBs',
  'InteresBs',
  'CapitalBs',
  'IntervaloDias',
  'Modalidad',
  'TipoPago',
]);

const CURRENCY_KEYS = new Set([
  'CapitalInicial',
  'ImportePago',
  'Importe',
  'Monto',
  'TotalBs',
  'TotalVentas',
  'Utilidad',
  'Interes',
  'Capital',
  'SaldoAnterior',
  'SaldoRestante',
  'CuotaMensual',
  'Precio',
  'Prestamo',
  'Devolucion',
]);

const DATE_KEYS = new Set([
  'FechaReal',
  'FechaInicial',
  'FechaPago',
  'Fecha',
  'fecha',
  'FechaProgramada',
  'FechaDesde',
  'FechaHasta',
]);

function formatReadableFieldValue(
  key: string,
  value: unknown,
  moneda: DeudaMoneda,
  lookups: ReturnType<typeof buildLookupMaps>
): string {
  if (value === null || value === undefined || value === '') return '—';

  if (Array.isArray(value)) {
    return `${value.length} elemento${value.length === 1 ? '' : 's'}`;
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const preview = toSafeString(
      rec.Nombre ?? rec.Detalle ?? rec.Concepto ?? rec.Descripcion ?? rec.Estado
    );
    if (preview) return preview;
    const keys = Object.keys(rec);
    return keys.length > 0 ? `${keys.length} dato${keys.length === 1 ? '' : 's'}` : '—';
  }

  const str = String(value).trim();
  if (!str) return '—';

  if (key === 'AcreedorID' || key === 'acreedorId') {
    return lookups.acreedorById.get(str) || str;
  }
  if (key === 'TrabajadorID' || key === 'trabajadorId') {
    return lookups.trabajadorById.get(str) || str;
  }
  if (key === 'Moneda') {
    return normalizeMoneda(str) === 'USD' ? 'USD' : 'Bs';
  }
  if (DATE_KEYS.has(key)) {
    const iso = extractIsoDateFromUnknown(str);
    return iso ? formatDateES(iso) : str;
  }
  if (CURRENCY_KEYS.has(key) && hasNumericValue(value)) {
    return formatReceiptCurrency(toSafeNumber(value), moneda);
  }
  if (key === 'TasaAnual' || key === 'MargenUtilidad') {
    return hasNumericValue(value) ? `${round2(toSafeNumber(value))}%` : str;
  }
  if (typeof value === 'boolean') {
    return value ? 'Sí' : 'No';
  }
  return str;
}

function getPrimaryAmountKey(obj: Record<string, unknown> | null): {
  key: string;
  amount: number;
  kind: 'prestamo' | 'devolucion' | 'generico';
} | null {
  if (!obj) return null;
  if (hasNumericValue(obj.ImportePago)) {
    return { key: 'ImportePago', amount: toSafeNumber(obj.ImportePago), kind: 'devolucion' };
  }
  if (hasNumericValue(obj.CapitalInicial)) {
    return { key: 'CapitalInicial', amount: toSafeNumber(obj.CapitalInicial), kind: 'prestamo' };
  }
  if (hasNumericValue(obj.Devolucion)) {
    return { key: 'Devolucion', amount: toSafeNumber(obj.Devolucion), kind: 'devolucion' };
  }
  if (hasNumericValue(obj.Prestamo)) {
    return { key: 'Prestamo', amount: toSafeNumber(obj.Prestamo), kind: 'prestamo' };
  }
  if (hasNumericValue(obj.TotalBs)) {
    return { key: 'TotalBs', amount: toSafeNumber(obj.TotalBs), kind: 'generico' };
  }
  if (hasNumericValue(obj.TotalVentas)) {
    return { key: 'TotalVentas', amount: toSafeNumber(obj.TotalVentas), kind: 'generico' };
  }
  if (hasNumericValue(obj.Importe ?? obj.Monto)) {
    return {
      key: obj.Importe !== undefined ? 'Importe' : 'Monto',
      amount: toSafeNumber(obj.Importe ?? obj.Monto),
      kind: 'generico',
    };
  }
  return null;
}

function buildFieldComparisonRows(
  anteriorObj: Record<string, unknown> | null,
  nuevoObj: Record<string, unknown> | null,
  lookups: ReturnType<typeof buildLookupMaps>
): { rows: AuditFieldDiffRow[]; amountChange?: AuditAmountChangeSummary } {
  const moneda = normalizeMoneda(
    nuevoObj?.Moneda ?? anteriorObj?.Moneda ?? nuevoObj?.moneda ?? anteriorObj?.moneda
  );

  const orderedKeys: string[] = [];
  const seen = new Set<string>();
  const addKeysFrom = (rec: Record<string, unknown> | null) => {
    if (!rec) return;
    for (const k of Object.keys(rec)) {
      if (seen.has(k) || HIDDEN_TECHNICAL_KEYS.has(k)) continue;
      // Omitir arreglos anidados ya representados en la tabla de movimientos
      if (Array.isArray(rec[k])) continue;
      seen.add(k);
      orderedKeys.push(k);
    }
  };
  addKeysFrom(anteriorObj);
  addKeysFrom(nuevoObj);

  // Priorizar campos más útiles al inicio
  const priority = [
    'AcreedorID',
    'NombreAcreedor',
    'TrabajadorID',
    'NombreTrabajador',
    'FechaReal',
    'FechaInicial',
    'FechaPago',
    'Fecha',
    'Detalle',
    'Concepto',
    'Moneda',
    'CapitalInicial',
    'ImportePago',
    'TotalBs',
    'TotalVentas',
    'Utilidad',
    'MetodoPago',
    'MetodoRecepcion',
    'TipoCambio',
    'Observacion',
    'Estado',
  ];
  orderedKeys.sort((a, b) => {
    const ia = priority.indexOf(a);
    const ib = priority.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });

  const rows: AuditFieldDiffRow[] = [];
  for (const key of orderedKeys) {
    const prevVal = anteriorObj ? anteriorObj[key] : undefined;
    const nextVal = nuevoObj ? nuevoObj[key] : undefined;
    const prevStr = formatReadableFieldValue(key, prevVal, moneda, lookups);
    const nextStr = formatReadableFieldValue(key, nextVal, moneda, lookups);
    if (prevStr === '—' && nextStr === '—') continue;

    let diferencia: string | undefined;
    if (CURRENCY_KEYS.has(key) && hasNumericValue(prevVal) && hasNumericValue(nextVal)) {
      const diff = round2(toSafeNumber(nextVal) - toSafeNumber(prevVal));
      if (diff !== 0) {
        const sign = diff > 0 ? '+' : '-';
        diferencia = `${sign}${formatReceiptCurrency(Math.abs(diff), moneda)}`;
      }
    }

    rows.push({
      key,
      label: HUMAN_FIELD_LABELS[key] || key.replace(/([a-z])([A-Z])/g, '$1 $2'),
      anterior: prevStr,
      nuevo: nextStr,
      changed: prevStr !== nextStr,
      diferencia,
    });
  }

  // Calcular resumen de importe anterior / nuevo / diferencia
  const prevAmt = getPrimaryAmountKey(anteriorObj);
  const nextAmt = getPrimaryAmountKey(nuevoObj);
  let amountChange: AuditAmountChangeSummary | undefined;

  if (prevAmt && nextAmt) {
    const diff = round2(nextAmt.amount - prevAmt.amount);
    const kind = nextAmt.kind !== 'generico' ? nextAmt.kind : prevAmt.kind;
    let efectoEnSaldo: number | undefined;
    let etiquetaEfecto: string | undefined;
    if (kind === 'prestamo') {
      efectoEnSaldo = diff;
      etiquetaEfecto =
        diff === 0
          ? 'Sin variación en el saldo por pagar'
          : diff > 0
            ? `Aumenta el saldo por pagar en ${formatReceiptCurrency(diff, moneda)}`
            : `Reduce el saldo por pagar en ${formatReceiptCurrency(Math.abs(diff), moneda)}`;
    } else if (kind === 'devolucion') {
      efectoEnSaldo = round2(-diff);
      etiquetaEfecto =
        diff === 0
          ? 'Sin variación en el saldo por pagar'
          : diff > 0
            ? `Reduce el saldo por pagar en ${formatReceiptCurrency(diff, moneda)}`
            : `Aumenta el saldo por pagar en ${formatReceiptCurrency(Math.abs(diff), moneda)}`;
    }
    amountChange = {
      moneda,
      importeAnterior: round2(prevAmt.amount),
      importeNuevo: round2(nextAmt.amount),
      diferencia: diff,
      efectoEnSaldo,
      etiquetaEfecto,
    };
  } else if (!prevAmt && nextAmt) {
    const efectoEnSaldo =
      nextAmt.kind === 'prestamo'
        ? round2(nextAmt.amount)
        : nextAmt.kind === 'devolucion'
          ? round2(-nextAmt.amount)
          : undefined;
    amountChange = {
      moneda,
      importeAnterior: 0,
      importeNuevo: round2(nextAmt.amount),
      diferencia: round2(nextAmt.amount),
      efectoEnSaldo,
      etiquetaEfecto:
        nextAmt.kind === 'prestamo'
          ? `Aumenta el saldo por pagar en ${formatReceiptCurrency(nextAmt.amount, moneda)}`
          : nextAmt.kind === 'devolucion'
            ? `Reduce el saldo por pagar en ${formatReceiptCurrency(nextAmt.amount, moneda)}`
            : undefined,
    };
  } else if (prevAmt && !nextAmt) {
    const efectoEnSaldo =
      prevAmt.kind === 'prestamo'
        ? round2(-prevAmt.amount)
        : prevAmt.kind === 'devolucion'
          ? round2(prevAmt.amount)
          : undefined;
    amountChange = {
      moneda,
      importeAnterior: round2(prevAmt.amount),
      importeNuevo: 0,
      diferencia: round2(-prevAmt.amount),
      efectoEnSaldo,
      etiquetaEfecto:
        prevAmt.kind === 'prestamo'
          ? `Revierte préstamo: reduce saldo por pagar en ${formatReceiptCurrency(prevAmt.amount, moneda)}`
          : prevAmt.kind === 'devolucion'
            ? `Revierte devolución: aumenta saldo por pagar en ${formatReceiptCurrency(prevAmt.amount, moneda)}`
            : undefined,
    };
  }

  return { rows, amountChange };
}

/**
 * Construye el modelo completo, limpio y comprensible para la tabla principal
 * y la ventana de detalle de un registro del Historial posterior al cierre.
 */
export function buildAuditDetailModel(
  item: HistorialPostCierreItem,
  ctx?: AuditLookupContext
): AuditDetailModel {
  const lookups = buildLookupMaps(ctx);
  const { category, label: operationLabel } = classifyAuditOperation(item.Operacion);
  const moduleLabel = formatAuditModuleLabel(item.Modulo);
  const periodLabel = formatAuditPeriodLabel(item);
  const isCxp = isCxpAuditModule(item.Modulo);

  const parsedAnterior = parseRawAuditValue(item.Anterior);
  const parsedNuevo = parseRawAuditValue(item.Nuevo);

  const anteriorObj =
    parsedAnterior && typeof parsedAnterior === 'object' && !Array.isArray(parsedAnterior)
      ? (parsedAnterior as Record<string, unknown>)
      : null;
  const nuevoObj =
    parsedNuevo && typeof parsedNuevo === 'object' && !Array.isArray(parsedNuevo)
      ? (parsedNuevo as Record<string, unknown>)
      : null;

  // Extraer tabla de movimientos para Cuentas por pagar (especialmente importaciones históricas y lotes)
  let movements: AuditCxpMovementRow[] = [];
  if (isCxp) {
    const primarySource =
      category === 'eliminacion' ? parsedAnterior : parsedNuevo ?? parsedAnterior;
    movements = extractCxpMovementsFromPayload(primarySource, lookups);
  }

  const currencyTotals = computeCurrencyTotals(movements);
  const distinctAcreedores = new Set(
    movements.map((m) => m.acreedorNombre).filter((n) => n && n !== '—')
  );
  const hasMultipleAcreedores = distinctAcreedores.size > 1;

  const { rows: fieldRows, amountChange } = buildFieldComparisonRows(
    anteriorObj,
    nuevoObj,
    lookups
  );

  // Construir resumen claro en español para la tabla principal (nunca [object Object])
  let summaryText = '—';
  if (isCxp && movements.length > 0) {
    if (category === 'importacion' || movements.length > 1) {
      const acreedorPrefix =
        distinctAcreedores.size === 1
          ? `${Array.from(distinctAcreedores)[0]} · `
          : distinctAcreedores.size > 1
            ? `${distinctAcreedores.size} clientes · `
            : '';
      const totalsSummary = currencyTotals
        .map((ct) => {
          const parts: string[] = [];
          if (ct.totalPrestamos > 0) {
            parts.push(`Préstamos ${formatReceiptCurrency(ct.totalPrestamos, ct.moneda)}`);
          }
          if (ct.totalDevoluciones > 0) {
            parts.push(`Devoluciones ${formatReceiptCurrency(ct.totalDevoluciones, ct.moneda)}`);
          }
          return parts.join(' / ');
        })
        .filter(Boolean)
        .join(' · ');
      summaryText = `${acreedorPrefix}${movements.length} movimiento${movements.length === 1 ? '' : 's'}${totalsSummary ? ` · ${totalsSummary}` : ''}`;
    } else {
      const m = movements[0];
      const parts: string[] = [];
      if (m.acreedorNombre !== '—') parts.push(m.acreedorNombre);
      if (m.detalle !== '—') parts.push(m.detalle);
      if (category === 'modificacion' && amountChange && amountChange.diferencia !== 0) {
        parts.push(
          `${formatReceiptCurrency(amountChange.importeAnterior, amountChange.moneda)} → ${formatReceiptCurrency(amountChange.importeNuevo, amountChange.moneda)}`
        );
      } else if (m.prestamo > 0) {
        parts.push(`Préstamo ${formatReceiptCurrency(m.prestamo, m.moneda)}`);
      } else if (m.devolucion > 0) {
        parts.push(`Devolución ${formatReceiptCurrency(m.devolucion, m.moneda)}`);
      }
      summaryText = parts.join(' · ') || 'Movimiento de cuentas por pagar';
    }
  } else if (fieldRows.length > 0) {
    const changedOnly = fieldRows.filter((r) => r.changed);
    const sourceRows = changedOnly.length > 0 ? changedOnly : fieldRows;
    summaryText = sourceRows
      .slice(0, 3)
      .map((r) =>
        category === 'modificacion' && r.anterior !== '—' && r.nuevo !== '—' && r.anterior !== r.nuevo
          ? `${r.label}: ${r.anterior} → ${r.nuevo}`
          : `${r.label}: ${r.nuevo !== '—' ? r.nuevo : r.anterior}`
      )
      .join(' · ');
  } else if (typeof parsedNuevo === 'string' && parsedNuevo) {
    summaryText = parsedNuevo;
  } else if (typeof parsedAnterior === 'string' && parsedAnterior) {
    summaryText = parsedAnterior;
  }

  // Nota de efecto contable sobre el período cerrado
  let accountingEffectNote: string | undefined;
  if (isCxp && (category === 'importacion' || movements.length > 1) && currencyTotals.length > 0) {
    const lines = currencyTotals.map((ct) => {
      const sign = ct.efectoNeto > 0 ? '+' : ct.efectoNeto < 0 ? '-' : '';
      const dir =
        ct.efectoNeto > 0
          ? 'incremento en saldo por pagar'
          : ct.efectoNeto < 0
            ? 'reducción en saldo por pagar'
            : 'efecto neto neutro';
      return `${sign}${formatReceiptCurrency(Math.abs(ct.efectoNeto), ct.moneda)} (${dir})`;
    });
    accountingEffectNote = `Efecto neto en ${periodLabel}: ${lines.join(' · ')}`;
  } else if (amountChange?.etiquetaEfecto) {
    accountingEffectNote = `${amountChange.etiquetaEfecto} (${periodLabel})`;
  }

  return {
    category,
    operationLabel,
    moduleLabel,
    periodLabel,
    isCxp,
    summaryText,
    movements,
    hasMultipleAcreedores,
    currencyTotals,
    fieldRows,
    amountChange,
    accountingEffectNote,
  };
}
