import {
  Acreedor,
  Deuda,
  DeudaMoneda,
  PagoDeuda,
  PlanPagoCuota,
  ReporteDeudasRegistroGeneralItem,
} from '../types';
import {
  formatCurrency,
  formatDateES,
  MONTH_NAMES_ES,
  normalizeToISODate,
} from './adminFormat';
import { toCalendarISO } from './calendarDate';

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Calcula el equivalente en Bs para operaciones en USD (#8).
 */
export function calcUsdEquivalentBs(amountUsd: number, exchangeRate: number): number {
  if (!Number.isFinite(amountUsd) || !Number.isFinite(exchangeRate)) return 0;
  if (amountUsd <= 0 || exchangeRate <= 0) return 0;
  return round2(amountUsd * exchangeRate);
}

/**
 * Formatea etiqueta de cuota programada para historial (#10):
 * Ejemplo: "Cuota Nº 1 · Julio" (sin la palabra "Programada").
 */
export function formatCuotaScheduledLabel(
  cuotaNumber?: number,
  fechaProgramada?: string | number | null
): string {
  const numPart = cuotaNumber && cuotaNumber > 0 ? `Cuota Nº ${cuotaNumber}` : 'Cuota';
  const iso = toCalendarISO(fechaProgramada || '');
  if (!iso || iso.length < 7) return numPart;
  const monthIdx = Number(iso.slice(5, 7)) - 1;
  const monthName = MONTH_NAMES_ES[monthIdx];
  return monthName ? `${numPart} · ${monthName}` : numPart;
}

export interface AccumulatedLoanAllocation {
  deuda: Deuda;
  saldoActual: number;
  aplicado: number;
  saldoRestante: number;
}

export interface AccumulatedDistributionPreview {
  eligibleLoans: Array<{ deuda: Deuda; saldo: number }>;
  totalDisponible: number;
  allocations: AccumulatedLoanAllocation[];
  totalAplicado: number;
  excedente: number;
}

/**
 * Distribuye un pago acumulado en orden cronológico del préstamo más antiguo al más reciente (#7).
 */
export function computeAccumulatedDistribution(
  deudas: Deuda[],
  pagos: PagoDeuda[],
  acreedorId: string,
  moneda: DeudaMoneda,
  importePago: number
): AccumulatedDistributionPreview {
  const saldoByDeuda = new Map<string, number>();
  deudas.forEach((d) => {
    const capPagado = pagos
      .filter((p) => p.DeudaID === d.ID)
      .reduce((acc, p) => acc + (Number(p.Capital) > 0 ? Number(p.Capital) : Number(p.ImportePago) || 0), 0);
    saldoByDeuda.set(d.ID, Math.max(0, round2((Number(d.CapitalInicial) || 0) - capPagado)));
  });

  const eligibleLoans = deudas
    .filter(
      (d) =>
        d.AcreedorID === acreedorId &&
        d.Modalidad === 'NORMAL' &&
        d.Estado === 'ACTIVA' &&
        d.Moneda === moneda &&
        (saldoByDeuda.get(d.ID) ?? 0) > 0.004
    )
    .sort((a, b) => {
      const cmp = normalizeToISODate(a.FechaInicial).localeCompare(
        normalizeToISODate(b.FechaInicial)
      );
      if (cmp !== 0) return cmp;
      return String(a.CreadoEn || a.ID).localeCompare(String(b.CreadoEn || b.ID));
    })
    .map((d) => ({ deuda: d, saldo: saldoByDeuda.get(d.ID) ?? 0 }));

  const totalDisponible = round2(eligibleLoans.reduce((s, item) => s + item.saldo, 0));
  let remaining = Number.isFinite(importePago) && importePago > 0 ? round2(importePago) : 0;

  const allocations: AccumulatedLoanAllocation[] = [];
  for (const item of eligibleLoans) {
    if (remaining <= 0.0001) break;
    const aplicado = round2(Math.min(item.saldo, remaining));
    if (aplicado > 0) {
      allocations.push({
        deuda: item.deuda,
        saldoActual: item.saldo,
        aplicado,
        saldoRestante: round2(Math.max(0, item.saldo - aplicado)),
      });
      remaining = round2(Math.max(0, remaining - aplicado));
    }
  }

  const totalAplicado = round2(allocations.reduce((s, a) => s + a.aplicado, 0));
  const excedente = round2(Math.max(0, (Number(importePago) || 0) - totalDisponible));

  return {
    eligibleLoans,
    totalDisponible,
    allocations,
    totalAplicado,
    excedente,
  };
}

export interface GroupedPagoItem {
  key: string;
  grupoPagoId?: string;
  primaryPago: PagoDeuda;
  pagos: PagoDeuda[];
  isAccumulated: boolean;
  moneda: DeudaMoneda;
  fechaReal: string;
  metodoPago: string;
  tipoCambio: number;
  totalImporte: number;
  totalInteres: number;
  totalCapital: number;
  totalImporteBs: number;
  saldoAnteriorTotal: number;
  saldoRestanteTotal: number;
}

/**
 * Agrupa pagos que comparten un mismo GrupoPagoID para mostrarlos e imprimirlos como una sola operación (#7, #10).
 */
export function groupPagosByGrupoId(pagos: PagoDeuda[]): GroupedPagoItem[] {
  const ordered = [...pagos].sort((a, b) => {
    const cmp = normalizeToISODate(b.FechaReal).localeCompare(normalizeToISODate(a.FechaReal));
    if (cmp !== 0) return cmp;
    return String(b.CreadoEn || b.ID).localeCompare(String(a.CreadoEn || a.ID));
  });

  const groups: GroupedPagoItem[] = [];
  const groupIndexById = new Map<string, number>();

  for (const p of ordered) {
    const gid = String(p.GrupoPagoID || '').trim();
    if (gid) {
      const existingIdx = groupIndexById.get(gid);
      if (existingIdx !== undefined) {
        const g = groups[existingIdx];
        g.pagos.push(p);
        g.totalImporte = round2(g.totalImporte + (Number(p.ImportePago) || 0));
        g.totalInteres = round2(g.totalInteres + (Number(p.Interes) || 0));
        g.totalCapital = round2(g.totalCapital + (Number(p.Capital) || 0));
        g.totalImporteBs = round2(
          g.totalImporteBs + (Number(p.ImporteBs) || (Number(p.ImportePago) || 0) * (Number(p.TipoCambio) || 1))
        );
        g.saldoAnteriorTotal = round2(g.saldoAnteriorTotal + (Number(p.SaldoAnterior) || 0));
        g.saldoRestanteTotal = round2(g.saldoRestanteTotal + (Number(p.SaldoRestante) || 0));
        g.isAccumulated = true;
        continue;
      }
      groupIndexById.set(gid, groups.length);
    }

    groups.push({
      key: gid || p.ID,
      grupoPagoId: gid || undefined,
      primaryPago: p,
      pagos: [p],
      isAccumulated: Boolean(gid) || p.TipoPago === 'ACUMULADO',
      moneda: p.Moneda,
      fechaReal: p.FechaReal,
      metodoPago: String(p.MetodoPago || ''),
      tipoCambio: Number(p.TipoCambio) || 1,
      totalImporte: round2(Number(p.ImportePago) || 0),
      totalInteres: round2(Number(p.Interes) || 0),
      totalCapital: round2(Number(p.Capital) || 0),
      totalImporteBs: round2(
        Number(p.ImporteBs) || (Number(p.ImportePago) || 0) * (Number(p.TipoCambio) || 1)
      ),
      saldoAnteriorTotal: round2(Number(p.SaldoAnterior) || 0),
      saldoRestanteTotal: round2(Number(p.SaldoRestante) || 0),
    });
  }

  return groups;
}

/**
 * Extrae únicamente el nombre del mes en español de una fecha programada (sin desfase de zona horaria).
 * Ejemplo: '2026-07-15' -> 'Julio'.
 */
export function getScheduledMonthNameES(
  fechaProgramada?: string | number | null
): string {
  const iso = toCalendarISO(fechaProgramada || '');
  if (!iso || iso.length < 7) return '';
  const monthIdx = Number(iso.slice(5, 7)) - 1;
  return MONTH_NAMES_ES[monthIdx] || '';
}

/**
 * Limpia textos técnicos o automáticos de detalles de pagos/movimientos normales
 * para mostrar únicamente el detalle real ingresado por el usuario.
 */
export function cleanTechnicalNormalDetail(raw?: string | null): string {
  let text = String(raw ?? '').trim();
  if (!text) return '';

  // Quitar prefijo "Pago acumulado (N préstamos) — " o similar conservando lo que escribió el usuario
  const prefixMatch = text.match(
    /^Pago\s+acumulado(?:\s*\(\s*\d+\s*pr[eé]stamos?\s*\))?(?:\s*[—:\-]\s*(.*))?$/i
  );
  if (prefixMatch) {
    text = String(prefixMatch[1] || '').trim();
  }

  if (!text) return '';

  if (
    /^Pago\s+de\s+deuda$/i.test(text) ||
    /^Pago\s+normal$/i.test(text) ||
    /^Pago\s+acumulado$/i.test(text) ||
    /^Abono\s+saldo\s+acumulado$/i.test(text) ||
    /^Saldo\s+acumulado$/i.test(text) ||
    /^Anticipo\s+autom[aá]tico$/i.test(text) ||
    /^Importaci[oó]n\s+hist[oó]rica/i.test(text) ||
    /^Ajuste\s+hist[oó]rico/i.test(text) ||
    /^Liquidaci[oó]n\s+de\s+centavos/i.test(text)
  ) {
    return '';
  }

  return text;
}

/**
 * Limpia observaciones técnicas generadas automáticamente (importación histórica, excedentes automáticos, etc.).
 */
export function cleanTechnicalNormalObservacion(raw?: string | null): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  if (
    /^Importaci[oó]n\s+hist[oó]rica/i.test(text) ||
    /^Distribuci[oó]n\s+autom[aá]tica/i.test(text) ||
    /^Excedente\s+(?:aplicado|autom[aá]tico)/i.test(text) ||
    /^Anticipo\s+autom[aá]tico/i.test(text)
  ) {
    return '';
  }
  return text;
}

/**
 * Resuelve el detalle real escrito por el usuario en un grupo o lista de pagos normales.
 */
export function resolveCleanPaymentDetail(pagos: PagoDeuda[]): string {
  for (const p of pagos) {
    const cleaned = cleanTechnicalNormalDetail(p.Detalle);
    if (cleaned) return cleaned;
  }
  return '';
}

/**
 * Determina si un pago corresponde al flujo de deudas normales / saldo acumulado.
 */
export function isNormalLedgerPago(pago: PagoDeuda, deudaById: Map<string, Deuda>): boolean {
  const linked = pago.DeudaID ? deudaById.get(pago.DeudaID) : undefined;
  if (linked) {
    return linked.Modalidad === 'NORMAL';
  }
  return pago.TipoPago !== 'PROGRAMADO' && pago.TipoPago !== 'EXTRAORDINARIO';
}

export interface ClientAccountSummary {
  acreedorId: string;
  normalBs: number;
  normalUsd: number;
  planBs: number;
  planUsd: number;
  totalBs: number;
  totalUsd: number;
  hasNormalBs: boolean;
  hasNormalUsd: boolean;
  hasActivePlanBs: boolean;
  hasActivePlanUsd: boolean;
  normalDeudasCount: number;
  normalDeudasBsCount: number;
  normalDeudasUsdCount: number;
  normalPagosGroupedCount: number;
  activePlanCount: number;
}

/**
 * Calcula los saldos reales acumulados por cliente y moneda:
 * - Deudas NORMAL: cuenta de saldo acumulado por (AcreedorID, Moneda), permitiendo saldos negativos (anticipos).
 * - Deudas PLAN: suma exacta del saldo pendiente de cada préstamo con plan de pagos (sin alterar su lógica).
 */
export function computeClientAccountSummaries(params: {
  acreedores: Acreedor[];
  deudas: Deuda[];
  pagos: PagoDeuda[];
}): Map<string, ClientAccountSummary> {
  const { acreedores, deudas, pagos } = params;
  const map = new Map<string, ClientAccountSummary>();
  const ensure = (id: string): ClientAccountSummary => {
    const existing = map.get(id);
    if (existing) return existing;
    const created: ClientAccountSummary = {
      acreedorId: id,
      normalBs: 0,
      normalUsd: 0,
      planBs: 0,
      planUsd: 0,
      totalBs: 0,
      totalUsd: 0,
      hasNormalBs: false,
      hasNormalUsd: false,
      hasActivePlanBs: false,
      hasActivePlanUsd: false,
      normalDeudasCount: 0,
      normalDeudasBsCount: 0,
      normalDeudasUsdCount: 0,
      normalPagosGroupedCount: 0,
      activePlanCount: 0,
    };
    map.set(id, created);
    return created;
  };

  acreedores.forEach((a) => ensure(a.ID));

  const deudaById = new Map<string, Deuda>();
  deudas.forEach((d) => deudaById.set(d.ID, d));

  // Precalcular capital pagado para préstamos PLAN (lógica por préstamo intacta)
  const planCapByDeuda = new Map<string, number>();
  for (const p of pagos) {
    const d = p.DeudaID ? deudaById.get(p.DeudaID) : undefined;
    if (d && d.Modalidad === 'PLAN') {
      planCapByDeuda.set(d.ID, (planCapByDeuda.get(d.ID) ?? 0) + (Number(p.Capital) || 0));
    }
  }

  for (const d of deudas) {
    const item = ensure(d.AcreedorID);
    const moneda = String(d.Moneda || 'BS').toUpperCase() === 'USD' ? 'USD' : 'BS';
    const cap = Number(d.CapitalInicial) || 0;
    if (d.Modalidad === 'PLAN') {
      const saldoPlan = Math.max(0, round2(cap - (planCapByDeuda.get(d.ID) ?? 0)));
      if (moneda === 'USD') {
        item.planUsd = round2(item.planUsd + saldoPlan);
        if (saldoPlan > 0.004 && d.Estado === 'ACTIVA') item.hasActivePlanUsd = true;
      } else {
        item.planBs = round2(item.planBs + saldoPlan);
        if (saldoPlan > 0.004 && d.Estado === 'ACTIVA') item.hasActivePlanBs = true;
      }
      if (d.Estado === 'ACTIVA' && saldoPlan > 0.004) {
        item.activePlanCount += 1;
      }
    } else {
      item.normalDeudasCount += 1;
      if (moneda === 'USD') {
        item.normalUsd = round2(item.normalUsd + cap);
        item.hasNormalUsd = true;
        item.normalDeudasUsdCount += 1;
      } else {
        item.normalBs = round2(item.normalBs + cap);
        item.hasNormalBs = true;
        item.normalDeudasBsCount += 1;
      }
    }
  }

  const seenNormalPaymentKeysByClient = new Map<string, Set<string>>();

  for (const p of pagos) {
    if (!isNormalLedgerPago(p, deudaById)) continue;
    const linked = p.DeudaID ? deudaById.get(p.DeudaID) : undefined;
    const acrId = p.AcreedorID || linked?.AcreedorID || '';
    if (!acrId) continue;

    const item = ensure(acrId);
    const moneda = String(p.Moneda || linked?.Moneda || 'BS').toUpperCase() === 'USD' ? 'USD' : 'BS';
    const amt = Number(p.ImportePago) || 0;

    if (moneda === 'USD') {
      item.normalUsd = round2(item.normalUsd - amt);
      item.hasNormalUsd = true;
    } else {
      item.normalBs = round2(item.normalBs - amt);
      item.hasNormalBs = true;
    }

    const opKey = String(p.GrupoPagoID || '').trim() || p.ID;
    let keySet = seenNormalPaymentKeysByClient.get(acrId);
    if (!keySet) {
      keySet = new Set<string>();
      seenNormalPaymentKeysByClient.set(acrId, keySet);
    }
    if (!keySet.has(opKey)) {
      keySet.add(opKey);
      item.normalPagosGroupedCount += 1;
    }
  }

  for (const item of map.values()) {
    item.normalBs = round2(item.normalBs);
    item.normalUsd = round2(item.normalUsd);
    item.planBs = round2(item.planBs);
    item.planUsd = round2(item.planUsd);
    item.totalBs = round2(item.normalBs + item.planBs);
    item.totalUsd = round2(item.normalUsd + item.planUsd);
  }

  return map;
}

export interface NormalLoanClientGroup {
  acreedorId: string;
  nombre: string;
  activeCount: number;
  saldoBs: number;
  saldoUsd: number;
  deudas: Array<{ deuda: Deuda; saldo: number }>;
}

/**
 * Agrupa los clientes con saldo acumulado NORMAL distinto de cero (incluyendo saldos negativos / anticipos)
 * separando completamente las cuentas en Bs y USD.
 * Excluye clientes cuyo saldo acumulado normal es exactamente 0 en ambas monedas.
 */
export function groupActiveNormalLoansByClient(params: {
  acreedores: Acreedor[];
  deudas: Deuda[];
  pagos: PagoDeuda[];
  saldoByDeudaId?: Map<string, number>;
}): NormalLoanClientGroup[] {
  const { acreedores, deudas, pagos } = params;
  const acreedorById = new Map<string, Acreedor>();
  acreedores.forEach((a) => acreedorById.set(a.ID, a));

  const summaries = computeClientAccountSummaries({ acreedores, deudas, pagos });
  const result: NormalLoanClientGroup[] = [];

  for (const summary of summaries.values()) {
    const hasBsBalance = Math.abs(summary.normalBs) > 0.004;
    const hasUsdBalance = Math.abs(summary.normalUsd) > 0.004;
    if (!hasBsBalance && !hasUsdBalance) continue;

    const clientNormalDeudas = deudas
      .filter((d) => d.AcreedorID === summary.acreedorId && d.Modalidad === 'NORMAL')
      .sort((a, b) =>
        normalizeToISODate(b.FechaInicial).localeCompare(normalizeToISODate(a.FechaInicial))
      )
      .map((d) => ({
        deuda: d,
        saldo: d.Moneda === 'USD' ? summary.normalUsd : summary.normalBs,
      }));

    const acr = acreedorById.get(summary.acreedorId);
    result.push({
      acreedorId: summary.acreedorId,
      nombre: acr?.Nombre || 'Cliente',
      activeCount: Math.max(summary.normalDeudasCount, 1),
      saldoBs: summary.normalBs,
      saldoUsd: summary.normalUsd,
      deudas: clientNormalDeudas,
    });
  }

  return result.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

export interface NormalLedgerRow {
  id: string;
  kind: 'PRESTAMO' | 'PAGO';
  fecha: string;
  fechaISO: string;
  detalle: string;
  detalleUsuario: string;
  observacionUsuario: string;
  metodoPago: string;
  numeroRecibo: string;
  moneda: DeudaMoneda;
  tipoCambio: number;
  prestamo: number | null;
  devolucion: number | null;
  saldoAnterior: number;
  saldo: number;
  deuda?: Deuda;
  pagoGroup?: GroupedPagoItem;
}

export interface NormalClientLedgerData {
  acreedorId: string;
  moneda: DeudaMoneda;
  rows: NormalLedgerRow[];
  hasPriorMovements: boolean;
  saldoAnterior: number;
  totalPrestamos: number;
  totalDevoluciones: number;
  saldoFinal: number;
  saldoActual: number;
}

/**
 * Construye el extracto cronológico real de cuentas normales por cliente y moneda:
 * - Columnas lógicas: Fecha, Detalle, Préstamo, Devolución, Saldo.
 * - Colapsa pagos distribuidos con mismo GrupoPagoID en una sola operación real.
 * - Permite saldos negativos (anticipos a favor de Tienda Ibnias) y compensación automática con nuevas deudas.
 * - Mantiene desempate estable en la misma fecha (préstamos antes que pagos y orden original preservado).
 */
export function buildNormalClientLedger(params: {
  acreedorId: string;
  moneda: DeudaMoneda;
  deudas: Deuda[];
  pagos: PagoDeuda[];
  desde?: string;
  hasta?: string;
}): NormalClientLedgerData {
  const { acreedorId, moneda, deudas, pagos, desde, hasta } = params;
  const targetMoneda: DeudaMoneda = moneda === 'USD' ? 'USD' : 'BS';
  const deudaById = new Map<string, Deuda>();
  deudas.forEach((d) => deudaById.set(d.ID, d));

  type LedgerSeed = {
    id: string;
    kind: 'PRESTAMO' | 'PAGO';
    kindRank: number;
    sourceIndex: number;
    fecha: string;
    fechaISO: string;
    creadoKey: string;
    detalle: string;
    detalleUsuario: string;
    observacionUsuario: string;
    metodoPago: string;
    numeroRecibo: string;
    tipoCambio: number;
    prestamo: number | null;
    devolucion: number | null;
    deuda?: Deuda;
    pagoGroup?: GroupedPagoItem;
  };

  const seeds: LedgerSeed[] = [];
  let idxCounter = 0;

  for (const d of deudas) {
    if (d.AcreedorID !== acreedorId || d.Modalidad !== 'NORMAL') continue;
    const dMoneda: DeudaMoneda = String(d.Moneda || 'BS').toUpperCase() === 'USD' ? 'USD' : 'BS';
    if (dMoneda !== targetMoneda) continue;
    const cap = round2(Number(d.CapitalInicial) || 0);
    const fechaISO = normalizeToISODate(d.FechaInicial) || '9999-12-31';
    const userDet = cleanTechnicalNormalDetail(d.Detalle);
    const userObs = cleanTechnicalNormalObservacion(d.Observacion);

    seeds.push({
      id: `deuda-${d.ID}`,
      kind: 'PRESTAMO',
      kindRank: 0,
      sourceIndex: idxCounter++,
      fecha: d.FechaInicial,
      fechaISO,
      creadoKey: String(d.CreadoEn || d.ID),
      detalle: userDet || 'Préstamo',
      detalleUsuario: userDet,
      observacionUsuario: userObs,
      metodoPago: String(d.MetodoRecepcion || ''),
      numeroRecibo: String(d.NumeroRecibo || ''),
      tipoCambio: targetMoneda === 'USD' ? Number(d.TipoCambioInicial) || 1 : 1,
      prestamo: cap,
      devolucion: null,
      deuda: d,
    });
  }

  const clientNormalPagos = pagos.filter((p) => {
    if (!isNormalLedgerPago(p, deudaById)) return false;
    const linked = p.DeudaID ? deudaById.get(p.DeudaID) : undefined;
    const resolvedAcr = p.AcreedorID || linked?.AcreedorID || '';
    if (resolvedAcr !== acreedorId) return false;
    const pMoneda: DeudaMoneda =
      String(p.Moneda || linked?.Moneda || 'BS').toUpperCase() === 'USD' ? 'USD' : 'BS';
    return pMoneda === targetMoneda;
  });

  const groupedPagos = groupPagosByGrupoId(clientNormalPagos);
  for (const g of groupedPagos) {
    const fechaISO = normalizeToISODate(g.fechaReal) || '9999-12-31';
    const userDet = resolveCleanPaymentDetail(g.pagos);
    const userObs = g.pagos
      .map((p) => cleanTechnicalNormalObservacion(p.Observacion))
      .find(Boolean) || '';
    const recibo = g.pagos.map((p) => String(p.NumeroRecibo || '').trim()).find(Boolean) || '';

    seeds.push({
      id: `pago-${g.key}`,
      kind: 'PAGO',
      kindRank: 1,
      sourceIndex: idxCounter++,
      fecha: g.fechaReal,
      fechaISO,
      creadoKey: String(g.primaryPago.CreadoEn || g.primaryPago.ID),
      detalle: userDet || 'Pago',
      detalleUsuario: userDet,
      observacionUsuario: userObs,
      metodoPago: g.metodoPago || 'Efectivo',
      numeroRecibo: recibo,
      tipoCambio: targetMoneda === 'USD' ? Number(g.tipoCambio) || 1 : 1,
      prestamo: null,
      devolucion: round2(g.totalImporte),
      pagoGroup: g,
    });
  }

  seeds.sort((a, b) => {
    const dateCmp = a.fechaISO.localeCompare(b.fechaISO);
    if (dateCmp !== 0) return dateCmp;
    if (a.kindRank !== b.kindRank) return a.kindRank - b.kindRank;
    const creadoCmp = a.creadoKey.localeCompare(b.creadoKey);
    if (creadoCmp !== 0) return creadoCmp;
    return a.sourceIndex - b.sourceIndex;
  });

  const allRows: NormalLedgerRow[] = [];
  let running = 0;
  for (const s of seeds) {
    const saldoAnterior = round2(running);
    const delta = (s.prestamo ?? 0) - (s.devolucion ?? 0);
    running = round2(running + delta);
    allRows.push({
      id: s.id,
      kind: s.kind,
      fecha: s.fecha,
      fechaISO: s.fechaISO,
      detalle: s.detalle,
      detalleUsuario: s.detalleUsuario,
      observacionUsuario: s.observacionUsuario,
      metodoPago: s.metodoPago,
      numeroRecibo: s.numeroRecibo,
      moneda: targetMoneda,
      tipoCambio: s.tipoCambio,
      prestamo: s.prestamo,
      devolucion: s.devolucion,
      saldoAnterior,
      saldo: running,
      deuda: s.deuda,
      pagoGroup: s.pagoGroup,
    });
  }

  const saldoActual = round2(running);
  const desdeISO = desde ? normalizeToISODate(desde) : '';
  const hastaISO = hasta ? normalizeToISODate(hasta) : '';

  let hasPriorMovements = false;
  let saldoAnteriorPeriodo = 0;
  const filteredRows: NormalLedgerRow[] = [];

  for (const row of allRows) {
    if (desdeISO && row.fechaISO < desdeISO) {
      hasPriorMovements = true;
      saldoAnteriorPeriodo = row.saldo;
      continue;
    }
    if (hastaISO && row.fechaISO > hastaISO) {
      continue;
    }
    filteredRows.push(row);
  }

  const totalPrestamos = round2(
    filteredRows.reduce((sum, r) => sum + (r.prestamo ?? 0), 0)
  );
  const totalDevoluciones = round2(
    filteredRows.reduce((sum, r) => sum + (r.devolucion ?? 0), 0)
  );
  const saldoFinal = round2(saldoAnteriorPeriodo + totalPrestamos - totalDevoluciones);

  return {
    acreedorId,
    moneda: targetMoneda,
    rows: filteredRows,
    hasPriorMovements,
    saldoAnterior: round2(saldoAnteriorPeriodo),
    totalPrestamos,
    totalDevoluciones,
    saldoFinal,
    saldoActual,
  };
}

export interface NormalPaymentReceiptSnapshot {
  fecha: string;
  saldoAnterior: number;
  importePagado: number;
  saldoRestante: number;
  detalleUsuario: string;
  observacionUsuario: string;
  numeroRecibo: string;
  metodoPago: string;
  tipoCambio: number;
  moneda: DeudaMoneda;
}

/**
 * Obtiene el snapshot contable exacto para el recibo de un pago normal según su posición cronológica
 * en la cuenta acumulada del cliente y moneda (permitiendo saldo restante negativo = anticipo).
 */
export function getNormalPaymentReceiptSnapshot(params: {
  acreedorId: string;
  moneda: DeudaMoneda;
  deudas: Deuda[];
  pagos: PagoDeuda[];
  pagoId?: string;
  grupoPagoId?: string;
}): NormalPaymentReceiptSnapshot | null {
  const { acreedorId, moneda, deudas, pagos, pagoId, grupoPagoId } = params;
  const ledger = buildNormalClientLedger({ acreedorId, moneda, deudas, pagos });

  const matched = ledger.rows.find((row) => {
    if (row.kind !== 'PAGO' || !row.pagoGroup) return false;
    if (grupoPagoId && row.pagoGroup.grupoPagoId === grupoPagoId) return true;
    if (pagoId && row.pagoGroup.pagos.some((p) => p.ID === pagoId)) return true;
    return false;
  });

  if (!matched || !matched.pagoGroup) return null;

  return {
    fecha: matched.fecha,
    saldoAnterior: matched.saldoAnterior,
    importePagado: matched.devolucion ?? matched.pagoGroup.totalImporte,
    saldoRestante: matched.saldo,
    detalleUsuario: matched.detalleUsuario,
    observacionUsuario: matched.observacionUsuario,
    numeroRecibo: matched.numeroRecibo,
    metodoPago: matched.metodoPago,
    tipoCambio: matched.tipoCambio,
    moneda: matched.moneda,
  };
}

/**
 * Resuelve el número de recibo real asignado por el backend (ej. CP-0001 o correlativo histórico)
 * sin fabricar ni sobrescribir correlativos desde el frontend.
 */
export function resolveBackendReceiptNumber(params: {
  responseObj?: Record<string, unknown> | null;
  responsePagos?: Array<Partial<PagoDeuda>>;
  syncedPagos?: PagoDeuda[];
  pagoId?: string;
  grupoPagoId?: string;
}): string {
  const { responseObj, responsePagos = [], syncedPagos = [], pagoId, grupoPagoId } = params;
  const clean = (v: unknown): string => {
    const s = String(v ?? '').trim();
    return s;
  };

  if (responseObj) {
    const top = clean(responseObj.NumeroRecibo);
    if (top) return top;
    const nestedPago = responseObj.pago as Record<string, unknown> | undefined;
    if (nestedPago) {
      const fromNested = clean(nestedPago.NumeroRecibo);
      if (fromNested) return fromNested;
    }
  }

  for (const p of responsePagos) {
    const num = clean(p?.NumeroRecibo);
    if (num) return num;
  }

  if (grupoPagoId) {
    const matchedGroup = syncedPagos.find(
      (p) => String(p.GrupoPagoID || '').trim() === grupoPagoId && clean(p.NumeroRecibo)
    );
    if (matchedGroup) return clean(matchedGroup.NumeroRecibo);
  }

  if (pagoId) {
    const matchedPago = syncedPagos.find(
      (p) => p.ID === pagoId && clean(p.NumeroRecibo)
    );
    if (matchedPago) return clean(matchedPago.NumeroRecibo);
  }

  return '';
}

/**
 * Construye filas de Registro General directamente desde la memoria administrativa sincronizada
 * para mostrar datos reales al instante mientras el reporte backend termina de precargarse.
 */
export function buildLocalRegistroGeneralRawRows(params: {
  acreedores: Acreedor[];
  deudas: Deuda[];
  pagos: PagoDeuda[];
  filterType: 'anio' | 'mes' | 'rango';
  anio: number;
  mes: number;
  desde: string;
  hasta: string;
  acreedorId?: string;
}): ReporteDeudasRegistroGeneralItem[] {
  const { acreedores, deudas, pagos, filterType, anio, mes, desde, hasta, acreedorId } = params;
  const acreedorNameById = new Map<string, string>();
  acreedores.forEach((a) => acreedorNameById.set(a.ID, a.Nombre));

  const deudaById = new Map<string, Deuda>();
  deudas.forEach((d) => deudaById.set(d.ID, d));

  const matchesPeriod = (rawDate: string): boolean => {
    const iso = toCalendarISO(rawDate);
    if (!iso || iso.length < 10) return false;
    if (filterType === 'anio') {
      return Number(iso.slice(0, 4)) === anio;
    }
    if (filterType === 'mes') {
      return Number(iso.slice(0, 4)) === anio && Number(iso.slice(5, 7)) === mes;
    }
    if (desde && iso < desde) return false;
    if (hasta && iso > hasta) return false;
    return true;
  };

  const rows: ReporteDeudasRegistroGeneralItem[] = [];

  for (const d of deudas) {
    if (acreedorId && d.AcreedorID !== acreedorId) continue;
    if (!matchesPeriod(d.FechaInicial)) continue;
    const tc = d.Moneda === 'USD' ? Number(d.TipoCambioInicial) || 1 : 1;
    const capOriginal = round2(Number(d.CapitalInicial) || 0);

    rows.push({
      Fecha: toCalendarISO(d.FechaInicial) || d.FechaInicial,
      DeudaID: d.ID,
      Nombre: acreedorNameById.get(d.AcreedorID) || 'Cliente',
      Detalle: d.Detalle || 'Préstamo',
      Metodo: String(d.MetodoRecepcion || ''),
      Moneda: d.Moneda,
      TC: tc,
      Prestamo: capOriginal,
      Devolucion: 0,
    });
  }

  for (const p of pagos) {
    const deuda = deudaById.get(p.DeudaID);
    const resolvedAcreedorId = p.AcreedorID || deuda?.AcreedorID || '';
    if (acreedorId && resolvedAcreedorId !== acreedorId) continue;
    if (!matchesPeriod(p.FechaReal)) continue;
    const tc = p.Moneda === 'USD' ? Number(p.TipoCambio) || 1 : 1;
    const impOriginal = round2(Number(p.ImportePago) || 0);

    rows.push({
      Fecha: toCalendarISO(p.FechaReal) || p.FechaReal,
      DeudaID: p.DeudaID,
      PagoID: p.ID,
      GrupoPagoID: p.GrupoPagoID,
      Nombre: acreedorNameById.get(resolvedAcreedorId) || 'Cliente',
      Detalle:
        p.Detalle?.trim() ||
        (p.GrupoPagoID ? 'Pago acumulado' : deuda?.Detalle || 'Pago de deuda'),
      Metodo: String(p.MetodoPago || ''),
      Moneda: p.Moneda,
      TC: tc,
      Prestamo: 0,
      Devolucion: impOriginal,
    });
  }

  return rows;
}

export type ExtractoEstado = 'Inicial' | 'Pagado' | 'Vencido' | 'Pendiente';

export interface DeudaExtractoRow {
  id: string;
  fecha: string;
  detalle: string;
  recibo: string;
  credito: number | null;
  pago: number | null;
  interes: number | null;
  capital: number | null;
  saldo: number;
  estado: ExtractoEstado;
  isProjected: boolean;
}

export interface DeudaExtractoData {
  mode: 'reales' | 'completo';
  rows: DeudaExtractoRow[];
  totalCredito: number;
  totalPagadoReal: number;
  totalInteresReal: number;
  totalCapitalReal: number;
  saldoActual: number;
}

/**
 * Construye el extracto contable tradicional de un préstamo.
 * - Reemplaza la columna Recibo por Detalle (manteniendo recibo internamente).
 * - Movimiento inicial: muestra el detalle original del préstamo.
 * - Cuotas mensuales de plan de pago (pagadas y pendientes): muestra únicamente el mes
 *   de la fecha programada de la cuota (ej. Julio, Agosto, Septiembre), aunque el pago real
 *   haya ocurrido en otro mes.
 * - Préstamos normales, pagos extraordinarios y pagos acumulados: muestra el detalle de la operación.
 */
export function buildDeudaExtracto(params: {
  deuda: Deuda;
  pagos: PagoDeuda[];
  cuotas?: PlanPagoCuota[];
  mode: 'reales' | 'completo';
  todayISO: string;
}): DeudaExtractoData {
  const { deuda, pagos, cuotas = [], mode, todayISO } = params;
  const deudaPagos = pagos
    .filter((p) => p.DeudaID === deuda.ID)
    .sort((a, b) => {
      const cmp = normalizeToISODate(a.FechaReal).localeCompare(normalizeToISODate(b.FechaReal));
      if (cmp !== 0) return cmp;
      return String(a.CreadoEn || a.ID).localeCompare(String(b.CreadoEn || b.ID));
    });

  const cuotaById = new Map<string, PlanPagoCuota>();
  const cuotaByPagoId = new Map<string, PlanPagoCuota>();
  for (const c of cuotas) {
    if (c.DeudaID !== deuda.ID) continue;
    cuotaById.set(c.ID, c);
    if (c.PagoID) cuotaByPagoId.set(c.PagoID, c);
  }

  const capInicial = round2(Number(deuda.CapitalInicial) || 0);
  const rows: DeudaExtractoRow[] = [
    {
      id: `init-${deuda.ID}`,
      fecha: deuda.FechaInicial,
      detalle: deuda.Detalle?.trim() || 'Préstamo inicial',
      recibo: deuda.NumeroRecibo || '—',
      credito: capInicial,
      pago: null,
      interes: null,
      capital: null,
      saldo: capInicial,
      estado: 'Inicial',
      isProjected: false,
    },
  ];

  let runningSaldo = capInicial;
  let totalPagadoReal = 0;
  let totalInteresReal = 0;
  let totalCapitalReal = 0;

  for (const p of deudaPagos) {
    const pagoAmt = round2(Number(p.ImportePago) || 0);
    const interesAmt = round2(Number(p.Interes) || 0);
    const capAmt = round2(Number(p.Capital) > 0 ? Number(p.Capital) : pagoAmt);
    runningSaldo =
      p.SaldoRestante !== undefined && p.SaldoRestante !== null
        ? round2(Math.max(0, Number(p.SaldoRestante)))
        : round2(Math.max(0, runningSaldo - capAmt));

    totalPagadoReal = round2(totalPagadoReal + pagoAmt);
    totalInteresReal = round2(totalInteresReal + interesAmt);
    totalCapitalReal = round2(totalCapitalReal + capAmt);

    const matchedCuota =
      (p.CuotaID ? cuotaById.get(p.CuotaID) : undefined) || cuotaByPagoId.get(p.ID);
    const isMonthlyInstallment =
      deuda.Modalidad === 'PLAN' &&
      (p.TipoPago === 'PROGRAMADO' || Boolean(matchedCuota)) &&
      p.TipoPago !== 'EXTRAORDINARIO' &&
      !p.GrupoPagoID;

    let rowDetalle: string;
    if (isMonthlyInstallment) {
      const scheduledMonth = getScheduledMonthNameES(
        p.FechaProgramada || matchedCuota?.FechaProgramada
      );
      rowDetalle =
        scheduledMonth ||
        p.Detalle?.trim() ||
        (matchedCuota ? `Cuota #${matchedCuota.NumeroCuota}` : 'Cuota mensual');
    } else if (p.Detalle && p.Detalle.trim() !== '') {
      rowDetalle = p.Detalle.trim();
    } else if (Boolean(p.GrupoPagoID) || p.TipoPago === 'ACUMULADO') {
      rowDetalle = 'Pago acumulado';
    } else if (p.TipoPago === 'EXTRAORDINARIO') {
      rowDetalle = 'Pago extraordinario';
    } else {
      rowDetalle = 'Pago normal';
    }

    rows.push({
      id: p.ID,
      fecha: p.FechaReal,
      detalle: rowDetalle,
      recibo: p.NumeroRecibo || '—',
      credito: null,
      pago: pagoAmt,
      interes: interesAmt,
      capital: capAmt,
      saldo: runningSaldo,
      estado: 'Pagado',
      isProjected: false,
    });
  }

  const saldoActual = runningSaldo;

  if (mode === 'completo' && deuda.Modalidad === 'PLAN') {
    const pendingCuotas = cuotas
      .filter((c) => c.DeudaID === deuda.ID && c.Estado !== 'PAGADA')
      .sort((a, b) => a.NumeroCuota - b.NumeroCuota);

    for (const c of pendingCuotas) {
      const isoProg = normalizeToISODate(c.FechaProgramada);
      const isOverdue = Boolean(isoProg) && isoProg < todayISO;
      const scheduledMonth = getScheduledMonthNameES(c.FechaProgramada);
      rows.push({
        id: `cuota-${c.ID}`,
        fecha: c.FechaProgramada,
        detalle: scheduledMonth || `Cuota #${c.NumeroCuota}`,
        recibo: `Cuota #${c.NumeroCuota}`,
        credito: null,
        pago: round2(Number(c.PagoPrevisto) || 0),
        interes: round2(Number(c.InteresPrevisto) || 0),
        capital: round2(Number(c.CapitalPrevisto) || 0),
        saldo: round2(Number(c.SaldoPrevisto) || 0),
        estado: isOverdue ? 'Vencido' : 'Pendiente',
        isProjected: true,
      });
    }
  }

  return {
    mode,
    rows,
    totalCredito: capInicial,
    totalPagadoReal,
    totalInteresReal,
    totalCapitalReal,
    saldoActual,
  };
}

export interface NormalizedRegistroGeneralRow {
  fecha: string;
  nombre: string;
  detalle: string;
  metodo: string;
  moneda: DeudaMoneda;
  tc: number;
  prestamoOriginal: number;
  devolucionOriginal: number;
  prestamoBs: number;
  devolucionBs: number;
  grupoPagoId?: string;
}

export interface RegistroGeneralCurrencyTotals {
  prestamosBs: number;
  devolucionesBs: number;
  prestamosUsd: number;
  devolucionesUsd: number;
}

/**
 * Enriquece las filas del Registro General con su moneda original, agrupa pagos acumulados
 * por GrupoPagoID en un solo movimiento y calcula los 4 totales separados por moneda (#13).
 */
export function enrichAndGroupRegistroGeneral(params: {
  rawRows: ReporteDeudasRegistroGeneralItem[];
  acreedores: Acreedor[];
  deudas: Deuda[];
  pagos: PagoDeuda[];
}): {
  rows: NormalizedRegistroGeneralRow[];
  totals: RegistroGeneralCurrencyTotals;
} {
  const { rawRows, acreedores, deudas, pagos } = params;
  const acreedorById = new Map(acreedores.map((a) => [a.ID, a]));
  const deudaById = new Map(deudas.map((d) => [d.ID, d]));
  const pagoById = new Map(pagos.map((p) => [p.ID, p]));

  const normalized: NormalizedRegistroGeneralRow[] = rawRows.map((r) => {
    const tc = Number(r.TC) > 0 ? Number(r.TC) : 1;
    const rawPrestamo = Number(r.Prestamo) || 0;
    const rawDevolucion = Number(r.Devolucion) || 0;
    const rowIso = toCalendarISO(r.Fecha);

    const matchedDeuda = r.DeudaID
      ? deudaById.get(r.DeudaID)
      : rawPrestamo > 0
        ? deudas.find((d) => {
            const acr = acreedorById.get(d.AcreedorID);
            if (!acr || acr.Nombre !== r.Nombre) return false;
            if (toCalendarISO(d.FechaInicial) !== rowIso) return false;
            return (
              Math.abs(rawPrestamo - d.CapitalInicial) <= 0.1 ||
              Math.abs(rawPrestamo - d.CapitalInicialBs) <= 0.5 ||
              Math.abs(rawPrestamo - d.CapitalInicial * tc) <= 0.5
            );
          })
        : undefined;

    const matchedPago = r.PagoID
      ? pagoById.get(r.PagoID)
      : rawDevolucion > 0
        ? pagos.find((p) => {
            const acr = acreedorById.get(p.AcreedorID);
            if (!acr || acr.Nombre !== r.Nombre) return false;
            if (toCalendarISO(p.FechaReal) !== rowIso) return false;
            return (
              Math.abs(rawDevolucion - p.ImportePago) <= 0.1 ||
              Math.abs(rawDevolucion - p.ImporteBs) <= 0.5 ||
              Math.abs(rawDevolucion - p.ImportePago * tc) <= 0.5
            );
          })
        : undefined;

    const explicitMoneda = String(r.Moneda || '').toUpperCase();
    const resolvedMoneda: DeudaMoneda =
      explicitMoneda === 'USD' || explicitMoneda === 'BS'
        ? (explicitMoneda as DeudaMoneda)
        : matchedPago?.Moneda ||
          matchedDeuda?.Moneda ||
          (tc !== 1 && tc > 1 ? 'USD' : 'BS');

    let prestamoOriginal = rawPrestamo;
    let devolucionOriginal = rawDevolucion;

    if (resolvedMoneda === 'USD') {
      if (rawPrestamo > 0) {
        if (matchedDeuda && matchedDeuda.CapitalInicial > 0) {
          if (Math.abs(rawPrestamo - matchedDeuda.CapitalInicial) <= 0.1) {
            prestamoOriginal = round2(rawPrestamo);
          } else {
            prestamoOriginal = round2(matchedDeuda.CapitalInicial);
          }
        } else if (tc > 1) {
          prestamoOriginal = round2(rawPrestamo / tc);
        }
      }
      if (rawDevolucion > 0) {
        if (matchedPago && matchedPago.ImportePago > 0) {
          if (Math.abs(rawDevolucion - matchedPago.ImportePago) <= 0.1) {
            devolucionOriginal = round2(rawDevolucion);
          } else {
            devolucionOriginal = round2(matchedPago.ImportePago);
          }
        } else if (tc > 1) {
          devolucionOriginal = round2(rawDevolucion / tc);
        }
      }
    }

    const prestamoBs =
      resolvedMoneda === 'USD' ? round2(prestamoOriginal * tc) : round2(prestamoOriginal);
    const devolucionBs =
      resolvedMoneda === 'USD' ? round2(devolucionOriginal * tc) : round2(devolucionOriginal);

    return {
      fecha: r.Fecha,
      nombre: r.Nombre,
      detalle: r.Detalle,
      metodo: String(r.Metodo || ''),
      moneda: resolvedMoneda,
      tc,
      prestamoOriginal,
      devolucionOriginal,
      prestamoBs,
      devolucionBs,
      grupoPagoId: r.GrupoPagoID || matchedPago?.GrupoPagoID || undefined,
    };
  });

  // Agrupar filas de pago acumulado que compartan GrupoPagoID en un solo movimiento
  const collapsed: NormalizedRegistroGeneralRow[] = [];
  const groupIdxMap = new Map<string, number>();

  for (const row of normalized) {
    if (row.grupoPagoId && row.devolucionOriginal > 0) {
      const existingIdx = groupIdxMap.get(row.grupoPagoId);
      if (existingIdx !== undefined) {
        const g = collapsed[existingIdx];
        g.devolucionOriginal = round2(g.devolucionOriginal + row.devolucionOriginal);
        g.devolucionBs = round2(g.devolucionBs + row.devolucionBs);
        const cleanExisting = cleanTechnicalNormalDetail(g.detalle);
        const cleanCurrent = cleanTechnicalNormalDetail(row.detalle);
        g.detalle = cleanExisting || cleanCurrent || 'Pago';
        continue;
      }
      groupIdxMap.set(row.grupoPagoId, collapsed.length);
    }
    const matchedDeuda = row.prestamoOriginal > 0;
    const normalizedDetalle = matchedDeuda
      ? row.detalle
      : cleanTechnicalNormalDetail(row.detalle) || row.detalle;
    collapsed.push({ ...row, detalle: normalizedDetalle });
  }

  let prestamosBs = 0;
  let devolucionesBs = 0;
  let prestamosUsd = 0;
  let devolucionesUsd = 0;

  for (const row of collapsed) {
    if (row.moneda === 'USD') {
      prestamosUsd = round2(prestamosUsd + row.prestamoOriginal);
      devolucionesUsd = round2(devolucionesUsd + row.devolucionOriginal);
    } else {
      prestamosBs = round2(prestamosBs + row.prestamoOriginal);
      devolucionesBs = round2(devolucionesBs + row.devolucionOriginal);
    }
  }

  return {
    rows: collapsed,
    totals: {
      prestamosBs,
      devolucionesBs,
      prestamosUsd,
      devolucionesUsd,
    },
  };
}

export function formatExtractoStatusLabel(estado: ExtractoEstado): string {
  return estado;
}

export function formatRegistroAmount(amount: number, moneda: DeudaMoneda): string {
  return amount > 0 ? formatCurrency(amount, moneda) : '—';
}

export function formatExtractoDate(dateVal: string): string {
  return formatDateES(dateVal);
}
