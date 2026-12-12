import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  X,
  Loader2,
  AlertCircle,
  BarChart3,
  ArrowUpRight,
  ArrowDownRight,
  ChevronRight,
  History,
  GitCompareArrows,
  FilePlus2,
} from 'lucide-react';
import {
  AdminMemoryData,
  AdminSyncModule,
  ComparacionVentaMes,
  CompararVentasResponseData,
  ResumenVentasResponseData,
  VentaMensual,
  VentasTotales,
  WriteStatus,
} from '../../types';
import {
  adminVentasEliminar,
  adminVentasGuardar,
  isAdminAuthError,
  isAmbiguousWriteResponse,
} from '../../api';
import {
  buildVentasCompararKey,
  buildVentasResumenKey,
  fetchCachedVentasComparar,
  fetchCachedVentasResumen,
  getCachedVentasComparar,
  getCachedVentasResumen,
  isCachedReportDirty,
  subscribeAdminReportsCache,
} from '../../sync/adminReportsCache';
import { verifyAdminWriteOutcome } from '../../sync/syncService';
import { WriteStatusNotice } from '../WriteStatusNotice';
import {
  exportToExcel,
  formatBs,
  formatInputOnBlur,
  formatNumber,
  formatPercentES,
  getMonthName,
  MONTH_NAMES_ES,
  parseInputNumber,
  translateAdminError,
} from '../../utils/adminFormat';
import { ConfirmDialog } from './ConfirmDialog';
import { PrintableDocument } from './PrintDocumentModal';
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
  AdminPeriodSelectorRow,
  AdminSubmenuGrid,
} from './AdminUiPrimitives';
import {
  BACK_PRIORITY,
  useRegisterBackModal,
  useRegisterBackScreen,
} from '../../hooks/useBackNavigation';

interface VentasUtilidadesModuleProps {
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

type VentasSection = 'home' | 'registro' | 'historial' | 'resumen' | 'comparacion';
type ResumenMode = 'anio' | 'rango';
type ChartMetric = 'ventas' | 'utilidades' | 'compras';
type CompareScope = 'completo' | 'equivalente';

interface VentaFormState {
  ID?: string;
  Anio: number;
  Mes: number;
  VentasEfectivo: string;
  VentasBanco: string;
  VentasCuenta: string;
  Utilidades: string;
  Compras: string;
  Observacion: string;
}

const SHORT_MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function getCurrentYearMonth(): { year: number; month: number } {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

function buildYearOptions(ventas: VentaMensual[], baseYear: number): number[] {
  const set = new Set<number>([baseYear - 2, baseYear - 1, baseYear, baseYear + 1]);
  for (const v of ventas) {
    if (v.Anio > 2000 && v.Anio < 2100) set.add(v.Anio);
  }
  return Array.from(set).sort((a, b) => b - a);
}

function calcMarginPct(utilidades: number, totalVentas: number): number | null {
  if (!Number.isFinite(totalVentas) || totalVentas <= 0) return null;
  return (utilidades / totalVentas) * 100;
}

function getMetricValue(v: VentaMensual | null | undefined, metric: ChartMetric): number {
  if (!v) return 0;
  if (metric === 'utilidades') return Number(v.Utilidades) || 0;
  if (metric === 'compras') return Number(v.Compras) || 0;
  return Number(v.TotalVentas) || 0;
}

function getMetricLabel(metric: ChartMetric): string {
  if (metric === 'utilidades') return 'Utilidades';
  if (metric === 'compras') return 'Compras';
  return 'Ventas';
}

function formatAxisTick(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${Math.round(val / 1_000)}k`;
  return String(Math.round(val));
}

function sumVentasList(list: VentaMensual[]): VentasTotales {
  let VentasEfectivo = 0;
  let VentasBanco = 0;
  let VentasCuenta = 0;
  let TotalVentas = 0;
  let Utilidades = 0;
  let Compras = 0;
  for (const v of list) {
    VentasEfectivo += Number(v.VentasEfectivo) || 0;
    VentasBanco += Number(v.VentasBanco) || 0;
    VentasCuenta += Number(v.VentasCuenta) || 0;
    TotalVentas += Number(v.TotalVentas) || 0;
    Utilidades += Number(v.Utilidades) || 0;
    Compras += Number(v.Compras) || 0;
  }
  return {
    VentasEfectivo: Math.round(VentasEfectivo * 100) / 100,
    VentasBanco: Math.round(VentasBanco * 100) / 100,
    VentasCuenta: Math.round(VentasCuenta * 100) / 100,
    TotalVentas: Math.round(TotalVentas * 100) / 100,
    Utilidades: Math.round(Utilidades * 100) / 100,
    Compras: Math.round(Compras * 100) / 100,
    MargenUtilidades: TotalVentas > 0 ? Math.round((Utilidades / TotalVentas) * 10000) / 100 : 0,
  };
}

export const VentasUtilidadesModule: React.FC<VentasUtilidadesModuleProps> = ({
  token,
  adminKey,
  adminData,
  syncing,
  syncError,
  onSyncModules,
  onAdminAuthInvalid,
  onPrintDocument,
  onSuccessToast,
  onErrorToast,
  onMobileHeaderChange,
  resetSignal = 0,
}) => {
  const initialYM = useMemo(() => getCurrentYearMonth(), []);
  const [selectedYear, setSelectedYear] = useState<number>(initialYM.year);
  const [selectedMonth, setSelectedMonth] = useState<number>(initialYM.month);
  const [activeSection, setActiveSection] = useState<VentasSection>('home');

  useEffect(() => {
    if (resetSignal > 0) {
      setActiveSection('home');
      setDetailVenta(null);
      setModalOpen(false);
      setDeleteTarget(null);
    }
  }, [resetSignal]);

  // Historial
  const [historyYearFilter, setHistoryYearFilter] = useState<string>(String(initialYM.year));
  const [detailVenta, setDetailVenta] = useState<VentaMensual | null>(null);

  // Resumen por periodo
  const [resumenMode, setResumenMode] = useState<ResumenMode>('anio');
  const [resumenYear, setResumenYear] = useState<number>(initialYM.year);
  const [resumenDesde, setResumenDesde] = useState<string>(`${initialYM.year}-01`);
  const [resumenHasta, setResumenHasta] = useState<string>(
    `${initialYM.year}-${String(initialYM.month).padStart(2, '0')}`
  );
  const [resumenData, setResumenData] = useState<ResumenVentasResponseData | null>(() =>
    getCachedVentasResumen({ Anio: initialYM.year })
  );
  const [resumenLoading, setResumenLoading] = useState(false);
  const [resumenError, setResumenError] = useState<string | null>(null);
  const [resumenMetric, setResumenMetric] = useState<ChartMetric>('ventas');
  const [selectedResumenBar, setSelectedResumenBar] = useState<string | null>(null);
  const resumenAbortRef = useRef<AbortController | null>(null);

  // Comparación anual
  const [compareYear, setCompareYear] = useState<number>(initialYM.year);
  const [comparePrevYear, setComparePrevYear] = useState<number>(initialYM.year - 1);
  const [compareScope, setCompareScope] = useState<CompareScope>('equivalente');
  const [compareMetric, setCompareMetric] = useState<ChartMetric>('ventas');
  const [selectedCompareMonth, setSelectedCompareMonth] = useState<number | null>(null);
  const [compareData, setCompareData] = useState<CompararVentasResponseData | null>(() =>
    getCachedVentasComparar({ Anio: initialYM.year, AnioAnterior: initialYM.year - 1 })
  );
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const compareAbortRef = useRef<AbortController | null>(null);

  // Modal / Inline Registro Form
  const [modalOpen, setModalOpen] = useState(false);
  const [registroEditing, setRegistroEditing] = useState(false);
  const [formState, setFormState] = useState<VentaFormState>({
    Anio: initialYM.year,
    Mes: initialYM.month,
    VentasEfectivo: '',
    VentasBanco: '',
    VentasCuenta: '',
    Utilidades: '',
    Compras: '',
    Observacion: '',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ventaWriteStatus, setVentaWriteStatus] = useState<WriteStatus>('idle');
  const [ventaVerifying, setVentaVerifying] = useState(false);
  const [pendingVentaVerifyFn, setPendingVentaVerifyFn] = useState<(() => Promise<void>) | null>(
    null
  );

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<VentaMensual | null>(null);
  const [deleting, setDeleting] = useState(false);

  useRegisterBackModal(Boolean(deleteTarget), () => setDeleteTarget(null), !deleting);
  useRegisterBackModal(modalOpen, () => setModalOpen(false), !saving);
  useRegisterBackScreen(Boolean(detailVenta), BACK_PRIORITY.DETAIL, () => setDetailVenta(null));
  useRegisterBackScreen(activeSection !== 'home', BACK_PRIORITY.SUBMODULE, () => {
    setActiveSection('home');
    scrollAdminToTop();
  });

  const isInitialLoading = !adminData.lastSyncedAt && syncing;

  const mobileShareRef = useRef({
    buildResumenDocument: (): PrintableDocument => buildResumenDocument(),
    handlePrintResumen: () => {},
    handleExportResumenExcel: () => {},
    buildComparacionDocument: (): PrintableDocument => buildComparacionDocument(),
    handlePrintComparacion: () => {},
  });

  useEffect(() => {
    if (!onMobileHeaderChange) return;
    if (activeSection === 'registro') {
      onMobileHeaderChange({
        title: 'Registro mensual',
        subtitle: `${getMonthName(selectedMonth)} ${selectedYear}`,
        onBack: () => {
          setRegistroEditing(false);
          setActiveSection('home');
          scrollAdminToTop();
        },
      });
    } else if (activeSection === 'historial') {
      onMobileHeaderChange({
        title: 'Historial mensual',
        onBack: () => {
          setActiveSection('home');
          scrollAdminToTop();
        },
      });
    } else if (activeSection === 'resumen') {
      onMobileHeaderChange({
        title: 'Resumen por periodo',
        onBack: () => {
          setActiveSection('home');
          scrollAdminToTop();
        },
        rightActions: (
          <AdminShareMenuButton
            getDocument={() => mobileShareRef.current.buildResumenDocument()}
            onPrint={() => mobileShareRef.current.handlePrintResumen()}
            onExportExcel={() => mobileShareRef.current.handleExportResumenExcel()}
          />
        ),
      });
    } else if (activeSection === 'comparacion') {
      onMobileHeaderChange({
        title: 'Comparación anual',
        subtitle: `${compareYear} vs ${comparePrevYear}`,
        onBack: () => {
          setActiveSection('home');
          scrollAdminToTop();
        },
        rightActions: (
          <AdminShareMenuButton
            getDocument={() => mobileShareRef.current.buildComparacionDocument()}
            onPrint={() => mobileShareRef.current.handlePrintComparacion()}
          />
        ),
      });
    } else {
      onMobileHeaderChange(null);
    }
    return () => {
      onMobileHeaderChange(null);
    };
  }, [onMobileHeaderChange, activeSection, selectedMonth, selectedYear, compareYear, comparePrevYear]);

  const yearOptions = useMemo(
    () => buildYearOptions(adminData.ventas_mensuales, initialYM.year),
    [adminData.ventas_mensuales, initialYM.year]
  );

  const selectedMonthRecord = useMemo(
    () =>
      adminData.ventas_mensuales.find(
        (v) => v.Anio === selectedYear && v.Mes === selectedMonth
      ) || null,
    [adminData.ventas_mensuales, selectedYear, selectedMonth]
  );

  const homeCalendarRecord = useMemo(
    () =>
      adminData.ventas_mensuales.find(
        (v) => v.Anio === initialYM.year && v.Mes === initialYM.month
      ) || null,
    [adminData.ventas_mensuales, initialYM.year, initialYM.month]
  );

  const filteredHistory = useMemo(() => {
    const list =
      historyYearFilter === 'TODOS'
        ? adminData.ventas_mensuales
        : adminData.ventas_mensuales.filter((v) => v.Anio === Number(historyYearFilter));
    return [...list].sort((a, b) => (b.Anio !== a.Anio ? b.Anio - a.Anio : b.Mes - a.Mes));
  }, [adminData.ventas_mensuales, historyYearFilter]);

  const historyTotals = useMemo(() => sumVentasList(filteredHistory), [filteredHistory]);

  const duplicateConflict = useMemo(
    () =>
      adminData.ventas_mensuales.find(
        (v) => v.Anio === formState.Anio && v.Mes === formState.Mes && v.ID !== formState.ID
      ) || null,
    [adminData.ventas_mensuales, formState.Anio, formState.Mes, formState.ID]
  );

  // Cálculo instantáneo compatible con valores pegados desde Excel (ej: 290,505.61)
  const computedTotalVentas = useMemo(() => {
    const ef = parseInputNumber(formState.VentasEfectivo);
    const bc = parseInputNumber(formState.VentasBanco);
    const ct = parseInputNumber(formState.VentasCuenta);
    const sum =
      (Number.isFinite(ef) ? ef : 0) +
      (Number.isFinite(bc) ? bc : 0) +
      (Number.isFinite(ct) ? ct : 0);
    return Math.round(sum * 100) / 100;
  }, [formState.VentasEfectivo, formState.VentasBanco, formState.VentasCuenta]);

  const computedFormMargin = useMemo(() => {
    const util = parseInputNumber(formState.Utilidades);
    if (!Number.isFinite(util)) return null;
    return calcMarginPct(util, computedTotalVentas);
  }, [formState.Utilidades, computedTotalVentas]);

  // ============================================================================
  // RESUMEN POR PERIODO (respaldo inmediato en memoria + consulta backend)
  // ============================================================================

  const memoryResumenRecords = useMemo(() => {
    if (resumenMode === 'anio') {
      return adminData.ventas_mensuales
        .filter((v) => v.Anio === resumenYear)
        .sort((a, b) => a.Mes - b.Mes);
    }
    if (!resumenDesde || !resumenHasta || resumenDesde > resumenHasta) return [];
    return adminData.ventas_mensuales
      .filter((v) => {
        const key = `${v.Anio}-${String(v.Mes).padStart(2, '0')}`;
        return key >= resumenDesde && key <= resumenHasta;
      })
      .sort((a, b) => (a.Anio !== b.Anio ? a.Anio - b.Anio : a.Mes - b.Mes));
  }, [adminData.ventas_mensuales, resumenMode, resumenYear, resumenDesde, resumenHasta]);

  const fetchResumen = useCallback(async () => {
    if (resumenMode === 'rango' && (!resumenDesde || !resumenHasta || resumenDesde > resumenHasta)) {
      setResumenError('El mes inicial no puede ser posterior al mes final.');
      return;
    }
    const payload =
      resumenMode === 'anio'
        ? { Anio: resumenYear }
        : { Desde: resumenDesde, Hasta: resumenHasta };

    const cached = getCachedVentasResumen(payload);
    const dirty = isCachedReportDirty(buildVentasResumenKey(payload));
    if (cached) {
      setResumenData(cached);
      setResumenError(null);
      if (!dirty) {
        setResumenLoading(false);
        return;
      }
    }

    resumenAbortRef.current?.abort();
    const controller = new AbortController();
    resumenAbortRef.current = controller;

    setResumenLoading(true);
    setResumenError(null);
    try {
      const res = await fetchCachedVentasResumen(token, adminKey, payload);
      if (controller.signal.aborted || res.stale) return;
      if (!res.success || !res.data) {
        if (res.authInvalid) {
          onAdminAuthInvalid(res.error);
          return;
        }
        setResumenError(translateAdminError(res.error, 'No se pudo consultar el resumen.'));
        return;
      }
      setResumenData(res.data);
    } finally {
      if (resumenAbortRef.current === controller) {
        setResumenLoading(false);
      }
    }
  }, [token, adminKey, resumenMode, resumenYear, resumenDesde, resumenHasta, onAdminAuthInvalid]);

  useEffect(() => {
    const payload =
      resumenMode === 'anio'
        ? { Anio: resumenYear }
        : { Desde: resumenDesde, Hasta: resumenHasta };
    const syncCached = () => {
      const cached = getCachedVentasResumen(payload);
      if (cached) setResumenData(cached);
    };
    syncCached();
    return subscribeAdminReportsCache(syncCached);
  }, [resumenMode, resumenYear, resumenDesde, resumenHasta]);

  useEffect(() => {
    if (activeSection === 'resumen') {
      void fetchResumen();
    }
    return () => {
      resumenAbortRef.current?.abort();
    };
  }, [activeSection, fetchResumen]);

  const effectiveResumenRecords = useMemo(() => {
    if (resumenData && Array.isArray(resumenData.registros)) {
      return [...resumenData.registros].sort((a, b) =>
        a.Anio !== b.Anio ? a.Anio - b.Anio : a.Mes - b.Mes
      );
    }
    return memoryResumenRecords;
  }, [resumenData, memoryResumenRecords]);

  const effectiveResumenTotals = useMemo(
    () => sumVentasList(effectiveResumenRecords),
    [effectiveResumenRecords]
  );

  // Serie mensual para gráfico de Resumen (12 meses si es modo año, o meses del rango)
  const resumenChartSeries = useMemo(() => {
    if (resumenMode === 'anio') {
      const byMes = new Map<number, VentaMensual>();
      for (const r of effectiveResumenRecords) {
        if (r.Anio === resumenYear) byMes.set(r.Mes, r);
      }
      return Array.from({ length: 12 }, (_, idx) => {
        const mes = idx + 1;
        const rec = byMes.get(mes) || null;
        return {
          key: `${resumenYear}-${mes}`,
          label: SHORT_MONTHS[idx],
          fullLabel: `${MONTH_NAMES_ES[idx]} ${resumenYear}`,
          record: rec,
          value: getMetricValue(rec, resumenMetric),
          hasRecord: Boolean(rec),
        };
      });
    }
    return effectiveResumenRecords.map((rec) => ({
      key: `${rec.Anio}-${rec.Mes}`,
      label: `${SHORT_MONTHS[rec.Mes - 1]} ${String(rec.Anio).slice(-2)}`,
      fullLabel: `${getMonthName(rec.Mes)} ${rec.Anio}`,
      record: rec,
      value: getMetricValue(rec, resumenMetric),
      hasRecord: true,
    }));
  }, [resumenMode, resumenYear, effectiveResumenRecords, resumenMetric]);

  // ============================================================================
  // COMPARACIÓN ANUAL (corrige tarjetas en Bs 0.00 + modo periodo equivalente)
  // ============================================================================

  const fetchComparacion = useCallback(async () => {
    const payload = { Anio: compareYear, AnioAnterior: comparePrevYear };
    const cached = getCachedVentasComparar(payload);
    const dirty = isCachedReportDirty(buildVentasCompararKey(payload));
    if (cached) {
      setCompareData(cached);
      setCompareError(null);
      if (!dirty) {
        setCompareLoading(false);
        return;
      }
    }

    compareAbortRef.current?.abort();
    const controller = new AbortController();
    compareAbortRef.current = controller;

    setCompareLoading(true);
    setCompareError(null);
    try {
      const res = await fetchCachedVentasComparar(token, adminKey, payload);
      if (controller.signal.aborted || res.stale) return;
      if (!res.success || !res.data) {
        if (res.authInvalid) {
          onAdminAuthInvalid(res.error);
          return;
        }
        setCompareError(translateAdminError(res.error, 'No se pudo cargar la comparación anual.'));
        return;
      }
      setCompareData(res.data);
    } finally {
      if (compareAbortRef.current === controller) {
        setCompareLoading(false);
      }
    }
  }, [token, adminKey, compareYear, comparePrevYear, onAdminAuthInvalid]);

  useEffect(() => {
    const payload = { Anio: compareYear, AnioAnterior: comparePrevYear };
    const syncCached = () => {
      const cached = getCachedVentasComparar(payload);
      if (cached) setCompareData(cached);
    };
    syncCached();
    return subscribeAdminReportsCache(syncCached);
  }, [compareYear, comparePrevYear]);

  useEffect(() => {
    if (activeSection === 'comparacion') {
      void fetchComparacion();
    }
    return () => {
      compareAbortRef.current?.abort();
    };
  }, [activeSection, fetchComparacion]);

  // Construye 12 meses consistentes combinando respuesta backend o memoria sincronizada
  const normalizedCompareMonths = useMemo<ComparacionVentaMes[]>(() => {
    if (
      compareData &&
      Array.isArray(compareData.Meses) &&
      compareData.Anio === compareYear &&
      compareData.AnioAnterior === comparePrevYear
    ) {
      return compareData.Meses;
    }
    const currByMes = new Map<number, VentaMensual>();
    const prevByMes = new Map<number, VentaMensual>();
    for (const v of adminData.ventas_mensuales) {
      if (v.Anio === compareYear) currByMes.set(v.Mes, v);
      if (v.Anio === comparePrevYear) prevByMes.set(v.Mes, v);
    }
    return Array.from({ length: 12 }, (_, idx) => {
      const mes = idx + 1;
      const actual = currByMes.get(mes) || null;
      const anterior = prevByMes.get(mes) || null;
      const aVal = actual?.TotalVentas ?? 0;
      const pVal = anterior?.TotalVentas ?? 0;
      return {
        Mes: mes,
        Actual: actual,
        Anterior: anterior,
        DiferenciaVentas: aVal - pVal,
        VariacionVentas:
          actual && anterior && pVal > 0 ? ((aVal - pVal) / pVal) * 100 : null,
      };
    });
  }, [compareData, compareYear, comparePrevYear, adminData.ventas_mensuales]);

  // Meses incluidos según modo (Año completo vs Periodo equivalente exacto)
  const activeCompareMonths = useMemo(() => {
    if (compareScope === 'completo') return normalizedCompareMonths;
    const monthsWithCurrent = normalizedCompareMonths.filter((m) => Boolean(m.Actual));
    if (monthsWithCurrent.length === 0) return normalizedCompareMonths;
    return monthsWithCurrent;
  }, [normalizedCompareMonths, compareScope]);

  const compareScopeLabel = useMemo(() => {
    if (compareScope === 'completo') return 'Año completo (Ene – Dic)';
    if (activeCompareMonths.length === 0) return 'Periodo equivalente';
    const first = SHORT_MONTHS[activeCompareMonths[0].Mes - 1];
    const last = SHORT_MONTHS[activeCompareMonths[activeCompareMonths.length - 1].Mes - 1];
    const rangeTxt = activeCompareMonths.length === 1 ? first : `${first} – ${last}`;
    return `Periodo equivalente (${rangeTxt} · ${activeCompareMonths.length} ${
      activeCompareMonths.length === 1 ? 'mes' : 'meses'
    })`;
  }, [compareScope, activeCompareMonths]);

  // Totales derivados DIRECTAMENTE de los meses activos -> 100% consistente con gráfico y tabla (nunca Bs 0.00 erróneo)
  const compareSummary = useMemo(() => {
    const actualList = activeCompareMonths
      .map((m) => m.Actual)
      .filter((v): v is VentaMensual => Boolean(v));
    const prevList = activeCompareMonths
      .map((m) => m.Anterior)
      .filter((v): v is VentaMensual => Boolean(v));

    const actualTot = sumVentasList(actualList);
    const prevTot = sumVentasList(prevList);
    const hasActual = actualList.length > 0;
    const hasPrev = prevList.length > 0;

    const varPct = (curr: number, prev: number): number | null => {
      if (!hasActual || !hasPrev || prev <= 0) return null;
      return ((curr - prev) / prev) * 100;
    };

    return {
      actual: actualTot,
      anterior: prevTot,
      hasActual,
      hasPrev,
      actualMonthsCount: actualList.length,
      prevMonthsCount: prevList.length,
      varVentas: varPct(actualTot.TotalVentas, prevTot.TotalVentas),
      varUtilidades: varPct(actualTot.Utilidades, prevTot.Utilidades),
      varCompras: varPct(actualTot.Compras, prevTot.Compras),
    };
  }, [activeCompareMonths]);

  // ============================================================================
  // MODAL CRUD HANDLERS
  // ============================================================================

  const populateFormForMonth = useCallback(
    (anio: number, mes: number, existing?: VentaMensual | null) => {
      setFormState({
        ID: existing?.ID,
        Anio: anio,
        Mes: mes,
        VentasEfectivo: existing ? formatNumber(existing.VentasEfectivo) : '',
        VentasBanco: existing ? formatNumber(existing.VentasBanco) : '',
        VentasCuenta: existing ? formatNumber(existing.VentasCuenta) : '',
        Utilidades: existing ? formatNumber(existing.Utilidades) : '',
        Compras: existing ? formatNumber(existing.Compras) : '',
        Observacion: existing?.Observacion || '',
      });
      setFormError(null);
      setVentaWriteStatus('idle');
      setPendingVentaVerifyFn(null);
    },
    []
  );

  const openModalForMonth = (anio: number, mes: number, existing?: VentaMensual | null) => {
    populateFormForMonth(anio, mes, existing);
    setModalOpen(true);
  };

  useEffect(() => {
    if (activeSection === 'registro') {
      populateFormForMonth(selectedYear, selectedMonth, selectedMonthRecord);
      setRegistroEditing(!selectedMonthRecord);
    }
  }, [activeSection, selectedYear, selectedMonth, selectedMonthRecord, populateFormForMonth]);

  const handleSaveVenta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || ventaWriteStatus === 'pending_confirmation') return;
    if (duplicateConflict) {
      setFormError(
        `Ya existe un registro para ${getMonthName(formState.Mes)} ${formState.Anio}. Edítelo desde el historial.`
      );
      return;
    }

    const ef = parseInputNumber(formState.VentasEfectivo);
    const bc = parseInputNumber(formState.VentasBanco);
    const ct = parseInputNumber(formState.VentasCuenta);
    const ut = parseInputNumber(formState.Utilidades);
    const cp = parseInputNumber(formState.Compras);

    if (
      !Number.isFinite(ef) ||
      ef < 0 ||
      !Number.isFinite(bc) ||
      bc < 0 ||
      !Number.isFinite(ct) ||
      ct < 0 ||
      !Number.isFinite(ut) ||
      !Number.isFinite(cp) ||
      cp < 0
    ) {
      setFormError('Verifique que todos los importes sean números válidos.');
      return;
    }

    const targetAnio = formState.Anio;
    const targetMes = formState.Mes;
    const targetId = formState.ID;

    setSaving(true);
    setFormError(null);
    setVentaWriteStatus('saving');
    setPendingVentaVerifyFn(null);

    const runVerification = async () => {
      setVentaVerifying(true);
      try {
        const verification = await verifyAdminWriteOutcome({
          token,
          adminKey,
          modules: ['ventas_mensuales'],
          check: (data) =>
            data.ventas_mensuales.some(
              (v) =>
                (targetId ? v.ID === targetId : v.Anio === targetAnio && v.Mes === targetMes) &&
                Math.abs((Number(v.VentasEfectivo) || 0) - ef) <= 0.01 &&
                Math.abs((Number(v.VentasBanco) || 0) - bc) <= 0.01 &&
                Math.abs((Number(v.VentasCuenta) || 0) - ct) <= 0.01 &&
                Math.abs((Number(v.Utilidades) || 0) - ut) <= 0.01 &&
                Math.abs((Number(v.Compras) || 0) - cp) <= 0.01
            ),
        });
        if (verification.authInvalid) {
          setModalOpen(false);
          onAdminAuthInvalid(verification.error);
          return;
        }
        if (verification.status === 'persisted') {
          setVentaWriteStatus('saved');
          setPendingVentaVerifyFn(null);
          onSuccessToast(`${getMonthName(targetMes)} ${targetAnio} confirmado en el servidor.`);
          setModalOpen(false);
          setRegistroEditing(false);
          setDetailVenta(null);
          await onSyncModules(['ventas_mensuales']);
          return;
        }
        if (verification.status === 'not_persisted') {
          setVentaWriteStatus('error');
          setPendingVentaVerifyFn(null);
          setFormError(
            'El guardado no se completó correctamente. Puede volver a intentarlo de forma segura.'
          );
          return;
        }
        setVentaWriteStatus('pending_confirmation');
        setFormError(
          'Aún no se pudo confirmar el estado con el servidor. Use «Verificar estado» antes de reenviar.'
        );
      } finally {
        setVentaVerifying(false);
      }
    };

    try {
      const res = await adminVentasGuardar(token, adminKey, {
        ...(targetId ? { ID: targetId } : {}),
        Anio: targetAnio,
        Mes: targetMes,
        VentasEfectivo: ef,
        VentasBanco: bc,
        VentasCuenta: ct,
        Utilidades: ut,
        Compras: cp,
        Observacion: formState.Observacion.trim(),
      });
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          setVentaWriteStatus('pending_confirmation');
          setPendingVentaVerifyFn(() => runVerification);
          await runVerification();
          return;
        }
        if (isAdminAuthError(res.error)) {
          onAdminAuthInvalid(res.error);
          return;
        }
        setVentaWriteStatus('error');
        setFormError(translateAdminError(res.error, 'No se pudo guardar el registro.'));
        return;
      }
      setVentaWriteStatus('saved');
      onSuccessToast(
        `${getMonthName(targetMes)} ${targetAnio} guardado correctamente.`
      );
      setModalOpen(false);
      setRegistroEditing(false);
      setDetailVenta(null);
      await onSyncModules(['ventas_mensuales']);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      const res = await adminVentasEliminar(token, adminKey, { ID: target.ID });
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          const verification = await verifyAdminWriteOutcome({
            token,
            adminKey,
            modules: ['ventas_mensuales'],
            check: (data) => !data.ventas_mensuales.some((v) => v.ID === target.ID),
          });
          if (verification.authInvalid) {
            onAdminAuthInvalid(verification.error);
            return;
          }
          if (verification.status === 'persisted') {
            onSuccessToast('Eliminación confirmada en el servidor.');
            setDeleteTarget(null);
            setDetailVenta(null);
            await onSyncModules(['ventas_mensuales']);
            return;
          }
          onErrorToast(
            verification.status === 'not_persisted'
              ? 'La eliminación no se completó por tiempo de espera. Puede intentarlo nuevamente.'
              : 'Tiempo de espera agotado al eliminar. Sincronice para confirmar antes de reintentar.'
          );
          setDeleteTarget(null);
          return;
        }
        if (isAdminAuthError(res.error)) {
          onAdminAuthInvalid(res.error);
          return;
        }
        onErrorToast(translateAdminError(res.error, 'No se pudo eliminar el registro.'));
        return;
      }
      onSuccessToast('Registro eliminado.');
      setDeleteTarget(null);
      setDetailVenta(null);
      await onSyncModules(['ventas_mensuales']);
    } finally {
      setDeleting(false);
    }
  };

  // ============================================================================
  // PRINT & EXCEL
  // ============================================================================

  const buildResumenDocument = (): PrintableDocument => {
    const label =
      resumenMode === 'anio'
        ? `Año ${resumenYear}`
        : `${resumenDesde} a ${resumenHasta}`;
    return {
      format: 'a4',
      title: `Ventas y Utilidades — ${label}`,
      summaryItems: [
        { label: 'Total ventas', value: formatBs(effectiveResumenTotals.TotalVentas), highlight: true },
        { label: 'Utilidades', value: formatBs(effectiveResumenTotals.Utilidades) },
        { label: 'Compras', value: formatBs(effectiveResumenTotals.Compras) },
        {
          label: 'Margen',
          value:
            effectiveResumenTotals.TotalVentas > 0
              ? formatPercentES(effectiveResumenTotals.MargenUtilidades)
              : '—',
        },
      ],
      tables: [
        {
          columns: [
            { label: 'Periodo' },
            { label: 'Efectivo', align: 'right' },
            { label: 'Banco', align: 'right' },
            { label: 'A cuenta', align: 'right' },
            { label: 'Total ventas', align: 'right' },
            { label: 'Utilidades', align: 'right' },
            { label: 'Compras', align: 'right' },
          ],
          rows: effectiveResumenRecords.map((v) => [
            `${getMonthName(v.Mes)} ${v.Anio}`,
            formatBs(v.VentasEfectivo),
            formatBs(v.VentasBanco),
            formatBs(v.VentasCuenta),
            formatBs(v.TotalVentas),
            formatBs(v.Utilidades),
            formatBs(v.Compras),
          ]),
          totalsRow: [
            'TOTALES',
            formatBs(effectiveResumenTotals.VentasEfectivo),
            formatBs(effectiveResumenTotals.VentasBanco),
            formatBs(effectiveResumenTotals.VentasCuenta),
            formatBs(effectiveResumenTotals.TotalVentas),
            formatBs(effectiveResumenTotals.Utilidades),
            formatBs(effectiveResumenTotals.Compras),
          ],
        },
      ],
    };
  };

  const handlePrintResumen = () => {
    onPrintDocument(buildResumenDocument());
  };

  const handleExportResumenExcel = () => {
    exportToExcel(`ventas_utilidades_${resumenMode === 'anio' ? resumenYear : 'periodo'}`, [
      {
        name: 'Ventas y Utilidades',
        title: `TIENDA IBNIAS — Ventas y Utilidades`,
        columns: [
          { header: 'Año', align: 'center' },
          { header: 'Mes' },
          { header: 'Efectivo (Bs)', align: 'right', type: 'number' },
          { header: 'Banco (Bs)', align: 'right', type: 'number' },
          { header: 'A cuenta (Bs)', align: 'right', type: 'number' },
          { header: 'Total Ventas (Bs)', align: 'right', type: 'number' },
          { header: 'Utilidades (Bs)', align: 'right', type: 'number' },
          { header: 'Compras (Bs)', align: 'right', type: 'number' },
          { header: 'Observación' },
        ],
        rows: effectiveResumenRecords.map((v) => [
          v.Anio,
          getMonthName(v.Mes),
          v.VentasEfectivo,
          v.VentasBanco,
          v.VentasCuenta,
          v.TotalVentas,
          v.Utilidades,
          v.Compras,
          v.Observacion || '',
        ]),
        totalsRow: [
          '',
          'TOTALES',
          effectiveResumenTotals.VentasEfectivo,
          effectiveResumenTotals.VentasBanco,
          effectiveResumenTotals.VentasCuenta,
          effectiveResumenTotals.TotalVentas,
          effectiveResumenTotals.Utilidades,
          effectiveResumenTotals.Compras,
          '',
        ],
      },
    ]);
  };

  const buildComparacionDocument = (): PrintableDocument => ({
    format: 'a4',
    title: `Comparación Anual — ${compareYear} vs ${comparePrevYear}`,
    subtitle: compareScopeLabel,
    summaryItems: [
      {
        label: `Ventas ${compareYear}`,
        value: compareSummary.hasActual ? formatBs(compareSummary.actual.TotalVentas) : 'Sin registro',
        highlight: true,
      },
      {
        label: `Ventas ${comparePrevYear}`,
        value: compareSummary.hasPrev ? formatBs(compareSummary.anterior.TotalVentas) : 'Sin registro',
      },
      {
        label: `Utilidades ${compareYear}`,
        value: compareSummary.hasActual
          ? `${formatBs(compareSummary.actual.Utilidades)}${
              compareSummary.actual.TotalVentas > 0
                ? ` (${formatPercentES(compareSummary.actual.MargenUtilidades)})`
                : ''
            }`
          : 'Sin registro',
      },
      {
        label: `Margen ${comparePrevYear}`,
        value:
          compareSummary.hasPrev && compareSummary.anterior.TotalVentas > 0
            ? formatPercentES(compareSummary.anterior.MargenUtilidades)
            : '—',
      },
      {
        label: 'Variación ventas',
        value:
          compareSummary.varVentas !== null
            ? `${compareSummary.varVentas >= 0 ? '+' : ''}${formatPercentES(compareSummary.varVentas)}`
            : '—',
      },
    ],
    tables: [
      {
        columns: [
          { label: 'Mes' },
          { label: `Ventas ${comparePrevYear}`, align: 'right' },
          { label: `Ventas ${compareYear}`, align: 'right' },
          { label: 'Diferencia', align: 'right' },
          { label: 'Var. %', align: 'right' },
        ],
        rows: activeCompareMonths.map((m) => {
          const pVal = m.Anterior ? m.Anterior.TotalVentas : null;
          const cVal = m.Actual ? m.Actual.TotalVentas : null;
          const diff = pVal !== null && cVal !== null ? cVal - pVal : null;
          const pct =
            pVal !== null && cVal !== null && pVal > 0 ? ((cVal - pVal) / pVal) * 100 : null;
          return [
            getMonthName(m.Mes),
            pVal !== null ? formatBs(pVal) : 'Sin registro',
            cVal !== null ? formatBs(cVal) : 'Sin registro',
            diff !== null ? formatBs(diff) : '—',
            pct !== null ? `${pct >= 0 ? '+' : ''}${formatPercentES(pct)}` : '—',
          ];
        }),
        totalsRow: [
          'TOTALES',
          compareSummary.hasPrev ? formatBs(compareSummary.anterior.TotalVentas) : 'Sin registro',
          compareSummary.hasActual ? formatBs(compareSummary.actual.TotalVentas) : 'Sin registro',
          compareSummary.hasActual && compareSummary.hasPrev
            ? formatBs(compareSummary.actual.TotalVentas - compareSummary.anterior.TotalVentas)
            : '—',
          compareSummary.varVentas !== null
            ? `${compareSummary.varVentas >= 0 ? '+' : ''}${formatPercentES(compareSummary.varVentas)}`
            : '—',
        ],
      },
    ],
  });

  const handlePrintComparacion = () => {
    onPrintDocument(buildComparacionDocument());
  };

  mobileShareRef.current = {
    buildResumenDocument,
    handlePrintResumen,
    handleExportResumenExcel,
    buildComparacionDocument,
    handlePrintComparacion,
  };

  // ============================================================================
  // TARJETA PRINCIPAL COMPACTA DEL MES SELECCIONADO
  // ============================================================================

  const renderMonthSummaryCard = () => {
    const rec = homeCalendarRecord;
    const margin = rec ? calcMarginPct(rec.Utilidades, rec.TotalVentas) : null;
    const utilTone = !rec
      ? ADMIN_FIN_TONE.zeroText
      : rec.Utilidades > 0
        ? ADMIN_FIN_TONE.salesText
        : rec.Utilidades < 0
          ? ADMIN_FIN_TONE.dangerText
          : ADMIN_FIN_TONE.zeroText;

    if (!rec) {
      return (
        <div
          className={`${ADMIN_CARD_CLASS} px-3.5 py-2.5`}
          data-ventas-current-month-empty="true"
        >
          <p className="text-xs sm:text-sm font-bold tracking-wide text-slate-800">
            <span className="uppercase">
              {getMonthName(initialYM.month)} {initialYM.year}
            </span>
            <span className="font-normal text-slate-500"> — Sin registro</span>
          </p>
        </div>
      );
    }

    return (
      <div className={`${ADMIN_CARD_CLASS} overflow-hidden`}>
        <div className="px-3.5 py-2.5 border-b border-slate-200/80 flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wide text-slate-800">
            {getMonthName(initialYM.month)} {initialYM.year}
          </span>
          <span className="text-xs font-semibold text-emerald-700">Registrado</span>
        </div>

        {/* Contenido único limpio del mes actual */}
        <div className="p-3 space-y-2.5">
            {/* Total ventas destacado en verde semántico */}
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-baseline justify-between gap-2 ${
                rec.TotalVentas > 0
                  ? ADMIN_FIN_TONE.salesBox
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <span
                className={`text-xs font-semibold uppercase tracking-wide ${
                  rec.TotalVentas > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                }`}
              >
                Total ventas
              </span>
              <span
                className={`text-xl font-bold tabular-nums whitespace-nowrap ${
                  rec.TotalVentas > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                }`}
              >
                {formatBs(rec.TotalVentas)}
              </span>
            </div>

            {/* Desglose compacto en filas limpias */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Efectivo</span>
                <span
                  className={`font-semibold tabular-nums whitespace-nowrap ${
                    rec.VentasEfectivo > 0 ? 'text-slate-900' : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatBs(rec.VentasEfectivo)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Utilidades</span>
                <span className={`font-bold tabular-nums whitespace-nowrap ${utilTone}`}>
                  {formatBs(rec.Utilidades)}
                  {margin !== null && (
                    <span className="text-[11px] font-semibold ml-1.5 opacity-90">
                      ({formatPercentES(margin)})
                    </span>
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Banco</span>
                <span
                  className={`font-semibold tabular-nums whitespace-nowrap ${
                    rec.VentasBanco > 0 ? 'text-slate-900' : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatBs(rec.VentasBanco)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Compras</span>
                <span
                  className={`font-semibold tabular-nums whitespace-nowrap ${
                    rec.Compras > 0 ? ADMIN_FIN_TONE.expenseText : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatBs(rec.Compras)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-600">A cuenta</span>
                <span
                  className={`font-semibold tabular-nums whitespace-nowrap ${
                    rec.VentasCuenta > 0 ? 'text-slate-900' : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatBs(rec.VentasCuenta)}
                </span>
              </div>
            </div>

            {rec.Observacion && rec.Observacion.trim() !== '' && (
              <div className="pt-2 border-t border-slate-100 text-xs text-slate-600">
                <span className="font-semibold text-slate-700">Observación: </span>
                {rec.Observacion}
              </div>
            )}
          </div>
      </div>
    );
  };

  // ============================================================================
  // VISTA DEDICADA: REGISTRO MENSUAL (CONSULTAR / REGISTRAR / EDITAR)
  // ============================================================================

  const renderRegistroMensualView = () => {
    const rec = selectedMonthRecord;
    const margin = rec ? calcMarginPct(rec.Utilidades, rec.TotalVentas) : null;
    const utilTone = !rec
      ? ADMIN_FIN_TONE.zeroText
      : rec.Utilidades > 0
        ? ADMIN_FIN_TONE.salesText
        : rec.Utilidades < 0
          ? ADMIN_FIN_TONE.dangerText
          : ADMIN_FIN_TONE.zeroText;

    return (
      <div className="space-y-3">
        <div className={`${ADMIN_CARD_CLASS} p-3 space-y-2.5`}>
          <AdminPeriodSelectorRow
            month={selectedMonth}
            year={selectedYear}
            yearOptions={yearOptions}
            onMonthChange={(m) => {
              setSelectedMonth(m);
            }}
            onYearChange={(y) => {
              setSelectedYear(y);
            }}
          />
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700">
              {getMonthName(selectedMonth)} {selectedYear}
            </span>
            <span className={`font-semibold ${rec ? 'text-emerald-700' : 'text-slate-500'}`}>
              {rec ? 'Registrado' : 'Pendiente de registro'}
            </span>
          </div>
        </div>

        {rec && !registroEditing ? (
          <div className={`${ADMIN_CARD_CLASS} p-3.5 space-y-3`}>
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-baseline justify-between gap-2 ${
                rec.TotalVentas > 0
                  ? ADMIN_FIN_TONE.salesBox
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <span
                className={`text-xs font-semibold uppercase tracking-wide ${
                  rec.TotalVentas > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                }`}
              >
                Total ventas
              </span>
              <span
                className={`text-xl font-bold tabular-nums whitespace-nowrap ${
                  rec.TotalVentas > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                }`}
              >
                {formatBs(rec.TotalVentas)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Efectivo</span>
                <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatBs(rec.VentasEfectivo)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Utilidades</span>
                <span className={`font-bold tabular-nums whitespace-nowrap ${utilTone}`}>
                  {formatBs(rec.Utilidades)}
                  {margin !== null && (
                    <span className="text-[11px] font-semibold ml-1.5 opacity-90">
                      ({formatPercentES(margin)})
                    </span>
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Banco</span>
                <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatBs(rec.VentasBanco)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Compras</span>
                <span className="font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                  {formatBs(rec.Compras)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-600">A cuenta</span>
                <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatBs(rec.VentasCuenta)}
                </span>
              </div>
            </div>

            {rec.Observacion && rec.Observacion.trim() !== '' && (
              <div className="pt-2 border-t border-slate-100 text-xs text-slate-600">
                <span className="font-semibold text-slate-700">Observación: </span>
                {rec.Observacion}
              </div>
            )}

            <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(rec)}
                className="h-10 px-3.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Eliminar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  populateFormForMonth(rec.Anio, rec.Mes, rec);
                  setRegistroEditing(true);
                }}
                className={`h-10 px-5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${ADMIN_BTN_PRIMARY}`}
              >
                <Pencil className="h-3.5 w-3.5 text-white" />
                <span>Editar mes</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSaveVenta} className={`${ADMIN_CARD_CLASS} overflow-hidden`}>
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {rec ? `Editar ${getMonthName(selectedMonth)} ${selectedYear}` : `Registrar ${getMonthName(selectedMonth)} ${selectedYear}`}
              </h3>
            </div>
            <div className="p-4 space-y-2.5">
              {formError && (
                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {formError}
                </p>
              )}

              {(
                [
                  { key: 'VentasEfectivo', label: 'Efectivo (Bs)' },
                  { key: 'VentasBanco', label: 'Banco (Bs)' },
                  { key: 'VentasCuenta', label: 'A cuenta (Bs)' },
                ] as const
              ).map(({ key, label }) => (
                <div key={key} className="flex items-center justify-between gap-3">
                  <label className="text-xs font-semibold text-slate-700 shrink-0">
                    {label}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={formState[key]}
                    onChange={(e) =>
                      setFormState((f) => ({ ...f, [key]: e.target.value }))
                    }
                    onBlur={() =>
                      setFormState((f) => ({ ...f, [key]: formatInputOnBlur(f[key]) }))
                    }
                    placeholder="0.00"
                    className={`w-44 px-3 text-right tabular-nums ${ADMIN_INPUT_CLASS}`}
                  />
                </div>
              ))}

              <div
                className={`px-3 py-2.5 rounded-xl border flex items-center justify-between ${
                  computedTotalVentas > 0
                    ? ADMIN_FIN_TONE.salesBox
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <span
                  className={`text-xs font-bold ${
                    computedTotalVentas > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  Total ventas
                </span>
                <span
                  className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                    computedTotalVentas > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatBs(computedTotalVentas)}
                </span>
              </div>

              {(
                [
                  { key: 'Utilidades', label: 'Utilidades (Bs)' },
                  { key: 'Compras', label: 'Compras (Bs)' },
                ] as const
              ).map(({ key, label }) => (
                <div key={key} className="flex items-center justify-between gap-3">
                  <label className="text-xs font-semibold text-slate-700 shrink-0">
                    {label}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={formState[key]}
                    onChange={(e) =>
                      setFormState((f) => ({ ...f, [key]: e.target.value }))
                    }
                    onBlur={() =>
                      setFormState((f) => ({ ...f, [key]: formatInputOnBlur(f[key]) }))
                    }
                    placeholder="0.00"
                    className={`w-44 px-3 text-right tabular-nums ${ADMIN_INPUT_CLASS}`}
                  />
                </div>
              ))}

              {computedFormMargin !== null && (
                <div className="flex items-center justify-between text-xs text-slate-500 px-1">
                  <span>Margen estimado</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      computedFormMargin >= 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.dangerText
                    }`}
                  >
                    {formatPercentES(computedFormMargin)}
                  </span>
                </div>
              )}

              <div className="pt-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observación
                </label>
                <input
                  type="text"
                  value={formState.Observacion}
                  onChange={(e) =>
                    setFormState((f) => ({ ...f, Observacion: e.target.value }))
                  }
                  placeholder="Opcional"
                  className={`w-full px-3 ${ADMIN_INPUT_CLASS}`}
                />
              </div>

              {ventaWriteStatus === 'pending_confirmation' && (
                <WriteStatusNotice
                  status="pending_confirmation"
                  message={formError}
                  verifying={ventaVerifying}
                  onVerify={pendingVentaVerifyFn ? () => void pendingVentaVerifyFn() : undefined}
                />
              )}
            </div>

            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              {rec && (
                <button
                  type="button"
                  onClick={() => setRegistroEditing(false)}
                  disabled={saving || ventaVerifying}
                  className={`h-10 px-4 rounded-xl text-xs font-semibold ${ADMIN_BTN_SECONDARY}`}
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                disabled={saving || ventaVerifying || ventaWriteStatus === 'pending_confirmation'}
                className={`h-10 px-5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${ADMIN_BTN_PRIMARY}`}
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{rec ? 'Guardar cambios' : 'Registrar mes'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    );
  };

  // ============================================================================
  // VISTA: HISTORIAL MENSUAL (LISTA COMPACTA ÚNICA)
  // ============================================================================

  const renderHistorialView = () => (
    <div className="space-y-3">
      <div className={`${ADMIN_CARD_CLASS} p-3 flex items-center justify-between gap-2 flex-wrap`}>
        <div className="flex items-center gap-2">
          <CustomSelect
            value={historyYearFilter}
            onChange={setHistoryYearFilter}
            ariaLabel="Filtrar año"
            sheetTitle="Filtrar por año"
            size="sm"
            className="w-[155px]"
            buttonClassName="font-semibold"
            options={[
              { value: 'TODOS', label: 'Todos los años' },
              ...yearOptions.map((y) => ({ value: String(y), label: String(y) })),
            ]}
          />
          <span className="text-xs text-slate-500">
            {filteredHistory.length} mes{filteredHistory.length === 1 ? '' : 'es'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => openModalForMonth(selectedYear, selectedMonth, null)}
          className={`h-9 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${ADMIN_BTN_PRIMARY}`}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Nuevo mes</span>
        </button>
      </div>

      <div className={`${ADMIN_CARD_CLASS} overflow-x-clip`}>
        {filteredHistory.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Sin registros para el filtro seleccionado.
          </div>
        ) : (
          <>
            {/* Tabla de escritorio */}
            <div className="hidden lg:block overflow-x-clip">
              <table className="w-full text-xs border-separate border-spacing-0">
                <thead>
                  <tr className={ADMIN_STICKY_THEAD_ROW_CLASS}>
                    <th className={`py-2.5 px-3.5 text-left font-semibold rounded-tl-2xl ${ADMIN_STICKY_TH_CLASS}`}>Periodo</th>
                    <th className={`py-2.5 px-2.5 text-right font-semibold ${ADMIN_STICKY_TH_CLASS}`}>Efectivo</th>
                    <th className={`py-2.5 px-2.5 text-right font-semibold ${ADMIN_STICKY_TH_CLASS}`}>Banco</th>
                    <th className={`py-2.5 px-2.5 text-right font-semibold ${ADMIN_STICKY_TH_CLASS}`}>A cuenta</th>
                    <th className={`py-2.5 px-2.5 text-right font-semibold ${ADMIN_STICKY_TH_CLASS}`}>Total ventas</th>
                    <th className={`py-2.5 px-2.5 text-right font-semibold ${ADMIN_STICKY_TH_CLASS}`}>Utilidades</th>
                    <th className={`py-2.5 px-2.5 text-right font-semibold ${ADMIN_STICKY_TH_CLASS}`}>Compras</th>
                    <th className={`py-2.5 px-3.5 text-right font-semibold rounded-tr-2xl ${ADMIN_STICKY_TH_CLASS}`}>Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHistory.map((v) => {
                    const utilCls =
                      v.Utilidades > 0
                        ? ADMIN_FIN_TONE.salesText
                        : v.Utilidades < 0
                          ? ADMIN_FIN_TONE.dangerText
                          : ADMIN_FIN_TONE.zeroText;
                    return (
                      <tr key={v.ID} className="hover:bg-slate-50/75">
                        <td className="py-2.5 px-3.5 font-semibold text-slate-900 whitespace-nowrap">
                          {getMonthName(v.Mes)} {v.Anio}
                        </td>
                        <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                          {formatBs(v.VentasEfectivo)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                          {formatBs(v.VentasBanco)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                          {formatBs(v.VentasCuenta)}
                        </td>
                        <td
                          className={`py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap font-bold ${
                            v.TotalVentas > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatBs(v.TotalVentas)}
                        </td>
                        <td
                          className={`py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold ${utilCls}`}
                        >
                          <span>{formatBs(v.Utilidades)}</span>
                          {v.TotalVentas > 0 && (
                            <span className="ml-1 text-[10px] font-medium text-slate-500">
                              ({formatPercentES(calcMarginPct(v.Utilidades, v.TotalVentas) ?? 0)})
                            </span>
                          )}
                        </td>
                        <td
                          className={`py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap ${
                            v.Compras > 0 ? ADMIN_FIN_TONE.expenseText : ADMIN_FIN_TONE.zeroText
                          }`}
                        >
                          {formatBs(v.Compras)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openModalForMonth(v.Anio, v.Mes, v)}
                              className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                              title="Editar"
                            >
                              <Pencil className="h-3.5 w-3.5 text-slate-700" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(v)}
                              className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 inline-flex items-center justify-center cursor-pointer"
                              title="Eliminar"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold">
                  <tr>
                    <td className="py-2.5 px-3.5 text-slate-900">TOTALES</td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700">
                      {formatBs(historyTotals.VentasEfectivo)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700">
                      {formatBs(historyTotals.VentasBanco)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700">
                      {formatBs(historyTotals.VentasCuenta)}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap ${
                        historyTotals.TotalVentas > 0
                          ? ADMIN_FIN_TONE.salesText
                          : ADMIN_FIN_TONE.zeroText
                      }`}
                    >
                      {formatBs(historyTotals.TotalVentas)}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap ${
                        historyTotals.Utilidades > 0
                          ? ADMIN_FIN_TONE.salesText
                          : historyTotals.Utilidades < 0
                            ? ADMIN_FIN_TONE.dangerText
                            : ADMIN_FIN_TONE.zeroText
                      }`}
                    >
                      <span>{formatBs(historyTotals.Utilidades)}</span>
                      {historyTotals.TotalVentas > 0 && (
                        <span className="ml-1 text-[10px] font-semibold text-slate-500">
                          ({formatPercentES(historyTotals.MargenUtilidades)})
                        </span>
                      )}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap ${
                        historyTotals.Compras > 0
                          ? ADMIN_FIN_TONE.expenseText
                          : ADMIN_FIN_TONE.zeroText
                      }`}
                    >
                      {formatBs(historyTotals.Compras)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Lista compacta móvil: un solo contenedor, tocar abre detalle */}
            <div className="lg:hidden divide-y divide-slate-100">
              {filteredHistory.map((v) => {
                const margin = calcMarginPct(v.Utilidades, v.TotalVentas);
                const utilCls =
                  v.Utilidades > 0
                    ? ADMIN_FIN_TONE.salesText
                    : v.Utilidades < 0
                      ? ADMIN_FIN_TONE.dangerText
                      : ADMIN_FIN_TONE.zeroText;
                return (
                  <button
                    key={v.ID}
                    type="button"
                    onClick={() => setDetailVenta(v)}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 active:bg-slate-100 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">
                        {getMonthName(v.Mes)} {v.Anio}
                      </p>
                      <p className={`text-[11px] mt-0.5 tabular-nums whitespace-nowrap font-medium ${utilCls}`}>
                        Util {formatBs(v.Utilidades)}
                        {margin !== null ? ` (${formatPercentES(margin)})` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                          v.TotalVentas > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                        }`}
                      >
                        {formatBs(v.TotalVentas)}
                      </span>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </div>
                  </button>
                );
              })}

              {/* Totales al pie */}
              <div className="px-3.5 py-2.5 bg-slate-50 flex items-center justify-between text-xs font-bold">
                <span className="text-slate-700">Total periodo</span>
                <span
                  className={`tabular-nums whitespace-nowrap ${
                    historyTotals.TotalVentas > 0
                      ? ADMIN_FIN_TONE.salesText
                      : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatBs(historyTotals.TotalVentas)}
                </span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );

  // ============================================================================
  // VISTA: RESUMEN POR PERIODO + GRÁFICO INTERACTIVO CON ESCALA VERTICAL
  // ============================================================================

  const renderResumenView = () => {
    const maxVal = Math.max(1, ...resumenChartSeries.map((s) => Math.abs(s.value)));
    const activeBar =
      resumenChartSeries.find((s) => s.key === selectedResumenBar) ||
      resumenChartSeries.filter((s) => s.hasRecord).slice(-1)[0] ||
      null;
    const resumenUtilTone =
      effectiveResumenTotals.Utilidades > 0
        ? ADMIN_FIN_TONE.salesText
        : effectiveResumenTotals.Utilidades < 0
          ? ADMIN_FIN_TONE.dangerText
          : ADMIN_FIN_TONE.zeroText;
    const activeBarTone = !activeBar?.hasRecord
      ? ADMIN_FIN_TONE.zeroText
      : resumenMetric === 'compras'
        ? ADMIN_FIN_TONE.expenseText
        : resumenMetric === 'utilidades' && activeBar.value < 0
          ? ADMIN_FIN_TONE.dangerText
          : activeBar.value === 0
            ? ADMIN_FIN_TONE.zeroText
            : ADMIN_FIN_TONE.salesText;

    return (
      <div className="space-y-3">
        {/* Controles compactos */}
        <div className={`${ADMIN_CARD_CLASS} p-3 flex flex-wrap items-center justify-between gap-2`}>
          <div className="flex items-center gap-2 flex-wrap">
            <CustomSelect
              value={resumenMode}
              onChange={(val) => setResumenMode(val as ResumenMode)}
              size="sm"
              ariaLabel="Modo de resumen"
              sheetTitle="Periodo"
              className="w-[126px]"
              buttonClassName="font-semibold"
              options={[
                { value: 'anio', label: 'Por año' },
                { value: 'rango', label: 'Por rango' },
              ]}
            />
            {resumenMode === 'anio' ? (
              <CustomSelect
                value={resumenYear}
                onChange={(val) => setResumenYear(Number(val))}
                size="sm"
                ariaLabel="Año"
                sheetTitle="Seleccionar año"
                className="w-[96px]"
                buttonClassName="font-semibold tabular-nums"
                options={yearOptions}
              />
            ) : (
              <>
                <input
                  type="month"
                  value={resumenDesde}
                  onChange={(e) => setResumenDesde(e.target.value)}
                  className={`${ADMIN_INPUT_CLASS} h-9 px-2.5 text-xs`}
                />
                <input
                  type="month"
                  value={resumenHasta}
                  onChange={(e) => setResumenHasta(e.target.value)}
                  className={`${ADMIN_INPUT_CLASS} h-9 px-2.5 text-xs`}
                />
              </>
            )}
            {resumenLoading && <Loader2 className="h-4 w-4 text-blue-600 animate-spin" />}
          </div>
        </div>

        {resumenError && (
          <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {resumenError}
          </div>
        )}

        {/* Resumen compacto */}
        <div className={`${ADMIN_CARD_CLASS} p-3`}>
          {effectiveResumenRecords.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4">
              Sin registro en el periodo seleccionado.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <p className="text-[11px] text-slate-500">Total ventas</p>
                <p
                  className={`text-base font-bold tabular-nums whitespace-nowrap ${
                    effectiveResumenTotals.TotalVentas > 0
                      ? ADMIN_FIN_TONE.salesText
                      : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatBs(effectiveResumenTotals.TotalVentas)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Utilidades</p>
                <p className={`text-base font-bold tabular-nums whitespace-nowrap ${resumenUtilTone}`}>
                  {formatBs(effectiveResumenTotals.Utilidades)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Compras</p>
                <p
                  className={`text-base font-bold tabular-nums whitespace-nowrap ${
                    effectiveResumenTotals.Compras > 0
                      ? ADMIN_FIN_TONE.expenseText
                      : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatBs(effectiveResumenTotals.Compras)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Margen · Meses</p>
                <p className="text-base font-bold text-slate-900 tabular-nums whitespace-nowrap">
                  {effectiveResumenTotals.TotalVentas > 0
                    ? formatPercentES(effectiveResumenTotals.MargenUtilidades)
                    : '—'}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({effectiveResumenRecords.length})
                  </span>
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Gráfico interactivo con escala vertical (eje Y) y cambio de métrica */}
        {resumenChartSeries.length > 0 && (
          <div className={`${ADMIN_CARD_CLASS} p-3 space-y-2.5`}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                {(['ventas', 'utilidades', 'compras'] as ChartMetric[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setResumenMetric(m)}
                    className={`h-7 px-2.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                      resumenMetric === m
                        ? 'bg-white text-blue-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {getMetricLabel(m)}
                  </button>
                ))}
              </div>

              {activeBar && (
                <div className="text-xs text-slate-700 tabular-nums whitespace-nowrap">
                  <span className="font-semibold">{activeBar.fullLabel}: </span>
                  <span className={`font-bold ${activeBarTone}`}>
                    {activeBar.hasRecord ? formatBs(activeBar.value) : 'Sin registro'}
                  </span>
                </div>
              )}
            </div>

            <div className="w-full">
              <svg
                viewBox="0 0 600 200"
                className="w-full h-48 select-none"
                role="img"
                aria-label={`Gráfico mensual de ${getMetricLabel(resumenMetric)}`}
              >
                {/* Eje Y: 4 líneas horizontales con importes */}
                {[1, 0.66, 0.33, 0].map((ratio, idx) => {
                  const y = 16 + (1 - ratio) * 144;
                  const val = maxVal * ratio;
                  return (
                    <g key={idx}>
                      <line
                        x1="46"
                        y1={y}
                        x2="592"
                        y2={y}
                        stroke="#e2e8f0"
                        strokeDasharray={ratio === 0 ? undefined : '3 3'}
                        strokeWidth="1"
                      />
                      <text
                        x="42"
                        y={y + 3.5}
                        textAnchor="end"
                        fontSize="9.5"
                        fill="#64748b"
                      >
                        {formatAxisTick(val)}
                      </text>
                    </g>
                  );
                })}

                {/* Barras seleccionables */}
                {resumenChartSeries.map((item, idx) => {
                  const slotW = (592 - 52) / Math.max(1, resumenChartSeries.length);
                  const barW = Math.min(28, Math.max(10, slotW * 0.62));
                  const x = 52 + idx * slotW + (slotW - barW) / 2;
                  const barH = item.hasRecord
                    ? Math.max(3, (Math.abs(item.value) / maxVal) * 144)
                    : 10;
                  const y = 160 - barH;
                  const isSelected = activeBar?.key === item.key;

                  const barFill =
                    resumenMetric === 'compras'
                      ? isSelected
                        ? '#334155'
                        : '#64748b'
                      : resumenMetric === 'utilidades' && item.value < 0
                        ? isSelected
                          ? '#be123c'
                          : '#e11d48'
                        : resumenMetric === 'utilidades'
                          ? isSelected
                            ? '#047857'
                            : '#10b981'
                          : isSelected
                            ? '#1d5c3c'
                            : '#28734D';

                  const selectedLabelFill =
                    resumenMetric === 'compras'
                      ? '#334155'
                      : resumenMetric === 'utilidades' && item.value < 0
                        ? '#be123c'
                        : '#28734D';

                  return (
                    <g
                      key={item.key}
                      onClick={() => setSelectedResumenBar(item.key)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={x - 3}
                        y={14}
                        width={barW + 6}
                        height={150}
                        fill="transparent"
                      />
                      {item.hasRecord ? (
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={barH}
                          rx="4"
                          fill={barFill}
                          opacity={isSelected ? 1 : 0.85}
                        />
                      ) : (
                        <rect
                          x={x}
                          y={152}
                          width={barW}
                          height={8}
                          rx="2"
                          fill="none"
                          stroke="#cbd5e1"
                          strokeDasharray="2 2"
                          strokeWidth="1"
                        />
                      )}
                      <text
                        x={x + barW / 2}
                        y={178}
                        textAnchor="middle"
                        fontSize="9.5"
                        fontWeight={isSelected ? '700' : '500'}
                        fill={isSelected ? selectedLabelFill : '#64748b'}
                      >
                        {item.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ============================================================================
  // VISTA: COMPARACIÓN ANUAL (CORREGIDA + PERIODO EQUIVALENTE + GRÁFICO EJE Y)
  // ============================================================================

  const renderComparacionView = () => {
    const maxVal = Math.max(
      1,
      ...activeCompareMonths.flatMap((m) => [
        Math.abs(getMetricValue(m.Actual, compareMetric)),
        Math.abs(getMetricValue(m.Anterior, compareMetric)),
      ])
    );

    const activeMonthObj =
      activeCompareMonths.find((m) => m.Mes === selectedCompareMonth) ||
      activeCompareMonths.filter((m) => m.Actual || m.Anterior).slice(-1)[0] ||
      null;

    const renderVarBadge = (pct: number | null) => {
      if (pct === null) return <span className="text-slate-400">—</span>;
      const up = pct >= 0;
      return (
        <span
          className={`inline-flex items-center gap-0.5 text-xs font-bold tabular-nums whitespace-nowrap ${
            up ? 'text-[#28734D]' : 'text-rose-700'
          }`}
        >
          {up ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
          {up ? '+' : ''}
          {formatPercentES(pct)}
        </span>
      );
    };

    return (
      <div className="space-y-3">
        {/* Selector de años y alcance */}
        <div className={`${ADMIN_CARD_CLASS} p-3 flex flex-wrap items-center justify-between gap-2`}>
          <div className="flex items-center gap-2 flex-wrap">
            <CustomSelect
              value={compareYear}
              onChange={(val) => setCompareYear(Number(val))}
              ariaLabel="Año actual"
              sheetTitle="Año actual"
              size="sm"
              className="w-[96px]"
              buttonClassName="font-bold text-[#1E40AF] tabular-nums"
              options={yearOptions}
            />
            <span className="text-xs font-semibold text-slate-400">vs</span>
            <CustomSelect
              value={comparePrevYear}
              onChange={(val) => setComparePrevYear(Number(val))}
              ariaLabel="Año anterior"
              sheetTitle="Año anterior"
              size="sm"
              className="w-[96px]"
              buttonClassName="font-semibold text-slate-700 tabular-nums"
              options={yearOptions}
            />

            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setCompareScope('equivalente')}
                className={`h-8 px-2.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                  compareScope === 'equivalente'
                    ? 'bg-white text-[#1E40AF] shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Periodo equiv.
              </button>
              <button
                type="button"
                onClick={() => setCompareScope('completo')}
                className={`h-8 px-2.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                  compareScope === 'completo'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Año completo
              </button>
            </div>

            {compareLoading && <Loader2 className="h-4 w-4 text-blue-600 animate-spin" />}
          </div>
        </div>

        {compareError && (
          <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {compareError}
          </div>
        )}

        <div className="px-1 flex items-center justify-between text-[11px] text-slate-500">
          <span>{compareScopeLabel}</span>
          <span className="tabular-nums">
            {compareYear}: {compareSummary.actualMonthsCount} mes(es) · {comparePrevYear}:{' '}
            {compareSummary.prevMonthsCount} mes(es)
          </span>
        </div>

        {/* Resumen comparativo compacto (siempre consistente con los meses) */}
        <div className={`${ADMIN_CARD_CLASS} p-3 grid grid-cols-1 sm:grid-cols-3 gap-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100`}>
          <div className="pt-1 sm:pt-0 sm:pr-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">Ventas</span>
              {renderVarBadge(compareSummary.varVentas)}
            </div>
            <p
              className={`text-base font-bold tabular-nums whitespace-nowrap mt-1 ${
                compareSummary.hasActual && compareSummary.actual.TotalVentas > 0
                  ? ADMIN_FIN_TONE.salesText
                  : ADMIN_FIN_TONE.zeroText
              }`}
            >
              {compareSummary.hasActual
                ? formatBs(compareSummary.actual.TotalVentas)
                : 'Sin registro'}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap mt-0.5">
              {comparePrevYear}:{' '}
              {compareSummary.hasPrev
                ? formatBs(compareSummary.anterior.TotalVentas)
                : 'Sin registro'}
            </p>
          </div>

          <div className="pt-2.5 sm:pt-0 sm:px-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">Utilidades</span>
              {renderVarBadge(compareSummary.varUtilidades)}
            </div>
            <p
              className={`text-base font-bold tabular-nums whitespace-nowrap mt-1 ${
                !compareSummary.hasActual || compareSummary.actual.Utilidades === 0
                  ? ADMIN_FIN_TONE.zeroText
                  : compareSummary.actual.Utilidades > 0
                    ? ADMIN_FIN_TONE.salesText
                    : ADMIN_FIN_TONE.dangerText
              }`}
            >
              {compareSummary.hasActual
                ? formatBs(compareSummary.actual.Utilidades)
                : 'Sin registro'}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap mt-0.5">
              {comparePrevYear}:{' '}
              {compareSummary.hasPrev
                ? formatBs(compareSummary.anterior.Utilidades)
                : 'Sin registro'}
            </p>
            <p className="text-[11px] text-slate-600 tabular-nums whitespace-nowrap mt-0.5">
              Margen:{' '}
              <strong className="text-slate-800">
                {compareSummary.hasActual && compareSummary.actual.TotalVentas > 0
                  ? formatPercentES(compareSummary.actual.MargenUtilidades)
                  : '—'}
              </strong>
              {' vs '}
              <span>
                {compareSummary.hasPrev && compareSummary.anterior.TotalVentas > 0
                  ? formatPercentES(compareSummary.anterior.MargenUtilidades)
                  : '—'}
              </span>
            </p>
          </div>

          <div className="pt-2.5 sm:pt-0 sm:pl-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">Compras</span>
              {renderVarBadge(compareSummary.varCompras)}
            </div>
            <p
              className={`text-base font-bold tabular-nums whitespace-nowrap mt-1 ${
                compareSummary.hasActual && compareSummary.actual.Compras > 0
                  ? ADMIN_FIN_TONE.expenseText
                  : ADMIN_FIN_TONE.zeroText
              }`}
            >
              {compareSummary.hasActual
                ? formatBs(compareSummary.actual.Compras)
                : 'Sin registro'}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap mt-0.5">
              {comparePrevYear}:{' '}
              {compareSummary.hasPrev
                ? formatBs(compareSummary.anterior.Compras)
                : 'Sin registro'}
            </p>
          </div>
        </div>

        {/* Gráfico comparativo interactivo con eje Y */}
        <div className={`${ADMIN_CARD_CLASS} p-3 space-y-2.5`}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
              {(['ventas', 'utilidades', 'compras'] as ChartMetric[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setCompareMetric(m)}
                  className={`h-7 px-2.5 rounded-md text-xs font-semibold cursor-pointer ${
                    compareMetric === m
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  {getMetricLabel(m)}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <span className="h-2.5 w-2.5 rounded-xs bg-slate-300 inline-block" />
                {comparePrevYear}
              </span>
              <span className="inline-flex items-center gap-1.5 text-blue-700">
                <span className="h-2.5 w-2.5 rounded-xs bg-blue-600 inline-block" />
                {compareYear}
              </span>
            </div>
          </div>

          {activeMonthObj && (
            <div className="px-3 py-1.5 rounded-xl bg-slate-50 text-xs flex items-center justify-between flex-wrap gap-2">
              <span className="font-bold text-slate-800">
                {getMonthName(activeMonthObj.Mes)}
              </span>
              <div className="flex items-center gap-3 tabular-nums whitespace-nowrap">
                <span className="text-slate-500">
                  {comparePrevYear}:{' '}
                  <strong className="text-slate-700">
                    {activeMonthObj.Anterior
                      ? formatBs(getMetricValue(activeMonthObj.Anterior, compareMetric))
                      : 'Sin reg.'}
                  </strong>
                </span>
                <span className="text-blue-700">
                  {compareYear}:{' '}
                  <strong>
                    {activeMonthObj.Actual
                      ? formatBs(getMetricValue(activeMonthObj.Actual, compareMetric))
                      : 'Sin reg.'}
                  </strong>
                </span>
              </div>
            </div>
          )}

          <svg viewBox="0 0 600 200" className="w-full h-48 select-none">
            {[1, 0.66, 0.33, 0].map((ratio, idx) => {
              const y = 16 + (1 - ratio) * 144;
              return (
                <g key={idx}>
                  <line
                    x1="46"
                    y1={y}
                    x2="592"
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray={ratio === 0 ? undefined : '3 3'}
                  />
                  <text x="42" y={y + 3.5} textAnchor="end" fontSize="9.5" fill="#64748b">
                    {formatAxisTick(maxVal * ratio)}
                  </text>
                </g>
              );
            })}

            {activeCompareMonths.map((m, idx) => {
              const slotW = (592 - 52) / Math.max(1, activeCompareMonths.length);
              const pairW = Math.min(30, Math.max(12, slotW * 0.68));
              const singleW = Math.max(5, pairW / 2 - 1);
              const baseX = 52 + idx * slotW + (slotW - pairW) / 2;

              const prevVal = getMetricValue(m.Anterior, compareMetric);
              const currVal = getMetricValue(m.Actual, compareMetric);
              const prevH = m.Anterior ? Math.max(3, (Math.abs(prevVal) / maxVal) * 144) : 0;
              const currH = m.Actual ? Math.max(3, (Math.abs(currVal) / maxVal) * 144) : 0;
              const isSelected = activeMonthObj?.Mes === m.Mes;

              return (
                <g
                  key={m.Mes}
                  onClick={() => setSelectedCompareMonth(m.Mes)}
                  className="cursor-pointer"
                >
                  <rect
                    x={baseX - 3}
                    y={14}
                    width={pairW + 6}
                    height={150}
                    fill={isSelected ? 'rgba(37,99,235,0.06)' : 'transparent'}
                    rx="4"
                  />
                  {prevH > 0 && (
                    <rect
                      x={baseX}
                      y={160 - prevH}
                      width={singleW}
                      height={prevH}
                      rx="3"
                      fill="#cbd5e1"
                    />
                  )}
                  {currH > 0 && (
                    <rect
                      x={baseX + singleW + 2}
                      y={160 - currH}
                      width={singleW}
                      height={currH}
                      rx="3"
                      fill="#2563eb"
                    />
                  )}
                  <text
                    x={baseX + pairW / 2}
                    y={178}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight={isSelected ? '700' : '500'}
                    fill={isSelected ? '#1d4ed8' : '#64748b'}
                  >
                    {SHORT_MONTHS[m.Mes - 1]}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Tabla mensual comparativa compacta */}
        <div className={`${ADMIN_CARD_CLASS} overflow-x-clip`}>
          <div className="overflow-x-clip">
            <table className="w-full text-xs border-separate border-spacing-0">
              <thead>
                <tr className={ADMIN_STICKY_THEAD_ROW_CLASS}>
                  <th className={`py-2 px-3 text-left font-semibold rounded-tl-2xl ${ADMIN_STICKY_TH_CLASS}`}>Mes</th>
                  <th className={`py-2 px-2.5 text-right font-semibold ${ADMIN_STICKY_TH_CLASS}`}>{comparePrevYear}</th>
                  <th className={`py-2 px-2.5 text-right font-semibold ${ADMIN_STICKY_TH_CLASS}`}>{compareYear}</th>
                  <th className={`py-2 px-3 text-right font-semibold rounded-tr-2xl ${ADMIN_STICKY_TH_CLASS}`}>Var.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeCompareMonths.map((m) => {
                  const pVal = m.Anterior ? getMetricValue(m.Anterior, compareMetric) : null;
                  const cVal = m.Actual ? getMetricValue(m.Actual, compareMetric) : null;
                  const pct =
                    pVal !== null && cVal !== null && pVal > 0
                      ? ((cVal - pVal) / pVal) * 100
                      : null;
                  return (
                    <tr key={m.Mes} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 font-semibold text-slate-900">
                        {getMonthName(m.Mes)}
                      </td>
                      <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                        {pVal !== null ? formatBs(pVal) : '—'}
                      </td>
                      <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap font-bold text-slate-900">
                        {cVal !== null ? formatBs(cVal) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right">{renderVarBadge(pct)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  mobileShareRef.current = {
    buildResumenDocument,
    handlePrintResumen,
    handleExportResumenExcel,
    buildComparacionDocument,
    handlePrintComparacion,
  };

  if (isInitialLoading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
        <Loader2 className="h-6 w-6 text-blue-600 animate-spin mx-auto mb-2" />
        <p className="text-xs font-medium text-slate-600">Cargando ventas y utilidades...</p>
      </div>
    );
  }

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
        <div className="space-y-3">
          {renderMonthSummaryCard()}

          <AdminSubmenuGrid
            columns={2}
            items={[
              {
                id: 'registro',
                variant: 'primary',
                title: 'Registro mensual',
                meta: 'Registrar ventas, utilidades y compras.',
                icon: <FilePlus2 />,
                onClick: () => {
                  setActiveSection('registro');
                  scrollAdminToTop();
                },
              },
              {
                id: 'historial',
                variant: 'secondary',
                title: 'Historial mensual',
                meta: `${adminData.ventas_mensuales.length} mes${adminData.ventas_mensuales.length === 1 ? '' : 'es'}`,
                icon: <History />,
                onClick: () => {
                  setActiveSection('historial');
                  scrollAdminToTop();
                },
              },
              {
                id: 'resumen',
                variant: 'secondary',
                title: 'Resumen por periodo',
                meta: resumenMode === 'anio' ? `Año ${resumenYear}` : `${resumenDesde} a ${resumenHasta}`,
                icon: <BarChart3 />,
                onClick: () => {
                  setActiveSection('resumen');
                  scrollAdminToTop();
                },
              },
              {
                id: 'comparacion',
                variant: 'secondary',
                title: 'Comparación anual',
                meta: `${compareYear} vs ${comparePrevYear}`,
                icon: <GitCompareArrows />,
                onClick: () => {
                  setActiveSection('comparacion');
                  scrollAdminToTop();
                },
              },
            ]}
          />
        </div>
      ) : (
        <div className="space-y-3">
          {/* Encabezado fijo unificado (escritorio y móvil vía portal) */}
          <AdminStickyScreenHeader
            title={
              activeSection === 'registro'
                ? 'Registro mensual'
                : activeSection === 'historial'
                  ? 'Historial mensual'
                  : activeSection === 'resumen'
                    ? 'Resumen por periodo'
                    : 'Comparación anual'
            }
            subtitle={
              activeSection === 'registro'
                ? `${getMonthName(selectedMonth)} ${selectedYear}`
                : activeSection === 'comparacion'
                  ? `${compareYear} vs ${comparePrevYear}`
                  : undefined
            }
            onBack={() => {
              setRegistroEditing(false);
              setActiveSection('home');
              scrollAdminToTop();
            }}
            rightActions={
              activeSection === 'resumen' ? (
                <AdminShareMenuButton
                  getDocument={buildResumenDocument}
                  onPrint={handlePrintResumen}
                  onExportExcel={handleExportResumenExcel}
                />
              ) : activeSection === 'comparacion' ? (
                <AdminShareMenuButton
                  getDocument={buildComparacionDocument}
                  onPrint={handlePrintComparacion}
                />
              ) : undefined
            }
          />

          {activeSection === 'registro' && renderRegistroMensualView()}
          {activeSection === 'historial' && renderHistorialView()}
          {activeSection === 'resumen' && renderResumenView()}
          {activeSection === 'comparacion' && renderComparacionView()}
        </div>
      )}

      {/* ==================== MODAL DETALLE MES (MÓVIL HISTORIAL) ==================== */}
      {detailVenta && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {getMonthName(detailVenta.Mes)} {detailVenta.Anio}
              </h3>
              <button
                type="button"
                onClick={() => setDetailVenta(null)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 text-sm">
              <div className="flex justify-between pb-2 border-b border-slate-200">
                <span className="font-semibold text-slate-600">Total ventas</span>
                <span
                  className={`font-bold tabular-nums whitespace-nowrap ${
                    detailVenta.TotalVentas > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatBs(detailVenta.TotalVentas)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Efectivo</span>
                <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatBs(detailVenta.VentasEfectivo)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Banco</span>
                <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatBs(detailVenta.VentasBanco)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">A cuenta</span>
                <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatBs(detailVenta.VentasCuenta)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Utilidades</span>
                <span
                  className={`font-bold tabular-nums whitespace-nowrap ${
                    detailVenta.Utilidades > 0
                      ? ADMIN_FIN_TONE.salesText
                      : detailVenta.Utilidades < 0
                        ? ADMIN_FIN_TONE.dangerText
                        : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatBs(detailVenta.Utilidades)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Compras</span>
                <span
                  className={`font-semibold tabular-nums whitespace-nowrap ${
                    detailVenta.Compras > 0 ? ADMIN_FIN_TONE.expenseText : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatBs(detailVenta.Compras)}
                </span>
              </div>
              {detailVenta.Observacion && (
                <p className="text-xs text-slate-600 pt-2 border-t border-slate-100">
                  <span className="font-semibold">Observación: </span>
                  {detailVenta.Observacion}
                </p>
              )}
            </div>
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(detailVenta)}
                className="h-10 px-3.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Eliminar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = detailVenta;
                  setDetailVenta(null);
                  openModalForMonth(target.Anio, target.Mes, target);
                }}
                className={`h-10 px-5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${ADMIN_BTN_PRIMARY}`}
              >
                <Pencil className="h-3.5 w-3.5 text-white" />
                <span>Editar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL COMPACTO: REGISTRAR / EDITAR MES ==================== */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold text-slate-900">
                {formState.ID ? 'Editar mes' : 'Registrar mes'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveVenta} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                {formError && (
                  <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    {formError}
                  </p>
                )}

                {/* Mes y Año */}
                <div className="grid grid-cols-[3fr_2fr] gap-2">
                  <CustomSelect
                    value={formState.Mes}
                    onChange={(val) =>
                      setFormState((f) => ({ ...f, Mes: Number(val) }))
                    }
                    size="md"
                    ariaLabel="Mes"
                    sheetTitle="Seleccionar mes"
                    buttonClassName="font-semibold"
                    options={MONTH_NAMES_ES.map((m, idx) => ({
                      value: String(idx + 1),
                      label: m,
                    }))}
                  />
                  <CustomSelect
                    value={formState.Anio}
                    onChange={(val) =>
                      setFormState((f) => ({ ...f, Anio: Number(val) }))
                    }
                    size="md"
                    ariaLabel="Año"
                    sheetTitle="Seleccionar año"
                    buttonClassName="font-semibold tabular-nums"
                    options={yearOptions}
                  />
                </div>

                {/* Filas compactas etiqueta + campo alineado a la derecha */}
                {(
                  [
                    { key: 'VentasEfectivo', label: 'Efectivo (Bs)' },
                    { key: 'VentasBanco', label: 'Banco (Bs)' },
                    { key: 'VentasCuenta', label: 'A cuenta (Bs)' },
                  ] as const
                ).map(({ key, label }) => (
                  <div key={key} className="flex items-center justify-between gap-3">
                    <label className="text-xs font-semibold text-slate-700 shrink-0">
                      {label}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={formState[key]}
                      onChange={(e) =>
                        setFormState((f) => ({ ...f, [key]: e.target.value }))
                      }
                      onBlur={() =>
                        setFormState((f) => ({ ...f, [key]: formatInputOnBlur(f[key]) }))
                      }
                      placeholder="0.00"
                      className={`w-44 px-3 text-right tabular-nums ${ADMIN_INPUT_CLASS}`}
                    />
                  </div>
                ))}

                {/* Total calculado al instante en verde semántico */}
                <div
                  className={`px-3 py-2.5 rounded-xl border flex items-center justify-between ${
                    computedTotalVentas > 0
                      ? ADMIN_FIN_TONE.salesBox
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <span
                    className={`text-xs font-bold ${
                      computedTotalVentas > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                    }`}
                  >
                    Total ventas
                  </span>
                  <span
                    className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                      computedTotalVentas > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                    }`}
                  >
                    {formatBs(computedTotalVentas)}
                  </span>
                </div>

                {(
                  [
                    { key: 'Utilidades', label: 'Utilidades (Bs)' },
                    { key: 'Compras', label: 'Compras (Bs)' },
                  ] as const
                ).map(({ key, label }) => (
                  <div key={key} className="flex items-center justify-between gap-3">
                    <label className="text-xs font-semibold text-slate-700 shrink-0">
                      {label}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={formState[key]}
                      onChange={(e) =>
                        setFormState((f) => ({ ...f, [key]: e.target.value }))
                      }
                      onBlur={() =>
                        setFormState((f) => ({ ...f, [key]: formatInputOnBlur(f[key]) }))
                      }
                      placeholder="0.00"
                      className={`w-44 px-3 text-right tabular-nums ${ADMIN_INPUT_CLASS}`}
                    />
                  </div>
                ))}

                {computedFormMargin !== null && (
                  <div className="flex items-center justify-between text-xs text-slate-500 px-1">
                    <span>Margen estimado</span>
                    <span
                      className={`font-semibold tabular-nums ${
                        computedFormMargin >= 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.dangerText
                      }`}
                    >
                      {formatPercentES(computedFormMargin)}
                    </span>
                  </div>
                )}

                <div className="pt-1">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Observación
                  </label>
                  <input
                    type="text"
                    value={formState.Observacion}
                    onChange={(e) =>
                      setFormState((f) => ({ ...f, Observacion: e.target.value }))
                    }
                    placeholder="Opcional"
                    className={`w-full px-3 ${ADMIN_INPUT_CLASS}`}
                  />
                </div>
              </div>

              {/* Botones fijos al pie + estado de escritura */}
              {ventaWriteStatus === 'pending_confirmation' && (
                <div className="px-4 pt-2 shrink-0">
                  <WriteStatusNotice
                    status="pending_confirmation"
                    message={formError}
                    verifying={ventaVerifying}
                    onVerify={pendingVentaVerifyFn ? () => void pendingVentaVerifyFn() : undefined}
                  />
                </div>
              )}
              <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={saving || ventaVerifying}
                  className={`h-10 px-4 rounded-xl text-xs font-semibold ${ADMIN_BTN_SECONDARY}`}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || ventaVerifying || ventaWriteStatus === 'pending_confirmation'}
                  className={`h-10 px-5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${ADMIN_BTN_PRIMARY}`}
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Guardar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Diálogo eliminar */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eliminar registro mensual"
        message={
          deleteTarget
            ? `¿Eliminar las ventas y utilidades de ${getMonthName(deleteTarget.Mes)} ${deleteTarget.Anio}?`
            : ''
        }
        confirmLabel="Eliminar"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
