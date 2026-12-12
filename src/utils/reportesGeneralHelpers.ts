import {
  AdminMemoryData,
  ReporteGeneralResponseData,
  VentaMensual,
} from '../types';
import {
  calcularSaldosAlCierre,
  getLocalTodayISO,
  getPeriodCutoffISO,
  normalizeToISODate,
} from './adminFormat';
import { buildSueldosReportData, ReportPeriodMode } from './sueldosHelpers';

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export interface GeneralReportAuditParams {
  periodMode: 'anual' | 'mensual' | 'personalizado';
  anio: number;
  mes: number;
  desde: string;
  hasta: string;
  todayISO?: string;
}

export interface GeneralReportAuditedMetrics {
  cutoffISO: string;
  rawCutoffISO: string;
  isFutureCutoffClamped: boolean;
  ventasBs: number;
  utilidadesBs: number;
  margenPct: number | null;
  comprasBs: number;
  sueldosPagadosDesembolsoBs: number;
  pagosClientesBs: number;
  capitalBs: number;
  interesesBs: number;
  totalDesembolsosBs: number;
  prestamosBs: number;
  sueldosTotalBs: number;
  sueldosPagadoBs: number;
  sueldosPendienteBs: number;
  overrideSaldoCierreBs?: number;
  overrideSaldoCierreUsd?: number;
}

function filterLocalVentasForPeriod(
  ventas: VentaMensual[],
  params: GeneralReportAuditParams
): VentaMensual[] {
  if (params.periodMode === 'mensual') {
    return ventas.filter(
      (v) => Number(v.Anio) === Number(params.anio) && Number(v.Mes) === Number(params.mes)
    );
  }
  if (params.periodMode === 'anual') {
    return ventas.filter((v) => Number(v.Anio) === Number(params.anio));
  }
  const dIso = normalizeToISODate(params.desde);
  const hIso = normalizeToISODate(params.hasta);
  const dYm = dIso ? Number(dIso.slice(0, 4)) * 100 + Number(dIso.slice(5, 7)) : 0;
  const hYm = hIso ? Number(hIso.slice(0, 4)) * 100 + Number(hIso.slice(5, 7)) : 999999;
  return ventas.filter((v) => {
    const ym = Number(v.Anio) * 100 + Number(v.Mes);
    return ym >= dYm && ym <= hYm;
  });
}

/**
 * Audita y reconcilia los totales de Reporte General:
 * - Limita la fecha de corte a `todayISO` si el período seleccionado se extiende al futuro.
 * - Verifica que Compras no muestre por error el mismo subtotal que Ventas cuando existan datos reales en `ventas.meses`, `ventas.totales` o `ventas_mensuales`.
 * - Distingue Total planilla, Total pagado y Pendiente cuando existan sueldos pendientes en `sueldos.lineas` o en la caché local de planillas.
 */
export function resolveGeneralReportAuditMetrics(
  generalData: ReporteGeneralResponseData,
  adminData: Pick<
    AdminMemoryData,
    'deudas' | 'pagos_deudas' | 'trabajadores' | 'planillas' | 'planillas_detalle' | 'ventas_mensuales'
  >,
  params: GeneralReportAuditParams
): GeneralReportAuditedMetrics {
  const todayISO = params.todayISO || getLocalTodayISO();
  const rawCutoffISO = getPeriodCutoffISO({
    mode: params.periodMode,
    anio: params.anio,
    mes: params.mes,
    hasta: params.hasta,
  });
  const isFutureCutoffClamped = Boolean(rawCutoffISO && rawCutoffISO > todayISO);
  const cutoffISO = !rawCutoffISO ? todayISO : isFutureCutoffClamped ? todayISO : rawCutoffISO;

  const t = generalData.totales;
  const responseMeses: VentaMensual[] = Array.isArray(generalData.ventas?.registros)
    ? generalData.ventas.registros
    : [];
  const localMeses = filterLocalVentasForPeriod(adminData.ventas_mensuales || [], params);

  const ventasFromMeses = round2(
    responseMeses.reduce((acc: number, m: VentaMensual) => acc + (Number(m.TotalVentas) || 0), 0)
  );
  const comprasFromMeses = round2(
    responseMeses.reduce((acc: number, m: VentaMensual) => acc + (Number(m.Compras) || 0), 0)
  );
  const comprasFromVentasTotals = generalData.ventas?.totales?.Compras;
  const comprasFromLocal = round2(
    localMeses.reduce((acc: number, m: VentaMensual) => acc + (Number(m.Compras) || 0), 0)
  );

  const ventasBs = round2(
    Number(t?.VentasBs) ||
      Number(generalData.ventas?.totales?.TotalVentas) ||
      (responseMeses.length > 0 ? ventasFromMeses : 0)
  );
  const utilidadesBs = round2(
    Number(t?.UtilidadesBs) || Number(generalData.ventas?.totales?.Utilidades) || 0
  );

  const rawComprasBs = t?.ComprasBs;
  let comprasBs = round2(Number(rawComprasBs) || 0);
  if (rawComprasBs === undefined || rawComprasBs === null) {
    comprasBs =
      responseMeses.length > 0
        ? comprasFromMeses
        : comprasFromVentasTotals !== undefined
          ? round2(Number(comprasFromVentasTotals) || 0)
          : localMeses.length > 0
            ? comprasFromLocal
            : 0;
  } else if (ventasBs > 0 && Math.abs(comprasBs - ventasBs) < 0.01) {
    // Auditoría: evitar mostrar por error el mismo subtotal de Ventas en Compras
    if (responseMeses.length > 0 && Math.abs(comprasFromMeses - ventasBs) >= 0.01) {
      comprasBs = comprasFromMeses;
    } else if (
      comprasFromVentasTotals !== undefined &&
      Math.abs(Number(comprasFromVentasTotals) - ventasBs) >= 0.01
    ) {
      comprasBs = round2(Number(comprasFromVentasTotals) || 0);
    } else if (localMeses.length > 0 && Math.abs(comprasFromLocal - ventasBs) >= 0.01) {
      comprasBs = comprasFromLocal;
    }
  }

  const margenPct = ventasBs > 0 ? Math.round((utilidadesBs / ventasBs) * 10000) / 100 : null;

  // Sueldos: distinguir Total planilla, Total pagado y Pendiente
  const sueldosPagadoBs = round2(
    Number(generalData.sueldos?.pagadoBs ?? t?.SueldosPagadosBs ?? 0)
  );
  let sueldosTotalBs = round2(Number(generalData.sueldos?.totalBs ?? 0));

  const responseLines = Array.isArray(generalData.sueldos?.lineas)
    ? generalData.sueldos.lineas
    : [];
  if (responseLines.length > 0) {
    const linePaid = round2(
      responseLines
        .filter((l) => String(l.Estado || '').toUpperCase() === 'PAGADO')
        .reduce((s, l) => s + (Number(l.TotalBs) || 0), 0)
    );
    const linePending = round2(
      responseLines
        .filter((l) => String(l.Estado || '').toUpperCase() !== 'PAGADO')
        .reduce((s, l) => s + (Number(l.TotalBs) || 0), 0)
    );
    if (linePending > 0 && sueldosTotalBs <= sueldosPagadoBs) {
      sueldosTotalBs = round2(Math.max(sueldosTotalBs, linePaid + linePending));
    }
  }

  let sueldosPendienteBs = round2(Math.max(0, sueldosTotalBs - sueldosPagadoBs));

  if (
    sueldosPendienteBs <= 0 &&
    Array.isArray(adminData.planillas_detalle) &&
    adminData.planillas_detalle.length > 0
  ) {
    const localSueldos = buildSueldosReportData({
      trabajadores: adminData.trabajadores || [],
      planillas: adminData.planillas || [],
      lineas: adminData.planillas_detalle,
      periodMode: params.periodMode as ReportPeriodMode,
      anio: params.anio,
      mes: params.mes,
      desde: params.desde,
      hasta: params.hasta,
      criterio: 'TRABAJADO',
      workerStatusFilter: 'TODOS',
    });
    if (localSueldos.totalPendiente > 0) {
      sueldosPendienteBs = localSueldos.totalPendiente;
      sueldosTotalBs = round2(sueldosPagadoBs + sueldosPendienteBs);
    }
  }

  const sueldosPagadosDesembolsoBs = round2(Number(t?.SueldosPagadosBs ?? sueldosPagadoBs));
  const pagosClientesBs = round2(Number(t?.PagosAcreedoresBs) || 0);
  const capitalBs = round2(Number(t?.CapitalBs) || 0);
  const interesesBs = round2(Number(t?.InteresesBs) || 0);
  const totalDesembolsosBs = round2(
    Number(t?.TotalDesembolsosBs ?? sueldosPagadosDesembolsoBs + pagosClientesBs)
  );
  const prestamosBs = round2(
    Number(
      generalData.deudas?.totales?.PrestamosBs ??
        (generalData.deudas?.registroGeneral || []).reduce(
          (acc, m) => acc + (Number(m.Prestamo) || 0),
          0
        )
    )
  );

  // Si el período se extiende al futuro y tenemos deudas/pagos locales cargados,
  // recalcular el saldo de cierre exactamente hasta hoy (`cutoffISO <= todayISO`).
  let overrideSaldoCierreBs: number | undefined;
  let overrideSaldoCierreUsd: number | undefined;
  if (
    isFutureCutoffClamped &&
    ((adminData.deudas && adminData.deudas.length > 0) ||
      (adminData.pagos_deudas && adminData.pagos_deudas.length > 0))
  ) {
    const clamped = calcularSaldosAlCierre(adminData.deudas, adminData.pagos_deudas, cutoffISO);
    overrideSaldoCierreBs = clamped.saldoBs;
    overrideSaldoCierreUsd = clamped.saldoUsd;
  }

  return {
    cutoffISO,
    rawCutoffISO,
    isFutureCutoffClamped,
    ventasBs,
    utilidadesBs,
    margenPct,
    comprasBs,
    sueldosPagadosDesembolsoBs,
    pagosClientesBs,
    capitalBs,
    interesesBs,
    totalDesembolsosBs,
    prestamosBs,
    sueldosTotalBs,
    sueldosPagadoBs,
    sueldosPendienteBs,
    overrideSaldoCierreBs,
    overrideSaldoCierreUsd,
  };
}
