import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Users,
  UserPlus,
  Plus,
  Search,
  Pencil,
  Trash2,
  Power,
  Printer,
  CreditCard,
  RotateCcw,
  Lock,
  LockOpen,
  X,
  Loader2,
  CheckCircle2,
  Receipt,
  AlertCircle,
  CalendarPlus,
  Clock,
  FileText,
  UserCheck,
  MoreHorizontal,
} from 'lucide-react';
import {
  AdminMemoryData,
  AdminSyncModule,
  FrecuenciaPago,
  MetodoPago,
  Planilla,
  PlanillaDetalle,
  PlanillaPeriodo,
  TipoSueldo,
  Trabajador,
} from '../../types';
import {
  adminPlanillasAgregarLinea,
  adminPlanillasAnularPago,
  adminPlanillasEditarLinea,
  adminPlanillasEditarPago,
  adminPlanillasEliminar,
  adminPlanillasEliminarLinea,
  adminPlanillasEstado,
  adminPlanillasGenerar,
  adminPlanillasPagar,
  adminTrabajadoresEliminar,
  adminTrabajadoresGuardar,
  isAdminAuthError,
  isAmbiguousWriteResponse,
} from '../../api';
import { getAdminMemoryData, verifyAdminWriteOutcome } from '../../sync/syncService';
import { WriteStatusNotice } from '../WriteStatusNotice';
import {
  exportToExcel,
  formatBs,
  formatDateES,
  formatHours,
  formatInputOnBlur,
  formatNumber,
  formatQuantityES,
  getLocalTodayISO,
  getMonthName,
  normalizeToISODate,
  parseInputNumber,
  PAYMENT_METHODS,
} from '../../utils/adminFormat';
import { ConfirmDialog } from './ConfirmDialog';
import { PrintableDocument } from './PrintDocumentModal';
import { buildSalaryReceiptDoc as buildUnifiedSalaryReceiptDoc } from '../../utils/sueldosHelpers';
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
  useRegisterBackDismissible,
  useRegisterBackModal,
  useRegisterBackScreen,
} from '../../hooks/useBackNavigation';

interface SueldosModuleProps {
  token: string;
  adminKey: string;
  adminData: AdminMemoryData;
  syncing: boolean;
  syncError: string | null;
  onSyncModules: (modules: AdminSyncModule[]) => Promise<void>;
  onPlanillaDeletedLocally?: (planillaId: string) => void;
  onAdminAuthInvalid: (error?: string) => void;
  onPrintDocument: (doc: PrintableDocument) => void;
  onSuccessToast: (msg: string) => void;
  onErrorToast: (msg: string) => void;
  onMobileHeaderChange?: (header: AdminMobileHeaderOverride | null) => void;
  resetSignal?: number;
  initialSection?: SueldosSection;
}

type SueldosSection = 'home' | 'planilla' | 'trabajadores';

const PERIODO_ORDER: Record<PlanillaPeriodo, number> = {
  PRIMERA: 1,
  SEGUNDA: 2,
  MENSUAL: 3,
};

function getPeriodoShortLabel(periodo: PlanillaPeriodo | string): string {
  if (periodo === 'PRIMERA') return '1ª Quincena';
  if (periodo === 'SEGUNDA') return '2ª Quincena';
  return 'Mensual';
}

function getPeriodoLabel(periodo: PlanillaPeriodo | string): string {
  if (periodo === 'PRIMERA') return 'Primera quincena';
  if (periodo === 'SEGUNDA') return 'Segunda quincena';
  return 'Mensual';
}

interface WorkerPayrollGroup {
  key: string;
  trabajadorId: string;
  nombre: string;
  lines: PlanillaDetalle[];
  total: number;
  pagado: number;
  pendiente: number;
}

export const SueldosModule: React.FC<SueldosModuleProps> = ({
  token,
  adminKey,
  adminData,
  syncing,
  syncError,
  onSyncModules,
  onPlanillaDeletedLocally,
  onAdminAuthInvalid,
  onPrintDocument,
  onSuccessToast,
  onErrorToast,
  onMobileHeaderChange,
  resetSignal = 0,
  initialSection = 'home',
}) => {
  const isInitialLoading = !adminData.lastSyncedAt && syncing;
  const now = useMemo(() => new Date(), []);

  const [activeSection, setActiveSection] = useState<SueldosSection>(initialSection);
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);

  useEffect(() => {
    if (resetSignal > 0) {
      setActiveSection('home');
      setMoreMenuOpen(false);
      setWorkerModalOpen(false);
      setAddLineModalOpen(false);
      setEditingLine(null);
      setPayingLine(null);
      setPaidReceiptDoc(null);
      setEditingPayLine(null);
      setConfirmState(null);
    }
  }, [resetSignal]);

  // Workers search & filter
  const [workerSearch, setWorkerSearch] = useState('');
  const [workerFilter, setWorkerFilter] = useState<'activos' | 'todos' | 'inactivos'>('activos');

  // Payroll actions
  const [generatingPayroll, setGeneratingPayroll] = useState(false);
  const [incorporatingWorkers, setIncorporatingWorkers] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  // Worker modal
  const [workerModalOpen, setWorkerModalOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState<Trabajador | null>(null);
  const [workerForm, setWorkerForm] = useState<{
    Nombre: string;
    Activo: boolean;
    RecibeSueldo: boolean;
    TipoSueldo: TipoSueldo;
    ImporteMensual: string;
    PrecioHora: string;
    FrecuenciaPago: FrecuenciaPago;
    MetodoPago: MetodoPago;
    Observacion: string;
  }>({
    Nombre: '',
    Activo: true,
    RecibeSueldo: true,
    TipoSueldo: 'FIJO',
    ImporteMensual: '',
    PrecioHora: '',
    FrecuenciaPago: 'MENSUAL',
    MetodoPago: 'Efectivo',
    Observacion: '',
  });
  const [workerSaving, setWorkerSaving] = useState(false);
  const [workerError, setWorkerError] = useState<string | null>(null);

  // Add manual line modal
  const [addLineModalOpen, setAddLineModalOpen] = useState(false);
  const [addLineForm, setAddLineForm] = useState<{
    TrabajadorID: string;
    Periodo: PlanillaPeriodo;
  }>({
    TrabajadorID: '',
    Periodo: 'MENSUAL',
  });
  const [addLineSaving, setAddLineSaving] = useState(false);
  const [addLineError, setAddLineError] = useState<string | null>(null);

  // Edit pending line / Register hours modal
  const [editingLine, setEditingLine] = useState<PlanillaDetalle | null>(null);
  const [editLineForm, setEditLineForm] = useState<{
    Cantidad: string;
    Precio: string;
    MetodoPago: MetodoPago;
    Observacion: string;
  }>({
    Cantidad: '1',
    Precio: '0',
    MetodoPago: 'Efectivo',
    Observacion: '',
  });
  const [editLineSaving, setEditLineSaving] = useState(false);
  const [editLineError, setEditLineError] = useState<string | null>(null);

  // Pay line modal (el servidor asigna NumeroRecibo correlativo automáticamente)
  const [payingLine, setPayingLine] = useState<PlanillaDetalle | null>(null);
  const [payForm, setPayForm] = useState<{
    FechaPago: string;
    MetodoPago: MetodoPago;
  }>({
    FechaPago: getLocalTodayISO(),
    MetodoPago: 'Efectivo',
  });
  const [paySaving, setPaySaving] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [paidReceiptDoc, setPaidReceiptDoc] = useState<PrintableDocument | null>(null);

  // Edit existing payment modal (NumeroRecibo es inmutable)
  const [editingPayLine, setEditingPayLine] = useState<PlanillaDetalle | null>(null);
  const [editPayForm, setEditPayForm] = useState<{
    FechaPago: string;
    MetodoPago: MetodoPago;
    Observacion: string;
  }>({
    FechaPago: getLocalTodayISO(),
    MetodoPago: 'Efectivo',
    Observacion: '',
  });
  const [editPaySaving, setEditPaySaving] = useState(false);
  const [editPayError, setEditPayError] = useState<string | null>(null);

  // Confirm Dialog
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [pendingVerify, setPendingVerify] = useState<{
    target: 'worker' | 'addLine' | 'editLine' | 'pay' | 'editPay';
    message: string;
    verifying: boolean;
    retryVerify: () => Promise<void>;
  } | null>(null);

  useRegisterBackDismissible(moreMenuOpen, () => setMoreMenuOpen(false));
  useRegisterBackModal(workerModalOpen, () => setWorkerModalOpen(false), !workerSaving);
  useRegisterBackModal(addLineModalOpen, () => setAddLineModalOpen(false), !addLineSaving);
  useRegisterBackModal(Boolean(editingLine), () => setEditingLine(null), !editLineSaving);
  useRegisterBackModal(
    Boolean(payingLine),
    () => {
      setPayingLine(null);
      setPaidReceiptDoc(null);
    },
    !paySaving
  );
  useRegisterBackModal(Boolean(editingPayLine), () => setEditingPayLine(null), !editPaySaving);
  useRegisterBackScreen(activeSection !== 'home', BACK_PRIORITY.SUBMODULE, () => {
    setActiveSection('home');
    scrollAdminToTop();
  });

  // Selected payroll for chosen month & year
  const currentPlanilla: Planilla | null = useMemo(() => {
    return (
      adminData.planillas.find(
        (p) => Number(p.Anio) === selectedYear && Number(p.Mes) === selectedMonth
      ) || null
    );
  }, [adminData.planillas, selectedYear, selectedMonth]);

  const planillaLines = useMemo(() => {
    if (!currentPlanilla) return [];
    return adminData.planillas_detalle
      .filter((l) => l.PlanillaID === currentPlanilla.ID)
      .sort((a, b) => {
        const byName = a.NombreTrabajador.localeCompare(b.NombreTrabajador, 'es');
        if (byName !== 0) return byName;
        return (PERIODO_ORDER[a.Periodo] || 9) - (PERIODO_ORDER[b.Periodo] || 9);
      });
  }, [currentPlanilla, adminData.planillas_detalle]);

  // Agrupación unificada por trabajador para la tarjeta única mensual
  const workerGroups = useMemo<WorkerPayrollGroup[]>(() => {
    const map = new Map<string, WorkerPayrollGroup>();
    for (const line of planillaLines) {
      const key = line.TrabajadorID || line.NombreTrabajador;
      const existing = map.get(key);
      const amount = Number(line.TotalBs) || 0;
      if (existing) {
        existing.lines.push(line);
        existing.total = Math.round((existing.total + amount) * 100) / 100;
        if (line.Estado === 'PAGADO') {
          existing.pagado = Math.round((existing.pagado + amount) * 100) / 100;
        } else {
          existing.pendiente = Math.round((existing.pendiente + amount) * 100) / 100;
        }
      } else {
        map.set(key, {
          key,
          trabajadorId: line.TrabajadorID,
          nombre: line.NombreTrabajador,
          lines: [line],
          total: Math.round(amount * 100) / 100,
          pagado: line.Estado === 'PAGADO' ? Math.round(amount * 100) / 100 : 0,
          pendiente: line.Estado === 'PAGADO' ? 0 : Math.round(amount * 100) / 100,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [planillaLines]);

  // Detectar trabajadores activos nuevos que faltan en la planilla abierta
  const missingWorkerLines = useMemo(() => {
    if (!currentPlanilla || currentPlanilla.Estado !== 'ABIERTA') return [];
    const existingSet = new Set(
      planillaLines.map((l) => `${l.TrabajadorID}::${l.Periodo}`)
    );
    const missing: { trabajador: Trabajador; periodo: PlanillaPeriodo }[] = [];
    for (const w of adminData.trabajadores) {
      if (!w.Activo || !w.RecibeSueldo) continue;
      const requiredPeriods: PlanillaPeriodo[] =
        w.FrecuenciaPago === 'QUINCENAL' ? ['PRIMERA', 'SEGUNDA'] : ['MENSUAL'];
      for (const periodo of requiredPeriods) {
        if (!existingSet.has(`${w.ID}::${periodo}`)) {
          missing.push({ trabajador: w, periodo });
        }
      }
    }
    return missing;
  }, [currentPlanilla, planillaLines, adminData.trabajadores]);

  const missingWorkersCount = useMemo(
    () => new Set(missingWorkerLines.map((m) => m.trabajador.ID)).size,
    [missingWorkerLines]
  );

  const hasPaidLines = useMemo(
    () => planillaLines.some((l) => l.Estado === 'PAGADO'),
    [planillaLines]
  );

  const payrollTotals = useMemo(() => {
    let total = 0;
    let pagado = 0;
    let pendiente = 0;
    let pendientesHoras = 0;
    for (const line of planillaLines) {
      const amount = Number(line.TotalBs) || 0;
      total += amount;
      if (line.Estado === 'PAGADO') {
        pagado += amount;
      } else {
        pendiente += amount;
        if (line.TipoSueldo === 'HORA' && (Number(line.Cantidad) <= 0 || amount <= 0)) {
          pendientesHoras += 1;
        }
      }
    }
    return {
      total: Math.round(total * 100) / 100,
      pagado: Math.round(pagado * 100) / 100,
      pendiente: Math.round(pendiente * 100) / 100,
      pendientesHoras,
    };
  }, [planillaLines]);

  const activeWorkersCount = useMemo(
    () => adminData.trabajadores.filter((t) => t.Activo).length,
    [adminData.trabajadores]
  );

  const homeCalendarYear = now.getFullYear();
  const homeCalendarMonth = now.getMonth() + 1;

  const homePlanilla: Planilla | null = useMemo(() => {
    return (
      adminData.planillas.find(
        (p) => Number(p.Anio) === homeCalendarYear && Number(p.Mes) === homeCalendarMonth
      ) || null
    );
  }, [adminData.planillas, homeCalendarYear, homeCalendarMonth]);

  const homePlanillaLines = useMemo(() => {
    if (!homePlanilla) return [];
    return adminData.planillas_detalle.filter((l) => l.PlanillaID === homePlanilla.ID);
  }, [homePlanilla, adminData.planillas_detalle]);

  const homePayrollTotals = useMemo(() => {
    let total = 0;
    let pagado = 0;
    let pendiente = 0;
    for (const line of homePlanillaLines) {
      const amount = Number(line.TotalBs) || 0;
      total += amount;
      if (line.Estado === 'PAGADO') {
        pagado += amount;
      } else {
        pendiente += amount;
      }
    }
    return {
      total: Math.round(total * 100) / 100,
      pagado: Math.round(pagado * 100) / 100,
      pendiente: Math.round(pendiente * 100) / 100,
    };
  }, [homePlanillaLines]);

  const mobileShareRef = useRef({
    buildPayrollSummaryDoc: (): PrintableDocument | null => null,
    handlePrintPayrollSummary: () => {},
    handlePrintPayrollDetailed: () => {},
    handleExportPayrollExcel: () => {},
  });

  // Sincronizar encabezado móvil único en AdminView
  useEffect(() => {
    if (!onMobileHeaderChange) return;
    if (activeSection === 'planilla') {
      const statusLabel = currentPlanilla
        ? currentPlanilla.Estado === 'ABIERTA'
          ? 'Abierta'
          : 'Cerrada'
        : 'Sin planilla';
      onMobileHeaderChange({
        title: 'Planillas mensuales',
        subtitle: statusLabel,
        onBack: () => {
          setActiveSection('home');
          scrollAdminToTop();
        },
        rightActions: currentPlanilla ? (
          <AdminShareMenuButton
            getDocument={() => mobileShareRef.current.buildPayrollSummaryDoc()}
            onPrint={() => mobileShareRef.current.handlePrintPayrollSummary()}
            extraOptions={[
              {
                id: 'planilla-resumida',
                label: 'Planilla resumida',
                icon: <FileText className="h-4 w-4 text-blue-600" />,
                onClick: () => mobileShareRef.current.handlePrintPayrollSummary(),
              },
              {
                id: 'planilla-detallada',
                label: 'Planilla detallada',
                icon: <Printer className="h-4 w-4 text-blue-600" />,
                onClick: () => mobileShareRef.current.handlePrintPayrollDetailed(),
              },
            ]}
            onExportExcel={() => mobileShareRef.current.handleExportPayrollExcel()}
          />
        ) : undefined,
      });
    } else if (activeSection === 'trabajadores') {
      onMobileHeaderChange({
        title: 'Trabajadores',
        subtitle: `${activeWorkersCount} activos`,
        onBack: () => {
          setActiveSection('home');
          scrollAdminToTop();
        },
      });
    } else {
      onMobileHeaderChange(null);
    }
    return () => {
      onMobileHeaderChange(null);
    };
  }, [onMobileHeaderChange, activeSection, currentPlanilla, activeWorkersCount]);

  const filteredWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    return adminData.trabajadores
      .filter((t) => {
        if (workerFilter === 'activos' && !t.Activo) return false;
        if (workerFilter === 'inactivos' && t.Activo) return false;
        if (q && !t.Nombre.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => a.Nombre.localeCompare(b.Nombre, 'es'));
  }, [adminData.trabajadores, workerSearch, workerFilter]);

  const yearOptions = useMemo(() => {
    const set = new Set<number>([now.getFullYear(), now.getFullYear() - 1, now.getFullYear() + 1]);
    adminData.planillas.forEach((p) => {
      if (p.Anio > 2000) set.add(p.Anio);
    });
    return Array.from(set).sort((a, b) => b - a);
  }, [adminData.planillas, now]);

  // ============================================================================
  // DOCUMENTOS IMPRIMIBLES (RECIBO + PLANILLA RESUMIDA + PLANILLA DETALLADA)
  // ============================================================================

  const buildSalaryReceiptDoc = (
    line: PlanillaDetalle,
    override?: { FechaPago?: string; MetodoPago?: string; NumeroRecibo?: string }
  ): PrintableDocument => {
    const planilla =
      currentPlanilla ||
      adminData.planillas.find((p) => p.ID === line.PlanillaID) ||
      null;
    return buildUnifiedSalaryReceiptDoc({
      line,
      planilla,
      fechaPagoOverride: override?.FechaPago,
      metodoPagoOverride: override?.MetodoPago,
      numeroReciboOverride: override?.NumeroRecibo,
    });
  };

  // Presentación 1: Planilla resumida (Trabajador | 1ª Quincena | 2ª Quincena | Mensual | Total)
  const buildPayrollSummaryDoc = (): PrintableDocument | null => {
    if (!currentPlanilla) return null;

    let sumPrimera = 0;
    let sumSegunda = 0;
    let sumMensual = 0;
    let sumTotal = 0;

    const rows = workerGroups.map((g) => {
      const primera = g.lines
        .filter((l) => l.Periodo === 'PRIMERA')
        .reduce((s, l) => s + (Number(l.TotalBs) || 0), 0);
      const segunda = g.lines
        .filter((l) => l.Periodo === 'SEGUNDA')
        .reduce((s, l) => s + (Number(l.TotalBs) || 0), 0);
      const mensual = g.lines
        .filter((l) => l.Periodo === 'MENSUAL')
        .reduce((s, l) => s + (Number(l.TotalBs) || 0), 0);
      const total = primera + segunda + mensual;

      sumPrimera += primera;
      sumSegunda += segunda;
      sumMensual += mensual;
      sumTotal += total;

      return [
        g.nombre,
        primera > 0 ? formatBs(primera) : '—',
        segunda > 0 ? formatBs(segunda) : '—',
        mensual > 0 ? formatBs(mensual) : '—',
        formatBs(total),
      ];
    });

    return {
      format: 'a4',
      title: `Planilla Resumida — ${getMonthName(selectedMonth)} ${selectedYear}`,
      subtitle: `Estado: ${currentPlanilla.Estado === 'CERRADA' ? 'Cerrada' : 'Abierta'}`,
      summaryItems: [
        { label: 'Total planilla', value: formatBs(payrollTotals.total), highlight: true },
        { label: 'Pagado', value: formatBs(payrollTotals.pagado) },
        { label: 'Pendiente', value: formatBs(payrollTotals.pendiente) },
        { label: 'Trabajadores', value: String(workerGroups.length) },
      ],
      tables: [
        {
          columns: [
            { label: 'Trabajador' },
            { label: 'Primera quincena', align: 'right' },
            { label: 'Segunda quincena', align: 'right' },
            { label: 'Mensual', align: 'right' },
            { label: 'Total', align: 'right' },
          ],
          rows,
          totalsRow: [
            'TOTAL GENERAL',
            sumPrimera > 0 ? formatBs(sumPrimera) : '—',
            sumSegunda > 0 ? formatBs(sumSegunda) : '—',
            sumMensual > 0 ? formatBs(sumMensual) : '—',
            formatBs(sumTotal),
          ],
        },
      ],
      notes: currentPlanilla.Observacion,
    };
  };

  const handlePrintPayrollSummary = () => {
    const doc = buildPayrollSummaryDoc();
    if (doc) onPrintDocument(doc);
  };

  // Presentación 2: Planilla detallada (Trabajador | Periodo | Horas/Cant. | Precio | Importe | Estado | Fecha pago | Método)
  const buildPayrollDetailedDoc = (): PrintableDocument | null => {
    if (!currentPlanilla) return null;

    const rows = planillaLines.map((l) => [
      l.NombreTrabajador,
      getPeriodoShortLabel(l.Periodo),
      l.TipoSueldo === 'HORA' ? formatHours(l.Cantidad) : formatQuantityES(l.Cantidad),
      formatNumber(l.Precio),
      formatBs(l.TotalBs),
      l.Estado === 'PAGADO' ? 'Pagado' : 'Pendiente',
      l.FechaPago ? formatDateES(l.FechaPago) : '—',
      String(l.MetodoPago || '—'),
    ]);

    return {
      format: 'a4',
      title: `Planilla Detallada — ${getMonthName(selectedMonth)} ${selectedYear}`,
      subtitle: `Estado: ${currentPlanilla.Estado === 'CERRADA' ? 'Cerrada' : 'Abierta'}`,
      summaryItems: [
        { label: 'Total planilla', value: formatBs(payrollTotals.total), highlight: true },
        { label: 'Pagado', value: formatBs(payrollTotals.pagado) },
        { label: 'Pendiente', value: formatBs(payrollTotals.pendiente) },
        { label: 'Registros', value: String(planillaLines.length) },
      ],
      tables:
        rows.length > 0
          ? [
              {
                columns: [
                  { label: 'Trabajador' },
                  { label: 'Periodo' },
                  { label: 'Horas/Cant.', align: 'right' },
                  { label: 'Precio (Bs)', align: 'right' },
                  { label: 'Importe', align: 'right' },
                  { label: 'Estado', align: 'center' },
                  { label: 'Fecha pago', align: 'center' },
                  { label: 'Método' },
                ],
                rows,
                totalsRow: [
                  'TOTAL GENERAL',
                  '',
                  '',
                  '',
                  formatBs(payrollTotals.total),
                  '',
                  '',
                  '',
                ],
              },
            ]
          : [],
      notes: currentPlanilla.Observacion,
    };
  };

  const handlePrintPayrollDetailed = () => {
    const doc = buildPayrollDetailedDoc();
    if (doc) onPrintDocument(doc);
  };

  const handleExportPayrollExcel = () => {
    if (!currentPlanilla) return;
    const rows: (string | number)[][] = planillaLines.map((l) => [
      l.NombreTrabajador,
      getPeriodoLabel(l.Periodo),
      l.TipoSueldo === 'HORA' ? 'Por hora' : 'Fijo',
      Number(l.Cantidad) || 0,
      Number(l.Precio) || 0,
      Number(l.TotalBs) || 0,
      l.Estado === 'PAGADO' ? 'Pagado' : 'Pendiente',
      l.FechaPago ? formatDateES(l.FechaPago) : '',
      String(l.MetodoPago || ''),
      l.NumeroRecibo || '',
    ]);

    exportToExcel(`planilla_sueldos_${selectedYear}_${String(selectedMonth).padStart(2, '0')}`, [
      {
        name: 'Planilla',
        title: `TIENDA IBNIAS — Planilla de Sueldos (${getMonthName(selectedMonth)} ${selectedYear})`,
        columns: [
          { header: 'Trabajador' },
          { header: 'Periodo' },
          { header: 'Tipo' },
          { header: 'Horas / Cantidad', align: 'right', type: 'number' },
          { header: 'Precio (Bs)', align: 'right', type: 'number' },
          { header: 'Total (Bs)', align: 'right', type: 'number' },
          { header: 'Estado' },
          { header: 'Fecha pago' },
          { header: 'Método' },
          { header: 'Recibo' },
        ],
        rows,
        totalsRow: [
          'TOTAL GENERAL',
          '',
          '',
          '',
          '',
          payrollTotals.total,
          `Pagado: ${formatBs(payrollTotals.pagado)}`,
          `Pendiente: ${formatBs(payrollTotals.pendiente)}`,
          '',
          '',
        ],
      },
    ]);
  };

  // ============================================================================
  // HANDLERS: TRABAJADORES
  // ============================================================================

  const openNewWorker = () => {
    setEditingWorker(null);
    setWorkerForm({
      Nombre: '',
      Activo: true,
      RecibeSueldo: true,
      TipoSueldo: 'FIJO',
      ImporteMensual: '',
      PrecioHora: '',
      FrecuenciaPago: 'MENSUAL',
      MetodoPago: 'Efectivo',
      Observacion: '',
    });
    setWorkerError(null);
    setWorkerModalOpen(true);
  };

  const openEditWorker = (w: Trabajador) => {
    setEditingWorker(w);
    setWorkerForm({
      Nombre: w.Nombre,
      Activo: w.Activo,
      RecibeSueldo: w.RecibeSueldo,
      TipoSueldo: w.TipoSueldo,
      ImporteMensual: w.ImporteMensual ? formatNumber(w.ImporteMensual) : '',
      PrecioHora: w.PrecioHora ? formatNumber(w.PrecioHora) : '',
      FrecuenciaPago: w.FrecuenciaPago,
      MetodoPago: (PAYMENT_METHODS.includes(w.MetodoPago as MetodoPago)
        ? w.MetodoPago
        : 'Efectivo') as MetodoPago,
      Observacion: w.Observacion || '',
    });
    setWorkerError(null);
    setPendingVerify(null);
    setWorkerModalOpen(true);
  };

  const handleSaveWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (workerSaving || pendingVerify?.target === 'worker') return;
    const nombreTrim = workerForm.Nombre.trim();
    if (!nombreTrim) {
      setWorkerError('Ingrese el nombre del trabajador.');
      return;
    }

    const importeMensual =
      workerForm.RecibeSueldo && workerForm.TipoSueldo === 'FIJO'
        ? parseInputNumber(workerForm.ImporteMensual)
        : 0;
    const precioHora =
      workerForm.RecibeSueldo && workerForm.TipoSueldo === 'HORA'
        ? parseInputNumber(workerForm.PrecioHora)
        : 0;

    if (
      workerForm.RecibeSueldo &&
      workerForm.TipoSueldo === 'FIJO' &&
      (!Number.isFinite(importeMensual) || importeMensual < 0)
    ) {
      setWorkerError('Ingrese un importe mensual válido.');
      return;
    }
    if (
      workerForm.RecibeSueldo &&
      workerForm.TipoSueldo === 'HORA' &&
      (!Number.isFinite(precioHora) || precioHora < 0)
    ) {
      setWorkerError('Ingrese un precio por hora válido.');
      return;
    }

    const editingId = editingWorker?.ID;
    const prevCount = adminData.trabajadores.length;

    const runVerification = async () => {
      setPendingVerify((prev) => (prev ? { ...prev, verifying: true } : prev));
      const verification = await verifyAdminWriteOutcome({
        token,
        adminKey,
        modules: ['trabajadores'],
        check: (data) =>
          editingId
            ? data.trabajadores.some((t) => t.ID === editingId && t.Nombre.trim() === nombreTrim)
            : data.trabajadores.length > prevCount &&
              data.trabajadores.some((t) => t.Nombre.trim().toLowerCase() === nombreTrim.toLowerCase()),
      });
      if (verification.authInvalid) {
        setPendingVerify(null);
        setWorkerModalOpen(false);
        onAdminAuthInvalid(verification.error);
        return;
      }
      if (verification.status === 'persisted') {
        setPendingVerify(null);
        onSuccessToast(editingId ? 'Trabajador actualizado (confirmado).' : 'Trabajador registrado (confirmado).');
        setWorkerModalOpen(false);
        return;
      }
      if (verification.status === 'not_persisted') {
        setPendingVerify(null);
        setWorkerError('No se completó el guardado por tiempo de espera. Puede reintentar.');
        return;
      }
      setPendingVerify({
        target: 'worker',
        message: 'Aún no se pudo confirmar el estado con el servidor. Pulse «Verificar estado» antes de reenviar.',
        verifying: false,
        retryVerify: runVerification,
      });
    };

    setWorkerSaving(true);
    setWorkerError(null);
    setPendingVerify(null);
    try {
      const res = await adminTrabajadoresGuardar(token, adminKey, {
        ...(editingId ? { ID: editingId } : {}),
        Nombre: nombreTrim,
        Activo: workerForm.Activo,
        RecibeSueldo: workerForm.RecibeSueldo,
        TipoSueldo: workerForm.TipoSueldo,
        ImporteMensual: importeMensual,
        PrecioHora: precioHora,
        FrecuenciaPago: workerForm.FrecuenciaPago,
        MetodoPago: workerForm.MetodoPago,
        Observacion: workerForm.Observacion.trim(),
      });
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          setPendingVerify({
            target: 'worker',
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
        setWorkerError(res.error || 'No se pudo guardar el trabajador.');
        return;
      }
      onSuccessToast(editingId ? 'Trabajador actualizado.' : 'Trabajador registrado.');
      setWorkerModalOpen(false);
      await onSyncModules(['trabajadores']);
    } finally {
      setWorkerSaving(false);
    }
  };

  const handleToggleWorkerActive = async (w: Trabajador) => {
    const nextActivo = !w.Activo;
    const res = await adminTrabajadoresGuardar(token, adminKey, {
      ID: w.ID,
      Nombre: w.Nombre,
      Activo: nextActivo,
      RecibeSueldo: w.RecibeSueldo,
      TipoSueldo: w.TipoSueldo,
      ImporteMensual: w.ImporteMensual,
      PrecioHora: w.PrecioHora,
      FrecuenciaPago: w.FrecuenciaPago,
      MetodoPago: w.MetodoPago,
      Observacion: w.Observacion,
    });
    if (!res.success) {
      if (isAmbiguousWriteResponse(res)) {
        const verification = await verifyAdminWriteOutcome({
          token,
          adminKey,
          modules: ['trabajadores'],
          check: (data) => data.trabajadores.some((t) => t.ID === w.ID && t.Activo === nextActivo),
        });
        if (verification.authInvalid) {
          onAdminAuthInvalid(verification.error);
          return;
        }
        if (verification.status === 'persisted') {
          onSuccessToast(nextActivo ? 'Trabajador activado.' : 'Trabajador desactivado.');
          return;
        }
        onErrorToast(
          verification.status === 'not_persisted'
            ? 'No se completó el cambio por tiempo de espera.'
            : 'Tiempo de espera agotado; sincronice para confirmar.'
        );
        return;
      }
      if (isAdminAuthError(res.error)) {
        onAdminAuthInvalid(res.error);
        return;
      }
      onErrorToast(res.error || 'No se pudo cambiar el estado del trabajador.');
      return;
    }
    onSuccessToast(w.Activo ? 'Trabajador desactivado.' : 'Trabajador activado.');
    await onSyncModules(['trabajadores']);
  };

  const requestDeleteWorker = (w: Trabajador) => {
    setConfirmState({
      title: 'Eliminar trabajador',
      message: `¿Eliminar a «${w.Nombre}»? Si tiene historial en planillas anteriores, el servidor impedirá la eliminación y podrá desactivarlo.`,
      confirmLabel: 'Eliminar',
      onConfirm: async () => {
        const res = await adminTrabajadoresEliminar(token, adminKey, { ID: w.ID });
        if (!res.success) {
          if (isAmbiguousWriteResponse(res)) {
            const verification = await verifyAdminWriteOutcome({
              token,
              adminKey,
              modules: ['trabajadores'],
              check: (data) => !data.trabajadores.some((t) => t.ID === w.ID),
            });
            if (verification.authInvalid) {
              onAdminAuthInvalid(verification.error);
              return;
            }
            if (verification.status === 'persisted') {
              onSuccessToast('Trabajador eliminado (confirmado).');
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
          onErrorToast(res.error || 'No se pudo eliminar el trabajador.');
          return;
        }
        onSuccessToast('Trabajador eliminado.');
        await onSyncModules(['trabajadores']);
      },
    });
  };

  // ============================================================================
  // HANDLERS: PLANILLA MENSUAL, INCORPORACIÓN DE NUEVOS Y PAGOS
  // ============================================================================

  const handleGeneratePayroll = async () => {
    if (generatingPayroll) return;
    setGeneratingPayroll(true);
    try {
      const res = await adminPlanillasGenerar(token, adminKey, {
        Anio: selectedYear,
        Mes: selectedMonth,
      });
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          const verification = await verifyAdminWriteOutcome({
            token,
            adminKey,
            modules: ['planillas', 'planillas_detalle'],
            check: (data) =>
              data.planillas.some(
                (p) => Number(p.Anio) === selectedYear && Number(p.Mes) === selectedMonth
              ),
          });
          if (verification.authInvalid) {
            onAdminAuthInvalid(verification.error);
            return;
          }
          if (verification.status === 'persisted') {
            onSuccessToast(`Planilla de ${getMonthName(selectedMonth)} ${selectedYear} confirmada.`);
            return;
          }
          onErrorToast(
            verification.status === 'not_persisted'
              ? 'No se completó la generación por tiempo de espera.'
              : 'Tiempo de espera agotado al generar planilla. Sincronice antes de reintentar.'
          );
          return;
        }
        if (isAdminAuthError(res.error)) {
          onAdminAuthInvalid(res.error);
          return;
        }
        onErrorToast(res.error || 'No se pudo generar la planilla.');
        return;
      }
      onSuccessToast(`Planilla de ${getMonthName(selectedMonth)} ${selectedYear} generada.`);
      await onSyncModules(['planillas', 'planillas_detalle']);
    } finally {
      setGeneratingPayroll(false);
    }
  };

  const handleIncorporateNewWorkers = async () => {
    if (!currentPlanilla || incorporatingWorkers || missingWorkerLines.length === 0) return;
    setIncorporatingWorkers(true);
    let addedCount = 0;
    try {
      for (const item of missingWorkerLines) {
        const res = await adminPlanillasAgregarLinea(token, adminKey, {
          PlanillaID: currentPlanilla.ID,
          TrabajadorID: item.trabajador.ID,
          Periodo: item.periodo,
        });
        if (!res.success) {
          if (isAmbiguousWriteResponse(res)) {
            await onSyncModules(['planillas', 'planillas_detalle']);
            onErrorToast(
              `Tiempo de espera agotado al incorporar a ${item.trabajador.Nombre}. Se sincronizó la planilla para verificar.`
            );
            return;
          }
          if (isAdminAuthError(res.error)) {
            onAdminAuthInvalid(res.error);
            return;
          }
          onErrorToast(
            res.error || `No se pudo incorporar a ${item.trabajador.Nombre}.`
          );
          break;
        }
        addedCount += 1;
      }
      if (addedCount > 0) {
        onSuccessToast(
          `Se incorporaron ${addedCount} línea(s) de trabajadores nuevos a la planilla.`
        );
        await onSyncModules(['planillas', 'planillas_detalle']);
      }
    } finally {
      setIncorporatingWorkers(false);
    }
  };

  const handleTogglePayrollStatus = async () => {
    if (!currentPlanilla || togglingStatus) return;
    setMoreMenuOpen(false);
    const nextEstado = currentPlanilla.Estado === 'ABIERTA' ? 'CERRADA' : 'ABIERTA';
    const targetPlanillaId = currentPlanilla.ID;
    setTogglingStatus(true);
    try {
      const res = await adminPlanillasEstado(token, adminKey, {
        ID: targetPlanillaId,
        Estado: nextEstado,
      });
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          const verification = await verifyAdminWriteOutcome({
            token,
            adminKey,
            modules: ['planillas'],
            check: (data) =>
              data.planillas.some((p) => p.ID === targetPlanillaId && p.Estado === nextEstado),
          });
          if (verification.authInvalid) {
            onAdminAuthInvalid(verification.error);
            return;
          }
          if (verification.status === 'persisted') {
            onSuccessToast(nextEstado === 'CERRADA' ? 'Planilla cerrada.' : 'Planilla reabierta.');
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
        onErrorToast(res.error || 'No se pudo cambiar el estado de la planilla.');
        return;
      }
      onSuccessToast(nextEstado === 'CERRADA' ? 'Planilla cerrada.' : 'Planilla reabierta.');
      await onSyncModules(['planillas']);
    } finally {
      setTogglingStatus(false);
    }
  };

  const requestDeletePayroll = () => {
    if (!currentPlanilla) return;
    setMoreMenuOpen(false);
    if (currentPlanilla.Estado !== 'ABIERTA') {
      onErrorToast('Solo se puede eliminar una planilla abierta.');
      return;
    }
    if (hasPaidLines) {
      onErrorToast('No se puede eliminar una planilla que ya tiene pagos registrados.');
      return;
    }

    const planillaToDelete = currentPlanilla;
    setConfirmState({
      title: 'Eliminar planilla',
      message: `¿Eliminar la planilla de ${getMonthName(selectedMonth)} ${selectedYear}? Se eliminarán sus líneas sin pagos y podrá generarla nuevamente.`,
      confirmLabel: 'Eliminar planilla',
      onConfirm: async () => {
        const res = await adminPlanillasEliminar(token, adminKey, {
          ID: planillaToDelete.ID,
        });
        if (!res.success) {
          if (isAmbiguousWriteResponse(res)) {
            const verification = await verifyAdminWriteOutcome({
              token,
              adminKey,
              modules: ['planillas', 'planillas_detalle'],
              check: (data) => !data.planillas.some((p) => p.ID === planillaToDelete.ID),
            });
            if (verification.authInvalid) {
              onAdminAuthInvalid(verification.error);
              return;
            }
            if (verification.status === 'persisted') {
              onPlanillaDeletedLocally?.(planillaToDelete.ID);
              onSuccessToast(`Planilla de ${getMonthName(selectedMonth)} ${selectedYear} eliminada.`);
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
          onErrorToast(res.error || 'No se pudo eliminar la planilla.');
          return;
        }
        onPlanillaDeletedLocally?.(planillaToDelete.ID);
        onSuccessToast(
          `Planilla de ${getMonthName(selectedMonth)} ${selectedYear} eliminada.`
        );
        await onSyncModules(['planillas', 'planillas_detalle']);
      },
    });
  };

  const openAddLineModal = () => {
    const firstWorker =
      adminData.trabajadores.find((t) => t.Activo) || adminData.trabajadores[0];
    setAddLineForm({
      TrabajadorID: firstWorker?.ID || '',
      Periodo: firstWorker?.FrecuenciaPago === 'QUINCENAL' ? 'PRIMERA' : 'MENSUAL',
    });
    setAddLineError(null);
    setPendingVerify(null);
    setAddLineModalOpen(true);
  };

  const handleSaveAddLine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPlanilla || addLineSaving || pendingVerify?.target === 'addLine') return;
    if (!addLineForm.TrabajadorID) {
      setAddLineError('Seleccione un trabajador.');
      return;
    }

    const prevLineCount = adminData.planillas_detalle.length;
    const planillaId = currentPlanilla.ID;
    const trabajadorId = addLineForm.TrabajadorID;
    const periodo = addLineForm.Periodo;

    const runVerification = async () => {
      setPendingVerify((prev) => (prev ? { ...prev, verifying: true } : prev));
      const verification = await verifyAdminWriteOutcome({
        token,
        adminKey,
        modules: ['planillas', 'planillas_detalle'],
        check: (data) =>
          data.planillas_detalle.length > prevLineCount &&
          data.planillas_detalle.some(
            (l) =>
              l.PlanillaID === planillaId &&
              l.TrabajadorID === trabajadorId &&
              l.Periodo === periodo
          ),
      });
      if (verification.authInvalid) {
        setPendingVerify(null);
        setAddLineModalOpen(false);
        onAdminAuthInvalid(verification.error);
        return;
      }
      if (verification.status === 'persisted') {
        setPendingVerify(null);
        onSuccessToast('Línea confirmada en la planilla.');
        setAddLineModalOpen(false);
        return;
      }
      if (verification.status === 'not_persisted') {
        setPendingVerify(null);
        setAddLineError('No se completó el envío por tiempo de espera. Puede reintentar.');
        return;
      }
      setPendingVerify({
        target: 'addLine',
        message: 'Aún no se pudo confirmar el estado con el servidor. Pulse «Verificar estado» antes de reenviar.',
        verifying: false,
        retryVerify: runVerification,
      });
    };

    setAddLineSaving(true);
    setAddLineError(null);
    setPendingVerify(null);
    try {
      const res = await adminPlanillasAgregarLinea(token, adminKey, {
        PlanillaID: planillaId,
        TrabajadorID: trabajadorId,
        Periodo: periodo,
      });
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          setPendingVerify({
            target: 'addLine',
            message: 'La respuesta tardó más de lo esperado. Verificando línea...',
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
        setAddLineError(res.error || 'No se pudo añadir la línea.');
        return;
      }
      onSuccessToast('Línea añadida a la planilla.');
      setAddLineModalOpen(false);
      await onSyncModules(['planillas', 'planillas_detalle']);
    } finally {
      setAddLineSaving(false);
    }
  };

  const openEditLine = (line: PlanillaDetalle) => {
    setEditingLine(line);
    setEditLineForm({
      Cantidad:
        line.TipoSueldo === 'HORA'
          ? line.Cantidad > 0
            ? formatHours(line.Cantidad)
            : ''
          : formatNumber(line.Cantidad ?? 1),
      Precio: line.Precio ? formatNumber(line.Precio) : '',
      MetodoPago: (PAYMENT_METHODS.includes(line.MetodoPago as MetodoPago)
        ? line.MetodoPago
        : 'Efectivo') as MetodoPago,
      Observacion: line.Observacion || '',
    });
    setEditLineError(null);
    setPendingVerify(null);
  };

  const handleSaveEditLine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLine || editLineSaving || pendingVerify?.target === 'editLine') return;
    const cantidad = parseInputNumber(editLineForm.Cantidad);
    const precio = parseInputNumber(editLineForm.Precio);
    if (!Number.isFinite(cantidad) || cantidad < 0) {
      setEditLineError('Ingrese horas o cantidad válidas.');
      return;
    }
    if (!Number.isFinite(precio) || precio < 0) {
      setEditLineError('Ingrese un precio válido.');
      return;
    }

    const lineTarget = editingLine;
    const targetMetodo = editLineForm.MetodoPago;

    const runVerification = async () => {
      setPendingVerify((prev) => (prev ? { ...prev, verifying: true } : prev));
      const verification = await verifyAdminWriteOutcome({
        token,
        adminKey,
        modules: ['planillas', 'planillas_detalle'],
        check: (data) =>
          data.planillas_detalle.some(
            (l) =>
              l.ID === lineTarget.ID &&
              Math.abs((Number(l.Cantidad) || 0) - cantidad) <= 0.01 &&
              Math.abs((Number(l.Precio) || 0) - precio) <= 0.01 &&
              l.MetodoPago === targetMetodo
          ),
      });
      if (verification.authInvalid) {
        setPendingVerify(null);
        setEditingLine(null);
        onAdminAuthInvalid(verification.error);
        return;
      }
      if (verification.status === 'persisted') {
        setPendingVerify(null);
        onSuccessToast('Línea actualizada (confirmada).');
        setEditingLine(null);
        return;
      }
      if (verification.status === 'not_persisted') {
        setPendingVerify(null);
        setEditLineError('No se completó la actualización por tiempo de espera. Puede reintentar.');
        return;
      }
      setPendingVerify({
        target: 'editLine',
        message: 'Aún no se pudo confirmar el estado con el servidor. Pulse «Verificar estado» antes de reenviar.',
        verifying: false,
        retryVerify: runVerification,
      });
    };

    setEditLineSaving(true);
    setEditLineError(null);
    setPendingVerify(null);
    try {
      const res = await adminPlanillasEditarLinea(token, adminKey, {
        ID: lineTarget.ID,
        Cantidad: cantidad,
        Precio: precio,
        MetodoPago: targetMetodo,
        Observacion: editLineForm.Observacion.trim(),
      });
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          setPendingVerify({
            target: 'editLine',
            message: 'La respuesta tardó más de lo esperado. Verificando línea...',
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
        setEditLineError(res.error || 'No se pudo actualizar la línea.');
        return;
      }
      onSuccessToast(
        lineTarget.TipoSueldo === 'HORA' ? 'Horas registradas.' : 'Línea actualizada.'
      );
      setEditingLine(null);
      await onSyncModules(['planillas', 'planillas_detalle']);
    } finally {
      setEditLineSaving(false);
    }
  };

  const requestDeleteLine = (line: PlanillaDetalle) => {
    setConfirmState({
      title: 'Eliminar línea',
      message: `¿Quitar la línea de ${line.NombreTrabajador} (${getPeriodoShortLabel(line.Periodo)}) de esta planilla?`,
      confirmLabel: 'Eliminar',
      onConfirm: async () => {
        const res = await adminPlanillasEliminarLinea(token, adminKey, { ID: line.ID });
        if (!res.success) {
          if (isAmbiguousWriteResponse(res)) {
            const verification = await verifyAdminWriteOutcome({
              token,
              adminKey,
              modules: ['planillas', 'planillas_detalle'],
              check: (data) => !data.planillas_detalle.some((l) => l.ID === line.ID),
            });
            if (verification.authInvalid) {
              onAdminAuthInvalid(verification.error);
              return;
            }
            if (verification.status === 'persisted') {
              onSuccessToast('Línea eliminada (confirmada).');
              return;
            }
            onErrorToast(
              verification.status === 'not_persisted'
                ? 'La eliminación no se completó por tiempo de espera.'
                : 'Tiempo de espera agotado al eliminar la línea. Sincronice para verificar.'
            );
            return;
          }
          if (isAdminAuthError(res.error)) {
            onAdminAuthInvalid(res.error);
            return;
          }
          onErrorToast(res.error || 'No se pudo eliminar la línea.');
          return;
        }
        onSuccessToast('Línea eliminada.');
        await onSyncModules(['planillas', 'planillas_detalle']);
      },
    });
  };

  const openPayLine = (line: PlanillaDetalle) => {
    if ((Number(line.TotalBs) || 0) <= 0) {
      onErrorToast(
        line.TipoSueldo === 'HORA'
          ? 'Primero registre las horas trabajadas antes de realizar el pago.'
          : 'El importe debe ser mayor a 0 para registrar el pago.'
      );
      return;
    }
    setPayingLine(line);
    setPayForm({
      FechaPago: getLocalTodayISO(),
      MetodoPago: (PAYMENT_METHODS.includes(line.MetodoPago as MetodoPago)
        ? line.MetodoPago
        : 'Efectivo') as MetodoPago,
    });
    setPayError(null);
    setPendingVerify(null);
    setPaidReceiptDoc(null);
  };

  const handleSavePayLine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingLine || paySaving || pendingVerify?.target === 'pay') return;
    if ((Number(payingLine.TotalBs) || 0) <= 0) {
      setPayError('No se puede registrar un pago con importe 0.00.');
      return;
    }

    const lineTarget = payingLine;
    const targetFechaPago = payForm.FechaPago;
    const targetMetodo = payForm.MetodoPago;

    const runVerification = async () => {
      setPendingVerify((prev) => (prev ? { ...prev, verifying: true } : prev));
      const verification = await verifyAdminWriteOutcome({
        token,
        adminKey,
        modules: ['planillas', 'planillas_detalle'],
        check: (data) =>
          data.planillas_detalle.some(
            (l) => l.ID === lineTarget.ID && l.Estado === 'PAGADO'
          ),
      });
      if (verification.authInvalid) {
        setPendingVerify(null);
        setPayingLine(null);
        onAdminAuthInvalid(verification.error);
        return;
      }
      if (verification.status === 'persisted') {
        setPendingVerify(null);
        const syncedLine = getAdminMemoryData().planillas_detalle.find(
          (l) => l.ID === lineTarget.ID
        );
        const receipt = (syncedLine?.NumeroRecibo || '').trim();
        onSuccessToast(
          receipt
            ? `Pago confirmado · Recibo ${receipt}.`
            : `Pago confirmado para ${lineTarget.NombreTrabajador}.`
        );
        setPaidReceiptDoc(
          buildSalaryReceiptDoc(lineTarget, {
            FechaPago: syncedLine?.FechaPago || targetFechaPago,
            MetodoPago: String(syncedLine?.MetodoPago || targetMetodo),
            NumeroRecibo: receipt,
          })
        );
        return;
      }
      if (verification.status === 'not_persisted') {
        setPendingVerify(null);
        setPayError('El pago no se registró por tiempo de espera. Puede intentarlo nuevamente.');
        return;
      }
      setPendingVerify({
        target: 'pay',
        message: 'Aún no se pudo confirmar el pago en el servidor. Pulse «Verificar estado» antes de reenviar.',
        verifying: false,
        retryVerify: runVerification,
      });
    };

    setPaySaving(true);
    setPayError(null);
    setPendingVerify(null);
    try {
      const res = await adminPlanillasPagar(token, adminKey, {
        ID: lineTarget.ID,
        FechaPago: targetFechaPago,
        MetodoPago: targetMetodo,
      });
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          setPendingVerify({
            target: 'pay',
            message: 'La respuesta tardó más de lo esperado. Verificando pago en el servidor...',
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
        setPayError(res.error || 'No se pudo registrar el pago.');
        return;
      }

      const returnedReceipt = String(
        res.data?.NumeroRecibo ??
          res.data?.linea?.NumeroRecibo ??
          res.data?.registro?.NumeroRecibo ??
          ''
      ).trim();

      onSuccessToast(
        returnedReceipt
          ? `Pago registrado · Recibo ${returnedReceipt}.`
          : `Pago registrado para ${lineTarget.NombreTrabajador}.`
      );
      setPaidReceiptDoc(
        buildSalaryReceiptDoc(lineTarget, {
          FechaPago: res.data?.FechaPago || targetFechaPago,
          MetodoPago: String(res.data?.MetodoPago || targetMetodo),
          NumeroRecibo: returnedReceipt,
        })
      );
      await onSyncModules(['planillas', 'planillas_detalle']);
    } finally {
      setPaySaving(false);
    }
  };

  const openEditPayLine = (line: PlanillaDetalle) => {
    setEditingPayLine(line);
    setEditPayForm({
      FechaPago: normalizeToISODate(line.FechaPago) || getLocalTodayISO(),
      MetodoPago: (PAYMENT_METHODS.includes(line.MetodoPago as MetodoPago)
        ? line.MetodoPago
        : 'Efectivo') as MetodoPago,
      Observacion: line.Observacion || '',
    });
    setEditPayError(null);
    setPendingVerify(null);
  };

  const handleSaveEditPayLine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPayLine || editPaySaving || pendingVerify?.target === 'editPay') return;

    const lineTarget = editingPayLine;
    const targetFecha = editPayForm.FechaPago;
    const targetMetodo = editPayForm.MetodoPago;

    const runVerification = async () => {
      setPendingVerify((prev) => (prev ? { ...prev, verifying: true } : prev));
      const verification = await verifyAdminWriteOutcome({
        token,
        adminKey,
        modules: ['planillas_detalle'],
        check: (data) =>
          data.planillas_detalle.some(
            (l) =>
              l.ID === lineTarget.ID &&
              normalizeToISODate(l.FechaPago) === targetFecha &&
              l.MetodoPago === targetMetodo
          ),
      });
      if (verification.authInvalid) {
        setPendingVerify(null);
        setEditingPayLine(null);
        onAdminAuthInvalid(verification.error);
        return;
      }
      if (verification.status === 'persisted') {
        setPendingVerify(null);
        onSuccessToast('Pago actualizado (confirmado).');
        setEditingPayLine(null);
        return;
      }
      if (verification.status === 'not_persisted') {
        setPendingVerify(null);
        setEditPayError('No se completó la edición por tiempo de espera. Puede reintentar.');
        return;
      }
      setPendingVerify({
        target: 'editPay',
        message: 'Aún no se pudo confirmar el estado con el servidor. Pulse «Verificar estado» antes de reenviar.',
        verifying: false,
        retryVerify: runVerification,
      });
    };

    setEditPaySaving(true);
    setEditPayError(null);
    setPendingVerify(null);
    try {
      const res = await adminPlanillasEditarPago(token, adminKey, {
        ID: lineTarget.ID,
        FechaPago: targetFecha,
        MetodoPago: targetMetodo,
        Observacion: editPayForm.Observacion.trim(),
      });
      if (!res.success) {
        if (isAmbiguousWriteResponse(res)) {
          setPendingVerify({
            target: 'editPay',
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
        setEditPayError(res.error || 'No se pudo actualizar el pago.');
        return;
      }
      onSuccessToast('Pago actualizado.');
      setEditingPayLine(null);
      await onSyncModules(['planillas_detalle']);
    } finally {
      setEditPaySaving(false);
    }
  };

  const requestAnnulPay = (line: PlanillaDetalle) => {
    setConfirmState({
      title: 'Anular pago',
      message: `¿Anular el pago de ${formatBs(line.TotalBs)} de ${line.NombreTrabajador}? Volverá a estado pendiente.`,
      confirmLabel: 'Anular pago',
      onConfirm: async () => {
        const res = await adminPlanillasAnularPago(token, adminKey, { ID: line.ID });
        if (!res.success) {
          if (isAmbiguousWriteResponse(res)) {
            const verification = await verifyAdminWriteOutcome({
              token,
              adminKey,
              modules: ['planillas', 'planillas_detalle'],
              check: (data) =>
                data.planillas_detalle.some((l) => l.ID === line.ID && l.Estado !== 'PAGADO'),
            });
            if (verification.authInvalid) {
              onAdminAuthInvalid(verification.error);
              return;
            }
            if (verification.status === 'persisted') {
              onSuccessToast('Pago anulado (confirmado).');
              return;
            }
            onErrorToast(
              verification.status === 'not_persisted'
                ? 'No se completó la anulación por tiempo de espera.'
                : 'Tiempo de espera agotado al anular. Sincronice para verificar.'
            );
            return;
          }
          if (isAdminAuthError(res.error)) {
            onAdminAuthInvalid(res.error);
            return;
          }
          onErrorToast(res.error || 'No se pudo anular el pago.');
          return;
        }
        onSuccessToast('Pago anulado.');
        await onSyncModules(['planillas', 'planillas_detalle']);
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

  const editLineComputedTotal = useMemo(() => {
    const qty = parseInputNumber(editLineForm.Cantidad);
    const price = parseInputNumber(editLineForm.Precio);
    if (!Number.isFinite(qty) || !Number.isFinite(price)) return 0;
    return Math.round(qty * price * 100) / 100;
  }, [editLineForm.Cantidad, editLineForm.Precio]);

  const isPlanillaOpen = currentPlanilla?.Estado === 'ABIERTA';

  // Render helpers para las dos vistas internas
  const renderPlanillaView = () => (
    <div className="space-y-3">
      {/* Tarjeta superior uniforme: Fila 60% Mes / 40% Año + divisor + 3 botones simétricos */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-3 space-y-2.5">
        <AdminPeriodSelectorRow
          month={selectedMonth}
          year={selectedYear}
          yearOptions={yearOptions}
          onMonthChange={setSelectedMonth}
          onYearChange={setSelectedYear}
          withBottomDivider
        />

        {!currentPlanilla ? (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-xs font-medium text-slate-500">Sin planilla generada</span>
            <button
              type="button"
              onClick={handleGeneratePayroll}
              disabled={generatingPayroll}
              className={`w-auto h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${ADMIN_BTN_PRIMARY}`}
            >
              {generatingPayroll ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CalendarPlus className="h-4 w-4" />
              )}
              <span>Generar planilla</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {isPlanillaOpen && missingWorkerLines.length > 0 && (
              <button
                type="button"
                onClick={handleIncorporateNewWorkers}
                disabled={incorporatingWorkers}
                className={`w-auto h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${ADMIN_BTN_SECONDARY}`}
              >
                {incorporatingWorkers ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E40AF]" />
                ) : (
                  <UserCheck className="h-3.5 w-3.5 text-[#1E40AF]" />
                )}
                <span>
                  {planillaLines.length === 0
                    ? 'Completar planilla'
                    : `Añadir trabajadores (${missingWorkersCount})`}
                </span>
              </button>
            )}

            {/* Acciones operativas compactas de planilla (~36px, fit-content) */}
            <div className="flex flex-wrap items-center justify-start gap-2 w-full">
              <button
                type="button"
                onClick={openAddLineModal}
                disabled={!isPlanillaOpen}
                className={`w-auto h-9 px-3.5 rounded-xl border border-[#1E40AF] inline-flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_PRIMARY}`}
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span className="text-xs font-semibold leading-none">Añadir línea</span>
              </button>

              {/* Opciones */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen((v) => !v);
                  }}
                  aria-label="Opciones de planilla"
                  className={`w-auto h-9 px-3.5 rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation ${ADMIN_BTN_SECONDARY}`}
                >
                  <MoreHorizontal className="h-4 w-4 shrink-0 text-slate-600" />
                  <span className="text-xs font-semibold leading-none text-slate-800">
                    Opciones
                  </span>
                </button>
                {moreMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setMoreMenuOpen(false)}
                    />
                    <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-white shadow-xl border border-slate-200 py-1 z-30">
                      <button
                        type="button"
                        onClick={handleTogglePayrollStatus}
                        disabled={togglingStatus}
                        className="w-full px-3 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                      >
                        {togglingStatus ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-500 shrink-0" />
                        ) : isPlanillaOpen ? (
                          <Lock className="h-3.5 w-3.5 text-slate-600 shrink-0" />
                        ) : (
                          <LockOpen className="h-3.5 w-3.5 text-[#1E40AF] shrink-0" />
                        )}
                        <span>{isPlanillaOpen ? 'Cerrar planilla' : 'Reabrir planilla'}</span>
                      </button>

                      <div className="my-1 border-t border-slate-100" />

                      <button
                        type="button"
                        onClick={requestDeletePayroll}
                        disabled={!isPlanillaOpen || hasPaidLines}
                        className="w-full px-3 py-2.5 text-left text-xs font-medium text-[#B91C1C] hover:bg-rose-50 flex items-center justify-between gap-2 cursor-pointer disabled:opacity-45 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                      >
                        <span className="flex items-center gap-2.5">
                          <Trash2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Eliminar planilla</span>
                        </span>
                        {(!isPlanillaOpen || hasPaidLines) && (
                          <span className="text-[10px] text-slate-400 whitespace-nowrap">
                            {!isPlanillaOpen ? 'Cerrada' : 'Con pagos'}
                          </span>
                        )}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Tarjeta única de la planilla mensual organizada por trabajador */}
      {!currentPlanilla ? (
        <div className="bg-white rounded-2xl border border-slate-200/90 p-8 text-center">
          <Users className="h-8 w-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-800">
            No existe planilla para {getMonthName(selectedMonth)} {selectedYear}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Genere la planilla mensual con los trabajadores activos desde el botón superior.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/90 overflow-x-clip">
          {/* Resumen compacto integrado en la cabecera de la tarjeta */}
          <div className="px-3.5 py-3 border-b border-slate-200 bg-slate-50/70 rounded-t-2xl grid grid-cols-3 gap-2">
            <div>
              <p className="text-[11px] font-medium text-slate-500">Total planilla</p>
              <p className="text-sm sm:text-base font-bold text-slate-900 tabular-nums whitespace-nowrap mt-0.5">
                {formatBs(payrollTotals.total)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500">Pagado</p>
              <p
                className={`text-sm sm:text-base font-bold tabular-nums whitespace-nowrap mt-0.5 ${
                  payrollTotals.pagado > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                }`}
              >
                {formatBs(payrollTotals.pagado)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] font-medium text-slate-500">Pendiente</p>
              <p
                className={`text-sm sm:text-base font-bold tabular-nums whitespace-nowrap mt-0.5 ${
                  payrollTotals.pendiente > 0
                    ? ADMIN_FIN_TONE.pendingText
                    : ADMIN_FIN_TONE.zeroText
                }`}
              >
                {formatBs(payrollTotals.pendiente)}
              </p>
            </div>
          </div>

          {workerGroups.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Esta planilla no tiene trabajadores registrados.
            </div>
          ) : (
            <>
              {/* Vista de escritorio: tabla única agrupada por trabajador con cabecera fija */}
              <div className="hidden lg:block overflow-x-clip">
                <table className="w-full text-xs border-separate border-spacing-0">
                  <thead>
                    <tr className={ADMIN_STICKY_THEAD_ROW_CLASS}>
                      <th className={`${ADMIN_STICKY_TH_CLASS} py-2.5 px-3.5 text-left`}>Trabajador</th>
                      <th className={`${ADMIN_STICKY_TH_CLASS} py-2.5 px-2.5 text-left`}>Periodo</th>
                      <th className={`${ADMIN_STICKY_TH_CLASS} py-2.5 px-2.5 text-right`}>Horas / Cant.</th>
                      <th className={`${ADMIN_STICKY_TH_CLASS} py-2.5 px-2.5 text-right`}>Tarifa</th>
                      <th className={`${ADMIN_STICKY_TH_CLASS} py-2.5 px-2.5 text-right`}>Importe</th>
                      <th className={`${ADMIN_STICKY_TH_CLASS} py-2.5 px-2.5 text-center`}>Estado</th>
                      <th className={`${ADMIN_STICKY_TH_CLASS} py-2.5 px-3.5 text-right`}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workerGroups.map((group) =>
                      group.lines.map((line, idx) => {
                        const isPaid = line.Estado === 'PAGADO';
                        const isHourly = line.TipoSueldo === 'HORA';
                        const needsHours = isHourly && !isPaid && ((Number(line.Cantidad) || 0) <= 0 || (Number(line.TotalBs) || 0) <= 0);
                        const canPay = !isPaid && isPlanillaOpen && (Number(line.TotalBs) || 0) > 0;

                        return (
                          <tr
                            key={line.ID}
                            className={`hover:bg-slate-50/80 transition ${
                              idx === 0 ? 'border-t border-slate-200/80' : ''
                            }`}
                          >
                            <td className="py-2.5 px-3.5 align-middle">
                              {idx === 0 ? (
                                <div>
                                  <span className="font-semibold text-slate-900">
                                    {group.nombre}
                                  </span>
                                  {group.lines.length > 1 && (
                                    <span className="block text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                                      Total mes: {formatBs(group.total)}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400 text-[11px] pl-2">↳</span>
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-slate-700 whitespace-nowrap">
                              <span className="font-medium">{getPeriodoShortLabel(line.Periodo)}</span>
                              <span className="text-[10px] text-slate-400 ml-1.5">
                                {isHourly ? 'Hora' : 'Fijo'}
                              </span>
                            </td>
                            <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700">
                              {isHourly ? (
                                needsHours ? (
                                  <span className={`${ADMIN_FIN_TONE.warningText} font-medium`}>Sin horas</span>
                                ) : (
                                  `${formatHours(line.Cantidad)} h`
                                )
                              ) : (
                                formatQuantityES(line.Cantidad)
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                              {formatBs(line.Precio)}
                            </td>
                            <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap font-bold text-slate-900">
                              {formatBs(line.TotalBs)}
                            </td>
                            <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                              {isPaid ? (
                                <span className={`inline-flex items-center gap-1 ${ADMIN_FIN_TONE.salesText} font-semibold text-[11px]`}>
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Pagado
                                </span>
                              ) : needsHours ? (
                                <span className={`${ADMIN_FIN_TONE.warningText} font-semibold text-[11px]`}>
                                  Faltan horas
                                </span>
                              ) : (
                                <span
                                  className={`font-semibold text-[11px] ${
                                    Number(line.TotalBs) > 0
                                      ? ADMIN_FIN_TONE.pendingText
                                      : ADMIN_FIN_TONE.zeroText
                                  }`}
                                >
                                  Pendiente
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1">
                                {!isPaid ? (
                                  <>
                                    {needsHours && isPlanillaOpen && (
                                      <button
                                        type="button"
                                        onClick={() => openEditLine(line)}
                                        className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                      >
                                        <Clock className="h-3 w-3 text-[#1E40AF]" />
                                        <span>Registrar horas</span>
                                      </button>
                                    )}
                                    {canPay && (
                                      <button
                                        type="button"
                                        onClick={() => openPayLine(line)}
                                        className="h-8 px-2.5 rounded-lg bg-[#1E40AF] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                      >
                                        <CreditCard className="h-3 w-3" />
                                        <span>Pagar</span>
                                      </button>
                                    )}
                                    {isPlanillaOpen && !needsHours && (
                                      <button
                                        type="button"
                                        onClick={() => openEditLine(line)}
                                        className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                                        title={isHourly ? 'Editar horas' : 'Editar línea'}
                                      >
                                        <Pencil className="h-3.5 w-3.5 text-slate-700" />
                                      </button>
                                    )}
                                    {isPlanillaOpen && (
                                      <button
                                        type="button"
                                        onClick={() => requestDeleteLine(line)}
                                        className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 inline-flex items-center justify-center cursor-pointer"
                                        title="Eliminar línea"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => onPrintDocument(buildSalaryReceiptDoc(line))}
                                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                    >
                                      <Receipt className="h-3 w-3 text-[#1E40AF]" />
                                      <span>Recibo</span>
                                    </button>
                                    {isPlanillaOpen && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => openEditPayLine(line)}
                                          className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                                          title="Editar datos del pago"
                                        >
                                          <Pencil className="h-3.5 w-3.5 text-slate-700" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => requestAnnulPay(line)}
                                          className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 inline-flex items-center justify-center cursor-pointer"
                                          title="Anular pago"
                                        >
                                          <RotateCcw className="h-3.5 w-3.5" />
                                        </button>
                                      </>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Vista móvil: lista compacta agrupada por trabajador, 3 filas por periodo sin recortes */}
              <div className="lg:hidden divide-y divide-slate-200">
                {workerGroups.map((group) => (
                  <div key={group.key} className="px-3.5 py-3">
                    {/* Encabezado del trabajador: nombre e importe total */}
                    <div className="flex items-baseline justify-between gap-2 pb-2">
                      <span className="text-sm font-bold text-slate-900 leading-snug">
                        {group.nombre}
                      </span>
                      <span className="text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                        {formatBs(group.total)}
                      </span>
                    </div>

                    {/* Periodos del trabajador en 3 filas compactas */}
                    <div className="divide-y divide-slate-100">
                      {group.lines.map((line) => {
                        const isPaid = line.Estado === 'PAGADO';
                        const isHourly = line.TipoSueldo === 'HORA';
                        const needsHours =
                          isHourly &&
                          !isPaid &&
                          ((Number(line.Cantidad) || 0) <= 0 || (Number(line.TotalBs) || 0) <= 0);
                        const canPay = !isPaid && isPlanillaOpen && (Number(line.TotalBs) || 0) > 0;

                        const detailParts: string[] = [];
                        if (isHourly) {
                          if (!needsHours) {
                            detailParts.push(
                              `${formatHours(line.Cantidad)} h × ${formatBs(line.Precio)}`
                            );
                          } else {
                            detailParts.push(`Tarifa ${formatBs(line.Precio)}/h`);
                          }
                        }
                        if (isPaid && line.FechaPago) {
                          detailParts.push(`Pagado ${formatDateES(line.FechaPago)}`);
                        }
                        if (isPaid && line.NumeroRecibo) {
                          detailParts.push(line.NumeroRecibo);
                        }

                        return (
                          <div key={line.ID} className="py-2 first:pt-1.5 last:pb-0 space-y-1.5">
                            {/* Fila 1: Nombre completo del periodo e importe alineado a la derecha */}
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-800">
                                {getPeriodoLabel(line.Periodo)}
                              </span>
                              <span className="text-xs font-bold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                                {formatBs(line.TotalBs)}
                              </span>
                            </div>

                            {/* Fila 2: Horas, precio por hora, fecha de pago y recibo cuando corresponda */}
                            {detailParts.length > 0 && (
                              <p className="text-[11px] text-slate-500 tabular-nums leading-snug">
                                {detailParts.join(' · ')}
                              </p>
                            )}

                            {/* Fila 3: Estado a la izquierda y acciones a la derecha */}
                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              <span
                                className={`text-[11px] font-semibold whitespace-nowrap ${
                                  isPaid
                                    ? ADMIN_FIN_TONE.salesText
                                    : needsHours
                                      ? ADMIN_FIN_TONE.warningText
                                      : Number(line.TotalBs) > 0
                                        ? ADMIN_FIN_TONE.pendingText
                                        : ADMIN_FIN_TONE.zeroText
                                }`}
                              >
                                {isPaid
                                  ? 'Pagado'
                                  : needsHours
                                    ? 'Faltan horas'
                                    : 'Pendiente'}
                              </span>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {!isPaid ? (
                                  <>
                                    {needsHours && isPlanillaOpen && (
                                      <button
                                        type="button"
                                        onClick={() => openEditLine(line)}
                                        className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                      >
                                        <Clock className="h-3 w-3 text-[#1E40AF]" />
                                        <span>Registrar horas</span>
                                      </button>
                                    )}
                                    {canPay && (
                                      <button
                                        type="button"
                                        onClick={() => openPayLine(line)}
                                        className="h-8 px-3 rounded-lg bg-[#1E40AF] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                      >
                                        <CreditCard className="h-3 w-3" />
                                        <span>Pagar</span>
                                      </button>
                                    )}
                                    {isPlanillaOpen && !needsHours && (
                                      <button
                                        type="button"
                                        onClick={() => openEditLine(line)}
                                        className="h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-600 inline-flex items-center justify-center cursor-pointer"
                                        aria-label={isHourly ? 'Editar horas' : 'Editar línea'}
                                      >
                                        <Pencil className="h-3.5 w-3.5 text-slate-700" />
                                      </button>
                                    )}
                                    {isPlanillaOpen && (
                                      <button
                                        type="button"
                                        onClick={() => requestDeleteLine(line)}
                                        className="h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-rose-600 inline-flex items-center justify-center cursor-pointer"
                                        aria-label="Eliminar línea"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => onPrintDocument(buildSalaryReceiptDoc(line))}
                                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                    >
                                      <Receipt className="h-3 w-3 text-[#1E40AF]" />
                                      <span>Recibo</span>
                                    </button>
                                    {isPlanillaOpen && (
                                      <button
                                        type="button"
                                        onClick={() => openEditPayLine(line)}
                                        className="h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-600 inline-flex items-center justify-center cursor-pointer"
                                        aria-label="Editar pago"
                                      >
                                        <Pencil className="h-3.5 w-3.5 text-slate-700" />
                                      </button>
                                    )}
                                    {isPlanillaOpen && (
                                      <button
                                        type="button"
                                        onClick={() => requestAnnulPay(line)}
                                        className="h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-rose-600 inline-flex items-center justify-center cursor-pointer"
                                        aria-label="Anular pago"
                                      >
                                        <RotateCcw className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );

  const renderTrabajadoresView = () => (
    <div className="space-y-3">
      {/* Barra uniforme de búsqueda + filtro + nuevo trabajador al 100% de ancho */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-3 space-y-2.5 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-2.5">
        <div className="grid grid-cols-[1fr_auto] gap-2 flex-1 min-w-0">
          <div className="relative min-w-0">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={workerSearch}
              onChange={(e) => setWorkerSearch(e.target.value)}
              placeholder="Buscar trabajador..."
              className={`${ADMIN_INPUT_CLASS} w-full pl-9 pr-3`}
            />
          </div>
          <CustomSelect
            value={workerFilter}
            onChange={(val) =>
              setWorkerFilter(val as 'activos' | 'todos' | 'inactivos')
            }
            ariaLabel="Filtrar trabajadores"
            sheetTitle="Filtrar trabajadores"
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
          onClick={openNewWorker}
          className={`w-full sm:w-auto h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap ${ADMIN_BTN_PRIMARY}`}
        >
          <UserPlus className="h-4 w-4" />
          <span>Nuevo trabajador</span>
        </button>
      </div>

      {/* Lista compacta única de trabajadores */}
      <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden">
        {filteredWorkers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No se encontraron trabajadores con el filtro actual.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredWorkers.map((w) => (
              <div
                key={w.ID}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {w.Nombre}
                    </span>
                    {!w.Activo && (
                      <span className="text-[11px] font-medium text-slate-400">Inactivo</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums whitespace-nowrap">
                    {!w.RecibeSueldo
                      ? 'Sin sueldo en planilla'
                      : w.TipoSueldo === 'HORA'
                        ? `Por hora · ${formatBs(w.PrecioHora)}/h · ${w.FrecuenciaPago === 'QUINCENAL' ? 'Quincenal' : 'Mensual'}`
                        : `Fijo · ${formatBs(w.ImporteMensual)}/mes · ${w.FrecuenciaPago === 'QUINCENAL' ? 'Quincenal' : 'Mensual'}`}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditWorker(w)}
                    className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer"
                    title="Editar"
                  >
                    <Pencil className="h-3.5 w-3.5 text-slate-700" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleWorkerActive(w)}
                    className={`h-8 w-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center cursor-pointer ${
                      w.Activo
                        ? 'text-emerald-600 hover:bg-emerald-50'
                        : 'text-slate-400 hover:bg-slate-50'
                    }`}
                    title={w.Activo ? 'Desactivar' : 'Activar'}
                  >
                    <Power className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => requestDeleteWorker(w)}
                    className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                    title="Eliminar"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  mobileShareRef.current = {
    buildPayrollSummaryDoc,
    handlePrintPayrollSummary,
    handlePrintPayrollDetailed,
    handleExportPayrollExcel,
  };

  if (isInitialLoading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
        <Loader2 className="h-6 w-6 text-blue-600 animate-spin mx-auto mb-2" />
        <p className="text-xs font-medium text-slate-600">Cargando sueldos...</p>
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
          {/* Resumen compacto del mes calendario actual */}
          <div className={ADMIN_CARD_CLASS + ' p-3.5'}>
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-800">
                {getMonthName(homeCalendarMonth)} {homeCalendarYear}
              </span>
              <span
                className={`text-xs font-semibold ${
                  homePlanilla
                    ? homePlanilla.Estado === 'CERRADA'
                      ? 'text-slate-500'
                      : 'text-emerald-700'
                    : 'text-slate-500'
                }`}
              >
                {homePlanilla
                  ? homePlanilla.Estado === 'CERRADA'
                    ? 'Cerrada'
                    : 'Abierta'
                  : 'Sin planilla'}
              </span>
            </div>
            {!homePlanilla ? (
              <p className="text-xs text-slate-500 py-1">
                Aún no se generó la planilla de este mes.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <p className="text-[11px] text-slate-500">Total</p>
                  <p className="text-sm sm:text-base font-bold text-slate-900 tabular-nums whitespace-nowrap">
                    {formatBs(homePayrollTotals.total)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Pagado</p>
                  <p
                    className={`text-sm sm:text-base font-bold tabular-nums whitespace-nowrap ${
                      homePayrollTotals.pagado > 0 ? ADMIN_FIN_TONE.salesText : ADMIN_FIN_TONE.zeroText
                    }`}
                  >
                    {formatBs(homePayrollTotals.pagado)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-slate-500">Pendiente</p>
                  <p
                    className={`text-sm sm:text-base font-bold tabular-nums whitespace-nowrap ${
                      homePayrollTotals.pendiente > 0
                        ? ADMIN_FIN_TONE.pendingText
                        : ADMIN_FIN_TONE.zeroText
                    }`}
                  >
                    {formatBs(homePayrollTotals.pendiente)}
                  </p>
                </div>
              </div>
            )}
          </div>

          <AdminSubmenuGrid
            columns={2}
            items={[
              {
                id: 'planilla',
                variant: 'primary',
                title: 'Planillas de sueldos',
                meta: 'Generar y gestionar planillas mensuales.',
                icon: <CalendarPlus />,
                onClick: () => {
                  setActiveSection('planilla');
                  scrollAdminToTop();
                },
              },
              {
                id: 'trabajadores',
                variant: 'secondary',
                title: 'Trabajadores',
                meta: `${activeWorkersCount} activos`,
                icon: <Users />,
                onClick: () => {
                  setActiveSection('trabajadores');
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
            title={activeSection === 'planilla' ? 'Planillas mensuales' : 'Trabajadores'}
            subtitle={
              activeSection === 'planilla'
                ? `${getMonthName(selectedMonth)} ${selectedYear} · ${
                    currentPlanilla ? (isPlanillaOpen ? 'Abierta' : 'Cerrada') : 'Sin planilla'
                  }`
                : `${activeWorkersCount} activos`
            }
            onBack={() => {
              setActiveSection('home');
              scrollAdminToTop();
            }}
            rightActions={
              activeSection === 'planilla' && currentPlanilla ? (
                <AdminShareMenuButton
                  getDocument={buildPayrollSummaryDoc}
                  onPrint={handlePrintPayrollSummary}
                  extraOptions={[
                    {
                      id: 'planilla-resumida',
                      label: 'Planilla resumida',
                      icon: <FileText className="h-4 w-4 text-blue-600" />,
                      onClick: handlePrintPayrollSummary,
                    },
                    {
                      id: 'planilla-detallada',
                      label: 'Planilla detallada',
                      icon: <Printer className="h-4 w-4 text-blue-600" />,
                      onClick: handlePrintPayrollDetailed,
                    },
                  ]}
                  onExportExcel={handleExportPayrollExcel}
                />
              ) : undefined
            }
          />

          {activeSection === 'planilla' ? renderPlanillaView() : renderTrabajadoresView()}
        </div>
      )}

      {/* ==================== MODAL: TRABAJADOR ==================== */}
      {workerModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md max-h-[90vh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold text-slate-900">
                {editingWorker ? 'Editar trabajador' : 'Nuevo trabajador'}
              </h3>
              <button
                type="button"
                onClick={() => setWorkerModalOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveWorker} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {workerError && (
                  <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    {workerError}
                  </p>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nombre completo
                  </label>
                  <input
                    type="text"
                    required
                    value={workerForm.Nombre}
                    onChange={(e) => setWorkerForm((f) => ({ ...f, Nombre: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={workerForm.Activo}
                      onChange={(e) =>
                        setWorkerForm((f) => ({ ...f, Activo: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>Activo</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={workerForm.RecibeSueldo}
                      onChange={(e) =>
                        setWorkerForm((f) => ({ ...f, RecibeSueldo: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>Incluir en planilla</span>
                  </label>
                </div>

                {workerForm.RecibeSueldo && (
                  <>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Tipo de sueldo
                        </label>
                        <CustomSelect
                          value={workerForm.TipoSueldo}
                          onChange={(val) =>
                            setWorkerForm((f) => ({
                              ...f,
                              TipoSueldo: val as TipoSueldo,
                            }))
                          }
                          size="md"
                          ariaLabel="Tipo de sueldo"
                          sheetTitle="Tipo de sueldo"
                          options={[
                            { value: 'FIJO', label: 'Fijo' },
                            { value: 'HORA', label: 'Por hora' },
                          ]}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Frecuencia
                        </label>
                        <CustomSelect
                          value={workerForm.FrecuenciaPago}
                          onChange={(val) =>
                            setWorkerForm((f) => ({
                              ...f,
                              FrecuenciaPago: val as FrecuenciaPago,
                            }))
                          }
                          size="md"
                          ariaLabel="Frecuencia"
                          sheetTitle="Frecuencia de pago"
                          options={[
                            { value: 'MENSUAL', label: 'Mensual' },
                            { value: 'QUINCENAL', label: 'Quincenal' },
                          ]}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {workerForm.TipoSueldo === 'HORA'
                            ? 'Precio por hora (Bs)'
                            : 'Importe mensual (Bs)'}
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={
                            workerForm.TipoSueldo === 'HORA'
                              ? workerForm.PrecioHora
                              : workerForm.ImporteMensual
                          }
                          onChange={(e) =>
                            setWorkerForm((f) =>
                              f.TipoSueldo === 'HORA'
                                ? { ...f, PrecioHora: e.target.value }
                                : { ...f, ImporteMensual: e.target.value }
                            )
                          }
                          onBlur={() =>
                            setWorkerForm((f) =>
                              f.TipoSueldo === 'HORA'
                                ? { ...f, PrecioHora: formatInputOnBlur(f.PrecioHora) }
                                : { ...f, ImporteMensual: formatInputOnBlur(f.ImporteMensual) }
                            )
                          }
                          placeholder="0.00"
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-right tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Método de pago
                        </label>
                        <CustomSelect
                          value={workerForm.MetodoPago}
                          onChange={(val) =>
                            setWorkerForm((f) => ({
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
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Observación
                  </label>
                  <input
                    type="text"
                    value={workerForm.Observacion}
                    onChange={(e) =>
                      setWorkerForm((f) => ({ ...f, Observacion: e.target.value }))
                    }
                    placeholder="Opcional"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
              </div>

              {pendingVerify?.target === 'worker' && (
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
                  onClick={() => setWorkerModalOpen(false)}
                  className="h-10 px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={workerSaving || pendingVerify?.target === 'worker'}
                  className="h-10 px-5 rounded-xl bg-[#1E40AF] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {workerSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Guardar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: AÑADIR LÍNEA MANUAL ==================== */}
      {addLineModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Añadir línea a planilla</h3>
              <button
                type="button"
                onClick={() => setAddLineModalOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAddLine} className="p-4 space-y-3">
              {addLineError && (
                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {addLineError}
                </p>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Trabajador
                </label>
                <CustomSelect
                  value={addLineForm.TrabajadorID}
                  onChange={(val) => {
                    const selected = adminData.trabajadores.find(
                      (t) => t.ID === val
                    );
                    setAddLineForm({
                      TrabajadorID: val,
                      Periodo:
                        selected?.FrecuenciaPago === 'QUINCENAL' ? 'PRIMERA' : 'MENSUAL',
                    });
                  }}
                  size="md"
                  ariaLabel="Trabajador"
                  sheetTitle="Seleccionar trabajador"
                  options={adminData.trabajadores.map((t) => ({
                    value: t.ID,
                    label: `${t.Nombre}${!t.Activo ? ' (Inactivo)' : ''}`,
                  }))}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Periodo
                </label>
                <CustomSelect
                  value={addLineForm.Periodo}
                  onChange={(val) =>
                    setAddLineForm((f) => ({
                      ...f,
                      Periodo: val as PlanillaPeriodo,
                    }))
                  }
                  size="md"
                  ariaLabel="Periodo"
                  sheetTitle="Seleccionar periodo"
                  options={[
                    { value: 'PRIMERA', label: 'Primera quincena' },
                    { value: 'SEGUNDA', label: 'Segunda quincena' },
                    { value: 'MENSUAL', label: 'Mensual' },
                  ]}
                />
              </div>
              {pendingVerify?.target === 'addLine' && (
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
                  onClick={() => setAddLineModalOpen(false)}
                  className="h-10 px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={addLineSaving || pendingVerify?.target === 'addLine'}
                  className="h-10 px-4 rounded-xl bg-[#1E40AF] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {addLineSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Añadir</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: REGISTRAR HORAS / EDITAR LÍNEA ==================== */}
      {editingLine && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  {editingLine.TipoSueldo === 'HORA' ? 'Registrar horas' : 'Editar línea'}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {editingLine.NombreTrabajador} · {getPeriodoShortLabel(editingLine.Periodo)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingLine(null)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditLine} className="p-4 space-y-3">
              {editLineError && (
                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {editLineError}
                </p>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {editingLine.TipoSueldo === 'HORA' ? 'Horas trabajadas' : 'Cantidad'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoFocus
                    value={editLineForm.Cantidad}
                    onChange={(e) =>
                      setEditLineForm((f) => ({ ...f, Cantidad: e.target.value }))
                    }
                    onBlur={() =>
                      setEditLineForm((f) => ({
                        ...f,
                        Cantidad: formatInputOnBlur(f.Cantidad),
                      }))
                    }
                    placeholder="0.00"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-right tabular-nums font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {editingLine.TipoSueldo === 'HORA' ? 'Precio/hora (Bs)' : 'Importe (Bs)'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={editLineForm.Precio}
                    onChange={(e) =>
                      setEditLineForm((f) => ({ ...f, Precio: e.target.value }))
                    }
                    onBlur={() =>
                      setEditLineForm((f) => ({
                        ...f,
                        Precio: formatInputOnBlur(f.Precio),
                      }))
                    }
                    placeholder="0.00"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-right tabular-nums"
                  />
                </div>
              </div>

              <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Total a pagar</span>
                <span className="text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatBs(editLineComputedTotal)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Método de pago
                  </label>
                  <CustomSelect
                    value={editLineForm.MetodoPago}
                    onChange={(val) =>
                      setEditLineForm((f) => ({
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
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Observación
                  </label>
                  <input
                    type="text"
                    value={editLineForm.Observacion}
                    onChange={(e) =>
                      setEditLineForm((f) => ({ ...f, Observacion: e.target.value }))
                    }
                    placeholder="Opcional"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
              </div>

              {pendingVerify?.target === 'editLine' && (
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
                  onClick={() => setEditingLine(null)}
                  className="h-10 px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={editLineSaving || pendingVerify?.target === 'editLine'}
                  className="h-10 px-5 rounded-xl bg-[#1E40AF] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {editLineSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Guardar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: PAGAR LÍNEA ==================== */}
      {payingLine && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">Registrar pago de sueldo</h3>
                <p className="text-xs text-slate-500 truncate">
                  {payingLine.NombreTrabajador} · {getPeriodoShortLabel(payingLine.Periodo)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingLine(null)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {paidReceiptDoc ? (
              <div className="p-5 text-center space-y-3">
                <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" />
                <div>
                  <p className="text-sm font-bold text-slate-900">Pago registrado</p>
                  {paidReceiptDoc.receiptNumber && (
                    <p className="text-xs font-bold text-blue-700 mt-1 tabular-nums">
                      Recibo N° {paidReceiptDoc.receiptNumber}
                    </p>
                  )}
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums whitespace-nowrap">
                    {payingLine.NombreTrabajador} · {formatBs(payingLine.TotalBs)}
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const doc = paidReceiptDoc;
                      setPayingLine(null);
                      setPaidReceiptDoc(null);
                      onPrintDocument(doc);
                    }}
                    className="h-10 px-4 rounded-xl bg-[#D20201] hover:bg-[#B80201] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Ver recibo</span>
                  </button>
                  <AdminShareMenuButton
                    document={paidReceiptDoc}
                    onPrint={() => {
                      const doc = paidReceiptDoc;
                      setPayingLine(null);
                      setPaidReceiptDoc(null);
                      onPrintDocument(doc);
                    }}
                    ariaLabel="Imprimir, guardar o compartir recibo"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPayingLine(null);
                      setPaidReceiptDoc(null);
                    }}
                    className="h-10 px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSavePayLine} className="p-4 space-y-3">
                {payError && (
                  <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    {payError}
                  </p>
                )}

                <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Importe a pagar</span>
                  <span className="text-base font-bold text-slate-900 tabular-nums whitespace-nowrap">
                    {formatBs(payingLine.TotalBs)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Fecha de pago
                    </label>
                    <input
                      type="date"
                      required
                      value={payForm.FechaPago}
                      onChange={(e) =>
                        setPayForm((f) => ({ ...f, FechaPago: e.target.value }))
                      }
                      className="w-full h-10 px-2.5 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Método
                    </label>
                    <CustomSelect
                      value={payForm.MetodoPago}
                      onChange={(val) =>
                        setPayForm((f) => ({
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

                {pendingVerify?.target === 'pay' && (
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
                    onClick={() => setPayingLine(null)}
                    className="h-10 px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={paySaving || pendingVerify?.target === 'pay'}
                    className="h-10 px-5 rounded-xl bg-[#1E40AF] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {paySaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Confirmar pago</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODAL: EDITAR PAGO EXISTENTE ==================== */}
      {editingPayLine && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">Editar datos del pago</h3>
                <p className="text-xs text-slate-500 truncate">
                  {editingPayLine.NombreTrabajador} · {formatBs(editingPayLine.TotalBs)}
                  {editingPayLine.NumeroRecibo ? ` · ${editingPayLine.NumeroRecibo}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPayLine(null)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditPayLine} className="p-4 space-y-3">
              {editPayError && (
                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {editPayError}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Fecha de pago
                  </label>
                  <input
                    type="date"
                    required
                    value={editPayForm.FechaPago}
                    onChange={(e) =>
                      setEditPayForm((f) => ({ ...f, FechaPago: e.target.value }))
                    }
                    className="w-full h-10 px-2.5 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Método
                  </label>
                  <CustomSelect
                    value={editPayForm.MetodoPago}
                    onChange={(val) =>
                      setEditPayForm((f) => ({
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
              {editingPayLine.NumeroRecibo && (
                <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                  <span className="text-slate-500 font-medium">Recibo correlativo</span>
                  <span className="font-bold text-slate-800 tabular-nums">
                    {editingPayLine.NumeroRecibo}
                  </span>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observación
                </label>
                <input
                  type="text"
                  value={editPayForm.Observacion}
                  onChange={(e) =>
                    setEditPayForm((f) => ({ ...f, Observacion: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              {pendingVerify?.target === 'editPay' && (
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
                  onClick={() => setEditingPayLine(null)}
                  className="h-10 px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={editPaySaving || pendingVerify?.target === 'editPay'}
                  className="h-10 px-5 rounded-xl bg-[#1E40AF] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {editPaySaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Guardar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
