import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  FileBarChart2,
  Loader2,
  AlertCircle,
  Landmark,
  Users,
  Calendar,
  ChevronDown,
  ChevronRight,
  Receipt,
  SlidersHorizontal,
  Wallet,
  Check,
  X,
} from 'lucide-react';
import {
  AdminMemoryData,
  AdminSyncModule,
  ReporteDeudasSaldoItem,
  ReporteGeneralResponseData,
  ReportePeriodoPayload,
} from '../../types';
import {
  buildGeneralReportKey,
  fetchCachedReporteGeneral,
  getCachedReporteGeneral,
  isCachedReportDirty,
  subscribeAdminReportsCache,
} from '../../sync/adminReportsCache';
import { getAdminModulesNeedingSync } from '../../sync/syncService';
import {
  calcularSaldosAlCierre,
  exportToExcel,
  formatBs,
  formatDateES,
  formatExchangeRate,
  formatPercentES,
  formatReceiptBs,
  formatReceiptCurrency,
  formatReceiptUsd,
  formatUsd,
  getLocalTodayISO,
  getMonthName,
  getPeriodCutoffISO,
  MONTH_NAMES_ES,
  translateAdminError,
} from '../../utils/adminFormat';
import {
  buildCuentasPorPagarReportData,
  CxpAccountStatusFilter,
  CxpReportPeriodMode,
} from '../../utils/cuentasPorPagarHelpers';
import {
  buildSalaryReceiptDoc,
  buildSueldosReportData,
  ReportPeriodMode,
  SueldosReportCriterio,
  SueldosReportMovementRow,
  SueldosWorkerStatusFilter,
} from '../../utils/sueldosHelpers';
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
type GeneralPeriodMode = 'anual' | 'mensual' | 'personalizado';
type SueldosViewMode = 'pagos' | 'trabajadores';
type CxpViewMode = 'movimientos' | 'acreedores';

interface HistoricalBalancesResult {
  hasOpening: boolean;
  saldoInicialBs: number;
  saldoInicialUsd: number;
  saldoCierreBs: number;
  saldoCierreUsd: number;
  saldosAlInicio: ReporteDeudasSaldoItem[];
  saldosAlCierre: ReporteDeudasSaldoItem[];
}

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

function resolveBackendHistoricalBalances(
  source:
    | {
        saldosAlInicio?: ReporteDeudasSaldoItem[];
        saldosAlCierre?: ReporteDeudasSaldoItem[];
        saldoInicialBs?: number;
        saldoInicialUsd?: number;
        saldoPendienteBs?: number;
        saldoPendienteUsd?: number;
        saldoCierreBs?: number;
        saldoCierreUsd?: number;
      }
    | null
    | undefined,
  adminData: AdminMemoryData,
  cutoffISO: string,
  acreedorId?: string
): HistoricalBalancesResult {
  const saldosAlInicio = normalizeSaldoItems(source?.saldosAlInicio);
  const saldosAlCierre = normalizeSaldoItems(source?.saldosAlCierre);

  const hasOpening =
    saldosAlInicio.length > 0 ||
    source?.saldoInicialBs !== undefined ||
    source?.saldoInicialUsd !== undefined;

  const initSum = sumSaldoItems(saldosAlInicio);
  const saldoInicialBs =
    source?.saldoInicialBs !== undefined ? Number(source.saldoInicialBs) || 0 : initSum.bs;
  const saldoInicialUsd =
    source?.saldoInicialUsd !== undefined ? Number(source.saldoInicialUsd) || 0 : initSum.usd;

  if (saldosAlCierre.length > 0) {
    const closeSum = sumSaldoItems(saldosAlCierre);
    return {
      hasOpening,
      saldoInicialBs,
      saldoInicialUsd,
      saldoCierreBs:
        source?.saldoCierreBs !== undefined
          ? Number(source.saldoCierreBs) || 0
          : source?.saldoPendienteBs !== undefined
          ? Number(source.saldoPendienteBs) || 0
          : closeSum.bs,
      saldoCierreUsd:
        source?.saldoCierreUsd !== undefined
          ? Number(source.saldoCierreUsd) || 0
          : source?.saldoPendienteUsd !== undefined
          ? Number(source.saldoPendienteUsd) || 0
          : closeSum.usd,
      saldosAlInicio,
      saldosAlCierre,
    };
  }

  if (source?.saldoCierreBs !== undefined || source?.saldoCierreUsd !== undefined) {
    return {
      hasOpening,
      saldoInicialBs,
      saldoInicialUsd,
      saldoCierreBs: Number(source.saldoCierreBs) || 0,
      saldoCierreUsd: Number(source.saldoCierreUsd) || 0,
      saldosAlInicio,
      saldosAlCierre,
    };
  }

  const localFallback = calcularSaldosAlCierre(
    adminData.deudas,
    adminData.pagos_deudas,
    cutoffISO,
    acreedorId
  );

  return {
    hasOpening,
    saldoInicialBs,
    saldoInicialUsd,
    saldoCierreBs:
      source?.saldoPendienteBs !== undefined
        ? Number(source.saldoPendienteBs) || 0
        : localFallback.saldoBs,
    saldoCierreUsd:
      source?.saldoPendienteUsd !== undefined
        ? Number(source.saldoPendienteUsd) || 0
        : localFallback.saldoUsd,
    saldosAlInicio,
    saldosAlCierre,
  };
}

function formatDualCurrencyLines(bs: number, usd: number, hasBs: boolean, hasUsd: boolean) {
  const showBs = hasBs || !hasUsd;
  const showUsd = hasUsd;
  return { showBs, showUsd, bs, usd };
}

export const ReportesAdminModule: React.FC<ReportesAdminModuleProps> = ({
  token,
  adminKey,
  adminData,
  syncing,
  onSyncModules,
  onAdminAuthInvalid,
  onPrintDocument,
  onMobileHeaderChange,
  resetSignal = 0,
}) => {
  const defaults = useMemo(() => getDefaultPeriod(), []);

  const [activeSection, setActiveSection] = useState<ReportSection>('home');

  // Estado de período separado por tipo de reporte:
  // - Sueldos y Cuentas por pagar inician en "Todas las fechas"
  // - Reporte general inicia en el mes actual
  const [generalPeriodMode, setGeneralPeriodMode] = useState<GeneralPeriodMode>('mensual');
  const [generalYear, setGeneralYear] = useState<number>(defaults.year);
  const [generalMonth, setGeneralMonth] = useState<number>(defaults.month);
  const [generalDesde, setGeneralDesde] = useState<string>(defaults.desde);
  const [generalHasta, setGeneralHasta] = useState<string>(defaults.hasta);

  // Estado del Reporte de Cuentas por pagar
  const [cxpViewMode, setCxpViewMode] = useState<CxpViewMode>('movimientos');
  const [cxpPeriodMode, setCxpPeriodMode] = useState<CxpReportPeriodMode>('todas');
  const [cxpYear, setCxpYear] = useState<number>(defaults.year);
  const [cxpMonth, setCxpMonth] = useState<number>(defaults.month);
  const [cxpDesde, setCxpDesde] = useState<string>(defaults.desde);
  const [cxpHasta, setCxpHasta] = useState<string>(defaults.hasta);
  const [cxpStatusFilter, setCxpStatusFilter] = useState<CxpAccountStatusFilter>('CON_SALDO');
  const [expandedCxpKeys, setExpandedCxpKeys] = useState<Record<string, boolean>>({});

  // Estado del Reporte de Sueldos
  const [sueldosViewMode, setSueldosViewMode] = useState<SueldosViewMode>('pagos');
  const [sueldosPeriodMode, setSueldosPeriodMode] = useState<ReportPeriodMode>('todas');
  const [sueldosYear, setSueldosYear] = useState<number>(defaults.year);
  const [sueldosMonth, setSueldosMonth] = useState<number>(defaults.month);
  const [sueldosDesde, setSueldosDesde] = useState<string>(defaults.desde);
  const [sueldosHasta, setSueldosHasta] = useState<string>(defaults.hasta);
  const [sueldosStatusFilter, setSueldosStatusFilter] =
    useState<SueldosWorkerStatusFilter>('ACTIVOS');
  const [sueldosCriterio, setSueldosCriterio] = useState<SueldosReportCriterio>('PAGADO');
  const [sueldosFiltersOpen, setSueldosFiltersOpen] = useState<boolean>(false);
  const [expandedWorkerIds, setExpandedWorkerIds] = useState<Record<string, boolean>>({});

  // Modal compacto exclusivo para rango de fechas (Desde / Hasta / Aplicar)
  const [dateModalOpen, setDateModalOpen] = useState<boolean>(false);
  const [draftDesde, setDraftDesde] = useState<string>(defaults.desde);
  const [draftHasta, setDraftHasta] = useState<string>(defaults.hasta);

  // Medición dinámica de la barra fija de filtros para pegar los encabezados de tabla debajo sin solapamiento
  const stickyBarRef = useRef<HTMLDivElement | null>(null);
  const [stickyBarHeight, setStickyBarHeight] = useState<number>(0);

  // Estado de carga remota únicamente para Reporte general (Sueldos y Cuentas por pagar se procesan en local desde caché)
  const [generalLoading, setGeneralLoading] = useState<boolean>(false);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [generalData, setGeneralData] = useState<ReporteGeneralResponseData | null>(null);
  const [moduleSyncingLocal, setModuleSyncingLocal] = useState<boolean>(false);
  const requestSeqRef = useRef(0);

  const reportKind: ReportKind = activeSection === 'home' ? 'general' : activeSection;

  // Volver al menú de Reportes cuando se vuelve a pulsar en el menú lateral
  useEffect(() => {
    if (resetSignal > 0) {
      setActiveSection('home');
      setDateModalOpen(false);
      setSueldosFiltersOpen(false);
    }
  }, [resetSignal]);

  // Botón Atrás del navegador/móvil para subpantallas y modales
  useRegisterBackScreen(
    activeSection !== 'home',
    BACK_PRIORITY.SUBMODULE,
    () => {
      setActiveSection('home');
      scrollAdminToTop();
    }
  );

  useRegisterBackModal(
    dateModalOpen,
    () => setDateModalOpen(false)
  );

  useRegisterBackModal(
    sueldosFiltersOpen,
    () => setSueldosFiltersOpen(false)
  );

  // Medir la barra sticky de filtros para que <thead> sticky quede exactamente pegado debajo
  useEffect(() => {
    const el = stickyBarRef.current;
    if (!el || activeSection === 'home') {
      setStickyBarHeight(0);
      return;
    }
    const updateHeight = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      setStickyBarHeight((prev) => (prev === h ? prev : h));
    };
    updateHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, [
    activeSection,
    cxpPeriodMode,
    sueldosPeriodMode,
    generalPeriodMode,
    cxpViewMode,
    sueldosViewMode,
    cxpStatusFilter,
    sueldosStatusFilter,
    sueldosCriterio,
  ]);

  // Sincronización selectiva y no bloqueante al entrar a Cuentas por pagar o Sueldos
  // Solo solicita al servidor los módulos aún no descargados o vencidos en caché
  useEffect(() => {
    if (activeSection === 'deudas') {
      const targetMods: AdminSyncModule[] = [
        'acreedores',
        'deudas',
        'planes_pago',
        'pagos_deudas',
      ];
      const needed = getAdminModulesNeedingSync(targetMods);
      if (needed.length > 0) {
        let active = true;
        setModuleSyncingLocal(true);
        void onSyncModules(needed).finally(() => {
          if (active) setModuleSyncingLocal(false);
        });
        return () => {
          active = false;
        };
      }
    } else if (activeSection === 'sueldos') {
      const targetMods: AdminSyncModule[] = [
        'trabajadores',
        'planillas',
        'planillas_detalle',
      ];
      const needed = getAdminModulesNeedingSync(targetMods);
      if (needed.length > 0) {
        let active = true;
        setModuleSyncingLocal(true);
        void onSyncModules(needed).finally(() => {
          if (active) setModuleSyncingLocal(false);
        });
        return () => {
          active = false;
        };
      }
    }
  }, [activeSection, onSyncModules]);

  const yearOptions = useMemo(() => {
    const set = new Set<number>([defaults.year - 1, defaults.year, defaults.year + 1]);
    adminData.ventas_mensuales.forEach((v) => set.add(v.Anio));
    adminData.planillas.forEach((p) => set.add(p.Anio));
    adminData.deudas.forEach((d) => {
      const y = Number(String(d.FechaInicial || '').slice(0, 4));
      if (y > 2000 && y < 2100) set.add(y);
    });
    adminData.pagos_deudas.forEach((p) => {
      const y = Number(String(p.FechaReal || '').slice(0, 4));
      if (y > 2000 && y < 2100) set.add(y);
    });
    adminData.planillas_detalle.forEach((l) => {
      const y = Number(String(l.FechaPago || l.FechaDesde || '').slice(0, 4));
      if (y > 2000 && y < 2100) set.add(y);
    });
    return Array.from(set)
      .sort((a, b) => b - a)
      .map((y) => ({ value: String(y), label: String(y) }));
  }, [
    adminData.ventas_mensuales,
    adminData.planillas,
    adminData.deudas,
    adminData.pagos_deudas,
    adminData.planillas_detalle,
    defaults.year,
  ]);

  // ============================================================================
  // DATOS CALCULADOS LOCALMENTE DESDE CACHÉ (SUELDOS Y CUENTAS POR PAGAR)
  // ============================================================================

  const cxpReport = useMemo(
    () =>
      buildCuentasPorPagarReportData({
        acreedores: adminData.acreedores,
        deudas: adminData.deudas,
        pagos: adminData.pagos_deudas,
        periodMode: cxpPeriodMode,
        anio: cxpYear,
        mes: cxpMonth,
        desde: cxpDesde,
        hasta: cxpHasta,
        accountStatusFilter: cxpStatusFilter,
      }),
    [
      adminData.acreedores,
      adminData.deudas,
      adminData.pagos_deudas,
      cxpPeriodMode,
      cxpYear,
      cxpMonth,
      cxpDesde,
      cxpHasta,
      cxpStatusFilter,
    ]
  );

  const sueldosReport = useMemo(
    () =>
      buildSueldosReportData({
        trabajadores: adminData.trabajadores,
        planillas: adminData.planillas,
        lineas: adminData.planillas_detalle,
        periodMode: sueldosPeriodMode,
        anio: sueldosYear,
        mes: sueldosMonth,
        desde: sueldosDesde,
        hasta: sueldosHasta,
        criterio: sueldosCriterio,
        workerStatusFilter: sueldosStatusFilter,
      }),
    [
      adminData.trabajadores,
      adminData.planillas,
      adminData.planillas_detalle,
      sueldosPeriodMode,
      sueldosYear,
      sueldosMonth,
      sueldosDesde,
      sueldosHasta,
      sueldosCriterio,
      sueldosStatusFilter,
    ]
  );

  const cxpStatusLabel =
    cxpStatusFilter === 'CON_SALDO'
      ? 'Con saldo'
      : cxpStatusFilter === 'SIN_SALDO'
      ? 'Sin saldo'
      : 'Todos';

  const sueldosStatusLabel =
    sueldosStatusFilter === 'ACTIVOS'
      ? 'Activos'
      : sueldosStatusFilter === 'INACTIVOS'
      ? 'Inactivos'
      : 'Todos';

  // ============================================================================
  // REPORTE GENERAL (CON CACHÉ SWR)
  // ============================================================================

  const buildGeneralPayload = useCallback((): ReportePeriodoPayload => {
    if (generalPeriodMode === 'anual') {
      return { Anio: generalYear };
    }
    if (generalPeriodMode === 'mensual') {
      return { Anio: generalYear, Mes: generalMonth };
    }
    return { Desde: generalDesde, Hasta: generalHasta };
  }, [generalPeriodMode, generalYear, generalMonth, generalDesde, generalHasta]);

  const generalPeriodDescription = useMemo(() => {
    if (generalPeriodMode === 'anual') return `Año ${generalYear}`;
    if (generalPeriodMode === 'mensual') return `${getMonthName(generalMonth)} ${generalYear}`;
    return `${formatDateES(generalDesde)} al ${formatDateES(generalHasta)}`;
  }, [generalPeriodMode, generalYear, generalMonth, generalDesde, generalHasta]);

  const generalCutoffISO = useMemo(
    () =>
      getPeriodCutoffISO({
        mode: generalPeriodMode,
        anio: generalYear,
        mes: generalMonth,
        hasta: generalHasta,
      }),
    [generalPeriodMode, generalYear, generalMonth, generalHasta]
  );

  useEffect(() => {
    return subscribeAdminReportsCache(() => {
      if (activeSection !== 'general') return;
      const cached = getCachedReporteGeneral(buildGeneralPayload());
      if (cached) setGeneralData(cached);
    });
  }, [activeSection, buildGeneralPayload]);

  const fetchGeneralReport = useCallback(async () => {
    const periodPayload = buildGeneralPayload();
    const cached = getCachedReporteGeneral(periodPayload);
    const dirty = isCachedReportDirty(buildGeneralReportKey(periodPayload));
    if (cached) {
      setGeneralData(cached);
      setGeneralError(null);
      if (!dirty) {
        setGeneralLoading(false);
        return;
      }
    }

    const reqSeq = ++requestSeqRef.current;
    setGeneralLoading(true);
    setGeneralError(null);
    try {
      const res = await fetchCachedReporteGeneral(token, adminKey, periodPayload);
      if (reqSeq !== requestSeqRef.current || res.stale) return;
      if (!res.success || !res.data) {
        if (res.authInvalid) {
          onAdminAuthInvalid(res.error);
          return;
        }
        setGeneralError(translateAdminError(res.error, 'No se pudo cargar el reporte general.'));
        return;
      }
      setGeneralData(res.data);
    } finally {
      if (reqSeq === requestSeqRef.current) {
        setGeneralLoading(false);
      }
    }
  }, [buildGeneralPayload, token, adminKey, onAdminAuthInvalid]);

  useEffect(() => {
    if (activeSection !== 'general') return;
    void fetchGeneralReport();
  }, [activeSection, fetchGeneralReport]);

  const generalBalances = useMemo(
    () => resolveBackendHistoricalBalances(generalData?.deudas, adminData, generalCutoffISO),
    [generalData?.deudas, adminData, generalCutoffISO]
  );

  // Descripción de período activa según la subpantalla
  const activePeriodDescription =
    reportKind === 'general'
      ? generalPeriodDescription
      : reportKind === 'deudas'
      ? cxpReport.periodLabel
      : sueldosReport.periodLabel;

  const isBackgroundUpdating =
    reportKind === 'general' ? generalLoading : syncing || moduleSyncingLocal;

  const hasCurrentReportData =
    reportKind === 'general' ? Boolean(generalData) : true;

  const openDateModal = () => {
    if (reportKind === 'general') {
      setDraftDesde(generalDesde);
      setDraftHasta(generalHasta);
    } else if (reportKind === 'deudas') {
      setDraftDesde(cxpDesde);
      setDraftHasta(cxpHasta);
    } else {
      setDraftDesde(sueldosDesde);
      setDraftHasta(sueldosHasta);
    }
    setDateModalOpen(true);
  };

  const applyDateModal = (e: React.FormEvent) => {
    e.preventDefault();
    const nextDesde = draftDesde;
    const nextHasta = draftHasta;
    if (reportKind === 'general') {
      setGeneralDesde(nextDesde);
      setGeneralHasta(nextHasta);
    } else if (reportKind === 'deudas') {
      setCxpDesde(nextDesde);
      setCxpHasta(nextHasta);
    } else {
      setSueldosDesde(nextDesde);
      setSueldosHasta(nextHasta);
    }
    setDateModalOpen(false);
  };

  const handleOpenSalaryReceipt = useCallback(
    (row: SueldosReportMovementRow) => {
      if (row.estado !== 'PAGADO') return;
      onPrintDocument(
        buildSalaryReceiptDoc({
          line: row.line,
          planilla: row.planilla,
        })
      );
    },
    [onPrintDocument]
  );

  // ============================================================================
  // IMPRIMIR / GUARDAR PDF Y EXPORTAR EXCEL (RESPETANDO VISTA Y FILTROS ACTIVOS)
  // ============================================================================

  const buildReportDocument = (): PrintableDocument | null => {
    if (reportKind === 'general' && generalData) {
      const t = generalData.totales;
      const margenGeneral =
        t.VentasBs > 0 ? Math.round((t.UtilidadesBs / t.VentasBs) * 10000) / 100 : null;
      const sueldosTotal = generalData.sueldos?.totalBs ?? 0;
      const sueldosPagado = generalData.sueldos?.pagadoBs ?? t.SueldosPagadosBs ?? 0;
      const sueldosPendiente = Math.max(0, sueldosTotal - sueldosPagado);
      const prestamosBs =
        generalData.deudas?.totales?.PrestamosBs ??
        (generalData.deudas?.registroGeneral || []).reduce(
          (acc, m) => acc + (Number(m.Prestamo) || 0),
          0
        );

      const tables: PrintTableSection[] = [
        {
          heading: '1. Ventas y utilidades',
          columns: [
            { label: 'Concepto' },
            { label: 'Importe / Indicador', align: 'right' },
          ],
          rows: [
            ['Ventas totales', formatBs(t.VentasBs)],
            ['Utilidades totales', formatBs(t.UtilidadesBs)],
            ['Margen de utilidad', formatPercentES(margenGeneral)],
            ['Compras totales', formatBs(t.ComprasBs)],
          ],
        },
        {
          heading: '2. Desembolsos',
          columns: [
            { label: 'Concepto' },
            { label: 'Importe (Bs)', align: 'right' },
          ],
          rows: [
            ['Sueldos pagados', formatBs(t.SueldosPagadosBs)],
            ['Pagos a clientes (capital + intereses)', formatBs(t.PagosAcreedoresBs)],
            ['Capital pagado', formatBs(t.CapitalBs)],
            ['Intereses pagados', formatBs(t.InteresesBs)],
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
                  ['Saldo inicial (Bs)', formatBs(generalBalances.saldoInicialBs)],
                  ['Saldo inicial (USD)', formatUsd(generalBalances.saldoInicialUsd)],
                ]
              : []),
            ['Préstamos recibidos', formatBs(prestamosBs)],
            ['Pagos efectuados', formatBs(t.PagosAcreedoresBs)],
            [
              `Saldo al cierre Bs (${formatDateES(generalCutoffISO)})`,
              formatBs(generalBalances.saldoCierreBs),
            ],
            [
              `Saldo al cierre USD (${formatDateES(generalCutoffISO)})`,
              formatUsd(generalBalances.saldoCierreUsd),
            ],
          ],
        },
        {
          heading: '4. Sueldos',
          columns: [
            { label: 'Concepto' },
            { label: 'Importe (Bs)', align: 'right' },
          ],
          rows: [
            ['Total planilla', formatBs(sueldosTotal)],
            ['Total pagado', formatBs(sueldosPagado)],
            ['Pendiente de pago', formatBs(sueldosPendiente)],
          ],
        },
      ];

      return {
        format: 'a4',
        title: 'REPORTE GENERAL ADMINISTRATIVO',
        subtitle: `Período: ${generalPeriodDescription}`,
        date: formatDateES(getLocalTodayISO()),
        tables,
      };
    }

    if (reportKind === 'general') return null;

    if (reportKind === 'deudas') {
      const t = cxpReport.totales;
      const summaryItems: { label: string; value: string; highlight?: boolean }[] = [];

      if (t.hasBs || !t.hasUsd) {
        if (cxpReport.hasPeriodFilter) {
          summaryItems.push({
            label: 'Saldo inicial (Bs)',
            value: formatReceiptBs(t.saldoInicialBs),
          });
        }
        summaryItems.push(
          { label: 'Préstamos del período (Bs)', value: formatReceiptBs(t.prestamosPeriodoBs) },
          { label: 'Pagos del período (Bs)', value: formatReceiptBs(t.pagosPeriodoBs) },
          {
            label:
              t.saldoCierreBs < -0.005
                ? 'Saldo al cierre Bs (a favor)'
                : 'Saldo al cierre (Bs)',
            value: formatReceiptBs(t.saldoCierreBs),
            highlight: true,
          }
        );
      }
      if (t.hasUsd) {
        if (cxpReport.hasPeriodFilter) {
          summaryItems.push({
            label: 'Saldo inicial (USD)',
            value: formatReceiptUsd(t.saldoInicialUsd),
          });
        }
        summaryItems.push(
          { label: 'Préstamos del período (USD)', value: formatReceiptUsd(t.prestamosPeriodoUsd) },
          { label: 'Pagos del período (USD)', value: formatReceiptUsd(t.pagosPeriodoUsd) },
          {
            label:
              t.saldoCierreUsd < -0.005
                ? 'Saldo al cierre USD (a favor)'
                : 'Saldo al cierre (USD)',
            value: formatReceiptUsd(t.saldoCierreUsd),
            highlight: true,
          }
        );
      }

      if (cxpViewMode === 'movimientos') {
        return {
          format: 'a4',
          orientation: 'landscape',
          title: 'REPORTE DE CUENTAS POR PAGAR — MOVIMIENTOS',
          subtitle: `${cxpReport.periodLabel} · ${cxpStatusLabel}`,
          date: formatDateES(getLocalTodayISO()),
          summaryItems,
          tables: [
            {
              heading: 'Todos los movimientos',
              tableStyle: 'accounting',
              columns: [
                { label: 'Fecha' },
                { label: 'Nombre' },
                { label: 'Detalle' },
                { label: 'Método' },
                { label: 'Préstamo', align: 'right' },
                { label: 'Devolución', align: 'right' },
                { label: 'TC', align: 'right' },
                { label: 'Saldo acumulado', align: 'right' },
              ],
              rows: cxpReport.movimientos.map((m) => [
                m.fechaDisplay,
                m.nombre,
                m.modalidad === 'PLAN' ? `${m.detalle} (Plan)` : m.detalle,
                m.metodo,
                m.prestamo > 0 ? formatReceiptCurrency(m.prestamo, m.moneda) : '—',
                m.devolucion > 0 ? formatReceiptCurrency(m.devolucion, m.moneda) : '—',
                m.tc && m.tc !== 1 ? formatExchangeRate(m.tc) : '—',
                m.saldoAcumulado < -0.005
                  ? `${formatReceiptCurrency(m.saldoAcumulado, m.moneda)} (A favor)`
                  : formatReceiptCurrency(m.saldoAcumulado, m.moneda),
              ]),
              emptyMessage: 'Sin movimientos en los filtros seleccionados.',
            },
          ],
        };
      }
      return {
        format: 'a4',
        title: 'REPORTE DE CUENTAS POR PAGAR — POR ACREEDOR',
        subtitle: `${cxpReport.periodLabel} · ${cxpStatusLabel}`,
        date: formatDateES(getLocalTodayISO()),
        summaryItems,
        tables: [
          {
            heading: 'Por acreedor',
            tableStyle: 'accounting',
            columns: [
              { label: 'Acreedor' },
              { label: 'Movs.', align: 'right' },
              { label: 'Saldo al cierre (Bs)', align: 'right' },
              { label: 'Saldo al cierre (USD)', align: 'right' },
            ],
            rows: cxpReport.resumenPorAcreedor.map((g) => [
              g.hasPendingPlan ? `${g.nombre} (incluye plan de pagos)` : g.nombre,
              String(g.cantidadMovimientos),
              g.hasBs
                ? g.esSaldoAFavorBs
                  ? `${formatReceiptBs(g.saldoCierreBs)} (A favor)`
                  : formatReceiptBs(g.saldoCierreBs)
                : '—',
              g.hasUsd
                ? g.esSaldoAFavorUsd
                  ? `${formatReceiptUsd(g.saldoCierreUsd)} (A favor)`
                  : formatReceiptUsd(g.saldoCierreUsd)
                : '—',
            ]),
            emptyMessage: 'Sin acreedores en los filtros seleccionados.',
          },
        ],
      };
    }

    // Reporte de Sueldos
    const criterioDesc =
      sueldosCriterio === 'PAGADO' ? 'Por fecha de pago' : 'Por período de sueldo';

    const sueldosSummaryItems = [
      { label: 'Total pagado', value: formatReceiptBs(sueldosReport.totalPagado), highlight: true },
      ...(sueldosReport.totalPendiente > 0
        ? [{ label: 'Importe pendiente', value: formatReceiptBs(sueldosReport.totalPendiente) }]
        : []),
      {
        label: sueldosViewMode === 'pagos' ? 'Pagos registrados' : 'Trabajadores',
        value: String(
          sueldosViewMode === 'pagos'
            ? sueldosReport.totalRegistrosPagados
            : sueldosReport.totalTrabajadores
        ),
      },
    ];

    if (sueldosViewMode === 'pagos') {
      return {
        format: 'a4',
        title: 'REPORTE DE SUELDOS — TODOS LOS PAGOS',
        subtitle: `${sueldosReport.periodLabel} · ${sueldosStatusLabel} · ${criterioDesc}`,
        date: formatDateES(getLocalTodayISO()),
        summaryItems: sueldosSummaryItems,
        tables: [
          {
            heading: 'Pagos de sueldos',
            tableStyle: 'accounting',
            columns: [
              { label: 'Fecha de pago' },
              { label: 'Trabajador' },
              { label: 'Concepto' },
              { label: 'Método de pago' },
              { label: 'Importe', align: 'right' },
            ],
            rows: sueldosReport.pagos.map((p) => [
              p.fechaPagoDisplay,
              p.nombre,
              p.concepto,
              p.metodoPago,
              formatReceiptBs(p.importe),
            ]),
            totalsRow: [
              'TOTAL PAGADO',
              `${sueldosReport.pagos.length} pago(s)`,
              '',
              '',
              formatReceiptBs(sueldosReport.totalPagado),
            ],
            emptyMessage: 'Sin pagos de sueldos en los filtros seleccionados.',
          },
        ],
      };
    }
    return {
      format: 'a4',
      title: 'REPORTE DE SUELDOS — POR TRABAJADOR',
      subtitle: `${sueldosReport.periodLabel} · ${sueldosStatusLabel} · ${criterioDesc}`,
      date: formatDateES(getLocalTodayISO()),
      summaryItems: sueldosSummaryItems,
      tables: [
        {
          heading: 'Por trabajador',
          tableStyle: 'accounting',
          columns: [
            { label: 'Trabajador' },
            { label: 'Registros', align: 'right' },
            { label: 'Total pagado', align: 'right' },
            { label: 'Pendiente', align: 'right' },
          ],
          rows: sueldosReport.resumenTrabajadores.map((w) => [
            w.nombre,
            String(w.cantidadRegistros),
            formatReceiptBs(w.totalPagado),
            w.totalPendiente > 0 ? formatReceiptBs(w.totalPendiente) : '—',
          ]),
          totalsRow: [
            'TOTALES',
            String(
              sueldosReport.resumenTrabajadores.reduce((acc, w) => acc + w.cantidadRegistros, 0)
            ),
            formatReceiptBs(sueldosReport.totalPagado),
            sueldosReport.totalPendiente > 0
              ? formatReceiptBs(sueldosReport.totalPendiente)
              : '—',
          ],
          emptyMessage: 'Sin registros de sueldos en los filtros seleccionados.',
        },
      ],
    };
  };

  const handlePrintOrPdf = () => {
    const doc = buildReportDocument();
    if (doc) onPrintDocument(doc);
  };

  const handleExportExcel = () => {
    if (reportKind === 'general' && generalData) {
      const t = generalData.totales;
      exportToExcel(`reporte_general_${generalYear}`, [
        {
          name: 'Reporte General',
          title: `TIENDA IBNIAS — Reporte General (${generalPeriodDescription})`,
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
      return;
    }

    if (reportKind === 'deudas') {
      const t = cxpReport.totales;
      const summarySheet = {
        name: 'Resumen',
        title: `TIENDA IBNIAS — Cuentas por Pagar (${cxpReport.periodLabel} · ${cxpStatusLabel})`,
        columns: [
          { header: 'Concepto' },
          { header: 'Moneda' },
          { header: 'Importe', align: 'right' as const, type: 'number' as const },
        ],
        rows: [
          ...(cxpReport.hasPeriodFilter && (t.hasBs || !t.hasUsd)
            ? [['Saldo inicial', 'Bs', t.saldoInicialBs]]
            : []),
          ...(t.hasBs || !t.hasUsd
            ? [
                ['Préstamos del período', 'Bs', t.prestamosPeriodoBs],
                ['Pagos del período', 'Bs', t.pagosPeriodoBs],
                ['Saldo al cierre', 'Bs', t.saldoCierreBs],
              ]
            : []),
          ...(cxpReport.hasPeriodFilter && t.hasUsd
            ? [['Saldo inicial', 'USD', t.saldoInicialUsd]]
            : []),
          ...(t.hasUsd
            ? [
                ['Préstamos del período', 'USD', t.prestamosPeriodoUsd],
                ['Pagos del período', 'USD', t.pagosPeriodoUsd],
                ['Saldo al cierre', 'USD', t.saldoCierreUsd],
              ]
            : []),
        ],
      };

      if (cxpViewMode === 'movimientos') {
        exportToExcel(`reporte_cuentas_por_pagar_movimientos`, [
          summarySheet,
          {
            name: 'Todos los movimientos',
            title: `TIENDA IBNIAS — Movimientos (${cxpReport.periodLabel} · ${cxpStatusLabel})`,
            columns: [
              { header: 'Fecha' },
              { header: 'Nombre' },
              { header: 'Detalle' },
              { header: 'Método' },
              { header: 'Moneda' },
              { header: 'Préstamo', align: 'right', type: 'number' },
              { header: 'Devolución', align: 'right', type: 'number' },
              { header: 'TC', align: 'right', type: 'number' },
              { header: 'Saldo acumulado', align: 'right', type: 'number' },
            ],
            rows: cxpReport.movimientos.map((m) => [
              m.fechaDisplay,
              m.nombre,
              m.modalidad === 'PLAN' ? `${m.detalle} (Plan)` : m.detalle,
              m.metodo,
              m.moneda,
              m.prestamo,
              m.devolucion,
              m.tc || 1,
              m.saldoAcumulado,
            ]),
          },
        ]);
      } else {
        exportToExcel(`reporte_cuentas_por_pagar_acreedores`, [
          summarySheet,
          {
            name: 'Por acreedor',
            title: `TIENDA IBNIAS — Por acreedor (${cxpReport.periodLabel} · ${cxpStatusLabel})`,
            columns: [
              { header: 'Acreedor' },
              { header: 'Movimientos', align: 'right', type: 'number' },
              { header: 'Saldo al cierre (Bs)', align: 'right', type: 'number' },
              { header: 'Saldo al cierre (USD)', align: 'right', type: 'number' },
              { header: 'Observación' },
            ],
            rows: cxpReport.resumenPorAcreedor.map((g) => [
              g.nombre,
              g.cantidadMovimientos,
              g.hasBs ? g.saldoCierreBs : 0,
              g.hasUsd ? g.saldoCierreUsd : 0,
              g.esSaldoAFavorBs || g.esSaldoAFavorUsd
                ? 'Incluye saldo a favor de Tienda Ibnias'
                : g.hasPendingPlan
                ? 'Incluye plan de pagos activo'
                : 'Al día / Pendiente',
            ]),
          },
        ]);
      }
      return;
    }

    // Reporte de Sueldos
    if (sueldosViewMode === 'pagos') {
      exportToExcel(`reporte_sueldos_pagos`, [
        {
          name: 'Todos los pagos',
          title: `TIENDA IBNIAS — Reporte de Sueldos (${sueldosReport.periodLabel} · ${sueldosStatusLabel})`,
          columns: [
            { header: 'Fecha de pago' },
            { header: 'Trabajador' },
            { header: 'Concepto' },
            { header: 'Método de pago' },
            { header: 'Importe (Bs)', align: 'right', type: 'number' },
          ],
          rows: sueldosReport.pagos.map((p) => [
            p.fechaPagoDisplay,
            p.nombre,
            p.concepto,
            p.metodoPago,
            p.importe,
          ]),
        },
      ]);
    } else {
      exportToExcel(`reporte_sueldos_trabajadores`, [
        {
          name: 'Por trabajador',
          title: `TIENDA IBNIAS — Sueldos por Trabajador (${sueldosReport.periodLabel} · ${sueldosStatusLabel})`,
          columns: [
            { header: 'Trabajador' },
            { header: 'Cantidad de registros', align: 'right', type: 'number' },
            { header: 'Total pagado (Bs)', align: 'right', type: 'number' },
            { header: 'Importe pendiente (Bs)', align: 'right', type: 'number' },
          ],
          rows: sueldosReport.resumenTrabajadores.map((w) => [
            w.nombre,
            w.cantidadRegistros,
            w.totalPagado,
            w.totalPendiente,
          ]),
        },
      ]);
    }
  };

  const mobileShareRef = useRef({
    buildReportDocument: (): PrintableDocument | null => null,
    handlePrintOrPdf: () => {},
    handleExportExcel: () => {},
  });
  mobileShareRef.current = { buildReportDocument, handlePrintOrPdf, handleExportExcel };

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
        subtitle: activePeriodDescription,
        onBack: () => {
          setActiveSection('home');
          scrollAdminToTop();
        },
        rightActions: (
          <AdminShareMenuButton
            disabled={!hasCurrentReportData || (reportKind === 'general' && generalLoading)}
            getDocument={() => mobileShareRef.current.buildReportDocument()}
            onPrint={() => mobileShareRef.current.handlePrintOrPdf()}
            onExportExcel={() => mobileShareRef.current.handleExportExcel()}
          />
        ),
      });
    }
    return () => {
      onMobileHeaderChange(null);
    };
  }, [
    onMobileHeaderChange,
    activeSection,
    activePeriodDescription,
    hasCurrentReportData,
    reportKind,
    generalLoading,
  ]);

  // ============================================================================
  // BARRA UNIFICADA Y FIJA DE VISTA + FILTROS (SIN OCULTAR FILTROS EN MODAL)
  // ============================================================================

  const renderStickyFilterBar = () => {
    const isGeneral = reportKind === 'general';
    const isDeudas = reportKind === 'deudas';
    const isSueldos = reportKind === 'sueldos';

    const activePeriodMode: ReportPeriodMode = isGeneral
      ? generalPeriodMode
      : isDeudas
      ? cxpPeriodMode
      : sueldosPeriodMode;

    const activeYear = isGeneral ? generalYear : isDeudas ? cxpYear : sueldosYear;
    const activeMonth = isGeneral ? generalMonth : isDeudas ? cxpMonth : sueldosMonth;

    const handlePeriodModeChange = (val: string) => {
      if (isGeneral) {
        setGeneralPeriodMode(val as GeneralPeriodMode);
      } else if (isDeudas) {
        setCxpPeriodMode(val as CxpReportPeriodMode);
      } else {
        setSueldosPeriodMode(val as ReportPeriodMode);
      }
    };

    const handleYearChange = (val: string) => {
      const y = Number(val);
      if (isGeneral) setGeneralYear(y);
      else if (isDeudas) setCxpYear(y);
      else setSueldosYear(y);
    };

    const handleMonthChange = (val: string) => {
      const m = Number(val);
      if (isGeneral) setGeneralMonth(m);
      else if (isDeudas) setCxpMonth(m);
      else setSueldosMonth(m);
    };

    const periodOptions = isGeneral
      ? [
          { value: 'mensual', label: 'Mensual' },
          { value: 'anual', label: 'Anual' },
          { value: 'personalizado', label: 'Por fechas' },
        ]
      : [
          { value: 'todas', label: 'Todas las fechas' },
          { value: 'mensual', label: 'Mensual' },
          { value: 'anual', label: 'Anual' },
          { value: 'personalizado', label: 'Por fechas' },
        ];

    return (
      <div
        ref={stickyBarRef}
        data-report-sticky-filters="true"
        className="sticky top-0 z-20 bg-[#f3f5f8] -mt-[14px] pt-[14px] pb-2"
      >
        <div className="bg-white rounded-2xl border border-slate-200/90 p-2.5 sm:p-3 space-y-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          {/* Switch segmentado de vistas (Sueldos y Cuentas por pagar) */}
          {(isSueldos || isDeudas) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label={isSueldos ? 'Vista de reporte de sueldos' : 'Vista de reporte de cuentas por pagar'}
                className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200/80 w-full sm:w-auto"
              >
                {isSueldos ? (
                  <>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={sueldosViewMode === 'pagos'}
                      onClick={() => setSueldosViewMode('pagos')}
                      className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        sueldosViewMode === 'pagos'
                          ? 'bg-white text-[#D20201] shadow-2xs border border-[#FBC5C5]/70'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Todos los pagos
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={sueldosViewMode === 'trabajadores'}
                      onClick={() => setSueldosViewMode('trabajadores')}
                      className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        sueldosViewMode === 'trabajadores'
                          ? 'bg-white text-[#D20201] shadow-2xs border border-[#FBC5C5]/70'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Por trabajador
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={cxpViewMode === 'movimientos'}
                      onClick={() => setCxpViewMode('movimientos')}
                      className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        cxpViewMode === 'movimientos'
                          ? 'bg-white text-[#D20201] shadow-2xs border border-[#FBC5C5]/70'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Todos los movimientos
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={cxpViewMode === 'acreedores'}
                      onClick={() => setCxpViewMode('acreedores')}
                      className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        cxpViewMode === 'acreedores'
                          ? 'bg-white text-[#D20201] shadow-2xs border border-[#FBC5C5]/70'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Por acreedor
                    </button>
                  </>
                )}
              </div>

              {isBackgroundUpdating && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 text-[#D20201] animate-spin" />
                  <span>Actualizando</span>
                </span>
              )}
            </div>
          )}

          {/* Filtros principales siempre visibles */}
          <div className="flex flex-wrap items-center gap-2">
            <CustomSelect
              value={activePeriodMode}
              onChange={handlePeriodModeChange}
              size="sm"
              ariaLabel="Período"
              sheetTitle="Seleccionar período"
              className="w-[154px] sm:w-[162px]"
              buttonClassName="font-semibold"
              options={periodOptions}
            />

            {(activePeriodMode === 'mensual' || activePeriodMode === 'anual') && (
              <CustomSelect
                value={activeYear}
                onChange={handleYearChange}
                size="sm"
                ariaLabel="Año"
                sheetTitle="Seleccionar año"
                className="w-[92px]"
                buttonClassName="font-semibold tabular-nums"
                options={yearOptions}
              />
            )}

            {activePeriodMode === 'mensual' && (
              <CustomSelect
                value={activeMonth}
                onChange={handleMonthChange}
                size="sm"
                ariaLabel="Mes"
                sheetTitle="Seleccionar mes"
                className="w-[130px]"
                buttonClassName="font-semibold"
                options={MONTH_NAMES_ES.map((m, idx) => ({
                  value: String(idx + 1),
                  label: m,
                }))}
              />
            )}

            {activePeriodMode === 'personalizado' && (
              <button
                type="button"
                onClick={openDateModal}
                data-report-dates-btn="true"
                title={activePeriodDescription}
                className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 ${ADMIN_BTN_SECONDARY}`}
              >
                <Calendar className="h-3.5 w-3.5 text-[#D20201] shrink-0" />
                <span>Fechas</span>
              </button>
            )}

            {isSueldos && (
              <button
                type="button"
                onClick={() => setSueldosFiltersOpen(true)}
                data-sueldos-filters-btn="true"
                aria-label="Filtros adicionales de sueldos"
                className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition cursor-pointer ${
                  sueldosCriterio !== 'PAGADO'
                    ? 'bg-[#FFF2F2] text-[#D20201] border border-[#FBC5C5] hover:bg-[#FEE4E4]'
                    : ADMIN_BTN_SECONDARY
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span>Filtros</span>
                {sueldosCriterio !== 'PAGADO' && (
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[#D20201] shrink-0"
                    aria-hidden="true"
                  />
                )}
              </button>
            )}

            {isGeneral && generalLoading && (
              <Loader2 className="h-4 w-4 text-[#D20201] animate-spin shrink-0 ml-auto" />
            )}
          </div>

          {/* Barra independiente de estado del trabajador (Sueldos) */}
          {isSueldos && (
            <div
              data-sueldos-status-bar="true"
              className="pt-2 border-t border-slate-100 flex items-center gap-2 overflow-x-auto no-scrollbar"
            >
              <Users
                className="h-3.5 w-3.5 text-slate-400 shrink-0"
                aria-hidden="true"
              />
              <div
                role="group"
                aria-label="Estado de trabajadores"
                className="inline-flex items-center gap-1.5 shrink-0"
              >
                {(
                  [
                    { value: 'ACTIVOS', label: 'Activos' },
                    { value: 'INACTIVOS', label: 'Inactivos' },
                    { value: 'TODOS', label: 'Todos' },
                  ] as const
                ).map((opt) => {
                  const selected = sueldosStatusFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSueldosStatusFilter(opt.value)}
                      className={`h-7 px-3 rounded-full text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'bg-[#D20201] text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Barra independiente de estado de cuenta (Cuentas por pagar) */}
          {isDeudas && (
            <div
              data-cxp-status-bar="true"
              className="pt-2 border-t border-slate-100 flex items-center gap-2 overflow-x-auto no-scrollbar"
            >
              <Wallet
                className="h-3.5 w-3.5 text-slate-400 shrink-0"
                aria-hidden="true"
              />
              <div
                role="group"
                aria-label="Estado de cuentas"
                className="inline-flex items-center gap-1.5 shrink-0"
              >
                {(
                  [
                    { value: 'CON_SALDO', label: 'Con saldo' },
                    { value: 'SIN_SALDO', label: 'Sin saldo' },
                    { value: 'TODOS', label: 'Todos' },
                  ] as const
                ).map((opt) => {
                  const selected = cxpStatusFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setCxpStatusFilter(opt.value)}
                      className={`h-7 px-3 rounded-full text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'bg-[#D20201] text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  // ============================================================================
  // CUERPO DE CADA REPORTE
  // ============================================================================

  const stickyThStyle: React.CSSProperties =
    stickyBarHeight > 0 ? { top: `${stickyBarHeight}px` } : { top: 0 };

  const renderCxpKpiStrip = () => {
    const t = cxpReport.totales;
    const init = formatDualCurrencyLines(t.saldoInicialBs, t.saldoInicialUsd, t.hasBs, t.hasUsd);
    const loans = formatDualCurrencyLines(
      t.prestamosPeriodoBs,
      t.prestamosPeriodoUsd,
      t.hasBs,
      t.hasUsd
    );
    const pays = formatDualCurrencyLines(t.pagosPeriodoBs, t.pagosPeriodoUsd, t.hasBs, t.hasUsd);
    const close = formatDualCurrencyLines(t.saldoCierreBs, t.saldoCierreUsd, t.hasBs, t.hasUsd);

    const renderAmountColor = (val: number, kind: 'balance' | 'loan' | 'payment') => {
      if (Math.abs(val) < 0.005) return ADMIN_FIN_TONE.zeroText;
      if (kind === 'balance') {
        return val < 0 ? 'text-emerald-700' : ADMIN_FIN_TONE.pendingText;
      }
      if (kind === 'loan') return 'text-slate-900';
      return ADMIN_FIN_TONE.expenseText;
    };

    const cards = [
      {
        label: 'Saldo inicial',
        data: init,
        kind: 'balance' as const,
        highlightFavor: true,
      },
      {
        label: 'Préstamos del período',
        data: loans,
        kind: 'loan' as const,
        highlightFavor: false,
      },
      {
        label: 'Pagos del período',
        data: pays,
        kind: 'payment' as const,
        highlightFavor: false,
      },
      {
        label: 'Saldo al cierre',
        data: close,
        kind: 'balance' as const,
        highlightFavor: true,
      },
    ];

    return (
      <div
        data-cxp-kpi-strip="true"
        className="p-3 border-b border-slate-200 bg-slate-50/70 rounded-t-2xl grid grid-cols-2 lg:grid-cols-4 gap-3"
      >
        {cards.map((card) => (
          <div key={card.label} className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500">{card.label}</p>
            <div className="mt-0.5 space-y-0.5">
              {card.data.showBs && (
                <div>
                  <p
                    className={`text-sm font-bold tabular-nums whitespace-nowrap ${renderAmountColor(
                      card.data.bs,
                      card.kind
                    )}`}
                  >
                    {formatReceiptBs(card.data.bs)}
                  </p>
                  {card.highlightFavor && card.data.bs < -0.005 && (
                    <p className="text-[10px] font-semibold text-emerald-700">
                      Saldo a favor de Tienda Ibnias
                    </p>
                  )}
                </div>
              )}
              {card.data.showUsd && (
                <div>
                  <p
                    className={`text-sm font-bold tabular-nums whitespace-nowrap ${renderAmountColor(
                      card.data.usd,
                      card.kind
                    )}`}
                  >
                    {formatReceiptUsd(card.data.usd)}
                  </p>
                  {card.highlightFavor && card.data.usd < -0.005 && (
                    <p className="text-[10px] font-semibold text-emerald-700">
                      Saldo a favor de Tienda Ibnias
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderReportContent = () => (
    <div className="space-y-3">
      {renderStickyFilterBar()}

      {/* ========== 1. REPORTE GENERAL ========== */}
      {reportKind === 'general' && (
        <>
          {generalError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
              <span>{generalError}</span>
            </div>
          )}

          {generalLoading && !generalData ? (
            <div className={ADMIN_CARD_CLASS + ' p-8 flex items-center justify-center gap-2 text-xs text-slate-500'}>
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
              <span>Generando reporte...</span>
            </div>
          ) : generalData ? (
            (() => {
              const t = generalData.totales;
              const margen =
                t.VentasBs > 0 ? Math.round((t.UtilidadesBs / t.VentasBs) * 10000) / 100 : null;
              const sueldosTotal = generalData.sueldos?.totalBs ?? 0;
              const sueldosPagado = generalData.sueldos?.pagadoBs ?? t.SueldosPagadosBs ?? 0;
              const sueldosPendiente = Math.max(0, sueldosTotal - sueldosPagado);
              const prestamosBs =
                generalData.deudas?.totales?.PrestamosBs ??
                (generalData.deudas?.registroGeneral || []).reduce(
                  (acc, m) => acc + (Number(m.Prestamo) || 0),
                  0
                );

              return (
                <div className={ADMIN_CARD_CLASS + ' divide-y divide-slate-200'}>
                  {/* Sección 1: Ventas y utilidades */}
                  <div className="p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      1. Ventas y utilidades
                    </h3>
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
                        <span className="text-slate-700">Utilidades</span>
                        <span
                          className={`font-bold tabular-nums whitespace-nowrap ${
                            t.UtilidadesBs > 0 ? ADMIN_FIN_TONE.infoText : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatBs(t.UtilidadesBs)}
                        </span>
                      </div>
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-700">Margen de utilidad</span>
                        <span
                          className={`font-semibold tabular-nums whitespace-nowrap ${
                            margen !== null && margen > 0
                              ? ADMIN_FIN_TONE.infoText
                              : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatPercentES(margen)}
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
                  </div>

                  {/* Sección 2: Desembolsos */}
                  <div className="p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      2. Desembolsos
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
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-500 pl-3">Capital pagado</span>
                        <span className="font-medium text-slate-700 tabular-nums whitespace-nowrap">
                          {formatBs(t.CapitalBs)}
                        </span>
                      </div>
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-500 pl-3">Intereses pagados</span>
                        <span className="font-medium text-slate-700 tabular-nums whitespace-nowrap">
                          {formatBs(t.InteresesBs)}
                        </span>
                      </div>
                      <div className="pt-2 mt-1 flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">Total desembolsos</span>
                        <span className="font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatBs(t.TotalDesembolsosBs)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Sección 3: Cuentas por pagar */}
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
                            ({formatDateES(generalCutoffISO)})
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
                            ({formatDateES(generalCutoffISO)})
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
                            sueldosPagado > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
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
            })()
          ) : null}
        </>
      )}

      {/* ========== 2. REPORTE DE CUENTAS POR PAGAR ========== */}
      {reportKind === 'deudas' && (
        <div className={ADMIN_CARD_CLASS + ' overflow-x-clip'}>
          {renderCxpKpiStrip()}

          {cxpViewMode === 'movimientos' ? (
            cxpReport.movimientos.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Sin movimientos de cuentas por pagar en {cxpReport.periodLabel}.
              </p>
            ) : (
              <>
                <div className="hidden md:block overflow-x-clip">
                  <table
                    data-cxp-movements-table="true"
                    className="w-full text-xs border-separate border-spacing-0"
                  >
                    <thead>
                      <tr className={ADMIN_STICKY_THEAD_ROW_CLASS}>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-3 text-left`}
                        >
                          Fecha
                        </th>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-left`}
                        >
                          Nombre
                        </th>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-left`}
                        >
                          Detalle
                        </th>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-left`}
                        >
                          Método
                        </th>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-right`}
                        >
                          Préstamo
                        </th>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-right`}
                        >
                          Devolución
                        </th>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-right`}
                        >
                          TC
                        </th>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-3 text-right`}
                        >
                          Saldo acumulado
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {cxpReport.movimientos.map((m) => {
                        const isFavor = m.saldoAcumulado < -0.005;
                        return (
                          <tr key={m.id} className="hover:bg-slate-50/70">
                            <td className="py-2 px-3 tabular-nums whitespace-nowrap text-slate-700">
                              {m.fechaDisplay}
                            </td>
                            <td className="py-2 px-2.5 font-bold text-slate-900">
                              {m.nombre}
                            </td>
                            <td className="py-2 px-2.5 text-slate-600">
                              <span>{m.detalle}</span>
                              {m.modalidad === 'PLAN' && (
                                <span className="ml-1.5 text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 px-1.5 py-0.5 rounded">
                                  Plan
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2.5 text-slate-600">{m.metodo}</td>
                            <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-900">
                              {m.prestamo > 0
                                ? formatReceiptCurrency(m.prestamo, m.moneda)
                                : '—'}
                            </td>
                            <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-700">
                              {m.devolucion > 0
                                ? formatReceiptCurrency(m.devolucion, m.moneda)
                                : '—'}
                            </td>
                            <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-500">
                              {m.tc && m.tc !== 1 ? formatExchangeRate(m.tc) : '—'}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                              <span
                                className={`font-bold ${
                                  isFavor
                                    ? 'text-emerald-700'
                                    : Math.abs(m.saldoAcumulado) < 0.005
                                    ? ADMIN_FIN_TONE.zeroText
                                    : 'text-slate-900'
                                }`}
                              >
                                {formatReceiptCurrency(m.saldoAcumulado, m.moneda)}
                              </span>
                              {isFavor && (
                                <span className="block text-[10px] font-semibold text-emerald-700">
                                  A favor
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Vista móvil de movimientos */}
                <div className="md:hidden divide-y divide-slate-100">
                  {cxpReport.movimientos.map((m) => {
                    const isLoan = m.prestamo > 0;
                    const isFavor = m.saldoAcumulado < -0.005;
                    return (
                      <div
                        key={m.id}
                        className="px-3.5 py-2.5 flex items-start justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {m.nombre}
                            {m.modalidad === 'PLAN' && (
                              <span className="ml-1.5 text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 px-1.5 py-0.5 rounded align-middle">
                                Plan
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {m.fechaDisplay} · {m.detalle}
                            {m.metodo && m.metodo !== '—' ? ` · ${m.metodo}` : ''}
                          </p>
                          {m.tc && m.tc !== 1 && (
                            <p className="text-[10px] text-slate-400 tabular-nums mt-0.5">
                              TC {formatExchangeRate(m.tc)}
                            </p>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <span
                            className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                              isLoan ? 'text-slate-900' : ADMIN_FIN_TONE.expenseText
                            }`}
                          >
                            {isLoan
                              ? `+ ${formatReceiptCurrency(m.prestamo, m.moneda)}`
                              : `- ${formatReceiptCurrency(m.devolucion, m.moneda)}`}
                          </span>
                          <p
                            className={`text-[11px] font-semibold tabular-nums whitespace-nowrap mt-0.5 ${
                              isFavor ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            Saldo: {formatReceiptCurrency(m.saldoAcumulado, m.moneda)}
                            {isFavor ? ' (A favor)' : ''}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )
          ) : cxpReport.resumenPorAcreedor.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              Sin acreedores en los filtros seleccionados.
            </p>
          ) : (
            <div data-cxp-summary-list="true" className="divide-y divide-slate-200/80">
              {cxpReport.resumenPorAcreedor.map((group) => {
                const expanded = Boolean(expandedCxpKeys[group.creditorKey]);
                return (
                  <div key={group.creditorKey} data-cxp-creditor-row={group.acreedorId || group.nombre}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCxpKeys((prev) => ({
                          ...prev,
                          [group.creditorKey]: !prev[group.creditorKey],
                        }))
                      }
                      aria-expanded={expanded}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {expanded ? (
                          <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                              {group.nombre}
                            </span>
                            {group.hasPendingPlan && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                Plan de pagos
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {group.cantidadMovimientos}{' '}
                            {group.cantidadMovimientos === 1 ? 'movimiento' : 'movimientos'}
                            {group.cuentas.length > 1
                              ? ` · ${group.cuentas.length} cuentas`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0 space-y-0.5">
                        {group.hasBs && (
                          <div>
                            <p
                              className={`text-xs sm:text-sm font-bold tabular-nums whitespace-nowrap ${
                                group.esSaldoAFavorBs
                                  ? 'text-emerald-700'
                                  : Math.abs(group.saldoCierreBs) < 0.005
                                  ? ADMIN_FIN_TONE.zeroText
                                  : ADMIN_FIN_TONE.pendingText
                              }`}
                            >
                              {formatReceiptBs(group.saldoCierreBs)}
                            </p>
                            {group.esSaldoAFavorBs && (
                              <p className="text-[10px] font-semibold text-emerald-700 whitespace-nowrap">
                                Saldo a favor de Tienda Ibnias
                              </p>
                            )}
                          </div>
                        )}
                        {group.hasUsd && (
                          <div>
                            <p
                              className={`text-xs sm:text-sm font-bold tabular-nums whitespace-nowrap ${
                                group.esSaldoAFavorUsd
                                  ? 'text-emerald-700'
                                  : Math.abs(group.saldoCierreUsd) < 0.005
                                  ? ADMIN_FIN_TONE.zeroText
                                  : ADMIN_FIN_TONE.pendingText
                              }`}
                            >
                              {formatReceiptUsd(group.saldoCierreUsd)}
                            </p>
                            {group.esSaldoAFavorUsd && (
                              <p className="text-[10px] font-semibold text-emerald-700 whitespace-nowrap">
                                Saldo a favor de Tienda Ibnias
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </button>

                    {expanded && (
                      <div className="bg-slate-50/70 border-t border-slate-200/70 px-3.5 py-2.5 space-y-2.5">
                        {group.cuentas.map((cuenta) => (
                          <div
                            key={cuenta.key}
                            className="bg-white rounded-xl border border-slate-200/80 overflow-hidden"
                          >
                            {(group.cuentas.length > 1 || cuenta.modalidad === 'PLAN') && (
                              <div className="px-3 py-2 bg-slate-50/90 border-b border-slate-200/70 flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-[11px] font-bold text-slate-800 truncate">
                                    {cuenta.modalidad === 'PLAN'
                                      ? `Plan de pagos — ${cuenta.planDetalle || 'Plan'}`
                                      : `Cuenta corriente (${cuenta.moneda === 'USD' ? 'USD' : 'Bs'})`}
                                  </span>
                                  {cuenta.modalidad === 'PLAN' && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                      {cuenta.moneda === 'USD' ? 'USD' : 'Bs'}
                                    </span>
                                  )}
                                </div>
                                <span
                                  className={`text-[11px] font-bold tabular-nums whitespace-nowrap ${
                                    cuenta.esSaldoAFavor
                                      ? 'text-emerald-700'
                                      : Math.abs(cuenta.saldoCierre) < 0.005
                                      ? ADMIN_FIN_TONE.zeroText
                                      : ADMIN_FIN_TONE.pendingText
                                  }`}
                                >
                                  Saldo: {formatReceiptCurrency(cuenta.saldoCierre, cuenta.moneda)}
                                </span>
                              </div>
                            )}
                            {cuenta.movimientos.length === 0 ? (
                              <p className="text-xs text-slate-500 py-2.5 px-3 text-center">
                                Sin movimientos en este período (saldo arrastrado:{' '}
                                {formatReceiptCurrency(cuenta.saldoInicial, cuenta.moneda)}).
                              </p>
                            ) : (
                              <div className="overflow-x-auto">
                                <table className="w-full text-xs border-separate border-spacing-0">
                                  <thead>
                                    <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                      <th className="py-1.5 px-2.5 text-left font-bold">Fecha</th>
                                      <th className="py-1.5 px-2.5 text-left font-bold">Detalle</th>
                                      <th className="py-1.5 px-2.5 text-left font-bold">Método</th>
                                      <th className="py-1.5 px-2.5 text-right font-bold">Préstamo</th>
                                      <th className="py-1.5 px-2.5 text-right font-bold">
                                        Devolución
                                      </th>
                                      <th className="py-1.5 px-2.5 text-right font-bold">
                                        Saldo acumulado
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {cuenta.movimientos.map((m) => (
                                      <tr key={m.id} className="hover:bg-slate-50/70">
                                        <td className="py-1.5 px-2.5 tabular-nums whitespace-nowrap">
                                          {m.fechaDisplay}
                                        </td>
                                        <td className="py-1.5 px-2.5 text-slate-700">{m.detalle}</td>
                                        <td className="py-1.5 px-2.5 text-slate-600">{m.metodo}</td>
                                        <td className="py-1.5 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-900">
                                          {m.prestamo > 0
                                            ? formatReceiptCurrency(m.prestamo, m.moneda)
                                            : '—'}
                                        </td>
                                        <td className="py-1.5 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-700">
                                          {m.devolucion > 0
                                            ? formatReceiptCurrency(m.devolucion, m.moneda)
                                            : '—'}
                                        </td>
                                        <td
                                          className={`py-1.5 px-2.5 text-right tabular-nums whitespace-nowrap font-bold ${
                                            m.saldoAcumulado < -0.005
                                              ? 'text-emerald-700'
                                              : 'text-slate-900'
                                          }`}
                                        >
                                          {formatReceiptCurrency(m.saldoAcumulado, m.moneda)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========== 3. REPORTE DE SUELDOS ========== */}
      {reportKind === 'sueldos' && (
        <div className={ADMIN_CARD_CLASS + ' overflow-x-clip'}>
          <div
            data-sueldos-kpi-strip="true"
            className={`p-3 border-b border-slate-200 bg-slate-50/70 rounded-t-2xl grid gap-3 ${
              sueldosReport.totalPendiente > 0
                ? 'grid-cols-2 sm:grid-cols-3'
                : 'grid-cols-2'
            }`}
          >
            <div>
              <p className="text-[11px] font-medium text-slate-500">Total pagado</p>
              <p
                className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                  sueldosReport.totalPagado > 0
                    ? ADMIN_FIN_TONE.salesText
                    : ADMIN_FIN_TONE.zeroText
                }`}
              >
                {formatReceiptBs(sueldosReport.totalPagado)}
              </p>
            </div>
            {sueldosReport.totalPendiente > 0 && (
              <div>
                <p className="text-[11px] font-medium text-slate-500">Importe pendiente</p>
                <p
                  className={`text-sm font-bold tabular-nums whitespace-nowrap ${ADMIN_FIN_TONE.pendingText}`}
                >
                  {formatReceiptBs(sueldosReport.totalPendiente)}
                </p>
              </div>
            )}
            <div>
              <p className="text-[11px] font-medium text-slate-500">
                {sueldosViewMode === 'pagos' ? 'Pagos registrados' : 'Trabajadores'}
              </p>
              <p className="text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                {sueldosViewMode === 'pagos'
                  ? sueldosReport.totalRegistrosPagados
                  : sueldosReport.totalTrabajadores}
              </p>
            </div>
          </div>

          {sueldosViewMode === 'pagos' ? (
            sueldosReport.pagos.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Sin pagos de sueldos en {sueldosReport.periodLabel}.
              </p>
            ) : (
              <>
                <div className="hidden md:block overflow-x-clip">
                  <table
                    data-sueldos-pagos-table="true"
                    className="w-full text-xs border-separate border-spacing-0"
                  >
                    <thead>
                      <tr className={ADMIN_STICKY_THEAD_ROW_CLASS}>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-3 text-left`}
                        >
                          Fecha de pago
                        </th>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-left`}
                        >
                          Trabajador
                        </th>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-left`}
                        >
                          Concepto
                        </th>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-2.5 text-left`}
                        >
                          Método de pago
                        </th>
                        <th
                          style={stickyThStyle}
                          className={`${ADMIN_STICKY_TH_CLASS} py-2 px-3 text-right`}
                        >
                          Importe
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sueldosReport.pagos.map((row) => (
                        <tr
                          key={row.id}
                          onClick={() => handleOpenSalaryReceipt(row)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleOpenSalaryReceipt(row);
                            }
                          }}
                          tabIndex={0}
                          role="button"
                          title="Abrir recibo de pago"
                          className="hover:bg-slate-50/90 active:bg-slate-100/70 transition cursor-pointer focus-visible:outline-none focus-visible:bg-[#FFF2F2]"
                        >
                          <td className="py-2 px-3 tabular-nums whitespace-nowrap text-slate-700">
                            {row.fechaPagoDisplay}
                          </td>
                          <td className="py-2 px-2.5 font-bold text-slate-900">
                            {row.nombre}
                          </td>
                          <td className="py-2 px-2.5 text-slate-700">{row.concepto}</td>
                          <td className="py-2 px-2.5 text-slate-600">{row.metodoPago}</td>
                          <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap font-bold text-slate-900">
                            <span className="inline-flex items-center justify-end gap-1.5">
                              <span>{formatReceiptBs(row.importe)}</span>
                              <Receipt className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Vista móvil de todos los pagos */}
                <div className="md:hidden divide-y divide-slate-100">
                  {sueldosReport.pagos.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => handleOpenSalaryReceipt(row)}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-slate-50/80 active:bg-slate-100/70 transition cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{row.nombre}</p>
                        <p className="text-[11px] text-slate-700 truncate mt-0.5">{row.concepto}</p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {row.fechaPagoDisplay} · {row.metodoPago}
                        </p>
                      </div>
                      <div className="text-right shrink-0 flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatReceiptBs(row.importe)}
                        </span>
                        <Receipt className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )
          ) : sueldosReport.resumenTrabajadores.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              Sin registros de sueldos en {sueldosReport.periodLabel}.
            </p>
          ) : (
            <div data-sueldos-summary-list="true" className="divide-y divide-slate-200/80">
              {sueldosReport.resumenTrabajadores.map((w) => {
                const key = w.trabajadorId || w.nombre;
                const expanded = Boolean(expandedWorkerIds[key]);
                return (
                  <div key={key}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedWorkerIds((prev) => ({
                          ...prev,
                          [key]: !prev[key],
                        }))
                      }
                      aria-expanded={expanded}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {expanded ? (
                          <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                            {w.nombre}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {w.cantidadRegistros}{' '}
                            {w.cantidadRegistros === 1 ? 'registro' : 'registros'}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatReceiptBs(w.totalPagado)}
                        </p>
                        {w.totalPendiente > 0 && (
                          <p
                            className={`text-[11px] font-semibold tabular-nums whitespace-nowrap mt-0.5 ${ADMIN_FIN_TONE.pendingText}`}
                          >
                            Pendiente: {formatReceiptBs(w.totalPendiente)}
                          </p>
                        )}
                      </div>
                    </button>

                    {expanded && (
                      <div className="bg-slate-50/70 border-t border-slate-200/70 px-3.5 py-2.5">
                        <div className="overflow-x-auto bg-white rounded-xl border border-slate-200/80">
                          <table className="w-full text-xs border-separate border-spacing-0">
                            <thead>
                              <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                <th className="py-1.5 px-2.5 text-left font-bold">Fecha de pago</th>
                                <th className="py-1.5 px-2.5 text-left font-bold">Concepto</th>
                                <th className="py-1.5 px-2.5 text-left font-bold">Método</th>
                                <th className="py-1.5 px-2.5 text-right font-bold">Importe</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {w.movimientos.map((m) => {
                                const isPaid = m.estado === 'PAGADO';
                                return (
                                  <tr
                                    key={m.id}
                                    onClick={() => isPaid && handleOpenSalaryReceipt(m)}
                                    className={
                                      isPaid
                                        ? 'hover:bg-slate-50/90 cursor-pointer'
                                        : 'bg-amber-50/30'
                                    }
                                    title={isPaid ? 'Abrir recibo de pago' : 'Pago pendiente'}
                                  >
                                    <td className="py-1.5 px-2.5 tabular-nums whitespace-nowrap">
                                      {isPaid ? (
                                        m.fechaPagoDisplay
                                      ) : (
                                        <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                          Pendiente
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-slate-700">{m.concepto}</td>
                                    <td className="py-1.5 px-2.5 text-slate-600">{m.metodoPago}</td>
                                    <td className="py-1.5 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-900">
                                      <span className="inline-flex items-center justify-end gap-1.5">
                                        <span>{formatReceiptBs(m.importe)}</span>
                                        {isPaid && (
                                          <Receipt className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                        )}
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );

  // ============================================================================
  // MENÚ INTERNO DE REPORTES
  // ============================================================================

  if (activeSection === 'home') {
    return (
      <div className="space-y-3">
        <AdminSubmenuGrid
          items={[
            {
              id: 'general',
              title: 'Reporte general',
              meta: 'Resumen unificado de ventas, compras, sueldos y cuentas por pagar',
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
              meta: 'Movimientos cronológicos, saldos acumulados y resumen por acreedor',
              icon: <Landmark />,
              iconColorClass: 'text-[#D20201]',
              onClick: () => {
                setActiveSection('deudas');
                scrollAdminToTop();
              },
            },
            {
              id: 'sueldos',
              title: 'Sueldos',
              meta: 'Historial de pagos, conceptos reales, recibos y resumen por trabajador',
              icon: <Users />,
              iconColorClass: 'text-emerald-600',
              onClick: () => {
                setActiveSection('sueldos');
                scrollAdminToTop();
              },
            },
          ]}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <AdminStickyScreenHeader
        title={
          reportKind === 'general'
            ? 'Reporte general'
            : reportKind === 'deudas'
            ? 'Cuentas por pagar'
            : 'Sueldos'
        }
        subtitle={activePeriodDescription}
        onBack={() => {
          setActiveSection('home');
          scrollAdminToTop();
        }}
        rightActions={
          <AdminShareMenuButton
            disabled={!hasCurrentReportData || (reportKind === 'general' && generalLoading)}
            getDocument={buildReportDocument}
            onPrint={handlePrintOrPdf}
            onExportExcel={handleExportExcel}
          />
        }
      />

      {renderReportContent()}

      {/* Modal compacto de criterio de fechas para Sueldos */}
      {sueldosFiltersOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSueldosFiltersOpen(false);
          }}
        >
          <div
            data-sueldos-filters-modal="true"
            className="w-full max-w-xs bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#D20201]" />
                <h3 className="text-sm font-bold text-slate-900">Filtros de sueldos</h3>
              </div>
              <button
                type="button"
                onClick={() => setSueldosFiltersOpen(false)}
                aria-label="Cerrar"
                className="h-7 w-7 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Criterio de agrupación
              </p>
              <div className="space-y-1.5">
                {(
                  [
                    {
                      value: 'PAGADO',
                      label: 'Por fecha de pago',
                      desc: 'Filtra los pagos según la fecha real en que se efectuaron.',
                    },
                    {
                      value: 'TRABAJADO',
                      label: 'Por período de sueldo',
                      desc: 'Filtra según el mes o período al que corresponde la planilla.',
                    },
                  ] as const
                ).map((opt) => {
                  const selected = sueldosCriterio === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setSueldosCriterio(opt.value);
                        setSueldosFiltersOpen(false);
                      }}
                      className={`w-full px-3 py-2.5 rounded-xl border text-left transition cursor-pointer flex items-start justify-between gap-2.5 ${
                        selected
                          ? 'bg-[#FFF2F2] border-[#FBC5C5] text-[#D20201]'
                          : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold">{opt.label}</p>
                        <p
                          className={`text-[11px] mt-0.5 ${
                            selected ? 'text-[#9E0101]/80' : 'text-slate-500'
                          }`}
                        >
                          {opt.desc}
                        </p>
                      </div>
                      {selected && (
                        <Check
                          className="h-4 w-4 text-[#D20201] shrink-0 mt-0.5"
                          strokeWidth={2.5}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal compacto exclusivo para rango de fechas (Desde, Hasta, Aplicar) */}
      {dateModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDateModalOpen(false);
          }}
        >
          <div
            data-report-dates-modal="true"
            className="w-full max-w-xs bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#D20201]" />
                <h3 className="text-sm font-bold text-slate-900">Rango de fechas</h3>
              </div>
              <button
                type="button"
                onClick={() => setDateModalOpen(false)}
                aria-label="Cerrar"
                className="h-7 w-7 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={applyDateModal} className="p-4 space-y-3">
              <div>
                <label
                  htmlFor="report-date-desde"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Desde
                </label>
                <input
                  id="report-date-desde"
                  type="date"
                  value={draftDesde}
                  onChange={(e) => setDraftDesde(e.target.value)}
                  className={`${ADMIN_INPUT_CLASS} h-9 px-2.5 text-xs`}
                />
              </div>
              <div>
                <label
                  htmlFor="report-date-hasta"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Hasta
                </label>
                <input
                  id="report-date-hasta"
                  type="date"
                  value={draftHasta}
                  onChange={(e) => setDraftHasta(e.target.value)}
                  className={`${ADMIN_INPUT_CLASS} h-9 px-2.5 text-xs`}
                />
              </div>
              <div className="pt-1 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDateModalOpen(false)}
                  className={`h-9 px-3.5 rounded-xl text-xs font-semibold ${ADMIN_BTN_SECONDARY}`}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className={`h-9 px-4 rounded-xl text-xs font-semibold ${ADMIN_BTN_PRIMARY}`}
                >
                  Aplicar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
