import { Planilla, PlanillaDetalle, Trabajador } from '../types';
import {
  formatDateES,
  formatHours,
  formatReceiptBs,
  getLocalTodayISO,
  getMonthName,
} from './adminFormat';
import { getDaysInMonth, toCalendarISO as toIsoDate } from './calendarDate';
import type { PrintableDocument } from '../components/admin/PrintDocumentModal';

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export type ReportPeriodMode = 'todas' | 'mensual' | 'anual' | 'personalizado';
export type SueldosReportCriterio = 'PAGADO' | 'TRABAJADO';
export type SueldosWorkerStatusFilter = 'ACTIVOS' | 'INACTIVOS' | 'TODOS';

export interface ResolvedSalaryConcept {
  concepto: string;
  conceptoSinHoras: string;
  observacionRestante: string;
  isSpecialConcept: boolean;
  isNonHourlyConcept: boolean;
  periodoLabel: string;
}

export interface SueldosReportMovementRow {
  id: string;
  trabajadorId: string;
  nombre: string;
  fechaPagoISO: string;
  fechaPagoDisplay: string;
  fechaReferenciaISO: string;
  concepto: string;
  observacionRestante: string;
  metodoPago: string;
  importe: number;
  estado: 'PAGADO' | 'PENDIENTE';
  numeroRecibo?: string;
  periodoLabel: string;
  line: PlanillaDetalle;
  planilla?: Planilla;
}

export interface SueldosReportWorkerSummaryRow {
  trabajadorId: string;
  nombre: string;
  activo: boolean;
  cantidadRegistros: number;
  cantidadPagados: number;
  cantidadPendientes: number;
  totalPagado: number;
  totalPendiente: number;
  movimientos: SueldosReportMovementRow[];
}

export interface SueldosReportComputedData {
  periodLabel: string;
  desdeISO: string;
  hastaISO: string;
  pagos: SueldosReportMovementRow[];
  resumenTrabajadores: SueldosReportWorkerSummaryRow[];
  totalPagado: number;
  totalPendiente: number;
  totalRegistrosPagados: number;
  totalTrabajadores: number;
}

function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const NON_HOURLY_CONCEPT_REGEX =
  /\b(aguinaldos?|bonos?|bonificaciones?|finiquitos?|liquidaciones?|adelantos?|anticipos?|vacaciones?|vacacion|primas?|indemnizaciones?|indemnizacion|desahucios?|retroactivos?|reintegros?|reembolsos?|comisiones?|comision|incentivos?|viaticos?|extraordinarios?|gratificaciones?|gratificacion)\b/i;

const SPECIAL_CONCEPT_REGEX =
  /\b(aguinaldos?|bonos?|bonificaciones?|finiquitos?|liquidaciones?|adelantos?|anticipos?|vacaciones?|vacacion|primas?|indemnizaciones?|indemnizacion|desahucios?|retroactivos?|reintegros?|reembolsos?|comisiones?|comision|incentivos?|viaticos?|horas?\s+extras?|extraordinarios?|sueldos?|salarios?|quincenas?|mensualidades?|jornales?|gratificaciones?|gratificacion)\b/i;

const SEPARATOR_REGEX = /\s+(?:\||—|–|-)\s+|;\s+|\r?\n+/;

/**
 * Construye la etiqueta legible del período de planilla (ej. "Noviembre 2025").
 */
export function buildSalaryPeriodLabel(
  line: PlanillaDetalle,
  planilla?: Planilla | null
): string {
  if (planilla && planilla.Anio > 0 && planilla.Mes >= 1 && planilla.Mes <= 12) {
    return `${getMonthName(planilla.Mes)} ${planilla.Anio}`;
  }
  const refIso = toIsoDate(line.FechaDesde) || toIsoDate(line.FechaHasta) || toIsoDate(line.FechaPago);
  if (refIso && /^\d{4}-\d{2}-\d{2}$/.test(refIso)) {
    const year = Number(refIso.slice(0, 4));
    const month = Number(refIso.slice(5, 7));
    if (year > 0 && month >= 1 && month <= 12) {
      return `${getMonthName(month)} ${year}`;
    }
  }
  return '';
}

function formatPeriodoSuffix(periodo?: string): string {
  const p = String(periodo || '').toUpperCase();
  if (p === 'PRIMERA') return ' (1ª quincena)';
  if (p === 'SEGUNDA') return ' (2ª quincena)';
  return '';
}

/**
 * Extrae el concepto real de pago de sueldo/aguinaldo/bono/finiquito/etc.
 * a partir de Observacion y los datos de planilla, sin alterar los datos guardados
 * y evitando duplicar texto en la columna Observación del recibo.
 */
export function resolveSalaryConceptAndNotes(
  line: PlanillaDetalle,
  planilla?: Planilla | null,
  observacionOverride?: string
): ResolvedSalaryConcept {
  const rawObs = String(
    observacionOverride !== undefined ? observacionOverride : line.Observacion || ''
  ).trim();
  const periodoLabel = buildSalaryPeriodLabel(line, planilla);

  if (rawObs) {
    const parts = rawObs
      .split(SEPARATOR_REGEX)
      .map((p) => p.trim())
      .filter(Boolean);
    const firstPart = parts[0] || rawObs;
    const normalizedFirst = stripDiacritics(firstPart);
    const normalizedFull = stripDiacritics(rawObs);

    if (SPECIAL_CONCEPT_REGEX.test(normalizedFirst)) {
      const rest = parts.slice(1).join(' — ').trim();
      const observacionRestante =
        rest && stripDiacritics(rest) !== normalizedFirst ? rest : '';
      return {
        concepto: firstPart,
        conceptoSinHoras: firstPart,
        observacionRestante,
        isSpecialConcept: true,
        isNonHourlyConcept: NON_HOURLY_CONCEPT_REGEX.test(normalizedFirst),
        periodoLabel,
      };
    }

    // Caso en que la observación completa es corta y menciona un concepto especial sin separadores
    if (parts.length === 1 && rawObs.length <= 70 && SPECIAL_CONCEPT_REGEX.test(normalizedFull)) {
      return {
        concepto: rawObs,
        conceptoSinHoras: rawObs,
        observacionRestante: '',
        isSpecialConcept: true,
        isNonHourlyConcept: NON_HOURLY_CONCEPT_REGEX.test(normalizedFull),
        periodoLabel,
      };
    }
  }

  const quincenaSuffix = formatPeriodoSuffix(line.Periodo);
  let concepto: string;
  let conceptoSinHoras: string;
  if (String(line.TipoSueldo || '').toUpperCase() === 'HORA') {
    const horas = Number(line.Cantidad) || 0;
    const precio = Number(line.Precio) || 0;
    const horasPart = horas > 0 && precio > 0 ? ` (${formatHours(horas)} h)` : '';
    conceptoSinHoras = periodoLabel
      ? `Sueldo por hora — ${periodoLabel}${quincenaSuffix}`
      : `Sueldo por hora${quincenaSuffix}`;
    concepto = `${conceptoSinHoras}${horasPart}`;
  } else {
    conceptoSinHoras = periodoLabel
      ? `Sueldo — ${periodoLabel}${quincenaSuffix}`
      : `Sueldo${quincenaSuffix}`;
    concepto = conceptoSinHoras;
  }

  const observacionRestante =
    rawObs &&
    stripDiacritics(rawObs) !== stripDiacritics(concepto) &&
    stripDiacritics(rawObs) !== stripDiacritics(conceptoSinHoras)
      ? rawObs
      : '';

  return {
    concepto,
    conceptoSinHoras,
    observacionRestante,
    isSpecialConcept: false,
    isNonHourlyConcept: false,
    periodoLabel,
  };
}

/**
 * Construye el recibo oficial de pago de sueldos con formato unificado:
 * tabla horizontal de 6 columnas (Fecha | Concepto | Observación | Horas | Precio/hora | Importe),
 * símbolo de moneda detrás del importe, sin bloque inferior redundante de Observación,
 * y mostrando Horas y Precio/hora únicamente cuando existe dato real de pago por hora.
 */
export function buildSalaryReceiptDoc(params: {
  line: PlanillaDetalle;
  planilla?: Planilla | null;
  fechaPagoOverride?: string;
  metodoPagoOverride?: string;
  numeroReciboOverride?: string;
  observacionOverride?: string;
}): PrintableDocument {
  const {
    line,
    planilla,
    fechaPagoOverride,
    metodoPagoOverride,
    numeroReciboOverride,
    observacionOverride,
  } = params;

  const fechaRaw = fechaPagoOverride || line.FechaPago || getLocalTodayISO();
  const fechaDisplay = formatDateES(fechaRaw);
  const metodoPago = String(metodoPagoOverride || line.MetodoPago || 'Efectivo').trim() || 'Efectivo';
  const numeroRecibo = (numeroReciboOverride ?? line.NumeroRecibo ?? '').trim() || undefined;
  const resolved = resolveSalaryConceptAndNotes(line, planilla, observacionOverride);
  const importeFormatted = formatReceiptBs(line.TotalBs);

  const cantidadNum = Number(line.Cantidad);
  const precioNum = Number(line.Precio);
  const hasRealHourlyData =
    String(line.TipoSueldo || '').toUpperCase() === 'HORA' &&
    !resolved.isNonHourlyConcept &&
    Number.isFinite(cantidadNum) &&
    cantidadNum > 0 &&
    Number.isFinite(precioNum) &&
    precioNum > 0;

  return {
    format: 'half-a4',
    title: 'RECIBO DE PAGO',
    receiptNumber: numeroRecibo,
    date: fechaDisplay,
    receipt: {
      moduleSubtitle: 'Sueldos',
      receiptLayout: 'salary',
      metaLines: [
        { label: 'Trabajador', value: line.NombreTrabajador || '—' },
        { label: 'Método de pago', value: metodoPago },
      ],
      detailRows: [],
      salaryTableRow: {
        fecha: fechaDisplay,
        concepto: resolved.conceptoSinHoras,
        observacion: resolved.observacionRestante || '—',
        horas: hasRealHourlyData ? formatHours(cantidadNum) : '—',
        precioHora: hasRealHourlyData ? formatReceiptBs(precioNum) : '—',
        importe: importeFormatted,
      },
      totalLabel: 'TOTAL PAGADO',
      totalValue: importeFormatted,
    },
    notes: undefined,
    showSignature: true,
    signatureLeftLabel: 'Pagado por — Tienda Ibnias',
    signatureRightLabel: `Recibido conforme — ${line.NombreTrabajador || 'Trabajador'}`,
  };
}

export function resolveReportPeriodBounds(params: {
  periodMode: ReportPeriodMode;
  anio: number;
  mes: number;
  desde: string;
  hasta: string;
}): { desdeISO: string; hastaISO: string; periodLabel: string } {
  const { periodMode, anio, mes, desde, hasta } = params;
  if (periodMode === 'todas') {
    return { desdeISO: '', hastaISO: '', periodLabel: 'Todas las fechas' };
  }
  if (periodMode === 'anual') {
    return {
      desdeISO: `${anio}-01-01`,
      hastaISO: `${anio}-12-31`,
      periodLabel: `Año ${anio}`,
    };
  }
  if (periodMode === 'mensual') {
    const mm = String(mes).padStart(2, '0');
    const lastDay = String(getDaysInMonth(anio, mes)).padStart(2, '0');
    return {
      desdeISO: `${anio}-${mm}-01`,
      hastaISO: `${anio}-${mm}-${lastDay}`,
      periodLabel: `${getMonthName(mes)} ${anio}`,
    };
  }
  const cleanDesde = toIsoDate(desde);
  const cleanHasta = toIsoDate(hasta);
  const label =
    cleanDesde && cleanHasta
      ? `${formatDateES(cleanDesde)} al ${formatDateES(cleanHasta)}`
      : cleanDesde
      ? `Desde ${formatDateES(cleanDesde)}`
      : cleanHasta
      ? `Hasta ${formatDateES(cleanHasta)}`
      : 'Rango personalizado';
  return { desdeISO: cleanDesde, hastaISO: cleanHasta, periodLabel: label };
}

function getLineWorkedDateISO(line: PlanillaDetalle, planilla?: Planilla): string {
  if (planilla && planilla.Anio > 0 && planilla.Mes >= 1 && planilla.Mes <= 12) {
    const mm = String(planilla.Mes).padStart(2, '0');
    const day = line.Periodo === 'SEGUNDA' ? '16' : '01';
    return `${planilla.Anio}-${mm}-${day}`;
  }
  return toIsoDate(line.FechaDesde) || toIsoDate(line.FechaHasta) || toIsoDate(line.FechaPago);
}

function matchesDateRange(dateISO: string, desdeISO: string, hastaISO: string): boolean {
  if (!desdeISO && !hastaISO) return true;
  if (!dateISO) return false;
  if (desdeISO && dateISO < desdeISO) return false;
  if (hastaISO && dateISO > hastaISO) return false;
  return true;
}

/**
 * Calcula localmente el Reporte de Sueldos a partir de los datos cacheados en memoria,
 * evitando peticiones innecesarias al servidor al cambiar vista, período, criterio o estado del trabajador.
 * El estado del trabajador (Activos / Inactivos / Todos) se evalúa según el estado actual de Trabajador.Activo.
 */
export function buildSueldosReportData(params: {
  trabajadores: Trabajador[];
  planillas: Planilla[];
  lineas: PlanillaDetalle[];
  periodMode: ReportPeriodMode;
  anio: number;
  mes: number;
  desde: string;
  hasta: string;
  trabajadorId?: string;
  criterio: SueldosReportCriterio;
  workerStatusFilter?: SueldosWorkerStatusFilter;
}): SueldosReportComputedData {
  const {
    trabajadores,
    planillas,
    lineas,
    periodMode,
    anio,
    mes,
    desde,
    hasta,
    trabajadorId = '',
    criterio,
    workerStatusFilter = 'TODOS',
  } = params;

  const { desdeISO, hastaISO, periodLabel } = resolveReportPeriodBounds({
    periodMode,
    anio,
    mes,
    desde,
    hasta,
  });

  const planillaById = new Map<string, Planilla>();
  for (const p of planillas) {
    planillaById.set(p.ID, p);
  }

  const trabajadorNameById = new Map<string, string>();
  const trabajadorActiveById = new Map<string, boolean>();
  const trabajadorActiveByName = new Map<string, boolean>();
  for (const t of trabajadores) {
    trabajadorNameById.set(t.ID, t.Nombre);
    trabajadorActiveById.set(t.ID, Boolean(t.Activo));
    const normName = stripDiacritics(String(t.Nombre || '').trim());
    if (normName) trabajadorActiveByName.set(normName, Boolean(t.Activo));
  }

  const resolveWorkerIsActive = (id: string, nombre: string): boolean => {
    if (id && trabajadorActiveById.has(id)) {
      return trabajadorActiveById.get(id)!;
    }
    const normName = stripDiacritics(nombre.trim());
    if (normName && trabajadorActiveByName.has(normName)) {
      return trabajadorActiveByName.get(normName)!;
    }
    return trabajadores.length === 0;
  };

  const pagos: SueldosReportMovementRow[] = [];
  const workerMap = new Map<string, SueldosReportWorkerSummaryRow>();

  const ensureWorker = (
    id: string,
    nombre: string,
    activo: boolean
  ): SueldosReportWorkerSummaryRow => {
    const key = id || `NAME:${nombre.toLowerCase()}`;
    let existing = workerMap.get(key);
    if (!existing) {
      existing = {
        trabajadorId: id,
        nombre,
        activo,
        cantidadRegistros: 0,
        cantidadPagados: 0,
        cantidadPendientes: 0,
        totalPagado: 0,
        totalPendiente: 0,
        movimientos: [],
      };
      workerMap.set(key, existing);
    }
    return existing;
  };

  for (const line of lineas) {
    if (trabajadorId && line.TrabajadorID !== trabajadorId) continue;

    const planilla = planillaById.get(line.PlanillaID);
    const nombre =
      (line.NombreTrabajador || '').trim() ||
      trabajadorNameById.get(line.TrabajadorID) ||
      'Trabajador';

    const workerIsActive = resolveWorkerIsActive(line.TrabajadorID, nombre);
    if (workerStatusFilter === 'ACTIVOS' && !workerIsActive) continue;
    if (workerStatusFilter === 'INACTIVOS' && workerIsActive) continue;

    const isPaid = String(line.Estado || '').toUpperCase() === 'PAGADO';
    const fechaPagoISO = toIsoDate(line.FechaPago);
    const workedDateISO = getLineWorkedDateISO(line, planilla);

    // Determinar si corresponde al período según el criterio seleccionado
    let matchesPeriod = false;
    if (periodMode === 'todas') {
      matchesPeriod = true;
    } else if (criterio === 'PAGADO') {
      // Para pagos usamos FechaPago; para pendientes usamos su período trabajado para no ocultar saldos pendientes del período
      if (isPaid) {
        matchesPeriod = matchesDateRange(fechaPagoISO || workedDateISO, desdeISO, hastaISO);
      } else {
        matchesPeriod = matchesDateRange(workedDateISO, desdeISO, hastaISO);
      }
    } else {
      // CRITERIO TRABAJADO ("Por período de sueldo")
      if (periodMode === 'mensual' && planilla) {
        matchesPeriod =
          Number(planilla.Anio) === Number(anio) && Number(planilla.Mes) === Number(mes);
      } else if (periodMode === 'anual' && planilla) {
        matchesPeriod = Number(planilla.Anio) === Number(anio);
      } else {
        matchesPeriod = matchesDateRange(workedDateISO, desdeISO, hastaISO);
      }
    }

    if (!matchesPeriod) continue;

    const resolved = resolveSalaryConceptAndNotes(line, planilla);
    const importe = round2(Number(line.TotalBs) || 0);
    const effectiveDateISO = isPaid ? fechaPagoISO || workedDateISO : workedDateISO;
    const row: SueldosReportMovementRow = {
      id: line.ID,
      trabajadorId: line.TrabajadorID,
      nombre,
      fechaPagoISO: effectiveDateISO,
      fechaPagoDisplay: isPaid
        ? formatDateES(fechaPagoISO || workedDateISO)
        : 'Pendiente',
      fechaReferenciaISO: workedDateISO,
      concepto: resolved.concepto,
      observacionRestante: resolved.observacionRestante,
      metodoPago: isPaid ? String(line.MetodoPago || 'Efectivo').trim() || 'Efectivo' : '—',
      importe,
      estado: isPaid ? 'PAGADO' : 'PENDIENTE',
      numeroRecibo: (line.NumeroRecibo || '').trim() || undefined,
      periodoLabel: resolved.periodoLabel,
      line,
      planilla,
    };

    const worker = ensureWorker(line.TrabajadorID, nombre, workerIsActive);
    worker.cantidadRegistros += 1;
    worker.movimientos.push(row);

    if (isPaid) {
      pagos.push(row);
      worker.cantidadPagados += 1;
      worker.totalPagado = round2(worker.totalPagado + importe);
    } else {
      worker.cantidadPendientes += 1;
      worker.totalPendiente = round2(worker.totalPendiente + importe);
    }
  }

  // Ordenar pagos del más reciente al más antiguo para consulta ágil (especialmente con "Todas las fechas")
  const sortMovementsDesc = (a: SueldosReportMovementRow, b: SueldosReportMovementRow) => {
    const cmp = (b.fechaPagoISO || '').localeCompare(a.fechaPagoISO || '');
    if (cmp !== 0) return cmp;
    return a.nombre.localeCompare(b.nombre, 'es');
  };

  pagos.sort(sortMovementsDesc);

  const resumenTrabajadores = Array.from(workerMap.values())
    .map((w) => ({
      ...w,
      movimientos: [...w.movimientos].sort(sortMovementsDesc),
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  const totalPagado = round2(pagos.reduce((acc, r) => acc + r.importe, 0));
  const totalPendiente = round2(
    resumenTrabajadores.reduce((acc, w) => acc + w.totalPendiente, 0)
  );

  return {
    periodLabel,
    desdeISO,
    hastaISO,
    pagos,
    resumenTrabajadores,
    totalPagado,
    totalPendiente,
    totalRegistrosPagados: pagos.length,
    totalTrabajadores: resumenTrabajadores.length,
  };
}
