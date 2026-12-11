import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  FileBarChart2,
  Loader2,
  AlertCircle,
  Landmark,
  Users,
  Filter,
  X,
} from 'lucide-react';
import {
  AdminMemoryData,
  AdminSyncModule,
  ReporteDeudasResponseData,
  ReporteDeudasSaldoItem,
  ReporteGeneralResponseData,
  ReportePeriodoPayload,
  ReporteSueldosCriterio,
  ReporteSueldosResponseData,
} from '../../types';
import {
  buildDeudasReportKey,
  buildGeneralReportKey,
  buildSueldosReportKey,
  fetchCachedReporteDeudas,
  fetchCachedReporteGeneral,
  fetchCachedReporteSueldos,
  getCachedReporteDeudas,
  getCachedReporteGeneral,
  getCachedReporteSueldos,
  isCachedReportDirty,
  subscribeAdminReportsCache,
} from '../../sync/adminReportsCache';
import {
  calcularSaldosAlCierre,
  exportToExcel,
  formatBs,
  formatCurrency,
  formatDateES,
  formatExchangeRate,
  formatNumber,
  formatPercentES,
  formatQuantityES,
  formatUsd,
  getLocalTodayISO,
  getMonthName,
  getPeriodCutoffISO,
  MONTH_NAMES_ES,
  translateAdminError,
} from '../../utils/adminFormat';
import {
  enrichAndGroupRegistroGeneral,
  formatRegistroAmount,
} from '../../utils/cuentasPorPagarHelpers';
import { PrintableDocument, PrintTableSection } from './PrintDocumentModal';
import {
  AdminMobileHeaderOverride,
  AdminStickyScreenHeader,
  scrollAdminToTop,
} from './MobileSubScreenHeader';
import { AdminShareMenuButton } from './AdminShareMenuButton';
import { CustomSelect } from '../CustomSelect';
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_BTN_SECONDARY,
  ADMIN_CARD_CLASS,
  ADMIN_FIN_TONE,
  ADMIN_INPUT_CLASS,
  ADMIN_STICKY_TH_CLASS,
  ADMIN_STICKY_THEAD_ROW_CLASS,
  AdminSubmenuGrid,
} from './AdminUiPrimitives';
import {
  BACK_PRIORITY,
  useRegisterBackModal,
  useRegisterBackScreen,
} from '../../hooks/useBackNavigation';

interface ReportesAdminModuleProps {
  token: string;
  adminKey: string;
  adminData: AdminMemoryData;
  syncing: boolean;
  syncError: string | null;
  onSyncModules: (modules: AdminSyncModule[]) => Promise<void>;
  onAdminAuthInvalid: (error?: string) => void;
  onPrintDocument: (doc: PrintableDocument) => void;
  onSuccessToast: (msg: string) => void;
  onErrorToast: (msg: string) => void;
  onMobileHeaderChange?: (header: AdminMobileHeaderOverride | null) => void;
  resetSignal?: number;
}

type ReportKind = 'general' | 'deudas' | 'sueldos';
type ReportSection = 'home' | ReportKind;
type PeriodMode = 'anual' | 'mensual' | 'personalizado';

function getDefaultPeriod(): { year: number; month: number; desde: string; hasta: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  return {
    year,
    month,
    desde: `${year}-01-01`,
    hasta: getLocalTodayISO(),
  };
}

function periodoLabelShort(periodo?: string): string {
  if (periodo === 'PRIMERA') return '1ª Quincena';
  if (periodo === 'SEGUNDA') return '2ª Quincena';
  return 'Mensual';
}

interface HistoricalBalancesResult {
  hasOpening: boolean;
  saldoInicialBs: number;
  saldoInicialUsd: number;
  saldoCierreBs: number;
  saldoCierreUsd: number;
  saldosAlInicio: ReporteDeudasSaldoItem[];
  saldosAlCierre: ReporteDeudasSaldoItem[];
}

function normalizeSaldoItems(rows: unknown): ReporteDeudasSaldoItem[] {
  if (!Array.isArray(rows)) return [];
  const items: ReporteDeudasSaldoItem[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const monedaRaw = String(r.Moneda || '').toUpperCase();
    const moneda: 'BS' | 'USD' = monedaRaw === 'USD' ? 'USD' : 'BS';
    const saldo = Number(r.Saldo ?? r.SaldoAlCierre ?? r.SaldoPendiente ?? 0);
    if (!Number.isFinite(saldo)) continue;
    items.push({
      DeudaID: String(r.DeudaID ?? r.ID ?? ''),
      AcreedorID: String(r.AcreedorID ?? ''),
      Nombre: String(r.Nombre ?? r.Acreedor ?? 'Sin nombre'),
      Moneda: moneda,
      Saldo: Math.round(saldo * 100) / 100,
    });
  }
  return items;
}

function sumSaldoItems(items: ReporteDeudasSaldoItem[]): { bs: number; usd: number } {
  let bs = 0;
  let usd = 0;
  for (const item of items) {
    if (item.Moneda === 'USD') usd += item.Saldo;
    else bs += item.Saldo;
  }
  return {
    bs: Math.round(bs * 100) / 100,
    usd: Math.round(usd * 100) / 100,
  };
}

/**
 * Fuente principal: saldos históricos devueltos directamente por el backend
 * (`saldosAlInicio`, `saldosAlCierre`, `totales.SaldoInicialBs`, `totales.SaldoInicialUSD`,
 * `totales.SaldoBs`, `totales.SaldoUSD`). No recalcula en cliente cuando el servidor entrega
 * dichos valores. Solo cae al cálculo local si el backend no devuelve ningún campo de cierre.
 */
function resolveBackendHistoricalBalances(
  deudasReport: ReporteDeudasResponseData | null | undefined,
  adminData: AdminMemoryData,
  cutoffISO: string,
  acreedorId?: string
): HistoricalBalancesResult {
  const totales = deudasReport?.totales;
  const saldosAlInicio = normalizeSaldoItems(deudasReport?.saldosAlInicio);
  const saldosAlCierre = normalizeSaldoItems(deudasReport?.saldosAlCierre);

  const hasBackendOpeningTotals =
    totales != null &&
    (totales.SaldoInicialBs !== undefined || totales.SaldoInicialUSD !== undefined);
  const hasBackendOpeningList = Array.isArray(deudasReport?.saldosAlInicio);
  const hasOpening = hasBackendOpeningTotals || hasBackendOpeningList;

  let saldoInicialBs = 0;
  let saldoInicialUsd = 0;
  if (hasBackendOpeningTotals) {
    const sums = sumSaldoItems(saldosAlInicio);
    saldoInicialBs = Number.isFinite(Number(totales?.SaldoInicialBs))
      ? Math.round(Number(totales?.SaldoInicialBs) * 100) / 100
      : sums.bs;
    saldoInicialUsd = Number.isFinite(Number(totales?.SaldoInicialUSD))
      ? Math.round(Number(totales?.SaldoInicialUSD) * 100) / 100
      : sums.usd;
  } else if (hasBackendOpeningList) {
    const sums = sumSaldoItems(saldosAlInicio);
    saldoInicialBs = sums.bs;
    saldoInicialUsd = sums.usd;
  }

  const hasBackendClosingList = Array.isArray(deudasReport?.saldosAlCierre);
  const hasBackendClosingTotals =
    totales != null &&
    (totales.SaldoBs !== undefined || totales.SaldoUSD !== undefined);

  let saldoCierreBs = 0;
  let saldoCierreUsd = 0;
  if (hasBackendClosingTotals && (hasBackendClosingList || hasOpening)) {
    const sums = sumSaldoItems(saldosAlCierre);
    saldoCierreBs = Number.isFinite(Number(totales?.SaldoBs))
      ? Math.round(Number(totales?.SaldoBs) * 100) / 100
      : sums.bs;
    saldoCierreUsd = Number.isFinite(Number(totales?.SaldoUSD))
      ? Math.round(Number(totales?.SaldoUSD) * 100) / 100
      : sums.usd;
  } else if (hasBackendClosingList) {
    const sums = sumSaldoItems(saldosAlCierre);
    saldoCierreBs = sums.bs;
    saldoCierreUsd = sums.usd;
  } else if (hasBackendClosingTotals) {
    saldoCierreBs = Number.isFinite(Number(totales?.SaldoBs))
      ? Math.round(Number(totales?.SaldoBs) * 100) / 100
      : 0;
    saldoCierreUsd = Number.isFinite(Number(totales?.SaldoUSD))
      ? Math.round(Number(totales?.SaldoUSD) * 100) / 100
      : 0;
  } else {
    const fallback = calcularSaldosAlCierre(
      adminData.deudas,
      adminData.pagos_deudas,
      cutoffISO,
      acreedorId || undefined
    );
    saldoCierreBs = fallback.saldoBs;
    saldoCierreUsd = fallback.saldoUsd;
  }

  return {
    hasOpening,
    saldoInicialBs,
    saldoInicialUsd,
    saldoCierreBs,
    saldoCierreUsd,
    saldosAlInicio,
    saldosAlCierre,
  };
}

export const ReportesAdminModule: React.FC<ReportesAdminModuleProps> = ({
  token,
  adminKey,
  adminData,
  syncError,
  onAdminAuthInvalid,
  onPrintDocument,
  onMobileHeaderChange,
  resetSignal = 0,
}) => {
  const defaults = useMemo(() => getDefaultPeriod(), []);

  const [activeSection, setActiveSection] = useState<ReportSection>('home');
  const reportKind: ReportKind = activeSection === 'home' ? 'general' : activeSection;
  const [periodMode, setPeriodMode] = useState<PeriodMode>('mensual');
  const [selectedYear, setSelectedYear] = useState<number>(defaults.year);
  const [selectedMonth, setSelectedMonth] = useState<number>(defaults.month);
  const [desde, setDesde] = useState<string>(defaults.desde);
  const [hasta, setHasta] = useState<string>(defaults.hasta);
  const [filterModalOpen, setFilterModalOpen] = useState(false);

  useEffect(() => {
    if (resetSignal > 0) {
      setActiveSection('home');
      setFilterModalOpen(false);
    }
  }, [resetSignal]);

  useRegisterBackModal(filterModalOpen, () => setFilterModalOpen(false));

  useRegisterBackScreen(activeSection !== 'home', BACK_PRIORITY.SUBMODULE, () => {
    setActiveSection('home');
    scrollAdminToTop();
  });

  // Filtros contextuales
  const [acreedorId, setAcreedorId] = useState<string>('');
  const [trabajadorId, setTrabajadorId] = useState<string>('');
  const [sueldosCriterio, setSueldosCriterio] = useState<ReporteSueldosCriterio>('PAGADO');

  // Resultados (hidratados de inmediato desde la caché administrativa compartida en memoria)
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generalData, setGeneralData] = useState<ReporteGeneralResponseData | null>(() =>
    getCachedReporteGeneral({ Anio: defaults.year, Mes: defaults.month })
  );
  const [deudasData, setDeudasData] = useState<ReporteDeudasResponseData | null>(() =>
    getCachedReporteDeudas({ Anio: defaults.year, Mes: defaults.month })
  );
  const [sueldosData, setSueldosData] = useState<ReporteSueldosResponseData | null>(() =>
    getCachedReporteSueldos({
      Anio: defaults.year,
      Mes: defaults.month,
      Criterio: 'PAGADO',
    })
  );
  const requestSeqRef = useRef(0);

  const yearOptions = useMemo(() => {
    const set = new Set<number>([
      defaults.year - 2,
      defaults.year - 1,
      defaults.year,
      defaults.year + 1,
    ]);
    adminData.ventas_mensuales.forEach((v) => v.Anio > 2000 && set.add(v.Anio));
    adminData.planillas.forEach((p) => p.Anio > 2000 && set.add(p.Anio));
    return Array.from(set).sort((a, b) => b - a);
  }, [adminData.ventas_mensuales, adminData.planillas, defaults.year]);

  const periodDescription = useMemo(() => {
    if (periodMode === 'anual') return `Año ${selectedYear}`;
    if (periodMode === 'mensual') return `${getMonthName(selectedMonth)} ${selectedYear}`;
    return `${formatDateES(desde)} – ${formatDateES(hasta)}`;
  }, [periodMode, selectedYear, selectedMonth, desde, hasta]);

  const cutoffISO = useMemo(
    () =>
      getPeriodCutoffISO({
        mode: periodMode,
        anio: selectedYear,
        mes: selectedMonth,
        hasta,
      }),
    [periodMode, selectedYear, selectedMonth, hasta]
  );

  const buildPeriodPayload = useCallback((): ReportePeriodoPayload | null => {
    if (periodMode === 'anual') return { Anio: selectedYear };
    if (periodMode === 'mensual') return { Anio: selectedYear, Mes: selectedMonth };
    if (!desde || !hasta || desde > hasta) return null;
    return { Desde: desde, Hasta: hasta };
  }, [periodMode, selectedYear, selectedMonth, desde, hasta]);

  const syncVisibleReportFromCache = useCallback(() => {
    const periodPayload = buildPeriodPayload();
    if (!periodPayload) return;

    const cachedGeneral = getCachedReporteGeneral(periodPayload);
    if (cachedGeneral) setGeneralData(cachedGeneral);

    const cachedDeudas = getCachedReporteDeudas({
      ...periodPayload,
      ...(acreedorId ? { AcreedorID: acreedorId } : {}),
    });
    if (cachedDeudas) setDeudasData(cachedDeudas);

    const cachedSueldos = getCachedReporteSueldos({
      ...periodPayload,
      ...(trabajadorId ? { TrabajadorID: trabajadorId } : {}),
      Criterio: sueldosCriterio,
    });
    if (cachedSueldos) setSueldosData(cachedSueldos);
  }, [buildPeriodPayload, acreedorId, trabajadorId, sueldosCriterio]);

  useEffect(() => {
    syncVisibleReportFromCache();
    return subscribeAdminReportsCache(syncVisibleReportFromCache);
  }, [syncVisibleReportFromCache]);

  const fetchReport = useCallback(async () => {
    const periodPayload = buildPeriodPayload();
    if (!periodPayload) {
      setError('Seleccione un rango de fechas válido.');
      return;
    }

    if (reportKind === 'general') {
      const cached = getCachedReporteGeneral(periodPayload);
      const dirty = isCachedReportDirty(buildGeneralReportKey(periodPayload));
      if (cached) {
        setGeneralData(cached);
        setError(null);
        if (!dirty) {
          setLoading(false);
          return;
        }
      }
    } else if (reportKind === 'deudas') {
      const deudasPayload = {
        ...periodPayload,
        ...(acreedorId ? { AcreedorID: acreedorId } : {}),
      };
      const cached = getCachedReporteDeudas(deudasPayload);
      const dirty = isCachedReportDirty(buildDeudasReportKey(deudasPayload));
      if (cached) {
        setDeudasData(cached);
        setError(null);
        if (!dirty) {
          setLoading(false);
          return;
        }
      }
    } else {
      const sueldosPayload = {
        ...periodPayload,
        ...(trabajadorId ? { TrabajadorID: trabajadorId } : {}),
        Criterio: sueldosCriterio,
      };
      const cached = getCachedReporteSueldos(sueldosPayload);
      const dirty = isCachedReportDirty(buildSueldosReportKey(sueldosPayload));
      if (cached) {
        setSueldosData(cached);
        setError(null);
        if (!dirty) {
          setLoading(false);
          return;
        }
      }
    }

    const reqSeq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      if (reportKind === 'general') {
        const res = await fetchCachedReporteGeneral(token, adminKey, periodPayload);
        if (reqSeq !== requestSeqRef.current || res.stale) return;
        if (!res.success || !res.data) {
          if (res.authInvalid) {
            onAdminAuthInvalid(res.error);
            return;
          }
          setError(translateAdminError(res.error, 'No se pudo cargar el reporte general.'));
          return;
        }
        setGeneralData(res.data);
      } else if (reportKind === 'deudas') {
        const res = await fetchCachedReporteDeudas(token, adminKey, {
          ...periodPayload,
          ...(acreedorId ? { AcreedorID: acreedorId } : {}),
        });
        if (reqSeq !== requestSeqRef.current || res.stale) return;
        if (!res.success || !res.data) {
          if (res.authInvalid) {
            onAdminAuthInvalid(res.error);
            return;
          }
          setError(translateAdminError(res.error, 'No se pudo cargar el reporte de cuentas por pagar.'));
          return;
        }
        setDeudasData(res.data);
      } else {
        const res = await fetchCachedReporteSueldos(token, adminKey, {
          ...periodPayload,
          ...(trabajadorId ? { TrabajadorID: trabajadorId } : {}),
          Criterio: sueldosCriterio,
        });
        if (reqSeq !== requestSeqRef.current || res.stale) return;
        if (!res.success || !res.data) {
          if (res.authInvalid) {
            onAdminAuthInvalid(res.error);
            return;
          }
          setError(translateAdminError(res.error, 'No se pudo cargar el reporte de sueldos.'));
          return;
        }
        setSueldosData(res.data);
      }
    } finally {
      if (reqSeq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [
    buildPeriodPayload,
    reportKind,
    token,
    adminKey,
    acreedorId,
    trabajadorId,
    sueldosCriterio,
    onAdminAuthInvalid,
  ]);

  useEffect(() => {
    if (activeSection === 'home') return;
    void fetchReport();
  }, [activeSection, fetchReport]);

  const mobileShareRef = useRef({
    handlePrintOrPdf: () => {},
    handleExportExcel: () => {},
  });

  const hasCurrentReportData =
    (reportKind === 'general' && Boolean(generalData)) ||
    (reportKind === 'deudas' && Boolean(deudasData)) ||
    (reportKind === 'sueldos' && Boolean(sueldosData));

  useEffect(() => {
    if (!onMobileHeaderChange) return;
    if (activeSection === 'home') {
      onMobileHeaderChange(null);
    } else {
      onMobileHeaderChange({
        title:
          activeSection === 'general'
            ? 'Reporte general'
            : activeSection === 'deudas'
              ? 'Cuentas por pagar'
              : 'Sueldos',
        subtitle: periodDescription,
        onBack: () => {
          setActiveSection('home');
          scrollAdminToTop();
        },
        rightActions: (
          <AdminShareMenuButton
            disabled={!hasCurrentReportData || loading}
            onPrint={() => mobileShareRef.current.handlePrintOrPdf()}
            onSavePdf={() => mobileShareRef.current.handlePrintOrPdf()}
            onExportExcel={() => mobileShareRef.current.handleExportExcel()}
          />
        ),
      });
    }
    return () => {
      onMobileHeaderChange(null);
    };
  }, [onMobileHeaderChange, activeSection, periodDescription, hasCurrentReportData, loading]);

  // Saldos históricos desde el backend (inicio y cierre del periodo)
  const generalBalances = useMemo(
    () => resolveBackendHistoricalBalances(generalData?.deudas, adminData, cutoffISO),
    [generalData?.deudas, adminData, cutoffISO]
  );

  const deudasBalances = useMemo(
    () => resolveBackendHistoricalBalances(deudasData, adminData, cutoffISO, acreedorId),
    [deudasData, adminData, cutoffISO, acreedorId]
  );

  const enrichedDeudasMovements = useMemo(
    () =>
      enrichAndGroupRegistroGeneral({
        rawRows: deudasData?.registroGeneral || [],
        acreedores: adminData.acreedores,
        deudas: adminData.deudas,
        pagos: adminData.pagos_deudas,
      }),
    [deudasData?.registroGeneral, adminData.acreedores, adminData.deudas, adminData.pagos_deudas]
  );

  const sueldosByWorker = useMemo(() => {
    if (!sueldosData) return [];
    const map = new Map<
      string,
      { nombre: string; lineas: number; totalBs: number; pagadoBs: number; pendienteBs: number }
    >();
    for (const l of sueldosData.lineas) {
      const key = l.TrabajadorID || l.NombreTrabajador;
      const cur = map.get(key) || {
        nombre: l.NombreTrabajador || 'Trabajador',
        lineas: 0,
        totalBs: 0,
        pagadoBs: 0,
        pendienteBs: 0,
      };
      cur.lineas += 1;
      cur.totalBs += Number(l.TotalBs) || 0;
      if (l.Estado === 'PAGADO') cur.pagadoBs += Number(l.TotalBs) || 0;
      else cur.pendienteBs += Number(l.TotalBs) || 0;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalBs - a.totalBs);
  }, [sueldosData]);

  // ============================================================================
  // IMPRIMIR / PDF Y EXCEL
  // ============================================================================

  const handlePrintOrPdf = () => {
    if (reportKind === 'general' && generalData) {
      const t = generalData.totales;
      const hasVentas =
        (generalData.ventas?.MesesRegistrados ?? 0) > 0 ||
        (generalData.ventas?.registros?.length ?? 0) > 0;
      const margin =
        hasVentas && t.VentasBs > 0 ? (t.UtilidadesBs / t.VentasBs) * 100 : null;
      const sueldosTotal = Number(generalData.sueldos?.totalBs) || 0;
      const sueldosPagado = Number(generalData.sueldos?.pagadoBs ?? t.SueldosPagadosBs) || 0;
      const sueldosPendiente = Math.max(0, sueldosTotal - sueldosPagado);
      const prestamosBs = Number(generalData.deudas?.totales?.PrestamosBs) || 0;

      const tables: PrintTableSection[] = [
        {
          heading: '1. Ventas y utilidades',
          columns: [
            { label: 'Concepto' },
            { label: 'Importe', align: 'right' },
          ],
          rows: hasVentas
            ? [
                ['Ventas', formatBs(t.VentasBs)],
                [
                  `Utilidades${margin !== null ? ` (Margen ${formatPercentES(margin)})` : ''}`,
                  formatBs(t.UtilidadesBs),
                ],
                ['Compras', formatBs(t.ComprasBs)],
              ]
            : [['Ventas y utilidades', 'Sin registro en el periodo']],
        },
        {
          heading: '2. Desembolsos administrativos',
          columns: [
            { label: 'Concepto' },
            { label: 'Importe', align: 'right' },
          ],
          rows: [
            ['Sueldos pagados', formatBs(t.SueldosPagadosBs)],
            ['Pagos a clientes', formatBs(t.PagosAcreedoresBs)],
            ['   · Capital amortizado (informativo)', formatBs(t.CapitalBs)],
            ['   · Intereses pagados (informativo)', formatBs(t.InteresesBs)],
          ],
          totalsRow: ['TOTAL DESEMBOLSOS', formatBs(t.TotalDesembolsosBs)],
        },
        {
          heading: '3. Cuentas por pagar',
          columns: [
            { label: 'Concepto' },
            { label: 'Importe', align: 'right' },
          ],
          rows: [
            ...(generalBalances.hasOpening
              ? [
                  ['Saldo inicial Bs', formatBs(generalBalances.saldoInicialBs)],
                  ['Saldo inicial USD', formatUsd(generalBalances.saldoInicialUsd)],
                ]
              : []),
            ['Préstamos recibidos', formatBs(prestamosBs)],
            ['Pagos efectuados', formatBs(t.PagosAcreedoresBs)],
            [`Saldo al cierre Bs (${formatDateES(cutoffISO)})`, formatBs(generalBalances.saldoCierreBs)],
            [`Saldo al cierre USD (${formatDateES(cutoffISO)})`, formatUsd(generalBalances.saldoCierreUsd)],
          ],
        },
        {
          heading: '4. Sueldos',
          columns: [
            { label: 'Concepto' },
            { label: 'Importe', align: 'right' },
          ],
          rows: [
            ['Total planilla', formatBs(sueldosTotal)],
            ['Total pagado', formatBs(sueldosPagado)],
            ['Pendiente', formatBs(sueldosPendiente)],
          ],
        },
      ];

      onPrintDocument({
        format: 'a4',
        title: 'Reporte Administrativo General',
        subtitle: periodDescription,
        tables,
      });
    } else if (reportKind === 'deudas' && deudasData) {
      const movs = enrichedDeudasMovements.rows;
      const movTotals = enrichedDeudasMovements.totals;
      const activeClosingRows = deudasBalances.saldosAlCierre.filter((s) => s.Saldo > 0);
      const printTables: PrintTableSection[] = [
        {
          heading: 'Movimientos del periodo',
          columns: [
            { label: 'Fecha' },
            { label: 'Nombre' },
            { label: 'Detalle' },
            { label: 'Método' },
            { label: 'Préstamo', align: 'right' },
            { label: 'Devolución', align: 'right' },
            { label: 'TC', align: 'right' },
          ],
          rows: movs.map((r) => [
            formatDateES(r.fecha),
            r.nombre,
            r.detalle,
            r.metodo || '—',
            formatRegistroAmount(r.prestamoOriginal, r.moneda),
            formatRegistroAmount(r.devolucionOriginal, r.moneda),
            r.tc && r.tc !== 1 ? formatExchangeRate(r.tc) : '—',
          ]),
          totalsRow: [
            'TOTALES',
            '',
            `${movs.length} mov.`,
            '',
            `Bs ${formatNumber(movTotals.prestamosBs)} / $ ${formatNumber(movTotals.prestamosUsd)}`,
            `Bs ${formatNumber(movTotals.devolucionesBs)} / $ ${formatNumber(movTotals.devolucionesUsd)}`,
            '',
          ],
        },
      ];

      if (activeClosingRows.length > 0) {
        printTables.push({
          heading: `Saldos al cierre (${formatDateES(cutoffISO)})`,
          columns: [
            { label: 'Cliente / Deuda' },
            { label: 'Moneda', align: 'center' },
            { label: 'Saldo al cierre', align: 'right' },
          ],
          rows: activeClosingRows.map((item) => [
            item.Nombre,
            item.Moneda === 'USD' ? 'USD' : 'Bs',
            formatCurrency(item.Saldo, item.Moneda),
          ]),
        });
      }

      onPrintDocument({
        format: 'a4',
        title: 'Reporte de Cuentas por Pagar',
        subtitle: periodDescription,
        summaryItems: [
          ...(deudasBalances.hasOpening
            ? [
                { label: 'Saldo inicial Bs', value: formatBs(deudasBalances.saldoInicialBs) },
                { label: 'Saldo inicial USD', value: formatUsd(deudasBalances.saldoInicialUsd) },
              ]
            : []),
          { label: 'Préstamos Bs', value: formatBs(movTotals.prestamosBs) },
          { label: 'Devoluciones Bs', value: formatBs(movTotals.devolucionesBs), highlight: true },
          { label: 'Préstamos USD', value: formatUsd(movTotals.prestamosUsd) },
          { label: 'Devoluciones USD', value: formatUsd(movTotals.devolucionesUsd) },
          {
            label: `Saldo cierre Bs (${formatDateES(cutoffISO)})`,
            value: formatBs(deudasBalances.saldoCierreBs),
          },
          {
            label: `Saldo cierre USD (${formatDateES(cutoffISO)})`,
            value: formatUsd(deudasBalances.saldoCierreUsd),
          },
        ],
        tables: printTables,
      });
    } else if (reportKind === 'sueldos' && sueldosData) {
      const pendiente = Math.max(0, (sueldosData.totalBs || 0) - (sueldosData.pagadoBs || 0));
      onPrintDocument({
        format: 'a4',
        title: 'Reporte de Sueldos',
        subtitle: `${periodDescription} · Criterio: ${sueldosCriterio === 'PAGADO' ? 'Pagado' : 'Trabajado'}`,
        summaryItems: [
          { label: 'Total planilla', value: formatBs(sueldosData.totalBs), highlight: true },
          { label: 'Pagado', value: formatBs(sueldosData.pagadoBs) },
          { label: 'Pendiente', value: formatBs(pendiente) },
          { label: 'Registros', value: String(sueldosData.lineas.length) },
        ],
        tables: [
          {
            heading: 'Resumen por trabajador',
            columns: [
              { label: 'Trabajador' },
              { label: 'Líneas', align: 'center' },
              { label: 'Total', align: 'right' },
              { label: 'Pagado', align: 'right' },
              { label: 'Pendiente', align: 'right' },
            ],
            rows: sueldosByWorker.map((w) => [
              w.nombre,
              String(w.lineas),
              formatBs(w.totalBs),
              formatBs(w.pagadoBs),
              formatBs(w.pendienteBs),
            ]),
            totalsRow: [
              'TOTALES',
              String(sueldosData.lineas.length),
              formatBs(sueldosData.totalBs),
              formatBs(sueldosData.pagadoBs),
              formatBs(pendiente),
            ],
          },
        ],
      });
    }
  };

  const handleExportExcel = () => {
    if (reportKind === 'general' && generalData) {
      const t = generalData.totales;
      exportToExcel(`reporte_general_${selectedYear}`, [
        {
          name: 'Reporte General',
          title: `TIENDA IBNIAS — Reporte General (${periodDescription})`,
          columns: [
            { header: 'Sección' },
            { header: 'Concepto' },
            { header: 'Importe', align: 'right', type: 'number' },
          ],
          rows: [
            ['Ventas y utilidades', 'Ventas (Bs)', t.VentasBs],
            ['Ventas y utilidades', 'Utilidades (Bs)', t.UtilidadesBs],
            ['Ventas y utilidades', 'Compras (Bs)', t.ComprasBs],
            ['Desembolsos', 'Sueldos pagados (Bs)', t.SueldosPagadosBs],
            ['Desembolsos', 'Pagos a clientes (Bs)', t.PagosAcreedoresBs],
            ['Desembolsos', 'Capital pagado (Bs)', t.CapitalBs],
            ['Desembolsos', 'Intereses pagados (Bs)', t.InteresesBs],
            ['Desembolsos', 'Total desembolsos (Bs)', t.TotalDesembolsosBs],
            ...(generalBalances.hasOpening
              ? [
                  ['Cuentas por pagar', 'Saldo inicial (Bs)', generalBalances.saldoInicialBs],
                  ['Cuentas por pagar', 'Saldo inicial (USD)', generalBalances.saldoInicialUsd],
                ]
              : []),
            ['Cuentas por pagar', 'Saldo al cierre (Bs)', generalBalances.saldoCierreBs],
            ['Cuentas por pagar', 'Saldo al cierre (USD)', generalBalances.saldoCierreUsd],
            ['Sueldos', 'Total planilla (Bs)', generalData.sueldos?.totalBs ?? 0],
            ['Sueldos', 'Total pagado (Bs)', generalData.sueldos?.pagadoBs ?? 0],
          ],
        },
      ]);
    } else if (reportKind === 'deudas' && deudasData) {
      const movs = enrichedDeudasMovements.rows;
      const movTotals = enrichedDeudasMovements.totals;
      const sheets: Parameters<typeof exportToExcel>[1] = [
        {
          name: 'Resumen saldos',
          title: `TIENDA IBNIAS — Saldos históricos (${periodDescription})`,
          columns: [
            { header: 'Concepto' },
            { header: 'Moneda' },
            { header: 'Importe', align: 'right', type: 'number' },
          ],
          rows: [
            ...(deudasBalances.hasOpening
              ? [
                  ['Saldo inicial', 'Bs', deudasBalances.saldoInicialBs],
                  ['Saldo inicial', 'USD', deudasBalances.saldoInicialUsd],
                ]
              : []),
            ['Préstamos del periodo', 'Bs', movTotals.prestamosBs],
            ['Devoluciones del periodo', 'Bs', movTotals.devolucionesBs],
            ['Préstamos del periodo', 'USD', movTotals.prestamosUsd],
            ['Devoluciones del periodo', 'USD', movTotals.devolucionesUsd],
            [`Saldo al cierre (${formatDateES(cutoffISO)})`, 'Bs', deudasBalances.saldoCierreBs],
            [`Saldo al cierre (${formatDateES(cutoffISO)})`, 'USD', deudasBalances.saldoCierreUsd],
          ],
        },
        {
          name: 'Movimientos',
          title: `TIENDA IBNIAS — Cuentas por Pagar (${periodDescription})`,
          columns: [
            { header: 'Fecha' },
            { header: 'Nombre' },
            { header: 'Detalle' },
            { header: 'Método' },
            { header: 'Moneda' },
            { header: 'Préstamo', align: 'right', type: 'number' },
            { header: 'Devolución', align: 'right', type: 'number' },
            { header: 'TC', align: 'right', type: 'number' },
          ],
          rows: movs.map((r) => [
            formatDateES(r.fecha),
            r.nombre,
            r.detalle,
            r.metodo || '',
            r.moneda,
            r.prestamoOriginal,
            r.devolucionOriginal,
            r.tc || 1,
          ]),
        },
      ];
      const activeClosingRows = deudasBalances.saldosAlCierre.filter((s) => s.Saldo > 0);
      if (activeClosingRows.length > 0) {
        sheets.push({
          name: 'Saldos al cierre',
          title: `TIENDA IBNIAS — Saldos al cierre al ${formatDateES(cutoffISO)}`,
          columns: [
            { header: 'Cliente / Deuda' },
            { header: 'Moneda' },
            { header: 'Saldo al cierre', align: 'right', type: 'number' },
          ],
          rows: activeClosingRows.map((item) => [
            item.Nombre,
            item.Moneda === 'USD' ? 'USD' : 'Bs',
            item.Saldo,
          ]),
        });
      }
      exportToExcel(`reporte_cuentas_por_pagar_${selectedYear}`, sheets);
    } else if (reportKind === 'sueldos' && sueldosData) {
      exportToExcel(`reporte_sueldos_${selectedYear}`, [
        {
          name: 'Sueldos',
          title: `TIENDA IBNIAS — Reporte de Sueldos (${periodDescription})`,
          columns: [
            { header: 'Trabajador' },
            { header: 'Periodo' },
            { header: 'Cant./Hrs', align: 'right', type: 'number' },
            { header: 'Precio (Bs)', align: 'right', type: 'number' },
            { header: 'Total (Bs)', align: 'right', type: 'number' },
            { header: 'Estado' },
            { header: 'Fecha pago' },
            { header: 'Método' },
          ],
          rows: sueldosData.lineas.map((l) => [
            l.NombreTrabajador,
            periodoLabelShort(l.Periodo),
            l.Cantidad,
            l.Precio,
            l.TotalBs,
            l.Estado,
            l.FechaPago ? formatDateES(l.FechaPago) : '',
            String(l.MetodoPago || ''),
          ]),
        },
      ]);
    }
  };

  // ============================================================================
  // FILTROS COMPACTOS
  // ============================================================================

  const renderFilterFields = () => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center gap-2">
      <CustomSelect
        value={periodMode}
        onChange={(val) => setPeriodMode(val as PeriodMode)}
        size="sm"
        ariaLabel="Tipo de periodo"
        sheetTitle="Tipo de periodo"
        className="w-full lg:w-[136px]"
        buttonClassName="font-semibold"
        options={[
          { value: 'mensual', label: 'Mensual' },
          { value: 'anual', label: 'Anual' },
          { value: 'personalizado', label: 'Por fechas' },
        ]}
      />

      {periodMode !== 'personalizado' && (
        <CustomSelect
          value={selectedYear}
          onChange={(val) => setSelectedYear(Number(val))}
          size="sm"
          ariaLabel="Año"
          sheetTitle="Seleccionar año"
          className="w-full lg:w-[96px]"
          buttonClassName="font-semibold tabular-nums"
          options={yearOptions}
        />
      )}

      {periodMode === 'mensual' && (
        <CustomSelect
          value={selectedMonth}
          onChange={(val) => setSelectedMonth(Number(val))}
          size="sm"
          ariaLabel="Mes"
          sheetTitle="Seleccionar mes"
          className="w-full lg:w-[136px]"
          buttonClassName="font-semibold"
          options={MONTH_NAMES_ES.map((m, idx) => ({
            value: String(idx + 1),
            label: m,
          }))}
        />
      )}

      {periodMode === 'personalizado' && (
        <>
          <input
            type="date"
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
            className={`${ADMIN_INPUT_CLASS} h-9 px-2.5 text-xs`}
          />
          <input
            type="date"
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
            className={`${ADMIN_INPUT_CLASS} h-9 px-2.5 text-xs`}
          />
        </>
      )}

      {reportKind === 'deudas' && (
        <CustomSelect
          value={acreedorId}
          onChange={setAcreedorId}
          size="sm"
          ariaLabel="Cliente"
          sheetTitle="Filtrar cliente"
          className="w-full lg:w-[190px]"
          options={[
            { value: '', label: 'Todos los clientes' },
            ...adminData.acreedores.map((a) => ({ value: a.ID, label: a.Nombre })),
          ]}
        />
      )}

      {reportKind === 'sueldos' && (
        <>
          <CustomSelect
            value={trabajadorId}
            onChange={setTrabajadorId}
            size="sm"
            ariaLabel="Trabajador"
            sheetTitle="Filtrar trabajador"
            className="w-full lg:w-[190px]"
            options={[
              { value: '', label: 'Todos los trabajadores' },
              ...adminData.trabajadores.map((t) => ({ value: t.ID, label: t.Nombre })),
            ]}
          />
          <CustomSelect
            value={sueldosCriterio}
            onChange={(val) => setSueldosCriterio(val as ReporteSueldosCriterio)}
            size="sm"
            ariaLabel="Criterio de sueldos"
            sheetTitle="Criterio de sueldos"
            className="w-full lg:w-[175px]"
            buttonClassName="font-semibold"
            options={[
              { value: 'PAGADO', label: 'Por fecha de pago' },
              { value: 'TRABAJADO', label: 'Por mes trabajado' },
            ]}
          />
        </>
      )}
    </div>
  );

  // ============================================================================
  // CUERPO DE CADA REPORTE (COMPACTO, SIN TARJETAS ANIDADAS)
  // ============================================================================

  const renderReportContent = () => {
    const hasData =
      (reportKind === 'general' && Boolean(generalData)) ||
      (reportKind === 'deudas' && Boolean(deudasData)) ||
      (reportKind === 'sueldos' && Boolean(sueldosData));

    return (
      <div className="space-y-3">
        {/* Barra de filtros en escritorio (acciones Imprimir / PDF / Excel unificadas en el encabezado fijo) */}
        <div className="hidden lg:flex bg-white rounded-2xl border border-slate-200/90 p-3 flex-wrap items-center justify-between gap-2">
          <div>{renderFilterFields()}</div>
          {loading && <Loader2 className="h-4 w-4 text-blue-600 animate-spin shrink-0" />}
        </div>

        {/* Barra de filtros móvil */}
        <div className="lg:hidden bg-white rounded-2xl border border-slate-200/90 p-2.5 space-y-2">
          {loading && (
            <div className="flex items-center justify-end gap-1.5 text-[11px] font-medium text-slate-500">
              <Loader2 className="h-3.5 w-3.5 text-blue-600 animate-spin" />
              <span>Actualizando...</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setFilterModalOpen(true)}
            className={`w-full h-10 px-3.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 ${ADMIN_BTN_SECONDARY}`}
          >
            <Filter className="h-4 w-4 text-slate-600" />
            <span>Filtros</span>
          </button>
        </div>

        {error && (
          <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {error}
          </div>
        )}

        {loading && !hasData ? (
          <div className="bg-white rounded-2xl border border-slate-200/90 p-10 text-center">
            <Loader2 className="h-6 w-6 text-blue-600 animate-spin mx-auto" />
          </div>
        ) : (
          <>
            {/* ========== 1. REPORTE GENERAL (4 SECCIONES COMPACTAS) ========== */}
            {reportKind === 'general' && generalData && (() => {
              const t = generalData.totales;
              const hasVentas =
                (generalData.ventas?.MesesRegistrados ?? 0) > 0 ||
                (generalData.ventas?.registros?.length ?? 0) > 0;
              const margin =
                hasVentas && t.VentasBs > 0 ? (t.UtilidadesBs / t.VentasBs) * 100 : null;
              const sueldosTotal = Number(generalData.sueldos?.totalBs) || 0;
              const sueldosPagado =
                Number(generalData.sueldos?.pagadoBs ?? t.SueldosPagadosBs) || 0;
              const sueldosPendiente = Math.max(0, sueldosTotal - sueldosPagado);
              const prestamosBs = Number(generalData.deudas?.totales?.PrestamosBs) || 0;

              const utilTone =
                t.UtilidadesBs > 0
                  ? ADMIN_FIN_TONE.salesText
                  : t.UtilidadesBs < 0
                    ? ADMIN_FIN_TONE.dangerText
                    : ADMIN_FIN_TONE.zeroText;

              return (
                <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-200 overflow-hidden">
                  {/* Sección 1: Ventas y utilidades */}
                  <div className="p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      1. Ventas y utilidades
                    </h3>
                    {!hasVentas ? (
                      <p className="text-xs text-slate-500 py-1">
                        Sin registro en {periodDescription}.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 text-xs sm:text-sm">
                        <div className="py-1.5 flex items-center justify-between gap-2">
                          <span className="text-slate-700">Ventas</span>
                          <span
                            className={`font-bold tabular-nums whitespace-nowrap ${
                              t.VentasBs > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                            }`}
                          >
                            {formatBs(t.VentasBs)}
                          </span>
                        </div>
                        <div className="py-1.5 flex items-center justify-between gap-2">
                          <span className="text-slate-700">
                            Utilidades
                            {margin !== null && (
                              <span
                                className={`text-xs font-semibold ml-1.5 ${
                                  margin > 0
                                    ? ADMIN_FIN_TONE.salesText
                                    : margin < 0
                                      ? ADMIN_FIN_TONE.dangerText
                                      : ADMIN_FIN_TONE.zeroText
                                }`}
                              >
                                ({formatPercentES(margin)})
                              </span>
                            )}
                          </span>
                          <span className={`font-bold tabular-nums whitespace-nowrap ${utilTone}`}>
                            {formatBs(t.UtilidadesBs)}
                          </span>
                        </div>
                        <div className="py-1.5 flex items-center justify-between gap-2">
                          <span className="text-slate-700">Compras</span>
                          <span
                            className={`font-semibold tabular-nums whitespace-nowrap ${
                              t.ComprasBs > 0 ? ADMIN_FIN_TONE.expenseText : ADMIN_FIN_TONE.zeroText
                            }`}
                          >
                            {formatBs(t.ComprasBs)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Sección 2: Desembolsos administrativos */}
                  <div className="p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      2. Desembolsos administrativos
                    </h3>
                    <div className="divide-y divide-slate-100 text-xs sm:text-sm">
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-700">Sueldos pagados</span>
                        <span
                          className={`font-semibold tabular-nums whitespace-nowrap ${
                            t.SueldosPagadosBs > 0
                              ? ADMIN_FIN_TONE.expenseText
                              : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatBs(t.SueldosPagadosBs)}
                        </span>
                      </div>
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-700">Pagos a clientes</span>
                        <span
                          className={`font-semibold tabular-nums whitespace-nowrap ${
                            t.PagosAcreedoresBs > 0
                              ? ADMIN_FIN_TONE.expenseText
                              : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatBs(t.PagosAcreedoresBs)}
                        </span>
                      </div>
                      <div className="py-1 flex items-center justify-between gap-2 text-xs text-slate-500 pl-3">
                        <span>Capital amortizado</span>
                        <span className="tabular-nums whitespace-nowrap">
                          {formatBs(t.CapitalBs)}
                        </span>
                      </div>
                      <div className="py-1 flex items-center justify-between gap-2 text-xs text-slate-500 pl-3">
                        <span>Intereses pagados</span>
                        <span className="tabular-nums whitespace-nowrap">
                          {formatBs(t.InteresesBs)}
                        </span>
                      </div>
                      <div className="pt-2 flex items-center justify-between gap-2 font-bold">
                        <span className="text-slate-900">Total desembolsos</span>
                        <span
                          className={`tabular-nums whitespace-nowrap ${
                            t.TotalDesembolsosBs > 0
                              ? 'text-slate-900'
                              : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatBs(t.TotalDesembolsosBs)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Sección 3: Cuentas por pagar (saldos históricos desde backend) */}
                  <div className="p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      3. Cuentas por pagar
                    </h3>
                    <div className="divide-y divide-slate-100 text-xs sm:text-sm">
                      {generalBalances.hasOpening && (
                        <>
                          <div className="py-1.5 flex items-center justify-between gap-2">
                            <span className="text-slate-700">Saldo inicial Bs</span>
                            <span
                              className={`font-semibold tabular-nums whitespace-nowrap ${
                                generalBalances.saldoInicialBs > 0
                                  ? 'text-slate-800'
                                  : ADMIN_FIN_TONE.zeroText
                              }`}
                            >
                              {formatBs(generalBalances.saldoInicialBs)}
                            </span>
                          </div>
                          <div className="py-1.5 flex items-center justify-between gap-2">
                            <span className="text-slate-700">Saldo inicial USD</span>
                            <span
                              className={`font-semibold tabular-nums whitespace-nowrap ${
                                generalBalances.saldoInicialUsd > 0
                                  ? 'text-slate-800'
                                  : ADMIN_FIN_TONE.zeroText
                              }`}
                            >
                              {formatUsd(generalBalances.saldoInicialUsd)}
                            </span>
                          </div>
                        </>
                      )}
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-700">Préstamos recibidos</span>
                        <span
                          className={`font-semibold tabular-nums whitespace-nowrap ${
                            prestamosBs > 0 ? ADMIN_FIN_TONE.expenseText : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatBs(prestamosBs)}
                        </span>
                      </div>
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-700">Pagos efectuados</span>
                        <span
                          className={`font-semibold tabular-nums whitespace-nowrap ${
                            t.PagosAcreedoresBs > 0
                              ? ADMIN_FIN_TONE.expenseText
                              : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatBs(t.PagosAcreedoresBs)}
                        </span>
                      </div>
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-700">
                          Saldo al cierre Bs{' '}
                          <span className="text-[11px] text-slate-400">
                            ({formatDateES(cutoffISO)})
                          </span>
                        </span>
                        <span
                          className={`font-bold tabular-nums whitespace-nowrap ${
                            generalBalances.saldoCierreBs > 0
                              ? ADMIN_FIN_TONE.pendingText
                              : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatBs(generalBalances.saldoCierreBs)}
                        </span>
                      </div>
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-700">
                          Saldo al cierre USD{' '}
                          <span className="text-[11px] text-slate-400">
                            ({formatDateES(cutoffISO)})
                          </span>
                        </span>
                        <span
                          className={`font-bold tabular-nums whitespace-nowrap ${
                            generalBalances.saldoCierreUsd > 0
                              ? ADMIN_FIN_TONE.pendingText
                              : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatUsd(generalBalances.saldoCierreUsd)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Sección 4: Sueldos */}
                  <div className="p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      4. Sueldos
                    </h3>
                    <div className="divide-y divide-slate-100 text-xs sm:text-sm">
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-700">Total planilla</span>
                        <span
                          className={`font-semibold tabular-nums whitespace-nowrap ${
                            sueldosTotal > 0 ? 'text-slate-900' : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatBs(sueldosTotal)}
                        </span>
                      </div>
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-700">Total pagado</span>
                        <span
                          className={`font-semibold tabular-nums whitespace-nowrap ${
                            sueldosPagado > 0
                              ? ADMIN_FIN_TONE.salesText
                              : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatBs(sueldosPagado)}
                        </span>
                      </div>
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-700">Pendiente</span>
                        <span
                          className={`font-bold tabular-nums whitespace-nowrap ${
                            sueldosPendiente > 0
                              ? ADMIN_FIN_TONE.pendingText
                              : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatBs(sueldosPendiente)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* ========== 2. REPORTE DE CUENTAS POR PAGAR ========== */}
            {reportKind === 'deudas' && deudasData && (() => {
              const activeClosingRows = deudasBalances.saldosAlCierre.filter((s) => s.Saldo > 0);
              const movs = enrichedDeudasMovements.rows;
              const movTotals = enrichedDeudasMovements.totals;
              return (
                <div className={ADMIN_CARD_CLASS + ' overflow-x-clip'}>
                  <div
                    className={`p-3 border-b border-slate-200 bg-slate-50/70 rounded-t-2xl grid gap-3 ${
                      deudasBalances.hasOpening
                        ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-6'
                        : 'grid-cols-2 sm:grid-cols-4'
                    }`}
                  >
                    {deudasBalances.hasOpening && (
                      <>
                        <div>
                          <p className="text-[11px] text-slate-500">Saldo inicial Bs</p>
                          <p
                            className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                              deudasBalances.saldoInicialBs > 0
                                ? 'text-slate-800'
                                : ADMIN_FIN_TONE.zeroText
                            }`}
                          >
                            {formatBs(deudasBalances.saldoInicialBs)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500">Saldo inicial USD</p>
                          <p
                            className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                              deudasBalances.saldoInicialUsd > 0
                                ? 'text-slate-800'
                                : ADMIN_FIN_TONE.zeroText
                            }`}
                          >
                            {formatUsd(deudasBalances.saldoInicialUsd)}
                          </p>
                        </div>
                      </>
                    )}
                    <div>
                      <p className="text-[11px] text-slate-500">Préstamos Bs</p>
                      <p
                        className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                          movTotals.prestamosBs > 0
                            ? 'text-slate-900'
                            : ADMIN_FIN_TONE.zeroText
                        }`}
                      >
                        {formatBs(movTotals.prestamosBs)}
                      </p>
                      {movTotals.prestamosUsd > 0 && (
                        <p className="text-[11px] font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                          {formatUsd(movTotals.prestamosUsd)}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Pagos Bs</p>
                      <p
                        className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                          movTotals.devolucionesBs > 0
                            ? ADMIN_FIN_TONE.expenseText
                            : ADMIN_FIN_TONE.zeroText
                        }`}
                      >
                        {formatBs(movTotals.devolucionesBs)}
                      </p>
                      {movTotals.devolucionesUsd > 0 && (
                        <p className="text-[11px] font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                          {formatUsd(movTotals.devolucionesUsd)}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">
                        Cierre Bs ({formatDateES(cutoffISO)})
                      </p>
                      <p
                        className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                          deudasBalances.saldoCierreBs > 0
                            ? ADMIN_FIN_TONE.pendingText
                            : ADMIN_FIN_TONE.zeroText
                        }`}
                      >
                        {formatBs(deudasBalances.saldoCierreBs)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">
                        Cierre USD ({formatDateES(cutoffISO)})
                      </p>
                      <p
                        className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                          deudasBalances.saldoCierreUsd > 0
                            ? ADMIN_FIN_TONE.pendingText
                            : ADMIN_FIN_TONE.zeroText
                        }`}
                      >
                        {formatUsd(deudasBalances.saldoCierreUsd)}
                      </p>
                    </div>
                  </div>

                  {movs.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500">
                      Sin movimientos de cuentas por pagar en {periodDescription}.
                    </p>
                  ) : (
                    <>
                      <div className="hidden md:block overflow-x-clip">
                        <table className="w-full text-xs border-separate border-spacing-0">
                          <thead>
                            <tr className={ADMIN_STICKY_THEAD_ROW_CLASS}>
                              <th className={`${ADMIN_STICKY_TH_CLASS} py-2 px-3 text-left`}>Fecha</th>
                              <th className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-left`}>Nombre</th>
                              <th className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-left`}>Detalle</th>
                              <th className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-left`}>Método</th>
                              <th className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-right`}>Préstamo</th>
                              <th className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-right`}>Devolución</th>
                              <th className={`${ADMIN_STICKY_TH_CLASS} py-2 px-3 text-right`}>TC</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {movs.map((r, idx) => (
                              <tr key={`${r.fecha}-${r.nombre}-${idx}`} className="hover:bg-slate-50/70">
                                <td className="py-2 px-3 tabular-nums whitespace-nowrap">
                                  {formatDateES(r.fecha)}
                                </td>
                                <td className="py-2 px-2.5 font-bold text-slate-900">
                                  {r.nombre}
                                </td>
                                <td className="py-2 px-2.5 text-slate-600">{r.detalle}</td>
                                <td className="py-2 px-2.5 text-slate-600">{r.metodo || '—'}</td>
                                <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-900">
                                  {formatRegistroAmount(r.prestamoOriginal, r.moneda)}
                                </td>
                                <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-700">
                                  {formatRegistroAmount(r.devolucionOriginal, r.moneda)}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap text-slate-500">
                                  {r.tc && r.tc !== 1 ? formatExchangeRate(r.tc) : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="md:hidden divide-y divide-slate-100">
                        {movs.map((r, idx) => {
                          const isLoan = r.prestamoOriginal > 0;
                          return (
                            <div
                              key={`${r.fecha}-${r.nombre}-${idx}`}
                              className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-900 truncate">
                                  {r.nombre}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {formatDateES(r.fecha)} · {r.detalle}
                                  {r.metodo ? ` · ${r.metodo}` : ''}
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <span
                                  className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                                    isLoan ? 'text-slate-900' : ADMIN_FIN_TONE.expenseText
                                  }`}
                                >
                                  {isLoan
                                    ? `+ ${formatRegistroAmount(r.prestamoOriginal, r.moneda)}`
                                    : formatRegistroAmount(r.devolucionOriginal, r.moneda)}
                                </span>
                                {r.tc && r.tc !== 1 && (
                                  <p className="text-[10px] text-slate-400 tabular-nums">
                                    TC {formatExchangeRate(r.tc)}
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}

                  {activeClosingRows.length > 0 && (
                    <div className="border-t border-slate-200">
                      <div className="px-3.5 py-2 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                          Saldos al cierre ({formatDateES(cutoffISO)})
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {activeClosingRows.length}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {activeClosingRows.map((item, idx) => (
                          <div
                            key={`${item.DeudaID || item.AcreedorID || item.Nombre}-${idx}`}
                            className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-medium text-slate-800 truncate">
                              {item.Nombre}
                            </span>
                            <span
                              className={`font-bold tabular-nums whitespace-nowrap ${
                                item.Saldo > 0 ? ADMIN_FIN_TONE.pendingText : ADMIN_FIN_TONE.zeroText
                              }`}
                            >
                              {formatCurrency(item.Saldo, item.Moneda)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* ========== 3. REPORTE DE SUELDOS ========== */}
            {reportKind === 'sueldos' && sueldosData && (() => {
              const pendiente = Math.max(
                0,
                (sueldosData.totalBs || 0) - (sueldosData.pagadoBs || 0)
              );
              return (
                <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden">
                  <div className="p-3.5 border-b border-slate-200 bg-slate-50/70 grid grid-cols-3 gap-2">
                    <div>
                      <p className="text-[11px] text-slate-500">Total planilla</p>
                      <p
                        className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                          (sueldosData.totalBs || 0) > 0
                            ? 'text-slate-900'
                            : ADMIN_FIN_TONE.zeroText
                        }`}
                      >
                        {formatBs(sueldosData.totalBs)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Pagado</p>
                      <p
                        className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                          (sueldosData.pagadoBs || 0) > 0
                            ? ADMIN_FIN_TONE.salesText
                            : ADMIN_FIN_TONE.zeroText
                        }`}
                      >
                        {formatBs(sueldosData.pagadoBs)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500">Pendiente</p>
                      <p
                        className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                          pendiente > 0 ? ADMIN_FIN_TONE.pendingText : ADMIN_FIN_TONE.zeroText
                        }`}
                      >
                        {formatBs(pendiente)}
                      </p>
                    </div>
                  </div>

                  {sueldosByWorker.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500">
                      Sin registros de sueldos en {periodDescription}.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {sueldosByWorker.map((w) => (
                        <div
                          key={w.nombre}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                              {w.nombre}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                              {formatQuantityES(w.lineas)} reg. · Pagado{' '}
                              <span
                                className={
                                  w.pagadoBs > 0 ? `${ADMIN_FIN_TONE.salesText} font-semibold` : ''
                                }
                              >
                                {formatBs(w.pagadoBs)}
                              </span>
                              {w.pendienteBs > 0 && (
                                <>
                                  {' '}
                                  ·{' '}
                                  <span className={`${ADMIN_FIN_TONE.pendingText} font-semibold`}>
                                    Pend. {formatBs(w.pendienteBs)}
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                          <span className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatBs(w.totalBs)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </>
        )}
      </div>
    );
  };

  mobileShareRef.current = {
    handlePrintOrPdf,
    handleExportExcel,
  };

  return (
    <div className="space-y-3">
      {syncError && (
        <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="truncate">{syncError}</span>
        </div>
      )}

      {/* ==================== NAVEGACIÓN UNIFICADA (ESCRITORIO Y MÓVIL) ==================== */}
      {activeSection === 'home' ? (
        <AdminSubmenuGrid
          columns={3}
          items={[
            {
              id: 'general',
              title: 'Reporte general',
              meta: periodDescription,
              icon: <FileBarChart2 />,
              iconColorClass: 'text-violet-600',
              onClick: () => {
                setActiveSection('general');
                scrollAdminToTop();
              },
            },
            {
              id: 'deudas',
              title: 'Cuentas por pagar',
              meta: 'Saldos históricos y movimientos',
              icon: <Landmark />,
              iconColorClass: 'text-blue-600',
              onClick: () => {
                setActiveSection('deudas');
                scrollAdminToTop();
              },
            },
            {
              id: 'sueldos',
              title: 'Sueldos',
              meta: 'Planillas y trabajadores',
              icon: <Users />,
              iconColorClass: 'text-emerald-600',
              onClick: () => {
                setActiveSection('sueldos');
                scrollAdminToTop();
              },
            },
          ]}
        />
      ) : (
        <div className="space-y-3">
          {/* Encabezado fijo unificado (escritorio y móvil vía portal) */}
          <AdminStickyScreenHeader
            title={
              activeSection === 'general'
                ? 'Reporte general'
                : activeSection === 'deudas'
                  ? 'Cuentas por pagar'
                  : 'Sueldos'
            }
            subtitle={periodDescription}
            onBack={() => {
              setActiveSection('home');
              scrollAdminToTop();
            }}
            rightActions={
              <AdminShareMenuButton
                disabled={!hasCurrentReportData || loading}
                onPrint={handlePrintOrPdf}
                onSavePdf={handlePrintOrPdf}
                onExportExcel={handleExportExcel}
              />
            }
          />

          {renderReportContent()}
        </div>
      )}

      {/* ==================== MODAL FILTROS MÓVIL ==================== */}
      {filterModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end justify-center">
          <div className="w-full bg-white rounded-t-2xl shadow-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Filtros del reporte</h3>
              <button
                type="button"
                onClick={() => setFilterModalOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderFilterFields()}
            <button
              type="button"
              onClick={() => setFilterModalOpen(false)}
              className={`w-full h-10 rounded-xl text-xs font-semibold ${ADMIN_BTN_PRIMARY}`}
            >
              Aplicar filtros
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
