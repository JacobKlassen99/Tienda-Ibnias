import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  UserRound,
  Plus,
  Search,
  UserPlus,
  CreditCard,
  CalendarClock,
  Printer,
  Pencil,
  History,
  Trash2,
  Power,
  CheckCircle2,
  X,
  Loader2,
  AlertCircle,
  Receipt,
  Wallet,
  FileText,
  ChevronRight,
  Filter,
  Lock,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';
import {
  Acreedor,
  AdminMemoryData,
  AdminSyncModule,
  Deuda,
  DeudaModalidad,
  DeudaMoneda,
  MetodoPago,
  PagoDeuda,
  PlanPagoCuota,
  ReporteDeudasResponseData,
} from '../../types';
import {
  adminAcreedoresEliminar,
  adminAcreedoresGuardar,
  adminDeudasCrear,
  adminDeudasCuota,
  adminDeudasEditar,
  adminDeudasEditarPago,
  adminDeudasEditarPagoAcumulado,
  adminDeudasEliminar,
  adminDeudasEliminarPago,
  adminDeudasEliminarPagoAcumulado,
  adminDeudasEliminarPagoNormal,
  adminDeudasExtra,
  adminDeudasModificarImporteNormal,
  adminDeudasPagar,
  adminDeudasPagarAcumulado,
  isAdminAuthError,
  isAmbiguousWriteResponse,
} from '../../api';
import {
  calcularSaldoDeuda,
  exportToExcel,
  formatBs,
  formatCurrency,
  formatDateES,
  formatExchangeRate,
  formatInputOnBlur,
  formatNumber,
  formatReceiptBs,
  formatReceiptCurrency,
  formatUsd,
  getLocalTodayISO,
  getMonthName,
  MONTH_NAMES_ES,
  normalizeToISODate,
  parseInputNumber,
  PAYMENT_METHODS,
  translateAdminError,
} from '../../utils/adminFormat';
import { getDaysInMonth, parseCalendarDate, toCalendarISO } from '../../utils/calendarDate';
import {
  buildDeudaExtracto,
  buildLocalRegistroGeneralRawRows,
  buildNormalClientLedger,
  calcUsdEquivalentBs,
  cleanTechnicalImportNote,
  cleanTechnicalNormalDetail,
  cleanTechnicalNormalObservacion,
  ClientExtractOption,
  computeClientAccountSummaries,
  enrichAndGroupRegistroGeneral,
  formatCuotaScheduledLabel,
  formatRegistroAmount,
  getNormalPaymentReceiptSnapshot,
  groupActiveNormalLoansByClient,
  GroupedPagoItem,
  groupPagosByGrupoId,
  isNormalLedgerPago,
  isTechnicalImportNote,
  resolveBackendReceiptNumber,
  resolveCleanPaymentDetail,
  resolveClientExtractOptions,
  round2,
} from '../../utils/cuentasPorPagarHelpers';
import {
  buildDeudasReportKey,
  fetchCachedReporteDeudas,
  getCachedReporteDeudas,
  isCachedReportDirty,
  ReporteDeudasQueryPayload,
  subscribeAdminReportsCache,
} from '../../sync/adminReportsCache';
import { getAdminMemoryData, verifyAdminWriteOutcome } from '../../sync/syncService';
import { WriteStatusNotice } from '../WriteStatusNotice';
import { ConfirmDialog } from './ConfirmDialog';
import { PrintableDocument, PrintReceiptLineItem } from './PrintDocumentModal';
import {
  AdminMobileHeaderOverride,
  MobileSubScreenHeader,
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

interface CuentasPorPagarModuleProps {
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
  initialSection?: CxpSection;
  initialDeudaId?: string | null;
  initialAcreedorId?: string | null;
}

type CxpSection = 'home' | 'acreedores' | 'planes' | 'registro';
type PaymentMode = 'NORMAL' | 'PROGRAMADO' | 'EXTRAORDINARIO' | 'ACUMULADO';

export const CuentasPorPagarModule: React.FC<CuentasPorPagarModuleProps> = ({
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
  initialSection = 'home',
  initialDeudaId = null,
  initialAcreedorId = null,
}) => {
  const isInitialLoading = !adminData.lastSyncedAt && syncing;
  const todayISO = getLocalTodayISO();

  // Navegación unificada (escritorio y móvil: menú de tarjetas -> vista independiente con Volver)
  const [activeSection, setActiveSection] = useState<CxpSection>(initialSection);
  const [selectedAcreedorId, setSelectedAcreedorId] = useState<string | null>(initialAcreedorId);
  const [selectedDeudaId, setSelectedDeudaId] = useState<string | null>(initialDeudaId);
  const [deudaPagosOpen, setDeudaPagosOpen] = useState(false);
  const [deudaExtractoOpen, setDeudaExtractoOpen] = useState(false);
  const [deudaExtractoReturnToAcreedor, setDeudaExtractoReturnToAcreedor] = useState(false);
  const skipNextDeudaExtractoResetRef = useRef(false);
  const [extractoMode, setExtractoMode] = useState<'reales' | 'completo'>('reales');
  const [acreedorPagosOpen, setAcreedorPagosOpen] = useState(false);
  const [acreedorExtractoOpen, setAcreedorExtractoOpen] = useState(false);
  const [acreedorExtractoSelectorOpen, setAcreedorExtractoSelectorOpen] = useState(false);
  const [acreedorExtractoMoneda, setAcreedorExtractoMoneda] = useState<DeudaMoneda>('BS');
  const [acreedorExtractoPeriodType, setAcreedorExtractoPeriodType] = useState<
    'todo' | 'anio' | 'mes' | 'rango'
  >('todo');
  const [acreedorExtractoAnio, setAcreedorExtractoAnio] = useState<number>(() =>
    new Date().getFullYear()
  );
  const [acreedorExtractoMes, setAcreedorExtractoMes] = useState<number>(
    () => new Date().getMonth() + 1
  );
  const [acreedorExtractoDesde, setAcreedorExtractoDesde] = useState<string>(
    () => `${new Date().getFullYear()}-01-01`
  );
  const [acreedorExtractoHasta, setAcreedorExtractoHasta] = useState<string>(todayISO);

  useEffect(() => {
    if (skipNextDeudaExtractoResetRef.current) {
      skipNextDeudaExtractoResetRef.current = false;
      return;
    }
    setDeudaPagosOpen(false);
    setDeudaExtractoOpen(false);
    setDeudaExtractoReturnToAcreedor(false);
    setExtractoMode('reales');
  }, [selectedDeudaId]);

  useEffect(() => {
    setAcreedorPagosOpen(false);
    setAcreedorExtractoOpen(false);
    setAcreedorExtractoSelectorOpen(false);
    setAcreedorExtractoPeriodType('todo');
  }, [selectedAcreedorId]);

  useEffect(() => {
    if (resetSignal > 0) {
      setActiveSection('home');
      setSelectedAcreedorId(null);
      setSelectedDeudaId(null);
      setDeudaPagosOpen(false);
      setDeudaExtractoOpen(false);
      setDeudaExtractoReturnToAcreedor(false);
      setAcreedorPagosOpen(false);
      setAcreedorExtractoOpen(false);
      setAcreedorExtractoSelectorOpen(false);
    }
  }, [resetSignal]);

  const handleCloseDeudaExtracto = useCallback(() => {
    setDeudaExtractoOpen(false);
    if (deudaExtractoReturnToAcreedor) {
      setDeudaExtractoReturnToAcreedor(false);
      setSelectedDeudaId(null);
    }
    scrollAdminToTop();
  }, [deudaExtractoReturnToAcreedor]);

  // Navegación Back por prioridad dentro de Cuentas por pagar
  useRegisterBackModal(acreedorExtractoSelectorOpen, () =>
    setAcreedorExtractoSelectorOpen(false)
  );
  useRegisterBackScreen(deudaPagosOpen, BACK_PRIORITY.SUBDETAIL, () => {
    setDeudaPagosOpen(false);
    scrollAdminToTop();
  });
  useRegisterBackScreen(deudaExtractoOpen, BACK_PRIORITY.SUBDETAIL, handleCloseDeudaExtracto);
  useRegisterBackScreen(acreedorPagosOpen, BACK_PRIORITY.SUBDETAIL, () => {
    setAcreedorPagosOpen(false);
    scrollAdminToTop();
  });
  useRegisterBackScreen(acreedorExtractoOpen, BACK_PRIORITY.SUBDETAIL, () => {
    setAcreedorExtractoOpen(false);
    scrollAdminToTop();
  });
  useRegisterBackScreen(Boolean(selectedDeudaId), BACK_PRIORITY.DETAIL, () => {
    setDeudaPagosOpen(false);
    setDeudaExtractoOpen(false);
    setDeudaExtractoReturnToAcreedor(false);
    setSelectedDeudaId(null);
    scrollAdminToTop();
  });
  useRegisterBackScreen(
    !selectedDeudaId && Boolean(selectedAcreedorId),
    BACK_PRIORITY.DETAIL,
    () => {
      setAcreedorPagosOpen(false);
      setAcreedorExtractoOpen(false);
      setAcreedorExtractoSelectorOpen(false);
      setSelectedAcreedorId(null);
      scrollAdminToTop();
    }
  );
  useRegisterBackScreen(
    !selectedDeudaId && !selectedAcreedorId && activeSection !== 'home',
    BACK_PRIORITY.SUBMODULE,
    () => {
      setActiveSection('home');
      scrollAdminToTop();
    }
  );

  // Acreedores search & filter
  const [acreedorSearch, setAcreedorSearch] = useState('');
  const [acreedorFilter, setAcreedorFilter] = useState<'activos' | 'todos' | 'inactivos'>('activos');

  // Acreedor modal
  const [acreedorModalOpen, setAcreedorModalOpen] = useState(false);
  const [editingAcreedor, setEditingAcreedor] = useState<Acreedor | null>(null);
  const [acreedorForm, setAcreedorForm] = useState({
    Nombre: '',
    Telefono: '',
    Observacion: '',
    Activo: true,
  });
  const [acreedorSaving, setAcreedorSaving] = useState(false);
  const [acreedorError, setAcreedorError] = useState<string | null>(null);

  // Nueva Deuda modal (sin campo manual de NumeroRecibo #8)
  const [deudaModalOpen, setDeudaModalOpen] = useState(false);
  const [deudaForm, setDeudaForm] = useState<{
    AcreedorID: string;
    FechaInicial: string;
    Detalle: string;
    Modalidad: DeudaModalidad;
    Moneda: DeudaMoneda;
    CapitalInicial: string;
    TipoCambioInicial: string;
    TasaAnual: string;
    CuotaMensual: string;
    MetodoRecepcion: MetodoPago;
    Observacion: string;
  }>({
    AcreedorID: '',
    FechaInicial: todayISO,
    Detalle: '',
    Modalidad: 'NORMAL',
    Moneda: 'BS',
    CapitalInicial: '',
    TipoCambioInicial: '1',
    TasaAnual: '',
    CuotaMensual: '',
    MetodoRecepcion: 'Efectivo',
    Observacion: '',
  });
  const [deudaSaving, setDeudaSaving] = useState(false);
  const [deudaError, setDeudaError] = useState<string | null>(null);

  // Editar Préstamo modal unificado (incluye edición de CuotaMensual para PLAN #6)
  const [editingDeuda, setEditingDeuda] = useState<Deuda | null>(null);
  const [editDeudaForm, setEditDeudaForm] = useState<{
    AcreedorID: string;
    FechaInicial: string;
    CapitalInicial: string;
    Moneda: DeudaMoneda;
    TipoCambioInicial: string;
    TasaAnual: string;
    CuotaMensual: string;
    Detalle: string;
    Observacion: string;
  }>({
    AcreedorID: '',
    FechaInicial: '',
    CapitalInicial: '',
    Moneda: 'BS',
    TipoCambioInicial: '1',
    TasaAnual: '',
    CuotaMensual: '',
    Detalle: '',
    Observacion: '',
  });
  const [editDeudaSaving, setEditDeudaSaving] = useState(false);
  const [editDeudaError, setEditDeudaError] = useState<string | null>(null);
  const editDeudaHasPayments = useMemo(
    () =>
      editingDeuda
        ? adminData.pagos_deudas.some((p) => p.DeudaID === editingDeuda.ID)
        : false,
    [editingDeuda, adminData.pagos_deudas]
  );

  // Registrar Pago modal (soporta saldo acumulado normal por cliente/moneda y préstamos con plan de pagos)
  const [pagoModalOpen, setPagoModalOpen] = useState(false);
  const [pagoMode, setPagoMode] = useState<PaymentMode>('ACUMULADO');
  const [pagoForm, setPagoForm] = useState<{
    AcreedorID: string;
    TargetType: 'NORMAL_ACCUM' | 'PLAN';
    Moneda: DeudaMoneda;
    DeudaID: string;
    CuotaID: string;
    FechaReal: string;
    ImportePago: string;
    TipoCambio: string;
    MetodoPago: MetodoPago;
    Detalle: string;
    Observacion: string;
  }>({
    AcreedorID: '',
    TargetType: 'NORMAL_ACCUM',
    Moneda: 'BS',
    DeudaID: '',
    CuotaID: '',
    FechaReal: todayISO,
    ImportePago: '',
    TipoCambio: '1',
    MetodoPago: 'Efectivo',
    Detalle: '',
    Observacion: '',
  });
  const [pagoSaving, setPagoSaving] = useState(false);
  const [pagoError, setPagoError] = useState<string | null>(null);
  const [savedPaymentReceiptDoc, setSavedPaymentReceiptDoc] = useState<PrintableDocument | null>(null);

  // Editar Pago modal (pago individual o pago acumulado agrupado por GrupoPagoID)
  const [editingPagoGroup, setEditingPagoGroup] = useState<GroupedPagoItem | null>(null);
  const [editPagoForm, setEditPagoForm] = useState<{
    FechaReal: string;
    ImportePago: string;
    MetodoPago: MetodoPago;
    TipoCambio: string;
    Detalle: string;
    Observacion: string;
  }>({
    FechaReal: '',
    ImportePago: '',
    MetodoPago: 'Efectivo',
    TipoCambio: '1',
    Detalle: '',
    Observacion: '',
  });
  const [editPagoSaving, setEditPagoSaving] = useState(false);
  const [editPagoError, setEditPagoError] = useState<string | null>(null);

  // Confirm Dialog
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [pendingVerify, setPendingVerify] = useState<{
    target: 'acreedor' | 'deuda' | 'editDeuda' | 'pago' | 'editPago';
    message: string;
    verifying: boolean;
    retryVerify: () => Promise<void>;
  } | null>(null);

  // Registro General (backend admin.reportes.deudas)
  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;
  const [regFilterType, setRegFilterType] = useState<'anio' | 'mes' | 'rango'>('anio');
  const [regAnio, setRegAnio] = useState<number>(currentYear);
  const [regMes, setRegMes] = useState<number>(currentMonth);
  const [regDesde, setRegDesde] = useState<string>(`${currentYear}-01-01`);
  const [regHasta, setRegHasta] = useState<string>(todayISO);
  const [regAcreedorId, setRegAcreedorId] = useState<string>('');
  const [regMetodo, setRegMetodo] = useState<string>('');
  const [regFilterModalOpen, setRegFilterModalOpen] = useState(false);
  const [registroLoading, setRegistroLoading] = useState(false);
  const [registroError, setRegistroError] = useState<string | null>(null);
  const [registroReport, setRegistroReport] = useState<ReporteDeudasResponseData | null>(() =>
    getCachedReporteDeudas({ Anio: currentYear })
  );
  const [, setReportsCacheTick] = useState(0);
  const registroRequestSeqRef = useRef(0);

  // Registro de modales en pila LIFO Back
  useRegisterBackModal(regFilterModalOpen, () => setRegFilterModalOpen(false));
  useRegisterBackModal(acreedorModalOpen, () => setAcreedorModalOpen(false), !acreedorSaving);
  useRegisterBackModal(deudaModalOpen, () => setDeudaModalOpen(false), !deudaSaving);
  useRegisterBackModal(
    pagoModalOpen,
    () => {
      setPagoModalOpen(false);
      setSavedPaymentReceiptDoc(null);
    },
    !pagoSaving
  );
  useRegisterBackModal(Boolean(editingDeuda), () => setEditingDeuda(null), !editDeudaSaving);
  useRegisterBackModal(
    Boolean(editingPagoGroup),
    () => setEditingPagoGroup(null),
    !editPagoSaving
  );

  // Maps & derived data
  const acreedorById = useMemo(() => {
    const map = new Map<string, Acreedor>();
    adminData.acreedores.forEach((a) => map.set(a.ID, a));
    return map;
  }, [adminData.acreedores]);

  const saldoByDeudaId = useMemo(() => {
    const map = new Map<string, number>();
    adminData.deudas.forEach((d) => {
      map.set(d.ID, calcularSaldoDeuda(d, adminData.pagos_deudas));
    });
    return map;
  }, [adminData.deudas, adminData.pagos_deudas]);

  const clientSummaries = useMemo(
    () =>
      computeClientAccountSummaries({
        acreedores: adminData.acreedores,
        deudas: adminData.deudas,
        pagos: adminData.pagos_deudas,
      }),
    [adminData.acreedores, adminData.deudas, adminData.pagos_deudas]
  );

  const globalBalances = useMemo(() => {
    let saldoBs = 0;
    let saldoUsd = 0;
    clientSummaries.forEach((summary) => {
      saldoBs += summary.totalBs;
      saldoUsd += summary.totalUsd;
    });
    return {
      saldoBs: round2(saldoBs),
      saldoUsd: round2(saldoUsd),
    };
  }, [clientSummaries]);

  const acreedorBalances = useMemo(() => {
    const map = new Map<
      string,
      {
        saldoBs: number;
        saldoUsd: number;
        normalBs: number;
        normalUsd: number;
        planBs: number;
        planUsd: number;
        hasNormalBs: boolean;
        hasNormalUsd: boolean;
        activas: number;
        canceladas: number;
        activePlanCount: number;
      }
    >();
    adminData.acreedores.forEach((a) => {
      const s = clientSummaries.get(a.ID);
      map.set(a.ID, {
        saldoBs: s?.totalBs ?? 0,
        saldoUsd: s?.totalUsd ?? 0,
        normalBs: s?.normalBs ?? 0,
        normalUsd: s?.normalUsd ?? 0,
        planBs: s?.planBs ?? 0,
        planUsd: s?.planUsd ?? 0,
        hasNormalBs: s?.hasNormalBs ?? false,
        hasNormalUsd: s?.hasNormalUsd ?? false,
        activas: 0,
        canceladas: 0,
        activePlanCount: s?.activePlanCount ?? 0,
      });
    });
    adminData.deudas.forEach((d) => {
      const entry = map.get(d.AcreedorID);
      if (!entry) return;
      if (d.Estado === 'ACTIVA') entry.activas += 1;
      else entry.canceladas += 1;
    });
    return map;
  }, [adminData.acreedores, adminData.deudas, clientSummaries]);

  const filteredAcreedores = useMemo(() => {
    const q = acreedorSearch.trim().toLowerCase();
    return adminData.acreedores
      .filter((a) => {
        if (acreedorFilter === 'activos' && !a.Activo) return false;
        if (acreedorFilter === 'inactivos' && a.Activo) return false;
        if (q && !a.Nombre.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => a.Nombre.localeCompare(b.Nombre, 'es'));
  }, [adminData.acreedores, acreedorSearch, acreedorFilter]);

  const selectedAcreedor = selectedAcreedorId
    ? acreedorById.get(selectedAcreedorId) || null
    : null;
  const selectedDeuda = useMemo(
    () => (selectedDeudaId ? adminData.deudas.find((d) => d.ID === selectedDeudaId) || null : null),
    [selectedDeudaId, adminData.deudas]
  );

  const planDebts = useMemo(() => {
    return adminData.deudas
      .filter((d) => d.Modalidad === 'PLAN')
      .sort((a, b) => {
        if (a.Estado !== b.Estado) return a.Estado === 'ACTIVA' ? -1 : 1;
        return normalizeToISODate(b.FechaInicial).localeCompare(
          normalizeToISODate(a.FechaInicial)
        );
      });
  }, [adminData.deudas]);

  const activePlanDebts = useMemo(
    () =>
      planDebts.filter(
        (d) => d.Estado === 'ACTIVA' && (saldoByDeudaId.get(d.ID) ?? 0) > 0.004
      ),
    [planDebts, saldoByDeudaId]
  );

  const normalLoanClientGroups = useMemo(
    () =>
      groupActiveNormalLoansByClient({
        acreedores: adminData.acreedores,
        deudas: adminData.deudas,
        pagos: adminData.pagos_deudas,
        saldoByDeudaId,
      }),
    [adminData.acreedores, adminData.deudas, adminData.pagos_deudas, saldoByDeudaId]
  );

  const yearOptions = useMemo(() => {
    const set = new Set<number>([currentYear, currentYear - 1, currentYear - 2]);
    adminData.deudas.forEach((d) => {
      const y = Number(normalizeToISODate(d.FechaInicial).slice(0, 4));
      if (y > 2000) set.add(y);
    });
    return Array.from(set).sort((a, b) => b - a);
  }, [adminData.deudas, currentYear]);

  const getNextPendingCuota = useCallback(
    (deudaId: string): PlanPagoCuota | null => {
      const pending = adminData.planes_pago
        .filter((c) => c.DeudaID === deudaId && c.Estado === 'PENDIENTE')
        .sort((a, b) => a.NumeroCuota - b.NumeroCuota);
      return pending[0] || null;
    },
    [adminData.planes_pago]
  );

  const registroQueryPayload = useMemo<ReporteDeudasQueryPayload | null>(() => {
    if (regFilterType === 'rango' && (!regDesde || !regHasta || regDesde > regHasta)) {
      return null;
    }
    const payload: ReporteDeudasQueryPayload = {};
    if (regFilterType === 'anio') {
      payload.Anio = regAnio;
    } else if (regFilterType === 'mes') {
      payload.Anio = regAnio;
      payload.Mes = regMes;
    } else {
      payload.Desde = regDesde;
      payload.Hasta = regHasta;
    }
    if (regAcreedorId) {
      payload.AcreedorID = regAcreedorId;
    }
    return payload;
  }, [regFilterType, regAnio, regMes, regDesde, regHasta, regAcreedorId]);

  // Suscribirse a actualizaciones en segundo plano de la caché compartida de reportes
  useEffect(() => {
    return subscribeAdminReportsCache(() => {
      setReportsCacheTick((t) => t + 1);
      if (registroQueryPayload) {
        const cached = getCachedReporteDeudas(registroQueryPayload);
        if (cached) {
          setRegistroReport(cached);
        }
      }
    });
  }, [registroQueryPayload]);

  const fetchRegistroGeneral = useCallback(async () => {
    if (!registroQueryPayload) return;

    const cached = getCachedReporteDeudas(registroQueryPayload);
    const dirty = isCachedReportDirty(buildDeudasReportKey(registroQueryPayload));
    if (cached) {
      setRegistroReport(cached);
      setRegistroError(null);
      if (!dirty) {
        setRegistroLoading(false);
        return;
      }
    }

    const reqSeq = ++registroRequestSeqRef.current;
    setRegistroLoading(!cached);
    setRegistroError(null);
    try {
      const res = await fetchCachedReporteDeudas(token, adminKey, registroQueryPayload);
      if (reqSeq !== registroRequestSeqRef.current || res.stale) return;
      if (!res.success) {
        if (res.authInvalid) {
          onAdminAuthInvalid(res.error);
          return;
        }
        setRegistroError(translateAdminError(res.error, 'No se pudo cargar el registro general.'));
        return;
      }
      setRegistroReport(res.data || null);
    } finally {
      if (reqSeq === registroRequestSeqRef.current) {
        setRegistroLoading(false);
      }
    }
  }, [token, adminKey, registroQueryPayload, onAdminAuthInvalid]);

  useEffect(() => {
    const isViewingRegistro =
      !selectedDeudaId && !selectedAcreedorId && activeSection === 'registro';
    if (isViewingRegistro) {
      void fetchRegistroGeneral();
    }
  }, [activeSection, selectedDeudaId, selectedAcreedorId, fetchRegistroGeneral]);

  const cachedRegistroForCurrentFilter = registroQueryPayload
    ? getCachedReporteDeudas(registroQueryPayload)
    : null;
  const activeRegistroReport = cachedRegistroForCurrentFilter || registroReport;

  // Datos reales disponibles si existe caché de backend para el filtro actual O memoria sincronizada
  const hasRegistroData = Boolean(activeRegistroReport || adminData.lastSyncedAt);

  const enrichedRegistro = useMemo(() => {
    const raw = cachedRegistroForCurrentFilter
      ? cachedRegistroForCurrentFilter.registroGeneral || []
      : adminData.lastSyncedAt
        ? buildLocalRegistroGeneralRawRows({
            acreedores: adminData.acreedores,
            deudas: adminData.deudas,
            pagos: adminData.pagos_deudas,
            filterType: regFilterType,
            anio: regAnio,
            mes: regMes,
            desde: regDesde,
            hasta: regHasta,
            acreedorId: regAcreedorId,
          })
        : activeRegistroReport?.registroGeneral || [];

    const byMetodo = regMetodo
      ? raw.filter(
          (r) => String(r.Metodo || '').trim().toLowerCase() === regMetodo.toLowerCase()
        )
      : raw;

    return enrichAndGroupRegistroGeneral({
      rawRows: byMetodo,
      acreedores: adminData.acreedores,
      deudas: adminData.deudas,
      pagos: adminData.pagos_deudas,
    });
  }, [
    cachedRegistroForCurrentFilter,
    activeRegistroReport,
    regMetodo,
    regFilterType,
    regAnio,
    regMes,
    regDesde,
    regHasta,
    regAcreedorId,
    adminData.lastSyncedAt,
    adminData.acreedores,
    adminData.deudas,
    adminData.pagos_deudas,
  ]);

  const filteredRegistroRows = enrichedRegistro.rows;
  const registroCurrencyTotals = enrichedRegistro.totals;

  const registroPeriodLabel = useMemo(() => {
    if (regFilterType === 'anio') return `Año ${regAnio}`;
    if (regFilterType === 'mes') return `${getMonthName(regMes)} ${regAnio}`;
    return `${formatDateES(regDesde)} – ${formatDateES(regHasta)}`;
  }, [regFilterType, regAnio, regMes, regDesde, regHasta]);

  // ============================================================================
  // DOCUMENTOS IMPRIMIBLES & EXCEL (#11, #12, #13)
  // ============================================================================

  const buildNormalLoanReceiptDoc = useCallback(
    (params: {
      acreedor?: Acreedor | null;
      fecha: string;
      moneda: DeudaMoneda;
      tipoCambio: number;
      metodoPago: string;
      numeroRecibo?: string;
      saldoAnterior: number;
      importePagado: number;
      saldoRestante: number;
      detalleUsuario?: string;
      observacionUsuario?: string;
    }): PrintableDocument => {
      const {
        acreedor,
        fecha,
        moneda,
        tipoCambio,
        metodoPago,
        numeroRecibo,
        saldoAnterior,
        importePagado,
        saldoRestante,
        detalleUsuario,
        observacionUsuario,
      } = params;
      const cleanDetalle = cleanTechnicalNormalDetail(detalleUsuario);
      const cleanObs = cleanTechnicalNormalObservacion(observacionUsuario);
      const conceptoNormal = 'Pagado';
      const detalleCol =
        cleanDetalle && cleanDetalle.toLowerCase() !== conceptoNormal.toLowerCase()
          ? cleanDetalle
          : '—';
      const showExchange = moneda === 'USD' || (tipoCambio > 0 && tipoCambio !== 1);
      const equivBs =
        moneda === 'USD' ? calcUsdEquivalentBs(importePagado, tipoCambio) : importePagado;

      return {
        format: 'half-a4',
        title: 'RECIBO DE PAGO',
        receiptNumber: numeroRecibo?.trim() || undefined,
        date: formatDateES(fecha),
        receipt: {
          moduleSubtitle: 'Cuentas por pagar',
          receiptLayout: 'normal-loan',
          metaLines: [
            { label: 'Cliente', value: acreedor?.Nombre || '—' },
            { label: 'Método de pago', value: String(metodoPago || 'Efectivo') },
          ],
          detailRows: [],
          normalBalanceColumns: {
            fecha: formatDateES(fecha),
            concepto: conceptoNormal,
            detalle: detalleCol,
            saldoAnterior: formatReceiptCurrency(saldoAnterior, moneda),
            importePagado: formatReceiptCurrency(importePagado, moneda),
            saldoRestante: formatReceiptCurrency(saldoRestante, moneda),
          },
          totalLabel: 'TOTAL PAGADO',
          totalValue: formatReceiptCurrency(importePagado, moneda),
          exchangeLines: showExchange
            ? [
                { label: 'TC', value: formatExchangeRate(tipoCambio) },
                { label: 'Equiv. Bs', value: formatReceiptBs(equivBs) },
              ]
            : undefined,
        },
        notes: cleanObs || undefined,
        showSignature: true,
        signatureLeftLabel: 'Pagado por — Tienda Ibnias',
        signatureRightLabel: `Recibido conforme — ${acreedor?.Nombre || 'Cliente'}`,
      };
    },
    []
  );

  const buildPaymentReceiptDoc = useCallback(
    (pago: PagoDeuda, deuda?: Deuda | null, acreedor?: Acreedor | null): PrintableDocument => {
      const resolvedDeuda = deuda || adminData.deudas.find((d) => d.ID === pago.DeudaID);
      const resolvedAcreedorId = pago.AcreedorID || resolvedDeuda?.AcreedorID || '';
      const resolvedAcreedor = acreedor || acreedorById.get(resolvedAcreedorId);
      const isPlan =
        resolvedDeuda?.Modalidad === 'PLAN' ||
        pago.TipoPago === 'PROGRAMADO' ||
        pago.TipoPago === 'EXTRAORDINARIO';

      const matchedCuota = pago.CuotaID
        ? adminData.planes_pago.find((c) => c.ID === pago.CuotaID)
        : undefined;
      const parsedCuotaMatch = pago.Detalle?.match(/#(\d+)/);
      const cuotaNumero =
        matchedCuota?.NumeroCuota ??
        (parsedCuotaMatch ? Number(parsedCuotaMatch[1]) : undefined);

      const baseDeudaNombre = resolvedDeuda?.Detalle || 'Préstamo';
      const scheduledLabel =
        pago.TipoPago === 'PROGRAMADO'
          ? formatCuotaScheduledLabel(
              cuotaNumero,
              pago.FechaProgramada || matchedCuota?.FechaProgramada
            )
          : '';

      const isoProgramada = toCalendarISO(pago.FechaProgramada || matchedCuota?.FechaProgramada || '');
      const scheduledMonthIdx =
        isoProgramada && isoProgramada.length >= 7 ? Number(isoProgramada.slice(5, 7)) - 1 : -1;
      const scheduledMonth =
        pago.TipoPago === 'PROGRAMADO' && scheduledMonthIdx >= 0
          ? MONTH_NAMES_ES[scheduledMonthIdx] || ''
          : '';

      const showExchange =
        pago.Moneda === 'USD' || (Number(pago.TipoCambio) > 0 && Number(pago.TipoCambio) !== 1);
      const equivBs =
        Number(pago.ImporteBs) > 0
          ? Number(pago.ImporteBs)
          : calcUsdEquivalentBs(pago.ImportePago, pago.TipoCambio);

      const exchangeLines = showExchange
        ? [
            { label: 'TC', value: formatExchangeRate(pago.TipoCambio) },
            { label: 'Equiv. Bs', value: formatReceiptBs(equivBs) },
          ]
        : undefined;

      // #12 Rediseño exclusivo del recibo para préstamos con plan de pagos
      if (isPlan) {
        const manualDetalle = (pago.Detalle || '').trim();
        const lowerManual = manualDetalle.toLowerCase();
        const showManualDetalle =
          manualDetalle !== '' &&
          lowerManual !== 'pago de deuda' &&
          !/^pago cuota #\d+$/i.test(manualDetalle) &&
          !/^cuota\s*(n[°º]?\s*)?\d+/i.test(manualDetalle) &&
          lowerManual !== 'pago extraordinario' &&
          lowerManual !== scheduledMonth.toLowerCase() &&
          lowerManual !== baseDeudaNombre.toLowerCase() &&
          lowerManual !== (scheduledLabel || '').toLowerCase();

        const planMetaLines: PrintReceiptLineItem[] = [
          { label: 'Cliente', value: resolvedAcreedor?.Nombre || '—' },
          ...(pago.TipoPago === 'PROGRAMADO' && cuotaNumero
            ? [{ label: 'Cuota', value: `Nº ${cuotaNumero}` }]
            : pago.TipoPago === 'EXTRAORDINARIO'
              ? [{ label: 'Tipo', value: 'Pago extraordinario' }]
              : []),
          { label: 'Método de pago', value: String(pago.MetodoPago || '—') },
        ];

        const detalleParts: string[] = [];
        if (pago.TipoPago === 'PROGRAMADO' && scheduledMonth) {
          detalleParts.push(scheduledMonth);
        } else if (pago.TipoPago === 'EXTRAORDINARIO') {
          detalleParts.push('Pago extraordinario');
        }
        if (showManualDetalle) {
          detalleParts.push(manualDetalle);
        }
        const detallePlan = detalleParts.join(' — ') || '—';

        return {
          format: 'half-a4',
          title: 'RECIBO DE PAGO',
          receiptNumber: pago.NumeroRecibo?.trim() || undefined,
          date: formatDateES(pago.FechaReal),
          receipt: {
            moduleSubtitle: 'Cuentas por pagar',
            receiptLayout: 'plan-loan',
            metaLines: planMetaLines,
            detailRows: [],
            planBreakdownColumns: {
              fecha: formatDateES(pago.FechaReal),
              concepto: baseDeudaNombre,
              detalle: detallePlan,
              saldoAnterior: formatReceiptCurrency(pago.SaldoAnterior, pago.Moneda),
              interes: formatReceiptCurrency(pago.Interes, pago.Moneda),
              capital: formatReceiptCurrency(pago.Capital, pago.Moneda),
              saldoPendiente: formatReceiptCurrency(pago.SaldoRestante, pago.Moneda),
            },
            totalLabel: 'TOTAL PAGADO',
            totalValue: formatReceiptCurrency(pago.ImportePago, pago.Moneda),
            exchangeLines,
          },
          notes: cleanTechnicalImportNote(pago.Observacion) || undefined,
          showSignature: true,
          signatureLeftLabel: 'Pagado por — Tienda Ibnias',
          signatureRightLabel: `Recibido conforme — ${resolvedAcreedor?.Nombre || 'Cliente'}`,
        };
      }

      // Deudas normales: nuevo diseño limpio con saldo acumulado cronológico
      const snapshot = getNormalPaymentReceiptSnapshot({
        acreedorId: resolvedAcreedorId,
        moneda: pago.Moneda,
        deudas: adminData.deudas,
        pagos: adminData.pagos_deudas,
        pagoId: pago.ID,
        grupoPagoId: pago.GrupoPagoID,
      });

      if (snapshot) {
        return buildNormalLoanReceiptDoc({
          acreedor: resolvedAcreedor,
          fecha: snapshot.fecha,
          moneda: snapshot.moneda,
          tipoCambio: snapshot.tipoCambio,
          metodoPago: snapshot.metodoPago,
          numeroRecibo: snapshot.numeroRecibo || pago.NumeroRecibo,
          saldoAnterior: snapshot.saldoAnterior,
          importePagado: snapshot.importePagado,
          saldoRestante: snapshot.saldoRestante,
          detalleUsuario: snapshot.detalleUsuario,
          observacionUsuario: snapshot.observacionUsuario,
        });
      }

      const fallbackSaldoAnt = Number(pago.SaldoAnterior) || 0;
      const fallbackImp = Number(pago.ImportePago) || 0;
      const fallbackSaldoRes =
        pago.SaldoRestante !== undefined && pago.SaldoRestante !== null
          ? Number(pago.SaldoRestante)
          : round2(fallbackSaldoAnt - fallbackImp);

      return buildNormalLoanReceiptDoc({
        acreedor: resolvedAcreedor,
        fecha: pago.FechaReal,
        moneda: pago.Moneda,
        tipoCambio: Number(pago.TipoCambio) || 1,
        metodoPago: String(pago.MetodoPago || 'Efectivo'),
        numeroRecibo: pago.NumeroRecibo,
        saldoAnterior: fallbackSaldoAnt,
        importePagado: fallbackImp,
        saldoRestante: fallbackSaldoRes,
        detalleUsuario: pago.Detalle,
        observacionUsuario: pago.Observacion,
      });
    },
    [adminData.deudas, adminData.pagos_deudas, adminData.planes_pago, acreedorById, buildNormalLoanReceiptDoc]
  );

  const buildAccumulatedPaymentReceiptDoc = useCallback(
    (group: GroupedPagoItem, acreedor?: Acreedor | null): PrintableDocument => {
      const resolvedAcreedorId =
        acreedor?.ID ||
        group.primaryPago.AcreedorID ||
        adminData.deudas.find((d) => d.ID === group.primaryPago.DeudaID)?.AcreedorID ||
        '';
      const resolvedAcreedor = acreedor || acreedorById.get(resolvedAcreedorId);

      const snapshot = getNormalPaymentReceiptSnapshot({
        acreedorId: resolvedAcreedorId,
        moneda: group.moneda,
        deudas: adminData.deudas,
        pagos: adminData.pagos_deudas,
        pagoId: group.primaryPago.ID,
        grupoPagoId: group.grupoPagoId,
      });

      const sharedReceiptNumber =
        snapshot?.numeroRecibo ||
        group.primaryPago.NumeroRecibo?.trim() ||
        group.pagos.find((item) => item.NumeroRecibo?.trim())?.NumeroRecibo?.trim() ||
        undefined;

      if (snapshot) {
        return buildNormalLoanReceiptDoc({
          acreedor: resolvedAcreedor,
          fecha: snapshot.fecha,
          moneda: snapshot.moneda,
          tipoCambio: snapshot.tipoCambio,
          metodoPago: snapshot.metodoPago,
          numeroRecibo: sharedReceiptNumber,
          saldoAnterior: snapshot.saldoAnterior,
          importePagado: snapshot.importePagado,
          saldoRestante: snapshot.saldoRestante,
          detalleUsuario: snapshot.detalleUsuario,
          observacionUsuario: snapshot.observacionUsuario,
        });
      }

      return buildNormalLoanReceiptDoc({
        acreedor: resolvedAcreedor,
        fecha: group.fechaReal,
        moneda: group.moneda,
        tipoCambio: group.tipoCambio,
        metodoPago: group.metodoPago || 'Efectivo',
        numeroRecibo: sharedReceiptNumber,
        saldoAnterior: group.saldoAnteriorTotal,
        importePagado: group.totalImporte,
        saldoRestante: group.saldoRestanteTotal,
        detalleUsuario: resolveCleanPaymentDetail(group.pagos),
        observacionUsuario: group.primaryPago.Observacion,
      });
    },
    [adminData.deudas, adminData.pagos_deudas, acreedorById, buildNormalLoanReceiptDoc]
  );

  const resolveExtractoPeriodBounds = useCallback(
    (
      periodType: 'todo' | 'anio' | 'mes' | 'rango',
      anio: number,
      mes: number,
      desde: string,
      hasta: string
    ): { desde?: string; hasta?: string; label?: string } => {
      if (periodType === 'anio') {
        return {
          desde: `${anio}-01-01`,
          hasta: `${anio}-12-31`,
          label: `Año ${anio}`,
        };
      }
      if (periodType === 'mes') {
        const lastDay = getDaysInMonth(anio, mes);
        const mm = String(mes).padStart(2, '0');
        return {
          desde: `${anio}-${mm}-01`,
          hasta: `${anio}-${mm}-${String(lastDay).padStart(2, '0')}`,
          label: `${getMonthName(mes)} ${anio}`,
        };
      }
      if (periodType === 'rango') {
        return {
          desde: desde || undefined,
          hasta: hasta || undefined,
          label:
            desde && hasta
              ? `${formatDateES(desde)} – ${formatDateES(hasta)}`
              : undefined,
        };
      }
      return {};
    },
    []
  );

  const buildAcreedorExtractoDoc = (
    acreedor: Acreedor,
    explicitMoneda?: DeudaMoneda,
    bounds?: { desde?: string; hasta?: string; label?: string }
  ): PrintableDocument => {
    const summary = clientSummaries.get(acreedor.ID);
    const targetMoneda: DeudaMoneda =
      explicitMoneda ||
      (summary?.hasNormalUsd && !summary?.hasNormalBs ? 'USD' : acreedorExtractoMoneda);

    const ledger = buildNormalClientLedger({
      acreedorId: acreedor.ID,
      moneda: targetMoneda,
      deudas: adminData.deudas,
      pagos: adminData.pagos_deudas,
      desde: bounds?.desde,
      hasta: bounds?.hasta,
    });

    const isAdvance = ledger.saldoFinal < -0.004;
    const tableRows: string[][] = [];
    if (ledger.hasPriorMovements && Math.abs(ledger.saldoAnterior) > 0.004) {
      tableRows.push([
        bounds?.desde ? formatDateES(bounds.desde) : '—',
        'Saldo anterior',
        '—',
        '—',
        formatCurrency(ledger.saldoAnterior, targetMoneda),
      ]);
    }
    ledger.rows.forEach((row) => {
      tableRows.push([
        formatDateES(row.fecha),
        row.detalle,
        row.prestamo !== null ? formatCurrency(row.prestamo, targetMoneda) : '—',
        row.devolucion !== null ? formatCurrency(row.devolucion, targetMoneda) : '—',
        formatCurrency(row.saldo, targetMoneda),
      ]);
    });

    return {
      format: 'a4',
      title: 'Extracto de Cliente',
      subtitle: `${targetMoneda === 'USD' ? 'Cuenta en USD ($)' : 'Cuenta en Bs'}${
        bounds?.label ? ` · ${bounds.label}` : ''
      }`,
      recipientLabel: 'Cliente',
      recipientName: acreedor.Nombre,
      summaryItems: [
        {
          label: 'Total préstamos',
          value: formatCurrency(ledger.totalPrestamos, targetMoneda),
        },
        {
          label: 'Total devoluciones',
          value: formatCurrency(ledger.totalDevoluciones, targetMoneda),
        },
        {
          label: isAdvance ? 'Saldo a favor' : 'Saldo pendiente',
          value: formatCurrency(ledger.saldoFinal, targetMoneda),
          highlight: ledger.saldoFinal > 0.004,
        },
      ],
      tables: [
        {
          tableStyle: 'accounting',
          columns: [
            { label: 'Fecha' },
            { label: 'Detalle' },
            { label: 'Préstamo', align: 'right' },
            { label: 'Devolución', align: 'right' },
            { label: 'Saldo', align: 'right' },
          ],
          rows: tableRows,
          totalsRow: [
            'TOTALES',
            '',
            formatCurrency(ledger.totalPrestamos, targetMoneda),
            formatCurrency(ledger.totalDevoluciones, targetMoneda),
            formatCurrency(ledger.saldoFinal, targetMoneda),
          ],
          emptyMessage: 'Sin movimientos en esta moneda o periodo.',
        },
      ],
      notes: cleanTechnicalImportNote(acreedor.Observacion) || undefined,
    };
  };

  const handlePrintAcreedorExtracto = (
    acreedor: Acreedor,
    explicitMoneda?: DeudaMoneda,
    bounds?: { desde?: string; hasta?: string; label?: string }
  ) => {
    onPrintDocument(buildAcreedorExtractoDoc(acreedor, explicitMoneda, bounds));
  };

  const handleExportAcreedorExtractoExcel = (
    acreedor: Acreedor,
    explicitMoneda?: DeudaMoneda,
    bounds?: { desde?: string; hasta?: string; label?: string }
  ) => {
    const summary = clientSummaries.get(acreedor.ID);
    const targetMoneda: DeudaMoneda =
      explicitMoneda ||
      (summary?.hasNormalUsd && !summary?.hasNormalBs ? 'USD' : acreedorExtractoMoneda);

    const ledger = buildNormalClientLedger({
      acreedorId: acreedor.ID,
      moneda: targetMoneda,
      deudas: adminData.deudas,
      pagos: adminData.pagos_deudas,
      desde: bounds?.desde,
      hasta: bounds?.hasta,
    });

    const excelRows: (string | number)[][] = [];
    if (ledger.hasPriorMovements && Math.abs(ledger.saldoAnterior) > 0.004) {
      excelRows.push([
        bounds?.desde ? formatDateES(bounds.desde) : '',
        'Saldo anterior',
        '',
        '',
        ledger.saldoAnterior,
      ]);
    }
    ledger.rows.forEach((r) => {
      excelRows.push([
        formatDateES(r.fecha),
        r.detalle,
        r.prestamo ?? '',
        r.devolucion ?? '',
        r.saldo,
      ]);
    });

    exportToExcel(`extracto_${acreedor.Nombre.replace(/\s+/g, '_').toLowerCase()}_${targetMoneda.toLowerCase()}`, [
      {
        name: `Extracto ${targetMoneda}`,
        title: `TIENDA IBNIAS — Extracto de Cliente: ${acreedor.Nombre} (${targetMoneda})${
          bounds?.label ? ` · ${bounds.label}` : ''
        }`,
        columns: [
          { header: 'Fecha' },
          { header: 'Detalle' },
          { header: 'Préstamo', align: 'right', type: 'number' },
          { header: 'Devolución', align: 'right', type: 'number' },
          { header: 'Saldo', align: 'right', type: 'number' },
        ],
        rows: excelRows,
        totalsRow: [
          'TOTALES',
          '',
          ledger.totalPrestamos,
          ledger.totalDevoluciones,
          ledger.saldoFinal,
        ],
      },
    ]);
  };

  const buildDeudaExtractoDoc = (
    deuda: Deuda,
    mode: 'reales' | 'completo' = extractoMode
  ): PrintableDocument => {
    const acreedor = acreedorById.get(deuda.AcreedorID);
    const extracto = buildDeudaExtracto({
      deuda,
      pagos: adminData.pagos_deudas,
      cuotas: adminData.planes_pago,
      mode,
      todayISO,
    });

    const usePlanTotals = extracto.mode === 'completo' && deuda.Modalidad === 'PLAN';
    const totalPagoDisplay = usePlanTotals ? extracto.totalPagadoPlan : extracto.totalPagadoReal;
    const totalInteresDisplay = usePlanTotals ? extracto.totalInteresPlan : extracto.totalInteresReal;
    const totalCapitalDisplay = usePlanTotals ? extracto.totalCapitalPlan : extracto.totalCapitalReal;
    const totalSaldoDisplay = usePlanTotals ? extracto.saldoFinalProyectado : extracto.saldoActual;

    return {
      format: 'a4',
      title: 'Extracto de Préstamo',
      subtitle: `${cleanTechnicalNormalDetail(deuda.Detalle) || (deuda.Modalidad === 'PLAN' ? 'Plan de pago' : 'Préstamo')} · ${deuda.Modalidad === 'PLAN' ? 'Plan de pago' : 'Préstamo normal'} · ${
        mode === 'completo' ? 'Plan completo' : 'Movimientos reales'
      }`,
      recipientLabel: 'Cliente',
      recipientName: acreedor?.Nombre || '—',
      summaryItems: [
        { label: 'Capital inicial', value: formatCurrency(extracto.totalCredito, deuda.Moneda) },
        { label: 'Capital pagado', value: formatCurrency(extracto.totalCapitalReal, deuda.Moneda) },
        { label: 'Intereses pagados', value: formatCurrency(extracto.totalInteresReal, deuda.Moneda) },
        { label: 'Saldo actual', value: formatCurrency(extracto.saldoActual, deuda.Moneda), highlight: true },
      ],
      tables: [
        {
          heading: mode === 'completo' ? 'Extracto — Movimientos reales y cuotas pendientes' : 'Extracto — Movimientos reales',
          tableStyle: 'accounting',
          columns: [
            { label: 'Fecha' },
            { label: 'Detalle' },
            { label: 'Crédito', align: 'right' },
            { label: 'Pago', align: 'right' },
            { label: 'Interés', align: 'right' },
            { label: 'Capital', align: 'right' },
            { label: 'Saldo', align: 'right' },
            { label: 'Estado', align: 'center' },
          ],
          rows: extracto.rows.map((row) => [
            formatDateES(row.fecha),
            row.detalle,
            row.credito !== null ? formatCurrency(row.credito, deuda.Moneda) : '—',
            row.pago !== null ? formatCurrency(row.pago, deuda.Moneda) : '—',
            row.interes !== null ? formatCurrency(row.interes, deuda.Moneda) : '—',
            row.capital !== null ? formatCurrency(row.capital, deuda.Moneda) : '—',
            formatCurrency(row.saldo, deuda.Moneda),
            row.estado,
          ]),
          totalsRow: [
            extracto.totalsLabel,
            '',
            formatCurrency(extracto.totalCredito, deuda.Moneda),
            formatCurrency(totalPagoDisplay, deuda.Moneda),
            formatCurrency(totalInteresDisplay, deuda.Moneda),
            formatCurrency(totalCapitalDisplay, deuda.Moneda),
            formatCurrency(totalSaldoDisplay, deuda.Moneda),
            '',
          ],
        },
      ],
      notes: cleanTechnicalImportNote(deuda.Observacion) || undefined,
    };
  };

  const handlePrintDeudaExtracto = (deuda: Deuda, mode: 'reales' | 'completo' = extractoMode) => {
    onPrintDocument(buildDeudaExtractoDoc(deuda, mode));
  };

  const handleExportDeudaExtractoExcel = (deuda: Deuda, mode: 'reales' | 'completo' = extractoMode) => {
    const acreedor = acreedorById.get(deuda.AcreedorID);
    const extracto = buildDeudaExtracto({
      deuda,
      pagos: adminData.pagos_deudas,
      cuotas: adminData.planes_pago,
      mode,
      todayISO,
    });
    const usePlanTotals = extracto.mode === 'completo' && deuda.Modalidad === 'PLAN';
    const totalPagoExport = usePlanTotals ? extracto.totalPagadoPlan : extracto.totalPagadoReal;
    const totalInteresExport = usePlanTotals ? extracto.totalInteresPlan : extracto.totalInteresReal;
    const totalCapitalExport = usePlanTotals ? extracto.totalCapitalPlan : extracto.totalCapitalReal;
    const totalSaldoExport = usePlanTotals ? extracto.saldoFinalProyectado : extracto.saldoActual;

    exportToExcel(`extracto_${deuda.Detalle.replace(/\s+/g, '_').toLowerCase()}`, [
      {
        name: 'Extracto',
        title: `TIENDA IBNIAS — Extracto: ${acreedor?.Nombre || 'Cliente'} · ${deuda.Detalle} (${deuda.Moneda})`,
        columns: [
          { header: 'Fecha' },
          { header: 'Detalle' },
          { header: 'Crédito', align: 'right', type: 'number' },
          { header: 'Pago', align: 'right', type: 'number' },
          { header: 'Interés', align: 'right', type: 'number' },
          { header: 'Capital', align: 'right', type: 'number' },
          { header: 'Saldo', align: 'right', type: 'number' },
          { header: 'Estado' },
        ],
        rows: extracto.rows.map((r) => [
          formatDateES(r.fecha),
          r.detalle,
          r.credito ?? '',
          r.pago ?? '',
          r.interes ?? '',
          r.capital ?? '',
          r.saldo,
          r.estado,
        ]),
        totalsRow: [
          extracto.totalsLabel,
          '',
          extracto.totalCredito,
          totalPagoExport,
          totalInteresExport,
          totalCapitalExport,
          totalSaldoExport,
          '',
        ],
      },
    ]);
  };

  const buildPlanDoc = (deuda: Deuda): PrintableDocument => {
    const acreedor = acreedorById.get(deuda.AcreedorID);
    const cuotas = adminData.planes_pago
      .filter((c) => c.DeudaID === deuda.ID)
      .sort((a, b) => a.NumeroCuota - b.NumeroCuota);
    const saldo = saldoByDeudaId.get(deuda.ID) ?? 0;

    const totalCuotas = cuotas.reduce((s, c) => s + (Number(c.PagoPrevisto) || 0), 0);
    const totalInteres = cuotas.reduce((s, c) => s + (Number(c.InteresPrevisto) || 0), 0);
    const totalCapital = cuotas.reduce((s, c) => s + (Number(c.CapitalPrevisto) || 0), 0);
    const finalScheduledBalance =
      cuotas.length > 0 ? Number(cuotas[cuotas.length - 1].SaldoPrevisto) || 0 : 0;

    return {
      format: 'a4',
      title: 'Plan de Pagos',
      subtitle: `${cleanTechnicalNormalDetail(deuda.Detalle) || 'Plan de pagos'} · Tasa anual ${formatNumber(deuda.TasaAnual, 2)}%`,
      recipientLabel: 'Cliente',
      recipientName: acreedor?.Nombre || '—',
      summaryItems: [
        { label: 'Capital inicial', value: formatCurrency(deuda.CapitalInicial, deuda.Moneda) },
        { label: 'Saldo pendiente', value: formatCurrency(saldo, deuda.Moneda), highlight: true },
        { label: 'Cuota mensual', value: formatCurrency(deuda.CuotaMensual, deuda.Moneda) },
        { label: 'Fecha inicial', value: formatDateES(deuda.FechaInicial) },
      ],
      tables: [
        {
          heading: 'Cronograma de cuotas',
          columns: [
            { label: 'N°', align: 'center' },
            { label: 'Fecha programada' },
            { label: 'Saldo ant.', align: 'right' },
            { label: 'Cuota', align: 'right' },
            { label: 'Interés', align: 'right' },
            { label: 'Capital', align: 'right' },
            { label: 'Saldo restante', align: 'right' },
            { label: 'Estado', align: 'center' },
          ],
          rows: cuotas.map((c) => [
            String(c.NumeroCuota),
            formatDateES(c.FechaProgramada),
            formatCurrency(c.SaldoAnterior, deuda.Moneda),
            formatCurrency(c.PagoPrevisto, deuda.Moneda),
            formatCurrency(c.InteresPrevisto, deuda.Moneda),
            formatCurrency(c.CapitalPrevisto, deuda.Moneda),
            formatCurrency(c.SaldoPrevisto, deuda.Moneda),
            c.Estado === 'PAGADA' ? 'Pagada' : 'Pendiente',
          ]),
          totalsRow: [
            'TOTAL',
            `${cuotas.length} cuotas`,
            '',
            formatCurrency(totalCuotas, deuda.Moneda),
            formatCurrency(totalInteres, deuda.Moneda),
            formatCurrency(totalCapital, deuda.Moneda),
            formatCurrency(finalScheduledBalance, deuda.Moneda),
            '',
          ],
        },
      ],
    };
  };

  const handlePrintPlan = (deuda: Deuda) => {
    onPrintDocument(buildPlanDoc(deuda));
  };

  const handleExportPlanExcel = (deuda: Deuda) => {
    const acreedor = acreedorById.get(deuda.AcreedorID);
    const cuotas = adminData.planes_pago
      .filter((c) => c.DeudaID === deuda.ID)
      .sort((a, b) => a.NumeroCuota - b.NumeroCuota);

    const totalCuotas =
      Math.round(cuotas.reduce((s, c) => s + (Number(c.PagoPrevisto) || 0), 0) * 100) / 100;
    const totalInteres =
      Math.round(cuotas.reduce((s, c) => s + (Number(c.InteresPrevisto) || 0), 0) * 100) / 100;
    const totalCapital =
      Math.round(cuotas.reduce((s, c) => s + (Number(c.CapitalPrevisto) || 0), 0) * 100) / 100;
    const finalScheduledBalance =
      cuotas.length > 0
        ? Math.round((Number(cuotas[cuotas.length - 1].SaldoPrevisto) || 0) * 100) / 100
        : 0;

    exportToExcel(`cronograma_${deuda.Detalle.replace(/\s+/g, '_').toLowerCase()}`, [
      {
        name: 'Cronograma',
        title: `TIENDA IBNIAS — Cronograma: ${deuda.Detalle} (${acreedor?.Nombre || 'Cliente'}) · Moneda ${deuda.Moneda}`,
        columns: [
          { header: 'N°', align: 'center', type: 'number' },
          { header: 'Fecha programada' },
          { header: 'Cuota', align: 'right', type: 'number' },
          { header: 'Interés', align: 'right', type: 'number' },
          { header: 'Capital', align: 'right', type: 'number' },
          { header: 'Saldo restante', align: 'right', type: 'number' },
          { header: 'Estado' },
        ],
        rows: cuotas.map((c) => [
          c.NumeroCuota,
          formatDateES(c.FechaProgramada),
          Number(c.PagoPrevisto) || 0,
          Number(c.InteresPrevisto) || 0,
          Number(c.CapitalPrevisto) || 0,
          Number(c.SaldoPrevisto) || 0,
          c.Estado === 'PAGADA' ? 'Pagada' : 'Pendiente',
        ]),
        totalsRow: [
          'TOTAL',
          `${cuotas.length} cuotas`,
          totalCuotas,
          totalInteres,
          totalCapital,
          finalScheduledBalance,
          '',
        ],
      },
    ]);
  };

  const buildRegistroGeneralDoc = (): PrintableDocument => {
    const acrName = regAcreedorId ? acreedorById.get(regAcreedorId)?.Nombre : undefined;
    return {
      format: 'a4',
      title: 'Registro General — Cuentas por Pagar',
      subtitle: `${registroPeriodLabel}${acrName ? ` · ${acrName}` : ''}${regMetodo ? ` · ${regMetodo}` : ''}`,
      summaryItems: [
        { label: 'Préstamos Bs', value: formatBs(registroCurrencyTotals.prestamosBs) },
        { label: 'Devoluciones Bs', value: formatBs(registroCurrencyTotals.devolucionesBs) },
        { label: 'Préstamos USD', value: formatUsd(registroCurrencyTotals.prestamosUsd) },
        { label: 'Devoluciones USD', value: formatUsd(registroCurrencyTotals.devolucionesUsd), highlight: true },
      ],
      tables: [
        {
          columns: [
            { label: 'Fecha' },
            { label: 'Nombre' },
            { label: 'Detalle' },
            { label: 'Método' },
            { label: 'Préstamo', align: 'right' },
            { label: 'Devolución', align: 'right' },
            { label: 'TC', align: 'right' },
          ],
          rows: filteredRegistroRows.map((r) => [
            formatDateES(r.fecha),
            r.nombre,
            r.detalle,
            String(r.metodo || '—'),
            formatRegistroAmount(r.prestamoOriginal, r.moneda),
            formatRegistroAmount(r.devolucionOriginal, r.moneda),
            r.tc && r.tc !== 1 ? formatExchangeRate(r.tc) : '—',
          ]),
          totalsRow: [
            'TOTALES',
            '',
            `${filteredRegistroRows.length} mov.`,
            '',
            `Bs ${formatNumber(registroCurrencyTotals.prestamosBs)} / $ ${formatNumber(registroCurrencyTotals.prestamosUsd)}`,
            `Bs ${formatNumber(registroCurrencyTotals.devolucionesBs)} / $ ${formatNumber(registroCurrencyTotals.devolucionesUsd)}`,
            '',
          ],
        },
      ],
    };
  };

  const handlePrintRegistroGeneral = () => {
    onPrintDocument(buildRegistroGeneralDoc());
  };

  const handleExportRegistroExcel = () => {
    exportToExcel(`registro_cuentas_por_pagar_${regAnio}`, [
      {
        name: 'Registro General',
        title: `TIENDA IBNIAS — Registro General Cuentas por Pagar (${registroPeriodLabel})`,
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
        rows: filteredRegistroRows.map((r) => [
          formatDateES(r.fecha),
          r.nombre,
          r.detalle,
          String(r.metodo || ''),
          r.moneda,
          r.prestamoOriginal,
          r.devolucionOriginal,
          r.tc || 1,
        ]),
        totalsRow: [
          'TOTALES',
          '',
          `Préstamos Bs: ${formatBs(registroCurrencyTotals.prestamosBs)} | Préstamos USD: ${formatUsd(registroCurrencyTotals.prestamosUsd)}`,
          '',
          '',
          registroCurrencyTotals.prestamosBs,
          registroCurrencyTotals.devolucionesBs,
          `Dev. USD: ${formatUsd(registroCurrencyTotals.devolucionesUsd)}`,
        ],
      },
    ]);
  };

  // ============================================================================
  // HANDLERS: ACREEDORES, DEUDAS, PAGOS
  // ============================================================================

  const handleSelectClientExtractOption = useCallback((option: ClientExtractOption) => {
    setAcreedorExtractoSelectorOpen(false);
    if (option.kind === 'PLAN' && option.deuda) {
      skipNextDeudaExtractoResetRef.current = true;
      setDeudaPagosOpen(false);
      setExtractoMode('reales');
      setDeudaExtractoReturnToAcreedor(true);
      setSelectedDeudaId(option.deuda.ID);
      setDeudaExtractoOpen(true);
      scrollAdminToTop();
      return;
    }
    setAcreedorExtractoMoneda(option.moneda);
    setAcreedorExtractoOpen(true);
    scrollAdminToTop();
  }, []);

  const handleOpenAcreedorExtracto = useCallback(
    (acreedor: Acreedor) => {
      const plan = resolveClientExtractOptions({
        acreedorId: acreedor.ID,
        deudas: adminData.deudas,
        pagos: adminData.pagos_deudas,
        saldoByDeudaId,
      });
      if (plan.action === 'single-plan' && plan.singleOption) {
        handleSelectClientExtractOption(plan.singleOption);
        return;
      }
      if (plan.action === 'single-normal' && plan.singleOption) {
        handleSelectClientExtractOption(plan.singleOption);
        return;
      }
      if (plan.action === 'selector') {
        setAcreedorExtractoSelectorOpen(true);
        return;
      }
      setAcreedorExtractoMoneda('BS');
      setAcreedorExtractoOpen(true);
      scrollAdminToTop();
    },
    [adminData.deudas, adminData.pagos_deudas, saldoByDeudaId, handleSelectClientExtractOption]
  );

  const openNewAcreedor = () => {
    setEditingAcreedor(null);
    setAcreedorForm({ Nombre: '', Telefono: '', Observacion: '', Activo: true });
    setAcreedorError(null);
    setPendingVerify(null);
    setAcreedorModalOpen(true);
  };

  const openEditAcreedor = (acr: Acreedor) => {
    setEditingAcreedor(acr);
    setAcreedorForm({
      Nombre: acr.Nombre,
      Telefono: acr.Telefono || '',
      Observacion: cleanTechnicalImportNote(acr.Observacion),
      Activo: acr.Activo,
    });
    setAcreedorError(null);
    setPendingVerify(null);
    setAcreedorModalOpen(true);
  };

  const handleSaveAcreedor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (acreedorSaving || pendingVerify?.target === 'acreedor') return;
    const nombreTrim = acreedorForm.Nombre.trim();
    if (!nombreTrim) {
      setAcreedorError('Ingrese el nombre del cliente.');
      return;
    }
    const editingId = editingAcreedor?.ID;
    const prevCount = adminData.acreedores.length;

    const runVerification = async () => {
      setPendingVerify((prev) =>
        prev ? { ...prev, verifying: true } : prev
      );
      const verification = await verifyAdminWriteOutcome({
        token,
        adminKey,
        modules: ['acreedores'],
        check: (data) => {
          if (editingId) {
            return data.acreedores.some(
              (a) => a.ID === editingId && a.Nombre.trim() === nombreTrim
            );
          }
          return (
            data.acreedores.length > prevCount &&
            data.acreedores.some((a) => a.Nombre.trim().toLowerCase() === nombreTrim.toLowerCase())
          );
        },
      });
      if (verification.authInvalid) {
        setPendingVerify(null);
        setAcreedorModalOpen(false);
        onAdminAuthInvalid(verification.error);
        return;
      }
      if (verification.status === 'persisted') {
        setPendingVerify(null);
        onSuccessToast(editingId ? 'Cliente confirmado en el servidor.' : 'Cliente confirmado en el servidor.');
        setAcreedorModalOpen(false);
        return;
      }
      if (verification.status === 'not_persisted') {
        setPendingVerify(null);
        setAcreedorError('La operación no se guardó por tiempo de espera. Puede intentarlo nuevamente.');
        return;
      }
      setPendingVerify({
        target: 'acreedor',
        message: 'Aún no se pudo confirmar el estado con el servidor. Pulse «Verificar estado» antes de reenviar.',
        verifying: false,
        retryVerify: runVerification,
      });
    };

    setAcreedorSaving(true);
    setAcreedorError(null);
    setPendingVerify(null);
    try {
      const enteredObs = acreedorForm.Observacion.trim();
      const preservedObs =
        editingAcreedor &&
        !enteredObs &&
        isTechnicalImportNote(editingAcreedor.Observacion)
          ? editingAcreedor.Observacion || ''
          : enteredObs;
      const res = await adminAcreedoresGuardar(token, adminKey, {
        ...(editingId ? { ID: editingId } : {}),
        Nombre: nombreTrim,
        Telefono: acreedorForm.Telefono.trim(),
        Observacion: preservedObs,
        Activo: acreedorForm.Activo,
      });
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          setPendingVerify({
            target: 'acreedor',
            message: 'La respuesta tardó más de lo esperado. Verificando en el servidor...',
            verifying: true,
            retryVerify: runVerification,
          });
          await runVerification();
          return;
        }
        if (isAdminAuthError(res.error)) {
          onAdminAuthInvalid(res.error);
          return;
        }
        setAcreedorError(translateAdminError(res.error, 'No se pudo guardar el cliente.'));
        return;
      }
      onSuccessToast(editingId ? 'Cliente actualizado.' : 'Cliente registrado.');
      setAcreedorModalOpen(false);
      await onSyncModules(['acreedores']);
    } finally {
      setAcreedorSaving(false);
    }
  };

  const handleToggleAcreedorActivo = async (acr: Acreedor) => {
    const nextActivo = !acr.Activo;
    const res = await adminAcreedoresGuardar(token, adminKey, {
      ID: acr.ID,
      Nombre: acr.Nombre,
      Telefono: acr.Telefono,
      Observacion: acr.Observacion,
      Activo: nextActivo,
    });
    if (!res.success) {
      if (isAmbiguousWriteResponse(res)) {
        const verification = await verifyAdminWriteOutcome({
          token,
          adminKey,
          modules: ['acreedores'],
          check: (data) => data.acreedores.some((a) => a.ID === acr.ID && a.Activo === nextActivo),
        });
        if (verification.authInvalid) {
          onAdminAuthInvalid(verification.error);
          return;
        }
        if (verification.status === 'persisted') {
          onSuccessToast(nextActivo ? 'Cliente activado.' : 'Cliente desactivado.');
          return;
        }
        onErrorToast(
          verification.status === 'not_persisted'
            ? 'No se completó el cambio por tiempo de espera.'
            : 'Tiempo de espera agotado; sincronice para verificar el estado.'
        );
        return;
      }
      if (isAdminAuthError(res.error)) {
        onAdminAuthInvalid(res.error);
        return;
      }
      onErrorToast(translateAdminError(res.error, 'No se pudo cambiar el estado.'));
      return;
    }
    onSuccessToast(acr.Activo ? 'Cliente desactivado.' : 'Cliente activado.');
    await onSyncModules(['acreedores']);
  };

  const requestDeleteAcreedor = (acr: Acreedor) => {
    setConfirmState({
      title: 'Eliminar cliente',
      message: `¿Eliminar a «${acr.Nombre}»? Si tiene movimientos registrados, podrá desactivarlo para conservar el historial.`,
      confirmLabel: 'Eliminar',
      onConfirm: async () => {
        const res = await adminAcreedoresEliminar(token, adminKey, { ID: acr.ID });
        if (!res.success) {
          if (isAmbiguousWriteResponse(res)) {
            const verification = await verifyAdminWriteOutcome({
              token,
              adminKey,
              modules: ['acreedores'],
              check: (data) => !data.acreedores.some((a) => a.ID === acr.ID),
            });
            if (verification.authInvalid) {
              onAdminAuthInvalid(verification.error);
              return;
            }
            if (verification.status === 'persisted') {
              onSuccessToast('Cliente eliminado (confirmado).');
              if (selectedAcreedorId === acr.ID) setSelectedAcreedorId(null);
              return;
            }
            onErrorToast(
              verification.status === 'not_persisted'
                ? 'La eliminación no se completó por tiempo de espera.'
                : 'Tiempo de espera agotado al eliminar. Sincronice para verificar.'
            );
            return;
          }
          if (isAdminAuthError(res.error)) {
            onAdminAuthInvalid(res.error);
            return;
          }
          onErrorToast(translateAdminError(res.error, 'No se pudo eliminar el cliente.'));
          return;
        }
        onSuccessToast('Cliente eliminado.');
        if (selectedAcreedorId === acr.ID) setSelectedAcreedorId(null);
        await onSyncModules(['acreedores']);
      },
    });
  };

  const openNewDeuda = (preselectedAcreedorId?: string) => {
    setDeudaForm({
      AcreedorID: preselectedAcreedorId || '',
      FechaInicial: todayISO,
      Detalle: '',
      Modalidad: 'NORMAL',
      Moneda: 'BS',
      CapitalInicial: '',
      TipoCambioInicial: '1',
      TasaAnual: '',
      CuotaMensual: '',
      MetodoRecepcion: 'Efectivo',
      Observacion: '',
    });
    setDeudaError(null);
    setPendingVerify(null);
    setDeudaModalOpen(true);
  };

  const handleSaveDeuda = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deudaSaving || pendingVerify?.target === 'deuda') return;
    if (!deudaForm.AcreedorID) {
      setDeudaError('Seleccione un cliente.');
      return;
    }
    const detalleTrim = deudaForm.Detalle.trim();
    if (!detalleTrim) {
      setDeudaError('Ingrese el detalle del préstamo.');
      return;
    }
    const capital = parseInputNumber(deudaForm.CapitalInicial);
    if (!Number.isFinite(capital) || capital <= 0) {
      setDeudaError('Ingrese un importe válido mayor a cero.');
      return;
    }
    const tc = deudaForm.Moneda === 'BS' ? 1 : parseInputNumber(deudaForm.TipoCambioInicial);
    if (!Number.isFinite(tc) || tc <= 0) {
      setDeudaError('Ingrese un tipo de cambio válido.');
      return;
    }

    let tasaAnual: number | undefined;
    let cuotaMensual: number | undefined;
    if (deudaForm.Modalidad === 'PLAN') {
      tasaAnual = parseInputNumber(deudaForm.TasaAnual);
      cuotaMensual = parseInputNumber(deudaForm.CuotaMensual);
      if (!Number.isFinite(tasaAnual) || tasaAnual < 0) {
        setDeudaError('Ingrese una tasa anual válida.');
        return;
      }
      if (!Number.isFinite(cuotaMensual) || cuotaMensual <= 0) {
        setDeudaError('Ingrese una cuota mensual válida mayor a cero.');
        return;
      }
    }

    const prevCount = adminData.deudas.length;
    const expectedAcreedorId = deudaForm.AcreedorID;
    const expectedFecha = deudaForm.FechaInicial;
    const expectedMoneda = deudaForm.Moneda;

    const runVerification = async () => {
      setPendingVerify((prev) => (prev ? { ...prev, verifying: true } : prev));
      const verification = await verifyAdminWriteOutcome({
        token,
        adminKey,
        modules: ['deudas', 'planes_pago', 'pagos_deudas'],
        check: (data) =>
          data.deudas.length > prevCount &&
          data.deudas.some(
            (d) =>
              d.AcreedorID === expectedAcreedorId &&
              d.Moneda === expectedMoneda &&
              normalizeToISODate(d.FechaInicial) === expectedFecha &&
              Math.abs((Number(d.CapitalInicial) || 0) - capital) <= 0.01 &&
              d.Detalle.trim().toLowerCase() === detalleTrim.toLowerCase()
          ),
      });
      if (verification.authInvalid) {
        setPendingVerify(null);
        setDeudaModalOpen(false);
        onAdminAuthInvalid(verification.error);
        return;
      }
      if (verification.status === 'persisted') {
        setPendingVerify(null);
        onSuccessToast('Préstamo confirmado en el servidor.');
        setDeudaModalOpen(false);
        await onSyncModules(['deudas', 'planes_pago', 'pagos_deudas']);
        return;
      }
      if (verification.status === 'not_persisted') {
        setPendingVerify(null);
        setDeudaError('El préstamo no se registró por tiempo de espera. Puede enviarlo nuevamente.');
        return;
      }
      setPendingVerify({
        target: 'deuda',
        message: 'Aún no se pudo confirmar el préstamo en el servidor. Pulse «Verificar estado» antes de reenviar.',
        verifying: false,
        retryVerify: runVerification,
      });
    };

    setDeudaSaving(true);
    setDeudaError(null);
    setPendingVerify(null);
    try {
      const res = await adminDeudasCrear(token, adminKey, {
        AcreedorID: expectedAcreedorId,
        Modalidad: deudaForm.Modalidad,
        FechaInicial: expectedFecha,
        Detalle: detalleTrim,
        Moneda: expectedMoneda,
        CapitalInicial: capital,
        TipoCambioInicial: tc,
        ...(deudaForm.Modalidad === 'PLAN'
          ? { TasaAnual: tasaAnual, CuotaMensual: cuotaMensual }
          : {}),
        MetodoRecepcion: deudaForm.MetodoRecepcion,
        Observacion: '',
      });
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          setPendingVerify({
            target: 'deuda',
            message: 'La respuesta tardó más de lo esperado. Verificando si el préstamo ya se registró...',
            verifying: true,
            retryVerify: runVerification,
          });
          await runVerification();
          return;
        }
        if (isAdminAuthError(res.error)) {
          onAdminAuthInvalid(res.error);
          return;
        }
        setDeudaError(translateAdminError(res.error, 'No se pudo registrar la deuda.'));
        return;
      }
      onSuccessToast('Préstamo registrado.');
      setDeudaModalOpen(false);
      await onSyncModules(['deudas', 'planes_pago', 'pagos_deudas']);
    } finally {
      setDeudaSaving(false);
    }
  };

  const openEditDeuda = (deuda: Deuda) => {
    setEditingDeuda(deuda);
    setEditDeudaForm({
      AcreedorID: deuda.AcreedorID,
      FechaInicial: toCalendarISO(deuda.FechaInicial),
      CapitalInicial: formatNumber(deuda.CapitalInicial, 2),
      Moneda: deuda.Moneda,
      TipoCambioInicial:
        deuda.Moneda === 'USD'
          ? deuda.TipoCambioInicial > 0
            ? formatExchangeRate(deuda.TipoCambioInicial)
            : ''
          : '1',
      TasaAnual: formatNumber(deuda.TasaAnual, 2),
      CuotaMensual: formatNumber(deuda.CuotaMensual, 2),
      Detalle: cleanTechnicalNormalDetail(deuda.Detalle) || deuda.Detalle || '',
      Observacion: deuda.Observacion || '',
    });
    setEditDeudaError(null);
    setPendingVerify(null);
  };

  const handleSaveEditDeuda = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDeuda || editDeudaSaving || pendingVerify?.target === 'editDeuda') return;

    const detalle = editDeudaForm.Detalle.trim();
    const observacion = editingDeuda.Observacion || '';

    if (!detalle) {
      setEditDeudaError('Ingrese el detalle del préstamo.');
      return;
    }

    const parsedCuota =
      editingDeuda.Modalidad === 'PLAN' ? parseInputNumber(editDeudaForm.CuotaMensual) : 0;
    if (
      editingDeuda.Modalidad === 'PLAN' &&
      (!Number.isFinite(parsedCuota) || parsedCuota <= 0)
    ) {
      setEditDeudaError('Ingrese una cuota mensual válida mayor a cero.');
      return;
    }

    let payload: Parameters<typeof adminDeudasEditar>[2];
    const shouldUpdateCuotaSeparately =
      editDeudaHasPayments &&
      editingDeuda.Modalidad === 'PLAN' &&
      editingDeuda.Estado === 'ACTIVA' &&
      Math.abs(parsedCuota - (Number(editingDeuda.CuotaMensual) || 0)) > 0.005;

    if (editDeudaHasPayments) {
      payload = {
        DeudaID: editingDeuda.ID,
        Detalle: detalle,
        Observacion: observacion,
      };
    } else {
      if (!editDeudaForm.AcreedorID) {
        setEditDeudaError('Seleccione un cliente.');
        return;
      }
      const parsedFecha = parseCalendarDate(editDeudaForm.FechaInicial);
      const fechaISO = parsedFecha ? toCalendarISO(editDeudaForm.FechaInicial) : '';
      if (!fechaISO) {
        setEditDeudaError('Ingrese una fecha inicial válida.');
        return;
      }

      const capital = parseInputNumber(editDeudaForm.CapitalInicial);
      if (!Number.isFinite(capital) || capital <= 0) {
        setEditDeudaError('Ingrese un capital inicial válido mayor a cero.');
        return;
      }

      const tc =
        editDeudaForm.Moneda === 'BS' ? 1 : parseInputNumber(editDeudaForm.TipoCambioInicial);
      if (!Number.isFinite(tc) || tc <= 0) {
        setEditDeudaError('Ingrese un tipo de cambio inicial válido.');
        return;
      }

      let tasaAnual: number | undefined;
      if (editingDeuda.Modalidad === 'PLAN') {
        tasaAnual = parseInputNumber(editDeudaForm.TasaAnual);
        if (!Number.isFinite(tasaAnual) || tasaAnual < 0) {
          setEditDeudaError('Ingrese una tasa anual válida.');
          return;
        }
      }

      payload = {
        DeudaID: editingDeuda.ID,
        ...(editDeudaForm.AcreedorID !== editingDeuda.AcreedorID
          ? { AcreedorID: editDeudaForm.AcreedorID }
          : {}),
        FechaInicial: fechaISO,
        CapitalInicial: capital,
        Moneda: editDeudaForm.Moneda,
        TipoCambioInicial: tc,
        Detalle: detalle,
        Observacion: observacion,
        ...(editingDeuda.Modalidad === 'PLAN'
          ? { TasaAnual: tasaAnual, CuotaMensual: parsedCuota }
          : {}),
      };
    }

    const targetDeudaId = editingDeuda.ID;
    const isPlanTarget = editingDeuda.Modalidad === 'PLAN';

    const runVerification = async () => {
      setPendingVerify((prev) => (prev ? { ...prev, verifying: true } : prev));
      const verification = await verifyAdminWriteOutcome({
        token,
        adminKey,
        modules: ['deudas', 'planes_pago', 'pagos_deudas'],
        check: (data) =>
          data.deudas.some(
            (d) =>
              d.ID === targetDeudaId &&
              d.Detalle.trim() === detalle &&
              (!isPlanTarget ||
                Math.abs((Number(d.CuotaMensual) || 0) - parsedCuota) <= 0.01)
          ),
      });
      if (verification.authInvalid) {
        setPendingVerify(null);
        setEditingDeuda(null);
        onAdminAuthInvalid(verification.error);
        return;
      }
      if (verification.status === 'persisted') {
        setPendingVerify(null);
        setEditingDeuda(null);
        setRegistroReport(null);
        onSuccessToast('Préstamo actualizado (confirmado en servidor).');
        return;
      }
      if (verification.status === 'not_persisted') {
        setPendingVerify(null);
        setEditDeudaError('No se completó la actualización por tiempo de espera. Puede reintentar.');
        return;
      }
      setPendingVerify({
        target: 'editDeuda',
        message: 'Aún no se pudo confirmar el estado con el servidor. Pulse «Verificar estado» antes de reenviar.',
        verifying: false,
        retryVerify: runVerification,
      });
    };

    setEditDeudaSaving(true);
    setEditDeudaError(null);
    setPendingVerify(null);
    try {
      const res = await adminDeudasEditar(token, adminKey, payload);
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          setPendingVerify({
            target: 'editDeuda',
            message: 'La respuesta tardó más de lo esperado. Verificando actualización...',
            verifying: true,
            retryVerify: runVerification,
          });
          await runVerification();
          return;
        }
        if (isAdminAuthError(res.error)) {
          onAdminAuthInvalid(res.error);
          return;
        }
        setEditDeudaError(translateAdminError(res.error, 'No se pudo actualizar el préstamo.'));
        return;
      }

      if (shouldUpdateCuotaSeparately) {
        const cuotaRes = await adminDeudasCuota(token, adminKey, {
          DeudaID: targetDeudaId,
          CuotaMensual: parsedCuota,
        });
        if (!cuotaRes.success) {
          if (isAmbiguousWriteResponse(cuotaRes)) {
            setPendingVerify({
              target: 'editDeuda',
              message: 'Verificando actualización de cuota mensual...',
              verifying: true,
              retryVerify: runVerification,
            });
            await runVerification();
            return;
          }
          if (isAdminAuthError(cuotaRes.error)) {
            onAdminAuthInvalid(cuotaRes.error);
            return;
          }
          setEditDeudaError(
            translateAdminError(cuotaRes.error, 'No se pudo actualizar la cuota mensual.')
          );
          await onSyncModules(['deudas', 'planes_pago', 'pagos_deudas']);
          return;
        }
      }

      setEditingDeuda(null);
      setRegistroReport(null);
      await onSyncModules(['deudas', 'planes_pago', 'pagos_deudas']);
      onSuccessToast('Préstamo actualizado correctamente');
    } finally {
      setEditDeudaSaving(false);
    }
  };

  const requestDeleteDeuda = (deuda: Deuda) => {
    const hasPayments = adminData.pagos_deudas.some((p) => p.DeudaID === deuda.ID);
    if (hasPayments) {
      onErrorToast('No se puede eliminar un préstamo que ya tiene pagos registrados.');
      return;
    }
    const acreedorNombre = acreedorById.get(deuda.AcreedorID)?.Nombre || 'Cliente';
    setConfirmState({
      title: 'Eliminar préstamo',
      message: `¿Eliminar el préstamo «${deuda.Detalle}» de ${acreedorNombre} (${formatCurrency(deuda.CapitalInicial, deuda.Moneda)})? Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar',
      onConfirm: async () => {
        const res = await adminDeudasEliminar(token, adminKey, { DeudaID: deuda.ID });
        if (!res.success) {
          if (isAmbiguousWriteResponse(res)) {
            const verification = await verifyAdminWriteOutcome({
              token,
              adminKey,
              modules: ['deudas', 'planes_pago', 'pagos_deudas'],
              check: (data) => !data.deudas.some((d) => d.ID === deuda.ID),
            });
            if (verification.authInvalid) {
              onAdminAuthInvalid(verification.error);
              return;
            }
            if (verification.status === 'persisted') {
              setEditingDeuda(null);
              if (selectedDeudaId === deuda.ID) {
                setSelectedDeudaId(null);
                setDeudaPagosOpen(false);
                setDeudaExtractoOpen(false);
              }
              setRegistroReport(null);
              onSuccessToast('Préstamo eliminado (confirmado).');
              return;
            }
            onErrorToast(
              verification.status === 'not_persisted'
                ? 'La eliminación no se completó por tiempo de espera.'
                : 'Tiempo de espera agotado al eliminar. Sincronice para verificar.'
            );
            return;
          }
          if (isAdminAuthError(res.error)) {
            onAdminAuthInvalid(res.error);
            return;
          }
          onErrorToast(
            translateAdminError(res.error, 'No se pudo eliminar el préstamo.')
          );
          return;
        }
        setEditingDeuda(null);
        if (selectedDeudaId === deuda.ID) {
          setSelectedDeudaId(null);
          setDeudaPagosOpen(false);
          setDeudaExtractoOpen(false);
        }
        setRegistroReport(null);
        onSuccessToast('Préstamo eliminado correctamente.');
        await onSyncModules(['deudas', 'planes_pago', 'pagos_deudas']);
      },
    });
  };

  const resolveDefaultPaymentSelection = useCallback(
    (acreedorId: string, preferredDeuda?: Deuda | null) => {
      if (preferredDeuda && preferredDeuda.Modalidad === 'PLAN') {
        const nextCuota = getNextPendingCuota(preferredDeuda.ID);
        return {
          targetType: 'PLAN' as const,
          moneda: preferredDeuda.Moneda,
          deudaId: preferredDeuda.ID,
          cuotaId: nextCuota?.ID || '',
          mode: 'PROGRAMADO' as PaymentMode,
          tc:
            preferredDeuda.Moneda === 'USD'
              ? preferredDeuda.TipoCambioInicial
                ? formatExchangeRate(preferredDeuda.TipoCambioInicial)
                : ''
              : '1',
          importe: nextCuota ? formatNumber(nextCuota.PagoPrevisto) : '',
        };
      }

      if (!acreedorId) {
        return {
          targetType: 'NORMAL_ACCUM' as const,
          moneda: 'BS' as DeudaMoneda,
          deudaId: '',
          cuotaId: '',
          mode: 'ACUMULADO' as PaymentMode,
          tc: '1',
          importe: '',
        };
      }

      const summary = clientSummaries.get(acreedorId);
      const clientActivePlan = adminData.deudas.find(
        (d) =>
          d.AcreedorID === acreedorId &&
          d.Modalidad === 'PLAN' &&
          d.Estado === 'ACTIVA' &&
          (saldoByDeudaId.get(d.ID) ?? 0) > 0.004
      );
      const hasNormalHistory = Boolean(summary?.hasNormalBs || summary?.hasNormalUsd);

      if (!hasNormalHistory && clientActivePlan) {
        const nextCuota = getNextPendingCuota(clientActivePlan.ID);
        return {
          targetType: 'PLAN' as const,
          moneda: clientActivePlan.Moneda,
          deudaId: clientActivePlan.ID,
          cuotaId: nextCuota?.ID || '',
          mode: 'PROGRAMADO' as PaymentMode,
          tc:
            clientActivePlan.Moneda === 'USD'
              ? clientActivePlan.TipoCambioInicial
                ? formatExchangeRate(clientActivePlan.TipoCambioInicial)
                : ''
              : '1',
          importe: nextCuota ? formatNumber(nextCuota.PagoPrevisto) : '',
        };
      }

      const defaultMoneda: DeudaMoneda =
        preferredDeuda?.Moneda ||
        (summary?.hasNormalUsd && !summary?.hasNormalBs ? 'USD' : 'BS');
      const usdLoan =
        defaultMoneda === 'USD'
          ? adminData.deudas.find(
              (d) =>
                d.AcreedorID === acreedorId &&
                d.Modalidad === 'NORMAL' &&
                d.Moneda === 'USD'
            )
          : undefined;

      return {
        targetType: 'NORMAL_ACCUM' as const,
        moneda: defaultMoneda,
        deudaId: '',
        cuotaId: '',
        mode: 'ACUMULADO' as PaymentMode,
        tc:
          defaultMoneda === 'USD'
            ? usdLoan?.TipoCambioInicial
              ? formatExchangeRate(usdLoan.TipoCambioInicial)
              : ''
            : '1',
        importe: '',
      };
    },
    [adminData.deudas, clientSummaries, getNextPendingCuota, saldoByDeudaId]
  );

  const openPaymentModal = (options?: {
    acreedorId?: string;
    deuda?: Deuda;
    mode?: PaymentMode;
    moneda?: DeudaMoneda;
    prefillFullBalance?: boolean;
  }) => {
    const hasExplicitClientOrLoan = Boolean(options?.acreedorId || options?.deuda);
    const chosenAcreedorId = hasExplicitClientOrLoan
      ? options?.acreedorId || options?.deuda?.AcreedorID || ''
      : '';
    const resolved = resolveDefaultPaymentSelection(chosenAcreedorId, options?.deuda);
    const finalMoneda = options?.moneda || resolved.moneda;
    const finalMode =
      options?.deuda?.Modalidad === 'PLAN' && options?.mode
        ? options.mode
        : resolved.mode;

    let initialImporte = resolved.importe;
    if (resolved.targetType === 'NORMAL_ACCUM' && options?.prefillFullBalance && chosenAcreedorId) {
      const summary = clientSummaries.get(chosenAcreedorId);
      const bal = finalMoneda === 'USD' ? summary?.normalUsd ?? 0 : summary?.normalBs ?? 0;
      initialImporte = bal > 0.004 ? formatNumber(bal) : '';
    } else if (finalMode === 'EXTRAORDINARIO') {
      initialImporte = '';
    }

    setPagoMode(finalMode);
    setPagoForm({
      AcreedorID: chosenAcreedorId,
      TargetType: resolved.targetType,
      Moneda: finalMoneda,
      DeudaID: resolved.deudaId,
      CuotaID: resolved.cuotaId,
      FechaReal: todayISO,
      ImportePago: initialImporte,
      TipoCambio:
        finalMoneda === 'USD'
          ? resolved.tc
          : '1',
      MetodoPago: 'Efectivo',
      Detalle: '',
      Observacion: '',
    });
    setPagoError(null);
    setPendingVerify(null);
    setSavedPaymentReceiptDoc(null);
    setPagoModalOpen(true);
  };

  const handlePagoPlanDeudaChange = (newDeudaId: string) => {
    const deuda = adminData.deudas.find((d) => d.ID === newDeudaId);
    if (!deuda) {
      setPagoForm((prev) => ({ ...prev, DeudaID: '', CuotaID: '', ImportePago: '' }));
      return;
    }
    const nextCuota = getNextPendingCuota(deuda.ID);
    setPagoMode('PROGRAMADO');
    setPagoForm((prev) => ({
      ...prev,
      TargetType: 'PLAN',
      Moneda: deuda.Moneda,
      DeudaID: deuda.ID,
      CuotaID: nextCuota?.ID || '',
      ImportePago: nextCuota ? formatNumber(nextCuota.PagoPrevisto) : '',
      TipoCambio:
        deuda.Moneda === 'USD'
          ? deuda.TipoCambioInicial
            ? formatExchangeRate(deuda.TipoCambioInicial)
            : ''
          : '1',
    }));
  };

  const handleSavePago = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pagoSaving || pendingVerify?.target === 'pago') return;

    if (pagoForm.TargetType === 'NORMAL_ACCUM') {
      if (!pagoForm.AcreedorID) {
        setPagoError('Seleccione un cliente.');
        return;
      }
      const moneda = pagoForm.Moneda;
      const importe = parseInputNumber(pagoForm.ImportePago);
      if (!Number.isFinite(importe) || importe <= 0) {
        setPagoError('Ingrese un importe válido mayor a cero.');
        return;
      }
      const tc = moneda === 'BS' ? 1 : parseInputNumber(pagoForm.TipoCambio);
      if (!Number.isFinite(tc) || tc <= 0) {
        setPagoError('Ingrese un tipo de cambio válido.');
        return;
      }

      const prevSummary = clientSummaries.get(pagoForm.AcreedorID);
      const saldoAnteriorReal =
        moneda === 'USD' ? prevSummary?.normalUsd ?? 0 : prevSummary?.normalBs ?? 0;
      const saldoRestanteEsperado = round2(saldoAnteriorReal - importe);
      const prevPagoCount = adminData.pagos_deudas.length;
      const targetAcreedorId = pagoForm.AcreedorID;
      const targetFechaReal = pagoForm.FechaReal;
      const targetMetodo = pagoForm.MetodoPago;
      const targetDetalle = pagoForm.Detalle.trim();
      const targetObs = '';

      const buildAndShowNormalReceipt = (respObj: Record<string, unknown>) => {
        const syncedMem = getAdminMemoryData();
        const respPagos = Array.isArray(respObj.pagos)
          ? (respObj.pagos as PagoDeuda[])
          : [];
        const respSinglePago = respObj.pago as Partial<PagoDeuda> | undefined;
        const grupoId = String(
          respObj.GrupoPagoID || respPagos[0]?.GrupoPagoID || respSinglePago?.GrupoPagoID || ''
        );
        const singlePagoId = String(respSinglePago?.ID || respPagos[0]?.ID || '');
        const resolvedReceiptNumber = resolveBackendReceiptNumber({
          responseObj: respObj,
          responsePagos: respSinglePago ? [respSinglePago, ...respPagos] : respPagos,
          syncedPagos: syncedMem.pagos_deudas,
          pagoId: singlePagoId,
          grupoPagoId: grupoId,
        });

        const snapshot = getNormalPaymentReceiptSnapshot({
          acreedorId: targetAcreedorId,
          moneda,
          deudas: syncedMem.deudas,
          pagos: syncedMem.pagos_deudas,
          pagoId: singlePagoId || undefined,
          grupoPagoId: grupoId || undefined,
        });

        setSavedPaymentReceiptDoc(
          buildNormalLoanReceiptDoc({
            acreedor: acreedorById.get(targetAcreedorId),
            fecha: snapshot?.fecha || targetFechaReal,
            moneda,
            tipoCambio: snapshot?.tipoCambio || tc,
            metodoPago: snapshot?.metodoPago || targetMetodo,
            numeroRecibo: snapshot?.numeroRecibo || resolvedReceiptNumber,
            saldoAnterior: snapshot ? snapshot.saldoAnterior : saldoAnteriorReal,
            importePagado: snapshot ? snapshot.importePagado : importe,
            saldoRestante: snapshot ? snapshot.saldoRestante : saldoRestanteEsperado,
            detalleUsuario: snapshot?.detalleUsuario ?? targetDetalle,
            observacionUsuario: snapshot?.observacionUsuario ?? targetObs,
          })
        );
      };

      const runNormalVerify = async () => {
        setPendingVerify((prev) => (prev ? { ...prev, verifying: true } : prev));
        const verification = await verifyAdminWriteOutcome({
          token,
          adminKey,
          modules: ['deudas', 'planes_pago', 'pagos_deudas'],
          check: (data) =>
            data.pagos_deudas.length > prevPagoCount &&
            data.pagos_deudas.some(
              (p) =>
                p.AcreedorID === targetAcreedorId &&
                normalizeToISODate(p.FechaReal) === targetFechaReal &&
                p.MetodoPago === targetMetodo
            ),
        });
        if (verification.authInvalid) {
          setPendingVerify(null);
          setPagoModalOpen(false);
          onAdminAuthInvalid(verification.error);
          return;
        }
        if (verification.status === 'persisted') {
          setPendingVerify(null);
          onSuccessToast('Pago confirmado en el servidor.');
          const syncedMem = getAdminMemoryData();
          const matchedPago = syncedMem.pagos_deudas
            .slice()
            .reverse()
            .find(
              (p) =>
                p.AcreedorID === targetAcreedorId &&
                normalizeToISODate(p.FechaReal) === targetFechaReal &&
                p.MetodoPago === targetMetodo
            );
          buildAndShowNormalReceipt(matchedPago ? { pago: matchedPago } : {});
          return;
        }
        if (verification.status === 'not_persisted') {
          setPendingVerify(null);
          setPagoError('El pago no se completó por tiempo de espera. Puede enviarlo nuevamente.');
          return;
        }
        setPendingVerify({
          target: 'pago',
          message: 'Aún no se pudo confirmar el pago en el servidor. Pulse «Verificar estado» antes de reenviar.',
          verifying: false,
          retryVerify: runNormalVerify,
        });
      };

      setPagoSaving(true);
      setPagoError(null);
      setPendingVerify(null);
      try {
        const res = await adminDeudasPagarAcumulado(token, adminKey, {
          AcreedorID: targetAcreedorId,
          Moneda: moneda,
          FechaReal: targetFechaReal,
          ImportePago: importe,
          TipoCambio: tc,
          MetodoPago: targetMetodo,
          Detalle: targetDetalle,
          Observacion: targetObs,
        });
        if (!res.success) {
          if (isAmbiguousWriteResponse(res)) {
            setPendingVerify({
              target: 'pago',
              message: 'La respuesta tardó más de lo esperado. Verificando si el pago ya se registró...',
              verifying: true,
              retryVerify: runNormalVerify,
            });
            await runNormalVerify();
            return;
          }
          if (isAdminAuthError(res.error)) {
            onAdminAuthInvalid(res.error);
            return;
          }
          setPagoError(
            translateAdminError(res.error, 'No se pudo registrar el pago.')
          );
          return;
        }

        onSuccessToast('Pago registrado.');
        await onSyncModules(['deudas', 'planes_pago', 'pagos_deudas']);
        buildAndShowNormalReceipt((res.data || {}) as Record<string, unknown>);
      } finally {
        setPagoSaving(false);
      }
      return;
    }

    const deuda = adminData.deudas.find((d) => d.ID === pagoForm.DeudaID);
    if (!deuda) {
      setPagoError('Seleccione una deuda activa.');
      return;
    }
    const tc = deuda.Moneda === 'BS' ? 1 : parseInputNumber(pagoForm.TipoCambio);
    if (!Number.isFinite(tc) || tc <= 0) {
      setPagoError('Ingrese un tipo de cambio válido.');
      return;
    }
    const importe = parseInputNumber(pagoForm.ImportePago);
    if (
      pagoMode === 'EXTRAORDINARIO' &&
      (!Number.isFinite(importe) || importe <= 0)
    ) {
      setPagoError('Ingrese un importe válido mayor a cero.');
      return;
    }
    const nextCuota = deuda.Modalidad === 'PLAN' ? getNextPendingCuota(deuda.ID) : null;
    if (pagoMode === 'PROGRAMADO' && !nextCuota?.ID) {
      setPagoError('No existen cuotas pendientes.');
      return;
    }

    const prevPagoCount = adminData.pagos_deudas.length;
    const targetFechaReal = pagoForm.FechaReal;
    const targetMetodo = pagoForm.MetodoPago;
    const targetDetalle = pagoForm.Detalle.trim();
    const targetObs = '';
    const currentMode = pagoMode;

    const showPlanReceipt = (respObj: Record<string, unknown>) => {
      const pagoResp = (respObj.pago || respObj) as Partial<PagoDeuda>;
      const resolvedPagoId = String(pagoResp.ID || '');
      const resolvedReceiptNumber = resolveBackendReceiptNumber({
        responseObj: respObj,
        responsePagos: [pagoResp],
        syncedPagos: getAdminMemoryData().pagos_deudas,
        pagoId: resolvedPagoId,
      });
      const prevSaldo =
        pagoResp.SaldoAnterior !== undefined
          ? Number(pagoResp.SaldoAnterior)
          : (saldoByDeudaId.get(deuda.ID) ?? 0);
      const effectiveImporte =
        Number(pagoResp.ImportePago) ||
        (currentMode === 'PROGRAMADO' && nextCuota ? nextCuota.PagoPrevisto : importe);
      const effectiveInteres =
        pagoResp.Interes !== undefined
          ? Number(pagoResp.Interes)
          : (currentMode === 'PROGRAMADO' && nextCuota ? nextCuota.InteresPrevisto : 0);
      const effectiveCapital =
        pagoResp.Capital !== undefined
          ? Number(pagoResp.Capital)
          : (currentMode === 'PROGRAMADO' && nextCuota ? nextCuota.CapitalPrevisto : effectiveImporte);
      const effectiveSaldoRestante =
        pagoResp.SaldoRestante !== undefined
          ? Number(pagoResp.SaldoRestante)
          : Math.max(0, Math.round((prevSaldo - effectiveCapital) * 100) / 100);

      const syntheticPago: PagoDeuda = {
        ID: resolvedPagoId,
        DeudaID: deuda.ID,
        AcreedorID: deuda.AcreedorID,
        CuotaID: String(pagoResp.CuotaID || nextCuota?.ID || ''),
        TipoPago: currentMode,
        FechaReal: targetFechaReal,
        FechaProgramada: String(pagoResp.FechaProgramada || nextCuota?.FechaProgramada || ''),
        DiasInteres: Number(pagoResp.DiasInteres) || 0,
        NumeroRecibo: resolvedReceiptNumber,
        Detalle: targetDetalle,
        Moneda: deuda.Moneda,
        TipoCambio: tc,
        SaldoAnterior: prevSaldo,
        ImportePago: effectiveImporte,
        Interes: effectiveInteres,
        Capital: effectiveCapital,
        SaldoRestante: effectiveSaldoRestante,
        ImporteBs: Number(pagoResp.ImporteBs) || effectiveImporte * tc,
        InteresBs: Number(pagoResp.InteresBs) || effectiveInteres * tc,
        CapitalBs: Number(pagoResp.CapitalBs) || effectiveCapital * tc,
        MetodoPago: targetMetodo,
        Observacion: targetObs,
        CreadoEn: '',
        ActualizadoEn: '',
      };

      setSavedPaymentReceiptDoc(
        buildPaymentReceiptDoc(syntheticPago, deuda, acreedorById.get(deuda.AcreedorID))
      );
    };

    const runPlanVerify = async () => {
      setPendingVerify((prev) => (prev ? { ...prev, verifying: true } : prev));
      const verification = await verifyAdminWriteOutcome({
        token,
        adminKey,
        modules: ['deudas', 'planes_pago', 'pagos_deudas'],
        check: (data) =>
          data.pagos_deudas.length > prevPagoCount &&
          data.pagos_deudas.some(
            (p) =>
              p.DeudaID === deuda.ID &&
              normalizeToISODate(p.FechaReal) === targetFechaReal &&
              p.MetodoPago === targetMetodo
          ),
      });
      if (verification.authInvalid) {
        setPendingVerify(null);
        setPagoModalOpen(false);
        onAdminAuthInvalid(verification.error);
        return;
      }
      if (verification.status === 'persisted') {
        setPendingVerify(null);
        onSuccessToast('Pago confirmado en el servidor.');
        const matchedPago = getAdminMemoryData()
          .pagos_deudas.slice()
          .reverse()
          .find(
            (p) =>
              p.DeudaID === deuda.ID &&
              normalizeToISODate(p.FechaReal) === targetFechaReal &&
              p.MetodoPago === targetMetodo
          );
        showPlanReceipt(matchedPago ? { pago: matchedPago } : {});
        return;
      }
      if (verification.status === 'not_persisted') {
        setPendingVerify(null);
        setPagoError('El pago no se completó por tiempo de espera. Puede enviarlo nuevamente.');
        return;
      }
      setPendingVerify({
        target: 'pago',
        message: 'Aún no se pudo confirmar el pago en el servidor. Pulse «Verificar estado» antes de reenviar.',
        verifying: false,
        retryVerify: runPlanVerify,
      });
    };

    setPagoSaving(true);
    setPagoError(null);
    setPendingVerify(null);
    try {
      const res =
        currentMode === 'EXTRAORDINARIO'
          ? await adminDeudasExtra(token, adminKey, {
              DeudaID: deuda.ID,
              FechaReal: targetFechaReal,
              ImportePago: importe,
              TipoCambio: tc,
              MetodoPago: targetMetodo,
              Detalle: targetDetalle,
              Observacion: targetObs,
            })
          : await adminDeudasPagar(token, adminKey, {
              DeudaID: deuda.ID,
              CuotaID: nextCuota?.ID,
              FechaReal: targetFechaReal,
              TipoCambio: tc,
              MetodoPago: targetMetodo,
              Detalle: targetDetalle,
              Observacion: targetObs,
            });

      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          setPendingVerify({
            target: 'pago',
            message: 'La respuesta tardó más de lo esperado. Verificando si el pago ya se registró...',
            verifying: true,
            retryVerify: runPlanVerify,
          });
          await runPlanVerify();
          return;
        }
        if (isAdminAuthError(res.error)) {
          onAdminAuthInvalid(res.error);
          return;
        }
        setPagoError(translateAdminError(res.error, 'No se pudo registrar el pago.'));
        return;
      }

      onSuccessToast('Pago registrado.');
      await onSyncModules(['deudas', 'planes_pago', 'pagos_deudas']);
      showPlanReceipt((res.data || {}) as Record<string, unknown>);
    } finally {
      setPagoSaving(false);
    }
  };

  const isGroupNormalPago = useCallback(
    (group: GroupedPagoItem): boolean => {
      const linked = group.primaryPago.DeudaID
        ? adminData.deudas.find((d) => d.ID === group.primaryPago.DeudaID)
        : undefined;
      if (linked) return linked.Modalidad === 'NORMAL';
      return (
        group.primaryPago.TipoPago !== 'PROGRAMADO' &&
        group.primaryPago.TipoPago !== 'EXTRAORDINARIO'
      );
    },
    [adminData.deudas]
  );

  const openEditPagoGroup = (group: GroupedPagoItem) => {
    const p = group.primaryPago;
    const isNormalOp = isGroupNormalPago(group);
    setEditingPagoGroup(group);
    setEditPagoForm({
      FechaReal: normalizeToISODate(p.FechaReal),
      ImportePago: formatNumber(group.totalImporte),
      MetodoPago: (PAYMENT_METHODS.includes(p.MetodoPago as MetodoPago)
        ? p.MetodoPago
        : 'Efectivo') as MetodoPago,
      TipoCambio: p.TipoCambio ? formatExchangeRate(p.TipoCambio) : '1',
      Detalle: isNormalOp
        ? resolveCleanPaymentDetail(group.pagos)
        : cleanTechnicalNormalDetail(p.Detalle),
      Observacion: p.Observacion || '',
    });
    setEditPagoError(null);
    setPendingVerify(null);
  };

  const handleSaveEditPago = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPagoGroup || editPagoSaving || pendingVerify?.target === 'editPago') return;
    const p = editingPagoGroup.primaryPago;
    const tc = editingPagoGroup.moneda === 'BS' ? 1 : parseInputNumber(editPagoForm.TipoCambio);
    if (!Number.isFinite(tc) || tc <= 0) {
      setEditPagoError('Ingrese un tipo de cambio válido.');
      return;
    }

    const hasGroupId = Boolean(editingPagoGroup.grupoPagoId);
    const isNormalOp = isGroupNormalPago(editingPagoGroup);
    const canEditImporte = hasGroupId || isNormalOp;
    const parsedImporte = canEditImporte
      ? parseInputNumber(editPagoForm.ImportePago)
      : editingPagoGroup.totalImporte;
    if (canEditImporte && (!Number.isFinite(parsedImporte) || parsedImporte <= 0)) {
      setEditPagoError('Ingrese un importe válido mayor a cero.');
      return;
    }

    const targetFechaReal = editPagoForm.FechaReal;
    const targetMetodo = editPagoForm.MetodoPago;
    const targetPagoId = p.ID;

    const runVerification = async () => {
      setPendingVerify((prev) => (prev ? { ...prev, verifying: true } : prev));
      const verification = await verifyAdminWriteOutcome({
        token,
        adminKey,
        modules: ['deudas', 'planes_pago', 'pagos_deudas'],
        check: (data) =>
          data.pagos_deudas.some(
            (item) =>
              item.ID === targetPagoId &&
              normalizeToISODate(item.FechaReal) === targetFechaReal &&
              item.MetodoPago === targetMetodo
          ),
      });
      if (verification.authInvalid) {
        setPendingVerify(null);
        setEditingPagoGroup(null);
        onAdminAuthInvalid(verification.error);
        return;
      }
      if (verification.status === 'persisted') {
        setPendingVerify(null);
        onSuccessToast('Pago actualizado (confirmado en servidor).');
        setEditingPagoGroup(null);
        return;
      }
      if (verification.status === 'not_persisted') {
        setPendingVerify(null);
        setEditPagoError('No se completó la edición por tiempo de espera. Puede reintentar.');
        return;
      }
      setPendingVerify({
        target: 'editPago',
        message: 'Aún no se pudo confirmar el estado con el servidor. Pulse «Verificar estado» antes de reenviar.',
        verifying: false,
        retryVerify: runVerification,
      });
    };

    setEditPagoSaving(true);
    setEditPagoError(null);
    setPendingVerify(null);
    try {
      if (hasGroupId) {
        const res = await adminDeudasEditarPagoAcumulado(token, adminKey, {
          GrupoPagoID: editingPagoGroup.grupoPagoId!,
          FechaReal: targetFechaReal,
          ImportePago: parsedImporte,
          MetodoPago: targetMetodo,
          TipoCambio: tc,
          Detalle: editPagoForm.Detalle.trim(),
          Observacion: p.Observacion || '',
        });
        if (!res.success) {
          if (isAmbiguousWriteResponse(res)) {
            setPendingVerify({
              target: 'editPago',
              message: 'La respuesta tardó más de lo esperado. Verificando actualización del pago...',
              verifying: true,
              retryVerify: runVerification,
            });
            await runVerification();
            return;
          }
          if (isAdminAuthError(res.error)) {
            onAdminAuthInvalid(res.error);
            return;
          }
          setEditPagoError(translateAdminError(res.error, 'No se pudo actualizar el pago.'));
          return;
        }
      } else {
        if (isNormalOp && Math.abs(parsedImporte - editingPagoGroup.totalImporte) > 0.004) {
          const impRes = await adminDeudasModificarImporteNormal(token, adminKey, {
            ID: targetPagoId,
            ImportePago: parsedImporte,
          });
          if (!impRes.success) {
            if (isAmbiguousWriteResponse(impRes)) {
              setPendingVerify({
                target: 'editPago',
                message: 'Verificando actualización del importe del pago...',
                verifying: true,
                retryVerify: runVerification,
              });
              await runVerification();
              return;
            }
            if (isAdminAuthError(impRes.error)) {
              onAdminAuthInvalid(impRes.error);
              return;
            }
            setEditPagoError(
              translateAdminError(impRes.error, 'No se pudo actualizar el importe del pago.')
            );
            return;
          }
        }

        const res = await adminDeudasEditarPago(token, adminKey, {
          ID: targetPagoId,
          FechaReal: targetFechaReal,
          MetodoPago: targetMetodo,
          TipoCambio: tc,
          Detalle: editPagoForm.Detalle.trim(),
          Observacion: p.Observacion || '',
        });
        if (!res.success) {
          if (isAmbiguousWriteResponse(res)) {
            setPendingVerify({
              target: 'editPago',
              message: 'La respuesta tardó más de lo esperado. Verificando actualización del pago...',
              verifying: true,
              retryVerify: runVerification,
            });
            await runVerification();
            return;
          }
          if (isAdminAuthError(res.error)) {
            onAdminAuthInvalid(res.error);
            return;
          }
          setEditPagoError(translateAdminError(res.error, 'No se pudo actualizar el pago.'));
          return;
        }
      }

      onSuccessToast('Pago actualizado.');
      setEditingPagoGroup(null);
      await onSyncModules(['deudas', 'planes_pago', 'pagos_deudas']);
    } finally {
      setEditPagoSaving(false);
    }
  };

  const requestDeletePagoGroup = (group: GroupedPagoItem, isNormalDebt: boolean) => {
    const p = group.primaryPago;
    const hasGroupId = Boolean(group.grupoPagoId);

    setConfirmState({
      title: 'Eliminar pago',
      message: `¿Eliminar el pago de ${formatCurrency(group.totalImporte, group.moneda)} del ${formatDateES(group.fechaReal)}?`,
      confirmLabel: 'Eliminar',
      onConfirm: async () => {
        const res = hasGroupId
          ? await adminDeudasEliminarPagoAcumulado(token, adminKey, {
              GrupoPagoID: group.grupoPagoId!,
            })
          : isNormalDebt
            ? await adminDeudasEliminarPagoNormal(token, adminKey, { ID: p.ID })
            : await adminDeudasEliminarPago(token, adminKey, { ID: p.ID });
        if (!res.success) {
          if (isAmbiguousWriteResponse(res)) {
            const verification = await verifyAdminWriteOutcome({
              token,
              adminKey,
              modules: ['deudas', 'planes_pago', 'pagos_deudas'],
              check: (data) =>
                hasGroupId
                  ? !data.pagos_deudas.some((item) => item.GrupoPagoID === group.grupoPagoId)
                  : !data.pagos_deudas.some((item) => item.ID === p.ID),
            });
            if (verification.authInvalid) {
              onAdminAuthInvalid(verification.error);
              return;
            }
            if (verification.status === 'persisted') {
              onSuccessToast('Pago eliminado (confirmado).');
              return;
            }
            onErrorToast(
              verification.status === 'not_persisted'
                ? 'La eliminación del pago no se completó por tiempo de espera.'
                : 'Tiempo de espera agotado al eliminar el pago. Sincronice para verificar.'
            );
            return;
          }
          if (isAdminAuthError(res.error)) {
            onAdminAuthInvalid(res.error);
            return;
          }
          onErrorToast(translateAdminError(res.error, 'No se pudo eliminar el pago.'));
          return;
        }
        onSuccessToast('Pago eliminado.');
        await onSyncModules(['deudas', 'planes_pago', 'pagos_deudas']);
      },
    });
  };

  const executeConfirm = async () => {
    if (!confirmState || confirmLoading) return;
    setConfirmLoading(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } finally {
      setConfirmLoading(false);
    }
  };

  // ============================================================================
  // SUB-VIEWS: FICHA DE DEUDA / PLAN
  // ============================================================================

  const mobileHeaderHandlersRef = useRef({
    buildPlanDoc,
    handlePrintPlan,
    handleExportPlanExcel,
    buildDeudaExtractoDoc,
    handlePrintDeudaExtracto,
    handleExportDeudaExtractoExcel,
    openEditDeuda,
    openEditAcreedor,
    buildAcreedorExtractoDoc,
    handlePrintAcreedorExtracto,
    handleExportAcreedorExtractoExcel,
    buildRegistroGeneralDoc,
    handlePrintRegistroGeneral,
    handleExportRegistroExcel,
  });
  mobileHeaderHandlersRef.current = {
    buildPlanDoc,
    handlePrintPlan,
    handleExportPlanExcel,
    buildDeudaExtractoDoc,
    handlePrintDeudaExtracto,
    handleExportDeudaExtractoExcel,
    openEditDeuda,
    openEditAcreedor,
    buildAcreedorExtractoDoc,
    handlePrintAcreedorExtracto,
    handleExportAcreedorExtractoExcel,
    buildRegistroGeneralDoc,
    handlePrintRegistroGeneral,
    handleExportRegistroExcel,
  };

  const currentAcreedorExtractoBounds = useMemo(
    () =>
      resolveExtractoPeriodBounds(
        acreedorExtractoPeriodType,
        acreedorExtractoAnio,
        acreedorExtractoMes,
        acreedorExtractoDesde,
        acreedorExtractoHasta
      ),
    [
      resolveExtractoPeriodBounds,
      acreedorExtractoPeriodType,
      acreedorExtractoAnio,
      acreedorExtractoMes,
      acreedorExtractoDesde,
      acreedorExtractoHasta,
    ]
  );

  useEffect(() => {
    if (!onMobileHeaderChange) return;

    if (selectedDeuda && deudaPagosOpen) {
      const acreedor = acreedorById.get(selectedDeuda.AcreedorID);
      onMobileHeaderChange({
        title: 'Pagos registrados',
        subtitle: `${acreedor?.Nombre || 'Cliente'} · ${selectedDeuda.Detalle}`,
        onBack: () => {
          setDeudaPagosOpen(false);
          scrollAdminToTop();
        },
      });
    } else if (selectedDeuda && deudaExtractoOpen) {
      const acreedor = acreedorById.get(selectedDeuda.AcreedorID);
      const isPlan = selectedDeuda.Modalidad === 'PLAN';
      const currentMode = isPlan ? extractoMode : 'reales';
      onMobileHeaderChange({
        title: 'Extracto de préstamo',
        subtitle: `${acreedor?.Nombre || 'Cliente'} · ${cleanTechnicalNormalDetail(selectedDeuda.Detalle) || selectedDeuda.Detalle}`,
        onBack: handleCloseDeudaExtracto,
        rightActions: (
          <AdminShareMenuButton
            getDocument={() =>
              mobileHeaderHandlersRef.current.buildDeudaExtractoDoc(selectedDeuda, currentMode)
            }
            onPrint={() =>
              mobileHeaderHandlersRef.current.handlePrintDeudaExtracto(selectedDeuda, currentMode)
            }
            onExportExcel={() =>
              mobileHeaderHandlersRef.current.handleExportDeudaExtractoExcel(
                selectedDeuda,
                currentMode
              )
            }
          />
        ),
      });
    } else if (selectedDeuda) {
      const acreedor = acreedorById.get(selectedDeuda.AcreedorID);
      const isPlan = selectedDeuda.Modalidad === 'PLAN';
      onMobileHeaderChange({
        title: acreedor?.Nombre || selectedDeuda.Detalle,
        subtitle: `${selectedDeuda.Detalle} · ${isPlan ? 'Plan de pago' : 'Préstamo normal'}`,
        onBack: () => {
          setDeudaPagosOpen(false);
          setDeudaExtractoOpen(false);
          setSelectedDeudaId(null);
          scrollAdminToTop();
        },
        rightActions: (
          <>
            <button
              type="button"
              onClick={() => mobileHeaderHandlersRef.current.openEditDeuda(selectedDeuda)}
              data-edit-plan-btn={isPlan ? 'true' : undefined}
              className={
                isPlan
                  ? 'h-9 w-9 md:w-auto md:px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-black inline-flex items-center justify-center md:gap-1.5 cursor-pointer shrink-0 transition'
                  : 'h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center cursor-pointer shrink-0'
              }
              title={isPlan ? 'Editar plan de pago' : 'Editar préstamo'}
              aria-label={isPlan ? 'Editar plan de pago' : 'Editar préstamo'}
            >
              <Pencil className={`h-4 w-4 shrink-0 ${isPlan ? 'text-black' : 'text-slate-700'}`} />
              {isPlan && (
                <span className="hidden md:inline text-xs font-semibold text-black whitespace-nowrap">
                  Editar plan de pago
                </span>
              )}
            </button>
            <AdminShareMenuButton
              getDocument={() =>
                isPlan
                  ? mobileHeaderHandlersRef.current.buildPlanDoc(selectedDeuda)
                  : mobileHeaderHandlersRef.current.buildDeudaExtractoDoc(selectedDeuda)
              }
              onPrint={() =>
                isPlan
                  ? mobileHeaderHandlersRef.current.handlePrintPlan(selectedDeuda)
                  : mobileHeaderHandlersRef.current.handlePrintDeudaExtracto(selectedDeuda)
              }
              onExportExcel={() =>
                isPlan
                  ? mobileHeaderHandlersRef.current.handleExportPlanExcel(selectedDeuda)
                  : mobileHeaderHandlersRef.current.handleExportDeudaExtractoExcel(selectedDeuda)
              }
            />
          </>
        ),
      });
    } else if (selectedAcreedor && acreedorExtractoOpen) {
      onMobileHeaderChange({
        title: 'Extracto de cliente',
        subtitle: `${selectedAcreedor.Nombre} · Cuenta en ${
          acreedorExtractoMoneda === 'USD' ? 'USD' : 'Bs'
        }`,
        onBack: () => {
          setAcreedorExtractoOpen(false);
          scrollAdminToTop();
        },
        rightActions: (
          <AdminShareMenuButton
            getDocument={() =>
              mobileHeaderHandlersRef.current.buildAcreedorExtractoDoc(
                selectedAcreedor,
                acreedorExtractoMoneda,
                currentAcreedorExtractoBounds
              )
            }
            onPrint={() =>
              mobileHeaderHandlersRef.current.handlePrintAcreedorExtracto(
                selectedAcreedor,
                acreedorExtractoMoneda,
                currentAcreedorExtractoBounds
              )
            }
            onExportExcel={() =>
              mobileHeaderHandlersRef.current.handleExportAcreedorExtractoExcel(
                selectedAcreedor,
                acreedorExtractoMoneda,
                currentAcreedorExtractoBounds
              )
            }
          />
        ),
      });
    } else if (selectedAcreedor && acreedorPagosOpen) {
      onMobileHeaderChange({
        title: 'Pagos registrados',
        subtitle: `${selectedAcreedor.Nombre} · Préstamos normales`,
        onBack: () => {
          setAcreedorPagosOpen(false);
          scrollAdminToTop();
        },
      });
    } else if (selectedAcreedor) {
      const mobileExtractPlan = resolveClientExtractOptions({
        acreedorId: selectedAcreedor.ID,
        deudas: adminData.deudas,
        pagos: adminData.pagos_deudas,
        saldoByDeudaId,
      });
      const mobileSinglePlan =
        mobileExtractPlan.action === 'single-plan' ? mobileExtractPlan.singleOption?.deuda : undefined;
      const mobileSingleNormalMoneda =
        mobileExtractPlan.action === 'single-normal'
          ? mobileExtractPlan.singleOption?.moneda
          : undefined;
      const mobileHasPlans = mobileExtractPlan.options.some((o) => o.kind === 'PLAN');
      const mobileHasNormals = mobileExtractPlan.options.some((o) => o.kind === 'NORMAL');
      const mobileAccountTypeLabel =
        mobileHasPlans && mobileHasNormals
          ? 'Préstamos y planes'
          : mobileHasPlans
            ? 'Plan de pago'
            : 'Préstamos normales';

      onMobileHeaderChange({
        title: selectedAcreedor.Nombre,
        subtitle: `${selectedAcreedor.Activo ? 'Cliente activo' : 'Cliente inactivo'} · ${mobileAccountTypeLabel}`,
        onBack: () => {
          setAcreedorPagosOpen(false);
          setAcreedorExtractoOpen(false);
          setAcreedorExtractoSelectorOpen(false);
          setSelectedAcreedorId(null);
          scrollAdminToTop();
        },
        rightActions: (
          <>
            <button
              type="button"
              onClick={() => mobileHeaderHandlersRef.current.openEditAcreedor(selectedAcreedor)}
              className="h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
              title="Editar cliente"
              aria-label="Editar cliente"
            >
              <Pencil className="h-4 w-4 text-slate-700" />
            </button>
            <AdminShareMenuButton
              getDocument={() =>
                mobileSinglePlan
                  ? mobileHeaderHandlersRef.current.buildDeudaExtractoDoc(mobileSinglePlan, 'reales')
                  : mobileHeaderHandlersRef.current.buildAcreedorExtractoDoc(
                      selectedAcreedor,
                      mobileSingleNormalMoneda
                    )
              }
              onPrint={() =>
                mobileSinglePlan
                  ? mobileHeaderHandlersRef.current.handlePrintDeudaExtracto(mobileSinglePlan, 'reales')
                  : mobileHeaderHandlersRef.current.handlePrintAcreedorExtracto(
                      selectedAcreedor,
                      mobileSingleNormalMoneda
                    )
              }
              onExportExcel={() =>
                mobileSinglePlan
                  ? mobileHeaderHandlersRef.current.handleExportDeudaExtractoExcel(
                      mobileSinglePlan,
                      'reales'
                    )
                  : mobileHeaderHandlersRef.current.handleExportAcreedorExtractoExcel(
                      selectedAcreedor,
                      mobileSingleNormalMoneda
                    )
              }
            />
          </>
        ),
      });
    } else if (activeSection === 'acreedores') {
      onMobileHeaderChange({
        title: 'Clientes',
        onBack: () => {
          setActiveSection('home');
          scrollAdminToTop();
        },
      });
    } else if (activeSection === 'planes') {
      onMobileHeaderChange({
        title: 'Préstamos',
        onBack: () => {
          setActiveSection('home');
          scrollAdminToTop();
        },
      });
    } else if (activeSection === 'registro') {
      onMobileHeaderChange({
        title: 'Registro general',
        subtitle: registroPeriodLabel,
        onBack: () => {
          setActiveSection('home');
          scrollAdminToTop();
        },
        rightActions: (
          <AdminShareMenuButton
            disabled={registroLoading}
            getDocument={() => mobileHeaderHandlersRef.current.buildRegistroGeneralDoc()}
            onPrint={() => mobileHeaderHandlersRef.current.handlePrintRegistroGeneral()}
            onExportExcel={() => mobileHeaderHandlersRef.current.handleExportRegistroExcel()}
          />
        ),
      });
    } else {
      onMobileHeaderChange(null);
    }

    return () => {
      onMobileHeaderChange(null);
    };
  }, [
    onMobileHeaderChange,
    selectedDeuda,
    deudaPagosOpen,
    deudaExtractoOpen,
    handleCloseDeudaExtracto,
    extractoMode,
    selectedAcreedor,
    acreedorPagosOpen,
    acreedorExtractoOpen,
    acreedorExtractoMoneda,
    currentAcreedorExtractoBounds,
    acreedorById,
    adminData.deudas,
    adminData.pagos_deudas,
    saldoByDeudaId,
    activeSection,
    registroPeriodLabel,
    registroLoading,
  ]);

  const renderDeudaDetail = (deuda: Deuda) => {
    const acreedor = acreedorById.get(deuda.AcreedorID);
    const pagosDeuda = adminData.pagos_deudas
      .filter((p) => p.DeudaID === deuda.ID)
      .sort((a, b) => {
        const cmp = normalizeToISODate(a.FechaReal).localeCompare(normalizeToISODate(b.FechaReal));
        if (cmp !== 0) return cmp;
        return String(a.CreadoEn || a.ID).localeCompare(String(b.CreadoEn || b.ID));
      });
    const localGroupedPagos = groupPagosByGrupoId(pagosDeuda);
    const fullGroupsById = new Map<string, GroupedPagoItem>();
    groupPagosByGrupoId(adminData.pagos_deudas).forEach((g) => {
      if (g.grupoPagoId) fullGroupsById.set(g.grupoPagoId, g);
    });
    const groupedPagos = localGroupedPagos.map((localGroup) => {
      const fullGroup =
        localGroup.grupoPagoId && fullGroupsById.has(localGroup.grupoPagoId)
          ? fullGroupsById.get(localGroup.grupoPagoId)!
          : localGroup;
      return {
        localGroup,
        fullGroup,
      };
    });
    const saldo = saldoByDeudaId.get(deuda.ID) ?? 0;
    const isPlan = deuda.Modalidad === 'PLAN';
    const cuotas = isPlan
      ? adminData.planes_pago
          .filter((c) => c.DeudaID === deuda.ID)
          .sort((a, b) => a.NumeroCuota - b.NumeroCuota)
      : [];
    const cuotaById = new Map<string, PlanPagoCuota>();
    cuotas.forEach((c) => cuotaById.set(c.ID, c));

    const nextPendingCuota = isPlan ? getNextPendingCuota(deuda.ID) : null;
    const lastPlanPagoId =
      isPlan && pagosDeuda.length > 0 ? pagosDeuda[pagosDeuda.length - 1].ID : null;

    // Pantalla independiente: Pagos registrados (más reciente primero, agrupados por GrupoPagoID #7, #10)
    if (deudaPagosOpen) {
      return (
        <div className="space-y-3">
          <MobileSubScreenHeader
            title="Pagos registrados"
            subtitle={`${acreedor?.Nombre || 'Cliente'} · ${deuda.Detalle}`}
            onBack={() => {
              setDeudaPagosOpen(false);
              scrollAdminToTop();
            }}
          />

          <div className={ADMIN_CARD_CLASS + ' overflow-hidden'}>
            <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-white">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Historial ({groupedPagos.length})
              </span>
              <span className="text-xs font-semibold text-slate-500 tabular-nums whitespace-nowrap">
                Saldo actual: {formatCurrency(saldo, deuda.Moneda)}
              </span>
            </div>

            {groupedPagos.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Aún no se registraron pagos en esta deuda.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {groupedPagos.map(({ localGroup, fullGroup }) => {
                  const group = fullGroup;
                  const p = localGroup.primaryPago;
                  const canDelete =
                    !isPlan || localGroup.pagos.some((item) => item.ID === lastPlanPagoId);
                  const matchedCuota = p.CuotaID ? cuotaById.get(p.CuotaID) : undefined;
                  const parsedMatch = p.Detalle?.match(/#(\d+)/);
                  const cuotaNum =
                    matchedCuota?.NumeroCuota ??
                    (parsedMatch ? Number(parsedMatch[1]) : undefined);
                  const isNormalOp = !isPlan || isGroupNormalPago(group);
                  const tipoLabel = isPlan
                    ? p.TipoPago === 'PROGRAMADO'
                      ? formatCuotaScheduledLabel(
                          cuotaNum,
                          p.FechaProgramada || matchedCuota?.FechaProgramada
                        )
                      : 'Pago extraordinario'
                    : resolveCleanPaymentDetail(group.pagos) || 'Pago';
                  const displayObs = cleanTechnicalImportNote(p.Observacion);

                  return (
                    <div
                      key={group.key}
                      className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 hover:bg-slate-50/60"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-baseline justify-between gap-2 sm:justify-start">
                          <span className="text-xs font-bold text-slate-900">
                            {tipoLabel}
                          </span>
                          <span className="text-sm font-bold text-slate-950 tabular-nums whitespace-nowrap sm:hidden">
                            {formatCurrency(localGroup.totalImporte, group.moneda)}
                          </span>
                        </div>

                        <p className="text-xs text-slate-600 tabular-nums">
                          {formatDateES(group.fechaReal)} · {group.metodoPago || '—'}
                        </p>

                        {(isPlan || localGroup.totalInteres > 0) && (
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            Capital {formatCurrency(localGroup.totalCapital, group.moneda)} · Interés{' '}
                            {formatCurrency(localGroup.totalInteres, group.moneda)}
                          </p>
                        )}

                        {displayObs !== '' && (
                          <p className="text-[11px] text-slate-500 truncate">
                            {displayObs}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                        <span className="hidden sm:inline text-sm font-bold text-slate-950 tabular-nums whitespace-nowrap">
                          {formatCurrency(localGroup.totalImporte, group.moneda)}
                        </span>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onPrintDocument(
                                isNormalOp
                                  ? buildAccumulatedPaymentReceiptDoc(group, acreedor)
                                  : buildPaymentReceiptDoc(p, deuda, acreedor)
                              )
                            }
                            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            title="Ver o imprimir recibo"
                          >
                            <Receipt className="h-3.5 w-3.5 text-blue-600" />
                            <span>Recibo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditPagoGroup(group)}
                            className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center cursor-pointer"
                            title="Editar pago"
                          >
                            <Pencil className="h-3.5 w-3.5 text-slate-700" />
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => requestDeletePagoGroup(group, !isPlan)}
                              className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                              title="Anular pago"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      );
    }

    // Pantalla independiente: Extracto contable tradicional del préstamo (#11)
    if (deudaExtractoOpen) {
      const extracto = buildDeudaExtracto({
        deuda,
        pagos: adminData.pagos_deudas,
        cuotas,
        mode: isPlan ? extractoMode : 'reales',
        todayISO,
      });

      return (
        <div className="space-y-3">
          <MobileSubScreenHeader
            title="Extracto de préstamo"
            subtitle={`${acreedor?.Nombre || 'Cliente'} · ${cleanTechnicalNormalDetail(deuda.Detalle) || deuda.Detalle}`}
            onBack={handleCloseDeudaExtracto}
            rightActions={
              <AdminShareMenuButton
                getDocument={() => buildDeudaExtractoDoc(deuda, extracto.mode)}
                onPrint={() => handlePrintDeudaExtracto(deuda, extracto.mode)}
                onExportExcel={() => handleExportDeudaExtractoExcel(deuda, extracto.mode)}
              />
            }
          />

          <div className={ADMIN_CARD_CLASS + ' p-3 flex flex-wrap items-center justify-between gap-2'}>
            {isPlan ? (
              <div className="inline-flex rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setExtractoMode('reales')}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    extractoMode === 'reales'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Movimientos reales
                </button>
                <button
                  type="button"
                  onClick={() => setExtractoMode('completo')}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    extractoMode === 'completo'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Plan completo
                </button>
              </div>
            ) : (
              <span className="text-xs font-bold text-slate-700">Movimientos reales</span>
            )}
          </div>

          <div className={ADMIN_CARD_CLASS + ' overflow-x-clip bg-white'}>
            <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white rounded-t-2xl grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <p className="text-[11px] text-slate-500">Capital inicial</p>
                <p className="text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatCurrency(extracto.totalCredito, deuda.Moneda)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Capital pagado</p>
                <p className="text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatCurrency(extracto.totalCapitalReal, deuda.Moneda)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Intereses pagados</p>
                <p className="text-sm font-bold text-slate-700 tabular-nums whitespace-nowrap">
                  {formatCurrency(extracto.totalInteresReal, deuda.Moneda)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Saldo actual</p>
                <p
                  className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                    extracto.saldoActual > 0 ? ADMIN_FIN_TONE.pendingText : ADMIN_FIN_TONE.salesText
                  }`}
                >
                  {formatCurrency(extracto.saldoActual, deuda.Moneda)}
                </p>
              </div>
            </div>

            {(() => {
              const usePlanTotals = extracto.mode === 'completo' && deuda.Modalidad === 'PLAN';
              const footerPago = usePlanTotals ? extracto.totalPagadoPlan : extracto.totalPagadoReal;
              const footerInteres = usePlanTotals ? extracto.totalInteresPlan : extracto.totalInteresReal;
              const footerCapital = usePlanTotals ? extracto.totalCapitalPlan : extracto.totalCapitalReal;
              const footerSaldo = usePlanTotals ? extracto.saldoFinalProyectado : extracto.saldoActual;
              const whiteStickyTh =
                'sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1]';

              return (
                <>
                  <div className="hidden md:block overflow-x-clip bg-white">
                    <table className="w-full text-xs border-separate border-spacing-0 bg-white">
                      <thead>
                        <tr className="bg-white border-b border-slate-300 text-[11px] font-semibold uppercase tracking-wider text-slate-700">
                          <th className={`${whiteStickyTh} py-2 px-3 text-left`}>Fecha</th>
                          <th className={`${whiteStickyTh} py-2 px-2.5 text-left`}>Detalle</th>
                          <th className={`${whiteStickyTh} py-2 px-2.5 text-right`}>Crédito</th>
                          <th className={`${whiteStickyTh} py-2 px-2.5 text-right`}>Pago</th>
                          <th className={`${whiteStickyTh} py-2 px-2.5 text-right`}>Interés</th>
                          <th className={`${whiteStickyTh} py-2 px-2.5 text-right`}>Capital</th>
                          <th className={`${whiteStickyTh} py-2 px-2.5 text-right`}>Saldo</th>
                          <th className={`${whiteStickyTh} py-2 px-3 text-center`}>Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {extracto.rows.map((r) => (
                          <tr
                            key={r.id}
                            className={
                              r.isProjected
                                ? 'bg-white text-slate-600'
                                : 'bg-white hover:bg-slate-50/40'
                            }
                          >
                            <td className="py-2 px-3 tabular-nums whitespace-nowrap text-slate-800">
                              {formatDateES(r.fecha)}
                            </td>
                            <td className="py-2 px-2.5 text-slate-700">{r.detalle}</td>
                            <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-900">
                              {r.credito !== null ? formatCurrency(r.credito, deuda.Moneda) : '—'}
                            </td>
                            <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-900">
                              {r.pago !== null ? formatCurrency(r.pago, deuda.Moneda) : '—'}
                            </td>
                            <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                              {r.interes !== null ? formatCurrency(r.interes, deuda.Moneda) : '—'}
                            </td>
                            <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700">
                              {r.capital !== null ? formatCurrency(r.capital, deuda.Moneda) : '—'}
                            </td>
                            <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap font-bold text-slate-900">
                              {formatCurrency(r.saldo, deuda.Moneda)}
                            </td>
                            <td className="py-2 px-3 text-center whitespace-nowrap">
                              <span
                                className={`font-semibold ${
                                  r.estado === 'Pagado'
                                    ? 'text-[#21633E]'
                                    : r.estado === 'Vencido'
                                      ? 'text-rose-700'
                                      : r.estado === 'Inicial'
                                        ? 'text-blue-700'
                                        : 'text-slate-500'
                                }`}
                              >
                                {r.estado}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-white border-t-2 border-slate-800 font-bold text-slate-950">
                        <tr>
                          <td className="py-2.5 px-3 rounded-bl-2xl whitespace-nowrap">
                            {extracto.totalsLabel}
                          </td>
                          <td className="py-2.5 px-2.5" />
                          <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                            {formatCurrency(extracto.totalCredito, deuda.Moneda)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                            {formatCurrency(footerPago, deuda.Moneda)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700">
                            {formatCurrency(footerInteres, deuda.Moneda)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                            {formatCurrency(footerCapital, deuda.Moneda)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                            {formatCurrency(footerSaldo, deuda.Moneda)}
                          </td>
                          <td className="py-2.5 px-3 rounded-br-2xl" />
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  <div className="md:hidden divide-y divide-slate-100 bg-white">
                    {extracto.rows.map((r) => (
                      <div key={r.id} className="px-3.5 py-2.5 space-y-1 bg-white">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900 tabular-nums">
                            {formatDateES(r.fecha)} · {r.detalle}
                          </span>
                          <span
                            className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                              r.estado === 'Pagado'
                                ? 'text-[#21633E]'
                                : r.estado === 'Vencido'
                                  ? 'text-rose-700'
                                  : r.estado === 'Inicial'
                                    ? 'text-blue-700'
                                    : 'text-slate-500'
                            }`}
                          >
                            {r.estado}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 tabular-nums">
                          <span>
                            {r.credito !== null
                              ? `Crédito ${formatCurrency(r.credito, deuda.Moneda)}`
                              : `Pago ${formatCurrency(r.pago ?? 0, deuda.Moneda)} (Cap ${formatCurrency(r.capital ?? 0, deuda.Moneda)} · Int ${formatCurrency(r.interes ?? 0, deuda.Moneda)})`}
                          </span>
                          <span className="font-bold text-slate-900 whitespace-nowrap">
                            Saldo {formatCurrency(r.saldo, deuda.Moneda)}
                          </span>
                        </div>
                      </div>
                    ))}
                    <div className="px-3.5 py-2.5 bg-white border-t-2 border-slate-800 space-y-1 rounded-b-2xl text-xs">
                      <div className="flex items-baseline justify-between gap-2 font-bold text-slate-950">
                        <span>{extracto.totalsLabel}</span>
                        <span className="tabular-nums whitespace-nowrap">
                          {formatCurrency(footerPago, deuda.Moneda)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 tabular-nums">
                        <span>
                          Cap {formatCurrency(footerCapital, deuda.Moneda)} · Int{' '}
                          {formatCurrency(footerInteres, deuda.Moneda)}
                        </span>
                        <span className="whitespace-nowrap">
                          Saldo {formatCurrency(footerSaldo, deuda.Moneda)}
                        </span>
                      </div>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      );
    }

    // Totales del cronograma (saldo final previsto únicamente del último registro)
    const scheduleSumCuotas =
      Math.round(cuotas.reduce((s, c) => s + (Number(c.PagoPrevisto) || 0), 0) * 100) / 100;
    const scheduleSumInteres =
      Math.round(cuotas.reduce((s, c) => s + (Number(c.InteresPrevisto) || 0), 0) * 100) / 100;
    const scheduleSumCapital =
      Math.round(cuotas.reduce((s, c) => s + (Number(c.CapitalPrevisto) || 0), 0) * 100) / 100;
    const scheduleFinalBalance =
      cuotas.length > 0
        ? Math.round((Number(cuotas[cuotas.length - 1].SaldoPrevisto) || 0) * 100) / 100
        : 0;

    // Resumen financiero real del plan (sin doble conteo)
    const capitalInicial = Math.round((Number(deuda.CapitalInicial) || 0) * 100) / 100;
    const interesesPagadosReales =
      Math.round(pagosDeuda.reduce((s, p) => s + (Number(p.Interes) || 0), 0) * 100) / 100;
    const interesesFuturosPrevistos =
      Math.round(
        cuotas
          .filter((c) => c.Estado === 'PENDIENTE')
          .reduce((s, c) => s + (Number(c.InteresPrevisto) || 0), 0) * 100
      ) / 100;
    const totalInteresesPlan =
      Math.round((interesesPagadosReales + interesesFuturosPrevistos) * 100) / 100;
    const totalPagadoHastaFecha =
      Math.round(pagosDeuda.reduce((s, p) => s + (Number(p.ImportePago) || 0), 0) * 100) / 100;
    const capitalPendiente = Math.round(saldo * 100) / 100;
    const totalPendienteConIntereses =
      Math.round((capitalPendiente + interesesFuturosPrevistos) * 100) / 100;
    const totalPrevistoAPagar =
      Math.round((totalPagadoHastaFecha + totalPendienteConIntereses) * 100) / 100;

    return (
      <div className="space-y-3">
        <MobileSubScreenHeader
          title={acreedor?.Nombre || deuda.Detalle}
          subtitle={`${deuda.Detalle} · ${isPlan ? 'Plan de pago' : 'Préstamo normal'}`}
          onBack={() => {
            setDeudaPagosOpen(false);
            setDeudaExtractoOpen(false);
            setSelectedDeudaId(null);
            scrollAdminToTop();
          }}
          rightActions={
            <>
              <button
                type="button"
                onClick={() => openEditDeuda(deuda)}
                data-edit-plan-btn={isPlan ? 'true' : undefined}
                className={
                  isPlan
                    ? 'h-9 w-9 md:w-auto md:px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-black inline-flex items-center justify-center md:gap-1.5 cursor-pointer shrink-0 transition'
                    : 'h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center cursor-pointer shrink-0'
                }
                title={isPlan ? 'Editar plan de pago' : 'Editar préstamo'}
                aria-label={isPlan ? 'Editar plan de pago' : 'Editar préstamo'}
              >
                <Pencil className={`h-4 w-4 shrink-0 ${isPlan ? 'text-black' : 'text-slate-700'}`} />
                {isPlan && (
                  <span className="hidden md:inline text-xs font-semibold text-black whitespace-nowrap">
                    Editar plan de pago
                  </span>
                )}
              </button>
              <AdminShareMenuButton
                getDocument={() => (isPlan ? buildPlanDoc(deuda) : buildDeudaExtractoDoc(deuda))}
                onPrint={() => (isPlan ? handlePrintPlan(deuda) : handlePrintDeudaExtracto(deuda))}
                onExportExcel={() =>
                  isPlan ? handleExportPlanExcel(deuda) : handleExportDeudaExtractoExcel(deuda)
                }
              />
            </>
          }
        />

        {/* Tarjeta resumen unificada de préstamo + 4 acciones principales */}
        <div
          data-loan-summary-card={isPlan ? 'plan' : 'normal-detail'}
          className="bg-white rounded-2xl border border-slate-200/90 p-3.5 space-y-3 shadow-xs"
        >
          <div
            className={`grid gap-2.5 ${
              isPlan ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4'
            }`}
          >
            <div>
              <p className="text-[11px] text-slate-500">Capital inicial</p>
              <p className="text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap mt-0.5">
                {formatCurrency(deuda.CapitalInicial, deuda.Moneda)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Fecha inicial</p>
              <p className="text-sm font-semibold text-slate-800 tabular-nums whitespace-nowrap mt-0.5">
                {formatDateES(deuda.FechaInicial)}
              </p>
            </div>
            {isPlan ? (
              <>
                <div>
                  <p className="text-[11px] text-slate-500">Tasa anual</p>
                  <p className="text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap mt-0.5">
                    {formatNumber(deuda.TasaAnual, 2)}%
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Cuota mensual</p>
                  <p className="text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap mt-0.5">
                    {formatCurrency(deuda.CuotaMensual, deuda.Moneda)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Saldo pendiente</p>
                  <p
                    className={`text-sm font-bold tabular-nums whitespace-nowrap mt-0.5 ${
                      saldo > 0 ? ADMIN_FIN_TONE.pendingText : ADMIN_FIN_TONE.zeroText
                    }`}
                  >
                    {formatCurrency(saldo, deuda.Moneda)}
                  </p>
                </div>
              </>
            ) : (
              <>
                <div>
                  <p className="text-[11px] text-slate-500">Saldo pendiente</p>
                  <p
                    className={`text-sm font-bold tabular-nums whitespace-nowrap mt-0.5 ${
                      saldo > 0 ? ADMIN_FIN_TONE.pendingText : ADMIN_FIN_TONE.zeroText
                    }`}
                  >
                    {formatCurrency(saldo, deuda.Moneda)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Estado</p>
                  <p
                    className={`text-sm font-bold mt-0.5 ${
                      deuda.Estado === 'ACTIVA' ? ADMIN_FIN_TONE.pendingText : ADMIN_FIN_TONE.salesText
                    }`}
                  >
                    {deuda.Estado === 'ACTIVA' ? 'Activa' : 'Cancelada'}
                  </p>
                </div>
              </>
            )}
          </div>

          {cleanTechnicalImportNote(deuda.Observacion) !== '' && (
            <p className="text-xs text-slate-600 pt-2 border-t border-slate-100">
              {cleanTechnicalImportNote(deuda.Observacion)}
            </p>
          )}

          {/* Grilla uniforme de 4 acciones: 1 fila en escritorio, 2 columnas en móvil */}
          <div className="pt-2.5 border-t border-slate-100">
            {isPlan ? (
              <div
                className={`grid gap-2 ${
                  deuda.Estado === 'ACTIVA'
                    ? nextPendingCuota
                      ? 'grid-cols-2 sm:grid-cols-4'
                      : 'grid-cols-2 sm:grid-cols-3'
                    : 'grid-cols-2 sm:w-96'
                }`}
              >
                {deuda.Estado === 'ACTIVA' && nextPendingCuota && (
                  <button
                    type="button"
                    onClick={() => openPaymentModal({ deuda, mode: 'PROGRAMADO' })}
                    className={`h-9 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_PRIMARY}`}
                  >
                    <Wallet className="h-4 w-4 shrink-0 text-white" />
                    <span>Pagar cuota #{nextPendingCuota.NumeroCuota}</span>
                  </button>
                )}

                {deuda.Estado === 'ACTIVA' && (
                  <button
                    type="button"
                    onClick={() => openPaymentModal({ deuda, mode: 'EXTRAORDINARIO' })}
                    className={`h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_SECONDARY}`}
                  >
                    <Plus className="h-4 w-4 shrink-0 text-[#1E40AF]" />
                    <span>Pago extra</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setDeudaExtractoOpen(true);
                    scrollAdminToTop();
                  }}
                  className={`h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_SECONDARY}`}
                >
                  <FileText className="h-4 w-4 shrink-0 text-[#1E40AF]" />
                  <span>Extracto</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDeudaPagosOpen(true);
                    scrollAdminToTop();
                  }}
                  className={`h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_SECONDARY}`}
                >
                  <History className="h-4 w-4 shrink-0 text-violet-600" />
                  <span>Pagos ({groupedPagos.length})</span>
                </button>
              </div>
            ) : (
              <div
                className={`grid gap-2 ${
                  deuda.Estado === 'ACTIVA' ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:w-96'
                }`}
              >
                {deuda.Estado === 'ACTIVA' && (
                  <>
                    <button
                      type="button"
                      onClick={() => openPaymentModal({ deuda, mode: 'NORMAL' })}
                      className={`h-9 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_PRIMARY}`}
                    >
                      <Wallet className="h-4 w-4 shrink-0 text-white" />
                      <span>Pagar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        openPaymentModal({ deuda, mode: 'NORMAL', prefillFullBalance: true })
                      }
                      className={`h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_SECONDARY}`}
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
                      <span>Liquidar saldo</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setDeudaExtractoOpen(true);
                    scrollAdminToTop();
                  }}
                  className={`h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_SECONDARY}`}
                >
                  <FileText className="h-4 w-4 shrink-0 text-[#1E40AF]" />
                  <span>Extracto</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDeudaPagosOpen(true);
                    scrollAdminToTop();
                  }}
                  className={`h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_SECONDARY}`}
                >
                  <History className="h-4 w-4 shrink-0 text-violet-600" />
                  <span>Pagos ({groupedPagos.length})</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Cronograma de cuotas (solo si es PLAN) con encabezado fijo y fila de totales */}
        {isPlan && cuotas.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200/90 overflow-x-clip shadow-xs">
            <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-white rounded-t-2xl">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Cronograma de cuotas ({cuotas.length})
              </h3>
              {nextPendingCuota && (
                <span className="text-xs font-semibold text-blue-700 tabular-nums whitespace-nowrap">
                  Próxima: #{nextPendingCuota.NumeroCuota} ({formatDateES(nextPendingCuota.FechaProgramada)})
                </span>
              )}
            </div>

            {/* Tabla escritorio / tablet (sin overflow-x-auto ni overflow-hidden para no romper sticky) */}
            <div className="hidden md:block overflow-x-clip bg-white">
              <table className="w-full text-[11px] lg:text-xs border-separate border-spacing-0 bg-white">
                <thead>
                  <tr className="bg-white border-b border-slate-300 text-[11px] font-semibold uppercase tracking-wider text-slate-700">
                    <th className="sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2 px-2 lg:px-3 text-center">N°</th>
                    <th className="sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2 px-2 lg:px-2.5 text-left">Fecha programada</th>
                    <th className="sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2 px-2 lg:px-2.5 text-right">Cuota</th>
                    <th className="sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2 px-2 lg:px-2.5 text-right">Interés</th>
                    <th className="sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2 px-2 lg:px-2.5 text-right">Capital</th>
                    <th className="sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2 px-2 lg:px-2.5 text-right">Saldo restante</th>
                    <th className="sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2 px-2 lg:px-3 text-center">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {cuotas.map((c) => {
                    const isPaid = c.Estado === 'PAGADA';
                    const isNext = nextPendingCuota?.ID === c.ID;
                    const isoProg = normalizeToISODate(c.FechaProgramada);
                    const isOverdue = !isPaid && Boolean(isoProg) && isoProg < todayISO;
                    return (
                      <tr
                        key={c.ID}
                        className="bg-white hover:bg-slate-50/40"
                      >
                        <td className="py-2 px-2 lg:px-3 text-center font-bold text-slate-700 tabular-nums">
                          {c.NumeroCuota}
                        </td>
                        <td className="py-2 px-2 lg:px-2.5 tabular-nums whitespace-nowrap text-slate-800">
                          {formatDateES(c.FechaProgramada)}
                        </td>
                        <td className="py-2 px-2 lg:px-2.5 text-right font-bold tabular-nums whitespace-nowrap text-slate-900">
                          {formatCurrency(c.PagoPrevisto, deuda.Moneda)}
                        </td>
                        <td className="py-2 px-2 lg:px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                          {formatCurrency(c.InteresPrevisto, deuda.Moneda)}
                        </td>
                        <td className="py-2 px-2 lg:px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700">
                          {formatCurrency(c.CapitalPrevisto, deuda.Moneda)}
                        </td>
                        <td className="py-2 px-2 lg:px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700">
                          {formatCurrency(c.SaldoPrevisto, deuda.Moneda)}
                        </td>
                        <td className="py-2 px-2 lg:px-3 text-center whitespace-nowrap">
                          {isPaid ? (
                            <span className="text-[#28734D] font-semibold">Pagada</span>
                          ) : isOverdue ? (
                            <span className="text-rose-700 font-bold">Vencida</span>
                          ) : isNext ? (
                            <span className="text-blue-700 font-bold">Próxima</span>
                          ) : (
                            <span className="text-slate-500">Pendiente</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-white border-t-2 border-slate-800 font-bold text-slate-950">
                  <tr>
                    <td className="py-2.5 px-2 lg:px-3 text-center rounded-bl-2xl">TOTAL</td>
                    <td className="py-2.5 px-2 lg:px-2.5 text-slate-600 font-semibold whitespace-nowrap">
                      {cuotas.length} cuotas
                    </td>
                    <td className="py-2.5 px-2 lg:px-2.5 text-right tabular-nums whitespace-nowrap">
                      {formatCurrency(scheduleSumCuotas, deuda.Moneda)}
                    </td>
                    <td className="py-2.5 px-2 lg:px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700">
                      {formatCurrency(scheduleSumInteres, deuda.Moneda)}
                    </td>
                    <td className="py-2.5 px-2 lg:px-2.5 text-right tabular-nums whitespace-nowrap">
                      {formatCurrency(scheduleSumCapital, deuda.Moneda)}
                    </td>
                    <td className="py-2.5 px-2 lg:px-2.5 text-right tabular-nums whitespace-nowrap text-slate-800">
                      {formatCurrency(scheduleFinalBalance, deuda.Moneda)}
                    </td>
                    <td className="py-2.5 px-2 lg:px-3 rounded-br-2xl" />
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Lista móvil sin desplazamiento horizontal + fila final de totales */}
            <div className="md:hidden divide-y divide-slate-100">
              {cuotas.map((c) => {
                const isPaid = c.Estado === 'PAGADA';
                const isNext = nextPendingCuota?.ID === c.ID;
                const isoProg = normalizeToISODate(c.FechaProgramada);
                const isOverdue = !isPaid && Boolean(isoProg) && isoProg < todayISO;
                return (
                  <div
                    key={c.ID}
                    className="px-3.5 py-2.5 bg-white"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        Cuota #{c.NumeroCuota} ·{' '}
                        <span className="font-normal text-slate-600 tabular-nums">
                          {formatDateES(c.FechaProgramada)}
                        </span>
                      </span>
                      <span className="text-xs font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatCurrency(c.PagoPrevisto, deuda.Moneda)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-1 text-[11px]">
                      <span className="text-slate-500 tabular-nums whitespace-nowrap">
                        Cap {formatCurrency(c.CapitalPrevisto, deuda.Moneda)} · Int{' '}
                        {formatCurrency(c.InteresPrevisto, deuda.Moneda)}
                      </span>
                      <span
                        className={`font-semibold whitespace-nowrap ${
                          isPaid
                            ? 'text-[#28734D]'
                            : isOverdue
                              ? 'text-rose-700'
                              : isNext
                                ? 'text-blue-700'
                                : 'text-slate-500'
                        }`}
                      >
                        {isPaid
                          ? 'Pagada'
                          : isOverdue
                            ? 'Vencida'
                            : isNext
                              ? 'Próxima'
                              : 'Pendiente'}
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* Totales del cronograma en móvil */}
              <div className="px-3.5 py-2.5 bg-white border-t-2 border-slate-800 space-y-1 rounded-b-2xl text-xs">
                <div className="flex items-baseline justify-between gap-2 font-bold text-slate-950">
                  <span>TOTAL ({cuotas.length} cuotas)</span>
                  <span className="tabular-nums whitespace-nowrap">
                    {formatCurrency(scheduleSumCuotas, deuda.Moneda)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 tabular-nums">
                  <span>
                    Cap {formatCurrency(scheduleSumCapital, deuda.Moneda)} · Int{' '}
                    {formatCurrency(scheduleSumInteres, deuda.Moneda)}
                  </span>
                  <span className="whitespace-nowrap">
                    Saldo final: {formatCurrency(scheduleFinalBalance, deuda.Moneda)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Resumen financiero del plan de pago (debajo del cronograma) */}
        {isPlan && (
          <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs">
            <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Resumen financiero del plan
              </h3>
            </div>
            <div className="divide-y divide-slate-100 text-xs sm:text-sm bg-white">
              <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                <span className="text-slate-600">Capital inicial del préstamo</span>
                <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatCurrency(capitalInicial, deuda.Moneda)}
                </span>
              </div>
              <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                <span className="text-slate-600">Intereses pagados (reales)</span>
                <span className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatCurrency(interesesPagadosReales, deuda.Moneda)}
                </span>
              </div>
              <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                <span className="text-slate-600">Intereses futuros previstos</span>
                <span className="font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                  {formatCurrency(interesesFuturosPrevistos, deuda.Moneda)}
                </span>
              </div>
              <div className="px-3.5 py-2 flex items-center justify-between gap-3 bg-white">
                <span className="font-semibold text-slate-800">Total de intereses del plan</span>
                <span className="font-bold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatCurrency(totalInteresesPlan, deuda.Moneda)}
                </span>
              </div>
              <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                <span className="text-slate-600">Total pagado hasta la fecha</span>
                <span
                  className={`font-bold tabular-nums whitespace-nowrap ${
                    totalPagadoHastaFecha > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatCurrency(totalPagadoHastaFecha, deuda.Moneda)}
                </span>
              </div>
              <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                <span className="text-slate-700 font-medium">Capital pendiente</span>
                <span
                  className={`font-bold tabular-nums whitespace-nowrap ${
                    capitalPendiente > 0 ? ADMIN_FIN_TONE.pendingText : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatCurrency(capitalPendiente, deuda.Moneda)}
                </span>
              </div>
              <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                <span className="text-slate-700 font-medium">
                  Total pendiente de pago (con intereses futuros)
                </span>
                <span
                  className={`font-bold tabular-nums whitespace-nowrap ${
                    totalPendienteConIntereses > 0
                      ? ADMIN_FIN_TONE.pendingText
                      : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatCurrency(totalPendienteConIntereses, deuda.Moneda)}
                </span>
              </div>
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white border-t-2 border-slate-800 font-bold">
                <span className="text-slate-900">Total previsto a pagar</span>
                <span className="text-slate-950 tabular-nums whitespace-nowrap">
                  {formatCurrency(totalPrevistoAPagar, deuda.Moneda)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ============================================================================
  // SUB-VIEW: FICHA DE CLIENTE
  // ============================================================================

  const renderAcreedorDetail = (acreedor: Acreedor) => {
    const deudasAcr = adminData.deudas
      .filter((d) => d.AcreedorID === acreedor.ID)
      .sort((a, b) => {
        if (a.Estado !== b.Estado) return a.Estado === 'ACTIVA' ? -1 : 1;
        return normalizeToISODate(b.FechaInicial).localeCompare(
          normalizeToISODate(a.FechaInicial)
        );
      });
    const bal = acreedorBalances.get(acreedor.ID) || {
      saldoBs: 0,
      saldoUsd: 0,
      normalBs: 0,
      normalUsd: 0,
      planBs: 0,
      planUsd: 0,
      hasNormalBs: false,
      hasNormalUsd: false,
      activas: 0,
      canceladas: 0,
      activePlanCount: 0,
    };

    const deudaByIdAcr = new Map<string, Deuda>();
    deudasAcr.forEach((d) => deudaByIdAcr.set(d.ID, d));
    const deudaIdsAcr = new Set(deudasAcr.map((d) => d.ID));
    const clientPagosRaw = adminData.pagos_deudas.filter(
      (p) => p.AcreedorID === acreedor.ID || deudaIdsAcr.has(p.DeudaID)
    );
    const clientGroupedPagos = groupPagosByGrupoId(clientPagosRaw);

    const totalPrestadoBs = round2(
      deudasAcr.filter((d) => d.Moneda === 'BS').reduce((s, d) => s + (Number(d.CapitalInicial) || 0), 0)
    );
    const totalPrestadoUsd = round2(
      deudasAcr.filter((d) => d.Moneda === 'USD').reduce((s, d) => s + (Number(d.CapitalInicial) || 0), 0)
    );
    const totalPagadoBs = round2(
      clientGroupedPagos
        .filter((g) => g.moneda === 'BS')
        .reduce((s, g) => s + (Number(g.totalImporte) || 0), 0)
    );
    const totalPagadoUsd = round2(
      clientGroupedPagos
        .filter((g) => g.moneda === 'USD')
        .reduce((s, g) => s + (Number(g.totalImporte) || 0), 0)
    );

    const formatCurrencyPair = (bs: number, usd: number) => {
      const parts: string[] = [];
      if (bs > 0.004 || usd <= 0.004) parts.push(formatBs(bs));
      if (usd > 0.004) parts.push(formatUsd(usd));
      return parts.join(' · ');
    };

    if (acreedorExtractoOpen) {
      const hasBothCurrencies = bal.hasNormalBs && bal.hasNormalUsd;
      const targetMoneda: DeudaMoneda = hasBothCurrencies
        ? acreedorExtractoMoneda
        : bal.hasNormalUsd && !bal.hasNormalBs
          ? 'USD'
          : acreedorExtractoMoneda;

      const ledger = buildNormalClientLedger({
        acreedorId: acreedor.ID,
        moneda: targetMoneda,
        deudas: adminData.deudas,
        pagos: adminData.pagos_deudas,
        desde: currentAcreedorExtractoBounds.desde,
        hasta: currentAcreedorExtractoBounds.hasta,
      });

      const isAdvanceFinal = ledger.saldoFinal < -0.004;

      return (
        <div className="space-y-3">
          <MobileSubScreenHeader
            title="Extracto de cliente"
            subtitle={`${acreedor.Nombre} · Cuenta en ${targetMoneda === 'USD' ? 'USD' : 'Bs'}`}
            onBack={() => {
              setAcreedorExtractoOpen(false);
              scrollAdminToTop();
            }}
            rightActions={
              <AdminShareMenuButton
                getDocument={() =>
                  buildAcreedorExtractoDoc(acreedor, targetMoneda, currentAcreedorExtractoBounds)
                }
                onPrint={() =>
                  handlePrintAcreedorExtracto(acreedor, targetMoneda, currentAcreedorExtractoBounds)
                }
                onExportExcel={() =>
                  handleExportAcreedorExtractoExcel(
                    acreedor,
                    targetMoneda,
                    currentAcreedorExtractoBounds
                  )
                }
              />
            }
          />

          <div className={ADMIN_CARD_CLASS + ' p-3 flex flex-wrap items-center justify-between gap-2.5'}>
            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              {(['BS', 'USD'] as DeudaMoneda[]).map((mon) => (
                <button
                  key={mon}
                  type="button"
                  onClick={() => setAcreedorExtractoMoneda(mon)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    targetMoneda === mon
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mon === 'BS' ? 'Bolivianos (Bs)' : 'Dólares ($)'}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <CustomSelect
                value={acreedorExtractoPeriodType}
                onChange={(val) =>
                  setAcreedorExtractoPeriodType(val as 'todo' | 'anio' | 'mes' | 'rango')
                }
                size="sm"
                ariaLabel="Periodo del extracto"
                sheetTitle="Filtrar periodo"
                className="w-[126px]"
                buttonClassName="font-semibold"
                options={[
                  { value: 'todo', label: 'Todo' },
                  { value: 'anio', label: 'Por año' },
                  { value: 'mes', label: 'Por mes' },
                  { value: 'rango', label: 'Por fechas' },
                ]}
              />

              {(acreedorExtractoPeriodType === 'anio' || acreedorExtractoPeriodType === 'mes') && (
                <CustomSelect
                  value={acreedorExtractoAnio}
                  onChange={(val) => setAcreedorExtractoAnio(Number(val))}
                  size="sm"
                  ariaLabel="Año"
                  sheetTitle="Seleccionar año"
                  className="w-[94px]"
                  buttonClassName="font-semibold tabular-nums"
                  options={yearOptions}
                />
              )}

              {acreedorExtractoPeriodType === 'mes' && (
                <CustomSelect
                  value={acreedorExtractoMes}
                  onChange={(val) => setAcreedorExtractoMes(Number(val))}
                  size="sm"
                  ariaLabel="Mes"
                  sheetTitle="Seleccionar mes"
                  className="w-[132px]"
                  buttonClassName="font-semibold"
                  options={MONTH_NAMES_ES.map((m, i) => ({
                    value: String(i + 1),
                    label: m,
                  }))}
                />
              )}

              {acreedorExtractoPeriodType === 'rango' && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={acreedorExtractoDesde}
                    onChange={(e) => setAcreedorExtractoDesde(e.target.value)}
                    className={`${ADMIN_INPUT_CLASS} h-9 px-2 text-xs`}
                  />
                  <input
                    type="date"
                    value={acreedorExtractoHasta}
                    onChange={(e) => setAcreedorExtractoHasta(e.target.value)}
                    className={`${ADMIN_INPUT_CLASS} h-9 px-2 text-xs`}
                  />
                </div>
              )}
            </div>
          </div>

          <div className={ADMIN_CARD_CLASS + ' overflow-x-clip bg-white'}>
            <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white rounded-t-2xl grid grid-cols-3 gap-2.5">
              <div>
                <p className="text-[11px] text-slate-500">Total préstamos</p>
                <p className="text-sm font-bold text-[#D20201] tabular-nums whitespace-nowrap">
                  {formatCurrency(ledger.totalPrestamos, targetMoneda)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Total devoluciones</p>
                <p className="text-sm font-bold text-[#15803D] tabular-nums whitespace-nowrap">
                  {formatCurrency(ledger.totalDevoluciones, targetMoneda)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">
                  {isAdvanceFinal ? 'Saldo a favor' : 'Saldo pendiente'}
                </p>
                <p
                  className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                    isAdvanceFinal
                      ? ADMIN_FIN_TONE.salesText
                      : ledger.saldoFinal > 0.004
                        ? ADMIN_FIN_TONE.pendingText
                        : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatCurrency(ledger.saldoFinal, targetMoneda)}
                </p>
              </div>
            </div>

            {ledger.rows.length === 0 && !ledger.hasPriorMovements ? (
              <div className="p-8 text-center text-xs text-slate-500 bg-white">
                Sin movimientos registrados en {targetMoneda === 'USD' ? 'USD' : 'Bs'} para este periodo.
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-clip bg-white">
                  <table className="w-full text-xs border-separate border-spacing-0 bg-white">
                    <thead>
                      <tr className="bg-white border-b border-slate-300 text-[11px] font-semibold uppercase tracking-wider text-slate-700">
                        <th className="sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2 px-3 text-left">Fecha</th>
                        <th className="sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2 px-2.5 text-left">Detalle</th>
                        <th className="sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2 px-2.5 text-right">Préstamo</th>
                        <th className="sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2 px-2.5 text-right">Devolución</th>
                        <th className="sticky top-0 z-20 bg-white border-b border-slate-300 shadow-[0_1px_0_#cbd5e1] py-2 px-3 text-right">Saldo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {ledger.hasPriorMovements && Math.abs(ledger.saldoAnterior) > 0.004 && (
                        <tr className="bg-white">
                          <td className="py-2 px-3 tabular-nums whitespace-nowrap text-slate-500">
                            {currentAcreedorExtractoBounds.desde
                              ? formatDateES(currentAcreedorExtractoBounds.desde)
                              : '—'}
                          </td>
                          <td className="py-2 px-2.5 font-semibold text-slate-700">
                            Saldo anterior
                          </td>
                          <td className="py-2 px-2.5 text-right text-slate-400">—</td>
                          <td className="py-2 px-2.5 text-right text-slate-400">—</td>
                          <td
                            className={`py-2 px-3 text-right tabular-nums whitespace-nowrap font-bold ${
                              ledger.saldoAnterior < -0.004
                                ? ADMIN_FIN_TONE.salesText
                                : 'text-slate-900'
                            }`}
                          >
                            {formatCurrency(ledger.saldoAnterior, targetMoneda)}
                          </td>
                        </tr>
                      )}
                      {ledger.rows.map((r) => (
                        <tr key={r.id} className="bg-white hover:bg-slate-50/40">
                          <td className="py-2 px-3 tabular-nums whitespace-nowrap text-slate-700">
                            {formatDateES(r.fecha)}
                          </td>
                          <td className="py-2 px-2.5 font-medium text-slate-800">{r.detalle}</td>
                          <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-[#D20201]">
                            {r.prestamo !== null ? formatCurrency(r.prestamo, targetMoneda) : '—'}
                          </td>
                          <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-[#15803D]">
                            {r.devolucion !== null
                              ? formatCurrency(r.devolucion, targetMoneda)
                              : '—'}
                          </td>
                          <td
                            className={`py-2 px-3 text-right tabular-nums whitespace-nowrap font-bold ${
                              r.saldo < -0.004
                                ? ADMIN_FIN_TONE.salesText
                                : r.saldo > 0.004
                                  ? 'text-slate-900'
                                  : ADMIN_FIN_TONE.zeroText
                            }`}
                          >
                            {formatCurrency(r.saldo, targetMoneda)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-white border-t-2 border-slate-800 font-bold text-slate-950">
                      <tr>
                        <td className="py-2.5 px-3 rounded-bl-2xl">TOTALES</td>
                        <td className="py-2.5 px-2.5 text-slate-500 font-semibold">
                          {ledger.rows.length} mov.
                        </td>
                        <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-[#D20201]">
                          {formatCurrency(ledger.totalPrestamos, targetMoneda)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-[#15803D]">
                          {formatCurrency(ledger.totalDevoluciones, targetMoneda)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right tabular-nums whitespace-nowrap rounded-br-2xl ${
                            isAdvanceFinal ? ADMIN_FIN_TONE.salesText : 'text-slate-900'
                          }`}
                        >
                          {formatCurrency(ledger.saldoFinal, targetMoneda)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <div className="md:hidden divide-y divide-slate-100 bg-white">
                  {ledger.hasPriorMovements && Math.abs(ledger.saldoAnterior) > 0.004 && (
                    <div className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700">Saldo anterior</span>
                      <span
                        className={`font-bold tabular-nums whitespace-nowrap ${
                          ledger.saldoAnterior < -0.004
                            ? ADMIN_FIN_TONE.salesText
                            : 'text-slate-900'
                        }`}
                      >
                        {formatCurrency(ledger.saldoAnterior, targetMoneda)}
                      </span>
                    </div>
                  )}
                  {ledger.rows.map((r) => (
                    <div key={r.id} className="px-3.5 py-2.5 space-y-0.5 bg-white">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {r.detalle}
                        </span>
                        <span
                          className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                            r.prestamo !== null ? 'text-[#D20201]' : 'text-[#15803D]'
                          }`}
                        >
                          {r.prestamo !== null
                            ? `+ ${formatCurrency(r.prestamo, targetMoneda)}`
                            : `- ${formatCurrency(r.devolucion ?? 0, targetMoneda)}`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                        <span>{formatDateES(r.fecha)}</span>
                        <span
                          className={`font-semibold whitespace-nowrap ${
                            r.saldo < -0.004 ? ADMIN_FIN_TONE.salesText : 'text-slate-700'
                          }`}
                        >
                          Saldo {formatCurrency(r.saldo, targetMoneda)}
                        </span>
                      </div>
                    </div>
                  ))}
                  <div className="px-3.5 py-2.5 bg-white border-t-2 border-slate-800 rounded-b-2xl text-xs flex items-center justify-between gap-2 font-bold">
                    <span>{isAdvanceFinal ? 'Saldo a favor' : 'Saldo final'}</span>
                    <span
                      className={`tabular-nums whitespace-nowrap ${
                        isAdvanceFinal ? ADMIN_FIN_TONE.salesText : 'text-slate-900'
                      }`}
                    >
                      {formatCurrency(ledger.saldoFinal, targetMoneda)}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      );
    }

    if (acreedorPagosOpen) {
      return (
        <div className="space-y-3">
          <MobileSubScreenHeader
            title="Pagos registrados"
            subtitle={`${acreedor.Nombre} · Préstamos normales`}
            onBack={() => {
              setAcreedorPagosOpen(false);
              scrollAdminToTop();
            }}
          />

          <div className={ADMIN_CARD_CLASS + ' overflow-hidden'}>
            <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-[#EDF6F0]/80">
              <span className="text-xs font-bold uppercase tracking-wide text-[#15803D]">
                PAGOS ({clientGroupedPagos.length})
              </span>
              <span className="text-xs font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                {Math.abs(bal.saldoBs) > 0.004 ? formatBs(bal.saldoBs) : ''}
                {Math.abs(bal.saldoBs) > 0.004 && Math.abs(bal.saldoUsd) > 0.004 ? ' · ' : ''}
                {Math.abs(bal.saldoUsd) > 0.004 ? formatUsd(bal.saldoUsd) : ''}
                {Math.abs(bal.saldoBs) <= 0.004 && Math.abs(bal.saldoUsd) <= 0.004
                  ? 'Sin saldo'
                  : ''}
              </span>
            </div>

            {clientGroupedPagos.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Aún no se registraron pagos para este cliente.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {clientGroupedPagos.map((group) => {
                  const p = group.primaryPago;
                  const targetDeuda = deudaByIdAcr.get(p.DeudaID) || null;
                  const isPlanPayment = targetDeuda?.Modalidad === 'PLAN';
                  const isNormalOp = !isPlanPayment && isGroupNormalPago(group);
                  const titleLabel = isNormalOp
                    ? resolveCleanPaymentDetail(group.pagos) || 'Pago'
                    : targetDeuda?.Detalle || p.Detalle || 'Pago';
                  const displayObs = cleanTechnicalImportNote(p.Observacion);

                  return (
                    <div
                      key={group.key}
                      className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 hover:bg-slate-50/60"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-baseline justify-between gap-2 sm:justify-start">
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {titleLabel}
                          </span>
                          <span className="text-sm font-bold text-[#15803D] tabular-nums whitespace-nowrap sm:hidden">
                            {formatCurrency(group.totalImporte, group.moneda)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {formatDateES(group.fechaReal)} · {group.metodoPago || '—'}
                        </p>
                        {displayObs !== '' && (
                          <p className="text-[11px] text-slate-500 truncate">{displayObs}</p>
                        )}
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                        <span className="hidden sm:inline text-sm font-bold text-[#15803D] tabular-nums whitespace-nowrap">
                          {formatCurrency(group.totalImporte, group.moneda)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onPrintDocument(
                                isPlanPayment
                                  ? buildPaymentReceiptDoc(p, targetDeuda, acreedor)
                                  : buildAccumulatedPaymentReceiptDoc(group, acreedor)
                              )
                            }
                            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            title="Ver o imprimir recibo"
                          >
                            <Receipt className="h-3.5 w-3.5 text-blue-600" />
                            <span>Recibo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditPagoGroup(group)}
                            className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center cursor-pointer"
                            title="Editar pago"
                          >
                            <Pencil className="h-3.5 w-3.5 text-slate-700" />
                          </button>
                          {!isPlanPayment && (
                            <button
                              type="button"
                              onClick={() => requestDeletePagoGroup(group, true)}
                              className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                              title="Eliminar pago"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      );
    }

    const showBsSummary =
      bal.hasNormalBs || Math.abs(bal.saldoBs) > 0.004 || (!bal.hasNormalUsd && Math.abs(bal.saldoUsd) <= 0.004);
    const showUsdSummary = bal.hasNormalUsd || Math.abs(bal.saldoUsd) > 0.004;

    const clientExtractPlan = resolveClientExtractOptions({
      acreedorId: acreedor.ID,
      deudas: adminData.deudas,
      pagos: adminData.pagos_deudas,
      saldoByDeudaId,
    });
    const singlePlanDeuda =
      clientExtractPlan.action === 'single-plan' ? clientExtractPlan.singleOption?.deuda : undefined;
    const singleNormalMoneda =
      clientExtractPlan.action === 'single-normal'
        ? clientExtractPlan.singleOption?.moneda
        : undefined;
    const hasPlansAcr = clientExtractPlan.options.some((o) => o.kind === 'PLAN');
    const hasNormalsAcr = clientExtractPlan.options.some((o) => o.kind === 'NORMAL');
    const accountTypeSubtitle =
      hasPlansAcr && hasNormalsAcr
        ? 'Préstamos y planes'
        : hasPlansAcr
          ? 'Plan de pago'
          : 'Préstamos normales';
    const visibleAcreedorObs = cleanTechnicalImportNote(acreedor.Observacion);

    return (
      <div className="space-y-3">
        <MobileSubScreenHeader
          title={acreedor.Nombre}
          subtitle={`${acreedor.Activo ? 'Cliente activo' : 'Cliente inactivo'} · ${accountTypeSubtitle}`}
          onBack={() => {
            setAcreedorPagosOpen(false);
            setAcreedorExtractoOpen(false);
            setAcreedorExtractoSelectorOpen(false);
            setSelectedAcreedorId(null);
            scrollAdminToTop();
          }}
          rightActions={
            <>
              <button
                type="button"
                onClick={() => openEditAcreedor(acreedor)}
                className="h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
                title="Editar cliente"
                aria-label="Editar cliente"
              >
                <Pencil className="h-4 w-4 text-slate-700" />
              </button>
              <AdminShareMenuButton
                getDocument={() =>
                  singlePlanDeuda
                    ? buildDeudaExtractoDoc(singlePlanDeuda, 'reales')
                    : buildAcreedorExtractoDoc(acreedor, singleNormalMoneda)
                }
                onPrint={() =>
                  singlePlanDeuda
                    ? handlePrintDeudaExtracto(singlePlanDeuda, 'reales')
                    : handlePrintAcreedorExtracto(acreedor, singleNormalMoneda)
                }
                onExportExcel={() =>
                  singlePlanDeuda
                    ? handleExportDeudaExtractoExcel(singlePlanDeuda, 'reales')
                    : handleExportAcreedorExtractoExcel(acreedor, singleNormalMoneda)
                }
              />
            </>
          }
        />

        {/* Tarjeta resumen unificada del cliente + 4 acciones */}
        <div
          data-loan-summary-card="normal-client"
          className="bg-white rounded-2xl border border-slate-200/90 p-3.5 space-y-3 shadow-xs"
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div>
              <p className="text-[11px] text-slate-500">Deudas registradas</p>
              <p className="text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap mt-0.5">
                {deudasAcr.length}
              </p>
            </div>
            {showBsSummary && (
              <div>
                <p className="text-[11px] text-slate-500">
                  {bal.saldoBs < -0.004 ? 'Saldo a favor (Bs)' : 'Saldo pendiente (Bs)'}
                </p>
                <p
                  className={`text-sm font-bold tabular-nums whitespace-nowrap mt-0.5 ${
                    bal.saldoBs < -0.004
                      ? ADMIN_FIN_TONE.salesText
                      : bal.saldoBs > 0.004
                        ? ADMIN_FIN_TONE.pendingText
                        : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatBs(bal.saldoBs)}
                </p>
              </div>
            )}
            {showUsdSummary && (
              <div>
                <p className="text-[11px] text-slate-500">
                  {bal.saldoUsd < -0.004 ? 'Saldo a favor (USD)' : 'Saldo pendiente (USD)'}
                </p>
                <p
                  className={`text-sm font-bold tabular-nums whitespace-nowrap mt-0.5 ${
                    bal.saldoUsd < -0.004
                      ? ADMIN_FIN_TONE.salesText
                      : bal.saldoUsd > 0.004
                        ? ADMIN_FIN_TONE.pendingText
                        : ADMIN_FIN_TONE.zeroText
                  }`}
                >
                  {formatUsd(bal.saldoUsd)}
                </p>
              </div>
            )}
          </div>

          {visibleAcreedorObs !== '' && (
            <p className="text-xs text-slate-600 pt-2 border-t border-slate-100">
              {visibleAcreedorObs}
            </p>
          )}

          <div className="pt-2.5 border-t border-slate-100">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => openPaymentModal({ acreedorId: acreedor.ID })}
                className={`h-9 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_PRIMARY}`}
              >
                <Wallet className="h-4 w-4 shrink-0 text-white" />
                <span>Pagar</span>
              </button>

              <button
                type="button"
                onClick={() => openNewDeuda(acreedor.ID)}
                className="h-9 px-2.5 rounded-xl border border-[#FBC5C5] bg-white hover:bg-[#FFF2F2] text-[#D20201] text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation cursor-pointer transition"
              >
                <Plus className="h-4 w-4 shrink-0 text-[#D20201]" />
                <span>Nueva deuda</span>
              </button>

              <button
                type="button"
                data-client-extract-btn="true"
                onClick={() => handleOpenAcreedorExtracto(acreedor)}
                className={`h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_SECONDARY}`}
              >
                <FileText className="h-4 w-4 shrink-0 text-[#1E40AF]" />
                <span>Extracto</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAcreedorPagosOpen(true);
                  scrollAdminToTop();
                }}
                className={`h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_SECONDARY}`}
              >
                <History className="h-4 w-4 shrink-0 text-violet-600" />
                <span>Pagos ({clientGroupedPagos.length})</span>
              </button>
            </div>
          </div>
        </div>

        {/* Sección Deudas (fondo rojo suave #FFF2F2, acento #D20201) */}
        <div
          data-client-section="deudas"
          className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs"
        >
          <div className="px-3.5 py-2.5 border-b border-[#FBC5C5]/80 bg-[#FFF2F2] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <ArrowDownLeft className="h-3.5 w-3.5 text-[#D20201] shrink-0" />
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#D20201]">
                DEUDAS ({deudasAcr.length})
              </h3>
            </div>
            <span className="text-xs font-bold text-[#D20201] tabular-nums whitespace-nowrap">
              {formatCurrencyPair(totalPrestadoBs, totalPrestadoUsd)}
            </span>
          </div>
          {deudasAcr.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No hay deudas registradas para este cliente.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {deudasAcr.map((d) => {
                const nextCuota = d.Modalidad === 'PLAN' ? getNextPendingCuota(d.ID) : null;
                return (
                  <button
                    key={d.ID}
                    type="button"
                    onClick={() => {
                      setSelectedDeudaId(d.ID);
                      scrollAdminToTop();
                    }}
                    className="w-full px-3.5 py-2.5 bg-white text-left hover:bg-slate-50 transition flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 leading-tight truncate">
                        {cleanTechnicalNormalDetail(d.Detalle) || d.Detalle}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums whitespace-nowrap">
                        {formatDateES(d.FechaInicial)}
                        {d.Modalidad === 'PLAN'
                          ? ` · Plan de pago${nextCuota ? ` · Cuota #${nextCuota.NumeroCuota}` : ''}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs sm:text-sm font-bold leading-tight tabular-nums whitespace-nowrap text-[#D20201]">
                        {formatCurrency(d.CapitalInicial, d.Moneda)}
                      </span>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Sección Pagos (fondo verde menta #EDF6F0, acento #15803D) */}
        <div
          data-client-section="pagos"
          className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs"
        >
          <div className="px-3.5 py-2.5 border-b border-emerald-200/70 bg-[#EDF6F0] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <ArrowUpRight className="h-3.5 w-3.5 text-[#15803D] shrink-0" />
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#15803D]">
                PAGOS ({clientGroupedPagos.length})
              </h3>
            </div>
            <span className="text-xs font-bold text-[#15803D] tabular-nums whitespace-nowrap">
              {formatCurrencyPair(totalPagadoBs, totalPagadoUsd)}
            </span>
          </div>
          {clientGroupedPagos.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No hay pagos registrados para este cliente.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {clientGroupedPagos.map((group) => {
                const p = group.primaryPago;
                const targetDeuda = deudaByIdAcr.get(p.DeudaID) || null;
                const isPlanPayment = targetDeuda?.Modalidad === 'PLAN';
                const isNormalOp = !isPlanPayment && isGroupNormalPago(group);
                const titleLabel = isNormalOp
                  ? resolveCleanPaymentDetail(group.pagos) || 'Pago'
                  : targetDeuda?.Detalle || p.Detalle || 'Pago';
                const displayObs = cleanTechnicalImportNote(p.Observacion);

                return (
                  <div
                    key={group.key}
                    className="px-3.5 py-2.5 bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:bg-slate-50/60"
                  >
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2 sm:justify-start">
                        <p className="text-sm font-bold text-slate-900 leading-tight truncate">
                          {titleLabel}
                        </p>
                        <span className="text-xs font-bold text-[#15803D] tabular-nums whitespace-nowrap sm:hidden">
                          {formatCurrency(group.totalImporte, group.moneda)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {formatDateES(group.fechaReal)} · {group.metodoPago || '—'}
                        {displayObs !== '' ? ` · ${displayObs}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center justify-end gap-2 shrink-0">
                      <span className="hidden sm:inline text-xs sm:text-sm font-bold text-[#15803D] tabular-nums whitespace-nowrap">
                        {formatCurrency(group.totalImporte, group.moneda)}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onPrintDocument(
                              isPlanPayment
                                ? buildPaymentReceiptDoc(p, targetDeuda, acreedor)
                                : buildAccumulatedPaymentReceiptDoc(group, acreedor)
                            )
                          }
                          className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          title="Ver o imprimir recibo"
                        >
                          <Receipt className="h-3.5 w-3.5 text-[#15803D]" />
                          <span>Recibo</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditPagoGroup(group)}
                          className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center cursor-pointer"
                          title="Editar pago"
                        >
                          <Pencil className="h-3.5 w-3.5 text-slate-700" />
                        </button>
                        {!isPlanPayment && (
                          <button
                            type="button"
                            onClick={() => requestDeletePagoGroup(group, true)}
                            className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                            title="Eliminar pago"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };

  // ============================================================================
  // SUB-VIEWS: CLIENTES, PLANES DE PAGO, REGISTRO GENERAL
  // ============================================================================

  const renderAcreedoresList = () => (
    <div className="space-y-3">
      <div className="bg-white rounded-2xl border border-slate-200/90 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-xs">
        <div className="grid grid-cols-[1fr_auto] gap-2 flex-1">
          <div className="relative min-w-0">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={acreedorSearch}
              onChange={(e) => setAcreedorSearch(e.target.value)}
              placeholder="Buscar cliente..."
              className={`w-full pl-8 pr-3 ${ADMIN_INPUT_CLASS}`}
            />
          </div>
          <CustomSelect
            value={acreedorFilter}
            onChange={(val) =>
              setAcreedorFilter(val as 'activos' | 'todos' | 'inactivos')
            }
            ariaLabel="Filtrar clientes"
            sheetTitle="Filtrar clientes"
            size="md"
            className="min-w-[112px]"
            buttonClassName="font-semibold"
            options={[
              { value: 'activos', label: 'Activos' },
              { value: 'todos', label: 'Todos' },
              { value: 'inactivos', label: 'Inactivos' },
            ]}
          />
        </div>

        <button
          type="button"
          onClick={openNewAcreedor}
          className="h-9 px-3.5 rounded-xl border border-[#BBD8C6] bg-white hover:bg-[#F0FDF4] text-[#15803D] text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition"
        >
          <UserPlus className="h-4 w-4 text-[#15803D]" />
          <span>Nuevo cliente</span>
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs">
        {filteredAcreedores.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No se encontraron clientes.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredAcreedores.map((acr) => {
              const bal = acreedorBalances.get(acr.ID) || {
                saldoBs: 0,
                saldoUsd: 0,
                normalBs: 0,
                normalUsd: 0,
                planBs: 0,
                planUsd: 0,
                hasNormalBs: false,
                hasNormalUsd: false,
                activas: 0,
                canceladas: 0,
                activePlanCount: 0,
              };
              const hasBs = Math.abs(bal.saldoBs) > 0.004;
              const hasUsd = Math.abs(bal.saldoUsd) > 0.004;

              return (
                <div
                  key={acr.ID}
                  className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-slate-50/75 transition"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAcreedorId(acr.ID);
                      scrollAdminToTop();
                    }}
                    className="flex-1 min-w-0 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 leading-tight truncate">
                        {acr.Nombre}
                        {!acr.Activo && (
                          <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                            (Inactivo)
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                        {bal.saldoBs < -0.004 || bal.saldoUsd < -0.004
                          ? 'Saldo a favor de Tienda Ibnias'
                          : bal.activas > 0
                            ? `${bal.activas} deuda${bal.activas === 1 ? '' : 's'} activa${bal.activas === 1 ? '' : 's'}`
                            : bal.canceladas > 0
                              ? `${bal.canceladas} cancelada${bal.canceladas === 1 ? '' : 's'}`
                              : 'Sin deudas'}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      {hasBs && (
                        <p
                          className={`text-xs sm:text-sm font-bold leading-tight tabular-nums whitespace-nowrap ${
                            bal.saldoBs < -0.004
                              ? ADMIN_FIN_TONE.salesText
                              : ADMIN_FIN_TONE.pendingText
                          }`}
                        >
                          {formatBs(bal.saldoBs)}
                        </p>
                      )}
                      {hasUsd && (
                        <p
                          className={`text-xs sm:text-sm font-bold leading-tight tabular-nums whitespace-nowrap ${
                            bal.saldoUsd < -0.004
                              ? ADMIN_FIN_TONE.salesText
                              : ADMIN_FIN_TONE.pendingText
                          }`}
                        >
                          {formatUsd(bal.saldoUsd)}
                        </p>
                      )}
                      {!hasBs && !hasUsd && (
                        <p className="text-xs font-medium text-[#64748B] whitespace-nowrap">
                          Sin saldo
                        </p>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0 pl-1">
                    <button
                      type="button"
                      onClick={() => handleToggleAcreedorActivo(acr)}
                      className={`hidden sm:flex h-7 w-7 rounded-lg border border-slate-200 bg-white items-center justify-center cursor-pointer ${
                        acr.Activo
                          ? 'text-[#15803D] hover:bg-emerald-50'
                          : 'text-slate-400 hover:bg-slate-50'
                      }`}
                      title={acr.Activo ? 'Desactivar' : 'Activar'}
                    >
                      <Power className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => requestDeleteAcreedor(acr)}
                      className="hidden sm:flex h-7 w-7 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-[#B91C1C] items-center justify-center cursor-pointer"
                      title="Eliminar"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <ChevronRight className="h-4 w-4 text-slate-400 sm:hidden" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  const renderPlanesList = () => (
    <div className="space-y-3">
      {/* Sección 1: Planes de pago activos */}
      <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs">
        <div
          data-loans-section-header="planes"
          className="px-3.5 py-2.5 border-b border-[#BFDBFE]/80 bg-[#EAF1FC] flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-1 h-4 rounded-full bg-[#1D4ED8] shrink-0" aria-hidden="true" />
            <CalendarClock className="h-3.5 w-3.5 text-[#1D4ED8] shrink-0" />
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#1D4ED8] truncate">
              PLANES DE PAGO
            </h3>
          </div>
          <span className="text-[11px] font-semibold text-[#1D4ED8] tabular-nums shrink-0">
            {activePlanDebts.length} activo{activePlanDebts.length === 1 ? '' : 's'}
          </span>
        </div>
        {activePlanDebts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No existen préstamos con plan de pago activos.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {activePlanDebts.map((d) => {
              const acr = acreedorById.get(d.AcreedorID);
              const saldo = saldoByDeudaId.get(d.ID) ?? 0;
              const nextCuota = getNextPendingCuota(d.ID);
              const nextIso = nextCuota ? normalizeToISODate(nextCuota.FechaProgramada) : '';
              const isOverdue = Boolean(nextIso) && nextIso < todayISO;
              const cleanDetail = cleanTechnicalNormalDetail(d.Detalle) || d.Detalle;

              return (
                <button
                  key={d.ID}
                  type="button"
                  data-plan-list-row="true"
                  onClick={() => {
                    setSelectedDeudaId(d.ID);
                    scrollAdminToTop();
                  }}
                  className="w-full px-3.5 py-2.5 bg-white text-left hover:bg-slate-50 transition flex items-center justify-between gap-2.5 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 leading-tight truncate">
                      {acr?.Nombre || 'Cliente'}{' '}
                      <span className="font-normal text-slate-500">· {cleanDetail}</span>
                    </p>
                    <p className="text-[11px] leading-tight mt-0.5 tabular-nums whitespace-nowrap">
                      {nextCuota ? (
                        <span
                          className={`font-semibold ${
                            isOverdue ? 'text-[#B91C1C]' : 'text-[#B45309]'
                          }`}
                        >
                          {isOverdue ? 'Vencida' : 'Próx.'} {formatDateES(nextCuota.FechaProgramada)}
                        </span>
                      ) : (
                        <span className="text-slate-500">Plan de pago</span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="text-right">
                      <p
                        className={`text-xs sm:text-sm font-bold leading-tight tabular-nums whitespace-nowrap ${
                          saldo > 0 ? ADMIN_FIN_TONE.pendingText : ADMIN_FIN_TONE.zeroText
                        }`}
                      >
                        <span className="font-medium text-slate-500 text-[11px] mr-1">Saldo:</span>
                        {formatCurrency(saldo, d.Moneda)}
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Sección 2: Préstamos normales activos agrupados por cliente */}
      <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs">
        <div
          data-loans-section-header="normales"
          className="px-3.5 py-2.5 border-b border-[#FDE68A]/90 bg-[#FDF0E2] flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-1 h-4 rounded-full bg-[#B45309] shrink-0" aria-hidden="true" />
            <Wallet className="h-3.5 w-3.5 text-[#B45309] shrink-0" />
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#B45309] truncate">
              PRÉSTAMOS NORMALES
            </h3>
          </div>
          <span className="text-[11px] font-semibold text-[#B45309] tabular-nums shrink-0">
            {normalLoanClientGroups.length} cliente
            {normalLoanClientGroups.length === 1 ? '' : 's'}
          </span>
        </div>
        {normalLoanClientGroups.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No existen préstamos normales activos.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {normalLoanClientGroups.map((group) => {
              const hasBs = Math.abs(group.saldoBs) > 0.004;
              const hasUsd = Math.abs(group.saldoUsd) > 0.004;
              return (
                <button
                  key={group.acreedorId}
                  type="button"
                  onClick={() => {
                    setSelectedAcreedorId(group.acreedorId);
                    scrollAdminToTop();
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-slate-50 transition flex items-center justify-between gap-2.5 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 leading-tight truncate">
                      {group.nombre}
                    </p>
                    <p className="text-[11px] text-slate-500 leading-tight mt-0.5 tabular-nums">
                      {group.saldoBs < -0.004 || group.saldoUsd < -0.004
                        ? 'Saldo a favor de Tienda Ibnias'
                        : `${group.activeCount} deuda${group.activeCount === 1 ? '' : 's'} activa${group.activeCount === 1 ? '' : 's'}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="text-right">
                      {hasBs && (
                        <p
                          className={`text-xs sm:text-sm font-bold leading-tight tabular-nums whitespace-nowrap ${
                            group.saldoBs < -0.004
                              ? ADMIN_FIN_TONE.salesText
                              : ADMIN_FIN_TONE.pendingText
                          }`}
                        >
                          {formatBs(group.saldoBs)}
                        </p>
                      )}
                      {hasUsd && (
                        <p
                          className={`text-xs sm:text-sm font-bold leading-tight tabular-nums whitespace-nowrap ${
                            group.saldoUsd < -0.004
                              ? ADMIN_FIN_TONE.salesText
                              : ADMIN_FIN_TONE.pendingText
                          }`}
                        >
                          {formatUsd(group.saldoUsd)}
                        </p>
                      )}
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  const renderRegistroFilterFields = () => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center gap-2">
      <CustomSelect
        value={regFilterType}
        onChange={(val) => setRegFilterType(val as 'anio' | 'mes' | 'rango')}
        size="sm"
        ariaLabel="Tipo de periodo"
        sheetTitle="Filtrar periodo"
        className="w-full lg:w-[126px]"
        buttonClassName="font-semibold"
        options={[
          { value: 'anio', label: 'Por año' },
          { value: 'mes', label: 'Por mes' },
          { value: 'rango', label: 'Por fechas' },
        ]}
      />

      {regFilterType !== 'rango' && (
        <CustomSelect
          value={regAnio}
          onChange={(val) => setRegAnio(Number(val))}
          size="sm"
          ariaLabel="Año"
          sheetTitle="Seleccionar año"
          className="w-full lg:w-[96px]"
          buttonClassName="font-semibold tabular-nums"
          options={yearOptions}
        />
      )}

      {regFilterType === 'mes' && (
        <CustomSelect
          value={regMes}
          onChange={(val) => setRegMes(Number(val))}
          size="sm"
          ariaLabel="Mes"
          sheetTitle="Seleccionar mes"
          className="w-full lg:w-[136px]"
          buttonClassName="font-semibold"
          options={MONTH_NAMES_ES.map((m, i) => ({
            value: String(i + 1),
            label: m,
          }))}
        />
      )}

      {regFilterType === 'rango' && (
        <>
          <input
            type="date"
            value={regDesde}
            onChange={(e) => setRegDesde(e.target.value)}
            className={`${ADMIN_INPUT_CLASS} h-9 px-2.5 text-xs`}
          />
          <input
            type="date"
            value={regHasta}
            onChange={(e) => setRegHasta(e.target.value)}
            className={`${ADMIN_INPUT_CLASS} h-9 px-2.5 text-xs`}
          />
        </>
      )}

      <CustomSelect
        value={regAcreedorId}
        onChange={setRegAcreedorId}
        size="sm"
        ariaLabel="Cliente"
        sheetTitle="Filtrar cliente"
        className="w-full lg:w-[190px]"
        options={[
          { value: '', label: 'Todos los clientes' },
          ...adminData.acreedores.map((a) => ({ value: a.ID, label: a.Nombre })),
        ]}
      />

      <CustomSelect
        value={regMetodo}
        onChange={setRegMetodo}
        size="sm"
        ariaLabel="Método de pago"
        sheetTitle="Filtrar método"
        className="w-full lg:w-[180px]"
        options={[
          { value: '', label: 'Todos los métodos' },
          ...PAYMENT_METHODS.map((m) => ({ value: m, label: m })),
        ]}
      />
    </div>
  );

  const renderRegistroGeneral = () => (
    <div className="space-y-3">
      {/* Barra de filtros claramente separada de la acción Compartir (ubicada en el encabezado fijo) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-2.5 sm:p-3 shadow-xs">
        <div className="lg:hidden">
          <button
            type="button"
            onClick={() => setRegFilterModalOpen(true)}
            className={`w-full h-10 px-3.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 ${ADMIN_BTN_SECONDARY}`}
          >
            <Filter className="h-4 w-4 text-slate-600" />
            <span>Filtros</span>
          </button>
        </div>

        <div className="hidden lg:block">{renderRegistroFilterFields()}</div>
      </div>

      {registroError && (
        <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {registroError}
        </div>
      )}

      {/* Tarjeta única de resultados (#13, #14) */}
      <div className={ADMIN_CARD_CLASS + ' overflow-x-clip bg-white'}>
        <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white rounded-t-2xl grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <p className="text-[11px] text-slate-500">Préstamos (Bs)</p>
            <p
              className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                !hasRegistroData
                  ? 'text-slate-400'
                  : registroCurrencyTotals.prestamosBs > 0
                    ? 'text-slate-900'
                    : ADMIN_FIN_TONE.zeroText
              }`}
            >
              {hasRegistroData ? formatBs(registroCurrencyTotals.prestamosBs) : '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Devoluciones (Bs)</p>
            <p
              className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                !hasRegistroData
                  ? 'text-slate-400'
                  : registroCurrencyTotals.devolucionesBs > 0
                    ? ADMIN_FIN_TONE.expenseText
                    : ADMIN_FIN_TONE.zeroText
              }`}
            >
              {hasRegistroData ? formatBs(registroCurrencyTotals.devolucionesBs) : '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Préstamos (USD)</p>
            <p
              className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                !hasRegistroData
                  ? 'text-slate-400'
                  : registroCurrencyTotals.prestamosUsd > 0
                    ? 'text-slate-900'
                    : ADMIN_FIN_TONE.zeroText
              }`}
            >
              {hasRegistroData ? formatUsd(registroCurrencyTotals.prestamosUsd) : '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Devoluciones (USD)</p>
            <p
              className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                !hasRegistroData
                  ? 'text-slate-400'
                  : registroCurrencyTotals.devolucionesUsd > 0
                    ? ADMIN_FIN_TONE.expenseText
                    : ADMIN_FIN_TONE.zeroText
              }`}
            >
              {hasRegistroData ? formatUsd(registroCurrencyTotals.devolucionesUsd) : '—'}
            </p>
          </div>
        </div>

        {!hasRegistroData && registroLoading ? (
          <div className="p-8 text-center">
            <Loader2 className="h-5 w-5 text-blue-600 animate-spin mx-auto" />
          </div>
        ) : filteredRegistroRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Sin movimientos en el periodo seleccionado.
          </div>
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
                  {filteredRegistroRows.map((r, i) => (
                    <tr key={`${r.fecha}-${r.nombre}-${i}`} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 tabular-nums whitespace-nowrap text-slate-700">
                        {formatDateES(r.fecha)}
                      </td>
                      <td className="py-2 px-2.5 font-bold text-slate-900">{r.nombre}</td>
                      <td className="py-2 px-2.5 text-slate-600">{r.detalle}</td>
                      <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">
                        {r.metodo || '—'}
                      </td>
                      <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-900">
                        {formatRegistroAmount(r.prestamoOriginal, r.moneda)}
                      </td>
                      <td
                        className={`py-2 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold ${ADMIN_FIN_TONE.expenseText}`}
                      >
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

            {/* Lista compacta móvil */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredRegistroRows.map((r, i) => {
                const isPrestamo = r.prestamoOriginal > 0;
                return (
                  <div
                    key={`${r.fecha}-${r.nombre}-${i}`}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{r.nombre}</p>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {formatDateES(r.fecha)} · {r.detalle}
                        {r.metodo ? ` · ${r.metodo}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                          isPrestamo ? 'text-slate-900' : ADMIN_FIN_TONE.expenseText
                        }`}
                      >
                        {isPrestamo
                          ? `+ ${formatRegistroAmount(r.prestamoOriginal, r.moneda)}`
                          : formatRegistroAmount(r.devolucionOriginal, r.moneda)}
                      </p>
                      {r.tc && r.tc !== 1 && (
                        <p className="text-[10px] text-slate-400 tabular-nums whitespace-nowrap">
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
      </div>
    </div>
  );

  // Resumen compacto compartido (Bs + USD + acciones principales simétricas)
  const renderTopSummary = () => (
    <div className={ADMIN_CARD_CLASS + ' p-3.5'} data-cxp-summary-card="true">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-[11px] font-medium text-slate-500">
            {globalBalances.saldoBs < -0.004 ? 'Saldo a favor en Bs' : 'Pendiente en Bs'}
          </p>
          <p
            className={`text-lg font-bold tabular-nums whitespace-nowrap mt-0.5 ${
              globalBalances.saldoBs < -0.004
                ? ADMIN_FIN_TONE.salesText
                : globalBalances.saldoBs > 0.004
                  ? ADMIN_FIN_TONE.pendingText
                  : ADMIN_FIN_TONE.zeroText
            }`}
          >
            {formatBs(globalBalances.saldoBs)}
          </p>
        </div>
        <div className="text-right sm:text-left">
          <p className="text-[11px] font-medium text-slate-500">
            {globalBalances.saldoUsd < -0.004 ? 'Saldo a favor en USD' : 'Pendiente en USD'}
          </p>
          <p
            className={`text-lg font-bold tabular-nums whitespace-nowrap mt-0.5 ${
              globalBalances.saldoUsd < -0.004
                ? ADMIN_FIN_TONE.salesText
                : globalBalances.saldoUsd > 0.004
                  ? ADMIN_FIN_TONE.pendingText
                  : ADMIN_FIN_TONE.zeroText
            }`}
          >
            {formatUsd(globalBalances.saldoUsd)}
          </p>
        </div>
      </div>
    </div>
  );

  const selectedPagoDeuda = adminData.deudas.find((d) => d.ID === pagoForm.DeudaID) || null;
  const activePlanDebtsForPago = useMemo(
    () =>
      adminData.deudas.filter(
        (d) =>
          d.Modalidad === 'PLAN' &&
          d.Estado === 'ACTIVA' &&
          (saldoByDeudaId.get(d.ID) ?? 0) > 0.004 &&
          (!pagoForm.AcreedorID || d.AcreedorID === pagoForm.AcreedorID)
      ),
    [adminData.deudas, pagoForm.AcreedorID, saldoByDeudaId]
  );

  const pagoClientSummary = pagoForm.AcreedorID
    ? clientSummaries.get(pagoForm.AcreedorID)
    : undefined;
  const isNormalAccumPayment = pagoForm.TargetType === 'NORMAL_ACCUM';
  const pagoCurrency: DeudaMoneda = isNormalAccumPayment
    ? pagoForm.Moneda
    : selectedPagoDeuda?.Moneda || 'BS';

  const currentNormalBalanceForPago = useMemo(() => {
    if (!pagoForm.AcreedorID || !isNormalAccumPayment) return 0;
    return pagoCurrency === 'USD'
      ? pagoClientSummary?.normalUsd ?? 0
      : pagoClientSummary?.normalBs ?? 0;
  }, [pagoForm.AcreedorID, isNormalAccumPayment, pagoCurrency, pagoClientSummary]);

  const parsedPagoImporte = parseInputNumber(pagoForm.ImportePago);
  const resultingNormalBalancePreview = useMemo(() => {
    const imp =
      Number.isFinite(parsedPagoImporte) && parsedPagoImporte > 0 ? parsedPagoImporte : 0;
    return round2(currentNormalBalanceForPago - imp);
  }, [currentNormalBalanceForPago, parsedPagoImporte]);

  if (isInitialLoading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
        <Loader2 className="h-6 w-6 text-blue-600 animate-spin mx-auto mb-2" />
        <p className="text-xs font-medium text-slate-600">Cargando cuentas por pagar...</p>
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

      {/* Si hay ficha individual de deuda o cliente abierta, mostrarla */}
      {selectedDeuda ? (
        renderDeudaDetail(selectedDeuda)
      ) : selectedAcreedor ? (
        renderAcreedorDetail(selectedAcreedor)
      ) : activeSection === 'home' ? (
        <div className="space-y-3" data-cxp-home="true">
          {/* 1. Tarjeta de resumen de saldos */}
          {renderTopSummary()}

          {/* 2. Botón principal rojo institucional a todo el ancho: Registrar pago */}
          <button
            type="button"
            data-submenu-variant="primary"
            onClick={() => openPaymentModal()}
            className="group w-full rounded-2xl border border-[#D20201] bg-[#D20201] hover:bg-[#B80201] active:bg-[#9E0101] px-4 py-3.5 text-left shadow-sm transition-all duration-150 flex items-center justify-between gap-3 cursor-pointer touch-manipulation"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-xl bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
                <CreditCard className="h-5 w-5 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white leading-tight truncate">
                  Registrar pago
                </p>
                <p className="text-xs text-white/85 leading-tight mt-0.5 truncate">
                  Realizar pagos a clientes.
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-white/90 group-hover:translate-x-0.5 transition-transform shrink-0" />
          </button>

          {/* 3. Fila de 2 botones secundarios: Nueva deuda y Nuevo cliente */}
          <div className="grid grid-cols-2 gap-2" data-cxp-secondary-actions="true">
            <button
              type="button"
              onClick={() => openNewDeuda()}
              className="group h-12 px-3 rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50/90 hover:border-slate-300 shadow-xs text-left transition flex items-center gap-2.5 cursor-pointer touch-manipulation"
            >
              <span className="h-8 w-8 rounded-xl liquid-glass-icon flex items-center justify-center shrink-0">
                <Plus className="h-4 w-4" />
              </span>
              <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                Nueva deuda
              </span>
            </button>
            <button
              type="button"
              onClick={openNewAcreedor}
              className="group h-12 px-3 rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50/90 hover:border-slate-300 shadow-xs text-left transition flex items-center gap-2.5 cursor-pointer touch-manipulation"
            >
              <span className="h-8 w-8 rounded-xl liquid-glass-icon flex items-center justify-center shrink-0">
                <UserPlus className="h-4 w-4" />
              </span>
              <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                Nuevo cliente
              </span>
            </button>
          </div>

          {/* 4. Tarjetas secundarias de navegación */}
          <AdminSubmenuGrid
            items={[
              {
                id: 'planes',
                title: 'Préstamos',
                meta: `${activePlanDebts.length} plan${activePlanDebts.length === 1 ? '' : 'es'} · ${normalLoanClientGroups.length} cliente${normalLoanClientGroups.length === 1 ? '' : 's'} normales`,
                icon: <CalendarClock />,
                variant: 'secondary',
                onClick: () => {
                  setActiveSection('planes');
                  scrollAdminToTop();
                },
              },
              {
                id: 'acreedores',
                title: 'Clientes',
                meta: `${adminData.acreedores.filter((a) => a.Activo).length} activos`,
                icon: <UserRound />,
                variant: 'secondary',
                onClick: () => {
                  setActiveSection('acreedores');
                  scrollAdminToTop();
                },
              },
              {
                id: 'registro',
                title: 'Registro general',
                meta: 'Movimientos y extractos',
                icon: <FileText />,
                variant: 'secondary',
                onClick: () => {
                  setActiveSection('registro');
                  scrollAdminToTop();
                },
              },
            ]}
          />
        </div>
      ) : (
        <div className="space-y-3">
          <MobileSubScreenHeader
            title={
              activeSection === 'acreedores'
                ? 'Clientes'
                : activeSection === 'planes'
                  ? 'Préstamos'
                  : 'Registro general'
            }
            subtitle={activeSection === 'registro' ? registroPeriodLabel : undefined}
            onBack={() => {
              setActiveSection('home');
              scrollAdminToTop();
            }}
            rightActions={
              activeSection === 'registro' ? (
                <AdminShareMenuButton
                  disabled={registroLoading}
                  getDocument={buildRegistroGeneralDoc}
                  onPrint={handlePrintRegistroGeneral}
                  onExportExcel={handleExportRegistroExcel}
                />
              ) : undefined
            }
          />
          {activeSection === 'acreedores' && renderAcreedoresList()}
          {activeSection === 'planes' && renderPlanesList()}
          {activeSection === 'registro' && renderRegistroGeneral()}
        </div>
      )}

      {/* ==================== MODAL SELECTOR DE EXTRACTO DE CLIENTE ==================== */}
      {acreedorExtractoSelectorOpen && selectedAcreedor && (() => {
        const selectorPlan = resolveClientExtractOptions({
          acreedorId: selectedAcreedor.ID,
          deudas: adminData.deudas,
          pagos: adminData.pagos_deudas,
          saldoByDeudaId,
        });
        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setAcreedorExtractoSelectorOpen(false)}
          >
            <div
              data-client-extract-selector="true"
              className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 truncate">
                    Seleccionar extracto
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    {selectedAcreedor.Nombre} · Elija la cuenta o préstamo a consultar
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAcreedorExtractoSelectorOpen(false)}
                  className="h-8 w-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
                  aria-label="Cerrar selector de extracto"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="p-3 space-y-2 max-h-[70vh] overflow-y-auto">
                {selectorPlan.options.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-client-extract-option={opt.kind}
                    onClick={() => handleSelectClientExtractOption(opt)}
                    className="w-full px-3.5 py-3 rounded-xl border border-slate-200/90 bg-white hover:bg-slate-50 text-left transition flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="h-9 w-9 rounded-xl liquid-glass-icon flex items-center justify-center shrink-0">
                        {opt.kind === 'PLAN' ? (
                          <CalendarClock className="h-4 w-4 text-[#1D4ED8]" />
                        ) : (
                          <Wallet className="h-4 w-4 text-[#B45309]" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                          {opt.label}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">{opt.subtitle}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`text-xs sm:text-sm font-bold tabular-nums whitespace-nowrap ${
                          opt.saldo < -0.004
                            ? ADMIN_FIN_TONE.salesText
                            : opt.saldo > 0.004
                              ? ADMIN_FIN_TONE.pendingText
                              : ADMIN_FIN_TONE.zeroText
                        }`}
                      >
                        {formatCurrency(opt.saldo, opt.moneda)}
                      </span>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ==================== MODAL FILTROS REGISTRO GENERAL (MÓVIL) ==================== */}
      {regFilterModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end justify-center">
          <div className="w-full bg-white rounded-t-2xl shadow-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Filtros de registro</h3>
              <button
                type="button"
                onClick={() => setRegFilterModalOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderRegistroFilterFields()}
            <button
              type="button"
              onClick={() => setRegFilterModalOpen(false)}
              className={`w-full h-10 rounded-xl text-xs font-semibold ${ADMIN_BTN_PRIMARY}`}
            >
              Aplicar filtros
            </button>
          </div>
        </div>
      )}

      {/* ==================== MODAL: CLIENTE ==================== */}
      {acreedorModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingAcreedor ? 'Editar cliente' : 'Nuevo cliente'}
              </h3>
              <button
                type="button"
                onClick={() => setAcreedorModalOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAcreedor} className="p-4 space-y-3">
              {acreedorError && (
                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {acreedorError}
                </p>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nombre</label>
                <input
                  type="text"
                  required
                  value={acreedorForm.Nombre}
                  onChange={(e) => setAcreedorForm((f) => ({ ...f, Nombre: e.target.value }))}
                  className={`w-full px-3 ${ADMIN_INPUT_CLASS}`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Teléfono
                </label>
                <input
                  type="text"
                  value={acreedorForm.Telefono}
                  onChange={(e) => setAcreedorForm((f) => ({ ...f, Telefono: e.target.value }))}
                  placeholder="Opcional"
                  className={`w-full px-3 ${ADMIN_INPUT_CLASS}`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observación
                </label>
                <input
                  type="text"
                  value={acreedorForm.Observacion}
                  onChange={(e) =>
                    setAcreedorForm((f) => ({ ...f, Observacion: e.target.value }))
                  }
                  placeholder="Opcional"
                  className={`w-full px-3 ${ADMIN_INPUT_CLASS}`}
                />
              </div>
              {pendingVerify?.target === 'acreedor' && (
                <WriteStatusNotice
                  status="pending_confirmation"
                  message={pendingVerify.message}
                  verifying={pendingVerify.verifying}
                  onVerify={() => void pendingVerify.retryVerify()}
                />
              )}
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAcreedorModalOpen(false)}
                  className={`h-10 px-4 rounded-xl text-xs font-semibold ${ADMIN_BTN_SECONDARY}`}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={acreedorSaving || pendingVerify?.target === 'acreedor'}
                  className={`h-10 px-5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${ADMIN_BTN_PRIMARY}`}
                >
                  {acreedorSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Guardar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: NUEVA DEUDA ==================== */}
      {deudaModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold text-slate-900">Nueva deuda</h3>
              <button
                type="button"
                onClick={() => setDeudaModalOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDeuda} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {deudaError && (
                  <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    {deudaError}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Cliente
                    </label>
                    <CustomSelect
                      value={deudaForm.AcreedorID}
                      onChange={(val) =>
                        setDeudaForm((f) => ({ ...f, AcreedorID: val }))
                      }
                      size="md"
                      ariaLabel="Cliente"
                      sheetTitle="Seleccionar cliente"
                      placeholder="Seleccionar cliente..."
                      buttonClassName="font-semibold"
                      options={adminData.acreedores.map((a) => ({
                        value: a.ID,
                        label: a.Nombre,
                      }))}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Fecha inicial
                    </label>
                    <input
                      type="date"
                      required
                      value={deudaForm.FechaInicial}
                      onChange={(e) =>
                        setDeudaForm((f) => ({ ...f, FechaInicial: e.target.value }))
                      }
                      className={`w-full px-2.5 ${ADMIN_INPUT_CLASS}`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Detalle / Concepto
                  </label>
                  <input
                    type="text"
                    required
                    value={deudaForm.Detalle}
                    onChange={(e) => setDeudaForm((f) => ({ ...f, Detalle: e.target.value }))}
                    className={`w-full px-3 ${ADMIN_INPUT_CLASS}`}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Modalidad
                    </label>
                    <CustomSelect
                      value={deudaForm.Modalidad}
                      onChange={(val) =>
                        setDeudaForm((f) => ({
                          ...f,
                          Modalidad: val as DeudaModalidad,
                        }))
                      }
                      size="md"
                      ariaLabel="Modalidad"
                      sheetTitle="Modalidad"
                      buttonClassName="font-semibold"
                      options={[
                        { value: 'NORMAL', label: 'Normal' },
                        { value: 'PLAN', label: 'Con plan de pago' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Moneda
                    </label>
                    <CustomSelect
                      value={deudaForm.Moneda}
                      onChange={(val) =>
                        setDeudaForm((f) => ({
                          ...f,
                          Moneda: val as DeudaMoneda,
                          TipoCambioInicial: val === 'BS' ? '1' : f.TipoCambioInicial,
                        }))
                      }
                      size="md"
                      ariaLabel="Moneda"
                      sheetTitle="Moneda"
                      buttonClassName="font-semibold"
                      options={[
                        { value: 'BS', label: 'Bolivianos (Bs)' },
                        { value: 'USD', label: 'Dólares ($)' },
                      ]}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Capital ({deudaForm.Moneda === 'USD' ? '$' : 'Bs'})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      value={deudaForm.CapitalInicial}
                      onChange={(e) =>
                        setDeudaForm((f) => ({ ...f, CapitalInicial: e.target.value }))
                      }
                      onBlur={() =>
                        setDeudaForm((f) => ({
                          ...f,
                          CapitalInicial: formatInputOnBlur(f.CapitalInicial),
                        }))
                      }
                      placeholder="0.00"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-right tabular-nums"
                    />
                  </div>
                  {deudaForm.Moneda === 'USD' ? (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tipo de cambio
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        required
                        value={deudaForm.TipoCambioInicial}
                        onChange={(e) =>
                          setDeudaForm((f) => ({ ...f, TipoCambioInicial: e.target.value }))
                        }
                        onBlur={() =>
                          setDeudaForm((f) => ({
                            ...f,
                            TipoCambioInicial: formatInputOnBlur(f.TipoCambioInicial),
                          }))
                        }
                        placeholder="0.00"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-right tabular-nums"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Método recepción
                      </label>
                      <CustomSelect
                        value={deudaForm.MetodoRecepcion}
                        onChange={(val) =>
                          setDeudaForm((f) => ({
                            ...f,
                            MetodoRecepcion: val as MetodoPago,
                          }))
                        }
                        size="md"
                        ariaLabel="Método de recepción"
                        sheetTitle="Método de recepción"
                        options={PAYMENT_METHODS}
                      />
                    </div>
                  )}
                </div>

                {deudaForm.Moneda === 'USD' && (
                  <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between text-xs">
                    <span className="text-slate-500">Equivalente en Bs</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatBs(
                        calcUsdEquivalentBs(
                          parseInputNumber(deudaForm.CapitalInicial),
                          parseInputNumber(deudaForm.TipoCambioInicial)
                        )
                      )}
                    </span>
                  </div>
                )}

                {deudaForm.Modalidad === 'PLAN' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tasa anual (%)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        required
                        value={deudaForm.TasaAnual}
                        onChange={(e) =>
                          setDeudaForm((f) => ({ ...f, TasaAnual: e.target.value }))
                        }
                        onBlur={() =>
                          setDeudaForm((f) => ({
                            ...f,
                            TasaAnual: formatInputOnBlur(f.TasaAnual),
                          }))
                        }
                        placeholder="0.00"
                        className={`w-full px-3 text-right tabular-nums ${ADMIN_INPUT_CLASS}`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Cuota mensual
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        required
                        value={deudaForm.CuotaMensual}
                        onChange={(e) =>
                          setDeudaForm((f) => ({ ...f, CuotaMensual: e.target.value }))
                        }
                        onBlur={() =>
                          setDeudaForm((f) => ({
                            ...f,
                            CuotaMensual: formatInputOnBlur(f.CuotaMensual),
                          }))
                        }
                        placeholder="0.00"
                        className={`w-full px-3 text-right tabular-nums ${ADMIN_INPUT_CLASS}`}
                      />
                    </div>
                  </div>
                )}

                {deudaForm.Moneda === 'USD' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Método recepción
                    </label>
                    <CustomSelect
                      value={deudaForm.MetodoRecepcion}
                      onChange={(val) =>
                        setDeudaForm((f) => ({
                          ...f,
                          MetodoRecepcion: val as MetodoPago,
                        }))
                      }
                      size="md"
                      ariaLabel="Método de recepción"
                      sheetTitle="Método de recepción"
                      options={PAYMENT_METHODS}
                    />
                  </div>
                )}
              </div>

              {pendingVerify?.target === 'deuda' && (
                <div className="px-4 pt-2 shrink-0">
                  <WriteStatusNotice
                    status="pending_confirmation"
                    message={pendingVerify.message}
                    verifying={pendingVerify.verifying}
                    onVerify={() => void pendingVerify.retryVerify()}
                  />
                </div>
              )}

              <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setDeudaModalOpen(false)}
                  className={`h-10 px-4 rounded-xl text-xs font-semibold ${ADMIN_BTN_SECONDARY}`}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={
                    deudaSaving ||
                    !deudaForm.AcreedorID ||
                    pendingVerify?.target === 'deuda' ||
                    !deudaForm.FechaInicial ||
                    !deudaForm.Detalle.trim() ||
                    !(
                      Number.isFinite(parseInputNumber(deudaForm.CapitalInicial)) &&
                      parseInputNumber(deudaForm.CapitalInicial) > 0
                    ) ||
                    (deudaForm.Moneda === 'USD' &&
                      !(
                        Number.isFinite(parseInputNumber(deudaForm.TipoCambioInicial)) &&
                        parseInputNumber(deudaForm.TipoCambioInicial) > 0
                      )) ||
                    (deudaForm.Modalidad === 'PLAN' &&
                      (!(
                        Number.isFinite(parseInputNumber(deudaForm.TasaAnual)) &&
                        parseInputNumber(deudaForm.TasaAnual) >= 0
                      ) ||
                        !(
                          Number.isFinite(parseInputNumber(deudaForm.CuotaMensual)) &&
                          parseInputNumber(deudaForm.CuotaMensual) > 0
                        )))
                  }
                  className={`h-10 px-5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${ADMIN_BTN_PRIMARY}`}
                >
                  {deudaSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Guardar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: REGISTRAR PAGO ==================== */}
      {pagoModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold text-slate-900">
                {!isNormalAccumPayment && pagoMode === 'EXTRAORDINARIO'
                  ? 'Pago extraordinario'
                  : !isNormalAccumPayment && pagoMode === 'PROGRAMADO'
                    ? 'Pagar cuota programada'
                    : 'Registrar pago'}
              </h3>
              <button
                type="button"
                onClick={() => setPagoModalOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {savedPaymentReceiptDoc ? (
              <div className="p-5 text-center space-y-3">
                <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" />
                <p className="text-sm font-bold text-slate-900">Pago registrado</p>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const doc = savedPaymentReceiptDoc;
                      setPagoModalOpen(false);
                      setSavedPaymentReceiptDoc(null);
                      onPrintDocument(doc);
                    }}
                    className={`h-10 px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${ADMIN_BTN_PRIMARY}`}
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Ver recibo</span>
                  </button>
                  <AdminShareMenuButton
                    document={savedPaymentReceiptDoc}
                    onPrint={() => {
                      const doc = savedPaymentReceiptDoc;
                      setPagoModalOpen(false);
                      setSavedPaymentReceiptDoc(null);
                      onPrintDocument(doc);
                    }}
                    ariaLabel="Compartir o guardar recibo"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPagoModalOpen(false);
                      setSavedPaymentReceiptDoc(null);
                    }}
                    className={`h-10 px-4 rounded-xl text-xs font-semibold ${ADMIN_BTN_SECONDARY}`}
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSavePago} className="flex flex-col flex-1 min-h-0">
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {pagoError && (
                    <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                      {pagoError}
                    </p>
                  )}

                  <div className={`grid grid-cols-1 ${activePlanDebtsForPago.length > 0 && pagoForm.AcreedorID ? 'sm:grid-cols-2' : ''} gap-2.5`}>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Cliente
                      </label>
                      <CustomSelect
                        value={pagoForm.AcreedorID}
                        onChange={(val) => {
                          if (!val) {
                            setPagoMode('ACUMULADO');
                            setPagoForm((f) => ({
                              ...f,
                              AcreedorID: '',
                              TargetType: 'NORMAL_ACCUM',
                              Moneda: 'BS',
                              DeudaID: '',
                              CuotaID: '',
                              ImportePago: '',
                              TipoCambio: '1',
                            }));
                            return;
                          }
                          const resolved = resolveDefaultPaymentSelection(val);
                          setPagoMode(resolved.mode);
                          setPagoForm((f) => ({
                            ...f,
                            AcreedorID: val,
                            TargetType: resolved.targetType,
                            Moneda: resolved.moneda,
                            DeudaID: resolved.deudaId,
                            CuotaID: resolved.cuotaId,
                            ImportePago: resolved.importe,
                            TipoCambio: resolved.tc,
                          }));
                        }}
                        size="md"
                        ariaLabel="Cliente"
                        sheetTitle="Seleccionar cliente"
                        placeholder="Seleccionar cliente..."
                        options={adminData.acreedores.map((a) => ({
                          value: a.ID,
                          label: a.Nombre,
                        }))}
                      />
                    </div>

                    {pagoForm.AcreedorID && activePlanDebtsForPago.length > 0 && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Tipo de cuenta
                        </label>
                        <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl h-10">
                          <button
                            type="button"
                            onClick={() => {
                              const resolvedMoneda: DeudaMoneda =
                                pagoClientSummary?.hasNormalUsd && !pagoClientSummary?.hasNormalBs
                                  ? 'USD'
                                  : 'BS';
                              setPagoMode('ACUMULADO');
                              setPagoForm((f) => ({
                                ...f,
                                TargetType: 'NORMAL_ACCUM',
                                Moneda: resolvedMoneda,
                                DeudaID: '',
                                CuotaID: '',
                                ImportePago: '',
                                TipoCambio: resolvedMoneda === 'USD' ? f.TipoCambio : '1',
                              }));
                            }}
                            className={`rounded-lg text-xs font-semibold transition cursor-pointer ${
                              isNormalAccumPayment
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600'
                            }`}
                          >
                            Cuenta normal
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePagoPlanDeudaChange(activePlanDebtsForPago[0].ID)}
                            className={`rounded-lg text-xs font-semibold transition cursor-pointer ${
                              !isNormalAccumPayment
                                ? 'bg-white text-blue-700 shadow-xs'
                                : 'text-slate-600'
                            }`}
                          >
                            Plan de pagos
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {pagoForm.AcreedorID && isNormalAccumPayment && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                          Moneda de operación
                        </span>
                        <div className="inline-flex rounded-lg bg-slate-200/75 p-0.5">
                          {(['BS', 'USD'] as DeudaMoneda[]).map((mon) => (
                            <button
                              key={mon}
                              type="button"
                              onClick={() => {
                                const usdLoan =
                                  mon === 'USD'
                                    ? adminData.deudas.find(
                                        (d) =>
                                          d.AcreedorID === pagoForm.AcreedorID &&
                                          d.Modalidad === 'NORMAL' &&
                                          d.Moneda === 'USD'
                                      )
                                    : undefined;
                                setPagoForm((f) => ({
                                  ...f,
                                  Moneda: mon,
                                  TipoCambio:
                                    mon === 'BS'
                                      ? '1'
                                      : usdLoan?.TipoCambioInicial
                                        ? formatExchangeRate(usdLoan.TipoCambioInicial)
                                        : f.TipoCambio !== '1'
                                          ? f.TipoCambio
                                          : '',
                                }));
                              }}
                              className={`h-7 px-3 rounded-md text-xs font-semibold transition cursor-pointer ${
                                pagoForm.Moneda === mon
                                  ? 'bg-white text-slate-900 shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {mon === 'BS' ? 'Bs' : 'USD ($)'}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80">
                        <span className="text-xs text-slate-600">
                          {currentNormalBalanceForPago < -0.004
                            ? 'Saldo actual a favor'
                            : 'Saldo acumulado actual'}
                        </span>
                        <div className="text-right">
                          <span
                            className={`text-sm font-bold tabular-nums ${
                              currentNormalBalanceForPago < -0.004
                                ? ADMIN_FIN_TONE.salesText
                                : currentNormalBalanceForPago > 0.004
                                  ? ADMIN_FIN_TONE.pendingText
                                  : ADMIN_FIN_TONE.zeroText
                            }`}
                          >
                            {formatCurrency(currentNormalBalanceForPago, pagoCurrency)}
                          </span>
                          {currentNormalBalanceForPago < -0.004 && (
                            <p className="text-[10px] font-semibold text-[#15803D]">
                              Saldo a favor de Tienda Ibnias
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {!isNormalAccumPayment && activePlanDebtsForPago.length > 0 && (
                    <div className="space-y-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Préstamo con plan de pagos
                        </label>
                        <CustomSelect
                          value={pagoForm.DeudaID}
                          onChange={handlePagoPlanDeudaChange}
                          size="md"
                          ariaLabel="Préstamo con plan de pagos"
                          sheetTitle="Seleccionar préstamo"
                          options={activePlanDebtsForPago.map((d) => ({
                            value: d.ID,
                            label: `${d.Detalle} (${formatCurrency(saldoByDeudaId.get(d.ID) ?? 0, d.Moneda)})`,
                          }))}
                        />
                      </div>

                      {selectedPagoDeuda?.Modalidad === 'PLAN' && (
                        <div className="inline-flex rounded-xl bg-slate-100 p-1">
                          <button
                            type="button"
                            onClick={() => {
                              const nextC = getNextPendingCuota(selectedPagoDeuda.ID);
                              setPagoMode('PROGRAMADO');
                              setPagoForm((f) => ({
                                ...f,
                                CuotaID: nextC?.ID || '',
                                ImportePago: nextC ? formatNumber(nextC.PagoPrevisto) : '',
                                Detalle: '',
                              }));
                            }}
                            className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                              pagoMode === 'PROGRAMADO'
                                ? 'bg-white text-blue-700 shadow-xs'
                                : 'text-slate-600'
                            }`}
                          >
                            Cuota programada
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPagoMode('EXTRAORDINARIO');
                              setPagoForm((f) => ({
                                ...f,
                                ImportePago: '',
                                Detalle: '',
                              }));
                            }}
                            className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                              pagoMode === 'EXTRAORDINARIO'
                                ? 'bg-white text-blue-700 shadow-xs'
                                : 'text-slate-600'
                            }`}
                          >
                            Pago extraordinario
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Fecha real
                      </label>
                      <input
                        type="date"
                        required
                        value={pagoForm.FechaReal}
                        onChange={(e) =>
                          setPagoForm((f) => ({ ...f, FechaReal: e.target.value }))
                        }
                        className={`w-full px-2.5 ${ADMIN_INPUT_CLASS}`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Importe ({pagoCurrency === 'USD' ? '$' : 'Bs'})
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        readOnly={!isNormalAccumPayment && pagoMode === 'PROGRAMADO'}
                        value={pagoForm.ImportePago}
                        onChange={(e) =>
                          setPagoForm((f) => ({ ...f, ImportePago: e.target.value }))
                        }
                        onBlur={() =>
                          setPagoForm((f) => ({
                            ...f,
                            ImportePago: formatInputOnBlur(f.ImportePago),
                          }))
                        }
                        placeholder="0.00"
                        className={`w-full px-3 text-right tabular-nums font-semibold ${ADMIN_INPUT_CLASS} ${
                          !isNormalAccumPayment && pagoMode === 'PROGRAMADO'
                            ? 'bg-slate-50 text-slate-600'
                            : ''
                        }`}
                      />
                    </div>
                  </div>

                  {pagoForm.AcreedorID && isNormalAccumPayment && (
                    <div
                      className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                        resultingNormalBalancePreview < -0.004
                          ? 'bg-[#EDF6F0]/75 border-emerald-200/80'
                          : 'bg-slate-50 border-slate-200/80'
                      }`}
                    >
                      <div>
                        <span className="text-slate-600 font-medium">Saldo resultante</span>
                        {resultingNormalBalancePreview < -0.004 && (
                          <p className="text-[11px] font-semibold text-[#15803D]">
                            Saldo a favor de Tienda Ibnias
                          </p>
                        )}
                      </div>
                      <span
                        className={`font-bold text-sm tabular-nums ${
                          resultingNormalBalancePreview < -0.004
                            ? ADMIN_FIN_TONE.salesText
                            : resultingNormalBalancePreview > 0.004
                              ? ADMIN_FIN_TONE.pendingText
                              : ADMIN_FIN_TONE.zeroText
                        }`}
                      >
                        {formatCurrency(resultingNormalBalancePreview, pagoCurrency)}
                      </span>
                    </div>
                  )}

                  <div className={`grid ${pagoCurrency === 'USD' ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5`}>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Método de pago
                      </label>
                      <CustomSelect
                        value={pagoForm.MetodoPago}
                        onChange={(val) =>
                          setPagoForm((f) => ({
                            ...f,
                            MetodoPago: val as MetodoPago,
                          }))
                        }
                        size="md"
                        ariaLabel="Método de pago"
                        sheetTitle="Método de pago"
                        options={PAYMENT_METHODS}
                      />
                    </div>
                    {pagoCurrency === 'USD' && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Tipo de cambio
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          required
                          value={pagoForm.TipoCambio}
                          onChange={(e) =>
                            setPagoForm((f) => ({ ...f, TipoCambio: e.target.value }))
                          }
                          onBlur={() =>
                            setPagoForm((f) => ({
                              ...f,
                              TipoCambio: formatInputOnBlur(f.TipoCambio),
                            }))
                          }
                          placeholder="0.00"
                          className={`w-full px-3 text-right tabular-nums ${ADMIN_INPUT_CLASS}`}
                        />
                      </div>
                    )}
                  </div>

                  {pagoCurrency === 'USD' && (
                    <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between text-xs">
                      <span className="text-slate-500">Equivalente en Bs</span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {formatBs(
                          calcUsdEquivalentBs(
                            parseInputNumber(pagoForm.ImportePago),
                            parseInputNumber(pagoForm.TipoCambio)
                          )
                        )}
                      </span>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Detalle
                    </label>
                    <input
                      type="text"
                      value={pagoForm.Detalle}
                      onChange={(e) =>
                        setPagoForm((f) => ({ ...f, Detalle: e.target.value }))
                      }
                      placeholder="Opcional"
                      className={`w-full px-3 ${ADMIN_INPUT_CLASS}`}
                    />
                  </div>
                </div>

                {pendingVerify?.target === 'pago' && (
                  <div className="px-4 pt-2 shrink-0">
                    <WriteStatusNotice
                      status="pending_confirmation"
                      message={pendingVerify.message}
                      verifying={pendingVerify.verifying}
                      onVerify={() => void pendingVerify.retryVerify()}
                    />
                  </div>
                )}

                <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPagoModalOpen(false)}
                    className={`h-10 px-4 rounded-xl text-xs font-semibold ${ADMIN_BTN_SECONDARY}`}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={
                      pagoSaving ||
                      !pagoForm.AcreedorID ||
                      pendingVerify?.target === 'pago' ||
                      !pagoForm.FechaReal ||
                      (pagoCurrency === 'USD' &&
                        !(
                          Number.isFinite(parseInputNumber(pagoForm.TipoCambio)) &&
                          parseInputNumber(pagoForm.TipoCambio) > 0
                        )) ||
                      (isNormalAccumPayment || pagoMode === 'EXTRAORDINARIO'
                        ? !(
                            Number.isFinite(parseInputNumber(pagoForm.ImportePago)) &&
                            parseInputNumber(pagoForm.ImportePago) > 0
                          )
                        : !selectedPagoDeuda || !getNextPendingCuota(selectedPagoDeuda.ID)?.ID)
                    }
                    className={`h-10 px-5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${ADMIN_BTN_PRIMARY}`}
                  >
                    {pagoSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Registrar pago</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODAL: EDITAR PRÉSTAMO ==================== */}
      {editingDeuda && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Editar préstamo</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {acreedorById.get(editingDeuda.AcreedorID)?.Nombre || 'Cliente'} ·{' '}
                  {editingDeuda.Modalidad === 'PLAN' ? 'Plan de pagos' : 'Préstamo normal'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDeuda(null)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditDeuda} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {editDeudaError && (
                  <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    {editDeudaError}
                  </p>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Cliente *
                    {editDeudaHasPayments && (
                      <Lock className="inline h-3 w-3 ml-1 text-slate-400" />
                    )}
                  </label>
                  <CustomSelect
                    value={editDeudaForm.AcreedorID}
                    onChange={(val) =>
                      setEditDeudaForm((f) => ({ ...f, AcreedorID: val }))
                    }
                    disabled={editDeudaHasPayments}
                    size="md"
                    ariaLabel="Cliente"
                    sheetTitle="Seleccionar cliente"
                    buttonClassName="font-semibold"
                    options={adminData.acreedores.map((a) => ({
                      value: a.ID,
                      label: a.Nombre,
                    }))}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Fecha inicial *
                      {editDeudaHasPayments && (
                        <Lock className="inline h-3 w-3 ml-1 text-slate-400" />
                      )}
                    </label>
                    <input
                      type="date"
                      required
                      disabled={editDeudaHasPayments}
                      value={editDeudaForm.FechaInicial}
                      onChange={(e) =>
                        setEditDeudaForm((f) => ({ ...f, FechaInicial: e.target.value }))
                      }
                      className={`w-full px-2.5 ${ADMIN_INPUT_CLASS} disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Moneda *
                      {editDeudaHasPayments && (
                        <Lock className="inline h-3 w-3 ml-1 text-slate-400" />
                      )}
                    </label>
                    <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl h-10">
                      {(['BS', 'USD'] as DeudaMoneda[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          disabled={editDeudaHasPayments}
                          onClick={() =>
                            setEditDeudaForm((f) => ({
                              ...f,
                              Moneda: m,
                              TipoCambioInicial:
                                m === 'BS'
                                  ? '1'
                                  : editingDeuda.Moneda === 'USD' && editingDeuda.TipoCambioInicial > 0
                                    ? formatExchangeRate(editingDeuda.TipoCambioInicial)
                                    : f.TipoCambioInicial && f.TipoCambioInicial !== '1'
                                      ? f.TipoCambioInicial
                                      : '',
                            }))
                          }
                          className={`rounded-lg text-xs font-bold transition ${
                            editDeudaForm.Moneda === m
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600'
                          } ${editDeudaHasPayments ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'}`}
                        >
                          {m === 'BS' ? 'Bs' : 'USD ($)'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className={`grid ${editDeudaForm.Moneda === 'USD' ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5`}>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Capital inicial ({editDeudaForm.Moneda === 'USD' ? '$' : 'Bs'}) *
                      {editDeudaHasPayments && (
                        <Lock className="inline h-3 w-3 ml-1 text-slate-400" />
                      )}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      disabled={editDeudaHasPayments}
                      value={editDeudaForm.CapitalInicial}
                      onChange={(e) =>
                        setEditDeudaForm((f) => ({ ...f, CapitalInicial: e.target.value }))
                      }
                      onBlur={() =>
                        setEditDeudaForm((f) => ({
                          ...f,
                          CapitalInicial: formatInputOnBlur(f.CapitalInicial),
                        }))
                      }
                      className={`w-full px-3 text-right tabular-nums font-semibold ${ADMIN_INPUT_CLASS} disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed`}
                    />
                  </div>
                  {editDeudaForm.Moneda === 'USD' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tipo de cambio inicial *
                        {editDeudaHasPayments && (
                          <Lock className="inline h-3 w-3 ml-1 text-slate-400" />
                        )}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        required
                        disabled={editDeudaHasPayments}
                        value={editDeudaForm.TipoCambioInicial}
                        onChange={(e) =>
                          setEditDeudaForm((f) => ({ ...f, TipoCambioInicial: e.target.value }))
                        }
                        onBlur={() =>
                          setEditDeudaForm((f) => ({
                            ...f,
                            TipoCambioInicial: formatInputOnBlur(f.TipoCambioInicial),
                          }))
                        }
                        placeholder="Ej. 6.96"
                        className={`w-full px-3 text-right tabular-nums font-semibold ${ADMIN_INPUT_CLASS} disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed`}
                      />
                    </div>
                  )}
                </div>

                {editDeudaForm.Moneda === 'USD' && (
                  <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between text-xs">
                    <span className="text-slate-500">Equivalente en Bs</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatBs(
                        calcUsdEquivalentBs(
                          parseInputNumber(editDeudaForm.CapitalInicial),
                          parseInputNumber(editDeudaForm.TipoCambioInicial)
                        )
                      )}
                    </span>
                  </div>
                )}

                {editingDeuda.Modalidad === 'PLAN' && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Tasa anual (%) *
                          {editDeudaHasPayments && (
                            <Lock className="inline h-3 w-3 ml-1 text-slate-400" />
                          )}
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          required
                          disabled={editDeudaHasPayments}
                          value={editDeudaForm.TasaAnual}
                          onChange={(e) =>
                            setEditDeudaForm((f) => ({ ...f, TasaAnual: e.target.value }))
                          }
                          onBlur={() =>
                            setEditDeudaForm((f) => ({
                              ...f,
                              TasaAnual: formatInputOnBlur(f.TasaAnual),
                            }))
                          }
                          className={`w-full px-3 text-right tabular-nums ${ADMIN_INPUT_CLASS} bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed`}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Cuota mensual ({editDeudaForm.Moneda === 'USD' ? '$' : 'Bs'}) *
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          required
                          disabled={editingDeuda.Estado !== 'ACTIVA'}
                          value={editDeudaForm.CuotaMensual}
                          onChange={(e) =>
                            setEditDeudaForm((f) => ({ ...f, CuotaMensual: e.target.value }))
                          }
                          onBlur={() =>
                            setEditDeudaForm((f) => ({
                              ...f,
                              CuotaMensual: formatInputOnBlur(f.CuotaMensual),
                            }))
                          }
                          className={`w-full px-3 text-right tabular-nums font-semibold ${ADMIN_INPUT_CLASS} bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed`}
                        />
                      </div>
                    </div>
                    {editDeudaHasPayments && editingDeuda.Estado === 'ACTIVA' && (
                      <p className="text-[11px] text-slate-500">
                        Al guardar una nueva cuota mensual, se recalcularán las cuotas pendientes.
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Detalle *
                  </label>
                  <input
                    type="text"
                    required
                    value={editDeudaForm.Detalle}
                    onChange={(e) =>
                      setEditDeudaForm((f) => ({ ...f, Detalle: e.target.value }))
                    }
                    className={`w-full px-3 ${ADMIN_INPUT_CLASS}`}
                  />
                </div>
              </div>

              {pendingVerify?.target === 'editDeuda' && (
                <div className="px-4 pt-2 shrink-0">
                  <WriteStatusNotice
                    status="pending_confirmation"
                    message={pendingVerify.message}
                    verifying={pendingVerify.verifying}
                    onVerify={() => void pendingVerify.retryVerify()}
                  />
                </div>
              )}

              <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
                <div>
                  {!editDeudaHasPayments && (
                    <button
                      type="button"
                      onClick={() => requestDeleteDeuda(editingDeuda)}
                      disabled={editDeudaSaving}
                      className="h-10 px-3 rounded-xl text-xs font-semibold border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Eliminar</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingDeuda(null)}
                    className={`h-10 px-4 rounded-xl text-xs font-semibold ${ADMIN_BTN_SECONDARY}`}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={editDeudaSaving || pendingVerify?.target === 'editDeuda'}
                    className={`h-10 px-5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${ADMIN_BTN_PRIMARY}`}
                  >
                    {editDeudaSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Guardar cambios</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: EDITAR DATOS DE PAGO ==================== */}
      {editingPagoGroup && (() => {
        const canEditImporte =
          Boolean(editingPagoGroup.grupoPagoId) || isGroupNormalPago(editingPagoGroup);
        return (
          <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
            <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Editar pago</h3>
                <button
                  type="button"
                  onClick={() => setEditingPagoGroup(null)}
                  className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form onSubmit={handleSaveEditPago} className="p-4 space-y-3">
                {editPagoError && (
                  <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    {editPagoError}
                  </p>
                )}
                {canEditImporte && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Importe ({editingPagoGroup.moneda === 'USD' ? '$' : 'Bs'})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      value={editPagoForm.ImportePago}
                      onChange={(e) =>
                        setEditPagoForm((f) => ({ ...f, ImportePago: e.target.value }))
                      }
                      onBlur={() =>
                        setEditPagoForm((f) => ({
                          ...f,
                          ImportePago: formatInputOnBlur(f.ImportePago),
                        }))
                      }
                      className={`w-full px-3 text-right tabular-nums font-semibold ${ADMIN_INPUT_CLASS}`}
                    />
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Fecha real
                    </label>
                    <input
                      type="date"
                      required
                      value={editPagoForm.FechaReal}
                      onChange={(e) =>
                        setEditPagoForm((f) => ({ ...f, FechaReal: e.target.value }))
                      }
                      className={`w-full px-2.5 ${ADMIN_INPUT_CLASS}`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Método
                    </label>
                    <CustomSelect
                      value={editPagoForm.MetodoPago}
                      onChange={(val) =>
                        setEditPagoForm((f) => ({
                          ...f,
                          MetodoPago: val as MetodoPago,
                        }))
                      }
                      size="md"
                      ariaLabel="Método"
                      sheetTitle="Método de pago"
                      options={PAYMENT_METHODS}
                    />
                  </div>
                </div>
                {editingPagoGroup.moneda === 'USD' && (
                  <div className="space-y-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tipo de cambio
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={editPagoForm.TipoCambio}
                        onChange={(e) =>
                          setEditPagoForm((f) => ({ ...f, TipoCambio: e.target.value }))
                        }
                        onBlur={() =>
                          setEditPagoForm((f) => ({
                            ...f,
                            TipoCambio: formatInputOnBlur(f.TipoCambio),
                          }))
                        }
                        className={`w-full px-3 text-right tabular-nums ${ADMIN_INPUT_CLASS}`}
                      />
                    </div>
                    <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between text-xs">
                      <span className="text-slate-500">Equivalente en Bs</span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {formatBs(
                          calcUsdEquivalentBs(
                            canEditImporte
                              ? parseInputNumber(editPagoForm.ImportePago)
                              : editingPagoGroup.totalImporte,
                            parseInputNumber(editPagoForm.TipoCambio)
                          )
                        )}
                      </span>
                    </div>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Detalle
                  </label>
                  <input
                    type="text"
                    value={editPagoForm.Detalle}
                    onChange={(e) =>
                      setEditPagoForm((f) => ({ ...f, Detalle: e.target.value }))
                    }
                    placeholder="Opcional"
                    className={`w-full px-3 ${ADMIN_INPUT_CLASS}`}
                  />
                </div>
                {pendingVerify?.target === 'editPago' && (
                  <WriteStatusNotice
                    status="pending_confirmation"
                    message={pendingVerify.message}
                    verifying={pendingVerify.verifying}
                    onVerify={() => void pendingVerify.retryVerify()}
                  />
                )}
                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingPagoGroup(null)}
                    className={`h-10 px-4 rounded-xl text-xs font-semibold ${ADMIN_BTN_SECONDARY}`}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={editPagoSaving || pendingVerify?.target === 'editPago'}
                    className={`h-10 px-5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${ADMIN_BTN_PRIMARY}`}
                  >
                    {editPagoSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Guardar</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Diálogo de confirmación */}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirmar'}
        loading={confirmLoading}
        onConfirm={executeConfirm}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
};
